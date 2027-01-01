# Job 397 & Job 398 · Bloodlathe Setup and Three Non-Living Models

No game files were touched. Nothing from this folder is wired into any game; these assets are staged strictly for owner review first.

## Job 397 · Bloodlathe Setup (`d4133ac`, local Node 22 + local Clang, no `sudo`)

- Repository pinned at commit `d4133ac` outside the Fresnel Engine checkout.
- System Node (`v20.20.2`) left untouched; unpacked Node `v22.24.0` inside the Bloodlathe folder and prepended to `PATH` only for Bloodlathe commands.
- Local Clang `21.1.8` installed via `sh tools/blood/clang-here.sh` (zero `sudo`, zero driver changes).
- Ran `./bloodlathe setup` (`blood 0.0.25`, 4 verified dependencies).
- Verified on `examples/brass-robot` (`4m 55s` cold build incl. tool compilation): **mean match `81.81 %`** (matching its README), `65` bones, `Stand`/`Walk`/`Survey`, `RESULT: faults` with the exact two expected hidden-part remarks (`mount` and `lens-band1`).

## Job 398 · Three Things (`feat/lathe-things`)

All three were drawn from words only (no photographs, no brands, no lettering, nobody real), built with `nice -n 19` one build at a time, and rendered on the **Quadro P1000 (WebGPU · `pascal`)** in Fresnel Engine (`docs/proof/j398/`).

| Model | Kind | Build time | Agreement | Tris | Size (m) | Max tex | GLB size | Animations | Proof sheet |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `forklift` (r5) | `prop` (`92` pieces) | `~3 s` (iterative rounds) | **side `81.15%`**, front `78.19%`, back `78.08%`, **top `90.93%`** | `3,852` | `1.264 × 2.118 × 2.97` | `1254 px` | `0.85 MB` | none (rigid prop) | [j398_forklift_engine.jpg](../proof/j398/j398_forklift_engine.jpg) |
| `fishing-boat` (r4) | `prop` (`136` pieces) | `~3 s` (iterative rounds) | **side `87.26%`**, front `81.35%`, back `82.45%`, **top `89.52%`** | `4,292` | `3.944 × 6.384 × 8.82` | `1254 px` | `1.13 MB` | none (rigid prop) | [j398_fishing-boat_engine.jpg](../proof/j398/j398_fishing-boat_engine.jpg) |
| `dock-robot` (r2) | `person` (`"inside": "steel"`) | **`8m 31s`** (`spin` `398s`, `light` `53s`, `stand` `14s`, `arms` `13s`, `move` `11s`) | **mean `81.10%`** (`side 7: 92.76%`, `side 8: 80.88%`) | `28,793` | `1.562 × 2.03 × 0.519` | `2048 px`\* | `3.97 MB`\* | `Idle_Loop`, `Idle_Talking_Loop`, `Walk_Loop`, `Jog_Fwd_Loop`, `Walk_Carry_Loop`, `Interact`, `Stand`, `Walk` | [j398_dock-robot_engine.jpg](../proof/j398/j398_dock-robot_engine.jpg) |

\*Raw Bloodlathe `dock-robot.glb` exported a `3072×3072` body albedo map (`6.87 MB` total). It was resized down to `2048px` (`mozjpeg` q82–86) to meet the `≤ 2048px` and `< 6 MB` hand-in limits. The proof sheet was rendered from that exact repacked GLB.

### What we fixed during Job 398

- **Forklift (r4 → r5):** Removed `paint: "side"` from `chassis_rear`/`mid`/`front` (which smeared blue backdrop streaks across the counterweight top and back face). Built a rounded horizontal-planform counterweight with clean chipped yellow `swatch: 0`, layered tire/rim/hub/cap wheels, contoured seat bolsters, and a tilted steering wheel.
- **Fishing boat (r3 → r4):** Removed `paint: "side"` / `"back"` from `cabin_body` and `cabin_win_b` (which leaked solid orange `#d1680c` backdrop across the rear wheelhouse wall). Replaced 32 vertical hull slab stations (which showed corrugated accordion ribbing) with 12 continuous horizontal lapstrake waterline strakes plus raised bow/stern sheer strakes, multi-pane glazed wheelhouse windows (3 front, 2 back, door + side windows), a flanged cylindrical bronze winch, and banded wooden crates.
- **Dock robot (r1 → r2):** Attempt 1 (`71.13%` mean match) stopped in `light` with `couldn't find a whole arm` because `body.png` arms drooped `32 px`, diagonals turned only `~22°`, and `body-normal.png` was cropped/shifted (`69.4%` IoU). Rebuilt `body.png` + `body-normal.png` from a dead-level horizontal T-pose front turntable row (`0°–135°`, mirrored for `225°–315°` with flipped normal-map X channel) plus a matching centered `180°` back view (`armY` flat within `6 px`, ±0.3–1 px normal alignment, `look`: `body 4.11%`, `head 0.39%`, `foot 3.27%`).

