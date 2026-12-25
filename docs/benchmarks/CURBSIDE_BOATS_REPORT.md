# Curbside Sea & Boats Real-GPU Report (Job 52)

- **Commit measured (measure only, no code changes):** `008f7801` (`9.0.0-rc.74` / Curbside `0.102.1`, merged `wip/coast` `0.102.0` + `wip/richer`), built and minified with `vite build --base=./`.
- **GPU:** NVIDIA **Quadro P1000** (Pascal, 4096 MiB), Chromium 153 / Dawn / Vulkan, `1280×720`, `dpr=1`, unlocked (`--disable-gpu-vsync --disable-frame-rate-limit`), dynamic scaling disabled (`governor.enabled = false`, timestamps enabled).
- **Host conditions (honest note):** `j52_matrix` started **quiet** (`loadavg=2.15`, `WebGPU` and `WebGL 2 phone` ran cleanly). Background agents pushed `loadavg` to **`11.9–20.4`** during the `WebGL 2 high/ultra` tail, `j52_frontside_faults`, `j52_soak_10m`, and `j52_closeup`; noisy rows are flagged below.
- **Console errors:** **`0`** across all **288** matrix rows, all **4** WebGPU + **4** WebGL 2 fault checks, and the **10-minute** `phone` soak.
- **Note on `Job 51` map ID:** `sterling` is the real place ID for Port Sterling (`examples/curbside-city/places/ids.ts`); `port` in Job 51 silently fell back to `city`. Fixed here (`city`, `lowkey`, `palmera`, `sterling`).

## 1. Sea cost summary (GPU ms `sea ON - sea OFF`, median)

| Backend | Tier | Overhead avg ΔGPU | Shore chase avg ΔGPU | Helm calm-day ΔGPU (`ON / OFF` ms) | Helm storm-night ΔGPU (`ON / OFF` ms) |
|---|---|---:|---:|---|---|
| `webgpu` | `phone` | `0.04 ms` | `0.07 ms` | city +0.4 (`1.96/1.56`), lowkey +0.41 (`1.86/1.45`), palmera +0.39 (`1.98/1.59`), sterling +0.43 (`1.91/1.48`) | city +0.52 (`2.11/1.59`), lowkey +0.53 (`2.07/1.54`), palmera +0.59 (`2.31/1.72`), sterling +0.57 (`2.26/1.69`) |
| `webgpu` | `high` | `0.20 ms` | `0.10 ms` | city +1.19 (`6.85/5.66`), lowkey +1.32 (`6.35/5.03`), palmera +0.73 (`6.88/6.15`), sterling +0.82 (`6.67/5.85`) | city +1.23 (`7.14/5.91`), lowkey +1.72 (`7.01/5.29`), palmera +0.72 (`7/6.28`), sterling +0.84 (`6.95/6.11`) |
| `webgpu` | `ultra` | `0.40 ms` | `0.12 ms` | city +1 (`6.5/5.5`), lowkey +1.03 (`6.05/5.02`), palmera +0.6 (`6.54/5.94`), sterling +0.31 (`6.3/5.99`) | city +1.39 (`6.69/5.3`), lowkey +1.52 (`6.64/5.12`), palmera +0.68 (`6.63/5.95`), sterling +1.07 (`6.55/5.48`) |
| `webgl` | `phone` | `0.14 ms` | `0.27 ms` | city +0.51 (`2.02/1.51`), lowkey +0.51 (`1.9/1.39`), palmera +0.47 (`1.94/1.47`), sterling +0.54 (`1.98/1.44`) | city +0.57 (`1.82/1.25`), lowkey +0.59 (`1.81/1.22`), palmera +0.61 (`2.04/1.43`), sterling +0.45 (`1.65/1.2`) |
| `webgl` * | `high` | `1.45 ms` | `-0.30 ms` | city +3.63 (`14.34/10.71`), lowkey +2.43 (`9.23/6.8`), palmera -1.46 (`13.11/14.57`), sterling +3.2 (`13.71/10.51`) | city +1.89 (`12.01/10.12`), lowkey +1.28 (`13.27/11.99`), palmera -0.47 (`13.93/14.4`), sterling +1.3 (`14.73/13.43`) |
| `webgl` * | `ultra` | `1.37 ms` | `29.90 ms` | city +0.42 (`11.43/11.01`), lowkey +3.97 (`14.59/10.62`), palmera -1.83 (`15.95/17.78`), sterling +4.13 (`15.85/11.72`) | city +3.71 (`15.1/11.39`), lowkey +0.43 (`14.65/14.22`), palmera -0.04 (`15.46/15.5`), sterling +1.71 (`12.91/11.2`) |

