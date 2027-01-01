# Job 398 v2 + Job 401 + figure rebuilds (`feat/lathe-hinges`)

Built beside Bloodlathe (`d4133ac`) on top of `origin/wip/train-125` (`e32aa57e7`). No game files touched; all proofs rendered on NVIDIA Quadro P1000 (`vendor: "nvidia"`, `arch: "pascal"`, `fallback: false`) under WebGPU with `errs=0`.

## New scripts (`scripts/lathe/`)

- `hinges.py` — reusable glTF 2.0 rigid-prop assembler (`build_hinged_glb`) plus CLI splitter (`python3 hinges.py prop.glb prop.json parts.json out.glb`). Emits one shared PBR material, one vertex layout (`POSITION`, `NORMAL`, `TEXCOORD_0`), one draw for static `body`, at most one draw per moving part node, true physical pivot origins, parent-child node hierarchy, and linear rotation/translation animation clips.
- `fishing_boat_v2.py` — smooth lofted wooden hull (28×11 cross-section skin), continuous curved gunwale rail & strake, recessed deck (`0.40 m` below rail), `2 cm` wire mast stays, wheelhouse with arched roof, tapered fenders, rust under fittings.
- `forklift_v2.py` — rounded beveled counterweight/fenders/hood/dashboard/seat (`2–4 cm` fillets via fixed axis-projected `add_rbox`), 24-sided bulging treaded solid tires with bolted steel rims, 12-sided tubular roll cage, visible rollers and link chains, solid steel forks, and calibrated warm safety yellow.

## Visual inspection & measured stats

### 1. Forklift v2 + Job 401 hinges (`docs/proof/j401/forklift/`)
- **File:** `forklift.glb` (`1.25 MB`, `15,528` tris, `7` draws, `1` shared mat, `maxTex 2048px`, `1.219 × 2.125 × 2.92 m`).
- **Moves:** `fork-up` (`3.0 s`, `mast_inner` → `fork_carriage` slide Y), `steer` (`2.4 s`, `steer_rl`/`steer_rr` turn Y ±28°), `wheels` (`1.6 s`, front & rear wheel spin X).
- **Proofs:** `forklift_v2_overview.jpg`, `forklift_v2_hinges.jpg`, `forklift_{fork-up,steer,wheels}.webm`.
- **Rendered RGB vs master drawing (side view, even studio light):** master `[199, 146, 60]` vs rendered `[203, 150, 62]` — diff `[+1.57%, +1.57%, +0.78%]`, **max `1.57%`** (target `≤ 8%`).
- **Defects caught and fixed during inspection:** (1) `add_rbox` used fixed `hx/hy/hz` instead of face-projected extents, collapsing the fork tine sides so only tip caps showed — fixed; (2) `chip`/`streak` noise created oversized dark cow-spots on the yellow counterweight — replaced with fine subtle grain and light scuffs; (3) initial rendered yellow blue channel was `+8.63%` over master — lowered base albedo to `[194, 132, 38]` bringing max delta to `1.57%`.
- **Honest remaining limits:** counterweight corner contour is a rounded box rather than the exact tapered rear arc of the drawing; side step cutout and hydraulic hoses are omitted; subtle pallet scratches are procedural rather than painted per-edge.

### 2. Fishing boat v2 + Job 401 hinges (`docs/proof/j401/fishing-boat/`)
- **File:** `fishing-boat.glb` (`1.08 MB`, `5,388` tris, `4` draws, `1` shared mat, `maxTex 2048px`, `3.81 × 6.32 × 9.169 m`).
- **Moves:** `rudder` (`2.4 s`, turn Y ±32°), `winch` (`2.0 s`, turn X), `propeller` (`1.2 s`, turn Z under stern skeg).
- **Proofs:** `fishing-boat_v2_overview.jpg`, `fishing-boat_v2_hinges.jpg`, `fishing-boat_{rudder,winch,propeller}.webm`.
- **Rendered RGB vs master drawing (hull blue, side view):** master `[66, 90, 104]` vs rendered `[59, 95, 122]` — diff `[-2.75%, +1.96%, +7.06%]`, **max `7.06%`** (target `≤ 8%`).
- **What is seen:** smooth curved white/marine-blue planked hull with rust streaks under fittings, continuous gunwale rail, recessed deck with crates/hatch, thin wire mast stays, wheelhouse with blue-trimmed windows and arched roof. Rudder swings cleanly at the sternpost with no gap; winch drum rotates cleanly on its frame; propeller turns cleanly under the stern skeg.
- **Honest remaining limits:** transom corners have slight rust blotch stretching across the rear plank seam; propeller blades are small relative to the stern shadow in wide shots; hull planks are painted rather than individually bevelled geometry.

