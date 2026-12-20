# Dynamic Storm Front (Milestone 8.8)

Opt-in shared 90-second deterministic weather progression for **Curbside City** and **Tethered**, launched via:

```
?bay=1&front=1&hour=17&rain=0.2
```

## Activation

- Strictly inactive unless **both** `bay=1` and `front=1` are set in the query string.
- Normal play (no `bay=1`) and static Bay launches (`?bay=1&hour=17&rain=0.2`) remain unchanged.
- No engine UI is added.

## Shared Interface (`src/experimental/stormFront.ts`)

- `STORM_FRONT_DURATION = 90` seconds, `STORM_FRONT_PEAK_RAIN = 1`.
- `isStormFrontEnabled(search)`: returns `true` iff `bay=1` and `front=1`.
- `stormFrontRain(initialRain, elapsedSeconds, duration?)`: raised-cosine envelope starting at `initialRain`, peaking at `max(initialRain, 1)` at `45s`, returning to `initialRain` at `90s`.
- `sampleStormFront(initial, elapsedSeconds, duration?)`: returns a `StormFrontSample` extending `BayWeatherState` (`frontEnabled`, `duration`, `elapsed`, `phase`, `intensity`, `cycle`, `initialRain`) computed through `createBayWeatherState` so sun/fill/shadow/wetness/grip match the existing Bay weather math.
- `StormFrontController`: stateful wrapper with `elapsed`, `current`, `advance(dt)`, `setElapsed(t)`, `reset()`.
- `createStormFrontFromSearch(search, initial, duration?)`: returns `null` when either flag is absent.

## Game Integrations

- **Curbside** (`examples/curbside-city/game.ts`):
  - Advances `stormFront` in `onRender` (pauses when `paused || ended`).
  - Feeds `activeBayWeather` into `curbsideWeather`, `applyBayWeatherBeforeSky`/`AfterSky`, and `groundUnder` (live wet traction).
  - Exposes `front`, `elapsed`, `phase`, `mode`, `rain`, `wetness`, `sunIntensity`, `hemiIntensity`, `shadowIntensity`, and `grip` on `window.curbsideDemo.bayWeather`.
- **Tethered** (`examples/tethered/src/main.ts`, `examples/tethered/src/client/render.ts`):
  - Advances `stormFront` in `frame` (pauses when `state === 'paused'`).
  - Updates `GameSky` lighting, cloud coverage, rain, and shadow intensity every frame.
  - Adds camera-following precipitation via existing `WeatherSystem` (instanced single draw call; capped at 120 streaks on `phone` tier and 320 on desktop, 0 snow sprites, density scaled by current rain). Only instantiated when `front=1` and `bay=1` are active; disposed on renderer teardown.
  - Exposes `front`, `elapsed`, `phase`, `mode`, `hour`, `rain`, `wetness`, `precipitation`, `cloudCoverage`, `sunIntensity`, `hemiIntensity`, and `shadowIntensity` on `window.__tether.bayWeather`.

## Limitations

- `hour` remains fixed at the initial launch hour throughout the 90s cycle; only rain, wetness, lighting multipliers, cloud coverage, precipitation, and Curbside grip progress.
- Tethered has no road-wetness material sheen or ground-grip physics, so wetness is reflected in `bayWeather` state and cloud/lighting/precipitation intensity only.
- `WeatherSystem` on Tethered uses `rainMesh` only (no lightning lights on phone/desktop to avoid extra light loops or shader recompiles).
- Storm front timing uses frame `dt` (paused on game pause) rather than wall-clock epoch time.