> `*` WebGL 2 `high`/`ultra` ran during `loadavg` spikes (`12–20.4`); `palmera` WebGL 2 `high`/`ultra` showed inverted ΔGPU (`-0.04` to `-1.83 ms`) and one `1,083.8 ms` outlier (`palmera ultra webgl storm-night chase sea=ON`, `cpu=131.2 ms, gpu=261.59 ms`). On **quiet WebGPU**, the sea costs **`0.39–0.59 ms`** at the helm on `phone`, **`0.72–1.72 ms`** on `high`, and **`0.31–1.52 ms`** on `ultra`.

## 1b. Selected full rows (`helm` and `chase`, `sea ON` vs `sea OFF`)

| Map | Backend | Tier | State | View | Sea | Frame med/p95/p99 (ms) | CPU (ms) | GPU (ms) | Draws / Tris |
|---|---|---|---|---|---|---:|---:|---:|---:|
| `city` | `webgpu` | `phone` | calm-day | helm | ON | 5.4/7.7/9.1 | 3.1 | 1.96 | 45/92k |
| `city` | `webgpu` | `phone` | calm-day | helm | OFF | 5.5/8.3/11.8 | 3.1 | 1.56 | 95/167k |
| `city` | `webgpu` | `phone` | storm-night | chase | ON | 6.3/7.8/10.2 | 3.4 | 3.15 | 62/129k |
| `city` | `webgpu` | `phone` | storm-night | helm | ON | 5.9/10.8/13.8 | 3 | 2.11 | 46/82k |
| `city` | `webgpu` | `phone` | storm-night | helm | OFF | 5.3/7.1/8.2 | 3 | 1.59 | 44/74k |
| `lowkey` | `webgpu` | `phone` | calm-day | helm | ON | 6.5/11.1/16.4 | 3.1 | 1.86 | 56/64k |
| `lowkey` | `webgpu` | `phone` | calm-day | helm | OFF | 6.4/19.3/37.4 | 3.2 | 1.45 | 50/57k |
| `lowkey` | `webgpu` | `phone` | storm-night | chase | ON | 8.6/23.6/36.7 | 4 | 3.44 | 83/126k |
| `lowkey` | `webgpu` | `phone` | storm-night | helm | ON | 6.2/22.4/30.7 | 2.7 | 2.07 | 38/57k |
| `lowkey` | `webgpu` | `phone` | storm-night | helm | OFF | 6/23.3/30.9 | 2.6 | 1.54 | 38/46k |
| `palmera` | `webgpu` | `phone` | calm-day | helm | ON | 7.4/8.8/11 | 4.2 | 1.98 | 58/104k |
| `palmera` | `webgpu` | `phone` | calm-day | helm | OFF | 6.8/9.4/12.6 | 4 | 1.59 | 59/102k |
| `palmera` | `webgpu` | `phone` | storm-night | chase | ON | 7.8/8.9/10.8 | 4.8 | 4 | 90/150k |
| `palmera` | `webgpu` | `phone` | storm-night | helm | ON | 6.6/8/8.9 | 3.8 | 2.31 | 58/114k |
| `palmera` | `webgpu` | `phone` | storm-night | helm | OFF | 6.5/8.1/10 | 3.8 | 1.72 | 59/105k |
| `sterling` | `webgpu` | `phone` | calm-day | helm | ON | 9/17.9/33.3 | 3.4 | 1.91 | 50/82k |
| `sterling` | `webgpu` | `phone` | calm-day | helm | OFF | 11.3/16.7/22.1 | 3.6 | 1.48 | 44/76k |
| `sterling` | `webgpu` | `phone` | storm-night | chase | ON | 14.2/21.6/26 | 4.5 | 3.98 | 84/141k |
| `sterling` | `webgpu` | `phone` | storm-night | helm | ON | 9.4/35.3/59.6 | 3.7 | 2.26 | 50/94k |
| `sterling` | `webgpu` | `phone` | storm-night | helm | OFF | 7.2/30/48.3 | 3.2 | 1.69 | 50/87k |
| `city` | `webgpu` | `high` | calm-day | helm | ON | 14.4/23.7/30.5 | 8.6 | 6.85 | 175/212k |
| `city` | `webgpu` | `high` | calm-day | helm | OFF | 11.4/14.2/16.4 | 6.6 | 5.66 | 111/177k |
| `city` | `webgpu` | `high` | storm-night | chase | ON | 16.7/21.2/24.2 | 10.9 | 9.75 | 279/672k |
| `city` | `webgpu` | `high` | storm-night | helm | ON | 11/14.6/15.3 | 6.1 | 7.14 | 105/209k |
| `city` | `webgpu` | `high` | storm-night | helm | OFF | 10.8/13.2/16.9 | 6 | 5.91 | 107/199k |
| `lowkey` | `webgpu` | `high` | calm-day | helm | ON | 18.5/24.8/29.2 | 6.6 | 6.35 | 103/108k |
| `lowkey` | `webgpu` | `high` | calm-day | helm | OFF | 13.6/27/29.8 | 6.5 | 5.03 | 96/102k |
| `lowkey` | `webgpu` | `high` | storm-night | chase | ON | 40.7/55.8/60.5 | 15.4 | 10.44 | 322/617k |
| `lowkey` | `webgpu` | `high` | storm-night | helm | ON | 28.6/58.2/62.3 | 10.1 | 7.01 | 88/108k |
| `lowkey` | `webgpu` | `high` | storm-night | helm | OFF | 24.6/91.1/143.1 | 8.4 | 5.29 | 76/61k |
| `palmera` | `webgpu` | `high` | calm-day | helm | ON | 21.6/49.6/95 | 9.9 | 6.88 | 180/654k |
| `palmera` | `webgpu` | `high` | calm-day | helm | OFF | 28.7/63.2/100.2 | 15.5 | 6.15 | 191/667k |
| `palmera` | `webgpu` | `high` | storm-night | chase | ON | 27.4/60.3/65.7 | 16.5 | 11.01 | 352/1015k |
| `palmera` | `webgpu` | `high` | storm-night | helm | ON | 18.7/50.4/84.7 | 10 | 7 | 150/401k |
| `palmera` | `webgpu` | `high` | storm-night | helm | OFF | 17.7/61.4/256.5 | 10.5 | 6.28 | 157/422k |
| `sterling` | `webgpu` | `high` | calm-day | helm | ON | 27.1/62.2/128.2 | 9.5 | 6.67 | 162/267k |
| `sterling` | `webgpu` | `high` | calm-day | helm | OFF | 30.3/44.8/45.7 | 10.3 | 5.85 | 152/252k |
| `sterling` | `webgpu` | `high` | storm-night | chase | ON | 25.4/62.6/84.1 | 11.2 | 10.25 | 224/853k |
| `sterling` | `webgpu` | `high` | storm-night | helm | ON | 30.5/54.1/72.8 | 10.2 | 6.95 | 109/190k |
| `sterling` | `webgpu` | `high` | storm-night | helm | OFF | 27/52.4/68.2 | 10.2 | 6.11 | 106/173k |
| `city` | `webgpu` | `ultra` | calm-day | helm | ON | 26.8/52/109.6 | 11.5 | 6.5 | 181/217k |
| `city` | `webgpu` | `ultra` | calm-day | helm | OFF | 22.1/94.9/107.4 | 10 | 5.5 | 113/179k |
| `city` | `webgpu` | `ultra` | storm-night | chase | ON | 28.3/53.9/69.6 | 14.4 | 8.95 | 299/723k |
| `city` | `webgpu` | `ultra` | storm-night | helm | ON | 18.6/54.2/83.8 | 8.4 | 6.69 | 103/207k |
| `city` | `webgpu` | `ultra` | storm-night | helm | OFF | 17.4/35.2/115.1 | 8.5 | 5.3 | 102/197k |
| `lowkey` | `webgpu` | `ultra` | calm-day | helm | ON | 34.2/73.8/81.5 | 10.1 | 6.05 | 102/116k |
| `lowkey` | `webgpu` | `ultra` | calm-day | helm | OFF | 30/79.5/157.1 | 8 | 5.02 | 95/102k |
| `lowkey` | `webgpu` | `ultra` | storm-night | chase | ON | 24.9/140.6/171.7 | 14.3 | 9.7 | 329/680k |
| `lowkey` | `webgpu` | `ultra` | storm-night | helm | ON | 25.8/61.2/119 | 11.1 | 6.64 | 87/121k |
| `lowkey` | `webgpu` | `ultra` | storm-night | helm | OFF | 25.8/71.4/79.7 | 6.5 | 5.12 | 75/61k |
| `palmera` | `webgpu` | `ultra` | calm-day | helm | ON | 19/28.7/57.3 | 9.3 | 6.54 | 179/656k |
| `palmera` | `webgpu` | `ultra` | calm-day | helm | OFF | 26.1/58.7/88.6 | 13.9 | 5.94 | 194/666k |
| `palmera` | `webgpu` | `ultra` | storm-night | chase | ON | 38.8/102.8/104.2 | 16.9 | 10.27 | 369/1079k |
| `palmera` | `webgpu` | `ultra` | storm-night | helm | ON | 41.3/82.4/86.4 | 11.1 | 6.63 | 144/393k |
| `palmera` | `webgpu` | `ultra` | storm-night | helm | OFF | 25.8/49.3/90.3 | 12.4 | 5.95 | 147/403k |
| `sterling` | `webgpu` | `ultra` | calm-day | helm | ON | 30.4/63.8/82.1 | 10.1 | 6.3 | 161/272k |
| `sterling` | `webgpu` | `ultra` | calm-day | helm | OFF | 36.2/55.3/69.1 | 9.8 | 5.99 | 155/252k |
| `sterling` | `webgpu` | `ultra` | storm-night | chase | ON | 39.9/55.2/82.8 | 11.7 | 9.53 | 223/838k |
| `sterling` | `webgpu` | `ultra` | storm-night | helm | ON | 28.2/43.3/51.3 | 8.3 | 6.55 | 111/201k |
| `sterling` | `webgpu` | `ultra` | storm-night | helm | OFF | 23.7/56.1/63.1 | 8 | 5.48 | 109/174k |
| `city` | `webgl` | `phone` | calm-day | helm | ON | 8.4/16.5/20.3 | 4.8 | 2.02 | 45/92k |
| `city` | `webgl` | `phone` | calm-day | helm | OFF | 12.4/23.2/31.4 | 6.5 | 1.51 | 44/88k |
| `city` | `webgl` | `phone` | storm-night | chase | ON | 10.5/19.4/25.2 | 5 | 3.28 | 52/127k |
| `city` | `webgl` | `phone` | storm-night | helm | ON | 12.7/28.2/50.2 | 5.5 | 1.82 | 48/83k |
| `city` | `webgl` | `phone` | storm-night | helm | OFF | 14.2/25.4/32.7 | 6.1 | 1.25 | 74/124k |
| `lowkey` | `webgl` | `phone` | calm-day | helm | ON | 14.3/22.5/24.7 | 5.1 | 1.9 | 56/63k |
| `lowkey` | `webgl` | `phone` | calm-day | helm | OFF | 8.9/16.6/27.6 | 5 | 1.39 | 49/57k |
| `lowkey` | `webgl` | `phone` | storm-night | chase | ON | 22.3/56.1/69.4 | 7.5 | 3.34 | 79/114k |
| `lowkey` | `webgl` | `phone` | storm-night | helm | ON | 10.6/39.5/75.2 | 4.4 | 1.81 | 38/57k |
| `lowkey` | `webgl` | `phone` | storm-night | helm | OFF | 12.5/30.3/60.8 | 4.2 | 1.22 | 39/46k |
| `palmera` | `webgl` | `phone` | calm-day | helm | ON | 13/20.3/25.7 | 7.3 | 1.94 | 58/104k |
| `palmera` | `webgl` | `phone` | calm-day | helm | OFF | 11.1/17/26 | 6.3 | 1.47 | 59/102k |
| `palmera` | `webgl` | `phone` | storm-night | chase | ON | 12.3/21.8/29.2 | 7.5 | 4.14 | 90/150k |
| `palmera` | `webgl` | `phone` | storm-night | helm | ON | 13.6/22.8/33.3 | 7.2 | 2.04 | 58/108k |
| `palmera` | `webgl` | `phone` | storm-night | helm | OFF | 12.2/31.1/73.8 | 6.9 | 1.43 | 59/105k |
| `sterling` | `webgl` | `phone` | calm-day | helm | ON | 22.4/79.7/148.3 | 7.8 | 1.98 | 52/82k |
| `sterling` | `webgl` | `phone` | calm-day | helm | OFF | 15.4/43.6/91.7 | 5.5 | 1.44 | 43/76k |
| `sterling` | `webgl` | `phone` | storm-night | chase | ON | 25.9/83.9/155.7 | 7.5 | 3.87 | 85/141k |
| `sterling` | `webgl` | `phone` | storm-night | helm | ON | 20.4/31.6/46.3 | 4.6 | 1.65 | 50/94k |
| `sterling` | `webgl` | `phone` | storm-night | helm | OFF | 11.4/25.6/36 | 5 | 1.2 | 50/87k |
| `city` | `webgl` | `high` | calm-day | helm | ON | 24.8/41.8/48.5 | 13.9 | 14.34 | 174/213k |
| `city` | `webgl` | `high` | calm-day | helm | OFF | 20.4/31.2/41.5 | 11.2 | 10.71 | 108/177k |
| `city` | `webgl` | `high` | storm-night | chase | ON | 32.7/50.2/69.7 | 19.6 | 22.43 | 286/741k |
| `city` | `webgl` | `high` | storm-night | helm | ON | 16.8/24.7/26.9 | 8.7 | 12.01 | 105/197k |
| `city` | `webgl` | `high` | storm-night | helm | OFF | 18.1/28.5/36.6 | 9.2 | 10.12 | 108/199k |
| `lowkey` | `webgl` | `high` | calm-day | helm | ON | 18.3/35.3/49.6 | 7 | 9.23 | 103/110k |
| `lowkey` | `webgl` | `high` | calm-day | helm | OFF | 9.7/20/29.7 | 6.1 | 6.8 | 96/102k |
| `lowkey` | `webgl` | `high` | storm-night | chase | ON | 50.4/98.4/114.4 | 21 | 29.09 | 319/601k |
| `lowkey` | `webgl` | `high` | storm-night | helm | ON | 19.1/33.9/43.4 | 7.5 | 13.27 | 88/108k |
| `lowkey` | `webgl` | `high` | storm-night | helm | OFF | 21.6/80/87.2 | 7 | 11.99 | 76/61k |
| `palmera` | `webgl` | `high` | calm-day | helm | ON | 22.6/36.9/42.6 | 12.3 | 13.11 | 182/654k |
| `palmera` | `webgl` | `high` | calm-day | helm | OFF | 24.7/62.1/78.2 | 15.6 | 14.57 | 193/677k |
| `palmera` | `webgl` | `high` | storm-night | chase | ON | 40.6/66.2/80.4 | 19.1 | 23.52 | 343/993k |
| `palmera` | `webgl` | `high` | storm-night | helm | ON | 19.6/42.2/61.8 | 11.1 | 13.93 | 151/402k |
| `palmera` | `webgl` | `high` | storm-night | helm | OFF | 30/64.6/68.6 | 14 | 14.4 | 163/443k |
| `sterling` | `webgl` | `high` | calm-day | helm | ON | 31/65.9/86.4 | 11.1 | 13.71 | 161/270k |
| `sterling` | `webgl` | `high` | calm-day | helm | OFF | 27.2/38.3/42.1 | 9.8 | 10.51 | 147/253k |
| `sterling` | `webgl` | `high` | storm-night | chase | ON | 28.5/74.2/81 | 13.9 | 19.72 | 230/912k |
| `sterling` | `webgl` | `high` | storm-night | helm | ON | 31.7/67.7/109.6 | 12 | 14.73 | 111/192k |
| `sterling` | `webgl` | `high` | storm-night | helm | OFF | 28.9/75/95.6 | 11.6 | 13.43 | 103/167k |
| `city` | `webgl` | `ultra` | calm-day | helm | ON | 17.8/30.7/32.9 | 10.6 | 11.43 | 180/215k |
| `city` | `webgl` | `ultra` | calm-day | helm | OFF | 17.6/33.3/47.2 | 10.1 | 11.01 | 111/179k |
| `city` | `webgl` | `ultra` | storm-night | chase | ON | 29.9/40.2/69 | 18.4 | 21.36 | 284/719k |
| `city` | `webgl` | `ultra` | storm-night | helm | ON | 22.8/44.9/58.8 | 11.4 | 15.1 | 104/204k |
| `city` | `webgl` | `ultra` | storm-night | helm | OFF | 23.5/42.7/72.1 | 10.4 | 11.39 | 106/199k |
| `lowkey` | `webgl` | `ultra` | calm-day | helm | ON | 37.2/61.8/70.2 | 12.4 | 14.59 | 101/114k |
| `lowkey` | `webgl` | `ultra` | calm-day | helm | OFF | 25.2/50.2/71.9 | 10.4 | 10.62 | 98/105k |
| `lowkey` | `webgl` | `ultra` | storm-night | chase | ON | 43.1/56.4/65.8 | 24.6 | 26.74 | 329/683k |
| `lowkey` | `webgl` | `ultra` | storm-night | helm | ON | 24.1/63.6/118 | 11 | 14.65 | 87/141k |
| `lowkey` | `webgl` | `ultra` | storm-night | helm | OFF | 26.2/40.6/54.1 | 11.9 | 14.22 | 75/61k |
| `palmera` | `webgl` | `ultra` | calm-day | helm | ON | 30.1/47.2/54.3 | 18.7 | 15.95 | 177/654k |
| `palmera` | `webgl` | `ultra` | calm-day | helm | OFF | 34.9/101.6/258.9 | 19 | 17.78 | 192/665k |
| `palmera` | `webgl` | `ultra` | storm-night | chase | ON | 1083.8/1083.8/1083.8 | 131.2 | 261.59 | 378/1162k |
| `palmera` | `webgl` | `ultra` | storm-night | helm | ON | 20.4/27.7/32.7 | 11.4 | 15.46 | 156/409k |
| `palmera` | `webgl` | `ultra` | storm-night | helm | OFF | 30.1/51.7/60 | 13.7 | 15.5 | 161/422k |
| `sterling` | `webgl` | `ultra` | calm-day | helm | ON | 46.9/80.8/84.2 | 14.5 | 15.85 | 162/273k |
| `sterling` | `webgl` | `ultra` | calm-day | helm | OFF | 29.8/46/53.5 | 11.6 | 11.72 | 151/254k |
| `sterling` | `webgl` | `ultra` | storm-night | chase | ON | 34.7/62.2/64.1 | 12.6 | 18.94 | 223/887k |
| `sterling` | `webgl` | `ultra` | storm-night | helm | ON | 20.8/42.2/52.5 | 9.9 | 12.91 | 109/202k |
| `sterling` | `webgl` | `ultra` | storm-night | helm | OFF | 23.2/33.4/41.6 | 10.1 | 11.2 | 112/175k |

