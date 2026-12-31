# Curbside model delivery

The [inventory](model-inventory.md) starts with all 19 opening models. I tested the ten with over 10,000 bytes of potential gzip savings from rounding. Their archive stays ordinary glTF. No new decoder or extra request is needed. The authored GLBs and development server keep full precision. Both production builds pair an approved source digest with its measured output digest. A changed model falls back to source until it passes again.

Each row compares four uncached, alternating downloads per variant with a fresh Three.js parse, in Chromium at 390 × 844, 4× CPU slowdown, 10 Mbit/s and 45 ms latency. The parse column is included in total time. Median milliseconds are for this desktop simulation, with each file loaded separately. Parallel game startup will differ.

Each source and candidate is rendered to 512 × 512 in software WebGL 2 and WebGPU, once from a distance and once on the largest mesh. The vehicle view selects the RV because all 25 bodies share one origin. This checks geometry, materials and skinning at rest, without game lighting or animation. Tests reject changed names, transforms, skin weights, indices and clip summaries. The pixel column is the worst fraction with any RGB channel more than 12 levels apart. The acceptance limits are 0.5%, mean error 0.2/255, coordinate difference 0.5 mm and a shorter combined time.

| Model | Gzip bytes saved | Total ms before → after | Parse ms before → after | Max change, mm | Pixels | Choice |
|---|---:|---:|---:|---:|---:|---|
| curbside/coachwork.glb | 87628 | 478.5 → 375.2 | 117.0 → 87.2 | 0.122 | 0.368% | Round |
| curbside/cop.glb | 18808 | 149.6 → 127.6 | 22.2 → 16.5 | 0.015 | 0.014% | Round |
| curbside/landmarks.glb | 11164 | 83.4 → 75.3 | 3.4 → 2.9 | 0.241 | 0.439% | Round |
| curbside/ped_coat.glb | 30494 | 183.3 → 151.5 | 27.4 → 20.4 | 0.015 | 0.024% | Round |
| curbside/ped_slim.glb | 33022 | 180.8 → 147.2 | 24.7 → 18.2 | 0.015 | 0.031% | Round |
| curbside/ped_stocky.glb | 27858 | 179.5 → 148.1 | 24.5 → 17.8 | 0.015 | 0.014% | Round |
| curbside/player_f.glb | 28318 | 178.8 → 148.1 | 24.9 → 17.8 | 0.015 | 0.026% | Round |
| curbside/player.glb | 28705 | 176.6 → 144.9 | 23.9 → 16.8 | 0.015 | 0.035% | Round |
| curbside/props.glb | 24561 | 264.8 → 216.3 | 98.4 → 72.7 | 0.477 | 0.060% | Round |
| curbside/street_furniture.glb | 57452 | 197.0 → 150.6 | 3.0 → 3.5 | 0.031 | 0.018% | Round |

Reproduce in order. The final command regenerates this report and the proposed fingerprint list. Review both diffs before accepting any new assets.

```sh
node scripts/assets/inventory.mjs
node scripts/assets/measure.mjs
node scripts/assets/decide.mjs
```
