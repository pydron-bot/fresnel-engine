# Place objects on a surface

Try the pier in [Scene](../../examples/studio/index.html?sample=pier) or [Worlds](../../examples/studio/world.html?world=pier). Run `npm run dev` and open `/studio/index.html?sample=pier` or `/studio/world.html?world=pier`. Worlds keeps edits in its own saved world. Use a fresh browser profile to repeat the exercise from scratch.

## Seven placements

1. Choose **Surface**, tap the left crate, turn on **Multi**, then tap the other four. Turn **Multi** off.
2. Choose **Lean** and leave **Each** showing. Hold **Drop** to see the crates along the slope. Release to place all five. **Undo** restores all five.
3. Drag the yellow lamp from the upper left onto the wall beside the door. Its base follows the wall.
4. Turn **Lean** off and drag the red sign onto the roof. It stays upright.

[Five crates in preview](studio-proof/snap-desktop-scene-preview.png) · [Scene on a narrow phone](studio-proof/snap-phone-scene-placed.png) · [Two tiles in Worlds](studio-proof/snap-phone-world-placed.png)

## Controls

- **D** previews a drop. Release to commit. With Surface on, the arrows preview movement in the ground plane. **Enter** places and **Esc** cancels. A second Escape closes the tool.
- Drag with one finger or the primary mouse button. The outlines move with the preview. A cancelled gesture leaves the document alone.
- Tap **Each** to switch to **Group**. The first selected object anchors a drop and the object you grab anchors a drag. A group keeps its spacing and relative orientation. Use Each to land on different levels.
- **Lean** rotates the local up axis to the surface normal. Leave it off for upright placement. **Free once** or Alt while starting a drag bypasses snapping and moves horizontally at the original height.
- Use **Snap** in Scene, the grid menu in Worlds or **Grid** in the project workspace. **Edges** attracts nearby bounding faces and corners within 14 cm after grid placement. The join takes priority if the two disagree.
- Project workspaces use the same tool. A linked instance keeps its prefab. Changed position, heading or tilt belong to the placement. For a tilted instance, look for **Surface tilt** in Inspect.

## Implementation and limits

`src/experimental/surfaceSnap.ts` owns the internal query. `SurfaceIndex` indexes mounted mesh and collider bounds once per gesture. The ray tests triangles and oriented boxes, nearest bounds first. It ignores every selected subtree. A footprint uses transformed local boxes, so open or curved meshes may leave a gap. Joins align world bounds along the dominant face axes. They do not weld vertices. Uneven parent scale can prevent a lean that would require shear.

The solve stops after 32 ms or 4,096 work checks. This excludes building the index, picking the object and drawing the view. No partial poses are committed. Only loaded surfaces participate. In Worlds a moved root and its descendants change tile together. The existing terrain-only model planting tool is unchanged.

Run `npm run test:studio-snapping` with `ROADMAP_SHOTS` set to an output directory for pictures. The script projects sample coordinates to pointer locations, uses real touch, mouse and keyboard events, and checks the saved poses, drop preview, undo, redo, cancellation and elapsed time. The 60 seconds include the seven placements, excluding initial load and subsequent undo checks. These timings are automation checks, not measurements of a person's speed.

For the bounded 256-tile query and prefab coverage run `npx vitest run tests/surfaceSnap.test.ts tests/surfacePlacement.test.ts tests/studioComponents.test.ts`. The linked prefab browser case runs under `npm run test:studio-components`.
