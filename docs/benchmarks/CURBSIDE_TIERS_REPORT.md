# Curbside `high` and `ultra` Cost Report (Job 51)

- **Commit measured (measure only, no code changes):** `origin/main` @ `fd528305` (includes `9.0.0-rc.72` / `8c311506`), built and minified with `vite build --base=./`.
- **GPU:** NVIDIA **Quadro P1000** (Pascal, 4096 MiB, WebGPU via Chromium 153 / Dawn / Vulkan). **No second or faster GPU exists on this host** (only one adapter present in `nvidia-smi`).
- **Host conditions:** 6 CPU cores; quiet machine (`loadavg` `3.24` falling to `1.67`, no background `vitest` or Chrome jobs).
- **Dynamic scaling disabled for measurement:** `?governor=1` enabled WebGPU hardware timestamp queries (`trackTimestamp`), then `pipeline.governor.enabled = false` kept `renderScale` locked at `1.0` (`high`) and `0.9` (`ultra`), `dpr = 1`.
- **Console errors:** `0` across all 40 matrix runs, 6 diagnose runs, 14 toggle runs, and 4 trial runs.

## High vs Ultra active settings in Curbside

`curbsideLookSettings` turns off engine `fog`, `froxelFog`, `clouds`, `cloudShadows`, `contactShadows`, `grade`, `localTonemap`, `autoExposure`, and `lens` on both tiers. Differences between `high` and `ultra` in `pipeline.settings`:

| Setting | `high` | `ultra` |
|---|---|---|
| `aa` | `SMAA` | `TAA` |
| `upscaler` | `browser bilinear` | `TAAU (temporal)` |
| `renderScale` | `1.0` (`1280×720` / `1920×1080`) | `0.9` (`1152×648` / `1728×972`) |
| `volumetric` | `false` | `true` (still triggers `volumetric` sun depth + half-res march passes) |
| `grass` | `0.8` | `1.0` |
| `lampShadows` | `one lamp, baked` | `all lamps, baked` |
| `probe` | `scene, baked` | `scene, live (1 face/frame)` |

> **Note on `ultra` budget:** Because `ultra` renders internally at `0.9×` (`19%` fewer pixels), its main + pre-pass are cheaper than `high`, freeing ~`1.1 ms` at `720p` and ~`1.5 ms` at `1080p` which `ultra` spends on `volumetric` (`sun depth map` + `half-res march`) and `TAAU`. Total GPU time on `ultra` is therefore nearly identical to `high`.

## 1. Matrix: GPU ms by pass, CPU ms, and frame times

All runs unlocked (`--disable-gpu-vsync --disable-frame-rate-limit`) to measure true rendering capacity. `chase` drives with `setAutoDemo(true)`. `gpu` is median hardware timestamp sum; `gt` is `gpuTimer.total` smoothed; `cpu` is JS time inside `pipeline.render()`.

### city-day

