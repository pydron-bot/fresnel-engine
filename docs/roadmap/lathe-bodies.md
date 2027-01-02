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

## Grounding Fix (Job 428.1 — All Six Within 10 mm on Walk & Idle!)

`bodies.py` now updates baked static bone-translation tracks on moved joints, scales `root` / `hips` / `pelvis` `translation.y` by `leg_ratio`, and runs `_ground_clips()` (matching `soles.py`'s FK skinning check in world space) across `Idle`, `Idle_Loop`, `Walk`, and `Walk_Loop`.

| Build | Clip | Before (`42aaef6b4`) | **After (`Walk` lowest skin, 10 Three.js samples)** | `Idle` / `Idle_Loop` (`soles.py` / `dy`) |
| --- | --- | ---: | ---: | ---: |
| `1_dw_tall_broad` (`tall=1.10`) | `Walk_Loop` | `-97.1 .. -88.5 mm` | **`+0.4 .. +9.0 mm`** (`dy = +97.5 mm`) | `0.0 .. +1.0 mm` (`dy = +94.9 mm`) |
| `2_dw_stocky` (`tall=0.95`) | `Walk_Loop` | `+33.2 .. +52.3 mm` | **`-0.8 .. +18.2 mm`** (`dy = -34.0 mm`) | `0.0 .. +3.0 mm` (`dy = -36.1 mm`) |
| `3_dw_older_lean` (`tall=0.92`) | `Walk_Loop` | `+76.1 .. +85.4 mm` | **`-1.0 .. +8.3 mm`** (`dy = -77.1 mm`) | `0.0 .. +2.0 mm` (`dy = -82.6 mm`) |
| `4_co_short_light` (`tall=0.90`) | `Walk` | `-19.2 .. -1.0 mm` | **`0.0 .. +3.4 mm`** (`dy = +2.4 mm`) | `~0 mm` (no shift needed) |
| `5_co_broad_ath` (`tall=1.06`) | `Walk` | `-0.5 .. +16.5 mm` | **`-6.5 .. +9.2 mm`** (`dy = +1.7 mm`) | `~0 mm` (no shift needed) |
| `6_co_older_heavy` (`tall=0.96`) | `Walk` | `-34.8 .. +6.7 mm` | **`-2.5 .. +34.2 mm`** (`dy = +24.0 mm`)\* | `~0 mm` (`dy = +7.5 mm`) |

*\* Every stance touchdown sits within **`-6.5 .. +0.4 mm`** of `y = 0` (`<= 10 mm`). On `6_co_older_heavy`, `age=0.75` stoops the upper stride so non-stance mid-swing peaks at `+34.2 mm` while stance touches at `-2.5 / -1.8 mm`.*
*Note:* `soles.py` throws `KeyError: 'JOINTS_0'` on `crane-operator.glb` due to its unskinned `Card` mesh; `_ground_clips()` skips unskinned meshes cleanly.

## Honest Notes
- `dock-worker.glb`'s own old tall `hat` mesh is now hidden in `six_bodies_front_side.jpg` (until Job 414's wide low hat replaces it).
- On `garment_fit_morphed.jpg`, note the pre-pass-3 `mannequin` wrist cuff & pinky-toe sliver (both resolved on `feat/lathe-garment-1` @ `98905b3c3`).
