# Fresnel Engine × Curbside port — status and handoff

Where the Curbside 1:1 port stands, what is left, and how the work has been checked. Read this first when picking
the work up in a new session. The original game (`pydron-bot/curbside`) is the reference and is never modified
(`docs/PORTING_1TO1_GUIDELINES.md`).

## Releases so far (6.x)

| Release | What it brought |
|---|---|
| 6.1–6.6 | Port phases 1–5: ramps and stunts, loose ground and two-wheelers, vehicle damage, car visuals and audio, time of day and lamps, knockable props and wall breaches |
| 6.6.1 | Vehicle and AI collisions, cameras, crowds, knockdowns |
| 6.7.0 | 18-bone humanoid people (`src/assets/humanoid/`, `npm run build:people`) |
| 6.7.1 | Phone draw culling, tier-sized pools, handling sliders and steer shaping, Kenney backdrop, split design (`docs/SPLIT_7_0.md`) |
| 6.7.2 | Phone menu scroll, busted/wasted respawn, chase orbit, siren and hurt screen edges |
| 6.8.0 | Look parity: the original's grade, bloom, neon and paint; story logic, UI kit and screens, Phase 6 modules |
| 6.9.0 | Active ragdolls (player and pedestrians); explosions, fire and smoke on `EffectsSystem` with SFX Lab flipbooks |
| 6.10.0 | Map fidelity: the original's island builders (paving, buildings, ground, water, models, Northridge forest and relief) |
| 6.10.1 | Map edges: the City ends at the sea, bridges over open water with crossings to the next map, the original's sky; first-person tracer fix; time-sliced prewarm |
| 6.11.1 | Front-door screens (title, pause, character, how to play, versions, rotate, countdown) and Classic touch steering as standalone modules, unwired; tier-change re-trace |
| 6.11.0 | Phase 6: the original's weather cycle (rain, storms, Northridge snow), rain light, wet City streets with puddles, ripples and lamp streaks, night steam, see-through roofs, water rings and wakes |

## What is left, in suggested order

1. **Map leftovers in the game.** `examples/curbside-city/island/islandClutter.ts`, `powerLines.ts`, `signalGlows.ts`
   (from `ext/map-leftovers`, data checked 1:1 by `tests/mapLeftovers1to1.test.ts`) are not wired. Wire them with
   `docs/WIRING_TASK22_MAP_LEFTOVERS.md` if present, then compare in the game against the original: their demo
   screenshots were not matched views.
2. **UI and story port** (`docs/UI_STORY_PORT_PLAN.md`, phases 2–5). Ready to wire:
   - the UI kit (`src/ui/`) and settings model (`examples/curbside-ui/`);
   - story logic (`examples/curbside-city/story/`, `docs/WIRING_TASK12_STORY.md`);
   - HUD screens (`docs/WIRING_TASK13_UI_SCREENS.md`).
   Also ready to wire (6.11.1):
   - the front-door screens in `examples/curbside-city/ui/` (`docs/WIRING_TASK25_FRONT_DOOR.md`);
   - Classic touch steering in `src/ui/touchControls.ts` (`docs/WIRING_TASK26_CLASSIC_STEERING.md`).
3. **7.0 split, step 2** (`docs/SPLIT_7_0.md`, `tests/dependencyRules.test.ts`), then revisit building heights
   (currently downtown ×1.55, arts ×1.15, others ×1.05).
