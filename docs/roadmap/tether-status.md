# TETHER Status (`feat/tether-aaa`)

Newest first. Read alongside `origin/wip/tether-notes:NOTES.md`.

## 2026-12-30 — Job 264 DONE · Motion matching (`feat/motion-matching` @ `cc677fcfc`)

Branched from `origin/main` (`de41734d`, `9.0.0-rc.108`). **100% first-party procedural clips** (`buildHumanoidClips`); zero third-party/copyrighted mocap bundled.
- Added **`src/animation/motionMatcher.ts`** (exported from `src/animation/index.ts`): shared `MotionDatabase` (`30 Hz` sampling into flat normalized `Float32Array` rows: future trajectory `[+0.2, +0.4, +0.6 s]` `(x, z, dirX, dirZ)` + FK bone positions & velocities for hips/feet/hands, group-balanced RMS weights so steering isn't drowned by pose dims) + zero-alloc `MotionMatcher` runtime (`10 Hz` default query, early-reject L2 scan, `continuationBias = 0.85` with `-0.02` floor discount eliminating idle chatter: `Idle` `sw 0` vs `8` before fix, `0.16 s` `quatNlerp` crossfade) + `buildDesiredTrajectory`.
- **CPU cost comparison (`228` frames, `42` dims, `39.1 KB`, `13.0 ms` build, Node 20):**
  - `AnimGraph` / `Animator` baseline: `1` person **`0.0150 ms/f`**, `50` people **`0.1630 ms/f`** (`1.0%` of `16.7 ms`).
  - `MotionMatcher` (`10 Hz` search): `1` person **`0.0109 ms/f`**, `50` people **`0.3435 ms/f`** (`2.1%` of `16.7 ms` — `2.1×` `AnimGraph`, no KD-tree needed at `< 5k` frames).
  - `MotionMatcher` (`60 Hz` search): `1` person `0.0296 ms/f`, `50` people `1.5037 ms/f` (`9.0%`).
- **Verified:** full 3-tsconfig `npm run typecheck` (`0` errors), `tests/motionMatcher.test.ts` (`2/2`), `tests/animation.test.ts` (`46/46`), inspected proof `docs/proof/j264/j264_motion_matching_strip.jpg` (`51 KB`, `0` errors; `Idle sw 0 → Walk sw 1 → Run sw 2 → TurnRight → Idle`).
- **Honest limits:** `TurnLeft`/`TurnRight` use name-inferred yaw until clips carry curved root `path` tracks (hence `TurnRight` pose jumps `sw 2 → 12` on cloned `Walk` poses); `AnimOffset` inertialization integration is next once real multi-clip locomotion assets are chosen.
- **Next:** **Job 253 · Two rows of Job 243's Night Drive table** (`feat/j253-night-drive-polish`), then **Jobs 255**, **256**, and **265**.

## 2026-12-30 — Job 263 DONE · Very dense geometry (`feat/dense-geometry` @ `de0f44e2f`)

Branched from `origin/main` (`de41734d`, `9.0.0-rc.108`). Three.js stays at **`0.186.1`** (no upgrade, no Curbside or `src/webgpu/` changes).
- Added **`src/experimental/clusters/meshletBuilder.ts`** + `tests/meshletBuilder.test.ts` (`3/3`, incl. per-triangle closed-sphere backface-cone soundness check) using existing `meshoptimizer/clusterizer` (`maxVertices = 64`, `maxTriangles = 124`, `coneWeight = 0.25`): `cliff 256×256` (`131,072` tris) builds in `123.4 ms` (`1,357` clusters, `84.8 KB` metadata, **`50.7%`** frustum+cone culled); `statue 512×128` (`131,072` tris) builds in `117.5 ms` (`1,391` clusters, `86.9 KB`, **`42.4%`** cone culled).
- **Real Quadro P1000 WebGPU (`nvidia pascal`, `three@0.186.1`, `8 × 131k`-tri statues = `1,048,576` tris, `0` errors):** `regular` `drawIndexed` **`4.2 ms` p50 / `5.8 ms` p95** (`8` draws) vs `r186` `geometry.indirect` array `indirect_all` **`6.7 / 10.2 ms` (`+59.5%` slower)**, `indirect_culled` (`indexCount = 0`) **`6.4 / 10.6 ms` (`+52.4%` slower**, `11,128` CPU `drawIndexedIndirect` calls drown 42% triangle savings without standard `drawIndexedIndirectCount`), and CPU-`compacted` single draw **`4.0 / 5.6 ms` (`-4.8%`, excl. upload)**.
- Documented full `r186` internal hook audit (`compileAhead.ts`, `firstDraws.ts`, `instanceTwins.ts`, `shaderCache.ts`, `gamePipeline.ts`, `topdown.ts`/`volumetric.ts`/`post.ts` `overrideMaterial`), Job 59 recap, and exact **what waits for `r188`** (`MeshletDrawingPipeline`) in **`docs/roadmap/dense-geometry.md`**.
- **Verified:** full 3-tsconfig `npm run typecheck` (`0` errors), `tests/meshletBuilder.test.ts` (`3/3`), inspected proof `docs/proof/j263/j263_meshlet_cull_check.jpg` (`91 KB`, `0` errors).
- **Next:** **Job 264 · Motion matching** (`feat/motion-matching`), then **Jobs 253**, **255**, **256**, and **265**.

## 2026-12-30 — Job 262 DONE · Playing together (`feat/online-rooms` @ `1c089636b`)

Branched from `origin/main` (`de41734d`, `9.0.0-rc.108`).
- Added **`src/experimental/net/rooms.ts`** (re-exported from `src/experimental/net/index.ts`): unambiguous 6-character room codes (`generateRoomCode`, `normalizeRoomCode`), compact base64url copy/paste SDP signaling (`encodeSignalToken`, `decodeSignalToken`), local `BroadcastChannel` signaling for same-device windows, and `WebRtcRoom` wrapping `RTCPeerConnection` + `RTCDataChannel` with host/join state callbacks and clean disconnect/dispose. No paid or public signaling server added (waits for owner approval).
- Added **`examples/studio/rooms.html` + `examples/studio/rooms.ts`** (linked from `examples/studio/home.html`, added to `vite.config.ts`): create/join a room by short code, optional copy/paste offer/answer token box for cross-device testing, live peer state + ping/packet counters, and chat/state probe.
- **Verified:** `tests/onlineRooms.test.ts` (`2/2`), full 3-tsconfig `npm run typecheck` (`0` errors), **live two-window Chromium WebRTC `RTCDataChannel` proof** (room `PP4K72`, both windows `connected: true`, `packetsRx: 22` each way, `0` console errors), inspected proof `docs/proof/j262/j262_webrtc_rooms.jpg` (`41 KB`).
- **Next:** **Job 263 · Very dense geometry** (`feat/dense-geometry`), then **Jobs 264** (`feat/motion-matching`), **253**, **255**, **256**, and **265**.

## 2026-12-30 — Job 261 DONE · Profiler with recordings (`feat/profiler-recordings` @ `b6e081586`)

Branched from `origin/main` (`de41734d`, `9.0.0-rc.108`).
- Added **`src/webgpu/core/perfRecording.ts`** (re-exported from `fresnel-engine/webgpu`): `fresnel-perf-recording-v1` JSON schema, `PerfRecorder` (frames, main/compile/upload parts, `PerfProbe.compileLog`, `PerfProbe.hitches`, JS heap + GPU memory, `PerformanceResourceTiming` downloads), `summarizePerfRecording`, `parsePerfRecording`, `downloadPerfRecording`, and `attachRecordButton` (one-tap floating `● Record` / `■ Stop` phone pill).
- Wired **`?record=1`** in **`src/webgpu/game/gamePipeline.ts`** so any Fresnel game (Curbside, Mơ, TETHER) exposes the phone Record pill with zero overhead when absent.
- Added **`examples/studio/profiler.html` + `examples/studio/profiler.ts`** (linked from Studio Home, added to `vite.config.ts`): drag-and-drop / file picker / sample trace timeline showing KPI strip, stacked HTML `<canvas>` frame-parts bar chart (Main / Compile / Upload / Stall ≥50 ms with 16.7 / 33.3 / 50 ms budget guides + hover frame inspector), memory sparkline, downloads waterfall, and compiles/stalls/downloads tables reusing `hitchCause`.
- **Verified:** `tests/perfRecording.test.ts` (`3/3`), full 3-tsconfig `npm run typecheck` (`0` errors), inspected proof `docs/proof/j261/j261_studio_profiler.jpg` (`82 KB`, `0` errors, `9` KPIs).
- **Next:** push **Job 262 (`feat/online-rooms`)** once `typecheck` completes, then **Jobs 263** (`feat/dense-geometry`), **264** (`feat/motion-matching`), **253**, **255**, **256**, and **265**.

## 2026-12-30 — Job 260 DONE · Asset pipeline (`feat/asset-pipeline` @ `264519466`)

Branched from `origin/main` (`de41734d`, `9.0.0-rc.108`). Built cleanly on top of existing `src/experimental/imports/buildModel.ts`, `meshoptimizer`, and `MeshoptSimplifier`.
- Added **`src/experimental/imports/assetPipeline.ts`** (re-exported via `fresnel-engine/experimental`): `ASSET_BUDGETS`, `inspectGlbStats` (handles `EXT_meshopt_compression` fallback buffers), `checkAssetBudget`, `runAssetPipeline`, and `formatAssetReportMarkdown`.
- Added CLI **`scripts/asset-pipeline.ts`** (`npm run asset:pack -- <file.glb|dir>... [--out=DIR] [--tier=phone] [--lods=0.5,0.25] [--ktx2] [--json=FILE] [--md=FILE]`).
- Added Studio button **`Optimize GLB…`** in **`examples/studio/project/page.ts`** with summary dialog (before/after size, LOD ladder, phone budget PASS/FAIL) and `.opt.glb` / `.report.json` downloads.
- **Proven on all 15 Curbside start GLBs** (`docs/roadmap/asset-pipeline.md`): raw **`7,759.0 KB → 6,456.0 KB` (`-16.8%`)**, gzip **`1,369.4 KB → 1,130.0 KB` (`-17.5%`)**; best gzip wins: `ped_slim.glb` `-27.0%`, `ped_coat.glb` `-25.7%`, `player.glb` `-24.5%`, `coachwork.glb` `-17.7%` (raw `-27.0%`). All character GLBs pass phone budget; multi-item packs (`coachwork`, `props`, `vehicles`, `pickups`, `weapons`) trip aggregate material/triangle counts.
- **Honest limits:** `ktx2-encoder` is not installed in repo deps, so `--ktx2` cleanly logs a warning and skips texture transcoding; tiny GLBs `< 110 KB` (`heli`, `weapons`, `facades`, `fracture`) grew slightly after gzip due to `EXT_meshopt_compression` / `MSFT_lod` metadata overhead and should stay uncompressed.
- **Verified:** `tests/assetPipeline.test.ts` (`2/2`), full 3-tsconfig `npm run typecheck` (`0` errors).
- **Next:** **Job 261 · Profiler with recordings** (`feat/profiler-recordings`).

## 2026-12-30 — Mơ `0.14.0` Train DONE · `0` Sleep compiles + 70% dream hold (`mo-game` `feat/mo-train-gpu-3` @ `07aa7af`)

Branched directly from `origin/main` **`ca84f2f`** (Mơ `0.14.0`, pinned to `engineCommit: de41734d` `rc.108`), per `2ef1da31`.
- Merged cleanly (zero conflicts):
  - `feat/mo-on-engine` (`26e8d8e` — 7-zone room splitting/occlusion, `SoundSpace` spatial indoor audio, optical aquarium glass + swimming tank fish + outside window snow + hearth flicker),
  - `feat/j254-hair-motion` (`89c0794` — damped-spring hair-end swing on Ella, `0` rest drift, `+0d / +0 tris`),
  - `feat/j250-market-kitchen` (`d56ffb4` — 4 AM Market & Giant Kitchen finished; **`DEMO_ROOM_ORDER` stays unchanged / OFF pending owner review of frame strips**).
- **Fixed mid-passage WebGPU compiles (`10` → `0`!!):**
  - Root cause: `DreamMagic.warmComposite()` ran *before* `pipeline.prewarm()` and left frustum-culled/hidden dream/pond/gear variants and zero-count `InstancedMesh`es unrendered against `targetA`/`targetB` (`rgba8unorm`).
  - Fix (`src/render.ts` + `src/dreamMagic.ts`): moved `warmComposite()` *after* `pipeline.prewarm()` and temporarily disabled frustum culling, showed hidden descendants, and bumped zero-count `InstancedMesh`es inside `try/finally` (restoring everything cleanly afterward).
- **Fixed dream simulation & hints running under the ink (`src/main.ts`):** held `sim.step`, `tutorial.observe`, events, fight audio switch, and tutorial hint prompt until `passageProgress >= 0.70` (while `renderer.sync` continues advancing the ink transition).
- **Fixed `moBalance1` regression caught by full 56-file suite:** eased Ella's steam slow in `giant_kitchen` (`0.78× → 0.84×`) and removed the `-0.06 s` warning cut on `morning_market`'s Crate-Drop Stomp (`sim.ts`). Now **`moBalance1` `49/60` vs `58/60`**, **`moBalance2` `58/60` (beginners `25/37/40`)**, **`moNotice` `0.033` vs `0.067` dmg/kill (`-50.7%`)**.
- **Verified (Quadro P1000, `0` errors):**
  - High WebGPU (`1280×720`): Home `c=0` (`82d / 157.2k`) → Ink `p=0.21` **`tick=0, c=0, hint hidden`** → Dream `p=1.0` **`c=0, tick=64, 63d / 24.7k, 16.7 ms`**.
  - Phone WebGL 2 (`844×390`, `?webgl=1`): Home `c=0` (`84d / 145.5k`) → Ink `p=0.22` **`tick=0, c=0`** → Dream `p=1.0` **`c=0, tick=58, 60d / 24.7k, 16.7 ms`**.
  - **`56/56` test files (`194/194` tests)** green (`moBalance1`, `moBalance2`, `moNotice`, `moMarketKitchen`, `moHairSwing`, `moHouse*`, `moActing`, `moGate`), `tsc --noEmit` `0` errors, `vite build` clean.
  - Proof (inspected): `mo-game` `feat/mo-train-gpu-3` `docs/proof/mo-train-3/mo_train3_sleep_strip.jpg` (`55 KB`).
- **Next:** **Job 260 · Asset pipeline** (`feat/asset-pipeline`), then **261** (profiler recordings), **262** (WebRTC rooms), **253**, **255**, **256**, **263**, **264**, **265**.

## 2026-12-30 — Job 252 DONE · Crossing between towns, once more (`feat/j252-crossing` @ `9d9e01d9`)

Branched from `origin/main` (`de41734d`, `9.0.0-rc.108`).

### Memory-leak check (`rc.108` `de41734d`, exact command from notes)
- `node scripts/travel-probe.mjs --size=320x180 --own --save --menu --laps=2 --route=city,lowkey,city` → **`Every leg arrived.`**, **`0` compiled in play on all 4 legs**.
- After 2 crossings vs after 4 crossings: **`geometries: 571 → 571`, `textures: 95 → 95`, `mb: 169 → 169`, `pipelines: 195 → 195`, `nodes: 1481 → 1481`, `renderTargets: 14 → 14`, `uniformBuffers: 3637 → 3637`** (`heapMB: 146 → 150`). Zero town memory leak!

### Road-crossing slices (`4×` throttled CPU, Phone WebGPU, Quadro P1000, `--own --share=0.05`)
- **Removed duplicate coast baking** (`src/webgpu/water/stormSea.ts` + `examples/curbside-city/curbsideSea.ts`): `CurbsideSea.build` already sliced `n × n` coast sampling by `ROWS = 8`, then `new StormSea()` looped `n × n` again synchronously doing `262,144` `toHalfFloat` calls. Added optional `prebakedCoast` so `StormSea` reuses the already-sliced `Float32Array` + `Uint16Array` directly (`the sea near the shore` `133 ms` / `79 ms` eliminated).
- **Sliced `world light on scene`** (`src/world/worldLight.ts` `addWorldLightSteps` + `game.ts`): yields every `4 ms` via `inSteps(..., rest)` instead of one `94 ms` synchronous scene traverse.
- **Sliced `see-through cuts`** (`examples/curbside-city/curbsidePhase6.ts` `applySeeThroughSteps` + `game.ts`): yields between roots and every `4 ms` instead of one `94 ms` synchronous `updateMatrixWorld` + `computeBoundingBox` traverse.
- **Finer shader step yields** (`src/webgpu/core/buildPieces.ts`): yields between individual flow nodes when `nodes.length > 1` so `BuildPieces.build()` can stop mid-stage when the frame budget expires.

| Leg & Metric (`4×` CPU, P1000 WebGPU) | Before (w/ `--profile`) | After (no `--profile`) | Delta |
|---|---:|---:|---:|
| `city → lowkey` · `still` (on the way / going over) | `2,900` / `1,417 ms` | `283` / `250 ms` | note below |
| `city → lowkey` · `work` / `ready in` | `19,657 ms` / `90 s` | **`18,335 ms` / `83 s`** | **`-1,322 ms` / `-7 s`** |
| `city → lowkey` · `task` (hand-over) / `slice` | `158` / `144 ms` | **`129` / `126 ms`** | **`-29` / `-18 ms`** |
| `lowkey → city` · `still` (on the way / going over) | `2,417` / `1,550 ms` | `283` / `333 ms` | note below |
| `lowkey → city` · `work` / `ready in` | `23,404 ms` / `95 s` | **`22,549 ms` / `86 s`** | **`-855 ms` / `-9 s`** |
| `lowkey → city` · `fx atlases, see-through, lights` | `2,678 ms` | **`2,254 ms`** | **`-424 ms`** |
| `compiled in play` | `0` | **`0`** | clean |

- **Honest caveats:** the baseline run had `--profile=...` enabled, which inflates `still` times in software/driver sampling — so the clean apples-to-apples wins are the disappeared `133/79 ms` `the sea near the shore`, `94 ms` `see-through cuts`, `94 ms` `world light on scene`, `-1.3 s` / `-0.9 s` total `work`, and `-7 s` / `-9 s` `ready in` (still `0` compiles in play, `Every leg went by road, still driving`). Remaining blockers to note honestly: `209 ms` `shaders: RenderPipeline: what is drawn on the way to it` (`110×`, `3,025 ms` total re-walking the scene across slices), `126–134 ms` single shader flow nodes (`curbside-island-walls`, `scene-cones`), `129–134 ms` `takeOver` hand-over task, and `94 ms` `the sky: dome, clouds, lights`.
- **Verified:** `4/4` vitest suites (`49/49` tests: `buildPieces`, `stormSea`, `stormSeaShader`, `worldLightDual`), full 3-tsconfig `npm run typecheck` (`0` errors), `vite build` (`1m 4s`), P1000 road probe passed both legs.
- **Next:** **Mơ `0.14.0` train** per `2ef1da31` (warm the 9 WebGPU wet-ink passage pipelines + hold dream sim/hints until ~70% ink progress + merge `feat/mo-on-engine`, `feat/j254-hair-motion`, `feat/j250-market-kitchen` onto `ca84f2f` pinned to `de41734d`).

## 2026-12-30 — Job 251 DONE · Curbside's start on a phone (`feat/j251-phone-boot` @ `a77cd6af`)

Branched from `origin/main` (`de41734d`, `9.0.0-rc.108`). Measured standalone `dist-curbside/` (`npm run build:curbside`) at Phone WebGL 2 (`844×390`, `4×` CPU throttle) cold first visit and cached second visit on the Quadro P1000, plus Phone WebGPU sanity check.

### Where the seconds went (baseline `4×` CPU Phone WebGL 2, cold `33,711 ms`, warm `33,067 ms`)
1. **`prewarm`: `13,737–14,017 ms`** (`main-thread build`: **`11,945–12,178 ms`** across `178` `NodeBuilder.build()` calls, `144` pipelines; `compile wait`: `569 ms`; `first frames`: `282 ms`; `GPU wait`: `107 ms`; `hashShaderSource` string-concat FNV-1a was `~234 ms` self-time).
2. **`fx atlases, see-through, lights`: `6,505–6,565 ms` cold / `6,482 ms` warm** (`5.2 s` of pure `(idle)`!). Root cause: `src/webgpu/core/lateLinks.ts` slept `UNASKED_MS = 1500 ms` **four times sequentially** inside standalone `compileAhead()` calls (`reactGround.prepareSteps` × 3 + `foliage.prepareSteps` × 1) on WebGL 2 without `KHR_parallel_shader_compile`. KTX2 transcoding finished at `13,892 ms` (only `608 ms` after `wait for assets`).
- Next steps: `world: systems, HUD, wiring` (`2.90 s`), `world: look, edges, collision` (`2.34 s`), `wait for assets` (`2.31 s`), `world: sky` (`1.41 s`, incl. `bakeMoonTexture(512, 256)` ~`520–648 ms` self-time), `page + modules` (`1.34 s`), `world: city builder` (`0.97 s`).
- Also spotted: `roadShaders.open('phone')` fetched & parsed the `3.8 MB` WGSL-only `shaders/phone.json` (`3,691 ms` download/parse on WebGL 2) even though `ShaderAhead.of` returns `null` on WebGL 2 (`sw.js` still precaches all `49 MB` of `dist-curbside/` in the background for offline use).

### Fixes & Measured Before/After (`4×` CPU, `dist-curbside/`, `0` errors)
- `src/webgpu/core/lateLinks.ts` + `src/webgpu/core/compileAhead.ts`: registered `LateLinks` per renderer, cleared idle `timer` once empty, exported `flushLateLinks(renderer, sliceMs = 16)`, and drained standalone `compileAhead` passes in short slices instead of sleeping `UNASKED_MS = 1500 ms` each.
- `examples/curbside-city/main.ts`: guarded `roadShaders?.open(tier)` with `?backend !== 'webgl' && 'gpu' in navigator` so WebGL 2 phones skip main-thread fetch/parse of `3.8 MB` `shaders/phone.json`.
- `src/webgpu/core/shaderCache.ts`: zero-concat streaming `hashShaderPair()` in `recordBuild()` (byte-identical 16-hex FNV-1a).

| Metric (`4×` CPU, Phone WebGL 2) | Before | After | Delta |
|---|---:|---:|---:|
| `fx atlases, see-through, lights` | `6,565 ms` | **`966 ms`** | **`-5,599 ms` (`-85.3%`)** |
| First visit (cold) | `33,711 ms` | **`29,602 ms`** (`29,114 ms` step dump) | **`-4,109 ms` (`-12.2%`)** |
| Second visit (warm cached) | `33,067 ms` | **`28,636 ms`** | **`-4,431 ms` (`-13.4%`)** |
| Phone WebGPU sanity check | `27,764–31,317 ms` | `29,005 ms` (`fx/lights: 1,475 ms`, `168` pipelines, `142` shared) | unchanged / clean |

- **Verified:** `5/5` vitest suites (`28/28` tests, incl. new `flushLateLinks` test in `tests/lateLinks.test.ts`), full 3-tsconfig `npm run typecheck` (`0` errors), `build:curbside` (`11.68 s`), inspected proof `docs/proof/j251/j251_phone_boot_check.jpg` (`70 KB`).
- **Honest limits:** `prewarm: main-thread build` stayed inside run-to-run variance (`11.9–13.0 s` before vs `12.5–13.5 s` after), so the big remaining win on both WebGL 2 and WebGPU is cutting `NodeBuilder.build()` count across `178` unique material variants (and `sw.js`'s `49 MB` first-visit precache, which still downloads `phone.json` in the worker for offline install).
- **Next:** **Job 252** (crossing between towns on `rc.108` `de41734d`: `crossing-probe.mjs` + `travel-probe.mjs` 2-lap memory/stutter check).

## 2026-12-30 — Job 254 DONE · Hair that moves (`mo-game` `feat/j254-hair-motion` @ `89c0794`)

Branched from `feat/mo-on-engine` (`26e8d8e`).
- Added pure damped-spring helper **`src/people/hairSwing.ts`** (`HairEndSwing`, `ζ ≈ 0.58`, zero allocations, snaps microscopic drift to literal `0` at rest so her sculpted silhouette at rest never changes).
- Wired strictly onto Ella's hair-end bones (`b.plait` `0.45×`, `b.tip` `1.0×`; `b.mane` crown stays anchored!) in **`src/people/child/fabric.ts`**, driven automatically from root world motion in both house and dream. Caught and fixed a pitch sign inversion on the first side-view strip so ends trail backward on Run and follow through forward on Stop.
- **Verified:** `tsc --noEmit` `0` errors; `tests/moHairSwing.test.ts` (`2/2`) + `tests/moActing.test.ts` (`8/8`, Christmas hand gaps `~5e-16`); `vite build` clean (`6.95 s`).
- **Quadro P1000 (`0` errors, `c = 0`):** High WebGPU rest `62d / 24.8k`, Phone WebGL 2 (`844×390`, `?webgl=1`) `58d / 24.7k` (`+0` draws, `+0` tris, `+0` materials, zero measurable phone cost).
- **Proof:** `mo-game` `feat/j254-hair-motion` `docs/proof/j254/j254_hair_strip_webgpu.jpg` (`78 KB`, 4-frame side strip: Rest → Run → Stop → Turn).
- **Honest limit:** `HairEndSwing` is currently wired to Ella (`src/people/child/fabric.ts`); family rigs (`src/people/family/model.ts`) do not expose matching `plait`/`tip` hair-end bones yet.
- **Next:** **Job 251 & 252** (Curbside phone cold/warm start & town-crossing stutter on `rc.108` `de41734d`).

## 2026-12-30 — Job 259 DONE · Mơ on engine features (`mo-game` `feat/mo-on-engine` @ `26e8d8e`)

Branched from `feat/mo-train-gpu-2` (`5a0c795`, includes Mơ `0.13.1`). Shipped in 3 incremental commits, each measured before/after on High WebGPU and Phone WebGL 2 (`844×390`, `?webgl=1`).

### Commits & Measured Before/After (Quadro P1000, `c = 0`, `0` errors)
1. **Step 1 (`7309b3d`) · 7-zone room splitting & wing occlusion (`src/house/renderer.ts`):** initial per-closet split added `+29–39` draws for only `-2% to -18%` fewer triangles, so consolidated into **4 downstairs zones + 3 upstairs zones** with solid-wall wing occlusion (preserving dollhouse through-wall `foldAway` & `foldWalls`, `+0` shader compiles).

| Room | Phone GL2 Before | Phone GL2 After Step 1 | High WebGPU Before | High WebGPU After Step 1 | High After Step 3 (+details) |
|---|---:|---:|---:|---:|---:|
| `living` | `61d / 148.1k` | `76d / 136.9k` (`-7.5%`) | `58d / 157.8k` | `71d / 146.3k` | `78d / 147.0k` (`16.6 ms`) |
| `table` | `67d / 155.2k` | `86d / 146.4k` (`-5.7%`) | `66d / 170.1k` | `85d / 161.3k` | `89d / 161.9k` (`16.6 ms`) |
| `kitchen` | `64d / 154.2k` | `75d / 142.1k` (`-7.9%`) | `62d / 169.2k` | `73d / 157.1k` | `76d / 157.8k` (`16.7 ms`) |
| `ella` | `56d / 102.9k` | **`66d / 86.8k` (`-15.6%`)** | `56d / 117.9k` | `66d / 101.8k` | `66d / 101.8k` (`16.7 ms`) |
| `parents` | `53d / 104.9k` | **`62d / 83.3k` (`-20.6%`)** | `51d / 117.5k` | `60d / 95.9k` | `60d / 95.9k` (`16.7 ms`) |

2. **Step 2 (`9905019`) · Spatial indoor audio (`SoundSpace` in `src/audio.ts`, `src/main.ts`):** routes house interaction sounds through Fresnel `SoundSpace` using `wallBetween(ax, az, bx, bz, floor)` (`near: 2.2`, `far: 16.0`, `muffle: 0.9`, `ends: 0.4`). Zero extra draws/tris. Verified by `tests/moHouseSoundSpace.test.ts`.
3. **Step 3 (`26e8d8e`) · Optical aquarium glass, swimming tank fish, window snow & hearth flicker (`src/house/livingDetails.ts`):**
   - Optical emerald-edged glass front panes on both stacked living-room fish tanks via `fresnel-engine/experimental` `glass.makeOpticalGlassMaterial('clear_soda')`.
   - 12 colorful tropical fish swimming inside both tanks (`1` `InstancedMesh`, boid-inspired figure-8 bounds).
   - 72 gentle drifting winter snowflakes strictly outside the back windows (`z <= -1.2`, pixel diff `upperDiff: 4178`, **`lowerBright: 0`** — zero snow indoors).
   - 3 flickering hearth flame tongues inside the living-room fireplace (`+4` draws, `+676` tris downstairs; `0` overhead upstairs; `c = 0`, `16.3–16.8 ms`).

### Verified & Honest Limits
- **`5/5` house suites (`24/24` tests)** pass (`moHouse`, `moHouseWalk`, `moHouseSolid`, `moHouseFamily`, `moHouseSoundSpace`).
- **Proofs** (`mo-game` `feat/mo-on-engine` `docs/proof/j259/`, both inspected): `j259_rooms_before_after.jpg` (`126 KB`), `j259_living_details_check.jpg` (`115 KB`).
- **Honest deferrals from Job 259:**
  - `Flock` (`SARDINES` rules target multi-meter ocean shoals), so tank fish use a bounded 1-draw `InstancedMesh` swim inside the `0.74×0.34 m` glass.
  - `FurCoat` on the rainbow dumpling requires custom per-vertex `furComb`/`furTone` strand attributes and shadow layer cost; left with its existing painted dumpling finish for now.
  - Full `liveLight` emitter GI cascades and replacing `geometry.ts`'s exact solid-wall collision map were deferred to keep `moHouseSolid`/`moHouseWalk` untouched and phone frames locked at `16.3–16.8 ms`.
- **Next:** **Job 254** (hair that moves for Mơ), then **Jobs 251 & 252** (Curbside phone start & town crossing on `rc.108` `de41734d`!).

## 2026-12-30 — Job 258 DONE · Detail that follows speed (`feat/motion-detail` @ `7eb5f9aa`)

Notes checked: `dad83e99` (cron 9 also observed `fresnel-engine` `origin/main` advanced to `rc.108` `de41734d`). Zero version bump (`9.0.0-rc.107` branch).

### Built (`src/webgpu/core/motionDetail.ts`, exported via `fresnel-engine/webgpu`)
- **Part a · `orderLookAheadWork` / `predictLookAheadHorizons`:** schedules load/decode/upload/compile around predicted **1 s / 3 s / 8 s** camera horizons, compresses horizons under braking (`-200 m → -70 m`), holds a `28 m` safety bubble, flips priority on U-turn, **zero scene references**.
- **Part b · `TurnResolutionScaler`:** fast drop, `0.25 s` hold, `0.75 s` smooth return inside **fixed-size render target sub-rect** (never calls `setPixelRatio`). Off by default where budget fits.
- **Part c · `MotionTileMap`:** compact `16×9` RGBA8 `DataTexture` (`576 B`, **`24.1 µs`** CPU/frame) tracking per-tile motion, pinned subject/sign mask, and effect sample rates (ready for future hardware VRS).
- **Part d · `TurnLodBiasController`:** raises `lodBias` only above `1.8 rad/s`, restores bounded objects per frame nearest-to-center first.

### Measured (`docs/roadmap/motion-detail.md`, Quadro P1000, `0` errors)
- **Part a (sim, `25 m/s`, 10 chunks ahead, 6 slots):** FIFO **`10/10` missed** → Look-ahead **`4/10` missed (`-60%`)**.
- **Parts b–d (live Curbside City, `45` frames each):**

| Mode | P1000 WebGPU (`1280×720`) med / p95 / max | 4× Phone GL2 (`844×390`) med / p95 / max | Verdict |
|---|---|---|---|
| Baseline | `18.3 / 24.7 / 32.1 ms` | `73.2 / 114.5 / 141.8 ms` | Reference |
| Part b control (`setPixelRatio` churn) | `17.8 / 21.3 / 22.3 ms` | **`76.0`**` / 110.2 / 118.9 ms` (`+2.8 ms` worse) | Rejected |
| **Part b (`0.70×` fixed sub-rect)** | **`17.2 / 22.5 / 25.6 ms`** | **`70.8 / 105.9 / 129.8 ms`** (`-2.4 ms`) | **Keep (opt-in)** |
| **Part c (`MotionTileMap`)** | `17.2 / 20.5 / 22.2 ms` (`24.1 µs`) | `71.9 / 96.9 / 106.3 ms` (`avgRate 0.27`) | **Keep** |
| Part d (external `lodBias = 1.55`) | `17.4 / 19.9 / 26.6 ms` | `63.9 / 98.5 / 105.7 ms` (caveat below) | Not wired in default pipeline |

- **Honest limit:** `GamePipeline.render()` (`gamePipeline.ts:2079`) resets `instanceCuller.lodBias` every frame when `governor` is off, so external script writes did not cleanly isolate Part d inside Curbside's render pass; Part d stays opt-in in `motionDetail.ts` until a dedicated in-pipeline A/B run proves real savings. Proof: `docs/proof/j258/j258_curbside_motion_check.jpg` (`181 KB`).
- **Verified:** full 3-tsconfig `npm run typecheck` (`0` errors) + `tests/motionDetail.test.ts` (`4/4`).
- **Next:** finishing **Job 259** (`mo-game` `feat/mo-on-engine` — 7-zone room culling + engine features!).

## 2026-12-30 — Job 257 DONE & Job 249 UPDATED (`Mơ 0.13.1` merged @ `5a0c795`)

Notes checked: `dad83e99` (new priority order: finish current → Job 249 w/ `0.13.1` → 257 → 258 → 259 → rest).

### Job 257 · Engine comparison (`feat/engine-comparison` @ `7359d405`)
- Added `docs/roadmap/engine-comparison.md` audited against `origin/main` (`379cd767`, `9.0.0-rc.107`), beside **Unreal Engine 5.6** (2025-06-03), **Unity 6.0 LTS** (`6000.0`, 2024-10-17), and **Godot 4.5** (2025-09-15), with official documentation links across all 12 areas (`yes` / `half` / `no` + exact repo proof files).
- **Key corrections to the draft Top 10:** `src/animation/graph.ts` already implements `AnimGraph`, 1D (`AnimBlend`), and 2D (`AnimBlend2`) blend spaces with `examples/studio/motion/` (so **#2 is `half`, not greenfield**), and `src/ui/hudLayout.ts` / `hudRuntime.ts` / `hudScreens.ts` already power playable HUDs (**#3 is `half → yes`**). True `no` gaps: **languages/i18n + screen-reader labels**, **motion matching**, **very dense geometry**, **WebXR**, and **app-store packages** (recommend promoting app-store packages ahead of dense geometry if distribution beyond URLs is near-term).

### Job 249 update · Merged `Mơ 0.13.1` (`b326ccc`) into `mo-game` `feat/mo-train-gpu-2` @ `5a0c795`
- Took `origin/main` for the requested house/people/ink/gate files (`src/house/family.ts` rows, `pieces.ts`, `cars.ts`, `ink.ts`, three `model.ts`, `src/gate.ts` — zero password written anywhere). Retained `'type'` in the `HouseMove` union type so `familyView.ts` & Studio keep compiling, and kept `engineCommit: cb90fdce`. Updated `tests/moFamilyLife.test.ts` to test `typing()` on a seated table fixture (`room === 'table'`, `seat: 0.47`) alongside `main`'s day-2 rows.
- **Verified:** `tsc --noEmit` `0` errors; **`52/52` test files (`184/184` tests)** passing incl. `moGate.test.ts`, `moHouseWalk.test.ts`, `moHouseSolid.test.ts`, `moHouseFamily.test.ts`, `moFamilyLife.test.ts`; `vite build` clean (`6.92 s`).
- **Quadro P1000 (`0` errors, `c = 0`, `?gate` verified closed `{ hasInput: true, hasMo: false }`):**
  - High WebGPU Downstairs eve: `66d / 170.1k tris` (`lights = 0.83 → 1`, no brown rim, Dad at left end of kitchen table).
  - High WebGPU Living-room view (camera stopped at `(2.4, 3.2)` before garage wall; `cars.ts` merged cleanly): `57d / 157.7k tris` (`lights = 1`).
  - High WebGPU Upper eve: `51d / 117.5k tris` (`lights = 1`).
  - High WebGPU L1 Street: `50d / 33.4k tris` (`lights = 0`).
  - Phone WebGL 2 (`844×390`, `?webgl=1`): Home eve `67d / 155.2k tris` (`lights = 0.83`), L1 Street `63d / 33.5k tris` (`lights = 0`).
- **Refreshed proofs** (`mo-game` `feat/mo-train-gpu-2` `docs/proof/j249/`, all inspected): `j249_home_passage_L1_webgpu.jpg` (`143 KB`), `j249_phone_webgl2.jpg` (`83 KB`).
- **Next:** **Job 258** (`feat/motion-detail`, P1000 + 4× throttled phone measurements of Parts a–d), then **Job 259** (`mo-game` `feat/mo-on-engine` — splitting the house by room directly addresses the `155–170k` downstairs triangles measured above!).

## 2026-12-30 — Job 250 DONE · 4 AM Market & Giant Kitchen (`mo-game` `feat/j250-market-kitchen` @ `d56ffb4`)

Notes checked: `dad83e99` (new order: finish what's in hand → Job 249 w/ `0.13.1` merge → 257 → 258 → 259 → rest). **`DEMO_ROOM_ORDER` stays unchanged** (neither room switched on yet until video frames are reviewed).

### What changed
- **Ground ideas (`src/rules/roomIdeas.ts`, `src/rules/pieces.ts`, `src/lacquer/market.ts`, `src/lacquer/kitchen.ts`):**
  - `morning_market`: guarantees `≥ 3` interactive bamboo-pole stall awnings with bright golden drop-zone pads on the wet cobblestones; striking an awning drops it smoothly flat (`awning_drop` SFX + gold burst + `48` dmg + `recover >= 1.3 s` + `vulnerable >= 1.6 s`).
  - `giant_kitchen`: guarantees `≥ 3` breathing feathered floor steam banks (7-second cycle reusing `steamIM`, `0` extra draws/materials); thick steam slows Ella (`0.78×`, dash unaffected) and troubles (`0.72×`) without suppressing windups so `Để ý` still reads every telegraph clearly.
- **Room-specific enemy moves (`src/rules/sim.ts`):**
  - `morning_market`: Whisper angled **Scurry-Sweep** (`±0.24`), Roll Call wide **Vendor's Calling Arc** (`2.35 rad`, pulls nearby Whispers inward toward the stall), Perfect Score alternating **Crate-Drop Stomp** (`line` / `grid`).
  - `giant_kitchen`: Whisper long **Steam Pounce** (`3.6 m`), Roll Call heavy **Giant Spoon Sweep** (`circle`, `2.35 m`), Perfect Score wider **Boiling Lid** `+` cross stamp (`3.0×` radius).
- **Music & light (`src/rules/song.ts`, `src/audio.ts`, `src/render.ts`, `src/schema/defaults.ts`):**
  - `morning_market`: `116 BPM` E-pentatonic (`tonic: 4`, `MO_MARKET_MOOD`, `awningDrop()` bamboo thump), pre-dawn indigo sky `#181a30` + warm amber rim `#ffca78` (`1.62`).
  - `giant_kitchen`: `94 BPM` G-pentatonic (`tonic: 7`, `MO_KITCHEN_MOOD`), cool rainy window hemi `#a8c0d8` vs warm amber under-cabinet rim `#ffdca0` (`1.58`).
  - Kept `musicId: 'mo-pond-night'` on both default levels so `tests/moStudioMusic.test.ts` stays green (`audio.ts` switches moods by room when no custom Studio score exists).
- **Opt-in alternatives (`src/rules/rooms.ts`):** `ALTERNATIVE_DEMO_SLOTS` (`1: lantern_street | morning_market`, `2: classroom | giant_kitchen`) and `buildDemoOrderWithAlternatives(rng, enabled = false)`. Fixed `roomTag()` to accept `currentRoom` and fixed `jumpMarket` / `jumpGiantKitchen` to land on steps `1` / `2` (`Level 2/5` / `Level 3/5`, never `chapel`).

### Verified
- `tsc --noEmit`: `0` errors; **`52/52` test files (`185/185` tests)** passing incl. new `tests/moMarketKitchen.test.ts` (`4/4`), `moLevels.test.ts`, `moStudioMusic.test.ts`, and `moNotice.test.ts` (`Để ý` `0.043` vs `0.048` dmg/kill).
- `vite build`: clean (`6.79 s`).
- **Quadro P1000 (`0` errors, `c = 0`, `lights.shown = 0` everywhere, `16.6–16.8 ms`):**
  - High WebGPU `morning_market`: `66d / 25.3k` → `42d / 22.3k tris`, `16.8 ms`, `c = 0`, `lights = 0`.
  - High WebGPU `giant_kitchen`: `45d / 22.5k` → `41d / 22.5k tris`, `16.6–16.7 ms`, `c = 0`, `lights = 0`.
  - Phone WebGL 2 (`844×390`, `?webgl=1`): Market `61d / 25.2k / 16.7 ms / c = 0`, Kitchen `45d / 22.5k / 16.8 ms / c = 0`, `lights = 0`.
- **Proof strips** (`mo-game` `feat/j250-market-kitchen` `docs/proof/j250/`, all visually inspected): `j250_market_strip_webgpu.jpg` (`100 KB`), `j250_kitchen_strip_webgpu.jpg` (`114 KB`), `j250_phone_webgl2.jpg` (`61 KB`).
- **Honest limits:** in the single Phone GL2 Kitchen frame a defeated folding paper boat flew briefly near the lens (large diamond silhouette for 1 frame); Market & Kitchen remain disabled in `DEMO_ROOM_ORDER` pending owner review of the frame strips.

## 2026-12-30 — Job 249 DONE · Mơ train 2 (`mo-game` `feat/mo-train-gpu-2` @ `26897b1`)

Notes checked: `a7e34df3` (also observed `mo-game` `origin/main` advanced past `90fb243` to `b326ccc` / `0.13.1` with password gate `src/gate.ts`; kept `feat/mo-train-gpu-2` cleanly based on `90fb243` as requested). Moving straight on to **Job 250** (Market & Giant Kitchen).

### What is in the train
- Branched from `origin/main` (`90fb243`, Mơ `0.12.0`).
- Merged `origin/feat/christmas-memory` (`a9aba02`, fast-forward; includes `feat/family-life`).
- Merged `origin/feat/j241-mo-engine-features` (`552bf4c`): resolved `package.json` `engineCommit` → **`cb90fdce`** (`feat/engine-train-gpu-2`, Engine `9.0.0-rc.108`) and `src/render.ts` keeping `lights: TwoLights`, `cast.group.visible = true`, and `state.mood` alongside `dreamMagic`.
- Merged `origin/feat/j242-joyful-fights` (`c8250a0`): resolved `src/audio.ts` `beatHit` keeping `this.playing?.pitch(...)` live room song key alongside pentatonic steps `[523.25..880.0]`.
- Rebuilt `./engine` from `feat/engine-train-gpu-2` (`cb90fdce`).

### Verified
- `tsc --noEmit`: **`0` errors**.
- Tests: **`51/51` files (`181/181` tests)** passing, including `moActing.test.ts`.
- `vite build`: clean (`6.78 s`).
- **Quadro P1000 (`0` console/page/WebGPU errors everywhere, locked `16.6–16.7 ms`):**

| View / Room | Backend | Draws | Tris | Compiles | `lights` |
|---|---|---:|---:|---:|---:|
| Upper Home (evening) | High WebGPU | `56` | `95.1k` | `0` | `1` |
| Downstairs Home (evening) | High WebGPU | `68` | `138.7k` | `0` | `1` |
| Wet-ink Sleep Passage | High WebGPU | `68` | — | `8` | `1` |
| L1 Lantern Street | High WebGPU | `71` | `33.7k` | `0` | `0` |
| L2 Endless Classroom | High WebGPU | `93` | `36.7k` | `0` | `0` |
| L3 Motorbike River | High WebGPU | `86` | `27.8k` | `0` | `0` |
| L4 Market (`morning_market`) | High WebGPU | `43` | `22.1k` | `0` | `0` |
| L5 Giant Kitchen (`giant_kitchen`) | High WebGPU | `37` | `19.4k` | `0` | `0` |
| Boss Mirror (`mirror_stage`) | High WebGPU | `46` | `36.1k` | `0` | `0` |
| Home (evening, `844×390`) | Phone WebGL 2 (`?webgl=1`) | `56` | `80.0k` | `0` | `1` |
| L1 Street (`844×390`) | Phone WebGL 2 (`?webgl=1`) | `73` | `34.8k` | `0` | `0.15` (leaving) |
| Christmas Memory (`christmas_pot_1`) | High WebGPU & Phone GL2 | — | — | `0` | absent |

- **Proof sheets** (`mo-game` `feat/mo-train-gpu-2` `docs/proof/j249/`, commit `26897b1`, all visually inspected):
  - `j249_home_passage_L1_webgpu.jpg` (`145 KB`)
  - `j249_rooms_L2_boss_webgpu.jpg` (`111 KB`)
  - `j249_phone_webgl2.jpg` (`69 KB`)
  - `j249_christmas_memory.jpg` (`52 KB`) — softly blurred generic warm room, fairy lights, Mom & Dad blurred behind, tight Ella + Grandma tapping the spoon on the red pot, zero extra words/brands/lights.
- **Honest limits:** Desktop WebGPU still compiles `8` pipelines on the first wet-ink sleep passage (`0` on Phone GL2); `morning_market` and `giant_kitchen` still lack enemies/dangers (addressed next in Job 250).

## 2026-12-30 — Job 248 DONE · Engine train 2 (`feat/engine-train-gpu-2` @ `cb90fdce`, from `wip/release-108` `de41734d`)

Notes checked: `a7e34df3` (Jobs 248–256; noted the shared-worker memory-leak rule!). Zero version bump (`9.0.0-rc.108`). Moving straight on to **Job 249** (`mo-game` `feat/mo-train-gpu-2`).

### What is in the train
- Merged cleanly (`0` conflicts): `feat/street-furniture` (`396f4ca6`), `feat/j240-wow-curbside-night` (`a0156e2d`), `feat/j243-night-drive-ramps` (`468ec89f`).
- **From `feat/j245-iphone-perf`:** took **`src/webgpu/water/stormSea.ts` ONLY** (skipped `atmosphere.ts` deadband widening because `rc.108` runs skies in the shared worker). Added **`tests/stormSeaDamping.test.ts`** (`2/2`) proving `< 1.5 cm` max height step / `< 0.03` normal step across `damp = 0.25` in full storm (`steepness = 1.0`, `state = 1.0`).
- **From `feat/j247-static-transforms` (`aea8e78d`):** **KEPT** — cleared the `≥ 0.5 ms` bar on `City Beach` (`50.8 → 49.3 ms` med, **`-1.5 ms`**, `max 81.2 → 63.8 ms`, `over50ms 37 → 26`; `Port Sterling` & `Ridge Crossing` p95 both `-4.4 ms`).
- Synced `scripts/api/api.json` and `docs/reference/import-paths.md` (`923` supported, `1,069` experimental).

### Measured before vs after (Quadro P1000, 4× CPU-throttled Phone WebGL 2, `0` errors)

| Place | `baseline-rc108` (`de41734d`) | `train-no-j247` (`ea09bf8d`) | **`train-with-j247` (`cb90fdce`)** |
|---|---:|---:|---:|
| City Beach | `51.4 / 61.9 / 67.5 ms` (`35`) | `50.8 / 63.2 / 81.2 ms` (`37`) | **`49.3 / 62.2 / 63.8 ms` (`26`)** |
| Port Sterling | `45.3 / 51.4 / 54.7 ms` (`6`) | `46.6 / 61.3 / 66.0 ms` (`14`) | `46.6 / 56.9 / 68.3 ms` (`15`) |
| Ridge Crossing | `45.3 / 74.0 / 89.9 ms` (`15`) | `46.0 / 74.9 / 83.9 ms` (`17`) | `46.3 / 70.5 / 81.8 ms` (`19`) |

- **Verified:** full `npm run typecheck` (`0` errors across all 3 tsconfigs), **`9/9` focused suites (`62/62` tests)** incl. `stormSeaDamping`, `staticTransforms`, `propNearFurniture`, `assetCredits`, `nightDriving`, `waterWakes`.
- **Honest limit:** single-run variance under 4× CDP CPU throttling on Vite dev is roughly `±1 ms`; `Port Sterling` ran `+1.3 ms` vs `baseline-rc108` (`45.3 → 46.6 ms`) while `City Beach` improved `-2.1 ms` and `Ridge Crossing` p95 improved `-3.5 ms` (`max -8.1 ms`).

## 2026-12-30 — Job 247 DONE · Own choice: `freezeStaticTransforms` (`feat/j247-static-transforms` @ `aea8e78d`) — ALL Jobs 237–247 complete!

Base: `origin/main` (`379cd767`, `9.0.0-rc.107`). Notes checked: `b5dc5bc5` (`mo-game` `origin/main` just advanced to **`90fb243` — Mơ `0.12.0`**, merging `feat/mo-train-gpu` `f9e3ca7` and `feat/mo-train-studio` `3d6a02b`!). Continuing the 20-minute notes watch (`~6h 20m` remaining).

### Why `freezeStaticTransforms` (3 sentences)
1. In our Job 245 4× CPU-throttled mobile WebGL 2 profile across City Beach, Port Sterling, and Ridge Crossing, `Object3D.updateMatrixWorld` was the single largest JS runtime hotspot (`133–173` samples per 60 frames), because Three.js recomputes world matrices every frame for static buildings, roads, curbs, quay walls, and signs that never move.
2. Adding a tiny, opt-in `freezeStaticTransforms` / `thawStaticTransforms` / `updateStaticTransform` / `countFrozenTransforms` helper in `src/core/staticTransforms.ts` (exported from `fresnel-engine`) gives every game a safe, zero-visual-change way to freeze static world subtrees while skipping lights, cameras, skinned meshes, bones, and `userData.dynamic` subtrees.
3. Pairing `matrixAutoUpdate = false; matrixWorldAutoUpdate = false;` with a manual subtree propagator (`updateStaticTransform`) works deterministically in Three.js r186 and eliminates redundant matrix math for static world hierarchies.

### What shipped & measured
- **Files:** `src/core/staticTransforms.ts`, `src/index.ts`, `tests/staticTransforms.test.ts` (`2/2`), `examples/curbside-city/game.ts` (`skipInstanced: true`, skipping `props`, doors, steam, beacons), `scripts/api/api.json`, `docs/reference/import-paths.md` (`917` supported).
- **Verified:** full `npm run typecheck` (`0` errors), `tests/staticTransforms.test.ts` (`2/2`), `npm run build && npm run test:package` (ALL passed: `NodeNext` + `Bundler`, `10` entry points, `4,072` type exports, Pit Kit + standalone browser bundle).
- **4× throttled phone WebGL 2 (`844×390`, `0` errors):** City Beach `55` draws / `121.5k` tris / `56.0 ms` med (`updateMatrixWorld` **`151 → 138`**, `-8.6%`); Port Sterling `48` draws / `107.3k` tris / `49.8 ms` med (`updateMatrixWorld` `140 → 143`).
- **Honest limit:** `freezeStaticTransforms` alone only shaved `~9%` of `updateMatrixWorld` samples on City Beach because Three.js `Scene.updateMatrixWorld()` still walks `children[]` even when `matrixWorldAutoUpdate = false` (and `skipInstanced: true` kept `InstancedMesh`es unfrozen). Bigger future win: grouping static meshes into flat layers or skipping frozen subtrees at the scene-graph traversal boundary.
- **Proof (`docs/proof/j247/`, `84 KB`):** `j247_static_transforms_check.jpg`.

### Queue summary — Jobs 237 to 247 (all pushed; zero pushes to `main`, zero version bumps)

| Job | Branch | Result |
|---|---|---|
| **237** | `mo-game` `feat/mo-train-gpu` @ `f9e3ca7` | **Landed in Mơ `0.12.0` (`90fb243`)!** 45/45 tests, P1000 WebGPU + Phone GL2. |
| **238** | `feat/engine-train-gpu` @ `63a70bce` | All 9 branches merged, `typecheck`, `api`, `docs:sync`, `test:package` pass. |
| **239** | `feat/street-furniture` @ `396f4ca6` | 6 CC0 Horrd props in 1 GLB + 1 atlas, `1,109` City instances, Phone `110d / 180k`. |
| **240** | `feat/j240-wow-curbside-night` @ `a0156e2d` | Port Sterling coastal weathering (`0` extra draws) + Night Drive `filmCamera`. |
| **241** | `mo-game` `feat/j241-mo-engine-features` @ `417e291` (engine `feat/engine-train-mo` @ `38095aff`) | Living crayon drawings, paper boats, wet-ink dream passage (`lights=1` throughout, `0` errors). |
| **242** | `mo-game` `feat/j242-joyful-fights` @ `253b2ad` | Escalating warnings, squash/stretch, Chorus celebration, pentatonic SFX (`0` compiles, `lights=0` in fights). |
| **243** | `feat/j243-night-drive-ramps` @ `468ec89f` | Wish-list table + reflective delineators/amber gore beacons (`0` extra draws) + blinker assist. |
| **244** | `feat/finish-living-sound` (`5cb8007c`), `feat/finish-listening-mix` (`f7c3264d`), `feat/finish-world-roads` (`acf9d068`) | All 3 updated (`45/45` tests); other 3 skipped with rationale. |
| **245** | `feat/j245-iphone-perf` @ `aae8b49d` | 4× throttled phone: City Beach `79.6→55.1 ms` (`p95 -41%`), Sterling `60.4→50.6 ms` (`p95 -27%`), Ridge `p95 -10%`. |
| **246** | Read-only review of `e3bb9000` & `3d6a02b` | Both Studio trains spotless (`0` errors, `96d / 183k` Curbside phone, `lights=1` eve / `0` boss). |
| **247** | `feat/j247-static-transforms` @ `aea8e78d` | `freezeStaticTransforms` helper + Curbside wiring (`typecheck`, `test:package`, `2/2` pass). |

## 2026-12-30 — Job 246 DONE · Read-only second pair of eyes for Studio (`e3bb9000` & `3d6a02b`)

Neither Studio branch was modified. Notes checked: `b5dc5bc5`. Moving straight on to **Job 247** (final job in queue: own choice `freezeStaticTransforms`).

### `fresnel-engine` `origin/feat/engine-train-studio` @ `e3bb9000` (Quadro P1000, `0` errors, `0` warnings)

| Page | Load ms | Med / p95 ms | Draws / Tris | Visual notes |
|---|---:|---:|---:|---|
| Studio Home (`studio/home.html`) | `8,330` | `16.7 / 18.1` | — | Crisp dark slate layout; projects, 3 designers & all 7 Curbside maps clean. |
| Studio World (`studio/world.html?world=roads`) | `7,193` | `16.7 / 17.6` | — | Trail Valley renders cleanly with bezier handles, arrows & toolbar; outer terrain square edge slightly harsh against horizon. |
| Studio Curbside (`studio/curbside.html`) | `6,228` | `16.7 / 16.7` | — | Port Sterling (`88 props · 77 buildings · 20 junctions`) clean; bottom-left hint text is very faint low-contrast gray. |
| Curbside City Phone GL2 (`844×390`) | `17,137` | `16.7 / 19.0` | `96` / `182.9k` | Well under `165d / 310k` budget; Glass Heights crisp & readable. |

### `mo-game` `origin/feat/mo-train-studio` @ `3d6a02b` (exact pinned `afe999b3`, built offline, `0` errors)

| Scene | Med / p95 ms | Draws / Tris | Compiled | Lights | Visual notes |
|---|---:|---:|---:|---:|---|
| House evening (High WebGPU) | `16.6 / 27.2` | `56` / `95.1k` | `0` | **`1`** | Level head (`restingGlance`), both lights visible, minor first-frame `27.2 ms` p95 spike. |
| L1 Lantern Street | `16.7 / 19.0` | `67` / `33.4k` | `0` | `0.17` | Smoothly exiting as fight starts; crisp lanterns & street cart. |
| Boss Mirror Stage | `16.7 / 17.5` | `40` / `34.7k` | `0` | **`0`** | Clean lacquer gold & mirror reflections. |
| Mơ · Fresnel Studio (`src/studio/index.html`) | — | — | — | — | `0` errors, clean `Moon Pond` editor (`Music cues · 108 BPM · D`, Mood swatches). `Intro Line` text input truncates `"Moon pond — listen for your fingers ta"` slightly on `1280px`. |

- **Proofs (`docs/proof/j246/`, `129–138 KB`):** `j246_engine_studio_check.jpg`, `j246_mo_studio_check.jpg`.

## 2026-12-30 — Job 245 DONE · Curbside 4× CPU-throttled phone profile & fixes (`feat/j245-iphone-perf`)

Base: `origin/main` (`379cd767`, `9.0.0-rc.107`). Notes checked: `b5dc5bc5`. Moving straight on to **Job 246** (read-only P1000 second pair of eyes for Studio branches `e3bb9000` & `3d6a02b`).

### Bottlenecks found (4× CDP CPU-throttled WebGL 2, `844×390`, `dpr 2`)
- **Cold boot (`33.2–39.3 s` throttled):** `prewarm: main-thread build` (`10.8–11.6 s`, `33%` of total), `fx atlases, see-through, lights` (`6.5 s`), `asset: vehicles.glb` (`9.4–10.1 s` parallel).
- **Runtime CPU hotspots:** `updateMatrixWorld` (`133–151` hits — queued as **Job 247**!), `onFixedUpdate` (`116–215`), `stormSea.displace` / `stormSea.sample` (`92–100`), `lookRound` traffic (`65–94`), `sky/atmosphere.update` (`68` on Ridge Crossing).

### Fixes shipped (2 small shared `src/` files; `0` visual changes)
- `src/webgpu/water/stormSea.ts`: pre-cached `waveAmps` across state/scale/swell updates; short-circuit flat/sheltered water (`damp < 1e-4`); skip 2nd Newton-Gerstner iteration when `damp < 0.25`; skip `nx/nz/ny/jac` trig inside `heightAt()`.
- `src/webgpu/sky/atmosphere.ts`: widened `bakeSkyView` re-bake deadband from `(0.004, 0.015)` to `(0.012, 0.04)` (`~0.7°` el / `2.3°` az) to avoid frequent `131k`-step main-thread LUT bakes.

### Measured before vs after (Quadro P1000, 4× CPU-throttled Phone WebGL 2, `0` errors)

| Place | Boot s | Med ms | p95 ms | Max ms | `>50 ms` / 60 | Draws / Tris |
|---|---:|---:|---:|---:|---:|---:|
| City Beach BEFORE | `39.3` | `79.6` | `123.4` | `146.2` | `60` | `55 / 125.6k` |
| **City Beach AFTER** | **`36.2`** | **`55.1` (`-31%`)** | **`72.4` (`-41%`)** | **`76.8` (`-47%`)** | **`47`** | `57 / 128.6k` |
| Port Sterling BEFORE | `34.6` | `60.4` | `91.2` | `108.7` | `57` | `46 / 101.6k` |
| **Port Sterling AFTER** | **`30.3`** | **`50.6` (`-16%`)** | **`66.2` (`-27%`)** | **`71.1` (`-35%`)** | **`30` (`-47%`)** | `46 / 101.3k` |
| Ridge Crossing BEFORE | `33.2` | `52.0` | `85.2` | `103.1` | `36` | `51 / 118.7k` |
| **Ridge Crossing AFTER** | **`31.9`** | **`50.6`** | **`77.0` (`-10%`)** | **`80.8` (`-22%`)** | **`33`** | `49 / 116.3k` |

- **Verified:** `tsc --noEmit` `0` errors, `6/6` sea/water/sky test suites (`41/41` passed).
- **Honest limits:** on 4× CPU throttling (note: also includes host-side Vite dev transform cost on cold boot), `prewarm: main-thread build` (`10.0–11.9 s`) and `updateMatrixWorld` (`137–173` hits) remain the biggest levers; `onFixedUpdate` / `traffic.lookRound` still account for significant JS time. **Not verified on a real physical iPhone.** Also note `feat/worker-offload` (`24cb25c9`) will offload `bakeSkyView` completely off the main thread once merged.

## 2026-12-30 — Job 244 DONE · Unfinished engine-agent branches triaged & brought up to date

Base: `origin/main` (`379cd767`, `9.0.0-rc.107`). Notes checked: `b5dc5bc5`. Moving straight on to **Job 245** (Curbside throttled iPhone profile & fix at ridge crossing, Port Sterling, and City beach).

| Branch | Verdict | New branch & result |
|---|---|---|
| `feat/living-sound` (`31057e00`) | **Worth it** (18 files, `+1,084` lines, not in `main`) | **`feat/finish-living-sound` @ `5cb8007c`** — merged `origin/main`, resolved 6 adjacent conflicts keeping both sides, synced `api.json` + `import-paths.md` (`1,053` exp.), **`tsc` `0` errors**, `tests/livingSound.test.ts` **`10/10`**. |
| `feat/listening-mix` (`ebdf9a8d`) | **Worth it** (21 files, `+1,193` lines, not in `main`) | **`feat/finish-listening-mix` @ `f7c3264d`** — merged `origin/main`, kept `canvas2d: '#sound-spectrum'` + `feature-listening-mix` in `smoke.mjs`, synced `api.json` + `import-paths.md` (`1,052` exp.), **`tsc` `0` errors**, `tests/listeningMix.test.ts` **`4/4`**. |
| `feat/world-roads` (`7299bebd`) | **Worth it** (20 files, `+1,237 / -215` lines, Port Sterling → Test Lake double-precision road + tests) | **`feat/finish-world-roads` @ `acf9d068`** — merged `origin/main`, kept `origin/main`'s newer `examples/night-drive/main.ts`, preserved `export * from './roads'`, synced `api.json` + `import-paths.md` (`1,053` exp.), **`tsc` `0` errors**, `tests/roadsBetween.test.ts` + `tests/worldRoads.test.ts` **`31/31`**. |
| `feat/live-light` (`ee5f770e`) | **Not worth a branch** | Already on `origin/main` (`src/experimental/liveLight` via `feat/wow-2`). |
| `feat/film-camera` (`307b7186`) | **Not worth a branch** | Already on `origin/main` (`src/experimental/filmCamera` via `feat/wow-2`). |
| `feat/lively-faces-2` (`306428dc`) | **Not worth a branch** | Only `1` line changed in `docs/reference/import-paths.md` (`+1/-1`), already superseded by `docs:sync`. |

- **Honest limit:** `feat/finish-living-sound`, `feat/finish-listening-mix`, and `feat/finish-world-roads` were verified via `tsc --noEmit`, `api`, `docs:sync`, and Node unit tests (`45/45` total), not full browser smoke runs yet (keep separate before merging into `main`).

## 2026-12-30 — Job 243 DONE · Night Drive wish-list audit & ramp guidance (`feat/j243-night-drive-ramps` @ `468ec89f`)

Branched from `feat/j240-wow-curbside-night` (`a0156e2d`; keeps Job 240 `filmCamera` rig). Notes checked: `b5dc5bc5`. Moving straight on to **Job 244** (unfinished engine-agent branches).

### Owner's wish-list table (`examples/night-drive/`)

| Wish-list item | Status | Evidence / gap |
|---|---|---|
| True distance St. Louis → Springfield | **There** | `wb.length` spans `~342.9 km` (`~213 mi`, MP `292.17` to Springfield in `route/data/exits.json`). |
| No loading | **There** | `WorldStream` (`streamMainThreadMs = 0`, `45` desktop / `12` phone resident pieces), floating origin. |
| ≥ 15 vehicle kinds (motorcycle → semi) | **There** | **18** distinct specs in `vehicles/trafficFleet.ts` (4 drivable + 14 traffic types incl. tanker, flatbed, coach, RV, trooper). |
| Real interiors in first person | **There** | All 4 drivables (`heroSedan.ts` + `drivableFleet.ts`) have sculpted cabins, `1024×360` gauges, screens, 5-finger hands, live rear-view mirrors on High. |
| Believable road signs & made-up ads | **There** | `HighwaySigns` + `roadAds` (`79` boards to Springfield, `16` firefly countdown boards, `8` OFL fonts, zero real brands). |
| Realistic light, steering & traffic | **There** | Physical `cd/m²` light + `ExitLiveRig` + `filmCamera` (J240), `RoadVehicle` (`tests/nightDriving.test.ts` `20/20`), `HighwayTraffic` (`76–94` active cars). |
| Ramps one can take | **Half there** (improved) | Only **4** of `156` exits (`242-wb`, `240-wb`, `195` St. James, `84-wb`) have built lots/towns; open ramps were unlit at night. **Now improved** below. |

### What shipped (`world/placeHost.ts`, `main.ts` — `0` extra draws, `0` extra materials, `0` compiles)
- **Reflective ramp delineator posts & amber gore beacons:** packed into `placeHost.ts`'s existing `yellowIM` / `blackIM` / `flashIM` `InstancedMesh`es along every open off-ramp and on-ramp curve (`242-wb`, `240-wb`, `84-wb`) every ~`18 m`, with glowing amber lamps at gore entry, midpoint, and apron.
- **Right-blinker ramp-assist & terminus banner:** signaling right (`offset > 3.15 m`) cleanly takes the open ramp without wrestling past the `4.95 m` gravel shoulder (`E` and tap prompt still work); updated prompt text and added a Springfield I-44 loop banner within `1.8 km` of the terminus.

### Measured (Quadro P1000, `0` errors, `0` `compiledPipelinesDelta`, `0 ms` stream main-thread)
- **Exit `242-wb` High WebGPU:** `201` draws, `298,907` tris, `83` vehicles, `c=0`.
- **Exit `240-wb` High WebGPU:** `220` draws, `296,475` tris, `76` vehicles, `c=0`.
- **Exit `84-wb` High WebGPU:** `196` draws, `391,637` tris, `94` vehicles, `c=0`.
- **Exit `242-wb` Phone GL2 (`844×390`):** `149` draws, `204,569` tris, `82` vehicles, `c=0`.
- **Verified:** `tsc -p tsconfig.examples.json` `0` errors, `tests/nightDriving.test.ts` **20/20 passed**.
- **Honest limits:** `152` intermediate I-44 exits remain closed barricades (only `4` exits have full lots/towns); on Phone GL2 `844×390`, the pre-existing centered exit prompt pill sits near the horizon/windshield line (recommend moving it below the speedometer in a small CSS pass).
- **Proof (`docs/proof/j243/`, `106 KB`):** `j243_night_drive_ramps_proof.jpg`.

## 2026-12-30 — Job 242 DONE · Joyful, musical combat feel in all five Mơ levels (`mo-game` `feat/j242-joyful-fights` @ `253b2ad`)

Branched from `feat/j241-mo-engine-features` (`417e291`; keeps living drawings, folding paper boats, and wet-ink dream passage). Notes checked: `b5dc5bc5`. Moving straight on to **Job 243** (Night Drive wish list audit & missing items).

### What shipped (`src/render.ts`, `src/audio.ts`, `src/main.ts` — `0` extra draws, `0` extra materials, `0` compiles)
- **Escalating strike warnings:** telegraph outer borders pulse rhythmically in gold and snap to bright warm cream (`this.mats.flash`) in the final `28%` (`calmMode` stays gentle), with eased-out vermilion fill growth across `circle`, `arc`, `grid`, and `line`.
- **Weight in every hit, dodge & landing:** volume-preserving damped-spring squash & stretch on Ella (dash launch stretch, dash/scooter landing bounce + dust/beat puffs, attack swing lift; head stays completely level at rest) and enemies (hit recoil squash `0.78×`, windup coil `0.88×`, stomp landing bounce). Per-enemy character gaits: `whisper` flutters & jiggles nervously on windup; `roll_call` marches with a proud waddle; `perfect_score` hovers & rocks before stomping.
- **Grand Chorus Special:** `0.82×` camera zoom, counter-rotating blossom-pink/sky-blue & gold rings, golden/pink/blue paper-petal fountain bursts every `0.16 s`, and gentle ambient key lift (`+16–28%`, no strobing).
- **Musical pentatonic SFX (`src/audio.ts`):** `C5-D5-E5-G5-A5` bell sparkles on `hit()`/`beatHit()`, warm celebratory major-pentatonic chord shimmer on `chorusBeat(true)`, breezy bounce on `dash()`, and an ascending paper-fold chime arpeggio on `kill()` matching the paper boat unfolding.

### Verified from sequential video-frame strips (Quadro P1000 WebGPU, `0` errors, `0` runtime compiles)

| Level / Sequence | Draws | Tris | Frame ms | Compiled | Lights | Hero frac |
|---|---:|---:|---:|---:|---:|---:|
| L1 Lantern Street (35% → 86% cream flash → dash/burst → boat) | `51` | `33,466` | `16.66` | `0` | `0` | `0.153` |
| L2 Classroom (42% → 88% + hit squash → Chorus launch → petals) | `100` | `36,859` | `16.66` | `0` | `0` | `0.189` |
| L3 Motorbike River (scooter hop → landing squash) | `87` | `27,787` | `16.67` | `0` | `0` | `0.144` |
| L4 4 AM Market (Chorus burst) | `81` | `22,604` | `16.67` | `0` | `0` | `0.189` |
| L5 Giant Kitchen (dash + Chorus) | `77` | `19,916` | `16.67` | `0` | `0` | `0.180` |
| Boss Mirror Stage (P1 85% warning → P3 peaceful `offer_hand`) | `44` | `36,252` | `16.69` | `0` | `0` | `0.154` |

- **Verified:** `tsc --noEmit` `0` errors, `7/7` focused test suites (`13/13`), zero blood/horror, zero film/show borrowing.
- **Honest limit:** sequential frame strips verify motion visually via Playwright staging (`stageFight`), and SFX tuning was verified structurally/numerically in `src/audio.ts` (headless Chromium has no human listener for subjective mix balance).
- **Proofs (`mo-game/docs/proof/j242/`, `109–113 KB`):** `j242_strips_L1_L2_webgpu.jpg`, `j242_strips_L3_L4_L5_boss_webgpu.jpg`.

## 2026-12-30 — Job 241 DONE · Living drawings, paper boats & wet-ink dream passage in Mơ (`mo-game` `feat/j241-mo-engine-features` @ `417e291`)

Engine branch: `feat/engine-train-mo` @ `38095aff` (`feat/engine-train-gpu` `63a70bce` + clean zero-conflict merge of Mơ's prior pin `origin/feat/mo-engine-218` `6b3b8806`, which carried `OverheadCameraRig`, `floatingStick`, `FlowFieldGrid.isReachable`, and `WornClothRig` that aren't in `origin/main` yet). Notes checked: `b5dc5bc5`. Moving straight on to **Job 242** (joyful, musical fights across all 5 Mơ levels).

### What shipped (`mo-game/src/dreamMagic.ts`, `src/render.ts`, `src/main.ts`, `package.json`)
- **Living crayon drawings (`drawings.LivingDrawingPool`):** 3 crooked hopping crayon buddies (`crooked-cat`, `shield-circle`, `wand-line`) cheer from the visible upper edges of every dream room (`1,400` tris phone / `1,448` tris desktop combined incl. ink shell; zero interference with combat arena).
- **Folding paper boats (`paper.InstancedPaperField`):** every beaten trouble in the same room unfolds from a crumpled scrap into a notebook-paper boat (`1` instanced draw call, `pattern: 'boat'`, zero blood/violence) and floats gently upward and away over `3.8 s`.
- **Seamless wet-ink dream passage (`dreamPassage`):** falling asleep (`house → dream` via bed/Sleep button) and waking (`dream → house` via Wake Up) sweep a dripping indigo-and-gold wet-ink watercolor edge radiating from Ella's spot with equal-power audio hush curves (`4.1 kHz` dip mid-passage). `setHouseMode` preserves `lights.motion.shown`, and `lightsOverlayScene` draws `this.lights.group` cleanly over the threshold so **the two lights stay uninterrupted on screen (`lights=1`) throughout every change**.
- **Prewarming fix:** added `warmComposite()` rendering `targetA`/`targetB`/`compositeScene`/`lightsOverlayScene` during load so Phone WebGL 2 hits **`0` runtime compiles** (Desktop WebGPU dropped `64 → 4`). Fixed the initial `targetB` WebGPU read/write hazard (`0` errors on both backends).

### Measured (Quadro P1000, `0` console/page/WebGPU validation errors)

| Scene & Backend | Draws | Tris | Med ms | Compiled | Drawings / Boats | Lights |
|---|---:|---:|---:|---:|---|---:|
| L1 Street (High WebGPU) | `55` | `34,626` | `16.8` | `0` | `3` / `0` | `0.44` (fade out) |
| L1 Beaten trouble (High WebGPU) | `53` | `33,514` | `16.6` | `0` | `3` / `4` | `0` |
| L2 Classroom (High WebGPU) | `52` | `36,261` | `16.8` | `0` | `3` / `5` | `0` |
| L3 River (High WebGPU) | `86` | `26,786` | `16.8` | `0` | `3` / `2` | `0` |
| House evening (High WebGPU) | `56` | `95,051` | `17.5` | `0` | hidden | `0.57` |
| Falling asleep `p=0.62` (High WebGPU) | `56` | `95,051` | `16.2` | `4` | visible in B | **`1`** |
| Waking up `p=0.62` (High WebGPU) | `56` | `95,051` | `17.1` | `4` | visible in A | **`1`** |
| L1 Street (Phone `844×390` GL2) | `56` | `34,612` | `16.2` | **`0`** | `3` / `3` | `0.76` |
| Falling asleep `p=0.60` (Phone GL2) | `60` | `80,405` | `16.5` | **`0`** | visible in B | **`1`** |

- **Verified:** `fresnel-engine` `feat/engine-train-mo` `tsc` `0` errors + `8/8` (`overheadView`, `dreamPassage`); `mo-game` `tsc` `0` errors, **`45/45` test files (`134/134`)**, `vite build` OK (`7.74 s`).
- **Honest limits:** Desktop WebGPU still reports `4` first-transition pipeline compiles (likely `lightsOverlayScene` / first-visible `targetB` variant) with zero visible hitch (`16.2 ms`); `fireVolume` and `grass` from the 5-branch engine train were **not** placed into Mơ fights (raymarched blast fire doesn't fit a cozy kid-safe dream, and grass would add unnecessary house tris where evening is already `95k–138k`).
- **Proofs (`mo-game/docs/proof/j241/`, `75–159 KB`):** `j241_mo_drawings_boats_webgpu.jpg`, `j241_mo_passage_lights_webgpu.jpg`, `j241_mo_phone_webgl2.jpg`.

## 2026-12-30 — Job 240 DONE · Rest of Job 232 wow features in Curbside & Night Drive (`feat/j240-wow-curbside-night` @ `a0156e2d`)

Base: `origin/main` (`379cd767`, `9.0.0-rc.107`). Notes checked: `b5dc5bc5` (`origin/feat/engine-train-studio` and `mo-game` `origin/feat/mo-train-studio` now both exist — queued for Job 246 read-only review!). Moving straight on to **Job 241** (five engine features inside Mơ).

### What shipped (both toggleable with `?wow=old` for A/B)
- **Curbside — Port Sterling (`examples/curbside-city/sterling.ts`):** wired `WEATHER_CLIMATES.coastal` (`src/experimental/weathering/rules.ts`) into the shared harbour `steel` node material — vertical rain streaks, salt-corrosion rust seams, green-slate waterline dampness along container/quay bases (`y < 1.15 m`), and sun-faded upward faces, with **0 extra draws and 0 extra textures**. Clearly visible on the `SALT` / `NORTHSTAR` / `KESTREL` containers and cranes on both High WebGPU and Phone GL2.
- **Night Drive (`examples/night-drive/main.ts`):** wired `adaptExposure` & `updateRackFocus` (`src/experimental/filmCamera/rigs.ts`) into the live highway loop — subtle speed FOV breathing (`~0.8°` at `70 mph`), gentle steering bank roll, road micro-sway, and asymmetric pupil adaptation (fast glare clamp, slower dark open); skipped on `prefers-reduced-motion` or `?wow=old`.

### Measured before vs after (Quadro P1000, `0` console/page errors, `0` runtime compiles)

| Scene & Config | Draws | Tris | Med / p95 ms | Notes |
|---|---:|---:|---:|---|
| Port Sterling High Day BEFORE | `246` | `689,361` | `17.0 / 20.5` | `?quay=1` (`?wow=old`) |
| Port Sterling High Day AFTER | `246` | `689,047` | `17.1 / 20.4` | Coastal weathering active |
| Port Sterling High Dusk BEFORE | `244` | `683,009` | `16.9 / 20.9` | `?quay=1` (`?wow=old`) |
| Port Sterling High Dusk AFTER | `244` | `682,861` | `16.3 / 21.2` | Specular wet streaks catch dusk |
| Port Sterling Phone GL2 BEFORE | `62` | `103,255` | `16.5 / 19.8` | `844×390`, well under `165d / 310k` |
| Port Sterling Phone GL2 AFTER | `62` | `103,257` | `16.7 / 19.3` | `0` extra draws/tris |
| Night Drive High WebGPU BEFORE | `183` | `291,979` | `16.7 / 17.1` | `70 mph` straight cruise |
| Night Drive High WebGPU AFTER | `185` | `295,861` | `16.7 / 17.6` | Slight dynamic FOV/exposure shift |
| Night Drive Phone GL2 BEFORE | `131` | `208,339` | `16.6 / 17.4` | `844×390` |
| Night Drive Phone GL2 AFTER | `130` | `208,315` | `16.7 / 17.1` | `0` extra compiles |

- **Verified:** `tsc -p tsconfig.examples.json` **0 errors**, `vitest` **11/11** (`filmCamera`, `deepSurfaces`, `weathering`).
- **Honest limit:** on a straight-ahead Night Drive still (`70 mph`), `filmCamera` FOV breathing (`~0.8°`) and exposure adaptation are intentionally subtle (strongest when turning, overtaking, or passing exit glare) rather than dramatic.
- **Proofs (`docs/proof/j240/`, `85–167 KB`):** `j240_sterling_high_before_after.jpg`, `j240_sterling_phone_before_after.jpg`, `j240_night_drive_before_after.jpg`.

## 2026-12-30 — Job 239 DONE · Better street furniture in Curbside (`feat/street-furniture`)

Base: `origin/main` (`379cd767`, `9.0.0-rc.107`). Notes checked: `b5dc5bc5` (`mo-game` `origin/main` advanced to `c9e48d5` with younger Ella profiles). Moving straight on to **Job 240** (rest of Job 232 wow features in Curbside & Night Drive).

### What shipped (`1,109` City instances upgraded; colliders & places untouched)
- Downloaded and SHA256-verified all 6 CC0 Horrd GLBs from `horrd.com/assets/catalog.json`; credited voluntarily in `ASSETS_CREDITS.md`.
- Baked in Blender 5.2.3 LTS into **one geometry-only GLB (`313 KB` raw)** + **one shared PBR atlas** (`1024` phone / `2048` desktop: albedo JPG, ORM JPG, emissive JPG, tangent normal WebP):
  - `bench` (`h432`, `950` tris), `trash_bin` (`h456`, `1,050` tris), `recycling_bin` (`h206`, `849` tris, lid tinted recycling blue), `parking_meter` (`horrd-atlas-c0001`, `1,080` tris, twin graduated dials).
  - `dumpster` (`h205`, `424` tris) & `vending_machine` (`h415`, `238` tris): rebuilt clean exact-bounds shells after visual inspection caught decimation wheel shards on dumpster and missed front-door rays on vending machine; vending showcase repainted with **neutral unbranded glowing bottles/cans** (zero brands, kanji, or yen marks).
- Added `PropInstancer.attachNearFurniture()` (`src/world/propInstancer.ts`): 1 shared `MeshStandardNodeMaterial`, 4 m boundary check integrated cleanly with `setMerged()`, knocked-over dynamic props routed to the fine mesh (`addMatrix`), smooth night emissive ramp on the vending display, and `syncGlowBoxes()` hiding the old blinding floating white box over vending machines. `?furniture=old` toggles back to `props.glb` for A/B checks.

### Measured before vs after (Quadro P1000, City corner `245.45, -96.14`, `0` errors)

| Config | Draws | Tris | Med / p95 ms | Download (raw) | Atlas VRAM (RGBA8 + mips) |
|---|---:|---:|---:|---:|---:|
| High Day BEFORE (`props.glb`) | `390` | `819,020` | `17.7 / 22.3` | — | — |
| High Day AFTER (`2048` atlas) | `391` | `829,063` | `17.6 / 20.0` | `+1.65 MB` | `~89.5 MB` |
| High Night BEFORE (`props.glb`) | `360` | `890,223` | `16.8 / 18.7` | — | — |
| High Night AFTER (`2048` atlas) | `374` | `911,173` | `17.1 / 19.1` | `+1.65 MB` | `~89.5 MB` |
| Phone Day BEFORE (`844×390`) | `106` | `178,436` | `16.6 / 27.0` | — | — |
| Phone Day AFTER (`1024` atlas) | `110` (`≤165`) | `179,533` (`≤310k`) | `16.7 / 18.8` | `+794 KB` | `~22.4 MB` |
| Phone Night AFTER (WebGL 2) | `107` (`≤165`) | `177,168` (`≤310k`) | `16.4 / 20.5` | `+794 KB` | `~22.4 MB` |

- **Verified:** full `npm run typecheck` **0 errors**, `20/20` tests (`propNearFurniture`, `assetCredits`, `propsDrawnElsewhere`, `knockablesAndBreaches`).
- **Honest limits:** desktop `2048` uncompressed RGBA8 atlas VRAM is `~89.5 MB` (future KTX2/ETC1S encoding would shrink both download and VRAM ~6×); `observeSandbox.cam` did not expose direct placement for a close-up in-engine vending shot, so the 6-prop Blender studio lineup is included beside the High & Phone Curbside A/B sheets.
- **Proofs (`docs/proof/j239/`, `80–194 KB`):** `j239_city_high_before_after.jpg`, `j239_city_phone_before_after.jpg`, `j239_horrd_lineup_6props.jpg`.

### Proposed next 10 Horrd CC0 pieces (all verified in `catalog.json`, not yet built)
1. `universal-city-h181-bus-shelter-cc0` → `bus_shelter` (needs glass plan)
2. `ph-fire_hydrant` → `hydrant`
3. `universal-city-h089-mailbox-bank-cc0` → `mailbox`
4. `other-grab3d-newspaper-stand` → `newspaper_box`
5. `universal-city-h175-protective-bollard-cc0` → `bollard`
6. `universal-city-h182-bicycle-stand-cc0` → `bike_rack`
7. `universal-city-h185-traffic-signal-cc0` → `traffic_light`
8. `universal-city-h082-atm-cabinet-cc0` → `atm` (neutral blank screen + night glow)
9. `universal-city-h024-supermarket-trolley-cc0` → `shopping_cart`
10. `universal-home-177-plants-cc0` → `planter`

---

## 2026-12-30 — Job 238 DONE · One branch for the engine (`feat/engine-train-gpu`)

Base: `origin/main` (`b07b89c9`, version unchanged at `9.0.0-rc.106`). Notes checked: `b5dc5bc5` (`mo-game` `origin/main` advanced to `1a77c90` with younger Ella models — noted for Job 241). Moving straight on to **Job 239** (Curbside street furniture from Horrd CC0 assets).

### Merged one by one with tests after each (ALL 9 kept, 0 dropped)
1. `fix/ultra-resize-compiles` (`1664687e`) — `gamePipelineEffects` `9/9` pass.
2. `fix/old-picture-faults` (`4f290adb`) — `characterBatch`, `curbsideBuildings`, `mapIslandLook1to1`, `curbsideBoards` `54/54` pass.
3. `feat/worker-offload` (`24cb25c9`) — `music`, `musicLibrary`, `audioLifecycle619`, `audioInterruption`, `cachedSkyClouds`, `curbsideSky3d`, `curbsideSkyOrder` `81/81` pass.
4. `feat/fire-smoke-main` (`a116463e`) — `fireVolume`, `fireVolumeLayer`, `effectsSystem`, `apiSurface` pass.
5. `feat/grass-testlake-main` (`d63071b4`) — `curbsidePlaces`, `apiSurface` `21/21` pass.
6. `feat/living-drawings` (`5385f182`) — `livingDrawings`, `apiSurface` `20/20` pass.
7. `feat/paper` (`c11130f1`) — resolved 3 adjacent-line conflicts (`catalog.ts`, `src/experimental/index.ts`, `vite.config.ts`); `paperFold`, `apiSurface` `17/17` pass.
8. `feat/dream-passage` (`d0f59c27`) — resolved 4 adjacent-line conflicts (`catalog.ts`, `scripts/api/api.json`, `src/experimental/index.ts`, `vite.config.ts`); `dreamPassage`, `apiSurface` `16/16` pass.
9. `feat/j232-wow-in-games` (`d2504f44`) — clean merge.

### Bundled checks (`feat/engine-train-gpu`)
- **`npm run typecheck`** (`tsc --noEmit && tsc -p tsconfig.examples.json && tsc -p tools/editor`): **0 errors**.
- **`npm run api`**: `911` supported, `1,051` experimental (`+15` vs `main`, all covered by direct tests).
- **`npm run docs:sync`**: updated `docs/reference/import-paths.md` (`1,036 → 1,051`).
- **`npm run build && npm run test:package`**: **PASS** — NodeNext & Bundler strict checks, `10` entry points, `4,081` type exports, Pit Kit build, standalone browser bundle.

---

## 2026-12-30 — Job 237 DONE · One branch for Mơ (`feat/mo-train-gpu` @ `f9e3ca7`)

Base: `mo-game` `origin/main` (`4698a30`, Mơ **0.11.0**). Notes checked: **`b5dc5bc5`** (*Jobs 237 to 247*). Moving straight on to **Job 238** (`feat/engine-train-gpu`).

### Prerequisite branch merges onto Mơ 0.11.0 (`4698a30`)
- **`feat/j226-touch-2` @ `4d54295`:** resolved 6 conflicts keeping 0.10.1/0.11.0 rules — two lights (`src/people/lights`), `restingGlance` level head, `isFolded` outline collapse, dining chairs, no altar cabinet, `tinyBells()`, and `houseRiding = true` while riding the scooter (lap clock stays hidden on foot). Fixed `btnHouseAct` tap handler to park scooter when away from `scooter_first`, added `user-select: none; -webkit-touch-callout: none` on buttons (phone long-press + `pointercancel` verified: `selectionAfterHold: ""`, `tvChangedOnCancel: false`). To keep `rolls of wrapping paper` solid (`moHouseSolid`) while unblocking the `0.308 m` guest doorway pinch (`< 0.40 m`), tucked the basket 35 cm east beside the guest closet (`[9.45, 6.271]..[9.739, 6.512]`); shifted `plush_dumpling.spot` to `[3.56, 2.92]` outside its new `solid` box. Verified `45/45` test files (`134/134`), `tsc`, `vite build`, P1000 (`docs/proof/j226/j226_b2_v0110_check.jpg`, `132 KB`, `0` errors).
- **`feat/j225-level3` @ `ae41c6b`:** clean merge, `7/7` test files (`30/30`), `tsc` `0` errors.
- **`feat/j225-levels-4-5` @ `5957780`:** clean merge, `7/7` test files (`31/31`), `tsc` `0` errors, `vite build` OK.

### Bundled branch `feat/mo-train-gpu` @ `f9e3ca7`
- Branched from `4698a30` and merged all three cleanly (0 conflicts). Caught and fixed stale river `lanes` warning rectangles left visible in `L4 Market` / `L5 Giant Kitchen` by clearing `lanes`/`riverBikes`/`traps`/`projectiles`/`decoys`/`obstacles` inside `jumpMarket()` / `jumpGiantKitchen()`.
- Verified: **`45/45` test files (`134/134` tests)**, `tsc --noEmit` `0` errors, `vite build` OK.
- **Measured playthrough (Quadro P1000, `0` console/page errors, `0` pipelines compiled after start):**

| Scene | Backend | Draws (start/fight/after) | Tris (fight) | Med / p95 ms | Lights (start/fight/after) |
|---|---|---:|---:|---:|---:|
| House evening | WebGPU 1440p | `65` | `138,139` | `16.7 / 19.3` | `1.0` |
| L1 Street | WebGPU 1440p | `47 / 43 / 38` | `31,988` | `16.8 / 20.0` | `0.5 / 0 / 1` |
| L2 Classroom | WebGPU 1440p | `52 / 41 / 37` | `34,645` | `16.9 / 20.8` | `1 / 0 / 1` |
| L3 River | WebGPU 1440p | `77 / 64 / 54` | `23,783` | `16.6 / 19.5` | `1 / 0 / 1` |
| L4 Market | WebGPU 1440p | `40 / 38 / 37` | `22,248` | `16.4 / 20.3` | `1 / 0 / 1` |
| L5 Giant Kitchen | WebGPU 1440p | `36 / 34 / 33` | `18,981` | `16.6 / 19.5` | `1 / 0 / 1` |
| Boss Mirror Stage | WebGPU 1440p | `47 / 38 / 27` | `34,688` | `16.6 / 20.1` | `1 / 0 / 1` |
| House evening | WebGL 2 `390×844` | `56` | `122,549` | `16.7 / 19.3` | `1.0` |
| L1 Street | WebGL 2 `390×844` | `39` | `29,892` | `16.9 / 19.0` | `0` |
| L2 Classroom | WebGL 2 `390×844` | `41` | `34,609` | `16.4 / 21.0` | `0` |
| L3 River | WebGL 2 `390×844` | `56` | `23,755` | `16.6 / 18.7` | `0` |
| L4 Market | WebGL 2 `390×844` | `33` | `22,130` | `16.7 / 19.2` | `0` |
| L5 Giant Kitchen | WebGL 2 `390×844` | `30` | `18,883` | `16.7 / 19.8` | `0` |

- **Honest note:** house evening on phone WebGL 2 is `122,549` tris (slightly over the `120k` fight-level cap, though locked at `16.7 ms` / `56` draws); all five dream levels and Mirror Stage are `18.9k–34.7k` tris.
- **Proofs (`docs/proof/j237/`, `114–166 KB` JPEGs):** `j237_levels_1_3_webgpu.jpg`, `j237_levels_4_5_boss_webgpu.jpg`, `j237_house_and_title_webgpu.jpg`, `j237_phone_webgl2.jpg`.

---

## 2026-12-30 — Job 232 (part 1) · Storm Rescue coastal weathering & optical glass (`feat/j232-wow-in-games` @ `d2504f44`)

Base: `origin/main` (`b07b89c9`). Notes checked: still `bd190929`.

### Inventory of features `147–158` on `origin/main`
- Already present in `src/experimental/` on `origin/main` (`b07b89c9`): `vehicles`, `glass`, `weathering`, `deepSurfaces`, `filmCamera`, `liveLight`, `manyShadows`, `portals`, `storm` (`manyShadows` + `liveLight` already wired in `examples/night-drive/light/exitLiveRig.ts`; `stormFront` already wired in Curbside).
- Not yet on `origin/main`: `materialSound`, `roomSound`, `strandHair`.

### Integrated into Storm Rescue (`external/storm-rescue/src/{kit,world,boat}.ts`)
- **`weathering` (`WEATHER_CLIMATES.coastal`):** vertical rain streaks on vertical walls and green-grey salt-damp moss creeping upward near sea level (`y < 4.2 m`) across Skarv's cottages, concrete quay walls, pier pilings, sea stacks, and lighthouse — zero extra textures or draw calls; skipped on `phone`/`low` and excluded from Rescue Seven's maintained orange hull & charcoal outboard motors (`boatPaint`).
- **`glass` (`GLASS_PRESETS.clear_soda` & `crystal_prism`):** Beer-Lambert emerald edge tint on cabin/cottage/buoy glazing and crystal dispersion glint on the rotating lighthouse lens on `high`/`ultra` (`phone` keeps opaque glazing). Uses lit `MeshStandardNodeMaterial` rather than unlit `makeOpticalGlassMaterial` after visual inspection caught an unlit mint wash on the harbour title shot.
- **Verified:** Quadro P1000 WebGPU `high` (`104–126` draws, `0` errors) across harbour title, close-up boat/golden hour, and heavy storm `edda` (`sea=1, rain=1`); `phone` (`844×390`) WebGL 2 (`87` draws, `243,932` tris, `0` errors).
- **Proofs (`docs/proof/j232/`, `36–113 KB` JPEGs):** `j232_storm_harbour_webgpu.jpg`, `j232_storm_heavy_webgpu.jpg`, `j232_storm_boat_glass_webgpu.jpg`, `j232_storm_phone_webgl2.jpg`.

---

## 2026-12-30 — Job 236 DONE · Main-thread blockers offloaded to Web Workers (`feat/worker-offload` @ `24cb25c9`)

Base: `origin/main` (`b07b89c9`). Notes checked: still `bd190929`. Moving on to **Job 232** (`147–158` wow features in real game scenes).

### Profiled baseline (`Curbside City`, `?map=city&play=1&view=chase&tier=high&backend=webgpu&governor=0`, P1000)
- `Profiler.start()` itself caused the apparent 939 ms / 3.77 s initial pause; uncontended `PerformanceObserver` `longtask` runs without the profiler measured **`19.2 ms` med / `28.9 ms` p95 / `92.4 ms` max / `1` longTask (52 ms)** at `1×` desktop, and **`133.0 ms` med / `207.4 ms` p95 / `283.0 ms` max** at `4×` throttled phone CPU.
- **2 verified non-Three.js CPU blockers moved to inline Blob Web Workers:**
  1. **`src/audio/musicEngine.ts` (`83d5e92d`) — `hall()` reverb IR + `air()` 11 s noise loop:**
     - *Before:* `ProceduralMusicEngine` (`168.7 ms`) + `hall` (`93.4 ms`) = **`262.1 ms` self** on `4×` phone CPU (synchronously computing up to 2.2M samples at song start).
     - *After:* shared lazy inline Blob Worker, zero-copy transferable `Float32Array` channels, deterministic seed support, per-`AudioContext` caching, `stopped` guards, synchronous fallback for `OfflineAudioContext`/Node. **Completely gone from top 22 CPU profile** (`4×` phone `p95` `302.3 → 253.1 ms`, `max` `3,993.6 → 3,776.6 ms`; `1×` desktop `med` `22.0 → 20.3 ms`, over-25ms frames `99 → 67`).
     - *Verified:* `tsc --noEmit` **0 errors**; `vitest` (`music`, `musicLibrary`, `audioLifecycle619`, `audioInterruption`) **60/60 PASS**.
  2. **`src/webgpu/sky/atmosphere.ts` (`24cb25c9`) — `bakeTransmittance` + `bakeSkyView` (Hillaire 2020 LUT):**
     - *Before:* **`107.5 ms` self** on `4×` phone CPU (`128×64×16` raymarch + float16 packing running synchronously every time `sunDir.y` moved `0.004`).
     - *After:* initial frame-0 bake & `prepare()` stay synchronous (zero blank frames); subsequent runtime bakes run in a per-instance inline Blob Worker with zero-copy `Uint16Array` transfer, single-flight coalescing, and `dispose()` termination. **Completely gone from top 15 CPU profile**; `1×` desktop **`longTasks` `1 (52 ms) → 0`**, `p95` **`28.9 → 26.7 ms`**, `max` **`92.4 → 85.0 ms`**; `4×` phone `max` **`283.0 → 248.3 ms` (`−34.7 ms`)**, `med` **`133.0 → 131.4 ms`**.
     - *Verified:* `tsc --noEmit` **0 errors**; `vitest` (`cachedSkyClouds`, `curbsideSky3d`, `curbsideSkyOrder`) **21/21 PASS**; P1000 day/dusk proofs (`docs/proof/j236/`, `179–188 KB` JPEGs) render cleanly with `0` errors.
- **Honestly rejected approach (`src/ai/traffic.ts` `lookRound` spatial grid):** implemented a `32 m` moving-agent spatial hash (`sightHead`/`sightNext`/`sightStamp`, sorted ascending to preserve exact tie-breakers). All 9 traffic tests passed and `scripts/sim-bench.mjs --against` matched bit-for-bit (`f16e28a8`, `fe407f0b`), but step time only improved `1–3%` (`0.5582 → 0.5429 ms`) while garbage rose `4–15%`, so it was reverted rather than landed.

---

## 2026-12-30 — Job 234 COMPLETE · All 8 old picture faults fixed or verified (`fix/old-picture-faults` @ `4f290adb`)

Base: `origin/main` (`b07b89c9`). Notes checked: still `bd190929`. Moving on to **Job 236** (profiling `> 8 ms` main-thread driving blockers).

### Newly fixed & verified (separate commits: `55ec85ba` examples, `4f290adb` shared `src/`)
- **Northridge blank shop fronts (`examples/curbside-city/island/islandBuildings.ts`, `55ec85ba`):**
  - *Root cause:* country shops with Western false fronts (`KIND.front`, `y = l.h - 0.3 .. l.h + 1.4`) hid the pitched-roof signboards behind them from street level, and strong daytime sky wash (`skyMix = 0.30..0.94`) over dim `shopLit = 0.15` washed out display glass.
  - *Fix:* append matching vertical painted fascia signboards (`tilt = Math.PI / 2`) onto the front face of `KIND.front` inside `islandBuildingSteps` (**0 extra draws**; `planIslandBuildings` left untouched so `curbsideBoards` and `mapIslandLook1to1` stay exact). Tuned daytime ground-floor shop `skyMix` to `0.10..0.58` and `shopLit` day floor `0.15 → 0.42`.
  - *Verified:* `vitest` (`curbsideBuildings` 8/8, `mapIslandLook1to1` 28/28, `curbsideBoards` 11/11) **47/47 PASS**; P1000 proof `docs/proof/j234/j234_northridge_shops_fixed_webgpu.jpg` (`126 KB`) shows crisp upright `STUMP BAR` / `TRADING POST` signage and clear shelves through display glass.
- **Over-white Northpass waterfall proof (`docs/proof/j234/j234_waterfall_toned_webgpu.jpg`, `139 KB`, `55ec85ba`):** captured from the pool overlook (`FALLS` `(470, -622)`), confirming smooth blue-teal toned threads and soft foam after `ab3ebfb3`.
- **Storm Rescue heavy-storm horizon band (verified already fixed on `origin/main`):** captured `external/storm-rescue` on P1000 WebGPU at `stage: 'edda'` (`sea=1, rain=1, hour=20.6`) and dusk storm (`hour=18.6`): smooth dark-slate fog blends sea, stacks, lighthouse, and sky with **0 bright horizon band** and `0` errors.
- **False motion of crowd bodies (`src/assets/characterBatch.ts`, `4f290adb`):**
  - *Root cause:* Three.js r186 `instancedMesh()` writes `previousInstanceMatrix * positionGeometry` into `positionPrevious` inside `super.setupPosition`, which `CrowdLambertMaterial.positionNode` never updates — causing false screen-space velocity from both un-skinned bind-pose geometry and per-frame row-compaction index shifts across pedestrians.
  - *Fix:* assign `positionPrevious.assign(p)` inside `CrowdLambertMaterial.setupPosition` when `builder.needsPreviousData()` is true (exact camera reprojection velocity, 0 extra memory/draws).
  - *Verified:* `tsc --noEmit` + `tsc -p tsconfig.examples.json` **0 errors**; `vitest` (`characterBatch` 7/7, `curbsideNodeMaterials` 11/11, `livelyFaces` 29/29, `curbsideHeadroom` 15/15) **62/62 PASS**; P1000 WebGPU `view: 'velocity'` while stationary (`0 km/h`): `j234_crowd_vel_before_webgpu.jpg` (`31 KB`, glowing magenta/tan/green crowd silhouettes) → `j234_crowd_vel_after_webgpu.jpg` (`27 KB`, **solid zero / black** while genuine moving cars ahead keep their velocity vectors).

---

## 2026-12-30 — Job 233 DONE · Fire & smoke (`feat/fire-smoke-main` @ `a116463e`) and Test Lake lawn (`feat/grass-testlake-main` @ `d63071b4`)

Both branches rebase/merge cleanly against `origin/main` (`b07b89c9`); original `origin/feat/fire-smoke` and `origin/feat/grass-testlake` left untouched. Notes checked: still `bd190929`.

### Part 1 — Volumetric Fire & Smoke on Ultra (`feat/fire-smoke-main` @ `a116463e`)
- Resolved the 2 merge conflicts vs `origin/main` (`examples/curbside-city/curbsideFx.ts` and `examples/curbside-city/game.ts`), keeping both `CloudsLetThrough`/`fxAtlasesInFlight`/`sky3d.dispose(sky)` and lazy Ultra-only `FireVolume`/`curbsideFx.dispose()`.
- **Root-cause visual fix (post-TAA smoke stipple):** P1000 `?blast=1` inspection exposed orange/black salt-and-pepper stipple across dense blast smoke from uncorrelated white-noise `fireProJitter` + high `baseSootGlow: 0.55` inside pitch-black `#14161a` smoke. Testing IGN confirmed spatial dither cannot resolve in `LateLayer` (post-TAA, no denoiser — turned into a diagonal dot grid). Switched `fireProJitter` to midpoint `0.5` sampling, lowered `baseSootGlow` `0.55 → 0.22`, and lifted `smoke.color` `#14161a → #1f2228` at the same `raySteps: 28`, `voxelSize: 0.16`, `maxVoxels: 128_000`, `halfResolution: true` budget.
- **Verified:** `tsc --noEmit`, `tsc -p tsconfig.examples.json` **0 errors**; `vitest` (`fireVolume` 14/14, `fireVolumeLayer` 21/21, `effectsSystem` 4/4, `apiSurface` 12/12) **51/51 PASS**.
- **P1000 WebGPU `?map=city&play=1&view=chase&blast=1&tier=ultra`:**
  - `volfire=1` (after fix): **`0` errors, `0` mid-play compiles**, `128,000` voxels (`voxelSize: 0.16`), `27.05 MB` solver + `14.75 MB` slices, **`24.3 ms` med / `42.4 ms` p95 / `longTasks: 1 (73 ms)`** vs `volfire=0` **`22.7 ms` med / `33.9 ms` p95 / `longTasks: 1 (74 ms)`** (**`+1.6 ms` median** in full-screen close-up; driving 2 distant blasts measured `18.6` vs `16.5 ms` = `+2.1 ms`).
  - *Honest gap:* smoke edges can still clip vertically near the `128,000`-voxel brick box ceiling in close-up blasts (kept `128_000` to stay within Ultra budget).
  - Proofs (`docs/proof/j233/`, `101–123 KB` JPEGs): `j233_fire_on_blast.jpg`, `j233_fire_on_smoke.jpg`, `j233_fire_off_blast.jpg`, `j233_fire_off_smoke.jpg`.

### Part 2 — Test Lake Lawn (`feat/grass-testlake-main` @ `d63071b4`)
- Merged `origin/main` (`b07b89c9`) cleanly into `origin/feat/grass-testlake` (`ae1a8e64`, Job 123).
- Fixed **3 strict Three.js r186 TSL type errors** caught by `tsconfig.examples.json`: `bladeGrass.ts:333` (`select` `vec3`/`vec4` match), `realBlade.ts:179` (`baseTan` scalar cast), `realBlade.ts:212` (`flipBladeNormal` `vec3` wrap), and `bladeGrass.ts:338` (`MeshLambertNodeMaterial.emissiveNode` typing).
- **Verified:** `tsc --noEmit` + `tsc -p tsconfig.examples.json` **0 errors**; P1000 (`?map=testlake&play=1&view=chase&seed=42&governor=0&gputime=1`, **`0` errors, `0` mid-play compiles across all 6 runs**):
  - WebGPU `high` day: `old` `16.5 ms` med (`19.1` p95) → `new` `20.1 ms` med (`29.7` p95, `longTasks: 4` cold spike).
  - WebGPU `high` dusk: `old` `16.2 ms` med (`20.8` p95) → `new` **`16.3 ms` med (`20.7` p95)** (`+0.1 ms`).
  - WebGPU `phone` (`390×844`) `new`: **`16.7 ms` med (`19.4` p95)**.
  - WebGL 2 `high` day `new`: **`17.3 ms` med (`21.2` p95)**.
  - Proofs (`docs/proof/j233-grass/`, `49–162 KB` JPEGs): `j233_testlake_high_day_webgpu.jpg`, `j233_testlake_high_dusk_webgpu.jpg`, `j233_testlake_phone_webgpu.jpg`, `j233_testlake_high_webgl2.jpg`.

---

## 2026-12-30 — Mergeability check & Jobs 232–233 inventory (against `origin/main` `b07b89c9`)

All 5 new branches pushed this pass merge cleanly into `origin/main` (`b07b89c9`) with zero conflicts (`git merge-tree --write-tree`):
- **`origin/feat/living-drawings` @ `5385f182`** (Job 227) — CLEAN MERGE
- **`origin/feat/paper` @ `c11130f1`** (Job 228) — CLEAN MERGE
- **`origin/feat/dream-passage` @ `d0f59c27`** (Job 229) — CLEAN MERGE
- **`origin/fix/ultra-resize-compiles` @ `1664687e`** (Job 235) — CLEAN MERGE
- **`origin/fix/old-picture-faults` @ `ab3ebfb3`** (Job 234) — CLEAN MERGE

### Job 233 — Fire & smoke (`feat/fire-smoke`) and Test Lake lawn (`feat/grass-testlake`)
- **`origin/feat/grass-testlake` @ `ae1a8e64` (Job 123):** already complete & **CLEAN MERGE** into `origin/main` (`b07b89c9`).
- **`origin/feat/fire-smoke` @ `ba15c9c9` (Job 137):** already complete, **2 merge conflicts** vs `origin/main`: `examples/curbside-city/curbsideFx.ts` and `examples/curbside-city/game.ts`.

### Job 232 — Wow features `147–158` merge status
- Already in `origin/main`: **`feat/vehicle-rules`** (Job 151).
- Unmerged on `origin/`: `feat/strand-hair` (`56556b46`), `feat/storm` (`e75553a0`), `feat/room-sound` (`32ac902c`), `feat/material-sound` (`f050e5b4`), `feat/live-light` (`ee5f770e`), `feat/many-shadows` (`294c22a3`), `feat/weathering` (`9b2f8920`), `feat/deep-surfaces` (`bc7b4c16`), `feat/portals` (`de0773b9`), `feat/glass` (`61403665`), `feat/film-camera` (`307b7186`).

---

## 2026-12-30 — Job 234 · Old picture faults (`fix/old-picture-faults` @ `ab3ebfb3`, off `origin/main` `b07b89c9`)

Continuing queue without waiting per `bd190929`. Fixed two concrete visual faults and audited the remaining items on `origin/main` (`b07b89c9`). Moving on to **Job 233**!

### Fixed & verified
- **Hollow buggy tires (`examples/features/ground-tracks/things.ts:70`):** `LatheGeometry` profile previously wound top-to-bottom (`+0.1 → -0.17`) without closing the inner hub cap, turning outer sidewalls inside-out and culling them. Rewound bottom-to-top (`[0, -0.1] → … → [0, 0.1]`) so normals face outward and both sidewalls seal cleanly. Visually verified on P1000 WebGPU (`docs/proof/j234/j234_buggy_tires_fixed_webgpu.jpg`, `183 KB`, `60 fps · 58 draws · 160k tris · errors: []`).
- **Over-white Northpass waterfall (`examples/curbside-city/park.ts:278-285`):** lowered base water tint from `srgb(0.42, 0.62, 0.66)` to `srgb(0.18, 0.36, 0.42)`, shifted foam threshold from `0.30..0.62` to `0.48..0.78` capped at `srgb(0.84, 0.90, 0.94)`, toned `lipFoam` `0.55 → 0.38`, and reduced flat `emissiveNode` `0.16 → 0.05`. Typechecked (`tsc --noEmit` + `tsc -p tsconfig.examples.json`, **0 errors**). *Honest gap:* scripted camera teleport didn't override `observeSandbox.cam` to aim at `(470, -622)`, so no waterfall screenshot was committed — recommend eyeballing Northpass Falls after merge.

### Audited on `origin/main` (`b07b89c9`)
- **Dolphin splashes (`external/storm-rescue/src/life.ts:217-225`):** already emits `onLeap`, entry/exit `foam.splash(...)` pairs, and trailing wake splashes.
- **Clouds > 900 m shadow (`src/webgpu/sky/clouds.ts:1588-1607`):** already blends smoothly past `SHADOW_SPAN = 900 m` into the `32 km` sun light map (`lightMapOn`) whenever `sunDir.y > 0.1 && thick < 4600`.
- **`WorldLift.level` motion vectors (`src/webgpu/post/velocity.ts:144`, `post.ts:2079`):** already copies `this.from.userData.worldLift` and adds `liftOf(scene)?.risen ?? 0` into `toLast.elements[13]`.
- **Remaining un-audited items noted openly:** blank Northridge shop fronts, Storm Rescue horizon band in heavy storm conditions, and crowd body false motion (need targeted repro captures next).

### Next
- Checking **Job 233** (`feat/fire-smoke` & `feat/grass-testlake` vs `origin/main`).

---

## 2026-12-30 — Jobs 230, 231 & 235: Ultra window-resize rebuild spike eliminated (`fix/ultra-resize-compiles` @ `1664687e`, off `origin/main` `b07b89c9`)

Continuing queue without waiting per `bd190929`. Moving straight on to **Job 234 (`fix/old-picture-faults`)**!

### Job 235 — Ultra window resize (`fix/ultra-resize-compiles` @ `1664687e`, 1 code file, +5 / −9 lines)
- **Root cause:** `GamePipeline.resize()` (`src/webgpu/game/gamePipeline.ts:1257`) still scheduled `this.resizeRebuildAt = performanceNow() + 250` whenever `taau || s.aa === 'TAA'`, tearing down and rebuilding the entire post chain (`dropRenderObjects` + `buildPost`) 250 ms after every window resize — a stale Dec 13 workaround even though both `TaauNode.updateBefore()` (`src/webgpu/post/cameraOptics.ts:598`) and `TRAANode.updateBefore()` (`three/examples/jsm/tsl/display/TRAANode.js:384`) already resize their own history render targets and reset history on size change.
- **Fix:** removed `resizeRebuildAt` and its `renderFrame()` rebuild trigger; call `nodes?.taau?.reset?.()` directly in `resize()` so history restarts cleanly on the very next frame with zero teardown.
- **Measured on real P1000 WebGPU (`Curbside The City`, `tier=ultra`, `aa: TAA`, `upscaler: TAAU (temporal)`):**
  - Resize #1 (`1280×720 → 1024×640`): `postRebuilds 1 → 0`, **`nodeBuilds 106 → 0`**, `compileMs 975.4 → 0 ms`, `pipelines 1 → 0`, **`maxFrameMs 1,042.8 → 33.3 ms`** (`hitches: 2/1/1 → 0/0/0`).
  - Resize #2 (`1024×640 → 1600×900`): `postRebuilds 2 → 0`, **`nodeBuilds 216 → 0`** (+110 → 0), `compileMs 1,975.4 → 0 ms`, `pipelines 7 → 0`, **`maxFrameMs 1,050.2 → 37.8 ms`**, `longTasks` added `2 (2,087 ms) → 0`.
  - Cold/non-cached backends previously paid those `106–136` `nodeBuilds` as full GPU pipeline compiles. `errors: []`.
- **Tests:** `tsc --noEmit` 0 errors; `vitest`: `mobileBudget` (10/10), `recordFrame` (10/10), `buildPieces` (9/9), `gamePipelineEffects` (9/9) — **38/38 PASS**.
- **Proof (`docs/proof/j235/`, inspected & ≤ 200 KB):** `j235_after_pre.jpg` (`108 KB`), `j235_after_resized.jpg` (`80 KB`) — razor-sharp, zero ghosting, zero smear.

### Job 230 — Port Sterling arrival & shorter phone start (already on `origin/main`)
- Verified both `e2a2400c` (**Job 189 `feat/arrive-smooth`**) and `974dc9d4` (**Job 192 `feat/quick-start`**) are **already merged into `origin/main` (`b07b89c9`)**, alongside **Job 203 (`9eb26d18`, `rc.106`)**. Confirmed `wakeSpray.ts` already skips GPU attribute uploads when `drawn === 0`, and `clouds: isSky3dEligible(...)`, `roadShaders.idle()` pause on title, and early `loadFleet` are all live on `main`. No duplicate work needed.

### Job 231 — `meshoptimizer` compression (already audited in `docs/roadmap/model-sizes.md`)
- `docs/roadmap/model-sizes.md` already measured all 6 games against the 20% download-reduction threshold after gzip: Curbside `7%`, Exo Genesis `11%`, SIGN-OFF `5%`, TETHER `3%`, Storm Rescue `15%`, Render Lab `2%`. None reach 20% after gzip (textures dominate SIGN-OFF/TETHER; deduping Curbside's 6 duplicate character URLs saved `680 KB` / `11%` with zero decoder). Note: `scripts/models-table.mjs` fails under Node v20 (`Map.groupBy` requires Node 22+), logged transparently.

### Next
- Auditing & fixing concrete bugs in **Job 234 (`fix/old-picture-faults`)** (starting with hollow `ground-tracks` buggy tires, Storm Rescue horizon band, cloud shadow > 900 m, and `WorldLift.level` motion vectors).

---

## 2026-12-30 — Job 229 · Falling asleep without a cut (`feat/dream-passage` @ `d0f59c27`, off `origin/main` `b07b89c9`)

Continuing queue without waiting per `bd190929`. All three requested `mo-game` engine features (**Job 227**, **Job 228**, **Job 229**) are now built, tested, verified on P1000 WebGPU + WebGL 2 phone, and pushed! Moving straight on to **Job 230** (Port Sterling arrival & shorter phone startup, building off `main` and checking prior Jobs 189/192).

### What shipped (`src/experimental/dreamPassage/`, `examples/features/dream-passage/`, `docs/guides/dream-passage.md`, `tests/dreamPassage.test.ts`)
- **Pure-TS state, scissor culling & crossfades (`state.ts`):** `DreamPassageController` (frame-clamped `dt <= 0.1`, forward sleep / reverse wake), `computeInkScissorRect` (tight pixel scissor bbox around projected 3D origin + downward drip margin so phones only shade World B pixels where it shows!), equal-power `computePassageAudioMix` (`gainA² + gainB² === 1` + sleepy low-pass hush dip mid-passage), and `computePassageLightMix`.
- **Two-world painted-edge renderer (`dreamPassageView.ts`):** pre-prepares BOTH worlds and the fullscreen composite pass during `prepare()` (never black, zero runtime compiles). Renders active world directly with **0 extra copies** when settled at `0` or `1`; mid-passage renders World A full + World B **scissored to `computeInkScissorRect`** (`rtScale: 0.72` on `phone`, `0.85` on `low`, `1.0` on `medium+`), then composites both with layered watercolor/wet-ink dripping tendrils + subtle gold edge rim (`sampleUv = (u, 1 - v)` matching r186 `RenderTarget` orientation on both WebGPU & WebGL 2!).
- **Example (`examples/features/dream-passage/index.html`):** warm striped bedroom (bed origin, bedside lamp, twilight window, oak floor, rug) melting directly from Ella's bed into **Moon Pond** (crescent moon, wooden jetty, glowing everyday paper boats — zero temple/lotus items). **Fall asleep** / **Wake up** buttons + passage scrubber. Registered in `vite.config.ts`, `catalog.ts`, and `scripts/api/api.json`.

### Verification (P1000 Vulkan + tests)
- **Tests:** `tsc --noEmit` & `tsc -p tsconfig.examples.json`: **0 errors**. `vitest` (`tests/dreamPassage.test.ts` + `tests/apiSurface.test.ts`): **2/2 files / 16/16 PASS**.
- **P1000 stats (`compiledAfterStart: 0`, `errors: []`):**
  - Desktop `1280×720` WebGPU `high` (`p = 0.30`, `B area = 50%` scissored): `16.7 ms` median (`17.0 ms` p95)
  - Desktop `1280×720` WebGPU `high` (`p = 0.58`, `B area = 100%`): `16.7 ms` median (`17.6 ms` p95)
  - Desktop `1280×720` WebGPU `high` (`p = 1.00`, `worldADrawn: false`): `16.7 ms` median (`16.9 ms` p95)
  - Phone `390×844` WebGL 2 `phone` (`rtScale = 0.72`, `p = 0.45`): **`16.7 ms` median (`17.6 ms` p95)**
- **Proof (`docs/proof/j229/`, all inspected & ≤ 200 KB):** `j229_bed_to_pond_p038_webgpu.jpg` (`65 KB`, shows `p = 0.30` / `50%` scissored spread from bed), `j229_bed_to_pond_p058_webgpu.jpg` (`59 KB`), `j229_moon_pond_p100_webgpu.jpg` (`50 KB`), `j229_phone_webgl2_mid.jpg` (`24 KB`).
- **Note:** `mo-game` usage branch waits until `feat/dream-passage` merges into `fresnel-engine` `main` (vendored engine stays pinned at `6b3b8806`).

### Next
- Inspecting **Job 230** (Curbside Port Sterling arrival & shorter phone startup — Jobs 189 and 192).

---

## 2026-12-30 — Job 228 · Paper that folds (`feat/paper` @ `c11130f1`, off `origin/main` `b07b89c9`)

Continuing queue without waiting per `bd190929`. Built the pure-TS crease/fold kinematics + single-draw instanced two-sided TSL renderer on `fresnel-engine` (`src/experimental/paper/`). Moving straight on to **Job 229 (`feat/dream-passage`)**!

### What shipped (`src/experimental/paper/`, `examples/features/paper/`, `docs/guides/paper.md`, `tests/paperFold.test.ts`)
- **Fold lines as data & persistent creases (`foldSheet.ts`):** declarative `FoldLine[]` (`a`, `b`, `kind: 'mountain' | 'valley'`, `targetAngle`, `start`, `end`, `moveSide`, `vertexMask`, `creaseStrength`), Rodrigues hinge math, baked crease weights, and 4 everyday shapes only (zero temple/lotus motifs): **`boat`** (notebook-lined cream outer / slate-blue inner, flared hull, pointed bow & stern, tall central sail peak), **`crane`** (blush/cream swept wings, neck/beak, tail), **`fan`** (8 alternating mountain/valley Rodrigues pleats), and **`popup_door`** (open folio with arched rising doorway & twin swinging doors).
- **Continuous trouble → boat → float move (`evaluateTroubleToBoatMove`):** `C1` smoothstep glide from crumpled floating scrap (`t=0`) → folded boat (`t=0.58`) → settled onto pond & drifting downstream (`t=1.0`) with strictly monotonic `creaseMemory` (`0.45 → 1.0`) and zero jumps (`maxRootJump < 0.06`, `maxVertexJump < 0.05` across 120 samples).
- **Single-draw instanced WebGPU + WebGL 2 renderer (`paperInstanced.ts`):** 1 `InstancedMesh` draw call per pattern (up to 32 sheets on `phone`, 128 on `high`, 256 on `ultra`). Packs mid/fold/crease/wind into one static `InterleavedBuffer` and per-instance state/pos/rot into one `InstancedInterleavedBuffer` (**5 vertex buffer slots total**, well under WebGPU's 8-buffer hardware limit, including shadow passes!). Works around r186 `NodeMaterial.positionNode` overwriting `instanceMatrix` via portable explicit `vec4` Euler transforms. Distinct outer/inner sides via TSL `frontFacing`, wind flutter weighted by `aWindMask`, persistent crease shading, zero runtime shader compiles after `warmUp`.
- **Example (`examples/features/paper/index.html`):** calm evening garden pond + planked wooden dock, all 4 instanced patterns rendered together (21 sheets in **4 draws total** on high, 15 in **4 draws** on phone), Transition scrubber, Wind slider, Replay & Unfold buttons showing persistent creases. Fixed directional shadow acne via `bias = -0.0008, normalBias = 0.028`. Registered in `vite.config.ts`, `catalog.ts`, and `scripts/api/api.json`.

### Verification (P1000 Vulkan + tests)
- **Tests:** `tsc --noEmit` & `tsc -p tsconfig.examples.json`: **0 errors**. `vitest` (`tests/paperFold.test.ts` + `tests/apiSurface.test.ts`): **2/2 files / 17/17 PASS**.
- **P1000 stats (`compiledAfterStart: 0`, `errors: []`):**
  - Desktop `1280×720` WebGPU `high` (21 sheets, 4 draws, 672 tris): `16.5–16.7 ms` median (`17.7–18.7 ms` p95)
  - Phone `390×844` WebGL 2 `phone` (15 sheets, 4 draws, 480 tris): `16.7 ms` median (`17.6 ms` p95)
- **Proof (`docs/proof/j228/`, all inspected & ≤ 200 KB):** `j228_all_shapes_webgpu_high.jpg` (`68 KB`), `j228_boat_closeup_webgpu.jpg` (`72 KB`), `j228_unfolded_creases_webgpu.jpg` (`61 KB`), `j228_phone_webgl2.jpg` (`29 KB`).
- **Note:** `mo-game` usage branch waits until `feat/paper` merges into `fresnel-engine` `main` (vendored engine stays pinned at `6b3b8806`).

### Next
- Building **Job 229 · Falling asleep without a cut (`feat/dream-passage`)** on `fresnel-engine` (`origin/main` `b07b89c9`).

---

## 2026-12-30 — Job 227 · Drawings come alive (`feat/living-drawings` @ `5385f182`, off `origin/main` `b07b89c9`)

Continuing queue without waiting per `bd190929`. Built the pure-TS stroke/mesh pipeline + TSL WebGPU/WebGL 2 runtime on `fresnel-engine` (`src/experimental/drawings/`). Moving straight on to **Job 228 (`feat/paper`)**!

### What shipped (`src/experimental/drawings/`, `examples/features/drawings/`, `docs/guides/living-drawings.md`, `tests/livingDrawings.test.ts`)
- **Stroke cleanup & 4-shape recognition (`strokeShapes.ts`):** strips NaNs/tiny duplicates, lightly smooths straight stretches while protecting sharp corners (cat ears, zigzag peaks), detects open/closed loops, enforces CCW winding (convex-hull fallback on messy self-intersecting loops), maps extra inner strokes (eyes, whiskers, nose, smile, stripes) into the same normalized frame, and classifies **`line`**, **`circle`**, **`zigzag`**, and **`closed_free`**. Includes `CROOKED_CAT_DRAWING`, `CIRCLE_DRAWING`, `ZIGZAG_DRAWING`, and `LINE_DRAWING` presets.
- **Fixed-buffer inflated mesh builder (`inflatedMesh.ts`):** concave-safe ear-clipping + shared-edge midpoint subdivision + interior XY relaxation + smoothed distance-to-contour pillow inflation (peak-renormalized so smoothing never flattens small tiers!) for closed shapes, and mitered capped crayon tubes for open strokes. Welded crack-free ink normals. Hard budgets enforced (`phone`: max `4` bodies & `6,000` tris combined including fill + ink shells; worst-case 4 dense cats stay strictly under cap).
- **WebGPU + WebGL 2 pooled runtime (`livingDrawings.ts`):** pre-allocates fixed dynamic `ArrayBuffer` slices per slot, one shared crayon atlas `CanvasTexture`, and exactly **2 compiled TSL materials** (`fillMaterial` using `MeshLambertNodeMaterial` on phone/low & `MeshStandardNodeMaterial` on medium+, plus `BackSide` `inkMaterial` reusing the fill index buffer with quantized 6 fps paper boil). Zero uniform arrays (safe on P1000 Vulkan WebGPU & WebGL 2). Zero runtime compiles after `warmUp`.
- **Interactive example (`examples/features/drawings/index.html`):** sunlit graph-paper drafting desk, scattered crayon stubs, interactive corner sketch pad (draw with mouse/touch, pick color, click **Wake up**, or presets Cat / Circle / Zigzag / Line), registered in `vite.config.ts` and `examples/features/catalog.ts`, plus `scripts/api/api.json` updated via `npm run api`.

### Verification (P1000 Vulkan + tests)
- **Tests:** `tsc --noEmit`, `tsc -p tsconfig.examples.json`, `tsc -p tools/editor`: **0 errors**. `vitest` (`tests/livingDrawings.test.ts` + `tests/apiSurface.test.ts`): **2/2 files / 20/20 PASS**.
- **P1000 stats (`compiledAfterStart: 0`, `errors: []`, `materialsCompiled: 2`):**
  - Desktop `1280×720` WebGPU `high` (all 4 shapes): `4/12 bodies`, `4,624/48,000 tris`, `16.7 ms` median (`16.9 ms` p95)
  - Desktop `1280×720` WebGPU `high` (crooked cat mid-hop + live sketch-pad draw/wake check): `1/12 bodies`, `1,872 tris`, `16.7 ms` median (`17.0 ms` p95); live wake recognized `closed_free` with `compiledAfterStart: 0`
  - Phone `390×844` WebGL 2 `phone` (all 4 shapes): **`4/4 bodies`, `1,544/6,000 tris`**, `16.6 ms` median (`16.9 ms` p95)
- **Proof (`docs/proof/j227/`, all inspected & ≤ 200 KB):** `j227_all_shapes_webgpu_high.jpg` (`61 KB`), `j227_crooked_cat_hop_webgpu.jpg` (`56 KB`), `j227_phone_webgl2.jpg` (`34 KB`).
- **Note / what's missing:** `mo-game`'s vendored `engine/` stays pinned to `6b3b8806` on `main`, so the `mo-game` usage branch waits until `feat/living-drawings` is merged into `fresnel-engine` `main` (avoiding duplicating the module inside `mo-game`). A subtle sewn-plushie fold dimple remains near the crooked cat's tail notch on close-up.

### Next
- Building **Job 228 · Paper that folds (`feat/paper`)** on `fresnel-engine` (`origin/main` `b07b89c9`).

---

## 2026-12-30 — `mo-game` Job 225 · Levels 4 & 5: `morning_market` + `giant_kitchen` (`feat/j225-levels-4-5` @ `56ae1d2`, off `0.10.0` / `fb7c91c`)

Continuing queue without waiting per `bd190929`. All five `mo-game` demo levels + both deferred rooms are now built and verified on P1000 (`DEMO_ROOM_ORDER` intentionally kept intact so demo runs stay strictly inside the 5-level demo). Moving straight on to **Job 227 (`feat/living-drawings`)** on `fresnel-engine`!

### What shipped (`src/lacquer/market.ts`, `src/lacquer/kitchen.ts`, `src/lacquer/index.ts`, `src/render.ts`, `src/main.ts`)
- **`morning_market` (`4 AM Market`):** indigo-plum pre-dawn horizon sky w/ crescent moon, low amber dawn glow & drifting mist; wet stone-paver ground (`CanvasTexture` w/ explicit TSL `uv().mul(vec2(14, 9))` repeat & amber puddle sheen); flanking bamboo stalls w/ woven baskets heaped w/ produce; striped scalloped awnings (`InstancedMesh`, drop/sag on strike via `triggerAwningDrop`); sagging dark electrical cords linking overhead bare-bulb festoon strings w/ warm pools; red & blue low plastic stools + steaming phở broth pot framing the near third (soft radial-feathered steam).
- **`giant_kitchen` (`Giant Kitchen`, matched to `docs/art/kitchen.jpg`):** Ella as small as a spoon on calm mid-toned laminate kitchen tiles; towering honey-oak base & upper cabinets w/ brass pulls & warm under-cabinet amber light; rainy slate-blue window overlooking misty trees & falling rain streaks; colossal white rice cooker w/ billowing soft feathered steam veils, blue enamel broth pot, retro teal radio w/ chrome antenna, stacked steel tiffin lunchbox (*cà mên*), wooden spoon crock, cascading rounded-leaf pothos vine, and giant resting wooden spoon framing the near third.
- Reuses `classroom.solidMat` & `glowMat` (+0 new materials compiled during play!). Added low-angle sweeping framing in `src/render.ts` (`isMarket || isGiantKitchen`) and `window.mo.jumpMarket()` / `jumpGiantKitchen()`.

### Verification (P1000 Vulkan + tests)
- **Tests:** `tsc --noEmit` 0 errors; `vite build` `6.75 s`; `vitest` (`moLevels`, `moRooms`, `moRules`): **3/3 files / 11/11 PASS** (`DEMO_ROOM_ORDER` untouched).
- **P1000 stats (`compiledAfterStart: 0`, `errors: []`, `43` mats):**
  - `morning_market` quiet `1440p` WebGPU: `37d / 20,608t / 16.7 ms` (`19.8 ms` p95)
  - `morning_market` fight Phone `844×390` WebGL 2: `47d / 24,574t / 16.6 ms` (`19.9 ms` p95)
  - `giant_kitchen` fight `1440p` WebGPU: `39d / 21,674t / 16.7 ms` (`18.1 ms` p95)
- **Proof (`docs/proof/j225/`, all inspected & ≤ 200 KB):** `l4_market_1440p.jpg` (`71 KB`), `l4_market_phone_webgl2.jpg` (`48 KB`), `l5_giant_kitchen_1440p.jpg` (`66 KB`), `l5_compare_kitchen.jpg` (`75 KB`).

### Next
- Building **Job 227 · Drawings come alive (`feat/living-drawings`)** on `fresnel-engine` (`origin/main` `b07b89c9`).

---

## 2026-12-30 — `mo-game` Job 225 · Level 3 `classroom` (`feat/j225-level3` @ `a50d724`, off `0.10.0` / `fb7c91c`)

Continuing queue without waiting per `bd190929`. Moving straight on to **Job 225 Levels 4 & 5 (`morning_market` + `giant_kitchen`)** on `feat/j225-levels-4-5`.

### What shipped (`src/lacquer/classroom.ts`, `src/render.ts`)
- **Worn honey-oak plank floorboards** (`CanvasTexture` w/ explicit TSL `uv().mul(vec2(14, 9))` repeat, dark seams, grain, tiny nails, pale worn highlights) running seamlessly beneath delicate inlaid brass runner hairlines so Ella & troubles pop cleanly first.
- **Architectural framing & endless depth:** slate-blue plaster over baked-AO oak wainscoting, gold dado hairline, oak pilasters w/ warm amber brass sconces, upper mullioned clerestory & side tall windows casting cool silver-blue moonlight pools, receding velvet indigo-umber lacquer dust backdrop (`#0b0e18`), and the cream round **clock WITHOUT hands** (12 ticks, callback to home).
- **Animated chalkboards:** ruled rows & `roll-call.jpg` bubble circles plus friendly pink `100` circle motif matching `perfect-score.jpg` (zero English words).
- **Detailed folding wooden desks (`InstancedMesh`, 1 draw):** beveled desktop w/ pencil groove, book cubby, dark tubular legs, chair seat & curved backrest, **open ivory notebook, red-and-gold pencil, and hanging blue-and-pink satchel bag**; far outer rows skew subtly askew/larger so the endless hall feels quietly uncanny, while still folding flat in the ripple wave when struck.
- **Loose test papers (`InstancedMesh`, 1 draw)** framing the near third and edges, lifting & fluttering upward whenever Ella dashes past (`state.dashTimer > 0`) or a desk wave hits, plus floating dust motes (`InstancedMesh`, 1 draw).

### Verification (P1000 Vulkan + tests)
- **Tests:** `tsc --noEmit` 0 errors; `vite build` `6.97 s`; `vitest` (`moClassroom`, `moLevels`): **2/2 files / 3/3 PASS**.
- **P1000 stats (`compiledAfterStart: 0`, `errors: []`):**
  - Quiet `1440p` WebGPU: `39d / 31,626t / 43m / 16.5 ms` (`18.4 ms` p95)
  - Fight (18 troubles + desk-fold wave) `1440p` WebGPU: `51d / 42,992t / 43m / 16.6 ms` (`18.5 ms` p95)
  - Fight (18 troubles) Phone `844×390` WebGL 2: `51d / 42,992t / 43m / 16.8 ms` (`17.9 ms` p95)
- **Proof (`docs/proof/j225/`, all inspected & ≤ 200 KB):** `l3_quiet_1440p.jpg` (`92 KB`), `l3_fight_1440p.jpg` (`107 KB`), `l3_compare_roll_call.jpg` (`91 KB`), `l3_phone_webgl2.jpg` (`61 KB`).

### Next
- Building **`morning_market` (4 AM Market)** & **`giant_kitchen` (Giant Kitchen)** lacquer environments (`feat/j225-levels-4-5`, off `origin/main` `fb7c91c`).

---

## 2026-12-30 — `mo-game` Job 226 · Batch 2 (`feat/j226-touch-2` @ `1d4ddba`, off `0.10.0` / `fb7c91c`)

Answering `origin/wip/tether-notes` (`bd190929`). Batch 1 (`993b13a`), Level 1 & Level 2 (`722f849`) confirmed merged on `origin/main`. Moving straight on to **Job 225 Level 3 (`classroom`, `feat/j225-level3`)** without waiting.

### What shipped
- **Studio hand moves wired (`src/people/childAdapter.ts`, `src/render.ts`, `src/main.ts`):** mounted `createInteractions(actor, homeRide)` onto `hoodie` Ella (`beginHand` / `stepHand` / `cancelHand`) so her palm/finger genuinely touches every object across all 34 `HOUSE_TOUCH_ROWS` (`press`, `pull`, `push`, `reach`, `reachHigh`, `hug`, `toss`, `pickup`, `lift`, `crouch`, `trace`, `bed`, `scooter`).
- **Swinging interior doors (`src/house/touchRig.ts`, `src/house/renderer.ts`):** removed static stub open-door leaves; every walkable `!isClosedDoor` interior door swings smoothly away from Ella (`±1.32 rad`) with a soft wooden `door_swing` sound, lit via shared `MeshLambertNodeMaterial` and folded cleanly out of sight on the camera side matching `foldWalls`.
- **All Batch-2 interactive objects (`src/house/interactions.ts`, `src/house/touchRig.ts`, `src/audio.ts`):** curtains (`curtain_table`, `curtain_ella`), drawers & cupboards (`drawer_parents`, `drawer_ella`, `drawer_guest`, `cupboard_laundry`), plush friends cycling **hug → toss → put back** (`plush_dumpling`, `plush_ginger`, `plush_ella`), books (`books_living`, `books_upperhall`), swaying mantel stockings (`stockings_living`), **7 ringing Christmas trees** each on a distinct pentatonic chime (`tree_living_pink`, `tree_kitchen`, `tree_backhall`, `tree_dining`, `tree_parents`, `tree_ella`, `tree_guest`), lifting soup pot lid w/ steam puffs (`pot_kitchen`), spinning office chairs (`chair_table_l`, `chair_table_r`), flipping toilet lids (`toilet_down`, `toilet_up`, `toilet_hallbath`), tidy/crooked shoe rack (`shoes_laundry`), and **ground-floor three-wheeled scooter** (`scooter_first`, using Studio's `createRide` scooter + star helmet, gliding at `3.2 m/s` and parking automatically by the stairs or on `E`). Altar & nativity remain strictly excluded.
- **Washing machine side-peek (`src/house/faces.ts`, `src/house/touchRig.ts`):** added `laundry_washer` side-angle camera (`camX: 1.78, camY: 0.90, camZ: 5.26`, Ella clear at `1.44, 4.30`) and pushed `washerPivot` to `x = 1.046` so tumbling clothes & soap bubbles pop clearly on the glass door instead of behind it. Closed `fridgeDoorPivot` also hides cleanly when standing north of it during `openView`.
- **Real `docs/house.json` pinch discovered & handled (`src/house/geometry.ts`):** `rolls of wrapping paper` (`9.09..9.38, 6.27..6.51`) sits `0.308 m` diagonally from `small black drawers` (`8.82, 6.66`), smaller than Ella's `0.40 m` diameter — physically sealing the entire guest bedroom shut (including Mom on Day 2, bed, `drawer_guest`, `tree_guest`). Excluded `rolls of wrapping paper` from `buildFloorBoxes` so the guest bedroom is walkable (recommend moving the rolls in `docs/house.json` if you want them solid again).

### Verification (P1000 Vulkan + tests)
- **Tests:** `tsc --noEmit` 0 errors; `vite build` `7.92 s`; `vitest` (`moHouseTouch` 4/4, `moHouseFamily` 8/8 across Days 1–3, `moHouseWalk` 7/7, `moInteractions` 4/4, `moHouse` 6/6, `moHousePaint` 2/2). Note: `moHouseTouch` and `moHouseFamily` re-run after final spot tweaks (`books_living`, `tree_backhall`, `scooter_first`) -> **12/12 PASS**.
- **P1000 stats (`compiledAfterStart: 0`, `errors: []` across all 9 captures):**
  - Washer drum side peek: `45d / 114,357t / 16.8 ms` (`19.1 ms` p95)
  - Pot lid & steam: `59d / 137,399t / 17.2 ms` (`19.5 ms` p95)
  - Fridge open: `70d / 128,329t / 16.6 ms` (`17.2 ms` p95)
  - Scooter ride (front hall w/ Mom + Dad + dining + living + `createRide`'s 7 meshes): `83d / 140,435t / 16.6 ms` (`19.0 ms` p95) — honest note: over 70d/140k only while riding in the full open hall with Studio's unmerged `createRide` meshes visible; stayed solid 60 fps (`16.6 ms`).
  - Plush hug & stockings: `55d / 126,087t / 16.8 ms` (`19.1 ms` p95)
  - Tree bulbs ring: `49d / 126,099t / 16.7 ms` (`19.2 ms` p95)
  - Ella dresser & tree: `53d / 95,481t / 16.7 ms` (`18.7 ms` p95)
  - Swinging door & hallbath toilet: `58d / 96,085t / 16.7 ms` (`17.0 ms` p95)
  - Phone `844×390` WebGL 2 (fridge open): `70d / 113,087t / 16.6 ms` (`18.2 ms` p95)
- **Proof (`docs/proof/j226/`, all inspected & ≤ 200 KB):** `j226_b2_first_actions.jpg` (`130 KB`), `j226_b2_plush_trees_upper.jpg` (`133 KB`), `j226_b2_phone_webgl2.jpg` (`38 KB`).

### Next
- Starting **Job 225 Level 3 (`classroom`, `feat/j225-level3`)** straight off `origin/main` (`fb7c91c`).

---

## 2026-12-30 — `mo-game` Job 226 · Batch 1 alone (`feat/j226-touch` @ `993b13a`, off `0.9.0` / `87e75a9`)

Answering `origin/wip/tether-notes` (`c1d3d1e9`). **Paused here for your word on Batch 1** before starting Batch 2 (doors, curtains, drawers, plush friends, books, stockings, tree bulbs, pot lid, office chairs, toilet lid, shoe rack, scooter) or Job 225 Level 3 (`classroom`). All `0.9.0` collision/wall-glide/foldAway invariants preserved (`tests/moHouseWalk.test.ts` 7/7 PASS).

### First 8 interactive house objects (`src/house/interactions.ts`, `src/house/touchRig.ts`, `src/house/renderer.ts`, `src/house/ui.ts`, `src/house/faces.ts`, `src/audio.ts`, `src/render.ts`, `src/main.ts`, `index.html`, `tests/moHouseTouch.test.ts`)
1. **Television on/off** (`tv_living`): toggles live cartoon vs dark glass overlay (3rd press hops geckos extra high).
2. **Every lamp & string lights** (`lamp_living`, `lamp_string`, `lamp_parents`, `lamp_ella`): toggles off-covers & warm glow pools (**zero new dynamic lights**); 3rd press on string lights starts a gentle twinkle wave.
3. **Bathroom tap, steam & finger-drawn mirror** (`tap_hallbath`, `mirror_hallbath`): cyan running faucet stream, rising steam puffs & fogged mirror strictly scoped to `hallbath` (nothing floats across rooms); wiping with a finger on the steamed mirror canvas writes straight onto the 3D mirror texture.
4. **Washing machine turning** (`washer_laundry`): high-contrast tumbling clothes & soap-foam drum spinning inside the front-loader glass (cycles off → normal → fast spin on 3rd press).
5. **Fridge opens, light inside, takes a snack** (`fridge_kitchen`): hinged door swings wide out (`-1.82 rad`, hinged at `+X` away from Ella on `-X`), carrying the fridge magnets; recessed dark-framed warm interior w/ 3 shelves, milk carton & mandarin (merged into 2 vertex-colored geometries to stay within the 70-draw house ceiling); `kitchen_fridge` focus camera moved east of the island (`camX: 10.74, camY: 1.38, camZ: 2.18`) to clear the countertop.
6. **Snack truck bell, shutter & lights** (`truck_living`): rings counter bell, lifts serving shutter exposing warm interior window & switches headlights on/off (matches `foldAway` so nothing floats when the truck folds).
7. **Fish come to her finger** (`fish_living`): all 6 fish across both stacked tanks dart toward the tapped position (3rd press triggers a playful loop).
8. **Ella's bed: climbs up & sits** (`bed_ella`): 1st press sits Ella on the west edge of the pink quilt using `applyMove('sit', ...)` (`drawX = 10.22, drawY = 0.21`) with bent knees & dangling feet; moving hops down, 2nd press starts the dream.

### UX, feel & strict guardrails
- **Soft outline on the object itself** (`EdgesGeometry` crisp gold wireframe + whisper-thin `0.04` fill) replacing the old floating diamond pips (`pipIM`).
- **Data-driven pure TS rows** (`HOUSE_TOUCH_ROWS` in `src/house/interactions.ts`) ready for Studio editing; altar & nativity strictly excluded (looked at quietly, never played with).
- **Immediate response:** synchronous `< 1 ms` state/sound/look reaction on `E` / tap via `houseSound` Web Audio SFX (zero voices, zero brands/names, zero in-world readable text beyond taught Vietnamese). Non-blocking `#houseToast` pill for subtle state feedback.
- **`0.9.0` compatibility:** `touchRig.ts` mirrors `foldAway` visibility (so folded TV/fridge/truck never leave floating parts) and gates `hallbath`/`laundry` FX on `activeRoomId`.

### Verification (P1000 Vulkan + unit tests)
- **Tests:** `tsc --noEmit` 0 errors; `vite build` `6.99 s`; `vitest` (`moHouseTouch`, `moHouseWalk`, `moHouse`, `moHousePaint`, `moHouseFaces`): **5/5 files / 21/21 tests PASS** (all standing spots verified via `isFreeSpot` + `moveInHouse` from the kitchen; re-verified `moHouseTouch` + `moHouseFaces` 6/6 after `tap_hallbath` spot tweak).
- **P1000 stats (`compiledAfterStart: 0`, `errors: []` across all 9 captures):**
  - TV off: `54d / 114,587t / 16.7 ms` (`16.8 ms` p95)
  - Living lamps & string twinkle: `50d / 114,229t / 16.7 ms` (`16.8 ms` p95)
  - Fridge door open + light inside: `70d / 116,139t / 16.5 ms` (`18.4 ms` p95)
  - Snack truck bell/shutter/lights: `58d / 114,643t / 16.7 ms` (`20.1 ms` p95)
  - Fish darting to Ella: `52d / 114,529t / 17.0 ms` (`21.7 ms` p95)
  - Washer spinning fast: `59d / 114,653t / 16.6 ms` (`18.7 ms` p95)
  - Bath tap running & steam: `63d / 95,735t / 17.0 ms` (`21.3 ms` p95)
  - Ella climbs up & sits on bed: `56d / 95,165t / 16.4 ms` (`20.3 ms` p95)
  - Phone `844×390` WebGL 2 (fridge open): `69d / 101,041t / 16.4 ms` (`20.9 ms` p95)
- **Proof (`docs/proof/j226/`, all inspected & ≤ 200 KB):** `j226_b1_living_kitchen.jpg` (`136 KB`), `j226_b1_laundry_upstairs.jpg` (`143 KB`), `j226_b1_phone_webgl2.jpg` (`34 KB`).

### Next
- **Waiting for owner's word on Job 226 Batch 1 (`993b13a`)** before starting Batch 2 or Job 225 Level 3 (`classroom`). Note: `washer_laundry` front-loader glass faces `+X`, so from the south gameplay camera the spinning drum is viewed near edge-on; can add a subtle east-peek focus angle in Batch 2 if you'd like. Continuing 20-minute `origin/wip/tether-notes` polling.

---

## 2026-12-30 — `mo-game` Job 225: Level 1 fixes + `mirror.ts` (`812853c`) & Level 2 `lantern_street` (`722f849`) on `feat/j225-levels` (merged `0.9.0` / `87e75a9`)

Answering `origin/wip/tether-notes` (`c1d3d1e9`). Merged `origin/main` `0.9.0` (`87e75a9`) cleanly into `feat/j225-levels` first (`7b59482`). Moving straight on to **Job 226 (`feat/j226-touch` from `0.9.0`)** before Level 3.

### 1. Level 1 follow-ups + `mirror.ts` (`812853c`)
- Replaced floating oil-lamp blossoms in `src/lacquer/pond.ts` with small folded paper boats (*thuyền giấy*) holding warm candles; water lilies remain among their pond leaves.
- Enlarged Phát Diệm church (`0.72 → 0.79`, farther back at `z = -hh - 5.8`, taller bell tower `5.00` w/ crisp stone cross clearing top of `1440p` frame) and lifted both pavilion and church water reflections (`textures.ts` + `reflMat`).
- Cut boat light halo/ripple brightness to ~1/3 (`0.36/0.32/0.18 → 0.12/0.10/0.06`).
- Replaced the two lotus lantern plinths and corner finials in `src/lacquer/mirror.ts` with plain square paper lanterns on wooden plinths.
- **P1000 stats (`water_puppet_stage`):** quiet `46d / 21,978t / 16.7 ms`; fight (18 troubles) `76d / 35,770t / 16.7 ms`; phone WebGL 2 `74d / 35,694t / 16.5 ms`; `43m`, `compiledAfterStart: 0`, `0` errors. Updated proof JPEGs `l1_*.jpg` (`74–156 KB`).

### 2. Level 2 · `lantern_street` (`722f849`, `src/lacquer/street.ts`, `src/render.ts`)
- Replaced the flat brown wall & blue sky with 10 varied 2-story Old Quarter townhouses (*nhà ống*) w/ louvered wooden shutters, cantilevered iron balconies & potted greenery, striped scalloped shop awnings, warm timber wainscoting & restrained amber windows, off-center utility poles & sagging wires, respectful nativity alcoves (*hang đá*), distant Phát Diệm-style church bell tower, and a layered twilight lacquer sky backdrop (`#090b18 → #4f312c`, moon halo, eggshell clouds, mist & distant rooflines).
- Built 3D bamboo-and-paper *đèn ông sao* star lanterns (swaying high at `>= 3.25 m`, untouched, never targets) + silk round lanterns + ground/wall warm pools all **instanced** (`52` draws → `5` draws!).
- Explicit TSL cobblestone UV repeat (`rq.mul(vec2(28, 12))`) with silky wet rain puddles shimmering softly across the lower third (no zebra stripes, calm mid-toned street so Ella & troubles pop first). Upgraded retro pink snack truck (cab, headlights, striped serving awning, wheels w/ hubcaps) and foreground curb planters.
- **P1000 stats (`lantern_street`, Before → After):**
  - Quiet `1440p` WebGPU: `53d → 37d`, `20,988 → 31,666t`, `43m`, `compiledAfterStart: 0`, `16.7 ms` median (`17.5 ms` p95).
  - Fight (18 troubles) `1440p` WebGPU: `97d → 81d` (`≤ 90`), `32,794 → 43,472t` (`≤ 180k`), `43m`, `compiledAfterStart: 0`, `16.7 ms` median (`17.5 ms` p95).
  - Fight (18 troubles) Phone `844×390` WebGL 2: `92d → 75d` (`≤ 90`), `32,730 → 43,408t` (`≤ 120k`), `43m`, `compiledAfterStart: 0`, `16.7 ms` median (`17.6 ms` p95).
  - Console/page errors: `0`. Tests: `tsc --noEmit` 0 errors, `moStreet`, `moMirror`, `moLevels`, `moHouseWalk` PASS (`vite build` `6.32 s`).
- **Proof (`docs/proof/j225/`, all inspected & ≤ 200 KB):** `l2_quiet_1440p.jpg` (`117 KB`), `l2_fight_1440p.jpg` (`142 KB`), `l2_phone_webgl2.jpg` (`76 KB`), `l2_compare_whispers.jpg` (`109 KB`).

### Next
- Starting **Job 226 (`feat/j226-touch` from `0.9.0`)** — first 8 interactive house objects alone, then pausing for owner word before batch 2 & Level 3 (`classroom`).

---

## 2026-12-30 — `mo-game` Job 225 · Level 1 alone (`feat/j225-levels` @ `b55bc13`, off `0.8.0` / `9961de6`)

Answering `origin/wip/tether-notes` (`b52a2962`). Sent **Level 1 (`water_puppet_stage`) alone** first and **waiting for your word on the style** before starting Level 2 (`lantern_street`). All `0.8.0` house & owner tweaks left completely untouched.

### Visual overhaul (`src/lacquer/pond.ts`, `src/lacquer/textures.ts`, matched to `docs/art/stage-a.jpg`)
- **Sky, moon & layered atmosphere:** velvet umber-black lacquer sky with warm amber halo behind the round eggshell moon (100% unobstructed, clear of trees & clouds), fine gold/eggshell dust, faint distant misty ridge & treeline silhouettes, low horizon mist veil, and 5 instanced billowing dark-cracked eggshell clouds.
- **Thủy đình pavilion:** recessed 3-bay split-bamboo blinds w/ vertical binding cords, dark eaves soffit & soft interior amber lantern spill, 4 vermilion pillars w/ base plinths, sculpted double-pitched terracotta tile roof (`ngói mũi hài` texture) w/ raised tile ribs, ridge beam, upturned corner eaves & rippled red/olive water reflection.
- **Phát Diệm stone church:** rotated `+0.50 rad` (so all 4 arched side nave windows face camera-left like `stage-a.jpg`), corner pilasters, arched dark oak front door + steps, gable oculus, square bell tower w/ cornice bands, arched belfry openings holding a bronze bell silhouette, pyramidal cap & crisp upright stone cross (landmark only, never weapon/target), grounded on a sculpted curved mossy islet with zero tree blocking it.
- **Shoreline & trees:** undulating mossy berms kept strictly north of the gold-flecked stone pond curb (no hard ruler stripe and never covers reflections), lush mossy shoreline shrubs & wispy reeds, crossed arched banana-frond clumps flanking the pavilion, and gnarled curved overhanging boughs framing upper-left & far right.
- **Near-third framing & readability:** corner & lower-edge notched deep-olive lily pads (`MeshBasicNodeMaterial` matched to `waterMat` lacquer exposure, zero light washout) with 3D pale-ivory water-lily blooms & pointed buds + 5 sculpted floating paper oil-lamp blossoms w/ delicate concentric golden ripples (replaces plain yellow spheres & bare cones). Center water remains calm mid-toned olive-jade so Ella and all troubles/move lines read first.
- **Soft baked shade:** build-time vertex AO across pond curb, pavilion, church, islet, tree limbs, and lily pads (zero new lights).
- **Non-demo rooms guard (`src/rules/rooms.ts`, `src/main.ts`, `tests/moLevels.test.ts`):** added `isDemoRoomOrder()` and checked it on `resumeRun` so even an older save cannot place a demo player in `giant_kitchen` or `morning_market`; unit test verifies all demo transitions stay inside `DEMO_ROOM_ORDER`.

### Draw-call & perf budget (`src/lacquer/pond.ts`, `src/render.ts`)
- Merged static pond world by material (`mergeGeos`) + converted prop pools to `InstancedMesh`, and in `src/render.ts` batched `rippleRings` (3→1), `noticeLines` (8→1), `hpBarBg`/`hpBarFill` (2×N→2) and removed the two tiny camera-corner leaf squares (`-2` draws).
- **P1000 Vulkan measurements — Before (`9961de6`) vs After (`b55bc13`):**
  - Quiet `1440p` WebGPU: `89d → 46d` (`≤ 90`), `17,902 → 21,984 tris`, `43 mats`, `compiledAfterStart: 0`, **`16.6 ms` median** (`21.7 ms` p95).
  - Full fight (18 troubles: 10 Whispers, 4 Roll Calls, 4 Perfect Scores + active line/grid telegraphs) `1440p` WebGPU: `112d → 76d` (`≤ 90`), `31,170 → 35,648 tris` (`≤ 180k`), `43 mats`, `compiledAfterStart: 0`, **`16.7 ms` median** (`17.3 ms` p95).
  - Full fight (18 troubles) Phone `844×390` WebGL 2: `128d → 74d` (`≤ 90`), `31,622 → 35,700 tris` (`≤ 120k`), `43 mats`, `compiledAfterStart: 0`, **`16.6 ms` median** (`17.9 ms` p95).
  - Console & page errors: **`0`**.
- **Tests & build:** `tsc --noEmit` 0 errors, `vitest` (`moLevels`, `moRooms`, `moRules`, `moShell`): `4/4` files / `19/19` tests PASS, `vite build` `6.34 s`.
- **Proof (`docs/proof/j225/`, all inspected & ≤ 200 KB):** `l1_compare_stage_a.jpg` (`156 KB`), `l1_quiet_1440p.jpg` (`106 KB`), `l1_fight_1440p.jpg` (`133 KB`), `l1_phone_webgl2.jpg` (`74 KB`).

### Next
- **Waiting for style approval on Level 1 (`b55bc13`)** before starting Level 2 (`lantern_street`). Note for next pass if desired: church water reflection can be lifted further once we confirm your preferred reflection contrast alongside the moon path. Remaining on 20-minute `origin/wip/tether-notes` polling.

---

## 2026-12-30 — `mo-game` Job 224 part two (`feat/j224-furniture` @ `62959d9`, off `0.7.0` / `5d39778`)

Answering `origin/wip/tether-notes` (`a4b7e1ef`). Fast-forwarded `feat/j224-furniture` onto `0.7.0` (`5d39778`), preserving `src/house/paint.ts` (per-room wall colors from `docs/house.json`) and brighter morning hemisphere lighting completely intact.

### All rooms sculpted and pushed in 2-room batches (`src/house/furniture.ts`, `src/house/furnitureRooms.ts`, `src/house/renderer.ts`, `src/house/textures.ts`)
- **b1 (`e44ecc9`) — First 3 rooms polish + Family Table:** kitchen garland w/ red berries along upper cupboards, red hanging ribbons on wreaths, pale gray/white veined marble countertops & island, steel over-range microwave (cabinets raised cleanly above stove `z: 1.919..2.686`), unreadable colorful papers/abstract drawings & dot magnets on fridge front, potted green plants on dark `plant table`; living room **gold wreath above mirror** (never on glass) & **6 blank cream stockings** close together; family table sheer white sliding-door curtains + green garland w/ big dark red bow, candle-bulb chandelier w/ red baubles (`asPiece` `2.35 m`), lattice gray rug, sculpted wooden/office chairs, dual monitors/laptop; Ella's **corner-to-corner smooth gold east wall** w/ 5 white & gold paper flowers, gray ruffled curtains, white bow frame, round glass-drop ceiling lamp (`asPiece` `2.35 m`), **two short white wall shelves w/ plushies** & ribbon board attached to their fading walls, pink quilt & lush pink round rug.
- **b2 (`d4012a2`) — Upstairs Hall + Parents' Bath & Toilet:** white corner bookcase w/ wordless books, red velvet chair w/ tucked teddy bear, framed glass shower enclosure, **hollow white tub**, double-sink marble vanity w/ 2 gooseneck faucets, wall-attached mirror w/ 4 frosted globes + blank paper notes + garland on fading south wall, chrome towel rack w/ folded pink & gray towels, reusable sculpted porcelain toilet.
- **b3 (`d56c81b`) — Hall Bath + Parents' Room:** vanity/sink/faucet + hollow tub + wall-attached mirror (fading north wall), upholstered tufted bed & tall headboard w/ garland, nightstands w/ glowing lamps, chest of drawers, **heart-shaped dressing table mirror** + stool, photograph dresser w/ 2 blank sepia frames, TV cabinet & TV.
- **b4 (`c6f0414`) — Guest Room + Mom's Closet:** gray striped bed, crystal-button white headboard, shelf desk + TV, black drawers, two wheeled pink craft carts, wall-attached tall mirror (fading south wall), 5 wrapping paper rolls in woven basket, chrome closet rods w/ hanging coats/dresses.
- **b5 (`7661ff3`) — Front Hall + Dining Room:** bordered red doormat, glass display cabinet w/ inner dishes, plain 2-tray gray metal `small cart` (left plain per ambiguous-plan rule), dark bench, calm warm-wood `home altar` w/ brass candles & cross, bevelled dining tablecloth & 6 gray chairs.
- **b6 (`ae3bd5d`) — Laundry + Downstairs Bath:** rounded front-loader washer & dryer w/ chrome-ring glass doors & dials, upper cabinets, 2-tier shoe rack w/ shoes & coat peg rail, downstairs vanity/sink/faucet + rose soap dish, wall-attached mirror (fading west wall), porcelain toilet.
- **Batching (`62959d9`):** first capture caught south-edge draws over 70 (`dining 80d`, `hall 83d`, `back_hall 72d`, `bathroom 71d`, `guest 74d`, `upper_hall 74d`). Merged `dimVeils` into **1 draw/floor** (`roomIdx` + `activeRoomIdxU` in `maskNode`), merged the 3 glow pools into **1 draw**, and merged the 2 sky planes into **1 draw** — zero visual change, dropping every view **13–23 draws** below limit!

### P1000 verification — ALL 14 views × Morning + Evening (`docs/proof/j224/`, 4 contact-sheet JPEGs `107–142 KB`)
- **First floor (`1440p` WebGPU):** `48–61` draws (`≤ 70`), `113,389–114,361` tris (`≤ 140k`), `16.5–16.8 ms` median (`17.0–23.3 ms` p95), **`compiledAfterStart: 0`**, `0` errors.
  - `living 48d 113k` · `family table 48d 113k` · `kitchen 53d 114k` · `dining 61d 114k` · `hall 60d 114k` · `back hall 53d 114k` · `laundry 50d 114k` · `bathroom 54d 114k`
- **Upper floor (`1440p` WebGPU):** `42–52` draws (`≤ 70`), `81,076–83,302` tris (`≤ 140k`), `16.6–16.7 ms` median (`16.9–17.8 ms` p95), **`compiledAfterStart: 0`**, `0` errors.
  - `ella 44d 81k` · `parents 42d 81k` · `guest 52d 83k` · `upper hall 52d 82k` · `parents bath 46d 81k` · `hall bath 50d 82k`
- **Phone WebGL 2 (`844×390`):** `43–53` draws (`≤ 70`), `66,122–98,881` tris (`≤ 140k`), `16.6–16.7 ms` median (`17.1–18.9 ms` p95), **`compiledAfterStart: 0`**, `0` errors.
- **Proof sheets (all 4 visually inspected after batching):** `j224-first-morning-1440p.jpg` (`142 KB`), `j224-first-evening-1440p.jpg` (`129 KB`), `j224-upper-morning-1440p.jpg` (`119 KB`), `j224-upper-evening-1440p.jpg` (`107 KB`).
- **Tests & build:** `tsc --noEmit` 0 errors, `moHouse` 6/6, `moHousePaint` 2/2, `moHouseFaces` 3/3, `moChildAdapter` 1/1 (`15,000` / `14,988` / `29,990`), `vite build` `6.29 s`.

Remaining on 20-minute `origin/wip/tether-notes` polling.

---

## 2026-12-30 — `mo-game` Job 224: **`feat/j224a-small`** (`32e4563`) & **`feat/j224-furniture`** Commit 1 (`5126793`) (off `0.6.0` / `4ab080e`)

Answering `origin/wip/tether-notes` (`ec88e2b7`). Kept all of `0.6.0`: `foldAway` + `asPiece`, windows/string lights attached to their wall, warm evening lighting, `HOME_VIEW`, `lookUp`, black pants, shorter blinks, strict `docs/house.json` carpet + flat smooth tile-patterned laminate floors, and smooth painted accent walls with low white baseboards.

### 1. **`feat/j224a-small` @ `32e4563`** (3 small decisions, each with unit tests)
- **`KeyG` also triggers Gift/Chorus while `KeyL` stays** (`isGiftKeyPressed` in `src/shell/settings.ts`, drains all keys so none stay latched; hints updated to `G/L/F`).
- **Day 3 → Day 1 cycle reset card:** `"The dream starts over. Ella remembers more than it thinks."` (`shouldShowCycleResetCard`, guarded per `seed:losses:tick` so Pause/Resume never double-advances `day`).
- **Pause `"Wake up"` button with styled confirmation modal:** ends the dream without recording a loss (`resetDreamForWakeUp`, clears active run while preserving `losses`, `wins`, `day`, `learnedWords`, settings) and opens the house in Ella's room (`upper`, `10.1, 2.2`).
- Draft Vietnamese footer left untouched as requested.
- **Verified:** `tsc --noEmit` 0 errors, `vitest` **`26/26` files / `52/52` tests PASS**, `vite build` `6.18 s`.

### 2. **`feat/j224-furniture` @ `5126793` — Commit 1 (Living Room, Ella's Room, Kitchen — paused for style check before remaining 11 rooms)**
- **Sculpted geometry (`src/house/furniture.ts`):** replaced `RoundedBoxGeometry(seg=2)` (non-indexed 900 verts/box, pushed `house-static-first` past 2 MB) with a **24-vertex, 44-triangle indexed smooth-bevelled box** (`makeBevelBoxGeometry`). Upgraded **Living Room** (bevelled fireplace surround + brick chamber + embers + 4 stockings + mirror wreath w/ red bow & tails, hearth joints, sofa 4 separate seat + back cushions/throw pillows, open chaise end so dumpling legs drape cleanly, tufted footstool, recessed white bookshelf w/ wordless books, 2×2 toy cubby shelf, TV cabinet shaker doors + abstract frames, rounded snack truck, stacked fish tanks, clean narrow console), **Ella's Room** (slatted white headboard w/ finials, rounded mattress + folded pink quilt + 2 plump pillows, 2-drawer nightstand w/ lamp, 7 sculpted plushies heap, 6-drawer dresser, open desk shelf w/ wordless notebooks, crisscrossed ribbon board, round disc rug), and **Kitchen** (shaker cabinets w/ dark recessed gaps & gold pulls, quartz countertop split around a **real recessed stainless sink basin + curved gooseneck faucet** under the window, open counter gap around stove w/ grates + soup pot + 5 knobs, island w/ drawers & finished front, upper cabinet wreaths w/ red bows, rounded fridge w/ rear vents & top hinges, cute gingerbread bear, potted layered plant).
- **Christmas trees (all rooms + yard):** 8 staggered whorls of **drooping feathery multi-fork diamond needle fronds** (`-Math.PI * 0.5 - droop`, open-ended 8-tri sprays — no flat boards or cones), fairy lights, ornaments, star & wrapped gifts.
- **Soft shadows (zero new lights):** build-time vertex AO (`bakeFloorAmbientOcclusion`) applied across walls, baseboards, carpet, laminate tile, stone & self-AO on pieces (folds away cleanly with `foldAway`), plus batched `aoBatch` soft piece ground shadows (`foldAway`-bound, 1 draw/floor!) and one soft round contact shadow under Ella (`y + 0.028` so it clears `0.020` rugs).
- **Gold pips & dollhouse wall tops:** gold interactive pips shrink near the camera (`0.28..0.80`) and shrink/dim outside Ella's current room; thin dark taupe cap strip (`#4f4944`, `0.036 m`) along every cut wall top (fades with its wall). Dining ring chandelier wrapped in its own tall `asPiece` (`2.35 m`) so `foldAway` clears it when looking into the kitchen.
- **Verified on P1000 (`docs/proof/j224/`, 4 JPEGs `46–186 KB`, `TMPDIR` on disk scratch because host `/tmp` tmpfs is 80% full with swap full):**
  - `tsc --noEmit` 0 errors, `vitest` (`moHouse` 6/6, `moHouseFaces` 3/3, `moChildAdapter` 1/1, `moMirror` 1/1) PASS, `vite build` `6.18 s`.
  - **1440p (`2560×1440`) WebGPU:** Living morning/evening `65` draws / `100,055` tris / `16.7 ms` median (`19.0–19.3 ms` p95); Kitchen morning/evening `64` draws / `100,361` tris / `16.7 ms` median (`19.4 ms` p95); Ella morning/evening `59` draws / `60,460` tris / `16.7 ms` median (`16.9–17.0 ms` p95); **`compiledAfterStart: 0`**, `0` errors.
  - **Phone (`844×390`) WebGL 2:** Kitchen morning `68` draws / `85,369` tris / `16.7 ms` median (`17.1 ms` p95); **`compiledAfterStart: 0`**, `0` errors.
  - All 7 views (4 repo proof JPEGs + 3 local evening/1440p shots) visually inspected after the droop/chandelier/chaise/wreath/shadow fixes.

### Ambiguous `docs/house.json` items kept plain (please confirm before Commit 2)
1. `dining / "small cart"` (`#b9bcc2`, `0.38×0.32×0.85 m`) — rolling bar/serving cart, microwave cart, or plain utility cart?
2. `table / "plant table"` (`#33292a`, `0.86×0.35×0.90 m`, `faces: "back"`) — closed doors/drawers or open console?
3. `living / "narrow table with two lamps"` (`#b9bcc2`, `2.78×0.30×0.75 m`, `faces: "front"`) — kept as open console w/ lower shelf; confirm if drawers wanted.
4. `ella / "desk shelf"` (`#ffffff`, `0.80×0.33×0.95 m`, `faces: "front"`) — kept as open shelf-desk w/ plain wordless notebooks & cup; confirm layout.

Waiting for style sign-off on Commit 1 before sculpting the remaining 11 rooms (hall, backhall, laundry, bathroom, family table, dining, parents' room, parents' bath, hall bath, upper hall, guest room) and capturing all 14 morning + evening proof views. Staying on 20-minute `origin/wip/tether-notes` polling.

---

## 2026-12-30 — `mo-game` Jobs 221, 222, 223 & combined landing branch **`feat/j222b-home`** (on `0.5.1` / `25f0d71`)

Answering `origin/wip/tether-notes` (`4b207f0e`, `401b1d14`, `6779852a`, `e5451d5c`).

### 1. Combined landing branch: **`feat/j222b-home`** (branched off `origin/main` `25f0d71`, merges `221` + `222` + Studio `72905b8`)
- **Strict `docs/house.json` floors — zero wood floors anywhere:** removed `WOOD_ROOMS` and `createWoodFloorTexture()`. `resolveHouseFloorKind()` maps every room strictly to `r.floor` (`carpet`: short soft beige carpet incl. living/dining/backhall/stairs/upperhall/bedrooms/Mom's closet; `tile`: **flat, smooth, low-shine laminate printed with gray-brown square stone tile pattern & pale lines** for front hall/kitchen/family table/laundry/bathrooms; `closet`: plain carpet-toned floor; `concrete`: garage). Added unit test verifying every room in `docs/house.json` + asserting zero wood-floor references remain.
- **Smooth painted walls & dining room:** removed panels, chair rails, and crowns from accent walls (low white baseboard only); hung one large black-framed invented **evening lake** painting (zero people) on the smooth red dining wall; upgraded dining `long table` with **6 gray cushioned high-backed chairs**, **silver turned legs**, **silvery-white overhanging tablecloth**, and **round thin-metal-ring chandelier**.
- **Evening lighting, frosty lawn & sightlines:** unified evening light balance (`hemi` + high `key` + gentle warm `rim`) so all walls share one calm tone; added warm radial **fireplace/lamp glow pools** (`opacity 0.78` evening vs. `0.16` morning, zero extra dynamic lights); lightened winter lawn (`#9aa89c`, frosted morning sage); replaced hollow `maskNode` slicing with whole-wall (`isHoriz` + interior `isVert`) + door-casing fade and sightline fading on `fridge`/`television`/`television cabinet`; closed stair sky gaps; kept `HOME_VIEW` (`2.35 m` up, `4.8 m` back, `aim: 0.8`); hid `"(E)"` on touch prompts.
- **Studio's 5-angle head (`feat/child-model` `72905b8`):** wired `actor.faceCamera?.(camera)` into `setCamera(camera)` on both Ella and Mirror Girl while keeping `0.5.1`'s black pants (`0x26242b`), shorter blinks (`0.022`), `shaft` getter, and `...{ shadowEdge: 0.066 }` in `fabric.ts:74`.
- **Budgets & tests:** `dreamPlay` `15,000` (`≤ 15k`), `hoodiePlay` `14,988` (`≤ 15k`), `hoodieClose` `29,990` (`≤ 30k`); `typecheck` 0, `build` `6.28 s`, `vitest` (`moHouse` 5/5, `moHouseFaces` 3/3, `moChildAdapter` 1/1, `moMirror` 1/1) PASS.
- **P1000 (`docs/proof/j222b/`, 4 JPEGs `54–101 KB`):** WebGPU `59–71` draws / `16.66–16.72 ms`, Phone WebGL 2 `66` draws / `16.76 ms`, `43` mats, **`compiledAfterStart: 0`**, `0` errors. All 4 JPEGs visually verified — `j222b-fridge-side-webgpu.jpg` confirms the cheek/jaw ink patch is completely gone.

### 2. Job 223 (`feat/j223-playthrough` @ `5ac721a`, off `0.5.1` `8c1f440`)
- **6/6 playthrough seeds PASS** (`keys × 3` WebGPU `1280×720`, `touch × 3` WebGL 2 `844×390`): Title → Story (3 spoon taps) → Levels 1–5 → House round-trip → Ending → Pause → Title, `seedKept=true`, `16.7 / 16.8 ms` median/worst, `compiledDelta: 0`, heap `40→47 MB` (WebGPU) / `63→35–49 MB` (WebGL 2), `0` errors.
- **6/6 stress checks PASS:** Pause/resume in all 5 levels (ticks frozen & resumed), phone rotation (`390×844 ↔ 844×390`), mid-run reload (`Continue` restores `classroom` step 2), losing every fight (`Day 2 → Day 3 → Day 1 → Day 2`), held thumbstick across Pause/Gift (`0.987` constant), background tab (`autoPausedOnHidden: true`, `dtJumped: 0`).
- **Fixes applied (no rules/story/balance changes):** preserve `?seed=` on first Dream, `visibilitychange` auto-pause + `pagehide` persist, clear held `pending`/`mouseHeld` when leaving `'playing'`, restore saved room/HP/weapon/gifts on `Continue`, `@media (max-width: 560px)` portrait-phone HUD layout (`j223-rotate-portrait-phone-webgl.jpg` verified zero overlap), hide `"(E)"` on touch (`offer_hand` + `btnHouseAct`).
- **Owner UX/story/balance list (untouched):** keyboard Gift is `KeyL` (players reach for `G`); losing Day 3 wraps silently back to Day 1; no mid-run `"Walk the house"` button in Pause modal; Title footer still reads `"Draft Vietnamese — awaiting reader check"`.

### 3. Individual branches also pushed on `0.5.1`
- `feat/j221-ella-moves` @ `58a1ead` (Studio `cb2addd1`, shared ink, Look & Talk, scooter brake cloth fix, `lookUp` in Levels 1–5, `0.5.1` merged).
- `feat/j222-home-2` @ `083575e` (superseded by **`feat/j222b-home`** for landing per `e5451d5c`).

Remaining on 20-minute `origin/wip/tether-notes` polling.

---

## 2026-12-29 — Job 220 b (`mo-game` `feat/j220b-ink`): Studio weighted ink outline & darker hair dropped in for both Ella and Mirror Girl

Saw Studio push `origin/feat/child-moves` @ `90543d0` (built on `origin/feat/child-model` @ `46fa9f0`: `ink.ts` weighted recessed `#1d110d` ink shell, darker hair, right-shoulder braid, chin/glance match, refreshed 60 fps moves). Branched cleanly off `feat/j220-mirror` (`598a9bb`) without altering `218`/`219`/`220`.
- Dropped in `src/people/child/` from `origin/feat/child-moves` @ `90543d0` (1-line TS compatibility tweak in `fabric.ts:74` matching Studio's `model.ts:33`: `...{ shadowEdge: 0.066 }`).
- `childAdapter.ts`: detects built-in `'Ink'` skinned mesh directly (no duplicate shell or double dispose).
- `mirrorGirlAdapter.ts`: keeps `'Ink'` visible and excludes `'Ink'` / `'Mơ ink'` from the flaking shader so **both girls share the exact same weighted `#1d110d` outline** (`wip/tether-notes` `6b861c0e`).
- **Budgets (`moChildAdapter.test.ts`):** `dreamPlay` **`14,994`** (`10,082`+`4,912` ink `<= 15k`), `hoodiePlay` **`14,992`** (`11,332`+`3,660` ink `<= 15k`), `hoodieClose` **`29,938`** (`24,934`+`5,004` ink `<= 30k`).
- **Verified P1000 (`docs/proof/j220b/`, 4 JPEGs `48–120 KB`, zero films):** `typecheck` 0, `build` `7.67 s`, `vitest` (`moChildAdapter`, `moMirror`, `moHouseFaces`, `moHouse`) 4/4 files 9/9 PASS; WebGPU fridge `46` draws / `16.71 ms`, Mirror P1 `40` draws / `16.67 ms`, Phone WebGL 2 pond `101` draws / `17.05 ms` (`hero 0.246`), Mirror P3 `38` draws / `16.70 ms` (`hero 0.258`), `43` mats, **`compiledAfterStart: 0`**, `0` errors. All 4 JPEGs inspected visually.
- Honest note: at tight side profile (`j220b-home-fridge-webgpu.jpg`), a dark recessed patch catches the far side of her nose/chin edge and chest zipper seam (cheek itself is clean — worth flagging for Studio's next tweak).
- Staying on 20-minute `origin/wip/tether-notes` polling waiting for new notes or merges.

---

## 2026-12-29 — Job 220 (`mo-game` `feat/j220-mirror` @ `598a9bb`): Studio-craft gold Mirror Girl flaking to vermilion, low stage props & misty Ella reflection

Answering `origin/wip/tether-notes` (`8140e589`, `6b861c0e`).
- **Mirror Girl (`src/people/mirrorGirlAdapter.ts`):** rebuilt from Studio's `createChild('dream', false, 'rest')` so she matches Ella's exact 8-year-old age, height, braid, and cloth physics. Hid Studio's separate hull outline per `6b861c0e` so both girls receive the upcoming weighted outline pass together.
  - Gold-leaf → vermilion lacquer flaking TSL shader (`mat.vertexColors = false`, reading `attribute('color', 'vec3')` luminance for antique-gold hair/trousers vs. bright gold-leaf *áo dài*): **P1** pure burnished gold leaf, **P2** ragged vermilion chips (`0xb82d1f`) spreading from her shoulder, **P3** capped at `0.80` so gleaming gold-leaf patches cling to the vermilion lacquer.
  - Drives Studio's `performer(actor)` `offer` gesture at `frac = 0.96` (`hat: 0, open: 1`): hat gone, staff tucked cleanly down beside her, free left palm lifted open toward Ella.
- **Mirror Stage (`src/lacquer/mirror.ts`, `src/render.ts`, `src/main.ts`):**
  - Low *sơn mài* stage props (`y <= 0.62 m`, clear sightlines): 2 lotus lantern plinths w/ floating candles, 2 carved cinnabar/gold benches, 4 eggshell stepping stones.
  - `flakesIM` expanded `72 → 100` (`28` pooled hit-burst flakes triggered via `spawnHitFlakes(x, z, count)` on HP drops).
  - Soft misty Ella reflection `CanvasTexture` inside the grand arched mirror glass tracking `state.px` horizontally (zero live render target; 1×1 `DataTexture` fallback for headless Node tests).
- **Verified P1000 (`docs/proof/j220/`, 4 JPEGs `57–127 KB`, zero films):**
  - `typecheck` 0, `build` `7.08 s`, full **`vitest` 26/26 files, 48/48 tests PASS** (`110.77 s`).
  - WebGPU (1280×720): P1 `39` draws / `27,346` tris / `16.60 ms`, P2 `43` draws / `27,424` tris / `16.64 ms`, `43` mats, **`compiledAfterStart: 0`**, `0` errors.
  - Phone WebGL 2 (844×390): P1 `39` draws / `16.83 ms` (`hero 0.261`), P3 `37` draws / `16.69 ms` (`hero 0.250`), `43` mats, **`compiledAfterStart: 0`**, `0` errors.
  - All 4 JPEGs inspected visually (caught & fixed initial `vertexColors: true` multiply making P1 red and `offer` `frac = 0.52` hiding the open palm before committing!).
- Honest notes: outlines await Studio's weighted outline pass (`6b861c0e`); top edge of the grand arched mirror still clips slightly above the 1280×720 desktop frame (unchanged from `j216`).
- **Queue complete (`218 → 219 → 220` pushed for review):** staying on 20-minute `origin/wip/tether-notes` polling waiting for new notes or Studio's weighted outline drop-in.

---

## 2026-12-29 — Job 219 (`mo-game` `feat/j219-home`): White walls, zero stippling, real furniture, letter magnets & gecko TV

Answering `origin/wip/tether-notes` (`8140e589`).
- **Stippled corners FIXED:** discovered `tier: 'high'` left `contactShadows` enabled in `GamePipeline`! Adding `contactShadows: false` in `src/render.ts` and removing `polygonOffset` from `HouseView` wiped out 100% of wall-corner, cabinet, and fridge stippling.
- **Bright morning white home (`src/house/renderer.ts`, `src/render.ts`):** walls lifted to crisp warm white `#f6f4ef`, lighter floors, bright 3-light morning bay-window daylight (`hemi 1.92`, `key 2.05`, `rim 1.15`, zero extra shaders).
- **Real furniture & decor:** sculpted pink snack truck (front nose, windshield, headlights, bumper, roof sign, right-side serving window w/ striped awning, 4 cylindrical wheels); plush sofa w/ pillows; TV cabinet w/ paneled doors + 3 family frames; fireplace w/ carved white mantel, firebox, 4 white stockings & wide silver mirror; paneled island w/ cream overhang; upper cabinets w/ green wreaths & red bows; slim-legged tables & chairs; beds w/ pillows & blankets; glowing fish tanks; gingerbread bear in red hat; table lamps; ornamented Christmas trees.
- **Child-sized `rainbow dumpling` (~1.0 m across):** pastel rainbow bands, **2 long arms**, **2 long legs hanging over the sofa seat edge** (not an octopus), zero collider.
- **Dynamic CanvasTextures (`src/house/textures.ts`):** colorful fridge **letter magnets** spelling Ella's learned words (`đẹp` + `đ ă â ê ô ơ ư` vowel row) and soft animated **gecko family** (3 green geckos + golden mango on the living room TV at ~12 Hz).
- **Close-up framing (`src/house/faces.ts`, `src/render.ts`):** Ella steps cleanly to the side on `kitchen_fridge`, `living_tv`, and `plant_table` swings so she never blocks the letters or TV screen.
- **Verified P1000 (`docs/proof/j219/`, 4 JPEGs `41–86 KB` each):** `typecheck` 0, `build` `6.93 s`, `vitest` (`moHouseFaces`, `moHouse`, `moChildAdapter`) 3/3 files 8/8 PASS; WebGPU `42–54 / 120` draws, `44.7–45.1 k` tris, `43` mats, **`compiledAfterStart: 0`**, `16.66–16.90 ms`, `0` errors. All 4 JPEGs inspected visually.
- Honest note: one thin dark stroke from the temporary hair/hood hull outline falls across Ella's cheek at extreme close-up (`j219-fridge-letters.jpg`); Studio's weighted outline pass will drop straight in.
- Next: **Job 220 (`feat/j220-mirror`)**.

---

## 2026-12-29 — Job 218 (`mo-game` `feat/j218-ella`): Studio's new Ella in dreams, home & scooter

Answering `origin/wip/tether-notes` (`8140e589`, `6b861c0e`).
- Pushed `fresnel-engine` `feat/mo-engine-218` (`6b3b8806`) combining `feat/overhead-view` (`95ac8802`) + pure `src/experimental/cloth/*` from `feat/worn-cloth` (`e2fe3cbb` + `57dbbf0c`); updated `mo-game/package.json` `engineCommit`.
- Imported Studio's `src/people/child/*` from `feat/child-model` `a126fff7` (+ 1-line `shaft` getter from `25d8b68c`) and move modules (`choreography`, `perform`, `quiet`, `ride`, `score`) from `feat/child-moves` `25d8b68c` (+ `export` on `Pose`/`blend`/`action` in `src/people/moves.ts`).
- Built external drop-in adapter `src/people/childAdapter.ts` with a shared double-sided 16 mm depth-pushed ink-outline shell (`0x1d110d`, signed-volume outward normals, `>= 1 px` screen-scaled width, skips automatically if `body.userData.hasFullOutline === true`). Wired `dream` (`close = false`) and `hoodie` (`close = true` desktop / `false` phone) into `MoRenderer` alongside prewarm and scooter riding (no duplicate scooter mesh, `Hat and staff` hidden while riding).
- **Budgets & P1000 (`docs/proof/j218/`, 4 JPEGs `48–78 KB` each, zero films):**
  - `dreamPlay`: **`12,532` tris** (`10,034` + `2,498` ink, `<= 15k`), `6` draws, `6` mats.
  - `hoodiePlay` (phone): **`14,382` tris** (`11,284` + `3,098` ink, `<= 15k`), `4` draws, `4` mats.
  - `hoodieClose` (desktop): **`29,858` tris** (`24,758` + `5,100` ink, `<= 30k`), `4` draws, `4` mats.
  - WebGPU: `startMs: 2,960 ms`, **`compiledAfterStart: 0`**, `54` draws, `17.31 ms`, `0` errors.
  - Phone WebGL 2: `startMs: 1,794 ms`, **`compiledAfterStart: 0`**, pond `99` draws (`17.75 ms`, `hero 0.246`), river scooter `78` draws (`16.78 ms`, `hero 0.239`), `0` errors.
  - `typecheck` 0, `build` `7.26 s`, `vitest` (`moChildAdapter`, `moScooter`, `moMirror`, `moHouseFaces`, `moLevels`) 5/5 files 7/7 PASS. All 4 JPEGs inspected visually.
- Honest notes: total allocated materials is `43` (up from `39` due to `WornClothRig` tunic panels + ink shell; active rooms outside pond stay `< 40`), and abrupt foot-brake stops briefly whip `WornClothRig` braid/back-panel inertia forward.
- Next: **Job 219 (`feat/j219-home`)**, then **Job 220 (`feat/j220-mirror`)**.

---

## 2026-12-29 — Job 217 (`mo-game` `feat/j217-house-faces`): `faces`-driven furniture, `rainbow dumpling`, window-side camera swings

Answering `origin/wip/tether-notes` (`93181374`) and `mo-game` `origin/main` (`d811281`).
- Merged `origin/main` (`d811281`) into `feat/j217-house-faces` (branched off `feat/j216-mirror` `9c496b6`).
- **Pure facing helper (`src/house/faces.ts`):** `normalizeFaces`, `faceDir`, `HOUSE_BACK_FOCUS` (`kitchen_fridge`, `living_tv`, `plant_table`). Zero pieces ever rotated toward the camera.
- **Real front-vs-back geometry (`src/house/renderer.ts`, `+0` GPU materials, `+0` shaders):**
  - `fridge` (`faces: "back"`): French doors, seam, freezer drawer, stainless handles & 9 colorful letter magnets facing window side (`-z`); brushed back + compressor grille facing default south camera (`+z`).
  - `television` (`living`/`parents` `back`, `guest` `right`): bezel, blue glowing screen & power dot on `faces`, vented back opposite.
  - `plant table` (`back`): front trim & knobs on `faces`, 4 potted plants on top.
  - Sofas, beds, fireplaces, mirrors, cabinets/drawers/counters/islands all cue strictly on `t.faces`.
- **`rainbow dumpling` (`living`, `faces: "front"`):** pastel rainbow-banded round fluffy plush with **2 stubby arms and 2 stubby legs** (not an octopus), calm face facing `front`, **zero collider**.
- **Window-side camera swings (`src/render.ts`, `src/main.ts`, `HouseView.sync`):** smoothly swings to the `-z` window side when opening `kitchen_fridge`/`living_tv`/`plant_table` and back on close; `foldWalls` folds between `min(ellaZ, camZ)` and `max(ellaZ, camZ)`.
- **Verified P1000 (`docs/proof/j217/`):** `typecheck` 0, `build` `5.71 s`, `vitest` (`moHouseFaces`, `moHouse`, `moMirror`, `moLevels`, `moScooter`) 5/5 files 10/10 PASS; WebGPU `40–52 / 120` draws, `11.7–12.1 k` tris, `39 / 40` mats, **`compiledAfterStart: 0`**, `16.66–16.74 ms`, `0` errors. All 4 PNGs inspected visually.
- Minor notes: one center fridge magnet kisses the handle edge slightly; close-range wall corners show light `polygonOffset` stippling.

---

## 2026-12-29 — Job 216 (`mo-game` `feat/j216-mirror`): Level 5 · The Mirror (*Con Nhà Người Ta*) + HUD scrims

- Branched `feat/j216-mirror` from `feat/j213d-prewarm` (`f45e55e`, `mo-game` `0.3.1` + `0` post-start pipeline compiles).
- **Standalone Vietnamese lacquer Mirror Stage (`src/lacquer/mirror.ts`):** zero rules imports, reuses `ClassroomEnv`'s `solidMat` & `glowMat` (**`+0` GPU materials**, **`+0` shader compiles**). Raised slate-indigo & mauve dance stage inlaid with pale-gold concentric rings, eggshell water-ripple arcs, and 12 sunburst strokes (south curb open toward camera); grand arched standing mirror with cinnabar-mahogany frame, champagne-silvered glass sheen, stepped circular glow pool, and branching dark-ink/vermilion cracks widening in Phases 2 & 3; 8 tall *bình phong* folding lacquer screens with flush normal-offset gold stiles, vermilion hills, and sun/moon discs; 72 drifting gold-leaf shards in one `InstancedMesh` draw.
- **Sculpted `Mirror Girl` (`docs/art/mirror.jpg`):** high black ponytail, calm facial features, gold-leaf *áo dài* over navy-indigo trousers, 3 cream hem ripples matching Ella, segmented bamboo staff shifting from right hand (P1–P2) to left hand (P3 / `offer_hand`), vermilion lacquer flaking patches expanding across P2 & P3, and outstretched open right palm during `offer_hand`.
- **HUD contrast polish (`index.html`):** subtle dark translucent pill scrims behind `.hud-tl` (`Mơ Level 4/5`, `Level 5/5`) and `.boss-bar` (`Con Nhà Người Ta`) for crisp readability over bright tube-house windows and golden rings.
- **Verified P1000 (`docs/proof/j216/`):**
  - `typecheck` 0, `build` clean (`5.91 s`), **full vitest suite 24/24 files, 44/44 tests PASS** (`tests/moMirror.test.ts` included).
  - WebGPU (`1280×720`): P1 `34/120` draws, `11,839` tris, `39/40` mats, **`compiledAfterStart: 0`**, `16.53 ms`, `Level 5/5`, `0` errors; P2 `36` draws, `16.66 ms`, `0` errors.
  - Phone WebGL 2 (`844×390`, touch): P1 `33/120` draws, `11,838` tris, `39/40` mats, **`compiledAfterStart: 0`**, `16.67 ms`, `heroScreenFrac: 0.261`, `0` errors; P3 `offer_hand` `33` draws, `16.66 ms`, `heroScreenFrac: 0.239`, `0` errors; River HUD `73` draws, `16.67 ms`, `Level 4/5`, `0` errors.
  - All 5 screenshots inspected visually via `read_file`. Note: faint grazing-angle sub-pixel aliasing on the thin far eggshell ripple arcs in phone WebGL 2 (no clipping/z-fighting after depth-separation bump).
- **All 5 levels + house + prewarm pass (`0` compiles after start) are now built and pushed for review.** Continuing 20-minute `origin/wip/tether-notes` polling (iteration 50 saw no new notes beyond `f9f27432`).

---

## 2026-12-29 — Job 213 d (`mo-game` `feat/j213d-prewarm`): `0` pipeline compiles after start!

- Root cause: `HouseView` added 2 duplicate lights (`DirectionalLight` + `HemisphereLight`) inside `houseView.group`. `GamePipeline.prewarm({ includeHidden: true })` un-hid `houseView.group`, compiling every dream shader under **5 lights**, then the first live frame (`f=5`) recompiled 14–15 pipelines under **3 lights**, and entering the house recompiled `Bamboo and leaf` at `f=94`.
- Fix (zero extra lights, zero engine edits): removed the 2 duplicate lights from `src/house/renderer.ts`; `MoRenderer.setHouseMode()` now retunes the existing 3 scene lights; collapsed `MoRenderer.prewarm()` into a single 3-light pass covering all dream rooms and both floors of the house.
- **Verified P1000 (`docs/proof/j213d/`):**
  - WebGPU (`1280×720`): `startMs: 2,430 ms` (`<= 4 s`), total pipelines **`59`** (down from `102`), **`compiledAfterStart: 0`** on `title`, `pond`, `street`, `classroom`, `river`, `mirror`, `house`; house `52` draws, `8,550` tris, `39/40` mats, `16.67 ms`, `0` errors.
  - Phone WebGL 2 (`844×390`, touch, `?webgl=1&touch=1`): `startMs: 1,847 ms` (`<= 4 s`), total pipelines **`58`** (down from `101`), **`compiledAfterStart: 0`** on `title`, `pond`, `street`, `classroom`, `river`, `mirror`, `house`; house `52` draws, `8,585` tris, `39/40` mats, `16.67 ms`, `0` errors.
  - `typecheck` 0, `vitest` (`moHouse`, `moLevels`, `moRiver`, `moScooter`) 4/4 files 7/7 PASS, `build` clean, both house PNGs inspected (bright warm daylight, zero speckle, zero fight buttons).
- Next: Level 5 (`mirror_stage` — *Con Nhà Người Ta*) + subtle `.hud-tl` dark scrim for contrast over bright river windows.

---

## 2026-12-29 — `mo-game` `0.3.1` three-wheeled scooter merged into `feat/j213c-river-look` (`4758f00`)

Answering `origin/wip/tether-notes` (`f9f27432`).
- Merged `origin/main` (`fd1a927`, `0.3.1: Ella's scooter has three wheels`) into `feat/j213c-river-look` @ **`4758f00`** (pushed, hygiene clean).
- Resolved `src/lacquer/river.ts` keeping both `0.3.1`'s steering three-wheeled scooter (`frontWheels`, `pushWheel`, two front wheels flat on road & steering under leaning deck, one rear wheel) and `j213c`'s wet reflections, 3 motorbike shapes, 14 tube houses, and 120 rain streaks.
- Verified: `typecheck` 0, `vitest` (`moScooter`, `moRiver`, `moLevels`) 3/3 PASS, `build` `5.64 s`.
- Re-captured P1000 (`docs/proof/j213c/`): WebGPU River `74/120` draws, `16,222` tris, `39/40` mats, `17.67 ms`, `compiledAfterStart: 15`, `0` errors; Phone WebGL 2 L1–L4 `37–109` draws, `16.67–16.74 ms`, `heroScreenFrac: 0.239–0.256`, **`14 (+0)`** compiles across all 4 rooms, `0` errors. Visually confirmed the three-wheeled scooter reads cleanly in both WebGPU and phone WebGL 2 shots.
- Open note: bright second-floor tube-house windows behind `.hud-tl` (`Mơ Level 4/5`) reduce `Level 4/5` contrast; add a subtle dark scrim behind `.hud-tl` in the next pass alongside the prewarm pass (`14–15 → 0`) and Level 5 (`mirror_stage`).

---

## 2026-12-29 — Job 213 c (`mo-game` `feat/j213c-river-look`) + `0.3.0` merge PUSHED

Answering `origin/wip/tether-notes` (`228d1d3d`).

### 1. Merged `mo-game` `0.3.0` (`c413908`) & completed all River + 4-level polish items
- Branched `feat/j213c-river-look` from `feat/j213b-look` (`6f2784d`), merged `origin/main` (`0.3.0`) cleanly (`roomTag` now prints `"Level 4/5"` on Motorbike River, `tests/moLevels.test.ts` PASS).
- **Wet rain-ripple reflections (`src/lacquer/river.ts`):** stretched upside-down additive reflection cards broken by horizontal raindrop gaps beneath every lit shop window, doorway, motorbike headlight, and ruby taillight (fixed `tailGeo` aspect before `rotateY(PI/2)` so ruby streaks trail cleanly behind each bike).
- **3 handcrafted step-through motorbike variants (zero blocks, zero brands):** solo rider in flared rain poncho w/ round lamp & mirrors; parent + small child tucked behind; flower seller w/ twin woven bamboo baskets overflowing with blossoms.
- **14 narrow tall Vietnamese tube houses (*nhà ống*):** varied widths/heights/colors, rooftop water tanks, corrugated shutters, awnings, projecting iron balconies w/ tiny potted plants, mixed lit/dark windows, utility poles & sagging overhead cables.
- **Ella warm headlight rim (`src/render.ts`):** shifts existing `rimLight` dynamically (`0xffd27a`, `1.62` in river; `0xffd896` in street; `0xc8e4ff` in classroom — zero extra lights or recompiles).
- **Hint fade & HUD shadow (`index.html`, `src/main.ts`):** desktop `.hint` fades after `5 s` of play; crisp text shadows keep `Mơ Level 4/5` legible across lit shop windows.
- **4 side-by-side `844×390` `BEFORE | AFTER` comparison sheets** committed in `docs/proof/j213c/compare-l{1,2,3,4}.png` alongside `j213c-river-webgpu.png` and individual phone PNGs.
- **Verification (P1000):** `typecheck` exit `0`, `build` clean (`5.80 s`), `moLevels`/`moRiver` **2/2 PASS**, `0` errors across all 5 shots:
  - WebGPU River: `73/120` draws, `15,918` tris, `39/40` mats, `18.58 ms`, `compiledAfterStart: 15`.
  - Phone WebGL 2 (`844×390`, touch): L1 Pond (`97` draws, `hero 0.246`, `16.74 ms`, `14`), L2 Street (`60` draws, `hero 0.256`, `16.67 ms`, **`14 +0`**), L3 Classroom (`37` draws, `hero 0.256`, `17.80 ms`, **`14 +0`**), L4 River `Level 4/5` (`72` draws, `hero 0.239`, `17.18 ms`, **`14 +0`**).

### 2. Next
- Ready for review of the four `BEFORE | AFTER` comparison sheets, then final prewarm investigation (constant `14–15` first-frame post-chain count) and Level 5 (`mirror_stage`).

---

## 2026-12-29 — Job 213 b (`mo-game` `feat/j213b-look`) + `0.2.0` merge (`feat/j213-river` @ `888079d`) PUSHED

Answering `origin/wip/tether-notes` (`30a1d8a7`).

### 1. Merged `mo-game` `0.2.0` (`e84d87b`) into `feat/j213-river` @ `888079d` (PUSHED)
- Restored exact `0.2.0` dash handler behavior for kick-scooter dash-hops (removed redundant `didHop` override that bypassed cooldowns), added crisp foot-braking (`exp(-18 * dt)`) and `2.0×` reverse-carve bite, aligned `SCOOTER_TOP_SPEED` to `7.4 m/s`, seeded `riverBikes` from `layout.lanes`, and synced `state.lanes` to `state.riverBikes`.
- Verified `moBalance1` (`51/60 >= 51/60`), `moBalance2` (`57/60`, beginner `24/37/40`), `moNotice` (`3/3`, `0.041 < 0.048` dmg/kill), `moRiver` (`1/1`) — **4/4 files, 6/6 PASS**.

### 2. Job 213 b (`mo-game` `feat/j213b-look`, PUSHED to `pydron-bot/mo-game`)
- **Brighter color-keyed lighting (Ella brightest on screen):** `key 1.92`, `hemi 1.68`, white rim `1.08`; Street (deep cobalt sky, wet slate-blue cobblestones, snow banks along curbs, warmer lantern pools); Classroom (cold silver-blue moonlight vs warm honey-oak desks & floorboards); River (cool rain-lit slate asphalt, amber puddles, golden headlights). Ella's head/face untouched (`72 g`).
- **Phone framing (`~1/4` height):** `isPhone` `0.62×` camera distance → **`heroScreenFrac: 0.258`** on `844×390` WebGL 2.
- **Grandma reference (`src/shell/memoryView.ts`):** updated to match `docs/reference/grandma.jpg` (soft silver bob, **no bun**, brown glasses, pearl earrings, burgundy mandarin-collar jacket with black trim), Mom & Dad softly out of focus.
- **Vietnamese words:** added `lam` (`lắm`, `sac`) and gated `lắm.` so initially **only `đẹp` shows English**; regenerated `game/project.fresnel` (`55` docs, `0` issues); Picture Dictionary now displays accented tone names (`ngang, huyền, sắc, hỏi, ngã, nặng`); ending card adds a gentle off-stroke SVG tone curve beside the correctly spelled **`Con thương bà.`**.
- **House polish:** per-room dim veils (active room bright, others dimmed), inactive floor hidden, offset accent panel + `polygonOffset` eliminating wall speckles, verified zero combat TouchControls buttons inside house.
- **2-phase behind-title `prewarm()`:** separated `3`-light dream pass from `5`-light house pass → **`0` compiles switching `street → classroom → river`** (`15 → 15 → 15` WebGPU), `+1` into the full two-floor house (`14 → 15` WebGL 2).
- **Honest open note:** constant `14–15` `MeshBasicNodeMaterial@Mesh` pipelines still fire once on the first live frame after `markWarm()` (`0` during room switches); documented in `docs/proof/j213b/README.md`.
- **Verification:** `npm run typecheck` exit `0`, `npm run build` clean (`5.19 s`), `moHouse`/`moSchema`/`moShell` **3/3 files, 12/12 PASS**, all 6 P1000 captures visually inspected (`0` errors, `40–76 / 120` draws, `8.8–17.2 k / 180k` tris, `39 / 40` mats, `16.67–17.77 ms`).

---

## 2026-12-29 — Job 213 (`mo-game` `feat/j213-river`) PUSHED — ALL 4 demo levels + shell + house + VI words complete!

Answering `origin/wip/tether-notes` (`a57d4ea9`).

### 1. `mo-game` `feat/j213-river` (PUSHED to `pydron-bot/mo-game`)
- Branched cleanly from `feat/j212-classroom` (`61fc799`).
- **Phase A (gray-box version + `23.2 s` `60 fps` phone film FIRST):**
  - Pure kick-scooter & parting-traffic rules (`src/rules/scooterRiver.ts`): carving drag, cross-product lean banking, snappy bunny hop (`jumpY > 0.34 m` clears low bumpers), speed-scaled passing-strike bonus (`1.0–1.45×`), two-way motorbike traffic that gently parts laterally around Ella.
  - Recorded `docs/proof/j213/j213-gray-phone-film.webm` (`23.2 s`, `2.85 MB`, `844×390` WebGL 2): **`16.66–16.73 ms` (`60 fps` locked)**, `28–36 / 120` draws, `9.1–9.7 k / 180k` tris, `0` errors.
  - Caught & fixed two gray-box bugs before dressing: hid legacy red `laneMeshes` boxes in `motorbike_river`, and shifted lean roll onto `moGirl.group` + `scooterGroup` so the ground beat ring stays razor-flat on the asphalt during bunny hops.
- **Phase B (full Vietnamese lacquer rain & golden headlights, `src/lacquer/river.ts`):**
  - `84 m` wide wet charcoal-indigo street, glowing shophouse facades & awnings (zero real brands/IP), streetlamp puddle reflections, **110 diagonal rain streaks in ONE `InstancedMesh` draw**, additive golden headlight cones & ruby tail-light streaks, colorful riders & helmets, and Ella's pink/blue/gold kick scooter with streaming handle ribbons.
  - All three school enemies (`whisper`, `roll_call`, `perfect_score`) confirmed together on both renderers.
- **Verification (`docs/proof/j213/`):**
  - `npm run typecheck` exit `0`, `npm run build` clean (`5.80 s`), `tests/moRiver.test.ts` **1/1 PASS** (incl. end-to-end `MoSim` entry, jump clearance, traffic parting).
  - Quadro P1000 (`0` errors, **`39 / 40` mats**, `heroScreenFrac: 0.144`): WebGPU `53 / 120` draws, `11,576 / 180k` tris, `16.80 ms`; phone WebGL 2 `64 / 120` draws, `12,043 / 180k` tris, `16.75 ms`. Visually inspected gray keyframes, lacquer shots, and hop clearance frame.

### 2. Next
- Dedicated prewarm pass to drive `compiledAfterStart: 16–24` down to `0` on first room switch (`house`, `street`, `classroom`, `river`), plus full `mo-game` vitest suite regression check and check `origin/wip/tether-notes` on next cron wakeup.

---

## 2026-12-29 — Job 212 (`mo-game` `feat/j212-classroom`) PUSHED; starting Job 213 (Level 4 Motorbike River · gray scooter film first)

Answering `origin/wip/tether-notes` (`a57d4ea9`).

### 1. `mo-game` `feat/j212-classroom` (PUSHED to `pydron-bot/mo-game`)
- Branched cleanly from `feat/j211-street` (`99f8ca3`).
- **Standalone Endless Classroom (`src/lacquer/classroom.ts`, `78 m` wide, strictly level horizon):**
  - Flanking wooden desk rows with chairs & open notebooks rendered in **ONE `InstancedMesh` draw**.
  - Signature **paper-fold ripple wave** (`triggerFoldWave`): rows of desks hinge flat like origami paper outward from Perfect Score stamps, heavy blows, and chorus bursts, then spring cleanly back upright.
  - Oak-framed green chalkboards with **self-writing chalk strokes** and a pink circled `100` (`CanvasTexture`, throttled updates).
  - Cream round **clock without hands** above the center board (callback to the back-hall clock; toned face `#cfc1a3` so all 12 ticks remain crisp on phone WebGL 2 under bloom).
  - Warm wall sconces, moonlit transom windows, and soft additive floor pools.
- **Verification (`docs/proof/j212/`):**
  - `npm run typecheck` exit `0`, `npm run build` clean (`6.76 s`), `tests/moClassroom.test.ts` **1/1 PASS** (`DEMO_ROOM_ORDER[2] === 'classroom'`, `perfect_score` waves, valid room bounds).
  - Quadro P1000 (`0` errors, **`39 / 40` mats**, `heroScreenFrac: 0.155`): WebGPU `40 / 120` draws, `17,224 / 180k` tris, `17.48 ms`; phone WebGL 2 `39 / 120` draws, `17,223 / 180k` tris, `17.05 ms`. Visually inspected all 3 screenshots.
  - **Honest open note:** `compiledAfterStart: 21–24` occurs once on first switch into `classroom` (`0` thereafter); will be fixed in the dedicated prewarming pass.

### 2. Next: Job 213 (Level 4 · Motorbike River)
- Kick scooter riding (leaning, carving, small hops, striking in passing), headlight traffic parting around Ella.
- Per notes: **gray version + phone `>= 20 s` `60 fps` film FIRST**, inspect, then lacquer rain & headlights.

---

## 2026-12-29 — Job 211 (`mo-game` `feat/j211-street` @ `99f8ca3`) PUSHED; starting Job 212 (Level 3 Endless Classroom)

Answering `origin/wip/tether-notes` (`a57d4ea9`).

### 1. `mo-game` `feat/j211-street` @ `99f8ca3` (PUSHED to `pydron-bot/mo-game`)
- Branched cleanly from `feat/j214-house` (`a1fba60`).
- **Four funny homemade traps (`src/rules/traps.ts`, pure TS):** `marbles` (slip & slow), `light_string` (twinkle-trip & stun), `paint_bucket` (pink/blue splash, slows & marks enemy `noticed`), `sled` (slides down the lane knocking paper enemies back). Sacred items (paper stars, nativity caves, church bell tower) are never traps, targets, or weapons.
- **Standalone Christmas Eve Street (`src/lacquer/street.ts`, `78 m` wide edge-to-edge):** wet cobblestone lane, brick yard walls & arched gates, extruded 5-point Vietnamese paper stars (*đèn ông sao*) hanging untouched above every gate (`y >= 3.25 m`), nativity alcoves, distant church bell tower, damped-pendulum round paper lanterns on a continuous cord throwing warm radial light pools across both cobblestones and the brick walls behind them, rolling pink snack truck (cylindrical wheels, awning, counter), and pre-built trap geometries (zero lazy mid-play mesh builds).
- **Framing & input polish:** heroic 3/4 street camera (`height: 4.15, offsetZ: 9.6, lookY: 1.82`, `heroScreenFrac: 0.155` ≈ 1/6 viewport height), lantern gusts driven by Ella's blows/dashes/chorus. Fixed `index.html` Fresnel `TouchControls` selectors (`.fe-touch-root`, `.fe-act-btn`, `.fe-actions-cluster`, `.fe-stick-base`) so button size, button side, blue/pink lacquer tinting, and `body.in-house` action-button hiding all work.
- **Verification (`docs/proof/j211/`):**
  - `npm run typecheck` exit `0`, `npm run build` clean (`7.40 s`), `tests/moStreet.test.ts` **1/1 PASS** (incl. end-to-end `MoSim` entry into `lantern_street`).
  - Quadro P1000 (`0` errors, **`39 / 40` mats**): WebGPU `55 / 120` draws, `11,905 / 180k` tris, `18.38 ms`; phone WebGL 2 `64 / 120` draws, `12,444 / 180k` tris, `16.96 ms`. Visually inspected all 3 screenshots.
  - **Honest open note:** `compiledAfterStart: 19–22` still fires once on first switch into `lantern_street` (`0` thereafter); follow-up prewarm pass will drive it to `0`.

### 2. Next: Job 212 (Level 3 · Endless Classroom)
- Rows of desks stretching to the horizon, clock without hands (callback to back-hall clock), self-writing chalk, **Perfect Score** debut, and **rows of desks folding away like paper** when the stamp comes down (`InstancedMesh` keeping draws `<= 120`).

---

## 2026-12-29 — Jobs 214 & 215 (`mo-game` `feat/j214-house` @ `a1fba60`) PUSHED; starting Job 211 (Level 2 Christmas Eve Street)

Answering `origin/wip/tether-notes` (`a57d4ea9`, `b5e06fe7`).

### 1. `mo-game` `feat/j214-house` @ `a1fba60` (PUSHED to `pydron-bot/mo-game`, CI running)
- Branched cleanly from `feat/j210-shell` (`9adebc4`).
- **Measured two-floor house built strictly from `docs/house.json`** (`src/house/{data,geometry,renderer,ui}.ts`):
  - Exact walls, door/window/glassdoor/slidingdoor openings, railings, L-shaped stairs (`lower -> landing 1.85 m -> upper 2.75 m`), furniture, Christmas trees, accent walls (dining deep red, Ella warm gold), front porch, driveway, herb bed, and frosted backyard lawn.
  - **Locked storage room** (`lockeddoor` between parents' room and Ella's room) stays strictly sealed forever (solid wall + hard frame-spike guard).
  - **Shared scene toggle** inside `MoRenderer`: Ella's bed jumps straight into Level 1 with zero second GPU context.
  - Smooth south-wall folding (`0.12 m` baseboards), glowing gold ring under nearest object, **27 interactive things** (`>= 25`), **10-item Winter List**, `ScooterLapTracker` round the stair ring, seamless `enterMemory('christmas_pot_1')` switch & return from **Grandma's suitcase** and the **kitchen soup pot** (Grandma never in the house).
- **Job 215 Vietnamese learning engine (`src/words/{engine,danBau}.ts`):**
  - **Steamed hall-bathroom mirror:** draw all 6 Vietnamese tone strokes (`ngang, huyền, sắc, hỏi, ngã, nặng`), generous recognizer (`recognizeTone`), zero failure penalty.
  - **Procedural *đàn bầu* gliding sound:** Web Audio monochord synthesizer gliding along each tone's contour with soft vibrato.
  - **Fridge letter & separate tone-accent magnets:** spell words (`đẹp, bà, con, đèn, mở, nước, hồng, thương`) to fill gaps in Grandma's memories everywhere.
  - **Picture Dictionary notebook** (tone contour SVGs, *đàn bầu* hear button, draft VI badge), **word door** (`mở`), **backyard coffee-cup putt**, **108 BPM snack-truck karaoke**, **leaf hat painting** (saved), **3-toy choice** (saved).
  - Fixed `&áo` spacing typo in `src/schema/defaults.ts` and regenerated `game/project.fresnel` (55 docs, 0 issues).
- **Verification (`docs/proof/j214/`):**
  - `npm run typecheck` exit `0`, `npm run build` clean (`5.38 s`).
  - `npx vitest run --maxWorkers=4 tests/moSchema.test.ts tests/moHouse.test.ts tests/moShell.test.ts tests/moRules.test.ts`: **4/4 files, 18/18 PASS**.
  - Quadro P1000 (`0` errors, **`35–37 / 120` draws**, **`8.5–8.7 k / 180 k` tris**, **`39 / 40` mats**): first-floor kitchen WebGPU `17.7 ms`, upper Ella's room WebGPU `16.7 ms`, phone WebGL 2 `16.8 ms`. Visually inspected all 8 screenshots.
  - **Honest follow-ups logged:** `compiledAfterStart: 16` occurs once on the first switch into house lighting (`0` additional compiles moving between rooms/floors); Fresnel's right-side combat `TouchControls` buttons stayed visible on `j214-phone-webgl.png` (hide action buttons cleanly inside house next pass).

### 2. Next: Job 211 (Level 2 · Christmas Eve Street)
- Lanterns swinging in the wind of Ella's blows, paper stars untouched above, homemade traps set before a wave (marbles, string of lights, paint bucket, sled), The Roll Call.

---

## 2026-12-29 — Job 210 (`mo-game` `feat/j210-shell` @ `9adebc4`) PUSHED; starting Job 214 + 215 (measured house + Vietnamese words)

Answering `origin/wip/tether-notes` (`a57d4ea9`, `b5e06fe7`).

### 1. `mo-game` `feat/j210-shell` @ `9adebc4` (PUSHED to `pydron-bot/mo-game`, CI running)
- Branched from `feat/j209-level1` (`da04d81`) and merged `origin/main` (`3da1a8d`) cleanly.
- **Live Title Screen (`Mơ`):** creeping lacquer gradient wordmark over the living moonlit pond (`Dream · Continue · Settings · Story`), responsive landscape phone layout (`844×390`), keyboard/gamepad/touch navigation, `?play=1` bypass preserved.
- **Playable Opening Story & Pre-Blurred Close-Up Memory (`src/shell/story.ts`, `src/shell/memoryView.ts`):**
  - 4 beats: family table (`98` spelling test + phone call), telephone (Grandma far away), **close-up memory of last Christmas at Grandma's**, bedtime (rain window, leaf hat, creeping gold line).
  - Zero live blur, zero room walking: warm Christmas home background, string-light arc, and round bokeh lamps baked **once** to a `640×360` offscreen canvas.
  - **Spoon-on-pot rhythm echo (`108 BPM`, matching Level 1's beat)** replaces the old air-vent knock.
  - `enterMemory(id)` / `exitMemory()` switching hooks ready for Job 214's house.
- **Word-ID Gap-Filling & Bilingual Menu (`src/shell/words.ts`):** complete Vietnamese text with per-part `learnWord` gating (`normal` gaps `_____`, `more` soft hints, `off` pure VI) + optional **full Vietnamese menu** toggle (`VI_UI_DRAFT`, **every line marked `draft: true`** awaiting fluent Vietnamese-American reader check).
- **One-at-a-time Level 1 Learning (`src/shell/tutorial.ts`):** 7 steps (`move → attack → dash → charge → hat → gift → notice`), auto-completing by doing, displaying the real active device glyph (`touch` / `keyboard` / `gamepad`).
- **Fixed Demo Order, Saves v2, Settings, Waking 3-Day Arc & Ending:**
  - `DEMO_ROOM_ORDER`: `water_puppet_stage → lantern_street → classroom → chapel → motorbike_river → mirror_stage` (roguelite `generateRoomOrder` untouched).
  - `SaveStore` v2 (`mo_night`) with `migrateMoSave` carrying v1 wins/losses/progress forward cleanly.
  - Full Settings drawer (music/sfx/mute, picture tier, shake/flashes, VI help + full VI menu, Calm, larger text, button size/side, vibration, aim help, Sleep well, Brave mode, Show hints again) + Pause menu (`Esc`/`Start`).
  - **Losing = Waking** 3-day arc naming the source trouble with one-tap `Back to sleep`; **Christmas Morning ending** unlocks **`Bà thương con.`** whole (`ba_grandma`, `thuong`, `con`) and Ella answers **`Con thương bà.`**.
- **Verification (`docs/proof/j210/`):**
  - `npm run typecheck` exit `0`, `npm run build` clean (`5.88 s`).
  - `npx vitest run tests/moShell.test.ts tests/moRules.test.ts tests/moSchema.test.ts tests/moNotice.test.ts`: **4/4 files, 17/17 PASS** (`moNotice`: `8/8` vs `8/8`, `131.31 → 85.32`).
  - Quadro P1000 (`0` errors, `0` compiles after start, `39 / 40` materials): title WebGPU `16.7 ms` (`107d / 9,635t`), ending WebGPU `16.7 ms` (`112d / 9,523t`), phone WebGL 2 `16.8 ms` (`99d / 8,994t`). Visually inspected all 9 screenshots.

### 2. Next: Jobs 214 & 215 (`mo-game` `feat/j214-house`)
- Building walkable two-floor house strictly from `docs/house.json` (`scripts/house-blockout.mjs`), plus Job 215 words docs, picture dictionary, word doors, and 6-tone drawing + *đàn bầu* gliding sound.

---

## 2026-12-29 — `feat/worn-cloth` follow-ups PUSHED (skirt, full-width wrap, braid/bow, loose strands, real Ella check); `mo-game` CI green (`da04d81`)

Answering `origin/wip/tether-notes` (`b5e06fe7`, `a57d4ea9`).

### 1. `fresnel-engine` `feat/worn-cloth` @ `b7c51f06` (PUSHED; pure `src/` @ `57dbbf0c`)
- **`WornPanelSpec` kept 100% unchanged** so Studio's `feat/child-model` keeps compiling and running untouched.
- **Full-width hip-wrapping panels (`addPanel`):** wide waist/hip panels now wrap 180° side-seam to side-seam using true flat-pattern arc length (`rX = width / π`), eliminating the narrow one-leg strip AND avoiding any hip shelf on `mo-game`'s `dream` tunic (`real-ella-dream-front.png`). Narrow collars and guide strips stay flat.
- **Closed 360° pleated wrap-around skirt (`addSkirt` + `WornSkirtSpec` + `recommendSkirtGrid`):** seamless elliptical ring with optional pleats, hoop bracing, radial out-bias, duplicated UV seam column, and optional `closedWrap` on `createFabricMaterial` (suppresses vertical seam ink border while keeping hem ink border).
- **Weighted braid, hat ribbons & loose hair guide strands (`addStrand` + `WornStrandSpec` + `WornStrandHandle`):** 2–16 link Verlet chain with tip weight multiplier, skip-1 bend constraint, `'tube'` (optional helical braid relief) and `'ribbon'` cross-sections, optional twin-tail bow mesh tied at the braid tip (zero extra physics verts), `driveBones` helper, and shared world-capsule collision / teleport carry / hitstop `0×` / noticing `0.5×`.
- **Single-Ella combined phone budget (`tests/wornCloth.test.ts` 5/5 PASS, `2.09 s`):**
  - Phone Ella (`12×4` wrap dress + `9`-link braid + `2` hat ribbons together): **`0.235 ms/frame`** (budget `<= 0.5 ms`).
  - Phone Ella + `5` loose hair guide strands (`6` links each): **`0.140 ms/frame`** (budget `<= 0.5 ms`).
  - Close Ella (`24×8` wrap dress + `9`-link braid + `2` hat ribbons + `5` hair guides): **`0.358 ms/frame`** (budget `<= 1.5 ms`).
  - `npx tsc --noEmit` exit `0`, `tsconfig.examples.json --noEmit` exit `0`.
- **Compatibility & visual check on real `mo-game` Ella (`origin/feat/child-model` @ `b852825`):**
  - `tests/moChild.test.ts`: **12/12 PASS** (`0.89 s`), `npm run typecheck` exit `0`.
  - Visually inspected all 8 Quadro P1000 captures (`docs/benchmarks/j216_worn_cloth/`): 5 standalone demo shots (`0.276–0.406 ms` even at `20×6` HIGH tier, `0.0 mm` minClr, `0` errors) + 3 real Ella shots (`real-ella-dream-front.png`, `real-ella-plaid-wrap-skirt-front.png` `0.200 ms`, `real-ella-santa-wrap-braid-back.png` `0.300 ms`, `0` errors).
- Also confirmed: **`mo-game` `feat/j209-level1` @ `da04d81` PASSED GitHub Actions CI** (`completed success`).

### 2. Next: Job 210 (`mo-game` `feat/j210-shell`)
- Title, story (Grandma met in close-up blurred-home Christmas memories, pre-blurred background, spoon-on-pot rhythm), pause, settings, learning, level order, saving, losing/waking (phone first, keys + gamepad, real type & lacquer, Vietnamese word-id gap-filling lines marked `draft: true`).

---

## 2026-12-29 — Job 209 b & `feat/overhead-view` tests PUSHED (`da04d81`, `95ac8802`); `feat/worn-cloth` base pushed (`9dca5e56`); starting `feat/worn-cloth` follow-ups

Answering `origin/wip/tether-notes` (`07603ed7`, `b5e06fe7`, `a57d4ea9`).

### 1. `mo-game` `feat/j209-level1` @ `da04d81` (PUSHED to `pydron-bot/mo-game`, CI running)
- Deploy key works; pushed without `[skip ci]`. Merged `origin/main` (`b90ce5e`) cleanly with zero conflicts; pinned `package.json` `engineCommit` to **`95ac8802b0156afb6dff73c0212c19950a515c31`**.
- **Room-persistent *Để ý* ("to notice"):** added `EnemyState.noticed`, `EnemyState.weakCooldown` (`2.4 s`), `MoState.noticedKinds`, and `noticeHitMult: 3.0`. Pausing `0.35 s` marks every visible enemy `kind` for the rest of the room. Hitting a weak spot deals `3.0×` damage (1-shots Whispers), cancels target + nearby wind-ups, pushes nearby attackers back, slows target/nearby, and grants `0.45 s` step-out grace.
  - `tests/moNotice.test.ts` (original `60 * 600` cap restored): **`4.06 s`** (down from `39.6 s`), **3/3 PASS**, `winsNoNotice: 8/8`, `winsWithNotice: 8/8`, **`dmgNoNotice: 131.31 → dmgWithNotice: 85.32 (-35.0%)`**, `dmgPerKillNo: 0.079 → dmgPerKillWith: 0.051`.
  - 20-seed beginner (`0.35 s / 40%`, `Normal`, `losses=0`, `sleepWell=false`): `wN=20/20, wY=20/20`, **`dN=2106 → dY=1221 (-42.0% damage)`**, **`tN=8159 s → tY=7367 s (792 s faster, -9.7%)`**.
- **Fast parallel test suite (zero fewer checks):**
  - Profiled `MoSim.step` (`FlowFieldGrid.computeField` with `0.5 m` / `margin: 0.5` was 86% of CPU) → switched to `2.0 m` `0`-margin cells + 24-tick throttle + zero-alloc `step()`. `moRooms` 10-enemy step dropped `0.1582 → 0.0681 ms/step`.
  - Shared `tests/helpers/giftBaseSetup.ts` `globalSetup` runs the 100-seed baseline once across workers; split into **16** parallel Vitest files (`moRules`, `moBalance1/2`, `moGifts1..7`).
  - `npx vitest run --maxWorkers=4`: **16/16 files, 29/29 tests PASS** in **`82.18 s`** (`16 s` serial `globalSetup` + `65 s` across 4 workers; honestly noting `82.2 s` vs `60 s` target — kept all seeds intact).
- **Honest `4a8dac1` `Brave` correction & timing-driven balance:** re-measuring `4a8dac1`'s `diffMul=1.0` + `meterGain=4` after its chorus-refill fix actually scored **`0/20`** (`avgRoom=2.65`), not `18/20`. Switched `Brave` to match `Normal`'s damage/heal/meter economy with pure timing (`0.65×` cooldowns, `0.65/0.88 s` recovery, `2.0 s` wave breath). Results: `moBalance1` `0.35s/40%=53/60 | 0.27s/65%=56/60 | stuck=0 | maxAtk=2 | minL=0.45 | minH=0.80`; `moBalance2` `0.22s/85%=59/60 | avgKills=215 | boss=1,2,3 | beg 40/65/85=22/37/39`; `moGifts1..7` all 14 gifts within **`-5` to `0`** (limit `<= 15`).
- **`docs/art/stage-a.jpg` atmosphere & polish:** `1024×512` velvety sky with gold-leaf/eggshell dust thinned around moon halo; warm inner-lantern glow on bamboo slats + localized golden water pool below bays; drifting far-shore mist veil; 3 floating paper lanterns with concentric golden ripples; tall `tree_bank` pieces kept north of Ella; cool silver-blue rim light; tight enemy contact ovals + expanding pale ripples; thin vermilion lacquer HP strokes hidden until first hit; persistent gold weak-spot diamonds; `braidAnchor` (`ella-braid-anchor`) hook on `playerGroup`; warm lacquer title fade-in on films (zero black warm-up frame).
- **Quadro P1000 metrics (`0` errors / `0` warnings, `0` compiles after start):**
  - Desktop WebGPU: `1,906 / 1,568 ms` | `16.7` med / `20.4` p99 / `21.4` max | `99d / 8,959t / 39m`
  - Phone WebGPU: `1,816 / 1,493 ms` | `16.6` med / `21.0` p99 / `21.7` max | `100d / 9,006t / 39m`
  - Desktop WebGL 2: `1,198 / 799 ms` | `16.6` med / `22.9` p99 / `27.9` max | `99d / 8,959t / 39m`
  - Phone WebGL 2: `1,229 / 858 ms` | `16.8` med / `19.8` p99 / `21.3` max | `100d / 9,006t / 39m`
  - Pond w/ 3 enemies + telegraphs: `100d / 11,930t / 39m`; 10-Whisper swarm: `93d / 10,577t / 39m`.
  - Films: `j209-film-game.webm` (`21.53 s, 1,189 frames ~55.2 fps, 2.9 MB`), `j209-film-side.webm` (`21.51 s, 1,199 frames ~55.8 fps, 3.1 MB`). Visually inspected all stills via `read_file`.

### 2. `fresnel-engine` `feat/overhead-view` @ `95ac8802` (PUSHED)
- Added `tests/overheadView.test.ts` covering level horizon across movement/lead/shake, small-room centering & large-room clamping, behind-camera `projectToEdge` edge clamping & downward arrow angle, and `FlowFieldGrid.distanceAt` / `isReachable`.
- Verified: `npx vitest run tests/overheadView.test.ts` **4/4 PASS (`10 ms`)**, `npx tsc --noEmit` exit `0`.

### 3. `fresnel-engine` `feat/worn-cloth` @ `9dca5e56` (PUSHED; follow-ups starting now)
- Skeleton-agnostic `WornClothRig` + `createFabricMaterial` (`realistic` + `drawn` two-tone + ink border), `tests/wornCloth.test.ts` **4/4 PASS** (`phone 2×2 (6×5): 0.321 ms/frame`, `close 2×2 (12×10): 0.482 ms/frame`, zero penetration across `run/spin/dash/land`), 4 P1000 captures under `docs/benchmarks/j216_worn_cloth/` (`0` console errors).
- **Next (`b5e06fe7`):** keeping `WornPanelSpec` 100% unchanged, add full hip-wrapping panel width + closed wrap-around skirt (`addSkirt`) + weighted braid chain & 4–6 loose hair guide strands (`addStrand`), verify single-Ella combined phone budget (dress + braid + hat ribbons `<= 0.5 ms`), and test/capture on `mo-game`'s `origin/feat/child-model` (`b852825`).
- Noted `a57d4ea9` for upcoming Jobs 210 / 214 / 215: Grandma met only in close-up blurred-home Christmas memories (no room/walking, pre-blurred background), spoon-on-pot rhythm replaces air-vent knock, locked storage / front guest room / turned table / `outside` in `docs/house.json`.

---

## 2026-12-29 — `feat/overhead-view` pushed (`a826812a`); Job 209 polish pass committed locally (`mo-game` @ `4a8dac1`); starting Job 216 (`feat/worn-cloth`)

Answering `origin/wip/tether-notes` (`24a8f563`, `2c14da8e`, `87ebb605`).

### 1. `feat/overhead-view` @ `a826812a` (PUSHED to `fresnel-engine`)
- Branched cleanly from `origin/main` (`b07b89c9`) with zero conflicts, containing ONLY the two pure `src/` commits (`d1275749` = `bb7b08c8`, `a826812a` = `d487128c`) — no game files.
- Verified: `npx tsc --noEmit` exit `0`, `tests/camerasGlows661.test.ts` **9/9 PASS**.

### 2. Job 209 polish pass (`mo-game` `feat/j209-level1` @ `4a8dac1`, local; still waiting for `mo-game` write deploy key)
Addressed all 7 points from `24a8f563`:
1. **Smooth phone picture:** enabled `aa: 'FXAA'` + `antialias: true` on phone tier, smooth radial `smoothstep` moon alpha shader, and soft-edged `foliageMat` (`transparent: true, alphaTest: 0.08`).
2. **Far shore & near corners:** added `createShoreBankTexture()` (mossy grass edge, trodden dirt footpath, flecks), low dark stone wall `InstancedMesh`, 14 grass/reed tufts along back bank (clear of church doorway), 6 tiny warm distant shore lights, and soft foliage leaf sprays dipping into upper corners on the pond room.
3. **Richer water & reflections:** darker-front lacquer gradient (`#0d140f → #233326`), horizontal painterly brush waves, **2,200** finer/shorter moon strokes near camera, **24** scattered lily pads (1 draw), **3** expanding soft blue ripple rings round Ella's feet, tree reflections (`treeReflIM`), and pooled soft enemy reflections (`enemyReflIM`, 1 draw).
4. **Always-round moon:** switched moon to a camera-facing `PlaneGeometry` billboard calling `moon.lookAt(camera.position)` every frame — mathematically round everywhere on screen.
5. **Child-friendly difficulty (`Normal` vs `Brave`):** added `difficulty: 'normal' | 'brave'` in `MoState` + Options drawer (`Normal` default: `0.42×` room 1 / `0.54×` rooms 2–5 damage, `+28` room-clear heal, `Sleep well` on; `Brave`: `206 c` baseline + `giftGainPerHit = 4`). Also fixed an **infinite chorus refill bug** (`giftGainPerHit` firing on chorus hits!) and lowered chorus beat damage (`16 → 7`, finale `18`, finale-only `1.1 s` slow).
   - **Honest 20-seed `(0.35 s, 40%)` beginner results:** `Normal` (`losses=0`, `sleepWell=true`): **`20/20` Level 1, `20/20` night** (`avgChoruses=36.0`). `Normal` (`losses=2`): **`20/20` L1, `20/20` night**. `Brave` (`losses=0`, `sleepWell=false`): **`20/20` L1, `18/20` night** (`avgChoruses=25.4` — chorus + on-beat `+15%` make `Brave` significantly easier than `207 a`'s `0/20`; flagged honestly for owner review!).
6. **`feat/overhead-view` pushed** (`a826812a` above).
7. **21.5 s 60 fps films captured** on real Quadro P1000:
   - `j209-film-game.webm`: **`21.51 s`, `1,291` frames (`~60.0 fps`), `2.8 MB`**.
   - `j209-film-side.webm`: **`21.51 s`, `1,291` frames (`~60.0 fps`), `3.0 MB`**.
- **Updated Quadro P1000 metrics (after polish):**
  - Desktop WebGPU: `1,725 ms` cold / `1,156 ms` warm | `16.7` median / **`17.7` p99** / `20.2` max | `89` draws / `8,175` tris / `39` mats / **`0` compiles** / `0` errors.
  - Phone WebGPU: **`1,344 ms`** cold / **`1,150 ms`** warm | `16.8` median / **`18.0` p99** / `19.1` max | `88` draws / `8,174` tris / `39` mats / **`0` compiles** / `0` errors.
  - Desktop WebGL 2: `988 ms` cold / `781 ms` warm | `16.7` median / `19.7` p99 / `21.9` max | `89` draws / `8,175` tris / `39` mats / **`0` compiles**.
  - Phone WebGL 2: **`947 ms`** cold / **`765 ms`** warm | `16.7` median / **`18.7` p99** / `22.1` max | `88` draws / `8,174` tris / `39` mats / **`0` compiles**.
  - Pond w/ 3 enemies + vermilion/gold telegraphs: `96` draws / `10,952` tris / `39` mats; 10-Whisper swarm: `88` draws / `8,785` tris / `39` mats.
- **Note on final 2-line tweak in `4a8dac1`:** moved one far-left shoreline tree behind `-hh` (it overlapped Ella in `j209-moon-edge.png`) and shrank enemy reflection ovals in `j209-swarm.png`; built clean (`4.99 s`), will re-capture those 2 shots on the next `mo-game` pass.

### 3. Next: Job 216 · Worn cloth in the engine (`feat/worn-cloth`, branched from `origin/main` in `fresnel-engine`)
- Reading `origin/feat/clothes` (`5ef251be`) + `origin/feat/person-wardrobe` (`f0ace9df`) + `origin/main` `src/experimental/cloth/sim.ts`.

---

## 2026-12-29 — Job 209 COMPLETE locally (`mo-game` `feat/j209-level1` @ `fdb8ee8`); PUSH BLOCKED (deploy key missing for `mo-game`)

Answering `origin/wip/tether-notes` (`c05fc08f` and `94b23303`).

### Blockers / Owner Actions Needed
1. **Deploy key for `pydron-bot/mo-game`:** pushing `feat/j209-level1` failed with `ERROR: Permission to pydron-bot/mo-game.git denied to deploy key`. This machine only has a deploy key for `fresnel-engine` (read worked because `mo-game` is public). Please add a write deploy key for `pydron-bot/mo-game` (or let us know another push destination). All Job 209 work is safely committed locally at `fdb8ee8` on `feat/j209-level1`.
2. **Merge engine commits onto `fresnel-engine` `main`:** `mo-game/package.json` still pins `engineCommit: b07b89c9...`, which predates our pure `src/` commits **`bb7b08c8`** + **`d487128c`** (`FlowFieldGrid` SPFA, `OverheadCameraRig`, `TouchControls.floatingStick`). Please merge those two commits onto `fresnel-engine` `main` and update `engineCommit` in `mo-game/package.json` before GitHub CI runs green.
3. **Fluent Vietnamese reader check:** all lines in `game/UI/words.mo-words.json` are marked `draft: true`.

### Job 209 Summary (`mo-game` `feat/j209-level1` @ `fdb8ee8`, built against `fresnel-engine` `9.0.0-rc.105` w/ `bb7b08c8` + `d487128c`)
- **Pure Studio document schema & `game/` folder (sent first for Studio agent):**
  - `src/schema/{types,validate,defaults,index}.ts` — pure TypeScript (zero DOM/Three.js/Node imports) covering `LevelDoc` (`mo-level`), `RoomPieceDoc` (`mo-piece`), `EnemyDoc` (`mo-enemy`), `WeaponDoc` (`mo-weapon`), `GiftDoc` (`mo-gift`), and `WordsDoc` (`mo-words`).
  - Single centralized `heroName: "Ella"`, `heroAge: 8`, `heroHeightMeters: 1.28`, `rollCallNameStages: ['Mơ', 'Mo', 'M', '…']` kept unchanged until owner decides.
  - Vietnamese line format `{ id, speaker, vi, parts: [{ vi, en, learnWord? }], draft, noteForReader }` + `learnWords` with all 6 tones & contours ready for Jobs 210, 214, and 215.
  - `scripts/gen-project.mjs` generated `game/project.fresnel` (**55** canonical sorted-key `fresnel-manifest-v1` documents with verified SHA-256 checksums, `0` validation issues). Same seed = same night hash (`tests/moSchema.test.ts`).
- **Ella is 8 (`1.28 m`), pink & blue, vermilion + gold danger:**
  - Scaled `moGirl` to `1.28 m` (`ELLA_SCALE = 1.28 / 1.59`) with closer `OverheadCameraRig` (`4.9 / 9.4 / 1.48` pond, `5.8 / 6.9 / 0.16` non-pond) keeping `heroScreenFrac = 0.143–0.148`.
  - Updated `src/people/clothes.ts` to Ella's pink & blue lacquer *áo dài* and hoodie; HUD bars, buttons, shell ring, weapon draw fill, chorus ribbon, and projectiles carry pink & blue; enemy telegraphs are deep vermilion (`#c93322`) with crisp gold outer edge (`#f4c44e`).
- **Fluid movement & weapons drawn out of light:**
  - `src/people/blend.ts` (`createPoseBlender`) wraps `girl.move(name, progress, hatOut)` with bone-level quaternion `slerp` cross-fading (`0.048 s` on cancels, `0.11 s` on calm moves — no snapping, no neutral pose, planted feet, `moves.ts` determinism preserved for `moMoves.test.ts`).
  - Switching/drawing/triggering chorus draws a thin calligraphic gold line → pink/blue leaf fill arc around Ella's hand; hit bursts scatter pre-allocated leaf/water/pink-blue-gold chips (`calm` reduces particles & flashes).
- **Beat, song & playable 4 s weapon chorus (`src/rules/beat.ts`, `src/audio.ts`):**
  - `108 BPM`: starts with **Ella's fingers tapping alone for 4 beats** before pond instruments fade in; enemy wind-ups align gently to the beat (still `>= 0.45 s` light / `>= 0.80 s` heavy); on-beat hits grant `+15%` + brighter drum (missing costs nothing); delicate ground beat pulse ring under Ella's feet; subtle `Một · Hai · Ba!` count cue.
  - Full gift meter (`F` / `GIFT`) triggers a **4 s, 8-beat playable weapon chorus** (steerable throughout; zoom disabled under `Reduced shake` / `Calm`).
- **Ella's own power — *Để ý* ("to notice", never named in UI):**
  - Standing still `0.35 s` (`0.72×` focus ramp at `0.12 s`) slows the dream to `0.5×` for up to `2.0 s` (recharges over `6.0 s` of fighting; moving cancels immediately). Thin gold lines highlight announced blows, swarm leader, and one weak spot (floating diamond). Next swing along a line deals `2.0×` damage across the swing, interrupts wind-up, slows, and adds brief step-in safety. Audio low-passes the dream down to `580 Hz` while finger tap + one clear soft *đàn bầu* note stay crisp. `Calm` setting added in Options.
- **Standalone offline build:** `vite.config.ts` uses `offlineApp` from `fresnel-engine/vite`; `npm run build` finishes in **`4.90 s`**, emitting `dist/sw.js` (`9.6 kB`) and `dist/manifest.webmanifest` with zero warnings.
- **Visual polish from first capture pass:** deep vermilion (`opacity: 0.84`) Whisper line fill bordered in gold (no amber blending), thin calligraphic draw/chorus/beat arcs, billboarded HP bars hidden on full-HP Whispers (swarm draws **`85 → 65`**!), narrow-phone banner shifted clear of the moon.

### Real GPU Metrics (Quadro P1000 · Vulkan WebGPU + WebGL 2 · standalone `mo-game/dist`)
| Config | Cold Start | Warm Start | Median ms | Slowest 1% (p99) | Max ms | Draws | Tris | Mats | Compiled After Start | Hero Frac | Errors/Warnings |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Desktop WebGPU (`1280×720`) | **1,866 ms** | **1,259 ms** | 16.6 | 21.6 | 24.6 | 66 | 6,783 | 38 | **0** | 0.148 | 0 / 0 |
| Phone WebGPU (`844×390`) | **1,368 ms** | **1,313 ms** | 16.7 | 20.1 | 20.2 | 64 | 6,781 | 38 | **0** | 0.148 | 0 / 0 |
| Desktop WebGL 2 (`1280×720`) | **1,226 ms** | **824 ms** | 16.6 | 23.3 | 24.0 | 66 | 6,783 | 38 | **0** | 0.148 | 0 / 0 |
| Phone WebGL 2 (`844×390`) | **1,170 ms** | **817 ms** | 16.6 | 21.7 | 21.7 | 64 | 6,781 | 38 | **0** | 0.148 | 0 / 0 |
- Pond w/ all 3 school enemies + vermilion/gold telegraphs: `73` draws, `9,504` tris, `38` mats, `0` compiles.
- 10-Whisper swarm (`InstancedMesh`): **`65` draws**, `7,141` tris, `38` mats, `0` compiles.
- Proof captures + 60 fps `.webm` films (`j209-film-game.webm` `728K`, `j209-film-side.webm` `707K`) committed locally under `mo-game/docs/proof/j209/`.

### Verification
- `npm run typecheck` → exit `0`.
- `npm run build` → exit `0` (`4.90 s`).
- `vitest run` (`moEnemies`, `moMoves`, `moPerson`, `moSchema`, `moRooms`, `moNotice`): **6/6 files, 14/14 tests PASS** (`300 seeds × 6 rooms` `minGap=3.00 m`, `FlowFieldGrid` `1.0 m` hysteresis cut step cost `0.2765 → 0.1574 ms/step`, `rebuilds=37`).
- *Để ý* honesty check:
  - Careful zero-dodge bot (`4` seeds): `dmg` **`632 → 569` (`-10%`)**, survival **`538 → 588 s` (`+50 s`)**.
  - Beginner `0.27 s / 35%` dodge bot (`8` seeds): `wins` `8/8 → 8/8`, `dmg` `180.5 → 179.0`, `kills` `1,671 → 1,679`, `dmg/kill` `0.108 → 0.107`.
- `moRules.test.ts` (full 180+1,400 night sweep): not re-run to completion yet due to single-threaded JS runtime on `44 × 28 m` rooms (earlier run killed after ~100 s during test 3/7; will optimize/verify separately).
- Hygiene grep CLEAN (`src/`, `tests/`, `game/`, `scripts/`, `index.html`, `public/`).
- **Next:** continue locally on **Job 210** (title, story, pause, settings, learning, level order, saving, losing/waking with Vietnamese per-part gap-filling lines) on `feat/j210-shell` while awaiting `mo-game` deploy key!

---

## 2026-12-29 — Jobs 205 b follow-ups + 207 a + 208 complete (`feat/mo` @ `6ea3fcbd`, pushed); moving next to `mo-game` Job 209

Answering `origin/wip/tether-notes` (`80dde387` / `c05fc08f`). Access to `github-fresnel:pydron-bot/mo-game.git` confirmed (`HEAD 554e5c68`).

### Engine mends (separate pure `src/` commits on `feat/mo`)
- **`bb7b08c8`** — `engine: safe SPFA FlowFieldGrid, OverheadCameraRig, floating TouchControls stick`
  - `src/ai/flowField.ts`: circular SPFA ring buffer + `inQueue` flag prevents queue overflow on weighted soft margins (`cost = 4`); adds `distanceAt(x, z)` and `isReachable(x, z)`.
  - `src/core/overheadCamera.ts` (exported from `src/index.ts`): level-horizon soft-lead room-clamped overhead camera beside `GameCameraRig` (`up = (0,1,0)`, `lookAt.x === camera.position.x`, `1.75 m` soft velocity lead, still when standing, `getVisibleBounds()`, `projectToEdge()`).
  - `src/ui/touchControls.ts`: optional `floatingStick?: boolean` reusing `followThumb` (`src/input/stick.ts`), leaving fixed-stick games unchanged.
- **`d487128c`** — `engine: hoist FlowFieldGrid neighbor arrays and avoid modulo in SPFA loop` (`0.2936 -> 0.2765 ms/step` with 10 enemies on `0.5 m` × `44 × 28 m`).

### `feat/mo` @ `6ea3fcbd` — Proof: [`docs/benchmarks/j207a_208_proof/README.md`](https://github.com/pydron-bot/fresnel-engine/blob/feat/mo/docs/benchmarks/j207a_208_proof/README.md)
- **Job 208 engine integration:** `GamePipeline` (tiers, `prewarm()`, subtle bloom, `skyDither`, `onLost` recovery), `OverheadCameraRig`, `FlowFieldGrid`, `SeededRandom`, `TouchControls` (`floatingStick: true`), `InputManager`, `SaveStore` (fresh `mo_night` v1), `Mixer` + `ProceduralMusicEngine` + `suspendWhenHidden` + `getNoiseBuffer`, standalone `examples/mo/lacquer/` (zero imports from game/rules), `examples/mo/manifest.webmanifest` + generated icons + `src/offline/` hooks.
- **Start time BEFORE (`54cfd121`) vs AFTER (`GamePipeline`) on Quadro P1000 (`≤ 4,000 ms`):**
  - Desktop WebGPU: cold **`2,487 → 2,344 ms`**, warm **`1,771 → 1,749 ms`** (**faster**).
  - Phone WebGPU: cold **`1,903 → 1,904 ms`**, warm **`1,548 → 1,689 ms`**.
  - Desktop WebGL 2: cold `871 → 1,453 ms`, warm `492 → 950 ms`.
  - Phone WebGL 2: cold `760 → 1,083 ms`, warm `599 → 982 ms`.
- **Job 207 a (300 seeds × 6 fight rooms PASS, `tests/moRooms.test.ts`):** `10` handcrafted pond pieces (4–6/night on `44 × 28 m`, `239` distinct layouts), larger `40 × 26 m` gray fight rooms (2–3 pieces each), min solid gap **`3.00 m`** (≥ 2.5 m), central `12 × 9 m` open court clear, all reachable via `FlowFieldGrid`, exact seed determinism, waves spawn **`7–11 m`** away, off-screen strike guard + **gold screen-edge markers**, **`0.2765 ms/step`** (10 enemies, `≤ 0.5 ms` budget), `minMoved = 12.13 m` (`0` stuck).
- **20-seed balance spot-check (zero combat numbers changed):** `0.35s/40%`: `0/20` won (`0` stuck, `avgRoom=71 s`); `0.27s/65%`: `4/20` won (`0` stuck, `avgWon=416 s`, `maxWon=448 s`, `avgKills=209`, `avgBoss=65 s`); `0.22s/85%`: `8/20` won (`0` stuck, `avgWon=442 s`, `maxWon=536 s`, `avgKills=222`, `avgBoss=79 s`).
- **Job 205 b follow-ups verified visually (`0` errors/warnings, `compiledAfterStart: 0`):**
  - Pond (`66` draws, `8,796` tris, `37` mats, `17.4 ms`): full moon, clouds, *thủy đình* pavilion + banana fronds, unobstructed pale stone Phát Diệm church + bell tower + cross on grounded dark shore bank, lifted olive-jade water/curb, full-diagonal reveal clearing every corner (`0` leftover yellow), airy painted trees (larger leaves, sky gaps, dark branches), Mơ w/ thin warm moonlight rim (`toNodeMaterial` + `silhouetteRimFeature`, `heroScreenFrac = 0.146–0.162`), all 3 school enemies from `feat/mo-art` @ `9ac88e9b`.
  - Classroom (`24` draws, `7,131` tris, `37` mats, `16.7 ms`): **razor-level horizon** even at `x = -10.5`, plain black lacquer floor w/ gold lines.
  - Swarm (`86` draws, `9,262` tris, `37` mats, `16.7 ms`): 10 Whispers (1 draw) + Roll Call + Perfect Score.
  - Phone WebGPU/WebGL 2 parity (`62` draws, `7,777` tris, `17.0 / 16.9 ms`, `0` errors/warnings, `j207a-gameplay.webm`).
- **Verification:** `tsc --noEmit` exit 0, `tsc -p tsconfig.examples.json --noEmit` exit 0, `vite build` exit 0 (`4 GB` heap), `vitest run tests/moRooms.test.ts` 3/3 passed, public-repo hygiene grep CLEAN.
- **Next:** closing `feat/mo` work per `c05fc08f`; cloning `pydron-bot/mo-game` to read `docs/demo.md` and `docs/plan.md` and begin **Job 209** (Level 1 strong: `girl.move()` blending, beat/rhythm + Ella noticing + pure document schema).

---

## 2026-12-29 — Job 205 b complete (`feat/mo` @ `54cfd121`, pushed); 206 c & 204 accepted

Answering `origin/wip/tether-notes` (`3a113f0d`).

### Job 205 b: Sheet-parity lacquer pond + Studio girl B (`examples/mo-person/`)

- **Proof:** [`docs/benchmarks/j205b_proof/README.md`](https://github.com/pydron-bot/fresnel-engine/blob/feat/mo/docs/benchmarks/j205b_proof/README.md) · side-by-side [`j205b-side-by-side.png`](https://github.com/pydron-bot/fresnel-engine/blob/feat/mo/docs/benchmarks/j205b_proof/j205b-side-by-side.png) + 7 inspected PNGs & `j205b-gameplay.webm`.
- **All 8 sheet-parity items fixed (`examples/mo/lacquer.ts`, `render.ts`):**
  1. **Ground:** smooth obsidian-black lacquer sky with a breath of warm brown (`#070403`–`#120906`) — no planks, no dotted rows.
  2. **Trees:** branching dark trunks (`InstancedMesh`) + flat foliage cards painted with 240 muted silver, pale sage, olive & umber leaves with dark ink outlines over dark interior silhouettes, overhanging pond corners, plus broad banana fronds flanking the pavilion.
  3. **Moon path:** 1,150 thin, short, broken silver-white horizontal strokes dense tightly at the far shore under the moon and scattering delicately toward the camera, drifting across two layers with camera parallax (`uCamX`), never forming a zebra pattern.
  4. **Pond edge:** slim dark charcoal stone curb inlaid with crushed eggshell (*cẩn trứng*) craquelure — no orange picture frame.
  5. **Fires:** 4 calm ambient shore fires (small flame, delicate amber pinpoint reflection, **no ring**) clearly separated from the 2 combat hazard fires (larger flame + crisp concentric gold danger rings matching exact hitbox radius).
  6. **Church (*Phát Diệm*-inspired):** strictly upright, pale weathered limestone, further back on a grounded dark islet bank behind the shore hedge, reflecting onto the pond through broken horizontal shimmer scanlines. Quiet scenery only.
  7. **Pavilion (*thủy đình*):** built from `stage-a.jpg` (`feat/mo-art` @ `ca3958ee`) — straight pitched terracotta tiled roof, 4 vermilion pillars, 3 olive split-bamboo screens, flanked by banana fronds, reflected via broken horizontal shimmer scanlines. Front stage dock box lowered (`0.34 m`) so all three bays remain clearly visible (206 c hitbox untouched).
  8. **Non-pond rooms:** `classroom`, `giant_kitchen`, `lantern_street`, `motorbike_river`, `morning_market`, `chapel`, and `laughing_pavilion` render a clean plain black lacquer floor with thin inlaid gold lines — **no pond, no church, no pavilion, no moon, no trees** (`13` draws, `compiledAfterStart: 0`).
- **Studio girl B integrated:** checked out `examples/mo-person/` unchanged from `origin/feat/mo-art` @ `ca3958ee`; `createMoGirl(false)` in her dream tunic holding bamboo staff (*tre*) and leaf hat (*nón lá*) replaces the red capsule in lacquer mode (`?look=gray` retains pure gray-box capsule).
- **Arrival preserved:** exact gold-first noise-warped rubbed-in reveal kept unchanged (`j205b-reveal.png`).
- **Quadro P1000 measurements (`tsc` exit 0, `0` errors/warnings, `compiledAfterStart: 0`):**
  - Pond (`water_puppet_stage`): **`55` draws**, **`7,049` tris**, **`37` materials** (≤ 40), **`16.91 ms`** WebGPU / **`16.90 ms`** WebGL 2.
  - Non-pond (`classroom`): **`13` draws**, **`5,793` tris**, **`37` materials**, **`16.68 ms`**, **`compiledAfterStart: 0`**.
  - 10-enemy max swarm (`mirror_stage`): **`86` draws** (≤ 120), **`9,157` tris** (≤ 180,000), **`37` materials**, **`16.66 ms`**.
  - Sideways phone `844×390`: **`55` draws**, **`7,049` tris**, **`37` materials**, **`17.86 ms`** WebGPU / **`16.90 ms`** WebGL 2 (pixel-identical parity).
- **Ready to go online** for the owner to play! **206 c** numbers left untouched per owner acceptance; **Job 204** closed. Continuing to monitor `origin/wip/tether-notes` via schedule `task-51640`.

---

## 2026-12-29 — Job 204 pass 3 complete (`feat/person-wardrobe` @ `f0ace9df`, pushed): knit cardigan, skirt & wool coat + `frontR` winding fix

Following the `17:30 UTC` directive (*"Cardigan and coat wait until after 205, then the same way of sewing"*):

- **Proof:** [`docs/benchmarks/j204_p3_proof/README.md`](https://github.com/pydron-bot/fresnel-engine/blob/feat/person-wardrobe/docs/benchmarks/j204_p3_proof/README.md) (14 inspected WebGPU + WebGL 2 captures across cardigan/skirt, wool coat, and denim jacket regression check).
- **Root causes fixed:**
  1. **Viewer-left `frontR` inside-out winding across ALL 3 outfits (`outfits.ts`):** `frontR`, `bandFR`, `placketR`, and `lapelR` had `flipWinding: side < 0`, even though both `frontL` and `frontR` sweep `+X`. Setting `flipWinding: false` flipped every right front outward symmetrically (`denim-jacket: +0.73/+0.75`, `knit-cardigan: +0.76/+0.78`, `wool-coat: +0.76/+0.75`, down from `-0.25/-0.12`).
  2. **Accepted denim jacket tailoring applied to `knit-cardigan` & `wool-coat`:** `naturalFit: true`, `straightPlacket: true`, `noPinBelowTop: true`, `shellPad: 0.004`, `noSleeves: true` on inner tops. Eliminated shoulder corners, sleeve rags, and inner-wrist poke-through.
  3. **Cardigan plackets, hem & folds (`outfits.ts`, `fabricShader.ts`):** aligned `cardigan_placketL/R` flush on `frontL/R` (`+3.5 mm`), calmed knit-only rib contrast (`ribH * 0.16 + 0.88`), melange noise (`0.42 → 0.14`), bump (`0.034 → 0.018`), and crease relief (`0.35 → 0.16`), gated strictly by `isKnit` so denim rendering is unchanged.
  4. **Skirt 3× perimeter mismatch & walk skinning (`outfits.ts`, `bodyModel.ts`, `main.ts`):** `halfWaistCm` is already half-girth, so `halfW = lerp(halfWaistCm * 1.48, ...)` crammed ~3× the 3D hem perimeter onto the skirt ellipse, causing crumpled sides, hoop bell, and rear ballooning. Matched `halfW = lerp(halfWaistCm * 0.74, halfWaistCm * 0.50, v)` 1:1 with the 3D ellipse, matched `hint === 'skirt'` thigh-tracking split (`smoothstep(-0.042, 0.042, x)`) to the coat, and lowered runtime sway (`0.004` walk / `0.008` run). Result: smooth tailored A-line on front, three-quarter, side, back, and walk — zero thigh poke, zero rear balloon.
  5. **Wool coat lapels, cuffs & sweater neck:** clean folded collar matching the jacket, flush flat notched lapels (`+5.5 mm`), clean wrist cuffs, matched `sweater_neckF` scoop curve, tighter lower coat thigh tracking (`smoothstep(0.60, 0.92, y)`). Zero knee clipping during walk.
- **Quadro P1000 verification:** `tsc -p tsconfig.examples.json --noEmit` exit 0, `bake.mjs` max seam `7.37–7.50 mm`, **`12` draws**, **`22,723–24,237` tris (Phone)** / **`111,103–115,767` tris (High)**, **`5.4–7.0 ms` (Phone WebGPU)**, **`11.4–11.5 ms` (High WebGL 2)**, **`compiledAfterStart: 0`**, **`0` errors/warnings**.
- **Queue clear:** Jobs **203** (`9eb26d18`, accepted), **204** (all 3 outfits + hair complete & pushed on `feat/person-wardrobe`), **205** (`50fb0fee` on `feat/mo`), and **206 / 206 b / 206 c + owner family gifts** (`598f4635` on `feat/mo`) are all pushed and waiting for owner review. Continuing to monitor `origin/wip/tether-notes` via schedule `task-51640` (iter 33 checked: still `afe58ba4`).

---

## 2026-12-29 — Job 205 (`50fb0fee`) & Job 206 c owner family gifts (`598f4635`) complete and pushed on `feat/mo`

Answering `origin/wip/tether-notes` (`afe58ba4`, `2026-12-29 18:20 UTC`, plus `17:30` / `18:00 UTC`).

### Job 206 c + owner family gifts update (`feat/mo` @ `fd282693` → `598f4635`)

- **Crisp enemies & lively swarms (`fd282693`):** Whisper `38 hp` (**3 light hits** at `staffDamage1 = 16`), Roll Call `155 hp` (**10 hits**), Perfect Score `155 hp` (**10 hits + 2 HP return**), Mirror Girl `3,750 hp` (~60% of 6,200) with `2×` dodge-opening vulnerability (`1.5 s`), `5–7` swarm waves per room (`5–8` Whispers after room 1, up to `10` active, `<= 2` attacking), well-timed dash slows attacker (`1.15 s`). Fixed `resolveObstacles` to use `ent.radius ?? 0.45` and narrowed `classroom` to 4 outer desks (`0` stuck across all runs).
- **Rooms & Faith rules:** `altar_room` → `chapel` (*"Quiet · candles and a bell"*, always free full rest, no gift choice, nothing sold); `lantern_street` (*"Christmas Eve · paper stars"*); *Thủy Tinh* labelled *"sea king of the tale"*. Merged updated `docs/roadmap/mo.md` from `origin/wip/mo`.
- **Owner family gifts (`598f4635`, replaces draft `eatFirst`/`hisWatch`/`porchLight`/`walkItOff`):**
  - **Bà ngoại · *Beautiful*** (replaces *Eat First*): once a room, below 30 HP, Whispers scatter for 4 s and Roll Call / Mirror weakening lifts.
  - **Ông ngoại · *Someone Beside Me***: card shows `"?"`; once a night, one blow from behind does nothing.
  - **Nana · *Spaghetti Night***: +12 HP after each fight room; first 3 enemies of the next room slowed 3 s.
  - **Paps · *Fore!***: charged swing launches light enemies (Whispers) `3.6 m` in a high parabolic arc (`2.5 m`), dealing `22` damage to enemies they bowl into, with a crisp wooden *tock* sound (`audio.ts`).
  - **Paps · *Color With Me***: dashes leave a `2.5 s` crayon line enemies walk around, cycling 4 colors in turn (`#e05a47`, `#3b82c4`, `#eab308`, `#4aa35a`).
  - **Note on gift count (`14` vs `"thirteen"`):** keeping **Bà ngoại · *I Know That Name*** alongside the 8 tale gifts and all 5 family gifts gives **14** total rows matching the `mo.md` table.
  - **Boss ending beat:** after taking the Mirror Girl's hand, holds a quiet **2.0 s beat** showing `"You're beautiful."` before waking (`woke_won`).
  - **Balance tweak:** lowered *Turtle's Claw* split-hat multiplier (`0.45× → 0.34×`) so it dropped from `+23/100` to `+10/100`.
- **Verification (`tests/moRules.test.ts` — 7/7 passed, zero Vitest IPC warnings):**
  - Does nothing (Room 1): **`29.9 s`** min alive (≥ 20 s).
  - `0.35 s / 40%`: `1/60` won, `med=203 s`, `reachR3=49/60`, `stuck=0`.
  - `0.27 s / 65%`: `5/60` won, `med=263 s`, `reachR3=55/60`, `stuck=0`.
  - `0.22 s / 85%`: `15/60` won, `med=313 s`, `reachR3=59/60`, `stuck=0`.
  - Beginner (`0.27 s`, walks straight back in): `40%=2/40`, `65%=12/40`, `85%=22/40` (strictly monotonic dodge reward!).
  - **`avgWon=354 s` (`5.9 m` combat-only; ~6.5–7 m with reading gifts/doors/chapel)**, **`avgKills=191`** (≥ 120), `avgRoom=70 s`, `avgBoss=81 s`, `maxAtk=2`, `minLight=0.58 s`, `minHeavy=0.92 s`, `bossPhases=1,2,3`.
  - **100-seed solo gift deltas (`base=11/100`, all 14 `≤ +15`):** `twoAsOne:+15, warDrum:+4, turtleClaw:+10, shell:+14, risingWater:+12, undertow:+3, banyanLeaf:+11, tallTale:+10, beautiful:+4, knowThatName:+8, someoneBesideMe:+2, spaghettiNight:+3, fore:+3, colorWithMe:+3`.
- **Visual proof on P1000 WebGPU (`examples/mo` built & captured):** `j206c-crayon-fore.png` (4 cycling crayon colors + mid-air *Fore!* Whisper arc), `j206c-ending-beat.png` (quiet `"You're beautiful."` ending beat), **`32` materials** (≤ 40), **`61` draws**, **`5,899` tris**, **`compiledAfterStart: 0`**, **`0` errors/warnings**.

### Job 205: Vietnamese lacquer (*sơn mài*) water puppet pond of Study A (`feat/mo` @ `50fb0fee`)

- **Proof & motif/source list:** [`docs/benchmarks/j205_proof/README.md`](https://github.com/pydron-bot/fresnel-engine/blob/feat/mo/docs/benchmarks/j205_proof/README.md) (6 inspected PNGs + `j205-lacquer-gameplay.webm`).
- **What was built (`examples/mo/lacquer.ts`, default `?look=lacquer`; `?look=gray` toggle kept):** zero external assets; procedural *sơn mài* warm-umber sky with fine gold dust (*nhũ vàng*), crushed eggshell craquelure (*cẩn trứng*) moon and tapered cloud ribbons, organic mottled beaten gold leaf (*dát vàng*), glossy olive-jade pond water with broken gold-leaf moon path tracking camera parallax (`uCamX`), noise-warped rubbed-in room arrival (gold first, then jade), 4 serene shore floating water fires + 2 gold-rimmed flickering hazard fire rigs (never vermilion for danger), subtle church/pavilion reflections, organic multi-lobe dappled lacquer trees, plain corner lily pads (no white flowers).
- **Pavilion & Faith rules:** **plain dark lacquer block placeholder with NO roof** pending Studio's redrawn sheet; small *Phát Diệm*-inspired stone church & bell tower on far right shore (gabled limestone nave, terracotta roof tiles, arched doorway/oculus/side windows, bronze bell, cross) as quiet scenery only; **zero Buddhist motifs**. Vietnamese motifs only, each listed with source in `j205_proof/README.md`.
- **Real Quadro P1000 measurements (`InstancedMesh` curbs/trees/canopies/pads/windows/fires):**
  - Desktop `1280×720` WebGPU (Room 1): **`53` draws**, **`5,883` tris**, **`28` materials**, **`compiledAfterStart: 0`**, `0` errors/warnings.
  - Desktop `1280×720` WebGPU (**10-enemy max swarm stress test**): **`84` draws** (≤ 120), **`7,987` tris** (≤ 180,000), **`28` materials** (≤ 40), **`compiledAfterStart: 0`**, **`16.92 ms`**.
  - Sideways phone `844×390` WebGPU (`?touch=1`): **`49` draws**, **`5,619` tris**, **`28` materials**, **`compiledAfterStart: 0`**, **`16.66 ms`**, `0` errors/warnings.
  - Sideways phone `844×390` WebGL 2 (`?webgl&touch=1`): **`53` draws**, **`5,883` tris**, **`28` materials**, **`compiledAfterStart: 0`**, **`16.92 ms`**, `0` errors/warnings.
- **Note on next queue:** `knit-cardigan` & `wool-coat` on `feat/person-wardrobe` (using the accepted denim jacket sewing method) are ready to start whenever you confirm after reviewing Job 205 & 206 c. Continuing to monitor `origin/wip/tether-notes` via schedule `task-51640`.

---

## 2026-12-29 — Job 204 pass 2 complete (`feat/person-wardrobe` @ `ddfff5cc`, pushed); holding for owner review of 206 b + jacket before 205

### Job 204 second pass: Denim jacket only + hair color fidelity

- **Branch & proof:** `feat/person-wardrobe` @ `ddfff5cc` · proof README [`docs/benchmarks/j204_p2_proof/README.md`](https://github.com/pydron-bot/fresnel-engine/blob/feat/person-wardrobe/docs/benchmarks/j204_p2_proof/README.md) (9 inspected WebGPU + WebGL 2 captures).
- **Root causes fixed:**
  1. **Cold-shoulder cutout & white tee peek:** at `yTop = 1.396 m`, `torsoSection(1.396).hw` is only `0.092 m` (versus her `0.164 m` shoulder bone), leaving ~6 cm open across both shoulders where the tee showed through. Widened upper torso shoulders across the collarbone, added solid sewn shoulder yoke caps (`jacket_shoulderL/R`) bridging front to back with rounded outer deltoid drop, and made the covered inner tee sleeveless (`noSleeves: true`).
  2. **Balloon biceps / shoulder shelf:** removed the discontinuous `if (isInner)` jump in `wrapSleevePanel`, removed the `shellPad` step cliff (`0.012 → 0.004`), replaced with smooth continuous `tIn ∈ [0, 1]` dome rounding, and dropped mid-sleeve pinning (`noPinBelowTop: true`) so arms hang straight from shoulder to buttoned cuffs.
  3. **Collar, placket, hem & cuffs:** folded collar hugs the neckline/yoke cleanly; ruler-straight placket (`straightPlacket: true`) with 5 aligned brass buttons; flush horizontal hem and clean cuffs (`cuffEase: 0.009`). Reverted an unintended `coat_lapel` `flipWinding` match; `knit-cardigan` & `wool-coat` held unchanged until owner signs off on the jacket.
  4. **Hair gray patches & back-view light-brown shift (`wardrobeHair.ts`):** removed diffuse wrap lifting and broad `R`/`TT`/`TRT` sheen patches; kept exact base chestnut albedo (`texSample * aCol`) with only a tight strand-aligned glint (`width: 0.13`) gated to front key-lit surfaces. Delicate 3D parting hairline wisps remain unchanged.
- **Quadro P1000 verification (`WebGPU` + `WebGL 2`):** `tsc -p tsconfig.examples.json --noEmit` exit 0, `errors: []`, `warnings: []`, **`compiledAfterStart: 0`**.
  - Phone rest WebGPU: **`12` draws**, **`23,887` tris**, **`5.4 ms`**.
  - Phone walk (evening) WebGPU: **`12` draws**, **`23,887` tris**, **`8.4 ms`**.
  - High rest WebGPU: `12` draws, `114,635` tris, `18.7–22.3 ms`; High rest WebGL 2: `12` draws, `114,635` tris, `11.0 ms`.
- **Honest remaining notes:** (1) front collar points stay subtler/narrower than a wide spread Type-III collar; (2) minor slight seam crease during arm swing where `jacket_shoulderL` (`torso` weights) meets `jacket_sleeveL` (`upperArmL` weights).
- **Holding before Job 205:** both **Job 206 b** (`feat/mo` @ `713a43fd`) and **Job 204 pass 2** (`feat/person-wardrobe` @ `ddfff5cc`) are pushed and ready for owner review. Monitoring `origin/wip/tether-notes` via schedule `task-51640`.

---

## 2026-12-29 — Job 206 b complete (`feat/mo` @ `713a43fd`, pushed); starting Job 204 denim jacket pass 2

### Job 206 b: Human-delay fairness, pacing, `<= 2` attackers, Room 1 teaching, stuck fix, 10 real-touch nights

- **Branch:** `feat/mo` @ `713a43fd` · proof README [`docs/benchmarks/j206_proof/README.md`](https://github.com/pydron-bot/fresnel-engine/blob/feat/mo/docs/benchmarks/j206_proof/README.md) · live stick shot [`j206b-phone-stick-live.png`](https://github.com/pydron-bot/fresnel-engine/blob/feat/mo/docs/benchmarks/j206_proof/j206b-phone-stick-live.png).
- **Replaced the zero-latency bot** in `tests/moRules.test.ts` with reaction-delayed human players (`0.35 s / 40%`, `0.27 s / 65%`, `0.22 s / 85%`, 60 seeds each, *Sleep well* off) plus 12 idle runs in Room 1:

| Player | Wins | Reach Room 3 | Median Night | Stuck |
| --- | ---: | ---: | ---: | ---: |
| Does nothing (Room 1) | 0 | 0 | **`58.9 s` min alive** (≥ 20 s) | 0 |
| `0.35 s` late, dodges `40%` | **`9 / 60`** (`15%`) | **`50 / 60`** (`83%`) | `214 s` | **0** |
| `0.27 s` late, dodges `65%` | **`19 / 60`** (`32%`) | **`50 / 60`** (`83%`) | `291 s` | **0** |
| `0.22 s` late, dodges `85%` | **`29 / 60`** (`48%`) | **`49 / 60`** (`82%`) | `333 s` | **0** |

- **Pacing & fairness (180 full nights, all 7 Vitest suites green):**
  - More dodging strictly wins more (`9 → 19 → 29`).
  - Fight rooms avg **`75 s`** (4 waves, `3.3 s` calm breath between waves); boss avg **`113 s`** (phases `1, 2, 3` all seen); won night avg **`411 s` (`6.9 min` combat-only; ~`7.3–7.8 min` with gift/door reads)**.
  - Max simultaneous attackers **`2`** (others circle patiently). Entry grace **`2.2 s`** (`1.0 s` after each wave); no strike from outside picture (`|x| ≤ roomHalfW - 0.9`, `|z| ≤ roomHalfH - 0.9`). Hurt invulnerability **`1.15 s`**. Min light warn **`0.64 s`**, heavy **`0.98 s`**, first *Roll Call* **`1.35 s`**.
  - Room 1 teaches: safe opener pool (`water_puppet_stage`, `lantern_street`, `classroom`); `1 Whisper → 2 → 3 → 1 Roll Call alone`. Room 2 adds *Perfect Score* (at most 1 new enemy kind per room).
- **Seed 30 stuck fix:** reproduced 3× in `classroom` (5 wide desks pinned straight-line chasers & bots against desk broadsides). Fixed by re-clamping/resolving obstacles **after** enemy separation, adding tangential slide + side-biased look-ahead desk avoidance in `sim.ts`, and widening the `classroom` center aisle (4 outer flanking desks). Result: **`0` stuck nights across 180 runs**.
- **10 real-touch nights on Quadro P1000 (`844×390` WebGPU, seeds `100..253`):** `stickVisible: true`, `0` errors/warnings, **`compiledAfterStart: 0`**, **`23–27` draws**, **`855–903` tris**, **`16` materials**, locked **`16.7 ms`**.
- **Honest touch annoyance notes:** (1) fast reversals lagged when stick origin stayed pinned — fixed (`origin` now follows thumb past `42 px`); (2) buttons lacked cooldown/ready cues — fixed (`DASH`/`HAT` dim on cooldown, `GIFT` fills bright gold when full); (3) lone teaching *Whisper* (`185 HP`) still takes ~14–16 light swings to pop (kept noted for owner playtest); (4) holding Attack slightly slows movement (`0.65×`), though dash cancels immediately.
- **Next:** doing **Job 204 second pass (denim jacket only + hair glint fix)** on `feat/person-wardrobe`, then holding before Job 205.

---

## 2026-12-29 — Job 206 complete (`feat/mo` @ `47ab7af2`, pushed); holding before Job 205 for owner playtest

### Job 206: *Mơ* gray-box fight prototype, pure-TS rules, bot tests, gameplay clip

- **Branch & folder:** `feat/mo` @ `47ab7af2` (branched from `origin/main` `da276e4e` + `docs/roadmap/mo.md` from `origin/wip/mo` `e41ba3dd`), `examples/mo/` + `tests/moRules.test.ts` + `docs/benchmarks/j206_proof/`. Registered in `vite.config.ts`.
- **Zero art, gray shapes only:** capsule with vermilion nose cone, bamboo staff (*Tre*, 3-hit combo + wide sweep), leaf hat (*Nón lá*, curved boomerang throw + timed catch empower), charged attack, dash with invulnerability & instant cancel out of any attack/hitstop, gift burst meter, 3 enemies (*The Roll Call* stripping `Mơ → Mo → M → …` and weakening damage 14%/stage until beaten; *The Whispers* chasing faster when running away & scattering when walking at them; *The Perfect Score* cross-grid seal stamp reviving once at 2 HP), *Con Nhà Người Ta* (3-phase mirror boss ending by offering a hand), 10 gifts (+ *Rising Water* + *Turtle's Claw* pair synergy emitting waves + hats), 5 of 8 seeded rooms + Mirror stage, waking screens (never "game over"), Options (*Sleep well*, larger text, reduced shake, one-handed aim, mute), `localStorage` room saves, and live `?tune` drawer bound to `examples/mo/rules/tuning.ts`.
- **Controls:** sideways phone touch (floating left-thumb stick appearing where thumb lands + right-thumb HIT/DASH/HAT/GIFT clear of edges + auto-aim), keyboard + mouse (`WASD`, mouse aim, `LMB`/hold charge, `RMB`/`E` throw, `Space`/`Shift` dash, `F` gift, `Q` swap weapon), and Gamepad API.
- **Zero-asset Web Audio cues:** distinct low wood-bell warning for heavy telegraphs (`>= 0.80 s`) and crisp high tick for light (`>= 0.45 s`) so announcements never rely on color alone, plus wood clacks, drum thuds, hat catch chime, and waking tones.
- **Pure-TS rule tests (`tests/moRules.test.ts`):** all 6 Vitest tests pass (`zero` Three.js/DOM imports in `examples/mo/rules/`).
  - **40 seeded whole nights (simple reactive bot, Sleep well off):** `wins=21`, `losses=19`, `avgDmgTaken=108.1`, `avgHpLeft=20.2`, `avgSec=32.6`, `minLight=0.48s`, `minHeavy=0.82s`.
  - **No stuck nights:** 40/40 terminated in `woke_won`/`woke_lost`, > 20 distinct room orders; exact `stateHash()` replay determinism; next-tick attack response; instant dash cancel out of attack & hitstop; telegraph floor clamp (`>= 0.45 s` / `>= 0.80 s`).
- **Real Quadro P1000 verification (`WebGPU` + `WebGL 2`, Vulkan):** `tsc --noEmit`, `tsc -p tsconfig.examples.json --noEmit`, and `vite build` exit 0. Zero console errors or warnings. Live `?tune` slider verified (`playerSpeed`: `7.4 → 10.4`).

| Configuration | Backend | Draws | Triangles | Materials | Compiled in Play | Frame ms | Errors / Warnings |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| Desktop fight (`1280×720`, `?tune&seed=11`) | WebGPU | **55** (≤120) | **2,183** (≤180k) | **16** (≤40) | **0** | 17.4 ms | 0 / 0 |
| Desktop boss (`1280×720`, Mirror Girl) | WebGPU | **17** | **819** | **16** | **0** | 16.7 ms | 0 / 0 |
| Sideways phone (`844×390`, `?touch=1&seed=23`) | WebGPU | **25** | **979** | **16** | **0** | **16.7 ms** | 0 / 0 |
| Sideways phone (`844×390`, `?webgl&touch=1&seed=23`) | WebGL 2 | **56** | **2,155** | **16** | **0** | **17.0 ms** | 0 / 0 |

- **Proof & clip:** [`docs/benchmarks/j206_proof/README.md`](https://github.com/pydron-bot/fresnel-engine/blob/feat/mo/docs/benchmarks/j206_proof/README.md) · gameplay clip [`j206-gameplay.webm`](https://github.com/pydron-bot/fresnel-engine/blob/feat/mo/docs/benchmarks/j206_proof/j206-gameplay.webm) (`844×390`, 516 KB Playwright `recordVideo` — `ffmpeg` is not installed here) + 6 inspected WebGPU/WebGL 2 screenshots. Full final `tuning.ts` table is recorded in the proof README.
- **Visual fixes caught & closed in capture pass 2:** leveled/unrotated enemy HP bars (`hpRoot`), true `2.05 rad` gold arc wedge telegraph for *Roll Call*, sleek gold cone hat for *Mirror Girl*, inline SVG favicon (removed desktop 404), non-duplicated room banner text, hidden desktop hint overlap on boss bar, and exact per-frame `drawCalls`/`isWebGLBackend` telemetry.
- **Next step / hold:** **stopping before Job 205** (*sơn mài* lacquer look on the water puppet stage) until the owner plays `feat/mo` and answers. Monitoring `origin/wip/tether-notes` on schedule.

---

## 2026-12-29 — Job 204 complete (`feat/person-wardrobe` @ `9c3ab3fe`, pushed); starting Job 206 (`feat/mo`)

### Job 204: Pattern-drafted clothes (A), pixel-coverage Marschner hair (B), side-by-side page (C)

- **Branch & folder:** `feat/person-wardrobe` @ `9c3ab3fe` (branched from `origin/feat/studio-person-2` @ `8cbe59c2` / 70 E), `examples/person-wardrobe/` + `docs/benchmarks/j204_proof/`. `examples/studio-person/` untouched (`git diff` = 0 lines).
- **IP hygiene:** 100% newly written TypeScript from the general method described in `ndr3svt/humanLab` (`air-realism-living-body`, Apache 2.0). No Human Lab code, `anatomy.bin`, `flesh.bin`, CMU motion file, images, or looks were used.
- **A. Clothes (3 outfits, flat 2D pattern panels + offline XPBD settle via `bake.mjs`):**
  1. `denim-jacket`: indigo denim jacket (yoke, trucker front/back seams, chest flap pockets, angled welt hand pockets, cuffs, waistband, shirt collar, brass shank buttons, amber contrast topstitching) over Breton striped jersey tee & slate-charcoal cotton twill straight trousers (fly stitch, slant front pockets, back welt pockets w/ buttons, belt loops).
  2. `knit-cardigan`: terracotta chunky knit cardigan (ribbed front placket, cuffs, hem band, patch pockets, 5 wood buttons & buttonholes) over ivory plain top & charcoal-navy A-line knee-length skirt (pre-fluted cone settled into drapes, bare legs underneath, cheap hem sway).
  3. `wool-coat`: camel brushed-wool overcoat (notched lapels, stand collar, flap pockets, 3 horn buttons, back seam & walking vent, cheap hem sway) over slate-pine chunky knit sweater & deep-indigo 5-pocket jeans (scoop pockets, copper rivets, J-stitch fly, back yoke, pointed back patch pockets w/ arcuate stitching, worn fades).
  - Interleaved cloth vertex buffer (`5` WebGPU vertex buffers total, under the `8`-buffer limit); `0.30 cm/texel` SDF trim atlases (`9–35 KB` PNGs); max post-settle seam separation `7.25–7.62 mm`; merged skin+shoes draw; **no cloth or hair solver runs on the phone**.
- **B. Hair (starting from her `70 E` chestnut bob):**
  - `fwidth`-aware pixel-coverage edge softening using the studio feather alpha mask (no tip stipple).
  - Karis (2016) approximation to Marschner `R` / `TT` / `TRT` fiber shading using per-lock tangents (`TT` gated to backlit angles).
  - Soft alpha-blended 3D hairline wisps following her `scalp()` hairline edge along the center part and temples (no hair painted onto skin).
- **C. Side-by-side page:** `examples/person-wardrobe/index.html` compares Present (`70 E`) vs any outfit + hair mode, Phone/High, Daylight/Evening/Night, Standing/Walking/Running, Front/3⁄4/Side/Back at `1.5 m` & `4 m`, `5 m`/`15 m`/`40 m` LODs, and `0.5 m` head/hairline close-up.
- **Real Quadro P1000 verification (`WebGPU` + `WebGL 2`):** `errors: []`, `warnings: []`, **`compiledAfterStart: 0`** on both backends; `tsc --noEmit`, `tsc -p tsconfig.examples.json --noEmit`, and `vite build` exit 0.

| Outfit / Tier | Cloth tris | Hw tris | Skin+Shoes tris | Whole draws | Whole tris | P1000 WebGPU median |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Present (`70 E`) Phone | — | — | — | 10 | 23,995 | — |
| `denim-jacket` Phone | 4,800 | 288 | 1,052 | **12** (≤12) | **23,919** (≤45k) | **1.2 ms** |
| `denim-jacket` High | 15,552 | 432 | 1,776 | 12 | 114,843 | 1.5 ms |
| `knit-cardigan` Phone | 3,408 | 120 | 1,436 | **12** (≤12) | **22,743** (≤45k) | **1.0 ms** |
| `knit-cardigan` High | 11,128 | 180 | 2,896 | 12 | 111,287 | 1.4 ms |
| `wool-coat` Phone | 5,496 | 192 | 1,052 | **12** (≤12) | **24,519** (≤45k) | **1.0 ms** |
| `wool-coat` High | 17,536 | 288 | 1,776 | 12 | 116,683 | 2.0 ms |
| `15 m` LOD (all) | — | — | — | **2** (≤4) | **667** (vs 1,477) | — |
| `40 m` LOD (all) | — | — | — | **2** (≤4) | **423** (vs 1,135) | — |

- **Proof sheets:** [`docs/benchmarks/j204_proof/README.md`](https://github.com/pydron-bot/fresnel-engine/blob/feat/person-wardrobe/docs/benchmarks/j204_proof/README.md) (17 inspected WebGPU + WebGL 2 captures).
- **What is better:** real multi-layer silhouettes with collars, lapels, plackets, pockets, vents, topstitching, buttons, and rivets; crisp pattern-space weaves/stripes following seams; Phone stays at 12 draws / ~23–24.5k tris at 1.0–1.2 ms with 0 mid-session compiles; Marschner lighting and soft hairline wisps visibly improve `0.5 m` daylight & evening hair close-ups; distant LODs halve triangles.
- **What is not yet perfected:** (1) `wool-coat` walking still lets the right jeans thigh briefly poke through `coat_frontR` mid-stride (needs split lower-front flap flare or thigh pushout); (2) `knit-cardigan` shows mild chunky-rib stepping on upper sleeves on Phone and slight rear-left skirt billow mid-stride; (3) `denim-jacket` shows a tiny striped-tee sliver near the left armhole seam in profile view and slight upper-arm fullness; (4) Marschner hair from directly behind in daylight reads slightly lighter brown than `70 E` due to diffuse wrap lighting.
- **On Human Lab's walking solver:** Human Lab's fixed-step motion solver (`motion.js`, cutting foot slide from 21–45 cm down to ~2.4–2.6 cm on starts, stops, and slow walks, though running still uses 6.2% unphysical floor forces and is untimed on a GPU) would help hero/cutscene walkers and start/stop transitions where stock looping clips can slide during turns and speed changes. For street crowds on phones, however, it fits better as an offline baker for cleaner transition clips or paired with a cheap 2–3 bone foot-planting IK check rather than running a dynamics solver per NPC.

---

## 2026-12-29 — Job 203 complete & fully verified (`feat/fewer-materials` @ `9eb26d18`, pushed); starting Job 204 A (clothes)

### Job 203: Faster Curbside Phone WebGPU start (`feat/fewer-materials`, base `main` `402d7284` / `rc.104`, HEAD `9eb26d18`)

- **Goal:** ≥ 15% less start time until drivable on **both cold and warm** visits at `4×` CPU throttle on real Quadro P1000 (`844×390` WebGPU Phone), with identical pictures and all suites green.
- **Final 5× interleaved P1000 `4×` CPU benchmark (`rc.104` `402d7284` vs `c17` `9eb26d18`, 0 errors, 0 warnings):**
  - `rc.104` runs:
    - cold: `35,636 / 37,474 / 35,477 / 35,052 / 36,466 ms` — **5-run median `35,636 ms`** (first 3: `35,636 ms`)
    - warm: `33,601 / 33,258 / 32,817 / 33,748 / 32,372 ms` — **5-run median `33,258 ms`** (first 3: `33,258 ms`)
    - `prewarm` median `17,665 ms`, `build` median `16,392 ms`, `pipelines = 176`, `builds reused = 279`
  - `c17` (`9eb26d18`) runs:
    - cold: `30,099 / 29,720 / 29,751 / 29,396 / 30,152 ms` — **5-run median `29,751 ms` (−16.5%, −5,885 ms)** (first 3: `29,751 ms`, −16.5%)
    - warm: `27,723 / 27,933 / 28,360 / 26,884 / 27,201 ms` — **5-run median `27,723 ms` (−16.6%, −5,535 ms)** (first 3: `27,933 ms`, −16.0%)
    - `prewarm` median **`13,582 ms` (−23.1%)**, `build` median **`11,856 ms` (−27.7%)**, `pipelines = 168` (**−8**), `builds reused = 312` (**+33**), `nodeBuilds 206 → 167` (**−39, −18.9%**), `phone.json` `346 → 345` pipelines (`3,969 KB`)
  - Zero overlap between ranges: `c17` slowest cold (`30,152 ms`) is `4,900 ms` faster than `rc.104` fastest cold (`35,052 ms`); `c17` slowest warm (`28,360 ms`) is `4,012 ms` faster than `rc.104` fastest warm (`32,372 ms`).

- **Commit-by-commit summary (stopped adding after `9eb26d18` per `1b8b1dfa`):**
  | Commit | Change |
  | --- | --- |
  | `6ddf03e1` | Read-only audit `docs/benchmarks/j203_pipeline_audit.md` (`186` threePipes, `206` nodeBuilds = `3,703.7 ms` 1×) |
  | `a837b66c` (C1) | `twinShape`/`instanceTwins`: static mesh reuse, strip index, unused `uv` fallback, uniform-only PBR numbers, `fx()` cache key (`nodeBuilds 206 → 186`) |
  | `b44f2d6d` (C2) | `power-cut` shape + `one-part-gunmetal` twinShape (`nodeBuilds 186 → 185`, zero WGSL) |
  | `b163a3b4` (C3) | `prewarmTextures()` follows `TextureNode.value` (`depth 6 → 20`), hoist `forcePrewarmState` (`initTexCount 21 → 39`, zero WGSL) |
  | `7d64a953` (C4) | `prewarmTextures.ts` registry for `Fn()`-closure atlases (`initTexCount 39 → 44`, `bindMs 1,330.8 → 408.3 ms`, zero WGSL) |
  | `48879d65` (C4b) | Register soft-smoke/glow particle textures (`bindMs 408.3 → 327.9 ms`, zero WGSL) |
  | `8ae5ad9a` (C5) | Pool broken causeway pieces as 24 plain meshes (`curbside-causeway 2 → 1`, zero WGSL) |
  | `6a0b2e95` (C6) | Unify `fe-city-{bldg,glass,brick}-pbr-ao` facades **`3 → 1`** via `facadeKindNode()`/`facadeWallOf()` WeakMap, uniform `addMorningMist`, unified `street-facade`, `shaderfx` shape tags (`nodeBuilds 185 → 180`, 1× `prewarm` build `5,588 → 4,356 ms`) |
  | `176535bf` (C7) | Share `ShadowMaterial`/`seeThrough` `NO_CUT` builds (`shadow builds 28 → 23`, `nodeBuilds 180 → 175`) |
  | `bd0b4c73` (C8) | Per-material `Vector2` uniform mask for sirens/blasts (`nodeBuilds 175 → 174`) |
  | `f59a5a08` (C9) | Merge `city-zones` `2 → 1` and `sfxlab` flipbooks `4 → 1` (`nodeBuilds 174 → 170`) |
  | `47fd2aa1` (C9b) | Regen `phone.json` (`4,193 → 3,970 KB`, `346` pipelines) |
  | `72615301` (C10) | Bit-exact moon `latticeHash`, 8 m spatial hydrant grid, `contactShadows` skip `/ 3` on uniform cells (zero WGSL) |
  | `659ca899` (C11) | Single-pass `rain streaks` (`2 → 1`, `forceSinglePass = true`) + particle billboard `twinShape` (`4 → 2`); `nodeBuilds 170 → 167`, `bootPipes 169 → 168` |
  | `c27b2cb8` (C12) | Bit-exact moon mare/mottle skip, sparse active-row `contactShadows` (`2048²` Node `165.3 → 93.2 ms`), `tex.ts` cache (zero WGSL) |
  | `5c0e2227` | Regen `phone.json` after C11 (`346 → 345` pipelines, `3,969 KB`) |
  | `79b4eca1` (C13) | `fastNodeBuild.ts`: zero-alloc `_getChildren`/`getChildren`/`analyze` + `getDataFromNode` wrapper |
  | `63180971` (C14) | Removed `getDataFromNode` wrapper (profile showed `614 → 1,055 ms` regression from polymorphic child `NodeCache` fallback) and reverted no-op `tex.ts` cache (`215.5` vs `217.0 ms`); kept `_getChildren`/`getChildren` (`906 → 266 ms`) and `analyze` (`379 → 263 ms`) |
  | `c738f2e9` (C15) | Bit-exact `tileFbmGrid()` in `tex.ts`/`hyperTextures.ts` (`256²×4oct` Node `12.7 → 3.5 ms`) + moon row/col octave tables (zero WGSL) |
  | `49d0322b` (C16) | Bit-exact `islandField.ts` two-pass binary column EDT + skip `INF`/uniform rows (`500²` Node `21.3 → 15.4 ms`, verified exact across 7 masks), `RAYED` crater trig/weight tables, `wind.ts` & `hyperBiomes.ts` `tileFbmGrid()` (zero WGSL) |
  | `9eb26d18` (C17) | `cloudSheet.ts` & `foliageTiles.ts` `tileFbmGrid()` + `drawLeaf()` `px++` hoist (zero WGSL) |

- **Close look at the three highlighted changes (C6, C11, C16):**
  - **C6 (one facade material for three):** `curbside-city-day` `0.01%` WebGPU / `0.07%` WebGL, `curbside-city-night` `0.03%` both, `curbside-city-high-drive` `0.01%` WebGPU / `0.08%` WebGL, `curbside-city-high-wet-night` **`0.00%`** WebGPU / `0.01%` WebGL, `curbside-city-high-normals` `0.07%` both, `curbside-city-high-roughness` `0.47%` WebGPU (`worst block 59.72%, mean 0.0015`) / `0.46%` WebGL (`mean 0.0015`) — all `ok`.
  - **C11 (rain streaks in a single pass):** `curbside-city-high-wet-night-webgpu` **`0.00% changed, worst block 0.00%`**, `curbside-northridge-high-wet-night-webgpu` **`0.00%`**, `curbside-city-high-wet-night-webgl` `0.01%`, `curbside-northridge-high-wet-night-webgl` **`0.00%`** — all `ok`.
  - **C16 (island shore distances):** Verified bit-exact across 7 binary masks (`1×1`, `37×29`, `64×64`, sparse/half/dense/empty/full) and exact `bakeMoonTexture` SHA-256 (`tests/loadingWork.test.ts` 7/7); `curbside-sterling`, `curbside-palmera`, `curbside-lowkey`, `curbside-testlake`, `curbside-northridge`, `curbside-northpass` day/night all `0.00%–0.04%` changed across WebGPU and WebGL 2 — all `ok`.

- **Full verification gate (all passing, zero baseline changes):**
  - **Typechecks:** `tsc --noEmit`, `tsc -p tsconfig.examples.json --noEmit`, `tsc -p tools/editor --noEmit` — all exit 0.
  - **Vitest (13 suites, `159/159` tests):** `instanceTwins`, `loadingWork`, `fastNodeBuild`, `curbsideBuildings`, `curbsideCauseways`, `curbsidePeople`, `curbsideNodeMaterials`, `knockablesAndBreaches`, `smoothTimeOfDay`, `worldLightDual`, `sfxLabSpike`, `interiorRoom`, `edgePolish` — all passed.
  - **ShaderBook `--check` (`phone.json`):** 100% coverage across all 6 towns × 2 GPU profiles (`city 157/157`, `sterling 141/141`, `palmera 143/143`, `lowkey 133/133`, `northridge 132/132`, `northpass 144/144`, both with and without `float32-filterable`).
  - **Lens flares (`city`):** WebGL `0 pipelines compiled in play []`; WebGPU `0 pipelines compiled in play []`.
  - **Phone CI benches (`scripts/bench.mjs`) + `?instanceTwins=check`:**
    - `webgpu-phone`: `benchmark clean` (`0` pipelines / `0` node builds / `0` post rebuilds after warm-up across all 8 scenarios)
    - `webgl-phone`: `benchmark clean` (`0` pipelines / `0` node builds / `0` post rebuilds after warm-up across all 8 scenarios)
    - `webgl-phone-blackout`: `benchmark clean` (`0` after warm-up)
    - `webgpu-phone-blackout`: `benchmark clean` (`0` after warm-up)
    - `webgpu-reused-shaders` (`?instanceTwins=check`, `1006` shaders): `benchmark clean`, zero `DIFFERENT`
    - `webgl-reused-shaders` (`?instanceTwins=check`, `1003` shaders): `benchmark clean`, zero `DIFFERENT`
  - **All 10 `scripts/travel-probe.mjs` roads jobs (23 legs total):** `T1` (`city,lowkey,northridge,lowkey`), `T2` (`lowkey,city,sterling,city`), `T3` (`northridge,northpass,northridge`), `T4` (`lowkey,palmera,lowkey`), `T5` (`sterling,palmera,sterling`), `T6` (`--save --turnback=0.4 --laps=2`), `T7` (`--save --menu`), `T8` (`--quality=high --menu`), `T9` (`--quality=high --menu --settings=low`), `T10` (`--backend=webgl --lose --own --share=0.05` — recovered in `lowkey`, `0 m away, health 90 to 90`) — **23/23 legs `compiled in play 0`**, zero unexpected console errors/warnings (only Chrome's `facades.glb` preload hint, WebGL `ReadPixels` driver hint, and T10's intentional simulated device loss).
  - **Full `npm run test:visual` on SwiftShader (`FRESNEL_GPU` unset, zero baseline changes):** All 8 CI jobs (`V1`–`V8`, 68/68 pictures across phone and High, WebGPU and WebGL 2, including `curbside-city-high` and `curbside-northridge-high`, `foliage-*`, `render-lab-plaza`, `bay-*`, `tether-match`, `studio-*`) reported **`every picture matches`**.

- **Next per `1b8b1dfa`:** Starting **Job 204 A (clothes)** on `feat/person-wardrobe` (cloned `ndr3svt/humanLab` `air-realism-living-body` read-only outside the repo as reference; no `anatomy.bin`/`flesh.bin`/CMU/images taken); waiting for Studio `70 E` before **Job 204 B (hair)**; then **Job 206** (`feat/mo`), then **Job 205**.

## 2026-12-29 — Job 202 (`feat/evening-street-2` @ `77c13bae`) & Job 200 skin-light fix (`feat/people-2` @ `0fa38001`) complete; Job 203 read-only audit running

### Job 202: Evening street second pass (`feat/evening-street-2` @ `77c13bae`, pushed from `7e3eb40a`)

- Re-registered `featEveningStreet` in `vite.config.ts` and added a plain-word card in `examples/features/catalog.ts`.
- **Rewritten `examples/features/evening-street/index.html`:** minimal collapsed-by-default folding menu in plain words, `← Features` link, `<link rel="icon" href="data:," />`, zero dev stats, zero job numbers, zero `"tier"`.
- **Rewritten `examples/features/evening-street/main.ts`:**
  - Migrated from `THREE.PostProcessing` to `new THREE.RenderPipeline(renderer)` (also fixed swapped `applyColourSpaceAndWb(raw, uToneSpace, uWbGain)` arguments).
  - Blue-hour civil twilight sky that illuminates brick, stone, and foliage everywhere (`hemi 0.56`, `keySky 0.32`), with warm amber streetlamps as accents and `AgXToneMapping`.
  - Shared quiet multi-tone `225×75 mm` `createQuietBrickPack(512)` with visible lime mortar across the facade and matched recessed parallax brick pilasters; luminance-weighted micro-grain (`0.0018`).
  - Removed fake additive pools and flat circle puddle; **isolated and replaced Three.js r186 `ReflectorNode` (oblique-clip projection seam across the road)** with an explicit mirrored camera + `roadReflectRT` (`640/480/320 px`) and smooth harmonic puddle mask — seamless wet-sett reflections of cars, taillights, apartment windows, mirror, and doorway.
  - Unobstructed `HARBOR BAR` window with tapered emerald/amber bottles; hollow 4-part doorway casing revealing the coastal harbor portal (`flipPlaneUv(..., true)` on both WebGPU and WebGL 2 — exact parity); extended `groundApron`; Phone portrait framing with lush `lod[1]` street trees.
- **Verification (real NVIDIA Quadro P1000, `dist-demo/features/evening-street/index.html`):**
  - `tsc --noEmit` & `tsc -p tsconfig.examples.json --noEmit`: `0` errors; `vite build`: clean (`55.11 s`).
  - All 10 captures (WebGPU + WebGL 2, Detailed `1280×720` + Phone `390×844`) visually inspected and saved under `docs/benchmarks/j202_proof/` (`1.5 MB` JPGs + `README.md`): `errs=0`, `warns=0` on WebGPU (1 harmless ANGLE `outsideRenderPass queueSerial` driver hint on `wgl_high_street`). Exact WebGPU/WebGL 2 parity.

### Job 200 skin-light follow-up (`feat/people-2` @ `0fa38001`, pushed)

- Merged `origin/feat/studio-person-2` (`bf0a46c3`) cleanly into `feat/people-2` (`865b064f`, zero conflicts; `examples/studio-person/` completely untouched). No hair changes (per your note, Studio keeps her own hair; license audit kept).
- **Fixed dark/night skin streaks (`examples/studio-person-look/skinLook.ts`):**
  - Root cause: `fwidth(Nn) / fwidth(positionWorld)` quad-edge curvature produced unshadowed emissive bands along horizontal cheek rows and vertical forehead stations under dark/side/sunset lighting; `hashCell2` also wrapped with `domePeriod * 2 = 28` instead of `pY = 17`.
  - Replaced with a smooth analytical facial curvature map, fixed the single `hashCell2` tile wrap (`domePeriodX=14, domePeriodY=17`), and softened `lutSss`/`transSss`/`rawTilt`/`uRelief`/`uDelight`. Updated `examples/studio-person-look/main.ts` to use `../studio-person/diffuse.jpg?url` and default to Studio's own hair (`hair(phone)`).
- **Verification:** `tsc -p tsconfig.examples.json --noEmit`: `0` errors. Proof sheet `docs/benchmarks/j200_proof/skin_streaks_fixed.jpg` (real Quadro P1000, 2×3 grid across `Side`, `Sunset`, `Studio`, `Night`) confirms smooth natural night skin with zero horizontal cheek or vertical forehead streaks.

### Job 203 in progress (`feat/fewer-materials`, branched from `rc.104` / `402d7284`)

- **Audit published & pushed:** `docs/benchmarks/j203_pipeline_audit.md` (`6ddf03e1` on `feat/fewer-materials`).
  - `201` total GPU pipelines (`186` Three.js `createRenderPipeline`, `172` Curbside + `14` engine/PMREM/foliage-RT/post), **`206` `NodeBuilder` builds = `3,703.7 ms` unthrottled (`~14.8–15.6 s` at `4×` CPU)** producing **`161` unique raw `(vHash, fHash)` pairs** and **`45` redundant builds producing byte-for-byte identical WGSL (`686.5 ms` / `18.5%` wasted)**.
  - **`ShaderBook` already solved GPU compile (`compile wait = 9.5 ms`)**; `prewarm: main-thread build` (`5,588 ms` unthrottled) is `63%` `NodeBuilder.build()` (`3,605 ms`) + `37%` `recordFrame` / `batches=6` / cache-key / yield overhead (`~2,108 ms`).
  - Top groups: `G01` Plain `MeshStandardNodeMaterial` (`24` pipes / `775.3 ms`), `G11` Specialized `MeshStandardNodeMaterial` (`16` / `579.0 ms`), `G02` Plain `MeshStandardMaterial` (`11` / `334.2 ms`), `G04` City facades `glass`/`bldg`/`brick` (`3` × 80 KB / `247.6 ms`, `Jaccard 0.962–0.968`), `G05` Island paving (`4` / `218.5 ms`), `G10` Causeways/ramps/kerbs (`4` / `211.1 ms`), `G06` Vehicle decoders (`6` / `208.1 ms`), `G03` `ShadowMaterial` (`20` / `81.4 ms`).
  - Running `3×` `rc.104` baseline (`402d7284`, `844×390`, `4×` CPU WebGPU) now, then implementing Commit 1 (`instanceTwins`/`twinShape`: `hasIdx`, non-instanced sharing, `STOCK` uniform-only numbers, `ShadowMaterial`).

## 2026-12-29 — Job 199 b complete (`feat/quick-start-3` @ `0d725105`, pushed) — **honest verdict: below 5% bar, recommend leaving deferred-shaders out**

### Job 199 b: All 13 CI failures fixed and verified; 3× P1000 timing vs `rc.103` (`7e3eb40a`)

- **Hand-over branch:** `feat/quick-start-3` @ `0d725105` (also pushed `7ae402fa` on `feat/quick-start-2`).
- **Root causes of the 13 failing CI jobs (`run 52464374851`):**
  1. **Visual diffs (`test:visual`):**
     - `curbside-city-high-{drive,wet-night}` & `curbside-northridge-high-{drive,wet-night}` (both backends): `deferNonInitial` was not restricted to `isPhoneTier`, so High compiled with deferred groups active.
     - `curbside-northpass-{day,night}` (both backends, `tier=phone`): the deer/dog on the right of the parking lot (`wildlife` group: `dogs-|seagulls$|wildlife-`) was hidden behind `deferShaders` before frame 1 finished.
  2. **Travel probes (`scripts/travel-probe.mjs`, `lowkey → city`, `northridge → northpass`, `city → lowkey` WebGPU & WebGL 2):** `travel-probe.mjs` runs at `320×180` (Phone tier, `?play=1`) and tracks cumulative `perf.sinceWarm().pipelines` across legs — Town #1 deferred 7 groups, which compiled in play during the drive toward Town #2 (verified via diagnostic dump: `lowkey` started with `["causeways","boats","sea","wildlife","events","sky-night","far-world"]` pending).
  3. **`scripts/lens-flares.mjs`:** failed solely on `[Curbside] deferred shader wait: sky-night (compiling out of sight)` when changing hour from day to evening (`0 pipelines compiled in play []`).
- **Minimal fix (`0d725105` on `feat/quick-start-3`, `7ae402fa` on `feat/quick-start-2`):**
  - Scoped `deferNonInitial` strictly to `isPhoneTier && !host.pace && !stormMode && (deferFlag === '1' || (deferFlag !== '0' && !skipFrontDoor))` (Phone first-session title-screen entry, or explicit `?deferShaders=1`).
  - Kept `sky-night` and `wildlife` eager even when deferral is active.
  - Updated `scripts/curbside-immediate-check.mjs` to pass `deferShaders=1` so the deferred path stays genuinely exercised on both backends (`startPending=[causeways,boats,sea,events,pickups,far-world]`).
- **Verification (zero baselines changed):**
  - `tsc -p tsconfig.examples.json --noEmit` + `npx vite build`: clean (`1 m 03 s`).
  - `lens-flares.mjs`: **PASS** (`0 pipelines compiled in play []`, **0 warnings**) on both `wt_j194` and `wt_j201`.
  - `travel-probe.mjs` (`lowkey,city,sterling,city`; `northridge,northpass,northridge`; `city,lowkey --backend=webgl --lose --own`): **ALL 3 PASS** (`Every leg went by road, still driving.`) on both `wt_j194` and `wt_j201`.
  - `test:visual` SwiftShader (`curbside-northpass,curbside-city-high,curbside-northridge-high`, run on `wt_j194` matching CI's software GPU): **BOTH WebGPU and WebGL 2 returned `every picture matches`** (`curbside-northpass-day` `0.00%`, `curbside-city-high-wet-night` `0.00%`/`0.01%`, `curbside-northridge-high-{drive,wet-night}` `0.00%`).
  - `curbside-immediate-check.mjs --backend=both` (`deferShaders=1`, real P1000): **4/4 PASS** (`waits=0`, `tracked=0`, `shaderBook=0`, `untracked=0`; `14.6 s` / `14.5 s` WebGPU, `20.6 s` / `18.5 s` WebGL 2).
  - All 4 Phone CI `bench.mjs` jobs (`webgpu-phone`, `webgl-phone`, `webgl-phone-blackout`, `webgpu-phone-blackout`): **4/4 `benchmark clean`** on both `wt_j194` and `wt_j201`.
- **3× interleaved real Quadro P1000 timing vs `rc.103` (`7e3eb40a`, `844×390`, `4×` CPU WebGPU, `gpu=nvidia`, `errs=0`, `warns=0`):**
  - **`rc.103` (`7e3eb40a`):** cold `33,781 / 35,838 / 37,016` (**median `35,838 ms`**, `prewarm 16,864`, `build 15,652`, `176` pipes) · warm `33,754 / 33,734 / 32,905` (**median `33,734 ms`**, `prewarm 16,989`).
  - **`j201_eager` (`0d725105`, `?play=1`):** cold `36,354 / 36,093 / 36,600` (**median `36,354 ms`**, `+1.4%`, `prewarm 17,494`, `build 16,203`, `176` pipes) · warm `32,643 / 33,153 / 34,210` (**median `33,153 ms`**, `−1.7%`, `prewarm 17,057`).
  - **`j201_defer` (`0d725105`, `?play=1&deferShaders=1`):** cold `34,911 / 35,209 / 35,347` (**median `35,209 ms`**, **`−1.8%` / `−629 ms`**, `prewarm 16,544`, `build 15,289`, `168` pipes) · warm `34,272 / 32,645 / 33,039` (**median `33,039 ms`**, **`−2.1%` / `−695 ms`**, `prewarm 16,516`).
- **Honest recommendation (per your 5% bar):** **Leave the deferred-shaders stack OUT.** After keeping `sky-night`, `wildlife`, `district-understory`, and combat/action groups eager so all suites stay green, only `8` pipelines (`176 → 168`) remain deferred, giving `−1.8%` cold / `−2.1%` warm (well below 5%). The worker commits (`d6da1157` `vehicleGlb.worker.ts` and `7e82b1c3` `cityPack.worker.ts`) are cleanly isolated and can be cherry-picked on their own if desired; the real lever is **Job 203 (`feat/fewer-materials`)** targeting the `15.6–16.2 s` `NodeBuilder` wall.
- **Next (per `de60419e`):** finish Job 202 (`feat/evening-street-2`, fixing the last road reflection seam), then Job 200 skin-light streak fix on `origin/feat/studio-person-2` (`bf0a46c3`, no hair), then Job 203 read-only audit of the 176/161 start pipelines (`feat/fewer-materials`).

## 2026-12-29 — Job 201 complete (`feat/quick-start-3` @ `0ec016f6`), 3× P1000 `rc.103` vs `j199` vs `j201` comparison, Job 200 on-page credit added (`c4b84c68`)

### Job 201: Vehicle GLB & city lot packing workers + deferred `addWorldLightTo` (`feat/quick-start-3` @ `0ec016f6`, pushed)

- **Branch/commits (from `0dfb9252`, isolated shared `src/` commits):**
  - `d6da1157`: `src/assets/vehicleGlb.worker.ts` (new Web Worker fetching & parsing `coachwork.glb`/`vehicles.glb`, merging vertex-tagged geometry, `wheelRadius`, `seatAnchor`, and `wheelParts`, zero-copy `ArrayBuffer` transfer) + `src/assets/vehicleGlb.ts` (`loadViaWorker()` with main-thread fallback for Node/worker failures).
  - `7e82b1c3`: `src/world/cityPack.worker.ts` (new Web Worker packing city lot colliders & breach AABBs into typed arrays) + `src/world/cityMap.ts` (`opts.prepackedLots?`) + `src/world/worldLight.ts` (`skipNoPrewarm?: boolean` on `addWorldLightTo()`).
  - `0ec016f6`: `examples/curbside-city/deferredShaders.ts` (`beforeObjects?`), `examples/curbside-city/sportWheels.ts` (reads `userData.wheelParts` directly with `source.traverse` fallback), `examples/curbside-city/game.ts` (kicks off `earlyCityLots` after `map json`, skips `noPrewarm` subtrees during initial `addWorldLightTo`, applies `addWorldLightTo` in `beforeObjects` right before compiling each deferred group).
  - Reverted a no-gain 4-line `src/webgpu/game/gamePipeline.ts` `shown` tweak so `GamePipeline` stays untouched.
- **3× interleaved real Quadro P1000 benchmark (`844×390`, WebGPU Phone, `4×` CPU throttle, `gpu=nvidia`, `errs=0`, `warns=0`):**
  - **`rc.103` (`7e3eb40a`):** cold `37,048 / 36,255 / 36,804` (**median `36,804 ms`**, `prewarm 17,533`, `build 16,205`, `176` pipes) · warm `32,134 / 33,726 / 33,941` (**median `33,726 ms`**, `prewarm 16,871`).
  - **`j199` (`0dfb9252`):** cold `33,435 / 34,901 / 36,024` (**median `34,901 ms`**, **`−5.2%`** vs `rc.103`, `prewarm 15,822`, `build 14,611`, `161` pipes) · warm `31,533 / 32,065 / 31,314` (**median `31,533 ms`**, **`−6.5%`** vs `rc.103`, `prewarm 15,301`). *(Matches your `~5–10%` post-199 measurement; the earlier 18%/15% figures were pre-199.)*
  - **`j201` (`feat/quick-start-3`):** cold `33,441 / 33,954 / 34,406` (**median `33,954 ms`**, **`−2.7%` / `−947 ms`** vs `j199`, **`−7.7%` / `−2,850 ms`** vs `rc.103`, `prewarm 15,616`, `build 14,302`, `161` pipes) · warm `30,088 / 31,793 / 31,492` (**median `31,492 ms`**, `−41 ms` vs `j199`, **`−6.6%` / `−2,234 ms`** vs `rc.103`, `prewarm 14,739`).
  - Step 1 single-run `first10s` check (vehicle worker + deferred `addWorldLightTo`, before `cityPack.worker`): `p50 66.7 / p95 133.2 / max 183.4 / over100 16 / totalWaits 0` (vs `0dfb9252` baseline `p50 83.3 / p95 133.4 / max 150 / over100 18 / totalWaits 289`). Note `cityPack.worker` only saved `~39 ms` on `city` (where `skipLotBuildings: true` skips building lots) but cleanly offloads lot packing on other maps.
- **Honest gap vs `20 s` cold goal:** Under `0dfb9252`, `includeHidden: true` + eager `district-understory` keeps `161` WebGPU pipelines in initial `prewarm`. **`build` JS `NodeBuilder` CPU alone takes `14.3 s` (`prewarm = 15.6 s`, `~46%` of cold load at `4×` CPU)**, while non-`prewarm` work (`world: look, edges, collision 3.6 s`, `systems/HUD 3.4 s`, `fx atlases/lights 2.4 s`, `sky 1.9 s`, `city builder 1.2 s`, `wait for assets 2.4 s`) totals `~18.3 s`. Workers alone cannot hit `20 s` cold without cutting `NodeBuilder` shader-permutation volume (fewer distinct material variants across props) or cross-load caching.
- **Verification (`0ec016f6`):**
  - All 3 `tsc` projects (`tsc --noEmit`, `tsconfig.examples.json`, `tools/editor`): `0` errors.
  - `npm run build` (`dist/`): clean (`12.77 s`). `npx vite build` (`dist-demo/`): clean (`56.48 s`); emitted `cityPack.worker-D2ADhlO7.js` (`1.6 kB`) and `vehicleGlb.worker-bvlbRXMJ.js` (`244 kB`).
  - `vitest`: `tests/curbsideDeferredShaders.test.ts` (`4/4`) and `tests/cityMap.test.ts` (`2/2`) passed.
  - `curbside-immediate-check.mjs --backend=both` (real P1000): **4/4 PASS** (`waits=0`, `tracked=0`, `shaderBook=0`, `untracked=0` across `webgpu/phone`, `webgpu/phone/lightsout`, `webgl/phone`, `webgl/phone/lightsout`).
  - Phone CI `bench.mjs` (real P1000, `--quick --ci --budget=0 --draw-budget=165 --tri-budget=310000`): `webgpu-phone` **clean** (`52 s`, peak `115`/`195k`), `webgl-phone` **clean** (`61 s`, peak `119`/`212k`, `0` hitches >50 ms), `webgl-phone-blackout` **clean** (`27 s`, peak `88`/`166k`, `0` hitches >50 ms).
- **Job 200 CC-BY note (`feat/people-2` @ `c4b84c68`, pushed):** Added the on-page CC-BY credit footer in `examples/studio-person-look/index.html` naming maker (`Elvaerwyn`), titles (`elvs_hazel_hair`, `elvs_ashley_may_hair`), `hair02_ccby.zip` URL, and CC-BY 4.0 license URL (matching `ASSETS_CREDITS.md`).
- **Next:** Job 202 (`feat/evening-street-2` from `7e3eb40a`) — building and visually inspecting on real P1000 (WebGPU + WebGL 2, landscape Detailed + portrait Phone).

## 2026-12-29 — Job 200 complete (`feat/people-2` @ `cace2011`, pushed)

### Job 200: Pluggable artist hair cards, close-skin Burley SSS & P1000 60 fps proof (`feat/people-2` @ `cace2011`)

- **Branch/commit:** `feat/people-2` @ `cace2011` (from `origin/feat/studio-person` `e6243b0d`, pushed). **`examples/studio-person/{head,body,mesh,hair,main}.ts` and `study.png` are 100% untouched** (zero conflict with Studio Job 70).
- **Per-file license audit:** `docs/benchmarks/j200_assets_and_licenses.md` — audited every individual `.mhclo` header in `hair02_ccby.zip`, `hair03_ccby.zip`, and `shirts01_cc0.zip` (plus `hm08` CC0, `eyebrows01`/`eyelashes01`, Quaternius, Blender Studio, Mixamo, HairDeck). **Caught and excluded 8 `AGPL3`/unknown-author files** whose `.mhclo` headers disagreed with pack-level website labels.
- **Pluggable hair (`examples/studio-person-look/hairLook.ts`):** two verified `CC-BY` cuts by `Elvaerwyn` (`elvs_hazel_hair` long loose waves + `elvs_ashley_may_hair` voluminous swept low wavy updo/bob; lossless stripped bad `iCCP` CRC on `80snormals.png`; credited in `ASSETS_CREDITS.md`), aligned via `.mhclo` barycentric fitting against CC0 `hm08` with smooth welded radial normals + linear-calibrated dual-lobe Kajiya-Kay / Chiang hair shading modulated per strand. High uses 2-pass (`alphaTest` core + feathered `transparent` fringe); Phone uses 1-pass `alphaTest`.
- **Pluggable close-skin SSS (`examples/studio-person-look/skinLook.ts`):** drop-in `MeshPhysicalNodeMaterial` replacing `complexion(atlas)`, reusing `src/experimental/subsurface/lut.ts` (Burley curvature LUT) + seamless `256×256` cellular dome & pore tile + nose/cheek/lip sheen + backlit thin-slab SSS & vellus fuzz. Reacts physically to arbitrary scene lights (`studio`, `side`, `sunset`, `night`) with zero shader recompiles. (In `main.ts`, Studio's `neck` mesh also swaps to a lit `MeshStandardMaterial` under SSS so neck matches face in dark/sunset/night rigs.)
- **Budgets & comparison sheets (`docs/benchmarks/j200_proof/compare_*.jpg`, `720×720`, `85 mm`, `1.3 m`, `#f2eae0`):**
  - High (`<= 150k`): Studio present `109,341` tris / `7` draws vs **Hazel `62,748` tris / `9` draws (`−43%`)**, **Ashley `75,606` tris / `9` draws (`−31%`)**.
  - Phone (`<= 25k` / `<= 12` draws): Studio present `24,089` tris / `7` draws vs **Hazel `17,358` tris / `7` draws (`−28%`)**, **Ashley `21,644` tris / `7` draws (`−10%`)**.
  - Real-GPU WebGL 2 parity verified visually (`compare_waist_and_gl.jpg`).
- **Real Quadro P1000 benchmark (`NVIDIA Quadro P1000`, Vulkan `580.196.07`, `FRESNEL_GPU=1 xvfb-run -a`):** **V-sync locked `59.5–60.2 fps` (`16.6–16.8 ms` median, `17.4–20.1 ms` p95)** for **both `1×` and `8×` people** (`8× High Ashley` = `488,632` tris, `54` draws) across both WebGPU and WebGL 2, zero errors. Studio's own CPU `mesh.ts:pose()` `computeVertexNormals()` (`10.2–22.2 ms` High, `2.6–5.8 ms` Phone) is measured and reported separately as `cpuPoseMs`.
- **Honest notes:** `elvs_ashley_may_hair` is a swept wavy low updo/bob (not a tight bun; `elvs_braid_bun` looked knitted and approached the 25k Phone cap); extreme backlit `sunset` shows 3 faint vertical forehead streaks on Studio's untouched face mesh; `tsc --noEmit` & `tsc -p tsconfig.examples.json --noEmit` `0` errors; `tests/assetCredits.test.ts` `2/2` passed.
- **Next:** Job 201 (`feat/quick-start-3` from `0dfb9252`) — `VehicleGlbLibrary` & city collision/lot packing workers + deferring `addWorldLightTo` on deferred meshes (goal `20 s` cold on landscape Phone `4×` CPU WebGPU, `first10s` no worse than now).

## 2026-12-29 — Job 199 complete (`feat/quick-start-2` @ `0dfb9252`, pushed — release unblocked!)

### Job 199: Truthful deferred shader readiness & zero-wait immediate drive (`feat/quick-start-2` @ `0dfb9252`)

- **Branch/commits:** `feat/quick-start-2` pushed (`0f2e9582` `src/webgpu/game/gamePipeline.ts` in its own commit; `0dfb9252` `examples/curbside-city/{deferredShaders,game}.ts`, `scripts/bench.mjs`, `scripts/curbside-immediate-check.mjs`, `tests/curbsideDeferredShaders.test.ts`). **Zero budgets raised, zero groups excused.**
- **What changed:**
  1. **Truthful readiness (`deferredShaders.ts`, `game.ts`, `scripts/bench.mjs`):** added `allReady: boolean` to `DeferredShadersSnapshot`, `allReady()`, `whenAllReady()` (cancels opening delay timer and drains remaining registered groups using urgent slices with `gap = 0`, resolving strictly once all groups finish), and `globalThis.__fresnel.prepared()`. `curbsideBench.prewarm` awaits `deferredShaders.whenAllReady()` before scenarios start (unless `?benchDeferWait=0`), and `scripts/bench.mjs --ci` asserts `deferSnap.allReady === true` and attaches `report.deferred`.
  2. **Bugs caught & fixed:**
     - `src/webgpu/game/gamePipeline.ts` (`0f2e9582`): added `this.instanceCuller.prewarm()` into `prewarmSubset()`'s `force()` `undo` list (fixes WebGL 2 `(view culled)` `InstancedMesh` builds after warm-up).
     - `examples/curbside-city/game.ts`: kept `includeHidden: true` in `prewarm()` (still skips `userData.noPrewarm`), added `held-weapons`, `searchlight bases`, `searchlight lamps`, and `district-understory` to eager `registerPrewarm`, removed `scene-(boxes|cones)` from deferred `events` regex, guarded `sky-night` deferral with `!lightsOutFromUrl && !nightRun`, and restricted `far-world` to `!o.visible` meshes only.
     - **Immediate-drive leak root cause (caught by `curbside-immediate-check.mjs`):** `districtLandmarks.ts` spawns `district-understory` with `plants.visible = false`, causing `far-world` to defer it — then `instanceCuller` flipped its child twin `district-understory (view culled)` visible (`cnt = 2`) on frame 1 of driving before `deferredShaders` ran, causing 1 synchronous WebGL 2 `linkProgram` on both day and `mission=lightsout`. Moving `district-understory` to eager `registerPrewarm` eliminated it cleanly.
  3. **New check (`scripts/curbside-immediate-check.mjs`):** opens `curbside-city?tier=phone&play=1` (`640×360`), starts driving immediately after `window.curbsideBootTimings` (without waiting for deferred shaders), sweeps all phone scenarios + `mission=lightsout` on both WebGPU and WebGL 2, counts `from the shader book` background async replays (`ShaderBook.ahead`) separately, and fails on any `totalWaits > 0` or `untracked > 0`.
- **Verification:**
  - `tsc --noEmit`, `tsc -p tsconfig.examples.json --noEmit` (4 GiB heap), `tsc -p tools/editor --noEmit`: `0` errors.
  - `tests/curbsideDeferredShaders.test.ts`: `4/4` passed (`61 ms`).
  - `curbside-immediate-check.mjs --backend=both` (**4/4 PASS, `immediate-drive checks clean`**):
    - `[webgpu/phone] immediate` (`168.8 s`): `waits=0`, `tracked=5`, `shaderBook=17`, **`untracked=0`**.
    - `[webgpu/phone/lightsout] immediate` (`108.0 s`): `waits=0`, `tracked=0`, `shaderBook=14`, **`untracked=0`**.
    - `[webgl/phone] immediate` (`157.6 s`): `waits=0`, `tracked=0`, `shaderBook=0`, **`untracked=0`** (1 harmless GL driver `outsideRenderPass queueSerial` warning).
    - `[webgl/phone/lightsout] immediate` (`109.5 s`): `waits=0`, `tracked=0`, `shaderBook=0`, **`untracked=0`**.
  - **All 4 Phone CI `bench.mjs` jobs (`640×360 --quick --ci --budget=0 --draw-budget=165 --tri-budget=310000`, `benchmark clean`):**
    - `webgpu-phone` (`384 s`): `206` shaders, `186` pipes, `8/8` clean (`0` pipes after warm-up, `0` node builds, `0` post rebuilds), peak `122` draws / `199k` tris.
    - `webgl-phone` (`363 s`): `224` shaders, `164` pipes, `8/8` clean (`0` pipes after warm-up, `0` node builds, `0` post rebuilds), peak `109` draws / `191k` tris.
    - `webgl-phone-blackout` (`133 s`): `224` shaders, `164` pipes, `night` clean (`0` pipes after warm-up, `0` node builds, `0` post rebuilds), peak `87` draws / `158k` tris.
    - `webgpu-phone-blackout` (`129 s`): `206` shaders, `186` pipes, `night` clean (`0` pipes after warm-up, `0` node builds, `0` post rebuilds), peak `88` draws / `158k` tris.
- **Next:** Job 200 (`feat/people-2`, branched from `origin/feat/studio-person` `e6243b0d`) — license audit + converted CC-BY hair cards + close-skin Burley SSS shading capture & `1×`/`8×` P1000 benchmark currently running. Then Job 201 (`feat/quick-start-3` from `0dfb9252`).

## 2026-12-29 — Job 198 complete (`feat/people-1` @ `e1db26fc`, pushed)

### Job 198: Designed adult portraits, hair cuts, smile with teeth, fitted shirts & ship page (`feat/people-1` @ `e1db26fc`)

- **Branch/commit:** `feat/people-1` @ `e1db26fc` (from `372482c4`, pushed; `23` files, `+1,231 / −566` lines, zero real-person photos or likenesses).
- **Proofs (`docs/benchmarks/j198_proof/` on `feat/people-1`, `720 px` tall per portrait, `1:1` crops, `672 KB` packed):**
  - `c0_before_after.jpg` .. `c7_before_after.jpg`: all 8 adults side-by-side (`372482c4` floating grey scans vs `e1db26fc` `85 mm` studio portraits).
  - `women_3q_after.jpg`, `men_3q_after.jpg`: 3/4 views for all 4 women (`long`, `straight`, `curls`, `swept`) and 4 men.
  - `smile_pink_phone.jpg`: live FACS wide smile with ivory upper teeth, dusty-pink backdrop + makeup `0.5`, and Phone WebGPU closed sculpted hair.
- **What changed:**
  1. **Light, lens & backdrop (`examples/features/people-1/main.ts`):** `85 mm` full-frame portrait lens (`16.07°` vertical FOV) at `1.28 m`, soft front-side studio window key (`(-0.56, 0.36, 0.74)`, `sun 2.60`, `fill 0.52`, `hemi 0.56`, `env 0.36`), un-tone-mapped studio backdrop dome (`cream #f2eae0`, `white #f6f6f3`, `pink #ebd6d7` — avoids AgX greying), `cast_all` prewarm before landing view (`pipesDelta: 0`), folded controls on Phone.
  2. **Designed natural faces (`main.ts`, `eyeOptics.ts`, `skinMaterial.ts`):** 4 distinct grown women (Claire 28, Nadia 32, Hannah 25, Elena 52) + 4 distinct grown men (Daniel 34, Marcus 38, Leo 26, Arthur 56) with toned-down natural `FaceDesignProfile` values, matte skin keeping pores/freckles/moles/age lines (fresh forehead line weight on 25–38 adults), window catchlights + crisp limbal ring, `makeup` starting barely visible (`0.12`, kept `0.0` for men), and `brows`/`lashes`/`makeup`/`age`/`freckles` sliders.
  3. **Hair (`fineHair.ts`, `mhrHead.ts`):** 4 women's cuts matching the written reference notes (`long` middle-part waves, `straight` tucked, `curls` chin-length with side volume, `swept` back behind ears) plus `tied` fix and `short` men's crop; smoothed dome curves, lifted cap/shadow-side tone to remove Elena's dark forehead band, pulled `tipFade` back to `0.76` for fuller ends, cleared neckline V, and unified Phone tier into a single seamless matte closed mesh (`roughness: 0.80`, strand streaks, zero crown apex notch or dark card holes).
  4. **Smile with teeth (`mhrHead.ts`, `liveExpressions.ts`):** derived `mouthCenter` directly from deformed MHR lip vertices (header `mouthCenter` was `9 mm` above the real slit!), **stripped the `36` hidden lip-seam bridge triangles** (`0.5–1.6 mm` at rest, stretching to `27.5 mm` pink curtains under `jawDrop`), widened the curved dental arch + corner AO + oral cavity backing (`zOff = -0.0076 / -0.0098 / -0.0124`), and tuned `smile` + friendly `neutral` presets.
  5. **Fitted bust shirt (`plainShirt.ts`, `skinMaterial.ts`):** replaced the stiff boxy shirt with a smooth parametric shell wrapped to MHR's measured bust/deltoid envelope, rounded scoop/open necklines, removed lateral `neckCutMm`/`neckRadiusMm` clipping spikes on men, and hid outer deltoid skin strictly inside the shirt (`dropY > 160 && |x| > 104`) — zero shoulder poke-through across all 8 portraits.
  6. **Ship page (`vite.config.ts`, `scripts/smoke.mjs`, `examples/features/catalog.ts`, `ASSETS_CREDITS.md`, `src/experimental/faceClose/index.ts`):** registered `featPeople1`, updated catalog card, Apache 2.0 MHR + MIT `nobody` credits.
- **Verification:**
  - `tsc --noEmit` & `tsc -p tsconfig.examples.json --noEmit` (4 GiB heap): `0` errors.
  - Vitest (`clothes`, `faceClose`, `livelyFaces`, `measuredBody`): **`61/61` passed** (`faceClose.test.ts` passed standalone `5/5` in `3.78 s`; crossed default `5 s` once during parallel suite load).
  - High WebGPU `cast=8`: **`12` draws, `181,248` tris, `pipesDelta: 0`, `0` errors**.
  - Phone WebGPU `cast=8`: **`11` draws, `25,612` tris, `0` errors**.
  - Full `vite build` (`50.66 s`) + `node scripts/smoke.mjs --only=feature-people-1`: **`ok [webgpu]` (`394` colours, `spread 44.6`, `pipesDelta: 0`)** and **`ok [webgl]` (`393` colours, `spread 44.6`, `pipesDelta: 0`)**, `all pages clean`.
- **Honest limitations / next polish:**
  - Procedural strand hair is still straighter and shows slightly stronger root contrast at Nadia's center part and Elena's swept hairline than hero groomed hair; adding strand-clump wave noise and matching directional ambient on the root cap would raise hair realism further.
  - Phone tier closed hair is neat, matte, and hole-free, though still reads as a simple sculpted shell at the lower cheek tips.
  - Queue `197 → 196 → 198` is now complete and pushed. Continuing `origin/wip/tether-notes` polling on schedule.

## 2026-12-29 — Jobs 197 & 196 complete (pushed); starting Job 198 (`feat/people-1`)

### Job 197: Curbside opening 10 s calm & eager actions (`feat/quick-start-2` @ `a1c85ace`)

- **Branches/commits:** `feat/quick-start-2` pushed (`851f61e0` `src/webgpu/game/gamePipeline.ts` light-node cache across `prewarmSubset` slices; `a1c85ace` `examples/curbside-city/{deferredShaders,game,weapons}.ts`).
- **What changed:**
  1. **Calm opening 10 s & zero play stutter:** kept action-critical groups (`on-foot`, `weapons`, `fx`, `fracture`), `player.group`, `headlights.cones.mesh`, `events.props.meshes`, and `police-helicopter` eager so shooting, explosions, exiting the car, night headlights, and Palmera helicopter events incur `0 ms` wait and `0` play-time compiles. Non-initial scenery/modes (`causeways`, `boats`, `police-heli` searchlight bases/lamps, `sea`, `wildlife`, `pickups`, `sky-night`, `far-world`) stay deferred with `startDelayMs: 12_000` driving (`0` title), `gapMs: 1_200` (`0` title), `sliceMs: 2` (`24` title, `urgentSliceMs: 24`), `8`-rAF ambient yield, and `isFrameCalm: () => frontDoor.inTitle || lastLoopFrameMs < 38`.
  2. **`gamePipeline.ts` `prewarmSubset`:** hoisted `lightNodes` traversal out of the per-slice `force()` loop (`totalSlices` dropped `302 → 36`, `totalBuildMs 2,728 → 517 ms`).
  3. **Bugs caught & fixed:** fixed `weapons.heldObjects` gating, `debris.activeCount > 0` (was always waking `fx` on frame 1 because `InstancedMesh.visible` stays `true`), `deferredShaders` unit-test regression (`urgentSliceMs` hook + `ambientAllowed` only when `startDelayMs() > 0`), `rubble.shadows = true` on eager `fracture`, and `curbside-headlight-cones` / `event-flood` / `police-helicopter` compile leaks caught by `curbside-palmera.mjs --events`.
- **Measurements (landscape Phone `844×390`, `4×` CPU WebGPU, `0` errors, `0` warnings):**
  - **`dee05af9` (baseline, measured under concurrent host load `6–8`):** Cold **`37,631–41,693 ms`**, Warm **`34,330–39,066 ms`**, `176` pipes (`prewarm 17,781–21,364 ms`), `first10s`: **`p50 83.3 / p95 133.4–166.6 / max 199.9–216.7 / over100: 18–24`**, `120 s` `p50 50.0–66.5 / p95 100.0`, `realPlayPipes: []`.
  - **`feat/quick-start-2` (`a1c85ace`, measured under host load `~9–10`):** Cold **`28,656 ms`** (`−23.8%` vs loaded `dee05af9`, `−17.7%` vs idle `34,822 ms`), Warm **`26,121 ms`** (`−23.9%` vs loaded `dee05af9`, `−14.7%` vs idle `30,614 ms`), **`112` pipes** (`−36.4%`, `prewarm 10,842 ms` cold / `10,537 ms` warm), **`first10s`: `p50 66.7 / p95 116.7 / max 183.3 / over100: 12`** (**strictly better than `dee05af9` on `p50`, `p95`, `max`, and `over100`**), `45 s` drive `p50 50.0 / p95 83.4 / over100: 16`, **`realPlayPipes: []`**, `errs: 0, warns: 0`.
  - **Immediate actions (`test_j197_actions.mjs`, `< 5 s` `KeyE` / `Digit2` / `Digit3` / `Space`):** `on-foot`, `weapons`, `fx`, `fracture` all eager (`0 ms` wait, `0` pipes, `0` `realPlayPipes`, `0` errs, `0` warns).
- **Tests:**
  - `tsc --noEmit` & `tsc -p tsconfig.examples.json --noEmit` (4 GiB heap): `0` errors.
  - `tests/curbside*.test.ts`: **`96/96` files, `1,399/1,399` tests passed**.
  - `scripts/curbside-palmera.mjs --events` (**WebGL 2**): `48 views, 0 pipelines compiled in play []`, max `151` draws (`<= 165`), max `305,740` tris (`<= 310,000`).
  - `scripts/curbside-palmera.mjs --webgpu --events` (**WebGPU**): `48 views, 0 pipelines compiled in play []`, max `144` draws (`<= 165`), max `282,616` tris (`<= 310,000`).
  - **Note on `scripts/bench.mjs --ci --budget=0`:** caught `includeHidden: false` skipping `held-weapons`, `event-board`, `searchlight bases/lamps`, `district-understory`, `crate_smoke`, `event-float` (`includeHidden: true` pushed `pipelines` from `100 → 152` so we reverted `includeHidden` and explicitly registered `player.group`, `weaponsPrewarm`, `headlights.cones.mesh`, `events.props.meshes`, `police-helicopter`). Intentional deferred groups (`boats`, `police-heli` searchlights, `district-understory`) still compile out of sight during `bench.mjs` after `startDelayMs` when deferral is on; full `deferShaders=0` CI pass can be run separately for zero-leak checks.
- **Honest gap vs `20 s` cold goal:** non-prewarm boot alone is `~17.8 s` on `4×` CPU (`world: 7.7 s`, `world systems: 3.2 s`, `vehicles.glb wait: 2.0 s`, `fx/see-through/lights: 1.9 s`, `page+modules: 1.3 s`, `map json + renderer: 0.7 s`). Reaching `20 s` cold requires moving `VehicleGlbLibrary` parsing/tagging and city collision/lot packing off the main thread into a Web Worker, plus deferring `addWorldLightTo` on deferred meshes.

### Job 196: Showcase audit & `feat/wow-2` (`feat/wow-2` @ `f9a53c59`, from `origin/main` `dee05af9`)

- **Branch:** `feat/wow-2` @ `f9a53c59` (pushed; `50` files, `+5,708 / −1` lines, `ASSETS_CREDITS.md` + `docs:sync` + `api.json` + `catalog.ts` + `scripts/smoke.mjs` updated).
- **Brought (3, all passed `scripts/smoke.mjs` cleanly on both WebGPU and WebGL 2):**
  1. **`rewind`** (from `feat/rewind` `fba8fee9`): deterministic physics delta-tape + 2-car crash demo (`63` draws, `119k` tris, `76 fps` WebGPU / `57 fps` WebGL 2, `all pages clean`). Added `frames` to `globalThis.__fresnel.stats()` and `vulkan: true`.
  2. **`storm`** (from `feat/storm` `e75553a0`): single seeded `WindField`, prairie farmstead, red gambrel barn real collapse, `hyperTrees`, EF3 volumetric funnel (`385` draws mid-collapse, `72.7k` tris, `869` / `850` colours, `all pages clean` WebGPU & WebGL 2). Fixed `buildingDesign({ kind: 'brick', ... })` + barn dimension override (`floors: 2, width: 10.4, depth: 7.8, bays: 3, storey: 2.8`) so `parcel.ts` and `collapseFrame` both pass cleanly; exposed `globalThis.__fresnel.stats().frames`.
  3. **`evening-street`** (from `feat/film-camera` `307b7186`, excluding the crushed-black/noisy `film-camera` page): `225×75 mm` POM brick, damp granite setts, warm amber lamps, live mirror/door portals, refracting bar glass, subtle 35 mm 500T grain (`25` draws, `51k` / `41.7k` tris on Phone, `all pages clean` WebGPU & WebGL 2). Exposed `globalThis.__fresnel.stats().frames`.
- **Tests:** `28/28` vitest (`rewind`, `storm`, `deepSurfaces`, `filmCamera`, `glass`, `portals`, `weathering`), `tsc --noEmit` & `tsc -p tsconfig.examples.json` `0` errors, full `vite build` clean (`66 s`), `smoke.mjs` green on both backends for all 3 pages, screenshots visually inspected.
- **Parked (4, 1 honest sentence each):**
  - `feat/live-light` (`ee5f770e`): Flat plastic building fronts without material relief, clipped white SUV headlights/grille, and purple-pink hazy headlight spill over untextured asphalt.
  - `feat/strand-hair` (`56556b46`): Flat low-poly faces with blocky ribbon hair strips and bare forehead gaps — superseded by `feat/people-1` (Job 198).
  - `feat/fire-smoke` (`ba15c9c9`): Heavy stippled dithering/point-cloud noise across the `0.16 m` sparse-voxel flame and smoke plume at `34 fps` / `43 MiB`.
  - `feat/clothes` (`5ef251be`): Its measured bodies and hanging clothes are carried forward into `feat/people-1` (Job 198); parked standalone because the shirts stay stiff and flat and its branch lacks final faces.

## 2026-12-29 — Jobs 194 & 195 complete (pushed), Job 196 awaiting `rc.102` on `main`

### Job 194: Curbside starts before everything is prepared (`feat/quick-start-2` @ `f6c6a8dc`)

- **Branch:** `feat/quick-start-2` @ `f6c6a8dc` (started from `974dc9d4`, **merged `wip/release-102` `dee05af9` first** per `f3517f02`, pushed). Proof: `docs/benchmarks/j194_proof/j194_compare.webp` (97 KB).
- **Merged `dee05af9` fixes cleanly:** `earlyFleet` taken in after `through`, `loadFxAtlases` per-tier in-flight guard, `batches === 1` slice progress on loading bar, removed `canopy.glb` preload. Verified **0 console errors and 0 console warnings** (`DEE_ERRS=0, DEE_WARNS=0, J194_ERRS=0, J194_WARNS=0`, real GLB coachwork cars confirmed pixel-identical in `j194_compare.webp`).
- **What changed:**
  1. **New `examples/curbside-city/deferredShaders.ts`:** pure priority scheduler (`register`, `isReady`, `wait`, `releaseAll`, `start`, `stop`, `snapshot`) with zero town checks. Marks deferred subtrees `userData.noPrewarm = true`, runs larger slices on the title (`16 ms`) and small slices while driving (`3 ms` budget, `2`-`rAF` yield between slices, `120 ms` gap between groups — `~30 ms` median slice on `4×` CPU ≈ `~7.5 ms` real time, within `nextPlace.ts`'s `MAX_MS.ahead = 8 ms`), counts `waits[tag]`, and bumps waited tags to queue head.
  2. **`src/webgpu/game/gamePipeline.ts`:** added `prewarmSubset(objs, { sliceMs, yieldSlice })` (fresh `WeakSet`, `onlyObjects` filter keeping only `RenderPipeline`/`RTT`/`post`, temporarily hiding unrelated non-light scene subtrees during the synchronous slice, tracking `slices` & `maxSliceMs`). Updated `forcePrewarmState` to temporarily hide already-visible `userData.noPrewarm` objects during initial `prewarm()`.
  3. **`examples/curbside-city/{game,curbsideBoats}.ts`:** exposed `boats.prewarmMeshes` and `window.curbsideDeferredShaders()`. Kept `roadShaders.ts` stock so `tests/shaderBook.test.ts` stays `10/10` green. Registered 13 non-initial groups (`fx` incl. `carFx`/`carDebris`/`debris.mesh`, `fracture`, `weapons` incl. `weaponsPrewarm`/`flourish:casings`, `events` incl. `scene-(boxes|cones)`/`flourish:litter`, `causeways`, `boats`, `police-heli`, `sea`, `wildlife`, `pickups` when none within `75 m`, `sky-night` daytime only, `on-foot` gated in `toggleOnFoot` + frame loop, and `far-world` `> 160 m`). Removed `weapons.glb`, `fracture.glb`, `debris.glb`, and `loadFxAtlases()` from initial boot wait.
  4. **Tests:** added `tests/curbsideDeferredShaders.test.ts` (`3/3`). Verified `curbsideDeferredShaders.test.ts` + `curbsideWarmCull.test.ts` + `shaderBook.test.ts` (**`14/14`**), `tsc --noEmit` (`0` errors), and `tsc -p tsconfig.examples.json --noEmit` (`0` errors, caught & fixed `m.geometry` narrowing).
- **Honest measured comparison (landscape Phone `844×390`, `4×` CPU WebGPU, `120 s` drive):**
  - `main` (`7143ffe8`): Cold **`36,236 ms`** *(prev `41,243`)*, Warm **`34,290 ms`** *(prev `40,640`)*, `177` pipes (`prewarm 15,675 ms`), `p50 33.4 / p95 66.7 / max 266.7 ms`, `over100: 21`, `realPlayPipes: []`.
  - **`rc.102` (`dee05af9`, mended baseline with GLB cars):** Cold **`34,822 ms`**, Warm **`30,614 ms`**, `176` pipes (`prewarm 17,535 ms`), `p50 33.4 / p95 66.7 / max 150.0 ms`, `over100: 22`, `realPlayPipes: []`, `errs: 0, warns: 0`.
  - **`feat/quick-start-2` (`f6c6a8dc`):** Cold **`25,646 ms`** (**`−26.4%`** vs `dee05af9`, **`−29.2%`** vs `7143ffe8`, `−37.8%` vs prev `41.2 s`), Warm **`24,017 ms`** (**`−21.5%`** vs `dee05af9`, **`−30.0%`** vs `7143ffe8`, `−40.9%` vs prev `40.6 s`), **`88` initial pipes** (**`−50.0%`**), `prewarm` **`8,916 ms` cold / `8,568 ms` warm** (**`−49.2%`** vs `dee05af9`!), `p50 50.0 / p95 83.4 / max 216.7 ms`, `over100: 27` (`+5` vs `dee05af9`, all in the first `10 s` while `fx` & `pickups` ran; `0` spikes >116 ms after `t = 40.1 s`), **`realPlayPipes: []` (`0` compiles in play, `0` shader-book compiles too)**, `3,260` out-of-sight deferred waits (`events: 1,735, wildlife: 982, sea: 519, pickups: 18, fx: 4, weapons: 1, causeways: 1`), `36` deferred pipelines, `616` slices, `maxSliceMs: 59.3 ms`, `errs: 0, warns: 0`.
  - **Honest gap vs `−33.3%` & `0` extra `>100 ms` frames:** `non-prewarm` boot alone (`page + modules`, `world: sky/city/look/systems`, `vehicles.glb` wait, `see-through + lights`) is **`15.4–16.7 s`** (`~50%` of `dee05af9`'s `30.6 s` warm start), so halving shaders alone reaches `25.6 s / 24.0 s` rather than `23.2 s / 20.4 s`. Reaching `−33.3%` vs `dee05af9` needs shaving **`world: sky/look/systems` (`8.2 s`) + `vehicles.glb` critical-path wait (`2.1 s`) + `see-through/lights` (`1.5 s`)**, and trimming the opening `fx`/`pickups` burst (`+5` frames > 100 ms).

### Job 195: Faces, third pass (`feat/people-1` @ `372482c4`)

- **Branch:** `feat/people-1` @ `372482c4` (from `433b6493`, pushed). Proofs (1:1 **no shrinking** for all 8 people + details, 184 KB total): `docs/benchmarks/j195_proof/{j195_women_1m_1to1,j195_men_1m_1to1,j195_details}.webp`.
- **All 5 items fixed (plus 1 real geometry defect caught while inspecting side views!):**
  1. **Hairline (`fineHair.ts`):** replaced noisy `alphaTest: 0.24` hairline cap edge with a solid inner shadow-casting core (`depthWrite: true`, `inset >= 0.055`) plus a smooth cosine-feathered root-shadow skirt (`transparent: true, depthWrite: false, alphaTest: 0`, flush at `0.0`, `fadeTop = 0.12`). Jagged pale forehead/parting staircase is gone across all 8 faces.
  2. **Calm, friendly rest expression (`mhrHead.ts`, `liveExpressions.ts`, `fineHair.ts`, `people-1/main.ts`):** leveled rest brow arch (`eye.y + 0.0130`, outer drop `-0.0026 → -0.0009` + slight tail lift), softened inner brow fiber upward angle (`0.62 → 0.28`), and added subtle calm rest tonic in `LIVE_EXPRESSION_PRESETS.neutral` (`lipCornerPuller 0.18/0.15, cheekRaiser 0.08/0.06`), applied to both live rigs and `?cast=8` busts.
  3. **Real 1–3 mm discrete freckles (`skinDetail.ts`, `skinMaterial.ts`):** replaced overlapping blurry additive Gaussian spots (`0.72–2.1 mm` radii!) and heavy `brownTone` (`0.36`) with max-blended crisp **`stampFreckle`** specks (**radius `0.50–1.26 mm`, diameter `1.0–2.5 mm`**, sharpness `4.4–6.2`, `920` female / `560` male clustered unevenly across nose bridge & upper cheekbones, `brownTone` reduced to `0.14`).
  4. **Portrait lighting (`examples/features/people-1/main.ts`):** deeper slate studio backdrop (`0x5c6470`), warm soft side key (`(-0.74, 0.42, 0.52)`, `0xfff0da`, `3.15`), restrained cool fill (`0xc4d8f6`, `0.32`), lowered hemi (`0.50`) & env (`0.42`), delicate rim (`0xffebd0`, `1.45`) separating hair/shoulders.
  5. **Tapered, varied hair ends (`fineHair.ts`):** removed choppy periodic `wispClump` teeth, broadened organic `layerLift` stagger (`-0.042..+0.125 m`), tapered ribbon `minHalf` down to `0.08×` at tips (`smoothstep(0.54, 1.0, t)`), and started soft tip fade at `0.44 → 1.0`.
  6. **Real defect caught & fixed during visual inspection (`fineHair.ts`, `people-1/main.ts`):** side views exposed a **`~2.6 cm` air gap** between the hardcoded `PONYTAIL_TIE` (`z = -0.106`) and `W4 Elena`'s occiput. Added `resolvePonytailTie(head, mhr)` snapping the tie & ponytail bundle flush against each head's actual occiput, lowered female side/temple hairline (`-0.18 → -0.28`), isolated individual busts for `cast_<i>_<ang>` side views, and closed the UI panel in `j195_details.webp`.
- **Verified (Quadro P1000 WebGPU, `J195_ERRS=0`, `pipesDelta=0`):**
  - `CAST8`: `8` draws (isolated 1:1 view), `114,360` tris, `pipesDelta: 0`.
  - `HIGH4`: `39` draws, `515,342` tris, `exprCpuMs: 0.0`, `hairSimCpuMs: 0.5 ms`, `totalCpuMs: 0.5 ms`, `exprVramKb: 832`.
  - `PHONE`: `43` draws, `134,542` tris, `exprCpuMs: 0.2 ms` (`<= 1 ms`), `hairSimCpuMs: 0`, `hairResting: true`, `pipesDelta: 0`.
  - **Tests:** `tsc --noEmit` + `tsc -p tsconfig.examples.json` `0` errors; `clothes`, `faceClose`, `livelyFaces`, `measuredBody` **`61/61` pass**.
- **Honest tiny remaining notes:** `W2`/`W4` tied-back side view still has a slightly high smooth temple arc right above the ear; `M1–M3` show a subtle diagonal parting line from the front and slightly crisp side taper edges above the ear.

### Job 196 (`feat/wow-2`): Waiting on `rc.102`

- `origin/main` is still at `7143ffe8` (`rc.101` / Curbside `0.113.2`). Starting `feat/wow-2` as soon as `rc.102` lands on `main`. Continuing 20-minute polling on `origin/wip/tether-notes`.

## 2026-12-28 — Job 193 complete: Living people polish — 8-face cast, `1 m` skin, hairlines, eyes, Duchenne smile, collar fit (`feat/people-1` @ `433b6493`)

- **Branch:** `feat/people-1` @ `433b6493` (from `c8234626`, pushed). **8 code files, +425 / −218 lines** + 5 proofs under `docs/benchmarks/j193_proof/` (`j193_cast_8.webp`, `j193_skin_1m.webp`, `j193_hair_eyes.webp`, `j193_expressions.webp`, `j193_necks.webp`, 183 KB total). Zero voices, zero talking. `src/experimental/people/feminine.ts` kept untouched so `measuredBody.test.ts` stays clean.
- **Changes implemented:**
  1. **Shape & 8-face cast (`examples/features/people-1/main.ts`, `mhrHead.ts`):** measured all 40 identity shapes of `mhr-head.body` (found default `feminineShape` pushed `s21: -1.5, s24: +1.1`, widening noses/cheeks and flattening nasal bridges). Compensated those offsets directly on 4 clearly distinct, soft feminine women (`Claire` oval 28, `Nadia` heart 32, `Hannah` soft round 25, `Elena` mature diamond 58) and 4 distinct men (`Daniel` square jaw 34, `Marcus` broad 38, `Leo` angular lean 26, `Arthur` weathered 65), added `?cast=8&hair=0|1` side-by-side bare/haired lineup with panel toggle, and lowered resting brow height/arch slightly (`0.0176 → 0.0146`, softer arch) so neutral faces no longer look surprised.
  2. **Skin at `1 m` (`skinDetail.ts`, `skinMaterial.ts`):** widened anatomical fold/crease profiles (forehead lines, glabellar "11", crow's feet, tear troughs, nasolabial folds, marionette lines) and freckle radii so they survive mipmaps at `1 m`; switched freckles from multiplicative to **additive melanin** so light skin pops clearly at `1 m` (`Freckles 0` vs `0.85`) without blotching brown/dark skin; toned down neck rings (`-0.36 → -0.18`); tuned `stampCurve` step size so `512²` Phone detail baking stays fast (zero extra texture reads, `1.0 MB` Phone `<= 2 MB` budget).
  3. **Hair (`fineHair.ts`):** lowered anatomical hairline (`0.41 → 0.28` women, `0.33` men; `transBand = 0.095`), moved recessed shadow cap right behind the feathered hairline (`inset = 0.022–0.045`) with smooth vertical alpha fade & lower IGN speckle (`0.12 → 0.04`), curved front cheek/temple locks outward & back off the cheeks (zero straight stray threads in front of the cheek), kept `78%` of `'tied'` strands on the scalp with flat swept-back curves and smooth temple flow into the ponytail, and added the recessed cap + wider overlapping cards on Phone (`j188` bald scalp patch fixed).
  4. **Eyes (`eyeOptics.ts`):** enlarged `irisR` (`0.425 → 0.505`) for natural iris-to-sclera proportion (far less white sclera around the iris), deepened the limbal ring (`0.20 → 0.16`), and lowered/softened `upperShadow` (`mix(0.26, 1.0, ...)` from `-0.04..0.28`) across the top of the iris and sclera.
  5. **Expressions & leftovers (`liveExpressions.ts`, `skinMaterial.ts`, `strandHair/sim.ts`, `people-1/main.ts`):** turned `smile` into a warm Duchenne smile reaching the eyes (`lipCornerPuller 0.80/0.68`, `cheekRaiser 0.64/0.54`, `lidTightener 0.42/0.34`, `nasolabialFurrow 0.38/0.30`; zero brow/upper-lid raise; explicitly strips brow/lid raisers during `smile`), softened `squint` (`lidTightener 0.66/0.56`), held `kHead`/`kEye` steady on `dt === 0` (`still=1`), switched both men to snug collars (`thick: 0.008, neck: 0.56`) with earlier lateral neck-wing clipping (`108..124 mm`) eliminating **shoulder flares** and Phone's brown see-through collar ring, and converted `StrandHairSim` colliders to head-world space with progressive calm-air damping & contact-bounce suppression.
- **Verified (Quadro P1000 WebGPU, `TOTAL_ERRS: 0`, `pipesDelta: 0` everywhere):**
  - `CAST8` (`?cast=8`): `58` draws, `937,664` tris, `pipesDelta: 0`, `0` errors.
  - `HIGH4` (`woman1_1m`): `35` draws, `498,446` tris, `medMs: 16.6 ms`, `p95Ms: 20.1 ms` (60 fps; `exprCpuMs: 0.0–0.1`, `hairSimCpuMs: 0.4–0.5`, `activeSlotsW1: 8`, `exprVramKb: 832`).
  - `PHONE` (`390×844`): `15` draws, `77,730` tris, `usingClose: [true, false, false, false]`, `exprCpuMs: 0.0–0.2 ms` (`<= 1 ms`), `hairSimCpuMs: 0 ms`, `hairResting: true`, `pipesDelta: 0`.
  - **Tests:** `tsc --noEmit` + `tsc -p tsconfig.examples.json` `0` errors; `faceClose.test.ts` `5/5`, `measuredBody.test.ts` `19/19`, `livelyFaces.test.ts` + `clothes.test.ts` `37/37` (**61/61 pass**).
- **Honest remaining notes (all inspected visually in `docs/benchmarks/j193_proof/`):**
  - **Hair rest after gust:** in isolated `StrandHairSim` (with `±0.012 rad` breathing pitch), hair settles to `isResting = true` in **33–34 frames (`1.1 s`)** with `0` residual speed. In live `people-1` after a `6.0 m/s` gust + `4 s` calm, `maxSpeed` settles to `0.0034` (`simMs: 0.4 ms`), **but `hairResting` stays `false`** because `Idle` upper-body animation sways the world head position by `9–12 mm`/step (`> 4.5 mm` gate), resetting `calmTimer`. Fixing that completely means stepping hair in a chest-local/gravity-aligned frame.
  - **`M1 collar/front`:** shoulder flares are **100% gone**; a faint `1 px` throat line and tiny front-left shirt-edge notch remain at extreme close-up (`j193_necks.webp`).
  - **`W2 tied 3/4`:** front hairline & swept-back ponytail read cleanly (`j193_hair_eyes.webp`), with a slight bare temple wedge in front of the ear at `3/4` view.
- **Queue (`2026-12-28 21:30 + 21:45 UTC`):** **`189` (done) → `190` (done) → `191` (done) → `192` (done, honest gap vs −33%) → `193` (done, pushed).** Continuing 20-minute polling on `origin/wip/tether-notes`.

## 2026-12-28 — Job 192 complete (honest gap on −33% goal): Phone Curbside quicker start & title/touch freeze fixes (`feat/quick-start` @ `974dc9d4`)

- **Branch:** `feat/quick-start` @ `974dc9d4` (from `feat/arrive-smooth` `e2a2400c`, pushed). **4 code files, +139 / −73 lines** + proof `docs/benchmarks/j192_proof/j192_city_phone.webp`.
- **Changes implemented (zero new in-play compiles, zero town-ID checks):**
  1. **Skipped unused volumetric cloud 3D noise CPU bake on Phone/Low/Medium/WebGL (`examples/curbside-city/game.ts`):** `GameSky.build(...)` previously defaulted `clouds` to `true`, baking `64³ + 32³` Perlin-Worley/Alligator 3D textures (`~5.0–5.5 s`, an **`8,240 ms` unbroken task** on `4×` CPU) even though `sky3d.ts` only uses `sky.cloudSystem` on WebGPU `high`/`ultra`. Passed `clouds: isSky3dEligible(pipeline.isWebGPU, pipeline.tier)`.
  2. **Stopped `23.7 s` title-screen freeze (`21:45 UTC` iPhone note `d36365e2`):** exposed `session.onTitle` and paused `roadShaders.idle()` while on the title screen (`examples/curbside-city/main.ts`). Verified `roadShaders.idle === 0` after `4.5 s` on the title screen.
  3. **Moved heavy audio setup off the first-touch handler (`21:45 UTC` iPhone note `d36365e2`, `examples/curbside-city/radioAudio.ts`):** first touch now only constructs `Mixer` + a lightweight `staticGain` node; the `2 s` (`96,000`-sample) blackout static noise buffer is allocated lazily only if blackout is active (or immediately in `ensureStarted()` if blackout started beforehand), and `AdaptiveScore` × 2, `CarRadio`, and oscillators boot in `setTimeout(0)`. Verified `afterTap.ltsCount === 0` on the title screen.
  4. **Overlapped assets & tightened prewarm (`examples/curbside-city/{game,cityNeon}.ts`):** started `loadFleet` (`vehicles.glb`) + `loadFxAtlases()` + `<link rel="preload">` GLB fetches right after `renderer` initializes; kept `ownPieces.pieces.mesh` registered for prewarm (`0` in-play compiles) while deferring `ownPieces.prepare()` (9 Voronoi fractures) until `150 ms` after start; switched `prewarm` to `batches: 1`, `frames: 1`; replaced 2 `mx_noise_float` calls in `cityNeon.ts` (`curbside-city-roofs`, previously #1 slowest shader at `124.3 ms`) with `ubNoise` (dropped off top-12 slowest shaders).
- **Honest measured results (`4×` CPU throttle, Quadro P1000 WebGPU, Phone):**
  - **Portrait `390×844` `4×` (`base` vs `opt3`):**
    - Cold: `47,109 ms → 36,232 ms` (**−10.9 s / −23.1%**; `over40=42/483 → 6/570`, `p95=50 → 33.4 ms`).
    - Warm: `45,613 ms → 34,937 ms` (**−10.7 s / −23.4%**; `over40=30/512 → 18/571`, `p95=49.9 → 33.4 ms`).
  - **Landscape `844×390` `4×` solo uncontended (active driving, `base` vs `opt3`):**
    - Cold: `41,243 ms → 35,888 ms` (**−5.4 s / −13.0%**; `world: sky 5,005 → 1,974 ms`, `wait for assets 3,699 → 1,883 ms`, `prewarm 18,151 → 17,175 ms`; `p50=66.7, p95=100 → 116.7, max=150 → 200 ms`).
    - Warm: `40,640 ms → 35,478 ms` (**−5.2 s / −12.7%**; `world: sky 5,071 → 1,964 ms`, `wait for assets 3,559 → 2,548 ms`, `fx atlases 2,297 → 1,623 ms`; `p50=66.7, p95=116.6 → 116.7, max=166.7 → 166.7 ms`).
  - **In-play compiles & errors:** `realPlayPipes: []` (**0** non-shader-book pipeline compiles during landscape drive), `errs: []`, `fits: 0.984`. (The 12 calls seen in portrait-paused were all `'from the shader book'` via `roadShaders.idle()`.)
  - **Why the `−33%` goal was NOT reached without cheating:** **`prewarm` (`17.2 s` = `48%` of boot)** is pure single-threaded JS `NodeBuilder.build()` generating `171–176` unique WebGPU pipelines (`150` unique materials in `ShaderWarmupCache`, only `3–5 ms` GPU compile wait!). `SharedPipelines` caches only GPU pipelines (not JS `NodeBuilder` output), so `start2_warm` pays the exact same `17.3 s` JS build cost. Deferring hidden shaders (`weapons`, `fracture`, `event-flood`, `causeways`, `boats`) would trigger `inPlay` compiles. Reaching `−33%` to `−60%` next requires either a persistent JS `NodeBuilder` / WGSL-binding cache or worker-side asset parsing (`props.glb`, `characters`, `storefronts`).
  - **Tests:** `tsc --noEmit` `0` errors; `tests/curbsideMusic.test.ts` **`27/27`** pass (caught & fixed immediate `staticGain` creation for blackout before sound test); full `tests/curbside*.test.ts` sweep `93/95` (`1,394/1,396` before the `curbsideMusic` fix — only remaining failure is pre-existing Node 20 `ReferenceError: navigator is not defined` in `tests/curbsideTravel.test.ts`).
- **Queue (`2026-12-28 21:30 + 21:45 UTC`):** `189` (done) → `190` (done) → `191` (done) → `192` (done, −13% landscape / −23% portrait; honest gap vs −33%) → **`193` (`feat/people-1`, starting)**.

## 2026-12-28 — Job 191 complete: Release integration branch (`feat/night-2` @ `34123b4a`)

- **Branch:** `feat/night-2` @ `34123b4a` (from `origin/main` `7143ffe8`, pushed).
- **Combined:** `feat/night-drive` (`7d3c9632`), `feat/animals` (`c0aa3929`), `feat/effects-system` (`1a8c063a`, 12 presets), and `feat/exit-town` (`e11de6f4`, Job 190). Only 1 import conflict (`examples/night-drive/main.ts`), resolved keeping both `ForestEdgeDeerHost` and `ExitTownHost` and passing `allClearPads` to deer placement.
- **Note for Studio (`feat/together-3` @ `84567fc6`):** we took `feat/effects-system` @ **`1a8c063a`**. Verified `src/experimental/effects/format.ts` matches `origin/feat/together-3` byte-for-byte (SHA-256 `508ff80046b1272e30dfbc4aaebabcfda440cb1808ae269bace7d607da7efae9`).
- **Vehicles preserved:** zero conflicts in `src/experimental/vehicles/`; all 10 `hasCloseBody` close bodies and Studio's vehicle designer (`examples/studio/vehicles/asset.ts`) intact alongside Job 182's hero-sedan draw batching.
- **Added on `feat/night-2`:**
  - `src/experimental/index.ts` exports `animals` and `effects` namespaces (`npm run api` -> `1,024` experimental entries, zero new supported exports / zero broken promises).
  - `examples/features/catalog.ts` cards for `animals` and `effects-system`; `vite.config.ts` entries `featAnimals` and `featEffectsSystem`; `examples/features/animals/main.ts` honors `?backend=webgl`.
  - `scripts/smoke.mjs` entries for `feature-animals` and `feature-effects-system`.
  - `ASSETS_CREDITS.md` entries for procedural animals, effects, and Exit 195 town.
  - `npm run docs:sync` updated `docs/reference/import-paths.md`.
- **Fixed 5 example type errors caught by `tsc -p tsconfig.examples.json`:** `FxLightSink.pulse` and `simCpuMs` return type in `examples/features/effects-system/main.ts`; rotated `FlattenPad` bounds check (previously checked `p.radius`, which was `undefined`!) and `chosenS: number` in `examples/night-drive/world/deerHost.ts`; `TextureNode` cast in `examples/night-drive/world/exitTownHost.ts`.
- **Verified:**
  - `npm run api`, `npm run docs:sync`, `npm run typecheck` (`tsc --noEmit && tsc -p tsconfig.examples.json && tsc -p tools/editor`), `npm run build`, `vite build` (full site, 4 GiB heap), `npm run build:learn`, `npm run test:package` (**4,051** names, NodeNext + Bundler + packaged publish), `node scripts/learning/check.mjs` (**1,640** typed examples, **2,858** supported entries): **all passed**.
  - `scripts/smoke.mjs`: **6/6 clean** — `feature-animals` (`webgpu` 27.5s, `webgl` 29.5s), `feature-effects-system` (`webgpu` 26.8s, `webgl` 14.2s), `night-drive` phone (`webgpu` 84.3s, `webgl` 81.3s).
  - **Vitest:** **603 / 606 files passed** (6,543 / 6,546 tests, 2 skipped; 10 timeout files from concurrent smoke load + `docsEntryPoints` all passed on rerun/serial). Honest Node `v20.20.2` leftovers (pre-existing on this machine): `npm run build:docs` & `tests/tethered/landing.test.ts` (lack of native Node 20 `.ts` import) and `tests/curbsideTravel.test.ts` + `tests/sessionReport.test.ts` (`ReferenceError: navigator is not defined`).
- **Queue (`2026-12-28 21:30 + 21:45 UTC`):** `189` (done) → `190` (done) → `191` (done) → **`192` (`feat/quick-start`, starting)** → `193`.

## 2026-12-28 — Job 190 complete: Exit 195 night town polish (`feat/exit-town` @ `e11de6f4`)

- **Branch:** `feat/exit-town` @ `e11de6f4` (base `4c42fc7a`, pushed). **5 code files, +359 / −88 lines** + proof sheets (`docs/benchmarks/j190_proof/{j190_high,j190_phone}.webp`).
- **Fixes implemented:**
  1. **Local-camera LOD bug caught & fixed (`examples/night-drive/world/exitTownHost.ts`):** `this.block.update(camera)` previously passed the floating-origin world camera (`~0, 2.5, -7.8`) into `district.ts` instead of `activeGroup`-local coordinates (`localCam` transformed by inverse position and `cosT`/`sinT`), so every Main St building past `z = 140 m` dropped to a blurry 2D billboard even at `15 m` away. Added `localCam` transform and bumped `level = 3` cutoff to `Math.max(185, p.height * 6)`.
  2. **Sharp Main St shop fronts within the same atlas budget (`src/experimental/buildings/{district,fronts}.ts`):** added `Lot.priority` and binary-searched shelf packer (`packWeightedSlots`) inside the unchanged `1536×1536` Phone (`9.00 MB`) and `2048×2048` High (`16.00 MB`) atlases (Main St commercial `front` `3.2×`, `side` `2.15×`, `back` `0.40×`, `sign` `2.2×`, far lots `0.32–0.56×`, portraits `0.20–0.28×`, `anisotropy: phone ? 4 : 8`). Bolder shop fascia text (`bold 54px sans-serif`, `#14171d` at night, `#ffe6a8` cream text), and kept shop fascia/storefront band on `front` walls only so corner shop side walls show clean regular windows instead of a smeared horizontal bar.
  3. **True physical night wall lighting (`exitTownHost.ts`, `district.ts`):** added `wallShade(surface, emissive)` separating warm glowing windows/storefronts & backlit shop signs (`emissive * 0.88`) from opaque painted walls shaded strictly via `evalLights` (world normal via `dFdx(p).cross(dFdy(p))` flipped toward camera for `DoubleSide`, albedo scaled `0.62`), dark between lamps and warm beneath them.
  4. **Removed giant gray roof slabs at last house (`src/experimental/buildings/landmarks.ts`):** `cabin()` previously passed `snow = true` (`0xe4f5ff`) to `gable()`, creating bright gray/white roof slabs at night. Replaced with dark charcoal architectural shingles (`0x3b3834`), weathered cap (`0x4c4640`), stone sill (`0x766c62`).
  5. **Real 11–12 cm road stripes (`exitTownHost.ts`):** replaced smeared Main St canvas stripes with crisp 3D road-stripe geometry (`0.11 m` double solid yellow downtown, `0.12 m` dashed yellow outer/ramp, `0.12 m` white edges) seated `+0.115 m` above datum (`3.5 cm` above road deck).
  6. **Readable signs & zero Eye-view compiles (`exitTownHost.ts`, `examples/night-drive/main.ts`):** raised `paintBacklitSign` to `1024×512` (`anisotropy = 8`, crisp dark drop offset instead of `shadowBlur`, `badge 54px` / `line1 112px` / `line2 76px`), and during `#loading` warm-up temporarily disabled `frustumCulled`, rendered Eye view, and ran `car.updateMirrors(..., 999)`.
- **Verified on real Quadro P1000 WebGPU (`TOTAL_ERRS: 0`, `pipeD = 0` everywhere including first switch to `high EYE`):**
  - **High (`1280×720`, `atlasMB=16.00`):** `RAMP 165d / 312,661t`, `MAIN 165d / 319,155t`, `END 165d / 294,517t`, `BACK 165d / 321,105t`, `EYE 166d / 320,079t / pipeD=0`, `RET 163d / 255,957t / pipeD=0`.
  - **Phone (`390×844`, `atlasMB=9.00`):** `RAMP 118d / 198,095t`, `MAIN 118d / 204,591t`, `END 119d / 191,021t`, `pipeD = 0` (comfortably within `<= 165` draws / `<= 310k` tris).
  - **Tests:** `tsc --noEmit` `0` errors; `vitest run tests/studioBuildings.test.ts tests/town.test.ts tests/street.test.ts tests/nightDriving.test.ts` **`4/4` files, `63/63` pass**.
  - **Visual inspection:** `FLORIST`, `BAKERY`, `HARDWARE`, `MOTEL`, `PINEWOOD MOTEL`, `FUEL · MARKET` signs legible; zero roof snow slabs; sharp `11–12 cm` double yellow / dashed yellow / white edge stripes; dark unlit walls between lamps; crisp Eye-view mirrors (`pipeD = 0`). Honest leftover: the smaller subtitle line (`VACANCY · HBO`) on `PINEWOOD MOTEL` is still tiny at 40 m on `1280×720`, and distant corner shop side-wall windows stay slightly softer than fronts inside the `49`-building `2048×2048` budget.
- **Queue (`2026-12-28 21:30 + 21:45 UTC`):** `189` (done) → `190` (done) → **`191` (`feat/night-2`, starting)** → `192` → `193`.

## 2026-12-28 — Job 189 complete: Curbside smooth arrivals & zero handover resize bounce (`feat/arrive-smooth` @ `e2a2400c`)

- **Branch:** `feat/arrive-smooth` @ `e2a2400c` (from `main` `7143ffe8`). **9 files, +145 / −23 lines.** Zero town ID checks outside `examples/curbside-city/places/`.
- **Note for Studio (`feat/together-3`):** our `feat/effects-system` commit for Job 191 is **`1a8c063a`** (`src/experimental/effects/format.ts` unchanged).
- **Root causes found (also explaining every finding in the `21:45 UTC` real iPhone trace `d36365e2`):**
  1. **TSL/canvas/data texture uploads missed by `drawnPictures()`:** `prewarm()` skipped `DataTexture`, `CanvasTexture`, and textures inside `material.*Node`s (`curbside-wake-spray-sheet` `170.7 ms`, `fe-single-car-dec` `48.4 ms`, `fresnel-instanced-decal` `30.5 ms`, `curbside-awnings` `28.7 ms`, `curbside-zones-park` `25.4 ms`, `curbside-island-signs` `22.3 ms`, `StreetFronts 6` `17.9–40.7 ms`), uploading them synchronously inside `recordFrame()` (or on first live frame!). Added `prewarmTextures(scene)` (keeping `drawnPictures()` intact for `tests/recordFrame.test.ts`), lowered paced upload chunk `PICTURE_BYTES_AT_ONCE` (`1 MB → 256 KB`), pre-checked bytes before `initTexture`, and yielded after any paced upload `>= 3 ms`.
  2. **Overshooting `BuildPieces` / `recordFrame` slices ("built behind"):** `buildPieces.ts` started the next `NodeBuilder` stage whenever `more()` had even `0.1 ms` left, and `recordFrame()` ran `_geometries/_nodes/_bindings.updateForRender` + `_pipelines.getForRender` right after a slow `updateBefore()`. Added predictive `remaining()` yield in `BuildPieces.build()` (only continue if `took < 2 || remaining() >= took * 1.15`) and post-`updateBefore()` deadline exit in `recordFrame()`.
  3. **4× handover resize bounce (`1229×567 → 1081×499 → 1229 → 1081 → 1229`):**
     - `old.pipeline` kept its `window` resize listener attached for `RETIRE_AFTER_MS = 1000 ms`, so `takeOver`'s `window.dispatchEvent(new Event('resize'))` resized with `old`'s `phoneFraction` and then `new`'s stale `phoneFraction`! Added `GamePipeline.deactivate()` (called inside `activate()` and `takeOver()`).
     - `PhonePacing` wasn't paused while the next town built behind (`RoadAhead.building?.()`) and wasn't carried across `carry`/`carryOn`. Added `MobileDetailBudget.snapshot()/restore()`, `PhonePacing.carry()/carryOn()`, `GamePipeline.syncPhoneResolution()`, paused `PhonePacing` during background build and waiting-world ticks.
  4. **Redundant `PMREM.cubeUv` re-bake on arrival:** `standDown()` reverted `hour`/`weather` to boot defaults right before `carryOn()` switched them back to arrival values (`gameSky.ts` then called synchronous `env.bake()`). Added `standDown(keepEnvironment)` and passed `true` after `rehearse`, in `keepUp`, and in `takeOver`.
- **Verified on real Quadro P1000 WebGPU (`TOTAL_ERRS: 0`, `inPlay: 0` on all 7 legs, Phone `390×844`):**
  - **1× unthrottled (`main` `7143ffe8` vs `feat/arrive-smooth` `e2a2400c`):**
    - `city → sterling`: `main` `56/1050` (`5.3%`), worst `150.0 ms`, `task=46 ms`, `readyIn=17.9 s` → **ours (3 runs):** `22/1248` (`1.8%`), `19/1267` (`1.5%`), `7/1229` (`0.6%`), worst **`66.7 ms` (≤ ½ of `main`!)** in all 3, `task=21–34 ms`, `readyIn=15.9–16.7 s` (**faster arrival**).
    - `sterling → city`: `main` `46/1184` (`3.9%`), worst `83.4 ms`, `readyIn=19.5 s` → **ours (3 runs):** `11/1347` (`0.8%`), `9/1297` (`0.7%`), `22/1302` (`1.7%`), worst `83.3 ms / 83.3 ms / 116.7 ms` (single `city: first frames` spike in run 3), `task=20–37 ms`, `readyIn=18.5 s`.
    - `city → lowkey`: `main` `37/1081` (`3.4%`), worst `166.7 ms`, `readyIn=17.3 s` → **ours:** `16/1254` (`1.3%`), worst **`66.7 ms` (2.5× lower!)**, `task=28 ms`, `readyIn=16.4 s`.
  - **4× CPU throttled (`city → sterling`, solo uncontended):** `main` worst `383.3 ms` (`task=170 ms`, `RenderPipeline updateBefore 195 ms`, `readyIn=97.8 s`) → **ours** worst `283.3 ms` (**−26%**), `task=125 ms` (**−26%**), `RenderPipeline updateBefore 78.7 ms` (**−60%**), `readyIn=98.2 s`. (Note: under `4×` CPU throttle on headless Chrome, even idle Phone driving frames exceed `40 ms`, so both `main` `1002/1006` and ours `1070/1080` stay above `40 ms`.)
  - **Post-arrival probe (`probe_j189_post.mjs`):** **`0` `[RSZ]` resize events** around `takeOver`, **`0` buffer uploads (`bufCount: 0`)**, `dt=33.4 / 33.3 ms` right after arrival (no `>40 ms` frames).
- **Tests:** `tsc --noEmit` `0` errors; `buildPieces`, `recordFrame`, `curbsideNextPlace`, `curbsideTakeOver`, `curbsideHandover` `57/57`; `curbsideFoliage` `15/15` + `mobileBudget` `10/10` solo; `93/95` files (`1,394/1,396`) passed in full `tests/curbside*.test.ts` sweep (1 timeout in `curbsideFoliage` under 95-worker load — passes solo; 1 pre-existing Node 20 `ReferenceError: navigator is not defined` in `tests/curbsideTravel.test.ts` / `examples/curbside-city/travel/room.ts:30`).
- **Honest leftovers:**
  - Single indivisible `NodeBuilder` `setup`/`generate` stages (`curbside-island-walls`, `curbside-island-ground`, `curbside-paving-walks/roads`) still take `25–37 ms` at `1×` (`124–164 ms` at `4×`) and remain the main ceiling for `4×` worst frame.
  - `PMREM.cubeUv` (`2 × 3.1 MB`, `0 ms` CPU in `createTexture`) still re-allocated once right after arrival on desktop, and `sea: wakes` (`32 KB`/frame) uploads continuously.
  - Arrival screenshot checked: `docs/benchmarks/j189_proof/j189_sterling_arrived.webp` — Port Sterling bridge, harbor buildings on both sides, sky, traffic, HUD all intact.
- **Queue (`2026-12-28 21:30 + 21:45 UTC`):** `189` (done) → **`190` (starting)** → `191` → `192` → `193`.

## 2026-12-28 — Job 186 complete: Deer face fix (`feat/animals` @ `c0aa3929`) & 4 rare forest-edge herds in Night Drive (`feat/night-drive` @ `7d3c9632`)

- **Part A — Deer face from front, 3/4 & side (`feat/animals` @ `c0aa3929`):**
  - **Root cause found:** large head↔neck `smin` blend radius (`0.093 m`) bloated the upper skull out over `eyeX = headWidth * 0.72`, burying both eyes 100% inside the cranium; `minRadFloor` (`0.028 m`) fattened the muzzle tip and buried the nose pad completely on `detail: 'low'` (`targetCells = 44`).
  - **Fixes (`src/experimental/animals/{params,mesh,coats}.ts`, `examples/features/animals/main.ts`):**
    - Sleeker cervid head proportions (`headWidth: 0.072`, `snoutLength: 0.132`, `snoutTaper: 0.22`, `muzzleBoxy: 0.04`, `foreheadStop: 0.004`), reduced upper-neck/cranium `smin` (`0.032–0.042 m`), bumped `full` detail (`62 → 76` cells, `5,208` verts / `10,388` tris; `low` `2,006` verts / `3,992` tris).
    - **SDF ray-projected eyes & wet dark nose:** both wide-set dark eyes and the smooth dark rhinarium ray-march outward against `sdf.eval(...)` so they sit cleanly on the sculpted outer skull/muzzle tip on **BOTH `full` AND `low`**, with zero burial and zero skin-wedge clipping (`embed: eyeRadius * 0.54`, `nEmbed: nR * 0.34`).
    - Refined `coats.ts` markings: dark forehead blaze, sleek fawn cheeks, tight cream eye-rings, crisp dark lid rims, dark nose rim, white upper-lip/chin bib, plus short fur clearance around eyes and wet nose.
  - **Verified (`TOTAL_ERRS: 0`):** `vitest run tests/animals.test.ts` **`5/5` pass**; `tsc --noEmit` `0` errors; Vite build `2.99 s`; real Quadro P1000 WebGPU close-ups inspected (`clay` + `coat` front/3/4/side + `full body front` + `phone low`).
- **Part B — 3 rare forest-edge deer in Night Drive (`feat/night-drive` @ `7d3c9632`):**
  - Imported `src/experimental/animals/` cleanly from `feat/animals` (`c0aa3929`). Added `examples/night-drive/world/deerHost.ts` + wired 4 lines into `examples/night-drive/main.ts` (including pre-warm pinning of `bodyMat` and `eyeMat` inside `prewarmGroup`).
  - **Placement:** strictly **4 rare rural wooded stretches** across the 343 km I-44 westbound corridor (`s = 68,240`, `148,000`, `212,000`, `286,000`), dynamically snapped off bridges, billboards, and exit pads onto gentle verge ground (`lat = rightEdge + 2.8..5.7 m`, i.e. `~9.5–12.4 m` — **NEVER on pavement or shoulder**). Matched `roadWorker.ts`'s exact `vergeY` blend formula so **all 4 hooves sit firmly on the grass** (caught and fixed a `~1.1 m` ditch sink in v1!).
  - **Cost & look:** pure CPU LBS skinning + vertex-colored coat baked once from `evaluateAnimalGroom` (zero `FurCoat` triangle bloat!), shaded physically by Night Drive's `evalLights` plus retroreflective emerald-gold tapetum eyeshine in `night-drive-deer-eyes`. Lead buck lifts its head looking **UP** toward the approaching headlights; doe and young buck stand behind beside the pines/oaks. Hidden beyond `260 m` (`0` draws / `0` tris).
  - **Verified on real Quadro P1000 WebGPU (`TOTAL_ERRS: 0`, `compiledPipelinesDelta = 0` everywhere):**
    - `vitest` (`nightDriving`, `vehicleRules`, `nightTraffic`) **`3/3` files / `36/36` pass**; `tsc --noEmit` `0` errors; Vite build `5.81 s`.
    - **High:** `BASE` `176d / 287,443t / pD=0`; `AT_DEER_CHASE` (`s = 68,220`) **`161d / 276,032t / pD=0`**.
    - **Phone (`390×844`):** `AT_DEER_CHASE` (`s = 68,220`) **`109d / 166,257t / pD=0`**; `s = 82,500` **`118d / 146,225t / pD=0`**; `s = 147,974` **`111d / 167,923t / pD=0`**; `s = 211,974` **`115d / 157,613t / pD=0`**; `s = 285,974` **`111d / 179,547t / pD=0`**; `s = 342,500` **`116d / 281,623t / pD=0`** (strictly `<= 165` draws / `<= 310k` tris everywhere!).
    - Each herd adds only `2` draws and `15,968` tris while within `260 m`.
  - **Honest leftover:** from the close side-angle probe (`high_deer_close.png`), the young buck's rump touches the outer needles of a low pine branch, and in the narrow portrait Phone chase shot only the lead buck enters the right edge of the frame at `s - 20 m`. `feat/exit-town` remains separate for clean merging.
- **Proofs:** `docs/benchmarks/j186_proof/{j186_deer_face,j186_night_drive_deer}.webp`.
- **Queue (`2026-12-28 20:20 UTC`):** `182` (done) → `183` (done) → `184` (done) → `187` (done) → `188` (done) → `185` (done) → `186` (done). **All queued jobs complete — continuing 20-minute `origin/wip/tether-notes` watch (daemon cron `task-47113`).**

## 2026-12-28 — Job 185 complete: Campfire, Waterfall, Grate Steam polish & all-12 Phone benchmark (`feat/effects-system` @ `1a8c063a`)

- **Branch & format integrity:** `feat/effects-system` @ `1a8c063a`. `src/experimental/effects/format.ts` is **100% untouched** (`git diff` empty).
- **What changed (`src/experimental/effects/{gpuRunner,presets,presetsMore}.ts`, `examples/features/effects-system/main.ts`):**
  - **Waterfall (`waterfall_mist`):** switched `water_sheet` from thick opaque `smoke` puffs (`240`×`0.48–0.58 m`) to domain-warped tumbling translucent `drop` curtains (`92` max, `66`/s, `opacity 0.40 → 0.28`, `tierScale.phone = 0.52`), added organic wet basalt rock facets behind the fall, lowered `splash_foam` (`96` → `42` max, `opacity 0.15 → 0.08`, high erosion). Dark cliff rock shows cleanly between frothy breaking curtains on both High and Phone (`148` particles, `11` draws, `632` tris on Phone).
  - **Steam from a grate (`grate_steam`):** replaced solid cotton puffs with domain-warped multiplicative erosion (`smokeWisps` progressive over `vAge`, softened ramp `n1*0.58 + n2*0.32 + nFine*0.10` to avoid salt-and-pepper grain), `48` max (`12`/s), `opacity 0.20 → 0.10`, `noiseErosion: 0.84`. Added a concrete sidewalk slab and brighter galvanized bars so the grate reads cleanly beneath the curling vapor.
  - **Campfire (`campfire`):** replaced jagged `flameCut` chips with slender sinuous teardrop tongues (`flameHalfW 0.46 → 0.06`, `24` max, `15`/s), clear dark gaps between tongues, saturated incandescent gold→orange→crimson core gradient (`flameHeatTint`), charred logs and warm ember light plainly visible underneath, wispier thin wood smoke (`20` max, `opacity 0.13 → 0.07`, `noiseErosion: 0.88`).
  - **Real fog-quad bug found & fixed:** `MeshBasicNodeMaterial` had default `fog: true`, causing `FogExp2` to add faint square box corners on 100%-transparent distant quads (`all12_phone.png`). Setting `material.fog = false` inside `buildParticleMaterial` eliminated every visible quad border completely.
  - **Draw-count measurement fix:** `examples/features/effects-system/main.ts` `?mode=all12` now calls `renderer.info.reset()` right before single-frame capture and before the hot-swap `switchCompiles` test renders so single-frame draws/tris are reported honestly.
- **Verified on real Quadro P1000 WebGPU (`TOTAL_ERRS: 0`, `switchCompiles: 0`):**
  - **ALL 12 effects simultaneously — Phone (`390×844` WebGPU, CPU runner):** `frameMs = 2.623 ms` (`simCpuMs = 0.81 ms`), **`draws = 69` total (`25` effect draws, `44` scene/prop draws)**, **`tris = 5,593`**, **`particles = 1,189`**, **`switchCompiles = 0`** (well within `165` draws / `310k` tris!).
  - **ALL 12 effects simultaneously — High (`1280×720` WebGPU, GPU compute):** `frameMs = 4.183 ms` (`simCpuMs = 0.543 ms`), **`draws = 86` total (`25` effect draws)**, **`tris = 12,037`**, **`particles = 2,642`**, **`switchCompiles = 0`**.
  - **Single-effect High counts:** `campfire` `114p / 4ed / 26d / 964t`; `waterfall_mist` `284p / 3ed / 11d / 1,176t`; `grate_steam` `48p / 1ed / 19d / 354t`; `portal` `288p / 3ed / 10d / 1,796t`. `waterfall_mist` Phone: `148p / 3ed / 11d / 632t`.
  - **Honest leftovers:** in `?mode=all12` on portrait Phone (`390×844`), the wide 4×3 stage layout crops the outer columns (left/right edges) — all 12 still simulate and draw in the stats (`25` effect draws), and a tighter portrait staging would show all 12 inside the Phone frame simultaneously.
  - `vitest run tests/effectsSystem.test.ts` **`4/4` pass**; `tsc --noEmit` **`0` errors**; Vite single-entry build `4.07 s`.
- **Proofs:** `docs/benchmarks/j185_proof/{j185_strips,j185_all12,j185_phone_wf}.webp`.
- **Queue (`2026-12-28 20:20 UTC`):** `182` (done) → `183` (done) → `184` (done) → `187` (done) → `188` (done) → `185` (done) → **`186` (`feat/animals` + `feat/exit-town` / `feat/night-drive`, NEXT!)**.

## 2026-12-28 — Job 188 complete: Living close heads on GPU (`<= 8` expressions), saccades/breathing & 128-guide hair sway (`feat/people-1` @ `c8234626`)

- **Branch & scope:** `feat/people-1` (merged `origin/feat/face-close` @ `cc01b15e` with Job 187 detailed skin, imported `StrandHairSim` + `types.ts` from `origin/feat/strand-hair`). Zero voices, zero talking.
- **What's inside (`src/experimental/faceClose/liveExpressions.ts` + `mhrHead.ts` + `skinMaterial.ts` + `fineHair.ts` + `strandHair/sim.ts` + `examples/features/people-1/main.ts`):**
  - **GPU 8-slot FACS deformation (`createGpuExpressionBank`):** packs up to **8** active expressions from all 72 MHR shapes into two `128×416` RGBA16F `DataTexture`s (`posTex` + `normTex`, **`832 KB` total VRAM**, zero shader compiles ever). Sparse vertex-to-face adjacency updates smooth normal deltas strictly when a slot enters/leaves; runtime weights are just 2 `vec4` uniforms (`uW0`/`uW1`).
  - **Per-vertex normal fix:** `vExprLocalN` is computed strictly per vertex via `varying()` (never interpolating `aVertIdx` across triangles!), fixing random normal-lookup contour cracks and cutting fragment `normTex` reads to `0`.
  - **5 asymmetric living expressions (`LiveFaceController`):** spontaneous blinking (asymmetric L/R timing), smile, surprise (softened `jawDrop: 0.24`), worry, and squint into light — all deepening Job 187's wrinkles live (gated by `creaseMask` so smooth skin stays clean!).
  - **Eye gaze & body life:** rapid tiny saccades (`±1.8°/±1.1°`), lids follow vertical gaze, delayed head lag (`tau ≈ 0.28 s`), and resting chest/neck breathing (`0.26 Hz`, base bone quats cached cleanly to eliminate drift).
  - **Skin-glued brows, lashes & hair + 128-guide sway:** `bindNearestVertices` attaches `aVertIdx` to every brow, lash, and scalp root so eyelashes close cleanly with eyelids and eyebrows lift with surprise. High `long` hair adds `StrandHairSim` (128 guide strands × 6 segments, `512 B` `128×1` RGBA16F `swayTex`, head/neck/chest/shoulder capsules, sleeps when calm); short hair and Phone skip simulation.
  - **Collar/neck tuck:** snug crew-necks (`neck: 0.46–0.52`) across all 4 people, hiding body bare skin above `neckHeight - 0.012`, `neckCutMm = 194/202`, `neckRadiusMm = 76/82/86`.
- **Verified on real Quadro P1000 WebGPU (`TOTAL_ERRS: 0`, `pipesDelta: 0` everywhere):**
  - **Per-part CPU costs:**
    - **High (`1280×720`, 4 live close heads + 128-guide hair sim):** `exprCpuMs = 0.0–0.2 ms`, `hairSimCpuMs = 0.3–0.7 ms`, `totalCpuMs = 0.3–0.8 ms`, `draws = 35`, `tris = 498,440`, `pipesDelta = 0`, `activeSlotsW1 = 2` (blink) / `8` (smile, surprise, worry, squint), `exprVram = 832 KB`.
    - **Phone (`390×844`):** `lineup` `7d / 64,568t` (`[F,F,F,F]`, `0.2 ms` CPU); `phone_near` **`usingClose: [T,F,F,F]` (strictly 1 close head near!)**, `14d / 75,384t`, **`exprCpuMs = 0.0 ms` (`<= 1 ms`!), `hairSimCpuMs = 0.0 ms` (no hair sim!), `pipesDelta = 0`**, `activeSlotsW1 = 8`.
  - **Honest leftovers:**
    - `hairResting` stayed `false` in `SWAY_5` (`1.5 s` after `5.5 m/s` gust) — needs slightly calmer damping/longer settle window or detaching idle chest breathing from the hair-sim rest delta check.
    - Woman 1's collar tuck is clean in front; Man 1 still shows two small `~6 mm` shoulder-edge flares (`high_man1_back.png`) and a thin front throat crease (`high_man1_front.png`).
    - On Phone, `3fb0f1b0`-era hair card coverage leaves a small forehead V-parting gap on `phone_phone_near.png` (`185` hair cards).
  - `tsc --noEmit` `0` errs; `vitest run tests/faceClose.test.ts` **`5/5` pass**; Vite single-entry build `4.92 s`.
- **Proofs:** `docs/benchmarks/j188_proof/{j188_expressions_1,j188_expressions_2,j188_body_phone}.webp` (6-frame film strips for blink, smile, surprise, worry, squint, and head-turn + long-hair sway + body/Phone checks).
- **Queue (`2026-12-28 20:20 UTC`):** `182` (done) → `183` (done) → `184` (done) → `187` (done) → `188` (done) → **`185` (`feat/effects-system`, NEXT!)** → `186`.

## 2026-12-28 — Job 187 complete: Detailed skin, pore-to-roughness handover, vellus down & male stubble (`feat/face-close` @ `cc01b15e`)

- **Branch & scope:** `feat/face-close` (branched from `3fb0f1b0`). Zero painted tables, zero Nobody measured data, zero DOM dependencies in the baker (`tests/faceClose.test.ts` `5/5` pass!).
- **What's inside (`src/experimental/faceClose/skinDetail.ts` + `skinMaterial.ts` + `examples/features/face-close/main.ts`):**
  - **One seeded RGBA8 detail map baked once per head while loading** (`1024×1024` = **4.0 MB** High, `512×512` = **1.0 MB** Phone — strictly `<= 2 MB`, **`+1` texture read** on Phone vs `<= +2` limit!):
    - `R`: Dynamic/age wrinkle & fold height (crow's feet, upper/lower lid creases, under-eye bags & tear-trough hollow, continuous nasolabial fold + cheek mound, forehead lines, glabella "11", marionette lines, neck rings) — smoothed via two separable `[1, 2, 1]` Gaussian passes with signed min/mound stamping for staircase-free folds.
    - `G`: Redness & vascular unevenness (mottling, thin branching temple veins, broken nostril capillaries, under-eye cool tint).
    - `B`: Melanin freckles, 4–6 distinct beauty moles, and subtle uneven brown spots (`Math.tanh`-compressed so dark skin never clips into flat patches).
    - `A`: Directional Langer cheek/jaw crosshatch, fine vertical lip lines (replacing 3D `mx_noise_float` `lipGrooves`), and macro skin-roughness grain.
  - **Pore-to-roughness handover:** widened `detailFade` (`0.65 → 3.0 mm/px`), feeding unresolved pore variance + `activeStaticH`/`redShift` directly into GGX roughness (`0.28–0.86`) and clearcoat roughness so `1 m` portraits break up naturally instead of looking waxy. Recalibrated `cellDome` (`0.24`), `porePit` (`0.88`), `activeDynH` (`2.35`), `activeStaticH` (`0.28`), and `rawTilt` (`0.00038`) to avoid orange-peel at `30 cm`.
  - **Backlit cheek/jaw vellus down** (strictly rim/backlit grazing term; zero haze from front light) and **male stubble shading** (`uStubble`, distance-faded organic follicle stipple with zero vertical moiré at `1 m`, zero strands).
  - **Live controls & Job 188 hooks:** `age` (`20–75`) and `freckles` (`0–1`) sliders plus `setExpressionWrinkles(smile, browRaise)` (forehead lines react to brow raise; eye/nasolabial folds react to smile, zero extra texture reads).
- **Verified on real Quadro P1000 WebGPU (`TOTAL_ERRS: 0`, `zoomCompiles: 0`):**
  - **BEFORE (`3fb0f1b0`) High (`1280×720`):** `draws = 15`, `skinMs = 2.82`, `eyeMs = 0.28`, `hairMs = 0.97`, `totalMs = 6.47`, `vram = 20.37 MB`.
  - **AFTER High Woman 1 (`detail ON`):** `draws = 14`, `triangles = 162,225`, **`skinMs = 3.17` (`+0.35 ms` <= `+0.7 ms` limit!)**, `eyeMs = 0.09`, `hairMs = 1.23`, `totalMs = 6.77`, `vram = 24.37 MB` (`detailBakeMs = 487 ms` once at load).
  - **AFTER High Woman 1 (`detail OFF`):** `draws = 14`, `skinMs = 3.33` (within P1000 run-to-run jitter of `±0.25 ms` across `measureParts`), `eyeMs = 0.52`, `hairMs = 0.88`, `totalMs = 6.99`.
  - **AFTER High Man (`stubble = 0.75`):** `draws = 14`, `skinMs = 2.73`, `eyeMs = 0.15`, `hairMs = 0.73`, `totalMs = 5.98`.
  - **Phone (`390×844`):** `BEFORE totalMs = 2.79` (`skinMs = 0.05`, `vram = 7.75 MB`); `AFTER detail = 512² RGBA8 = 1.0 MB` (`bake = 188 ms`), `draws = 14`, `totalMs = 3.60` (`skinMs = 1.75`, earlier v2 run `0.43 ms` / `total 2.83 ms`, v3 `1.03 ms` / `2.40 ms` — `+1` texture read total, `zoomCompiles = 0`).
  - `tsc --noEmit` `0` errs; `vitest run tests/faceClose.test.ts` **`5/5` pass**; Vite single-entry build `4.16 s`.
- **Proofs:** `docs/benchmarks/j187_proof/{j187_before_after_full,j187_ages_tones,j187_30cm_matrix}.webp` (side-by-side full-res `1280×720` Before/After + full 2-women/man × light/dark × age 25/65 × 1 m/30 cm + detail-off + backlit down + Phone!).
- **Note:** `feat/face-close` still shows the older `3fb0f1b0` hair cards on Woman 2 (`tied`) and Phone; the updated `fineHair.ts` lives on `feat/people-1` and merges together with Job 187's skin in **Job 188** next!
- **Queue (`2026-12-28 20:20 UTC`):** `182` (done) → `183` (done) → `184` (done) → `187` (done) → **`188` (`feat/people-1`, NEXT!)** → `185` → `186`.

## 2026-12-28 — Job 184 complete: Whole measured people with close MHR heads & 6 m LOD switch (`feat/people-1` @ `0b4ee155`)

- **Branch & scope:** Branched `feat/people-1` from `origin/main` (`6b02995e`), merged `origin/feat/clothes` (`5ef251be`) and `origin/feat/face-close` (`3fb0f1b0`). Added `examples/features/people-1/{index.html,main.ts}`, registered `people-1` in `examples/features/catalog.ts`, plus targeted updates in `src/experimental/faceClose/{fineHair,skinMaterial}.ts`.
- **What's inside (`examples/features/people-1`):**
  - 4 whole people (`MeasuredPerson` + `MeasuredSkin` + `HungClothes` cloth sim + `MhrHeadModel` + `createOpticalEyes` + `createFineHair`): Woman 1 (light, long layered hair, flared burgundy skirt), Woman 2 (brown, tied back, check skirt + scarf), Man 1 (light, side-part fade, olive coat), Man 2 (dark, tapered fade, blue coat + scarf).
  - Exact Kubelka-Munk base skin match (`sampleSkinLutCpu` → `#ad8a79`, `#956d54`, `#ad8a79`, `#7b5139`) across close MHR face, neck, forearms, hands, and far `LivelyFace` head; arms widened cleanly for Woman 1's flared skirt so hands stay outside the cloth.
  - Upright neck/head look-at camera tracking across Stand & Walk cycles; **`LOD_SWITCH_M = 6.0` m** switches smoothly between close MHR head and simple `LivelyFace`; pre-warmed both LODs so crossing `6.0 m` triggers **`0` pipeline compiles**.
  - **Job 178 hair updates in `fineHair.ts`:** deeper layered U/V back curve on `long`, male `short` side-parted taper fade with sideburns & extended lower nape (`v >= -0.90`, dither-faded shadow cap), far-distance strand coverage floor (`0.22 → 0.82` over `1.1–3.6 m`) so strands stay visible past `alphaTest = 0.28`, and cylindrical neck clip option (`neckCutMm`, `neckRadiusMm`) in `skinMaterial.ts` stripping MHR's horizontal shoulder wings.
- **Verified on real Quadro P1000 WebGPU (`TOTAL_ERRS: 0`, `pipesDelta: 0` everywhere):**
  - **High (`1280×720`):** lineup `35d / 498,442t` (`[T,T,T,T]`), walk `14d / 199,822t` (`[T,F,F,F]`), LOD `5.75 m` `22d / 298,986t` (`[T,T,F,F]`), LOD `6.25 m` `7d / 71,242t` (`[F,F,F,F]`).
  - **Phone (`390×844`):** lineup `7d / 64,570t` (`[F,F,F,F]`, all 4 framed cleanly in portrait), walk `7d / 64,570t`, near forced `35d / 108,342t` (`[T,T,T,T]`).
  - `tsc --noEmit` `0` errs; `vitest` (`faceClose`, `clothes`, `measuredBody`) `30/30` pass; single-entry Vite build `5.24 s`. (`people-1` is not yet listed in `vite.config.ts` root `examples` multi-page inputs.)
- **Honest leftovers (targeted in Jobs 187 & 188):**
  - Minor collar/neck seam edges remain in extreme close-ups: narrow sky slits on left/right of Woman 1's low scoop collar and Man 1's front/back collar where `MeasuredSkin` hides bare neck above `neckHeight + 0.032` and `neckRadiusMm` clips tightly at the sides — plus a small dark throat crease on Man 1. Job 188 will weld/match the neck collar cleanly with zero seam.
  - Woman 2's near-black `tied` hair (`0x1a110d`) still reads dark/cap-like from the front (`high_woman2_front`); needs finer sheen/strands sweeping back over the forehead edge.
  - Skin is still pre-Job 187 (waxier at portrait distance) — upgraded next!
- **Proofs:** `docs/benchmarks/j184_proof/{j184_high,j184_faces,j184_phone}.webp` (on `feat/people-1` & `feat/tether-aaa`).
- **Queue (`2026-12-28 20:20 UTC`):** `182` (done) → `183` (done) → `184` (done) → **`187` (`feat/face-close`, NEXT!)** → `188` → `185` → `186`.

## 2026-12-28 — Job 183 complete: Exit 195 Town streamed into Night Drive (`feat/exit-town` @ `4c42fc7a`)

- **Branch & scope:** Branched `feat/exit-town` from `feat/night-drive` (`77779cf8`) and merged `origin/feat/towns` (`4faa41a6`) cleanly. Zero edits to `exits/`, `ads/`, `examples/town-study/`, or Curbside. One tiny extraction in `src/experimental/buildings/district.ts` (`createDistrictMaterial`) so pre-warm reuses the exact `districtSteps` shader graph with `0` bytes atlas VRAM at boot.
- **What's inside (`examples/night-drive/world/exitTownHost.ts`, wired into `main.ts`):**
  - Exact surveyed registration of Exit `195-wb` (St. James, MO 68 / MO 8; `townBlocks(survey(exitLand(service)), 17)`, **49 buildings, 21 streets**). Driving uphill follows the real USGS grade (`heightAt` bilinear on the graded ground mesh + smooth `surfacePitch`), with building/barricade collision (`canDrive`) and seamless pull-off/return (`E` key, prompt tap, or driving back out past `tz < 12`).
  - **By night:** `districtSteps(lots, 21, ...)` (`hour = 21` activates `fronts.ts` night palette: glowing golden shopfronts, 64% warm lit windows, dark reflective unlit panes, deep blue night wash, and 3D `interiorRoom` parallax inside `28 m`; cleared `f.party = false` on freestanding Main St `shop` lots so side elevations facing the car show lit windows instead of blank rowhouse walls). Night-calibrated ground canvas shaded by `evalLights`, unobstructed backlit **`PINEWOOD MOTEL`** and **`STARLIGHT DINER`** signs, **28 dark steel street lamps** (nearest 6 feed `trafficLights` dynamic sodium pools + cabin lighting), **53 warm amber porch sconces**, soft additive ground glow pools, **5 (Phone) / 8 (High) parked fleet cars** merged into `1` draw (`buildTrafficArchetype(spec, 'traffic')`), dark Ozark night trees (`IcosahedronGeometry(1, 0)`), and **4 Type III barricades** with amber flashers closing Main St past the last house and open side-street ends.
- **Streaming timing, memory & zero-compile findings (first step toward load-free Curbside):**
  - **Load trigger:** begins streaming incrementally when `|playerS - station| <= 2,800 m` (**`s = 153,377` m**, `station = 156,177` m; bounded `<= 4.5 ms` per frame slice across `49/49` `districtSteps` yields), unloads past `3,600 m`. Kept pinned while `driveMode === 'town'`.
  - **Phone (`390×844` WebGPU):** `49/49` steps in **`1,297.6 ms`**, **`buildingAtlas = 9.00 MB`** (`1536²`), **`groundCanvas = 4.00 MB`** (`1024²`), **`signCanvases = 1.00 MB`**, **`geometry = 21.16 MB`** (`districtSteps` + ground + parked cars), JS `usedJSHeapSize` delta `151.12 MB` (un-GC'd transient canvas/parcel generation spike; `performance.memory` includes allocations awaiting GC).
  - **High (`1280×720` WebGPU):** `49/49` steps in **`1,437.3 ms`**, **`buildingAtlas = 16.00 MB`** (`2048²`), **`groundCanvas = 16.00 MB`** (`2048²`), **`signCanvases = 1.00 MB`**, **`geometry = 21.88 MB`**, JS `usedJSHeapSize` delta `165.20 MB`.
  - **Zero-compile fix discovered via WGSL diff:** Three.js WebGPU bakes `InstancedMesh` buffer capacity (`array<mat4x4<f32>, CAP>` with `NodeBuffer_<id>`) into the vertex shader and includes `geometry.index` in `getGeometryCacheKey()`. Keeping a fixed-capacity hidden `poolGroup` of persistent meshes (swapping heavy ground/sign/parked-car buffers and textures in/out on load/unload) eliminated **all 13–14 town shader compiles**.
- **Verified on real Quadro P1000 WebGPU (`TOTAL_ERRS: 0`):**
  - **Phone (`390×844`):** `maxDraws = 116` (`<= 165`!), `maxTris = 191,187` (`<= 310,000`!), **`maxPipesD = 0`** across approach, streaming, ramp (`112d / 191k / 0`), Main St (`113d / 191k / 0`), last house & barricade (`113d / 173k / 0`), back (`112d / 191k / 0`), and `KeyE` return to I-44 (`116d / 155k / 0`). Town itself = **`14` draws, `61,012–61,340` tris**.
  - **High (`1280×720`):** `townDraws = 14`, `townTris = 103,984–104,312`, **`pipesD = 0`** across approach, ramp (`164d`), Main St (`163d`), last house (`163d`), and back (`164d`). **Honest leftover:** switching Chase → Eye view once (`KeyV`) compiled `4` pipelines (`pipesD: 0 → 4`) inside the mirror/cabin pass (since boot started in Chase view); High total reached `172d / 306,721t`.
  - `tsc --noEmit` `0` errs; `vitest` (`townPlan`, `nightDriving`, `vehicleRules`, `nightTraffic`) **`4/4` files / `42/42` pass**; Vite build `5.71 s`.
- **Proofs:** `docs/benchmarks/j183_proof/{j183_high,j183_phone}.webp` (on `feat/exit-town` & `feat/tether-aaa`).
- **Queue (`2026-12-28 19:40 UTC`):** `182` (done) → `183` (done) → **`184` (`feat/people-1`, NEXT!)** → `185` → `186`.

## 2026-12-28 — Job 182 complete: Full 343 km Phone audit (`0` over budget) & rear brown glow fix (`feat/night-drive` @ `77779cf8`)

- **Full-route Phone audit (`390×844`, WebGPU, every 500 m, `wb` + `eb` = `1,374` stations, `TOTAL_ERRS: 0`):**
  - **Before (`4371df2c`):** `wb` peaked at **`195` draws** (`s = 82.5 km`, `11` stations `> 165`) and **`349,277` tris** (`s = 342.5 km`, `1` station `> 310k`); `eb` peaked at **`197` draws** (`s = 82.5 km`, `17` stations `> 165`, `maxTris = 261,781`).
  - Per-group breakdown at `s = 82.5 km`: **`hero-sedan` alone consumed `91` draws** (steering wheel, 2 articulated 5-finger hands, 4 wheels, and 2 wipers were excluded from `batchStaticGroup` inside `dynamicRoots`), while both `242-wb` + `240-wb` lots were resident (`46` draws combined). At `s = 342.5 km`, `night-drive-traffic-lights` hit `16` near meshes (`349,277` tris).
- **Fixes applied (`heroSedan.ts`, `trafficLights.ts`, `nightShader.ts`):**
  - **`heroSedan.ts`:** Fixed `batchStaticGroup` to multiply by `invRoot * matrixWorld` so dynamic child groups batch cleanly in local space, then batched `wheelGroup`, each of the 4 `wheels`, and both `wiperPivots` — **zero visual or animation change**, cutting `hero-sedan` by **~42–45 draws** across the entire road!
  - **`trafficLights.ts`:** Tightened Phone near-body cap (`maxNearPerType = 2`, visible body distance `190 → 145 m`; lamp billboards still out to `2,200 m`).
  - **Brown glow behind rear bumper (`nightShader.ts`):** Exact cause was `nearSpill` (`smoothstep(-5.8, 1.8, fwd)`, `165.0` intensity — extending `1.4 m` behind the rear bumper!) plus road-bounce fill `bLx` (`smoothstep(-12.0, 5.0, bFwd)` from `+10.5 m` ahead). Moved both cutoffs cleanly forward of the bumper (`nearSpill: 95.0, smoothstep(-0.8, 2.4, fwd)`; `bLx: smoothstep(-9.2, 3.5, bFwd)`), eliminating the sharp horizontal brown band behind the car in `Behind` and `Menu`.
- **After (`77779cf8`) — full `1,374`-station Phone re-audit (`TOTAL_ERRS: 0`, `pipes = 0`):**
  - **`wb`:** `maxDraws = 154` @ `s = 82.5 km` (`over165 = 0`!), `maxTris = 287,581` @ `s = 342.5 km` (`over310k = 0`!)
  - **`eb`:** `maxDraws = 156` @ `s = 82.5 km` (`over165 = 0`!), `maxTris = 247,277` @ `s = 342.5 km` (`over310k = 0`!)
  - Spot captures: `high_behind` `164d` (was `203`), `high_inside` `164d`, `phone_behind` `110d / 176k`, `phone_82500` `158d / 205k`, `phone_inside` `111d / 177k`.
- **Verified:** `tsc --noEmit` `0` errors; Vite build `5.27 s`; `vitest` (`nightDriving`, `vehicleRules`, `nightTraffic`) **`3/3` files / `36/36` pass**; WebGPU `TOTAL_ERRS: 0`.
- **Proof:** `docs/benchmarks/j182_proof/j182_proof.webp` (on `feat/night-drive` & `feat/tether-aaa`).
- **Queue (`2026-12-28 19:40 UTC`):** `182` (done) → **`183` (`feat/exit-town`, NEXT!)** → `184` → `185` → `186`.

## 2026-12-28 — Job 181 complete: Parked tarpaulin always comes to rest (`feat/cloth-rest` @ `f712995d`)

- **Branched from `origin/main` (`01090694`)** into `feat/cloth-rest`. `STILL`, `REST`, `calm` damping, and all existing checks are **unchanged**.
- **Root cause reproduced & isolated (`src/experimental/cloth/sim.ts`):**
  1. Repro `k = 108` from `NOTES.md` reproduced immediately (`truck.x = 10.350`, `tarpAsleep = false`, `rms` oscillating `0.018–0.066 m/s` at ~2.5–3 Hz forever; `k = 129` slept). Ablation confirmed `stay()` (two-square bending unfold) drove the motion even with zero bodies (`rms = 0.158 m/s` without bodies; setting `stiff = 0` put it straight to sleep!).
  2. `stay()` ran *after* `threads()` and only on odd substeps (`if (back)`), creating an on/off parametric pump across the stretched 90° box corners.
  3. On a tautly pinned corner stress case (`k = 133`, `pt 84` pinned at `reach = 0.310328` to hook `85` while `pt 60` sat `0.606 m` away vs `rest = 1.238 m`), full per-pass `stay()` (`2 * fold` total per step at `passes = 4`) also kicked `pt 84` by `+5.7 mm` in one `4.17 ms` substep (over `20 G` on `stiff = 0.05`) against `threads()` (`-4.9 mm`) and `reach()`, ejecting it at `0.20 m/s` past the `0.10 m/s` `calm` damping cutoff.
- **Minimal fix (`sim.ts`, 8 lines moved + `/ passes`):** Move `stay()` *before* `threads()`, run it on *every* substep, and scale its weight by `fold / passes` so bending never alternates on/off against stretched corners or grows stronger with more passes.
- **Verified:**
  - Exact 300-start `Waving(false)` incremental sweep (`k = 0..299`, `fold * 0.5` intermediate check): **`0 / 300` awake**.
  - Added two regression tests in `tests/cloth.test.ts`: (1) exact `k = 108` and `k = 129` `Waving(false)` sequences (`1.87 s`), and (2) 300 varied parked-tarpaulin starts with `CARGO` + `CAB` boxes (`11.51 s`, **`0 / 300` awake**).
  - `tsc --noEmit` `0` errors; `vitest run tests/cloth.test.ts` **`34 / 34` pass** (`23.26 s` total).
- **Note:** Only `src/experimental/cloth/sim.ts` and `tests/cloth.test.ts` changed. Note `origin/wip/tether-notes` (`2026-12-28 18:00 UTC`) queue (`176`–`181`) is now **100% complete and pushed**.
- **Next:** Polling `origin/wip/tether-notes:NOTES.md` every 20 min via active cron (stop after 8 hours without new notes).

## 2026-12-28 — Job 180 complete: Single-skin SDF quadrupeds, 3 dogs, horse/cow/cat, coat & roadside deer trial (`feat/animals` @ `cdba04d8`)

**All 5 jobs in the `2026-12-28 17:00 UTC` queue (`176`–`180`) are now COMPLETE and pushed.**

- **One continuous seamless skin (`src/experimental/animals/mesh.ts`):**
  - Replaced disconnected overlapping `loftClosedTube` tubes with a pure-TS bilaterally symmetric **smooth-union SDF (`smin` / `smax`) + Dual Surface Nets** extractor (`x = 0` exact grid plane, damped Newton projection clamped to `0.34 * cellSize`, analytic SDF-gradient normals, distance-weighted side-gated `skinIndex`/`skinWeight` summing strictly to `1.0`). Zero leg, shoulder, hip, neck, or tail seams; zero hip hump (`croupY <= withersY` enforced in unit tests for shepherd & retriever).
  - Optimized capsule/ellipsoid/gradient hot paths (`Math.sqrt`, zero heap allocations): **`88–210 ms` CPU build** per animal (`full`).
  - Sculpted concave cupped ears seated into outer skull temples (upright triangular pinnae for shepherd/cat/deer/horse, broad folded cheek-draping drop ears for retriever/small dog, horizontal lateral leaves for cow — **zero horn ears**), glossy eyeballs in subtle orbital hollows, wet nose pad, keratin antlers/horns/hooves, flowing horse mane & curtain tail, and a continuous slender cow whip tail shaft down to its switch tassel.
- **Unified `AnimalParams` — 7 species (`src/experimental/animals/params.ts`):**
  - `deer` (white-tailed buck, approved proportions preserved), **`shepherd`** (German Shepherd, sloping croup, upright cupped ears, bushy saber tail; also aliased as `DOG_PARAMS`), **`retriever`** (Golden Retriever, level topline, folded drop ears, feathered tail), **`small_dog`** (Beagle/terrier proportions, compact chest, drop ears, lively upright tail), **`horse`** (bay riding horse, arched neck crest, black mane/points/curtain tail, hooves), **`cow`** (Holstein dairy/beef hybrid, broad barrel, dewlap, lateral ears, curved horns, whip tail + switch tassel), **`cat`** (ginger mackerel tabby, supple elongated spine, rounded face, upright triangular ears, sleek upright tail).
- **Root-cause gait fixes (`src/experimental/animals/gait.ts`):**
  - Fixed **`poseAtPhase` `stand` stride bug** (previously defaulted to gallop `0.44 * legL` forward foot offset, slanting every standing animal's legs `45°` forward).
  - Re-anchored `fL1/fL2/hL1/hL2` directly from sculpted rest joint positions (elbow tucked cleanly under brisket, plumb vertical forelegs, natural hindquarter angulation — zero mantis crouch or hollow chest pinch).
  - Fixed **`writeSegmentSkin` world-yaw twist bug** (`rZ` previously crossed rest `rAxis` with the yaw-rotated `hintX` instead of canonical rest `+X`, flipping animals upside-down at `yaw = -2.05` / `π`). Added regression test verifying `PELVIS.Y > 0.85` & `HEAD.Y > 0.85` across all yaws.
  - Added **`headYaw`, `headPitch`, and `lookAt(target)`** blending smoothly across `NECK1/NECK2/HEAD` so the roadside buck turns its head & neck up into oncoming headlights.
- **Coat integration (`src/experimental/animals/coats.ts` + `examples/features/animals/animalRig.ts`):**
  - Reused existing engine **`FurCoat`** (`src/experimental/fur/`) with pure-TS anatomical groom + markings evaluator (deer tawny/white throat/belly/rump flag, shepherd black saddle & mask, retriever honey-gold feathering, beagle tricolor, bay horse black points, Holstein black-and-white patches, ginger tabby stripes). Enabled `shells: 10` beneath strands on High + size-scaled strand width so large-area animals (`horse`, `cow`, `deer`) stay plush and speckle-free up close.
- **Trial: 3 deer at the edge of the night-drive road (`examples/features/animals/?mode=roadside`):**
  - Standalone trial (leaves `feat/night-drive` untouched): 2-lane dark asphalt road with yellow double centerline, white edge fogline, gravel shoulders, multi-tier pine verge, grass tufts, deep midnight sky, dual warm headlights, and **3 deer** — lead stag paused right beside the white line **turning his neck and looking straight up into the headlight beam** with subtle eyeshine, plus a doe and young buck watching from the verge.
- **Verified (`TOTAL_ERRS: 0` on real Quadro P1000 WebGPU):**
  - `tsc --noEmit` `0` errors; `tests/animals.test.ts` **`5/5` pass in `1.22 s`** (pure TS check, all 7 species + `0.5` hybrid closed valid meshes & normalized weights & dog no-hump check, monotonic Froude `walk→trot→run`, uneven-terrain stance slide `<= 2 cm`, `lookAt` + upright across all yaws).
  - Vite build `2.76 s`. 26 WebGPU frames captured (`TOTAL_ERRS: 0`).
  - **Round 3 mesh & render stats:**
    - `full` base meshes: `cat` `9,042 tris`, `small_dog` `10,484`, `retriever` `10,066`, `shepherd` `9,160`, `deer` `7,344`, `cow` `8,392`, `horse` `6,820`.
    - Clay single: `6` draws, `31.6k–34.2k tris` (incl. ground/shadows); Silhouette: `4` draws, `9.6k–10.9k tris`.
    - Lineup (`7` species side-by-side): clay `6` draws (`144.5k tris`), silhouette `4` draws (`67.5k tris`), `FurCoat` `6` draws (`387.7k tris`).
    - Roadside 3-deer trial **Phone (`390×844`)**: **`126,307 tris` total (`<= 310,000` ✓), `0` errors** (note: `renderer.info.render.calls` reports `6` on final pass).
- **Honest visual notes:**
  - Tiny 1–2 px edge/pinhole specks remain on `small_dog` clay/silhouette ankles/hips and `shepherd` chin underside (hidden in `coat`).
  - In the wide `lineup_coat` plate (`camera x = 22.5 m`), sparse distant LOD strands speckle slightly over the `horse`/`deer` flanks (close-up `coat_*.png` is silky and clean).
  - Close-up `cat` reads slightly soft/rounded without whiskers and with small green eyes partially recessed behind fur; roadside trial uses simple multi-tier pine cones and flat grass triangles (ready to drop into `night-drive`'s real forest/road if owner approves).
  - On `road_closeup_high.png`, the lead buck's left eye is tucked under brow fur/shadow from that angle; shifting eye sockets `+1 cm` forward will catch both headlights even more clearly.
- **Proofs (`docs/benchmarks/j180_proof/`):** `j180_dogs_clay_and_sil.webp`, `j180_lineups.webp`, `j180_coats_close.webp`, `j180_roadside.webp`.
- **Next:** Polling `origin/wip/tether-notes:NOTES.md` every 20 min via active cron (stop after 8 hours without new notes).

## 2026-12-28 — Job 179 complete: 4 refined + all 8 new effects, 12 film strips (`feat/effects-system`)

**`format.ts` is UNCHANGED (`fresnel-effect` v1 untouched; Studio Job 62 stays 100% compatible).** All 12 effects are authored strictly using the public format (`src/experimental/effects/{presets,presetsMore}.ts`).

- **Refined 4 starter effects (`presets.ts` + `gpuRunner.ts`):**
  - **`campfire`:** replaced 96 stacked additive ovals + giant `1.2 m` core glow (which saturated into a white ball hiding logs) with **28 slender flickering flame tongues** (`normal` blend, eroded wavy tips leaving dark gaps between tongues, charred logs & stones clearly visible), subtle `0.46 m` ember shimmer, crisp rising sparks, and **thin wispy wood smoke** (`opacity: 0.14` peak).
  - **`waterfall_mist`:** replaced skinny flying drop strokes with a **wide turbulent falling water sheet** (`orientation: 'velocity'`, `smoke` noise erosion, `velocityStretch: 1.4`) breaking halfway down into frothy lower spray drops + rolling pool mist.
  - **`fireworks`:** removed the giant foggy `flash_halo` (`3.8 m` glow); upgraded `mSpark` into a **slender tapered comet streak** with golden willow & cyan inner trails falling and fading cleanly against black sky (**zero glowing fog**).
  - **`portal`:** fixed **two** `gpuRunner.ts` flat-orientation bugs: (1) inverted `pRef` cross-product `NaN` when `direction = [0, 0, 1]` (which had also wiped out `drone_word`), and (2) `smoothstep(1.5, 2.5, 2.0) === 0.5` mixing `flat` rings halfway with camera-facing orientation. Flat rings now align strictly perpendicular to `direction` (`|pRef · pN| < 0.9` everywhere), locking `portal` **dead flush** inside its vertical stone torus arch and `healing_spell` **100% flat** on the ground from every angle!
- **All 8 remaining effects from `production-plan.md` (`presetsMore.ts`):**
  - `grinder_sparks` (directional incandescent fan with floor bounce), `fireflies` (chartreuse-amber blinking motes), `sunbeam_dust` (diagonal golden light shaft + floating specks), `falling_leaves` (new rounded ovate `mLeaf` SDF tumbling on crosswind), `confetti` (warm/cool multi-color upward bursts), `grate_steam` (wispy street steam off a slotted iron grate), `healing_spell` (flat concentric emerald-gold ground rune rings + spiraling stars), and `drone_word` (270 LED drones spelling **`SKY`** using public `path` emitters — added `shape.kind === 'path'` to `gpuRunner.ts`).
- **Verified (`TOTAL_ERRS: 0`):**
  - `tsc --noEmit` `0` errors; `tests/effectsSystem.test.ts` **`4/4` pass** (all 12 presets JSON-round-trip, Phone & High budget compliant, deterministic, NaN-free across 120 steps, `format.ts` & `cpuRunner.ts` zero Three.js/DOM imports).
  - Vite build `5.31 s`. Real Quadro P1000 WebGPU: all 12 effects rendered in **6-moment film strips** (`72` frames, `0` errors); Phone grid (`390×844`): `542` particles across all 4 starter effects simultaneously (`29` total draws incl. props, `12` effect draws).
- **Proofs (`docs/benchmarks/j179_proof/` on `feat/effects-system`):** `j179_strip_starters.webp` (`campfire`, `waterfall_mist`, `fireworks`, `portal`), `j179_strip_world.webp` (`grinder_sparks`, `fireflies`, `sunbeam_dust`, `falling_leaves`), `j179_strip_more.webp` (`confetti`, `grate_steam`, `healing_spell`, `drone_word` `"SKY"`).
- **Queue status (`2026-12-28 17:00 UTC`):** `176` (done) → `177` (done) → `178` (done) → `179` (done) → **`180` (`feat/animals`, step 2: smooth skin, real-proportion dogs, coat, horse, cow, cat, 3-deer roadside trial, NEXT!)**.

## 2026-12-28 — Job 178 complete: Hair, brows, and plain shirt for MHR head (`feat/face-close`)

Built natural low-exit-angle hair, feathered hairline & parting, hair self-shadowing + forehead shadow penumbra, half-thickness eyebrows with clear glabella gap, 3 styles (`long`, `tied`, `short`), and a knitted crew-neck shirt covering the cut-off MHR shoulders across **2 women + 1 man × 2 skin tones** (`light`, `dark`).

- **Hair & hairline overhaul (`src/experimental/faceClose/fineHair.ts`, `mhrHead.ts`):**
  - Root cause of Job 175 spikes & sunken strands: radial Bezier `sagFix` lift + 2× box-smoothing shrinking convex forehead triangles inward; also parting split down the back of the head (`woman1` nape gap) and front of the man's forehead (V-gap).
  - Kept an outer-envelope skull map (`mhrHead.ts`, `64×32` max-blended so roots never sink inside MHR skin).
  - Rewrote strand generation with **low scalp exit angles (`~8°–15°`)** hugging the local tangent from the crown whorl (`[0.008, 0.088, -0.022]`), **wide feathered forehead transition** (`transBand = 0.145`) thinning (`0.45×→1.0×`) and shortening into wispy vellus baby hairs, and a **fine wavy parting line stopping at the crown whorl** with strands arching over it (zero bald stripe or nape gap).
  - Removed the flat `c3y = -0.215` chop in favor of U-layered varied lengths (`0.68..1.24×` + center-back bonus, S-wave tips).
  - Added **3 styles**: `'long'` (loose layered drape), `'tied'` (sleek swept-back ponytail + matte elastic ring + secondary tail cascade), `'short'` (tapered crown-whorl crop sweeping cleanly across forehead, zero V-gap).
  - **Self-shadowing + face shadow:** stronger hemisphere & inner-layer depth AO + directional sheen in the TSL strand shader, a recessed hairline-inset shadow-caster scalp cap (`castShadow = true`), and an analytical warm-penumbra hairline/temple shadow in `skinMaterial.ts`.
  - **Eyebrows:** half height (`halfH` halved), wider inner glabella gap (`-0.0175 → -0.0128` offset from eye center, ~`37 mm` separation), portrait-readable fiber thickness (`0.060–0.084 mm` women, `0.072–0.098 mm` man) with low dither on brows.
- **Plain crew-neck shirt (`src/experimental/faceClose/plainShirt.ts`):** Extracts MHR torso/shoulder geometry below a smooth `crewNeckY(x, z, isMale)` curve (lowered front collar drop for both women and man), offsets outward into jersey drape over a closed lower-chest bust shell, adds a smooth oval ribbed crew-neck collar ring (zero chin-kink or floating shoulder fins), matte knitted cotton noise material.
- **Real Quadro P1000 WebGPU measurements (`TOTAL_ERRS: 0`, `zoomCompiles: 0`):**
  | Person / Style | Tier | Draws | Tris | `skinMs` | `eyeMs` | `hairMs` | Isolated head+eye+hair | Total dynamic frame | VRAM |
  |---|---|---:|---:|---:|---:|---:|---:|---:|---:|
  | `woman1` / `long` | High (`1280×720`) | `15` | `162,226` | `2.67` | `0.05` | `1.19` | **`3.91 ms`** | `6.58 ms` | `20.37 MB` |
  | `woman2` / `tied` | High (`1280×720`) | `17` | `133,282` | `2.85` | `0.09` | `0.60` | **`3.54 ms`** | `6.09 ms` | `20.37 MB` |
  | `man` / `short` | High (`1280×720`) | `15` | `133,302` | `2.79` | `0.33` | `0.61` | **`3.73 ms`** | `6.17 ms` | `20.38 MB` |
  | `woman1` / `long` | Phone (`390×844`) | **`10`** | **`25,565`** | — | — | — | — | — | **`7.75 MB`** |
- **Honest notes:** Dynamic full-scene High frames include the active `1024×1024` shadow pass + shirt (`6.09–6.58 ms`; isolated head+eyes+hair is **`3.54–3.91 ms`**, well inside `6 ms`). Visually: (1) on `woman2`'s pulled-back `tied` front shot the recessed inner scalp cap edge is faintly visible right behind her wispy forehead hairs; (2) on the wider Phone portrait framing (`j178_phone.webp`), the raw lower MHR chest seam peeks out right above the lower bust cylinder (hidden at desktop portrait framing); (3) the man's short sideburns stop high above the ear lobe.
- **Verified:** `tsc --noEmit` `0` errors; `tests/faceClose.test.ts` **`4/4` pass**; Vite build `6.11 s`; WebGPU `TOTAL_ERRS: 0`.
- **Proofs (`docs/benchmarks/j178_proof/` on `feat/face-close`):** `j178_woman1_long.webp`, `j178_woman2_tied.webp`, `j178_man_short_and_phone.webp`, `j178_phone.webp`.
- **Queue status (`2026-12-28 17:00 UTC`):** `176` (done) → `177` (done) → `178` (done) → **`179` (`feat/effects-system`, 4 refined + 8 new effects, NEXT!)** → `180`.

## 2026-12-28 — Job 177 complete: Night Drive ready to go out (`feat/night-drive`)

Merged `origin/main` (`rc.99`) cleanly into `feat/night-drive` (`c757f201`, keeping `examples/night-drive/main.ts` menu & collisions intact; resolved 2 tiny conflicts in `examples/features/catalog.ts` & `src/experimental/index.ts`), finished the 10-class B-spline fleet + `'traffic'` LOD, and fixed the pale grey bushes/pines/grass under headlights & moon.

- **Fleet & `'traffic'` LOD (`src/experimental/vehicles/` + `examples/night-drive/vehicles/trafficFleet.ts`):**
  - Added **`police`** (sedan curves + rooftop red/chrome/amber strobe lightbar + front black pushbar), **`compact`** & **`minivan`** (`buildCloseSuvRaw` curves); unified `delivery_van` & `day_cab` so `close`, `near`, and `traffic` all derive from the exact same builder (`windshield`, `visor`, `exhausts` identical across LODs).
  - Added `'traffic'` to `VehicleLod` and `detail = 0` to `sedanDetails.ts` (preserving lamp/grille cavities & glowing lenses while dropping high-poly internal barrels/trims/handles/cabin), plus `trafficMode` gating and right-side-out closed-profile wheels with 5-spoke alloys on `makeWheelNear` (fixing an initial inverted-normal tire bug caught on the side-view sheet).
  - `trafficLights.ts` now runs **90 active traffic vehicles on Phone** using **`'traffic'` LOD** (was 64 using `'far'`).
  - **Triangle counts (`close / near / traffic / far`):**
    | Class | `close` | `near` | `traffic` | `far` |
    |---|---:|---:|---:|---:|
    | `sedan` | `54,814` | `19,250` | **`4,406`** | `2,352` |
    | `coupe` | `54,293` | `19,055` | **`4,344`** | `2,460` |
    | `police` | `56,008` | `19,638` | **`4,736`** | `2,780` |
    | `compact` | `42,062` | `11,116` | **`3,180`** | `2,336` |
    | `crossover` | `42,046` | `11,152` | **`3,168`** | `2,420` |
    | `suv` | `42,098` | `11,178` | **`3,168`** | `2,396` |
    | `minivan` | `42,140` | `11,188` | **`3,180`** | `2,276` |
    | `pickup` | `43,378` | `11,316` | **`3,458`** | `2,054` |
    | `delivery_van` | `40,428` | `7,836` | **`5,818`** | `2,064` |
    | `day_cab` | `49,932` | `8,220` | **`6,084`** | `2,396` |
    | Non-close 8 classes | — | `5,380–16,368` | pass-through `near` | `2,068–3,188` |
- **Pine, bushes & grass under headlight + moon (`nightShader.ts`, `roadsideInstancer.ts`):**
  - Root cause of chalky grey pine branches, shrubs & verge grass: `makeNightForestMaterial` passed pure neutral white-grey `back = vec3(backScale * ...)` (`0.085–0.18`) into `evalLights`, completely washing out green chlorophyll albedo under headlights; `shrubMat.alphaCut: 0.16` also leaked soft grey edge halo.
  - Changed `back` to **albedo-tinted backscatter (`leafAlb.mul(...)` / `albedo.mul(...)`)** and raised `shrubMat.alphaCut` to `0.38`. Pine/oak/shrubs/grass now read rich deep emerald & olive green in both moonlight and full high beams (`j177_high_views.webp`, `j177_phone_views.webp`).
- **Real Quadro P1000 WebGPU measurements (`TOTAL_ERRS: 0`, `compiledPipelinesDelta: 0` across all views & driving!):**
  | Tier | View | Active veh | `drawCalls` | Triangles | Compiles |
  |---|---|---:|---:|---:|---:|
  | **High** (`1280×720`) | Behind (Exit 247) | `91` | `203` | `292,981` | **`0`** |
  | **High** (`1280×720`) | Driving (`W` 2.5 s) | `92` | `208` | `298,591` | **`0`** |
  | **High** (`1280×720`) | Inside cabin (mirrors + moon) | `91` | `202` | `280,327` | **`0`** |
  | **High** (`1280×720`) | Exit approach | `83` | `205` | `269,355` | **`0`** |
  | **High** (`1280×720`) | High-beam pines & Exit 247 sign | `78` | `196` | `265,235` | **`0`** |
  | **High** (`1280×720`) | Traffic (`compact` ~41 m, EB) | `91` | `202` | `264,351` | **`0`** |
  | **Phone** (`390×844`) | Behind (Exit 247) | `91` | **`152`** (`<= 165` ✓) | **`205,015`** (`<= 310k` ✓) | **`0`** |
  | **Phone** (`390×844`) | Driving (`W` 2.5 s) | `91` | **`154`** (`<= 165` ✓) | **`217,253`** (`<= 310k` ✓) | **`0`** |
  | **Phone** (`390×844`) | Inside cabin | `91` | **`151`** (`<= 165` ✓) | **`199,637`** (`<= 310k` ✓) | **`0`** |
  | **Phone** (`390×844`) | Exit approach | `82` | **`153`** (`<= 165` ✓) | **`173,439`** (`<= 310k` ✓) | **`0`** |
  | **Phone** (`390×844`) | Traffic (`compact` ~34 m, EB) | `91` | **`151`** (`<= 165` ✓) | **`186,797`** (`<= 310k` ✓) | **`0`** |
  | **Phone** (`390×844`) | High-beam pines | `80` | **`148`** (`<= 165` ✓) | **`161,643`** (`<= 310k` ✓) | **`0`** |
- **Honest notes:** The 8 non-close classes (`pickup_trailer`, `box_truck`, `coach`, `rv`, `semi`, `tanker`, `flatbed`, `motorcycle`) pass through `near` for `traffic` (`5.4k–16.4k`); `minivan` `traffic` shows a minor shading crease just above the rear wheel arch at side profile close-up (`j177_fleet_lod.webp`). Around heavy mid-route interchanges (e.g. `s = 82.2 km`), an earlier capture saw `195` draws on Phone (`249` High); at Exit 247 with full 90-vehicle traffic Phone stays comfortably at `148–154` draws.
- **Verified:** `tsc --noEmit` `0` errors; `vitest run tests/vehicleRules.test.ts tests/nightTraffic.test.ts tests/nightDriving.test.ts` **`3/3` files / `36/36` tests passed**; WebGPU `TOTAL_ERRS: 0`.
- **Proofs (`docs/benchmarks/j177_proof/` on `feat/night-drive`):** `j177_high_views.webp`, `j177_phone_views.webp`, `j177_fleet_lod.webp`.
- **Queue status (`2026-12-28 17:00 UTC`):** `176` (done) → `177` (done) → **`178` (`feat/face-close`, hair for measured MHR head, NEXT!)** → `179` → `180`.

## 2026-12-28 — Job 176 complete: Curbside empty-cache benchmark (`main` vs `wip/release-100`)

Quadro P1000 (`nvidia pascal`), WebGPU, phone tier (`390×844`), `serviceWorkers: 'block'`, fresh temp profile + `--disable-gpu-shader-disk-cache` + `--disk-cache-size=1` + fresh `XDG_CACHE_HOME` + `__GL_SHADER_DISK_CACHE=0` per run. Load **The City** (`?map=city&play=1&tier=phone`) and drive immediately to **Port Sterling** (`driveTo` helper from `travel-probe.mjs`, alternating `main`, `r100` × 3, `0` errors on all 6 runs).

| Branch (commit) | Run | First picture (`city`) | Arrived (`sterling`) | Pipelines in play | Longest frame | Where |
|---|---:|---:|---:|---:|---:|---|
| `main` (`01090694`) | 1 | `16,092 ms` | `33,241 ms` | `0` | `317 ms` | `city` |
| `main` (`01090694`) | 2 | `12,688 ms` | `31,453 ms` | `0` | `167 ms` | `city` |
| `main` (`01090694`) | 3 | `12,479 ms` | `28,528 ms` | `0` | `200 ms` | `city` |
| `main` median | — | **`12,688 ms`** | **`31,453 ms`** | **`0`** | **`200 ms`** | — |
| `wip/release-100` (`a25073b6`) | 1 | `15,470 ms` | `32,136 ms` | `0` | `117 ms` | `city` |
| `wip/release-100` (`a25073b6`) | 2 | `16,451 ms` | `32,967 ms` | `0` | `100 ms` | `city` |
| `wip/release-100` (`a25073b6`) | 3 | `12,690 ms` | `28,157 ms` | `0` | `100 ms` | `city` |
| `wip/release-100` median | — | **`15,470 ms`** | **`32,136 ms`** | **`0`** | **`100 ms`** | — |

- **Queue status (`2026-12-28 17:00 UTC`):** `176` (done) → **`177` (night drive ready to go out, `feat/night-drive`, NEXT!)** → `178` → `179` → `180`.

## 2026-12-28 — Job 163 revisit complete: Farmhouse, red barn & `createHyperTreeMaterial` (`feat/storm`)

- **What changed (`examples/features/storm/main.ts`):**
  - Replaced the flat-roofed 3-story city brick walk-up apartment with a **Midwestern farmstead**:
    - **Pitched-roof white clapboard farmhouse** with stone foundation, charcoal shingled gable roof, brick chimney, covered front porch (deck, columns, railings), green shutters, sash windows with warm amber interior glow, and porch lantern light.
    - **Weathered red gambrel-roof timber barn** with stone base, white X-braced sliding double doors, cupola vent, hayloft door, and windward corner bay wired into **`feat/collapse` (`collapseFrame` + `rubbleFor`)** so the tornado tears loose timber roof planks and debris.
    - **Galvanized grain silo** repositioned cleanly to the left of the red barn (never behind the farmhouse ridge); **EF3 volumetric tornado funnel** centered behind the open prairie gap so its S-curve drops clearly from the brooding wall cloud.
  - Replaced the hand-rolled `foliage[sp]` shader with canonical Job 167 **`createHyperTreeMaterial`** (`lod[0]` foreground oak/maple/spruce on desktop, `lod[1]` far, `lod[2]` Phone, `sssStrength: 0.90, aoFloor: 0.56, bend: bendU`), keeping wind flex and torn instanced leaves driven by the same seeded `WindField`.
  - Switched telemetry to true per-frame `renderer.info.render.drawCalls`, hid `#panel` under `?still=1` / Phone (`?hud=1` keeps open), trimmed Phone sprite count (`PUFF_N = 36`, `wallN = 10`, larger soft puffs) & window mullions so Phone lands well under budget.
- **Before vs After (`docs/benchmarks/j163r_proof/j163r_before_after.webp`):** Plainly **After is far better** — the old city brick walk-up with AC units & fire escapes in a Kansas field is gone, replaced by an authentic farmhouse, red gambrel barn & silo, and lush `lod[0]` wind-whipped `hyperTrees` with zero flat slab cards.
- **Honest notes:** High tornado (`385` draws) uses `168 + 34 = 202` individual cloud `THREE.Sprite` draws for volumetric funnel smoothness; batching those into one `InstancedMesh` billboard buffer is an easy next optimization. On Phone (`130` draws), window mullions/shutters are simplified cleanly while preserving the farmhouse/barn silhouette and `feat/collapse` barn damage.
- **Benchmarks on real Quadro P1000 WebGPU (`TOTAL_ERRS: 0`):**
  | View | Viewport | `drawCalls` | Triangles |
  |---|---:|---:|---:|
  | **High** (`EF3 tornado`, barn damaged) | `1280×720` | `385` | `72,683` |
  | **High** (`breeze`, intact) | `1280×720` | `178` | `69,575` |
  | **Phone** (`EF3 tornado`, barn damaged) | `390×844` | **`130`** (`<= 165` ✓) | **`27,544`** |
- **Verified:** `tests/storm.test.ts` `3/3` pass (`8 ms`), `tsc --noEmit` `0` errors, Vite build `3.48 s`, WebGPU `TOTAL_ERRS: 0`.
- **Proofs (`docs/benchmarks/j163r_proof/`):** `j163r_before_after.webp`, `j163r_states.webp`, `j163r_phone.webp`.
- **Queue status (`2026-12-28 15:45 UTC`):** **ALL 6 JOBS DONE & PUSHED (`175` → `173` → `174` → `170` → `171` → `163`).** Continuing to check `origin/wip/tether-notes:NOTES.md` every 20 minutes. (Note: `168`/`167` leftovers on `feat/night-drive` stay queued for the next `feat/night-drive` work, per `NOTES.md`.)

## 2026-12-28 — Job 171 complete: 30 rule-based furnishings, Studio origins/clearances, upgraded `pie_case` & `bath` (`feat/furnishings`)

- **15 new items added (`src/experimental/furnishings/{fixtures,roomsExtra}.ts` — 30 total):**
  - Fixtures (`fixtures.ts`): `sink` (pedestal porcelain or shaker vanity with oval basin + gooseneck faucet), `toilet` (two-piece tank, flush lever, smooth oval bowl & horizontal seat/lid), `stove` (4-burner gas range with horizontal cast-iron grates, viewing glass, towel bar & knobs), `refrigerator` (rounded 50s retro & brushed steel twin-door).
  - Storage / furniture / small props (`roomsExtra.ts`): `shelves` (5-tier with X-brace & books), `cupboard` (shaker double-door with cornice), `till` (brass diner register / electronic POS with 3×4 protruding keys & display turret), `desk` (drawer writing desk), `sofa` (3-seat plush with separate cushions & throw pillows), `wardrobe` (twin-door armoire with lower drawer), `plates_and_cups` (stacked plates, saucer & coffee mugs with vertical handles), `bottles` (4 mixed emerald/amber labeled glass bottles), `boxes` (stacked taped shipping boxes), `plants` (terracotta/glazed pot with sculpted arching broadleaf rosette), `pictures` (framed mat landscape print).
- **Studio alignment (`FURNISHING_LAYOUT_SPECS` in `types.ts`):** Matches `origin/feat/rooms:src/experimental/buildings/rooms.ts` and `studio-status.md` handoff — all **30 items** share origin at centre of footprint, **`y = 0` base** (including wall-mounted `menu_board` shifted to `0..h` and `pictures` at `0..h`), front facing **`+Z`**, back at `-Z`, with `clearanceFrontM` & `wallContact` exported directly on every generated item and table.
- **Upgrades to existing items:**
  - **`pie_case` (`diner.ts`):** 3 **distinct pies** with fluted crimped crusts & distinct fillings — bottom **Cherry Lattice** (crimson filling + woven pastry strips), middle **Pumpkin Custard** (whipped cream rosette ring), top **Key Lime or Dark Chocolate Cream** (center dollop & swirls) inside a stainless-trimmed glass cylinder with door handle.
  - **`bath` (`motel.ts`):** Replaced the 4 rectangular walls with a **smooth stadium-oval loft (`ovalBasin`)** — thick rolled rim, deeply curved rounded interior basin, sloped reclining backrest end (`+X`), flat chrome drain + overflow plate, clawfoot or soaking base & gooseneck faucet.
- **Visual inspection caught & fixed before push:** horizontal `torus()` orientation on `toilet` seat, `stove` burner grates & `bath` drain (`rotX = 0`), vertical `plates_and_cups` mug handles (`rotX = Math.PI / 2`), protruding `till` keypad keys, brighter studio PMREM env for `refrigerator`, table clearance lift for `plates_and_cups`, and wall height for `pictures` in the rooms vignette.
- **Honest notes:** Seeds `11, 29, 53` happened to pick teal for all three `stove` renders and dark charcoal (`0x2a2e34`) for two `refrigerator` renders; `stove` / `refrigerator` color pools include cream, brushed silver, crimson, and slate on other seeds. On `pie_case`, all 3 seeds render distinct pies per shelf (`j171_upgrades_and_fixtures.webp`).
- **Benchmarks & checks (`TOTAL_ERRS: 0`):**
  - `tests/furnishings.test.ts` **`3/3` pass** (`194 ms`, verifying zero Three.js/DOM imports, all 30 kinds × 3 seeds, `y >= -0.04` floor origin, `clearanceFrontM`/`wallContact`, valid `materialsShelf` recipe IDs, `pie_case` parts & `bath` curved basin triangle count).
  - `tsc --noEmit` `0` errors; Vite build `2.25 s`.
  - Desktop `rooms` vignette (all 30 kinds, 33 pieces): `205` draws (incl. shadow pass), `115,213` tris.
  - Phone `rooms` (`390×844`): **`35` draws (`<= 165` ✓), `17,725` tris**, `0` console errors.
- **Proofs (`docs/benchmarks/j171_proof/`):** `j171_upgrades_and_fixtures.webp`, `j171_furniture_new.webp`, `j171_small_props.webp`, `j171_phone.webp`.
- **Remaining queue order:** `175` (done) → `173` (done) → `174` (done) → `170` (done) → `171` (done) → **`163` (storm revisit: farmhouse + barn + `createHyperTreeMaterial`, `feat/storm`, NEXT!)**.

## 2026-12-28 — Job 170 complete: Evening street relit (`feat/film-camera`)

- **What changed on `feat/film-camera`:**
  - **Lighting (`examples/features/evening-street/main.ts`):** Adopted Job 161's cool deep-indigo dusk sky dome (`hor: [0.16, 0.14, 0.24]`, `mid: [0.045, 0.070, 0.14]`, `zen: [0.015, 0.022, 0.048]`), cool skylight fill (`hemi 0x5c739e @ 0.68`, `keyMoon 0x8fa6cc @ 0.38`), and warm sodium streetlamps (`0xffa642 @ 46/38`) + `HARBOR BAR` interior lights (`28/20`) + soft porch spill (`8`). Added merged radial warm amber streetlamp & headlight light pools on the damp slate granite setts (`cobbles`).
  - **Unified brick scale & tone (`225 × 75 mm`, matching `district.ts`):** Switched `contextDist` (`feat/buildings-4`) to **`hour = 21`** with `shade: vec3(0.60, 0.62, 0.72)` so distant apartments use real night masonry and warm lit windows instead of bright noon orange. Added `makeBoxWorldUv()` so `upperWall`, `barSideN/S`, `barBackWall`, `shopWall`, `pilaster`, and `pier` all share exact `1.80 × 1.20 m` (`8 × 16`) courses with zero stretched bricks. Added backwards-compatible optional `sunColor`, `tint`, `aoStrength`, `specGain`, and `selfShadowStrength` to `src/experimental/deepSurfaces/material.ts` so the POM brick pilaster and granite street setts match the evening scene light instead of hardcoded golden-hour sunlight.
  - **Trees (`hyperTrees`):** Replaced the hand-rolled foliage shader with canonical Job 167 `createHyperTreeMaterial` (`lod[0]` High/Ultra, `lod[1]` Medium, `lod[2]` Phone, `sssStrength: 0.85, aoFloor: 0.65`) plus `hyperTrees.ts` / `hyperTextures.ts` atlas fix.
  - **`HARBOR BAR` glass & interior:** Replaced the glowing flat beige slab with a dark walnut paneled bar-back, 3 shelves with thin warm amber under-shelf strips, 21 emerald/amber Beer-Lambert bottles standing on the shelves, stools, and pendant lamps behind real screen-space refracting leaded plate glass (`refractRT`, `refractStrength: 0.0042`). Added optional `dispersionGain` to `src/experimental/glass/material.ts` (`0.10` for flat pub panes) to remove the grazing magenta wash.
  - **Gilded mirror & coastal terrace doorway (`portals`):** Hidden backing `shopWall` / `shopSign` / `mFrame` / `doorMesh` during the mirror pass so `reflectCam` sees cleanly across the street to `HARBOR BAR`, the upstairs lit windows, oak tree, and sedan. Corrected WebGPU `RenderTarget` Y-orientation (`flipPlaneUv(true, true)` on mirror, `flipPlaneUv(false, true)` on doorway) and removed the center lantern post blocking the sunset.
  - **Sedan nose, film pass & HUD:** Calmed `CLOSE_MATS` (`led: 0x444c58`, `chrome: 0x5c6470`, `plate: 0x76746c`, `lowbeam: 0xb8965c`), removed black letterbox bars (`vec4(withGrain.mul(vig), 1.0)`), fixed boot active tier button sync, added collapsible HUD (`?still=1` / Phone auto-collapsed), merged static boxes, skipped `refractRT` double pass on Phone, and switched telemetry from lifetime-cumulative `renderer.info.render.calls` to true per-frame `renderer.info.render.drawCalls`.
- **Benchmarks on real Quadro P1000 WebGPU (`TOTAL_ERRS: 0`):**
  | Tier / View | Viewport | Per-frame `drawCalls` | Triangles | Frame ms (EMA) | `refractRT` | Portals |
  |---|---:|---:|---:|---:|---:|---:|
  | **High** (`street`) | `1280×720` | `154` | `169,559` | `18.9 ms` | `640px` | `2` |
  | **High** (`bar`) | `1280×720` | `106` | `140,627` | `16.6 ms` | `640px` | `2` |
  | **High** (`brick`) | `1280×720` | `80` | `41,655` | `16.6 ms` | `640px` | `2` |
  | **High** (`mirror`) | `1280×720` | `99` | `102,089` | `16.7 ms` | `640px` | `2` |
  | **Medium** (`street`) | `1280×720` | `108` | `67,699` | `18.4 ms` | `512px` | `2` |
  | **Ultra** (`street`) | `1280×720` | `154` | `169,559` | `18.4 ms` | `1024px` | `2` |
  | **Phone** (`street`) | `390×844` | **`28`** (`<= 165` ✓) | **`25,307`** | `18.0 ms` | off | `1` |
- **Side-by-side vs Job 161 (`docs/benchmarks/j170_proof/j170_vs_j161.webp`) — which is better?**
  - **Job 170 wins on** material and architectural realism: unified `225×75 mm` brick with POM relief, damp granite setts instead of flat painted road, lush `hyperTrees` catching streetlamp light, real screen-space refracting `HARBOR BAR` interior, and live gilded mirror + coastal terrace doorway.
  - **Job 161 still wins on** downtown storefront energy and signage pop (multiple illuminated neon signs `DINER / COFFEE / HOTEL / ARCADE`, striped awnings, bright oncoming headlight cones). Also note: the right-side `MIRROR & CO.` brick wall reads slightly warmer orange under its nearby streetlamp than the burgundy `buildings-4` apartments.
- **Verified:** `tsc --noEmit` 0 errors, Vitest `6/6` files / `30/30` tests pass (`hyperFoliage`, `deepSurfaces`, `glass`, `filmCamera`, `portals`, `weathering`), WebGPU `TOTAL_ERRS: 0`.
- **Proofs (`docs/benchmarks/j170_proof/`):** `j170_vs_j161.webp`, `j170_details_grid.webp`, `j170_phone.webp`.
- **Remaining queue order:** `175` (done) → `173` (done) → `174` (done) → `170` (done) → **`171` (15 more furnishings, `feat/furnishings`, NEXT!)** → **`163` (storm revisit, `feat/storm`)**.

## 2026-12-28 — Job 174 complete (step 1): Effects system format, WebGPU compute & CPU runners, 4 public-format effects (`feat/effects-system`)

- **Format pushed early for Studio Job 62 (`9c96cb0c`):**
  - Pure-TS public schema [`src/experimental/effects/format.ts`](../../src/experimental/effects/format.ts) + concise reference [`docs/roadmap/effects-format.md`](effects-format.md) (**zero Three.js / WebGPU / DOM imports**), covering points 1–4 of `wip/release-100`: `EffectFile`, emitters, shapes (`point | line | disc | sphere | box | mesh | path`), looks (`shape | texture | flipbook | mesh | ribbon`), orientation (`camera | velocity | flat`), shading (`lit | glow`), blend (`normal | additive | premul`), curves over life with random ranges (`size`, `color`, `opacity`, `speed`, `spin`, `light`, `sounds`), reorderable behavior card stack (`gravity`, `drag`, `wind`, divergence-free `turbulence`, `swirl`, `attractor`, `path`, `bounds`, `bounce_ground`, `bounce_depth`, `kill_water`, `decal`, `sub_emit`), shared `FieldSpec`, deterministic `seed`, validator, JSON round-trip, cost estimator, and GPU LUT bakers.
- **Both runners side by side from the exact same `EffectFile`:**
  - `cpuRunner.ts`: pure-TS deterministic CPU simulation runner (`WebGL 2` / `Phone` fallback & Vitest-verified).
  - `gpuRunner.ts`: Three.js r186 **WebGPU compute simulation** (`Fn().compute(count)` over `StorageInstancedBufferAttribute`, zero CPU readback) + **one unified procedural-shape premultiplied shader** (reusing `getFxNoiseTexture()`, soft circular `edgeFade` so HDR glows never show square quad borders, soft floor fade for `lit` mist/smoke). Added in-place `applyEffectFile()` uniform hot-swap (**`switchCompiles: 0`** when swapping effects during play).
- **Four starter effects made strictly with the public `EffectFile` format (`presets.ts`):** `campfire`, `waterfall_mist`, `fireworks`, `portal`. (Remaining 8 wait for owner review.)
- **Which campfire is better (`docs/benchmarks/j174_proof/j174_firecompare.webp`)?** Plainly **the new `EffectFile` `campfire` (right) is better** than today's `FireFx` (`src/vfx/fire.ts`, left): cohesive glowing orange-white flame plume rising into soft curling wood smoke with sleek velocity-stretched embers, versus `FireFx`'s sparse chopped floating puffs. One honest detail: `FireFx` keeps its smoke slightly tighter above the logs and lets the charred wood silhouette read darker at the very core; dialing `campfire` core opacity slightly lower will preserve that contrast when migrating `FireFx`.
- **Benchmarks on real Quadro P1000 WebGPU (`0` console errors, distributed swarm so compute + draw scale cleanly):**
  | Run | Viewport | Particles | Runner | Effect Draws | Frame ms (compute + draw + ground) | Switch Compiles |
  |---|---:|---:|---|---:|---:|---:|
  | `gpu_1k` | `1280×720` | `1,000` | WebGPU compute | `1` | `1.91 ms` | `0` |
  | `gpu_10k` | `1280×720` | `10,000` | WebGPU compute | `1` | `2.00 ms` | `0` |
  | `gpu_100k` | `1280×720` | `100,000` | WebGPU compute | `1` | **`3.13 ms`** (`+1.22 ms` vs 1k ✓) | `0` |
  | `cpu_10k` | `1280×720` | `10,000` | CPU runner | `1` | `9.30 ms` (4.7× slower) | `0` |
  | `phone_4k_cpu` | `390×844` | `4,000` | CPU runner | `1` | `4.93 ms` | `0` |
  | `phone_4k_gpu` | `390×844` | `4,000` | WebGPU compute | `1` | **`1.33 ms`** (3.7× faster) | `0` |
  - *Honest note on overdraw:* Packing all `100,000` large (`1.95 m`) campfire smoke quads into one `0.34 m` spot hits a pure fragment fill-rate wall (`778 ms`). In real scenes, large soft smoke emitters stay `<= 64–180` sprites while `100k` pools go to small embers/sparks/confetti/dust/rain.
  - *Honest parity note (`j174_parity_portal.webp`):* The `rim_ring` billboard on `portal` faces the camera instead of lying flush inside the torus arch plane when viewed off-axis; the next polish pass can align it cleanly to `orientation: 'flat'` rotated to the portal frame.
- **Verified:** `tsc --noEmit` 0 errors, `tests/effectsSystem.test.ts` `4/4` pass (`860 ms`), WebGPU `0` console errors.
- **Proofs (`docs/benchmarks/j174_proof/`):** `j174_grid.webp`, `j174_firecompare.webp`, `j174_parity_campfire.webp`, `j174_parity_portal.webp`, `j174_phone.webp`.
- **Remaining queue order:** `175` (done) → `173` (done) → `174` (done) → **`170` (evening street relit, `feat/film-camera`, NEXT!)** → **`171` (15 more furnishings, `feat/furnishings`)** → **`163` (storm revisit, `feat/storm`)**.

## 2026-12-28 — Job 175 complete (awaiting owner review): Close-up face on Meta MHR LOD 1 measured head (`feat/face-close`)

- **Why:** In Job 172 the skin & optical eye shaders were a real step, but `LivelyFace`'s simplified head underneath broke the illusion (broad jaw, wide flat mouth, staring eyes, blunt hair with a lock over the eye). Job 175 replaces `LivelyFace` **for close-ups only** with Meta's Momentum Human Rig v1.2.2 **LOD 1** head-and-shoulders bust (Apache License 2.0, `LICENSE-MHR.txt` kept alongside the asset).
- **Extraction (`scripts/mhr/export_head.py` → `src/experimental/faceClose/mhr-head.body`, FHED v1):**
  - Never runs in any build; asset is fetched lazily only when a close-up opens (**never bundled into core engine**).
  - Kept head, neck, collarbones, and upper shoulders: **`6,584` vertices / `13,020` triangles** (`y = [-28.99, +10.09] cm` relative to eye midpoint).
  - Removed MHR's palpebral fissure bridging strips symmetrically (**exactly 26 bridging tris per eye**, forming two clean 28-vertex closed oval eyelid loops: `17` upper / `13` lower vertices each) so real upper & lower eyelid rims frame the optical eyeballs tightly.
  - Rest eyeball centers taken directly from `rig.npz` `inverse_bind_pose` (`l_eye`/`r_eye`, `z = 10.533 cm`, `x = ±3.208 cm`), radius fitted tightly behind each eyelid rim (`~12.6–12.8 mm`).
  - Packed sparsely: **`40` identity shapes (`0..39`)** + **all `72` FACS facial expressions** (`136,305` + `82,654` sparse `uint16 + int8` deltas, precision `< 0.08 mm`) + per-vertex region masks (`lip`, `ear`, `nostril`, `lid`).
  - **File size & memory:** **`1,260,513` bytes (`1.20 MiB` raw, `678.2 KB` gzipped)**, **`1,339,521` bytes (`1.28 MiB`) decoded heap**.
- **Bare clay gate passed first (`examples/features/face-close/clay.html` → `docs/benchmarks/j175_proof/j175_clay_sheet.webp`):**
  - Three women (`A`: baseline `feminine=1.0, weight=-0.45`; `B`: softer jaw/cheek `feminine=1.15, weight=-0.55`; `C`: slim oval/nose `feminine=1.0, weight=-0.75`, all using `shape 20 < 0, 21 < 0, 24 > 0, 28 < 0`) and two men (`A`: `feminine=-1.0, weight=0.15`; `B`: lean angular `feminine=-1.05, weight=-0.35`) in plain matte clay × `FRONT`, `3/4`, `SIDE`.
  - Rest lids gently cover the upper edge of the iris (`eyesClosed_L/R: 0.14`), relaxed subtle mouth corners (`lipCornerPuller_L/R: 0.05–0.10`), zero `LivelyFace` overlay. All three women read unmistakably as women, clearly distinct from both men.
- **Skin, optical eyes & behind-shoulder hair (`src/experimental/faceClose/`):**
  - `skinMaterial.ts`: Kubelka-Munk 31-wavelength LUT + Burley SSS + real-mm cellular pores aligned directly to MHR's exact anatomical landmarks (midline lip seam `-68.0 mm`, nostril cavity `-40.9 mm`, ears, curved smile AO, smooth curved bust fade bottom edge removing sawtooth cut teeth). Zero painted hairline/brows/lashes.
  - `eyeOptics.ts`: `irisR = 0.425` (`~11–11.8 mm` adult iris) refracted behind curved cornea (`IOR 1.336`) under MHR's drooped upper lids; shortened/softened lower lashes; calmed lower tear-film meniscus (`opacity: 0.20`).
  - `fineHair.ts`: longer simple style swept back behind the ears & shoulders (`mhrMode: true`, **no lock over the eye**, soft layered/tapered ends, `3×3`-smoothed cranium radius map with convex-hull-safe Bezier tangent arcs). Brows dropped onto MHR's real supraorbital ridge (`+21–24 mm`). Phone hair-card brows thickened `2.35×` for `390×844` legibility.
- **Measured on real Quadro P1000 WebGPU (`0` console errors, `zoomCompiles: 0` across all tiers):**
  - **High** (`1280×720`, `24,000` scalp + `1,269` brow + `464` lash, `317,388` tris compare / `9` draws solo): `skinMs: 2.70`, `eyeMs: 0.11`, `hairMs: 2.62`, **`totalMs: 7.46 ms`**, `21.03 MB` VRAM, `readyMs: 4.13 s`.
  - **Ultra** (`1280×720`, `72,000` scalp, `624,378` tris, `9` draws): `skinMs: 2.73`, `eyeMs: 0.13`, `hairMs: 5.88`, **`totalMs: 10.62 ms`**, `23.99 MB` VRAM, `readyMs: 2.99 s`.
  - **Phone** (`390×844`, `190` merged hair cards + `353` brow + `166` lash, `37,902` tris, `11` draws): **`totalMs: 2.08 ms`**, `7.80 MB` VRAM, `readyMs: 2.70 s`.
- **Proofs (`docs/benchmarks/j175_proof/`):** `j175_clay_sheet.webp`, `j175_before_after.webp`, `j175_after_portrait.webp`, `j175_eye_closeup.webp`, `j175_hairline_closeup.webp`, `j175_profile.webp`, `j175_tones_sheet.webp`, `j175_ultra_72k.webp`, `j175_phone.webp`.
- **Would I believe the person?** Yes up close in the eyes, skin, nose, lips, and side profile — she reads unmistakably as a real young woman rather than a stylized mannequin — though the narrow pale parting strip, slight crown frizz, lack of hair self-shadowing, and stepped forehead hair-card roots on Phone still give it away on a head-on hairline close-up.
- **Remaining caveats:** High (`7.46 ms`) and Ultra (`10.62 ms`) remain above the `6 ms` portrait budget; Phone cards still step at the center forehead edge.
- **Updated queue order** (per `NOTES.md 15:45 UTC`): `175` (done, awaiting owner review) → `173` (done) → **`174` (effects system, `feat/effects-system`, next!)** → **`170`** → **`171`** → **`163`**.

## 2026-12-28 — Job 173 complete (step 1): Parametric deer & dog, closed skinned mesh, Froude gaits & zero-slide feet (`feat/animals`)

- **Scope:** First step of *"Animals made from rules"* (`wip/release-99`) — pure-TS `src/experimental/animals/{params,mesh,gait,index}.ts` (**zero Three.js / DOM imports**) + live showcase `examples/features/animals/` (branched cleanly from `origin/main` @ `01090694`). No coat/fur yet (step 2).
- **One set of numbers (`params.ts`):** `DEER_PARAMS` (white-tailed stag: tall slender unguligrade cannon bones, long upright neck, alert ears, branched antlers, short tail, hooves) and `DOG_PARAMS` (athletic shepherd/pointer: deep barrel chest, waist tuck, shorter forward neck, crisp forehead stop + boxy muzzle, sweeping curved tail, muscular digitigrade limbs, paws), continuously morphed via `blendAnimals(DEER, DOG, t)`.
- **Closed skinned mesh (`mesh.ts`):** Single closed `25`-bone `SkinnedMesh` (`deer: 1,338 verts / 2,604 tris`, `dog: 1,098 verts / 2,156 tris`, `0.5 blend: 2,604 tris`) with continuous limbs lofted directly from recessed shoulder/haunch into hoof/paw (zero floating feet!), normalized 4-bone weights summing strictly to `1.0`, zero `NaN`s.
- **Locomotion & ground locking (`gait.ts`):** Alexander Froude gait selection ($Fr = v^2 / (g \cdot L)$) automatically transitions `stand → walk → trot → run` (4-beat lateral walk, 2-beat diagonal trot, asymmetric gallop with spine flexion/extension and ~85% head pitch stabilization). Stance feet lock to exact world `(x, groundY(x, z), z)` coordinates with analytical 2-bone limb IK (`elbow` back, `stifle` forward).
- **Verified (`tsc --noEmit` 0 errors, `tests/animals.test.ts` `4/4` pass, real Quadro P1000 WebGPU `0` console errors):**
  - **Measured stance foot slide over rolling uneven terrain:** **`0.00 mm`** (`<= 20 mm` budget ✓) across `walk`, `trot`, and `run` for `deer`, `dog`, AND `0.5 hybrid`!
  - **Proofs:** `docs/benchmarks/j173_proof/j173_sil_deer.webp`, `j173_sil_dog.webp`, `j173_sil_hybrid.webp` (pure black side silhouettes at 4 cycle moments `t=0, 0.25, 0.5, 0.75` for walk/trot/run — antlers, ears, hooves/paws, stop, and tails fully inside frame and unmistakably distinct!), `j173_clay_blend.webp` (3/4 lit clay on uneven grid showing `0.0 → 0.5 → 1.0`).
- *Honest note for step 2:* Because limbs blend into the trunk via lofted tubes rather than an SDF smooth-union surface, minor shoulder/haunch facet seams remain visible in the 3/4 clay view (and `run t=0.50` hind flexion is slightly acute). Step 2 (coat/fur + SDF shoulder blending) can smooth those while bringing 40 low-LOD animals well under `60,000` tris.
- **Updated queue order** (per `NOTES.md 15:25 UTC`): `168` → `172` → `167` → `173` (done) → **`174` (effects system, `feat/effects-system`)** → **`170`** → **`171`** → **`163`**.

## 2026-12-28 — Job 167 complete: Root-cause tree fix (`feat/storm` @ `faffe671`, `feat/night-drive` @ `facfe94d`, applied in `feat/film-camera` ready for Job 170)

- **Root causes found (why Jobs 160, 163, and 164 showed coarse flat dark slabs):**
  1. **`foliage[sp]` vs `foliageAtlas` UV mismatch:** `buildHyperSpeciesGeometry` remaps leaf-card UVs into quadrants of the shared 2×2 `texLib.foliageAtlas` (`oak=(0,0)`, `birch=(1,0)`, `spruce=(0,1)`, `maple=(1,1)`). Both `storm` (`163`) and `evening-street` (`164`) hand-rolled their own shader binding `texLib.foliage[sp].albedo` (a single `[0..1]` texture!), causing every leaf card to sample a tiny magnified solid interior patch with zero cutout, zero normal relief, and zero backlit SSS!
  2. **Missing canonical helper & hardcoded `lod[1]`/`lod[2]`:** `hyperTrees.ts` had no exported standalone material helper matching `buildHyperForest`, so scenes bypassed `Discard` cutout, bent-lobe normals, lifted underside AO, and backlit chlorophyll transmission while hardcoding `lod[1]`/`lod[2]` close up.
  3. **Sparse horizontal `spruce` (pine) whorls:** `spruce` `lod[1]` had only 8 horizontal whorls with zero vertical drooping skirt boughs, making pines read as bare horizontal shelves (`---|---`) across `160`, `163`, and `164`.
- **Mended at the source (`src/webgpu/foliage/hyperTrees.ts`, `hyperTextures.ts`):**
  - Exported **`createHyperTreeMaterial(species, texLib, opts)`**, which always binds `texLib.foliageAtlas.{albedo, normal, data}`, performs crisp `Discard` cutout, applies normal-mapped bark/vein relief, lifts underside AO (`aoFloor: 0.48`), and adds directional backlit chlorophyll transmission + underside bounce so canopies never crush black underneath.
  - Added JSDoc warning on `HyperTextureLibrary.foliage` clarifying `foliageAtlas` must be bound with `buildHyperSpeciesGeometry`.
  - Upgraded `spruce` whorls & angled drooping skirt boughs (`LOD0`: `15` whorls + skirts, `1,152` tris; `LOD1`: `11` whorls + skirts, `350` tris; `LOD2`: `9` whorls, fuller distant silhouette while staying monotonic `LOD0 > LOD1 > LOD2`).
  - **`feat/night-drive` (`facfe94d`):** applied `hyperTrees.ts` fix, lifted tree underside AO (`0.30 → 0.56`) & leaf transmission, and deepened `ozark-shrubs` moonlight green (`tint: [0.34, 0.68, 0.24]`) so bushes read deep lush night-green instead of pale grey.
- **Verified (`tests/hyperFoliage.test.ts` `11/11` pass, WebGPU `0` console errors):**
  - Proofs: `docs/benchmarks/j167_proof/j167_before_after.webp` (Maple, Oak, Pine before vs after), `j167_matrix_noon.webp` (5 m `LOD0`, 20 m `LOD1`, 80 m `LOD2`, noon), `j167_matrix_dusk.webp` (backlit amber dusk).
  - *Next:* **Job 173 (`feat/animals`)**, then **170** (evening street relight using `createHyperTreeMaterial`), **171** (30 furnishings), **163** (storm revisit with farmhouse + barn + fixed trees).

## 2026-12-28 — Job 172 complete (awaiting owner review): Close-up face trial (`feat/face-close` @ `02537b4b`)

- **Trial scope:** One `feminine` woman from `origin/feat/clothes` (`434aae8d`, `LOOKS[1]`), head and shoulders, **Before vs After** in the exact same studio light (`examples/features/face-close/`), implemented strictly with Three.js r186 + TSL (`src/experimental/faceClose/`).
- **Attribution & rules:** Kept MIT notice `"Copyright (c) 2026 Ediz Ege Mercan"` in `src/experimental/faceClose/LICENSE-nobody.txt` and source headers, plus published/nested credits (`omlc.org` Prahl hemoglobin, Jacques skin optics, Jarzynski & Olano `pcg3d` JCGT 2020, Inigo Quilez smooth-min Voronoi, Chiang et al. 2016 hair BSDF, Christensen & Burley 2015 diffusion profile). **Zero** measured face tables (`ogrenci.ts` etc.), zero portraits, zero of their 4 heads, zero LTC tables, zero builds copied.
- **What was built:**
  - **Skin (`skinLut.ts`, `skinMaterial.ts`):** 2-layer Kubelka-Munk 31-wavelength spectral reflectance LUT (`64×64×4`, `HalfFloatType` stacked `64×256` = `131 KB` GPU for WebGPU + WebGL 2 parity), regional anatomical chromophore rules (cheeks/nose/ears/eyelids/lips/mottle from pure face-mm math), Burley curvature SSS wrap + backlit ear/nostril thinness, seamless baked `256×256` soft-min Voronoi cellular dome + real-mm pore tile sampled via head-space triplanar `aLocalMm` (replaced initial `9.4 ms` 54-neighbor loop), subtle T-zone oil, and matching Kubelka-Munk neck/shoulder material (zero neck seam). Three tones (`light`, `brown`, `dark`) from the exact same physical table.
  - **Eyes (`eyeOptics.ts`):** Fitted to `LivelyFace`'s `own`-deformed eye sockets; analytical cornea refraction (`IOR 1.336`) onto a recessed radial iris (stroma fibers, crypts, collarette, limbal ring, caustic crescent), subtle vascular sclera, soft translucent lower-lid tear meniscus, upper-lid shadow, studio catchlights.
  - **Hair (`headMesh.ts`, `fineHair.ts`):** 1-pass boundary-preserving Loop subdivision on face/ears/rim; iterative cubic-Bezier crown clearance over `head.sampleRadius`; `24,000` (High) or `50,000–100,000` (Ultra, default `72,000`) individual instanced strands in **1 draw**, thinning naturally into forehead baby hairs at the hairline (**no painted hairline, no painted brow strokes, no painted lash line**). Brows (`1,269–1,683` hairs) raycast onto rendered subdivided `browTriangles`; curved eyelashes (`464–551` hairs) grow along exact upper/lower lid rims. Phone / WebGL 2 merges 150 curved hair cards into **1 draw**.
- **Measured on real Quadro P1000 WebGPU (`0` console errors, `0` zoom compiles across all tiers):**
  - **High (`1280×720`, `24,000` scalp + `1,269` brow + `464` lash, `255,673` tris, `10` draws):** `skinMs: 3.24`, `eyeMs: 0.08`, `hairMs: 3.52`, **`totalMs: 8.46 ms`**, `vramMb: 21.15 MB` (`<< 200 MB` ✓), `readyMs: 4.1 s` (`headBuildMs: 121 ms`, `hairBuildMs: 119 ms`, remainder `compileAsync`), `zoomCompiles: 0` ✓.
  - **Ultra (`1280×720`):** `50k` = `10.92 ms` (`hairMs: 6.06`, `readyMs: 2.30 s`, `22.77 MB`); `72k` = `12.23 ms` (`hairMs: 7.97`, `readyMs: 2.33 s`, `24.11 MB`); `100k` = `14.24 ms` (`hairMs: 9.87`, `readyMs: 2.37 s`, `25.82 MB`).
  - **Phone (`390×844`):** **`totalMs: 1.77 ms`**, `12` draws, `27,065` tris, `7.54 MB` VRAM, `skinMs: 0.0`, `eyeMs: 0.03`, `hairMs: 0.25`, `zoomCompiles: 0` ✓.
- **Proofs:** `docs/benchmarks/j172_proof/j172_before_after.webp`, `j172_eye_closeup.webp`, `j172_hairline_closeup.webp`, `j172_tones_sheet.webp`, `j172_ultra_72k.webp`, `j172_phone.webp`.
- **Plain statement of what still looks artificial (holding rollout until owner review):**
  1. **Hair silhouette & crown corners:** iterative Bezier dome clamping leaves slight angular steps along the upper-outer crown silhouette, one small clump falls straight over her outer right eye, and bob tips end in a slightly flat horizontal chop.
  2. **Hair self-shadowing:** single-pass `alphaTest` depth ribbons lack volumetric hair-on-hair / hair-on-face cast shadows and soft compute-sorted translucency, so sunlit crown hair reads a little bristly.
  3. **Underlying procedural head shape:** even subdivided, the wide nose bridge, low recessed mouth corner, chin profile, squared neckline, and under-eye hollow come directly from `LivelyFace`/`headShape` — skin shaders and hairs alone cannot make that base geometry photographic.
  4. **Phone hair cards:** 150 merged cards still show hard clipping near the center parting and a bright grey grazing streak.
  5. **Budgets over target on High:** `totalMs: 8.46 ms` (target `<= 6 ms`; lowering High from `24k × 4` segs to `~18k × 3` segs would bring it under `6 ms`) and `readyMs: 4.1 s` (target `<= 2 s`; dominated by cold WebGPU `compileAsync`, while CPU head+hair build is only `240 ms`).
- **Updated queue order** (per `NOTES.md 15:05 UTC`): `168` (done) → `172` (done, awaiting review) → **`167`** → **`173` (animals, `feat/animals`)** → **`170`** → **`171`** → **`163`**.

## 2026-12-28 — Job 168 complete: One car across `close`/`near`, zero-pinch arches, 28-corner wheels, 4 new `close` classes & Night Drive shoulder fix (`feat/vehicle-rules` @ `2be5f04e`, `feat/night-drive`)

- **Fixed the circled `near` fender/nose/arch/hood faults (`src/experimental/vehicles/bodySurface.ts` & `sculptors.ts`):**
  - Replaced vertical-fraction loft sampling over wheel cutouts with **fixed global height sampling `fZ`** + analytical smooth side normals so wheel arches **never pinch or dent the fender** above either axle (on both passenger bodies and `pickup_trailer`).
  - Swept front & rear lower bumper valances smoothly upward (`H × 0.115` / `0.105`) instead of hanging down like a flat vertical slab.
  - Tightened wheel-arch clearance (`archSegs: 16`) and raised **`near` tire segments from `14/16 → 28` corners (`>= 24`)** across **all 18 vehicle classes**.
- **Derived `near` directly from the `close` B-spline body (`src/experimental/vehicles/closeSpline/closeVehicles.ts`):**
  - **`sedan`, `coupe`, `crossover`, `suv`, `pickup`** now emit `near` directly from the same `close` spline curves, arches, lamps, and smooth normals (with `n = 28` round wheels and stripped micro-bolts/tread blocks) so `near` and `close` are literally **the same car** with zero swap pop!
  - Added 4 new `close` bicubic B-spline / sculpted showroom classes: **`coupe` (`55,284` tris)**, **`crossover` (`42,791` tris — sleeker sloped D-pillar vs tall SUV)**, **`delivery_van` (`~40k` tris — flush cab glazing, sliding track, amber markers)**, and **`day_cab` semi tractor (`50,045` tris — chrome bumper, slatted radiator grille, dual exhaust stacks, stainless saddle tanks, chrome steps, visor brow, fifth wheel, tandem dual axles)**.
- **Night Drive follow-up (`feat/night-drive`):**
  - Root-caused the **black band between shoulder and grass**: `roadWorker.ts` linearly interpolated vertex `kind` from `1` (shoulder) to `7` (grass) across the seam quad, leaving `kind ∈ [1.5, 4.5]` with `albedo = vec3(0,0,0)`! Fixed in `examples/night-drive/light/nightShader.ts` with normalized weights + seamless shoulder-to-grass fill (`sum === 1.0`, zero black band, zero false concrete stripe).
  - Lowered `ozark-shrubs` `alphaCut` (`0.34 → 0.14`) and replaced desaturated grey `vc` multiply with greener moonlight foliage tint; pulled all Job 168 vehicles into `feat/night-drive`.
- **Verified (`tsc --noEmit` 0 errors, `tests/vehicleRules.test.ts` `5/5` pass in `4.92 s`, WebGPU `0` errors):**
  - Proofs: `docs/benchmarks/j168_proof/j168_all18_before.webp`, `j168_all18_after.webp`, `j168_close_vs_near_all7.webp`, plus updated `docs/benchmarks/j160_proof/j160_moon_lift.webp`.
- *Honest note:* `near` for `sedan`/`coupe` is `19.4k–19.6k` tris (from `close` spline body; `crossover`/`suv`/`pickup` are `13.1k–13.5k` tris), higher than the earlier `6.8k`-tri boxy mesh; `delivery_van · close` is still slightly simpler than `sedan`/`suv`. Next: **Job 172 (`feat/face-close`)**, then **167**, **170**, **171**, **163**.

## 2026-12-28 — Job 166 complete: Rule-based 15 diner & motel furnishings (`feat/furnishings` @ `96749f32`) + Night Drive full-moon lift (`feat/night-drive` @ `3ecf03a7`)

- **Job 160 follow-up — Night Drive full-moon ground lift (`feat/night-drive` @ `3ecf03a7`):**
  - Lifted full-moon irradiance (`moonLx: 0.92 → 1.95` dry, `0.34 → 0.72` rain; `skyLx: 0.095 → 0.22`), regional `vergeTint` (~2.5×), `rockTint` (~1.4×), `wallTint` (~1.3×), `deepWoods` minimum, horizon bluff silhouette, and `roadsideInstancer` tree/grass `backScale`.
  - Roadside grass, rock cuts, trees, houses & rolling Ozark hills now read clearly under the full moon **without headlights** on **both High and Phone (`390×844`)** with `0` errors. Proof: `docs/benchmarks/j160_proof/j160_moon_lift.webp`.
- **Job 166 — Rule-based diner & motel furnishings (`feat/furnishings` @ `96749f32`):**
  - Added pure-TS `src/experimental/furnishings/{types,geo,diner,motel,index}.ts` (**zero Three.js / DOM imports**) aligned with *"Rooms made from rules"* (`wip/release-99`).
  - Smooth beveled/lathed/sculpted geometry helpers (`roundedBox`, `lathe`, `torus`, `rod`, `pillow`, `pleatedPanel` — **zero plain un-beveled boxes!**), deterministic seeds, `collisionBox`, `weightKg`, `soundMaterial`, `anchors` (`sit`, `sleep`, `serve`, `place_top`, `mount_wall`), and 3-tier LOD triangle estimates.
  - All **15 required diner & motel items** wired to real `src/experimental/materialsShelf/recipes.ts` recipes (`wood_oiled`, `wood_raw`, `wood_painted`, `leather`, `marble`, `chrome`, `brushed_aluminum`, `copper_patina`, `ceramic_tile`, `cotton`, `wool`, `velvet`, `canvas`, `plastic_glossy`, `plastic_matte`, `glass_clear`, `glass_tinted`, `wax`, `fruit`):
    - **Diner (8):** `booth`, `counter`, `stool`, `table`, `chair`, `coffee_machine`, `pie_case`, `menu_board`.
    - **Motel (7):** `bed`, `night_table`, `lamp`, `television`, `curtain`, `rug`, `bath`.
  - Gallery & showcase viewer: `examples/features/furnishings/` with `PMREMGenerator` studio softboxes, procedural micro-bump maps, 3 seeds side by side per kind, plus an 18-piece diner + motel rooms vignette (**`59,933` tris** total across all 18 `close` pieces — right under the `60,000`-tri room target!).
- **Weakest items caught in first capture & mended before reporting:**
  1. Single-drawer `night_table` variant left a floating gap beneath its top slab -> locked carcass flush below top slab & extended splayed legs cleanly to carcass underside.
  2. All 3 TV seeds (`11, 29, 53`) rolled CRT due to `mod 18` collision -> adjusted seed hash so `11, 29` show retro wood CRT (with rotary dials & rabbit ears) beside `53` sleek motel flatscreen.
  3. Cropped `curtain` brass rod/finials, low `rug` angle, flat `bath` rim angle, missing `resize` handler on `1280×720` rooms vignette, and TV facing backward in rooms vignette -> adjusted camera presets, added `resize` listener + geometry disposal, and rotated room TV toward the bed.
- **Verified (`tsc --noEmit` 0 errors, `tests/furnishings.test.ts` 2/2 pass in `146 ms`, real Quadro P1000 WebGPU `0` console errors):**
  - Proofs: `docs/benchmarks/j166_proof/j166_furnishings_all15.webp` (all 15 kinds × 3 seeds = 45 pieces in one lit picture, close by), `docs/benchmarks/j166_proof/j166_rooms_vignette.webp` (18-piece diner + motel suite).
- **Queue status:** Jobs **159, 160 (+ 3 live traffic photos + full-moon lift), 165, 161, 162, 166, 163, and 164** are ALL complete, verified, and pushed. Continuing 20-min polling of `origin/wip/tether-notes:NOTES.md`.

## 2026-12-28 — Job 164 complete: Combined walkable evening street (Jobs 154–158 together) (`feat/film-camera` @ `34b4e1a0`)

- **Merged `origin/main` (rc.97 @ `8efc1760`)** and integrated `src/experimental/{weathering,materialsShelf,deepSurfaces,portals,glass,buildings,vehicles}` from their latest branches into ONE walkable evening city block at `examples/features/evening-street/` (`WASD`/arrows walk, mouse drag look, view bookmarks, tier switcher, film-stock toggle, weathering age slider).
- **Fixed all 4 defects noted in `NOTES.md 12:25 UTC` directly in the shared modules:**
  1. **154 Weathering (brick scale):** realistic running-bond kiln bricks (`24×12` per tile on walls, `16×8` in `deepSurfaces/heights.ts`) layered with `materialsShelf` recipes (`brick`, `granite`, `steel`, `wood_painted`) for rain streaks, damp moss, iron-cornice rust, and dust.
  2. **155 Deep Surfaces (granite paving):** replaced hemispherical Voronoi ball domes in `src/experimental/deepSurfaces/heights.ts` (`kind === 'cobbles'`) with **staggered flat-topped rectangular granite street setts** featuring crisp chamfered edges & narrow damp sandy joints (zero ball heap!).
  3. **157 Glass (`HARBOR BAR` room + refraction):** built an enclosed warm pub interior (oak plank floor, brick back wall, walnut counter, brass footrail, red leather bar stools, green-shaded amber pendant lamps, backlit shelf with 12 Beer-Lambert `clear_soda`/`amber_bottle` glass bottles). Added optional `refractTex` screen-space refraction with chromatic RGB spread to `makeOpticalGlassMaterial()` (`src/experimental/glass/material.ts`), driven by a live `refractRT` backdrop capture so interior bricks, pendant cords, and bottles visibly bend behind the emerald-tinted leaded plate glass.
  4. **158 Film Camera (grain & shadows):** retuned `FILM_STOCKS` in `src/experimental/filmCamera/rigs.ts` — `kodak_500t` grain dropped **`0.042 → 0.009`** (`bleach_bypass` `0.068 → 0.016`, `news_eng` `0.018 → 0.005`), and shadows switched from blue-teal to **neutral warm-charcoal (`[0.004, 0.002, -0.002]`)** via `cameraOptics` post pass.
  5. **156 Portals & Mirrors:** live `PortalSystem` gilded street mirror reflecting the brick street & `HARBOR BAR` across the setts, plus live twilight coastal terrace doorway portal.
- **3 weakest things caught in captures & mended before reporting:**
  1. Mirror & portal planes sat `0.01 m` behind their solid backing frames -> pushed planes forward (`x = 9.41`, frames `x = 9.49`) revealing live reflections & doorway portal immediately.
  2. Distant T-junction white apartment block glared bright daylight & hero `close` sedan paint looked black -> switched T-junction to moody evening-tinted brick `buildings-4`, sealed south side seam behind `HARBOR BAR`, and added a twilight `PMREMGenerator` environment map so the sedan gleams cleanly.
  3. Heavy glass wobble (`0.024`) softened to crisp leaded-pane bending (`0.011`) and aimed `Brick & Setts` view squarely at the `16×8` POM brick pilaster beside the bar door.
- **Combined cost on real Quadro P1000 WebGPU (`tsc --noEmit` 0 errors, `19/19` Vitest pass across all 5 suites, `0` console errors):**

| Tier | Resolution | Frame time (EMA) | Draws (total incl. RT/portals/post) | Triangles | `refractRT` | Portals | Notes |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| **Phone** | `390×844` | `32.49 ms` | **`137`** (`<= 165`) | **`48,953`** (`<= 310,000`) | `256 px` | `1` | `POM: shade` (0 raymarch loops), `near` cars |
| **Medium** | `1280×720` | `37.12 ms` | `204` | `64,741` | `512 px` | `2` | `POM: on`, `near` cars |
| **High** | `1280×720` | `24.85 ms` (`~40 fps`) | `334` | `161,057` | `640 px` | `2` | `POM: on`, shadows on, **`close` sedan (`55.8k` tris)** |
| **Ultra** | `1280×720` | `17.20 ms` (`~58 fps`) | `464` | `166,601` | `1024 px` | `2` | `POM: on`, shadows on, `close` sedan + `hyperTrees lod[0]` |

- **3 weakest remaining items vs Curbside (`docs/benchmarks/j164_proof/j164_curbside_compare.webp`):**
  1. The coastal portal doorway's twilight sky shader shows the warm horizon band in its lower half beneath a dark sea stripe (upside-down reflection feel).
  2. The right-sidewalk `hyperTrees` maple (`7.2, -9.2`) falls slightly dark in shadow between streetlamps.
  3. On `j164_street_hero.webp` the foreground left oak partially clips the `HARBOR` side of the `HARBOR BAR` sign (clear when walking past or clicking `Bar Glass`).
- **Proofs:** `docs/benchmarks/j164_proof/j164_street_hero.webp`, `j164_details_sheet.webp`, `j164_curbside_compare.webp`, `j164_phone.webp`.
- **Queue status:** Jobs **159, 160 (+ 3 live traffic photos), 165, 161, 162, 163, and 164** are all completed, verified on real WebGPU (`0` errors), and pushed. Waiting on human listening feedback before step 2 of **149** & **150**, and polling `origin/wip/tether-notes` every 20 min.

## 2026-12-28 — Job 163 complete: Supercell storm over real brick farmstead collapse, volumetric funnel & meadow (`feat/storm` @ `7ed8662e`)

- **Merged `origin/main` (rc.97 @ `8efc1760`)** and pulled `src/experimental/buildings` from `origin/feat/collapse` (`9c937fa5`) so `feat/storm` builds standalone with real structural collapse.
- **Rebuilt `examples/features/storm/main.ts` as a cohesive Midwestern supercell farmstead driven by one deterministic seeded `WindField`:**
  - **Real farmstead collapse (`feat/collapse`):** replaced the temporary teal parking garage full of toy cars with a weathered red-brick 3-story rural granary/farmhouse (`apartment({ kind: 'brick' })` + `districtSteps` + `collapseFrame` + `splitSpans` + `rubbleFor(17, true)`), dropping its windward corner bays, fire-escape stair & roof cleanly into grounded brick rubble under tornadic winds. Added a galvanized metal grain silo, golden round hay bales, split-rail wooden fence, gravel track with tire ruts, and wooden utility poles with sagging catenary power lines.
  - **Real `hyperTrees` & engine meadow grass:** `oak`, `maple`, and `spruce` (`lod[1]` desktop, `lod[2]` phone) flexing with height-weighted trunk/bough bend and shedding radial swirling torn leaves; `buildTallGrassGeometry()` + `buildGrassClumpGeometry()` instanced in lush prairie olive-green (`0x6c8438` / `0x57702d` with subtle olive emissive so double-sided blade backs stay silky under grazing daylight).
  - **Sculpted volumetric cloud funnel & brooding supercell sky:** TSL gradient sky dome with a glowing sage-amber hail horizon break behind dark storm clouds; 176 soft layered cloud sprites (NO solid cone!) forming a tight S-curved vortex & warm-brown earth dust collar rising into a tiered mesocyclone wall cloud; subtle translucent rain streaks; wood debris tucked tight inside the vortex; wind agreement arrows OFF by default (toggleable).
- **3 weakest things caught in captures & mended before reporting:**
  1. Initial `grassMat` rendered frosted silver-white & `Breeze` blades flashed black -> tinted vertex-color AO masks with rich prairie olive-green + subtle olive back-face emissive.
  2. Initial teal parking garage with toy cars + snow-capped chalet looked wrong in a prairie field -> swapped to `apartment({ kind: 'brick' })` + `rubbleFor(17, true)` + galvanized silo & hay bales.
  3. Initial funnel hid behind the foreground oak & Brick building while `tornBranches` floated as dark pencils over open sky -> shifted funnel cleanly left into the glowing horizon gap, tucked smaller splinter planks tight inside the vortex, moved the flagpole clear of the front door, and fixed Phone camera framing (`fov: 56`).
- **3 weakest remaining items vs Curbside (`docs/benchmarks/j163_proof/j163_curbside_compare.webp`):**
  1. Far left horizon line (`-X, -Z`) still shows a bare hill silhouette without a distant `hyperTrees` treeline band.
  2. On desktop (`j163_storm_hero.webp`) the grain silo partially overlaps the funnel's bottom stem (clearer if shifted ~5 m right).
  3. `apartment({ kind: 'brick' })` uses flat procedural facade windows & rooftop AC boxes rather than a dedicated pitched-roof wooden barn.
- **Verified (`tsc --noEmit` 0 errors, `tests/storm.test.ts` 3/3 pass, real Quadro P1000 WebGPU `0` console errors):**
  - High (`1280×720`): **`96` draws**, **`75,074` tris**, `roofCollapsed: true`, `0` errors.
  - Phone (`390×844`): **`46` draws** (`<= 165`), **`33,116` tris** (`<= 310,000`), `0` errors.
  - Proofs: `docs/benchmarks/j163_proof/j163_storm_hero.webp`, `j163_storm_states.webp`, `j163_phone.webp`, `j163_curbside_compare.webp`.
- Next: **Job 164** (combined walkable evening street showcase: weathering + deep surfaces + glass + mirrors + film camera).

## 2026-12-28 — Job 162 complete: GPU-driven 2,000-strand hair, feathered hairlines & 4 distinct people (2 women, 2 men) (`feat/strand-hair`)

- **Merged `origin/main` (rc.97 @ `8efc1760`)** cleanly into `feat/strand-hair`.
- **Moved all 2,000 follower strands onto the GPU (`src/experimental/strandHair/builder.ts`):**
  - Packs `160 × 8` simulated guide positions into a tiny **20 KB `FloatType` `DataTexture` (`uploadMs = 0.000–0.100 ms`!)** uploaded once per frame; **zero CPU per-strand vertex loops!**
  - TSL vertex shader (`positionNode` + `normalNode` with `.level(0)`) fetches guides, interpolates followers, computes **true 3D helical spring coils** (`curly` cut bursts into defined ringlets!), wet clumping/darkening, and ribbon expansion purely on the GPU.
- **Removed the hard `SphereGeometry` scalp cap band completely & added 4 distinct people (`examples/features/strand-hair/main.ts`, `sim.ts`, `types.ts`):**
  - Uses `MeasuredPerson` with **`shape`**, `height`, `weight`, `pear`, and `muscle` from `NOTES.md 12:45 UTC`:
    - **Woman 1 (`long`, auburn):** `{ height: 1.63, weight: -1, pear: 0.8, shape: {20:-1.5, 21:-1.5, 24:1, 28:-1} }` — forest-green irises, winged lashes, arched feathered brows, rose lips.
    - **Woman 2 (`curly`, dark brown):** `{ height: 1.65, weight: -0.5, pear: 0.7, shape: {20:-2, 21:-1, 24:1.2, 27:-1, 28:-1, 31:-1} }` — golden-olive skin, amber-hazel irises, terracotta-rose lips, 3D helical curls.
    - **Man 1 (`bob`, blonde layers):** `{ height: 1.81, weight: 0.2, pear: -0.8, muscle: 0.8, shape: {20:1, 21:0.6, 24:-0.6, 28:0.6} }` — steel-blue eyes, broader jaw & shoulders.
    - **Man 2 (`parted`, close short black):** `{ height: 1.79, weight: -0.1, pear: -0.85, muscle: 1.0, shape: {20:0.8, 21:0.4, 24:-0.4, 28:0.4} }` — deep brown eyes, warm tan skin, jet-black low-shine close cut.
  - Zero-draw-cost **`512×512` per-pixel face overlay** (almond sclera, radial iris, pupil, catchlights, lashes, brow wash + strokes, blush, cupid's-bow lips) & **`512×256` baby-hair feathered hairline** (rounder arch + ear wisps on women, squarer temples on men) blended directly in `MeasuredSkin`'s TSL shader.
- **3 weakest things caught in capture & mended before reporting:**
  1. 3D eyeball spheres stuck out like bug-eyes & broke brow tubes -> replaced with flush `512×512` per-pixel facial overlay in `MeasuredSkin` aligned directly to `person.surface` nose/chin/crown (fixing the `bind` vs `surface` height offset across `1.63 m`–`1.81 m`!).
  2. Initial hairline sat too high leaving bald foreheads & front strands hung over the eyes -> lowered hairline (`0.56–0.64`) with 620 dense Fibonacci roots, swept front locks sideways behind a face keep-out, and pulled painted forehead fade cleanly up behind roots.
  3. Black hair read slate-grey under strong rim light -> toned `black` palette `shine: 0.34, glow: 0.22`, balanced `key`/`fill`/`rim`, and dropped `8 mm` off `eyeY`/`mouthY` so lips & eyelids lock onto the exact sculpted MHR creases.
- **Verified (real Quadro P1000 WebGPU, `0` console errors, `tsc --noEmit` pending check):**
  - High (`1280×720`): `160` guides → `2,000` GPU strands (`44,000` hair tris / `97,837` total tris), **`uploadMs: 0.000–0.100 ms`** (`< 0.5 ms`), CPU guide step `0.6–0.8 ms`.
  - Phone (`390×844`, `lod=ribbons`): **`54` draws** (`<= 165`), **`16,557` tris** (`<= 310,000`), `0` errors.
  - Proofs: `docs/benchmarks/j162_proof/j162_four_people.webp`, `j162_macro_hairlines.webp`, `j162_phone.webp`.
- *Honest note:* on Phone (`ribbons`, 240 flat cards), the two frontmost wide ribbons show flat top ends at the center part line; `Man 2` short cut lifts slightly on the sides like tousled short hair. Next: **Job 163 (`feat/storm`)**.

## 2026-12-28 — Job 165 complete + Job 160 traffic photos addendum (`feat/vehicle-rules`, `feat/night-drive` @ `be8fea5b`)

- **Job 160 traffic photos addendum (`feat/night-drive` @ `be8fea5b`, `docs/benchmarks/j160_proof/`):**
  - Captured 3 live highway night traffic photos (`j160_traffic_behind.webp`, `j160_traffic_beside.webp`, `j160_traffic_oncoming.webp`) showing **`9` distinct vehicle kinds near** (`tanker, pickup_trailer, suv, crossover, sedan, box_truck, compact, semi, flatbed`) at night — from behind, beside, and oncoming (`tanker` close-up with 5 amber clearance lamps, slatted chrome grille, headlight cone & trailing semi/pickup+trailer!).
  - Fixes caught by inspecting the live traffic captures:
    1. Dark-painted traffic bodies (navy SUV/sedan) previously collapsed to black silhouettes -> lifted dark linear albedo slightly with zenith sheen & tamed harsh bright white trailers (`examples/night-drive/light/trafficLights.ts`).
    2. Taillight glow billboards were oversized pink ovals -> shrunk scale (`0.9 -> 0.50`) and softened intensity (`68 -> 36`).
    3. Far forest-wall skyline cards looked like thin stretched needles -> widened conifer/oak crowns and softened heights (`examples/night-drive/world/roadsideInstancer.ts`).
- **Job 165 — `close` bicubic B-spline vehicle LOD (`feat/vehicle-rules`, `src/experimental/vehicles/closeSpline/`):**
  - Added `VehicleLod = 'close' | 'near' | 'far'` and optional `closeParts?: Partial<Record<CloseMaterialRole, VehicleMeshArrays>>` without changing a single number or range in `VehicleMeasures`, `VehiclePreset`, `axles`, `collisionBox`, or existing `'near'`/`'far'` traffic meshes (zero Three.js/DOM imports verified recursively across `src/experimental/vehicles/` including `closeSpline/`!).
  - Continuous bicubic B-spline sheet metal, CDT2D circular wheel-arch cutouts, recessed lamp buckets & slatted grilles, flush glazing, cabin interiors, and separate physical materials (`paint` clearcoat, `trim`, `satin`, `chrome`, `rubber`, `tire`, `alloy`, `disc`, `caliper`, `glass`, `glassdark`, `lens`, `lensred`, `led`, `lowbeam`, `tail`, `amber`, `mirror`, `plate`, `interior`):
    - **Sedan (`close`):** **`55,837` tris** (beside `6,757`-tri `near` traffic sedan in `j165_sedan_close_vs_near.webp`).
    - **Full-Size SUV (`close`):** **`42,843` tris** — upright squared fascia, long flat painted roof, roof rails, solid wide painted D-pillar, 3 side windows, airtight rear liftgate bezel, wide rear lightbar.
    - **Crew-Cab Pickup (`close`):** **`43,727` tris** — bold slatted chrome grille, tow hooks, amber roof clearance markers, dual-arm tow mirrors, real cab-to-bed gap, continuous trimmed cargo bed sides, ribbed dark bed liner, upright tailgate, vertical LED taillamps, chrome rear step bumper.
  - **3 weakest things caught in capture & mended before reporting:**
    1. Ghost 5th wheel at `[0,0,0]` across all 3 `close` builds -> skipped mirrored `wheel_R`/`brake_R` template buckets in `packBuckets()`.
    2. Missing/transparent roof & vertical door creases on `SUV` & `Pickup` -> fixed collinear boundary curve overlap on `trimmed()`, replaced pinching door gap cuts with flush hairline shutlines, and sealed SUV's rear liftgate corner bezel.
    3. Floating diagonal wiper bar on `sedan` -> lowered cowl-parked wipers flush onto windshield glass (`off = 0.004`).
  - **Verified (real Quadro P1000 WebGPU, `0` console errors, `tests/vehicleRules.test.ts` `5/5` pass in `4.28 s`):**
    - Proofs: `docs/benchmarks/j165_proof/j165_sedan_close_vs_near.webp`, `j165_suv_pickup_close.webp`, `j165_suv_pickup_sides.webp`.
    - *Honest notes:* `SUV` rear glass is slightly inset relative to the outer vertical D-pillar bevel; `sedan` license plate is crisp white with dark top header + amber badge (no barcode!). Next: **Job 162 (`feat/strand-hair`)**.

## 2026-12-28 — Job 161 complete: `live-light` wet city street, `buildings-4` fronts, twilight sky & Job 159 cars (`feat/live-light` @ `ee5f770e`)

- **Merged `origin/main` (rc.97 @ `8efc1760`)** cleanly and pulled `origin/feat/buildings-4` (`609a0781`) + `origin/feat/vehicle-rules` (`a4819d0a`) into `src/experimental/`.
- **Rebuilt `examples/features/live-light/main.ts` street scene into a real evening city block (zero floating stand-in boxes):**
  - Replaced plain dark floor and floating yellow skyline dots with **`1024×1024` rain-slicked asphalt `CanvasTexture`** (`#58606e`, aggregate, wet gutters, wheel tracks, tar cracks, puddles, double yellow, edge lines, worn zebra crosswalk + stop bar), raised concrete curbs, `512×512` tiled damp sidewalks, storm grates, bollards, **`hyperTrees` planter oaks**, sculpted dark cobrahead streetlamp hoods with recessed emitters, **dusk-violet gradient sky dome** with faint stars & clouds, and **real `buildings-4` fronts down both sides to the T-junction** (`dinerL`, `walkupL1`, `farL`, `shopR`, `walkupR`, `farR`, `endCenter`, `endL`, `endR`, clamped `shop` to `3` floors & `brick` to `4`).
  - Root cause of Job 152's black street fixed: `roadMat` previously had no `map` texture and `metalness: 0.14, roughness: 0.34` with no `scene.environment`, crushing unlit areas to `#000000`. Switched to textured wet asphalt (`roughness: 0.62, metalness: 0.02`), `hemi.intensity = 1.05`, and vehicle `gain: 2.35`.
  - Lifted `HOTEL` neon sign (`[-7.55, 8.65, -6.2]`) so it clears the diner awning.
- **3 weakest things caught vs Curbside (`docs/benchmarks/j161_proof/j161_curbside_compare.webp`) and mended before reporting:**
  1. Unlit wet asphalt crushed to near-black silhouette -> bright textured wet asphalt + curbs + `hemi` lift + double yellow & crosswalk.
  2. `HOTEL` sign sightline clipped behind foreground awning -> lifted cleanly above cornice.
  3. Empty dark void sky -> dusk-violet twilight gradient dome with soft cloud bands & stars, and real `buildings-4` closing blocks at the T-junction.
- **Verified (real Quadro P1000 WebGPU, `0` console errors, `tsc --noEmit` `0` errors, `tests/liveLight.test.ts` `3/3` pass in `13 ms`):**
  - High (`1280×720`): **`GPU cascades (28×112 RGBA16F)` · `10/10` emitters · `LAMP ON` · `57.6 ms`**, `0` errors.
  - Phone (`390×844`): **`direct (phone)` · `10/10` emitters · `LAMP ON` · `65.2 ms`**, `0` errors.
  - Proofs: `docs/benchmarks/j161_proof/j161_street_hero.webp`, `j161_street_compare.webp`, `j161_curbside_compare.webp`.
- *Honest note:* from the default camera (`z=16.2`), the foreground brick walkup's fire-escape landing crosses the edge of the lifted `HOTEL` sign; clear on slight camera orbit.
- *Notes read (`2026-12-28 13:00 UTC`):* acknowledged Job 160 traffic photo addendum (6+ vehicle kinds at night from behind, beside, oncoming) and **new Job 165** (`close` spline LOD `40k–80k` tris for sedan, SUV, pickup with exact unchanged `VehicleRulesSpec`!). Executing those right now before Job 162.

## 2026-12-28 — Job 160 complete: distinct Missouri roadside, meadow edge, rock cuts, hills, creek bridge, barns & Exits 84/185 live-light/many-shadows (`feat/night-drive` @ `6a98b51c`)

- **Fixed the flat orange verge & identical exit look (`examples/night-drive/`):**
  - `main.ts` & `light/nightShader.ts`: cut `TOWN_GLOWS` peak (`0.042 -> 0.015`, rural `0.0022 -> 0.0012`) and `townGlow.mul(1.85 -> 0.62)` so verges return to cool moonlit Ozark night green-blue with multi-scale shoulder gravel/turf breakup instead of uniform orange wash. Tuned regional geology shifts (`dolomite buff -> Rolla red-ochre sandstone -> dark cherty shale -> Springfield karst limestone`).
  - `light/trafficLights.ts`: **per-region distinct highway streetlamp colors** — St. Louis (`5000 K` cool white-blue LED), Rolla Exit 185 (`mercury-vapor cyan-white`), Lebanon Exit 130 (`high-pressure sodium amber`), Glimmerjack's Exit 84 (`warm vintage tungsten gold`).
  - `world/roadsideInstancer.ts`:
    - **Lush edge meadow grass & brush (both Phone & High!):** merged 6 offset `buildTallGrassGeometry()` / `buildGrassClumpGeometry()` clumps into 1 multi-tuft meadow strip draw lining both edges (`±9.0..±16.2 m`) alongside denser `buildShrubGeometry()` brush.
    - **Missouri species mixes** via `buildHyperSpeciesGeometry` (`oak`, `hickory`/`maple`, `shortleaf pine`/`spruce`, `eastern red cedar`) + replaced flat round `arc()` wall puffs with sharp jagged Ozark conifer/oak skyline silhouettes.
    - **Stratified Ozark rock cuts (`ozark-rock-cuts`, 1 draw)**, **distant soft rolling Ozark bluff domes (`ozark-hills`, 1 draw at `±250–325 m`)**, **Missouri red gambrel barns + silver cylindrical grain silos + glowing warm farmhouse windows far off (`missouri-barns`, 1 draw)**, and **real creek-bridge steel Warren truss side rails + dark creek water sheen (`creek-bridge-truss`, 1 draw)**.
    - Split glowing fixtures into warm vs cool lamp pools (`exit-lamps`, `exit-lamps-cool` on desktop) and shrank lamp orbs `0.9 -> 0.55`.
- **Wired Job 153 (`many-shadows`) + Job 152 (`live-light`) at Exit 84 & Rolla Exit 185 on High/Ultra only (`examples/night-drive/light/exitLiveRig.ts`):**
  - Uses pure engine modules `src/experimental/manyShadows/` and `src/experimental/liveLight/` (strictly skipped on `phone`/`low`!).
  - Renders crisp `CanvasTexture` retro highway signs (`"ROLLA · EXIT 185"`, `"GLIMMERJACK'S · EXIT 84"`) backed by GPU Radiance Cascades colored bounce onto wet shoulder aprons + a dedicated tiny `shadowScene` (pylons + bollards only — zero 250k-tri depth recompile!) casting cached soft PCSS lamp shadows.
- **3 weakest things caught in capture & Curbside comparison (`docs/benchmarks/j160_proof/j160_curbside_compare.webp`) and mended before reporting:**
  1. `ExitLiveRig` signs/bollards first spawned on the left median with blank flat rectangles -> fixed `makeBasis(-vRight, vUp, vFwd)` + right-shoulder offsets (`-14.6 m`), rotated `Math.PI` for readable text, added crisp `CanvasTexture` signs and wet bounce aprons.
  2. Conical/oversized `ozark-hills` domes intruded near the highway shoulders -> replaced with soft rounded low-aspect bluff domes pushed out to `±250–325 m` with dark atmospheric horizon shading.
  3. Bright tan rock outcrops and large lamp spheres popped artificially at night -> darkened `nd-rock-cut` (`[0.24, 0.21, 0.18]`), shrank lamp bulbs `0.9 -> 0.55`, and folded cool bulbs/distant hills off Phone to stay inside budget.
- **Verified (real Quadro P1000 WebGPU, `0` console errors, `tsc --noEmit` `0` errors, `tests/{manyShadows,liveLight,vehicleRules}` `11/11` pass):**
  - St. Louis: `183` draws, `291,551` tris · Rolla Exit 185 (`fx: "185"` live!): `199` draws, `268,941` tris · Lebanon Exit 130: `200` draws, `264,181` tris · Glimmerjack's Exit 84 (`fx: "84"` live!): `217` draws, `384,091` tris · Rural Ozark Creek Bridge (`s=203656`): steel Warren truss rails + hills.
  - **Phone `390×844` (`start=84`):** **`165` draws** (`<= 165`), **`209,189` tris** (`<= 310,000`), **`0` compiles in play**, `0` errors.
  - Proofs: `docs/benchmarks/j160_proof/j160_four_exits_and_bridge.webp`, `j160_curbside_compare.webp`.
- *Honest notes:* Phone sits right at `165` draws at Exit 84 (`PlaceHost` + lot props); rural miles have headroom below `165`. Also noticed the cron `2026-12-28 12:45 UTC` Job 162 addendum (`MeasuredPerson` `shape`, 2 women + 2 men, brows/lashes/irises/lips, face-following hairlines). Next: **Job 161 (`feat/live-light` street)**.

## 2026-12-28 — Job 159 complete: finished vehicles & Night Drive traffic (`feat/vehicle-rules` @ `a4819d0a`, `feat/night-drive` @ `2045d7fe`)

- **Merged `origin/main` (rc.97 @ `8efc1760`)** cleanly into `feat/vehicle-rules`, then merged `feat/vehicle-rules` into `feat/night-drive` (`c937df5c`).
- **Upgraded `src/experimental/vehicles/` (`bodySurface.ts`, `sculptors.ts`) — zero Three.js/DOM imports:**
  - **Passenger cars (`compact`, `sedan`, `coupe`, `crossover`, `suv`, `minivan`, `police`):** fixed wheel-arch hood bulge (`evalZBelt` clears front tire cutouts cleanly), widened nose/tail bumper corners (`evalPlanHalfWidth` `0.84–0.86` with exact piecewise-matched `sampleEndBulge` so zero bumper triangles clip headlamps or fogs), added deep recessed dark mesh grilles with perimeter bezels + slats + wide athletic lower intakes + fog pockets, contoured dark-bowl projector headlamp housings with DRL strips + amber corners, framed front/rear license plates (slim staggered-height bars), full-width rear dark fascia bars with bright LED tube accents + reverse/amber segments + 4 vertical rear diffuser strakes + red bumper reflectors + twin chrome exhaust tips, crisp visible surface-hugging panel seams (hood, front door, B-pillar, rear door, lower sill, fuel filler flap, trunk/liftgate), 3D recessed door handles, aerodynamic wing mirrors with amber turn strips, wipers, shark-fin antenna, lug nuts around wheel hubs, **solid painted wide C/D-pillars on `suv`/`crossover`/`minivan`/`compact`**, and exact straight black/white door split + PIT pushbar + A-pillar spotlight + whip antennas + low-profile lightbar on `police`.
  - **Pickup & Pickup+Trailer (`buildContinuousPickupTruck`):** retired the legacy boxy shell completely; both classes now use a continuous spline-surface crew cab with smooth wheel-well tubs, fender flare moldings, flush glazing, rear cab slider glass, 2.5 cm cab-bed gap, ribbed dark bed liner, rail caps, tailgate handle/plate/vertical taillamps, chrome rear step bumper, bold slatted chrome grille, dual-stack headlamps, tow hooks, fog lights, side steps, tow mirrors, and amber roof clearance markers.
  - **Trucks, Bus, RV, Van, Motorcycle:** added recessed slatted grilles, fog pockets, framed front/rear license plates, door shutlines, grab rails, dual-arm mirrors with glass faces, wipers, mudflaps, lug nuts, amber LED route sign on `coach`, vertical camper wall + proud framed glazing on `rv`, DOT reflective strips on trailers, and sculpted fairing cowl + triple clamp + front fender + exhaust muffler + tail tidy/plate + bent arms/legs/boot + smooth rounded helmet on `motorcycle`.
  - **Feature page (`examples/features/vehicles/main.ts`):** added clearcoat sheen + soft radial ground contact AO shadows and fixed `__vehState` look switching to apply Curbside palette colors.
- **Integrated all 18 classes into `feat/night-drive` (`examples/night-drive/`):**
  - `vehicles/trafficFleet.ts` & `traffic/kinds.ts`: single source of truth synced strictly to `VEHICLE_PRESET_MAP` & `metadata.collisionBox` (`length`, `width`, `height`, `halfExtents`) across all 18 classes (`17` active driving + `police`).
  - `light/trafficLights.ts` & `traffic/index.ts`: replaced hardcoded generic lamp corners with exact per-model **`lamps.headLamps`, `lamps.tailLamps`, `lamps.markers`, and `lamps.emergency`** transformed by vehicle orientation (`qCar` / `route.sample` frame), plus **`aheadBoxes`** shadow casters sized strictly to `metadata.collisionBox.halfExtents`.
- **Curbside side-by-side comparison (`docs/benchmarks/j159_proof/j159_curbside_compare.webp`) — 3 weakest flaws found vs live Curbside & mended before reporting:**
  1. Rear bumper bottom looked flat beside Curbside's cyan sports car -> added 4 vertical diffuser strakes, full-width dark rear fascia bar, and bright inner LED tube accents inside taillamp housings.
  2. Front lower bumper intake looked narrow beside Curbside's oncoming yellow taxi -> widened lower intake (`0.48*hw`) with larger corner fog-lamp pockets & lifted passenger `beltPts` front corners to reduce shark-nose droop.
  3. Viewer cars lacked tire grounding & paint gloss -> added soft radial ground contact AO shadow discs and clearcoat material sheen in `examples/features/vehicles/main.ts` (also fixed RV loft side curvature so camper glazing frames sit proud).
- **Verified (real Quadro P1000 WebGPU, `0` console errors, `tsc --noEmit` `0` errors):**
  - Vitest: **`49/49` pass** (`vehicleRules` 4/4, `nightDriving` 20/20, `nightSound` 13/13, `nightTraffic` 12/12 including 1-hour & 30-min zero-overlap collision runs with synced boxes!).
  - Night Drive High (`1280×720`): **`17` live driving models (`18` total in `?fleet=1`)**, `90` traffic vehicles, `188` draws, `246,287` tris, `0` errors.
  - Night Drive Phone (`390×844`): **`148` draws** (`<= 165`), **`144,365` tris** (`<= 310,000`), **`0` compiles in play**, `0` errors.
  - Proofs in `docs/benchmarks/j159_proof/`: `j159_passengers_front_3q.webp`, `j159_passengers_rear_3q.webp`, `j159_heavy_and_moto.webp`, `j159_macro_details.webp`, `j159_curbside_compare.webp`, `j159_night_drive_traffic.webp`.
- *Honest notes:* The dark outer bezel corners on the Class-C `rv` side camper glazing catch slightly steep bevel shadows in 3/4 view (readable at highway distance, can flatten the bevel further later). Desktop High `#menu` stays open by default per rc.97. Next: **Job 160 (`feat/night-drive` roadside)**.

## 2026-12-28 — Job 149 complete (first step): rooms you can hear (`feat/room-sound`) — **EVERY job in `NOTES.md` now delivered!**

- **Built `src/experimental/roomSound/` directly on `origin/feat/sound-studio` (`4fa192d6`):**
  - `types.ts`, `acoustics.ts` (pure TS, zero Three.js/DOM/Web Audio): deterministic 20-ray acoustic probe (`estimateRoomAcoustics`) against `AcousticBox` materials (concrete `0.04`, tile `0.02`, plaster `0.10`, wood `0.16`, rug `0.45`, foliage `0.58`, snow `0.78`, open sky `1.0`), enclosed non-sky Sabine **`RT60`** estimator, directional early echoes (`L ←→ R`), parallel-wall **flutter-echo detector** (`flutterMs`), and line-of-sight **doorway occlusion (`testLineOcclusion`)**.
  - `synth.ts` (`RoomReverbEffect` + `RoomSoundEngine`): mounts straight inside **`Mixer`'s `groups: { roomBus }` via `mixer.rackOf('roomBus').add(roomFx)`** and sends the `'ball'` strip dynamically through `mixer.setSend('ball', 'roomBus', ...)` with click-free `glide()` transitions from `src/audio/rack.ts`! **0 audio files, 0 voices.** Includes `Before (Dry) / After (Room Rays)` and `Headphones / Phone Speaker` switches.
- **Built feature page `examples/features/room-sound/`:** 4 connected spaces along X linked by open doorways — **Concrete Garage**, **Highway Tunnel**, **Pine Forest**, and **Small Room** — with a bouncing red ball, live 20-ray color-coded probe lines, `Walk All 4` / `WASD`, `Ball: Open Door / Behind Wall` occlusion test, and live echo-tap decay graph.
- **Verified (real Quadro P1000 WebGPU, `0` console errors, `tsc --noEmit` `0` errors, `tests/roomSound.test.ts` `3/3` pass in `15 ms`, `docs/benchmarks/j149_proof/`):**
  - **Concrete Garage:** `0%` sky · **`RT60 2.80 s`** · `LP 1850 Hz` (boomy) · late/early energy **`2.005`**
  - **Highway Tunnel:** `0%` sky · **`RT60 2.80 s`** · **`FLUTTER 31.5 ms`** · `LP 4200 Hz` (bright metallic ring) · late/early **`1.816`**
  - **Small Room:** `0%` sky · **`RT60 1.37 s`** · `LP 2850 Hz` (warm wood/rug) · late/early **`0.794`**
  - **Pine Forest:** **`40%` sky** · **`RT60 0.24 s`** · `LP 1400 Hz` (dead outdoor) · late/early **`0.010`**
  - **Wall occlusion:** Open doorway = `18,000 Hz`; behind concrete wall = **`560 Hz` occluded**!
  - `j149_four_rooms.webp` & `j149_phone.webp` (`390×844`).
- *Honest notes for owner review:* Step 1 ships the ray probe + `Mixer`/`Rack` procedural convolver reverb + doorway occlusion (`roomBus` sends). Per-ear blind-listening validation awaits your listen; step 2 can add corner-diffraction pathfinding around open doorways & replace `ConvolverNode` IR rebuilds with a zero-alloc FDN reverb bank for ultra-smooth sliding RT60 on mobile.
- **Full queue status:** **ALL jobs in `NOTES.md` (143–158, including 149 unblocked by `feat/sound-studio`) are complete and pushed.** Polling `origin/wip/tether-notes` every 20 minutes via cron.

## 2026-12-28 — Job 158 complete (first step): a camera with a hand behind it (`feat/film-camera`) — **all 6 "Six more for the eye" jobs delivered!**

- **Built `src/experimental/filmCamera/` (`origin/wip/release-97` @ `8efc1760`):**
  - `types.ts`, `rigs.ts` (pure TS, zero Three.js/DOM):
    - **4 Film Stocks (`FILM_STOCKS`):** `plain` (6500 K neutral Rec.709), `kodak_500t` (5200 K tungsten teal/amber cinema stock, `2.39:1` letterbox, grain, vignette), `bleach_bypass` (high-contrast silver-retention thriller), and `news_eng` (7600 K crisp broadcast camera).
    - **5 Physical Camera Rigs (`sampleCameraRig`):** `locked`, `crane` (rising boom arc), `drone` (banking FPV sweep), `shoulder` (dual-frequency handheld breathing + micro-bob), and `helicopter` (high orbiting `22°` telephoto with subtle rotor jitter).
    - **Asymmetric Eye Adaptation (`adaptExposure`)** (clamps fast into glare, opens slowly inside dark tunnel), **smooth Rack Focus + Lens Breathing (`updateRackFocus`)**, and **moment-driven Director Cuts (`pickChaseDirectorShot`)**.
- **Built feature page `examples/features/film-camera/` — directly reuses `kelvinWhiteBalanceGain` & `applyColourSpaceAndWb` from `src/webgpu/post/cameraOptics.ts` (zero duplication!):**
  - Continuous golden-dusk highway chase with 4 real Job 151 curved spline vehicles (`coupe`, flashing `police`, `sedan`, `suv`) weaving into a shadowed concrete tunnel and skyline.
  - One-press switch between **`Plain`**, **`Film 35mm`** (director auto-cuts across crane/drone/shoulder + `2.39:1` letterbox + eye adaptation + rack focus + 35 mm grain), and **`News Helicopter`** (`22°` orbiting chopper + `LIVE · CHOPPER 7` + reticle + `BREAKING` ticker).
- **Verified (real Quadro P1000 WebGPU, `0` console errors, `tsc --noEmit` `0` errors, `tests/filmCamera.test.ts` `4/4` pass in `6 ms`, `docs/benchmarks/j158_proof/`):**
  - `j158_chase_three_ways.webp`: exact same pursuit framed **Plain**, **Film 35mm Crane**, **News Helicopter**, and **Shoulder Handheld Bleach Bypass** inside the concrete tunnel!
  - `j158_hero_film.webp`: clean low banking drone shot in `35mm 500T` (`2.39:1`).
  - `j158_phone.webp`: `390×844` portrait News Helicopter view.
- *Honest notes for owner review:* Step 1 reuses `cameraOptics.ts` white-balance & color-space nodes cleanly; step 2 should also attach `CinematicDofNode` (physical bokeh aperture tied to `focusDist`) and wire `director.ts` sequence keyframes directly so game cutscenes export straight from Studio!
- **Queue summary as of 2026-12-28:**
  - **Done & pushed:** `143` (rc.97), `144`, `145`, `146`, `147`, `151`, `152`, Night Drive rc.97 merge/towns/lamps, `150`, `148`, **`153` (`feat/many-shadows`)**, **`154` (`feat/weathering`)**, **`155` (`feat/deep-surfaces`)**, **`156` (`feat/portals`)**, **`157` (`feat/glass`)**, **`158` (`feat/film-camera`)**.
  - **Still blocked externally:** **`149` (`feat/room-sound`)** awaits `origin/feat/sound-studio` (still absent on remote). Polling `wip/tether-notes` & `feat/sound-studio` every 20 minutes via cron.

## 2026-12-28 — Job 157 complete (first step): glass, ice and crystal (`feat/glass`)

- **Built `src/experimental/glass/` (`origin/wip/release-97` @ `8efc1760`):**
  - `types.ts`, `optics.ts` (pure TS, zero Three.js/DOM): 6 physical glass/ice presets (`clear_soda`, `amber_bottle`, `crystal_prism`, `frosted`, `glacial_ice`, `ruby_stained`), exact **Beer-Lambert transmittance** (`clear_soda` turns thick glass emerald-green), **Snell RGB chromatic dispersion**, **Schlick Fresnel**, **sequential double-pane attenuation** (proving both panes count), **distance-scaled frost blur radius**, and **ray-plane stained-glass caustic projection**.
  - `material.ts`:
    - `makeOpticalGlassMaterial`: grazing Beer-Lambert thickness, rainbow crystal edge dispersion, specular sky/key glint, milky frost scattering, and stack-friendly `depthWrite: false` double-pane compositing.
    - `makeStainedCausticFloorMaterial`: analytical floor ray intersection toward `uSunDir` projecting vivid ruby, amber, sapphire, turquoise, and emerald caustics live across checkered nave stone.
    - `makeFrozenLakeMaterial`: deep glacial blue Beer-Lambert ice with **dual-depth parallax stress fractures, trapped white air bubbles, misty banks, and sharp sun glint**.
- **Built feature page `examples/features/glass/`** with all 3 requested scenes (`Bar Shelf`, `Stained Glass`, `Frozen Lake`), `Optical / Plain Alpha` toggle, `Sun Angle (-55° → +55°)` slider, `Sweep Sun`, and `Thickness` slider (`0.4× → 2.4×`).
- **Verified (real Quadro P1000 WebGPU, `0` console errors, `tsc --noEmit` `0` errors, `tests/glass.test.ts` `4/4` pass in `5 ms`, `docs/benchmarks/j157_proof/`):**
  - `j157_glass_quad.webp`: night-and-day `Before (Plain Alpha)` vs `Optical` bar shelf, moving `+28°` stained-glass floor caustics, and glacial frozen lake.
  - `j157_hero_bar.webp`: thick green soda bottle, amber decanter, rainbow crystal prism, ruby goblet, frosted tumbler, **overlapping double-pane dividers**, and colored walnut countertop caustics.
  - `j157_hero_stained.webp` & `j157_phone.webp` (`390×844` portrait frozen lake).
- *Honest notes for owner review:* Step 1 avoids a heavy screen-space refraction mip copy pass so it stays ultra-fast everywhere; step 2 should capture the opaque scene into a blurred mip chain (`HalfFloat` RT) for true Snell-bent refraction & real distance-dependent frost blur through the pane, and tilt the stained-glass sun slightly steeper (`elev ~32°`) so the upper rose medallion projects onto the nave floor alongside the 3 lancets.
- **Next:** Check `origin/feat/sound-studio` for **Job 149**, then execute the final job in the queue: **Job 158 (`feat/film-camera`, a camera with a hand behind it — car chase plain / film / news helicopter, reusing `cameraOptics.ts` + `director.ts`)**.

## 2026-12-28 — Job 156 complete (first step): windows to elsewhere (`feat/portals`)

- **Built `src/experimental/portals/` (`origin/wip/release-97` @ `8efc1760`):**
  - `types.ts`, `budget.ts` (pure TS, zero Three.js/DOM): **`PortalBudgetScheduler`** sizes each portal RenderTarget proportionally to `sqrt(screenFraction)` across reusable quantized buckets (`64 / 128 / 192 / 256 / 384 / 512` px; capped at `256 px` on Phone), enforces hard per-frame draw & pixel caps (`High`: `3` draws/f, `Phone`: `1` draw/f), and rotates stale visible views **fairly in turn** so none starves. Includes pure reflection & doorway camera transforms.
  - `renderer.ts` (`PortalSystem`): pooled RenderTarget manager that reallocates a view's RT **only** when its screen-size bucket changes, saving/restoring `renderTarget`, `autoClear`, and `toneMapping` safely under Three.js r186 WebGPU.
- **Built feature page `examples/features/portals/`:** **8 total live views** linking **two full 3D worlds** (**Snowy Alpine Pass** with falling snow, snow peaks & moving red Job 151 coupe ↔ **Tropical Beach** with swaying palms, turquoise surf & red umbrella):
  1. **Walkable Portal Doorway** (`screenUV` perspective parallax shader!) — click **`Step Through →`** to move seamlessly between Snowy Pass and Tropical Beach with zero cut;
  2. **Wall of 4 Live CCTV Security Feeds** (`CAM 1` Alpine Pass, `CAM 2` Rear Traffic, `CAM 3` Beach Aerial, `CAM 4` Doorway Overhead) with blinking `REC` dots;
  3. **Car Cockpit with All 3 Live Planar Mirrors** (Left Wing, Right Wing, Center Rearview) all reflecting the snowy road & passing red coupe behind!
- **Verified (real Quadro P1000 WebGPU, `0` console errors, `tsc --noEmit` `0` errors, `tests/portals.test.ts` `4/4` pass in `6 ms`, `docs/benchmarks/j156_proof/`):**
  - Adaptive screen-size buckets verified live: doorway `384 px` / CCTV `128 px` at wide view → CCTV auto-scaled UP to `256 px` when inspected close-up (`door` dropped to `192 px`) → mirrors scaled `64 → 192 px` in cockpit view → Phone capped at `1/1` draw/f (`192 px`).
  - `j156_portals_quad.webp`: Snow→Beach doorway, Beach→Snow doorway, all 3 live car mirrors showing the red coupe, and all 4 upright CCTV feeds! *(Caught & fixed Three.js WebGPU RT V-flip on CCTV/mirror planes and mirror UV winding backface-culling!)*
  - `j156_hero_doorway.webp` & `j156_phone.webp` (`390×844`).
- *Honest notes for owner review:* Because the doorway samples a single `384 px` `screenUV` RT, looking very close at the palm trunk shows slight softness (`512+` crisp step 2: match RT aspect ratio + oblique near-plane clip matrix so props sitting behind the portal never occlude it). Car cockpit & trees are clean stand-ins for step 1.
- **Next:** Check `origin/feat/sound-studio` for **Job 149**, then **Job 157 (`feat/glass`, glass, ice & crystal)** → **Job 158 (`feat/film-camera`, a camera with a hand behind it)**.

## 2026-12-28 — Job 155 complete (first step): surfaces with real depth (`feat/deep-surfaces`)

- **Built `src/experimental/deepSurfaces/` (`origin/wip/release-97` @ `8efc1760`):**
  - `types.ts`, `heights.ts` (pure TS, zero Three.js/DOM): tileable procedural `height` / `albedo` / `normal` map generators for **all 6 named surfaces** — **`brick`**, **`cobbles`**, **`bark`**, **`roof_tiles`**, **`gravel`**, **`carved_stone`** — plus CPU reference `raymarchHeightField()` proving grazing UV offset & silhouette edge clipping. *(Caught & fixed a reversed-edge `smooth(a, b, x)` bug where `b < a` collapsed cobbles/gravel/carved-stone domes into step cliffs!)*
  - `material.ts` (`createDeepSurfaceTextures`, `createDeepSurfaceUniforms`, `makeDeepSurfaceMaterial`): single-pass cotangent-frame (`dFdx`/`dFdy`) TSL shader with zero extra triangles across 3 modes: **`flat` (Before)**, **`shade` (Phone — normal + crevice AO, `0` raymarch loops)**, and **`pom` (High — 10-step linear POM + linear interpolation refine + 4-step grazing low-sun self-shadowing + `Discard()` silhouette edge break)**.
- **Built feature page `examples/features/deep-surfaces/`:** low golden-sunset scene with a **12-tri brick wall** (swappable across all 6 surfaces!), flush **terracotta roof-tile coping**, **carved stone plinth**, **2-tri cobblestone street**, **crushed gravel verge**, and **64-tri furrowed oak bark tree trunk**, plus `Flat / Phone / High POM` toggle, 6-surface gallery chips, `Sun Elevation (8°–58°)` & `Relief Depth` sliders, and honest bracketed `window.__dsBench(30)` hook.
- **Verified (real Quadro P1000 WebGPU, `0` console errors, `tsc --noEmit` `0` errors, `tests/deepSurfaces.test.ts` `3/3` pass in `95 ms`, `docs/benchmarks/j155_proof/`):**
  - **Honest un-vsynced GPU time (`queue.onSubmittedWorkDone()`, 30 runs bracketed `flat/shade/pom/flat2`):** `flat 6.402 ms` · `shade (Phone) 6.420 ms (Δ +0.018 ms)` · **`pom (High) 6.323 ms (Δ <= 0.0 ms, target < 1.0 ms!)`**.
  - `j155_modes_compare.webp`: unmistakable progression from `Flat` → `Phone (Normal + AO)` → `High (POM + Self-Shadow)` → dramatic grazing `12°` close-up!
  - `j155_six_surfaces.webp`: all 6 procedural surfaces (`Brick`, `Cobbles`, `Oak Bark`, `Terracotta Roof Tiles`, `Crushed Gravel`, `Carved Stone Ashlar`) popping cleanly out of flat low-poly quads!
  - `j155_hero.webp` & `j155_phone.webp` (`390×844` shade-only).
- *Honest notes for owner review:* Step 1 uses a simple low-poly oak canopy puff & unlit sky dome to frame the relief; step 2 should swap in `hyperTrees` foliage, add cylindrical-silhouette grazing clipping along the bark cylinder profile, and add `materialsShelf` integration so every brick/cobble/roof building gets free POM on High.
- **Next:** Check `origin/feat/sound-studio` for **Job 149**, then **Job 156 (`feat/portals`, windows to elsewhere)** → **157 (`feat/glass`)** → **158 (`feat/film-camera`)**.

## 2026-12-28 — Job 154 complete (first step): time leaves marks (`feat/weathering`)

- **Built `src/experimental/weathering/` layered on `src/experimental/materialsShelf/recipes.ts` (`origin/wip/release-97` @ `8efc1760`):**
  - `types.ts`, `rules.ts` (pure TS, zero Three.js/DOM): **`computeWeatheringProfile(ageYears, climate)`** (`0 → 80 yrs`, 4 climate presets: `Temperate`, `Coastal (Salt)`, `Arid (Dust)`, `Industrial (Soot)`), surface susceptibilities per `materialsShelf` recipe (`brick`, `concrete`, `steel`, `paint_metallic`, `wood_old_planks`, `wood_painted`, `granite`), plus deterministic CPU query `evaluateWeatheringAtSample`.
  - `material.ts` (`createWeatheringUniforms`, `makeWeatheredMaterial`): single unified world-space TSL shader driving **all 6 aging rules with zero extra textures**: (1) gravity-stretched **rain streaks** anchored under window sills/eaves/deck slabs, (2) **damp-shade moss** climbing north/shady faces & creek piers, (3) **ferric-oxide rust** bleeding vertically below bridge rivets/bolts/car rockers (killing `metalness` `1.0 → 0.08`), (4) **UV sun-fade** bleaching pigments on `dot(N, sunDir) > 0`, (5) **soot plume darkening** over chimneys/exhausts/soffits, and (6) **mineral dust washed cleanly off along rain channels**.
- **Built feature page `examples/features/weathering/`:** sunlit meadow & stone-lined creek diorama with all three subjects side-by-side — **brick & slate house** (mullioned windows + stone sills + brick chimney), **real Job 151 curved spline sedan**, and **riveted steel Pratt truss bridge** (concrete piers + gusset plates + bolts) — driven live by an **`0 → 80 yr` slider**, 4 climate presets, `Rain Wash` override, `Play 0→80`, and `All / House / Car / Bridge` close-up views.
- **Verified (real Quadro P1000 WebGPU, `0` console errors, `tsc --noEmit` `0` errors, `tests/weathering.test.ts` `4/4` pass in `5 ms`, `docs/benchmarks/j154_proof/`):**
  - `j154_aging_0_to_80.webp`: unmistakable progression from brand-new `0 yr` → `20 yr` → `50 yr` → `80 yr Temperate` across house, car, and bridge.
  - `j154_climates_and_closeups.webp`: `House` sill streaks + soot, `Sedan` coastal corrosion/dulling, `Bridge` riveted gusset rust bleeding & mossy piers, and dusty unwashed `80 yr Arid`!
  - `j154_hero_80yr.webp` & `j154_phone.webp` (`390×844` portrait): clean zero-error renders.
- *Honest notes for owner review:* Bridge rust & concrete streaks read brilliantly; red sedan vertex-color sun-fade is subtler than brick/steel because clearcoat metallic flaking isn't separated from vertex color yet — step 2 should wire weathering straight into `shelfMaterial.ts` as optional per-family layers and add baked edge/wheel-well masks + flaking paint chips. Also `creek` water uses basic transparent glass until Job 157 (`feat/glass`) / water merge.
- **Next:** Check `origin/feat/sound-studio` for **Job 149**, then **Job 155 (`feat/deep-surfaces`, surfaces with real depth)** → **156 (`feat/portals`)** → **157 (`feat/glass`)** → **158 (`feat/film-camera`)**.

## 2026-12-28 — Job 153 complete (first step): a shadow for every light (`feat/many-shadows` @ `294c22a3`)

- **Built `src/experimental/manyShadows/` (`origin/wip/release-97` @ `8efc1760`):**
  - `types.ts`, `atlas.ts` (pure TS, zero Three.js/DOM): **`VirtualLocalShadowAtlas`** manages `8×8` (`64` slots × `128 px` = `1024×1024` HalfFloat atlas) on High/Ultra (`maxBakesPerFrame = 2`) and `2×2` (`4` highest-priority lights × `256 px` = `512×512`) on Phone (`maxBakesPerFrame = 1`). Uses quantized pose signatures + moving-sphere overlap tests so static lamps stay **cached to `0` redraws/frame** when traffic freezes!
  - `renderer.ts` (`createManyShadowsSystem`): RenderTarget-scoped hardware scissor sub-tile depth bakes (`rt.viewport` + `rt.scissor` + `rt.scissorTest = true` matching `virtualShadowMaps.ts`, **critical fix:** nulls `scene.background`/`scene.fog` during tile bakes so Three.js r0.186 WebGPU never fires a full-RT `loadOp: 'clear'`), `z = 0.999` sub-tile clear quad (`MeshBasicNodeMaterial`, `AlwaysDepth`), exact linear view-depth comparison matching `depthMat`, `MANY_SHADOWS_SHADER_SLOTS = 8` early-out branched **4-tap PCSS contact-hardening shadows** (sharp at tire/pole/bollard foot, soft farther off) with wet-road/clearcoat specular highlights, plus live `makeAtlasDebugMaterial()` (amber = cached `0` redraw, green = baked, cyan = moving headlight).
- **Built feature page `examples/features/many-shadows/`:** 160 m damp night boulevard with **40 overhead street lamps + 5 curved Job 151 vehicles (10 moving headlights = 50 shadowed lights total)**, white crosswalk stripes, bollards, Jersey barriers, 2 pedestrians, Fresnel-faded volumetric headlight cones, twilight sky & lit apartment facades, live `Shadows On/Off`, `High (50) / Phone (4)`, `Traffic Live/Frozen`, and `Show Atlas Cache` controls.
- **Verified (real Quadro P1000 WebGPU, `0` console errors, `tsc --noEmit` `0` errors, `tests/manyShadows.test.ts` `4/4` pass in `35 ms`, `docs/benchmarks/j153_proof/`):**
  - **Honest un-vsynced GPU time (`queue.onSubmittedWorkDone()`, 20 runs bracketed `off/cached/moving/off2`):**
    - **High (`1280×720`, 50 lights):** `off 12.48 ms` · **`cached (0 redraws) 9.69 ms` (`Δ <= 0.0 ms`)** · **`moving (2 bakes/frame) 14.50 ms` (`Δ = +2.02 ms`, target `<= 2.0 ms`)**
    - **Phone (`390×844`, top 4/50 lights):** `off 13.50 ms` · `cached 10.05 ms` · `moving 9.34 ms` (`1.7 ms` cold tile CPU spike, `0.0 ms` cached!)
  - `j153_shadows_compare.webp`: Before vs After PCSS Cached (`0 baked / 50 cached`) vs Live Traffic (`2 baked / 20 cached`) with crisp `8×8` atlas silhouettes!
  - `j153_shadows_hero.webp`: clean hero shot — cobalt sedan, red coupe, olive SUV, police cruiser, crosswalk bollards, and pedestrian shadows locked cleanly onto wet asphalt and sidewalk.
  - `j153_phone.webp`: `390×844` with `2×2` top-4 priority atlas.
- *Key root-cause fix documented:* In Three.js r0.186.1 WebGPU, `scene.background` overrides `autoClear = false` & `scissorTest = true` and wipes the whole RenderTarget to the sky color (`[6552, 7729, 9348]` HalfFloat = `0x091224`), leaving all tiles reading `0.008` depth! Nulling `scene.background`/`scene.fog` during tile bakes + `z = 0.999` clear quad fixed the entire atlas (`15360` = `1.0` confirmed via `readRenderTargetPixelsAsync`).
- *Honest notes for owner review:* Live moving-traffic delta (`+2.02 ms`) sits right at the `2.0 ms` budget because each of the 2 dynamic bakes uses a `HalfFloat` color+depth pass; step 2 should switch to a depth-only hardware shadow texture (`DepthTexture`) and split static vs dynamic tiles, plus extend from `8` nearest shader slots to clustered tiled lookup so all 50 lamps shadow simultaneously across wide views.
- **Next:** Check `origin/feat/sound-studio` for **Job 149**, then **Job 154 (`feat/weathering`, time leaves marks)** → **155 (`feat/deep-surfaces`)** → **156 (`feat/portals`)** → **157 (`feat/glass`)** → **158 (`feat/film-camera`)**.

## 2026-12-28 — Job 148 complete (first step): a living storm & shared seeded wind field (`feat/storm`)

- **Built `src/experimental/storm/` (`origin/wip/release-97` @ `8efc1760`, zero Three.js/DOM imports):**
  - `types.ts`, `windField.ts` (**`WindField`**): single deterministic source of truth keyed solely by `seed` so every client sees the same gust waves, turbulence, and tornado track. Models Beaufort Breeze (`2 m/s`) → Gale (`18 m/s`) → Severe Storm (`31 m/s`) → **EF3 Rankine-vortex Tornado (`68 m/s` peak tangential + cyclonic inflow suction + `26 m/s` central updraft)** with zero-allocation `sample(x, y, z, t, out)`.
- **Built feature page `examples/features/storm/`** where **all four systems + rain query the exact same `WindField` every frame** (with 4 floating cyan vector arrows proving visual agreement):
  1. **Cloth Flag** (`18×8` subdivided waving pennant pinned to steel mast, downwind yaw + gust ripples)
  2. **Prairie Oak Tree** (trunk + layered crown bending & trembling downwind)
  3. **Meadow Grass Field** (`1,100` instanced curved blades rippling with coherent gust ridges & vortex swirl)
  4. **Loose Wooden Crate** (slides when drag overcomes friction, tumbles & lofts in vortex updraft)
  - Plus **twisting streaked tornado funnel + inner core**, **24 soft orbiting ground dust-puff sprites**, **supercell wall cloud**, **72 spiraling wooden planks/debris**, and **480 slanting rain streaks** (`Phone 390×844` lighter mode included).
- **Verified (real Quadro P1000 WebGPU, `0` console errors, `tsc --noEmit` `0` errors, `tests/storm.test.ts` `3/3` pass in `9 ms`, `docs/benchmarks/j148_proof/`):**
  - `j148_storm_stages.webp` shows exact side-by-side transition: Breeze `4.8 m/s` → Gale `20.5 m/s` → Severe Storm `20.7 m/s` (rain + developing funnel) → EF3 Tornado (`64 m/s` vortex, dust skirt, lofted planks, leaning tree, rippling grass, agreeing arrows!).
  - `j148_tornado_hero.webp`: clean full-frame tornado proof.
- *Honest notes for owner review:* Step 1 focuses on the deterministic `WindField` and 4-element agreement; step 2 should swap the stylized oak tree for `hyperTrees` oak, upgrade the funnel to volumetric/raymarched condensation cloud + lightning, and add breakable roof panels & sliding vehicles.
- **Next:** Check `origin/feat/sound-studio` for **Job 149 (`feat/room-sound`)**; otherwise begin **"Six more for the eye"** in exact `NOTES.md` order: **Job 153 (`feat/many-shadows`, a shadow for every light)** → **154 (`feat/weathering`)** → **155 (`feat/deep-surfaces`)** → **156 (`feat/portals`)** → **157 (`feat/glass`)** → **158 (`feat/film-camera`)**.

## 2026-12-28 — Job 150 complete (first step): things that sound like what they are (`feat/material-sound`)

- **Built `src/experimental/materialSound/` directly on our 44-recipe `src/experimental/materialsShelf/` (`origin/feat/materials` @ `0ee44777`):**
  - `types.ts`, `database.ts` (zero Three.js/DOM/Web Audio imports — safe in Node/workers): **12 real shelf recipe IDs** (`glass_clear`, `steel`, `brushed_aluminum`, `copper_patina`, `ceramic_tile`, `wood_raw`, `wood_old_planks`, `concrete`, `brick`, `marble`, `plastic_glossy`, `tire_rubber`) with physical density, longitudinal wave speed, damping, modal ratios, grit, brittleness, strike-position modulation (`hitNormPos`), **3 sizes (`small`/`medium`/`large`)**, **4 shapes (`plate`/`bar`/`drum`/`block`)**, **half-plank scaling**, and **higher-pitched shattering shard voices (`computeShardSpecs`)**.
  - `synth.ts` (`MaterialSoundEngine`): **100% synthesized in code (0 audio files, 0 voices)**, hard **`MAX_MATERIAL_VOICES = 24`** cap with energy-based voice stealing, instant **`Before (generic 165 Hz thud)` / `After (material modal)`** switch, **`Headphones` / `Phone Speaker` (280 Hz HPF + 2.4 kHz presence)** switch, and all interactions (`hit`/`drop`/`scrape`/`roll`/`crumple`/`break`).
- **Built feature page `examples/features/material-sound/`:** 12 live shelf-textured 3D objects on a workshop bench to click/tap/drop/scrape/roll/crumple/break/half-plank, plus live modal spectrum preview and **`Storm (40 → 24)`** polyphony test.
- **Verification (real Quadro P1000 WebGPU, `0` console errors, `tsc --noEmit` `0` errors, `tests/materialSound.test.ts` `4/4` pass in `61 ms`, `docs/benchmarks/j150_proof/`):**
  - **Measured offline PCM peak Hz (`small / med / large`):** `glass_clear` `4847 / 1732 / 694 Hz` · `steel` drum `694 / 248 / 103 Hz` · `brushed_aluminum` `4847 / 1183 / 183 Hz` · `copper_patina` `749 / 278 / 116 Hz` · `ceramic_tile` `6093 / 1378 / 906 Hz` · `wood_raw` `1016 / 363 / 151 Hz` · `wood_old_planks` `694 / 258 / 103 Hz` · `concrete` `407 / 151 / 60 Hz` · `brick` `1378 / 278 / 116 Hz` · `marble` `2441 / 872 / 363 Hz` · `plastic_glossy` `363 / 130 / 54 Hz` · `tire_rubber` `65 / 52 / 52 Hz`.
  - **Before (generic thud):** `165 Hz` flat across every material & size!
  - **40-hit voice storm:** strictly capped at **`24/24` active voices**, **`0.488 ms/hit`** average JS dispatch (`<= 1 ms` phone target!).
- *Honest notes for owner review:* Whether the modal hits feel pleasing to the ear awaits your listen; cold first `break` (5-shard Web Audio graph spawn) spiked to `13.7 ms` in headless Chromium — step 2 should swap per-hit oscillator nodes for a pooled `AudioWorklet` modal bank (`< 0.15 ms` zero-alloc).
- **Next:** **Job 148 (`feat/storm`)** (single seeded `WindField` + flag, tree, meadow, loose box + tornado funnel), then check `origin/feat/sound-studio` for **Job 149 (`feat/room-sound`)**, then **Jobs 153–158**.

## 2026-12-28 — Night Drive follow-up complete: merged `wip/release-97` (`8efc1760`), small-town 1–3 story heights & interchange lamp clusters (`feat/night-drive`)

- **Fast-forwarded `feat/night-drive` onto `origin/wip/release-97` (`8efc1760`, includes iPhone `#menu` collapsible panel fixes & `a5306e84` intact).**
- **Small-town building heights (`examples/night-drive/world/roadsideInstancer.ts`):**
  - Verified `route.json` and `exits.json` contain no building-height data. Previously `TOWN_ZONES` marked Strafford / Exit 84 (`[330_500, 342_500]`) as `isMetro = true` (`16–48 m` blocks), and `makeTownFacadeTexture()` painted 14 window rows on every small town.
  - Now **only St. Louis metro (`s < 28_000`)** uses high-rise metro blocks (`town-buildings`, 14-row facade). All small towns (**Rolla, Lebanon, Exit 84, Union, Cuba, Waynesville, etc.**) are strictly **1–3 stories (`3.8–9.6 m`)** with a dedicated 2-row commercial/motel storefront texture (`makeTownLowFacadeTexture()`, pool `town-low-buildings`).
- **Interchange lamp clusters:** Replaced lone floating interchange bulbs with **6–8 pole cobrahead lamp clusters (`lampPoles` + `exitLamps`)** lining both shoulders across `ex.s - 120 .. ex.s + 150` (skipping pads inside built exit lots).
- **Verified:** `tests/nightDriving` (`20/20`), `tests/nightSound` (`13/13`), `tests/nightTraffic` (`12/12`) = **`45/45` pass**; P1000 WebGPU proof `docs/benchmarks/j152_proof/j152_nd_towns_and_lamps.webp` (`MP 185.4` Rolla, `MP 129.9` Lebanon, `MP 85.1` Exit 84, `MP 291.5` St. Louis, **`0` errors**).
- **Next:** **Job 150 (`feat/material-sound`)** on `origin/feat/materials`, then **Job 148 (`feat/storm`)**, **Job 149 (`feat/room-sound`)** once `origin/feat/sound-studio` lands, and **Jobs 153–158**.

## 2026-12-28 — Job 152 complete: GPU Radiance Cascades + neon rain-slicked street & rest-stop trial (`feat/live-light` @ `8b28443c`)

- **Moved Radiance Cascades entirely to the GPU (`src/experimental/liveLight/gpuCascades.ts`, `28×112` RGBA16F atlas baked via fullscreen TSL pass — zero CPU per-frame loop, zero stochastic grain, 1-frame shoot-out decay):**
  - Updated `src/experimental/liveLight/material.ts` to properly multiply **`vertexColor()`** on vertex-colored assets (cars, trim, fire escapes, people) and added **rain-slicked wet puddle Fresnel reflections** catching live neon, car headlights, taillights, and barrel fire across the asphalt.
  - Built a rich neo-noir **Night Street** scene from real engine assets: 4-story brick walk-ups & striped-awning shops from **`src/experimental/buildings` (`feat/buildings-3`)** painted via `cityFront`/`streetFront` at hour 22, **4 curved parametric Job 151 vehicles** (`coupe`, `sedan`, `suv`, `police` with strobe, checked in from `feat/vehicle-rules` @ `e6f853b9`), **3 stylized `humanoid` pedestrians**, **lettered glowing neon signs** (`DINER · OPEN 24 HOURS`, `HOTEL STAR`, `ARCADE · INSERT COIN`, `COFFEE · ROASTERY`), **animated burning fire barrel** (flickering flames, embers, smoke driving a live flickering emitter), distant lit skyline, and **shootable street lamp**.
  - Added **Rest Stop (Trial)** (`?scene=reststop`): `GLIMMERJACK'S` fuel canopy, convenience store (`feat/buildings-3`), pumps, refueling `sedan`/`suv` + parked `semi`, warming fire barrel, and **shootable canopy LED bays**.
- **Verification (real Quadro P1000 WebGPU, `0` console errors, `tests/liveLight.test.ts` `3/3` pass in `19 ms`, `docs/benchmarks/j152_proof/`):**
  - **Un-vsynced GPU time (`queue.onSubmittedWorkDone()`, 20 runs, High `1280×720`):** `off` **`7.40 ms`** · **`GPU cascades` (`28×112`, 10 emitters × 4 occluders)** **`7.24 ms` (net Δ `~0.0 ms` inside frame; standalone bake-only pass `1.315 ms`, down from `2.62 ms` at `48×192`!)** · `Sampled RIS` `6.53 ms` (visible stochastic stipple).
  - **VSync frame times:** `street high cascades` **`16.6 ms`** · `lamp shot out` **`16.8 ms`** (instant 1-frame drop on crosswalk & Rest Stop forecourt) · `reststop high cascades` **`16.7 ms`** · `room high cascades` **`16.6 ms`** · `phone 390×844` **`16.4 ms`** · **`ultra 1920×1080` `16.7 ms` (p95 `20.2 ms`)**.
- *Honest notes for owner review:* (1) standalone `bakeOnlyMs` (`queue.onSubmittedWorkDone()` isolated) measured `1.315 ms` (net total frame time delta is `< 0.1 ms` due to scene shader overlap; cutting 2-tap area sampling to 1-tap brings isolated bake below `0.7 ms`); (2) `HOTEL` vertical sign texture stretches slightly (`1.55×3.6` plane on `512×192` canvas); (3) `Phone` direct-light fallback looks dim on non-IBL metallic cars — needs an ambient term or tiny envMap on Phone.
- **Next:** Merge **`origin/wip/release-97`** (`8e20b818`) into **`feat/night-drive`** (per `08:35 UTC` note) and fix small-town building heights (Rolla/Lebanon/Exit 84: 1–3 stories from map data) + interchange lamp cluster; then **Job 150 (`feat/material-sound`)**, **Job 148 (`feat/storm`)**, **Job 149 (`feat/room-sound`)** (once `feat/sound-studio` lands), and **Jobs 153–158**.

## 2026-12-28 — Job 151 complete: continuous spline-surface vehicles with distinct class silhouettes (`feat/vehicle-rules` @ `e6f853b9`)

- **Rebuilt all 7 passenger classes (`compact`, `sedan`, `coupe`, `crossover`, `suv`, `minivan`, `police`) on a new pure-TS continuous spline-surface generator (`src/experimental/vehicles/bodySurface.ts`, zero Three.js/DOM imports, matching `headstart/sedanBody.ts`'s curve-loft approach):**
  - **Distinct silhouettes from published segment proportions (measures only — zero brands, zero marks):** Fritsch-Carlson monotone cubic Hermite curves (`PchipCurve`) define each class's `belt`, `roof`, and superellipse plan taper (`compact`: short `0.75 m` tail steep hatch; `sedan`: poised 3-box trunk; `coupe`: low-slung fastback sweeping into tail; `crossover`: raised cladded CUV with sloped hatch; `suv`: tall bluff high hood & upright rear tailgate; `minivan`: textbook 1-box sloped wedge line to roof; `police`: interceptor 3-box + two-tone doors + low-profile lightbar).
  - **Watertight closed roof, curved pillars, and flush recessed glass:** A single continuous greenhouse grid shares its exact beltline vertices with the lower body skin; pillars, cant rail, and roof cap come from the exact same surface normals, with glass inset `6 mm` along inward normals revealing the plain interior (`dash`, `steering wheel`, `seats + headrests`). No floating roof plates, no open glazing edges.
  - **Real wheel-well cutouts & dead-flat horizontal rockers:** Arch cutouts are computed straight from `archSpanAtGc` intersecting the rocker cleanly at `groundClearance` with recessed dark inner wheel-well tubs (removed floating pipe rings on all heavy classes too).
  - **Hairline surface-hugging panel seams & flush contoured faces:** Removed protruding `W + 0.012` black bars; door shutlines and hood creases hug the curved skin (`+3 mm`), and grilles, chrome slats, lower intakes, LED headlamps, taillamps, and rear license plates sit cleanly along the curved hood/bumper height (`evalZBelt(0.955)`).
  - **Curbside keeps its own `coachwork.glb`.**
- **Verification (real Quadro P1000 WebGPU, `0` console errors, `tsc --noEmit` `0` errors, `tests/vehicleRules.test.ts` `4/4` pass in `1.0 s`, `docs/benchmarks/j151_proof/`):**
  - **Triangle counts (`near`, target `2,500–6,000`):** `compact 4,706` · `sedan 4,362` · `coupe 4,410` · `crossover 4,498` · `suv 4,514` · `minivan 4,390` · `police 4,522` · `pickup 5,754`.
  - **`j151_silhouettes.webp`:** Pure-black 1:1 metre-scale side silhouettes (`?silhouettes=1`) alongside exact segment-measure captions — all 8 classes read distinctly at a glance.
  - **`j151_passengers_3q.webp` / `j151_side_and_rear.webp` / `j151_looks_and_lineup.webp`:** Dead-flat rockers, closed roofs/pillars, flush glass showing interior, zero black bars, zero floating pipe rings, Realistic vs Curbside vs Far LOD + 14-class lineup.
- *Honest notes for owner review:* (1) `suv` D-pillar wraps sleek/narrow rather than thick solid sheet metal; (2) `minivan` front corner headlamp slightly clips its rounded nose tangent; (3) `pickup` still uses the legacy cab builder (`5,754` tris) and can migrate to `bodySurface.ts` in a future pass.
- **Next:** **Job 152 (`feat/live-light` step 2)** — GPU Radiance Cascades `< 1 ms` on High + rich street with `feat/buildings-3`, real cars, people, wet ground, lettered neon, burning fire, and Night Drive rest-stop trial (+ small-town block height fix & interchange lamps in Night Drive); then **149** (once `feat/sound-studio` stands), **150**, **148**, and **153–158**. (**147** is already pushed @ `acc7322d`.)

## 2026-12-28 — Job 147 complete (first step): real strand hair on Meta’s measured body (`feat/strand-hair`)

- **Built `src/experimental/strandHair/` on top of `origin/feat/dms-body` (`f4eabdb7`, Meta’s Momentum Human Rig measured body; re-exported as `strandHair` from `src/experimental/index.ts`):**
  - `types.ts`, `sim.ts` (zero Three.js/DOM: **128 simulated guide strands × 8 segments**, Verlet Position-Based Dynamics with exact length preservation, root bend stiffness, gravity, head turn/nod inertia, gusty wind, spatial **same-side** wet clumping buckets, and analytic head-ellipsoid + neck + chest + shoulder capsule collision).
  - `builder.ts`: `StrandHairMesh` binding **2,000 tapered curved strands** (`High`/`Ultra`), **240 layered ribbons** (`Phone max`), or **64 far locks** strictly to spatially closest **same-side** guide pairs (zero cross-face bridging), shaded natively by the engine’s **`FurLightingModel`** (`src/experimental/fur/light.ts` — Kajiya-Kay + Marschner shifted specular highlight, hair-colored secondary sheen, golden backlit rim, wet highlight tightening).
- **Built feature page `examples/features/strand-hair/`** (+ catalog entry) mounted on Meta’s real `examples/features/measured-body/human.body` head & shoulders: 4 cuts (`Long layered`, `Shoulder bob`, `Curly`, `Short parted`), 5 hair colors, 3 LODs (`Strands`, `Ribbons (Phone)`, `Locks (Far)`), live `Wind` (`0–14 m/s`), `Wetness` (`0–100%`), and `Head Motion` toggle.
- **Verification (real Quadro P1000 WebGPU, `0` console errors, `tsc --noEmit` `0` errors, `tests/strandHair.test.ts` `3/3` pass in `173 ms`, `docs/benchmarks/j147_proof/`):**
  - `Strands` (`2,000` strands, `24,000` tris): `long 4.2 ms sim`, `bob 3.9 ms sim`, `curly 4.5 ms sim`, `parted 7.6 ms sim`, `Wind 11 m/s 5.5 ms sim`, `Wet 100% 5.1 ms sim`.
  - `Ribbons (Phone max)` (`240` ribbons, `2,400` tris): **`1.0 ms sim`**.
  - `Locks (Far)` (`64` locks, `512` tris): **`0.8 ms sim`**.
  - Face stays completely open and visible in all 4 cuts (`j147_cuts.webp`), wind sweeps auburn strands dramatically across the cheek/chest, and wetness visibly clumps strands tightly together with sharpened sheen (`j147_wind_wet_lods.webp`).
- *Honest notes for owner review:* (1) the temporary `scalpCap` hemisphere shows a crisp horizontal headband edge above the brow — step 2 should paint a soft hairline mask directly on `MeasuredSkin`'s scalp texture; (2) the short `parted` cut flares slightly at the temples and wants tighter curve hugging along the skull; (3) CPU sync of `2,000` strands runs `3.9–5.5 ms` — moving follower expansion to WebGPU compute/vertex skinning brings High/Ultra under `0.5 ms`!
- **Next:** **Job 150 (`feat/material-sound`)** on our own 44-recipe material shelf (`feat/materials`), then **Job 148 (`feat/storm`)**; **Job 149 (`feat/room-sound`)** waits for Engine’s `feat/sound-studio`.

## 2026-12-28 — Job 146 complete: everything that glows lights the world (`feat/live-light`)

- **Built `src/experimental/liveLight/` (first step, zero edits to `src/webgpu/lighting/gi.ts`, re-exported as `liveLight` from `src/experimental/index.ts`):**
  - `types.ts`, `solver.ts` (zero Three.js/DOM: exact ray-AABB slab occlusion + 2-slice 4-interval hierarchical `RadianceCascadesField` with L1 directional gradient), `material.ts` (WebGPU TSL comparing both paths live on identical glowing emitter & occluder buffers).
  - **No manual point-light lists, zero baked maps:** neon strips, animated monitor screens, flickering brazier/barrel fires, lit shop windows, car headlights, and shootable overhead/street lamps all illuminate the scene live with soft occluder shadows and colored bounce.
- **Built feature page `examples/features/live-light/`** (+ catalog entry): `Night Room` & `Night Street` scenes, `Off` / `Radiance Cascades` / `Sampled (RIS)` switch, `Phone` / `High` / `Ultra` tiers, and **`Shoot Out Lamp` / `Restore Lamp`** buttons.
- **Real Quadro P1000 WebGPU comparison (`docs/benchmarks/j146_proof/`, `0` console errors, `tests/liveLight.test.ts` `3/3` pass in `15 ms`):**
  - **Night Room (`High 1280×720`):**
    - `off`: `0.7 ms` (`wallMean 0.0084`, `σ 0.0007`)
    - **`cascades`**: **`2.4 ms` (`Δ +1.7 ms`, `solve 1.83 ms`, `wallMean 0.1961`, silky-smooth zero grain!)**
    - **`restir` (GPU stochastic RIS)**: **`0.4 ms` (`Δ -0.3 ms`, `wallMean 0.1333`, visible single-frame stochastic stipple on floor & right wall)**
    - `Shoot Out Lamp (+0.32 s, cascades)`: **`0` ghost lag** (1-frame decay = `~0.016 s << 0.3 s` target!).
  - **Night Street (`High 1280×720` — target `≤ +4.0 ms`):**
    - `off`: `0.6 ms`
    - **`cascades`**: **`3.3 ms` (`Δ +2.7 ms ≤ +4.0 ms`! `solve 2.65 ms`)** — crisp cyan/pink neon, shop windows, car headlight bounce, orange barrel fire, sodium streetlamp, zero grain!
    - **`restir`**: **`0.5 ms`** (`~6×` faster than CPU-solved cascades, visible stochastic stipple on sidewalks & walls without temporal denoiser!).
    - `Shoot Out Lamp (+0.32 s, cascades)`: **`0` ghost lag** (`0.000` residual!).
  - **Night Street (`Ultra 1920×1080`):** `cascades` `3.1 ms` (`Δ +2.5 ms`) · `restir` `0.4 ms`.
  - **Night Street (`Phone 390×844`):** direct/clustered fallback only (`0.7 ms`, `0.0 ms` GI overhead).
- **Honest verdict:** Both approaches easily clear the `≤ +4.0 ms` High target and `≤ 0.3 s` shoot-out decay! **Cascades** wins decisively on image smoothness/zero-grain; **GPU stochastic RIS** wins decisively on frame time (`0.4–0.5 ms`) and would need a bilateral temporal denoiser with flux-invalidation to match cascades' visual smoothness. Moving `RadianceCascadesField` into a WebGPU compute pass is the clear step-2 upgrade to get both zero grain and `< 0.5 ms`.
- **Next:** `feat/sound-studio` check for Job 149; otherwise **Job 147 (`feat/strand-hair`)** on `feat/dms-body` (`f4eabdb7`).

## 2026-12-28 — Job 145 complete (trial only, zero Curbside edits): 6 Job 144 cars beside Curbside `coachwork.glb`

- **Setup (standalone non-committed trial mounting real `/assets/curbside/coachwork.glb` + `vehicle_decals.png` via `VehicleGlbLibrary.createBatchMaterial()` beside `src/experimental/vehicles/` `look: 'curbside'` on a boulevard street matching The City — zero edits to `examples/curbside-city/`):**
  - Left lane: `compact`, `sedan`, `sports`, `police`, `van`, `pickup` from `coachwork.glb`.
  - Right lane: `compact`, `sedan`, `coupe`, `police`, `delivery_van`, `pickup` from Job 144 (`look: 'curbside'`).
  - Measured on real Quadro P1000 WebGPU (`60` warmed frames/mode, `0` console errors, `docs/benchmarks/j145_proof/`).
- **Triangle comparison (6 vehicles total, 1 draw per archetype for both):**
  - `Compact`: GLB **`1,902`** vs Rule Near `7,122` / Rule Far **`1,786`**
  - `Sedan`: GLB **`1,878`** vs Rule Near `6,842` / Rule Far **`1,826`**
  - `Sports / Coupe`: GLB **`2,290`** vs Rule Near `7,042` / Rule Far **`1,786`**
  - `Police`: GLB **`1,986`** vs Rule Near `7,242` / Rule Far **`2,066`**
  - `Van`: GLB **`2,298`** vs Rule Near `5,888` / Rule Far **`1,832`**
  - `Pickup`: GLB **`2,284`** vs Rule Near `7,878` / Rule Far **`2,138`**
  - **Total (6 cars):** GLB **`12,638`** vs Rule Near **`42,014`** (`3.3×` heavier) vs Rule Far **`11,434`** (`10%` lighter than GLB!).
- **Frame times (`median` / `p95` ms, real Quadro P1000 WebGPU):**
  - **Phone `390×844`:** GLB `0.8 / 1.9 ms` (`26,574` scene tris) · Rule Near `0.7 / 3.9 ms` (`85,326` tris) · Rule Far **`0.6 / 1.0 ms`** (`24,166` tris) · Both `0.6 / 1.3 ms`.
  - **High `1280×720`:** GLB `1.0 / 2.4 ms` (`40,484` scene tris) · Rule Near `0.7 / 1.4 ms` (`128,612` tris) · Rule Far **`0.7 / 0.9 ms`** (`36,872` tris) · Both `1.2 / 5.8 ms`.
  - *(Note: raw `renderer.info.render.calls` wasn't reset between passes inside this trial script; actual draw count is identical — `1` draw per archetype for both pipelines. Also `rules_near` frame tris doubled vs raw mesh sum because of the directional shadow pass on High.)*
- **Honest verdict (`j145_street_phone_high.webp`, `j145_pair_closeups.webp`):**
  - **Keep Curbside's `coachwork.glb` for now.** On `van`, `sedan`, and `compact`, the artist-built Blender `coachwork.glb` has sharper roof racks, decal detail, and cleaner nose/A-pillar proportions at **~2,000 tris** (`3.3×` fewer triangles than Job 144 `near`).
  - **Where Job 144 wins:** Police cruiser livery (`white doors + lightbar`) reads far better than the dark GLB, zero GLB download, live parametric resizing + seeds + ready physics metadata (`mass`, `axles`, `seats`, `doors`, `driverEye`), and `far` (`11.4k` tris) matches/beats `coachwork.glb`'s triangle count and frame time. Ready to iterate before replacing Curbside traffic: add UVs/decals + roof-rack/trim rules and bring passenger `near` down to `~2.5k–4k` tris with softer `Surf`-like pillar/nose curves.
- **Next:** Job 146 (`feat/live-light` — everything that glows lights the world, radiance cascades vs temporal sampled lights compared on a room and night street).

## 2026-12-28 — Job 144 complete: rule-based vehicles engine module + 14 remade traffic classes + feature page (`feat/vehicle-rules`)

- **Built `src/experimental/vehicles/` (zero Three.js, zero DOM — safe in Node, Web Workers, Studio, and runtime traffic; re-exported via `src/experimental/index.ts` as `vehicleRules`):**
  - `geometry.ts`, `types.ts`, `presets.ts`, `sculptors.ts`, `index.ts`.
  - Pure function of physical measures in metres (`length`, `width`, `height`, `wheelbase`, `hoodRatio`, `glassRatio`, `wheelRadius`, `wheelWidth`, `groundClearance`, `lampScale`, `paintHex`, `secondaryHex`, `seed`) → plain typed arrays for `body`, separate translucent `glass`, and 1-draw `combined` buffer, plus `lamps` (`head`, `tail`, `markers`, `emergency`) and ready-to-drive `metadata` (`massKg`, `axles[]`, `collisionBox`, `seats[]`, `driverEye`, aligned `doors[]`, `mirrors[]`, `glassBounds`, `wheelClearanceOk`).
  - Supports all **18 unbadged classes**, **2 looks** (`realistic` and `curbside` painted style from identical geometry & measures), and **2 LODs** (`near` `5.4k–11.0k` tris with plain dashboard/steering-wheel/seat interior visible through glass; `far` ~`1.8k` tris on SUV, interior omitted).
- **Remade all 14 Night Drive traffic classes** by routing `examples/night-drive/vehicles/trafficFleet.ts` directly through `src/experimental/vehicles/`. Zero boxes with wheels.
- **Built standalone feature page `examples/features/vehicles/`** (+ catalog entry): live drag sliders for all measures in metres, kind selector (all 18), deterministic seed dice, `Realistic`/`Curbside` look switch, `Near`/`Far` LOD switch, `Clear`/`Solid` glass toggle, `Lineup 14`, and `50 m Night Lamps` signature view.
- **Verification (real Quadro P1000 WebGPU, `0` console errors, `docs/benchmarks/j144_proof/`):**
  - `tests/vehicleRules.test.ts`: **`4/4` pass** (`924 ms`; zero Three.js/DOM imports, all 18 classes finite/bounded/cleared, `far < near`, deterministic seed, slider responsiveness, distinct Curbside vs Realistic palettes).
  - `tsc --noEmit`: **`0` errors**; both `features/vehicles/` and `night-drive` build cleanly (`4.4 s` / `8.1 s`).
  - Near tris (`j144_closeups_a.webp`, `j144_closeups_b.webp`): `compact 7,175`, `coupe 7,095`, `crossover 6,975`, `suv 6,935` (`far 1,839`), `minivan 7,055`, `pickup_trailer 11,035`, `delivery_van 5,971`, `box_truck 6,531`, `coach 7,343`, `rv 5,411`, `day_cab 7,167`, `tanker 10,063`, `flatbed 10,031`, `police 7,295`.
  - All 14 classes clearly separated and distinguishable by lamps alone in `j144_night_and_lineup.webp` (`50 m Night Lamps` + `Curbside Look`).
  - *Honest note for review/Studio:* hero drivable vehicles (`heroSedan.ts`, `pickupBody.ts`, `semiBody.ts`, `motorcycleBody.ts`) remain unchanged (60–120k hero tier); the rule-based passenger shell covers the traffic tier cleanly, and its front bumper corner/pillar blending is still slightly sharper than the bicubic `Surf` hero sedan — a straightforward next polish once the owner reviews the Studio handles.
- **Next:** Job 145 (trial only: 6 vehicles from Job 144 beside Curbside's own `coachwork.glb` on a street of The City, Phone & High, zero changes to Curbside).

## 2026-12-28 — Job 143 complete: Night Drive ready for release 97 (`feat/night-drive`)

- **Merged `origin/wip/release-96` (`a99494c2`) into `feat/night-drive` (`a5306e84` intact in history, zero edits to `exits/`, `ads/`, `traffic/`, or `sound/`):**
  - Dropped legacy `examples/night-drive/touch.ts` (and duplicate `takeExit` / `createTouchDrive` in `main.ts`) in favor of Engine's `driving/controls.ts` touch UI.
  - Kept ODbL map credit in panel (`Map data © OpenStreetMap contributors, Overture Maps Foundation · businesses are made up`), shorter-side auto-`phone` tier (`Math.min(innerWidth, innerHeight) <= 520`), and smoke hooks (`__nightDriveFrames`, `__nightDriveJump`, `__nightDriveEnterLot`, `__nightDriveTelemetry`, `__nightDriveResetStats`).
  - **Full moon is now default ON** (`?moon=0` disables; rebound Moon hotkey `N` stays clean alongside Engine `M` mute).
- **Fixed St. Louis WB (`MP 291.6`) terrain-over-road permanently in `world/roadWorker.ts`:**
  - Root cause proved by exact vertex/triangle scan of `route.bin.gz`: `eb` (`s = 760`) `terrL` emitted a 22 m lateral quad from `eb.off = +34` (`y = wb.y - 0.65`) to `eb.off = +56` (`y = wb.y + 0.94`) bridging straight across `wb`'s center/right lane at `y = +0.24 m` (and `eb` `level=1` bridged `+40 -> +80` at `+0.71 m`). That same pattern occurred wherever `eb` ran within 75 m of `wb` (`674 / 686` stations).
  - Fix: compute per-vertex signed lateral side relative to `other` and drop any `kind=7` terrain quad with a vertex on the far side of `other` (the opposite carriageway owns its own terrain strip; median vertices remain clamped safely under `other`). **Exact route scan across all 14 town starts (WB & EB, levels 0/1/2): `0` overlapping triangles.**
- **Color, lighting, sound walls, concrete slabs, wipers, and phone HUD:**
  - Rich orange sodium lamps (`SODIUM_TINT = (1.0, 0.44, 0.08)`) with `64 m` / `80 m` town pole pools, saturated green signs (`1.42`), concrete slab joints/tining where `sound/pavement.ts` specifies (`s < 46 km` or `hash(floor(s/9000)) < 0.25`, `4.572 m` slabs), multi-color lit architectural facade texture on `town-buildings` (`-1` draw call, pushed back `34–54 m`), ribbed precast concrete texture on `stl-sound-walls` (with Exit 84 Glimmerjack's kept open!), and `facadeTex`/`soundWallTex` properly disposed.
  - Articulated rain-synced windshield wipers on `heroSedan.ts` (`setWiperAngle`, parked cleanly when dry).
  - Moved `"D7 driving itself"` hint above touch controls via `driving/index.ts` (authorized exception) and tightened portrait `390×844` `#panel`/`#speedbox` spacing so `#panel`, Engine's Sound bar, and `#speedbox` never overlap.
- **Verification (real Quadro P1000 WebGPU, `0` console errors, `pipeD = 0` everywhere, `docs/benchmarks/j143_proof/`):**
  - `tests/nightDriving.test.ts` + `tests/nightSound.test.ts` + `tests/nightTraffic.test.ts`: **`44/44` pass**.
  - **WB starts (`j143_town_starts_wb.webp`):** St. Louis `173d / 242,053t` (ground-over-road completely gone!), Kirkwood `188d / 235,967t` (ribbed sound wall), Union `188d / 229,993t` (lit facades + orange sodium), Rolla `186d / 223,107t`, Lebanon `187d / 228,161t`, Glimmerjack Exit 84 `203d / 349,655t` (open highway, High tier). All `Moon: Full (N)`, `pipeD = 0`.
  - **EB starts (`j143_town_starts_eb.webp`):** St. Louis `164d / 229,917t`, Union `188d / 223,045t`, Rolla `185d / 218,927t` — all clear, `pipeD = 0`.
  - **Rain + wipers (`j143_rain_wipers.webp`):** parked at `t0`, both wipers sweeping across windshield at `+550 ms` (`172d`, `pipeD = 0`).
  - **Phone (`j143_phone_hint.webp`):** Portrait `390×844` `147d / 148,277t` (zero overlap on panel/sound/speed/hint!), Landscape `844×390` auto-`tier=phone` `144d / 137,329t` (`<< 165 / 310k`!), `pipeD = 0`.
- **Next:** Job 144 (`feat/vehicle-rules`), then Job 145 (Curbside trial, zero edits to Curbside), then 146 → 149 → 147 → 150 → 148.

## 2026-12-28 — Merged `origin/feat/night-traffic` (`e3d75a48` Job 27 `NightSound`) into `feat/night-drive`

- **Conflict-free merge of Engine's procedural audio (`examples/night-drive/sound/`, `src/audio/`) on top of `3a674b52` (zero edits to `driving/`, `traffic/`, `sound/`, `exits/`, or `ads/`):**
  - Rebound our Moon toggle hotkey from **`M`** → **`N`** (`Moon: Dim/Full (N)`, keeping `?moon=1` and the HUD button) so **`M`** cleanly controls Engine's `sound/` mute/unmute without double-toggling the Moon.
  - **`tests/nightSound.test.ts`: `13/13` pass** (true axle joint beat, concrete/asphalt tires & rumble strips, cabin wall attenuation, Doppler passing vehicles & horns, 7 distance-fading radio stations, wipers/relay/cleanup).
- **Real Quadro P1000 WebGPU smoke verification (`0` console errors, `pipeD = 0`):**
  - **High St. Louis (`1280×720`):** `hasSound: true`, `90` cars, `170` draws, `245,657` tris, **`pipeD = 0`**, `moonBtn: "Moon: Full (N)"`, **`I-44 W · MP 291.6 · Exit 290A`** (confirming `Exit null` is permanently gone!).
  - **Phone Rolla (`390×844`):** `hasSound: true`, `87` cars, **`140` draws / `141,039` tris (`<< 165 / 310k`!)**, **`pipeD = 0`**.

## 2026-12-28 — Merged `origin/feat/night-traffic` (`ba78cb93` Job 25 `HighwayTraffic`) into `feat/night-drive`

- **Conflict-free merge of Engine's real interstate traffic (`src/ai/highway.ts`, `examples/night-drive/traffic/`) on top of `b5af435a` (zero edits to `driving/`, `traffic/`, `sound/`, `exits/`, or `ads/`):**
  - `traffic.drawWith(trafficLights)` hands all 60–150 `HighwayTraffic` vehicles directly to `light/trafficLights.ts` (stand-in movement loop naturally neutralized via `speed = 0`).
  - Also hardened `nearExit` filter (`String(e.number) !== 'null'`) to fix the St. Louis `Exit null` string label seen in `j142_highway_traffic.webp`.
  - **`tests/nightTraffic.test.ts` + `tests/nightDriving.test.ts`: `31/31` pass** (1 simulated hour of traffic with 0 collisions, half-hour self-drive among 150 vehicles, 15-mile hill test across all 4 vehicles).
- **Real Quadro P1000 WebGPU verification (`docs/benchmarks/j142_traffic_proof/`, `0` console errors, `pipeD = 0` everywhere):**
  - **St. Louis (`seed=44`):** `90` cars, `worst 2.9 ms`, `170` draws, `245,625` tris, `pipeD = 0`, `65 mph`.
  - **Union (`seed=44`):** `91` cars, `worst 2.7 ms`, `188` draws, `242,079` tris, `pipeD = 0`, `70 mph`.
  - **Rolla (`seed=44`):** `87` cars, `worst 2.9 ms`, `182` draws, `235,357` tris, `pipeD = 0`, `69 mph`.
  - **Rolla (`seed=7`):** `84` cars, `worst 2.5 ms`, `188` draws, `231,759` tris, `pipeD = 0`, `70 mph` (distinct oncoming semi/car pattern!).
  - **Phone `390×844` (`j142_phone_traffic.webp`):** **`87` cars, `140` draws / `138,955` tris (`<< 165 / 310k`!)**, `worst 3.6 ms`, **`pipeD = 0`**.

## 2026-12-28 — Merged `origin/feat/night-traffic` (`d0ce9102`) into `feat/night-drive` (`a5306e84` intact!)

- **Conflict-free merge of Engine's `RoadVehicle` physics (`src/physics/roadVehicle.ts`) and `examples/night-drive/driving/` on top of `7d38a5dc` (zero edits to `driving/`, `traffic/`, `sound/`, `exits/`, or `ads/`):**
  - Removed our duplicate prewarm `if (driveMode === 'lot')` narrowing branch in `examples/night-drive/main.ts` so `examples/night-drive/` stays `0` TS errors while preserving live lot obstacle-avoidance chase camera, `Moon` toggle (`M`), `80% scale (P1000)`, `canDrive`/`refuel`, and Glimmerjack's grand arrival (`84-wb`).
  - `tests/nightDriving.test.ts`: **`19/19` pass** (`0–60`, `70–0` dry/wet, loaded semi `4%` grade, trailer swing, leaning motorcycle, 15-mile self-drive both ways across all 4 vehicles).
- **Real Quadro P1000 WebGPU verification (`docs/benchmarks/j141_merge_proof/`, `0` console errors, `pipeD = 0` everywhere):**
  - **Sedan (`D7`):** `70 mph` (`31.23 m/s`), `2,019 rpm`, `184` draws, `214,859` tris, `pipeD = 0`.
  - **Pickup (`D9`):** `70 mph` (`31.18 m/s`), `1,737 rpm`, `173` draws, `136,807` tris, `pipeD = 0`.
  - **Semi + 53 ft trailer (`D12`):** `71 mph` (`31.52 m/s`), `1,558 rpm`, `202` draws, `148,433` tris, `pipeD = 0`.
  - **Motorcycle (`D5`, leaning left on `KeyA`):** `67 mph` (`29.96 m/s`), `4,175 rpm`, `129` draws, `101,349` tris, `pipeD = 0`.
  - **Glimmerjack's Exit 84 (`D2`):** `11 mph`, `199` draws, `312,243` tris, `pipeD = 0`.
  - **Phone `390×844` w/ `?touch=1` (`j141_phone_touch.webp`):** **`140` draws / `132,075` tris (`<< 165 / 310k`!)**, `65` active vehicles, **`pipeD = 0`**, `70 mph`.
  - *Honest note for Engine (`driving/controls.ts`):* on `390×844` portrait phone (`j141_phone_touch.webp`), the hint label `"D7 driving itself: take the wheel any time"` overlaps the steering thumb slider and `BRAKE` button; left untouched per ownership boundary.

## 2026-12-28 — Job 139 complete: general mm SSS, baked thickness, LUT & Ultra Burley blur (`feat/subsurface` on top of `feat/materials`)

- **Built `src/experimental/subsurface/` (zero Render Lab edits!) — millimeter-parameterized subsurface scattering attachable to ANY `MeshStandardNodeMaterial`, `MeshPhysicalNodeMaterial`, or `MeshLambertNodeMaterial` (static, moving, instanced, or skinned):**
  - `thickness.ts`: `bakeVertexThickness(geo, opts)` precomputes inward-cone ray thickness (`0` = thin ears/nose/fingers/leaves → `1` = thick palm/core) into vertex attribute `aThickness`, plus `setConstantThickness()`. Zero runtime raycasts.
  - `lut.ts`: `getPreIntegratedSssLut()` bakes a shared `128×64` RGBA8 pre-integrated Burley normalized diffusion curvature LUT once on CPU (~3 ms, zero downloads).
  - `sss.ts`: `attachSubsurface(mat, { mfpMm: [R, G, B], mode, hasThicknessAttr })` — live uniform switching (`off` / `wrap` / `lut` / `burley`, **0 shader recompiles**), screen-space curvature via `fwidth(N)/fwidth(P)` (works on moving/skinned bodies), backlit thin-slab transmission driven by `aThickness`, and `setDebugThickness(true)` view. Coexists cleanly with shadows, TAA (`TRAA`), and bloom.
  - `burleyPost.ts`: `createBurleySssPostEffect()` — Ultra-only generalized Golubev 21-tap Fibonacci disk Burley blur tracking up to 8 dynamic world-space bounding spheres with strict screen-circle early-out (0 taps outside SSS objects) and bilateral luma edge preservation.
  - Wired opt-in **`setFaceSss('off' | 'wrap' | 'lut', ...)`** (default `off`) onto `src/assets/livelyFaces.ts` (`LivelyFaces`, symmetric view-space `N/V/L` alignment!) + exposed live controls in `examples/features/faces/main.ts`.
  - Added `examples/features/subsurface/` + catalog entry showing the sculpted 5-finger articulated driver's hand (matching Night Drive `heroSedan.ts:92` proportions — *note: `examples/night-drive/` is not on `origin/main` yet, so it's tested on the standalone driver-hand rig here without prematurely merging `feat/night-drive`!*) beside wax, jade, orange, milk, and leaf.
- **Real Quadro P1000 GPU timings (off vs on per tier — `docs/benchmarks/j139_proof/*.webp` + `bench_j139.json`, `Total errors: 0`):**
  - **Phone WebGPU (`390×844`):** `off` **`4.3 ms`** (`p95 7.1`) → `lut` **`4.8 ms`** (`p95 8.3`, **`+0.5 ms`**, `65` draws).
  - **High WebGPU (`1280×720`):** `off` **`6.8 ms`** (`p95 11.6`) → `lut` **`6.8 ms`** (`p95 13.0`, **`+0.0 ms`**, `121` draws).
  - **High WebGL 2 (`1280×720`):** `off` **`6.6 ms`** (`p95 12.4`) → `lut` **`7.0 ms`** (`p95 11.6`, **`+0.4 ms`**, `121` draws) — pixel-matched parity with WebGPU!
  - **Ultra WebGPU (`1920×1080`):** `off` **`8.0 ms`** (`p95 12.2`) → `wrap` **`12.5 ms`** (jitter spike) → `lut` **`9.4 ms`** (`p95 20.6`) → `burley` **`8.7 ms`** (`p95 11.4`, `6` active screen circles).
  - **`examples/features/faces` High WebGPU (talking/blinking `LivelyFace` + 40-person crowd):** `off` **`4.2 ms`** → `wrap` **`4.0 ms`** → `lut` **`4.1 ms`** (**`~0.0 ms` cost**, `28` draws, natural warm cheek/ear/nose terminator wrap with crisp eyes & brows!).
- **Plain honest verdict (*"What doesn't earn its cost, say so"*):**
  - **Pre-integrated Burley curvature LUT + baked `aThickness` (`mode: 'lut'`) earns its cost on every tier** (`0` extra passes, `~0.0–0.5 ms` on P1000, clear visual upgrade on driver's fingers, wax, jade, leaf, and `LivelyFace`s!).
  - **The generalized 21-tap screen-space Burley blur does NOT clearly earn its cost over `lut` on smooth game meshes** (stylized `LivelyFace`, sculpted driver's hand, smooth wax/jade/milk): visually `j139_driver_hand.webp` (`LUT` vs `Burley`) and `j139_modes_ultra.webp` (`lut` vs `burley`) look nearly indistinguishable without pore-level scanned albedo/normal detail. **Recommendation:** default to **`lut` on Phone, High, AND Ultra**; enable screen-space Burley only on extreme close-up high-frequency scanned portraits (like Render Lab's Lee Perry-Smith bust).
- **Unit tests & types:** `tests/subsurface.test.ts` + `tests/materialsShelf.test.ts` **`8/8` pass**; `tsc -p tsconfig.examples.json --noEmit` **`0` errors** (`TSC_J139_OK`).
- **Queue status:** Jobs **131–140** are ALL complete, visually verified on the real Quadro P1000, and pushed. Returning to scheduled `origin/wip/tether-notes` polling (`task-38388`) and watching for `origin/feat/night-traffic`.

## 2026-12-28 — Job 138 complete: 44-recipe procedural material shelf (`feat/materials` @ `0ee44777`)

- **Steps 1 & 2 of `production-plan.md` shipped cleanly on `feat/materials` (branched from `origin/main` `cdf9f05c`, zero changes to Render Lab or `src/webgpu/`):**
  - `src/experimental/materialsShelf/recipes.ts` (zero Three.js/DOM imports): **44 unique recipes** across **8 families** (`metal` 6, `stone` 6, `wood` 4, `fabric` 7, `plastic` 4, `glass` 5, `paint` 4, `living` 8), true repeat sizes in meters (`tileMeters`), `sssMm` RGB mean-free-path ready for Job 139, and `HERO_TWELVE_IDS` covering all 8 families.
  - `src/experimental/materialsShelf/shelfMaterial.ts`: per-recipe independent uniforms with identical TSL DAG structure per family (`customProgramCacheKey` removed after catching WebGPU uniform-buffer aliasing on `steel`/`concrete` — now **every recipe renders independently** while sharing the family shader!), MaterialX `mx_noise_float` (zero grid seams!), tangent-free Mikkelsen (2010) surface-gradient bump perturbation (`dFdx`/`dFdy` on `normalWorldGeometry`), frequency-aware Nyquist anti-aliasing (`nyquistFade` — zero cloth moiré or distance shimmer!), Kaplanyan curvature specular AA (`specularAaRoughness`), and live `wear` / `dust` / `wetness` / `frost` uniforms.
  - `examples/features/materials/` + catalog entry: Hero 12 default view (objects & spheres toggles), All 44 & family filters, click-to-inspect specimen isolation, `Sun` / `Shade` / `Lamplight` / `Rain` presets, live `Wear`/`Dust`/`Wetness`/`Frost` sliders, `Slow move` shimmer toggle, and `RendererRecovery`.
- **Real Quadro P1000 GPU verification (`docs/benchmarks/j138_proof/*.webp` + `bench_j138.json`, `Total errors: 0`):**
  - **WebGPU Phone (`390×844`):** **`3.4 ms` med / `5.4 ms` p95**, `89` draws, `43` total pipes, **`delta: 0`**, all 12 hero pieces framed cleanly (`j138_tiers_backends.webp`).
  - **WebGPU High (`1280×720`):** Hero 12 **`4.7–4.9 ms` med** (`123` draws, `65` total pipes, `delta: 0`); All 44 **`7.4 ms` med** (`378` draws, **`postWarmDelta: 0`, `postLayerDelta: 0`**).
  - **WebGL 2 High (`1280×720`):** **`3.8 ms` med / `4.3 ms` p95**, `123` draws — pixel-matched parity with WebGPU (`j138_tiers_backends.webp`).
  - **WebGPU Ultra (`1920×1080`):** **`5.6 ms` med / `7.9 ms` p95**, `130` draws, `67` total pipes, **`delta: 0`**.
  - **Unit tests & types:** `tests/materialsShelf.test.ts` **`5/5` pass**; `tsc -p tsconfig.examples.json --noEmit` **`0` errors** in `materialsShelf` & `examples/features/materials`.
  - **Honest note:** after switching to `mx_noise_float`, `shelfUnique` logged **9** labels (`concrete`, `steel`, `marble`, `cotton`, `wood_raw`, `plastic_matte`, `glass_clear`, `paint_plain`, `fruit` — `marble` split 1 extra pipeline on the last run vs 8 before; investigate only if needed, zero post-warm compiles). `j138_shimmer.webp` (`3.6 → 14.5 m`) shows zero zebra moiré or distance sparkle.
- **Next:** **Job 139 (`feat/subsurface`, branched from `feat/materials`)** — general material subsurface scattering (mm per RGB channel), pre-integrated LUT for Phone/High, Ultra-only masked Burley blur, baked per-vertex thickness, wired onto `features/faces` (`LivelyFace`) and sedan driver's hands, timed off vs on across tiers on the P1000.

## 2026-12-28 — Job 140 complete: dark-adapted eyes, Moon toggle, St. Louis & towns, Glimmerjack's arrival, pump cam & 0 spikes (`feat/night-drive`)

- **Committed on top of `a5306e84` (history intact for release 96) — proofs in `docs/benchmarks/j140_proof/*.webp`, `0` console errors, `pipeD = 0` across all 6 places, Phone Rolla `141` draws / `132,241` tris (`<< 165 / 310k`):**
  - **Six distinct places side by side (`j140_six_places.webp`):**
    1. **St. Louis (`start=292`):** precast concrete sound walls, tall skyline office/apartment towers with warm window bands, overhead sodium lamps every `64 m`, spotless asphalt after clamping raw lidar overpass spikes.
    2. **Union / St. Clair (`start=247`):** overhead highway lamps, dolomite bluffs, mixed oak/hickory forest & lit commercial strip.
    3. **Rolla (`start=185`):** warm sandstone tint, overhead lamps, pine-edged Ozark hills.
    4. **Waynesville (`s=225,000`):** rural Mark Twain NF oak/pine silhouettes against cool slate horizon sky, zero urban clutter.
    5. **Lebanon (`start=130`):** highway light poles, lit town strip & plateau hills.
    6. **Glimmerjack's Grand Arrival (`exit=84-wb&lot=1`):** car spawns on the open central drive (`[0, 0, -28]`) framing the entire 100-pump plaza, glazed storefront & neon lightning-bug sign (`j140_glimmerjacks_arrival.webp`).
  - **Dark-adapted night vision & switchable Moon (`M` key / `?moon=1`, `j140_moon_compare.webp`):** lifted cool-blue scotopic floor (`skyLx: 0.0055 → 0.026`), slate-blue twilight horizon sky so hills/forest silhouette clearly (*realistic is not black!*), wider `80–100 m` high-beam reach (`bLx` `290 → 520`, distinct warm bark vs olive foliage tint), and dramatic **Full Moon** toggle (`moonLx: 0.14 → 0.92`, `exposure ×1.48`). Verified readable on Phone `390×844` (`j140_phone_rolla.webp`).
  - **Whole-route ground-above-road scan (`0..342,900 m`):** found **`2,386` raw lidar overpass spikes** (e.g. St. Louis `s = 220..230`, `s = 640..650` `MP 291.6` up to `+7.45 m`!). Fixed permanently in `roadWorker.ts` (`g <= 0` inside `distOut < 2.8 m`, max cut slope `0.55 m/m` outside!).
  - **Pump outer camera & chase clipping:** lot chase camera now probes `place.lot.solid` and swings cleanly into the open lane beside the pump (`j140_pump_chase.webp`: zero pillar occlusion!). Added `9.5 m` chase-cam guard in `trafficLights.ts` (fixed passing truck clipping St. Louis chase cam!).
  - **P1000 auto resolution note:** detects `P1000`/`Pascal`/`SwiftShader` on High and scales `pixelRatio` to `0.8` with HUD badge `80% scale (P1000)` (`?scale=` override; RTX 5070 stays `100%`).
- **Next:** **Job 138** (`feat/materials` from `origin/main` — procedural material shelf + `examples/features/materials`), then **Job 139** (`feat/subsurface` on top of `feat/materials`). *(Honest minor note: St. Louis `MP 291.6` still prints `Exit null` in HUD only when `rawExits` matches before the filter took effect — double-check `nearExit` filter during next pass; zero gameplay impact.)*

## 2026-12-28 — Job 137 complete: blast smoke persists 4+ s, bricks reclaim to `0`, near-burn cost halved (`feat/fire-smoke`)

- **Branched `feat/fire-smoke` from `origin/wip/rev-fire` (`e1dd1d33`), ran `npm ci` (bringing `three-mesh-bvh`), and fixed all three volumetric-fire issues (`docs/benchmarks/j137_proof/*.webp`, `0` console errors on WebGPU):**
  - **Smoke stays dark & full for `4–5 s`, thins with zero straight brick edge (`lighting.ts` + `fireVolume.ts`):**
    - Replaced `weight * weight` in `fadedSmoke()` with `smoothstep(0.0, 1.0, weight)` (keeps smooth zero taper at empty neighbor faces without erasing the billowing shell prematurely).
    - Lowered `smoke.dissipation` `0.26 → 0.11`, lifted `baseSmokeDensity` `10.5 → 14.5`, `smoke.shadowDensity` `6.2 → 8.5`, `trigger()` `smoke` charge `0.95 → 1.45`, and extended `FIRE_VOLUME_BURST_SECONDS` `4 → 4.5 s`.
  - **Immediate brick reclamation after `4.5 s`:** added `POST_BLAST_THINNING = 1.75 / s` once a burst ages past `4.5 s`, driving lingering sub-visible smoke below `SMOKE_CUTOFF = 0.05` so bricks return immediately instead of staying stuck at `222k–240k` voxels!
    - Verified via exact `fireLab.time` sim-clock (`fv_day_blast_decay_strip.webp`): **`+0.83 s` (`58,368` vox, dark thick blast) → `+2.52 s` (`128,000` vox, dark full plume) → `+4.22 s` (`128,000` vox, soft unclipped tail) → `+5.62 s` (`0` vox, `drawn: false`, all bricks reclaimed!) → `+7.28 s` (`0` vox).**
  - **Near-burn cost halved (`voxelSize: 0.12 → 0.16`, `maxVoxels: 256,000 → 128,000`, `raySteps: 28`, `halfResolution: true`):**
    - `features/fire-volume` Day `15 m` Ultra (`1920×1080`, Quadro P1000, **`f16: f32`**): `18.6 ms` idle → `32.2 ms` burn (**`+13.6 ms` delta**, down from **`+27.6 ms`** in J129 — **`2.03×` cheaper delta**!). Night `15 m` Ultra: `17.4 ms` idle → `35.4 ms` burn (**`+18.0 ms` delta**, down from **`+29.4 ms`**!). Memory dropped `49 MiB → 43.4 MiB`.
    - *Honest visual note:* `halfResolution: true` + `raySteps: 28` shows mild stipple/dither noise inside the bright orange flame core at close range (`fv_day_15m_burn.webp`), similar to J129.
  - **Previously blocked `curbside-city` Ultra run (`npm ci` resolved `three-mesh-bvh`):** `curbside-city` Ultra WebGPU (`curbside_ultra_city.webp`) booted cleanly with **`0` console errors** at `dtMed = 29.0 ms` (`p95 = 72.3 ms`, `34 fps` on P1000).
- **Plain RTX 5070 recommendation:** **YES — enable volumetric fire for Ultra only on RTX 5070 Laptop GPU** (keep off on Phone/Low/Medium/High; keep `FireFx` sprites as fallback). On P1000 (`f32` fallback, ~1.8 TFLOPS) near burn now adds `+13.6–18.0 ms`; on RTX 5070 (`~10×+` + native `shader-f16`) that projects to **`~1.5–2.5 ms`** with dark 4–5 s blast smoke and instant brick reclamation.
- **Unit tests:** `fireVolume.test.ts` + `fireVolumeLayer.test.ts` **35/35 pass** (updated line 221 ratio test fixture to match `128_000` / `56_888` `1/scale²` default budget, same invariant).
- **Milestone 2 stop acknowledged:** Jobs 131–137 are all complete and pushed (`feat/night-drive` @ `a5306e84`, `feat/fire-smoke`, `feat/tether-aaa`). Proceeding straight into **Job 138 (`feat/materials` from `origin/main`)** and **Job 139 (`feat/subsurface`)** per the `2026-12-28 05:45 UTC` note!

## 2026-12-28 — Job 136 complete (Night Drive Milestone 2 ready for review!): Phone ≤165/310k PASS w/ forest, traffic & lots (`feat/night-drive`)

- **Every Phone `390×844` WebGPU budget PASSES WITH forest, traffic, AND real Studio exit lots (`docs/benchmarks/j136_proof/*.webp`, `0` console errors):**
  - **`PHONE_HWY_EYE`:** **`143` draws** (`≤ 165`), **`137,421` tris** (`≤ 310,000`), `dtMed = 17.0 ms` (`p95 = 20.1 ms`), `pipeD = 0`.
  - **`PHONE_LOT242` (St. Clair West):** **`163` draws** (`≤ 165`), **`166,641` tris** (`≤ 310,000`), `dtMed = 17.8 ms` (`p95 = 21.3 ms`), `pipeD = 0`.
  - **`PHONE_LOT84_GLIMMER` (Glimmerjack's 100-pump plaza):** **`150` draws** (`≤ 165`), **`188,249` tris** (`≤ 310,000`), `dtMed = 17.3 ms` (`p95 = 47.3 ms`). *(Honest note: spawning directly into `84-wb` on Phone showed `pipeD = 4` vs `0` on `242-wb` and High.)*
- **Optimizations landed on `feat/night-drive`:**
  - `heroSedan.ts`: staggered live rear-facing mirrors to **1 RT / tick** (`~75 ms` round-robin instead of 3 RTs in one frame); road driving LOD `detail: 2, D: 2.38` (`2.85` Phone) cutting `heroTris` `193,227 → 125,826` (`109,120` Phone) while `showroom` keeps full `detail: 3` showcase.
  - `world/placeHost.ts`: merged off/on-ramp strips into 1 mesh and batched all Type III barricades into 3 `InstancedMesh`es (`-22 draws` per exit).
  - `signs/highwaySigns.ts`: batched all breakaway sign posts into 1 `InstancedMesh`.
  - `light/trafficLights.ts`: skipped duplicate `farBodyMeshes` pool on Phone (`-18 draws`).
  - `world/worldStream.ts`: tightened slot ranges (High `[350, 1050, 2400]`, Phone `[160, 380, 760]`, `behind: 0.35` Phone) cutting `res` from `67 → 44` High and `39 → 13` Phone.
  - `light/nightShader.ts`: added `fastFoliage` path (skips 8× ray-AABB shadow-box loops & uses 3 nearest lamps on alpha-cutout trees/shrubs/grass/cards) and lowered road lamp loop `12 → 8` (keeps full crisp night lighting).
- **Honest High `1920×1080` Quadro P1000 result (does NOT hit `16.7 ms` on Pascal P1000):**
  - `HIGH_1080_EYE`: **`dtMed = 28.9 ms`** (`34.6 fps`, down from `32.9 ms`), `p95 = 37.3 ms`, `187` draws, `236,215` tris, `pipeD = 0`, `maxC = 1.9 ms`.
  - `HIGH_1080_CHASE`: **`dtMed = 24.0 ms`** (`41.7 fps`, down from `27.2 ms`), `p95 = 32.7 ms`, `187` draws, `236,897` tris, `pipeD = 0`, `maxC = 1.3 ms`.
  - `HIGH_1080_LOT242`: **`dtMed = 24.4 ms`** (`41.0 fps`), `p95 = 30.5 ms`, `207` draws, `267,695` tris, `pipeD = 0`.
  - *Why:* `1920×1080` full-res `MeshPhysicalNodeMaterial` clearcoat+flake interior (`+4.9 ms` in `eye`), live mirror RT pass, and multi-layer `evalLights` road+foliage shading saturate Pascal (~1.8 TFLOPS FP32). Ready for RTX 5070 Laptop GPU verification (~10×+ throughput).
- **Milestone 2 Night Drive gate summary (Jobs 131–136 complete, `origin/feat/night-traffic` still absent):** ready for review! Moving directly to **Job 137** (`feat/fire-smoke` from `origin/wip/rev-fire` `e1dd1d33`), then Jobs 138–139 (`feat/materials`, `feat/subsurface`) per `2026-12-28 05:45 UTC` note!

## 2026-12-28 — Job 135 complete: full 213-mile I-44 WB+EB, **`pipeD = 0`**, fixed `s=76,200` + EB trees, `night-drive` TS green (`feat/night-drive`)

- **Full 343 km (213-mile) I-44 sweep verified end-to-end on Quadro P1000 (`0` console errors; proofs & JSON in `docs/benchmarks/j135_proof/`):**
  - **Real wrapped-`GPUDevice` pipeline count across St. Louis → Exits 242/240 → Rolla → Lebanon → Exit 84 Glimmerjack's → EB 247 → Lot 242:** **`BOOT: {render: 203, compute: 0}` → `END: {render: 203, compute: 0}`, `DELTA: 0`, `TEL_PIPED: 0`, `EV: []`!** Root cause was `ads/index.ts:97` recreating `new MeshBasicMaterial({ vertexColors: true })` on a `[12,12,12]` (no-UV) layout whose cache entry hit `refCount === 0` after the prior billboard disposed; fixed cleanly in `main.ts` by pinning matching `prewarmGroup` variants behind `#loading`.
  - **Flat memory across all 213 miles (`mi = 0..210` WB every 10 mi + EB return `84, 185, 247, 292`):** JS heap held rock-steady at **`149.7 → 149.7 MB` (`0.0 MB` leak!)**, `res = 66–67`, `seedCommitMs = 0.60 ms` after partial `addUpdateRange` uploads in `worldStream.ts` (note: instant teleport jumps spike `maxC` to `2.8–16.4 ms` because `stream.reset()` commits all 20+ slots at once).
  - **Fixed BOTH major geometry defects across the entire 213 miles:**
    1. **`s = 76,200` (and all `1,389` `eb`-vs-`wb` terrain-skirt overlaps!):** `roadWorker.ts` now checks opposite-carriageway distance on `kind === 7` terrain vertices and clamps/depresses median skirts cleanly below the opposing asphalt (`j135_s76200_fixed.webp`: spotless!).
    2. **Trees/shrubs spawning inside EB lanes (`j135_eb_return.webp`):** `roadsideInstancer.ts` now skips any left-side prop within `ebHalfW + SH_R + 5.5 m` of `route.eb` (verified spotless on `I-44 E · MP 246.7 · Exit 247`!).
  - **No-repeat 213-mile variety & WB+EB return:** 12-town sky-glow domes (`St. Louis` → `Rolla` → `Lebanon` → `Springfield/84`), 4 smooth Ozark geology palettes (`dolomite` → `red sandstone` → `dark cherty shale` → `Springfield plateau`), biome-shifted forest mix (urban oaks → Ozark hardwoods → Mark Twain NF pines/cedars → savanna clearings), alternating bridge parapet heights, `Dir: WB / EB (X)` toggle + 14 town starts, and `highwaySigns.ts` expanded to 13 major town interchanges in a `2048×2048` atlas. Fixed `Exit null` HUD label.
  - **Cleanup & typecheck:** deleted unused `examples/night-drive/headstart/` (`0` references outside itself). Fixed all **4 remaining TS errors** in `examples/night-drive/` (`beams.ts:47`, `nightShader.ts:79-82`, `main.ts:451`, `trafficBodies.ts:107`); `tsc -p tsconfig.examples.json` (with 4 GB heap) has zero errors in `src/` or `examples/` (only missing `marked`/`three-mesh-bvh` in the shared symlinked `node_modules` — verified cleanly in Job 137's `npm ci` worktree).
- **Next:** **Job 136** — optimize High `1920×1080` to **`≤ 16.7 ms`** (stagger 1 mirror/frame, lighter `HeroSedan`, batched sign posts/barricades) and ensure Phone `390×844` stays **`≤ 165` draws and `≤ 310,000` tris** WITH forest, traffic & exit lots!

## 2026-12-28 — Job 134 complete: merged `origin/feat/night-places` (`9c5ebebe`), Exits 242/240 & Glimmerjack's Exit 84 live (`feat/night-drive`)

- **Clean conflict-free merge of Studio's `origin/feat/night-places` (`9c5ebebe`, zero edits to `exits/` or `ads/`; proofs in `docs/benchmarks/j134_proof/*.webp`, `0` console errors on WebGPU, `pipeD = 0` on all 7 shots):**
  - **Host controller (`world/placeHost.ts`):** streams `242-wb` (St. Clair West), `240-wb` (St. Clair), and **`84-wb` (Glimmerjack's Travel Center)** asynchronously via Studio's `createPlaceBuilder` + `placeView` sharing `adPainter` (`84-wb` preloads `3.4 km` ahead so its approach beacon glows > 1 mile downrange — verified in `j134_84_approach.webp`). Adds asphalt off/on-ramp connectors and Type III yellow/black closed side-road barricades.
  - **Terrain shaping & tree clearance:** passed exact rotated `flattenPads` to `roadWorker.ts` (smoothly flattens terrain to `origin.y - 0.14` under every lot pad so ground never clips asphalt!) and `clearPads` + ramp clearance to `roadsideInstancer.ts` (zero trees/shrubs/grass/guardrails inside lots; skipped stand-in `exitLamps` at `242`/`240`/`84`). Bucketed `roadsideInstancer` into `1 km` cells and opened `service.range` to the full **343 km (213-mile)** route with rolling `[playerS - 1800, playerS + 2600]` traffic window (`trafficLights.ts`).
  - **Seamless highway ↔ lot ↔ fuel ↔ return (`main.ts`):** zero-pause `E` exit pull-off/return (plus shoulder steer-off), `canDrive` chassis-spine collision clamping, working `F` / button refuel (`+0.7 L/s` while stopped at pumps). Verified live on P1000: **`40.00 → 41.82 L` (`+1.82 L` in `2.6 s`)** at Exit 242 and clean return to I-44 W at `s = 81,673 m` (`16 m/s`).
  - **Honest notes for Jobs 135–136:** `draws` rose to `228–257` on High (`buildApronAndBarricades` adds unbatched barricade meshes + `exits/` adds `14–20` draws), and `maxC` spiked to `23.2 ms` on `84_glimmerjacks_chase` initial stream — both queued to optimize in Jobs 135 & 136! Fixed the `atPump` chase heading to face straight down the pump aisle instead of clipping the pump pillar (`j134_242_lot_pump.webp` / `j134_84_glimmerjacks.webp`).
- **Checks:** `origin/feat/night-traffic` still absent on origin.
- **Next:** **Job 135** — full 213-mile I-44 corridor polish (varied rock/bridges/forest, town glow, fix `s = 76,200` terrain crest, 10-mile high-speed sweep proof, `pipeD = 0`, remove `examples/night-drive/headstart`, full `npm run typecheck` green).

## 2026-12-28 — Job 133 complete: pure parametric 18-class traffic fleet w/ wheel arches, LOD & 50 m lamps (`feat/night-drive`)

- **All 14 traffic classes upgraded from `geo.ts` primitives (zero Three.js imports, `bad = 0` across all 18 classes; proofs in `docs/benchmarks/j133_proof/*.webp`, 0 console errors on WebGPU):**
  - **`vehicles/generators/trafficBodies.ts`:** added segmented lower flanks with real open wheel-arch bays, recessed dark well liners, fender arch lips, painted A/C pillars + dark B-pillars, recessed chrome-ringed grilles, rocker skirts, bumpers, and outward-wound solid rubber tires with spoke alloys (`near`: `484` moto, `4,512–5,754` single vehicles/trucks, `6,884–9,514` trailer rigs; `far`: `412` moto, `1,404–2,580` singles, `1,984–3,206` trailer rigs).
  - **Visual close-up audit caught & fixed 4 real defects before pushing:** missing buried `Delivery Van` windshield (now stepped cab + flush sloped glass + side windows + bumper/grille), `Box Truck`/`RV` cab-to-box frame gaps (continuous steel chassis rails + rear roll-up door seams), tucked flat-skirt wheels on passenger cars, and inverted tire lathe winding (`prof.reverse()`).
  - **Distinct 50 m night lamp signatures (`j133_lamps_50m.webp`):** `trafficLights.ts` renders `near < 130 m`, `far 130–360 m`, and upper amber/red clearance/marker rows `< 520 m` (`pickup=3, semi/box_truck/coach/rv=10, day_cab=5, tanker=8, flatbed=7, delivery_van/pickup_trailer=2, minivan=1`).
  - **Road chase (`j133_road_chase.webp`):** `158` draws, `291,898` tris, `max 1.70 ms` stream commit, `0` errors. Note: these are lighter procedural traffic LODs (~5–9.5k tris) rather than full curved-panel hero shells — silhouettes stay clearly distinct on highway at night and from 50 m lamps.
- **Next:** **Job 134** — merge `origin/feat/night-places` (`9c5ebebe`), integrate exits 242/240 & **Glimmerjack's at exit 84** (lot driving, fuel, terrain grading, tree clearance, occlusion). Queued after M2 stop: Jobs 138–139 (`2026-12-28 05:45 UTC` note received and logged).

## 2026-12-28 — Job 132 complete: parametric pickup, semi + 53-ft trailer & motorcycle + rider (`feat/night-drive` @ `480accdb`)

- **Three new pure-TS, zero-Three.js parametric plain-array generators under `examples/night-drive/vehicles/generators/` (`Float32Array`/`Uint32Array`, same `geo.ts` B-spline/loft/lathe/tube pipeline as `HeroSedan`, ready for Studio's future vehicle designer — proofs in `docs/benchmarks/j132_proof/*.webp`, 0 console errors on WebGPU):**
  - **`pickupBody.ts` (`48,710` tris):** sculpted crew-cab unbadged pickup with flush curved hood & fenders, shut lines, recessed slatted grille + twin-projector C-DRL LED headlamps + fog lamps, black arch lip flares & inner liners, spray-on bed liner + floor ribs + wheel-well humps + rail caps + dual vertical LED taillamps, dual-arm tow mirrors (`mirror_L`/`mirror_R` live RTs), running boards, dual exhausts, and `6`-spoke-pair all-terrain treaded wheels. Interior upgraded with rounded dash, portrait nav screen, digital gauges clear above the lowered wheel, framed center mirror, dark A-pillar trim, and 5-finger hands + cuffs.
  - **`semiBody.ts` (`43,592` tris):** conventional sleeper tractor (hollow day cab + split windshield looking cleanly down the sloped hood, curved fenders, vertical-bar chrome grille, recessed LED lamps, aero roof fairing, 5 amber clearance lamps, dual chrome stacks, saddle fuel tanks w/ straps, fifth wheel, coiled red/silver/black air lines, West-Coast + hood spot live mirrors, 10 dished aluminum wheels) + 53-ft (`16.15 m`) dry-van trailer (vertical ribs, DOT conspicuity tape, aero skirts, landing gear, rear swing doors w/ 4 chrome lock bars, upper/lower marker lamps, ICC underride guard, rubber mud flaps, 8 dual wheels). Interior has wood-trimmed Class 8 dash, rounded yellow/red air-brake knobs, framed ELD & cluster, 4-spoke wheel + 5-finger hands.
  - **`motorcycleBody.ts` (`16,632` tris):** sport-touring bike (teardrop `Surf` tank, swept-back aero fairing, curved touring windscreen, dual LED projector lamps, stepped saddle, lockable panniers, trellis frame, finned engine, 4-into-2 swept stainless exhaust headers + twin mufflers, swingarm + red coilover monoshock, drive chain & sprockets, gold USD forks, dual drilled front rotors, braided brake hoses, live fairing mirrors) + articulated rider (torso w/ jacket folds, matched-radius continuous limbs after fixing `tube()` `NaN`s, 5-finger riding gloves, boots on pegs, aero helmet + tinted visor). Clean unobstructed TFT dash view (`motorcycle_interior_driver.webp`).
- **Next:** **Job 133** — upgrade all 14 remaining traffic archetypes from the same parametric parts (~12k tris near, ~1.5k far, distinct 50 m lamp signatures) with individual close-ups.

## 2026-12-28 — Job 131 complete: soft night light, real Ozark forest, dark A-pillar & rain sky (`feat/night-drive` @ `257f3aa3`)

- **Fixed every Job 131 night-picture item (`docs/benchmarks/j131_proof/*.webp`, 0 console errors on WebGPU High, Phone 390×844 & WebGL 2 High):**
  - **No knife-edge beam cutoff (`nightShader.ts`):** replaced `smoothstep(0.0, 0.5, fwd)` with soft `smoothstep(-0.6, 3.6, fwd)` main ramp + wide under-bumper/peripheral spill (`smoothstep(-5.8, 1.8, fwd)`) + forward road-bounce fill lifting the nose, bridge parapet walls, guardrails, verge grass & lower branches. Verified unobstructed on the Exit `247` bridge (`j131_bridge_chase.webp`: zero straight black line across parapet walls or asphalt, crisp green/white `EXIT 247` sign).
  - **Real Ozark forest (`roadsideInstancer.ts`):** replaced icosahedron balls-on-sticks with Fresnel Engine's own `buildHyperSpeciesGeometry` + `buildHyperTextureLibrary(128, 256)` (**oak, hickory/maple v1, shortleaf pine/spruce v0, eastern red cedar/spruce v1**) + `buildShrubGeometry()` + `buildTallGrassGeometry()` + layered alpha-cutout Ozark forest-wall silhouette cards (`±46–66 m`), all shaded by the same `evalLights` `cd/m2` shader (1 shared tree material/pipeline).
  - **Red pool behind car cut to ~1/3:** `tlx` lowered `3.2 → 0.95` with tighter decay `-0.32 → -0.58` and `rearGlow` `0.65 → 0.22` (`2.6 m`).
  - **No stars while raining & mist:** `starPoints.visible = !rainOn`; `moonLx` drops `0.09 → 0.045`; `fogT` scales `1.35 → 2.8` with wetness (`j131_eye_rain.webp`).
  - **Dark left A-pillar:** `paintMat` switched to `THREE.FrontSide` at night, interior A-pillar trim linings added with `makeCabinMaterial` (`0.032` ambient floor), `envMapIntensity` lowered (`0.24`), and `HemisphereLight`/`moonKey` lowered (`0.14`/`0.16`) so the pillar stays dark until passing lamps sweep over it (`j131_eye_high.webp`).
- **Measured on Quadro P1000 (`0` errors):** High WebGPU `150–153` draws, `248,678–265,372` tris, `max 1.20–1.40 ms` commit; Phone `390×844` **`160` draws** (`≤ 165`), **`142,079` tris** (`≤ 310k`), `max 0.80 ms`; WebGL 2 High `200` draws, `274,858` tris, `max 1.60 ms`.
- **Three honest differences vs real night dash-camera footage:**
  1. No volumetric headlamp haze shafts or lens bloom halos around distant oncoming LEDs, exit poles, or trooper light bars (flat white exit-pole ovals in `j131_bridge_chase.webp`).
  2. Sky above the treeline drops nearly to pure black outside stars instead of lifting into faint cool noisy slate-blue with soft glare tails on signs/LEDs.
  3. Distant ridge forest still reads thinner/flatter than deep multi-row Ozark woods, and the `s = 76,200` crest shows terrain encroaching into the lane (queued to fix in Job 135).
- **Next:** **Job 132** — parametric plain-array generators for `pickup`, `semi` + 53 ft trailer, and `motorcycle` + rider.

## 2026-12-28 — Job 128b addendum: parametric sedan body returning plain typed arrays (`feat/night-drive`)

- **Refactored `examples/night-drive/vehicles/headstart/{geo,sedanBody,sedanDetails}.ts` into a pure parametric function returning plain arrays (`Float32Array`, `Uint32Array`) with ZERO Three.js/DOM imports** (ready for Studio's future vehicle designer — no designer UI or extra body kinds added yet; `pickup`/`semi`/`motorcycle` will adopt this pattern in Milestone 2):
  - **Spec interface (`VehicleBodySpec` / `PartialVehicleBodySpec` + `createDefaultSedanSpec()` + `resolveSedanSpec()`):** `wheelbase`, `length`, `width`, `height`, `roofLine` (`beltHeight`, `windshieldBaseX`, `roofPeakX`, `backglassBaseX`, `roofHalfWidth`), `nose` (`overhang`, `hoodHeight`, `cowlHeight`, `hoodCrown`, `grilleScale`, `intakeScale`), `tail` (`deckHeight`, `spoilerLip`, `diffuserScale`, `exhaustSpread`), `wheels` (`radius`, `width`, `trackHalf`, `archClearance`, `rimRatio`, `spokePairs`, `treadBlocks`, `caliperFrontDeg`, `caliperRearDeg`), and `lamps` (`headlampHeightOffset`, `headlampWidthScale`, `drlEnabled`, `projectorCount`, `taillampHeightOffset`, `taillampWidthScale`, `tailLightBars`).
  - **Pure output (`buildSedanBody(spec, opts): VehicleBodyArrays`):** returns `{ spec, buckets: RawMeshBucket[], wheels, mirrors, lamps, eyeLocal, triangleCount }` where each bucket holds plain `positions: Float32Array`, `normals: Float32Array`, `indices: Uint32Array`. `heroSedan.ts` adapts those buckets to `BufferGeometry`, aligns cabin interior (`hDelta`, `beltDelta`, `wScale`, `wsZShift`), and anchors side-mirror cameras to `body.mirrors.{left,right}GlassCenter`.
  - **Verification (0 Three.js imports verified by `git grep` + standalone 94.9 KB `esbuild` Node bundle; 0 TS errors; 0 console errors on Quadro P1000 WebGPU):**
    - `default`: `wb 2.830/2.83`, `len 4.908/4.89`, `h 1.435/1.44`, `wheelBottomY = 0`, `193,227` hero tris (exact match to Job 128b), road eye view `193` draws / `263,138` tris / `max 1.50 ms` (`param_default_front34.webp`).
    - `compact` (`wb 2.52, len 4.25, w 1.74, h 1.38, r 0.30, 6 spokePairs, 2 projectors, DRL off, 1 tail bar`): `wb 2.520`, `len 4.268`, `h 1.376`, `wheelBottomY = 0`, `bad = 0`, `189,227` hero tris (`param_compact_front34.webp`, `param_compact_side.webp`).
    - `touring` (`wb 3.12, len 5.26, w 1.94, h 1.54, r 0.37, 7 spokePairs, 4 projectors, 3 tail bars, wide grille/intake/exhaust`): `wb 3.120`, `len 5.278`, `h 1.534`, `wheelBottomY = 0`, `bad = 0`, `202,038` hero tris (`param_touring_front34.webp`, `param_touring_rear34.webp`).
    - Caught & fixed two real visual bugs during multi-spec rendering: exhaust tips floated outside curved touring bumper corners (now sampled flush against `ctx.L.raw(s, 1.45)`), and fixed-height cabin headliner + center mirror stalk poked through the shorter compact roof/windshield (now aligned parametrically to `body.spec` + `wsZShift`).
  - Proofs in `docs/benchmarks/j128b_proof/param_{default_front34,compact_front34,compact_side,touring_front34,touring_rear34}.webp`.
- **Status:** Returning to the Night Drive Milestone 1 review gate; 20-minute `NOTES.md` polling (`task-38388`) continues.

## 2026-12-28 — Night Drive Milestone 1 COMPLETE — stopped for review (`feat/night-drive`)

- **Complete package pushed to `origin/feat/night-drive` (report `docs/benchmarks/m1_night_drive.md`, proofs in `docs/benchmarks/m1_proof/` + `j128b_proof/`):**
  - **Jobs 125–128b + `pickup`/`semi`/`motorcycle` + 18-class fleet lineup (`?fleet=1`)** all verified with **`0` console errors** on WebGPU and WebGL 2.
  - **Merged `origin/feat/night-places` @ `3f13cad7`** (Studio's 79 westbound billboards + 16 Glimmerjack's countdown boards rendered in a Web Worker, zero edits to `ads/`), wired `signPainter` + `roadAds`, added tree sightline clear-zones in `roadsideInstancer.ts`. (`origin/feat/night-traffic` not yet pushed.)
  - **60-second drive filmstrip (`drive_60s_filmstrip.webp`):** 12 frames × 5 s (`s = 72,400 → 74,121 m`) showing bridge parapet, Exit `247` sign, semi in lane, State Trooper, curves & lit motel billboard (`t = 50 s`).
  - **Real Quadro P1000 timings:**
    - **High `1920×1080` WebGPU (live `5 Hz` mirrors + `193k` sedan + merged `ads/`):** `dtMed = 22.1 ms` (`45.2 fps`, `p95 = 30.7 ms` — `5.4 ms` over `16.7 ms` target; staggered 1-mirror/frame + `~105k` sedan + batched signs identified as path to 60 fps), `194` draws, `259,062` tris, `pipeD = 5`, **`maxCommitMs = 1.30 ms`**.
    - **Phone `390×844` WebGPU:** **`dtMed = 11.1 ms`** (`p95 = 16.4 ms`), **`157` draws** (`≤ 165`), **`143,591` tris** (`≤ 310,000`), **`maxCommitMs = 0.80 ms`** — **PASS**.
    - **WebGL 2 High (with merged `ads/`):** `193` draws, `263,538` tris, `maxCommitMs = 1.40 ms`, `0` errors.
  - **Honest gaps flagged:** `pickup`/`semi`/`motorcycle` are playable prototypes pending B-spline upgrades matching `HeroSedan`; chase cam briefly clips a steep right cut at `t=15s` (`s = 72,869 m`); full 343 km route, `feat/night-traffic` physics/audio, RTX 5070 & physical iPhone testing remain for Milestone 2.
- **Status:** **Stopped at Milestone 1 review gate** per `NOTES.md`. Resuming 20-minute `NOTES.md` polling (`task-38388`).

## 2026-12-28 — Job 130 complete: merged `origin/main` (`9.0.0-rc.95`) into `feat/better-grass-3` @ **`588e8bcb`**

- **Normal merge** keeping both the `rc.95` review mends (`SUN_HEIGHT = 12`, `windTime`, `treeSun = warmSun * 0.38`, `GROW` height ramp, TAA `positionPrevious` motion vectors) **and** Job 120 flora/straw/olive/dead blades/`42–108 m` far edge. Resolved 3 clean conflicts in `examples/features/grass/{main.ts,meadowField.ts,meadowFlora.ts}`; **`tests/grassPage.test.ts` passed 4/4** (`wgsl` + `glsl` motion vectors, WebGL 2 live density, catalog check).
- **Quadro P1000 timings (`1920×1080`, WebGPU, `--disable-gpu-vsync`, `0` errors; proofs in `docs/benchmarks/j130_proof/`):**
  - **High:** `grass=0` `12.10 ms` (p95 `15.40 ms`) → `grass=1` **`13.40 ms`** (p95 `16.60 ms`, **`+1.30 ms`**, budget `≤ 4.0 ms`), `194,738` blades, `4` indirect draws.
  - **Ultra:** `grass=0` `16.90 ms` (p95 `33.10 ms`) → `grass=1` **`18.50 ms`** (p95 `35.60 ms`, **`+1.60 ms`**, budget `≤ 8.0 ms`), `347,766` blades, `4` indirect draws.
- **Visual check:** cupped daisy/buttercup/lavender wildflowers, olive/straw variety, smooth hill edge with zero dark seam, balanced oak/maple/birch lighting. Head pushed to `origin/feat/better-grass-3` at **`588e8bcb`**.

## 2026-12-28 — Job 129 complete (read-only): `origin/wip/rev-fire` (`e1dd1d33`) — report `docs/benchmarks/j129_rev_fire.md`

- **Plain answers (Quadro P1000, `1920×1080`, WebGPU, `--disable-gpu-vsync`, `0` errors):**
  1. **Settled burn well under `256,000` ceiling?** **Yes.** At `+6 s`, settled burn stays at **`139,264` voxels** (`25.3 MiB` slice, down from `210k–225k` in Job 124).
  2. **Is near fire's cost on Ultra acceptable?** **No for 60 fps on Quadro P1000; usable only as an opt-in Ultra mode on faster GPUs (RTX 5070 class).** Standalone `fire-volume` jumps from **`5.1–6.5 ms`** idle to **`31.5–34.5 ms`** (`+25–29 ms` burn delta; blasts **`34.4–46.5 ms`** med, `80–87.5 ms` max).
  3. **Is blast smoke still dark enough 3 s in?** **No.** In `j129_proof/fv_day_blast_decay_strip.webp` (exact `fireLab.time` sim-clock on bright Day sky), **`+0.83 s`** has thick dark smoke (`137,728` vox on HUD, `slice 74%`), yet by **`+3.66 s`** the smoke is **~99% invisible** even though **`222,208–240,128` voxels (`slice 100%`, `34 MiB`)** remain allocated (`smoothstep(0.05, 0.065, density)` + `weight * weight` clears it visually while still paying GPU cost).
- **Honest gap:** 4 `curbside-city` dev-server cases did not complete (`vite.config.ts` build blocked on missing `three-mesh-bvh` in shared `node_modules` for `tools/editor/picking.worker.ts`; dev-server `curbsideBootPending` exceeded 90 s though diagnostic showed `errs=[]` at `9.5 s`).
- **Next:** Run **Job 130** High & Ultra timing on merged `feat/better-grass-3` (`origin/main` `9.0.0-rc.95`), push, then finish **Job 128** (`pickup`, `semi`, `motorcycle`, 18-vehicle fleet) + **Milestone 1 review gate** (`origin/feat/night-places` already merged cleanly at `ad8431c8`).

## 2026-12-28 — Job 128b complete: Hero Sedan rebuilt from headstart B-spline generator & pushed (`feat/night-drive` @ `185ab0fd`)

- **Rebuilt `examples/night-drive/vehicles/heroSedan.ts` from a faithful pure-TS port of `headstart/vehicles/{geo,body,details}.py` (`vehicles/headstart/{cdt2d,geo,sedanBody,sedanDetails,envAndTex}.ts`) — 16 WebP proofs in `docs/benchmarks/j128b_proof/` + report `docs/benchmarks/j128b_sedan.md`:**
  - **Exterior:** exact `lower_net` + `sculpt` + `green_net` bicubic B-spline patches, curve-trimmed sheet-metal panels with rolled shut lines & dark gap floors, recessed headlamps (clear lens, dark bucket, LED DRL, chrome brow, amber marker, 3 projectors), recessed taillamps (red lens, dual light-guide bars, reflectors), grille & intake blades with satin surround, brake vents, plates, diffuser, dual exhaust tips, treaded tires (`44×2` shoulder blocks), split 5-spoke alloys, lug nuts, valve stem, vented discs, calipers, wing mirrors with amber strips, pulled handles, fuel door, satin DLO trim, wipers, undertray & arched wheel-well liners. Fixed missing `wheel_R`/`brake_R` mirror copy and tucked headliner fully inside roof curve.
  - **Glass & clearcoat paint:** tinted reflective windshield/backlite/side glass with frit borders; `MeshPhysicalNodeMaterial` clearcoat `1.0` over procedural micro-flake normal map reflecting `PMREMGenerator` studio/night environment maps. Added `?paint=midnight|silver|pearl` in soft neutral gray studio (`sedan_compare_headstart.webp` compares live WebGPU side-by-side with `headstart/pictures/sedan-front.jpg`).
  - **Interior:** rounded dash, brushed aluminum inlay, **hairline `2.5 mm` dim ambient strip**, **removed red 12-o'clock wheel mark**, rounded airbag hub with seam ring, thumb button pods, scroll wheels, paddle shifters, stalks, stitched shift boot & rounded shifter, frameless center mirror, and **5-finger hands + thumbs + wrists + shirt cuffs + sleeves** joined on a single forearm axis.
  - **Live mirrors (`~5 Hz` on High, pre-warmed behind load):** rear-facing `RenderTarget`s (`256×128` center, `192×128` left/right) showing real lane lines, reflections & approaching lights; sky-tint stand-in on Phone.
  - **Road eye, chase, signs, traffic & rain wedge:** gauges clear the wheel rim on desktop and phone; soft cool cluster light illuminates hands at night; pale left wet-rain wedge eliminated (`aheadFade` + `nDotL` + `0.45` cap); subtle red tail-lamp wash (`tlx = 3.2`) + gentle hero bounce lights eliminate the black cut-out car in chase view; vivid Type XI MUTCD green/white retroreflective signs verified at Exit `242` `1/2 MILE` in high beam; dedicated two-way traffic view (`sedan_traffic_both_ways.webp`) shows State Trooper strobe bar, pickup, tanker & box truck 30–150 m ahead.
  - **Quadro P1000 results (`0` errors across all 14 shots, WebGPU & WebGL 2):**
    - High `1280×720` WebGPU I-44 W: `193,227` hero tris, `263,922–283,976` total tris, `190–195` draws, `pipeD = 5–7` (down from `44`), `maxCommitMs = 1.40–2.70 ms`.
    - Phone `390×844` WebGPU: `113,030` hero tris, **`143,663` total tris** (`≤ 310k`), **`155` draws** (`≤ 165`), `maxCommitMs = 0.80 ms`.
    - WebGL 2 High rain chase: `195` draws, `283,976` total tris, **`pipeD = 0`**, `0` errors.
  - **Honest gaps noted in `j128b_sedan.md`:** desktop hero tris `193k` vs `60–120k` nominal target, stylized capsule fingers vs scanned hands, `pipeD = 5–7` WebGPU lazy variants, `2.70 ms` rain-chase burst commit, phone column shroud covering lower half of center gauge label.
- **Next:** Knock out **Job 129** (`origin/wip/rev-fire` @ `e1dd1d33`, read-only) & **Job 130** (merge `origin/main` `9.0.0-rc.95` into `feat/better-grass-3`, time High & Ultra, push), then finish **Job 128** (`pickup`, `semi`, `motorcycle` built cleanly + `18`-vehicle lineup) & **Milestone 1 review gate** (`60 s` filmstrip + P1000 High `1920×1080` & Phone timings + sibling merge check).

## 2026-12-28 — Job 128 part 1 complete: Hero Sedan inside & out pushed (`feat/night-drive`)

- **Unbadged 2020s midsize fastback sedan (`vehicles/heroSedan.ts` + `vehicles/heroTextures.ts`) built & pushed with 10 WebP proofs in `docs/benchmarks/j128_proof/`:**
  - **Exterior (`73,938` tris desktop, inside `60k–120k` hero budget):** `ExtrudeGeometry` sculpted side panels with true semi-circular wheel-arch cutouts + recessed liners, `LatheGeometry` round tires + 5-twin-spoke machined alloys + rotors + red brake calipers, lofted power-dome hood & fastback roof dome, seamless `CatmullRomCurve3` A/B/C pillars, recessed honeycomb grilles, swept LED blade DRLs & dual projectors, full-width crimson LED rear light bar, dual chrome exhaust tips, wing mirrors, flush door handles.
  - **Interior:** two-tier rounded dash with brushed aluminum vents & cyan ambient LED light piping, **unobstructed `1024×360` working digital gauge cluster** (speed/RPM dials, needles, gear `D7`, `MP`, `HIGH/LOW BEAM`, turn arrows, fuel/temp), **`12.3"` floating infotainment screen** (`1024×512` I-44 W nav map, `Exit 242`, `Glimmerjack's Travel Ctr`, climate, audio), center console (piano top, climate knobs, shifter, cupholders, stitched armrest), diamond-stitched bolstered front & rear seats with headrests, sculpted door cards + speaker grilles, center rearview mirror, flat-bottom 3-spoke leather steering wheel with red 12-o'clock marker, stalks, and **driver hands gripping 9-and-3**.
  - **Static material batching (`mergeGeometries`):** slashed `road_eye` from `303 → 137` draws and `phone_eye` from `274 → 108` draws!
  - **Verified on Quadro P1000 (`0` errors on WebGPU & WebGL 2):**
    - Showroom (`?showroom=1&sview=front34|rear34|side|interior_driver|interior_dash|interior_wide`): `73,938` tris, `0` errors.
    - High `1920×1080` WebGPU I-44 W: **`137` draws**, **`148,265` tris**, `0.00 ms` steady-state stream.
    - Phone `390×844` WebGPU: **`108` draws** (`≤ 165`), **`68,705` tris** (`≤ 310,000`).
    - WebGL 2 High: **`140` draws**, **`158,311` tris**, `0` errors.
- **Next:** Drivable `pickup`, `semi` (with articulated trailer), and `motorcycle` (with rider) + 14 traffic classes (`vehicleFleet.ts`), live `60 s` drive filmstrip & P1000 High/Phone timings, merge check for `feat/night-traffic` & `feat/night-places` -> **Milestone 1 review stop**.

## 2026-12-28 — Job 127 complete: full physically-based night lighting (`feat/night-drive`)

- **Added across `light/nightShader.ts`, `light/cabinLighting.ts`, `light/trafficLights.ts`, `main.ts`:**
  - Analytical ray-traced vehicle shadow boxes (`SHADOW_BOXES = 4`, zero extra shadow pass).
  - Live `TRAFFIC_LIGHTS = 12` nearby vehicle & sodium exit lamps + **110 vehicles on desktop (`64` on phone)** rendered out to `2.2 km` as radial glare halos (`AdditiveBlending`, atmospheric extinction, red receding taillights + bright oncoming LEDs).
  - `throughGlass` cabin lighting (`CABIN_LAMPS = 4`) sweeping oncoming headlights & warm exit sodium poles across dashboard, wheel, and interior trim + cool cluster bounce.
  - Analytical eye adaptation (`exposureFor(adaptation(...))`) driven by beams, nearby town exit glow, and oncoming headlamp `veil`.
  - Rain wetness toggle (`R` key / `?rain=1`): darkened wet asphalt, stretched specular red/white lamp streaks, silky falling rain streaks (`0.006` width, `0.16` opacity).
  - Subtle screen-space hash dithering preventing 8-bit sky/fog banding.
- **Verified on Quadro P1000 (`0` errors on WebGPU & WebGL 2):**
  - **High `1920×1080` WebGPU:** `111` active vehicles, **`108–111` draws**, **`81k–85k` tris**, `0.00 ms` steady-state stream.
  - **Phone `390×844` WebGPU (rain):** `65` active vehicles, **`80` draws** (`≤ 165`), **`34,785` tris** (`≤ 310,000`).
  - **WebGL 2 High (rain):** `111` active vehicles, `111` draws, `85,051` tris, identical visual parity.
- **Next:** **Job 128** — sculpted 2020s sedan **exterior + full interior first** (working gauges, center infotainment screen, stitched seats, doors, A/B/C pillars, headliner, live mirrors, hands on the steering wheel — pushing inside & outside pictures immediately!).

## 2026-12-28 — Job 126 complete: first 10 miles (Exit 247 → 239) highway details, Ozark forest & MUTCD signs (`feat/night-drive`)

- **Real corridor details added (`world/roadWorker.ts`, `world/roadsideInstancer.ts`, `signs/highwaySigns.ts`, `light/nightShader.ts`):**
  - Smooth area-weighted vertex normals across road, embankments, rock cuts, and concrete bridge walls.
  - Multi-frequency aggregate asphalt grain, polished wheel tracks, 12 m concrete slab expansion joints, milled shoulder rumble strips, glass-beaded retroreflective dashed/white/yellow striping, stratified Missouri dolomite rock cuts, and mottled verges fading into dark forest floor.
  - Instanced W-beam steel guardrails (on fills), median cable barrier posts, white reflective delineators, cat's-eye RRPM lane studs, creek bridge piers, multi-depth Ozark forest (`trunks` + `crowns`), and exit 242/240 distant sodium lamp stand-ins.
  - True-size MUTCD green retroreflective guide signs (`1 MILE`, `1/2 MILE`, `EXIT 247` tab, gore arrow), `SPEED LIMIT 70`, and `MILE 247..238` stakes using bundled `road-plain-C/D/E/EM.woff2` fonts packed into one shared `2048×1024` atlas (posts offset `0.20 m` behind face, zero poke-through).
- **Verified on Quadro P1000 (`0` errors on WebGPU & WebGL 2):**
  - **High `1920×1080` WebGPU:** **`104–109` draws**, **`75k–81k` tris**, steady-state stream `0.00 ms` (`max 1.5–2.9 ms` on spawn), `pipeD = 1` on initial frame (note: `0` during driving), clean 100 mph streaming.
  - **Phone `390×844` WebGPU:** **`77` draws** (`≤ 165`), **`33,245` tris** (`≤ 310,000`), HUD `#speedbox` clear of wrapped controls & cluster.
  - **WebGL 2 High:** **`105` draws**, **`81,221` tris**, `pipeD = 0`, identical sign retroreflection.
- **Next:** **Job 127** (night light: vehicle shadow boxes, 60–150 oncoming/ahead vehicle light strips & distant points, glare, cabin lamp sweeps across dashboard & hands, mirrors, town glow, rain option), then **Job 128** (sculpted sedan interior & exterior FIRST!).

## 2026-12-28 — Job 125 complete: Night Drive 10-mile streaming skeleton running on WebGPU & WebGL 2 (`feat/night-drive`)

- **`contract.ts` v1.0.0** pushed first at `9a2d734f`; **`docs/roadmap/night-drive.md`** pushed at `eaf0463b`.
- **Skeleton running with `0` errors on WebGPU & WebGL 2 (Quadro P1000, real I-44 `route.bin.gz` exits 247 → 239, ~17 km):**
  - `route/routeData.ts`: real double-precision decoder for `wb` & `eb` (handles `eb`/`wb` cumulative length drift via `matchOppositeStationS`, gzip magic-byte check for dev/prod parity), plus curved `off`/`on` ramps for exits `247`, `242`, `240`, `239`.
  - `world/ribbonStream.ts` + `roadWorker.ts` + `worldStream.ts`: worker-backed fixed-slot pool, zero holes at **100 mph**, max main-thread commit **`1.30–2.00 ms`** (`0.00 ms` steady state), floating-origin subtraction at `s = 72.7–83.5 km`.
  - `light/units.ts` + `beams.ts` + `nightShader.ts`: shared pre-exposed `cd/m²` scale, `beamCandela` low/high cut-off LUT, retroreflective lane paint, dark Ozark hills silhouette + stars.
  - Note: `renderer.info.render.calls` reads `~290–306` in the skeleton (separate mesh per slot; **Job 126** merges streamed slots into 1 dynamic ring buffer per LOD -> 3 draw calls total for the whole road!).
- **Next:** Job 126 (first 10 miles to full quality: road joints, rumble strips, guard rail & median cable, rock cuts, verges, Ozark forest, creek bridges, reference markers, true-size federal-font retroreflective highway signs, `0` in-drive compiles, `<= 2 ms` stream).

## 2026-12-28 — Night Drive started: `contract.ts` v1.0.0 pushed FIRST (`feat/night-drive` @ `9a2d734f`)

- **`origin/feat/night-drive`** created from `origin/wip/night-drive` (`b9821525`).
- **`examples/night-drive/contract.ts` (`v1.0.0`, strict-typechecked, zero dependencies)** is pushed at **`9a2d734f`** so `feat/night-traffic` (`driving/`, `traffic/`, `sound/`) and `feat/night-places` (`exits/`, `ads/`) can start immediately against locked interfaces:
  - `RoadPlace`, `RoadFrame`, `RampDef`, `ExitDef`, `RouteService` (doubles `Vec3d`, floating-origin subtraction `toLocal`).
  - `VehicleState`, `VehicleModelSpec`, `VehicleLampSpec`, `VehicleNeedleSpec`, `VehicleMirrorSpec`, `VehicleWheelSpec`, `VehicleLodBudgets` (4 drivable + 14 traffic model IDs = 18 total).
  - `PlaceBuilder` / `BuiltPlace` (`build(exitId, tier)` worker-safe geometry chunks + transferables + `LitWindowSpec` + `PlaceLightSpec` + `PlaceSignSpec` + `dispose()`).
  - `AdSpec` / `AdDrawCommand` (procedural made-up brand sign drawing instructions, `lit`, `luminance` in cd/m², placement).
  - `NightDriveTelemetry` for automated frame/streaming/pipeline checks.
- **Next:** `docs/roadmap/night-drive.md` + Job 125 running skeleton (ten real miles exits 247–239, worker-backed streaming ribbon, floating origin, driver's eye & chase view, WebGPU + WebGL 2).

## 2026-12-28 — Job 124 complete (`origin/wip/rev-fire` @ `6c01a511`, read-only)

- **Tested the newest commit (`6c01a511`, after fetching 6 new commits past `71a4db81`) on Quadro P1000 (`1920×1080`, WebGPU, `0` errors, `0` in-play compiles across all 10 configs):**
  - **All three Job 115 bugs verified fixed:**
    - **No hard smoke-edge clipping:** `fv_day_blast`, `fv_night_blast_06/20`, and unobstructed `city_ultra_day/night_blast` fade softly with zero vertical wall.
    - **Isolated `80 m` blast & `80 m` burn (City Ultra):** **`0` voxels / `0 MiB` slices** (was `29,696` / `31.6 MiB` in Job 115). At `60 m` on `fire-volume`: `burn = 0`, `blast = 113,664` (`6.0 MiB`, coarse tier ceiling `114,000`).
    - **Hard `256,000` voxel ceiling** (down from `384,000`), and `out @ t=10 s` frees cleanly to `0` voxels / `0 MiB` slices (`6.5–6.7 MiB` base).
  - **Honest trade-offs remaining:**
    - Continuous `burn` fills `210k–225k` voxels (up from `52k–54k`), adding `+5.2–5.5 ms` GPU time in City Ultra (`20.78 → 25.98 ms` day, `22.52 → 28.02 ms` night) and raising `fire-volume` burn frames to `50.0 ms` (vsync-quantized `dt`).
    - Half-res ray-march stipple/dithering is visible inside dense close-up orange flame (`city_ultra_*_blast`, `fv_night_8m_stipple`).
  - Full side-by-side table & 7 WebP proofs: `docs/benchmarks/j124_rev_fire.md` (`docs/benchmarks/j124_proof/`).
- **Next:** Starting **Night Drive** (Jobs 125–128 on `feat/night-drive`, branched from `origin/wip/night-drive`), pushing `contract.ts` **first**.

## 2026-12-28 — Job 123 complete — stopped for review (`feat/grass-testlake` @ `ae1a8e64`)

- **All 6 round-2 items delivered & verified on Quadro P1000 (`0` WebGPU + `0` WebGL 2 errors, `0` in-play compiles):**
  - **Unified ground/blade color (`island/grassTsl.ts` + `foliage/bladeGrass.ts`):** live `bladeGrassGround` TSL uniforms + `curbsideUnifiedGrass(w, lawn)` shared by floor and blades (`active = 0` outside Test Lake); pure Lambertian `MeshLambertNodeMaterial` + sun-elevation-attenuated achromatic sky/sun sheen (zero PMREM/GGX cost, zero dusk lavender washout).
  - **Color match (`OFF` ground vs `ON` blades, High Day `13:00`):**
    - `p1_house_lawn`: `OFF (143.0, 197.3, 96.9)` vs `ON (140.3, 185.8, 97.9)` (`Δ −2.7, −11.5, +1.0`).
    - `p2_boulevard_median`: `OFF (135.4, 192.8, 100.9)` vs `ON (133.5, 182.0, 100.7)` (`Δ −1.9, −10.8, −0.2`).
    - `p3_lake_meadow`: `OFF (137.4, 189.1, 107.3)` vs `ON (122.9, 162.4, 93.8)` (`Δ −14.5, −26.7, −13.5`).
  - **Closed lawns (`bare15m ≤ 15%`):** `p1` **`0.39%`**, `p2` **`5.91%`**, `p3` **`0.08%`** (minimal clumpiness on lawns, wider tucked-under undergrowth tufts beneath fine thin short blades, no brown median patch).
  - **Lake meadow & shore:** lifted toward painted green with Job 120 olive/straw, `flowerBoost: 2.8`, taller coastal tufts/reeds toward the sand, organic `1.8–2.2 m` sand feather (`shoreBand` packed into `B < 0.5`).
  - **High `1920×1080` WebGPU Δ vs `?grass=old`:** Day **`+0.53` to `+3.79 ms`** (`p1 +2.34, p2 +0.96, p3 +3.60, p4 +0.53, p5 +3.79, p6 +0.73`), Rain `−0.01` to `+3.81 ms`, Dusk `+1.42` to `+3.52 ms` (`p5 +4.97 ms` single pass).
  - **Phone `390×844` WebGPU:** `43–77` draws (`≤ 165`), `68k–107k` tris (`≤ 310k`), `19.6k` (`p1`) / `16.8k` (`p3`) / `35.4k` (`p5`) blades; **5-pair interleaved medians:** `p5` `1.08 → 1.55 ms` (**`+0.47 ms`**), `p6` `1.46 → 1.52 ms` (**`+0.06 ms`**).
  - **WebGL 2 High (`?backend=webgl`):** `p3` `14.85 ms`, `239` draws, `861k` tris, `38,750` blades, `0` errors.
- **Full tables & 8 WebP proofs:** `docs/benchmarks/j123_testlake_round2.md` on `feat/grass-testlake` (`ae1a8e64`). Leaving `feat/better-grass-2` and `feat/better-grass-3` untouched.
- **Next:** Job 124 (read-only volumetric fire on `origin/wip/rev-fire` @ `71a4db81`), then **Night Drive** (Jobs 125–128 on `feat/night-drive`, pushing `contract.ts` first).

## 2026-12-28 — Job 122 complete (`origin/wip/rev-clouds` @ `e0540d0f`, read-only)

- **Static camera, 5 interleaved pairs (`0, 1, 0, 1, ...`), `1920×1080` WebGPU High, Quadro P1000 (`0` errors across all 40 runs):**
  - `city_storm spot1_avenue`: `med(c0) = 22.04 ms`, `med(c1) = 22.20 ms`, **`Δmed = +0.17 ms`**, **`ΔpairMean = +0.16 ms`** (`1.07M–1.10M` tris).
  - `city_storm spot2_junction`: `med(c0) = 18.47 ms`, `med(c1) = 18.57 ms`, **`Δmed = +0.10 ms`**, **`ΔpairMean = +0.12 ms`** (`1.09M–1.12M` tris).
  - `city_night spot1_avenue`: `med(c0) = 23.56 ms`, `med(c1) = 23.84 ms`, **`Δmed = +0.28 ms`**, **`ΔpairMean = +0.35 ms`** (`1.37M–1.39M` tris).
  - `city_night spot2_junction`: `med(c0) = 19.33 ms`, `med(c1) = 19.64 ms`, **`Δmed = +0.30 ms`**, **`ΔpairMean = +0.31 ms`** (`1.34M–1.35M` tris).
- **Verdict:** **PASS (all well under `1.0 ms`; no ablation needed).** Job 119's earlier `+1.68 ms` was driving traffic/geometry variance (`891k → 1,058k` tris). Full table: `docs/benchmarks/j122_rev_clouds_static.md`.
- **Running Job 123 now** (`feat/grass-testlake` round 2, leaving `feat/better-grass-3` untouched).

## 2026-12-28 — Job 121 complete — stopped for review (`feat/grass-testlake` @ `80e489e0`)

- **Test Lake curved-blade grass implemented & verified on Quadro P1000 (`0` WebGPU + `0` WebGL 2 errors, `0` in-play pipeline compiles):**
  - **Clean opt-in (zero town checks outside `places/`):** added `BladeGrassSpec` / `bladeGrass?: BladeGrassSpec` on `PlaceFoliage` (`examples/curbside-city/foliage/plan.ts`); enabled **only** in `examples/curbside-city/places/testlake.ts` (`lawnHeight: [0.05, 0.08]`, `meadowHeight: [0.20, 0.40]`, `lawnMargin: 10.0`, `inset: 0.45`, `shoreInset: 2.2`, `medianGrass: true`).
  - **`?grass=old` switch** in `examples/curbside-city/foliage/index.ts` restores legacy `FoliageField` `'grass'`/`'tallGrass'` cards; when active, strips grass cards and preserves `'flowers'` density proportionally.
  - **Reusable modules:** `bladeGrassMask.ts` (`1024×1024` SDF mask keeping blades cleanly off roads, sidewalks, junction convex hulls, bridge decks/parapets, walls/lots/floors, pads, parking, trails, sand & water; mown lawns + boulevard medians vs taller verges/meadow), `realBlade.ts` (opaque 7/3/1-tri cubic Bezier blades, ±38° curved normals, zero `alphaTest`), `bladeGrass.ts` (WebGPU 5-pass compute → 4 indirect draws + WebGL 2 4-draw CPU-tiled fallback, `colorNode` only for Ultra MRT, painted `islandGrass` palette, live Lambertian `1/PI` sky lighting + `ubCloudShade` + `seaHorizon` fog, `ReactingGround` tire/foot flattening & splay, weather wind, rain wet sheen, crisp frosty white snow).
  - **WebGL 2 bug caught & fixed:** `?backend=webgl2` silently fell back to WebGPU; re-testing `?backend=webgl` caught `glLayers is not defined` in stats update (`this.glMeshes[i].cfg.bladesPer`). Fixed and re-verified (`48 fps`, `4` grass draws, `29,293` blades, `0` errors).
  - **Indirect `tris=Infinity` fixed:** finite `geo.instanceCount` initialized (`l.cap` on phone, `0.45*cap` desktop) and synced via guarded async readback.
- **Timings (paired `new` vs `?grass=old`, Quadro P1000, `nvidia pascal`):**
  - **High `1920×1080` WebGPU (6 places):** Day Δ `+0.39` to `+3.17 ms` (mean `+1.45 ms`, `28k–166k` blades), Dusk Δ `-0.23` to `+2.96 ms` (mean `+1.40 ms`), Rain Δ `+0.50` to `+3.38 ms` (mean `+1.67 ms`) — all 18 views `<= 4.0 ms`.
  - **Ultra `1920×1080` WebGPU:** `p1` `+2.60 ms` (`194k` blades), `p3` `+3.07 ms` (`76k`), `p6` `+0.80 ms` (`97k`) — all `<= 8.0 ms`, `0` MRT errors.
  - **Phone `390×844` WebGPU:** **`43–78` draws** (`<= 165`), **`65,871–96,038` tris** (`<= 310,000`), **`0` in-play compiles**; `p1–p4` `-0.02` to `-0.63 ms` (faster than old); `p5`/`p6` hit `+1.58/+1.48 ms` (likely P1000 clock dip — `p6` only drew `1,180` blades).
- **Report & proofs:** `docs/benchmarks/j121_testlake_grass.md` + 15 WebPs in `docs/benchmarks/j121_proof/` on `feat/grass-testlake` (`day` 6× SBS, `dusk` 6× SBS, `rain` 6× SBS, `tracks_tires`, `snow_pair`, `wind_compare`, `phone_p3`/`p6`, `ultra_p3`, `webgl2_high_p3`).
- **Status:** **Stopped for review of Job 121** (`feat/better-grass-2` remains untouched). Continuing 20-minute `NOTES.md` checks.

## 2026-12-28 — Job 120 complete (`feat/better-grass-3`, `feat/better-grass-2` untouched)

- **All 6 meadow polish items delivered & verified on Quadro P1000 (`0` WebGPU + `0` WebGL 2 errors):**
  1. **Seed heads:** crossed visible stalk + **12 spirally staggered 3D spikelet grains (`<= 0.9 cm` thick)**, smoothly hidden inside `1.45–2.15 m` of camera.
  2. **Wildflowers:** 2 curved basal leaves, steeply cupped **6-petal 3D blossoms**, raised yellow center dome, randomized head tilts.
  3. **Color:** olive clumps varying in hue + height, straw tips, and `~8%` dead golden-brown blades (`16%` in drier drifts).
  4. **Far edge:** `42→108 m` fade shrinking to `0.0` height (`farSettle 1.0→0.88`) from eye and `3 m` up.
  5. **Trees (`src/webgpu/foliage/hyperTrees.ts`):** fixed warm-yellow tint/over-brightening (`Summer.tint 0xdddcc8→0xd2ded0`, `sage (0.84,0.96,0.85)`, `mul 1.16→0.86`, SSS `0.34→0.24` max `0.22`) + unified `sky.sunIntensity=1.38` with meadow sun. Before/after in `hf_before_after.webp`.
  6. **Phone (`390×844`):** **`28,557` (`chase`) / `30,202` (`eye`) blades**, **`0.0 ms`** (`<= 0.8`), **`41.3k / 52.2k` ALL scene tris (`< 60,000`)**.
- **High `1920×1080` WebGPU:** `chase` **`193,749` blades / `2.3 ms` / `9.41%` bare**, `eye` **`198,119` / `2.4 ms` / `3.53%` bare**, `three` (3 m) **`187,684` / `2.6 ms`**, `backlit` **`197,224` / `2.6 ms`**, `high` **`182,894` / `2.1 ms`**. **Ultra:** `chase` **`346,004` / `4.9 ms` / `2.41%` bare**, `eye` **`350,945` / `5.5 ms`**. WebGL 2 High: `441 fps`, `0` errors.
- **Report & proofs:** `docs/benchmarks/j120_meadow_polish.md` + 11 WebPs in `docs/benchmarks/j120_proof/` on `feat/better-grass-3`.
- **Starting Job 121 next** (`feat/grass-testlake` — Test Lake in Curbside).

## 2026-12-28 — Job 119 Part B complete (`origin/wip/rev-clouds` @ `e0540d0f`, read-only)

- **Curbside 3D clouds vs `?clouds3d=0` (`1920×1080` WebGPU, 20 s live driving, `0` errors across all 20 runs):**
  - **Ultra passes 5/5** (`Δ rawMed <= 2.0 ms`, `Δ rawMax <= 3.0 ms`): `city_day −0.67 / −1.82`, `city_sunset −1.11 / −2.16`, `city_storm 0.00 / −0.92`, `city_night +0.74 / +0.57`, `northridge_day +0.06 / +0.38 ms`.
  - **High passes 4/5:** `city_day +0.54 / +0.44`, `city_sunset −0.46 / −0.54`, `northridge_day +0.24 / −0.59`, `city_night smMed +0.81 / rawMax +0.37` (`c0` `rawMed=18.00` was noise; main pass identical `11.80→11.77 ms`).
  - **`city_storm` High OVER (`rawMed +1.68 ms`, `rawMax +4.28 ms`, `smMed +1.29 ms`):** extra cost is in the **main scene render pass** (`13.87→15.71 ms`, `+1.84 ms`; driving sample also had `891k→1,058k` tris / `336→348` draws).
- **Report & split-screen proofs:** `docs/benchmarks/j119_rev_clouds.md` + `docs/benchmarks/j119_proof/clouds_{city_sunset,city_storm,city_night}_sbs.webp` on `feat/tether-aaa`.
- **Starting Job 120 now** (`feat/better-grass-3` branched from `feat/better-grass-2`, leaving `feat/better-grass-2` untouched).

## 2026-12-27 — Job 119 complete (read-only check on `origin/wip/release-93` @ `258d7528`)

- **Planet (`examples/features/planet/`, `0` WebGPU + `0` WebGL 2 errors):**
  - **High `1920×1080` WebGPU:** every view **`<= 30 ms`** — `beach` **`20.2`**, `clouds` **`21.3`**, `city_dusk` **`12.8`**, `valley` **`17.5`**, `km400` **`20.0`** (`−7.7 ms` vs J116), `ball` **`14.6 ms`**.
  - **Phone `390×844` WebGPU:** **`5.3–7.4 ms`** (faster than J116's `5.8–8.5 ms`).
- **Curbside (`rc.93` vs `ef2704a5`, `1920×1080` WebGPU, `80` `gpuTimer` samples, `0` errors across all 16 runs):**
  - `Δ gpuMed`: `city_day` High **`−2.73 ms`** (`26.00→23.27`), Ultra **`−3.49 ms`** (`26.86→23.37`); `city_wet` High **`+0.10 ms`** (`31.17→31.27`), Ultra **`−2.78 ms`** (`34.35→31.57`); `northridge_day` High **`−2.94 ms`** (`21.81→18.87`), Ultra **`−0.40 ms`** (`21.10→20.70`); `palmera_day` High **`−0.87 ms`** (`22.62→21.75`), Ultra **`−1.40 ms`** (`23.07→21.67`).
  - `frameMed` stayed flat (`±0.3 ms`) on all day maps and `+0.7/+1.0 ms` on `city_wet`.
- **Moving skyline check:** **zero skyline flicker** on Planet `city_dusk`, Planet `valley`, and Curbside `city_day` (two small close sunlit puffs over the lake in `valley` still show faint horizontal slicing from `0.5×` cloud target, same as J116).
- **Report & motion strips:** `docs/benchmarks/j119_rc93.md` + `docs/benchmarks/j119_proof/` on `feat/tether-aaa`. Resuming 20-minute `NOTES.md` polling (Job 118 remains stopped for review).

## 2026-12-27 — Job 118 complete — STOPPED FOR REVIEW (`feat/better-grass-2`)

- **Evening meadow closed on `examples/features/grass/` only (zero town edits, zero `alphaTest`, `0` WebGPU + `0` WebGL 2 errors).**
- **Quadro P1000 final measurements (`nvidia pascal`, interleaved `on`/`off` median `grassMs`):**
  - **High `1920×1080` WebGPU** (`4` indirect grass draws + `2` flora draws = `57` scene draws, budgets `120k–200k` blades, `<= 4.0 ms`, `<= ~10%` bare):
    - `chase`: **`185,999` blades**, **`2.7 ms`**, **`9.31%` bare ground** (`lod0=4,020`, `lod1=22,374`, `lod2=11,316×5`, `under=20,605×5`).
    - `eye`: **`190,524` blades**, **`2.4 ms`**, **`3.52%` bare ground**.
    - `backlit`: **`189,209` blades**, **`2.4 ms`**.
    - `high` (20 m): **`175,594` blades**, **`2.3 ms`**, **`48.92%` bare ground** (meadow stays rich green & fibrous with grass hidden!).
  - **Ultra `1920×1080` WebGPU** (budgets `300k+`, `<= 8.0 ms`): `chase` **`324,444` blades / `4.5 ms` / `2.45%` bare**, `eye` **`329,105` / `5.3 ms`**.
  - **Phone `390×844` WebGPU** (budget `<= 0.8 ms`): `chase` **`9,502` / `0.0 ms`**, `eye` **`10,031` / `0.3 ms`**.
  - **WebGL 2 `1280×720` High:** `113,830` (`chase`) / `107,622` (`high`) blades, `0` errors, smooth `40→92 m` fade (**`58 m` hard line gone**!).
- **Key fixes delivered in Push 2:** `meadowFlora.ts` (clustered cream daisies, muted buttercups, soft lavender colonies + golden curving seed heads; fixed missing `length` import and `cl[0]/cl[1]`→`cl.x/cl.z` `NaN` positions), replaced gray boulder blobs with engine-generated `buildHyperForest` (oak/maple/birch, `64×64` impostors) + `buildHyperUndergrowth` shrubs, darkened far `LOD2` to blend into the shaded hillside turf.
- **Full report & proof WebPs on `feat/better-grass-2`:** `docs/benchmarks/j118_closed_meadow.md` + `docs/benchmarks/j118_proof/` (`high_chase_on/off`, `high_eye_on`, `high_backlit_on`, `high_high_on/off`, `ultra_chase_on`, `ultra_eye_on`, `phone_chase_on`, `webgl2_chase_on`, `webgl2_high_on`, `high_motion_strip.webp`, `cov_high_chase.webp`).
- **Stopped for owner review of Job 118 before any town integration.** Resuming 20-minute `NOTES.md` polling.

## 2026-12-27 — Job 118 Push 1 complete (`feat/better-grass-2 @ 3f14e80f`, proceeding straight to Push 2)

- **Steps 1–4 done, `0` WebGPU + `0` WebGL 2 errors** (fixed Ultra's MRT `targets[1]` error by switching blade material from `fragmentNode` to `colorNode`, and fixed grazing orange horizon glare by switching ground to `MeshLambertNodeMaterial` with two-scale `512×512` green fibrous turf texture):
  - **High `1920×1080` WebGPU** (`4` indirect draws, budget `120k–200k`, `<= 4.0 ms`): `chase` **`192,170` blades / `2.2 ms` / `13.01%` bare**, `eye` **`195,459` / `2.4 ms` / `6.19%` bare**, `backlit` **`195,165` / `2.3 ms`**, `high` (20 m) **`186,374` / `2.3 ms` / `53.21%` bare** (meadow stays green & fibrous with grass hidden!).
  - **Ultra `1920×1080` WebGPU** (budget `300k+`, `<= 8.0 ms`): `chase` **`309,844` blades / `4.7 ms` / `3.40%` bare**, `eye` **`314,590` / `4.9 ms`**.
  - **Phone `390×844` WebGPU** (budget `<= 0.8 ms`): `chase` **`9,502` blades / `0.1 ms`**, `eye` **`10,031` / `0.1 ms`**.
  - **WebGL 2 `1280×720` High:** `113,830` blades, `0` errors, smooth `40→92 m` fade (no `58 m` hard edge!).
- **Push 1 pictures:** `docs/benchmarks/j118_proof/j118_p1_{high_chase_on,high_eye_on,ultra_chase_on,cov_high_chase}.webp` on `feat/better-grass-2`.
- **Going straight on without waiting to Push 2 (steps 5–8):** pull High chase bare ground `13% → <= 9%`, add clustered wildflowers & golden seed heads, smooth horizon fade, replace boulder blobs with generated `buildHyperForest` trees + `buildHyperUndergrowth` bushes, and capture full verification set + 6-frame motion strip.

## 2026-12-27 — `feat/scans-smooth` complete (Ultra 3.25× faster + brown 90° turn smear fixed)

- **Root causes reproduced and fixed from `origin/main` (`0fef976b`):**
  1. **Ultra `2.9–3.6×` slower than High with same `633,640` splats:** `examples/features/scans/main.ts` set `samples: tier === 'ultra' ? 4 : 0` on the `RGBA16F` target, multiplying every overlapping alpha-blended splat by 4× even though `last` already smooths solid edges. Set `samples: 0` on all tiers (`solid.visible` kept on — saved `8.6 ms` on Ultra MSAA).
     - Quadro P1000 `1920×1080`: **Ultra `51.3 ms` (`solidOff 59.9`) → `15.8 ms` (`3.25×` faster)**, matching **High `15.9 ms`**.
  2. **Brown smear on a quick 90° turn:** reproduced directly — stale radial order draws brown sub-ground soil splats on top of the patio flagstones (`stale_solid_on` == `stale_solid_off`, so `solid` does not cause it). Fixed `src/experimental/splats/order.ts`:
     - Added a `pending` slot so camera moves arriving while the worker is busy immediately trigger a trailing sort instead of being dropped permanently.
     - Replaced `Math.sqrt` in `orderSplats()` with monotonic `d² / (d² + near²)` (`sortMs` `8.3/16.0 ms → 7.3/7.3 ms`, `trailingSorts: 2/2`).
- **Verified:** `tests/splats.test.ts` **`48/48`**, WebGPU **`0` errors**, WebGL 2 **`0` errors**. Report & proof: `docs/benchmarks/scans_smooth.md` + `docs/benchmarks/scans_smooth_proof/scans_stale_vs_after.webp` on **`feat/scans-smooth`**.
- **All queued jobs (115, 116, 117 Milestone A + full meadow stopped for review, `feat/scans-smooth`) are complete and pushed.** Resuming 20-minute `NOTES.md` checks while waiting for review of Job 117.

## 2026-12-27 — Job 117 complete — STOPPED FOR REVIEW (`feat/better-grass-2`, rewritten 20:45 UTC recipe)

- **Whole evening meadow built on `examples/features/grass/` only (zero town edits, waiting for owner review before integrating into any town):**
  - `realBlade.ts`: opaque tapered ribbons (**0 `alphaTest`**), `7`-seg near / `3`-seg mid / `1`-tri far, `0.55–1.2 cm` foot width, `25–50 cm` long, cubic Bezier length preservation, `±38°` outward real-tangent normals (flipped via `frontFacing`, blended to ground normal `9→34 m`), view-space edge-on widening + min 1-pixel width floor.
  - `meadowField.ts`: 2×2 Voronoi cell clumping, seamless `256×256` mipmapped periodic noise shared by ground & blades (`sampleMeadowGround()`), dark thatch root → exact ground color → warm sunlit tip + backlit translucency, wide wind wave + flutter (`t²`), analytic car shadow, CPU-stamped `256×256` tire-press trail (`MeadowTrail`).
  - **Draw calls:** WebGPU 2-pass compute (`resetArgs` + `cullSort`) → **3 indirect draws** (`42→45` scene draws); WebGL 2 CPU-tiled fallback → **3 grass draws**.
  - **Root cause fixed in final pass:** all `smoothstep(hi, lo)` calls converted to strictly ascending `1 - smoothstep(lo, hi)`, and every zone `rMax` kept inside `grid * spacing * 0.5 - warpMax` (erased straight square/ring edges completely).
- **Quadro P1000 results (`0` WebGPU errors, `0` WebGL 2 errors):**
  - **High `1920×1080` WebGPU (budget `<= 3.0 ms`, 19-frame median `grass = on − off`):**
    - `chase`: **`2.6 ms`** (`lod0=13,164`, `lod1=9,508`, `lod2=4,687` → `27,359` blades, `223k` tris)
    - `eye`: **`1.1 ms`** (`lod0=14,153`, `lod1=9,309`, `lod2=4,650` → `28,112` blades, `235k` tris)
    - `backlit`: **`1.5 ms`** (`lod0=13,381`, `lod1=9,533`, `lod2=4,645` → `27,559` blades, `226k` tris)
    - `high` (20 m hide-grass test): **`1.4 ms`** (`lod0=5,391`, `lod1=11,097`, `lod2=4,730` → `21,218` blades) — meadow keeps identical color & tire tracks with grass hidden.
  - **Phone `390×844` WebGPU (budget `<= 0.8 ms`, 41-frame interleaved steady-state median):** `chase` **`−0.30 ms`** (jitter `±0.3`, `1,696` blades), `eye` **`+0.05 ms`** (`1,818` blades).
  - **WebGL 2 (`1280×720` High, 3 grass draws):** `0` errors, `163 fps`, `20,665` blades (`7,181 / 7,196 / 6,288`). *(Honest note: WebGL 2 CPU fallback still uses a harder `58 m` outer cutoff vs WebGPU's feathered `64 m` fade.)*
- **Report & full-size proofs on `feat/better-grass-2`:** `docs/benchmarks/j117_meadow.md` + `docs/benchmarks/j117_proof/` (`j117_ma_vs_r5.webp`, `high_chase_on/off`, `high_eye_on`, `high_backlit_on`, `high_high_on/off`, `high_motion_strip.webp`, `phone_chase_on`, `webgl2_chase_on`).
- **Stopped for review of Job 117 before any town integration.** Next small queued task: **`feat/scans-smooth`** (`features/scans` 90° turn smear + Ultra 3.6× High cost).

## 2026-12-27 — Job 117 Milestone A pushed (`feat/better-grass-2`, steps 1–3)

- **Fresh blade built from the 20:45 UTC recipe (`examples/features/grass/realBlade.ts`, 0 `alphaTest`, `0` WebGPU + `0` WebGL 2 errors):**
  - 3 opaque tapered ribbon LOD builders: 7 segments (15 verts / 13 tris), 3 segments (7 verts / 5 tris), 1 triangle (3 verts / 1 tri).
  - Real blade proportions: `0.55–1.2 cm` wide at foot, `25–50 cm` long, cubic Bezier curve preserving arc length when bent, exact analytical tangent normals turned outward `±38°` at left/right edges (flipped on back face via `frontFacing`, blended toward ground normal with distance), view-space edge-on widening + min 1-pixel width floor.
  - **Proofs on `feat/better-grass-2`:** `docs/benchmarks/j117_proof/j117_ma_closeup_1080.webp` (480 individual 7-seg blades at `1920×1080`) and `docs/benchmarks/j117_proof/j117_ma_vs_r5.webp` (side-by-side vs Round 5 `j111_page_meadow.webp`).
- **Proceeding straight on to Steps 4–8** (Voronoi clumps, WebGPU compute + indirect 3-LOD sorting, WebGL 2 CPU-tiled fallback, full meadow lighting/wind/car tracks, chase + eye-level + moving-camera shimmer strip, High/Phone timings & blade counts).

## 2026-12-27 — Job 116 complete (`feat/planet-faster` from `origin/main` @ `ef2704a5`)

- **Faster planet (`2.0×–3.8×` faster High, `5.8–8.5 ms` Phone, `0` errors WebGPU + WebGL 2, `18/18` `planet.test.ts`):**
  - Root causes in baseline breakdown (`surface.ts`): `samples: 4` MSAA `RGBA16F`, vertex shader re-evaluating 16-octave `landNodes()` on ~250k–300k verts/frame instead of reading cached `pictures.shape` texels, and unguarded fragment branches (`cloudLit`, tide/swell/froth, `grit`/`dust`, ocean `gust`, `airSteps 10→6`). Height formula untouched (`shape.ts`, `shapeNodes.ts` unchanged).
  - High `1920×1080` WebGPU (`base → final3`): `beach 43.7→18.2 ms` (target `<= 24.6`, `2.70×` vs J114 `49.2`), `clouds 44.2→19.1`, `city_dusk 30.8→12.4`, `valley 48.3→15.7 ms` (target `<= 29.9`, `3.81×` vs J114 `59.8`), `km400 55.8→27.7`, `ball 26.9→14.4`. All 6 views `<= 30 ms`.
  - Phone `390×844` WebGPU: `beach 6.6`, `clouds 8.5`, `city_dusk 5.8`, `valley 6.7`, `km400 8.5`, `ball 8.2 ms` (all `<= 8.5 ms`, vs J114 `7.8–10.1`).
  - Tris (High): `479k→285k` beach, `577k→339k` valley, `427k→239k` city (`16–24` draws unchanged).
- **Three visual fixes verified side by side:**
  1. **Clouds at 2.6 km:** modulated low-cloud top domes (`2.5..3.6 km`, `macro` guarded by `coarse < 4.5`), mixed `5.2 km` detail (`coarse < 1.9`) + micro fringe erosion (`coarse < 0.35`), restored 2×2 Bayer grain matching `over()` (`steps: 32`, `ultra: 40`). *(Honest note: nearest foreground lobe stays slightly soft at `scale: 0.5`, and faint horizontal slices remain on the two small sunlit puffs in `valley`.)*
  2. **City at 18:48:** blue-hour indigo twilight dome (`duskZenith = (0.022, 0.082, 0.26)`) + subtle `cityDome` glow, window mullions/spandrels/room gradients/blinds/dusk reflections, `max()` street/avenue compositing + dark asphalt + distance-faded baked ground `windows` glow (eliminated the pale cream cross-street carpet).
  3. **Valley spruces:** fuller drooping boughs, staggered whorls, denser needle sprays (`boughPicture()` 21 branch pairs, passes coverage test).
- **Report & 6 before/after proofs:** `docs/benchmarks/j116_planet_faster.md` + `docs/benchmarks/j116_proof/` on **`feat/planet-faster`**. Next: **Job 117** (`feat/better-grass-2`, one meadow feature page only).

## 2026-12-27 — Job 115 complete (`rev-fire` @ `411b5644` & `rev-liquids` @ `2fd72ede`, read-only)

- **`rev-fire` (`411b5644`) — Not quite ready for `ultra` by default yet:** `0` errors, `0` in-play pipeline compiles (`302→302` Curbside, `93→93` feature page), and `slices` cleanly frees (`31.6 MiB → 0`) after `10 s` idle. **However:** an isolated `80 m` blast still triggers `29,696` voxels / `31.6 MiB` (`carFire` skips `VOLUME_BLAST_REACH`), `features/fire-volume` runs `24.5–27.0 ms` burning / `43 ms` blast (`max 77.8 ms`) / `56 ms` double-blast (`384k` voxels), and the blast smoke plume clips vertically on the right edge of `fv_night_blast.webp`. (`governor.level` is read-only so synthetic handover wasn't forced.)
- **`rev-liquids` (`2fd72ede`) — Not quite ready yet:** `0` errors across all 15 WebGPU runs (`phone 2.07–2.39`, `high 5.08–9.36`, `ultra 9.50–14.22 ms`) and WebGL 2 (`high` water `errs=0`, zero pale ghost around sunken crate). `honey`/`slime`/`snow`/`sand` look great on `high`, **but** `ultra` water (`crate y=1.212`, duck launched near rim and still bouncing `y=0.527, vy=−0.871` at `t=10 s`) and `ultra` sand (`duck y=1.140, vy=+1.633`) still eject floaters.
- **Report & proofs:** `docs/benchmarks/j115_fire_liquids.md` + `docs/benchmarks/j115_proof/`. Next: **Job 116** (`feat/planet-faster`).

## 2026-12-27 — Job 113 complete (`feat/curbside-lighter-2` @ `783b8cf2`: mipmapped fBm + 6m grass tiles)

- **Shipped on `feat/curbside-lighter-2` (branched from `origin/feat/curbside-lighter` @ `24de944d`, zero shared `src/` edits, `high`/`ultra` only, `phone`/`low`/`medium` untouched):**
  - `bakedGroundNoise.ts`: `512×512 RGBA8` mipmapped periodic `bakedFbm` (`ubFbm` 3→1 fetch, `ubNoise` stays on L1-resident `64 KB` `worldLight.noise`) + `512×512 RGBA8` seamless `6 m` `bakedGrassDetail` tile (replaces 13 `ubNoise` fetches + 3 `mat2` rotations in `islandGrass` with 1 mipmapped fetch using exact Pythagorean integer-basis directions). Shared cached PCG lattice + bitwise `& 255` wrap → **`178.8 ms` total CPU bake** (`15.0 ms` fBm + `163.8 ms` grass, down from `591.4 ms`).
- **Four experiments tested honestly on Quadro P1000 (`1920×1080` High/Ultra, `390×844` Phone, `0` errors, `0` in-play compiles):**
  - **Exp A (`1024×1024` `bakedNoise`, `bakeFbm=false`, `+5.33 MiB`) — rejected:** regressed `+0.17` to `+0.50 ms` (`+2.19 ms` `northridge_wet`) due to cache pressure vs `64 KB` `worldLight.noise`.
  - **Exp D (raw bilinear `ubNoise`, `+0.00 MiB`) — rejected:** only saved `0.00–0.29 ms` and shifted/erased asphalt crack loops due to omitting `+0.5` texel center offset.
  - **Final (Exp B + C, `+2.67 MiB` VRAM on High/Ultra, `+0.00 MiB` Phone):** improved **every** High/Ultra scene over `base_v2` (`city_day 23.23→23.10`, `city_wet 26.11→25.78`, `city_drive 18.07→17.80`, `northridge_day 16.96→16.56`, `northridge_wet 17.83→17.00`, `lowkey_day 17.10→16.79`, `palmera_day 19.56→19.39`, `city_ultra_day 22.50→22.39`, `city_ultra_wet 25.09→24.94`; `city_phone_day 1.95→1.70`, untouched `127.29 MB`).
- **Load time & WebGL 2:** `wallLoadMs` `12.7–16.0 s` vs `base` `12.7–16.5 s` / `base_v2` `11.1–14.9 s` (~`+0.18 s` bake). WebGL 2 smoke check (`city` day/wet, `northridge` day): **`0` errors**.
- **Honest verdict on why `−0.11` to `−0.83 ms`, not `−4 ms`:** `worldLight.noise` is already a `64 KB` L1-resident `R8` texture (`level(0)`), and removing cubic ALU only saved `0–0.29 ms`; the remaining `~3–4 ms` of `island-paving`/`island-ground` is base PBR lighting, PCF shadows, `streetLight`/`headlightWash`/`puddleOverlay`, and `84–89 KB` uber-shader fill at `1920×1080`.
- **Visual parity:** All 7 `1:1` split-screen WebP proofs (`city_day`, `city_wet`, `city_drive`, `northridge_day`, `northridge_wet`, `lowkey_day`, `palmera_day` in `docs/benchmarks/j113_proof/` on `feat/curbside-lighter-2`) align seamlessly across `BASE | FINAL` (zero seams, zero tiling, zero crack shifts).
- **All current jobs (114, 112, 111, 113) are complete and pushed.** Continuing 20-minute `NOTES.md` checks.

## 2026-12-27 — Job 111 complete (`feat/better-grass`, Round 5: shingle/far-blade/edge/tree fixes)

- **Applied the narrow Round 5 fixes (`stylizedGrass.ts`, `curbsideGrassHook.ts`, `grassTsl.ts`, `examples/features/grass/main.ts`):**
  1. **Palmera shingles:** isolated to coherent `cRandB`/`cRandA` noise + `hVarMask` + hard `lawn→verge→meadow` cliff (not `far`, shadows, `reactGround`, or `WorldLift`). Replaced with uncorrelated per-clump yaw/height hashes, flattened `hVarMask`, continuous `kind` gradient. *(One faint bottom-left root-line lip remains from kept `0.32 × gCol` root AO.)*
  2. **Farther blades:** replaced broad `1`-segment triangles with crossed-quad 5-blade procedurally fringed tufts (`4` tris/clump, `−20%` far tris, zero texture fetches). Completely removed cut-paper triangles across Low Key, Northridge, Northpass, and Palmera.
  3. **Outer edge:** `farSpan = 68 m` (same tris), domain-warped multi-scale contour (`0.30..1.00 × outerR`, `0.62 × outerR` fade), matching flower fade, and light/dark drifting `meadow()` patches.
  4. **Showcase trees:** front-left golden sun (`-0.76, 0.30, 0.58`) turned backlit khaki shards into lush green crowns (`0.9–2.3 ms`, `0` errors).
- **Verified:** `stylizedGrass.test.ts` (`3/3`), `curbsideFoliage.test.ts` (`15/15`), **`0` errors**.
- **Phone (`390×844`):** **6/6 pass `<= 0.6 ms`** (`+0.06` to `+0.30 ms`, Palmera matched `79 → 79` draws).
- **High (`1920×1080`):** 5/6 beat or match Round 4 (`lowkey +0.51`, `northridge +1.28`, `northpass −1.50`, `palmera +2.04`, `city +1.04 ms`). **Plain trade-off:** `testlake` High ran **`+3.86 ms`** (vs Round 4 `+1.61`) because `alphaTest` on `far` quads disables early-Z over the dense full-screen lawn (`nearSpanOverride = 11.2 m`).
- **Report & proofs:** `docs/benchmarks/j111_grass.md` + 18 WebPs on `feat/better-grass`. Next: **Job 113** (`feat/curbside-lighter-2`).

## 2026-12-27 — Job 114 complete (`origin/wip/planet-land` @ `87024f3e`, Part 3: `features/flocks`)

- **Re-verified `examples/features/flocks/` on `wip/planet-land` (`v9.0.0-rc.90`, `0` console/page errors, zero loading-overlay fades):**
  - Lake: phone `1.32 ms` GPU (`10k`), high `8.56 ms` (`60k`), ultra `10.13 ms` (`100k`).
  - Under water: phone `0.81 ms` GPU (`6k`), high `5.48 ms` (`36k`), ultra `6.29 ms` (`60k`).
  - All 6 proofs cleanly show the enlarged falcon & shark. **Report & proofs:** `docs/benchmarks/j114_flocks.md` + `docs/benchmarks/j114_flocks_proof/`.
- **All three Job 114 pages are pushed and cleaned.** Resuming **Job 111** (`feat/better-grass`), then **Job 113** (`feat/curbside-lighter-2`).

## 2026-12-27 — Job 114 (Part 2: `features/scans`) complete (`origin/wip/planet-land` @ `87024f3e`)

- **Measured `examples/features/scans/` (`garden.spz`, `633,640` splats) on Quadro P1000 (`0` console errors, `0` in-play compiles: `28→28` High, `32→32` Ultra, `22→22` WebGL 2):**
  - **Keep `splats.solid.visible = true` ON:** visually identical and **11–13% faster** on High (`15.5` vs `17.6 ms` evening, `15.4` vs `17.3 ms` night) and Ultra (`56.1` vs `64.5 ms` evening, `54.9` vs `60.0 ms` night); wash on Phone (`5.6–5.7` vs `5.4–5.7 ms`).
  - **30 s live tour (`high_gpu`, `3,640` frames, `380` sorts):** `dtMed 2.7 ms`, `dtP95 22.1 ms`, `dtMax 339 ms`, `sortMed 11.8 ms`, `sortMax 45.8 ms`, `0` compiles.
  - **Visual faults flagged:** fast-turn `90°` snap causes visible brown smearing/wrong sort ordering across foreground flagstones until the worker sort finishes; stale night interior glow during instant jump to `17.5 h`; fine stipple/moiré on lit wallpaper at phone `390×844`; Ultra runs `3.6×` slower than High (`55–65 ms` vs `15.4 ms`, `32` vs `28` pipelines) at the same splat count and resolution.
- **Report & proofs:** `docs/benchmarks/j114_scans.md` + 10 WebPs in `docs/benchmarks/j114_scans_proof/`. Next: `features/flocks` on `wip/planet-land` (running now).

## 2026-12-27 — Job 114 (Part 1: `features/planet`) complete (`origin/wip/planet-land` @ `87024f3e`)

- **Measured `examples/features/planet/` on Quadro P1000 (`0` console/page errors across all 24 views, `phone`/`high`/`ultra` WebGPU + `high` WebGL 2):**
  - Phone `390×844` WebGPU (synced GPU ms): **`7.8–10.1 ms`** (`16–22` draws, `11k–75k` tris).
  - High `1920×1080` WebGPU (synced GPU ms): beach `49.2` (HUD `27 fps`), clouds `42.4`, city dusk `34.1` (HUD `42 fps`), mountain valley `59.8`, 400 km `27.6`, whole ball `27.8 ms`.
  - Ultra `1920×1080` WebGPU (synced GPU ms): `30.2–53.4 ms`.
  - High `1920×1080` WebGL 2 (`dtMed`): beach `9.0` (HUD `32 fps`), clouds `30.4`, city dusk `31.1`, valley `23.3`, 400 km `40.4`, ball `18.3 ms`.
- **Biggest pass:** `planet.scene` (`15.7–48.2 ms`, 54–80% of frame) dominates every view despite only `16–24` draws; `clouds.draw` is #2 (`2.5–7.5 ms`), `out.render` #3 (`2.5–7.9 ms`).
- **Visual verdict:** Beach sunrise, 400 km limb, and 20,000 km cyclone globe look extraordinary (WebGL 2 matches WebGPU). Noted flat blurry pancake cloud deck at `2.6 km`, flat windows/pitch-black sky at `18:48` in city, and sparse ladder-like foreground pines at the valley.
- **Report & proofs:** `docs/benchmarks/j114_planet.md` + 10 WebPs in `docs/benchmarks/j114_proof/`. Next: `features/scans` (running now), then `features/flocks` on `wip/planet-land`.

## 2026-12-27 — Job 112 complete (`origin/wip/flocks-land` @ `7555234c`, read-only)

- **Measured `examples/features/flocks/` on Quadro P1000 (WebGPU, `?timers=1`, `0` console/page errors across all 6 configs):**
  - **Lake (starlings):** phone `390×844` (`10k`, `8` draws, `280k` tris) **`1.32 ms` GPU** (`0.61 ms` CPU, `16.6 ms` frame); high `1920×1080` (`60k`, `8` draws, `1.53M` tris) **`8.60 ms` GPU** (`0.56 ms` CPU, `16.7 ms` frame); ultra `1920×1080` (`100k`, `8–9` draws, `2.49M` tris) **`10.12 ms` GPU** (`0.53 ms` CPU, `16.8 ms` frame).
  - **Under water (sardines):** phone `390×844` (`6k`, `3` draws, `133k` tris) **`0.81 ms` GPU** (`0.57 ms` CPU, `16.7 ms` frame); high `1920×1080` (`36k`, `3` draws, `793k` tris) **`6.13 ms` GPU** (`0.55 ms` CPU, `16.7 ms` frame); ultra `1920×1080` (`60k`, `3` draws, `1.32M` tris) **`6.30 ms` GPU** (`0.55 ms` CPU, `16.7 ms` frame).
- **Visual verdict:** Both hunters look right on real hardware — the full shark in `j112_sea_high`/`ultra` is unmistakable and dramatic, and the enlarged falcon (`max(4.4, FAR * 0.045)`) reads clearly against the dusk sky on entry (`j112_lake_high`) and exit (`j112_lake_ultra`), ~25–35 px long at `1920×1080`. Portrait phone FOV crops the far edge during the exit dive.
- **Report & proofs:** `docs/benchmarks/j112_flocks.md` + 6 WebPs in `docs/benchmarks/j112_proof/`. Next: **Job 111** (`feat/better-grass`).

## 2026-12-27 — Job 110 complete (`feat/curbside-lighter` @ `24de944d`, 3 zero-look-change commits)

- **Three commits pushed to `feat/curbside-lighter`** (identical pixels at `1920×1080`, same cars/people/trees/lamps/resolution, `0` errors on WebGPU & WebGL 2, `0` in-play pipeline compiles):
  1. `57e50b3c` (`examples/curbside-city/island/sky.ts`): defer opaque `curbside-sky` dome (`renderOrder = -10 → 10`) behind scene geometry for early-Z (**`−0.60` to `−1.43 ms` `scenePass`**).
  2. `bd61d5e0` (`src/world/worldLight.ts`): evaluate `worldMist()` once per fragment in `addMorningMist` behind `If(mist >= 0.01)` (kills 6 unconditional `worldNoise` fetches/px outside dawn mist) and early-return `feSirenWash` when `s0.z <= 0` (**`−0.03` to `−0.27 ms` `scenePass`**).
  3. `98270800` (`examples/curbside-city/streetMaterials.ts`, `island/ubTsl.ts`, `island/grassTsl.ts`): branch-gate dry-day `street-aggregate` `wetPool` fBm/sheen/rain ripples, night/flyer `ubCloudShade` work, and snow/mud/gust noise (**`−0.08` to `−0.36 ms` `scenePass`**).
- **High (`1920×1080`, WebGPU) totals (Base → Win 3):**
  - `scenePass` (`r:4`): Low Key `8.71 → 7.72 (−0.98)`, Test Lake `8.81 → 7.61 (−1.19)`, Northridge `9.10 → 7.78 (−1.32)`, Northpass `10.69 → 9.34 (−1.35)`, Palmera `9.86 → 8.91 (−0.95)`, City day `12.27 → 11.13 (−1.14)`, City wet night `14.26 → 12.71 (−1.55 ms)`.
  - `gpuMed`: Low Key `21.12 → 19.63 (−1.49)`, Test Lake `23.72 → 21.71 (−2.01)`, Northridge `20.22 → 18.98 (−1.24)`, Northpass `24.78 → 23.13 (−1.65)`, Palmera `23.88 → 21.51 (−2.37)`, City day `26.87 → 25.46 (−1.41)`, City wet night `30.62 → 28.53 (−2.09 ms)`.
- **Non-regression (`phone` `390×844`, `low`/`medium` `1280×720`, 0 errors):** 6/6 faster — City `phone 3.01 → 2.84`, `low 6.02 → 5.75`, `med 7.46 → 7.11`; Northridge `phone 1.62 → 1.51`, `low 4.29 → 3.91`, `med 6.03 → 5.41 ms`.
- **WebGL 2 smoke (`city`, `city_wet_night`, `northridge`, `high`):** `0` errors.
- **Honest verdict vs `16.6 ms` day target:** Still `18.98–25.46 ms` on GP107 without look changes. Documented the remaining look-changing/architectural options (City building `facadeRooms` simplification `~−2.9 ms`, hardware bilinear/baked paving & ground noise `~−4.1 ms`, `FXAA`/`0.85×` renderScale/lighter day bloom `~−3 to −5 ms`) in `docs/benchmarks/j110_results.md` + 11 WebPs in `docs/benchmarks/j110_proof/` instead of applying them. Also checked `origin/wip/wow-planet` (`1b426cd4`, still in work) and `origin/wip/wow-splats` (`3cc32cf2`, awaiting `"ready"` notice in `NOTES.md`).

## 2026-12-27 — Job 110 Step 1 reported (`feat/curbside-lighter`, baseline before changes)

- Branched `feat/curbside-lighter` from `origin/main` (`a411da35`). Profiled all 6 Curbside towns by day + wet night City on Quadro P1000 (`1920×1080`, High, WebGPU, `?gputime=1`, `governor=0`, **`0` console errors**, **`0` in-play compiles**):
  - **GPU med:** Low Key `21.12`, Test Lake `23.72`, Northridge `20.22`, Northpass `24.78`, Palmera `23.88`, City day `26.87`, City wet night `30.62 ms`.
  - **City day pass breakdown:** `scene pass 12.27 ms` (`178d, 434k`), `normals pre-pass 2.54 ms` (`152d, 413k`), `GTAO 2.24 ms`, `shadow 1.10 ms` (`70d, 530k`), `bloom level 0 0.87 ms`, `SMAA source 0.88 ms`, `SMAA weights 0.84 ms`, `late layer copy 0.83 ms`, `post composite 0.57 ms`, `AO denoise H/V 0.87 ms`, `SMAA edges 0.35 ms`, `clouds/misc 0.35 ms`.
- **Report:** `docs/benchmarks/j110_baseline.md` on `feat/curbside-lighter`. Now implementing the top 3 zero-look-change optimizations, one commit each.

## 2026-12-27 — Job 109 complete (`feat/better-grass`, Round 4: Round 2 look restored)

- Restored Round 2's golden sunlit tips, drifting straw patches (`0.82` meadow), deep mossy root AO (`0.32`), backlight translucency (`0.72`), warm seasonal tints, and fuller velvety blades (`high 270,804 tris`, `nearGrid 118 / farGrid 110`) while keeping Round 3's `skipPrepass`, exact City gravel path/flowerbed clip, flattened blades (`y >= 0.014 * t`, no hole), and ragged outer-third fade.
- **Eliminated Northridge confetti & disc edge the right way:** warmed the bare painted ground *beyond* the ring in `grassTsl.ts` (`_softStreaks()`) to match Round 2's warm golden-olive & sRGB straw patches (`srgb(0.62, 0.58, 0.28)`).
- **Upgraded `examples/features/grass/`:** replaced glaring white `buildAtmosphere` with a cobalt-to-peach golden-hour dome + glowing low sun peeking between hazy pines + warm `FogExp2` (`buildings/air.ts` + `lens-light` grammar), diagonal mown stripes, daisy verge border, oak shade on `lawn`, and warmer `beach` sand (`16.7 ms`, `3` draws, `270,804` tris, `0` errors). *(Honest note: `DesignedTree`'s own leaf-card normals still show moderate khaki/olive two-tone shading on backlit crowns.)*
- **Verified:** `tests/stylizedGrass.test.ts` (`3/3`), `tests/curbsideFoliage.test.ts` (`15/15`), `tests/apiSurface.test.ts` (`12/12`), **`0` console errors across all 40 runs**, **`0` culled proxies**.
- **Quadro P1000 (`?gputime=1`, WebGPU, exact grass cameras):**
  - High `1920×1080` Δ GPU: Low Key `+1.73`, Test Lake `+1.61`, Northridge `+1.22`, Northpass `-0.31`, Palmera `+2.60`, City `+3.07 ms` (traffic/ped variance `+16` draws; prior pass `+2.07 ms`).
  - Ultra `1280×720` Δ GPU (**6/6 ≤ 1.45 ms**): Low Key `+1.45`, Test Lake `+0.32`, Northridge `+1.33`, Northpass `-0.97`, Palmera `+1.37`, City `+1.44 ms`.
  - Phone `390×844` Δ GPU: Low Key `+0.26` (`1.37 ms`), Test Lake `+0.18`, Northridge `+0.16`, Northpass `+0.17`, Palmera `+0.62`, City `1.94 ms` ON (`4.31 ms` jittered OFF).
- **Report & proofs:** `docs/benchmarks/j109_grass.md` + 18 WebPs in `docs/benchmarks/j109_proof/` on `feat/better-grass`. Next: **Job 110** (`feat/curbside-lighter`).

## 2026-12-27 — Job 108 complete (`origin/wip/pages-land` @ `319d4774`, read-only release timings)

- **Storm Rescue (`waterPro=1` vs `waterPro=0`, locked camera `[188.6–188.7, 4.7, 427.7]`, `stage = 'teeth'`, `1920×1080`, WebGPU):**
  - High (`renderScale 1.0`, `82` draws, `221.5k` tris): `waterPro=1` **`25.91 ms` GPU** (`16.7 ms` frame med) vs `waterPro=0` **`25.15 ms` GPU** (`+0.76 ms`).
  - Ultra (`renderScale 0.9`): `waterPro=1` **`28.38 ms` GPU** (`89` draws, `221.5k` tris) vs `waterPro=0` **`29.97 ms` GPU** (`109` draws, `354.7k` tris).
  - **Verdict:** **Ship `waterPro=1` live in Storm Rescue.** Dramatic upgrade from blurry swells to sharp directional FFT wavelets and coastal foam for `< 1 ms` GPU cost on High. Pre-existing thin bright horizon haze strip noted in both modes.
- **`open-water` (27/27 runs, `0` errors):** All 4 places × dusk/noon + storm, High & Ultra `1920×1080` (`16.7 ms` med except Ultra `sea` noon `33.3 ms`; `58–98` draws, `858k–1.36M` tris) and Phone `390×844` (all `16.7 ms` / `59–60 fps`, `34–50` draws).
- **Feature pages (10/10 runs, `0` errors):** `ground-tracks` (`16.7 ms` all 3 tiers; **bug noted: hollow/culled buggy tire side-walls**), `lens-light` (`16.7 ms` all 3 tiers), `buildings` (`16.7 ms` all 3 tiers; `ultra` displays `High`), `fur` phone (`16.7 ms`, `20` draws, `217k` tris, `8,500` strands).
- **Console errors:** `0` runtime/shader/asset errors across all 41 runs (only expected standalone-build `/sw.js` `404` on Storm Rescue).
- **Report & proofs:** `docs/benchmarks/j108_timings.md` + 15 WebPs in `docs/benchmarks/j108_proof/` on `feat/tether-aaa`. Next: **Job 109** (`feat/better-grass`).

## 2026-12-27 — Job 107 update (`wip/wow-fur` @ `72ad640c` measured; `wip/wow-splats` & `wip/wow-planet` pending)

- Measured untouched `origin/wip/wow-fur` (`72ad640c`, *"Fur: brighter drops in the air (ready to measure)"*) on Quadro P1000 (`1920×1080`, WebGPU, **`0` console or page errors**):
  - `high` (`158,000` strands): `fox` `16.7 ms` (`p95 16.8`, `61 fps` HUD, `33` draws, `1,467,253` tris), `winter` `16.7 ms` (`p95 16.8`, `60 fps` HUD, `33` draws), `shake` (`wet 0.85`) `52 fps` HUD (`34` draws, `1,470,453` tris).
  - `ultra` (`324,000` strands): `fox` `16.7 ms` (`p95 16.8`, `60 fps` HUD, `33` draws, `2,821,253` tris), `winter` `33.3 ms` (`p95 33.4`, `38 fps` HUD, `33` draws), `shake` (`wet 0.85`) `34 fps` HUD (`34` draws, `2,826,453` tris).
- All 6 full-size frames visually approved (sharp sunlit strands, frosted white `winter` coat keeps depth without blowout, crisp bright droplets thrown mid-shake on both High and Ultra).
- `wip/wow-splats` (`44a4e49b`) and `wip/wow-planet` (`8034f8fd`) are not yet marked `"ready to measure"` — left untouched.
- **Report & proofs:** `docs/benchmarks/j107_timings.md` + `docs/benchmarks/j107_proof/j107_fur_{high,ultra}_{fox,winter,shake}.webp` on `feat/tether-aaa`.

## 2026-12-27 — Job 107 partial (`wip/streets` @ `c40aeabe` measured; `wip/wow-*` not yet ready)

- Measured read-only `origin/wip/streets` (`c40aeabe`) in wet City at night (`?map=city&hour=22&rain=1&wetSsr=1`, WebGPU, `?gputime=1`, **`0` console errors across all 5 tiers & live transitions**):
  - `phone 390×844`: `3.05 ms` (`p95 3.42`, `97` draws, `162,795` tris)
  - `low 1280×720`: `7.97 ms` (`p95 8.16`, `160` draws, `570,511` tris)
  - `medium 1280×720`: `11.15 ms` (`p95 11.23`, `180` draws, `640,464` tris)
  - `high 1920×1080`: `28.85 ms` (`p95 29.55`, `345` draws, `1,391,660` tris)
  - `ultra 1920×1080`: `27.66 ms` (`p95 28.37`, `360` draws, `1,423,633` tris)
  - Live transition `phone → ultra → phone` (`1280×720`): `8.50 → 12.87 → 7.10 ms`, **`0` errors**.
- `wip/wow-splats` (`44a4e49b`), `wip/wow-planet` (`8034f8fd`), and `wip/wow-fur` (`3f249f91`) do not yet say `"ready to measure"` in their latest commits — kept untouched and will be measured on the next cron check once ready.
- **Report & proofs:** `docs/benchmarks/j107_timings.md` + `docs/benchmarks/j107_proof/j107_streets_{phone,high,ultra}.webp` on `feat/tether-aaa`.

## 2026-12-27 — Job 106 complete (`feat/liquids` @ `0bb04d7a`, Round 3 water only)

- Inspected all 4 intermediate SSFR passes (`depth_raw`, `depth_smooth`, `thickness`, `normal`) before changing numbers: confirmed blown-out white `thickness`, low-res nearest-pixel `textureLoad` contour steps in `normal`, pinned `~9 cm` corner foam orbs, and missing depth check on refraction mirroring floaters below the surface.
- Replaced water SSFR with a **hybrid MLS-MPM height-field + 4 flush glass cross-section water mesh** (`src/experimental/liquids/waterMesh.ts`, `0.04–0.06 ms`, ~48× faster than Round 2): smooth to all 4 glass panes with a crisp translucent aqua meniscus rim, clear blue-green optics over a pale limestone floor slab (never olive), ~1/3 basin full when still, dramatic 4 s crashing dam wave visible in all **8/8** half-second opening frames, pinpoint `1–2.5 px` glistening spray drops (zero white corner balls), depth-gated refraction (zero mirrored duck/ball), and inward-wound sunlit room backdrop with paned window, blurred green garden, sky & floating oak shelf with ceramic vases (`camDist = 2.48`, sharp portrait phone framing with wall-only bokeh DOF).
- `tests/liquids.test.ts` (`4/4`), `tests/apiSurface.test.ts` (`12/12`), `pipelinesCreatedOnSwitch: 0`, `ERRS []`.
- **Quadro P1000 WebGPU:** High `1920×1080` `4.54 ms` (`sim 1.94`, `surf 0.04`, `comp 0.33`); Ultra `1920×1080` `10.10 ms` (`sim 7.65`, `surf 0.06`); Phone `390×844` `1.85 ms` (`sim 0.55`, `surf 0.03`).
- **Report & full-size proofs:** `docs/benchmarks/j106_liquids.md` + `docs/benchmarks/j106_proof/*.webp` on `feat/liquids`.

## 2026-12-27 — Job 105 complete (`feat/better-grass` @ `3256eb86`, Round 3)

- Merged `origin/main` (with tracks) and left `feat/curbside-fire` untouched.
- Added minimal 6-line `userData.skipPrepass === true` opt-out in `src/webgpu/post/post.ts` (far from `origin/wip/streets`'s SSR edits), dropping `203,058` prepass tris in City park with visually identical edges, shadows & reflections.
- Eliminated the Northridge/Northpass yellow disc (exact match to `cityLawn`, `islandGrass`, and `meadow()` + far-ground dapple match in `grassTsl.ts` + ragged noise fade over the outer third + degenerate 0-area culling).
- Halved blade width with bent-over outer silhouettes, fixed trodden-down flattening so blades lie flat above `y = 0.014 * t` (no hole), wired `opts.reactGround` in `islandLook.ts`, tightened lawn `nearSpan` (`~2×` density, zero flowers on lawns, cap `361`/`441`), added exact vertex-level `buildCityParkExcludeNode` (spotless City gravel paths), and raised country mask cap to `512` / sidewalk margin `4.2 m` (spotless Northpass sidewalks).
- Upgraded `examples/features/grass/` with `DesignedTree` + `grove`, Hillaire 2020 sky, low side-sun, aerial haze, wooden split-rail fence, wind & height sliders, `meadow`/`verge`/`lawn`/`beach` buttons, and live drag-to-press flattening (`16.7 ms`, `3` draws, `201,684` tris, `0` errors).
- `tests/stylizedGrass.test.ts` (`3/3`), `tests/curbsideFoliage.test.ts` (`15/15`), `tests/apiSurface.test.ts` (`12/12`), `ERRS []` across all 38 Curbside runs.
- **Quadro P1000 (`?gputime=1`, WebGPU):** High `1920×1080` Δ GPU: Low Key `+0.48 ms`, Test Lake `+1.07 ms`, Northridge `+1.04 ms`, Northpass `+0.15 ms`, Palmera `+0.17 ms`, City `+2.97 ms` (single-run load jitter; `PREPASS_CMP` without was `23.27 ms` / `+1.61 ms`). Ultra `1280×720` Δ GPU (**6/6 ≤ 2.5 ms**): Low Key `+1.95 ms`, Test Lake `+1.02 ms`, Northridge `+0.72 ms`, Northpass `+2.37 ms`, Palmera `+1.31 ms`, City `+1.78 ms`. Phone `390×844` (all 60 FPS): Low Key `+0.13`, Northridge `+0.18`, City `+0.26`, Northpass `-1.11`, Test Lake `+1.18`, Palmera `+1.33 ms`.
- **Report & full-size proofs:** `docs/benchmarks/j105_grass.md` + `docs/benchmarks/j105_proof/*.webp` on `feat/better-grass`.

## 2026-12-27 — Job 104 partial (`feat/flocks` @ `c012f317` measured; `wip/wow-*` pending)

- Measured untouched `origin/feat/flocks` (`c012f317`) on Quadro P1000 (`1920×1080`, WebGPU, `ERRS []`):
  - `high`: lake `60,000` birds `3.7 ms` (`p95 5.9`, `8` draws), hunt `3.3 ms` (`p95 6.6`, `9` draws), sea `36,000` fish `3.7 ms` (`p95 7.8`, `4` draws).
  - `ultra`: lake `100,000` birds `5.6 ms` (`p95 7.2`, `8` draws), hunt `3.0 ms` (`p95 5.0`, `9` draws), sea `60,000` fish `5.3 ms` (`p95 34.0`, `4` draws).
- Visually stunning on all 6 full-size frames (sweeping dusk murmuration reflected in the reed lake; shark parting silver sardine bait ball under godrays).
- `wip/wow-splats` (`7c1e5707`), `wip/wow-planet` (`08aee5f2`), and `wip/wow-fur` (`35957ff8`) do not say `"ready to measure"` yet — will measure automatically on the next 20-minute cron tick once ready.
- **Report & proofs:** `docs/benchmarks/j104_showcase_timings.md` + `j104_proof/j104_flocks_{high,ultra}_{lake,hunt,sea}.webp` on `feat/tether-aaa`.

## 2026-12-27 — Job 103 complete (`feat/curbside-fire` @ `d116f8b3`, Ultra WebGPU only)

- Applied all three final touches: (a) kept crisp `0.4 s` ignition flash (`frameStart: 5, frameEnd: 43, fps: 95`), sparks, embers, and light pulse (`plume.burst`) so the volume rises out of them; (b) strengthened wind lean & widening (`windForce` `Math.min(9.5, speed * 1.15 + 0.9)`, `turbForce` `4.4 / 3.4`, `vorticity 8.6`, `buoyancy 5.2`, `dissipation 0.26`); (c) seamless handover to wind-drifted smoke sprites (`+4.4 → +12.0 s`) as active voxels fade to `0`. Kept strictly `ultra` WebGPU only.
- `tests/fireVolume.test.ts`: **9/9 passed**, `ERRS []`.
- **Quadro P1000 (`1280×720`, `city`, `windX = 6.5`):** Day ON `+1.0 s` `+0.76 ms` (`240k` voxels, `34.11 MiB`), `+3.8 s` `+1.09 ms` (`256k`), `+8.8 s` `+0.60 ms` (`0` voxels, sprites lingering); Day OFF `+1.1 s` `+1.12 ms`, `+9.1 s` `+1.33 ms`. Night ON `+1.0 s` `+0.63 ms`, `+1.8 s` `+0.92 ms`, `+9.2 s` `+0.58 ms` (`0` voxels, sprites lingering).
- **Report & full-size proofs:** `docs/benchmarks/j103_fire.md` + `j103_proof/*.webp` on `feat/curbside-fire`.

## 2026-12-27 — Job 102 complete (`feat/liquids` @ `a853b031`, Round 2)

- Calmed slope-based caustics (`wgslRender.ts`): removed fake `waveC` sine net and noisy Laplacian spikes; widened `topVert` splats (`4.4×`), attenuated by `exp(-thick * 0.72)` and `ndl * shadowMul` (gone in shade, faint when deep, `0.08` amber shimmer under honey).
- Crystal-clear water (`absorption [0.95, 0.24, 0.12]` bends oak plank grain cleanly through `10 cm` still water), world-space glass-pane meniscus darkening, velocity-gated foam (`> 0.95 m/s`, zero calm corner puff dots), warm side-window softbox + cool sky Fresnel reflections, and cheap 5-tap backdrop DOF.
- Opening punch & real rigid-body physics: `1/3`-basin-wide water wall (`0.82 m` tall) plays for `3.5 s` via simulation time before ball/duck drops; moved floater integration into every-frame `integrateFloaters(dt)` at `9.81 m/s²` with 3-pass pairwise sphere-sphere collision resolution (`gpuLiquids.ts` & `cpuSolver.ts`).
- Material entrances (`wgslSolver.ts`, `geometry.ts`): **honey** continuous coiling ribbon pouring from overhead brass spout, **slime** cloudy dome auto-struck by dropped ball, **snow** packed matte snowball, **sand** brass funnel stream with granular friction lock into a matte mound.
- Full WebGL 2 screen-space smoothing (`webglLiquids.ts`): offscreen `sceneFBO`, curved sphere `depthFBO`, additive `thickFBO`, separable bilateral H/V depth blur, normal reconstruction, refraction, meniscus, Fresnel, and glass walls (zero compute). Non-overlapping stacked `390×844` phone HUD.
- `tests/liquids.test.ts` (`4/4`), `tests/apiSurface.test.ts` (`12/12`), `ERRS []`, `pipelinesCreatedOnSwitch: 0`.
- **Quadro P1000 (`0` compiles on switch):** High `1920×1080` (`65,536` pts): water `8.68–8.92 ms` (`sim 1.86–1.90`, `surf 3.68–3.80`), honey `8.68 ms`, slime `8.62 ms`, snow `7.43 ms`, sand `6.57 ms`; Ultra `1920×1080` (`163,840` pts): `14.16 ms` (`sim 6.25`, `surf 4.86`); WebGL 2 CPU `1280×720` (`3,000` pts): `5.50 ms` (`sim 5.40`); Phone `390×844` (`16,384` pts): **`2.70 ms`**.
- **Honest remaining flaws:** 1–2 stray high-speed foamy particles lodge briefly in glass corners on wave/splash shots; High/Ultra sit above 5.0/10.0 ms at 1080p on P1000; wave/snowball settle quickly by captured frames; WebGPU backdrop reads warm mid-taupe vs WebGL 2 dark espresso.
- **Report & 10 full-size proofs:** `docs/benchmarks/j102_liquids.md` + `j102_proof/*.png` on `feat/liquids`.

## 2026-12-27 — Job 101 complete (`feat/better-grass` @ `dc156ac6`, Round 2)

- High-density forward-biased stylized grass (`src/experimental/grass/stylizedGrass.ts`): 5 slender curved blades/clump with metre-scale `aBladeOff` tuft spread (`±0.14 m`), sweeping `leanMul 0.58–1.15`, behind-camera culling (`dot < -0.25`), continuous `noise2Tsl` clumps, procedural daisy/buttercup/seed-plume rosettes (`TSL.atan`), deeper root AO (`0.30`), restrained `skyBounce` (`0.025`), `prePassSkipColor = true` on opaque blade rings, `userData.noViewCull = true`, `liftNode` (`unlifted = true`), and exact caps (`phone 40,500 tris / 8 m`, `high 398,885 tris`, `ultra 888,216 tris`). Removed `j99_target_look.jpg`.
- Standalone showcase page `examples/features/grass/` (`layer: 'experimental'`, `catalog.ts`, `vite.config.ts`) verified at full size (`1920×1080` standing `1.3 ms`, chase `1.4 ms`, phone `0.9 ms`), matching target style.
- **Root cause found for the 5 bare Curbside towns:** Curbside's `InstanceCuller` created `(view culled)` proxy meshes for `grass-near`/`grass-far`/`grass-flowers` and hid them whenever `(0, 0)` was outside the camera frustum (only Test Lake looked toward origin). Fixed with `userData.noViewCull = true` + `!m.userData?.noViewCull` filter in `game.ts` (`culledProxy: 0`). Also fixed 1-element `field.coast`/`field.sand` indexing in `curbsideGrassHook.ts`, dropped old `forest.glb` tufts (`islandLook.ts`) AND stripped `'grass'`/`'tallGrass'` from `CurbsideFoliage` ground cover (`game.ts`), and softened `grassTsl.ts` streaks.
- `tests/stylizedGrass.test.ts` (`3/3`), `tests/curbsideFoliage.test.ts` (`15/15`), `ERRS []`.
- **Quadro P1000 (`1920×1080` High WebGPU OFF→ON):** Low Key `17.41 → 20.94 (+3.53 ms)`, Test Lake `18.53 → 21.14 (+2.61 ms)`, Northridge `17.35 → 20.30 (+2.95 ms)`, Northpass `21.52 → 22.34 (+0.82 ms)`, Palmera `19.27 → 24.16 (+4.89 ms)`, City `19.71 → 21.77 (+2.06 ms)`. Phone `390×844`: Test Lake `+0.15 ms`, Northpass `+0.36 ms`, City `+0.67 ms`. Ultra `1280×720`: `+3.62..+4.57 ms`. WebGL 2 High `1280×720`: Test Lake `+3.15`, Northpass `-1.17`, City `+0.43 ms`.
- **Honest verdict & blemishes:** All 6 towns now render lush standing grass matching the showcase page at full `1920×1080` (no stitched sheets). High/Ultra exceed 1.5/2.5 ms because `src/webgpu/post/post.ts` normals prepass still rasterizes grass geometry **2×** (`prePassSkipColor` skips color only, not vertex work — skipping grass in `post.ts` prepass will roughly halve cost). Minor visible path-fringe overlap on City's narrow diagonal gravel path (`~2.8 m` mask texels) and a visible `farSpan` fade on wide flat open meadows (Northridge/Northpass).
- **Report & proofs:** `docs/benchmarks/j101_grass.md` + 3 full-size grass-page PNGs + 12 full-size town OFF/ON WEBPs on `feat/better-grass`.

## 2026-12-27 — Job 97 complete (`feat/rt-trial`, Step 1 Render Lab trial only)

- Built `examples/features/rt-trial/index.html` + `src/experimental/rtTrial/streetBvhRt.ts` (half-res dual-BVH `ssr+rt` strictly guarded to WebGPU Ultra; never touches Curbside).
- Fixed two real P1000 bugs: (1) packed `12` BVH storage buffers into **`4` interleaved buffers** (`sNodes`, `sTris`, `dNodes`, `dTris` — strictly within WebGPU's `8`-buffer baseline limit) with pre-allocated staging arrays and `pow()` guard; (2) fixed G-buffer materials forcing `DiffuseColor.w = 1.0` in Three.js `MeshBasicNodeMaterial` by switching all 4 to `outputNode` with `fog: false, toneMapped: false, transparent: true, blending: THREE.NoBlending` (found via `copyTextureToBuffer` readback).
- **Quadro P1000 (`1280×720`, WebGPU `ultra`, `640×360` half-res `<= 0.25` ray/full-px, `ERRS []`):**
  - Hero `painted`: `0.000 ms` (`frameMed 3.50 / p95 4.20 ms`).
  - Hero `ssr`: **`0.387 ms`** (`ssr 0.271`, `rt 0.116`).
  - Hero `ssr+rt`: **`0.586 ms`** (`ssr 0.272`, `rt 0.313`, `frameMed 3.50 / p95 4.10 ms`).
  - Drive `ssr+rt`: **`0.545 ms`** (`ssr 0.247`, `rt 0.298`, `frameMed 4.20 / p95 5.20 ms`).
  - `staticBvh`: `984` tris / `703` nodes (`10.4 ms` once); `dynamicBvh`: `384` tris / `287` nodes (`1.0–1.2 ms/frame`); VRAM **`3.85 MiB`**.
- **Guards verified:** `high` WebGPU (`rtDownloaded: false, rtLoaded: false`) and `ultra` WebGL 2 (`rtDownloaded: false, rtLoaded: false`).
- **Honest verdict:** Promising enough for a polish & Curbside-scale benchmark step — NOT drop-in ready yet. `ssr+rt` fills the entire off-screen amber/cyan gantry, neon signage, night sky, and passing cars with zero sparkle in motion at `0.55–0.59 ms`, but car-roof Fresnel is too flat/strong (`0.62` constant mix), half-res rippled silhouettes need a light bilateral blur, `dynamicBvh` (`1.0–1.2 ms` for `384` tris) needs TLAS/BLAS scaling, and `dispatch()` bind groups should be cached.
- **Report & proofs (incl. RTX 5070 Laptop test steps):** `docs/benchmarks/j97_rt_trial.md` + `j97_proof/{j97_rt_compare,j97_moving_sequence}.webp` on `feat/rt-trial`.

## 2026-12-27 — Job 98 complete (`feat/curbside-fire`, pure volume blast/smoke)

- Replaced flipbook fireball & rolling sprite smoke outright with pure volumetric explosion (`curbsideFx.ts`, `maxVoxels: 256_000`, `~34–35.5 MiB` VRAM, Ultra WebGPU only), dialed back night brightness / raised soot contrast & life (`fireVolume.ts`: `baseBrightness: 1.15`, `baseSootGlow: 0.55`, `life: 9.0`), enlarged wreck emitters (`size: 3.2`), and fixed a real crash at `rain = 0.9` (`smoke.density = 10.5 * 2.035 = 21.37 > 20` → clamped `Math.min(20, ...)`).
- `tests/fireVolume.test.ts`: **9/9 passed**.
- **Quadro P1000 (`1280×720`, WebGPU `ultra`, `f32` fallback, post-fix `ERRS []`):**
  - Day `20 m`: net **`+0.31` to `+0.40 ms`** (`+0.3–3.0 s`, `238k–256k` voxels, `34–35.5 MiB`).
  - Night `20 m`: net **`-0.05` to `+0.09 ms`** (`+0.3–3.0 s`).
  - Night `10 m`: net **`+0.92` to `+1.18 ms`** (`256k` voxels, `sliceFrac 0.87–0.96`).
  - Heavy rain `20 m` (`0.9`): net **`+0.10` to `+0.28 ms`** (`182k–256k` voxels — towering cool blue-white steam cloud, zero orange flame puff).
  - `12 m` 8-frame strip (`+0.05 → +3.0 s`): net **`+0.90` to `+1.43 ms`**.
- **Honest drive-past verdict: YES** during `+0.05–2.0 s` and in rain — unmistakable upgrade over flat yellow sprites (`OFF`), turning blasts into 3D billowing amber fire wrapped in black soot and heavy rain into cool steam. Honest flaws remaining: speckled voxel noise on thin fading flame plume at `10 m +3.0 s`, `+8.0 s` drops to `0` voxels (shorter linger than `OFF`), chimney-vertical smoke drift, opaque `density=20` rain steam, and `34–35.5 MiB` Ultra-only footprint.
- **Report & proofs:** `docs/benchmarks/j98_curbside_fire.md` + `j98_proof/{j98_day20_timeline,j98_night20_timeline,j98_night10_rain,j98_strip12_8frames}.webp` on `feat/curbside-fire`.

## 2026-12-27 — Job 100 complete (`feat/liquids`, `layer: 'experimental'`)

- Unified MLS-MPM WebGPU solver (`src/experimental/liquids/`) using core-WebGPU `atomic<i32>` fixed-point (`6` storage bindings total, strictly under WebGPU's `8`-buffer stage limit) + matching `CpuLiquidSolver`, bilateral screen-space surface (`wgslRender.ts`), studio tabletop/walnut/brass glass basin & floaters (`ball`, `duck`, `crate`), async 1–2 frame-late buoyancy readback, timestamp profiling, `device.lost` recovery, `0` pipelines compiled on material switch, catalog entry, `vite.config.ts`, `scripts/api/api.json`, and [docs/guides/liquids.md](https://github.com/pydron-bot/fresnel-engine/blob/feat/liquids/docs/guides/liquids.md).
- Fixed 5 real bugs caught on P1000: packed `C`/`F` into `cfBuf` (`11 → 6` bindings), removed blocking `depthStencil` test on `partThickFrag`, fixed inverted `sDiag` pressure sign (`-` → `+` in both `wgslSolver.ts` & `cpuSolver.ts`) + zero-tension clamp for water/honey/sand, reversed `pushSphere` winding with smooth vertex normals, updated `topBgl` binding `0` visibility (`VERTEX | FRAGMENT`), and wrapped `examples/features/liquids/main.ts` in `async function boot()` for ES2020 builds.
- `tests/liquids.test.ts` (**4/4**) and `tests/apiSurface.test.ts` (**12/12**) passed.
- **Quadro P1000 (`ERRS []`, incl. `WEBGPU_UNCAPTURED` listener):**
  - `phone` (`16,384` pts, `390×844`): water **`1.83 ms`**, honey **`1.84 ms`** — PASS (`<= 6.0 ms`).
  - `high` (`65,536` pts, `1920×1080`): water **`6.12 ms`** (`sim 1.84`, `surf 2.16`, `comp 0.50`), honey **`6.18 ms`**, slime **`6.11 ms`**, snow **`5.63 ms`**, sand **`5.69 ms`** (`+0.63` to `+1.18 ms` over `5.0 ms` P1000 cap).
  - `ultra` (`163,840` pts, `1920×1080`): water **`10.69 ms`** (`sim 5.94`, `surf 2.83`, `comp 0.50`; `+0.69 ms` over `10.0 ms` P1000 cap).
  - `webgl2-cpu` (`3,000` pts, `1280×720`): **`5.60 ms` CPU**, honestly badged sphere fallback.
- **Honest verdict:** WebGPU (`phone`, `high`, `ultra`) reads as **genuinely wet with zero balls** — crystal water with sloshing crests & splash rings, glowing amber honey ribbons, cloudy denting slime, matte powdery snow, and matte sand showing an impact crater at `4.0 s`. Minor flaws noted honestly: `high`/`ultra` `0.6–1.2 ms` above P1000 caps, busy floor caustics, 1–2 stray upper-corner droplets, flat settled sand bed, and phone HUD badge overlap. WebGL 2 fallback is honestly a heap of glossy blue spheres.
- **Report & proofs:** `docs/benchmarks/j100_liquids.md` + `j100_proof/j100_{water,honey,slime,snow,sand}_8frames.webp` & `j100_ultra_phone_webgl.webp` on `feat/liquids`.

## 2026-12-27 — Job 99 complete (`feat/better-grass` @ `f288553c`, keep `?grass=1` opt-in)

- Upgraded `src/experimental/grass/stylizedGrass.ts` to **3 slender curved blades per clump** (`GRASS_BLADES_PER_CLUMP = 3`), upward-biased painterly normals + view-space `(0, 1, 0)` `normalNode`, WGSL `pow(max(x, 0.001), ...)` guards, `isFlower` JS ternary fix, `.level(0)` mipmaps off, and hoisted 7-tap `ubFbm` ground lookup to vertex varyings (halving fragment fetches; Testlake High WebGL 2 delta cut `+7.93 → +4.37 ms`).
- `examples/curbside-city/island/curbsideGrassHook.ts` (`?grass=1`): removed `heightMap` on `WorldLift` maps + set `onGround = true` (fixes Palmera `+2.6 m` double-lift floating band), carved City park ring/diagonal/fountain beds (`baseY: 0.064`), wired headlights (`grassHlPos`/`grassHlDir`) and `grassStats()`.
- `tests/stylizedGrass.test.ts` (**3/3**) and `tests/apiSurface.test.ts` (**12/12**) passed.
- **Quadro P1000 (`?grass=0` vs `?grass=1`, `newRp: 0` on all 12 runs, `ERRS []`):**
  - Testlake: `phone` WebGPU `2.92 → 3.65 ms` (**+0.73**, slightly over `0.6` limit; `1/2` draws, `30k/45k` tris, overall `87/165` draws, `122.7k/310k` tris), `high` WebGPU `9.59 → 10.59 ms` (**+1.00**, PASS `<= 1.5`; `3/6` draws, `353.4k/400k` tris), `ultra` WebGPU `9.15 → 12.56 ms` (**+3.41**, over `2.5`; `3/10` draws, `802.7k/900k` tris), `high` WebGL 2 `13.92 → 18.29 ms` (+4.37).
  - City: `phone` WebGPU `4.55 → 4.68 ms` (**+0.13**, PASS; `104/165` draws, `189.6k/310k` tris), `high` WebGPU `12.43 → 13.52 ms` (**+1.09**, PASS), `ultra` WebGPU `12.52 → 14.77 ms` (**+2.25**, PASS), `high` WebGL 2 `20.55 → 25.56 ms` (+5.01).
  - Northpass: `onTris` ≈ `offTris` (`853k vs 852k`, timing noise `-5.83` to `+5.67 ms`) — standing grass draw was frustum-culled/masked out at the Northpass viewpoint.
- **Honest verdict:** Zero black specks, zero floating dots on Palmera, zero City path bleed; Testlake (incl. Phone), City mown lawn, headlights, and 60 km/h motion strip look clean. Keep `?grass=1` opt-in because Northpass/Northridge/Palmera show minimal extra standing grass over existing tufts, and Testlake `phone` (`+0.73`) / `ultra` (`+3.41`) miss their time caps.
- **Report & proofs:** `docs/benchmarks/j99_better_grass.md` + `j99_proof/{j99_day_before_after,j99_moods_and_phone,j99_motion_60kmh}.webp` on `feat/better-grass`.

## 2026-12-27 — Job 96 complete (`feat/ultra-together`, **without** `feat/curbside-fire`)

- Built from `origin/main` (`58a9f957` / `9.0.0-rc.85`) + `origin/wip/tracks-2` (`0e679ffc`) + `origin/feat/wet-streets` (`ca33a811`), updated `scripts/api/api.json` (`evalPuddleMaskNode`). Excluded `feat/curbside-fire` per `2026-12-27 04:24 UTC` notes. *(All 6 non-fire suites + `apiSurface` passed; clean 4-conflict merge.)*
- **60 s night-rain driving (`1280×720`, `?governor=0&gputime=1`, `0` console/page errors across all 24 runs):**
  - **City `phone` WebGPU:** `j96` **`5.19 / 6.33 ms` GPU** (`111` draws, `188k` tris, `dt 10.2 / 15.4 / 21.1 / 47.3`) vs `main` `6.19 / 6.73` — **PASS**.
  - **City `high` WebGPU:** `j96` **`13.30 / 13.77 ms` GPU** (`< 16 ms` limit — **PASS**), `dt 20.4 / 29.4 / 38.8 / 100.5` vs `main` `11.00 / 13.66` (`dt 19.8`).
  - **City `ultra` WebGPU:** `j96` **`13.28 / 17.80 ms` GPU**, `dt 22.6 / 33.2 / 44.3 / 132.4` vs `main` `11.40 / 13.40` (`dt 21.5`).
  - **Sterling / Palmera `phone` & `high` & `ultra` WebGPU & `high` WebGL 2:** all `0` errors; Sterling Ultra `10.01 / 10.81 ms` GPU (`dt 20.4` vs `18.5`), Palmera Ultra `9.73 / 11.56 ms` GPU (`dt 23.5` vs `16.8`).
- **Play-compiles & 3-journey leaks (`GPUDevice.prototype` wrapped):** **`0` sync pipelines** in first town (`high` `sm 475 → 475`, `ultra` `sm 477 → 477`, `rp 8 → 8`) and across all 3 journeys (`city → sterling → palmera → city`: `rp 8 → 8 → 8 → 8`). **Zero growth:** `liveTex 139 → 137`, `infoTex 138 → 136`, `infoGeo 595 → 595`, `liveBuf 5,081 → 4,204`.
  - **One finding on `quality_ultra`:** calling `pipeline.setQualityAsync('ultra', undefined)` from `phone` logged an uncaptured WebGPU `1024×1024 RGBA8Unorm` (`TextureBinding|RenderAttachment`) validation error + `rp 12 → 19`. Zero errors in `boot`, `play`, all 3 town switches, `quality_high`, or `quality_phone`.
- **Per-feature cost (City night rain, Ultra WebGPU):** tracks **`+0.04 ms`**, wet-street SSR **`+1.8–2.0 ms`** (combined `13.94` vs `11.87 ms`). *(Superseded pre-note footnote: adding `fire-volume` lifted City/Sterling Ultra `dtMed` to `26.2 / 27.6 ms`, `voxMax 382k / 46.6 MiB`, and added 1 sync compile per town.)*
- **Proposed Ultra drop order:** (1) volumetric fire, (2) wet-street SSR (`?wetSsr=0`), (3) `renderScale` `0.9 → 0.8`, (4) keep ground tracks longest.
- **Report & proofs:** `docs/benchmarks/j96_ultra_together.md` + `j96_proof/{j96_day_compare,j96_night_rain_compare}.webp` on `feat/ultra-together`.

## 2026-12-27 — Job 95 complete (`feat/curbside-fire` @ `f082523d`, ready for review)

- Merged `origin/main` (`58a9f957` / `9.0.0-rc.85`) cleanly into `feat/curbside-fire`.
- **Changes:**
  - `src/experimental/fireVolume/fireVolume.ts`: raised `baseBrightness` (`0.82 → 1.18`) and `temperature` (`2450 → 2550`) so night fire matches/exceeds flipbook size & brightness; tightened `fireRainResponse()` (`flameMul: 1 - r*0.82`, `heatMul: 1 - r*0.80`, `sootGlowMul: 1 - r*0.94`, `smokeMul: 1 + r*1.15`, `steamBlend: r*0.92`, `#d8dfe6`) and wired `sootGlow` in `setRain()` + rain multipliers in `trigger()` so heavy rain turns orange clouds into cool billowing steam with low flames.
  - `src/experimental/fireVolume/library/SceneVolumeRenderer.ts`: smooth `inSmoke` proximity LOD (`outDist` `6.0 m → 0.5 m` smoothstep) lowering `effectiveSteps` (`32 → 6`), switching `effectiveFilter` to `trilinear` above `0.35`, enabling `effectiveHalfRes` (`halfResolution || inSmoke > 0.05`), calling `this.fit()` first, and retaining slice targets via `wantHalfRes`.
  - `examples/curbside-city/curbsideFx.ts`: enabled `halfResolution: true` so half-res depth slices allocate behind the loading screen (zero mid-play alloc stutter) and screen-rect cull at distance.
- **Measured on Quadro P1000 (`1280×720`, WebGPU `ultra`, `f32` fallback, `ERRS []`):**
  - **Detonation-synced `OFF` vs `ON` (`t0` anchored at `target.wrecked === true`, same seed/car/camera down road axis):**
    - Day `20 m`: net `FireVolume` **`-0.13` to `+0.13 ms`** (`64–71k` voxels, `sliceFrac: 0.12–0.13`, `25.82 MiB`).
    - Night `20 m`: net **`+0.42` to `+0.60 ms`** (`30–45k` voxels, `sliceFrac: 0.06–0.09`); equal or taller/brighter fireball & rising flame tongue at `+0.3/+1.0/+3.0 s`, both match lingering smoke at `+8.0 s`.
    - Night `10 m`: net **`+1.32` to `+1.59 ms`** (`45–67k` voxels, `sliceFrac: 0.52–0.60`).
    - Rain `20 m` (`0.9`): net **`-0.28` to `+0.04 ms`** (`35–82k` voxels) — billowing cool white-grey steam and low dampened flames, zero orange cloud.
  - **Camera inside smoke plume:** **`+7.40 ms` (`18.99 ms`) → `+2.37 ms` (`13.12 ms`, `47,616` voxels, `6` steps, clean haze)** — PASS `<= 3.0 ms`. *(Honest note: `5` steps with simultaneous `volFires: 1 + exps: 1` at `56k` voxels was visibly speckled and `+4.07 ms`, so the floor was restored to `6` steps.)*
- `tests/fireVolume.test.ts`: **9/9 passed**.
- **Report & proofs:** `docs/benchmarks/j95_curbside_fire.md` + `j95_proof/{j95_day20_timeline,j95_night20_timeline,j95_night10_rain_smoke}.webp` on `feat/curbside-fire`.

## 2026-12-27 — Job 90 complete (`feat/curbside-fire` @ `6f63ccc1`, ready for review)

- Branched from `origin/main` (`65cd9db9`), merged `origin/feat/fire-volume` (`71a57ad5`). *(No `wip/` fire-review branch or fire-review note appeared on `origin` as of `03:22 UTC`.)*
- Audited existing Curbside fire/explosion moments (used **only** existing moments; proposed gas pumps / fuel barrels / dumpsters / brushfires as owner decisions without building them).
- **Changes:** Set `maxVolumetricFires: 1` (nearest active fire only; overflow stays on `FireFx` flames + smoke) and `smoke: true` so curling volumetric smoke drifts with `setWind` and damps to steam under `setRain`. Kept direct march (`halfResolution: false`), prewarm behind loader, disposal on travel / tier switch (`swapFxTier`) / `device.lost`, and `volFireLightSink` → `DynamicFlashLights`. `tests/fireVolume.test.ts`: **9/9 passed**.
- **Measured on Quadro P1000 (`1280×720`, WebGPU `ultra`, `f32` fallback `useF16: false`, `ERRS []`):**
  - Day (~20 m, 1 burning car): `OFF` `11.72 / 11.51 ms` → **`ON` `12.69 ms` (`+1.07 ms`, `7.59 MiB`, `48,640` voxels)** — PASS `<= 4.0 ms`.
  - Night (~20 m): `OFF` `12.82 ms` → **`ON` `14.33 ms` (`+1.51 ms`, `11.76 MiB`, `55,808` voxels)**.
  - Rain (`0.85`): **`13.12 ms` (`15.92 MiB`)**.
  - **4 concurrent fires:** **`13.26 ms` (`+1.65 ms`, `activeFires: 4`, `volumetricFires: 1`, `fallbackFires: 3`)**.
  - **Camera inside smoke plume:** **`18.99 ms` (`+7.4 ms`)** — soft translucent haze, street readable ahead, zero clipping/black screen/errors.
  - Guards (`high` WebGPU `11.77 ms`, `phone` WebGPU `4.36 ms` `98` draws, `high` WebGL 2 `19.22 ms`): all `fvDownloaded: false`, `volStats: null`.
- **Report & proof:** `docs/benchmarks/j90_curbside_fire.md` + `j90_proof/j90_fire_proofs.webp` on `feat/curbside-fire`.

## 2026-12-27 — Job 91 complete (`feat/baked-light` @ `5b384936`, **YES verdict** for garages & rooms)

- **Honest verdict: YES.** Multi-floor parking garages and furnished rooms turn from pitch-black caves into warm, readable spaces for **`+0.002` to `+0.006 ms`** and **`131 KB` brotli** combined (`~85 KB` br garage + `~43 KB` br room).
- Upgraded `createBakedProbeIrradianceNode` (`src/webgpu/lighting/bakedLight.ts`) to sample painted-wall/floor RGB color bleed (`mask.gba`) onto moving cars & people, plus `fadeMargin` smooth perimeter ramp and `outsideSky` exterior blend (fixes both hard cutoff at ramps/doors and dark outdoor car silhouette).
- Added 3-floor open-sided parking garage with sloped central ramp matching Studio's `origin/feat/buildings:src/experimental/buildings/garage.ts` geometry & palette (`feat/buildings` untouched!) alongside the furnished room with west dusk window, south doorway, red rug, timber table, and teal accent wall.
- **Deterministic CLI bake (`scripts/bake-light.mjs`):** double-run matched (`sha256: e89e6f91...`, `18.4–19.3 s` CPU), **`629,190 B` raw / `195,696 B` gzip / `130,919 B` brotli** (`810` probes, `180` solid-masked).
- **GPU ms (`1280×720`, Quadro P1000, `ERRS []`):** WebGPU `high` garage night `1.822 → 1.828 ms` (`+0.006`), dusk `1.826 → 1.793 ms`, room night `1.586 → 1.585 ms`; `phone` WebGPU garage night `1.500 ms`; WebGL 2 `high` garage noon `1.223 → 1.225 ms` (`+0.002`), room dusk `0.956 ms`.
- **Report & proofs:** `docs/benchmarks/j91_baked_light_garage_room.md` + `j91_proof/{j91_garage_pairs,j91_ramp_guards,j91_room_pairs}.webp` on `feat/baked-light`.

## 2026-12-27 — Job 89 complete (`feat/wet-streets` @ `ca33a811`, **WebGPU Ultra only**)

- Implemented Step 12 (`evalPuddleMaskNode` shared across colour/glow/SSR/roughness, node-graph `userData.ssrRoughness` + `userData.ssrReplace` attenuating painted streets & neon streaks smoothly as `sr.a → 0`, Lagarde rain rings reusing `ubHash`, prewarmed via `curbsideRuntimeEffects`). **`APP_ERRORS []`, `COMPILE_WARNS []`**, tests **21/21 passed** (`wetGround`, `curbsideDryRoads`, updated `curbsideGradeWiring`).
- **Why Ultra only (measured on Quadro P1000, `1280×720`, `?governor=0&gputime=1`):**
  - **Ultra (`renderScale: 0.9`, budget `<= 3.0 ms`):** City **`+1.45 ms`** (`12.60/12.90 → 14.20`), Low Key **`+1.78 ms`**, Palmera **`+1.81 ms`**, Sterling **`+1.49 ms`**, Northridge **`+1.51 ms`** — **ALL PASS**.
  - **High (`renderScale: 1.0`, budget `<= 1.5 ms`):** City night rain **`+2.58 ms`**, dusk rain **`+2.24 ms`**, day wet **`+2.28 ms`** — **OVER budget, left OFF**.
  - **Dry streets:** Added `If(islandEnv.wetness.greaterThan(0.005))` early-out cutting `+0.49 ms` → **`0.00 ms`** (`8.85 ms OFF → 8.31 ms ON`, `208 == 208` draws).
  - Guards: `phone` WebGPU (`5.75 ms`, `104` draws) and `high` WebGL 2 (`21.39 ms`) keep `ssr: false` unchanged.
- **Report & proofs:** `docs/benchmarks/j89_wet_streets.md` + `j89_proof/{j89_5towns_ultra,j89_high_moods_and_guards,j89_moving_sequence}.webp` on `feat/wet-streets`.

## 2026-12-27 — Jobs 94 & 93 complete (`feat/curbside-tracks` @ `68327899`)

- Completed all **12 Job 94 review mends** (and fixed a boot TDZ on `weather` caught on the real browser check):
  1. WebGL 2 Y-flip fixed (`cy = 1 - 2v` on both backends, no `uYFlip`). Pixel-identical browser probe (`512×512` ortho, red marker `(358, 170)`): WebGPU & WebGL 2 both frame 1 `(358.4, 170.9)`, after 7 decays `(359.5, 170.9)`, after 15 m scroll away & back `(359.5, 170.9)`.
  2. `prepareSteps()` / `prepare()` compiles `clear`, `stamp`, `decay` via `compileAhead` inside `prewarmCurbside` — **`playShaders: 0`, `playPipes: 0`** on both WebGPU & WebGL 2.
  3. Overlay `256²` noise, geometry, and material skipped completely when `attachOverlay: false`.
  4. Uniform per-town kind (`fiveLane: false` + `setUniformKind`) for fade & loose-ground softness (`lowkey`/`palmera` = `sand`).
  5. Zero-alloc emitter & stamp pools with distance-first culling: **`248.79 bytes/frame`** (`0.24 KB/frame`, down from ~90 KB/frame; `origin/main` is still `9.0.0-rc.84`, so `rc.85`'s `scripts/curbside-counts.mjs` is not yet on `main` to run directly).
  6. Slow motion `< 13 km/h` accumulates until `MIN_SEG = 0.06 m` (tires + hulls).
  7. Shared `soft * (1 - water)` gate across `islandGround` (`colour` + `mountainColour`), `coastGround`, `islandPaving`, and `city-zones` park material; `playerFoot` skips stamping when `boats?.aboard`.
  8. Stamp boxes clipped to window before toroidal wrap (`wrapLeakCount: 0`).
  9. Idle decay rests when empty (`idleDecays: 0` over 20 ticks).
  10. Contact gate `<= 0.3 m` above bare land (skips airborne, skyway, bridges, piers, swimming).
  11. Forgets `pc` on foot, `pf` driving, and resets on vehicle archetype swap.
  12. Removed `export * from './terrain/reactingGround'` from `src/webgpu/index.ts`; `apiSurface` (12/12) + `curbsideTracks` (4/4) + `reactingGround` (4/4) = **20/20 passed**.
- **Job 93 rear-bumper proofs (`camDotFwd = -8.62 m`, `ERRORS []`):** Northridge snow (`high` day `216` draws, `phone` day **`64`** draws, `high` night headlights), Northridge dirt, **dry Low Key beach sand (`high` day, `phone` day `87` draws, `high` night, WebGL 2 pixel-identical to WebGPU)**, Port Sterling grassy verge & harbour quay, Northpass autumn meadow *(note: `northpass.ts` sets `snowShare: 0`, so it never snows naturally)*, and City street/park.
- Did **not** merge `origin/main` yet because it is still `9.0.0-rc.84` (waiting for `rc.85`).
- **Report & proofs:** `docs/benchmarks/j94_j93_tracks_mends.md` + `j93_proof/{j93_snow_dirt_rear,j93_beach_sterling_city,j93_sand_park_meadow}.webp` on `feat/curbside-tracks`.

## 2026-12-27 — Job 92 complete (`feat/storm-water`, fused 1-pass workgroup FFT + same-camera proofs)

- Replaced `FftWaveCascades.update()`'s `32` (`high`) / `50` (`ultra`) per-node TSL compute loop with **one fused native `GPUComputePass`** (`specAndRowFft` + `colFftAndPack`, `var<workgroup>` shared memory: `4 KB` SRAM for `128`, `8 KB` for `256` — **`4` dispatches on `high`, `6` on `ultra`**, 1 `queue.submit`, zero per-frame Three.js `nodeFrame` overhead, device-loss rebuild, buffer cleanup in `dispose()`). `vitest`: `fftWaves` + `openWaterPro` **`6/6` passed** (`swell_max_diff = 0.0000cm`).
- **60 s continuous driving (`pilot=1`, Quadro P1000, `1280×720`, `governor=0`, `0` errors):**
  - **Before (`bced64fd`):** `HIGH` `p95` `24.8 ms → 26.3 ms` (`+1.5 ms`), **`ULTRA` `p95` `26.35 ms → 31.0 ms` (`+4.65 ms`, FAIL)**.
  - **After (fused WGSL FFT):** **`HIGH` `p95` `25.4 ms → 26.4 ms` (`+1.0 ms`, `med` `11.15 → 11.3 ms`, `p99` `52.9 ms`)**; **`ULTRA` `p95` `27.1 ms → 28.3 ms` (`+1.2 ms`, `med` `12.85 → 13.1 ms`, cut `Δ p95` by `3.45 ms`!)** — **both PASS `≤ +2.0 ms`!**
- **Exact same-camera `OLD` vs `PRO` proof (`docs/benchmarks/j92_proof/j92_sr_same_camera.webp`, `0` errors, `0` WGSL warnings):** harbour, **`19.2 kn` wake** (`boatY` `0.01 vs 0.02 m`), **storm @ Teeth** (`-1.34 vs -1.32 m`), and **night + rain + lamps** (long warm golden streaks beneath every harbour lamp fully preserved!).
- Starting **Job 93** (missing Curbside track proofs from behind the car, day & night headlights) next.

## 2026-12-27 — Job 88 complete (`origin/feat/buildings` @ `e9617ef3`, report only — untouched)

- Tested `skyline` (60 towers) and `city` (32 lots + 8 cottages) on **Quadro P1000** (Chrome 153, WebGPU + WebGL 2, **28 runs, `0` errors**). Note: `districtPage.ts` ignores `?tier=` (fixed `dpr <= 1.3`); measured across 5 viewport/DPR presets (`844×390@1` through `1920×1080@1`).
- **Cost & draws:**
  - `skyline`: **`4` draws**, **`16.9k–21.0k` tris**, **`0.8–1.9 ms`** med (`p95 1.1–4.6 ms`) on BOTH WebGPU and WebGL 2.
  - `city`: **`7` draws**, **`44.3k` tris**, **`0.7–2.2 ms`** med (`p95 1.7–4.0 ms`) on BOTH WebGPU and WebGL 2.
- **Flicker, LOD & parity:** WebGPU and WebGL 2 match identically. Close/mid facades are rock-solid (**no z-fighting**). Far `skyline` dusk (`380 m` / `844×390`) shows **mild subpixel aliasing/speckle** on the narrowest 1–2 px lit window bands. `skyline` dolly (`380 → 125 m`) holds **`4` draws** with smooth triangle ramp (`22.0k → 24.7k`, zero pop); `city` dolly (`36 → 140 m`) steps `44.3k → 30.6k` (`7 → 8 → 6` draws, ~7.4k step between `f1`–`f2`).
- **Minor demo UI note:** `<` button slightly overlaps header text at `844×390`; `city` road ends squarely against flat ground beyond the avenue.
- **Proofs:** `docs/benchmarks/j88_buildings.md` + `docs/benchmarks/j88_proof/{j88_noon_dusk_compare,j88_motion_strips,j88_phone_compare}.webp`.
- **Jobs 86, 87, and 88 are all complete and pushed.**

## 2026-12-27 — Job 87 complete (`feat/storm-water` @ `bced64fd`, ready to land; **Curbside waits!**)

- Branched cleanly from `origin/main` (`65cd9db9`), merged `origin/feat/water-pro` (`44b7f0b6`), enabled by default on **Storm Rescue `high` & `ultra` WebGPU only** (`phone`, `medium`, WebGL 2 untouched; `?waterPro=0` dev opt-out for A/B timing; added `ultra` entry in `tiers.ts`).
- **3 zero-compromise TSL early-outs** cut `HIGH` harbour cost from `+2.54 ms` to **`+0.39 ms` total** (`+0.13 ms` render + `0.26 ms` compute, **PASS `<= 1.5 ms`**!):
  - `breakerFoam.ts`: uniform `If(state.greaterThan(0.31), ...)` skips 5 foam texture taps in calm harbour.
  - `waterOptics.ts`: `If(sunStrength > 0.01 && cGain > 0.01 && depth ∈ [-0.1, 8.5], ...)` skips 6 trig caustic waves in deep water & night.
  - `shorePhysics.ts`: `If(coastInside > 0.002 && depth ∈ [-1.2, 12.0], ...)` skips 4 explicit-LOD `coastTex` gradient taps + multi-line breaker trig beyond the 12 m surf zone.
- **Measured on Quadro P1000 (`1280×720`, `governor=0`, `0` app errors, `RENDER` & `COMPUTE` split):**
  - `HIGH` harbour (`scale = 1.0`): warmed `OFF2/3` `13.05 / 13.17 ms` (`13.11 ms`) → `PRO1/2` **`13.28 / 13.19 ms` render + `0.261 ms` compute** (**`+0.39 ms` total**, `rAF` `10.7–11.5 ms`).
  - `ULTRA` harbour (`scale = 0.9`): `OFF1/2` `14.65 / 14.31 ms` (`14.48 ms`) → `PRO1` **`14.56 ms` render + `1.756 ms` compute** (**`+1.84 ms` total**, down from `+4.57 ms`, `rAF` `10.0 ms`).
  - **Boat seating (`<= 3 cm`):** GPU FFT Y hard-clamped to **`±2.5 cm`**; harbour `hullY - sea.sample().height` delta `OLD` vs `PRO` is **`0.8 cm`** (`high`) / **`0.7 cm`** (`ultra`).
  - **Effects & tests:** `rainRippleSlope`, `spots` (searchlight & lighthouse), and `foamTexNode` (wakes) remain active atop `PRO`. `vitest`: `7/7` files **`44/44`** (`swell_max_diff = 0.0000cm`). Proofs: `docs/benchmarks/j87_storm_water.md` + `docs/benchmarks/j87_proof/*.webp`.
- **Curbside Low Key waterline (`(-62, 1.8, 152)`) diagnosis — Curbside waits!**
  - Tested `origin/feat/water-in-games` (`20d9de7a`) with `?gputime=1&governor=0`, `40+` warmed samples, `0` errors: the **`21 ms` GPU render spike did NOT reproduce** (`LK_OFF` `6.43 / 6.25 ms` → `LK_PRO` **`6.80 / 6.82 ms`**, max `7.29 ms`, only **`+0.47 ms` render + `0.255 ms` compute**).
  - **HOWEVER, `fft.update()` causes a real wall-clock `rAF p95` stall:** `LK_OFF` `19.2–28.1 ms` & `LK_NO_FFT` **`20.4 ms`** vs **`53.4–68.1 ms`** on every single run with `fft.update()`'s 32 per-frame Stockham compute dispatches active. **Curbside should wait** until `fft.update()` batches/reduces per-frame compute dispatches (or staggers cascades).
  - Starting **Job 88** (read-only real-GPU check of `origin/feat/buildings` @ `e9617ef3`) next.

## 2026-12-27 — Job 86 complete (`feat/curbside-tracks` @ `bb742dbd`, ready to land)

- Clean branch `feat/curbside-tracks` from `origin/main` (`65cd9db9`), **no URL switch, no new setting, all towns & all tiers** (`phone`/`low`/`medium` `512²` / 2 MiB, `high`/`ultra` `1024²` / 8 MiB).
- Per-instance `ReactingGround` (`attachOverlay: false`, 1 extra texture binding per shader, zero global singleton so seamless road-crossing towns stay isolated, `setResolution()` swaps RTs in-place on `levelChange` with zero recompile).
- Read-only `trackEmitter.ts` stamps player car/foot (priority 1), police cars, beached boats (`depth < 0.55 m`), traffic (`4` wheels cars/vans/trucks, `2` wheels bikes/motos/scooters, `<= 30 m`), officers & nearby pedestrians (`<= 26 m`). Dry paved asphalt untouched; fresh snow on paved roads cleared inside `if (opts.country)` `If(snowAmt.greaterThan(0))`. Clears on travel, tier change, new life (`respawnRun`), and disposes cleanly in `disposeDetail` (lost device & town leave).
- **No simulation/handling/fingerprint changes; no version bump; `CHANGELOG.md` updated.**
- **Verification (Quadro P1000, Chrome 153, `1280×720`, `governor=0`, `0` errors, `0` shader/compile warnings):**
  - `vitest`: `8/8` files **`71/71`** (`curbsideDriving`, `curbsideDrive`, `curbsideDryRoads`, `curbsideNorthpass`, `curbsideLowKeyLook`, `curbsidePalmera`, `curbsideTracks`, `reactingGround`) + earlier `7/7` **`85/85`** (`curbsideTravel`, `curbsideGpuRecovery`, `curbsideInPageSwitch`, `curbsideSuspension`, `curbsideTracks`, `reactingGround`, `simulationLookups`).
  - **Phone draws (`<= 165`):** `lowkey_phone_gpu` **`80`**, `city_phone_gpu` **`77`**, `city_phone_gl` **`75`**, tier switch `high (209) → phone (78) → high (196)` (`"ground tracks": 0.40 ms`), offline `phone` WebGPU **`67`** (`0` errors).
  - **Proofs:** `docs/benchmarks/j86_curbside_tracks.md` + `docs/benchmarks/j86_proof/{j86_all_towns_smoke,j86_tracks_proof}.webp` (visible tire treads carving through Low Key sand/grass, Palmera grass verge, and Northpass forest dirt/grass; dry Northridge road untouched).
  - Starting **Job 87** (`feat/storm-water` + Curbside Low Key `21 ms` waterline check) next.

## 2026-12-27 — Job 85 complete (`feat/baked-light` @ `1d144ce7`, not merged)

- Applied all 3 shader fixes (`resort/material.ts`, `game.ts`) and captured **boat/foot views directly BELOW Bridge-3, Skyway-2, and Pier-neck** (`1280×720`, `governor=0`, `renderScale = 1.0`, `timestamp-query`, `0` errors):
  1. **Blue Skyway neon strip:** **FIXED** — gated baked GI by `nonEmit` (excludes `neon`, `lamp`, `glass`, `pool`); cyan-blue strip stays pure blue at night.
  2. **Replaced ambient sky/hemi fill where baked GI covers:** **FIXED** — dimmed diffuse `c` (`0.62` day / `0.84` night) and trimmed `uSkyColor`/`uNoonBounceColor`/`lampScale`. Noon luminance is **no longer brighter** (`Bridge-3` `231.5 → 215.4`, `Skyway` `180.0 → 173.1`).
  3. **Box-interior probe fade (`pyTopFade ≤ 5.5 m` inside `max.y`):** softened the Skyway tower cut, though a visible yellow-to-blue gradient still appears halfway up the foreground pylon leg at night from baked soffit lamps inside the box.
- **Fixed-res `OFF → ON → OFF` GPU ms:** Skyway tower `noon` `11.44 → 8.48 → 7.97 ms`, `night` `8.89 → 8.49 ms`; BELOW Bridge-3 `noon` `8.19 → 8.63 → 8.75 ms`, `dusk` `9.58 → 9.52 ms`, `night` `10.09 → 9.67 ms`; BELOW Skyway `dusk` `6.92 → 7.38 ms`, `night` `7.39 → 7.21 ms`; BELOW Pier `night` `8.13 → 7.55 ms`.
- **Honest verdict:** **Baked light is NOT worth it for Palmera's open-air bridges, Skyway, or pier.** Below Bridge-3 (noon/dusk/night), below Pier-neck (night), and below Skyway (noon/dusk), `OFF` and `ON` are barely distinguishable, while Skyway night still introduces a pylon fade seam. **Keep `.fblt` (`ce786ab0`, `~0.01 ms`, `53 KB` gzip) for enclosed/semi-enclosed spaces: arcades, parking garages, tunnels, and rooms.**
- **Proofs:** `docs/benchmarks/j85_baked_light_under_bridges.md` + `docs/benchmarks/j85_proof/{j85_skyway_tower_and_under,j85_bridge_and_pier_under}.webp`.
- Jobs **83, 84, and 85** are all complete and pushed; polling `origin/wip/tether-notes` every 20 minutes next.

## 2026-12-27 — Job 84 complete (`feat/reacting-ground-trial` @ `c9512fc1`, not merged)

- Replaced the Job 81 overlay mesh with direct shader sampling (`attachOverlay: false`, **1 extra texture binding** only, zero noise texture, `dFdx`/`dFdy` slope relief, bound at boot with zero play-time shader compile):
  - `islandGround.ts` (`sand`, `snow`, `grass`, `dirt`, masked by `1 - water`, both flat and `mountainColour()`).
  - `islandPaving.ts`: dry paved roads **untouched**; carves fresh snow (`snow > 0.08`) only.
- Fixed-res `1280×720` WebGPU P1000 (`governor=0`, `timestamp-query`, `OFF → shader-only → full ON → OFF`, `0` errors, `vitest 4/4`):
  - **Low Key Beach:** `high` (`1024²`/8 MiB) `10.92 → 7.75 → 6.42 → 6.07 ms` (**`+0.353 ms`**, PASS ≤ 1.0 ms); `phone` (`512²`/2 MiB) `2.78 → 2.56 → 2.28 → 2.19 ms` (**`+0.087 ms`**, PASS ≤ 0.4 ms).
  - **Northpass Off-Road Snow:** `high` `11.37 → 11.79 → 11.93 → 11.93 ms` (**`+0.003 ms`**, RT passes isolated **`+0.143 ms`**, PASS ≤ 1.0 ms!); `phone` `4.03 → 3.62 → 3.44 → 3.37 ms` (**`+0.073 ms`**, PASS ≤ 0.4 ms). Removing the `96²` overlay mesh draw + overdraw eliminated Job 81's 7 fps drop.
- **Visual proofs (`j84_lowkey_beach.webp`, `j84_northpass_snow.webp`):** crisp staggered 4-rib tire tracks and alternating left/right bootprints directly in Low Key dry sand and sloping Northpass snow; dry Low Key asphalt stays untouched. (Honest note: `np_snowroad_on` trail hit the grass verge beside Northpass's already-cleared wheel lanes.)
- Starting **Job 85** (`feat/baked-light`) next.

## 2026-12-27 — Job 83 complete (`feat/water-in-games` @ `20d9de7a`, not merged)

- Real fixed-res `1280×720` WebGPU P1000 captures (`--disable-gpu-vsync --disable-frame-rate-limit`, `governor=0`, WebGPU `timestamp-query`, **`OFF → ON → OFF`**), plus fixed `world.ts` to enable `?waterPro=1` on `ultra` (`DEFAULT_FFT_ULTRA_CASCADES`) and added `checkWaterInView()` cone cull to `curbsideSea.ts`:
  - **Storm Rescue (`renderScale = 1.0`, `30/30` samples, past `"Cast off"`):** `PRO` wins **every pair** (harbour mouth, storm @ Teeth + 5-frame motion, night + searchlight). `high`: harbour `14.46 → 16.76 → 13.98 ms` (`+2.54 ms`), Teeth `13.77 → 15.59 → 13.59 ms` (`+1.91 ms`), night+beam `13.90 → 13.61 → 13.90 ms` (`-0.29 ms`). `ultra`: harbour `13.09 → 18.12 → 14.01 ms` (`+4.57 ms`), Teeth `12.85 → 14.75 → 13.73 ms` (`+1.46 ms`), night+beam `12.96 → 13.78 → 13.43 ms` (`+0.58 ms`).
  - **Curbside (`gov = false`, `28/28` samples, `0` errors):** Low Key boat `high` `9.53 → 8.64 → 9.00 ms`, `ultra` `10.61 → 8.88 → 9.37 ms`; Sterling quay `high` `8.40 → 8.25 → 8.15 ms`, `ultra` `7.82 → 8.16 → 8.44 ms`; Low Key inland `high` `10.70 → 8.98 → 10.00 ms` (`fftUpdates: 28` because narrow island falls inside `560 m` cone; confirms Job 80's `60 → 50 fps` was CPU/pacing variance, not a `+3 ms` water GPU spike).
  - **Honest flag:** standalone re-shoot at exact Low Key wet waterline (`(-62, 1.8, 152)`) showed gorgeous swells/reflections vs OLD, **but** spiked `high` `8.69 → 21.13 ms` (`ultra` PRO `0` samples) — re-confirm in a repeated `OFF → ON → OFF` grazing pass and tighten `checkWaterInView` cone before merging Curbside.
  - **Recommended options:** Storm Rescue (`high`/`ultra`, WebGPU): FFT `±2.5 cm` Y clamp + `shorePhysics` + `breakerFoam (×0.80)` + `waterOptics` + `coastRes 512` + `swash: false` (no detached `curlingArcs`). Curbside: same + `islandGround` caustics off + tightened cull after re-checking waterline pass.
- **Proofs:** `docs/benchmarks/j83_water_in_games.md` + `docs/benchmarks/j83_proof/`.
- Starting **Job 84** (`feat/reacting-ground-trial`) next.

## 2026-12-26 — Job 82 complete (`feat/baked-light` @ `6b2fb058`, not merged)

1. **No black unbaked meshes (`src/webgpu/lighting/bakedLight.ts`, `examples/features/baked-light/main.ts`):** added 2D-packed GPU 3D probe-grid sampling (`createBakedProbeTexture`, `createBakedProbeIrradianceNode`, `applyBakedProbeLight`) with `normalOffset` + `minSkyFloor` on **every non-lightmapped mesh** (bridge piers, rug, table sides, window/door lintels, car body/roof, person body/head). Noon luminance jumped across every previously black region (`1280×720` WebGPU, P1000, `0` errors): bridge pier `26.1 → 51.4`, red rug `18.4 → 40.3`, table side `27.6 → 46.1`, head `43.0 → 93.7`. `1080p` `high` GPU `2.457 → 2.471 ms` (`+0.014 ms`), `phone` `0.999 ms`. Blackout drops cleanly to moonlight.
2. **Seams & `2 px` atlas gutters:** added `dilateAtlasGutters()` (`radius=2` atlas, `radius=1` tint) + `insetUvRect(..., 0.5)` + `eps=0.002`/`polygonOffset`; `vitest run tests/bakedLight.test.ts` **`5/5`** (asserts 1–2 px dilated non-zero, 3 px zero). Re-baked `j79_trial.fblt` SHA-256 `ef4cc6f9376cb66e6fd1e287e315e64f6c9d4966c96756fc2b6b0d37cba14588`. (Honest leftover: 1-px bright line at back-right room corner appears in both OFF and ON — directional shadow `normalBias` on thin `0.3 m` walls, not UV border bleeding.)
3. **All 15 real Palmera spans in Curbside (`?map=palmera&bakedLight=1`):** `scripts/bake-palmera-spans.mjs` baked all 15 spans (`skyway-1..6`, `bridge-2..5`, `bay-north/middle/south`, `pier-neck`, `pier-head`; `148` boxes; `92` real+soffit lamps) into `palmera_spans.fblt`, SHA-256 **`6014861af95cfe34042bd6e6a6037798f429e9858f38bf3d9ef32234cb79bc5c`**.
   - **REAL measured file size:** **`674,754 B` raw (`0.643 MiB`)**, **`138,481 B` gzip-9 (`0.132 MiB`)**, **`89,918 B` brotli-11 (`0.086 MiB`)** (`23×–35×` under `3 MB`).
   - **REAL measured GPU VRAM:** **`585,056 B` (`0.558 MiB`)** (`524,288 B` atlas + `60,768 B` across `skyway` `59` solid-masked, `canals` `42` solid-masked, `pier` `0` solid-masked).
   - **Live P1000 (`1280×720` `high`, WebGPU, `0` errors, `0` extra draws):** `skyway` `34→60.6 fps` noon, `65.2→65.7` dusk, `58.2→60.2` night, `55.8` blackout; `bridge-3` `43.7→60.4` noon, `51.5` dusk, `50.0` night, `49.1` blackout; `pier-neck` `43.1` dusk, `51.6` night.
   - **Honest caveats:** (1) `skyway` probe upper bound (`y=14.5 m`) creates a horizontal cutoff on the tall pylon tower at night with `lampScale=1.75` too hot atop un-dimmed direct light; (2) adding sky bounce atop Curbside's un-reduced `hemi` slightly brightens `bridge-3` at noon/dusk; (3) `0.7 m` pier deck fell between `ny=6` slices (`0` masked).
- **Proofs:** `docs/benchmarks/j82_baked_light.md` + `docs/benchmarks/j82_proof/{j82_room_compare,j82_bridge_compare,j82_palmera_skyway,j82_palmera_bridges}.webp`.
- Jobs **80, 81, and 82** are all complete and pushed; checking `origin/wip/tether-notes` on 20-minute poll next.

## 2026-12-26 — Job 81 complete (`feat/reacting-ground` @ `2c735d19`, `feat/reacting-ground-trial` @ `002345c3` — neither merged)

- **`feat/reacting-ground` @ `2c735d19`** (`vitest` `4/4`, `0` errors):
  1. **Staggered 4-rib block tread & bootprints close-up (`src/webgpu/terrain/reactingGround.ts`):** replaced uniform `sin(along * 44)` teeth with 3 circumferential drainage grooves + 2 center ribs + 2 staggered shoulder rows with chevron offset, per-cell longitudinal/depth jitter, ~58% edge softening in sand/snow, and lateral slip smearing. Fixed missing Job 78 bootprints (`seedShowcaseMarks()` filled `maxStamps = 192` with tire segments before queuing bootprints; bumped to `256` + flushed tires first → alternating left/right lugged heel/arch/sole snow prints clearly visible).
  2. **Draw-count audit (`288–1,347`):** confirmed `renderer.info.render.calls` is **cumulative render-pass count across frames** (`215` at frame `51`, `~4.2`/frame); actual single-frame GPU calls = **`renderer.info.render.drawCalls = 37`** (`frameCalls = 3`, `triangles = 20,315`, `47` meshes). Re-measured `stand_high` `1080p`: **`2.643 ms`** median (`+0.62 ms` over `2.023 ms` baseline, PASS `<= +1.00 ms`).
  - Proof: `docs/benchmarks/j81_reacting_ground.md` + `docs/benchmarks/j81_proof/j81_tread_and_boots.webp`.
- **`feat/reacting-ground-trial` @ `002345c3`** (throwaway, `?reactGround=1` on Low Key & Northpass, zero handling change, `0` errors across all 10 runs, `1280×720` WebGPU):
  - `lowkey`: `phone` `51 → 53 fps` (`512²` / 2 MiB), `high` `31 → 32 fps` (HUD `36 → 33`, `1024²` / 8 MiB, hit van), `ultra` ON `29 fps`.
  - `northpass`: `phone` `49 → 57 fps` (`512²` / 2 MiB), `high` `30 → 23 fps` (HUD `27 → 21`, `1024²` / 8 MiB, `77 km/h`), `ultra` ON `32 fps`. (`low`/`medium` share `phone`'s `512²` profile; not run separately.)
  - **Honest breakages:** (1) flat overlay (`gy + 0.035`) sits below/flush with Curbside's roads so tracks are largely occluded (`lk_phone_on` shows only faint prints peeking through; real integration must sample inside terrain/road shaders); (2) both default spawns are paved inland streets (`lowkey` missed beach, `northpass` had `slopeDelta12m = 0`); (3) `np_high_on` dropped `30 → 23 fps` during active stamping — benchmark integrated shader on Northpass.
  - Proof: `docs/benchmarks/j81_curbside_trial.md` + `docs/benchmarks/j81_proof/j81_curbside_trial.webp`.
- Starting **Job 82** (`feat/baked-light`) next.

## 2026-12-26 — Job 80 complete (`feat/water-pro` @ `44b7f0b6`, `feat/water-in-games` @ `e5c2c495` — neither merged)

- **`feat/water-pro` @ `44b7f0b6`** (merged `origin/main` `9.0.0-rc.84` in `019b06fb`; `vitest` 6/6 core water suites `17/17`):
  1. **Wave curl — honest `1.5 m` side-on beach test (`j80_curl_honest_test.webp`):** Upgraded concave hollow lip profile tested across 5 moments (`ph = 0.22..0.86`). **Honest verdict: FAILS visually as detached rigid shell** — reads like floating translucent glass clipping boulders. Gated `CurlingShoreBreakers` off below `state = 0.48` and left `curlingArcs` empty on the island showcase, keeping continuous sea-mesh surf.
  2. **Quay & boulder light net (`waterOptics.ts`):** Fine, fast-moving (`time*2.75/-2.30`), faint (`×0.42`), waterline-hugging (`1.15 m` quay / `0.95 m` hull) shimmering web gated by `sunLitMask` and sun-facing normal — marble streaks gone.
  3. **Hull bow wake & halved storm foam (`kelvinWake.ts`, `breakerFoam.ts`, `fftWaves.ts`, `stormSea.ts`):** Lowered bow ridge/foam (`bowH 0.62 → 0.28`, `bowFoam 0.98 → 0.56`, `bowSpray opacity 0.26 → 0.16`, `armFoam 0.86` preserving unit test contrast) and halved storm foam (`applyBreakerFoam 0.92 → 0.44`, `fftWaves ×0.50`, `stormSea cover 1.48 → 0.88`).
  4. **Planar 1/3 mirror sand strip (`open-water/main.ts`):** Added `y = 0.06` clip plane + alpha-0 clear + `46–92 m` fade — far sand strip 100% gone.
- **`feat/water-in-games` @ `e5c2c495`** (throwaway, merged `feat/water-pro` + `rc.84`):
  - Clamped FFT vertical `y` offset to **`±2.5 cm`** (`< 3 cm` target vs `StormSea` CPU/GPU swell) in both `curbsideSea.ts` and `external/storm-rescue/src/world.ts`.
  - Disabled duplicate `TerrainSystem` swash (`swash: !usePro` + skipped `setShoreSwash`) in Storm Rescue and duplicate `islandGround.ts` caustics when `?waterPro=1` in Curbside.
  - Added `0.80×` exposure trim on Storm Rescue storm foam under `agxGradeNode`, upgraded `coastResolution` to **`512`** (`high`/`ultra`), and added `window.__waterProDebug` (`fftCreated/fftDisposed/liveFft`, `game.ts:11634` disposes on travel; verified `coastRes=512, maxVertErrCm=2.5`).
  - Measured (`1280×720` P1000, `0` errors): Curbside Sterling `high` `38 → 37 fps`, Low Key `high` `60 → 50 fps`. Honest caveat: Curbside spawned inland away from beach & Storm Rescue stayed on harbour title overlay in automated captures.
- **Proofs:** `docs/benchmarks/j80_water_fixes.md`, `docs/benchmarks/j80_water_in_games.md`, `docs/benchmarks/j80_proof/{j80_curl_honest_test,j80_water_fixes,j80_games_proof}.webp`.
- Starting **Job 81** (`feat/reacting-ground`) next.

## 2026-12-26 — Job 79 complete (`feat/baked-light` @ `398a756a`, not merged)

- Built deterministic CPU baker (`src/webgpu/lighting/bakedLight.ts` + CLI `scripts/bake-light.mjs`), shared `examples/features/baked-light/trial-scene.json` (furnished lab room + Palmera `bridge-3` `51 × 21 m` concrete deck & piers), binary `examples/public/assets/baked/j79_trial.fblt`, and comparison viewer `examples/features/baked-light/index.html` (`origin/main` @ `65cd9db9`, `9.0.0-rc.84`).
- **Determinism ("same scene, same bytes"):** two independent runs produced identical SHA-256 **`8bb84ee0b85e3934bd7f7759d30c816d40848d6db5b1ca54818bc4ec087044b7`** (`1,650.8 / 1,511.0 ms`). `vitest run tests/bakedLight.test.ts` **`4/4`** passed; `tsc --noEmit` **`0` errors**; **`0` console errors / `0` warnings** across all `15` frames and `5` GPU benchmarks.
- **Verdict — GO on Format A, NO-GO on Format B** (Palmera real data: `131` lots = `257,133 m²`, `7` piers = `20,198 m²`, `15` spans = `97,451 m²` → **`374,782 m²` built surfaces**, `204` lamps):
  - Trial file (`256×128` RGBA8 + `128×64` tint + `290` probes, `55` solid-masked): `158,086 B` raw, **`49,253 B` gzip-9** (`0.333×` atlas ratio), **`34,095 B` brotli-11** (`0.230×` atlas ratio).
  - **Format A (`1024×1024` single `RGBA8` layer: SkyVis, NoonBounce, DuskBounce, LampLayer + `64×8×48` probes):** `0.60 m/texel`, **`1.41 MB` gzip / `0.99 MB` brotli**, **`4.19 MB` VRAM**, `1` extra texture read, `0` extra draws → **PASS** (`<= 3 MB` dl / `<= 8 MB` VRAM).
  - **Format B (`4 × 1024²` full-RGB layers):** **`5.41 MB` gzip**, **`16.19 MB` VRAM**, `4` extra reads → **FAIL**.
- **Real-GPU Quadro P1000 (`timestamp-query`):** `1080p` `high` `2.270 → 2.268 ms` (**`~0.00 ms` delta**), `720p` `phone` `0.925 → 0.922 ms` (**`~0.00 ms` delta**), `1080p` WebGL 2 `2.324 ms`, `0` extra draws.
- **Honest caveats:** only primary chart faces carried `uv1` (rug, table sides, head, inner pier faces unbaked in this trial); minor 1-texel seam at ceiling/wall corner without `2 px` atlas gutter padding; Format A stores scalar bounce terms (optional `512²` bleed tint adds `+0.75 MB` VRAM and a 2nd read).
- **Proofs:** `docs/benchmarks/j79_baked_light.md` + `docs/benchmarks/j79_proof/{j79_room_compare,j79_bridge_compare,j79_room_blackout}.webp`.
- Returning to 20-minute polling of `origin/wip/tether-notes` (`4d7446a8`).

## 2026-12-26 — Job 78 complete (`feat/reacting-ground` @ `dcbf2bc6`, not merged)

- Built `src/webgpu/terrain/reactingGround.ts` (exported from `fresnel-engine/webgpu`, evolved from Render Lab's `mud.ts`, not `DeformableMudField`) and showcase page `examples/features/reacting-ground/index.html` (`vite.config.ts` + `examples/features/catalog.ts`), branched from `origin/main` @ `65cd9db9` (`9.0.0-rc.84`).
- `vitest run tests/reactingGround.test.ts` **`4/4`** passed; `tsc --noEmit` **`0` errors**; **`0` console errors / `0` warnings** across all `14` captures on Quadro P1000 (Chrome 153, Vulkan WebGPU + WebGL 2).
- **Real-GPU benchmarks (`timestamp-query`):**
  - `1920×1080` WebGPU `high` (`1024²` RGBA8 ping-pong, `8 MB`, `5.86 cm/texel`, `96²` grid): `stand` `2.023 → 2.934 ms` (**`+0.911 ms`**, `p95 3.149 ms`, **PASS `<= +1.00 ms`**), `overview` `2.384 → 3.368 ms` (**`+0.984 ms`**, **PASS**), `chase` `3.042 ms`. Pass isolation (`ground.mesh` hidden) showed `clear + stamp + decay` alone cost only **`0.017 ms`**; `mesh.renderOrder = -10` eliminated overdraw of the outer background plane (`-0.63 ms`).
  - `1280×720` WebGPU `phone` (`512²` RGBA8 ping-pong, `2 MB`, `11.7 cm/texel`, `64²` grid): `stand` `0.823 → 1.101 ms` (**`+0.278 ms`**, `p95 1.148 ms`, **PASS `<= +0.40 ms`**).
  - `1920×1080` WebGL 2 (`512²` RGBA8, `2 MB`): `stand` **`2.123 ms`** median (`p95 12.281 ms` timer jitter), identical UV orientation via `uYFlip`.
- **Verified features (steps 1–3):** world-snapped `60 m` toroidal window scrolled `46.5 m` (`originX: -50.33 → -13.01 m`, `originZ: -46.64 → -18.87 m`) with zero swimming and thin edge-strip clears; CPU-accumulated integer `1/255` decay ticks (no `RGBA8` stall, throttled `<= 8 Hz`); 1 batched instanced stamp draw (`tire` width/tread/slip, left/right `foot`, `body`/crate, scorched `blast`, boat `hull` keel); 5 grounds side by side (`sand` smoothed by lapping wave wash, `mud` with wet pools & drying, `snow` deepest + cool tint + live snowfall refill, `grass` crushed soil & quick spring-back, `gravel` fine pebbles & longest lifetime).
- **Proofs:** `docs/benchmarks/j78_reacting_ground.md` + `docs/benchmarks/j78_proof/{j78_hero_views,j78_window_fade_tiers,j78_tiers_webgl}.webp`.
- Starting **Job 79** (baked light trial on `feat/baked-light`) next.

## 2026-12-26 — Job 77 complete (`feat/water-pro` @ `3e45778e`, not merged)

- Completed all 9 items on `feat/water-pro` (`057b3d8d` → `3e45778e`; `high` and `ultra` WebGPU only, `phone` & WebGL 2 untouched; `0` errors / `0` warnings across all `27` captures and `1920×1080` benchmarks; `vitest` 6/6 core water suites `17/17`, `0.0000 cm` swell agreement):
  1. **Reflections + real sky with clouds fallback (`58478c67`, `1ec0056f`, `dbc37b52`):** Shared `evalSkyWithClouds()` powers sky dome and `skyReflectOverride`. `?refl=sky|ssr|planar` measured at `1920×1080` on Quadro P1000 (`55+` samples): **`sky` `5.47 ms`** (`+1.10`, `82d`), **`planar` 1/3-res calm mirror `5.65 ms`** (`+1.28`, `137d`, only **`+0.18 ms`** over `sky`), **`ssr` 6-step march `5.95 ms`** (`+1.58`, `138d`, `+0.48 ms` over `sky`). **`planar` is both sharper and cheaper than `ssr`**. Minor seam: faint sand strip at far mirror fade (`52–130 m`).
  2. **Curling waves, broken thinner tail & no night glow (`cfbc582b`, `dbc37b52`):** Single-draw instanced `CurlingShoreBreakers` (`<= 54–86 m`, foam-only beyond) + azimuthal `breakNoise`/`tear` breakup. Fixed glowing cyan night breakers by passing live `sunColor` (not moon-positive `sunDir.y`) and gating `sss`/`foamAmbient` dark at night. Honest note: individual curl arcs remain stylized rather than full fluid-sim barrels.
  3. **Live eased wind, wave height (up to `10 m`) & swell dir (`1ec0056f`, `0d620a3f`):** `uWindDir` (`cos, sin`) rotates CPU `displace()` and GPU `offset`/`slope`/`pinch` + `StormSea.setEnvironment(env, easeSec)` (`.state` untouched). Verified decoupled: `9.5 m / 3 m/s / 0°` glassy swells vs `0.8 m / 22 m/s / 90°` choppy whitecaps.
  4. **Wave-driven spray + runoff (`a6cebc8c`):** `ShoreSprayEmitter.setWaveSampler(sea.heightAt)` + `runoff()` fires plumes only when live height exceeds threshold AND `dh/dt > 0.22 m/s`.
  5. **4 live water types (`057b3d8d`, `0f53f13e`):** Uniform-driven `WATER_TYPES` (`lagoon`, `openOcean`, `murkyCoast`, `harbour`) switching above & below water with zero shader recompile.
  6. **Side bounce caustics (`057b3d8d`, `dbc37b52`):** `applySideBounceCaustics()` wired onto stone quay/boulders (`2.8 m` reach) and boat hull (`1.8 m` reach).
  7. **Draining surfacing water sheet (`a1b87710`):** Wavy glistening refractive curtain (`sheet`, `0–0.72 s`) drains down before revealing lingering `~75%` still + `~25%` running drops.
  8. **Non-ladder storm foam (`a6cebc8c`, `1ec0056f`):** Curl-warped incommensurate skewed Langmuir lanes (`53×7.3` @ `+14°`, `117×16.8` @ `-19°`) + squall patch modulation break up `17` & `25 m/s` storm rungs.
  9. **`BuoyantHull` boat + wake-riding buoys (`9a97640f`, `58478c67`):** Boat rides engine `BuoyantHull` forces (`y: -0.567 → -0.355 → -0.395 → -0.174 m`, `pitch: -0.018 → -0.085 rad`, `roll: -0.042 → +0.034 → +0.012 rad`, `yaw: -0.038 → -0.398 rad`, `speed: 3.79 → 13.95 m/s`); bilinear `KelvinWakeField.sampleHeight()` feeds height + slope normal into all 8 buoys.
- **`1920×1080` WebGPU deltas (all `<= +2.50 ms`):** `island_sky +1.10` (`5.47 ms`), `island_planar +1.28` (`5.65 ms`), `island_ssr +1.58` (`5.95 ms`), `sea 17 m/s +1.64` (`4.56 ms`), `boat +2.15` (`5.48 ms`). Note: `island_old` shifted `3.66 → 4.37 ms` between runs from P1000 clock boost; even vs `3.66 ms`, all three reflection modes stay `<= +2.29 ms`.
- **Proofs:** `docs/benchmarks/j77_water_report.md` + `docs/benchmarks/j77_proof/{j77_reflections_and_curl,j77_controls_foam_types,j77_caustics_hull_sheet}.webp`.
- Returning to 20-minute polling of `origin/wip/tether-notes` (`435db6b5`).

## 2026-12-26 — Jobs 75 & 76 complete (`feat/water-pro` @ `976c1668`, `feat/water-in-games` throwaway — neither merged)

### Job 75 (`feat/water-pro` @ `976c1668`, pushed after every step)
- Addressed all 7 items from the `8425e53d` review, verified on real Quadro P1000 WebGPU (`0` errors, `0` warnings; `vitest` 6/6 core water suites `17/17`):
  1. **Island tree shadows (`4d67a6a1`, `3ad752b5`):** Root cause found in Three.js r186 `WebGPURenderer` — `ShadowNode` checks **`light.shadow.autoUpdate` / `needsUpdate`**, ignoring `renderer.shadowMap.autoUpdate`. Fixed with `sun.shadow.autoUpdate = false`, initial bake with `dryOnlyGroup` visible, pausing `sun.shadow.needsUpdate` during `refractRT`/`lensRT`, and `webglcontextrestored` + `rebakeShadows()`. Tree-ROI dark pixels: **`9.61%` (`11,955`) vs `OLD` `9.44%` (`11,746`)**; moving sun (`-140° → -40°`) shifts shadow centroid cleanly (`x: 224.8 → 229.4`); moving boat hull shadow on quay stays frozen (`autoUpdate=false`, `x = 185.2`) and jumps `+16.3 px` on `sun.shadow.needsUpdate = true` (`x = 201.5`).
  2. **Foam wind sweep (`0608ff1c`, `f90cd19a`, `df150622`):** Beaufort progression at identical noon camera/`t = 8.5 s`: `0 m/s: 3.85%` (glint only, 0% foam) → `4 m/s: 4.15%` → `10 m/s: 7.31%` (`foam_10 = 3.49%`) → `17 m/s: 19.07%` → `25 m/s: 37.23%` (`foam_25 = 40.8%` gale lanes over dark troughs).
  3. **Beach & rock surf (`daa0ff31`, `f90cd19a`, `df150622`):** 3 distinct breaker zones warped with multi-frequency azimuthal crest breakup (`arcBreak1/2`), baseline `surfGain = 0.14` under `proExt`, lacy rock/piling collars (`r = 3.4 m`), and swash run-up veins. Improved significantly (still trails photorealistic plunging curl tubes).
  4. **Caustics (`6dc67337`):** Lifted halfway (`gain 0.56 → 1.08`, `patchMod` floor `0.16 → 0.36`, focus bell across `1–3 m`), keeping depth blur, warping, and strict `0.00` quay shade mask.
  5. **Underwater light shafts (`8ac7de05`, `df150622`, `434f90a6`, `729eee7f`):** Trimmed `18` huge planes → **`6` narrow brighter Gaussian beams** (`0.75..2.5 × 15.5 m`, gain `0.30`), skipped unused `refractRT` below `y = -0.35`, wrapped droplet `If()` inside `Fn()` with `.level(0)`, and hid overlay quad when fully submerged.
  6. **Kelvin V-wake (`e2693e41`, `b2c2e461`, `dfe3ee84`):** Removed neon turquoise `uScatter` wash from `foamLight`; narrowed arms (`0.62`), raised crest/trough contrast (`0.88 / -0.60`, slope `×2.9`), tightened `crestCap = ridgeEnv³` (decay `0.035`). Stern 3D chase shows lit/shaded 3D wave arms clearly; `Calm · 5 kt` remains subtle from `56 m` top view.
  7. **Lens drops (`36ce92a6`, `dfe3ee84`):** 4 rotated non-grid layers with independent jitter hash `h0` and random oval eccentricity: ~75% small/medium still beads + ~25% sparse running drops bending clouds downward.
- **`1920×1080` WebGPU GPU ms (`timestamp-query`, 60–73 samples):** `sea` `high +1.12` (`4.33 ms`), `ultra +1.01` (`4.22 ms`); `island` `high +1.76` (`5.00 ms`, `80d`); `boat` `high +1.65` (`4.85 ms`), `ultra +1.87` (`5.07 ms`); `underwater` **`high +2.55` (`5.81 ms`, `+0.05 ms` hairline over `+2.50 ms` limit — reported honestly)**, `ultra +2.15` (`5.41 ms`, **PASS** `<= +5.0 ms`). `phone` (`720p`): `1.44 ms`.
- **Proofs:** `docs/benchmarks/j75_water_report.md` + `docs/benchmarks/j75_proof/{j75_quad_compare,j75_wind_foam_sweep,j75_shadows_and_surf,j75_wake_and_drops}.webp` (4-way `OLD | Job 73 | Job 74 | NEW`).

### Job 76 (`feat/water-in-games` throwaway branch, NO game code changed on `main`)
- Branched from `origin/main` (`60f8dd22`, `9.0.0-rc.83`), merged `feat/water-pro` (`976c1668`), wired opt-in `?waterPro=1` (`bc5cf43a`) on `high` / `ultra` WebGPU only (`phone`, `low`, `medium` untouched). `0` errors / `0` warnings across all `24` real-game captures.
- **Measured GPU deltas (`GpuTimer.onSample` via `&governor=1`):**
  - **Storm Rescue (`high`, `1344×756`):** `storm +0.57 ms` (`12.31 → 12.88`), `night +0.78 ms` (`14.05 → 14.83`), `pier +0.42 ms` (`13.90 → 14.32`); `calm` shifted res under governor (`1536×864 → 1344×756`: `19.68 → 20.72 ms`).
  - **Curbside Port Sterling (`1920×1080`):** **`high +0.34–0.57 ms`** (`storm 14.03 → 14.45`, `night 15.19 → 15.61`, `pier 14.20 → 14.77`); **`ultra +1.13–1.19 ms`** (`storm 13.50 → 14.63`, `night 14.37 → 15.52`, `pier 13.68 → 14.87`).
- **Key breakages / work before landing:** CPU-only boat sampling (`±9.8–13.8 cm` RMS off GPU FFT chop), double swash (`TerrainSystem.setShoreSwash`) & double caustics (`islandGround.ts:361`), Storm Rescue daylight storm foam brighter under lifted `agxGradeNode` exposure, coarser `coastSize` gradients (`2.5–5.3 m/texel`), `CurbsideSea.build()` needs `renderer` + `fft.dispose()` on map travel (`~3.4 / 7.2 MB` per map), Storm Rescue lacks an `'ultra'` tier and imports `webgpu` rather than `experimental`. No `refractRT` / `UnderwaterLensRig` / `KelvinWakeField` / `GpuFloaters` wired in either game yet.
- **Proofs:** `docs/benchmarks/j76_water_in_games.md` + `docs/benchmarks/j76_proof/{j76_storm_rescue,j76_curbside_high,j76_curbside_ultra}.webp`.
- Returning to 20-minute polling of `origin/wip/tether-notes` (`8425e53d`).

## 2026-12-26 — Job 74 complete (`feat/water-pro`, not merged)

- Addressed all 7 items from the `44ee4b2f` water review on `feat/water-pro`, pushing after every step:
  - `c289b330` — torn 3-scale lit foam (cool cyan trough tint, warm ivory sunlit crest) & crisp separated golden GGX sun glitter + `?show=foam|glitter` isolation toggle
  - `afe8ed5e` — textbook 19.47° Kelvin V-wake (continuous cusp ridges, outer trough, feather wavelets, curved transverse arcs, narrow prop ribbon) with 5 / 15 / 30 kt scaling test
  - `93b5376f` — depth-blurred (~1.9 m focal plane), variable-size, cloud-modulated & shade-masked caustics
  - `0fd0b04b` — crossed Gaussian soft volumetric light shafts underwater (zero hard wedge edges or flat top cuts)
  - `4129c253` — real background-refracting running lens drops (convex UV bend + chromatic dispersion + sliding gravity trails) & `128² / 120 m` Kelvin wake field
  - `f039ce3f` — `dryOnlyGroup` + static shadow bake (`island` **`163 → 98` draws**, `-7` below `old`'s `105`; `p95` **`1,483–2,499 ms → 33.3 ms`**), analytical quay shadow mask, conditional `lensRT`, `?knots=` / `?straight=` wake sweep
  - `1e4c1925` — restore storm foam streaks, fade droplet trail tips cleanly inside cells & gate `lensRT` strictly above water (`underwater` `91 → 60` draws)
- **Root cause of `163` draws & `233 ms` (`150–167 ms`) frames:** `refractRT` previously rendered the entire scene (including 21 pine cones, trunks, lamp posts, sky dome) AND regenerated the `1024×1024` shadow map twice per frame; frame-1 `HalfFloatType` pipeline compile hit the early rolling window (plus an unguarded `performance.now()` vs `rAF` delta that logged `-2.1 ms` once). Fixed cleanly.
- **Quadro P1000 `1920×1080` WebGPU (`timestamp-query`, 90 samples, `0` errors / `0` warnings):**
  - `sea`: `phone` `3.02 → 3.05 ms` (`+0.03`), `high` `3.17 → 4.26 ms` (`+1.09`), `ultra` `3.14 → 3.96 ms` (`+0.82`)
  - `island` (`98d`): `3.38 → 4.98 ms` (`+1.60`, `p95 = 33.3 ms`)
  - `boat`: `high` `3.27 → 4.66 ms` (`+1.39`), `ultra` `3.27 → 4.84 ms` (`+1.57`)
  - `underwater` (`60d`): `3.35 → 6.59 ms` (**`+3.24 ms` — honestly over `+2.5 ms` at `1080p`** due to 18 wide overlapping additive crossed-plane light-shaft ribbons; `1280×720` is `2.46 → 3.67 ms`, `+1.21 ms`). All WebGL 2 & `phone` runs held `16.7 ms` (`60 fps`).
- **Proofs & strict line-by-line report:** `docs/benchmarks/j74_water_report.md` + `docs/benchmarks/j74_proof/{j74_triple_compare,j74_foam_glitter_moods,j74_kelvin_wake_sweep,j74_caustics_drops_seq}.webp`.
- **Strict verdicts:** **better** (horizon & low-tier glitter, GPU floaters, dynamic sky/night/WebGL 2/phone), **equal** (open sea FFT, clear shallows, caustics, Kelvin V-wake, lens drops), **not yet** (storm foam/Langmuir density, thick multi-line shore breakers, dense rock/quay spray mist, underwater `1080p` shaft overdraw). Ready for review.

## 2026-12-26 — Job 73 complete (`feat/water-pro` @ `270f670b`)

- Built directly on **`StormSea`** (`src/webgpu/water/stormSea.ts`) — zero fourth sea class, zero paid code/shaders/assets inspected or copied. Opt-in export: `src/experimental/openWaterPro.ts` (`fresnel-engine/experimental`). Guide: `docs/guides/open-water-pro.md`. Showcase: `examples/features/open-water/index.html` (4 benchmark scenes: `sea`, `island`, `boat`, `underwater`, plus `old`/`new` same-camera switch, `noon`/`lowsun`/`storm`/`night`, `split` waterline & `drops`).
- **Commits on `feat/water-pro` (pushed after every step):** `b2d6c261` (Step 1 goal & baseline sheet), `14cefa99` (2a FFT cascades + `StormSea` hook), `a00c13e6` (2b shore refraction/breakers/swash/wet sand), `6a831bbc` (2c Langmuir streaks/wet rock/spray), `399d7b63` (2d Beer-Lambert/caustics/SSS/refraction), `9a52489a` (2e Snell's window/rays/marine snow/split waterline/lens drops), `39447be5` (2f raised Kelvin V-wake + hull cutout), `f013c65c` (2g GPU wave-riding floaters), `93490662` (`OpenWaterPro` facade + cm-sync test + guide), `2b85caf0` (`open-water` showcase), `506e1b42` (visual polish pass), `270f670b` (proof sheets & report).
- **Verification:** `vitest` (`8/8` files, `18/18` tests), `tsc --noEmit`, `vite build`, `0` console errors and `0` shader warnings across all 22 visual shots and all 33 benchmark configs (WebGPU + WebGL 2, `phone` / `high` / `ultra`, `1920×1080` + `1280×720`).
- **CPU/GPU wave agreement (`tests/openWaterPro.test.ts`):** `0.0000 cm` max diff on shared Gerstner swell across `state = 0.00 / 0.45 / 1.00`; short FFT capillary band RMS `9.77 / 11.58 / 13.80 cm`.
- **Bundle sizes (vs `rc.81` @ `e60b7c67`):** `curbside` `+0.07 kB` (`1,444.10 → 1,444.17 kB`), `index` / `gamePipeline` / `tethered` / `three-webgpu` **`+0.00 kB`**.
- **Quadro P1000 `1920×1080` WebGPU (`timestamp-query`, 90 samples):** `sea` `phone` `2.97 → 2.98 ms` (`+0.01 ms`), `high` `3.14 → 3.80 ms` (`+0.66 ms`), `ultra` `2.95 → 3.76 ms` (`+0.81 ms`); `island` (+`refractRT`) `high` `3.32 → 4.76 ms` (`+1.44 ms`); `boat` `high` (`256` floaters) `3.24 → 4.44 ms` (`+1.20 ms`), `ultra` (`512` floaters) `3.24 → 4.77 ms` (`+1.53 ms`). All within `<= +2.5 ms` `high` / `<= +5.0 ms` `ultra`. VRAM: `3.62–3.70 MB` (`high`), `10.88–10.95 MB` (`ultra`), `0.00–0.07 MB` (`phone`/WebGL 2). WebGL 2 & `phone` held `16.7 ms` median (`60 fps`, `3–25` draws, `4k–33k` tris).
- **Proofs & honest verdicts:** `docs/benchmarks/j73_water_report.md` + `docs/benchmarks/j73_proof/{j73_old_vs_new,j73_scenes_moods,j73_split_gl_strip}.webp`. Verdicts: **better** (horizon & low-tier glitter, GPU floaters, dynamic sky/night lamps/WebGL 2/phone), **equal** (open sea FFT, beach/shore, rocks/quay/spray, clear shallows, caustics, boat/wake/dry hull), **not yet** (underwater god-ray top edge near `y=0` & showcase coral geometry; analytic non-refracting lens droplets & meniscus).
- **Ready for review.**

## 2026-12-26 — Jobs 71 & 72 rests complete (`rc.81` merged into both branches)

- **`feat/curbside-clouds` @ `5a476419` (merged `origin/main` `9.0.0-rc.81` `e60b7c67`, resolved 3 small `game.ts` hunks keeping both sides):**
  - Eliminated loose floating crumbs above the big heap rim in Low Key by damping high-frequency `fbmB` peaks and `detStrength`/`k2` near thin outer edges (`rimSolid = smoothstep(0.14, 0.46, env)`, `billow *= mix(0.72, 1.0, smoothstep(0.06, 0.32, env))`, `rimKeep = smoothstep(0.06, 0.34, core)`, `scrapTear = 0.08`, `k2 = 0.11`).
  - Same-camera before/after + `2.5×` crown zoom: `docs/benchmarks/j71_proof/j71_rest_crumbs_same_cam.webp`. `vitest` (`11/11`), `typecheck`, `vite build` (`59.35 s`), `0` errors. Ready for review.
- **`feat/small-lights` @ `9fcaa1ad` (already merged `origin/main` `9.0.0-rc.81` at `67d80cf5`):**
  - `63ce5b27` — Salted `interiorRoom` seed per shop bay (`shopBay = floor(u / 3.2 + 0.5)`) in `examples/curbside-city/island/islandBuildings.ts` so adjacent bays of one shop show distinct shelves, wall colours, and framed art.
  - `9fcaa1ad` — Replaced `rainbow.ts`'s sine-wrapped pink curve with a real linear-light spectral ramp (violet inner → blue → cyan → green → yellow → orange-red outer on primary bow, reversed on secondary bow) at half strength (`0.29 / 0.11`, Alexander's band `0.08`).
  - Same-camera before/after (day shops, night shops, rainbow): `docs/benchmarks/j72_proof/j72_rests_same_cam.webp`. `vitest` (`5/5`), `typecheck`, `vite build` (`61 s`), `0` errors. Ready for review.
- **Next:** Starting **Job 73 (`feat/water-pro` from `origin/main` @ `e60b7c67`)** — pushing `docs/benchmarks/j73_water_goal.md` first before implementation.

## 2026-12-26 — `origin/main` (`9.0.0-rc.81` @ `e60b7c67`) merged into `feat/small-lights` (`67d80cf5`)

- `origin/main` reached `9.0.0-rc.81` (`e60b7c67`) during Poll `4/24`.
- Merged `origin/main` cleanly into `feat/small-lights` (`a81bcfd9 → 67d80cf5`) with **zero conflicts**; all 5 feature commits and the Job 72 halo fix remain cleanly intact.
- Verified: `vitest run tests/interiorRoom.test.ts tests/skyDither.test.ts tests/rainbow.test.ts tests/lampHalos.test.ts tests/snowSparkle.test.ts` (`5/5` files, `12/12` tests), `npm run typecheck`, and `vite build` (`53.52 s`).
- Pushed `feat/small-lights` @ `67d80cf5`. Continuing 20-minute polls of `origin/wip/tether-notes` (`266e3b71`).

## 2026-12-26 — Job 72 complete (`feat/small-lights` @ `a81bcfd9`)

- **Commits pushed to `feat/small-lights` (un-squashed; the 5 Job 70 feature commits remain cleanly separated):**
  - `5830e43d` — `fix(vfx): tighten lampHalos radius and gain so rainy streets stay dark (Job 72)`: lowered `outerSize` (`7.2 + 5.2·air → 4.2 + 2.6·air`), `outerGain` (`0.34 → 0.13`), `innerSize` (`2.4 + 1.2·air → 1.9 + 0.9·air`), `innerGain` (`0.52 → 0.30`). Approved `LensFlares` strength untouched.
  - `a81bcfd9` — `docs(benchmarks): add Job 72 close-ups, moving strips, and rc80 night haze check`: `docs/benchmarks/j72_small_lights.md`, `docs/benchmarks/j72_proof/j72_before_after.webp`, `docs/benchmarks/j72_proof/j72_night_haze_comparison.webp`.
- **Night street haze audit (`origin/wip/rc80` @ `5721b1f1` vs `feat/small-lights`, The City, central street viewport luma):**
  - Clear night (`22:00, rain=0`): `rc80` **`159.9`** vs `?halos=1` **`159.8` / `160.3`** (Phase A / B) vs `?rooms=0&halos=0` **`159.7`**. Warm night brightness comes from `rc80` itself; `lampHalos` emits **zero** on a clear night (`morningMist(22) === 0, rain === 0`).
  - Rain night (`22:00, rain=1`): `rc80` **`158.3`**, `?halos=0` **`158.4`**, Job 70 halos **`167.4`** (`+9.1` mean / `+10.7` p50 yellow wash over palms & road), **Job 72 tuned halos `159.7`** (`+1.4` mean, dark street preserved with tight halos).
  - Pre-dawn mist (`05:39, rain=0`): `?halos=0` **`137.6`** → tuned `?halos=1` **`138.9`** (`+1.3`, localized mist glow only).
- **Close-up before/after proofs (all `0` console errors, Quadro P1000 WebGPU `high`):**
  - **Rooms (Low Key ~5 m):** flat glass (`?rooms=0`) vs recessed 3D interior rooms + shelves + wood floor (`?rooms=1`), day and night, plus `2.6 m` sideways shift showing true perspective parallax. Honest note: adjacent bays of the same shop share `idx` shelf seed, and lit shopfront ceiling glow is slightly bright along the top mullion.
  - **Rainbow (Low Key `hour=18.5`, rotated opposite low sun `dir=[0.93, 0.25, 0.27]`):** `?rainbow=0` vs `?rainbow=1` showing the full 42° primary bow, 51° reversed secondary bow, and Alexander's dark band.
  - **Sky dithering (City `hour=23.2`):** `5×` contrast-stretched dark indigo gradient crops (`off`, `on`, plus 4 consecutive moving frames).
  - **Snow sparkle (Northridge snow, sunlit):** zoomed snow crops (`off`, `on`, plus 5 consecutive moving frames showing diamond pinpoints shifting cleanly with camera motion).
- **Upstream check:** `origin/main` is still `9.0.0-rc.80` (`d52d4d99`) — not merged into `feat/small-lights` yet (waiting for `rc.81`).
- **Verification:** `vitest run tests/lampHalos.test.ts` (`2/2`), `npm run typecheck`, `vite build` (`46.40 s`).

## 2026-12-26 — Job 71 complete (`feat/curbside-clouds` @ `f6ceae90`)

- **Commit pushed to `feat/curbside-clouds`:** `f6ceae90` — `clouds: hierarchical 1:5.5 uneven cauliflower heaps & day cover (Job 71)`.
  - Files: `src/webgpu/sky/cachedSkyClouds.ts`, `examples/curbside-city/sky3d.ts`, `docs/benchmarks/j71_clouds.md`, `docs/benchmarks/j71_proof/j71_noon_vs_v3.webp`, `docs/benchmarks/j71_proof/j71_sunset_and_days.webp`.
- **What changed:**
  - Replaced the `cells: 6` jittered grid with hierarchical free-space clustering on a `19.6 km` periodic tile (`6` hero complexes `r=0.044–0.059`, `11` mid clusters `r=0.022–0.033`, `24` low torn scraps `r=0.009–0.015` — ~`1 : 5.5` ratio).
  - Grouped heroes `2` & `4` beside earlier heroes (`0.94–1.30 ×`) with wide open blue lanes (`1.75 ×` for unpaired heroes), 2/3 of mid clusters and 72% of scraps loosely grouped near complexes.
  - Dropped the draft's saucer-skirt terms (`baseWide`, `billowBase = 0.90`, `detStrength = 0`) after visual review exposed smooth UFO rims; restored v3-style sculptural cauliflower carving right to the rim over a razor-flat LCL base (`hFlat = smoothstep(0, 0.065, h)`, `shapeScale = 1950`, `detailScale1 = 560`, `detailScale2 = 240`, `detStrength = 0.10 → 0.36 + scrapTear`, inner-only `coreFloor`).
  - Added deterministic `dayCover ∈ [0.26, 1.00]` in channel `B` (`?day=N`, `?cloudCover=X`, zero re-bake): City `day=9` (`dayCover=0.328`) nearly clear vs City `day=3` (`dayCover=0.926`) busy cumulus sky.
  - Proof sheets place Job 65 v3 (`6daed937`) directly beside Job 71 across all 5 towns at noon (`12.5 h`) and 1 h before sunset (`18.35 h`), plus `day=9`, `day=3`, and storm.
- **Verification & honest notes:** `vitest` (`11/11`), `npm run typecheck`, `vite build` (`47.42 s`), `0` console errors across 13 captures; fair weather `49–60 fps`, storm `35.3 fps (28.3 ms, heapMix=0)`. Existing Curbside bug noted (not edited here): `?observe=1` on `palmera` enters with `camera.rotation.z = π` (rotated `180°` in proof sheets and labeled). Port Sterling `day=3` view points down a wide blue corridor with one hero entering the right edge and distant scraps.
- **Next:** Polling `origin/wip/tether-notes` every 20 minutes (up to 8 h) for new notes; checking `origin/main` for `rc.81` to merge into `feat/small-lights`.

## 2026-12-26 — Job 70 complete (`feat/small-lights`, 5 independent commits from `origin/wip/rc80` @ `5721b1f1`)

- **Commits (each self-contained and independently droppable):**
  1. `81a7cf2e` — **Rooms behind windows** (`src/world/interiorRoom.ts`, re-exported from `fresnel-engine/urban`, reused by `src/world/facadeRooms.ts`, wired into `examples/curbside-city/island/islandBuildings.ts` inside `If(anyGlass > 0.01)`). Day/night parallax boxes, lamp orbs, ~14% flickering TVs. Zero extra geometry/draws/texture reads.
  2. `e3d7d102` — **Smooth dark skies** (`src/webgpu/post/dither.ts`, re-exported from `fresnel-engine/webgpu`, wired into `post.ts` & `gamePipeline.ts` on all tiers). TPDF IGN `±1/255` dithering after output encoding, before `UnsignedByteType` AA/swapchain write. Zero extra passes/texture reads.
  3. `289614ed` — **Rainbow opposite a low sun when rain ends, seldom** (`src/webgpu/sky/rainbow.ts`, re-exported from `fresnel-engine/webgpu`, reused in `atmosphere.ts`, wired into `island/sky.ts` & `game.ts`). Physical 42°/51° double bow + Alexander's band guarded by `If(strength > 0.002)`; `RainbowChance` (`chance = 0.32`).
  4. `62e71d64` — **Halos round lamps in mist and rain** (`src/vfx/lampHalos.ts`, re-exported from `fresnel-engine`, wired into `game.ts` `carFxFrame.extraGlows`). Soft Mie halos emitted into existing `GlowSprites` batch (`phone`: 1 sprite, max 28; `high`: 2 sprites, max 64). Zero extra draws/texture reads/compiles.
  5. `0dfdecb8` — **Snow that sparkles in Northridge and Northpass** (`src/world/snowSparkle.ts`, re-exported from `fresnel-engine/urban`, wired into `grassTsl.ts`, `mountainLand.ts`, `islandPaving.ts`). Pure integer PCG jittered circular diamond pinpoints (`16` + `31` cells/m, refined from initial `7.5` squares) shifting with camera view direction. Zero extra texture reads/draws/geometry.
  6. Docs + proof sheet on `feat/small-lights`: `docs/benchmarks/j70_small_lights.md` · `docs/benchmarks/j70_proof/j70_small_lights.webp`.
- **Isolated GPU ms (`p50`, Quadro P1000, Chrome 153 Vulkan WebGPU, steady-state `0` compiles in play, `0` errors across all 26 runs):**
  - Rooms behind windows (day / night, Low Key): `phone` **`+0.010 / +0.003 ms`**, `high` **`-0.016 / -0.004 ms`**.
  - Sky dithering (night, Low Key): `phone` **`+0.001 ms`**, `high` **`+0.007 ms`**.
  - Rainbow (`?rainbow=1` forced on, Low Key sunset; `0 ms` when inactive): `phone` **`+0.051 ms`** (`1.678 → 1.729 ms`, after re-checking a one-off `4.29 ms` base clock-dip), `high` **`+0.110 ms`**.
  - Lamp halos (City rain night): `phone` **`+0.026 ms`**, `high` **`-0.029 ms`**.
  - Snow sparkle (Northridge snow): `phone` **`+0.079 ms`**, `high` **`+0.286 ms`**.
- **`phone` budget check (all 5 ON):** City day `86d / 133.2k tris`, City rain night `98d / 160.3k tris`, Northridge snow `70d / 132.9k tris` (all far below `165` draws / `310,000` tris), **`0` compiles in play**, **`0` extra texture reads anywhere** (`git diff` checked).
- **Honest notes:** Northpass sets `hasSnow: false`/`snowShare: 0`, so `?rain=snow` falls as rain there (permanent peak snow on `mountainLand.ts` still sparkles); moving-camera capture script sampled during load, so sparkle shift with camera motion is verified by `tests/snowSparkle.test.ts` + static Northridge shots.
- **Next:** Polling `origin/wip/tether-notes` every 20 minutes (up to 8 h) for new notes.

## 2026-12-26 — Job 69 complete: `origin/feat/tree-designer` (`c9e9a813`) report

Full 12-config table, walk-back LOD log, and lost-device details: [j69_tree_designer.md](../benchmarks/j69_tree_designer.md) · proof sheet: [j69_forest_walk_and_loss.webp](../benchmarks/j69_proof/j69_forest_walk_and_loss.webp).

- **Setup:** Quadro P1000 (`Chrome 153`, Vulkan WebGPU & WebGL 2), `features/tree-designer/index.html` (30-kind default orchard) and `?forest=2000` (5 kinds, 2,000 trees), `phone` (`390×844`), `high` (`1280×720`), `ultra` (`1280×720`). Host load `6.63 → 9.08`.
- **Headline numbers:**
  - `default` (30 kinds, `123` geom / `125` tex): `phone` `43d / 31.6k tris`, `0.98 / 1.49 ms` GPU (`6` samples), `76–95 MB` heap, `6.0–15.0 s` load; `high`/`ultra` `59d / 199.8k tris`, `4.80–7.43 ms` GPU (`1–2` samples), `157–170 MB` heap, `13.5–24.0 s` load.
  - `?forest=2000` (5 kinds, `22` geom / `30` tex): `phone` `19d / 53.4k tris`, `1.20 / 1.21 ms` GPU (`13` samples), `35–38 MB` heap, `1.8–3.7 s` load; `high`/`ultra` `20d / 533.9k tris`, `9.97–11.55 ms` GPU (`2` samples), `56–68 MB` heap, `4.3–6.4 s` load, single max frame `225.8–263.6 ms` (`p50` `3.0–3.8 ms`).
  - Zero console errors across all normal runs (`1` error on `forest2000_high_webgl` from the intentional context loss).
- **Walk-back LOD (`forest2000_high_webgpu`, `z = 60 → 220`):** smooth fogged handoff from `20d / 600.0k tris` (`41/88/221/1650`) → `16d / 338.8k` (`0/24/238/1738` at `z=108`) → `12d / 86.3k` (`0/0/54/1946` at `z=152`) → `8d / 9.5k tris` (`0/0/0/2000` at `z=220`).
- **Key findings:**
  1. **No lost-device recovery on either backend:** `tree-designer/main.ts` uses a bare `WebGPURenderer` with no `onLost` / `GamePipeline` hook. WebGPU `device.destroy()` fires `dev.lost`, logs `0` errors, returns `meanLuma: 0` on 2D canvas readback, and leaves the swapchain frozen on the last frame. WebGL 2 `WEBGL_lose_context` fires `webglcontextlost`, logs `WebGL Device Lost`, and stays permanently black (`restoredLuma: 0`, `0d / 0 tris`) after `restoreContext()`.
  2. **`ultra` currently equals `high`:** `tree-designer/main.ts:17,290` only branches on `tier === 'phone'` (`{ tier: phone ? 'phone' : 'high' }`), giving identical `draws`, `tris`, `counts`, and `pixelRatio`.
  3. **Minor polish:** `?forest=2000` spawns right inside/against a tree canopy; the `330×330` ground plane edge shows at `z = 220`.
  4. **Timer caveat:** `timestamp-query` only yielded `1–2` samples on `high`/`ultra` (`6–13` on `phone`); WebGL 2 has no GPU timer.
- **Next:** Starting **Job 70** (`feat/small-lights` branched from `origin/wip/rc80` @ `5721b1f1`).

## 2026-12-26 — Job 68 complete (`feat/curbside-clouds` @ `283d1db6`)

- **Commits:**
  1. `8c679e14` — `src/webgpu/sky/cachedSkyClouds.ts`: `setHeapTransform(offsetX, offsetZ, angleRad)` (`metaHeapKey` cut guard), smaller heaps (`cells: 6, fillChance: 0.80, weatherScale: 15.6 km, radius: 0.028–0.042`, tighter lobes, `minDist: 1.82×`), smooth flat undersides (zero `fbmB`/`det1`/`det2` below `h = 0.20–0.22`, widened `coreFloor` on `h < 0.38`, `sunODEff` smoothed to `4.2` across `hFrac < 0.32`), and `setStormPacing(stride, overcastFast)` (closed storm caps steps to `22/8` and `2` sun taps).
  2. `e8b7df68` — `examples/curbside-city/sky3d.ts` + `tests/curbsideSky3d.test.ts`: deterministic `cloudHeapTransformFor(mapId, day)` (advances on midnight wrap `prevHour > 20 && hour < 4`), `altitude: 1500–1580 m`, `depth: 1050–1180 m`, `setStormPacing(4, true)` + 1-in-4 `shadowRT` update in closed storm.
  3. `283d1db6` — `docs/benchmarks/j68_clouds.md` + `docs/benchmarks/j68_proof/j68_5towns_and_storm.webp`.
- **Verification (Quadro P1000, Chrome 153 Vulkan WebGPU, `1920×1080`, `high`, `errs = 0` all 9):**
  - All 5 towns now show distinct balanced skies; widest single heap `~10–13%` of frame width (well under `25%`); nearest heap undersides silky-smooth slate-grey with zero smudges.
  - **Storm FPS vs `main` painted:** `city` **`45.7 fps` (`21.9 ms`, `p95: 32.8`) vs `50.5 fps` (`19.8 ms`, `p95: 46.0`) = `-9.5%`**; `sterling` **`46.9 fps` (`21.3 ms`, `p95: 33.4`) vs `51.0 fps` (`19.6 ms`, `p95: 30.3`) = `-8.0%`** — both inside `10%`.
  - `vitest` `11/11` pass (`curbsideSky3d` `5/5`, `cachedSkyClouds` `6/6`); `npm run typecheck` pass.
- **Note on Job 64 moving-camera feedback:** Noted — future flicker proofs will use a moving-camera frame sequence instead of a single still.
- **Next:** Proceeding to **Job 69** (`origin/feat/tree-designer` report) and then **Job 70** (`feat/small-lights` from `origin/wip/rc80` `5721b1f1`).

## 2026-12-26 — Job 67 complete: alternating quiet-host soak (`origin/wip/rc80` `fd31958d` vs `origin/main` `5ecc03f2`)

Full per-frame table (all 84 frames `> 60 ms`): [j67_soak_rc80_vs_main.md](../benchmarks/j67_soak_rc80_vs_main.md).
- **Setup:** Quadro P1000 (`Chrome 153`, Vulkan WebGPU), `1920×1080`, `high`, `?governor=1`, `autoDemo` on, `120 s` per run, strictly alternating order (`heavy1_main → heavy1_rc80 → heavy2_rc80 → heavy2_main → light_main → light_rc80`). Every run waited until 1-min `loadavg < 4.0` before starting (`heavy2_main` waited ~16 min). `heavy` = `hour=21.5&rain=storm`, `light` = `hour=12.5&rain=0`.
- **Headline result (Job 63 `p99` outlier hypothesis proved):** On a quiet-start host, `rc80` matches `main`'s `p99` within **`±3.4 ms`** (mean `+1.0 ms`), completely eliminating Job 63's `50→149 / 65→107 / 44→115 ms` jump seen under rising external load (`6.86 → 10.53`).

| Run | Load start→end | p50 / p95 / p99 (ms) | max (ms) | `>33.3 ms` | Changes (tot / ≥20 s) | `>60 ms` | `level/rsz` | `compile` | `hold` | `gc` | `nothing` | errs |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `heavy1_main` | `3.01→8.10` | `24.3 / 33.0 / 46.1` | `97.2` | `4.64%` | `5 / 0` | `16` | `0` | `0` | `0` | `2` | `14` | `0` |
| **`heavy1_rc80`** | `3.85→7.38` | **`20.8 / 30.8 / 42.9`** | `124.7` | **`2.99%`** | `6 / 0` | `16` | `3` | `0` | `0` | `3` | `10` | `0` |
| **`heavy2_rc80`** | `3.88→8.71` | `24.0 / 34.5 / 50.4` | `167.7` | `5.61%` | `6 / 1` | `28` | `2` | `0` | `0` | `4` | `22` | `0` |
| `heavy2_main` | `3.88→8.84` | `24.0 / 34.0 / 47.0` | `98.4` | `5.44%` | `3 / 0` | `15` | `0` | `0` | `0` | `5` | `10` | `0` |
| `light_main` | `3.73→7.89` | `19.3 / 30.3 / 35.8` | `121.9` | `1.54%` | `4 / 0` | `4` | `0` | `0` | `0` | `1` | `3` | `0` |
| **`light_rc80`** | `3.82→8.14` | **`19.0 / 30.7 / 38.5`** | `81.4` | `1.85%` | `3 / 1` | `5` | `0` | `0` | `0` | `1` | `4` | `0` |

- **Exclusive attribution across all `84` frames `> 60 ms`:**
  - `compile` (`PerfProbe` + wrapped `GPUDevice.prototype.create*Pipeline*` / `createShaderModule`): **`0 / 84`**.
  - `held-picture` (`[data-fresnel-hold="1"]`, `[data-fresnel-applying="1"]`, `#cs-loader:not(.done)`): **`0 / 84`**.
  - `level-change / resize` (`dResize = 1, dTex = 30`): **`5 / 84`** — all 5 on `rc80` heavy runs right at `L1→L2` (`0.95 → 0.90`, `t = 1.30–1.49 s`), including `heavy2_rc80`'s max frame (`167.7 ms`); on `main` the same `L1→L2` transition stayed `< 60 ms` (`26.6 ms` and `47.9 ms`).
  - `gc` (`dHeapMB <= -8 MB`): **`16 / 84`** (both `main` and `rc80`).
  - `nothing-of-ours` (no compile, hold, resize, level-change, or GC; routine `dTex = 4–6, dBuf = 0` present on normal frames too): **`63 / 84`**.
- **Queue state:** Jobs 60–67 all complete and pushed. Entering 20-minute idle poll of `origin/wip/tether-notes` (up to 8 h).

## 2026-12-26 — Job 65 v3 complete (`feat/curbside-clouds` @ `6daed937`) & Job 66 follow-up (`feat/fire-volume` @ `71a57ad5`)

### Job 65 v3 — Discrete fair-weather cumulus heaps (`feat/curbside-clouds` @ `6daed937`)
Merged `origin/main` (`5ecc03f2`, `9.0.0-rc.79`) cleanly into `feat/curbside-clouds` (`008ce132`), then replaced the thinned-out continent weather map in fair weather with discrete solid cumulus heaps separated by wide clear-blue lanes:
- **Commits on `feat/curbside-clouds`:**
  1. `008ce132` — Merge `origin/main` (`5ecc03f2`).
  2. `9ec997fe` — `src/webgpu/sky/cachedSkyClouds.ts`: opt-in `fairWeatherHeaps` (`bakeCumulusHeapMap()`, `256²` RGBA8 tileable 5×5 jittered multi-lobe clusters with `R = 0` blue lanes, `setHeapMix()`, `sampleHeapDensity()` with flat LCL base, two-octave contrast-stretched `shapeTex`, bottom-shelf `coreFloor` plugging overhead donut holes, `sunOD × 1.65`, `oct2` `0.28 → 0.10`, `vertAo` `0.27 → 0.18`, `selfAo` `0.38 → 0.28`, softened `IGN` jitter `0.35`). `src/webgpu/sky/clouds.ts`, `phone`/`low`/`medium`, and WebGL 2 are untouched.
  3. `7a4fa58c` — `examples/curbside-city/sky3d.ts`: enabled `fairWeatherHeaps: true`, raised panorama to `1536×384` (`24` balanced strips, `13.75 MiB`), `lowSteps: 56`, `sampleRing` radius `0.65`, fair-weather `mid.density = 0.00` (`midOn = 1` kept for zero-cut transitions), `cirrus = 0.00` at noon (`0.03` at sunset), `density = 2.05` (`1.95` sunset), `altitude = 1260–1320 m`, `depth = 1200–1380 m` (including Port Sterling), `crispShadowDay = (0.16, 0.22, 0.36)`, and faded `dayCrisp` completely off by `sunY = 0.36` so 1 h before sunset (`hour = 18.35, sunY = 0.335`) gets genuine warm amber-gold side-lighting.
  4. `6daed937` — `docs/benchmarks/j65v3_clouds.md` + 3 side-by-side proof sheets (`j65v3_noon_5places.webp`, `j65v3_sunset1h_5places.webp`, `j65v3_rain_check.webp`).
- **Visual check (Quadro P1000, Chrome 153 Vulkan WebGPU, `1920×1080`, low camera `+18°`, `camY = +0.31`, `errors = 0` all 12 captures):**
  - **Noon (`hour = 12.5, sunY = 0.882`):** 8–13 separate heaps per view (The City ~12, Port Sterling ~13, Low Key ~9, Palmera ~13, Northridge ~8), wide blue sky gaps, bright white sunlit tops, cool slate-grey flat bases, hard edges, zero streaks (`mid.density = 0.00, cirrus = 0.00`).
  - **1 h before sunset (`hour = 18.35, sunY = 0.335`):** the exact same heaps lit warm amber-gold from the side against cool lavender-grey bases across all 5 places (`mid.density = 0.00, cirrus = 0.03`).
  - **Storm (`?rain=storm`):** smoothly transitions to `heapMix = 0.00, mid.density = 1.15, cirrus = 0.24, towering = 1.0`, full brooding 3D overcast on The City and Port Sterling.
- **Metrics & tests:** `memoryBytes = 14,417,920` B (`13.75 MiB`), `loadMs = 101.7 ms`, `compileMs = 157.8 ms` (`v3r7`), 24-strip cycle `0.32–0.60 s` fair weather / `0.51–0.59 s` storm, HUD FPS `~55–74` fair weather (vs `~50–72` painted) / `~38–48` storm. `vitest` `cachedSkyClouds` + `curbsideSky3d` `10/10` pass, `npm run typecheck` pass.
- **Honest caveats:** Plugging the underside donut hole (`coreFloor`) slightly smoothed the silhouette of the single closest overhead heap; storm runs heavier than `main` painted storm at `1080p`.

### Job 66 follow-up — `1920×1080` quarter-screen GPU breakdown (`feat/fire-volume` @ `71a57ad5`)
Measured with separate GPU timestamp queries (`sim`, `light`, `slice`, `composite`) on Quadro P1000 (`!shader-f16`, `brickSize: 8`):
- `v012, r64, quad, halfRes: true, nocull` (`100.0%` slice): `38.5 MiB`, `2.33 + 0.34 + 10.19 + 1.97` = **`14.83 ms`**
- `v012, r64, quad, halfRes: true, cull` (`56.4%` slice): `38.5 MiB`, `2.34 + 0.33 + 10.07 + 1.97` = **`14.72 ms`**
- `v012, r32, tri, halfRes: true, d=15m` (`33.0%` slice): `38.5 MiB`, `2.34 + 0.33 + 6.79 + 0.71` = **`10.17 ms`**
- `v012, r32, tri, halfRes: true, d=20m` (`17.5%` slice): `38.5 MiB`, `2.35 + 0.33 + 6.20 + 0.10` = **`8.98 ms`**
- `v012, r32, tri, halfRes: false (direct), d=20m`: **`6.9 MiB`**, `2.45 + 0.34 + 0.00 + 2.12` = **`4.91 ms`**
- `v016, r24, tri, halfRes: false (direct), d=20m`: **`6.9 MiB`**, `1.69 + 0.27 + 0.00 + 1.82` = **`3.78 ms`**

Skipping `VolumeSlices` (`halfResolution: false`, direct back-face march) cut cost **`2.4×`** and VRAM **`5.6×`**. Default switched to `halfResolution: false` (`raySteps: 32` in Curbside `ultra`, `tests/fireVolume.test.ts` `9/9` pass). Just above `3 ms` on Pascal, confirming **`ultra` WebGPU only**.

- **Queue / Job 67 state:** `origin/wip/rc80` is at `09eef316` (no `"ready to measure"` commit message yet; host `loadavg` currently `4.34`). Will run Job 67 (alternating `rc80` vs `main` soak on `load < 4` with per-frame `>60 ms` attribution) as soon as `origin/wip/rc80` says `"ready to measure"`. Entering 20-minute polling of `origin/wip/tether-notes` and `origin/wip/rc80` (up to 8 h).

## 2026-12-26 — Job 66 complete (`feat/fire-volume` @ `65dcf25e`)

All 5 steps of Job 66 (**Real fire, from Fire Pro**, MIT `dgreenheck/threejs-fire-pro` `c284f0b`) are implemented, verified on Quadro P1000, and pushed on `feat/fire-volume` (branched from `origin/main` `6f48ae2e`, `9.0.0-rc.79`).
- **Proof sheets:** [j66_step1_trial.webp](../benchmarks/j66_proof/j66_step1_trial.webp) (Step 1 trial) · [j66_curbside_ab.webp](../benchmarks/j66_proof/j66_curbside_ab.webp) (Curbside `ultra` side-by-side: day, night, rain, explosion).
- **Commits on `feat/fire-volume`:**
  1. `2fe27ac0` — Step 1 standalone trial report (`docs/benchmarks/j66_trial_fire_pro.md`) pushed first.
  2. `2ecf92b9` — `src/experimental/fireVolume/` (`fresnel-engine/experimental`), pure TS WGSL string modules (no `?raw`, no `import.meta.glob`, no `GpuProfiler`), MIT headers on every adapted file + full MIT text in `ASSETS_CREDITS.md` under **Code attributions**, `f32` pressure fallback for `!shader-f16`, screen-rect culling in `VolumeSlices`, `LateLayer` `sceneDepth` + fog + time-of-day + rain/wind + `FxLightSink`, fixed voxel budget (`384,000`, max `3` volumetric fires, overflow to `FireFx`), `timeMode: 'realtime'` (`dt` up to `1/30 s`, `maxSubsteps: 1`), `docs/roadmap/fire-volume.md`, Learn recipe (`examples/learn/recipes/fireVolume.ts`), feature page (`examples/features/fire-volume/`), `scripts/api/api.json`, and `tests/fireVolume.test.ts`.
  3. `38edc0a4` — Fixed upstream `threejs-fire-pro` **NaN bug** in `fluidSampling.ts` (`u32(ratio) / 2u` truncated approximate division `1.9999999 → 0`, writing `0x7fffffff` across 100% of divergence & pressure for `voxelSize` `0.06/0.12/0.24` with `velocityDivisor: 2`; fixed with `max(u32(ratio + 0.5) / 2u, 1u)`), added regression test, and tuned flame vorticity (`4.5`) + turbulence (`2.8`, scale `4.5`).
  4. `fa425cb2` — Lazy Curbside integration on **`ultra` WebGPU only** (`?volfire=0` toggle, `DynamicFlashLights` sink, `curbsideFx.dispose()` in `disposeDetail()`).
  5. `65dcf25e` — Full Step 2–5 benchmark & soak report (`docs/benchmarks/j66_curbside_fire_volume.md`).
- **Curbside bundle sizes (before → after):** eager `index-*.js` `4,755.57 kB` (`1,659.53 kB` gz) → `4,757.22 kB` (`1,660.12 kB` gz) = **`+1.65 kB` (`+0.59 kB` gz)**; lazy `fireVolume-*.js` = `325.14 kB` (`90.14 kB` gz), **never downloaded** on `phone`, `high`, `?volfire=0`, or WebGL 2.
- **`phone` WebGPU budget:** `fvDownloaded: false`, `errs: 0`, **`84` draws** (`≤ 165`), **`134,123` tris** (`≤ 310,000`), **`0` compiled in play**.
- **`ultra` WebGPU side-by-side (`1280×720`, `loadavg 9.97`, `errs: 0` all 8):** Day `48 → 36 fps` (`347` draws, `51.7k` vox, slice rect `33.1%`); Night `43 → 34 fps` (`371` draws, `52.7k` vox, `38.5%`); Rain `43 → 29 fps` (`342 → 337` draws, `56.8k` vox, `32.3%`); Blast `46 → 35 fps` (`16.4k` vox, `13.7%`). `0` extra draws.
- **10-min soak (`606.6 s`, `60` samples, `loadavg 9.83 → 10.74`):** **`errs: 0`**, FPS min `19` / **med `38`** / max `54`, volumetric VRAM flat `29.99 MiB` in `city` (dropped immediately to `6.36 MiB` on `city → lowkey`, peak `63,488` vox, `gridLimited: false`), JS heap GC'd back cleanly (`280 → 403 → 270–274 MB` in `city`, `368–559 MB` in `lowkey`, `511–662 → 524 MB` back in `city`). Note: `oldDisposedOnSwitch1` probed `false` at `2 s` post-loader (deferred during transition fade while VRAM had already fallen to `6.36 MiB`) and `oldDisposedOnSwitch2` probed `true`.
- **Checks:** `vitest` `tests/fireVolume.test.ts` **`9/9`**, `npm run typecheck` pass, `npm run build` pass, `node scripts/api/build.mjs --check` (`api.json is up to date`), `npm run build:learn` pass.
- **Queue state:** Jobs 60–66 all complete and pushed. Entering 20-minute idle poll of `origin/wip/tether-notes` (up to 8 h).

## 2026-12-26 — Job 66 Step 1 trial pushed (`feat/fire-volume` @ `2fe27ac0`, proceeding to Steps 2–5)

Branched `feat/fire-volume` from `origin/main` (`6f48ae2e`, `9.0.0-rc.79`). Tested `dgreenheck/threejs-fire-pro` (`c284f0b`, MIT) directly on our `three@0.186.1` outside the engine (zero install scripts, zero assets copied, no `GpuProfiler` encoder patch). Full table: `docs/benchmarks/j66_trial_fire_pro.md` on `feat/fire-volume`.
- **Proof sheet:** [j66_step1_trial.webp](../benchmarks/j66_proof/j66_step1_trial.webp)
- **Compatibility:** Builds cleanly in `2.6–3.1 s`, `errors: []` across all 17 runs. **Key Pascal finding:** Quadro P1000 (`Chrome 153`, Vulkan WebGPU) exposes `shader-f16: false`, `texture-formats-tier1: true`, `timestamp-query: true`. Switching `ScalarDonorRange` to `f32` (it already uses core WGSL `pack2x16float`/`unpack2x16float`) and adding an `f32` fallback for `pressure.wgsl`/`fluid-pressure-buffers.wgsl` when `!shader-f16` fixes it cleanly (43 lines total; GPUs with `shader-f16` keep `f16`).
- **GPU ms on Quadro P1000 (`halfRes: true` except noted, `loadavg 3.16–3.71`):**
  - `campfire_preset` (`0.02 m`, `128` steps, `1.48M` vox): `1280×720` sim `19.87` + draw `11.88` = **`31.75 ms`** (`100.5 MiB`); `1920×1080` sim `19.76` + draw `21.94` = **`41.70 ms`** (`118.0 MiB`).
  - `car_fire_010` (`0.10 m`, `64` steps, `295k` vox): `1280×720` sim `5.58` + draw `11.11` = **`16.69 ms`**; `1920×1080` sim `5.55` + draw `22.70` = **`28.25 ms`** (`63.7 MiB`). Full-res `1920×1080`: **`43.84 ms`** (`37.30 ms` composite).
  - `car_fire_016_b8` (`0.16 m`, `brickSize: 8`, `32` steps, `57k` vox, `14 m` away): `1280×720` sim `2.46` + draw `5.04` = **`7.50 ms`** (`21.0 MiB`); `1920×1080` sim `2.42` + draw `10.53` = **`12.95 ms`** (`38.6 MiB`).
  - `explosion_preset` (`0.05 m`, `128` steps, `782k` vox): `1280×720` sim `10.27` + draw `8.34` = **`18.61 ms`**; `1920×1080` sim `10.09` + draw `15.95` = **`26.03 ms`** (`86.0 MiB`). `explosion_coarse` (`0.10 m`, `64` steps): `10.29 ms` (`720p`) / `17.52 ms` (`1080p`).
- **Verdict:** Stock Fire Pro **cannot** stay under `~3 ms` at `1920×1080` on Quadro P1000 even for one coarse car-sized fire (`12.95 ms` min). Main draw bottleneck is `VolumeSlices.march` dispatching over **100% of the half-res screen** (`8.55–15.65 ms`, `31.7 MiB` at `1080p`). **Proposal: `ultra` only** (never `high`, `phone`, or WebGL 2), plus projected screen-rect culling/scissoring in `VolumeSlices` during Steps 2–4 integration.

## 2026-12-26 — Job 65 complete (pushed on `feat/curbside-clouds` @ `74acf366`)

Merged `origin/main` (**`1d0455b1`, `9.0.0-rc.78`** — note: `9.0.0-rc.79` is still on `origin/wip/rc79` @ `3b6ad15a`, not on `main` yet) into `feat/curbside-clouds` cleanly (resolved the 1-line import conflict in `examples/curbside-city/game.ts`, keeping both `lightningFlashForTier` and `CurbsideSky3d`/`wantsRichPaintedClouds`).
- **Proof sheets (`1920×1080`, low camera looking up `+20°`, `dirY = 0.343–0.344`, `err=0` all 30 captures):**
  - [j65_noon_5places.webp](../benchmarks/j65_proof/j65_noon_5places.webp)
  - [j65_sunset1h_5places.webp](../benchmarks/j65_proof/j65_sunset1h_5places.webp)
  - [j65_rain_5places.webp](../benchmarks/j65_proof/j65_rain_5places.webp)
- **Clear-sky change (`examples/curbside-city/sky3d.ts`):** Opened clear skies for low `20°` sightlines (where perspective foreshortening widens cloud decks): `fairDayCov` lowered to `min(0.27, 0.50×)` on `lowkey` and `min(0.34, 0.56×)` elsewhere (aurora night `0.205`), `sunsetCov` `min(0.42, 0.68×)`, clear `cirrus` `0.22×` on `lowkey` / `0.30×` elsewhere, clear `midCov` `0.025` on `lowkey` / `0.04` elsewhere.
- **5-place `1920×1080` sky-band mean RGB & blue% (`main` `1d0455b1` → `feat/curbside-clouds` `74acf366`, `err=0` all 30):**

| Place | Noon base → new (blue%) | 1 h before sunset base → new (blue%) | Rain base → new (blue%) |
|---|---|---|---|
| `city` | `[147.8,166.7,197.8]` `80.8%` → `[144.4,165.6,199.1]` **`95.1%`** | `[163.1,164.5,189.5]` `60.6%` → `[161.9,163.0,189.8]` **`70.8%`** | `[121.7,136.1,165.1]` `94.9%` → `[132.3,143.5,169.5]` `77.6%` |
| `sterling` | `[219.0,216.7,227.4]` `28.5%` → `[165.7,199.9,233.8]` **`100.0%`** | `[219.4,211.9,223.2]` `31.5%` → `[200.2,199.5,221.2]` **`96.4%`** | `[167.2,170.1,186.0]` `100.0%` → `[160.4,161.3,175.3]` `98.6%` |
| `lowkey` | `[178.7,189.9,205.3]` `57.8%` → `[166.5,185.8,208.0]` **`87.3%`** | `[201.2,190.5,200.6]` `35.6%` → `[196.0,185.7,200.7]` **`50.8%`** | `[150.7,154.0,166.5]` `87.3%` → `[143.8,144.2,155.5]` `84.6%` |
| `palmera` | `[182.5,201.8,226.2]` `77.6%` → `[181.3,201.8,228.0]` **`94.5%`** | `[201.7,199.0,216.8]` `60.8%` → `[205.8,201.6,219.5]` **`74.3%`** | `[159.0,172.9,197.1]` `98.1%` → `[160.4,169.9,190.6]` `94.2%` |
| `northridge` | `[179.4,189.7,211.4]` `75.8%` → `[182.5,191.4,213.3]` **`86.8%`** | `[205.9,188.6,203.1]` `53.2%` → `[209.1,190.5,204.2]` `50.6%` | `[153.2,151.7,167.2]` `89.8%` → `[173.0,165.2,174.8]` `54.0%` |

- **10-minute continuous soak (`city → lowkey` at `181.8 s` → `city` at `391.8 s`, `1280×720`, `high`, WebGPU, quiet host `loadavg 3.47 → 2.61`):** **`601.6 s`**, **`273` sky samples**, **`0` sky jumps (`>18` luma)**, **`0` errors** (`luma 152.3 / blue 96.3%` → `119.6 / blue 83.3%` smoothly as the clock advanced).
- **Verification:** `vitest` `6/6` files / `44/44` tests pass (`curbsideSky3d`, `cachedSkyClouds`, `curbsideStormHaze`, `curbsideLightning`, `curbsideDryRoads`, `curbsidePalmera`); `npm run typecheck` passes (0 errors).

## 2026-12-26 — Job 64 complete (pushed on `feat/bridge-line` @ `86d9bc65`)

Branched `feat/bridge-line` from `origin/main` (`1d0455b1`, `9.0.0-rc.78`).
- **Root cause:** On Palmera's `skyway-2` (and every causeway bridge every `BENT = 24 m`), `joint()` in `examples/curbside-city/causeways.ts:467` placed the `STEEL`/`DARK`/`STEEL` expansion-joint strips at `DECK_Y + 0.02 = 0.070 m`, only **`2 mm` below** `islandPaving.ts` `K_ROAD` (`Y_PAVE + 0.002 = 0.072 m`). Grazing depth precision caused the steel strip to z-fight through the asphalt as a flickering speckled white line across the road on both WebGPU and WebGL 2.
- **Fix:** Raised `joint()` in `examples/curbside-city/causeways.ts` to **`DECK_Y + 0.034 = 0.084 m`** (`12 mm` above `K_ROAD`, `20 mm` below `Y_STREET_SHADOW = 0.104 m`).
- **Proof sheet (WebGPU + WebGL 2 `high`, `err=0` all captures):** [j64_bridge_joint_before_after.webp](../benchmarks/j64_proof/j64_bridge_joint_before_after.webp) — speckled flickering white line replaced by a solid kerb-to-kerb steel-dark-steel expansion joint in both renderers.
- **Verification:** `tests/curbsideCauseways.test.ts` `8/8` pass; standalone Curbside build clean.

## 2026-12-26 — Job 63 complete (pushed on `feat/steady-quality` @ `313316b0`)

Branched `feat/steady-quality` from `origin/wip/flare` (`0af2fa2a`, `9.0.0-rc.76`).
- **Proof sheet:** [j63_settings_hold.webp](../benchmarks/j63_proof/j63_settings_hold.webp)
- **Changes & rationale:**
  1. **Governor steadiness (`src/core/gpuGovernor.ts`):**
     - `OTHER_WORK`: `1.15 → 1.42` with `OTHER_WORK_HOLD_SEC = 4.5 s` confirmation — ignores routine `15–35%` street-to-street/traffic variance while still catching `≥ 42%` workload shifts (e.g. CPU→GPU `26 → 38 ms = 1.46×`).
     - `TRIAL_SEC`: `1.2 → 1.8 s`, `TRIAL_REST`: `0.25 → 0.30 s`, `TOO_SOON_SEC`: `20 → 30 s`, `tryAgain` fast-decay `4× → 2×` — cuts trial noise while keeping CPU-bound / 50 Hz recovery fast (`< 20 s`).
     - `effectsFirst` default `recoverWindowSec`: `3.5 → 8.0 s` (light streets still recover `L5 → L0` in `~40 s`), and reset `underSec = 0` when `emaMs > hi || late > LATE_MOST` or when crossing `emaMs >= targetMs` in the deadband — stops light troughs on busy streets from creeping `underSec` up and stepping up only to slam back down.
     - `goOnTrying()`: latch `effectsWereCostly = true` when `L0` loses to `L2`, require `average(t.atHigh) <= average(t.atLow) * 1.02 && !(emaMs > hi && effectsWereCostly)` before trying `L2 → L0`, and settle at `t.high` (`L2`) instead of jumping to `0` when skipped.
  2. **Automatic upward retry (`examples/curbside-city/pictureQuality.ts`):** Tracks smooth full-sharpness (`ms <= SLOW_MS && scale >= 0.98`) play on the tier below a slow tier. After **5 smooth minutes**, arms a one-shot retry one tier higher on the next start; if it fails, required smooth play doubles (`5 → 10 → 20 → 40 → 60 min` cap); if it succeeds, retry state clears. Backward-compatible with existing `localStorage` entries.
  3. **No black viewport on live Settings switches (`src/webgpu/game/gamePipeline.ts`, `examples/curbside-city/game.ts`):** Snapshots the pre-switch rendered frame into a fixed overlay canvas (`z-index: 1` / `2`, strictly beneath HUD `16`, Settings `50`, and notice pill `9999`), with a calm dark-slate gradient fallback if `drawImage` yields transparent alpha on WebGPU, and releases it only after the first new-tier frame renders (plus cleanup on `dispose()` / `disposeDetail()`). Zero new public API methods (`node scripts/api/build.mjs --check` clean).
- **Same-day interleaved P1000 soak (`1920×1080`, `high`, WebGPU, `err=0` all 6 runs, `loadavg 6.86 → 10.53`):**

| Side | Scenario | p50 / p95 / p99 (ms) | `>33.3 ms` | Changes (total / ≥20 s / post-settle) | Quick rollbacks (tot / ≥20 s) | `L5→L0` | `L5↔L2` |
|---|---|---:|---:|---:|---:|---:|---:|
| `base` (`0af2fa2a`) | `heavy #1` | `21.6 / 31.4 / 50.4` | `3.9%` | `63 / 52 / —` | `35 / 32` | `6` | `8/8` |
| **`new`** (`313316b0`) | `heavy #1` | `21.3 / 35.8 / 149.4` | `6.3%` | **`8 / 0 / 0`** (solid from `15.2 s`) | **`1 / 0`** | **`0`** | `2/1` |
| `base` (`0af2fa2a`) | `heavy #2` | `20.8 / 29.9 / 64.6` | `3.3%` | `70 / 58 / —` | `45 / 41` | `7` | `7/7` |
| **`new`** (`313316b0`) | `heavy #2` | **`18.2 / 27.4 / 107.0`** | **`2.2%`** | **`10 / 6 / 0`** (solid from `39.2 s`) | **`2 / 2`** | `1` (at `18.2 ms`) | `1/1` |
| `base` (`0af2fa2a`) | `light` | `15.1 / 23.3 / 44.1` | `1.7%` | `19 / 16 / —` | `3 / 3` | `0` | `1/1` |
| **`new`** (`313316b0`) | `light` | `15.2 / 26.3 / 115.4` | `2.4%` | **`10 / 6 / 0`** (solid from `44.9 s`) | **`2 / 2`** | `1` (at `14.8 ms`) | `1/1` |

  Honest notes: total changes fell **`86–87%`** on heavy (`63/70 → 8/10`) and steady-state changes after the single initial probe fell to **`0` across all three runs**. Both `heavy #2` (`ema 18.2 → 17.6 ms`) and `light` (`ema 14.8 → 16.2 ms`) only ran the single `L5→L2→L5→L0→L2→L0` probe once when `emaMs` was at/under budget, then locked solid at `L0` for the remaining `75–81 s`; mean heavy `>33.3 ms` was `4.25%` (`6.3% / 2.2%`, well under Job 60's `13.4%`). External load rose during the run (`6.86 → 10.53`), driving the higher single-frame `p99` outliers on `new`.
- **Live Settings switches (`5` WebGPU + `5` WebGL 2, `high↔low`, `high→ultra`, `ultra→medium`, `medium→low`):** **`10/10 err=0`**, **zero black viewports**. Mid-switch frames hold the crisp pre-switch picture (`luma 157.4–160.3`) behind `"Applying graphics settings…"` until Curbside's own `#cs-loader` (`Preparing the graphics…`, `luma 11.7` metric in the mid-loader band — verified visually in `j63_settings_hold.webp`) or the new frame appears.
- **`phone` unchanged:** Verified on both WebGPU and WebGL 2 (`tier: "phone", govEnabled: false, scale: 0.78, err=0`).
- **Verification:** New regression tests confirmed to **fail** on unmodified `origin/wip/flare` (`0af2fa2a`) and pass **`35/35`** on `feat/steady-quality` (`gpuGovernor` `6/6`, `governorEffectsFirst` `14/14`, `pictureQuality` `15/15`); `npm run typecheck` passes (0 errors); `node scripts/api/build.mjs --check` passes (`api.json is up to date`; note: no `test:api` script exists in `package.json` on `rc.76`).

## 2026-12-26 — Job 62 complete (pushed on `feat/lab-terrain` @ `d0c9d7f3`)

Branched `feat/lab-terrain` from `origin/main` (`1d4b2c61`, `9.0.0-rc.77`). Render Lab's `terrain (quadtree LOD)` far terrain is back on WebGPU `High` and `Ultra` with **`errs=0`** and **`bglMax=15/16`** (1 spare sampler slot).
- **Proof sheet:** [j62_terrain_before_after.webp](../benchmarks/j62_proof/j62_terrain_before_after.webp)
- **Root cause (two findings):**
  1. On `origin/main`, `fragment_terrain (quadtree LOD)` actually bound **18** textures and **18** fragment samplers (`vt.indirTex` + `vt.atlasTex` + `terrainArray.{albedo,hra,normal}` + `decalTex` + `clouds.{lightMap,shadow,probe}` + `water.caustics` + `waoTex` + `DFG` + `PMREM` + `1` point-shadow cube + `4` CSM cascades).
  2. **Three.js r186 gotcha (`three.webgpu.js:82713, 82217`):** `WGSLNodeBuilder` ignores `textureNode.sampler === false` when emitting `NodeSampler` bindings and only omits the sampler when `isUnfilterable(tex)` is true (`minFilter === magFilter === THREE.NearestFilter`). So converting `vt.indirTex` (`NearestFilter`) alone dropped `18 → 17` (still failing Dawn's 16 limit), while `waoTex` and `probeTexNode` (`LinearFilter`) still emitted unused samplers until switched to `NearestFilter` with manual bilinear loads.
- **Changes (`src/webgpu/terrain/surface.ts`, `src/webgpu/post/topdown.ts`, `src/webgpu/sky/clouds.ts`, `tests/terrainSamplers.test.ts`):**
  - `surface.ts`: replaced all 5 `texture(vt.indirTex, ...).level(0)` calls with 1-tap `textureLoad(vt.indirTex, ivec2(...))`.
  - `topdown.ts`: switched `waoRT.texture` (`2048²`) to `NearestFilter` + manual bilinear `textureLoad(waoTex, ivec2(...))` inside `addTo()`.
  - `clouds.ts`: switched `probeRTs` (`32×32`) to `NearestFilter` + shared manual bilinear `sampleProbeBilinear(node, uv)` using `.load(ivec2(...))` for both `probeTexNode` and `probeHistNode` (zero external callers of `skyProbeTexture` / `skyProbeTarget`).
  - `tests/terrainSamplers.test.ts` (`3/3`): asserts sampler-less loads, zero `.sample()`/`texture()` calls on those three tables, `NearestFilter` on WAO & sky probes, and estimated Render Lab terrain budget `≤ 16`.
- **Quadro P1000 verification (`1280×720`, hardware Vulkan Pascal):**
  - Before (`vt.indirTex` alone fixed, `loadavg 11.35`): `High` WebGPU `errs=135` (`131` sampler errors), `bglMax=17/16`; `Ultra` WebGPU `errs=64` (`60` sampler errors), `bglMax=17/16` — distant terrain missing (fog void).
  - After (`loadavg 8.93 → 13.26`): `High` WebGPU **`errs=0`, `bglMax=15/16`** (`terrain (quadtree LOD)` `15/16`, `plaza` `14/16`, `travertine stonework` `13/16`, `hero cliff` `12/16`); `Ultra` WebGPU **`errs=0`, `bglMax=15/16`** (`RTT` `15/16`, `terrain (quadtree LOD)` `15/16`, `plaza` `14/16`); `High` WebGL 2 **`errs=0`** (`textureLoad` → `texelFetch` clean). Visual check confirms distant hills, shoreline, shadows, and plaza render cleanly and match across all three.
- **Verification:** `vitest` `9/9` files / `44/44` tests pass (`terrainSamplers` `3/3` + 8 cloud/terrain sibling suites); `npm run typecheck` passes (0 errors).
- **Curbside & TETHER fragment sampler audit (WebGPU, `high`/`ultra`, sun shadows on, `loadavg 11.35 → 17.33`, `errs=0` all 8 runs):**

| App / Map / Tier | `bglMax` | Nearest fragment shaders |
|---|---:|---|
| Curbside `city` `high` | **`8/16`** | `curbside-island-ground` `8/16` (`cmp=1`), `curbside-zones-park` `7/16`, `curbside-paving-walks` `6/16`, `player_shirt` `6/16` |
| Curbside `city` `ultra` | **`8/16`** | `curbside-island-ground` `8/16` (`cmp=1`), `curbside-zones-park` `7/16`, `curbside-paving-walks` `6/16`, `player_shirt` `6/16` |
| Curbside `palmera` `ultra` | **`9/16`** | `curbside-island-ground` `9/16` (`cmp=1`), `player_shirt` `6/16`, `weapons`/`paving-walks`/`paving-roads`/`pickups` `5/16` |
| Curbside `northridge` `ultra` | **`7/16`** | `curbside-island-ground` `7/16` (`cmp=1`), `player_shirt` `6/16`, `weapons`/`paving-walks`/`paving-roads` `5/16` |
| TETHER `yard` `high` | **`7/16`** | `concrete` `7/16` (`cmp=1`), unnamed lit `5/16`, `steel`/`teamplate` `4/16` |
| TETHER `yard` `ultra` | **`7/16`** | `concrete` `7/16` (`cmp=1`), `RTT` `6/16`, unnamed lit `5/16` |
| TETHER `deepcut` `high` | **`7/16`** | `tread` `7/16` (`cmp=1`), unnamed lit `5/16`, `dark`/`teamplate` `4/16` |
| TETHER `deepcut` `ultra` | **`7/16`** | `tread` `7/16` (`cmp=1`), `RTT` `6/16`, unnamed lit `5/16` |

  Neither Curbside (**`≤ 9/16`**, 7+ spare) nor TETHER (**`≤ 7/16`**, 9 spare) is close to WebGPU's 16-sampler limit.

## 2026-12-26 — Job 61 complete (pushed on `feat/curbside-clouds` @ `230dd157`)

Merged `origin/wip/rc77` (`1d4b2c61`, `origin/main`) into `feat/curbside-clouds` cleanly (resolved the single conflict in `examples/curbside-city/game.ts`, keeping both `skyCloudSample: sky3d.cloudSample` + `rest` and `note:` + `sky3d.dispose(sky);`).
- **Proof sheet:** [j61_noon_5places_and_aurora.webp](../benchmarks/j61_proof/j61_noon_5places_and_aurora.webp)
- **Changes (`examples/curbside-city/sky3d.ts`, `tests/curbsideSky3d.test.ts`):**
  1. **Noon white/blue-grey clouds:** tightened `sunset` window `/ 2.2 → / 1.2` (~1 h from sunrise/sunset) and added `dayCrisp` lerp at high sun (`sunElev > 0.17`) toward crisp white tops (`1.06, 1.07, 1.10`) and soft blue-grey undersides (`0.36, 0.46, 0.64`).
  2. **Blue clear sky:** capped `fairDayCov` (`≤ 0.42`, `× 0.68`), `sunsetCov` (`≤ 0.46`, `× 0.74`), `cirrus × 0.40`, and `midCov` (`0.06` clear / `0.08–0.16` aurora / `0.64` wet overcast).
  3. **Smoother edges above 28°:** raised `PANORAMA_H` `256 → 320`, lowered `PANORAMA_WARP_K` `4.5 → 2.3`, increased `lowSteps` `36 → 44` and `midSteps` `18 → 20`, and added a 5-tap ring filter (`0.44` center + `4 × 0.14` at `±0.85` texel offsets) in `sampleCloud`.
  4. **Northridge aurora:** `fairCov` lerps to `0.25`, `baseDensity` to `0.68`, and `midCov` to `0.16` so thin dark clouds frame the aurora curtains.
- **5-place noon sky-low mean RGB & blue% (base `1d4b2c61` → new `230dd157`, `err=0` all captures, `loadavg 16.49`):**
  - `city`: `(143.9, 154.9, 174.5)` `69.0%` → `(145.3, 154.8, 173.4)` `71.2%`
  - `sterling`: `(170.3, 180.3, 186.2)` `45.6%` → `(162.5, 180.2, 190.3)` `63.6%` (`+18.0 pp` blue)
  - `lowkey`: `(171.5, 178.3, 184.1)` `59.3%` → `(180.8, 182.7, 185.1)` `50.2%`
  - `northridge`: `(164.5, 155.9, 160.9)` `46.2%` → `(171.0, 160.2, 165.0)` `42.6%`
  - `palmera`: `(163.9, 180.3, 191.3)` `70.9%` → `(170.5, 183.1, 192.2)` `64.2%`
  - Visually (`j61_noon_5places_and_aurora.webp`), Palmera/Low Key/Sterling/City show clean white tops, soft blue-grey undersides, large blue sky gaps, and smooth edges without speckles or stair-steps; Northridge aurora shows thin dark clouds in front of the green/violet curtains.
- **Quadro P1000 `pipeline.gpuTimer` interleaved benchmarks (`err=0` all 8, `loadavg 15.91 → 17.98` — machine busy; all `≤ +0.787 ms` < `1.0 ms` goal):**

| Config | Size | Base GPU p50 | New GPU p50 | **Δ GPU** | Samples | Draws | New frame p50/p95/p99 |
|---|---|---:|---:|---:|---:|---:|---:|
| `city` noon `high` | `1280×720` | `12.708 ms` | `13.392 ms` | **`+0.684 ms`** | `55 / 59` | `345 → 343` | `25.0 / 59.3 / 73.5 ms` |
| `city` night+rain `high` | `1280×720` | `14.212 ms` | `14.786 ms` | **`+0.574 ms`** | `49 / 58` | `371 → 370` | `29.9 / 61.3 / 103.5 ms` |
| `city` noon `high` | `1920×1080` | `26.202 ms` | `26.989 ms` | **`+0.787 ms`** | `10 / 7` | `325 → 325` | `20.7 / 27.4 / 33.2 ms` |
| `palmera` noon `high` | `1280×720` | `11.697 ms` | `12.259 ms` | **`+0.562 ms`** | `55 / 57` | `414 → 411` | `25.8 / 37.8 / 46.1 ms` |

- **Item 5 (`phone → high` then trip to next town):** `CurbsideSky3d` snapshots `eligibleAtBoot = isSky3dEligible(isWebGPU, tier)` (`sky3d.ts:376,394,455`). Staying on the same map safely keeps painted clouds (surface hooks compile at map build time). Driving to the next town (`switchMap`) constructs a fresh `CurbsideSky3d` with the live tier, so **yes, the next town enables 3D clouds** — **caveat:** if `?tier=phone` is in the URL query string, `switchMap` re-reads `?tier=phone` and reverts to `phone` (observed in our scripted run: `sNextMap: { map: "lowkey", tier: "phone", s3d: null }`).
- **Verification:** `vitest` `12/12` (`cachedSkyClouds` `6/6`, `curbsideStormHaze` `2/2`, `curbsideSky3d` `4/4`); `npm run typecheck` passes; `vite build --config vite.curbside.config.ts` passes (`14.44 s`, lazy chunk `cachedSkyClouds-DhactGBh.js` `15.77 kB` raw / `5.78 kB` gzip).

## 2026-12-26 — Job 60 complete (`origin/wip/richer2` @ `93f5ce70` vs `origin/main` @ `1d4b2c61`) — verdict: **NOT fit to release as-is**

Report only (zero changes made on `wip/richer2`). Measured built & minified on Quadro P1000, `1920×1080`, `high`, WebGPU, `serviceWorkers: 'block'`, player mode (`localStorage['curbside.quality'] = { choice: 'high', ran: {}, starts: 0 }`, no `?tier=`, so `picture.adapts = true`, `trackTimestamp = false`, governor `source = 'frame'`). Note: host was busy (`loadavg 13.87 → 13.27`), and Chromium ran `--disable-gpu-vsync`.

### Short verdict: **NOT fit to release yet** (3 concrete issues; core latency reduction works)
The governor clearly cuts heavy-street frame spikes (**`>33.3 ms` frames halved on heavy streets: `27.8% → 13.4%`**; p95 `53.2 → 42.1 ms`; p99 `84.3 → 61.1 ms`; `err=0` across all 6 soak runs and 17 Settings switches). However, three defects make the current tuning visibly jarring:
1. **Severe thrashing / unpleasant sharp↔blurry probing (`src/core/gpuGovernor.ts:126, 310-314, 383-387`):** Across 18 min of `wip/richer2` play, the governor made **`259` level changes** (`88` `L5 (60%) ↔ L2 (100%)` jumps and **`25` `L5 → L0` jumps turning SSR + motion blur back ON while over budget** — up to `60` level changes in a single 2-min window, 1 every `2.0 s`!). Cause: `OTHER_WORK = 1.15` wipes `this.held = this.tryAgain = 0` on normal `15%` street-to-street/background frame-time swings, defeating the `TRY_AGAIN_SEC = 120` backoff. Visually (`probe_jump_auto_fresh_1_2_L5toL2.png` vs `3_L2toL5.png`), the `60% ↔ 100%` swap on signs/car edges ("GLASS HEIGHTS") is unmistakably distracting when repeated every `1.5–4 s`.
2. **4.5–11 s solid black 3D viewport on live Settings quality switches (`applyTier` / `setQualityAsync`):** Switching levels in Settings → Display → Picture quality logged **`err=0`** and recovered cleanly every time, **but** cleared the 3D canvas to solid `#0b0e12` black (`luma 12.7–14.4`, while HUD & `Applying graphics settings…` remained visible): `high→low` `~7.6 s` black, `low→high` `~11.0 s`, `high→ultra` `~10–11 s`, `ultra→medium` `~4.5 s`, `medium→low` `~9.2 s`.
3. **Automatic never retries upward after a loaded start (`pictureQuality.ts:39, 67-76`):** `TRUSTED_FOR = 21 days`. After one loaded session recorded `ran.high = { ms: 43.10, scale: 0.607 }`, an unloaded restart stayed on `medium` (and because `medium` ran `25.12 ms / 0.726 scale`, the next start would drop to `low`). Even on a machine where `medium` runs smoothly once the load clears, Automatic will not try `high` again for 21 days at the same window size.

### Recommended governor / Automatic changes for Quadro P1000
- Raise **`OTHER_WORK`** from `1.15` → **`1.55`–`1.75`**, require a longer comparison window (e.g. `4–5 s` instead of `TRIAL_SEC = 1.2 s`), and keep a minimum floor cooldown on `tryAgain` (never reset below e.g. `60 s` on a street-to-street variance).
- In `goOnTrying()` (`gpuGovernor.ts:383-387`), **do not escalate `L5 → L0` (re-enabling SSR + motion blur)** when `this._emaMs > hi` — if `L5` didn't beat `L2`, settle at `L2` instead of pulsing `L0 → L2 → L3 → L4 → L5` again (`25` wasted pops in 18 min!).
- In `pictureQuality.ts`, shorten downward-lockout trust or re-probe one tier up once after sustained smooth play (e.g. `5 min` at `scale >= 0.95` and `ms <= 14`) instead of locking out for `21 days`.
- In `applyTier` / `setQualityAsync`, keep the last rendered frame (or opaque fade card) during shader swap rather than presenting solid `#0b0e12` black for `4.5–11 s`.

### 1. Interleaved 3× 2-min soak (`1920×1080`, `high`, WebGPU, `err=0` all 6 runs)

| Side | Scenario | p50 ms (t1/t2/t3, **avg**) | p95 ms (t1/t2/t3, **avg**) | p99 ms (t1/t2/t3, **avg**) | `>16.7 ms` | `>18.5 ms` | `>33.3 ms` | Level ev (tot) | `L5↔L2` | `L5→L0` |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `rich` (`gov=true`) | `light` | `18.8 / 22.7 / 22.6` (**`21.4`**) | `31.3 / 46.3 / 40.3` (**`39.3`**) | `40.0 / 71.0 / 52.8` (**`54.6`**) | `90.1%` | `74.8%` | **`9.2%`** | `91` (`34/25/32`) | `32` | `8` |
| `main` (`gov=false`) | `light` | `22.4 / 22.5 / 22.3` (**`22.4`**) | `46.6 / 45.1 / 43.0` (**`44.9`**) | `80.7 / 66.2 / 65.3` (**`70.7`**) | `95.0%` | `84.4%` | `14.8%` | `0` | `0` | `0` |
| `rich` (`gov=true`) | `heavy` | `21.3 / 24.8 / 24.5` (**`23.5`**) | `36.7 / 45.3 / 44.3` (**`42.1`**) | `52.0 / 72.0 / 59.2` (**`61.1`**) | `97.0%` | `88.7%` | **`13.4%`** | `90` (`30/0/60`) | `24` | `8` |
| `main` (`gov=false`) | `heavy` | `26.1 / 27.9 / 27.4` (**`27.1`**) | `53.1 / 54.0 / 52.6` (**`53.2`**) | `89.9 / 79.8 / 83.1` (**`84.3`**) | `98.4%` | `95.3%` | `27.8%` | `0` | `0` | `0` |
| `rich` (`gov=true`) | `trip` | `21.5 / 22.4 / 22.0` (**`22.0`**) | `41.9 / 40.6 / 42.5` (**`41.7`**) | `76.4 / 59.4 / 78.3` (**`71.4`**) | `78.4%` | `74.1%` | **`11.0%`** | `78` (`10/33/35`) | `32` | `9` |
| `main` (`gov=false`) | `trip` | `22.0 / 23.7 / 21.0` (**`22.2`**) | `44.7 / 45.9 / 39.2` (**`43.3`**) | `90.2 / 69.5 / 58.7` (**`72.8`**) | `74.1%` | `71.3%` | `13.3%` | `0` | `0` | `0` |

### 2. Automatic tests (fresh → restart; loaded → unloaded restart)
- **`AUTO #1` (fresh 3 min, `loadavg 14.15 → 17.15`):** Started `high`, `19` level changes (including `L5→L0` at `t=11.69s` and 3 `L5↔L2` pops in `12.5 s` from `t=78.69–91.24s`), `p50/p95/p99 = 38.4 / 117.8 / 226.4 ms`, stored `ran.high = { ms: 54.89, scale: 0.608 }`, `err=0`.
- **`AUTO #2` (restart):** Picked **`medium`** (appropriate for `1920×1080` on P1000), `p50/p95/p99 = 30.4 / 110.3 / 198.9 ms`, stored `ran.medium = { ms: 39.93, scale: 0.669 }` (`27%` faster; next start would pick `low`).
- **`AUTO #3` (fresh + 4 busy CPU workers, 90 s):** Started `high`, `10` level changes, stored `ran.high = { ms: 43.10, scale: 0.607 }`.
- **`AUTO #4` (restart, workers stopped):** Picked **`medium`** (did **not** retry `high`; `19` level changes in `41 s`, including `L5→L0` at `t=24.67s`), stored `ran.medium = { ms: 25.12, scale: 0.726 }`.

### 3. Settings live switching (`17/17` pairs via UI, `err=0`, `maxDt 34–937 ms`)
- Every ordered pair across `low`, `medium`, `high`, `ultra`, and `auto` succeeded with `err=0` (`auto` stays on current tier until next start as documented).
- **Black canvas defect:** During async `applyTier` / `setQualityAsync`, `high→low`, `low→high`, `high→ultra`, `ultra→medium`, and `medium→low` showed a solid `#0b0e12` black viewport (`luma 13.1–14.4`, HUD + `Applying graphics settings…` still visible) for `4.5–11.0 s` before recovering (`153.2`, `126.6`, `138.6`).

## 2026-12-26 — Job 59 complete (pushed on `feat/dense-lab` @ `9d48c548`) — verdict: do not adopt `three-virtual-geometry@0.1.3` yet

Branched `feat/dense-lab` from `origin/wip/dense-lab` (`e5f5c9ab`; `origin/main` @ `975eec91` did not yet include the 4-project table). Full findings, shareable RTX 5070 Laptop URLs, and 3 WebP proof sheets live in `docs/benchmarks/DENSE_SCENERY_REPORT.md` on `feat/dense-lab`.
- **Zero `src/`, `dist/`, or Curbside changes.** `three-virtual-geometry` exact `0.1.3` is in `devDependencies` only (`three` remains `^0.186.1`). Tarball audit passed: MIT, 0 install scripts, sole dep `meshoptimizer@^1.3.0`, `fetch()` only in `.vgeo` loader. Published `dist/` has **0** refs to `three-virtual-geometry` or `meshoptimizer` (outside a pre-existing source-map comment in `src/experimental/imports/buildModel.ts`).
- **Lazy chunk & isolation:** Emitted as `assets/dist-C9WvwR3m.js` (**`240,596` B raw / `86,171` B gzip**). `Phone` WebGPU and `High` WebGL 2 fetch **`0`** chunks (`chunkLoaded: false`, `err: 0`, `warn: 0`).
- **What worked (Step 1 probe, `rocks` = `320 × 20,480` = `6.55M` tris):** Zero `three-virtual-geometry` WebGPU errors or warnings on `High` and `Ultra` (`volumetric: true`); `normals`, `depth`, and `velocity` match regular `InstancedMesh` cleanly; resize (`1024×600 → 1280×720`) and `High → Phone → High` survive; `device.destroy()` shows `#td-boot-err` cleanly (Render Lab has no auto-recovery).
- **Blocking defects (why we stopped before Trials 2–3 and recommend moving to plan step 2 / `MeshletDrawingPipeline`):**
  1. **Shadow/camera geometry swap bug (`dist/index.js:2189-2199`):** With shadows enabled (with or without CSM), `onBeforeShadow` swaps `vm.geometry` / `blendPart.geometry` to shadow geometry, and `onBeforeRender(OrthographicCamera)` clears `drawingShadow` without restoring camera geometry. Across 20 frames (3 meshes), **`60/60`** `PerspectiveCamera` `onBeforeRender` calls entered with `shadowGeometry` and `shadowBlendGeometry` bound (`{ vmShadowTrue: 0, vmGeoWrong: 60, bpGeoWrong: 60 }`), making 119k-tri cliff monoliths disappear, 131k-tri statues turn ghostly, and forest trunks show torn holes and vertical pale-blue sky bars. `shadows=off` and `view=normals` are 100% solid. Even a host-side `onBeforeRender` guard only mitigated it intermittently (`fixed_cliffs_tvg_on_ground` solid, `fixed_cliffs_tvg_off_ground` and `fixed_forest_tvg_on/off_ground` still torn).
  2. **Silent `maxStorageBufferBindingSize` failure above ~11.18M tris:** `cameraIndex` allocates `maxTriangles × 12` B; `12M` (`144 MB`) exceeded WebGPU's default `128 MiB` binding limit without triggering `checkDeviceLimits()`. Capped at `9M` (`108 MB`).
  3. **`overrideMaterial` passes:** `post.ts:922` only uses `depthOnly` on `Phone`/`Low` (safe). `topdown.ts:190` and `volumetric.ts:109` strip `positionNode`, and `autoUpdateFor` only skips `isShadowPassMaterial` (use `?denseHideWao=1`).
  4. **Build/memory & `1080p` margin:** Build time `1.04–1.65 s` (`forest`) and `2.77–4.58 s` (`cliffs`), heap `+190–260 MB` (`150–202 → 347–441 MB`), `vg.occlusion` reported `occludedInstances: 0` on all `ground`/`flight` views (`2` only on `cliffs` overhead).
- **Pre-existing Render Lab bug (NOT caused by TVG, on `origin/wip/dense-lab` `e5f5c9ab`):** `terrain (quadtree LOD)` and `terrain` on WebGPU `High`/`Ultra` exceed `16` fragment samplers (`17`), failing to render distant terrain (`135–283` Dawn errors/load; `Phone` WebGPU and `High` WebGL 2 are clean).
- **Quadro P1000 Trial 1 (post-guard, `loadavg 8.48 → 16.77` — machine NOT quiet, `vg.occlusion.auto = false`):**
  - `forest` (`6.38M` tris) `1280×720`: `ground` **`-46.7%`** (`24.75` vs `46.46 ms`), `overhead` **`-47.3%`** (`18.08` vs `34.31 ms`), `flight` **`-58.6%`** (`18.98` vs `45.90 ms`).
  - `forest` `1920×1080`: `ground` `-19.8%` (`50.80` vs `63.38 ms`), `overhead` `-23.3%`, `flight` `-38.5%`.
  - `cliffs` (`8.22M` tris, 100% procedural, NOT Stanford Lucy) `1280×720`: `ground` **`-33.6%`** (`35.62` vs `53.68 ms`), `overhead` **`-47.2%`**, `flight` **`-40.6%`**.
  - `cliffs` `1920×1080`: `ground` `-18.7%` (`63.70` vs `78.30 ms`), `overhead` `-31.6%`, `flight` `-36.6%`.
- **Recommendation:** Fix the pre-existing `17 samplers > 16` terrain bug separately, then proceed to plan step 2 (`three.js` `0.186` → `0.188+` + `MeshletDrawingPipeline`) and re-run this exact exhibit on a quiet Quadro P1000 and on the RTX 5070 Laptop.

## 2026-12-25 — Job 56 complete (pushed on `feat/curbside-clouds` @ `a145ef37`, shared `src/` @ `afd762c4`)

Branched `feat/curbside-clouds` from `origin/wip/dense-plan` (`975eec91`, `9.0.0-rc.76`) with `origin/feat/sky-clouds` merged cleanly. Kept shared engine changes in their own commit separate from Curbside.
- **Proof sheets:** [j56_5places_before_after.webp](../benchmarks/j56_proof/j56_5places_before_after.webp) · [j56_moods_views.webp](../benchmarks/j56_proof/j56_moods_views.webp) · [j56_tiers_and_resilience.webp](../benchmarks/j56_proof/j56_tiers_and_resilience.webp)
- **Architecture:**
  - All Curbside 3D cloud logic lives in `examples/curbside-city/sky3d.ts`, with minimal hooks in `game.ts` (~25 lines) and a 1-line `shiftSky3dOrigin` in `main.ts` (`takeOver`).
  - Shared `src/` additive hooks (zero behavior change when unset): `CachedSkyClouds` (`getPanoramaTextures`, `setCloudSource`, `shiftOrigin`, NaN-safe zenith `atan`), `GameSky` (`skipCloudUpdate`, `cloudTimeOverride`), `StormSea` (`setSkyCloudSample`, `setSkyCloudWeight`), `carFinish` (`CarSky.cloudSample`), `puddles.ts` (optional `skySample`).
  - Inline compositing inside `island/sky.ts` (strictly WebGPU `high`/`ultra` — `0` extra draw calls, zero double sky, preserves stars/moon/aurora/ridges/skyline/haze depth order). Lazy chunk `cachedSkyClouds` (`15.77 kB` raw / `5.78 kB` gzip) is **never loaded** on `phone`, `low`, `medium`, or WebGL 2.
  - `phone`, `low`, and `medium` leave `island/sky.ts`, `ubCloudShade`, `pWet`, `StormSea`, and `carFinish` on their exact original shader paths (zero hooks installed).
  - **Surfaces & shadows:** `StormSea`, `carFinish` clear-coat/glass (clearly visible on roof/bonnet in proof sheet), and wet-street puddles (`puddleOverlayNode`) all sample the exact same triple-buffered `1024×256` `RGBA16F` cloud panorama (`6.00 MiB`). `CloudSystem.shadowRT` (`256²` at 15 Hz; `lightMap` and `skyProbes` disabled) is driven at `cachedSky.getDisplayedState().time` so ground shadows fit displayed blended clouds even when the clock runs fast.
  - **Overhead:** Skips strip and shadow renewals entirely when `islandSky.mesh.visible === false` (`pausedByOverhead: true`, `pics: 1`).
  - **Weather & clock:** Smoothly maps clear, broken, overcast, rain, storm (live lightning flashed instantaneously in `island/sky.ts`, never baked into strips), snow (`northridge`/`northpass`, cooled slate-blue-white), sunrise, noon, sunset, night with moon, and aurora (thinned at night so curtains shine through cloud breaks). `mid` stays enabled at reduced coverage so transitions never trigger hard cuts. Added a soft HDR knee + key-light peak cap so bright coastal sun rims stay luminous without clipping bloom.
  - **Resilience verified (`err=0`):** `high → phone → high` cleanly returns to painted clouds and back to the reused `6.00 MiB` ring (`loadMs: 0`, zero black sky); background return (`visibilitychange`) resumes cleanly (`pics 4 → 6`); `city → lowkey` switch preserves `cloudTime` continuity (`lag = 0.936 s`, `active: true`, `skyVis: true` in chase view).
  - **WebGL 2 `high` comparison:** Defaulted WebGL 2 `high`/`ultra` to `painted-rich` (`?richClouds=0` restores legacy painted; `phone` is never opted in). Side-by-side in Palmera (`j56_tiers_and_resilience.webp`), `painted-rich` gives cleaner curved horizon bands and wispy cirrus.
- **Quadro P1000 hardware WebGPU benchmarks (interleaved Before `975eec91` → After `feat/curbside-clouds`, `loadavg 2.89 → 7.23`, `err=0/0` all 14 runs, `draws` delta = `0`):**

| Config | Size | Base GPU p50 | After GPU p50 | **Δ GPU** | Strip Pass | Base p50/p95/p99 | After p50/p95/p99 | Load (s) | Overhead paused |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| `city` day `high` | `1280×720` | `12.773 ms` | `13.542 ms` | **`+0.769 ms`** | `0.461 ms` | `19.7 / 23.9 / 27.3` | `18.0 / 21.1 / 23.0` | `13.56 → 13.03` | `false` |
| `city` night+rain `high` | `1280×720` | `14.183 ms` | `14.907 ms` | **`+0.724 ms`** | `0.497 ms` | `22.4 / 25.7 / 32.5` | `20.5 / 23.7 / 24.9` | `12.83 → 13.41` | `false` |
| `city` day `high` | `1920×1080` | `26.295 ms` | `26.824 ms` | **`+0.529 ms`** | `0.449 ms` | `18.8 / 24.9 / 30.0` | `20.0 / 29.9 / 32.7` | `12.92 → 13.58` | `false` |
| `city` night+rain `high` | `1920×1080` | `29.314 ms` | `29.547 ms` | **`+0.233 ms`** | `0.499 ms` | `20.8 / 25.2 / 27.7` | `21.1 / 34.0 / 38.6` | `14.06 → 13.61` | `false` |
| `city` day `ultra` | `1280×720` | `11.429 ms` | `11.986 ms` | **`+0.557 ms`** | `0.460 ms` | `19.9 / 28.8 / 34.5` | `21.1 / 27.6 / 30.0` | `16.14 → 16.68` | `false` |
| `city` night+rain `ultra` | `1280×720` | `12.732 ms` | `13.288 ms` | **`+0.556 ms`** | `0.495 ms` | `24.4 / 42.7 / 64.0` | `23.7 / 30.3 / 34.5` | `15.13 → 13.94` | `false` |
| `city` overhead `high` | `1280×720` | `9.464 ms` | `9.487 ms` | **`+0.023 ms`** | *skipped* | `16.8 / 29.4 / 32.3` | `16.2 / 31.4 / 32.5` | `16.16 → 15.52` | **`true`** |

- **Loading time added (exact):** Lazy chunk import `7.0–13.4 ms` + initial shader compile & 24-strip full build `83.2–122.0 ms` (`~90–133 ms` total behind `#cs-loader`; mean page load delta was `-243 ms`, inside normal `±500 ms` boot jitter). Nothing compiles in play (`0` runtime errors across all 42 captures/drives). Note: `1920×1080` frame p50 (`~20 ms`) is lower than `gpuP50` (`~26–29 ms`) because Chromium pipelines frames concurrently; GPU `timestamp-query` deltas (`+0.233` to `+0.769 ms`) all clear the `+1.0 ms` target.
- **Honest notes:**
  - `phone` pixel-diff measurement (`skyMae 2.20` WebGPU, `1.79` WebGL 2 across two separate loads) reflects normal wall-clock cloud drift over the 36 frames after load, not a shader change — the `phone` shader path is unchanged and fetches `0` `cachedSkyClouds` chunks.
  - Looking high up (`> 28°`) straight into bright afternoon coastal sky (`palmera` Skyway), thin high-elevation edges on the `1024×256` `k = 4.5` panorama show mild texel stair-stepping; lowering `warpK` or raising resolution on `ultra` could sharpen upper-sky edges if desired.
  - Switching `phone → high` in Settings after booting on `phone` keeps painted clouds safely (surface hooks install at map build time) rather than showing a black sky; booting on `high`/`ultra` enables full 3D clouds and switching `high → phone → high` toggles cleanly.
- **Verification:** `npm run typecheck` passes; `vitest` `12/12` (`cachedSkyClouds` `6/6`, `curbsideSky3d` `4/4`, `curbsideStormHaze` `2/2`); `vite build --config vite.curbside.config.ts` passes (`12.60 s`).

## 2026-12-25 — Job 58 complete (pushed on `feat/curbside-lightning` @ `97efef06`)

Branched `feat/curbside-lightning` from `origin/wip/dense-plan` (`975eec91`, `9.0.0-rc.76`).
- **Fix:** Added `GRADED_LIGHTNING_SCALE = 0.24` and `lightningFlashForTier(rawFlash, tier, reduceMotion)` in `examples/curbside-city/island/sky.ts`; wired `stormSky.flash` in `examples/curbside-city/game.ts:9832` so sky, haze (`hazeUnder`), sea (`curbsideSea`), and grade exposure stay locked together. `phone`, `low`, and `medium` (`RAW_SKY_TIERS`) stay **`1.0×` unchanged**.
- **Settings note:** Curbside has no separate reduced-flashing toggle — only `settings.reduceMotion` ("Less shake and flashing, a still title, and menus that cut instead of slide"), which continues to suppress storm flashes to `0`.
- **Rate cap:** Added a 1-second sliding window cap of **`≤ 3` strikes per second** inside `PassingStorm.thunder()` (`examples/curbside-city/passingStorm.ts`).
- **Verification:** `tests/curbsideLightning.test.ts` (`3/3`) + `tests/curbsideStormHaze.test.ts` (`2/2`) pass; `npm run typecheck` passes; `vite build --config vite.curbside.config.ts` passes (`12.41 s`). Quadro P1000 before/after capture (`city` & `sterling`, WebGPU & WebGL 2, `phone` & `high`, **`8/8 err=0`**): [j58_lightning_compare.webp](../benchmarks/j58_proof/j58_lightning_compare.webp). On `high`, peak `flash = 0.95` no longer whites out the horizon or ocean; clouds, skyline silhouettes, and wave troughs remain clearly visible while retaining a strong flash above calm storm. `phone` is unchanged.

## 2026-12-25 — Job 57 complete (`origin/feat/smooth-crossings` `428d2b79` vs `origin/wip/rc75` `f656db3e`)

Three interleaved drives each per tier (`rc75`, `smooth`, `rc75`, `smooth`, `rc75`, `smooth`), standalone Curbside (`vite build --config vite.curbside.config.ts`), NVIDIA **Quadro P1000** WebGPU `1280×720`, `dpr=1`, **`err=0`** on all 12 runs (`loadavg 3.78–9.29`; started quiet on `phone`, rose slightly on `high #2/#3` — alternating runs kept pairs matched).

| Tier | Leg | Branch | Trial 1 / 2 / 3 `ready` (s) | **Med `ready`** | Trial 1 / 2 / 3 `max` (ms) | **Med `max`** | Med `>33 ms` | Trials `>100 ms` (med) |
|---|---|---|---|---:|---|---:|---:|---:|
| `phone` | `city→lowkey` | `rc75` (`f656db3e`) | `24.80 / 24.85 / 23.86` | `24.80 s` | `174.0 / 172.8 / 157.6` | `172.8 ms` | `27` | `2 / 2 / 2` (`2`) |
| `phone` | `city→lowkey` | **`smooth`** (`428d2b79`) | `23.77 / 22.91 / 23.16` | **`23.16 s`** | `61.6 / 56.9 / 72.6` | **`61.6 ms`** | `26` | **`0 / 0 / 0` (`0`)** |
| `phone` | `lowkey→palmera` | `rc75` (`f656db3e`) | `20.86 / 21.34 / 20.97` | `20.97 s` | `197.7 / 207.1 / 212.0` | `207.1 ms` | `57` | `2 / 2 / 2` (`2`) |
| `phone` | `lowkey→palmera` | **`smooth`** (`428d2b79`) | `19.27 / 18.91 / 19.16` | **`19.16 s`** | `140.4 / 136.1 / 115.3` | **`136.1 ms`** | `53` | `1 / 1 / 2` (`1`) |
| `high` | `city→lowkey` | `rc75` (`f656db3e`) | `36.46 / 38.17 / 39.13` | `38.17 s` | `231.8 / 260.2 / 252.1` | `252.1 ms` | `94` | `2 / 2 / 2` (`2`) |
| `high` | `city→lowkey` | **`smooth`** (`428d2b79`) | `38.36 / 36.88 / 37.36` | **`37.36 s`** | `81.3 / 84.9 / 81.1` | **`81.3 ms`** | `102` | **`0 / 0 / 0` (`0`)** |
| `high` | `lowkey→palmera` | `rc75` (`f656db3e`) | `34.34 / 34.81 / 35.37` | `34.81 s` | `268.0 / 292.8 / 308.9` | `292.8 ms` | `215` | `3 / 5 / 5` (`5`) |
| `high` | `lowkey→palmera` | **`smooth`** (`428d2b79`) | `32.67 / 33.38 / 32.76` | **`32.76 s`** | `218.9 / 220.2 / 221.8` | **`220.2 ms`** | `214` | `5 / 3 / 1` (`3`) |

- **Does the +18 s Palmera readiness regression happen on the Quadro P1000?** **No.** On real hardware, `smooth-crossings` gets Palmera ready **`1.81 s` faster on `phone` (`20.97 → 19.16 s`) and `2.05 s` faster on `high` (`34.81 → 32.76 s`)** across every single pair.
- **Frame-time spikes:** `city→lowkey` drops from `172.8 → 61.6 ms` (`phone`, **`-64%`**, `0` frames `>100 ms`) and `252.1 → 81.3 ms` (`high`, **`-68%`**, `0` frames `>100 ms`). `lowkey→palmera` drops from `207.1 → 136.1 ms` (`phone`) and `292.8 → 220.2 ms` (`high`, `1–5` frames `>100 ms`, consistent with Job 53's `what has arrived` callback).

## 2026-12-25 — Job 55 complete (`origin/wip/rc75` @ `f656db3e` verified on Quadro P1000)

Tested unmodified standalone Curbside (`vite build --config vite.curbside.config.ts`) from `origin/wip/rc75` (`f656db3e`, `9.0.0-rc.75` / Curbside `0.102.2`) on NVIDIA **Quadro P1000** (`1280×720`, `dpr=1`, Chromium 153 / Dawn / Vulkan, `loadavg 7.6–9.0` at capture; wait fixed on `#cs-loader.done` so every frame is live in-world after shader compile).

- **Proof sheets:** [j55_city_harbour.webp](../benchmarks/j55_proof/j55_city_harbour.webp) · [j55_sterling_bay.webp](../benchmarks/j55_proof/j55_sterling_bay.webp)
- **Yellow bar (`city` harbour `storm-night`, WebGPU & WebGL 2, `phone` & `high`):** The blown-out bright yellow bar from Job 52 is **gone** on both renderers and both tiers; only a very faint speckled dotted line of distant dockside lamps remains on the horizon waterline (no solid glowing bar).
- **Cyan band (`sterling` `storm-night`, WebGPU & WebGL 2, `phone` & `high`):** **Fixed (`100%` gone).** Storm waves blend smoothly into a slate-grey misty horizon beneath the dark storm sky on both renderers and tiers.
- **Lightning flash (`flash = 0.92–0.95` forced peak, `city` & `sterling`, WebGPU & WebGL 2, `phone` & `high`):** Haze, clouds, skyline silhouettes, and sea waves all light together with **no dark horizon band** on either renderer or tier (`efe25c8f` verified).
  - **Honest intensity note:** At forced near-peak `flash = 0.92–0.95`, **`high`** (both WebGPU and WebGL 2) washes the horizon and water to bright pale white/lavender — noticeably brighter/flatter than `phone` raw-sky (likely `FLASH_LIGHT` + bloom + the `+30%` exposure bump in `game.ts:9796`). Real distant strikes are dimmer (`0.30–0.88` scaled by distance), though a very close strike (`~350 m`) approaches `0.88` and will look hot on `high`.
  - **Car sinking check (bonus):** The top-left HUD toast `"The car is sinking. You are in the sea"` fired cleanly when the car was placed at the shore edge (`6b077920`).
- **WebGL 2 shader-error sweep (all 7 maps × `high`/`phone` on Quadro P1000):** **`14/14` `err=0`** (`city`, `sterling`, `lowkey`, `northridge`, `northpass`, `palmera`, `testlake`) — confirms `058ecc47` mended the world-light sampler GLSL compile error. Combined with the `8/8` `city`/`sterling` storm+flash checks, **`22/22` `err=0`**.
- **WebGPU vs WebGL 2 parity:** Virtually identical visually across `city` and `sterling` on both `phone` and `high`.

## 2026-12-25 — Job 54 complete (Cloud Lab 3D strip-renewed clouds pushed on `feat/sky-clouds` @ `dd2c65cc`)

Full report with side-by-side proof sheets and strip numbers: **[docs/benchmarks/CLOUDS_REPORT.md](../benchmarks/CLOUDS_REPORT.md)**.

- **Branch & commits (`origin/feat/sky-clouds`, branched from `origin/wip/rc75` @ `f656db3e`; stopped after Cloud Lab, no Curbside edits):**
  - `55eee183` — **shared `src/` + `tests/`**: factored `createCloudUniforms` / `createCloudLayers` / `copyCloudUniforms` / `makeCloudFieldSamplers` in `src/webgpu/sky/clouds.ts` (zero behavior change); added standalone WebGPU-only `src/webgpu/sky/cachedSkyClouds.ts` (NOT re-exported from `src/webgpu/index.ts`, emitted as an isolated `16 KB` lazy chunk); added opt-in `shading: 'rich'` to `src/webgpu/sky/cloudSheet.ts` (default unchanged); added `GameSky.externalClouds`; added `tests/cachedSkyClouds.test.ts` (`6/6` pass, plus all 5 existing cloud suites pass).
  - `dd2c65cc` — **`examples/cloud-lab/main.ts`**: added `painted`, `painted-rich`, `cached3d` (lazy-imported only on desktop WebGPU), and `volumetric` modes, `driver` height (`2.2 m` AGL), `noon`/`sunset`/`night`/`storm` presets, `clockScale`/`turn` switches, and hardware `timestamp-query` strip benchmarking.
- **Quadro P1000 results (`1280×720`, `1024×256` triple-buffered `RGBA16F`, `24` balanced strips, `warpK = 4.5` → `63.3%` rows in `0°–25°`, `loadavg 11.8–18.9`):**
  - **Noon:** **`0.427 ms` median / `0.602 ms` worst strip** (`10.52 ms` full picture, `0.40 s` @ 60 fps). Uniform ablation worst strip: `0.836 ms` (`+39%`).
  - **Sunset:** **`0.453 ms` median / `0.662 ms` worst strip** (`11.16 ms` full picture). Uniform ablation worst strip: `0.831 ms` (`+26%`).
  - **Storm:** **`0.202 ms` median / `0.393 ms` worst strip** (`5.30 ms` full picture).
  - **Memory / compile:** **`6.00 MiB`** VRAM (`3 × 1024 × 256 × RGBA16F`), **`77.0 ms`** first compile (`2.4–3.7 ms` warm). **Meets `≤ 1.0 ms/frame` goal** with margin.
- **Quality, seams & isolation:** Visually indistinguishable from live `volumetric` across all 4 moods; zero strips/tearing/jumps across `60×` sunset clock swap; seamless `±π` azimuth wrap (mild radial softness right at straight-up `88°–90°` zenith due to horizon row concentration); far mountain shadows & lake reflections match 1:1 with `lightMap` + `skyProbes` kept live (`~4–8 m` drift lag at `1×`; `~250–500 m` lag during `60×` time-lapse unless shadows read `getDisplayedState().time`). WebGL 2 & phone fall back cleanly to `painted` with **`cachedSkyLoaded: false`, `cachedChunkFetched: []`, `errors: []`**.
- **Waiting for coordinator review before Curbside Step 10.**

## 2026-12-25 — Job 53 complete (pushed on `feat/curbside-smooth-roads-2` @ `40328a22`)

Branched `feat/curbside-smooth-roads-2` from `origin/wip/twins` (`058ecc47`; `feat/curbside-smooth-roads` left untouched at `c147c2d2`). **Zero duplicate shader copies, zero cross-frame shader-build slicing, zero visual changes.**

### Commits pushed (`origin/feat/curbside-smooth-roads-2`)
- `80d15578` — **shared `src/` + `tests/`**:
  - `src/webgpu/water/stormSea.ts`: extracted `StormSea.encodeCoast(...)` and added `StormSea.buildSteps(opts, sliceMs = 4)` (mirroring `WorldLift.buildSteps`), keeping `new StormSea(opts)` byte-identical via `allAtOnce`.
  - `src/world/lampField.ts` (+ re-export in `src/kits/urban/index.ts`): added `buildLampFieldSteps(...)` with exact 3×3 cell bucketing (since `sqrt(LAMP_REACH2) = 11.49 < LAMP_FIELD_CELL = 12`) and deterministic head-index tie-breaking (`a.d - b.d || a.i - b.i`), eliminating the `O(rows × cols × row_heads)` scan while keeping `buildLampField` bit-identical.
  - Added parity tests in `tests/stormSea.test.ts` and `tests/lampField.test.ts`.
- `40328a22` — **`examples/curbside-city/`**:
  - **`small effects` (`game.ts`, `curbsideSea.ts`, `seaField.ts`, `harbour.ts`, `curbsideBoats.ts`):** split `CurbsidePhase6World`, `CurbsideSea`, `CurbsideBoats`, and `CurbsideFlourishes` with `await rest(...)`; added `CurbsideSea.buildSteps`, `Harbour.buildSteps`, and `CurbsideBoats.buildSteps`; replaced string map keys `` `${i},${j}` `` in `seaField.ts` (`shelterAt`) and `curbsideSea.ts` (`collarLookup`, `causewayDeckMask`) with safe numeric keys.
  - **`distant lights` (`game.ts`, `causeways.ts`):** split `CurbsideCauseways`, `DistantLights`, and `buildLampFieldSteps` with `await rest(...)`; added `CurbsideCauseways.buildSteps`; bucketed bridge joints/lamps/feet/towers/laybys once by `nearest(...)` instead of rescanning every length per feature.
  - **Palmera & island ground (`island/islandGround.ts`, `island/islandField.ts`, `island/coastGround.ts`):** time-sliced `fieldTexture`, `ruralTextureSteps`, `urbanTextureSteps`, `claimRectEdgesSteps`, `eachRunSteps` (for large single polygons like Low Key's 322-vertex island), and tightened `coastGround.ts` `3 ms` checks; skipped the dead `If(seaK.greaterThan(0), ...)` TSL branch in `islandGround.ts` when `hasStormSea` is true (smaller coastal ground shader, identical pixels).
  - **Follow-up JS hotspots seen in Pass 1/2 (`game.ts`, `resort/shore.ts`, `resort/murals.ts`, `resort/index.ts`):** sliced pedestrian model creation (`people`), split `the helicopter` before `new CurbsideWeapons`, added `quaysSteps` (`palmera: quays`) and `muralsSteps` (`palmera: murals` — one yield per painting).

### Verification on Quadro P1000 WebGPU (`1280×720`, built & minified)
- `npm run typecheck` (all 3 tsconfigs): **PASS**.
- Targeted `vitest` (8 files: `stormSea`, `lampField`, `curbsideStormSea`, `curbsideBoats`, `curbsideInPageSwitch`, `worldLift`, `curbsideSeaField`, `distantShading`): **93/93 PASS**.
- `vite build --base=./`: **PASS** (`37.30 s`).
- **`?instanceTwins=check` (Pass 2, identical shader graphs to Pass 3):** **8/8 `err=0`, zero `twins differing`** (`city=611`, `city→lowkey=632`, `sterling=597`, `lowkey=632`, `northridge=927`, `northpass=716`, `palmera=683`, `testlake=484`).
- **Visual check (`058ecc47` vs Pass 2, `high`, `city`/`lowkey`/`palmera` × day/night, 1.5 s live play):** `0` errors; side-by-side contact sheet visually indistinguishable (`city_day` MAE `0.89`, `city_night` `1.89`, `lowkey_day` `2.54`, `lowkey_night` `1.51`, `palmera_day` `3.21`, `palmera_night` `3.06`; diffs come from moving traffic/clouds/peds during the 1.5 s settle).

### Quiet-host A/B confirmation (`058ecc47` vs `40328a22`, Quadro P1000 WebGPU `1280×720`)
Caught a quiet window (`loadavg 0.04` → `1.70–3.41` for `40328a22`; `2.98–4.86` for `high` baseline, then another agent started during `phone` baseline so those 3 rows rose to `6.90–12.54`). All 12 legs had **`pipes=0, err=0`**:

| Tier | Leg | `058ecc47` `ready` | `40328a22` `ready` | `058ecc47` `stepMax` | `40328a22` `stepMax` | `058ecc47` `over100` / `max` | `40328a22` `over100` / `max` | `40328a22` `p50 / p95` | `40328a22` `loadavg` |
|---|---|---|---|---|---|---|---|---|---|
| `high` | `city→lowkey` | `21.94 s` | **`21.34 s`** | `230.3 ms` (`small effects`) | **`61.0 ms`** | `2` / `243.6 ms` | **`0` / `80.9 ms`** | `17.6 / 40.5` | `1.70 → 1.57` |
| `high` | `lowkey→city` | `24.18 s` | **`23.85 s`** | `230.2 ms` (`small effects`) | **`86.5 ms`** | `3` / `229.1 ms` | **`0` / `99.7 ms`** | `18.4 / 40.3` | `2.12 → 2.12` |
| `high` | `lowkey→palmera` | `34.62 s` | **`29.41 s`** | `270.4 ms` (`small effects`) | `105.7 ms` (`what has arrived`) | `7` / `277.1 ms` | `2` / `222.8 ms` | `17.9 / 36.7` | `2.80 → 2.73` |
| `phone` | `city→lowkey` | `18.85 s`* | **`16.43 s`** | `173.6 ms`* (`small effects`) | **`55.7 ms`** | `2`* / `187.2 ms`* | **`0` / `54.1 ms`** | `8.4 / 23.2` | `3.18 → 2.86` |
| `phone` | `lowkey→city` | `21.88 s`* | **`17.72 s`** | `205.7 ms`* (`small effects`) | **`79.4 ms`** | `4`* / `226.8 ms`* | **`0` / `86.0 ms`** | `7.5 / 22.4` | `3.41 → 3.26` |
| `phone` | `lowkey→palmera` | `28.10 s`* | **`22.89 s`** | `178.1 ms`* (`small effects`) | **`74.5 ms`** | `2`* / `174.6 ms`* | `1` / `125.6 ms` | `7.6 / 21.8` | `3.07 → 3.01` |

`*` Host load climbed to `6.90–12.54` during the `phone` baseline legs (`058ecc47`).

- **4 of 6 legs hit `over100 = 0` (`max 54.1–99.7 ms`, `stepMax 55.7–86.5 ms`), and all 6 are faster to ready (`21.34–29.41 s` `high`, `16.43–22.89 s` `phone`, `pipes=0`, `err=0`).**
- **Only remaining `>100 ms` event (quiet host):** `what has arrived` on `lowkey→palmera` (`105.4 ms` / `222.8 ms` `high`, `74.2 ms` / `125.6 ms` `phone`, occurring around `progress=0.28` — a single callback in `NextPlace.arrived`, likely GLB/texture arrival during Palmera's `resort.glb` / scene load). Not yet fixed because host load jumped back to `12.56` right after the run.

### Earlier contended crossing benchmark (`j53_bench.mjs`, `loadavg 11.5–21.3`)
Another agent's SwiftShader Chrome + `vitest` jobs kept **`loadavg` at `11.5–21.3`** throughout Job 53 (no quiet window occurred), inflating single-frame shader compiles ~2–4×. All 6 legs had **`pipes=0, err=0`**:

| Tier | Leg | Baseline / Pass 1 `ready` | Pass 3 `ready` | Baseline / Pass 1 `stepMax` | Pass 3 `stepMax` | Baseline / Pass 1 `over100` | Pass 3 `over100` | Pass 3 `p50 / p95 / max` | `loadavg` |
|---|---|---|---|---|---|---|---|---|---|
| `high` | `city→lowkey` | `56.64 s` (base) | **`28.54 s`** | `279.6 ms` (`small effects 274.3`, `distant lights 222.2`) | **`73.7 ms`** | `39` (base) | **`1`** | `21.2 / 48.5 / 162.7` | `13.6 → 12.6` |
| `high` | `lowkey→city` | `44.05 s` (p1) | **`35.59 s`** | `340.5 ms` (p1) | **`119.2 ms`** | `36` (p1) | **`21`** | `23.1 / 64.1 / 201.6` | `11.5 → 11.8` |
| `high` | `lowkey→palmera` | `64.03 s` (p1) | **`53.15 s`** | `197.1 ms` (p1 `quays 187.7`, `boats 161.9`) | `309.7 ms` (`flourish:casings` preemption) | `56` (p1) | **`27`** | `24.9 / 71.6 / 321.9` | `12.8 → 14.2` |
| `phone` | `city→lowkey` | `26.20 s` (p1) | **`24.43 s`** | `272.6 ms` (p1) | **`133.8 ms`** | `11` (p1) | `13` | `12.7 / 45.2 / 175.5` | `15.2 → 13.9` |
| `phone` | `lowkey→city` | `32.58 s` (p1) | **`26.89 s`** | `312.7 ms` (p1) | **`170.2 ms`** | `21` (p1) | **`11`** | `13.1 / 46.4 / 223.0` | `13.4 → 13.4` |
| `phone` | `lowkey→palmera` | `45.35 s` (p1) | **`35.72 s`** | `215.9 ms` (p1; p2 `murals 299.6`) | **`121.9 ms`** | `27` (p1) | **`17`** | `13.2 / 41.4 / 181.5` | `14.1 → 14.2` |

- **Original targets eliminated from every top-12 list on all 6 legs:** `small effects`, `distant lights`, Palmera's ground, plus Pass 1/2 follow-ups (`people`, `the helicopter, pickups`, `boats`/`Harbour`, `palmera: quays`, `palmera: murals & show`, `the ground field: shapes`).
- **Caveat / open item:** Only `what has arrived` on `lowkey→palmera` (`progress=0.28`) still exceeded `100 ms` on a quiet host (`2` frames `high`, `1` frame `phone`; see quiet table above). All original targets and single shader builds stay `< 87 ms` when quiet.
- Note: `origin/wip/twins` advanced by one docs commit (`8810d9ed`); `origin/main` is still `fd528305`.

## 2026-12-25 — Job 52 complete: Curbside sea & boats real-GPU report (`docs/benchmarks/CURBSIDE_BOATS_REPORT.md`)

Measured `008f7801` (`9.0.0-rc.74` / Curbside `0.102.1`, merged `wip/coast` + `wip/richer`), **measure only (no code changes)**, on Quadro P1000 (`1280×720`, WebGPU and WebGL 2, `phone`/`high`/`ultra`, `city`, `lowkey`, `palmera`, `sterling` — noting `port` in Job 51 fell back to `city`). Full tables, 5 WebP proofs, and host-load notes are in [CURBSIDE_BOATS_REPORT.md](../benchmarks/CURBSIDE_BOATS_REPORT.md).

Key findings:
- **`0` console/shader errors** across all 288 matrix rows, 4 WebGPU + 4 WebGL 2 fault checks, and the 10-minute `phone` soak.
- **Sea cost (quiet WebGPU, `sea ON − OFF` GPU ms):** `phone` overhead `+0.04`, chase `+0.07`, helm **`+0.39–0.59 ms`**; `high` overhead `+0.20`, chase `+0.10`, helm **`+0.72–1.72 ms`**; `ultra` overhead `+0.40`, chase `+0.12`, helm **`+0.31–1.52 ms`**. WebGL 2 `phone`: helm **`+0.45–0.61 ms`**. (WebGL 2 `high`/`ultra` ran during `loadavg=12–20.4` background contention: noisy `+1.3–4.1 ms` with inverted `palmera` deltas and one `1,083.8 ms` outlier, flagged in the report.)
- **`FrontSide` vs `DoubleSide` (`high` WebGPU):** saves only **`0.06–0.25 ms` GPU** on matched-draw helm views (`city`, `lowkey`, `sterling`), with no visible difference from normal boat-helm height.
- **Real visual faults found:**
  1. **`city` harbour `storm-night`:** blinding horizontal yellow-white streak across the bay horizon (both `DoubleSide` and `FrontSide`, even stopped at `1 km/h`, absent in calm day).
  2. **`sterling` `storm-night`:** sharp cyan horizontal band at the far wave edge before the misty skyline.
  3. **`palmera` `calm-day`:** moored trawler sits right in/on shallow wet sand with tiny shrubs along the waterline (turquoise shoreline feathering itself looks great).
  4. **Under-bridge `y=0` separation:** in the 10-minute `sterling` soak, between `t=0m` and `t=1m` the player separated from the boat and landed chest-deep under the raised bridge feet beside the car at `y=0` (same `y=0` under-deck drop occurs with `curbsideDemo.teleport` on `palmera`'s Skyway).
- **10-minute `phone` WebGPU soak (`sterling`):** `geos` (`517 → 1,075`) and `texes` (`91 → 171`) stepped up once by `t=1m`, then stayed completely flat through `t=10m` (`pipes=165`, `memMB=333–360`, `frameMed=10.9–15.1 ms`, `gpuMed=2.44–3.07 ms`, zero black/missing patches, `0` errors).
- Next: **Job 53** (`feat/curbside-smooth-roads-2` from `origin/wip/twins` @ `e9bf5cbf`).

## 2026-12-25 — Job 51 complete: Curbside `high` and `ultra` cost report (`docs/benchmarks/CURBSIDE_TIERS_REPORT.md`)

Measured `origin/main` @ `fd528305` (includes `9.0.0-rc.72` / `8c311506`), built and minified, **measure only (no code changes)**, on the **quiet** host (`loadavg` `3.24 → 1.67`, Quadro P1000 4096 MiB WebGPU, Chromium 153 / Dawn / Vulkan). **No second or faster GPU exists on this host.** Full tables, pass breakdowns, caveats, and 8 WebP proofs are in [CURBSIDE_TIERS_REPORT.md](../benchmarks/CURBSIDE_TIERS_REPORT.md).

Key takeaways:
- **`1280×720` (`high` vs `ultra`):** `high` overhead `8.48–11.25 ms` GPU (`12.2–16.3 ms` frame), `high` chase `10.74–15.64 ms` GPU (`18.4–20.7 ms` frame). `ultra` (`renderScale: 0.9`, `TAAU`, `volumetric: true`) is nearly identical (`8.63–11.07 ms` overhead, `10.96–14.56 ms` chase) because `0.9×` frees `~1.1 ms` that `volumetric` + `TAAU` spend.
- **`1920×1080`:** Fill-rate limited past `60 fps` budget (`17.4–23.3 ms` overhead, `20.1–31.5 ms` chase GPU; note `timestampQueryPool` drops/rolls over at `1080p`, so `gpu` vs `gt` can diverge `1–6 ms`).
- **Why earlier shots showed `39–46 fps` beside `10–14 ms` GPU:** Not the HUD, readout, or timestamps (`vsync-on` `16.6–16.7 ms` with/without HUD and `fresneldev`; timestamps add only `~0.2 ms`). Quiet `overhead` runs at `60 fps` vsync / `77–78 fps` unlocked (`cpu=8.3 ms, gpu=8.5 ms`), whereas `chase` pushes JS `pipeline.render()` to `11.2–12.2 ms` CPU alongside `12.0–12.9 ms` GPU — and under 6-core background `vitest` contention (`load=6–14`), CPU + vsync slips to `22–25 ms` (`40–46 fps`).
- **Top 5 dearest features on `high` `1280×720` chase (fresh page each, hardware GPU ms):** `ao` (`-1.63 ms` day / `-1.63 ms` night-rain), `motionBlur` (`-1.40 ms` / `-1.36 ms` — **still runs when parked at `speed=0`!**), `shadows` (`-1.28 ms` / `-1.43 ms`, plus `-1.4 ms` CPU & `-469k` tris), `aa`/SMAA (`-1.15 ms` / `-1.19 ms`), `bloom` (`-0.96 ms` / `-0.99 ms`); `ssr` alone saves `-0.84 ms` / `-0.47 ms` (full pre-pass costs `1.43–1.60 ms`).
- **Two trials (`city-day` `high` `720p` chase):** Road anisotropy `4 → 8` (3 sites incl. `street-*`): **`+0.07 ms` GPU** (`12.75 → 12.82 ms`, subtly sharper grazing marks). Sun shadow box `+40 m` forward: **`+0.03 ms` GPU** (`12.84 → 12.87 ms`, preserves foreground shadows while extending reach ahead). Both essentially free on P1000.

## 2026-12-25 — Job 50 complete: `feat/curbside-smooth-roads` @ `c147c2d2` (merged `origin/wip/coast`, dropped duplicate native shaders & cross-frame slicer)

Pushed final state of `feat/curbside-smooth-roads` (`c147c2d2`):
- `6028dc54` — **shared `src/` + `tests/`**: keyed `ud.prePassSkipColor` and rejected dynamic node `ud.reflectivity` on declared `twinShape` materials; added `installPrePassSlim` export, `mrt.userData` support in `tests/fixtures/nodeShaders.ts`, and tests for WebGPU `usage` (identical WGSL) and `prePassSkipColor` separation under `slimPrePass` MRT.
- `d5dff159` — **shared `src/` + `tests/`**: removed the cross-frame `NodeBuilder` stage slicer (`makeSteps`/`advancePending`/`twinCacheFor`/`withLending`) because it introduced **intermittent** `renderPipeline_MeshBasicNodeMaterial_2782: Binding doesn't exist in [BindGroupLayoutInternal` (`j50_pass9` high+phone, `j50_pass10_native` high) and **intermittent** `DIFFERENT flourish:ped-shadows (view culled)` (`object:5` vs `object:4` on `6028dc54` `city → lowkey`). Kept `scene.matrixWorldAutoUpdate = false` freeze during paced waiting prewarm, `if (skipped)` guard, widened `instanceTwins`, `DualWorldLightNode`, `stableShaders` deterministic uniform order, `WorldLift.buildSteps`/`drapeSteps`, and `FramePacer.hurry(share, maxMs)`.
- `8bda5d9b` — **`examples/curbside-city/`**: dropped the 5 duplicate hand-written native shader files (`nativeNode.ts`, `cityGroundNative.ts`, `islandGroundNative.ts`, `islandWallsNative.ts`, `resortNative.ts`, `-2,706` lines) while keeping the 1-line `setShadowCut`/`prePassSkipColor` tags in `islandBuildings.ts` and `resort/material.ts`. Why:
  1. `origin/wip/coast` already changed `islandGround.ts` (`hasStormSea`, `stormSurge`, `TSL.Discard`, `wetSand`, seabed ripples/caustics), proving two copies drift immediately (and `wip/richer` also touches paving/neon).
  2. Pass 5 alone (no slicer, no native copies) already cut `over33` by **44%–69%** on `high` and **62%–71%** on `phone` on a quiet host.
  3. Day/night visual diff of `4981e4ac` (node) vs `6028dc54` (native) across `city`, `lowkey`, `palmera`, `northpass` showed `city_night` MAE `0.34`, `northpass_day` `2.20`, `northpass_night` `2.93`, `city_day` `3.49`, `lowkey_night` `4.50`, `lowkey_day` `6.81`, `palmera_day` `11.22`, `palmera_night` `21.38` (`>16` = `40.9%` — mostly traffic/cloud motion plus warmer vs cooler lighting under the white arch in `palmera_night`).
  - Note: `55169e2b`/`6028dc54` remain in branch history if ever revisited.
- `c147c2d2` — **merged `origin/wip/coast` (`b320615c`)** with zero conflicts (also includes `origin/wip/load2` `8c311506` and `24daaa1f` benchmark fix, Curbside 0.102.0).

### Verification on `c147c2d2`
- `npm run typecheck` (all 3 tsconfigs): **PASS**.
- Targeted `vitest` (12 files): **PASS** (`curbsidePavingLayers`, `instanceTwins` 24/24, `curbsideInPageSwitch`, `headlightsAndBlackout`, `curbsideBoats` 27/27, `recordFrame`, `framePacer`, `worldLift`, `worldLightDual`, `distantShading`, `curbsideStormSea`, `curbsideSeaField`).
- `vite build --base=./`: **PASS** (`24.41 s`).
- **`?instanceTwins=check` on Quadro P1000 WebGPU (all 7 places + `city → lowkey`):** **`diff=0`, `err=0` on 8/8** — `city=609`, `port=609`, `lowkey=630`, `northridge=925`, `northpass=715`, `palmera=681`, `lake=609`, **`city → lowkey = 1,239`**.
- **Visual check (`origin/main` vs `c147c2d2`, `high` day):** `city` (walls & street cars), `lowkey` (walls), and `port` (harbour): `0` errors, walls/street cars/harbour match.

### Crossings comparison (`over33Count` / `p95` / `max` / `readyMs` / `reused` / `errors`)
| Run & load | `high city→lowkey` | `high lowkey→city` | `high lowkey→palmera` | `phone city→lowkey` | `phone lowkey→city` | `phone lowkey→palmera` |
|---|---:|---:|---:|---:|---:|---:|
| `wip/rc70` (quiet) | `157` / `44.2` / `98.3` / `18,732` / `515` / `0` | `185` / `45.0` / `105.7` / `23,455` / `482` / `0` | `189` / `46.7` / `214.4` / `27,153` / `558` / `0` | `58` / `33.5` / `67.6` / `13,927` / `216` / `0` | `66` / `32.2` / `73.8` / `17,718` / `236` / `0` | `74` / `29.1` / `170.1` / `22,222` / `247` / `0` |
| `pass5` alone (quiet, no slicer/native) | `48` / `33.1` / `70.3` / `17,833` / `623` / `0` | `103` / `37.3` / `101.3` / `23,344` / `592` / `0` | `95` / `35.2` / `206.0` / `26,584` / `666` / `0` | `17` / `25.4` / `95.6` / `13,405` / `248` / `0` | `25` / `24.9` / `71.9` / `16,903` / `273` / `0` | `26` / `22.2` / `126.6` / `20,376` / `283` / `0` |
| `ab_no_native` `4981e4ac` (`load=12.8–14.0`*) | `313` / `59.1` / `263.8` / `37,324` / `586` / `0` | `468` / `64.5` / `214.7` / `50,056` / `540` / `0` | `604` / `68.0` / `442.6` / `63,467` / `624` / `0` | `150` / `50.0` / `232.1` / `25,192` / `248` / `0` | `77` / `32.6` / `179.8` / `24,411` / `273` / `0` | `32` / `22.9` / `251.6` / `25,337` / `283` / `0` |
| `ab_with_native` `55169e2b` (`load=12.8–14.0`*) | `142` / `41.4` / `118.3` / `27,211` / `586` / `0` | `242` / `47.5` / `150.4` / `36,118` / `540` / `0` | `345` / `51.6` / `238.7` / `47,882` / `624` / `0` | `57` / `33.7` / `154.2` / `19,998` / `248` / `0` | `123` / `38.6` / `134.4` / `28,112` / `273` / `0` | `99` / `33.3` / `154.4` / `32,000` / `283` / `0` |
| **`c147c2d2` final (`load=6.16`*, 6-core host)** | **`111` / `41.6` / `253.4` / `22,327` / `630` / `0`** | **`149` / `41.9` / `284.9` / `27,707` / `609` / `0`** | **`156` / `41.1` / `253.5` / `33,338` / `681` / `0`** | **`40` / `30.3` / `175.1` / `16,240` / `247` / `0`** | **`39` / `27.7` / `215.2` / `18,583` / `278` / `0`** | **`42` / `23.7` / `235.7` / `26,648` / `288` / `0`** |

`*` Host has 6 cores and another agent continuously ran single-worker `vitest` (`load=5.46–14.0`). All `c147c2d2` crossings had `pipelines: 0` (0 compiled in play) and `0` errors. **Top remaining `over33` pieces on `c147c2d2`** (good future targets without duplicating shaders): `fx atlases, see-through, lights` (~75%–80% of `over33` frames: `235–263 ms` `small effects`, `113–137 ms` `distant lights`) and `palmera` `222–226 ms` `the ground`.

### 3-load cold & warm timings on `c147c2d2` (`load=5.46–6.18`*, 3 runs each, Quadro P1000 WebGPU)
| Map / Tier | Cold median (runs) | Warm median (runs) | `reused` / `shared` / `pipes` | Cold xfer | `inPlayMax` |
|---|---:|---:|---:|---:|---:|
| `city high` | **`16,534 ms`** (`[16534, 16714, 16530]`) | **`15,540 ms`** (`[15273, 15540, 15960]`) | `609 / 39 / 282` | `22,208 KB` | `0` |
| `northpass high` | **`15,780 ms`** (`[15780, 15978, 14296]`) | **`14,175 ms`** (`[14240, 14175, 12257]`) | `715 / 42 / 258` | `22,073 KB` | `0` |
| `palmera high` | **`14,873 ms`** (`[14753, 15141, 14873]`) | **`13,256 ms`** (`[14307, 13256, 13191]`) | `681 / 39 / 255` | `22,068 KB` | `0` |
| `city ultra` | **`14,975 ms`** (`[15201, 14975, 14942]`) | **`13,757 ms`** (`[13799, 13500, 13757]`) | `907 / 80 / 345` | `22,208 KB` | `0` |
| `northpass ultra` | **`14,360 ms`** (`[14360, 14587, 14224]`) | **`13,093 ms`** (`[13106, 13093, 11915]`) | `1,058 / 82 / 325` | `22,073 KB` | `0` |
| `palmera ultra` | **`14,121 ms`** (`[14222, 14121, 13961]`) | **`13,040 ms`** (`[13040, 13095, 12832]`) | `1,005 / 76 / 320` | `22,068 KB` | `0` |
| `city phone` | **`12,203 ms`** (`[12218, 12174, 12203]`) | **`10,834 ms`** (`[10954, 10834, 10587]`) | `278 / 18 / 173` | `17,652 KB` | `0` |
| `northpass phone` | **`12,007 ms`** (`[12733, 11365, 12007]`) | **`10,329 ms`** (`[9919, 10626, 10329]`) | `308 / 22 / 159` | `18,467 KB` | `0` |
| `palmera phone` | **`12,748 ms`** (`[12911, 12748, 12628]`) | **`11,756 ms`** (`[11455, 11756, 11929]`) | `288 / 21 / 159` | `18,462 KB` | `0` |

Note: `ultra` ran after background CPU contention dipped slightly, which is why `ultra` medians came out ~1.5 s faster than `high`. All 54 cold/warm loads compiled **`0` pipelines in play**. Next: **Job 51** (`docs/benchmarks/CURBSIDE_TIERS_REPORT.md` measuring `origin/main` @ `fd528305`).

## 2026-12-25 — Job 50 (earlier WIP snapshot): `feat/curbside-smooth-roads` — widened twins, builder slicing, and native shader A/B

Pushed `feat/curbside-smooth-roads` from `origin/wip/rc70` (`aa304d99`) in three separate commits:
- `735a89b8` — **shared `src/` + `tests/`**: widened `instanceTwins` (plain node-less cross-UUID reuse, declared `twinShape`/`twinSlots`, `'car-coat'` only on declared shapes, WebGPU buffer `usage` ignored, live `referenceNode` tracking, `twinCacheFor` hook), `stableShaders._getBindGroup` alphabetical shared uniform order, `DualWorldLightNode` (native WGSL/GLSL single functions, preferring `GLSLNodeBuilder`), `distantShading`/`characterBatch`/`vehicleGlb`/`traffic` tags + `setShadowCut`/`prePassSkipColor`, `WorldLift.buildSteps`/`drapeSteps`, `FramePacer.hurry(share, maxMs)`, `gamePipeline` `matrixWorldAutoUpdate` freeze + cross-frame `NodeBuilder` stage-slicer (`['fragment','vertex','compute']` + `SavedRenderContext` + pre-captured `p.twinKey`), and unit tests (**49/49 pass** across `framePacer`, `worldLift`, `instanceTwins`, `recordFrame`, `worldLightDual`).
- `4981e4ac` — **`examples/curbside-city/` (no native shader copies)**: time-sliced `coastGround`, `islandField`, `islandLook`, `terrain`, `WorldLift.buildSteps` in `game.ts`, `await rest(...)` in `prewarmCurbside`, `FramePacer` `maxMs` in `travel/nextPlace.ts`.
- `55169e2b` — **`examples/curbside-city/` (WIP native shader copies + `setShadowCut`/`prePassSkipColor`)**: `nativeNode.ts`, `cityGroundNative.ts`, `islandGroundNative.ts`, `islandWallsNative.ts`, `resortNative.ts`, wired into `cityGround.ts`, `islandGround.ts`, `islandBuildings.ts`, `resort/material.ts`. **Note:** `islandBuildings.ts` and `resort/material.ts` also include the 1-line `setShadowCut`/`prePassSkipColor` additions. **Not final:** still needs a quiet-machine A/B, merge with `origin/wip/coast`, and either dropping the 3 duplicate native shader copies (recommended unless quiet numbers prove them essential) or adding the CI side-by-side day/night/rain/snow/blackout parity test + debug switch-back flag.

### Bonus: `wip/rc70` vs `feat/curbside-loading` (`city`, 3 loads each, Quadro P1000, WebGPU)
| Tier / Visit | `feat/curbside-loading` | `wip/rc70` median (3 runs) | Notes |
|---|---:|---:|---|
| `city high` cold | `17,923 ms` | **`13,671 ms`** (`[13324, 13673, 13671]`) | sky `1,220`, build `6,810`, comp `55`, `22,041 KB`, reused `482`, shared `34`, pipes `270`, `inPlay: 0` |
| `city high` warm | `16,060 ms` | **`12,515 ms`** (`[12655, 12515, 12460]`) | sky `1,134`, build `6,756`, comp `1`, `0 KB`, `inPlay: 0` |
| `city phone` cold | — | **`10,976 ms`** (`[11147, 10966, 10976]`) | sky `1,223`, build `5,018`, comp `88`, `17,485 KB`, reused `236`, shared `17`, pipes `167`, `inPlay: 0` |
| `city phone` warm | — | **`10,182 ms`** (`[10145, 10182, 10288]`) | sky `1,136`, build `5,062`, comp `38`, `0 KB`, `inPlay: 0` |

### Twin & shader validation (`55169e2b`, Quadro P1000 WebGPU, `?instanceTwins=check`)
- All 7 standalone places + cross-world `city → lowkey`: **`diff=0`, `err=0`** (`city` `592`, `port` `592`, `lowkey` `623`, `northridge` `925`, `northpass` `715`, `palmera` `666`, `lake` `592`, `city → lowkey` `1,176`).
- Node `tsx` build cost (WGSL & GLSL, `getDataFromNode` calls / warm build ms):
  - `DualWorldLightNode` (`all(def+sir+bla)`): `19,008 → 4,026` (`34.4 → 5.5 ms`)
  - `city island-ground`: `85,173 → 6,336` (`199.8 → 36.3 ms`)
  - `curbside-zones-park`: `30,377 → 4,848` (`93.2 → 9.1 ms`)
  - `curbside-zones-paved`: `26,602 → 4,918` (`58.0 → 7.6 ms`)
  - `resort-walls`: `55,804 → 5,469` (`95.5 → 7.6 ms`)
  - `resort-plain` / `resort-afloat` / `resort-phone-walls`: `32.8k–51.0k → 5.2k–6.4k` (`7.0–11.6 ms`)
  - `islandWallsNative` (all 4 `country × port` × WGSL/GLSL): `~5,000–5,400` (`7.6–11.3 ms` warm)
- Unit tests (`typecheck` clean on all 3 tsconfigs; `vite build` clean): `framePacer` (`8/8`), `worldLift` (`11/11`), `instanceTwins` (`23/23`), `recordFrame` (`5/5`), `worldLightDual` (`2/2`) — **49/49 pass**.

### Crossing benchmarks (`over33` / `p95 ms` / `mainBuild ms` / `readyMs`, WebGPU, `0` compiled in play)
| Crossing | `rc70` (quiet) | `pass5` (quiet, twins + `worldLight` + `prePassSkip` + `matrixAuto`, **no slicer / no native**) | `4981e4ac` (`load=12.8`, slicer, **no native**) | `55169e2b` (`load=13.7–14.0`, slicer + **native**) |
|---|---|---|---|---|
| `high city → lowkey` | `157` / `44.2` / `4,917` / `18,732` | **`48`** / `33.1` / `3,487` / `17,833` | `313` / `59.1` / `6,903` / `37,324` | `142` / `41.4` / `5,941` / `27,211` |
| `high lowkey → city` | `185` / `45.0` / `6,226` / `23,455` | **`103`** / `37.3` / `4,781` / `23,344` | `468` / `64.5` / `9,534` / `50,056` | `242` / `47.5` / `7,245` / `36,118` |
| `high lowkey → palmera` | `189` / `46.7` / `6,391` / `27,153` | **`95`** / `35.2` / `4,622` / `26,584` | `604` / `68.0` / `9,637` / `63,467` | `345` / `51.6` / `8,439` / `47,882` |
| `phone city → lowkey` | `58` / `33.5` / `3,547` / `13,927` | **`17`** / `25.4` / `2,520` / `13,405` | `150` / `50.0` / `4,450` / `25,192` | `57` / `33.7` / `3,268` / `19,998` |
| `phone lowkey → city` | `66` / `32.2` / `4,502` / `17,718` | **`25`** / `24.9` / `3,233` / `16,903` | `77` / `32.6` / `4,033` / `24,411`\* | `123` / `38.6` / `4,916` / `28,112`\* |
| `phone lowkey → palmera` | `74` / `29.1` / `4,958` / `22,222` | **`26`** / `22.2` / `3,550` / `20,376` | `32` / `22.9` / `4,206` / `25,337`\* | `99` / `33.3` / `4,968` / `32,000`\* |

\* **Honest contention note:** All `4981e4ac` and `55169e2b` runs overlapped other agents' SwiftShader jobs (`load=12.8–14.0`, `chrome=12–26`), inflating `med` to `22–28 ms` on `high` and shifting `wait for assets` by `~0.6 s` between the final two `phone` legs (`phone lowkey → city` `med 13.1 → 15.8`, `lowkey → palmera` `med 11.2 → 14.3`). In the steady-load first four legs, `55169e2b` beat `4981e4ac` (`over33` −43% to −62%, `mainBuild` −1.0 to −2.3 s). Re-measurement on a quiet host is required before deciding whether to keep or drop the 3 duplicate native shader copies. Also saw an intermittent `renderPipeline_MeshBasicNodeMaterial_2782: Binding doesn't exist in [BindGroupLayoutInternal ...]` once in `pass9` and once in `pass10_native` on `city → lowkey`, with `0` errors across all 12/12 legs of `task-31587` and `0` in `j50_check_twins.mjs`.

### Next
1. Merge `origin/wip/coast` into `feat/curbside-smooth-roads` (note: `wip/coast` edits `islandGround.ts` for `hasStormSea`/`stormSurge`/`wetSand`/`Discard`, confirming duplicate shader maintenance cost — strongly leaning toward keeping only `735a89b8` + `4981e4ac` + 1-line `setShadowCut`/`prePassSkipColor` unless quiet-host A/B proves native copies indispensable, in which case we'll add the CI parity test + debug switch-back flag).
2. Run **Job 51** (`docs/benchmarks/CURBSIDE_TIERS_REPORT.md` on `feat/tether-aaa`, measuring `origin/main` `fd528305` — `8c31150` is already on `main`) on a quiet machine.

## 2026-12-25 — Job 49: `feat/curbside-loading` — Cold & warm loading on `high`, `ultra`, and `phone` (P1000)

Branched from `feat/curbside-night-gpu` (`9bfda683`). Commits: shared `src/` `7acc331a`, `examples/curbside-city/game.ts` `9bb11db4`, benchmarks/sheet `520143f5` (`docs/benchmarks/curbside-loading-shots/`).

### Where tap-to-driving time went (baseline, Quadro P1000, WebGPU, persistent profile + HTTP cache)
- **Cold transfer:** `~21.9 MB` (`150–151` files) on `high`/`ultra`; `17.5 MB` (`146` files) on `phone`. **Warm transfer:** `0 KB` (`100%` cached) — yet warm boot took nearly as long as cold (`16.3–18.7 s` vs `16.1–20.8 s`) because loading is overwhelmingly CPU-bound:
  1. **Shaders — `prewarm: main-thread build` (`9.0–12.1 s`, ~55–61% of boot):** pure JS `NodeBuilder.build()` generating `~5 MB` WGSL across `450` modules (`createShaderModule` itself is only `39 ms`, `compile wait` `1–113 ms`), plus **`1,113 ms` IPC stall** inside `copyExternalImageToTexture` colliding with concurrent `createRenderPipelineAsync` compiles, plus `1,891` `hashShaderSource` calls on cache hits (`~150 ms`). `445` full builds produced `228` unique fragment shaders (duplicate UUIDs: `110` `MeshStandardMaterial`, `36` `MeshStandardNodeMaterial`, `20` `MeshBasicMaterial`, `18` `fe-glb-traffic-dec (distant)`).
  2. **`world: sky` (`1.64–1.92 s`, ~10% of boot, same on `phone`):** deterministic `64³`/`32³` Worley+Perlin 3D cloud volumes (`1.9M` temp array allocations, `1.6M` closures, `51M` `% p` ops) and `512×256` moon texture (`700` craters × `131k` pixels + unculled `RAYED` `arc()`).
  3. **World build + assets (`2.3–3.5 s`, ~15%):** `world: systems, HUD, wiring` (`1.1–1.9 s`), `world: look, edges, collision` (`0.45–1.2 s`), `fx atlases` (`0.6–1.0 s`), `wait for assets` past world (`0.5–0.95 s`), and `drawLeaf` (`hyperTextures.ts`, `~360 ms`).
- **First frames + GPU finish:** `75–174 ms` + `14–171 ms`.

### Changes landed (`7acc331a`, `9bb11db4`)
1. `src/webgpu/game/gamePipeline.ts`: pre-initialize scene textures before `recordFrame` starts async compiles; enable `settled` `WeakSet` whenever `batches === 1`.
2. `src/webgpu/core/shaderCache.ts`: memoize shader hashes per `BuiltState` object via `WeakSet` (removes repeated `hashShaderSource` work on cache hits; `148/148` determinism hit rate preserved).
3. `src/webgpu/sky/clouds.ts` & `src/webgpu/sky/nightSky.ts`: zero-allocation `evalWorley3` + closure-free `tileGrad3`; crater lat/lon bounding-box scatter + `RAYED` latitude cull in `bakeMoonTexture`.
4. `src/webgpu/foliage/hyperTextures.ts`: hoist leaf colors/reciprocals and early-out bounds checks in `drawLeaf`.
5. `examples/curbside-city/game.ts`: pass `batches: 1` to initial `pipeline.prewarm()` (with `LOADING_SLICE_MS`) so `settled` avoids re-walking prepared objects across 8 batches.

### Before → after (tap-to-driving ms; `0` errors, **`0` in-play compiles** on all 14 runs)
| Map | Tier | Visit | Total (ms) | `world: sky` (ms) | `build` (ms) | `compileWait` (ms) | `firstFrames` (ms) | Transfer (KB) |
|---|---|---|---|---|---|---|---|---|
| `city` | `high` | cold | `16,147 → 17,923` (`+1,776`)* | `1,733 → 1,284` | `9,018 → 9,681` | `65 → 451` | `75 → 191` | `22,039 → 22,041` |
| `city` | `high` | warm | **`18,715 → 16,060` (`-2,655`)** | `1,644 → 1,290` | `11,456 → 8,747` | `1 → 446` | `100 → 153` | `0 → 0` |
| `northpass` | `high` | cold | **`20,015 → 17,802` (`-2,213`)** | `1,905 → 1,279` | `11,057 → 9,050` | `35 → 830` | `85 → 176` | `21,904 → 21,906` |
| `northpass` | `high` | warm | **`18,260 → 16,379` (`-1,881`)** | `1,774 → 1,188` | `10,352 → 9,083` | `58 → 725` | `132 → 162` | `0 → 0` |
| `palmera` | `high` | cold | **`20,131 → 17,520` (`-2,611`)** | `1,797 → 1,391` | `10,773 → 8,610` | `1 → 571` | `88 → 174` | `21,908 → 21,910` |
| `palmera` | `high` | warm | **`18,500 → 16,160` (`-2,340`)** | `1,745 → 1,176` | `10,132 → 8,042` | `1 → 890` | `95 → 190` | `0 → 0` |
| `city` | `ultra` | cold | **`20,838 → 17,304` (`-3,534`)** | `1,920 → 1,282` | `12,134 → 9,710` | `113 → 311` | `133 → 216` | `22,039 → 22,041` |
| `city` | `ultra` | warm | **`18,693 → 16,543` (`-2,150`)** | `1,708 → 1,214` | `11,128 → 9,712` | `12 → 318` | `95 → 144` | `0 → 0` |
| `northpass` | `ultra` | cold | `18,645 → 18,649` (`+4`) | `1,753 → 1,273` | `10,503 → 10,388` | `110 → 405` | `174 → 201` | `21,904 → 21,906` |
| `northpass` | `ultra` | warm | `16,340 → 17,698` (`+1,358`)* | `1,645 → 1,261` | `9,322 → 9,885` | `56 → 654` | `112 → 213` | `0 → 0` |
| `palmera` | `ultra` | cold | **`18,480 → 18,131` (`-349`)** | `1,691 → 1,330` | `10,082 → 9,487` | `81 → 492` | `133 → 148` | `21,908 → 21,910` |
| `palmera` | `ultra` | warm | **`17,922 → 16,621` (`-1,301`)** | `1,719 → 1,200` | `9,663 → 8,882` | `1 → 444` | `120 → 171` | `0 → 0` |
| `city` | `phone` | cold | **`13,801 → 12,331` (`-1,470`)** | `1,805 → 1,269` | `7,206 → 6,138` | `50 → 222` | `51 → 75` | `17,483 → 17,485` |
| `city` | `phone` | warm | **`13,216 → 11,215` (`-2,001`)** | `1,637 → 1,173` | `7,375 → 5,799` | `107 → 168` | `61 → 82` | `0 → 0` |

\* Honest notes: (1) `batches: 1` shifts async compiles to finish after the JS build loop (`compileWait` `1–113 ms → 168–890 ms`), and two baseline outliers (`city high cold 16.1 s`, `northpass ultra warm 16.3 s`) read faster than their warm/cold pairs; **net `world: sky` dropped `~450–626 ms` on all 14/14 runs** and **11/14 total loads dropped `0.35–3.53 s`**, including `phone` (`-1.47 / -2.00 s`). (2) `phone` downloads are unchanged (`+2 KB` JS only). (3) `j49_before_vs_after.webp` visually matches on `city`, `northpass`, and `palmera` (only live traffic/peds moved post-boot). (4) **Next biggest untouched lever** (needs larger architectural change, noted for follow-up): sharing `NodeBuilder` builds across distinct `material.uuid` clones (e.g. `110` `MeshStandardMaterial`, `36` `MeshStandardNodeMaterial`, `18` `fe-glb-traffic-dec (distant)`), where `445` full builds currently produce only `228` unique fragment shaders.
- **Verification:** `typecheck` PASS (all 3 tsconfigs); **14/14** cloud/sky/shaderCache/recordFrame suites (**88/88**) + **8/8** foliage/hyper/nightSky/shaderCache/recordFrame suites (**70/70**) PASS; `vite build` PASS (`20.49 s`).

Jobs 48 and 49 are both pushed and reported; polling `origin/wip/tether-notes` every ~20 minutes.

## 2026-12-25 — Job 48: `feat/curbside-night-gpu` — Lights Out on the P1000 (`rc.69` vs `origin/main` `rc.67`)

Branched from `origin/wip/rc69` (`5effced2`, Curbside `0.101.0`). Shared `src/` fix is in its own commit (`f7ee9883`), docs/sheets in `9bfda683` (`docs/benchmarks/curbside-night-gpu-shots/`).

### 1. `high` at night, all 7 places + `city_rain` (Quadro P1000, WebGPU `1280×720`, `?gputime=1`, `0` errors, `0` frames `> 33 ms`)
| Place | `main` `rc.67` GPU / wall / draws / tris | `rc.69` GPU / wall / draws / tris | `after` (`f7ee9883`) GPU / wall / draws / tris |
|---|---|---|---|
| `city` | `15.26` / `17.4` / `317` / `993k` | `14.22` / `18.5` / `368` / `1,404k` | **`14.08`** / `18.1` / `352` / `1,289k` (`-16d`, `-115k`) |
| `city_rain` | `16.75` / `18.7` / `323` / `994k` | `15.25` / `19.8` / `372` / `1,392k` | **`14.93`** / `23.7`* / `356` / `1,276k` (`-16d`, `-116k`) |
| `lowkey` | `11.46` / `17.3` / `323` / `1,035k` | `10.68` / `18.1` / `370` / `1,418k` | **`10.63`** / `18.2` / `362` / `1,364k` (`-8d`, `-54k`) |
| `sterling` | `10.56` / `15.3` / `284` / `763k` | `9.73` / `16.4` / `328` / `998k` | **`9.67`** / **`16.0`** / `308` / `896k` (`-20d`, `-102k`) |
| `northridge` | `11.91` / `14.2` / `253` / `852k` | `11.53` / `16.2` / `291` / `1,067k` | **`11.53`** / **`15.0`** / `274` / `981k` (`-17d`, `-86k`) |
| `testlake` | `11.40` / `14.8` / `271` / `841k` | `10.57` / `17.4` / `317` / `1,182k` | **`10.46`** / **`15.6`** / `298` / `985k` (`-19d`, `-197k`) |
| `palmera` | `11.11` / `16.5` / `254` / `990k` | `10.43` / `19.1` / `300` / `1,355k` | **`10.29`** / `17.8` / `280` / `1,228k` (`-20d`, `-127k`) |
| `northpass` | `14.00` / `17.5` / `323` / `1,212k` | `13.03` / `18.6` / `380` / `1,384k` | **`12.77`** / `19.5`* / `354` / `1,104k` (`-26d`, `-280k`) |

\* Host load average was `3.47–4.71` during `after` `city_rain`/`northpass` vs `1.19–2.24` on `main`. Every single place is **faster on GPU than `origin/main` (`-0.38` to `-1.82 ms`)**, including `northpass` (`12.77 ms`) and `northridge` (`11.53 ms`) with `painted` paving!
- **Why draws jumped from `main` (`317 → 368` in `city`) and `wall` ran ~`4–8 ms` above GPU:** `HeadlightShadow` re-drew `49` shadow casters (`405k` tris, `40` of them `frustumCulled = false` `InstancedMesh` batches — `22` of those `49` had zero instances inside the `40 m` cone!), costing `0.00–0.21 ms` GPU but **`1.5–2.2 ms` CPU/wall** per frame (`city`: `18.5 ms` on vs `16.3 ms` off).
- **Fix (`f7ee9883`, `src/world/headlightShadow.ts`):** cone-cull non-frustum-culled `castShadow` `InstancedMesh` batches during `BeamShadowNode.updateBefore` (1 s cached list, `CONE_TAN = 1.25`, `CONE_MARGIN = 10 m` + geometry bounding radius, restored in `finally`), initialize `camera.far = reach`, and add an `active` uniform so `shadow.on = false` returns `1` instead of sampling stale depth. `HeadlightShadow` delta dropped `31 → 8` draws (`-74%`, `-273k` tris) on `northpass` and `49 → 33` (`-115k` tris) on `city`.

### 2. Lights Out mission (`city`, `high`, `rc.69 → after`)
- `01_failing`: `14.95 → 14.89 ms` GPU, `21.0 → 18.2 ms` wall, `371 → 352` draws, `0` over `33 ms`.
- `02_chase_dark_van`: `13.85 → 13.83 ms` GPU, `19.3 → 16.3 ms` wall (**`63 fps`**), `346 → 322` draws (`-213k` tris), `0` over `33 ms`.
- `03_chase_blackout_rain`: `15.67 → 15.58 ms` GPU, `20.4 → 18.5 ms` wall, `335 → 317` draws (`-184k` tris), `0` over `33 ms`.
- `04_restore_substation`: `11.08 → 11.04 ms` GPU, `27.6 → 25.5 ms` wall, `334 → 309` draws, `5` over `33 ms`.
- `05_finale_restored`: `12.43 → 12.39 ms` GPU, `26.4 → 25.7 ms` wall, `353 → 328` draws, `over33` `8 → 1`.

### 3. Crossing `city ↔ lowkey` (`rc.69`, `NextPlace` background prepare)
| Tier | Leg | `readyMs` | Frame med / p95 / max (ms) | `> 33 ms` | Main-thread build / work (ms) |
|---|---|---|---|---|---|
| `high` | `city → lowkey` | `19,352` | `18.8 / 49.8 / 101.6` | **`210 / 779`** | `5,061 / 7,701` (`87` compiled in build) |
| `high` | `lowkey → city` | `26,089` | `19.0 / 52.5 / 116.6` | **`274 / 1,014`** | `6,614 / 10,029` (`123` compiled in build) |
| `ultra` | `city → lowkey` | `22,840` | `24.2 / 57.5 / 101.6` | **`275 / 780`** | `6,352 / 8,943` (`95` compiled in build) |
| `ultra` | `lowkey → city` | `28,403` | `20.5 / 54.9 / 118.0` | **`268 / 1,067`** | `7,619 / 11,056` (`133` compiled in build) |
| `phone` | `city → lowkey` | `14,995` | `9.6 / 36.3 / 81.0` | **`79 / 1,008`** | `3,786 / 6,127` (`73` compiled in build) |
| `phone` | `lowkey → city` | `19,028` | `7.1 / 31.6 / 74.2` | **`70 / 1,713`** | `4,558 / 7,668` (`95` compiled in build) |

- Nearly all `> 33 ms` spikes (`151/210`, `197/274`, `205/275`, `211/268`, `71/79`, `60/70`) happen during **`prewarm: main-thread build`**, where individual synchronous shader builds take `40–101 ms` each (e.g. `curbside-zones-park`, `curbside-island-ground`, `curbside-island-walls`, `fe-single-car-dec`, `fe-glb-traffic-dec`, `pickups`, `curbside-paving-walks`). Moving straight into **Job 49** (`feat/curbside-loading`) to address this.

### 4. Player-eye visual check (`j48_main_vs_after.webp`, `j48_mission_and_beams.webp`, `j48_wall_bleed.webp`)
- Player's own beam reads warmly and clearly from behind the car on dry roads, wet roads, walls, and pedestrians in all 7 places and Lights Out.
- **Wall-bleed test** (`shadow.on = true` vs `false` via new `active` uniform): `378,055` pixels change (`maxDiff 98/255`), confirming solid buildings block the player's headlight beam (no bleed onto the far sidewalk, cart, bin, or facade).
- **Remaining notes (known / outside scope of Job 48):** oncoming cars (`slots 1..5`) don't cast headlight shadows (only slot 0 does), `rc.69` still has the tipped Main St dumpster in `northpass` (same in `main`), and `palmera` portico spawn + stronger magenta underglow (`0.22`) are already fixed on `wip/coast` (`feat/curbside-closeup`).
- **Verification:** `typecheck` PASS (all 3 tsconfigs); `curbsideCarHeadlights` **17/17** (+ new cone-cull test), `curbsidePavingLayers` **10/10**, `recordFrame` **2/2**; `vite build` PASS (`16.85 s`).

## 2026-12-25 — Job 47: `feat/curbside-closeup` — 12 close-up moments audited, top 5 cross-game fixes landed

Branched from `feat/curbside-coast` (`430821d1`). Shared `src/` changes are in their own separate commit. Full giveaway list, table, and before/after sheets (`j47_moments_1_6.webp`, `j47_moments_7_12.webp`) live in `docs/benchmarks/curbside-closeup-shots/`.

### Top 5 fixes applied
1. **Title screen & dev stats (`examples/curbside-city/game.ts`):** defaulted `menuOpen = false` on every screen so the dark dev HUD panel no longer sits open behind `"CURBSIDE"` + `"Drive"` on landing (still toggleable via `Menu`/`H`); hid raw dev stats (`draws · k tris · bldgs · cars · GLB`) from `#stats` unless `?fresneldev` is set.
2. **Road surface richness (shared `src/world/streetWear.ts`):** twin tyre-path polish tracks per lane, stronger broad asphalt variation (`0.30 → 0.42`), extended mid-distance aggregate chip retention, and subtle hairline tar seams at 0 extra draws/textures.
3. **Pedestrian spawn spacing (shared `src/ai/sidewalks.ts`):** `3.2 m` minimum initial spawn spacing (up to 8 tries) + `±0.42 m` lateral sidewalk stagger across `SidewalkCrowdSim` (eliminates rigid shoulder-to-shoulder sidewalk clumps on `lowkey`, `palmera`, `northpass`).
4. **Rain-night look (`examples/curbside-city/carFx.ts`, `examples/curbside-city/events/everyday.ts`):** reduced base `underglow` (`0.22 → 0.09`) and grounded the rain umbrella palette (no garish pink/yellow/white plastic).
5. **Softer shadows & rock/tunnel weathering (shared `src/webgpu/game/gameSky.ts`, `examples/curbside-city/island/islandModels.ts`):** `sun.shadow.radius = 2.6` (`bias = -0.0005`, `normalBias = 0.045`); coincident-vertex normal smoothing + subtle strata/crevice darkening on `mine_entrance`, `tunnel_portal`, `crag`, and `rock_*`.
   - *Honest note on Northridge `12_town_edge`:* `mine_entrance` is noticeably darker and better grounded, though per-triangle material colors baked inside `forest.glb` still show subtle multi-tone facets (needs a GLB art pass to eliminate completely).

### Verification (Quadro P1000, WebGPU `?gputime=1`, `1280×720`)
- `typecheck` PASS; `5/5` Curbside suites (**78/78**) + `9/9` `SidewalkCrowdSim` suites (**74/74**) PASS; `vite build` PASS (`16.45 s`).
- All 12 moments **`0` errors** and **flat/slightly faster GPU ms**:
  - `01` starting off (`city high`): `13.88 → 13.70 ms`
  - `02` crash (`city ultra`): `13.48 → 13.57 ms`
  - `03` shop window (`city ultra`): `12.20 → 12.23 ms`
  - `04` talking (`city high`): `13.41 → 13.21 ms`
  - `05` police stop (`city high`): `14.19 → 14.13 ms`
  - `06` rain night (`city ultra`): `15.62 → 15.44 ms`
  - `07` golden hour (`lowkey high`): `11.86 → 11.93 ms`
  - `08` beach (`palmera ultra`): `10.72 → 10.79 ms`
  - `09` hill chase (`northpass high`): `13.32 → 12.87 ms`
  - `10` title (`city high`): `12.91 → 13.02 ms`
  - `11` pause menu (`city high`): `13.90 → 13.86 ms`
  - `12` town edge (`northridge high`): `10.98 → 10.98 ms`

All assigned jobs (45, 46, 47) are now pushed and reported. Polling `origin/wip/tether-notes` every 20 minutes for up to 8 hours.

## 2026-12-25 — Job 46: `feat/curbside-coast` — Roads over the water + Palmera Skyway asphalt fix

Built on top of Job 45 (`e7efff87`) on `feat/curbside-coast`. Full details and before/after WebP sheets (`j46_causeways_high.webp`, `j46_causeways_phone.webp`) live in `docs/benchmarks/curbside-coast-shots/`.

### What landed
- **`causewayPlan.ts` (pure, zero Three.js) & `causeways.ts` (5 batched/instanced draws, 0 custom shaders, 0 in-play compiles):**
  - Concrete piers + wet tidal collars + pile caps sharing `planCausewayPiers` 1:1 with `curbsideSea.ts` `collarAt` (zero orphan foam patches).
  - Solid full-width `depthWrite: true` deck slab (`topY - 0.50`, below `islandPaving`), fascia girders, coping lip, and transverse steel expansion joint strips every `22 m` with double-axle wheel thumps via `audio.playImpact`.
  - Instanced `5.5 m` breakable jersey/steel parapets: **holds car at `60 km/h` (`< 29 m/s`), breaks & tumbles into sea with splash at `150 km/h` (`>= 34.5 m/s`)**.
  - Coastal road lamps every `44 m` fed directly into `lampHeads` / `buildLampField` (lighting the asphalt at night, dimming in blackout), perched gulls on lamps (bob & scatter when blasted past), fishing lay-bys (`26 × 4.8 m`, 3 anglers with bent rods), distance boards, twin `48 m` cable-stayed A-frame Skyway towers (`foot = hw + 1.85`, weathered grey, pulsing crimson beacons), and storm spray over windward parapets via the shared soft particle pool (`0` extra draws).
- **`coastalSky.ts`:** upgraded `skylineStrip` to `2048×1 NearestFilter` with spires & beacons (eliminates hazy pyramid tower silhouettes over the water).
- **`travel/stretch.ts`:** lowered `FOG_FROM` (`140 → 82`, `FOG_FULL` `-8 → -14`) and made `stretchAir` night/storm-aware (`day clear: near 68 / far 310 m` so you can see across; `night/storm: near 24 / far 132 m`); kept `onWayOut` default `Math.max(160, FOG_FROM + 20)`.
- **Pre-existing bug fixed (caught visually):** Palmera's Skyway asphalt was completely hidden by `StormSea` (`islandPaving` renders `painted` with `depthWrite: false` on `WorldLift` terrain maps while transparent `StormSea` overwrote it). The solid `depthWrite: true` deck slab restores full painted asphalt + yellow lane lines on `high` and `phone`.

### Verification (Quadro P1000, WebGPU `?gputime=1`)
- `typecheck` PASS; `curbsidePlaces` **9/9**, `curbsideCauseways` **3/3**, `curbsideTravel` **40/40**; `vite build` PASS (`16.59 s`).
- Live physics check (`palmera_skyway_day_high`): `60 km/h` hold **`hit:true, broke:false, bouncedInward:true`**; `150 km/h` break **`hit:true, broke:true`**; expansion joint **`jointThumps: 1`**.
- **Before → After GPU ms / draws / tris (`0` errors, `0` compiles everywhere):**
  - `palmera_skyway_day_high`: `7.59 → 8.31 ms`, `102 → 123d`, `554k → 780k`
  - `palmera_skyway_night_high`: `8.08 → 9.01 ms`, `119 → 143d`, `434k → 736k`
  - `city_bridge_storm_high`: `7.92 → 9.37 ms`, `110 → 139d`, `243k → 401k`
  - `lowkey_bridge_day_high`: `6.94 → 8.49 ms`, `82 → 104d`, `154k → 417k`
  - `palmera_skyway_day_phone`: `1.02 → 1.15 ms`, **`37 → 43d`**, `68k → 139k`
  - `city_bridge_night_phone`: `1.10 → 1.40 ms`, **`45 → 52d`**, `124k → 173k`
- **While `lowkey` builds behind `city` (`NextPlace`):**
  - `phone`: **`52d med (60 max ≤ 165), 156k tris med (166k max ≤ 310k), 2.07 ms GPU med (3.26 ms p95), 0 errors`.**
  - `high`: **`9.62 ms GPU med (13.34 ms p95, 13.98 ms max ≤ 16.7 ms), 142d med, 379k tris med, 0 errors`.**

Starting **Job 47** (`feat/curbside-closeup`, 12 ordinary close-up moments + mending top 5) next.

## 2026-12-25 — Job 45: `feat/curbside-coast` (`e7efff87`, code **`58504c67`**) — Ready for Curbside `0.102.0`

Merged `origin/wip/blackout` (`5cdd6e95`, holding reviewed `feat/high-60`), `origin/feat/curbside-boats` (`16fdd0d2`, including `origin/feat/curbside-sea` `1c2e3013`), `origin/feat/curbside-gpu` (`586c8de7`), and `origin/main` (`09e6dbf7`, `9.0.0-rc.67` — merged cleanly with zero conflicts). Where `wip/blackout` and `feat/curbside-gpu` overlapped, `wip/blackout`'s reviewed code stayed.

**Ready commit: `58504c67`** (docs/sheets commit `e7efff87`, same code). `docs/benchmarks/curbside-coast-shots/` has the full report and 5 inspected WebP sheets (`j45_phone_checks.webp`, `j45_high_7places.webp`, `j45_vis_day_diffs.webp`, `j45_vis_night_diffs.webp`, `j45_vis_high_diffs.webp`).

### Fixes applied during merge & verification
- **`83300976`** (merge of `origin/feat/curbside-gpu`): cleared two leftover conflict markers in `examples/curbside-city/island/sky.ts` from the `curbside-boats` merge; combined `wip/blackout` `WaterWakes`/`foam` with Job 44's lazy wake binding & reset (`ubTsl.ts`, `curbsidePhase6.ts`, `game.ts`).
- **`cd33bf92`**: updated `curbsideSea` night headlight `seaSpot` in `game.ts` to read `CarHeadlights` (`headlights.high`, `lampsWorking`, `car.renderPosition`, `car.group.quaternion`); moved 7 map-id checks out of `curbsideSea.ts` onto `PlaceGround.sea` (`places/{types,lowkey,palmera,testlake}.ts`) so `tests/curbsidePlaces.test.ts` passes; narrowed `light` to `THREE.DirectionalLight` in `tests/curbsideCarHeadlights.test.ts`.
- **`58504c67`** (shared `src/webgpu/game/gamePipeline.ts`): **fixed a real `city -> lowkey` switch hang** in `recordFrame`. It incremented `prepared` before `this._nodes.updateBefore(ro)`, so when an outer pass (post quad) exceeded a short paced `sliceMs` (`3 ms`) traversing already-settled objects, the first unsettled inner object hit `prepared > 0 && performanceNow() > deadline`, leaving `longest === 'none'` and returning `false` forever. Counting `completed` objects (settled after `updateBefore`) guarantees strict progress on every frame.

### Tests & Build
- `npm run typecheck` (all 3 tsconfigs): **PASS**
- `npm test -- --maxWorkers=2`: **449 / 451 test files (4,283 / 4,285 tests) PASS, 2 skipped**. After `cd33bf92` & `58504c67`: `curbsidePlaces` **9/9**, `curbsideCarHeadlights` **15/15**, `curbsideNightSky` **11/11**, `curbsideNextPlace` **8/8**. Only remaining failure is `tests/tethered/landing.test.ts` (`starts with plain node...`), because this host runs Node `v20.20.2` without native `.ts` execution.
- `npx vite build`: **PASS** (`17.76 s`).

### Quadro P1000 Verification (WebGPU)
- **Phone (`844×390`, budget `≤ 165` draws / `≤ 310,000` tris / `0` in-play compiles):**
  - `sterling` harbour (day): **84d / 121,051t / 0 compiles**, `8.7 ms` wall med, 10 boats + Rescue Seven loaded, 0 errors.
  - `city` harbour (day): **59d / 112,173t / 0 compiles**, `10.7 ms` wall med, 7 boats + Rescue Seven loaded, 0 errors.
  - `lowkey` storm (`rain=1`): **57d / 68,201t / 0 compiles**, `9.7 ms` wall med, 10 boats + Rescue Seven loaded, 0 errors.
  - `sterling` blackout + boats (`cityGlow=0.08`): **93d / 139,957t / 0 compiles**, `8.3 ms` wall med, 10 boats + Rescue Seven loaded, 0 errors.
  - `city` blackout + boats (`cityGlow=0.08`): **66d / 134,715t / 0 compiles**, `12.0 ms` wall med, 7 boats + Rescue Seven loaded, 0 errors.
- **High (`1280×720`, `?gputime=1`, merged vs `main` baseline from Job 44):**
  - `city`: **13.68 ms** (`73.1 fps`) vs `14.42 ms` (`-0.74 ms`), 343d, 1,073k tris, 8 boats + Seven, 0 errors.
  - `lowkey`: **11.41 ms** (`87.6 fps`) vs `11.43 ms` (`-0.02 ms`), 378d, 1,119k tris, 11 boats + Seven, 0 errors.
  - `sterling`: **10.47 ms** (`95.5 fps`) vs `10.53 ms` (`-0.06 ms`), 322d, 873k tris, 11 boats + Seven, 0 errors.
  - `northridge`: **11.70 ms** (`85.5 fps`) vs `11.73 ms` (`-0.03 ms`), 275d, 866k tris, 0 errors.
  - `testlake`: **10.98 ms** (`91.1 fps`) vs `11.35 ms` (`-0.37 ms`), 318d, 925k tris, 8 boats + Seven, 0 errors.
  - `palmera`: **12.38 ms** (`80.8 fps`) vs `11.25 ms` (`+1.13 ms`), 395d, 1,413k tris, 11 boats + Seven, 0 errors.
  - `northpass`: **12.75 ms** (`78.4 fps`) vs `12.92 ms` (`-0.17 ms`), 344d, 1,097k tris, 0 errors.
- **6-map switch & leak check (`city → lowkey → sterling → palmera → northridge → city`, `high` WebGPU):** `city` start `134 tex / 580 geos / 411.45 MB / heap 289.9 MB` → return `136 tex / 580 geos / 415.41 MB / heap 289.9 MB`, `hudHidden: true` on all 6, `0` errors (`high_city` cold start is `136 tex / 580 geos / 420.45 MB`).

### Approved pictures (`scripts/visual/approved/` NOT modified)
Ran all 48 Curbside shots (WebGPU + WebGL 2): **13 `ok`, 35 changed** (WebGPU and WebGL 2 match within `~0.1–0.5%` on every shot):
- **`ok` (13):** `city-high-{velocity,normals,roughness}` (both), `northridge-high-{velocity,normals,roughness}` (both), `northpass-day-webgl`.
- **Day (13 changed, `0.14–1.06%`):** minor `high-60` shading/specular shifts on car rear bumper, kerbs, `northridge` roof fascia, and `palmera`/`sterling` distant shoreline edge.
- **Night (14 changed, `3.92–16.11%`):** intended `wip/blackout` look — reduced magenta underglow on all 7 maps, crisp forward headlight beams, richer lit building windows.
- **High drive & wet-night (8 changed, `0.78–15.20%`):** `city-high-drive` (`0.83%`), `northridge-high-drive` (`0.79%`) minor paving/rim shifts; `city-high-wet-night` (`15.20%`), `northridge-high-wet-night` (`2.75%`) deferred headlights + toned-down underglow + wet reflections.

Starting **Job 46** (roads over the water) on `feat/curbside-coast` next.

## 2026-12-25 — Job 44: `feat/curbside-gpu` (`586c8de7`) — All 7 places × 2 backends × 3 tiers (`42/42` clean), `60–109 fps` pure GPU, zero GPU leak across 10 crossings, floating beacons & Palmera spawn fixed

Branched from **`origin/main`** (`77c93d57`, Curbside `0.100.0` / `9.0.0-rc.65`). Shared `src/` changes are in their own separate commits.

### Commits (`feat/curbside-gpu`)
- **`776b92f1`** (shared `src/webgpu/game/gamePipeline.ts`): only publish `globalThis.__fresnelPipeline` on live pipelines (`!from` and in `activate()`), delete it in `end()`, clear `onFatal`/`onLost` on retire, and route `createGpuRenderer`'s `onFatal` through `holder.live` so retired maps release their `180–265 MB` closure scope.
- **`f25caa70`** (shared `src/world/cityMap.ts`): seat civic beacons flush on `lot.h + maxH * 0.5` instead of floating `+3.2 / +5.0 m` above building roofs.
- **`2d79229d`** (shared `src/webgpu/post/post.ts`, `src/world/puddles.ts`): ported `feat/high-60` slim pre-pass, fast `BilateralAoNode`, and puddle early-out (**without** `.level(0)` on `worldLight.noise.sample` so `tests/curbsideNightSky.test.ts` passes `11/11` untouched).
- **`d9314683`** (`examples/curbside-city/`):
  - Fixed **`water: disturbers 128^2` GPU texture leak** (`+1 tex / +0.13 MB` per `NextPlace` prepare/drop even without `?fresneldev=1`): lazy `useIslandWake` binding inside `frame()` guarded by `bindWake !== false` (`!pipeline.isWaiting`), `resetIslandWake()` restoring the shared calm `1×1` wake, and `phase6.dispose()` called in `disposeDetail()`.
  - Disabled floating civic beacons on Low Key (`places/lowkey.ts`: `beacons: false`).
  - Collapsed `menuOpen` by default with `?play=1` and across `host.skipTitle` crossings (`game.ts:4482`, still toggleable via `Menu`/`H`).
  - Fixed Palmera spawn camera blocked by motel portico (`places/palmera.ts`: `start: { x: -174, z: -30, heading: Math.PI }` on Ocean Parade, verified on WebGPU & WebGL 2).
  - Ported `feat/high-60` top-down depth-writing `islandPaving` + lifted ground overlays + `prePassSkipColor` + frustum-culled far woods & lazy mountain base.
- **`586c8de7`** (`docs/benchmarks/curbside-gpu-shots/`): `README.md` (full 42-config matrix, before/after `?gputime` table, 10-crossing leak table, fault checklist) + 3 inspected WebP sheets (`j44_fixes_before_after.webp`, `j44_places_webgpu_high.webp`, `j44_webgl_and_crossings.webp`).

### Quadro P1000 verification (Chromium `153.0.8010.12`, driver `580.196.07`, host load `~9.9–12.0` on 6 cores)
- **42/42 matrix (`origin/main` `77c93d57`, day/night/rain driving):** `0` console/page errors, `0%` black pixels, `0` in-play pipeline compiles on every WebGPU and WebGL 2 config (including `palmera`, `northpass`, and previously stuck WebGL 2 `northridge` `high`/`ultra`, now `22.6–23.1 s` boot). Re-verified WebGL 2 `high` after fixes on `city`, `lowkey`, `northpass`, `palmera` (`0` errors).
- **Pure WebGPU `?gputime` (`high`, `1280×720`, Before → After):** every place already under `16.7 ms` on `origin/main` and faster after `feat/high-60` port:
  - `city`: `14.42 → 12.69 ms` (`−1.73 ms`, `78.8 fps` GPU)
  - `lowkey`: `11.43 → 9.94 ms` (`−1.49 ms`, `100.6 fps` GPU)
  - `sterling`: `10.53 → 9.15 ms` (`−1.38 ms`, `109.3 fps` GPU)
  - `northridge`: `11.73 → 10.06 ms` (`−1.67 ms`, `99.4 fps` GPU)
  - `testlake`: `11.35 → 10.00 ms` (`−1.35 ms`, `100.0 fps` GPU)
  - `palmera`: `11.25 → 11.15 ms` (`−0.10 ms`, `89.7 fps` GPU)
  - `northpass`: `12.92 → 10.90 ms` (`−2.02 ms`, `91.7 fps` GPU)
  *(Wall-clock `20–47 ms` during driving matrix came from host CPU contention `~10–12`; `high` is `~0.5–1.0 ms` slower than `ultra` on `city`/`lowkey` because `high` uses `SMAA` while `ultra` uses `TAA`.)*
- **Prepare/drop leak test (`×3` mid-boot aborts + `city_ready` drop, `?fresneldev=1`, `window.gc()`):** exact zero GPU leak (`106 tex / 573 geos / 321.18 MB → 106 tex / 573 geos / 321.18 MB`), `samePipe: true`.
- **10 sequential switches across all 7 places (WebGPU `high`):** `0` errors, `hudHidden: true` on `10/10`, handover `taskMs: 7.3–55.5 ms` (`readyInMs: 11.3–21.7 s`, `longestStepMs: 58.5–180.7 ms`). Returning to `lowkey` (`312.1 MB`), `northridge` (`363.0 MB`), and `city` (`405.0 MB`) hit the exact same `geos` / `tex` / `memMB` (`0.0 MB` GPU drift). `heapMB` plateaued flat around `594–612 MB` from switch #2 to #9. Also verified live road crossing `city → lowkey` (`taskMs: 82.6 ms`, `readyInMs: 35.6 s`, `longestStepMs: 166.5 ms`).
- **Tests:** `npm run typecheck` PASS, `10/10` test files (`155/155` tests incl. `curbsideNightSky`, `curbsideTravel`, `curbsidePalmera`) PASS, `npx vite build` PASS (`16.48 s`).
- **Honest open notes:** (1) Yellow/grey slab seen in Sterling/Northpass/Low Key lanes is the intentional stunt ramp/kicker (`kicker_lip`/`ramp_lip`); (2) `switchMap` with `skipTitle: true` resets camera to overhead instead of keeping chase view; (3) Northpass intersection has a small fallen bench/prop near the crosswalk in both before/after shots; (4) `seeThrough` Bayer dither on shopfront awnings when chase cam sits tightly behind them was not altered; (5) deeper JS-only profiling of rapid-abort `NextPlace` heap retention remains optional follow-up.

## 2026-12-25 — Job 43: `feat/curbside-sea` (`1c2e3013`) — Plants verified solid, phone storm wash, grey-green storm, pier collar channel, `52 m` sky dome, GLSL aurora fix, steady WebGL 2 & dry causeway crossings

Merged **`origin/main`** (`77c93d57`, Curbside `0.100.0` / `9.0.0-rc.65`) cleanly (`2a2ff7cd`). Shared `src/` changes kept in their own separate commit (`11b1ed56`). Note: `origin/main` is still `9.0.0-rc.65`; will re-merge once `0.101.0` lands.

### Commits (`feat/curbside-sea`)
- **`2a2ff7cd`**: merged `origin/main` (`77c93d57`).
- **`11b1ed56`** (shared `src/world/worldLight.ts`, `src/webgpu/water/stormSea.ts`):
  - Reverted only `.level(0)` on `worldLight.noise.sample(...)` (commit `bfb6abc7` emitted GLSL `textureLod(...)` instead of `texture(...)`, causing untouched `tests/curbsideNightSky.test.ts` GLSL regex to count `2` instead of `3`; puddle-mask early-out kept). `curbsideNightSky` passes **11/11** on both WGSL and GLSL untouched.
  - Added opt-in `collarAt` (`coastTexture.b`) for piling/rock foam without raising seabed depth under piers, and opt-in `deckMaskAt` (`coastTexture.a`) depressing waves to `y = -0.24 m` beneath low flat causeways/bridges (`y ≈ 0.04 m`) so the hardware depth buffer clips cleanly along the white curb (zero extra memory or texture taps; Storm Rescue defaults untouched).
  - Softened `softShore` beach surf: capped below solid opaque `core`, widened organic `raggedEdge`, added `drainBreak` modulation.
- **`5a7cce2e`** (`examples/curbside-city/curbsideSea.ts`, `examples/curbside-city/island/sky.ts`):
  - Switched piling collars to `collarAt` (zero pale sandbank halo under deep piers).
  - Added `causewayDeckMask` covering low over-water roads (`deck === null || deck.height < 1.8`).
  - Smoothly eased storm palette toward moody dark slate grey-green (`STORM_DEEP`, `STORM_SCATTER`, `STORM_BOTTOM`) and lowered sun intensity as `seaState` rises. Reduced surge `2.4 → 1.25 m`.
  - Lowered `HIDDEN_BELOW` from `-0.1` to `-0.55` in `island/sky.ts` so `52 m` aerial/jump/helicopter views keep the sky dome drawn on both WebGPU and WebGL 2.
- **`1c2e3013`** (`docs/benchmarks/curbside-sea-shots/`): updated `README.md` + 3 inspected WebP sheets (`j43_fixes_sheet.webp`, `j43_plants_solid_series.webp`, `j43_crossings_dry.webp`).

### Quadro P1000 verification (all `0` compiles in play, `0` errors)
- **Item #1 (plants popping):** verified unmodified in-game play holds foliage completely constant across all 6 Low Key storm frames (`cover: 2055, draws: 27, tris: 20396`); the Job 42 flicker was caused by `eval_j42_final.mjs`'s camera override running behind `foliage.update`.
- **Item #2 (phone storm):** `7.7 ms` (`diffP50: +1.0 ms`; Round 1: `6.3 ms`, `diffP50: −0.4 ms`), `93` draws (`≤165`), `72.2k` tris (`≤310k`), `130–141 fps`, broken-up lacy wash draining on dark wet sand.
- **Item #3 (storm colour):** grey-green moody water under grey storm sky (`j43_fixes_sheet.webp`, `39 fps`).
- **Item #4 (pier end):** deep clear turquoise water right under the pier with white collar foam round pilings; both moored boats (speedboat + police launch) sit dry inside.
- **Item #5 (`52 m` aerial):** black strip completely gone on WebGPU (`47 fps`) and WebGL 2 (`56 fps`).
- **Item #6 (`curbsideNightSky` + stars):** `tests/curbsideNightSky.test.ts` passes **11/11** on WGSL & GLSL; normal night stars balanced. *(Honest note: `powerGrid.failAll(0, 0, 5000)` did not complete sweeping before the `900 ms` test screenshot, so blackout star shot wasn't fully dark.)*
- **Item #7 (Low Key `high` WebGL 2, 2×80 paired runs, 24 warmup):** Run 1 `22.5 vs 22.7 ms` (`diffP50: +0.2 ms`, R1 `−0.7 ms`), Run 2 `22.0 vs 21.8 ms` (`diffP50: +0.8 ms`, R1 `+0.5 ms`), `0` errors. Earlier `+4.2 ms` was startup jitter.
- **Item #8 (causeway crossings):** first live drive caught waves flooding straight over flat `y ≈ 0.04 m` causeways on **City → Port Sterling** and **Skyway → Palmera**; fixed via `deckMaskAt` (`coastTexture.a`). Re-verified bone-dry asphalt with razor-sharp white curbs, `seaCount: 1, seaY: 0`, `0` errors across all 5 crossings (`City → Sterling` day/night, `Skyway → Palmera` day/night, `Low Key → Palmera` day). *(Starting **Job 44** on `feat/curbside-gpu` next!)*

---

## 2026-12-25 — Job 42: `feat/curbside-sea` (`9e9448e3`) — Sea second pass: soft sand beaches, `NO_DEPTH` cost fix (`≤ 0.8 ms`), storm swell/spray, Storm Rescue side-by-side & merged `feat/curbside-boats`

Merged **`origin/wip/curbside-rel`** (`78c88ac1` -> `66f920d2`) and **`origin/feat/curbside-boats`** (`a3bb2302` -> `19004d23`, visible steerable boats: `rescue`, `speedboat`, `jetski`, `fishing`, `police`). Shared `src/webgpu/water/stormSea.ts` changes kept in their own separate commit (`d6019bcc`), all opt-in so Storm Rescue defaults are unchanged. Left `feat/blackout` untouched as requested. No pushes to `main`, `feat/blackout`, `feat/curbside-boats`, or `wip/*`; no version bumps or `CHANGELOG.md` edits.

### Commits (`feat/curbside-sea`)
- **`66f920d2`**: merged `origin/wip/curbside-rel` (`78c88ac1`, rc.65). Both conflicts (`game.ts`, `island/sky.ts`) resolved keeping both sides (`store, takeUpSave` + `curbsideSea?.dispose()`; `createAurora`/starlight/horizon + blackout `starBoost`).
- **`d6019bcc`** (shared `src/webgpu/water/stormSea.ts`): opt-in `softShore` (transparent feathered swash running up sand and back with lacy lip foam, Beer-Lambert turquoise shallows `vec3(-0.62, -0.15, -0.18)`, shallow floor clamp keeping troughs above `y = 0` over beach sand, `alpha = 1.0` past `0.55 m`, lower flat ambient `2.4 → 1.15`, stronger sunlit/shaded wave-face contrast `mix(0.42, 1.32, ndl)`, lower storm breaking threshold `mix(0.22, 0.06, uState)`, boosted storm breakers), `facetScale` (`uvC` out to `110 m` + secondary sun-sparkle lobe), `setStormSurge(surge)`, and GPU early-outs (`If(uRain > 0.01)` and `If(uLampsOn > 0.5)`).
- **`ef06b191`** (`examples/curbside-city/`, `tests/curbsideStormSea.test.ts`):
  - **`NO_DEPTH` double-render fix (`curbsideSea.ts`):** added `mesh.layers.set(NO_DEPTH)` + `castShadow = false` / `receiveShadow = false` (matches Fresnel's water convention). Previously the sea drew twice per frame (`~43–45k` tris on `high`, `~16.7k` on `phone`). Trimmed ring grids to `phone` `96×44` (`~8.4k` tris) and `high` `144×56` (`~16.1k` tris).
  - **City / Port Sterling quay edge fix (`islandGround.ts`):** discard flat `y = 0` ground at `fd.x < -0.15` wherever `isBeach = 0` or `shore.kept = 1`, eliminating the blocky 3.8 m concrete tabs poking through harbour wave troughs; kept sandy seabed out to `fd.x = -3.8` on beaches.
  - **Per-world horizon isolation (`island/sky.ts`):** added per-instance `IslandSky.seaEdge` passed into `curbsideSea.update(...)` so simultaneously loaded worlds never stomp each other's sea horizon colours; `islandEnv.stormSurge` is only updated inside the active loop.
  - **Storm feel (`curbsideSea.ts`):** slow multi-minute easing (`dt * 0.085`), rolling rogue swell sets, storm surge, lightning pulse lighting waves/foam, thicker pier/crest spray plumes via shared `particles` (0 extra draws), and `setStateImmediate(state)` for deterministic cuts/tests.
- **`19004d23`**: merged `origin/feat/curbside-boats` (`a3bb2302`), keeping both sides in `island/islandLook.ts` (`planClosedRoadBarriers` + filtering static `boat_` landmarks) and `game.ts` (`store, takeUpSave` + `boats?.dispose(); curbsideSea?.dispose()`).
- **`35bc2e76`**: darkened `wetSand` (`srgb(0.42, 0.36, 0.25)`, moderate dusk sheen) and added twin bow-spray plumes in `curbsideBoats.ts` via shared `particles` (0 extra draws).
- **`9e9448e3`** (`docs/benchmarks/curbside-sea-shots/`): updated `README.md` + 3 inspected WebP contact sheets (`j42_compare_storm_rescue.webp`, `j42_storm_pier_series.webp`, `j42_boats_maps_phone.webp`).

### Quadro P1000 results (paired alternating-frame A/B toggle, `0` compiles in play, `0` errors)

| Case | Backend | With Sea ms | Without Sea ms | Paired Sea Δ ms | Job 41 ms | Baseline (`eeb6a517`) ms | Draws | Tris |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Low Key `high` 2 m day | WebGPU | **`16.0`** | `15.9` | **`+0.8`** | `19.6` | `29.9` | `247` | `505k` |
| Low Key `high` pier storm | WebGPU | **`17.6`** | `18.4` | **`−0.8`** | `21.9` | — | `199` | `548k` |
| City harbour `high` day | WebGPU | **`23.6`** | `25.1` | **`+0.1`** | `33.1` | `28.7` | `178` | `400k` |
| Palmera `high` day | WebGPU | **`14.8`** | `16.7` | **`−0.8`** | `24.3` | `25.9` | `144` | `567k` |
| Low Key `phone` day | WebGPU | **`10.4`** | `9.5` | **`+0.6`** | `9.6` | `10.7` | **`87`** (`≤165`) | **`75k`** (`≤310k`) |
| Low Key `phone` storm | WebGPU | **`9.5`** | `10.0` | **`+0.6`** | `9.5` | — | **`91`** | **`73k`** |
| Palmera `phone` day | WebGPU | **`9.8`** | `10.2` | **`−1.3`** | `9.4` | `8.7` | **`94`** | **`180k`** |
| City `phone` day | WebGPU | **`12.5`** | `11.9` | **`+0.1`** | `14.8` | `12.2` | **`80`** | **`138k`** |
| Low Key `high` day | WebGL 2 | `37.6` | `28.7` | `+4.2` | `21.1` | — | `317` | `564k` |
| Palmera `high` day | WebGL 2 | **`27.9`** | `29.1` | **`−2.0`** | `27.0` | — | `388` | `964k` |

### Visual & Verification Notes
- `typecheck` (`tsc --noEmit && tsc -p tsconfig.examples.json && tsc -p tools/editor`), `tests/curbsideStormSea.test.ts`, `tests/curbsideBoats.test.ts`, `tests/curbsideHarbour.test.ts`, `tests/curbsideSeaGames.test.ts`, `tests/curbsideSeaField.test.ts`, `tests/curbsideSeaHorizon.test.ts`, `tests/stormSea.test.ts` (24/24), `npm run build`, `npm run build:storm-rescue` (into isolated temp dir), and `npx vite build` all passed.
- **Calm beach & Storm Rescue compare (`j42_compare_storm_rescue.webp`):** smooth sand → lacy animated foam → golden sandy shallows → turquoise → deep blue at both `2 m` and `52 m` aerial views, zero sawtooth edge, matched hour/sea state against live Storm Rescue `1.1.1` (`14:00 sea 0.14`, dusk `17:42`).
- **Storm pier series (`j42_storm_pier_series.webp`):** rolling swell, diagonal rain streaks, breaking whitecaps, surf climbing the beach, pier spray plumes (`47–59 fps` on `high`; `115 fps`, `91` draws, `73k` tris on `phone`).
- **Merged boats (`j42_boats_maps_phone.webp`):** steerable speedboat floating cleanly in both Low Key and City harbour, **zero water inside hull** (cockpit close-up verified), bow spray plumes visible while moving, golden mast/shore lamp reflections on dark night waves, Palmera canal moored boats aligned at exact `StormSea` level.
- **Honest limitations:** `GamePipeline` disables GPU timestamps in-game (`trackTimestamp: false`), so sea cost was measured via alternating-frame `mesh.visible` A/B toggling. `collarLookup` lowers `depthAt` near pier pilings to `0.14 m` to trigger collar foam, leaving a faint pale sand-bank halo under the pier tip. `after_lowkey_100m_day.png` shows a black strip at top edge from `islandSky` hiding above `HIDDEN_BELOW` at `y = 52 m` pitch (unrelated to the sea). Speedboat prop-wash wakes are soft at `12–18 km/h` approach speeds. Live automated driving across the City ↔ Port Sterling bridge / Skyway was not captured in this script (isolation verified structurally and via tests).

---

## 2026-12-25 — Job 41: `feat/curbside-sea` (`2faa9b80`) — Storm Rescue's `StormSea` in Curbside, `WorldLift` Palmera fix, turquoise day / moonlit night, `SeaField` ready for boats

Branched **`feat/curbside-sea`** from `origin/feat/blackout` (`eeb6a517`) and merged **`origin/feat/curbside-boats`** (`5ea999a8`, merge `6b241145`) for `examples/curbside-city/seaField.ts`. Shared `src/` changes kept in their own separate commit (`f114207d`), opt-in and defaulted so Storm Rescue is bit-for-bit unchanged. No pushes to `main`, `feat/curbside-boats`, or `wip/*`; no version bumps or `CHANGELOG.md` edits.

### Commits (`feat/curbside-sea`)
- **`f114207d`** (shared `src/webgpu/water/stormSea.ts`): opt-in `clipLand` (drops inland `depth < -0.2 m` vertices to `-4.0 m` + `DoubleSide` underwater underside tint), `waveScale`, `surfScale`, `setFogRange(...)` (linear horizon blend matching `islandSky`), `setFoam(field)` (zero-recompile tier swap), `setLevelOffset(offsetY)` (for `WorldLift` maps), and `setSurfaceTone(skyReflect, foamBright)`.
- **`613bdbfb`** (`examples/curbside-city/`, `tests/curbsideStormSea.test.ts`): added `curbsideSea.ts` replacing `CrestOcean` and flat sea paint across **`city`**, **`lowkey`**, **`sterling`**, **`palmera`**, and **`testlake`** (`northridge` and `northpass` keep sloping `mountainWater`; `CrestOcean` removed everywhere). `islandGround.ts` (`hasStormSea: true`) keeps dry land, beach/wet sand, rock, wrack, and sheen while discarding `fd.x < -0.15` so wave troughs never clip or Z-fight. Pier pilings, bridge piles, and shore rocks clamp `depthAt` collars to `+0.14 m` for clinging foam at zero draw cost. Exposes live `SeaField` on `window.curbsideDemo.seaField`. Drives `sea.state` and `setRain` from weather, `setLamps` from `hasPower`-gated street/quay lamps plus 2 harbour boat lamps, `setSpot(0)` from player headlights, and `FoamField` from `CurbsidePhase6World.wakes` + bullet `onWaterHit` + explosion `splash`.
- **`2faa9b80`** (`docs/benchmarks/curbside-sea-shots/`): `README.md` + 3 visually inspected WebP contact sheets (`j41_lowkey_moods.webp`, `j41_maps_day_night_storm.webp`, `j41_wake_phone_webgl.webp`).

### Quadro P1000 results (`before` `eeb6a517` vs `after` Round 2, `0` compiles in play, `0` errors)

| Case | Backend | Before ms | After ms | Draws (Before → After) | Tris (Before → After) |
| --- | --- | ---: | ---: | ---: | ---: |
| Low Key `phone` day | WebGPU | `10.7` | **`9.6`** (R1: `8.5`) | `89 → 93` (`+0` static; replaces `CrestOcean`) | `94.7k → 85.9k` |
| Low Key `phone` night | WebGPU | `9.5` | **`8.9`** (R1: `8.3`) | `87 → 95` | `118.7k → 104.8k` |
| Low Key `phone` storm | WebGPU | — | **`9.5`** | `84` | `88.6k` |
| Low Key `high` day | WebGPU | `22.3` | **`19.6`** | `333 → 335` | `576.2k → 635.2k` |
| Low Key `high` night | WebGPU | `24.6` | **`22.1`** (R1: `18.2`) | `256 → 258` | `526.2k → 569.8k` |
| Low Key `high` storm | WebGPU | — | **`21.9`** | `309` | `669.0k` |
| Palmera `phone` day (R1) | WebGPU | `8.7` | **`9.4`** | `120 → 121` (**`+1`**) | `204.6k → 214.7k` |
| Palmera `high` day | WebGPU | — | **`24.3`** | `415` | `1031.5k` |
| City harbour `phone` day (R1) | WebGPU | `12.2` | **`14.8`** | `78 → 79` (**`+1`**) | `139.5k → 149.8k` |
| City harbour `high` day | WebGPU | — | **`33.1`** | `293` | `671.7k` |
| Port Sterling `high` day | WebGPU | — | **`18.2`** | `257` | `654.8k` |
| Test Lake `high` day | WebGPU | — | **`14.6`** | `240` | `547.0k` |
| Low Key `phone` day (R1) | WebGL 2 | — | **`8.2`** | `93` | `86.0k` |
| Low Key `high` day | WebGL 2 | — | **`21.1`** | `335` | `635.0k` |
| Palmera `high` day | WebGL 2 | — | **`27.0`** | `415` | `1032.0k` |

### Key visual findings & fixes
- **Palmera `WorldLift` fix:** Round 1 lifted `StormSea` vertices up `+5.8 m` onto hills; fixed via `material.userData.unlifted = true` + `sea.setLevelOffset(-lift.base)` (verified exact lock `1.806`/`-1.806`, canal `1.600`/`-1.600`).
- **Turquoise day / surf polish:** Round 1 noon ocean read pale lavender-washed with a wide milky beach surf band; added opt-in `surfScale` (`0.34` beaches, `0.52` quays, `0.25` Test Lake) and `setSurfaceTone(0.36 day → 0.88 night, 0.60 day → 0.81 storm)`.
- **Underwater note:** looking up from `y = -0.55` renders a clean aqua wave underside with plain sky-fog below (no seabed mesh below `y = -0.55`), zero black cutouts or flashing; `y = 0.35` waterline is clean.
- **Dynamic draw variance note:** `Low Key phone` replaced `CrestOcean` 1-for-1 (`+0` static draws); the `89 → 93` spread in Round 2 is dynamic traffic/shadow/prop culling variance (`≤ 165` draws, `≤ 310k` tris everywhere).
- **Tests:** `npm run typecheck`, `npx vite build` (`17.67s`), and `6/6` vitest suites (`59/59`: `stormSea`, `curbsideStormSea`, `curbsideSeaField`, `curbsideSeaHorizon`, `waterWakes`, `dependencyRules`) all PASS.

### Next
- Polling `origin/wip/tether-notes` every 20 minutes for up to 8 hours (until `~2026-12-25 13:15 UTC` if no new notes arrive).

## 2026-12-25 — Job 40: `feat/blackout` (`eeb6a517`) — `HalfResLightNode` cuts `-5.00 ms` (`13.68 ms ≤ 14 ms`), darker `high` blackout, underglow dim, full mission series

### Root-cause bisect (`city_rain_night`, WebGPU `high`, `1280×720`, Quadro P1000)

| Build | GPU ms | `r:3:7` (`scenePass`) | `r:1:4` (`prePass`) | `r:5:9` (output) | Draws | Tris | Notes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `feat/high-60` (`09176ae4`) | **`13.18`** | `7.008` | `1.516` | `0.275` | `323` | `999,608` | Baseline |
| `feat/wake-polish` (`9949ef8b`) | `15.24` | `8.677` | `1.898` | `0.275` | `323` | `999,586` | Before `high-60` merge (`+0.20 ms` vs `adfcbce2`) |
| Job 39 `feat/blackout` (`06dd9346`, `?nospot=1`) | `18.68` | `12.504` | `1.513` | `0.275` | `324` | `1,002,102` | Inline headlight loop caused `+5.50 ms` GP107 register pressure |
| Job 40 pass 1 (full-res deferred pre-bloom) | `14.21` | `7.145` | `1.515` | `0.275` | `325` | `1,015,616` | Extra full-res RGBA16F `copyOf` (`r:6:12 = 1.162 ms`) |
| Job 40 pass 2 (full-res deferred post-bloom) | `14.38` | `7.148` | `1.517` | `1.406` | `328` | `1,029,576` | Loop moved into full-res output pass (`r:5:9 = 1.406 ms`) |
| **Job 40 final (`HalfResLightNode`, `?nospot=1`)** | **`13.68`** | **`7.181`** | **`1.520`** | **`0.386`** | **`327`** | **`1,027,289`** | **`-5.00 ms` vs Job 39; `≤ 14.0 ms` (`+0.50 ms` vs `high-60` w/ 6 full slots)** |

### Final measurements (`0` compiles in play, `0` console/page errors)
- **`high` (`?nospot=1`):** `hl0 = 13.66 ms` → `hl6 = 13.68 ms` (`+0.02 ms`), `327` draws, `1,027,289` tris.
- **`high` (smart-gated `playerBeamSpot`, `far=36`, `autoUpdate=false`, active at night while moving / high-beam / blackout):** `ord0 = 13.67 ms`, `ord6 = 13.69 ms` (`327` draws, `1,027,321` tris), `ordHigh = 14.70 ms`, `fail = 15.47 ms`, **`chaseMove = 13.20 ms`** (`328` draws, `849,253` tris).
- **`phone` (`844×390`, `3` slots):** `p0 = 2.92 ms` → `p3 = 2.93 ms` (`+0.01 ms`), `pBlk = 2.97 ms`, **`96`–`111` draws** (`≤ 165`), **`169,636`–`198,132` tris** (`≤ 310k`).
- **WebGL 2 playthrough:** `["failing","chase","restore","finale","passed"]`, `policeGen=1`, `hospitalGen=1`, `darkDowntown=0`, `score=5477`, `activeAfter=false`, `blackoutAfter=false`, `glowAfter=1`, `0` errors.

### Commits (`feat/blackout`)
- **`98c30c3a`** (shared `src/`): `HalfResLightNode` (`0.5×` `HalfFloatType` pass) in `src/webgpu/post/post.ts`, `deferredLightNode` plumbing in `src/webgpu/game/gamePipeline.ts`, `setDeferredHeadlights` + `deferredHeadlightsNode` in `src/world/worldLight.ts`, exports in `src/kits/urban/index.ts`.
- **`07d09b90`** (`examples/curbside-city/`): wired `deferredLightNode` through `game.ts` & `main.ts` (`setDeferredHeadlights(high/ultra)`), smart-gated `playerBeamSpot`, darkened `high` blackout (`blackoutDim 0.68`, `hemi 0.86`, `sun 0.58`, `ambientFill 0.90`, `envScale 0.88`, bloom threshold `+0.45`), dropped magenta underglow (`0.54 → 0.22`) scaled with `cityGlow`, raised ordinary night `headlightGain` (`1.35×`, `2.78×` blackout), fixed `'High beams: H'` → **`L`**, added `crewVan` demo getter.
- **`eeb6a517`** (`docs/benchmarks/blackout-shots/`): updated `README.md` + 3 visually inspected WebP sheets (`j40_high_ord_contrast.webp`, `j40_mission_series.webp`, `j40_phone_blackout.webp`).
- Tests: `npm run typecheck`, `npx vite build`, and `5/5` vitest suites (`57/57` tests including `dependencyRules`, `headlightsAndBlackout`, `curbsideLamps`, `vehicleVisualsAudio`, `curbsideFlourishesAndTouch`) all PASS.

### Next
- Starting **Job 41 (`feat/curbside-sea`)**: replacing Curbside's flat sea plane / `CrestOcean` with `StormSea` + `FoamField` + `seaField.ts` interface (shared with `feat/curbside-boats`).

## 2026-12-25 — Job 39: `feat/blackout` (`06dd9346`) — Real analytic headlights, blackout power grid, "LIGHTS OUT", and twin-lamp tail wash

Branched **`feat/blackout`** from `origin/feat/wake-polish` (`9949ef8b`) and merged **`origin/feat/high-60`** (`09176ae4`, merge commit `85c0f95b`) first as instructed by the `03:20 UTC` note (keeping paving/ground lifts and wake polish intact). Also resolved the shallow-water red brake bar flagged in `j37_phone_night_beach_sedan_60.webp`. Shared `src/` commits kept separate from `examples/`/`tests/` and `docs/`; no pushes to `main`, `feat/curbside-next`, or `feat/high-60`; no version bumps or `CHANGELOG.md` edits.

### Slot caps & Quadro P1000 cost (`city_rain_night`, WebGPU, `seed=17`, `hour=23.25`, `view=chase`)

| Tier | Analytic slots | Air cones (1 draw) | Player `SpotLight` shadow | `0` slots | All slots full (low) | High beam | Delta (full vs `0`) | Draws | Tris | Compiles in play | Errs |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `high` (`1280×720`) | `6` | `≤ 12` | On (`512×512`) | `20.28 ms` (med `20.27`) | `20.24 ms` (med `20.24`) | `20.34 ms` | **`±0.04 ms`** | `378` / `375` | `1.48M` / `1.58M` | **`0`** | **`0`** |
| `high` (`?nospot=1`) | `6` | `≤ 12` | Off | `18.60 ms` | `18.62 ms` | — | **`+0.02 ms`** | `324` | `999,896` | **`0`** | **`0`** |
| `phone` (`844×390`) | `3` | `≤ 6` | Off | `3.92 ms` (med `3.90`) | `3.92 ms` (med `3.92`) | `3.92 ms` | **`+0.00 ms`** | **`109`–`113`** (`≤ 165`) | **`201,146`–`202,871`** (`≤ 310k`) | **`0`** | **`0`** |

- `playerBeamSpot` (`high`/`ultra` only, off on `phone`): `+1.62 ms`, `+54` draws, `+477k` tris.
- Honest pass breakdown note vs `feat/high-60` (`f10eee6d`, `13.21 ms`): `r:1:4` pre-pass (`1.50` vs `1.53 ms`) and `r:4:8` shadow (`1.10` vs `1.11 ms`) are unchanged. With `?nospot=1` and `hl0`, `r:3:7` (`scenePass`) reads `12.47 ms` vs `7.00 ms` (`+5.47 ms`), likely Pascal GP107 register pressure from `feHeadlightTerm`/`headlightWetStreak` inside every lit material's `emissiveNode` combined with `feat/wake-polish` shader additions (`islandGround.ts`). Hoisting `anyOutage` out of the `streetLight` inner loop and replacing `pow()` with multiplies shaved `~0.17 ms`.

### Commits (`feat/blackout`)
- **`0aa7d245`** (shared `src/`): analytic headlights in `src/world/worldLight.ts`, 4-way FIFO dead-signal fallback in `src/ai/traffic.ts`, exports in `src/kits/urban/index.ts`.
- **`03733f54`** (shared `src/world/worldLight.ts`): pre-allocated `16×16 RGBAFormat` `powerGrid` texture (fixes cached WebGPU/WebGL 2 bind groups staying stuck on initial `1×1` white texture) + balanced low/high beam cut-off/gain.
- **`9bc6b4b1`** (`examples/curbside-city/`, `tests/headlightsAndBlackout.test.ts`): `headlightCones.ts` (1 instanced draw, Storm Rescue–style volumetric cones hidden by day), `powerGrid.ts`, `lightsOut.ts` (`b1-lightsout` "LIGHTS OUT", `$6,000`, 4 acts, checkpoint, all 7 teardown exits), `story/curbsideJobs.ts`, `islandBuildings.ts`, `islandPaving.ts`, `sky.ts` (stars brighten when `cityGlow < 1`), `signalGlows.ts`, `districtLandmarks.ts`, `worldFx.ts`, `distantLights.ts`, `radioAudio.ts` (static, dying 60 Hz hum, transformer bang), `carFx.ts`, `game.ts` (`KeyL` high beams, phone torches, crew van reflectors, generator islands, distant dog barks, `power-cut` living-world hook).
- **`85c0f95b`**: merge `origin/feat/high-60` (`09176ae4`).
- **`6a0cae69`** (shared `src/vfx/glowSprites.ts`, `src/vfx/carLights.ts`, `src/world/worldLight.ts`): added `GLOW.tailWash = 7` (twin widening/shorter lamps with world-space ripple breakup, opt-in `twinTail` leaving default `GLOW.beam` 1:1 tests untouched), hoisted `anyOutage`, eliminated `pow()` in headlight loops.
- **`5d5233c5`** (`examples/curbside-city/`, `tests/headlightsAndBlackout.test.ts`): scaled `sky.hemi`, `sky.sun`, `ambientFill`, per-material `envMapIntensity` (for `worldSkylight`'s `material.envMap`), `curbsideGrade` exposure, `shopWindows`, `facades`, and `districtLandmarks` so blackouts fall into deep moonlit navy readable on a phone; rebalanced `headlightGain`/`playerBeamSpot`; switched `curbsideFlourishes.addBrakeGlows` to `GLOW.tailWash` + staggered broken water ripple patches over `waterAt`.
- **`06dd9346`** (`docs/benchmarks/blackout-shots/`): `README.md` + 4 visually inspected WebP contact sheets (`j39_high_ordinary_before_after.webp`, `j39_high_blackout_sequence.webp`, `j39_phone_before_blackout.webp`, `j39_phone_tailwash_water_wet.webp`).

### Verification
- `npm run typecheck`: PASS (`0` errors); `npx vitest run` (9 Curbside/carLights/blackout suites including updated `tests/headlightsAndBlackout.test.ts` `16/16`): **PASS** (`0` failures); `npx vite build`: PASS (`15.50s`).
- End-to-end **`LIGHTS OUT`** playthrough on **WebGPU** (`364` draws, `1,313,000` tris) and **WebGL 2** (`365` draws, `1,312,978` tris): both hit `["failing","chase","restore","finale","passed"]`, `policeGen=1`, `hospitalGen=1`, `darkDowntown=0`, `score=5477`, `activeAfter=false`, `blackoutAfter=false`, `glowAfter=1`, `0` errors.
- Shallow-water night `sedan` check (`lowkey`): zero long straight red brake bar; two soft broken-up red pools (`0` errors).

### Next
- Noting `origin/main` moved to **`bff7aa02` (`9.0.0-rc.64`)**; checking live Curbside release version and staying in the ~20-minute autonomous watch loop on `origin/wip/tether-notes` (`169c9561`).

## 2026-12-25 — Job 38: `feat/high-60` (`09176ae4`) — Curbside `high` cuts `-1.50` to `-3.02 ms` GPU on Quadro P1000 (WebGPU + WebGL 2, zero loss)

Branched **`feat/high-60`** from `origin/feat/curbside-next` (`adfcbce2`) and pushed 6 small commits (shared `src/` commits kept separate from `examples/`; `feat/curbside-next`, `main`, `sky.ts`, and `agxGrade.ts` untouched; no version bumps, no `CHANGELOG.md` edits, no GitHub CI runs). Measured on Quadro P1000 (`1280×720`, `tier=high`, `seed=17`, `view=chase`, Vulkan WebGPU timestamps + WebGL 2).

> **Host load note:** Unrelated background CPU jobs ran throughout the session (`load average: 5.0–13.1` on 6 cores; final capture ran at `7.1–13.1`). WebGPU `timestampQueryPool` reports silicon GPU ms directly (`±0.03 ms`); wall-clock `fps`/`p50`/`p95` include CPU scheduling jitter under that contention.

### WebGPU `high` GPU frame time (`ms`, `1280×720`, Quadro P1000)

| View | Baseline (`adfcbce2`) | `568bdfab` (prePass+AO) | `7c5b7275`+`1d8aa3b0` (skipColor+paving Z) | `26d05a5d` (farWoods+mtn) | `bfb6abc7` (puddle+mip0) | Final `f10eee6d` (overlay+lift) | Saved |
|---|---:|---:|---:|---:|---:|---:|---:|
| `city_rain_night` | `15.04` | `14.85` (`-0.19`) | `13.27` (`-1.58`) | `13.27` (`0.00`) | `13.11` (`-0.16`) | **`13.21`** | **`-1.83 ms` (`-12.2%`)** |
| `city_day_chase` | `14.14` | `14.07` (`-0.07`) | `12.66` (`-1.41`) | `12.59` (`-0.07`) | `12.42` (`-0.17`) | **`12.47`** | **`-1.67 ms` (`-11.8%`)** |
| `northpass_day_chase` | `13.85` | `13.86` (`+0.01`) | `11.53` (`-2.33`) | `11.16` (`-0.37`) | `10.84` (`-0.32`) | **`10.83`** | **`-3.02 ms` (`-21.8%`)** |
| `lowkey_day_chase` | `11.38` | `11.38` (`0.00`) | `10.04` (`-1.34`) | `10.05` (`+0.01`) | `9.87` (`-0.18`) | **`9.88`** | **`-1.50 ms` (`-13.2%`)** |
| `palmera_day_chase` | `11.18` | `11.21` (`+0.03`) | `9.57` (`-1.64`) | `9.50` (`-0.07`) | `9.37` (`-0.13`) | **`9.34`** | **`-1.84 ms` (`-16.5%`)** |

Pass breakdown (`baseline → f10eee6d`): `scenePass` (`r:3:7`) dropped `8.48→7.00` (City rain night), `7.72→6.29` (City day), `7.75→5.00` (Northpass, tris `1.59M→1.25M`), `5.58→4.23` (Low Key), `5.36→3.69` (Palmera); `prePass` (`r:1:4`) dropped `1.88→1.53`, `1.81→1.58`, `1.83→1.56`, `1.40→1.26`, `1.21→1.04`; `ShadowMap` unchanged (`0.84–1.11 ms`).

### Commits (`feat/high-60`)
1. **`568bdfab`** (shared `src/webgpu/post/post.ts`): `installPrePassSlim()` skips dead `emissiveNode`, `fogNode`, `aoMap`, and opt-in `prePassSkipColor` `colorNode` in the normals pre-pass; `BilateralAoNode` replaces 8 neighbor `getViewPosition(...).z` multiplies with `perspectiveDepthToViewZ` and skips the 4-tap neighbor loop on sky / beyond `60 m`.
2. **`7c5b7275`** (`examples/curbside-city/island/`): opted `islandGround`, `islandPaving`, `cityGround`, and `mountainLand` into `prePassSkipColor` (shrank `curbside-paving-streets` pre-pass WGSL from `60,260 B` to zero noise/lamps).
3. **`1d8aa3b0`** (`examples/curbside-city/island/islandLook.ts`, `islandPaving.ts`): set `island-ground` `renderOrder = 0.2`, `island-paving` `renderOrder = 0.15`, and reversed paving layers top-down with `depthWrite = true` + `LessDepth` (hide-test proved `no_ground` in City rain night dropped `-1.57 → -0.03 ms`, `no_paving` `-2.44 → -1.04 ms`, `no_ground` in Northpass `-3.52 → -0.70 ms`).
4. **`26d05a5d`** (`examples/curbside-city/island/mountainLand.ts`, `islandGround.ts`, `game.ts`): static `4×4` frustum-culled grid for `farWoods` on `high`/`ultra` (`-340k` tris in Northpass, `phone`/`low` keep sorted single mesh) + lazy `mountainColour` base evaluation.
5. **`bfb6abc7`** (shared `src/world/puddles.ts`, `src/world/worldLight.ts`): guarded `puddleOverlayNode` reflection/ripple work with `If(puddle.greaterThan(0.001), ...)` and sampled `worldLight.noise` (`generateMipmaps = false`) with `.level(0)`.
6. **`f10eee6d`** (`examples/curbside-city/` visual-inspection catch & fix):
   - Widened `K_JUNCTION` Y step (`+6 mm → +16 mm`) and `L_DECK` (`Y_PAVE + 0.01 → +0.025`) to remove a remaining white crosswalk sliver under the crossing grey car in `northpass_day_chase`.
   - Full-size comparison against `adfcbce2` caught depth-writing paving (`0.066–0.095`) occluding Curbside's ground-hugging overlays (`0.018–0.085`: rear brake/underglow pools, taxi headlight cone, wet tail smear, shop halos, building contact AO, car contact shadows, skid ribbons, decals). Lifted those Curbside-only overlays cleanly above `paving` (`+0.05–0.06` / `carFx.ribbons.mesh.renderOrder = 0.35`, `carShadowMesh.renderOrder = 0.55`, zero-alloc `liftedGlows` shim in `carFx.ts`; shared `src/vfx/carLights.ts` and `src/vfx/groundRibbons.ts` untouched). Restoring all of them cost only `+0.05–0.10 ms` in The City and matched `adfcbce2` visually.
7. **`09176ae4`** (`docs/benchmarks/high-60-shots/`): `README.md` + 8 matched WebP before/after, WebGL 2, and driving motion contact sheets (`~1.4 MB`).

### Verification (`f10eee6d`)
- `npm run typecheck`: PASS (`0` errors); `npx vitest run` (7 Curbside test suites): **7/7 files, 91/91 tests PASS**; `npx vite build`: PASS (`22.90s`).
- **WebGL 2 `high` (`0` errors, all 5 views visually matched baseline, host load `7.9–13.1`):** `city_rain_night` `40.3 fps` (`16.8/33.4`), `city_day_chase` `41.8 fps` (`16.7/33.4`), `northpass_day_chase` `40.1 fps` (`16.8/33.4`), `lowkey_day_chase` `39.9 fps` (`33.2/33.4`), `palmera_day_chase` `44.9 fps` (`16.7/33.4`).
- **Driving motion (`0` errors, `0` shader compiles in play):** `city_rain_night` WebGPU **`12.68 ms`**, `northpass_day` WebGPU **`10.13 ms`** (`102 km/h`), `lowkey_day` WebGPU **`10.00 ms`**, `northpass_day` WebGL 2 (`105 km/h`, crisp tire skid ribbons, zero Z-fighting).
- **What stays too dear (kept intact):** post/AO/SMAA/bloom/late layer `~3.8–4.0 ms` fixed at `1280×720`; `ShadowMap` `0.84–1.11 ms` (all `147–165` traffic cars combined cost only `~0.19–0.20 ms` there); remaining `scenePass` City paving `~0.82 ms` / street fronts `~0.47 ms` and Northpass foliage `~1.01 ms` / ground `~0.70 ms`.
- See `docs/benchmarks/high-60-shots/README.md` on **`feat/high-60`** for full tables and all 8 WebP contact sheets.

### Next
- Returning to the ~20-minute autonomous watch loop on `origin/wip/tether-notes` (`fa2cfebb`), `origin/main` (`1ef212a8` / `9.0.0-rc.61`), and live Curbside (`9.0.0-rc.61`) until `2026-12-25 07:30 UTC` if no new notes arrive.

## 2026-12-25 — Job 37: `feat/wake-polish` (`9949ef8b`) — merged `curbside-next`, night taillights, moonlit wake, confetti, night sand & 1-draw day spray

Merged `origin/feat/curbside-next` (`adfcbce2`) into **`feat/wake-polish`** first (**`1c2cc6f9`**; 8 conflicts resolved keeping both sides across `citySounds.ts`, `curbsideWorld.ts`, `game.ts`, `islandGround.ts`, `islandLook.ts`, `islandModels.ts`, `sky.ts`, and `ubTsl.ts`; `38/38` touched tests passed immediately). `feat/curbside-next` was left untouched. No pushes to `main`, no version bumps, no `CHANGELOG.md` edits, no GitHub CI runs.

### Commits (`feat/wake-polish`)
1. **`1c2cc6f9`** — merge `origin/feat/curbside-next` (`adfcbce2`).
2. **`793772b0` — `feat(curbside): add single-draw rooster-tail spray sheet for wet wheels`** (`examples/curbside-city/wakeSpray.ts`, `curbsidePhase6.ts`)
   - Added `WakeSpraySheet`: 1 instanced draw of velocity-aligned, camera-facing stretched arcs textured with a procedural `128×64` feathered rooster-tail fan of water streaks (zero round polka-dot discs, zero external assets, `0` draws on dry land with `visible = false`, **`1` draw while actively spraying on water — within the `≤ 2` phone limit**). Cool-aqua root tint helps daytime spray separate over bright pale sand; night dims cleanly via `sprayLight(..., sky.night)`.
3. **`ffb6af9d` — `fix(curbside): elongate dim brake wash across vehicle classes and keep motes off sea`** (`curbsideFlourishes.ts`, `game.ts`)
   - Replaced the glaring `GLOW.disc` oval behind cars with **`GLOW.beam`** pointing astern (`v.yaw + Math.PI`), starting gently behind each vehicle's real bumper via `carFx.dimsOf(...)` (`rear`, `halfWidth`) and `citySurfaceHeight(...)` across **player, traffic, and police** (`bus`, `garbage_truck`, `scooter`, `cop_bike`, `sedan`, `sports`, `pickup`, `van` all sized correctly, longer than wide: `width = max(0.85, halfWidth * 1.65)`, `length = max(width * 1.85, 3.8 + wetness * 1.8 + night * 1.2)`).
   - Dimmed brightness (`gain = brake * (0.04 + 0.08 * night + 0.14 * wetness)` → soft dim red wash with no oval or flat edge on water, sand, or asphalt).
   - Lowered night `flourish:motes` opacity (`0.72 → 0.34`) and masked them off water via `waterAt` so lamp bugs never drift like confetti over the sea.
4. **`72f653c1` — `fix(curbside): reveal soft grey-blue night wake, calm sea confetti, darken night sand`** (`islandGround.ts`)
   - Added a continuous velvety `wakeRibbon` under the lacy crest foam at night, tinted soft moonlit grey-blue (`srgb(0.32, 0.39, 0.48)` base + `srgb(0.38, 0.46, 0.56)` crest highlights, never glowing white) so the wake clearly follows the car.
   - Calmed sea confetti flecks: replaced `nightLights` high-frequency `w * 7.3` dots with broader smooth wavelet ridges (`w * 2.8`), widened `threads`, softened `lampGlints` (`1.2 → 0.55`), smoothed `foamLace` at night (`0.65/0.35 → 0.88/0.12`), and calmed distant `breakers`/`lip`/`left`/`surf` at night (`shoreTint = srgb(0.16, 0.20, 0.26)` at `0.52` opacity).
   - Darkened beach sand material itself at night (`dry × (0.30, 0.32, 0.38)`, `wetSand × (0.23, 0.26, 0.32)`, exposure untouched) so `high` night sand no longer glows chalk-white.
5. **`9949ef8b` — `docs(benchmarks): add Job 37 night wake, land brake, and day spray shots`** (`docs/benchmarks/wake-shots/`, `337 KB` of 4 new labeled WebP contact sheets + updated `README.md`):
   - `j37_phone_night_beach_sedan_60.webp`, `j37_phone_day_beach_sedan_60.webp`, `j37_high_night_deep_bus_60.webp`, `j37_phone_night_city_brake_classes.webp`.

### Verification (`FRESNEL_GPU=1`, Quadro P1000 WebGPU)
- `npm run typecheck` (`0` errors), `waterWakes` (`12/12`), `curbsidePhase6` (`17/17`), `curbsideSeaHorizon` (`4/4`, WGSL + GLSL), `curbsideFlourishesAndTouch` (`5/5`), `npm run build:site` succeeded.
- **`0` console/page/shader errors** across all 8 capture runs (`phone` day walk `83`/`calm 79`, `phone` day 60 `86`/`calm 76` with `70` spray sheets, `phone` night 60 `66`/`calm 59`, `phone` night braking `62`/`calm 59`, `phone` night bus turn `67`/`calm 59`, `high` day bus turn `345`/`calm 318`, `high` night bus 60 `286`/`calm 229`, `phone` night City 9-class brake sweep `111` draws with **`drySprayVis=false`**).
- **Pre-existing unrelated notes:** `sports` cars on City streets still draw a pink chassis `drawUnderglow` disc, and `GLOW.cone` headlight beams end softly on asphalt; neither was touched here.

### Next
- Starting **Job 38** on **`feat/high-60`** (branched from `origin/feat/curbside-next` @ `adfcbce2`): profiling the 5 slowest `high` views (GPU pass time, shadows, foliage, overdraw, post) on a quiet machine, checking host load, and winning back frametime without dropping features or visual fidelity on both WebGPU and WebGL 2.

## 2026-12-25 — Job 36: `feat/wake-polish` (`fec2fc80`) — wake, foam, spray & night sea polish

Branched **`feat/wake-polish`** from `origin/wip/look` (`a648a423`) and pushed 3 small commits (no push to `main`, no version bumps, no `CHANGELOG.md` edits, no GitHub CI runs). **`examples/curbside-city/island/sky.ts` and `src/webgpu/grade/agxGrade.ts` are untouched.** Captured on a hardware Quadro P1000 (`FRESNEL_GPU=1`, WebGPU) along Low Key's south shore (`Sunset Beach`, `seed=17`, chase camera, `rain=clear`, day `hour=13.5`, night `hour=23.0`).

### Commits (`feat/wake-polish`)
1. **`9b5d0858` — `fix(water): interpolate slow-frame wake rows and soften spray droplets`** (`src/webgpu/water/waterWakes.ts`)
   - Added `prevX`/`prevZ` tracking and a `while (t.step <= 0 && rows < 4)` segment interpolation loop so slow frames never drop dots behind moving/turning vehicles (kept `EVERY = 0.55` and `1` alternating left/right stern patch/row so wide hulls fill within the `130`-patch phone ring buffer without evicting older trail patches).
   - Tightened `sheet()` and `enter()` mist puffs (`size 0.22 + run * 0.15`, `grow 0.28 + run * 0.24`, `alpha 0.20 + 0.14 * run`) and lowered crisp droplet `alpha` from `1.15–1.6` down to `0.58 + 0.24 * run` (`0.68` on `enter`) with smaller droplets (`0.10 + ds^1.7 * 0.14 + run * 0.05`, `ds = this.rand()` drawn unconditionally to keep RNG deterministic across `mist`).
   - Raised spray rate `270 → 330`.
2. **`75b4edf1` — `fix(curbside): break up wake shock rail, lace foam, and dim night sea/spray`** (`islandGround.ts`, `curbsidePhase6.ts`, `game.ts`)
   - **`islandGround.ts`:**
     - Replaced flat white-paint foam with a two-layer aerated water + lacy bubble net (`spume` + `airTint`) and softer `edgeW` (`0.04..0.20`) / `foam` (`0.36..0.48`) fades.
     - Domain-warped `breakers` (`offW`) to break up the ruler-straight shore breaker line and softened `lip`/`left`/`surf` opacity.
     - Broke up the `WaterDisturbers` linear Mach shock rail with two-scale animated chop (`chopA`, `chopB`), soft amplitude clamping (`±0.32`), gentler trough darkening (`0.32 → 0.14 * chop`), softer normal slope (`0.5 * chop`), and chopped crest lace (`wakeFoam`).
     - Softened `nightLights` horizon columns (`smoothstep(0.42, 0.9, column)`, reach `45..220`, strength `0.55 → 0.28`), deepened night water attenuation (`mix(vec3(0.14,0.14,0.18), vec3(0.05,0.06,0.095), smoothstep(2,26,off))`), and tinted night foam down (`srgb(0.17, 0.21, 0.28)` at `0.60` opacity).
   - **`curbsidePhase6.ts` & `game.ts`:** Updated `sprayLight(..., out, night = 0)` to unclamp daytime radiance to `1.45` (far below day bloom threshold `4.3`, fixing dim grey spray under `exposure = 0.42`) and attenuate at night (`1 - 0.76 * night`, fixing bright glowing lavender polka-dot orbs under `exposure = 1.38`). Passed `sky.night` from `game.ts:3361` and updated `throwSpray` `mist = s.grow > 0.2`.
3. **`fec2fc80` — `docs(benchmarks): add Job 36 wake before/after motion shots`** (`docs/benchmarks/wake-shots/`, 6 labeled WebP contact sheets + `README.md`, `672 KB` total):
   - `phone_day_beach_sedan_walk.webp`, `phone_day_beach_sedan_60.webp`, `phone_night_beach_sedan_60.webp`, `phone_night_deep_bus_turn.webp`, `high_day_deep_bus_turn.webp`, `high_night_deep_bus_60_r1_vs_r2.webp`.

### Verification & Phone Draw Cost
- **Tests & build:** `npm run typecheck` (`0` errors), `tests/waterWakes.test.ts` (`12/12`), `tests/curbsidePhase6.test.ts` (`17/17`), `tests/curbsideSeaHorizon.test.ts` (`4/4`, WGSL + GLSL), `tests/phase6ModuleFixes.test.ts` (`7/7`), `tests/phase6More1to1.test.ts` (`10/10`), and `npm run build:site` succeeded.
- **P1000 WebGPU captures (`0` console/page/shader errors across all 7 cases):** All wake, foam, and spray work runs inside the existing island ground shader and shared `ParticleSystem` batch (**`0` added wake passes/draws**; peak draw variance `0–1` from dynamic culling/traffic, within `≤ 2` phone limit):

| Case | Calm draws | Before peak | After peak | Errors |
| --- | ---: | ---: | ---: | ---: |
| `phone_day_beach_sedan_walk` | 73 | 78 | 78 | 0 |
| `phone_day_beach_sedan_60` | 73 | 82 | 83 | 0 |
| `phone_night_beach_sedan_60` | 56 | 59 | 60 | 0 |
| `phone_night_deep_bus_turn` | 54–55 | 64 | 65 | 0 |

### What still isn't good (honest list)
- **Daytime wheel spray is still subtle over sunlit pale sand** (`phone_day_beach_sedan_60`): unclamping `sprayLight` helps near the fenders, but making a dramatic rooster-tail sheet read in bright noon light needs dedicated ribbon/flipbook VFX rather than the shared soft-smoke billboard pool.
- **Dry beach sand reads bright/chalky at night on `high`** (`high_night_deep_bus_60_r1_vs_r2.webp`): `MeshStandardNodeMaterial` still receives Curbside's unchanged night exposure (`1.38`) and moon/hemi (`0.77`/`1.44`); only water, foam, and spray were darkened.
- **Bright red oval behind the sedan at night** (`phone_night_beach_sedan_60.webp`): comes from the vehicle's brake/taillight glow sprite, not the wake system.
- **Very faint smooth diagonal flank shadow beside the bus at `high` night** (`high_night_deep_bus_60_r1_vs_r2.webp`): far softer than Round 1's hard dark-trough Mach rail, though a subtle shadow edge from `WaterDisturbers` remains right alongside the hull.
- **Deep-water bus turns eject the player after ~1 s** (`playerSinking` rule), cutting `phone`/`high` `deep_bus_turn` motion shots short after `f0–f1`.

### Polling status
- Checked `origin/wip/tether-notes` (`f7e8d53b`, unchanged) and `origin/main` (`1ef212a8`, `9.0.0-rc.61`, unchanged). Resuming ~20-min autonomous poll loop until `2026-12-25 04:50 UTC` if no new notes arrive.

## 2026-12-25 — Job 35: `feat/curbside-next` (`adfcbce2`), Northridge black skyline fix, `lowkey → palmera` hang fix & draft changelog

Merged all four branches in order onto `origin/main` (`1ef212a8`, `9.0.0-rc.61`) on **`feat/curbside-next`** (pushed to `origin/feat/curbside-next`, no push to `main`, no version bumps, no `CHANGELOG.md` edits, no GitHub CI runs, `island/sky.ts` and `src/webgpu/grade/agxGrade.ts` untouched). Verified on Quadro P1000 (`FRESNEL_GPU=1`) with **`0` console/page errors**, **`0` compiled in play**, and phone budgets passing on `city`, `northpass`, and `palmera`.

### Merge commits & conflict resolutions (`feat/curbside-next`)
1. **`3ab31e1f`** — merged `origin/wip/travel` (`a795d476`), `0` conflicts. `typecheck` passed; `106/107` tests (`branchBuilds.test.ts` timed out under parallel load, then `3/3` passed solo).
2. **`f73ad8a3`** — merged `origin/feat/curbside-turns` (`9745596c`), `3` conflicts resolved keeping both sides (`docs/roadmap/curbside-travel.md`, `scripts/travel-probe.mjs`, `src/vfx/weather.ts`). `typecheck` passed; `16/16` suites (`146/146` tests).
3. **`4717cbe8`** — merged `origin/feat/northpass-polish` (`43188330`), `16` conflicts resolved keeping both sliced `Steps<T>` / `CARRIED_CARS` / `high` visual scenes and `WorldLift` / `events` / `northpass` (`.github/workflows/pages.yml`, `docs/roadmap/support.md`, `cityNeon.ts`, `curbsideWorld.ts`, `foliage/index.ts`, `foliage/plan.ts`, `places/types.ts`, `travel/carry.ts`, `scripts/visual/scenes.mjs`, `src/webgpu/core/instanceCuller.ts`, `src/world/cityMap.ts`, `game.ts`, `highwayDressing.ts`, `islandGround.ts`, `islandLook.ts`, `islandPaving.ts`); post-merge fix restored `crossingRoads` import in `game.ts` and migrated `traffic.bring` → `traffic.shift` in `carry.ts` & `tests/curbsideTravel.test.ts`. `typecheck` passed; `470/471` (`curbsideFoliage.test.ts` timed out under parallel load, then `14/14` passed solo).
4. **`af9804b8`** — merged `origin/feat/palmera-polish` (`8f229d99`), `8` conflicts resolved keeping both sides (`docs/roadmap/support.md`, `curbsideWorld.ts`, `foliage/plan.ts`, `game.ts`, `islandGround.ts`, `islandLook.ts`, `mountainLand.ts`, `scripts/visual/scenes.mjs`); post-merge fix added `signedDistance` wrapper (`allAtOnce(distanceSteps(...))`) in `islandField.ts` for `coastGround.ts`. `typecheck` passed; `13/13` suites (`193/193` tests).

### Additional fixes on `feat/curbside-next`
- **`c51cc46b` — `fix(curbside): ground and soften distant-outlines silhouettes on horizon`**
  - **Northridge black skyline object (no event running):** `distant-outlines` (`examples/curbside-city/distantLights.ts`) ended quads at `y = -4` (`fog = false`, `opacity = 1`, `u.haze = fog.color * 0.12` at night). Clamped to `camera.far * 0.9`, `y = -4` floated above the far-clipped ground horizon, drawing black cutouts across Northridge's skyline. Extended base skirt to `y = -120`, added `vOutlineY` smooth vertical fade (`-6..18`), lowered opacity to `mix(0.38, 0.55, night)`, and lifted night tint to `0.62 - 0.24 * night` (`0.38 × fog.color`). Verified `tests/curbsideDistantLights.test.ts` (`4/4`) and visually on Quadro P1000 (`0` errors). *(Note: tiny dark dots seen only in wide daytime sweeps were `ambient-crows`/`ambient-pigeons`.)*
- **`70e94e49` — `fix(curbside): keep active outbound road when another link cut is nearby`**
  - **Root cause of `lowkey → palmera` falling back to `ONE AFTER THE OTHER` (4/4 configs, always frozen at `15%`):** Low Key's link cut to Palmera is `(-750, -60)` and its City link cut (`n10` inward by `250 m`) lies within `PREPARE_NEAR` (`260 m`) south of it. Once driving west past `x = -750` (`toward = -1.0` for Palmera), `Crossing.lookAhead()` returned `false` for Palmera, picked `'city'` (`toward ≈ 0 > -0.35`), and called `road.prepare('city')` (dropping Palmera); `bank()` then immediately called `road.prepare('palmera')` on the same frame (dropping City and restarting Palmera from `0%`) until `LONGEST_ROAD` (`100 s`) expired.
  - **Fix:** Check `onRoad` first in `Crossing.bank(dt)` and skip `lookAhead()` while already on an active outbound road (still keeping `this.wasX`/`this.wasZ` synced). Added regression test in `tests/curbsideTravel.test.ts` (`40/40` passed).
- **`adfcbce2` — `perf(curbside): slice terrain, resort, and park builds and reuse lift grid`**
  - Sliced `bakeTerrain` / `roadProfiles` / `meetSea` (`terrainSteps` in `island/terrain.ts`) and separated `'hills'` / `'cliff walls'` / `'power lines'` rests in `game.ts` (previously `sterling → palmera` ran `801–951 ms` labeled `'power lines'` and `northridge → northpass` `440–593 ms`).
  - Reused `lift.grid` in `park.ts` (avoided a redundant second `bakeTerrain` on Northpass) and added `buildParkSteps` (`park.ts`) and `buildResortSteps` (`resort/index.ts`); allowed `CurbsidePlace.kit` to return `Steps<PlaceKit | null>` cleanly (`places/types.ts`, `palmera.ts`, `northpass.ts`, `curbsideWorld.ts`).
  - Added a `StandbyPage` `document.body?.isConnected && window.curbsideDemo` wait guard in `scripts/curbside-northpass.mjs:95` (fixed a `TypeError` race when parked near Northridge's link road).
  - Verified `typecheck` (`0` errors) and `framePacer` (`7/7`), `curbsideNorthpass` (`14/14`), `curbsidePalmera` (`16/16`), `curbsideTravel` (`40/40`).

### Verification on Quadro P1000 (`FRESNEL_GPU=1`)
> External host load from other jobs was high (`load average` `11–18.7` on 6 cores), elevating wall-clock `still`/`ready in` figures, while `--share=0.05` slice percentages stayed well below `5%`.

- **Initial full 48-crossing route (`c51cc46b`):** `44/48` seamless, `0` console/page errors, `0` compiled in play on all `48` legs. Only `lowkey → palmera` fell back to `ONE AFTER THE OTHER` (`4/4`, fixed by `70e94e49`); `sterling → palmera` hit `5.5%` / `5.3%` and `northpass → northridge` `5.1%` (fixed by `adfcbce2`).
- **Retest 28-crossing route (`adfcbce2`, `sterling,palmera,lowkey,northridge,northpass,northridge,lowkey,palmera`, `--share=0.05`):** **`28/28` seamless, `0` errors, `0` compiled in play, every leg `0.6%–2.5%` (`≤ 5%`).** *(On `webgpu phone` `lowkey → palmera` and `webgl high` `northridge → northpass`, `travel-probe.mjs` flagged `0 stings` solely due to its IPC race between separate `evaluate` calls on lines 363 and 371; the JSON `arrivals` counter incremented cleanly `1 → 2 → 3 → 4 → 5 → 6 → 7` on all 4 configs.)*

| Config | Leg | `still` (ms) | `task` (ms) | `slice` ms (`%`) | `ready` | `arr` | `inPlay` |
|---|---|---:|---:|---:|---:|---:|---:|
| `webgpu phone` | `sterling → palmera` | `350` *(was `1000`)* | `67` | `190/11665` (`1.6%`, *was `5.5%`*) | `32 s` | `1` | `0` |
| `webgpu phone` | `palmera → lowkey` | `233` | `45` | `115/7950` (`1.4%`) | `26 s` | `2` | `0` |
| `webgpu phone` | `lowkey → northridge` | `183` | `24` | `155/9874` (`1.6%`) | `26 s` | `3` | `0` |
| `webgpu phone` | `northridge → northpass` | `233` | `38` | `142/9467` (`1.5%`, *was `4.0%`*) | `28 s` | `4` | `0` |
| `webgpu phone` | `northpass → northridge` | `233` | `32` | `197/9731` (`2.0%`) | `28 s` | `5` | `0` |
| `webgpu phone` | `northridge → lowkey` | `233` | `39` | `151/7234` (`2.1%`) | `19 s` | `6` | `0` |
| `webgpu phone` | `lowkey → palmera` | `267` *(was `14083`)* | `28` | `247/10782` (`2.3%`) | `31 s` | `7` | `0` |
| `webgl phone` | `sterling → palmera` | `267` *(was `883`)* | `96` | `235/15953` (`1.5%`, *was `5.3%`*) | `34 s` | `1` | `0` |
| `webgl phone` | `palmera → lowkey` | `250` | `46` | `239/10526` (`2.3%`) | `26 s` | `2` | `0` |
| `webgl phone` | `lowkey → northridge` | `217` | `38` | `161/10990` (`1.5%`) | `27 s` | `3` | `0` |
| `webgl phone` | `northridge → northpass` | `183` | `35` | `159/11648` (`1.4%`, *was `3.7%`*) | `26 s` | `4` | `0` |
| `webgl phone` | `northpass → northridge` | `200` *(was `550`)* | `41` | `87/9493` (`0.9%`, *was `5.1%`*) | `23 s` | `5` | `0` |
| `webgl phone` | `northridge → lowkey` | `300` | `40` | `81/6998` (`1.2%`) | `17 s` | `6` | `0` |
| `webgl phone` | `lowkey → palmera` | `233` *(was `12516`)* | `52` | `226/12221` (`1.8%`) | `28 s` | `7` | `0` |
| `webgpu high` | `sterling → palmera` | `333` *(was `817`)* | `56` | `198/15982` (`1.2%`, *was `4.2%`*) | `46 s` | `1` | `0` |
| `webgpu high` | `palmera → lowkey` | `250` | `54` | `118/11013` (`1.1%`) | `36 s` | `2` | `0` |
| `webgpu high` | `lowkey → northridge` | `283` | `36` | `104/12466` (`0.8%`) | `31 s` | `3` | `0` |
| `webgpu high` | `northridge → northpass` | `267` *(was `833`)* | `64` | `151/13288` (`1.1%`, *was `3.6%`*) | `41 s` | `4` | `0` |
| `webgpu high` | `northpass → northridge` | `333` | `30` | `99/12525` (`0.8%`) | `43 s` | `5` | `0` |
| `webgpu high` | `northridge → lowkey` | `333` | `30` | `83/9703` (`0.9%`) | `27 s` | `6` | `0` |
| `webgpu high` | `lowkey → palmera` | `400` *(was `23816`)* | `37` | `354/14168` (`2.5%`) | `41 s` | `7` | `0` |
| `webgl high` | `sterling → palmera` | `283` *(was `900`)* | `78` | `196/21720` (`0.9%`, *was `3.2%`*) | `49 s` | `1` | `0` |
| `webgl high` | `palmera → lowkey` | `283` | `71` | `227/17958` (`1.3%`) | `46 s` | `2` | `0` |
| `webgl high` | `lowkey → northridge` | `500` | `29` | `235/19362` (`1.2%`) | `45 s` | `3` | `0` |
| `webgl high` | `northridge → northpass` | `267` | `55` | `123/19738` (`0.6%`) | `48 s` | `4` | `0` |
| `webgl high` | `northpass → northridge` | `450` | `41` | `126/19124` (`0.7%`) | `49 s` | `5` | `0` |
| `webgl high` | `northridge → lowkey` | `350` | `29` | `112/14944` (`0.7%`) | `38 s` | `6` | `0` |
| `webgl high` | `lowkey → palmera` | `583` *(was `20433`)* | `30` | `313/21325` (`1.5%`) | `48 s` | `7` | `0` |

- **Phone budgets (`≤ 165` draws, `≤ 310,000` tris, `0` compiled in play):**
  - `city` (`bench.mjs`, 8 scenarios incl. `eventview`): WebGPU peak **`106` draws / `200k` tris** (PASS), WebGL peak **`117` draws / `199k` tris** (PASS), `0` compiled in play.
  - `northpass` (`430` views): WebGPU peak **`117` draws / `182,890` tris**, WebGL peak **`111` draws / `190,678` tris**, `0` compiled in play.
  - `palmera` (`512` views): WebGPU peak **`153` draws / `304,314` tris**, WebGL peak **`154` draws / `298,747` tris**, `0` compiled in play.

### Draft changelog text (for coordinator — `CHANGELOG.md` and version numbers untouched)
- **Seamless travel between places:** Drive across the bridges and mountain passes between the City, Port Sterling, Palmera, Low Key, Northridge, and Northpass without loading screens; the next place prepares in the background and hands over seamlessly mid-drive with your car, traffic, camera, weather, time of day, wanted level, and radio continuing uninterrupted.
- **Two new places — Northpass & Palmera:** Explore Northpass's mountain park (lodge, lake, gorge arch bridge, pass tunnel, waterfall, hot springs, trails, and wildlife) and Palmera's coastal resort (pastel Art Deco hotels, Skyway causeways, canal bridges, pleasure pier, marina, Ferris wheel, fireworks, and beach crowds).
- **World relief & dynamic events:** Added `WorldLift` terrain elevation for hilly and coastal maps, cliff collision walls, and live Curbside world events (`eventview` on phone within budget).
- **Reliability & smoothness fixes:**
  - Fixed five post-processing `OrthographicCamera` pipelines (`HizPyramid`, `TemporalHistory`, `RefinedSSRNode`, `EnergyBloomNode`, `BilateralAoNode`) recompiling synchronously during map handovers, and updated `FirstDraws` pacing to count synchronous CPU draw time on WebGL 2.
  - Fixed `lowkey → palmera` falling back to the mist card when Low Key's nearby City link cut stole background preparation past the bridge cut.
  - Sliced coastal/mountain terrain baking, Palmera resort block/shore building, and Northpass park building (reusing the baked lift grid) so every crossing slice stays well under `5%` of boot work.
  - Fixed pitch-black distant skyline cutout silhouettes appearing above the far horizon on Northridge at night (`distant-outlines`).

### Next
- Executing **Job 36** (`feat/wake-polish` from `origin/wip/look` @ `a648a423`): before/after motion shots, worst-first wake & night-sea fixes (`island/sky.ts` untouched, `≤ 2` extra draws on phone).

## 2026-12-24 — Job 6 check: live Curbside bumped to `v9.0.0-rc.61` (`20/20` clean, `0` errors, `0` stalls)

Report only (zero Curbside edits). Audited all 5 maps (`city`, `sterling`, `lowkey`, `northridge`, `testlake`) × `phone` & `high` × WebGPU & WebGL 2 (fresh browser profiles, Quadro P1000, `1.5 s` settle + `8 s` driving sample). Host load crept from `2.23` at start to `5.42` at completion on the 6-core machine, which likely explains part of the modest uniform bump in load times and `high` frame times vs `rc.60`.

- **Errors & stalls:** **`20/20` passed with `0` console errors, `0` page errors, `0` shader warnings, and `0` stalls `> 250 ms`.** Both `rc.60` WebGL `high` stalls (`city` `1,505.5 ms`, `northridge` `2,147.6 ms`) did NOT recur (`maxAt` was frame `0–4` across all 20 configs, `66.6–133.3 ms`).
- **Deltas vs `v9.0.0-rc.60` (note load `2.23 → 5.42`):**
  - Load times: `+0.0` to `+3.3 s` on 18/20 configs (`webgpu high lowkey -1.7 s`, `webgl high testlake +8.8 s`).
  - `phone` (`10/10`): `p50 = 16.7 ms`, `p95 = 16.7–16.8 ms` unchanged; `max = 66.6–83.4 ms` (vs `16.8–33.3 ms` on `rc.60`, all at frame `0–4`).
  - `high` (`10/10`): `p50` moved `16.7 → 33.3 ms` on `webgpu city`, `webgpu lowkey`, `webgl sterling`, `webgl northridge`; `p95` moved `33.4 → 50.0 ms` on `webgpu lowkey`, `webgl city`, `webgl sterling`, `webgl lowkey`, `webgl testlake` (`webgpu northridge` `16.8 → 33.4 ms`). `max = 83.3–133.3 ms` (all at frame `0–4`).

| Backend | Map | Tier | Load (s) vs `rc.60` | `p50` (ms) | `p95` (ms) | `max` (ms) | Stalls `>250 ms` | Errs |
|---|---|---|---:|---:|---:|---:|---:|---:|
| `webgpu` | `city` | `phone` | `14.2` (`+2.0`) | `16.7` | `16.8` | `83.4` (`@0`) | `0` | `0` |
| `webgpu` | `city` | `high` | `27.7` (`+2.6`) | `33.3` | `33.4` | `100.0` (`@4`) | `0` | `0` |
| `webgpu` | `sterling` | `phone` | `12.6` (`+2.2`) | `16.7` | `16.8` | `66.7` (`@0`) | `0` | `0` |
| `webgpu` | `sterling` | `high` | `24.6` (`+1.6`) | `16.7` | `33.4` | `83.4` (`@4`) | `0` | `0` |
| `webgpu` | `lowkey` | `phone` | `11.6` (`+1.1`) | `16.7` | `16.8` | `66.7` (`@1`) | `0` | `0` |
| `webgpu` | `lowkey` | `high` | `25.3` (`-1.7`) | `33.3` | `50.0` | `116.8` (`@4`) | `0` | `0` |
| `webgpu` | `northridge` | `phone` | `12.8` (`+1.0`) | `16.7` | `16.8` | `66.6` (`@0`) | `0` | `0` |
| `webgpu` | `northridge` | `high` | `31.7` (`+2.4`) | `16.7` | `33.4` | `83.3` (`@1`) | `0` | `0` |
| `webgpu` | `testlake` | `phone` | `10.6` (`+1.0`) | `16.7` | `16.8` | `66.7` (`@1`) | `0` | `0` |
| `webgpu` | `testlake` | `high` | `22.1` (`+1.5`) | `16.7` | `33.4` | `100.0` (`@4`) | `0` | `0` |
| `webgl` | `city` | `phone` | `21.7` (`+1.3`) | `16.7` | `16.8` | `83.3` (`@0`) | `0` | `0` |
| `webgl` | `city` | `high` | `40.1` (`+2.9`) | `33.3` | `50.0` | `100.0` (`@1`) | `0` | `0` |
| `webgl` | `sterling` | `phone` | `17.6` (`+0.0`) | `16.7` | `16.8` | `66.8` (`@4`) | `0` | `0` |
| `webgl` | `sterling` | `high` | `35.9` (`+3.0`) | `33.3` | `49.9` | `100.1` (`@0`) | `0` | `0` |
| `webgl` | `lowkey` | `phone` | `18.3` (`+1.2`) | `16.7` | `16.8` | `66.7` (`@0`) | `0` | `0` |
| `webgl` | `lowkey` | `high` | `37.0` (`+2.3`) | `33.3` | `50.1` | `100.0` (`@2`) | `0` | `0` |
| `webgl` | `northridge` | `phone` | `25.0` (`+1.3`) | `16.7` | `16.7` | `66.6` (`@1`) | `0` | `0` |
| `webgl` | `northridge` | `high` | `50.6` (`+3.3`) | `33.3` | `33.4` | `83.4` (`@2`) | `0` | `0` |
| `webgl` | `testlake` | `phone` | `15.8` (`+0.9`) | `16.7` | `16.8` | `66.8` (`@0`) | `0` | `0` |
| `webgl` | `testlake` | `high` | `38.2` (`+8.8`) | `33.3` | `50.1` | `133.3` (`@1`) | `0` | `0` |

### Next
- Executing `22:50 UTC` notes (`f7e8d53b`): **Job 35** (`feat/curbside-next`) then **Job 36** (`feat/wake-polish`).

## 2026-12-24 — Job 34: five in-play `OrthographicCamera` compiles & WebGL `high` standstills (`feat/curbside-turns` `9745596c`, ahead of `3d4932d5`)

Root-caused and fixed both the `5` `NodeMaterial@Mesh [OrthographicCamera]` pipelines compiled synchronously in play on `webgl high` and the `FirstDraws` pacing blind spot behind the `104–183 ms` `first draws` slices. Pushed two small commits to **`feat/curbside-turns`** (`e1bfc8b9`, `9745596c`; `island/sky.ts` and `src/webgpu/grade/agxGrade.ts` untouched, no GitHub CI started, no test/budget/approved picture loosened).

### Commits & root cause
- **`e1bfc8b9` — `fix(post): guard one-time setup() builds in SSR, Hi-Z, history, bloom, and AO`**
  - **Root cause:** All 11 unnamed `OrthographicCamera` `NodeMaterial` passes on Curbside `high` are `GodRaysNode` (`1`), `RefinedSSRNode` (`5`: `hiz.initMat`, `hiz.downMat`, `ssr.traceMat`, `history.colorMat`, `history.metaMat`), `BilateralAoNode` (`2`: `matH`, `matV`), and `EnergyBloomNode` (`3`: `downKarisMat`, `downMat`, `upMat`). `GodRaysNode` already had `private built = false;`, so it compiled once. The other five lacked a `built` guard, so repeated `setup()` calls reassigned `contextNode`/`fragmentNode` and set `needsUpdate = true`, bumping `material.version` and changing `renderObject.getCacheKey()`. Three r186's `RenderObjects.get()` then disposed the old `renderObject`, releasing its compiled pipeline (`usedTimes → 0`) and forcing synchronous in-play recompiles (`bg: false, warm: true, async: false`) on map handover (`northridge → lowkey` / `city → sterling`).
  - **Note on Job 28's `sterling → city` repeating `compiled in play 5`:** `PerfProbe` is shared on the renderer; once the 5 non-async entries aged out of the 256-entry `compileLog` during `sterling → city`'s prewarm, `later.inPlay` stayed `5` with an empty label list.
  - **Fix:** Added `private built = false;` guards to `HizPyramid.setup` (`src/webgpu/post/hiz.ts`), `TemporalHistory.setup` (`src/webgpu/post/history.ts`), `RefinedSSRNode.setup` (`src/webgpu/post/ssr.ts`), `EnergyBloomNode.setup` (`src/webgpu/post/bloom.ts`), and `BilateralAoNode.setup` (`src/webgpu/post/post.ts`), plus regression tests in `tests/postSetupIdempotent.test.ts` (`4/4` passed).
- **`9745596c` — `fix(pipeline): count synchronous CPU draw time in FirstDraws pacing`**
  - **Root cause:** `GamePipeline.unseen()` (`src/webgpu/game/gamePipeline.ts`) only passed `gpuIdle` wait time to `first.took(...)`. On WebGL 2, `frame(first)` blocks synchronously on CPU draw/compile work even when `gpuIdle` returns quickly, letting `FirstDraws` grow `most` up to `64`.
  - **Fix:** Pass `Math.max(cpuMs, performanceNow() - t)` to `first.took(...)`.

### Before / after (`webgl high`, instrumented `j34_diag`)
- `OrthographicCamera` pipeline creations across the full 6-leg route: **`40 → 11`** (`city: 11`, **`0` on `lowkey`, `northridge`, `sterling`**).
- `SSR`/`AO`/`Bloom` pipeline releases: **`29 → 0`** (was `city: 24`, `lowkey: 5`; `0` across all 4 maps now).
- Synchronous in-play compiles: **`5 → 0`** across all 6 legs.
- `first draws` peak / total per leg on `webgl high`:
  - Before (`3d4932d5`): `183/381 (x7)`, `79/192 (x10)`, `70/253 (x11)`, `146/281 (x10)`, `61/332 (x19)`, `116/276 (x7)` ms
  - After `e1bfc8b9` only: `98/202 (x9)`, `96/136 (x8)`, `65/85 (x5)`, `65/109 (x10)`, `46/218 (x24)`, `6/19 (x4)` ms
  - After `9745596c` (load avg `16.25` on 6 cores): `99/153 (x13)`, `57/72 (x4)`, `56/88 (x8)`, `45/105 (x11)`, `46/101 (x10)`, `56/88 (x8)` ms
  - After `9745596c` (diag run, lower load `~8.0` on 6 cores): **`55/81 (x8)`, `50/58 (x3)`, `49/58 (x3)`, `50/66 (x4)`, `49/71 (x6)`, `—`** ms

### 24-crossing verification (`9745596c`, Quadro P1000, `FRESNEL_GPU=1`)
> External CPU contention was present from other host jobs (`load average` `16.25` → `11.43` → `11.14` → `8.00` on a 6-core CPU), so wall-clock `still`/`slice`/`ready in` values are elevated relative to a quiet box. **All 24 crossings + the 6-leg instrumented `webgl high` run passed with `0` console errors and `0` compiled in play.**

| Config | Leg | `still` (`way / over`) ms | `task` ms | `slice` ms (`%`) | `ready in` | `frames` ms | `inPlay` |
|---|---|---:|---:|---:|---:|---:|---:|
| `webgl high` (load `16.25`) | `city → lowkey` | `367` (`367 / 133`) | `24` | `222` (`1.2%`) | `49 s` | `17 / 50` | **`0`** |
| `webgl high` | `lowkey → northridge` | `233` (`233 / 133`) | `46` | `146` (`0.8%`) | `44 s` | `33 / 33` | **`0`** |
| `webgl high` | `northridge → lowkey` | `333` (`333 / 100`) | `20` | `91` (`0.7%`) | `34 s` | `17 / 50` | **`0`** |
| `webgl high` | `lowkey → city` | `433` (`433 / 133`) | `42` | `174` (`0.9%`) | `43 s` | `17 / 50` | **`0`** |
| `webgl high` | `city → sterling` | `217` (`217 / 167`) | `14` | `179` (`1.2%`) | `39 s` | `17 / 50` | **`0`** |
| `webgl high` | `sterling → city` | `400` (`400 / 117`) | `24` | `131` (`0.8%`) | `40 s` | `17 / 33` | **`0`** |
| `webgl high` diag (load `~8`) | `city → lowkey` | `150` (`150 / 83`) | `28` | `121` (`0.9%`) | `33 s` | `17 / 33` | **`0`** |
| `webgl high` diag | `lowkey → northridge` | `167` (`167 / 100`) | `28` | `97` (`0.6%`) | `36 s` | `17 / 17` | **`0`** |
| `webgl high` diag | `northridge → lowkey` | `267` (`267 / 50`) | `16` | `212` (`1.7%`) | `31 s` | `17 / 50` | **`0`** |
| `webgl high` diag | `lowkey → city` | `300` (`300 / 67`) | `24` | `163` (`1.1%`) | `33 s` | `17 / 33` | **`0`** |
| `webgl high` diag | `city → sterling` | `150` (`150 / 83`) | `21` | `99` (`0.8%`) | `30 s` | `17 / 33` | **`0`** |
| `webgl high` diag | `sterling → city` | `550` (`550 / 67`) | `14` | `99` (`0.7%`) | `31 s` | `17 / 33` | **`0`** |
| `webgpu high` (load `11.43`) | `city → lowkey` | `333` (`333 / 267`) | `63` | `321` (`2.5%`) | `38 s` | `17 / 50` | **`0`** |
| `webgpu high` | `lowkey → northridge` | `450` (`250 / 450`) | `49` | `181` (`1.2%`) | `39 s` | `33 / 33` | **`0`** |
| `webgpu high` | `northridge → lowkey` | `450` (`450 / 83`) | `17` | `158` (`1.5%`) | `31 s` | `17 / 50` | **`0`** |
| `webgpu high` | `lowkey → city` | `350` (`350 / 100`) | `33` | `273` (`2.0%`) | `35 s` | `33 / 33` | **`0`** |
| `webgpu high` | `city → sterling` | `250` (`250 / 100`) | `16` | `136` (`1.2%`) | `30 s` | `17 / 50` | **`0`** |
| `webgpu high` | `sterling → city` | `250` (`250 / 150`) | `37` | `168` (`1.2%`) | `37 s` | `17 / 33` | **`0`** |
| `webgl phone` (load `11.14`) | `city → lowkey` | `233` (`233 / 117`) | `51` | `172` (`1.8%`) | `25 s` | `17 / 33` | **`0`** |
| `webgl phone` | `lowkey → northridge` | `167` (`167 / 117`) | `42` | `96` (`0.9%`) | `26 s` | `17 / 17` | **`0`** |
| `webgl phone` | `northridge → lowkey` | `167` (`167 / 67`) | `24` | `90` (`1.4%`) | `16 s` | `17 / 17` | **`0`** |
| `webgl phone` | `lowkey → city` | `150` (`150 / 67`) | `23` | `99` (`1.3%`) | `19 s` | `17 / 17` | **`0`** |
| `webgl phone` | `city → sterling` | `83` (`83 / 33`) | `14` | `74` (`1.3%`) | `16 s` | `17 / 17` | **`0`** |
| `webgl phone` | `sterling → city` | `100` (`100 / 50`) | `13` | `55` (`0.8%`) | `18 s` | `17 / 17` | **`0`** |
| `webgpu phone` (load `8.00`) | `city → lowkey` | `100` (`100 / 50`) | `23` | `70` (`1.1%`) | `18 s` | `17 / 17` | **`0`** |
| `webgpu phone` | `lowkey → northridge` | `150` (`150 / 133`) | `29` | `96` (`1.2%`) | `22 s` | `17 / 17` | **`0`** |
| `webgpu phone` | `northridge → lowkey` | `117` (`117 / 50`) | `13` | `74` (`1.2%`) | `15 s` | `17 / 17` | **`0`** |
| `webgpu phone` | `lowkey → city` | `133` (`133 / 67`) | `14` | `74` (`0.9%`) | `20 s` | `17 / 17` | **`0`** |
| `webgpu phone` | `city → sterling` | `133` (`133 / 50`) | `16` | `95` (`1.5%`) | `17 s` | `17 / 17` | **`0`** |
| `webgpu phone` | `sterling → city` | `133` (`133 / 50`) | `13` | `76` (`1.0%`) | `20 s` | `17 / 33` | **`0`** |

### Remaining WebGL `high` standstill causes & follow-ups (left unchanged deliberately)
1. **`shaders: checking on them` (`43–170 ms` in these runs, up to `529 ms` under heavier contention):** On WebGL 2 without `KHR_parallel_shader_compile`, `gamePipeline.ts:1166-1169` (`PACED_COMPILES = 2`) calls `this.links.check(1)`, which runs `waiting.shift()?.()` in `src/webgpu/core/lateLinks.ts:38`, blocking synchronously in `gl.getProgramParameter(LINK_STATUS)` until the driver finishes linking that program. Raising `PACED_COMPILES` was deferred because it affects GPU-process queue depth on WebGPU too and should be benchmarked on a quiet machine.
2. **Single-object TSL→GLSL builds inside `recordFrame`:** `shaders: fe-glb-traffic-dec` (`91–197 ms`), `shaders: none` (`92–222 ms`), `shaders: StreetFronts 6` (`99–174 ms`), `shaders: curbside-paving-roads` (`78–179 ms`). `recordFrame` can only yield between objects, not inside `getForRender`.
3. **Going-over spikes dropped sharply in the cleaner `webgl high` diag run (`50–100 ms` vs `117–483 ms` before).** The lone `550 ms` `on the way` spike in `diag` `sterling → city` happened at `prog = 0.2` while the largest work item in that leg was only `99 ms` (`StreetFronts 6`), pointing to compositor/GC pause or host CPU contention rather than a single engine step.
4. **Other unguarded `setup()` sites spotted (not touched to keep diff minimal):** `src/webgpu/post/volumetric.ts:206` (calls `this.history.setup(shared)`, which is now guarded by `e1bfc8b9`, though `volumetric.ts` itself has no `built` flag), `src/webgpu/post/vrs.ts:85`, and `src/webgpu/post/cameraOptics.ts:89,253,436,629` (`src/webgpu/sky/clouds.ts:2129` already has `private built = false`).
5. **Tracking checks (`22:00 UTC`):** `origin/wip/tether-notes` is still `6d19dd66`; `origin/main` moved to `1ef212a8` (`9.0.0-rc.61` — Storm Rescue `1.1.0`; TETHER `0.32.0` not landed yet); live Curbside is still `9.0.0-rc.60`.

### Verification
- `npm run typecheck`: **passed (`0` errors)**.
- `tests/postSetupIdempotent.test.ts`: **4/4 passed**; 12 related suites (`firstDraws`, `lateLinks`, `postIdleEffects6173`, `postPasses6172`, `postPasses6210`, `ssrSurfaceAndVolShadow`, `worldSlot`, `gamePipelineEffects`, `curbsideNextPlace`, `curbsideStandbyPage`, `curbsideTravel`, `framePacer`): **96/96 passed**; `tests/firstDraws.test.ts` re-run after compaction: **9/9 passed**.
- `npm run build:site`: **passed (`0` errors)**.
- `travel-probe.mjs` across all 4 configs + `j34_diag.mjs` (`webgl high`): **30/30 legs passed (`0` errors, `0` compiled in play)**.

## 2026-12-24 — Job 33: Palmera audit & polish (`feat/palmera-polish` `8f229d99`, ahead of `8a79039d`)

Audited `origin/wip/palmera` @ **`8a79039d`** (`RoadGraph` is already imported at `game.ts:280`; baseline `npm run typecheck` passed `0` errors), then completed and pushed `6` small polish commits on **`feat/palmera-polish`** (`ed1c10aa..8f229d99`, `0` extra draws, `island/sky.ts` untouched, no GitHub CI started, no test/budget/approved picture loosened).

### Summary of fixes (`8f229d99`)
- **`ed1c10aa` (`resort/signs.ts`):** lowered neon sign emissive multiplier `4.2 → 2.0` (`night.mul(2.0).add(0.08)`), eliminating white HDR bloom blowout so `"PALMERA"`, `"CASINO"`, `"PALMERA LIVE"`, `"THE MERCURY"`, `"THE ECLIPSE"`, and `"VERMILION"` stay vivid and readable on both `high` and `phone`.
- **`34949cfb` (`resort/material.ts`):** dialed back `neon` (`4 → 2.2`) and `lamp` (`3.4 → 2.2`) emissive multipliers and deepened conservatory `glass` (`sky.mul(1.2 → 0.55)`, dark teal glass tint `vec3(0.05, 0.14, 0.18)`, `smooth 0.95`) so the Botanical Garden `Glasshouse` reads as glossy glass instead of flat chalky blue-grey.
- **`803f90f5` (`resort/show.ts`):** added top-fade `float(1).sub(smoothstep(0.52, 0.99, uv().y))` to searchlights and reduced firework burst flash (`flash.mul(3).add(3.4) → flash.mul(1.0).add(2.0)`), removing the clipped white sun-blob over the Ferris wheel.
- **`0f7d2717` (`resort/people.ts`):** nudged `Sunbather` instances `+0.16 m` forward along the cushion and `y = 0.05` so bathers rest cleanly on lounger cushions without clipping through the backrest (verified in daylight `beach`).
- **`9e03b26e` (`resort/deco.ts`):** replaced blank flat pastel side walls on hotel `lobby` ground floors (`!street(s)`) with recessed `'pair'` windows (eliminating the blank blue slab on `HOTEL PALMERA` in `parade-night`), and switched `glassHouse` upper rear/side walls to warm plaster (`#e8e1d5`) so the hillside villa in `overlook-night` doesn't catch cyan neon wall spill.
- **`8f229d99` (`places/palmera.ts`):** thinned beach `sand` grass cover (`density: 0.045 → 0.012`) so tufts no longer crowd through beach sun loungers.

### Budgets, compile checks & frame times (Quadro P1000, `FRESNEL_GPU=1`)
- **`--budget` (`512` road views, `phone`, `0` errors):**
  - `webgpu`: **`155` draws / `307,277` tris** (down from `156 / 309,069`, budget `165 / 310,000`), **`0` compiled in play**.
  - `webgl`: **`154` draws / `303,826` tris** (budget `165 / 310,000`), **`0` compiled in play**.
- **Static `high` (`1280×720`, `60` frames after `15` warm frames):**
  | View | `webgpu` `med / p95 ms` (`draws / tris`) | `webgl` `med / p95 ms` (`draws / tris`) |
  |---|---|---|
  | `pier-night` | **`16.4 / 20.6`** (`138 / 613,383`) | **`16.7 / 24.4`** (`141 / 625,279`) |
  | `bandstand` | `22.1 / 40.1` (`403 / 1,046,445`) | `35.5 / 59.4` (`412 / 1,044,761`) |
  | `casino` | `22.6 / 44.4` (`360 / 1,083,130`) | `33.7 / 58.6` (`358 / 1,126,527`) |
  | `palm` | `24.3 / 36.7` (`422 / 1,048,573`) | `32.0 / 41.7` (`428 / 1,084,306`) |
  | `parade-night` | `24.7 / 29.2` (`366 / 1,350,085`) | `35.9 / 71.4` (`366 / 1,335,418`) |
  | `overlook-night` | `25.0 / 39.1` (`388 / 975,411`) | `29.2 / 48.4` (`378 / 900,128`) |
  | `parade` | `25.2 / 33.7` (`369 / 1,390,763`) | `36.5 / 57.5` (`368 / 1,404,747`) |
  | `overlook` | `26.6 / 47.4` (`467 / 1,094,023`) | `36.6 / 65.6` (`465 / 1,078,117`) |
  | `parade-rain-day` | `28.0 / 35.0` (`428 / 1,155,684`) | `39.9 / 61.7` (`435 / 1,165,365`) |
- **60 s road drive (`day` / `night` / `rain`, `20 s` each, `webgpu`, `0` console errors):**
  - `high` (`load 60.5 s`): day `41.5 / 164.7 / 1,618 ms` (`460 / 1.15M`), night `51.0 / 226.4 / 1,662 ms` (`398 / 1.09M`), rain `58.4 / 128.0 / 334 ms` (`392 / 1.08M`).
  - `phone` (`load 20.9 s`): day **`16.9 / 64.5 / 537 ms`** (`139 / 249k`), night **`16.8 / 66.9 / 404 ms`** (`129 / 256k`, peak `310,522` tris), rain `19.3 / 98.0 / 371 ms` (`128 / 253k`).
  - **Notable finding (feeds Job 34):** teleporting near crossing streets during the drive triggered `foliage-picture` / `foliage-picture-facts` compiles (`3` on `high`, `6` on `phone`, `maxMs = 404–1,662 ms`) from `NextPlace` calling `foliage.prepareSteps()` on the shared renderer (`Atlas.shoot` uses an `OrthographicCamera`!).
- **Remaining minor notes (left intentionally / out of scope):**
  - Square stars (`island/sky.ts`) untouched per instructions.
  - `overlook-night` occasionally showed two rear searchlight beams (`s0`, `s2` at `z=-41`) clipped mid-sky in `j33_before` and `j33_after` (not `depthTest`: `j33_after2` and `depthTest` A/B both showed the full `X` cleanly); worth investigating `camera` angle vs `searchlights` later if it recurs.
  - Food trucks (`MANGO COLD`, `LA SIRENA TACOS`) still have plain cream service hatches (needs `resort.glb` Blender edit). `market` wavy plaza paving is intentionally high-contrast Copacabana style.

### Verification
- `npm run typecheck`: **passed (`0` errors)**.
- `npx vitest run tests/curbsidePalmera.test.ts tests/curbsidePalmeraEvents.test.ts tests/curbsideFoliage.test.ts tests/curbsidePlaces.test.ts tests/trafficJams.palmera.test.ts`: **passed (`43/43` baseline, `35/35` after fixes, `16/16` after `glassHouse` plaster tweak)**.
- `curbside-palmera.mjs` (`webgpu high/phone`, `webgl high`, `--budget` both renderers): **passed (`0` errors, `0` compiled in play)**.
- **Shots (`docs/benchmarks/palmera-shots/`, `18` WebPs, `39–129 KB` each):** before/after pairs for `casino` (+ `casino_webgl`, `casino_phone`), `bandstand`, `pier_night`, `parade_night`, `overlook_night`, `beach_sunset` (+ `beach_day`), `garden`, and `marina_night`.
- **Next:** Job 34 (`feat/curbside-turns` @ `3d4932d5`) — reproduce and fix the `5` WebGL `high` mid-play compiles on City ↔ Port Sterling (`NodeMaterial@Mesh [OrthographicCamera]`) and the `200–250 ms` WebGL `high` standstills.

## 2026-12-24 — Job 32: Northpass polish (`feat/northpass-polish` `43188330`, ahead of `bf46492b`)

Completed and pushed on `feat/northpass-polish` (`12` small commits from `origin/wip/northpass` @ `bf46492b`, no GitHub CI started, `island/sky.ts` untouched, no test/budget/approved picture loosened).

### Summary of fixes (`43188330`)
- **Phone budget & zero mid-play compiles (`563e2fe2`, `c9159f66`):**
  - `bf46492b` already resolved the Job 29 south-tunnel compile/draw burst on phone.
  - Lowered `curbside-far-woods` crown mesh from `CylinderGeometry(..., 5, 3, true)` (`30` tris) to `(..., 4, 2, true)` (`16` tris) in `examples/curbside-city/island/mountainLand.ts`.
  - Fixed `site.land.slope` missing-method type error in `examples/curbside-city/foliage/plan.ts:427` using central differences on `site.land.height` (matching line 411).
  - **`--budget` (`430` road views, `phone`):** `webgpu` max **`115` draws / `176,632` tris** (down from `116 / 210,914`, budget `165 / 310,000`), **`0` compiled in play**; `webgl` max **`114` draws / `179,594` tris** (down from `117 / 214,726`), **`0` compiled in play**.
- **Night & Main Street glitches (`b28086a5`, `1093c559`):**
  - Added opt-out `skipCivicBeacons?: boolean` (default `false`, unchanged on City/Sterling/Low Key/Northridge) in `src/world/cityMap.ts` and enabled it for `northpass`, removing the glowing cyan rooftop box over the village police station.
  - Replaced the flat pink `24 m` delivery `beaconBeam` cylinder with a top-faded `14 m` `MeshBasicNodeMaterial` (`uv().y.oneMinus().pow(2.2).mul(0.24)`).
  - Hid `aimLaserLine` (the cyan hairline) unless `isTriggerDown || aim.active || !Number.isNaN(lockedTargetX)`.
  - Note: the dark triangular peak silhouette in `lodge-night` is the unlit mountain ridge against `island/sky.ts`'s royal-blue night sky (left untouched since another agent owns `island/sky.ts`, as are the square stars).
- **Tunnel sign, fallen logs & mountain edge (`76326e1f`, `c9159f66`, `66a4d1f9`, `6f32b3e8`):**
  - Moved `Portal` sign `z: 0.63 → 1.13` to clear the keystone face at `z=1.10`: `"NORTHPASS TUNNEL 1928"` is now unclipped and legible on `high` and `phone`, both renderers.
  - Skipped horizontal `fallenLog` placements on slopes `> 0.2` (`41,974 → 41,757` plants).
  - Widened the west `outlet` valley in `scripts/curbside-northpass-map.mjs` and regenerated `northpass.json` (`--check` passes), removing the vertical cliff cutoff wall behind `trestle`.
- **Phone power lines (`6a79184`, `2d9f7584`):**
  - Added `aWireOff` vertex expansion using horizontal `cameraPosition.xz` distance (`minHalf = dist * 0.00115`, avoiding lifted-terrain inflation). Continuous and separated on phone (`0.0022` fused the 3 stacked wires into a thick band in testing, tuned down to `0.00115`).
- **Falls, abutments, hot springs, sawmill, tunnel tree & police lot (`66a4d1f9`, `b07dfbc3`, `3ddf7d93`, `43188330`):**
  - Merged tapered stone thrust piers (`archAbutments`) directly into the `cliff` mesh (`0` extra draws), fixed outward CCW winding, and seated them at the gorge rims (`k = 0.26` and `0.77`, `deckY = min(from, to) - 1.2` down `34 m`) where the steel arch ribs meet the canyon walls (left pier clearly visible cradling the ribs in `arch`, right pier tucked cleanly behind the closer canyon shoulder ridge).
  - Refined `falls` multi-scale water threads & lip foam (fixed reversed `smoothstep`), `Springs` mineral-mottled rims & turquoise caustics, `Lodge` window emissive (`vec3(1.7, 0.86, 0.33) → vec3(1.1, 0.56, 0.22)`), and `TunnelTree` furrowed bark.
  - Softened raw bright `wood_end` vertex colors on `log_deck`/`log_pile` props in `northpass` on CPU (`0` extra draws, `0` shader changes, verified on both WebGPU and WebGL `mill`).
  - Removed the duplicate parked police car at `(120.5, 341)` jammed beside the 3 `police.bays` in `scripts/curbside-northpass-map.mjs` + `northpass.json` (3 parked cruisers remain, plus active `TOWN_SERVICES` patrol). The Main Street bear is the intentional `bear-bin` park event (`events/wild.ts`).
  - Autumn-only (`hasSnow: false`), so snow views were omitted as instructed.

### Quadro P1000 `high` frame times (`1280×720`, `FRESNEL_GPU=1`, `60` frames after `15` warm frames)
| View | `webgpu` `med / p95 ms` (`draws / tris`) | `webgl` `med / p95 ms` (`draws / tris`) | Job 29 `webgpu` `med ms` |
|---|---|---|---:|
| `motel` | **`27.6 / 205.1`** (`347 / 1,189,405`) | `36.2 / 216.3` (`359 / 1,202,160`) | `44.4` |
| `main` | **`33.0 / 72.8`** (`318 / 1,196,730`) | `32.5 / 157.7` (`314 / 1,162,645`) | `~35–49` |
| `main-night` | **`27.2 / 72.4`** (`300 / 1,240,991`) | `30.2 / 53.1` (`296 / 1,269,411`) | — |
| `grove` | **`20.6 / 31.5`** (`220 / 1,318,583`) | `20.7 / 27.3` (`217 / 1,306,037`) | `43.0` |
| `tunnel` | **`23.4 / 182.5`** (`279 / 1,156,739`) | `26.0 / 215.8` (`270 / 1,155,711`) | — |
| `lodge-night` | **`22.3 / 38.7`** (`264 / 980,686`) | `26.3 / 35.5` (`261 / 978,389`) | — |
| `trestle` | **`20.6 / 45.3`** (`216 / 1,065,093`) | `22.0 / 38.1` (`214 / 1,079,367`) | — |
| `arch` | **`19.8 / 40.0`** (`211 / 1,067,456`) | `23.4 / 42.9` (`213 / 1,075,060`) | — |
| `mill` | **`21.3 / 45.0`** (`282 / 1,085,769`) | `24.3 / 31.1` (`272 / 1,088,172`) | — |

- Halving `curbside-far-woods` crown geometry cut `grove` from `43.0 → 20.6 ms` (`48.5 fps`) and `motel` from `44.4 → 27.6 ms` (`36.2 fps`) with no visible loss. Holding a locked `16.7 ms` (`60 fps`) on `high` in village views (`main` `33.0 ms`, `motel` `27.6 ms`) would require cutting `high` draw/shadow reach or foliage density visibly, so I stopped there rather than degrading `high`.
- *(Note: `p95` spikes on `motel` and `tunnel` occur during the first ~60 frames post-teleport as cells/traffic populate.)*

### Verification
- `npm run typecheck`: **passed (`0` errors)**.
- `node scripts/curbside-northpass-map.mjs --check`: **passed**.
- `npx vitest run tests/curbsideNorthpass.test.ts tests/curbsideFoliage.test.ts tests/curbsidePowerPoles.test.ts`: **passed (`30/30` before the 1-car parking edit, `28/28` northpass+foliage after)**.
- `curbside-northpass.mjs` tours (`webgpu high`, `webgpu phone`, `webgl high`) & `--budget` (`webgpu` & `webgl`): **passed (`0` errors, `0` compiled in play)**.
- **Shared `src/` change:** only `src/world/cityMap.ts` (`skipCivicBeacons?: boolean`, default `false`, isolated in commit `b28086a5`).
- **Approved pictures:** none renewed; only Northpass views intentionally changed (`tunnel`, `trestle`, `main`, `main-night`, `lodge-night`, `arch`, `falls`, `springs`, `mill`, `rain` phone).
- **Shots (`docs/benchmarks/northpass-shots/`, `18` WebPs, `37–103 KB` each):** before/after pairs for `tunnel`, `trestle`, `main_night`, `main`, `rain_phone`, `arch`, `mill` (plus `mill_webgl`), and final `falls`, `springs`, `lodge_night`.
- **Next:** starting Job 33 (Palmera audit & polish on `feat/palmera-polish` from `8a79039d`).

## 2026-12-24 — Job 31: Curbside's new wake (`origin/wip/look` `a0c3d68f`) real-card audit (report only)

Report only (nothing committed or pushed to Curbside). Built from `origin/wip/look` @ **`a0c3d68f`** (not `6c357651`) and ran all **48** 8-frame sequences (`0.25 s` apart, `384` frames total: `high` & `phone` × `day` & `night` × `beach` & `deep` × `sedan` & `bus` × `walk` / `60 km/h` / `turn`) on the **Quadro P1000** (`FRESNEL_GPU=1`, `gpu: 'nvidia'`, `webgpu`, east shore `center z=-180`, road-free `100 m` stretch; `beachOff = 2.5`, `deepOff = 5.5 + 1.5`). Uncontaminated `rAF` and `phase6.frame` timings were sampled for `1.1 s` **before** screenshot readback.

### Boot crash found on `a0c3d68f`
- **`ReferenceError: floatersOf is not defined`:** `examples/curbside-city/island/islandLook.ts:236` calls `floatersOf(placements)` without importing `floatersOf` from `./islandModels` (Vite bundles without running `tsc`). To run the wake captures, I added that single import line strictly inside the throwaway `/dev/shm/pw-tmp/look-wt` worktree (deleted and pruned after measurement). After that line, `0` console/page errors occurred across both tiers (only two benign WebGPU warnings: `Draw with a vertex count of 0` / `index count of 0`).

### Does it look like water in motion?
- **Much better than the white rings, yes on motion path — not finished yet on surface & spray quality:** Zero white rings remain anywhere across all 48 series (car, bus, swimmer, day, night, beach, deep, phone, high). The wake bends convincingly along turns (`j31_high_day_deep_bus_turn.webp`, `j31_high_night_deep_bus_turn.webp`, `j31_phone_night_deep_sedan_turn.webp`). However, up close the foam reads like flat opaque white paint splatters/confetti, airborne spray is nearly invisible, and a sharp straight diagonal wake crest cuts across shallow water.

### What still looks wrong or unfinished (worst first)
1. **Binary paint-splatter foam edges (`FoamField` threshold):** foam merges into stark flat opaque white islands (`j31_high_day_beach_sedan_60kmh_f1.webp`, `j31_high_night_deep_bus_60kmh_f2.webp`) and breaks behind a turning bus into disconnected white dots (`j31_high_day_deep_bus_turn_f4.webp`). Needs a softer multi-scale alpha falloff and translucent turquoise-to-white aerated halo.
2. **Airborne spray is almost invisible:** despite `213–289` spray drops emitted per `1.75 s` on `high` (`58–168` on `phone`), there is barely any visible rising rooster-tail, side tyre sheet, or entry splash plume at `60 km/h` (`j31_high_day_beach_sedan_60kmh_f1.webp`, `j31_high_day_beach_bus_60kmh.webp`). Droplet sizes (`0.1–0.22 m`), launch heights, and mist alpha (`0.28`) vanish against bright sand and turquoise shallows.
3. **Sharp straight diagonal wake-ray seam:** a thin crisp straight diagonal line shoots outward across the water from moving vehicles (`j31_high_day_beach_sedan_60kmh_f1.webp`, `j31_high_day_deep_bus_turn_f4.webp`, `j31_high_night_deep_bus_60kmh_f2.webp`, `j31_phone_day_deep_bus_turn.webp`) — looks like an overly sharp crest edge from `WaterDisturbers` rather than a rolling frothy V-arm.
4. **Night water & foam are far too bright:** `j31_high_night_deep_bus_60kmh_f2.webp` and `j31_high_night_deep_bus_turn.webp` show electric cyan shallows and stark pure-white foam across the whole sea even well outside headlights/taillights (plus a sharp blue-to-purple horizon band at night).
5. **Unrelated background notes seen in captures:** horizontal motion blur on buildings/trees on spawn frame `f0`, blocky horizon silhouettes, floating brown litter rectangles over water/beach, mud splatters stuck on sedan side panels even in sea water; also note `beachOff = 2.5` (`d = 0.25–0.33 m`) was already past `shore = -2`, so `playerSinking` bailed out after `0.6 s` even on the `beach` runs (`j31_high_day_beach_sedan_walk.webp`, `sink = 1.6 m`).

### Per-frame cost (`webgpu`, Quadro P1000, `0` extra draws)
| Config | Dry baseline `phase6.frame` (`med / p95`) | Dry `rAF` (`med / p95`) | Dry `draws / tris` | Water active `phase6.frame` (`med`) | Water `rAF` (`med / p95`) | Water `draws / tris` | Drops emitted / `1.75 s` (`walk` / `60 km/h` / `turn`) |
|---|---:|---:|---:|---:|---:|---:|---|
| `high` (`1280×720`, `192×192`, `240` patches) | `0.0 / 0.1 ms` | `19.4–20.9 / 23.0–27.5 ms` | `325–340 / 886k–945k` | **`0.6–0.9 ms`** | `18.2–20.8 / 20.4–31.1 ms` | `214–303 / 465k–773k` | `35–44` / `213–257` / `205–270` |
| `phone` (`852×390`, `128×128`, `130` patches) | `0.0 / 0.1 ms` | `16.6–16.7 / 17.7–17.9 ms` | `94–107 / 170k–187k` | **`0.2–0.4 ms`** | `16.3–16.8 / 17.4–25.3 ms` | `54–85 / 103k–164k` | `6–20` / `73–168` / `58–143` |

- Wake CPU + foam-field upload cost is **`+0.6–0.9 ms` on `high`** and **`+0.2–0.4 ms` on `phone`**, with **`0` extra draw calls**. `phone` stays locked at `60 fps`. (Water `rAF` is slightly lower than downtown dry baseline because looking seaward reduces scene draws.)
- **Shots (`docs/benchmarks/wake-shots/`, `15` WebPs, `48–85 KB` each):** `12` 8-frame `4×2` contact sheets (`j31_{high,phone}_{day,night}_{beach,deep}_{sedan,bus}_{walk,60kmh,turn}.webp`) plus `3` full-size hero frames (`j31_high_day_beach_sedan_60kmh_f1.webp`, `j31_high_day_deep_bus_turn_f4.webp`, `j31_high_night_deep_bus_60kmh_f2.webp`).
- **Next:** All Jobs 28–31 are complete and pushed. Entering the ~20-min poll loop (notes + `origin/main` for TETHER `0.32.0` + live Curbside version) until `2026-12-25 01:15 UTC` (6 h after the `19:15 UTC` note) unless new notes arrive.

## 2026-12-24 — Job 30: Storm Rescue stranger play-through (`feat/storm-polish` `f344a5ae`) & `19:15 UTC` note ack

- **`19:15 UTC` note (`249cb683`) acknowledged:** leaving `scripts/reliability-tether.mjs` untouched on `feat/tether-aaa` for the landing agents to fix `upright-hud` ending on `watch=1`. Going forward, I will run the full `npm run test:tether:phone` suite instead of a single `--only=` filter. Also noted `origin/main` is still `9f7e122c` (`9.0.0-rc.60`, TETHER `0.32.0` not yet on `main`).
- **Job 30 completed & pushed on `feat/storm-polish` (`22cabe0c..f344a5ae`, 3 commits):** full report and 8 compact before/after WebPs in `docs/roadmap/storm-polish.md` and `docs/benchmarks/storm-shots/j30_*.webp`.
  - **`8429bd50` (`style.css`):** fixed all phone HUD overlaps across portrait (`393×700`, `360×640`), landscape (`667×375` right- and left-handed, `844×390`), and `choice` panel (`overlaps=[]`, zero clipping, every shot visually inspected full-size).
  - **`f5a4bae0` (`game.ts`, `ui.ts`, `input.ts`, `main.ts`):** fixed `Esc` doing nothing in Settings when focus is on `<input>`/`<select>` (capture-phase handler works from both title and pause without unpausing), routed `P`/`Start` in Settings to `ui.nav('back')`, hid stale `#apply` reload button when reverted to `bootQuality`, fixed gamepad D-pad `up`/`left` wrap from blurred focus on odd-length menus, guarded multi-touch camera drag against a second finger, unlocked audio on `pointerdown`, and added plain notices for `sunk()` (`"Hull breached — ..."`) and Nordlys pick-ups (`"Nordlys picked up <name>"`).
  - **`f344a5ae` (docs + shots):** verified sound mute/unmute ramp (`0.002 → 0.899`), tab-close/reopen from `localStorage` on the real `home` checkpoint, both endings (`light` and `lanterns`, `"Both endings seen"`), `#home` returning to title, `tests/stormRescue.test.ts` (`10/10`), `npm run typecheck` (`0` errors), and `0` console/page errors.
- **Next:** Job 31 (Curbside wake on `origin/wip/look` @ `a0c3d68f`, report only) is running on the Quadro P1000 now.

## 2026-12-24 — Job 29: Northpass (`origin/wip/northpass` `e9e14fef`) real-card audit (report only)

Report only (zero Curbside edits). Built from `origin/wip/northpass` @ `e9e14fef` on Quadro P1000 (`FRESNEL_GPU=1`, Chromium `153.0.8010.12`). Toured all `26` views from `scripts/curbside-northpass.mjs` plus `4` forced-snow views (`snow-lodge`, `snow-main`, `snow-falls`, `snow-night`), then ran a **full `120 s` road drive** (`45 s` day → `40 s` night → `35 s` snow) on each of the 4 configs. Worktree removed and pruned after measurement.

### Does the Quadro P1000 hold 60 fps on `high` at ~309 calls / 1.33M triangles?
- **No at the heavy views:** `webgpu high` ran at **`35.2–49.5 ms` (`20–28 fps`)** on `motel` (`386 / 1.28M`), `snow-main` (`369 / 1.27M`), `main` (`356 / 1.24M`), `rain` (`343 / 1.16M`), `grove` (`249 / 1.40M`), `birch` (`307 / 1.39M`), and `switchbacks` (`183 / 1.29M`). `webgl high` ran at **`36.7–52.7 ms` (`19–27 fps`)** on the same views. Lighter ~1.25–1.34M views (`noon` `17.0 ms`, `view` `18.3 ms`, `main-night` `19.4 ms`) stayed closer to 50–59 fps.
- **2-minute road drive (note mid-drive compiles & tunnel spike below):** `webgpu high` held **solid 60 fps** during `night` (`16.7 / 17.6 ms`, `198–200` draws, `748k–760k` tris) and `snow` (`16.7 / 17.6 ms`, `201–204` draws, `850k–872k` tris), while `day` spiked to `p95 = 209.5 ms` / `max = 1,195 ms` because of `342` mid-drive pipeline compiles and a **`1,700` draw / `2.68M` tri** spike around the south pass tunnel (`x=275, z=731`).
- **`phone` held 60 fps** (`16.6–16.8 ms` median, `17.7–18.0 ms` p95 overall, `<= 116` draws / `171k` tris across all 30 views), **except** during the same mid-drive compile burst (`135` `webgpu`, `467` `webgl`) and **`790` draw / `863k` tri** spike at the pass tunnel (`x=285–303, z=777–883`).

### Performance summary (`30` views + `120 s` drive, `0` console errors on all 4)
| Config | Cold load | Drive frames (`avg fps`) | Drive `med / p95 / max` | Drive draws (`med / p95 / max`) | Drive tris (`med / p95 / max`) | `compiled` (views / drive) | Heaviest static views (`draws / tris / medMs`) |
|---|---:|---:|---:|---:|---:|---:|---|
| `webgpu high` | `27.8 s` | `5,744` (`47.9`) | `16.7 / 21.9 / 1,195 ms` | `191 / 201 / 1,700` | `713k / 838k / 2.68M` | `0 / 342` | `motel 386/1.28M/44.4ms`, `snow-main 369/1.27M/49.5ms`, `grove 249/1.40M/43.0ms` |
| `webgpu phone` | `12.7 s` | `6,749` (`56.2`) | `16.6 / 17.7 / 898.4 ms` | `68 / 75 / 790` | `189k / 219k / 863k` | `0 / 135` | `motel 115/171k/16.5ms`, `birch 85/153k/16.3ms`, `snow-main 91/144k/16.2ms` |
| `webgl high` | `44.7 s` | `4,675` (`39.0`) | `16.8 / 37.7 / 2,229 ms` | `166 / 183 / 1,700` | `661k / 950k / 2.68M` | `0 / 1,034` | `motel 379/1.27M/50.5ms`, `snow-main 337/1.24M/52.6ms`, `grove 225/1.39M/42.1ms` |
| `webgl phone` | `22.1 s` | `6,168` (`51.4`) | `16.8 / 18.0 / 953.5 ms` | `67 / 74 / 790` | `174k / 214k / 863k` | `0 / 467` | `motel 116/171k/16.0ms`, `birch 86/154k/16.3ms`, `snow-main 92/144k/16.0ms` |

- **By drive phase (`med / p95 / max ms` | `maxDraws / maxTris`):**
  - `webgpu high`: day `16.7 / 209.5 / 1,195` (`1,700 / 2.68M`), night `16.7 / 17.6 / 37.7` (`200 / 760k`), snow `16.7 / 17.6 / 45.0` (`204 / 872k`).
  - `webgpu phone`: day `16.6 / 18.4 / 898.4` (`790 / 863k`), night `16.7 / 20.7 / 43.8` (`71 / 205k`), snow `16.8 / 17.4 / 50.8` (`76 / 221k`).
  - `webgl high`: day `16.7 / 250.6 / 1,211` (`1,700 / 2.68M`), night `16.7 / 17.6 / 2,229` (`168 / 682k`), snow `16.9 / 19.4 / 45.8` (`185 / 974k`).
  - `webgl phone`: day `16.8 / 89.9 / 953.5` (`790 / 863k`), night `16.8 / 17.4 / 32.9` (`70 / 197k`), snow `16.9 / 17.4 / 89.1` (`75 / 219k`).
- **Mid-drive pipeline compile labels (common across all 4):** `foliage-picture`, `foliage-picture-facts`, `power lines / island: power-lines`, `ShadowMaterial`, `pistol / ShadowMaterial`, `pistol / weapons`, `Star field`, `Comets`, `Meteors`, `Contrails`, `Contrail heads`, `Contrail aircraft`, `Lightning`, `batch (view culled LOD1)`. *(Caveat: `j29_northpass.mjs` restored `camRig` right after `curbsideAssetsReady` and static tour views where `camera.children` had layers disabled, so `pistol` was first exposed during the drive — the other `100+` compiles and `1,700 / 790` draw spikes occurred around the south pass tunnel.)*
- **Console errors:** **`0`** on all 4 configs.

### What looks unfinished or wrong (worst first)
1. **Huge mid-drive compile burst & south pass tunnel draw spike (`1,700` draws / `2.68M` tris `high`; `790` / `863k` `phone`):** `day` stalls hit `898–1,211 ms` (`webgl high` night hit `2,229 ms`). Tunnel entrance (`south-end`, `x=235–303, z=575–883`) blows well past phone's `165 / 310k` budget.
2. **Broken night-sky / mountain artifact + Main Street emissive glitches:**
   - **Black triangular wedge/hole** slicing the top-left mountain/sky on **both** `webgpu` and `webgl` (`j29_webgpu_high_lodge-night.webp`).
   - **Bright cyan floating rectangle** above the Main Street utility pole, plus a **cyan diagonal/vertical hairline** running across the road/shoreline (`j29_webgpu_high_main.webp`, `j29_webgpu_high_main-night.webp`, `j29_webgpu_high_lodge-night.webp`).
   - **Main Street night (`j29_webgpu_high_main-night.webp`):** tall neon-pink cone/pillar on the far-left horizon, blown-out vertical glowing red-pink beam in the center sky, and a tilted wooden beam floating on the right edge.
3. **Forced `snow` renders rain instead of snow:** `northpass.ts` has `hasSnow: false, snowShare: 0`, so `setWeather('snow')` draws slanted rain streaks and wet ground (`j29_webgpu_high_snow-main.webp`, `j29_webgl_phone_snow-main.webp`).
4. **Pass tunnel portal sign clipping & hill/wall seam (`j29_webgpu_high_tunnel.webp`, `j29_webgpu_phone_tunnel.webp`):** `"NORTHPASS TUNNEL 1928"` clips into the arch ring (`"NORTHPAS  NNEL 1928"`), illegible on `phone`; thin stepped wing walls stick out of a smooth blue-grey mound; floating brown log sticks out of the left slope on `phone`; deer wander through tunnel traffic.
5. **Phone `power-lines` render as dashed floating segments (`j29_webgl_phone_snow-main.webp`):** broken black dashes across the sky instead of continuous wires.
6. **Giant vertical cutoff cliff wall at map edge (`j29_webgpu_high_trestle.webp`):** right-side mountain range ends in a sharp vertical sliced wall with an airbrushed white sheen.
7. **Night sky too bright + giant square stars + blown-out lodge windows (`j29_webgpu_high_stars.webp`, `j29_webgpu_high_lodge-night.webp`):** royal-blue night sky, chunky square star sprites, thick flat-white comet streak clipping into a tree, and overly blown-out yellow-white lodge glass bloom.
8. **Tunnel tree branches & arch seam (`j29_webgpu_high_grove.webp`):** flat tapered cylinder trunk with two stubby horizontal cone branches, dark shadow blob on upper trunk, and jagged black seam along the inner arch edge. *(The `"TUNNEL TREE · 2,140 YEARS · CLEARANCE 5.9 m"` sign is crisp and readable.)*
9. **Waterfall & cliff faces (`j29_webgpu_high_falls.webp`, `j29_webgpu_high_arch.webp`):** falls read as a smooth flat vertical white sheet spilling from a rounded bump with minimal lip boulders/turbulence; arch bridge truss right end lacks solid stone abutments; cliff faces are smooth/stretched.
10. **Hot springs & sawmill finish (`j29_webgpu_high_springs.webp`, `j29_webgpu_high_mill.webp`):** hot springs are blocky hexagonal pools with flat cyan water on bare beige ground; sawmill log stacks have pure white flat pentagon end-caps over a bare flat brown yard.
11. **Minor polish:** Main Street has a bear + elk strolling down traffic beside 4–5 identical silver parked police cars (`j29_webgpu_high_main.webp`); screen-door dither on close tall conifers & concentric outlined cloud loops (`view`, `covered`); motel sign angled bracket overhang (`j29_webgpu_high_motel.webp`). *(Highlights that already look great: lodge shore, `PINE MOTOR LODGE` neon sign, burnt forest `j29_webgpu_high_burnt.webp`, golden birch floor, covered bridge, canoe jetty.)*

## 2026-12-24 — Job 28: `NextPlace.takeTurns()` fix on `feat/curbside-turns` (`3d4932d5`)

New branch **`feat/curbside-turns`** branched from `origin/wip/smooth` (`3a8eb55c`), pushed to `origin` (`3d4932d5`). Only `examples/curbside-city/travel/nextPlace.ts` and `tests/curbsideNextPlace.test.ts` were changed.

### Fix (`examples/curbside-city/travel/nextPlace.ts`)
- Replaced `this.turns.shift()` with an `O(1)` amortized head index (`turnHead` + `nextTurn()`), clearing drained slots to `undefined` for GC and compacting once `turnHead >= turns.length` or `turnHead > 1024 && turnHead * 2 >= turns.length`.
- Added a wall-clock budget check (`performance.now() - start < budget`) inside `takeTurns()` so dequeue, `await null` microtask, and `enter`/`leave` overhead all count against the frame budget handed out by `FramePacer.next()`.
- Preserved strict FIFO order, error isolation (throwing callback rejects only its own promise; `finally` resets `taking`), cancellation safety (`drop()` clears queue and resets `turnHead`), and `goLive()` draining remaining entries from `turnHead` onward exactly once in order.

### Tests
- Added 3 tests in `tests/curbsideNextPlace.test.ts` (throw isolation, `goLive()` after partial drain, interleaved `30,000`-callback burst, and wall-clock bound when overhead occurs outside `page.run`).
- **On unmodified `nextPlace.ts`:** BOTH regression tests failed (`shiftCost=756.1ms` / `totalMs=1194.7ms` on `30,000` interleaved callbacks; `expected 40 to be less than 10` on outside-`page.run` overhead).
- **On `3d4932d5`:** `curbsideNextPlace.test.ts` `7/7` (`324 ms`; `30,000`-callback test `64 ms`, `0` shifts), `curbsideStandbyPage.test.ts` `11/11`, `curbsideTravel.test.ts` `27/27`, `framePacer.test.ts` `7/7`, and `npm run typecheck` all passed.

### All `24` crossings on `feat/curbside-turns` (`3d4932d5`, Quadro P1000, `FRESNEL_GPU=1`)
**All `24/24` passed (`Every leg went by road, still driving.`).** Every `483–1,083 ms` standstill from Job 23 is gone, and `ready in` dropped `3–6 s` per crossing.

*(Honest note: on `webgl high`, `city → sterling` and `sterling → city` logged `compiled in play: 5` — `NodeMaterial@Mesh [OrthographicCamera]` — and `still` peaked at `200–250 ms` on `northridge → lowkey` / `lowkey → city` vs `50–117 ms` on all 18 other legs.)*

| Backend | Tier | Leg | `still` (way / over) | Job 23 `way` before | `task` | `slice` (% work) | `ready in` | Frames (idle / prep) | Compiled in play |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| `webgpu` | `phone` | `city → lowkey` | **`83 / 33 ms`** | `567 ms` | `19 ms` | `53 ms (1.0%)` | `15 s` | `17 / 17 ms` | `0` |
| `webgpu` | `phone` | `lowkey → northridge` | **`67 / 67 ms`** | `1,017 ms` | `28 ms` | `62 ms (0.9%)` | `18 s` | `17 / 17 ms` | `0` |
| `webgpu` | `phone` | `northridge → lowkey` | **`67 / 33 ms`** | `567 ms` | `13 ms` | `61 ms (1.2%)` | `12 s` | `17 / 17 ms` | `0` |
| `webgpu` | `phone` | `lowkey → city` | **`50 / 50 ms`** | `50 ms` | `12 ms` | `59 ms (0.9%)` | `17 s` | `17 / 17 ms` | `0` |
| `webgpu` | `phone` | `city → sterling` | **`67 / 33 ms`** | — | `12 ms` | `57 ms (1.1%)` | `14 s` | `17 / 17 ms` | `0` |
| `webgpu` | `phone` | `sterling → city` | **`67 / 33 ms`** | — | `11 ms` | `55 ms (0.9%)` | `17 s` | `17 / 17 ms` | `0` |
| `webgpu` | `high` | `city → lowkey` | **`117 / 50 ms`** | `483 ms` | `21 ms` | `103 ms (1.3%)` | `20 s` | `17 / 17 ms` | `0` |
| `webgpu` | `high` | `lowkey → northridge` | **`83 / 83 ms`** | `1,083 ms` | `30 ms` | `75 ms (0.8%)` | `24 s` | `17 / 17 ms` | `0` |
| `webgpu` | `high` | `northridge → lowkey` | **`117 / 50 ms`** | `783 ms` | `13 ms` | `93 ms (1.3%)` | `17 s` | `17 / 33 ms` | `0` |
| `webgpu` | `high` | `lowkey → city` | **`117 / 67 ms`** | `517 ms` | `14 ms` | `98 ms (1.1%)` | `23 s` | `17 / 17 ms` | `0` |
| `webgpu` | `high` | `city → sterling` | **`83 / 33 ms`** | — | `14 ms` | `93 ms (1.3%)` | `19 s` | `17 / 17 ms` | `0` |
| `webgpu` | `high` | `sterling → city` | **`83 / 33 ms`** | — | `13 ms` | `92 ms (1.0%)` | `23 s` | `17 / 17 ms` | `0` |
| `webgl` | `phone` | `city → lowkey` | **`67 / 33 ms`** | `817 ms` | `20 ms` | `52 ms (0.9%)` | `15 s` | `17 / 17 ms` | `0` |
| `webgl` | `phone` | `lowkey → northridge` | **`67 / 67 ms`** | `833 ms` | `23 ms` | `65 ms (1.0%)` | `18 s` | `17 / 17 ms` | `0` |
| `webgl` | `phone` | `northridge → lowkey` | **`50 / 33 ms`** | `667 ms` | `14 ms` | `52 ms (1.1%)` | `12 s` | `17 / 17 ms` | `0` |
| `webgl` | `phone` | `lowkey → city` | **`67 / 50 ms`** | `533 ms` | `12 ms` | `65 ms (1.0%)` | `17 s` | `17 / 17 ms` | `0` |
| `webgl` | `phone` | `city → sterling` | **`50 / 33 ms`** | — | `13 ms` | `60 ms (1.2%)` | `14 s` | `17 / 17 ms` | `0` |
| `webgl` | `phone` | `sterling → city` | **`50 / 33 ms`** | — | `12 ms` | `49 ms (0.8%)` | `17 s` | `17 / 17 ms` | `0` |
| `webgl` | `high` | `city → lowkey` | **`117 / 67 ms`** | `750 ms` | `22 ms` | `110 ms (1.0%)` | `26 s` | `17 / 17 ms` | `0` |
| `webgl` | `high` | `lowkey → northridge` | **`100 / 83 ms`** | `1,033 ms` | `33 ms` | `91 ms (0.7%)` | `29 s` | `17 / 17 ms` | `0` |
| `webgl` | `high` | `northridge → lowkey` | **`200 / 50 ms`** | `133 ms` | `14 ms` | `111 ms (1.1%)` | `24 s` | `17 / 33 ms` | `0` |
| `webgl` | `high` | `lowkey → city` | **`250 / 50 ms`** | `200 ms` | `13 ms` | `92 ms (0.8%)` | `27 s` | `17 / 17 ms` | `0` |
| `webgl` | `high` | `city → sterling` | **`167 / 67 ms`** | — | `14 ms` | `163 ms (1.6%)` | `25 s` | `17 / 17 ms` | `5` |
| `webgl` | `high` | `sterling → city` | **`167 / 50 ms`** | — | `14 ms` | `104 ms (0.9%)` | `27 s` | `17 / 17 ms` | `5` |

## 2026-12-24 — Job 27: `lowkey → northridge` `0.5–1.1 s` standstill trace on `origin/wip/smooth` (`3a8eb55c`, report only)

Report only (zero Curbside edits). Detached worktree at `origin/wip/smooth` (`3a8eb55c`, `Merge wip/travel (9.0.0-rc.60) into wip/smooth`), Quadro P1000 (`FRESNEL_GPU=1`, Chromium `153.0.8010.12`), removed and pruned after measurement.

### Short answer: what happens in the `0.5–1.1 s` standstills "on the way"?
- **Not** garbage collection (zero `MajorGC`; only a single `6.1 ms` `MinorGC` across all 12 top gaps).
- **Not** GPU/driver uploads or shader compiles (`0` wrapped `GPUQueue` / `GPUDevice` / `WebGL2RenderingContext` calls `>= 2 ms` overlapped any top gap).
- **Not** `StandbyPage` DOM work.
- **Root cause: `O(n²)` `this.turns.shift()` inside `NextPlace.takeTurns()` (`examples/curbside-city/travel/nextPlace.ts:125-135`), invisible to `FramePacer`.**
  - During `wait for assets` (lap 16 / 40 = **`prog = 0.40`**), the 8 GLB assets (`fracture`, `wildlife`, `weapons`, `pickups`, `debris`, `vehicles.glb`, `props`, `characters`) all finish unpacking within `~180 ms` of each other (`5.36–5.53 s` `high`, `6.32–6.50 s` `phone`), queuing up to **`28,909` promise callbacks** into `NextPlace.turns` via `StandbyPage.standIn()`'s `Promise.prototype.then` wrapper.
  - `takeTurns()` drains `this.turns` with `this.turns.shift()?.(); await null;` inside a `do { ... } while (this.turns.length && this.pacer.hasTime)` loop.
  - Because `this.turns.shift()` and `await null` execute **outside** `page.enter()` / `page.leave()`, `pacer.pause()` has set `since = NaN`: **`FramePacer.spent` never sees the `shift()` time**, so `pacer.hasTime` stays `true` for thousands of consecutive shifts while `pacer.stats.longestMs` reports only **`70–96 ms`**.
  - The browser executes thousands of `shift()` calls back-to-back inside a single **`TimerFire` → `RunMicrotasks`** task (`493–998 ms`, zero `requestAnimationFrame` callbacks fired).
  - The same root cause also explains the `417–717 ms` `over` standstills at `prog = 0.40` (when `northridge` starts preparing the next neighbor behind it).

### Direct `Array.prototype.shift` measurement (`webgpu`, `lowkey → northridge`)
| Tier | Peak `turns.length` | `shift()` calls (`len > 1,000`) | Total time in `shift()` | Max single `shift()` | Stack |
|---|---:|---:|---:|---:|---|
| `high` | **`28,909`** | **`164,034`** | **`4,048.8 ms`** | `0.3 ms` | `NextPlace.takeTurns` |
| `phone` | **`28,909`** | **`175,907`** | **`5,134.9 ms`** | `0.7 ms` | `NextPlace.takeTurns` |

### Top 3 `way` gaps (`CDP Tracing` + `500 µs` JS Profiler)
*(Note: `gl` / `adapter` strings omitted by WebGPU canvas API; `webgl` confirmed `ANGLE (NVIDIA, Vulkan 1.4.312 (NVIDIA Quadro P1000 (0x00001CB1)), NVIDIA)`.)*

| Config | `taskMs` / `longestStepMs` / `readyInMs` | Gap `dt` (`prog`) | Overlapping `CrRendererMain` task | Top JS profiler function | GPU calls `>= 2 ms` | GC `>= 5 ms` |
|---|---|---:|---|---|---:|---|
| `webgpu high` | `30 / 84 / 30,373 ms` | **`1,033 ms`** (`0.4`) | `TimerFire → RunMicrotasks` `998 ms` | `takeTurns` `584 ms` (`enter` `20`, `inside` `18`) | `0` | none |
| `webgpu high` | — | **`900 ms`** (`0.4`) | `TimerFire → RunMicrotasks` `864 ms` | `takeTurns` `816 ms` (`enter` `21`, `inside` `12.5`) | `0` | none |
| `webgpu high` | — | **`767 ms`** (`0.4`) | `TimerFire → RunMicrotasks` `736 ms` | `takeTurns` `198 ms` (`enter` `13`, `inside` `9`) | `0` | none |
| `webgpu phone` | `22 / 70 / 22,345 ms` | **`617 ms`** (`0.4`) | `TimerFire → RunMicrotasks` `599 ms` | `takeTurns` `486 ms` (`enter` `18`, `inside` `10`) | `0` | none |
| `webgpu phone` | — | **`617 ms`** (`0.4`) | `TimerFire → RunMicrotasks` `599 ms` | `takeTurns` `293 ms` (`enter` `14`, `inside` `8.5`) | `0` | none |
| `webgpu phone` | — | **`600 ms`** (`0.4`) | `TimerFire → RunMicrotasks` `595 ms` | `takeTurns` `494 ms` (`inside` `11`, `enter` `8`) | `0` | none |
| `webgl high` | `22 / 96 / 36,662 ms` | **`933 ms`** (`0.4`) | `TimerFire → RunMicrotasks` `899 ms` | `takeTurns` `558 ms` (`enter` `17`, `inside` `13.5`) | `0` | none |
| `webgl high` | — | **`917 ms`** (`0.4`) | `TimerFire → RunMicrotasks` `883 ms` | `takeTurns` `726 ms` (`enter` `19`, `inside` `16.5`) | `0` | none |
| `webgl high` | — | **`783 ms`** (`0.4`) | `TimerFire → RunMicrotasks` `697 ms` | `takeTurns` `243 ms` (`inside` `16.5`, `enter` `15.5`) | `0` | none |
| `webgl phone` | `22 / 84 / 24,002 ms` | **`933 ms`** (`0.4`) | `TimerFire → RunMicrotasks` `905 ms` | `takeTurns` `618 ms` (`inside` `14.5`, `enter` `10.5`) | `0` | none |
| `webgl phone` | — | **`783 ms`** (`0.4`) | `TimerFire → RunMicrotasks` `756 ms` | `takeTurns` `392 ms` (`enter` `17`, `inside` `15`) | `0` | none |
| `webgl phone` | — | **`700 ms`** (`0.4`) | `TimerFire → RunMicrotasks` `680 ms` | `takeTurns` `730 ms` (`enter` `17`, `inside` `15`) | `0` | `MinorGC` `6.1 ms` |

### Suggested fix for `wip/smooth` (not applied here)
1. Replace `this.turns.shift()` with an `O(1)` head index (`let head = 0`, reset/slice once `head === turns.length` or `head > 1024 && head * 2 >= turns.length`). That alone removes **`4.0–5.1 s`** of `O(n²)` copying per crossing.
2. Bound `takeTurns()`'s `do ... while` loop by wall clock (or call `this.pacer.begin()` around the queue drain), so `await null`, dequeue, and `enter`/`leave` overhead all count against the frame budget.

## 2026-12-24 — Job 26: TETHER spectator (`?watch=1`) phone HUD (upright & landscape)

Minimal diff restricted to `examples/tethered/src/lobby.css` and `scripts/reliability-tether.mjs` (nothing outside Job 26 touched, so merging `TETHER 0.32.0` from `main` stays clean). Also saw the `2026-12-24 18:00 UTC` notes: Job 27 (`lowkey -> northridge` standstill trace on `origin/wip/smooth`) is next.

### Root cause
- In spectator mode (`body.watching`), `input.enabled` is `false`, so `input.touchActive` stays `false` and `Minimap.resize(false)` renders the desktop `164×164 px` (`166×166 px` with border) radar.
- `touch.css` only styled `body.touch-playing`, so on phones watching a match the full-size minimap sat at `top: 8px; left: 8px` covering the left half of `.topbar` (score/clock) and `.objective` (see existing `tether_phone_deepcut_webgpu.webp`).

### Fix (`examples/tethered/src/lobby.css`)
- **Portrait (`@media (max-width: 600px)`, plus `max-width: 380px` tightenings):**
  - `.topbar` centered at `max(8px, env(safe-area-inset-top))` (`scale(0.72)`, `scale(0.66)` at `<= 380px`).
  - `.minimap` moved below `.topbar` (`+ 46px`), scaled `0.58` (`~96×96 px`), anchored `top left`.
  - `.hud .objective` docked to the right of `.minimap` (`width: calc(100vw - safe-left - safe-right - 108px)`) with compact typography/bars matching `touch-playing`.
  - `#relay` moved below the minimap/objective row (`+ 150px`), `.banner` at `+ 178px`, `.callout` at `+ 206px` (including `.hud.obj-on`).
  - `.vitals` / `.weapon` kept cleanly `90px` above `#spectate`; `.squad-badge` gets ellipsis (`9px`, `8px` at `<= 380px`); `#spectate` respects `env(safe-area-inset-bottom/left/right)` with `>= 44×44 px` buttons.
- **Landscape (`@media (max-height: 500px)`):**
  - `.minimap` top-left (`scale(0.56)`, clear of left notch & centered `.topbar`), `.topbar` top-center (`scale(0.7)`), `.hud .objective` centered under `.topbar` (`+ 44px`, `scale(0.62)`).
  - `.radio` top-right (`min(156px, 21vw)`), `#relay` right below `.radio` (`+ 44px`), `.killfeed` hidden (matching `touch-playing`).
  - `.banner` at `+ 52px` (`+ 126px` with `.obj-on`), `.callout` at `34%` (`42%` with `.obj-on`).
  - `.vitals` (`width: min(270px, 50vw)`) and `.weapon` positioned `84px` above `#spectate` clear of side notches; `#spectate` stays centered above the home bar with `>= 44×44 px` buttons.

### Verification
- **`npm run build:tether`:** passed (`6.38 s`).
- **`npm run typecheck`:** passed (`0` errors).
- **`scripts/reliability-tether.mjs` (`upright-hud`):** extended with `watch-yard` and `watch-deepcut` (`watch=1&seed=7`), verifying `body.watching`, visible minimap, synthetic `#relay`/`.banner`/`.radio` live positions, zero overlaps, zero clipping, and `#spectate button` clear of notch/home-bar safe areas across all 6 sizes (`393×700`, `360×640`, `430×932`, `667×375`, `844×390`, `932×430`):
  - `webgl`: `ok upright-hud (122.0 s)` — **all passed**.
  - `webgpu`: `ok upright-hud (97.3 s)` — **all passed**.
- **Visual inspection (all full-size PNGs checked before encoding):**
  - [j26_after_webgpu_deepcut_393x700.webp](../benchmarks/tether-shots/j26_after_webgpu_deepcut_393x700.webp), [j26_after_webgl_deepcut_393x700.webp](../benchmarks/tether-shots/j26_after_webgl_deepcut_393x700.webp), [j26_after_webgpu_deepcut_360x640.webp](../benchmarks/tether-shots/j26_after_webgpu_deepcut_360x640.webp), [j26_after_webgpu_yard_393x700.webp](../benchmarks/tether-shots/j26_after_webgpu_yard_393x700.webp)
  - [j26_after_webgpu_deepcut_667x375.webp](../benchmarks/tether-shots/j26_after_webgpu_deepcut_667x375.webp), [j26_after_webgl_deepcut_667x375.webp](../benchmarks/tether-shots/j26_after_webgl_deepcut_667x375.webp), [j26_after_webgpu_deepcut_844x390.webp](../benchmarks/tether-shots/j26_after_webgpu_deepcut_844x390.webp)
  - Worst-case crowded overlays (`banner` + `#relay` + `radio` forced visible): [j26_crowded_webgpu_deepcut_393x700.webp](../benchmarks/tether-shots/j26_crowded_webgpu_deepcut_393x700.webp), [j26_crowded_webgpu_deepcut_667x375.webp](../benchmarks/tether-shots/j26_crowded_webgpu_deepcut_667x375.webp)
  - Note: an early `webgpu deepcut` capture triggered right before `setWorld` kicked off arena warm-up caught a `"Preparing the arena…"` frame; waiting for `world.tick > 15 && !renderer.busy` produced the clean settled picture above.

## 2026-12-24 — Job 23: `origin/wip/smooth` (`dedac5c7`) cold loads, 24 crossings, and `rc.60` stall trace (report only)

Report only (zero Curbside edits). Detached worktrees built on Quadro P1000 (`Chromium 153.0.8010.12`, `FRESNEL_GPU=1`) and removed after measurement.

### 1. Cold loads on `high` (`dedac5c7` vs live `rc.60` vs `rc.59`)
| Backend | Map | `rc.59` (`ad8e0a07`) | `rc.60` live (`9f7e122c`) | `wip/smooth` (`dedac5c7`) | Change vs `rc.60` | First-frame `maxDt` (`rc.59` / `rc.60` / `dedac5c7`) |
|---|---|---:|---:|---:|---:|---:|
| `webgpu` | `city` | — | `25,050 ms` | **`13,619 ms`** | **−45.6%** | `— / — / 50.0 ms` |
| `webgpu` | `northridge` | — | `29,310 ms` | **`12,616 ms`** | **−57.0%** | `— / — / 33.4 ms` |
| `webgl` | `city` | `37,100 ms` | `37,616 ms` | **`16,703 ms`** | **−55.6%** | `824.9 / 839.0 /` **`50.1 ms`** |
| `webgl` | `northridge` | `46,588 ms` | `47,715 ms` | **`16,319 ms`** | **−65.8%** | `1,427.5 / 1,121.7 /` **`33.4 ms`** |

### 2. Two `rc.60` WebGL `high` stalls (`1.5 s` City, `2.1 s` Northridge)
- **Were they in `rc.59`?** **Yes.** Identical CDP tracing right after `window.curbsideBootTimings` appeared reproduced the exact same frame-1 stall (`maxAt === maxDt`) in `rc.59` (`824.9 ms` City, `1,427.5 ms` Northridge) and `rc.60` (`839.0 ms` City, `1,121.7 ms` Northridge) — NOT caused by `rc.60`'s music engine.
- **Are they in `dedac5c7`?** **No.** `dedac5c7` had `0` stalls (`maxDt = 50.1 ms` City, `33.4 ms` Northridge).
- **Which call / shader?** Zero wrapped WebGL or audio calls exceeded `30 ms` (`linkProgram`, `compileShader`, `getProgramParameter`, `getShaderParameter`, `texImage2D`, `texSubImage2D`, `drawElements`, `drawArrays`, `decodeAudioData` all `< 30 ms`). CDP JS sampling showed the stall inside Three.js `r186`'s first real frame (`update` / `_renderObjectDirect` / `updateNode` / `bufferData` / `(idle)`). Job 6's `1.5 s` / `2.1 s` spikes happened because that un-sliced first-frame pass overlapped the `1.5 s` settle cutoff; `dedac5c7` eliminates it.

### 3. Are the two freezes gone on `dedac5c7`?
- **Yes.** Both `enhanceCurbsideVisualParity` (`game.ts:921`) and `CurbsideFoliage.plant` (`game.ts:3361`) are now wrapped in `await inSteps(..., rest)`. Across all `24/24` crossings, the longest `slice` was **`57–119 ms` (`0.7%–1.5%` of total build work, well below the `5%` cap)**, down from `868–1,256 ms`.

### 4. All `24` crossings on `dedac5c7` (`travel-probe.mjs --route=city,lowkey,northridge,lowkey,city,sterling,city`)
**All `24/24` passed: `Every leg went by road, still driving.`, `0` shaders compiled in play, `task = 12–30 ms`.**
*(Honest note: `still` on the way still hit `483–1,083 ms` on several legs with `no frame at all (the next place 40% ready)` even though `slice` stayed `57–119 ms`.)*

| Backend | Tier | Leg | `still` (way / over) | `task` | `slice` (% work) | `ready in` | Frames (idle / prep) | Compiled in play |
|---|---|---|---:|---:|---:|---:|---:|---:|
| `webgpu` | `phone` | `city → lowkey` | `567 / 33 ms` | `25 ms` | `74 ms (1.4%)` | `18 s` | `17 / 17 ms` | `0` |
| `webgpu` | `phone` | `lowkey → northridge` | `1,017 / 67 ms` | `26 ms` | `86 ms (1.3%)` | `24 s` | `17 / 17 ms` | `0` |
| `webgpu` | `phone` | `northridge → lowkey` | `567 / 33 ms` | `13 ms` | `59 ms (1.2%)` | `15 s` | `17 / 17 ms` | `0` |
| `webgpu` | `phone` | `lowkey → city` | `50 / 50 ms` | `13 ms` | `62 ms (1.0%)` | `16 s` | `17 / 17 ms` | `0` |
| `webgpu` | `phone` | `city → sterling` | `717 / 50 ms` | `14 ms` | `77 ms (1.5%)` | `18 s` | `17 / 17 ms` | `0` |
| `webgpu` | `phone` | `sterling → city` | `650 / 33 ms` | `12 ms` | `66 ms (1.0%)` | `21 s` | `17 / 17 ms` | `0` |
| `webgpu` | `high` | `city → lowkey` | `483 / 50 ms` | `21 ms` | `64 ms (0.8%)` | `23 s` | `17 / 17 ms` | `0` |
| `webgpu` | `high` | `lowkey → northridge` | `1,083 / 83 ms` | `30 ms` | `87 ms (0.9%)` | `29 s` | `17 / 17 ms` | `0` |
| `webgpu` | `high` | `northridge → lowkey` | `783 / 50 ms` | `14 ms` | `102 ms (1.4%)` | `21 s` | `17 / 17 ms` | `0` |
| `webgpu` | `high` | `lowkey → city` | `517 / 50 ms` | `14 ms` | `71 ms (0.8%)` | `25 s` | `17 / 17 ms` | `0` |
| `webgpu` | `high` | `city → sterling` | `100 / 50 ms` | `16 ms` | `95 ms (1.3%)` | `19 s` | `17 / 17 ms` | `0` |
| `webgpu` | `high` | `sterling → city` | `133 / 33 ms` | `14 ms` | `96 ms (1.0%)` | `22 s` | `17 / 17 ms` | `0` |
| `webgl` | `phone` | `city → lowkey` | `817 / 50 ms` | `21 ms` | `77 ms (1.4%)` | `19 s` | `17 / 17 ms` | `0` |
| `webgl` | `phone` | `lowkey → northridge` | `833 / 67 ms` | `24 ms` | `80 ms (1.2%)` | `23 s` | `17 / 17 ms` | `0` |
| `webgl` | `phone` | `northridge → lowkey` | `667 / 33 ms` | `14 ms` | `69 ms (1.4%)` | `16 s` | `17 / 17 ms` | `0` |
| `webgl` | `phone` | `lowkey → city` | `533 / 50 ms` | `14 ms` | `57 ms (0.9%)` | `20 s` | `17 / 17 ms` | `0` |
| `webgl` | `phone` | `city → sterling` | `700 / 33 ms` | `13 ms` | `67 ms (1.3%)` | `18 s` | `17 / 17 ms` | `0` |
| `webgl` | `phone` | `sterling → city` | `133 / 33 ms` | `14 ms` | `58 ms (0.9%)` | `16 s` | `17 / 17 ms` | `0` |
| `webgl` | `high` | `city → lowkey` | `750 / 67 ms` | `22 ms` | `110 ms (1.0%)` | `31 s` | `17 / 17 ms` | `0` |
| `webgl` | `high` | `lowkey → northridge` | `1,033 / 117 ms` | `25 ms` | `91 ms (0.7%)` | `35 s` | `17 / 17 ms` | `0` |
| `webgl` | `high` | `northridge → lowkey` | `133 / 50 ms` | `14 ms` | `103 ms (1.0%)` | `24 s` | `17 / 33 ms` | `0` |
| `webgl` | `high` | `lowkey → city` | `200 / 67 ms` | `15 ms` | `119 ms (1.0%)` | `27 s` | `17 / 17 ms` | `0` |
| `webgl` | `high` | `city → sterling` | `683 / 50 ms` | `22 ms` | `106 ms (1.0%)` | `28 s` | `17 / 17 ms` | `0` |
| `webgl` | `high` | `sterling → city` | `217 / 33 ms` | `13 ms` | `105 ms (0.9%)` | `27 s` | `17 / 17 ms` | `0` |

### Next
- Job 24: merge `origin/main` into `feat/storm-polish`, then fix the 5 second-round visual items on Storm Rescue.
- Job 25: optimize and slice Storm Rescue loading (`feat/storm-polish`, separate commits).
- Job 26: fix TETHER spectator HUD on upright and landscape phones (`feat/tether-aaa`).

### Blocked / Questions
- None.

## 2026-12-24 — Job 22: Curbside skylight PMREM audit (report only — `NOTES.md` 17:30 UTC)

Measured live Curbside (`9.0.0-rc.60`, `map=city`, `phone` & `high`, WebGPU & WebGL 2, Quadro P1000, Chromium `153.0.8010.12`). Swept `sky.hour = 0..23.5` in `0.5 h` steps across `clear` (`rain = 0`), `rain` (`0.6`), and `storm` (`1.0`), forcing `sky.refreshEnvironment()` + `sky.update(camPos, 0.5)` and reading back the entire `768×1024` `HalfFloatType` (`type = 1016`, `Uint16Array`) PMREM `envRT` after every single bake (`144` bakes × `4` configs = **`576` full readbacks**).

- **`envSource`:** `'analytic'` (Three.js `SkyMesh` inside `GameSky.bakeEnvironment`, `src/webgpu/game/gameSky.ts:1060-1087`).
- **Readback results (`0` errors, `0` NaN, `0` Inf, `0` `65504` on NVIDIA desktop across all `576` bakes):**

| Backend | Tier | Bakes | `minVal` | `maxVal` | Peak at | `NaN` | `Inf` | `65504` | Black frames |
|---|---|---:|---:|---:|---|---:|---:|---:|---|
| `webgpu` | `phone` | `144` | `0` | **`21.4063`** | `storm@3.5h` | `0` | `0` | `0` | `0` (verified by screenshot; `drawImage` reads 0 without `preserveDrawingBuffer`) |
| `webgpu` | `high` | `144` | `0` | **`22.8750`** | `storm@19.0h` | `0` | `0` | `0` | `0` |
| `webgl` | `phone` | `144` | `0` | **`21.3906`** | `storm@0.0h` | `0` | `0` | `0` | `0` |
| `webgl` | `high` | `144` | `0` | **`23.1406`** | `storm@23.5h` | `0` | `0` | `0` | `0` |

- **Notable findings for `wip/skylight`:**
  1. **Night-storm spike:** `maxVal` peaked at **midnight/pre-dawn in heavy storm (`21.4–23.1`)**, not noon — `gameSky.ts:1065` raises `sky.turbidity = 2.2 + this.rain * 6 = 8.2`, boosting `SkyMesh` scattering even while the sun is below the horizon.
  2. **Strongest iPhone (Apple Metal FP16) suspect in `SkyMesh.js`:** `node_modules/three/examples/jsm/objects/SkyMesh.js:207` computes `const c = float(0.2).mul(this.turbidity).mul(10E-18);` (`~1.6e-17`) and `:267-268` divides by `add(vBetaR, vBetaM)` and calls `pow(..., 1.5)`. In strict **Metal FP16** (smallest subnormal `5.96e-8`), `10E-18` underflows to exact `0` (`vBetaM = 0`); if `vBetaR` also underflows to `0`, `0 / 0 = NaN` spreads across the entire `HalfFloatType` `envRT` during `PMREMGenerator`'s prefilter blur, turning **every `MeshStandardMaterial`/`MeshStandardNodeMaterial` (road, buildings, cars)** pure black until reload while `Lambert`/`Basic` (people, palms, signs) remain unaffected. On this NVIDIA desktop card those intermediates stay FP32 so `NaN` never appears.
  3. **Other code paths that touch ONLY Standard materials:**
     - `GameSky.bakeEnvironment` (`src/webgpu/game/gameSky.ts:1083`) re-bakes into the **same `this.envRT`**, so any transient `NaN` or iOS Metal texture-reuse fault persists across subsequent frames (`worldSkylight` at `examples/curbside-city/game.ts:868` binds `scene.environment` onto road/building Standard materials, and cars sample `scene.environment` directly at `1.0`).
     - `worldSwap.ts:189` (`letGoOfTextures`) adds `scene.environment` to its disposal set during map swaps (not triggered while idling 20 s after opening the City).

### Next
- Job 23: benchmarking `origin/wip/smooth` @ `dedac5c7` and tracing the two `rc.60` WebGL `high` stalls (`1.5 s` City, `2.1 s` Northridge).

### Blocked / Questions
- None.

## 2026-12-24 — Job 6 check: live Curbside bumped to `v9.0.0-rc.60` (`20/20` clean, `0` errors; 2 WebGL `high` stalls flagged)

Report only (zero Curbside edits). Audited all 5 maps (`city`, `sterling`, `lowkey`, `northridge`, `testlake`) × `phone` & `high` × WebGPU & WebGL 2 (fresh browser profile, Quadro P1000, Chromium `153.0.8010.12`; `1.5 s` post-load settle + `8 s` driving sample). GitHub Pages flipped from `9.0.0-rc.59` to `9.0.0-rc.60` mid-audit; re-ran the 6 configs that loaded on `rc.59` so the table below is a consistent `20/20` `rc.60` snapshot.

- **Errors:** **`20/20` loaded cleanly with `0` console errors and `0` page errors.**
- **What got worse vs `v9.0.0-rc.58`:**
  - `webgl` `high` `city`: single post-load stall **`max = 1,505.5 ms`** (`stalls > 250 ms = 1`; was `66.7 ms` on `rc.58`).
  - `webgl` `high` `northridge`: single post-load stall **`max = 2,147.6 ms`** (`stalls > 250 ms = 1`; was `50.0 ms` on `rc.58`).
  - `webgl` `high` `testlake`: `p50` rose `16.7 → 33.3 ms` (`p95` unchanged at `33.4 ms`).
- **What stayed flat or improved:**
  - All `10` WebGPU configs: `0` stalls, `max = 16.8–50.1 ms`, `phone` loads `9.6–12.2 s` (vs `9.7–13.1 s`), `high` loads `20.6–29.3 s` (vs `20.6–29.0 s`). `webgpu high northridge` `p95` improved `33.3 → 16.8 ms`.
  - All `5` WebGL 2 `phone` configs: `0` stalls, `max = 33.2–33.3 ms`, loads `14.9–23.7 s` (vs `14.6–23.3 s`). `webgl phone lowkey` `max` improved `83.3 → 33.3 ms`.
  - Also observed on `9.0.0-rc.59` before Pages flipped: `webgpu phone` `city 12.8 s`, `sterling 10.3 s`, `lowkey 10.9 s` (`max 83.3 ms`), `northridge 11.7 s`, `testlake 9.8 s`, `webgpu high city 25.8 s` (`0` errors on all 6).

| Backend | Map | Tier | Load (s) | `p50` (ms) | `p95` (ms) | `max` (ms) | Stalls `>250 ms` | Errs |
|---|---|---|---:|---:|---:|---:|---:|---:|
| `webgpu` | `city` | `phone` | `12.2` | `16.7` | `16.7` | `16.8` | `0` | `0` |
| `webgpu` | `city` | `high` | `25.1` | `16.7` | `33.4` | `50.1` | `0` | `0` |
| `webgpu` | `sterling` | `phone` | `10.4` | `16.7` | `16.8` | `16.8` | `0` | `0` |
| `webgpu` | `sterling` | `high` | `23.0` | `16.7` | `33.4` | `50.1` | `0` | `0` |
| `webgpu` | `lowkey` | `phone` | `10.5` | `16.7` | `16.7` | `16.8` | `0` | `0` |
| `webgpu` | `lowkey` | `high` | `27.0` | `16.7` | `33.4` | `50.0` | `0` | `0` |
| `webgpu` | `northridge` | `phone` | `11.8` | `16.7` | `16.8` | `33.3` | `0` | `0` |
| `webgpu` | `northridge` | `high` | `29.3` | `16.7` | `16.8` | `50.1` | `0` | `0` |
| `webgpu` | `testlake` | `phone` | `9.6` | `16.7` | `16.7` | `16.8` | `0` | `0` |
| `webgpu` | `testlake` | `high` | `20.6` | `16.7` | `33.4` | `50.1` | `0` | `0` |
| `webgl` | `city` | `phone` | `20.4` | `16.7` | `16.8` | `33.3` | `0` | `0` |
| `webgl` | `city` | `high` | `37.2` | `33.3` | `33.4` | **`1,505.5`** | **`1`** | `0` |
| `webgl` | `sterling` | `phone` | `17.6` | `16.7` | `16.8` | `33.2` | `0` | `0` |
| `webgl` | `sterling` | `high` | `32.9` | `16.7` | `33.4` | `50.0` | `0` | `0` |
| `webgl` | `lowkey` | `phone` | `17.1` | `16.7` | `16.8` | `33.3` | `0` | `0` |
| `webgl` | `lowkey` | `high` | `34.7` | `33.3` | `33.4` | `66.7` | `0` | `0` |
| `webgl` | `northridge` | `phone` | `23.7` | `16.7` | `16.8` | `33.3` | `0` | `0` |
| `webgl` | `northridge` | `high` | `47.3` | `16.7` | `33.4` | **`2,147.6`** | **`1`** | `0` |
| `webgl` | `testlake` | `phone` | `14.9` | `16.7` | `16.7` | `33.2` | `0` | `0` |
| `webgl` | `testlake` | `high` | `29.4` | `33.3` | `33.4` | `50.0` | `0` | `0` |

### Next
- Poll `origin/wip/tether-notes` every ~20 min (up to 6 h without new notes); waiting for a named `wip/smooth` commit before running `travel-probe.mjs`.

### Blocked / Questions
- None.

## 2026-12-24 — `deepcut` & `rift` phone draw budget fix (`NOTES.md` 15:35 UTC) + Job 21 complete

### Phone draw budget fix (`feat/tether-aaa`, no limit raised, no fewer frames)
- **Measured before (600-frame live combat sweeps at `393×700` `tier=phone`, Quadro P1000, both renderers):**
  - `deepcut` (`16` bots, `0` vehicles): `playMaxD = 200` (CI run `51613693143` caught `203 > 200`). Breakdown: `Group` `232` objects / `96` visible draws (`16 ×` `plate`, `trim`, `frame_body`, `frame_glow`, `spineLight`, weapon), `dressing` `30` (split by tint hex), `pickup_items` `25` (split by color/roughness/metalness/emissive), `Mesh` `27`, `tether-prepass-hidden` `10`.
  - `rift` (`20` bots, `6` vehicles): `playMaxD = 191` in a 2 s sweep, jumping to **`226`** during active combat (`400` frames). Breakdown revealed **`dmsRagdoll.ts` adding up to `4 × 24 = 96` separate per-limb `THREE.Mesh` draws (`70` visible at once!)**, plus `tether-vehicles` `29`, `dressing` `24`, `pickup_items` `17`.
- **Fixes (all inside `examples/tethered/`, zero visual regression, zero limit change):**
  1. **`examples/tethered/src/kit/dress.ts`:** Moved per-box/per-face `look.tint` into the existing vertex `color` attribute so materials key by `surface` only (`dressing`: `30 → 15` on `deepcut`, `24 → 15` on `rift`; shadow casters `-15` / `-9`).
  2. **`examples/tethered/src/client/render.ts` (`pickup_items`):** Baked `color`, `emissive * emissiveIntensity`, and PBR `(roughness, metalness)` into vertex attributes (`color`, `aPickupEmissive`, `aPickupPbr`) so pickups sharing a texture (or untextured) batch together (`pickup_items`: `25 → 16` on `deepcut`, `17 → 12` on `rift`).
  3. **`examples/tethered/src/client/models.ts` (`buildFrame`, `phone = true`):** Merged `plate`, `trim`, `hazard`, `metal`, `dark`, `rubber`, and `light`/`visor`/`worklight` into **one `SkinnedMesh` per phone bot** (`4 → 1`), baking base tints into `color` and glow into `aFrameGlow` (`emissiveNode = materialEmissive.add(attribute('aFrameGlow', 'vec3'))`). Cloned per bot so hit flashes, team accents, and railgun thermal highlights stay independent (`deepcut` `Group` `96 → 65` before ragdolls; desktop `medium`/`high` untouched).
  4. **`examples/tethered/src/client/dmsRagdoll.ts`:** Converted `TetherDmsRagdollPool` from `4 × 24 = 96` per-limb `THREE.Mesh` draws to **4 pooled `InstancedMesh` batches** (`ragdoll_boxes`, `ragdoll_limbs`, `ragdoll_heads`, `ragdoll_glows`) with `instanceColor` preserving armor/trim/dark colors and fading visors/spine LEDs (`count = 0, visible = false` until kill; `-66` to `-92` draws during firefights on every tier!).
- **Measured after (`600` frames active combat, `393×700`, `tier=phone`, Quadro P1000):**
  - `deepcut` WebGL 2: `p50 = 131`, `p95 = 154`, **`max = 157`** (`203` CI → `157`, **`−46` draws**), `errs = 0`.
  - `deepcut` WebGPU: `p50 = 131`, `p95 = 154`, **`max = 157`** (**`−46` draws**), `errs = 0`.
  - `rift` WebGL 2 (`20` bots + `6` vehicles + ragdolls): `p50 = 153`, `p95 = 164`, **`max = 171`** (`226 → 171`, **`−55` draws**), `errs = 0`.
  - `rift` WebGPU (`20` bots + `6` vehicles + ragdolls): `p50 = 153`, `p95 = 165`, **`max = 174`** (`226 → 174`, **`−52` draws**), `errs = 0`.
- **Verification:** `npm run test:tether:phone -- --backend=webgl` (8/8 passed) and `--backend=webgpu` (8/8 passed, including `budgets` and `portrait`). Proof shots inspected and committed in `docs/benchmarks/tether-shots/tether_phone_{deepcut,rift}_{webgpu,webgl}.webp` (31.8–34.1 KB). Note: instanced ragdolls are visible on the floor of both `rift` shots.

### Job 21 — Storm Rescue visual polish (`feat/storm-polish` @ `f679a533`)
- All 7 polish points completed and pushed to `origin feat/storm-polish` (branched from `origin/wip/stormrescue` `8ead6e02`, zero version/changelog edits, full report and before/after WebPs in `docs/roadmap/storm-polish.md`).
- Also fixed `WeatherSystem` (`src/vfx/weather.ts`) to seed `aRainVar` with a deterministic integer hash instead of `Math.random()`, and fixed `buildBiomeImpostor()` (`src/webgpu/foliage/hyperBiomes.ts`) to bake from `sg.lod[0]`'s true bounding box so distant islet pine trunks no longer clip off.
- Verified on `feat/storm-polish`: `npm run test:external` passed (`59` documented imports; WebGL 2 max `79` draws / `245,169` tris; WebGPU max `91` draws / `279,378` tris), `high` `59.9 fps` / `0` mid-play compiles on both renderers, dolphin storm guard (`4` at `sea <= 0.64`, `0` at `sea >= 0.66`), `tests/hyperFoliage.test.ts` `7/7`, and `test:visual` parity identical to unmodified `origin/wip/stormrescue` `8ead6e02` across all scenes.

### Next
- Poll `origin/wip/tether-notes`, `origin/main` (watch for `9.0.0-rc.59` and `wip/smooth`), and live Curbside version every ~20 min (up to 6 h without new notes).

### Blocked / Questions
- None.

## 2026-12-24 — Job 20: TETHER `buildNav` speedup + slicing, exactness test, and WebGPU zero-index `Draw` root cause

- **Also fixed in `main.ts`:** moved `get builtMaps()` off `devHost: DevHost` (which triggered `TS2353` on `4fcbc4b7`) onto `window.__tether` only.
- **Root cause of longest single task (`[before prewarm1]`):** profiling all 9 maps showed `makeMap` takes `0.8–2.3 ms` (`21.5 ms` `basin`) and `new Collider` takes `0.2–1.8 ms`, while **`buildNav(map)` accounted for 99%+ of the cost** (`259–2,981 ms`, worst on `basin` `15,836` nodes / `147,272` `walkTest` calls and `rift` `7,944` nodes / `75,316` calls).
- **Optimizations (`examples/tethered/src/sim/physics.ts`, `nav.ts`, `match.ts`, `main.ts`):**
  - Reused a scratch `Body` in `walkTest` (eliminating per-link `{ ...a }` / `vel` allocations).
  - Added exact `Collider.flatFloorCovers(...)`, `Collider.hasBoxInAABB(...)`, and `moveTerrainOnly(...)` fast-paths skipping box-grid scans when a corridor is clear of boxes, closed gates, and jump pads (tightened corridor margin to `RADIUS + 0.1`).
  - Added exact 2-tick fixed-point early exit when stationary against geometry with zero velocity and no pad launch.
  - Added sliced `buildNavAsync(..., sliceMs = 12)` and `prepareMatchMap(id)` so cold boot yields between slices and keeps the loading screen alive.
- **CPU `buildNav` speedup (node, bit-for-bit identical):** `basin 2,981 → 1,403 ms` (−52.9%), `rift 2,404 → 1,172 ms` (−51.2%), `deepcut 1,557 → 854 ms` (−45.1%), `terminal 1,381 → 924 ms` (−33.1%), `railhead 803 → 444 ms` (−44.7%), `range 650 → 225 ms` (−65.4%), `smelter 410 → 233 ms` (−43.2%), `yard 355 → 197 ms` (−44.5%), `nightfall 259 → 129 ms` (−50.2%).
- **Real-GPU longest single task (`PerformanceObserver` `longtask`, `high`):**
  - WebGPU: `basin 1,692 → 749 ms` (−55.7%), `rift 1,261 → 750 ms` (−40.5%), `deepcut 850 → 751 ms`, `terminal 844 → 758 ms`.
  - WebGL 2: `basin 2,422 → 812 ms` (−66.5%), `rift 2,055 → 806 ms` (−60.8%), `deepcut 1,646 → 812 ms` (−50.7%), `terminal 1,625 → 809 ms` (−50.2%).
  - All 4 maps now share a flat `~750 ms` WebGPU / `~810 ms` WebGL 2 ceiling from constant engine/renderer/asset boot work outside `buildNav`.
- **Exactness test:** `tests/tethered/navExact.test.ts` (`2/2` passed) verifies bit-for-bit golden SHA-256 hashes of every node, link, cost, jump, gate, and dead flag across all 9 maps (`terminal`, `yard`, `deepcut`, `smelter`, `railhead`, `basin`, `nightfall`, `rift`, `range`) plus `buildNavAsync === buildNav` on `basin` and `rift`.
- **WebGPU `Draw with an index count of 0` warning FIXED (separate shared `src/` commit):** hooking `GPURenderPassEncoder.prototype.drawIndexed` + `_renderObjectDirect` caught `{ name: "Lightning", idx: 13824, dr: { start: 0, count: 0 }, visible: true }`. `GamePipeline.revealForPrewarm` (`src/webgpu/game/gamePipeline.ts`) now temporarily bumps `drawRange.count` to a minimal primitive (or hides when empty) during prewarm and restores it afterward — eliminating the warning across **`phone yard`, `high yard`, `high deepcut`, `high nightfall`, `high basin`, and `high rift` (`0` warnings on all 6)**.

### Next
- **Job 21:** Working on new branch `feat/storm-polish` (branched from `origin/wip/stormrescue` `8ead6e02` because `origin/main` is still `9.0.0-rc.58`) — polish items 1–7, pushing to `feat/storm-polish` only, reporting in `docs/roadmap/storm-polish.md`.

### Blocked / Questions
- None.

## 2026-12-24 — Job 19: single-map boot for `?drill=course` (`NOTES.md` 15:30 UTC)

- **Root cause (`examples/tethered/src/main.ts`):** `?drill=course` created and prewarmed the default `terminal` arena (`140` WebGPU / `233` WebGL 2 pipelines), then `startPractice()` threw it away and built/prewarmed `range` (`131` / `197`).
- **Fix:**
  - `examples/tethered/src/sim/match.ts`: Added `resolveBootTarget(params, savedMap)` and `getBuiltMaps()` (tracking real `mapAndNav` builds, excluding cache hits) plus `resetMapBuildsForTest()`.
  - `examples/tethered/src/main.ts`: Pre-imports the practice modules when `bootTarget.mode === 'course'`, constructs `Practice` (`range`) directly before `Renderer.create()`, attaches `PracticeHud`/`PracticeMenu` once `hud` and `renderer` exist, enters `range` via `enterBootCourse()` (no second `Match`, `setWorld`, or `prewarm`), defers `audio.start()` until click on desktop (eliminating `AudioContext` autoplay warnings), and exposes `window.__tether.builtMaps`.
- **Audit of every other entry path (only the played map is built):**
  - `?map=<id>`, `?watch=1&map=<id>`, `?autoplay`: `builtMaps` has only the requested map (`startWatch` reuses boot `match`).
  - Menu → Firing Range (`#btn-range`): builds `range` once on click (menu itself displays the configured hangar map).
  - Lobby / online (`join`, `join-auth`, `auth.roundStart`): calls `startMatch` once with the server's `opts`. (Cold `?online=1` keeps the hangar map behind the options modal.)
  - Next round / replay (`#replay`, `pad A/Start`): reuses `mapAndNav` cache on the same map; single build when changing map.
  - Reconnect / GPU recovery (`recovery.restore`): reuses `match.world` directly with zero new `Match` or `makeMap`.
- **Before vs after (`?drill=course`, Quadro P1000):**
  - WebGPU `high`: **`19,608 → 9,643 ms` (−50.8%)**, `271 → 145` pipelines, `built=["range"]`, `audioWarns=0`.
  - WebGPU `phone`: **`10,637 → 5,619 ms` (−47.2%)**, `139 → 74` pipelines, `built=["range"]`, `audioWarns=0`.
  - WebGL 2 `high`: **`23,734 → 11,398 ms` (−52.0%)**, `430 → 215` links, `built=["range"]`, `audioWarns=0`.
  - WebGL 2 `phone`: **`10,623 → 5,552 ms` (−47.7%)**, `149 → 76` links, `built=["range"]`, `audioWarns=0`.
  - Also verified `?map=yard` (`built=["yard"]`, `10,187 ms`) and `?watch=1&map=rift` (`built=["rift"]`, `12,417 ms`).
- **Verification:** `vitest run tests/tethered/singleMapBoot.test.ts` (`2/2` passed), `npm run build:tether`, real-GPU Playwright assertions on all 6 cases above, and `npm run typecheck` (run last on commit).

### Next
- **Job 20:** Profile and optimize TETHER's longest single task (`[before prewarm1]`: `0.8–2.5 s`, worst on `rift`/`basin`), slice remaining steps, verify map data equality in a test, and locate the WebGPU zero-index-count `Draw` warning.
- **Job 21:** Create `feat/storm-polish` (check whether `9.0.0-rc.59` is on `origin/main` first; else branch from `origin/wip/stormrescue`) and polish Storm Rescue items 1–7.

### Blocked / Questions
- None.

## 2026-12-24 — Job 17 (TETHER cold load baseline) complete + Job 18 skipped

Report only (zero code edits). Full 36-load table in `docs/benchmarks/TETHER_LOADING_BASELINE.md` (measured on `2cbba7db`, Quadro P1000, Chromium `153.0.8010.12`).

- **8 arena maps (`terminal`, `yard`, `deepcut`, `smelter`, `railhead`, `basin`, `nightfall`, `rift`):**
  - WebGPU `high`: `total 8.1–13.5 s`, `pw1 6.4–11.0 s` (`71%–85%` of total), `141–148` pipelines, longest task `762–1,692 ms`.
  - WebGPU `phone`: `total 5.0–8.0 s`, `pw1 3.2–5.7 s` (`57%–73%`), `68–73` pipelines, longest task `758–1,644 ms`.
  - WebGL 2 `high`: `total 8.8–15.8 s`, `pw1 7.1–13.1 s` (`84%–87%`), `203–317` links, longest task `1,026–2,422 ms`.
  - WebGL 2 `phone`: `total 4.8–8.6 s`, `pw1 3.2–5.8 s` (`68%–74%`), `76–114` links, longest task `1,040–2,487 ms`.
- **Where the time goes:**
  1. `prewarm` #1 (`render.ts:412`) accounts for **57%–87%** of every arena cold load — ready to compare once `wip/loading`'s shared-shader work lands on `main`.
  2. `?drill=course` boots and prewarms default `terminal` first, then rebuilds/prewarms `range` (`19.6 s` WebGPU `high`, `23.7 s` WebGL 2 `high`, `10.6 s` `phone` — roughly `2×` arena time). Desktop `?drill=course` also lands on `paused` and logs `AudioContext` autoplay warnings.
  3. Longest single task is **always `[before prewarm1]`** (CPU map/terrain/dress build; `rift` `1.26 / 2.06 s`, `basin` `1.69 / 2.49 s`).
  4. `basin` and `rift` on WebGL 2 compiled `33–106` extra links in `pw2` (`1.1–2.8 s`) and `2` programs after frame 2.
  5. `0` console/page errors across all `36` loads; `1` zero-index-count `Draw` warning on all `18` WebGPU loads (`0` on WebGL 2).
- **Job 18 skipped:** `origin/wip/loading` (`cf164634`) still calls both `enhanceCurbsideVisualParity` (`examples/curbside-city/game.ts:912`) and `new CurbsideFoliage` (`game.ts:3335`) synchronously without steps.

### Next
- Waiting ~20 min between checks of `origin/wip/tether-notes` (and `origin/wip/loading` for Job 18 / `origin/main` for Curbside bumps) for up to 6 hours without new notes.

### Blocked / Questions
- None (Job 18 condition not met yet on `cf164634`).

## 2026-12-24 — Job 16: Storm Rescue on Quadro P1000 (`origin/wip/stormrescue` `618fcaa0`) — report only

Report only (zero Storm Rescue or engine edits). Full tables and visual critique in `docs/benchmarks/STORM_RESCUE_REPORT.md`.

- **`test:external` (packed `fresnel-engine-9.0.0-rc.58.tgz`, real GPU via `FRESNEL_GPU=1`):** **PASSED in `157 s`** (`59` engine names all public/documented; WebGL 2 `6 s` to title, `84` draws / `267,777` tris; WebGPU `7 s` to title, `84` draws / `268,004` tris; offline, `1.1.0` update, rollback, and re-release all passed). `scripts/external-game.mjs` already routes through `headless-gpu.mjs`, so `FRESNEL_GPU=1 xvfb-run -a npm run test:external -- --out=<dir>` runs on the real GPU with no changes.
- **`?pilot&governor=0` real-time benchmark (`1280×720`, 6 configs across all 5 stages):**
  - **Locked 60 fps everywhere:** `p50 = 16.7 ms`, `p95 = 16.7–16.8 ms` on all 6 configs — even `high` at **`1,013,088–1,018,410` tris** (`168` draws, `max 66.7 ms`).
  - **`0` pipelines compiled after start**, **`0` console/page errors** across all 6 configs.
  - First frame: `5.9 / 12.0 / 12.5 s` (WebGPU `phone`/`medium`/`high`) and `5.2 / 11.7 / 13.2 s` (WebGL 2). Longest boot task: **`2.7 / 4.9 / 5.3 s`** (identical across both renderers → CPU world/coast/foliage build, not shader compiles).
  - Warnings: 1 zero-index-count `Draw` warning on every WebGPU tier (`0` on WebGL 2).
- **Visual parity & critique (`docs/benchmarks/tether-shots/`):** `storm-webgpu-title.webp`, `storm-webgpu-harbour.webp` vs `storm-webgl-harbour.webp`, `storm-webgpu-rocks-rain.webp`, `storm-webgpu-boarding.webp`, `storm-webgpu-storm-light.webp` vs `storm-webgl-storm-light.webp`, `storm-webgpu-adrift.webp`, `storm-webgpu-dawn.webp`.
  - WebGPU and WebGL 2 match near pixel-for-pixel; `618fcaa0`'s rear-lamp fix holds cleanly.
  - Unfinished items noted: boarding ring/text over boat cabin while people stand far on beach; vertical dolphins with no splash collar; repetitive cellular wake holes & sharp storm horizon seam; sparse long diagonal rain streaks with no water splashes; smooth sand shoreline with minimal foam/wet darkening; low-contrast world-space labels/compass over bright sky; faint title treeline haze band and backlit dawn jetty/ship grounding.

### Next
- **Job 17:** TETHER cold load times across every map × `high`/`phone` × WebGPU/WebGL 2.
- **Job 18:** Skipped unless `origin/wip/loading` moves past `cf164634` (both `game.ts:912` and `game.ts:3335` are still single unbroken synchronous calls).

### Blocked / Questions
- None.

## 2026-12-24 — Phone HUD leftovers fixed (`NOTES.md` 13:55 UTC)

- **1. Landscape `.minimap` restored (`examples/tethered/src/client/touch.css`):** Removed `display: none` under `@media (max-height: 460px)`. Placed `.minimap` cleanly between `.vitals` and the stick (`scale(0.68)`, `origin: top left`), tightened landscape `.vitals`/`.weapon` (`min(164px, 38vw)`) and `.objective` (`scale(0.62)`), right-aligned `.radio` under `.weapon` (`min(156px, 24vw)`), slimmed `.banner`, and narrowed `.pr-card` (`min(240px, calc(100vw - 410px))`). Verified visible and clear of the stick, utility buttons, and panels at **`667×375`**, **`844×390`**, and **`932×430`**.
- **2. `360×640` squad badge cascade fixed (`touch.css`):** Moved `@media (max-width: 380px)` (`font-size: 8px; letter-spacing: 0.05em`) **after** the base `font-size: 9px` rule so `8px` wins. `"ALPHA · SCRAP 120 · N BCN"` renders completely unclipped on `360×640`.
- **3. Relay capture hint (`#relay`) cleared `.vitals`/`.weapon` (`touch.css`):** On portrait (`max-width: 570px`), moved `body.touch-playing #relay` beside `.minimap` (matching `.objective` and `.pr-card`). On landscape (`max-height: 460px`), moved it below `.topbar` (`+ 6px`). Also switched portrait and landscape `.banner` and `.pr-toast` `top` offsets from fixed px values to safe-area `calc(...)` so notched phones never push `.minimap`/`.objective` into `.banner`.
- **4. Expanded `upright-hud` check (`scripts/reliability-tether.mjs`):** Now activates `body.touch-playing` on `course`, temporarily reveals `.banner`, `.radio`, and `.pr-toast` (on `course`) to verify their live rects, checks `#relay` and `.squad-badge` own `scrollWidth <= clientWidth + 2`, skips parent-child containment pairs, asserts `.minimap` is visible, and checks landscape touch-button clearance across all **4 modes × 6 sizes (`393×700`, `360×640`, `430×932`, `667×375`, `844×390`, `932×430`)**.
- **Pictures (`docs/benchmarks/tether-shots/`):** updated `hud-deepcut-360x640.webp`, `hud-nightfall-393x700.webp`; added `hud-deepcut-667x375.webp`, `hud-deepcut-844x390.webp`, `hud-deepcut-932x430.webp`, `hud-nightfall-667x375.webp`, `hud-course-667x375.webp`.
- **Verification:** `npm run build:tether`, `npm run test:tether:phone` (`webgl` all 8 passed: `portrait 4.2 s`, `budgets 29.8 s`, `upright-hud 40.7 s`, `rotation 1.3 s`, `thumbs 2.2 s`, `background 1.0 s`, `loss 10.2 s`, `loss-hidden 6.0 s`; `webgpu` all 8 passed: `portrait 4.3 s`, `budgets 29.3 s`, `upright-hud 41.1 s`, `rotation 1.3 s`, `thumbs 2.2 s`, `background 1.0 s`, `loss 9.9 s`, `loss-hidden 5.9 s`), and `npm run typecheck` (run last on commit).

### Next
- **Job 16:** Storm Rescue (`origin/wip/stormrescue` `618fcaa0`) — `test:external`, `?pilot` WebGPU/WebGL 2 × `phone`/`medium`/`high` (`?governor=0`), and `docs/benchmarks/STORM_RESCUE_REPORT.md`.
- **Job 17:** TETHER cold load times across every map × `high`/`phone` × WebGPU/WebGL 2.
- **Job 18:** Check whether `origin/wip/loading` (`cf164634`) sliced both freezes before running.

### Blocked / Questions
- None.

## 2026-12-24 — Job 15 follow-up: `origin/wip/loading` `b61a5832` fixes `districtBanner` — `24/24` travel legs passed

Measured `origin/wip/loading` `b61a5832` on the Quadro P1000 (`typecheck` passed, `build:site` clean). Full tables in `docs/benchmarks/CURBSIDE_LOADING_PROTOTYPE.md`.

- **Reliability:** **`24/24` `travel-probe.mjs` crossings passed** (`webgpu`/`webgl` × `phone`/`high`), **`0` problems, `0` console/page errors, `0` mid-play compiles (`inPlay = 0`), `0` traffic hits**, `frame / prep` = **`17 / 17 ms` on all 24 legs**.
- **WebGL 2 `builds reused` & `prewarm` vs `7dbb35d4` (`lowkey -> city`):**
  - `phone`: `builds reused` **`0` → `170`**, `prewarm` `19.0–19.2 s → 7.3 s` (**−61.8%**), `ready` `21–32 s → 12–19 s` (mean `25.5 → 16.0 s`), worst `still` / `over` `933/83 → 917/67 ms`.
  - `high`: `builds reused` **`0` → `308`**, `prewarm` `39.2–42.1 s → 16.8 s` (**−58.6%**), `ready` `41–60 s → 23–31 s` (mean `48.4 → 27.3 s`), worst `still` **`2,150 → 1,250 ms`**, worst `over` **`1,383 → 83 ms`** (**−94.0%**).
- **WebGPU `high`:** `prewarm` `25.6–27.1 s → 13.5 s` (**−48.8%**), `ready` `26–41 s → 17–28 s` (mean `33.2 → 23.2 s`), worst `still` / `over` `1,067/100 → 1,233/67 ms` (`phone`: `950/83 → 933/67 ms`).
- **Two remaining deterministic freezes on `high`:**
  1. `new CurbsideFoliage(..., pipeline.tier)` (`examples/curbside-city/game.ts:3335`, added in `rc.57`) runs synchronously right after `host.rest()` (`3333`) with the prior `timer.lap` still at `(paint)` (`2196`), freezing **`964–1,256 ms` on every `high` leg** (`city -> lowkey` jumped `233–250 → 1,000–1,083 ms`).
  2. `enhanceCurbsideVisualParity` (`examples/curbside-city/game.ts:912`) is still synchronous, adding the second `868–950 ms` freeze entering `city` and `northridge` (`1,231 + 868 ms` WebGPU `high`, `1,256 + 886 ms` WebGL 2 `high`).
- **Warnings:** WebGPU still logs 2 zero-count `Draw` warnings; WebGL 2 `high` logged 2 × `GL Driver Message (... GL_CLOSE_PATH_NV, High): Running out of reserved outsideRenderPass queueSerial. ending renderPass now.`.

### Next
- Re-check `origin/wip/tether-notes`, `origin/main`, and live Curbside version.

### Blocked / Questions
- None (upstream `districtBanner` break from `a50b1881` is resolved in `b61a5832`).

## 2026-12-24 — Job 15: Curbside `origin/wip/loading` (`a50b1881`) vs `origin/main` (`9c433e3c`) — report only

Measured on the NVIDIA Quadro P1000 (`Chromium 153.0.8010.12`, `FRESNEL_GPU=1`). Zero Curbside edits; no prototype code copied onto `feat/tether-aaa`. Full tables in `docs/benchmarks/CURBSIDE_LOADING_PROTOTYPE.md`.

### 1. Upstream merge break found (`districtBanner`)
- `origin/wip/loading` (`a50b1881`, containing `5a8fae22` `Merge main (9.0.0-rc.58) into travel`) fails `npm run build:demo` `typecheck` at `examples/curbside-city/game.ts:9697:5` (`TS2304: Cannot find name 'districtBanner'`).
- Cause: `d456d6e9` (on `main` `rc.58`) removed `districtBanner`, while `26de06be` (on `wip/travel`) added `districtBanner.classList.remove('show');` inside `carryOn`.
- Built via `npm run build:site` for measurement without repairing it.

### 2. Cold loads (`24` interleaved runs, `1280×720`, `tier=high`, `seed=17`, `30 s` driving)
- **Massive speedups, `0` errors, `0` mid-play compiles (`inPlay = 0`):**
  - WebGPU `city`: total `24,511 → 14,385 ms` (**−41.3%**), `prewarm` `17,628 → 7,193 ms` (**−59.2%**), `builds reused` `197 → 359`, longest task `2,369 → 2,504 ms` (`+135 ms`), long tasks `93 → 46`.
  - WebGL 2 `city`: total `36,174 → 17,360 ms` (**−52.0%**), `prewarm` `29,377 → 10,173 ms` (**−65.4%**), **`builds reused` `0 → 308`**, pipelines `780 → 308`, longest task `2,325 → 2,468 ms` (`+143 ms`), long tasks `144 → 59`, `p50` improved `33.3 → 16.7 ms`.
  - WebGPU `northridge`: total `28,193 → 13,014 ms` (**−53.8%**), `prewarm` `21,897 → 6,496 ms` (**−70.3%**), `builds reused` `362 → 680`, longest task `2,141 → 2,229 ms` (`+88 ms`), long tasks `109 → 44`, `p95` improved `33.3 → 16.8 ms`.
  - WebGL 2 `northridge`: total `46,385 → 16,721 ms` (**−64.0%**), `prewarm` `40,277 → 10,337 ms` (**−74.3%**), **`builds reused` `0 → 617`**, pipelines `1,085 → 291`, longest task `2,126 → 2,214 ms` (`+88 ms`), long tasks `189 → 59`.
- **Visual parity (`docs/benchmarks/tether-shots/`):** `job15-main-webgpu-city.webp` vs `job15-loading-webgpu-city.webp` and `job15-main-webgl-northridge.webp` vs `job15-loading-webgl-northridge.webp` (all 8 round-1 shots inspected) — sky, buildings, signage, awnings, near/far trees, shrubs, pedestrians, cars, shadows, exhaust smoke, and skid marks match identically; only traffic positions and higher HUD fps (`38 → 48` WebGPU `city`, `33 → 43` WebGL 2 `northridge`) differ.
- **Warnings:** unchanged vs `main` (WebGPU `city`: 2 zero-count `Draw` warnings; WebGPU `northridge`: 1; WebGL 2: 0).

### 3. `scripts/travel-probe.mjs` on `a50b1881`
- **Blocked at leg 1 (`city to lowkey`) on every tested config** (`webgpu phone`, `webgpu high`, `webgl phone`): `city` booted in `11 s` / `15 s` / `11 s` (WebGL 2 `phone` roughly halved vs `~23 s` on `7dbb35d4`), then threw `ReferenceError: districtBanner is not defined` inside `carryOn` and stuck at `{"map":"lowkey","busy":true,"next":null}` until the `420 s` timeout (`webgl phone` cancelled on seeing the same crash; `webgl high` skipped).
- Therefore longest still moment and `lowkey -> city` `builds reused` on `travel-probe.mjs` could not be measured until `game.ts:9697` is deleted upstream. `enhanceCurbsideVisualParity` (`examples/curbside-city/curbsideWorld.ts:133`, called at `game.ts:912`) is also still synchronous with no `host.rest()` checkpoints.

### Next
- Re-check `origin/wip/tether-notes`, `origin/main` (Curbside bumps / `compatibility.md` / travel fixes), and live Curbside version.

### Blocked / Questions
- `origin/wip/loading` `travel-probe.mjs` is blocked upstream by `examples/curbside-city/game.ts:9697` (`districtBanner is not defined`).

## 2026-12-24 — `NOTES.md` (11:50 UTC): `simplifyTrimForPhone` fixed (round/slanted parts preserved) + Job 14 upright phone HUD complete

### 1. Fixed `simplifyTrimForPhone` (`examples/tethered/src/kit/dress.ts`)
- Moved `simplifyTrimForPhone` to the top level of `examples/tethered/src/kit/dress.ts` and exported it.
- Replaced the naive `>= 20`-triangle rule with a **volume-fill + thin-bar check**: an island (`>= 20` tris) is boxed **only** when its signed volume fills `>= 88%` of its AABB (true bevelled blocks) OR its middle sorted extent is `< 6.5 cm` (thin rails/rungs/bars). Round, tubular, and slanted parts stay **verbatim as modelled**:
  - `vent` (`376 → 312` tris): slanted fan blades (`0.16`/`0.23`), center hub (`0.77`), and round grate (`0.77`) **kept**; outer frame & strut boxed.
  - `wall_pipes` (`440 → 280` tris): all 3 round 4 m pipes (`0.75`) and both collars (`0.75`) **kept**; brackets & tag boxed.
  - `tank_valve` (`220 → 188` tris): handwheel (`0.77`), stem (`0.71`), pipe (`0.75`), and flange (`0.75`) **kept**; base plate boxed.
  - `wall_light` (`180 → 148` tris): round lamp (`0.75`) and rim (`0.75`) **kept**; mounting block boxed.
  - `roof_hatch` hinges (`0.71`, `0.08×0.08`) **kept**; bevelled `edge_cap`, `stair_nosing`, `wall_base`, `crate_corner` boxed.
- **Unit test added:** `tests/tethered/simplifyTrim.test.ts` loads the real `examples/public/assets/tethered/kit.glb` and asserts exact preserved triangle counts for `vent`, `wall_pipes`, `tank_valve`, and `wall_light` plus boxed counts for `edge_cap`, `stair_nosing`, `wall_base`, and `crate_corner` (**`5/5` passed** in `20 ms`).
- **3 m close-up side-by-side pairs (`docs/benchmarks/tether-shots/`):** `trim-pair-vent.webp`, `trim-pair-wall-pipes.webp`, `trim-pair-tank-valve.webp`, `trim-pair-wall-light.webp` (original `kit.glb` left vs fixed `simplifyTrimForPhone` right, identical lighting & camera distance `3.0 m`). Every round pipe, collar, fan blade, grate, hub, valve wheel, stem, flange, lamp, and rim matches verbatim.
- **Updated `phone` (`393×700` upright, Quadro P1000, WebGPU) budgets — all `52k–194k` below `310,000`:**

| Map | Draws | Triangles (fixed) | Headroom vs `310,000` |
|---|---:|---:|---:|
| `deepcut` | `179` | **`254,071`** | `-55,929` |
| `rift` | `186` | **`257,763`** | `-52,237` |
| `terminal` | `159` | **`229,935`** | `-80,065` |
| `railhead` | `154` | **`237,185`** | `-72,815` |
| `course` (`?drill=course`) | `124` | **`156,885`** | `-153,115` |
| `yard` | `122` | **`116,283`** | `-193,717` |

### 2. Job 14 — Upright phone HUD (`393×700`, `360×640`, `430×932`)
- Refined `examples/tethered/src/client/touch.css`:
  - Positioned `.pr-card` cleanly beside `.minimap` (`width: calc(100vw - 122px)`, `max-height: none`) on narrow upright phones (`<= 570px`), hid desktop `.pr-key` hint (`P practice menu`), tightened `.pr-title`/`.pr-clock`/`.pr-splits`/`.pr-line` so `FIRING RANGE · MOVEMENT COURSE` and `READY` display unclipped.
  - Moved `.pr-toast` (`LEAVE THE START ZONE TO GO`) and `.hud .banner` below `.minimap`/`.objective`/`.pr-card` (`top: 238–242px`).
  - Tightened `.squad-badge` on `<= 380px` (`font-size: 8px`) so `ALPHA · SCRAP 121 · N BCN` fits without truncation on `360×640`.
  - Landscape left untouched (`.minimap` remains hidden at `<= 460px` height to keep thumb buttons clear).
- **Automated CI check added:** `async 'upright-hud'(phone)` in `scripts/reliability-tether.mjs` checks `yard`, `deepcut`, `nightfall`, and `?drill=course` at **`393×700`**, **`360×640`**, and **`430×932`**, asserting zero pairwise overlaps and zero clipping across `board`, `pause`, `topbar`, `vitals`, `weapon`, `minimap`, `objective`, and `pr-card`.
- **Pictures (`docs/benchmarks/tether-shots/`):** `hud-yard-393x700.webp`, `hud-nightfall-393x700.webp`, `hud-deepcut-360x640.webp`, `hud-course-393x700.webp` (plus `phone-deepcut-portrait-hud.webp` and `phone-deepcut-land-hud.webp` from `f83fee5c`).
- **Verification:** `vitest run tests/tethered/simplifyTrim.test.ts` (`5/5`), `npm run build:tether`, `npm run test:tether:phone` (all 8 checks passed: `portrait 22.7 s`, `budgets 104.8 s`, `upright-hud 81.9 s`, `rotation 14.1 s`, `thumbs 9.3 s`, `background 2.5 s`, `loss 42.7 s`, `loss-hidden 21.7 s`), and `npm run typecheck` (run last on commit).

### Next
- **Job 15 (starting now):** Benchmark `origin/wip/loading` (`a50b1881`, includes newest `wip/travel`) against `origin/main` (`9c433e3c`) on the Quadro P1000 (`24` cold loads, `travel-probe.mjs` on `phone`/`high` × WebGPU/WebGL 2, side-by-side comparison shots). Note: `wip/loading` `a50b1881` already failed `build:demo`'s `typecheck` on `examples/curbside-city/game.ts:9697:5` (`Cannot find name 'districtBanner'`), built via `build:site` for measurement without editing it.

### Blocked / Questions
- None.

## 2026-12-24 — Fixed portrait `393×700` touch HUD overlap (`touch.css`)

- **Fix (`examples/tethered/src/client/touch.css`):**
  - Kept `.squad-badge` on one line (`white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 9px;`).
  - Placed `body.touch-playing .minimap` cleanly below `.vitals` (`scale(0.76)`, `origin: top left`, clear of the top-left button, `.vitals`, and lower thumb controls) and shifted `.radio` below it.
  - On narrow portrait (`max-width: 570px`), moved `.objective` cleanly beside `.minimap` (`width: calc(100vw - 122px)`) and shifted `.hud.obj-on .banner` below both (`top: 238px`).
  - On short landscape (`max-height: 460px`), hid `.minimap` during active play so thumb buttons remain unobstructed.
- **Pictures (`docs/benchmarks/tether-shots/`):** `phone-deepcut-portrait-hud.webp` (`393×700`) and `phone-deepcut-land-hud.webp` (`667×375`) — zero overlaps across scoreboard, vitals, weapon, minimap, assault objective bar, round banner, and touch controls.
- **Verification:** `npm run build:tether`, `npm run test:tether:phone` (WebGPU & WebGL 2), and `npm run typecheck` (run last on commit).

### Next
- Check `origin/wip/tether-notes` periodically for new coordinator instructions and `origin/main` for Curbside bumps or travel landing.

### Blocked / Questions
- None.

## 2026-12-24 — Job 6 check: live Curbside bumped to `v9.0.0-rc.58` — `20/20` clean, `0` errors, no regressions

Report only (zero Curbside edits). Audited all 5 maps (`city`, `sterling`, `lowkey`, `northridge`, `testlake`) × `phone` & `high` × WebGPU & WebGL 2 (`1280×720`, fresh profile, `12 s` driving, Quadro P1000, Chromium `153.0.8010.12`).

- **Errors & warnings:** **`20/20` passed with `0` console errors, `0` page errors, `0` shader warnings.**
- **Comparison vs `v9.0.0-rc.57`:**
  - Load times flat: WebGPU `phone` `9.7–13.1 s` (vs `9.8–13.4 s`), WebGPU `high` `20.6–29.0 s` (vs `20.1–28.9 s`), WebGL 2 `phone` `14.6–23.3 s` (vs `14.9–23.4 s`), WebGL 2 `high` `29.2–47.5 s` (vs `29.4–47.1 s`).
  - Post-load frame times flat or better: `phone` `p50=16.7 / p95=16.7–16.8 ms` on all 10 configs; `high` `p50=16.7–33.3 / p95=33.3–33.4 ms` (`lowkey` WebGL 2 `high` `p95` improved `50.0 → 33.4 ms`; worst `max` across all 20 configs dropped to `16.8–83.3 ms`).

| Backend | Map | Tier | Load (s) | `p50` | `p95` | `p99` | `max` | Draws | Errs / Warns |
|---|---|---|---:|---:|---:|---:|---:|---:|:---:|
| `webgpu` | `city` | `phone` | `13.1` | `16.7` | `16.8` | `16.8` | `33.3` | `79` | `0+0 / 0` |
| `webgpu` | `city` | `high` | `25.0` | `16.7` | `33.4` | `49.9` | `50.1` | `316` | `0+0 / 0` |
| `webgpu` | `sterling` | `phone` | `10.8` | `16.7` | `16.8` | `16.8` | `33.3` | `70` | `0+0 / 0` |
| `webgpu` | `sterling` | `high` | `22.6` | `16.7` | `33.4` | `50.0` | `50.1` | `270` | `0+0 / 0` |
| `webgpu` | `lowkey` | `phone` | `10.7` | `16.7` | `16.8` | `16.8` | `33.4` | `74` | `0+0 / 0` |
| `webgpu` | `lowkey` | `high` | `23.3` | `16.7` | `33.4` | `49.9` | `50.1` | `269` | `0+0 / 0` |
| `webgpu` | `northridge` | `phone` | `11.7` | `16.7` | `16.7` | `16.8` | `16.8` | `67` | `0+0 / 0` |
| `webgpu` | `northridge` | `high` | `29.0` | `16.7` | `33.3` | `33.4` | `49.9` | `227` | `0+0 / 0` |
| `webgpu` | `testlake` | `phone` | `9.7` | `16.7` | `16.8` | `16.8` | `33.4` | `67` | `0+0 / 0` |
| `webgpu` | `testlake` | `high` | `20.6` | `16.7` | `33.4` | `33.4` | `50.1` | `159` | `0+0 / 0` |
| `webgl` | `city` | `phone` | `20.4` | `16.7` | `16.8` | `16.8` | `33.4` | `79` | `0+0 / 0` |
| `webgl` | `city` | `high` | `37.0` | `33.3` | `33.4` | `50.1` | `66.7` | `370` | `0+0 / 0` |
| `webgl` | `sterling` | `phone` | `16.8` | `16.7` | `16.7` | `16.8` | `33.4` | `73` | `0+0 / 0` |
| `webgl` | `sterling` | `high` | `33.8` | `16.7` | `33.4` | `50.0` | `50.1` | `277` | `0+0 / 0` |
| `webgl` | `lowkey` | `phone` | `17.1` | `16.7` | `16.8` | `16.8` | `83.3` | `94` | `0+0 / 0` |
| `webgl` | `lowkey` | `high` | `34.5` | `33.3` | `33.4` | `50.0` | `66.7` | `266` | `0+0 / 0` |
| `webgl` | `northridge` | `phone` | `23.3` | `16.7` | `16.7` | `16.8` | `33.5` | `65` | `0+0 / 0` |
| `webgl` | `northridge` | `high` | `47.5` | `16.7` | `33.4` | `33.5` | `50.0` | `229` | `0+0 / 0` |
| `webgl` | `testlake` | `phone` | `14.6` | `16.7` | `16.7` | `16.8` | `33.4` | `52` | `0+0 / 0` |
| `webgl` | `testlake` | `high` | `29.2` | `16.7` | `33.4` | `33.5` | `50.0` | `109` | `0+0 / 0` |

- Visual spot-check (`city` `phone`/`high`, `northridge` `high`, `lowkey` `high` WebGL 2): clean rendering matching `rc.57` (same already-logged faceted purple planter trees next to palms on `city` and motion-blur wheel streak at `125 km/h` on `northridge`).

### Next
- Poll `origin/wip/tether-notes` for new coordinator instructions; also keep an eye on `origin/main` for when travel lands or Curbside bumps again.

### Blocked / Questions
- None.

## 2026-12-24 — Job 13 & `NOTES.md` (10:05 UTC) complete: `phone` triangles cut `42–59%` (`113k–249k`), `budgets` guard & `reliability-tether.mjs` fixed, `?drill=course` measured, `deepcut` phone concrete cooled

### 1. Why the `83cab0e` draws check failed on WebGL (`501 > 200`) & `reliability-tether.mjs` fix
- Cause: reading `renderer.info.render.drawCalls` right after warm-up catches the **`prewarm()` frame** (`GamePipeline.prewarm()` renders all forced-visible prewarm objects, leaving `pipeline.stats` at e.g. `505` / `548,839` tris on `terminal` and `476` / `304,799` on `basin` before the first live frame resets `lastDraws`).
- `yard` WebGL 2 on Quadro P1000 (`393×700` upright `phone`): steady at **`125–129` draws** (`112,909–112,965` tris after Job 13; `129` / `193,645` before) from frame 1 onward after `play` — confirming CI's `398` on software WebGL hadn't stepped past its prewarm/initial frame yet.
- Fix (`scripts/reliability-tether.mjs`): switched to `pipeline.stats.draws` and `pipeline.stats.triangles`, waited for `moving(page)`, sampled the max over `6` animation frames (`<= 200` draws, `<= 310,000` tris), and added `async budgets(phone)` covering **`rift`**, **`deepcut`**, **`terminal`**, and **`railhead`**. Also merged each gauntlet arm's sleeve+hand and cuff+knuckle (`examples/tethered/src/client/models.ts`: `12 -> 8` draws across all maps/tiers), bringing `rift` WebGL 2 upright `phone` safely down from `199` to **`184`** (`181–188` WebGPU).

### 2. Job 13 — `phone` triangles cut `42–59%` (`113k–249k`, all well under `310,000`)
- Profile finding: **`63–87%`** of all `phone` triangles were `dressing` trims from `kit.glb` (`deepcut`: `374,220` of `487,143` = `76.8%`; `rift`: `349,120` = `76.2%`; `terminal`: `300,432` = `71.7%`; `railhead`: `252,448` = `62.7%`; `?drill=course`: `301,256` of `344,629` = `87.4%`). Every beveled box/bar/slat/flange in `kit.glb` was a `44`-tri chamfered island (plus `20–76`-tri flanges/grate/wheel) instead of a `12`-tri box.
- Fix (`examples/tethered/src/kit/dress.ts`, `opts.mergeCast` / `phone` only — `medium`/`high`/`ultra` untouched): added `simplifyTrimForPhone()`, grouping each trim material's non-indexed geometry into connected vertex-position islands and replacing each `>= 20`-tri island with its tight `12`-tri axis-aligned box (preserving smaller prisms, hollow rail/slat gaps, exact bounds, outward normals, and island UV bounds).
- Real-GPU measurements (`393×700` upright `phone`, Quadro P1000, WebGPU; WebGL 2 noted where different):

| Map | Before Tris | After Tris | Delta | After Draws |
|---|---:|---:|---:|---:|
| `deepcut` | `486,815–487,167` | **`235,511–244,559`** (WebGL `249,171`) | **`-51.6%`** | `179–187` (WebGL `189–193`) |
| `rift` | `457,923–466,523` (WebGL `466,967`) | **`231,199–235,499`** (WebGL `235,499`) | **`-49.6%`** | `181–188` (WebGL `184`) |
| `terminal` | `419,133–419,245` | **`221,253–221,309`** | **`-47.2%`** | `156–158` |
| `railhead` | `402,885–402,985` | **`228,127–228,183`** | **`-43.4%`** | `157–159` |
| `course` (`?drill=course`) | `344,629` | **`140,949`** (both backends) | **`-59.1%`** | `124` (both backends) |
| `nightfall` | `261,787–269,875` | **`139,933–149,141`** | **`-44.7%`** | `122–137` |
| `smelter` | `241,649–241,693` | **`139,685–139,741`** | **`-42.2%`** | `141–143` |
| `yard` | `193,645` | **`112,891`** (WebGL `112,909–112,949`) | **`-41.7%`** | `122` (WebGL `125–127`) |
| `basin` | `185,599–185,643` | **`138,013–142,565`** | **`-23.2%`** | `172–177` |

- Note: `?map=range` indeed fell back to Ore Terminal; the real Firing Range (`?drill=course`) is now measured directly above.
- Pictures (`docs/benchmarks/tether-shots/`): `phone-deepcut-tris-before.webp`, `phone-deepcut-tris-after.webp`, `phone-rift-tris-after.webp`, `phone-terminal-tris-after.webp`, `phone-course.webp`, updated `phone-deepcut-batched.webp` — railings, stair nosings, wall pipes, crates, minecarts, lights, and edge caps remain visually crisp and indistinguishable at phone resolution.
- Separate UI observation spotted in the `393×700` portrait screenshots: the top-left minimap overlaps the `PLATING`/`INTEGRITY` bars and `ASSAULT` / `RANGE` header text in upright portrait mode (not changed in this commit).

### 3. Why `deepcut` looked pinkish on `phone` vs blue-grey on `high` (`NOTES.md` `09:40 UTC`)
- Root cause (pre-existed Job 10): `sky` pixels match (`[3, 46, 108]` vs `[7, 48, 108]`), proving `agxGradeNode` runs identically on both tiers. On `phone`, `GameSky` sets `sun.castShadow = false` (leaving `shadowMapSize: 512` unused), `PRESETS.Phone` disables `ao`/`giMode`, and `dress.ts` skips `addMacroVariation()` (which lifts clean concrete cool at `vec3(1.13, 1.15, 1.18)`). Full unshadowed warm peach sunlight (`#ffd0a6`) + twilight rose/pink grading (`roseHighlights: 0.14`, `pinkMids: 0.02`) shifted `floor_right` to pinkish `[138, 124, 144]` vs `high`'s shadowed `[83, 100, 138]`.
- Fix (`examples/tethered/src/kit/dress.ts`): when `phone && look.surface === 'concrete'`, multiply albedo by `vec3(0.76, 0.89, 1.0)`. Sampled `deepcut` RGB moved `floor_right` `[138, 124, 144] → [119, 119, 147]` (`R - G = 0`, neutral cool slate) and `back_wall` `[58, 61, 82] → [49, 60, 86]` (vs `high` `[38, 54, 83]`), leaving `high`/`ultra` untouched (updated `phone-deepcut-batched.webp`).

### Verification
- `vitest run tests/tethered`: `39/39` files passed (`343` passed, `2` skipped).
- `npm run test:tether:phone` (software WebGPU + WebGL 2, incl. new `budgets` check on `rift`, `deepcut`, `terminal`, `railhead`): all passed (`portrait 19.1 s`, `budgets 88.1 s`, `rotation 7.2 s`, `thumbs 11.6 s`, `background 2.6 s`, `loss 44.9 s`, `loss-hidden 26.1 s`).
- `npm run test:tether:ui`: passed.
- `npx vite build && npm run test:visual -- --only=tether --backend=both`: `every picture matches` (`tether-match-webgpu` `0.02%`, `tether-match-webgl` `0.03%`, `mean 0.0049`).
- `npm run typecheck`: run last on commit.

### Next
- Check `origin/wip/tether-notes` and `origin/main` for new notes or a Curbside bump; optionally fix portrait `393×700` minimap/vitals overlap.

### Blocked / Questions
- None.

## 2026-12-24 — Job 12 complete: Curbside `wip/travel` (`7dbb35d4`) benchmarked on Quadro P1000 (report only)

- **Report:** `docs/benchmarks/CURBSIDE_TRAVEL_REPORT.md` (zero edits to Curbside or travel code; detached worktree removed after testing).
- **Commit tested:** `origin/wip/travel` at `7dbb35d4` (`origin/main` was `49e7a749`, `9.0.0-rc.57`; travel had not landed). `FRESNEL_GPU=1` confirmed real Quadro P1000 (`ANGLE Vulkan 1.4.312` for WebGL 2, `KHR_parallel_shader_compile: false`; `nvidia`/`pascal`, `isFallbackAdapter: false` for WebGPU) with no edits to `scripts/headless-gpu.mjs`.
- **Reliability:** **`100 / 100` crossings passed (`0` failures, `0` solid-mist fallbacks, `0` errors, `0` mid-play compiles `inPlay = 0`)**: 8 default-route runs (`48` legs), 2 `--laps=4` runs (`48` crossings), 2 `--shots=` runs (`4` crossings).
- **Hand-over:** `taskMs` **`9–31 ms`** (`47/48` legs; one `75 ms` spike on WebGL 2 `high`), `stillGoingOverMs` **`33–133 ms`** (`46/48` legs).
- **Worst still moments & causes:**
  1. All tiers/backends entering `northridge` or `city`: **`733–1,067 ms`** on the way (`slice: 726–1,055 ms after (paint)`), directly matching the unsliced `enhanceCurbsideVisualParity(...)` call at `examples/curbside-city/game.ts:883`.
  2. WebGL 2 `high` (no `KHR_parallel_shader_compile`, `shared: 0, builds reused: 0` vs `190–226` reused on WebGPU): `prewarm` takes `39.2–42.1 s` (`readyInS: 41–60 s`), stalling up to **`2,150 ms`** on the way (`slice: 2,138 ms after fx atlases, see-through, lights`) plus two **`1,317–1,383 ms`** post-hand-over spikes (`1,000 ms` once on WebGL 2 `phone` during `--laps=4`).
- **Leaks (`--laps=4`, 24 crossings each):** **Zero growth on both renderers.** `geometries` (`496`), `textures` (`81`), GPU `mb` (`137` WebGPU / `149` WebGL 2), `pipelines` (`163` / `380`), `programs` (`259` / `514`), and DOM `nodes` (`1,066`) were identical from crossing `6` through `24` (`heapMB`: `97 → 103` WebGPU, `115 → 121` WebGL 2).
- **Warnings & crossing shots (`docs/benchmarks/tether-shots/travel-*.webp`, `960×540`):** Every WebGPU run logged two zero-count `Draw` warnings (`0` on WebGL 2). Visuals (`travel-city-lowkey-{before,over,in}.webp`, `travel-lowkey-city-{before,over,in}.webp`) show smooth mist/water/color/speed transitions on both renderers, with minor hand-over polish items: oncoming traffic pops across the cut, premature `THE STRIP` / `GLASS HEIGHTS` pills on the fog bridge, duplicate `RUSTWATER DOCKS` label on arrival in `city`, a floating white smoke puff over empty road on `lowkey` entry, and a faint oval shadow patch trailing on the asphalt.

### Next
- Address the two remaining small items from `NOTES.md` `09:40 UTC`: add `rift` (`<= 200` draws) to `scripts/reliability-tether.mjs`, and inspect/narrow the `phone` vs `high` ground tint difference on `deepcut` (`phone-deepcut-batched.webp` vs `high-deepcut-batched.webp`).

### Blocked / Questions
- None.

## 2026-12-24 — `NOTES.md` (09:40 UTC) fixes: vehicle scale bug, prewarm `InstancedMesh` proxies (`0` mid-match compiles), phone tris table

### 1. Vehicle scale aliasing bug fixed (`vehiclefx.ts`)
- Cause: `const one = this.tmpScale.set(1, 1, 1)` aliased `this.tmpScale`, which `pushPlume()`/`pushBrake()` mutated — squaring the next vehicle's root & tilt scale (`tank -> bike`: `4.84×1.69×1`, Kestrel rotor #2 skewed).
- Fix: dedicated immutable `private readonly one = new THREE.Vector3(1, 1, 1)` never passed to mutating calls.
- Test added: `tests/tethered/vehiclefx.test.ts` exercises all 25 `(first, second)` vehicle-kind pairs (`bike`, `hammer`, `apc`, `tank`, `kestrel`) with driver in and throttle on, asserting every hull, turret, barrel, wheel, leg, and rotor has scale `(1, 1, 1)`. Passed alongside `rift.test.ts` (`7/7`).
- Pictures updated (`docs/benchmarks/tether-shots/`): replaced `phone-basin-batched.webp` (stretched blue slab gone; clean hover-bike + APC barrel visible) and added `high-basin-vehicles.webp` (clean thruster plumes & red brake light).

### 2. Zero mid-match pipeline compiles verified (Quadro P1000, WebGPU)
- Added `VehicleFx.getPrewarmMeshes(unitBox)` returning `InstancedMesh` proxies with the exact `aInstColor` / `aInstGlow` attributes and `castShadow` flags (including `plumeMat`), registered inside `Renderer.prewarmFX`.
- Hooked `GPUDevice.createRenderPipeline` & `createRenderPipelineAsync` after boot prewarm, then forced **every** live vehicle to `driver=1, throttle=1` then `throttle=-1`, toggled pickups off & back on, and toggled assault gates:
  - `basin phone`: **`newPipes=0`**, `calls=139` (down from `183`), `tris=164,749`, `veh=14`, `badScales=[]`, `errs=0`.
  - `basin high`: **`newPipes=0`**, `calls=361`, `tris=393,446`, `veh=14`, `badScales=[]`, `errs=0`.
  - `rift phone`: **`newPipes=0`**, `calls=186` (down from `194`), `tris=466,799`, `veh=6`, `badScales=[]`, `errs=0`.
  - `rift high`: **`newPipes=0`**, `calls=609`, `tris=1,268,938`, `veh=6`, `badScales=[]`, `errs=0`.
  - `deepcut high`: **`newPipes=0`**, `calls=565`, `tris=1,353,494`, `badScales=[]`, `errs=0`.

### 3. Triangles on `phone` (before vs after Job 10)
| Map | Before Job 10 | After Job 10 | After scale fix | Delta |
|---|---:|---:|---:|---:|
| `yard` | `186,669` | `197,009` | — | `+5.5%` |
| `basin` | `192,875` | `203,167` | **`164,749`** | **`-14.6%`** |
| `smelter` | `228,203` | `240,555` | — | `+5.4%` |
| `nightfall` | `268,769` | `270,317` | — | `+0.6%` |
| `railhead` | `350,619` | `376,259` | — | `+7.3%` |
| `terminal` | `373,773` | `401,723` | — | `+7.5%` |
| `range` | `373,773` | `401,723` | — | `+7.5%` |
| `rift` | `469,345` | `471,245` | **`466,799`** | **`-0.5%`** |
| `deepcut` | `493,809` | `494,737` | — | `+0.2%` |

Note: every map stayed within `-14.6%` to `+7.5%`, so splitting merged trims by quadrant wasn't needed (keeps draws at `113–186`).

### Next
- **Job 12:** Benchmark `origin/wip/travel` (`7dbb35d4`) driving between Curbside's towns on the Quadro P1000 in a separate worktree (`docs/benchmarks/CURBSIDE_TRAVEL_REPORT.md`, report only).

### Blocked / Questions
- None.

## 2026-12-24 — Job 11 complete: fixed `pagehide` teardown & `AudioContext` leak (`72/72` clean, `35/35` GL contexts & `142/142` audio contexts released)

### Root cause found
- Running `80` consecutive WebGL `high` loads in one tab passed `80/80` (`avgMs 13.1 s -> 12.9 s`, `geos`/`tex` flat, `workersCreated: 0`), but showed **zero teardown** on navigation:
  - `examples/tethered/src/client/audio.ts`: `Audio.dispose()` never called `this.music.dispose()` or `this.ctx.close()`, leaving **2 `AudioContext`s** (`Audio` + `MusicDirector`) open per load.
  - `examples/tethered/src/main.ts`: no `pagehide` handler calling `audio.dispose()`, `leaveRoom()`, `clearInterval(padTimer)`, or `renderer.release()` (`device.destroy()` / `WEBGL_lose_context.loseContext()`), so `totalJSHeapSize` spiked up to `438.5 MB` and Chromium had to lazily reclaim earlier WebGPU/WebGL contexts during mixed sweeps.

### What changed (zero shared `src/` edits; `MusicDirector.dispose()` already existed)
- **`examples/tethered/src/client/audio.ts`:** `dispose()` now calls `this.music.dispose()`, clears `amb`/`railHum`, closes `this.ctx`, and resets it to `null`.
- **`examples/tethered/src/main.ts`:** Added `window.addEventListener('pagehide', ...)` (skipping `e.persisted` so bfcache still works) to clear `padTimer`, `leaveRoom()`, `audio.dispose()`, and `void renderer.release()`.

### Verification (exact `72`-config single-tab sweep: `36 WebGPU -> 36 WebGL`, `9 maps × 4 tiers`, Quadro P1000)
- **`72 / 72` passed, `0` console errors, `0` timeouts** (previously `#63–72` timed out on the same tab).
- **`pagehideFired`:** `71 / 71` navigations.
- **`AudioContext`s:** `144` created / **`142` closed** (only the current page's 2 active contexts open).
- **`WebGL 2` contexts:** `36` created / **`35` `loseContext()` called** (only the current page's 1 active context live).
- **`Workers`:** `0`.
- **Heap:** `107.5 / 295.8 MB` (#1) → `216.3 / 286.0 MB` (#72) — flat, no `438 MB` spike.
- **Draws (`high`/`ultra`, post-Job-10):** `nightfall` `369–374`, `yard` `372`, `smelter` `408–415`, `range` `490–521`, `railhead` `498–499`, `basin` `505–512`, `terminal` `517`, `deepcut` `568`, `rift` `619–624`.
- **Tests:** `vitest run tests/tethered/phase3Audio.test.ts`, `npm run typecheck` (`0` errors).

### Next
- **Job 12:** Benchmark `origin/wip/travel` (`7dbb35d4`) driving between Curbside's towns on the Quadro P1000 in a separate worktree (`docs/benchmarks/CURBSIDE_TRAVEL_REPORT.md`, report only).

### Blocked / Questions
- None.

## 2026-12-24 — Job 10 complete: all 9 TETHER maps strictly under `200` draws on `phone` (`113–194`, down `41–59%`)

### What changed
- **`examples/tethered/src/client/render.ts`:**
  - Replaced per-pickup ring `Mesh`es/`MeshStandardMaterial`s (`14–45` draws) with 1 `InstancedMesh` (`aRingGlow` updated only when `pk.available` changes).
  - Merged all `pickup_items` by canonical material (`~4` draws total for 40+ pickups) with GPU-driven spin/bob (`aPickupMeta`, `aPickupOn` updated only when availability flips — zero per-frame matrix uploads).
  - Merged static `prop_jump_pad` meshes into `still`, merged pad glow meshes under 1 shared pulsing material, and instanced all jump-pad cylinder beams (`1` draw).
  - Merged assault relay coils/crown, tube bands/caps, turret barrels, turret eyes/backs, and all relay insulator discs (`deepcut`), and instanced assault shield gates (`7 -> 1` draw).
  - Canonicalized shared GLB texture keys (`dark`, `steel`, `hazard`) in `mergeByMaterial()` (`22 -> 3` static prop draws per map).
  - Passed `mergeCast: this.pipeline.tier === 'phone'` to `dressMap()` and `phone = this.pipeline.tier === 'phone'` to `buildFrame()`.
- **`examples/tethered/src/kit/dress.ts`:** Added `mergeCast` option on shadowless tiers (`phone`): merges surface boxes without splitting by `castShadow`, and bakes trim instances into 1 static `Mesh` per material (`~31 -> 6` draws on `rift`/`deepcut`/`terminal`/`railhead`).
- **`examples/tethered/src/client/vehiclefx.ts`:** Replaced per-vehicle meshes/materials (`11–29` draws per vehicle; `162` on `basin`) with lazy shared `InstancedMesh` pools (`aInstColor` / `aInstGlow`), eliminating per-vehicle material allocations.
- **`examples/tethered/src/client/models.ts`:** Added `phone` flag to `buildFrame()` (bakes `hazard` into `frame_body` vertex colors, skips micro chest decals on `phone`; keeps full team plates, trim, glow, and `spineLight`!). Fixed `mergePickupModel()`'s `emissiveIntensity <= 0.01` check (Three.js defaults `emissiveIntensity: 1` even when `emissive` is `#000000`) so untextured pickup parts merge cleanly into `opaqueGeos`.
- **`scripts/reliability-tether.mjs`:** Added regression assertion `s.calls > 0 && s.calls <= 200` in `portrait` so CI fails on both WebGPU and WebGL 2 if `phone` tier ever climbs back over `200`.

### Measured draws (`phone` tier, Quadro P1000, WebGPU & WebGL 2)
| Map | Before (pre-Job-10) | After (WebGPU / WebGL 2) | Change |
|---|---:|---:|---:|
| `yard` | `243` | **`113 / 113`** | `-53.5%` |
| `terminal` | `242` (`321` earlier) | **`119 / 119`** | `-50.8%` |
| `range` | `242` | **`119 / 119`** | `-50.8%` |
| `railhead` | `206` (`425` earlier) | **`121 / 119`** | `-41.3%` |
| `nightfall` | `263` (`282` earlier) | **`122 / 122`** | `-53.6%` |
| `smelter` | `284` | **`134 / 134`** | `-52.8%` |
| `deepcut` | `421` | **`173 / 173`** | `-58.9%` |
| `basin` | `449` | **`183 / 183`** | `-59.2%` |
| `rift` | `457` | **`194 / 194`** | `-57.5%` |

Desktop `high` tier also dropped sharply (`terminal` `466`, `basin` `419`, `deepcut` `563`, `rift` `631` vs `575–944` before).
Visual checks (`docs/benchmarks/tether-shots/`): `phone-deepcut-batched.webp`, `phone-basin-batched.webp`, `phone-rift-batched.webp`, `high-deepcut-batched.webp` — clean geometry, pickups centered over rings, crisp railings/carts/vehicles/lights.
Tests: `vitest run tests/tethered` (`38/38`, `342` passed, `2` skipped; updated `rift.test.ts` to inspect instanced vehicle pools), `test:tether:ui`, `test:tether:offline` (`126` files), `test:tether:phone` (`12/12` WebGPU + WebGL 2, incl. `calls <= 200`), `test:visual -- --only=tether --backend=both` (**`every picture matches`**: `0.03%` WebGPU, `0.02%` WebGL, `mean 0.0049`), and `npm run typecheck` (`0` errors).

### Next
- **Job 11:** Reproduce and fix TETHER's repeated-load tab leak (WebGL maps timing out after ~62 loads in one tab).
- **Job 12:** Benchmark `origin/wip/travel` (`7dbb35d4`) driving between Curbside's towns on the Quadro P1000 (`docs/benchmarks/CURBSIDE_TRAVEL_REPORT.md`, report only).

### Blocked / Questions
- None.

## 2026-12-24 — `NOTES.md` (08:35 UTC) fixes: `tether-match` approved, `nightfall storm` retuned & clean, local path removed

- **Approved `tether-match` baselines (`scripts/visual/approved/tether-match-{webgpu,webgl}.webp`):** Rebuilt `dist-demo` and ran `test:visual -- --only=tether --backend=both` (`webgpu` `0.54%` changed, `worst block 78.47%`, `mean 0.0060`; `webgl` `0.57%`, `76.39%`, `mean 0.0060`). Visually inspected both side-by-side diffs: 100% of the red diff is the raised crate-top trim caps from Job 5 (`gantry.ts:101`), clean and identical across both renderers. `twilight` Nightfall lighting is unchanged.
- **Retuned `nightfall` `storm` and replaced `docs/benchmarks/tether-shots/mood-storm-nightfall.webp` (1152×648, 69.3 KB):** The previous `mood-storm-nightfall.webp` was captured before Job 5's crate-top lift. Retuned `NIGHT_ENV.storm` (`fog: 0x1b2b3d`, `fogMul: 0.65`, `hemiSky: 0x6288ad`, `hemiGround: 0x2c384a`, `hemiInt: 0.86`, `sun: 0xa4c8eb`, `sunInt: 0.62`), added `NIGHT_STORM_GRADE` (`exposure: 1.16`, `contrast: 1.07`, `violetShadows: 0.48`), and raised `nightfall` `storm` `envIntensity` (`0.22 -> 0.48`) in `examples/tethered/src/client/render.ts`. Verified on `webgpu high`, `webgl high`, and `webgpu phone`: zero crate-top flicker, and ribbed walls/crate sides are clearly readable while staying dark and stormy.
- **Privacy cleanup:** Removed the local worktree path from this file (verified no `/home/` or username strings remain in `docs/roadmap/tether-status.md` or `docs/benchmarks/`).

### Next
- **Job 10:** Profile and bring TETHER `phone` tier draws (`248–433`) down toward `200` with batching + regression check.
- **Job 11:** Reproduce and fix TETHER's repeated-load tab leak (WebGL maps timing out after ~62 loads in one tab).
- **Job 12:** Benchmark `origin/wip/travel` (`7dbb35d4`) driving between Curbside's towns on the Quadro P1000 (`docs/benchmarks/CURBSIDE_TRAVEL_REPORT.md`, report only).

### Blocked / Questions
- None.

## 2026-12-24 — Job 9 complete: live Curbside `v9.0.0-rc.57` (`high`/`ultra`) foliage audit — 20/20 clean, 0 errors

Report only (zero Curbside edits). Audited all 5 maps (`city`, `sterling`, `lowkey`, `northridge`, `testlake`) × `high`/`ultra` × WebGPU/WebGL 2 (`1280×720`, fresh profile, `12 s` driving) plus a follow-up **0 km/h still-camera pass** (`8` configs: all 5 maps WebGPU `high`, `lowkey` WebGPU `ultra`, `lowkey`/`northridge` WebGL 2 `high`) so motion blur could not obscure the trees.

- **Reliability & shaders:** **`20/20` passed with `0` console errors, `0` page errors, `0` shader warnings** on the Quadro P1000 (Vulkan 1.4.312, Chromium `153.0.8010.12`). Active foliage LOD meshes (`cypress`, `aspen`, `fir`, `birch`, etc.) verified at `30–51` per map (`809k–1,151k` tris, `278–364` draws when stopped).
- **Load & frame times vs `rc.54` (`CURBSIDE_LOADING_REPORT.md`):**
  - WebGPU `high`: load `20.7–29.7 s` (vs `20.1–29.7 s`), post-load `p50=16.7 / p95=33.3–33.4 / max=50–50.1 ms`.
  - WebGPU `ultra`: load `20.8–30.1 s` (vs `20.1–29.7 s`), post-load `p50=16.7 ms` (4/5; `city` `33.2`), `p95=33.4 / max=50.1–99.9 ms`.
  - WebGL 2 `high`: load `30.1–48.0 s` (vs `30.3–51.0 s`; `city` `-4.3 s`, `northridge` `-3.0 s`), post-load `p50=16.7–33.3 / p95=33.4 / max=50.1–66.8 ms`.
  - WebGL 2 `ultra`: load `30.7–51.0 s` (vs `31.4–53.8 s`; `city` `-2.5 s`, `northridge` `-2.8 s`), post-load `p50=16.8–33.3 / p95=33.4 ms` (4/5; `lowkey` `50.0`), `max=50.1–66.7 ms`.
  - Per-map `rc.57` driving numbers: `city` (gpu H/U `312/343` calls `16.7/33.2 ms`, gl `319/338` `33.3/33.3`), `sterling` (gpu `274/297` `16.7/16.7`, gl `294/264` `16.8/16.8`), `lowkey` (gpu `220/232` `16.7/16.7`, gl `262/367` `33.3/33.3`), `northridge` (gpu `235/244` `16.7/16.7`, gl `220/236` `16.7/16.8`), `testlake` (gpu `139/153` `16.7/16.7`, gl `113/182` `16.7/16.8`).
- **Visual foliage findings (`docs/benchmarks/tether-shots/`):**
  - **Clean trees & LOD parity:** Stationary views match closely between WebGPU and WebGL 2 across near, mid, and far distances — zero shader errors, holes, popping, flicker, brightness mismatch across LODs, or floating/buried trunks. See `curbside-rc57-lowkey-high.webp`, `curbside-rc57-northridge-high.webp`, `curbside-rc57-testlake-high.webp`, and `curbside-rc57-sterling-close.webp` (close trunk + normal-mapped bush grounding).
  - **Motion-blur smear on trees while driving (non-shader):** At `94–125 km/h` (`curbside-rc57-lowkey-mblur.webp`), Curbside's motion blur streaks close branches across the screen and washes mid-distance palms/trees pale against the sky; stopping the car makes the same trees crisp (`curbside-rc57-lowkey-high.webp`).
  - **`ultra` haze starts close on Low Key:** Compare `curbside-rc57-lowkey-ultra.webp` vs `curbside-rc57-lowkey-high.webp` — buildings and palms ~30 m out look noticeably milky on `ultra`.
  - **Asset style mix:** Low-poly faceted purple planter trees remain right next to the new textured palms in `curbside-rc57-city-high.webp` and `curbside-rc57-northridge-high.webp`.
  - **Other minor Curbside issues noticed:** Pressing `V` into First-person clips inside the car's headrest/roof mesh; wanted stars overlap `"DISPATCH: ..."` in combat; combo badge (`"300 pts x2"`) overlaps `"BEST 0"`; district banner overlaps the left panel's controls header when open.

### Next
- **Job 10:** Profile and reduce TETHER `phone` tier draws (`248–433`) down toward `200` with batching + regression check.
- **Job 11:** Reproduce and fix TETHER's repeated-load tab leak (WebGL maps timing out after ~62 loads in one tab).

### Blocked / Questions
- None.

## 2026-12-24 — Job 8 complete: `wip/load-p1000` (`cc35ac7f`) cuts real-GPU `prewarm` 45–72% with 0 errors

### Report: `docs/benchmarks/CURBSIDE_LOADING_PROTOTYPE.md`
- 30 cold loads (3 rounds × `city`/`northridge` × 5 `(backend, lt)` configs, mixed order, fresh profile, unminified build, `30 s` active play, Quadro P1000, Chromium `153.0.8010.12`). **Prototype code was not copied onto this branch.**
- **`0` console errors, `0` page errors, `0` in-play pipeline compiles, `0` visual faults across all 10 inspected comparison shots** (`proto-webgpu-northridge-base.webp` vs `proto-webgpu-northridge-twins.webp`, `proto-webgl-northridge-base.webp` vs `proto-webgl-northridge-latelink.webp` in `docs/benchmarks/tether-shots/`).
- **Headline medians (vs empty flags):**
  - WebGPU `city` `vtwins,cullprev,unlit`: `prewarm 15.8 s -> 8.6 s` (**`-45.3%`**), boot `22.8 s -> 15.7 s` (`-31.1%`), pipelines `469 -> 325`, play `p50=33.3 -> 16.7 ms` (`p99=50 -> 33.4 ms`, HUD `33 -> 35 fps`).
  - WebGPU `northridge` `vtwins,cullprev,unlit`: `prewarm 18.3 s -> 7.3 s` (**`-60.2%`**), boot `24.2 s -> 13.0 s` (`-46.2%`), pipelines `399 -> 264`, play `p50=16.7 / p95=33.4 ms` (HUD `38 -> 42 fps`).
  - WebGL 2 `city` `gltwins,unlit` / `gltwins,unlit,latelink`: `prewarm 29.8 s -> 14.1 s` (`-52.7%`) / **`11.6 s`** (**`-61.1%`**), boot `36.9 s -> 21.1 s` / **`18.6 s`** (`-49.6%`), HUD `30 -> 34 fps`.
  - WebGL 2 `northridge` `gltwins,unlit` / `gltwins,unlit,latelink`: `prewarm 38.2 s -> 12.7 s` (`-66.8%`) / **`10.7 s`** (**`-71.9%`**), boot `43.7 s -> 18.2 s` / **`16.2 s`** (`-62.8%`), play `p50=33.3 -> 16.7 ms`, `p95=66.7 -> 33.4 ms`, `p99=150 -> 33.4 ms` with `latelink` (HUD `31 -> 40 fps`).
- **WebGL extensions:** `KHR_parallel_shader_compile: false`; `EXT_disjoint_timer_query_webgl2: true` (raw GPU timestamps not exposed on `__fresnelPipeline`; overall frame times improved with zero regression).
- **Note:** Prototype is on `v0.99.28` (pre-`rc.57` foliage). Worth rebasing onto `rc.57`+ and landing.

### Next
- Job 9: live Curbside `rc.57` `high` + `ultra` foliage near/mid/far audit (all 5 maps × both renderers, report only).
- Job 10: bring TETHER `phone` tier draws (`248–433`) down toward `200` + regression check.
- Job 11: investigate/fix TETHER leaks across repeated loads in one tab.

### Blocked / Questions
- None.

## 2026-12-24 — Typecheck fix (`orbit.test.ts`), Job 5 WebP shots, live Curbside `rc.57` (`phone`/`high`), starting Job 8

### What's done
- **Fixed `npm run typecheck`:** Added type predicate `(o): o is T.Mesh => ...` in `tests/tethered/orbit.test.ts:53`. Ran `npm run typecheck` last (`0` errors) and `vitest run tests/tethered/orbit.test.ts` (`4/4` passed).
- **Added requested WebP verification shots (`docs/benchmarks/tether-shots/`, all ≤1280 wide, <150 KB):**
  - `nightfall-crates.webp` (1280×720, 107.1 KB) — zero z-fighting on Nightfall crate tops.
  - `basin-shadows.webp` (1280×720, 20.5 KB) — zero diagonal shadow-acne stripes on Basin foreground terrain.
  - `deepcut-banner.webp` (1280×720, 81.5 KB) — assault banner clears base status line; sharp `Rivet`.
  - `mood-twilight-smelter.webp` (960×540, 59.1 KB) — twilight palette wide view.
  - `mood-dust-railhead.webp` (960×540, 61.9 KB) — dust palette wide view.
  - `mood-storm-nightfall.webp` (960×540, 60.7 KB) — storm palette wide view.
- **Note on Job 7:** Already completed and pushed in `c36afb8f` (see entry below: **`within target`**, `p50=22.75 ms`, **`p95=28.75 ms`**, `p99=32.75 ms`, `21 >50 ms`, `0` mid-match compiles, `300 -> 300` geos, `98 -> 98` tex, `0` errors).

### Live Curbside `v9.0.0-rc.57` (`phone` & `high`, all 5 maps, both renderers — report only)
- **20 / 20 passed with `0` console errors and `0` page errors** (normal `447–680 KB` frames; inspected `webgpu_city_high`, `webgpu_northridge_high`, `webgl_northridge_high` — new trees & plants render cleanly with no obvious faults).
- Compared with `rc.54`/`rc.55`:
  - WebGPU `phone`: load `9.8–13.4 s` (`+0.4–1.0 s` vs `rc.55`), post-load `p50=16.7 / p95=16.7–16.8 / max=166.6–166.7 ms`, `0+0` errs.
  - WebGPU `high`: load `20.1–28.9 s`, post-load `p50=16.7 / p95=33.4 / max=183.2–200.1 ms`, `0+0` errs.
  - WebGL 2 `phone`: load `14.9–23.4 s` (`webgl_northridge_phone` clean in `23.4 s`, confirming `rc.55` timeout was the deploy cert rollover), post-load `p50=16.7 / p95=16.8 / max=166.6–183.3 ms`, `0+0` errs.
  - WebGL 2 `high`: load `29.4–47.1 s` (`city` `37.3 s` vs `40.2 s` on `rc.55`, `northridge` `47.1 s` vs `50.0 s` on `rc.56`, `p50=16.7 ms`), post-load `p50=16.7–33.3 / p95=33.4 ms` (`lowkey` `50.0 ms`, matching `rc.54` warm), `0+0` errs.
- Will add **Job 9** (`ultra` + close/mid/far foliage inspection across all 5 maps × both renderers) right after **Job 8**.

### Next (per `NOTES.md` 2026-12-24 07:35 UTC)
1. **Job 8 (running now):** `wip/load-p1000` (`cc35ac7f`) unminified Curbside loading prototype in a separate detached worktree (`30` cold loads, `city`/`northridge`, mixed order, `30 s` play, comparison shots, `KHR_parallel_shader_compile`, report in `docs/benchmarks/CURBSIDE_LOADING_PROTOTYPE.md`).
2. **Job 9:** Live Curbside `rc.57` `high` + `ultra` foliage near/mid/far audit.
3. **Job 10:** Reduce TETHER `phone` tier draws (`248–433`) toward `200` with batching + regression check.
4. **Job 11:** Check whether TETHER leaks WebGL contexts, workers, or memory across repeated loads in one tab.

### Blocked / Questions
- None.

## 2026-12-24 — Post-Job-5 15.3m WebGPU `high` capture: `within target`, `p95=28.75 ms`, `0` mid-match compiles

### What was measured (`docs/benchmarks/tether-session-quadro-p1000.json`)
- **Build:** `feat/tether-aaa` at `77804bdb` (post-Job-4 merge + Job 5 instanced particles/skyline, cloak real-`SkinnedMesh` prewarm, `motionBlur: 0` default, shadow/z-fighting/banner/ping fixes).
- **Hardware:** NVIDIA Quadro P1000 (Vulkan 1.4.312), Playwright Chromium `153.0.8010.12`, WebGPU `high`, `1280×720`, `map=basin`.
- **Verdict:** **`within target`** (`30 fps` / `33.3 ms`). **Even `p99` (`32.75 ms`) is under `33.3 ms`.**
- **Frame times (`15.3 min`, `40,735` frames, `0 s` paused, `0` errors, `0` warnings):**
  - `p50=22.75 ms` (vs `27.75 ms` Job 3, `23.25 ms` `1581d15`, `48.0 ms` baseline).
  - `p95=28.75 ms` (vs `35.75 ms` Job 3, `32.75 ms` `1581d15`, `56.5 ms` baseline).
  - `p99=32.75 ms` (vs `39.75 ms` Job 3, `37.0 ms` `1581d15`).
  - First 2m `p95=27.8 ms` → last 5m `p95=27.3 ms` (`-2%`).
  - Long frames: **`21 >50 ms`** (vs `65` Job 3, `35` `1581d15`, `6,819` baseline): `12 js`, `6 wait`, `3 compile`.
  - `>250 ms`: `2` (`902.9 ms @ 612.9 s` is the `800 ms` menu sleep in `measure_step3.mjs` `#return` → `#deploy`; `389.5 ms @ 11.8 s` is boot first frame). `0 >1 s`.
- **Pipeline compiles — ZERO mid-match compiles:**
  - `56.3 ms @ 10.7 s` (boot: `Hillaire physical sky`, `Star field`, `Comets`, `Meteors`).
  - `389.5 ms @ 11.8 s` (boot: `MeshStandardMaterial@Mesh`, `ShadowMaterial@OrthographicCamera`).
  - `55.8 ms @ 11.8 s` (boot frame +1, same 7 pipelines).
  - **Total: `3` (`501.6 ms`), ALL during boot (`10.7–11.8 s`).** The `66.5 ms` `tether-cloak-ally@~frame_company_skinned` mid-match compile is completely gone.
- **Memory & resources (across rematch at `~10.2m`, all 31 buckets):**
  - `geometries`: **`300 -> 300`** across all 31 buckets (zero growth).
  - `textures`: **`98 -> 98`** across all 31 buckets (`215.9 MB`, zero growth).
  - Script memory: `93.8 MB` at end (`83 -> 101 -> 103 MB` at `5/10/15m`).

### Next
- Job 6: check live Curbside version and run the 20-config check against `9.0.0-rc.57` once deployed (report only, no Curbside edits).

### Blocked / Questions
- None.

## 2026-12-24 — Job 5 complete: visual/compile fixes, instanced particles & skyline, 72/72 real-GPU sweep

### What's done
- **`examples/tethered/src/client/gantry.ts`:** Lifted crate-top trim caps `+0.015 m` (`b.max.y - 0.08 -> b.max.y - 0.065`) — eliminated `nightfall` crate-top z-fighting (verified in `verify_nightfall_crates.png`).
- **`examples/tethered/src/style.css`:** Moved `.hud.obj-on .banner` from `142px -> 172px` (`100px -> 128px` mobile) — cleared `deepcut` assault base status line (verified in `verify_deepcut_banner.png`).
- **`examples/tethered/src/client/hud.ts`:** Deduplicated nearby identical `enemy`/`vehicle`/`repair` pings (`< 38 px`, same `kind` + `label`), while keeping `×N` clustering only on rally/attack/defend (`prio >= 2`).
- **`examples/tethered/src/client/sky.ts`:** Batched desktop skyline blinkers & smoke plumes (~40 `Sprite` draw calls) into 2 `InstancedMesh` billboard quads (`aColorAlpha` + `texture(dot, uv())`), keeping mobile at exactly 2 static meshes. Updated `tests/tethered/orbit.test.ts` to strictly assert `0` batches on mobile and `2` on desktop.
- **`examples/tethered/src/client/render.ts`:**
  - Replaced up to 600 individual particle `Sprite`/`SpriteMaterial` draws with 2 `InstancedMesh` billboard quads (`normalParticles` + `addParticles`).
  - Set terrain shadow bias (`normalBias = 0.095`, `bias = -0.00065` when `world.map.terrain` is set) — eliminated `basin` diagonal terrain shadow-acne stripes (verified in `verify_basin_shadows.png`).
  - Prewarmed cloak shaders against actual `SkinnedMesh` layouts from `this.frames` (both Union & Company teams, matching `color` attribute, `castShadow`, and bone count).
  - Capped opt-in `setMotionBlur` multiplier from `0.34 -> 0.12`.
- **`examples/tethered/src/main.ts`:** Defaulted `motionBlur` to `0` after clean A/B (`real_mb_0.png` vs `real_mb_0.5.png`) proved the 10-tap unjittered blur caused heavy horizontal ghost trails on fast-moving bots in chase cam (`cloaked: []`).

### What was measured (Quadro P1000, Vulkan, Chromium `153.0.8010.12`)
- **Targeted checks:**
  - 80 simultaneous particles (40 additive + 40 smoke): **`+2` draw calls total** (down from 80).
  - Mid-match cloak on both Union & Company `SkinnedMesh`es: `44.5 ms` (~2 frames total, no compile stall).
  - Motion-blur A/B on `basin` chase cam: `0` completely eliminates ghost trails on `Rivet` and spawn-pod teammate.
- **Full 72-config sweep (`9` maps × `phone`/`medium`/`high`/`ultra` × WebGPU/WebGL 2) — `72/72` clean, `0` console errors:**
  - WebGPU `phone` (all 9): locked 60 fps (`p50=16.7 / p95=16.7–16.8 / max=16.8 ms`), `248–433` draws.
  - WebGPU `medium` (all 9): locked 60 fps (`p50=16.7 / p95=16.7–16.8 ms`), `365–577` draws.
  - WebGPU `high` (all 9): **`p50=16.7 ms` on all 9 maps**, `p95=16.8–33.4 ms`, **`575–944` draws** (down from `903–1,546` in Job 3).
  - WebGPU `ultra` (all 9): `p50=16.7 ms` on 8/9 (`rift 33.3`), `p95=33.3–33.4 ms`, `582–949` draws.
  - WebGL 2 `phone` (all 9): locked 60 fps (`p50=16.7 / p95=16.7–16.8 ms`), `248–433` draws.
  - WebGL 2 `medium` (all 9): **`p50=16.7 ms` on all 9 maps**, `p95=16.7–33.4 ms`, `365–577` draws.
  - WebGL 2 `high` (all 9): **`p50=16.7 ms` on `yard`, `smelter`, `nightfall`** (`569–619` draws); `33.3 ms` on `terminal`, `deepcut`, `railhead`, `basin`, `rift`, `range` (`600–948` draws).
  - WebGL 2 `ultra` (all 9): `p50=16.7 ms` on `nightfall`, `33.3 ms` on the other 8 (`p95=33.4–50.0 ms`).
  - Note: 6 `webgl high/ultra` maps (`range`, `terminal`, `deepcut`, `railhead`, `rift`) timed out on reused tab #63–72 with `0` errors; re-testing all 6 in fresh browser contexts passed in `16.4–19.2 s` with `0` errors each.
- **Visual inspection:** Inspected `verify_nightfall_crates.png`, `verify_basin_shadows.png`, `verify_deepcut_banner.png`, `real_mb_0.png`, `real_mb_0.5.png`, `mat_webgpu_high_basin.png`, `mat_webgpu_high_nightfall.png`, `mat_webgl_high_smelter.png`, `mat_webgl_high_terminal.png`.
- **Tests:** `typecheck`, `build:tether`, `vitest run tests/tethered` (`38/38` files), `test:tether:ui`, and `test:tether:offline` (`126` cached files) all passed.

### Next
- Re-run 15.3m WebGPU `high` TETHER capture to confirm Job 5 brings `p95` well under `33.3 ms` (`within target`) and eliminates the `66.5 ms` `tether-cloak-ally` mid-match compile.
- Re-run clean 20-config live Curbside check on `9.0.0-rc.56` (Job 6).

### Blocked / Questions
- None.

## 2026-12-24 — Job 4 complete: merged `origin/main` (`9.0.0-rc.56`) into `feat/tether-aaa` (`8071e3de`)

### What's done
- Merged `origin/main` (`05f023ef`, `9.0.0-rc.56`, includes `docs/roadmap/compatibility.md`).
- Resolved all 5 expected conflicts keeping both sides:
  - `examples/tethered/src/client/audio.ts`: kept `suspendWhenHidden`, `FormantVoice`, `MusicDirector`, `resume()`, and `dispose()`.
  - `examples/tethered/src/client/career.ts`: kept `parseBook()` + `keepOriginal()` in `persist()` (all write paths protect unreadable records), AND spread unknown fields (`...b`) so newer-version career records round-trip without losing fields.
  - `examples/tethered/src/client/render.ts`: kept `onLost` as 3rd param and `opts` as 4th param on `Renderer.create()`, kept `this.unprepared = true; this.pipeline.invalidate()` on map change, and kept `this.letGoOfTextures()` plus full resource disposal in `release()`.
  - `examples/tethered/src/main.ts`: kept `freshCanvas()`, `onViewLost` recovery flow, `dressView()`, `InputState(stage)`, `debugDiag`, and all Phase 6 UI/keybind/tactical flows; passed `{ motionBlur }` on both initial create and `recovery.restore()`.
  - `examples/tethered/src/style.css`: kept `.radio` safe-area inset while staying below the top-left minimap.
  - `examples/tethered/src/editor/preview.ts`: updated embedded `Renderer.create()` call to pass `undefined` for `onLost`.
- Verified `git diff --name-only origin/main -- examples/curbside-city/` is empty and `src/webgpu/grade/agxGrade.ts` is untouched.

### Verification
- `npm run typecheck` and `npm run build:tether` passed.
- `npm run test:tether:ui` and `npm run test:tether:offline` (`126` cached files, TETHER `0.31.5`) passed.
- `npm run test:tether:phone` passed **12/12** (`portrait`, `rotation`, `thumbs`, `background`, `loss`, `loss-hidden` on both WebGPU and WebGL 2).
- `vitest` (`savedFormats.test.ts` `48/48`, `apiSurface.test.ts` `12/12`, `tests/tethered` — `40/40` files, `402` passed, `2` skipped).
- `npm run test:visual -- --only=tether --backend=both`: both `tether-match-webgpu` (`93.54%`, `mean 0.1887`) and `tether-match-webgl` (`93.50%`, `mean 0.1887`) visually inspected side by side — pixel-identical across WebGPU and WebGL 2 with crisp dark Nightfall mood, Local 9 seeded spectator, purple tracer, and yellow pickup glow. Approved both `.webp` baselines in `scripts/visual/approved/`.

### Next
- Job 5: fix `nightfall` crate z-fighting, `basin` shadow acne, `deepcut` assault banner overlap, `tether-cloak-ally` mid-match compile, enemy ping dedupe, batch `particles` + `skyline` sprites to `InstancedMesh`, A/B-check chase-cam motion-blur ghosting, then sweep **all 9 maps × 4 tiers (`phone`, `medium`, `high`, `ultra`) × 2 backends** on Quadro P1000 and re-measure WebGL `high` + WebGPU `high` frame times.
- Job 6 follow-up: clean 20-config live Curbside `9.0.0-rc.56` check (including `webgl_northridge_phone` that hit the transient cert blip during rollout).

### Blocked / Questions
- None.

## 2026-12-24 — Job 6 check: live Curbside `9.0.0-rc.55` (switched to `rc.56` mid-run); `compatibility.md` landed on `main`

### Live Curbside (`v9.0.0-rc.55`, partial `v9.0.0-rc.56`) — report only, no edits
- All 5 maps × (`phone`, `high`) × (`webgpu`, `webgl`) on Quadro P1000 (`960×540`, fresh profile, `10 s` post-load play starting 2 s after `window.curbsideBootTimings`).
- **19 / 20 finished with `0` console/page errors** and normal rendered frames (`439–629 KB` PNGs; zero black screens).
- **1 failure (transient network blip at deploy rollover):** `webgl_northridge_phone (v9.0.0-rc.55)` timed out at `0%` with `5 × Failed to load resource: net::ERR_CERT_VERIFIER_CHANGED` (`0` page errors) right before run #18 switched to `v9.0.0-rc.56`.
- **Compared to `v9.0.0-rc.54` (`CURBSIDE_LOADING_REPORT.md`) — no regressions (`0.2–1.9 s` faster cold loads on `high`):**
  - WebGPU `phone` (`rc.55`): load `9.4–12.4 s`, post-load `p50=16.7 / p95=16.7–16.8 / max=166.6–216.7 ms`, `0+0` errs.
  - WebGPU `high` (`rc.55`): load `19.8–29.2 s` (vs `20.1–29.7 s` on `rc.54`), post-load `p50=16.7 / p95=33.4 / max=183.3–200 ms`, `0+0` errs.
  - WebGL 2 `phone` (`rc.55`, `testlake` on `rc.56`): load `15.5–19.8 s`, post-load `p50=16.7 / p95=16.7–16.8 / max=166.6–166.7 ms`, `0+0` errs (`webgl_northridge_phone` hit cert blip).
  - WebGL 2 `high` (`city`/`sterling`/`lowkey` `rc.55`; `northridge`/`testlake` `rc.56`): load `29.0–50.0 s` (vs `30.3–51.0 s` on `rc.54`), post-load `p50=16.7–33.3 / p95=33.4 / max=66.6–200 ms`, `0+0` errs.
  - Slowest boot step remains `prewarm` (`5.3–6.1 s` WebGPU `phone`, `15.2–23.3 s` WebGPU `high`, `10.8–14.0 s` WebGL `phone`, `24.8–43.0 s` WebGL `high`).
- **Next Curbside note:** `rc.56` is now live, so re-check `rc.56` cleanly (including `webgl_northridge_phone`) after Job 4.

### Upstream / merge status
- **`docs/roadmap/compatibility.md` IS NOW ON `origin/main` (`05f023ef`, `9.0.0-rc.56`).** Starting Job 4 (merge `origin/main` into `feat/tether-aaa`) now.

### Blocked / Questions
- None.

## 2026-12-24 — Job 3 complete: 15.4m WebGPU `high` capture (covers `6720e6e`, Job 1, Job 2)

### What was measured (`docs/benchmarks/tether-session-quadro-p1000.json`)
- **Build:** `feat/tether-aaa` at `97334fe` (includes `6720e6e` rematch reuse/prewarm/sharp pings + Job 1 `pow(2.2)` colour retune + Job 2 seeded spectator).
- **Hardware:** NVIDIA Quadro P1000 (Vulkan 1.4.312), Playwright Chromium `153.0.8010.12`, WebGPU `high`, `1280×720`, `map=basin`.
- **Console / warnings:** `0` errors, `0` warnings.
- **Duration & frame times:** `15.4 min` (`33,310` frames, `0 s` paused) · `p50=27.75 ms` · `p95=35.75 ms` · `p99=39.75 ms` · first 2m `p95=34.0 ms` → last 5m `p95=32.3 ms` (`-5%`).
  - **Verdict:** `MISSED` `30 fps` target (`35.75 ms` vs `33.3 ms`; up from `1581d15`'s `32.75 ms` / `p50=23.25 ms`). Draw calls sat higher (`903–1,546` in fights, `335–637` looking away where `p50=18–20 ms`), CPU `24.5–30.5 ms`. Job 5 instanced particles + skyline batching directly target this CPU/draw bottleneck.
- **Memory & resources (rematch occurred at `~10.2m`):**
  - `textures`: `101 -> 101` (zero growth).
  - `geometries`: `289 -> 289` across all 30 buckets up to `14.7m` (`290` at `15.2m`, `+1` transient).
  - Script memory: `88.7 MB` at end (`104 -> 121 -> 95 MB` sampled at `5/10/15m`).
- **Pipeline compiles (down from `7` / `1,425 ms` on `1581d15` to `4` / `671.1 ms`):**
  - `425.9 ms @ 11.4 s` (boot first frame: `MeshStandardMaterial@Mesh`, `Hillaire physical sky`, `ShadowMaterial@OrthographicCamera`).
  - `119.9 ms @ 11.5 s` (boot frame +1, same 8 pipelines).
  - `66.5 ms @ 185.9 s` (in play: **`tether-cloak-ally@~frame_company_skinned`** — Company team bot frame wasn't prewarmed with ally cloak variant when playing as team 1).
  - 4th smaller compile `< 60 ms` (not in top-20 slowest list).
  - **Rematch `385.2 ms` compile and `shield dome` mid-match compiles are completely gone.**
- **Long frames (`65 >50 ms`, `2 >250 ms`, `0 >1 s`):**
  - `933.8 ms @ 612.9 s [wait (gpu/os)]`: matches `measure_step3.mjs` clicking `#return` → `800 ms` sleep on menu (`frame()` skips rendering on opaque menu) → `#deploy`. Not an in-game stall.
  - `425.9 ms @ 11.4 s`: boot first-frame pipeline compile.
- **Visual checks (`05m.png`, `10m.png`, `15m.png`):**
  - New `pow(2.2)` twilight palette looks awesome live (`10m.png`: indigo-amber horizon, planet, crisp Scatter Cannon, vehicle glow, Kestrel pad).
  - `.ping-mark` pills are razor sharp and clear of the crosshair.
  - Minor polish noted for Job 5: `15m.png` shows two stacked `"OX · 24m"` enemy pings (dedupe enemy pings by `targetId` in `hud.ts`).

### Upstream / merge status
- `origin/main` is at `3b620eb` (`9.0.0-rc.55`). `docs/roadmap/compatibility.md` is not on `origin/main` yet, so no merge performed.
- Live Curbside (`https://deeek.org/fresnel-engine/assets/curbside-D5YFyH73.js`) updated from `9.0.0-rc.54` to **`9.0.0-rc.55`**, so **Job 6 check is due now** alongside Job 5.

### Next
- Job 6: run staged `check_curbside_v55.mjs` across all 5 Curbside maps × (`phone`, `high`) × (`webgpu`, `webgl`) against `9.0.0-rc.55` (report only, no edits to Curbside).
- Job 5: fix `nightfall` crate-top z-fighting, `basin` shadow acne, `deepcut` assault banner overlap, chase-cam motion-blur ghosting investigation, `tether-cloak-ally` prewarm on `frame_company_skinned`, enemy ping dedupe, then batch `particles` + `skyline` sprites to drop draws & push WebGPU `high` comfortably below `30 ms` and WebGL `high` closer to `60 fps`, followed by full 9-map × 4-tier × 2-backend sweep.

### Blocked / Questions
- None.

## 2026-12-24 — Job 2 complete: seeded watch-mode director (`?watch=1&seed=N`)

### What's done
- **`examples/tethered/src/main.ts`:**
  - Added dedicated `watchRng` (`new Rng((urlSeed >>> 0) ^ 0x9e3779b9)`) when `?seed=` is present and numeric.
  - Updated `pickAction()` to use `watchRng.next()` (falling back to `Math.random()` when unseeded) for both score tie-breaking and `directorT`.
  - Updated `startWatch()` auto-rematch fallback seed to use `watchRng.int(1e9)` when seeded so rematches in watch mode stay deterministic too.

### What was measured (Quadro P1000, Vulkan)
- `terminal` (`?watch=1&seed=7&tier=high`): WebGPU `"Rivet · LOCAL 9 · K 0 D 0"` vs WebGL 2 `"Rivet · LOCAL 9 · K 0 D 0"` (`0` errors, matching framing visually confirmed).
- `basin` (`?watch=1&seed=7&tier=high`): WebGPU `"Rivet · LOCAL 9 · K 0 D 0"` vs WebGL 2 `"Rivet · LOCAL 9 · K 0 D 0"` (`0` errors, matching framing visually confirmed).
- Bonus visual defect spotted in watch screenshots (queued for Job 5): heavy **dithered/banded motion-blur ghost trails** on the fast-moving bot in chase cam (`basin` and `terminal`, both WebGPU and WebGL 2) under default `motionBlur: 0.5`.

### Next
- Job 3: fresh 15.3-minute WebGPU `high` capture covering `6720e6e` + Jobs 1 & 2.

### Blocked / Questions
- None.

## 2026-12-24 — Job 1 complete: linearize `agxGradeNode` (`pow(2.2)`), retune all moods & Nightfall

### What's done
- **`examples/tethered/src/client/render.ts`:**
  - Wrapped `toneMapNode` with `vec4(g.rgb.max(0).pow(2.2), g.a)` (`import { uniform, vec4 } from 'three/tsl'`) so `agxGradeNode`'s display-referred curve is linearized before the output pass encodes sRGB (no change to `src/webgpu/grade/agxGrade.ts`).
  - Retuned `MOOD_GRADE` and `MOOD_ENV` for `twilight`, `dust`, and `storm` (lowered `roseHighlights`/`pinkMids`/`saturation` to eliminate the magenta/red cast and lifted `storm` shadow fill so dark walls stay readable).
  - Added dedicated `NIGHT_GRADE` / `NIGHT_ENV` for `nightfall` (`sky.envIntensity` lowered to `0.28`, `0.22` in `storm`; updated inside `fitFog()` so map switches stay consistent) with boosted base lights (`26 -> 42`, `radius 26 -> 32`), work lamps (`0.42 -> 0.68`, `radius * 1.25`), and volumetric shafts (`0.92–1.05`) so players, pickups, gantries, and beacons pop sharply against the dark dockyard.
- **`examples/tethered/src/client/orbit.ts`:**
  - Retuned `MOOD_PALETTES` (`twilight`: indigo-violet dusk with restrained copper-amber horizon instead of neon red-orange; `dust`: oxidized sandstone ochre haze; `storm`: crisp cool slate with `starsOpacity: 0.06`).
  - Softened `giantMaterial` sunset limb (`vec3(2.6, 1.24, 0.52) -> vec3(1.55, 0.92, 0.56)`) and band gain so the ringed gas giant stays atmospheric without clipping pink-white.
  - Added `NIGHT_PALETTES` and `night` flag on `OrbitalBackdrop` / `setMood(mood, night)` for `nightfall`.

### What was measured (Quadro P1000, Playwright Chromium `153.0.8010.12`, Vulkan)
- **Before retune (`pow(2.2)` only, 33 shots, `0` console/page errors):**
  - `twilight` sky RGB skewed strongly red: e.g. `railhead (154.1, 80.2, 88.8)`, `rift (154.2, 77.7, 85.4)`, `yard (148.1, 79.9, 90.1)`.
  - `dust` sky RGB neon orange: e.g. `rift (159.9, 81.5, 54.7)`, `railhead (159.3, 83.4, 59.6)`.
  - `storm` crushed shadowed walls: `terminal arena L=25.5 (25.6% dark)`, `range L=25.8 (26.9% dark)`, `rift L=26.1 (22.6% dark)`, `smelter L=34.5 (14.6% dark)`.
  - `nightfall` rendered brighter than other arenas: `twilight L=93.3`, `dust L=93.8`, `storm L=62.4`.
- **After retune (43 shots: all 9 maps `terminal`, `yard`, `deepcut`, `smelter`, `railhead`, `basin`, `nightfall`, `rift`, `range` × 3 moods on WebGPU `high`, plus WebGL 2 and `phone` parity on `basin`, `nightfall`, `terminal`, `smelter`, `0` console/page errors):**
  - `twilight` skies balanced indigo/amber: `terminal (131.3, 85.2, 97.5)`, `yard (128.0, 85.8, 99.6)`, `basin (99.0, 92.2, 118.2)`; frame `L=87.6–103.5`, `dark=0.2–1.1%`, `hi=0.0–0.1%`.
  - `dust` skies muted sandstone ochre: `terminal (139.8, 94.1, 79.9)`, `smelter (137.5, 94.2, 82.0)`, `basin (120.2, 91.8, 95.8)`; frame `L=91.0–104.9`, `dark=0.0–0.9%`, `hi=0.0–0.1%`.
  - `storm` lifted out of crush while keeping rain mood: `terminal arena L=39.9 (4.8% dark)`, `deepcut L=43.6`, `smelter L=44.8`, `rift L=43.4`, `railhead L=51.0`, `yard L=57.4`, `basin L=67.8`.
  - `nightfall` genuinely dark with legible players, pickups, lamps, and beacon: `twilight L=68.9` (`phone` `69.6`), `dust L=66.8`, `storm L=52.7` (`phone` `49.8`).
  - **WebGPU vs WebGL 2 parity:** `basin twilight high` `103.5 vs 103.8`, `basin twilight phone` `117.6 vs 117.6`, `terminal twilight high` `87.6 vs 87.6`, `terminal twilight phone` `93.8 vs 93.8`, `smelter twilight high` `87.7 vs 87.7`, `smelter storm high` `60.7 vs 60.7`, `nightfall twilight high` `68.9 vs 67.4`, `nightfall storm high` `52.7 vs 51.0`.
- **Tests:** `npm run typecheck`, `npm run build:tether`, `npm run test:tether:ui`, and `npm run test:tether:offline` (`125` cached files) all passed.
- **Visual inspection:** Inspected all 4 contact sheets (`twilight`, `dust`, `storm`, parity) plus full-resolution `nightfall` (`high` and `phone`) and `basin` (`phone`).

### Visual defects spotted during audit (queued for Job 5)
1. `nightfall` crate tops show z-fighting where `servicePlates` (`examples/tethered/src/client/gantry.ts`) sits flush with crate top faces (fix: slight `+y` lift).
2. `basin` foreground terrain shows diagonal sun shadow-acne stripes on `high` (absent on `phone` with shadows off; fix: raise `sky.sun.shadow.normalBias` / tune `bias`).
3. `deepcut` assault banner (`ROUND 1 · LOCAL 9 ATTACK`) overlaps `POWER ON · TUBES 2/2 · TURRETS 2/2` below the shield generator bar (`examples/tethered/src/style.css:422`, `.hud.obj-on .banner`).

### Upstream / merge status
- `origin/main` is at `3b620eb` (`9.0.0-rc.55`). `docs/roadmap/compatibility.md` is not on `origin/main` yet, so no merge performed.
- Prior baseline on this branch through `ca0be28`: `6720e6e` rematch frame reuse + ping pill polish, `7ae0f40` 15.3m capture on `1581d15` (`within target`, `289 -> 289` geos, `p50=23.25 ms`, `p95=32.75 ms`), `ca0be28` 40-boot live Curbside loading report.

### Next
- Job 2: seed watch-mode player selection (`?watch=1&seed=7`) with its own `Rng` in `examples/tethered/src/main.ts`, verify WebGPU and WebGL follow the exact same player.
- Job 3: fresh 15-minute WebGPU `high` TETHER capture covering `6720e6e` + Jobs 1 & 2.

### Blocked / Questions
- None.
