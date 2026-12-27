# Trees in Fresnel Studio

## Tour the orchard

Open [The orchard](../../examples/features/tree-designer/index.html). Open the panel on a phone. Choose **Visit → Weeping willow**, drag **Age** down to 1 year and then up to 100. Let go and wait for the grove to grow and take new pictures. The seed and location stay fixed. Watch the trunk thicken and the lowest branches disappear. Compare a saguaro just before and after 60, or try a palm at 15 and 80. Drag to orbit and pinch to move closer.

All 30 kinds grow in six rings around the clearing. **Planting** also offers an orchard with 200 trees for comparing detail levels and a dense forest with 2,000 trees for walking the camera through. The large forest always chooses detail automatically. Try **Season** and **Wind** in any view.

| Cherry at 75 | Willow at 1 | Willow at 100 |
| --- | --- | --- |
| ![Cherry blossom](studio-proof/trees-phone-cherry.png) | ![Willow sapling](studio-proof/trees-phone-year-1.png) | ![Old willow](studio-proof/trees-phone-year-100.png) |

The camera reframes each tree to fit the view. For the heights in metres see the [growth comparison](studio-proof/trees-afteryoung.jpg).

## Make a grove

Open **Studio → New project → Blank**. Choose **Edit in Studio → New → Three trees**. This makes a nine-tile world with an ash, oak and pine, each a separate model you own. In a new project it also sets the entry point. An existing game's entry stays put.

1. In **Assets** choose **Summer oak → Edit tree**. Drag the preview to orbit. Use the wheel or pinch to zoom. The controls scroll independently on a phone.
2. Change **Height** to 7 m. Try **Roll** or type a whole seed. **Vary shape** nudges the controls. **Make five sisters** adds five separate assets in one project edit, keeping all settings except the seed. On the standalone page it downloads five GLBs together in a ZIP. Use **Undo** once to reverse a whole slider gesture. **Redo** brings it back. The editor keeps up to 100 changes during this session. If you close it with a shape that is not saved, it asks first.
3. Compare **Near**, **Middle** and **Far**. Each shows the triangles for that tree. A whole phone picture should stay under 310,000. Scroll to **Preview only** and move the sun, change the wind, or look at the crown in winter. The evergreen stays green.
4. Choose **Save tree**. Every placement of this model now uses the new shape. The project also records the save for undo. To have two shapes, make a second asset with **New → Tree designer**.
5. In the new designer choose **Bush 1**, name it **Wild mint** and save. Choose **Place in scene**. In a tiled world the new plant starts four metres to one side of spawn. Choose **Surface → Drop** to settle it. Turn Surface off before navigating.
6. Open **Assets → Wild mint → Paint forest**. Choose **Solid trunks** if you want to block walkers and cars. Tap the ground or drag a line. The distance button cycles through 4, 8 and 2 metres. Dots indicate the next stroke. Release to plant up to 48 trees with varying size and orientation. Two fingers, or the right mouse button, move the view while you paint. Spacing and **Solid trunks** stay as you left them until you reload the page. **Finish painting** or **Surface** puts the brush away. One **Undo** removes that stroke, including any plants across a tile boundary.
7. Choose **Play**, then hold ↑ or W to walk. Stop, return to **Files** and choose **Publish game → Single file**. The game includes its own foliage. Try it offline.

| Edit a tree | Paint the world | Play |
| --- | --- | --- |
| ![Seed, height, undo and triangle count](studio-proof/trees-sisters-phone.png) | ![Brush and spacing on a tiled world](studio-proof/trees-stand-phone-paint.png) | ![Walking beneath the canopy](studio-proof/trees-stand-phone-play.png) |

![The exported game on desktop](studio-proof/trees-stand-desktop-published.png)

## What gets saved

The generated GLB has one indexed mesh, one cutout material and a small packed summer bark and leaf texture. Its glTF asset extras carry the versioned recipe. Ordinary model import, project history, storage and offline export work without a new project format. Re-exporting in another program can strip extras and remove the option to edit the recipe. An imported model still renders without that information.

[Standalone Trees](../../examples/studio/trees.html) offers **Get GLB** for other programs. **Detail tier** sets the embedded summer mesh. The designer's light and weather controls affect the preview. Older recipes still open with defaults for the new fields.

