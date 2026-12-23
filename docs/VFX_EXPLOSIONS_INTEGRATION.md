# Explosions, fire and smoke: integrating `EffectsSystem` into Curbside

`src/vfx/effects.ts` (`EffectsSystem`), `explosions.ts`, `fire.ts`, `smoke.ts` and `fxParticles.ts`, drawn in the post
chain's late layer (`src/webgpu/post/lateLayer.ts`). The demo is `examples/features/explosions/`.

> **6.9.0:** wired into Curbside, with the SFX Lab flipbooks (`docs/archive/engine/SFXLAB_SPIKE.md`'s hybrid):
> `examples/curbside-city/curbsideFx.ts` (see the 6.9.0 changelog). The note below is the plan it followed.

This note lists the calls Curbside would make instead of what it did before.

## What Curbside does today

| Where | What it draws |
| --- | --- |
| `examples/curbside-city/carDamage.ts` `explosion()` | a car going up: `particles.burst` ×2 (40 additive "fireball" orbs, 28 white sparks), 14 dark smoke puffs, a 14-puff dust ring, 22 embers, `flashes.flash`, a `scorch` decal, `carDebris.burst` (`debris.glb` parts) + `debris.spawnExplosion` chunks |
| `carDamage.ts` `stepFx()` | damaged / burning / wrecked cars: additive flame orbs, grey→black smoke puffs, embers, `flashes.addFrameLight` (≤ 12 fire lights) |
| `examples/curbside-city/weapons.ts` `explode()` | grenade / rocket / C4: `flashes.flash`, `particles.burst` ×2, `debris.spawnExplosion`, `scorch`, `spawnRingWave` |
| `src/vfx/particles.ts` `ParticleSystem` | the shared pools: flat soft-smoke and radial-glow sprites (2 draws), in the main scene pass, so they write velocity and enter the TAA history |
| `src/vfx/streetEffects.ts`, `destruction.ts` | sparks, dust rings, puffs, rubble for knocked props and wall breaches (not explosions: leave them) |

## The replacement

Setup, once (next to `new CurbsideCarDamage(...)`, before `prewarmCurbside` / `pipeline.prewarm`):

```ts
import { EffectsSystem, decalSinkFrom, type FxLightSink } from '../../src/index';

// Curbside keeps its analytic lights: map the sink onto its BlastFlashes / DynamicFlashLights (`flashes`).
const fxLights: FxLightSink = {
  pulse: (x, y, z, color, intensity, radius, seconds) => flashes.flash(x, y, z, color, intensity, radius, seconds, 'fire'),
  frameLight: (x, y, z, color, intensity, radius, key) => flashes.addFrameLight(x, y, z, color, intensity, radius, 'fire', key),
};
const fx = new EffectsSystem({ tier: pipeline.tier, lights: fxLights, decals: decalSinkFrom(decals) });
pipeline.setLateLayer(fx);
```

On a tier change, make a new `EffectsSystem` for the new tier and attach it. The tier change already rebuilds the post
chain and runs a prewarm, so this compiles nothing extra mid-game.

Every frame, before `pipeline.render`:

```ts
fx.setLighting(sky.sunDir, sky.sunColor, sky.skyZenith, sky.night);
fx.setWind(windX, windZ);
fx.setRain(weather.rainIntensity);
fx.update(dt, camera);
```

| Today | With `EffectsSystem` |
| --- | --- |
| `carDamage.explosion(x, z, y, paintHex)`: bursts, puffs, ring, embers, flash, scorch | `fx.explosions.spawn(x, y, z, { scale: 1, ground: y, debris: darkened paint })`. **Keep** `carDebris.burst(...)`: the `debris.glb` doors, hoods and wheels are real meshes, which the particle debris doesn't replace. Drop the `debris.spawnExplosion` dark chunks (the explosion's CHUNK particles take their place) |
| `stepFx` flames / smoke / embers / fire light per burning car | per car, keep a fire handle: `h = fx.fires.start(hx, y + 1.2, hz, { size: 1.6 })` when `damageFxRates(...).fire` becomes > 0; `fx.fires.move(h, …)` every frame (follows the hood); `fx.fires.setIntensity(h, rates.fire / maxRate)`; `fx.fires.stop(h)` when it stops burning. For a wreck, `size: 3` at the car's centre, plus `fx.smoke.column(x, y + 1.4, z, { seconds: 25, darkness: 0.95, rate: 4 })` for the original's 25 s smoulder. Light smoke before the fire (60% health): `fx.smoke.puff(hx, y + 1.25, hz, 0.8, 0.35, 1.8)` at the original's rate |
| `weapons.explode(center, kind, hex)` bursts, ring, chunks | `fx.explosions.spawn(center.x, center.y, center.z, { scale: BLASTS[kind].radius / 9, smokeSeconds: kind === 'rocket' ? 6 : 4 })`. Keep the gameplay parts (`blastPeople`, `onBlast`, the shake). The explosion's scorch, flash and ring take over from `decals.spawn`, `flashes.flash` and `spawnRingWave` |
| molotov fire pools | `fx.fires.start(x, y, z, { size: reach })` per pool, `stop` when it goes out |
| smoke grenade cloud (visual) | `fx.smoke.column(x, y, z, { seconds: cloudLife, darkness: 0.05, rate: 14, scale: 1.4 })`. The sight query (`inCloud`, `blocksSight`) is gameplay and stays in `weapons.ts` |

