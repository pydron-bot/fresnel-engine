# Fresnel editor prototype

From the repository root after npm ci, run the following commands.

```bash
npx vite --config tools/editor/vite.config.ts
npx tsc -p tools/editor
npx vite build --config tools/editor/vite.config.ts
node tools/editor/smoke.mjs
```

The first command launches the editor. Run the others separately. The smoke check needs Playwright Chromium. Add ?webgl to force the WebGL backend.

Select a box in the list or viewport. Orbit by dragging and zoom by scrolling. Edit local position, scale, color, roughness or metalness. Export JSON before closing or opening another file. Changes live in memory. Undo and redo cover authored edits in the current document.

Raise a box, start Gravity preview, then pause, step or stop. This is a fixed 60 Hz floor-drop test of root groups with no collisions between groups. Stop restores the authored transforms. Export always reads the authored scene. GLB inspection reports metadata only. The version 1 scene format currently contains boxes only and is experimental.
