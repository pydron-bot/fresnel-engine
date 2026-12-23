# High → Phone Tier-Switch Retrace — Quadro P1000 (`6.10.1`, `982c440`)

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

**Environment:** NVIDIA Quadro P1000 (Pascal, Vulkan via ANGLE), Chromium under `xvfb-run` at `1280×720`, `dist-demo/` built from `origin/main` `6.10.1` (`982c440`, with `RECORD_SLICE_MS = 40` in `src/webgpu/game/gamePipeline.ts`) with `--sourcemap`.  
**Scenario:** Identical to Task 24 — City map (`?map=city&tier=high&view=chase`), click the HUD `Phone` pill, record Chrome CDP `Tracing` + `500 µs` V8 `Profiler` until `2.0 s` after `pipeline.tier === 'phone' && pipeline.isApplying === false`.  
**Trimmed summaries (< 2 MB):** `docs/tier-freeze-retrace/summary-webgpu.json` (`52 KB`), `docs/tier-freeze-retrace/summary-webgl.json` (`35 KB`). Raw 40+ MB traces are not committed.

---

## (1) Side-by-Side Comparison: Task 24 (`fix-wedge`, `729ab73`) vs. Task 27 (`6.10.1`, `982c440`)

| Metric | WebGPU (Task 24) | WebGPU (`6.10.1`) | WebGL 2 (Task 24) | WebGL 2 (`6.10.1`) |
|---|---:|---:|---:|---:|
| Synchronous click handler (`btn.click()`) | `0.5 ms` | **`0.5 ms`** | `0.7 ms` | **`0.5 ms`** |
| `curbsideDemo.tierStepMs` total | `3.50 ms` | **`3.20 ms`** | `3.80 ms` | **`2.90 ms`** |
| Notice DOM insert | `+1.40 ms` | **`+0.6 ms`** | `+1.56 ms` | **`+0.6 ms`** |
| Notice `Layout` + `Paint` completed | `+35.6 ms` | **`+27.1 ms`** | `+40.8 ms` | **`+39.7 ms`** |
| First `> 50 ms` long task start | `+73.2 ms` | **`+58.9 ms`** | `+77.5 ms` | **`+73.6 ms`** |
| **Notice painted before first long task?** | **Yes** (`37.6 ms` before) | **Yes** (`31.8 ms` before) | **Yes** (`36.7 ms` before) | **Yes** (`33.9 ms` before) |
| **Longest `rAF` gap during switch** | `7,116.5 ms` | **`9983 ms`** (`@+137.5 ms`) | `8,649.6 ms` | **`12216.2 ms`** (`@+176.3 ms`) |
| **(3) Total click → done time** | `18,086.8 ms` | **`15967.5 ms`** (`-11.7%`) | `20,697.4 ms` | **`18895.5 ms`** (`-8.7%`) |
| Main-thread tasks `> 50 ms` (switch + post) | `11` (`7 + 4`) | **`34`** (`13 + 21`) | `17` (`12 + 5`) | **`22`** (`7 + 15`) |
| **(4) Startup loading-screen prewarm** | `19,267.3 ms` | **`20768.5 ms`** (`+7.8%`) | `22,948.7 ms` | **`27639.6 ms`** (`+20.4%`) |

### Key Diagnosis — Why a 10–12 s Freeze Still Happens in `6.10.1`
1. **`RECORD_SLICE_MS = 40` works on `startAsyncApply` and `prewarmCurbside`:**
   - The first slices of `startAsyncApply` (`gamePipeline.ts:805–809`) yield at **`87.0 ms` / `60.3 ms`** (WebGPU) and **`106.3 ms`** (WebGL 2).
   - Post-done `prewarmCurbside()` (`gamePipeline.ts:691`) is now cleanly sliced into **`55–87 ms`** chunks (21 slices on WebGPU, 15 on WebGL 2) instead of `464–807 ms` blocks.
