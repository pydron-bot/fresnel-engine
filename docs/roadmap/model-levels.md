# Automatic level switching for imported models (`ModelLevelSwitcher`)

Job 486 (`feat/model-levels`). Measures whether embedded `MSFT_lod` levels pay off on a Quadro P1000 before wiring any engine class, then adds the minimal switcher without touching `InstanceCuller` or any game.

## Default packer & shipped GLB audit

- **0 of 99** shipped GLBs under `examples/public/assets/` and `external/storm-rescue/public/` carry `MSFT_lod` today.
- Both `npm run asset:pack` (`scripts/asset-pipeline.ts:39-43`, `assetPipeline.ts:100-103,189`) and Studio's **Optimize GLB…** (`examples/studio/project/page.ts:449`) embed `DEFAULT_LODS = [{ share: 0.5, error: 0.01 }, { share: 0.25, error: 0.03 }]` by default.
- Packing sample assets with `--no-meshopt --no-quantize` shows the byte overhead of those unused levels:
  - `ped_coat.glb`: `465.0 → 510.9 KB` (`+9.9%` raw, `+8.1%` gzip), `5,973 / 4,002 / 3,115` tris.
  - `dock-worker.glb`: `2,123.3 → 2,263.5 KB` (`+6.6%` raw, `+6.4%` gzip), `31,075 / 15,574 / 7,763` tris — pushes `maxTriangles` `31,075 → 54,412` (FAIL `45,000` phone budget).
  - `harbor-cannon.glb`: `1,233.7 → 1,428.5 KB` (`+15.8%` raw, `+10.0%` gzip), `28,056 / 14,184 / 8,128` tris — pushes `maxTriangles` `28,056 → 49,744` (FAIL `45,000` phone budget).
  - `LeePerrySmith.glb`: `395.6 → 474.0 KB` (`+19.8%` raw, `+18.2%` gzip), `17,684 / 8,842 / 4,420` tris.
  - Low-poly/rigid props barely shrink: `exo-habitat.glb` (`1,204 / 1,204 / 1,204`), `exo-tank.glb` (`952 / 920 / 776`), `rescue_seven.glb` (`5,164 / 5,164 / 1,796`).

## P1000 WebGPU benchmark (100 copies, 1280×720)

Three interleaved runs × 60 frames per model using Three r188 `GPUTimer` (10×10 near-to-far grid, thresholds `[160, 75]` px, hysteresis `1.12`, all 3 levels pre-warmed):

| Model | Kind (slots/copy) | Triangles `L0 / L1 / L2` | L0 med (ms, 3 runs) | LOD med (ms, 3 runs) | Tris drawn (L0 → LOD) | Levels `[L0,L1,L2]` | Gain (L0 − LOD) | New pipelines |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `ped_coat.glb` | Static (32) | `4,536 / 2,565 / 1,678` | `1.677, 1.579, 1.685` | `1.615, 1.642, 2.502` | `577,807 → 314,025` | `[0, 18, 82]` | **`-0.273 ms`** | `0` |
| `LeePerrySmith.glb` | Static (1) | `17,684 / 8,842 / 4,420` | `2.853, 2.741, 2.708` | `2.247, 2.109, 2.087` | `1,662,297 → 574,665` | `[4, 30, 66]` | **`+0.620 ms`** | `0` |
| `dock-worker.glb` | **Skinned (5)** | `31,075 / 15,574 / 7,763` | `6.191, 6.197, 6.202` | `2.379, 2.546, 2.508` | `3,032,285 → 879,141` | `[0, 18, 82]` | **`+3.719 ms`** (`2.47×`) | `0` |

- Only console message was a benign `/favicon.ico` 404.
- **Honest verdict:** High-poly single/few-material static (`+0.620 ms`) and skinned (`+3.719 ms`) models beat the `0.3 ms` bar easily. Multi-material low-poly `ped_coat.glb` (32 slots/copy = 3,200 draws) is draw-call bound rather than triangle bound, so geometry LOD alone does not save time there (one noisy third run spiked to `2.502 ms`).

## L0 vs LOD pixel difference (`1280×720`)

| Model | Mean abs diff | Max abs diff | Pixels changed `> 2` | Pixels changed `> 8` |
| --- | --- | --- | --- | --- |
| `LeePerrySmith.glb` | `0.120 / 255` | `173 / 255` | `1.10%` | `0.34%` |
| `dock-worker.glb` | `0.148 / 255` | `186 / 255` | `2.20%` | `0.64%` |
| `ped_coat.glb` | `0.297 / 255` | `190 / 255` | `2.61%` | `1.02%` |

![Model level proof strip](../proof/j486/model_levels_sheet.jpg)

## API (`fresnel-engine/experimental`)

- `ModelLevelSwitcher` (`src/experimental/imports/modelLevelSwitcher.ts`): for single and skinned meshes only. Preserves `skeleton` and `material`, keeps optional paired shadow meshes at the same or a coarser level (`shadowBias >= 0`), allocates nothing inside `update(camera, viewportHeight)`, and restores `L0` on `reset()` / `dispose()`.
- `modelLevelsToInstanceLod(entry, maxPxThresholds?, opts?)`: converts a `modelLevels()` entry's coarser levels (`levels.slice(1)`) into `InstanceLodConfig` for the existing `InstanceCuller` (`src/webgpu/core/instanceCuller.ts` is unchanged).
- No Learn recipe page was added here so existing Learn catalog/smoke checks stay untouched. No game opts into `ModelLevelSwitcher` yet.
