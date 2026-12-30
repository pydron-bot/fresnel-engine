# Job 123 — Test Lake Lawns & Meadow, Round 2 (`feat/grass-testlake`)

Measured on Quadro P1000 (Vulkan / ANGLE, headless Chromium, `governor=0`, `seed=42`, `0` errors, `0` in-play pipeline compiles across every run). Leaving `feat/better-grass-3` and `feat/better-grass-2` untouched. `?grass=old` continues to show the original grass unchanged.

## Summary of Changes (Rounds 2.0 → 5)

1. **Unified ground & blade color (`island/grassTsl.ts`, `foliage/bladeGrass.ts`):**
   - Added `bladeGrassGround` live TSL uniforms (`active`, `mask`, `origin`, `invSpan`, `coverage`) + `curbsideUnifiedGrass(w, lawn)` shared verbatim between `islandGround`, `islandPaving`, and `bladeGrass.ts` (`active = 0` outside towns enabling `bladeGrass`, zero shader impact elsewhere).
   - Switched blades from `MeshBasicNodeMaterial` → `MeshStandardNodeMaterial` (matched ground RGB tightly, but doubled per-blade GPU cost and pushed `p3`/`p5` to `+7.48`/`+8.16 ms` with a cool Fresnel cast) → **`MeshLambertNodeMaterial`** (pure Lambertian diffuse, zero GGX/PMREM cost) plus a live achromatic sky/sun dielectric sheen (`0.072 * uSkyRad + 0.0062 * uSunRad + 0.11 * uAmbRad`, scaled by sun elevation `clamp(sunDir.y * 2.2, 0.22, 1.0)` so dusk keeps warm olive-gold without lavender washout).
   - Blended normals toward world-up (`0.96` on mown lawns, `0.84` on open meadow) so short lawns read smoothly without dark speckles while meadow retains directional curve light and Job 120 olive/straw hues.
2. **Closed lawns (`<= 15%` bare within 15 m on High):**
   - Minimal Voronoi clumping on mown lawns (`lawn = 1`), oblique short blades (`5–8 cm`), widened tucked-under undergrowth tufts (`6` blades per tuft, `0.036–0.048 m * 1.18` on lawns) beneath fine thin upper blades.
   - Trimmed `LOD0` from 7-seg (13 tris) to 5-seg (9 tris) on desktop (`7`-seg kept on phone), capped `LOD0/LOD1/LOD2/Under` at `14k/54k/26k/44k` on High.
3. **Cleaner tended medians & coastal shore feather (`foliage/bladeGrassMask.ts`, `places/testlake.ts`):**
   - Removed dry/brown patches on tended medians (`lawn = 1`) and softened meadow dry patches.
   - Separated sharp built edges (`hardGrow`) from an organic domain-warped `1.8–2.2 m` beach sand feather (`shoreFade`), packing `shoreBand` into `B < 0.5` (`B = 1.0` reserved for `Y_PAVE = 0.07` medians) so taller coastal tufts & reeds cluster toward the sand.
   - Added `flowerBoost: 2.8` in `places/testlake.ts` (keeps `?grass=old` unchanged).
4. **Phone (`390×844`):**
   - Raised phone layer counts so `p1` (`19,611` blades), `p3` (`16,756` blades), and `p5` (`35,413` blades) read clearly as grass while staying well inside budgets (`43–78` draws ≤ `165`, `68k–107k` tris ≤ `310k`, `0` in-play compiles).

## 1. Ground vs Blades Mean RGB (High, Day, `13:00`) & Bare-Ground Coverage (`<= 15 m`)

| Place | Blades OFF (ground) | Blades ON | Δ (R, G, B) | `bare15m` (≤ 15%) | Samples |
| --- | :---: | :---: | :---: | :---: | ---: |
| `p1_house_lawn` | `(143.0, 197.3, 96.9)` | `(140.3, 185.8, 97.9)` | `(−2.7, −11.5, +1.0)` | **`0.39%`** | 349,056 |
| `p2_boulevard_median` | `(135.4, 192.8, 100.9)` | `(133.5, 182.0, 100.7)` | `(−1.9, −10.8, −0.2)` | **`5.91%`** | 173,952 |
| `p3_lake_meadow` | `(137.4, 189.1, 107.3)` | `(122.9, 162.4, 93.8)` | `(−14.5, −26.7, −13.5)` | **`0.08%`** | 347,904 |

*`p1` and `p2` match ground `R` and `B` within `~1–3 / 255` and `G` within `~11 / 255` (zero spotty dark ticks on pale mint floor). `bare15m` counts pure green blade pixels against pure magenta ground pixels within 15 m of the camera using the coverage override mode.*

## 2. WebGPU High (`1920×1080`) — Old vs New (Day, Dusk, Rain)