2. **The live `renderFrame()` path bypasses the time-slicer and causes the 10–12 s stall:**
   - At `+207.9 ms` (WebGPU, Task #3: **`9,916.6 ms`**) and `+221.8 ms` (WebGL 2, Task #2: **`12,175.6 ms`**), the regular animation loop calls `onRender` (`examples/curbside-city/main.ts:5899`) → `GamePipeline.render` (`gamePipeline.ts:1052`) → `GamePipeline.renderFrame` (`gamePipeline.ts:1087`) → `post.render` (`src/webgpu/post/post.ts:1623`).
   - Because Curbside's 4 setup steps (or `startAsyncApply`) already mutated live scene/shadow/pool state while `isApplying === true`, the live `renderFrame()` hits uncompiled pipelines and compiles the **entire** scene synchronously inside a single `FireAnimationFrame` (`Node.build` `three.webgpu.js:2511` + `gl.getProgramParameter` on WebGL 2).
   - On **WebGPU**, Tasks #6–#11 (`+10,422 ms` to `+15,329 ms`) still stall inside native `GPUQueue.writeBuffer` (**`3,303.8 ms`** in Task #7, **`967.1 ms`** in Task #6) while flushing the GPU queue.
   - On **WebGL 2**, a second live `renderFrame()` hits another **`5,190.4 ms`** stall (Task #6 at `+13,574.7 ms`) in `Node.build` + `gl.getProgramParameter`.

---

## (4) Startup Loading-Screen Prewarm Time (Before vs. After)

Measured from navigation start (`?map=city&tier=high&view=chase`) until the loading overlay hides and 3 frames have rendered on the Quadro P1000:

| Backend | Before (`729ab73`, no slicing) | After (`6.10.1`, `982c440`) | Delta |
|---|---:|---:|---:|
| **WebGPU** | `19,267.3 ms` | **`20768.5 ms`** | `+1,501.2 ms` (`+7.8%`) |
| **WebGL 2** | `22,948.7 ms` | **`27639.6 ms`** | `+4,690.9 ms` (`+20.4%`) |

*(Note: `6.10.1` also adds map-edge geometry, bridges, crossings and the original sky on top of time-sliced prewarm yields, so the startup delta reflects both the extra scene pipelines and per-slice frame yields.)*

---

## (2) Every Main-Thread Task Over 50 ms (Click → Done + 2.0 s)

### WebGPU (34 tasks: 13 during switch, 21 post-done)

| # | Start (`+ms`) | Duration | Phase | Top Engine Callers (`file:line`) | Top Self-Time Functions (`file:line`) |
|---:|---:|---:|---|---|---|
| 1 | +58.9 | **87 ms** | FireAnimationFrame | `step src/core/loop.ts:92` → `t src/core/loop.ts:73` | `build three.webgpu.js:2511` (13.6 ms), `_getChildren three.webgpu.js:2033` (5.8 ms), `getChildren three.webgpu.js:1982` (4.7 ms), `build three.webgpu.js:9303` (4.6 ms) |
| 2 | +147.5 | **60.3 ms** | TimerFire | `it src/webgpu/post/post.ts:630` → `qe src/webgpu/post/post.ts:659` | `build three.webgpu.js:2511` (12.3 ms), `build three.webgpu.js:3115` (4.8 ms), `getChildren three.webgpu.js:1982` (4.6 ms), `_getChildren three.webgpu.js:2033` (4 ms) |
| 3 | +207.9 | **9916.6 ms** | FireAnimationFrame | `step src/core/loop.ts:92` → `t src/core/loop.ts:73` | `build three.webgpu.js:2511` (2416.3 ms), `(garbage collector)` (945.4 ms), `_getChildren three.webgpu.js:2033` (751.9 ms), `getChildren three.webgpu.js:1982` (532.4 ms) |
| 4 | +10125.1 | **64.3 ms** | TimerFire | `t src/webgpu/game/gamePipeline.ts:809` → `render src/webgpu/post/post.ts:1623` | `build three.webgpu.js:2511` (13 ms), `_getChildren three.webgpu.js:2033` (5.7 ms), `analyze three.webgpu.js:2396` (3.5 ms), `build three.webgpu.js:9303` (3.5 ms) |
| 5 | +10191.1 | **187.1 ms** | FireAnimationFrame | `step src/core/loop.ts:92` → `t src/core/loop.ts:73` | `build three.webgpu.js:2511` (31.1 ms), `(garbage collector)` (17.7 ms), `_getChildren three.webgpu.js:2033` (10.5 ms), `getChildren three.webgpu.js:1982` (8.2 ms) |
| 6 | +10422 | **975.1 ms** | TimerFire | `t src/webgpu/game/gamePipeline.ts:809` → `render src/webgpu/post/post.ts:1623` | `writeBuffer` (967.1 ms), `update three.webgpu.js:13712` (1.8 ms), `updateMatrixWorld three.core.js:13067` (1.2 ms), `l src/webgpu/game/gamePipeline.ts:954` (1.2 ms) |
| 7 | +11397.5 | **3306.3 ms** | TimerFire | `t src/webgpu/game/gamePipeline.ts:809` → `render src/webgpu/post/post.ts:1623` | `writeBuffer` (3303.8 ms), `updateMatrixWorld three.core.js:13067` (0.6 ms), `updateBinding three.webgpu.js:84857` (0.6 ms), `l src/webgpu/game/gamePipeline.ts:954` (0.6 ms) |
| 8 | +14705 | **261.9 ms** | TimerFire | `t src/webgpu/game/gamePipeline.ts:809` → `renderFrame src/webgpu/game/gamePipeline.ts:1087` | `writeBuffer` (252.1 ms), `l src/webgpu/game/gamePipeline.ts:954` (2.3 ms), `update three.webgpu.js:13712` (1.2 ms), `updateMatrixWorld three.core.js:13067` (1.2 ms) |
| 9 | +14979.3 | **165.3 ms** | TimerFire | `it src/webgpu/post/post.ts:630` → `qe src/webgpu/post/post.ts:659` | `writeBuffer` (162.5 ms), `(program)` (0.6 ms), `updateMatrixWorld three.core.js:13067` (0.6 ms), `update three.webgpu.js:13712` (0.6 ms) |
| 10 | +15195.6 | **129.5 ms** | TimerFire | `render src/webgpu/post/post.ts:1623` → `renderFrame src/webgpu/game/gamePipeline.ts:1087` | `writeBuffer` (88 ms), `createCommandEncoder` (39.1 ms), `(program)` (0.6 ms), `_update three.webgpu.js:33882` (0.6 ms) |
| 11 | +15329.1 | **128 ms** | TimerFire | `it src/webgpu/post/post.ts:630` → `qe src/webgpu/post/post.ts:659` | `writeBuffer` (125.4 ms), `(program)` (0.6 ms), `update three.webgpu.js:13712` (0.6 ms), `update three.webgpu.js:66245` (0.6 ms) |
| 12 | +15607 | **56.1 ms** | TimerFire | `render src/webgpu/post/post.ts:1623` → `renderFrame src/webgpu/game/gamePipeline.ts:1087` | `build three.webgpu.js:2511` (14.5 ms), `n three.webgpu.js:4339` (3.5 ms), `f src/webgpu/core/perfProbe.ts:115` (2.9 ms), `get value three.webgpu.js:13009` (2.5 ms) |
| 13 | +15697 | **110.8 ms** | FireAnimationFrame | `renderFrame src/webgpu/game/gamePipeline.ts:1087` → `render src/webgpu/game/gamePipeline.ts:1052` | `build three.webgpu.js:2511` (14.5 ms), `(garbage collector)` (8 ms), `(program)` (3.7 ms), `update three.webgpu.js:13712` (3.5 ms) |
| 14 | +16021.7 | **61.6 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `(anonymous) examples/curbside-city/main.ts:6773` | `build three.webgpu.js:2511` (16.9 ms), `analyze three.webgpu.js:2396` (4.7 ms), `getChildren three.webgpu.js:1982` (4.1 ms), `_getChildren three.webgpu.js:2033` (4.1 ms) |
| 15 | +16084.2 | **63.6 ms** | TimerFire *(post-done)* | `renderFrame src/webgpu/game/gamePipeline.ts:1087` → `render src/webgpu/game/gamePipeline.ts:1052` | `build three.webgpu.js:2511` (13.8 ms), `(garbage collector)` (13.6 ms), `n three.webgpu.js:4339` (2.3 ms), `analyze three.webgpu.js:2396` (2.3 ms) |
| 16 | +16148.9 | **588.7 ms** | TimerFire *(post-done)* | `l src/webgpu/game/gamePipeline.ts:954` → `render src/webgpu/post/post.ts:1623` | `build three.webgpu.js:2511` (145.7 ms), `_getChildren three.webgpu.js:2033` (56.1 ms), `(garbage collector)` (51.3 ms), `getChildren three.webgpu.js:1982` (37.2 ms) |
| 17 | +16787 | **57.9 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `build three.webgpu.js:2511` (11.8 ms), `_getChildren three.webgpu.js:2033` (4.7 ms), `build three.webgpu.js:9303` (4.7 ms), `build three.webgpu.js:3115` (4 ms) |
| 18 | +16844.9 | **61 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `build three.webgpu.js:2511` (12.3 ms), `build three.webgpu.js:3115` (5.9 ms), `getChildren three.webgpu.js:1982` (4.7 ms), `getDataFromNode three.webgpu.js:54613` (2.5 ms) |
| 19 | +16925.3 | **58.7 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `build three.webgpu.js:2511` (10.5 ms), `build three.webgpu.js:36322` (6.5 ms), `getChildren three.webgpu.js:1982` (4.7 ms), `build three.webgpu.js:9303` (4.1 ms) |
| 20 | +16988 | **58.7 ms** | TimerFire *(post-done)* | `l src/webgpu/game/gamePipeline.ts:954` → `render src/webgpu/post/post.ts:1623` | `build three.webgpu.js:2511` (15.2 ms), `analyze three.webgpu.js:2396` (5.8 ms), `build three.webgpu.js:9303` (4 ms), `build three.webgpu.js:3115` (3.4 ms) |
| 21 | +17063.4 | **57.9 ms** | TimerFire *(post-done)* | `l src/webgpu/game/gamePipeline.ts:954` → `render src/webgpu/post/post.ts:1623` | `build three.webgpu.js:2511` (19.4 ms), `_getChildren three.webgpu.js:2033` (3.7 ms), `build three.webgpu.js:9303` (3.5 ms), `analyze three.webgpu.js:2396` (3 ms) |
| 22 | +17125.3 | **58.4 ms** | TimerFire *(post-done)* | `render src/webgpu/post/post.ts:1623` → `renderFrame src/webgpu/game/gamePipeline.ts:1087` | `build three.webgpu.js:2511` (15 ms), `_getChildren three.webgpu.js:2033` (8.9 ms), `build three.webgpu.js:9303` (3.5 ms), `getNodeProperties three.webgpu.js:54663` (1.8 ms) |
| 23 | +17187.7 | **71.4 ms** | TimerFire *(post-done)* | `render src/webgpu/post/post.ts:1623` → `renderFrame src/webgpu/game/gamePipeline.ts:1087` | `(garbage collector)` (12.9 ms), `build three.webgpu.js:2511` (12.8 ms), `_getChildren three.webgpu.js:2033` (5.8 ms), `getChildren three.webgpu.js:1982` (4.1 ms) |
| 24 | +17263.2 | **57.3 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `build three.webgpu.js:2511` (9.6 ms), `_getChildren three.webgpu.js:2033` (6.9 ms), `getChildren three.webgpu.js:1982` (4.2 ms), `build three.webgpu.js:9303` (4.1 ms) |
| 25 | +17324.6 | **58.3 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `build three.webgpu.js:2511` (13.4 ms), `_getChildren three.webgpu.js:2033` (4.7 ms), `getChildren three.webgpu.js:1982` (3.5 ms), `getOutputNode three.webgpu.js:4568` (2.9 ms) |
| 26 | +17397.5 | **57.3 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `build three.webgpu.js:2511` (11.1 ms), `_getChildren three.webgpu.js:2033` (5.4 ms), `getChildren three.webgpu.js:1982` (5.3 ms), `build three.webgpu.js:9303` (5.2 ms) |
| 27 | +17458.8 | **58.6 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `build three.webgpu.js:2511` (14.6 ms), `build three.webgpu.js:9303` (4.7 ms), `_getChildren three.webgpu.js:2033` (2.9 ms), `getChildren three.webgpu.js:1982` (2.4 ms) |
| 28 | +17530.1 | **63.2 ms** | TimerFire *(post-done)* | `render src/webgpu/post/post.ts:1623` → `renderFrame src/webgpu/game/gamePipeline.ts:1087` | `build three.webgpu.js:2511` (13.6 ms), `build three.webgpu.js:36322` (5.2 ms), `getNodeType three.webgpu.js:2237` (3.8 ms), `_getChildren three.webgpu.js:2033` (3.3 ms) |
| 29 | +17597.4 | **62.9 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `build three.webgpu.js:2511` (11.7 ms), `_getChildren three.webgpu.js:2033` (4.1 ms), `build three.webgpu.js:3115` (4 ms), `build three.webgpu.js:9303` (4 ms) |
| 30 | +17670.3 | **59 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `build three.webgpu.js:2511` (12.2 ms), `build three.webgpu.js:9303` (4.6 ms), `build three.webgpu.js:36322` (4.1 ms), `analyze three.webgpu.js:2396` (2.9 ms) |
| 31 | +17733.3 | **59.1 ms** | TimerFire *(post-done)* | `render src/webgpu/post/post.ts:1623` → `renderFrame src/webgpu/game/gamePipeline.ts:1087` | `build three.webgpu.js:2511` (13.4 ms), `build three.webgpu.js:9303` (5.8 ms), `build three.webgpu.js:3115` (4.9 ms), `Ue three.webgpu.js:6630` (2.6 ms) |
| 32 | +17803.9 | **61.7 ms** | TimerFire *(post-done)* | `l src/webgpu/game/gamePipeline.ts:954` → `render src/webgpu/post/post.ts:1623` | `build three.webgpu.js:2511` (13.5 ms), `build three.webgpu.js:9303` (3.5 ms), `analyze three.webgpu.js:2396` (3 ms), `_getChildren three.webgpu.js:2033` (3 ms) |
| 33 | +17869.6 | **59.4 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `render src/webgpu/game/gamePipeline.ts:1052` | `build three.webgpu.js:2511` (16.3 ms), `build three.webgpu.js:3115` (2.9 ms), `analyze three.webgpu.js:2396` (2.4 ms), `_getChildren three.webgpu.js:2033` (2.3 ms) |
| 34 | +17933.1 | **71.2 ms** | TimerFire *(post-done)* | `renderFrame src/webgpu/game/gamePipeline.ts:1087` → `render src/webgpu/game/gamePipeline.ts:1052` | `build three.webgpu.js:2511` (13.5 ms), `(garbage collector)` (12.1 ms), `setup three.webgpu.js:2371` (4.9 ms), `getChildren three.webgpu.js:1982` (3.5 ms) |

### WebGL 2 (22 tasks: 7 during switch, 15 post-done)

| # | Start (`+ms`) | Duration | Phase | Top Engine Callers (`file:line`) | Top Self-Time Functions (`file:line`) |
|---:|---:|---:|---|---|---|
| 1 | +73.6 | **106.3 ms** | FireAnimationFrame | `step src/core/loop.ts:92` → `t src/core/loop.ts:73` | `getProgramParameter` (25.7 ms), `build three.webgpu.js:2511` (13.4 ms), `_getChildren three.webgpu.js:2033` (7.5 ms), `build three.webgpu.js:9303` (4.1 ms) |
| 2 | +221.8 | **12175.6 ms** | FireAnimationFrame | `step src/core/loop.ts:92` → `t src/core/loop.ts:73` | `build three.webgpu.js:2511` (2565.3 ms), `getProgramParameter` (1663.8 ms), `(garbage collector)` (889 ms), `_getChildren three.webgpu.js:2033` (790.2 ms) |
| 3 | +12440 | **583.1 ms** | FireAnimationFrame | `step src/core/loop.ts:92` → `t src/core/loop.ts:73` | `getProgramParameter` (375.4 ms), `build three.webgpu.js:2511` (36.9 ms), `(garbage collector)` (18.6 ms), `_getChildren three.webgpu.js:2033` (12.2 ms) |
| 4 | +13023.5 | **68.2 ms** | TimerFire | `t src/webgpu/game/gamePipeline.ts:809` → `render src/webgpu/post/post.ts:1623` | `build three.webgpu.js:2511` (14 ms), `getChildren three.webgpu.js:1982` (5.8 ms), `build three.webgpu.js:9303` (5.3 ms), `_getChildren three.webgpu.js:2033` (3.5 ms) |
| 5 | +13393.5 | **137.5 ms** | FireAnimationFrame | `renderFrame src/webgpu/game/gamePipeline.ts:1087` → `render src/webgpu/game/gamePipeline.ts:1052` | `getProgramParameter` (30.5 ms), `build three.webgpu.js:2511` (13.5 ms), `_getChildren three.webgpu.js:2033` (5.8 ms), `setSize three.webgpu.js:61546` (4.9 ms) |
| 6 | +13574.7 | **5190.4 ms** | FireAnimationFrame | `step src/core/loop.ts:92` → `t src/core/loop.ts:73` | `build three.webgpu.js:2511` (1102.6 ms), `getProgramParameter` (688 ms), `_getChildren three.webgpu.js:2033` (385.3 ms), `(garbage collector)` (382.1 ms) |
| 7 | +18765.8 | **91.8 ms** | FireAnimationFrame | `step src/core/loop.ts:92` → `t src/core/loop.ts:73` | `ft src/webgpu/sky/atmosphere.ts:166` (37.4 ms), `update src/webgpu/sky/atmosphere.ts:368` (31 ms), `(garbage collector)` (9.4 ms), `bt src/webgpu/sky/atmosphere.ts:147` (4.6 ms) |
| 8 | +18960.3 | **73.3 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `(anonymous) examples/curbside-city/main.ts:6773` | `getProgramParameter` (15.2 ms), `build three.webgpu.js:2511` (10.5 ms), `build three.webgpu.js:9303` (5.8 ms), `getUniformBlockIndex` (4.1 ms) |
| 9 | +19034.5 | **65.8 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `build three.webgpu.js:2511` (15.2 ms), `getProgramParameter` (4.9 ms), `build three.webgpu.js:9303` (4.1 ms), `_getChildren three.webgpu.js:2033` (2.9 ms) |
| 10 | +19101.3 | **65.2 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `build three.webgpu.js:2511` (11.7 ms), `getProgramParameter` (5.3 ms), `analyze three.webgpu.js:2396` (4.1 ms), `getChildren three.webgpu.js:1982` (4.1 ms) |
| 11 | +19209.6 | **65.7 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `build three.webgpu.js:2511` (14.5 ms), `_getChildren three.webgpu.js:2033` (5.8 ms), `getProgramParameter` (4.8 ms), `build three.webgpu.js:9303` (4.1 ms) |
| 12 | +19276 | **81.7 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `build three.webgpu.js:2511` (17 ms), `(garbage collector)` (11.3 ms), `getProgramParameter` (5.5 ms), `build three.webgpu.js:9303` (4.1 ms) |
| 13 | +19361.8 | **69.7 ms** | TimerFire *(post-done)* | `render src/webgpu/post/post.ts:1623` → `renderFrame src/webgpu/game/gamePipeline.ts:1087` | `build three.webgpu.js:2511` (14.5 ms), `getProgramParameter` (6.5 ms), `analyze three.webgpu.js:2396` (3.6 ms), `_getChildren three.webgpu.js:2033` (3.5 ms) |
| 14 | +19435.5 | **77.9 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `build three.webgpu.js:2511` (15.2 ms), `getProgramParameter` (13.8 ms), `build three.webgpu.js:9303` (4.1 ms), `getChildren three.webgpu.js:1982` (3.5 ms) |
| 15 | +19525.4 | **87 ms** | TimerFire *(post-done)* | `l src/webgpu/game/gamePipeline.ts:954` → `render src/webgpu/post/post.ts:1623` | `getProgramParameter` (17 ms), `build three.webgpu.js:2511` (14.7 ms), `getUniformBlockIndex` (6.4 ms), `_getChildren three.webgpu.js:2033` (3.8 ms) |
| 16 | +19841 | **58.2 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `build three.webgpu.js:2511` (11.8 ms), `getProgramParameter` (4.2 ms), `build three.webgpu.js:9303` (2.9 ms), `setup three.webgpu.js:2371` (2.4 ms) |
| 17 | +19964.4 | **55.4 ms** | TimerFire *(post-done)* | `l src/webgpu/game/gamePipeline.ts:954` → `render src/webgpu/post/post.ts:1623` | `getProgramParameter` (19.5 ms), `build three.webgpu.js:2511` (7.1 ms), `getUniformBlockIndex` (4.6 ms), `build three.webgpu.js:9303` (2.3 ms) |
| 18 | +20078.9 | **80.1 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `getProgramParameter` (17.1 ms), `build three.webgpu.js:2511` (14.1 ms), `getChildren three.webgpu.js:1982` (5.9 ms), `_getChildren three.webgpu.js:2033` (4.1 ms) |
| 19 | +20269.8 | **66.5 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `getProgramParameter` (13.5 ms), `build three.webgpu.js:2511` (8.3 ms), `_getChildren three.webgpu.js:2033` (3.5 ms), `build three.webgpu.js:3115` (2.9 ms) |
| 20 | +20393.2 | **71.9 ms** | TimerFire *(post-done)* | `render src/webgpu/post/post.ts:1623` → `renderFrame src/webgpu/game/gamePipeline.ts:1087` | `getProgramParameter` (13.5 ms), `build three.webgpu.js:2511` (8.8 ms), `getUniformBlockIndex` (6 ms), `build three.webgpu.js:36322` (2.4 ms) |
| 21 | +20469.1 | **66.4 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `getProgramParameter` (14.1 ms), `build three.webgpu.js:2511` (11.7 ms), `build three.webgpu.js:9303` (4.6 ms), `_getChildren three.webgpu.js:2033` (2.9 ms) |
| 22 | +20785 | **66 ms** | TimerFire *(post-done)* | `prewarm src/webgpu/game/gamePipeline.ts:691` → `l src/webgpu/game/gamePipeline.ts:954` | `build three.webgpu.js:2511` (11.7 ms), `getProgramParameter` (8.9 ms), `build three.webgpu.js:9303` (4.1 ms), `getChildren three.webgpu.js:1982` (2.9 ms) |
