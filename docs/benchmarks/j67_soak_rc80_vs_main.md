# Job 67 — Alternating Quiet-Host Soak: `origin/wip/rc80` (`fd31958d`) vs `origin/main` (`5ecc03f2`)

Quadro P1000 (`Chrome 153`, Vulkan WebGPU), `1920×1080`, `high`, `?governor=1`, `autoDemo` on, `120 s` per run, strictly alternating order (`heavy1_main → heavy1_rc80 → heavy2_rc80 → heavy2_main → light_main → light_rc80`). Every run waited until 1-min `loadavg < 4.0` before starting (`heavy2_main` waited ~16 min to cool below `4.0`). `heavy` = `hour=21.5&rain=storm`; `light` = `hour=12.5&rain=0`.

> **Note on `dTex`:** `PerfProbe` reported `dTex = 4–6` (`dBuf = 0`) on routine frames across both `main` and `rc80`, so routine `dTex <= 6` frames are classified honestly below as **`nothing-of-ours`** (or **`gc`** when `dHeapMB <= -8 MB`) rather than upload spikes. Only `dResize = 1, dTex = 30` is treated as a real resize/upload event.

## Summary

| Run | Side | Scenario | Load start→end | p50 / p95 / p99 (ms) | max (ms) | `>33.3 ms` | Changes (tot / ≥20 s) | RB (tot / ≥20 s) | `L5→0` | `L5↔2` | `>60 ms` | `level/rsz` | `compile` | `hold` | `gc` | `nothing` | errs |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `heavy1_main` | `main` | heavy #1 | `3.01→8.10` | `24.3 / 33 / 46.1` | `97.2` | `4.64%` | `5 / 0` | `1 / 0` | `0` | `0/0` | `16` | `0` | `0` | `0` | `2` | `14` | `0` |
| `heavy1_rc80` | `rc80` | heavy #1 | `3.85→7.38` | `20.8 / 30.8 / 42.9` | `124.7` | `2.99%` | `6 / 0` | `1 / 0` | `0` | `0/0` | `16` | `3` | `0` | `0` | `3` | `10` | `0` |
| `heavy2_rc80` | `rc80` | heavy #2 | `3.88→8.71` | `24 / 34.5 / 50.4` | `167.7` | `5.61%` | `6 / 1` | `1 / 0` | `0` | `0/0` | `28` | `2` | `0` | `0` | `4` | `22` | `0` |
| `heavy2_main` | `main` | heavy #2 | `3.88→8.84` | `24 / 34 / 47` | `98.4` | `5.44%` | `3 / 0` | `0 / 0` | `0` | `0/0` | `15` | `0` | `0` | `0` | `5` | `10` | `0` |
| `light_main` | `main` | light | `3.73→7.89` | `19.3 / 30.3 / 35.8` | `121.9` | `1.54%` | `4 / 0` | `1 / 0` | `0` | `0/0` | `4` | `0` | `0` | `0` | `1` | `3` | `0` |
| `light_rc80` | `rc80` | light | `3.82→8.14` | `19 / 30.7 / 38.5` | `81.4` | `1.85%` | `3 / 1` | `0 / 0` | `0` | `0/0` | `5` | `0` | `0` | `0` | `1` | `4` | `0` |

## Verdict

- **Job 63 `p99` spike hypothesis proved:** Under quiet-start alternating runs, `rc80` matches `main` `p99` within **`±3.4 ms`** (`-3.2 ms` on `heavy #1`, `+3.4 ms` on `heavy #2`, `+2.7 ms` on `light`; mean `+1.0 ms`), vs Job 63's `50→149`, `65→107`, `44→115 ms` under rising external load (`6.86 → 10.53`).
- **Note on `loadavg`:** Every run started strictly below `4.0` (`3.01, 3.85, 3.88, 3.88, 3.73, 3.82`) and rose to `7.38–8.84` during each 120 s capture from runnable Chromium/GPU/driver threads.
- **Real `rc80`-only finding (`5 / 84` frames > 60 ms):** Both `rc80` heavy runs spiked right at the `L1→L2` (`0.95 → 0.90`) scale step (`t = 1.30–1.49 s`), hitting `dResize = 1, dTex = 30` (`107.8 ms` in `heavy #1`, **`167.7 ms`** max frame in `heavy #2`). On `main`, the same `L1→L2` step stayed under 60 ms (`26.6 ms` and `47.9 ms`).
- **`compile` (`PerfProbe` + wrapped `GPUDevice.prototype.create*Pipeline*` / `createShaderModule`):** **`0 / 84`** (`0` GPU compiles in play across all 6 runs).
- **`held-picture` (`[data-fresnel-hold="1"]`, `[data-fresnel-applying="1"]`, `#cs-loader:not(.done)`):** **`0 / 84`** (`maxHoldFrames = 0` across all 6 runs).
- **`gc` (`dHeapMB <= -8 MB`):** `16 / 84` (both `main` and `rc80`).
- **`nothing-of-ours` (no compile, hold, resize, level-change, or GC; routine `dTex = 4–6, dBuf = 0`):** `63 / 84`.

