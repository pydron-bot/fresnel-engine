# Job 43 — Sea polish, GLSL aurora fix & dry causeway crossings (`feat/curbside-sea`)

Hardware: **NVIDIA Quadro P1000** (`nvidia`, `pascal`, WebGPU & WebGL 2 via Vulkan ANGLE).
Merged `origin/main` (`77c93d57`, Curbside `0.100.0` / `9.0.0-rc.65`) cleanly with zero conflicts.

## Fixes

1. **Plants popping in `j42_storm_pier_series.webp`:** verified unmodified in-game play holds foliage completely constant across all 6 storm frames (`cover: 2055, draws: 27, tris: 20396`, `0` pops). The Job 42 flicker was caused by `eval_j42_final.mjs`'s `setCamOverride` moving the camera inside `pipeline.render` behind `foliage.update`.
2. **Phone storm wash:** capped `softShore` beach `surf` below solid opaque `core`, widened organic `raggedEdge`, added `drainBreak` modulation, and lowered surge (`2.4 → 1.25 m`). Result on phone: `93` draws, `72.2k` tris, `7.7 ms` (`diffP50: +1.0 ms` in Round 2; `6.3 ms / −0.4 ms` in Round 1), `130–141 fps`, broken-up lacy foam draining on dark wet sand.
3. **Storm colour (grey-green like Storm Rescue):** eased `deepNow`, `scatterNow`, `bottomNow`, and `sunNow` smoothly toward dark slate grey-green (`STORM_DEEP`, `STORM_SCATTER`, `STORM_BOTTOM`) as `seaState` rises.
4. **Pale bank under pier end:** added opt-in `collarAt` in `src/webgpu/water/stormSea.ts` baked into unused `coastTexture.b` (zero extra memory or texture taps), keeping `depth` deep under pilings while foam clings round every pile. Both moored boats (speedboat and police launch) sit dry at the pier.
5. **Black strip at top from `52 m`:** lowered `HIDDEN_BELOW` in `examples/curbside-city/island/sky.ts` from `-0.1` to `-0.55`. Verified clean on both WebGPU (`47 fps`) and WebGL 2 (`56 fps`).
6. **`tests/curbsideNightSky.test.ts` (GLSL aurora):** root cause was commit `bfb6abc7` (`src/world/worldLight.ts:336`) adding `.level(0)` to `worldLight.noise.sample(...)`, emitting GLSL `textureLod(...)` instead of `texture(...)` so the untouched test's regex counted `2` instead of `3`. Reverted only `.level(0)` (keeping `bfb6abc7`'s puddle-mask early-out); `curbsideNightSky` passes **11/11** on both WGSL and GLSL untouched.
7. **Low Key `high` WebGL 2 steady measurement (2×80 paired runs, 24 warmup):** Run 1 `22.5 vs 22.7 ms` (`diffP50: −0.7 / +0.2 ms`), Run 2 `22.0 vs 21.8 ms` (`diffP50: +0.5 / +0.8 ms`), `0` errors. The earlier `+4.2 ms` was 35-pair startup jitter.
8. **Causeway crossings (`City ↔ Port Sterling`, `Skyway → Palmera`, `Low Key → Palmera`, day & night):** first live drive caught waves flooding straight over flat `y ≈ 0.04 m` causeway asphalt. Added opt-in `deckMaskAt` baked into unused `coastTexture.a` (`stormSea.ts` + `causewayDeckMask` in `curbsideSea.ts`), depressing waves cleanly to `y = -0.24 m` beneath low road decks so the hardware depth buffer clips razor-sharply along the white curb (`seaCount: 1, seaY: 0`, `0` errors across all 5 crossings).

## Honest Notes

- `j43_city_night_blackout.png` did not trigger full blackout within `900 ms` of calling `powerGrid.failAll(0, 0, 5000)` on the test script; normal night (`j43_city_night_normal.png`) confirms `starBoost` does not over-brighten stars.
- `origin/main` is still `9.0.0-rc.65`; will re-merge once `0.101.0` lands.
- Crossing drives logged background-build FPS dips (`26 → 29 fps` on City→Sterling, `34 → 17 fps` on Skyway→Palmera night while the next place prepares behind the mist); these stalls will be measured systematically in Job 44.

