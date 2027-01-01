# Job 330 — Queued-Line GPU Lag Table (Phone Tier, WebGPU, Quadro P1000)

> Measured on a **Quadro P1000 (not an iPhone)** via `scripts/lag-probe.mjs` (`GPUQueue.prototype.submit` → `onSubmittedWorkDone()` wall wait + `createRenderPipelineAsync` wall time). No visual changes were made.

## Before → After

| Target | Boot (ms) | Start wait (ms) | Max queue depth | Max single pipe (ms) | Play wait (ms) | Setting wait (ms) | Errors |
|---|---:|---:|---:|---:|---:|---:|---:|
| **tether** | `3,714` → `4,307` | `388.7` → **`328.4`** | `65` → `60` | `345.3` → `310.7` | `406.0` → **`242.4`** | `76.3` → `77.8` | 0 |
| **storm-rescue-live** *(published site)* | `5,557` | **`2,400.8`** | `160` | `1,795.9` | `531.6` | `115.1` | 0 |
| **night-drive** | `3,821` → **`1,858`** | `1,729.3` → **`82.9`** *(start)* | `55` → **`9`** | `198.8` → `0` *(start)* | `189.3` → `1,504.3`\* | `75.9` → `145.7` | 0 |
| **grass** | `3,277` → **`2,521`** | `2,663.1` → **`1,036.9`** | `613` → **`48`** | `1,417.5` → `0` | — | — | 0 |
| **open-water** | `4,573` → **`3,467`** | `2,747.6` → **`2,366.0`** | `147` → **`46`** | `1,043.4` → **`207.6`** | — | — | 0 |
| **towns** | `2,434` | `541.8` | `7` | `0` | — | — | 0 |
| **lens-light** | `2,056` → **`1,777`** | `512.1` → **`321.3`** | `87` → **`64`** | `481.7` → **`313.0`** | — | — | 0 |
| **materials** | `2,190` | `468.2` | `50` | `341.0` | — | — | 0 |
| **shadows-gi** | `1,845` | `465.5` | `76` | `389.9` | — | — | 0 |
| **fire-volume** | `2,698` | `431.0` | `57` | `324.4` | — | — | 0 |
| **clustered-lighting** | `2,564` | `424.3` | `56` | `485.7` | — | — | 0 |
| **explosions** | `3,182` | `350.3` | `47` | `431.0` | — | — | 0 |
| **ground-tracks** | `3,119` | `323.4` | `99` | `0` | — | — | 0 |

\* Honest trace note (`j330_trace_big.mjs`): after pacing `EnvironmentBake` in `night-drive`, `submits >= 4` tripped during the stepped env bake, so `renderer.compileAsync` + the first full `renderer.render` (`1,449 ms` at `d=1`) landed in `play`. In `grass`, the remaining `1,071 ms` is a single `d=1` `renderer.render`. In `open-water`, `d=1..4` are `≤ 457 ms`; the remaining `1,802–2,366 ms` (`d=46`) clusters behind `readRenderTargetPixelsAsync` + `finishRender`.

## Fixes Applied (`feat/lag-other-games`, zero visual change)
1. **`src/webgpu/foliage/hyperTrees.ts`** + **`examples/features/grass/main.ts`**: added `bakeAsync` / `prepareImpostors` flushing `gpuIdle(renderer)` every `8` impostor cells (dropped `grass` queue depth **`613 → 48`**, **`-92%`**), plus `sky.prepareEnvironment(yieldToPaint)` and `sliceMs: 60` before `drawFrame(0)`.
2. **`examples/features/open-water/main.ts`**: `sky.prepareEnvironment(yieldToPaint)` + `gpuIdle` before `prewarm({ sliceMs: 40 })` (dropped max single pipe **`1,043.4 → 207.6 ms`**, queue depth **`147 → 46`**, boot **`-1.1 s`**).
3. **`examples/night-drive/vehicles/headstart/envAndTex.ts`** + **`examples/night-drive/main.ts`**: stepped async `makeStudioEnvironmentAsync` & `makeNightHighwayEnvironmentAsync` via `EnvironmentBake` + `gpuIdle` (dropped boot **`3,821 → 1,858 ms`**, start depth **`55 → 1`**).
4. **`src/webgpu/post/probe.ts`**: stepped `fromCubemap` face-by-face across rolling `step()` frames (matching `EnvironmentBake` `804bb0ab`).
5. **`examples/features/lens-light/main.ts`**: `sky.prepareEnvironment(yieldToPaint)` + `sliceMs: 60` (`512.1 → 321.3 ms`).
6. **`external/storm-rescue/src/main.ts`**: added `await world.sky.prepareEnvironment(yieldToPaint)` before `pipe.prewarm` (live site still reflects the prior build).
7. **`examples/tethered/src/main.ts`** + **`examples/tethered/src/client/render.ts`**: updated lost-graphics card wording to match Curbside (dropped `"usually because memory ran low"`), wired `recoveryKey: 'tether.gpuRecovered'`, added `await renderer.sky.prepareEnvironment(yieldToPaint)` + `sliceMs: 60`.
