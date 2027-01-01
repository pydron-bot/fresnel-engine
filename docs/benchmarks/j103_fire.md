# Job 103 — Curbside Volumetric Fire Final Touches (`Ultra` WebGPU only)

Branch: `feat/curbside-fire`
GPU: Quadro P1000 (`1280×720`, Curbside `city`, `tier=ultra`, WebGPU, `f32` fallback)
Verification: `tests/fireVolume.test.ts` (`9/9`), `ERRS []`

## Changes

1. **First `0.4 s` flash, sparks & light (`examples/curbside-city/curbsideFx.ts`):**
   - Kept `this.plume.burst(...)` (flash, sparks, embers, light pulse) AND a crisp short opening `explosion` flipbook (`frameStart: 5, frameEnd: 43, fps: 95`) so the ignition hits hard while the volumetric fireball rises directly out of it.
2. **Wind-leaned, widening smoke (`src/experimental/fireVolume/fireVolume.ts`):**
   - Strengthened wind coupling (`Math.min(9.5, speed * 1.15 + 0.9)`, calm baseline `0.35`), widened turbulence (`strength: 4.4, scale: 3.4`), raised vorticity (`8.6`), lowered buoyancy (`5.2`) and smoke dissipation (`0.26`) so plumes lean diagonally and broaden with height instead of rising as a vertical chimney.
3. **Seamless `+8 s` smoke sprite handover (`examples/curbside-city/curbsideFx.ts`):**
   - Tracked `handovers` per explosion burst and smoothly emitted lingering wind-drifted smoke puffs (`system.smoke.puff`) from `+4.4 → +12.0 s` as the volumetric grid fades to `0` voxels.
   - Kept `loadFireVolume` strictly guarded to `ultra` WebGPU only.

## Quadro P1000 Measurements (`1280×720`, `windX = 6.5 m/s`, `ERRS []`)

| Series | `t` (s) | Base GPU (ms) | Total GPU (ms) | Δ GPU (ms) | Active Voxels | Memory (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Day ON | 1.04 | 10.11 | 10.87 | +0.76 | 240,128 | 34.11 |
| Day ON | 2.01 | 10.11 | 11.00 | +0.89 | 256,000 | 34.11 |
| Day ON | 3.82 | 10.11 | 11.20 | +1.09 | 256,000 | 34.11 |
| Day ON | 8.78 | 10.11 | 10.72 | +0.60 | 0 | 20.05 |
| Day OFF | 1.14 | 9.40 | 10.52 | +1.12 | 0 | 0.00 |
| Day OFF | 9.05 | 9.40 | 10.73 | +1.33 | 0 | 0.00 |
| Night ON | 0.99 | 10.73 | 11.36 | +0.63 | 96,256 | 34.11 |
| Night ON | 1.83 | 10.73 | 11.66 | +0.92 | 195,584 | 34.11 |
| Night ON | 9.23 | 10.73 | 11.32 | +0.58 | 0 | 20.05 |

## Full-Size Proof Images (`1280×720`)

- **Day ON:** [`+0.15 s`](./j103_proof/j103_day_on_t0p15.webp) · [`+1.0 s`](./j103_proof/j103_day_on_t1.webp) · [`+3.0 s`](./j103_proof/j103_day_on_t3.webp) · [`+8.0 s`](./j103_proof/j103_day_on_t8.webp)
- **Day OFF:** [`+0.15 s`](./j103_proof/j103_day_off_t0p15.webp) · [`+8.0 s`](./j103_proof/j103_day_off_t8.webp)
- **Night ON:** [`+0.15 s`](./j103_proof/j103_night_on_t0p15.webp) · [`+1.0 s`](./j103_proof/j103_night_on_t1.webp) · [`+8.0 s`](./j103_proof/j103_night_on_t8.webp)

## Verdict

All three requested touches land cleanly: `+0.15 s` hits with crisp spark streaks and ignition flash (day and night), `+1.0 s` and `+3.0 s` rise and lean naturally with the wind while widening into billowing soot-wrapped fire, and `+8.0 s` hands off cleanly to drifting lingering smoke sprites matching `OFF` as active voxels drop back to `0`.
