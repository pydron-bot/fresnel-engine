# Live Curbside Cold & Warm Loading Benchmark — Quadro P1000

- **Date:** 2026-12-23
- **Target:** Live Curbside (`https://deeek.org/fresnel-engine/curbside-city/index.html?map=<map>&tier=<tier>&backend=<backend>&play=1&view=chase&fresneldev=1`)
- **Version observed:** `v9.0.0-rc.54` (last: `v9.0.0-rc.54`)
- **Browser / GPU:** Chromium `153.0.8010.12` (`xvfb-run -a`, `headless: false`, Vulkan), NVIDIA Quadro P1000 (`nvidia` / `pascal`), `1280×720`
- **Method:** Fresh persistent profile per `(backend, map, tier)` for cold load (up to 3 min), then `page.reload()` with cache kept for warm reload. Post-load frame times measured over 15 s of active play starting **2 s after** `window.curbsideBootTimings` recorded playable.
- **Raw JSONL (full `bootTimings`):** [curbside-loading-quadro-p1000.jsonl](curbside-loading-quadro-p1000.jsonl)
- **No Curbside or engine files were modified.**

## Summary

- **40 / 40 boots completed within 3 min** with **`0` console or page errors** across all 5 maps, `high` and `ultra`, WebGPU and WebGL 2.
- **WebGPU:** cold `20.1–29.7 s`, warm `18.7–28.9 s`. Post-load `p50=16.7–33.3 ms`, **`p95=33.3–33.4 ms`** across all 20 runs.
- **WebGL 2:** cold `30.3–53.8 s`, warm `28.4–53.3 s` (explaining why the earlier 46 s audit caught `webgl_northridge_high`/`ultra` at `59%`). Post-load `p50=16.7–33.3 ms`, **`p95=33.4 ms`** on 16/20 runs (`49.9–50.0 ms` on warm `city`/`lowkey`).
- **Warm reload saves only `0.5–2.0 s`**, confirming boot time is dominated by shader build / `prewarm` compilation rather than network fetches.
- **Separating loading from play** eliminates the `100–233 ms` `p95` figures seen in the earlier 50-config audit.

## Cold vs Warm Table (`bootTotalMs` & Separate Post-Load Frame Times)

