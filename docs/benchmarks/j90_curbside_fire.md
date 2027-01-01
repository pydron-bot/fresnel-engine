# Job 90 — Real Fire and Explosions in Curbside (`feat/curbside-fire`)

Branch: `feat/curbside-fire` (branched from `origin/main` `65cd9db9`, merged `origin/feat/fire-volume` `71a57ad5`).  
Note on review check: No `wip/` review branch for `feat/fire-volume` was present on `origin` and no fire-review entry appeared in `origin/wip/tether-notes` as of `2026-12-27 03:22 UTC` (after Jobs 94, 93, 89, and 91 were completed).

Hardware: Quadro P1000, Chromium Vulkan WebGPU + WebGL 2, `1280×720` (`deviceScaleFactor: 1`, `?governor=0&gputime=1`, `useF16: false` automatic `f32` pressure fallback).

## Existing Fire & Explosion Moments in Curbside Today (Audit — No New Events Added)

Only these existing Curbside moments feed `CurbsideFx` / `FireVolume`:

1. **Damaged & burning player / traffic cars** (`carFire`, `stepDamage`, `burnCars`, `ownCar.burning` — 4.44 s fuse at 20% health to explosion).
2. **Burning / wrecked police cars** (`policeUnits`, `policeCarExploded`).
3. **Car explosions** (`carExplosion`, `explodeOwnCar`, chain blasts).
4. **Weapon & vehicle blasts** (`blast`: `grenade`, `rocket`, `charge`, `heli` crash).
5. **Molotov fire pools** (`firePool` — currently remains on `FireFx`/flipbook pools).
6. **Burning & exploding boats** (`boats` burning toast + `curbsideFx.blast('rocket', ...)`).
7. **Non-volumetric existing FX kept as-is:** smoke grenades (`smokeCloud`), muzzle flashes (`muzzle`), sparks (`sparks`), fireworks (`firework`), rocket trail puffs (`puff`), flame trees.

*Proposals only (not built — owner decision):* gas-station pump chain blasts, exploding fuel barrels on Port Sterling docks, kitchen/alley dumpster fires, spreading grass brushfires in Northpass/Northridge.

## Changes Over `origin/feat/fire-volume` (`71a57ad5`)

- **`examples/curbside-city/curbsideFx.ts`:**
  - Set `maxVolumetricFires: 1` (nearest active fire only; all others keep existing `FireFx` flames + smoke).
  - Enabled `smoke: true` on volumetric burning cars so real curling volumetric smoke drifts with scene wind (`setWind`) and damps into steam under rain (`setRain`).
  - Kept direct march (`halfResolution: false`) from `71a57ad5`.
  - Prewarmed behind loading screen (`loadFxAtlases` → `loadFireVolume` → `ensurePrewarmBindings`); disposed on town travel (`disposeDetail`), quality tier switch (`swapFxTier` calls `curbsideFx.dispose()`), and WebGPU `device.lost`.
  - Lights street & nearby cars via `volFireLightSink` → Curbside's existing `DynamicFlashLights` (zero material recompiles).
- **`examples/curbside-city/game.ts`:** Added read-only `window.curbsideDemo.volumeStats()` hook for verification. Simulation, handling, and fingerprints are untouched.

## Benchmarks (`1280×720`, Quadro P1000, `ERRS []`)

| Case | GPU Med (ms) | Draws | Tris | Active / Vol / Fallback | Voxels | Mem (MiB) | `fireVolume` Downloaded |
| --- | ---: | ---: | ---: | --- | ---: | ---: | --- |
| Ultra day `OFF1` (`?volfire=0`) | `11.72` | `356` | `1,047,311` | — | — | — | `false` |
| **Ultra day `ON` (~20 m)** | **`12.69`** (`+1.07`) | `354` | `1,045,850` | `1 / 1 / 0` | `48,640` | **`7.59`** | `true` |
| Ultra day `OFF2` (`?volfire=0`) | `11.51` | `357` | `1,030,214` | — | — | — | `false` |
| Ultra night `OFF` (`?volfire=0`) | `12.82` | `373` | `1,383,703` | — | — | — | `false` |
| **Ultra night `ON` (~20 m)** | **`14.33`** (`+1.51`) | `377` | `1,338,583` | `1 / 1 / 0` | `55,808` | **`11.76`** | `true` |
| Ultra rain `ON` (`rain 0.85`) | `13.12` | `350` | `1,039,166` | `1 / 1 / 0` | `72,192` | `15.92` | `true` |
| **Ultra 4 fires simultaneously** | **`13.26`** (`+1.65`) | `361` | `1,085,204` | **`4 / 1 / 3`** | `67,584` | `22.20` | `true` |
| **Camera inside smoke plume** | **`18.99`** (`+7.4`) | `333` | `992,025` | `0 / 0 / 0` (exp `1`) | `52,736` | `9.68` | `true` |
| `high` WebGPU guard | `11.77` | `350` | `1,034,334` | `null` | — | — | **`false`** |
| `phone` WebGPU guard | `4.36` | `98` | `176,768` | `null` | — | — | **`false`** |
| `high` WebGL 2 guard | `19.22` | `350` | `1,031,303` | `null` | — | — | **`false`** |

- **Budget check:** Day **`+1.07 ms`** and night **`+1.51 ms`** at ~20 m (even 4 concurrent fires **`+1.65 ms`**) — comfortably under the **`4.0 ms`** target. `0` extra draw calls.
- **Camera inside smoke plume:** Ray entry clamps cleanly to `t = 0.0` (`max(0.0, ...)` in `volumeMarch.ts`). Renders a soft translucent haze with the street (`GLASS HEIGHTS`) still readable ahead — zero black screen, zero clipping, zero errors. Full-screen raymarch raises GPU cost to `18.99 ms` (`+7.4 ms`) while inside the plume.

## Visual Proof Sheet

- [j90_fire_proofs.webp](j90_proof/j90_fire_proofs.webp): Ultra Day `OFF` vs `ON`, Ultra Night `OFF` vs `ON` (tight roaring flame tongue & rising dark plume keeping `GLASS HEIGHTS` readable, illuminating asphalt), Ultra Rain (damped flame / heavier steam), and Camera Inside Smoke Plume.

## Unit Tests

- `npx vitest run tests/fireVolume.test.ts`: **9/9 passed**.
