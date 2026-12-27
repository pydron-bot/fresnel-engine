/*! Derived from EZ-Tree 1.1.0 (dcf309b), Copyright (c) 2024 Daniel Greenheck. MIT, https://github.com/dgreenheck/ez-tree/blob/dcf309bd86bd521083d9c70f01f2de45fdc7c457/LICENSE */
import { Vector3 as V, Quaternion as Q, Euler, BufferGeometry } from 'three/webgpu';
import { allAtOnce, type Steps } from '../../core/steps';
import { kinds, seedling, species, special, type Kind } from './kinds';
import { development, child } from './years';
import { growKind } from './habits';
import { forms } from './forms';
import { mesh } from './mesh';
import { lighter } from './fit';

/** Editable tree recipe. Height is mature height in metres. Angles are radians per section. */
export interface TreeRecipe {
  preset: keyof typeof forms | Kind;
  seed: number;
  height: number;
  spread: number;
  twist: number;
  leaves: number;
  droop: number;
  /** Height multiplier retained for the original saved recipes. */
  age: number;
  years: number;
  phoneNear: number;
  phoneMiddle: number;
  phoneFar: number;
  highNear: number;
  highMiddle: number;
  highFar: number;
  limbs: number;
  angle: number;
  bare: number;
  irregularity: number;
  lean: number;
  leafSize: number;
  variation: number;
  fronds: number;
  arch: number;
  skirt: number;
  ribs: number;
  arms: number;
  flowers: number;
}
export type TreeTier = 'phone' | 'high';
export interface Section {
  point: V;
  rotation: Q;
  radius: number;
}
export interface Limb {
  id: number;
  dead?: boolean;
  order: number;
  sections: Section[];
  sides: number;
  ribs?: number;
  flat?: number;
}
export interface Sprig {
  point: V;
  rotation: Q;
  size: number;
  ribbon?: V[];
  dry?: boolean;
}
export interface TreeShape {
  recipe: TreeRecipe;
  limbs: Limb[];
  sprigs: Sprig[];
  height: number;
  bark: 'oak' | 'birch' | 'spruce' | 'maple';
  evergreen: boolean;
}
const up = new V(0, 1, 0),
  across = new V(1, 0, 0);
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));
const limits = {
  seed: [0, 4294967295],
  height: [0.5, 30],
  spread: [0.25, 2],
  twist: [-0.6, 0.6],
  leaves: [0, 2],
  droop: [-0.25, 0.45],
  age: [0.15, 1],
  years: [1, 100],
  phoneNear: [900, 2200],
  phoneMiddle: [320, 860],
  phoneFar: [140, 300],
  highNear: [2500, 12000],
  highMiddle: [900, 2400],
  highFar: [240, 850],
  limbs: [1, 100],
  angle: [5, 155],
  bare: [0, 0.9],
  irregularity: [0, 1],
  lean: [-0.54, 0.54],
  leafSize: [0.45, 1.7],
  variation: [0, 1],
  fronds: [5, 60],
  arch: [0.1, 1.6],
  skirt: [0, 0.75],
  ribs: [6, 24],
  arms: [0, 7],
  flowers: [0, 2],
} as const;
for (const range of Object.values(limits)) Object.freeze(range);
Object.freeze(limits);
const presetNames = Object.freeze(Object.keys(forms) as TreeRecipe['preset'][]);
const choices = Object.freeze([...presetNames, ...(Object.keys(kinds) as Kind[])]);
function read(input: Partial<TreeRecipe>): TreeRecipe {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Choose a tree recipe.');
  const preset = input.preset === undefined ? 'oak_medium' : input.preset;
  if (typeof preset !== 'string' || !choices.includes(preset)) throw Error('Unknown tree preset.');
  const height = special(preset)
    ? kinds[preset][0]
    : preset.startsWith('bush')
      ? 1.8
      : preset === 'trellis'
        ? 4
        : preset.endsWith('small')
          ? 5
          : preset.endsWith('large')
            ? 14
            : 9;
  const column = preset === 'lombardy_poplar' || preset === 'cypress',
    fat = preset === 'baobab';
  const original = special(preset) ? undefined : forms[preset];
  const out: TreeRecipe = {
    preset,
    seed: special(preset) ? kinds[preset][1] : forms[preset].seed,
    height,
    spread: 1,
    twist: 0,
    leaves: 1,
    droop: 0,
    age: 1,
    phoneNear: 1400,
    phoneMiddle: 480,
    phoneFar: 156,
    highNear: 6400,
    highMiddle: 1800,
    highFar: 500,
    limbs: original?.children[0] ?? (column ? 54 : fat ? 9 : 14),
    angle: Math.round(original?.angle[1] ?? (column ? 17 : preset === 'umbrella_acacia' ? 68 : 45)),
    bare: original?.start[1] ?? (column ? 0.13 : fat ? 0.78 : 0.47),
    irregularity: 0.5,
    lean: 0,
    leafSize: 1,
    variation: 0.45,
    fronds: preset === 'coconut_palm' ? 19 : preset === 'fan_palm' ? 29 : 37,
    arch: 1,
    skirt: 0.21,
    ribs: preset === 'barrel_cactus' ? 18 : 12,
    arms: 4,
    flowers: 1,
    years: preset === 'saguaro' ? 96 : preset === 'baobab' ? 85 : 60,
  };
  for (const name of Object.keys(limits) as Array<keyof typeof limits>) {
    const [lo, hi] = limits[name],
      v = input[name] === undefined ? out[name] : input[name]!;
    if (
      !Number.isFinite(v) ||
      v < lo ||
      v > hi ||
      ((['seed', 'years', 'limbs', 'angle', 'fronds', 'ribs', 'arms'].includes(name) ||
        /^(phone|high)/.test(name)) &&
        !Number.isInteger(v))
    )
      throw Error(
        'Tree ' +
          name +
          ' must be between ' +
          lo +
          ' and ' +
          hi +
          (name === 'seed' || name === 'years' ? ' in whole numbers.' : '.'),
      );
    out[name] = v;
  }
  return out;
}
function stream(seed: number) {
  let w = (123456789 + seed) | 0,
    z = (987654321 - seed) | 0;
  return () => {
    z = (36969 * (z & 65535) + (z >> 16)) | 0;
    w = (18000 * (w & 65535) + (w >> 16)) | 0;
    return (((z << 16) + (w & 65535)) >>> 0) / 4294967296;
  };
}
// Quantize only the climbing feedback loop. A tiny difference near a rail
// can otherwise choose a different support and grow into a different vine.
const micro = (n: number) => Math.round(n * 1e6) / 1e6;
// Pull the growing tip towards the nearest rail, with less influence on thicker stems.
function climb(p: V, q: Q, r: number) {
  p.set(micro(p.x), micro(p.y), micro(p.z));
  const x = clamp(p.x, -10, 10),
    y = clamp(p.y, 0, 32);
  const a = new V(Math.round((x + 10) / 4) * 4 - 10, y, 1.3),
    b = new V(x, Math.round(y / 4) * 4, 1.3);
  const delta = (p.distanceToSquared(a) < p.distanceToSquared(b) ? a : b).sub(p);
  const d = delta.length();
  if (d > 0.001 && d < 18.2)
    q.rotateTowards(
      new Q().setFromUnitVectors(up, delta.normalize()),
      (0.014 * (1 - Math.pow(d / 18.2, 1.3))) / r,
    );
  q.set(micro(q.x), micro(q.y), micro(q.z), micro(q.w)).normalize();
}
function* grow(recipe: TreeRecipe): Steps<TreeShape> {
  const { preset, seed } = recipe;
  if (special(preset)) return yield* growKind(preset, recipe, stream);
  const form = forms[preset],
    vine = preset === 'trellis',
    stage = development(recipe),
    depth = Math.min(form.levels, recipe.years < 2 ? 0 : stage.t < 0.105 ? 1 : stage.t < 0.26 ? 2 : 3);
  const firstFlush = seedling(preset, recipe.years);
  const bush = firstFlush && preset.startsWith('bush');
  // Retain a fan of primary oak shoots between the first leaves and the
  // second order forks. A short leader with only one fork reads as two tufts.
  const oakShoots = !firstFlush && preset.startsWith('oak') ? Math.min(6, recipe.limbs) : 0;
  const ash = firstFlush && preset.startsWith('ash');
  const poplar = firstFlush && preset.startsWith('aspen');
  const limbs: Limb[] = [],
    sprigs: Sprig[] = [];
  let top = 0;
  const queue = [
    {
      point: new V(),
      rotation: new Q(),
      order: 0,
      id: 1,
      dead: false,
      radius: form.radius[0] as number,
      length: depth === 0 ? Math.max(8, form.length[0]) : (form.length[0] as number),
    },
  ];
  for (let n = 0; n < queue.length; n++) {
    const { point, rotation: q, order: k, radius, length, id, dead } = queue[n],
      sections: Section[] = [];
    const rand = stream(seed ^ Math.imul(id, 0x45d9f3b)),
      last = k === (bush ? 1 : depth),
      steps = form.sections[k];
    for (let i = 0; i <= steps; i++) {
      const r = Math.max(0.005, radius * (1 - ((form.evergreen || last ? 1 : form.taper[k]) * i) / steps));
      sections.push({ point: point.clone(), rotation: q.clone(), radius: r });
      top = Math.max(top, point.y);
      if (i === steps) break;
      point.addScaledVector(up.clone().applyQuaternion(q), length / steps);
      const g =
        form.gnarliness[k] *
        (0.2 + 1.6 * recipe.irregularity) *
        (vine ? 1 : 1 + 0.49 * stage.old) *
        Math.min(3, Math.max(1, 1 / Math.sqrt(r)));
      q.multiply(
        new Q().setFromEuler(new Euler((rand() * 2 - 1) * g, form.twist[k] + recipe.twist, (rand() * 2 - 1) * g)),
      );
      const dir = up.clone().applyQuaternion(q),
        axis = dir.clone().cross(up);
      const theta = Math.atan2(axis.length(), dir.y);
      if (axis.lengthSq() > 1e-10)
        q.premultiply(
          new Q().setFromAxisAngle(
            axis.normalize(),
            clamp(form.force / r - (k ? recipe.droop : 0), -theta, theta),
          ),
        );
      if (vine) climb(point, q, r);
    }
    limbs.push({ id, dead, order: k, sections, sides: form.segments[k] });
    if (!last && !form.evergreen)
      queue.push({
        point: point.clone(),
        id: child(id, 0),
        dead,
        rotation: q.clone(),
        order: k + 1,
        radius: sections[steps].radius,
        length: bush ? length * 0.26 : form.length[k + 1] * (firstFlush ? (recipe.years - 1) / 3 : 1),
      });
    if (firstFlush && (last || (!bush && k === 0))) {
      // Opposite ash leaves, small alternate aspen leaves, a terminal oak
      // flush or several low, outward-pointing bush leaders.
      // Retain the original leaves on the leader as side shoots unfold.
      const flush = recipe.years - 1;
      const density = k === 0 ? 1 : bush ? 1 + flush * 0.35 : flush * 0.5;
      const count = Math.round((ash ? 8 : poplar ? 11 : bush ? 6 : 9) * recipe.leaves * density);
      for (let i = 0; i < count; i++) {
        const random = stream(seed ^ Math.imul(child(id, i + 1), 0x6c8e9cf5));
        const rank = ash ? Math.floor(i / 2) / Math.ceil(count / 2) : i / count;
        const t = ash
          ? 0.35 + 0.63 * rank
          : poplar
            ? 0.18 + 0.81 * rank
            : bush
              ? 0.32 + 0.65 * rank
              : 0.64 + 0.36 * rank;
        const j = Math.floor(t * steps),
          f = t * steps - j;
        const p = sections[j].point.clone().lerp(sections[j + 1].point, f);
        const spin = ash ? (i % 2) * Math.PI + Math.floor(i / 2) * Math.PI * 0.5 : i * 2.39996 + random() * 0.13;
        const pitch = (ash ? 1.23 : poplar ? 1.06 : bush ? 0.97 : 1.43) - rank * 0.65 + recipe.droop;
        const rotation = sections[j].rotation
          .clone()
          .slerp(sections[j + 1].rotation, f)
          .multiply(new Q().setFromAxisAngle(up, spin))
          .multiply(new Q().setFromAxisAngle(across, pitch));
        sprigs.push({
          point: p,
          rotation,
          size:
            length *
            (k ? 1 : 1 - flush * 0.27) *
            (ash ? 0.37 : poplar ? 0.21 : bush ? 0.29 : 0.32) *
            (0.9 + 0.2 * random()),
        });
      }
      if (last) continue;
    }
    const count = bush
      ? Math.min(6, recipe.limbs)
      : last
        ? dead
          ? 0
          : Math.round(form.leaves.count * recipe.leaves)
        : Math.max(1, k ? 0 : oakShoots, Math.ceil((k ? form.children[k] : recipe.limbs) * stage.limbs));
    const first = bush
      ? 0.05
      : last
        ? form.leaves.start
        : k
          ? form.start[k + 1]
          : recipe.bare * (0.38 + 0.62 * stage.t);
    const angle = ((last ? form.leaves.angle : k ? form.angle[k + 1] : recipe.angle) * Math.PI) / 180;
    const offset = rand();
    for (let i = 0; i < count; i++) {
      const branch = child(id, i + 1);
      const random = stream(seed ^ Math.imul(branch, 0x6c8e9cf5));
      // A prefix of this low-discrepancy sequence fills the same crown at every age.
      const t = first + (bush ? 0.23 : 1 - first) * ((0.37 + i * 0.754877666 + random() * 0.11) % 1);
      const j = Math.min(steps - 1, Math.floor(t * steps)),
        alpha = t * steps - j;
      const a = sections[j],
        b = sections[j + 1],
        p = a.point.clone().lerp(b.point, alpha);
      const spin = 2 * Math.PI * (offset + i * 0.618033989 + recipe.irregularity * 0.164 * (random() - 0.5));
      const rot = a.rotation
        .clone()
        .slerp(b.rotation, alpha)
        .multiply(new Q().setFromAxisAngle(up, spin))
        .multiply(new Q().setFromAxisAngle(across, bush ? 0.74 : angle));
      if (last)
        sprigs.push({
          point: p,
          rotation: rot,
          size: stage.leafScale * form.leaves.size * (1 + (2 * random() - 1) * form.leaves.sizeVariance),
        });
      else
        queue.push({
          point: p,
          id: branch,
          dead: dead || random() < stage.old * 0.086,
          rotation: rot,
          order: k + 1,
          radius: form.radius[k + 1] * (a.radius * (1 - alpha) + b.radius * alpha),
          length: bush
            ? length * (0.75 + random() * 0.23)
            : form.length[k + 1] * (firstFlush ? (recipe.years - 1) / 3 : 1) * (form.evergreen ? 1 - t : 1),
        });
    }
    if (n % 4 === 0) yield 'branch';
  }
  if (vine) {
    const rail = (a: V, b: V) => {
      const rotation = new Q().setFromUnitVectors(up, b.clone().sub(a).normalize());
      limbs.unshift({
        id: -1 - limbs.filter((l) => l.id < 0).length,
        order: 0,
        sides: 4,
        sections: [a, b].map((point) => ({ point, rotation, radius: 0.08 })),
      });
    };
    for (let x = -10; x <= 10; x += 4) rail(new V(x, 0, 1.3), new V(x, 32, 1.3));
    for (let y = 0; y <= 32; y += 4) rail(new V(-10, y, 1.3), new V(10, y, 1.3));
    top = Math.max(top, 32);
  }
  const height = recipe.height * recipe.age * stage.height,
    scale = height / Math.max(top, 0.1);
  const lateral = scale * (bush ? 0.58 : stage.width) * recipe.spread * Math.sqrt(recipe.age);
  function place(p: V) {
    p.x *= lateral;
    p.z *= lateral * (vine ? 0.4 : 1);
    p.y = Math.max(0.001, p.y * scale);
    p.x += p.y * Math.tan(recipe.lean);
  }
  for (const l of limbs)
    for (const s of l.sections) {
      place(s.point);
      s.radius *= scale * stage.girth * (0.55 + 0.45 * recipe.age);
    }
  for (let i = 0; i < sprigs.length; i++) {
    const s = sprigs[i];
    place(s.point);
    s.size = clamp(s.size * scale, height * 0.02, height * (firstFlush ? 0.51 : 0.27));
    if (i % 128 === 0) yield 'sprig';
  }
  // Fill the juvenile leader with staggered whorls until the long
  // secondary branches close over them. Lower whorls spread furthest.
  if (preset.startsWith('pine') && recipe.years < 32 && recipe.leaves > 0) {
    const retain = clamp((recipe.years - 15) / 17, 0, 1);
    sprigs.length = Math.floor(sprigs.length * retain);
    const n = Math.ceil(330 * recipe.leaves * (1 - retain));
    for (let i = 0; i < n; i++) {
      const rand = stream(seed ^ Math.imul(i + 1, 0x6c8e9cf5));
      const t = (i + rand()) / n,
        y = 0.09 + 0.87 * t;
      const a = i * 2.39996 + recipe.twist * t;
      const r = height * recipe.spread * (0.022 + 0.18 * (1 - t)) * (0.2 + 0.8 * rand());
      const point = new V(Math.sin(a) * r + Math.tan(recipe.lean) * y * height, y * height, Math.cos(a) * r);
      const rotation = new Q().setFromEuler(new Euler(1.31 - t * 0.8 + recipe.droop, a, rand() - 0.5, 'YXZ'));
      sprigs.push({ point, rotation, size: height * 0.06 });
      if (i % 96 === 0) yield 'whorl';
    }
  }
  return {
    recipe,
    limbs,
    sprigs,
    height,
    evergreen: form.evergreen,
    bark: form.evergreen
      ? 'spruce'
      : preset.startsWith('aspen')
        ? 'birch'
        : preset.startsWith('ash')
          ? 'maple'
          : 'oak',
  };
}