What then can go: `carDamage.ts`'s `particles.emit`/`burst` calls and `embers()`, and `weapons.ts`'s explosion bursts.
`ParticleSystem` stays for the effects that aren't explosions, fire or smoke (nitro flames, tyre smoke, water spray),
until those move as well.

## Budget (measured)

Measured in `examples/features/explosions/` on a Quadro P1000 (Chrome 153, headed on Xvfb, 1280×720), from `pipeline.stats`
(all passes), idle against the burning wreck:

| Tier | Effects draws while active | Idle | Particle pool | Late-pass resolution |
| --- | --- | --- | --- | --- |
| phone | **+1** (238 → 239), WebGPU and WebGL 2 | 0 | 384 | 0.5 |
| low | +1 | 0 | 512 | 0.6 |
| medium | +1 (not re-measured after the single-pass fix below; same path as phone) | 0 | 900 | 0.75 |
| high | +1 (361 → 362), WebGPU and WebGL 2 | +1 (the heat-haze scene-colour copy, every frame; 360 with `?haze=0`) | 1600 | 1 |
| ultra | +1 | +1 | 2400 | 1 |

(Low and ultra were not measured separately: same code path as phone and high.) The scorch goes to the game's
`DecalSystem`, which costs its own draw while any decal is alive, as it already does in Curbside.

On phone the effects add **1 draw while anything is burning and 0 when idle** (the late pass skips itself). Curbside's
phone frame is 153–158 draws in the smoke test, and the 165 budget leaves room for it. Replacing the old effects also
removes up to 2 `ParticleSystem` draws while they are active. Today's car explosion in the showcase (`?legacy=1`) adds
2–5 draws: the two particle pools plus debris.

## Before / after

Same scene, camera and timing; `?legacy=1` runs Curbside's `CurbsideCarDamage.explosion` on the shared
`ParticleSystem` (the "before"). It is lit by the showcase's lights, not Curbside's analytic flashes, so the "before"
lacks Curbside's flash on the walls.

| | 0.15 s | 1.5 s |
| --- | --- | --- |
| before | ![](vfx/before-car-0.15s.jpg) | ![](vfx/before-car-1.5s.jpg) |
| after | ![](vfx/after-car-0.15s.jpg) | ![](vfx/after-car-1.5s.jpg) |

More: `vfx/after-car-4s.jpg` (the smoke column), `vfx/after-chain-high.jpg` and `vfx/after-chain-phone.jpg` (the chain
on high and phone), `vfx/after-wreck.jpg` (burning wreck), `vfx/after-rain-night-webgl.jpg` (fire in rain at night,
WebGL 2).