| Tier | Res | View | Frame med / p95 / p99 (ms) | CPU med (ms) | GPU med (ms) | `gt` (ms) | Draws / Tris | main | prepass | shadow | AO | SSR | bloom | AA | late | MB | vol | TAAU | blit | other |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `high` | 1280x720 | overhead | 14 / 15.8 / 21.7 | 9.2 | 8.48 | 8.501 | 205 / 540k | 3.16 | 0.86 | 0.89 | 1.15 | 0 | 0.3 | 0.95 | 0.54 | 0.01 | 0 | 0 | 0.26 | 0.09 |
| `high` | 1280x720 | chase | 18.6 / 23 / 26.2 | 12.2 | 11.97 | 11.848 | 329 / 889k | 5.69 | 1.43 | 1.05 | 1.19 | 0 | 0.3 | 0.88 | 0.7 | 0.28 | 0 | 0 | 0.26 | 0.09 |
| `ultra` | 1280x720 | overhead | 13.3 / 15.8 / 17.5 | 8.8 | 8.63 | 8.653 | 213 / 553k | 2.62 | 0.71 | 0.89 | 1.09 | 0 | 0.3 | 0 | 0.43 | 0.01 | 1.16 | 0.45 | 0.41 | 0.91 |
| `ultra` | 1280x720 | chase | 20.1 / 25 / 29.5 | 12.7 | 12.16 | 12.025 | 333 / 877k | 4.82 | 1.21 | 1.06 | 1.1 | 0 | 0.3 | 0 | 0.55 | 0.25 | 1.24 | 0.44 | 0.41 | 0.93 |
| `high` | 1920x1080 | overhead | 13.7 / 18 / 21.4 | 8.7 | 17.42 | 18.815 | 205 / 540k | 6.68 | 1.94 | 0.89 | 2.75 | 0 | 0.65 | 2.07 | 1.22 | 0.01 | 0 | 0 | 0.56 | 0.3 |
| `high` | 1920x1080 | chase | 22 / 30.6 / 35.6 | 13.2 | 25.96 | 20.09 | 322 / 959k | 10.37 | 2.69 | 1.01 | 2.96 | 0 | 0.65 | 2.03 | 1.33 | 0.2 | 0 | 0 | 0.57 | 0.9 |
| `ultra` | 1920x1080 | overhead | 15.1 / 21.9 / 25.6 | 9.5 | 17.78 | 18.509 | 213 / 553k | 5.48 | 1.5 | 0.89 | 2.49 | 0 | 0.64 | 0 | 0.97 | 0.01 | 1.59 | 2.15 | 0.92 | 2.17 |
| `ultra` | 1920x1080 | chase | 23.2 / 36.5 / 47.1 | 14.7 | 24.45 | 20.582 | 466 / 1725k | 9.5 | 2.52 | 1.05 | 2.72 | 0 | 0.64 | 0 | 1.31 | 0.52 | 1.65 | 2.1 | 0.92 | 2.11 |

### city-night-rain

| Tier | Res | View | Frame med / p95 / p99 (ms) | CPU med (ms) | GPU med (ms) | `gt` (ms) | Draws / Tris | main | prepass | shadow | AO | SSR | bloom | AA | late | MB | vol | TAAU | blit | other |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `high` | 1280x720 | overhead | 16.3 / 19.9 / 23.6 | 10.7 | 10.98 | 11.011 | 268 / 897k | 3.97 | 0.86 | 1.18 | 1.15 | 0.23 | 0.28 | 0.95 | 0.87 | 0 | 0 | 0 | 0.26 | 1.31 |
| `high` | 1280x720 | chase | 20.7 / 25.3 / 28.9 | 13.1 | 15.64 | 14.996 | 347 / 1123k | 6.66 | 1.6 | 1.4 | 1.19 | 0.22 | 0.24 | 0.86 | 1.16 | 0.68 | 0 | 0 | 0.26 | 1.29 |
| `ultra` | 1280x720 | overhead | 16.6 / 20.6 / 26.3 | 11 | 10.96 | 11.003 | 278 / 917k | 3.3 | 0.72 | 0.9 | 1.09 | 0.2 | 0.29 | 0 | 0.44 | 0 | 0.36 | 0.45 | 0.41 | 2.28 |
| `ultra` | 1280x720 | chase | 21.5 / 25.9 / 30.4 | 13.4 | 14.56 | 14.072 | 359 / 1144k | 5.64 | 1.16 | 1.01 | 1.1 | 0.2 | 0.24 | 0 | 0.61 | 0.28 | 0.36 | 0.44 | 0.41 | 2.26 |
| `high` | 1920x1080 | overhead | 21.9 / 26.4 / 32.7 | 13.9 | 23.32 | 22.929 | 266 / 905k | 8.39 | 2.57 | 1.24 | 2.74 | 0.53 | 0.62 | 2.11 | 1.95 | 0.02 | 0 | 0 | 0.57 | 1.27 |
| `high` | 1920x1080 | chase | 23.2 / 35.8 / 60.5 | 13.6 | 31.54 | 25.864 | 341 / 1244k | 14.53 | 3.39 | 1.47 | 3.05 | 0.53 | 0.62 | 1.95 | 2.31 | 0.8 | 0 | 0 | 0.57 | 1.22 |
| `ultra` | 1920x1080 | overhead | 18 / 32.4 / 45.7 | 11.5 | 22.67 | 21.81 | 278 / 911k | 7.15 | 1.71 | 0.61 | 2.5 | 0.49 | 0.64 | 0 | 0.97 | 0.01 | 0.78 | 1.07 | 0.92 | 3.47 |
| `ultra` | 1920x1080 | chase | 23.1 / 40.1 / 66.8 | 13.7 | 29.47 | 23.988 | 359 / 1174k | 12.1 | 2.69 | 0.77 | 2.8 | 0.49 | 0.63 | 0 | 1.34 | 0.57 | 0.79 | 1.05 | 0.93 | 3.4 |

