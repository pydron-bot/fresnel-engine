# Job 66 — Steps 2–5 Report: `FireVolume` in Fresnel Engine & Curbside (`ultra` WebGPU)

Follows Step 1 (`docs/benchmarks/j66_trial_fire_pro.md`), which established that stock Fire Pro exceeds `~3 ms` at `1920×1080` on Quadro P1000 (`12.95–41.70 ms`) and therefore belongs on **`ultra` WebGPU only**.

## Real Bugs Found & Fixed During Integration
1. **Non-`shader-f16` GPUs (Pascal Quadro P1000, Chrome 153 Vulkan WebGPU):** Upstream requires `shader-f16` (`hasF16: false` on P1000). `ScalarDonorRange` now uses `vec3f`/`f32` (it already packs with core WGSL `pack2x16float`/`unpack2x16float`), and `PressureSolver`/`FluidSimulation` automatically select `f32` pressure/divergence buffers when `!shader-f16` (keeping `f16` when supported).
2. **`velocityCellAverage` `0.06 / 0.12 / 0.24` NaN bug (upstream `threejs-fire-pro` `fluid-sampling.wgsl:275`):** `u32(ratio) / 2u` where `ratio = u.velocityGrid.x / u.fieldGrid.x` truncated approximate division `1.9999999` to `u32(1) / 2u = 0`, dividing `0.0 / 0.0` (`0x7fffffff` across 100% of divergence and pressure buffers on Step 1) for `voxelSize` `0.06`, `0.12`, and `0.24` with `velocityDivisor: 2`. Guarded with `max(u32(ratio + 0.5) / 2u, 1u)` (`0x7fffffff → 0x0`). Covered by regression test in `tests/fireVolume.test.ts`.
3. **Full-screen half-res slice waste:** `VolumeSlices.march` now projects the 8 corners of the active brick AABB onto half-res pixel coordinates (`+4 px` pad) and dispatches only the covered rect, clamping slice UV lookups inside that valid rect. Active burning-car slice fraction dropped from `100%` to **`32–39%`** (`~61–68%` culled) in Curbside chase view and **`13.6%`** during bursts.
4. **Town-switch disposal:** `examples/curbside-city/game.ts` now calls `curbsideFx.dispose()` in `disposeDetail()` (in addition to `device.lost` cleanup inside `FireVolume`).

## Curbside Bundle Sizes (Before vs After)

| Asset | Before (`6f48ae2e`) | After (`feat/fire-volume`) | Delta |
| --- | ---: | ---: | ---: |
| `index-*.js` (eager) | `4,755.57 kB` (`1,659.53 kB` gz) | `4,757.22 kB` (`1,660.12 kB` gz) | **`+1.65 kB` (`+0.59 kB` gz)** |
| `fireVolume-*.js` (lazy, `ultra` WebGPU only) | — | `325.14 kB` (`90.14 kB` gz) | async chunk (`0 B` otherwise) |
| `game-*.js`, `resort`, `park`, `sterling`, `lowKeyBuilder`, `practice`, `CHANGELOG` | unchanged | unchanged | `0 B` |

Verified over HTTP network request logs on Quadro P1000:
- **`phone` WebGPU (`390×844`):** `fvDownloaded: false`, `errs: 0`, **`84` draws** (`≤ 165`), **`134,123` tris** (`≤ 310,000`), **`0` compiled in play**.
- **`high` WebGPU (`1280×720`):** `fvDownloaded: false`, `errs: 0`, `volStats: null`.
- **`ultra` WebGPU `?volfire=0` (`1280×720`):** `fvDownloaded: false`, `errs: 0`, `volStats: null`.
- **`ultra` WebGPU default (`1280×720`):** `fvDownloaded: true`, `errs: 0`.

## Side-by-Side Results (`ultra` WebGPU, `1280×720`, Quadro P1000, `loadavg 9.97`)

| Scenario | `FireFx` (`?volfire=0`) | `FireVolume` (`ultra`) | Active Voxels | Slice Rect % | Errors |
| --- | --- | --- | ---: | ---: | ---: |
| Day burning car (`?hour=13`) | `48 fps`, `347` draws | **`36 fps`**, `347` draws (`21.0 MiB`) | `51,712` | `33.1%` | `0` |
| Night burning car (`?hour=22.5`) | `43 fps`, `371` draws | **`34 fps`**, `371` draws (`21.0 MiB`) | `52,736` | `38.5%` | `0` |
| Rain burning car (`?hour=15&rain=1`) | `43 fps`, `342` draws | **`29 fps`**, `337` draws (`21.0 MiB`) | `56,832` | `32.3%` | `0` |
| Car explosion (`?hour=13`) | `46 fps` | **`35 fps`** (`23.7 MiB`) | `16,384` | `13.7%` | `0` |

Note: `0` extra draw calls because `FireVolume` mounts inside Curbside's existing `LateLayer` (`EffectsSystem`).

