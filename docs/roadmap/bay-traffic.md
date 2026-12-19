# Bay Traffic (7.58)

Lightweight drivable player sports coupe and closed-loop coastal traffic module for the Bay scene (`examples/bay/traffic.ts`), built on Fresnel Engine's `arcadeVehicle`, `vehicleContacts`, `AutopilotDriver`, `CarBodyMotion`, and `CollisionWorld` with Three.js r186 (`three/webgpu`, Y-up).

## Usage

```ts
import * as T from 'three/webgpu';
import { CollisionWorld } from 'fresnel-engine';
import { createTraffic } from '../examples/bay/traffic';

const scene = new T.Scene();
const world = new CollisionWorld();
const traffic = createTraffic(scene, false /* phone tier */);

// Per frame:
traffic.update(dt, drive, throttle, steer, wet, world);
// Live player pose (yaw = 0 faces -Z, +yaw turns right toward +X):
const { x, z, yaw, speed } = traffic;

// Cleanup:
traffic.dispose();
```

### API Notes

- `drive`: `false` keeps the player car parked with handbrake engaged (initially at `x = 1, z = 4.15, yaw = Math.PI / 2`, in the market parking strip).
- `throttle`, `steer`: `-1..1` (positive forward / right).
- `wet`: `0..1`, scaling lateral grip, cornering limit, braking, and traction via `stepVehicle`'s `ground` parameter.
- Traffic loops continuously around the road centerline rectangle `x = -30..30`, `z = 0..24`, `y = 0` with `3 m` lanes on each side (inner clockwise loop at `1.5 m` inset, outer counter-clockwise loop at `1.5 m` outset).
- `phone = true` spawns 6 traffic vehicles instead of 10, lowers bevel/wheel tessellation, and disables vehicle shadow casting.
- All vehicles are constrained to land bounds `x ∈ [-89, 89]`, `z ∈ [-8, 71]` and resolved against both `world` (`VEHICLE_SOLIDS`) and each other (`collideVehiclesFully`).

### Lane following (autonomous cars)

- Each car projects onto its lane polyline (closest point on the segments) and pure-pursues a point ahead on it, slowing for the rounded corners. It no longer steers with the wall-avoiding `AutopilotDriver`, which pulled cars off the road toward the sidewalk; district colliders are still resolved by `collideVehicleStatic`.
- A corridor guard keeps every autonomous car within `0.65 m` of its current target lane (so within ~3 m of the lane-pair center). It is never applied to the player, who can drive off the road freely.
- A car that meets the parked player in its lane shifts up to `2.3 m` toward the road center to pass when the oncoming lane is clear, and otherwise queues behind it.

## Limitations

- Autonomous cars do not avoid static obstacles that stand on the road; they rely on the corridor guard and collision resolution.
- Only the player is passed; a stopped autonomous car is queued behind, never overtaken.

- Single closed rectangular loop only (no multi-road intersections, traffic signals, or lane-change overtaking across oncoming traffic).
- Flat road plane (`y = 0`); does not sample terrain elevation or ramps.
- No audio, skid marks, tyre spray particles, or dynamic damage/wreck states are wired in this standalone module.
- Headway stopping behind a permanently parked vehicle in the same lane holds a safe gap rather than performing a full multi-lane pathfinding detour.
- Procedural meshes use standard `MeshPhysicalNodeMaterial` / `MeshStandardNodeMaterial` properties without custom TSL shader graphs, keeping instantiation safe in headless Node tests.

## Verification

```bash
npm test -- tests/bayTraffic.test.ts
```

The suite runs the actual district colliders for 60 s on the phone and high tiers, checks each car's scene world position stays within 3 m of the road perimeter, and requires each car to cover more than 10 m in every 15 s window.
