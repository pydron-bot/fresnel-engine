# Roadmap Tracks 12 & 13: Experimental Vehicles and Weather

These opt-in modules live under `src/experimental/` and reuse the stock vehicle integrator
(`src/physics/arcadeVehicle.ts`) and lighting helpers (`src/world/weatherCycle.ts`) without
modifying stock physics or games.

## 1. Per-Wheel Load Transfer and Mixed Wet Grip

`src/experimental/roadConditions.ts` provides optional four-wheel normal load transfer and
mixed-surface combined traction forces on top of the existing `roadConditions()` and
`slipForces()` helpers.

```ts
import {
  DEFAULT_WHEEL_LAYOUT,
  computeWheelLoads,
  solveFourWheelGrip,
} from '../src/experimental/roadConditions';

// Braking at 6 m/s² while turning slightly left (+2 m/s² lateral).
const loads = computeWheelLoads(-6, 2, DEFAULT_WHEEL_LAYOUT);

// Split-mu braking: dry left wheels, wet right wheels.
const forces = solveFourWheelGrip(loads, {
  fl: { forward: 12, lateral: 0, tread: 0, surfaceMu: 1.0, wetGrip: 0.55, wetness: 0 },
  fr: { forward: 12, lateral: 0, tread: 0, surfaceMu: 1.0, wetGrip: 0.55, wetness: 1 },
  rl: { forward: 12, lateral: 0, tread: 0, surfaceMu: 1.0, wetGrip: 0.55, wetness: 0 },
  rr: { forward: 12, lateral: 0, tread: 0, surfaceMu: 1.0, wetGrip: 0.55, wetness: 1 },
});
```

- Pass `airborne = true` to `computeWheelLoads` or `grounded: false` on a wheel patch to
  zero contact loads and forces.
- Total load across grounded wheels is rescaled to conserve vehicle weight when an inside
  wheel lifts (`loads.lifted > 0`).

## 2. Seeded Weather Restore and Local Zones

`src/experimental/weatherZones.ts` adds versioned JSON save/restore with strict bounds
validation and circular XZ weather zones with smoothstep radial feathering.

```ts
import {
  advanceWeather,
  deserializeWeatherState,
  localRoadConditions,
  serializeWeatherState,
  type WeatherZone,
} from '../src/experimental/weatherZones';

const midStorm = advanceWeather({ seed: 424242, tick: 0, rain: 0, wetness: 0 }, 3750);
const snapshot = serializeWeatherState(midStorm);
const restored = deserializeWeatherState(snapshot);

const zones: WeatherZone[] = [
  { id: 'puddle', x: 0, z: 0, radius: 10, feather: 8, priority: 1, wetnessFloor: 0.95, gripScale: 0.7 },
  { id: 'tunnel', x: 0, z: 0, radius: 5, priority: 2, rainScale: 0, wetnessScale: 0.2, gripScale: 1 },
];

// Default wetGrip = 1 preserves stock grip even inside rain/puddle zones.
const stockCond = localRoadConditions(restored, zones, 8, 0);
const wetCond = localRoadConditions(restored, zones, 8, 0, 0.6);
```

## 3. Fixed-Tick Replay and Performance Diagnostics

`src/kits/vehicles/vehicleReplay.ts` runs stock `stepVehicle()` on a fixed 60 Hz accumulator
driven by any display refresh rate (`30`, `60`, `120` Hz) and records bounded CPU tick timing
via `ScopeCapture`.

```ts
import { compareReplayTraces, runVehicleReplay } from '../src/kits/vehicles/vehicleReplay';
import { SEDAN } from '../src/physics/arcadeVehicle';

const run = (displayHz: number) =>
  runVehicleReplay({
    spec: SEDAN,
    initialWeather: { seed: 1234, tick: 0, rain: 1, wetness: 1 },
    displayHz,
    durationSeconds: 7,
    wetGrip: 0.6,
    controlsAt: (tick) => ({
      throttle: tick > 360 ? -1 : 1,
      steer: tick <= 120 ? 0 : Math.sin(tick / 18),
      handbrake: false,
    }),
  });

const r60 = run(60);
const r120 = run(120);
const cmp = compareReplayTraces(r60.trace, r120.trace);
// cmp.match === true; r60.timing reports bounded p50 / p95 / p99 in ms.
```

## Limitations

- The four-wheel load-transfer and mixed-surface model is a standalone experimental solver;
  it is not yet wired into `stepVehicle()` or rendering suspension articulation.
- Weather zones use circular XZ footprints only (no polygons, height bounds, or wind advection).
- Replay timing captures CPU tick wall time via `performance.now()` and is not a GPU profile.
- `compareReplayTraces()` uses numeric tolerances; cross-device bit-identical results are not
  guaranteed.

## Verification

```bash
npm test -- tests/vehiclesWeatherRoadmap.test.ts tests/roadConditions.test.ts
```
