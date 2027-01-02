# Job 445 — Why Ears Tear: Separate Ear Sheet (`feat/lathe-ears`)

**Verdict: PROVEN — ears went from shredded/torn in `OLD` to smooth, thick, cupped, and naturally seated in `NEW`, with zero extra materials and zero extra draw calls.** Trialled on the **white-tailed doe** only (original studio `doe` drawings and `out/beast/doe/` were restored from backup; no game model was replaced).

Branched from `origin/wip/train-129` (`4c7ded799`).

## Root Cause & Why This Works

Even with exact `2:1` head turnarounds and thick sculpted ears (Job 441), carving thin protruding ears inside `spin` caused `2.70%` head disagreement and shredded ear rims. Drawing the head **completely bald/earless** dropped Bloodlathe's `animal.sh doe look` head disagreement from **`2.70%` → `1.00%`**, and gave `spin` a clean cranium (`mean match 79.62%`, `side 3: 93.16%`, `side 7: 92.36%`, eyes `29.6 / 31.1 mm`, `1.0 mm` vertical diff).

## Tool Change (`scripts/lathe/ears.py`)

Modeled directly after `scripts/lathe/flat.py`:

```sh
python3 scripts/lathe/ears.py IN.glb ear.png OUT.glb \
  [len=0.165] [splay=34] [tilt=12] [yaw=24] [embed=0.048] [back=0.012] [side=0.0] [lift=0.0] [share=0.82]
```

- **Input `ear.png` (`2048×512`, pure `#0000e6` backdrop):** 4 orthographic views of **one** ear left-to-right: front inner dish, side thickness/curve profile, solid back, inner 3/4 view (flat base at bottom).
- **Largest-component masking** per quarter (ignores stray backdrop specks) + distance-field paint dilation so mipmaps/Lanczos never grab backdrop blue.
- **Watertight cupped 3D loft** (`28 × 20` grid): rounded convex back dome + concave inner dish with minimum wall thickness so tips never self-intersect, rim normals welded across inner/back seam, flat base capped.
- **Surface-snapped seating:** finds `Head` joint vertices, locates the cranium crown, projects `base_y` onto the actual skull surface around `(±lat, base_z)` (90th percentile height of nearby skull vertices), then sinks it inward by `embed = 0.048 m` so curved skulls never leave a daylight gap.
- **Clean mirroring & rigging:** mirrors left ear across `X = 0` (flipping triangle winding), copies skinning from the nearest skull anchor (`Head` joint `8`).
- **Zero extra materials / draw calls:** rescales existing UVs into the top `share = 0.82` of the body atlas and packs cropped front + back ear paint into the bottom `1 - share` strip with gentle taupe colour matching (`crown=[126, 106, 99]` vs `ear_back=[132, 115, 100]`, gain `[0.95, 0.92, 0.99]`).

## Recipe (Repeatable for Rabbit, Buck, Elk, Moose)

1. Draw an **earless** `2048×1024` (`2:1`) `head.png` on `#0000e6` matching the body fur hue.
2. Draw a **single ear** `2048×512` `ear.png` on `#0000e6`: front inner dish | side profile | solid back | inner 3/4, flat base.
3. Remove stale `head-normal.png` before running `animal.sh NAME look` and `animal.sh NAME`.
4. Attach ears: `python3 scripts/lathe/ears.py out/beast/NAME/NAME.glb ear.png out/NAME-ears.glb`.
5. Inspect 8 sides + head close-ups on hardware WebGPU before approving any replacement.

## Doe Proof (`docs/proof/j445/doe_ears_sheet.jpg`)

Rendered on **NVIDIA Quadro P1000** (Vulkan WebGPU): `doe-with-ears.glb` (`7.24 MB`, `32,900` tris = `28,800` base + **`4,100` for both ears**, `3` materials / `0` extra draws, `0` NaNs).

- **Ears (`NEW` vs `OLD`):** every angle (`0°–315°` and all 4 close-ups) is dramatically cleaner than the shredded baseline — crisp cupped rims, smooth plump back domes, natural cream inner fur, `95–99%` taupe colour match, and **zero daylight gap** after surface-snapping `base_y` (`embed=0.048`, `back=0.012`, `splay=34°`, `tilt=12°`, `yaw=24°`).
- **Honest defects remaining on the carved head (not caused by `ears.py`):**
  1. Faint rectangular projection seam / texture step across the nape (`NEW side`, `NEW back`) where `spin` transitions between `head.png` and `body.png`.
  2. Small grey specks on the side of the muzzle tip (`NEW front`, `NEW q34`).

## Verification

- `animal.sh doe look` → `body: 1.14%`, **`head: 1.00%`** (down from `2.70%`).
- `animal.sh doe` → exit `0`, `mean match 79.62%`, eyes `29.6 / 31.1 mm` (`1.0 mm` Y diff).
- `ears.py` → `4,100` triangles, `0` NaNs in positions/normals/UVs, `0` extra materials/draws.
- Original doe backup restored cleanly to local Bloodlathe studio and output folders.
- Visually inspected `docs/proof/j445/doe_ears_sheet.jpg` at full resolution (caught and fixed a `~2 cm` floating gap on the first pass before re-rendering!).
