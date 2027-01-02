# Job 438 — Three Big Passes per Frame in Curbside on High (`feat/fewer-passes`)

Measured on **NVIDIA Quadro P1000** (Pascal, Vulkan WebGPU, `1920×1080`, `tier=high`, `map=city`, `view=chase`, Day `hour=13 rain=0` & Wet Night `hour=22 rain=0.85`). Branch off `origin/feat/train-129-mends` (`c75bb736c`). Zero console errors, `pipeline creation failed = false` on all runs.

## 1. All Three `1920×1080 rgba16float [1c+D]` Passes Named

| Pass | Dims & Format | Day (ms / draws / tris) | Wet Night (ms / draws / tris) | What it draws & why it is separate |
|---|---|---:|---:|---|
| **`normals pre-pass`** (`prePass`, `post.ts:909`) | `1920×1080 rgba16float` + `depth24plus` | **`2.602 ms`** / 115 / 327,340 | **`2.509 ms`** / 103 / 293,581 | Opaque geometry only (excludes `NO_DEPTH` & `TRANSMISSIVE`: sky, stars, water, impostors, dust, flares), `unlit()` + `installPrePassSlim()`, writing `vec4(normalView, 1)` + depth. Separate so sky/stars/water/dust never corrupt GTAO (or SSR on Ultra wet night) and occlusion culling tests opaque depth. |
| **`scene pass`** (`scenePass`, `post.ts:873`) | `1920×1080 rgba16float` + `depth24plus` | **`10.827 ms`** / 133 / 337,286 | **`11.949 ms`** / 126 / 318,623 | Full lit HDR scene including sky/stars, opaque, transmissive, and transparent meshes. |
| **`late layer`** (`LateLayerPassNode`, `lateLayer.ts:75`) | `1920×1080 rgba16float` + `depth24plus` | **`0.349 ms`** / 1 / 2 | **`0.460 ms`** / 2 / 34 | Post-TAA/motion-blur HDR effects (`vfx: particles` — player exhaust puff in Day — plus `fe-lens-flares` in Wet Night), soft-depth occluded manually against `prePass` depth before bloom/tone-map. |

- **`normals pre-pass` + `scene pass`:** `13.429 ms` Day (`59.6%` of `22.551 ms`) / `14.458 ms` Wet Night (`59.0%` of `24.497 ms`).
- **All three `rgba16float [1c+D]` passes combined:** `13.778 ms` Day (`61.1%`) / `14.918 ms` Wet Night (`60.9%`), matching Job 377's `61%` share.
- **Note on merging `prePass` + `scenePass`:** Cannot merge cleanly without either writing `normalView` as a second MRT attachment on every material (including `NO_DEPTH` / `TRANSMISSIVE` sky, water, dust, and flares, which would break GTAO or split pipelines) or sacrificing `prePass`'s unlit opaque-only shadow-holding & occlusion-culling advantages.
- **Note on `prePass` resolution:** Lowering `prePass` below full-res degrades silhouette depth edges read by soft particles, `deferred-headlights-half`, and bilateral AO edge weights.

## 2. What Was Saved (Zero Visible Difference, `0` New Pipelines on Phone)

1. **Idle `late layer: scene colour` copy shrunk to `1×1` (`src/vfx/fxParticles.ts`, `src/vfx/effects.ts`, `src/webgpu/post/lateLayer.ts`, `src/webgpu/post/post.ts`):**
   - On High/Ultra (`haze: true`), `post.ts` unconditionally copied the entire `1920×1080 rgba16float` buffer (`16.6 MB` read + `16.6 MB` write) every frame even when **zero `FxKind.HAZE` particles** existed (and even when `motionBlur`, `smokeOn`, `underwater`, `horizonHaze`, and `godrays` were all idle/0).
   - Added `LateLayer.sceneColorNeeded` (default `true` for third-party layers), `FxParticleBatch.hazeCount`, and `EffectsSystem.sceneColorNeeded`.
   - When `directColorAt` is exact (`sceneColor × aoTex` + `finite`) and no effect needs the copy, `lateSrc` shrinks to a **`1×1` viewport** (same pattern as `mbSrc`, **zero pipeline rebuilds**). When a car explodes (`curbsideDemo.blastNearestCars(2)`), `lateSrc` wakes immediately to **`0.820 ms`** with **`newPipes = 0`**, `errs = 0`, `pf = false`.
