import { describe, expect, it } from 'vitest';
import { InstancedMesh, Matrix4, Quaternion, Scene, Vector3 } from 'three/webgpu';
import { VEHICLES, type Vehicle, type VehicleKind } from '../../examples/tethered/src/sim/vehicles.ts';
import type { World } from '../../examples/tethered/src/sim/world.ts';
import { VehicleFx } from '../../examples/tethered/src/client/vehiclefx.ts';

const KINDS: VehicleKind[] = ['bike', 'hammer', 'apc', 'tank', 'kestrel'];

function makeVehicle(id: number, kind: VehicleKind, team: number, x: number): Vehicle {
  const t = VEHICLES[kind];
  return {
    id,
    kind,
    pad: id,
    team,
    pos: { x, y: 0, z: 0 },
    prevPos: { x, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: -12 },
    onGround: kind !== 'kestrel',
    height: t.height,
    radius: t.radius,
    yaw: 0,
    prevYaw: 0,
    pitch: 0,
    roll: 0,
    health: t.health,
    driver: id,
    gunner: -1,
    gunYaw: 0,
    gunPitch: 0,
    gunT: 0,
    heat: 0,
    overheated: false,
    deployed: false,
    leftAt: 0,
    throttle: 1,
    dead: false,
  };
}

describe('VehicleFx instanced pool transforms', () => {
  it('keeps hull, turret, barrel, wheel, leg, and rotor scale at (1,1,1) for every pair of vehicle kinds with driver & throttle', () => {
    const pos = new Vector3();
    const quat = new Quaternion();
    const scl = new Vector3();
    const mat = new Matrix4();

    for (const first of KINDS) {
      for (const second of KINDS) {
        const scene = new Scene();
        const fx = new VehicleFx(scene);
        const world = { vehicles: [makeVehicle(1, first, 0, -20), makeVehicle(2, second, 1, 20)] } as unknown as World;
        fx.update(world, 0, 1.23, () => {});
        const pools = [...fx.roots()] as InstancedMesh[];
        for (const pool of pools) {
          // Only thruster plumes & brake lights intentionally scale non-uniformly.
          if (pool.name === 'veh_plumes' || pool.name === 'veh_brakes') continue;
          for (let i = 0; i < pool.count; i++) {
            pool.getMatrixAt(i, mat);
            mat.decompose(pos, quat, scl);
            expect(scl.x, `${first}->${second} ${pool.name}[${i}].x`).toBeCloseTo(1, 5);
            expect(scl.y, `${first}->${second} ${pool.name}[${i}].y`).toBeCloseTo(1, 5);
            expect(scl.z, `${first}->${second} ${pool.name}[${i}].z`).toBeCloseTo(1, 5);
          }
        }
        fx.dispose();
      }
    }
  });
});
