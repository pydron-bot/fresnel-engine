# Tier-Change Freeze Fix — Before vs. After Report (`ext/tier-freeze-fix`)

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

**Environment:** NVIDIA Quadro P1000 (Pascal, Vulkan via ANGLE), Chromium under `xvfb-run` at `1280×720`, `dist-demo/` built with `--sourcemap`.  
**Scenario:** City map (`?map=city&tier=high&view=chase`), click the HUD `Phone` pill, record Chrome CDP `Tracing` + `500 µs` V8 `Profiler` until `2.0 s` after `pipeline.tier === 'phone' && pipeline.isApplying === false`.  
**Trimmed summaries (< 100 KB):** `docs/tier-freeze-fix/summary-webgpu.json`, `docs/tier-freeze-fix/summary-webgl.json`. Raw 40+ MB traces are not committed.

---

## Root Causes Fixed

1. **Live `renderFrame()` slipping through during `startAsyncApply()` (`src/webgpu/game/gamePipeline.ts`):**
   - `startAsyncApply()` held `this.inPrewarm = true` across every `await yieldNow()`, `await Promise.all(promises)` and `await this.gpuIdle()`.
   - `GamePipeline.render()` checked `if (this.applying && !this.inPrewarm) return;`, which evaluated to `false` across every yield, allowing the game's `requestAnimationFrame` callback to call `renderFrame()` synchronously and compile the entire mutated scene in a single `9.9–12.2 s` task (followed on WebGPU by a `3.3 s` `GPUQueue.writeBuffer` stall).
   - **Fix:** Introduced a synchronous `inInternalRender` flag set only inside `renderInternal()` (never held across `await`), guarded `render()` with `if ((this.applying || this.inPrewarm) && !this.inInternalRender) return;`, and returned early after `this._nodes.updateBefore(ro)` in `recordFrame()` when the slice deadline has already tripped.
2. **Curbside sim/render/audio running during `applyTier()` (`examples/curbside-city/main.ts`):**
   - Original Curbside pauses simulation, audio and live rendering whenever Settings are open (`src/main.ts:1793-1801`, `2460-2478`).
   - **Fix:** Added a `tierApplying` guard in `applyTier()` that pauses `onFixedUpdate`, `onRender` (holding the last clean frame under the notice), and `radioAudio` until the switch completes, preventing spurious `pipeline.render()` / `startAsyncApply()` triggers during the 4 pre-apply setup steps.
3. **Loading-screen prewarm overhead (`src/webgpu/game/gamePipeline.ts`, `examples/curbside-city/main.ts`):**
   - Added `sliceMs?: number` to `GamePipeline.prewarm()` and exported `LOADING_SLICE_MS = 200` (keeping `RECORD_SLICE_MS = 40` for mid-game tier switches). `prewarmCurbside()` passes `firstPrewarm ? LOADING_SLICE_MS : RECORD_SLICE_MS`.
4. **TSL shader graph deduplication (`src/world/worldLight.ts`, `examples/curbside-city/island/ubTsl.ts`, `islandGround.ts`, `islandPaving.ts`, `src/webgpu/post/cameraOptics.ts`):**
   - Converted `ubBand` and `ubLine` to `TSL.Fn(...).setLayout(...)`, deduplicated `pWet` (`puddleOverlayNode`: 3× → 1×) and `pDamp` (2× → 1×) in `islandPaving.ts`, wrapped `landOnly` in `TSL.Fn` in `islandGround.ts`, and added `.toVar()` to reused temporaries in `worldNoise`/`worldFbm` and `Fsr1Node`.

---

## Before vs. After (Quadro P1000, High → Phone)

### WebGPU

