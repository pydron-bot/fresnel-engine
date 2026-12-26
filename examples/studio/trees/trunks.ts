import { CAR_BODY, type VehicleState } from '../../../src/physics/arcadeVehicle';
import { CollisionWorld } from '../../../src/physics/collision';
import { collisionScene } from '../../../src/experimental/hierarchy';
import type { SceneNode } from '../../../src/experimental/scene';
import type { TreeShape } from '../../../src/experimental/trees/grow';
import { family } from '../../../src/experimental/trees/kinds';

type Collider = NonNullable<SceneNode['collider']>;
/** What walkers and cars meet, in metres. */
const reach = 1.6;
/** A palm's stump below this hides between its fronds. */
const knee = 0.4;

/** A box from the ground up. Round the foot of a trunk, or round all the pads and canes of a plant that has no
 * single trunk, as far as somebody can touch them. Null for a young palm, whose fronds still rise from the ground. */
export function trunkCollider({ limbs, height, recipe }: TreeShape): Collider | null {
  const type = family(recipe.preset);
  if (type !== 'cactus' && type !== 'cane') {
    const trunk = limbs.find((l) => l.order === 0 && l.id >= 0)!;
    if (type === 'frond' && trunk.sections.at(-1)!.point.y < knee) return null;
    const low = trunk.sections.filter((s) => s.point.y < reach);
    const width = Math.max(0.12, 2 * Math.max(...low.map((s) => s.radius)));
    const h = Math.min(height, Math.max(0.5, height * 0.48));
    return { size: [width, h, width], offset: [0, h / 2, 0] };
  }
  const from = [0, 0],
    to = [0, 0];
  for (const { sections } of limbs)
    for (const { point, radius } of sections)
      if (point.y - radius < reach)
        for (const [i, v] of [point.x, point.z].entries()) {
          from[i] = Math.min(from[i], v - radius);
          to[i] = Math.max(to[i], v + radius);
        }
  const h = Math.min(height, Math.max(reach, height * 0.48));
  return {
    size: [Math.max(0.12, to[0] - from[0]), h, Math.max(0.12, to[1] - from[1])],
    offset: [(from[0] + to[0]) / 2, h / 2, (from[1] + to[1]) / 2],
  };
}
/** Whether this box was painted with the tree. One that somebody set by hand hardly ends at the tree's foot. */
export const painted = ({ size, offset }: Collider) => offset[1] === size[1] / 2;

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
