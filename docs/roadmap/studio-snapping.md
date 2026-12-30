# Place objects on a surface

Try the pier in [Scene](../../examples/studio/index.html?sample=pier) or [Worlds](../../examples/studio/world.html?world=pier). Run `npm run dev` and open `/studio/index.html?sample=pier` or `/studio/world.html?world=pier`. Worlds keeps edits in its own saved world. Use a fresh browser profile to repeat the exercise from scratch.

## Place a new object directly in Worlds

Choose **Post** with **Fit surface** checked. Tap the teal wall beside the pier door. The post projects from the wall and a single **Undo** removes it. Try **Model** with a GLB over a table. Studio puts the centre of its bounding box base at the tap, even if its origin is elsewhere. **Solid** independently controls whether it has a collider. Pines and rocks use their planted origin. The local up axis follows the face normal, including on slopes.

Uncheck **Fit surface** for the previous ground-only placement with the authored pivot. Grove painting and group stamps keep their existing terrain tools. The surface needs to be loaded. Models use the initial bounding box, so an animated or irregular base can still need manual adjustment.

## Seven placements

1. Choose **Surface**, tap the left crate, turn on **Multi**, then tap the other four. Turn **Multi** off.
2. Choose **Lean** and leave **Each** showing. Hold **Drop** to see the crates along the slope. Release to place all five. **Undo** restores all five.
3. Drag the yellow lamp from the upper left onto the wall beside the door. Its base follows the wall.
4. Turn **Lean** off and drag the red sign onto the roof. It stays upright.

[Five crates in preview](studio-proof/snap-desktop-scene-preview.png) · [Scene on a narrow phone](studio-proof/snap-phone-scene-placed.png) · [Two tiles in Worlds](studio-proof/snap-phone-world-placed.png)

## Controls

- **D** previews a drop. Release to commit. With Surface on, the arrows preview movement in the ground plane. **Enter** places and **Esc** cancels. A second Escape closes the tool.
- Drag with one finger or the primary mouse button. The outlines move with the preview. A cancelled gesture leaves the document alone.
- Tap **Each** to switch to **Group**. The first selected object anchors a drop and the object you grab anchors a drag. A group keeps its spacing and relative orientation. Use Each to land on different levels. A pile stays a pile: the lowest goes first and the next may stand on it.
- Without **Lean** an object keeps the rotation it has: a log on its side stays on its side. With it, the object turns by as much as the surface does, from the one it stands on or hangs on to the new one. **Free once** or Alt while starting a drag bypasses snapping and moves horizontally at the original height.
- An object that is partly inside a floor, or under the ground, comes out on top. The arrows stay under a roof.
- Use **Snap** in Scene, the grid menu in Worlds or **Grid** in the project workspace. **Edges** attracts nearby bounding faces and corners within 14 cm after grid placement. The join takes priority if the two disagree.
- Project workspaces use the same tool. A linked instance keeps its prefab. Changed position, heading or tilt belong to the placement. For a tilted instance, look for **Surface tilt** in Inspect.

## Implementation and limits

`tools/editor/surfaceSnap.ts` owns the internal query. `SurfaceIndex` indexes mounted mesh and collider bounds once per gesture. The ray tests triangles and oriented boxes, nearest bounds first, and never lands on a face from its hidden side unless the material shows both. It ignores every selected subtree. After rounding to the grid it looks at the whole index again, so the next tile or plank may be the one that is met. Where nothing is at the grid point, the point itself stays. A footprint uses transformed local boxes, so open or curved meshes may leave a gap. Joins align world bounds along the dominant face axes. They do not weld vertices. Uneven parent scale can prevent a lean that would require shear.

The solve stops after 4,096 work checks for each selected object. They are counted, not timed, so a placement that works on one device works on every other. Only the moving picture of a drag may give up after a quarter of a second. It then keeps the last pose, and letting go works the place out in full. No partial poses are committed. Only loaded surfaces participate. In Worlds a moved root and its descendants change tile together. New objects in Worlds can also snap on their first tap.

Run `npm run test:studio-snapping` with `ROADMAP_SHOTS` set to an output directory for pictures. The script projects sample coordinates to pointer locations, uses real touch, mouse and keyboard events, and checks the saved poses, drop preview, undo, redo, cancellation and elapsed time. The 60 seconds include the seven placements, excluding initial load and subsequent undo checks. These timings are automation checks, not measurements of a person's speed.

For the bounded 256-tile query and prefab coverage run `npx vitest run tests/surfaceSnap.test.ts tests/surfacePlacement.test.ts tests/studioComponents.test.ts`. The linked prefab browser case runs under `npm run test:studio-components`.
