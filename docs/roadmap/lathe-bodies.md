# Job 418 · Adult Body Variations (`feat/lathe-bodies-1`)

Parametric adult morphing tool: `scripts/lathe/bodies.py`.
Works on BOTH pre-`ours.py` (65-joint Bloodlathe rig: `dock-worker`) AND post-`ours.py` (41-joint Fresnel rig: `crane-operator`), plus paired garments (`ref=mannequin.glb`).

## Key Design Points
- **No children:** strictly refuses `tall < 0.88` or `> 1.20` (`tall=0.70` verified refused with exit code 1).
- **1:1 proportions:** `head`/`face_*`, `hand*`/fingers, and `foot*`/toes translate rigidly with zero stretching/squashing.
- **Preserves `ours.py` rest rotations:** updates `inverseBindMatrices` via exact rigid delta (`old_ibm @ inv(delta)`) instead of overwriting with `inv(new_world)` — critical because `ours.py` stores `upperArmL`/`R` arms-hanging rotation inside `IBM` (`|IBM @ W - I| = 0.9979`).
- **Parameters:** `tall=[0.88..1.20]`, `heavy=[-0.60..1.20]`, `broad=[-0.50..0.80]`, `age=[0.0..1.0]` (forward upper-spine stoop, slight waist/shoulder drop).
- **Re-grounding:** updates `hips`/`pelvis` animation translation Y tracks proportionally; full `moves.ts` + `soles.py` pass recommended after morphing pre-`ours.py` assets.

## Six Adults (`docs/proof/j418/six_bodies_front_side.jpg`, Quadro P1000, `errs: []`)
1. `dock-worker`: Tall & Broad (`tall=1.10 broad=0.45 heavy=0.10`) → `~2.18 m`
2. `dock-worker`: Stocky Heavy (`tall=0.95 heavy=0.80 broad=0.25`) → `~1.88 m`
3. `dock-worker`: Older Lean (`tall=0.92 heavy=-0.25 age=0.85`) → `~1.80 m`
4. `crane-operator`: Short & Light (`tall=0.90 heavy=-0.20 broad=-0.15`) → `~1.51 m`
5. `crane-operator`: Broad Athletic (`tall=1.06 broad=0.40 heavy=0.15`) → `~1.78 m`
6. `crane-operator`: Older Heavy (`tall=0.96 heavy=0.65 age=0.75`) → `~1.59 m`

## Cross-Build Garment Fit (`docs/proof/j418/garment_fit_morphed.jpg`, `errs: []`)
Morphed Job 415 `mannequin.glb`, `shirt.glb`, `overalls.glb`, and `boots.glb` together with identical flags on **Broad Athletic (`1.06/0.40/0.15`)** and **Older Heavy (`0.96/0.65/age 0.75`)** across `Idle`, `Walk`, and `Ride` — zero thigh/knee/hip/butt poke-through, arms hang cleanly, faces/hands/boots keep 1:1 proportions.

## Honest Answer: Do Feet Still Stand on the Ground When Walking? (per `8960266d3`)

**Not yet without `soles.py` — especially on the pre-`ours.py` `dock-worker` rigs.** Measured lowest skinned vertex across 10 moments of `Walk` / `Walk_Loop` in Three.js on the Quadro P1000 (`hat` mesh hidden in the proof sheets):

| Build | Clip | `minY` (mm) | `maxY` (mm) | Status |
| --- | --- | ---: | ---: | --- |
| `1_dw_tall_broad` (`tall=1.10`) | `Walk_Loop` | **`-97.1`** | `-88.5` | **Sinks ~9.5 cm** |
| `2_dw_stocky` (`tall=0.95`) | `Walk_Loop` | **`+33.2`** | `+52.3` | **Floats ~4 cm** |
| `3_dw_older_lean` (`tall=0.92`) | `Walk_Loop` | **`+76.1`** | `+85.4` | **Floats ~8 cm** |
| `4_co_short_light` (`tall=0.90`) | `Walk` | `-19.2` | `-1.0` | Slight sink (`-19 mm`) |
| `5_co_broad_ath` (`tall=1.06`) | `Walk` | `-0.5` | `+16.5` | Good |
| `6_co_older_heavy` (`tall=0.96`) | `Walk` | `-34.8` | `+6.7` | Slight sink (`-35 mm`) |

*Why:* `bodies.py` scaled the bones, but did **not** scale `Walk_Loop`/`Walk` root `translation.y` proportionally to `tall` across every keyframe (plus `dock-worker` has `Root`/`Pelvis` animation height baked). Running `soles.py` after `bodies.py` is required for grounded walks.

## Honest Notes
- `dock-worker.glb`'s own old tall `hat` mesh is now hidden in `six_bodies_front_side.jpg` (until Job 414's wide low hat replaces it).
- On `garment_fit_morphed.jpg`, note the pre-pass-3 `mannequin` wrist cuff & pinky-toe sliver (both resolved on `feat/lathe-garment-1` @ `98905b3c3`).
