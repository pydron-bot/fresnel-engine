# Try a motion on two characters

[Studio](studio-shell.md) · [Park walk, seats and importing clips](studio-motion.md) · [Animation](animation.md)

## A ten-minute exercise

1. Run `npm run dev`. Open `/studio/home.html`, create an empty project and choose **Edit in Studio**. Use **＋** beside the document picker to add **Park walk**. Open **Walk and sit** from that picker.
2. **Body** starts in **Stride**. The arrows on its state cards show where each state goes. In **States**, the original **Blend** uses a single number, speed. Set **Motion** to **Blend 2D**. If there is only one number, Studio adds **energy** for you.
3. Drag the green ring between the numbered samples. Try arrow keys, or hold Shift for bigger steps. The lower corners mix Idle with Walk. Move up toward Cheer and Run. Pause, drag the time slider and orbit the model. The readout shows the live clip weights. To move a sample, edit its X and Y fields beside its clip. Each point needs a distinct location.
4. In the character picker above the preview choose **Curbside**. Try the upper left corner. Check the raised hands and the bend at the elbow. Change **Clip 3** to Hail. Press **Undo** to go back to Cheer.
5. Open **Layers** and choose **＋ Layer**. Leave **Root bone** on chest for an upper-body mask. Try weight 0.5. In **States**, change Relax to Hail. Choose Body again. Check what moves above the waist while the legs walk. Undo the layer edits if you want to see the original sitting action.
6. Under **Transitions**, preview Stride → Lower. Choose a fade of 0.32 s and scrub across the half-second mark. In **Parameters**, set energy to 0.25. **Save**, reopen and verify the setting. Choose **Play** in Park walk and walk toward the bench.

The pad auditions a point in the current state and skips smoothing. It never changes starting parameters or records pointer moves as undo steps. Transition previews and gameplay still use the engine's normal blend response. Park walk drives speed and seated. Other numbers keep their starting values unless the game sets them. Changing between motion types starts a new set of samples. Use Undo to get the old ones back.

[Curbside on desktop](studio-proof/motion-desktop-curbside.png) · [Ella on a touch viewport](studio-proof/motion-phone-ella.png)

## Preview Ella locally

With dependencies installed in both checkouts, run this from Fresnel against a trusted Mơ checkout. Choose a new output filename.

```sh
node scripts/studio-ella-preview.mjs /path/to/mo-game /tmp/ella.glb
```

Select **Ella · GLB…** and open that file. Studio copies the shared joint rotations and scales hip movement to the shorter rig. The local file contains the original skinned hoodie and portrait. The chest print, ink, moving hair, cloth simulation and camera-dependent facial corrections are omitted. Curbside uses the game's player GLB and joint blending with simple materials. These are pose references in the editor only. Neither model becomes part of the project or the published game. Check hand contact and seated foot placement in the target game, especially for characters with different proportions.

## Use a saved graph in code

```ts
import { AnimationStateMachine } from 'fresnel-engine';

// model is a Three.js Object3D. library is an AnimLibrary with the graph's named clips.
// graph is the checked motion document with its params and layers.
const player = AnimationStateMachine.fromGraph(model, library, graph);
player.animator.set('energy', 0.6);
player.update(1 / 60);
```

The factory binds once and writes the layered Animator pose each tick. For ground travel and foot IK, use the returned animator and bones with AnimCharacter as in [Studio's actor](../../examples/studio/motion/actor.ts). Only one driver should advance the clock. The existing mixer constructor and event callbacks remain available for plain clip players. Graphs use Animator events. Prepare imported tracks in the library before binding. A graph alone does not contain the built-in motion library.

## Verify

```sh
npx vitest run tests/studioMotion.test.ts tests/studioBlend.test.ts
ELLA_GLB=/tmp/ella.glb ROADMAP_SHOTS=/tmp/poses node scripts/studio-motion-smoke.mjs --graph-only
```

For the complete Park walk check run `node scripts/build-studio-cli.mjs` first and omit the flag. Without ELLA_GLB, the smoke runs with Studio and Curbside only.
