# Flocks

Thousands of starlings that turn as one, or a shoal of fish. Nobody leads: each animal minds the seven or so nearest to it, turns by leaning into the turn, keeps its speed and stays near its roost. The cloud and its folds come of that.

It is in `fresnel-engine/experimental`, so names may still change between releases. [Try it](../../examples/features/flocks/index.html): drag, and they follow your finger. A falcon goes through a flock over a reed lake at dusk; under water it is sardines and a shark.

## Use it

What comes after `declare` is your game's own. With a `GamePipeline`, `renderer` is `pipeline.renderer` and `tier` is `pipeline.tier`.

```ts
import { Scene, Vector3, type WebGPURenderer } from 'three/webgpu';
import type { QualityTier } from 'fresnel-engine';
import {
  Flock, flockCount, flocksOnChip,
} from 'fresnel-engine/experimental';

declare const renderer: WebGPURenderer, scene: Scene;
declare const tier: QualityTier, falcon: Vector3;

const flock = new Flock({
  renderer,
  count: flockCount(tier, flocksOnChip(renderer)),
  home: { x: 0, y: 60, z: -150, r: 34 }, // r: how far they stray
  ground: () => 0,
});
scene.add(flock.mesh);
scene.add(flock.mirror(0)); // as still water at height 0 shows them

// Behind the loading screen, until they have found each other.
const rest = () => new Promise<void>((r) => setTimeout(r));
export const ready = flock.warm(flock.onChip ? 15 : 9, rest);

export function frame(dt: number): void {
  flock.threat(0, falcon, 26); // they part before it; `null` when it is gone
  flock.update(dt);
}
```

| Call | What happens |
|---|---|
| `scare(at)` | A bang: they scatter, and the dark wave runs through them |
| `threat(slot, at, reach)` | Something they flee from, in slot 0 to 2 |
| `hunt(from, reach)`, `beside(position)` | A hunter told from the thick of the flock, wherever that is, and drawn there |
| `where` | Where the thick of the flock is, for a camera or a sound; from the chip a moment late |
| `call(at)` | Come here; `null` lets them be |
| `settle(perches)`, `flyUp()` | Down to where they can sit, x y z each, one after the other; up again |
| `setThings(things)`, `setGround(height)` | Up to 16 upright cylinders to fly round (trees, houses), and the ground below |
| `moveHome(x, y, z)` | The roost is elsewhere now |

`kind: 'sardines'` gives fish: `roof` is the surface they stay below, and `water` the color of the water between.

## How it works

Seven neighbors whatever their distance, turning by banking, and a dark wave that is birds rolling over one after the other are findings about real starlings (Ballerini et al. 2008; Hildenbrandt, Carere, Hemelrijk 2010; Procaccini et al. 2011). The code is the engine's own.

- 30 steps a second. In each, half of them look at their neighbors. They are drawn between two steps, so they move smoothly at any frame rate.
- **WebGPU**: all of it runs in compute passes on the graphics chip. They are sorted into squares by counting, and within a square by number, so the same seed gives the same flock on the same chip. Only `where` comes back, 16 bytes about four times a second. The page does not know where each of them is, so `hunt` and `beside` exist.
- **WebGL 2**, and phones whose WebGPU runs on OpenGL ES (`flocksOnChip` tells): the same rules on the page, with 6,000 to 12,000 animals. The work of a step is spread over the frames until it is due, and after a long frame at most two steps are made up for. The same seed gives the same flock there too, but not the same one as on the chip.
- A bird smaller than a pixel is drawn a little over a pixel wide and fainter by as much, so a far flock is smoke and does not flicker.
- Fewer animals keep closer together and make a smaller cloud (`rulesFor`), as a few hundred spread over the space of a hundred thousand look like flies.

## Limits

- `count` is fixed when the flock is made.
- `warm` belongs behind a loading screen. On WebGL 2, 9 seconds of 10,000 birds take some 3 seconds.
- They do not collide with a triangle mesh, only with the ground and the cylinders.
- They cast no shadow.
