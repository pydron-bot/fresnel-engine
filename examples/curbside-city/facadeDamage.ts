import { SupportGraph } from '../../src/experimental/supportGraph';
import type { Breach } from '../../src/world/breaches';

type Face = { x: number; z: number; w: number; yaw: number };

/** Signed coordinate along the wall. Reject hits across corners or on the opposite face. */
function offset(b: Face, hit: Breach) {
  const dx = hit.x - b.x,
    dz = hit.z - b.z;
  const nx = Math.sin(b.yaw),
    nz = Math.cos(b.yaw);
  if (Math.abs(nx * dx + nz * dz) >= 0.2 || nx * hit.nx + nz * hit.nz < 0.99) return Infinity;
  return nz * dx - nx * dz;
}

export function breached(b: Face, slots: readonly (Breach | null)[]) {
  return slots.some((hit) => hit && Math.abs(offset(b, hit)) < b.w / 2 + hit.radius);
}

const supports = ['left', 'right'];
/** The balcony requires both brackets. Either can hold up the trim and sign.
 * Evaluate only on a new impact, replaying the live scars so recycled slots heal. */
export function bayDamage(b: Face, slots: readonly (Breach | null)[]) {
  const graph = new SupportGraph([
    { id: 'left', strength: 1, anchor: true },
    { id: 'right', strength: 1, anchor: true },
    { id: 'balcony', strength: 1, supports, minSupports: 2 },
    { id: 'lintel', strength: 1, supports },
    { id: 'sign', strength: 1, supports: ['lintel'] },
    { id: 'cornice', strength: 1, supports: ['lintel'] },
  ]);
  for (const hit of slots) {
    if (!hit) continue;
    const x = offset(b, hit);
    const mount = Math.min(1.45, b.w * 0.26);
    const reach = hit.radius + 0.2;
    if (Math.abs(x + mount) <= reach) graph.hit('left', 1);
    if (Math.abs(x - mount) <= reach) graph.hit('right', 1);
  }
  return { balcony: graph.isDown('balcony'), sign: graph.isDown('sign'), cornice: graph.isDown('cornice') };
}
