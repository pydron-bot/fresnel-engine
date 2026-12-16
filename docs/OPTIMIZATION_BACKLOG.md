# Optimization backlog (written 2026-12-15, after 6.16.0)

Performance work to do later, in suggested order. Updated 2026-12-16 after 6.17.4: items 1–3, 7 and most of the post chain
(item 0) are done or measured; item 4 is on another branch; the rest are open. Items 1–3 rest on measurements from the 6.16 occlusion study
(`docs/OCCLUSION_STUDY.md`, Quadro P1000, Curbside on the `phone` tier at 1280×720). Items 4–10 are standard
techniques the engine doesn't have yet, unmeasured: measure the cost first, with `scripts/occlusion-probe.mjs`, the
GPU timers (`GpuTimer`, `?gputime` in Curbside) or `bench:ci`.

Each item that ships is a phase: version bump, CHANGELOG, tests, `npm run verify`, smoke test, `bench:ci`, and a
real-GPU check (`docs/PORTING_1TO1_GUIDELINES.md` §4, `docs/STATUS.md` "How releases are checked").

## Backed by measurements

### 0. The post chain's full-screen passes: Phone done in 6.17.2, High's idle effects in 6.17.3, rest open
Found while measuring item 2: after the camera pass, the post chain is the biggest GPU cost. `scripts/post-pass-probe.mjs`
gives each render pass's GPU time, named by what it draws (P1000, 1280×720, Curbside idle view).
- **Phone (done, 6.17.2).** The chain was four full-screen passes at the canvas size (998×561, `renderScale` 0.78
  shrinks the canvas, the browser stretches it): the look and tone map 0.35 ms, FXAA 0.36, FSR's EASU 0.14, RCAS and
  output 0.14, about 1.0 ms of a 3.0 ms frame. FSR here never upscales (it runs at the drawing buffer's size), so its
  EASU stage only re-smoothed FXAA's edges. With FXAA or SMAA before it, FSR now skips EASU and RCAS sharpens the AA's
  output: **two passes, 0.51 ms; the whole frame 3.02 → 2.55 ms idle, 3.65 → 3.14 ms in the chase view (−15%)**.
  Images match the old chain on WebGPU and WebGL 2 (frozen shots: 0.09% of pixels over 48/255, mean 0.7/255; edges
  still anti-aliased, compared against `aa: off`). One full-screen texture pass more went away than EASU itself; the
  pass list (timed or not) shows two passes, and the images confirm FXAA still runs.
- **Medium:** SMAA without FSR (look 0.61 ms, SMAA 0.24, output 0.24). Unchanged.
- **High (open):** ~4 ms of full-screen work at 1280×720: GTAO 0.79 ms (half res) and its denoise, an SSR-composite
  texture pass 0.84, motion blur's texture pass 0.54, energy bloom 0.42, another texture pass 0.48, SMAA 0.24, output
  0.24. Turning effects off (`--set=`): motion blur −1.14 ms in all (its texture boundary, the velocity target, the
  taps), SSR −0.75, bloom −0.34.
  - Tried: motion blur taking 1 tap instead of 10 where a pixel moves less than half a pixel. No change standing still
    (9.14 vs 9.13 ms): the cost is the texture pass before the blur and the velocity target, not the taps. Dropped.
  - **Done (6.17.3):** SSR and motion blur are latched for the session on High (so a wet road or a fast drive never
    rebuilds the chain) but did all their work at strength 0. Now SSR skips its passes and motion blur's texture pass
    shrinks to 1×1 while their strength is 0: standing in dry weather 9.14 → 8.39 ms, chase view 10.47 → 10.27 ms,
    no compile or node build when they turn on mid-game.
  - What's left of the gap to "effects off" (~1.1 ms): the velocity target of the scene pass and the reflectivity
    target of the pre-pass are still written while the effects idle. Dropping them needs a chain rebuild, which the
    latching exists to avoid.
  - Next ideas: fold motion blur into a pass that already reads the colour (no extra texture boundary while it's on);
    half-resolution SSR composite; the bloom's full-resolution source copy (0.42 ms: its input is the late layer's
    composite, not a texture); SMAA's input texture pass (0.48 ms).


### 1. Per-instance frustum culling for big batches: done in 6.17.0
- `InstanceCuller` (`src/webgpu/core/instanceCuller.ts`, GUIDE §11.5): CPU, WebGPU and WebGL 2, run by `GamePipeline`
  every frame. The camera draws the instances in its view; shadows and reflections still draw whole batches.
  Curbside registers its city batches, props, traffic and civic vehicles; `GroundRibbons` fits a sphere round its
  live marks.
- Chosen over a frustum-only mode of `OcclusionCuller`: the GPU path's per-batch dispatches would eat the win (item 9),
  it can't run on WebGL 2, and the phone tier has no pre-pass.
- Measured (P1000, phone): 14–41 fewer draws, 63–96k fewer triangles, camera pass −0.10 to −0.26 ms, render call
  CPU −0.4 to −1.5 ms; high tier −0.8 to −1.1 ms GPU over all passes. Details in CHANGELOG 6.17.0;
  `scripts/view-cull-check.mjs` re-measures.

### 2. Cheaper shadows: measured 2026-12-15, no-go for now
- **The premise was wrong.** The "~1.2 ms of shadows" counted every orthographic pass, and most of those are the post
  chain's full-screen quads. Measured on their own (`scripts/shadow-probe.mjs`, P1000, 1280×720):
  - Phone: the sun's shadow map is **0.20–0.23 ms** (8–10 draws, 33k triangles; traffic casts no shadows on Phone).
    The full-screen quads are ~1.0 ms; the camera pass 1.8–2.3 ms.
  - High: 0.67–1.07 ms (26–47 draws, up to 152k triangles; the traffic was ~85k of them, drawn whole).
- **Caster culling was built and measured, then dropped.** A shadow twin per casting batch, culled to the sun's shadow
  box (an `InstanceCuller` extension wrapping three's `ShadowBaseNode.getShadowRenderObjectFunction`), cut the High
  shadow map from 141k to 43k triangles. Frames alternating on / off: 0.67 vs 0.69 ms, 0.92 vs 0.93, 1.07 vs 1.00:
  no change. The pass is bound by fill and fixed cost (a 2048² map, the merged building meshes covering it), not by
  vertices. Not worth a three.js prototype patch.
- Left to try if shadows matter later: a smaller map or a cheaper filter on High (a quality call), or caching the
  static casters' map between light steps (the light only turns every ~0.4 s, `SHADOW_DIR_STEP`, but the box follows
  the camera, so the cache would need a bigger, rarely moved box). The post chain's full-screen quads (~1.0 ms on Phone,
  ~4 ms on High) are the bigger target.

