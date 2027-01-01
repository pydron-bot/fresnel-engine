# Job 368 — Stepping the Four Arrival Bottlenecks (`feat/arrive-in-steps`)

Based on `origin/feat/post-in-steps` (`f9907d515`). `sharedPipelines.ts`, `shaderBook.ts`, and `phone.json` are untouched. Zero visual or pipeline changes (`compiled in play: 0` on every crossing; `shared: 20`, `builds reused: 175` unchanged on `city → sterling`).

> **Hardware note:** Measured on a desktop Quadro P1000 (`nvidia / pascal`, Chrome 153) — **not** an iPhone.

## 1. Baseline CPU Profile (3 Runs, `city → sterling`, Phone Tier, `4×` CPU Throttle)

| Step / Function | Run 1 (max / calls / total) | Run 2* (max / calls / total) | Run 3 (max / calls / total) | Exact root cause from CPU profile + `[J368-*]` markers |
|---|---:|---:|---:|---|
| `first frames` (`NextPlace` `session.loop.step`) | `301 ms` / `3×` / `472 ms` | `209 ms` / `3×` / `380 ms` | `161 ms` / `3×` / `303 ms` | `frame 0` runs first `onRender` (`72–146 ms`); `frame 1` passed real `performance.now()` after `await pacer.next()`, triggering `maxSubSteps` catch-up ticks (`120–134 ms`). |
| `its pictures, to the GPU` (`GamePipeline.prewarm` → `initTexture`) | `147 ms` / `24×` / `585 ms` | `151 ms` / `29×` / `635 ms` | `138 ms` / `27×` / `589 ms` | Batched up to `256 KB`/slice and called synchronous `copyExternalImageToTexture` (`473–1,050 ms` total in profile) on `OffscreenCanvas 1024×768` (`vehicleGlb.downscaleImage`), `HTMLCanvasElement` (`512×96`, `324×2058`, `512×800`), and `HTMLImageElement 1024×1024` / `512×512`. |
| `what has arrived` (`NextPlace.arrived`) | `127 ms` / `1,119×` / `1,133 ms` | `104 ms` / `1,418×` / `1,173 ms` | `80 ms` / `1,165×` / `1,051 ms` | `CharacterBatch.useModel` re-ran `getObjectByName` (`getObjectByProperty` = `77–109 ms`) and `ClipBank` → `bakeTrack` (`133.7 ms` in run 3) on all 6 character GLBs on every arrival. |
| `shaders: curbside-island-walls` (`BuildPieces` / `recordFrame`) | `121 ms` / `4×` / `281 ms` | `116 ms` / `4×` / `280 ms` | `121 ms` / `4×` / `295 ms` | `buildSteps` ran `buildCode()` + `buildUpdateNodes()` in one slice; `leanWgsl.localizePrivateVars` did `O(N×L)` regex scans (`iet` = `369 ms` tot, `20.6 ms` max); single-root `MeshStandardNodeMaterial` `setup/fragment` (`125.3 ms`) and `generate/fragment` (`83.9 ms`) cannot pause mid-`node.build(b)`. |
| `shaders: curbside-island-signs: its pictures and buffers` | `105 ms` / `1×` / `105 ms` | `108 ms` / `1×` / `108 ms` | `105 ms` / `1×` / `105 ms` | `signMaterial` sampled `signAtlas` (`512×4050`, `~8.3 MB`) inside a `TSL.Fn` closure without `registerPrewarmTextures(mat, atlas)`, uploading synchronously during `recordFrame`. |
| `people` (`game.ts` `CharacterBodies` + `pedModels` + `seedAround`) | `169 ms` / `1×` / `169 ms` | `104 ms` / `1×` / `104 ms` | `122 ms` / `1×` / `122 ms` | Unchunked pedestrian model creation and `crowd.seedAround()` loop. |
| `the sea: its coast` (`curbsideSea.ts`) | `53 ms` / `33×` / `792 ms` | `51 ms` / `33×` / `740 ms` | `134 ms` / `33×` / `844 ms` | `ROWS = 8` rows of coast sampling per yield. |

*\*Run 2 hit the `100 s` solid-mist fallback under profiling overhead; its profile covers the full aborted `sterling` boot.*

## 2. Changes (Longest First, Identical Picture & Pipelines)
1. **`examples/curbside-city/island/islandBuildings.ts`**: registered `atlas` with `registerPrewarmTextures(mat, atlas)` in `signMaterial`, cached `signAtlas(rows)` via `bakeOnce`, and marked `tex.userData.immutable = true`. **Eliminated `shaders: curbside-island-signs: its pictures and buffers` (`105–108 ms → 0 ms`).**
   **On landing (rc.122):** drawn for each town again. Kept, every size of sheet stays in memory for good (about 8 MB each), and the time was in sending it, not in drawing it.
