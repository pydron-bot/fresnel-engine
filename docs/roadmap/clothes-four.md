# Job 386 — Sitting Clothes Final Pass (`feat/clothes-four`, from `feat/clothes-three` `cd12603b3`)

One final pass per `NOTES.md` (`2027-01-01 12:50 UTC`): pin what the body sits on instead of simulating it, place the stool behind her from frame 0, hit the **`4 ms` High / `2 ms` Phone** step budget, and assess sitting honestly against a photograph's logic. Zero changes to games, `sharedPipelines.ts`, `shaderBook.ts`, `shaderBeside.ts`, Mơ, or Night Drive.

## Performance Results (Pure CPU Cloth Step, `vite-node` 60 Hz Continuous)

| Garment & Tier | Job 359 Baseline | Job 386 (`Sit` p50) | Job 386 (`Walk` p50) | Speedup | Budget | Verdict |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| `pleats` High (`10,144` tris, `2,800` active) | `48.49 ms` | **`2.39 ms`** | **`2.87 ms`** | **`20.3×`** | `<= 4.0 ms` | **PASS** |
| `pleats` Phone (`2,272` tris, `448` active) | `5.57 ms` | **`0.65 ms`** | **`0.77 ms`** | **`8.6×`** | `<= 2.0 ms` | **PASS** |
| `overcoat` High (`16,812` tris, `1,365` active) | `16.03 ms` | **`1.80 ms`** | **`1.94 ms`** | **`8.9×`** | `<= 4.0 ms` | **PASS** |
| `overcoat` Phone (`2,396` tris, `126` active) | `1.51 ms` | **`0.18 ms`** | **`0.20 ms`** | **`8.4×`** | `<= 2.0 ms` | **PASS** |

*Note: Full WebGPU frame p50 (rendering + shadows + hair + canvas readback) in headless Chromium on Quadro P1000: `18.1 ms` (`pleats` High), `2.2 ms` (`pleats` Phone), `17.5 ms` (`overcoat` High), `2.0 ms` (`overcoat` Phone), `0` console errors. All `8/8` tests in `clothesThree`, `clothesTwo`, and `studioGarments` pass without changing triangle counts or weakening tests.*

## Changes

- **`src/experimental/cloth/dress.ts`:**
  - **Seated pinning (`seatPin[]`):** Back hip-to-knee vertices blend onto the seat top / thigh underside (`6–10 mm` above `seat.y`) and skip Verlet integration, distance constraints, capsules, and under-mesh projection.
    - `pleats` (`closed: true`): removes the hanging back tail behind the stool; front rows lie across both thighs with one shallow center dip (`~11 mm`) between legs, falling vertically past the knees.
    - `overcoat` (`closed: false`): pins the upper back flat on the seat (`restDrop <= 0.16`) while the coat tail falls straight behind the stool's rear edge (`seat.minZ - 0.018`).
  - **Performance (`8.4×–20.3×` speedup, zero mesh decimation):**
    - Flat `Int32Array`/`Float32Array` constraint buffers (zero JS object indirection).
    - Preallocated `O(1)` `24×48` radial `maxR` lookup table with tight `±1` angular bin dilation (replaced `5×` per-frame JS bucket scans).
    - Single-pass `skinUnderMeshes()` caching vertex world positions once before computing triangle centroids (was calling full `skinPointInto()` with unused `3×3` matrix builds `4×` per vertex), and skipped completely when seated in the open coat.
    - Cached world-space leg capsules once per step; `iterations: 2`; `recomputeActiveNormals()` updating only triangles touching moving vertices (`3.64 ms → 0.29 ms` on `overcoat` High, `1.97 ms → 0.25 ms` on `pleats` High).
- **`examples/studio-person/street.ts`:**
  - Placed the `38 × 34 cm` stool **behind her standing heels from frame 0** (`z = -0.26`, front edge `-0.09`, visible in `Rest` and `Sit`, hidden in `Walk`/`Climb`/`Turn`).
  - Updated `Sit` to translate hips smoothly back onto the stool (`z: 0 → -0.20`), matching `seatCollider` (`minZ: -0.23, maxZ: +0.11, minX: -0.19, maxX: +0.19, thickness: 0.008`), `iterations: 2`.

## Honest Visual Critique & Recommendation

Examined all four 8-view sheets at high resolution (`docs/proof/j386/j386_{pleats,overcoat}_{high,phone}.jpg`) plus both H.264 sitting clips (`j386_{pleats,overcoat}_sit.mp4`, `371 KB` / `396 KB`).

- **What improved clearly:**
  - **Stool placement:** Standing behind her heels from frame 0 in `Standing · side` / `Standing · front` / `Sitting down` / `Sat` / `Standing up` — zero stool-in-shins pop-in.
  - **`pleats` `Sat · side`:** The back tail behind the stool is completely gone and the side lampshade flare is gone; cloth rests cleanly along the seat top and thighs.
  - **`overcoat` `Walk · side` & `Climb · step 2`:** The stiff horizontal rear hem shelf is completely gone; the coat hangs smoothly.
- **What still falls short of a photograph (close sitting):**
  1. **`pleats` `Sat · front`:** Two small dark thigh corners still peek through near the front outer knees (`High`: `p=46`, `Phone`: `p=33`).
  2. **`overcoat` `Sat · side` & `Sat · front`:** The coat drapes over the stool seat like a boxy slipcover around the top edges; two tiny copper lining edges peek at the upper-rear stool edge in `Sat · side`, and the copper back lining sits visible between her knees in `Sat · front`.
  3. **`pleats` `Walking · side`:** At peak stride the trailing calf briefly grazes behind the tight `±1`-bin skirt projection (`High` & `Phone`).
- **Recommendation (per `NOTES.md:576`):** **Keep** the `8.4×–20.3×` `dress.ts` speedups, standing, walking, and climbing, and **close the sitting garment branch here**.
