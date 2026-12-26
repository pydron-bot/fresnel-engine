# Dense Scenery Trial Report (`three-virtual-geometry@0.1.3` in Render Lab)

- **Branch:** `feat/dense-lab` (branched from `origin/wip/dense-lab` @ `e5f5c9ab`; `origin/main` @ `975eec91` did not yet include the 4-project table)
- **GPU tested:** NVIDIA Quadro P1000 (Vulkan / WebGPU via headless Chromium; RTX 5070 Laptop follow-up pending via URL switches below)
- **Engine / Three.js:** Fresnel `9.0.0-rc.76`, `three` `^0.186.1` (unchanged), `three-virtual-geometry` exact `0.1.3` (`devDependencies` only)
- **Curbside changes:** None
- **Published `src/` / `dist/` changes:** None

## Verdict

**DO NOT adopt `three-virtual-geometry@0.1.3` on Three.js r186 `WebGPURenderer` yet.**

Raw triangle throughput is impressive (`-31%` to `-47%` GPU time at `1280×720`, and `flight` p99 frame times drop `4–10×`), and `depth`, `normals`, and `velocity` match regular `InstancedMesh` cleanly with zero `three-virtual-geometry` WebGPU validation errors. However, it **fails the Job 59 visual-correctness bar** (Item 6) and hits three integration defects that require fixes inside the package or an upgrade to Three.js's built-in `MeshletDrawingPipeline` (plan step 2):

1. **Blocking visual bug — shadow/camera geometry swap (`dist/index.js:2189-2199`):** With shadows enabled (`soft (PCF)`, with or without CSM), `onBeforeShadow` swaps `vm.geometry = shadowGeometry` and `blendPart.geometry = shadowBlendGeometry`. On Three.js `r186` `WebGPURenderer`, `onBeforeRender(OrthographicCamera)` clears `drawingShadow` without restoring camera geometry, leaving the main `PerspectiveCamera` pass drawing shadow-frustum clusters (`60/60` calls entered `PerspectiveCamera` `onBeforeRender` with `shadowGeometry` and `shadowBlendGeometry` bound). Result: entire 119k-tri cliff monoliths disappear, 131k-tri statues become half-transparent/ghosted, and forest trunks show torn rectangular holes and vertical pale-blue sky bars. Turning shadows off (`shadows=off`) or viewing `normals` makes every scene 100% solid. Even a host-side `onBeforeRender` guard in `denseScenery.ts` only reduced the failure intermittently (`fixed_cliffs_tvg_on_ground.png` was solid, `fixed_cliffs_tvg_off_ground.png` and `fixed_forest_tvg_on/off_ground.png` still tore) because `WebGPURenderer` reads/caches geometry before `onBeforeRender` finishes taking effect.
2. **Silent `maxStorageBufferBindingSize` limit failure above ~11.18M triangles:** `cameraIndex` allocates `maxTriangles × 12` bytes. Passing `maxTriangles: 12_000_000` (`144,000,000` B) exceeded WebGPU's default `128 MiB` (`134,217,728` B) binding limit without triggering `checkDeviceLimits()` (which checks `pool.maxBytes` only). Capping at `maxTriangles: 9_000_000` (`108` MB) stays within default `WebGPURenderer` limits with zero engine changes.
3. **`overrideMaterial` passes strip `positionNode`:**
   - `src/webgpu/post/post.ts:922` (`depthOnly` pre-pass) is used only on `Phone`/`Low`, where `three-virtual-geometry` is never loaded. On `High`/`Ultra`, `needNormal = true`, so `prePass` renders each mesh with its own `positionNode` + `normalNode` and works cleanly.
   - `src/webgpu/post/topdown.ts:190` (`wao.bake` `depthOnly`) and `src/webgpu/post/volumetric.ts:109` (`overrideMaterial = this.depthOnly`) strip `VirtualMesh.material.positionNode`, and `autoUpdateFor` (`dist/index.js:2875`) skips only `isShadowPassMaterial`. Use `?denseHideWao=1` to exclude `denseScenery.group` from `wao.bake`. On `Ultra` (`volumetric: true`), `volumetric.ts` ran with zero TVG errors, though god-ray occlusion sees only the placeholder geometry.
