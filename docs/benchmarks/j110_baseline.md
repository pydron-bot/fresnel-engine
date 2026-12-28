# Job 110 — Curbside High (`1920×1080`) Baseline Per-Pass GPU Breakdown

Branch: `feat/curbside-lighter` (branched from `origin/main` @ `a411da35`)
GPU: Quadro P1000 (Vulkan / ANGLE, ~80 GB/s memory bandwidth), headless Chromium WebGPU (`?play=1&seed=42&tier=high&backend=webgpu&wetSsr=1&governor=0&gputime=1`, `0` console/page errors).

*Reported before making any code changes, per Job 110 Step 1.*

## 1. Frame Totals (All 6 Towns by Day + Wet City Night)

| Scene | GPU Med (ms) | GPU p95 (ms) | Frame Med (ms) | Total Draws | Total Tris | Pipelines (Start→End) | Active Features |
| --- | ---: | ---: | ---: | ---: | ---: | :---: | --- |
| **Low Key** (day, `h=11`) | **21.12** | 21.83 | 19.5 | 401 | 1,077,193 | 252 → 252 | clouds, GTAO, bloom, SMAA, late |
| **Test Lake** (day, `h=11`) | **23.72** | 24.12 | 17.9 | 307 | 915,423 | 232 → 232 | clouds, GTAO, bloom, SMAA, late |
| **Northridge** (day, `h=11`) | **20.22** | 20.25 | 16.6 | 265 | 871,554 | 253 → 253 | clouds, GTAO, bloom, SMAA, late |
| **Northpass** (day, `h=11`) | **24.78** | 24.99 | 18.1 | 360 | 1,160,100 | 274 → 274 | clouds, GTAO, bloom, SMAA, late |
| **Palmera** (day, `h=11`) | **23.88** | 24.74 | 20.0 | 400 | 1,426,713 | 266 → 266 | clouds, GTAO, bloom, SMAA, late |
| **City** (day, `h=11`) | **26.87** | 27.14 | 17.0 | 320 | 1,023,433 | 293 → 293 | clouds, GTAO, bloom, SMAA, late |
| **City wet night** (`h=22, rain=1`) | **30.62** | 30.96 | 20.6 | 342 | 1,338,590 | 293 → 293 | + deferred headlights (`0.79 ms`) |

## 2. Per-Pass GPU Time, Draws & Triangles (Primary Frame Passes)

Measured via WebGPU timestamp queries (`timestampQueryPool.render`) paired with `InspectorBase` draw/triangle accounting averaged over 50 steady frames.

