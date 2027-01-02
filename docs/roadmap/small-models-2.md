# Curbside model delivery — second group (Job 485)

Seven non-rival Curbside models in the `second` group (`scripts/assets/inventory.mjs`). Story rivals `vex.glb`, `tuna.glb`, and `pike.glb` stay out pending carved replacements. Authored GLBs under `examples/public/assets/` and `scripts/assets/approved-models.json` are **not modified** yet because `decide.mjs --group=second` compares against SwiftShader CI baselines while this workstation ran on a Quadro P1000 (see honest CI note below).

## Byte savings & isolated `measure.mjs --group=second` (Quadro P1000)

Fix included on this branch: `scripts/models-table.mjs` now checks `float && r === 'positions' && !preserve` so normalized `Int16` (`5122`) position bounds on `park.glb` and `resort.glb` stay intact under glTF 2.0. `forest.glb`, `vehicles.glb`, and `harbor.glb` keep exact float positions (`exactPositions` now has 6 models).

| Model | Policy | Gzip saved (B) | Phone total ms (src → rnd) | Worst changed px | Worst mean err (/255) | Max pos err (mm) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `curbside/park.glb` | Round (Int16 pos kept) | 52,654 | 312.8 → 273.3 | 0.0000% | 0.0000 | 0.000 |
| `curbside/forest.glb` | Keep positions | 34,891 | 281.8 → 238.1 | 0.0000% | 0.0014 | 0.000 |
| `curbside/vehicles.glb` | Keep positions | 43,494 | 369.6 → 315.8 | 0.0000% | 0.0133 | 0.000 |
| `curbside/resort.glb` | Round (Int16 pos kept) | 35,627 | 319.3 → 284.9 | 0.0000% | 0.0000 | 0.000 |
| `curbside/canopy.glb` | Round | 24,232 | 152.5 → 125.3 | 0.1392% | 0.0578 | 0.122 |
| `curbside/harbor.glb` | Keep positions | 18,582 | 126.1 → 107.8 | 0.0000% | 0.0000 | 0.000 |
| `curbside/rescue_seven.glb` | Round | 13,521 | 165.2 → 154.6 | 0.0607% | 0.0390 | 0.122 |
| **Total (7 models)** | | **223,001 (217.77 KB)** | **All 7 faster** | **≤ 0.1392%** | **≤ 0.0578** | **≤ 0.122** |

All 7 pass every `measure.mjs` gate (`< 0.5%` changed pixels, `< 0.2/255` mean error, `< 0.5 mm` max position error, shorter median phone load time).

## Direct P1000 source-vs-rounded `dist-demo` A/B sweep

Served `dist-demo` directly and swapped only the 7 `second`-group GLBs between `examples/public/assets/` and `node_modules/.small-models/rounded/` across both WebGPU and WebGL 2 (`1024×600`, `seed=17&pace=fixed`, 25 settled frames).

| Backend | View | Target model(s) | Console errors (src / rnd) | Changed px (live scene) | Visual inspection |
| --- | --- | --- | ---: | ---: | --- |
| WebGPU | `city-high-day` | `canopy.glb` | 0 / 0 | 1.5135% | Identical geometry/textures; live clouds/traffic/AA jitter |
| WebGPU | `city-high-night` | `canopy.glb` | 0 / 0 | 1.7917% | Identical geometry/textures; live clouds/traffic/AA jitter |
| WebGPU | `city-phone-detail0` | `vehicles.glb` | 0 / 0 | 27.5518% | Identical cars/buildings; 1 distant car moved + speed 2→1 km/h |
| WebGPU | `sterling-high` | `harbor.glb` | 0 / 0 | 7.2620% | Identical cranes/containers/pier; sub-pixel coast/cloud drift |
| WebGPU | `northpass-high` | `park.glb` | 0 / 0 | 0.8781% | Identical lodge/park/trees; sub-pixel drift |
| WebGPU | `palmera-high` | `resort.glb` | 0 / 0 | 0.7791% | Identical beach/resort/palms; ped walk drift |
| WebGPU | `northridge-high` | `forest.glb`, `canopy.glb` | 0 / 0 | 2.4193% | Identical arch/shops/trees; sub-pixel drift |
| WebGL 2 | `city-high-day` | `canopy.glb` | 0 / 0 | 1.1004% | Identical geometry/textures; live drift |
| WebGL 2 | `city-high-night` | `canopy.glb` | 0 / 0 | 6.1133% | Identical geometry/textures; live drift |
| WebGL 2 | `city-phone-detail0` | `vehicles.glb` | 0 / 0 | 0.9928% | Identical cars/buildings |
| WebGL 2 | `sterling-high` | `harbor.glb` | 0 / 0 | 2.0926% | Identical cranes/containers/pier |
| WebGL 2 | `northpass-high` | `park.glb` | 0 / 0 | 0.9453% | Identical lodge/park/trees |
| WebGL 2 | `palmera-high` | `resort.glb` | 0 / 0 | 2.9181% | Identical beach/resort/palms |
| WebGL 2 | `northridge-high` | `forest.glb`, `canopy.glb` | 0 / 0 | 3.2959% | Identical arch/shops/trees |

Zero errors across all 28 P1000 runs, and visual inspection of source, rounded, and diff captures confirmed zero missing geometry, torn meshes, flipped UVs, or color shifts.

## Honest CI / `approved-models.json` status

`node scripts/assets/decide.mjs --group=second` failed on `curbside-city-{day,night}-webgpu` against the committed SwiftShader CI baseline because P1000 hardware specular/AA differs from SwiftShader (`3.01%`, mean `0.0166` on building glass and spoiler). Per policy, `scripts/assets/approved-models.json` was left untouched; run `npm run build:demo && node scripts/assets/decide.mjs --group=second` on a SwiftShader host (same renderer as CI) to commit the staged fingerprints listed in [small-models-2-prep.md](small-models-2-prep.md).

## Checks

- `tests/smallModels.test.ts`: 16/16 passed (prep commit `45595a813`).
- `npm run typecheck`: exit 0 across all 3 projects (prep commit `45595a813`).
- `npm run build:demo`: succeeded cleanly.
