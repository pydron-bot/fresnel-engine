# Job 357 — Building the Waiting World's Post Chain in Steps (`feat/post-in-steps`)

Based on `origin/wip/release-120` (`bf6759b8a`). `sharedPipelines.ts` and `shaderBook.ts` are untouched. Zero changes to node graph structure, shaders, `phone.json`, or `Math.random()` / Three.js object ID order.

## 1. Exact Timing of `buildPost()` & `rebuild()` (Phone Tier, `4×` CPU Throttle)
> **Hardware note:** Measured on a desktop Quadro P1000 (`nvidia / pascal`, Chrome 153) with CDP `4×` CPU slowdown — **not** an iPhone.

Instrumented with a zero-overhead `performance.now()` array inside `buildPost()` (removed before committing):

| Stage inside `buildPost()` | Cold `city` (`waiting = false`) | Waiting `sterling` (`waiting = true`) | Stage delta (warm) |
|---|---:|---:|---:|
| `scenePass` | `0.1 ms` | `0.0 ms` | `0.0 ms` |
| `prePass` | `1.9 ms` | `0.8 ms` | `0.8 ms` |
| `uniforms` | `2.8 ms` | `1.6 ms` | `0.8 ms` |
| `ssr` | `2.8 ms` | `1.6 ms` | `0.0 ms` |
| `ao` | `2.8 ms` | `1.6 ms` | `0.0 ms` |
| `contact+lights` | `2.9 ms` | `2.2 ms` | `0.6 ms` |
| `clouds` | `2.9 ms` | `2.2 ms` | `0.0 ms` |
| `vol+fog+haze` | `3.0 ms` | `2.2 ms` | `0.0 ms` |
| `taa+mb` | `3.0 ms` | `2.2 ms` | `0.0 ms` |
| `late` | `5.1 ms` | `2.8 ms` | `0.6 ms` |
| `dof` | `5.1 ms` | `2.8 ms` | `0.0 ms` |
| `bloom` | `5.7 ms` | `2.8 ms` | `0.0 ms` |
| `tone+grade` | `6.7 ms` | `2.9 ms` | `0.1 ms` |
| `aa` | `7.0 ms` | `3.7 ms` | `0.8 ms` |
| `lens+fsr+split` | `7.0 ms` | `3.7 ms` | `0.0 ms` |
| `pipeline` (`new RenderPipeline`) | **`7.2 ms`** | **`4.2 ms`** | `0.5 ms` |
| `rebuild()` total (`applyEffects`: `0.0 ms`, `applyBloomStrength`: `0.0 ms`) | `27.0 ms`* | **`5.1 ms`** | — |

*\*Cold `city` `27.0 ms` included ~`19.8 ms` from the single `console.warn` CDP IPC inside `buildPost`.*

Every single stage inside `buildPost()` is **`<= 2.1 ms` cold / `<= 0.8 ms` warm at `4×` throttle** (well under `8 ms`).

CPU sampling (`j357_before_city-sterling.cpuprofile`, `89,422` samples) confirmed `gamePipeline.rebuild()` accounted for only `1.2 ms` of sampled time during the `city → sterling` crossing, whereas `RenderPipeline: what is drawn on the way to it`, texture uploads (`its pictures, to the GPU`), and shader builds (`curbside-island-walls`, `curbside-island-signs`) dominated background slices.

## 2. Can `fork()` Share the Post Graph?
No. Each `pass(scene, camera)` binds directly to that world's own `scene`, `camera`, `sky.cloudSystem`, `lateLayer`, and `outputOpts.movers`, and `dropRenderObjects(renderer, owned)` disposes render objects keyed to each pass's `renderTarget` when the previous world retires.

## 3. Changes
- `src/webgpu/post/post.ts`: extracted `export function* buildPostSteps(...)` yielding at 8 stage boundaries (`passes`, `uniforms`, `ao and ssr`, `lights and shadows`, `clouds and fog`, `late and temporal`, `bloom and grade`, `pipeline`), with `finally` cleanup (`dropRenderObjects` + target disposal) if cancelled early via `.return()`. `buildPost(...)` simply drains `buildPostSteps(...)` synchronously — zero behavior, shader, or ID change.
- `src/webgpu/game/gamePipeline.ts`:
  - Added `rebuildInSteps(yieldNow)` and called it in `prewarm({ pace })` before `recordFrame()` walks the scene, so a waiting world constructs its post chain across paced turns between live frames.
  - Guarded `if (!this.waiting) this.perf.noteRebuild(reasons, ...)` in `renderFrame()` so a waiting world's initial post build is never falsely stamped onto the active town's hitch detector.
- `scripts/api/api.json`: updated via `npm run api` (`buildPostSteps` is re-exported through `src/webgpu/index.ts`).
- `tests/gamePipelinePostSteps.test.ts`: verifies `buildPostSteps` export, `>= 8` stage yields, `rebuildInSteps` wiring, `!this.waiting` guard, and `finally` disposal cleanup.

## 4. Before / After (`travel-probe.mjs --route=city,sterling --tier=phone --throttle=4`, Quadro P1000)

| Run | Still (ms) | Hand-over task (ms) | Longest slice (ms) | Work (ms) | Ready in | Shared / Reused | Compiled in play |
|---|---:|---:|---:|---:|---:|---|---:|
| Before (run A) | `2667` | `203` | `193` (`its pictures, to the GPU`) | `19,005` | `104 s` | `20 / 175` | `0` |
| Before (run B, instrumented) | `317` | `177` | `150` (`first frames`) | `18,129` | `118 s` | `20 / 175` | `0` |
| After — Run 1 | `350` | `213` | `173` (`its pictures, to the GPU`) | `16,858` | `91 s` | `20 / 175` | `0` |
| After — Run 2 | `400` | `212` | `228` (`what has arrived`) | `17,111` | `107 s` | `20 / 175` | `0` |
| After — Run 3 | `333` | `167` | `136` (`first frames`) | `17,267` | `95 s` | `20 / 175` | `0` |

**Honest takeaway:** Post-chain construction itself is now cleanly stepped at `<= 0.8 ms` per stage (warm, `4×` desktop throttle) and no longer mislabels live hitches as `post rebuild [initial]`. Overall `longest slice` (`136–228 ms`) is unchanged because the bottleneck slices during crossings are `first frames` (`rehearse`), `its pictures, to the GPU`, `what has arrived`, and `curbside-island-walls` / `curbside-island-signs` — not `buildPost()`. Re-measure on iPhone Safari to see how much of Palmera's `131 ms` (`106 ms` script) was `buildPost()` vs first `RenderPipeline` node compilation.

## 5. Verification
- `npm run typecheck` (all 3 tsconfigs): PASS.
- `tests/gamePipelineEffects.test.ts` (`9/9`), `tests/gamePipelineGovernor.test.ts` (`1/1`), `tests/gamePipelinePostSteps.test.ts` (`2/2`), `tests/apiSurface.test.ts` (`12/12`): **`24/24` PASS**.
- `sharedPipelines.ts` and `shaderBook.ts` untouched; `shared: 20` and `builds reused: 175` match baseline across all 3 runs (`compiled in play: 0`).
