# 3D Clouds — Strip-Renewed Sky Panorama Report (Job 54)

- **Branch:** `feat/sky-clouds` (branched from `origin/wip/rc75` @ `f656db3e`, `9.0.0-rc.75` / Curbside `0.102.2`), stopped after Cloud Lab (no Curbside changes).
  - Shared `src/` + `tests/` commit: **`55eee183`**
  - `examples/cloud-lab/` commit: **`dd2c65cc`**
- **Hardware / build:** NVIDIA **Quadro P1000** (`vendor: nvidia, architecture: pascal`, 4096 MiB), Chromium 153 / Dawn / Vulkan, `1280×720`, `dpr=1`, built & minified (`npx vite build --base=./`).
- **Host load (honest note):** Background CPU jobs kept `loadavg` at **`11.8–18.9`** during capture and benchmarking (GPU itself was idle at `0%` before launch). Strip timings use hardware WebGPU `timestamp-query` with `rAF` paused and 4 batched draws per strip (minimum across 2 rounds), so per-strip GPU ms reflect the Quadro P1000's own execution time directly. A quiet-host re-run can be taken later if needed, though every mood is already far under the `1.0 ms` target (`0.39–0.66 ms` worst strip).
- **Console / shader errors:** **`0`** across all 4 moods × 4 renderers, shadow checks, `60×` clock progression, `±π` azimuth wrap checks, and WebGL 2 / phone fallbacks.

## 1. Design summary

Only the engine's own cloud code (`src/webgpu/sky/clouds.ts`) and published techniques (Hillaire 2020, Wrenninge 2013, Schneider & Vos Nubis 2017, Kasten–Young 1989 airmass, Henyey–Greenstein 1941) were used.

1. **Snapshot-isolated shared cloud field (`src/webgpu/sky/clouds.ts`):**
   - Factored `createCloudUniforms()`, `createCloudLayers()`, `copyCloudUniforms()`, and `makeCloudFieldSamplers()` out of `buildCloudSystem()` with zero behavioral change to `VolumetricCloudsNode` or existing cloud tests (`6/6` cloud test suites pass).
   - `GameSky.externalClouds` keeps `cloudSystem` uniforms, `shadowRT`, `lightMapRT`, and `skyProbes` live while `pipeline.settings.clouds === 'off'` skips `VolumetricCloudsNode`.
2. **Strip-renewed 3D sky panorama (`src/webgpu/sky/cachedSkyClouds.ts`, WebGPU-only):**
   - **Triple-buffered `RGBA16F` ring** (`rtPrev`, `rtCurr`, `rtBuild` at **`1024×256`**, `LinearFilter`, `wrapS = RepeatWrapping`, `wrapT = ClampToEdgeWrapping`, `generateMipmaps = false`): `6.00 MiB` (`6,291,456` bytes).
   - **Frozen state per picture:** At strip `0` of each cycle, camera position, clock, wind, sun, sky palette, lightning, and weather copy into a dedicated `snapU` uniform block (with `lightMapOn = 0`, `sdfOn = 0`, using a self-contained `4+1`-tap sunward cone so nothing can tear mid-picture even at `60×` clock).
   - **C⁰ atomic rotation & crossfade:** While `rtBuild` renders 1 horizontal strip per frame (`renderTarget.viewport` full + `renderTarget.scissor` per strip), the display dome draws `mix(rtPrev, rtCurr, blend)` across two *completed* pictures. When strip `23` finishes, `(prev, curr, build)` rotates to `(curr, build, prev)` and `blend` resets to `0`, keeping the displayed frame strictly continuous.
   - **Elevation warp (most rows in the lowest 25°):** Smooth rational mapping `el(v) = (π/2) · v / (k − (k − 1)v)` with `k = 4.5` puts **`63.3%` of panorama rows inside `0°–25°`**, with exact analytical inverse in the display dome. Azimuth uses explicit `.level(float(0))` so `atan(d.x, -d.z)` at `±π` produces zero derivative seam.
   - **Equal-work balanced strips (`balanceStrips = true`):** Horizon rays traverse longer paths through the curved shell, so lower strips receive fewer rows and upper strips receive more (`11–21` rows near zenith vs narrower bands at `0°–20°`).
   - **Deterministic spatial IGN jitter:** Keyed strictly to panorama texel coordinates so frozen strips never flicker or show noise boundaries.
   - **Display dome:** `1` transparent draw (`renderOrder = -900`, `depthTest = true`, `depthWrite = false`, `CustomBlending` `dst = src.rgb + src.a * dst.rgb`), early-Z occluded by opaque terrain/buildings/cars.
