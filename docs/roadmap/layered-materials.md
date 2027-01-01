# Layered surfaces in Studio

[How the finishes and Harbor wall read across twelve metres](long-walls.md)

Select an object in a scene. Open **Material shelf → Layers**. Choose **Snowy bench** on a box and rotate it in the scene. Snow settles on the surface facing up. Choose **Old pickup** for rust at the edges, **Harbor wall** for growth in the corners or **Painted door** for a height boundary. These are material presets, so the object and collision shape stay yours.

| Preset on a real mesh | Phone | High |
| --- | --- | --- |
| Old pickup | ![Pickup with rust](studio-proof/layers/phone-example0.png) | ![Pickup with steel exposed](studio-proof/layers/high-example0.png) |
| Harbor wall | ![Growth in the corners](studio-proof/layers/phone-example1.png) | ![Weathered masonry](studio-proof/layers/high-example1.png) |
| Snowy bench | ![Snow on slats](studio-proof/layers/phone-example2.png) | ![Snow from above](studio-proof/layers/high-example2.png) |
| Painted door | ![Paint by height](studio-proof/layers/phone-example3.png) | ![Worn edges](studio-proof/layers/high-example3.png) |

## Paint a repair

1. Choose a base material or start from **My pictures**. Add a layer and pick any shelf recipe. **Add pictures** accepts images, ZIP or a built-in set. Press **Use on layer** after assigning the maps.
2. Choose **Paint by hand**. Draw on the turquoise mask pad with one finger. The mask follows UVs, so repeating faces share a stroke. Select a single part before editing to isolate a box face. Erase, undo or redo whole strokes.
3. Adjust amount and scale. The height difference between adjacent materials changes the boundary. Raised grains emerge first. **From above** follows the world normal. Height follows local Y. Edges and corners approximate the shape using local bounds and surface recesses. Noise follows object space.
4. Use the arrows to set order. Studio draws the base and first visible layer on phones and up to three visible overlays on High. Hidden or zero-amount layers stay in the file. Move the most important layer first.
5. **Years** adds rust and dust from the existing weathering profile. Return to the shelf for wear, dust, wetness and frost. **Apply** commits one scene edit. **Save & apply** also saves a named material. Cancel restores the previous materials.

[Touch mask](studio-proof/layers/phone-paint.png) · [Desktop editor](studio-proof/layers/desktop-layers.png)

## When to bake

Save the source preset first. For a static box or a single mesh with non-overlapping UVs in the unit square, **Bake visible layers** replaces the visible result with color, packed roughness/metalness and height PNGs. It takes the current tier, so bake on High to keep all four materials in a phone-friendly copy. Check the result and use Undo before applying if needed. Hidden layers and layers beyond the current tier are discarded in that copy. Weather remains editable.

Boxes get six separate chart regions. Imported charts are checked for positive area, not overlap or padding. Provide sufficient gutters. Avoid skinned, instanced, animated, transparent or emissive surfaces. A bake captures surface response, excluding normal maps, optical effects and transparency. The live stack also uses the base for transmission, glow and subsurface response. There is one shared budget of 12 picture and paint samplers. After reserving painted masks, each visible material gets an equal share, prioritizing color, height, ORM then normal. Prefer packed maps. Old single coats keep their own map selection.

## Cost and verification

Chromium with software graphics. Values are total vertex plus fragment characters and elapsed milliseconds from material creation through picture readiness and compileAsync. A single sequential run under load includes shader cache effects. These numbers measure startup work here and do not predict handset timings.

| Case | Phone WebGL 2 chars / ms | High WebGPU chars / ms |
| --- | ---: | ---: |
| Plain paint | 31,314 / 123 | 36,477 / 332 |
| Old pickup | 38,252 / 89 | 56,286 / 2,745 |
| Harbor wall | 39,030 / 78 | 57,118 / 2,893 |
| Snowy bench | 34,740 / 51 | 40,248 / 1,986 |
| Painted door | 32,469 / 64 | 45,391 / 2,905 |
| Four materials requested | 38,252 / 48 | 63,353 / 3,624 |
| Painted door baked | 27,841 / 48 | 32,269 / 365 |
| One-time bake | 256² / 2,828 | 512² / 6,315 |

The measurement uses identical box geometry across recipes. The screenshots use separate example meshes. The browser test drives a real scene with touch at 390 × 844 and a mouse at 1280 × 820, including saving a hand-painted mask, reloading, importing a picture set and applying a bake.

```sh
npm test -- tests/layeredMaterials.test.ts tests/studioCoats.test.ts tests/studioPictures.test.ts tests/materialsShelf.test.ts tests/weathering.test.ts
ROADMAP_SHOTS=/tmp/layer-costs node scripts/layered-materials.mjs
ROADMAP_SHOTS=/tmp/layer-touch node scripts/studio-layers.mjs
```
