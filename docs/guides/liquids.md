# Liquids (`src/experimental/liquids/`)

Interactive tabletop MLS-MPM liquid & granular solver for Fresnel Engine (`layer: 'experimental'`).
Open the showcase page at `examples/features/liquids/index.html` (`?mat=water|honey|slime|snow|sand`, `?tier=phone|low|medium|high|ultra`, `?backend=webgpu|webgl`, `?tilt=-28..28`, `?drop=ball|duck|crate`).

## Overview

- **One unified MLS-MPM solver** (`wgslSolver.ts`, core WebGPU `atomic<i32>` fixed-point — zero float-atomic extensions needed, **6 storage buffers total** so it fits strictly within WebGPU's 8-buffer baseline stage limit) drives all five materials from uniform parameters:
  - **Water**: low-viscosity Tait EOS fluid, crystal refraction, Beer-Lambert absorption, live caustics on the oak tabletop, and aerated white foam crests.
  - **Honey**: viscous folding ribbons, rich amber subsurface glow, golden caustics, and sticky wall drag.
  - **Slime**: cloudy viscoelastic gel with cohesion pull and gentle wobble memory.
  - **Snow**: singular-value compression/stretch clamp + hardening so blocks pack and fracture.
  - **Sand**: Drucker-Prager friction cone projection that flows into a matte angle-of-repose pile with zero mirror reflection.
- **Switching materials compiles `0` pipelines** (`pipelinesCreatedOnSwitch === 0`).
- **Fixed timestep with graceful slowdown**: when a frame runs long, `timeScale` lowers smoothly instead of exploding.
- **Zero per-frame CPU allocations** and **no blocking GPU readback**: floating-body buoyancy impulses (`ball`, `duck`, `crate`) read back asynchronously 1–2 frames late via double-buffered staging buffers.
- **Screen-space surface** (`wgslRender.ts`): strided top-down shadow/caustics map (`256×256`), instanced sphere depth (`r32float`), additive thickness/foam/seed (`rgba16float`), separable bilateral depth smoothing (erases individual particle silhouettes), refraction + Fresnel sky/window highlights, matte granular shading for snow/sand, depth occlusion against opaque objects, and alpha-blended glass basin walls.
- **Lost-device recovery & disposal**: listens to `device.lost`, rebuilds resources/pipelines automatically, and destroys every buffer, texture, query set, and device on `dispose()`.
- **Honest WebGL 2 fallback** (`webglLiquids.ts`): runs the matching `CpuLiquidSolver` (`2,000–3,400` particles calculated on CPU) with the same tabletop, glass basin walls, and floating objects, clearly badged as `WebGL 2 CPU`.

## Quick Usage

```ts
import { WebGpuLiquids } from 'fresnel-engine/experimental/liquids';

const liquids = new WebGpuLiquids(canvas, 'high', (lost) => {
  banner.style.display = lost ? 'flex' : 'none';
});
await liquids.init();

liquids.setMaterial('honey'); // 'water' | 'honey' | 'slime' | 'snow' | 'sand'
liquids.dropFloater('duck');  // 'ball' | 'duck' | 'crate'
liquids.tiltX = 0.25;         // radians

function frame(dt: number) {
  liquids.stepAndRender(dt);
  requestAnimationFrame(() => frame(1 / 60));
}
```

## Tier Budgets

| Tier | Grid | WebGPU Particles | WebGL 2 CPU | Surface Scale |
|---|---|---|---|---|
| `phone` | `40×24×25` | `16,384` | `2,000` | `0.45` |
| `low` | `36×22×22` | `12,288` | `2,000` | `0.45` |
| `medium` | `52×30×32` | `32,768` | `2,600` | `0.50` |
| `high` | `56×34×34` | `65,536` | `3,000` | `0.45` |
| `ultra` | `72×42×44` | `163,840` | `3,400` | `0.40` |

## Tests

Run `npx vitest run tests/liquids.test.ts` (verifies tier budgets, mass conservation & basin bounds across all 5 materials, still-water calm, and 10,000 fixed steps with zero NaNs).
