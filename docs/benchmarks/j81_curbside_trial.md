# Job 81 Step 3 — Curbside Trial (`?reactGround=1`, Low Key & Northpass)

Throwaway trial branch: `feat/reacting-ground-trial` (branched from `feat/reacting-ground` @ `2c735d19`).
Only file edited in Curbside: `examples/curbside-city/game.ts` (+54 lines behind opt-in `?reactGround=1`). Zero handling changes.

## Setup
- Switch: `?reactGround=1` on `lowkey` (`kindAt: 'sand'`) and `northpass` (`kindAt: 'snow'`), `windowSize: 60 m`.
- Tier mapping: `phone`, `low`, `medium` → `512²` / `2,097,152 B` (`64²` mesh); `high`, `ultra` → `1024²` / `8,388,608 B` (`96²` mesh).
- Hardware GPU capture (`1280×720`, WebGPU, `0` console/page errors across all 10 runs).
- Proof sheet: [j81_curbside_trial.webp](./j81_proof/j81_curbside_trial.webp).

## Measured Frame Rates (before vs after)

| Run | Map | Tier | ReactGround | Res / VRAM | Stamps/frame | Avg FPS | HUD FPS (at shot) |
|---|---|---|---|---|---:|---:|---:|
| `lk_phone_off` | `lowkey` | `phone` | OFF | — | — | 51 | — |
| `lk_phone_on` | `lowkey` | `phone` | ON | `512²` / 2.00 MiB | 4 | 53 | 53 |
| `lk_high_off` | `lowkey` | `high` | OFF | — | — | 31 | 36 |
| `lk_high_on` | `lowkey` | `high` | ON | `1024²` / 8.00 MiB | 0 (stopped at van) | 32 | 33 |
| `lk_ultra_on` | `lowkey` | `ultra` | ON | `1024²` / 8.00 MiB | 0 | 29 | — |
| `np_phone_off` | `northpass` | `phone` | OFF | — | — | 49 | — |
| `np_phone_on` | `northpass` | `phone` | ON | `512²` / 2.00 MiB | 4 | 57 | 55 |
| `np_high_off` | `northpass` | `high` | OFF | — | — | 30 | 27 |
| `np_high_on` | `northpass` | `high` | ON | `1024²` / 8.00 MiB | 4 (77 km/h) | 23 | 21 |
| `np_ultra_on` | `northpass` | `ultra` | ON | `1024²` / 8.00 MiB | 4 | 32 | — |

`errors`: `0` across all runs.

> **Coverage note:** Automated runs captured `phone`, `high`, and `ultra` (plus `ultra` ON only, no separate `ultra` OFF baseline). `low` and `medium` share `phone`'s `512²` / 2 MiB profile in code, and were not run separately here.

## Honest Breakages & Findings

1. **Flat overlay plane sits below / flush with Curbside's roads (`gy + 0.035`).** The proof sheet shows only very faint tracks peeking through behind the rear wheels on `lk_phone_on`; on `high` the overlay is largely occluded or indistinguishable from Curbside's own asphalt/puddle shading (the dark curved loops visible on both OFF and ON frames are Curbside's existing road puddle outlines, not reacting-ground stamps). Real integration must sample the reacting-ground map inside Curbside's terrain/beach/snow/road shaders rather than placing a separate flat mesh on top.
2. **Spawn locations are paved inland town streets, not beach sand or sloped snow.**
   - `lowkey` spawned at the downtown intersection (not the sandy beach), and `lk_high_on` / `lk_ultra_on` hit a green van shortly after start, leaving `stamps: 0` at capture.
   - `northpass` (`?rain=snow`) spawned on flat paved main street (`groundY: 0, slopeDelta12m: 0`); snow sits mainly on sidewalks/edges and distant peaks, so a flat `groundY` plane will float or clip off-road slopes.
3. **`np_high_on` dropped from 30 → 23 fps (HUD 27 → 21 fps)** at `1024²` while moving at 77 km/h with active stamps (`stamps: 4`). `phone` (`512²`) and `lowkey` `high`/`ultra` stayed flat/within variance (49–57 fps, 29–32 fps). Because traffic/camera differ frame-to-frame in live gameplay, treat the `np_high_on` drop as a warning to benchmark the integrated shader path in isolation on Northpass.
4. **Zero handling change.** `reactGroundTrial` only reads `car.position` / `car.yaw` and disposes cleanly inside `disposeDetail`.
