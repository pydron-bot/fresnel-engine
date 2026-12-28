# Job 68 — Per-Town/Day Clouds, Smooth Undersides & Storm Cost (`feat/curbside-clouds`)

## Changes
1. **Unique town + day layout & smaller max heap (`src/webgpu/sky/cachedSkyClouds.ts`, `examples/curbside-city/sky3d.ts`):**
   - Added `setHeapTransform(offsetX, offsetZ, angleRad)` (`uHeapOffset`, `uHeapRot`, snapshotted per picture in `metaHeapKey`) on `CachedSkyClouds`.
   - Added deterministic `cloudHeapTransformFor(mapId, day)` in `sky3d.ts` (advancing `dayIndex` on midnight wrap `prevHour > 20 && hour < 4`). Unit-tested across all 5 towns and consecutive days.
   - Resized fair-weather heap map (`cells: 6, fillChance: 0.80, weatherScale: 15.6 km, radius: 0.028–0.042`, tighter daughter lobes `off: 0.36–0.58×`, `lr: 0.44–0.62×`, `minDist: 1.82×`) and raised `altitude` to `1500–1580 m` (`depth: 1050–1180 m`). Widest single heap in every town is `~10–13%` of frame width (well under `25%`).
2. **Smooth grey undersides (`src/webgpu/sky/cachedSkyClouds.ts`):**
   - Suppressed high-frequency `fbmB`, `det1` (`0.0` below `h = 0.22`), and `det2` (`0.0` below `h = 0.20`) across the flat condensation shelf; widened bottom-shelf `coreFloor` (`heapCov > 0.56, h < 0.38, 0.52`); blended `sunODEff` smoothly to `4.2` across `hFrac < 0.32`. Nearest heap undersides read velvety uniform cool slate-grey with zero smudges.
3. **Closed-sky storm FPS (`src/webgpu/sky/cachedSkyClouds.ts`, `examples/curbside-city/sky3d.ts`):**
   - Added `setStormPacing(stride, overcastFast)` on `CachedSkyClouds`: when closed storm overcast (`heapMix < 0.20 && rain > 0.45`), advances `1` strip every `4` frames and caps march steps to `22` low / `8` mid and `2` sun taps. `sky3d.ts` also refreshes `shadowRT` every 4th frame during closed overcast.

## Results (Quadro P1000, Chrome 153 Vulkan WebGPU, `1920×1080`, `high`, `errs = 0` all 9)
Proof sheet: [j68_5towns_and_storm.webp](j68_proof/j68_5towns_and_storm.webp).

| Capture | Median FPS (`p50 ms`) | `p95 ms` | vs `main` painted | Cycle (s) | Visual check |
|---|---:|---:|---:|---:|---|
| `noon city` | `49.5` (`20.2`) | `37.2` | — | `0.62` | Unique layout, ~13% max heap, smooth base |
| `noon sterling` | `45.9` (`21.8`) | `30.1` | — | `0.74` | Unique layout, ~12% max heap, smooth base |
| `noon lowkey` | `46.9` (`21.3`) | `28.4` | — | `0.65` | Unique layout, ~12% max heap, smooth base |
| `noon palmera` | `41.7` (`24.0`) | `42.8` | — | `0.52` | Unique layout, ~11% max heap, smooth base |
| `noon northridge` | `56.2` (`17.8`) | `30.2` | — | `0.56` | Unique layout, ~10% max heap, smooth base |
| **`storm city` (`j68`)** | **`45.7` (`21.9`)** | **`32.8`** | **`-9.5%`** | `2.10` | Brooding 3D overcast (`main`: `50.5 fps / 46.0 p95`) |
| **`storm sterling` (`j68`)** | **`46.9` (`21.3`)** | `33.4` | **`-8.0%`** | `2.25` | Brooding 3D overcast (`main`: `51.0 fps / 30.3 p95`) |

- `vitest` `tests/curbsideSky3d.test.ts` + `tests/cachedSkyClouds.test.ts`: **`11/11` passed**.
- `npm run typecheck`: passed (`0` errors).
