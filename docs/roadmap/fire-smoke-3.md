# Job 433 — Fire Close By (`feat/fire-smoke-3`)

Branched from `feat/fire-smoke-2` (`51cf4d4d9`). Tested on **NVIDIA Quadro P1000** (Pascal, no `shader-f16`, Vulkan WebGPU, `1920×1080`, Ultra tier).

## Changes Made

1. **Edge fade (`src/experimental/fireVolume/engine/shaders/volumeBricks.ts`, `volumeMarch.ts`, `volumeSlices.ts`)**
   - Added `fireProEdgeFade(pages, box, shift, cell)`: smooth `1.5`-voxel smoothstep taper on smoke (`f.x`), heat (`f.y`), and flame life (`f.z`) across both the outer cluster box's open faces (leaving `y <= 0.01` open so flames stay flush on the emitter/car) and any missing-neighbor active brick face. Interior voxels skip all page-table lookups.
   - **Edge root cause in Job 367 pictures:**
     - `blast 6m t=4s` **two upright lines in the sky:** the **outer cluster box's vertical faces** (clamped in `fireProField()` to `[box.origin*size + 0.5, (box.origin+box.size)*size - 0.5]` with zero taper while the explosion plume expanded against the box wall).
     - `burn 6m` **curved edge at top right:** a **missing-neighbor active brick boundary** where the sparse brick allocator stopped while adjacent smoke density remained nonzero.

2. **Close-range advected rim detail (`src/experimental/fireVolume/engine/shaders/volumeMarch.ts`, `sceneVolume.ts`, `volumeSlices.ts`, `VolumeSlices.ts`, `SceneVolumeRenderer.ts`)**
   - Bound `@binding(10) velocityField` and `velocityDivisor` (`params.picture.z`) to the half-resolution slice compute shader.
   - Added compact branchless 3D hash noise + 2-octave fBm (`fireProFbm2`) with dual-phase flow advection (`fireProApplyDetail`), driven strictly by simulated `vel` (`time` enters only through `vel` advection; inactive phase skipped when `blend < 0.08` or `> 0.92`).
   - Faded smoothly in below `12 m` (`detailW = smoothstep(12.0, 4.0, length(p - ray.origin))`, strictly `0` at `>= 12 m` so `20 m` retains its distant silhouette).
   - Early-exits before sampling `velocityField` or running noise when `eFade <= 0.01` or when inside the dense core (`smokeRim <= 0.01 && flameRim <= 0.01`). Uses contrast-shaped `billow = smoothstep(0.24, 0.80, n)` to carve thin flickering flame tongues and plump cauliflower smoke rims.

3. **Blackbody temperature ramp (`src/experimental/fireVolume/engine/shaders/fireEmission.ts`, `fireVolume.ts`)**
   - Raised `temperature` from `2450 K` to `4400 K` and tuned `baseBrightness` from `1.45` to `1.20`.
   - Combined `heat` and `flameLife` so the Planck LUT spans from dark crimson tips (`~850–1500 K`), through vivid orange mid-body (`~1800–2600 K`), to warm near-white hot core/foot (`~3800–4400 K`).
   - **Color-calibration fix discovered during visual inspection:** Raw `exp2(spectrum.a)` reaches `1024×` at `4400 K` (relative to `1800 K`), blowing out the night feature page; uniform `0.20×` compression across negative `log2` values then lifted cool `< 1500 K` smoke into a pinkish haze in Curbside daylight. The final asymmetric curve keeps steep Planck falloff below `1800 K` (`spectrum.a * 0.72`, clamped `-12.0`) while compressing positive HDR radiance above `1800 K` (`spectrum.a * 0.19`, clamped `2.2`): charcoal smoke at the rim, deep red tips, rich orange body, and near-white foot without whiteout.

## Proof Sheets

- [fire_distances_before_after.jpg](../proof/j433/fire_distances_before_after.jpg) — feature page `burn` at `3, 6, 12, 20 m` (`t = 6 s`, Ultra WebGPU, before vs after)
- [fire_blast_night_before_after.jpg](../proof/j433/fire_blast_night_before_after.jpg) — feature page `blast 6 m t = 4 s`, `burn 6 m night t = 6 s`, and Curbside Ultra `day/night 6 m` (before vs after)
- [curbside_ultra_burning_car.jpg](../proof/j433/curbside_ultra_burning_car.jpg) — Curbside Ultra burning car at `6, 12, 25 m`, day and night (`vox = 56,832`)

## Before vs After Measurements (Quadro P1000, Ultra WebGPU, `1920×1080`)