2. **`src/webgpu/game/gamePipeline.ts` + `src/assets/vehicleGlb.ts`**: paced picture uploads run strictly **1 picture per step** (keeping the truthful label `'its pictures, to the GPU'`), skip already-initialized textures at the same `version`, mark `downscaleImage` output textures `immutable = true`, and run `createImageBitmap` on static `HTMLImageElement`, `OffscreenCanvas`, and `immutable` `HTMLCanvasElement` sources (restoring `map.image` and closing the bitmap after `initTexture`). *Verified bit-exact `flipY=false` and `flipY=true` parity between `HTMLCanvasElement` and `ImageBitmap` on the real Quadro P1000.* (A trial `await gpuIdle()` before `initTexture` was reverted after it regressed `OffscreenCanvas 1024×768` from `138 → 227 ms` and added 36 extra yields labeled `after its pictures, to the GPU`.)
   **On landing (rc.122):** small pictures go up together again, a megabyte a turn, and without `createImageBitmap`: section 5 found that it saves nothing, and it holds each picture twice for a moment. One that is on the GPU already is still noted as the new world's own.
3. **`src/assets/characterBatch.ts`**: replaced repeated `getObjectByName()` calls with a single `Map` in both `useModel()` and `ClipBank`, and cached `ClipBank` by `${url}|${kind}|${moreClips ? 1 : 0}` (zero GPU resources shared). **Cut `what has arrived` character bursts from `85/77/75/61/60/45 ms` → `36/35/33/32/29/21 ms` (total `1,173 → 687 ms` in Wave 2).**
4. **`examples/curbside-city/travel/nextPlace.ts`**: passed synthetic `16.67 ms` timestamps (`frameBase + i * (1000 / 60)`) to the 3 `first frames` `session.loop.step()` calls. **Cut `firstFrame 1` from `120–134 ms` → `17 ms` (`first frames` total `303–472 ms` → `199 ms`).**
5. **`src/webgpu/core/leanWgsl.ts`**: replaced `O(N×L)` repeated `new RegExp` scans in `localizePrivateVars()` with a single `O(L)` `Set<string>` identifier scan (byte-for-byte identical WGSL).
6. **`src/webgpu/core/buildPieces.ts`**: added `yield; pointBack(b);` before `b.buildCode()` and before `b.buildUpdateNodes()` so `generate`, `buildCode`, and `buildUpdateNodes` never stack in one slice.
7. **`src/ai/sidewalks.ts` + `examples/curbside-city/game.ts`**: added `seedAroundSteps()`, yielded every 2 pedestrians during `pedModels` setup, and yielded after `CharacterBodies` and `NearPeople` (`people`: `104–169 ms` → dropped off top 12).
8. **`examples/curbside-city/curbsideSea.ts`**: lowered `ROWS` from `8` to `2` for coast sampling.

## 3. Verification & Honest Gap Against the `30 ms` at `4×` Goal

### `city → sterling` (`4×` CPU throttle, Quadro P1000)
- **Baseline (Run 1 / Run 3):** `still 2,483 / 2,633 ms`, `task 215 / 241 ms`, `slice 301 / 161 ms`, `work 21,199 / 20,590 ms`, `ready in 121 / 117 s`, `compiled in play 0`.
- **After (`roundtrip_4x.json`):** `still 433 ms`, `task 238 ms`, `slice 284 ms` (single `what has arrived` spike), `work 18,419 ms`, `ready in 124 s`, `compiled in play 0`, `shared: 20`, `builds reused: 175`.
  - `first frames`: `301 ms` (`472 ms` tot) → **`108 ms`** (`199 ms` tot)
  - `curbside-island-signs: its pictures and buffers`: `105–108 ms` → **`0 ms`**
  - `people`: `104–169 ms` → **dropped off top 12**
  - `sterling → palmera` at `4×` throttle exceeded the `100 s` solid-mist limit on the road (`palmera: town blocks` + `curbside-paving-roads` + `what has arrived` `296 ms`).

### Full 7-Town Verification (`roundtrip_1x.json` unthrottled + `testlake_4x.json` menu at `4×`)
`testlake` has no road link in `LINKS` and is reached via menu. All 8 road legs passed on the road at 60 fps (`17 / 17 ms` frames, `0` errors, `compiled in play: 0`):

