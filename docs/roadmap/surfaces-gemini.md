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
| `stone` | `3.35 MB` | 666 KB | 575 KB | 1.4 MB | 267 KB | 586 KB | `0.0716 / 0.0890` | `0.0231 / 0.0379` |
| `mud` | `3.61 MB` | 529 KB | 572 KB | 1.4 MB | 510 KB | 706 KB | `0.0608 / 0.0545` | `0.0213 / 0.0186` |
| `oak` | `3.26 MB` | 524 KB | 567 KB | 1.3 MB | 359 KB | 656 KB | `0.0574 / 0.0499` | `0.0246 / 0.0135` |
| `brick` | `2.02 MB` | 490 KB | 246 KB | 974 KB | 42 KB | 323 KB | `0.0470 / 0.0616` | `0.0202 / 0.0329` |
| `cobbles` | `3.63 MB` | 557 KB | 564 KB | 1.5 MB | 460 KB | 663 KB | `0.0462 / 0.0548` | `0.0203 / 0.0293` |

Every set is strictly under `4 MB` (`2.02 MB` to `3.63 MB`). Proof sheets:
- [j281_repeat_4x4.jpg](../proof/j281/j281_repeat_4x4.jpg) (4×4 tile repeat check, `147.3 KB`)
- [j281_maps_grid.jpg](../proof/j281/j281_maps_grid.jpg) (all 5 maps × 6 surfaces, `187.5 KB`)

## Derivation Notes

- Large-scale luminance leveling (two-pass circular box blur) removes macro shading gradients before toroidal variance-preserving edge blending so masonry and cobble courses repeat cleanly without horizontal bands.
- `oak` uses a narrow X seam blend (`bwX = 0.018`) on a partial-edge-plank source albedo so vertical boards wrap seamlessly across horizontal boundaries without ghosting double planks.
- Height maps receive a 1 px circular denoise prior to Sobel normal and multi-radius cavity AO derivation to eliminate JPEG micro-speckle and keep WebP sets compact.
- `brick` separates sandy-grey mortar from burnt red brick via warmth (`r - b`) and luminance; `cobbles` and `mud` drive roughness lower on wet worn crowns and damp hoof depressions respectively.
