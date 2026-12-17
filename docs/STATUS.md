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
| 6.12–6.13 | Volumetric cloud work (another agent): cost controls, Cloud Lab, sun position control, cloud genera, sunset light on clouds |
| 6.14.0 | Tier-change freeze fixed (no live frames while applying; longest stall ~1.3–1.6 s on a P1000), traffic on curved roads, top-down strafing, the front door (title, pause, Options with Point/Classic steering) and the map leftovers (power lines, yard clutter, signal glows) wired into the game |
| 6.16.0 | GPU occlusion culling (`OcclusionCuller`, two-phase Hi-Z, WebGPU) for any game's instanced batches; used by Render Lab's forest; Curbside left out (`docs/OCCLUSION_STUDY.md`: nothing to gain in the City) |
| 6.17.0 | Per-instance view culling (`InstanceCuller`, CPU, both backends) of Curbside's city-wide batches, traffic and props; skid marks culled when out of view. Phone: 14–41 fewer draws, 0.1–0.26 ms GPU and up to 1.5 ms CPU saved |
| 6.17.1 | Uniform uploads merged (1,557 → 317 `writeBuffer` calls a frame in Render Lab); backlog items 2 (shadows: 0.2 ms on Phone, caster culling saves nothing) and 3 (Render Lab is GPU-bound, not CPU-bound) measured |
| 6.17.2 | Phone post chain: FSR skips its 1:1 EASU stage after FXAA, four full-screen passes become two (frame GPU 3.02 → 2.55 ms on a P1000); `scripts/post-pass-probe.mjs` |
| 6.17.3 | Latched SSR and motion blur idle at strength 0 (High: dry and on foot 9.14 → 8.39 ms GPU on a P1000), no compile when they turn on |
| 6.17.4 | `perf.textureMemory()`; vehicle decal atlas at 1024 px on Phone/Low (textures 92.5 → 80.5 MB); texture streaming measured, not needed |
| 6.19.0 | Night sky: planets, comets, meteor showers, solar and lunar eclipses (`world/solarSystem`, `meteors`, `eclipses`); contrails (`world/contrails`, GPU-aged trails); cloud shape repetition broken; audio fixes from `docs/AUDIO_REVIEW.md` (hidden-tab suspend, `AudioBus.setVolume`, voice disposal) |
| 6.20.0 | Cloud Lab observe mode (a showcase of every cloud type, photo match and special sky); visible lightning (`LightningSystem`, `GameSky.lightning`); `WeatherSound` (rain, wind, thunder by distance); `GameSky.snow`; rain and snow falling in Cloud Lab |
| 6.21.0 | Post chain (backlog item 0 finished): SMAA's blend in the output pass (`InlineSmaaNode`), 8-bit AA buffers, bloom without its source copy, no clears before full-screen passes on immediate-mode GPUs; High 9.83 → 8.22 ms, Medium −17%, Phone −4% (P1000). `?gputime` fixed (lost in 6.18.0's in-page host); `post-pass-probe.mjs` counts every render call; `post-shot-compare.mjs` |
| 6.22.0 | Performance backlog items 4, 5, 6, 8: screen-size LOD beyond trees (auto-simplifier, box proxies, block impostors); `GpuBudgetGovernor` (opt-in, zero-compile; High chase 13.40 → 8.67 ms at a 5.5 ms target on a P1000); distant Lambert material LODs and a reusable Software VRS node; `ShaderWarmupCache` (0 stalls > 250 ms, WGSL identical across visits) |
| 6.23.0 | God rays through cloud gaps (cloud transmittance in the shaft mask; `godRaysStrength` / `godRaysSpread`); seven Cloud Lab photo matches, open-sea Land toggle, no glint under a hidden sun, observe never inside a mountain; denser Cumulonimbus; Curbside's Low Key shark bites only swimmers |
| 6.23.1 | Atmosphere IBL baked on WebGL 2 too (the domes were clipped out: glossy surfaces reflected a black sky); god rays smoothed; Cloud Lab sea reflects the sunset, stronger shafts, smoky sun's disc visible |
| 6.23.2 | Curbside map switches 2–3× faster: the same material makes the same WGSL (stable buffer names, sorted uniforms, storage instance matrices), sky textures baked once a page, versioned downloads kept, KTX2 workers freed with their map; per-step boot timings and `scripts/crossing-probe.mjs` |
| 6.24.0 | Clustered forward local lighting (`ClusteredLightManager`: up to 254 point and spot lights in two fixed textures, no recompiles, WebGPU and WebGL 2); the feature catalog `examples/features/` with a shared lab shell and six feature pages (clustered lighting, explosions, colour grade, weather, water that reacts, night streets) |
| 6.25.0 | Sky irradiance probes (clouds shape the ambient light) and far fog past the froxels, Cloud Lab controls; five more feature pages and the catalog scrolling on phones; 7.0 split Steps 1–2 done and 7 of 9 Render Lab files out of the engine (breaking: their exports leave `fresnel-engine/webgpu`) |
| 6.26.0 | Fixes found while building the feature pages: terrain patch-border lines, virtual shadow map pages after a camera move, SSR reflectivity on shared shaders, volumetric light with a still camera, GI bounce tinted by albedo (new `gi.uniforms.uStrength`), lightning under volumetric clouds |
| 6.26.1 | Feature pages: loading screens with each page's start-up steps and progress (errors shown instead of a black screen); pages that drive the renderer directly size their canvas with `bindViewportResize`, so iPhone Safari no longer shows them blank until the first tap |
| 6.27.0 | 7.0 split Step 4 complete (9/9 Render Lab exhibits moved out of `src/` into `examples/render-lab/exhibits/`; `computeGpu.ts` and `perfLab.ts` removed from `fresnel-engine/webgpu`, while `SoftwareVrsNode` and `buildBatchHDebugNode` stay exported via `post/vrs`) |
| 6.28.0 | 7.0 split Step 5 complete (5 additive genre-kit subpath exports: `fresnel-engine/{urban,vehicles,characters,combat,stylized}` in `src/kits/`, `vite.lib.config.ts`, `package.json` `exports`, and in-repo aliases; transitional root re-exports kept until `7.0.0`); mobile panel scroll/width fixes |
| 6.11.0 | Phase 6: the original's weather cycle (rain, storms, Northridge snow), rain light, wet City streets with puddles, ripples and lamp streaks, night steam, see-through roofs, water rings and wakes |

