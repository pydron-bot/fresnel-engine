# North Ridge and the alpine grove

[Open the grove](https://deeek.org/fresnel-engine/bay/index.html?stop=grove). Look toward the snowcap and fly forward over the pines, then descend into the meadow. This view lets you fly within 1.6 m of the rendered ground. The older summit flight also keeps an 8 m clearance over the procedural height field.

In [Fresnel Bay](https://deeek.org/fresnel-engine/bay/index.html), choose **Options → North Ridge** to jump from the quay to the mountains. Fly toward the snow line, turn toward the meadow and move down to tree height. **Tour** returns to the waterfront.

## How it works

The field measures 2,048 × 768 m, from X −1,024 to 1,024 and Z 70 to 838. The western peak reaches about 140 m at (−554, 508). [Terrain math](../../src/experimental/highlands.ts) generates an 8 × 3 grid of 256 m tiles from seeded noise. [Bay](../../examples/bay/highlands.ts) streams these meshes in memory. The earlier [tree cells](bay-tiles.md) around the district still load from JSON files.

A jump creates immediate coarse coverage. Each subsequent update can refine one more tile. The 380 m visible radius and 2 m movement margin keep at most 12 terrain meshes resident. Fine borders follow the adjacent coarse edge even during refinement. Each patch uses 32, 16, 8 or 4 segments per side. See `highlandProfile(true)` for the Phone and Low distance thresholds.

## Ground materials and vegetation

The [ridge detail module](../../examples/bay/ridgeDetail.ts) uses the engine’s tileable noise and hashes to bake the terrain and fir textures locally. One ground map packs the broad variation, grass flecks, stone fractures and grain into four channels. The terrain samples it in world space so the material stays put when the tessellation changes. Steeper slopes expose more rock and carry less snow.

Five instanced batches cover the near and distant trees, near and distant rocks and wind-blown grass. Each tile can contribute up to 192 pines and 24 rocks on Phone or 320 pines and 70 rocks on higher tiers. The nearest trees use extra crossed planes with alpha-tested boughs and the nearest rocks use irregular, angular geometry. A 256 m ground projection darkens the soil under trees and rocks. These soft footprints stay centred at their roots regardless of sun direction. They fade at the projection edge.

| Resource | Phone and Low | Higher tiers |
| --- | ---: | ---: |
| Terrain map | 128 × 128 | 256 × 256 |
| Fir silhouette | 96 × 192 | 160 × 320 |
| Contact shade | 256 × 256 | 384 × 384 |
| Detailed trees / rocks at once | 38 / 16 | 62 / 24 |
| Grass patch radius | 4.7 m | 6.7 m |
| Triangle limit in the grove test | 20,000 | 30,000 |

The camera’s ground position selects the closest instances. Grass placement follows a jittered world grid and uses the rendered triangle height for each tuft. The grass disappears more than 20 m above ground. The distant water extension is a plain disc. The animated ocean remains near the district.

## Query the surface

```ts
import {
  highlandHeight, selectHighlandTiles, buildHighlandTile, tileSurfaceY,
} from 'fresnel-engine/experimental';

const x = -488, z = 640;
const exact = highlandHeight(x, z);
const [nearest] = selectHighlandTiles(x, z, { phone: true });
const mesh = buildHighlandTile(nearest, true);
const rendered = tileSurfaceY(mesh, x, z);
```

The procedural height and the triangle surface can differ, especially while a tile is coarse. In Bay, call `update(eye)` before `heightAt(x, z)` for the resident height. The latter returns zero outside resident tiles. Call `dispose()` to release all tile meshes, instances and shared resources.

The ridge currently supports flying. It has no vehicle routes, pedestrian navigation, vegetation collisions or Studio terrain editing. Refinement can produce visible changes in detail. Device performance remains to be measured on actual phones.

Run `npx vitest run tests/highlands.test.ts tests/bayRidge.test.ts` to check seams, triangle heights, camera jumps, mesh budgets and disposal.
