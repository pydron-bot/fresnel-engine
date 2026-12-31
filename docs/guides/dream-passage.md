# Falling asleep without a cut

`fresnel-engine/experimental` exports `dreamPassage`, providing seamless two-world transitions with a dripping wet-ink painted edge expanding from any 3D world position. Both worlds are prepared during loading, and the second world is scissored to the expanding edge rectangle so phones only shade the pixels where it shows.

## Quick start

```ts
import type { Camera, Scene, WebGPURenderer } from 'three/webgpu';
import { dreamPassage } from 'fresnel-engine/experimental';

// What your game already has:
declare const bedroomScene: Scene, moonPondScene: Scene, camera: Camera, renderer: WebGPURenderer;
declare const dt: number;

const passage = new dreamPassage.DreamPassage({
  worldA: bedroomScene,
  worldB: moonPondScene,
  origin: [-0.35, 0.7, -0.35],
  tier: 'phone',
  duration: 2.6,
});
await passage.prepare(renderer, camera);

// Start falling asleep (or 'reverse' to wake up):
passage.start('forward');

// In your loop:
passage.update(dt);
passage.render(renderer, camera);
const { audioMix, lightMix, worldBAreaFraction } = passage.stats();
```

## Budgets and limits

| Tier | Target RT scale | Behavior when settled (`p = 0` or `1`) |
| --- | ---: | --- |
| `phone` | `0.72×` | Renders active world directly (`0` extra copy) |
| `low` | `0.85×` | Renders active world directly (`0` extra copy) |
| `medium`–`ultra` | `1.00×` | Renders active world directly (`0` extra copy) |

- During `0 < p < 1`, `World B` renders inside `computeInkScissorRect(...)` so pixels outside the dripping wet-ink disk are skipped.
- `audioMix()` returns equal-power gains (`gainA² + gainB² === 1`) plus a subtle sleepy low-pass filter dip mid-passage.
- Works on WebGPU and WebGL 2 with zero runtime shader compiles after `prepare()`.
- Live example: `examples/features/dream-passage/index.html` (`?tier=phone|high&backend=webgpu|webgl&p=0..1`).
- Unit tests: `tests/dreamPassage.test.ts`.
