# Job 430 — Animals & Dock Worker Follow-Up (`feat/lathe-animals-2`)

Built from `feat/lathe-sea-1` merged with `feat/lathe-animals-1`. All renders captured on NVIDIA Quadro P1000 (`vendor: "nvidia", architecture: "pascal", fallback: false`) with `0` console errors. **No model was placed into any game.** New flipper sheets and flipperless `body-noflip.png` drawings are staged under `docs/lathe/{dolphin,humpback,shark}/source/` for owner review first.

## Summary of Fixes

1. **Doe's eyes (`scripts/lathe/animals_mends_j430.py`):**
   - Removed the previous forward push and scaled eyeballs to `0.92×` (`r = 23.2 mm`), recessed the flat closed-lid plug directly inside the almond opening (`16 × 17 mm` ellipse) so her dark glossy eye shows cleanly without popping marbles, and clamped all poles against the eyelid edge (`p86`):
     - `eye-left`: `out_vs_lidP86 = +1.40 mm`, `dX = +0.48 mm`, `dZ = -0.03 mm` (all `≤ 2.0 mm`).
     - `eye-right`: `out_vs_lidP86 = +1.40 mm`, `dX = -1.77 mm`, `dZ = +0.35 mm` (all `≤ 2.0 mm`).
   - Full-res and `-phone` eye meshes move identically.
   - *Honest note:* `3/4 left` and `3/4 right` look clean and almond-eyed; dead-front `doe · Face front` reads slightly narrower than `buck · Face front (ref)` because the brow fur shades the recessed cornea straight-on.

2. **Elk's crown (`scripts/lathe/animals_mends_j430.py`):**
   - Removed the smooth floating `elk_crown_cap` hemisphere completely.
   - Lowered both smooth tube antlers `6.8 cm` (`roots` at `y = 1.682`, penetrating ~3 cm deep inside the skull dome with zero air gap).
   - Closed the skull opening (`448` tris, `y = 1.610` rim buried inside the skull wall, peaking at `1.708`) mapped to the elk's own dark-brown crown fur UV patch (`UV = [0.9347, 0.1723]`), plus `288` tris of rough irregular antler burr collars (`doubleSided`, `roughness = 0.98`) right at the fur emergence line.
   - *Honest note:* Floating cap and air gap are gone; in extreme close-up (`Crown 3/4 close`, `Crown side close`), the stretched single fur UV patch looks slightly soft/blocky and a small dark shadow wedge stays behind the left burr.

3. **Sea creature flippers & flipperless re-carves (`scripts/lathe/flippers_j430.py`):**
   - Generated clean flipper sheets (`flippers.png`, plus `pelvic.png` for shark) and flipperless 8-view turnarounds (`body-noflip.png`) on flat royal blue backdrops (`[16–22, 55–60, 203–208]`, all channels `< 242`).
   - Re-carved without `body-normal.png` (`nice -n 19`):
     - **`dolphin`**: `91.27%` mean match (up from `88.22%`; `0°: 96.15%, 90°: 95.09%, 180°: 95.50%, 270°: 95.48%`), `2` aligned eyes, `32,176` tris, `1.47 MB`, P1000 WebGPU `0.4 ms` p50 / `0.6 ms` p95 (`2,290 fps`), `Swim` clip intact.
     - **`humpback`**: `91.14%` mean match (up from `82.55%`; `0°: 92.49%, 90°: 93.60%, 180°: 94.69%, 270°: 93.77%`), `2` aligned eyes, `32,176` tris, `1.46 MB`, P1000 WebGPU `0.4 ms` p50 / `0.6 ms` p95 (`2,326 fps`), `Swim` clip intact.
     - **`shark`**: `81.62%` mean match, `32,384` tris, `1.66 MB`, P1000 WebGPU `0.4 ms` p50 / `0.6 ms` p95 (`2,344 fps`), `Swim` clip intact.
   - Attached airfoil-lofted flat flippers rooted `4 cm` inside `dolphin`/`shark` and `22 cm` inside `humpback`, skinned to `TopFlipper`/`MidFlipper`/`BottomFlipper.{L,R}`, and smoothly redirected flipper-bone weights on the flipperless torso (`14,122` dolphin / `14,253` humpback verts) into chest/spine bones so `Swim` bends smoothly without a tail-stem kink.
   - Shark pelvic fins now anchor directly into the measured belly surface (`+5.5 cm` embed — zero floating gap in `Swim`), and shark `eye-right` was mirrored symmetrically to `±0.206, y = 0.357, z = 0.839` (zero cheek dot).

4. **Belly undersides & shark rear tail-stem (`scripts/lathe/flippers_j430.py`):**
   - Replaced dark ventral shadow patches on all three (`dolphin`: `1.13M` px → `[155,155,158]`, `humpback`: `188k` px → `[168,164,161]`, `shark`: `642k` px → `[151,150,146]`).
   - Replaced `262k` rear-facing pixels on shark's tail stem (`Mod 180°`) from side-flank height-binned colors.
   - *Honest defects still visible in proofs:*
     - **`shark`**: The lower lobe of the vertical caudal tail fin from the `body-noflip.png` carve crumpled into a gnarled knob (`Mod 135°/180°/225°`, `Belly (below)`, `Swim`); `Mod 180°` retains faint vertical contrast along the sharp dorsal edge of the tail stem. Needs a flat lower-tail-lobe sheet if shark advances further.
     - **`dolphin`**: `Belly (below)` still shows a darker gray tail-stem wedge beneath the rear dorsal spine where flank shading wraps under the peduncle, and `Mod 135°/225°` shows a thin straight silhouette whisker below the rear belly.
     - **`humpback`**: Very clean overall; `Mod 135°/225°` shares the same thin straight silhouette line beneath the rear belly.

5. **Rebuilt dock worker (`hand_tone.py` + `bodies.py` on `wip/train-128:examples/public/assets/visitors/dock-worker.glb`):**
   - Replaced the old mustard-hand dock worker completely.
   - `hand_tone.py`: `cheek = [182, 117, 94]`, `hand [177, 118, 71] → [164, 120, 95]` (`dLab = [-0.68, -4.29, -14.76]`).
   - Rebuilt all three `bodies.py` variants (`1_dw_tall_broad`, `2_dw_stocky`, `3_dw_older_lean`) with `Idle_Loop`, `Walk_Loop`, `Idle`, and `Walk` grounded cleanly (all `dy` applied automatically).

## Proofs & New Drawings

- `docs/proof/j430/doe_elk_closeups.jpg`
- `docs/proof/j430/dock_worker_rebuilt.jpg`
- `docs/proof/j430/dolphin/{dolphin_eight_vs_drawing,dolphin_swim_above_belly}.jpg`
- `docs/proof/j430/humpback/{humpback_eight_vs_drawing,humpback_swim_above_belly}.jpg`
- `docs/proof/j430/shark/{shark_eight_vs_drawing,shark_swim_above_belly}.jpg`
- `docs/lathe/{dolphin,humpback,shark}/source/{body-noflip,flippers}.png` (+ `shark/source/pelvic.png`)
