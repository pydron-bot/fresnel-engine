# Job 482 — Deferred neon & shop-window lights (`feat/neon-light`)

Opt-in switch **`?neonLight=1`** (OFF by default). Leaves `deferredHeadlightsNode` (`src/world/worldLight.ts`) and `night-drive` untouched. Combines a separate `deferredNeonLightsNode` (`examples/curbside-city/neonLights.ts`) inside `CarHeadlights.light()` on High (nearest **4**) and Ultra (nearest **8**) WebGPU only, sourcing lights from `CityNeon.sources` with 3D distance ranking, hysteresis (`0.55` sq-distance hold), smooth fade-in/out weights, `powerGrid.ts` blackout fading, and proportional fading (`0.82` max) of `cityNeon.ts` additive pavement halos.

Only **The City** builds `cityNeon`; the other six towns pass `null` to `setSources(null)` (`active = 0`). Phone, Low, Medium, and WebGL 2 stay character-for-character identical.

![Job 482 before/after comparison](../proof/j482/neon_light_sheet.jpg)

## P1000 WebGPU timing (`1280×720`, The City, `hour = 23`, `0` errors)

3-round interleaved runs (rounds 2 & 3 steady where round 1 raced timestamp readback after `pipeline.set('quarterAo', ...)`):

| Tier / Weather | `quarterAo` | OFF (ms) | `?neonLight=1` (ms) | Δ (ms) |
| --- | --- | ---: | ---: | ---: |
| High, dry | off | 11.020 | **10.841** | **−0.179** |
| High, dry | on | 10.608 | **10.249** | **−0.359** |
| High, rain | off | 11.594 | **10.827** | **−0.767** |
| High, rain | on | 10.839 | **10.354** | **−0.485** |
| Ultra, rain | off | 12.610 | **12.564** | **−0.046** |

- High rain stays **> 5 ms below the `16 ms` budget** even with `quarterAo` off.
- `quarterAo` saves **`~0.41–0.75 ms`** on High at `1280×720` (vs `1.65 ms` at `1920×1080`).
- `high → ultra` live tier switch compiled `172` pipelines (expected full existing `applyTier('ultra')` swap including `FireVolume` and Ultra materials).

## Honest visual observations

- In chase (`right` storefront & awning crop), `?neonLight=1` shifts the lit wall/awning slightly warmer (`mean Δ RGB [+3.82, +2.96, +0.98]`).
- Close up in front of already-bright white pharmacy/shop windows (`high_on_awning_dry.png`), ambient window & streetlamp glow dominates so the net delta is subtle (`[−0.31, −0.57, −0.64]`), confirming halo fade prevents double-counted blowout on pavements.
- The first red-sign on-foot pose (`x + 2.5, z + 4.0`) clipped inside a building wall; the street-side awning pose replaced it for the proof sheet. Keep `?neonLight=1` **off by default** pending owner review (and consider tuning `NEON_LIGHT_GAIN = 10.5` higher if a stronger colored spill is desired next to unlit dark walls).

## Checks

- **Vitest:** **7/7 files, 118/118 tests passed** (`tests/j482NeonLight.test.ts` 9/9 incl. hysteresis, power-grid blackout, WGSL compilation, default-off invariance, plus 6 existing suites 109/109).
- **Typecheck:** `npm run typecheck` exit 0 across all 3 projects.
