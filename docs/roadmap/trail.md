# Tidewalk in Fresnel Bay

[Open Tidewalk](https://deeek.org/fresnel-engine/bay/index.html?stop=trail) to watch the athlete climb five steps, turn, descend a ramp and cross uneven flagstones. The route travels 13.92 horizontal metres in about 13.72 seconds. Try dragging the view around the actor to inspect the shoes from the side. Compare the [level walking and jogging exercise](movement.md) with the [separate physical balance trials](balance8.md).

## Animate a character on a route

`createRouteLocomotion` runs the standard Idle and Walk clips, follows an arc-length parameterized curve and adjusts each leg with two-bone inverse kinematics. Height samples plan the contact points before playback. A foot can shift its planned landing up to 8 cm forward or back to avoid a stair edge. Once planted, the shoe rolls through the heel, sole and toe. During a turn, the gaze leads the shoulders and hips. At the last point the character decelerates to a two-foot stop.

This TypeScript example sets up a rig on a shallow incline. Attach the character meshes to their corresponding bones before rendering. Draw the incline with the same height function used by the controller.

```ts
import { Group, Scene } from 'three';
import {
  buildHumanoid, buildHumanoidRig, createRouteLocomotion
} from 'fresnel-engine/characters';

const scene = new Scene();
const actor = new Group();
const asset = buildHumanoid('Walker', { palette: {} });
const rig = buildHumanoidRig(asset.dims);
scene.add(actor);
actor.add(rig.root);

const route = createRouteLocomotion(actor, rig, asset, {
  points: [{ x: 0, z: 0 }, { x: 0, z: 3 }, { x: 2, z: 5 }, { x: 5, z: 5 }],
  heightAt: (x, z) => 0.08 * x + 0.07 * z,
  speed: 1,
  stepLength: 0.45,
});

function frame(dtSeconds: number) {
  route.update(dtSeconds);
  return route.report();
}
```

- Keep the unscaled actor directly under an identity scene and its rig directly under the actor. The controller owns the group's position, yaw and pose. Stop other pose writers before creating it.
- Use `report().x`, `y` and `z` for a camera target. The support height is interpolated between steps, avoiding head motion in the camera. The report also includes yaw in radians from +Z toward +X, horizontal distance and speed, elapsed and total seconds, two planned foot-contact flags, and `done`.
- The finished pose persists until disposal. Call `route.dispose()` before replaying or handing off to another controller. The caller retains ownership of the actor, geometry and materials.

## Route constraints

Supply two or more distinct consecutive XZ points, with space to both sides for the feet and enough clearance around rounded corners. The route must span at least one step. Step length should be 0.25–0.55 m at default stature. The controller shortens it to fit the route and limits cadence to three steps per second. Supply at most 4,096 steps per plan. Distances for foot placement, clearance and rise limits scale with the character's height.

The static height function must return finite metres over the entire walkable strip. Unsupported landings, sampled rises over 20 cm at default stature and local pitches or banks above a 45% grade can throw a range error. Check the visual result on custom routes, especially narrow or irregular stairs. Recreate the plan if the ground changes. Foot contacts are planned animation states. The controller has no dynamic obstacle avoidance, physical fall response or automatic route finding.

## Verify the demonstration

Run `npm test -- tests/routeLocomotion.test.ts tests/bayMovement.test.ts`. The trail checks include raycasts against visible surfaces, a 120 Hz pass over the detailed shoe meshes, rotated foot support, acceleration and braking, dropped frames and teardown. The [Bay trail source](../../examples/bay/trail.ts) builds a temporary showcase deck. The [character kit implementation](../../src/kits/characters/routeLocomotion.ts) has no Bay dependencies.
