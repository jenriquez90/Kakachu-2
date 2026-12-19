import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { importPublicKey, verifyLevel } from '../src/core/signing';
import { handleSubmission, type Env } from '../src/worker/index';
import { course } from './helpers';

let env: Env;
let publicKey: CryptoKey;
let allowed = true;

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const priv = { ...(await crypto.subtle.exportKey('jwk', pair.privateKey)), kid: 'test-key' };
  publicKey = await importPublicKey(await crypto.subtle.exportKey('jwk', pair.publicKey));
  env = {
    TURNSTILE_SECRET: 'secret',
    SUBMISSION_SIGNING_KEY: JSON.stringify(priv),
    SUBMISSION_LIMITER: { limit: async () => ({ success: allowed }) },
    ASSETS: {
      fetch: async () =>
        new Response(
          JSON.stringify({
            version: 1,
            build: 't',
            levels: [
              { id: 'taken-map' },
              { id: 'own-map', author: 'OctoCat', official: false },
              { id: 'first-flush', author: 'octocat', official: true },
            ],
          }),
        ),
    },
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
  allowed = true;
});

function captcha(success: boolean) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success })));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request('https://kakachu.test/kakachu/api/submission', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7', ...headers },
    body: JSON.stringify(body),
  });
}

const level = course([{ type: 'paper', x: 1000 }]);

describe('POST /api/submission', () => {
  it('signs a valid map after a passed captcha', async () => {
    const fetchMock = captcha(true);
    const res = await handleSubmission(post({ level, turnstileToken: 'tok' }), env);
    expect(res.status).toBe(200);
    const { submission } = (await res.json()) as { submission: { sig: string; keyId: string } };
    expect(submission.keyId).toBe('test-key');
    expect(await verifyLevel({ ...level, submission } as never, publicKey)).toBe(true);
    const form = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as FormData;
    expect(form.get('secret')).toBe('secret');
    expect(form.get('remoteip')).toBe('203.0.113.7');
  });

  it('refuses a failed captcha', async () => {
    captcha(false);
    expect((await handleSubmission(post({ level, turnstileToken: 'tok' }), env)).status).toBe(403);
  });

  it('refuses when rate limited, before checking the captcha', async () => {
    const fetchMock = captcha(true);
    allowed = false;
    expect((await handleSubmission(post({ level, turnstileToken: 'tok' }), env)).status).toBe(429);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses an impossible map with a useful message', async () => {
    captcha(true);
    const wall = course(
      Array.from({ length: 10 }, (_, i) => ({ type: 'paper' as const, x: 1000 + i * 80 })),
    );
    const res = await handleSubmission(post({ level: wall, turnstileToken: 'tok' }), env);
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toMatch(/cannot be finished/);
  });

  it('refuses an invalid map', async () => {
    captcha(true);
    const res = await handleSubmission(
      post({ level: { ...level, id: 'NO' }, turnstileToken: 'tok' }),
      env,
    );
    expect(res.status).toBe(422);
  });

  it('refuses an id that is already published', async () => {
    captcha(true);
    const res = await handleSubmission(
      post({ level: { ...level, id: 'taken-map' }, turnstileToken: 'tok' }),
      env,
    );
    expect(res.status).toBe(409);
  });

  it("lets the author re-submit their own published map, but not an official one's id", async () => {
    captcha(true);
    const own = await handleSubmission(
      post({ level: { ...level, id: 'own-map' }, turnstileToken: 'tok' }),
      env,
    );
    expect(own.status).toBe(200);
    expect(((await own.json()) as { update: boolean }).update).toBe(true);
    const official = await handleSubmission(
      post({ level: { ...level, id: 'first-flush' }, turnstileToken: 'tok' }),
      env,
    );
    expect(official.status).toBe(409);
  });

  it('refuses cross-site posts and other methods', async () => {
    captcha(true);
    expect(
      (
        await handleSubmission(
          post({ level, turnstileToken: 't' }, { Origin: 'https://evil.test' }),
          env,
        )
      ).status,
    ).toBe(403);
    expect(
      (await handleSubmission(new Request('https://kakachu.test/kakachu/api/submission'), env))
        .status,
    ).toBe(405);
  });

  it('reports when secrets are missing', async () => {
    const res = await handleSubmission(post({ level, turnstileToken: 't' }), {
      ...env,
      TURNSTILE_SECRET: undefined,
    });
    expect(res.status).toBe(503);
  });
});