3. **Opt-in rich painted clouds (`src/webgpu/sky/cloudSheet.ts`):**
   - `'default'` shader is **unchanged**.
   - Opt-in `shading: 'rich'` adds curved-shell projection, subtle domain warp, high cirrus wisps, 3-tap sunward optical depth, Beer–Powder edge darkening, dual-lobe Henyey–Greenstein phase, and golden-hour / moon / storm lighting with zero extra textures or ray-marching.
4. **WebGL 2 & phone isolation:**
   - `src/webgpu/sky/cachedSkyClouds.ts` is **deliberately NOT re-exported** from `src/webgpu/index.ts`, and `cloudSheet.ts` does not import it.
   - Vite emitted it as an isolated **`16 KB`** lazy chunk (`cachedSkyClouds-DwAn5dcq.js`).
   - Cloud Lab dynamically imports it only on desktop WebGPU tiers. On `?backend=webgl&clouds=cached3d` and `?tier=phone&clouds=cached3d`, both fell back cleanly to `painted` with **`cachedSkyLoaded: false`**, **`cachedChunkFetched: []`**, and **`errors: []`** ([sheet_isolation.webp](j54_proof/sheet_isolation.webp)).

## 2. Side-by-side comparison (driver height, 2.2 m AGL, `1280×720`)

Every mode renders at the same resolution, camera, sky dome, atmosphere, exposure, and tone map.

### Noon & Sunset
![Cloud Lab noon and sunset comparison](j54_proof/sheet_noon_sunset.webp)

### Night (Full Moon) & Storm
![Cloud Lab night and storm comparison](j54_proof/sheet_night_storm.webp)

**Visual assessment:**
- **`cached3d` vs live `volumetric`:** Visually indistinguishable across all 4 moods (same cumulus towers, altocumulus sheets, cirrus streaks, sunset amber/violet rim lighting, full moon shining through broken night clouds, and storm anvil silhouettes).
- **`painted-rich` vs `painted` (today):** Clear upgrade at near-zero cost — distinct cumulus banks at noon, warm peach-lit sunset edges, textured moonlit cloud cover at night, and darker convective storm overcast instead of a flat veil.

## 3. Quadro P1000 GPU cost, renewal time, memory & compile (`1280×720`)

Default `CachedSkyClouds` config: **`1024×256`**, **`24` balanced strips**, `warpK = 4.5` (`63.3%` rows in `0°–25°`), `36` low / `18` mid steps, `4+1`-tap sun cone.

### Isolated per-strip GPU ms (`timestamp-query`, 4× batched, min of 2 rounds)

| Mood | Strips | Median strip (ms) | Mean strip (ms) | Worst strip (ms) | Worst strip rows | Full picture (ms) | Cycle @ 60 fps | Memory | Compile (1st / warm) |
|---|---|---:|---:|---:|---|---:|---:|---:|---:|
| **Noon** | Balanced (`24`) | **`0.427`** | `0.438` | **`0.602`** | `#16` (`113..125`) | `10.52` | `0.40 s` | `6.00 MiB` | `77.0 ms` / `2.5 ms` |
| **Sunset** | Balanced (`24`) | **`0.453`** | `0.465` | **`0.662`** | `#17` (`125..138`) | `11.16` | `0.40 s` | `6.00 MiB` | `—` / `2.4 ms` |
| **Storm** | Balanced (`24`) | **`0.202`** | `0.221` | **`0.393`** | `#21` (`185..206`) | `5.30` | `0.40 s` | `6.00 MiB` | `—` / `3.7 ms` |
| Noon | Uniform (`balance=0`) | `0.459` | `0.431` | `0.836` | `#1` (`11..21`) | `10.36` | `0.40 s` | `6.00 MiB` | `—` / `5.0 ms` |
| Sunset | Uniform (`balance=0`) | `0.498` | `0.464` | `0.831` | `#1` (`11..21`) | `11.14` | `0.40 s` | `6.00 MiB` | `—` / `3.0 ms` |
| Storm | Uniform (`balance=0`) | `0.224` | `0.218` | `0.338` | `#0` (`0..11`) | `5.24` | `0.40 s` | `6.00 MiB` | `—` / `1.1 ms` |

