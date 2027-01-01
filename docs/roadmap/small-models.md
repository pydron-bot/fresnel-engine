# Curbside model delivery

See the [texture measurements](texture-slots.md) for the separate PNG and KTX2 checks on Three r188.

The [inventory](model-inventory.md) starts with all 19 opening models. I tested the ten with over 10,000 bytes of potential gzip savings from rounding. Their archive stays ordinary glTF. No new decoder or extra request is needed. The authored GLBs and development server keep full precision. Both production builds pair an approved source digest with its measured output digest. A changed model falls back to source until it passes again.

Each row compares four uncached, alternating downloads per variant with a fresh Three.js parse, in Chromium at 390 × 844, 4× CPU slowdown, 10 Mbit/s and 45 ms latency. The parse column is included in total time. Median milliseconds are for this desktop simulation, with each file loaded separately. Parallel game startup will differ.

Each source and candidate is rendered to 512 × 512 in software WebGL 2 and WebGPU, once from a distance and once on the largest mesh. The vehicle view selects the RV because all 25 bodies share one origin. This checks geometry, materials and skinning at rest, without game lighting or animation. Tests reject changed names, transforms, skin weights, indices and clip summaries. The pixel column is the worst fraction with any RGB channel more than 12 levels apart. The acceptance limits are 0.5%, mean error 0.2/255, coordinate difference 0.5 mm and a shorter combined time.

The game check runs the proposed set together. Day and night in all seven Phone towns, plus five High views each of City and Northridge, on both software backends. A single failed picture stops publication. The Towns column counts pictures for the whole set, including any models kept at source precision. It does not imply each object is visible in every view.

| Model | Gzip bytes saved | Total ms before → after | Parse ms before → after | Max change, mm | Pixels | Choice | Towns |
|---|---:|---:|---:|---:|---:|---|---:|
| curbside/coachwork.glb | 73616 | 516.8 → 424.5 | 144.7 → 106.0 | 0.000 | 0.000% | Keep positions | 48/48 |
| curbside/cop.glb | 18808 | 166.1 → 137.5 | 28.6 → 21.1 | 0.015 | 0.014% | Round | 48/48 |
| curbside/landmarks.glb | 11164 | 92.4 → 79.5 | 5.8 → 3.1 | 0.241 | 0.439% | Round | 48/48 |
| curbside/ped_coat.glb | 30494 | 193.9 → 155.4 | 32.2 → 21.0 | 0.015 | 0.024% | Round | 48/48 |
| curbside/ped_slim.glb | 33022 | 186.4 → 154.8 | 28.8 → 20.5 | 0.015 | 0.031% | Round | 48/48 |
| curbside/ped_stocky.glb | 27858 | 190.6 → 160.8 | 31.5 → 19.4 | 0.015 | 0.014% | Round | 48/48 |
| curbside/player_f.glb | 28318 | 189.7 → 161.7 | 31.5 → 22.3 | 0.015 | 0.026% | Round | 48/48 |
| curbside/player.glb | 28705 | 183.2 → 155.5 | 28.1 → 22.8 | 0.015 | 0.035% | Round | 48/48 |
| curbside/props.glb | 20948 | 281.1 → 246.8 | 109.4 → 86.3 | 0.000 | 0.000% | Keep positions | 48/48 |
| curbside/street_furniture.glb | 44484 | 205.2 → 169.1 | 4.4 → 4.7 | 0.000 | 0.000% | Keep positions | 48/48 |

The selected set saves 317417 gzip bytes. Keep positions preserves every POSITION accessor and its bounds. Normals and texture coordinates can still be rounded. Rounding positions changed the City High street even with the original file layout. Preserving normals alone did not fix it. Keeping the three named models’ positions did.

City High, first WebGPU view. Compare the windows at the far left and the end of the street. Each strip shows the reference, the trial and the difference. These are diagnostic captures, separate from the all-town run.

![Earlier rounding lost the windows](small-models/before.png)
![Windows restored with exact positions](small-models/after.png)

On Linux check that system-ui resolves to DejaVu Sans before comparing the shop lettering in Northridge. A different font failed the original and smaller models alike. Keep the reference images and limits unchanged.

Reproduce in order. The final command regenerates this report and the proposed fingerprint list. Review both diffs before accepting any new assets.

```sh
node scripts/assets/inventory.mjs
node scripts/assets/measure.mjs
npm run build:demo
node scripts/assets/decide.mjs
```

The last command runs npm run test:visual -- --only=curbside in shards against a private copy of dist-demo. After an interruption add --resume to the last command to reuse completed shards with the same site, asset scripts, visual scripts and reference pictures.
