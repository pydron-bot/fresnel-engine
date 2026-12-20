# Bay vehicles

Open Fresnel Bay and choose **Coupé** from the tour. Watch the highlights cross the fenders and windscreen as the camera moves around the car. The inspection view hides passing vehicles while their simulation continues. Choose **Drive** to take the same vehicle onto the road. Brake while moving forward to see the rear lights brighten. At dusk the running lights brighten across the fleet.

## How the car is built

[The coupé builder](../../examples/bay/coupe.ts) lofts a body from longitudinal sections in metres. Local +Z faces forward. A section describes the centreline, fender crown and width. Extra samples around both axles cut real wheel openings into the shell. The lamp strips follow the same deformation as the bumpers. Scene environment lighting supplies reflections on clearcoat and tinted glass.

[Bay traffic](../../examples/bay/traffic.ts) owns the meshes. The player shell follows the engine's `CarBodyMotion` through `applyCarBody`. Four independently steered or spinning wheel pivots and a soft contact shadow stay on the root, so suspension movement doesn't lift the shadow or push the tires through the road. The shadow assumes the flat district roadway. Collision dimensions and handling remain in the vehicle specifications.

The coupé uses ten meshes with seven geometry buffers and seven materials. Each of the four wheels uses the same merged tire, drilled disc and alloy geometry. The phone tier reduces arch, wheel and exhaust segments and skips wheel fasteners and shell shadow casting. Tests limit the visible model to 16,000 triangles on phone and 30,000 on high. These are geometry budgets. They do not predict frame rate on a specific device.

Each background vehicle keeps thirteen meshes. The window slope and offset follow the extruded body profile. Cargo door trim, lamp surrounds and wheel spokes share existing draws. Lights are emissive surfaces and do not cast beams.

## Using traffic in another Bay scene

```ts
import { createTraffic } from './traffic';

const traffic = createTraffic(scene, phone);

// In the frame loop, daylight ranges from 0 at night to 1 in full sun.
traffic.setDaylight(daylight);
traffic.update(dt, driving, throttle, steer, wetness, world);

// When unloading the district, release the fleet and all shared buffers once.
traffic.dispose();
```

Run `npm test -- tests/bayVehicleDetail.test.ts tests/bayTraffic.test.ts` to check geometry budgets, resource cleanup, brake priority, steering, collision response and traffic movement. A raycast regression test verifies that the van's rear glass and lamps are visible beyond the body bevel on phone.
