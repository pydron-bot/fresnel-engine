# Job 277 — three.js r188 Upgrade (`feat/three-188`)

Status: **Ready for owner review (baselines intentionally left unapproved for r188 PMREM/BRDF look approval).**

Branch lineage: started from `ccd7e685c` (`three@0.188.0` initial upgrade), merged `origin/wip/release-113` (`8e416591a`, including `e3d7927f` and `0.118.1` travel/memory fixes) and `origin/feat/lean-shaders` (`1764b3204`, Job 269) with 3 minor conflicts resolved (`package.json`, `package-lock.json`, `src/physics/vehicle.ts`) so Curbside's rewritten `phone.json` shader book matches shipped lean shaders and release 113 cleanly.

## 1. r186 Internals Audit & Workarounds Removed

| Hook / File | Status on r188 | Details |
|---|---|---|
| `src/webgpu/game/worldSlot.ts` — `handOver()` / `initGeometry` wrap | **Removed (fixed upstream)** | `Geometries.initGeometry(geometry)` no longer captures `renderObject`. Switched `_geometryDisposeListeners` → `_tracked` (`Set<WeakRef<BufferGeometry>>` + `FinalizationRegistry`). |
| `src/webgpu/game/worldSlot.ts` — `forgetGroups()` | **Removed (fixed upstream)** | `Bindings._destroyBindings` now untracks destroyed bind groups from `groupData.textures` and deletes `cacheKey` from `_sharedBindGroups`. |
| `src/webgpu/game/worldSlot.ts` & `worldSwap.ts` — interleaved `backend.delete(a.data)` | **Removed (fixed upstream)** | Both `WebGPUAttributeUtils.destroyAttribute` and `WebGLBackend.destroyAttribute` now resolve `backend.getBufferAttribute(attribute)`. |
| `src/webgpu/game/worldSlot.ts` — `watchMaterialReads()` / `forgetMaterials()` | **Kept** | `MaterialNode.getCache` still caches globally in `_propertyCache`. |
| `src/webgpu/core/quietFrames.ts` — `Bindings._update` replacement | **Removed (fixed upstream)** | r188 reuses `_cacheKeyIds` and only calls `.join(',')` inside `if (needsBindingsUpdate === true)`, while adding storage-buffer `generation` and `bindGroupData.textures` tracking (replacing `_update` would have dropped those). |
| `src/webgpu/core/quietFrames.ts` — `UniformsGroup._getBufferForType` | **Removed (fixed upstream)** | r188 caches `_int32View` and `_uint32View` natively. |
| `src/webgpu/core/quietFrames.ts` — `quietRanges`, `keepLightKeys`, `keepObjectKeys` | **Kept** | `UniformsGroup.addUniformUpdateRange` still maintains `_addedIndices`; `LightsNode` and `RenderObject` key caches remain beneficial. |
| `src/webgpu/core/renderer.ts` — `installVertexArrayCleanup` (`vertexArrays.ts`) | **Removed call (fixed upstream)** | `WebGLBackend.releaseBuffer(bufferData)` deletes VAOs via `bufferData.vaoKeys` (`vaoCache` no longer exists). File retained for compatibility with mock tests. |
| `src/experimental/openWaterPro.ts` — `PicturesByTarget` `dispose` listener | **Removed duplicate (fixed upstream)** | r188's `ViewportTextureNode` now attaches `_onReferenceDispose` natively; duplicate listener caused double-dispose on target dispose. Added `delete()` override so `water.dispose()` frees only remaining targets (each freed exactly once). |
| `src/webgpu/core/gpuLeaks.ts` — `PointShadowNode` & `ViewportTextureNode` | **Removed (in `ccd7e685c`)** | Fixed upstream in r188. `CSMShadowNode` per-material UBO patch and `NodeBuilder.getSharedContext()` closure strip remain needed. |
| `src/webgpu/core/attributeUploads.ts` | **Kept** | `Attributes.update` still checks `attribute.usage === DynamicDrawUsage`. |
| `src/webgpu/core/instanceTwins.ts` | **Updated for `ReferenceBufferAttributeNode`** | r188 natively shares `InstancedMesh` builds via `ReferenceAttributeNode` / `ReferenceBufferAttributeNode` whenever geometry attributes + instance buffers ≤ `MAX_VERTEX_BUFFERS` (8). `partsOf()` recognizes `instanceMatrix`, `previousInstanceMatrix`, and `instanceColor` reference nodes without mutating them; `staticTwinState` / `twinShape` reuse remains active. |
| `src/webgpu/core/timing.ts` (`GpuTimer`) | **Updated to `THREE.GPUTimer`** | Fixed `onSample` to receive raw per-section deltas instead of smoothed `this.ms` values. |
| `src/webgpu/game/environmentBake.ts` | **Updated for CubeRenderTarget PMREM** | r187+ replaced the atlas `PMREMGenerator` with native `CubeRenderTarget`s. Uses `_getSourceTarget(true)` + `CubeCamera.update` (step 1) and `_applyPMREM(cubeTarget)` (step 2) so materials retain one stable `CubeTexture` reference. |
| `src/webgpu/core/stableShaders.ts` | **Extended for `getSharedBindGroup`** | r188's `NodeBuilderState.createBindings()` also calls `renderer._bindings.getSharedBindGroup()`, which re-sorts shared uniform groups by `node.id`. Patched once per WebGPU backend to preserve deterministic name order. |
| `src/webgpu/core/flatSwizzles.ts`, `leanWgsl.ts`, `keptPipelines.ts`, `sharedPipelines.ts`, `lateLinks.ts`, `shaderBook.ts`, `dfgGuard.ts` | **Kept** | Verified working on r188 (`dfgGuard` confirmed active inside `main()`; `keptPipelines` test mock updated with `destroyPipeline`/`destroyProgram`). |