### northpass

| Tier | Res | View | Frame med / p95 / p99 (ms) | CPU med (ms) | GPU med (ms) | `gt` (ms) | Draws / Tris | main | prepass | shadow | AO | SSR | bloom | AA | late | MB | vol | TAAU | blit | other |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `high` | 1280x720 | overhead | 12.2 / 13.7 / 19.1 | 7.9 | 11.25 | 11.246 | 179 / 501k | 5.68 | 1.39 | 0.66 | 1.15 | 0 | 0.3 | 0.89 | 0.54 | 0.01 | 0 | 0 | 0.26 | 0.09 |
| `high` | 1280x720 | chase | 18.4 / 36.4 / 62 | 11.7 | 10.98 | 11.498 | 260 / 764k | 4.54 | 1.42 | 0.82 | 1.46 | 0 | 0.3 | 0.86 | 0.7 | 0.29 | 0 | 0 | 0.26 | 0.24 |
| `ultra` | 1280x720 | overhead | 12.9 / 14.8 / 18.9 | 8.5 | 11.07 | 11.093 | 196 / 591k | 4.73 | 1.26 | 0.65 | 1.09 | 0 | 0.3 | 0 | 0.43 | 0.01 | 1.31 | 0.9 | 0.41 | 0.91 |
| `ultra` | 1280x720 | chase | 19.8 / 61.9 / 69 | 12.7 | 11.57 | 11.988 | 301 / 922k | 4.23 | 1.36 | 0.82 | 1.26 | 0 | 0.32 | 0 | 0.55 | 0.27 | 1.13 | 0.89 | 0.41 | 1.09 |
| `high` | 1920x1080 | overhead | 16.7 / 27.3 / 30.9 | 11.8 | 21.45 | 24.667 | 179 / 501k | 11.97 | 2.51 | 0.65 | 2.67 | 0 | 0.65 | 1.92 | 1.22 | 0.01 | 0 | 0 | 0.56 | 0.18 |
| `high` | 1920x1080 | chase | 33.4 / 66 / 75.2 | 18.5 | 22.83 | 24.214 | 267 / 776k | 11.04 | 3.11 | 0.83 | 2.94 | 0 | 0.65 | 1.96 | 1.34 | 0.21 | 0 | 0 | 0.57 | 0.18 |
| `ultra` | 1920x1080 | overhead | 18 / 23.8 / 25.9 | 12.4 | 22.44 | 23.151 | 196 / 591k | 9.9 | 2.08 | 0.65 | 2.46 | 0 | 0.65 | 0 | 0.98 | 0.01 | 1.44 | 1.07 | 0.92 | 2.04 |
| `ultra` | 1920x1080 | chase | 39.5 / 84.3 / 112.2 | 22.3 | 23.34 | 23.641 | 301 / 926k | 8.88 | 2.96 | 0.81 | 2.65 | 0 | 0.68 | 0 | 1.22 | 0.5 | 1.78 | 1.06 | 0.92 | 2.28 |

### palmera

