# Shape the ground in Studio

Run `npm run studio` and open **Worlds → Harbour town → Land**. The same toolbar is in **Trail valley · Roads**. These are the nine-tile road trials. The regular Worlds brush editor and its saved projects are unchanged.

## Try a river under a road

1. In Harbour town choose **Land → + New shape → River**. Keep the 5 m radius and 3 m depth. Tap **Draw**.
2. Drag from the middle of the block north of Quay southwards, crossing the road and reaching the open water. Release. The road maintains its design height. Where the gap exceeds the road's **Bridge / tunnel** threshold, Studio constructs the deck.
3. Open **Land**. Choose the river by ID. Adjust **Radius** and tap **Apply**. Use **Move points** and drag a dot to shift a bend, or drag away from the dots to translate the whole line. **Redraw** replaces its path while preserving its ID. **Reverse** swaps the endpoints. **Delete** removes that shape and recomputes the ground from the original tiles.
4. Tap **↶** to undo one change across every tile. A second finger, **Cancel** or Escape cancels a gesture in progress. Choose **Play** or **Orbit** to inspect the result.

The nine tiles are 120 m across in total. The map previews the stroke and its radius on the ground plane. Height, road grades and building lots update on release. If a pinned house would end up in water or on an unsuitable slope, the edit is refused. Move or release that pin first.

## Tools

| Tool | Gesture and result |
| --- | --- |
| Hill | Tap a summit. Rise adds height above the ground within the radius. |
| Ridge and Valley | Draw a crest or a trough. The taper follows the entire stroke, even through bends. |
| Terrace | Tap or draw an area at one absolute level. The outer third blends into the original ground. |
| Ramp | Draw from one level to another. A bend divides the height change by distance travelled. |
| River | Draw a channel. Depth is measured down from the water surface. |
| Coast | Draw a shoreline across the map. Sea lies to the right in the direction of drawing. Reverse it to swap banks. For a predictable coast use a simple edge-to-edge line. |
| Noise | Brush the ground with two scales of repeatable noise. Adjust strength and seed later. |
| Erode | Move soil downhill between neighbouring samples within the stroke. Strength controls the number of passes. |
| Paint and Erase | Paint over the rules or reveal the current rules. Both strokes stay editable. |

**Land → Paint rules** works in metres and degrees. For rocky hillsides, set heights to −12 through 12 m, slopes to 30 through 90° and choose a stone colour. Add a second rule above 5 m for pale summits. Later matching rules win. Change the shape and both bands follow the final road-graded surface. Hand strokes take precedence across those changes.

## A game or a command-line build

Use the [town file workflow](studio-towns.md#use-the-town-in-a-game). **Save sketch** keeps the source tiles, road designs, shapes and rules. **Build for game** also materialises the final terrain in the game file. The same sketch works with `node scripts/build-town.mjs sketch.town.json town.play.json`.

```ts
import { harbourTown, harbourTerrain, newLandShape, planTown, townWater } from 'fresnel-engine/experimental';

const design = harbourTown();
const ridge = newLandShape('L1', 'ridge');
ridge.points = [{ x: -9, z: -38 }, { x: 44, z: -38 }];
ridge.amount = 6;
design.town.land = {
  shapes: [ridge],
  rules: [{ low: 3, high: 12, gentle: 0, steep: 90, colour: 0xd7d2c0 }],
};
const { tiles, layout } = planTown(harbourTerrain(), design);
const water = townWater(design.town);
```

A missing `land` field follows the original road path. With shapes, the engine processes heights on a single 193 × 193 grid. It grades the roads, computes slope and paint, then fills the dry lots. Each shared edge or corner receives copies of the same values. Elevations are limited to ±12 m. A design can hold 128 shapes, up to 128 points per shape and 2,048 in total, with 16 rules. Placement snaps to 0.25 m. The terrain grid is 0.625 m.

Water is a level surface, −1.3 m at Harbour town. Dry terrain gains a −1 m surface only while a coast or river exists. Other depressions below the surface also fill. River flow and sediment carried by water are outside this model. Erosion redistributes soil locally. Coast chooses the nearest segment, so a self-crossing path can switch banks abruptly. An existing road keeps its original control heights when the land changes.

## Reproduce

```sh
npx vitest run tests/townLand.test.ts tests/town.test.ts tests/worldRoads.test.ts
npm run build:studio
ROADMAP_SHOTS=/tmp/land-gl node tools/editor/land-smoke.mjs
ROADMAP_SHOTS=/tmp/land-gpu node tools/editor/land-smoke.mjs --webgpu
```

## Browser checks

| Screen | Edit the ridge | Map with a new channel | Play |
| --- | --- | --- | --- |
| 390 × 780 touch | [Settings](studio-proof/land-phone-settings.jpg) | [Map](studio-proof/land-phone-map.jpg) | [Play](studio-proof/land-phone-play.jpg) |
| 1120 × 740 mouse | [Settings](studio-proof/land-desktop-settings.jpg) | [Map](studio-proof/land-desktop-map.jpg) | [Play](studio-proof/land-desktop-play.jpg) |

Chromium with software WebGPU (pictured) and WebGL 2 completed both profiles. Each run cancelled a gesture, moved a ridge point, undid and redid the move, changed the rise, cut a river under Quay, hand-painted a strip, applied a height rule, roughened and eroded the hillside, reloaded, exported, restored the sample, undid the restore and deleted the ridge. The captured phone views used at most 32 draws and 131,591 triangles. No hardware timing is implied.

For each saved sketch the Studio build and command-line build matched byte for byte. The two phone builds were 636,433 bytes each. Mouse strokes sampled in separate browser runs produced 636,468 and 636,467 bytes. The reproducible input is the saved sketch, including the actual points along the stroke.