| Case | Mean ms (B → A) | Δ Mean | p50 ms (B → A) | GPU Total (B → A) | Half-Res March (B → A) | Δ Half-Res | Voxels (B → A) | PipeFail |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| `burn_3m` | 44.13 → 47.58 | +3.45 | 45.10 → 48.10 | 36.23 → 39.69 | 1.248 → 2.569 | +1.321 | 47,616 → 47,616 | false |
| `burn_6m` | 42.32 → 45.14 | +2.82 | 42.50 → 44.60 | 33.92 → 35.90 | 1.570 → 2.612 | +1.042 | 47,616 → 47,616 | false |
| `burn_12m` | 41.14 → 41.80 | +0.66 | 40.40 → 42.50 | 32.22 → 33.45 | 0.964 → 1.343 | +0.379 | 47,616 → 47,616 | false |
| `burn_20m` | 40.69 → 41.57 | +0.88 | 41.40 → 42.10 | 32.19 → 32.95 | 1.426 → 1.780 | +0.354 | 47,616 → 47,616 | false |
| `blast_6m_4s` | 42.26 → 44.88 | +2.62 | 42.30 → 44.20 | 33.55 → 36.12 | 1.397 → 2.762 | +1.365 | 47,616 → 47,616 | false |
| `burn_6m_night` | 41.85 → 44.88 | +3.03 | 42.90 → 44.60 | 33.79 → 35.99 | 1.489 → 2.609 | +1.120 | 47,616 → 47,616 | false |
| `curb_day_6m` | 39.01 → 39.94 | +0.93 | 38.80 → 39.80 | 31.00 → 32.13 | 0.929 → 1.167 | +0.238 | 56,832 → 56,832 | false |
| `curb_day_12m` | 34.07 → 38.29 | +4.22\* | 33.40 → 38.40 | 24.86 → 30.47 | 0.012 → 0.797 | +0.785\* | 0 → 56,832\* | false |
| `curb_day_25m` | 32.12 → 35.29 | +3.17\* | 32.20 → 35.20 | 23.07 → 27.28 | 0.000 → 0.377 | +0.377\* | 0 → 56,832\* | false |
| `curb_night_6m` | 41.69 → 41.75 | +0.06 | 41.60 → 42.40 | 34.43 → 33.78 | 1.003 → 1.111 | +0.108 | 56,832 → 56,832 | false |
| `curb_night_12m` | 37.10 → 40.67 | +3.57\* | 37.20 → 41.50 | 28.15 → 32.72 | 0.106 → 0.767 | +0.661\* | 0 → 56,832\* | false |
| `curb_night_25m` | 33.83 → 37.48 | +3.65\* | 33.90 → 36.70 | 25.30 → 29.50 | 0.000 → 0.376 | +0.376\* | 0 → 56,832\* | false |

*\*In the `before` run, `curb_*_12m` and `curb_*_25m` reused the same burning car until it burned out (`vox = 0`). The `after` run blasted a fresh car per distance so every Curbside distance was measured live at `56,832` active voxels.*

## Honest Notes & Verification

- **Budget assessment (`<= +1.5 ms at 6 m`):**
  - The **half-resolution volume march pass itself** stayed under `+1.5 ms` on every `6 m` case (`+1.042 ms` feature burn, `+1.120 ms` feature night, `+1.365 ms` feature blast, `+0.238 ms` Curbside day, `+0.108 ms` Curbside night).
  - Curbside total frame mean stayed well under budget (`+0.93 ms` day `6 m`, `+0.06 ms` night `6 m`).
  - **Over budget on feature page total frame mean:** `burn_6m` mean moved `+2.82 ms` (`gpuTotal +1.98 ms`) and `burn_6m_night` moved `+3.03 ms` (`gpuTotal +2.20 ms`). Roughly `+0.9–1.2 ms` came outside the half-res pass (renderContext/composite variance — note `burn_20m` moved `+0.88 ms` mean / `+0.76 ms` gpuTotal even though `detailW = 0` at `>= 12 m`).
- **Visual defects remaining:** A faint vertical shadow seam remains at the far right edge of `burn_12m` (outer box edge seen tangentially past the `1.5`-voxel fade). The car explosion fireball in Curbside Ultra (`day` and `night`) is noticeably richer with deep charcoal soot and vivid orange-amber tongues; zero pink haze remains.
- **Console errors:** `0` WebGPU/shader errors, `pipeFail=false` across all 12 shots. `burn_3m` reported `1` pre-existing `404 (Not Found)` on both before and after.
- **Tests:** `npx vitest run tests/fireVolume.test.ts tests/fireVolumeLayer.test.ts` → **35/35 passed** (zero tests modified).