| Leg | Still (ms) | Task (ms) | Longest slice (ms) | Work (ms) | Ready in | Compiled in play | Top 3 pieces |
|---|---:|---:|---:|---:|---:|---:|---|
| `city → sterling` | `117` | `56` | `62` | `4,085` | `21 s` | `0` | `62 ms` `what has arrived`, `33 ms` `curbside-island-walls`, `33 ms` `street-enamel` |
| `sterling → palmera` | `367` | `65` | `60` | `6,898` | `29 s` | `0` | `53 ms` `its pictures, to the GPU`, `45 ms` `fe-glb-traffic-dec`, `41 ms` `curbside-island-ground` |
| `palmera → lowkey` | `200` | `35` | `89` | `3,535` | `19 s` | `0` | `86 ms` `what has arrived`, `45 ms` `its pictures, to the GPU`, `32 ms` `curbside-forest-pictures` |
| `lowkey → northridge` | `133` | `45` | `41` | `4,493` | `24 s` | `0` | `41 ms` `what has arrived`, `40 ms` `curbside-paving-roads`, `39 ms` `curbside-island-walls` |
| `northridge → northpass` | `217` | `33` | `210` | `5,414` | `24 s` | `0` | `193 ms` `the lake`, `51 ms` `what has arrived`, `49 ms` `curbside-island-ground` |
| `northpass → northridge` | `133` | `35` | `44` | `4,161` | `23 s` | `0` | `44 ms` `what has arrived`, `36 ms` `its pictures, to the GPU`, `35 ms` `RenderPipeline: what is drawn on the way to it` |
| `northridge → lowkey` | `67` | `44` | `52` | `3,240` | `17 s` | `0` | `52 ms` `what has arrived`, `31 ms` `curbside-paving-roads`, `29 ms` `curbside-forest-pictures` |
| `lowkey → city` | `100` | `40` | `50` | `4,238` | `22 s` | `0` | `50 ms` `what has arrived`, `33 ms` `its pictures, to the GPU`, `28 ms` `MeshStandardNodeMaterial` |
| `city → testlake` (`--menu --throttle=4`) | `20,783` | `179` | `385` | `15,568` | `21 s` | `0` | `385 ms` `grass: mapping lawns & verges`, `161 ms` `curbside-island-walls`, `151 ms` `tree pictures` |

### Memory Check (`--laps=2 --route=city,lowkey,city`, Phone Tier)
- Crossing 2 → 4: `geometries 553 → 553`, `textures 96 → 96`, `mb 124 → 124` (`texturesSize 78.1 → 78.1`, `attributesSize 34.9 → 34.9`), `nodes 1325 → 1325`, `heapMB 91 → 94`, `pipelines 137 → 139`, `0` problems, `compiled in play: 0`.

### Visual & Test Checks
- `1280×720` `city → sterling` bridge shots inspected at full size (normal cars, water, coast, grass, bridge cables).
- WebGPU `copyExternalImageToTexture` pixel parity on Quadro P1000: `ImageBitmap` matches `HTMLCanvasElement` identically on both `flipY=false` (`[255,0,0,255]` / `[0,0,255,255]`) and `flipY=true` (`[0,0,255,255]` / `[255,0,0,255]`).
- `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck` (all 3 tsconfigs): PASS.
- `vitest run tests/arriveInSteps.test.ts tests/gamePipelinePostSteps.test.ts tests/leanWgsl.test.ts tests/curbsideTravel.test.ts tests/curbsideBuildSteps.test.ts tests/apiSurface.test.ts`: **`84/84` PASS**.

### Honest Remaining Gaps (Why `30 ms` at `4×` Was Not Reached)
1. A normal live `city` driving frame itself costs `67–100 ms` at `4×` throttle (`17 ms` unthrottled).
2. `BuildPieces` cannot yield inside a single `MeshStandardNodeMaterial` fragment AST root `node.build(b)` (`curbside-island-walls`, `curbside-island-ground`, `curbside-paving-roads`, `curbside-paving-walks`: `50–104 ms` `setup/fragment` and `49–76 ms` `generate/fragment` at `4×`); rewriting them in `wgslFn` without regenerating `phone.json` would break shader-book hits.
3. Chromium's synchronous `copyExternalImageToTexture` still stalls `51–184 ms` at `4×` on `OffscreenCanvas 1024×768`, `HTMLCanvasElement 324×2058` / `512×800` / `512×96` / `512×4050`, and `HTMLImageElement 1024×1024` even with `ImageBitmap` (`bmp=0.0 ms`, showing Chrome defers rasterization/copy until upload).
4. Unrelated per-town builders surfaced by the round trip: `northridge → northpass` `the lake` (`193 ms` unthrottled) and `testlake` `grass: mapping lawns & verges` (`385 ms` at `4×`).
5. `what has arrived` still had sporadic `50–86 ms` unthrottled (`283–296 ms` at `4×`) spikes from non-character GLB parsing/cloning.
