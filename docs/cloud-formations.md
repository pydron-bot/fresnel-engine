# Cloud formations

[Run the storm](https://deeek.org/fresnel-engine/cloud-lab/formations.html?storm=1) · [Stand under the rain](https://deeek.org/fresnel-engine/cloud-lab/index.html?storm=1&at=rain) · [Open the generator](https://deeek.org/fresnel-engine/cloud-lab/formations.html) · [Fly through the weather decks](https://deeek.org/fresnel-engine/cloud-lab/index.html?tour=1)

Use a formation when a scene needs one recognizable cloud that holds up from multiple angles. Use the weather decks for a sky that extends to the horizon. Both use the same sun direction, sky palette, procedural volume textures and scene depth.

## Direct a shot

- Drag to orbit, pinch or scroll to zoom. Choose a shape, then roll the die to change its seed. **Adjust** accepts a specific unsigned 32-bit seed.
- **Fly through** takes a 21-second trip through the centre of the box. Some seeds leave a gap there. Orbit before starting to change the approach. Tap again or drag to stop.
- Try [backlit anvil](https://deeek.org/fresnel-engine/cloud-lab/formations.html?shape=anvil&light=rim&seed=18), [rotating wall cloud](https://deeek.org/fresnel-engine/cloud-lab/formations.html?shape=supercell&seed=4&light=gold) and [mountain waves](https://deeek.org/fresnel-engine/cloud-lab/formations.html?shape=lenticular&seed=1&light=day).
- **Pause** stops cloud motion. **Copy link** saves the shape, seed, animation time, quality, light, sliders and orbit. For a repeatable still, pause before copying. The scripted flight is temporary. Add `&ui=0` to hide controls.
- **Scene PNG** saves the canvas without controls. **Transparent PNG** rerenders the cloud alone with no scene occlusion, then converts linear scattering and transmission to straight-alpha sRGB. Frame the cloud before exporting. Quality and viewport size affect resolution. Large captures are bounded to about 2.1 million pixels.

## Direct a storm

**Storm front** adds two flanking cumulus cells. Drag the timeline to pause and seek. In seed 18, compare the centre at [0 seconds](https://deeek.org/fresnel-engine/cloud-lab/formations.html?storm=1&pause=1) with [20 seconds](https://deeek.org/fresnel-engine/cloud-lab/formations.html?storm=1&time=20&pause=1) and [50 seconds](https://deeek.org/fresnel-engine/cloud-lab/formations.html?storm=1&time=50&pause=1). The convection cycle repeats every 90 seconds. Fine turbulence keeps moving across the boundary.

**Adjust** controls the central shape, moisture supply, rain intensity and wind. **Lightning** is opt-in. For a still, set seed 18, pause at 3 seconds and enable lightning. The generator suppresses flashes while dragging the timeline. Both viewers ignore the lightning URL setting when reduced motion is preferred. Only single clouds support transparent PNGs.

**Fly the valley** opens the terrain viewer. Use **Under rain** to jump to the strongest rain shaft, then **Valley view** to see it from dry ground. The weather moves away from a stationary observer. Use **Hold storm** to keep the bank in place. The HUD reports rain at the camera. With audio enabled, thunder arrives after a distance-dependent delay.

## Use in a game

```ts
import * as THREE from 'three/webgpu';
import { CloudFormation, GamePipeline, GameSky } from 'fresnel-engine/webgpu';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(44, innerWidth / innerHeight, 10, 60000);
camera.position.set(0, 1100, 7100);
const pipeline = await GamePipeline.create(scene, camera, {
  settings: { clouds: 'off' }, // only the local formation
});
const sky = new GameSky(scene, pipeline, { cloudCoverage: 0 });
sky.sunOverride = { azimuth: 47, elevation: 8 };
const cloud = new CloudFormation({
  shape: 'cumulus', seed: 18, size: 5000,
  center: new THREE.Vector3(0, 3300, 0),
  quality: ['phone', 'low'].includes(pipeline.tier) ? 'phone' : 'balanced',
});
sky.cloudSystem!.formation = cloud;
camera.lookAt(cloud.center);

let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.08, (now - last) / 1000);
  last = now;
  cloud.controls.time.value += dt;
  sky.update(camera.position, dt);
  pipeline.render(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
```

Attach before the first render. If the post chain already exists, call `pipeline.invalidate()` after attaching, replacing or detaching. Keep the default cloud system enabled in GameSky. Its distant decks can be off in the pipeline. Detach by setting `sky.cloudSystem!.formation = undefined`. Call `cloud.dispose()` once it is no longer in use. The caller owns the 3D texture.

```ts
cloud.regenerate('supercell', 4);
cloud.controls.erosion.value = 0.47;
cloud.controls.spin.value = 1;
cloud.controls.shear.value = 1.25;
cloud.center.x += 200; // metres, no rebake
```

Regeneration preserves the texture object and resets spin to the shape default. Set the other controls explicitly when switching looks. Erosion, density and bounce use 0–2 in the lab. Shear, spin and haze use 0–3. A shadow strength of 0 disables the projected darkening. Use a positive cube size in metres and advance time in seconds. Density is relative to box size, so scaling a formation preserves its apparent opacity.

## Add a storm to a running scene

With the scene and sky above, replace the single formation with a caller-owned front. Remove the single formation's clock update. GameSky advances the front before sampling local rain.

```ts
import { StormFront } from 'fresnel-engine/webgpu';

const front = new StormFront({
  seed: 18, shape: 'anvil', center: new THREE.Vector3(0, 3300, 0),
  size: 5000, quality: 'phone',
});
sky.setStormFront(front);
cloud.dispose();
front.precipitation = 0.9;
front.humidity = 0.8;
front.wind = sky.wind;

// Optional seek. Resume by setting autoAdvance to true.
front.autoAdvance = false;
front.time = 20;
front.advance(0);

// Read after sky.update in the game loop.
const cameraRain = sky.effectiveRain;
const roadRain = sky.rainAt(50, 130); // world x, z at front.ground
const airborneRain = sky.rainAt(50, 130, 850); // x, z, altitude in metres
```

- Assign a live `WeatherCycle` to `front.weather` and call the cycle's `step(dt)` before `sky.update`. A zone snapshot with a numeric `rain` fraction works too. Replace the snapshot as the zone changes. This input controls moisture and scales the local shower. Leave `sky.rain` at zero for a dry area outside the front. Setting both creates a background drizzle plus the local shower.
- Drive precipitation particles, sound and surface response from the sampled fraction. Use `front.rainAt` for just the local contribution. Ground defaults to sea level. Pass the actual terrain height on hills. The query follows the wind-displaced shaft and fades near cloud base. The shader adds finer streaks within this footprint.
- Use `front.lightning = true` after opt-in. `front.flash` is the strongest active pulse. The sky responds to it. The separate global lightning scheduler can be disabled with `lightning: { rate: 0 }` in GameSky options.
- Move `front.center` with your weather zone. The three cells grow from fixed bases, compete for moisture and receive lift from neighbours' rain-cooled outflow. The seeded model approximates these interactions analytically. For gameplay without graphics, sample `new StormModel(seed).sample(seconds, humidity, wind)`. The returned objects are reused. Copy their values to save history.
- Call `sky.setStormFront(null)` and then `front.dispose()` to release all three textures. Attaching or detaching invalidates the pipeline automatically.

## Rendering budgets

| Quality | Grid | Packed field | Ray steps | Linear scale | Pixel cap |
| --- | ---: | ---: | ---: | ---: | ---: |
| Phone | 56³ | 0.67 MiB | 42 | 64% | 320,000 |
| Balanced | 80³ | 1.95 MiB | 68 | 85% | 920,000 |
| Fine | 112³ | 5.36 MiB | 108 | 100% | 2,100,000 |

With a front, the same pixel caps apply. All three cells and rain share one march with 54, 84 or 126 steps respectively. The two smaller grids each use 56³ on Phone and Balanced or 80³ on Fine. Combined packed fields cost about 2.01, 3.29 and 9.27 MiB.

The field sizes exclude CPU staging arrays, shared noise textures and the half-float render target. Choose quality when constructing the formation. The lab defaults to Phone on low and phone tiers, Balanced on medium and Fine on high and ultra. Use `?tier=phone&backend=webgl` to check the fallback.

The CPU sculpts seeded lobes or curved shelves. A sweep from the dominant sun axis integrates density toward the light. A second integral estimates sky access. Two successive scattering estimates propagate light through neighbouring voxels, weighted by local density and direction. The shader combines this cache with angle-dependent light, skylight and atmospheric haze. Each cell also estimates how much sun its neighbours block. RGBA8 stores density, sunlight transmission, overhead visibility and an indirect light estimate. The cache refreshes synchronously on generation and after about two degrees of sun travel. Large grids can hitch when scrubbing sunlight. Camera motion and wind leave this cache intact.

The GPU intersects a world-space box, clips it against the scene, and integrates opacity front to back. Wind, buoyant displacement, height shear and rotation move the fine structure. The view ray exits early when transmission falls below 0.002. The bounded pass runs before fog and tone mapping. In the generator, a graduated sky filter and simplified ridge shading help separate the edges from the horizon.

## Limits and verification

- A sky accepts one local formation or one three-cell front. Lighting and shadowing follow coarse density. Convection and discharge timing are procedural. There is no fluid solver.
- If distant decks are enabled, the local formation composites in front of them. Keep the two volumes separated. Reflections and sky probes still use the world decks. Terrain shadowing modulates background colour and is approximate on emissive surfaces.
- World clouds now calibrate the mean weather mask before detail erosion. Coverage is not a screen-space percentage. Overlapping layers share one opacity-weighted reprojection estimate.
- Run `npm test -- tests/cloudFormation.test.ts tests/cloudSculpt.test.ts tests/cloudHistory.test.ts tests/cloudDecks.test.ts tests/cloudScatter.test.ts tests/stormModel.test.ts tests/cloudStormFront.test.ts`. After `npm run build:demo`, run `node scripts/cloud-formation-smoke.mjs` in a GPU-enabled session with Playwright Chromium. On Linux a virtual display works with `xvfb-run -a`. The check exercises both backends, portrait and landscape, regeneration, flight, saved pixel alpha, storm seeking, lightning and crossings between wet and dry viewpoints. Set `CLOUD_SHOTS` to save captures.
