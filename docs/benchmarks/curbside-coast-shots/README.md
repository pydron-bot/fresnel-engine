# Job 45 — `feat/curbside-coast` Integration Verification

Branch: `feat/curbside-coast` (branched from `origin/wip/blackout` @ `5cdd6e95`).  
Ready commit (before this docs commit — code is identical): **`58504c67`** (for Curbside `0.102.0`).  
Hardware: NVIDIA Quadro P1000 (4 GB VRAM), headless Vulkan WebGPU / WebGL 2 (`FRESNEL_GPU=1`), Chromium via Playwright.

## Merged Inputs
- `origin/wip/blackout` (`5cdd6e95`) — includes reviewed `feat/high-60` optimizations, deferred headlights, and Blackout Look.
- `origin/feat/curbside-boats` (`16fdd0d2`, includes `origin/feat/curbside-sea` `1c2e3013`) — Rescue Seven, StormSea, coastal wake/foam.
- `origin/feat/curbside-gpu` (`586c8de7`) — Job 44 pipeline leak fix, lazy wake/foam binding & reset, civic beacon seating, Low Key `beacons: false`, Palmera Ocean Parade start, `?play=1`/`skipTitle` menu collapse. Kept `wip/blackout`'s reviewed `high-60` code wherever both touched the same file.
- `origin/main` (`09e6dbf7`, `9.0.0-rc.67`) — Storm Rescue 1.2 boarding/gulls/pines (merged cleanly, zero conflicts).

## Merge Fixes Applied
1. Cleared two leftover conflict markers in `examples/curbside-city/island/sky.ts` from the `curbside-boats` merge.
2. Updated `curbsideSea` night headlight `seaSpot` in `examples/curbside-city/game.ts` to read `CarHeadlights` (`headlights.high`, `lampsWorking`, `car.renderPosition`, `car.group.quaternion`), and narrowed `light` to `THREE.DirectionalLight` in `tests/curbsideCarHeadlights.test.ts` (`cd33bf92`).
3. Moved 7 map-id checks out of `examples/curbside-city/curbsideSea.ts` onto `PlaceGround.sea` (`places/{types,lowkey,palmera,testlake}.ts`) so `tests/curbsidePlaces.test.ts` passes (`cd33bf92`).
4. **Hang fix (`58504c67`, `src/webgpu/game/gamePipeline.ts`):** `recordFrame` previously incremented `prepared` before `this._nodes.updateBefore(ro)`. When an outer pass (post quad) exceeded a short paced `sliceMs` (`3 ms`) traversing already-settled objects, the first unsettled inner object hit `prepared > 0 && performanceNow() > deadline`, leaving `longest === 'none'` and hanging `NextPlace` prewarm forever on `city -> lowkey`. Counting `completed` objects (settled after `updateBefore`) guarantees strict progress on every frame.

## Automated Checks
- `npm run typecheck` (all 3 tsconfigs): **PASS**
- `npm test -- --maxWorkers=2`: **449 / 451 test files (4,283 / 4,285 tests) PASS, 2 skipped**.
  - `tests/curbsidePlaces.test.ts`: fixed & re-verified **9/9 PASS** (`cd33bf92`).
  - `tests/curbsideCarHeadlights.test.ts`: **15/15 PASS**.
  - `tests/curbsideNightSky.test.ts`: **11/11 PASS**.
  - `tests/curbsideNextPlace.test.ts`: **8/8 PASS** (after `58504c67`).
  - Only remaining failure: `tests/tethered/landing.test.ts` (`starts with plain node...`), because this host runs Node `v20.20.2` without native `.ts` execution (`ERR_UNKNOWN_FILE_EXTENSION: ".ts"`).
- `npx vite build`: **PASS** (`17.76 s`).

## Phone Tier (844×390, WebGPU, P1000)
Budget: `≤ 165` draws, `≤ 310,000` tris, `0` pipelines compiled in play.

