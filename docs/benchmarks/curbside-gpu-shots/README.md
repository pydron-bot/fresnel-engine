# Job 44 — Curbside `0.100.0` (`rc.65`) on Quadro P1000 (`feat/curbside-gpu`)

- **GPU:** NVIDIA Quadro P1000 (`4096 MiB`, driver `580.196.07`, Vulkan WebGPU + WebGL 2, `software=false`)
- **Browser:** Chromium `153.0.8010.12` (windowed via `xvfb-run -a`, `headless: false`, `1280×720` `high`/`ultra`, `844×390` `phone`, `DPR=1`)
- **Base:** `origin/main` @ `77c93d57` (`9.0.0-rc.65`)
- **Host load note:** Unrelated background CPU work ran during the session (`load average: ~9.9–12.0` on 6 cores). Wall-clock `p50`/`p95` include CPU scheduling jitter under that contention; pure silicon WebGPU frame times were measured separately via `?gputime=1` (`timestampQueryPool`).

![Before and after fixes](j44_fixes_before_after.webp)
![WebGPU high across places](j44_places_webgpu_high.webp)
![WebGL 2 parity and 10-crossing memory check](j44_webgl_and_crossings.webp)

---

## 1. Pure Silicon WebGPU `?gputime` (`high`, `1280×720`, Before → After)

Every place was already below `16.7 ms` pure GPU on `origin/main`. Porting the clean `feat/high-60` optimizations (slim pre-pass, fast `BilateralAoNode`, puddle early-out, `prePassSkipColor`, frustum-culled far woods + lazy mountain base, top-down depth-writing `islandPaving` with lifted ground overlays — **without** `.level(0)` on `worldLight.noise.sample` so `tests/curbsideNightSky.test.ts` stays `11/11` green) saved **`0.10–2.02 ms`** GPU across all 7 places:

| Place | Before GPU p50 / p95 (ms) | After GPU p50 / p95 (ms) | Saved | GPU fps | Draws / Tris | `hudHidden` | Errors |
|---|---:|---:|---:|---:|---:|---|---|
| `city` | `14.42 / 14.69` | **`12.69 / 12.86`** | `-1.73 ms` (`-12.0%`) | `78.8` | `337 / 1,019k` | `true` | `0` |
| `lowkey` | `11.43 / 11.62` | **`9.94 / 9.97`** | `-1.49 ms` (`-13.0%`) | `100.6` | `393 / 1,063k` | `true` | `0` |
| `sterling` | `10.53 / 10.99` | **`9.15 / 9.46`** | `-1.38 ms` (`-13.1%`) | `109.3` | `307 / 806k` | `true` | `0` |
| `northridge` | `11.73 / 11.77` | **`10.06 / 10.22`** | `-1.67 ms` (`-14.2%`) | `99.4` | `281 / 897k` | `true` | `0` |
| `testlake` | `11.35 / 11.74` | **`10.00 / 10.31`** | `-1.35 ms` (`-11.9%`) | `100.0` | `304 / 887k` | `true` | `0` |
| `palmera` | `11.25 / 11.71` | **`11.15 / 11.43`** | `-0.10 ms` (`-0.9%`) | `89.7` | `255 / 1,123k` | `true` | `0` |
| `northpass` | `12.92 / 13.13` | **`10.90 / 11.21`** | `-2.02 ms` (`-15.6%`) | `91.7` | `341 / 1,097k` | `true` | `0` |

*(Why `high` runs `~0.5–1.0 ms` slower than `ultra` on `city`/`lowkey`: `high` runs `SMAA`, `ultra` runs `TAA`.)*

---

## 2. Full 42-Config Matrix (`origin/main` `77c93d57`, Driving Day / Night / Rain)

- **42 / 42 configs loaded cleanly:** `0` console/page errors, `0%` black pixels, `0` in-play pipeline compiles (`0/0/0`).
- Wall-clock `p50/p95` ms were collected while holding `W` under host CPU load `~10–12`.

