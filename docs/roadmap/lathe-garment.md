# Job 415 · Mannequin, Separate Garments & Triangle Zones (`feat/lathe-garment-1`)

Built with `scripts/lathe/garment.py` from `crane-operator-skin` (`docs/lathe/crane-operator-skin` on `feat/lathe-drawings-5`, approved in `413 A3` handoff) and `crane-operator.glb` (`feat/lathe-people-1` @ `127aa1caf`).

## Assets (`examples/public/assets/garments/crane-operator/`)

| File | Tris | Size | `extras.fit.hides` | Clearance (mannequin → shell) |
| --- | ---: | ---: | --- | --- |
| `mannequin.glb` | 30,959 (unchanged, zero removed) | 1.93 MB | — (`coverAlwaysOn: true`, 42 anims) | 41 joints, unbroken zone ranges in `nodes[0].extras.zones` |
| `shirt.glb` | 7,439 | 378 KB | `[]` | `+6.0 mm` everywhere (continued underneath overalls with calm gray cotton swatch; collar V-neck, sleeve cuffs, waist hem via `alphaMode: "MASK"`) |
| `overalls.glb` | 11,838 | 604 KB | `['thighLowerL', 'thighLowerR', 'thighUpperL', 'thighUpperR']` | `+13.5 mm` legs/hips (`100%` covered, min `12.0–13.5 mm`), `+11.5 mm` belly/chest (`+5.5 mm` over `shirt`) |
| `boots.glb` | 1,665 | 114 KB | `['footL', 'footR']` | `+10.5 mm` ankle, `+14.5 mm` rounded toe box (`100%` covered, grounded flat sole `y >= 0`) |
| `crane-operator-skin-mask.png` | — | 79 KB | — | 2048×2048 UV-aligned binary skin mask (`body-skin`; `arms` and `feet` meshes are 100% skin) |

Total garment download: **1.10 MB** across all three standalone pieces.

## Alignment & Mannequin Verification

- `body-beside.png` check: **0% of the bluish-gray bandeau/briefs cover was keyed out** (`100%` solid silhouette on all 8 sides; `RESULT: good`, `87.08%` mean match).
- Dressed → mannequin rest alignment: `scale = 0.99463`, `delta = (1.0, 0.0, -4.9) mm` (height `1.6772 m → 1.6682 m`).
- Unbroken triangle zone sorting (`nodes[0].extras.zones` — `[firstIndex, indexCount]` per mesh):
  - `body`: 8,639 tris sorted into 10 zones (`head`, `neck`, `chest`, `belly`, `hips`, `thighUpperL/R`, etc.)
  - `body-skin`: 16,404 tris sorted into 16 zones
  - `arms`: 3,408 tris sorted into 4 zones (`forearmL/R`, `handL/R`)
  - `feet`: 1,708 tris sorted into 4 zones (`shinL/R`, `footL/R`)
- No triangles were deleted from the mannequin. Each garment shares the exact 41-joint rig & `inverseBindMatrices` of `mannequin.glb`.

## Why v1→v4 Evolved (Visual Proof Lessons)

1. **v1 (raw dressed triangles pushed `+4.5–5.5 mm`):** `dressed` legs differed from `mannequin` legs by up to `16.8 mm` X / `-9.8 mm` Z, so `25–51 mm` triangle chords cut through the mannequin skin in jagged lightning cracks.
2. **v2–v3 (mannequin shell + `k=1` → exact barycentric `2048px` UV transfer):** Eliminated all geometry poke-through across `Idle`, `Walk`, `Run`, `Ride`, and `Cheer`, and removed Voronoi blotches and chest skin false-positives (`is_brass`).
3. **v4 (welded coincident XYZ normals + gutter alpha dilation + `binary_fill_holes` + closing):** Sealed the last `1 px` UV-rasterizer `alpha=0` slits on the denim legs (previously `62,216` zero-alpha pixels on the lower half) and prevented UV-seam normal tearing (`1.75 mm → 13.5 mm` uniform leg clearance).

## Skin-Tone Swapping (Zero New Shaders for Curbside)

Because `materials.json` already places all bare skin into `body-skin`, `arms`, and `feet` (separate from hair & cover in `body`), **no custom shader is needed**:
- Multiply each pixel of `body-skin`, `arms`, and `feet` `baseColorTexture` on CPU via an offscreen 2D `<canvas>` using `crane-operator-skin-mask.png` as the alpha gate (or directly on the skin-only meshes at character load time / cached per tone preset).
- Verified in `docs/proof/j415/skin_tones_mask.png` on Quadro P1000 (`Original`, `Warm Light`, `Deep Rich`): face, neck, shoulders, chest, and arms match seamlessly with zero tone seam.

## Proofs (`docs/proof/j415/`, Quadro P1000 WebGPU, `errs: []`)

- `whole_vs_dressed.png`: Carved whole `crane-operator.glb` (L) vs `mannequin + shirt + overalls + boots` (R) across `Idle`, `Walk`, `Run`, `Ride` (bent-knee sit), and `Cheer` (raised arms), plus dressed side views.
- `garments_and_hems.png`: `Mannequin alone`, `Shirt alone`, `Overalls alone`, `Boots alone`, `Overalls + Boots`, plus tight close-ups of collar/straps, rolled sleeve hem, cuff/boots, sitting knees/hips, and back X-straps.
- `skin_tones_mask.png`: 3 CPU-multiplied skin tones (`Original`, `Warm Light`, `Deep Rich`) on `Overalls + Boots`.

## Honest Defects Seen

1. **Boots toe box (`Hem · Cuff & Boots`):** Following the bare mannequin toes at `+10.5–14.5 mm` leaves a slight split-toe indentation up close (reads fine at standing/game distance; needs a convex toe cap mesh or thicker boot sculpt for hero close-ups).
2. **Bib top & cover edge (`Hem · Collar & Straps`, `Deep Rich`):** When wearing `Overalls alone`, the top rim of the light bluish-gray bandeau peeks slightly above the straight denim bib edge; matching the cover color to the worn garment (as noted in `dress-and-hold.md`) resolves it.
3. **Shirt collar & underlaid banding (`Shirt alone`):** The collar V-neck is a flat alpha cutout rather than folded collar geometry, and the underlaid gray fabric shows subtle horizontal procedural weave banding; the waist hem ends above the briefs cover bottom.
4. **Overalls strap edge:** Left strap edge shows minor pixel notching up close on `Overalls alone`.
5. **Cross-build fitting (next step):** Only tested on `crane-operator-skin` so far; fitting the same garments onto a second body build (`bodies.py`, Job 418) will validate distance-preserving transfer.
