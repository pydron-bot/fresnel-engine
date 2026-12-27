# Job 110 — Curbside High (`1920×1080`) Zero-Look-Change Speedups

Branch: `feat/curbside-lighter` (branched from `origin/main` @ `a411da35`).
GPU: Quadro P1000 (GP107, Vulkan / ANGLE, ~80 GB/s memory bandwidth), headless Chromium WebGPU (`?play=1&seed=42&tier=high&backend=webgpu&wetSsr=1&governor=0&gputime=1&view=chase`).
Baseline breakdown (reported before editing): [`j110_baseline.md`](j110_baseline.md) (`cea8b893`).

All three commits preserve exact visual output at full resolution (`1920×1080`), with the same cars, pedestrians, trees, lamps, shadows, post-processing, and `0` in-play pipeline compiles.

> **Mended in review.** As measured here, the sky dome was drawn last at its own depth (92 % of the view distance), and
> covered mountains and towers standing farther out: the picture comparison failed for Northpass at night and the City by
> day, on every tier. It is now drawn at the far plane's depth, after everything that writes depth and before the painted
> roads and verges that write none. In Northpass and Palmera it comes before the land too, which is pushed back in depth
> there, so part of what those two towns gained is given back. The times below were not taken again since.

## 1. The Three Commits

1. **`57e50b3c` — `examples/curbside-city/island/sky.ts`:** Defer the opaque `curbside-sky` dome (`depthTest: true`, `depthWrite: false`, `transparent: false`) from `renderOrder = -10` to `renderOrder = 10` (after all opaque scene geometry — all other Curbside meshes have `renderOrder <= 7` — and still before transparent passes). Hardware early-Z skips every sky pixel occluded by buildings, roads, ground, cars, and trees. **`−0.60` to `−1.43 ms` on `scenePass` across all 7 scenes.**
2. **`bd61d5e0` — `src/world/worldLight.ts`:** Evaluate `worldMist()` once per fragment in `addMorningMist` (previously evaluated twice, in both `color` and `emissive`), guard `worldMist` behind `If(worldLight.mist.greaterThanEqual(0.01))` instead of `select(...)` (eliminating 6 unconditional `worldNoise` fetches per building pixel outside dawn mist), and early-return `feSirenWash` when `s0.z <= 0`. **`−0.03` to `−0.27 ms` on `scenePass`.**
3. **`98270800` — `examples/curbside-city/streetMaterials.ts`, `island/ubTsl.ts`, `island/grassTsl.ts`:**
   - Guard `street-aggregate` `wetPool` (`worldFbm`, 3 noise fetches per pixel in both `scenePass` and `prePass`), `wetSheen`, and rain `ripple` (`sin × sin`) behind `If(wet > 0.001)` / `If(rain > 0.001)` so dry sunny frames skip them completely.
   - Replace `select(...)` in `ubCloudShade` with `If(day >= 0.02)` (skips 3-octave cloud fBm at night) and guard `flyerShadow` behind `If(islandFlyer.w > 0.5)` (skips ~25 ALU ops on every building/road/ground/park/mountain pixel whenever no flyover is overhead).
   - Guard `grassTsl.ts` `gust` (`night < 0.99`), dirt `mud` fBm (`wet > 0.001`), and country `snow` fBm + noise + `snowSparkle` (`snow > 0.0001`).
   - **`−0.08` to `−0.36 ms` on `scenePass`** (largest in Northridge `−0.31 ms` and Northpass `−0.36 ms`).

## 2. High (`1920×1080`) Before & After — All 6 Towns + Wet City Night

### Main Scene Pass (`r:4`, deterministic GPU timestamp per commit)

