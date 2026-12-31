# Job 281 · Six Seamless 2K Surface Sets (`feat/surfaces-gemini`)

Six seamless `2048×2048` PBR surface sets derived from generated shadowless diffuse albedos (tool recorded in each `source.json`), matching the historic valley look of `1500.webp`, `1700.webp`, and `door.webp` without reading `key.md` or `prompts.md`.

Each directory under `docs/roadmap/valley/sets/<surface>/` contains:
- `color.webp` (sRGB seamless albedo)
- `height.webp` (linear relative elevation)
- `normal.webp` (OpenGL tangent-space `+X` right, `+Y` up, `+Z` out)
- `roughness.webp` (linear; damp mud ruts and rain-wet cobble crowns darker/glossier, plaster/brick/moss matte)
- `hollows.webp` (linear multi-radius cavity AO)
- `source.json` (generation tool, date, physical scale `2m × 2m`, resolution, normal convention, exact prompt)

## Set Sizes & Seam Checks

| Surface | Total Size | Color | Height | Normal | Roughness | Hollows | Edge Delta Before (X / Y) | Edge Delta After (X / Y) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `plaster` | `3.55 MB` | 488 KB | 601 KB | 1.5 MB | 122 KB | 948 KB | `0.0411 / 0.0421` | `0.0144 / 0.0178` |
| `stone` *(pass 2)* | `3.55 MB` | 654 KB | 569 KB | 1.4 MB | 269 KB | 715 KB | `0.0653 / 0.0798` | `0.0228 / 0.0369` |
| `mud` *(pass 2)* | `3.28 MB` | 585 KB | 524 KB | 1.1 MB | 541 KB | 579 KB | `0.0527 / 0.0519` | `0.0211 / 0.0224` |
| `oak` *(pass 2)* | `2.93 MB` | 375 KB | 514 KB | 1.2 MB | 291 KB | 608 KB | `0.0297 / 0.0354` | `0.0082 / 0.0168` |
| `brick` | `2.02 MB` | 490 KB | 246 KB | 974 KB | 42 KB | 323 KB | `0.0470 / 0.0616` | `0.0202 / 0.0329` |
| `cobbles` | `3.63 MB` | 557 KB | 564 KB | 1.5 MB | 460 KB | 663 KB | `0.0462 / 0.0548` | `0.0203 / 0.0293` |

Every set is strictly under `4 MB` (`2.02 MB` to `3.63 MB`). Proof sheets:
- [j281_repeat_4x4.jpg](../proof/j281/j281_repeat_4x4.jpg) (4×4 tile repeat check, `175.1 KB`)
- [j281_maps_grid.jpg](../proof/j281/j281_maps_grid.jpg) (all 5 maps × 6 surfaces, `175.6 KB`)
- [j281_3d_sidelit_high.jpg](../proof/j281/j281_3d_sidelit_high.jpg) (3D eye-height side-lit High `6×3 m` wall/ground showcase, `181.2 KB`)

## Pass 2 Redos (2026-12-31)

Left `brick`, `plaster`, and `cobbles` untouched. Regenerated:
- **`mud`:** removed repeating dark clump/4-column artifact with a uniform fine damp packed-earth albedo (`bwX/bwY = 0.16`, `level = 0.85`, 2 px height denoise → `3.28 MB`).
- **`oak`:** switched to 7 horizontal weathered oak boards with continuous grain straight across the X seam (`bwX = 0.035`, `bwY = 0.006`, `rip = 0`, `level = 0.92` → edge delta `0.0082 / 0.0168`, `2.93 MB`), staggered irregular butt joints, and zero pale edge bands.
- **`stone`:** regenerated coursed fieldstone/sandstone masonry with cool grey, buff, pale ochre, and warm terracotta stones evenly interspersed (`3.55 MB`).
- Added 3D eye-height side-lit High proof sheet (`j281_3d_sidelit_high.jpg`): `6×3 m` walls (`plaster`, `stone`, `brick`, `oak`) and `6×3 m` ground slabs (`mud`, `cobbles`) at `2×2 m` tile scale with `240×120` displacement, OpenGL normal maps, roughness maps, cavity AO, and `2048²` raking side-light shadows.

## Derivation Notes

- Large-scale luminance leveling (two-pass circular box blur) removes macro shading gradients before toroidal variance-preserving edge blending so masonry and cobble courses repeat cleanly without horizontal bands.
- `oak` uses a narrow X seam blend (`bwX = 0.018`) on a partial-edge-plank source albedo so vertical boards wrap seamlessly across horizontal boundaries without ghosting double planks.
- Height maps receive a 1 px circular denoise prior to Sobel normal and multi-radius cavity AO derivation to eliminate JPEG micro-speckle and keep WebP sets compact.
- `brick` separates sandy-grey mortar from burnt red brick via warmth (`r - b`) and luminance; `cobbles` and `mud` drive roughness lower on wet worn crowns and damp hoof depressions respectively.

## Job 297 — Calmer Two-Layer Relief (No Popcorn)

Re-derived `height.webp`, `normal.webp`, `roughness.webp`, and `hollows.webp` for all 6 existing seamless `2048×2048` `color.webp` tiles using a toroidal two-layer height model (**90% broad shape + 10% fine grain**) and normal scales near **~1/4 of pass 2** (`0.65–1.15`). Eliminating single-scale pixel-luminance noise removed the raking-light popcorn look AND shrunk every set **2–5×**:

| Surface | Total Size (Pass 2 → Calm) | Normal Scale | Roughness Range (mean) | Height Edge Delta (X / Y) | What Changed |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `plaster` | `3.55 MB → 948 KB` | `0.65` | `0.82–0.92` (`0.84`) | `0.0022 / 0.0019` | Wide trowel waves (`r=48`), sparse hairline cracks (`r=12`), tiny grit ×0.10 |
| `stone` | `3.55 MB → 1.6 MB` | `1.05` | `0.66–1.00` (`0.71`) | `0.0056 / 0.0216` | Flat calm faces, recessed mortar joints only (`r=28`), smooth worn crowns vs matte mortar |
| `brick` | `2.02 MB → 1.2 MB` | `1.00` | `0.62–0.94` (`0.67`) | `0.0017 / 0.0016` | Calm kiln-fired clay faces, clean recessed cool mortar, glossier dark bricks |
| `oak` | `2.93 MB → 620 KB` | `0.72` | `0.53–0.99` (`0.57`) | `0.0004 / 0.0013` | Anisotropic horizontal grain (`rx=44, ry=1`), shallow fibers ×0.10, matte seams/pores |
| `mud` | `3.28 MB → 784 KB` | `0.80` | `0.33–0.80` (`0.54`) | `0.0008 / 0.0008` | Wide gentle ruts (`r=36/12`), distinct damp glossy ruts vs matte dry highs |
| `cobbles` | `3.63 MB → 1.1 MB` | `1.15` | `0.29–0.78` (`0.36`) | `0.0026 / 0.0061` | Smooth domed granite crowns (`r=9`), recessed gritty joints, polished damp tops |

Proof sheets (Three.js WebGPU, Quadro P1000, `6×3 m` wall/ground at `2×2 m` tile scale, `240×120` subtle displacement `0.008–0.026 m`, `2048²` shadows):
- [j297_3d_sidelit_high.jpg](../proof/j297/j297_3d_sidelit_high.jpg) (raking side sun, `143.3 KB`)
- [j297_3d_noon_high.jpg](../proof/j297/j297_3d_noon_high.jpg) (noon sun, `152.5 KB`)