![Curbside FireFx vs FireVolume side-by-side](j66_proof/j66_curbside_ab.webp)

## 10-Minute Soak (`ultra` WebGPU, `1280×720`, `loadavg 9.83 → 10.74`)
- **Duration / samples:** `606.6 s`, `60` samples (burning car + explosions every `55 s` + town switches `city → lowkey` at `220.7 s` → `city` at `433.6 s`).
- **Errors:** **`0` console/page/WebGPU errors.**
- **FPS:** min `19` (during town switch), **median `38`**, max `54`.
- **Volumetric GPU memory:** **`20.96 → 29.99 MiB`** (completely flat from `60 s` to `220 s` in `city`), dropping immediately to **`6.36 MiB`** after switching to `lowkey` (max `9.68 MiB` idle across transitions).
- **Voxels:** peak **`63,488`** (`gridLimited: false` on all 60 samples).
- **JS heap:** `280 MB` start → `403 MB` peak → GC'd to `270–274 MB` in `city`; cycled `368–559 MB` in `lowkey` and `511–662 → 524 MB` after switching back to `city` (two-map switch overhead, not steady `FireVolume` growth).
- **Switch disposal note:** `oldDisposedOnSwitch2` reported `true` (`lowkey → city`); `oldDisposedOnSwitch1` reported `false` at the exact `2 s` probe after `#cs-loader` closed on `city → lowkey` because Curbside deferred `disposeDetail` during the transition fade, while volumetric GPU memory had already dropped from `29.99 → 6.36 MiB`.

## Variable Frame-Rate Policy & Verification
- Default `timeMode: 'realtime'` scales step `dt` up to `1/30 s` (`maxSubsteps: 1`), so `30–60 fps` runs at real-time speed with `1` GPU step/frame (`'slow'` restores upstream `1/60 s` drop-time behavior).
- `tests/fireVolume.test.ts`: **`9/9` passed** (budget priority, hysteresis, rain response, non-WebGPU null return, zero `GpuProfiler`/`?raw`/`import.meta.glob`, MIT headers + `ASSETS_CREDITS.md`, zero `f16` in `f32` fallbacks, `velocityCellAverage` rounding guard).
- `npm run typecheck`: passed (`0` errors).
- `npm run build` (`vite.lib.config.ts` + declaration emit + CLI): passed (`dist/experimental/fireVolume/` emitted cleanly).
- `npm run api` / `node scripts/api/build.mjs --check`: `api.json is up to date`.
- `npm run build:learn`: passed (`experimental.json` generated with `fireVolume` recipe).

## Follow-up: `1920×1080` Quarter-Screen Budget Check (Quadro P1000)

Measured directly on `feat/fire-volume` (`65dcf25e`) with separate GPU timestamp queries (`sim`, `light`, `slice`, `composite`):

| Config (`1920×1080`, `brickSize: 8`) | `slicePct` | VRAM | Sim ms | Light ms | Slice ms | Comp ms | **Total ms** |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `v012, r64, quad, halfRes: true, nocull` | `100.0%` | `38.5 MiB` | `2.33` | `0.34` | `10.19` | `1.97` | **`14.83`** |
| `v012, r64, quad, halfRes: true, cull` | `56.4%` | `38.5 MiB` | `2.34` | `0.33` | `10.07` | `1.97` | **`14.72`** |
| `v012, r32, tri, halfRes: true, d=15m` | `33.0%` | `38.5 MiB` | `2.34` | `0.33` | `6.79` | `0.71` | **`10.17`** |
| `v012, r32, tri, halfRes: true, d=20m` | `17.5%` | `38.5 MiB` | `2.35` | `0.33` | `6.20` | `0.10` | **`8.98`** |
| `v012, r32, tri, halfRes: false (direct), d=20m` | `0%` | **`6.9 MiB`** | `2.45` | `0.34` | `0.00` | **`2.12`** | **`4.91`** |
| `v016, r24, tri, halfRes: false (direct), d=20m` | `0%` | **`6.9 MiB`** | `1.69` | `0.27` | `0.00` | **`1.82`** | **`3.78`** |

**Key finding:** `VolumeSlices` (`halfResolution: true`) pays a `6.2–10.2 ms` compute/barrier/8-slice-write cost and `31.6 MiB` VRAM on Pascal even when culled to `17.5–56.4%` (empty rays already exited early). Skipping slices (`halfResolution: false`, direct back-face march) cuts total cost **`2.4×`** (`8.98 → 3.78–4.91 ms`) and VRAM **`5.6×`** (`38.5 → 6.9 MiB`). Default switched to `halfResolution: false` (`raySteps: 32` in Curbside `ultra`). On Quadro P1000 (`!shader-f16`), one quarter-screen `1920×1080` fire reaches **`3.78 ms`** (`0.16 m`, `24` steps) / **`4.91 ms`** (`0.12 m`, `32` steps) — just above `3 ms`, confirming **`ultra` WebGPU only**.
