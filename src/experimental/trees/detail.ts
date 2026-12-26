import type { Limb, Section, TreeShape, Sprig } from './grow';

// Reserve the trunk first, then long branches. A pad needs a middle ring
// to remain wide and an elbow needs two turns to stay recognisable.
export function woodPlan(shape: TreeShape, quads: number) {
  const parts = shape.limbs
    .map((l) => {
      const tip = l.sections.at(-1)!.point;
      const span = tip.distanceTo(l.sections[0].point);
      const reach = Math.hypot(tip.x, tip.z) / shape.height;
      const weight = Math.sqrt(Math.max(0.000001, span * l.sections[0].radius)) * (1 + 0.55 * reach);
      return { limb: l, around: 3, steps: l.flat && l.flat < 1 ? 2 : l.ribs ? 3 : 1, weight };
    })
    .sort((a, b) => a.limb.order - b.limb.order || b.weight - a.weight);
  let used = 0;
  const active: typeof parts = [];
  if (parts.length && !parts[0].limb.ribs && !parts[0].limb.flat) {
    const p = parts[0];
    p.around = quads > 90 ? 7 : 4;
    p.steps = Math.min(p.limb.sections.length - 1, quads > 90 ? 6 : 3);
  }
  for (const p of parts) {
    const cost = p.around * p.steps;
    if (used + cost > quads) break;
    used += cost;
    active.push(p);
  }
  const total = active.reduce((n, p) => n + p.weight, 0);
  let weight = total;
  for (const p of active) {
    const { limb: l } = p;
    const min = p.around * p.steps;
    const share = Math.floor(((quads - used) * p.weight) / weight + 1e-6) + min;
    weight -= p.weight;
    // Ribs come after the round top, which needs five rings.
    const sides =
      l.ribs && share >= 2 * l.ribs * 5
        ? 2 * l.ribs
        : Math.max(
            3,
            Math.min(Math.floor(share / p.steps), Math.round(Math.sqrt(share * (l.order ? 0.85 : 1.3))), 32),
          );
    p.around = sides;
    p.steps = Math.floor(share / sides);
    used += p.around * p.steps - min;
  }
  // Spend residual faces on actual profile rings, never duplicate triangles.
  for (const part of active) {
    const remaining = quads - used;
    if (remaining < 3) break;
    if (part.around <= remaining) {
      part.steps++;
      used += part.around;
    } else if (part.steps <= remaining) {
      const more = Math.floor(remaining / part.steps);
      part.around += more;
      used += more * part.steps;
    }
  }
  return active;
}

export function sectionAt(limb: Limb, t: number): Section {
  const x = t * (limb.sections.length - 1),
    i = Math.floor(x),
    a = limb.sections[i];
  if (x === i) return a;
  const b = limb.sections[i + 1],
    f = x - i;
  return {
    point: a.point.clone().lerp(b.point, f),
    rotation: a.rotation.clone().slerp(b.rotation, f),
    radius: a.radius + (b.radius - a.radius) * f,
  };
}

// Keep a common outline when removing clusters. Start with the extremities,
// then cover empty space by taking the farthest point from this set. Limit
// the expensive pass to the first few dozen and fill the interior evenly.
export function crown(points: Sprig[], count: number) {
  if (count >= points.length) return points;
  const chosen: Sprig[] = [];
  const d = new Float32Array(points.length).fill(Infinity);
  let i = 0;
  for (let j = 1; j < points.length; j++) if (points[j].point.y > points[i].point.y) i = j;
  while (chosen.length < Math.min(count, 40)) {
    const next = points[i];
    chosen.push(next);
    d[i] = -1;
    let max = -1;
    for (let j = 0; j < points.length; j++) {
      if (d[j] === -1) continue;
      d[j] = Math.min(d[j], points[j].point.distanceToSquared(next.point));
      if (d[j] > max) {
        max = d[j];
        i = j;
      }
    }
  }
  const remain = count - chosen.length;
  if (remain) {
    const available = points.filter((_, j) => d[j] >= 0);
    for (let j = 0; j < remain; j++) chosen.push(available[Math.floor(((j + 0.5) * available.length) / remain)]);
  }
  return chosen;
}
