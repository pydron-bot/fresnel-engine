# Job 86 — Curbside Reacting Ground Tracks (`feat/curbside-tracks`)

Clean landing branch branched from `origin/main` (`65cd9db9`). No URL switch, no new setting, enabled on every town and every quality tier (`phone` / `low` / `medium` at `512²` / 2 MiB, `high` / `ultra` at `1024²` / 8 MiB).

## What changed

- **Engine (`src/webgpu/terrain/reactingGround.ts`, `src/webgpu/index.ts`):** carried forward the direct shader-sampled single toroidal `RGBA8` deformation map (`attachOverlay: false`, 1 extra texture binding per shader, `dFdx`/`dFdy` slope relief, zero overlay mesh, zero play-time compiles) and added `setResolution(nextResolution)` + `get resolution()` so quality changes dispose old render targets, allocate fresh ones, clear stamps, and swap texture node refs in-place with zero recompile or leak.
- **Curbside (`examples/curbside-city/`):**
  - `island/reactGroundHook.ts`: pure per-instance helpers (no global singleton, so two simultaneously loaded towns during seamless road-crossing travel never bleed tracks or leak GPU memory).
  - `island/trackEmitter.ts`: read-only Stamper reading positions/yaws for player car/foot (priority 1), police cars, boats pulled ashore (`depth < 0.55 m`, hull drag), traffic (`4` wheels for cars/vans/trucks, `2` wheels for `bike`/`moto`/`scooter`, culled `<= 30 m`), officers and nearby pedestrians (`<= 26 m`). Zero handling, physics, or simulation mutations.
  - `island/islandGround.ts`: masks sand/snow/grass/dirt tracks by `1 - water` in `colour()` and applies them in `mountainColour()`.
  - `island/islandPaving.ts`: clears fresh snow only inside `if (opts.country)` `If(snowAmt.greaterThan(0))`; dry paved asphalt stays untouched.
  - `game.ts`: unconditional per-town setup at boot before `enhanceCurbsideVisualParity`, `trackEmitter.reset()` + `reactGround.clear()` on `respawnRun` (new life), `trackEmitter.reset()` + `reactGround.setResolution(...)` on `levelChange`, `trackEmitter.reset()` + `reactGround.dispose()` in `disposeDetail` (travel, town switch, and lost-device teardown).
  - `CHANGELOG.md`: added `## Unreleased` paragraph (no version bump).
- **Tests:** `tests/reactingGround.test.ts` and `tests/curbsideTracks.test.ts`.

## Verification (NVIDIA Quadro P1000, Chrome 153, `1280×720`, `governor=0`)

- **Unit tests (`vitest`):**
  - `curbsideDriving`, `curbsideDrive`, `curbsideDryRoads`, `curbsideNorthpass`, `curbsideLowKeyLook`, `curbsidePalmera`, `curbsideTracks`, `reactingGround`: **`8/8` files, `71/71` tests passed**.
  - Earlier check across `curbsideTravel`, `curbsideGpuRecovery`, `curbsideInPageSwitch`, `curbsideSuspension`, `curbsideTracks`, `reactingGround`, `simulationLookups`: **`7/7` files, `85/85` tests passed**.
- **Smoke across all 7 towns (`0` errors, `0` shader/compile warnings):**

| Run | Map | Tier | Backend | Draws | Tris |
|---|---|---|---|---:|---:|
| `lowkey_phone_gpu` | Low Key | `phone` | WebGPU | **80** (`≤ 165`) | 102,023 |
| `city_phone_gpu` | The City | `phone` | WebGPU | **77** (`≤ 165`) | 141,414 |
| `city_phone_gl` | The City | `phone` | WebGL 2 | **75** (`≤ 165`) | 137,896 |
| `lowkey_high_gpu` | Low Key | `high` | WebGPU | 239 | 566,720 |
| `palmera_high_gpu` | Palmera | `high` | WebGPU | 251 | 963,158 |
| `northpass_high_gpu` | Northpass | `high` | WebGPU | 203 | 500,574 |
| `northridge_high_gpu` | Northridge | `high` | WebGPU | 160 | 711,196 |
| `sterling_high_gpu` | Port Sterling | `high` | WebGPU | 191 | 483,068 |
| `testlake_high_gpu` | Test Lake | `high` | WebGPU | 210 | 508,198 |

- **Lifecycle checks (Low Key, WebGPU):**
  - **Tier switch (`applyTier`):** `high` (`209` draws) → `phone` (**`78` draws**, `≤ 165`) → `high` (`196` draws), `"ground tracks"` step took **`0.40 ms`**, `0` errors.
  - **Offline (external requests aborted):** `phone` WebGPU, **`67` draws** (`≤ 165`), `0` errors.
  - **Play-time compile warnings:** `0`.
- **Visual proofs:**
  - [j86_all_towns_smoke.webp](./j86_proof/j86_all_towns_smoke.webp) — all 7 towns (`phone` WebGPU/WebGL 2 and `high` WebGPU).
  - [j86_tracks_proof.webp](./j86_proof/j86_tracks_proof.webp) — twin tire tracks carving cleanly through Low Key beach sand & coastal grass, Palmera grass verge, and Northpass autumn forest dirt/grass; dry Northridge paved road untouched. (Honest notes: the automated `sterling_grass` camera stopped beneath a shipping container, and spawn weather in `northpass`/`northridge` had `snow: 0` so active snow-road clearing was verified in shaders & unit tests rather than that frame.)