2. **Dropped unused `depth24plus` attachment on `late layer` for High/Ultra (`LateLayer.needsDepthBuffer`):**
   - Every built-in late-layer effect (`fxParticles`, `sfxFlipbook`, `sfxVolumetric`, `lensFlares`, `SceneVolumeRenderer`) sets `depthTest: false, depthWrite: false` and reads `sceneDepth` manually.
   - **Important Phone catch:** initially defaulting `depthBuffer: false` globally raised Phone pipeline count from **`157 → 160` (`+3`)** (`vfx: particles`, `vfx: sfxlab explosion`, `fe-lens-flares` missed pre-baked depth-attached shader-book state). Defaulting `LateLayer.needsDepthBuffer` to `true` and setting `EffectsSystem.needsDepthBuffer = !st.haze` keeps **Phone at exact `157` pipelines** and **High/Ultra at exact `208` pipelines** while freeing **`8.3 MB` VRAM** and skipping the full-res depth clear/store on High/Ultra.

### Mended after review

- **Bloom's first level read small glints too bright without the copy.** Its 13 taps fall between pixels: the scene was blended first and clamped after, so a pixel of 600 beside three of 1 counted as 60, not 15.75, and the glow jumped whenever the copy came or went. The first level now works out each clamped pixel first and blends after (`readsOfCopy` in `bloom.ts`, 36 pixels for the 13 taps); the composite still reads straight, in the middle of its pixels. `node scripts/bloom-taps-smoke.mjs` draws High's chain with and without the copy (SwiftShader, WebGPU and WebGL 2): one pixel of 600 gave bloom level 0 a peak of `4.36` with the copy and `15.95` without before, `4.36` both ways now.
- **This costs more texture reads in `bloom: level 0` than the table below shows** (36 pixels of colour and AO instead of 13 taps of each). It has **not been timed on the P1000 yet**: if the whole frame gains nothing any more, give bloom the copy back.
- **Extras of a game's own** (`EffectsSystem.addExtra`) get a fresh `sceneColor` while they are active, unless they say `sceneColorNeeded: false`, as the built-in ones do. Ones whose materials use `depthTest` or `depthWrite` need `new EffectsSystem({ depthBuffer: true })` on High and Ultra.

### Measured Quadro P1000 Results (Before → After)

| Metric | Day Before | Day After | Δ | Wet Night Before | Wet Night After | Δ |
|---|---:|---:|---:|---:|---:|---:|
| **`late layer: scene colour`** | `0.820 ms` | **`0.014 ms`** | **`-0.806 ms`** | `0.818 ms` | **`0.014 ms`** | **`-0.804 ms`** |
| **`late layer`** (`1920×1080`) | `0.349 ms` (`d=1`) | **`0.235 ms`** (`d=0`) | **`-0.114 ms`** | `0.460 ms` (`d=1`) | **`0.343 ms`** (`d=0`) | **`-0.117 ms`** |
| `bloom: level 0` (13-tap Karis) | `0.876 ms` | `1.322 ms` | `+0.446 ms` | `0.847 ms` | `1.323 ms` | `+0.476 ms` |
| `SMAA: source` | `0.881 ms` | `0.993 ms` | `+0.112 ms` | `0.877 ms` | `0.989 ms` | `+0.112 ms` |
| **Total GPU frame** (`probe_passes`) | `22.551 ms` | **`22.186 ms`** | **`-0.365 ms`** | `24.497 ms` | **`24.205 ms`** | **`-0.292 ms`** |
| **Total GPU frame** (`compare_j438` settled) | `22.489 ms` | **`22.152 ms`** | **`-0.337 ms`** | `24.640 ms` | **`24.438 ms`** | **`-0.202 ms`** |
| **Pipelines (`High` / `Phone`)** | `208` / `157` | **`208` / `157`** | **`0` / `0`** | `208` / `157` | **`208` / `157`** | **`0` / `0`** |

