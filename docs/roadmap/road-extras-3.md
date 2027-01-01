# Job 360 — Opt-In Hot-Road Shimmer & Headlight-Lit Rain/Dust (`feat/road-extras-3`)

Based on `origin/wip/release-120` (`2a7142302`) with `src/vfx/beamLitRain.ts`, `src/webgpu/materials/roadExtras.ts`, and `src/vfx/particles.ts` (`headlightCones` support) brought from `origin/feat/road-extras` (`a7a287bfe`).

**Both switches are strictly OFF by default:**
- **`?shimmer=1`** — enables `hotRoadShimmerNode` on dry sunny roads (`islandPaving.ts` skips injecting the node entirely when absent, leaving default shaders & `phone.json` untouched).
- **`?beamRain=1`** — enables **two** `BeamLitRain` volumes (player + nearest oncoming/other active car; `220` streaks each on High, `140` on Phone) and passes `{ headlightCones: 2 }` to Curbside's `ParticleSystem` for headlight-lit dust/smoke scatter. Zero allocation or shader change when absent.

## Changes
- `src/index.ts`: re-exported `BeamLitRain`, `type BeamLitRainOptions`, `type BeamPairInput`.
- `src/webgpu/index.ts`: re-exported `materials/roadExtras`.
- `src/vfx/beamLitRain.ts`, `src/webgpu/materials/roadExtras.ts`, `src/vfx/particles.ts`: pulled from `origin/feat/road-extras`. Softened `hotRoadShimmerNode`'s mirage tint (`vec3(0.62, 0.74, 0.94)` → `vec3(0.92, 0.96, 1.06)`) after inspecting the first 1,600 px shot so it reads as sun-bleached heat haze rather than a blue puddle.
- `examples/curbside-city/island/ubTsl.ts`, `island/islandPaving.ts`, `game.ts`: wired strictly behind `?shimmer=1` and `?beamRain=1` (off by default, works on both Phone and High when enabled). Exposed `setRoadShimmer(on)` and `setBeamRain(on)` on `window.curbsideDemo` for exact same-frame comparisons.
- `scripts/api/api.json`: updated via `npm run api`.
- `tests/beamLitRain.test.ts` (`2/2`), `tests/roadExtras.test.ts` (`7/7`, testing `ParticleSystem` rather than `WeatherSystem`), `tests/apiSurface.test.ts` (`12/12`): **`21/21` PASS**.

## Measurements (Real Quadro P1000, `nvidia / pascal`, Chrome 153, `1600×900`, WebGPU — not an iPhone)

| Pair (`docs/proof/j360/`, no UI/buttons) | OFF median / p95 (ms) | ON median / p95 (ms) | Errors |
|---|---:|---:|---:|
| `shimmer_high` (Glass Heights, noon) | `22.7 / 28.9` | `22.0 / 26.1` | `0` |
| `shimmer_phone` (Glass Heights, noon) | `22.3 / 35.8` | `22.8 / 26.0` | `0` |
| `beamrain_high` (Glass Heights, night storm) | `25.3 / 38.5` | `25.7 / 31.6` | `0` |
| `beamrain_phone` (Glass Heights, night storm) | `26.7 / 62.9` | `24.9 / 34.7` | `0` |
| `dust_high` (Glass Heights, night dry) | `24.8 / 42.0` | `22.7 / 23.7` | `0` |
| `dust_phone` (Glass Heights, night dry) | `22.0 / 24.3` | `21.2 / 24.6` | `0` |

## Visual Critique (All 12 × 1,600 px Frames Inspected)
- **Hot-road shimmer (`shimmer_high_off/on.jpg`, `shimmer_phone_off/on.jpg`):** **Yes — unmistakable without being told.** Down the straight avenue past the yellow taxi under `GLASS HEIGHTS`, the softened sun-bleached rippling heat mirage sits naturally on dry asphalt with zero puddle-like blue saturation and identical readability on both High and Phone. *Minor leftover:* subtle flat horizon edge where the street enters shade under the arch.
- **Rain lit by headlights (`beamrain_high_off/on.jpg`, `beamrain_phone_off/on.jpg`):** **Yes — unmistakable without being told** on the player's twin beams on both High and Phone: bright crisp streaks pour straight through the warm halogen cones. *Honest critique:* the oncoming yellow taxi sits directly ahead in line with the player's cone, so its rain streaks overlap the player's beam instead of reading clearly as two separate cones; capturing from a 3/4 side offset or rural highway curve would better showcase the second car's beam.
- **Dust behind a car at night (`dust_high_off/on.jpg`, `dust_phone_off/on.jpg`):** **Honest gap — NOT yet visibly distinct in this capture.** `headlightScatterNode` is wired and unit-tested (`7/7`), but the synthetic `particles.emit` wake did not appear visibly inside the player's headlight cone at this static city crosswalk camera (only a pre-existing distant exhaust puff appears unchanged). Needs a dedicated moving dirt-road follow shot (e.g. Northridge unpaved stretch) before switching `dust` scatter on.