4. **Build cost, memory, and `1080p` margin:** Cluster builds took `1.04–1.65 s` (`forest`) and `2.77–4.58 s` (`cliffs`), JS heap grew `+190–260 MB` (`150–202 MB` → `347–441 MB`), and on the post-guard Trial 1 run, `1920×1080` `ground` savings sat just under the `20%` bar (`forest`: `-19.8%` / `-16.4%`; `cliffs`: `-18.7%` / `-12.6%`) — though the host was busy (`loadavg 8.48–16.77`).

## 1. Package Audit & Isolation

- Inspected `three-virtual-geometry@0.1.3` tarball before installing: MIT license, **0** install lifecycle scripts, sole runtime dependency `meshoptimizer@^1.3.0`, `peerDependencies: { three: ">=0.180.0" }`, `fetch()` used only inside the `.vgeo` binary loader (`dist/index.js:1004`), zero telemetry or remote requests.
- Installed via `npm install --save-dev --save-exact --ignore-scripts --no-audit --no-fund three-virtual-geometry@0.1.3`. `package.json` `dependencies` remains absent; `three` remains `^0.186.1`.
- Library build (`vite build --config vite.lib.config.ts`) verified clean:
  - `grep -rln "three-virtual-geometry" dist/` → **none**
  - `grep -rln --exclude='*.map' "meshoptimizer" dist/` → **none** (only a pre-existing source-map comment from `src/experimental/imports/buildModel.ts`)
- Render Lab build (`vite build`, minified, `examples/render-lab/exhibits/denseScenery.ts`):
  - Lazy dynamic chunk: `assets/dist-C9WvwR3m.js` — **`240,596` B (`234.96` kB) raw**, **`86,171` B (`84.15` kB) gzip** (Vite reported `86.89` kB gzip).
  - Core chunks: `renderLab-*.js` (`1,024.44` kB raw / `413.46` kB gzip), `three.tsl-*.js` (`992.60` kB raw / `274.36` kB gzip).
- Runtime isolation verified on Quadro P1000:
  - `Phone` WebGPU (`?preset=Phone&backend=webgpu&denseScene=rocks&denseMode=tvg`): `chunkLoaded: false`, `tvgChunks: []`, `err: 0`, `warn: 0`.
  - `High` WebGL 2 (`?preset=High&backend=webgl&denseScene=rocks&denseMode=tvg`): `chunkLoaded: false`, `tvgChunks: []`, `err: 0`, `warn: 0` (`33 fps`; note WebGL 2 `gpuTotalMs` reported `30501.36` due to an unreliable `EXT_disjoint_timer_query_webgl2` reading).

## 2. Step 1 Feasibility Probe (`rocks`, `320 × 20,480` = `6,553,600` tris)

All rock, trunk, cliff, and statue geometries are 100% procedural (commercial-safe, **not** Stanford Lucy):
- `rocks`: `320 × IcosahedronGeometry(1, 31)` (`20,480` tris each = **`6,553,600` tris**). *(Note: Three.js `PolyhedronGeometry` subdivides edges by `detail + 1`, so `detail = 5` yields only `720` tris; `detail = 31` yields `20,480`.)*
- `forest`: `380 ×` gnarled `CylinderGeometry(0.18, 0.52, 11.5, 48, 84)` (`8,160` tris = `3,100,800`) + `160 ×` boulders (`20,480` tris = `3,276,800`) = **`6,377,600` tris**. Leaves deferred to plan step 4; original `forest.group` hidden.
- `cliffs`: `18 ×` eroded cliff monoliths `CylinderGeometry(9.0, 14.5, 22.0, 220, 270)` (`119,240` tris = `2,146,320`) + `12 ×` sculpted twisted monolith statues `TorusKnotGeometry(2.6, 0.72, 512, 128, 2, 3)` (`131,072` tris = `1,572,864`) + `220 ×` boulders (`20,480` tris = `4,505,600`) = **`8,224,784` tris**.

Probe results (`1280×720`, `loadavg 11.29`):

