# Everyday Finished-Garment Cloth Wrapper (Job 319 Redo)

Branch: `feat/clothes-one` (rebased onto `origin/feat/people-5` @ `0d1ee9eb2`, fast-forward merge commit — zero force push; all 3 v1 made-up outfits removed).

> **Hardware note:** All captures and timings were measured on a **Quadro P1000** (`nvidia / pascal`, Chrome 153, Linux Vulkan WebGPU / WebGL 2). **A Quadro P1000 is not an iPhone.**

## What changed

1. **No tailoring, no added geometry (`+0` triangles, `+0` draw calls):**
   - `dressPerson(garment: THREE.SkinnedMesh, opts)` in [`src/experimental/cloth/dress.ts`](../../src/experimental/cloth/dress.ts) wraps **any finished `SkinnedMesh` garment** (its own sleeves, front, collar, UVs, and bound `Skeleton`).
   - Moves **only** non-sleeve vertices below `hangLineY` (`1.09 m` in bind-local Y on `people-5` jackets), smoothly blended into the upper skinned mesh over **`blendHeight = 0.08 m`** (`8 cm`, `smoothstep`).
   - Sleeves, cuffs, hands, neck, and head are excluded via bone weights (`excludeBones`).
   - World-space Verlet displacement is transformed back through `meshWorld⁻¹` and the inverse 3×3 linear skin matrix `(bindMatrixInverse * M_bone * bindMatrix)⁻¹` into bind-local `attributes.position` — works identically on WebGPU and WebGL 2.
2. **Clearance against what she actually wears (not capsules alone):**
   - `projectUnderMeshes` and `measureGarmentClearance` skin the actual posed under-mesh (`Street clothes` trousers/jeans/slacks, including triangle centroids) and index them in a 2D `(yBand, angleBin)` spatial grid (`12 × 32` buckets).
   - Optional `colliders` (`createHumanoidClothColliders`) remain as secondary coarse thigh backup.
3. **Tested on `feat/people-5`'s 3 finished jackets (`sienna`, `petrol`, `cornflower`):**
   - Zero edits to face, neck, hair, `wardrobe.ts`, `body.ts`, or `cast.ts`.
   - `examples/studio-person/street.ts` wraps `Pine jersey` with `dressPerson` (`underMeshes: [trousersMesh]`, `hangLineY: 1.09`, `blendHeight: 0.08`, `clearance: 0.01`, `bandHalfHeight: 0.055`, `coneCos: 0.88`), adds progressive `Sit` posture (`index.html`), and syncs `skeleton.update()` + `boneTexture.needsUpdate = true` on mode switches.
   - Ready directly for Studio's Job 342 long open coat and skirt with tights (pass the finished `SkinnedMesh` + `hangLineY` + `underMeshes`).

## Verification (`144 / 144` frames, `0` leg through cloth)

Audited `sienna`, `petrol`, and `cornflower` × `high` & `phone` × `Walk` / `Turn` / `Sit` × `8` frames each (`144` posed frames, wind `35%`, `docs/proof/j319/j319_clothes_one_v2_proof.jpg`, `docs/proof/j319/j319_v2_stats.json`):

| Person | Tier | Triangles (`< 12,000` phone) | Active verts | `Walk` maxPen / minClr | `Turn` maxPen / minClr | `Sit` maxPen / minClr | Phone steady `step` (ms) | Errors |
| --- | --- | ---: | ---: | --- | --- | --- | ---: | ---: |
| `sienna` | high | `109,749` (`+0`) | `2,754` | `0` / `7.87 mm` | `0` / `8.39 mm` | `0` / `0.25 mm` | `61.5–186.6 ms` | `0` |
| `sienna` | phone | **`11,953` (`+0`)** | `189` | `0` / `8.00 mm` | `0` / `10.52 mm` | `0` / `7.25 mm` | `3.7–11.6 ms` (init `33.6`) | `0` |
| `petrol` | high | `144,021` (`+0`) | `2,754` | `0` / `4.22 mm` | `0` / `20.59 mm` | `0` / `8.46 mm` | `72.5–411.7 ms` | `0` |
| `petrol` | phone | **`11,977` (`+0`)** | `189` | `0` / `7.42 mm` | `0` / `14.59 mm` | `0` / `6.19 mm` | `6.7–7.9 ms` (init `17.3`) | `0` |
| `cornflower` | high | `147,973` (`+0`) | `2,754` | `0` / `10.26 mm` | `0` / `15.11 mm` | `0` / `3.96 mm` | `107.1–274.3 ms` | `0` |
| `cornflower` | phone | **`11,981` (`+0`)** | `189` | `0` / `9.69 mm` | `0` / `12.94 mm` | `0` / `5.03 mm` | `6.4–6.6 ms` (init `16.7`) | `0` |

- **All `18 / 18` rows (`144 / 144` frames): `maxPen = 0`, `maxDepth = 0 mm`.**
- **WebGL 2 parity (`sienna phone Sit`):** `backend: "WebGL 2"`, `tris: 11,953`, `pen: 0`, `minClrMm: 25.42`, `errs: 0`.
- **`node scripts/studio-walk.mjs sienna petrol cornflower`:** PASS (`phone` counts `11,953`, `11,977`, `11,981`, all `< 12,000`, `drawCalls <= 12`).
- **Unit tests & types:** `tests/clothesOne.test.ts` `1/1` PASS, `tests/apiSurface.test.ts` `12/12` PASS, `typecheck` PASS (all 3 tsconfigs).

> **Honest note on CPU cost & silhouette:** On `high`, `Pine jersey` has `2,754` active hanging verts and `Street clothes` emits `1,110–2,416` sampled points including triangle centroids, so `step()` runs `61–412 ms` on CPU in JS (intended for portrait/offline/close inspection; game crowds should use a coarser cloth proxy or the phone mesh where steady `step` is `3.7–11.6 ms`). Visually, the wide bent jeans thighs push the hem of `sienna`'s fitted jacket slightly outward in `Sit front` so the denim stays clear.
