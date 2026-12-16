# Optimization backlog (written 2026-12-15, after 6.16.0)

Performance work to do later, in suggested order. Items 1–3 rest on measurements from the 6.16 occlusion study
(`docs/OCCLUSION_STUDY.md`, Quadro P1000, Curbside on the `phone` tier at 1280×720). Items 4–10 are standard
techniques the engine doesn't have yet, unmeasured: measure the cost first, with `scripts/occlusion-probe.mjs`, the
GPU timers (`GpuTimer`, `?gputime` in Curbside) or `bench:ci`.

Each item that ships is a phase: version bump, CHANGELOG, tests, `npm run verify`, smoke test, `bench:ci`, and a
real-GPU check (`docs/PORTING_1TO1_GUIDELINES.md` §4, `docs/STATUS.md` "How releases are checked").

## Backed by measurements

### 1. Per-instance frustum culling for big batches (start here)
- **Problem:** several city-wide instanced batches are drawn whole wherever the camera points:
  - the traffic car batches (`fe-glb-traffic-dec`, `frustumCulled = false`, ~800 triangles a car);
  - an unnamed 80-triangle, 302-instance batch whose bounding sphere (814 m) covers the whole City;
  - an unnamed 96-triangle batch (3114 capacity);
  - `groundRibbons` (5k triangles, all off-screen from overhead);
  - `curbside-city-roofs`.
- **Measured:** removing the off-screen instances saves 0.2–0.47 ms of a ~2 ms camera pass (10–23%) and 30–95k
  triangles in the overhead and chase views. At street level the saving is 0.02–0.05 ms.
- **How:**
  - a frustum-only mode of `OcclusionCuller` (`src/webgpu/core/occlusion.ts`): its step-1 kernel already does the
    frustum test, and it needs no depth pre-pass, so it works on the phone tier;
  - for WebGL 2, a CPU path: spatial cells, as the forest's 32 m cells do, or compacting the visible instances on the
    CPU;
  - register the batches above in `examples/curbside-city`, then re-run `occlusion-probe.mjs` and `bench:ci`.

### 2. Cheaper shadows
- **Measured:** shadows are about 1.2 ms of Curbside's ~3.3 ms phone frame, and every caster is drawn whole into
  each shadow map.
- **Options, measure each first:**
  - cull casters to each cascade's own view (per instance, with the culler's kernels against the shadow camera);
  - skip small or distant casters (a projected-size threshold per cascade);
  - cache static casters' shadows and redraw only moving objects into them.
- Likely the biggest remaining GPU item on phones.

### 3. Fewer CPU draw calls
- **Measured:** Render Lab on the P1000 is CPU-bound (~26 ms of CPU a frame). Indirect draws (6.16) don't reduce
  the draw count.
- **How:** merge into fewer draws with three's `BatchedMesh` and multi-draw indirect, where one call draws many
  different meshes. This helps phones too, where draw calls are expensive. Watch the phone budget (< 165 draws,
  < 310k triangles across all passes).

## Standard techniques, measure first

### 4. Shader-compile stalls
- Two materials still take 0.7–1.6 s to compile on a tier change on a P1000: `curbside-island-ground` and
  `curbside-island-paving` (`docs/tier-freeze-fix/REPORT.md`, `docs/STATUS.md` known gaps).
- Split those materials. Look at a persistent pipeline cache across visits.

### 5. LOD beyond trees
- Automatic simplified meshes for props, buildings and cars, chosen by screen size (as the forest's projected-area
  LOD does).
- Impostors for far city blocks, the way the forest has octahedral impostors.

### 6. GPU budget governor
- Scale resolution and effect quality to hold a target frame time, using the engine's GPU timers.
- Dynamic resolution exists (`dynRes`); this would extend it to effects.

### 7. Texture streaming
- Load the lower mip levels first and the full-resolution ones on demand: less memory and a faster load on phones.
- May help the iPhone WebGPU crash after a map crossing, which looked like memory pressure (`docs/STATUS.md` known
  gaps).

### 8. Cheaper shading for distant pixels
- Cheaper material variants at distance.
- Variable-rate shading, generalised from Render Lab's software VRS (`softwareVrs`).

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
