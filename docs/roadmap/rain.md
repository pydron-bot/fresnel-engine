# Wet surfaces and Render Lab

[Open the quay after rain](https://deeek.org/fresnel-engine/bay/index.html?stop=reflections). Tap **Wet film** or **Original** to switch the materials at the same viewpoint. Look towards the lamp reflections and drag the **Rain** and **Time** sliders in Options. The **Wet surface detail** switch also works during a tour. Regular launches keep their existing cost until you opt in.

## Which parts of Render Lab are shared?

The [Render Lab example](../../examples/render-lab/main.ts) and [GamePipeline](../../src/webgpu/game/gamePipeline.ts) share the renderer, presets, shader features and post-processing graph. Bay uses the engine atmosphere, separate coastal water and cloud shaders, and vivid grading. Phone uses FXAA and skips ambient occlusion and screen-space reflections. High enables ambient occlusion and SMAA. Scene systems such as probe GI require inputs from the host. The car, cloth, advanced material and character studies live in [exhibits](../../examples/render-lab/exhibits). See the [module guide](../WEBGPU_MODULES.md).

## Apply a rain film

Use a standard node material under WebGPURenderer on WebGPU or WebGL 2. The world must have Y up and coordinates in metres. The feature applies to upward-facing surfaces. Lamp coordinates are fixed at creation, with up to four lights. The sky and lamp highlights are analytic approximations. Objects outside the light list do not appear in the reflection.

```ts
import { MeshStandardNodeMaterial, Vector3 } from 'three/webgpu';
import { fx, wetGround } from 'fresnel-engine/webgpu';

const paving = new MeshStandardNodeMaterial({ color: 0x928271 });
const film = wetGround({ lamps: [new Vector3(10, 4, -8)], ripples: 1 });
fx(paving).add(film.feature);
film.update(12.5, 0.65, 0.2); // elapsed seconds, rain and daylight in [0, 1]
// On teardown, if the material is being reused
fx(paving).remove(film.feature.id);
```

Update once per frame. The feature can be shared across materials. Select zero for still water, one for the Phone and Low treatment within 10 metres, or two for the full Render Lab raindrop pattern fading at 20 metres. Changing weather updates uniforms. Bay creates alternate materials on first use and reuses them when you switch back.
