# The renderer

Open the starter. Its badge shows the backend actually drawing. Try the same address with `?backend=webgl` to compare the WebGL 2 path. Device type alone cannot tell you which path ran.

## From the scene to the canvas

`GamePipeline.create` starts three's `WebGPURenderer`. It negotiates limits with the adapter. On a failed WebGPU start it can retry with WebGL 2. The same node graph produces WGSL or GLSL. A material that requires a compute pass needs its own fallback. Test both paths.

Here `scene` and `camera` come from your game. This sets up one renderer and draws one frame. A game keeps the pipeline and calls `render` from [the frame loop](frame.md).

```ts with=scene
import { GamePipeline } from 'fresnel-engine/webgpu';

const game = await GamePipeline.create(scene, camera, {
  onFatal: message => console.error(message),
});
document.body.append(game.renderer.domElement);
game.resize();
console.log(game.backendName, game.tier);
game.render(1 / 60);
```

## Where a second draw comes from

A pass for normals lets ambient occlusion and reflections read surface shape. When the effect needs only depth, mobile bandwidth mode can reuse the scene depth. A separate shadow camera, a water reflection and transparent layers can each add work. Compare the same view with one feature disabled. See [quality settings](../reference/quality.md).

Node materials can take shader features such as cloud shadows. A classic material can draw without using those features. Keep the number of sampled textures and vertex buffers within the actual device limits. Pack masks into channels or combine attributes if a new feature exceeds them. [Rendering modules](../WEBGPU_MODULES.md) lists the lower-level operations.

## If the device disappears

Losing a running device is different from failing to start. Keep the simulation and the latest checkpoint independent of GPU resources. Stop rendering on loss. `RendererRecovery` can wait until the tab is visible, try once, then offer a player-controlled retry. Recreate targets, materials and the scene on the replacement device. Test by restoring a saved game after leaving the tab.
