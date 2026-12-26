import { CAR_BODY, type VehicleState } from '../../../src/physics/arcadeVehicle';
import { CollisionWorld } from '../../../src/physics/collision';
import { collisionScene } from '../../../src/experimental/hierarchy';
import type { SceneNode } from '../../../src/experimental/scene';
import type { TreeShape } from '../../../src/experimental/trees/grow';

export function trunkCollider({ limbs, height }: TreeShape): NonNullable<SceneNode['collider']> {
  const trunk = limbs.find((l) => l.order === 0 && l.id >= 0)!;
  const width = Math.max(0.12, trunk.sections[0].radius * 2);
  const h = Math.min(height, Math.max(0.5, height * 0.48));
  return { size: [width, h, width], offset: [0, h / 2, 0] };
}

/** Use the same transformed boxes as walkers, tested against the vehicle's own footprint. */
export function solidTrunks(nodes: SceneNode[]) {
  const trunks = new CollisionWorld();
  for (const [id, b] of collisionScene({ version: 1, nodes }).bounds)
    trunks.addBox(id, b.min.x, b.min.z, b.max.x, b.max.z, 'solid', b.max.y - b.min.y, b.min.y);
  return function drive(car: VehicleState) {
    if (!nodes.length) return;
    const body = car.body ?? CAR_BODY;
    for (const d of body.offsets) {
      const x = car.x + d * Math.sin(car.heading),
        z = car.z + d * Math.cos(car.heading);
      const hit = trunks.resolveCircle(x, z, body.radius);
      if (!hit.hit) continue;
      car.x += hit.x - x;
      car.z += hit.z - z;
      // Remove velocity into the trunk but allow sliding past.
      const inward = Math.min(0, car.vx * hit.normalX + car.vz * hit.normalZ);
      car.vx -= inward * hit.normalX;
      car.vz -= inward * hit.normalZ;
    }
  };
}
