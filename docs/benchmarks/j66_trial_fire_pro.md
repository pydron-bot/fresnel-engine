# Job 66 — Step 1 Trial: Fire Pro (`c284f0b`) on `three@0.186.1` / Quadro P1000

Standalone trial of `dgreenheck/threejs-fire-pro` (`c284f0b`, MIT) running directly on Fresnel Engine's `three@0.186.1` outside the engine (zero install scripts, zero third-party assets, no `GpuProfiler` monkey-patching of `device.createCommandEncoder`).

## Hardware & Environment
- **GPU:** NVIDIA Quadro P1000 (`nvidia`, `pascal`, Vulkan WebGPU)
- **Browser:** Chromium `153.0.0.0` (`--use-angle=vulkan`, `--enable-features=Vulkan,VulkanFromANGLE`, `--enable-unsafe-webgpu`, `--disable-gpu-vsync`)
- **Adapter features:** `shader-f16: false`, `texture-formats-tier1: true`, `texture-formats-tier2: true`, `timestamp-query: true`
- **Host loadavg:** `3.16 2.24 4.10` (part 1), `3.71 2.92 4.18` (part 2)
- **Method:** Separate WebGPU timestamp queries directly on `FluidSimulation.step` (`sim`), `VolumeLighting.encode` (`light`), `VolumeSlices.march` (`slice`), and `WebGPURenderer` `trackTimestamp` (`renderWithFire - baseScene = composite`). No `GpuProfiler` used.

## Compatibility Findings
1. **`three@0.186.1` compatibility:** Builds cleanly under Vite `6.4.6` in `2.6–3.1 s` with **zero** Three.js API errors and **zero** runtime/WGSL errors.
2. **Critical Pascal / non-`shader-f16` blocker:** Upstream Fire Pro requires `shader-f16` and fails at `FluidSimulation.create` on Quadro P1000 (`hasF16: false`). Only **43 lines across 3 shaders** used `f16`:
   - `pressure.wgsl` & `fluid-pressure-buffers.wgsl`: `array<f16>` storage (switched to `array<f32>` fallback when `!device.features.has('shader-f16')`, keeping `f16` on GPUs that support it).
   - `fluid-scalar-transport.wgsl`: `ScalarDonorRange` used `vec3h`/`f16` unnecessarily — it already packs via core WGSL `pack2x16float`/`unpack2x16float`. Switching the struct to `vec3f`/`f32` removes `shader-f16` there with zero memory or quality change.
3. **Thin mesh emitter gotcha:** At `voxelSize: 0.12 m` with `brickSize: 16`, a `0.08 m` tall cylinder disk emitter missed voxel centers in `car_fire_chase14m` (only illuminating behind the box). Mesh emitters must be thicker than `voxelSize`, or use a `sphere`/thick volume emitter.

## Benchmark Results (Median GPU ms, 60 measured frames for fires, 45 for explosions, `errors: []` on all)

