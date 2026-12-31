# Add Fresnel to a three.js game

Open the before and after example. Start with the same viewpoint on both sides. Look at the edges of the objects and the colour of the shadows.

## Change the owner of the canvas

Keep one copy of three. The tested version is `0.188.0`. [Get the engine](../start/get-the-engine.md) shows the installation. Stop the old render loop and remove its canvas before you hand the scene over. Release the old renderer and targets. Keep the camera, controls, meshes and mixers that your game still uses.

Here `scene` and `camera` are your existing scene and perspective camera. Connect your controls to the new canvas.

```ts with=scene
import { GamePipeline } from 'fresnel-engine/webgpu';

const game = await GamePipeline.create(scene, camera);
const canvas = game.renderer.domElement;
document.body.append(canvas);

function resize() {
  const w = innerWidth;
  const h = Math.max(innerHeight, 1);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  game.resize(w, h);
}
resize();
window.addEventListener('resize', resize);
```

## Check one frame at a time

Update the controls and mixers once, then call `game.render(dt)` with elapsed seconds where you previously drew the scene. Remove a second tone mapping pass before judging exposures. If your canvas occupies one panel, use the panel's dimensions and a `ResizeObserver`.

Try resizing during motion. A stretched circle points to the camera aspect. Two canvases or two updates per frame point to a leftover render loop. Unbind the resize handler when leaving the game.

## Cost and limits

Compare frame time before enabling the sky or post effects. A custom GLSL shader or a pass that needs the old renderer's internal targets needs a port. [Coming from three.js](../start/from-three.md) shows the full worked example.