### 3. Fewer CPU draw calls: measured 2026-12-15; uniform uploads merged in 6.17.1, draw merging not built
- **The premise was wrong.** Render Lab's "~26 ms of CPU" at 1280×720 is the main thread blocked inside native
  `writeBuffer` (39% of samples) and `createCommandEncoder` (17%) waiting for the GPU process: Render Lab is
  GPU-bound on the P1000. At 320×180 the same calls take ~1.7 ms. three's draw submission JS is ~25% of the main
  thread, at 250–290 draws a frame.
- **What the profile did show:** ~1,550 `writeBuffer` calls a frame, ~1,400 of them ~12-byte uniform updates (one per
  gap between dirty uniforms). 6.17.1 merges ranges up to 1 KB apart (`src/webgpu/core/uniformUploads.ts`):
  1,557 → 317 calls, −0.6 ms main thread, −0.7 ms median frame at 320×180 (`scripts/uniform-upload-check.mjs`).
- **Still open:** merging draws with `BatchedMesh` / multi-draw indirect. Worth it on a device that is CPU-bound with
  many unique meshes; measure there first (the phone budget is < 165 draws, < 310k triangles across all passes).

## Standard techniques, measure first

### 4. Shader-compile stalls: done (`ext/stall-shaders` merged in 6.18.0; persistent cache & determinism audit on `ext/perf-shader-cache`)
- Material splits (`curbside-island-ground`, `curbside-island-paving`) shipped in 6.18.0 (`docs/stall-shaders/REPORT.md`): 0 tasks > 250 ms on High → Phone tier change.
- `src/webgpu/core/shaderCache.ts` (`ShaderWarmupCache`, `attachShaderBuildMonitor`, wired into `GamePipeline.shaderCache`): persists a per-`(version, backend, tier)` warmup manifest in `localStorage`, monitors single-material JS node-build stalls (`stallsOver(250)`), and audits cross-visit WGSL determinism (`hashShaderSource`, `auditDeterminism`).
- **Persistent pipeline cache across visits (measured on Quadro P1000, WebGPU, Curbside High, persistent Chromium profile):**
  - **0 stalls > 250 ms** across all 121 tracked materials (`curbside-paving-walks` 176.5–182.8 ms, `curbside-island-ground` 120.0–125.1 ms, `RTT` 116.4–204.4 ms).
  - **121 / 121 materials (100% hitRate, 0 mismatches)** generate byte-identical WGSL across visits, so Dawn's native disk pipeline cache hits cleanly.
  - Cold vs warm prewarm: `21,978 → 21,490 ms` (`−488 ms` / `−2.2%`). WebGPU intentionally does not expose binary `VkPipelineCache` blobs to JS; the remaining ~21 s is three r186's JS-side `WGSLNodeBuilder.build()` AST traversal across ~695 pipelines (time-sliced behind the loading screen).

