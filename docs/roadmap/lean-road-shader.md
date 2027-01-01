# Lean Road & Breach Shaders + Cold-Boot Recovery (Job 313)

Branch: `feat/lean-road-shader` (base `feat/shader-pace` @ `10aced3f1`).

> **Hardware note:** All numbers below were measured on a **Quadro P1000** (`nvidia / pascal`, Chrome 153, Linux Vulkan WebGPU). **A Quadro P1000 is not an iPhone.** These are desktop Vulkan measurements — they do not promise iPhone Safari / Metal / WebKit compile times or watchdog behavior.

## 1. True-cold 5× median ablation (`id=79` road & `id=29` city glass)

Measured with `--disable-gpu-shader-disk-cache`, a tiny warm-up pipeline first (`WARMUP_TINY_MS = 73.5 ms`) to isolate shader cost from one-time GPU-process driver initialization, and a unique semantic literal salt (`output.color.x += 1e-6 * N`) on every run to defeat Dawn/NVIDIA's in-memory `VkPipelineCache`. (Without the salt, repeats returned cached `~141 ms`.)

### `id=79` — Natural Road Asphalt (`curbside-paving-streets`, `51,657 B` frag, `main = 30,348 B`, `42` texture samples)

| Variant | 5× Median (ms) | Notes |
| --- | --- | --- |
| **Baseline (full shader)** | **`653.8 ms`** | `[641.8, 639.5, 653.8, 665.2, 657.2]` |
| `-_u6` noise (32× → 0.5) | `576.2 ms` | `-77.6 ms` |
| `-feNatRoadAsphaltDetail` | `590.0 ms` | `-63.8 ms` |
| `-feNatRoadLaneReflect` | `601.1 ms` | `-52.7 ms` |
| `-feNatRoadReflectors` | `605.5 ms` | `-48.3 ms` |
| `-feStreetLight` | `566.3 ms` | `-87.5 ms` |
| `-feHeadlightTerm` | **`541.8 ms`** | `-112.0 ms` |
| `-feSirenWash` | `597.6 ms` | `-56.2 ms` |
| `-feStreetWear` | **`540.8 ms`** | `-113.0 ms` |
| `-fePuddleSpec` | `577.4 ms` | `-76.4 ms` |
| `-islNatCityStreetLines` | `598.6 ms` | `-55.2 ms` |
| `-islNatArrow` | `601.3 ms` | `-52.5 ms` |
| **`stub main() only`** | **`606.2 ms`** | **`92.7%` of compile time remains with `main()` stubbed!** |

### `id=29` — City Glass / Breach (`fe-city-glass-pbr-ao`, `44,798 B` frag, `main = 36,125 B`, `24` texture samples)

| Variant | 5× Median (ms) | Notes |
| --- | --- | --- |
| **Baseline (full shader)** | **`475.1 ms`** | `[464.5, 475.9, 466.5, 498.9, 475.1]` |
| `-_u19` noise (14× → 0.5) | `446.1 ms` | `-29.0 ms` |
| `-feStreetLight` | `437.9 ms` | `-37.2 ms` |
| `-feHeadlightTerm` | **`407.4 ms`** | `-67.7 ms` |
| `-feSirenWash` | `475.5 ms` | `+0.4 ms` |
| **`stub main() only`** | **`464.5 ms`** | **`97.8%` of compile time remains with `main()` stubbed!** |

### Root cause

1. **Why Job 309 saw `2.83–3.01 s` (`id=79`) and `1.78–1.88 s` (`id=29`):** the very first complex pipeline compiled in a fresh GPU process paid **`~2.2 s`** of one-time NVIDIA Vulkan SPIR-V/NVPTX compiler initialization on top of the shader's real `~654 ms` / `~475 ms` cost.
2. **Why `stub main()` still takes `606.2 / 464.5 ms`:** Dawn/Tint parse + IR + validation scales linearly at **`~10–11 ms/KB`** of WGSL source even before backend codegen. In `id=79` and `id=29`, `~7.5 KB` of `main()` is `var _vN` declarations emitted by Three.js NodeBuilder and most of the rest is inline TSL node expansion (`32×` `feWorldNoiseUv` in `id=79`, `9×` inline `bNoise` in `id=29`, duplicated `nMacroR`/`nMidR` across `cityStreet`/junction).

### Job 318 baselines (driver-warmed true cold, 5× median, untouched in 313)

| Book ID | Frag bytes | `main()` bytes | `textureSample*` | 5× Median (ms) |
| --- | --- | --- | --- | --- |
| `id=81` | `42,812 B` | `32,491 B` | `63` (`51×` `feWorldNoiseUv`) | **`421.1 ms`** |
| `id=63` | `34,563 B` | `25,602 B` | `34` | **`363.2 ms`** |
| `id=21` | `31,044 B` | `22,779 B` | `21` | **`309.5 ms`** |
| `id=65` | `28,842 B` | `20,817 B` | `12` | **`307.5 ms`** |
| `id=41` | `25,886 B` | `18,090 B` | `11` | **`284.7 ms`** |

