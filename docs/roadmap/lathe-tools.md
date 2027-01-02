# Carving tools reference (`scripts/lathe`)

All carving helpers gathered onto one branch (`feat/lathe-tools`) from single-file copies — no wholesale merges of stale branches, no game models, and no large GLBs added.

> **Scope note:** `hair.py` is for **outlines of short hair** (e.g. the police officer proof); longer styles and beards should be judged case-by-case (the fisherman proof looked better without hair cards).

## Which tool for what

| Tool | Use it for | One command |
| --- | --- | --- |
| `make.py` | Full **people-only** pipeline (steps `hands` and `hair` are **off** unless enabled in `make.json`) | `python3 scripts/lathe/make.py FOLDER OUT.glb model=BUILT.glb` |
| `hand_tone.py` | Shift a ready-made `arms` / hands texture to match the cheeks' CIE Lab tone | `python3 scripts/lathe/hand_tone.py IN.glb OUT.glb` |
| `hair.py` | Procedural alpha-cutout hair cards for **outlines of short hair** (`MASK`, zero bright-sky halos) | `python3 scripts/lathe/hair.py IN.glb OUT.glb --mode=short --outline-only --cards=380` |
| `face.py` | Articulated human face rig (13 bones, `Face_*` clips; fallback corner atlas sizes `96/64/48/32`, optional `--teeth-width=` / `--teeth-back=`) | `python3 scripts/lathe/face.py IN.glb OUT.glb [look.png]` |
| `ears.py` | Standalone: attach cupped ears from a 4-view ear sheet (front, side, back, inner 3/4) to an earless hoofed animal or rabbit head | `python3 scripts/lathe/ears.py IN.glb ear.png OUT.glb len=0.165 splay=34 tilt=12 yaw=24` |
| `antlers.py` | Standalone: replace clumped carved antlers (`buck`/`elk`) or attach clean symmetric tubes straight into antlerless pedicle stumps (`--from-pedicles`, supports `buck`/`elk`/`moose`) | `python3 scripts/lathe/antlers.py buck IN.glb OUT.glb --from-pedicles` |
| `flat.py` | Standalone: attach a horizontal whale/dolphin fluke (default) or an upright YZ-plane shark caudal fin (`upright=1` / `--upright`) from a 2-view fin sheet | `python3 scripts/lathe/flat.py IN.glb tail-fin.png OUT.glb upright=1 height=0.34 thick=0.14 embed=0.055` |
| `parts.py` | Declarative parametric prop builder driven by `prop.json` (samples under `scripts/lathe/props/`) | `python3 scripts/lathe/parts.py scripts/lathe/props/coffee-mug.json OUT.glb` |
| `things.py` | Procedural worn/held prop builder for Wardrobe (`hard-hat`, `knit-cap`, `glasses`, `backpack`, `coffee-mug`, `lantern`, `tool-box`, `umbrella`) | `python3 scripts/lathe/things.py RAW_DIR coffee-mug` |
| `hinges.py` | Rigid hinged/sliding prop assembler with parent-child pivots and animation clips | `python3 scripts/lathe/hinges.py prop.glb prop.json parts.json OUT.glb` |

`ears.py`, `antlers.py`, and `flat.py` remain standalone commands (there is no animal `make.py` pipeline in this job). Every new `make.py` step is off unless `make.json` explicitly enables it:

```json
{
  "hands": true,
  "hair": { "mode": "short", "cards": 380, "outlineOnly": true, "beard": false, "swing": 0 }
}
```

## Shared-tool behavior kept

- **`match.py`:** identical between `origin/wip/train-131` and all lathe branches; kept `train-131`.
- **`face.py`:** took the newer patch from `feat/lathe-hair-1` (identical on `wardrobe-1`, `bodies-1`, `animals-2`, `people-1`, `heads-1`): falls back through atlas corner sizes `96, 64, 48, 32` when no `96`-px free patch exists, and adds optional `--teeth-width=` (default `0.70`) and `--teeth-back=` (default `0.0`).
- **`make.py`:** kept `train-131` (`b5e5f3ca1`) behavior (including leaving `pack` clip filtering unchanged), added opt-in `hands` (from `feat/lathe-people-1`) and opt-in `hair` (both **off** unless `make.json` asks), and added a clear missing-file error if `source/head.png` is absent without `without=match`.

