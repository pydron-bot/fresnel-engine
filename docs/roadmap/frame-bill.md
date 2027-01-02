# Job 377 — What Is the Slowest Thing in a Frame, Per Game (`feat/frame-bill`)

Measured only — zero engine or game source changes. Branched from `origin/main` (`57587aea9`, release `9.0.0-rc.128`).

- **Hardware:** NVIDIA Quadro P1000 (Pascal, `isFallbackAdapter: false`, no `shader-f16`), Linux Vulkan WebGPU (`--use-angle=vulkan`).
- **Viewports:** Phone `390×844` @ `deviceScaleFactor: 2` (`780×1688` CSS-scaled, internal render scale capped by each game's Phone tier); High `1920×1080` @ `1×`.
- **Method:** `GPUDevice.createCommandEncoder` timestamp queries (`timestamp-query`) per render/compute pass, V8 CDP CPU profiler (`ms/frame` self time excluding `(idle)`/`(program)`/`(garbage collector)`), live `draw`/`drawIndexed` + triangle counters, `createTexture` byte accounting (format × mip chain × depth/layers), and `writeTexture` call counters. `Storm Rescue 1.5.0` was built from `external/storm-rescue` (`npm run build && npm run build:storm-rescue`) and piloted with `?pilot&governor=0&benchGpu=1`.

---

## 1. Curbside City (`examples/curbside-city`, all 7 towns × Day & Wet Night)

Zero console errors across all 28 town/weather/tier cells. Note: `storm-trials` (`?tier=phone|high`) was also probed separately in Batch 1 (`p50 14.3/14.8 ms`, `gpu 0.45/2.55 ms`, `36/41` draws, `24k/59k` tris, `6.6/27.0 MB` tex) before building `external/storm-rescue`.

| Town | Weather | Tier | p50 ms | p95 ms | GPU ms | Draws | Tris | Tex MB | Top CPU Function (ms/f) |
|---|---|---|---:|---:|---:|---:|---:|---:|---|
| The City | Day | Phone | 15.4 | 24.9 | 4.56 | 93 | 152,276 | 103.2 | `_getTextureMemorySize` (0.70) |
| The City | Day | High | 31.8 | 35.7 | 24.00 | 350 | 1,152,075 | 503.7 | `_getTextureMemorySize` (1.57) |
| The City | Wet Night | Phone | 15.3 | 16.8 | 5.96 | 97 | 157,005 | 103.2 | `_getTextureMemorySize` (1.15) |
| The City | Wet Night | High | 34.2 | 39.0 | 25.83 | 372 | 1,494,008 | 503.7 | `_getTextureMemorySize` (1.42) |
| Low Key | Day | Phone | 15.2 | 17.7 | 5.60 | 89 | 118,223 | 88.8 | `_getTextureMemorySize` (1.68) |
| Low Key | Day | High | 28.5 | 34.6 | 19.36 | 402 | 1,170,621 | 446.2 | `_getTextureMemorySize` (2.02) |
| Low Key | Wet Night | Phone | 15.3 | 17.9 | 4.27 | 92 | 117,055 | 88.8 | `_getTextureMemorySize` (1.43) |
| Low Key | Wet Night | High | 29.3 | 36.0 | 20.28 | 412 | 1,510,057 | 446.2 | `updateMatrixWorld` (1.66) |
| Northridge | Day | Phone | 15.3 | 17.2 | 5.56 | 79 | 145,874 | 88.0 | `_getTextureMemorySize` (0.46) |
| Northridge | Day | High | 27.2 | 32.8 | 18.82 | 271 | 903,520 | 369.2 | `updateMatrixWorld` (0.86) |
| Northridge | Wet Night | Phone | 15.3 | 16.8 | 4.86 | 78 | 145,553 | 88.0 | `updateMatrixWorld` (0.54) |
| Northridge | Wet Night | High | 27.7 | 33.1 | 19.90 | 290 | 1,101,241 | 369.2 | `project` (1.09) |
| Test Lake | Day | Phone | 15.4 | 16.8 | 3.55 | 77 | 66,636 | 81.8 | `_getTextureMemorySize` (1.82) |
| Test Lake | Day | High | 29.3 | 35.1 | 20.17 | 322 | 1,004,651 | 356.4 | `_getTextureMemorySize` (1.89) |
| Test Lake | Wet Night | Phone | 15.3 | 17.1 | 5.46 | 85 | 77,030 | 81.8 | `_getTextureMemorySize` (1.78) |
| Test Lake | Wet Night | High | 30.2 | 36.9 | 20.95 | 333 | 1,180,588 | 356.3 | `_getTextureMemorySize` (1.56) |
| Port Sterling | Day | Phone | 15.4 | 17.3 | 3.52 | 83 | 115,050 | 108.3 | `_getTextureMemorySize` (1.46) |
| Port Sterling | Day | High | 27.3 | 32.3 | 17.83 | 342 | 947,157 | 407.4 | `_getTextureMemorySize` (1.77) |
| Port Sterling | Wet Night | Phone | 15.4 | 17.3 | 4.41 | 94 | 129,060 | 108.3 | `_getTextureMemorySize` (1.69) |
| Port Sterling | Wet Night | High | 29.2 | 36.9 | 19.21 | 357 | 1,056,448 | 407.4 | `_getTextureMemorySize` (1.67) |
| Northpass | Day | Phone | 15.3 | 17.3 | 5.31 | 79 | 87,603 | 101.9 | `_getTextureMemorySize` (1.01) |
| Northpass | Day | High | 30.8 | 35.7 | 22.86 | 389 | 1,255,809 | 472.0 | `_getTextureMemorySize` (1.49) |
| Northpass | Wet Night | Phone | 15.4 | 17.5 | 6.22 | 89 | 99,953 | 101.9 | `_getTextureMemorySize` (1.21) |
| Northpass | Wet Night | High | 32.0 | 38.0 | 24.35 | 428 | 1,506,793 | 472.0 | `_getTextureMemorySize` (1.99) |
| Palmera | Day | Phone | 15.3 | 17.0 | 4.83 | 100 | 173,619 | 100.4 | `_getTextureMemorySize` (1.57) |
| Palmera | Day | High | 30.5 | 35.5 | 21.41 | 445 | 1,601,066 | 468.4 | `updateMatrixWorld` (1.68) |
| Palmera | Wet Night | Phone | 15.3 | 16.9 | 6.05 | 107 | 176,395 | 100.4 | `_getTextureMemorySize` (1.26) |
| Palmera | Wet Night | High | 32.2 | 37.3 | 23.41 | 481 | 1,853,172 | 468.4 | `updateMatrixWorld` (1.64) |

**Detailed Pass Breakdown — The City (`bill_passes_all.json`, `0` errors):**

- **Day Phone** (`608×1316`, `gpu=4.57 ms`, `wTex=1.84/f`, `103.2 MB`): main `608×1316 rgba16float [1c+D]` **3.738 ms** (2.21×, 78.7d, 134k t); composite `608×1316 rgba8unorm` **0.397 ms**; `canvas` **0.251 ms**; shadow `1024×1024 depth24plus` **0.123 ms** (11d); half-res `304×658 rgba16float` **0.041 ms**.
- **Day High** (`1920×1080`, `gpu=23.75 ms`, `wTex=5.28/f`, `503.7 MB`): main `1920×1080 rgba16float [1c+D]` **14.494 ms** (3.17×, 266.4d, 705k t); AO `960×540 r8unorm` **2.025 ms**; half-res `960×540 rgba16float` **1.261 ms** (3.17×); `1920×1080 rgba8unorm [1c+D]` **0.931 ms**; `1920×1080 rgba8unorm [1c]` **0.928 ms**; `960×540 rgba8unorm` **0.926 ms** (2.11×); `1920×1080 rgba16float [1c+D]` load **0.880 ms**; shadow `2048×2048 depth24plus` **0.771 ms** (53.9d, 435k t).
- **Wet Night Phone** (`gpu=6.07 ms`, `wTex=3.84/f`): main `608×1316 rgba16float` **5.232 ms** (2.09×, 82.8d); composite **0.380 ms**; `canvas` **0.238 ms**; shadow **0.131 ms**.
- **Wet Night High** (`gpu=25.85 ms`, `wTex=5.24/f`): main `1920×1080 rgba16float` **15.724 ms** (3.14×, 244.3d, 640k t); AO `960×540 r8unorm` **2.007 ms**; half-res `960×540 rgba16float` **1.880 ms** (3.14×); `1920×1080 rgba8unorm [1c+D]` **0.920 ms**; `960×540 rgba8unorm` **0.918 ms** (2.10×); `1920×1080 rgba8unorm [1c]` **0.882 ms**; shadow `2048×2048` **0.804 ms** (53.4d, 435k t).
- **Largest texture buckets (The City High, `503.7 MB` / `134` textures):** `3× 2048×2048 rgba8unorm-srgb m12` (`64.0 MB`), `3× 1920×1080 rgba16float [output]` (`47.5 MB`), `2× 2048×2048 rgba8unorm m12` (`42.7 MB`), `4× 1920×1080 depth24plus` (`31.6 MB`), `3× 1920×1080 depth24plus [Pass / Depth]` (`23.7 MB`).

**Top 3 Most Expensive Things — Curbside City:**

1. **Main `1920×1080 rgba16float` scene passes (14.49–15.72 ms GPU, 61% of High GPU time, 3.14–3.17 passes/frame)**
   - *How to halve:* Lower internal render scale (`0.75×` = `1440×810` cuts pixel count by 44%) and/or merge the extra full-res `rgba16float` opaque/transparent/wet passes + switch distant city blocks to simpler PBR/vertex-color shaders.
   - *What the picture loses:* Softer distant signage, facade lines, and wet specular edges (unless paired with crisp TAA/upsampling); slightly flatter far-field shading.
2. **Half-res AO + bloom/reflection post passes (`960×540 r8unorm` 2.01–2.03 ms + `960×540 rgba16float` 1.26–1.88 ms ≈ 3.3–3.9 ms GPU, plus `2048×2048` textures totaling 503.7 MB)**
   - *How to halve:* Run AO at quarter-res (`480×270`) with bilateral upsample or fewer taps, share/alias transient `rgba16float`/`depth24plus` render targets, and BC7/Basis-compress or halve the 2K atlas maps.
   - *What the picture loses:* Slightly softer contact creases around curbs/wheels/tires and mild softening of puddle/sign close-ups under heavy zoom.
3. **CPU texture-update bookkeeping (`_getTextureMemorySize`, 0.46–2.02 ms/f, #1 CPU hotspot in 22/28 cells; `writeTexture` 1.84–5.28×/f, ~214 KB/f on High)**
   - *How to halve:* Throttle dynamic `CanvasTexture` / minimap / overlay uploads (`needsUpdate = true` only when dirty or every 3–4 frames instead of every frame), and avoid per-frame `RenderTarget` flag churn that triggers `info.updateTexture()`.
   - *What the picture loses:* Minimap or dynamic UI canvases update at 15–20 Hz instead of 60 Hz (imperceptible for HUD overlays; zero static scene loss).

---

## 2. Storm Rescue 1.5.0 (`external/storm-rescue`, built to `dist-demo/storm-rescue`)

Zero console errors, zero 404s. Slowest High-tier game of all four (`p50 36.8 ms`, `gpu 27.43 ms`).

| Tier | p50 ms | p95 ms | GPU ms | Draws | Tris | Tex MB (Count) | `wTex`/f (KB/f) | Top CPU Systems (ms/f) |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| Phone (`608×1316`) | 15.0 | 21.3 | 6.04 | 69 | 173,367 | 61.9 (54) | 3.53 (137.2) | `_getTextureMemorySize` (0.47), `update` (0.41), `createBuffer` (0.18) |
| High (`1920×1080`) | 36.8 | 43.1 | 27.43 | 128 | 578,144 | 239.8 (86) | 3.72 (164.5) | `update` (0.63), `submit` (0.38), `_getTextureMemorySize` (0.33), `createBuffer` (0.27) |

**Top GPU Passes (High `1920×1080`):**
- `1920×1080 rgba16float [1c+D] clear/store`: **12.921 ms** (2.13×, 78.6d, 358,995t) — **47.1%**
- `720×405 rgba16float [2c] load/store`: **4.265 ms** (1.01×, 1d) — **15.6%** (volumetric storm clouds)
- `1920×1080 rgba16float [1c] load/store`: **2.201 ms** (1.01×, 1d) — **8.0%**
- `960×540 rgba8unorm [1c] load/store`: **1.944 ms** (2.35×, 2.4d) — **7.1%**
- `960×540 r8unorm [1c] clear/store`: **1.222 ms** (1.01×, 1d) — **4.5%**
- `960×540 rgba16float [1c] load/store`: **0.767 ms** (3.04×, 3d) — **2.8%**
- `1920×1080 rgba8unorm [1c+D] load/store`: **0.718 ms** (1.01×, 1d) — **2.6%**
- `canvas[1c] clear/store`: **0.556 ms** (1.01×, 1d) — **2.0%**

**Top Texture Buckets (High, `239.8 MB`):** `4× 1920×1080 rgba16float [output]` (`63.3 MB`), `4× 1920×1080 depth24plus [Pass / Depth]` (`31.6 MB`), `1× 2048×2048 depth24plus [Shadow / Depth]` (`16.0 MB`), `1× 1920×1080 rgba16float [bloom: source]` (`15.8 MB`), `1× 1440×810 rgba16float [clouds: history B]` (`8.9 MB`).

**Top 3 Most Expensive Things — Storm Rescue 1.5.0:**

1. **Main `1920×1080 rgba16float` ocean + helicopter scene pass (12.92 ms GPU, 47.1%, 2.13×/frame)**
   - *How to halve:* Render the scene at `0.75×` internal resolution (or lower storm sea tessellation / wave octave count on far ocean tiles) and avoid redundant full-res opaque+reflection passes.
   - *What the picture loses:* Softer distant whitecaps/spray edges and simpler distant wave chop; slightly softer fuselage rivets.
2. **Volumetric storm clouds (`720×405 rgba16float [2c]`, 4.265 ms GPU, 15.6%)**
   - *How to halve:* Drop cloud march resolution from `720×405` to `480×270` (`~2.25×` fewer pixels) or run 2–4× temporal reprojection (update half/quarter of cloud pixels per frame into `clouds: history`).
   - *What the picture loses:* Slightly softer cloud silhouettes during rapid camera rolls and 1–2 frames of subtle trailing when lightning flashes change cloud lighting abruptly.
3. **Full/half-res post-processing + AO (`1920×1080 rgba16float` 2.20 ms + `960×540 rgba8unorm` 1.94 ms + `960×540 r8unorm` 1.22 ms = 5.37 ms GPU, 19.6%) and 4× `1080p` `rgba16float` buffers (63.3 MB)**
   - *How to halve:* Combine tone/fog/bloom composite into one fullscreen pass, drop AO to quarter-res (`480×270`) or disable AO on distant open sea, and reuse ping-pong targets (2 instead of 4 `output` buffers).
   - *What the picture loses:* Slightly weaker ambient darkening under helicopter skids/cockpit deck and slightly softer bloom halo falloff.

---

## 3. TETHER (`examples/tethered`, `?watch=1`)

Zero console errors, zero 404s.

| Tier | p50 ms | p95 ms | GPU ms | Draws | Tris | Tex MB (Count) | `wTex`/f (KB/f) | Top CPU Systems (ms/f) |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| Phone (`448×970`) | 15.4 | 17.2 | 5.10 | 109 | 247,974 | 174.4 (108) | 11.46 (58.7) | `_getTextureMemorySize` (**3.04**), `updateMatrixWorld` (0.33), `submit` (0.22) |
| High (`1920×1080`) | 28.3 | 34.6 | 23.34 | 468 | 1,139,286 | 290.3 (126) | 18.39 (65.2) | `_getTextureMemorySize` (**4.93**), `getImageData` (**0.71**), `updateMatrixWorld` (0.56), `_renderObjectDirect` (0.53) |

**Top GPU Passes (High `1920×1080`):**
- `1920×1080 rgba16float [1c+D] clear/store`: **15.657 ms** (2.06×, 355.8d, 891,046t) — **67.1%**
- `960×540 r8unorm [1c] clear/store`: **2.016 ms** (1.03×, 1d) — **8.6%** (AO)
- `960×540 rgba8unorm [1c] load/store`: **1.254 ms** (3.09×, 3.1d) — **5.4%**
- `1920×1080 rgba8unorm [1c] load/store`: **0.783 ms** (1.03×, 1d) — **3.4%**
- `1920×1080 rgba16float [1c] load/store`: **0.773 ms** (1.03×, 1d) — **3.3%**
- `1920×1080 rgba8unorm [1c+D] load/store`: **0.696 ms** (1.03×, 1d) — **3.0%**
- `canvas[1c] clear/store`: **0.573 ms** (1.02×, 1d) — **2.5%**
- `2048×2048 depth24plus [0c+D] depthOnly`: **0.552 ms** (1.02×, 91.9d, 248,220t) — **2.4%**

**Top Texture Buckets (Phone `174.4 MB` / High `290.3 MB`):** `14× 1024×1024 rgba8unorm m11` (**`74.6 MB`**, same on Phone and High!), `7× 1024×1024 rgba8unorm-srgb m11` (**`37.3 MB`**, same on Phone and High!), `2× 1920×1080 rgba16float [output]` (`31.6 MB`, High), `10–12× 512×512 [wear]` (`13.3–16.0 MB`), `19× 256×256 [wear]` (`6.3 MB`, Phone).

**Top 3 Most Expensive Things — TETHER:**

1. **Main `1920×1080 rgba16float` arena pass (15.66 ms GPU, 67.1%, 356 draws, 891k tris)**
   - *How to halve:* Merge/instance remaining arena props, armor pieces, and bot sub-meshes to drop from `356` draws toward `~150`, and render at `0.75–0.8×` scale with upsampling or simpler far-bot shaders.
   - *What the picture loses:* Mild softening of distant catwalk/railing edges and slightly less crisp armor micro-relief at long range.
2. **CPU texture-upload storm (`_getTextureMemorySize` 3.04 ms/f Phone, 4.93 ms/f High; `getImageData` 0.71 ms/f High; `writeTexture` 11.46–18.39×/f)**
   - *How to halve:* Stop marking ~11–18 dynamic/wear/HUD textures `needsUpdate = true` and calling `getImageData()` every frame; upload only dirty regions/textures and reuse a cached atlas (eliminates nearly all 3–5 ms CPU!).
   - *What the picture loses:* **Nothing** visually if dirty-tracked properly (dynamic decals/markers update on the frame they actually change, rather than re-uploading unchanged canvases).
3. **Uncompressed 1K texture sets shipped to Phone (`174.4 MB` total: `111.9 MB` of `1024×1024` + `19.6 MB` `[wear]` decals) and High AO (`960×540 r8unorm`, 2.02 ms GPU)**
   - *How to halve:* Cap Phone surface/wear maps to `512×512` (4× memory reduction, dropping Phone from `174 MB` to `~60 MB`) and BC7/ETC2/KTX2-compress the shared `1024×1024` maps; run High AO at quarter-res (`480×270`).
   - *What the picture loses:* Slightly softer close-up scuff/metal grain on Phone and slightly broader ambient occlusion corners on High.

---

## 4. Night Drive (`examples/night-drive`, `?auto=1`)

Settled after `#loading` removed + `5 s` settle. Note: `1–2` `404 (Not Found)` console messages appeared (`badUrls` list was empty, likely a resource URL aborted/retried outside `response >= 400` or pre-settle favicon/module path).

| Tier | p50 ms | p95 ms | GPU ms | Draws | Tris | Tex MB (Count) | `wTex`/f | Top CPU Systems (ms/f) |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| Phone (`585×1266`) | 15.3 | 16.4 | 2.94 | 159 | 234,370 | 60.0 (42) | 0 | `copyExternalImageToTexture` (**4.58**), `writeBuffer` (0.88), `_renderObjectDirect` (0.67) |
| High (`1536×864`, 4× MSAA) | 22.7 | 27.3 | 15.86 | 442 | 923,400 | 151.8 (54) | 0 | `copyExternalImageToTexture` (**35.12**), `writeBuffer` (**5.75**), `_renderObjectDirect` (1.43) |

**Top GPU Passes (High `1536×864`):**
- `1536×864 rgba16float x4 [1c+D] clear/store`: **14.873 ms** (2.02×, 363.6d, 797,945t) — **93.8%!**
- `canvas[1c] load/store`: **0.585 ms** (2.02×, 2d) — **3.7%**
- `mipmap 1024×360 rgba8unorm-srgb`: **0.182 ms** (**20.16×/frame!**) — **1.1%** (also `10.89×/frame` on Phone!)
- `192×128 rgba8unorm [1c+D]`: **0.144 ms** (0.38×, 37.7d) — **0.9%**
- `256×128 rgba8unorm [1c+D]`: **0.077 ms** (0.19×, 18.8d) — **0.5%**

**Top Texture Buckets (High `151.8 MB`):** `1× 1536×864 rgba16float x4 [-msaa]` (`40.5 MB`), `1× 2048×2048 rgba8unorm-srgb m12` (`21.3 MB`), `9× 1344×336 rgba8unorm-srgb m11` (`20.7 MB`), `1× 1536×864 depth24plus x4` (`20.3 MB`), `1× 1536×864 rgba16float` (`10.1 MB`).

**Top 3 Most Expensive Things — Night Drive:**

1. **`4× MSAA` `1536×864 rgba16float` scene pass (14.87 ms GPU, 93.8% of GPU time, plus 60.8 MB of MSAA color+depth targets)**
   - *How to halve:* Switch from `4× MSAA` to `1×` (no MSAA) or `2× MSAA` + lightweight FXAA/TAA, or keep `1` pass per frame instead of `2.02×`.
   - *What the picture loses:* Mild shimmering/stair-stepping along thin power lines, lane dashes, and distant headlight glints without AA.
2. **Per-frame CPU image uploads (`copyExternalImageToTexture` 4.58 ms/f Phone, 35.12 ms/f High; `writeBuffer` 5.75 ms/f High) and redundant `mipmap 1024×360` regeneration (10.9×/f Phone, 20.2×/f High)**
   - *How to halve:* Cache generated billboard/road-sign/tree canvas textures instead of re-uploading them via `copyExternalImageToTexture` and regenerating mipmaps (`10–20×/frame`) during driving.
   - *What the picture loses:* **Nothing** (static sign/facade/foliage textures should upload once when streamed in, never 10–20× per frame).
3. **High draw count (`364` main + `56` mirror/preview = `442` draws/frame on High; `159` on Phone) and `2048×2048` + `9× 1344×336` uncompressed sRGB textures (`42.0 MB`)**
   - *How to halve:* Batch/instance repeating roadside lamps, poles, signs, and barrier segments, and cap/compress the `1344×336` strip atlas (`9` textures → `1` shared compressed atlas).
   - *What the picture loses:* Slightly softer roadside billboard lettering at close inspection (zero loss from batching).

---

## Cross-Game Summary

| Game | Phone p50 / GPU | High p50 / GPU | High Draws / Tris | High Tex MB | #1 Bottleneck |
|---|---:|---:|---:|---:|---|
| **Storm Rescue 1.5.0** | 15.0 / 6.04 ms | **36.8 / 27.43 ms** | 128 / 578k | 239.8 MB | Main 1080p scene (12.9 ms) + clouds (4.3 ms) |
| **Curbside (The City Wet)** | 15.4 / 6.07 ms | 33.8 / 25.85 ms | 372 / 1.49M | **503.7 MB** | Main 1080p passes (15.7 ms) + AO/post (3.9 ms) |
| **TETHER** | 15.4 / 5.10 ms | 28.3 / 23.34 ms | 468 / 1.14M | 290.3 MB | Main 1080p (15.7 ms) + CPU `wTex`/`_getTextureMemorySize` (4.9 ms) |
| **Night Drive** | 15.3 / 2.94 ms | 22.7 / 15.86 ms | 442 / 923k | 151.8 MB | 4× MSAA 1536×864 (14.9 ms, 93.8%) + CPU tex uploads (35.1 ms) |

*(Every Phone run sat right near VSync `~15.0–15.4 ms` with `2.9–6.1 ms` GPU work on P1000.)*
