# Storm Rescue Report — Real GPU (`origin/wip/stormrescue` `618fcaa0`)

- **Date:** 2026-12-24
- **Branch / Commit:** `origin/wip/stormrescue` at `618fcaa0` (`StormSea: a lamp behind the viewer no longer lights the water ahead`, built on `9.0.0-rc.58`). Report only — **no edits to Storm Rescue or engine code**.
- **Hardware / Browser:** NVIDIA Quadro P1000 (`4096 MiB`, Vulkan `1.4.312`), Playwright Chromium `153.0.8010.12` (`FRESNEL_GPU=1`, `xvfb-run -a`).
  - WebGPU `adapter.info`: `{ vendor: "nvidia", architecture: "pascal", isFallbackAdapter: false }`
  - WebGL 2 `UNMASKED_RENDERER_WEBGL`: `ANGLE (NVIDIA, Vulkan 1.4.312 (NVIDIA Quadro P1000 (0x00001CB1)), NVIDIA)`

## 1. Packaged External Test (`npm run test:external`)

`scripts/external-game.mjs` calls `launchGpuBrowser('vulkan')` from `scripts/headless-gpu.mjs`, which already switches to the real Vulkan GPU when **`FRESNEL_GPU=1`** is set (with `xvfb-run -a` on headless Linux). No script changes are needed to run it on real hardware:

```sh
npm ci && npm run build && FRESNEL_GPU=1 xvfb-run -a npm run test:external -- --out=<folder>
```

**Result: PASSED (`157 s`, `0` errors):**
- Installed packed `fresnel-engine-9.0.0-rc.58.tgz` (`5.4 MB`) outside the repository.
- **`59` engine names, all public and documented.**
- Release `1.0.0` and `1.1.0` both typechecked and built (`16` files, `5.7 MB`).
- WebGL 2 (`640×360`, `phone`): title screen after **`6 s`**; played to *"The light held"* in `6 min 22 s` of game time; at most **`84` draws** and **`267,777` triangles**.
- WebGPU (`640×360`, `phone`): title screen after **`7 s`**; played to *"Every lantern in Skarv"* in `6 min 59 s` of game time; at most **`84` draws** and **`268,004` triangles**.
- Offline reload, `1.1.0` background update, checkpoint carryover, rollback to `1.0.0`, and re-release `1.1.0` all passed.

## 2. Real-Time `?pilot&governor=0` Benchmark (`1280×720`, 6 configs)

Standalone copy of `external/storm-rescue` built against the packed `fresnel-engine-9.0.0-rc.58.tgz`, served locally at `1280×720` with `?pilot&governor=0`. Each run sampled ~`58–65 s` of real-time rendered frames across all 5 story stages (`ida`, `teeth`, `light`, `adrift`, `end`, advancing between stages via `window.stormRescue.advance(1)` so peak storm, rain, rocks, night, and dawn were all timed; full start-to-finish play was already exercised by `test:external`). Pipelines compiled after start were counted directly by wrapping `GPUDevice.prototype.createRenderPipeline(Async)` and `WebGL2RenderingContext.prototype.linkProgram`.

| Renderer | Tier | Start → 1st frame (ms) | Frames | `p50 / p95 / max` (ms) | Max draws | Max tris | Pipelines after start | Total compiles | Longest task (ms) | Long tasks | Errs / PageErrs / Warns |
|---|---|---:|---:|---|---:|---:|---:|---:|---:|---:|:---:|
| WebGPU | `phone` | 5,929 | 3,466 | **16.7 / 16.8 / 33.4** | 96 | 288,608 | **0** | 58 | 2,689 | 6 | `0 / 0 / 1` |
| WebGPU | `medium` | 11,973 | 3,462 | **16.7 / 16.8 / 83.2** | 109 | 549,185 | **0** | 80 | 4,889 | 8 | `0 / 0 / 1` |
| WebGPU | `high` | 12,515 | 3,377 | **16.7 / 16.7 / 66.7** | 168 | 1,013,088 | **0** | 109 | 5,315 | 13 | `0 / 0 / 1` |
| WebGL 2 | `phone` | 5,232 | 3,454 | **16.7 / 16.8 / 33.4** | 96 | 290,332 | **0** | 76 | 2,740 | 10 | `0 / 0 / 0` |
| WebGL 2 | `medium` | 11,740 | 3,448 | **16.7 / 16.8 / 116.7** | 109 | 554,967 | **0** | 113 | 4,900 | 16 | `0 / 0 / 0` |
| WebGL 2 | `high` | 13,204 | 3,345 | **16.7 / 16.8 / 66.7** | 168 | 1,018,410 | **0** | 175 | 5,318 | 23 | `0 / 0 / 0` |

