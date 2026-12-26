/*! Derived from EZ-Tree 1.1.0 (dcf309b), Copyright (c) 2024 Daniel Greenheck. MIT. See ASSETS_CREDITS.md. */
import { Vector3 as V, Quaternion as Q, Euler, BufferGeometry } from 'three/webgpu';
import { allAtOnce, type Steps } from '../../core/steps';
import { kinds, special, type Kind } from './kinds';
import { growKind } from './habits';
import { forms } from './forms';
import { mesh } from './mesh';

/** Editable tree recipe. Height is mature height in metres. Angles are radians per section. */
export interface TreeRecipe {
  preset: keyof typeof forms | Kind;
  seed: number;
  height: number;
  spread: number;
  twist: number;
  leaves: number;
  droop: number;
  age: number;
}
export type TreeTier = 'phone' | 'high';
export interface Section {
  point: V;
  rotation: Q;
  radius: number;
}
export interface Limb {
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
  const out: TreeRecipe = {
    preset,
    seed: special(preset) ? kinds[preset][1] : forms[preset].seed,
    height,
    spread: 1,
    twist: 0,
    leaves: 1,
    droop: 0,
    age: 1,
  };
  for (const name of Object.keys(limits) as Array<keyof typeof limits>) {
    const [lo, hi] = limits[name],
      v = input[name] === undefined ? out[name] : input[name]!;
    if (!Number.isFinite(v) || v < lo || v > hi || (name === 'seed' && !Number.isInteger(v)))
      throw Error(
        'Tree ' + name + ' must be between ' + lo + ' and ' + hi + (name === 'seed' ? ' in whole numbers.' : '.'),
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
// Pull the growing tip towards the nearest rail, with less influence on thicker stems.
function climb(p: V, q: Q, r: number) {
  const x = clamp(p.x, -10, 10),
    y = clamp(p.y, 0, 32);
  const a = new V(Math.round((x + 10) / 4) * 4 - 10, y, 1.3),
    b = new V(x, Math.round(y / 4) * 4, 1.3);
  const delta = (p.distanceToSquared(a) < p.distanceToSquared(b) ? a : b).sub(p);
  const d = delta.length();
  if (d > 0.001 && d < 18.2)
    q.rotateTowards(new Q().setFromUnitVectors(up, delta.normalize()), (0.014 * (1 - Math.pow(d / 18.2, 1.3))) / r);
}
function* grow(recipe: TreeRecipe): Steps<TreeShape> {
  const { preset, seed } = recipe;
  if (special(preset)) return yield* growKind(preset, recipe, stream);
  const form = forms[preset],
    vine = preset === 'trellis',
    rand = stream(seed),
    leafRand = stream(seed ^ 0x29cd);
  const limbs: Limb[] = [],
    sprigs: Sprig[] = [];
  let top = 0;
  const queue = [
    {
      point: new V(),
      rotation: new Q(),
      order: 0,
      radius: form.radius[0] as number,
      length: form.length[0] as number,
    },
  ];
  for (let n = 0; n < queue.length; n++) {
    const { point, rotation: q, order: k, radius, length } = queue[n],
      sections: Section[] = [];
    const last = k === form.levels,
      steps = form.sections[k];
    for (let i = 0; i <= steps; i++) {
      const r = Math.max(0.005, radius * (1 - ((form.evergreen || last ? 1 : form.taper[k]) * i) / steps));
      sections.push({ point: point.clone(), rotation: q.clone(), radius: r });
      top = Math.max(top, point.y);
      if (i === steps) break;
      point.addScaledVector(up.clone().applyQuaternion(q), length / steps);
      const g = form.gnarliness[k] * Math.min(3, Math.max(1, 1 / Math.sqrt(r)));
      q.multiply(
        new Q().setFromEuler(new Euler((rand() * 2 - 1) * g, form.twist[k] + recipe.twist, (rand() * 2 - 1) * g)),
      );
      const dir = up.clone().applyQuaternion(q),
        axis = dir.clone().cross(up);
      const theta = Math.atan2(axis.length(), dir.y);
      if (axis.lengthSq() > 1e-10)
        q.premultiply(
          new Q().setFromAxisAngle(axis.normalize(), clamp(form.force / r - (k ? recipe.droop : 0), -theta, theta)),
        );
      if (vine) climb(point, q, r);
    }
    limbs.push({ order: k, sections, sides: form.segments[k] });
    if (!last && !form.evergreen)
      queue.push({
        point: point.clone(),
        rotation: q.clone(),
        order: k + 1,
        radius: sections[steps].radius,
        length: form.length[k + 1],
      });
    const random = last ? leafRand : rand;
    const count = last ? Math.round(form.leaves.count * recipe.leaves) : form.children[k];
    const first = last ? form.leaves.start : form.start[k + 1],
      angle = ((last ? form.leaves.angle : form.angle[k + 1]) * Math.PI) / 180;
    const offset = random(),
      slots = Array.from({ length: count }, (_, i) => i);
    for (let i = count - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [slots[i], slots[j]] = [slots[j], slots[i]];
    }
    for (let i = 0; i < count; i++) {
      const t = first + ((1 - first) * (i + random())) / count;
      const j = Math.min(steps - 1, Math.floor(t * steps)),
        alpha = t * steps - j;
      const a = sections[j],
        b = sections[j + 1],
        p = a.point.clone().lerp(b.point, alpha);
      const spin = 2 * Math.PI * (offset + (slots[i] + random() - 0.5) / count);
      const rot = a.rotation
        .clone()
        .slerp(b.rotation, alpha)
        .multiply(new Q().setFromAxisAngle(up, spin))
        .multiply(new Q().setFromAxisAngle(across, angle));
      if (last)
        sprigs.push({
          point: p,
          rotation: rot,
          size: form.leaves.size * (1 + (2 * random() - 1) * form.leaves.sizeVariance),
        });
      else
        queue.push({
          point: p,
          rotation: rot,
          order: k + 1,
          radius: form.radius[k + 1] * (a.radius * (1 - alpha) + b.radius * alpha),
          length: form.length[k + 1] * (form.evergreen ? 1 - t : 1),
        });
    }
    if (n % 4 === 0) yield 'branch';
  }
  if (vine) {
    const rail = (a: V, b: V) => {
      const rotation = new Q().setFromUnitVectors(up, b.clone().sub(a).normalize());
      limbs.unshift({ order: 0, sides: 4, sections: [a, b].map((point) => ({ point, rotation, radius: 0.08 })) });
    };
    for (let x = -10; x <= 10; x += 4) rail(new V(x, 0, 1.3), new V(x, 32, 1.3));
    for (let y = 0; y <= 32; y += 4) rail(new V(-10, y, 1.3), new V(10, y, 1.3));
    top = Math.max(top, 32);
  }
  const height = recipe.height * recipe.age,
    scale = height / Math.max(top, 0.1);
  const lateral = scale * recipe.spread * Math.sqrt(recipe.age);
  function place(p: V) {
    p.x *= lateral;
    p.z *= lateral * (vine ? 0.4 : 1);
    p.y = Math.max(0.001, p.y * scale);
  }
  for (const l of limbs)
    for (const s of l.sections) {
      place(s.point);
      s.radius *= scale * (0.55 + 0.45 * recipe.age);
    }
  for (let i = 0; i < sprigs.length; i++) {
    const s = sprigs[i];
    place(s.point);
    s.size = clamp(s.size * scale, height * 0.02, height * 0.27);
    if (i % 128 === 0) yield 'sprig';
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

/** One deterministic skeleton and three indexed meshes, detailed first. No scene or renderer needed.
 * Owns its geometry. Dispose after removing the last instance. */
export class DesignedTree {
  /** All growth forms, including palms, canes and succulents. */
  static readonly kinds = choices;
  /** The original branching presets. */
  static readonly presets = presetNames;
  static readonly limits = limits;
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
    const lod: BufferGeometry[] = [];
    for (const budget of tier === 'phone' ? [1400, 480, 156] : [6400, 1800, 500])
      lod.push(yield* mesh(shape, budget));
    return new DesignedTree(shape, lod);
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