### What Bloodlathe can't do here

- **Props (`forklift`, `fishing-boat`)** are strictly rigid static silhouettes assembled from convex prisms/cylinders: no rigging, no moving mast/forks/wheels/rudder/propeller, no real glass transparency, no hollow cab interiors, and side/back view projection (`paint`) leaks backdrop streaks across grazing faces if a prism extends even a few pixels past the silhouette.
- **Hard-surface robots (`dock-robot`)** deform on a soft organic skin rig: rigid armor plates stretch (`skin over 2.0x`), delicate arm/hand joints lose individual fingers (`no fingers to be told apart: hands stay stiff`), and the workflow expects human-proportioned arms (`34–45%` height).

### Three worst faults of each (honest critique)

**1. `forklift`:**
1. **Boxy un-beveled silhouette & plain tires:** Solid tires have no tread ribs or lug nuts, the dashboard/seat/backrest lack curves or hydraulic hoses, and open roll-cage corners read angular (`side 81.15%`, `front 78.19%`).
2. **Uniform yellow counterweight shading:** Switching off `paint: "side"` removed all blue smears, but the counterweight lost the hand-painted oil grime, dark corner wear, and recessed rear grille cavity shown in the master drawing.
3. **Rigid static prop:** No articulating mast, carriage, forks, wheels, steering wheel, or rotating amber beacon.

**2. `fishing-boat`:**
1. **Stepped horizontal sheer & dashed gunwale rail:** Top bow/stern sheer rises in 3 flat shelves instead of one continuous curved plank line, and the overlapping `rail`/`strake` bars read as short dashed ticks along the rim.
2. **Crude rudder, propeller, and fenders:** Rudder and propeller are simple intersecting flat rectangles; fenders are plain un-tapered cylinders with boxy vertical ropes and no rope eye-rings or hull-hugging curve.
3. **Rigid static prop & rigging gaps:** Thin stays, mast fittings, and curved bilge underside miss the drawing slightly (`front 81.35%`, `back 82.45%`), and nothing moves or floats dynamically.

**3. `dock-robot`:**
1. **Shrunken, narrow boots (`shape` check `NOT GOOD: feet 26% missing, 0% too much`):** Heavy wide flat industrial boots from the master drawing collapsed into thin stubby feet during rig/foot replacement (`"feet": "own"` would be the next fix to test).
2. **Blue backdrop fringe on fingertips & short stiff arms:** Replacement wrists/fingertips carry faint purplish-blue tint along their outer edges, arm length is `28.6% / 28.9%` (shorter than human `34–45%`), and hands stay stiff without articulated fingers.
3. **Armor skin tearing & elbow hyperextension (`RESULT: faults`, 6 remarks):** `Stand`/`Walk` stretch `1.33%–2.04%` of triangles over `2.0x` (hard metal plates bending like cloth), and a right-side impact bends the left elbow `54.0°` past its limit.

## Hand-in Contents (`docs/proof/j398/`)

- Proof sheets: `j398_forklift_engine.jpg`, `j398_fishing-boat_engine.jpg`, `j398_dock-robot_engine.jpg`
- `forklift/`: `forklift.glb`, `brief.json`, `prop.json`, `build_prop.mjs`, `views.json`, `source/{master,prop,surface}.png`
- `fishing-boat/`: `fishing-boat.glb`, `brief.json`, `prop.json`, `build_prop.mjs`, `source/{master,prop,surface}.png`
- `dock-robot/`: `dock-robot.glb`, `brief.json`, `materials.json`, `source/{master,body,body-normal,head,head-normal,hand,hand-normal,foot,foot-normal}.png`
