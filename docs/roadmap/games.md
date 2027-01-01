# Roadmap Game Integrations (Opt-In PoCs)

For the four current games, see [what each game uses and the next three trials](games-table.md).

For active rain and a shared 90-second weather curve, see [Storm front](stormFront.md). From [Fresnel Bay](bay.md), choose the hour and rain in Options and launch either game. The [Bay handoff](bay-garage.md) sets the initial conditions with `?bay=1` and leaves the regular launch unchanged.

Use `?roadmap=1` for the weather simulation in Curbside or the rolling frame capture in Tethered. Both run without a diagnostic overlay. Add `&metrics=1` to show the live readout. The [roadmap lab](https://deeek.org/fresnel-engine/features/roadmap/index.html) has separate **Weather diagnostics** and **Live frame timings** links.

## Playing without the engine toolbar

- In [Curbside](https://deeek.org/fresnel-engine/curbside-city/index.html?play=1&view=chase), tap the blue camera button or press **V** to cycle through chase, first-person and top-down views. The camera stays at the outer edge next to Map and Talk. Left-handed play mirrors the controls.
- Use the center pause button and choose **Story & Modes** for the world hub. **Stop Auto** appears during autopilot. To open the engine panel, add `&fresneldev=1` to the play link and press **H** or select **Menu**. Use `&debug=1` for diagnostics and touch tuning.
- In Tethered, request `?dev` or use **F1** to open developer tools. Saved debug overlays stay off until the tools are loaded.
- After `npm run build:demo`, run `xvfb-run -a node scripts/game-controls.mjs` to tap through all three cameras on foot, while driving and in the weather demo. Repeat with `--webgl` to force WebGL 2.

## Launch URLs for Automated Checks

Assuming the repo Vite dev server is running (default root `examples/`):

- **Curbside City (roadmap weather + wet traction):**
  - Default opt-in: `http://localhost:5181/curbside-city/?roadmap=1`
  - Accelerated wet-to-dry demo / deterministic check: `http://localhost:5181/curbside-city/?roadmap=1&seed=1234&wetGrip=0.6&speed=10`
  - True 60 Hz real-time progression: `http://localhost:5181/curbside-city/?roadmap=1&seed=1234&wetGrip=0.6&speed=1`
- **Tethered (bounded frame timing + draw stats):**
  - Default opt-in (bot autoplay for headless checks): `http://localhost:5181/tethered/?autoplay=1&roadmap=1`
  - Custom ring buffer size: `http://localhost:5181/tethered/?autoplay=1&roadmap=1&captureSize=120`

## Compare phone rendering

- [Third-person weather route](https://deeek.org/fresnel-engine/curbside-city/index.html?demo=auto&view=chase&roadmap=1&seed=1234)
- [Same weather at the prior resolution](https://deeek.org/fresnel-engine/curbside-city/index.html?demo=auto&view=chase&roadmap=1&seed=1234&weatherQuality=full)
- [Third-person route without the weather demo](https://deeek.org/fresnel-engine/curbside-city/index.html?demo=auto&view=chase&seed=1234)

Use the same phone, orientation and browser for both weather links. Let each finish preparing shaders. The first caps the phone preset at 1.2 drawing-buffer pixels per CSS pixel. The second keeps the normal preset resolution. Both run the same weather model. The optional text readout updates at most four times a second. Neither changes the saved settings. If the canvas already uses a lower ratio, the two runs have the same resolution. Higher tiers ignore the cap.

From a production showcase build, run `xvfb-run -a node scripts/curbside-phone.mjs` and repeat with `--webgl`. The script checks the chase camera with an 852 × 393 touch viewport and 3× display density. It compares buffer area and reports frame time, draws, triangles and pipeline rebuilds. The browser uses the host GPU. A real phone may run at a different speed, refresh rate or temperature.

## Curbside City — Wet Traction & Synced Weather

- **Module:** [roadmapWeather.ts](../../examples/curbside-city/roadmapWeather.ts)
- **Reuses:** `stepWeather` from [timeline.ts](../../src/experimental/timeline.ts) and `roadConditions` from [roadConditions.ts](../../src/experimental/roadConditions.ts).
- **Hook:** [game.ts](../../examples/curbside-city/game.ts)
  - Steps a fixed 60 Hz `RoadmapWeatherController` accumulator (`ticksPerStep` defaults to `10` in the browser PoC via `?speed=`, `1` in the class constructor).
  - Syncs `curbsideWeather.cycle`, `weather.drive(...)`, `sky.sunIntensity`, `sky.hemiIntensity`, and `sky.sun.shadow.intensity` from the same `RoadmapWeatherSnapshot`.
  - Multiplies `groundUnder(...)` grip by `snap.ground.grip` (or provides `{ grip, top: 1 }` directly on maps without country ground).
- **Live readout (`#roadmap-weather-hud`):** bottom-left readout refreshed at most four times per second (`pointer-events: none`, safe-area insets) showing tick, rain %, wet %, grip multiplier, and sun multiplier.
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

To reproduce the phone check, load `?autoplay=1&roadmap=1&metrics=1&tier=phone`. The requested tier stays active until the graphics setting changes. The phone preset skips dynamic weapon and blast lights. Particles and the rest of combat keep running. For a full sample, wait for `240/240`. Early samples can include compilation stalls. Compare equal-length windows and check the backend before drawing performance conclusions.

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
