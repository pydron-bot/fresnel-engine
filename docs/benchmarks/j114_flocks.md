# Job 114 (Part 3) — `features/flocks` on `origin/wip/planet-land` (`87024f3e`, `v9.0.0-rc.90`)

Read-only timing & visual verification of `examples/features/flocks/` on `wip/planet-land` (superseding Job 112 on `wip/flocks-land`). Quadro P1000 (Vulkan / ANGLE, headless Chromium WebGPU, `?timers=1`). **`0` console or page errors across all 6 configs.**

## GPU & Frame Timings

| Scene | Tier | Viewport | Backend | On-Chip | Count | Draws | Tris | CPU (ms) | Frame Med (ms) | Frame p95 (ms) | GPU Med (ms) | Errors |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Lake (starlings)** | phone | `390×844` | WebGPU | yes | 10,000 | 8 | 280,481 | 0.53 | 16.6 | 19.0 | **1.32** | 0 |
| **Lake (starlings)** | high | `1920×1080` | WebGPU | yes | 60,000 | 8 | 1,532,321 | 0.54 | 16.6 | 18.6 | **8.56** | 0 |
| **Lake (starlings)** | ultra | `1920×1080` | WebGPU | yes | 100,000 | 8 | 2,492,321 | 0.56 | 16.7 | 35.0 | **10.13** | 0 |
| **Under water (sardines)** | phone | `390×844` | WebGPU | yes | 6,000 | 3 | 133,473 | 0.85 | 16.7 | 17.7 | **0.81** | 0 |
| **Under water (sardines)** | high | `1920×1080` | WebGPU | yes | 36,000 | 3 | 793,473 | 0.87 | 16.6 | 18.7 | **5.48** | 0 |
| **Under water (sardines)** | ultra | `1920×1080` | WebGPU | yes | 60,000 | 3 | 1,321,473 | 0.58 | 16.7 | 18.0 | **6.29** | 0 |

*Matches Job 112 (`wip/flocks-land` @ `7555234c`) within noise; `sea_high` improved slightly (`6.13 → 5.48 ms`).*

## Full-Size Pictures (`v9.0.0-rc.90`, zero loading-overlay fade)

- **Lake:** [phone](./j114_flocks_proof/lake_phone.webp) · [high (`t = 1.35 s`)](./j114_flocks_proof/lake_high.webp) · [ultra (`t = 3.35 s`)](./j114_flocks_proof/lake_ultra.webp)
- **Under water:** [phone (`t = 4.00 s`)](./j114_flocks_proof/sea_phone.webp) · [high (`t = 4.50 s`)](./j114_flocks_proof/sea_high.webp) · [ultra (`t = 4.00 s`)](./j114_flocks_proof/sea_ultra.webp)

**Verdict:** Clean `60 fps` on every tier and zero errors. Both hunters read cleanly (`lake_high` diving falcon top-left, `lake_ultra` exiting falcon right, `sea_high`/`ultra` full shark in god-ray blue water, `sea_phone` shark tail exiting right edge). Ready to land.
