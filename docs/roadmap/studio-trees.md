# Trees in Fresnel Studio

## Make a grove

Open **Studio → New project → Blank**. Choose **Edit in Studio → New → Three trees**. This makes a nine-tile world with an ash, oak and pine, each a separate model you own. In a new project it also sets the entry point. An existing game's entry stays put.

1. In **Assets** choose **Summer oak → Edit tree**. Drag the preview to orbit. Use the wheel or pinch to zoom. The controls scroll independently on a phone.
2. Change **Height** to 7 m. Try **Roll** or type a whole seed. Use **Undo** once to reverse a whole slider gesture. **Redo** brings it back. The editor keeps up to 100 changes during this session. Closing discards the unsaved shape.
3. Compare **Near**, **Middle** and **Far**. Each shows the triangles for that mesh and the 310,000-triangle budget for an entire phone frame. Scroll to **Preview only** and move the sun, change the wind, or look at the crown in winter. The evergreen stays green.
4. Choose **Save tree**. Every placement of this model now uses the new shape. The project also records the save for undo. To have two shapes, make a second asset with **New → Tree designer**.
5. In the new designer choose **Bush 1**, name it **Wild mint** and save. Choose **Place in scene**. In a tiled world the new plant starts four metres to one side of spawn. Choose **Surface → Drop** to settle it. Turn Surface off before navigating.
6. Open **Assets → Wild mint → Paint forest**. Tap the ground or drag a line. The distance button cycles through 4, 8 and 2 metres. Dots indicate the next stroke. Release to plant up to 48 trees with varying size and orientation. A second finger cancels the stroke. **Finish painting** restores normal navigation. One **Undo** removes that stroke, including any plants across a tile boundary.
7. Choose **Play**, then hold ↑ or W to walk. Stop, return to **Files** and choose **Publish game → Single file**. The game includes its own foliage. Try it offline.

| Edit a tree | Paint the world | Walk offline |
| --- | --- | --- |
| ![Seed, height, undo and triangle count](studio-proof/trees-phone-editor.png) | ![Brush and spacing on a tiled world](studio-proof/trees-phone-paint.png) | ![The published grove](studio-proof/trees-phone-published.png) |

![Editing a summer oak on desktop](studio-proof/trees-desktop-editor.png)

## What gets saved

The generated GLB has one indexed mesh, one cutout material and a small packed summer bark and leaf texture. Its glTF asset extras carry the versioned recipe. Ordinary model import, project history, storage and offline export work without a new project format. Re-exporting in another program can strip extras and remove the option to edit the recipe. An imported model still renders without that information.

**[Standalone Trees](../../examples/studio/trees.html)** offers **Get GLB** for use outside a project. **Paint forest** works on tiled ground in the project editor. It ignores other models and does not add collisions or check earlier strokes for overlap. Models placed this way are individual drawables in Play and export. Keep groves modest and check the frame counter. Studio bakes the near phone mesh. The season, lights and wind in the designer are preview controls. For live wind, seasonal changes, instancing and distance levels in a game, use the grove API below.

## Grow trees in code