| Tier | Res | View | Frame med / p95 / p99 (ms) | CPU med (ms) | GPU med (ms) | `gt` (ms) | Draws / Tris | main | prepass | shadow | AO | SSR | bloom | AA | late | MB | vol | TAAU | blit | other |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `high` | 1280x720 | overhead | 12.3 / 14.1 / 17.5 | 7.9 | 10.58 | 10.607 | 173 / 657k | 4.61 | 1.29 | 0.92 | 1.17 | 0 | 0.3 | 1 | 0.54 | 0.01 | 0 | 0 | 0.26 | 0.09 |
| `high` | 1280x720 | chase | 18.7 / 34.3 / 42 | 10.8 | 10.74 | 11.503 | 398 / 1750k | 4.78 | 1.23 | 1 | 1.33 | 0 | 0.3 | 0.87 | 0.6 | 0.1 | 0 | 0 | 0.26 | 0.24 |
| `ultra` | 1280x720 | overhead | 12.5 / 14.8 / 19.7 | 8 | 10.34 | 10.354 | 175 / 684k | 3.81 | 1.14 | 0.93 | 1.1 | 0 | 0.3 | 0 | 0.43 | 0.01 | 1.03 | 0.45 | 0.41 | 0.91 |
| `ultra` | 1280x720 | chase | 19.3 / 38 / 45.2 | 11.2 | 10.96 | 11.741 | 418 / 1876k | 4.07 | 1.09 | 1.04 | 1.2 | 0 | 0.31 | 0 | 0.47 | 0.09 | 1.21 | 0.45 | 0.41 | 1.08 |
| `high` | 1920x1080 | overhead | 12.9 / 22 / 23.9 | 8.1 | 21.65 | 23.161 | 173 / 657k | 9.66 | 2.59 | 0.91 | 2.94 | 0 | 0.65 | 2.18 | 1.22 | 0.01 | 0 | 0 | 0.57 | 0.19 |
| `high` | 1920x1080 | chase | 22.4 / 40.6 / 43.7 | 12.1 | 20.08 | 22.675 | 388 / 1782k | 7.92 | 2.09 | 0.98 | 4.88 | 0 | 0.65 | 1.88 | 1.25 | 0.07 | 0 | 0 | 0.56 | 0.19 |
| `ultra` | 1920x1080 | overhead | 19.1 / 23.4 / 27.5 | 12 | 21.38 | 22.969 | 175 / 684k | 7.93 | 2.27 | 0.93 | 2.66 | 0 | 0.65 | 0 | 0.97 | 0.01 | 1.47 | 1.07 | 0.93 | 2.06 |
| `ultra` | 1920x1080 | chase | 28.4 / 36.7 / 41 | 17 | 21.2 | 21.247 | 487 / 2177k | 7.22 | 2.1 | 1.03 | 3.59 | 0 | 0.67 | 0 | 1.01 | 0.04 | 1.8 | 1.06 | 0.92 | 2.08 |

### port

