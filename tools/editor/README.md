# Fresnel editor prototype

From the repository root after npm ci, run the following commands.

```bash
npx vite --config tools/editor/vite.config.ts
npx tsc -p tools/editor
npx vite build --config tools/editor/vite.config.ts
node tools/editor/smoke.mjs
```

The first command launches the editor. Run the others separately. The smoke check needs Playwright Chromium. Add ?webgl to force the WebGL backend.

Select a box or model from the list or viewport. Orbit by dragging and zoom by scrolling. Use W, E and R for move, rotate and scale. Press F to frame the selection. Drag the handle at the object's origin or enter local coordinates in the inspector. Escape cancels a drag. One drag makes one undo entry. Duplicate selection copies the subtree with independent transforms.

Import a self-contained GLB with embedded binary buffers and images. The editor displays its default scene and retains its original materials. Box color, roughness and metalness remain editable. Imported animation clips are catalogued but there is no playback yet. External resources and models requiring optional compression decoders are unsupported. Serve on localhost or HTTPS for browser UUID support.

Export JSON before opening another file or closing the tab. Changes live in memory. Projects embed referenced GLBs as base64 once per asset ID, including shared duplicates. This increases file size by approximately one third. Unreferenced models stay available for undo until a different project is opened. Box-only saves retain their original version 1 format.

Raise an object, start Gravity preview, then pause, step or stop. This is a fixed 60 Hz floor-drop test of root groups with no collisions between groups. Stop restores the authored transforms. Export always reads the authored scene.
