# Stonework and windows on Harbour Row

[Open Façades](https://deeek.org/fresnel-engine/bay/index.html?stop=facades) and drag along the balconies above the Fiore flower shop. Look for the individual arch stones, brass shutter hardware and folded curtains. Move **Time** in **Options** towards midday to compare window reflections with the evening light. Raise **Rain** to see the stone become glossier and glass reflections soften.

## Rendering the district

The [facade builder](../../examples/bay/facades.ts) replaces the default market walls and front panes with two indexed meshes. [Harbour](../../examples/bay/harbour.ts) skips those original boxes during rendering. Their colliders stay in the scene document. Studio previews keep their authored materials and geometry.

- The stone mesh combines the wall panels, arches, shutter slats and joinery. The wall texture repeats every four metres. Position-based UVs align the staggered courses even where separate walls meet. The colour and normal maps share a mortar pattern with chipped edges.
- The glass mesh spans the shops and all four hotel elevations. Four room designs share one colour atlas and a matching emission mask. Their curtains, furnishings and lamps are illustrations on opaque panes. They stay fixed as the camera moves. The surrounding sills, louvers and arches have depth. A single material drives the dusk transition, without a light or texture upload per room.
- The [market layer](marketDetail.md) supplies the signs, balconies and planters. The district reflection probe supplies highlights on the glass.

## Using the layer

The builder expects the default district dimensions. This example renders the facade layer alone in an existing lit scene. A complete Bay scene already creates it through `buildHarbour`.

```ts
import { district } from './district';
import { facades } from './facades';
import { worldMatrices } from '../../src/experimental/hierarchy';

const doc = district();
const row = facades(scene, doc, worldMatrices(doc), phone);
row.update(0.15, 0.35); // daylight and rain in the range 0 to 1
// On scene teardown
row.dispose();
```

| Tier | Triangles in both meshes | Four RGBA textures | Total before mipmaps |
|---|---:|---|---:|
| Phone and Low | 4,278 | 128 × 128 each | 256 KiB |
| Medium and higher | 4,614 | 256 × 256 each | 1 MiB |

The counts include replacement wall geometry and exclude shadow passes. The four textures are generated locally. Run `npm test -- tests/bayFacades.test.ts` to check the mesh and texture budgets, pane placement, weather response, resource cleanup and Studio preview.
