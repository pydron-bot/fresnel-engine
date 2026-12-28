# Job 102 — Liquids (Round 2: Studio Look, Clear Water, Entrances & WebGL 2 Smoothing)

Branch: `feat/liquids`
GPU: Quadro P1000 (Vulkan / ANGLE), headless Chromium WebGPU + WebGL 2
Verification: `tests/liquids.test.ts` (`4/4`), `tests/apiSurface.test.ts` (`12/12`), `ERRS []`, `pipelinesCreatedOnSwitch: 0`

## What Changed

1. **Calmed slope-based caustics (`src/experimental/liquids/wgslRender.ts`):**
   - Removed the synthetic `waveC` sine net and high-frequency Laplacian spikes (`lap * 6.5` / `lap * 4.5 + 0.25`) that caused the crumpled-foil white net.
   - Widened `topVert` particle splats (`4.4×`) and computed caustics from smoothed height-field slope/curvature, attenuated by `depthFade = exp(-thick * 0.72)` and `ndl * shadowMul` (gone in shade, faint when deep, nearly zero under honey `0.08`, calm on still water).

2. **Crystal-clear water & meniscus edge (`src/experimental/liquids/types.ts`, `wgslRender.ts`):**
   - Lowered water Beer-Lambert absorption to `[0.95, 0.24, 0.12]` so oak plank wood grain bends visibly through `10 cm` of still water; subtle aqua tint develops with depth.
   - Added world-space meniscus darkening along front/side glass panes (`nearPane`), refined warm side-window + cool sky Fresnel reflections, and velocity-gated foam (`> 0.95 m/s`, removed calm-corner edge foam).

3. **Opening punch, real gravity & non-overlapping floaters (`gpuLiquids.ts`, `cpuSolver.ts`, `main.ts`):**
   - Water opens with a `1/3`-basin-wide wall (`0.82 m` tall) over a clear `0.11 m` floor pool and advances via simulation time for `3.5 s` before dropping the crimson ball (and `4.3 s` for the rubber duck).
   - Moved rigid-body integration out of sporadic async buffer-map callbacks into every-frame `integrateFloaters(dt)` at true `9.81 m/s²` gravity (keeping async GPU `floaterForces` readback non-blocking).
   - Added 3-pass pairwise sphere-sphere collision resolution (`integrateFloaters` + `CpuLiquidSolver`) so ball, duck, and crate never interpenetrate.

4. **Material entrances & cozy studio framing (`wgslSolver.ts`, `geometry.ts`, `gpuLiquids.ts`):**
   - **Honey (`pour`):** continuous coiling amber stream pouring from an overhead brass spout (`cf.z.w` mass-conserving release delay, zero popping).
   - **Slime (`blob`):** cloudy green viscoelastic dome with longer memory (`exp(-dt * 1.15)`) auto-struck by a dropped ball.
   - **Snow (`block`):** packed white snowball dropped onto the oak floor with zero mirror reflection.
   - **Sand (`cone`):** steady stream pouring from an overhead brass funnel (`buildSpoutMesh('funnel')`) with granular friction lock (`sp < 0.42 && y < 0.55 → ×0.48`) into a matte conical pile.
   - Closer camera (`camDist = 2.48`, `camPitch = 0.28`, `camYaw = 0.24`, aspect-scaled on portrait phones), warm side-window key light, moody vignette table falloff, glass contact shadow, and cheap 5-tap backdrop DOF.

5. **WebGL 2 screen-space fluid smoothing (`src/experimental/liquids/webglLiquids.ts`):**
   - Replaced flat `GL_POINTS` balls with full screen-space smoothing (no compute): offscreen `sceneFBO`, curved sphere `depthFBO`, additive `thickFBO`, separable bilateral H/V depth blur, normal reconstruction, Beer-Lambert refraction, meniscus darkening, Fresnel reflections, and glass walls (with legacy point fallback if `EXT_color_buffer_float` is absent).

6. **Mobile `390×844` HUD (`examples/features/liquids/index.html`):**
   - Stacked `.hud` vertically below `640px` with wrapping stats and compact buttons — zero corner overlap.

