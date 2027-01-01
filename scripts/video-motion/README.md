# Video Motion (`scripts/video-motion/`)

Converts 33-point MediaPipe Pose landmark JSON (`{ fps, size, frames: [{ picture, meters }] }`) into compact `fresnel-motion-v1` JSON files on the standard humanoid rig (`src/assets/humanoid/rig.ts`).

Raw video clips never belong in `main`, release branches, or published builds — keep clips outside the repository and commit only the finished compact motion JSON and still proof sheets.

## Usage (`sit`)

```bash
npx vite-node scripts/video-motion/build-sit.ts <pose.json> <out-motion.json> --seat=0.45
```

Flags:
- `--seat=<meters>`: adapts the seated hip center to any chair/sofa height (default `0.45`, matching `seatHeight + 0.08 * dims.h`).
- `--debug=<overlay.json>`: optional per-frame raw/cleaned/solved coordinates for red-over-blue overlay checks.

## What `convertSitMotion` cleans
- Visibility-weighted gap bridging + zero-phase One Euro filtering (`minCutoff=1.5`, `beta=0.05`).
- Automatic monocular depth de-lean from standing frames (`deLeanDeg`).
- Fixed bone lengths via `AnimLimb` 2-bone IK (`boneLengthErrorMm = 0`).
- Both feet locked flat to `y = dims.ankle` (`farFootBelowFloorMm = 0`; deadzoned seated shifts preserved).
- Palms reach cleanly onto the solved thighs just behind the knees during sit-down, seated rest, and push-up.
- Compact 4-decimal JSON rounding (`86 KB` for `Sit down`, `Seated`, `Stand up`).
- First and last `0.25 s` blend smoothly to our straight-legged rest standing pose (zero bent-knee dip entering/leaving idle, `maxFootSlideStandingCm = 0`).

## Usage (`car` and `apple`)

```bash
# car: cuts false start (frames 48..192), mirrors RHD -> LHD, starts outside Curbside sedan door sill
# (x = +0.90 m, sill at +0.55 m, roof rail at 1.415 m per coachwork.ts:15), holds steady final 1.5 s driving pose
npx vite-node scripts/video-motion/build-action.ts car <car.json> <out-motion.json> --seat=0.50

# apple: side shot only (frames 71..143 inclusive — never mix shots)
# optional --target=x,y,z --squat=0..1 leads the picking arm smoothly in/out within 0.2 s
npx vite-node scripts/video-motion/build-action.ts apple <apple.json> <out-motion.json> --target=-0.18,0.14,0.34
npx vite-node scripts/video-motion/build-action.ts apple <apple.json> <out-wall-motion.json> --target=-0.18,0.80,0.38 --squat=0.35
```
