import * as THREE from 'three/webgpu';
import type { CarDoor } from '../../examples/curbside-city/people/carDoor';

/** How near the parts of a body come to the leaf of an open car door, frame by frame: 0 for one that goes through it. */
export class LeafWatch {
  near = Infinity;
  where = '';
  private readonly was = new Map<string, readonly [along: number, off: number]>();

  see(door: CarDoor, root: THREE.Object3D, part: string, at: THREE.Vector3, when = ''): void {
    const p = door.place, before = this.was.get(part);
    this.was.delete(part);
    if (!p || door.angle < 0.05) return;
    root.updateWorldMatrix(true, false);
    const l = root.worldToLocal(at.clone()), x = l.x * p.side - p.out, z = l.z - p.front, s = Math.sin(door.angle), c = Math.cos(door.angle), long = p.front - p.rear;
    // Along the leaf from its hinge, and ahead of it or behind it. Nothing in the car, over the door or under it counts.
    const along = x * s - z * c, off = x * c + z * s;
    if (x < 0.05 || along < 0 || l.y < p.bottom || l.y > p.top) return;
    this.was.set(part, [along, off]);
    let near = along > long ? Math.hypot(along - long, off) : Math.abs(off);
    if (before && before[1] * off < 0 && before[0] + (along - before[0]) * (before[1] / (before[1] - off)) < long) near = 0;
    if (near < this.near) {
      this.near = near;
      this.where = `${part} ${when}`;
    }
  }
}
