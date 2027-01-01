# Effects designer in Studio

Start in **Edit in Studio**. Choose **New → Blank scene**, then **Add object → Box**. Select the box and open **Effects designer** in the inspector. On a phone the inspector is the **Inspect** tab.

## Choose a starting effect

Use the menu in the top left to switch between Campfire, Waterfall Mist, Fireworks, Portal, Grinder Sparks, Fireflies, Dust in a Sunbeam, Falling Leaves, Confetti, Steam from a Grate, Healing Spell and Drone Word Swarm. Switching loads a fresh copy. Choose **Undo** to recover the previous effect with your edits.

Try **Day**, **Night** and **Rain** above the preview. These change the lighting, sky and ground. Rain also adds falling streaks. These conditions affect the preview alone. They do not change the world or the effect file.

## Try a different fire

1. Watch the live fire. The count in the corner is the particle limit and number of particle draws for this device tier. The light and the stones around the preview are separate.
2. Choose **Flame tongues**. In **Size over life**, drag the middle point up for a larger flame, then to the right so it peaks later. The ends stay at birth and death. One **Undo** takes back the entire drag.
3. In **Color over life**, drag an inner stop sideways, then tap the color chip to set its color. The designer preserves brightness above white when changing the tint. The keyboard arrows move a focused point too.
4. Tap **Wind** to turn that behavior off or back on. Choose another emitter to change the smoke or sparks separately. **Roll dice** changes the size and colors of the selected emitter. **Undo** restores both.
5. Choose **Attach & save** to store a copy on the object. Press **Play**. The fire starts half a local unit above the object's origin and follows it. **Stop** returns to the editor. Select the object and choose **Edit campfire** to adjust it or **Remove** to detach it.

Try **+ Size** to split the longest gap between size points. The new point starts on the curve. Drag it down to make the flame shrink briefly before it flares. **+ Color** works the same way on the gradient. Select an interior point and use **− Size** or **− Color** to remove it. Each track holds two to eight points, including birth and death. Each addition and removal has its own undo step.

On a short screen, scroll the controls for **Save file** and **Open file**. Saving a file downloads a standard [fresnel-effect v1](effects-format.md) JSON file. Open it in the designer on another object, then attach it. A file on disk and an attached copy are independent. **Cancel** leaves the object as it was.

## Trigger an effect on a world object

1. Choose **New → Trail valley**, search for **Marker post** and select it. Set **Position X** to 0 and **Position Y** to 0.85. Leave **Position Z** at 2. This puts the post four metres ahead of the player.
2. In **Effects designer**, choose **Grinder Sparks** and **Attach & save**. Open **Inspect** again on a phone.
3. Set **Start effect** to **When near** and **Radius (m)** to 2.5. Press **Play** and walk forward. Sparks appear as you cross the radius and stop when you back out. This uses horizontal distance from the player or vehicle to the object's origin.
4. Stop and change **Start effect** to **When hit**. Set **Duration (s)** to 1.5. In Play, tap the post or click it. The next hit restarts the effect. Walk into the post to trigger it again. Standing against it counts as one hit.
5. Choose **Always** for continuous playback while the object is loaded and visible. Existing attachments start this way. Removing an effect also clears its rule.

A tap needs a visible mesh. Walking into a solid object uses the same horizontal collision footprint as movement. Select **Add collider** if you want a plain box to respond to walking into it. Vehicle impacts and projectiles have no hit events in this editor. Each object stores its own rule alongside the effect. You can reuse a JSON file on several objects with different rules.

## Playback and limits

The designer accepts the shipped starters, the original Campfire and edits made with these controls. Each starter fixes the emitter list, forces and particle limits. Older Studio versions that require the original point count may refuse an edited file. Imported data outside that set is refused. You cannot add emitters or trigger effects with story cues here.

Preview and Studio Play use the shared CPU simulation with instanced rendering on WebGPU or WebGL 2. Curves and behavior flags update on the running simulation. Play checks distance to the camera to give nearer eligible effects priority within the tier's particle, draw and estimated time limits. Unloading a tile releases its effects and clears any hit timers. This feature applies to ordinary Studio scene and world objects. Standalone game exports and component entities do not play these attachments.

Run `node scripts/studio-effects-smoke.mjs` for the desktop and touch walkthrough. Add `--webgl` to force the fallback or `--preview` after `npm run build:site` to check the built site.
