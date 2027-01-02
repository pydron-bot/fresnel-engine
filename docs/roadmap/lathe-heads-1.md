# Job 432 — Deer-Family Heads, Shark Tail Fin & Humpback Body v2 (`feat/lathe-heads-1`)

Branched from `feat/lathe-animals-2` (`b0fd106ab`). **Zero models placed into any game.** All `~/bloodlathe/studio/creatures/` backups were restored after building.

## Summary & Honest Verdict

| Model | Result | Size / Tris | Match / Eyes | Verdict |
| --- | --- | --- | --- | --- |
| **`humpback`** | Re-carved from `body-noflip.png` v2 + `flat.py` flukes + `flippers_j430.py` flippers | `1.46 MB` / `31,376` | `91.62%` / 2 eyes | **Good — ready for owner review.** Full straight flanks behind flippers (zero waist pinch), deep throat pleats, bold jaw/rostrum knobs, clean `a180`, smooth swimming pose from above. Minor note: slightly darker flat mid-belly patch between flippers on `belly`. |
| **`shark`** | Re-carved from `body-notail.png` + upright `YZ` `shark_tail_j432.py` caudal fin + pectoral & pelvic fins | `1.54 MB` / `33,504` | `87.87%` / 2 eyes | **Good — ready for owner review.** Flush crescent tail fin (both upper and lower lobes clean, zero shredding, zero step notch), forward pelvic fins, zero tail-stem stripes on `a180`, symmetric eyes. Minor note: faint flat gray shadow band mid-belly and small dark dot at peduncle tip on `belly`. |
| **`elk`** | New antlerless `head.png` + `deer_antlers_j432.py` tubes (3 cm deep, no dome/plate/burr) | `1.97 MB` / `31,720` | `76.02%` / `26.2 / 27.2 mm` (`+0.123 / -0.116`) | **Keep old model.** Antlers & face side/3/4 look strong (zero dome/plate/burr, symmetric eyes), **but** carved ear tips shredded/feathered and front snout is slightly skewed. |
| **`buck`** | New antlerless `head.png` + `deer_antlers_j432.py` tubes (3 cm deep, no dome/plate/burr) | `2.04 MB` / `31,220` | `78.36%` / `23.4 / 22.7 mm` (`+0.051 / -0.109`) | **Keep old model.** Tube antlers seat cleanly into the skull, **but** head/snout skewed right by ~3 cm (eye X asymmetric) and ear rims are ragged/mottled. |
| **`doe`** | New wide-open-eye `head.png` | `1.91 MB` / `28,800` | `82.33%` / `28.2 / 27.4 mm` (`+0.065 / -0.124`) | **Keep old model.** Nose/chin warped off-center (`face_front`), jagged ear rims (`note: no ear found on its left/right`). |
| **`moose`** | New antlerless `head.png` + palmated `deer_antlers_j432.py` | `2.02 MB` / `31,980` | `74.96%` / `23.8 / 23.9 mm` (`+0.287 / +0.034`) | **Keep old model (failed carve).** Off-center `spin` aligned both eyes to `+X`, causing a doubled head with a magenta dot peeking past the cheek and shifted antlers. |

## Why the four deer-family heads failed carving
Per `NOTES.md`, stopping after one honest try and keeping the old deer-family models. The new **drawings** (`docs/lathe/{doe,buck,elk,moose}/source/head.png`) are clean (wide-open alert magenta sockets, flat light, short pedicle stumps, solid ear backs on `buck` and `elk`). Two Bloodlathe input mismatches caused the skewed/ragged results:
1. The image generator outputs `16:9` rather than `2:1` (horizontally letterboxed to `2048×1024` on `#0000e6`), and the lower neck cuts are slightly curved rather than straight/square to the gaze axis as `sheets.mjs` expects — shifting Bloodlathe's `spin` head registration off-center (`+0.065 / -0.124` on `doe`, `+0.051 / -0.109` on `buck`, `+0.287 / +0.034` on `moose`).
2. Thin cupped ears carved directly inside the 8-view `head.png` volume shred along their outer rims, matching the sea flipper/fluke lesson (ears would likely need separate flat sheets if revisited later).

## New scripts & staged assets
- `scripts/lathe/shark_tail_j432.py` — upright `YZ` airfoil caudal fin (`flat.py` rotated 90°), trimming narrow cylindrical stump handle so the flared blade embeds flush.
- `scripts/lathe/deer_antlers_j432.py` — measures antlerless pedicle stumps and seats symmetric tapered tubes (or palmated moose blades) `3.0 cm` deep with zero dome, plate, or burr ring.
- Source drawings (staged under `docs/lathe/{doe,buck,elk,moose,shark,humpback}/source/` for owner inspection first).
- Proofs (`docs/proof/j432/`): `{shark,humpback,doe,buck,elk,moose}_j432_sheet.jpg` (rendered on Quadro P1000 WebGPU; `0` shader/app errors, 1 benign `/favicon.ico` 404).
