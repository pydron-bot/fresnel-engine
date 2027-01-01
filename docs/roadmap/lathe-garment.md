# Job 415 · Mannequin, Separate Garments & Triangle Zones (`feat/lathe-garment-1`)

## Third & Final Pass (`scripts/lathe/garment_v2.py` + `scripts/lathe/wrist_blend.py` — per `8960266d3`)

Stopped after this third pass as requested. All six `0.6 m` items from `8960266d3` addressed and re-rendered on Quadro P1000 WebGPU (`errs: []`):

1. **Straps:** built `shirt.glb` first, then projected every Catmull-Rom strap centerline point directly onto the **shirt surface** (`min 6.2 mm` clear, median `18 mm` across back X-straps, flat strap normal map) — **right back-strap rip is completely gone**. Plain under-bib fill tucked beneath clothed shirt (`2.8 mm` vs `7.5 mm`).
2. **Buckles:** replaced sharp noisy gold blocks with rounded/beveled worn-brass buckles (`(164, 136, 84)`, zero grain, satin `roughness=0.48, metal=0.62`, **dead-flat normal map**).
3. **Bib:** applied straight horizontal plane cut `y = 1.310 m` **after** `_clamp_outside_mannequin` (`0` center bib verts above `1.3105 m`), scrubbed blue denim bleed off the chest in `shirt.glb`, raised under-bib fill cleanly to `y = 1.428 m` — **zero skin beside the bib top**.
4. **Boots:** cut boot shaft with exact signed plane distance `(0.178 - y)` (zero Laplacian wobble -> razor-clean circular ankle ring), widened toe-box both forward (`+16 mm` `+Z`) and radially outward across pinky-toe side (`+14 mm` `|X|`), and respected `hides: ['footL', 'footR']` in `render_j415.mjs` — **zero toes poking through**.
5. **Forearms (wrist cuff band):** diagnosed on `mannequin.glb` (`body`/`body-skin` rim protruded `7–9 mm` past `arms` at `|x|≈0.48` with a `+30 RGB` brightness jump). Added `scripts/lathe/wrist_blend.py`: tucked `150` `body` + `945` `body-skin` rim verts flush and tone-matched `arms` (`[208,152,130] → [197,147,123]`).
6. **Sitting (`Ride` hip):** raised overalls side waistband cleanly from `y = 1.16` to `y = 1.195 m` and lowered plain shirt fill to `y = 0.990 m` — **zero skin gap at the hip**.

| File | Size | Tris | `hides` |
| --- | ---: | ---: | --- |
| `boots.glb` | `492.2 KB` | `4,237` | `['footL', 'footR']` |
| `overalls.glb` | `965.9 KB` | `15,634` | `['thighLowerL', 'thighLowerR', 'thighUpperL', 'thighUpperR']` |
| `shirt.glb` | `1,015.3 KB` | `18,072` | `[]` |
| `mannequin.glb` | `2,162.9 KB` | — | wrist cuff seam blended |

### Honest Remaining Micro-Nits (Stopping After Pass 3)
- `Sleeve Edge (0.6m)`: shirt-projected straps clear the shoulder crest cleanly (`~6.5 mm`), reading slightly lifted in side profile.
- `Straps Back X (0.6m)`: a faint thin pale seam line remains where `d_body`'s carved shirt edge ends beside the X-straps.
- `Straps Front (0.6m)`: the painted blue strap crease inside the front bib texture slightly below `y = 1.310 m` remains (above the bib edge is calm shirt cloth).
- `Boot Sole Side (0.6m)`: one tiny dark triangle pinhole on the upper outer ankle wall from the original carved boot mesh.
- `Mannequin / Forearms`: subtle faint wrist shade line from the source texture remains near `|x| ≈ 0.48`, though the lip and `+30 RGB` jump are gone.
- `Overalls alone`: small bandeau edge remains visible when worn with no shirt (`coverAlwaysOn: true`).

---

## Second Pass (`scripts/lathe/garment_v2.py` — per `c8b266926`)

