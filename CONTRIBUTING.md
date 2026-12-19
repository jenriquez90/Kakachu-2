# Contributing

## Make a map (no coding needed)

1. Open the **map editor** (`/editor.html` on the site).
2. Name your map and enter your **GitHub username**. You need a free GitHub account to submit.
3. Pick a tool and click the timeline to place obstacles:
   - **Paper**: sits on the ground. Jump over it.
   - **Plunger (low)**: hops toward you and lands where you are. Jump over it.
   - **Plunger (high)**: leaps over your head. Usually you should _not_ jump.
   - **Chili**: 10 seconds of invincibility. Obstacles you touch get knocked away.
4. Watch the **Checks** panel. It tells you if the map can't be finished, or if a jump
   needs frame-perfect timing. Use **Watch a solution** to see one way through.
5. **Test play** your map and finish it once. Submitting is only allowed after that.
6. Solve the human check (captcha) and click **Submit to the community**.
7. GitHub opens with your map file filled in (or ready to paste). Click
   **Commit changes… / Propose changes**, then **Create pull request**. Don't edit the file,
   or its signature will no longer match.
8. A bot comments with the check results and a **Play this map** link. A maintainer plays it.
   Once they approve it, it's merged and published automatically, and the bot comments again
   with a link when it's live, usually within a few minutes.

### Rules for maps

- Only the existing Kakachu art: papers, plungers and chilis.
- Must be finishable without frame-perfect jumps. The solver checks this.
- Keep names and descriptions friendly. Maintainers decline anything offensive or spammy.
- One map per pull request. To update your map, submit it again from the editor with the
  same id; only the original author can change a map.

### Limits

Length 1,800–24,000 px · speed 180–600 px/s · up to 150 items · chilis at least 150 px
apart · nothing in the first 600 px or the last 100 px.

## Code contributions

```sh
npm install
npm run dev
npm run typecheck && npm run lint && npm test
```

- `src/core`: the deterministic simulation, schema, solver and signing. No DOM. Shared by everything.
- `src/game`: the browser game (renderer, audio, input, menus).
- `src/editor`: the map editor.
- `src/worker`: the Cloudflare Worker (submission API).
- `scripts`: map build, CI checks, key generation, smoke check.

Gameplay changes that alter the simulation can make existing maps unbeatable. CI rebuilds
and re-solves every map, so `npm test` will tell you.

Never put user-provided text into `innerHTML`. Lint blocks it; use `textContent` or the
`h()` helper.