### Key performance findings
- **Locked 60 fps everywhere:** `p50 = 16.7 ms`, `p95 = 16.7–16.8 ms` across all 6 configs even with `?governor=0` at `1280×720` and **`1.01–1.02M` triangles on `high`**.
- **Zero mid-play compiles** (`0` after start across all 6 configs) and **`0` console/page errors**.
- **Boot longest single task scales identically on both renderers** (`2.7 s` `phone`, `4.9 s` `medium`, `5.3 s` `high`: `5,315 ms` WebGPU vs `5,318 ms` WebGL 2) — pointing to CPU world/sea/coast/foliage construction rather than shader compilation.
- **Warning:** All 3 WebGPU runs logged 1 validation warning: `Calling [RenderPassEncoder (unlabeled)].Draw with an index count of 0 is unusual.` (WebGL 2 logged `0`).

## 3. Visual Review (`1280×720`, `high`, WebGPU vs WebGL 2)

Compact WebPs (`1280×720`, `38–77 KB`) are in `docs/benchmarks/tether-shots/`:
- `storm-webgpu-title.webp` (title dusk harbour, rainbow, gulls, village)
- `storm-webgpu-harbour.webp` vs `storm-webgl-harbour.webp` (leaving harbour, lamps, wake)
- `storm-webgpu-rocks-rain.webp` (The Teeth rocks, dolphins, rain starting)
- `storm-webgpu-boarding.webp` (`Taking Liv aboard` ring and beach)
- `storm-webgpu-storm-light.webp` vs `storm-webgl-storm-light.webp` (heavy storm approaching Skarv Light)
- `storm-webgpu-adrift.webp` (night storm sea, Solveig crew cold bars)
- `storm-webgpu-dawn.webp` (calm dawn ending, lighthouse sun reflection)

### Parity between WebGPU and WebGL 2
Near pixel-for-pixel identical across every captured stage (`title`, `harbour`, `sea closeup`, `rocks/rain`, `boarding`, `storm-light`, `adrift`, `dawn`). Rainbow, clouds, gulls, lighting, boat reflections, wake foam, rain streaks, and characters match cleanly. Only minor real-time frame offsets appear (gull wings, raindrop positions, `230 m` vs `220 m` to Tor). Commit `618fcaa0`'s rear-lamp fix holds on real hardware: no lamps behind the camera falsely illuminate the water ahead.

### What does not look finished yet
1. **Boarding presentation (`storm-webgpu-boarding.webp`):** The green progress ring sits directly over the cabin roof/window and `"Taking Liv aboard"` overlaps Ida seated inside the boat, while Liv, Nils, and Jonas remain standing static `~25–30 m` away on the beach with no approach or boarding animation.
2. **Dolphins (`storm-webgpu-rocks-rain.webp`):** Three dolphins intersect the flat sea vertically nose-up/tail-down with hard clip lines and zero splash rings or foam collars around them.
3. **Wake foam pattern & horizon edge (`storm-webgpu-harbour.webp`, `storm-webgpu-storm-light.webp`, `storm-webgpu-adrift.webp`):**
   - Boat wake shows a crisp V-edge with repetitive Voronoi/honeycomb cellular holes directly behind the outboards.
   - Subtle horizontal tiling/banding lines cross the flat harbour water just behind the stern in `harbour`.
   - In `storm-light` and `adrift`, the sea meets the overcast sky along a sharp ruler line with almost no horizon mist/aerial blend, and the sky (`hour = 19.2–20.2`) still reads bright overcast blue-grey over dark navy waves.
4. **Rain streaks (`storm-webgpu-storm-light.webp`, `storm-webgpu-adrift.webp`):** Rain reads as sparse, very long diagonal white lines (some spanning 20–30% of screen height) with uniform brightness and no splash ripples hitting the water or cabin.
5. **Shoreline & rocks (`storm-webgpu-rocks-rain.webp`, `storm-webgpu-boarding.webp`):** The sandy beach slope is very smooth and flat with no wet-sand darkening and minimal surf/foam at the waterline beside the faceted rock spires.
6. **UI contrast & title cross-fade:**
   - World-space labels (`Ida / 300 m`, `The Teeth / 20 m`, `Skarv Light / 270 m`) and the compass bar lose contrast over bright clouds/horizon; adding a subtle pill or darker shadow will keep them legible.
   - In `test:external`'s `phone` title shot taken immediately on `ready`, a faint ghost `"Storm Rescue"` sat behind `Cast off` / `Settings` during the loading-to-title fade; by `800 ms` on `high` (`storm-webgpu-title.webp`), it is completely gone.
7. **Title hillside haze & dawn props (`storm-webgpu-title.webp`, `storm-webgpu-dawn.webp`):** A faint horizontal haze band crosses the pine treeline behind the village cottages on the title screen. At dawn, the distant tanker ship and left jetty pilings sit slightly detached in the bright backlight haze.
