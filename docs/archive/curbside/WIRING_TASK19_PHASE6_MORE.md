# Wiring Guide — Task 19: Phase 6 Remaining Modules (`ext/phase6-more`)

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

> **Historical: wired into Curbside in 6.11.0** (see "Wired into Curbside" at the end). The `examples/phase6-more/` preview page was retired in 6.24.0: its lamp streaks and steam vents are on the Night streets feature page, and its water is on Water that reacts.

This branch adds three standalone, prewarmed engine modules with 1:1 fixtures against Original Curbside (`tests/fixtures/curbsidePhase6More1to1.json`, verified in `tests/phase6More1to1.test.ts`), plus the live showcase at `examples/phase6-more/`. No existing Curbside files were modified.

---

## 1. Street-Lamp Light Pools & Wet-Road Streaks (`src/world/lampStreaks.ts`, `kit:urban`)

1:1 port of Original Curbside's `world/lampField.ts`, `render/shaderLib.ts` (`ubLampTerm`), and `render/island/islandPaving.ts` (`pDamp`, `pGlint`):
- Analytic sodium pool (`#ffb866`, `UB_LAMP_H = 5.62 m`, `LAMP_REACH2 = 132 m²`) + asymmetric wet-road streak (`3.6 m` toward the camera, `1.3 m` away, `0.4 m` across).
- Rendered in **1 additive instanced draw** at night (`0` draws by day).

### Exact Curbside Wiring (`examples/curbside-city/main.ts`)

```ts
import { LampStreakOverlay, type LampHead } from '../../src/index';

// 1. After building the map, collect lamp head positions from the map's street-lamp props:
const lampHeads: LampHead[] = cityMap.lamps.map((l) => ({ x: l.x, z: l.z }));
const lampStreaks = new LampStreakOverlay(lampHeads, tier === 'phone' ? 64 : 256);
scene.add(lampStreaks.mesh);

// 2. Include in prewarm (compiles shader once at load, 0 mid-game stalls):
const restoreStreaks = lampStreaks.forPrewarm();
await pipeline.prewarm(scene, camera);
restoreStreaks();

// 3. Per frame (after updating time-of-day `night` in [0, 1] and weather `wetness` in [0, 1]):
//    Low Key uses `lampStreaks.uniforms.uLkWet.value = 1.0` (wet coastal air).
lampStreaks.update(camera, night, weather.state.wetness, tier === 'phone' ? 75 : 115);

// 4. On map switch / dispose:
lampStreaks.dispose();
```

---

## 2. Ground Steam Vents & Manhole Steam (`src/world/steamVents.ts`, `kit:urban`)

1:1 port of Original Curbside's `world/steamVents.ts` and `render/steamLook.ts`:
- `planSteamVents(citySeed)` places the exact 118 deterministic road-lattice manhole sites (`BLOCKS_PER_SIDE = 16`, `BLOCK_SIZE = 64`, `ODDS = 0.25`, `clear = 12 m`).
- Night-only emission (`night >= 0.1`, `STEAM_EVERY = 0.18 s`, no cold/temperature scaling).
- District-tinted wisps (`arts` alternating pink/cyan, `downtown` cyan, others warm sodium).
- Rendered in **1 instanced soft-billboard draw** at night (`0` draws by day).

### Exact Curbside Wiring (`examples/curbside-city/main.ts`)

```ts
import { planSteamVents, SteamVentRenderer } from '../../src/index';

// 1. Only on the main City map (skip on Low Key / Northridge / Test Lake):
const steamVents = mapId === 'city'
  ? new SteamVentRenderer(planSteamVents(citySeed), tier === 'phone' ? 64 : 192)
  : null;
if (steamVents) scene.add(steamVents.mesh);

// 2. Include in prewarm:
const restoreSteam = steamVents?.forPrewarm();
await pipeline.prewarm(scene, camera);
restoreSteam?.();

// 3. Per frame:
steamVents?.update(dt, playerPos.x, playerPos.z, night, { windX, windZ });

// 4. On map switch / dispose:
steamVents?.dispose();
```

---

## 3. Multi-Body Water Disturbers (`src/webgpu/water/disturbers.ts`, `core`)

