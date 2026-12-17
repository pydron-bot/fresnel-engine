# Fresnel Engine × Curbside port — status and handoff

Where the Curbside 1:1 port stands, what is left, and how the work has been checked. Read this first when picking
the work up in a new session. The original game (`pydron-bot/curbside`) is the reference and is never modified
(`docs/PORTING_1TO1_GUIDELINES.md`).

## Releases so far (6.x–7.0)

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
| 6.11.0 | Phase 6: the original's weather cycle (rain, storms, Northridge snow), rain light, wet City streets with puddles, ripples and lamp streaks, night steam, see-through roofs, water rings and wakes |
| 6.11.1 | Front-door screens (title, pause, character, how to play, versions, rotate, countdown) and Classic touch steering as standalone modules, unwired; tier-change re-trace |
| 6.12–6.13 | Volumetric cloud work (another agent): cost controls, Cloud Lab, sun position control, cloud genera, sunset light on clouds |
| 6.14.0 | Tier-change freeze fixed (no live frames while applying; longest stall ~1.3–1.6 s on a P1000), traffic on curved roads, top-down strafing, the front door (title, pause, Options with Point/Classic steering) and the map leftovers (power lines, yard clutter, signal glows) wired into the game |
| 6.15.2 | Curbside: no water rings on bridges; the page frees its GPU before a crossing and recovers once from a lost GPU; arrival traffic paced like the original |
| 6.16.0 | GPU occlusion culling (`OcclusionCuller`, two-phase Hi-Z, WebGPU) for any game's instanced batches; used by Render Lab's forest; Curbside left out (`docs/OCCLUSION_STUDY.md`: nothing to gain in the City) |
| 6.17.0 | Per-instance view culling (`InstanceCuller`, CPU, both backends) of Curbside's city-wide batches, traffic and props; skid marks culled when out of view. Phone: 14–41 fewer draws, 0.1–0.26 ms GPU and up to 1.5 ms CPU saved |
| 6.17.1 | Uniform uploads merged (1,557 → 317 `writeBuffer` calls a frame in Render Lab); backlog items 2 (shadows: 0.2 ms on Phone, caster culling saves nothing) and 3 (Render Lab is GPU-bound, not CPU-bound) measured |
| 6.17.2 | Phone post chain: FSR skips its 1:1 EASU stage after FXAA, four full-screen passes become two (frame GPU 3.02 → 2.55 ms on a P1000); `scripts/post-pass-probe.mjs` |
| 6.17.3 | Latched SSR and motion blur idle at strength 0 (High: dry and on foot 9.14 → 8.39 ms GPU on a P1000), no compile when they turn on |
| 6.17.4 | `perf.textureMemory()`; vehicle decal atlas at 1024 px on Phone/Low (textures 92.5 → 80.5 MB); texture streaming measured, not needed |
| 6.18.0 | Curbside: crossings and map switches boot the far map in the same page (no reload, no title); UI port phases 3–4 (saves with weather, WASTED/BUSTED and perk cards, cold open, payphone jobs); map edges (swimming, sinking, bobbing buoys, Northridge barriers, police follow across a crossing, phone night lighting); title gating and police ragdolls; shader build stalls on tier change fixed |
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
| 7.0.0 | 7.0 split Step 6: examples and tests import the five kits; `fresnel-engine` and `fresnel-engine/webgpu` export core only (breaking; `docs/MIGRATION_7_0.md`, codemod in `scripts/codemod-7.0/`, shipped in the package) |
| 7.1.0 | Curbside UI & story port Phase 5: 1:1 `CurbsideProgressHud` (rolling cash, activity card, held banners), `CurbsideShopSheet`, `CurbsideStatsSheet`, `CurbsideResultsCard`, live-world `CurbsideTalkPanel`, `CurbsideThreatIndicators`, plus `WantedHudWidget`/`ScoreHudWidget`/`AreaCardWidget`/`StampBanner` wired into `game.ts` |
| 7.2.0 | Curbside polish: midnight fireworks, rooftop searchlights, plaza fountains and lawn sprinklers, flyover shadows wired 1:1; steam as noise wisps (effects batch `STEAM`), water drops (`DROP`); the original's 900 screen-sized snowflakes; causeways checked (no walkers, no phantom stops) and two leaks onto them fixed |