| Case | `chunkLoaded` | `tvgChunks` | TVG errors / warns | `vg.drawnTriangles` / `shadowTriangles` | Notes |
| --- | --- | --- | --- | --- | --- |
| `baseline_high` (no `denseScene`) | `n/a` | `0` | `0 / 0` *(8 uniq terrain)* | — | Pre-existing 17-sampler terrain bug (`135` err msgs) |
| `rocks_regular` | `false` | `0` | `0 / 0` *(11 uniq terrain)* | — | Reference `final`, `normals`, `depth`, `velocity`, `world occlusion` |
| `rocks_tvg_wao_on` | `true` | `1` (`dist-C9WvwR3m.js`) | `0 / 0` *(10 uniq terrain)* | `805,487` / `176,447` | Clean, `ovf: false`, `capacityUse: 8.95%`, `build: 970.6 ms` |
| `rocks_tvg_wao_hide` | `true` | `1` (`dist-C9WvwR3m.js`) | `0 / 0` *(11 uniq terrain)* | `805,487` / `176,447` | `normals`, `depth`, `velocity` match `regular`; resize `1024×600→1280×720` & `High→Phone→High` clean |
| `rocks_ultra_tvg` | `true` | `1` (`dist-C9WvwR3m.js`) | `0 / 0` *(10 uniq terrain)* | `805,529` / `176,447` | `Ultra` (`volumetric: true`) runs cleanly; `build: 801.8 ms` |
| `rocks_phone_iso` | `false` | `0` | `0 / 0` | — | Total errors: **`0`** |
| `rocks_webgl_iso` | `false` | `0` | `0 / 0` | — | Total errors: **`0`** |

- **Pre-existing Render Lab bug (NOT caused by TVG):** On `origin/wip/dense-lab` (`e5f5c9ab`), `renderPipeline_terrain (quadtree LOD)_39` (and `renderPipeline_terrain_49` on `classic`) fails on WebGPU `High`/`Ultra` with:
  `Uncaptured WebGPU GPUValidationError: The number of samplers (17) in the Fragment stage exceeds the maximum per-stage limit (16).`
  This leaves distant terrain unrendered and emits `135–283` Dawn validation errors per page load (`Phone` WebGPU and `High` WebGL 2 are clean). During benchmarking below, the harness hid `world.quadtreeTerrain.mesh` and `world.terrain` after boot (neither draws anyway on failing `High`) to stop per-frame validation stalls without editing `src/`.
- **Lost graphics device (`device.destroy()`):** Triggers Render Lab's `#td-boot-err` fatal banner cleanly (`WebGPU device lost (destroyed): Device was destroyed.`), with expected `AbortError` from pending `mapAsync` query buffers. Render Lab does not implement automatic device recovery.
- **Note on `renderer.info.render.triangles`:** Reports allocated placeholder capacity (`62M–263M` tris) for `VirtualMesh` indirect draws; `vg.readStats(renderer)` reports true GPU-selected counts.

![Probe pass comparison](j59_proof/j59_probe_passes.webp)

## 3. Root-Cause Proof of the Shadow-Pass Geometry Swap Bug

Same-page A/B trace on `cliffs` (`denseMode=tvg`, `tvgOcc=off`, `denseHideWao=1`, `High`, WebGPU):
- `onBeforeRender(PerspectiveCamera, mrt: true)` (`prePass`) entered with `wasShadow: false, isShadowGeo: false`.
- `onBeforeShadow(OrthographicCamera)` set `drawingShadow = true, geometry = shadowGeometry`.
- `onBeforeRender(OrthographicCamera, mrt: false)` cleared `drawingShadow = false` while leaving `geometry = shadowGeometry`.
- `onBeforeRender(PerspectiveCamera, mrt: false)` (`main`) entered with `wasShadow: false, isShadowGeo: true`.
- Across 20 frames (3 meshes = 60 calls), our diagnostic counter recorded **`{ vmShadowTrue: 0, vmGeoWrong: 60, bpGeoWrong: 60 }`** — every single `PerspectiveCamera` draw entered with `shadowGeometry` and `shadowBlendGeometry` bound.
- Visual result: `ab_before.png` (f=20) happened to look solid, `ab_before_plus20.png` (f=40) tore apart (cliff vanished, statue ghosted), and `ab_after_wrap.png` (f=60, after guard) was solid. However, in the full Trial 1 post-guard run, `fixed_cliffs_tvg_off_ground.png` and `fixed_forest_tvg_on/off_ground.png` still showed torn geometry/sky bars because `WebGPURenderer` r186 does not guarantee geometry rebinding inside `onBeforeRender` takes effect on the same draw.
- Hiding `vm.blendPart` alone (`diag2_vm_and_hide_blend.png`) also produced the exact torn cliff/statue ribbon (`119M` vs `237M` placeholder tris), showing `blendPart` carries ~80% of the visible cliff/statue clusters in that view.