## Quadro P1000 Timings (`0` pipelines compiled on material switch, `ERRS []`)

| Shot | Backend / Tier | Size | Particles | `simMs` | `surfaceMs` | `compositeMs` | `totalGpuMs` | Target |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Water wave | WebGPU `high` | 1920×1080 | 65,536 | 1.90 | 3.80 | 0.59 | 8.92 | 5.0 |
| Water splash | WebGPU `high` | 1920×1080 | 65,536 | 1.86 | 3.68 | 0.57 | 8.69 | 5.0 |
| Water still | WebGPU `high` | 1920×1080 | 65,536 | 1.86 | 3.69 | 0.56 | 8.68 | 5.0 |
| Honey pour | WebGPU `high` | 1920×1080 | 65,536 | 1.85 | 3.70 | 0.56 | 8.68 | 5.0 |
| Slime wobble | WebGPU `high` | 1920×1080 | 65,536 | 1.93 | 3.64 | 0.51 | 8.62 | 5.0 |
| Snow | WebGPU `high` | 1920×1080 | 65,536 | 1.93 | 2.62 | 0.49 | 7.43 | 5.0 |
| Sand funnel | WebGPU `high` | 1920×1080 | 65,536 | 0.86 | 2.73 | 0.44 | 6.57 | 5.0 |
| Water Ultra | WebGPU `ultra` | 1920×1080 | 163,840 | 6.25 | 4.86 | 0.72 | 14.16 | 10.0 |
| Water WebGL 2 | WebGL 2 CPU | 1280×720 | 3,000 | 5.40 | 0.10 | 0.00 | 5.50 | — |
| Water Phone | WebGPU `phone` | 390×844 | 16,384 | 0.76 | 0.35 | 0.11 | 2.70 | 6.0 |

## Single Full-Size Proof Images

- [j102_water_wave_1080.webp](./j102_proof/j102_water_wave_1080.webp)
- [j102_water_splash_1080.webp](./j102_proof/j102_water_splash_1080.webp)
- [j102_water_still_1080.webp](./j102_proof/j102_water_still_1080.webp)
- [j102_honey_1080.webp](./j102_proof/j102_honey_1080.webp)
- [j102_slime_1080.webp](./j102_proof/j102_slime_1080.webp)
- [j102_snow_1080.webp](./j102_proof/j102_snow_1080.webp)
- [j102_sand_1080.webp](./j102_proof/j102_sand_1080.webp)
- [j102_ultra_1080.webp](./j102_proof/j102_ultra_1080.webp)
- [j102_webgl_1080.webp](./j102_proof/j102_webgl_1080.webp)
- [j102_phone_390x844.webp](./j102_proof/j102_phone_390x844.webp)

## Honest Verdict

- **Huge visual improvement:** the crumpled-foil caustic net is completely gone, wood grain refracts cleanly through clear still water, honey pours from a brass spout into translucent amber folds, sand pours from a brass funnel casting a real shadow into a matte mound, slime cradles the dropped ball cleanly, WebGL 2 renders smoothed water instead of raw dots, and the `390×844` phone HUD has zero overlap.
- **Honest remaining flaws:**
  1. One or two stray foamy splash particles briefly lodge in the front/back glass corners as small white dots on `water_wave` / `water_splash` / `ultra`.
  2. High (`6.57–8.92 ms` vs `5.0 ms`) and Ultra (`14.16 ms` vs `10.0 ms`) sit above target at `1920×1080` on P1000 (`surfaceMs` widened with the larger `1.98×` splat radius and `smoothRadius = 8`; phone `2.70 ms` passes cleanly).
  3. By frame 24 (`water_wave`) and frame 34 (`snow`), the wave wall and snowball have already flattened past peak impact; capturing earlier (`f=8–14`) highlights the vertical crash and fracture more clearly.
  4. The WebGPU studio backdrop tone-maps to warm mid-taupe (due to `winGlow` + ACES gamma), whereas WebGL 2 reads darker espresso.
  5. Note: `webglLiquids.ts` reports CPU-measured `surfaceMs` (`0.10 ms` command submission, not GPU timestamp query).