> **Pass breakdown (`sterling:high:webgpu` `storm-night` `helm`, from smoke check):** `output+velocity` dropped from `3.140 ms` (`sea ON`, `gpu=8.08 ms`) to `2.312 ms` (`sea OFF`, `gpu=7.20 ms`) — **`+0.83 ms` of the `+0.88 ms` sea cost sits inside the main scene pass** (`GTAO` `0.593 → 0.559`, `ShadowMap` `0.523 → 0.521`, `SMAA` `0.389 → 0.389`, `bloom` `0.237 → 0.237`).

## 2. Two-sided (`DoubleSide`) vs one-sided (`FrontSide`) trial (`high` WebGPU)

Proof: [frontside_trial.webp](j52_proof/frontside_trial.webp).

| Map | State | `DoubleSide` GPU / Draws | `FrontSide` GPU / Draws | Saved GPU | Visual note |
|---|---|---:|---:|---:|---|
| `city` | calm-day | 6.64 ms / 153d | 6.39 ms / 158d | `0.25 ms` | Nearly identical; ocean surface mostly faces upward. |
| `city` | storm-night | 7.01 ms / 150d | 7.04 ms / 180d | `-0.03 ms` | Nearly identical; ocean surface mostly faces upward. |
| `lowkey` | calm-day | 5.9 ms / 97d | 5.84 ms / 94d | `0.06 ms` | Nearly identical; ocean surface mostly faces upward. |
| `lowkey` | storm-night | 6.45 ms / 87d | 6.37 ms / 87d | `0.08 ms` | Nearly identical; ocean surface mostly faces upward. |
| `palmera` | calm-day | 7.12 ms / 204d | 7.16 ms / 226d | `-0.04 ms` | Nearly identical; ocean surface mostly faces upward. |
| `palmera` | storm-night | 11.11 ms / 414d | 7.79 ms / 148d | `3.32 ms` | Noisy: camera moved from marina (`414d`) to open water (`148d`). |
| `sterling` | calm-day | 6.86 ms / 176d | 7.45 ms / 273d | `-0.59 ms` | Noisy: boat turned toward harbour (`176d → 273d`). |
| `sterling` | storm-night | 6.44 ms / 95d | 6.2 ms / 111d | `0.24 ms` | Nearly identical; ocean surface mostly faces upward. |

