# Reacting Ground — Job 81 Improvements & Draw-Count Audit (`feat/reacting-ground`)

- **Branch:** `feat/reacting-ground` (not merged into `main`)
- **Hardware:** NVIDIA Quadro P1000 (Chrome 153, Vulkan WebGPU)
- **Unit tests:** `vitest run tests/reactingGround.test.ts` — `4/4` passed; `0` console errors / `0` warnings
- **Proof sheet:** [j81_tread_and_boots.webp](./j81_proof/j81_tread_and_boots.webp)

## 1. Staggered Multi-Block Tread & Bootprints Close-Up
- Replaced the uniform `sin(along * 44)` single-row tooth tread in `src/webgpu/terrain/reactingGround.ts` with a **staggered 4-rib off-road block tread** (3 circumferential drainage grooves dividing 2 center ribs + 2 outer shoulder block rows, chevron angular offset, per-cell longitudinal jitter, per-block depth jitter).
- Sampled exact toroidal lane weights inside `stampMat` so **loose sand and powder snow soften groove contrast by ~58%** (puffy slumped edges) while mud, grass, and gravel stay crisp; lateral **slip** smears tread blocks toward a sheared rut with heavier side shoulders.
- **Root cause found for missing bootprints in Job 78:** `seedShowcaseMarks()` queued `48×4 = 192` tire segments + boat + crate + body + blast **before** `48` bootprints, hitting `maxStamps = 192` and silently dropping the seeded bootprints! Fixed by bumping `maxStamps` to `256` and flushing the tire batch before stamping the bootprints (`?cam=boots` now shows alternating left/right lugged heel/arch/sole prints clearly in `1c`).

## 2. Why the Readout Said `288–1,347` Draws
- **Yes, it was a cumulative sum over frames!** Direct inspection of Three.js r186 `WebGPURenderer`'s `renderer.info.render` at frame `51` showed:
  - `renderer.info.render.calls = 215` (cumulative render-pass count across all `51` frames = `~4.2` passes/frame)
  - `renderer.info.render.frameCalls = 3` (passes in the current frame)
  - **`renderer.info.render.drawCalls = 37`** (actual single-frame GPU draw calls across `47` scene meshes!)
  - `renderer.info.render.triangles = 20,315`
- Switched `examples/features/reacting-ground/main.ts` to reset `renderer.info` before the main render and display `renderer.info.render.drawCalls` (`37` draws, `20.3k` tris).
- Re-measured `stand_high` `1920×1080` WebGPU: **`2.643 ms`** median (`+0.62 ms` over `2.023 ms` baseline — well under `<= +1.00 ms`!).
