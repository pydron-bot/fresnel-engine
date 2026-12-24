# Curbside Loading Prototype Benchmark (`wip/load-p1000` `cc35ac7f`) — Quadro P1000

- **Date:** 2026-12-24
- **Prototype:** `origin/wip/load-p1000` at `cc35ac7f` (Curbside `v0.99.28`, unminified build via `npx vite build -c vite.curbside.config.ts --minify false`, served locally — measurement only, **no prototype code brought onto `feat/tether-aaa`**).
- **Hardware / Browser:** NVIDIA Quadro P1000 (Vulkan 1.4.312), Playwright Chromium `153.0.8010.12` (`xvfb-run -a`, `headless: false`), `1280×720`, `tier=high`, `seed=17`, `play=1&view=chase`.
- **Method:** 3 rounds × 2 maps (`city`, `northridge`) × 5 `(backend, lt)` configs = **30 cold loads** in mixed order, fresh persistent profile per run. `window.curbsideBootTimings` recorded before a `2 s` settle and **`30 s` of active play** (`KeyW` + `KeyD`/`KeyA` turns).
- **WebGL extensions reported by Chromium `153.0.8010.12` on Quadro P1000:**
  - `KHR_parallel_shader_compile`: **`false`**
  - `EXT_disjoint_timer_query_webgl2`: **`true`** (note: raw GPU timestamp queries were not exposed on `window.__fresnelPipeline` in this build, so GPU frame time is reported as `n/a`; HUD frame `ms` and `rAF` percentiles are reported below and show no regression — in fact slight speedups — under `gltwins`).
- **Errors across all 30 runs:** **`0` console errors, `0` page errors.**

## Summary (real NVIDIA Quadro P1000)

The prototype produces **massive, consistent cold-load wins on real hardware** with **zero visual defects** and **no play-time regression** (median and HUD frame times improved slightly in play):

| Renderer | Map | Flags (`&lt=`) | Boot median (min–max) | `prewarm` median (min–max) | `prewarm` delta | Pipelines | Builds reused | Play `p50 / p95 / p99 / max` (ms) | HUD snapshot (r1) | In-play compiles | Errors |
|---|---|---|---:|---:|---:|---:|---:|---|---|---:|---:|
| WebGPU | city | `(empty)` | 22,847 ms (22,844–24,006) | 15,776 ms (15,750–16,762) | — | 469 | 232 | 33.3 / 33.4 / 50.0 / 200.0 | 33 fps · 30.6 ms · 315 draws | none | 0 |
| WebGPU | city | `vtwins,cullprev,unlit` | **15,744 ms** (15,727–16,931) | **8,632 ms** (8,582–9,667) | **−45.3%** | 325 | 416 | **16.7** / 33.4 / **33.4** / 200.0 | 35 fps · 28.5 ms · 309 draws | none | 0 |
| WebGPU | northridge | `(empty)` | 24,151 ms (24,009–24,513) | 18,298 ms (18,297–18,651) | — | 399 | 422 | 16.7 / 33.4 / 33.4 / 200.0 | 38 fps · 26.5 ms · 302 draws | none | 0 |
| WebGPU | northridge | `vtwins,cullprev,unlit` | **12,984 ms** (12,854–13,385) | **7,274 ms** (7,126–7,546) | **−60.2%** | 264 | 781 | 16.7 / 33.4 / 33.4 / 183.4 | 42 fps · 23.7 ms · 292 draws | none | 0 |
| WebGL 2 | city | `(empty)` | 36,865 ms (36,657–36,873) | 29,787 ms (29,782–29,807) | — | 862 | 0 | 33.3 / 33.4 / 50.0 / 199.9 | 30 fps · 33.8 ms · 311 draws | none | 0 |
| WebGL 2 | city | `gltwins,unlit` | **21,126 ms** (20,970–22,327) | **14,099 ms** (13,980–15,263) | **−52.7%** | 338 | 365 | 33.2 / 33.4 / 50.0 / 183.2 | 34 fps · 29.4 ms · 315 draws | none | 0 |
| WebGL 2 | city | `gltwins,unlit,latelink` | **18,584 ms** (18,441–18,592) | **11,588 ms** (11,518–11,595) | **−61.1%** | 0* | 365 | 33.2 / 33.4 / 50.0 / 199.9 | 34 fps · 29.6 ms · 321 draws | none | 0 |
| WebGL 2 | northridge | `(empty)` | 43,696 ms (43,624–43,783) | 38,157 ms (38,073–38,199) | — | 1,128 | 0 | 33.3 / 66.7 / 150.0 / 233.3 | 31 fps · 31.8 ms · 298 draws | none | 0 |
| WebGL 2 | northridge | `gltwins,unlit` | **18,207 ms** (18,185–18,398) | **12,663 ms** (12,651–12,829) | **−66.8%** | 287 | 718 | 33.2 / 50.0 / 133.3 / 250.0 | 39 fps · 25.4 ms · 291 draws | none | 0 |
| WebGL 2 | northridge | `gltwins,unlit,latelink` | **16,237 ms** (16,121–16,489) | **10,732 ms** (10,613–10,860) | **−71.9%** | 0* | 718 | **16.7** / **33.4** / **33.4** / 200.1 | 40 fps · 25.1 ms · 293 draws | none | 0 |

