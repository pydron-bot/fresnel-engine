# North Ridge · 8.3

In [Fresnel Bay](https://deeek.org/fresnel-engine/bay/index.html), choose **Options → North Ridge** to jump from the quay to the mountains. Fly toward the snow line, turn toward the meadow and move down to tree height. **Tour** returns to the waterfront.

## How it works

The field measures 2,048 × 768 m, from X −1,024 to 1,024 and Z 70 to 838. The western peak reaches about 140 m at (−554, 508). [Terrain math](../../src/experimental/highlands.ts) generates an 8 × 3 grid of 256 m tiles from seeded noise. [Bay](../../examples/bay/highlands.ts) streams these meshes in memory. The earlier [tree cells](bay-tiles.md) around the district still load from JSON files.

A jump creates immediate coarse coverage. Each subsequent update can refine one more tile. The 380 m visible radius and 2 m movement margin keep at most 12 terrain meshes resident. Fine borders follow the adjacent coarse edge even during refinement. Each patch uses 32, 16, 8 or 4 segments per side. See `highlandProfile(true)` for the Phone and Low distance thresholds.

Two instanced draws cover the nearest tiles' pines and boulders. Each near tile can contribute up to 192 pines and 24 rocks on Phone or 320 pines and 70 rocks on higher tiers. The renderer samples a shared texture to break up the snow line. The distant water extension is a plain disc. The animated ocean remains near the district.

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

Run `npx vitest run tests/highlands.test.ts` to check seams, triangle heights, camera jumps, mesh budgets and disposal.
