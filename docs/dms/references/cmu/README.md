# Curated CMU Motion Capture BVH Reference Clips

Real human motion-capture `.bvh` clips from the **Carnegie Mellon University (CMU) Graphics Lab Motion Capture Database** (cgspeed / MotionBuilder-friendly BVH conversions via [una-dinosauria/cmu-mocap](https://github.com/una-dinosauria/cmu-mocap)).

Every clip in this folder is verified by `tests/bvhRetarget.test.ts` to map all **21 bodies / 20 joints** (`clip.missing === []`) in `src/physics/bvhRetarget.ts`.

| File | CMU Subject / Trial | Motion | Use in DMS |
|---|---|---|---|
| `cmu-02_01-walk.bvh` | Subject 02, Trial 01 | Natural walk | Studio A/B Compare, `dmsWalkPolicy` neural walk reference |
| `cmu-02_02-walk.bvh` | Subject 02, Trial 02 | Walk (variant) | Studio A/B Compare, gait variation |
| `cmu-02_03-run.bvh` | Subject 02, Trial 03 | Jog / run | Studio A/B Compare, dynamic stride reference |
| `cmu-02_04-jump-balance.bvh` | Subject 02, Trial 04 | Jump & balance landing | Studio A/B Compare, `dms:train --bvh` |
| `cmu-07_01-walk.bvh` | Subject 07, Trial 01 | Steady walk | Studio A/B Compare, steady gait reference |
| `cmu-08_01-walk.bvh` | Subject 08, Trial 01 | Walk | Studio A/B Compare, gait variation |
| `cmu-09_01-run.bvh` | Subject 09, Trial 01 | Run | Studio A/B Compare, sprint stride reference |
| `cmu-11_01-kick.bvh` | Subject 11, Trial 01 | Soccer kick | Studio A/B Compare, dynamic single-leg balance |
| `cmu-16_01-jump.bvh` | Subject 16, Trial 01 | Jump | Studio A/B Compare, takeoff / landing reference |
| `cmu-16_15-walk.bvh` | Subject 16, Trial 15 | Walk | Studio A/B Compare, longer walk sequence |
| `cmu-35_01-walk.bvh` | Subject 35, Trial 01 | Walk | Studio A/B Compare, walk reference |
| `cmu-49_04-balance.bvh` | Subject 49, Trial 04 | Standing balance / recovery | Studio A/B Compare, `dms:train --bvh` |
| `cmu-76_01-punch.bvh` | Subject 76, Trial 01 | Walk backward & punch | Studio A/B Compare, combat reaction reference |
| `cmu-127_03-run.bvh` | Subject 127, Trial 03 | Run | Studio A/B Compare, run reference |

## Attribution & License

> The data used in this project was obtained from `mocap.cs.cmu.edu`. The database was created with funding from NSF EIA-0196217.

Per the CMU Graphics Lab Motion Capture Database terms, the data is free for all uses including commercial applications, provided the raw data is not resold as a standalone dataset.
