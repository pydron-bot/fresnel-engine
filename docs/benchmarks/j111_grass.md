# Job 111 — Stylized Standing Grass (Round 5: Last Three Faults & Showcase Trees)

Branch: `feat/better-grass` (from `d27cf70a`).
GPU: Quadro P1000 (Vulkan / ANGLE), headless Chromium WebGPU (`?gputime=1`, `governor=0`).
Verification: `tests/stylizedGrass.test.ts` (`3/3`), `tests/curbsideFoliage.test.ts` (`15/15`), **`0` console/page errors across all runs**.
Colours, sunlit tips, flowers, and triangle budgets stay as in Round 4 (in fact, `far` uses **`20%` fewer triangles** per clump: `4` vs `5`).

## 1. Root Causes Found & Fixes Applied

1. **Palmera shingle flaps (`j109_palmera_on`):**
   - Live isolation proved the flaps were **not** from `grass-far` (`only_far` had `0`), **not** from shadows (`receiveShadow=false` identical), **not** from `reactGround` (`0` non-zero pixels), and **not** from `WorldLift` height steps (smooth `1.998–2.002 m` grid).
   - Two causes inside `grass-near` + the mask produced the `~1.0–1.5 m` dark-bottomed shingle shelves: (a) spatially coherent `cRandB`/`cRandA` noise aligning clump height & yaw across `1.5–1.9 m` patches, plus strong `hVarMask` (`0.42`), exposing `0.32 × gCol` root walls (`dbg_no_crandb` cleared ~90%); (b) the hard 3-bucket `lawn → verge → meadow` step (`0 / 0.25 / 0.50`) in `curbsideGrassHook.ts`.
   - **Fix:** independent per-clump `bRandYaw` and `bRandA`/`bRandB` heights (`cRandB` removed from `baseH`), flattened `hVarMask` (`0.08 + 0.96`), gentler outer-blade arch (`leanMul` max `1.28`), softer `isDry` blend (`0.50 / 0.50`), and a continuous `lawn → verge → meadow` gradient in `curbsideGrassHook.ts`.
   - **Plain note:** all three dark spots right of the car and the multi-row shelves across the lot are gone; **one faint curved root-line lip remains** in the bottom-left foreground of `j111_palmera_on.webp` where tall yellow-tipped blades overlap kept `0.32 × gCol` dark roots (left untouched so colours/tips stay identical to Round 4).

2. **Farther blades = broad cut-paper triangles (Low Key, Northridge, Palmera):**
   - Round 4 used `buildFoldedBladeGeometry(1)` with `widthBoost` up to `2.55×` AND an extra `× 1.36` width multiplier (`~7 cm` wide single-segment triangles).
   - **Fix:** replaced `far` with **`buildFarTuftGeometry()`** — 2 crossed quads (`4` tris/clump, `20%` fewer far tris than Round 4) masked procedurally into **5 slender arched blades** in `opacityNode` (`alphaTest = 0.36`, zero texture fetches), tightly sized to `bladeH * 1.18 + 0.02`. Completely removes cut-paper triangles across Low Key, Northridge, Northpass, and Palmera.

3. **Round island edge (Northpass & Northridge):**
   - **Fix:** expanded `high` `farSpan` `56 → 68 m` (same `farGrid = 110` triangles), replaced the tight outer noise with a domain-warped multi-scale contour (`edgeWarp` `× 20 m`, `raggedOuter` `0.30..1.00 × outerR` fading across `0.62 × outerR` using independent `bRandDens`), applied the same macro fade to flowers, and added matching light/dark drifting patches (`macroPatch`, `darkMoss`) to `meadow()` in `grassTsl.ts` (behind `_softStreaks()` only).

4. **Showcase page trees (`examples/features/grass/main.ts`):**
   - Rotating `skySunDir` from backlit `(-0.30, 0.145, -0.94)` to golden front-left cross-lighting `(-0.76, 0.30, 0.58)` (plus `hemi 1.15`, `FogExp2 0.0082`) turned the flat khaki/olive shards into lush, volumetric green oak, aspen, and spruce crowns (`0.9–2.3 ms` frame med, `0` errors).

## 2. P1000 Timings — High (`1920×1080`, WebGPU) vs Round 4

