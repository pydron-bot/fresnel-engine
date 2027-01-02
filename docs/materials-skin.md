# Multi-Material Skin Micro-Detail & Static Prop Depth (`src/materials/`)

Opt-in surface relief utilities (**OFF by default**, zero game files touched, zero vertex layout changes, zero shader-book drift):

## 1. Shared `DataArrayTexture` + 512 RGBA weight map (`applySkinMicroDetail`)

- **`generateSharedTileSheet(tileSize = 256)`** (`src/materials/tileSheet.ts`): deterministic periodic layers (one standalone square slice per material — **no packed atlas**, eliminating mip 1+ neighbor bleed!) packing `(nx, ny, roughnessDelta, height)` in **GLB green-up tangent space** (`nx = -dx/inv`, `ny = +dy/inv` for row-down arrays).
  - Layers `0..8`: `knit`, `canvas` (light weave), `leather`, `skin_pores`, `short_fur`, `worn_wood`, `cast_iron` (raw cast parts only), `brushed_metal`, `painted_metal` (very fine enamel orange peel, ~1/10th slope of `cast_iron`, no cells).
  - Virtual slot `'none'` (`tileIndex: -1`): zero texture sample, pure smooth surface (used for reflective safety bands and lamps).
- **`buildWeightMap(opts)`** (`src/materials/weightMap.ts`): produces an exact-sum-`255` RGBA weight map via largest-remainder quantization. Built-in classifiers (`WEIGHT_CLASSIFIERS.{robot,worker,workerLeather,animal,forklift,boat}`) match hi-vis orange, reflective bands, and brown leather before skin, and prefer Bloodlathe part names whenever provided.
- **`estimateMetersPerUvUnitFromAttributes(posAttr, uvAttr, indexAttr, matrixWorld)`**: reads vertices with `getX`/`getY`/`getZ` and applies `matrixWorld` so quantized, interleaved, and scaled meshes get exact metres per UV unit.
- **`applySkinMicroDetail(root, opts)`** (`src/materials/applySkinDetail.ts`):
  - Uses Three.js `tangentView`, `bitangentView`, and `normalView` (sign-preserving cotangent frame with automatic back-face flip + `normalScale`).
  - Respects map UV `channel` and affine `matrix` (skips and warns on mismatched channels across maps).
  - Ref-counts original material state in a `WeakMap` so applying twice or across cloned meshes sharing a material restores `normalMap` and `roughnessMap` intact on `dispose()`.
  - Smoothly fades out from `fadeStartMeters` (`1.2 m`) to `fadeEndMeters` (`4.5 m`) and skips layer fetches beyond `fadeEndMeters`.
  - **`enabled` defaults to `false`**; passing `tier: 'phone'` is a pure no-op.

## 2. Rigid static prop parallax depth (`applyDeepPropRelief`)

- **Keeps the model's own lit `MeshStandardMaterial` / `MeshStandardNodeMaterial`** (preserving environment IBL, scene lamps, night lighting, received shadows, `baseColorFactor`, and velocity!), feeding POM-shifted UVs into `colorNode`, `normalNode`, `roughnessNode`, `metalnessNode`, and subtle crevice `aoNode`.
- Uses fixed linear refinement `w = clamp(afterH / min(afterH - prevH, -1e-4), 0, 1)` (also fixed in `src/experimental/deepSurfaces/material.ts`).
- Integrates height from GLB green-up normal maps (`gx = -nx/nz`, `gy = +ny/nz`) in a fixed range around `0.5` with only a small high-pass luminance cue (`±0.03`), so flat painted stripes never carve trenches.
- Respects wrap modes (`RepeatWrapping` is not clamped to `[0, 1]`), texture `matrix`, UV `channel`, and ref-counted material restoration.
- **Off by default**, skipped on `tier: 'phone'`, and **skips `THREE.SkinnedMesh`**.

## 3. Offline phone baking (`scripts/lathe/skin_bake.py`)

Phone builds bake multi-material RNM relief **offline only** after `pack.py` — never in a page load loop:

```bash
python3 scripts/lathe/skin_bake.py input.glb output.glb <worker|animal|robot|forklift|boat> [size=2048] [m_per_uv=2.0]
```

This writes finished mipmap-ready WebP normal & ORM textures directly into the GLB with zero runtime shader or CPU startup cost.

## Example

Open `examples/features/skin-materials/index.html` (`?glb=...&bakedGlb=...&kind=boat|forklift|robot|worker|animal&mode=base|detail|depth|baked&dist=0.6|3.0&tier=phone|high&backend=webgpu|webgl`).