| Tier | Res | View | Frame med / p95 / p99 (ms) | CPU med (ms) | GPU med (ms) | `gt` (ms) | Draws / Tris | main | prepass | shadow | AO | SSR | bloom | AA | late | MB | vol | TAAU | blit | other |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `high` | 1280x720 | overhead | 12.7 / 14.9 / 17.9 | 8.3 | 8.48 | 8.576 | 205 / 540k | 3.16 | 0.9 | 0.89 | 1.15 | 0 | 0.3 | 0.95 | 0.54 | 0.01 | 0 | 0 | 0.26 | 0.09 |
| `high` | 1280x720 | chase | 18.4 / 23.2 / 25.7 | 11.9 | 11.92 | 11.891 | 333 / 888k | 5.67 | 1.43 | 1.05 | 1.19 | 0 | 0.3 | 0.88 | 0.7 | 0.29 | 0 | 0 | 0.26 | 0.09 |
| `ultra` | 1280x720 | overhead | 13.4 / 16.1 / 19.8 | 8.8 | 8.63 | 8.634 | 213 / 553k | 2.63 | 0.71 | 0.89 | 1.09 | 0 | 0.3 | 0 | 0.43 | 0.01 | 1.16 | 0.89 | 0.41 | 0.91 |
| `ultra` | 1280x720 | chase | 21.3 / 28.4 / 31.4 | 13.5 | 12.25 | 12.254 | 476 / 1646k | 4.88 | 1.23 | 1.07 | 1.15 | 0 | 0.3 | 0 | 0.55 | 0.23 | 1.21 | 0.87 | 0.41 | 0.93 |
| `high` | 1920x1080 | overhead | 13.7 / 19.8 / 23.3 | 8.7 | 17.42 | 18.697 | 205 / 540k | 6.68 | 1.98 | 0.88 | 2.75 | 0 | 0.65 | 2.07 | 1.22 | 0.01 | 0 | 0 | 0.57 | 0.28 |
| `high` | 1920x1080 | chase | 29.8 / 40.6 / 46.1 | 18.2 | 25.33 | 20.845 | 313 / 949k | 10.98 | 3.03 | 1.02 | 2.97 | 0 | 0.65 | 1.96 | 1.49 | 0.41 | 0 | 0 | 0.57 | 0.81 |
| `ultra` | 1920x1080 | overhead | 14.2 / 17.2 / 23.1 | 9.2 | 17.75 | 18.653 | 213 / 553k | 5.48 | 1.68 | 0.9 | 2.49 | 0 | 0.64 | 0 | 0.98 | 0.01 | 1.88 | 2.15 | 0.92 | 2.16 |
| `ultra` | 1920x1080 | chase | 21.1 / 32.9 / 39.1 | 13.1 | 24.89 | 20.208 | 470 / 1751k | 10.11 | 2.77 | 1.07 | 2.72 | 0 | 0.64 | 0 | 1.21 | 0.44 | 1.95 | 2.09 | 0.92 | 2.88 |

> **Noisy / caveated numbers:**
> - At **`1920×1080`**, `timestampQueryPool` drops/rolls over on many frames (`n ≈ 23–48` resolved pass samples vs `n ≈ 150–168` at `720p`), and WebGPU pipelines `2–3` frames ahead of `rAF`. As a result, `gpu med` and `gt` can diverge by `1–6 ms` at `1080p` (e.g., `city-night-rain high chase`: `gpu=31.54 ms` vs `gt=25.86 ms`), and unlocked `rAF` median can look shorter than `gpu med` on `overhead` while queued work catches up.
> - **`chase` p95/p99 spikes on `northpass` (`36.4–84.3 ms`) and `palmera` (`34.3–40.6 ms`)** occur because `setAutoDemo(true)` drives forward into newly visible terrain/models and triggers transient CPU work (`cpu=17–22 ms` at `1080p`).
> - **`other`** is larger at `city-night-rain` (`1.29–3.47 ms`) because it includes `PMREM.cubeUv` re-bakes and headlight/fog/sky passes.
> - On `ultra` `1080p`, `volumetric: sun depth map` + `half-res march` run on alternating/subset frames, so `vol` averages across frames.

## 2. Why earlier screenshots showed `39–46 fps` on `high` day beside GPU `10–14 ms`

Measured on `city-day` `high` `1280×720` `overhead` on the quiet host:

| Mode | Frame med / p95 / p99 (ms) | Implied FPS | CPU med (ms) | GPU med (ms) |
|---|---:|---:|---:|---:|
| `vsync-on-dev-gov` | 16.7 / 18.1 / 21.1 | 59.9 | 8.3 | 8.5 |
| `vsync-on-dev-nogov` | 16.6 / 18 / 19.3 | 60.2 | 8.5 | — |
| `vsync-on-clean-hud` | 16.6 / 17.9 / 20.1 | 60.2 | 8.4 | — |
| `vsync-on-no-hud` | 16.7 / 17.7 / 20.8 | 59.9 | 8.4 | 8.49 |
| `vsync-off-dev-gov` | 13 / 15 / 19.4 | 76.9 | 8.6 | 8.48 |
| `vsync-off-dev-nogov` | 12.8 / 14.6 / 18.6 | 78.1 | 8.4 | — |