Rebuilt all three garments directly from the **clothed** `crane-operator.glb` (preserving real folds, pockets, collar, rolled sleeves, and sculpted solid-sole work boots), keeping the approved `mannequin.glb` and `crane-operator-skin-mask.png` untouched:

- **(a) Clothed source:** `shirt.glb`, `overalls.glb`, and `boots.glb` are cut from `docs/proof/j412/crane-operator/crane-operator.glb` aligned onto `mannequin.glb` (`scale=0.99463`, `Δ=[1.0, 0.0, -4.9] mm`), with vertex skinning weights synced to nearest mannequin vertices via `cKDTree` so `Walk`, `Run`, `Ride`, and `Cheer` deform in lockstep (zero knee/thigh/hip poke-through!).
- **(b) Smooth iso-contour cutting:** per-vertex scalar mask fields smoothed 2–3 Laplacian passes over welded XYZ topology and cut **through triangles at `0.5`** (marching triangles, zero jagged whole-triangle teeth).
- **(c) Folded `8.5–9.0 mm` open edges:** `385` boot collar edges, `352` overalls hem/bib/cuff edges, `505` clothed shirt edges + `2,014` under-bib fill edges folded inward along welded normals for real solid thickness.
- **(d) Separate smooth X-straps:** painted shoulder-strap remnants stripped; added two closed Catmull-Rom indigo denim webbing straps (`38 × 7 mm`) crossing into an X on the upper back, with front brass buckles & rivet buttons bound to `chest`/`spine`.
- **(e) Plain shirt fill under bib:** filled from mannequin `body` + `body-skin` (`+5.5 mm`, zero bandeau peek on `Shirt alone`), textured with a calm flat uniform gray cotton swatch (zero woven stripes, flat normal map).
- **(f) Solid-sole boots:** sculpted work boots cut at `y ≈ 0.184 m` with flat rubber lug sole (`+12 mm` forward toe-box clearance, stray denim pixels scrubbed to worn brown leather).

| File | Size | Tris | `hides` |
| --- | ---: | ---: | --- |
| `boots.glb` | `486.9 KB` | `4,093` | `['footL', 'footR']` |
| `overalls.glb` | `939.7 KB` | `14,708` | `['thighLowerL', 'thighLowerR', 'thighUpperL', 'thighUpperR']` |
| `shirt.glb` | `999.1 KB` | `17,638` | `[]` |

### Proof Sheets (`docs/proof/j415/`, Quadro P1000 WebGPU, `errs: []`)
- `whole_vs_dressed.png` — `Idle`, `Walk`, `Run`, `Ride`, `Cheer` (front + side, zero thigh/knee/hip poke-through!).
- `garments_and_hems.png` — `Mannequin`, `Shirt`, `Overalls`, `Boots`, `Overalls + Boots`, plus hem/sit close-ups.
- `closeups_06m.png` — **0.6 m close-ups:** Straps Front, Straps Back X, Sleeve Edge, Ankle Cuff, Boot Front-3/4, Boot Sole Side.
- `skin_tones_mask.png` — CPU-only skin-tone swap (unchanged).

### Honest Remaining `0.6 m` Minor Nits
- `Boot Front-3/4` & `Boot Sole Side (0.6m)`: a tiny orange sliver of the mannequin's pinky toe peeks right at the lower front-outer sole rim (the toe-box push was `+Z` only, and `render_j415.mjs` renders without applying `hides: ['footL', 'footR']`).
- `Straps Front (0.6m)`: a small folded denim/shirt seam crease shows at center-top of the front bib between the brass buckles; slightly higher collar curve on the flat shirt fill sits above the sculpted collar notch.
- `Straps Back X (0.6m)`: faint thin pale seam line beside the upper back shoulder blades where the flat fill meets the clothed shirt.
- `Overalls alone`: small bandeau top edge remains visible above the bib when worn with no shirt (`coverAlwaysOn: true`).
- Cross-build transfer pending Job 418 (`bodies.py`).

---

## First Pass (`scripts/lathe/garment.py`)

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
