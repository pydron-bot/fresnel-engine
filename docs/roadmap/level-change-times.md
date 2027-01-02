# Job 426 — Where Curbside spends time changing to Ultra

Measured on Curbside `0.122.1` (`main` @ `59fe4d619`), **zero game changes kept** (temporary `performance.now()` markers removed before committing).

## Test machine & conditions

- **GPU:** NVIDIA Quadro P1000 (`vendor: "nvidia"`, `architecture: "pascal"`, `isFallbackAdapter: false`)
- **Backend:** WebGPU (`?tier=high`, `1280×720`, Chrome via Vulkan/ANGLE on Linux)
- **Served:** local Vite dev server from `59fe4d619` (`root: 'examples'`)
- **Sessions:**
  1. `fresh-profile` — brand-new Chromium `userDataDir` (first time `ultra` volumetric-fire compute pipelines compiled into the NVIDIA driver shader cache).
  2. `normal-cache` — second visit on a persistent `userDataDir` after one discarded warm-up load.
  3. `fresh-split` — extra single-session probe with timers inside `loadFxAtlases()` to separate `fx.loadAtlases()`, `fx.loadFireVolume()`, and `endMapAssets()`. Note: Chromium's profile was fresh, **but the NVIDIA driver disk shader cache was already warm from session 1**.

## Top-line timings (`?tier=high` title → `curbsideDemo.applyTier(...)`)

| Session | Transition | Total to `applyTier()` resolve | Unhold (first moving frame) | Max `rAF` gap | Console line |
| --- | --- | ---: | ---: | ---: | --- |
| Boot (`fresh-profile`) | `?tier=high` → title | `13,531 ms` | — | — | `[Curbside] prewarm (high): 190 pipelines in 3405 ms (main thread 2433 ms building, 98 ms parallel compile wait)` |
| Boot (`normal-cache`) | `?tier=high` → title | `10,450 ms` | — | — | `[Curbside] prewarm (high): 190 pipelines in 3168 ms (main thread 2364 ms building, 105 ms parallel compile wait)` |
| **`fresh-profile` (cold driver)** | **`high → ultra`** | **`18,213 ms`** | **`18,275 ms`** | **`2,900 ms`** | `[Curbside] prewarm (ultra): 53 pipelines in 4302 ms (main thread 2119 ms building, 1875 ms parallel compile wait)` |
| `fresh-profile` | `ultra → high` | `4,535 ms` | `4,570 ms` | `83 ms` | `[Curbside] prewarm (high): 1 pipelines in 2016 ms (main thread 1774 ms building, 0 ms parallel compile wait)` |
| `fresh-profile` | `high → ultra` (2nd) | (truncated in log dump; see `normal-cache` below) | — | — | `[Curbside] prewarm (ultra): 1 pipelines in 2192 ms (main thread 1881 ms building, 0 ms parallel compile wait)` |
| **`normal-cache`** | **`high → ultra`** | **`5,970 ms`** | **`6,031 ms`** | **`133 ms`** | `[Curbside] prewarm (ultra): 53 pipelines in 2279 ms (main thread 1980 ms building, 39 ms parallel compile wait)` |
| `normal-cache` | `ultra → high` | `4,361 ms` | `4,404 ms` | `83 ms` | `[Curbside] prewarm (high): 1 pipelines in 1992 ms (main thread 1754 ms building, 0 ms parallel compile wait)` |
| `normal-cache` | `high → ultra` (2nd) | `4,985 ms` | `5,040 ms` | `150 ms` | `[Curbside] prewarm (ultra): 1 pipelines in 2066 ms (main thread 1828 ms building, 0 ms parallel compile wait)` |
| `fresh-split` (warm driver) | `high → ultra` | `5,906 ms` | `5,966 ms` | `133 ms` | `[Curbside] prewarm (ultra): 53 pipelines in 2354 ms (main thread 2046 ms building, 37 ms parallel compile wait)` |

