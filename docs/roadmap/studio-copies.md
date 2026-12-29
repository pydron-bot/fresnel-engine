# Vary copies in Studio worlds

Run `npm run studio` and open `/world.html?world=copies` at the local address. **Stone garden** has 120 rocks on one tile. Check the footer for **120 copies · 120 → 1 draw**. The count describes the grouped parts in the shown tiles. The frame also includes terrain, helpers, post effects and any objects drawn separately.

1. Choose **Select / Move**, tap a rock and tap **Vary copies**. **Multi** or Shift adds objects to your selection.
2. Check **All matching types in shown tiles** to vary every rock in the garden. For an imported model this matches the same asset. Offscreen tiles outside the loaded view stay unchanged.
3. Choose **Festival**, or tap a swatch to set your own color. **Color & light** blends in the palette and varies brightness. **Wear** fades the tint toward dusty brown. Set both to zero for the original finish.
4. Enter **81** and **Apply**. Try a new seed with **Roll**. Applying the same settings to the same objects gives the same appearance, even if the selection order changes. **Reset** removes variation. Both operations support Undo and Redo.
5. Drag one rock or use the surface tool. The moving rock leaves its batch for the preview and rejoins after you place it or cancel. Try **Play** and look at the stones up close. Save and reopen, or export the world to keep the exact finishes.

To try your own model, choose **Import GLB…**, place several copies of a static prop with **Model**, then repeat steps 1–4. Imported colors multiply the existing paint. Bright, neutral materials show the most variation. Emissive lights keep their glow. Wear changes color only. It does not add texture files, new geometry or a roughness map.

## Runnable example

From a checkout with dependencies installed, run `node scripts/studio-copies.mjs`. This builds an in-memory yard from six original TETHER models and checks both graphics backends. Set `ROADMAP_SHOTS` to a folder for pictures. The browser example lives in [studio-yard.ts](../../scripts/studio-yard.ts). The following is a smaller example for a TypeScript module in the repository root served by Vite.

```ts
import { box } from './src/experimental/scene';
import { copyVariation } from './src/experimental/copyVariation';
import { emptyTile } from './src/experimental/worldTiles';
import { ModelCatalog } from './tools/editor/models';
import { WorldView } from './tools/editor/worldView';

const view = new WorldView(new ModelCatalog());
const tile = emptyTile(0, 0);
for (let i = 0; i < 120; i++) {
  const rock = box('rock-' + i);
  rock.prop = 'rock';
  rock.position = [(i % 12) - 6, 0, Math.floor(i / 12) - 5];
  rock.variation = copyVariation(rock.id, {
    palette: ['#ffbe8c', '#8cd5ff', '#f2e6ce'],
    amount: 0.7, wear: 0.3, seed: 81,
  });
  tile.nodes.push(rock);
}
view.show(tile);
console.log(view.copyStats); // { copies: 120, before: 120, draws: 1 }
view.dispose();
```

## What shares a draw

Studio uses Three.js instance matrices and linear instance colors, as in the engine's PropInstancer. The phone pipeline can reuse its existing shader and instance build caches. Built-in rocks and pines can share geometry and finish across base colors. Textures, roughness, metalness and geometry still have to match. A pine has separate trunk and crown parts.

In tiled worlds a cell is one 40 m tile. In classic prop streaming it is a 6 m cell. Classic Play also groups repeated static models in its pinned scene. Imported models share draws by mesh geometry, material, shadow flags, layer and render order. Near and reduced geometry get separate draws while both are needed. Blended panes retain independent sorting, including two passes on double-sided glass. Their opaque frames still batch. The footer counts potential part draws before and after grouping, independent of camera culling.

The editor keeps the original object hierarchies for ray hits, surface placement and collision. Animated or skinned assets, hierarchical scene nodes, falling objects, morph targets, custom material graphs and individually coated objects retain their own presentation. Model libraries own their geometry and materials. Unloading a tile frees the instance buffers and leaves other tiles intact. Existing files need no migration. New variations are optional node fields saved with the scene or world.

## Reproduce the checks

- `npm test -- tests/studioCopies.test.ts tests/streaming.test.ts` checks seeded colors, hiding and restoring, GLB picking, per-copy detail, animation fallback, colliders, reset and undo.
- `node tools/editor/copies-smoke.mjs` drives the touch editor. Add `--webgpu` to repeat with WebGPU.
- The initial 20-barrel measurement on commit `fb70a795` used a four-part GLB in one tile. Both backends went from 80 to 4 model draws, with 9,680 model triangles. The same camera with terrain and the full-screen pass went from 82 to 6 draws.

## Yard with 300 copies of six models

I ran the yard on the phone tier in Chromium at 720 × 405. It uses a moving camera, prewarms, settles for three frames and samples 24 consecutive animation frame intervals. Other local checks were running on the same machine. These are software renderers. The intervals include contention for CPU time and give no estimate of frame rate on a physical phone.

| Software backend | Peak draws | Peak triangles | New pipelines in play | Median interval | 95th percentile | Renderer resources | JS heap after GC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| WebGL 2 | 143 | 188,007 | 0 | 350.0 ms | 416.6 ms | 18.80 MiB | 17.78 MiB |
| WebGPU | 143 | 188,007 | 0 | 283.3 ms | 599.9 ms | 18.61 MiB | 17.66 MiB |

The six models account for 127 part draws after grouping, down from 1,450 if submitted individually. The whole rendered frame includes the terrain and output pass. The caps are 165 draws and 310,000 triangles. The renderer resource estimate comes from `renderer.info.memory.total`. Heap is the browser's `Runtime.getHeapUsage().usedSize` after forcing collection with the yard open. The two numbers describe different accounting systems and should not be added. Both views use the same seeded palette.

[Overview](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-shell/docs/roadmap/copies/WebGPU.png) · [Close view](https://github.com/pydron-bot/fresnel-engine/blob/feat/studio-shell/docs/roadmap/copies/WebGPU-detail.png)
