# Job 47 — Close-Up Look Across 12 Ordinary Moments (`feat/curbside-closeup`)

Branched from `feat/curbside-coast` (`430821d1`). Hardware: NVIDIA Quadro P1000 (`1280×720`, WebGPU `?gputime=1`, Chromium via Playwright).

## 12 Ordinary Moments — The 1 Biggest Giveaway in Each (`BEFORE`)
1. **01 Starting off** (`city`, `high`, `13.88 ms`): large flat grey asphalt expanses between the crosswalk and intersection.
2. **02 A crash / combat** (`city`, `ultra`, `13.48 ms`): stark flat-yellow car shard + low-poly purple tree crowns next to the realistic smoke/fire blast.
3. **03 On foot at a shop window** (`city`, `ultra`, `12.20 ms`): hard-stepped pedestrian/awning shadows and sparse sidewalk/diner blocks right next to the camera.
4. **04 Talking to somebody** (`city`, `high`, `13.41 ms`): dialog card opens over empty street with crosshair over the player's own head while the speaker stands off-screen.
5. **05 A police stop** (`city`, `high`, `14.19 ms`): wide blank asphalt road surface dominating the frame before the cruiser pulls into view.
6. **06 Rain at night** (`city`, `ultra`, `15.62 ms`): strong pink/magenta underglow haze and bright flat plastic umbrellas washing out wet reflections and headlights.
7. **07 Golden hour** (`lowkey`, `high`, `11.86 ms`): rigid tight cluster of 5 pedestrians walking shoulder-to-shoulder on the right sidewalk + hard low-sun shadows.
8. **08 The beach** (`palmera`, `ultra`, `10.72 ms`): rigid evenly-spaced line of pedestrians along the beach promenade and wide uniform foreground asphalt.
9. **09 A chase over the hill** (`northpass`, `high`, `13.32 ms`): tight crowd clump hugging the right shop corner (plus a small tipped bench/dumpster in the intersection).
10. **10 The title screen** (`city`, `high`, `12.91 ms`): **the dark dev HUD/controls panel leaked open directly behind the `"CURBSIDE"` logo and `"Drive"` button** when opened without `?play=1`.
11. **11 The pause menu** (`city`, `high`, `13.90 ms`): exposes raw dev stats (`1175k tris · 1405 bldgs · GLB`) to regular players.
12. **12 A town's edge** (`northridge`, `high`, `10.98 ms`): flat-shaded low-poly faceted rock tunnel/mine entrance (`mine_entrance`) at the end of the dirt track with unsmoothed normals and uniform light tone.

## Top 5 Cross-Game Fixes Applied
1. **Clean Title Screen & Player Stats (`examples/curbside-city/game.ts`):** defaulted `menuOpen = false` on every screen (including desktop landing title screen — still toggleable via `Menu`/`H`); hid raw dev stats (`draws · k tris · bldgs · cars · GLB`) from `#stats` unless `?fresneldev` is set (regular players see `${place.meta.name} · ${fpsStr}`).
2. **Enriched Road Surface (`src/world/streetWear.ts`):** added twin tyre-path polish tracks per lane, stronger broad asphalt variation (`0.30 → 0.42`), extended mid-distance aggregate chip retention, and occasional subtle hairline tar seams at zero extra draws/textures.
3. **Organic Pedestrian Distribution (`src/ai/sidewalks.ts`):** enforced `3.2 m` minimum initial spawn separation (up to 8 candidate retries) plus `±0.42 m` lateral sidewalk stagger across `SidewalkCrowdSim`.
4. **Grounded Rain-Night Look (`examples/curbside-city/carFx.ts`, `examples/curbside-city/events/everyday.ts`):** reduced base car `underglow` (`0.22 → 0.09`) and replaced garish pink/yellow/white rain umbrellas with grounded rainy-night hues.
5. **Softer Shadows & Weathered Rock/Tunnel Meshes (`src/webgpu/game/gameSky.ts`, `examples/curbside-city/island/islandModels.ts`):** set `sun.shadow.radius = 2.6` (`bias = -0.0005`, `normalBias = 0.045`); added coincident-vertex normal smoothing + subtle horizontal strata/crevice darkening on `mine_entrance`, `tunnel_portal`, `crag`, and `rock_*`.
   - *Honest note on `12_town_edge`:* normal smoothing and strata/crevice darkening make the rock portal richer and better grounded, though per-triangle material colors baked inside `forest.glb` (`mine_entrance`) still show subtle multi-tone facets — a full art pass on the GLB mesh would finish it.

## Before vs After Frame Times (Quadro P1000, WebGPU `?gputime=1`)

| Moment | Map / Tier | Before GPU (ms) | After GPU (ms) | Delta (ms) | Errors |
|---|---|---:|---:|---:|---:|
| 01 Starting off | `city` / `high` | 13.88 | **13.70** | -0.18 | 0 |
| 02 Crash / combat | `city` / `ultra` | 13.48 | **13.57** | +0.09 | 0 |
| 03 On foot at shop | `city` / `ultra` | 12.20 | **12.23** | +0.03 | 0 |
| 04 Talking to NPC | `city` / `high` | 13.41 | **13.21** | -0.20 | 0 |
| 05 Police stop | `city` / `high` | 14.19 | **14.13** | -0.06 | 0 |
| 06 Rain at night | `city` / `ultra` | 15.62 | **15.44** | -0.18 | 0 |
| 07 Golden hour | `lowkey` / `high` | 11.86 | **11.93** | +0.07 | 0 |
| 08 The beach | `palmera` / `ultra` | 10.72 | **10.79** | +0.07 | 0 |
| 09 Hill chase | `northpass` / `high` | 13.32 | **12.87** | -0.45 | 0 |
| 10 Title screen | `city` / `high` | 12.91 | **13.02** | +0.11 | 0 |
| 11 Pause menu | `city` / `high` | 13.90 | **13.86** | -0.04 | 0 |
| 12 Town edge | `northridge` / `high` | 10.98 | **10.98** | 0.00 | 0 |

## Verification
- `npm run typecheck`: **PASS**
- Unit tests: `curbsideCarHeadlights` **15/15**, `curbsidePlaces` **9/9**, `curbsideCauseways` **3/3**, `curbsideNightSky` **11/11**, `curbsideTravel` **40/40**, plus all **9/9 `SidewalkCrowdSim` test suites (`74/74`)**: **PASS**.
- `npx vite build`: **PASS** (`16.45 s`).

## Sheets
- `j47_moments_1_6.webp` — Moments 1–6 (`BEFORE | AFTER`).
- `j47_moments_7_12.webp` — Moments 7–12 (`BEFORE | AFTER`).