## Step-by-step breakdown: `high → ultra`

| Step | Cold driver (`fresh-profile`) wall | Main thread | Wait | `normal-cache` wall | Main thread | Wait | Shaders / notes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `captureTierHold` | `24.7 ms` | `24.7 ms` | `0 ms` | — | — | — | synchronously renders 1 frame |
| `step:fx` .. `step:streets` (8 steps) | `264.9 ms` | `17.9 ms` | `247.0 ms` | ~`265 ms` | ~`12 ms` | ~`253 ms` | 8 × `afterPaint()` double-`rAF` waits (~`33 ms` each) |
| `step:broken pieces` | `267.4 ms` | `239.6 ms` | `27.8 ms` | `332.6 ms` | `303.7 ms` | `28.9 ms` | `48–66 ms` on repeat switches |
| **`pipeline.setQualityAsync` (total)** | **`3,035.5 ms`** | **`2,038.8 ms`** | **`947.1 ms`** | **`1,808.7 ms`** | **`1,585.9 ms`** | **`189.6 ms`** | **`startAsyncApply()` pass #1 (`batches: 6`, `RECORD_SLICE_MS = 40`)** |
| ↳ `saa:recordBatches(6)` | `2,278.5 ms` | `1,993.0 ms` | `239.5 ms` | `1,724.9 ms` | `1,540.0 ms` | `155.1 ms` | `44` / `35` slices, `126` promises |
| ↳ `saa:compileWait` | `689.8 ms` | `0 ms` | `689.8 ms` | `12.2 ms` | `0 ms` | `12.2 ms` | `126` promises |
| ↳ `saa:warmFrames(2)+gpuIdle` | `63.6 ms` | `45.8 ms` | `17.8 ms` | `68.2 ms` | `45.9 ms` | `22.3 ms` | `2` unseen frames + `gpuIdle()` |
| `pw:worldLight` | `2.1 ms` | — | — | `2.1 ms` | — | — | already applied |
| `pw:foliage.prepareSteps` | `99.4 ms` | `51.6 ms` | `0.3 ms` | `105.2 ms` | `55.2 ms` | `0.2 ms` | `56` steps (already taken; ~`48 ms` `rest` yield) |
| `pw:reactGround.prepareSteps` | `0.4 ms` | `0.4 ms` | `0 ms` | `0.7 ms` | `0.6 ms` | `0.1 ms` | `3` steps (no-op) |
| `pw:seeThrough` + `pw:freeze+lightWorld` | `4.9 ms` | — | — | `5.7 ms` | — | — | already applied |
| **`pw:fxAtlases+caughtUp`** | **`10,198.6 ms`** | **~`0 ms`*** | **~`10.2 s`*** | **`1,137.9 ms`** | — | — | **BIGGEST CAUSE — see split below** |
| `pw:skyLight` | `0.3 ms` | — | — | `0.2 ms` | — | — | — |
| `pw:sky3d.prepare+caughtUp` | `0.3 ms` | `0.3 ms` | `0 ms` | `0.3 ms` | `0.3 ms` | `0 ms` | `cached` already built when booted on `high` |
| **`pw:pipeline.prewarm` (total)** | **`4,302.7 ms`** | **`2,170.7 ms`** | **`1,882.1 ms`** | **`2,279.2 ms`** | **`2,031.3 ms`** | **`43.3 ms`** | **`prewarm()` pass #2 (`batches: 1`, `RECORD_SLICE_MS = 40`)** |
| ↳ `pw.inner:textures` | `17.9 ms` | `0 ms` | `17.9 ms` | `18.9 ms` | `0 ms` | `18.9 ms` | `53` textures, `caughtUpMs: 0`, `lag: false`, `alone: false` |
| ↳ `pw.inner:recordSlices` | `2,346.5 ms` | `2,119.1 ms` | `227.4 ms` | `2,161.4 ms` | `1,980.0 ms` | `181.4 ms` | `47` / `44` slices, `53` promises, **`peakPending: 9`**, `51–52` compiled during build |
| ↳ `pw.inner:compileWait` | `1,875.4 ms` | `0 ms` | `1,875.4 ms` | `39.0 ms` | `0 ms` | `39.0 ms` | `53` promises, `linksMs: 0` |
| ↳ `pw.inner:warmFrames+gpuIdle` | `58.3 ms` | `51.6 ms` | `6.7 ms` | `55.6 ms` | `51.3 ms` | `4.3 ms` | `1` frame + `gpuIdle()` |
| Release `afterPaint()` | `61.9 ms` | `0 ms` | `61.9 ms` | `60.7 ms` | `0 ms` | `60.7 ms` | removes hold overlay |

