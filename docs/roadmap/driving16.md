# Four-wheel handling in Fresnel Bay

[Start the handling course](https://deeek.org/fresnel-engine/bay/index.html?stop=handling) in the eastbound lane. The ordinary Bay drive and games keep their existing handling.

1. Push the stick forward or hold **W**. The right tyres cross a blue puddle first. As the left tyres get more traction, the nose pulls slightly right under power. On a second run, brake over the same patch by pulling back or pressing **S**. The car pulls toward the dry side.
2. Watch the wheels climb the two striped ridges and the body settle behind them. Use **A** and **D** or steer with the stick to feel the load shift to the outside wheels. Hold back past a stop to reverse.
3. Hit a solid wall or another car above 6 m/s of closing speed along the contact normal. In the exterior view, look for folded bodywork around the impact and a duller finish. Use the repair control to restore the shell. Repair preserves speed and position.

## Drive a chassis without a renderer

The [experimental integrator](../../src/experimental/wheelDynamics.ts) updates a mutable chassis at 120 Hz. Use one instance per car. It keeps steering, filtered acceleration and spring state between ticks. The chassis faces +Z at zero heading. Positive heading turns left toward +X. Steering input is positive right, and throttle runs from −1 to +1.

```ts
import { WheelDynamics, type WheelSampler } from 'fresnel-engine/experimental';

const model = new WheelDynamics();
const chassis = { x: 0, z: 0, heading: 0, vx: 0, vz: 0, yawRate: 0 };
const road: WheelSampler = (x, z, wheel, out) => {
  // Hit a slick patch on the right and a ridge across both tracks.
  if (x < 0 && z >= 5 && z < 12) out.grip = 0.45;
  out.height = 0.05 * Math.max(0, 1 - ((z - 15) / 0.4) ** 2);
};

let pending = 0;
function update(seconds: number, pedal: number, steer: number, parked: boolean) {
  pending += Math.min(seconds, 0.1);
  while (pending + 1e-10 >= WheelDynamics.dt) {
    model.tick(chassis, pedal, steer, parked, road);
    // Resolve any scene collisions against the updated chassis here.
    pending -= WheelDynamics.dt;
  }
}
```

The sampler receives world coordinates in metres and a corner key (`fl`, `fr`, `rl`, `rr`). It writes to a reusable object reset to grip 1.12 and height 0 for each contact. Grip includes any wetness multiplier. Inspect `model.loads` in newtons, `model.grip` for local friction, and `model.road` for wheel heights. Apply `pitch` and `roll` in radians and `lift` in metres to a body separate from its wheel pivots.

[Bay traffic](../../examples/bay/traffic.ts) uses `createTraffic(scene, phone, true)` for the road start and `car.setDynamics(true)` to opt in. This adds two road meshes on both graphics tiers. `car.dynamics` provides a snapshot, including signed forward speed in m/s and cumulative damage from 0 to 1. `car.repair()` restores the paint and original vertices. Disabling dynamics hides the course and repairs the shell. Call `car.dispose()` on unload.

## Scope and checks

The model applies [load transfer and combined tyre forces](vehicles.md) at four contact points on a 1,270 kg coupé. It approximates traction control and anti-lock braking by limiting requested slip. Each spring responds to vertical load and road height for the visual suspension. Chassis motion stays planar. There is no jump simulation, drivetrain model or structural collision deformation. Dents are cosmetic and local to the exterior. Autonomous cars keep their arcade controller.

Run `npm test -- tests/wheelDynamics.test.ts tests/bayTraffic.test.ts tests/bayCockpit.test.ts tests/bayVehicleDetail.test.ts`. The handling tests compare 30, 60 and 120 Hz display schedules, check load conservation and braking on mixed surfaces, and verify spring recovery, deformation, repair and disposal.
