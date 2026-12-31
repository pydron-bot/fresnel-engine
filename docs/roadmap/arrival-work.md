# Job 308 · Where Curbside Hands the Graphics Too Much at Once (`feat/arrival-work`)

Measured on **Quadro P1000** (Chrome `153.0.0.0`, Linux Vulkan WebGPU, phone tier `844×390`, `deviceScaleFactor: 2`), base `origin/wip/release-116` (`222d5a0ff`).

## 1. Before Fix — `queue.submit` Waits & Queue Depth

Instrumented `GPUQueue.prototype.submit` + `onSubmittedWorkDone()` across **City, Port Sterling, Palmera, and Test Lake** for both **first starts** and **crossings** (`city → sterling → palmera → testlake`), with `?holdBehind=400` and `?holdBehind=0`:

| Run | Town | `holdBehind=400` submits | `>100 ms` | Max wait (ms) | Max in line (ms / count) | `holdBehind=0` submits | `>100 ms` | Max wait (ms) | Max in line (ms / count) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| First start | `city` | 1,107 | 152 | **1,974.2** | 979.2 / **33** | 1,074 | 201 | 1,807.2 | 901.5 / **108** |
| First start | `sterling` | 1,068 | 123 | 728.5 | 726.4 / **33** | 995 | 187 | 751.3 | 749.4 / **65** |
| First start | `palmera` | 1,070 | 107 | **1,354.3** | 1,334.1 / **33** | 982 | 182 | 1,607.2 | 1,580.4 / **72** |
| First start | `testlake` | 1,228 | 113 | 707.4 | 704.6 / **33** | 1,241 | 215 | 766.1 | 686.8 / **85** |
| Crossing | `→ sterling` | 1,176 | 100 | 543.4 | 542.2 / **33** | 1,177 | 115 | 708.8 | 707.3 / **67** |
| Crossing | `→ palmera` | 1,129 | 126 | **1,254.8** | 1,242.6 / **33** | 1,087 | 195 | 1,238.0 | 1,220.8 / **106** |
| Crossing | `→ testlake` | 1,279 | 90 | 533.3 | 529.5 / **33** | 1,348 | 129 | 768.1 | 766.6 / **92** |

**What `?holdBehind=400` alone already did:** cut peak synchronous queue depth from **`65–108` submits** down to **`33` submits** in every single run.

### Top Submit Culprits (JS Call Stacks)

1. **Exact `33`-submit burst (`#0–#31` right after `(paint)`, `700–1,974 ms`):** `GameSky.build()` called `this.update()` → `this.env.bake()` → `EnvironmentBake.bake()` synchronously, queuing **all 32 PMREM cube-face + GGX filter passes** in one turn (immediately followed by `TextureCheck.read()`).
   - City (`hold=400`): `#0` = `1,974.2 ms` (`inLine 0 ms / 0`), `#1..#9` = `1,933.7–1,971.1 ms` (`inLine 3.1–40.5 ms / 1..9`).
   - Palmera (`hold=400`): `#32` = `1,354.3 ms` (`inLine 1,333.4 ms / 32`), `#0` = `1,354.1 ms`, `#33` = `1,353.6 ms` (`inLine 1,334.1 ms / 33`).
   - Sterling (`hold=400`): `#32` = `685.2 ms` (`inLine 576.3 ms / 32`), `#0` = `603.4 ms`.
2. **Prewarm burst (`after=fx atlases, see-through, lights`, `530–729 ms`):** `EnvironmentBake.face` / `WebGPUTexturePassUtils.generateMipmaps` overlapping in `prewarmCurbside()`.
   - Sterling (`hold=400`): `#173–#174` = `728.5 ms` (`inLine 225.1 ms / 9–10`), `#175` = `650.9 ms`, `#186` = `601.0 ms`.
   - Test Lake (`hold=400`): `#216–#218` = `707.1–707.4 ms` (`inLine 436.6 ms / 8–10`), `#219` = `695.8 ms`, `#189` = `689.7 ms`.

## 2. Surgical Split (`EnvironmentBake.bakePaced` + `GameSky.prepareEnvironment`)

> As shipped in rc.117 the steps are `EnvironmentBake`'s own, one at a time, inside `GameSky.prepareEnvironment(pause)`; `bakePaced` is gone. The hour is set before the light is looked at, and a town made behind the one being played takes its steps between frames.