The generator follows the [EZ-Tree 1.1.0](https://github.com/dgreenheck/ez-tree/tree/dcf309b) branching algorithm and preset data. See [code attributions](../../ASSETS_CREDITS.md). Fresnel makes the bark, sprigs, lighting, wind and distant views. No external art or run-time package is required.

```ts
import { DesignedTree, grove, treeMaps } from 'fresnel-engine/experimental';

const oak = DesignedTree.build({ preset: 'oak_medium', seed: 303, height: 7 });
const maps = treeMaps();
const trees = grove([{
  tree: oak,
  plants: [
    { x: -4, y: 0, z: -3, yaw: 0, scale: 1 },
    { x:  4, y: 0, z: -5, yaw: 2, scale: 0.85 },
  ],
}], maps);

// With the game's initialized WebGPURenderer, scene, lights and camera
scene.add(trees.group);
await trees.warm(renderer, scene, camera);

// Once per frame, before rendering. Seconds, wind strength, summer.
const { draws, triangles, counts } = trees.update(camera, 1 / 60, 1, 1);
renderer.render(scene, camera);

// On teardown, after removing all consumers of the shared assets
trees.dispose();
oak.dispose();
maps.dispose();
```

- **Reproduce a tree.** Use `DesignedTree.presets` and `DesignedTree.limits` to populate controls. `DesignedTree.recipe()` fills defaults. Invalid, nonfinite or out-of-range inputs throw before growth. Use an unsigned 32-bit whole seed. The same options and quality give the same geometry bytes. The skeleton is available as `shape.limbs` and `shape.sprigs`. For long jobs drain `DesignedTree.steps(options, tier)` with `inSteps` as in the [orchard](../../examples/features/tree-designer/main.ts).
- **Control shape.** Mature height is in metres and age is a fraction of maturity. Spread scales horizontal growth. Twist rotates successive sections in radians. Droop bends the limbs. Leaves controls sprig density. The trellis includes its own support. Each preset fixes its branching depth and rails.
- **Choose quality.** The phone mesh caps are 1,400, 480 and 156 triangles. Pass `'high'` as the second build argument for 6,400, 1,800 and 500. Use `treeMaps(true)` for higher-resolution textures. The fourth level uses a two-triangle picture selected from 64 directions baked from the middle mesh. Allow memory for two 1024-square RGBA targets and depth per design. Reuse designs. Passing `false` as the last argument to `grove` omits pictures and their bake.
- **Draw.** Give each design a list of world-space positions, yaw in radians and positive uniform scales. The grove copies the placements on creation. Keep its group at the origin. Warm on the loading screen with the same lights and render settings as play. Season is 0 for spring through 3 for winter. The optional last argument to `update` locks detail to 0–3. The default, −1, follows camera distance. The returned counters cover just the grove.
- **Compare.** The four original Hyper Trees have more convincing rounded clusters and light passing through leaves. Here individual cards are visible close up, particularly on pines. Sparse tips can appear detached where the mesh budget drops fine twigs. Level changes are discrete. A far picture can lose small branches and colour detail, especially on bare deciduous trees.

The [Learn recipe](../../examples/learn/recipes/trees.ts) runs without a scene. Try `node scripts/learning/recipes.mjs growOak trees.ts` after building the library.

## Reproduce the checks

```sh
npm test -- tests/designedTrees.test.ts
ROADMAP_SHOTS=/tmp/trees node scripts/tree-forest-smoke.mjs
ROADMAP_SHOTS=/tmp/trees npm run test:studio-trees
```


## What the orchard costs

[The orchard](../../examples/features/tree-designer/index.html) plants 40 copies each of five designs. The figures below include the ground and 200 twelve-triangle patches of shade. Locking detail forces all 200 through that level even outside the camera view. This deliberately stresses the renderer. At the starting camera the automatic split is 1 near, 29 middle, 67 far and 103 pictures.

| Detail | Phone draws | Phone triangles | High draws | High triangles |
| --- | ---: | ---: | ---: | ---: |
| Near | 8 | 282,403 | 8 | 1,185,283 |
| Middle | 8 | 98,403 | 8 | 362,323 |
| Far mesh | 8 | 33,603 | 8 | 102,403 |
| Picture | 8 | 2,803 | 8 | 2,803 |
| Automatic | 17 | 28,381 | 17 | 94,701 |

![Orchard on the high tier with detail chosen by distance](studio-proof/trees-orchard.png)

The smoke checks both WebGL 2 and WebGPU, and counts new render pipelines after warming. These are software Chromium measurements. They establish neither frame rate nor memory headroom on a real phone. A forest made from individual exported GLBs does not share these draw counts.

To check that unrelated games pay nothing, build the standalone game with `GITHUB_SHA=6f48ae2e npm run build:curbside` before and after adding the tree API. Holding the source stamp fixed isolates the code change. Both builds produced 112 files totalling 45,942,544 bytes. The eleven JavaScript files took 5,060,627 bytes. Every file matched by SHA-256.
