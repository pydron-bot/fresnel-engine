# Dense Geometry Trial on `three@0.186.1` (Job 263)

- **Branch:** `feat/dense-geometry` (from `origin/main` @ `de41734d`, `9.0.0-rc.108`)
- **Three.js version:** `0.186.1` (**unchanged** — upgrade to `r188+` waits for owner approval)
- **GPU tested:** NVIDIA Quadro P1000 (`nvidia pascal`, WebGPU via headless Chromium)
- **Curbside / published `src/webgpu/` changes:** None (isolated under `src/experimental/clusters/`)

## Verdict

**Everything useful on `three.js r186` has been measured; stop here until the owner approves upgrading to `r188+` for `MeshletDrawingPipeline`.**

- `meshoptimizer/clusterizer` (already installed in `devDependencies`, zero new packages) partitions dense geometry cleanly in **7–123 ms** with **~64 B/meshlet** metadata (far lighter than `three-virtual-geometry@0.1.3`'s `1.3–4.1 s` build and `+190–260 MB` heap in Job 59).
- However, on **real Quadro P1000 WebGPU (`three@0.186.1`)**, per-meshlet culling **without** GPU-driven cluster LOD or `multiDrawIndexedIndirectCount` **does not come close to the ≥ 20% GPU-time win bar**:
  - `r186`'s `geometry.indirect` array-of-offsets loop emits **11,128 separate CPU `drawIndexedIndirect` calls** for `8 × 131k`-tri statues and runs **+52.4% slower** (`6.4 ms` vs `4.2 ms` p50) despite culling **42.0%** of triangles.
  - CPU-compacting visible indices into a single `drawIndexed` call saves only **`-4.8%`** (`4.0 ms` vs `4.2 ms` p50) at `1.05M` tris on a standard PBR shader, *before* paying per-frame index upload when the camera moves.
- Combined with Job 59 (`feat/dense-lab` @ `9d48c5482`), which already proved `three-virtual-geometry@0.1.3` breaks shadow rendering under `r186` `WebGPURenderer` (`60/60` `PerspectiveCamera` draws bound `shadowGeometry`), the remaining path to a shippable ≥ 20% win is **`MeshletDrawingPipeline` in `three.js r188+`** (native GPU-driven cluster DAG LOD + Hi-Z cluster occlusion).

![Meshlet partition and frustum + backface-cone culling check on Quadro P1000](../proof/j263/j263_meshlet_cull_check.jpg)

*Side-by-side capture (`j263_meshlet_cull_check.jpg`, `91 KB`, `0` console errors, `nvidia pascal` WebGPU): full meshlets (`48,128` tris, `503` clusters) on the left vs frustum + normal-cone culled clusters (`22,911` tris kept — **52.4% culled**; cliff `340 → 117`, statue `163 → 123`) viewed from outside the orange `CameraHelper` frustum on the right. Zero holes inside the frustum.*

---

## 1. Prior Trial Recap (Job 59 — `three-virtual-geometry@0.1.3`)

Recorded in `feat/dense-lab:docs/benchmarks/DENSE_SCENERY_REPORT.md` (`9d48c5482`):
- **Speed:** `-33.6%` to `-46.7%` GPU time at `1280×720` (`-18.7%` to `-31.6%` at `1920×1080`) because hierarchical cluster LOD cut drawn triangles **85–95%** (`6.38M → 292k–524k` tris on `forest`).
- **Why rejected on r186:**
  1. **Shadow/camera geometry swap bug:** `onBeforeShadow` swaps `vm.geometry = shadowGeometry`; on `three@0.186.1` `WebGPURenderer`, `onBeforeRender(OrthographicCamera)` clears `drawingShadow` without restoring camera geometry, leaving `60/60` `PerspectiveCamera` draws rendering shadow-frustum clusters (vanishing cliffs, ghosted statues, torn forest trunks).
  2. **Silent `maxStorageBufferBindingSize` overflow** above `~11.18M` tris (`cameraIndex` exceeds WebGPU's default `128 MiB` binding limit).
  3. **`overrideMaterial` passes strip `positionNode`** (`topdown.ts:194`, `volumetric.ts:109`, `post.ts:967`).
  4. **Build/memory cost:** `1.3–4.1 s` build time and `+190–260 MB` JS heap.

---

## 2. New `r186` Trial — `meshoptimizer/clusterizer` + `drawIndexedIndirect`

Module: **`src/experimental/clusters/meshletBuilder.ts`** (`tests/meshletBuilder.test.ts` — `3/3` passing, including per-triangle closed-sphere cone-cull soundness check).
Parameters: `maxVertices = 64`, `maxTriangles = 124`, `coneWeight = 0.25`.

### CPU Build & Culling Rates (Node 20, single-threaded)

| Mesh | Tris | Meshlets | Avg tris | Metadata | Build ms | Cull ms | Frustum culled | Cone culled | Kept |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `cliff 64×64` | `8,192` | `86` | `95.3` | `5.4 KB` | `12.4` | `0.184` | `20` (`23.3%`) | `0` (`0.0%`) | `76.8%` |
| `cliff 128×128` | `32,768` | `339` | `96.7` | `21.2 KB` | `28.3` | `1.179` | `98` (`28.9%`) | `26` (`7.7%`) | `63.5%` |
| `cliff 256×256` | `131,072` | `1,357` | `96.6` | `84.8 KB` | `123.4` | `0.966` | `443` (`32.6%`) | `245` (`18.1%`) | **`49.3%`** |
| `statue 128×32` | `8,192` | `87` | `94.2` | `5.4 KB` | `7.0` | `0.154` | `0` (`0.0%`) | `9` (`10.3%`) | `89.6%` |
| `statue 256×64` | `32,768` | `349` | `93.9` | `21.8 KB` | `28.8` | `0.034` | `0` (`0.0%`) | `115` (`33.0%`) | `67.0%` |
| `statue 512×128` | `131,072` | `1,391` | `94.2` | `86.9 KB` | `117.5` | `0.130` | `0` (`0.0%`) | `590` (`42.4%`) | **`57.6%`** |

### Quadro P1000 WebGPU Render Cost (`8 × 131,072`-tri statues = `1,048,576` tris, `1280×720`)

Warmup: 20 frames; measured: 60 frames with `device.queue.onSubmittedWorkDone()`, `0` console/validation errors.

| Mode | Kept tris | Draws / Indirect ops | CPU cull ms | p50 ms | p95 ms | vs `regular` |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `regular` (`drawIndexed`) | `1,048,576` (`100%`) | `8` | `0.0` | **`4.2`** | **`5.8`** | baseline |
| `indirect_all` (`geometry.indirect` array) | `1,048,576` (`100%`) | `11,128` | `2.0` | `6.7` | `10.2` | **`+59.5%` slower** |
| `indirect_culled` (`indexCount = 0` for culled) | `608,202` (`58.0%`) | `11,128` | `1.8` | `6.4` | `10.6` | **`+52.4%` slower** |
| `compacted` (CPU-compacted visible indices) | `608,202` (`58.0%`) | `8` | `1.4` | `4.0` | `5.6` | **`-4.8%`** (excl. upload) |

*Why `indirect_culled` loses on `r186`:* `three.webgpu.js:89117` loops over `indirectOffsets` in JS calling `passEncoderGPU.drawIndexedIndirect(buffer, indirectOffsets[i])` once per cluster. Without standard `drawIndexedIndirectCount` (the P1000 Chromium adapter advertises `chromium-experimental-multi-draw-indirect`, `indirect-first-instance`, `timestamp-query`, and `subgroups`, not a standard count-buffer draw), 11,128 CPU command encodings drown the GPU savings from culling 440k triangles.

### What `three@0.186.1` Actually Exposes
- **`WebGPUBackend`:** `geometry.indirect` (`IndirectStorageBufferAttribute`) + `geometry.indirectOffset` (single offset or `number[]`), dispatched via `passEncoderGPU.drawIndexedIndirect` (`node_modules/three/build/three.webgpu.js:32245,89117`).
- **`WebGLBackend`:** `WEBGL_multi_draw` (`multiDrawElementsWEBGL` at `node_modules/three/build/three.webgpu.js:73429`) via `_multiDrawStarts` / `_multiDrawCounts` / `_multiDrawCount` (used by `BatchedMesh`).
- **Missing in `r186`:** `MeshletDrawingPipeline` (added experimentally in `r187`, PR #35191), reliable `renderer.backend.pipelines?.size`, and safe geometry swapping across `onBeforeShadow` / `onBeforeRender`.

---

## 3. `three@0.186.1` Internal Hooks to Re-Check During `r186 → r188` Upgrade

Every private Three.js field Fresnel currently touches (from `docs/roadmap/production-plan.md`):

| File | Private `three@0.186.1` internals touched |
| --- | --- |
| `src/webgpu/core/compileAhead.ts` | `_renderObjectDirect`, `_currentRenderContext`, `_objects.get`, `_nodes.{updateBefore,updateForRender,updateAfter}`, `_geometries.updateForRender`, `_pipelines.getForRender` |
| `src/webgpu/core/firstDraws.ts` | `_renderObjectDirect`, `_currentRenderContext`, `_objects.get`, `_nodes.updateBefore`, `_pipelines.{get,isReady}` |
| `src/webgpu/core/instanceTwins.ts` | `_attributes.delete`, `_geometries.attributeCall`, `_nodes`, `getCacheKey`, `updateAfterNodes`, `_matrixUniform`, `_flipYUniform`, `_texture`, `_attribute`, `_buffer` |
| `src/webgpu/core/shaderCache.ts` | `_nodes.getForRender` |
| `src/webgpu/game/gamePipeline.ts` | `_renderObjectDirect`, `_currentRenderContext`, `_objects.get`, `_nodes.{nodeFrame.update,updateBefore,updateForRender,updateAfter}`, `_geometries.updateForRender`, `_pipelines.getForRender` |
| `src/webgpu/post/{topdown,volumetric,post}.ts` | `overrideMaterial` (`topdown.ts:194`, `volumetric.ts:109`, `post.ts:967`) — strips custom `positionNode` unless cluster passes respect material vertex displacement |

---

## 4. What Waits for `three.js r188` (and Owner Approval)

1. **Upgrade `three` `0.186.1 → 0.188+`** in its own release commit, verifying all 6 files in Section 3 plus full unit tests and visual regression comparisons.
2. **Test `MeshletDrawingPipeline`** in Render Lab's `denseScenery.ts` (`forest` + `cliffs`) against `regular` and Fresnel `occlusion.ts` on both a quiet Quadro P1000 and an RTX 5070 Laptop GPU — checking shadows, `wao.bake`, `volumetric.ts`, build time, heap, and Curbside High regressions.
3. **Decide foliage clustering separately** (per `threejs-nanites` findings in `production-plan.md`): card-halving + widening for mid-range leaves, keeping impostor cards for distance.
4. **Offline cluster pre-bake** in `scripts/asset-pipeline.ts` (`npm run asset:pack`) *only* if step 2 passes the ≥ 20% GPU-time bar with zero visual defects.
5. **Do NOT use `chromium-experimental-multi-draw-indirect`** in shipped builds — wait for standardized WebGPU or Three.js's built-in fallback.

---

## 5. Job 323 — Real CC0 Poly Haven Scans & Fair Normal-Mapped Comparison (`feat/dense-r188`)

Replaced the procedural folded-strata canyon rocks with **three real CC0 1.0 Poly Haven photogrammetry scans** (`examples/public/assets/dense-scenery/`, **`10.71 MB` total on disk / `10.88 MB` HTTP**, loaded **only** on `examples/features/dense-scenery/`, credited in `ASSETS_CREDITS.md`):
- `namaqualand_cliff_01` (`176,938` source tris) — Jenelle van Heerden & Rico Cilliers
- `namaqualand_boulders_01` (`76,590` source tris) — Greg Zaal & Jenelle van Heerden
- `rock_face_01` (`20,174` source tris) — Dario Barresi

**Fair comparison setup (`examples/features/dense-scenery/scans.ts`):**
- **Meshlets + HZB / DAG (`5.11M` full source scan tris):** instanced across the winding gorge with `DoubleSide` (photogrammetry open backs) and a clean world-XZ sandy desert ground shader matched to Namaqualand's palette (zero stretched atlas seams).
- **Regular baseline (`403k` tris):** the **exact same three scans** simplified via `three/examples/jsm/libs/meshopt_simplifier.module.js` (`simplifyWithAttributes`, preserving UV seams & normals) **WITH their exact baked `1k` albedo, OpenGL `+Y` normal, and ARM roughness/AO maps**.

### Quadro P1000 Measurements (Chrome 153, Linux Vulkan — `0` errors across all 10 runs)

| Mode / View | Full source | Drawn tris | Clusters | Build ms | Frame med / p95 | Errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `Regular` (reduced + normal map) · Ground | `5.11M` | `920,905` (incl. terrain+shadow) | — | `96.9` | `16.7 / 16.8 ms` | `0` |
| **`Meshlets + HZB` · Ground** | `5.11M` | **`406,848` (`-92.0%`)** | `6,357` | `96.7` | **`16.6 / 16.8 ms`** | `0` |
| `Regular` (reduced + normal map) · Close-up | `5.11M` | `920,905` | — | `96.1` | `16.7 / 16.8 ms` | `0` |
| **`Meshlets + HZB` · Close-up** | `5.11M` | **`178,240` (`-96.5%`)** | `2,785` | `96.0` | **`16.7 / 16.8 ms`** | `0` |
| `Regular` (reduced + normal map) · Overhead | `5.11M` | `920,905` | — | `98.3` | `16.7 / 16.8 ms` | `0` |
| **`Meshlets + HZB` · Overhead** | `5.11M` | **`455,936` (`-91.1%`)** | `7,124` | `98.3` | **`16.7 / 16.8 ms`** | `0` |
| `Meshlets (DAG)` · Ground | `5.11M` | **`332,736` (`-93.5%`)** | `5,199` | `97.6` | `16.7 / 16.8 ms` | `0` |
| Phone WebGPU (reduced scans) · Ground | `258k` | `503,977` | — | `24.7` | `16.7 / 16.8 ms` | `0` |
| High WebGL 2 (reduced scans) · Ground | `5.11M` | `920,905` | — | `97.4` | `16.7 / 16.8 ms` | `0` |

### Proof Sheets (visually inspected)
- [`j323_scans_regular_above_meshlets.jpg`](../proof/j323/j323_scans_regular_above_meshlets.jpg) (`127 KB`, `0` errors) — Regular reduced + baked normal map (top) vs Full-density Meshlets + HZB (bottom), across Ground, Close-up, and Overhead.
- [`j323_scans_overview.jpg`](../proof/j323/j323_scans_overview.jpg) (`87 KB`, `0` errors) — Cluster colors, DAG, Phone WebGPU, and High WebGL 2 parity.

### Honest Result
- **With baked normal maps on the reduced twins, the visual difference between `403k` reduced scans and `5.11M` full-density scans is genuinely small** at ground, overhead, and even most close-up angles (minor silhouette crispness gains appear along close-up edges and overhangs).
- **The practical win of `MeshletDrawingPipeline` here is workflow & triangle efficiency:** zero offline LOD authoring while drawing **`178k–456k` tris (`-91% to -96.5%`)** vs `921k` regular+terrain+shadows, holding a flat `60 fps` (`16.7 ms`) on the P1000.
- *(Note: `Phone · WebGPU` shows one open-back edge where a photogrammetry cliff shell meets the curved canyon floor. `dense-scenery` does not carry `unlisted: true` on this branch; drop `unlisted: true` in `wip/release-118` once merged.)*