## 2. `TempNode` Migration & Exact Version Pins

- Converted all 18 `extends THREE.TempNode` subclasses across 14 files (`distantShading.ts`, `advancedLights.ts`, `gi.ts`, `bloom.ts`, `cameraOptics.ts`, `post.ts`, `ssr.ts`, `volumetric.ts`, `vrs.ts`, `clouds.ts`, `farFog.ts`, `formation.ts`, `froxels.ts`, `broadcastPost.ts`) to `THREE.Node`, and updated `src/webgpu/post/smaaInline.ts` type annotation (`THREE.Node<'vec4'>`). Zero `TempNode` deprecation warnings remain across all games and feature pages.
- Pinned `three` and `@types/three` to `0.188.0` (`peerDependencies.three: ">=0.188.0"`), matching `examples/first-game/project/package.json`, `external/storm-rescue/package.json`, and updated install guides (`docs/start/from-three.md`, `docs/start/get-the-engine.md`, `docs/details/get-the-engine.md`, `docs/guides/inside-three.md`, `docs/reference/import-paths.md`, `docs/WEBGPU_MODULES.md`).

## 3. P1000 Hardware Benchmarks (`nvidia pascal`, `FRESNEL_GPU=1`)

| Target | Pipelines (r186 rc.110 → r186+269 → **r188+269**) | WGSL chars (r186 rc.110 → r186+269 → **r188+269**) | Load | Med / p95 ms | Errors | Warnings |
|---|---|---|---:|---:|---:|---:|
| Curbside City High (WebGPU) | `250 → 222 →` **`205`** (`-18%`) | `4,801,247 → 2,563,729 →` **`1,826,352`** (`-62.0%` vs rc.110, `-28.8%` vs 269) | 19.2 s | 16.9 / 28.8 | 0 | 0 |
| Curbside City Phone (WebGPU) | `162 → 120 →` **`122`** (`-25%`) | `4,266,622 → 1,800,512 →` **`1,316,692`** (`-69.1%` vs rc.110, `-26.9%` vs 269) | 14.4 s | 16.4 / 23.3 | 0 | 0 |
| Curbside City Phone (WebGL 2) | — | — | 12.7 s | 16.4 / 21.9 | 0 | 0 |
| Night Drive (WebGPU) | `21 (blank) →` **`146`** | `165,056 →` **`1,115,915`** | 7.8 s | 28.7 / 55.8 | 0* | 1† |
| Planet (WebGPU) | `24 →` **`23`** | `437,591 →` **`371,673`** (`-15.1%`) | 2.0 s | 16.7 / 21.8 | 0 | 0 |
| Storm Rescue (WebGPU) | `86 →` **`96`** | `948,211 →` **`641,072`** (`-32.4%`) | 0.8 s | 17.9 / 287.5‡ | 0 | 0 |
| Fresnel Bay (WebGPU) | — **`74`** | `651,423 (r188-only) →` **`398,422`** | 4.2 s | 17.0 / 41.8 | 0 | 0 |
| Studio (WebGPU) | — **`13`** | — **`43,289`** | 1.2 s | 16.9 / 31.0 | 0 | 0 |

\* Only `/favicon.ico` 404 from bare static server.
† Pre-existing warning: `Calling [RenderPassEncoder (unlabeled)].Draw with an index count of 0 is unusual.`
‡ First-frame shader finish spike during initial 60-frame window after fast title load (0.8 s).

### Curbside Phone Shader Book (`examples/public/assets/curbside/shaders/phone.json`)

