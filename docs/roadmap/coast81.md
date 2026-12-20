# Milestone 8.1 — Fresnel Bay Coastal Water & Sky Reflections

Scope: `examples/bay/coast.ts` only. No extra render passes, no new textures, no camera or day-night time semantic changes, and no API changes (`CoastController`, `computeSunDirection`, `createCoast`).

## Changes in `examples/bay/coast.ts`

### 1. Synced Wind & Cloud Cover Uniforms
- Added reactive uniforms `uWind` and `uCloudCover`, updated in `applyState` from the exact same `wind` (`0.72 + r * 0.65`) and `cloudCov` (`0.45 + r * 0.35`) values passed to `atmosphere.update`.
- Updated `cloudMat.outputNode` to derive its slab threshold from `uCloudCover` (`0.834 - uCloudCover * 0.743`), matching the previous dry (`~0.50`) to rain (`~0.24`) behavior while keeping the ocean reflection shader locked to the same cloud cover.

### 2. Procedural Multiscale Wind Normals
- Replaced axis-aligned `sin`/`cos` micro ripples with non-orthogonal rotated directional wave slopes:
  - Coarse swell-chop octave (~11 m wavelength, direction `(-0.34, -0.94)`), distance-faded 90–240 m.
  - Mid cross-chop octave (~4.3 m wavelength, direction `(0.79, -0.61)`), phase-warped by octave 1 for natural asymmetry, distance-faded 45–160 m.
  - Fine capillary octave (~1.85 m wavelength, direction `(-0.88, 0.47)`), desktop only, distance-faded 22–88 m.
- Desktop also adds a 1-texel finite-difference slope from the existing 128×128 periodic `fxNoise` texture (faded 26–125 m) for organic, non-repeating wind chop.
- Wind normal amplitude scales with `uWind` and calms smoothly inside 0–6 m of the land SDF edge. Existing `rainRippleSlope` integration is unchanged.

### 3. Physically Grounded Specular & Fresnel Glint
- Updated Schlick Fresnel to water's physical IOR (`n = 1.333`, `F0 = 0.02`, exact `pow5` via multiplications to avoid `pow(0, x)` NaNs on WebGPU/WGSL).
- Replaced ad-hoc Blinn-Phong `pow` highlights with a dual-lobe Trowbridge-Reitz GGX specular term + lightweight Smith-Schlick visibility factor:
  - Broad base lobe whose roughness grows with `uWind`, `uRain`, and `viewDist` (25–260 m) so unresolved far ripples broaden smoothly into a stable sun path instead of aliasing.
  - Tight secondary Fresnel-weighted glint lobe for crisp sunlit sparkles on nearby wave facets.
  - Capped energy (`<= 9.0`), dimmed smoothly by sun horizon elevation, `uCloudCover`, `uRain`, and `uNight` (keeping subtle moon glints at night).

### 4. Coastal Shore Foam Breakup
- Domain-warped `shoreDist` with scrolling coarse `fxNoise` so swash waves scallop naturally instead of following the straight land-rectangle SDF.
- Combined two-scale `fxNoise` (coarse patches + fine counter-drifting lace) to break swash crests into organic bubbly bands, paired with a thin eroded wet-edge contact strip along the shore border.
- Scaled crest whitecaps by `uWind` and broke them up with the same reused two-scale noise. Foam tint adapts to sun elevation, cloud cover, rain, and night.

### 5. Sky & Cloud-Synced Water Reflections
- Mirrored the sky dome's Mie horizon glow and sun halo along the reflected ray `R` (with `sunDotR` clamped to `>= 0.0001` for WGSL `pow` safety).
- Projected `R` onto the cloud plane using the same `1.28 / max(ry + 0.16, 0.16)` mapping, drift `vec2(t * 0.018, t * 0.008)`, coverage threshold, and sunlit/shadow palette as `cloudMat` so water reflects drifting cloud cover matching the sky overhead.
- Desaturated sky reflection and dimmed diffuse water body luminance / SSS proportionally to `uCloudCover` and `uRain`, with subtle downward-reflection trough occlusion when `R.y < 0`.

## GPU & Phone Cost

- **Passes / textures**: 0 extra render passes, 0 new textures (reuses existing 128×128 R8 `field` texture).
- **Texture taps per ocean fragment** (excluding `rainRippleSlope`, which is 0 when dry):
  - **Phone**: 3 taps (`noiseCoarse`, `noiseFine`, 1 cloud reflection tap) + 2 analytic wave octaves.
  - **Desktop**: 6 taps (`noiseCoarse`, `noiseFine`, `nX`, `nZ`, 2 cloud reflection taps) + 3 analytic wave octaves.
- **Shader compatibility**: Uses only existing `three/tsl` r186 nodes already proven in `coast.ts`; avoids `dFdx`/`fwidth`, custom WGSL/GLSL, and unsafe `pow(0, x)` bases.

## Interface & Limitations

- **Interface**: Unchanged. Exports `CoastController`, `computeSunDirection(hour, out)`, and `createCoast(scene, camera, phone)`.
- **Limitations**:
  - Cloud reflections sample a planar 2D projection of the cloud field rather than raymarching the desktop 3D cloud volume, so parallax near the horizon differs slightly from overhead volumetric cloud silhouettes.
  - Sky reflection is analytic (`uSkyHorizon` / `uSkyZenith` + Mie glow + cloud layer) rather than sampling the full Hillaire LUT render target or planar reflection pass; harbour structures and terrain islands are not reflected in the water.
  - `uWind` and `uCloudCover` are still coupled internally to `rain` inside `applyState` (because `CoastController.update(dt, hour, rain)` is unchanged).
  - Shore foam and depth falloff use the analytic bay ground rectangle SDF (`x: -90..90, z: -9..72`) rather than a depth buffer or scene mesh heightfield.

## Harbour finishes

Choose **Options → Evening walk** for a low view down the quay. Set rain to zero and then to full to compare surface response. Lit window groups and ground projections appear as the sun sets.

Medium and above request three 1024 px WebP base colors for paving, cedar and asphalt generated with Antigravity Helium. The light response uses separate procedural tangent normals and roughness channels. The maps approximate relief and do not displace geometry. Phone and Low use a 64 px procedural color tile per finish and skip the image requests. Studio materials with authored maps take priority over the built-in finishes.

Use `surfaceTile('granite', 128)` from `fresnel-engine/experimental` for repeatable RGBA buffers. Mark only the color channel as sRGB. Sample roughness from green and decode normals from RGB. Use repeat wrapping and dispose textures at scene teardown.