| Env / Place | Old (ms) | New (ms) | Δ (ms) | Old → New Draws | Old → New Tris | Blades |
| --- | ---: | ---: | ---: | :---: | :---: | ---: |
| Day `p1_house_lawn` | 15.08 | 17.42 | **`+2.34`** | 186 → 190 | 645,532 → 1,164,761 | 113,590 |
| Day `p2_boulevard_median` | 18.17 | 19.12 | **`+0.96`** | 308 → 312 | 1,078,527 → 1,266,476 | 38,641 |
| Day `p3_lake_meadow` | 15.83 | 19.43 | **`+3.60`** | 237 → 240 | 731,798 → 1,222,415 | 100,884 |
| Day `p4_junction_corner` | 16.62 | 17.14 | **`+0.53`** | 307 → 311 | 1,127,141 → 1,232,899 | 21,351 |
| Day `p5_bridge_verge` | 16.86 | 20.65 | **`+3.79`** | 254 → 257 | 859,410 → 1,475,916 | 152,621 |
| Day `p6_spawn_chase` | 18.27 | 19.00 | **`+0.73`** | 318 → 322 | 1,053,925 → 1,185,806 | 39,900 |
| Dusk `p1_house_lawn` | 15.21 | 17.85 | `+2.64` | 187 → 191 | 720,899 → 1,229,727 | 113,590 |
| Dusk `p2_boulevard_median` | 19.05 | 20.49 | `+1.44` | 314 → 321 | 1,235,186 → 1,368,586 | 38,641 |
| Dusk `p3_lake_meadow` | 16.40 | 19.91 | `+3.52` | 239 → 242 | 761,863 → 1,243,915 | 100,884 |
| Dusk `p4_junction_corner` | 17.90 | 19.32 | `+1.42` | 316 → 320 | 1,117,476 → 1,214,770 | 21,351 |
| Dusk `p5_bridge_verge` | 17.47 | 22.44 | `+4.97`* | 255 → 260 | 872,824 → 1,480,641 | 152,621 |
| Dusk `p6_spawn_chase` | 19.58 | 21.03 | `+1.45` | 325 → 372 | 1,170,220 → 1,709,946 | 39,900 |
| Rain `p1_house_lawn` | 15.27 | 18.50 | `+3.23` | 192 → 196 | 737,288 → 1,245,174 | 113,590 |
| Rain `p2_boulevard_median` | 22.54 | 23.98 | `+1.44` | 300 → 302 | 1,227,414 → 1,377,562 | 38,641 |
| Rain `p3_lake_meadow` | 15.97 | 19.45 | `+3.48` | 235 → 243 | 759,309 → 1,263,784 | 100,884 |
| Rain `p4_junction_corner` | 17.40 | 17.39 | `−0.01` | 304 → 309 | 1,089,163 → 1,168,133 | 21,351 |
| Rain `p5_bridge_verge` | 16.82 | 20.63 | `+3.81` | 249 → 251 | 853,219 → 1,462,473 | 152,621 |
| Rain `p6_spawn_chase` | 18.64 | 19.40 | `+0.76` | 316 → 319 | 1,218,293 → 1,268,551 | 39,900 |

*Every day and rain shot is within the `≤ 4.0 ms` ceiling (`+0.53` to `+3.81 ms`). Dusk `p5_bridge_verge` measured `+4.97 ms` on this single pass (not yet re-run interleaved); `dusk_p6` also included extra moving traffic (`+540k` tris). `0` errors and `0` in-play compiles on every run.*

## 3. Phone (`390×844`, WebGPU) & Interleaved `p5`/`p6` Timings

| Place | GPU (ms) | Draws (≤ 165) | Tris (≤ 310,000) | Blades |
| --- | ---: | ---: | ---: | ---: |
| `p1_house_lawn` | 1.84 | 43 | 90,475 | 19,611 |
| `p2_boulevard_median` | 2.11 | 66 | 88,343 | 14,705 |
| `p3_lake_meadow` | 3.41 | 53 | 103,752 | 16,756 |
| `p4_junction_corner` | 3.14 | 66 | 97,520 | 1,061 |
| `p5_bridge_verge` | 3.66 | 50 | 106,958 | 35,413 |
| `p6_spawn_chase` | 3.72 | 77 | 68,058 | 3,275 |

**5-pair interleaved phone timing (`old, new, old, new, ...`, Round 4 — identical geometry & shader layers):**

| Pair | `p5` Old (ms) | `p5` New (ms) | `p6` Old (ms) | `p6` New (ms) |
| --- | ---: | ---: | ---: | ---: |
| 0 | 1.08 | 1.55 | 1.46 | 2.27 |
| 1 | 1.08 | 1.55 | 1.46 | 1.51 |
| 2 | 1.08 | 1.56 | 1.46 | 1.52 |
| 3 | 2.83 | 1.56 | 1.46 | 1.52 |
| 4 | 1.08 | 1.55 | 1.46 | 3.70 |
| **Median** | **1.08** | **1.55 (`+0.47`)** | **1.46** | **1.52 (`+0.06`)** |

*Settles Job 121's `+1.5 ms` variance: `p5` (`35,413` blades) costs **`+0.47 ms`** and `p6` (`3,275` blades) costs **`+0.06 ms`** on steady-state medians.*

## 4. WebGL 2 High (`?backend=webgl`, Round 4 — identical fallback)

- `p3_lake_meadow`: **`14.85 ms`**, `239` draws, `861,136` tris, `38,750` blades (`lod0=2,443, lod1=5,727, lod2=2,266, under=3,850`), **`0` errors**, **`0` in-play compiles**.

## 5. Visual Proofs

| Day `p1`–`p3` (OLD vs NEW) | Day `p4`–`p6` (OLD vs NEW) |
| --- | --- |
| ![](j123_proof/day_p1_p3_sbs.webp) | ![](j123_proof/day_p4_p6_sbs.webp) |

| Color Match `p1`–`p3` (OFF vs ON) | Coverage (`bare15m`) & Shore Sand Feather |
| --- | --- |
| ![](j123_proof/color_match_p1_p3.webp) | ![](j123_proof/cov_and_shore.webp) |

| Dusk (all 6 places) | Rain (all 6 places) |
| --- | --- |
| ![](j123_proof/dusk_6places.webp) | ![](j123_proof/rain_6places.webp) |

| Phone `390×844` (`p1`, `p3`, `p5` OLD vs NEW) | WebGL 2 High (`p3`) |
| --- | --- |
| ![](j123_proof/phone_p1_p3_p5_sbs.webp) | ![](j123_proof/webgl2_high_p3.webp) |

*Stopped for review of Job 123 as requested.*
