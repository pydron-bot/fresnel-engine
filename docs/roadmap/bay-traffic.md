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

- `drive`: `false` keeps the player car parked with handbrake engaged (initially at `x = 1, z = -1.5, yaw = Math.PI / 2`, beside the sidewalk at `z = -5`).
- `throttle`, `steer`: `-1..1` (positive forward / right).
- `wet`: `0..1`, scaling lateral grip, cornering limit, braking, and traction via `stepVehicle`'s `ground` parameter.
- Traffic loops continuously around the road centerline rectangle `x = -30..30`, `z = 0..24`, `y = 0` with `3 m` lanes on each side (inner clockwise loop at `1.5 m` inset, outer counter-clockwise loop at `1.5 m` outset).
- `phone = true` spawns 6 traffic vehicles instead of 10, lowers bevel/wheel tessellation, and disables vehicle shadow casting.
- All vehicles are constrained to land bounds `x ∈ [-89, 89]`, `z ∈ [-8, 71]` and resolved against both `world` (`VEHICLE_SOLIDS`) and each other (`collideVehiclesFully`).

## Limitations

- Single closed rectangular loop only (no multi-road intersections, traffic signals, or lane-change overtaking across oncoming traffic).
- Flat road plane (`y = 0`); does not sample terrain elevation or ramps.
- No audio, skid marks, tyre spray particles, or dynamic damage/wreck states are wired in this standalone module.
- Headway stopping behind a permanently parked vehicle in the same lane holds a safe gap rather than performing a full multi-lane pathfinding detour.
- Procedural meshes use standard `MeshPhysicalNodeMaterial` / `MeshStandardNodeMaterial` properties without custom TSL shader graphs, keeping instantiation safe in headless Node tests.

## Verification

```bash
npm test -- tests/bayTraffic.test.ts
```
