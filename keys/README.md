# Submission signing keys

Public Ed25519 keys (`<keyId>.pub.jwk`) that CI and the build use to check the
`submission.sig` of community maps. A signature proves the map went through the
map editor's captcha-protected submission service and wasn't changed afterwards.

- Create a key: `npm run keys:generate`. This writes the public key here (commit
  it) and a `*.private.jwk` file that you upload with
  `npx wrangler secret put SUBMISSION_SIGNING_KEY < <keyId>.private.jwk` and then delete.
- Rotate: generate a new key and upload it. Keep the old `.pub.jwk` here so maps
  signed with it stay valid; delete it only to revoke them.
- Never commit a private key. `*.private.jwk` is git-ignored.