| Case | Res | `voxelSize` | `halfRes` | `raySteps` | Sim (p95) ms | Light ms | Slices ms | Composite ms | **Total Draw ms** | **Total Fire ms** | Active Voxels | Mem MiB (sim / render) |
| --- | --- | ---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `campfire_preset` | 1280×720 | 0.02 | true | 128 | 19.87 (26.19) | 2.70 | 7.12 | 2.06 | 11.88 | **31.75** | 1,478,656 | 100.5 (82.9 / 14.5) |
| `campfire_preset` | 1920×1080 | 0.02 | true | 128 | 19.76 (26.23) | 2.77 | 14.97 | 4.19 | 21.94 | **41.70** | 1,478,656 | 118.0 (82.9 / 32.0) |
| `car_fire_008` | 1280×720 | 0.08 | true | 96 | 6.21 (7.28) | 0.78 | 7.53 | 3.43 | 11.73 | **17.93** | 348,160 | 46.2 (31.6 / 14.2) |
| `car_fire_008` | 1920×1080 | 0.08 | true | 96 | 6.14 (7.29) | 0.79 | 15.65 | 7.08 | 23.51 | **29.65** | 348,160 | 63.7 (31.6 / 31.8) |
| `car_fire_010` | 1280×720 | 0.10 | true | 64 | 5.58 (6.40) | 0.70 | 6.87 | 3.54 | 11.11 | **16.69** | 294,912 | 46.1 (31.6 / 14.2) |
| `car_fire_010` | 1920×1080 | 0.10 | true | 64 | 5.55 (6.42) | 0.70 | 14.69 | 7.31 | 22.70 | **28.25** | 294,912 | 63.7 (31.6 / 31.8) |
| `car_fire_012` | 1280×720 | 0.12 | true | 64 | 3.74 (3.78) | 0.51 | 4.66 | 3.53 | 8.69 | **12.43** | 131,072 | 45.7 (31.3 / 14.2) |
| `car_fire_012` | 1920×1080 | 0.12 | true | 64 | 3.73 (3.76) | 0.51 | 10.01 | 7.46 | 17.98 | **21.71** | 131,072 | 63.3 (31.3 / 31.8) |
| `car_fire_chase14m` | 1280×720 | 0.12 | true | 64 | 3.75 (3.85) | 0.51 | 3.46 | 1.58 | 5.55 | **9.29** | 131,072 | 45.7 (31.3 / 14.2) |
| `car_fire_chase14m` | 1920×1080 | 0.12 | true | 64 | 3.74 (3.78) | 0.51 | 7.45 | 3.38 | 11.34 | **15.08** | 131,072 | 63.3 (31.3 / 31.8) |
| `car_fire_016_b8` | 1280×720 | 0.16 | true | 32 | 2.46 (2.78) | 0.33 | 3.94 | 0.78 | 5.04 | **7.50** | 56,832 | 21.0 (6.8 / 14.1) |
| `car_fire_016_b8` | 1920×1080 | 0.16 | true | 32 | 2.42 (2.74) | 0.33 | 8.55 | 1.65 | 10.53 | **12.95** | 56,832 | 38.6 (6.8 / 31.7) |
| `car_fire_010_fullres` | 1920×1080 | 0.10 | false | 64 | 5.84 (6.81) | 0.70 | 0.00 | 37.30 | 38.00 | **43.84** | 294,912 | 32.1 (31.6 / 0.2) |
| `explosion_preset` | 1280×720 | 0.05 | true | 128 | 10.27 (15.12) | 1.01 | 6.22 | 1.11 | 8.34 | **18.61** | 782,336 | 68.4 (54.0 / 14.3) |
| `explosion_preset` | 1920×1080 | 0.05 | true | 128 | 10.09 (14.98) | 1.02 | 12.64 | 2.28 | 15.95 | **26.03** | 782,336 | 86.0 (54.0 / 31.9) |
| `explosion_coarse` | 1280×720 | 0.10 | true | 64 | 3.46 (4.37) | 0.54 | 4.72 | 1.58 | 6.84 | **10.29** | 172,032 | 45.9 (31.6 / 14.2) |
| `explosion_coarse` | 1920×1080 | 0.10 | true | 64 | 3.44 (4.27) | 0.53 | 10.16 | 3.38 | 14.08 | **17.52** | 172,032 | 63.5 (31.6 / 31.8) |

Note: On Quadro P1000 (`!shader-f16`), `f32` pressure buffers double the pressure/divergence pool size relative to `f16` (GPUs supporting `shader-f16` stay on `f16`). Note `totalMem` includes ~`31.7 MiB` at `1920×1080` (`14.1 MiB` at `1280×720`) for the `halfRes` 3D slice target (`rgba16float`).

## Verdict & Proposal
**Stock Fire Pro does NOT fit under `~3 ms` at `1920×1080` on Quadro P1000 for one car-sized fire at `halfResolution` with coarse voxels:**
- Even at `voxelSize: 0.16 m`, `brickSize: 8`, `raySteps: 32`, `14 m` away (`56,832` voxels), total GPU time is **`12.95 ms`** (`2.42 ms` sim + `0.33 ms` light + `8.55 ms` slices + `1.65 ms` composite).
- The dominant bottleneck is **`VolumeSlices.march`**: it dispatches across **100% of the half-res screen** (`960×540`) and writes a `31.7 MiB` 3D slice texture even when the fire covers a small fraction of the viewport.
- **Proposal:** Enable `FireVolume` on **`ultra` only** (never `high`, `phone`, or WebGL 2). During Steps 2–4 integration, also cull/scissor `VolumeSlices` to the projected screen bounds of the active brick boxes (or skip slices when the bounding rect is small) to cut slice cost sharply, and expose `f32` fallback for GPUs without `shader-f16`.

![Step 1 trial proof sheet](j66_proof/j66_step1_trial.webp)
