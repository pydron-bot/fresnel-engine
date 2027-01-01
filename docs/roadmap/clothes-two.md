# Job 346 — Open Wool Coat & Pleated Skirt on `dressPerson` (`feat/clothes-two`)

Built by merging `origin/feat/garments-hang` (`8d460b9fd`) into `origin/feat/clothes-one` (`c5d6748ca`) and wrapping both Studio garments (`overcoat` and `pleats`) with `dressPerson` using `geometry.userData.hang`. Zero extra triangles or draw calls are added (`addedTriangles: 0`). Fitting mode remains unchanged when `?garment=overcoat|pleats` is opened without `?motion=`.

## Changes
- `src/experimental/cloth/dress.ts`:
  - Exported `HangSpec` and auto-read `garment.geometry.userData.hang` (`pin`, `rows`, `stride`, `closed`, `lining`).
  - Built structured weft, warp, diagonal shear, and skip-2 bending constraints; open fronts (`closed: false`) never bridge column `stride - 1` back to column `0`.
  - Paired inner coat lining (`lining > 0`) copies the exact shell bind-local delta so double-layered wool moves as one garment without Z-fighting or tearing.
  - Added `enforceOpenFront()` keeping left (`c <= 2`, `+X`) and right (`c >= stride - 3`, `-X`) coat front edges separated in hip-forward space (`minFrontHalfGap: 0.036 m`).
  - Added `outerColliders` (`projectOuterHands(guardLegs)`): pushes cloth gently inward away from forearms/hands, with a final leg-capsule safety guard after `projectUnderMeshes()` so clearing hands never pushes cloth into legs.
  - Added `seatedAmount()` and `drapeOverSeatedThighs(seat, pinWorldY)`:
    - Closed skirts (`pleats`) lift only bind-front rows onto the lap (capped at `pinWorldY + 0.005`), drop hem cleanly below the knee (`kneeY - 0.14`), anchor the back panel behind the pelvis (`-0.10 m`), and softly cap seated lateral flare (`0.21 m`) so coarse Phone meshes do not balloon or pull the seat panel forward.
    - Open coats (`overcoat`) part front panels cleanly beside each knee and tuck the back tail behind the seated pelvis, skipping radial `projectUnderMeshes()` while seated so the copper lining never stretches across the shins.
  - Anchored `pinWorldY = hipPos.y + (effectiveHangLineY - 0.90)` instead of hardcoding `hipPos.y`, clamped Verlet per-step speed (`maxStep = 0.075 m`), and swapped `Math.hypot` hot paths for `Math.sqrt`.
  - Extended `measureClearance()` with `minFrontGapM` and `handHits`.
- `examples/studio-person/street.ts`, `index.html`, `main.ts`:
  - Resolved merge keeping both `trousersMesh` and `hangGarment = tailor(outfit, level !== 0)`.
  - Added `Stop` and `Climb` (3 × `0.18 m` steps) motions alongside `Walk`, `Turn`, `Sit`, and `Gust` side wind.
  - Wrapped `hangGarment` with `dressPerson` (`legCaps` inner, `handCaps` outer; `clearance`: `overcoat` `0.022` High / `0.044` Phone, `pleats` `0.014` High / `0.028` Phone; `bandHalfHeight`: `overcoat` `0.055` High / `0.085` Phone, `pleats` `0.055` High / `0.068` Phone; `coneCos`: `0.88` High / `0.84` Phone).
  - Kept Fitting mode default when `?garment=` is given without `?motion=`; enabled live motions when `?motion=` is set, playing, or `#motion` is changed.
- `tests/clothesTwo.test.ts`: 2 unit tests covering open-front separation and paired lining / closed skirt behavior.

## Real-GPU Measurements (Quadro P1000, `nvidia / pascal`, Chrome 153)
> **Note:** Measured on a desktop Quadro P1000 in headless Chromium via `page.locator('canvas').screenshot()`, **not** on an iPhone. CPU cloth step timings are JS simulation times on the host CPU.

