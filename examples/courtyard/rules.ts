/** The courtyard without its picture: walls, a door, zones and a searchlight. Tested by tests/docsCourtyard.test.ts. */
// #region build
import { CollisionWorld, type Collider } from 'fresnel-engine';

export const walls = new CollisionWorld(); // what stops you
export const zones = new CollisionWorld(); // what only notices you

// Name, middle (x, z), width, depth, tag, height, and how high its foot is.
walls.addBoxCenter('north', 0, -6, 16.4, 0.4, 'wall', 3, 0);
walls.addBoxCenter('south', 0, 6, 16.4, 0.4, 'wall', 3, 0);
walls.addBoxCenter('west', -8, 0, 0.4, 12, 'wall', 3, 0);
walls.addBoxCenter('east', 8, 0, 0.4, 12, 'wall', 3, 0);
walls.addBoxCenter('middle left', -3, 0, 10, 0.4, 'wall', 3, 0);
walls.addBoxCenter('middle right', 6.5, 0, 3, 0.4, 'wall', 3, 0);
// Round things have a radius. An oriented box also takes an angle.
walls.addCircle('pillar', 0, -3, 0.7, 'wall', 3, 0);
walls.addOrientedBox('crate', -3.5, -2.2, 2.4, 1, 0.5, 'crate', 1, 0);

zones.addCircle('plate', 5.5, 4, 1);
zones.addCircle('goal', -6, -4, 1.2);
// #endregion build

// #region walk
export interface Place {
  x: number;
  z: number;
}
const RADIUS = 0.4; // of the one who walks, in meters

/** As far as the walls allow, and along them. Returns what it touched. */
export function walk(who: Place, dx: number, dz: number): string | null {
  const { x, z } = who;
  const to = walls.resolveSweptCircle(x, z, x + dx, z + dz, RADIUS);
  who.x = to.x;
  who.z = to.z;
  return to.hitId;
}
// #endregion walk

// #region door
let open = 0; // 0 is shut, 1 is open

/** The same name again at another place: the old door is gone. */
export function moveDoor(dt: number, wanted: boolean): number {
  open = Math.min(1, Math.max(0, open + (wanted ? dt : -dt)));
  walls.addBoxCenter('door', 3.5 + open * 2.9, 0, 3, 0.3, 'door', 3, 0);
  return open;
}
// #endregion door

// #region zones
const inside = new Set<string>();
const found: Collider[] = []; // filled again each time

type Tell = (id: string) => void;

/** Says once that you came in, and once that you went out. */
export function notice(who: Place, came: Tell, went: Tell): void {
  zones.queryRadius(who.x, who.z, RADIUS, undefined, found);
  for (const id of inside) {
    if (found.some((zone) => zone.id === id)) continue;
    inside.delete(id);
    went(id);
  }
  for (const { id } of found) {
    if (inside.has(id)) continue;
    inside.add(id);
    came(id);
  }
}
// #endregion zones

// #region light
export const LAMP = { x: 6.4, z: -4.6, height: 2.4 };
// Meters, and radians to each side.
export const BEAM = { length: 18, half: 0.16 };

/** How far the light gets in a direction before something stops it. */
export function reach(dx: number, dz: number): number {
  const solid = ['wall', 'door'];
  const hit = walls.raycast(LAMP.x, LAMP.z, dx, dz, BEAM.length, solid);
  return hit ? hit.dist : BEAM.length;
}

/** Are you near, in the beam, and is nothing between? */
export function shinesOn(who: Place, angle: number): boolean {
  const dx = who.x - LAMP.x, dz = who.z - LAMP.z;
  const far = Math.hypot(dx, dz);
  if (far > BEAM.length) return false;
  const beamX = Math.cos(angle), beamZ = Math.sin(angle);
  if (dx * beamX + dz * beamZ < far * Math.cos(BEAM.half)) return false;
  return !walls.blocks(LAMP.x, LAMP.height, LAMP.z, who.x, 1.5, who.z);
}
// #endregion light