Generic multi-body water displacement built on `WakeField` (`water.ts`) and `OceanWakeSource` (`ocean.ts`):
- Volume-conserving sphere displacement (`volumeInSphere`, adapted from `github.com/jeantimex/webgpu-water`, MIT, `Copyright (c) 2026 Su`) + 2D wave-equation height/foam field snapped to whole texels.
- Runs identically on **WebGPU and WebGL 2** via a `DataTexture` (`128²` on high/ultra, `64²` on phone/low).
- Tier-capped body count (`WATER_DISTURBER_CAPS`: `phone: 4`, `low: 6`, `medium: 10`, `high: 16`, `ultra: 24`).
- `onSplash` callback fires `{ id, x, y, z, intensity, kind: 'entry' | 'wake' }` for feeding into `EffectsSystem` or `ParticleSystem`.

### Exact Curbside Wiring (Low Key Ocean & Test Lake)

```ts
import { WaterDisturbers, type WaterBodyInput } from '../../src/index';

// 1. Create once per water map (Low Key sea or Test Lake):
const waterDisturbers = new WaterDisturbers({ tier, span: 48, waterY: 0 });
waterDisturbers.onSplash((ev) => {
  // Feed into Particles / EffectsSystem / water splash SFX
  splashEmitter.emit(ev.x, ev.y, ev.z, ev.intensity, ev.kind);
});

// 2a. Attach to CrestOcean (Low Key sea):
const oceanMesh = ocean.createMesh({ size: 512, segments: 96, wake: waterDisturbers.asOceanWakeSource() });

// 2b. Or attach to Lake water (`water.ts`):
//     pass `wake: waterDisturbers.wake` to `buildWater(...)` / `water.setWake(waterDisturbers.wake)`

// 3. Per frame, gather active vehicles + swimming player near water:
const bodies: WaterBodyInput[] = [];
if (playerInOrNearWater) {
  bodies.push({ id: 'player', x: player.x, y: player.y, z: player.z, radius: 0.55 });
}
for (const car of activeCarsNearWater) {
  bodies.push({ id: `car-${car.id}`, x: car.x, y: car.y, z: car.z, radius: 1.45 });
}
waterDisturbers.step(dt, focusX, focusZ, bodies);
```

---

## 4. Rain on Screen / Windshield Audit

Audited Original Curbside (`/tmp/curbside-orig/src/`) thoroughly:
- `src/render/fxWeather.ts`: 3D world-space rain streaks (`MAX_DROPS`) and ground splash rings only.
- `src/render/post.ts`: AgX tone map, Curbside colour grade, EnergyBloom, and CSS vignette only.
- **Finding:** Original Curbside has **no screen-space raindrop or windshield-droplet post-processing shader**. Per Task 19 instructions ("if the original has it — check, and port it if so"), none was invented.

---

## Wired into Curbside (after 6.10.0): what the game does, and corrections to the notes above

- **Lamp streaks:** the original draws them in the City paving's own shader (`pLampGlints` × the night damp's
  `pSheen` × (0.55 + 0.6 × wetness)), not as an overlay, so the port does the same: `lampGlints(wp.xz)` reads the
  world lamp table (`worldLight.lampGrid`, already filled by `useLampField`) inside `island/islandPaving.ts`' emission.
  0 draws, 0 by day. `LampStreakOverlay` stays for games without such a road material (it no longer adds a second lamp
  pool: the road's material already takes the lamps' light). Correction: there is no `uLkWet = 1` special case for
  Low Key: `LK_WET` is a look slider (default 1) and only the City's streets have the damp.
- **Steam vents:** `planSteamVents(seed)` places the City's vents on the original's 64 m lattice; they puff into the
  shared soft particles (`ParticleSystem`, as the original's `Effects.emitSteam`) rather than a `SteamVentRenderer`
  draw of their own: no draw by day, none extra at night. The map builder's own road steam (`city-steam-vents`) is
  removed. Correction: the original plans them on every map (`new SteamLook(effects, planSteamVents(city.seed))`
  whatever the map; on Low Key the lattice falls on a car park at (−61, −38)), so the port does too.
- **Water disturbers:** the original's bodies on the water are its two rings per swimmer / sinking car / shark / buoy
  (`render/island/ripples.ts`, glow sprites) and its splash events. The port draws those rings (`drawWaterRings`) and
  also runs `WaterDisturbers` for the player, their car and traffic over the island ground's sea and lakes; the
  field's texture is read by `island/islandGround.ts`' water (`islandWake`: slope, shade, foam). Module fixes: the
  field is half-float (32-bit float textures are not linearly filterable on every device), idle steps do no work and
  upload nothing, buffers are reused. Splashes become spray (`splashSpray`).
