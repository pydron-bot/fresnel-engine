import { floorPlan, walkable, type Interior, type Point } from '../../src/experimental/buildings/rooms';
import { measured } from '../../src/experimental/buildings/metric';
import type { Address } from '../../src/experimental/townBlocks';

/** One transform shared by the shell cut, furniture, glass, walking and arrival point.
 * Map +z goes uphill. Plan +z goes indoors. Both are negated for Three. */
export function doorway(lot: Address) {
  const r = measured(lot.recipe);
  if (r.kind !== 'diner' && r.kind !== 'motel') throw Error('No interior for ' + r.kind);
  const kind: Interior = r.kind;
  const width = kind === 'diner' ? r.width : r.width / r.bays;
  const left = kind === 'diner' ? -width / 2 : Math.floor(r.bays / 2) * width - r.width / 2;
  const plan = floorPlan(kind, r.seed, { width, depth: r.depth });
  const front = { left, width, height: plan.height, door: left + plan.entry.x };
  const c = Math.cos(lot.turn),
    s = Math.sin(lot.turn);
  const origin = { x: lot.x + c * left + (s * r.depth) / 2, z: lot.z + s * left - (c * r.depth) / 2 };
  function world(x: number, z: number): Point {
    return { x: origin.x + c * x - s * z, z: origin.z + s * x + c * z };
  }
  function local(p: Point): Point {
    const x = p.x - origin.x,
      z = p.z - origin.z;
    return { x: c * x + s * z, z: c * z - s * x };
  }
  const start = world(plan.entry.x, -Math.abs(origin.x) + 4.9);
  function permits(p: Point) {
    const { x, z } = local(p);
    // From the pavement to the entrance, stay on this forecourt. Keep the
    // awning posts and gallery columns solid, even outside the floor plan.
    if (z < -0.48) {
      if (kind === 'diner') {
        if (Math.abs(z + r.awning - 0.09) < 0.51 && Math.abs(Math.abs(x - plan.entry.x) - 1.32) < 0.51)
          return false;
      } else if (Math.abs(z + r.porch) < 0.47 && Math.abs(x - width * Math.round(x / width)) < 0.47) return false;
      return Math.abs(x + left) < r.width / 2 - 0.4;
    }
    return walkable(plan, x, z);
  }
  return { lot, kind, front, plan, world, origin, local, start, permits };
}
export type Doorway = ReturnType<typeof doorway>;
/** Walk the main street between the two properties and cross either door in both directions. */
export function promenade(doors: Doorway[]) {
  const low = Math.min(...doors.map((d) => d.lot.z - d.lot.recipe.width / 2));
  const high = Math.max(...doors.map((d) => d.lot.z + d.lot.recipe.width / 2));
  const allowed = (p: Point) =>
    (Math.abs(p.x) < 5.3 && p.z >= low && p.z <= high) ||
    doors.some((d) => Math.sign(p.x) === Math.sign(d.lot.x) && d.permits(p));
  function move(p: Point, dx: number, dz: number) {
    const steps = Math.ceil(Math.hypot(dx, dz) / 0.08);
    for (let i = 0; i < steps; i++) {
      if (allowed({ x: p.x + dx / steps, z: p.z })) p.x += dx / steps;
      if (allowed({ x: p.x, z: p.z + dz / steps })) p.z += dz / steps;
    }
  }
  function at(p: Point) {
    for (const door of doors) {
      const { x, z } = door.local(p);
      if (z < 0 || z > door.plan.depth || x < 0 || x > door.plan.width) continue;
      return {
        door,
        x,
        z,
        name:
          door.plan.rooms.find(({ bounds: b }) => Math.abs(b.x - x) <= b.w / 2 && Math.abs(b.z - z) <= b.d / 2)
            ?.name ?? door.kind,
      };
    }
  }
  return { at, move, allowed };
}
