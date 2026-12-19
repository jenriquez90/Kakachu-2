import type { Level, Submission } from './level';

/**
 * Submission signatures. The Worker signs a map after a solved captcha; CI
 * checks the signature with the public key committed in keys/. Ed25519 via
 * WebCrypto works the same in browsers, Cloudflare Workers and Node ≥ 22.13.
 */

const DOMAIN = 'kakachu-level-v1\n';

/** JSON with object keys sorted at every level and no whitespace. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('non-finite number');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

/** The exact bytes that get signed: the parsed map minus `submission` and `$schema`. */
export function signedPayload(level: Level): Uint8Array<ArrayBuffer> {
  const { submission: _submission, $schema: _schema, ...rest } = level;
  return new TextEncoder().encode(DOMAIN + canonicalJson(rest));
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export async function sha256Hex(data: Uint8Array<ArrayBuffer> | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function importPrivateKey(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey('jwk', jwk, { name: 'Ed25519' }, false, ['sign']);
}

export function importPublicKey(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey('jwk', jwk, { name: 'Ed25519' }, false, ['verify']);
}

export async function signLevel(
  level: Level,
  privateKey: CryptoKey,
  keyId: string,
  now = new Date(),
): Promise<Submission> {
  const sig = new Uint8Array(await crypto.subtle.sign('Ed25519', privateKey, signedPayload(level)));
  return { sig: toBase64Url(sig), keyId, issuedAt: now.toISOString().replace(/\.\d{3}Z$/, 'Z') };
}

export async function verifyLevel(level: Level, publicKey: CryptoKey): Promise<boolean> {
  if (!level.submission) return false;
  try {
    return await crypto.subtle.verify(
      'Ed25519',
      publicKey,
      fromBase64Url(level.submission.sig),
      signedPayload(level),
    );
  } catch {
    return false;
  }
}
