import { SeededRandom } from '../core/random';

export type Corner = { x: number; z: number };
export type Junction = Corner & { y: number };
export interface Ground {
  entry: Junction;
  height(x: number, z: number): number;
  /** Nearest permissible edge, including ramp and shoulder clearance. */
  margin(x: number): number;
  project(x: number, z: number): [number, number];
}
export type Street = { a: Junction; b: Junction; width: number; main: boolean; grade: number; cut: number };
export type Lot = { corners: Corner[]; street: Street; access: Corner; relief: number };
export interface TownPlan {
  seed: number;
  streets: Street[];
  lots: Lot[];
}
export function along(a: Corner, b: Corner, t: number): Corner {
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}
export function segment(g: Pick<Ground, 'height' | 'project'>, a: Junction, b: Junction, main: boolean): Street {
  const [x, z] = g.project(a.x, a.z),
    [u, v] = g.project(b.x, b.z);
  const distance = Math.hypot(u - x, v - z);
  const grade = Math.abs(a.y - b.y) / distance;
  const n = Math.ceil(distance / 4);
  let cut = 0;
  for (let i = 1; i < n; i++) {
    const p = along(a, b, i / n);
    cut = Math.max(cut, Math.abs(g.height(p.x, p.z) - a.y - ((b.y - a.y) * i) / n));
  }
  return { a, b, main, width: main ? 8 : 6, grade, cut };
}

/** Lay a small roadside town in a measured ribbon. Street heights interpolate between
 * surveyed junctions. Refuse steep or heavily excavated streets rather than inventing terrain. */
export function townPlan(g: Ground, seed: number): TownPlan {
  const rng = new SeededRandom(seed);
  const streets: Street[] = [],
    lots: Lot[] = [];
  const junction = (x: number, z: number) => ({ x, z, y: g.height(x, z) });
  const allowed = (s: Street) => s.grade <= 0.075 && s.cut <= 1.25;
  const cost = (s: Street) => s.grade * 60 + s.cut * 2;
  // Place the through road first. Compare alignments over the same land at every junction.
  const xs = [30, 60];
  while (xs.at(-1)! < 254) xs.push(xs.at(-1)! + rng.range(48, 77));
  let prev = g.entry;
  const spine: Street[] = [];
  for (const x of xs) {
    const min = Math.max(x === 30 ? 43 : 34, g.margin(x) + 5);
    const target = rng.range(min, 53);
    let best: Street | undefined,
      score = Infinity;
    for (let z = min; z <= 54; z += 1) {
      const s = segment(g, prev, junction(x, z), true);
      if (!allowed(s)) continue;
      const value = cost(s) + Math.abs(z - target) * 0.15 + Math.abs(z - prev.z) * 0.08;
      if (value < score) {
        score = value;
        best = s;
      }
    }
    if (!best) throw new Error('No climbable approach');
    streets.push(best);
    spine.push(best);
    prev = best.b;
  }
  // Try a second frontage on the uphill side of each block. Adjacent blocks share the
  // same corner and cross street. Without a suitable route the block faces the main road only.
  const outer = new Map<Junction, Street>();
  function crossing(a: Junction) {
    const prior = outer.get(a);
    if (prior) return prior;
    let best: Street | undefined,
      score = Infinity;
    for (let z = 72; z <= 76; z++) {
      const s = segment(g, a, junction(a.x, z), false);
      const value = cost(s) + rng.next() * 0.4;
      if (allowed(s) && value < score) {
        best = s;
        score = value;
      }
    }
    return best;
  }
  const loops = new Map<Street, Street>();
  const firstLoop = spine.length - 1;
  for (const [i, s] of spine.entries()) {
    if (i < 1 || (i !== firstLoop && rng.next() < 0.45)) continue;
    const l = crossing(s.a),
      r = crossing(s.b);
    if (!l || !r) continue;
    const edge = segment(g, l.b, r.b, false);
    if (!allowed(edge)) continue;
    outer.set(s.a, l);
    outer.set(s.b, r);
    loops.set(s, edge);
  }
  streets.push(...outer.values(), ...loops.values());

  // Leave clear junction corners. Share division lines between neighbours and keep a
  // direct frontage for every parcel, including the short blocks beside a side street.
  for (const s of spine.slice(1)) {
    const opposite = loops.get(s);
    for (const side of [1, -1]) {
      const start = s.a.x + 5,
        end = s.b.x - 5;
      const count = Math.max(1, Math.round((end - start) / rng.range(10, 20)));
      const point = (street: Street, x: number) => along(street.a, street.b, (x - s.a.x) / (s.b.x - s.a.x));
      const bounds = (x: number) => {
        const z = point(s, x).z;
        return [z + side * 5, side < 0 ? g.margin(x) + 1 : opposite ? point(opposite, x).z - 4 : 79];
      };
      let x = start;
      for (let i = 1; i <= count; i++) {
        const next = i === count ? end : start + ((end - start) * (i + rng.range(-0.11, 0.11))) / count;
        const [a, d] = bounds(x),
          [b, c] = bounds(next);
        if (Math.min((d - a) * side, (c - b) * side) >= 10) {
          const corners = [
            { x, z: a },
            { x: next, z: b },
            { x: next, z: c },
            { x, z: d },
          ];
          const heights = corners.map((p) => g.height(p.x, p.z));
          const relief = Math.max(...heights) - Math.min(...heights);
          const street = side > 0 && opposite && rng.next() < 0.45 ? opposite : s;
          if (relief <= 2) lots.push({ corners, street, access: point(street, (x + next) / 2), relief });
        }
        x = next;
      }
    }
  }
  return { seed, streets, lots };
}