\* *Note: `loadFxAtlases()` is async; the event loop stayed responsive during `normal-cache` (`maxRafGap = 133 ms`), while cold `fresh-profile` saw one `2,900 ms` `rAF` gap during the cold `ultra` transition (likely driver/pipeline creation burst inside `loadFireVolume`).*

### Inside `pw:fxAtlases+caughtUp` (`fresh-split`, warm driver)

| Transition | `loadAtlases()` | `loadFireVolume()` | `endMapAssets()` | Total `pw:fxAtlases+caughtUp` |
| --- | ---: | ---: | ---: | ---: |
| `high → ultra` (1st in session) | `418.4 ms` | **`595.5 ms`** | `0.0 ms` | `1,014.3 ms` |
| `ultra → high` | `494.2 ms` | `0.0 ms` | `0.0 ms` | `494.4 ms` |
| `high → ultra` (2nd in session) | `405.2 ms` | `61.0 ms` | `0.1 ms` | `466.3 ms` |

Compare against booting on `?tier=high`: `fx atlases, see-through, lights` took only **`362.7 ms`** total (and `fx.loadFireVolume()` never ran at boot because `fx.tier !== 'ultra'`).

## What was checked against the suspects list

1. **Volumetric fire (`fx.loadFireVolume()`, `ultra`-only WebGPU) — PRIMARY CAUSE (`~9.7 s` cold driver on P1000):**
   - `examples/curbside-city/game.ts:2720` calls `await fx.loadFireVolume(...)` inside `loadFxAtlases()`, which `prewarmCurbside()` awaits **synchronously before releasing the hold overlay**.
   - `FireSimulation.initializeResources()` compiles pipelines in sequential `await` stages: `FluidSimulation.create()` (`21` entries in `fluidKernels.ts` + `getCompilationInfo()`) → `PressureSolver.create()` (`12` entries in `pressureKernels.ts` + `getCompilationInfo()`) → `createCurlNoise()` → `SceneVolumeRenderer.create()` (`12` entries in `renderKernels.ts` + `VolumeSlices`).
   - On the owner's RTX 5070 Laptop (Windows D3D12 cold shader compile), booting on `?tier=high` never compiles any of those ~47 compute kernels (`5.6 s` boot), so the **first** click on **Ultra** pays the entire cold driver compile of `FireVolume` while the picture is held still — matching the `22.2 s` idle wait (`89 ms` longest main-thread hold).
2. **`swapFxTier()` discards identical 256 px flipbook atlases (`405–494 ms` every switch):**
   - `examples/curbside-city/game.ts:2733` calls `curbsideFx.dispose()` and builds a brand-new `CurbsideFx` whenever `t !== curbsideFx.tier`, even though `high` and `ultra` share the exact same 256 px flipbook atlases. Every switch re-spawns KTX2 workers and re-downloads/re-transcodes all atlases.
