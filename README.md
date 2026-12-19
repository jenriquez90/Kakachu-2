# Kakachu Remastered

## Jump and evade, with maps made by the community

![Kakachu](public/assets/image/LogoBlackWithAlpha.png 'Kakachu')

Jump over toilet paper and plungers, eat a chili to become Super Kakachu, and
play maps that other players built. Anyone can make a map in the in-browser
editor and submit it. Once a maintainer approves it, it's published for
everyone automatically.

### ▶️ [Play now at jenriquez.dev/kakachu](https://jenriquez.dev/kakachu/) · 🛠️ [Make a level](https://jenriquez.dev/kakachu/editor)

**Controls:** <kbd>Space</kbd> / <kbd>↑</kbd> / tap to jump · <kbd>P</kbd> pause ·
<kbd>M</kbd> mute · <kbd>Enter</kbd> retry · <kbd>Esc</kbd> back to the map list

## Make your own level

No coding needed: everything happens in the browser. You need a free
[GitHub account](https://github.com/signup) to submit.

1. **Open the [level editor](https://jenriquez.dev/kakachu/editor).** Give your map a name and enter your
   **GitHub username**. Set the length, speed and sky colour if you like.
2. **Place obstacles.** Pick a tool (or press <kbd>1</kbd>–<kbd>6</kbd>) and click the timeline:
   - **Paper** sits on the ground. Jump over it.
   - **Plunger (low)** hops toward you and lands where you stand. Jump over it.
   - **Plunger (high)** leaps over your head. Usually you should _not_ jump.
   - **Chili** gives 10 seconds of invincibility; obstacles you touch get knocked away.

   Drag items to move them, scroll to pan, <kbd>Ctrl</kbd> + scroll to zoom, <kbd>Delete</kbd> to remove.

3. **Watch the Checks panel.** It tells you if the map can't be finished or if a jump needs
   frame-perfect timing, and points at the spot. **Watch a solution** shows one way through.
4. **Test play it** (<kbd>T</kbd>) and finish it once. Submitting unlocks after that.
5. **Submit.** Solve the quick human check, then click **Submit to the community**. GitHub opens
   with your map file filled in (or copied to your clipboard if it's large). Click
   **Commit changes… / Propose changes**, then **Create pull request**. Don't edit the file: it's
   signed, and any change breaks the signature.
6. **Wait for review.** A bot checks your map and comments a **Play this map** link. When a
   maintainer approves, the map is merged and published automatically, and the bot comments again
   with a link once it's live.

Your draft is saved in your browser, and **Download .json** keeps a copy. To update a published
map, import it, edit, and submit again with the same id. Only the original author can. See
[CONTRIBUTING.md](CONTRIBUTING.md) for the rules and limits.

## Credits

Kakachu-2 is a rebuild of [**Kakachu**](https://github.com/J-C-L-G/Kakachu)
(2015–2016) by [J-C-L-G](https://github.com/J-C-L-G) and
[jenriquez90](https://github.com/jenriquez90). All art and sounds come from the
original game, and its full commit history is kept in this repository.

## How it works

```
editor ─► captcha (Turnstile) ─► Worker /api/submission ─► signed map ─► GitHub PR
PR ─► "Map check" (schema · solver · signature · author) ─► maintainer approves
approve ─► "Map auto-merge" re-checks everything ─► merges (a push to main)
push to main ─► Deploy: test, build (hashed map files + manifest) ─► Cloudflare ─► smoke check ─► "live" comment on the PR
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
npm run dev          # game at http://localhost:5173/kakachu/, editor at /kakachu/editor.html
npm test             # unit tests
npm run test:e2e     # Playwright smoke tests (npx playwright install chromium first)
npm run typecheck && npm run lint
```

To try map submission locally:

```sh
npm run keys:generate -- --dev   # writes .dev.vars (test captcha + dev signing key)
npm run worker:dev               # builds, then serves site + API on http://localhost:8787/kakachu/
npm run dev                      # in another terminal; /api is proxied to the Worker
```

Other scripts: `npm run levels` (validate maps, build the manifest),
`npm run levels:format`, `npm run check:level-pr` (what CI runs on map PRs),
`npm run smoke -- <url>` (post-deploy check).

**Animation** is frame-based: each character has a sprite sheet in `public/assets/sprites/`
(frames left to right: eyes open → shut), plus sheets for Kakachu's flies and the clouds' eyelids.
`npm run sprites` regenerates them from the original art (needs `npx playwright install chromium`).
To use hand-drawn frames, edit the PNGs directly, keeping each sheet's size and frame order.

## License

[ISC](LICENSE), covering the original game's code, art and sounds and this rebuild.
