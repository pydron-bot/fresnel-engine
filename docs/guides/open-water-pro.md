# Open Water Pro (`fresnel-engine/experimental`)

Opt-in ocean upgrade built directly on top of **`StormSea`** (`src/webgpu/water/stormSea.ts`) — no fourth sea class beside it, zero download cost for games that do not import `openWaterPro`.

## Tier Behaviour

| Tier / Backend | Waves | Foam & Shore | Optics & Underwater | Floaters |
| --- | --- | --- | --- | --- |
| `phone` or WebGL 2 | Classic `StormSea` 6-wave Gerstner + scrolling normal ripples | Classic surf/crest foam + `ShoreSprayEmitter` | Snell's window + light shafts + marine snow + split waterline & lens drops | `0`–`32` fallback |
| `high` WebGPU | Shared Gerstner swell + **2×128² Stockham FFT cascades** (`47 m`, `13.7 m`) | Snell shore refraction, rolling breakers, Langmuir wind streaks, spray & wet stone/sand | Beer-Lambert absorption, chromatic caustics, thin-crest SSS, Toksvig/Dupuy-Bruneton GGX glints | `256` GPU floaters (3 draws) |
| `ultra` WebGPU | Shared Gerstner swell + **3 cascades** (`256² @ 53 m`, `128² @ 14.9 m`, `128² @ 4.3 m`) | Same + higher capillary crest resolution | Same + full-detail bent refraction if a prepass texture is supplied | `512` GPU floaters (3 draws) |

## Quick Recipe

```ts
import { OpenWaterPro, applyWetShoreAlbedo, applyWetRockAlbedo, applySubmergedCaustics } from 'fresnel-engine/experimental';

const water = new OpenWaterPro(renderer, {
  tier, // 'phone' | 'high' | 'ultra'
  windAngle: 32,
  level: 0,
  clipLand: true,
  depthAt: (x, z) => /* metres positive underwater, negative on land */,
  shelterAt: (x, z) => /* 1 open sea .. 0 sheltered */,
  barriers: [
    { x: 18, z: -6, nx: -1, nz: 0, height: 0.4, width: 6 },
  ],
  floaterCount: tier === 'ultra' ? 512 : tier === 'high' ? 256 : 0,
  allowFloaterAt: (x, z) => depthAt(x, z) > 3.5,
  hullCutout: true,
  kelvinWake: true,
});

scene.add(camera);       // required so camera-locked waterline & lens-drop overlay renders
scene.add(water.group);
water.attachCamera(camera); // waterline split + surfacing lens runoff drops

// Optional: colour your beach/rock/seabed materials with the matching helpers:
//   applyWetShoreAlbedo(baseCol, baseRough, positionWorld.y, positionWorld.xz, time, state)
//   applyWetRockAlbedo(baseCol, baseRough, positionWorld.y, state)
//   applySubmergedCaustics(baseCol, positionWorld, 0, time, sunDir, sunColor)

// Every frame before renderer.render(scene, camera):
water.sea.state = seaState; // 0 calm .. 1 storm
water.sea.setLighting({ sunDir, sunColor, horizon, zenith });
water.update(renderer, dt, camera, sunDir, boatPose);
```

## CPU / GPU Physics Agreement

`StormSea` owns the long-wave Gerstner swell (`λ ≥ 5.3 m`, main swell `≥ 17 m`). `FftWaveCascades` covers short mid/capillary detail (`0.06–21 m` via smooth `lambdaBandWeight`). Because both the CPU `sea.sample(x, z)` and GPU vertices evaluate the exact same Gerstner swell, boat hulls and buoys agree with the drawn long-wave surface within **< 1 cm** calm and **< 2.5 cm** storm (`tests/openWaterPro.test.ts`).

## Showcase

Open `examples/features/open-water/index.html`:
- `?scene=sea|island|boat|underwater` — four plain benchmark scenes (open sea from above, small island with boulders & beach/quay, moving boat with 8 buoys & dry cockpit, underwater with Snell's window & god rays)
- `?mode=old|new` — exact same-camera comparison against classic `StormSea`
- `?time=noon|lowsun|storm|night`, `?state=0..1`, `?tier=phone|high|ultra`, `?backend=webgpu|webgl`