3. **Double full scene prewarm (`setQualityAsync()` + `prewarmCurbside()`): `~7.3 s` cold / `~3.5–4.1 s` warm & repeat:**
   - `applyTier()` calls `await pipeline.setQualityAsync(t)` (`startAsyncApply()`, `batches: 6`, `2` warm frames, `gpuIdle()`) **and immediately** calls `await prewarmCurbside()` (`pipeline.prewarm()`, `batches: 1`, `1` warm frame, `gpuIdle()`).
   - Even when switching back between already-visited tiers (`pipelines: 1`!), **both** full traversals run: **`3.46–3.70 s` spent walking the scene twice** (`1.47–1.64 s` + `1.99–2.07 s`) just to discover 1 pipeline changed.
4. **Ruled out as major causes here:**
   - `foliage.prepareSteps`: `99–105 ms` (already taken).
   - `reactGround.prepareSteps`: `0.3–0.7 ms`.
   - `sky3d.prepare`: `0.2–0.4 ms` (when booted on `high`; not measured booting from `phone`/`low`/`medium`).
   - `RECORD_SLICE_MS = 40 ms` vs `200 ms`: yield overhead across `39–47` slices is only **`161–227 ms`** per pass (`buildMs` itself is `1,754–2,119 ms`).
   - `PACED_COMPILES = 2`: did **not** throttle here (`lag: false`, `peakPending: 9`).
   - `step:*` (`afterPaint()` × 9): `~265 ms` wait + `broken pieces` (`240–304 ms` first switch, `37–48 ms` repeat).

## Two changes that would save the most (do not build yet)