| Backend | Map | Tier | Cold Boot (s) | Cold Play p50 / p95 / max (ms) | Warm Boot (s) | Warm Play p50 / p95 / max (ms) | Errs (C/W) | Slowest Cold Step |
|---|---|---|---|---|---|---|---|---|
| webgpu | city | high | 27.2 | 16.7 / 33.4 / 200 | 25.3 | 16.7 / 33.4 / 133.4 | 0/0 | `prewarm` (19.7 s) |
| webgpu | city | ultra | 26.9 | 16.8 / 33.4 / 200 | 25.8 | 33.3 / 33.4 / 150 | 0/0 | `prewarm` (19.7 s) |
| webgpu | sterling | high | 21.4 | 16.7 / 33.3 / 183.3 | 20.2 | 16.7 / 33.4 / 133.3 | 0/0 | `prewarm` (16.8 s) |
| webgpu | sterling | ultra | 21.7 | 16.7 / 33.4 / 183.4 | 20.2 | 16.7 / 33.4 / 133.3 | 0/0 | `prewarm` (16.9 s) |
| webgpu | lowkey | high | 22.7 | 16.7 / 33.4 / 199.9 | 21.3 | 16.7 / 33.4 / 150 | 0/0 | `prewarm` (17.9 s) |
| webgpu | lowkey | ultra | 22.7 | 16.7 / 33.4 / 183.3 | 21.7 | 16.7 / 33.4 / 150 | 0/0 | `prewarm` (17.8 s) |
| webgpu | northridge | high | 29.7 | 16.7 / 33.3 / 183.3 | 28.2 | 16.7 / 33.4 / 133.3 | 0/0 | `prewarm` (23.6 s) |
| webgpu | northridge | ultra | 29.7 | 16.7 / 33.4 / 183.4 | 28.9 | 16.7 / 33.4 / 133.3 | 0/0 | `prewarm` (23.6 s) |
| webgpu | testlake | high | 20.1 | 16.7 / 33.4 / 200 | 18.9 | 16.7 / 33.4 / 133.3 | 0/0 | `prewarm` (15.4 s) |
| webgpu | testlake | ultra | 20.1 | 16.7 / 33.4 / 183.3 | 18.7 | 16.7 / 33.4 / 133.4 | 0/0 | `prewarm` (15.5 s) |
| webgl | city | high | 42.1 | 33.3 / 33.4 / 200 | 40.4 | 33.3 / 49.9 / 150 | 0/0 | `prewarm` (34.7 s) |
| webgl | city | ultra | 43.2 | 33.3 / 33.4 / 200 | 42.8 | 33.3 / 50 / 150.1 | 0/0 | `prewarm` (36.3 s) |
| webgl | sterling | high | 33.1 | 16.7 / 33.4 / 183.4 | 31.6 | 16.7 / 33.4 / 133.3 | 0/0 | `prewarm` (28.4 s) |
| webgl | sterling | ultra | 35.0 | 16.7 / 33.4 / 200.1 | 33.1 | 33.3 / 33.4 / 150 | 0/0 | `prewarm` (30.5 s) |
| webgl | lowkey | high | 35.5 | 33.3 / 33.4 / 199.9 | 33.9 | 33.3 / 49.9 / 150 | 0/0 | `prewarm` (30.7 s) |
| webgl | lowkey | ultra | 37.1 | 33.3 / 33.4 / 200 | 35.8 | 33.3 / 50 / 150 | 0/0 | `prewarm` (32.3 s) |
| webgl | northridge | high | 51.0 | 16.8 / 33.4 / 66.6 | 50.3 | 33.3 / 33.4 / 50.1 | 0/0 | `prewarm` (45.2 s) |
| webgl | northridge | ultra | 53.8 | 33.3 / 33.4 / 66.6 | 53.3 | 33.3 / 33.4 / 66.6 | 0/0 | `prewarm` (47.9 s) |
| webgl | testlake | high | 30.3 | 33.3 / 33.4 / 200 | 28.4 | 33.3 / 33.4 / 133.3 | 0/0 | `prewarm` (25.9 s) |
| webgl | testlake | ultra | 31.4 | 33.3 / 33.4 / 200 | 29.7 | 33.3 / 33.4 / 183.3 | 0/0 | `prewarm` (27.0 s) |

## Top 15 Slowest Boot Steps (Across All 40 Boots)

| Step | Parallel | Count | Avg (ms) | Max (ms) | Worst Config |
|---|---|---|---|---|---|
| `prewarm` | no | 40 | 26105 | 48401 | webgl_northridge_ultra (warm) |
| `  prewarm: main-thread build` | yes | 40 | 25256 | 46926 | webgl_northridge_ultra (warm) |
| `world: sky` | no | 40 | 1702 | 1758 | webgl_testlake_high (cold) |
| `asset: vehicles.glb` | yes | 40 | 788 | 1561 | webgpu_city_ultra (cold) |
| `asset: storefronts` | yes | 16 | 1030 | 1559 | webgpu_city_high (cold) |
| `asset: pickups` | yes | 40 | 699 | 1433 | webgl_city_ultra (cold) |
| `asset: debris` | yes | 40 | 693 | 1427 | webgpu_city_ultra (cold) |
| `asset: props` | yes | 40 | 690 | 1425 | webgl_city_ultra (cold) |
| `asset: park materials` | yes | 8 | 1099 | 1420 | webgpu_city_high (cold) |
| `asset: street materials` | yes | 40 | 398 | 1420 | webgpu_city_high (cold) |
| `asset: characters` | yes | 40 | 685 | 1417 | webgpu_city_ultra (cold) |
| `world: look, edges, collision` | no | 40 | 655 | 1365 | webgl_city_high (cold) |
| `asset: fracture` | yes | 40 | 605 | 1336 | webgpu_city_ultra (cold) |
| `asset: weapons` | yes | 40 | 560 | 1306 | webgpu_city_ultra (cold) |
| `asset: island models` | yes | 40 | 390 | 1104 | webgl_city_ultra (cold) |