\* With `latelink`, the logger prints `0 pipelines` because linking is deferred into the `compile wait` step (`1,089 ms` on `city`, `766 ms` on `northridge`).

## Round-1 `prewarm` Sub-Lines (`window.curbsideBootTimings`)

| Config | `prewarm` total | `main-thread build` | `compile wait` | `first frames` | `GPU finishing them` |
|---|---:|---:|---:|---:|---:|
| WebGPU `city` `(empty)` | 16,762 ms | 15,987 ms | 82 ms | 108 ms | 145 ms |
| WebGPU `city` `vtwins,cullprev,unlit` | 9,667 ms | 9,146 ms | 90 ms | 98 ms | 83 ms |
| WebGPU `northridge` `(empty)` | 18,651 ms | 18,029 ms | 4 ms | 131 ms | 24 ms |
| WebGPU `northridge` `vtwins,cullprev,unlit` | 7,546 ms | 7,191 ms | 6 ms | 119 ms | 34 ms |
| WebGL `city` `(empty)` | 29,807 ms | 27,003 ms | 0 ms | 157 ms | 1,958 ms |
| WebGL `city` `gltwins,unlit` | 15,263 ms | 13,920 ms | 0 ms | 139 ms | 744 ms |
| WebGL `city` `gltwins,unlit,latelink` | 11,518 ms | 9,274 ms | 1,089 ms | 136 ms | 781 ms |
| WebGL `northridge` `(empty)` | 38,199 ms | 34,523 ms | 0 ms | 190 ms | 2,599 ms |
| WebGL `northridge` `gltwins,unlit` | 12,829 ms | 11,737 ms | 0 ms | 163 ms | 621 ms |
| WebGL `northridge` `gltwins,unlit,latelink` | 10,613 ms | 8,906 ms | 766 ms | 160 ms | 572 ms |

## Visual Comparison (10 Round-1 Shots Inspected)

All 10 round-1 screenshots (`city` and `northridge`, WebGPU and WebGL 2, empty flags vs every tested flag set) were visually inspected during forward driving and turns:
- **Zero smeared or ghosted trees, cars, or pedestrians.**
- **Zero wrong shadows or missing objects** (vehicles, storefronts, decals, shadows, deer, pedestrians, tire smoke, and skid marks all match cleanly between baseline and prototype flags).
- Compact comparison copies are stored in `docs/benchmarks/tether-shots/`:
  - `proto-webgpu-northridge-base.webp` vs `proto-webgpu-northridge-twins.webp`
  - `proto-webgl-northridge-base.webp` vs `proto-webgl-northridge-latelink.webp`

## Caveats & Takeaway

- `wip/load-p1000` is based on Curbside `v0.99.28` (prior to `9.0.0-rc.57` foliage). Re-verify after rebasing onto `rc.57`+ foliage shaders.
- **Recommendation:** Worth landing! Moving instance matrices to vertex attributes (`vtwins`/`gltwins`) + `cullprev,unlit` + `latelink` cuts real-GPU `prewarm` by **45–60% on WebGPU** and **53–72% on WebGL 2** (total cold boot **−31% to −63%**) with **`0` errors**, **zero visual faults**, **no mid-play compiles**, and **slightly better in-play frame times**.
- Note: `KHR_parallel_shader_compile` is `false` in Chromium `153.0.8010.12` on Quadro P1000 ANGLE/Vulkan, yet `latelink` still saved **2.5 s** on `city` and **1.9 s** on `northridge` (`main-thread build` dropped `13.9 -> 9.3 s` and `11.7 -> 8.9 s`, paying only `1.1 s` / `0.8 s` in `compile wait`) because batch-compiling/linking shaders cuts driver overhead.