| Config | Draws | Tris | In-play compiles | Wall med / p95 (ms) | Boats / Rescue Seven | Errors |
|---|---:|---:|---:|---:|---|---:|
| `sterling` harbour (day) | **84** | **121,051** | **0** | 8.7 / 13.8 | 10 / loaded | 0 |
| `city` harbour (day) | **59** | **112,173** | **0** | 10.7 / 24.2 | 7 / loaded | 0 |
| `lowkey` storm (`rain=1`) | **57** | **68,201** | **0** | 9.7 / 15.9 | 10 / loaded | 0 |
| `sterling` blackout + boats (`cityGlow=0.08`) | **93** | **139,957** | **0** | 8.3 / 11.3 | 10 / loaded | 0 |
| `city` blackout + boats (`cityGlow=0.08`) | **66** | **134,715** | **0** | 12.0 / 22.4 | 7 / loaded | 0 |

Host load average during phone sweep: `7.60–8.36`.

## High Tier (1280×720, WebGPU `?gputime=1`, P1000)
Target: `≤ 16.7 ms` (`60 fps` pure GPU time). Baseline `main` figures from Job 44 (`?gputime=1` P1000).

| Place | Merged GPU med (ms) | GPU fps | `main` GPU med (ms) | Delta (ms) | Draws | Tris | Boats / Seven | Errors |
|---|---:|---:|---:|---:|---:|---:|---|---:|
| `city` | **13.68** | 73.1 | 14.42 | **-0.74** | 343 | 1,072,680 | 8 / loaded | 0 |
| `lowkey` | **11.41** | 87.6 | 11.43 | **-0.02** | 378 | 1,118,728 | 11 / loaded | 0 |
| `sterling` | **10.47** | 95.5 | 10.53 | **-0.06** | 322 | 873,185 | 11 / loaded | 0 |
| `northridge` | **11.70** | 85.5 | 11.73 | **-0.03** | 275 | 865,609 | 0 (relief) | 0 |
| `testlake` | **10.98** | 91.1 | 11.35 | **-0.37** | 318 | 925,398 | 8 / loaded | 0 |
| `palmera` | **12.38** | 80.8 | 11.25 | +1.13 | 395 | 1,413,135 | 11 / loaded | 0 |
| `northpass` | **12.75** | 78.4 | 12.92 | **-0.17** | 344 | 1,097,367 | 0 (relief) | 0 |

All 7 places run comfortably at **73.1–95.5 fps GPU** on the Quadro P1000. Host load average during `high` sweep: `9.34–11.60` (inflating wall-clock `15.5–21.7 ms`, while pure GPU time stayed `10.47–13.68 ms`).

## Multi-Map Switch & Leak Check (`high`, WebGPU)
Sequence: `city → lowkey → sterling → palmera → northridge → city` (`window.curbsidePage.switchMap`, polling from Node).

| Checkpoint | Textures | Geometries | GPU Total (MB) | JS Heap (MB) | `hudHidden` |
|---|---:|---:|---:|---:|---|
| `city` (initial) | 134 | 580 | 411.45 | 289.9 | `true` |
| `lowkey` | 112 | 577 | 319.23 | 289.9 | `true` |
| `sterling` | 122 | 559 | 353.30 | 289.9 | `true` |
| `palmera` | 117 | 680 | 372.99 | 289.9 | `true` |
| `northridge` | 113 | 756 | 369.34 | 289.9 | `true` |
| `city` (return) | 136 | **580** | 415.41 | **289.9** | `true` |

Note: `high_city` cold start had `136 tex / 580 geos / 420.45 MB`; return is flat (`0` geometry growth, `0.0 MB` JS heap growth, `0` errors, all 6 transitions finished cleanly after `58504c67`).