| Backend | Map | Tier | Boot | Day p50/p95 | Night p50/p95 | Rain p50/p95 | Draws / Tris | Compiles | Black% | Errors |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| webgpu | city | phone | 21.2 s | 14.1/32.8 | 12.2/27.8 | 13/25.7 | 89 / 174k | 0/0/0 | 0% | 0 |
| webgpu | city | high | 28.2 s | 37.3/80.5 | 30.2/56.1 | 32.9/61.9 | 328 / 867k | 0/0/0 | 0% | 0 |
| webgpu | city | ultra | 20.3 s | 26.5/42.1 | 24.9/32.9 | 26.4/36.8 | 337 / 893k | 0/0/0 | 0% | 0 |
| webgpu | lowkey | phone | 11.2 s | 11.6/22.5 | 10.8/24.1 | 9.4/14.7 | 115 / 135k | 0/0/0 | 0% | 0 |
| webgpu | lowkey | high | 14.9 s | 25.1/51.8 | 21.7/27.9 | 25.5/29.7 | 371 / 1123k | 0/0/0 | 0% | 0 |
| webgpu | lowkey | ultra | 16.0 s | 38.9/71.4 | 23.7/43.4 | 32.1/49 | 384 / 1154k | 0/0/0 | 0% | 0 |
| webgpu | sterling | phone | 12.0 s | 15.9/36.5 | 14.2/40.7 | 22.1/50.5 | 95 / 147k | 0/0/0 | 0% | 0 |
| webgpu | sterling | high | 18.1 s | 47.5/93.3 | 36.7/60.3 | 33.8/46.7 | 308 / 711k | 0/0/0 | 0% | 0 |
| webgpu | sterling | ultra | 14.8 s | 36.1/61.8 | 32.9/63.7 | 34.7/49.3 | 309 / 711k | 0/0/0 | 0% | 0 |
| webgpu | northridge | phone | 13.4 s | 10.9/25.3 | 9.6/21.9 | 9.7/24.1 | 79 / 161k | 0/0/0 | 0% | 0 |
| webgpu | northridge | high | 20.6 s | 28.8/56.3 | 29.7/66.2 | 23.2/64.3 | 262 / 884k | 0/0/0 | 0% | 0 |
| webgpu | northridge | ultra | 20.3 s | 22.5/36.5 | 20.9/30 | 20.6/29.2 | 396 / 1502k | 0/0/0 | 0% | 0 |
| webgpu | testlake | phone | 9.2 s | 10/25.2 | 8.5/13.6 | 7.3/10.9 | 80 / 94k | 0/0/0 | 0% | 0 |
| webgpu | testlake | high | 13.9 s | 25.1/46 | 18.3/36.9 | 17.5/32 | 292 / 860k | 0/0/0 | 0% | 0 |
| webgpu | testlake | ultra | 15.1 s | 23.4/45.4 | 19.6/32.1 | 25.2/42.5 | 303 / 901k | 0/0/0 | 0% | 0 |
| webgpu | palmera | phone | 15.7 s | 11.2/27.7 | 11.6/24.5 | 11.3/19 | 94 / 185k | 0/0/0 | 0% | 0 |
| webgpu | palmera | high | 21.3 s | 25.7/57.3 | 32.3/60.3 | 27.6/58.7 | 240 / 1350k | 0/0/0 | 0% | 0 |
| webgpu | palmera | ultra | 18.7 s | 28.4/46.6 | 27.2/68.2 | 30.1/64.7 | 235 / 1338k | 0/0/0 | 0% | 0 |
| webgpu | northpass | phone | 13.6 s | 9.7/17.1 | 8/12.5 | 8.6/14.1 | 79 / 90k | 0/0/0 | 0% | 0 |
| webgpu | northpass | high | 18.5 s | 26.2/53.3 | 23.3/43.7 | 22.6/41.5 | 319 / 1253k | 0/0/0 | 0% | 0 |
| webgpu | northpass | ultra | 18.7 s | 25.6/55.4 | 21.3/44 | 20.9/35.2 | 344 / 1492k | 0/0/0 | 0% | 0 |
| webgl | city | phone | 16.4 s | 12.6/27.8 | 9.5/11.6 | 9.5/18.6 | 92 / 174k | 0/0/0 | 0% | 0 |
| webgl | city | high | 24.5 s | 32.7/52.5 | 27.7/45 | 28.9/37.9 | 328 / 887k | 0/0/0 | 0% | 0 |
| webgl | city | ultra | 24.4 s | 33.7/52.1 | 29.1/46.3 | 30.8/46.9 | 472 / 1656k | 0/0/0 | 0% | 0 |
| webgl | lowkey | phone | 13.5 s | 19/73.4 | 17.2/32.7 | 24.8/86.8 | 97 / 128k | 0/0/0 | 0% | 0 |
| webgl | lowkey | high | 26.7 s | 50.8/120.1 | 46.3/100.9 | 68.9/412.1 | 365 / 1113k | 0/0/0 | 0% | 0 |
| webgl | lowkey | ultra | 22.7 s | 35.7/66.3 | 28.2/43.7 | 32.9/48.9 | 384 / 1161k | 0/0/0 | 0% | 0 |
| webgl | sterling | phone | 13.2 s | 19.1/43.3 | 15.5/37.3 | 25.6/62.8 | 92 / 143k | 0/0/0 | 0% | 0 |
| webgl | sterling | high | 19.7 s | 45.1/82 | 39/63.6 | 40.5/66.4 | 304 / 693k | 0/0/0 | 0% | 0 |
| webgl | sterling | ultra | 21.2 s | 46.9/89.3 | 38.8/67.6 | 41.5/60.9 | 427 / 1124k | 0/0/0 | 0% | 0 |
| webgl | northridge | phone | 14.1 s | 11.7/26.6 | 10.4/18.3 | 9.8/17.1 | 78 / 159k | 0/0/0 | 0% | 0 |
| webgl | northridge | high | 23.1 s | 45.9/95.3 | 23.7/46.6 | 28.8/58.1 | 262 / 877k | 0/0/0 | 0% | 0 |
| webgl | northridge | ultra | 22.6 s | 30.3/47.7 | 24.7/45.1 | 25.1/38.7 | 395 / 1514k | 0/0/0 | 0% | 0 |
| webgl | testlake | phone | 10.9 s | 9.8/17.5 | 11.9/27.6 | 9.1/14.8 | 79 / 94k | 0/0/0 | 0% | 0 |
| webgl | testlake | high | 20.0 s | 30.6/60.4 | 24/41.3 | 21.2/35.9 | 297 / 863k | 0/0/0 | 0% | 0 |
| webgl | testlake | ultra | 18.9 s | 33.4/56.6 | 24.9/57 | 23.7/31.6 | 300 / 898k | 0/0/0 | 0% | 0 |
| webgl | palmera | phone | 16.3 s | 14.8/32.4 | 19.7/37.9 | 20.1/61.9 | 84 / 161k | 0/0/0 | 0% | 0 |
| webgl | palmera | high | 30.2 s | 43.4/93.7 | 60.8/97.6 | 32.6/56.5 | 236 / 1298k | 0/0/0 | 0% | 0 |
| webgl | palmera | ultra | 23.9 s | 37.5/59.4 | 38.4/59.5 | 37.6/62.5 | 367 / 2105k | 0/0/0 | 0% | 0 |
| webgl | northpass | phone | 14.7 s | 12/28.1 | 10/19.6 | 11.8/26.3 | 80 / 90k | 0/0/0 | 0% | 0 |
| webgl | northpass | high | 29.4 s | 39.5/76.1 | 27.8/43.9 | 33/52.8 | 318 / 1203k | 0/0/0 | 0% | 0 |
| webgl | northpass | ultra | 27.1 s | 41.5/137.5 | 32.3/50 | 30.8/46.4 | 476 / 2244k | 0/0/0 | 0% | 0 |

