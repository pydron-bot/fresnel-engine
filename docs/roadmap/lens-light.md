# Light in the lens

What strong light does to a camera and to the air: flares, glare, bloom, halos round lamps in mist and rain, and a rainbow. Here they are together on one harbor road. [Try it](../../examples/features/lens-light/index.html). The evening goes on by itself, from a low sun behind a lighthouse to mist, night rain and a rainbow. Pick a moment to stay there, and drag to look around.

## Flares

What comes after `declare` is your game's own. `toSun` points from the camera to the sun, `sky.sunDir` for instance.

```ts
import type { PerspectiveCamera, Vector3 } from 'three/webgpu';
import { FLARES, LensFlares, type QualityTier } from 'fresnel-engine';
import type { GamePipeline } from 'fresnel-engine/webgpu';

declare const pipeline: GamePipeline, tier: QualityTier;
declare const camera: PerspectiveCamera, toSun: Vector3;

const flares = new LensFlares({ tier });
pipeline.setLateLayer(flares); // over everything, bloom included
const sun = {
  key: 'sun', kind: FLARES.sun, far: true,
  x: 0, y: 1, z: 0, level: 1, r: 1, g: 0.8, b: 0.5,
};

export function frame(dt: number, mist: number): void {
  flares.air = mist;
  flares.begin();
  sun.x = toSun.x; sun.y = toSun.y; sun.z = toSun.z;
  flares.offer(sun);
  // The same for FLARES.lamp, FLARES.headlight and FLARES.spotlight.
  flares.update(dt, camera);
}
```

Offer every light in every frame and keep the objects. The strongest are drawn. A light behind a wall fades out, because the GPU looks at the depth picture itself. `calm` takes away the rays and slows the fading; the page turns it on for people who asked their system for less motion.

## Halos

`emitLampHalos` puts the air round street lamps into a `GlowSprites` batch, and `lampHaloAmount(night, rain, mist)` says how much. Car lamps and light pools go into the same batch, so all of them are one draw.

## Rainbow

There is nothing to place. When it rains and the sun stands between about 1° and 38°, `GameSky` draws the bow opposite the sun, at 42°, with the fainter second bow outside it in the reversed order of colors. It needs a camera that looks away from the sun. Clouds in front of the sky hide it; the page adds the same bow to its own clouds with `rainbowTerms`.

## What it costs

| | High, desktop | Phone |
| --- | ---: | ---: |
| Flares, all lights together | 2 draws | 2 draws |
| Halos, pools and car lamps | 1 draw | 1 draw |
| Lighthouse beams | 2 draws | 2 draws |
| The page, whole frame, draws | 53 to 59 | 33 to 36 |
| The page, whole frame, triangles | 108,000 to 126,000 | 42,000 to 54,000 |

Counted in Chromium with a software GPU. Frame times on a real phone or graphics card have not been measured for this page. Reflections in the wet road need High or Ultra. A phone gets the lamps' light on the road without the mirror.

## Limits

- Flares are painted from the kind of light, not traced through a real lens.
- The lighthouse beam is a cone of light without shadows. It shines through a house that stands in its way.
- The mist is one even bank. For mist that moves with the wind, use the froxel fog of the High tier.
- After a lost GPU the page loads again and starts at the first moment.
