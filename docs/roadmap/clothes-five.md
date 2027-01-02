# Job 436 — Quick Clothes onto Release 129 Base (`feat/clothes-five`)

Branched from `origin/feat/train-129-mends` (`c75bb736c`). Brings the remaining hot-loop speedups and stool placement from `feat/clothes-four` (`accb4d41e`) onto the Job 431 base while keeping every Job 431 mend intact.

## Changes Made

1. **`src/experimental/cloth/dress.ts`**
   - Kept all Job 431 mends: `pinWorldY` skinned from `hang.pin`, precomputed `underCaches` indices, pooled typed buffers & 384 spatial buckets.
   - Ported **inline raw typed-array skinning** into `fillUnderGrid()` (eliminates `THREE.Vector3` / `skinPointInto` / `applyMatrix4` overhead per vertex).
   - Ported **flat typed-array constraint buffers** (`conA/conB/conR`, `bConA/bConB/bConR`) removing JS object indirection in the solver loop.
   - Ported **`recomputeActiveNormals()`** (`activeTris` + `activeNormVerts`), skipping static sleeves/collar/chest on every normal update.
   - Moved `projectCapsules()` / `fillUnderGrid()` / `projectUnderMeshes()` to a single crisp pass after the constraint loop (skipping redundant under-mesh skinning when `seat > 0.25` on open coats).

2. **`examples/studio-person/street.ts`**
   - Kept all Job 431 mends: `seatCollider` scaled by `group.scale` (`thickness` unscaled in meters), `<option>Sit</option>`, `tick()` cycle clock, `?cloth=1` gating on default `Pine jersey`.
   - Ported `accb4d41e` stool placement (`benchCenterZ = -0.26`, `seatedHipZ = -0.20`, `38×34 cm` bench visible in `Rest` and `Sit`, `iterations: 2`).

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