*(After fixes, WebGL 2 `high` re-verified clean on `city`, `lowkey`, `northpass`, and `palmera`, `0` errors.)*

---

## 3. Leaks Found & Fixed + 10 Sequential Crossings (WebGPU `high`)

1. **`water: disturbers 128^2` GPU texture leak (+1 tex / +0.13 MB per prepare/drop, even without `?fresneldev=1`):**
   - `CurbsidePhase6World` bound `islandWake.tex.value` in its constructor (overwriting the running world during background `NextPlace` boot) and `disposeDetail()` never called `phase6.dispose()`.
   - Fixed by binding lazily in `frame()` only when `bindWake !== false` (`!pipeline.isWaiting`), adding `resetIslandWake()`, and calling `phase6.dispose()` inside `disposeDetail()`.
2. **`__fresnelPipeline` / `onFatal` JS closure leak (180–265 MB retained on `?fresneldev=1`):**
   - `GamePipeline`'s constructor overwrote `globalThis.__fresnelPipeline` even for forked background worlds, `end()` never cleared `onFatal`/`onLost` or deleted `__fresnelPipeline`, and `createGpuRenderer` kept the first map's raw `onFatal` closure.
   - Fixed in `src/webgpu/game/gamePipeline.ts`.
   - **Verified prepare/drop × 3 + full `city_ready` drop (`window.gc()`):** `tex: 106 → 106 → 106 → 106 → (222) → 106`, `geos: 573 → 573`, `memMB: 321.18 → 321.18` (exact zero GPU leak), `samePipe: true`. *(JS heap still grew `176.5 → 458.4 MB` during repeated rapid `letGo()` tests before plateauing around `~600 MB` in the 10-crossing run below; worth checking remaining JS-only `NextPlace` retainers if targeting 2 GB mobile tabs.)*

