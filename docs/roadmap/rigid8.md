# Rigid fragments in Fresnel 8.5

## Try the pier

Open [Fresnel Bay](https://deeek.org/fresnel-engine/bay/index.html), choose **Walk** and approach the striped gate. Choose **Break gate**. All five boards detach, split into six coloured pieces each and leave a clear walking route. Watch the corners strike the deck as the pieces tumble. Stay beside the opening and use the kick control to scatter the pieces again. It works even after the three-second fade. Walk through to check that the route stays open.

The [pier](../../examples/bay/gate.ts) separates two jobs. A single `BreakablePanel.commit` removes the five structural colliders and updates navigation. A local `RigidFragments` simulation tracks the 30 loose boxes. The room shares the open gate. Individual fragment motion stays on each device. The fade pauses the hidden pieces at their last pose, and another kick wakes the same bodies. No new structural colliders appear.

## Add a tumbling board

```ts
import { RigidFragments } from 'fresnel-engine/experimental';

const debris = new RigidFragments(30, 0);
const id = debris.add({
  position: [0, 1, 0],
  size: [0.58, 0.27, 0.18],
  mass: 1,
});
debris.impulse(id, [0.5, 2, -1], [0.14, 0, 0]);

function update(dtSeconds: number) {
  debris.step(dtSeconds);
  const board = debris.bodies[id];
  // Copy board.position and board.rotation to a mesh or instance matrix.
  return { moving: debris.awake, asleep: board.asleep };
}
```

Pass full box dimensions in metres, mass in kilograms and optional initial `velocity` in m/s and `spin` in rad/s. Y points up. `impulse` takes a world-space momentum change in N·s, followed by a world-axis offset from the centre of mass in metres. Omit the offset for a direct push. The state vectors and quaternion in `bodies` are live and owned by the solver. Copy them when retaining a snapshot. `clear()` invalidates all indices.

The second constructor argument is a floor height or a function `(x, z) => height`. A callback samples below each box centre, treating the surface as horizontal across that box. Bay uses the quay, the deck and a low plane at sea level. Water buoyancy, side walls and player collisions are outside this model.

The third argument is gravity in m/s² (9.81 if left out, at most 25). Use it where cars and props fall faster than on Earth, so that the debris falls with them.

## Cost and limits

- Capacity is 1–64 bodies. Each side must be 0.04–10 m and mass must be 0.01–1,000 kg. The solver caps speed at 50 m/s and spin at 100 rad/s.
- `step` takes elapsed seconds and advances at 120 Hz, with up to eight ticks per call. Excess stall time is dropped. The solver skips work when all bodies sleep.
- Three contact passes use sphere rejection, the 15 separating axes of oriented boxes, one approximate contact per overlapping pair and corner contacts against the floor. Contact impulses include inverse inertia, restitution and friction. A board sleeps after 40 consecutive supported ticks below the motion thresholds.
- Pair testing grows quadratically. Keep the pool small. This discrete model can miss very fast impacts or wobble in tall stacks. It is intended for short-lived debris. Use structural colliders for authoritative gameplay.

Run `npm test -- tests/rigidFragments.test.ts tests/bayGate.test.ts` to check impulse response, floor clearance, momentum exchange, sleep and wake, frame-rate consistency, capacity and pier behaviour.
