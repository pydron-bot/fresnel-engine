# Roadmap Game Integrations (Opt-In PoCs)

Both integrations are **strictly opt-in via `?roadmap=1`**. When the parameter is absent, default gameplay, rendering, and HUD behavior are unchanged.

## Launch URLs for Automated Checks

Assuming the repo Vite dev server is running (default root `examples/`):

- **Curbside City (roadmap weather + wet traction):**
  - Default opt-in: `http://localhost:5181/curbside-city/?roadmap=1`
  - Accelerated wet-to-dry demo / deterministic check: `http://localhost:5181/curbside-city/?roadmap=1&seed=1234&wetGrip=0.6&speed=10`
  - True 60 Hz real-time progression: `http://localhost:5181/curbside-city/?roadmap=1&seed=1234&wetGrip=0.6&speed=1`
- **Tethered (bounded frame timing + draw stats):**
  - Default opt-in (bot autoplay for headless checks): `http://localhost:5181/tethered/?autoplay=1&roadmap=1`
  - Custom ring buffer size: `http://localhost:5181/tethered/?autoplay=1&roadmap=1&captureSize=120`

## Curbside City — Wet Traction & Synced Weather

- **Module:** [roadmapWeather.ts](../../examples/curbside-city/roadmapWeather.ts)
- **Reuses:** `stepWeather` from [timeline.ts](../../src/experimental/timeline.ts) and `roadConditions` from [roadConditions.ts](../../src/experimental/roadConditions.ts).
- **Hook:** [game.ts](../../examples/curbside-city/game.ts)
  - Steps a fixed 60 Hz `RoadmapWeatherController` accumulator (`ticksPerStep` defaults to `10` in the browser PoC via `?speed=`, `1` in the class constructor).
  - Syncs `curbsideWeather.cycle`, `weather.drive(...)`, `sky.sunIntensity`, `sky.hemiIntensity`, and `sky.sun.shadow.intensity` from the same `RoadmapWeatherSnapshot`.
  - Multiplies `groundUnder(...)` grip by `snap.ground.grip` (or provides `{ grip, top: 1 }` directly on maps without country ground).
- **Live readout (`#roadmap-weather-hud`):** bottom-left mobile-safe glass pill (`pointer-events: none`, safe-area insets) showing tick, rain %, wet %, grip multiplier, and sun multiplier.
- **Debug handle:** `window.curbsideDemo.roadmapWeather` exposes `{ snapshot, controller }` when active.

### Minimal usage example

```ts
import { RoadmapWeatherController } from './roadmapWeather';

const weather = new RoadmapWeatherController({ seed: 1234, wetGrip: 0.6, ticksPerStep: 1 });
const snap = weather.advance(1 / 60);
const ground = weather.applyGround(existingSurface);
// snap.sun, snap.fill, snap.shadow, snap.ground.grip all come from the same tick
```

## Tethered — Bounded Frame Timing & Draw Stats

To reproduce the phone check, load `?autoplay=1&roadmap=1&tier=phone`. The requested tier stays active until the graphics setting changes. The phone preset skips dynamic weapon and blast lights. Particles and the rest of combat keep running. For a full sample, wait for `240/240`. Early samples can include compilation stalls. Compare equal-length windows and check the backend before drawing performance conclusions.

- **Module:** [roadmapCapture.ts](../../examples/tethered/src/dev/roadmapCapture.ts)
- **Reuses:** `ScopeCapture` from [capture.ts](../../src/experimental/capture.ts).
- **Hook:** [main.ts](../../examples/tethered/src/main.ts)
  - Records bounded rings for `frame`, `sim`, and `render` CPU durations (default capacity `240`, configurable via `?captureSize=16..4096`).
  - Reads `renderer.pipeline.stats` for per-frame draws and triangles, `renderer.gl.info.render` for lines, `renderer.gl.info.memory` (`geometries`, `textures`), and backend (`renderer.pipeline.info.isWebGPU`).
- **Live readout (`#roadmap-capture-hud`):** bottom-right mobile-safe glass pill (`pointer-events: none`, safe-area insets, throttled at 4 Hz) showing `p50`/`p95`, sample count vs capacity, backend, draw calls, triangles, and render `p50`.
- **Debug handle:** `window.__tether.roadmapCapture` exposes `report()`, `trace('frame' | 'sim' | 'render')`, and `dispose()` when active.

### Minimal usage example

```ts
import { RoadmapCapture } from './dev/roadmapCapture';

const capture = new RoadmapCapture(240);
capture.recordFrame(16.6);
capture.recordSim(0.4);
capture.recordRender(3.2);
capture.captureDrawStats(renderer);
const report = capture.report(); // { capacity, frame, sim, render, draw }
```

## Limitations

- `src/experimental/*` APIs are minimal prototypes, not finalized engine contracts.
- Curbside's `stepWeather` timeline changes rain once per 3600 ticks (60 simulated seconds at `speed=1`); the browser PoC defaults to `speed=10` so changes are visible quickly in interactive/automated checks. Snow is not modeled by `stepWeather`, so snow is set to `0` while `?roadmap=1` is active.
- Tethered's `ScopeCapture` records CPU wall-clock timings (`performance.now()`) only, not GPU timestamp queries. `renderer.pipeline.stats` supplies draws and triangles for the most recent frame. `renderer.gl.info` supplies memory and line counts.
- Neither PoC modifies saved game state or shared engine configuration.