![Shadow swap bug proof](j59_proof/j59_shadow_swap_bug.webp)

![Forest holes and flight comparison](j59_proof/j59_forest_and_flight.webp)

## 4. Interleaved Benchmark Numbers (Quadro P1000, Built & Minified)

> **Important caveats:**
> - **Host was NOT quiet:** `loadavg` was `13.86 → 4.07` (`bench_report.json`, pre-guard) and `8.48 → 16.77` (`bench_fixed.json`, post-guard) due to concurrent processes on the machine.
> - **Single trial only (Trial 1 pre-fix + Trial 1 post-guard, 32 benchmark runs + 13 probe/diag runs = 45 total).** Stopped before Trials 2–3 once the candidate failed Item 6 (`shadows` geometry swap bug) even with a host-side guard, matching the Job 59 stop rule.
> - `gpuP50` uses `GpuTimer.onSample` (`s` = completed resolves during the 48/72-frame window; several runs had `s = 1–2` because of `resolveTimestampsAsync` latency under high host load, so wall-clock `p50/p95/p99` are reported alongside).
> - `vg.occlusion.auto = false` fixed per run (`tvg_on`: `enabled = true`, `tvg_off`: `enabled = false`).

### Post-guard Trial 1 (`bench_fixed.json`, `loadavg 8.48 → 16.77`)