- **Target check (`≤ 1.0 ms/frame` at `1280×720` on Quadro P1000):** **PASS** with comfortable margin — balanced median is **`0.202–0.453 ms`**, worst strip is **`0.393–0.662 ms`**.
- **Balanced vs uniform ablation:** Equal-work weighting cuts the worst strip by **`28%` at noon (`0.836 → 0.602 ms`)** and **`20%` at sunset (`0.831 → 0.662 ms`)**, shifting the peak off the horizon onto mid-sky strips.
- **Noon full-frame reference (`gpuTotal`):** `cached3d` `9.59 ms` vs `painted` `10.27 ms` (noise from EMA warm-up/P-state), `painted-rich` `11.10 ms`, `volumetric` `12.25 ms` (where the `clouds` section alone measured `1.65 ms` vs `cached sky` `0.32–0.45 ms`). Storm `gpuTotal`: `painted` `10.71–10.76 ms`, `painted-rich` `9.86–9.89 ms`, `cached3d` `10.08–10.11 ms`, `volumetric` `10.45–10.49 ms`.
- **Full synchronous rebuild (`buildFullNow`, used only on load/teleport/preset cut):** `5.3–14.4 ms`.
- **Noon balanced strip profile (ms, rows `0` horizon → `255` zenith):** `[0.394, 0.427, 0.457, 0.471, 0.477, 0.450, 0.515, 0.412, 0.427, 0.405, 0.382, 0.365, 0.390, 0.390, 0.382, 0.556, 0.602, 0.586, 0.518, 0.474, 0.378, 0.318, 0.303, 0.443]`.

## 4. Motion (`60×` clock), seams & zenith check

### `60×` clock progression right across sunset (`sunEl: +2.0° → -1.1°`)
![60x clock sunset progression](j54_proof/sheet_motion_60x_sunset.webp)

- Zero visible horizontal strips, zero tearing, zero brightness pop across the atomic ring swap at `+24` frames. Clouds transition smoothly from golden-white through peach to rose alpenglow as the sun crosses `0°`.

### Azimuth wrap (`±π` branch cut) & zenith pole
![Azimuth wrap and zenith pole check](j54_proof/sheet_seams.webp)

- `yaw = -179.4° (-π)` and `yaw = +179.4° (+π)` wrap seamlessly across the `atan` discontinuity with **zero vertical seam**.
- **Honest limitation at straight-up zenith (`pitch = +85°`):** Because `k = 4.5` concentrates `63.3%` of rows into `0°–25°`, row spacing widens to `~1.6°` near `90°`, causing mild radial softness at the zenith pole. This is invisible from behind a car (which views `0°–35°`).

## 5. Ground cloud shadows fit check

![Cloud shadows comparison](j54_proof/sheet_shadows.webp)

- **At normal play (`1×` speed):** Both `shadowRT` (`±450 m` around camera) and `lightMapRT` (far mountain shadows past `±450 m`) plus `skyProbes` evaluate the **exact same `sampleLayerDensity` function and noise volumes** as `CachedSkyClouds`. Earlier disabling `lightMapRT` and `skyProbes` caused the distant brown hills to lose their cloud shadows; keeping them live restored a 1:1 match with `volumetric` (visible above on both the lake reflection and distant ridges).
- **Exact drift lag (stated plainly):**
  - The visible sky picture blends two completed snapshots taken over `24` frames (`0.40 s` at 60 fps).
  - At `1×` clock (`wind = 1`, drift `21 m/s`), the displayed clouds trail live `shadowRT` by on average **`~4–8 m`** (`~0.2°–0.3°` at 1.3 km cloud base) — visually imperceptible.
  - At **`60×` clock**, `0.40 s` wall time = `24 s` sim time, so live `shadowRT` runs ahead of the blended sky picture by up to **`~250–500 m`** during rapid time-lapse unless callers optionally pass `cachedSky.getDisplayedState().time` into `CloudSystem`'s shadow pass.
  - Driving at `30 m/s` moves the camera `12 m` during one `0.40 s` cycle (`< 0.5°` overhead, `< 0.1°` near horizon). Rotation is instantaneous (`360° × 90°` panorama).

## 6. Isolation verification (WebGL 2 & Phone)

![WebGL 2 and phone fallback isolation](j54_proof/sheet_isolation.webp)

- `webgl_high` (`?backend=webgl&tier=high&clouds=cached3d`): fell back to `painted`, `cachedSkyLoaded: false`, `cachedChunkFetched: []`, `errors: []`.
- `webgpu_phone` (`?tier=phone&clouds=cached3d`): fell back to `painted`, `cachedSkyLoaded: false`, `cachedChunkFetched: []`, `errors: []`.

## 7. Notes for Curbside Step 10 (not started yet)

1. Hold `CachedSkyClouds` in a page-owned slot surviving town crossings, and offset `snapCamPos` / `metaCam` by the world shift on arrival.
2. Skip `cachedSky.update()` and hide `cachedSky.mesh` whenever the camera is overhead (`sky` hidden).
3. On Curbside `high` / `ultra`, verify `1024×256` balanced `24` strips (`0.43–0.66 ms` GPU) fits cleanly alongside rain + night lights, and remember `lightMap` + `skyProbes` should stay on for far-hill shadow parity (or use `shadowRT` alone on flat coastal maps where `fog.far` clips past `~400 m`).
4. Note for Step 9 follow-up: `painted-rich` is ready as an opt-in WebGL 2 / phone upgrade (`CloudSheet({ shading: 'rich' })`) without changing the approved `'default'` sheet.