| Pass | Low Key | Test Lake | Northridge | Northpass | Palmera | City (day) | City (wet night) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Main scene pass** (`r:4`) | **8.71 ms** (204d, 405k) | **8.81 ms** (168d, 380k) | **9.10 ms** (144d, 415k) | **10.69 ms** (177d, 404k) | **9.86 ms** (215d, 561k) | **12.27 ms** (178d, 434k) | **14.26 ms** (154d, 390k) |
| **Normals pre-pass** (`r:2`) | **2.31 ms** (183d, 388k) | **2.20 ms** (151d, 363k) | **2.42 ms** (131d, 411k) | **3.23 ms** (155d, 400k) | **2.41 ms** (192d, 544k) | **2.54 ms** (152d, 413k) | **2.78 ms** (121d, 324k) |
| **GTAO raw** (`GTAONode.AO`) | **1.99 ms** (1d) | **2.01 ms** (1d) | **2.11 ms** (1d) | **2.04 ms** (1d) | **2.08 ms** (1d) | **2.24 ms** (1d) | **2.24 ms** (1d) |
| **Shadow map** (`ShadowMap`) | **0.95 ms** (67d, 499k) | **0.90 ms** (68d, 504k) | **0.85 ms** (50d, 344k) | **0.90 ms** (54d, 517k) | **1.01 ms** (77d, 722k) | **1.10 ms** (70d, 530k) | **1.07 ms** (62d, 476k) |
| **SMAA source copy + tone** | **0.88 ms** (1d) | **0.89 ms** (1d) | **0.88 ms** (1d) | **0.89 ms** (1d) | **0.88 ms** (1d) | **0.88 ms** (1d) | **0.88 ms** (1d) |
| **Bloom level 0** (13-tap Karis) | **0.87 ms** (1d) | **0.87 ms** (1d) | **0.87 ms** (1d) | **0.87 ms** (1d) | **0.87 ms** (1d) | **0.87 ms** (1d) | **0.87 ms** (1d) |
| **Late layer: scene colour copy** | **0.83 ms** (1d) | **0.83 ms** (1d) | **0.83 ms** (1d) | —* | **0.83 ms** (1d) | **0.83 ms** (1d) | **0.83 ms** (1d) |
| **SMAA weights** | —* | **0.72 ms** (1d) | —* | —* | **0.81 ms** (1d) | **0.84 ms** (1d) | **0.81 ms** (1d) |
| **Post composite** (inline SMAA) | —* | **0.58 ms** (1d) | —* | —* | **0.57 ms** (1d) | **0.57 ms** (1d) | —* |
| **Deferred headlights** (half) | — | — | — | — | — | — | **0.79 ms** (1d) |
| **Rest** (AO denoise H/V, clouds, bloom mips 1–5, SMAA edges, late pass) | ~4.6 ms | ~5.9 ms | ~3.2 ms | ~6.2 ms | ~4.6 ms | ~4.7 ms | ~6.1 ms |

*\*Present in every frame at the same ~0.57–0.84 ms bandwidth tier; dropped below the top-12 stdout summary in that town's dump. Full City single-frame (`f236`) breakdown from `timestampQueryPool`: `scene pass 12.22`, `normals pre-pass 2.14`, `GTAO 2.23`, `shadow 1.10`, `bloom level 0 0.89`, `SMAA source 0.88`, `SMAA weights 0.85`, `late layer copy 0.83`, `post composite 0.57`, `AO denoise H 0.47`, `AO denoise V 0.40`, `clouds/misc (r:12) 0.35`, `SMAA edges 0.35`, `bloom upsample/mips 0.54`, `late draw 0.02 ms`.*

## 3. Top Findings (Pure Zero-Look-Change Candidates to Implement Next)

Note the **Quadro P1000 memory bandwidth ceiling**: every `1920×1080` `RGBA16F` fullscreen pass costs **`~0.83–0.88 ms`**.

1. **Redundant full-res `'late layer: scene colour'` copy (`0.83 ms` + overhead in `bloom: level 0`):** `post.ts:1681` executes `copyOf(color, 'late layer: scene colour')` **every single frame**, even when `late.active === false` (zero active blasts/heat haze sprites). Skipping that copy when idle and keeping direct bloom source sampling saves **`~0.85–1.0 ms`**.
2. **Wasted `GTAONode` + `BilateralAoNode` work (`2.24 + 0.47 + 0.40 = ~3.1 ms`):** `BilateralAoNode` discards all AO beyond `60 m` and on sky pixels (`d >= 0.9995`), yet `GTAONode` still executes all 16 samples per half-res pixel on sky/horizon/distant fragments, and `BilateralAoNode` allocates full 4-byte `RGBA8` targets instead of 1-byte `RedFormat` (only `.r` is read). Adding early-out guards for sky & `>60 m` in GTAO + `RedFormat` AO denoise targets gives identical output with lower bandwidth & ALU cost.
3. **Main scene pass fragment cost (`8.7–14.3 ms`) / `bloom: level 0` (`0.87 ms`):** Investigate `scenePass` pixel overdraw, `alphaTest` foliage / `prePass` early-Z (`depthWrite` / `depthFunc`), and why `bloom: level 0` spends `0.87 ms` at `960×540` (13 full-res `RGBA16F` taps).

**Zero look compromises** will be made; anything that changes visual output will be documented instead of applied.
