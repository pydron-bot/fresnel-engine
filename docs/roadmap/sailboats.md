# Fresnel Bay sailboats

[Open the Marina](https://deeek.org/fresnel-engine/bay/index.html?stop=marina) and drag to orbit the nearest boat. Look for panel seams across the curved mainsail and jib, the lifebuoy on the stern rail and foam along the waterline. Change the rain setting to compare hull motion and surface roughness.

The [Bay sailboat module](../../examples/bay/sailboats.ts) builds one detailed 7.2 m sloop, six lower-detail boats in one instanced mesh, and one transparent waterline mesh around the nearest hull. The mast, cabin, rigging, hull and sails share a vertex-colour material. The phone profile reduces sail subdivisions, hull sections, spar segments and waterline samples. The batch uses three colour draws before shadow passes and requires no external models or textures.

```ts
import { sailboats } from './sailboats';

const flotilla = sailboats(scene, phone);

function frame(elapsedSeconds: number, daylight: number, rain: number) {
  flotilla.update(elapsedSeconds, daylight, rain);
}

function shutdown() {
  flotilla.dispose();
}
```

Pass total elapsed simulation time, with daylight and rain in the range 0–1. The controller samples the engine's Gerstner waves at the bow, stern and both sides for heave, pitch and roll. Use the same clock and phone tier as [Bay's coast shader](../../examples/bay/coast.ts) to keep the hull and waterline in phase. The sea level, shoreline and wave amplitude assume Bay coordinates.

The boats hold their horizontal positions. This visual model approximates buoyancy and local foam. It does not simulate sail forces, navigation, hull collisions or a trail of displaced water.

Run `npm test -- tests/baySailboats.test.ts` to check the phone geometry budget, shared resources, wave matching, replay and disposal.