The extras also hold the number of the generator that grew the mesh. A later version of Fresnel may grow the same recipe into another shape. Such a tree keeps its saved mesh in the editor, in Play and in published games, without wind or distant pictures. The console says so. **Assets → Grow again** gives it the new shape.

**Paint forest** works on tiled ground. It ignores other models and earlier strokes. Trunks are optional boxes. A tree with one trunk gets a box round its foot, even a leaning palm. A young palm has no trunk yet, so it gets no box until its trunk is 0.4 m high. A cactus or a bamboo gets one round everything up to 1.6 m. The bounds turn with the instance, and a car's own footprint stops against them. Play and publishing use the box of the tree as it is saved then, so trees may grow after you planted them. Make a palm young again and its box is gone. A box you set by hand stays. The editor draws every tree on its own, so very large forests make it slow. Play groups them. The painting panel says so from 150 trees up.

In **Play** and in the published game, static upright trees at the root with a uniform scale are grouped by recipe. Each design shares its meshes and pictures. The placement list spans the whole layout, even across tile borders. Moving, scripted, nested or stretched models keep the authored GLB. The game includes the forest renderer only when a referenced GLB contains a tree recipe. Try adding `?season=autumn&wind=1.5&tier=phone` to a published game's address. Wind ranges from 0 to 3. Without the option it is 0.85, and 2 in a coastal storm. Use spring, summer, autumn or winter. Without overrides, coarse pointers get phone detail and the other devices get high.

Trunks begin a little below the ground, so that a slope does not show the flat end of a trunk. **Surface** and **Drop** put the origin of a tree on the ground, not that lower part.

## Grow trees in code

