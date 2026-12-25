# TETHER Cold Load Baseline (Job 17) — Quadro P1000

- **Date:** 2026-12-24
- **Branch / Build:** `feat/tether-aaa` at `2cbba7db` (`dist-tether` built via `npm run build:tether`). Measurement only — **no code changes**.
- **Hardware / Browser:** NVIDIA Quadro P1000 (`4096 MiB`, Vulkan `1.4.312`), Playwright Chromium `153.0.8010.12` (`FRESNEL_GPU=1`, `xvfb-run -a`). `KHR_parallel_shader_compile`: `false`.
- **Method:** `36` fresh-context cold loads (`9` maps × `high` [`1280×720`] & `phone` [`393×700`, touch] × WebGPU & WebGL 2).
  - `total`: `domcontentloaded` → `playing` with `!renderer.busy && !renderer.needsPrepare && info.frame > 2` (auto-clicking `#deploy` for arena maps and `#btn-resume` for desktop `?drill=course`, which starts on `paused` awaiting pointer lock).
  - `pw1`: first compile wave (`Renderer.create` `pipeline.prewarm({ sliceMs: 120 })` at `examples/tethered/src/client/render.ts:412`).
  - `pw2`: compile wave after `window.__tether` appears (`prepare()` `pipeline.prewarm({ includeHidden: true, frames: 1 })` at `render.ts:564`, or on `course` the full second `range` rebuild).
  - Compiles counted directly by wrapping `GPUDevice.prototype.createRenderPipeline(Async)` and `WebGL2RenderingContext.prototype.linkProgram`.
  - Longest task captured via `PerformanceObserver({ type: 'longtask', buffered: true })`.

## Summary (8 Arena Maps vs `course`)

| Renderer | Tier | 8 arenas `total` (ms) | `pw1` (ms) | `prewarm` share (`pw1+pw2`) | Total pipelines | Longest task (ms) | `course` `total` (ms) |
|---|---|---:|---:|---:|---:|---:|---:|
| WebGPU | `high` | 8,051–13,534 | 6,351–10,995 | **71.2%–85.3%** | 141–148 | 762–1,692 | **19,608** (`pw1 9,761 + pw2 7,626`) |
| WebGPU | `phone` | 4,962–7,957 | 3,240–5,745 | **57.1%–73.1%** | 68–73 | 758–1,644 | **10,637** (`pw1 5,117 + pw2 3,596`) |
| WebGL 2 | `high` | 8,847–15,796 | 7,132–13,121 | **83.9%–87.1%** | 203–317 | 1,026–2,422 | **23,734** (`pw1 11,656 + pw2 10,117`) |
| WebGL 2 | `phone` | 4,816–8,623 | 3,192–5,766 | **68.2%–74.0%** | 76–114 | 1,040–2,487 | **10,623** (`pw1 5,064 + pw2 3,792`) |

## Where the Time Goes

1. **Shader `prewarm` (`pw1`, `render.ts:412`) dominates every arena load:** **57%–87%** of cold-load time is spent compiling `63–74` pipelines on `phone` and `136–239` pipelines on `high`. This is the exact cost `wip/loading`'s shared-shader work should reduce once it lands on `main`.
2. **`?drill=course` loads twice (`10.6–23.7 s`):** `main.ts` boots and prewarms the default `terminal` arena (`pw1`: `70–233` pipelines), then `startPractice()` replaces it with `range` (`pw2`: `69–197` pipelines). Booting straight into `range` would roughly halve `course` load time. (Desktop `?drill=course` also lands on `paused` and spams `AudioContext was not allowed to start` warnings before interaction.)
3. **Longest single task is always `[before prewarm1]`:** Every single one of the `36` loads hit its longest `longtask` **before** the first pipeline compile — `758–866 ms` on boxed arenas (`1,261–1,264 ms` `rift`, `1,644–1,692 ms` `basin`) on WebGPU, and **`1,026–1,646 ms`** (`2,055 ms` `rift`, `2,422–2,487 ms` `basin`) on WebGL 2. That points to CPU map/terrain/kit setup plus ~`1.5–2×` heavier initial WebGL 2 context/geometry setup before `prewarm1`.
4. **Extra `pw2` + post-frame-2 compiles on `basin` and `rift` (WebGL 2):** `basin` and `rift` compiled `33–106` extra programs during `pw2` (`1,094–2,847 ms`) and **`2` programs after frame 2** on both `high` and `phone`. Every other map/config had **`0`** post-frame-2 compiles.
5. **Errors & warnings:** **`0` console errors and `0` page errors** across all `36` loads. All `18` WebGPU loads logged `1` warning (`Calling [RenderPassEncoder (unlabeled)].Draw with an index count of 0 is unusual.`); WebGL 2 logged `0` warnings.

## Full 36-Load Table