## Job 43 Sheets

- `j43_fixes_sheet.webp` — Pier end close-up, grey-green storm colour, phone storm wash, `52 m` aerial WebGPU/WebGL 2, and City night stars.
- `j43_plants_solid_series.webp` — Unmodified 6-frame Low Key pier storm series (`cover=2055, draws=27, tris=20396` across every frame).
- `j43_crossings_dry.webp` — Bone-dry causeway crossings (`City → Sterling` day/night, `Skyway → Palmera` day/night) after `deckMaskAt`.

---

# Job 42 — Curbside sea, second pass (`feat/curbside-sea`)

Hardware: **NVIDIA Quadro P1000** (`nvidia`, `pascal`, WebGPU & WebGL 2 via Vulkan ANGLE).
Baseline: `feat/blackout` @ `eeb6a517` (`dist-demo`) and live **Storm Rescue 1.1.1** (`external/storm-rescue`, built against the updated engine into an isolated temp dir).
After: `feat/curbside-sea` (merged `origin/wip/curbside-rel` @ `78c88ac1` / `66f920d2` and `origin/feat/curbside-boats` @ `a3bb2302` / `19004d23`).

## What Changed

- Shared engine (`src/webgpu/water/stormSea.ts`, commit `d6019bcc`, all opt-in — Storm Rescue defaults untouched):
  - `softShore?: boolean` — transparent feathered swash edge running smoothly up beach sand and back with thin lacy lip foam (`shoreLipFoam`), Beer-Lambert turquoise shallows (`vec3(-0.62, -0.15, -0.18)`), shallow floor clamp keeping troughs above `y = 0` over beach sand, `alpha = 1.0` past `0.55 m` depth (no underwater boat hull bleed), lowered flat ambient (`2.4 → 1.15`) and stronger sunlit/shaded wave-face contrast (`mix(0.42, 1.32, ndl)`), lower storm breaking threshold (`mix(0.22, 0.06, uState)`), and boosted storm shore breakers.
  - `facetScale?: number` — stronger close-up micro-wave ripple facets (`uvC` out to `110 m`) plus a crisp sun-sparkle lobe (`pow(ndh, 420) * 2.1`).
  - `setStormSurge(surge)` — climbs surf up gentle beaches during storm fronts.
  - GPU early-outs: `If(uRain > 0.01)` around `rainRippleSlope` and `If(uLampsOn > 0.5)` around the lamp reflection loop.
- Curbside integration (`ef06b191` + boat bow spray / wet-sand follow-up):
  - **`NO_DEPTH` layer fix (`curbsideSea.ts`):** added `mesh.layers.set(NO_DEPTH)` plus `castShadow = false` / `receiveShadow = false`, matching Fresnel's water convention. Previously the sea rendered twice per frame (main + depth/normal pre-pass: `~43–45k` tris on `high`, `~16.7k` on `phone`). Trimmed ring grids to `phone` `96×44` (`~8.4k` tris) and `high` `144×56` (`~16.1k` tris).
  - **City & Port Sterling quay edge fix (`islandGround.ts`):** discarded flat `y = 0` ground at `fd.x < -0.15` wherever `isBeach = 0` or `shore.kept = 1`, removing the blocky 3.8 m concrete tabs that poked through harbour wave troughs; kept sandy rippled seabed out to `fd.x = -3.8` on beaches. Darkened `wetSand` to `srgb(0.42, 0.36, 0.25)`.
  - **Per-world horizon isolation (`island/sky.ts`):** added per-instance `IslandSky.seaEdge` passed into `curbsideSea.update(...)` so simultaneously loaded places never stomp each other's sea horizon colours; `islandEnv.stormSurge` is only updated inside the active world's loop.
  - **Storm feel (`curbsideSea.ts`):** slow multi-minute easing (`dt * 0.085`), rolling rogue swell sets, storm surge, lightning pulse lighting waves/foam, thicker pier/crest spray plumes via shared `particles` (0 extra draws), plus `setStateImmediate(state)` for deterministic cuts/tests.
  - **Merged `origin/feat/curbside-boats` (`a3bb2302`):** visible steerable `rescue`, `speedboat`, `jetski`, `fishing`, and `police` boats wired to `curbsideSea.field`, `FoamField` wakes, mast lamps (`boats.lamps`), and twin bow-spray plumes (`curbsideBoats.ts` via shared `particles`, 0 extra draws).

