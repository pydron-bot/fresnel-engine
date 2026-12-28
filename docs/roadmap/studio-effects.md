# A campfire in Studio

Start in **Edit in Studio**. Choose **New → Blank scene**, then **Add object → Box**. Select the box and open **Effects designer** in the inspector. On a phone the inspector is the **Inspect** tab.

## Try a different fire

1. Watch the live fire. The count in the corner is the particle limit and number of particle draws for this device tier. The light and the stones around the preview are separate.
2. Choose **Flame tongues**. In **Size over life**, drag the middle point up for a larger flame, then to the right so it peaks later. The ends stay at birth and death. One **Undo** takes back the entire drag.
3. In **Color over life**, drag an inner stop sideways, then tap the color chip to set its color. The designer preserves brightness above white when changing the tint. The keyboard arrows move a focused point too.
4. Tap **Wind** to turn that behavior off or back on. Choose another emitter to change the smoke or sparks separately. **Roll dice** changes the size and colors of the selected emitter. **Undo** restores both.
5. Choose **Attach & save** to store a copy on the object. Press **Play**. The fire starts half a local unit above the object's origin and follows it. **Stop** returns to the editor. Select the object and choose **Edit campfire** to adjust it or **Remove** to detach it.

On a short screen, scroll the controls for **Save file** and **Open file**. Saving a file downloads a standard [fresnel-effect v1](effects-format.md) JSON file. Open it in the designer on another object, then attach it. A file on disk and an attached copy are independent. **Cancel** leaves the object as it was.

## Limits of this first step

The editor accepts the Campfire preset and edits made with these controls. The preset fixes the emitter list, forces, particle limits and key counts. Imported data outside that set is refused. Other presets, new emitters, rule triggers and story cues are outside this first step.

Preview and Studio Play use the shared CPU simulation with instanced rendering on WebGPU or WebGL 2. The editor updates the curves and behavior flags on the running simulation. Playback follows loaded objects, choosing nearby fires within the tier's draw limit. The feature is for ordinary scene and world objects in Studio. It does not add effects to the standalone player or component entities.
