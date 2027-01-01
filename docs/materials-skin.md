# Multi-Material Skin Micro-Detail & Static Prop Depth (`src/materials/`)

Job 399 adds two opt-in utilities (**both OFF by default**, zero game files touched, zero vertex layout changes, zero shader-book drift):

## 1. Shared 4×2 tile sheet + 512 RGBA weight map (`applySkinMicroDetail`)

- **`generateSharedTileSheet(tileSize = 256)`** (`src/materials/tileSheet.ts`): deterministic procedural seamless 4×2 atlas packing `(nx, ny, roughnessDelta, height)` in RGBA8 across 8 surfaces: `knit`, `canvas`, `leather`, `skin_pores`, `short_fur`, `worn_wood`, `cast_iron`, `brushed_metal`.
- **`buildWeightMap(opts)`** (`src/materials/weightMap.ts`): produces a normalized 512×512 RGBA weight map (channels sum to 255) selecting up to 4 material slots per model, with built-in Bloodlathe classifiers (`WEIGHT_CLASSIFIERS.{robot,worker,animal,forklift,boat}`).
- **`estimateMetersPerUvUnit(positions, uvs, indices)`**: computes triangle-area-weighted `sqrt(worldArea / uvArea)` so physical tile size in metres stays consistent across UV islands.
- **`applySkinMicroDetail(root, opts)`** (`src/materials/applySkinDetail.ts`):
  - Modifies only `normalNode` and `roughnessNode` on existing `MeshStandardMaterial` / `MeshStandardNodeMaterial` instances — **no extra vertex attributes, no second material, no second pass**.
  - Blends detail normals over the model's existing normal map using **Reoriented Normal Mapping (RNM)**, nudges roughness, and computes explicit screen-space derivatives outside divergent control flow with `.level(lod)` inset sampling so the packed atlas never bleeds mip borders or fails WGSL uniformity checks.
  - Smoothly fades out between `fadeStartMeters` (`1.2 m`) and `fadeEndMeters` (`4.5 m`) and skips all 4 tile fetches beyond `fadeEndMeters`.
  - **`enabled` defaults to `false`**; passing `tier: 'phone'` is also a pure no-op.
- **Phone bake path (`bakeMicroDetailIntoNormalMap`)**: bakes the exact same RNM micro-detail into a 2048×2048 normal map and nudged ORM texture offline or once at load — zero shader cost on phones.

## 2. Rigid static prop parallax depth (`applyDeepPropRelief`)

- Reuses the cotangent-frame Parallax Occlusion Mapping (10-step linear + midpoint refine) and 4-step grazing self-shadowing from `src/experimental/deepSurfaces/` directly over a rigid prop's own GLB albedo/normal/ORM textures and integrated height map (`buildPropHeightTexture` / `deriveHeightFromNormalMap`).
- **Off by default**, skipped on `tier: 'phone'`, and **skips `THREE.SkinnedMesh`** (skin bends, where UV shifting swims).
- Uses screen-space `dFdx`/`dFdy` cotangent vectors so vertex layouts remain unchanged.

## Example

Open `examples/features/skin-materials/index.html` (`?glb=...&kind=boat|forklift|robot|worker|animal&mode=base|detail|depth|baked&dist=0.6|3.0&tier=phone|high&backend=webgpu|webgl`).