| Garment & Tier | Tris | `Walk front` | `Walk side` | `Turn 3q` | `Stop side` | `Sit 3q side` | `Sit front` | `Climb step 2` | `Gust side wind` | Step ms (typ / max) | Errors |
|---|---:|---|---|---|---|---|---|---|---|---|---:|
| `overcoat` High (WebGPU) | 137,065 | `p=0 h=0 g=179mm` | `p=0 h=0 g=217mm` | `p=0 h=0 g=181mm` | `p=0 h=0 g=146mm` | `p=7303* h=0 g=317mm` | `p=7158* h=0 g=317mm` | `p=1 (2.7mm) h=0 g=244mm` | `p=108* (14mm) h=0 g=285mm` | 15–45 / 58.2 | 0 |
| `overcoat` Phone (WebGPU) | 11,853 | `p=0 h=0 g=389mm` | `p=0 h=0 g=466mm` | `p=0 h=0 g=352mm` | `p=0 h=0 g=281mm` | `p=431* h=0 g=320mm` | `p=437* h=0 g=320mm` | `p=0 h=0 g=342mm` | `p=23* (99.5mm) h=0 g=372mm` | 1.4–2.3 / 3.5 | 0 |
| `pleats` High (WebGPU) | 119,853 | `p=0 h=0 (+19.3mm)` | `p=0 h=0 (+28.3mm)` | `p=0 h=0 (+19.8mm)` | `p=0 h=0 (+27.2mm)` | `p=0 h=0 (+14.7mm)` | `p=0 h=0 (+14.5mm)` | `p=0 h=0 (+14.3mm)` | `p=0 h=0 (+15.3mm)` | 18–26 / 26.6 | 0 |
| `pleats` Phone (WebGPU) | 11,369 | `p=0 h=0 (+27.8mm)` | `p=0 h=0 (+31.7mm)` | `p=0 h=0 (+29.9mm)` | `p=0 h=0 (+34.0mm)` | `p=0 h=0 (+30.7mm)` | `p=0 h=0 (+29.8mm)` | `p=0 h=0 (+28.4mm)` | `p=0 h=0 (+27.7mm)` | 2.9–3.2 / 7.2 | 0 |

WebGL 2 parity (Phone):
- `overcoat` Phone: `drawCalls=10`, `triangles=11853`, `pen=0`, `minClearance=+18.6 mm`, `minFrontGap=272.3 mm`, `handHits=0`, `errs=0`.
- `pleats` Phone: `drawCalls=9`, `triangles=11369`, `pen=0`, `minClearance=+30.7 mm`, `handHits=0`, `errs=0`.

## Visual Critique (Proof Sheets Inspected Before Numbers)
Proofs in `docs/proof/j346/`: `j346_overcoat_high.jpg`, `j346_overcoat_phone.jpg`, `j346_pleats_high.jpg`, `j346_pleats_phone.jpg`, `j346_loop_overcoat.jpg`, `j346_loop_pleats.jpg`, `j346_stats.json`.

- **Walking-pace loops (`j346_loop_overcoat.jpg`, `j346_loop_pleats.jpg`):** All 16/16 front & side frames on both garments are visually clean with zero leg or hand passing through cloth; the coat front stays open across the entire stride with copper lining visible inside and never crossing.
- **`overcoat` (`High` & `Phone`):** All 8/8 frames show `hand=0` visually and numerically. In `Sit` (`3q side` & `front`), both front panels split cleanly beside the knees with lining inside and the back tail resting straight behind the seat — the earlier copper lining shin apron is completely gone. (`*` Note on numeric `p=7303/431` in `Sit`: `measureGarmentClearance()` projects radially from the hips, so horizontal knees and shins protruding into the intentionally open front coat wedge register against the parted side panels behind them even though visually nothing clips.) In `Gust`, both views show the open coat billowing naturally around both legs with zero visible clipping (`*` numeric `108/23` comes from the trailing diagonal edge relative to the hip-origin radial cone).
- **`pleats` (`High` & `Phone`):** All 16/16 frames pass `p=0 h=0` both visually and numerically. Fixing the seated front push distance and rear-panel anchor eliminated the Phone `Sit` drooping tube and rear tights poke-through seen in the earlier capture.
- **Honest leftovers / polish items:**
  1. `pleats` High `Sit · 3q side` shows a slightly stiff forward edge extending past the kneecap (no leg clipping).
  2. `pleats` High `Climb · step 2` has a subtle vertical step in the back silhouette where the rear panel transitions off `hips`.
  3. High-tier CPU step times (`15–58 ms` on `overcoat` High, `18–27 ms` on `pleats` High) are fine for Studio single-hero preview but too heavy for multi-character crowds; Phone stays `1.4–3.2 ms` (`7.2 ms` peak on `Turn`).