| # | Switch | `geos` | `tex` | `memMB` | `heapMB` | `taskMs` | `readyInMs` | `longestStepMs` | `hudHidden` |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---|
| Start | `city` | 570 | 127 | 414.0 | 240.9 | — | — | — | `true` |
| 0 | `city → lowkey` | 573 | 103 | 312.1 | 342.2 | 55.5 ms | 14.0 s | 106.1 ms | `true` |
| 1 | `lowkey → northridge` | 756 | 105 | 363.0 | 529.4 | 10.1 ms | 19.4 s | 141.6 ms | `true` |
| 2 | `northridge → northpass` | 678 | 107 | 391.8 | 630.9 | 21.2 ms | 21.7 s | 112.0 ms | `true` |
| 3 | `northpass → northridge` | 756 | 105 | 363.0 | 643.9 | 9.6 ms | 18.9 s | 76.3 ms | `true` |
| 4 | `northridge → lowkey` | 573 | 103 | 312.1 | 612.0 | 31.9 ms | 13.4 s | 58.5 ms | `true` |
| 5 | `lowkey → palmera` | 670 | 105 | 362.6 | 609.3 | 8.6 ms | 21.7 s | 180.7 ms | `true` |
| 6 | `palmera → sterling` | 553 | 114 | 354.2 | 594.1 | 7.4 ms | 16.6 s | 106.6 ms | `true` |
| 7 | `sterling → city` | 570 | 124 | 405.0 | 612.3 | 8.7 ms | 16.8 s | 97.4 ms | `true` |
| 8 | `city → testlake` | 471 | 102 | 289.0 | 607.6 | 7.4 ms | 11.3 s | 92.3 ms | `true` |
| 9 | `testlake → city` | 570 | 124 | 405.0 | 599.7 | 7.3 ms | 16.4 s | 95.0 ms | `true` |

`errors: []`, `samePipe: true` on all 10/10 switches. Returning to `lowkey` (#0 vs #4), `northridge` (#1 vs #3), and `city` (#7 vs #9) hit the **exact same `geos` / `tex` / `memMB`** (`0.0 MB` GPU drift). Also verified live road crossing `city → lowkey` (`taskMs: 82.6 ms`, `readyInMs: 35.6 s`, `longestStepMs: 166.5 ms`).

---

## 4. Fault Status (`HARDWARE_REPORT_QUADRO_P1000.md` & `CURBSIDE_MATRIX_REPORT.md`)

- **Closed:** WebGPU `ultra` black screen (5/5 → 0/21 black on rc.65), `hyper-impostor:*` Tint IR errors on City (`0` errors across all 42 configs), WebGL 2 `northridge` `high`/`ultra` slow shader boot (`6/8, 59%` → `22.6–23.1 s`), early in-play `OrthographicCamera` compiles (`0` compiles across all 42 configs), left-side 450 px HUD card expanded with `?play=1` / across crossings (now collapsed by default, toggleable via `Menu`/`H`), Low Key floating civic beacon slabs (`src/world/cityMap.ts` flush-mounted + `places/lowkey.ts` `beacons: false`), Palmera spawn camera blocked by motel portico (`places/palmera.ts` `start` moved onto Ocean Parade), `water: disturbers 128^2` GPU texture leak, `__fresnelPipeline`/`onFatal` retainer leak.
- **Not a bug:** Yellow/grey flat rectangular slab seen on straight lanes in Sterling/Northpass/Low Key is the intentional Curbside stunt ramp/kicker (`kicker_lip` / `ramp_lip`, `examples/curbside-city/ramps.ts`).
- **Remaining / noted honestly:**
  - `switchMap` with `skipTitle: true` resets camera to overhead instead of preserving chase view (`cross10_*` shots).
  - Northpass intersection has a small fallen bench/prop near the crosswalk in both `before` and `after` captures.
  - Chase camera can still trigger harsh 4×4 Bayer `seeThrough` dither when backed tight against a shopfront awning (`curbside-fault-05m-tint-and-clip.png`); not altered in this pass.
  - `heapMB` plateaued at `~600 MB` in the 10-crossing run (stable after #2, no runaway growth); deeper V8 profiling of `NextPlace` rapid-abort JS heap remains optional follow-up.

---

## 5. Verification

- `npm run typecheck`: **PASS** (`0` errors)
- `vitest` (`curbsideNightSky`, `curbsidePhase6`, `curbsideTravel`, `mapIslandLook1to1`, `curbsidePalmera`, `highwayDressing`, `phase6ModuleFixes`, `phase6More1to1`, `curbsideFlourishesAndTouch`, `gamePipelineEffects`): **10/10 files, 155/155 tests PASS** (re-ran `curbsidePalmera` + `curbsideTravel` 59/59 PASS after Palmera spawn edit)
- `npx vite build`: **PASS** (`16.48 s`)
