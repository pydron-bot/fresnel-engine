import { carCircles, type VehicleState } from '../../src/kits/vehicles/index';

const ca: { x: number; z: number }[] = [];
const cb: { x: number; z: number }[] = [];

/** Deepest overlap of two vehicles' bodies (their collision circles), m (≤ 0 if apart). */
export function penetration(a: VehicleState, b: VehicleState): number {
  const reach = a.body!.reach + b.body!.reach;
  if (Math.abs(a.x - b.x) > reach || Math.abs(a.z - b.z) > reach) return -1;
  let worst = -Infinity;
  for (const p of carCircles(a, ca)) for (const q of carCircles(b, cb)) worst = Math.max(worst, a.body!.radius + b.body!.radius - Math.hypot(p.x - q.x, p.z - q.z));
  return worst;
}
