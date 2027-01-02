# Job 379 — Old and Odd Browsers (`feat/odd-browsers`)

Branched from `origin/main` (`57587aea9`, release `9.0.0-rc.128`). Tested on **NVIDIA Quadro P1000** (Pascal, Vulkan WebGPU + WebGL 2 fallback, `1280×720`) by wrapping `navigator.gpu.requestAdapter` and `WebGL2RenderingContext.prototype.getExtension` before page start.

## Profiles Forced

1. **`no_timestamp_query`:** removed `'timestamp-query'` from `adapter.features` and rejected if requested.
2. **`no_float32_filterable`:** removed `'float32-filterable'` from `adapter.features` and rejected if requested.
3. **`no_rg11b10_renderable`:** removed `'rg11b10ufloat-renderable'` from `adapter.features` and rejected if requested.
4. **`min_webgpu_limits`:** clamped `adapter.limits` to the W3C WebGPU baseline minimums (`maxTextureDimension2D: 8192`, `maxStorageBuffersPerShaderStage: 8`, `maxSampledTexturesPerShaderStage: 16`, `maxUniformBuffersPerShaderStage: 12`, `maxBindGroups: 4`, `maxBufferSize: 256 MiB`, `maxStorageBufferBindingSize: 128 MiB`, `maxUniformBufferBindingSize: 64 KiB`, `maxComputeWorkgroupStorageSize: 16384`, `maxComputeInvocationsPerWorkgroup: 256`, `maxColorAttachments: 8`, `maxColorAttachmentBytesPerSample: 32`, etc.) and rejected any `requiredLimits` above baseline.
5. **`webgl2_no_float_rt`:** hid `navigator.gpu` to force WebGL 2 and returned `null` from `getExtension()` for `EXT_color_buffer_float`, `EXT_color_buffer_half_float`, `EXT_float_blend`, `OES_texture_float_linear`, and `OES_texture_half_float_linear`.

## Results Matrix (12 Targets × 5 Profiles = 60 Checks)

| Target | `no_timestamp_query` | `no_float32_filterable` | `no_rg11b10_renderable` | `min_webgpu_limits` | `webgl2_no_float_rt` (Before → After) |
|---|---|---|---|---|---|
| **Curbside** | OK (`0` err) | OK (`0` err) | OK (`0` err) | OK (`0` err) | Black screen behind HUD → **Plain card:** *"THE CITY DIDN'T LOAD — This browser’s WebGL 2 graphics cannot draw to floating-point textures, so this page cannot render here."* |
| **Storm Rescue 1.5.0\*** | OK (`0` err) | OK (`0` err) | OK (`0` err) | OK (`0` err) | Black screen behind HUD → *picks up `createGpuRenderer` guard on next `build:storm-rescue`* |
| **TETHER** | OK (`0` err) | OK (`0` err) | OK (`0` err) | OK (`0` err) | Menu stayed stuck (*Connecting…*) → **Plain state:** *"Renderer unavailable"* + **RETRY** |
| **Night Drive** | OK (`1–2` pre-existing 404) | OK (`1` pre-existing 404) | OK (`1` pre-existing 404) | OK (`2` pre-existing 404) | Black screen behind 70 mph HUD → **Plain card:** *"Graphics not supported — This browser’s WebGL 2 graphics cannot draw to floating-point textures…"* |
| **`fire-volume`** | OK (`0` err)\*\* | OK (`0` err)\*\* | OK (`0` err)\*\* | OK (`0` err)\*\* | Black screen → `startLoading` error via `createGpuRenderer` |
| **`clustered-lighting`** | OK (`0` err)\*\* | OK (`0` err)\*\* | OK (`0` err)\*\* | OK (`0` err)\*\* | Black screen → `startLoading` error via `createGpuRenderer` |
| **`decals`** | OK (`0` err) | OK (`0` err) | OK (`0` err) | OK (`0` err) | Black screen → **Plain card:** *"Placed lit decals — This page could not start — This browser’s WebGL 2 graphics cannot draw to floating-point textures…"* |
| **`deep-surfaces`** | OK (`0` err) | OK (`0` err) | OK (`0` err) | OK (`0` err) | Blank dark slate screen → **Plain card:** *"Graphics not supported — This browser’s WebGL 2 graphics cannot draw to floating-point textures…"* |
| **`effects-system`** | OK (`0` err) | OK (`0` err) | OK (`0` err) | OK (`0` err) | Stuck at *"loading…"* (no `onFatal`) → **Fixed** (`onFatal: graphicsStopped` added) |
| **`explosions`** | OK (`0` err)\*\* | OK (`0` err)\*\* | OK (`0` err)\*\* | OK (`0` err)\*\* | Black screen → `startLoading` error via `createGpuRenderer` |
| **`foliage-wind`** | OK (`0` err)\*\* | OK (`0` err)\*\* | OK (`0` err)\*\* | OK (`0` err)\*\* | Loading screen / black → `startLoading` error via `createGpuRenderer` |
| **`fracture`** | OK (`0` err) | OK (`0` err) | OK (`0` err) | OK (`0` err) | Black screen → `startLoading` error via `createGpuRenderer` |

