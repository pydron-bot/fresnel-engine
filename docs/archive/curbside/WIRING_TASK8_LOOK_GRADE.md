# Curbside look parity: how the grade, bloom, neon and paint are wired (6.8.0)

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

`ext/look-grade` shipped the pieces standalone; 6.8.0 wires them into Curbside. What is where:

## 1. The grade is the output pass's tone mapping
- Engine: `GamePipeline.create(scene, camera, { toneMapNode })` (`src/webgpu/game/gamePipeline.ts`) hands the node to
  `buildPost` (`PostOutputOptions.toneMap`, `src/webgpu/post/post.ts`), which replaces `renderOutput(color)` with
  `renderOutput(toneMap(color), NoToneMapping)` in the final view, on every tier (phone included): the node takes the
  linear HDR image and returns display-linear RGB; the sRGB transfer follows. Games without the option keep the
  renderer's tone mapping.
- `agxGradeNode` / `createAgxGradeUniforms` (`src/webgpu/grade/agxGrade.ts`, core): the original's `_cbAgx` +
  `CustomToneMapping`, its numbers in four vec4 uniforms. The node is built with the chain, so the load-time prewarm
  compiles it; per frame only `setExposure` moves.
- Curbside (`examples/curbside-city/curbsideLook.ts`): one grade on every map (the original's `look.json` is empty), the
  exposure by the hour from the sky keys (`sampleSky(...).exposure`), times the original's `exposureBoost`
  (`(1 + flash)(1 − 0.1 rain − 0.06 snow)`). `curbsideLookSettings(tier)` turns off every chain stage that would grade
  over it: Purkinje night look, the display grade, local tone mapping, auto exposure, the lens (vignette, grain,
  fringes), white balance and the post fog. Fog is three's linear `Fog` in the materials from the sky keys, as the
  original's; its CSS vignette sits over the view.

## 2. Bloom
- `EnergyBloomNode` gains a `'threshold'` mode (`src/webgpu/post/bloom.ts`): Curbside's `EnergyBloomPass` (soft knee
  threshold, firefly cap 64, 13-tap downsample on every level with per-box Karis weights, tent upsample spread by
  `radius` 1.15, additive composite). `GamePipeline` option `bloomThreshold: true`; `setBloomStrength` /
  `setBloomThreshold` move its uniforms only.
- On the tiers the original blooms on (its 'high' = the engine's high and ultra); off on medium, low and phone, as the
  original's phones. Ramp: threshold 2.9 → 0.82, strength 0.28 → 0.62 with the night (`curbsideBloomForNight`).

## 3. Neon in the wet road
- `NeonReflectRenderer` (`src/webgpu/grade/neonReflect.ts`, kit:urban), one additive instanced draw, on every tier,
  fed with the City's neon (`cityNeon.ts` sources). On high and ultra, where the screen-space reflections run on wet
  roads, they carry the wet part (the streaks keep the dry 0.13 share), so the two never double up.

## 4. Paint, roofs, shopfronts and rooftop neon
- `examples/curbside-city/cityPlan.ts`: a port of the original's per-building plan (`cityLots.ts`, `buildingPlans.ts`,
  `districts.ts`, `shopSigns.ts`, `cityMesh.ts` colours), pinned building by building against the original's own output
  (`tests/curbsideCityLook.test.ts`, fixture `tests/fixtures/curbsideCityLook1to1.json`).
- `examples/curbside-city/cityNeon.ts` draws it in four draws: roof caps (the roof colour inside the wall-paint rim),
  neon tubes and signs (`propMaterial`'s glow and animations), awnings (colour, stripes, lettering) and the additive
  halos. Tubes, awnings and halos are packed to what is near the camera.
- `MapCityBuilder` options `styledLotDressing: false` (no builder parapets, awnings, blade signs or neon trims on the
  district lots) and `lotWallColour` (the original's paint, its ±3% lightness and white civic walls).
