# Job 118 — Closed Evening Meadow (`feat/better-grass-2`)

**Status:** Complete & **stopped for review** before any town integration. Feature page only (`examples/features/grass/`).

## What changed from Job 117 (`1dbf8dd4` → Push 1 `3f14e80f` → Push 2)

1. **High / Ultra blade counts & bare-ground coverage (zero `alphaTest`):**
   - Replaced 3 sparse layers (`27k` blades) with **4 GPU compute indirect draws** (`resetArgs` + 4 cull passes):
     - `LOD0` (`0..4.5 m` High / `4.4 m` Ultra): 7-segment curved tapered individual blades (`0.55–1.2 cm` foot width, `25–50 cm` tall, outward `±38°` normals).
     - `LOD1` (`3.0..15.5 m` High / `16.0 m` Ultra): 3-segment curved tapered individual blades.
     - `LOD2` (`11.0..95.0 m`): **5-blade opaque tuft** of single curved triangles (wider & fewer with distance, shrinking smoothly from `40→95 m`).
     - `Undergrowth` (`0..26.0 m` High / `28.0 m` Ultra): **5-blade dense darker short tufts** (`8–13 cm`) hiding the floor between tall thin blades.
   - Added flat-color coverage measurement mode (`__grass.setCoverage(true)`): pure magenta ground vs pure green blades within `20 m` of the car, outside tire tracks (car, trees, sky, fog, and bloom disabled during measurement).
2. **Green fibrous meadow ground (zero sand / orange horizon sheen):**
   - Added `examples/features/grass/meadowTextures.ts` (`512×512` seamless mipmapped `SRGBColorSpace` woven grass-fiber tile, `16,000` toroidal micro-blades, sampled at two scales so the meadow keeps rich turf texture even from `20 m` up with grass hidden).
   - Switched ground material from `MeshStandardNodeMaterial` to **`MeshLambertNodeMaterial`**, eliminating low-sun grazing Fresnel sheen that produced the peach/orange band on the hills.
3. **Far field fade (also on WebGL 2):**
   - Smooth domain-warped density fade & height shrink across `40→95 m` on WebGPU and `40→92 m` on the WebGL 2 CPU-tiled fallback (hard `58 m` cutoff removed).
   - Darkened far `LOD2` luminance smoothly (`1.0 → 0.76` over `42→92 m`) to blend into the shaded hillside turf.
4. **Calmer tips, golden seed heads & clustered wildflowers (`meadowFlora.ts`):**
   - Toned down bright yellow-green blade tips to calm olive/sage.
   - Added **2 opaque instanced draws** (zero `alphaTest`): slender curving golden-tan seed-head stalks (`44–66 cm`) in drifting bands, and Voronoi-clustered wildflower colonies (cream daisies, muted buttercups, soft lavender-blue blossoms, `~7–9 cm` cupped blooms at `36–54 cm` height, flattened inside tire tracks).
5. **Real engine trees & bushes:**
   - Replaced gray icosahedron boulder blobs with **`buildHyperForest`** (`oak`, `maple`, `birch`, `64×64` hemi-octahedral impostors, `gameBudget: false`, `lodBias: 1.85`, calmer evening lighting) and **`buildHyperUndergrowth`** broadleaf shrubs, grounded firmly along the ridge flanks & crest.
6. **Ultra MRT fix:**
   - Switched custom grass & flora materials from `mat.fragmentNode` to **`mat.colorNode`** so `GamePipeline`'s Ultra MRT `velocity` target emits cleanly (`0` WebGPU errors on every tier).

## Quadro P1000 Measurements (`nvidia pascal`, `0` WebGPU + `0` WebGL 2 errors)

Steady-state interleaved `on`/`off` median timings (`grassMs = on − off`), `19` frames on High/Ultra (`41` frames on Phone), `#lab-loader` removed, `rAF` stopped, `queue.onSubmittedWorkDone()` synced per frame:

