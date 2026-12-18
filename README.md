# Kakachu

## Jump and evade, with maps made by the community

![Kakachu](public/assets/image/LogoBlackWithAlpha.png 'Kakachu')

Jump over toilet paper and plungers, eat a chili to become Super Kakachu, and
play maps that other players built. Anyone can make a map in the in-browser
editor and submit it. Once a maintainer approves it, it's live for everyone
within about a minute.

**Play:** _the Cloudflare URL goes here after the first deploy_ ·
**Make a map:** `/editor.html` on the same site

## Credits

Kakachu-2 is a rebuild of [**Kakachu**](https://github.com/J-C-L-G/Kakachu)
(2015–2016) by [J-C-L-G](https://github.com/J-C-L-G) and
[jenriquez90](https://github.com/jenriquez90). All art and sounds come from the
original game, and its full commit history is kept in this repository.

## How it works

```
editor ─► captcha (Turnstile) ─► Worker /api/submission ─► signed map ─► GitHub PR
PR ─► "Map check" (schema · solver · signature · author) ─► maintainer review ─► merge
merge ─► Deploy: build (hashed map files + manifest) ─► Cloudflare ─► live, no cache purge needed
```

- **Engine:** TypeScript, a deterministic 60 Hz simulation (`src/core`) and a Canvas 2D renderer (`src/game`).
  The same simulation runs in the game, the editor, the Worker and CI.
- **Solver** (`src/core/solver.ts`): proves every map can be finished and rejects frame-perfect jumps.
- **Maps** live in `levels/official/` and `levels/community/` (format: `public/schema/level.schema.json`).
- **Hosting:** Cloudflare Workers static assets (free). HTML and the map list are always revalidated;
  hashed files are cached forever, so a new deploy is visible on the next request.

## Development

Needs Node 22.13+ (24 recommended).

```sh
npm install
npm run dev          # game at http://localhost:5173, editor at /editor.html
npm test             # unit tests
npm run test:e2e     # Playwright smoke tests (npx playwright install chromium first)
npm run typecheck && npm run lint
```

To try map submission locally:

```sh
npm run keys:generate -- --dev   # writes .dev.vars (test captcha + dev signing key)
npm run worker:dev               # builds, then serves site + API on http://localhost:8787
npm run dev                      # in another terminal; /api is proxied to the Worker
```

Other scripts: `npm run levels` (validate maps, build the manifest),
`npm run levels:format`, `npm run check:level-pr` (what CI runs on map PRs),
`npm run smoke -- <url>` (post-deploy check).

**Animation** is frame-based: each character has a sprite sheet in `public/assets/sprites/`
(frames left to right: eyes open → shut), plus sheets for Kakachu's flies and the clouds' eyelids.
`npm run sprites` regenerates them from the original art (needs `npx playwright install chromium`).
To use hand-drawn frames, edit the PNGs directly, keeping each sheet's size and frame order.

## Maintainer setup (one time)

1. **Cloudflare** (free plan): create an Account API token from the "Edit Cloudflare Workers"
   template. Add repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
   The first deploy gives a `*.workers.dev` URL: set it as repository variable `SITE_URL`.
2. **Turnstile:** create a widget for that hostname. Set repository variable
   `TURNSTILE_SITE_KEY` (public), then `npx wrangler secret put TURNSTILE_SECRET`.
3. **Signing key:** run `npm run keys:generate`, commit `keys/<id>.pub.jwk`, run
   `npx wrangler secret put SUBMISSION_SIGNING_KEY < <id>.private.jwk`, then delete the private file.
4. **Branch ruleset on `main`:** require a pull request with 1 approval and Code Owner review,
   require the `check` and `level-pr` status checks, and block force pushes.
5. **Actions:** keep "Require approval for first-time contributors" on (the default).

## License

[ISC](LICENSE), covering the original game's code, art and sounds and this rebuild.