### 3. Dock robot v2 (`docs/proof/j401/dock-robot/`)
- **Build:** `14m 03s`, mean match `81.10%` (`side 7: 92.76%`), `28,793` tris, `maxTex 2048px`, `2.97 MB`, `8` animations (`Idle_Loop`, `Idle_Talking_Loop`, `Walk_Loop`, `Jog_Fwd_Loop`, `Walk_Carry_Loop`, `Interact`, `Stand`, `Walk`).
- **Proofs:** `dock-robot-v2_6view.jpg` (shown in `Idle_Loop`), `shape-beside.png`, `brief.json`, `shape.txt`.
- **Texture cleanup:** `brief.json` used `"arms": "man broad=1.15 skin metal=1"`, causing Bloodlathe's replacement `arms` mesh to inherit orange tones and royal-blue backdrop edge streaks. Cleaned both `arms` color (`blue=0`, `orange=0`) and `arms` metallicRoughness (`roughness 0.41–0.58`, `metal 0.92`) plus `2,773` stray blue/violet fringe pixels on `body` before `pack.py` (`2048/1024`).
- **Honest remaining limits:** setting `"feet": "own"` in `brief.json` produced the same `shape.txt` report (`feet: 26% missing NOT GOOD`) and the same 6 Bloodlathe movement/tear remarks as v1 (`Stand` 1.33–1.83%, `Walk` 1.55–2.04% skin tear, left elbow +54° past limit on right-side blow). A tiny sliver of forearm blue shadow stays visible on the back-right wrist in `Back (Idle_Loop)`. Boots remain narrower than the drawing's flared stance.

### 4. Dock worker rebuild (`docs/proof/j401/dock-worker/`)
- **Build:** `9m 53s`, `RESULT: good`, mean match `89.64%`, `0/9` falls, `0.01%` skin tear. Post-processed with the full 5-step `scripts/lathe/` chain: `top.py … shoulders` → `above.py` → `wrist.py` (`orange 0.0%`) → `face.py` (`1,556` tris, `13` bones, `face-look.png` green line centered between lips) → `pack.py` (`2048/1024`).
- **File:** `dock-worker-final.glb` (`2.51 MB`, `31,648` tris, `maxTex 2048px`, `13` anims including `Face_Blink`, `Face_Idle`, `Face_Smile`, `Face_Worry`, `Face_Angry`, `Face_Surprise`, `Face_Talk`).
- **Proofs:** `dock-worker_6view.jpg` (`Idle_Loop+Face_Smile`), `dock-worker-idle_6view.jpg` (`Idle_Loop+Face_Idle`), `face-look.png`, `gear-seen.png`, `brief.json`, `gear.json`, `shape.txt`.
- **Defect caught and fixed:** Bloodlathe's `wear` step emitted the knitted beanie at `32.1 × 28.3 × 34.6 cm` (`y = 1.700..1.983 m`, hovering above a `1.762 m` crown like a tall chef's hat — see `gear-seen.png`), even though `source/hat.png` is perfectly level. Re-seated and scaled only the `hat` vertex positions to `20.1 × 14.5 × 25.5 cm` (`y = 1.690..1.835 m`), keeping vertex layout and `Head` skinning intact.
- **Honest remaining limits:** in close-ups (`Face_Smile` and `Face_Idle`), the eyeballs appear wide/pale under even studio fill because of the bright iris/sclera contrast in the eyeball textures; the re-seated beanie cuff still sits slightly crisp above the sideburns from `Side`.

### 5. Harbor dog rebuild (`docs/proof/j401/harbor-dog/`)
- **Build:** `15m 04s`, `RESULT: good`, mean match `80.50%`, `28,800` tris, `46` bones, `12` moves, mouth shut (`"jaws": true` removed), skipped `top.png` per notes, packed with `eyes=50` (`2.44 MB`, `maxTex 2048px`).
- **Proofs:** `harbor-dog_6view.jpg`, `brief.json`.
- **What is seen:** clean shut muzzle, balanced friendly face, eyes turned forward, clean red collar and white chest/paws, smooth coat from `50° Above`.
- **Honest remaining limits:** faint UV island seam lines show across the flank/haunch under raking light.

### 6. Humpback rebuild (`docs/proof/j401/humpback/`) — honest defect report
- **Build:** `5m 08s`, `RESULT: good`, mean match `73.78%`, `28,000` tris, `13` bones, `Swim` clip, `--no-eyes` (`body: 9.78%` warning).
- **Files & proofs:** both `humpback-no-top.glb` (`1.79 MB`) and `humpback-with-top.glb` (`1.84 MB`), `humpback-no-top_6view.jpg`, `humpback-with-top_6view.jpg`, `body-beside.png`, `brief.json`.
- **Comparison (`no-top` vs `with-top`):** mean absolute pixel difference across the 6-view sheets is `1.11 / 255` — visually virtually identical because `top.png` matches the dark slate-gray dorsal tone. Neither fixes the mesh defect below.
- **Mesh defect (see `body-beside.png`):** using the `c2545c77` sheets with horizontal flukes visible in the front and rear views caused Bloodlathe's visual hull carver to flatten the dorsal crown along the body (`blue` missing across top in front/rear/side overlays) and pull horizontal wing-like ridges out from the sides/ribcage while pinching the actual tail fluke narrow. Recommend either a parametric whale mesh or excluding the wide horizontal tail fluke from front/back silhouettes (or supplying an overhead mask) before using the whale in a scene.
