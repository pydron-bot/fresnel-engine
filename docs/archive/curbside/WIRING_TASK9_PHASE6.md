# Wiring Guide — Task 9: Phase 6 Environment & World Effects

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

> **Historical: wired into Curbside in 6.11.0** (see "Wired into Curbside" at the end). The rest (fireworks, searchlights, sprinklers and fountains, flyovers) was wired after 7.4.1 (`examples/curbside-city/worldFx.ts`, CHANGELOG Unreleased).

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
- Showcase page: `examples/features/weather-wet-streets/index.html` (`npm run dev` → `/examples/phase6-showcase/`).

---

## Wired into Curbside (after 6.10.0): what the game does, and corrections to the notes above

The glue is `examples/curbside-city/curbsidePhase6.ts` (tests: `tests/curbsidePhase6.test.ts`). Checked against the
original's `render/fxWeather.ts`, `render/fxDirector.ts`, `render/sceneLighting.ts`, `render/look.ts`,
`render/shaderLib.ts`, `render/island/islandPaving.ts`, `render/propBatch.ts` and `world/steamVents.ts`:

- **Weather:** `CurbsideWeather` wraps `WeatherCycle` (stepped on the frame's real dt, as `FxDirector` does), sets
  `snowShare` from the map (`snowShareFor`: Northridge only) and drives `WeatherSystem.drive()`. Correction: the
  exposure dip is `weatherExposureBoost(rain, snow /* falling */, flash)`, not `cover` (`FxDirector.update` passes
  `weather.snow`). Lighting: `GameSky.sunIntensity = rainSun(rain)` and `hemiIntensity = rainFill(rain)` before
  `sky.update`, then `sun.shadow.intensity = shadowStrength × rainShadow(rain)` after it (`rainBeforeSky` /
  `rainAfterSky`). The island shaders get the cycle's `wetness` (`setIslandEnv(sun, rain, cover, wetness)`), not the
  rain. `save()` / `restore()` are exposed; the original only carries the weather across a map crossing.
- **Puddles:** in the original they are part of the City streets' paving (`pWet`, `CITY_STREETS` only), so the port
  folds `puddleOverlayNode` into `island/islandPaving.ts`' colour (darkening) and emission (`pGlow`), reading the
  world's `ubHash` / `worldFbm` (the `noise` argument). No overlay mesh, no draw. `tyreSprayRate` is what
  `carFx.ts`' `sprayRate` already computes; it now gets the cycle's wetness.
- **See-through:** `addSeeThrough(material, uniforms)` (a `color`-slot shader feature that discards on the Bayer
  threshold) instead of `opacityNode` + `alphaTest` (which would also cut the shadow pass, which the original keeps).
  The original cuts only in the tilted view and only the City's buildings and props (`cityMesh.ts`); the port also
  cuts in its chase view. The forest's crowns (Northridge) open in every view with `addCanopyCut` (the original's
  `uCanopy`, `canopyCutRadius`).
- **World effects:** the steam tints come from `steamPuffColor` (`world/steamVents.ts`); fireworks, searchlights,
  sprinklers and flyovers are not wired by this pass. The swimmer / car rings are the original's `rippleGlows`
  (`drawWaterRings`, in the cars' glow batch).