| Scene / Size | Mode | `ground` GPU ms (p50/p95/p99 frame ms, cpu ms) | `overhead` GPU ms (p50 ms) | `flight` GPU ms (p50/p95/p99 ms) | `vgDrawn` / full (`shd`, `occ`) | Build ms | Heap MB |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `forest` `1280×720` | `regular` | `51.59` (`36.7 / 51.8 / 98.3`, `35.6`) | `34.31` (`24.0`) | `46.99` (`41.6 / 147.0 / 2077.0`) | `6.38M` | `0` | `159.3` |
| `forest` `1280×720` | `occlusion` | `46.46` (`33.7 / 69.4 / 166.2`, `27.9`) | `46.24` (`33.0`) | `45.90` (`26.5 / 125.0 / 1059.5`) | `6.38M` (`5` hid) | `0` | `159.3` |
| `forest` `1280×720` | `tvg_on` | `25.96` (`23.3 / 81.3 / 240.7`, `27.1`) | **`18.08`** (`27.4`) | `21.29` (`29.8 / 73.3 / 170.0`) | `291,756` (`67,208`, `0`) | `1,307.5` | `347.1` |
| `forest` `1280×720` | `tvg_off` | **`24.75`** (`19.1 / 46.5 / 57.7`, `50.1`) | `48.51` (`22.7`) | **`18.98`** (`22.7 / 80.7 / 423.5`) | `291,756` (`67,208`, `0`) | `1,397.1` | `347.1` |
| `forest` `1920×1080` | `regular` | `68.31` (`45.6 / 115.8 / 260.9`, `49.0`) | `51.63` (`24.1`) | `65.26` (`51.8 / 196.7 / 2731.0`) | `6.38M` | `0` | `159.3` |
| `forest` `1920×1080` | `occlusion` | `63.38` (`25.8 / 97.7 / 402.2`, `58.8`) | `50.31` (`24.2`) | `64.74` (`36.6 / 191.8 / 2670.6`) | `6.38M` (`8` hid) | `0` | `149.7` |
| `forest` `1920×1080` | `tvg_on` | **`50.80`** (`39.1 / 79.4 / 100.7`, `36.0`) | `39.47` (`34.9`) | **`39.79`** (`33.0 / 130.4 / 990.0`) | `524,441` (`122,829`, `0`) | `1,206.7` | `368.1` |
| `forest` `1920×1080` | `tvg_off` | `52.98` (`42.4 / 123.4 / 143.7`, `13.7`) | **`38.61`** (`35.9`) | `43.22` (`32.3 / 91.2 / 1180.0`) | `524,441` (`122,829`, `0`) | `1,637.9` | `414.8` |
| `cliffs` `1280×720` | `regular` | `53.68` (`43.9 / 99.8 / 246.8`, `68.9`) | `45.13` (`31.8`) | `56.19` (`60.0 / 195.6 / 1783.0`) | `8.22M` | `0` | `179.3` |
| `cliffs` `1280×720` | `occlusion` | `56.68` (`35.9 / 97.5 / 137.5`, `46.1`) | `74.15` (`23.3`) | `51.35` (`51.5 / 197.1 / 2025.7`) | `8.22M` (`410` hid) | `0` | `202.2` |
| `cliffs` `1280×720` | `tvg_on` | `36.86` (`30.3 / 66.1 / 146.5`, `50.1`) | **`23.81`** (`34.6`) | **`30.49`** (`31.2 / 144.8 / 403.3`) | `699,179` (`222,122`, `0`) | `3,457.8` | `391.0` |
| `cliffs` `1280×720` | `tvg_off` | **`35.62`** (`29.9 / 52.4 / 61.3`, `39.2`) | `27.81` (`25.2`) | `30.97` (`35.8 / 88.2 / 323.7`) | `699,179` (`222,122`, `0`) | `4,579.9` | `440.6` |
| `cliffs` `1920×1080` | `regular` | `78.30` (`34.8 / 119.0 / 139.6`, `46.6`) | `67.10` (`32.9`) | `82.48` (`72.2 / 301.0 / 3031.8`) | `8.22M` | `0` | `159.3` |
| `cliffs` `1920×1080` | `occlusion` | `81.90` (`54.9 / 78.7 / 125.1`, `48.7`) | `85.42` (`39.2`) | `85.22` (`70.7 / 277.8 / 2816.8`) | `8.22M` (`387` hid) | `0` | `159.3` |
| `cliffs` `1920×1080` | `tvg_on` | **`63.70`** (`56.9 / 124.0 / 160.6`, `67.0`) | `54.47` (`40.9`) | **`52.30`** (`49.1 / 164.0 / 1369.3`) | `1,116,064` (`351,357`, `0`) | `4,123.1` | `391.0` |
| `cliffs` `1920×1080` | `tvg_off` | `68.45` (`55.2 / 110.2 / 173.3`, `55.7`) | **`45.90`** (`34.0`) | `58.18` (`50.8 / 153.4 / 1415.6`) | `1,116,064` (`351,357`, `0`) | `3,541.1` | `391.0` |

### Delta vs best of `regular` / `occlusion` (post-guard Trial 1)

| Scene / Size | Best TVG `ground` | Best TVG `overhead` | Best TVG `flight` | Meets `≥ 20%` bar? |
| --- | --- | --- | --- | --- |
| `forest` `1280×720` | **`-46.7%`** (`24.75` vs `46.46`) | **`-47.3%`** (`18.08` vs `34.31`) | **`-58.6%`** (`18.98` vs `45.90`) | Speed yes; **visual FAIL** |
| `forest` `1920×1080` | **`-19.8%`** (`50.80` vs `63.38`) | **`-23.3%`** (`38.61` vs `50.31`) | **`-38.5%`** (`39.79` vs `64.74`) | Borderline on `ground`; **visual FAIL** |
| `cliffs` `1280×720` | **`-33.6%`** (`35.62` vs `53.68`) | **`-47.2%`** (`23.81` vs `45.13`) | **`-40.6%`** (`30.49` vs `51.35`) | Speed yes; **visual FAIL** |
| `cliffs` `1920×1080` | **`-18.7%`** (`63.70` vs `78.30`) | **`-31.6%`** (`45.90` vs `67.10`) | **`-36.6%`** (`52.30` vs `82.48`) | Borderline on `ground`; **visual FAIL** |

### Pre-guard Trial 1 (`bench_report.json`, `loadavg 13.86 → 4.07`, summary for reference)

