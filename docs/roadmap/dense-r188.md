# Dense scenery on `three@0.188.0` (`feat/dense-r188`, Job 263)

Standalone feature page: [`examples/features/dense-scenery/`](../../examples/features/dense-scenery/index.html) (catalog slug `dense-scenery`, registered in `vite.config.ts`). Uses Three.js r188's built-in `three/addons/pipelines/MeshletDrawingPipeline.js` (64-triangle cluster LOD, optional hierarchical DAG mode, HZB occlusion culling, and flat cluster-color debug view) on WebGPU desktops, with zero changes to `src/` or Curbside.

- **Phone / WebGL 2 fallback:** automatically uses `StandardDrawingPipeline` with reduced geometry on phones (`84k` tris on Cliffs) and regular drawing on WebGL 2.
- **Proof sheet:** [`docs/proof/j263/j263_r188_meshlets_proof.jpg`](../proof/j263/j263_r188_meshlets_proof.jpg) (`144.7 KB`, **0 console/validation errors**).

## Quadro P1000 measurements (`1280×720`, WebGPU Vulkan, vsync 60 fps cap)

| Scene / Mode | Full tris | Drawn tris (`pipeline.info`) | `% cut` | Clusters | Med ms | First-36f p95 ms\* | CPU ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Cliffs & Statues** (`ground`, `regular`) | `8,224,784` | `16,475,617` (w/ shadow) | — | — | `25.0` | `197.9` | `2.5` |
| **Cliffs & Statues** (`ground`, `meshlets`) | `8,224,784` | **`542,400`** | **`-93.4%`** | `8,475` | **`16.9`** (`-32.4%`) | `1455.0` | `1.6` |
| **Cliffs & Statues** (`ground`, `dag`) | `8,224,784` | **`483,200`** | **`-94.1%`** | `7,550` | **`17.1`** (`-31.6%`) | `1403.5` | `2.4` |
| **Cliffs & Statues** (`ground`, `clusters`) | `8,224,784` | `542,400` | `-93.4%` | `8,475` | `17.5` | `1331.4` | `2.0` |
| **Cliffs & Statues** (`closeup`, `meshlets`) | `8,224,784` | `534,272` | `-93.5%` | `8,348` | `16.6` | `1344.8` | `2.6` |
| **Cliffs & Statues** (`overhead`, `meshlets`) | `8,224,784` | `497,408` | `-94.0%` | `7,772` | `16.7` | `1284.0` | `2.7` |
| **Forest Trunks** (`ground`, `regular`) | `6,377,600` | `12,781,249` (w/ shadow) | — | — | `16.8` | `49.1` | `2.3` |
| **Forest Trunks** (`ground`, `meshlets`) | `6,377,600` | **`544,512`** | **`-91.5%`** | `8,508` | `16.9` | `715.7` | `2.7` |
| **Forest Trunks** (`ground`, `dag`) | `6,377,600` | **`429,760`** | **`-93.3%`** | `6,715` | `16.9` | `974.7` | `2.7` |
| **Boulder Field** (`ground`, `regular`) | `6,553,600` | `13,133,249` (w/ shadow) | — | — | `22.9` | `156.5` | `0.7` |
| **Boulder Field** (`ground`, `meshlets`) | `6,553,600` | **`716,096`** | **`-89.1%`** | `11,189` | **`16.9`** (`-26.2%`) | `995.0` | `1.5` |
| **Cliffs Phone Fallback** (`844×390`, WebGPU) | `83,520` | `176,193` (w/ shadow) | — | — | `16.7` | `149.9` | `1.4` |
| **Cliffs WebGL 2 Fallback** (`1280×720`) | `8,224,784` | `16,475,617` (w/ shadow) | — | — | `22.6` | `69.4` | `1.0` |

\* `first-36f p95` includes the one-time cold clusterization / pipeline compile hitch because `frameHistory` recorded from frame 1. In production games, cluster build and pipeline warm-up belong behind the loading screen.

## Findings vs r186 trials (`feat/dense-lab` Job 59 & `feat/dense-geometry`)

- **Fixed on r188:** `three-virtual-geometry@0.1.3`'s shadow/camera geometry swap bug is completely gone — Cliffs, statues, trunks, and ground shadows match the regular baseline identically with `0` console or GPU validation errors.
- **No extra package needed:** `MeshletDrawingPipeline` ships directly inside `three@0.188.0/examples/jsm/pipelines/` (uses bundled `meshopt_clusterizer`).
- **DAG mode cuts another 11–21%:** on Forest (`545k → 430k`, `-21%`) and Cliffs (`542k → 483k`, `-11%`) with `transitionClusters: 0`.
- **Next step:** measure uncapped GPU timestamp cost at `1440p` / `1080p` on the owner's RTX 5070 Laptop GPU (`?gputime=1`) to confirm scaling for the 600-year valley finale.

