/*! Derived from EZ-Tree 1.1.0 (dcf309b), Copyright (c) 2024 Daniel Greenheck. MIT. See ASSETS_CREDITS.md. */
import { BufferGeometry, Float32BufferAttribute, Vector3 as V } from 'three/webgpu';
import type { Steps } from '../../core/steps';
import { family } from './kinds';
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
  let shade = 0;
  function vertex(p: V, n: V, u: number, v: number, leaf: number) {
    const h = Math.max(0, Math.min(1, p.y / height)),
      d = Math.hypot(p.x, p.z) / height;
    const ao = Math.min(1, 0.29 + h * 0.49 + d * 1.16 + (leaf ? n.y * 0.12 : 0));
    positions.push(p.x, p.y, p.z);
    normals.push(n.x, n.y, n.z);
    uv.push(u, v);
    color.push(ao * (1 + shade * 0.43), ao * (1 + shade * 0.17), ao * (1 - shade * 0.2));
    fol.push(leaf, h, Math.min(1, d * 2 + h * 0.27), ao);
  }
  const kind = family(shape.recipe.preset),
    succulent = kind === 'cactus';
  const woody = sprigs.length ? Math.floor(budget * (succulent ? 0.88 : kind === 'frond' ? 0.19 : 0.36)) : budget;
  const orderBySize = [...limbs].sort((a, b) => a.order - b.order);
  const rings = orderBySize.reduce((n, l) => n + l.sections.length - 1, 0);
  for (let i = 0; i < limbs.length; i++) {
    const { order, sections, sides, ribs = 0, flat = 1 } = orderBySize[i];
    const left = woody - indices.length / 3;
    if (left < 6) break;
    const around =
      flat < 1 && woody < limbs.length * 24
        ? 3
        : succulent
          ? Math.max(
              3,
              Math.min(
                sides,
                (ribs && budget >= 1200) || Math.floor(woody / (rings * 2)) >= sides
                  ? sides
                  : Math.floor(Math.sqrt(woody / (limbs.length * 2))),
              ),
            )
          : Math.min(sides, order === 0 ? (budget > 1000 ? 8 : 4) : budget > 2000 ? 5 : 3);
    const steps = Math.min(
      sections.length - 1,
      Math.floor(left / (2 * around)),
      succulent
        ? Math.max(flat < 1 ? 2 : 1, Math.floor(woody / (limbs.length * 2 * around)))
        : order === 0
          ? Math.max(3, Math.floor(Math.sqrt(budget) / 4))
          : Math.max(1, Math.floor(budget / 1400)),
    );
    if (!steps) break;
    for (let j = 0; j <= steps; j++) {
      const s = sections[Math.round((j * (sections.length - 1)) / steps)];
      for (let k = 0; k <= around; k++) {
        const a = (k / around) * 2 * Math.PI,
          n = new V(Math.cos(a), 0, Math.sin(a) / flat).normalize().applyQuaternion(s.rotation),
          rib = ribs && around === 2 * ribs && k % 2 ? 0.86 : 1,
          offset = new V(Math.cos(a), 0, Math.sin(a) * flat).applyQuaternion(s.rotation);
        const index = positions.length / 3;
        vertex(
          s.point.clone().addScaledVector(offset, s.radius * rib),
          n,
          k / around,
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
  const strips = sprigs.filter((s) => s.ribbon),
    clusters = sprigs.filter((s) => !s.ribbon);
  const stripBudget = (budget - indices.length / 3) * (clusters.length ? 0.72 : 1);
  const stripCount = Math.min(strips.length, Math.floor(stripBudget / (kind === 'frond' ? 6 : 4)));
  for (let i = 0; i < stripCount; i++) {
    const s = strips[Math.floor((i * strips.length) / stripCount)],
      path = s.ribbon!;
    const steps = Math.min(path.length - 1, Math.floor(stripBudget / (2 * stripCount)));
    shade = variance(i);
    const right = new V(1, 0, 0)
      .applyQuaternion(s.rotation)
      .applyAxisAngle(new V(0, 1, 0), shade * 0.24)
      .multiplyScalar(leafSize * (1 + shade * 0.33));
    for (let j = 0; j <= steps; j++) {
      const v = j / steps,
        p = path[Math.round(v * (path.length - 1))];
      const tangent = path[Math.min(path.length - 1, Math.round(v * (path.length - 1)) + 1)]
        .clone()
        .sub(path[Math.max(0, Math.round(v * (path.length - 1)) - 1)])
        .normalize();
      const normal = tangent.cross(right).normalize();
      if (normal.y < 0) normal.negate();
      const base = positions.length / 3;
      for (let k = 0; k <= 1; k++) {
        vertex(
          p
            .clone()
            .addScaledVector(
              right,
              (k - 0.5) *
                s.size *
                (kind === 'frond' ? 1 : 1.15 - 0.97 * v ** 3) *
                Math.min(2.6, Math.sqrt(strips.length / stripCount)),
            ),
          normal,
          k,
          v,
          1,
        );
        fol[fol.length - 2] = v * 1.7;
        if (s.dry) {
          color[color.length - 2] *= 0.5;
          color[color.length - 1] *= 0.43;
        }
      }
      if (j) indices.push(base - 2, base - 1, base, base, base - 1, base + 1);
    }
    if (i % 30 === 0) yield 'shoots';
  }
  const cards = Math.min(clusters.length, Math.floor((budget - indices.length / 3) / 4));
  const extent =
    height *
    Math.min(
      shape.evergreen ? 0.235 : 0.297,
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
    const s = clusters[Math.floor(((i + 0.5) * clusters.length) / cards)];
    shade = succulent ? 0 : variance(i);
    const size = succulent
      ? height * (shape.recipe.preset === 'barrel_cactus' ? 0.15 : 0.06)
      : leafSize *
        (1 + 0.38 * shade) *
        extent *
        (shape.evergreen ? 1.23 - (0.55 * s.point.y) / height : 1) *
        (0.84 + 0.25 * Math.min(1, s.size / (height * 0.06)));
    const right = new V(1, 0, 0).applyQuaternion(s.rotation),
      up = new V(0, 1, 0).applyQuaternion(s.rotation);
    up.applyAxisAngle(right, shade * 0.61);
    const forward = right.clone().cross(up),
      base = positions.length / 3;
    const cols = 2;
    for (let k = 0; k <= cols; k++)
      for (let j = 0; j < 2; j++) {
        const u = k / cols;
        const p = s.point
          .clone()
          .addScaledVector(right, (u - 0.5) * size)
          .addScaledVector(up, (j - 0.32) * size)
          .addScaledVector(forward, k === 1 ? size * 0.34 : 0);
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
