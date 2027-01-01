# Dress a person in Studio

1. In a scene, import a GLB with the Fresnel humanoid skeleton in **Assets**. Try [the dock worker](../../../examples/public/assets/visitors/dock-worker.glb). Tap **Place in scene**, or add a guard and choose the worker under **Guard figure**.
2. Select that one person, open **Inspect → Dress** and tap a place. Pick a project model under **Accessory**, or tap **Import GLB…**. On a computer you can drop a GLB directly onto a place. An underline marks a used place.
3. On the crown, try moving Y up by 0.08 m, turning Z by 15° and setting the scale to 1.2. **Reset fit** restores the original placement. **Take off** clears this place. The model stays in Assets and can be used again.
4. Choose **Left hand** or **Right hand**. Try **Relaxed**, **Open**, **Hold**, **Fist**, **Pinch** and **Point**. You can also pose an empty hand. Finger motion needs a model with finger bones and Fresnel hand metadata. Hold uses the handle thickness, defaulting to 3 cm.
5. Use undo and redo on individual edits. Let the project finish saving, reload, then use **Play** or **Files · Publish → Publish game → Single file**. The outfit travels with the person. Two places using the same project asset share the bytes in the download.

The seven other places are crown, eyes, neck, back, left hip, belt and right hip. A prop follows its bone. Model a held prop with its origin at the grip, handle along Y and front toward +Z. The optional [fit metadata](../../../src/kits/characters/dress.ts) describes band width, depth, handle thickness and whether the object hangs vertically. Fit adjustments act inside that attachment.

Dress is for individual scene models and guards with a compatible figure. Tiled worlds, component templates and skinned garments that deform with the body are outside this panel. Switching back to the built-in guard removes its outfit in the same undo step.

## Check it

These 390 × 844 touch views use bright test cylinders so the two attachments are easy to spot. Chromium used software WebGPU. This checks the interface and the saved game without measuring phone performance.

![Choose an attachment](places.jpg) ![Pose the hand](hand.jpg)

![Adjust the crown](fit.jpg) ![Open the single file offline](offline.jpg)

Run from the repository root with the project dependencies and Chromium installed.

```sh
npx vitest run tests/studioDress.test.ts tests/studioFigures.test.ts
node scripts/studio-dress-smoke.mjs examples/public/assets/visitors/dock-worker.glb
node scripts/studio-dress-smoke.mjs examples/public/assets/visitors/dock-worker.glb --plain
```

The first browser run drops a GLB on a guard. The second uses the touch file picker on a directly placed model. Both check the fit after undo and redo, the bytes and hand pose in the published file, and two separate green regions in an offline frame.
