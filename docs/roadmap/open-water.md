# Open water (`OpenWaterPro`)

Experimental: `fresnel-engine/experimental`. It may still change between versions.

`OpenWaterPro` is `StormSea` with more on it. The sea keeps its long swell, its `state` from calm to storm and its
`sample`, and gains:

- **Short waves** on WebGPU: two tiles of 128 × 128 waves (high) or three (ultra), worked out on the graphics card every
  frame, with foam where they fold.
- **What lies in the water**: the bed, rocks and boats show through the surface, bent by the waves. Red light goes first,
  blue goes furthest. `setWaterType` picks one of four kinds of water.
- **Waves up a beach**: they slow down in shallow water, turn to lie along the shore, stand up and break. They follow from
  the depth map, so there is nothing to simulate and nothing to place.
- **A wake** behind a boat that lifts the water, not only a drawing of foam.
- **Spray** where the swell meets rocks and walls, or wherever you call `spray.burst`.
- **A camera that goes under**: a true waterline across the lens, the round window to the sky overhead, light shafts, and
  drops on the glass on the way up.

See it: [`examples/features/open-water/`](../../examples/features/open-water/index.html). Try "As it was" under "Water" to
compare with a plain `StormSea` from the same camera and with the same waves.

## Use

```ts
import * as THREE from 'three/webgpu';
import { GamePipeline } from 'fresnel-engine/webgpu';
import { OpenWaterPro, WaterOnLens, WaterSpecks } from 'fresnel-engine/experimental';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.5, 1800);
const lens = new WaterOnLens({ glass: camera.near });
const pipeline = await GamePipeline.create(scene, camera, { waterline: lens.line, waterKind: lens.kind });
pipeline.addPostEffect('water on the lens', lens.effect);

// Metres of water at a place: more than 0 in the sea, less on land.
const depthAt = (x: number, z: number): number => 4 - z * 0.05;
const water = new OpenWaterPro(pipeline.renderer, { tier: pipeline.tier, depthAt, clipLand: true, softShore: true, waterType: 'lagoon' });
const specks = new WaterSpecks();
scene.add(water.group, specks.mesh);

const light = { sunDir: new THREE.Vector3(0.3, 0.8, 0.5).normalize(), sunColor: new THREE.Color(1.2, 1.1, 1), horizon: new THREE.Color(0.6, 0.7, 0.8), zenith: new THREE.Color(0.1, 0.25, 0.6) };
const boat = { x: 0, z: 0, yaw: 0, speed: 9, length: 10, beam: 3 };
const surface = (x: number, z: number): number => water.heightAt(x, z);

export function frame(dt: number): void {
  water.setLighting(light);
  water.update(pipeline.renderer, dt, camera, boat);
  lens.update(dt, water.sea.time, camera, surface);
  specks.update(water.sea.time, lens.under > 0, camera.position.y + lens.depth, light.horizon);
  pipeline.render(dt, undefined, { underwater: lens.under, underwaterDepth: lens.depth });
}
```

- `water.setEnvironment({ windSpeed, windAngle, waveScale }, seconds)` changes the weather over some seconds.
- `water.setWaterType` and `lens.setWaterType` change the kind of water, seen from above and from below.
- `water.heightAt(x, z)` is the surface with the swell, the wake and the beach waves. Let boats and buoys float on
  `water.sea.sample` or on this.
- `floaterCount` adds crates, buoys and rings that ride the waves in three draws: the swell as the coast leaves it, the
  waves on a beach and the wake.
- Without a boat (`null`) the last wake dies down in two seconds and the hole of `hullCutout` closes.
- Warm it up with `pipeline.prewarm({ includeHidden: true })`: spray and specks are hidden until there are any. Or name
  them: `pipeline.registerPrewarm(water.spray.mesh, specks.mesh)`.
- Leave out `waterline` and `WaterOnLens` if the camera never goes under.

## Parts of it on a `StormSea` of your own

`OpenWaterPro` puts its parts into the `pro` option of `StormSea.createMesh` (`StormSeaProExtension`). A game that has a
`StormSea` already can take only some of them. Storm Rescue does so on high and ultra with WebGPU
([`world.ts`](../../external/storm-rescue/src/world.ts)):

| | |
| --- | --- |
| `FftWaveCascades` with `DEFAULT_FFT_HIGH_CASCADES` or `DEFAULT_FFT_ULTRA_CASCADES` | The short waves. `buildShaderNodes()` gives `sampleDisp` for `vertexOffset` and `sampleSlopeAndFoam` for `fragmentSurface`; call `update(renderer, sea.time, sea.state)` each frame. WebGPU only |
| `applyShorePhysics` | Breaking lines and a wash along the shore, from the coast map |
| `applyBreakerFoam` | Streaks of foam along the wind in a gale. It takes the foam picture, `seaFoamTexture()` |
| `shadeWaterOptics` | The colour of the water and the net of light on its bed, for `waterBody`. `WATER_TYPES` has the numbers of four kinds of water |

If the wind can turn, call `waves.setWindAngle(sea.windAngle, sea.windShift)` each frame, and add `windShift` of
`fragmentSurface` to the place you give to `applyBreakerFoam`.

## What each quality level gets

| | phone, low | medium, high | ultra |
| --- | --- | --- | --- |
| Short waves on WebGPU | drawn ripples | 2 tiles of 128 × 128 | 3 tiles (one of 256 × 256) |
| Short waves on WebGL 2 | drawn ripples | drawn ripples | drawn ripples |
| Bed and boats seen through the water | the colour of the bed from the depth map | the picture itself, bent | the same |
| Beach waves, wake, spray, camera under water | yes | yes | yes |

## Limits

- Boats feel the swell, the wake and the beach waves. The short waves (10 to 15 cm) are only in the picture.
- When the wind turns, the waves turn about the camera: near it they swing round calmly, hundreds of metres away they
  still sweep sideways until the wind has settled. Machines that must agree on the waves give `update` the same place.
- Seen through the water is what the camera already sees: at the edge of the picture there is nothing to bend in.
- The surface mirrors the sky, not the boats and hills on it.
- The arms of the wake turn with the boat. In a tight turn they swing round with the hull instead of staying behind; the
  foam (`FoamField`) does stay.
- On high and ultra the sea is drawn after everything solid and copies the picture once a frame. Things you can see
  through are drawn after it, so they do not show under water.
- The wake sends 128 KB to the graphics card a frame while the boat moves (72 KB on phone and low).
- Time on a real graphics card or phone has not been measured yet; only draws, triangles and bytes have been counted.