/** Let every trunk and cane begin below the ground, in the direction it leaves it. On a slope, or where it leans,
 * its open end would show otherwise. What stands above the ground stays as it is. */
function sink({ limbs, height }: TreeShape) {
  for (const { id, order, sections } of limbs) {
    const foot = sections[0].point,
      next = sections.find((s) => s.point.y > foot.y + 0.03 * height)?.point;
    // The bars of a trellis have numbers below zero.
    if (order || id < 0) continue;
    const depth = Math.min(2 * sections[0].radius + 0.7 * Math.hypot(foot.x, foot.z), 0.12 * height);
    const way = next ? next.clone().sub(foot) : up;
    foot.addScaledVector(way, -depth / way.y);
    // A young palm has no trunk yet. Its base comes to a point under the leaves, or a slope would lay it bare.
    if (!next) for (const s of sections.slice(1)) s.radius *= 0.2;
  }
}

/** One deterministic skeleton and three indexed meshes, detailed first. No scene or renderer needed.
 * Owns its geometry. Dispose after removing the last instance. */
export class DesignedTree {
  /** All growth forms, including palms, canes and succulents. */
  static readonly kinds = choices;
  /** The original branching presets. */
  static readonly presets = presetNames;
  static readonly limits = limits;
  /** Raised when a recipe can change shape. Earlier meshes stay intact until explicitly regrown. */
  static readonly generation = 2;
  /** Last affected year of each species in the generation 1 → 2 change. */
  private static readonly changedThrough: Readonly<Record<string, number>> = {
    oak: 46,
    baobab: 47,
    cypress: 43,
    pine: 31,
    lombardy_poplar: 20,
    birch: 19,
    weeping_willow: 17,
    cherry_blossom: 17,
    ash: 3,
    aspen: 3,
    bush: 3,
    trellis: 100,
  };
  static compatible(generation: number, recipe: TreeRecipe) {
    return (
      generation === DesignedTree.generation ||
      (generation === 1 &&
        DesignedTree.generation === 2 &&
        recipe.years > (DesignedTree.changedThrough[species(recipe.preset)] ?? 0))
    );
  }
  /** Fill defaults and validate all imported controls before allocating the skeleton. */
  static recipe(input: Partial<TreeRecipe> = {}) {
    return read(input);
  }
  private constructor(
    readonly shape: TreeShape,
    readonly lod: BufferGeometry[],
  ) {}
  /** Bounded growth and meshing slices. Drain with inSteps to yield between frames. */
  static *steps(input: Partial<TreeRecipe>, tier: TreeTier = 'phone'): Steps<DesignedTree> {
    if (tier !== 'phone' && tier !== 'high') throw Error('Unknown tree quality.');
    const shape = yield* grow(read(input));
    sink(shape);
    const r = shape.recipe;
    const [first, ...rest] =
      tier === 'phone' ? [r.phoneNear, r.phoneMiddle, r.phoneFar] : [r.highNear, r.highMiddle, r.highFar];
    const near = yield* mesh(shape, first);
    return new DesignedTree(shape, [near, ...(yield* lighter(shape, near, rest))]);
  }
  /** Synchronous build for offline tools. */
  static build(input: Partial<TreeRecipe>, tier: TreeTier = 'phone') {
    return allAtOnce(this.steps(input, tier));
  }
  /** Triangle count in each of three geometry levels, excluding the two-triangle distant sprite. */
  get triangles() {
    return this.lod.map((g) => g.index!.count / 3);
  }
  dispose() {
    for (const g of this.lod) g.dispose();
  }
}
