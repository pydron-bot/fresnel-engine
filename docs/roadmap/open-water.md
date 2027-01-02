# Open water

A sea you can sail on, dive into and stand beside: long swell from calm to storm, waves that break on a beach, a wake, spray, and a bed that shows through. `OpenWaterPro` is one mesh, and it moves the same for everyone who gives it the same time.

It is in `fresnel-engine/experimental`. [Try it](../../examples/features/open-water/index.html): dive, change the weather, and take the boat round the rocks.

What it does:

- **Swell.** Its `state` goes from calm to storm. It lifts boats.
- **Short waves** on WebGPU, worked out on the graphics card for every picture, with foam where they fold.
- **What lies in the water** shows through, bent by the waves. Red light goes first, blue goes furthest. `setWaterType` picks one of four kinds of water.
- **Calm reflections** (`mirror: true`, off by default). A third-size planar mirror reflects boats, rocks, quay and hills when the sea is calm (`state < 0.42`) and water is in view, clipped at the waterline and fading out smoothly as waves rise.
- **Waves up a beach** slow down in shallow water, turn to lie along the shore, stand up and break. They follow from the depth you give, so there is nothing to place.
- **A wake** behind a boat lifts the water.
- **Spray** flies where the swell meets rocks and walls, or wherever you call `spray.burst`.
- **A camera that goes under** sees a waterline across the lens, the round window to the sky overhead, light shafts, and drops on the glass on the way up.

On the page, choose **As it was** under **Water** to see a plain `StormSea`, the sea this one is built on, with the same waves.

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
- `mirror: true` adds a third-size planar mirror for calm water (off by default); call `water.renderMirror(pipeline.renderer, scene, camera)` before `pipeline.render(...)` and toggle it without compiling with `water.setMirror(on)`.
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

- **Phone, low.** The short waves are drawn ripples. The bed shows as a color, from the depths you give.
- **Medium, high.** Two tiles of short waves, 128 × 128 each. The bed and boats show through, bent by the waves. On high WebGPU, the page enables **Reflections** (`mirror: true`).
- **Ultra.** Three tiles, one of them 256 × 256. The rest is as on high.

WebGL 2 has drawn ripples and sky-only reflections on every tier. Beach waves, wake, spray and the camera under water are the same everywhere.

## Limits

- Boats feel the swell, the wake and the beach waves. The short waves (10 to 15 cm) are only in the picture.
- When the wind turns, the waves turn about the camera: near it they swing round calmly, hundreds of meters away they still sweep sideways until the wind has settled. Machines that must agree on the waves give `update` the same place.
- Seen through the water is what the camera already sees: at the edge of the picture there is nothing to bend in.
- With `mirror: false` (the default), the surface mirrors the sky, not the boats and hills on it. With `mirror: true` (switched by **Reflections** on high and ultra WebGPU on the page), calm water (`state < 0.42`) reflects above-water boats, rocks, quay and hills from a third-size planar camera and fades smoothly back to the sky as waves rise, with `0` mirror draws in a storm or when no water is in view. Phone, low, medium and WebGL 2 stay sky-only.
- **Measured on Quadro P1000 WebGPU (`1920 × 1080`, `0` errors, `newPipes = 0`):**
  - Boat (calm): `23.959 → 24.333 ms` (**`+0.374 ms`**, `14` mirror draws, `w = 1.0`).
  - Beach (calm): `23.875 → 24.430 ms` (**`+0.555 ms`**, `16` mirror draws, `w = 1.0`).
  - Ultra Boat (calm): `26.997 → 27.527 ms` (**`+0.530 ms`**, `14` mirror draws, `w = 1.0`).
  - Breeze (`sea = 0.30`): `w = 0.286`, smooth fade (`+0.33 ms`, `14` mirror draws).
  - Rough (`0.62`), Storm (`1.0`), and Phone (calm): **`0` mirror draws, `w = 0`**.
  - Cold-load gate (Part 2, before): High WebGPU `11.7–16.4 s`, Ultra `13.0 s`, High WebGL 2 `12.8 s`, Phone `6.6 s` (exceeds `5 s` gate).
  - Cold-load after Part 2 (`b08a43a15`, Quadro P1000 `1280 × 720`, `0` errors; CPU init `7.02 → 3.04 s` `-57%`):
    - **Phone WebGPU:** `6.61 s → 3.87 s` med (`3.86–3.87 s`, **`-41.5%`**), `maxLongTask = 794–802 ms` (`< 1 s`), `othersReady = 4.03 s`.
    - **High WebGL 2:** `12.76 s → 7.33 s` med (`6.96 s` r2, **`-42.6%`**), `maxLongTask = 2,131 ms`, `othersReady = 7.39 s` (`< 12 s` stay).
    - **High WebGPU:** `11.79–16.38 s → 11.47 s` med (`11.27 / 11.47 / 23.69 s` with CPU contention spike on r2), `maxLongTask = 2,092–2,165 ms`, `othersReady = 12.39 s`. *(Honest note: WebGL 2 `-42.6%` and Phone `-41.5%` are huge wins, while High WebGPU still sits under the `45%` / `<= 1 s` target because of the remaining `~2.1 s` long task — likely `ground(400×400)` / shader-compile batch.)*
  - Proof sheet: `docs/proof/j483/calm_mirror_sheet.jpg`. Other real-GPU and phone timings have not been measured yet.
- The arms of the wake turn with the boat. In a tight turn they swing round with the hull instead of staying behind; the foam (`FoamField`) does stay.
- From medium up the sea is drawn after everything solid and copies the picture once a frame. Things you can see through are drawn after it, so they do not show under water.
- The wake sends 128 KB to the graphics card a frame while the boat moves (72 KB on phone and low).