*(All five are already `< 0.5 s` driver-warmed on P1000; `id=81`'s `51×` `feWorldNoiseUv` / `worldFbm` expansions are the clearest cleanup target for Job 318.)*

## 2. Changes applied (zero visual difference)

1. **`src/world/breachScars.ts` (shared `src/`, separate commit):** switched `bNoise` to reuse shared `worldNoise(p)` (`feWorldNoiseUv`, explicit LOD 0 — `3` nodes instead of `16`, eliminating `9` inline expansions in `id=29`), cached `rimBase` (avoiding the duplicate fetch inside `If(rich)`), removed unused `NOISE_SIZE` import.
   - Live `fe-city-glass-pbr-ao` fragment: **`44,798 B → 43,198 B` (`-1,600 B`, `-3.6%`)**.
2. **`examples/curbside-city/island/islandPaving.ts`:** hoisted `nMacroR` and `nMidR` out of the `If/Else` in `emitCityStreets()` so `cityStreet` and junctions share the two `worldNoise` lookups instead of emitting four.
3. **`examples/curbside-city/island/roadSurfaceDetail.ts`:** hoisted `cw = w / 9.5` once instead of dividing twice (kept readable WGSL since `installLeanWgsl` already strips whitespace).
   - Live `curbside-paving-streets` fragment: **`51,657 B → 51,441 B` (`-216 B`)**.
4. **`examples/curbside-city/main.ts`:** indented the body of the `try` block in `switchMap` (review nit from `bfc9893f2`), and bumped paced `RoadShaders.begin` to `batchSize: 2` without serial `waitGpu()` barriers between batches (since `withoutShaders()` already holds `roadShaders` during `skyLight`, `foliage`, `reactGround`, `loadFxAtlases`, `sky3d`, and `prewarm`).
5. **`src/webgpu/game/gamePipeline.ts` (shared `src/`, separate commit):** tracked active `prewarm` compile promises in a `Set` and, when `!opts.pace && this.lag`, waited on `Promise.race(pending)` instead of polling `setTimeout(0)` (which clamps to `4 ms` at nesting depth ≥ 5 in Chromium). Keeps `PACED_COMPILES = 2` intact so `prewarm` submits never spike `>500 ms`.
6. **`examples/public/assets/curbside/shaders/phone.json`:** regenerated so `city` does not miss the changed `glass`/`road` pages (`fits` had dropped to `0.667`).

Both `id=79` (`653.8 ms` baseline, `-216 B` leaner) and `id=29` (`475.1 ms` baseline, `-1,600 B` leaner) are well under the **`1.0 s` alone** target on a driver-warmed P1000.

## 3. `#33` / `#34` `TextureCheck.read()` timing split

Timed `onSubmittedWorkDone()` right before `TextureCheck.read()` separately from `read()` itself (temporary probe reverted cleanly):

| Target | `preWaitMs` (waiting behind `EnvironmentBake`) | `readMs` (`TextureCheck.read()` itself) | Verdict |
| --- | --- | --- | --- |
| `768×1024` PMREM (`#33`) | **`1,450.8 ms`** | **`1,055.8 ms`** | `good` |
| `16×16` DFG table (`#34`) | **`124.5 ms`** | **`4.9 ms`** | `good` |

Answer: **both.** On the `768×1024` PMREM, `1,450.8 ms` is waiting for work submitted right before it **and** `1,055.8 ms` is `TextureCheck.read()` itself (quad render + `readRenderTargetPixelsAsync` on `768×1024`). On the `16×16` DFG table, `read()` itself is only `4.9 ms`.

## 4. Cold-boot recovery comparison (`phone`, WebGPU, `?holdBehind=400`, Vite dev server)

| Variant | City `total` (`prewarm`, `pre>500`, `maxPre`) | Sterling `total` (`prewarm`, `pre>500`, `maxPre`) | Palmera `total` (`prewarm`, `pre>500`, `maxPre`) |
| --- | --- | --- | --- |
| `cap=4`, `setTimeout(0)` | `18,395 ms` (`pre>500=2`, `539.3 ms`) | `11,908 ms` (`pre>500=0`, `329.9 ms`) | `15,132 ms` (`pre>500=3`, `505.3 ms`) |
| `cap=2`, `setTimeout(0)` (no `waitGpu`) | `18,689 ms` (`8,108 ms`, `pre>500=2`, `500.8 ms`) | `14,298 ms` (`6,402 ms`, `pre>500=0`, `410.1 ms`) | `14,841 ms` (`6,114 ms`, `pre>500=0`, `403.5 ms`) |
| `opts.pace` only (no cold cap) | `15,185 ms` (`4,668 ms`, **`pre>500=6`**, `637.4 ms`) | `9,997 ms` (`4,080 ms`, **`pre>500=2`**, `542.5 ms`) | `14,800 ms` (`5,020 ms`, **`pre>500=17`**, `762.4 ms`) |
| **`cap=2`, `Promise.race` (kept)** | **`15,647 ms`** (`6,888 ms`, **`pre>500=0`**, `468.1 ms`) | `14,414 ms` (`6,725 ms`, **`pre>500=0`**, `459.1 ms`) | `16,085 ms` (`6,213 ms`, **`pre>500=0`**, `439.7 ms`) |

**Honest result on the `≥ 1 s` start recovery target:**
- **Why unlimited (`opts.pace` only) was rejected:** `recordFrame()` submits GPU work (`before = 1–20`, `async0 = 5–41`), so removing the cold cap caused **`pre>500 = 6 / 2 / 17`** (`maxPre = 637 / 543 / 762 ms`).
- **What `Promise.race` (`cap=2`) achieved:** **`pre>500 = 0`** across all three towns (`maxPre = 468 / 459 / 440 ms`), City `prewarm` dropped **`8,108 → 6,888 ms` (`-1.22 s`)** and City `total` dropped **`16,677` (Job 309) → `15,647 ms` (`-1.03 s`)**. Sterling (`14,414 ms`) and Palmera (`16,085 ms`) still spend **`~3.3–3.9 s`** waiting on `PACED_COMPILES = 2` (vs `~2.8 s` main-thread `build`); recovering that last `~1–2 s` on Sterling/Palmera without `pre>500` requires either cutting `recordFrame`'s internal GPU submits or reducing `shader` count/size further.
- *(Dev-server runs also include `±1–2 s` of Vite module transform variance; `page + modules` ranged `2.4–4.6 s`.)*

## 5. Visual proof (`docs/proof/j313/j313_roads_unchanged.jpg`, `166 KB`, `err = 0`)

Captured live 3D WebGPU page screenshots across all 6 towns (`City` Day Phone, `Sterling` Night+Wet Phone, `Palmera` Day+Wet High, `Low Key` Night High, `Northridge` Day Phone, `Northpass` Night+Wet High): visually inspected — clean asphalt wear, tar cracks, crosswalks, road legends, lane paint, headlight cones, wet sheen, shadows, and zero console errors.

## 6. Job 318 — `feWorldFbm` shared WGSL/GLSL function (`worldLight.ts` + `phone.json`)

Replaced the inline 3-octave TSL `worldFbmFn` expansion in `src/world/worldLight.ts` with a `DualWorldLightNode` calling a single laid-out function (`feWorldFbm` + `feNoiseAt` using `textureLoad` / `texelFetch` with `& 255` integer wrap and bilinear smoothstep interpolation). Eliminates repeated `feWorldNoiseUv` expansion at every `worldFbm` call site across book ids `63, 65, 41, 21, 81` and road shaders.

> **Honest runtime trade-off:** `feNoiseAt` uses 4 L1-cached `textureLoad` fetches per octave (`3 × 4 = 12` integer texel loads per `feWorldFbm` call) instead of 3 hardware bilinear `textureSampleLevel` fetches. Verified `0` errors and pixel-identical Curbside City output on both **WebGPU** and **WebGL 2** ([`docs/proof/j318/j318_worldfbm_proof.jpg`](../proof/j318/j318_worldfbm_proof.jpg)).

### Fragment WGSL size & Tint module parse (5× median, Quadro P1000 — not an iPhone)

| Shader pair | Old bytes | New bytes | Delta | Old parse (ms) | New parse (ms) | Delta |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Road (`s1 → s2`, `fbm×6`) | `51,441 B` | `50,051 B` | `-1,390 B` | `53.5` | `51.6` | `-1.9 ms` |
| `id=81` (`s5 → s9`, `fbm×11`) | `42,812 B` | `39,886 B` | `-2,926 B` | `42.5` | `41.1` | `-1.4 ms` |
| `id=81b` (`s6 → s10`, `fbm×10`) | `42,280 B` | `38,902 B` | `-3,378 B` | `41.5` | `36.6` | `-4.9 ms (-11.8%)` |
| `40k` (`s8 → s11`, `fbm×2`) | `40,691 B` | `38,242 B` | `-2,449 B` | `37.4` | `35.9` | `-1.5 ms` |

*(Isolated `createShaderModule` + `getCompilationInfo` 5× median with semantic salt `output.color.x += 1e-6 * N` and `--disable-gpu-shader-disk-cache` after a `44.9 ms` warm-up; `feWorldNoiseUv` counts dropped `52 → 25`, `54 → 28`, `31 → 16`, `24 → 15`.)*

### `examples/public/assets/curbside/shaders/phone.json` (all 12 levels populated)

- All 6 primary `float32-filterable` towns + all 6 `~no-float32-filterable` variants recorded (`city 120/115`, `sterling 108/103`, `palmera 111/106`, `lowkey 100/95`, `northridge 102/97`, `northpass 113/108`; `419` pipelines, `3,852 KB` — note `scripts/curbside-shader-book.mjs` intermittently returned `5` pipelines on `~no-float32-filterable` until retried).