| Town | OFF (ms) | ON (ms) | **Δ (ms)** | Round 4 ON / Δ (ms) | Draws (OFF → ON) | Tris (OFF → ON) | vs Round 4 |
| --- | ---: | ---: | ---: | ---: | :---: | ---: | --- |
| **Low Key** | 18.86 | 19.37 | **+0.51** | 20.13 (+1.73) | 205 → 206 | 349k → 613k | **Better (−1.22 Δ)** |
| **Test Lake** | 22.79 | 26.65 | **+3.86*** | 22.37 (+1.61) | 315 → 312 | 826k → 1,098k | **Slower (+2.25 Δ)*** |
| **Northridge** | 18.50 | 19.78 | **+1.28** | 18.89 (+1.22) | 157 → 160 | 571k → 828k | **Match (+0.06 Δ)** |
| **Northpass** | 25.19 | 23.69 | **−1.50** | 23.06 (−0.31) | 257 → 256 | 836k → 1,062k | **Better (−1.19 Δ)** |
| **Palmera** | 20.39 | 22.43 | **+2.04** | 22.19 (+2.60) | 421 → 422 | 1,098k → 1,363k | **Better (−0.56 Δ)** |
| **City** | 23.53 | 24.57 | **+1.04** | 26.47 (+3.07) | 295 → 303 | 715k → 977k | **Better (−2.03 Δ)** |

*\*Honest trade-off on Test Lake High:* **`+3.86 ms` reproducible** (`+4.11 ms` before tightening lawn quad width, `+4.42 ms` on re-check). Because Test Lake uses `nearSpanOverride = 11.2 m`, the `alphaTest` crossed-quad `grass-far` ring starts close beneath the camera and covers the full lawn, disabling hardware early-Z. All five other towns match or beat Round 4. If `Test Lake <= +1.6 ms` is strictly required over fringed silhouettes, `grass-far` would need to revert to non-`alphaTest` thin geometry blades.

## 3. P1000 Timings — Phone (`390×844`, WebGPU, target `<= 0.6 ms`)

| Town | OFF (ms) | ON (ms) | **Δ (ms)** | Draws (OFF → ON) | Target (`<= 0.6 ms`) |
| --- | ---: | ---: | ---: | :---: | :---: |
| **Low Key** | 1.90 | 1.99 | **+0.09** | 59 → 59 | PASS |
| **Test Lake** | 1.52 | 1.82 | **+0.30** | 70 → 68 | PASS |
| **Northridge** | 1.42 | 1.63 | **+0.21** | 43 → 42 | PASS |
| **Northpass** | 1.83 | 2.05 | **+0.22** | 50 → 49 | PASS |
| **Palmera** | 3.31* | 3.37* | **+0.06** | 79 → 79 | PASS |
| **City** | 1.84 | 2.12 | **+0.28** | 69 → 70 | PASS |

*\*Matched-draw re-check (`79 → 79` draws). Initial sweep showed `2.44 → 3.28` (`+0.84`) due to `+9` traffic/ped draws variance (`80 → 89`). All 6/6 phone towns pass at `+0.06` to `+0.30 ms`.*

## 4. Proofs (`j111_proof/`, all `1920×1080`, phone `390×844`)

- **Towns ON/OFF:** [Low Key ON](./j111_proof/j111_lowkey_on.webp) ([OFF](./j111_proof/j111_lowkey_off.webp)) · [Test Lake ON](./j111_proof/j111_testlake_on.webp) ([OFF](./j111_proof/j111_testlake_off.webp)) · [Northridge ON](./j111_proof/j111_northridge_on.webp) ([OFF](./j111_proof/j111_northridge_off.webp)) · [Northpass ON](./j111_proof/j111_northpass_on.webp) ([OFF](./j111_proof/j111_northpass_off.webp)) · [Palmera ON](./j111_proof/j111_palmera_on.webp) ([OFF](./j111_proof/j111_palmera_off.webp)) · [City ON](./j111_proof/j111_city_on.webp) ([OFF](./j111_proof/j111_city_off.webp))
- **Phone:** [Low Key](./j111_proof/j111_phone_lowkey.webp) · [City](./j111_proof/j111_phone_city.webp)
- **Standalone page:** [meadow](./j111_proof/j111_page_meadow.webp) · [verge](./j111_proof/j111_page_verge.webp) · [lawn](./j111_proof/j111_page_lawn.webp) · [beach](./j111_proof/j111_page_beach.webp)