**Diagnosis:**
1. **Not the readout, HUD, or timestamp queries.** `vsync-on-dev-gov` (`16.7 ms`), `vsync-on-dev-nogov` (`16.6 ms`), `vsync-on-clean-hud` (`16.6 ms`), and `vsync-on-no-hud` (`16.7 ms`) are identical within `0.1 ms`. `vsync-off-dev-gov` (`13.0 ms`) vs `vsync-off-dev-nogov` (`12.8 ms`) shows timestamps add only **`~0.2 ms`**.
2. **CPU + GPU overlap (not pure GPU wait), amplified by contention and vsync.** On a quiet host, `city-day` `high` `overhead` takes `cpu=8.3 ms` + `gpu=8.5 ms` (`59.9 fps` with vsync, `76.9–78.1 fps` unlocked). In **`chase`** view, JS `pipeline.render()` rises to **`11.2–12.2 ms` CPU** alongside **`12.0–12.9 ms` GPU**, yielding `16.4–18.6 ms` (`54–61 fps` quiet). Earlier screenshots showing `39–46 fps` (`21.7–25.6 ms`) were captured either during **chase view** or while **other agents saturated the 6-core CPU** (`loadavg 6–14`), pushing CPU + vsync past the `16.7 ms` budget into `22–25 ms` even while GPU stayed `10–14 ms`.
3. **Note on `onSubmittedWorkDone`:** Calling `queue.onSubmittedWorkDone()` every frame serialized the pipe and artificially inflated frame time to `33.3 ms` (`vsync-on`, `qDone=17.1 ms`) and `38.1 ms` (`vsync-off`, `qDone=26.1 ms`).

## 3. Five dearest features on `high`, switched off alone (`1280×720` `chase`, parked, fresh page each)

Fresh-page runs avoid stale pipeline state from toggling `CHAIN_KEYS` mid-session. Note: calling `pipeline.set()` on `CHAIN_KEYS` triggers a `buildPost` rebuild that leaves our external `rAF` delta sampler seeing `0.3–0.4 ms` bursts, so **hardware GPU timestamp medians (`gpu`, `gt`)** are the primary reliable metric (matching `pass` costs above); `shadows-off` did not rebuild the post chain and kept normal `rAF` pacing (`16.4 → 15.1 ms`, CPU `11.2 → 9.8 ms`).

| Toggle | `city-day` GPU (save) | `city-day` CPU / `nGpu` | `city-night-rain` GPU (save) | `city-night-rain` CPU / `nGpu` | Visible? | Proof |
|---|---:|---:|---:|---:|---|---|
| `baseline` | 12.86 ms (0) | 11.2 ms / 69 | 15.38 ms (0) | 12.6 ms / 58 | Reference (`343 draws / 1,088k tris` day; `370 / 1,408k` night-rain) | — |
| `ao-off` | 11.23 ms (-1.63) | 11.9 ms / 27 | 13.75 ms (-1.63) | 13.5 ms / 19 | **Yes** — contact creases under car, curbs, planters, and pedestrian feet flatten/lighten | [cityDay_ao-off.webp](j51_proof/cityDay_ao-off.webp) |
| `motionBlur-off` | 11.46 ms (-1.4) | 11.5 ms / 19 | 14.02 ms (-1.36) | 14 ms / 16 | **No while parked** (big finding: still costs `1.4 ms` GPU + `output+velocity` at `speed = 0`!) | [cityDay_motionBlur-off.webp](j51_proof/cityDay_motionBlur-off.webp) |
| `shadows-off` | 11.58 ms (-1.28) | 9.8 ms / 59 | 13.95 ms (-1.43) | 11.2 ms / 51 | **Yes** — all directional palm/building/car shadows vanish (`-469k` tris day, HUD `57 → 67 fps`) | [cityDay_shadows-off.webp](j51_proof/cityDay_shadows-off.webp) |
| `aa-off` | 11.71 ms (-1.15) | 11.6 ms / 27 | 14.19 ms (-1.19) | 13 ms / 22 | **Subtle at 720p parked** — jagged diagonal edges on crosswalks, signs, railings, distant roofs | [cityDay_aa-off.webp](j51_proof/cityDay_aa-off.webp) |
| `bloom-off` | 11.9 ms (-0.96) | 11.4 ms / 25 | 14.39 ms (-0.99) | 13 ms / 22 | **Yes at night** — taillight halos, headlight flare, and neon sign glow vanish completely | [cityNightRain_bloom-off.webp](j51_proof/cityNightRain_bloom-off.webp) |
| `ssr-off` | 12.02 ms (-0.84) | 13.1 ms / 24 | 14.91 ms (-0.47) | 14.9 ms / 18 | **Subtle day, clear at night-rain** — wet-street vertical neon/shopfront reflections dim | [cityNightRain_ssr-off.webp](j51_proof/cityNightRain_ssr-off.webp) |