The generator follows the [EZ-Tree 1.1.0](https://github.com/dgreenheck/ez-tree/tree/dcf309b) branching algorithm and preset data. See [code attributions](../../ASSETS_CREDITS.md). Fresnel makes the bark, sprigs, lighting, wind and distant views. No external art or run-time package is required.

```ts with=scene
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

### Shape, rendering and ownership

- Use `DesignedTree.kinds` for the full list and `DesignedTree.limits` for the controls. `presets` keeps the first 16 names. `DesignedTree.recipe()` supplies defaults and rejects nonfinite and out-of-range values. Seeds are unsigned 32-bit integers. Drain `DesignedTree.steps(options, tier)` with `inSteps` when growing many trees. The skeleton is in `shape.limbs` and `shape.sprigs`.
- Set `years` to an integer from 1 to 100. Each limb has a random stream based on its parent and index. Species have different growth curves. `height` is mature height in metres. The earlier `age` field still multiplies height. `angle` is in degrees and `twist` in radians per section. Set `leaves: 0` for a bare branching tree. For palms try `fronds`, `arch` and `skirt`. Try `arms` on a saguaro and `ribs` on a barrel cactus.
- Set `phoneNear`, `phoneMiddle`, `phoneFar` (defaults 1,400 / 480 / 156) or `highNear`, `highMiddle`, `highFar` (6,400 / 1,800 / 500). Each mesh uses 90–100% of the target. The leaves of the middle and far meshes are sized to cover about the same area as the near mesh, so that a crown does not swell as you come nearer. For high detail use `DesignedTree.build(options, 'high')` and `treeMaps(true)`. Leaf clusters are 256 or 512 pixels square with cutout coverage preserved in the mip chain.
- The grove copies placements in world metres with yaw in radians and positive uniform scale. Keep the group at the origin. Seasons are 0 for spring through 3 for winter. Detail follows projected height with a 160 ms dithered transition if there is room for both levels. Trees that the camera cannot see are not drawn. They count as pictures in `counts`. While camera, season and detail stay as they are, `update` only moves the wind. Up to five designs share 18 draws on phone. More designs get more, up to 60 of a phone picture's 165 with 14 or more. With 40 designs in view some near trees still have to be pictures. The optional last argument to `update` locks detail to 0–3 for comparisons, bypassing automatic budgets.
- Call `warm` during loading with the game's renderer and lights. It prepares a colour image and a normal and leaf mask image of the near mesh in steps. Each pixel records wood or leaves. Small palm cells use nine samples per pixel and other cells use four. A face seen from behind has its normal turned round, as when the mesh is drawn. The two rings have eight directions each at 64 px on phone and sixteen at 128 px on high. Palms use three rings of narrower portraits in the same space. One picture gives way to the next in 160 ms as you walk round a tree, on phone every 45 degrees and on high every 22.5. Cells shrink as designs are added. The two images together use at most 8 MiB on phone and 48 MiB on high per grove. Five designs take 2.5 MiB on phone, with a second copy in host memory. This excludes bark and leaf textures, meshes, scratch space, driver overhead and the rest of the scene. Pass `false` as the third argument to `grove` to omit pictures. Bark and leaf textures are painted when they are first needed. Drain `maps.steps(tree.shape)` with `inSteps` to paint them between frames. You may dispose a grove while `warm` still runs. It gives its graphics memory back when `warm` ends. After restoring a renderer call `await trees.warm(renderer, scene, camera, true)` to bake again. Studio restarts after graphics loss.
- The [eight-view test](../../tests/treeOutline.test.ts) compares each level against near using the same framing. It checks a 56-pixel CPU projection and the envelope of covered scan lines. Mean intersection over union must exceed 0.78 at middle and 0.70 at far. Average largest RGB channel error stays below 15 and 18 respectively. The check covers unlit colours. It cannot catch changes to lighting.

### Mix designed trees with built-in foliage

`DesignedFoliageField` extends `FoliageField`. Pass the same tree object wherever that kind recurs. Advance the shared wind once per frame as usual. Use `stats` for built-in plants and `treeStats` for the separately budgeted grove. Leave room for both. Built-in ground cover, wetness and snow apply only to the stock kinds. Designed trees cast no shadows. The stock trees do from the medium budget up, so beside each other they look different in low sun.

```ts with=scene
import { DesignedTree, DesignedFoliageField } from 'fresnel-engine/experimental';
import { buildWind, FOLIAGE_BUDGETS } from 'fresnel-engine/webgpu';

const wind = buildWind();
const willow = DesignedTree.build({ preset: 'weeping_willow', seed: 41, years: 48 });
const field = new DesignedFoliageField({
  budget: FOLIAGE_BUDGETS.phone, wind,
  plants: [
    { kind: 'maple', x: 0, y: 0, z: 0, turn: 0, scale: 1, seed: 0.2 },
    { kind: willow, x: 8, y: 0, z: 0, turn: 1.2, scale: 1 },
  ]
});
scene.add(field.group);
await field.warm(renderer, scene, camera);
// Each frame, after advancing wind
field.update(camera, renderer.domElement.height);
renderer.render(scene, camera);
// At shutdown
field.dispose();
willow.dispose();
wind.dispose();
```

Both [Learn examples](../../examples/learn/recipes/trees.ts) run without a scene. Try `node scripts/learning/recipes.mjs plantWillows trees.ts` after building the library.

## Compare the crowns and young plants

| Fixed framing within each pair | Before | After |
| --- | --- | --- |
| Three levels, two lights, both tiers | [Original silhouettes](studio-proof/trees-before.jpg) | [Revised silhouettes](studio-proof/trees-after.jpg) |
| Six ages from one to 100 years, both tiers | [Original growth](studio-proof/trees-beforeyoung.jpg) | [Revised growth](studio-proof/trees-afteryoung.jpg) |

At one year, look for opposite compound leaves on ash, alternating round leaves on aspen, a low fork on the bushes and lobed leaves at the top of the oak. In generation 2 they grow side shoots and secondary leaflets through years two and three. Change the slider one year at a time to compare them. At five and fifteen look for continuous narrow crowns on poplar and cypress, low whorls on pine and a slender baobab stem. Compare [generation 1](studio-proof/trees-afteryoung.jpg) with [generation 2](studio-proof/trees-aftergenyoung.jpg) from identical cameras. Saved trees whose shape would change keep their saved mesh until you grow them again. Young palms start at ground level and show a trunk after year five. By ten its thickness has settled. On the date palm, look under the crown for long curved fronds ending at different heights.

At noon compare the white birch and its dark horizontal marks with the lighter trunks of the cypress and poplar. Follow the poplar down through all three levels. Leaf groups attach to wood retained at that level. The willow mixes four hanging sprays of different lengths.

The [crown test](../../tests/treePolish.test.ts) projects the default trees from eight directions at 80 × 80 pixels. On each row it finds the first and last visible leaf of the near mesh and steps in two pixels at each edge. It counts empty pixels inside that same span at each level. Averaged over the views, middle and far must each add less than 12 percentage points of sky compared with near. This runs on both tiers for all 27 leafy kinds. The three cacti carry flowers on solid stems or pads and have no leafy crown.

| Phone, empty area inside the crown | Near before | Far before | Near after | Far after |
| --- | ---: | ---: | ---: | ---: |
| Large oak | 4.8% | 23.6% | 5.8% | 13.0% |
| Small pine | 8.4% | 40.3% | 8.3% | 18.8% |
| Cherry blossom | 11.5% | 33.2% | 10.5% | 16.8% |
| Lombardy poplar | 10.0% | 32.0% | 5.5% | 11.4% |

For a fresh comparison, use separate checkouts with dependencies installed and the same absolute paths for the two camera files. The commands write new sheets under `docs/roadmap/studio-proof`. Run them in scratch copies to preserve the checked-in sheets.

```sh
# At cf56b91d, with the original trees
node scripts/tree-portraits.mjs before /tmp/trees-frame.json
node scripts/tree-portraits.mjs beforeyoung /tmp/trees-frameyoung.json

# On the revised branch
node scripts/tree-portraits.mjs after /tmp/trees-frame.json
node scripts/tree-portraits.mjs afteryoung /tmp/trees-frameyoung.json
# At generation 2 use the same age frames with a new output name
node scripts/tree-portraits.mjs aftergenyoung /tmp/trees-frameyoung.json
node scripts/tree-portraits.mjs afterreviewyoung /tmp/trees-frameyoung.json
```

## Reproduce the checks

```sh
npm test -- tests/treeYouth.test.ts tests/designedTrees.test.ts tests/treeOutline.test.ts tests/treePolish.test.ts tests/treeLevels.test.ts tests/treeGrove.test.ts tests/designedField.test.ts tests/studioStand.test.ts tests/studioTrunks.test.ts
ROADMAP_SHOTS=/tmp/trees npm run test:trees
ROADMAP_SHOTS=/tmp/trees npm run test:studio-trees
```

## What the orchard costs

The [200-tree planting](../../examples/features/tree-designer/index.html?forest=200) has 40 copies each of five designs. These WebGL 2 figures include the ground and 200 twelve-triangle shade patches. Forcing detail draws every instance through that level. Automatic counts vary during a fade. From the initial camera there are 1 near, 21 middle, 46 far and 132 pictures on phone, counting the trees out of view as pictures.

| Detail | Phone draws | Phone triangles | High draws | High triangles |
| --- | ---: | ---: | ---: | ---: |
| Near | 8 | 282,003 | 8 | 1,282,003 |
| Middle | 8 | 98,403 | 8 | 362,003 |
| Far mesh | 8 | 33,603 | 8 | 102,003 |
| Picture | 8 | 2,803 | 8 | 2,803 |
| Automatic | 17 | 21,379 | 17 | 88,625 |

[The dense forest](../../examples/features/tree-designer/index.html?forest=2000&tier=phone) uses 400 copies each of the five designs. It folds shade into the ground draw. Across 16 eye-height positions on the phone tier, WebGL 2 and WebGPU both peaked at 20 draws and 58,291 triangles, including the ground and output pass. The test forces a second bake, then counts new pipelines during play. Both backends reported zero. This is a software Chromium check.

The orchard and Studio tree preview rebuild on a fresh canvas after graphics loss, keeping the live camera and edits. Recovery waits for a hidden tab to return. A second loss within 150 seconds offers **Try again**. Forced context loss and device destruction passed on both pages in software. Real driver failures, phone frame rates and hardware memory pressure remain unmeasured.

The forest budget applies to this planting. Extra designs need their own draws, up to 60 altogether. Other objects in a published game add to the totals.

![Dense forest on both backends](studio-proof/trees-forest.png)

## Where Hyper Trees still look better

Compare the [current silhouettes](studio-proof/trees-after.jpg). The last four rows are Hyper Trees. Hyper's layered lobes catch light more naturally and hide the underlying leaf cards better. The four willow sprays can still repeat on a long branch. The far mesh shows a little more sky between its leaves than the near tree, most of all on pines. Two pitch rings can flatten the distant crown from above.

In winter a picture of a bare crown loses twigs, because it is taken with the leaves on. Compared on high at the same size, pictures of the trees that drop their leaves cover on average 80% of the mesh's pixels, and 28% at worst, on a large oak seen from above. Bushes and the trellis go the other way: their wood is thinner than a pixel and gets a whole one, so it looks up to 2.7 times as heavy. In summer pictures cover 7% more than the mesh on average, and are 1% darker. From middle height the pictures of palms are 11 to 16% darker and cover up to 19% less. On high, bare crowns therefore stay meshes until they are 7% of the picture high instead of 12%. A phone has no triangles left for that.

An exported GLB opened in another program has a single summer mesh.

To check that unrelated games pay nothing, build the standalone game with `GITHUB_SHA=6f48ae2e npm run build:curbside` before and after adding the tree API. Holding the source stamp fixed isolates the code change. Both builds produced 112 files totalling 45,942,544 bytes. The eleven JavaScript files took 5,060,627 bytes. Every file matched by SHA-256.

### Generation 2 on rc.83

[Six ages at the original cameras](studio-proof/trees-afterreviewyoung.jpg) show the new oak side shoots, the taller birch, the shorter curtains of a young willow and a broader cherry. The first two columns on each tier are years 1 and 5. A generation-1 tree with a changed recipe keeps its stored shape until you choose **Grow again** or save changes to its shape or detail. The regression uses [a five-year-old oak](../../tests/fixtures/oak-rc83.glb) exported in Chromium by Studio at 60f8dd22. The age sweep and the mature cases give the generation-2 fingerprint in [studioStand.test.ts](../../tests/studioStand.test.ts).

[Palms at middle height](studio-proof/palms-middle.png) pairs the old two angles on the left with three on the right. Each pair shows the near mesh above its picture. Read coconut, date and fan from top to bottom, phone first and then high. Run `ROADMAP_SHOTS=/tmp/palms node scripts/tree-palm-smoke.mjs` with a display or under Xvfb. The reference for the left column is f420413d.

The WebGL 2 check looks down by 0.46 radians and counts non-sky pixels in eight directions under three suns. The tree is about 12% of the screen height. Values are ratios of picture to near mesh. The first view switched to the steep camera too early at this angle, which made the crown much larger. This experiment did not reproduce the earlier report of an 11–16% darkening.

| Palm | Phone area before → after | High area before → after | New brightness, phone / high |
| --- | ---: | ---: | ---: |
| Coconut | 1.646 → 1.085 | 1.645 → 1.006 | 1.011 / 1.016 |
| Date | 1.454 → 1.017 | 1.462 → 0.998 | 1.006 / 1.007 |
| Fan | 1.403 → 1.096 | 1.277 → 1.006 | 0.999 / 0.993 |

**Cost.** Only palms bake 24 views instead of 16 on phone and 48 instead of 32 on high. Each bearing shares a strip of the original texture across three camera angles. The full-sized cells are 42 × 64 and 84 × 128, fitted to the silhouette at each bearing. One design still uses 512 KiB or 4 MiB for the two textures. No extra geometry or texture fetch is needed during play. Phone rasterisation samples 3.375 times as many points during loading and high samples 1.5 times as many. In one software Chromium run, warm-up including compilation took 212–301 ms on phone and 428–635 ms on high. Timings depend heavily on the host. Thin fronds and sloping stems can still alias at a distance, especially when a large number of designs share the budget.

### Opening saved trees on rc.85

Unchanged generation-1 trees still share draws, move in the wind and switch detail levels and distant pictures. The [compatibility test](../../tests/treeCompatibility.test.ts) compares geometry bytes against generation 1 at the age boundary for each species. For example, an oak at 47 years keeps all those features. At 46 it keeps its saved model. In **Assets → Edit tree**, the notice above the name explains when saving changes the shape. You can rename such a tree without regenerating it.

| Species | Last year that needs the old model |
| --- | ---: |
| Ash, aspen and bush | 3 |
| Weeping willow and cherry blossom | 17 |
| Birch | 19 |
| Lombardy poplar | 20 |
| Pine | 31 |
| Cypress | 43 |
| Oak | 46 |
| Baobab | 47 |
| Trellis | All ages |
| Other species | None |

Trellis vines round the climbing tip and rotation to six decimal places so that different browsers choose the same rail. The original model remains available for generation 1. In the tree designer, if the replacement graphics device also fails, choose **Try again** to keep the current scene and resume drawing. Run `node scripts/tree-loss-smoke.mjs` to test restored frames in both the designer and the forest.