## Visual Comparison vs `scripts/visual/approved/`
`scripts/visual/approved/` was **not** modified. Across all 48 Curbside shots (24 WebGPU + 24 WebGL 2): **13 `ok`, 35 changed** (WebGPU and WebGL 2 matched within ~0.1–0.5% on every shot):
- **`ok` (13):** `city-high-{velocity,normals,roughness}` (WebGPU & WebGL), `northridge-high-{velocity,normals,roughness}` (WebGPU & WebGL), `northpass-day-webgl`.
- **Day shots (13 changed, `0.14–1.06%`, `j45_vis_day_diffs.webp`):** small `high-60` shading/specular tweaks around car rear bumper, kerbs, `northridge` roof edge, and distant `palmera`/`sterling` shoreline/sea transitions.
- **Night shots (14 changed, `3.92–16.11%`, `j45_vis_night_diffs.webp`):** intended `wip/blackout` changes — toned-down magenta underglow on all 7 maps, stronger forward headlight beams on roads, and brighter/crisper lit building windows (`city` `10.66%`, `northridge` `16.11%`, `palmera` `11.15%`, `lowkey` `5.93%`, `sterling` `5.36%`, `northpass` `4.06%`, `testlake` `3.92%`).
- **High drive & wet-night shots (8 changed, `0.78–15.20%`, `j45_vis_high_diffs.webp`):** `city-high-drive` (`0.83%`) & `northridge-high-drive` (`0.79%`) minor `high-60` rim/paving differences; `city-high-wet-night` (`15.20%`) & `northridge-high-wet-night` (`2.75%`) deferred headlights + reduced underglow + richer wet facade reflections.

## Minor Notes Spotted for Jobs 46–47
- `coastalSky.ts` `skylineStrip` uses `LinearFilter` on a 1024×1 `DataTexture`, giving sloped triangular tower silhouettes over the water in `phone_city_harbour` (addressed in Job 46).
- `northpass` intersection still shows a small tipped green bench/dumpster near the crosswalk (`high_northpass`, candidate for Job 47).

## Sheets
- `j45_phone_checks.webp` — 5 phone checks on P1000.
- `j45_high_7places.webp` — 7 high places on P1000.
- `j45_vis_day_diffs.webp` — 7 WebGPU day diffs (`approved | now | diff`).
- `j45_vis_night_diffs.webp` — 7 WebGPU night diffs (`approved | now | diff`).
- `j45_vis_high_diffs.webp` — 4 WebGPU high diffs (`approved | now | diff`).

---

# Job 46 — Roads Over the Water (`feat/curbside-coast`)