**Takeaway:** On matched-draw views, `FrontSide` saves only **`0.06–0.25 ms` GPU** (with no visible loss from normal boat-helm height; steep overturning wave back-faces are rarely exposed). `DoubleSide` is not a major cost on WebGPU Quadro P1000.

## 3. Visual faults & 10-minute `phone` helm soak

Proofs: [closeups_sheet.webp](j52_proof/closeups_sheet.webp) · [shore_webgpu_vs_webgl.webp](j52_proof/shore_webgpu_vs_webgl.webp) · [storm_webgpu_vs_webgl.webp](j52_proof/storm_webgpu_vs_webgl.webp) · [soak_timeline.webp](j52_proof/soak_timeline.webp).

### Real visual faults observed on Quadro P1000
1. **City harbour `storm-night` — blinding horizontal yellow-white streak across the bay** ([closeups_sheet.webp](j52_proof/closeups_sheet.webp), [frontside_trial.webp](j52_proof/frontside_trial.webp)): reproduced both at speed and stopped (`1 km/h`), with both `DoubleSide` and `FrontSide`, only in `storm-night` (not calm-day). Likely distant bridge/horizon lights or a grazing specular reflection blown out by bloom right across the horizon.
2. **Port Sterling `storm-night` — sharp cyan horizontal band at far wave edge** ([closeups_sheet.webp](j52_proof/closeups_sheet.webp), [frontside_trial.webp](j52_proof/frontside_trial.webp)): foreground storm waves are dark slate-navy, transitioning abruptly into a lighter cyan/teal band before the misty skyline (distance fog / `scatterNow` / grazing normal blend mismatch).
3. **Palmera `calm-day` — moored trawler sits very close to / inside shallow wet sand** with tiny shrub sprites right along the waterline ([closeups_sheet.webp](j52_proof/closeups_sheet.webp) row 4). The feathered turquoise-to-sand shoreline transition itself looks very good.
4. **Under-bridge camera/car `y=0` separation (soak & `teleport`):** in the 10-minute `sterling` soak, between `t=0m` and `t=1m` the player left the helm and landed chest-deep under the raised bridge feet beside the cyan car floating at `y=0` with the bridge road deck overhead ([soak_timeline.webp](j52_proof/soak_timeline.webp) `t=5m, t=10m`). Similarly `curbsideDemo.teleport(x, z, yaw)` drops the car to `y=0` beneath `palmera`’s elevated Skyway (noted honestly: that artifact in `shore_webgpu_vs_webgl.webp` was from our test `teleport` bypassing `lift.height`, not the sea flooding the road).
5. **WebGL 2 parity:** **`0` shader/console errors** on all 4 maps (`city`, `lowkey`, `palmera`, `sterling`), calm-day and storm-night rain render cleanly with zero black/missing patches.
6. **Caveat on car-window & foam-crawl shots:** `lowkey`’s closest road node sits behind a park lawn so the beach foam line itself was partly occluded; `setCameraMode("first")` did not enter cabin view while in a car, so car-window occlusion over the sea remains to be re-shot manually from inside a cabin camera.

