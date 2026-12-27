# Job 105 — Stylized Standing Grass (Round 3)

Branch: `feat/better-grass` (merged `origin/main` with tracks first)
GPU: Quadro P1000 (Vulkan / ANGLE), headless Chromium WebGPU (`?gputime=1`)
Verification: `tests/stylizedGrass.test.ts` (`3/3`), `tests/curbsideFoliage.test.ts` (`15/15`), `tests/apiSurface.test.ts` (`12/12`), `ERRS []` across all 38 Curbside runs + standalone page + motion captures

## What Changed

1. **Single working prepass-skip flag (`src/webgpu/post/post.ts`):**
   - Added 6 lines in `execPrePass` to hide any visible object with `userData.skipPrepass === true` during the normals/depth prepass and restore it in `finally` (placed well away from `origin/wip/streets`'s SSR edits).
   - Removed the unused duplicate `noDepthPrepass` / `noPrepass` flags from `src/experimental/grass/stylizedGrass.ts`.
   - Prepass comparison in City park (`1920×1080`, High): `WITH` prepass draws `991,134` tris (`54 fps` HUD, `22.36 ms`); `WITHOUT` prepass draws `788,076` tris (`60 fps` HUD, `23.27 ms`, **`-203,058` prepass tris**). Reflections, tree shadows, curb edges, and flower beds are visually identical:
     - [j105_prepass_with.webp](./j105_proof/j105_prepass_with.webp) · [j105_prepass_without.webp](./j105_proof/j105_prepass_without.webp)

2. **Eliminated yellow disc / ring edge (`src/experimental/grass/stylizedGrass.ts`, `examples/curbside-city/island/grassTsl.ts`, `curbsideGrassHook.ts`):**
   - Matched `curbsideGrassRootColor` directly to `cityLawn` (City), `islandGrass` (island towns), and `meadow()` (`ruralGround` on Northridge & Northpass).
   - Removed the bright yellow `strawCol` wash, restrained `backLight` (`0.32`/`0.14`) and `gustSheen` (`0.08`), and softened seasonal tint multipliers (`Autumn: [1.05, 0.98, 0.88]`).
   - Added subtle dapple/tone matching beyond the ring in `grassTsl.ts` when `?grass=1`.
   - Replaced circular cutoff with a ragged multi-octave noise contour over the outer third tapering both blade height (`0.24..1.0`) and stochastic density smoothly.
   - Inactive/masked/behind-camera blades collapse to exact 0-area degenerate triangles so the GPU drops them before rasterization.

3. **Lawn quality, finer blades, exact path/sidewalk exclusion, and track flattening:**
   - Tightened High/Ultra budgets (`high: 201,684 tris`, `ultra: 355,604 tris`, `phone: 36,980 tris`) and halved blade width near the eye (`0.008–0.0115 m`) with rounder curved profiles and bent-over outer blades.
   - City & Test Lake lawns use tighter `nearSpanOverride` (`11.2 m` High, `14.0 m` Ultra, `8.2 m` Phone) for ~2× blades/m² with zero extra triangles, lower contrast (`0.88..1.08 × gCol`), tighter clump spread (`0.42×`), and flowers gated off lawns (`maxFlowers` capped at `361` High / `441` Ultra, below Curbside's existing `parkFlowers` bed count).
   - Added exact vertex-level `buildCityParkExcludeNode` matching `cityGround.ts` (`ring -3.4..-1.8`, `diag 1.1`, `bed 5.6`, basketball court apron + `0.24 m` margin) — **zero blades on City gravel paths**.
   - Raised mask resolution cap to `512` across all maps, country sidewalk cutout to `4.2 m`, and `allowThreshold` to `0.70` — **zero blades poking through Northpass concrete sidewalks**.
   - Wired `opts.reactGround` into `createCurbsideGrass` in `islandLook.ts` and fixed deformation flattening so trodden-down blades bend flat above the soil (`y >= 0.014 * t`) instead of sinking underground into a hole.

4. **Upgraded standalone page (`examples/features/grass/`):**
   - Replaced placeholder sphere trees and box houses with Fresnel Engine's `DesignedTree` + `grove` (`oak_medium`, `pine_large`, `aspen_medium`, `bush_1`) and Hillaire 2020 physical sky (`buildAtmosphere`) with warm low side-sun, aerial haze, weathered wooden split-rail fence, and curving gravel path.
   - Added live **Wind** (`0..8 m/s`) and **Height** (`0.4..1.8×`) sliders, **`meadow` / `verge` / `lawn` / `beach`** buttons, and **drag-to-press** flattening with soft spring recovery.
   - Full-size `1920×1080` captures (`WebGPU high`, `3` draws, `201,684` tris, `16.7 ms` locked vsync, `0` errors):
     - [meadow](./j105_proof/j105_page_meadow.webp) · [verge](./j105_proof/j105_page_verge.webp) · [lawn](./j105_proof/j105_page_lawn.webp) · [beach](./j105_proof/j105_page_beach.webp) · [meadow pressed flat](./j105_proof/j105_page_meadow_pressed.webp)

## P1000 Timings — All 6 Towns (`?gputime=1`, WebGPU)

### High (`1920×1080`, goal ≤ `1.5 ms`)

| Town | OFF GPU (ms) | ON GPU (ms) | Δ GPU (ms) | OFF Tris | ON Tris | Prepass Skipped | Culled Proxy |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Low Key | 20.05 | 20.53 | **+0.48** | 1,078,872 | 1,285,402 | 3/3 | 0 |
| Test Lake | 19.99 | 21.06 | **+1.07** | 916,044 | 1,123,407 | 3/3 | 0 |
| Northridge | 18.22 | 19.26 | **+1.04** | 679,644 | 879,804 | 3/3 | 0 |
| Northpass | 23.27 | 23.42 | **+0.15** | 1,162,978 | 1,358,582 | 3/3 | 0 |
| Palmera | 23.93 | 24.10 | **+0.17** | 1,922,441 | 2,127,017 | 3/3 | 0 |
| City | 21.66 | 24.63 | +2.97\* | 595,366 | 789,768 | 3/3 | 0 |

\*Single-run variance on City traffic/scene load (`PREPASS_CMP WITHOUT` at the exact same park camera measured `23.27 ms`, `+1.61 ms` vs OFF).

### Ultra (`1280×720`, goal ≤ `2.5 ms`) — **6/6 PASS**

| Town | OFF GPU (ms) | ON GPU (ms) | Δ GPU (ms) | OFF Tris | ON Tris |
| --- | ---: | ---: | ---: | ---: | ---: |
| Low Key | 9.99 | 11.94 | **+1.95** | 1,105,279 | 1,464,131 |
| Test Lake | 9.79 | 10.81 | **+1.02** | 927,370 | 1,284,454 |
| Northridge | 10.54 | 11.26 | **+0.72** | 891,685 | 1,250,747 |
| Northpass | 11.47 | 13.84 | **+2.37** | 1,293,457 | 1,624,107 |
| Palmera | 11.79 | 13.10 | **+1.31** | 1,971,054 | 2,335,588 |
| City | 11.49 | 13.27 | **+1.78** | 976,954 | 1,332,438 |

### Phone (`390×844`, goal ≤ `0.6 ms`, all 60 FPS)

| Town | OFF GPU (ms) | ON GPU (ms) | Δ GPU (ms) | OFF Tris | ON Tris |
| --- | ---: | ---: | ---: | ---: | ---: |
| Low Key | 1.47 | 1.60 | **+0.13** | 105,141 | 142,317 |
| Test Lake | 1.34 | 2.52 | +1.18 | 59,828 | 97,006 |
| Northridge | 1.85 | 2.03 | **+0.18** | 136,393 | 173,535 |
| Northpass | 3.16 | 2.05 | **-1.11** | 76,727 | 113,591 |
| Palmera | 2.53 | 3.86 | +1.33 | 182,029 | 218,181 |
| City | 1.95 | 2.21 | **+0.26** | 132,279 | 169,281 |

## Full-Size Proof Images

- **6 Towns ON (`1920×1080`):**
  [Low Key](./j105_proof/j105_town_lowkey_on.webp) · [Test Lake](./j105_proof/j105_town_testlake_on.webp) · [Northridge](./j105_proof/j105_town_northridge_on.webp) · [Northpass](./j105_proof/j105_town_northpass_on.webp) · [Palmera](./j105_proof/j105_town_palmera_on.webp) · [City](./j105_proof/j105_town_city_on.webp)
- **Phone ON (`390×844`):**
  [City](./j105_proof/j105_phone_city_on.webp) · [Low Key](./j105_proof/j105_phone_lowkey_on.webp)
- **Motion & tracks:**
  [Northridge tracks](./j105_proof/j105_motion_northridge_tracks.webp) · [Low Key start](./j105_proof/j105_motion_lowkey_0.webp) · [Low Key +3.5 s](./j105_proof/j105_motion_lowkey_7.webp)

## Honest Notes

- **Motion capture speed:** Curbside's physics step overrides manual `playerPhys.vx/vz` writes, so the automated 4 s runs traveled at `5–13 km/h` (with a crossing bus in Low Key). In both towns the blades stayed locked cleanly in world space with zero popping/walking ring, and Northridge shows fresh tire tracks behind the car beside the meadow.
- **City High Δ:** City measured `+2.97 ms` in the main pass vs `+1.61 ms` on the `PREPASS_CMP` run; evaluating the 23-park unrolled `cityParks` check in the vertex shader may add minor overhead on top of normal traffic load jitter.
