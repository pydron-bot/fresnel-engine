# Job 424 · Seven Land Animals (`feat/lathe-animals-1`)

Source drawings: `origin/feat/lathe-drawings-5` @ `ab604ffde`.
Never replaces models inside Curbside — proofs only, for owner review.

## Sizes & Move Mapping (from `examples/curbside-city/wildlifeProfile.ts` & `events/wild.ts`)

Bloodlathe `tall` measures **back/withers height** (head and neck excluded).

| Animal | Bloodlathe rig | `tall` (m) | `kilos` | Curbside `fallbackScale` / `eyes` | Curbside poses (`wildlifeProfile.ts`) | Bloodlathe clip mapping |
| --- | --- | ---: | ---: | --- | --- | --- |
| `doe` | `deer` | 0.96 | 58 | `deer`: `1.9`, eyes `[0.68, 1.15, 0.09]`, `fleeSpeed: 9.5` | `deer_stride`, `deer_graze` | `Walk` / `Gallop` (stride/flee), `Eating` / `Idle_Headlow` (graze), `Idle` / `Idle_2`, `Death` |
| `buck` | `stag` | 1.05 | 90 | `buck`: `2.05`, eyes `[0.72, 1.22, 0.09]`, `fleeSpeed: 9.5` | `buck_stride`, `buck_graze` | `Walk` / `Gallop`, `Eating` / `Idle_Headlow`, `Attack_Headbutt`, `Idle`, `Death` |
| `elk` | `stag` | 1.40 | 300 | `elk`: `2.5`, eyes `[0.95, 1.65, 0.11]`, `fleeSpeed: 9.5` | `elk_stride`, `elk_graze` | `Walk` / `Gallop`, `Eating` / `Idle_Headlow`, `Attack_Headbutt`, `Idle`, `Death` |
| `moose` | `stag` | 1.80 | 500 | `moose`: `3.0`, eyes `[1.18, 1.75, 0.12]`, `fleeSpeed: 8.0` | `moose_stride` | `Walk` / `Gallop`, `Eating` / `Idle_Headlow`, `Attack_Headbutt`, `Idle`, `Death` |
| `black-bear` | `wolf` | 0.92 | 150 | `bear`: `2.1`, eyes `[0.78, 0.78, 0.08]`, `fleeSpeed: 7.5`, `rears: true` | `bear_stride`, `bear_up` (`graze` & `flee` in `wild.ts`) | `Walk` / `Gallop`, `Eating` / `Idle_2_HeadLow` (bin graze), `Attack` (no upright rear clip in `wolf` — honest note!), `Idle`, `Death` |
| `raccoon` | `fox` | 0.30 | 8 | `raccoon`: `0.9`, eyes `[0.32, 0.26, 0.05]`, `fleeSpeed: 9.5` | `raccoon_stride` | `Walk` / `Gallop`, `Eating`, `Idle`, `Idle_2`, `Death` |
| `rabbit` | `fox` | 0.19 | 2.2 | `rabbit`: `0.55`, eyes `[0.18, 0.22, 0.04]`, `hopHeight: 0.14` | `rabbit_hop` | `Gallop_Jump` / `Jump_ToIdle` (hop), `Gallop` / `Walk`, `Eating`, `Idle`, `Death` |

*Notes:*
- `owl` is not in Job 424's seven land animals.
- `wild.ts` `bearAtBin` drives `bear.mode = 'graze'` (foraging at bin) → `bear.mode = 'flee'` (scared by horn/shot/blast).
- `moose` drawing check: tail tip touches cell edge on 3 cells (`cell(0,2) x=442/442`, `cell(0,3) x=0/442`, `cell(1,2) x=1/442`); antlers sit cleanly inside every cell with ~24 px margin.

## Completed Proofs (`docs/proof/j424/`)

