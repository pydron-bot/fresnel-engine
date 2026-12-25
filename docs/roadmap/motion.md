# Motion & IK (Tracks 08 & 11)

Developer notes for `src/experimental/locomotion.ts` and `src/experimental/motion.ts`.

## Authored contact markers & smooth blend transitions

```ts
import { Object3D } from 'three';
import { locomotion } from 'fresnel-engine/experimental';

const root = new Object3D();
const ctrl = locomotion(root, [walkClip, runClip], [1, 3], {
  blendDuration: 0.2,
  markerPolicy: 'dominant', // or 'all'
  markers: [
    [
      { phase: 0.25, event: 'left-heel' },
      { phase: 0.75, event: 'right-heel' },
    ],
    [
      { phase: 0.2, event: 'left-strike' },
      { phase: 0.65, event: 'right-strike' },
    ],
  ],
});

const events = ctrl.step(2.4, 1 / 60);
const weights = ctrl.weights(); // normalized, sums to 1
const phase = ctrl.phase();     // [0, 1)
ctrl.dispose();
```

- All existing 3-argument calls (`locomotion(root, clips, speeds)`) retain their exact default behavior (`'left'` at `0.5`, `'right'` at `1.0`, immediate weight switching).
- Marker `phase` values must be finite and in `(0, 1]`. Use `1` rather than `0` for wrap-boundary contacts to avoid double-firing.
- `blendDuration` is an exponential time constant in seconds (`alpha = 1 - exp(-dt / blendDuration)`), making transitions frame-rate independent across 30/60/120 Hz. `0` snaps immediately.
- `markerPolicy: 'dominant'` (default) emits markers only from the highest-weight clip during transitions (lowest index breaks ties). `'all'` emits from every clip with weight `> 0`.

## Stable pole & constrained orientation for foot or hand targets

```ts
import { Quaternion, Vector3 } from 'three';
import { LimbLock } from 'fresnel-engine/experimental';

const handLock = new LimbLock();
const pose = handLock.sample(
  'animation', // pass 'physics' to relinquish ownership immediately
  true,
  shoulderWorld,
  handTargetWorld,
  elbowPoleWorld,
  upperArmLen,
  forearmLen,
  {
    followTarget: true, // false (default) anchors planted feet on first lock frame
    targetOrientation: desiredHandQuat,
    restOrientation: neutralHandQuat,
    maxAngleRad: Math.PI / 4,
  },
);
```

- Pure helpers exported from `src/experimental/motion.ts`:
  - `smoothBlendWeights(current, target, dt, blendDuration)`
  - `stabilizePole(root, target, pole, previousBend?)`
  - `constrainOrientation(target, rest, maxAngleRad)`
  - `solveTwoBoneConstrained(root, target, pole, upperLength, lowerLength, options?)`
- `FootLock` preserves its original signature and return shape (`{ joint, end } | null`) and delegates pole stabilization to `stabilizePole`.
- Passing `owner: 'physics'` or `active: false` clears cached anchor and bend state and returns `null` immediately so animation and physics never write the same joint.

## Limitations

- For whole characters use [`Animator`](animation.md). These are the small pieces, for a machine with two clips or a limb of your own.

- `locomotion` owns a dedicated `AnimationMixer` on `root` and operates on a 1D speed axis only (no 2D directional blend trees or layer masks yet).
- Contact markers are authored per clip against a shared normalized cycle phase; extreme speed jumps that skip more than 1024 marker crossings in a single `step` throw `RangeError`.
- `constrainOrientation` applies a symmetric cone clamp around `restOrientation` (no asymmetric swing/twist limits).
- `solveTwoBoneConstrained` and `LimbLock` are pure world-space pose solves; they do not write back into live rig bones or `AnimationMixer` tracks.
- `blendWeights` and `solveTwoBone` remain single-precision floating-point; compare results with explicit tolerances rather than bit equality.
