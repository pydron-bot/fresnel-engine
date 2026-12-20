# Bay Garage Weather & Time Handoff (7.61)

For changing weather and Tethered precipitation, enable the [8.8 storm cycle](stormFront.md). The static handoff below still applies when that option is off.

Opt-in URL handoff (`?bay=1&hour=17&rain=0.5`) that passes a validated time-of-day and rain state into `examples/curbside-city` and `examples/tethered` using the shared pure TypeScript helper [`src/experimental/bayWeather.ts`](../../src/experimental/bayWeather.ts).

Normal game behavior and `?roadmap=1` behavior are unchanged when `bay=1` is absent. No game UI is added or modified.

## Query Parameters

| Param | Required | Range / Values | Default (when `bay=1`) |
| --- | --- | --- | --- |
| `bay` | Yes | `1` to enable | Off (`null`) |
| `hour` | No | Finite number in `[0, 24)` | `17` |
| `rain` | No | Finite number in `[0, 1]` | `0.5` |
| `wetGrip` | No | Finite number in `[0, 1]` | `0.6` |

When `bay=1` is set, invalid or empty values for `hour`, `rain`, or `wetGrip` throw `RangeError`. When `bay=1` is not set, `parseBayWeather` returns `null` without validating or throwing.

Derived values reuse `roadConditions` / `weatherCycle`:
- `wetness = Math.min(1, rain * 1.25)`
- `mode = rain <= 0 ? 'clear' : rain >= 0.85 ? 'storm' : 'rain'`
- `sun = rainSun(rain)`, `fill = rainFill(rain)`, `shadow = rainShadow(rain)`
- `ground.grip = 1 - (1 - wetGrip) * wetness`

## Launch URLs (with Autoplay)

- **Curbside City**
  `examples/curbside-city/index.html?bay=1&hour=17&rain=0.5&demo=auto`
  - `?demo=auto` skips the title screen and starts autonomous driving.
  - **Observable effects:**
    - Sky clock pauses at `hour` (`clock.set(hour)`, `settings.dayCycle = false`).
    - Existing `CurbsideWeather` + `WeatherSystem` run at the exact `rain` and `wetness` values (rain streaks, wet sheen/SSR gating).
    - `GameSky` sun, hemisphere fill, and shadow intensities use `applyBayWeatherBeforeSky` / `applyBayWeatherAfterSky`.
    - `groundUnder(...)` multiplies vehicle surface grip by `bayWeather.ground.grip` (e.g. `0.75` at `rain=0.5`, `wetGrip=0.6`).
    - Debug handle: `window.curbsideDemo.bayWeather` exposes `{ enabled, requested, hour, rain, wetness, sunIntensity, hemiIntensity, shadowIntensity, grip }`.

- **Tethered**
  `examples/tethered/index.html?bay=1&hour=17&rain=0.5&autoplay`
  - `?autoplay` skips the menu and spectates a live bot match in first-person view.
  - **Observable effects:**
    - Existing `GameSky` updates to `hour`, `rain`, increased `cloudCoverage` (`min(1, 0.36 + rain * 0.54)` with visible clouds on supported tiers), scaled baseline `sunIntensity` (`1.15 * sun`), scaled baseline `hemiIntensity` (`1.25 * fill`), and scaled `sun.shadow.intensity` (`shadowStrength * shadow`).
    - Debug handle: `window.__tether.bayWeather` exposes `{ enabled, requested, hour, rain, cloudCoverage, sunIntensity, hemiIntensity, shadowIntensity }`.

## Tests

Unit tests live in [`tests/bayWeather.test.ts`](../../tests/bayWeather.test.ts) and cover disabled/default behavior, `bay=1&hour=17&rain=0.5`, `clear`/`storm` modes, `RangeError` validation, `applyBayWeatherGround`, and structural sky multiplier application.

## Limitations

- In static mode Tethered applies the handoff to the atmosphere, clouds, lighting and shadow intensity. The storm option adds rain streaks. Tethered does not simulate vehicle grip.
- Curbside City holds the requested `hour` and `rain`/`wetness` for the session while `bay=1` is active (day cycle paused; `bay=1` takes precedence over legacy `?hour=`/`?rain=` and `?roadmap=1`).
- On `phone` tier in Tethered, `GameSky` builds without volumetric clouds and shadows (`shadowMapSize: 0`), so only sky time-of-day and lighting multipliers are visually active.
- The parser throws on invalid options. Game entry points catch validation errors and use a fixed 17:00 with 50% rain so a malformed link still launches.