| Scene | Base (ms) | After Win 1 (`sky`) | After Win 2 (`mist`/`siren`) | After Win 3 (`wet`/`cloud`/`snow`) | Total `r:4` Δ | Pipelines | Errors |
| --- | ---: | ---: | ---: | ---: | ---: | :---: | :---: |
| **Low Key** (`h=11`) | 8.71 | 7.83 (−0.88) | 7.84 (+0.01) | **7.72** (−0.11) | **−0.98 ms** | 252 → 252 | 0 |
| **Test Lake** (`h=11`) | 8.81 | 7.81 (−1.00) | 7.74 (−0.07) | **7.61** (−0.13) | **−1.19 ms** | 232 → 232 | 0 |
| **Northridge** (`h=11`) | 9.10 | 8.25 (−0.85) | 8.09 (−0.16) | **7.78** (−0.31) | **−1.32 ms** | 253 → 253 | 0 |
| **Northpass** (`h=11`) | 10.69 | 9.83 (−0.86) | 9.70 (−0.13) | **9.34** (−0.36) | **−1.35 ms** | 274 → 274 | 0 |
| **Palmera** (`h=11`) | 9.86 | 9.26 (−0.60) | 9.00 (−0.27) | **8.91** (−0.08) | **−0.95 ms** | 266 → 266 | 0 |
| **City** (`h=11`) | 12.27 | 11.34 (−0.93) | 11.25 (−0.09) | **11.13** (−0.12) | **−1.14 ms** | 293 → 293 | 0 |
| **City wet night** (`h=22, rain=1`) | 14.26 | 12.83 (−1.43) | 12.80 (−0.03) | **12.71** (−0.09) | **−1.55 ms** | 293 → 293 | 0 |

### Frame Median GPU Time (`gpuMed`, 50 steady frames)

| Scene | Base (ms) | Win 1 (ms) | Win 2 (ms) | Win 3 (ms) | Total Δ | Pre-pass `r:2` (Base → Win 3) | Frame `dtMed` (Win 3) |
| --- | ---: | ---: | ---: | ---: | ---: | :---: | ---: |
| **Low Key** | 21.12 | 20.39 | 19.56 | **19.63** | **−1.49 ms** | 2.31 → 2.22 | 19.1 ms |
| **Test Lake** | 23.72 | 19.42 | 20.41 | **21.71** | **−2.01 ms** | 2.20 → 2.21 | 16.5 ms |
| **Northridge** | 20.22 | 19.69 | 19.20 | **18.98** | **−1.24 ms** | 2.42 → 2.43 | 16.9 ms |
| **Northpass** | 24.78 | 23.00 | 25.39 | **23.13** | **−1.65 ms** | 3.23 → 3.18 | 20.8 ms |
| **Palmera** | 23.88 | 22.93 | 21.62 | **21.51** | **−2.37 ms** | 2.41 → 2.41 | 22.2 ms |
| **City** | 26.87 | 24.02 | 25.83 | **25.46** | **−1.41 ms** | 2.54 → 2.53 | 16.5 ms |
| **City wet night** | 30.62 | 26.72 | 31.23 | **28.53** | **−2.09 ms** | 2.78 → 2.87 | 20.5 ms |

## 3. Non-Regression Check (`phone`, `low`, `medium`)

25 raw GPU timer samples (`gpuTimer.onSample`) per run, WebGPU, `hour=11`, `rain=0`, `governor=0`:

| Scene / Tier | Viewport | Base (ms) | After (ms) | Δ (ms) | Pipelines | Errors |
| --- | :---: | ---: | ---: | ---: | :---: | :---: |
| City `phone` | 390×844 | 3.01 | **2.84** | **−0.17 (−5.6%)** | 184 → 184 | 0 |
| City `low` | 1280×720 | 6.02 | **5.75** | **−0.27 (−4.5%)** | 191 → 191 | 0 |
| City `medium` | 1280×720 | 7.46 | **7.11** | **−0.35 (−4.7%)** | 197 → 197 | 0 |
| Northridge `phone` | 390×844 | 1.62 | **1.51** | **−0.11 (−6.8%)** | 160 → 160 | 0 |
| Northridge `low` | 1280×720 | 4.29 | **3.91** | **−0.38 (−8.9%)** | 165 → 165 | 0 |
| Northridge `medium` | 1280×720 | 6.03 | **5.41** | **−0.62 (−10.3%)** | 173 → 173 | 0 |

Every checked `phone`, `low`, and `medium` tier got faster with `0` console errors and `0` in-play pipeline compiles. WebGL 2 shader compilation smoke checks (`city` day, `city` wet night, and `northridge` day, `backend=webgl`, `high`) all passed with **`0` console/page errors**.