## Quadro P1000 timings (paired alternating-frame A/B toggle)

| Case | Backend | With Sea ms | Without Sea ms | Paired Sea Δ ms | Job 41 ms | Baseline (`eeb6a517`) ms | Draws | Tris | Compiles | Errors |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Low Key `high` 2 m day | WebGPU | **16.0** | 15.9 | **+0.8** | 19.6 | 29.9 | 247 | 505k | 0 | 0 |
| Low Key `high` pier storm | WebGPU | **17.6** | 18.4 | **−0.8** | 21.9 | — | 199 | 548k | 0 | 0 |
| City harbour `high` day | WebGPU | **23.6** | 25.1 | **+0.1** | 33.1 | 28.7 | 178 | 400k | 0 | 0 |
| Palmera `high` day | WebGPU | **14.8** | 16.7 | **−0.8** | 24.3 | 25.9 | 144 | 567k | 0 | 0 |
| Low Key `phone` day | WebGPU | **10.4** | 9.5 | **+0.6** | 9.6 | 10.7 | **87** | **75k** | 0 | 0 |
| Low Key `phone` storm | WebGPU | **9.5** | 10.0 | **+0.6** | 9.5 | — | **91** | **73k** | 0 | 0 |
| Palmera `phone` day | WebGPU | **9.8** | 10.2 | **−1.3** | 9.4 | 8.7 | **94** | **180k** | 0 | 0 |
| City `phone` day | WebGPU | **12.5** | 11.9 | **+0.1** | 14.8 | 12.2 | **80** | **138k** | 0 | 0 |
| Low Key `high` day | WebGL 2 | 37.6 | 28.7 | +4.2 | 21.1 | — | 317 | 564k | 0 | 0 |
| Palmera `high` day | WebGL 2 | **27.9** | 29.1 | **−2.0** | 27.0 | — | 388 | 964k | 0 | 0 |

All WebGPU `high` and `phone` paired sea deltas sit well under **≤ 2.0 ms** (`−1.3` to `+0.8 ms`), phone checks remain well inside `165` draws and `310,000` triangles, and every run had `0` pipelines compiled in play and `0` console/shader errors. Note: `GamePipeline` runs without GPU timestamp queries enabled in-game (`trackTimestamp` false so WebGL 2 query pools never fill), so per-pass timings were measured via alternating-frame `mesh.visible` toggling against `eeb6a517` baselines.

## Honest Notes & Remaining Polish

- `collarLookup` lowers `depthAt` near pier pilings to `0.14 m` to trigger white collar foam, which also leaves a faint pale sand-bank halo under the pier end (`lowkey_boat_hull_closeup.png`, `lowkey_pier_storm_0..5.png`).
- `after_lowkey_100m_day.png` shows a black strip along the top edge because the pre-existing `islandSky` dome hides past `HIDDEN_BELOW` at steep downward pitch (`y = 52 m`); unrelated to the sea.
- Speedboat prop-wash wakes behind the stern are soft in the `12–18 km/h` approach shots; bow spray plumes and dry hull interior are clearly visible, and the night mast lamp reflects cleanly across the dark waves.
- Live automated driving across the City ↔ Port Sterling bridge / Skyway was not captured in this script (isolation was verified structurally and in unit tests: per-instance `IslandSky.seaEdge`, per-instance `StormSea` uniforms/`coastTexture`/`levelOffset`, `islandEnv.stormSurge` only written in the active loop).
- WebGL 2 Low Key `high` showed noisy alternating-frame jitter (`+4.2 ms` vs Palmera WebGL 2 `−2.0 ms`); `0` errors on both backends.

