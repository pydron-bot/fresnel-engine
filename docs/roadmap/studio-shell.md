# Studio workspace

[Using Studio by keyboard](studio-keyboard.md) · [Make your first game](studio-first-game.md) · [Publish a game](studio-publishing.md) · [Write an extension](studio-extensions.md)

Start the showcase with `npm run dev` and open `/studio/home.html`. Make a project and choose **Edit in Studio**, or choose **Edit** beside a saved project. The project name opens file management, export, recovery and conflict resolution. The Fresnel mark goes home.

The **＋** beside the document picker also opens [Fleet workshop and component scenes](components.md#try-the-fleet-in-studio) and the [HUD and menu designer](studio-ui.md).

For motion graphs, a walking character and model replacement, try [Park walk](studio-motion.md).

For a TypeScript component with inspector fields, a key pickup and an editable gate prefab, try [Key walk](studio-behaviors.md).

For patrols, static cover and a live view of what each guard knows, try [Night watch](studio-guards.md#slip-past-the-watch).

## Turn a cottage on a phone

1. Select the cottage in **Tree**. In **Inspect**, tap **Half**. The camera keeps its viewing direction and fits the selection in the space above the panel.
2. Touch **Y** under **Rotation · degrees**. Tap **Strip** or swipe the panel header down a step. Check for **Rotation Y** beside the height buttons.
3. Drag the number or its Y label sideways. Dragging right 90 screen pixels turns the cottage 30°. Watch the roof as you drag. Release to save one change. **Undo** brings it back. You can still tap the number and type.
4. Swipe up or tap **Full** for the whole list. Full uses the editing area, so choose Half or Strip to see the scene. The height stays on this browser when storage is available. It is independent of the project file.

| Touch viewport | Half | During a turn |
| --- | --- | --- |
| 390 × 844 | [Half](../proof/j383/390-half.jpg) | [Strip](../proof/j385/390-turn.jpg) |
| 844 × 390 | [Half](../proof/j383/844-half.jpg) | [Strip](../proof/j385/844-turn.jpg) |
| 360 × 640 | [Half](../proof/j383/360-half.jpg) | [Strip](../proof/j385/360-turn.jpg) |

Run `node scripts/studio-inspector.mjs` to create a cottage, try all three heights and check live rotation, cancellation, undo and reload in touch Chromium. Position, rotation and scale preview directly on the selected scene object. Other number fields update their value while dragging and commit on release. In landscape the half-height view is small. The turquoise outline turns with one object. It fits visible geometry in the object’s own axes, with six centimetres of clearance on each side even when scaled. A group of selected objects uses one box aligned with the world.

## Try the handling loop

1. From an empty project choose **Create test track**. The plus beside the document picker offers the same track, a blank scene and a nine-tile world.
2. Drag the orange car. With the canvas focused, the arrow keys move it 25 cm at a time. **Frame** or F brings the selection back into view.
3. On a phone open **Inspect**. Drag the word **Grip** sideways, or enter a number from 0.75 through 1.3. Change the preset to try a different vehicle’s handling with the same art.
4. Choose **Play** or press F5. Use the directional pad or WASD, with Space for the handbrake. **Test turn** drives a repeatable bend for 96 simulation ticks. The readout and console show the finish coordinates. **Reset** returns to manual control.
5. **Stop** or Escape returns to the untouched edit view. Undo grip and movement in turn. Play the bend again. Compare the lateral distance from the starting X coordinate. Redo still works after reloading.

The track uses the original Curbside sports body, exported by `scripts/blender/studio_rally.py`. Its GLB is saved with the project. A vehicle’s optional `drive` field holds a preset ID and grip on a root node. The workspace runs the engine’s arcade vehicle step at 60 Hz. This is a handling preview on an open course. Traffic, collision response against props and races belong to the game. A scene with no driver opens in walking mode. **Probe** draws the classic collision inspector. In tiled worlds the walking runtime streams scenery around the player. A driver stays mounted as the terrain streams past.

## Edit a project

- [Build a HUD and settings menu](studio-ui.md). Clear selection to attach an interface to scene or world Play.
- Search with Ctrl or Command + F. Type a name or kind, such as `light`, `person` or `decal`. Selecting a world decal brings its tile into view. Choose **Edit** to change the mark.
- Choose **Select several** or use Shift, Ctrl or Command while selecting. Move roots together, change sibling order with **Earlier** and **Later**, duplicate with Ctrl or Command + D, or press Delete to review the affected subtree. The confirmation counts nested objects and model links.
- Use **Copy** and **Paste** (Ctrl or Command + C and V) in the same scene or world. The clipboard and selection history live in this tab. Undo and redo recall the selected objects for up to 128 recent changes.
- Choose **Import GLB here** from the object menu or drop one GLB on the viewport. One Undo removes both the placement and its import. To store a model for later, import it in Assets. When adding objects, Studio clears a filter that hides the new row and closes the phone drawer. The view reframes if the selection falls outside the picture or is too small. It does not check for a wall between you and the object.
- Drag an axis label to scrub a value, or type it. Positions are local to the parent. Rotation uses degrees. Shared surface edits affect every use of the preset. Select **Clear selection** to pick a scene score.
- Drop GLB models, WAV recordings or a file exported by a specialist editor, or choose **Import** in Assets. Select a thumbnail to place a model, replace its file or see where it is used. Follow a use to the object. Replace a damaged file to repair all its uses. The project start and referenced files cannot be removed here while in use.
- Choose a saved Curbside map, TETHER arena, Director campaign or Music score in the document picker. Save in the specialist editor and choose **‹ Studio**. Studio syncs the saved document on return. If the editor already has unrelated work, manage that work from the project page first.
- Use Ctrl or Command + Z to undo, Shift with it to redo. Each completed edit saves through the project store. A specialist editor’s saved changes arrive as a project history step on return. Undo inside an active text field belongs to that field.
- On a phone the lower tabs open drawers. In landscape they move to the side. Close the drawer with its close button, the same tab or Escape.

## Check locally

Run `npm run test:studio-shell` from the repository root. It serves the source page, uses Chromium with both software graphics backends and checks a desktop and a touch phone. Run `npm run test:studio-shell-files` to check world movement, streamed Play, Music and cross-document undo. Set `ROADMAP_SHOTS` to a directory to save images. These checks say nothing about performance on a physical phone.