> **Biggest easy takeaway for `high` and `ultra`:** `motionBlur` (`output+velocity` + `motion blur: source`) costs **`1.36–1.40 ms` GPU even when the car is parked (`speed = 0`)**. Also `shadows-off` confirms the `2048×2048` sun shadow map costs **`1.28–1.43 ms` GPU + `1.4 ms` CPU**. The `ssr` toggle only saves `0.47–0.84 ms` alone because `motionBlur` keeps the pre-pass alive; the pass table shows the full `output+reflectivity` pre-pass itself costs **`1.43–1.60 ms`** at `720p` (`2.69–3.39 ms` at `1080p`).

## 4. Two small trials (`city-day` `high` `1280×720` `chase`, numbers and pictures only)

| Trial | GPU med / p95 (ms) | Frame med (ms) | CPU med (ms) | Visual note | Proof |
|---|---:|---:|---:|---|---|
| Road anisotropy `4` (baseline) | 12.75 / 12.87 (`n=68`) | 17.1 | 11.5 | Baseline (patched 0 sites) | [aniso_route_crop.webp](j51_proof/aniso_route_crop.webp) |
| Road anisotropy `8` | 12.82 / 12.9 (`n=66`) | 16.8 | 11.3 | **`+0.07 ms` GPU** (3 sites patched incl. `street-*`). Subtly sharper grazing asphalt grain/marks; essentially free on P1000. | [aniso_route_crop.webp](j51_proof/aniso_route_crop.webp) |
| Sun shadow box centred (baseline) | 12.84 / 12.97 (`n=66`) | 17.1 | 11.5 | `343 draws / 1,088k tris` | [trial_shadow40.webp](j51_proof/trial_shadow40.webp) |
| Sun shadow box `+40 m` forward along view | 12.87 / 12.96 (`n=67`) | 16.8 | 11.4 | **`+0.03 ms` GPU** (`342 draws / 1,080k tris`). Keeps foreground car/crosswalk shadows intact while extending crisp shadow reach ahead down the boulevard. | [trial_shadow40.webp](j51_proof/trial_shadow40.webp) |

## Headroom summary for better pictures on strong machines

- **On Quadro P1000 (Pascal, entry workstation GPU):** `1280×720` `high` overhead has **`~8 ms` GPU headroom** (`8.5 ms` vs `16.7 ms`), while `chase` has **`~4–5 ms` GPU headroom** day (`12.0 ms`) and **`~1 ms`** night-rain (`15.6 ms`). At **`1920×1080`**, the P1000 is already past `60 fps` budget (`17.4–31.5 ms` GPU, fill-rate limited).
- **Where to invest `ultra` / strong-PC quality without starving `high`:** Keep `high` lean (e.g., avoid `motionBlur` velocity work when stationary), make road anisotropy `8` and `+40 m` forward shadow box essentially free wins (`+0.07 ms` / `+0.03 ms`), and gate heavier clouds/water/reflections/RT trials behind `ultra` (or an explicit stronger-GPU tier) since `1080p` on a P1000 has no spare `60 fps` budget.
