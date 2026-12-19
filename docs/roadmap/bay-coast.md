# Bay Coast (`examples/bay/coast.ts`)

Standalone stylized coastal environment module for WebGPU and WebGL2 via `three/webgpu`, `three/tsl`, and `GamePipeline`.

## Usage

```ts
import { createCoast } from './bay/coast';

// Caller owns all scene lights; camera.far = 500 recommended.
const coast = createCoast(scene, camera, phone);

// Each frame:
// hour: 0..24 (18.0 aligns the sunset sun toward (-0.38, 0.23, -1))
// rain: 0..1
coast.update(dt, hour, rain);

// On teardown:
coast.dispose();
```

## What It Builds

- **Atmospheric sky**: Reuses Fresnel's Hillaire 2020 `buildAtmosphere(scene, NO_DEPTH)` scaled inside `camera.far = 500` (with its night sky meshes) and centered on the camera each frame.
- **Volumetric-style clouds**: Custom TSL back-side cloud dome (`NO_DEPTH`) using multi-layer parallax FBM noise (`fxNoise`) with Mie silver lining and rain coverage scaling (6 steps desktop, 3 steps phone).
- **Stylized turquoise ocean**: Polar radial disc at `y = -0.65` out to `r = 380` with `GERSTNER_WAVES` displacement damped smoothly inside the ground rectangle (`x: -90..90, z: -9..72, y = 0`), analytic land-SDF shallow turquoise tint and lapping shore foam, capillary ripples, `rainRippleSlope` impact rings, Schlick Fresnel sky reflection, subsurface crest glow, warm sun path glitter, and horizon aerial fade.
- **Distant rolling mountain islands**: Single merged mesh at `z < -90` with two atmospheric depth layers framing the left and right edges while leaving an expansive central horizon opening toward `-Z`.
- **Rain particles**: Reuses Fresnel's `WeatherSystem` (220 streaks on phone, 520 on desktop; snow disabled).

## Limitations

- **No planar reflections**: Uses analytic sky-gradient + sun-glow reflection instead of `reflector()` to avoid a second scene render pass (especially on phone).
- **Cloud dome vs. pipeline clouds**: Because `createCoast` takes no `GamePipeline` handle, it renders a lightweight TSL parallax cloud shell rather than `GameSky`'s post-chain Nubis ray-marcher (no cloud shadows cast onto caller land meshes).
- **No scene lights**: The module intentionally adds zero lights; the caller supplies directional/hemisphere/environment lighting matching `hour`.
- **Analytic shore SDF**: Shallow water, wave damping, and shore foam follow the fixed land rectangle `x: -90..90, z: -9..72`. Irregular coastlines would require a baked depth texture.
- **Fixed camera far envelope**: Sky (`432 m`), night sky (`422 m`), cloud dome (`408 m`), and ocean (`380 m`) are sized for `camera.far = 500`.
