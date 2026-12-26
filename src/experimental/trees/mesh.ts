/*! Derived from EZ-Tree 1.1.0 (dcf309b), Copyright (c) 2024 Daniel Greenheck. MIT, https://github.com/dgreenheck/ez-tree/blob/dcf309bd86bd521083d9c70f01f2de45fdc7c457/LICENSE */
import { BufferGeometry, Float32BufferAttribute, Vector3 as V } from 'three/webgpu';
import type { Steps } from '../../core/steps';
import { woodPlan, sectionAt, crown } from './detail';
import { family, seedling } from './kinds';
import type { TreeShape } from './grow';

// Keep the parent before any fork. Spend the remaining triangles on evenly spaced sprigs
// from the whole breadth-first skeleton, never just the first side of the crown.
export function* mesh(shape: TreeShape, budget: number): Steps<BufferGeometry> {
  const { limbs, sprigs, height } = shape;
  const positions: number[] = [],
    normals: number[] = [],
    uv: number[] = [],
    color: number[] = [],
    fol: number[] = [],
    indices: number[] = [];
  const { variation, leafSize, seed } = shape.recipe;
  const variance = (i: number) => variation * ((Math.imul((i ^ seed) + 67, 0x9e3779b9) >>> 0) / 2147483648 - 1);
  const barkFloor =
    shape.recipe.preset === 'birch' ? 0.87 : ['lombardy_poplar', 'cypress'].includes(shape.recipe.preset) ? 0.61 : 0;
  let patch = 0,
    shade = 0;
  const willow = shape.recipe.preset === 'weeping_willow';
  const firstFlush = seedling(shape.recipe.preset, shape.recipe.years);
  function vertex(p: V, n: V, u: number, v: number, leaf: number) {
    const h = Math.max(0, Math.min(1, p.y / height)),
      d = Math.hypot(p.x, p.z) / height;
    const ao = Math.max(leaf ? 0 : barkFloor, Math.min(1, 0.29 + h * 0.49 + d * 1.16 + (leaf ? n.y * 0.12 : 0)));
    positions.push(p.x, p.y, p.z);
    normals.push(n.x, n.y, n.z);
    if (leaf && willow)
      uv.push(((patch % 2) + 0.012 + u * 0.976) / 2, (Math.floor(patch / 2) + 0.012 + v * 0.976) / 2);
    else uv.push(u, v);
    color.push(ao * (1 + shade * 0.43), ao * (1 + shade * 0.17), ao * (1 - shade * 0.2));
    fol.push(leaf, h, Math.min(1, d * 2 + h * 0.27), ao);
  }
  const kind = family(shape.recipe.preset),
    succulent = kind === 'cactus';
  const strips = sprigs.filter((s) => s.ribbon),
    clusters = sprigs.filter((s) => !s.ribbon);
  const quads = Math.floor(budget / 2);
  const wood = Math.max(
    Math.floor(quads * (succulent ? 0.88 : kind === 'frond' ? 0.22 : 0.33)),
    strips.length ? 0 : quads - clusters.length * 2,
  );
  const plan = woodPlan(shape, wood);
  for (const [i, { limb, around, steps }] of plan.entries()) {
    const { order, ribs = 0, flat = 1 } = limb;
    for (let j = 0; j <= steps; j++) {
      const s = sectionAt(limb, j / steps);
      for (let k = 0; k <= around; k++) {
        // Add edge samples between rib crests without moving the crests.
        const ridged = ribs > 0 && around >= 2 * ribs,
          extra = around - 2 * ribs;
        const u = ridged ? (k <= around - 2 * extra ? k : 2 * ribs - (around - k) * 0.5) / (2 * ribs) : k / around;
        const a = u * 2 * Math.PI,
          n = new V(Math.cos(a), 0, Math.sin(a) / flat).normalize().applyQuaternion(s.rotation),
          rib = ridged ? 0.93 + 0.07 * Math.cos(a * ribs) : 1,
          flute =
            steps > limb.sections.length && !succulent
              ? 1 + 0.024 * Math.sin(j * 0.49 + (k % around) * 4.1 + limb.id)
              : 1,
          offset = new V(Math.cos(a), 0, Math.sin(a) * flat).applyQuaternion(s.rotation);
        const index = positions.length / 3;
        vertex(
          s.point.clone().addScaledVector(offset, s.radius * rib * flute * (flat < 1 && steps === 2 ? 1.27 : 1)),
          n,
          u,
          (j / steps) * (order === 0 ? 5 : 2),
          0,
        );
        if (k < around && j > 0) {
          const prev = index - around - 1;
          indices.push(prev, index, prev + 1, index, index + 1, prev + 1);
        }
      }
    }
    if (i % 10 === 0) yield 'bark';
  }
  const free = quads - indices.length / 6;
  const stripBudget = clusters.length ? Math.max(free - 2 * clusters.length, Math.floor(free * 0.72)) : free;
  const stripCount = Math.min(strips.length, Math.floor(stripBudget / (kind === 'frond' ? 3 : 2)));
  const ribbons = crown(strips, stripCount);
  let stripLeft = stripBudget;
  for (let i = 0; i < stripCount; i++) {
    const s = kind === 'frond' ? strips[Math.floor((i * strips.length) / stripCount)] : ribbons[i],
      path = s.ribbon!;
    const share = Math.floor(stripLeft / (stripCount - i));
    const cols = Math.max(1, Math.min(12, Math.ceil(share / 20)));
    const steps = Math.floor(share / cols);
    stripLeft -= steps * cols;
    patch = (i + seed) % 4;
    shade = variance(i);
    const right = new V(1, 0, 0)
      .applyQuaternion(s.rotation)
      .applyAxisAngle(new V(0, 1, 0), shade * 0.24)
      .multiplyScalar(leafSize * (1 + shade * 0.33));
    for (let j = 0; j <= steps; j++) {
      const v = j / steps,
        t = v * (path.length - 1),
        p = path[Math.floor(t)].clone().lerp(path[Math.ceil(t)], t % 1);
      const tangent = path[Math.min(path.length - 1, Math.round(v * (path.length - 1)) + 1)]
        .clone()
        .sub(path[Math.max(0, Math.round(v * (path.length - 1)) - 1)])
        .normalize();
      const normal = tangent.cross(right).normalize();
      const turned = normal.y < 0;
      if (turned) normal.negate();
      const base = positions.length / 3;
      for (let k = 0; k <= cols; k++) {
        const u = k / cols;
        vertex(
          p
            .clone()
            .addScaledVector(
              right,
              (u - 0.5) *
                s.size *
                (kind === 'frond' ? 1 : 1.15 - (stripCount < 70 ? 0.69 : 0.97) * v ** 3) *
                Math.min(
                  willow && stripCount < 32 ? 5.7 : 4.1,
                  Math.sqrt(strips.length / stripCount) * (stripCount < 70 && kind !== 'frond' ? 1.47 : 1),
                ),
            )
            .addScaledVector(normal, 0.13 * s.size * Math.sin(u * Math.PI) * Math.sin(v * Math.PI)),
          normal,
          u,
          v,
          1,
        );
        fol[fol.length - 2] = v * 1.7;
        if (s.dry) {
          color[color.length - 2] *= 0.5;
          color[color.length - 1] *= 0.43;
        }
      }
      if (j)
        for (let k = 0; k < cols; k++) {
          const a = base + k,
            b = a - cols - 1;
          // The front is the side that the normal points to. The other side is lit from below.
          if (turned) indices.push(b, b + 1, a, a, b + 1, a + 1);
          else indices.push(b, a, b + 1, a, a + 1, b + 1);
        }
    }
    if (i % 30 === 0) yield 'shoots';
  }
  // At a distance, scatter twice as many small planes for the same cost.
  // The farthest-point selection keeps the crown perimeter, then fills its interior.
  const flatCards =
    budget <= 300 && !succulent && !strips.length && clusters.length >= quads && shape.recipe.preset !== 'trellis';
  const cols = flatCards ? 1 : 2;
  const cards = Math.min(clusters.length, Math.floor((budget - indices.length / 3) / (2 * cols)));
  const chosen = crown(clusters, cards);
  const slender = shape.recipe.preset === 'cypress' || shape.recipe.preset === 'lombardy_poplar';
  // Project the root of each columnar shoot onto a retained wood segment.
  // Its centre edge meets the same straight chord used by this mesh's rings.
  const supports: [V, V][] = [];
  if (slender)
    for (const { limb, steps } of plan) {
      if (limb.dead) continue;
      let from = limb.sections[0].point;
      for (let i = 1; i <= steps; i++) {
        const to = sectionAt(limb, i / steps).point;
        supports.push([from, to]);
        from = to;
      }
    }
  const delta = new V(),
    probe = new V(),
    anchor = new V();
  function attach(point: V) {
    let best = Infinity;
    for (const [a, b] of supports) {
      delta.subVectors(b, a);
      const t = probe.subVectors(point, a).dot(delta) / Math.max(1e-15, delta.lengthSq());
      probe.copy(a).addScaledVector(delta, Math.min(1, Math.max(0, t)));
      const d = probe.distanceToSquared(point);
      if (d < best) {
        anchor.copy(probe);
        best = d;
      }
    }
    return anchor;
  }
  const aspen = shape.recipe.preset.startsWith('aspen');
  const sparse = Math.max(0, 1 - cards / 78);
  const gain =
    sparse *
    (kind === 'cane' || shape.recipe.preset === 'bush_3'
      ? 0.43
      : aspen || shape.recipe.preset.startsWith('pine')
        ? 0.27
        : slender
          ? 0.14
          : 0);
  const extent =
    height *
    (shape.recipe.preset === 'weeping_willow' ? 0.52 : 1) *
    (1 + Math.min(0.16, Math.max(0, (cards - 275) / 4800))) *
    Math.min(
      slender ? 0.155 : aspen ? 0.17 : shape.evergreen ? 0.205 : 0.275,
      Math.pow(Math.max(1, cards) / 224, 0.12) *
        Math.sqrt(
          (shape.recipe.preset === 'cypress' || shape.recipe.preset === 'lombardy_poplar'
            ? 1.4
            : shape.evergreen
              ? 4.6
              : 6.4) / Math.max(1, cards),
        ),
    ) *
    Math.sqrt(shape.recipe.leaves * shape.recipe.spread);
  for (let i = 0; i < cards; i++) {
    const s = chosen[i];
    patch = (i + seed) % 4;
    shade = succulent ? 0 : variance(i);
    const size = firstFlush
      ? s.size * leafSize * (1 + shade * 0.35)
      : succulent
        ? height * (shape.recipe.preset === 'barrel_cactus' ? 0.15 : 0.06)
        : leafSize *
          (1 + gain) *
          (flatCards ? (shape.recipe.preset.startsWith('pine') ? 1.29 : 1.13) : 1) *
          (1 + 0.38 * shade) *
          extent *
          (shape.evergreen ? 1.23 - (0.55 * s.point.y) / height : 1) *
          (0.84 + 0.25 * Math.min(1, s.size / (height * 0.06)));
    const right = new V(1, 0, 0).applyQuaternion(s.rotation),
      up = new V(0, 1, 0).applyQuaternion(s.rotation);
    up.applyAxisAngle(right, shade * 0.61);
    const root = firstFlush
      ? s.point
      : slender
        ? attach(s.point)
        : s.point.clone().multiply(new V(1 - 0.43 * gain, 1, 1 - 0.43 * gain));
    if (slender) {
      up.subVectors(s.point, root)
        .addScaledVector(new V(0, 1, 0), size * 0.42)
        .normalize();
      right.addScaledVector(up, -right.dot(up)).normalize();
    }
    const forward = right.clone().cross(up),
      base = positions.length / 3;
    for (let k = 0; k <= cols; k++)
      for (let j = 0; j < 2; j++) {
        const u = k / cols;
        const p = root
          .clone()
          .addScaledVector(right, (u - 0.5) * size)
          .addScaledVector(up, (j - (slender || firstFlush ? 0 : 0.32)) * size)
          .addScaledVector(
            forward,
            cols === 2 && k === 1 ? size * (firstFlush ? 0.1 : 0.34) * (slender || firstFlush ? j : 1) : 0,
          );
        p.y = Math.max(0.01, p.y);
        const n = new V(p.x, p.y - height * 0.57, p.z).normalize();
        n.addScaledVector(p.clone().sub(s.point).normalize(), 0.48).addScaledVector(up, 0.18).normalize();
        vertex(p, n, u, j, 1);
      }
    for (let k = 0; k < cols; k++) {
      const a = base + 2 * k;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    if (i % 40 === 0) yield 'leaf cards';
  }
  const g = new BufferGeometry();
  for (const [key, values, width] of [
    ['position', positions, 3],
    ['normal', normals, 3],
    ['color', color, 3],
    ['uv', uv, 2],
    ['aFoliage', fol, 4],
  ] as const)
    g.setAttribute(key, new Float32BufferAttribute(values, width));
  g.setIndex(indices);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
