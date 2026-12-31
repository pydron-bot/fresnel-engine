# The silver sedan under two nearby lamps

The town shares its distance-sorted road lights with the paint. At the pumps the sedan picks the closest two overhead fixtures in range. The car subtracts its current world origin before placing either light. Both objects stay allocated and go dark between stations. Only the exterior paint receives them. The recessed edges now use the dark bucket that already draws the gap floors. The showroom, other vehicles, street surfaces and glass keep their original lighting.

| View | Before | After |
| --- | --- | --- |
| Phone · town · front | ![Before](phone-town-front-before.jpg) | ![After](phone-town-front-after.jpg) |
| Phone · town · rear | ![Before](phone-town-rear-before.jpg) | ![After](phone-town-rear-after.jpg) |
| Phone · pumps · front | ![Before](phone-lot-front-before.jpg) | ![After](phone-lot-front-after.jpg) |
| Phone · pumps · rear | ![Before](phone-lot-rear-before.jpg) | ![After](phone-lot-rear-after.jpg) |
| High · town · front | ![Before](high-town-front-before.jpg) | ![After](high-town-front-after.jpg) |
| High · town · rear | ![Before](high-town-rear-before.jpg) | ![After](high-town-rear-after.jpg) |
| High · pumps · front | ![Before](high-lot-front-before.jpg) | ![After](high-lot-front-after.jpg) |
| High · pumps · rear | ![Before](high-lot-rear-before.jpg) | ![After](high-lot-rear-after.jpg) |

## Phone cost

Software WebGL 2, phone tier, 880 × 530 at scale 1. Each row gave the same whole-frame count before and after. The hero alone stayed at 109,168 triangles. The change adds two light evaluations on the paint, zero shadow maps and zero textures. No new pipelines appeared after warm-up in the sampled frames.

| Frame | Draws | Triangles | Mean update time for the pair |
| --- | ---: | ---: | ---: |
| Town front | 126 | 197,273 | 1.49 µs |
| Town rear | 128 | 213,703 | 0.58 µs |
| Pumps front | 140 | 231,981 | 5.94 µs |
| Pumps rear | 138 | 215,419 | 3.68 µs |

Times cover 10,000 consecutive calls per view to the JavaScript lamp update on the host CPU. They exclude the existing road search and shader cost. Phone GPU and battery cost still need a hardware run.

High on software WebGPU kept 125,874 hero triangles and zero pipeline growth. Both rear views kept the same whole-frame counts. Both front views measured three more draws and 360 more scene triangles in the second run. The captures reload the whole live scene each time. The geometry tests check the sedan by itself. Buckets and triangle counts stay equal on both tiers. These lights have no occlusion, and the nearest two can change abruptly as you drive.

## Reproduce

Run `npm test -- tests/nightSedanLamps.test.ts`. Then run `ROADMAP_SHOTS=$(mktemp -d) node examples/night-drive/light/lamps-check.mjs` from the repository root. Repeat with `--lot`, `--high` and `--high --lot`. The script adds comparison cameras only to its local Vite session. The baseline omits the new paint lighting and the dark edge option. Both runs time the same update for diagnostics.