- **Image parity (`before` vs `after`):** mean abs RGB diff **`0.53/255`** Day, **`0.21/255`** Wet Night, **`0.39/255`** Phone (live traffic/pedestrian motion during the 3.5 s settle window; zero visible difference).
- **Blast haze wake-up test (`after_day_blast`):** `newPipes = 0`, `late layer: scene colour = 0.820 ms`, `tot = 22.871 ms`, `errs = 0`, `pf = false`.

## 3. Quarter-Res AO (`480×270`) + 4-Tap Bilateral Upsample (Comparison Only — NOT Enabled)

Proof sheet (including 1:1 zoomed contact-AO crops): [fewer_passes_and_qao.jpg](../proof/j438/fewer_passes_and_qao.jpg).

Tested `aoNode.resolutionScale = 0.25` + `BilateralAoNode` at `480×270` + inline 4-tap joint depth+normal bilateral upsample reading full-res `depthOf()` and `normal!` (zero extra render pass), then reverted to `0.5` as requested ("as a comparison, not as a decision").

| AO Component (Quadro P1000) | Half-res (`960×540`) | Quarter-res (`480×270`) + bilateral upsample | Δ |
|---|---:|---:|---:|
| `GTAO / AO` | `1.911 ms` / `1.913 ms` | **`0.607 ms`** / **`0.611 ms`** | **`-1.304 ms` / `-1.302 ms`** |
| `AO denoise H` | `0.404 ms` / `0.407 ms` | `0.534 ms` / `0.545 ms` | `+0.130 ms` / `+0.138 ms` |
| `AO denoise V` | `0.471 ms` / `0.470 ms` | `0.573 ms` / `0.570 ms` | `+0.102 ms` / `+0.100 ms` |
| Inline 4-tap upsample (measured in `lateSC`) | `0.000 ms` | `0.426 ms` / `0.433 ms` | `+0.426 ms` / `+0.433 ms` |
| **Pure AO total (Day / Wet)** | `2.786 ms` / `2.790 ms` | **`2.140 ms` / `2.159 ms`** | **`-0.646 ms` / `-0.631 ms`** |
| Total GPU frame (`compare_j438` Day / Wet) | `22.489 ms` / `24.640 ms` | **`21.628 ms` / `23.904 ms`** | **`-0.861 ms` / `-0.736 ms`** |

- **Honest assessment:** `GTAO` itself dropped **-68% (`-1.30 ms`)**, but sampling full-res `depth+normal` at 4× stride inside `denoise H/V` and again inside the 4-tap bilateral upsample lost **`~0.65 ms`** to texture-cache misses on Pascal, cutting the net AO win to **`~0.64 ms`**. Quarter-res AO could likely win closer to **`-1.5 ms`** if `denoise H/V` read half/quarter-res depth+normal instead of full-res `1920×1080` textures.
- **Image diff vs half-res (`before` vs `qao`):** Day `mean = 1.45/255, p99 = 25.0`, Wet `mean = 0.70/255, p99 = 11.0`. Softening is subtle at full view; the 1:1 crop (curb, lamppost, mailbox, palm base, pedestrians, and storefront plinth) stays largely halo-free with slightly broader soft crevice occlusion.

## Verification

- `npx vitest run tests/postPasses6210.test.ts tests/postIdleEffects6173.test.ts tests/postPasses6172.test.ts tests/effectsSystem.test.ts tests/vfxEffects.test.ts tests/j438FewerPasses.test.ts` → passed.
- `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck` → **0 errors** across all 3 `tsc` projects.
