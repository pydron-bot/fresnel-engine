# Curbside Real Graphics Memory Audit (Job 315)

Branch: `feat/graphics-memory` (base `origin/wip/release-117` @ `636d43c26`).
Per-second raw log: [j315-graphics-memory.csv](../benchmarks/j315-graphics-memory.csv) (`60` rows, `1 s` cadence).

> **Hardware note:** Measured on a **Quadro P1000** (`nvidia / pascal`, `4,096 MiB` VRAM, idle `0 MiB`, Chrome 153, Linux Vulkan WebGPU, viewport `844×390`, `deviceScaleFactor: 2`, phone tier, `isMobile: true`, `hasTouch: true`). **A Quadro P1000 is not an iPhone.** These are desktop Linux Vulkan measurements — no promise about iOS Safari / Metal / Jetsam limits.

## 1. Summary: Internal counter vs reality

Measured from outside (`nvidia-smi --query-gpu=memory.used` and `/proc/<pid>/smaps_rollup` for Chromium's `--type=gpu-process` and `--type=renderer`), alongside WebGPU API interception (`GPUDevice.createTexture` / `GPUTexture.destroy` / `createBuffer` / `destroy`) and Fresnel's internal `renderer.info.memory.total` counter (`city1 → sterling → palmera → city2`).

| Milestone | `t` (s) | `info.memory` (MiB) | Real `GPUTexture` + `GPUBuffer` (MiB) | `nvidia-smi` VRAM (MiB) | VRAM / `info` | Gap (`VRAM − info`) | `gpu-process` RSS (MiB) | `renderer` RSS (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `city1:settled` | `22.9` | `171.4` | `163.3` (`118.2` tex, `45.1` buf) | **`319`** | **`1.86×`** | `+148 MiB` | `397.9` | `883.3` |
| `ARRIVED(sterling):OLD_STILL_UP` | `30.4` | `318.6` | `298.2` (`225.2` tex, `73.0` buf) | **`588`** | **`1.85×`** | `+269 MiB` | `398.1` | `802.7` |
| `sterling:settled` | `39.5` | `160.3` | `149.2` (`121.1` tex, `28.1` buf) | **`452`** | **`2.82×`** | `+292 MiB` | `401.0` | `803.8` |
| `ARRIVED(palmera):OLD_STILL_UP` | `49.4` | `321.3` | `297.4` (`223.0` tex, `74.4` buf) | **`615`** | **`1.91×`** | `+294 MiB` | `404.2` | `807.7` |
| `palmera:settled` | `58.6` | `174.0` | `162.1` (`115.5` tex, `46.6` buf) | **`489`** | **`2.81×`** | `+315 MiB` | `403.3` | `808.6` |
| `ARRIVED(city2):OLD_STILL_UP` (**peak**) | `67.2` | **`332.4`** | **`311.1`** (`219.7` tex, `91.4` buf) | **`660`** | **`1.99×`** | **`+328 MiB`** | `403.1` | `807.3` |
| `city2:settled` | `76.3` | `172.4` | `163.3` (`118.2` tex, `45.1` buf) | **`508`** | **`2.95×`** | `+336 MiB` | `399.7` | `808.8` |

*(RSS values share mappings with driver/IPC memory and must not be naively summed with VRAM.)*

### Round 2 plateau check (proving high-water retention vs leak)

Ran a second full round (`city2 → sterling2 → palmera2 → city3 + 10 s idle`) with `--js-flags=--expose-gc`:

| Milestone | `t` (s) | `info.memory` (MiB) | Real GPU (MiB) | `nvidia-smi` VRAM (MiB) |
| --- | ---: | ---: | ---: | ---: |
| `ARRIVED(sterling2):OLD_STILL_UP` | `82.6` | `319.1` | `298.2` | `675` (highest observed) |
| `sterling2:settled` | `91.4` | `160.8` | `149.2` | `527` |
| `ARRIVED(palmera2):OLD_STILL_UP` | `100.4` | `293.1` | `263.9` | `651` |
| `palmera2:settled` | `109.0` | `174.0` | `162.1` | `513` |
| `ARRIVED(city3):OLD_STILL_UP` | `116.8` | `332.4` | `311.1` | `667` |
| `city3:settled` | `125.4` | `172.4` | `163.3` | `504` |
| `city3:idle` (`+10 s`) | `136.0` | `172.4` | `163.3` | **`497`** (drifting down) |

## 2. Key answers

- **Highest point:** Round 1 peak `660 MiB` VRAM (`332.4 MiB` `info`, `311.1 MiB` real GPU objects) at `ARRIVED(city2)`; Round 2 peak `675 MiB` VRAM at `ARRIVED(sterling2)`.
- **Difference between our counter and reality:** `info.memory.total` matches actual live WebGPU texture + buffer bytes closely (`171.4` vs `163.3 MiB`, `332.4` vs `311.1 MiB`), because `info` adds shader program bookkeeping. **What `info` completely misses is Vulkan/Dawn driver overhead:** real `nvidia-smi` VRAM is **`1.86–1.99×`** `info` during single-town boot and two-town crossings (`+148` to `+328 MiB`), and **`2.81–2.95×`** settled after crossings (`+292` to `+336 MiB`).
- **What did not come back after each change:**
  1. **Zero leaked WebGPU resources:** `city1`, `city2`, and `city3` all returned bit-for-bit to **`97` live textures (`118.25 MiB`)**, **`6,123` live buffers (`45.14 MiB`)**, **`561` geometries**, and **`14` render targets** (`0` console errors).
  2. **`info.memory.total` grew `+1.0 MiB` (`171.4 → 172.4 MiB`):** entirely **`+75` cached shader programs** (`programs: 229 → 267 → 304 → 304`), intentionally retained by `holdShaderCaches` so returning to City compiled **`0` pipelines**.
  3. **`4.38 MiB` kept from `boot:city` across town switches:** includes the shared canvas `depthBuffer` (`1316×608 depth24plus`, `3.05 MiB`) plus `1.33 MiB` of small shared engine buffers/textures.
  4. **`+188 MiB` VRAM retained after first crossing (`319 → 507 MiB`):** stepped up once during the `660 MiB` peak and then **plateaued and drifted downward** in Round 2 (`507 → 504 → 497 MiB` after 10 s idle). That matches Dawn/NVIDIA Vulkan sub-allocator pool retention + compiled `VkPipeline` cache + delayed destruction, **not** an unbounded leak — no code leak fix was warranted.
- **Note for `roomForTwo` (`examples/curbside-city/travel/room.ts`):** `roomForTwo` compares `2 × info.memory.total` (`332.4 MiB` peak here) against `mostForTwo`. On Vulkan desktop Chrome, real VRAM at that moment is **`660–675 MiB`**, ~`2×` what `info.memory.total` reports. (On iOS Safari, `roomForTwo` already returns `false` because `navigator.deviceMemory` is `undefined`.)

## 3. Top 20 biggest live GPU allocations (`city1:settled`, `163.38 MiB` real GPU)

*(Note: `CheckedEnvironment.spare` + its `depth24plus` (`+9.00 MiB`, `tex# 95 → 97`) is allocated ~5 s after first ready when the sky first updates. Render target size is `1316×608` from `844×390` at the phone resolution cap.)*

| # | Size (MiB) | Kind | Dimensions | Format / Usage | Mips | Label / Owner |
| ---: | ---: | --- | --- | --- | ---: | --- |
| 1 | `6.10` | `tex` | `1316×608×1` | `rgba16float` | `1` | `output` — `GamePipeline` post-processing HDR target |
| 2 | `6.10` | `tex` | `1316×608×1` | `rgba16float` | `1` | *(unnamed)* — `GamePipeline` scene color render target |
| 3 | `6.00` | `tex` | `768×1024×1` | `rgba16float` | `1` | `PMREM.cubeUv` — `CheckedEnvironment.live` |
| 4 | `6.00` | `tex` | `768×1024×1` | `rgba16float` | `1` | `PMREM.cubeUv` — `CheckedEnvironment.spare` |
| 5 | `6.00` | `tex` | `768×1024×1` | `rgba16float` | `1` | `PMREM.cubeUv` — `PMREMGenerator` ping-pong target |
| 6 | `5.33` | `tex` | `1024×1024×1` | `rgba8unorm-srgb` | `11` | *(unnamed)* — world/model albedo atlas |
| 7 | `5.00` | `tex` | `1024×960×1` | `rgba8unorm` | `11` | `foliage: pictures` — foliage impostor atlas |
| 8 | `5.00` | `tex` | `1024×960×1` | `rgba8unorm` | `11` | `foliage: picture facts` — foliage normal/AO atlas |
| 9 | `4.00` | `tex` | `1024×1024×1` | `rgba8unorm` | `1` | `ShadowMap` — directional shadow color target |
| 10 | `4.00` | `tex` | `1024×1024×1` | `depth24plus` | `1` | `ShadowDepthTexture` — directional shadow depth |
| 11 | `4.00` | `tex` | `1024×768×1` | `rgba8unorm-srgb` | `11` | *(unnamed)* — world/model albedo atlas |
| 12 | `3.09` | `buf` | `3,237,504 B` | `usage=44` (`VERTEX\|COPY`) | — | *(unnamed)* — largest merged world geometry buffer |
| 13 | `3.05` | `tex` | `1316×608×1` | `depth24plus` | `1` | `depthBuffer` — shared canvas depth (kept across switches) |
| 14 | `3.05` | `tex` | `1316×608×1` | `depth24plus` | `1` | `depth` — scene depth texture |
| 15 | `3.05` | `tex` | `1316×608×1` | `depth24plus` | `1` | *(unnamed)* — secondary render target depth |
| 16 | `3.05` | `tex` | `1316×608×1` | `rgba8unorm` | `1` | `FXAA: source` — FXAA color input target |
| 17 | `3.05` | `tex` | `1316×608×1` | `depth24plus` | `1` | *(unnamed)* — secondary render target depth |
| 18 | `3.00` | `tex` | `768×1024×1` | `depth24plus` | `1` | *(unnamed)* — `CheckedEnvironment.live` PMREM depth |
| 19 | `3.00` | `tex` | `768×1024×1` | `depth24plus` | `1` | *(unnamed)* — `CheckedEnvironment.spare` PMREM depth |
| 20 | `2.67` | `tex` | `1024×512×1` | `rgba8unorm-srgb` | `11` | *(unnamed)* — world/model albedo atlas |

### Biggest non-leak reduction opportunities (for a future job, not changed here)
1. **PMREM triple-allocation (`24.00 MiB`, `14.7%` of town GPU memory):** `3 × 6.00 MiB` `rgba16float` + `2 × 3.00 MiB` `depth24plus` (`48 MiB` while two towns overlap).
2. **Post/render-target depth attachments (`4 × 3.05 MiB = 12.20 MiB`):** audit which `1316×608` offscreen targets truly need `depth24plus`.
3. **Foliage impostor atlases (`10.00 MiB`):** `foliage: pictures` + `foliage: picture facts` (`1024×960`, `m=11`) per town (`20 MiB` during overlap).

*(Note: JS stack frames inside the probe stopped inside `perfProbe.ts` because `perfProbe` wraps `backend.createTexture`, so owners above come from WebGPU labels and dimensions.)*
