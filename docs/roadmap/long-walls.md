# Twelve metres of the same material

Each cell shows a 12 × 4.6 m upright wall and a 12 × 12 m floor. The join is at mid-height. Look across a row on the wall, then along the compressed floor. A joint can be intentional while a stripe crossing every fourth joint is a sampling defect.

| Path | RC120 | Revised | Fragment texture call sites |
| --- | --- | --- | --- |
| Phone, WebGL 2 | [Original](../proof/j374/before/phone.jpg) | [Revised](../proof/j374/after/phone.jpg) | [Original](../proof/j374/before/phone.json) · [Revised](../proof/j374/after/phone.json) |
| High, WebGPU | [Original](../proof/j374/before/high.jpg) | [Revised](../proof/j374/after/high.jpg) | [Original](../proof/j374/before/high.json) · [Revised](../proof/j374/after/high.json) |

## Brick and tile at distance

The first revision still showed bright vertical bands along the right side of cell 10. These closer checks show the original wide framing, then the same wall at eye height from 12 m and 4 m. A wider filter and a gradual blend to average coverage take over as a joint falls below one pixel. Only the material calculation changes. Texture reads stay the same.

| Path | First revision | Final filter |
| --- | --- | --- |
| Phone · WebGL 2 | [Before](../proof/j385/before/phone.jpg) | [After](../proof/j385/after/phone.jpg) |
| High · WebGPU | [Before](../proof/j385/before/high.jpg) | [After](../proof/j385/after/high.jpg) |

## Reading the sheets

Numbers match both sheets. **Yes** marks an obvious repeated pattern on the original. **Fine** means regular detail at this scale, with no conspicuous large repeat. **No** includes finishes whose small details disappear at this distance. The last cell is a stack, outside the 44.

| Cell | Finish | Repeat | What to look for |
| --- | --- | --- | --- |
| 01–03 | Rolled Steel, Brushed Aluminum, Chrome | No | Very even, especially without a reflection environment. |
| 04–06 | Patina Copper, Chipped Metal, Iron Rust | No | Uniform density of patches or fine pits, no matching islands. |
| 07–08 | Cast Concrete, Speckled Granite | No | Soft mottling or nearly flat grey. |
| 09 | Carrara Marble | Yes | Equally spaced upright curls on the wall. |
| 10 | Red Brick Bond | Yes | Bright beats across the mortar. |
| 11 | Weathered Asphalt | No | Even fine aggregate, flat at a grazing angle. |
| 12 | Ceramic Tile | Yes | Dark paired columns in an otherwise even grid. |
| 13–15 | Raw Oak, Oiled Walnut, Painted Timber | Yes | The same upright wave at regular intervals, then a flat floor. |
| 16 | Old Barn Planks | Yes | Unbroken rails right across the join. |
| 17–23 | Plain Cotton, Indigo Denim, Heathered Wool, Crimson Velvet, Teal Silk, Grain Leather, Heavy Canvas | No | A little pebbling on leather. Most threads below this resolution. |
| 24–26 | Glossy ABS, Matte Plastic, Soft-Touch | No | Even panels. |
| 27 | Tire Rubber | Fine | Close tread rows across the wall. |
| 28–30 | Clear Glass, Frosted Glass, Tinted Glass | No | Different transmission tints. |
| 31 | Soap Film | Fine | Oblique color flecks with no strong matching blocks. |
| 32 | Headlamp Lens | No | Even at this angle. |
| 33–36 | Plain Enamel, Metallic Flake, Pearl White, Satin Matte Paint | No | Even, little flake visible. |
| 37–42 | Human Skin, Candle Wax, Imperial Jade, Whole Milk, Ripe Orange Peel, Fresh Foliage | No | Jade grain, otherwise smooth at this distance. |
| 43 | Glacial Ice | Yes | Vertical comb across the wall and floor. |
| 44 | Fresh Snow | No | Even blue-white. |
| 45 | Harbor wall | Yes | Four identical squared-off green corners, echoed on the floor. |

## What changed

- **09**. Two sizes of veins follow oblique folds in the stone. Wider gaps appear between groups.
- **10 and 12**. Keep the sizes of the bricks and tiles. Integrate each joint over a pixel along its own axis. Average the brick mortar when a whole course fits under a pixel. A slowly varying stain crosses the joints. The tile grid should still be straight.
- **13–15**. Bend the grain at two scales and vary its contrast. The grain runs mostly down each board, so the filter follows that direction. Floor grain stays visible further back.
- **16**. Offset the ends by board and change tone per cut piece. The board widths stay even.
- **43**. Sloping ice faults bend with the larger ice masses. Shorter cracks fade in and out.
- **45**. The corner mask uses two noise sizes in object space and the underlying height. The lower corners get more growth. The patch stays in place as an object moves. The brush mask is unchanged. High also shows the copper overlay.

All eight shelf finishes still use their existing families. No texture assets or new material choices are needed. Reopening a procedural finish shows the revised pattern. Old baked pictures remain as they were.

## Reproduce

Run from the project root after installing locked dependencies and the Playwright browser.

```sh
BASELINE=docs/proof/j374/before ROADMAP_SHOTS=/tmp/long-walls node scripts/studio-long-walls.mjs
BASELINE=docs/proof/j374/after ROADMAP_SHOTS=/tmp/joints node scripts/studio-long-walls.mjs --joints
node scripts/layered-materials.mjs
npm test -- tests/materialsShelf.test.ts tests/studioMaterials.test.ts tests/layeredMaterials.test.ts
```

The comparison uses the Studio finish renderer at twice sheet resolution, a fixed camera, hemisphere light and one sun. It checks the selected renderer, page errors, all 45 names and texture calls in the generated fragment shader for each finish. The same shader serves the floor and wall. Counts are static call sites, including renderer lookups. They do not measure runtime cache traffic or GPU time on a phone. See also [layer order and baking](layered-materials.md).
