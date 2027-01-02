# Job 404 · Swappable Outfits (`scripts/lathe/wardrobe.py`)

Branch: `feat/lathe-wardrobe-1` (built on `feat/lathe-people-1`)
Tool: `scripts/lathe/wardrobe.py`
Proofs (Quadro P1000, WebGPU, `errs: []`):
- `docs/proof/j404/four_outfits_six_sides.jpg` — four walking outfits (`Walk`, 6 camera angles)
- `docs/proof/j404/seam_closeups_walk.jpg` — mid-stride close-ups of collar, wrist cuff, waist hem, and ankle seams on both swapped outfits

## Sources Built

Both outfits from Job 403 (`docs/lathe/wardrobe.md` on `origin/feat/lathe-drawings-3`) share `base-man`'s head, hands, and proportions:
- **`man-denim`:** blue denim trucker jacket over white crew-neck tee, dark indigo jeans, brown leather boots (`mean match 88.94%`, `29,553` raw tris, `RESULT: good`, `make.py` -> `1.84 MB`).
- **`man-knit`:** dark forest-green cable-knit sweater, tan khaki chinos, off-white shoes (`mean match 90.88%`, `29,643` raw tris, `0` dots missed, `make.py` -> `1.85 MB`).

Both finished builds share Bloodlathe's exact **41-joint skeleton**, **40 animations** (`Idle`, `Walk`, `Run`, `Face_*`, etc.), separate `body` + `arms` + `eye-left` + `eye-right` meshes, and `EXT_texture_webp` textures.

## How `wardrobe.py` Cuts & Swaps

- **Five parts per figure:** `head` (neck + face + eyes), `hands` (bare wrists + hands from Bloodlathe's dedicated `arms` mesh when present, otherwise iso-cut from `body`), `top`, `trousers`, and `shoes`.
- **Smooth marching-triangles iso-cuts** at neck/collar, wrists/cuffs, waist/hem, and ankles/shoe rims, plus `5.0–5.5 mm` inward rim folds on outer cut hems (`top` waist/collar/cuffs and `trousers` ankle cuffs) for fabric thickness.
- **1.6–1.8 cm tucked overlaps** on every inner part (`head` reaches `1.6 cm` down under collar; `hands` reach `1.6 cm` under cuff; `trousers` reach `1.8 cm` up under jacket/sweater hem; `shoes` reach `1.6 cm` up under trouser cuff). Every tucked flap is clamped radially inside its *mated* outer garment ring (`min_gap = 3.0–4.5 mm`) using the post-remap outer centroid and angular bins (preventing opposite-leg cross-clamping).
- **One shared skeleton (`41` joints, `skelSizes: [41]`):** Donor parts remap `JOINTS_0` by bone name and apply exact LBS bind-pose deltas onto the master skeleton. On `trousers` and `shoes`, Y-translation deltas on lower-body bones (`hips`, `thigh*`, `shin*`, `foot*`, `ball*`) are zeroed so soles remain planted flat at `y = 0.000 m` instead of drifting with per-carving ankle height deltas (`footL` differed by `18.2 mm`, `footR` by `20.9 mm`).
- **Level waist hem:** Both tops gently ease their post-remap bottom hem to a shared `y_common_hem = 0.9830 m` over a `5.5 cm` band so swapped outfits cover both trouser waistbands cleanly.
- **Collar-bleed cleanup:** On the shared base `head`, `11,423` cool garment-blue pixels (`B > R + 6` strictly inside head lower-neck triangles below `y = 1.555 m`) are replaced with median warm neck skin RGB `[124, 78, 63]` on a private head texture copy so zero blue collar fringe appears against the green crew-neck sweater.

## Cut Coordinates Used

| Seam | `man-denim` | `man-knit` | Overlap | Notes |
| --- | ---: | ---: | ---: | --- |
| Neck / collar (`y`) | `1.529 m` | `1.528 m` | `1.6 cm` | Auto-detected `1.520` / `1.522`; nudged slightly higher to keep collar rims clean |
| Wrist / cuff (`\|x\|`) | `0.581 / 0.581 m` | `0.607 / 0.600 m` | `1.6 cm` | Kept natural drawn cuffs on `body`; trimmed `arms` neatly inside cuffs |
| Waist / hem (`y`) | `0.984 m` | `1.002 m` | `1.8 cm` | Auto-detected `0.989` / `0.994`; eased both tops to `0.983 m` |
| Ankle / rim (`y`, L/R) | `0.096 / 0.096 m` | `0.098 / 0.098 m` | `1.6 cm` | Symmetric left/right cuts keep boot tops clean |

## Output Outfits (One Shared 41-Bone Skeleton, 40 Anims)

| Outfit | Triangles | Size | Materials | `Walk` Lowest Skin (10 samples) |
| --- | ---: | ---: | ---: | ---: |
| `denim_denim` | `33,849` | `2.66 MB` | `4` | `-4.4 .. +21.2 mm` |
| `knit_knit` | `34,038` | `2.84 MB` | `4` | `+0.6 .. +19.6 mm` |
| `denim_top_knit_bottom` | `33,013` | `2.96 MB` | `5` | `+0.6 .. +19.6 mm` |
| `knit_top_denim_bottom` | `34,874` | `3.05 MB` | `5` | `-4.4 .. +21.2 mm` |

Individual reusable part GLBs (`head`, `hands`, `top`, `trousers`, `shoes`) are exported alongside the four assembled outfits.

## Honest Defects & Notes Seen in Macro Close-Ups

- **`denim` hand/skin tone:** Bloodlathe's ready-made `arms` hand texture sits noticeably paler and cooler than the face and neck skin (unchanged from the source `make.py` build).
- **Two `1 px` blue dots on `knit_top_denim_bottom` waist rim:** The horizontal blue denim strip seen in v1–v3 is gone; two tiny `~1 px` flecks remain right on the bottom lip of the green sweater hem in macro close-up.
- **Right boot instep speck on `knit_top_denim_bottom`:** A small `~4 px` gray/bluish crease speck remains on the instep of the lifted right brown boot from the raw `man-denim` build.
- **Outer neck collar line:** At macro zoom, a crisp `1–2 px` edge is visible on the far outer neck slope where the cleaned `[124, 78, 63]` collar-bleed fill meets the warmer neck skin shadow; clean at normal play/full-body distance.
- **Forearm sleeve texture streak on `man-denim`:** Two faint greenish streaks appear on the lower denim sleeve near the cuff in `Wrist / Cuff` macro view (originating in `man-denim`'s raw `body` UV projection).
- **Facial-bone delta note:** Switching `--head-from B` onto `A`'s master skeleton shifted `head` / `face_lid` / `face_jaw` by `~19.5 mm`, visibly distorting eyelids and teeth. Keeping `--head-from A` (the master skeleton's own head) fixed it completely; cross-rig head transfer should only be used when facial bones are kept rigidly locked to their source head positions.