Added `EnvironmentBake.bakePaced(scene, into, pause, every = 2)` (`src/webgpu/game/environmentBake.ts`), `GameSky.prepareEnvironment()` + `paceEnv?: boolean` (`src/webgpu/game/gameSky.ts`), and enabled `paceEnv: true` in Curbside (`examples/curbside-city/game.ts`), awaiting `sky.prepareEnvironment(() => pipeline.graphicsCaughtUp())` right after `GameSky.build()` and before `sky.update()` in `prewarmCurbside()`. Identical passes and `256×256` target — zero visual change.

### Before → After (`?holdBehind=400`, WebGPU phone tier)

| Run | Town | `>100 ms` Before → After | Max wait Before → After | Max in line (ms / count) Before → After |
| :--- | :--- | :---: | :---: | :---: |
| First start | `city` | `152` → **`119`** (`-22%`) | `1,974.2` → **`1,423.2 ms`** (`-28%`) | `979.2 / 33` → **`684.6 / 31`** (`boot 23.1 → 13.2 s`) |
| First start | `sterling` | `123` → **`105`** (`-15%`) | `728.5` → **`621.8 ms`** (`-15%`) | `726.4 / 33` → **`620.5 / 33`** (`boot 14.4 → 12.3 s`) |
| First start | `palmera` | `107` → `107` | `1,354.3` → `1,459.7 ms` | `1,334.1 / 33` → `1,455.7 / 33` |
| First start | `testlake` | `113` → **`95`** (`-16%`) | `707.4` → **`658.4 ms`** (`-7%`) | `704.6 / 33` → **`656.4 / 33`** |
| Crossing | `→ sterling` | `100` → **`57`** (`-43%`) | `543.4` → **`438.1 ms`** (`-19%`) | `542.2 / 33` → **`436.9 / 26`** |
| Crossing | `→ palmera` | `126` → **`66`** (`-48%`) | `1,254.8` → **`1,085.0 ms`** (`-14%`) | `1,242.6 / 33` → **`1,082.7 / 28`** |
| Crossing | `→ testlake` | `90` → **`57`** (`-37%`) | `533.3` → `622.5 ms` | `529.5 / 33` → **`621.3 / 20`** |

**Remaining single long submit (`#20`, `inLine 0 ms / 0`):** after the first 20 PMREM steps finish, **one single `PMREM` filter pass** (`#20`) waits `~582–1,460 ms` on its own with zero queue ahead of it (cold WGSL GGX-filter execution/shader compilation). On crossings, `>100 ms` counts dropped **`37–48%`** and peak queued submits dropped from **`33` → `20–28`**. Further reduction would require splitting `generateMipmaps` uploads or reducing PMREM GGX samples/resolution (which `wip/release-116` explicitly keeps at `256`).

## 3. Steady-State Play Cost (`60 s`, City phone WebGPU)

| Setting | Frames (60 s) | Median | p95 | p99 | Max | `>33.3 ms` | `>50 ms` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `?holdBehind=400` | 3,538 | **`16.7 ms`** | **`16.8 ms`** | **`33.3 ms`** | 83.3 ms | 37 | 3 |
| `?holdBehind=0` | 3,543 | **`16.7 ms`** | **`16.8 ms`** | **`33.3 ms`** | 66.7 ms | 31 | 5 |

**Zero measurable frame-time cost** when the card keeps up.

## 4. `examples/memory-test` on Chrome 153 + Quadro P1000 (WebGPU)

- **Many short jobs in line (`line`):** *"Up to 10.0 s without trouble, the end of the test."* (`held: 9994 ms`, `end: "top"`, `api: "WebGPU"`).
- **One long job (`long`):** *"Up to 10.0 s without trouble, the end of the test."* (`held: 9996 ms`, `end: "top"`, `api: "WebGPU"`).

## 5. What a Quadro P1000 Cannot Tell About an iPhone

1. **WebKit's `3,000 ms` `commandBufferWatchdogTimeout`:** Chrome 153 on Linux Vulkan lets both `line` and `long` run all the way to **`10.0 s`** without losing the device. On iOS WebKit, any single command buffer waiting `> 3.0 s` (queue wait included) kills the GPU process (`device lost (destroyed)`).
2. **Apple TBDR GPU vs desktop NVIDIA P1000:** A single cold PMREM GGX pass taking `1.4 s` on a P1000 could run faster or much slower on a phone's tile-based GPU and Metal shader compiler (especially thermally throttled).
3. **Jetsam memory pressure (`~1.9 GB` total incl. graphics):** Desktop Linux does not enforce Safari's per-tab GPU-process Jetsam cutoff.