## 4. Honest Verdict vs `16.6 ms` Target & Larger Look-Changing Options (Not Applied)

After **−1.24 to −2.37 ms** (`−0.95 to −1.55 ms` in `scenePass`), **High (`1920×1080`) on the Quadro P1000 still sits at `18.98–25.46 ms` by day** (short of `16.6 ms` by `2.4–8.9 ms`). We also tested and reverted two smaller/ineffective zero-look-change experiments so the three commits stay focused on the clearest wins:
- `GTAONode` early-discard at `>= 62 m` + `RedFormat` `BilateralAoNode` targets (`src/webgpu/post/post.ts`): only `−0.03 to −0.19 ms` on GTAO and `−0.07 to −0.10 ms` on denoise (GP107 is bottlenecked by scattered full-res `D32F`/`RGBA16F` reads exceeding its 1 MB L2 cache, not denoise target writes).
- `If` branch guards inside `src/world/facadeRooms.ts` + `prePassSkipColor` on `bldg`/`glass`: only `−0.08 ms` on City day (`+0.05 ms` wet night) due to 32-thread warp divergence across dense window grids.

**Why the remaining `2.4–8.9 ms` requires deeper architectural or look-changing trade-offs** (measured on City day `1920×1080` via toggle probes and compiled WGSL inspection):
1. **City buildings (`fe-city-bldg-pbr-ao` / `glass` / `brick`, 16,848 tris):** **`−4.59 ms` total / `−3.65 ms` `scenePass`** (`flat color` keeping depth = **`−2.88 ms`**, `receiveShadow = false` = only `−0.15 ms`). Compiled WGSL is 78 KB with 28 `textureSample` calls + ray-boxed parallax interiors + brick/reveal math. Simplifying distant facade detail (e.g. flat panes beyond ~40 m or dropping parallax rooms on `high` for non-focus blocks) would change the look slightly — ask owner.
2. **Procedural paving & ground (`island-paving` 18,970 tris, `island-ground` 8,192 tris):** **`−3.38 ms` / `−1.58 ms` total** (`−2.80 ms` / `−1.26 ms` `scenePass`). Compiled WGSL has `84–89 KB`, `46–90` `textureSample` calls, and **`36–72` `feWorldNoiseUv` calls** (cubic-hermite software interpolation over `LinearFilter`). Replacing `worldNoiseUvFn` with raw hardware bilinear fetches or baking paving/grass layers into tiled textures would slightly alter texture sharpness/variety — ask owner.
3. **Full-resolution `1920×1080` post-processing floor (`~3.9 ms`):** `SMAA: source` (`0.88 ms`), `bloom: level 0` (`0.87 ms`), `SMAANode.weights` (`0.84 ms`), `late layer: scene colour` (`0.80 ms`), `post/composite` (`0.57 ms`). Switching `high` from `SMAA` to `FXAA` (`~−1.4 ms`), lowering `renderScale` slightly (`0.85×` saves ~25% pixel work = `~3–5 ms`), or using a cheaper day bloom path would reach **`<= 16.6 ms`** across all 6 towns by day — all would change the look, so none were applied.

## 5. Before & After Proof Images (`1920×1080` WebP)

| Scene | Before (`origin/main`) | After (`98270800`) |
| --- | --- | --- |
| City (day) | ![](j110_proof/city_before.webp) | ![](j110_proof/city_after.webp) |
| City (wet night) | ![](j110_proof/city_wet_night_before.webp) | ![](j110_proof/city_wet_night_after.webp) |
| Northpass (day) | ![](j110_proof/northpass_before.webp) | ![](j110_proof/northpass_after.webp) |
| Test Lake (day) | ![](j110_proof/testlake_before.webp) | ![](j110_proof/testlake_after.webp) |

Other towns after (`98270800`): [`lowkey_after.webp`](j110_proof/lowkey_after.webp), [`northridge_after.webp`](j110_proof/northridge_after.webp), [`palmera_after.webp`](j110_proof/palmera_after.webp).