| Config | View | `on` ms | `off` ms | **`grass` ms** (budget) | `lod0` | `lod1` | `lod2` tufts (`×5`) | `under` tufts (`×5`) | **Total blades** (target) | **Bare ground `%`** (`<= 20 m`, outside track) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **High `1920×1080` WebGPU** | `chase` | 22.1 | 19.6 | **2.7** (`<= 4.0`) | 4,020 | 22,374 | 11,316 (56,580) | 20,605 (103,025) | **185,999** (`120k–200k`) | **9.31%** (`<= ~10%`) |
| High `1920×1080` WebGPU | `eye` | 20.2 | 17.8 | **2.4** (`<= 4.0`) | 8,440 | 22,639 | 11,252 (56,260) | 20,637 (103,185) | **190,524** (`120k–200k`) | **3.52%** |
| High `1920×1080` WebGPU | `backlit` | 20.8 | 19.0 | **2.4** (`<= 4.0`) | 7,062 | 21,542 | 11,323 (56,615) | 20,798 (103,990) | **189,209** (`120k–200k`) | — |
| High `1920×1080` WebGPU | `high` (20 m) | 19.6 | 17.3 | **2.3** (`<= 4.0`) | 0 | 17,264 | 11,711 (58,555) | 19,955 (99,775) | **175,594** (`120k–200k`) | **48.92%** |
| **Ultra `1920×1080` WebGPU** | `chase` | 28.0 | 23.5 | **4.5** (`<= 8.0`) | 4,145 | 37,564 | 22,169 (110,845) | 34,378 (171,890) | **324,444** (`300k+`) | **2.45%** |
| Ultra `1920×1080` WebGPU | `eye` | 28.0 | 22.7 | **5.3** (`<= 8.0`) | 9,622 | 37,998 | 22,051 (110,255) | 34,246 (171,230) | **329,105** (`300k+`) | — |
| **Phone `390×844` WebGPU** | `chase` | 2.1 | 2.0 | **0.0** (`<= 0.8`) | 123 | 549 | 369 (1,845) | 1,397 (6,985) | **9,502** | — |
| Phone `390×844` WebGPU | `eye` | 2.5 | 2.2 | **0.3** (`<= 0.8`) | 357 | 494 | 348 (1,740) | 1,488 (7,440) | **10,031** | — |
| **WebGL 2 `1280×720` High** | `chase` / `high` | — | — | `467 fps` | 3,345 / 1,591 | 7,260 / 5,881 | 10,541 / 10,509 | 10,104 / 9,521 | **113,830 / 107,622** | — |

Scene draw calls: High WebGPU `57` (`4` indirect grass + `2` flora + car + sky + `hyperForest` + `hyperShrubs`), Ultra WebGPU `95`, Phone WebGPU `46`, WebGL 2 High `57` (`271,557` tris).

## Bugs caught and fixed during Job 118

1. **Ultra MRT validation failure (`targets[1]` missing output):** switched `meadowField.ts` and `meadowFlora.ts` from `fragmentNode` to `colorNode`.
2. **Orange/peach horizon band:** switched ground from `MeshStandardNodeMaterial` to `MeshLambertNodeMaterial`, removing grazing Fresnel specular glare from the low evening sun, and cooled the AgX grade (`roseHighlights: 0.58 → 0.20`, `pinkMids: 0.30 → 0.08`).
3. **Wildflowers invisible (`NaN` instance positions):** `meadowFlora.ts` indexed flower clump objects `{ x, z, col, rad }` as `cl[0]`/`cl[1]` instead of `cl.x`/`cl.z`; also fixed missing `length` TSL import.

## Honest remaining notes

- On the steepest part of the rising background ridge beyond `95 m`, the textured grass meadow transitions cleanly in color into the green hillside, though the bare hill slope behind it is still smoother up close than the blade field (acceptable until town/terrain integration).
- Distant `buildHyperForest` sunlit leaves read slightly bright relative to the shadowed meadow under `sky.sunIntensity: 2.05`; shared `src/webgpu/foliage/hyperTrees.ts` was left untouched.

## Proof WebPs (`docs/benchmarks/j118_proof/`)

- Final: `high_chase_on.webp`, `high_chase_off.webp`, `high_eye_on.webp`, `high_backlit_on.webp`, `high_high_on.webp`, `high_high_off.webp`, `ultra_chase_on.webp`, `ultra_eye_on.webp`, `phone_chase_on.webp`, `webgl2_chase_on.webp`, `webgl2_high_on.webp`, `high_motion_strip.webp`, `cov_high_chase.webp`.

## Mended before release

The timings and pictures above were made before these changes. They were not measured again on the Quadro P1000.

- **Motion on Ultra:** blades, seed heads, flowers and the close-up set `positionNode` instead of `vertexNode` and say where they stood in the last picture, so temporal anti-aliasing follows the camera and the wind. Before, every blade had the motion of one point in the middle of the map.
- **Close-up on Ultra:** its material uses `colorNode` too. Before, WebGPU refused its pipeline and threw the picture away.
- **Blades that popped:** a blade now grows over the last 15% of its fade instead of coming and going at full height. On WebGL 2 the shader works this out in every picture, between two lists.
- **WebGL 2 lists:** places out of view are passed over before their random numbers are worked out: the same blades in half the time on the processor.
- **Page:** the wind goes on while the car stands, the car moves with the screen's own rate, nothing is compiled when a camera is chosen, and a lost graphics device starts the page again once and then asks.