- `forest` `1280×720`: `regular` `51.78 / 34.07 / 47.09 ms`, `occlusion` `46.07 / 38.07 / 36.25 ms`, `tvg_on` `26.20 / 19.95 / 21.18 ms`, `tvg_off` `24.43 / 19.93 / 20.67 ms`.
- `forest` `1920×1080`: `regular` `75.95 / 51.74 / 68.95 ms`, `occlusion` `70.95 / 50.63 / 58.27 ms`, `tvg_on` `51.06 / 39.41 / 43.78 ms`, `tvg_off` `50.39 / 35.67 / 42.21 ms`.
- `cliffs` `1280×720`: `regular` `53.61 / 85.70 / 62.97 ms`, `occlusion` `56.63 / 44.10 / 53.40 ms`, `tvg_on` `36.07 / 28.16 / 29.28 ms`, `tvg_off` `35.67 / 23.48 / 29.06 ms` *(missing cliff/statue)*.
- `cliffs` `1920×1080`: `regular` `49.12 / 67.08 / 81.42 ms`, `occlusion` `70.70 / 85.46 / 72.54 ms`, `tvg_on` `36.64 / 46.22 / 57.01 ms`, `tvg_off` `33.86 / 45.83 / 56.58 ms` *(missing cliff/statue)*.
- Note: `tvg_on` (`occlusion.enabled = true`) reported **`occludedInstances: 0`** on every `ground` and `flight` view (`2` only on `cliffs` overhead), and `tvg_off` matched or outperformed `tvg_on` in 12/12 pre-guard slots and 8/12 post-guard slots.
- **Shaders compiled during flight:** `renderer.backend.pipelines?.size` returned `null` (Three.js r186 does not expose `.size` there), so pipeline delta could not be read automatically.

## 5. Shareable URLs for RTX 5070 Laptop Follow-up

Run Render Lab on `feat/dense-lab` (built & minified, WebGPU `High` or `Ultra`). Each scene shows a bottom-left readout card with a **Copy readout** button and quick mode links:

- **Forest (`6.38M` tris):**
  - Regular: `?preset=High&backend=webgpu&denseScene=forest&denseMode=regular&denseView=ground`
  - Fresnel occlusion: `?preset=High&backend=webgpu&denseScene=forest&denseMode=occlusion&denseView=ground`
  - TVG (`occ=on` / `occ=off`): `?preset=High&backend=webgpu&denseScene=forest&denseMode=tvg&tvgError=1&tvgOcc=on&denseView=ground&denseHideWao=1`
- **Cliffs & Statues (`8.22M` tris):**
  - Regular: `?preset=High&backend=webgpu&denseScene=cliffs&denseMode=regular&denseView=ground`
  - Fresnel occlusion: `?preset=High&backend=webgpu&denseScene=cliffs&denseMode=occlusion&denseView=ground`
  - TVG (`occ=on` / `occ=off`): `?preset=High&backend=webgpu&denseScene=cliffs&denseMode=tvg&tvgError=1&tvgOcc=off&denseView=ground&denseHideWao=1`
- **Switches:** `denseScene=rocks|forest|cliffs`, `denseMode=regular|occlusion|tvg`, `tvgError=<px>`, `tvgOcc=on|off`, `denseView=ground|overhead|flight`, `denseHideWao=1` (skips `topdown.ts` `overrideMaterial`).
- **Diagnostic check on RTX 5070 Laptop:** Toggle **Shadow maps → off** in the right panel to confirm whether the `onBeforeShadow`/`onBeforeRender` swap defect disappears identically on newer drivers/hardware.

## 6. Recommended Next Steps

1. **Fix the pre-existing `17 samplers > 16` bug** in Render Lab `High`/`Ultra` terrain (`terrain (quadtree LOD)` and `terrain` on `origin/wip/dense-lab`) separately from dense-scenery work.
2. **Proceed to plan step 2 (`three.js` `0.186` → `0.188+` upgrade + `MeshletDrawingPipeline`)** rather than patching around `three-virtual-geometry@0.1.3`'s `onBeforeShadow`/`onBeforeRender` swap, `cameraIndex` limit check, and `overrideMaterial` incompatibilities.
3. **Re-run this exact Render Lab exhibit on a quiet Quadro P1000 and on the RTX 5070 Laptop** with `MeshletDrawingPipeline` (and keep `three-virtual-geometry` strictly out of `src/` and Curbside).
