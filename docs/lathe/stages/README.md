# Three views of the same model

Open a picture at its natural size. The rows are **2, 8 and 25 meters** from the centre of the model. Each cell is 408 × 290 pixels, with the same camera and lighting across the row. Vertical field of view is 57° for the worker and dog, 78° for the wider cannon.

| Model | Full triangles | Phone triangles | Card | Stand | Walk |
| --- | ---: | ---: | ---: | --- | --- |
| Dock worker | 31,075 | 6,111 | 2 | [Standing](dock-worker.webp) | [12 frames](dock-worker-walk.webp) |
| Harbor dog | 29,280 | 6,096 | 2 | [Standing](harbor-dog.webp) | [12 frames](harbor-dog-walk.webp) |
| Harbor cannon | 28,056 | 5,940 | 2 | [Stationary](harbor-cannon.webp) | No walk in the source |

![The worker at three distances](dock-worker-walk.webp)
![The dog at three distances](harbor-dog-walk.webp)
![The cannon at three distances](harbor-cannon.webp)

At 2 m look at the worker’s hands and trouser outline, the dog's muzzle and the cannon wheels. I can see the change to the phone mesh there. At 8 m the phone mesh is hard to distinguish in these frames. The card still gives itself away when the legs change pose or the cannon loses depth. At 25 m the poses are only a few pixels across. Start with the phone mesh at 8 m and try the card below about 20 pixels of projected height. Check again at the target resolution and on a moving camera. A side view on the boundary between two card directions will pop more than this aligned view.

## Bake and check

Run from the repository root with the project dependencies and Playwright Chromium installed.

```sh
for name in dock-worker harbor-dog harbor-cannon
do
  node scripts/lathe/stages.mjs "examples/public/assets/visitors/$name.glb" "/tmp/$name.glb"
  node scripts/lathe/check-stages.mjs "/tmp/$name.glb"
  node scripts/lathe/compare.mjs "/tmp/$name.glb" "/tmp/$name"
done
```

The input is the lathe’s indexed GLB with packed accessors and embedded WebP maps. The full scene is still the default. Each original mesh node has one **MSFT_lod** sibling because [modelLevels](../../../src/experimental/imports/loadedModel.ts) reads that extension. The sibling uses exactly the same vertex accessors, skin and animation. Simplification changes indices only. The normal and UV costs favor silhouettes and joint detail. Open patch borders stay locked. The checker compares the geometric boundaries, ignoring duplicate UV vertices. Drawing fewer triangles still retains the shared vertex buffer.

The phone materials copy the full material settings with texture indices pointing to the 512-pixel bakes. The stock geometry selector keeps the original maps. To use the smaller ones too, resolve the sibling's material as in [the comparison viewer](../../../scripts/lathe/table.mjs). One file holds both sets, so total file size increases.

The entire figure gets one detached **Stage 3** node, found by `gltf.parser.json.extras.latheCard.node`. A card per original mesh would put 126 overlapping cards on the cannon. Attach the card in place of the whole scene, face it towards the camera and use the nearest 45° column from +Z towards +X. Its unlit 1024 × 384 atlas has a standing row and two half-cycle poses. The static cannon repeats its one pose. The card has baked light and no parallax. The viewer exercises the selection. No game selects these levels automatically.
