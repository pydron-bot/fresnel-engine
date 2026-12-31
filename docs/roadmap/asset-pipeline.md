# Asset Pipeline (`feat/asset-pipeline` · Job 260)

One command and one Studio button that turn any source `.glb` into game-ready files with `EXT_meshopt_compression`, `KHR_mesh_quantization`, `MSFT_lod` simplification, optional KTX2/WebP texture packing, tier budget checks, and a savings report.

## Usage

### Command line
```bash
npm run asset:pack -- <file.glb|dir>... [--out=DIR] [--tier=phone|low|medium|high|ultra] \
  [--lods=0.5,0.25] [--no-meshopt] [--no-quantize] [--ktx2] [--json=FILE] [--md=FILE]
```
Backed by [`src/experimental/imports/assetPipeline.ts`](../../src/experimental/imports/assetPipeline.ts) (reusing [`buildModel.ts`](../../src/experimental/imports/buildModel.ts), `meshoptimizer`, and `MeshoptSimplifier`).

### Studio button
Open **Studio → Project → Optimize GLB…** (`examples/studio/project/page.ts`), pick any `.glb`, inspect the before/after byte savings, LOD triangle ladder, and phone budget pass/fail summary, and download either the optimized `.opt.glb` or `.report.json`.

## Delivery choices

For Curbside, run the [model review](small-models.md) again after changing a source or packing rule. Keep the authored GLBs full size. Both builds use the smaller bytes only when the source and output match their approved fingerprints. The review checks the proposed set together in every town on both renderers before writing the list. A standalone model viewer cannot show which windows disappear down a street.

See the [90-model inventory](model-inventory.md), [tested Curbside models](small-models.md) and [181 texture trials](texture-inventory.md). The GLB packer now uses Sharp to decode images for the Node KTX2 encoder. `--ktx2` includes mipmaps and handles color and normal maps separately. The receiver must support KHR_texture_basisu. Test the **actual game loader** before switching assets. For example, from a fresh development install run

```sh
npm run asset:pack -- examples/public/assets/tethered/grenade_haze.glb --ktx2 --tier=phone --out=node_modules/.small-models/cli
```

The resulting GLB has an embedded image/ktx2 picture. It is a trial output. Game builds keep the texture choices documented above.

## Earlier rc.112 comparison on 15 Curbside GLBs

The earlier run did not have an encoder installed. Note also that `vehicles.glb`, `coachwork.glb`, `props.glb`, `weapons.glb`, and `pickups.glb` are multi-item *packs* (so their aggregate material/triangle counts trip single-asset budgets; individual characters all pass).