## Job 298 — Rocky Gorge (`8.07M` Triangles, Slow Path, Cluster Switch, Uncapped P1000)

Replaced the white torus knots in `examples/features/dense-scenery/main.ts` with a procedural **Rocky Gorge (`scene=gorge`, default)**:
- **Composition (`8,067,280` triangles, desktop, `buildMs: 385.1 ms`):** winding dry gravel stream bed (`220×260`), `64` craggy sandstone cliff buttresses, `160` river-worn rounded boulders, `140` angular fractured slabs, `32` gnarled bank-hugging exposed tree root clusters, and `760` talus scree chips pouring down cliff chutes.
- **Key fix discovered visually:** removed `vertexColors: true` from instanced rock/cliff/root materials and moved shading to world-space TSL `colorNode` (irregular warped sandstone strata, river-granite boulders, mossy crevices, gravel speckle). Previously `vertexColors: true` caused `MeshletDrawingPipeline` to skip everything except scree! Now **`MeshletDrawingPipeline` drives all `8.07M` triangles** (**`20,621` clusters**, `8.07M → 1.32M` drawn, `-83.6%`).
- **Controls:** slow Catmull-Rom canyon camera path (`view=path`, pauses on user drag), **Cluster view** toggle switch (`?clusters=1` / `mode=clusters`).
- **Uncapped Quadro P1000 WebGPU (`--disable-frame-rate-limit --disable-gpu-vsync`, `1280×720`):**

| Mode | Scene Tris | Drawn Tris | Clusters | Med ms (fps) | p95 ms | CPU ms |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `regular` | `8,067,280` | `14,501,121` (w/ shadow) | — | `2.4` (`416.7`) | `5.0` | `0.8` |
| `meshlets` | `8,067,280` | **`1,319,744`** (`-83.6%`) | `20,621` | `3.6` (`277.8`) | `7.2` | `2.1` |
| `dag` | `8,067,280` | *(pipeline `info` reports 0 in DAG switch)* | — | `2.7` (`370.4`) | `4.3` | `1.0` |

*(Note: `rAF` without GPU sync reflects driver pipelining as well as GPU cost; `?gputime=1` measures hardware GPU timestamps directly. On `t = 0.06` of the path strip, one near buttress crowds the right edge; `0.30 / 0.54 / 0.78` sweep cleanly down the winding channel.)*

Proof sheets (visually inspected):
- [j298_gorge_hero_and_clusters.jpg](../proof/j298/j298_gorge_hero_and_clusters.jpg) (`89.1 KB` — hero, closeup roots/boulders/scree, cluster view, overhead)
- [j298_gorge_path_strip.jpg](../proof/j298/j298_gorge_path_strip.jpg) (`72.5 KB` — 4 slow-path moments)

## Job 311 — Rocky Gorge v2 (`8.65M` Tris, Fractured Geology, Gravel & Sand Floor, Close-Up Compare)

Rebuilt `examples/features/dense-scenery/main.ts` so the `8.65M` triangles show real close-up canyon geology instead of smooth folded cloth:
- **Flat eroded mesa cliffs (`makeCliffButtress`):** replaced unindexed `IcosahedronGeometry` with welded `mergeVertices(BoxGeometry(2,2,2, 62,62,62))` featuring flat eroded mesa plateaus, quantized sedimentary bedding shelves with undercut shale seams, vertical columnar jointing fissures, sharp ridged multifractal chipping, and cm-scale micro-relief.
- **Close-up hero fractured outcrops (`makeHeroOutcrop`, `seg = 68`):** placed directly beside the path (`z = 19.5`), with diagonal fracture cuts, layered bedding shelves, deep V-cracks, and true `2–3 cm` carved rock detail (`0.008–0.013` normalized on a `~3.2 m` block).
- **Angular flat-cleaved fallen blocks (`makeBoulderGeometry`) + `1,800` dry-stream gravel pebbles (`3–16 cm`):** welded indexed geometry (`0` flat-triangle confetti) plus `720` talus scree chips.
- **Dry gravel & braided sand floor (`buildGorgeTerrain`):** removed the dark flat `vec3(0.34, 0.28, 0.21)` override and built organic warped sandbar/gravel/bank shading with micro-speckle and roughness contrast (zero zebra striping).
- **Dual-budget `regular` comparison (`!rawRegular`):** switching between `meshlets` and `regular` swaps `highLayer` (**`8,648,976` tris**) for a same-frame-budget `lowLayer` (**`185,008` tris**), visibly showing the stripped ledges, cracks, and pebble relief at the exact same camera and lighting (`?rawRegular=1` keeps uncapped `8.65M` regular for perf runs).

