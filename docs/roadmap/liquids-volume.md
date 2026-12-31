# Liquids Water Volume Preservation — Job 276 (`feat/liquids-volume`)

Branched from `origin/feat/liquids` (`0bb04d7a3`, Round 3). Fixes water losing height/volume when thrown about (`addWave()` + heavy `±28°` sloshing). Zero extra GPU passes, zero extra buffers, zero changes to Honey, Slime, Snow, or Sand.

## Root causes

1. **MLS-MPM compressibility drift (`src/experimental/liquids/wgslSolver.ts`):** `newJ = J * (1 + dt * trace(C))` drifted without referencing true grid density, and water Tait pressure capped at `64.0`, letting slammed corners stay permanently squashed.
2. **Height-field mass loss (`src/experimental/liquids/waterMesh.ts`):** `extractHeight` ignored column mass `mSum` and dropped sparse upper splash layers below a hardcoded `thresh = 0.28`, causing visible depth collapse during energetic sloshing.

## Fix

- **`src/experimental/liquids/gpuLiquids.ts`:** pass rest grid density `rho0 = gpuParticles / ((nx - 3) * (nz - 3) * (restHeight / dx))` in `P.pad0.y` (`sd[37]`) and `restHeight` in `P.pad0.z` (`sd[38]`), plus an on-demand zero-cost `measureHeight()` readback helper (`COPY_SRC` on `waterHeightA`, exposed as `window.__liquids.measureHeight()`).
- **`src/experimental/liquids/wgslSolver.ts`** (`matKind == 0` water only): raise water pressure cap `64 → 140` and accumulate grid density `rho` inside `g2p`'s existing 3×3×3 loop to gently anchor `J` toward `rho0 / rho` (`mix = 0.15`).
- **`src/experimental/liquids/waterMesh.ts`:** scale threshold to `rho0 * 0.14`, include `iy = 1`, compute mass-conserving column depth `massH = (mSum / rho0) * dx`, and blend `mix(massH, topH, 0.18)` so mean depth tracks total particle mass while empty floor cells stay dry.

## Quadro P1000 stress test (`1280×720`, High, WebGPU, `65,536` pts, `0` NaNs, `0` errors)

| Phase | BEFORE `meanH` | % of initial | AFTER `meanH` | % of initial | GPU ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| `1_settled_initial` | `0.3898 m` | `100.0%` | **`0.3942 m`** | `100.0%` | `4.30` |
| `2_wave1_tilt_pos28` | `0.3877 m` | `99.5%` | **`0.3887 m`** | **`98.6%`** | `4.39` |
| `3_wave2_tilt_neg28` | `0.2701 m` | `69.3% (-30.7%)` | **`0.3765 m`** | **`95.5% (-4.5%)`** | `4.82` |
| `4_wave3_tilt_pos26` | `0.3380 m` | `86.7% (-13.3%)` | **`0.3828 m`** | **`97.1% (-2.9%)`** | `4.41` |
| `5_wave4_tilt_neg26` | `0.3212 m` | `82.4% (-17.6%)` | **`0.3700 m`** | **`93.9% (-6.1%)`** | `4.41` |
| `6_after_slosh_settled` | `0.2905 m` | `74.5% (-25.5%)` | **`0.3959 m`** | **`100.4% (+0.4%)`** | `4.75` |

- **Tests:** `vitest run tests/liquids.test.ts` `4/4`.
- **Proof sheet:** [`docs/proof/j276/j276_liquids_volume_proof.jpg`](../proof/j276/j276_liquids_volume_proof.jpg).