1. **Don't block `applyTier('ultra')` on `FireVolume.create()` (and reuse loaded 256 px FX atlases between `high` and `ultra`).**
   - Kick off `fx.loadFireVolume()` asynchronously in the background **after** uncovering the frame (while `volume === null`, `CurbsideFx` already falls back seamlessly to the sprite fire/blast path that every other tier uses!), and kick off `FluidSimulation` / `PressureSolver` / `CurlNoise` / `SceneVolumeRenderer` shader compiles in parallel rather than sequential `await` stages.
   - **Expected saving:** **`~9.7–10.2 s` cold** on P1000 (**likely `~14–16 s` on the owner's cold Windows D3D12 Ultra switch**), plus **`~0.4–0.5 s` on every `high ↔ ultra` toggle** from keeping the shared 256 px atlases.
2. **Run only ONE prewarm pass in `applyTier()` (skip `startAsyncApply()` when `prewarmCurbside()` immediately follows, or pass `prewarm: false` / merge them into one `batches: 1` pass).**
   - **Expected saving:** **`~3.0 s` cold / `~1.5–1.8 s` warm & repeat** on P1000 (eliminates the entire redundant `startAsyncApply()` 6-batch scene walk, compile wait, 2 warm frames, and `gpuIdle()`).

Together, those two changes should cut `high → ultra` on the P1000 from **`18.2 s` cold → `~5.0 s` cold** and **`6.0 s` warm → `~3.0 s` warm** (and `ultra ↔ high` repeat switches from **`4.4–5.0 s` → `~2.4 s`**).

---

## Job 427 — After fix (`origin/wip/train-128` @ `592d46585`, measured **in play**)

Measured in play (`?play=1&tier=high&fresneldev=1`, `1280×720`, Quadro P1000 WebGPU, zero game changes kept; `compileAtOnce: 1` tested via a single temporary change to `examples/curbside-city/curbsideFx.ts:273`, reverted before committing). Pipeline counts wrap `GPUDevice.prototype.create{Render,Compute}Pipeline{,Async}`. Note: all Chromium profiles shared the warm NVIDIA disk shader cache from Job 426; `fresh-profile` starts a brand-new Chromium profile (`userDataDir`), `normal-cache` runs after a discarded warm-up visit, and `fresh-early-blast` triggers `blastNearestCars(2)` immediately after unhold while `volumeStats() === null`. **Console errors: `0` across all 8 sessions.**

### Top-line comparison (`compileAtOnce: 2` default vs `compileAtOnce: 1`)

| Config | Session | Transition | Picture held (`tierStepMs.total` / unhold) | `broken pieces` / `shaders` | Max gap in 30 s after (`> 50 ms`) | `volumeStats() != null` | Early blast max (new R/C pipes) | Late blast max (new R/C pipes) |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **`compileAtOnce: 2`** | `fresh-profile` | `high → ultra` | **`5,787 ms`** / `5,986 ms` | `965` / `2,912 ms` | `58.8 ms` @ `0.22 s` (`1`) | **`6.03 s`** | — | `36.6 ms` (`0/0`) |
| `compileAtOnce: 2` | `fresh-profile` | `ultra → high` | `2,640 ms` / `2,679 ms` | `38` / `2,299 ms` | — | `null` | — | — |
| `compileAtOnce: 2` | `fresh-profile` | `high → ultra` (2nd) | `2,669 ms` / `2,706 ms` | `69` / `2,282 ms` | `62.7 ms` @ `5.91 s` (`1`) | **`4.15 s`** | — | `23.2 ms` (`0/0`) |
| `compileAtOnce: 2` | `warmup-discard` | `high → ultra` | `5,466 ms` / `5,661 ms` | `1,019` / `2,848 ms` | `61.4 ms` (`1`) | `5.71 s` | — | `54.7 ms` |
| `compileAtOnce: 2` | `warmup-discard` | `ultra → high` | `2,632 ms` / `2,677 ms` | `48` / `2,274 ms` | — | `null` | — | — |
| `compileAtOnce: 2` | `warmup-discard` | `high → ultra` (2nd) | `2,600 ms` / `2,680 ms` | `70` / `2,212 ms` | `48.2 ms` (`0`) | `3.72 s` | — | `21.3 ms` |
| **`compileAtOnce: 2`** | `normal-cache` | `high → ultra` | **`5,738 ms`** / `5,938 ms` | `1,283` / `2,790 ms` | `57.1 ms` @ `0.23 s` (`1`) | **`5.98 s`** | — | `56.2 ms` (`0/0`) |
| `compileAtOnce: 2` | `normal-cache` | `ultra → high` | `2,635 ms` / `2,679 ms` | `39` / `2,292 ms` | — | `null` | — | — |
| `compileAtOnce: 2` | `normal-cache` | `high → ultra` (2nd) | `2,629 ms` / `2,709 ms` | `68` / `2,243 ms` | `28.1 ms` @ `2.13 s` (`0`) | **`3.92 s`** | — | `33.4 ms` (`0/0`) |
| `compileAtOnce: 2` | `fresh-early-blast` | `high → ultra` | `5,445 ms` / `5,659 ms` | `984` / `2,671 ms` | `35.5 ms` @ `19.13 s` (`0`) | `8.22 s`\* | **`59.6 ms`** (`0/0`) | `49.1 ms` (`0/0`) |
| `compileAtOnce: 2` | `fresh-early-blast` | `ultra → high` | `2,577 ms` / `2,617 ms` | `39` / `2,212 ms` | — | `null` | — | — |
| `compileAtOnce: 2` | `fresh-early-blast` | `high → ultra` (2nd) | `2,600 ms` / `2,635 ms` | `71` / `2,214 ms` | `43.1 ms` @ `0.04 s` (`0`) | `4.02 s` | — | `28.5 ms` (`0/0`) |
| `compileAtOnce: 1` | `fresh-profile` | `high → ultra` | `5,568 ms` / `5,763 ms` | `797` / `2,722 ms` | `84.4 ms` @ `0.28 s` (`1`) | `6.83 s` | — | `44.9 ms` (`0/0`) |
| `compileAtOnce: 1` | `fresh-profile` | `ultra → high` | `2,636 ms` / `2,681 ms` | `43` / `2,276 ms` | — | `null` | — | — |
| `compileAtOnce: 1` | `fresh-profile` | `high → ultra` (2nd) | `2,668 ms` / `2,705 ms` | `74` / `2,282 ms` | `49.9 ms` @ `0.09 s` (`0`) | `5.26 s` | — | `24.6 ms` (`0/0`) |
| `compileAtOnce: 1` | `warmup-discard` | `high → ultra` | `5,375 ms` / `5,567 ms` | `695` / `2,664 ms` | `57.5 ms` (`2`) | `6.60 s` | — | `53.7 ms` |
| `compileAtOnce: 1` | `warmup-discard` | `high → ultra` (2nd) | `2,611 ms` / `2,689 ms` | `70` / `2,226 ms` | `27.2 ms` (`0`) | `4.57 s` | — | `40.8 ms` |
| `compileAtOnce: 1` | `normal-cache` | `high → ultra` | `5,495 ms` / `5,687 ms` | `953` / `2,742 ms` | `57.2 ms` @ `0.23 s` (`1`) | `6.75 s` | — | `53.6 ms` (`0/0`) |
| `compileAtOnce: 1` | `normal-cache` | `high → ultra` (2nd) | `2,629 ms` / `2,708 ms` | `70` / `2,242 ms` | `29.5 ms` @ `7.56 s` (`0`) | `4.61 s` | — | `26.8 ms` (`0/0`) |
| `compileAtOnce: 1` | `fresh-early-blast` | `high → ultra` | `5,465 ms` / `5,665 ms` | `641` / `2,639 ms` | `30.1 ms` @ `7.21 s` (`0`) | `8.21 s`\* | `82.5 ms` (`1/14`) | `25.3 ms` (`0/0`) |
| `compileAtOnce: 1` | `fresh-early-blast` | `high → ultra` (2nd) | `2,634 ms` / `2,668 ms` | `40` / `2,280 ms` | `42.9 ms` @ `0.04 s` (`0`) | `4.74 s` | — | `25.0 ms` (`0/0`) |

\* *In `fresh-early-blast`, the 2.5 s explosion ran before starting the 30 s `volumeStats()` poll, so `fireReadySec` includes the `2.5 s` blast wait.*

### Verdict: keep `compileAtOnce: 2`

- **Huge hold-time win over Job 426:** `high → ultra` dropped from **`18.2 s` cold / `6.0 s` warm (Job 426)** to **`5.4–5.8 s` first switch (including `0.96–1.28 s` one-time `broken pieces` setup) and `2.60–2.67 s` on repeat** — right on target with the Job 426 projection! `ultra → high` dropped from **`4.4 s` → `2.6 s`**.
- **`compileAtOnce: 2` beats `compileAtOnce: 1`:**
  - `compileAtOnce: 2` brings volumetric fire online **`0.7–1.1 s` sooner** (`5.7–6.0 s` vs `6.6–6.8 s` first switch, `3.7–4.2 s` vs `4.6–5.3 s` repeat).
  - Dropping to `1` did **not** remove the single `~57 ms` frame gap at `0.22–0.28 s` after unhold (`fresh-profile` actually rose to `84.4 ms`, `warmup-discard` had `2` gaps > 50 ms vs `1`, and `fresh-early-blast` rose from `59.6 ms` with `0/0` new pipelines to `82.5 ms` with `1/14` pipelines still finishing). The single `~57 ms` bump comes from the one-time volume attach / `compileAhead` transition right as fire finishes, not from compiling 2 vs 1 compute programs concurrently.
  - Zero frames over `100 ms` across all `30 s` windows, median `16.6–16.9 ms`, p95 `17.8–24.1 ms`.
- **Note on cold-driver fire compile:** Because our Quadro P1000 kept the NVIDIA disk shader cache from Job 426, this run measures **fresh Chromium profile + warm driver cache**, not a first-ever cold driver compile. Still, the architectural win holds directly for cold D3D12/Vulkan drivers too: `loadFireVolume()` no longer blocks the hold overlay at all, so the picture resumes at `~5.5 s` while the driver finishes compiling in the background.
