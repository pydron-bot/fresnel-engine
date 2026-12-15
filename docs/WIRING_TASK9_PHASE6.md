# Wiring Guide — Task 9: Phase 6 Environment & World Effects

Standalone 1:1 engine modules added on branch `ext/phase6-modules` (all exported from `src/index.ts`). None of these touch `examples/curbside-city/main.ts` or existing `src/vfx/*` files yet; wire them into Curbside with the exact calls below.

---

## 1. Weather Cycle (`src/world/weatherCycle.ts`)

```ts
import {
  WeatherCycle,
  SNOW_SHARE,
  rainSun,
  rainShadow,
  rainFill,
  weatherExposureBoost,
} from '../../src/index';

// Init (set snowShare = SNOW_SHARE on Northridge, 0 on City/Low Key/Sunbreak)
const weather = new WeatherCycle();
weather.snowShare = mapId === 'northridge' ? SNOW_SHARE : 0;

// Restore from save (automatically converts snow -> rain/wetness if map has snowShare === 0)
if (saved.weather) weather.restore(saved.weather);

// Per frame
weather.step(dt);
sunLight.intensity = baseSunIntensity * rainSun(weather.rain);
hemiLight.intensity = baseHemiIntensity * rainFill(weather.rain);
shadowStrength = baseShadowStrength * rainShadow(weather.rain);
exposure *= weatherExposureBoost(weather.rain, weather.cover, lightningFlash);

// On save
savePayload.weather = weather.save();
```

---

## 2. Wet Roads, Puddles & Lagarde Ripples (`src/world/puddles.ts`)

```ts
import { positionWorld, cameraPosition, float } from 'three/tsl';
import { createPuddleUniforms, puddleOverlayNode, tyreSprayRate } from '../../src/index';

// Once at road material creation (prewarmed via renderer.compileAsync)
const puddleU = createPuddleUniforms();
const puddleOut = puddleOverlayNode(
  positionWorld.xz,
  cameraPosition.sub(positionWorld),
  baseRoadColorNode,
  gutterMaskNode, // or float(1.0) on roads
  puddleU,
);
roadMat.colorNode = puddleOut.color;
roadMat.emissiveNode = puddleOut.emissive;

// Per frame
puddleU.uWetness.value = weather.wetness;
puddleU.uRain.value = weather.rain;
puddleU.uTime.value = elapsedSeconds;
puddleU.uNight.value = nightAmount;
puddleU.uSunDir.value.copy(sunDir);
puddleU.uSkyTint.value.copy(skyTint);
puddleU.uLampColor.value.copy(lampTint);

// Per vehicle tyre spray emission rate
const sprayPerSec = tyreSprayRate(carSpeedMs, weather.wetness);
```

---

## 3. Building & Canopy See-Through Occlusion (`src/render/seeThrough.ts`)

```ts
import {
  createSeeThroughUniforms,
  seeThroughAlphaNode,
  seeThroughRadius,
  canopyCutRadius,
} from '../../src/index';

// Attach to building & tree-canopy MeshStandardNodeMaterials (alphaTest: 0.5)
const seeU = createSeeThroughUniforms();
buildingMat.opacityNode = seeThroughAlphaNode(seeU);

// Per frame (top-down / chase modes; pass enabled = false in 1P/hood views)
seeU.update(!isFirstPerson, playerPos, camera.position, inCar, vehicleReach);

// For tree canopies (optional separate uniform instance):
canopySeeU.uSeeThrough.value.set(playerPos.x, playerPos.y + 1.0, playerPos.z, canopyCutRadius(inCar, playerSpeedMs));
```

---

## 4. Signature World Effects (`src/world/worldEffects.ts`)

```ts
import {
  fireworksLevel,
  FIREWORKS_COLOURS,
  searchlightHeading,
  sprinklerOn,
  sprinklerAngle,
  flyoverHours,
  FLYOVER_SPECS,
  STREET_MOOD,
  steamTintForDistrict,
  waterRippleFrame,
} from '../../src/index';

// Midnight fireworks envelope (23:30 - 00:45)
const fwEnvelope = fireworksLevel(hour);

// Rooftop searchlight yaw
beamMesh.rotation.y = searchlightHeading(spec, elapsedSeconds);

// Park sprinklers
sprinklerJet.visible = sprinklerOn(spec.phase, elapsedSeconds);
sprinklerJet.rotation.y = sprinklerAngle(spec.facing, spec.phase, elapsedSeconds);

// Daytime flyovers (07:00 - 18:30)
if (flyoverHours(hour)) { /* step plane/blimp/bomber using FLYOVER_SPECS */ }

// Rain umbrellas & hurry threshold
const hurried = weather.rain >= STREET_MOOD.hurryRain;
const shelter = weather.rain >= STREET_MOOD.shelterRain;

// Road steam vents
const [sr, sg, sb] = steamTintForDistrict(districtId, ventIndex);

// Swimmer / floating car water rings (phaseIndex 0 and 1)
const ring0 = waterRippleFrame(elapsedSeconds, 0, bodyRadius, nightAmount);
```

## 5. Prewarm & Phone Budget
- `puddleOverlayNode` and `seeThroughAlphaNode` are pure TSL nodes compiled during `renderer.compileAsync(scene, camera)` — zero extra render passes or draw calls on Phone tier.
- Showcase page: `examples/phase6-showcase/index.html` (`npm run dev` → `/examples/phase6-showcase/`).
