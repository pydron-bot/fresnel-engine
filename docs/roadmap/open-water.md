# Open water

A sea you can sail on, dive into and stand beside: long swell from calm to storm, waves that break on a beach, a wake, spray, and a bed that shows through. `OpenWaterPro` is one mesh, and it moves the same for everyone who gives it the same time.

It is in `fresnel-engine/experimental`, so names may still change between releases. [Try it](../../examples/features/open-water/index.html): dive, change the weather, and take the boat round the rocks.

What it does:

- **Swell.** Its `state` goes from calm to storm. It lifts boats.
- **Short waves** on WebGPU, worked out on the graphics card for every picture, with foam where they fold.
- **What lies in the water** shows through, bent by the waves. Red light goes first, blue goes furthest. `setWaterType` picks one of four kinds of water.
- **Waves up a beach** slow down in shallow water, turn to lie along the shore, stand up and break. They follow from the depth you give, so there is nothing to place.
- **A wake** behind a boat lifts the water.
- **Spray** flies where the swell meets rocks and walls, or wherever you call `spray.burst`.
- **A camera that goes under** sees a waterline across the lens, the round window to the sky overhead, light shafts, and drops on the glass on the way up.

On the page, choose "As it was" under "Water" to see a plain `StormSea`, the sea this one is built on, with the same waves.

## Use it

```ts
import * as THREE from 'three/webgpu';
import { GamePipeline } from 'fresnel-engine/webgpu';
import {
  OpenWaterPro, WaterOnLens, WaterSpecks,
} from 'fresnel-engine/experimental';

const scene = new THREE.Scene();
const view = innerWidth / innerHeight;
const camera = new THREE.PerspectiveCamera(45, view, 0.5, 1800);
const lens = new WaterOnLens({ glass: camera.near });
const pipeline = await GamePipeline.create(scene, camera, {
  waterline: lens.line, waterKind: lens.kind,
});
pipeline.addPostEffect('water on the lens', lens.effect);

// Meters of water at a place: more than 0 in the sea, less on land.
const depthAt = (x: number, z: number): number => 4 - z * 0.05;
const water = new OpenWaterPro(pipeline.renderer, {
  tier: pipeline.tier, depthAt,
  clipLand: true, softShore: true, waterType: 'lagoon',
});
const specks = new WaterSpecks();
scene.add(water.group, specks.mesh);

const light = {
  sunDir: new THREE.Vector3(0.3, 0.8, 0.5).normalize(),
  sunColor: new THREE.Color(1.2, 1.1, 1),
  horizon: new THREE.Color(0.6, 0.7, 0.8),
  zenith: new THREE.Color(0.1, 0.25, 0.6),
};
const boat = { x: 0, z: 0, yaw: 0, speed: 9, length: 10, beam: 3 };
const surface = (x: number, z: number): number => water.heightAt(x, z);

export function frame(dt: number): void {
  water.setLighting(light);
  water.update(pipeline.renderer, dt, camera, boat);
  const { time } = water.sea;
  lens.update(dt, time, camera, surface);
  const { under, depth } = lens;
  const top = camera.position.y + depth;
  specks.update(time, under > 0, top, light.horizon);
  pipeline.render(dt, undefined, {
    underwater: under, underwaterDepth: depth,
  });
}
```

This is a sea and its light, without a sky. With a `GameSky`, take the light from it: `sky.sunDir`, `sky.sunColor`, `sky.skyHorizon` and `sky.skyZenith`.

- `water.setEnvironment({ windSpeed, windAngle, waveScale }, seconds)` changes the weather over some seconds.
- `water.setWaterType` and `lens.setWaterType` change the kind of water, seen from above and from below.
- `water.heightAt(x, z)` is the surface with the swell, the wake and the beach waves. Let boats and buoys float on `water.sea.sample` or on this.
- `floaterCount` adds crates, buoys and rings that ride the waves in three draws: the swell as the coast leaves it, the waves on a beach and the wake.
- Without a boat (`null`) the last wake dies down in two seconds and the hole of `hullCutout` closes.
- Warm it up with `pipeline.prewarm({ includeHidden: true })`: spray and specks are hidden until there are any. Or name them: `pipeline.registerPrewarm(water.spray.mesh, specks.mesh)`.
- Leave out `waterline` and `WaterOnLens` if the camera never goes under.

## Parts of it on a `StormSea` of your own

`OpenWaterPro` puts its parts into the `pro` option of `StormSea.createMesh` (`StormSeaProExtension`). A game that has a `StormSea` already can take only some of them. Storm Rescue does so on high and ultra with WebGPU ([`world.ts`](../../external/storm-rescue/src/world.ts)):

| Part | What it gives |
| --- | --- |
| `FftWaveCascades` with `DEFAULT_FFT_HIGH_CASCADES` or `DEFAULT_FFT_ULTRA_CASCADES` | The short waves. `buildShaderNodes()` gives `sampleDisp` for `vertexOffset` and `sampleSlopeAndFoam` for `fragmentSurface`; call `update(renderer, sea.time, sea.state)` each frame. WebGPU only |
| `applyShorePhysics` | Breaking lines and a wash along the shore, from the coast map |
| `applyBreakerFoam` | Streaks of foam along the wind in a gale. It takes the foam picture, `seaFoamTexture()` |
| `shadeWaterOptics` | The color of the water and the net of light on its bed, for `waterBody`. `WATER_TYPES` has the numbers of four kinds of water |

If the wind can turn, call `waves.setWindAngle(sea.windAngle, sea.windShift)` each frame, and add `windShift` of `fragmentSurface` to the place you give to `applyBreakerFoam`.

## What each quality level gets

| | phone, low | medium, high | ultra |
| --- | --- | --- | --- |
| Short waves on WebGPU | drawn ripples | 2 tiles of 128 × 128 | 3 tiles (one of 256 × 256) |
| Short waves on WebGL 2 | drawn ripples | drawn ripples | drawn ripples |
| Bed and boats seen through the water | the color of the bed from the depth map | the picture itself, bent | the same |
| Beach waves, wake, spray, camera under water | yes | yes | yes |

## Limits

- Boats feel the swell, the wake and the beach waves. The short waves (10 to 15 cm) are only in the picture.
- When the wind turns, the waves turn about the camera: near it they swing round calmly, hundreds of meters away they still sweep sideways until the wind has settled. Machines that must agree on the waves give `update` the same place.
- Seen through the water is what the camera already sees: at the edge of the picture there is nothing to bend in.
- The surface mirrors the sky, not the boats and hills on it.
- The arms of the wake turn with the boat. In a tight turn they swing round with the hull instead of staying behind; the foam (`FoamField`) does stay.
- On high and ultra the sea is drawn after everything solid and copies the picture once a frame. Things you can see through are drawn after it, so they do not show under water.
- The wake sends 128 KB to the graphics card a frame while the boat moves (72 KB on phone and low).
- Time on a real graphics card or phone has not been measured yet; only draws, triangles and bytes have been counted.
