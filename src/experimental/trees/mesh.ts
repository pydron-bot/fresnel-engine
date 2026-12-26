/*! Derived from EZ-Tree 1.1.0 (dcf309b), Copyright (c) 2024 Daniel Greenheck. MIT, https://github.com/dgreenheck/ez-tree/blob/dcf309bd86bd521083d9c70f01f2de45fdc7c457/LICENSE */
import { BufferGeometry, Float32BufferAttribute, Vector3 as V } from 'three/webgpu';
import type { Steps } from '../../core/steps';
import { woodPlan, sectionAt, crown } from './detail';
import { family, seedling } from './kinds';
import type { TreeShape } from './grow';

/** Move the leaves that touch neither wood nor others that are held, just far enough to touch. */
function* join(roots: V[], sizes: number[], wood: [V, V][]): Steps<void> {
  const reach = 0.24;
  // How far each one is from touching what is held already, and the point that it would touch.
  const gap = new Float64Array(roots.length).fill(Infinity),
    [hx, hy, hz] = [gap.slice(), gap.slice(), gap.slice()];
  const held: number[] = [];
  let loose: number[] = [];
  // Start, direction and one over the squared length of every chord.
  const chords = new Float64Array(wood.length * 7);
  for (const [i, [a, b]] of wood.entries()) {
    const d = b.clone().sub(a);
    chords.set([a.x, a.y, a.z, d.x, d.y, d.z, 1 / Math.max(1e-15, d.lengthSq())], i * 7);
  }
  for (const [i, { x, y, z }] of roots.entries()) {
    const near = reach * sizes[i];
    let best = Infinity;
    for (let c = 0; c < chords.length && best > near * near; c += 7) {
      const px = x - chords[c],
        py = y - chords[c + 1],
        pz = z - chords[c + 2],
        dx = chords[c + 3],
        dy = chords[c + 4],
        dz = chords[c + 5];
      const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) * chords[c + 6]));
      const d = (px - t * dx) ** 2 + (py - t * dy) ** 2 + (pz - t * dz) ** 2;
      if (d >= best) continue;
      best = d;
      hx[i] = chords[c] + t * dx;
      hy[i] = chords[c + 1] + t * dy;
      hz[i] = chords[c + 2] + t * dz;
    }
    gap[i] = Math.sqrt(best) - near;
    (gap[i] > 0 ? loose : held).push(i);
    if (i % 40 === 0) yield 'joints';
  }
  while (loose.length) {
    if (!held.length) {
      // Nothing more touches. Bring the nearest one over.
      const i = loose.reduce((a, b) => (gap[b] < gap[a] ? b : a)),
        p = roots[i];
      if (gap[i] < Infinity) {
        const far = gap[i] / (gap[i] + reach * sizes[i]);
        p.set(p.x + (hx[i] - p.x) * far, p.y + (hy[i] - p.y) * far, p.z + (hz[i] - p.z) * far);
      }
      gap[i] = 0;
      loose = loose.filter((k) => k !== i);
      held.push(i);
    }
    const k = held.pop()!,
      { x, y, z } = roots[k];
    let left = 0;
    for (const i of loose) {
      const p = roots[i],
        // Two cards of different size touch by the mean of both.
        d = Math.sqrt((p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2) - reach * sizes[k];
      if (d - reach * sizes[i] < gap[i]) {
        gap[i] = d - reach * sizes[i];
        const to = Math.max(0, d) / Math.max(1e-15, d + reach * sizes[k]);
        hx[i] = x + (p.x - x) * (1 - to);
        hy[i] = y + (p.y - y) * (1 - to);
        hz[i] = z + (p.z - z) * (1 - to);
      }
      if (gap[i] > 0) loose[left++] = i;
      else held.push(i);
    }
    loose.length = left;
    if (held.length % 40 === 0) yield 'joints';
  }
}

