/**
 * Creates an Ed25519 key pair for signing map submissions.
 *
 *   npm run keys:generate                 production key: keys/<kid>.pub.jwk (commit it)
 *                                         + <kid>.private.jwk (upload as a Worker secret, then delete)
 *   npm run keys:generate -- --dev        local key for `wrangler dev`: writes .dev.vars and
 *                                         .wrangler/dev-keys/<kid>.pub.jwk (both git-ignored)
 *   npm run keys:generate -- --kid 2027-01
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KEYS_DIR, ROOT } from './lib/levels';

const args = process.argv.slice(2);
const dev = args.includes('--dev');
const kidArg = args[args.indexOf('--kid') + 1];
const kid = dev
  ? 'dev'
  : args.includes('--kid') && kidArg
    ? kidArg
    : new Date().toISOString().slice(0, 7);
if (!/^[a-z0-9-]{1,32}$/.test(kid)) throw new Error(`invalid key id "${kid}"`);

const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
  'sign',
  'verify',
])) as CryptoKeyPair;
const publicJwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid };
const privateJwk = { ...(await crypto.subtle.exportKey('jwk', pair.privateKey)), kid };

if (dev) {
  const devKeys = join(ROOT, '.wrangler', 'dev-keys');
  mkdirSync(devKeys, { recursive: true });
  writeFileSync(join(devKeys, `${kid}.pub.jwk`), JSON.stringify(publicJwk, null, 2) + '\n');
  writeFileSync(
    join(ROOT, '.dev.vars'),
    [
      '# Local secrets for `wrangler dev`. Never commit this file.',
      "# Cloudflare's documented always-pass Turnstile test secret:",
      'TURNSTILE_SECRET=1x0000000000000000000000000000000AA',
      `SUBMISSION_SIGNING_KEY='${JSON.stringify(privateJwk)}'`,
      '',
    ].join('\n'),
  );
  console.log('Wrote .dev.vars and .wrangler/dev-keys/dev.pub.jwk for local testing.');
  console.log('Check a locally signed map with: KEYS_DIR=.wrangler/dev-keys npm run levels');
} else {
  const pubFile = join(KEYS_DIR, `${kid}.pub.jwk`);
  if (existsSync(pubFile)) throw new Error(`${pubFile} already exists; pick another --kid`);
  mkdirSync(KEYS_DIR, { recursive: true });
  writeFileSync(pubFile, JSON.stringify(publicJwk, null, 2) + '\n');
  const privFile = join(ROOT, `${kid}.private.jwk`);
  writeFileSync(privFile, JSON.stringify(privateJwk));
  console.log(`Public key:  keys/${kid}.pub.jwk  (commit this)`);
  console.log(`Private key: ${kid}.private.jwk  (git-ignored)`);
  console.log('\nNext:');
  console.log(`  npx wrangler secret put SUBMISSION_SIGNING_KEY < ${kid}.private.jwk`);
  console.log(`  then delete ${kid}.private.jwk; keep no other copy.`);
}
