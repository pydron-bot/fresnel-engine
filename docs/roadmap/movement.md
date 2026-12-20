# Bay walking and jogging

[Start the movement demo](https://deeek.org/fresnel-engine/bay/index.html?stop=movement). Drag to orbit. Use **Replay** to repeat the sequence. Choose a travel mode to leave.

The [movement example](../../examples/bay/movement.ts) covers a straight, flat 15.2 m route in 10.5 seconds with the standard Bay rig. The actor starts at rest, walks at 1.2 m/s, jogs at 2.6 m/s and slows to a two-foot stop. Travel and speed scale with the rig's height.

A common clock controls distance, cadence and the blend between the Idle, Walk and Run clips. Each foot gets a series of positions along the route. While the foot bears weight, the ankle pivots about the heel or forefoot. During swing the foot clears the ground and advances to its next position. Two-bone inverse kinematics solves the thigh and shin rotations. This is a scripted movement example. It neither uses nor scores physical DMS recovery.

## Rendering and stride length

The camera tracks the route at constant height. The close-up character uses the existing skeleton, a shared vertex-color material and 17 mesh parts, with fewer triangles on Phone and Low. Two soft shadows follow the shoes. The physical rig has separate toes, while the visible shoe moves as one piece. Bay fits the rigid shoe to the flat surface by up to 3 cm without changing bones, motor targets or measured contacts.

Background pedestrians walk with a 1.2 m stride cycle. Playback rate scales with ground speed. The previous 1.6 m cycle drove the hips through about 13 cm of vertical travel at the reach limit. The shorter cycle stays below 4 cm. Game clips and game assets remain unchanged.

## Reuse the route

Create the movement once, after placing the rig under an unscaled group aligned with the route. Keep the group upright. The example owns the skeleton until `dispose()`. Stop any other animation mixer or physics pose writer before handing over control.

```ts
import { Vector3 } from 'three';
import { createMovement } from './movement';

const start = group.position.clone();
const forward = new Vector3(0, 0, 1).applyQuaternion(group.quaternion);
const motion = createMovement(rig, asset);

function frame(seconds: number) {
  motion.update(seconds);
  const state = motion.report();
  group.position.copy(start).addScaledVector(forward, state.distance);
  return state;
}
```

Pass the elapsed seconds since the preceding frame. Position the group from `start` on each update because `distance` is cumulative. Keep the final frame as long as desired and call `motion.dispose()` before replay or teardown. The example assumes level pavement and a clear route. It does not perform obstacle avoidance, terrain queries or dynamic balance.

Run `npm test -- tests/bayMovement.test.ts` to verify startup, stopping, stride placement, shoe clearance, knee continuity and frame-rate independence.