### 10-minute `phone` WebGPU helm soak (`sterling`, `loadavg ≈ 11.9`, `0` errors)

| Min | Frame med / p95 (ms) | GPU med (ms) | Heap (MB) | Geos | Texes | Draws / Tris | Pipes | Boat speed |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 0 | 12.1 / 21.6 | 2.16 | 246.1 | 517 | 91 | 71 / 101k | 165 | 6.2 |
| 1 | 11.8 / 18.7 | 2.56 | 460.6 | 1075 | 171 | 81 / 144k | 165 | — |
| 2 | 13.3 / 26.7 | 2.44 | 357.8 | 1075 | 171 | 76 / 132k | 165 | — |
| 3 | 15 / 27.8 | 2.62 | 345.3 | 1075 | 171 | 82 / 137k | 165 | — |
| 4 | 11.6 / 19.8 | 3.07 | 348.8 | 1075 | 171 | 83 / 129k | 165 | — |
| 5 | 11.6 / 22.7 | 2.81 | 351.2 | 1075 | 171 | 86 / 147k | 165 | — |
| 6 | 11.1 / 20.6 | 2.93 | 349.9 | 1075 | 171 | 87 / 162k | 165 | — |
| 7 | 11.9 / 29.4 | 2.78 | 333.1 | 1075 | 171 | 85 / 150k | 165 | — |
| 8 | 15.1 / 27.5 | 2.95 | 360.4 | 1075 | 171 | 85 / 151k | 165 | — |
| 9 | 10.9 / 24 | 2.48 | 351.2 | 1075 | 171 | 78 / 147k | 165 | — |
| 10 | 12.1 / 26.2 | 2.49 | 337.3 | 1075 | 171 | 79 / 151k | 165 | — |

**Soak verdict:** `geos` (`517 → 1,075`) and `texes` (`91 → 171`) stepped up once between `t=0m` and `t=1m` (when the player separated from the boat beside the bridge/harbour city; `memMB` peaked at `460.6 MB` before GC settled it), then stayed **completely flat from `t=1m` through `t=10m`** (`geos=1,075`, `texes=171`, `pipes=165`, `memMB=333–360 MB`, `frameMed=10.9–15.1 ms`, `gpuMed=2.44–3.07 ms`, `0` errors, no black or missing water patches).