## What Was Added
- **`examples/curbside-city/causewayPlan.ts`** (pure planner, zero Three.js): shared `planCausewayPiers` (used by both `curbsideSea.ts` `collarAt` and `causeways.ts` concrete columns so **every foam collar wraps a real concrete pier**, zero orphan patches), deck edge fascia girders, transverse expansion joints every `22 m`, modular `5.5 m` breakable parapet panels, coastal road lamps every `44 m` (fed directly into `lampHeads` / `buildLampField` so they light the asphalt at night), perched gull slots, fishing lay-bys (`26 × 4.8 m`, 3 anglers with bent rods), distance boards, twin cable-stayed A-frame Skyway towers (`48 m` tall, wider `hw + 1.85` weathered-grey pylons outside parapets), and windward storm spray spots.
- **`examples/curbside-city/causeways.ts`** (5 batched/instanced draws total, stock `MeshStandardNodeMaterial` / `MeshBasicNodeMaterial`, zero custom shaders, zero in-play compiles):
  1. `curbside-causeway-concrete` (piers, wet tidal collars, pile caps, **full-width `depthWrite: true` deck slab** fixing Palmera Skyway's missing asphalt under `StormSea`, fascia girders, overhang lip, expansion joint dark steel strips, lay-by deck, Skyway A-frame pylons & crossbeams).
  2. `curbside-causeway-steel` (lamp poles/arms, stay cables, timber lay-by rail, distance board posts).
  3. `curbside-causeway-glow` / `beacons` (warm lamp heads dimming in blackout; pulsing crimson aviation warning beacons).
  4. `curbside-causeway-parapets` (instanced `5.5 m` jersey/steel rail panels — **holds car at `60 km/h` (`< 29 m/s`), snaps & tumbles into sea with splash at `150 km/h` (`>= 34.5 m/s`)**).
  5. `curbside-causeway-anglers` & `curbside-causeway-gulls` (anglers with bent rods; lamp gulls bobbing and scattering when blasted past).
  - Double-axle expansion joint wheel thumps via `audio.playImpact`.
  - Wind-driven storm spray over windward parapets via the shared soft particle pool (`0` extra draws).
- **`examples/curbside-city/coastalSky.ts`**: upgraded `skylineStrip` from `1024×1 LinearFilter` to `2048×1 NearestFilter` with spires & crimson beacons (eliminates hazy pyramid silhouettes over the water).
- **`examples/curbside-city/travel/stretch.ts`**: lowered `FOG_FROM` (`140 → 82`, `FOG_FULL` `-8 → -14`) and made `stretchAir` weather/night-aware (`day clear: near 68 / far 310 m` so you can see across; `night/storm: near 24 / far 132 m`); kept `onWayOut` default `Math.max(160, FOG_FROM + 20)`.

## Verification (Quadro P1000, WebGPU `?gputime=1`)
- Tests: `typecheck` PASS; `curbsidePlaces` **9/9**, `curbsideCauseways` **3/3**, `curbsideTravel` **40/40**; `vite build` PASS (`16.59 s`).
- Live physics check (`palmera_skyway_day_high`): `60 km/h` hold **`hit:true, broke:false, bouncedInward:true`**; `150 km/h` break **`hit:true, broke:true`**; expansion joint **`jointThumps: 1`**.

| View | Before GPU (ms) | After GPU (ms) | Draws (Before → After) | Tris (Before → After) | Compiles | Errors |
|---|---:|---:|---:|---:|---:|---:|
| `palmera_skyway_day_high` | 7.59 | **8.31** | 102 → 123 | 554k → 780k | 0 | 0 |
| `palmera_skyway_night_high` | 8.08 | **9.01** | 119 → 143 | 434k → 736k | 0 | 0 |
| `city_bridge_storm_high` | 7.92 | **9.37** | 110 → 139 | 243k → 401k | 0 | 0 |
| `lowkey_bridge_day_high` | 6.94 | **8.49** | 82 → 104 | 154k → 417k | 0 | 0 |
| `palmera_skyway_day_phone` | 1.02 | **1.15** | 37 → **43** | 68k → **139k** | 0 | 0 |
| `city_bridge_night_phone` | 1.10 | **1.40** | 45 → **52** | 124k → **173k** | 0 | 0 |

### While Next Place (`lowkey`) Builds Behind `city`
- `phone` (`844×390`): **`52` draws med (`60` max ≤ 165), `156,259` tris med (`166,251` max ≤ 310k), `2.07 ms` GPU med (`3.26 ms` p95), `0` errors**.
- `high` (`1280×720`): **`9.62 ms` GPU med (`13.34 ms` p95, `13.98 ms` max ≤ 16.7 ms), `142` draws med, `378,677` tris med, `0` errors**.

## Key Fix Found Visually
- **Palmera Skyway missing asphalt (pre-existing):** `islandPaving` draws `painted` (`depthWrite: false`) on `WorldLift` terrain maps, so transparent `StormSea` (`renderOrder: -2`, `NO_DEPTH`) overwrote the Skyway asphalt after the opaque pass. The full-width `depthWrite: true` deck slab in `curbside-causeway-concrete` (`topY - 0.50`, below `islandPaving`) restores solid painted Skyway asphalt with yellow lane lines on both `high` and `phone`.

## Sheets
- `j46_causeways_high.webp` — before/after day, night, storm on `high`.
- `j46_causeways_phone.webp` — before/after day & night on `phone`.