| Asset | Raw Before | Raw After | Raw Saved | Gzip Before | Gzip After | Gzip Saved | LOD Triangles | Budget | Notes |
|---|---:|---:|---:|---:|---:|---:|---|---|---|
| `vehicles.glb` | 1550.0 KB | 1189.4 KB | **23.3%** | 196.1 KB | 180.8 KB | **7.8%** | 16486 / 15627 / 15432 | FAIL (maxMaterials: 25>16) | KHR_mesh_quantization, MSFT_lod, EXT_meshopt_compression |
| `coachwork.glb` | 2075.1 KB | 1513.9 KB | **27%** | 323.0 KB | 265.8 KB | **17.7%** | 43240 / 40001 / 33332 | FAIL (maxTriangles: 75027>45000, maxVertices: 156907>65000, maxMaterials: 37>16) | KHR_mesh_quantization, MSFT_lod, EXT_meshopt_compression |
| `props.glb` | 987.7 KB | 948.3 KB | **4%** | 115.8 KB | 113.9 KB | **1.6%** | 8155 / 8155 / 8141 | FAIL (maxMaterials: 145>16) | KHR_mesh_quantization, MSFT_lod, EXT_meshopt_compression |
| `player.glb` | 454.9 KB | 407.9 KB | **10.3%** | 115.2 KB | 87.0 KB | **24.5%** | 5707 / 3792 / 2955 | PASS | KHR_mesh_quantization, MSFT_lod, EXT_meshopt_compression |
| `player_f.glb` | 462.3 KB | 417.8 KB | **9.6%** | 115.7 KB | 89.2 KB | **22.9%** | 5687 / 3877 / 3088 | PASS | KHR_mesh_quantization, MSFT_lod, EXT_meshopt_compression |
| `ped_coat.glb` | 461.2 KB | 418.9 KB | **9.2%** | 118.6 KB | 88.1 KB | **25.7%** | 5973 / 4002 / 3115 | PASS | KHR_mesh_quantization, MSFT_lod, EXT_meshopt_compression |
| `ped_slim.glb` | 469.7 KB | 417.5 KB | **11.1%** | 119.9 KB | 87.5 KB | **27%** | 5995 / 3958 / 3036 | PASS | KHR_mesh_quantization, MSFT_lod, EXT_meshopt_compression |
| `ped_stocky.glb` | 456.1 KB | 415.0 KB | **9%** | 114.2 KB | 86.5 KB | **24.2%** | 5641 / 3816 / 3054 | PASS | KHR_mesh_quantization, MSFT_lod, EXT_meshopt_compression |
| `cop.glb` | 362.0 KB | 335.3 KB | **7.4%** | 86.4 KB | 66.2 KB | **23.4%** | 3816 / 2460 / 2021 | PASS | KHR_mesh_quantization, MSFT_lod, EXT_meshopt_compression |
| `heli.glb` | 48.8 KB | 42.3 KB | **13.3%** | 7.6 KB | 8.0 KB | **-5.4%** | 476 / 476 / 476 | PASS | KHR_mesh_quantization, EXT_meshopt_compression |
| `weapons.glb` | 105.2 KB | 96.6 KB | **8.2%** | 12.4 KB | 12.7 KB | **-2.7%** | 950 / 950 / 950 | FAIL (maxMaterials: 19>16) | KHR_mesh_quantization, EXT_meshopt_compression |
| `pickups.glb` | 214.5 KB | 186.8 KB | **12.9%** | 22.8 KB | 21.0 KB | **7.6%** | 1984 / 1984 / 1984 | FAIL (maxMaterials: 30>16) | KHR_mesh_quantization, EXT_meshopt_compression |
| `debris.glb` | 27.5 KB | 26.1 KB | **5%** | 6.5 KB | 6.4 KB | **1.1%** | 258 / 258 / 258 | PASS | KHR_mesh_quantization, EXT_meshopt_compression |
| `facades.glb` | 64.0 KB | 24.7 KB | **61.4%** | 9.5 KB | 9.9 KB | **-3.7%** | 885 / 885 / 830 | PASS | KHR_mesh_quantization, MSFT_lod, EXT_meshopt_compression |
| `fracture.glb` | 20.0 KB | 15.4 KB | **23.2%** | 5.9 KB | 6.9 KB | **-18.4%** | 236 / 200 / 116 | PASS | KHR_mesh_quantization, MSFT_lod, EXT_meshopt_compression |
| **TOTAL (15)** | **7759.0 KB** | **6456.0 KB** | **16.8%** | **1369.4 KB** | **1130.0 KB** | **17.5%** | — | — | — |

## Honest Limits
- Tiny GLBs under ~110 KB (`heli.glb`, `weapons.glb`, `facades.glb`, `fracture.glb`) grew slightly after gzip (`+2.7%` to `+18.4%`) due to `EXT_meshopt_compression` / `MSFT_lod` metadata overhead; leave those uncompressed.
- Browser-side Studio button runs quantization + LOD simplification + budget check + report; meshopt buffer packing runs in the CLI (`meshoptimizer/encoder`), and the CLI converts embedded images when requested with `--ktx2`.
- Note that `after.triangles` in `coachwork.glb` counts LOD primitives stored inside `MSFT_lod` alongside base geometry; separating per-LOD vs base triangle budgets is a clean follow-up.
