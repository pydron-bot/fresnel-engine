# Job 107 — Timings (`wip/streets` Wet City Night; `wip/wow-*` Status)

Measured read-only on Quadro P1000 (Vulkan / ANGLE), headless Chromium WebGPU (`?gputime=1`). No target branches were modified.

## `wip/streets` @ `c40aeabe` — Wet City at Night (`?map=city&hour=22&rain=1&wetSsr=1`)

*Note: first check used `rain=0.9`, which did not activate Curbside's `urlParams.get('rain') === '1'` wet road finish; the table and pictures below are from the `rain=1&wetSsr=1` run with full neon/headlight wet SSR reflections and rain streaks active.*

| Tier | Resolution | GPU Med (ms) | GPU p95 (ms) | Frame Med (ms) | Draws | Tris | Console Errors |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `phone` | `390×844` | **3.05** | 3.42 | 16.7 | 97 | 162,795 | 0 |
| `low` | `1280×720` | **7.97** | 8.16 | 16.7 | 160 | 570,511 | 0 |
| `medium` | `1280×720` | **11.15** | 11.23 | 16.7 | 180 | 640,464 | 0 |
| `high` | `1920×1080` | **28.85** | 29.55 | 33.3 | 345 | 1,391,660 | 0 |
| `ultra` | `1920×1080` | **27.66** | 28.37 | 33.3 | 360 | 1,423,633 | 0 |

### Live Tier Transition (`phone → ultra → phone`, `1280×720`, WebGPU)

| Step | GPU Med (ms) | GPU p95 (ms) | Frame Med (ms) | Draws | Tris | Errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `phone` (initial) | 8.50 | 10.07 | 16.7 | 106 | 182,848 | 0 |
| `ultra` | 12.87 | 13.43 | 33.3 | 359 | 1,163,979 | 0 |
| `phone` (returned) | 7.10 | 7.54 | 16.7 | 110 | 199,529 | 0 |

Zero console or page errors across all 5 tiers and both live tier switches.

### Proof Images (`wip/streets` Wet City Night)

- [phone `390×844`](./j107_proof/j107_streets_phone.webp)
- [high `1920×1080`](./j107_proof/j107_streets_high.webp)
- [ultra `1920×1080`](./j107_proof/j107_streets_ultra.webp)

Visually, neon signage (`LUNA`), headlights, tail lights, and shop windows reflect crisply across the rain-slicked asphalt and crosswalks with rain streaks, puddle ripples, and umbrellas active.

## `wip/wow-*` Readiness Status

None of the three `wip/wow-*` branches say `"ready to measure"` in their latest commit yet (left untouched; will be measured automatically once marked ready):

- `origin/wip/wow-splats` @ `44a4e49b` — *"Scans page: a graphics device lost while a scan is put up no longer leaves two jobs at work and a raw error text"*
- `origin/wip/wow-planet` @ `8034f8fd` — *"Planet: the ice shelf by day"*
- `origin/wip/wow-fur` @ `3f249f91` — *"Fur: white coats keep their detail against the light; a phone comes no closer than its layers bear; the guide's counts"*
