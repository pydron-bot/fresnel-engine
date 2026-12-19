# Fresnel editor prototype

From the repository root after npm ci, run the following commands.

```bash
npx vite --config tools/editor/vite.config.ts
npx tsc -p tools/editor
npx vite build --config tools/editor/vite.config.ts
node tools/editor/smoke.mjs
```

The first command launches the editor. Run the others separately. The smoke check needs Playwright Chromium. Add ?webgl to force the WebGL backend.

The viewport uses Fresnel GamePipeline with the phone quality preset. The host panel controls its dimensions through ResizeObserver and autoResize set to false. Desktop browser recommended.

## Build a scene

1. Add a box or import a self-contained GLB. The default scene and materials are preserved. Choose its thumbnail to place another instance. Models with external resources or optional compression decoders are unsupported. Animation clips are catalogued without playback. Use localhost or HTTPS for UUID support.
2. Click a row or object. Hold Shift, Ctrl or Command to toggle additional selections. Group, duplicate, delete and reparent operate on selected subtrees. The inspector and gizmo edit the active object. Group first to transform several together.
3. Rename through Object name. Drag a row onto another row, choose Parent or use To root. These operations preserve world transforms. Parenting that requires shear is rejected. Undo restores deleted subtrees.
4. Drag to orbit and scroll to zoom. W, E and R choose move, rotate and scale. F frames the selection. Snap uses 0.25 world units, 15 degrees and 0.1 scale increments. Escape cancels a drag. Numeric values in the inspector are local to the parent.
5. Choose point, directional or spot and add a light. Edit its tint and intensity. Directional and spot lights aim down local Y. The editor also supplies fixed working lights.
6. Add a box collider to a box or model. Its size and offset are local. The amber outline shows the actual world-axis-aligned bounds used by CollisionWorld, including the effect of rotation and parent transforms.

## Preview and persistence

Raise an object above a different static collider and start Gravity preview. Each movable root drops at 60 fixed ticks per second. A downward ray through the center of its bounding box selects the support height. Roots containing any collider or light stay fixed. This preview does not resolve moving-body contacts, edge overlap or lateral motion. Pause, single-step or stop. Stopping restores authored transforms. Saving during preview exports the authored state.

An edit schedules an IndexedDB autosave after 400 ms. Wait for Autosaved locally before closing. Restore autosave reads the latest local draft, including referenced GLBs, into a fresh undo history. There is one slot per browser origin, shared by tabs. Reopen the same host and port. Browser storage can be cleared or unavailable.

Export JSON before replacing a project or making an independent backup. Referenced GLBs are base64 encoded once per asset ID, adding roughly one third to binary size. Undo snapshots reference the model catalog. Unused imports stay in memory until another project opens. Legacy box scenes still load. Use the current editor for new component fields.
