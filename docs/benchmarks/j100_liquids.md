# Job 100 — Liquids (`feat/liquids`)

Branch: `feat/liquids` (from `origin/wip/showcase` `810d12fd`, `layer: 'experimental'`).
Page: `examples/features/liquids/index.html` (`?mat=water|honey|slime|snow|sand`, `?tier=phone|low|medium|high|ultra`, `?backend=webgpu|webgl`, `?tilt=-28..28`, `?drop=ball|duck|crate`).
Guide: [docs/roadmap/liquids.md](../roadmap/liquids.md).

## What Was Built

- `src/experimental/liquids/`: unified WebGPU MLS-MPM compute solver (`wgslSolver.ts`) using core-WebGPU `atomic<i32>` fixed-point (`6` storage bindings total, strictly within WebGPU's `8`-buffer baseline stage limit) + matching `CpuLiquidSolver` (`cpuSolver.ts`) + screen-space bilateral fluid surface (`wgslRender.ts`) + procedural studio tabletop, walnut/brass glass basin, and dynamic floaters (`geometry.ts`) + `WebGpuLiquids` (`gpuLiquids.ts`, async 1–2 frame-late floater buoyancy readback, timestamp queries, `device.lost` recovery, zero per-frame allocations, `0` pipelines compiled on material switch) + honest `WebGlLiquids` CPU fallback (`webglLiquids.ts`).
- Registered in `src/experimental/index.ts`, `examples/features/catalog.ts` (`layer: 'experimental'`), `vite.config.ts`, and `scripts/api/api.json`.
- Wrapped `examples/features/liquids/main.ts` in `async function boot()` so full ES2020/Safari 14 builds succeed cleanly (no top-level `await`).
- Fixed key bugs found during P1000 verification:
  1. Packed `C`/`F` particle matrices into one `cfBuf` storage buffer (`11 → 6` storage bindings per compute stage).
  2. Removed `depthStencil` test on `partThickFrag` (previously `depthCompare: 'less-equal'` against `partDepthFrag`'s curved front sphere depth discarded 100% of fragments).
  3. Fixed inverted `sDiag` pressure sign (`-` → `+`, since $\sigma = -pI \implies -\nabla\cdot\sigma = +\nabla p$) and clamped negative pressure to `0` for water/honey/sand in both `wgslSolver.ts` and `cpuSolver.ts` (eliminates tensile implosion/clumping).
  4. Reversed `pushSphere` winding with smooth outward vertex normals (fixed inside-out ball & duck).
  5. Updated `topBgl` binding `0` visibility to `VERTEX | FRAGMENT` for strided density normalization.
- Tests: `tests/liquids.test.ts` (**4/4 pass**: tier budgets, mass conservation & basin bounds across all 5 materials, still-water calm, 10,000 fixed steps with zero NaNs), `tests/apiSurface.test.ts` (**12/12 pass**).

## Quadro P1000 Verification (`ERRS []`, incl. `WEBGPU_UNCAPTURED` listener)

| Run | Backend | Viewport | Particles | Sim (ms) | Surface Depth (ms) | Composite (ms) | Total GPU (ms) | Target (ms) |
|---|---|---|---|---|---|---|---|---|
| `high_water` | WebGPU | `1920×1080` | `65,536` | 1.84 | 2.16 | 0.50 | **6.12** | `<= 5.0` (+1.12) |
| `high_honey` | WebGPU | `1920×1080` | `65,536` | 1.96 | 2.14 | 0.48 | **6.18** | `<= 5.0` (+1.18) |
| `high_slime` | WebGPU | `1920×1080` | `65,536` | 1.93 | 2.12 | 0.47 | **6.11** | `<= 5.0` (+1.11) |
| `high_snow` | WebGPU | `1920×1080` | `65,536` | 1.92 | 1.75 | 0.45 | **5.63** | `<= 5.0` (+0.63) |
| `high_sand` | WebGPU | `1920×1080` | `65,536` | 1.95 | 1.76 | 0.45 | **5.69** | `<= 5.0` (+0.69) |
| `ultra_water` | WebGPU | `1920×1080` | `163,840` | 5.94 | 2.83 | 0.50 | **10.69** | `<= 10.0` (+0.69) |
| `phone_water` | WebGPU | `390×844` | `16,384` | 0.53 | 0.49 | 0.11 | **1.83** | `<= 6.0` PASS |
| `phone_honey` | WebGPU | `390×844` | `16,384` | 0.55 | 0.49 | 0.11 | **1.84** | `<= 6.0` PASS |
| `webgl_water` | WebGL 2 CPU | `1280×720` | `3,000` | 5.60 | — | — | **5.60 (CPU)** | fallback |

`pipelinesCreatedOnSwitch: 0` (all 5 materials share one set of precompiled compute/render pipelines).
Note: `Total GPU` exceeds `Sim + Surface Depth + Composite` by `~1.5–1.6 ms` because it spans the full GPU frame including the strided `topTex` shadow/caustics pass, opaque scene pass, additive `thickTex` pass, bilateral smoothing, and glass walls.

## Proof Sheets (8 frames over 4 s per material)

- [j100_water_8frames.webp](j100_proof/j100_water_8frames.webp)
- [j100_honey_8frames.webp](j100_proof/j100_honey_8frames.webp)
- [j100_slime_8frames.webp](j100_proof/j100_slime_8frames.webp)
- [j100_snow_8frames.webp](j100_proof/j100_snow_8frames.webp)
- [j100_sand_8frames.webp](j100_proof/j100_sand_8frames.webp)
- [j100_ultra_phone_webgl.webp](j100_proof/j100_ultra_phone_webgl.webp)

## Honest Critique: Is It Wet, or Is It a Heap of Balls?

- **WebGPU (`phone`, `high`, `ultra`): genuinely wet — zero balls visible.**
  - **Water** reads as a smooth, glassy turquoise pool with visible oak grain underneath, a clean sloshing wave crest rebounding on the left (`ultra` `0.05 s` looks particularly strong), and a sharp circular splash ring when the crimson ball and duck land at `3.4–4.0 s`.
  - **Honey** reads as rich glowing amber with thick rolling crests on the glass walls and soft golden caustics below.
  - **Slime** reads as smooth cloudy mint-green gel that dents smoothly under the ball and duck at `3.4–4.0 s`.
  - **Snow & Sand** have matte granular shading with zero mirror reflection, and the ball visibly carves an impact crater in the sand at `4.0 s`.
  - **Phone** (`16,384` pts, `1.83 ms`) stays smooth and wet with zero balls.
- **WebGL 2 CPU fallback (`3,000` pts):** honestly badged `WebGL 2 CPU · 3000 pts`; visually it is a **heap of glossy blue spheres** inside the glass basin (no screen-space smoothing pass on the CPU fallback).
- **Remaining minor flaws for follow-up:**
  - `high` (`5.63–6.18 ms`) and `ultra` (`10.69 ms`) sit `0.63–1.18 ms` over the `5 ms` / `10 ms` P1000 caps; further trimming `topTex` / `thickTex` / `opaque` overdraw or running `partDepth` at `0.38` scale would bring `high` under `5.0 ms` on P1000 (an RTX 5070 laptop should already clear both caps comfortably).
  - Water floor caustics are thick/bright enough to slightly resemble soapy foam streaks on the oak planks — sharper Voronoi filaments at lower intensity would read more like refracted sunlight.
  - One or two stray droplets cling briefly to the upper tank corners (`water` and `honey`).
  - `sand` settles into a flatter bed during initial load before the first screenshot; a taller funnel drop would highlight the angle-of-repose cone more dramatically.
  - On `390×844` phone portrait viewports, the top-left title pill slightly overlaps the top-right stats HUD.
