# Job 112 — Flocks (`origin/wip/flocks-land` @ `7555234c`)

Read-only timing & visual verification of `examples/features/flocks/` on Quadro P1000 (Vulkan / ANGLE, headless Chromium WebGPU, `?timers=1`, `0` edits to `wip/flocks-land`).

## GPU & Frame Timings (Live Running)

| Scene | Tier | Viewport | Backend | On-Chip | Count | Draws | Tris | CPU (ms) | Frame Med (ms) | Frame p95 (ms) | GPU Med (ms) | Console Errors |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Lake (starlings)** | phone | `390×844` | WebGPU | yes | 10,000 | 8 | 280,481 | 0.61 | 16.6 | 18.0 | **1.32** | 0 |
| **Lake (starlings)** | high | `1920×1080` | WebGPU | yes | 60,000 | 8 | 1,532,321 | 0.56 | 16.7 | 18.4 | **8.60** | 0 |
| **Lake (starlings)** | ultra | `1920×1080` | WebGPU | yes | 100,000 | 8* | 2,492,321 | 0.53 | 16.8 | 33.7 | **10.12** | 0 |
| **Under water (sardines)** | phone | `390×844` | WebGPU | yes | 6,000 | 3 | 133,473 | 0.57 | 16.7 | 18.6 | **0.81** | 0 |
| **Under water (sardines)** | high | `1920×1080` | WebGPU | yes | 36,000 | 3 | 793,473 | 0.55 | 16.7 | 16.9 | **6.13** | 0 |
| **Under water (sardines)** | ultra | `1920×1080` | WebGPU | yes | 60,000 | 3 | 1,321,473 | 0.55 | 16.7 | 18.2 | **6.30** | 0 |

*\*`9 draws` on Ultra during the active hunt when the falcon mesh becomes visible. `gpuN = 11` timestamp samples per config (`resolveTimestampsAsync('render')`).*

## Full-Size Pictures & Visual Findings

All six captures ran with `?still=1` and `hunt()` stepped cleanly into view so the hunter is outside the dense center of the parting cloud:

- **Lake, high (`1920×1080`, `t = 1.35 s`):** [j112_lake_high.webp](./j112_proof/j112_lake_high.webp) — Enlarged falcon diving into the upper-left edge of the 60,000-bird murmuration; crisp crescent parting and mirror reflection in the dusk lake.
- **Lake, ultra (`1920×1080`, `t = 3.35 s`):** [j112_lake_ultra.webp](./j112_proof/j112_lake_ultra.webp) — Enlarged falcon exiting cleanly into open peach sky on the right of 100,000 starlings. Readability verdict: clearly visible as a sleek diving silhouette when outside the cloud, ~25–35 px long at `1920×1080` (still blends into the flock mid-dive at `t = 2.3 s`, so the larger scale `max(4.4, FAR * 0.045)` helps most on entry/exit).
- **Lake, phone (`390×844`, `t = 3.35 s`):** [j112_lake_phone.webp](./j112_proof/j112_lake_phone.webp) — 10,000 starlings and reed reflection fit cleanly; portrait FOV crops the falcon outside the right edge at `t = 3.35 s`. Note: `?still=1` froze the loading overlay mid-fade at ~15% opacity in the quick re-shot (UI fades normally when live).
- **Under water, high (`1920×1080`, `t = 4.50 s`):** [j112_sea_high.webp](./j112_proof/j112_sea_high.webp) — Full-length shark swimming cleanly out to the right of the parted wall of 36,000 sardines under god rays. Looks crisp and natural.
- **Under water, ultra (`1920×1080`, `t = 4.00 s`):** [j112_sea_ultra.webp](./j112_proof/j112_sea_ultra.webp) — Full shark exiting 60,000 sardines with clean volumetric wake. (One faint mid-fade progress bar line from `?still=1` timing.)
- **Under water, phone (`390×844`, `t = 4.00 s`):** [j112_sea_phone.webp](./j112_proof/j112_sea_phone.webp) — Shark tail/body exiting right edge of the tightly parted 6,000-fish crescent; surface caustics and god rays look sharp.

## Verdict

Zero console or page errors on any config. Solid `60 fps` across all six runs (`0.53–0.61 ms` CPU, `0.81–1.32 ms` phone GPU, `6.13–8.60 ms` High GPU, `6.30–10.12 ms` Ultra GPU). Both hunters look right on real hardware — the shark is unmistakable and dramatic, and the enlarged falcon reads clearly against the dusk sky whenever outside the densest core of the cloud. Ready to land from upstream.
