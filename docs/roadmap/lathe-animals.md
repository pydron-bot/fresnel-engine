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
| `doe` | `deer` | `[0.347, 1.390, 1.386]` | `28,800 → 6,052 → 2` | `3.63 MB` | `p50 2.2 ms / p95 4.2 ms / 416.1 fps` | `[-4.2..0.9]` / `[-2.8..82.7]` | **Clean (polished)!** `"spin": ""` fixed v1's 6 legs; `animals_polish.py` relaxed & broadened the tail downward `72°` (resting white-tailed deer tail). `animal-face.py:331` failed (`The cut misses one side of the muzzle`). |
| `raccoon` | `fox` | `[0.186, 0.305, 0.559]` | `28,800 → 6,096 → 2` | `4.24 MB` | `p50 2.0 ms / p95 4.2 ms / 446.4 fps` | `[-10.8..-0.5]` / `[-5.8..13.7]` | **Clean (polished)!** `"spin": ""` fixed v1's peg right-front paw (`90.24%` match); `animals_polish.py` smoothed 304 dorsal bump verts & softened 14,332 rump tail-ring texels. Minor notes: subtle flat crest on dorsal arch, faint underside tail-root ring visible at `180°`, `Walk` dips `-10.8 mm`, `animal-face.py:331` failed. |
| `buck` | `stag` | `[0.567, 1.604, 1.495]` | `26,169 → 6,055 → 2` | `4.80 MB` | `p50 2.0 ms / p95 4.0 ms / 436.0 fps` | `[-5.0..1.7]` / `[-5.9..78.9]` | **Clean (polished)!** `antlers.py` tube rack + `animal-face.py` (20 anims!); `animals_polish.py` relaxed & broadened tail downward `72°` and lifted `Gallop Body.y` `+15 mm` (`-20.9 → -5.9 mm`). |
| `elk` | `stag` | `[0.891, 2.352, 2.207]` | `27,721 → 6,067 → 2` | `4.68 MB` | `p50 2.0 ms / p95 3.9 ms / 450.3 fps` | `[-8.3..1.5]` / `[-9.1..109.3]` | **Clean (polished)!** `antlers.py` sweeping 6-point rack; `animals_polish.py` stripped **517 remaining rear-head antler-base lump tris** (single clean pair of ears!) and lifted `Gallop Body.y` `+24 mm` (`-28.0 → -9.1 mm`). `animal-face.py:331` failed. |
| `moose` | `stag` | `[1.169, 2.389, 2.724]` | `29,798 → 6,112 → 2` | `3.98 MB` | `p50 2.0 ms / p95 4.0 ms / 443.8 fps` | `[-10.5..9.5]` / `[-4.2..148.0]` | **Clean (polished)!** Carved palmated paddles kept untouched, `above.py` & `animal-face.py` succeeded (20 anims!); `animals_polish.py` lifted `Gallop Body.y` `+33 mm` (`-37.2 → -4.2 mm`). |
| `black-bear` | `wolf` | `[0.575, 0.982, 1.350]` | `29,672 → 6,116 → 2` | `2.59 MB` | `p50 2.0 ms / p95 3.9 ms / 446.9 fps` | `[-3.3..3.8]` / `[-13.0..28.7]` | **Clean (polished)!** `92.65%` match, `above.py` (`0%` unfilled) & `animal-face.py` succeeded (19 anims!). `animals_polish.py` smoothed **894 upper-back dorsal knob verts** (`225°–315°` back curve now smooth!). `wolf` rig lacks upright rearing clip for `bear_up`. |
| `rabbit` | `fox` | `[0.106, 0.307, 0.277]` | `29,714 → 6,090 → 2` | `3.05 MB` | `p50 2.0 ms / p95 3.6 ms / 444.6 fps` | `[-6.4..-0.4]` / `[-3.3..7.0]` | **Clean (polished)!** `91.35%` match, `above.py` (`4%` unfilled) & `animal-face.py` succeeded (19 anims!). `animals_polish.py` reshaped **1,437 tail verts** from protruding stick into compact round fluffy tuft seated on the rump! |
| `harbor-cat` (recarve) | `fox` | `[0.144, 0.402, 0.521]` | `29,720 → 6,100 → 2` | `2.88 MB` | `p50 2.0 ms / p95 3.6 ms / 457.1 fps` | `[-2.1..-0.2]` / `[-4.9..11.5]` | **Right front paw FIXED!** Switching `"--straight --unturned"` → `""` yielded 4 identical round solid paws (`89.22%` match), intact notched left ear, `above.py` (`3%` unfilled), and `animal-face.py` succeeded (+920t, 9 joints, 19 anims!). |

## `animal-face.py` & `flat.py` Summary (All 7 Animals)
- **Succeeded (4/7):** `buck` (`stag`, +888t), `moose` (`stag`, +998t), `black-bear` (`wolf`, +872t), `rabbit` (`fox`, +914t).
- **Failed at `scripts/lathe/animal-face.py:331` (`ValueError: The cut misses one side of the muzzle`) (3/7):** `doe` (`deer`), `raccoon` (`fox`), `elk` (`stag`).
- **`flat.py` check:** none of the 7 land animals need `flat.py` (`buck` & `elk` antlers use round tapering Catmull-Rom tubes in `scripts/lathe/antlers.py`; `moose`'s carved palmated paddles held cleanly).
