# Job 347 — Exiting a Low Car & Boarding a High Van (`feat/video-motion-2`)

Zero changes in `examples/curbside-city/`.

## Tool Availability Note (Honest Status)
Per `NOTES.md` (`2026-12-31`), this host has **no generative-video tool** (no Veo / Gemini video endpoint), **no `ffmpeg` binary**, and **no `cv2` / `mediapipe` / `PIL` / `numpy` Python packages**. Therefore:
- These two motions are authored procedurally from biomechanical keyframes using `scripts/motion/board-from-clip.ts`'s exact `HumanoidPoser` + `solveTwoBone` + monotonic cubic spline pattern (`HUMANOID_BONES`, `humanoidDims`).
- No real-world or AI-generated video clip was faked or represented as footage.
- The two side-by-side H.264 `.mp4` films (no sound, `24 fps`, `960×480`, `37` frames) were rendered with **Blender 5.2.3 LTS** (`BLENDER_WORKBENCH`, H.264 MPEG4): **left** = procedural reference skeleton; **right** = plain-clothes articulated neutral adult beside the open cabin (no doors hiding the legs, no faces, no brands).
- When the owner provides recorded/generated clips (as in `wip/motion-clips`), the same scripts and JSON schema can replace the keyframe tracks directly.

## Motions Built & Measured
| Script & Output | Cabin Geometry | Duration (`24 fps`) | Planted Shoe Slide | Crown Under Roof Rail | Leg / Arm Short |
|---|---|---:|---:|---:|---:|
| `scripts/motion/exit-low-car.ts` → `docs/proof/j347/exitLowCar.json` | Sedan `seat=0.54 m`, `rail=1.42 m`, `side=0.528 m` | `1.50 s` (`37` poses) | **`0.00 mm/frame`** | `1.314 m` (`+10.6 cm` headroom) | `0.000 m` / `0.047 m` |
| `exitLowCar.json` (`low` variant) | Low car `seat=0.36 m`, `rail=1.24 m`, `side=0.528 m` | `1.50 s` (`37` poses) | **`0.00 mm/frame`** | `1.134 m` (`+10.6 cm` headroom) | `0.000 m` / `0.047 m` |
| `scripts/motion/board-van.ts` → `docs/proof/j347/boardVan.json` | Van `seat=0.85 m`, `step=0.42 m`, `floor=0.58 m`, `grab=[0.54, 1.32, 0.28]`, `rail=1.92 m` | `1.50 s` (`37` poses) | **`0.00 mm/frame`** (street, step & cab floor) | `1.766 m` (`+15.4 cm` headroom) | `0.038 m` / `0.017 m` |

## Proof Media (`docs/proof/j347/`)
- `exit_low_car_side_by_side.mp4` (`H.264`, no audio) + `j347_exit_low_car.jpg` (`3×2` keyframe sheet showing `LOW = 0.36 m` sports-car exit).
- `board_van_side_by_side.mp4` (`H.264`, no audio) + `j347_board_van.jpg` (`3×2` keyframe sheet showing step-up + grab-handle hoist onto `0.85 m` seat).
- `exitLowCar.json`, `boardVan.json`.

## Verification
- `tests/videoMotionTwo.test.ts`: `2/2` PASS (duration `1.50 s`, `37` poses, `maxStandingSlideMm <= 1.0`, `maxCrownUnderRailM < roofRail`, seated hip height `0.81 m` on `0.85 m` van cushion).
- Zero edits to `examples/curbside-city/`.
