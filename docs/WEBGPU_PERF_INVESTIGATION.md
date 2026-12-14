# WebGPU vs WebGL 2 on the high tier: investigation (not reproduced)

**Report under investigation.** An external test on a Quadro P1000 (Chrome 153, 1280×720) measured Curbside
`?tier=high` slower on WebGPU: the city at 43 fps vs 57 on WebGL 2, Low Key at 47 vs 60, and `?bench` at 41–43 vs
53–55. Phone and medium ran at about 60 fps on both.

**Result: on this machine the gap does not reproduce.** WebGPU is as fast as WebGL 2 or faster. No fix is on this
branch, because there is no measured gap to close. The branch adds the harness and the hook used below, so the test
can be rerun where the gap shows.

## Setup

hive1: Quadro P1000 (4 GB), NVIDIA 580.196.07, Linux 7.0, Chromium 153.0.8010.12 (Playwright 1.63's build), ANGLE
on Vulkan for WebGL 2 and Dawn/Vulkan for WebGPU. Chrome reports
`ANGLE (NVIDIA, Vulkan 1.4.312 (NVIDIA Quadro P1000))`. Engine 6.7.0. The viewport is 1280×720, **headed on a
virtual display (Xvfb)**. Headless Chrome crashes the GPU process on this driver (VA-API probe, exit 139), and in-process GPU
renders but does not present the WebGPU canvas. Chrome flags: `--use-angle=vulkan
--enable-features=Vulkan,VulkanFromANGLE --disable-features=Vaapi,VaapiVideoDecoder`.

## Measurements

`?bench` high tier, the engine's own report (average fps):

| scenario | WebGPU | WebGL 2 |
| --- | --- | --- |
| idle | 48.6 | 45.8 |
| drive | 51.9 | 51.4 |
| rain | 51.6 | 52.7 |
| night | 50.0 | 50.1 |
| combat | 48.9 | 49.2 |
| chase | 50.0 | 47.1 |

City spawn view, high tier, `scripts/gpu-perf.mjs` (6 s windows; settings switched off cumulatively, each after a
25 s settle; WebGL 2 settled in 5 s):

| step | WebGPU fps (p50 / p95 ms) | WebGL 2 fps (p50 / p95 ms) |
| --- | --- | --- |
| high, as shipped | 60.2 (16.3 / 32.1) | 53.4 (18.3 / 20.6) |
| AO off | 63.6 (15.1 / 22.1) | 47.6 (18.5 / 22.0) |
| + local tonemap off | 62.1 (15.6 / 31.3) | 48.1 (18.4 / 22.6) |
| + bloom, god rays, contact shadows off | 58.5 (16.6 / 32.3) | ≈48 (18.1 / 22.2) |
| + sun shadows off | 74.6 (13.2 / 15.1) | 61.7 (14.2 / 28.8) |
| + AA off | 74.9 (13.1 / 15.2) | 64.8 (13.9 / 17.0) |

(Draws per frame 258 → 204; 0.87–0.88 M triangles.)

## What this says

- **Same frame budget on both backends here.** The post chain (GTAO, bilateral-grid local tonemap, bloom, god rays,
  contact shadows, SMAA) costs about the same on both, and it is not what limits the frame. Variation between runs is
  ±3 fps.
- **The sun shadow pass is the largest single cost on both** (+12–14 fps with it off): about 0.88 M triangles drawn
  again into the shadow map. A real lever, but turning it down would lower high-tier quality. Not done; options
  include a lower shadow-caster distance or cascaded update rates.
- **WebGPU frame pacing is bimodal.** On WebGPU, p95 is about 32 ms at p50 16 ms, so a share of frames take two vsync
  intervals; WebGL 2 is tighter (p95 ≈ 21 ms). With the shadow pass off, WebGPU's p95 drops to 15 ms. If the external
  test counted frames on a 60 Hz display, this pacing alone could give roughly the reported fps on WebGPU. That is
  the first thing to check where it reproduces.
- **After a settings change, WebGPU stalls for a long time.** `GamePipeline.set` on a chain key (AO, tone mapping,
  shadows …) rebuilds the post chain. On WebGPU the next ~5–20 s ran at about 1 fps with 3–8 s frames, while WebGL 2
  settled in under 5 s. In play the tiers are prewarmed and settings change from menus, so this is not the steady
  state the report describes. A runtime quality switch (`QualityManager` adapting tiers) would show it, though; worth
  its own look (compile the new chain through `prewarm`'s async path before swapping it in).

## What was not measured

- **A real display.** Under Xvfb the browser's compositor has no GPU display to present to, which may hide a
  presentation-path difference: swap-chain format, copies, how vsync is paced. The external number may come from
  exactly that. Rerun `scripts/gpu-perf.mjs` (headed, on the real display) where the gap shows.
- **Per-pass GPU time.** WebGPU timestamp queries resolved to implausibly low totals here (≈2 ms a frame; Chrome
  quantises and may drop timestamps without `--enable-webgpu-developer-features`), and the ids carry no pass names,
  so per-pass times are not reported. Chrome's performance panel was not used. A CPU profile of draw submission and
  bind-group churn was not taken, because the backends were not different enough here to explain.
- **Low Key**, MSAA and render-target formats were not looked at separately.

## Tools added

- `?fresneldev` (`GamePipeline`): puts the pipeline on `globalThis.__fresnelPipeline` for automation.
- `scripts/gpu-perf.mjs`: real-GPU frame-time windows with optional settings toggles (usage in its header).
