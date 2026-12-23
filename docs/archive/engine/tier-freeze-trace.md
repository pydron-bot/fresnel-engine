# High → Phone Tier-Switch Freeze Trace — Quadro P1000 (`fix-wedge`, `729ab73`)

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

**Environment:** NVIDIA Quadro P1000 (Pascal, Vulkan via ANGLE), Chromium under `xvfb-run` at `1280×720`, `dist-demo/` built from `origin/fix-wedge` (`729ab73`, on `6.10.0`) with `--sourcemap` so every CPU-profile sample maps back to original `file:line`.  
**Scenario:** City map (`?map=city&tier=high`), chase view, click the HUD `Phone` pill; CDP `Tracing` (`devtools.timeline`, `disabled-by-default-v8.cpu_profiler`, `blink.user_timing`, `toplevel`) + V8 `Profiler` (`500 µs` sampling) recorded from before the click until `2.0 s` after `pipeline.tier === 'phone' && pipeline.isApplying === false`.  
**Traces:** `docs/tier-freeze-trace/trace-webgpu.json` (`39.97 MB`), `docs/tier-freeze-trace/trace-webgl.json` (`45.44 MB`).

---

## Executive Summary

| Metric | WebGPU | WebGL 2 |
|---|---:|---:|
| Synchronous click handler (`btn.click()`) | **0.5 ms** | **0.7 ms** |
| `curbsideDemo.tierStepMs` total (`fx + ragdolls + pools + shadows`) | **3.5 ms** | **3.8 ms** |
| Notice DOM insert (`data-curbside-applying="1"`) | `+1.40 ms` | `+1.56 ms` |
| Notice `Layout` + `Paint` completed | **`+34.3 – 35.6 ms`** | **`+39.7 – 40.8 ms`** |
| First `> 50 ms` long task start | `+73.2 ms` | `+77.5 ms` |
| **Notice painted before first long task?** | **Yes** (`37.6 ms` before) | **Yes** (`36.7 ms` before) |
| **Longest gap between animation frames (`rAF`)** | **7,116.5 ms** (`@+63.0 ms`) | **8,649.6 ms** (`@+67.5 ms`) |
| Click → `tier === 'phone' && !isApplying` | `18,086.8 ms` | `20,697.4 ms` |
| Main-thread tasks `> 50 ms` (click → done + 2 s) | **11** (7 during switch, 4 post-done) | **17** (12 during switch, 5 post-done) |

