# Fresnel Effects File Format (`fresnel-effect` v1)

Shared public schema for the WebGPU compute runner, the CPU / WebGL 2 / Phone runner, the Studio effects designer (Studio Job 62), and CLI validators. Source of truth: [`src/experimental/effects/format.ts`](../../src/experimental/effects/format.ts).

## Design Rules

1. **Data only, zero private code.** An effect file (`EffectFile`) is plain JSON. All built-in effects (`campfire`, `waterfall_mist`, `fireworks`, `portal`) use this exact schema.
2. **Zero compiles in play.** One shader exists per `look.kind` (`shape`, `texture`, `flipbook`, `mesh`, `ribbon`). Changing colors, curves, behaviors, counts, or loading another effect updates buffers/uniforms only.
3. **Deterministic by `seed`.** The same `seed` yields the same start and simulation trace everywhere (CPU runner, WebGPU runner, Vitest).
4. **Pure TypeScript core.** `format.ts` imports zero Three.js, WebGPU, or DOM modules.

## Top-Level Structure

```ts
{
  format: 'fresnel-effect',
  version: 1,
  id: 'campfire',
  name: 'Campfire',
  seed: 1337,
  defaultWind?: [x, y, z],
  tierScale?: { phone: 0.25, high: 1.0, ultra: 1.5 },
  fields?: FieldSpec[],          // shared forces referenced by fieldId
  emitters: EmitterSpec[],       // one draw per enabled emitter
}
```

## Emitter Fields

- **Spawn & Timing:** `maxParticles`, `rate` (particles/s), `bursts[]` (`{ time, count: [min, max], repeat?, interval? }`), `duration` (`0` = continuous), `loop`, `delay`, `prewarm`.
- **Shape (`emitter.shape.kind`):**
  `point` | `line` | `disc` | `sphere` | `box` | `mesh` | `path`.
- **Motion:** `life: [min, max]`, `direction: [x, y, z]`, `speed: [min, max]`, `spread` (radians), `radialSpeed?: [min, max]`, `rotation?: [min, max]`, `speedOverLife?: LifeCurve`, `spin?: LifeCurve`.
- **Look (`emitter.look`):**
  - `kind`: `shape` | `texture` | `flipbook` | `mesh` | `ribbon`
  - `shape`: `soft` | `flame` | `smoke` | `spark` | `ring` | `glow` | `star` | `leaf` | `confetti` | `drop`
  - `orientation`: `camera` | `velocity` | `flat`
  - `shading`: `lit` | `glow`
  - `blend`: `normal` | `additive` | `premul`
  - `softDepthFade`, `refraction`, `sort`, `velocityStretch`, `noiseSpeed`, `noiseErosion`
- **Curves over life (`t ∈ [0, 1]`):**
  - `size: { keys: [{ t, v }], range?: [min, max] }`
  - `color: { stops: [{ t, rgb: [r, g, b] }], jitter?: [min, max] }`
  - `opacity: { keys: [{ t, v }], range?: [min, max] }`
  - Optional `light` (`LightCue`) and `sounds[]` (`SoundCue`) hung on the same timeline.
- **Behaviors (ordered, toggleable cards):**
  `gravity`, `drag`, `wind`, `turbulence` (`divergenceFree: true` avoids clumping), `swirl`, `attractor` (pull/push), `path`, `bounds` (`kill | wrap | clamp`), `bounce_ground`, `bounce_depth`, `kill_water`, `decal`, `sub_emit` (`birth | hit | death`).

## Tier Budgets

| Tier | Max Particles | Max Draws | Target ms | Default Scale |
|---|---:|---:|---:|---:|
| `phone` | 4,000 | 6 | 1.0 ms | `0.25×` |
| `low` | 12,000 | 12 | 1.2 ms | `0.45×` |
| `medium` | 35,000 | 24 | 1.4 ms | `0.70×` |
| `high` | 100,000 | 48 | 1.5 ms | `1.00×` |
| `ultra` | 500,000 | 96 | 3.0 ms | `1.50×` |

## Helpers for Studio (Job 62)

- `validateEffectFile(obj)` → `{ ok, errors }`
- `estimateEffectCost(file, tier)` → `{ peakParticles, drawCalls, estimatedBytes, estimatedMs, lights, subEmitDepthRisk, withinBudget }`
- `sampleLifeCurve(curve, t)` / `sampleColorCurve(curve, t)`
- `bakeLifeCurve(curve, 16)` / `bakeColorOpacityLut(color, opacity, 16)`
- `serializeEffectFile(file)` / `parseEffectFile(json)`