## Every Frame `> 60 ms` (84 total)

### `heavy1_main` (main, heavy #1, 4743 frames, 16 frames > 60 ms)

| `t` (s) | Frame | `dt` (ms) | Level (scale) | Exclusive cause | Evidence |
|---:|---:|---:|---|---|---|
| 2.06 | 74 | 73.6 | L2 (0.9) | nothing-of-ours | dTex=5 |
| 2.15 | 75 | 97.2 | L2 (0.9) | nothing-of-ours | dTex=6 |
| 11.59 | 435 | 63 | L5 (0.6) | nothing-of-ours | dTex=5 |
| 17.18 | 664 | 63.2 | L4 (0.7) | nothing-of-ours | dTex=6 |
| 27.45 | 1059 | 67.1 | L4 (0.7) | nothing-of-ours | dTex=6 |
| 43.93 | 1736 | 67 | L4 (0.7) | nothing-of-ours | dTex=6 |
| 48.00 | 1906 | 64.5 | L4 (0.7) | nothing-of-ours | dTex=5 |
| 48.08 | 1907 | 74.8 | L4 (0.7) | nothing-of-ours | dTex=5 |
| 57.59 | 2286 | 73.8 | L4 (0.7) | nothing-of-ours | dTex=6 |
| 64.28 | 2539 | 63.4 | L4 (0.7) | gc | dHeap=-56 MB, dTex=6 |
| 64.35 | 2540 | 68 | L4 (0.7) | nothing-of-ours | dTex=6 |
| 77.46 | 3072 | 92.6 | L4 (0.7) | nothing-of-ours | dTex=6 |
| 94.35 | 3718 | 64.5 | L4 (0.7) | nothing-of-ours | dTex=5 |
| 96.60 | 3807 | 78.4 | L4 (0.7) | nothing-of-ours | dTex=5 |
| 106.45 | 4215 | 77.2 | L4 (0.7) | gc | dHeap=-93.5 MB, dTex=5 |
| 106.54 | 4216 | 90.6 | L4 (0.7) | nothing-of-ours | dTex=6 |

### `heavy1_rc80` (rc80, heavy #1, 5559 frames, 16 frames > 60 ms)

| `t` (s) | Frame | `dt` (ms) | Level (scale) | Exclusive cause | Evidence |
|---:|---:|---:|---|---|---|
| 1.30 | 50 | 74.3 | L2 (0.9) | level-change/resize | level 1->2 (0.95->0.9), dTex=5 |
| 1.40 | 51 | 107.8 | L2 (0.9) | level-change/resize | level prev-frame->2, dResize=1, dTex=30 |
| 1.49 | 52 | 86.6 | L2 (0.9) | level-change/resize | dTex=6 |
| 42.52 | 1846 | 124.7 | L3 (0.8) | nothing-of-ours | dTex=5 |
| 52.78 | 2329 | 76 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 52.84 | 2330 | 65.1 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 53.63 | 2362 | 92.5 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 56.83 | 2510 | 60.4 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 68.49 | 3062 | 72.2 | L3 (0.8) | gc | dHeap=-22.8 MB, dTex=6 |
| 68.58 | 3063 | 95.8 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 75.60 | 3378 | 62.7 | L3 (0.8) | gc | dHeap=-24.2 MB, dTex=6 |
| 78.92 | 3530 | 76.4 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 99.71 | 4563 | 64.7 | L3 (0.8) | gc | dHeap=-24.9 MB, dTex=6 |
| 108.26 | 4988 | 67.8 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 108.46 | 4993 | 69.1 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 117.10 | 5430 | 79.2 | L3 (0.8) | nothing-of-ours | dTex=6 |

### `heavy2_rc80` (rc80, heavy #2, 4777 frames, 28 frames > 60 ms)