4. **Known gaps:**
   - **map edges (6.10.1):**
     - there's no sea to swim or sink in: cars and people driven or walked off the shore stay on the water;
     - people can walk the causeways;
     - the causeways' shape nodes may make bridge traffic stop for crossings; unchecked;
     - the buoys don't bob;
     - no jersey barriers at Northridge's closed north road;
     - police don't follow a wanted player across a crossing;
     - phone night lighting is brighter than the original's;
   - **weather and world effects (6.11.0):**
     - fireworks, searchlights, sprinklers and flyovers (`src/world/worldEffects.ts`) are not wired;
     - weather isn't saved, because the story save isn't wired into main.ts (`CurbsideWeather.save()`/`restore()` are ready);
     - steam puffs are soft discs, not the original's textured wisps;
     - snowflakes are world-sized, at most 280 against the original's 900;
     - tyre spray in the rain is wired but not visually confirmed;
     - on high tiers, rain switches SSR on during real showers (existing behaviour);
   - **no strafing on foot in top-down view.** With the mouse aiming, WASD walks toward the cursor instead of
     moving in screen directions. In the original, on-foot movement and aim are separate and both screen-relative
     (`src/core/input.ts`: `move` is screen-relative with y = screen-up, `aim` is a separate screen-relative vector), so
     the player can walk one way and aim another. In the port, `examples/curbside-city/main.ts` (~4378) already passes
     `cameraYaw: 0` in the classic overhead view, so the coupling is probably in `player.update` or the mouse-aim
     path (the character turning to the cursor and moving along its facing). Fix it so movement stays screen-relative
     while the body/aim faces the cursor, as in the original, and keep the 1P and chase views as they are;
   - **traffic ignores curved roads.** On Low Key and Northridge, cars drive the straight line between two junctions,
     across a curve's grass and verges. The cause is `RoadGraph.fromNetwork` (`src/ai/roadGraph.ts`), which drops each
     edge's `via` curve points, so edges are straight and `lanePosition` interpolates linearly; only the paving follows
     the curve. Fix it the way the original does (its `world/roadGraph.ts` lanes follow the via polyline); one option is
     shape nodes along the sampled curve that are never junctions, signals, crosswalks or spawns. Check every consumer of
     `city.graph`: traffic, parked cars, crowd sidewalks and crossings, radar, stingers, ramps, wildlife. The City has no
     curves and must stay unchanged;
   - getting shot doesn't knock the player down;
   - police officers still fall with the clip, not the ragdoll;
   - bridges and Test Lake's overpass are drawn flat;
   - forest has no far LODs or sway;
   - the Northridge barn roof is a slightly greyer teal than the original's;
   - **the tier-change freeze is not fixed** (`docs/tier-freeze-retrace/REPORT.md`, Quadro P1000 on 6.10.1):
     - The 6.10.1 time-slicing (`RECORD_SLICE_MS` in `gamePipeline.ts`) does slice the background apply and the Curbside prewarm into 55–106 ms tasks, and the switch ends 9–12% sooner.
     - The longest freeze grew to 10.0 s (WebGPU) / 12.2 s (WebGL 2), and the loading-screen prewarm got 8–20% slower.
     - Cause: the game's own frame (`renderFrame` → `post.render`) still renders while `pipeline.isApplying` is true. It sees the changed scene, shadows and pools and compiles everything synchronously in one task, followed on WebGPU by a 3.3 s `writeBuffer`. The slicing's yields give that frame more chances to slip in.
     - Suggested fix: don't render live frames while applying (hold the last frame under the notice, as `startAsyncApply`'s doc says).
     - Then re-check the loading prewarm cost; if it stays slower, raise `RECORD_SLICE_MS` for the loading screen only.
     - Re-trace on real hardware after the change.

## How releases are checked

1. `npm version X --no-git-tag-version && npm run version:sync`, and rename `## Unreleased` to `## X` in CHANGELOG.md.
2. `npm run verify` (typecheck, all tests, library and demo builds).
3. `rm -rf dist && npx vitest run` (tests must not depend on build output).
4. `npm run test:smoke -- --port=<p>` must print `all pages clean`.
5. `npm run bench:ci -- --port=<p>` must print `benchmark clean`:
   - phone budget ≤165 draws and ≤310k tris per frame across all passes;
   - 0 pipeline compiles after warm-up;
   - WebGPU and WebGL 2.

   Run it alone: other browsers on a 4-core box make it time out.
6. Visual claims are checked with side-by-side captures, port vs original, at the same spot, hour and weather. Use
   Playwright `devices['iPhone 13 landscape']` for phone views (the original only plays landscape). Wait for
   `#cs-loader.done` before input, and use CDP `Input.dispatchTouchEvent` for touch (scroll gestures don't work
   headless). The original is driven through `globalThis.__ub` (`startGame`, `look.time`, `player`, `rig.snapTo`, `fx.setRain`).
7. Commit, then fast-forward `main` and push it.

## Branches

| Branch | State |
|---|---|
| `main` | Released work only |
| `ext/*` | The other machine's task branches: reviewed, then merged into a release |
| `ext/tier-freeze-trace` | Keeps the 40–45 MB raw trace JSONs; only its report went into `main` |
