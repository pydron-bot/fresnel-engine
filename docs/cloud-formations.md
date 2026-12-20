# Cloud formations

[Open the generator](https://deeek.org/fresnel-engine/cloud-lab/formations.html) · [Fly through the weather decks](https://deeek.org/fresnel-engine/cloud-lab/index.html?tour=1)

Use a formation when a scene needs one recognizable cloud that holds up from multiple angles. Use the weather decks for a sky that extends to the horizon. Both use the same sun direction, sky palette, procedural volume textures and scene depth.

## Direct a shot

- Drag to orbit, pinch or scroll to zoom. Choose a shape, then roll the die to change its seed. **Adjust** accepts a specific unsigned 32-bit seed.
- **Fly through** takes a 21-second trip through the centre of the box. Some seeds leave a gap there. Orbit before starting to change the approach. Tap again or drag to stop.
- Try [backlit anvil](https://deeek.org/fresnel-engine/cloud-lab/formations.html?shape=anvil&light=rim&seed=18), [rotating wall cloud](https://deeek.org/fresnel-engine/cloud-lab/formations.html?shape=supercell&seed=4&light=gold) and [mountain waves](https://deeek.org/fresnel-engine/cloud-lab/formations.html?shape=lenticular&seed=1&light=day).
- **Pause** stops cloud motion. **Copy link** saves the shape, seed, animation time, quality, light, sliders and orbit. For a repeatable still, pause before copying. The scripted flight is temporary. Add `&ui=0` to hide controls.
- **Scene PNG** saves the canvas without controls. **Transparent PNG** rerenders the cloud alone with no scene occlusion, then converts linear scattering and transmission to straight-alpha sRGB. Frame the cloud before exporting. Quality and viewport size affect resolution. Large captures are bounded to about 2.1 million pixels.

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

## Rendering budgets

| Quality | Grid | Packed field | Ray steps | Linear scale | Pixel cap |
| --- | ---: | ---: | ---: | ---: | ---: |
| Phone | 56³ | 0.67 MiB | 42 | 64% | 320,000 |
| Balanced | 80³ | 1.95 MiB | 68 | 85% | 920,000 |
| Fine | 112³ | 5.36 MiB | 108 | 100% | 2,100,000 |

The field sizes exclude CPU staging arrays, shared noise textures and the half-float render target. Choose quality when constructing the formation. The lab defaults to Phone on low and phone tiers, Balanced on medium and Fine on high and ultra. Use `?tier=phone&backend=webgl` to check the fallback.

The CPU sculpts seeded lobes or curved shelves. A sweep from the dominant sun axis integrates density toward the light. A second integral estimates sky access. Separable filtering spreads energy from illuminated droplets into neighbouring cells. RGBA8 stores density, sunlight transmission, overhead visibility and an indirect light estimate. The cache refreshes synchronously on generation and after about two degrees of sun travel. Large grids can hitch when scrubbing sunlight. Camera motion and wind leave this cache intact.

The GPU intersects a world-space box, clips it against the scene, and integrates opacity front to back. Wind, buoyant displacement, height shear and rotation move the fine structure. The view ray exits early when transmission falls below 0.002. The bounded pass runs before fog and tone mapping. In the generator, a graduated sky filter and simplified ridge shading help separate the edges from the horizon.

## Limits and verification

- This release supports one local formation. Its light and shadow follow the coarse field. The animated detail is procedural. The generator does not solve fluid dynamics or produce precipitation.
- If distant decks are enabled, the local formation composites in front of them. Keep the two volumes separated. Reflections, sky probes and weather effects still use the world decks. Terrain shadowing modulates background colour and is approximate on emissive surfaces.
- World clouds now calibrate the mean weather mask before detail erosion. Coverage is not a screen-space percentage. Overlapping layers share one opacity-weighted reprojection estimate.
- Run `npm test -- tests/cloudFormation.test.ts tests/cloudSculpt.test.ts tests/cloudHistory.test.ts tests/cloudDecks.test.ts`. After `npm run build:demo`, run `node scripts/cloud-formation-smoke.mjs` in a GPU-enabled session with Playwright Chromium. On Linux a virtual display works with `xvfb-run -a`. The check exercises both backends, portrait and landscape, regeneration, flight and saved pixel alpha. Set `CLOUD_SHOTS` to save captures.
