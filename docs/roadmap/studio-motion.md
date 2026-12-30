# Walk to a bench in Studio

[Workspace](studio-shell.md) · [Component scenes and prefabs](components.md) · [Animation API](animation.md) · [Model import API](model-import.md) · [Publishing](studio-publishing.md) · [Two-axis blends and game rigs](studio-animation-graph.md)

## Make and play a scene

1. Start the showcase with `npm run dev` and open `/studio/home.html`. Choose **New project**, name it, use the empty template, then **Create** and **Edit in Studio**.
2. Choose **＋** beside the document picker, then **Park walk**. This adds an editable component scene, a character, a motion graph, a bench model, its setup and a bench prefab. The placed bench has its own position override. If the project already has a starting scene, keep it or use **Start the game here** on Park walk in the project file list.
3. Choose **Play**. With the viewport focused, walk with W, turn with A and D, back up with S or run with left Shift and W. Touch the arrows on a phone. Use **Walk to seat** or E. The character walks to the nearest seat, turns and sits. Choose **Get up** to stand, then **Stop** to edit again.
4. Select **Walk and sit** in the document picker. Under **Transitions** change the first fade to 0.32 seconds. Pause the preview and move the time slider with a finger, mouse or arrow keys. Orbit by dragging the character view. The readout shows the state and how much each clip contributes. Save, then reopen to check the value.
5. Open the project by its name and choose **Publish game**, then **Single file**. Open the downloaded HTML in a browser and press Start. On a phone that only previews files, host the game and open the link in the browser.

## Replace the bench

Use [the wider bench](../../examples/public/studio-samples/park-bench-wide.glb) or change [the original GLB](../../examples/public/studio-samples/park-bench.glb) in a modeller. Export a self-contained GLB. In Blender, give parts a stable custom property called `fresnel_id` and export custom properties. Both samples come from [this Blender script](../../scripts/blender/studio_bench.py).

1. Open **Assets**. Select **Park bench** and choose **Parts and points**. The part named Middle has a pivot, a damage group and a point named `seat`. The point sits 0.022 metres above the plank's origin. Try a different damage group or material colour and **Save setup**.
2. Drop the wider GLB onto **Park bench**. For touch or keyboard, select that asset and choose **Replace file**. The project file list also offers **Replace the file**.
3. Compare the two previews and local coordinates. Open **All changes** for the full list on a large model. The wider seat has armrests. Its middle plank was renamed and its origin moved 0.15 m to the right. The matching key keeps the part identity. A local seat X of −0.15 m now puts the character at the same world position. Inspect any estimated positions.
4. If two parts could carry the same settings, select the right successor or **Keep settings for later**. The latter keeps the settings on the absent part for a later reimport. Cancel leaves the original untouched. **Replace model** applies the reviewed file and settings together. A single project Undo restores both. If another tab has changed the model, review its new version first.
5. Play again and sit down. The scene, prefab, placement override and graph still refer to the same items. Publish again to get a game with the wider bench. An earlier exported game keeps its original model.

## Author another character

- Use **＋ → Motion graph** for a separate editable graph. Start from the supplied walk and sit states. **States** sets the starting state, clip or one-number blend. Give each blend stop a distinct, increasing value. **At end** follows a clip that finishes, such as Sit down.
- **Transitions** tests a switch or number and blends into a destination over the chosen fade. **Preview** isolates one outgoing link and changes its condition at half a second. **Test first** changes game priority. The game evaluates the actual links in order. Unreachable states produce a warning. Repair missing clips or invalid blends before saving.
- **Layers** can add a weighted or additive pose to a bone and its descendants. For example, put IdleFold on the upper body while the legs walk. **Parameters** sets numeric and switch defaults. In Play the character controls `speed` in metres per second and changes `seated` when using a seat. Keep those names and the seat transitions for the bench interaction.
- **Import clip** accepts a GLB with animation or BVH. Choose an action if prompted. The importer maps named humanoid joints onto the Studio character and stores the fitted tracks in the graph. Keep clips under two minutes and use a rig with recognisable hips and thighs. The source file is unnecessary at runtime. Check reach and foot placement in the preview after transfer.
- Use Tab, Enter, Space, the arrow keys and the native field controls. **Undo** inside the graph restores an earlier draft edit. Save puts the graph into project history as one change. Close discards the unsaved draft.
- In a **Component scene**, add an **Empty entity**, then add **Character** in the inspector and select the saved graph. On a separate entity add **Model**, select its GLB and enable **Seat**. Use **Parts and points** on its model to add a point named exactly `seat` at the centre of the sitting surface. Local +Z faces out of the seat. Leave room in front. The standard seat is 0.47 m high. Use **Park path** on the character for the lawn and path.

The first character in the scene takes input. It stops at the edge of a 40 metre scene and at a closed gate with **Block walking**. Other objects do not block it. The automatic approach follows a straight line on level ground. Use an unobstructed approach and a stationary seat. The character uses Studio’s humanoid rig and the supplied seat timing. Importing a clip changes the motion on that rig. Other body shapes, custom controllers and paths around obstacles need game code.

## Verify a build

Use **Export** to download the project ZIP and **Publish game → Single file** to get the browser build without making any edits in between. Run the same release of the CLI on that ZIP.

```sh
npm run build
node dist/cli.mjs export Park.fresnel.zip --preset single --out park-cli.html
cmp park-cli.html park-studio.html
```

Use the filenames you downloaded. The comparison is for one project snapshot. Separate projects have different IDs. The motion player is bundled only when the scene needs it.

```sh
npm test -- tests/studioMotion.test.ts
npm run test:studio-motion
npm run build:site
node scripts/studio-motion-smoke.mjs --preview
```

The browser check uses desktop and touch Chromium, edits and reopens the graph, sits in Play, swaps the bench, compares browser and CLI output byte for byte and plays the standalone game. Set `ROADMAP_SHOTS` to a directory for screenshots. A phone-sized viewport exercises touch and layout. Confirm performance separately on hardware.
