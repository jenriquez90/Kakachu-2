import { describe, expect, it } from 'vitest';
import { canonicalJson, signLevel, verifyLevel } from '../src/core/signing';
import { course } from './helpers';

async function keyPair() {
  return (await crypto.subtle.generateKey({ name: 'Ed25519' }, false, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
}

describe('signing', () => {
  it('canonical JSON sorts keys and ignores formatting', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { z: 0, y: 1 }], c: 'x' } })).toBe(
      '{"a":{"c":"x","d":[1,{"y":1,"z":0}]},"b":1}',
    );
  });

  it('verifies a signed map and rejects any change', async () => {
    const { privateKey, publicKey } = await keyPair();
    const level = course([{ type: 'paper', x: 1000 }]);
    const signed = { ...level, submission: await signLevel(level, privateKey, 'test') };
    expect(await verifyLevel(signed, publicKey)).toBe(true);
    expect(await verifyLevel({ ...signed, $schema: 'anything' }, publicKey)).toBe(true);
    expect(
      await verifyLevel({ ...signed, entities: [{ type: 'paper', x: 1010 }] }, publicKey),
    ).toBe(false);
    expect(await verifyLevel({ ...signed, author: 'someone-else' }, publicKey)).toBe(false);
    const other = await keyPair();
    expect(await verifyLevel(signed, other.publicKey)).toBe(false);
  });
});