### Uncapped Quadro P1000 WebGPU (`1280×720`, `buildMs: 443.4 ms`, `0` errors)

| View / Mode | Source Tris | Drawn Tris | Clusters | Med ms | p95 ms | CPU ms |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| `closeup` · `meshlets` | `8,648,976` | **`696,320`** (`-91.9%`) | `10,880` | **`2.6`** | `5.2` | `1.4` |
| `closeup` · `regular` budget | `185,008` | `445,377` (w/ shadow) | — | `1.9` | `5.5` | `1.0` |
| `ground` · `meshlets` | `8,648,976` | **`601,984`** (`-93.0%`) | `9,406` | **`4.0`** | `4.6` | `1.8` |
| `ground` · `clusters` | `8,648,976` | `601,984` | `9,406` | `2.1` | `3.9` | `1.0` |
| `path` · `meshlets` | `8,648,976` | `2,110,912` (`-75.6%`) | `32,983` | `2.8` | `6.9` | `1.2` |
| `overhead` · `meshlets` | `8,648,976` | `1,048,384` (`-87.9%`) | `16,381` | `3.6` | `7.5` | `2.0` |

### Proof sheets (`docs/proof/j311/`, visually inspected)

- [j311_gorge_v2_closeup_compare.jpg](../proof/j311/j311_gorge_v2_closeup_compare.jpg) (`110 KB`) — exact same `view=closeup` + `2.7×` zoom: `Meshlets` (`8.65M src → 0.70M drawn`, `2.6 ms`, `10,880` clusters) vs `Regular` (`185k` budget, `1.9 ms`).
- [j311_gorge_v2_hero_and_clusters.jpg](../proof/j311/j311_gorge_v2_hero_and_clusters.jpg) (`153 KB`) — `Overlook`, `Cluster View`, `Dry Gravel Path`, and `Overhead`. *(Honest note: the foreground `BoxGeometry`-derived outcrop blocks still show slightly square outer silhouettes from the overlook; tapering/beveling those corners is an easy follow-up if needed.)*


## A cliff in low sun · 350

Open `features/dense-scenery/index.html` in the built site. The camera starts
at the bend. Choose **Boulders** for the view by the waterline or **Slow
canyon path** to travel along the bed. The page stays out of the public
catalog until the graphics review.

| View | Cliff at sunset | Boulders |
| --- | --- | --- |
| Phone · WebGL 2 | [Cliff](../proof/j350/grounded/phone-webgl-ground.jpg) | [At the foot](../proof/j350/grounded/phone-webgl-closeup.jpg) |
| High · WebGPU | [Cliff](../proof/j350/grounded/high-webgpu-ground.jpg) | [At the foot](../proof/j350/grounded/high-webgpu-closeup.jpg) |

These are the three [Poly Haven scans](../../ASSETS_CREDITS.md#poly-haven--rock--cliff-scans-for-dense-scenery-cc0-10)
already on the release branch. The slope now backs their open sides. The ledge
across the bend catches the sun above the two boulders. Look for small stones
fading into sand on the ground, from the additional Rocks Ground 01 scan.
The source JPEGs were checked against the publisher's file list.

Phone downloads only reduced meshes. Its 257,998 triangles include the ground.
High has 5,114,988 triangles before culling. Switch High to Regular to compare
the same positions and maps on reduced meshes. Phone leaves out some distant
rocks. The cliff is a surface scan. From behind the banks or beyond the trail
the cut edges and repeated shapes can still show.

| Fresh visit | Phone | High |
| --- | ---: | ---: |
| WebGL 2 | 12,822,538 bytes | 16,416,518 bytes |
| WebGPU | 12,822,538 bytes | 16,575,241 bytes |

The check charges each page request its uncompressed file size in the build,
including code, models and maps. These are software renders at 960 × 540.
Hardware timing is still open.

```sh
node scripts/dense-phone.mjs --check
node_modules/.bin/vite build
ROADMAP_SHOTS=/tmp/rock-views node scripts/dense-rock-smoke.mjs
```
