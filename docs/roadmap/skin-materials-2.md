# Multi-Material Skin Detail & Prop Depth — Second Pass (`feat/skin-materials-2`)

Addresses every code-review finding from `3cbc5b08c` (`19:23 UTC`) and all three visual-review findings from `3d9b41a1f` (`19:18 UTC`). Branched from `origin/feat/skin-materials` (`1d704315e`). Zero game files touched; zero vertex layout changes; both helpers remain **OFF by default**.

## Changes mapped to review items

1. **Signed cotangent frame + back-face flip + `normalScale` (`applySkinDetail.ts`, `applyDeepPropRelief.ts`):** replaced manual `1/max(abs(det), 1e-6)` basis with Three.js's built-in `tangentView`, `bitangentView`, and `normalView` (sign-preserving Schüler frame + automatic back-face flip), multiplying base normals by `normalScale` in both paths.
2. **GLB green-up normal/height convention (`weightMap.ts`, `tileSheet.ts`, `scripts/lathe/skin_bake.py`):** fixed `deriveHeightFromNormalMap` to `gx = -nx/nz, gy = +ny/nz`, and switched `tileSheet.ts` & `skin_bake.py` to matching GLB green-up tangent space (`nx = -dx/inv, ny = +dy/inv` for row-down arrays).
3. **Lit PBR standard material preserved (`applyDeepPropRelief.ts`):** stopped swapping to `MeshBasicNodeMaterial` (`lights = false`). Builds a cloned lit `MeshStandardNodeMaterial` per unique material (leaving original materials unmutated so toggling modes never triggers `Mb.generate()` or black screens), feeding POM-shifted UVs into `colorNode`, `normalNode`, `roughnessNode`, `metalnessNode`, and subtle crevice `aoNode` (`aoStrength = 0.14–0.16`). Full environment IBL, lamps, night lighting, received shadows, `baseColorFactor`, and velocity remain intact.
4. **Fixed POM linear refinement (`applyDeepPropRelief.ts`, `src/experimental/deepSurfaces/material.ts:160`):** replaced `afterH / max(abs(afterH - prevH), 1e-4)` with `afterH / min(afterH - prevH, -0.0001)` in both files. Confirmed via `git grep` that Curbside does not use `deepSurfaces` at any tier (only `examples/features/deep-surfaces` and `evening-street`).
5. **Painted stripes stay flat (`weightMap.ts`):** replaced raw absolute-luminance mixing and per-image min/max stretching with a fixed height scale centered at `0.5` and a small radius-2 high-pass luminance cue capped to `±0.03`.
6. **Hardware-mipped `DataArrayTexture` (`tileSheet.ts`, `applySkinDetail.ts`, `applyDeepPropRelief.ts`):** replaced the packed 4×2 atlas with standalone periodic slices (`9` active layers: `knit`, `canvas`, `leather`, `skin_pores`, `short_fur`, `worn_wood`, `cast_iron`, `brushed_metal`, `painted_metal`) plus virtual `'none'` slot (`tileIndex: -1`, zero fetches), with `RepeatWrapping` and hardware mipmaps (no mip 1+ neighbor bleed).
7. **Attribute + `matrixWorld` meters-per-UV estimator (`weightMap.ts`, `applySkinDetail.ts`):** added `estimateMetersPerUvUnitFromAttributes` reading `getX`/`getY`/`getZ` and applying `matrixWorld` (supports quantized, interleaved, and scaled meshes).
8. **Wrap / matrix / UV channel handling (`applySkinDetail.ts`, `applyDeepPropRelief.ts`):** applies 2D texture `matrix`, uses each map's `channel`, only clamps UVs to `[0, 1]` under `ClampToEdgeWrapping` (never clamps `RepeatWrapping`), and skips + warns when maps use mismatched UV channels.
9. **Palette & classifier ordering + exact sum `255` (`weightMap.ts`, `tileSheet.ts`):** added fine enamel `painted_metal` (`slope 0.36`, `normalStrength 0.12`, zero Voronoi cells), lightened `canvas` weave (`normalStrength 0.45`), added `'none'` smooth slot for reflective bands and lamps, matched hi-vis orange & brown leather before skin (`worker` / `workerLeather`), added Bloodlathe part-name preference when supplied, and implemented largest-remainder rounding (`quantizeWeightsTo255`) guaranteeing exact sum `255`.
10. **Ref-counted material restoration (`applySkinDetail.ts`, `applyDeepPropRelief.ts`):** tracked shared materials via `WeakMap` ref-counts (deleting previously absent node properties on final restore in `applySkinDetail.ts`, swapping cloned materials in `applyDeepPropRelief.ts`).
11. **Offline Python baker only (`scripts/lathe/skin_bake.py`, `examples/features/skin-materials/main.ts`, `docs/materials-skin.md`):** removed the 4M-texel JS load-time bake loop from the feature page and docs; phone baking now runs offline after `pack.py` writing mipmap-ready WebP normal/ORM textures.

## Visual inspection & measured brightness (`Quadro P1000`, `nvidia`/`pascal`, `fallback: false`, unobstructed)

All proof sheets in `docs/proof/j400/`: `j400_{fishing-boat,forklift,dock-robot,dock-worker,harbor-dog}.jpg`, `j400_deep_surfaces_slanted.jpg`, and `j400_metrics.json`.

| Model | `m/UV` | Base L (`0.6 m`) | Detail L (`Δ%`) | 3rd mode L (`Δ%`) | `errs` | Visual observation |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| `fishing-boat` | `1.957` | `200.80` | `197.94 (-1.42%)` | `depth`: `198.23 (-1.28%)` | `0` | Crisp wood fibers & plank seams; full lit brightness preserved; minor 1-px UV seam step at bottom plank edge under POM. |
| `forklift` | `0.746` | `116.47` | `116.18 (-0.25%)` | `depth`: `116.18 (-0.25%)` | `0` | Yellow sheet metal is smooth satin enamel orange peel (no cracked leather); leather seat & dark metal read cleanly; identical brightness (`-0.25%`). |
| `dock-robot` | `2.090` | `91.65` | `91.78 (+0.13%)` | `baked`: `91.78 (+0.14%)` | `0` | Orange armor is satin painted metal; steel joints crisp; offline `2048` bake matches runtime. |
| `dock-worker` | `1.674` | `139.16` | `139.06 (-0.07%)` | `baked`: `139.00 (-0.11%)` | `0` | Silver reflective bands are pure smooth (`none`); hi-vis orange vest has light canvas weave; knit sweater reads cleanly. |
| `harbor-dog` | `1.118` | `121.00` | `120.84 (-0.14%)` | `baked`: `120.64 (-0.30%)` | `0` | Directional short fur, smooth red collar, clean fade at `3.0 m`. |

Additional checks: `boat-webgl-depth` `errs=0`, `worker-webgl-detail` `errs=0`, `deep-surfaces` slanted `errs=0` (cobbles, brick wall, bark, stone pedestal crisp with zero banding).

Offline bake outputs (`scripts/lathe/skin_bake.py`, `2048px` WebP): `forklift 1.36 MB`, `fishing-boat 2.14 MB`, `dock-robot 4.11 MB`, `harbor-dog 4.71 MB`, `dock-worker 8.19 MB` (due to multi-material `body+hat+arms+face` each baked at `2048`).