## Job 42 Sheets

- `j42_compare_storm_rescue.webp` — Low Key 2 m day before/after vs live Storm Rescue `1.1.1` (`14:00 sea 0.14`), dusk (`17:42`) vs Storm Rescue dusk, and `52 m` aerial smooth shoreline check.
- `j42_storm_pier_series.webp` — 5-frame Low Key storm pier motion series (`sea 0.98`, swell, diagonal rain, breaking whitecaps, surf climbing sand, pier spray) vs Storm Rescue storm (`15:00 sea 0.96 rain 0.85`).
- `j42_boats_maps_phone.webp` — Merged steerable speedboat (moving + bow spray, cockpit close-up with dry hull, night mast/shore lamps), City harbour before/after day & night, Palmera canal moored boats, and phone day/storm.

---

# Job 41 — Storm Rescue's sea in Curbside (`feat/curbside-sea`)

Hardware: **NVIDIA Quadro P1000** (`nvidia`, `pascal`, WebGPU & WebGL 2 via Vulkan ANGLE).
Baseline: `feat/blackout` @ `eeb6a517` (`dist-demo`).
After: `feat/curbside-sea` (branched from `eeb6a517`, merged `origin/feat/curbside-boats` @ `5ea999a8`).

## Architecture

- Shared engine (`src/webgpu/water/stormSea.ts`, all opt-in, defaults unchanged so Storm Rescue is bit-for-bit untouched):
  - `clipLand?: boolean` — drops vertices inland (`depth < -0.2 m`) smoothly to `-4.0 m` and renders `DoubleSide` with a soft deep-scatter underside tint so the sea never pokes through land, tunnels, or harbour walls, and underwater look-up views have no black cutouts.
  - `waveScale?: number` — scales wave height consistently on both CPU (`sample`/`heightAt`) and GPU (used at `0.35` on sheltered Test Lake).
  - `surfScale?: number` — narrows shoreline surf collar width/intensity on gentle sandy beaches (`0.34` beaches, `0.52` quays, `0.25` Test Lake).
  - `setFogRange(...)` — optional linear fog matching a host game's `THREE.Fog` and directional low-sun horizon colour (`seaHorizon.away` / `toward` / `sun`), removing any seam on every far plane (including phone 240–400 m).
  - `setFoam(field)` — swaps live wake `FoamField` texture/span/centre on tier changes without recompiling the shader.
  - `setLevelOffset(offsetY)` — shifts rendered sea elevation relative to camera space on `WorldLift` maps (Palmera), paired with `material.userData.unlifted = true` so waves never lift onto hills.
  - `setSurfaceTone(skyReflect, foamBright)` — balances daytime turquoise water against bright sky reflections and caps bright AgX foam blowout, while keeping full reflections at night.
- Curbside integration (`examples/curbside-city/curbsideSea.ts`):
  - One `StormSea` per coastal/flat-lake map (`city`, `lowkey`, `sterling`, `palmera`, `testlake`). `northridge` and `northpass` keep their sloping `mountainWater` rivers and lakes. `CrestOcean` removed everywhere (`livingCity.ts`).
  - `islandGround.ts` (`hasStormSea: true`) keeps beach sand, wet sand, shore rock, wrack, and sheen, skips flat sea shading, and discards `fd.x < -0.15` so wave troughs never clip or Z-fight against `y = 0`.
  - Pier pilings, bridge piles, and shore rocks clamp `depthAt` collars to `+0.14 m` (no vertex pits, clinging foam round pilings at zero extra draws).
  - Exposes `SeaField` (`seaField.ts`) backed directly by the live `StormSea` on `window.curbsideDemo.seaField`, ready for `feat/curbside-boats`.
  - Weather drives `sea.state` (`0.03–0.14` calm → `0.95` storm) and `sea.setRain`.
  - Street/quay/pier lamps (gated by `hasPower`) and up to 2 ambient boat mast lamps feed `sea.setLamps`; player headlights drive `sea.setSpot(0)`.
  - `FoamField` from `CurbsidePhase6World.wakes` feeds `StormSea` directly for cars, swimmers, moored boats, and buoys; bullet water impacts (`weapons.ts` `onWaterHit`) and blasts (`game.ts`) call `curbsideSea.splash(...)`.
  - Single-draw ring-grid sizing per tier: `phone` `104×48` (`9,880` tris, `detail: false`, `4` lamps), `low` `136×60`, `medium` `168×72`, `high` `216×92`, `ultra` `240×104`.

