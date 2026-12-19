# Community maps

Maps made by players with the [map editor](../../editor.html). Each file here
was submitted through a pull request, checked automatically and approved by a
maintainer. Approval merges it automatically, and the merge deploys it to the site.

Rules checked by CI ([`scripts/check-level-pr.ts`](../../scripts/check-level-pr.ts)):

- The PR adds or changes exactly one file: `levels/community/<id>.json`.
- The map matches the [schema](../../public/schema/level.schema.json), and `id` equals the file name.
- The solver proves it can be finished, with no jump that needs frame-perfect timing.
- `author` is the GitHub user who opened the PR. Only the original author can update a map.
- It carries a valid signature from the submission service, which proves it went
  through the editor's human check (captcha) and wasn't changed afterwards.

See [CONTRIBUTING.md](../../CONTRIBUTING.md) for the full guide.
