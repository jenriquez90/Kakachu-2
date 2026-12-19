/**
 * Cloudflare Worker. Static assets (the game, maps, images) are served by
 * Cloudflare directly without running this script; only /api/* reaches it
 * (see `run_worker_first` in wrangler.jsonc).
 *
 * POST /kakachu/api/submission  { level, turnstileToken }
 *   1. size limit + per-IP rate limit
 *   2. Turnstile (captcha) verification, server-side
 *   3. schema + solver checks (the same code CI runs)
 *   4. returns an Ed25519 signature over the map; CI only accepts signed maps
 */
import { LIMITS, SITE_BASE } from '../core/constants';
import { parseCourse, type LevelIssue } from '../core/level';
import { MANIFEST_PATH, type Manifest, type ManifestEntry } from '../core/manifest';
import { importPrivateKey, signLevel } from '../core/signing';
import { solveCourse } from '../core/solver';

interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** Turnstile secret key (wrangler secret). */
  TURNSTILE_SECRET?: string;
  /** Ed25519 private key as a JWK JSON string, with "kid" (wrangler secret). */
  SUBMISSION_SIGNING_KEY?: string;
  /** Rate Limiting binding; optional so the Worker still runs where it isn't available. */
  SUBMISSION_LIMITER?: RateLimiter;
}

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const MAX_BODY_BYTES = LIMITS.maxFileBytes + 4096;
const TURNSTILE_ACTION = 'submit-map';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function fail(status: number, error: string, issues: LevelIssue[] = []): Response {
  return json({ error, issues }, status);
}

let signingKey: Promise<{ key: CryptoKey; kid: string }> | null = null;

function getSigningKey(env: Env): Promise<{ key: CryptoKey; kid: string }> {
  signingKey ??= (async () => {
    const jwk = JSON.parse(env.SUBMISSION_SIGNING_KEY!) as JsonWebKey & { kid?: string };
    if (!jwk.kid) throw new Error('signing key has no kid');
    return { key: await importPrivateKey(jwk), kid: jwk.kid };
  })();
  signingKey.catch(() => (signingKey = null));
  return signingKey;
}

async function verifyTurnstile(env: Env, token: string, ip: string | null): Promise<boolean> {
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET!);
  form.append('response', token);
  if (ip) form.append('remoteip', ip);
  form.append('idempotency_key', crypto.randomUUID());
  const res = await fetch(SITEVERIFY, { method: 'POST', body: form });
  if (!res.ok) return false;
  const outcome = (await res.json()) as { success?: boolean; action?: string };
  // Test keys don't report an action; real widgets report the one the editor set.
  return outcome.success === true && (!outcome.action || outcome.action === TURNSTILE_ACTION);
}

async function publishedLevels(request: Request, env: Env): Promise<Map<string, ManifestEntry>> {
  try {
    const res = await env.ASSETS.fetch(
      new Request(new URL(SITE_BASE + MANIFEST_PATH, request.url)),
    );
    if (!res.ok) return new Map();
    const manifest = (await res.json()) as Manifest;
    return new Map(manifest.levels.map((l) => [l.id, l]));
  } catch {
    return new Map();
  }
}

/** A published community map may be re-submitted by its author (CI checks the PR author). */
function isOwnCommunityMap(entry: ManifestEntry, author: string): boolean {
  return (
    !entry.official &&
    typeof entry.author === 'string' &&
    entry.author.toLowerCase() === author.toLowerCase()
  );
}

export async function handleSubmission(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') return fail(405, 'Use POST');
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin)
    return fail(403, 'Cross-site requests are not allowed');
  if (!env.TURNSTILE_SECRET || !env.SUBMISSION_SIGNING_KEY) {
    return fail(503, 'Submissions are not configured on this deployment');
  }

  const ip = request.headers.get('CF-Connecting-IP');
  if (env.SUBMISSION_LIMITER) {
    const { success } = await env.SUBMISSION_LIMITER.limit({ key: ip ?? 'unknown' });
    if (!success) return fail(429, 'Too many submissions. Wait a minute and try again.');
  }

  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return fail(413, 'Map is too large');
  let body: { level?: unknown; turnstileToken?: unknown };
  try {
    body = JSON.parse(text) as typeof body;
  } catch {
    return fail(400, 'Body must be JSON');
  }
  if (typeof body.turnstileToken !== 'string' || body.turnstileToken.length > 2048) {
    return fail(400, 'Missing human check');
  }
  if (!(await verifyTurnstile(env, body.turnstileToken, ip))) {
    return fail(403, 'The human check failed or expired. Please try again.');
  }

  const parsed = parseCourse(body.level);
  if (!parsed.ok) return fail(422, 'The map is not valid', parsed.issues);
  const level = parsed.level;
  if (level.submission) return fail(422, 'The map is already signed');

  const solve = solveCourse(level);
  if (!solve.beatable) {
    return fail(422, 'The map cannot be finished', [
      { path: 'entities', message: `no way past x ≈ ${solve.furthestX}` },
    ]);
  }
  if (!solve.fair) {
    return fail(422, 'The map is too tight', [
      { path: 'entities', message: `the jump at x ≈ ${solve.tightest?.x} is too precise` },
    ]);
  }
  const existing = (await publishedLevels(request, env)).get(level.id);
  if (existing && !isOwnCommunityMap(existing, level.author)) {
    return fail(409, `The id "${level.id}" is already taken. Pick another one.`, [
      { path: 'id', message: 'already used by a published map' },
    ]);
  }

  const { key, kid } = await getSigningKey(env);
  const submission = await signLevel(level, key, kid);
  return json({ submission, update: existing !== undefined });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === `${SITE_BASE}api/submission`) {
      try {
        return await handleSubmission(request, env);
      } catch (e) {
        console.error('submission failed', e);
        return fail(500, 'Something went wrong. Please try again later.');
      }
    }
    if (url.pathname.startsWith(`${SITE_BASE}api/`)) return fail(404, 'Not found');
    return env.ASSETS.fetch(request);
  },
};
