# Curbside Travel Report — Real GPU (`origin/wip/travel` `7dbb35d4`)

Benchmark of Curbside's seamless town-to-town driving on a real NVIDIA GPU, report only (no Curbside or travel code modified or copied onto `feat/tether-aaa`).

## Environment & Commit Tested

- **Branch / Commit:** `origin/wip/travel` at `7dbb35d4` (`Merge main (9.0.0-rc.54) into travel`). `origin/main` was `49e7a749` (`9.0.0-rc.57`, travel had not landed).
- **Command:** `FRESNEL_GPU=1 xvfb-run -a node scripts/travel-probe.mjs` (uses `scripts/headless-gpu.mjs`'s real-GPU Vulkan path; no edits to `scripts/headless-gpu.mjs` needed).
- **Default route (6 legs):** `city,lowkey,northridge,lowkey,city,sterling,city` at default `640×360` (`--shots=` runs used `960×540`).
- **GPU:** `NVIDIA Quadro P1000` (`4096 MiB`, driver `580.196.07`, Vulkan `1.4.312`).
- **Browser:** Playwright Chromium `153.0.8010.12`.
  - WebGL 2 `UNMASKED_RENDERER_WEBGL`: `ANGLE (NVIDIA, Vulkan 1.4.312 (NVIDIA Quadro P1000 (0x00001CB1)), NVIDIA)` (`KHR_parallel_shader_compile`: `false`).
  - WebGPU `adapter.info`: `{ vendor: "nvidia", architecture: "pascal", isFallbackAdapter: false }`.

## Executive Summary

- **Reliability:** `100 / 100` crossings passed cleanly (`48` across the 8 default-route runs, `48` across both `--laps=4` runs, `4` in the `--shots=` runs): **`0` failures, `0` solid-mist fallbacks, `0` page errors, `0` console errors, `0` mid-play pipeline compiles (`inPlay = 0`).**
- **Hand-over itself is fast:** `taskMs` was **`9–31 ms`** on `47/48` default legs (one `75 ms` spike on WebGL 2 `high` r1 `sterling -> city`), and `stillGoingOverMs` was **`33–133 ms`** on `46/48` legs.
- **Two worst still moments a player sees (and their causes):**
  1. **Every backend & tier, entering `northridge` or `city` (`733–1,067 ms` on the way):** matches `longestStepMs` (`726–1,055 ms after (paint)`). Directly after `timer.lap('(paint)')` at `examples/curbside-city/game.ts:882`, `enhanceCurbsideVisualParity(...)` at `game.ts:883` runs **synchronously with zero `await host.rest()` inside it**, blocking frames for the full step inside `world: look, edges, collision` (`3.7–5.3 s` total).
  2. **WebGL 2 `high` (and occasionally WebGL 2 `phone`), during `prewarm` and right after hand-over (`1,317–2,150 ms`):** `KHR_parallel_shader_compile` is `false` on ANGLE Vulkan NVIDIA in Chromium `153`, and WebGL 2 reports **`shared: 0, builds reused: 0`** vs `shared: 3–28, builds reused: 190–226` on WebGPU. That drives `prewarm` on `lowkey -> city` up to `39.2–42.1 s` (`24.8–26.4 s` main-thread build; `readyInS: 41–60 s`) and causes single-slice stalls up to `2,138 ms` after `fx atlases, see-through, lights` (on the way) plus `1,317–1,383 ms` `stillGoingOverMs` spikes (two of 12 WebGL 2 `high` legs; also one `1,000 ms` `over` spike on WebGL 2 `phone` during `--laps=4`).
- **Memory & GPU leaks (`--laps=4`, 24 crossings each):** **Zero growth on both renderers.** Every GPU counter (`geometries`, `textures`, `mb`, `pipelines`, `nodes`, `attributes`, `programs`, `renderTargets`, `uniformBuffers`) was bit-for-bit identical from crossing `6` through crossing `24` (`heapMB`: `97 → 103 MB` WebGPU, `115 → 121 MB` WebGL 2).
- **Console warnings:** Every WebGPU run logged two validation warnings (`Draw with an index count of 0 is unusual`, `Draw with a vertex count of 0 is unusual`). WebGL 2 logged `0` warnings.
- **Minor traffic collisions:** `northridge -> lowkey` recorded minor car hits on 3 of 8 runs (`16` hp on WebGPU `phone` r1, `30` hp on WebGL 2 `high` r1, `59` hp on WebGL 2 `high` r2), while keeping speed (`28.7–38.7 m/s`).

## Summary Across the 8 Default-Route Runs

| Config | Worst `still` (ms) | Worst `over` (ms) | Worst `task` (ms) | Worst `slice` (ms) | Ready range (mean) | Cruise / prep median frame |
|---|---:|---:|---:|---:|---:|---|
| WebGPU `phone` r1 | `950` | `83` | `27` | `949` | `10–18 s` (`14.5 s`) | `17 / 17 ms` |
| WebGPU `phone` r2 | `950` | `83` | `26` | `947` | `10–17 s` (`13.7 s`) | `17 / 17 ms` |
| WebGPU `high` r1 | `1,017` | `100` | `23` | `1,012` | `26–41 s` (`33.3 s`) | `17 / 17–33 ms` |
| WebGPU `high` r2 | `1,067` | `83` | `25` | `1,055` | `27–40 s` (`33.0 s`) | `17 / 17–33 ms` |
| WebGL 2 `phone` r1 | `933` | `83` | `29` | `936` | `21–32 s` (`25.5 s`) | `17 / 17 ms` |
| WebGL 2 `phone` r2 | `933` | `83` | `31` | `938` | `21–32 s` (`25.5 s`) | `17 / 17 ms` |
| WebGL 2 `high` r1 | `2,150` | `1,317` | `75` | `2,138` | `42–60 s` (`48.5 s`) | `17 / 33–50 ms` |
| WebGL 2 `high` r2 | `1,517` | `1,383` | `31` | `1,491` | `41–60 s` (`48.3 s`) | `17 / 17–50 ms` |

### `prewarm` & shader-reuse comparison (`lowkey -> city`)

| Run | `world: look, edges, collision` | `prewarm` | `main-thread build` | `shared` | `builds reused` | `compiled while building` | `readyInS` |
|---|---:|---:|---:|---:|---:|---:|---:|
| WebGPU `phone` r1 | `3,902 ms` | `8,033 ms` | `3,754 ms` | `3` | `190` | `41` | `17 s` |
| WebGPU `phone` r2 | `4,029 ms` | `7,633 ms` | `3,773 ms` | `3` | `190` | `40` | `16 s` |
| WebGPU `high` r1 | `3,996 ms` | `27,072 ms` | `14,131 ms` | `28` | `226` | `182` | `38 s` |
| WebGPU `high` r2 | `4,176 ms` | `25,649 ms` | `14,091 ms` | `28` | `226` | `182` | `36 s` |
| WebGL 2 `phone` r1 | `3,866 ms` | `19,210 ms` | `10,956 ms` | `0` | `0` | `0` | `28 s` |
| WebGL 2 `phone` r2 | `3,831 ms` | `19,021 ms` | `10,847 ms` | `0` | `0` | `0` | `28 s` |
| WebGL 2 `high` r1 | `3,893 ms` | `42,111 ms` | `26,393 ms` | `0` | `0` | `0` | `53 s` |
| WebGL 2 `high` r2 | `4,847 ms` | `39,154 ms` | `24,844 ms` | `0` | `0` | `0` | `51 s` |

## Per-Leg Results (All 48 Default-Route Legs)

Note: in every leg with `still > 500 ms`, `stillDuring` reported `no frame at all` — confirming the main thread itself was blocked during those gaps rather than showing the solid mist card or loader.

### WebGPU `phone` run 1 (`problems: 0`)
| Leg | Seamless | Still ms (way / over) | Task ms | Slice ms | Ready | Frames (free / prep) | Speed (m/s) | `inPlay` | Hits | Longest slice cause |
|---|:---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `city to lowkey` | yes | 250 (250 / 67) | 27 | 561 | 14 s | 17 / 17 ms | 41.9 → 41.9 | 0 | 0 | 561 ms after world: systems, HUD, wiring |
| `lowkey to northridge` | yes | 767 (767 / 83) | 25 | 763 | 16 s | 17 / 17 ms | 42 → 41.5 | 0 | 0 | 763 ms after (paint) |
| `northridge to lowkey` | yes | 233 (233 / 50) | 10 | 573 | 10 s | 17 / 17 ms | 28.7 → 29.8 | 0 | 16 (1) | 573 ms after wait for assets |
| `lowkey to city` | yes | 917 (917 / 67) | 10 | 895 | 17 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 895 ms after (paint) |
| `city to sterling` | yes | 167 (167 / 50) | 10 | 551 | 12 s | 17 / 17 ms | 41.8 → 41.8 | 0 | 0 | 551 ms after world: systems, HUD, wiring |
| `sterling to city` | yes | 950 (950 / 50) | 10 | 949 | 18 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 949 ms after (paint) |

### WebGPU `phone` run 2 (`problems: 0`)
| Leg | Seamless | Still ms (way / over) | Task ms | Slice ms | Ready | Frames (free / prep) | Speed (m/s) | `inPlay` | Hits | Longest slice cause |
|---|:---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `city to lowkey` | yes | 250 (250 / 50) | 19 | 548 | 13 s | 17 / 17 ms | 41.9 → 41.9 | 0 | 0 | 548 ms after world: systems, HUD, wiring |
| `lowkey to northridge` | yes | 733 (733 / 83) | 26 | 726 | 15 s | 17 / 17 ms | 41.9 → 41.4 | 0 | 0 | 726 ms after (paint) |
| `northridge to lowkey` | yes | 200 (200 / 50) | 11 | 577 | 10 s | 17 / 17 ms | 29.3 → 30.3 | 0 | 0 | 577 ms after wait for assets |
| `lowkey to city` | yes | 933 (933 / 67) | 9 | 940 | 16 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 940 ms after (paint) |
| `city to sterling` | yes | 200 (200 / 33) | 10 | 559 | 11 s | 17 / 17 ms | 41.8 → 41.8 | 0 | 0 | 559 ms after world: systems, HUD, wiring |
| `sterling to city` | yes | 950 (950 / 33) | 9 | 947 | 17 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 947 ms after (paint) |

### WebGPU `high` run 1 (`problems: 0`)
| Leg | Seamless | Still ms (way / over) | Task ms | Slice ms | Ready | Frames (free / prep) | Speed (m/s) | `inPlay` | Hits | Longest slice cause |
|---|:---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `city to lowkey` | yes | 250 (250 / 67) | 19 | 592 | 31 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 592 ms after wait for assets |
| `lowkey to northridge` | yes | 1017 (1017 / 100) | 23 | 1012 | 41 s | 17 / 17 ms | 42 → 41.5 | 0 | 0 | 1012 ms after (paint) |
| `northridge to lowkey` | yes | 217 (217 / 50) | 10 | 570 | 26 s | 17 / 33 ms | 36.9 → 36.7 | 0 | 0 | 570 ms after wait for assets |
| `lowkey to city` | yes | 900 (900 / 67) | 10 | 896 | 38 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 896 ms after (paint) |
| `city to sterling` | yes | 217 (217 / 50) | 10 | 565 | 27 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 565 ms after world: systems, HUD, wiring |
| `sterling to city` | yes | 1000 (1000 / 67) | 10 | 970 | 37 s | 17 / 17 ms | 41.8 → 41.8 | 0 | 0 | 970 ms after (paint) |

### WebGPU `high` run 2 (`problems: 0`)
| Leg | Seamless | Still ms (way / over) | Task ms | Slice ms | Ready | Frames (free / prep) | Speed (m/s) | `inPlay` | Hits | Longest slice cause |
|---|:---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `city to lowkey` | yes | 233 (233 / 67) | 19 | 572 | 29 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 572 ms after wait for assets |
| `lowkey to northridge` | yes | 1067 (1067 / 83) | 25 | 1055 | 40 s | 17 / 17 ms | 42 → 41.7 | 0 | 0 | 1055 ms after (paint) |
| `northridge to lowkey` | yes | 217 (217 / 67) | 11 | 583 | 27 s | 17 / 33 ms | 37.5 → 38 | 0 | 0 | 583 ms after wait for assets |
| `lowkey to city` | yes | 917 (917 / 67) | 11 | 907 | 36 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 907 ms after (paint) |
| `city to sterling` | yes | 217 (217 / 67) | 10 | 583 | 28 s | 17 / 33 ms | 42 → 42 | 0 | 0 | 583 ms after world: systems, HUD, wiring |
| `sterling to city` | yes | 1000 (1000 / 50) | 9 | 993 | 38 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 993 ms after (paint) |

### WebGL 2 `phone` run 1 (`problems: 0`)
| Leg | Seamless | Still ms (way / over) | Task ms | Slice ms | Ready | Frames (free / prep) | Speed (m/s) | `inPlay` | Hits | Longest slice cause |
|---|:---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `city to lowkey` | yes | 233 (233 / 50) | 20 | 545 | 23 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 545 ms after world: systems, HUD, wiring |
| `lowkey to northridge` | yes | 733 (733 / 83) | 29 | 741 | 32 s | 17 / 17 ms | 42 → 41.7 | 0 | 0 | 741 ms after (paint) |
| `northridge to lowkey` | yes | 550 (550 / 67) | 10 | 578 | 21 s | 17 / 17 ms | 37.3 → 37.1 | 0 | 0 | 578 ms after wait for assets |
| `lowkey to city` | yes | 933 (933 / 67) | 10 | 880 | 28 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 880 ms after (paint) |
| `city to sterling` | yes | 517 (517 / 33) | 10 | 558 | 21 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 558 ms after world: systems, HUD, wiring |
| `sterling to city` | yes | 933 (933 / 34) | 12 | 936 | 28 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 936 ms after (paint) |

### WebGL 2 `phone` run 2 (`problems: 0`)
| Leg | Seamless | Still ms (way / over) | Task ms | Slice ms | Ready | Frames (free / prep) | Speed (m/s) | `inPlay` | Hits | Longest slice cause |
|---|:---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `city to lowkey` | yes | 233 (233 / 50) | 19 | 547 | 23 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 547 ms after world: systems, HUD, wiring |
| `lowkey to northridge` | yes | 733 (733 / 83) | 31 | 735 | 32 s | 17 / 17 ms | 42 → 41.5 | 0 | 0 | 735 ms after (paint) |
| `northridge to lowkey` | yes | 583 (583 / 50) | 10 | 565 | 21 s | 17 / 17 ms | 37.6 → 37.3 | 0 | 0 | 565 ms after wait for assets |
| `lowkey to city` | yes | 917 (917 / 67) | 10 | 871 | 28 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 871 ms after (paint) |
| `city to sterling` | yes | 550 (550 / 33) | 10 | 556 | 21 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 556 ms after world: systems, HUD, wiring |
| `sterling to city` | yes | 933 (933 / 50) | 14 | 938 | 28 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 938 ms after (paint) |

### WebGL 2 `high` run 1 (`problems: 0`)
| Leg | Seamless | Still ms (way / over) | Task ms | Slice ms | Ready | Frames (free / prep) | Speed (m/s) | `inPlay` | Hits | Longest slice cause |
|---|:---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `city to lowkey` | yes | 233 (233 / 67) | 26 | 571 | 42 s | 17 / 33 ms | 42 → 42 | 0 | 0 | 571 ms after wait for assets |
| `lowkey to northridge` | yes | 1017 (1017 / 100) | 30 | 999 | 60 s | 17 / 33 ms | 42 → 41.7 | 0 | 0 | 999 ms after (paint) |
| `northridge to lowkey` | yes | 1500 (1500 / 67) | 11 | 1465 | 43 s | 17 / 50 ms | 38.7 → 38.5 | 0 | 30 (2) | 1465 ms after fx atlases, see-through, lights |
| `lowkey to city` | yes | 2150 (2150 / 100) | 11 | 2138 | 53 s | 17 / 33 ms | 41.9 → 41.9 | 0 | 0 | 2138 ms after fx atlases, see-through, lights |
| `city to sterling` | yes | 1467 (1467 / 1317) | 11 | 1438 | 43 s | 17 / 33 ms | 42 → 42 | 0 | 0 | 1438 ms after fx atlases, see-through, lights |
| `sterling to city` | yes | 967 (967 / 133) | 75 | 955 | 50 s | 17 / 33 ms | 42 → 42 | 0 | 0 | 955 ms after (paint) |

### WebGL 2 `high` run 2 (`problems: 0`)
| Leg | Seamless | Still ms (way / over) | Task ms | Slice ms | Ready | Frames (free / prep) | Speed (m/s) | `inPlay` | Hits | Longest slice cause |
|---|:---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `city to lowkey` | yes | 233 (233 / 67) | 21 | 565 | 42 s | 17 / 33 ms | 42 → 42 | 0 | 0 | 565 ms after wait for assets |
| `lowkey to northridge` | yes | 1383 (1000 / 1383) | 31 | 991 | 60 s | 17 / 33 ms | 42 → 41.7 | 0 | 0 | 991 ms after (paint) |
| `northridge to lowkey` | yes | 233 (233 / 67) | 11 | 567 | 41 s | 17 / 50 ms | 37.1 → 37.1 | 0 | 59 (3) | 567 ms after wait for assets |
| `lowkey to city` | yes | 1417 (1417 / 83) | 11 | 966 | 51 s | 17 / 33 ms | 42 → 42 | 0 | 0 | 966 ms after (paint) |
| `city to sterling` | yes | 1400 (1400 / 83) | 11 | 1374 | 43 s | 17 / 33 ms | 42 → 42 | 0 | 0 | 1374 ms after fx atlases, see-through, lights |
| `sterling to city` | yes | 1517 (1517 / 67) | 10 | 1491 | 53 s | 17 / 17 ms | 42 → 42 | 0 | 0 | 1491 ms after fx atlases, see-through, lights |

## Resource Growth (`--laps=4`, `phone` tier, 24 crossings each)

### WebGPU (`problems: []`, `maxStill: 950 ms`, `maxOver: 83 ms`, `maxTask: 25 ms`, `maxInPlay: 0`)
| Crossings | `heapMB` | `geometries` | `textures` | GPU `mb` | `programs` | `pipelines` | `renderTargets` | `uniformBuffers` | DOM `nodes` |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 6 | 97 | 496 | 81 | 137 | 259 | 163 | 7 | 1,231 | 1,066 |
| 12 | 101 | 496 | 81 | 137 | 259 | 163 | 7 | 1,231 | 1,066 |
| 18 | 102 | 496 | 81 | 137 | 259 | 163 | 7 | 1,231 | 1,066 |
| 24 | 103 | 496 | 81 | 137 | 259 | 163 | 7 | 1,231 | 1,066 |

### WebGL 2 (`problems: []`, `maxStill: 1,500 ms`, `maxOver: 1,000 ms`, `maxTask: 27 ms`, `maxInPlay: 0`)
| Crossings | `heapMB` | `geometries` | `textures` | GPU `mb` | `programs` | `pipelines` | `renderTargets` | `uniformBuffers` | DOM `nodes` |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 6 | 115 | 496 | 81 | 149 | 514 | 380 | 7 | 1,705 | 1,066 |
| 12 | 119 | 496 | 81 | 149 | 514 | 380 | 7 | 1,705 | 1,066 |
| 18 | 120 | 496 | 81 | 149 | 514 | 380 | 7 | 1,705 | 1,066 |
| 24 | 121 | 496 | 81 | 149 | 514 | 380 | 7 | 1,705 | 1,066 |

Notable outlier legs during WebGL 2 `--laps=4`: leg 3 (`northridge to lowkey`) hit `stillGoingOverMs: 1,000 ms` (`slice: 567 ms` on the way), and leg 22 (`lowkey to city`) hit `stillOnTheWayMs: 1,500 ms` (`slice: 825 ms`). WebGPU `phone` stayed within `still <= 950 ms` and `over <= 83 ms` on all 24 crossings.

## Crossing Visuals (`city <-> lowkey`, `960×540`, `high`)

Both WebGPU and WebGL 2 produced closely matching frames (`shots_webgpu_high` and `shots_webgl_high`). Captured WebPs under `docs/benchmarks/tether-shots/` (WebGPU `high`):

- `city -> lowkey`: `travel-city-lowkey-before.webp`, `travel-city-lowkey-over.webp`, `travel-city-lowkey-in.webp`
- `lowkey -> city`: `travel-lowkey-city-before.webp`, `travel-lowkey-city-over.webp`, `travel-lowkey-city-in.webp`

What looked good:
- Smooth mist fade into turquoise shoreline water, no brightness or color-temperature flash, consistent lane angle, player car continuity, and speed (`151 KM/H` held across both directions).
- Title card (`LOW KEY / Afternoon`, `THE CITY / Sunset`) fades in cleanly after the hand-over.

Visual defects seen identically on both renderers:
1. **Traffic pop across the cut:** on `city -> lowkey`, an 8-vehicle oncoming conga line (bus, van, taxis, sedans) swaps instantly into 4 differently spaced vehicles; the reverse crossing shows the same swap.
2. **Premature / duplicate district labels:** `THE STRIP` (`travel-city-lowkey-over.webp`) and `GLASS HEIGHTS` (`travel-lowkey-city-over.webp`) pills appear while still inside the fog bridge, and on arrival into `city` (`travel-lowkey-city-in.webp`) `RUSTWATER DOCKS` appears simultaneously in both the left pill and a top-center banner. (`THE CITY / Sunset` also sits over the lower-left bus.)
3. **White smoke puff over empty road:** after entering `lowkey` (`travel-city-lowkey-in.webp`, reproduced on both WebGPU and WebGL 2), a puff of white smoke hangs ahead of the player car with no vehicle at that spot.
4. **Faint oval patch/shadow trailing on the asphalt:** visible in both `travel-city-lowkey-in.webp` and `travel-lowkey-city-in.webp` (fades out by `later`).
5. **Minimap objective marker swap:** the pink waypoint ring behind the car disappears on `over` and jumps to the destination town's ring ahead.

## Suggested Next Fixes (for Curbside / `wip/travel`)

1. Slice `enhanceCurbsideVisualParity(...)` (`examples/curbside-city/game.ts:883`) with `await host.rest()` checkpoints to cut the deterministic `733–1,067 ms` freeze on arrival into `northridge` and `city`.
2. Bring shader sharing/reuse (`shared` / `builds reused`) to WebGL 2 so `prewarm` does not stall `1.37–2.14 s` in single slices or take `39–42 s` (especially with `KHR_parallel_shader_compile` unavailable on ANGLE Vulkan NVIDIA in Chromium `153`), and spread `rehearseRest` to avoid the occasional `1.0–1.38 s` post-hand-over spikes.
3. Investigate the two WebGPU zero-count `Draw` warnings and the visual hand-over pops (traffic carry/fade, duplicate `RUSTWATER DOCKS` banner, premature district pill on the fog bridge, empty-road smoke puff).