| Metric | Task 24 (`729ab73`) | Task 27 (`6.10.1`) | **`ext/tier-freeze-fix`** | Delta vs. `6.10.1` |
|---|---:|---:|---:|---:|
| Synchronous click handler | `0.5 ms` | `0.5 ms` | **`0.4 ms`** | `-20%` |
| `curbsideDemo.tierStepMs` total | `3.5 ms` | `3.2 ms` | **`4.5 ms`** (`fx 1.8, ragdolls 0.1, pools 0.5, shadows 2.1`) | `+1.3 ms` |
| Notice painted before first long task? | Yes (`37.6 ms`) | Yes (`31.8 ms`) | **Yes** (`135.2 ms` before) | **4.2× wider margin** |
| **Longest `rAF` gap during switch** | `7,116.5 ms` | `9,983.0 ms` | **`1,349.9 ms`** | **`-86.5%`** |
| **Total click → done time** | `18,086.8 ms` | `15,967.5 ms` | **`6,474.1 ms`** | **`-59.5%`** |
| Tasks `> 250 ms` | `7` (max `7,089 ms`) | `5` (max `9,917 ms`) | **`2`** (`656.0 ms`, `1,366.9 ms`) | **0 `writeBuffer` / 0 live-rAF stalls** |
| **Startup loading-screen prewarm** | `19,267.3 ms` | `20,768.5 ms` | **`19,626.2 ms`** | **`-5.5%`** *(within 1.9% of `729ab73` despite 6.10.1 + 6.11.0 shaders)* |

### WebGL 2

| Metric | Task 24 (`729ab73`) | Task 27 (`6.10.1`) | **`ext/tier-freeze-fix`** | Delta vs. `6.10.1` |
|---|---:|---:|---:|---:|
| Synchronous click handler | `0.7 ms` | `0.5 ms` | **`0.5 ms`** | `0%` |
| `curbsideDemo.tierStepMs` total | `3.8 ms` | `2.9 ms` | **`5.1 ms`** (`fx 1.7, ragdolls 0.5, pools 0.9, shadows 2.0`) | `+2.2 ms` |
| Notice painted before first long task? | Yes (`36.7 ms`) | Yes (`33.9 ms`) | **Yes** (`146.1 ms` before) | **4.3× wider margin** |
| **Longest `rAF` gap during switch** | `8,649.6 ms` | `12,216.2 ms` | **`1,566.6 ms`** | **`-87.2%`** |
| **Total click → done time** | `20,697.4 ms` | `18,895.5 ms` | **`7,722.5 ms`** | **`-59.1%`** |
| Tasks `> 250 ms` | `9` (max `8,605 ms`) | `3` (max `12,176 ms`) | **`2`** (`734.2 ms`, `1,578.0 ms`) | **0 live-rAF stalls** |
| **Startup loading-screen prewarm** | `22,948.7 ms` | `27,639.6 ms` | **`24,792.3 ms`** | **`-10.3%`** *(includes 6.10.1 + 6.11.0 shaders)* |

---

## Remaining Tasks Over 250 ms (Named)

Every other slice across both backends (49/51 on WebGPU, 69/71 on WebGL 2) completes in **`50–100 ms`**. Only two single-material atomic Three.js `NodeBuilder.build()` calls exceed 250 ms:

| Backend | Task # | Start (`+ms`) | Duration | Single-Material Cause |
|---|---:|---:|---:|---|
| WebGPU | #3 | `+292.0 ms` | `656.0 ms` | `curbside-island-ground` (`Node.build` in `three.webgpu.js:2511`) |
| WebGPU | #29 | `+2,824.5 ms` | `1,366.9 ms` | `curbside-island-paving` (`Node.build` in `three.webgpu.js:2511`) |
| WebGL 2 | #4 | `+447.8 ms` | `734.2 ms` | `curbside-island-ground` (`Node.build` in `three.webgpu.js:2511`) |
| WebGL 2 | #32 | `+3,376.6 ms` | `1,578.0 ms` | `curbside-island-paving` (`Node.build` in `three.webgpu.js:2511`) |

Both are single synchronous `Three.js` `NodeBuilder.build()` invocations for Curbside's two procedural terrain/road materials (`worldNoise` cannot use `.setLayout()` because it captures the `worldLight.noise` texture node). Splitting them further would require splitting the materials into separate draw passes or passing the noise texture explicitly as a `texture` parameter to a laid-out `Fn`.