Rewritten on P1000 for r188 and verified with `npm run test:curbside:shaders` (**100% hit rate across all 6 towns**):
- **Size:** `3.5 MB` (`369` shaders, `297` pipes on r186+269) → **`2.66 MB` (`354` shaders, `298` pipes, `1,785` lines, `-24%`)**.
- Per town: `city` `117/117` (`1,339k`), `sterling` `108/108` (`1,129k`), `palmera` `110/110` (`1,217k`), `lowkey` `100/100` (`1,030k`), `northridge` `102/102` (`1,142k`), `northpass` `111/111` (`1,303k`).

### Bundle / Download Sizes (`dist-demo/assets/`)
- `three-core`: `385 KB` raw (`106.17 KB` gzip)
- `three-vendor`: `359 KB` raw (`89.20 KB` gzip)
- `three-webgpu`: `765 KB` raw (`223.31 KB` gzip)
- `curbside`: `1.37 MB` raw (`513.66 KB` gzip)
- `dist/` library build: `44 MB` total (incl. source maps/declarations).

## 4. Feature-Page Sweep (P1000 WebGPU)

- **53 / 54** built feature pages loaded cleanly with **0 errors and 0 `TempNode`/WGSL/WebGPU warnings**.
- `active-ragdoll` logged one `404 (Not Found)` (no shader/runtime error).

## 5. `npm run test:visual -- --backend=both`

50 baseline diffs across both WebGPU and WebGL 2 — **no baselines updated and no thresholds raised**, left for explicit owner review:
- **Zero-change suites (`0.00%`):** `bay-marina`, `bay-moon`, `studio-world-viewport`, plus Curbside `velocity`/`normals`/`roughness` (except `city-high-roughness` `0.89%`, `mean 0.0026`).
- **Expected r188 IBL / BRDF shift (identical on WebGPU & WebGL 2):** `curbside-northridge-high-wet-night` (`26.13% / 26.26%`, `mean 0.0288`), `curbside-city-day` (`3.71%`, `mean 0.0210`), `curbside-city-night` (`7.46%`, `mean 0.0209`), `foliage-tropical-hero` (`9.84% / 9.85%`, `mean 0.0212`), `studio-scene-viewport` (`0.74%`, `mean 0.0115`), `studio-director-take-1.6s` (`0.91%`, `mean 0.0125`), `tether-match-webgl` (`0.32%`, `mean 0.0147`). All inspected diffs show only smoother/brighter sky-tinted reflections from r188's new native `CubeRenderTarget` `PMREMGenerator` and `DFGLUT` multiscattering BRDF.
- **Improvement in `render-lab-plaza` (`4.04%`, `mean 0.0171`):** the dark shadow artifact directly under the red knot sculpture on r186 is gone on r188.

Proof sheets:
- [j277_curbside_and_bay.jpg](../proof/j277/j277_curbside_and_bay.jpg) (`132 KB`)
- [j277_games_and_studio.jpg](../proof/j277/j277_games_and_studio.jpg) (`115 KB`)
- [j277_visual_diffs.jpg](../proof/j277/j277_visual_diffs.jpg)

## 6. Verification Notes & Known Environment Limits

- `npm run typecheck` (all 3 tsconfigs): **PASS (0 errors)**
- `npm run build`, `npm run test:package`, `npm run api`, `npm run docs:sync`: **PASS**
- `npm run build:site` (`vite build` + `build:learn`), `npm run build:storm-rescue`, Curbside standalone build: **PASS**
- `vitest`: all r188-affected tests fixed and passing (`instanceTwins` 41/41, `quietFrames` 5/5, `worldSlot` 9/9, `frameMeter` 4/4, `keptPipelines` 3/3, `openWaterShader` 14/14, `lightingGuard` 13/13, `curbsideInPageSwitch` 8/8, `curbsideSeaHorizon` 10/10, `curbsideSkyOrder` 5/5, `smoothTimeOfDay`, `loadingWork`, `postPasses6210`, `engineReview`, `aiAudioRegressions`, `sessionReport`, `environmentBake`, `stormSeaShader`).
  - Also fixed a pre-existing Node `navigator is not defined` guard in `src/ui/debugDiagnostics.ts:436`.
- Local environment notes (Node v20.20.2 on P1000): `build:docs` and `tests/tethered/landing.test.ts` import `.ts` directly under plain `node` (requires Node 22+ strip-types); 7 CPU-heavy sim tests (`liquids`, `nightTraffic`, `roadsBetween` ×2, `studioPicking`, `studioStand`, `vehicleRules`) exceeded the 5 s default timeout under local CPU speed (and `modelCommand.test.ts` timed out at 120 s under full-suite parallel contention).