## What is left, in suggested order

1. **UI and story port, phases 3–5** (`docs/UI_STORY_PORT_PLAN.md`). Phase 2 is in the game as of 6.14.0: the title, pause,
   countdown, and Options with Point/Classic steering. Ready to wire next:
   - story logic: cold open, jobs, CRED and perks, saves (`examples/curbside-city/story/`, `docs/WIRING_TASK12_STORY.md`);
   - HUD screens: WASTED/BUSTED, the full HUD, shop and progress sheets (`docs/WIRING_TASK13_UI_SCREENS.md`);
   - weather in saves (`CurbsideWeather.save()`/`restore()`), once the save is wired.
2. **Small parity fixes** (see Known gaps below): title gating, police ragdolls, the player knocked down by gunshots.
3. **Performance backlog** (`docs/OPTIMIZATION_BACKLOG.md`): items 0–3 done or measured (6.17.0–6.17.3; the post chain, item 0, finished in 6.21.0: High −16%, Medium −17%); item 7 measured (6.17.4); items 4, 5, 6 and 8 done in 6.22.0.
4. **7.0 split, step 2** (`docs/SPLIT_7_0.md`, `tests/dependencyRules.test.ts`), then revisit building heights
   (currently downtown ×1.55, arts ×1.15, others ×1.05).
5. **Known gaps:**
   - **iPhone WebGPU crash after crossing back to a map** (user report, 6.14.0; defended in Unreleased, not confirmed on an iPhone): after City → Low Key → City by bridge, every frame threw `Render frame error (WebGPU): createCommandEncoder`. Not reproduced headless: 4 crossings in Chromium (SwiftShader WebGPU, phone tier) kept the device, JS heap 105–142 MB, the GPU process 650–750 MB (peak 875 MB), no errors; WebKit isn't installable here. What changed:
     - before a crossing (or a map switch) navigates, the loop stops and the page lets go of its GPU (`gpuRecovery.ts` `releaseThenGo` → `GamePipeline.release()`: three disposed, the device destroyed);
     - a lost device or context, or a frame that throws, stops drawing (`GamePipeline.failed`, one report) and reloads once into the same map behind the loading screen and mist, play kept (`Crossing.snapshot()`: car, health, stars, hour, weather, the spot); a second loss within 150 s shows one card with a reload. Simulated headless (`device.destroy()`, and `createCommandEncoder` made to throw): recovered into the same map at the same spot in ~1 s plus the load; before, a throw froze the game under the error text and a `destroy()` went unreported (logs, captures and scripts in `docs/fix-6141/`);
     - traffic comes back round the player at most 4 per 0.25 s and never onto a causeway lane into its dead end (arriving put 20–26 of 62 cars on the bridge at once).
     Still to confirm on an iPhone: that the release before navigating ends the losses, and that the recovery reload itself fits in iOS's memory. Police still don't follow across, so a bust in progress ends at a crossing or a recovery (the stars carry);
   - **water rings on bridges** (fixed in Unreleased): the bodies' rings, wakes and splashes (and the tyres' no-marks test) use the original's `islandWater(...).wet`: not on a causeway or a pier's deck. Checked on the City's and Low Key's causeways (tests; phone chase captures before/after in `docs/fix-6141/`); a raised deck over water (none on these maps) would need the body's floor passed in (`waterAt(x, z, y)` takes it);
   - **tier-change stalls left (6.14.0):** two single-shader builds still take 0.7–1.6 s on a P1000 (`curbside-island-ground`, `curbside-island-paving`; `docs/tier-freeze-fix/REPORT.md`). Splitting those materials would remove them;
   - **title gating:** the port's title shows CHARACTER and HOW TO PLAY, which the original keeps hidden until they're unlocked;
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
