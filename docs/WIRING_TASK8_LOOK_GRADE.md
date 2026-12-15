# Wiring Guide — Task 8: Curbside AgX Grade, EnergyBloom & NeonReflect (`ext/look-grade`)

None of `examples/curbside-city/main.ts`, `src/webgpu/post/*`, or `src/webgpu/game/gamePipeline.ts` were modified on this branch. When ready to wire into Curbside:

## 1. Replace Output Tone Mapping with `agxGradeNode`
In `examples/curbside-city/main.ts` (and/or inside `GamePipeline`'s output stage):
```ts
import {
  agxGradeNode,
  createAgxGradeUniforms,
  DEFAULT_AGX_GRADE_TUNING,
  sampleGradeTimePreset,
} from '../../src/index';

const gradeUniforms = createAgxGradeUniforms(DEFAULT_AGX_GRADE_TUNING);

// Disable stock tone mapping on the pipeline and apply the 1:1 Curbside AgX + Grade stage:
pipeline.set('toneMap', 'none');
pipeline.addPostEffect('curbside-agx-grade', (input, ctx) => agxGradeNode(ctx.toLinear(input), gradeUniforms), 10);

// Each frame (after updating `clock.hour` / `sky`):
const tod = sampleGradeTimePreset(clock.hour);
gradeUniforms.setExposure(tod.exposure * look.exposure);
```

## 2. Dynamic Day→Night `CurbsideEnergyBloom`
```ts
import { curbsideBloomForNight, CurbsideEnergyBloom } from '../../src/index';

// Option A: Drive existing GamePipeline bloom strength/threshold from the 1:1 night ramp:
const { threshold, strength } = curbsideBloomForNight(sky.night, look.bloom);
pipeline.setBloom(strength);

// Option B: Use the standalone 6-mip Karis-weighted `CurbsideEnergyBloom` before `agxGradeNode`:
const energyBloom = new CurbsideEnergyBloom();
energyBloom.setNight(sky.night, look.bloom);
energyBloom.render(pipeline.renderer, hdrSceneTexture, width, height);
```

## 3. Source-Projected Wet-Road `NeonReflectRenderer`
```ts
import { NeonReflectRenderer, packNeonSources } from '../../src/index';

const neonSources = packNeonSources(collectedShopAndRoofNeons);
const neonReflect = new NeonReflectRenderer(512);
scene.add(neonReflect.mesh);
pipeline.registerPrewarm(neonReflect.mesh); // prewarmed (1 draw call)

// Each render frame:
neonReflect.update(neonSources, camera.position, sky.night, weather.wetness, look.neonReflect);
```

## 4. Building & Shopfront Neon Trims
Use `examples/curbside-city/lookData.ts` (`DISTRICT_SHOP_NEON`, `SHOP_NEON_COLOURS`, `ROOF_NEON_BY_DISTRICT`, `NEON_GEOMETRY_CONSTANTS`, `ISLAND_SIGN_NEON_PALETTE`) in `cityMap.ts` / `cityMesh` builders to replace the 5-colour `NEON_TRIM_COLORS` with per-district palettes, street-facing awning/roof/corner tubes, leaning roof signs, and additive halos.
