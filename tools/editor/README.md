# Fresnel Studio

Run `npm run studio` for the standalone tool, or choose **Open Studio** on the showcase. For the walkthrough and sample project, see the [developer guide](../../docs/roadmap/README.md).

## Towns

In Worlds, choose Harbour town, Dockside or New town. [Draw streets and lots](../../docs/roadmap/studio-towns-2.md), then [walk, drive and export a web game](../../docs/roadmap/studio-town-play.md).

## Director

Open [Director](https://deeek.org/fresnel-engine/studio/director.html) from the showcase or run `npm run dev` and select **Direct a mission**. This workspace uses the showcase's seven Curbside maps and game build. The [Director guide](../../docs/roadmap/director.md) walks through a playable campaign, branching dialogue, cinematics, sound, checkpoints and publishing.

## Music

Open **Scene → Music → Open music editor** to write a score or edit an Exo Genesis mood. Use **Attach draft** to copy the current track into the scene, then **Play** to listen. The [music guide](../../docs/roadmap/studio-music.md) covers touch controls, JSON files and playback in a game.

## Multi-tile worlds

Open `world.html` beside the classic editor (for example `http://localhost:5173/world.html?world=sample` under `npm run studio`), or follow **Classic Studio** back. The 3 × 3 sample shows painting across tile borders, dragging objects between tiles with stable IDs, undo across tiles, saving only changed tiles, recovery from an interrupted save and streamed Play. `?world=stress&n=16` opens a 256-tile world for load and memory measurements. Single-scene projects are unchanged; **World ⋯ → Import scene** turns one into tile 0,0 and **Export tile 0,0** turns it back. **World ⋯ → Export world** saves a whole world, unsaved edits and unloaded tiles included, as one `.fworld` file, and **Import world** reads it back as a new world. Two tabs never overwrite each other: the second to save is offered **Save a copy** or **Reload**. See the [worlds guide](../../docs/roadmap/studio-worlds.md).

Open [Vary copies](../../docs/roadmap/studio-copies.md) for the Stone garden sample, color controls and instancing measurements.

Worlds carry imported GLB models. `?world=models` opens *Windmill ridge*, where five objects share one Blender-made model. **Import GLB…** checks a file with the classic importer, stores it once under its SHA-256 and selects it; **Model** places it with a tap. Models load with the tiles that use them and are released when those tiles go, keep their IDs and transforms across borders and undo, block the player when **Solid** is ticked and loop their first clip in Play. A missing or damaged model shows a magenta box until the same GLB is imported again. World files embed each model once (archive version 2). See [Models in worlds](../../docs/roadmap/studio-worlds.md#models-in-worlds).

```bash
npx vitest run tests/studioWorlds.test.ts tests/studioWorldsStress.test.ts tests/studioWorldPortability.test.ts tests/studioWorldModels.test.ts
```

```bash
node tools/editor/world-smoke.mjs
```

```bash
npm run test:studio-portability
npm run test:studio-portability -- --webgpu
```

```bash
node tools/editor/world-models-smoke.mjs
node tools/editor/world-models-smoke.mjs --webgpu
```

## Shader graphs and action sequences

[Open Signals](https://deeek.org/fresnel-engine/studio/index.html?sample=signals) and press Play for the traffic light and opening gate. Stop and use Inspect → Shader or Actions to change the gate. The [Signals guide](../../docs/roadmap/studio20.md) covers typed connections, live color and scale previews, timed actions, validation, shared presets and runtime examples.

## Prefabs and Play rules

[Open the checkpoint](https://deeek.org/fresnel-engine/studio/index.html?sample=gate) and walk forward in Play to trigger the door and its signal. Stop, select **Door**, then edit **Play rule** in Inspect. Select **Checkpoint** to save its hierarchy as a portable prefab. The [Studio 8.2 guide](../../docs/roadmap/studio8.md) covers all four events, both actions and the browser tests.

## Edit Fresnel Bay

[Open the district](https://deeek.org/fresnel-engine/studio/index.html?sample=bay) or choose **Options → Edit in Studio** while exploring Bay. Search for `Beacon` in Scene, select a part, change its material, then choose **Save & explore Bay** in Scene. This opens the new district in the same browser. Choose **Options → Original district** to return to the built-in version. Export a project for a portable copy.

The editor shows authored objects. Bay adds water, weather, streamed trees, pedestrians and traffic when you return. Keep streets clear of obstacles because traffic follows a fixed circuit. See the [walkthrough](../../docs/roadmap/bay.md) for storage and testing details.

## Build and verify

For individual development and verification steps after `npm ci`, run these commands from the repository root.

```bash
npx vite --config tools/editor/vite.config.ts
npx tsc -p tools/editor
npx vite build --config tools/editor/vite.config.ts
node tools/editor/smoke.mjs
```

The first command launches the editor. Run the others separately. The smoke check needs Playwright Chromium. Add ?webgl to force the WebGL backend.

The viewport uses Fresnel GamePipeline with the phone quality preset. The host panel controls its dimensions through ResizeObserver and autoResize set to false. Use the quality menu to select Phone through Ultra. You can also append `?tier=high`. The menu changes the URL without replacing your project. On a narrow screen toggle Scene and Inspect for more room. Drag a desktop divider, double-click it to reset, or focus it and use the arrow keys. Ctrl or Command with Z, Shift+Z, D, S and O invokes Undo, Redo, Duplicate, Export and Open. Delete removes the selection. Text editing keeps its native shortcuts.

## Test the lab wall

Open [the wall in Studio](https://deeek.org/fresnel-engine/studio/index.html?sample=wall). Choose **Walk test · 1 s** in Scene for a paused inspection after 60 forward ticks. Orbit the view or toggle **Player view**. The cyan ring shows the player footprint. The line above it reaches the eye, where cyan markers indicate XZ contact corrections. Amber outlines show the collision bounds. **JSON** includes the player position and radius, corrections and ray. Switch the filter to inspect a subset. See the [walkthrough and contact API example](../../docs/roadmap/physics.md).

## Build a scene

1. Add a box or import a self-contained GLB. The default scene and materials are preserved. Choose its thumbnail to place another instance. Models with external resources or optional compression decoders are unsupported. Play mode loops the first embedded animation clip per model. Use localhost or HTTPS for WebGPU. Select a model for its static dimensions and triangle count. Export asset catalog downloads a JSON inventory with revision markers, bounds, clip names and dependency warnings.
2. Click a row or object. Hold Shift, Ctrl or Command to toggle additional selections. Group, duplicate, delete and reparent operate on selected subtrees. The inspector and gizmo edit the active object. Group first to transform several together.
3. Rename through Object name. Drag a row onto another row, choose Parent or use To root. These operations preserve world transforms. Parenting that requires shear is rejected. Undo restores deleted subtrees.
4. Drag to orbit and scroll to zoom. W, E and R choose move, rotate and scale. F frames the selection. Snap uses 0.25 world units, 15 degrees and 0.1 scale increments. Escape cancels a drag. Numeric values in the inspector are local to the parent.
5. Choose point, directional or spot and add a light. Edit its tint and intensity. Directional and spot lights aim down local Y. The editor also supplies fixed working lights.
6. Add a box collider to a box or model. Its size and offset are local. The amber outline shows the actual world-axis-aligned bounds used by CollisionWorld, including the effect of rotation and parent transforms. Choose **Edit collider handles** for **Offset** (W) and **Size** (R). Dragging leaves the mesh transform alone. The collider inherits the object rotation. Press F to frame the collider, or Escape to cancel a drag or finish editing.

## Shape the world

Choose a tool under World. The terrain covers a centered 40 × 40 m patch with 64 subdivisions per axis. Raise, lower, smooth, flatten or paint by dragging. Flatten samples the first point of each stroke. The radius slider is measured in meters. Paint sets vertex color. Release to record one undoable stroke. Escape or Finish returns to object editing. The default terrain height is −0.5 m.

Click or tap with Pine or Rock to plant a selectable prop. On a touch screen one finger sculpts and two move the camera; a second finger cancels what the first began. Set the arrival point with Player spawn. The arrow faces toward negative Z. Props keep their authored positions if you sculpt beneath them later. Add colliders separately to make them block movement.

## Play

Play builds an independent scene, camera, GameWorld and 60 Hz EngineLoop. Walk with WASD, run with left Shift, jump with Space and look around by dragging or using the left and right arrows. Pause, advance one tick with Step, then Resume or Stop. Escape also stops. The HUD shows simulation tick and player coordinates. Stop discards the runtime world. Export always reads authored data.

On touch screens, hold an arrow on the pad to walk and drag the viewport to look. Jump is below the arrows. Rain in Play changes lighting and fog for the preview only. Pause and click **Ray** to draw collider extents and query along the camera direction. Choose **All colliders**, **Scene selection** or **Ray hit only** to filter the outlines. The selection uses exact object IDs picked before Play. A selected group does not include descendants automatically. The ray always queries the entire collision world, so it may hit an object outside the selection.

**JSON** downloads the snapshot with the current tick, filter (`all`, `selected` or `hit`), matching shapes and the full ray result. A miss with the hit filter produces an empty shapes array. Step refreshes the overlay and keeps the filter. Resume or Stop removes the overlay and resets the filter to all colliders.

The player follows the rendered terrain triangles. Static collider footprints block lateral movement regardless of their vertical extent. Player position is limited to the patch. Roots with gravity enabled drop onto the ground or static supports sampled by a center ray. Roots containing a collider or light stay fixed. This experimental runtime does not simulate dynamic body-to-body contact or execute user scripts.

## Persistence

An edit schedules an IndexedDB autosave after 400 ms. Wait for **Autosaved locally** or **Copy saved · Review** before closing. **Restore autosave** opens the main draft and its referenced GLBs with a fresh undo history. If another tab changed the main draft, Studio saves your changes to a recovery copy. Use **Drafts** in the footer to restore, export, promote or delete copies. See [Studio recovery across tabs](../../docs/roadmap/studio-recovery.md) for a walkthrough, storage limits and test commands.

Export JSON before replacing a project or making an independent backup. Referenced GLBs are base64 encoded once per asset ID, adding roughly one third to binary size. Undo snapshots reference the model catalog. Unused imports stay in memory until another project opens. Legacy box scenes still load. Use the current editor for new component fields.

### Stream props in Play

Enable **Stream props** before starting Play. Walk to a standalone pine or rock and choose **Hide nearby** or press **H** to hide the nearest eligible prop within 4 m. Choose **Restore prop** or press **U** to restore the last hidden prop. Both controls require an unpaused session. Hidden IDs survive leaving and returning to a cell. Stop discards session edits. To retain visibility, choose **Save props** during Play, then **Load props** in a new streamed session with the same authored document. [Checkpoint format and examples](../../docs/roadmap/streaming.md). The HUD shows resident prop and cell counts.

Play batches instances in 6 m cells around the player. A 5 × 5 window requests nearby cells and one extra ring retains loaded cells to reduce churn. Each tick allows two starts, two mounts and two queued releases, with four loads in flight. These are cell counts, so a dense cell can still take longer to build.

This option streams rendering from an in-memory scene. Terrain, grouped objects, colliders, falling objects and imported models stay resident. The complete scene and simulation remain in memory.

## Project and capture controls

**New** starts an empty project. An asterisk on Export marks a difference from the last opened, restored or exported scene. Undo can clear it. Replacing a changed scene asks for confirmation. Autosave keeps a local recovery copy and leaves the marker alone. The browser reports the download request only, so check the file before discarding work.

For boxes and props, choose **Create shared preset** in Material. Select its name on another object to link color, metalness and roughness. Choose **Independent** to keep a local copy before editing. The preset lives on its members and disappears when its last member detaches. Use Color pattern and Roughness pattern for generated textures. Export preset and Import preset move a validated material between projects. See the [preset format](../../docs/roadmap/studio-materials.md).

Click the CPU readout in the footer to download the latest 600 frames of update and render submission times in milliseconds. Entering Play, pausing, stopping or resizing starts a new window at the next frame. The file includes browser identification, backend and resolution. Set VITE_ENGINE_REVISION when launching Vite to include a revision. No frames are discarded for warm-up. Add `?timings` at launch to request GPU timestamps. The file reports smoothed GPU milliseconds separately, or null when no timing is available. Draw calls, triangles and renderer resource counts accompany each capture.

## Renderer verification

The footer reports the active backend. Both checks draw in software and need no display. `FRESNEL_GPU=1` puts them on the machine's own Vulkan driver, in a window (under `xvfb-run -a` on Linux without a desktop). Both fail on browser console errors, including pipeline compilation failures.

```bash
node tools/editor/smoke.mjs
node tools/editor/smoke.mjs --webgpu
```

The first forces WebGL 2. The second uses automatic selection and requires WebGPU, with a non-fallback adapter when it runs on the real driver. Set EDITOR_SCREENSHOT to a PNG path to capture the authored terrain checkpoint.