// Keep the parent before any fork. Spend the remaining triangles on evenly spaced sprigs
// from the whole breadth-first skeleton, never just the first side of the crown.
// Gain makes the leaves larger or smaller than the budget asks for. Hanging strands become hardly wider, as they
// would look like ribbons.
export function* mesh(shape: TreeShape, budget: number, gain = 1): Steps<BufferGeometry> {
  const { limbs, sprigs, height } = shape;
  const positions: number[] = [],
    normals: number[] = [],
    uv: number[] = [],
    color: number[] = [],
    fol: number[] = [],
    indices: number[] = [];
  const { variation, seed } = shape.recipe,
    leafSize = shape.recipe.leafSize * gain;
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
  const slender = shape.recipe.preset === 'cypress' || shape.recipe.preset === 'lombardy_poplar';
  const quads = Math.floor(budget / 2);
  // A young tree has few leaf cards. With rows to spare each one is curled, as the fold down the middle of a flat
  // card shows as a straight line that looks cut.
  const rows =
    strips.length || succulent || slender || firstFlush
      ? 1
      : Math.min(3, Math.max(1, Math.floor((quads * 0.6) / Math.max(1, clusters.length) / 2)));
  const wood = Math.max(
    Math.floor(quads * (succulent ? 0.88 : kind === 'frond' ? 0.22 : 0.33)),
    strips.length ? 0 : quads - clusters.length * 2 * rows,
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
        // With few sides a round stem would look thinner than it is.
        const round = succulent && !ridged ? Math.PI / around / Math.sin(Math.PI / around) : 1;
        vertex(
          s.point.clone().addScaledVector(offset, s.radius * round * rib * flute * (flat < 1 && steps === 2 ? 1.27 : 1)),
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
  // Far away a hanging strand is a single quad, as many narrow ones look better than a few broad ones.
  const stripCount = Math.min(
    strips.length,
    Math.floor(stripBudget / (kind === 'frond' ? 3 : budget <= 300 ? 1 : 2)),
  );
  const ribbons = crown(strips, stripCount);
  /** How wide a strand is, as a multiple of its size. */
  const broad = Math.min(
    4.1,
    Math.sqrt(strips.length / stripCount) * (stripCount < 70 && kind !== 'frond' ? 1.47 : 1),
  );
  // What this level draws of the wood, and later of the hanging strands. Leaves far from all of it would float.
  const drawn: [V, V][] = [];
  for (const { limb, steps } of plan)
    for (let i = 0; i < steps; i++)
      drawn.push([sectionAt(limb, i / steps).point, sectionAt(limb, (i + 1) / steps).point]);
  const tops = ribbons.slice(0, stripCount).map((s) => s.ribbon![0].clone());
  if (kind !== 'frond')
    yield* join(
      tops,
      ribbons.slice(0, stripCount).map((s) => s.size * broad),
      drawn,
    );
  let stripLeft = stripBudget;
  for (let i = 0; i < stripCount; i++) {
    const s = kind === 'frond' ? strips[Math.floor((i * strips.length) / stripCount)] : ribbons[i],
      path = s.ribbon!;
    // Where it hangs once it has been moved to something that holds it.
    const shift = kind === 'frond' ? new V() : tops[i].clone().sub(path[0]);
    drawn.push([path[0].clone().add(shift), path[3].clone().add(shift)]);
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
        p = path[Math.floor(t)]
          .clone()
          .lerp(path[Math.ceil(t)], t % 1)
          .add(shift);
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
                (kind === 'frond' ? 1 : Math.min(1.25, gain) / gain) *
                (kind === 'frond' ? 1 : 1.15 - (stripCount < 70 ? 0.69 : 0.97) * v ** 3) *
                broad,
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
  const cards = Math.min(clusters.length, Math.floor((budget - indices.length / 3) / (2 * cols * rows)));
  const chosen = crown(clusters, cards);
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
  const fuller =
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
  const sizes = chosen.slice(0, cards).map((s, i) => {
    const shade = succulent ? 0 : variance(i);
    return firstFlush
      ? s.size * leafSize * (1 + shade * 0.35)
      : succulent
        ? height * (shape.recipe.preset === 'barrel_cactus' ? 0.15 : 0.06)
        : leafSize *
          (1 + fuller) *
          (flatCards ? (shape.recipe.preset.startsWith('pine') ? 1.29 : 1.13) : 1) *
          (1 + 0.38 * shade) *
          extent *
          (shape.evergreen ? 1.23 - (0.55 * s.point.y) / height : 1) *
          (0.84 + 0.25 * Math.min(1, s.size / (height * 0.06)));
  });
  const roots = chosen
    .slice(0, cards)
    .map(({ point }) =>
      firstFlush
        ? point
        : slender
          ? attach(point).clone()
          : point.clone().multiply(new V(1 - 0.43 * fuller, 1, 1 - 0.43 * fuller)),
    );
  if (!firstFlush && !slender && !succulent) yield* join(roots, sizes, drawn);
  // The leaves of a willow card lie on its twig. A high fold would lift them off.
  const fold = firstFlush ? 0.1 : strips.length ? 0.12 : 0.34;
  for (let i = 0; i < cards; i++) {
    const s = chosen[i],
      size = sizes[i],
      root = roots[i];
    patch = (i + seed) % 4;
    shade = succulent ? 0 : variance(i);
    const right = new V(1, 0, 0).applyQuaternion(s.rotation),
      up = new V(0, 1, 0).applyQuaternion(s.rotation);
    up.applyAxisAngle(right, shade * 0.61);
    if (slender) {
      up.subVectors(s.point, root)
        .addScaledVector(new V(0, 1, 0), size * 0.42)
        .normalize();
      right.addScaledVector(up, -right.dot(up)).normalize();
    }
    const forward = right.clone().cross(up),
      base = positions.length / 3;
    for (let k = 0; k <= cols; k++)
      for (let j = 0; j <= rows; j++) {
        const u = k / cols,
          v = j / rows;
        const p = root
          .clone()
          .addScaledVector(right, (u - 0.5) * size)
          .addScaledVector(up, (v - (slender || firstFlush ? 0 : 0.32)) * size)
          .addScaledVector(
            forward,
            cols === 2 && k === 1 ? size * fold * (slender || firstFlush ? j : 1) : 0,
          );
        // The tip and the foot curl back, and the fold wanders from side to side.
        if (rows > 1) p.addScaledVector(forward, -0.9 * (v - 0.45) ** 2 * size);
        if (rows > 1 && k === 1) p.addScaledVector(right, (j % 2 ? 0.09 : -0.09) * size);
        p.y = Math.max(0.01, p.y);
        const n = new V(p.x, p.y - height * 0.57, p.z).normalize();
        n.addScaledVector(p.clone().sub(slender ? s.point : root).normalize(), 0.48).addScaledVector(up, 0.18).normalize();
        vertex(p, n, u, v, 1);
      }
    for (let k = 0; k < cols; k++)
      for (let j = 0; j < rows; j++) {
        const a = base + (rows + 1) * k + j,
          b = a + rows + 1;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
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
