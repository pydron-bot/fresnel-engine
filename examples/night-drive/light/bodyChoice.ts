/**
 * Which vehicles get a body tonight, and which one. Lamps are cheap and reach for kilometers; bodies have room for a
 * few of each kind. The nearest come first: a vehicle beside us must never be lights alone.
 */
import type { Matrix4 } from 'three/webgpu';

export interface BodyWish {
  /** Meters from our car. */
  dist: number;
  /** Index into `VEHICLE_FLEET_SPECS`. */
  kind: number;
  /** Set by {@link chooseBodies}: the plain body for a distance. */
  far: boolean;
  matrix: Matrix4;
}

/** Up to `near` meters the good body, up to `far` the plain one, with room for so many of each kind. */
export const BODY_REACH = {
  phone: { near: 60, far: 320, nearPerKind: 5, farPerKind: 10 },
  high: { near: 130, far: 560, nearPerKind: 10, farPerKind: 16 },
} as const;

type Reach = { readonly near: number; readonly far: number; readonly nearPerKind: number; readonly farPerKind: number };

/** Sort by distance and give out the room there is. Who gets none is taken off the list: always the farthest. */
export function chooseBodies(wishes: BodyWish[], reach: Reach, kinds: number): void {
  wishes.sort((a, b) => a.dist - b.dist);
  const near = new Uint8Array(kinds);
  const far = new Uint8Array(kinds);
  let n = 0;
  for (const w of wishes) {
    const good = near[w.kind] < reach.nearPerKind;
    const plain = far[w.kind] < reach.farPerKind;
    if (w.dist >= reach.far || !(good || plain)) continue;
    w.far = !good || (w.dist >= reach.near && plain);
    (w.far ? far : near)[w.kind]++;
    wishes[n++] = w;
  }
  wishes.length = n;
}

/** Is the camera, in the vehicle's own frame, inside its body (with a hand's breadth around it)? */
export function cameraInside(
  p: { x: number; y: number; z: number },
  box: { center: readonly number[]; halfExtents: readonly number[] },
  margin = 0.35,
): boolean {
  return Math.abs(p.x - box.center[0]) < box.halfExtents[0] + margin
    && Math.abs(p.y - box.center[1]) < box.halfExtents[1] + margin
    && Math.abs(p.z - box.center[2]) < box.halfExtents[2] + margin;
}