### Root Cause of the Multi-Second Freeze
`origin/fix-wedge` (`729ab73`) completely eliminated the click-handler block (`0.5–0.7 ms`) and the four staged Curbside setup steps take only **`3.5–3.8 ms`** total. The multi-second freezes are **100% inside `GamePipeline.recordFrame()` (`src/webgpu/game/gamePipeline.ts:917–958`)** during `pipeline.setQualityAsync()` (and then `prewarmCurbside()` after `isApplying` clears):
1. `recordFrame` calls `this._pipelines.getForRender(ro, promises)` (`gamePipeline.ts:943`) to create GPU pipelines asynchronously, **but** before the async GPU compile begins, Three.js's `NodeBuilder` runs the entire TSL node-graph traversal and WGSL/GLSL codegen **synchronously on the main thread** (`Node.build` at `three.webgpu.js:2511` & `:9303`, `_getChildren` at `:2033`, `getChildren` at `:1982`), causing **7.1 s (WebGPU) / 8.6 s (WebGL 2)** main-thread blocks in a single `FireAnimationFrame`!
2. On **WebGPU**, Task #5 (`2,790.7 ms` at `+10,708 ms`) spends **`2,717.6 ms` inside native `GPUQueue.writeBuffer`** called from `recordFrame` (`gamePipeline.ts:935`), stalling while flushing pending GPU work.
3. On **WebGL 2**, every `recordFrame` / `prewarmCurbside` batch additionally blocks in synchronous **`gl.getProgramParameter`** (`1,053.4 ms` in Task #1, `621.7 ms` in Task #3, `476.7 ms` in Task #4, `473.2 ms` in Task #8) and `gl.getUniformBlockIndex`.
4. After `pipeline.tier === 'phone' && pipeline.isApplying === false`, `prewarmCurbside()` (`main.ts:4079`) triggers **4 more long tasks on WebGPU (`199–744 ms`)** and **5 more on WebGL 2 (`67–807 ms`)**, all in `recordFrame` → `Node.build`.

---

## (2) `curbsideDemo.tierStepMs`

| Step | WebGPU (ms) | WebGL 2 (ms) |
|---|---:|---:|
| `fx` (`swapFxTier`) | 2.70 | 3.00 |
| `ragdolls` (`pedRagdolls.setTier`) | 0.20 | 0.10 |
| `pools` (`applyLoadSizes`) | 0.20 | 0.30 |
| `shadows` (`sky.setShadowMapSize`) | 0.40 | 0.40 |
| **Total** | **3.50** | **3.80** |

---

## (3) Does the `"Applying graphics settings…"` Notice Paint Before the First Long Task?

**Yes, on both backends:**
- **WebGPU:** `click-phone-pill` at `+0.0 ms` → notice inserted in DOM at `+1.40 ms` → `Layout` (`+34.34 ms`, `0.84 ms`) + `Paint` (`+35.39–35.55 ms`, `0.30 ms`) complete **37.6 ms before** Task #1 starts at `+73.2 ms`.
- **WebGL 2:** `click-phone-pill` at `+0.0 ms` → notice inserted in DOM at `+1.56 ms` → `Layout` (`+39.73 ms`, `0.76 ms`) + `Paint` (`+40.66–40.83 ms`, `0.32 ms`) complete **36.7 ms before** Task #1 starts at `+77.5 ms`.

---

## (4) Longest Gap Between Animation Frames (`rAF`)

- **WebGPU:** **`7,116.5 ms`** (starting at `+63.0 ms`, coinciding with Task #1 `FireAnimationFrame` `7,115.3 ms`). Other multi-second `rAF` gaps during the switch: `3,383.2 ms` (`@+7,179.5 ms`), `2,933.2 ms` (`@+10,562.7 ms`), `3,300.0 ms` (`@+13,879.1 ms`), `833.4 ms` (`@+17,195.7 ms`).
- **WebGL 2:** **`8,649.6 ms`** (starting at `+67.5 ms`, coinciding with Task #1 `FireAnimationFrame` `8,642.1 ms`). Other multi-second `rAF` gaps during the switch: `4,299.9 ms` (`@+8,717.1 ms`), `4,083.2 ms` (`@+14,150.2 ms`), `1,816.7 ms` (`@+18,233.4 ms`).

---

## (1) Every Main-Thread Task Over 50 ms (Click → Done + 2.0 s)

### WebGPU (11 tasks `> 50 ms`)

| # | Start (`+ms`) | Duration | Phase | Top Caller (Engine/App) | Top Self-Time Functions (`file:line`) |
|---:|---:|---:|---|---|---|
| 1 | +73.2 | **7,115.3 ms** | `FireAnimationFrame` | `recordFrame` (`src/webgpu/game/gamePipeline.ts:935`) | `build` `three.webgpu.js:2511` (`1861.5 ms`), `(GC)` (`647.3 ms`), `_getChildren` `three.webgpu.js:2033` (`552.3 ms`), `getChildren` `three.webgpu.js:1982` (`412.5 ms`), `build` `three.webgpu.js:9303` (`344.4 ms`) |
| 2 | +7,195.5 | **959.3 ms** | `TimerFire` | `recordFrame` (`src/webgpu/game/gamePipeline.ts:935`) | `build` `three.webgpu.js:2511` (`195.3 ms`), `(GC)` (`114.6 ms`), `_getChildren` `three.webgpu.js:2033` (`59.2 ms`), `build` `three.webgpu.js:9303` (`46.6 ms`), `getChildren` `three.webgpu.js:1982` (`41.0 ms`) |
| 3 | +8,154.9 | **2,416.6 ms** | `FireAnimationFrame` | `recordFrame` ← `post.render` (`gamePipeline.ts:935`) | `build` `three.webgpu.js:2511` (`556.7 ms`), `_getChildren` `three.webgpu.js:2033` (`155.9 ms`), `(GC)` (`151.0 ms`), `build` `three.webgpu.js:9303` (`135.5 ms`), `getChildren` `three.webgpu.js:1982` (`112.1 ms`) |
| 4 | +10,617.4 | **88.7 ms** | `FireAnimationFrame` | `onRender` (`examples/curbside-city/main.ts`) | `ft` `src/webgpu/sky/atmosphere.ts:166` (`35.1 ms`), `update` `src/ai/traffic.ts:1349` (`6.5 ms`), `writeBuffer` `(native)` (`6.4 ms`), `onFixedUpdate` `examples/curbside-city/main.ts:4142` (`5.3 ms`), `bt` `src/webgpu/sky/atmosphere.ts:147` (`2.6 ms`) |
| 5 | +10,708.0 | **2,790.7 ms** | `TimerFire` | `recordFrame` (`src/webgpu/game/gamePipeline.ts:935`) | `writeBuffer` `(native)` (`2717.6 ms`), `build` `three.webgpu.js:2511` (`8.3 ms`), `(GC)` (`8.1 ms`), `analyze` `three.webgpu.js:2396` (`3.5 ms`), `record` `src/webgpu/game/gamePipeline.ts:935` (`2.9 ms`) |
| 6 | +13,550.0 | **176.8 ms** | `TimerFire` | `recordFrame` (`src/webgpu/game/gamePipeline.ts:935`) | `build` `three.webgpu.js:2511` (`37.5 ms`), `_getChildren` `three.webgpu.js:2033` (`8.8 ms`), `build` `three.webgpu.js:9303` (`8.5 ms`), `(GC)` (`8.4 ms`), `getChildren` `three.webgpu.js:1982` (`6.3 ms`) |
| 7 | +13,916.8 | **3,267.6 ms** | `FireAnimationFrame` | `recordFrame` (`src/webgpu/game/gamePipeline.ts:935`) | `build` `three.webgpu.js:2511` (`842.7 ms`), `(GC)` (`258.4 ms`), `_getChildren` `three.webgpu.js:2033` (`257.4 ms`), `getChildren` `three.webgpu.js:1982` (`184.3 ms`), `build` `three.webgpu.js:9303` (`166.8 ms`) |
| 8 | +18,164.8 | **199.1 ms** | `TimerFire` *(post-done)* | `recordFrame` (`prewarmCurbside`) | `build` `three.webgpu.js:2511` (`43.5 ms`), `(GC)` (`15.1 ms`), `_getChildren` `three.webgpu.js:2033` (`10.8 ms`), `build` `three.webgpu.js:3115` (`10.4 ms`), `getChildren` `three.webgpu.js:1982` (`9.0 ms`) |
| 9 | +18,365.0 | **463.8 ms** | `TimerFire` *(post-done)* | `recordFrame` (`prewarmCurbside`) | `build` `three.webgpu.js:2511` (`118.8 ms`), `(GC)` (`36.6 ms`), `_getChildren` `three.webgpu.js:2033` (`25.5 ms`), `build` `three.webgpu.js:9303` (`25.2 ms`), `build` `three.webgpu.js:3115` (`20.6 ms`) |
| 10 | +18,848.3 | **603.0 ms** | `TimerFire` *(post-done)* | `recordFrame` (`prewarmCurbside`) | `build` `three.webgpu.js:2511` (`137.1 ms`), `(GC)` (`38.7 ms`), `getChildren` `three.webgpu.js:1982` (`35.4 ms`), `build` `three.webgpu.js:9303` (`31.1 ms`), `_getChildren` `three.webgpu.js:2033` (`30.2 ms`) |
| 11 | +19,453.0 | **744.1 ms** | `TimerFire` *(post-done)* | `recordFrame` (`prewarmCurbside`) | `build` `three.webgpu.js:2511` (`163.6 ms`), `(GC)` (`59.8 ms`), `_getChildren` `three.webgpu.js:2033` (`48.1 ms`), `build` `three.webgpu.js:9303` (`44.3 ms`), `getChildren` `three.webgpu.js:1982` (`35.1 ms`) |

### WebGL 2 (17 tasks `> 50 ms`)

| # | Start (`+ms`) | Duration | Phase | Top Caller (Engine/App) | Top Self-Time Functions (`file:line`) |
|---:|---:|---:|---|---|---|
| 1 | +77.5 | **8,642.1 ms** | `FireAnimationFrame` | `recordFrame` (`src/webgpu/game/gamePipeline.ts:935`) | `build` `three.webgpu.js:2511` (`1862.0 ms`), `getProgramParameter` `(native)` (`1053.4 ms`), `(GC)` (`611.3 ms`), `_getChildren` `three.webgpu.js:2033` (`600.1 ms`), `getChildren` `three.webgpu.js:1982` (`446.0 ms`) |
| 2 | +8,720.0 | **1,044.2 ms** | `TimerFire` | `recordFrame` (`src/webgpu/game/gamePipeline.ts:935`) | `getProgramParameter` `(native)` (`240.8 ms`), `build` `three.webgpu.js:2511` (`184.9 ms`), `(GC)` (`60.8 ms`), `_getChildren` `three.webgpu.js:2033` (`53.1 ms`), `build` `three.webgpu.js:9303` (`47.8 ms`) |
| 3 | +9,764.3 | **3,259.6 ms** | `FireAnimationFrame` | `recordFrame` ← `post.render` (`gamePipeline.ts:935`) | `getProgramParameter` `(native)` (`621.7 ms`), `build` `three.webgpu.js:2511` (`574.0 ms`), `_getChildren` `three.webgpu.js:2033` (`171.7 ms`), `build` `three.webgpu.js:9303` (`160.1 ms`), `(GC)` (`159.3 ms`) |
| 4 | +13,051.1 | **553.0 ms** | `FireAnimationFrame` | `post.render` / `onRender` | `getProgramParameter` `(native)` (`476.7 ms`), `ft` `src/webgpu/sky/atmosphere.ts:166` (`27.5 ms`), `bt` `src/webgpu/sky/atmosphere.ts:147` (`5.3 ms`), `updateNode` `three.webgpu.js:56419` (`4.5 ms`), `update` `three.webgpu.js:13712` (`4.0 ms`) |
| 5 | +13,604.2 | **95.4 ms** | `TimerFire` | `recordFrame` (`src/webgpu/game/gamePipeline.ts:935`) | `getProgramParameter` `(native)` (`23.5 ms`), `build` `three.webgpu.js:2511` (`11.1 ms`), `record` `src/webgpu/game/gamePipeline.ts:935` (`5.2 ms`), `update` `three.webgpu.js:13712` (`4.1 ms`), `updateNode` `three.webgpu.js:56419` (`3.0 ms`) |
| 6 | +13,699.7 | **57.6 ms** | `FireAnimationFrame` | `renderFrame` (`src/webgpu/game/gamePipeline.ts`) | `(GC)` (`8.0 ms`), `update` `src/ai/traffic.ts:1349` (`6.2 ms`), `update` `three.webgpu.js:13712` (`5.7 ms`), `updateMatrixWorld` `three.core.js:13067` (`5.3 ms`), `_update` `three.webgpu.js:33882` (`3.4 ms`) |
| 7 | +13,757.4 | **194.2 ms** | `TimerFire` | `recordFrame` (`src/webgpu/game/gamePipeline.ts:935`) | `build` `three.webgpu.js:2511` (`31.0 ms`), `getProgramParameter` `(native)` (`24.4 ms`), `build` `three.webgpu.js:9303` (`9.9 ms`), `analyze` `three.webgpu.js:2396` (`7.7 ms`), `_getChildren` `three.webgpu.js:2033` (`7.0 ms`) |
| 8 | +14,187.1 | **4,056.9 ms** | `FireAnimationFrame` | `recordFrame` (`src/webgpu/game/gamePipeline.ts:935`) | `build` `three.webgpu.js:2511` (`887.7 ms`), `getProgramParameter` `(native)` (`473.2 ms`), `(GC)` (`293.0 ms`), `_getChildren` `three.webgpu.js:2033` (`272.1 ms`), `getChildren` `three.webgpu.js:1982` (`196.1 ms`) |
| 9 | +18,244.3 | **471.3 ms** | `TimerFire` | `recordFrame` (`src/webgpu/game/gamePipeline.ts:935`) | `getProgramParameter` `(native)` (`119.2 ms`), `build` `three.webgpu.js:2511` (`75.5 ms`), `_getChildren` `three.webgpu.js:2033` (`23.5 ms`), `build` `three.webgpu.js:9303` (`23.3 ms`), `(GC)` (`19.1 ms`) |
| 10 | +18,715.7 | **1,349.7 ms** | `FireAnimationFrame` | `recordFrame` (`src/webgpu/game/gamePipeline.ts:935`) | `build` `three.webgpu.js:2511` (`278.0 ms`), `getProgramParameter` `(native)` (`231.6 ms`), `(GC)` (`73.6 ms`), `_getChildren` `three.webgpu.js:2033` (`68.2 ms`), `build` `three.webgpu.js:9303` (`64.7 ms`) |
| 11 | +20,066.4 | **123.5 ms** | `TimerFire` | `recordFrame` (`src/webgpu/game/gamePipeline.ts:935`) | `build` `three.webgpu.js:2511` (`17.0 ms`), `getProgramParameter` `(native)` (`16.6 ms`), `(GC)` (`14.3 ms`), `_getChildren` `three.webgpu.js:2033` (`4.7 ms`), `build` `three.webgpu.js:3115` (`4.5 ms`) |
| 12 | +20,452.8 | **243.2 ms** | `TimerFire` | `recordFrame` (`src/webgpu/game/gamePipeline.ts:935`) | `getProgramParameter` `(native)` (`57.5 ms`), `build` `three.webgpu.js:2511` (`35.7 ms`), `getUniformBlockIndex` `(native)` (`18.5 ms`), `getChildren` `three.webgpu.js:1982` (`11.2 ms`), `build` `three.webgpu.js:9303` (`9.5 ms`) |
| 13 | +20,697.7 | **102.8 ms** | `TimerFire` *(post-done)* | `recordFrame` (`prewarmCurbside`) | `getProgramParameter` `(native)` (`25.8 ms`), `build` `three.webgpu.js:2511` (`13.5 ms`), `getUniformBlockIndex` `(native)` (`4.5 ms`), `_getChildren` `three.webgpu.js:2033` (`3.9 ms`), `build` `three.webgpu.js:9303` (`2.8 ms`) |
| 14 | +20,815.7 | **606.8 ms** | `TimerFire` *(post-done)* | `recordFrame` (`prewarmCurbside`) | `getProgramParameter` `(native)` (`119.5 ms`), `build` `three.webgpu.js:2511` (`109.0 ms`), `(GC)` (`36.8 ms`), `_getChildren` `three.webgpu.js:2033` (`31.4 ms`), `getUniformBlockIndex` `(native)` (`28.4 ms`) |
| 15 | +21,423.8 | **807.1 ms** | `TimerFire` *(post-done)* | `recordFrame` (`prewarmCurbside`) | `getProgramParameter` `(native)` (`176.1 ms`), `build` `three.webgpu.js:2511` (`131.1 ms`), `(GC)` (`47.1 ms`), `build` `three.webgpu.js:3115` (`29.7 ms`), `build` `three.webgpu.js:9303` (`29.3 ms`) |
| 16 | +22,232.4 | **67.0 ms** | `TimerFire` *(post-done)* | `recordFrame` (`prewarmCurbside`) | `getProgramParameter` `(native)` (`8.9 ms`), `build` `three.webgpu.js:2511` (`8.4 ms`), `build` `three.webgpu.js:9303` (`5.6 ms`), `update` `three.webgpu.js:13712` (`3.4 ms`), `record` `src/webgpu/game/gamePipeline.ts:935` (`2.8 ms`) |
| 17 | +22,303.2 | **178.7 ms** | `TimerFire` *(post-done)* | `recordFrame` (`prewarmCurbside`) | `build` `three.webgpu.js:2511` (`31.0 ms`), `getProgramParameter` `(native)` (`15.0 ms`), `(GC)` (`11.0 ms`), `_getChildren` `three.webgpu.js:2033` (`10.2 ms`), `getChildren` `three.webgpu.js:1982` (`7.2 ms`) |
