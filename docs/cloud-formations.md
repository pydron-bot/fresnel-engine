# Cloud formations

[Run the storm](https://deeek.org/fresnel-engine/cloud-lab/formations.html?storm=1) · [Stand under the rain](https://deeek.org/fresnel-engine/cloud-lab/index.html?storm=1&at=rain) · [Open the generator](https://deeek.org/fresnel-engine/cloud-lab/formations.html) · [Fly through the weather decks](https://deeek.org/fresnel-engine/cloud-lab/index.html?tour=1)

Use a formation when a scene needs one recognizable cloud that holds up from multiple angles. Use the weather decks for a sky that extends to the horizon. Both use the same sun direction, sky palette, procedural volume textures and scene depth.

## Match the highway photograph

![A Cloud Lab render of gold-edged clouds over the divided highway, captured with the phone preset on WebGL 2](cloud-lab/highway.png)

[Highway, last light](https://deeek.org/fresnel-engine/cloud-lab/index.html?photo=highway) opens the shot at road level. In Cloud Lab, choose **Options → Photo match → Scene → Highway, last light**. Use a 4∶3 landscape viewport for the original framing. The camera stays put until you move it. The clouds drift with the wind, so reload the link to return to the starting sky.

The low stratocumulus deck sits at 1,220 m. A second deck at 3,100 m catches the last light. Adjust **Mid deck → Coverage** to open the blue gap, or move the sun to change which edges light up. The road, vehicles and signs are static 3D scenery. The scene uses a graduated colour filter and no background photograph. Choose **(none)** to return to the valley or [start Observe at the highway](https://deeek.org/fresnel-engine/cloud-lab/index.html?scene=highway) to cycle through skies.

After building the showcase, run `node scripts/cloud-photo-smoke.mjs` to check the direct link, phone rotation, scene switching and Observe on both graphics backends.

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

## Wind, tornadoes and snow

[Frame a tornado](https://deeek.org/fresnel-engine/cloud-lab/formations.html?tornado=1) · [Fly up to the funnel](https://deeek.org/fresnel-engine/cloud-lab/index.html?tornado=1&at=funnel) · [Stand in a snow squall](https://deeek.org/fresnel-engine/cloud-lab/index.html?storm=1&event=snow&at=rain)

In the generator, open **Adjust → Weather** to switch between rain, a tornado and a snow squall. **Precip.** controls the shower. The tornado preset maintains a mature central cell while the other two continue their cycles. Change wind to see the rain lean downwind. The local wind vector also includes a gust wave, outflow around the rain boundary and the rotating updraft. Lightning remains optional.

### Drive through the front

[City tornado](https://deeek.org/fresnel-engine/curbside-city/index.html?map=city&tornado=1) · [Rain crossing](https://deeek.org/fresnel-engine/curbside-city/index.html?map=city&storm=1) · [Snow crossing](https://deeek.org/fresnel-engine/curbside-city/index.html?map=city&storm=1&rain=snow)

Stay near the starting junction to watch the crossing. On the tornado route, expect strong wind around 11 seconds, peak rain around 18 seconds and wet pavement after the rain passes. Then drive away from the path and compare braking and turning. Time is simulation time, so pausing stops the front. The 90-second route loops in world space. A new run starts a new crossing. Use `&lightning=1` for internal flashes. The regular game, benchmarks, Bay, After Hours and roadmap weather keep their own weather settings.

Wind pushes moving cars sideways and can move a parked car inside the vortex. Airborne vehicles also catch lift. The force is deliberately limited for handling. Each car's tyre grip comes from the surface at its position. Road sheen, fog, particles and sound use the local player sample. The street shader applies one wetness value across the visible street surface. It cannot display a sharp wet boundary on a distant road.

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

### Sample the weather

```ts
front.autoAdvance = true;
front.tornado.enabled = true;
front.tornado.strength = 0.85; // 0–1
front.snowFraction = 0; // use 1 for snow or an intermediate value for sleet
front.wind = 1.3;
front.advance(0);
const carWeather = front.weatherAt(50, 130);
function sampleRoad(x: number, z: number) {
  front.weatherAt(x, z, front.ground, carWeather);
  return {
    grip: 1 - 0.22 * carWeather.wetness - 0.34 * carWeather.cover,
    wind: new THREE.Vector3(carWeather.windX, carWeather.windY, carWeather.windZ),
  };
}
```

`front.weatherAt(x, z, y?, out?)` returns local rain, snow, wetness, cover, gust, tornado influence, cloud shadow and flash fractions plus three wind components in metres per second. The optional output object can be reused. `sky.localWeather` holds the latest camera sample or null. The existing `sky.effectiveRain` also includes background rain. A live cycle's snow drives the frozen fraction when present. Use `front.precipitationAt` for the combined rain and snow amount.

For a fixed-step game, set `front.autoAdvance = false` and update `front.time` and `front.center` on simulation ticks. Call `front.advance(0)` after moving the front and before sampling it. Surface memory stores 40 footprints at half-second intervals and decays over 20 seconds. Seeking backwards, jumping by over a second or regenerating clears this transient history. Persist or replay the history separately for a saved game that must restore the exact wet road.

The default tornado follows the central cell's lifecycle. Set `front.tornado.persistent = true` to hold the parent updraft for an encounter. `front.tornado.x`, `z`, `height` and `radius` are world metres. `windAt` on the tornado returns only its contribution. Use the full weather vector once for drag. Avoid adding the vortex twice.

## Rendering budgets

| Quality | Grid | Packed field | Ray steps | Linear scale | Pixel cap |
| --- | ---: | ---: | ---: | ---: | ---: |
| Phone | 56³ | 0.67 MiB | 42 | 64% | 320,000 |
| Balanced | 80³ | 1.95 MiB | 68 | 85% | 920,000 |
| Fine | 112³ | 5.36 MiB | 108 | 100% | 2,100,000 |

With a front, the same pixel caps apply. All three cells and rain share one march with 54, 84 or 126 steps respectively. The two smaller grids each use 56³ on Phone and Balanced or 80³ on Fine. Combined packed fields cost about 2.01, 3.29 and 9.27 MiB.

Storm fronts adapt by default. The budget uses GPU timestamps when available and frame times otherwise. Sustained pressure reduces linear resolution to 83%, 69% or 56% of the selected preset and ray samples to 90%, 75% or 58%. Recovery requires longer headroom. Lighting and probe refreshes slow under load while simulation and view rays continue each frame. Set `front.budget.targetMs = 1000 / 30` for a 30 fps target. For fixed-quality comparisons set `front.adaptive = false` or append `&adaptive=0` in Cloud Lab.

The field sizes exclude CPU staging arrays, shared noise textures and the half-float render target. Choose quality when constructing the formation. The lab defaults to Phone on low and phone tiers, Balanced on medium and Fine on high and ultra. Use `?tier=phone&backend=webgl` to check the fallback.

The CPU sculpts seeded lobes or curved shelves. A sweep from the dominant sun axis integrates density toward the light. A second integral estimates sky access. Two successive scattering estimates propagate light through neighbouring voxels, weighted by local density and direction. The shader combines this cache with angle-dependent light, skylight and atmospheric haze. Each cell also estimates how much sun its neighbours block. RGBA8 stores density, sunlight transmission, overhead visibility and an indirect light estimate. The cache refreshes synchronously on generation and after about two degrees of sun travel. Large grids can hitch when scrubbing sunlight. Camera motion and wind leave this cache intact.

The GPU intersects a world-space box, clips it against the scene, and integrates opacity front to back. Wind, buoyant displacement, height shear and rotation move the fine structure. The view ray exits early when transmission falls below 0.002. The bounded pass runs before fog and tone mapping. In the generator, a graduated sky filter and simplified ridge shading help separate the edges from the horizon.

## Limits and verification

- A sky accepts one local formation or one three-cell front. Lighting and shadowing follow coarse density. Convection and discharge timing are procedural. There is no fluid solver.
- Where world decks and a local volume overlap, each ray compares their representative depths and softens the transition. Interleaved cloud layers remain approximate. A second RG16F attachment costs four bytes per local pixel only when both paths run. Terrain shadowing modulates background colour and is approximate on emissive surfaces.
- A 20³ copy of each lit field feeds the reflection dome and sky irradiance probes. The sky environment refreshes periodically when storm time or camera position changes. Small turbulent details, the dust column and individual streaks are omitted from these captures. Dynamic light intensity follows shadow and flash between captures.
- World clouds now calibrate the mean weather mask before detail erosion. Coverage is not a screen-space percentage. Overlapping layers share one opacity-weighted reprojection estimate.
- Run `npm test -- tests/cloudFormation.test.ts tests/cloudSculpt.test.ts tests/cloudHistory.test.ts tests/cloudDecks.test.ts tests/cloudScatter.test.ts tests/stormModel.test.ts tests/cloudStormFront.test.ts tests/unifiedWeather.test.ts tests/tornado.test.ts tests/cloudDepthOrder.test.ts tests/curbsideLocalStorm.test.ts`. After `npm run build:demo`, run `node scripts/cloud-formation-smoke.mjs` in a GPU-enabled session with Playwright Chromium. On Linux a virtual display works with `xvfb-run -a`. The check exercises both backends, portrait and landscape, regeneration, flight, saved pixel alpha, storm seeking, lightning and crossings between wet and dry viewpoints. Run `node scripts/unified-weather-smoke.mjs` for tornado, snow and the Curbside grip checks. Set `CLOUD_SHOTS` to save captures.