## Branch and file table

| Branch | File | Status | Why |
| --- | --- | --- | --- |
| `feat/lathe-hair-1` (`2c3b4d21a`) | `scripts/lathe/hair.py` | Taken | Short-hair outline cards; wired into `make.py` (off unless `make.json` asks). |
| `feat/lathe-hair-1` (`2c3b4d21a`) | `scripts/lathe/face.py` | Taken (shared update) | Newer fallback atlas patch sizes `96/64/48/32` and optional `--teeth-*` flags (defaults unchanged). |
| `feat/lathe-hair-1` (`2c3b4d21a`) | `docs/proof/j412/*` | Left out | Large GLBs/proof images; used read-only for scratch comparison only. |
| `feat/lathe-people-1` (`be10dac3a`) | `scripts/lathe/hand_tone.py` | Taken | CIE Lab cheek-to-hand tone matching; wired into `make.py` as opt-in `hands` step. |
| `feat/lathe-people-1` (`be10dac3a`) | `scripts/lathe/make.py` (`hands` step) | Taken (opt-in) | Made opt-in via `make.json` `"hands": true`; kept `train-131` `pack` behavior. |
| `feat/lathe-ears` (`9109d5e2e`) | `scripts/lathe/ears.py` | Taken | Standalone 4-view ear attachment with clear missing-file errors. Note: `ear.png` and doe GLB are not on `feat/lathe-ears`, so `0.1 mm` proof comparison cannot run yet. |
| `feat/lathe-animals-2` (`b0fd106ab`) | `scripts/lathe/antlers.py` | Taken | Standalone deer/elk antler replacement (`buck`/`elk`). |
| `feat/lathe-animals-2` (`b0fd106ab`) | `animals_mends_j428.py`, `animals_mends_j430.py`, `animals_polish.py`, `flippers_j430.py`, `sea_belly.py`, `heal_skin.py` | Left out | One-off animal repair scripts outside the requested tool set. |
| `feat/lathe-heads-1` (`bcee6370a`) | `scripts/lathe/deer_antlers_j432.py` | Folded into `antlers.py` | Folded as `--from-pedicles` option (supports `buck`, `elk`, `moose`), no job number in name. |
| `feat/lathe-heads-1` (`bcee6370a`) | `scripts/lathe/shark_tail_j432.py` | Folded into `flat.py` | Folded as `upright=1` / `--upright` option, no job number in name. |
| `feat/lathe-worn-1` (`f744e01a3`) | `scripts/lathe/parts.py`, `things.py`, `props/bottle.json`, `props/coffee-mug.json` | Taken | Number 5 of the owner's seven tools: parametric and procedural worn/held prop builders. |
| `feat/lathe-hinges` (`29a34a0ea`) | `scripts/lathe/hinges.py` | Taken | Reusable hinged/sliding rigid-prop GLB assembler. |
| `feat/lathe-hinges` (`29a34a0ea`) | `fishing_boat_v2.py`, `forklift_v2.py` | Left out | Model-specific build scripts, not reusable lathe tools. |
| `feat/lathe-garment-1` (`98905b3c3`) | `garment.py`, `garment_v2.py`, `wrist_blend.py` | Left out | Ended by lead (`clothes come from wardrobe.py`). |
| `feat/lathe-bodies-1` (`ee1806203`) | `scripts/lathe/bodies.py` | Deferred | Allowed by job sheet; left for a follow-up job to keep this change focused. |
| `feat/lathe-wardrobe-1` (`0dfa027c8`) | `scripts/lathe/wardrobe.py` | Deferred | Two-figure `cut`/`swap` outfit assembler; left for a follow-up job alongside `bodies.py`. |
| `feat/lathe-neck` (`6d9121ced`) | `scripts/lathe/neck.py`, `test-neck.py` | Left out | Lives on active branch `feat/lathe-neck` (`6d9121ced`, 0 commits behind); pending its own merge. |