### 5. LOD beyond trees: done on `ext/perf-lod`
- `src/webgpu/core/meshLod.ts`: automatic deterministic vertex-clustering simplification (`simplifyGeometry`), 12-triangle oriented box proxies (`buildBoxProxyGeometry`), projected pixel-diameter selection with hysteresis (`projectedScreenDiameter`, `selectLodIndex`), and cardinal horizontal impostors for far city blocks (`bakeBlockImpostor`, `BlockImpostorBatch`).
- `InstanceCuller` (`src/webgpu/core/instanceCuller.ts`) now accepts `lod?: InstanceLodConfig` per batch, routing distant instances to simplified/proxy twins sharing the source material (0 extra compiles) and culling sub-pixel instances (`cullPx`).
- Measured (Quadro P1000, WebGPU, 1280×720, Curbside City): High chase **590.6k → 550.2k tris (−6.8%, 213.8 instances swapped, 0.38 ms CPU)**; High 1P **583.2k → 549.1k tris (−5.9%)**; Phone chase **146.9k → 142.1k tris** at **84.5 draws**.

### 6. GPU budget governor: done on `ext/perf-governor`
- `src/core/gpuGovernor.ts` (`GpuBudgetGovernor`): 6-level zero-compile escalation ladder driven by `GpuTimer` (with wall-clock fallback), scaling `renderScale`, `ssrScale`, `motionBlurScale`, `bloomScale`, `lodBias`, and `distantShadingBias` with hysteresis and cooldown.
- Wired into `GamePipeline` (`pipeline.governor`, opt-in via `opts.governor` or `?governor=1&budgetMs=...`) and `InstanceCuller.lodBias`.
- Measured (Quadro P1000, WebGPU, Curbside High chase, `targetMs=5.5`): **13.40 → 8.67 ms GPU (−35.3%)**, 1280×720 → 1024×576, **0 pipeline compiles**, **0 post rebuilds**.

### 7. Texture streaming: measured 2026-12-16, decals shrunk on Phone (6.17.4), streaming not built
- **Measured** with `perf.textureMemory()` (6.17.4), Curbside Phone, 1280×720, WebGPU and WebGL 2 alike: 78 textures,
  92.5 MB (render targets 32.5 MB, images 60 MB) plus 23 MB of vertex data, unchanged after 40 s of driving: every
  texture is loaded at start and stays in use. The largest: the vehicle decal atlas (2048×1536 with mips, 16 MB), a
  1531×1531 RGBA texture (8.9 MB, generated from the map; not named yet), two 768×1024 PMREM targets (6 MB each),
  the 998×561 chain targets (4.3 MB each), the 1024² shadow map and its depth (4 MB each), a 738×590 (3.3 MB), a
  1024×512 (2.7 MB) and a 324×2058 (2.5 MB).
- **Done (6.17.4):** the decal atlas at 1024 px on Phone and Low (`decalMaxSize`): 92.5 → 80.5 MB, no visible change.
- **Mip streaming: not built.** Nothing loads mid-game and ~80 MB of textures is small next to the 650–750 MB the GPU
  process was measured at over map crossings (`docs/STATUS.md` known gaps), so it can't be what an iPhone runs out of.
  For that crash, measure the GPU process on a real iPhone first (buffers, pipelines, the swap chain).
- **Next, if memory matters:** name the generated textures (the 1531² is the biggest left: half-float or R8 formats
  where it holds masks), check whether both PMREM targets are needed, and Basis/KTX2 for the remaining loaded images.

### 8. Cheaper shading for distant pixels: done on `ext/perf-distant-shading`
- `src/webgpu/core/distantShading.ts`:
  - `createDistantMaterial()`: strips PBR maps/IBL into lightweight `MeshLambertNodeMaterial` (or matte standard) variants; integrated into `InstanceCuller` via `AutoLodLevelSpec.distantMaterial: true` (wired on Curbside High/Ultra far vehicle proxies, prewarmed at startup with 0 mid-game compiles).
  - `distantShadingUniforms.uDistantShadingBias` & `distantDetailFactor()`: TSL distance-detail fade automatically tightened by `GpuBudgetGovernor` in `GamePipeline.render()`.
  - `VariableRateShadingNode` & `classifyVrsRateCpu()`: generalised Drobot Weber-Fechner + depth-edge Software VRS decoupled from Render Lab's `BatchHSystem`, with distance-aware rate coarsening (`uDistantShadingBias`). Note: post-space software VRS remains opt-in (it adds a quarter-res classifier pass after shading rather than reducing fragment shader invocations in WebGPU/WebGL 2, which lack hardware VRS attachments).

## Making 6.16's occlusion culler cheaper and broader

### 9. Merge the culler's dispatches
- Its ~0.2 ms of compute (6 batches) is mostly per-dispatch overhead: ~5 tiny dispatches per batch a frame.
- Concatenate all batches' sources into shared buffers and run one dispatch per step for every batch. Then a game can
  register hundreds of buildings cheaply.

### 10. Occlusion for terrain and grass
- About half the hidden work in Render Lab's forest is terrain, grass, the GPU swarm and the mud mesh, which 6.16
  can't cull: their shapes are computed in shaders, so CPU bounds can't be trusted.
- Needs shader-aware bounds: per-chunk height ranges for the CDLOD terrain (`src/webgpu/terrain/terrainLod.ts`), and
  per-chunk boxes for grass (`src/webgpu/foliage/grass.ts`, 24 m chunks).