## Quadro P1000 timings (`before` `eeb6a517` vs `after` Round 2)

| Case | Backend | Before ms | After ms | Draws (Before → After) | Tris (Before → After) | Compiles in play | Errors |
|---|---|---:|---:|---:|---:|---:|---:|
| Low Key `phone` day | WebGPU | 10.7 | **9.6** (R1: 8.5) | 89 → 93 (`+0` static; replaces `CrestOcean`) | 94.7k → 85.9k | 0 | 0 |
| Low Key `phone` night | WebGPU | 9.5 | **8.9** (R1: 8.3) | 87 → 95 | 118.7k → 104.8k | 0 | 0 |
| Low Key `phone` storm | WebGPU | — | **9.5** | 84 | 88.6k | 0 | 0 |
| Low Key `high` day | WebGPU | 22.3 | **19.6** | 333 → 335 | 576.2k → 635.2k | 0 | 0 |
| Low Key `high` night | WebGPU | 24.6 | **22.1** (R1: 18.2) | 256 → 258 | 526.2k → 569.8k | 0 | 0 |
| Low Key `high` storm | WebGPU | — | **21.9** | 309 | 669.0k | 0 | 0 |
| Palmera `phone` day (R1) | WebGPU | 8.7 | **9.4** | 120 → 121 (**+1**) | 204.6k → 214.7k | 0 | 0 |
| Palmera `high` day | WebGPU | — | **24.3** | 415 | 1031.5k | 0 | 0 |
| City harbour `phone` day (R1) | WebGPU | 12.2 | **14.8** | 78 → 79 (**+1**) | 139.5k → 149.8k | 0 | 0 |
| City harbour `high` day | WebGPU | — | **33.1** | 293 | 671.7k | 0 | 0 |
| Port Sterling `high` day | WebGPU | — | **18.2** | 257 | 654.8k | 0 | 0 |
| Test Lake `high` day | WebGPU | — | **14.6** | 240 | 547.0k | 0 | 0 |
| Low Key `phone` day (R1) | WebGL 2 | — | **8.2** | 93 | 86.0k | 0 | 0 |
| Low Key `high` day | WebGL 2 | — | **21.1** | 335 | 635.0k | 0 | 0 |
| Palmera `high` day | WebGL 2 | — | **27.0** | 415 | 1032.0k | 0 | 0 |

All `phone` checks stay well inside `165` draws and `310,000` triangles, with `0` pipelines compiled in play and `0` console/shader errors across WebGPU and WebGL 2.

Note on Round 1 → Round 2 fixes:
- Palmera initially showed a raised sea wall because `WorldLift` lifted `StormSea` vertices onto the terrain (`+5.8 m`). Fixed with `material.userData.unlifted = true` and `sea.setLevelOffset(-lift.base)` (verified `liftBase = 1.806`, `seaY = -1.806`, canal `1.600` / `-1.600`).
- Round 1 daytime turquoise looked pale/lavender-washed with a wide milky beach surf band. Added opt-in `surfScale` and `setSurfaceTone(skyReflect, foamBright)`, keeping Storm Rescue unchanged.

## Sheets

- `j41_lowkey_moods.webp` — Low Key before vs after day, dusk, night (headlights + moon), storm, and pier aerial view.
- `j41_maps_day_night_storm.webp` — Palmera beach promenade + canal, City harbour day + night (headlight streak on waves), Port Sterling storm quay, Test Lake calm day.
- `j41_wake_phone_webgl.webp` — Low Key sinking car + swimming wake/splash sequence, phone day/storm, waterline (`y = 0.35`), and Palmera WebGL 2 parity.