*\*`Storm Rescue 1.5.0` was tested from the prebuilt `dist-demo/storm-rescue` bundle of `57587aea9`; it uses `GamePipeline`/`createGpuRenderer` so rebuilding `build:storm-rescue` picks up the guard automatically.*
*\*\*Re-checked explicitly past `#lab-loader` with luminance verified identical across all 4 WebGPU constraint profiles (`fire-volume` `32/37`, `clustered-lighting` `39/34`, `explosions` `87/48`, `foliage-wind` `72/72`).*

Zero `pipeline creation failed` messages appeared across all 60 runs.

## Root Cause & Mend

- **All 48 WebGPU constraint runs passed cleanly** — Fresnel negotiates limits cleanly from the adapter (`limitsFromAdapter`) and does not hard-require `timestamp-query`, `float32-filterable`, or `rg11b10ufloat-renderable`.
- **`webgl2_no_float_rt` failed silently across every target:** `src/webgpu/post/` creates 15+ `HalfFloatType` render targets (bloom, SSR, volumetric, velocity, Hi-Z, optics, history, probe), and Three.js r188 `PMREMGenerator` also relies on half-float targets. Without `EXT_color_buffer_float` or `EXT_color_buffer_half_float`, WebGL 2 silently draws black behind the HUD with `0` console errors.
- **Mends:**
  1. `src/webgpu/core/renderer.ts`: exported `NO_FLOAT_RT_MESSAGE` and `hasWebGL2FloatRenderTarget(renderer)` (returns `true` on WebGPU or Node mocks lacking `gl.getExtension`; checks `EXT_color_buffer_float || EXT_color_buffer_half_float` on live WebGL 2). Called in `createGpuRenderer()` right after `init()` to report via `onFatal` and throw cleanly.
  2. `examples/night-drive/main.ts` and `examples/features/deep-surfaces/main.ts` (which bypass `createGpuRenderer`): added the same check after `await renderer.init()`, showing `showRendererLost()` with *"Graphics not supported"* and `why: 'Missing EXT_color_buffer_float / EXT_color_buffer_half_float'`.
  3. `examples/features/effects-system/main.ts`: passed `onFatal: graphicsStopped` to `createGpuRenderer()` so startup failures show the plain card instead of hanging on `"loading…"`.

## Verification

- **Unit tests (`tests/j379OddBrowsers.test.ts`):** **4/4 passed** (WebGPU allowed, either float/half-float extension allowed, neither rejected, Node mock safe).
- **Live P1000 re-check (`webgl2_no_float_rt`):** visually verified plain error screens on `curbside`, `tether`, `decals`, `night-drive`, `deep-surfaces`, and `effects-system`.
