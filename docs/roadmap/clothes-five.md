# Job 436 — Quick Clothes onto Release 129 Base (`feat/clothes-five`)

Branched from `origin/feat/train-129-mends` (`c75bb736c`). Brings the remaining hot-loop speedups and stool placement from `feat/clothes-four` (`accb4d41e`) onto the Job 431 base while keeping every Job 431 mend intact.

## Changes Made

1. **`src/experimental/cloth/dress.ts`**
   - Kept all Job 431 mends: `pinWorldY` skinned from `hang.pin`, precomputed `underCaches` indices, pooled typed buffers & 384 spatial buckets.
   - Ported **inline raw typed-array skinning** into `fillUnderGrid()` (eliminates `THREE.Vector3` / `skinPointInto` / `applyMatrix4` overhead per vertex).
   - Ported **flat typed-array constraint buffers** (`conA/conB/conR`, `bConA/bConB/bConR`) removing JS object indirection in the solver loop.
   - Ported the **moving-part normal update** (`updateNormals()`), skipping static sleeves/collar/chest on every step.
   - Moved `projectCapsules()` / `fillUnderGrid()` / `projectUnderMeshes()` to a single crisp pass after the constraint loop (skipping redundant under-mesh skinning when `seat > 0.25` on open coats).

2. **`examples/studio-person/street.ts`**
   - Kept all Job 431 mends: `seatCollider` scaled by `group.scale` (`thickness` unscaled in meters), `<option>Sit</option>`, `tick()` cycle clock, `?cloth=1` gating on default `Pine jersey`.
   - Ported `accb4d41e` stool placement (`benchCenterZ = -0.26`, `seatedHipZ = -0.20`, `38×34 cm` bench, `iterations: 2`). The bench shows in `Sit` only (see below).

## Verification

- **Tests:** `npx vitest run tests/j431Train129Mends.test.ts tests/cloth.test.ts tests/studioDress.test.ts tests/studioPersonHair.test.ts` → **62/62 passed** (`j431Train129Mends` 6/6, `cloth` 39/39, `studioDress` 5/5, `studioPersonHair` 12/12).
- **Typecheck:** `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck` → **0 errors** across all 3 `tsc` projects.
- **Quadro P1000 High (`1280×720`, WebGPU, `0` errors, `0` `pipeline creation failed`):**
  - `pleats`: `Rest` `60 ms`, `Walk` `98 ms`, `Climb` `80 ms`, `Sit` `66 ms` (wall incl. 2 full `rAF` frames).
  - `overcoat`: `Rest` `79 ms`, `Walk` `79 ms`, `Climb` `87 ms`, `Sit` `47 ms`.
- **Proof sheet:** [clothes_five_sheet.jpg](../proof/j436/clothes_five_sheet.jpg) (`pleats` & `overcoat` across `REST`, `WALK`, `CLIMB`, `SIT`).

## Honest Visual Check & Closing Sitting

- **Standing, walking, climbing:** clean silhouettes, zero leg poke-through on `pleats` and `overcoat`, front coat flap parts naturally around the striding leg.
- **Sitting (closed):** `pleats` rests squarely on top of the stool with natural drape. On `overcoat · SIT`, the rear top corner of the wooden stool peeks slightly (`~2 cm`) through the back coat panel. Sitting is closed here per Job 436.

## Mends After Review

- **Packed bodies:** `fillUnderGrid()` read raw arrays, so a body with normalized, interleaved or half-float attributes (common in glTF) threw the cloth far out. Such attributes are now unpacked once, and again when they change.
- **Normals:** the coat's lining and the border of the moving part had wrong normals. A step now gives the same normals as `computeVertexNormals` (largest difference measured `6.7e-6`): the first step after a reset counts all of them, later steps only the triangles that move, on top of a stored sum of the still ones.
- **Legs in Run on High:** the legs were sought only down to 3 cm below the *skinned* hem, while the cloth sags lower and a runner's heels kick up right there. `legsToHem` looks as far down as the cloth hangs. It is on for the pleated skirt on High; cloth positions of the coat and of Phone are unchanged to the bit. More solver iterations did not help enough (4 iterations: 56 of 270 frames).

  | Pleated skirt, High, Run | before this job | fast step | mended |
  | --- | --- | --- | --- |
  | 60 fps: frames with a leg through, deepest | 28 of 270, 5.7 cm | 76 of 270, 10.6 cm | 0 |
  | 30 fps: frames with a leg through, deepest | 66 of 150, 30.6 cm | 93 of 150, 30.9 cm | 63 of 150, 3.3 cm |

- **Stool:** in `Rest` its seat reached 10 cm in under the garment (its top 4 cm below the hem) and it vanished with the other arm poses. It now shows in `Sit` only, as before this job.
- **Time of one step** (Node, median of 5 runs, the three versions frame by frame in turn):

  | | before this job | fast step | mended |
  | --- | --- | --- | --- |
  | Pleated skirt, High, Walk / Run | 17.08 / 23.46 ms | 3.96 / 5.61 ms | 4.04 / 5.57 ms |
  | Wool coat, High, Walk / Run | 5.08 / 5.16 ms | 0.82 / 0.81 ms | 0.93 / 0.91 ms |
  | Pleated skirt, Phone, Walk / Run | 2.46 / 2.72 ms | 0.66 / 0.72 ms | 0.67 / 0.73 ms |
  | Wool coat, Phone, Walk / Run | 0.58 / 0.57 ms | 0.08 / 0.08 ms | 0.09 / 0.09 ms |

**Still open:** the High skirt's hem is more ragged than before this job. Neighboring hem points differ by more than 8 cm in height in 25 of 180 frames of Run at 60 fps (0 before this job), 16.3 cm at worst, seen as a square notch. Four solver iterations don't cure it.