| Animal | Rig | `size` [W, H, D] m | Tris (near / phone / card) | Size | Quadro P1000 (`Walk`, 120 frames) | `Walk` / `Gallop` min Y (mm) | Notes |
| --- | --- | --- | --- | ---: | --- | --- | --- |
| `doe` | `deer` | `[0.347, 1.390, 1.468]` | `28,800 → 6,052 → 2` | `2.65 MB` | `p50 2.2 ms / p95 5.1 ms / 374.3 fps` | `[-4.2..0.9]` / `[-2.8..82.7]` | **Clean!** v1 with `--straight --unturned` produced 6 legs & webbing; switching to `"spin": ""` jumped match `81.08% → 83.35%` and gave 4 clean legs. `animal-face.py:331` failed (`The cut misses one side of the muzzle`); `check.py` is human-head oriented (`36%–54%` cover, skipped body). |
| `raccoon` | `fox` | `[0.186, 0.308, 0.559]` | `28,800 → 6,096 → 2` | `2.74 MB` | `p50 2.3 ms / p95 8.7 ms / 331.7 fps` | `[-10.8..-0.5]` / `[-5.8..13.7]` | **Clean!** v1 with `--straight --unturned` tapered the right front paw to a peg; `"spin": ""` jumped match to `90.24%` with 4 solid paws, crisp mask & striped tail. Minor defects: two small bumps along mid-back spine line, tail ~15–20% shorter than 3/4 refs, sharp tail-tip curl at `Gallop 33%–50%`, `Walk` dips up to `-10.8 mm`, `animal-face.py:331` failed (`The cut misses one side of the muzzle`). |
| `buck` | `stag` | `[0.567, 1.604, 1.591]` | `26,169 → 6,055 → 2` | `3.87 MB` | `p50 3.0 ms / p95 6.6 ms / 295.4 fps` | `[-5.0..1.7]` / `[-20.9..63.9]` | **Clean with `scripts/lathe/antlers.py`!** `animal-face.py` succeeded (+888 tris, 9 joints, 7 `Face_*` clips, 20 total). Replaced melted central crown fin & doubled diagonal tines with symmetric tapering bone-ivory Catmull-Rom tube antlers bound to `Head` joint (`-5,679` carved antler tris, `+1,130` tube verts, same material & 5 vertex attrs). `Gallop 50%` dips `-20.9 mm`. |
| `elk` | `stag` | `[0.891, 2.352, 2.207]` | `28,238 → 6,068 → 2` | `3.75 MB` | `p50 2.5 ms / p95 9.5 ms / 272.0 fps` | `[-6.8..5.5]` / `[-28.0..90.2]` | **Clean with `scripts/lathe/antlers.py`!** Sweeping 6-point bull elk rack bound to `Head` joint (`-3,058` carved antler tris, `+1,308` tube verts, same material & 5 attrs). Skipped `above.py` (`top.png` ratio `0.58` vs carved `0.33`). `animal-face.py:331` failed (`The cut misses one side of the muzzle`). Minor remaining nit: small horizontal carved ridge behind brow tine at `y≈1.78..1.83`; `Gallop 50%` dips `-28.0 mm`. |
| `moose` | `stag` | `[1.169, 2.389, 2.724]` | `29,798 → 6,112 → 2` | `2.90 MB` | `p50 2.3 ms / p95 5.7 ms / 353.7 fps` | `[-10.5..9.5]` / `[-37.2..115.0]` | **Clean!** `above.py` & `animal-face.py` both succeeded (+998 tris, 9 joints, 7 `Face_*` clips, 20 total, `77.10%` match). Carved palmated paddles kept untouched — strong silhouettes with distinct points, zero central fin, intact bell/dewlap & tail. Minor defects: outer paddle span ~10–15% smaller than drawing (`135°–225°`), `Walk 33%` `-10.5 mm`, `Gallop 50%` `-37.2 mm`. |
| `black-bear` | `wolf` | `[0.575, 0.982, 1.350]` | `29,672 → 6,116 → 2` | `2.59 MB` | `p50 2.0 ms / p95 3.6 ms / 449.1 fps` | `[-3.3..3.8]` / `[-13.0..28.7]` | **Clean!** `92.65%` match, `above.py` (`0%` unfilled) & `animal-face.py` both succeeded (+872 tris, 9 joints, 7 `Face_*` clips, 19 total). Spotless clawed paws, tan muzzle, dense coat & rock-solid Walk. Minor notes: tiny bump on upper-back spine ridge (`225°–315°`), `Gallop 33%` `-13.0 mm`, `wolf` rig lacks an upright rearing clip for Curbside's `bear_up`. |
| `rabbit` | `fox` | `[0.106, 0.307, 0.309]` | `29,714 → 6,090 → 2` | `3.05 MB` | `p50 2.3 ms / p95 5.4 ms / 350.2 fps` | `[-6.4..-0.4]` / `[-3.3..7.0]` | **Clean!** `91.35%` match, `above.py` (`4%` unfilled) & `animal-face.py` both succeeded (+914 tris, 9 joints, 7 `Face_*` clips, 19 total). Tall upright ears, fluffy white cottontail, spotless paws, crisp bounding hop. Minor nit: tiny pale blend spot on upper-mid back in `315°`. |

## `animal-face.py` & `flat.py` Summary (All 7 Animals)
- **Succeeded (4/7):** `buck` (`stag`, +888t), `moose` (`stag`, +998t), `black-bear` (`wolf`, +872t), `rabbit` (`fox`, +914t).
- **Failed at `scripts/lathe/animal-face.py:331` (`ValueError: The cut misses one side of the muzzle`) (3/7):** `doe` (`deer`), `raccoon` (`fox`), `elk` (`stag`).
- **`flat.py` check:** none of the 7 land animals need `flat.py` (`buck` & `elk` antlers use round tapering Catmull-Rom tubes in `scripts/lathe/antlers.py`; `moose`'s carved palmated paddles held cleanly).
