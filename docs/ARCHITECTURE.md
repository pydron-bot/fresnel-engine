# @render-lab/engine — Architecture & Roadmap

This document maps how Render Lab's proven WebGPU/TSL and WebGL 2 graphics stack becomes a clean, modular Three.js game engine usable across existing games (`curbside`, `tethered`) and new open-world projects.

## Design Principles

1. **Dual-Backend First:** Existing production games run on `WebGLRenderer` (zero rewrite risk), while new games run on `WebGPURenderer` + TSL with automatic WebGL 2 fallback. Core rendering improvements ship as clean GLSL/Pass modules *and* TSL nodes.
2. **Hardened Against Real-Hardware Traps:** Every module bakes in lessons from Blackwell, Intel Xe, Quadro Vulkan, M1 iPad, and iPhone 15 Pro (16-sampler caps, `holdShadows`, `loadOp: 'clear'` scissor clears, `LensflareMesh` TAAU bounds, `GTAONode` NaN clamp, `visualViewport` mobile resize, async GPU disposal).
3. **Zero Scene Coupling:** No hardcoded coordinates, plaza bounds, or global settings bags — every system accepts clean typed configs and exposes `update(dt, ctx)` and `dispose()`.
4. **Draw-Call Discipline:** Instancing, merged static batches, `CompressedArrayTexture` (KTX2 BC7/ASTC), and tier-gated post passes by default.

## Package Roadmap

### Phase 1 — Rendering & Core Foundation (Implemented in `v0.1.0`)
- `core/loop`: Fixed-timestep (`60 Hz`) simulation scheduler + interpolated rendering.
- `core/quality`: 5-tier preset profiles + iOS/iPadOS/desktop DPR & viewport guards.
- `render/webgl`: `EnergyBloomPass` (CoD:AW Karis bloom), `agxGlsl`, `surfaceGlsl` (Hex-tiling, Specular AA, Metamaterial car paint, Retroreflection, Physical wet puddles, Silhouette rim), `skyIbl` (Time-of-day PMREM baker).
- `render/webgpu`: Hardened `WebGPURenderer` limit probe, `holdShadows`, `LensflareMesh` sub-res guard, async CSM disposal.

### Phase 2 — World, Physics & Asset Modules (Next)
- `@render-lab/nature`: Decoupled CDLOD quadtree + 3-tier VT terrain, Crest multi-cascade water + buoyancy/wake, Hillaire physical sky + volumetric clouds + Froxel fog, octahedral tree impostors, unified curl-noise wind.
- `@render-lab/physics`: Rapier/Jolt WASM rigid-body & vehicle wrapper + Render Lab's Verlet cloth, analytic 2-bone IK & interactive ragdoll blend layer.
- `@render-lab/assets`: glTF + Draco/Meshopt + KTX2 streaming loader with offline impostor & BC7/ASTC baking CLI.

### Phase 3 — Playable Vertical Slice
- Build a compact alpine open-world driving + sailing + on-foot exploration game directly on `@render-lab/engine` to stress-test every runtime API, asset pipeline, and mobile performance budget end-to-end.