| Backend | Tier | Map | `total` (ms) | `menu` (ms) | `pw1` (ms / n) | `pw2` (ms / n) | Post-f2 compiles | Longest task (ms) | Phase | Errs / Warns |
|---|---|---|---:|---:|---:|---:|---:|---:|---|:---:|
| `webgpu` | `high` | `terminal` | 12,381 | 11,639 | 9,830 (140) | 269 (5) | 0 | 844 | before `pw1` | `0 / 1` |
| `webgpu` | `high` | `yard` | 10,275 | 9,732 | 8,560 (140) | 166 (5) | 0 | 775 | before `pw1` | `0 / 1` |
| `webgpu` | `high` | `deepcut` | 13,534 | 12,745 | 10,995 (140) | 272 (5) | 0 | 850 | before `pw1` | `0 / 1` |
| `webgpu` | `high` | `smelter` | 11,014 | 10,393 | 9,163 (142) | 155 (5) | 0 | 770 | before `pw1` | `0 / 1` |
| `webgpu` | `high` | `railhead` | 11,841 | 11,134 | 9,747 (140) | 277 (5) | 0 | 762 | before `pw1` | `0 / 1` |
| `webgpu` | `high` | `basin` | 12,639 | 11,420 | 8,813 (136) | 184 (5) | 0 | 1,692 | before `pw1` | `0 / 1` |
| `webgpu` | `high` | `nightfall` | 8,051 | 7,493 | 6,351 (140) | 513 (6) | 0 | 770 | before `pw1` | `0 / 1` |
| `webgpu` | `high` | `rift` | 12,352 | 11,114 | 8,981 (142) | 1,212 (6) | 0 | 1,261 | before `pw1` | `0 / 1` |
| `webgpu` | `high` | `course` | 19,608 | 11,589 | 9,761 (140) | 7,626 (131) | 0 | 866 | before `pw1` | `0 / 1` |
| `webgpu` | `phone` | `terminal` | 7,249 | 6,723 | 4,991 (70) | 6 (2) | 0 | 825 | before `pw1` | `0 / 1` |
| `webgpu` | `phone` | `yard` | 5,942 | 5,500 | 4,208 (64) | 45 (8) | 0 | 772 | before `pw1` | `0 / 1` |
| `webgpu` | `phone` | `deepcut` | 7,957 | 7,436 | 5,745 (69) | 3 (3) | 0 | 844 | before `pw1` | `0 / 1` |
| `webgpu` | `phone` | `smelter` | 6,456 | 5,934 | 4,550 (65) | 43 (8) | 0 | 767 | before `pw1` | `0 / 1` |
| `webgpu` | `phone` | `railhead` | 6,846 | 6,323 | 4,977 (70) | 6 (2) | 0 | 761 | before `pw1` | `0 / 1` |
| `webgpu` | `phone` | `basin` | 7,704 | 6,891 | 4,377 (63) | 20 (5) | 0 | 1,644 | before `pw1` | `0 / 1` |
| `webgpu` | `phone` | `nightfall` | 4,962 | 4,479 | 3,240 (64) | 385 (9) | 0 | 758 | before `pw1` | `0 / 1` |
| `webgpu` | `phone` | `rift` | 7,491 | 6,709 | 4,567 (69) | 738 (4) | 0 | 1,264 | before `pw1` | `0 / 1` |
| `webgpu` | `phone` | `course` | 10,637 | 6,808 | 5,117 (70) | 3,596 (69) | 0 | 824 | before `pw1` | `0 / 1` |
| `webgl` | `high` | `terminal` | 14,797 | 14,025 | 12,379 (231) | 334 (8) | 0 | 1,625 | before `pw1` | `0 / 0` |
| `webgl` | `high` | `yard` | 11,184 | 10,591 | 9,517 (202) | 144 (6) | 0 | 1,044 | before `pw1` | `0 / 0` |
| `webgl` | `high` | `deepcut` | 15,796 | 14,800 | 13,121 (233) | 485 (6) | 0 | 1,646 | before `pw1` | `0 / 0` |
| `webgl` | `high` | `smelter` | 11,934 | 11,234 | 10,099 (199) | 153 (6) | 0 | 1,103 | before `pw1` | `0 / 0` |
| `webgl` | `high` | `railhead` | 13,355 | 12,657 | 11,344 (233) | 282 (6) | 0 | 1,280 | before `pw1` | `0 / 0` |
| `webgl` | `high` | `basin` | 15,426 | 12,544 | 10,089 (193) | 2,847 (106) | **2** | 2,422 | before `pw1` | `0 / 0` |
| `webgl` | `high` | `nightfall` | 8,847 | 8,192 | 7,132 (196) | 493 (7) | 0 | 1,026 | before `pw1` | `0 / 0` |
| `webgl` | `high` | `rift` | 15,218 | 12,923 | 10,832 (239) | 2,266 (76) | **2** | 2,055 | before `pw1` | `0 / 0` |
| `webgl` | `high` | `course` | 23,734 | 13,308 | 11,656 (233) | 10,117 (197) | 0 | 1,620 | before `pw1` | `0 / 0` |
| `webgl` | `phone` | `terminal` | 7,376 | 6,888 | 5,245 (72) | 38 (4) | 0 | 1,622 | before `pw1` | `0 / 0` |
| `webgl` | `phone` | `yard` | 5,813 | 5,402 | 4,244 (68) | 49 (8) | 0 | 1,055 | before `pw1` | `0 / 0` |
| `webgl` | `phone` | `deepcut` | 7,954 | 7,448 | 5,766 (72) | 15 (4) | 0 | 1,641 | before `pw1` | `0 / 0` |
| `webgl` | `phone` | `smelter` | 6,331 | 5,839 | 4,635 (69) | 49 (8) | 0 | 1,092 | before `pw1` | `0 / 0` |
| `webgl` | `phone` | `railhead` | 6,773 | 6,284 | 4,970 (74) | 7 (2) | 0 | 1,281 | before `pw1` | `0 / 0` |
| `webgl` | `phone` | `basin` | 8,623 | 7,130 | 4,604 (67) | 1,278 (45) | **2** | 2,487 | before `pw1` | `0 / 0` |
| `webgl` | `phone` | `nightfall` | 4,816 | 4,338 | 3,192 (68) | 361 (9) | 0 | 1,040 | before `pw1` | `0 / 0` |
| `webgl` | `phone` | `rift` | 8,121 | 6,836 | 4,747 (73) | 1,094 (33) | **2** | 2,055 | before `pw1` | `0 / 0` |
| `webgl` | `phone` | `course` | 10,623 | 6,696 | 5,064 (74) | 3,792 (75) | 0 | 1,598 | before `pw1` | `0 / 0` |