## What is left, in suggested order

1. **Performance backlog** (`docs/OPTIMIZATION_BACKLOG.md`): items 0–3 done or measured (6.17.0–6.17.3; the post chain, item 0, finished in 6.21.0: High −16%, Medium −17%); item 7 measured (6.17.4); items 4, 5, 6 and 8 done in 6.22.0; items 9–10 remain.
2. **Building heights:** revisit them (currently downtown ×1.55, arts ×1.15, others ×1.05). The 7.0 split is done (`docs/SPLIT_7_0.md`) and UI & story port Phases 1–5 are in the game (`6.14.0`–`7.1.0`).
3. **Known gaps:**
   - **iPhone WebGPU crash after crossing back to a map** (user report, 6.14.0; defended in 6.15.2, not confirmed on an iPhone): after City → Low Key → City by bridge, every frame threw `Render frame error (WebGPU): createCommandEncoder`. Not reproduced headless: 4 crossings in Chromium (SwiftShader WebGPU, phone tier) kept the device, JS heap 105–142 MB, the GPU process 650–750 MB (peak 875 MB), no errors; WebKit isn't installable here. What changed:
     - before a crossing (or a map switch) navigates, the loop stops and the page lets go of its GPU (`gpuRecovery.ts` `releaseThenGo` → `GamePipeline.release()`: three disposed, the device destroyed);
     - a lost device or context, or a frame that throws, stops drawing (`GamePipeline.failed`, one report) and reloads once into the same map behind the loading screen and mist, play kept (`Crossing.snapshot()`: car, health, stars, hour, weather, the spot); a second loss within 150 s shows one card with a reload. Simulated headless (`device.destroy()`, and `createCommandEncoder` made to throw): recovered into the same map at the same spot in ~1 s plus the load; before, a throw froze the game under the error text and a `destroy()` went unreported (logs, captures and scripts in `docs/fix-6141/`);
     - traffic comes back round the player at most 4 per 0.25 s and never onto a causeway lane into its dead end (arriving put 20–26 of 62 cars on the bridge at once).
     Still to confirm on an iPhone: that the release before navigating ends the losses, and that the recovery reload itself fits in iOS's memory. Since 6.18.0 a crossing boots the far map in the same page instead of navigating, so the check on an iPhone should cover that path too;
   - **map edges:** done in 7.2.0 (`tests/causewayEdges.test.ts`, `scripts/world-fx-probe.mjs --views=edges`): no
     walks, crossings or signals on a causeway; 90 s of traffic and walkers round each bridge (City, Low Key; Northridge
     has none) put no walker on a deck and no car braking to a stop at a shape node. Two leaks fixed: city scenes were
     staged on causeway pieces, and a walker calming down with no sidewalk in reach kept its old walk (the original's
     reach is 240 m, then they stand);
   - **weather and world effects:** wired in 7.2.0 (`examples/curbside-city/curbsideWorldFx.ts`). Still open:
     - rain tyre spray: still not seen in a shot (the probe's storm view, wetness 1, had no car driving past);
     - the port's overhead camera on foot is 18–25 m (the original's 27–31 m on a desktop, 20–24 m handheld) and
       downtown is drawn ×1.55 tall, so on foot the searchlight lamps (roof + 1.2 m) sit about at the eye; in a car
       (26 m and up) they're below it. Fireworks are kept 5 m under a top-down camera. Belongs with item 3;
     - on high tiers, rain switches SSR on during real showers (existing behaviour).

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