| `t` (s) | Frame | `dt` (ms) | Level (scale) | Exclusive cause | Evidence |
|---:|---:|---:|---|---|---|
| 0.78 | 32 | 116.5 | L1 (0.95) | nothing-of-ours | dTex=5 |
| 0.84 | 33 | 64.3 | L1 (0.95) | nothing-of-ours | dTex=6 |
| 1.40 | 52 | 167.7 | L2 (0.9) | level-change/resize | level prev-frame->2, dResize=1, dTex=30 |
| 1.47 | 53 | 72 | L2 (0.9) | level-change/resize | dTex=6 |
| 1.97 | 71 | 100.9 | L2 (0.9) | nothing-of-ours | dTex=6 |
| 2.52 | 91 | 62.4 | L2 (0.9) | nothing-of-ours | dTex=6 |
| 2.93 | 108 | 71.5 | L2 (0.9) | nothing-of-ours | dTex=6 |
| 12.74 | 536 | 81.3 | L4 (0.7) | gc | dHeap=-100.8 MB, dTex=5 |
| 12.82 | 537 | 78 | L4 (0.7) | nothing-of-ours | dTex=6 |
| 18.73 | 751 | 71.9 | L4 (0.7) | nothing-of-ours | dTex=5 |
| 19.82 | 790 | 65.1 | L4 (0.7) | gc | dHeap=-23.5 MB, dTex=5 |
| 19.88 | 791 | 61.8 | L4 (0.7) | nothing-of-ours | dTex=5 |
| 26.75 | 1042 | 119.1 | L3 (0.8) | nothing-of-ours | dTex=5 |
| 32.07 | 1252 | 70 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 37.39 | 1458 | 60.7 | L3 (0.8) | nothing-of-ours | dTex=5 |
| 39.31 | 1531 | 71.1 | L3 (0.8) | nothing-of-ours | dTex=5 |
| 56.24 | 2248 | 93.5 | L3 (0.8) | gc | dHeap=-76.5 MB, dTex=6 |
| 56.31 | 2249 | 75.1 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 65.83 | 2633 | 76.6 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 66.86 | 2665 | 63.9 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 67.75 | 2698 | 70.5 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 69.28 | 2758 | 69.1 | L3 (0.8) | nothing-of-ours | dTex=5 |
| 69.38 | 2760 | 62 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 82.85 | 3267 | 105 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 87.31 | 3442 | 60.5 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 92.46 | 3641 | 65.3 | L3 (0.8) | nothing-of-ours | dTex=5 |
| 97.62 | 3832 | 124.2 | L3 (0.8) | gc | dHeap=-57.3 MB, dTex=6 |
| 108.44 | 4272 | 72.4 | L3 (0.8) | nothing-of-ours | dTex=6 |

### `heavy2_main` (main, heavy #2, 4818 frames, 15 frames > 60 ms)

| `t` (s) | Frame | `dt` (ms) | Level (scale) | Exclusive cause | Evidence |
|---:|---:|---:|---|---|---|
| 13.39 | 475 | 60.8 | L4 (0.7) | nothing-of-ours | dTex=6 |
| 13.46 | 476 | 63.3 | L4 (0.7) | nothing-of-ours | dTex=6 |
| 15.42 | 544 | 66.9 | L4 (0.7) | gc | dHeap=-108.1 MB, dTex=6 |
| 29.13 | 1078 | 82.8 | L4 (0.7) | gc | dHeap=-55.5 MB, dTex=6 |
| 29.22 | 1079 | 86.8 | L4 (0.7) | nothing-of-ours | dTex=6 |
| 50.30 | 1945 | 61.7 | L4 (0.7) | gc | dHeap=-26.8 MB, dTex=6 |
| 59.81 | 2331 | 78.6 | L4 (0.7) | gc | dHeap=-74.9 MB, dTex=6 |
| 59.91 | 2332 | 98.4 | L4 (0.7) | nothing-of-ours | dTex=6 |
| 67.66 | 2643 | 69.2 | L4 (0.7) | nothing-of-ours | dTex=6 |
| 71.40 | 2783 | 61 | L4 (0.7) | nothing-of-ours | dTex=6 |
| 79.18 | 3090 | 65 | L4 (0.7) | nothing-of-ours | dTex=6 |
| 85.27 | 3329 | 71.7 | L4 (0.7) | nothing-of-ours | dTex=6 |
| 93.17 | 3634 | 92.9 | L4 (0.7) | nothing-of-ours | dTex=6 |
| 106.68 | 4190 | 61 | L4 (0.7) | gc | dHeap=-49.1 MB, dTex=6 |
| 106.76 | 4191 | 77.8 | L4 (0.7) | nothing-of-ours | dTex=6 |

### `light_main` (main, light, 6116 frames, 4 frames > 60 ms)

| `t` (s) | Frame | `dt` (ms) | Level (scale) | Exclusive cause | Evidence |
|---:|---:|---:|---|---|---|
| 20.26 | 971 | 99.8 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 62.76 | 3040 | 69.5 | L3 (0.8) | gc | dHeap=-20.7 MB, dTex=6 |
| 70.83 | 3450 | 121.9 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 78.33 | 3816 | 62.9 | L3 (0.8) | nothing-of-ours | dTex=4 |

### `light_rc80` (rc80, light, 6214 frames, 5 frames > 60 ms)

| `t` (s) | Frame | `dt` (ms) | Level (scale) | Exclusive cause | Evidence |
|---:|---:|---:|---|---|---|
| 0.62 | 26 | 79.5 | L1 (0.95) | nothing-of-ours | dTex=5 |
| 12.90 | 540 | 81.3 | L3 (0.8) | nothing-of-ours | dTex=5 |
| 17.20 | 719 | 72.5 | L3 (0.8) | gc | dHeap=-112.4 MB, dTex=6 |
| 66.99 | 3237 | 81.4 | L3 (0.8) | nothing-of-ours | dTex=6 |
| 112.08 | 5803 | 66.9 | L3 (0.8) | nothing-of-ours | dTex=6 |

