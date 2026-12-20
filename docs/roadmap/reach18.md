# Reach a moving target over a walk cycle

[Try the call station in Fresnel Bay](https://deeek.org/fresnel-engine/bay/index.html?stop=reach). The operator rounds the bend and looks at the amber lamp before the right arm leaves its walking swing. The button lights green as the fingertip depresses it. Watch the shoes while the operator reaches for the next button. The feet stay planted throughout the press and release.

The automatic sequence starts in the middle, then goes high and low. Select a height to repeat a particular reach. Selecting during a press queues the change until the hand clears the panel. Replay starts a fresh automatic sequence.

## Add a contact layer

[The reusable layer](../../src/kits/characters/reach.ts) works with a unit-scale Fresnel humanoid. Sample the base animation between `restore` and `apply`. This preserves the base pose even when a clip has ended or the mixer skips an unchanged track. Supply a world-space target and a unit quaternion for the desired hand orientation.

```ts
import { Quaternion, Vector3 } from 'three';
import { buildHumanoidRig, humanoidDims } from 'fresnel-engine/characters';
import { createReachLayer } from 'fresnel-engine/characters';

const rig = buildHumanoidRig(humanoidDims());
const reach = createReachLayer(rig, 'R', { x: 0.029, y: -0.168, z: 0.014 });
const target = new Vector3(-0.22, 1.3, 0.57);
const rotation = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);

function animate(sampleBase: () => void, armWeight: number, gazeWeight: number) {
  reach.restore();
  sampleBase();
  return reach.apply(target, rotation, armWeight, gazeWeight);
}
```

The offset measures the contact point from the wrist in hand-local metres. Adjust it for the mesh or held prop. Both weights are clamped to 0 through 1. Ramp gaze up first, then ramp the arm through the end of the approach. The layer adds spine lean, shoulder rotation and head tracking. It blends two-bone IK into the chosen arm and leaves the hips, legs and opposite arm's local pose intact. Call `restore()` when handing control to physics.

The return value is the distance in metres between the resulting fingertip and the requested point. A full blend can still miss an unreachable target. Check that distance before firing interaction events. The [Bay scene](../../examples/bay/interaction.ts) moves the aim point clear of the other buttons, then follows the selected plunger through 12 mm of travel. A green light requires more than 9 mm of depression and less than 6 mm of fingertip error. The station is an animated prop with a planned approach. The solver does not detect arbitrary environmental obstacles or apply forces to them.

Run `npm test -- tests/reach.test.ts` for both arms, exact pose restoration, turned hierarchies, walk-to-reach overlap, three button heights, queued retargeting, foot drift and cleanup.
