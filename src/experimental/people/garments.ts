/**
 * Clothes that lie on the body (`src/experimental/people/garments.ts`): a shirt, trousers, a coat's upper half, boots.
 * Each is the body's own skin lifted off by its thickness and cut along its hems, with the skin's own bones, so it bends
 * where the body bends and costs no draw of its own. What hangs free of the body is cloth: `clothes.ts`.
 */
import * as THREE from 'three';
import { ARTICULATED_BODY as B } from '../../physics/articulatedBody';
import type { MeasuredBody } from './bodyWeights';
import type { MeasuredPerson } from './measuredPerson';

/** All lengths in meters, on the body as it stands. */
export interface Garment {
  kind: 'top' | 'bottom' | 'shoes' | 'gloves' | 'collar' | 'belt';
  colour: THREE.ColorRepresentation;
  /** How far it stands off the skin. Default by kind, 5 to 12 mm. */
  thick?: number;
  /** `top`: how far below the waist it ends (default 0.12), above it if negative. `bottom`: how far above the sole (0.07). `shoes`: how high (0.1). `belt`: half as wide as it is (0.022). */
  hem?: number;
  /** `top`: from the shoulder down the arm; 1 is to the wrist, 0.4 a T-shirt's (default). 0: none. */
  sleeve?: number;
  /** `top`: how far up the neck, 0 to 1 (default 0.15). `collar`: the same, from the shoulders (default 1). */
  neck?: number;
}

const ARMS: Readonly<Record<number, 0 | 1>> = { [B.UPPER_ARM_L]: 0, [B.LOWER_ARM_L]: 0, [B.HAND_L]: 0, [B.UPPER_ARM_R]: 1, [B.LOWER_ARM_R]: 1, [B.HAND_R]: 1 };
/** How thick each lies on the body unless it says, m. */
export const THICK: Readonly<Record<Garment['kind'], number>> = { top: 0.006, bottom: 0.008, shoes: 0.01, gloves: 0.004, collar: 0.016, belt: 0.02 };

/** Where things are on a body that stands: what clothes are cut by. */
export interface BodyMarks {
  /** Height of the waist, the crotch, the shoulders and the chin's underside. */
  readonly waist: number;
  readonly crotch: number;
  readonly shoulder: number;
  readonly chin: number;
  /** The neck's middle, front to back, and its radius. */
  readonly neck: readonly [z: number, radius: number];
  /** Shoulder, elbow and wrist, left then right. */
  readonly arm: readonly (readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3])[];
}

export function bodyMarks(person: MeasuredPerson, of: MeasuredBody): BodyMarks {
  const o = person.offsets, at = (...names: (keyof typeof o)[]): THREE.Vector3 => names.reduce((v, n) => v.add(new THREE.Vector3(...o[n])), new THREE.Vector3());
  const chest = ['hips', 'spine', 'chest'] as const;
  const low = at(...chest, 'neck'), high = at(...chest, 'neck', 'head'), middle = (low.y + high.y) / 2;
  let radius = 0;
  for (let p = 0; p < of.owner.length; p++) if (of.owner[p] === B.NECK && of.skin[p * 3 + 1] > middle) radius = Math.max(radius, Math.abs(of.skin[p * 3]));
  return {
    neck: [low.z, radius], waist: at('hips', 'spine').y + 0.02, crotch: at('hips', 'thighL').y - 0.06, shoulder: at(...chest, 'upperArmL').y, chin: at(...chest, 'neck', 'head').y - 0.02,
    arm: (['L', 'R'] as const).map((s) => [at(...chest, `upperArm${s}`), at(...chest, `upperArm${s}`, `lowerArm${s}`), at(...chest, `upperArm${s}`, `lowerArm${s}`, `hand${s}`)] as const),
  };
}

/** How far inside the garment a spot of the skin lies, m; below 0 it is bare. */
function cover(g: Garment, marks: BodyMarks, part: number, p: THREE.Vector3): number {
  const { waist, shoulder, chin, arm, neck } = marks, side = ARMS[part];
  /** From the shoulder down the arm. */
  const down = (): number => {
    const [s, e, w] = arm[side], upper = e.clone().sub(s), fore = w.clone().sub(e), a = p.clone().sub(s).dot(upper) / upper.length();
    return part === (side ? B.UPPER_ARM_R : B.UPPER_ARM_L) ? a : upper.length() + p.clone().sub(e).dot(fore) / fore.length();
  };
  const long = (s: 0 | 1): number => arm[s][0].distanceTo(arm[s][1]) + arm[s][1].distanceTo(arm[s][2]);
  switch (g.kind) {
    case 'top': {
      if (side !== undefined) { const s = g.sleeve ?? 0.4; return s > 0 ? s * long(side) - down() : -1; }
      const collar = shoulder + (chin - shoulder) * (g.neck ?? 0.15) - Math.max(0, p.z) * 0.35;
      // Below the collar's height, or out on the shoulder, beyond the neck.
      return Math.min(p.y - (waist - (g.hem ?? 0.12)), Math.max(collar + 0.02 - p.y, Math.hypot(p.x, p.z - neck[0]) - neck[1] * 1.3), chin - p.y);
    }
    case 'bottom': return side !== undefined ? -1 : Math.min(waist + 0.015 - p.y, p.y - (g.hem ?? 0.07));
    case 'shoes': return side !== undefined ? -1 : (g.hem ?? 0.1) - p.y;
    case 'gloves': return side === undefined ? -1 : down() - long(side) + 0.02;
    case 'belt': return side !== undefined ? -1 : (g.hem ?? 0.022) - Math.abs(p.y - waist + 0.02);
    case 'collar': return side !== undefined ? -1 : Math.min(p.y - (shoulder - 0.005), shoulder + (chin - shoulder) * (g.neck ?? 1) - p.y);
  }
}

/** What a skinned mesh of the body and its clothes is made of. */
export interface DressedGeometry {
  position: Float32Array;
  normal: Float32Array;
  colour: Float32Array;
  joint: Uint16Array;
  weight: Float32Array;
  index: Uint32Array;
  /** Where each point stands, meters, and 1 on cloth: what a weave and dirt are laid out by. */
  rest: Float32Array;
  /** How far along the limb from the elbow or knee, m, how much on the inside of its bend (-1 to 1), and which: 0 and 1 the elbows, 2 and 3 the knees, -1 neither. */
  fold: Float32Array;
}

interface Corner { p: number[]; n: number[]; c: THREE.Color; j: number[]; w: number[]; r: number[]; f: number[] }

const LIMB: Readonly<Record<number, number>> = { [B.UPPER_ARM_L]: 0, [B.LOWER_ARM_L]: 0, [B.UPPER_ARM_R]: 1, [B.LOWER_ARM_R]: 1, [B.THIGH_L]: 2, [B.SHIN_L]: 2, [B.THIGH_R]: 3, [B.SHIN_R]: 3 };

/**
 * The body's faces with the clothes over them. `position` and `normal` are the skin at rest, centimeters. Skin that lies
 * well under a garment is left out: nothing pokes through, and nobody pays for it. `under`: so far below the waist hangs a
 * skirt, and nothing under it is drawn.
 */
export function dress(person: MeasuredPerson, of: MeasuredBody, position: ArrayLike<number>, normal: ArrayLike<number>, faces: ArrayLike<number>, skin: THREE.Color, garments: readonly Garment[], under = 0): DressedGeometry {
  const m = person.model, marks = bodyMarks(person, of), n = m.points, spot = new THREE.Vector3(), out: Corner[] = [], index: number[] = [];
  const depth = garments.map((g) => Float32Array.from({ length: n }, (_, p) => cover(g, marks, of.owner[p], spot.fromArray(of.skin, p * 3)))), bare = Uint8Array.from({ length: n }, (_, p) => (depth.some((d) => d[p] > 0.018) ? 0 : 1));
  // What a skirt hides, from just below its band.
  const hidden = Uint8Array.from({ length: n }, (_, p) => { const y = of.skin[p * 3 + 1]; return +(under > 0 && ARMS[of.owner[p]] === undefined && y < marks.waist - 0.03 && y > marks.waist - under); }), gone = (i: number): boolean => !!(hidden[faces[i]] && hidden[faces[i + 1]] && hidden[faces[i + 2]]);
  const o = person.offsets, knees = (['L', 'R'] as const).map((s) => [0, 1, 2].map((r) => o.hips[r] + o[`thigh${s}`][r] + o[`shin${s}`][r])), bends = [marks.arm[0][1].toArray(), marks.arm[1][1].toArray(), ...knees];
  // An elbow closes to the front, a knee to the back.
  const fold = (p: number): number[] => { const k = LIMB[of.owner[p]]; if (k === undefined) return [0, 0, -1]; const x = of.skin[p * 3] - bends[k][0], z = of.skin[p * 3 + 2] - bends[k][2]; return [of.skin[p * 3 + 1] - bends[k][1], ((k < 2 ? 1 : -1) * z) / (Math.hypot(x, z) || 1), k]; };
  const corner = (p: number, lift: number, c: THREE.Color): Corner => ({ r: [of.skin[p * 3], of.skin[p * 3 + 1], of.skin[p * 3 + 2], c === skin ? 0 : 1], f: fold(p), p: [0, 1, 2].map((r) => position[p * 3 + r] + normal[p * 3 + r] * lift * 100), n: [0, 1, 2].map((r) => normal[p * 3 + r]), c, j: [0, 1, 2, 3].map((k) => m.skinJoint[p * 4 + k]), w: [0, 1, 2, 3].map((k) => m.skinWeight[p * 4 + k]) });
  const add = (c: Corner): number => out.push(c) - 1;

  const plain = new Map<number, number>(), own = (p: number): number => { let i = plain.get(p); if (i === undefined) plain.set(p, (i = add(corner(p, 0, skin)))); return i; };
  for (let i = 0; i < faces.length; i += 3) if (!gone(i) && (bare[faces[i]] || bare[faces[i + 1]] || bare[faces[i + 2]])) index.push(own(faces[i]), own(faces[i + 1]), own(faces[i + 2]));

  garments.forEach((g, which) => {
    const d = depth[which], colour = new THREE.Color(g.colour), dark = colour.clone().multiplyScalar(0.55);
    // One worn over another stands off further.
    const lift = (p: number): number => (g.thick ?? THICK[g.kind]) + garments.slice(0, which).reduce((s, o, k) => (depth[k][p] > -0.03 && o.kind !== 'shoes' ? Math.max(s, (o.thick ?? THICK[o.kind]) + 0.001) : s), 0);
    const made = new Map<string, number>();
    const whole = (p: number, inner = false): number => { const key = `${p}${inner ? 'i' : ''}`; let i = made.get(key); if (i === undefined) made.set(key, (i = add(corner(p, inner ? 0.0005 : lift(p), inner ? dark : colour)))); return i; };
    /** Where the hem crosses an edge of a triangle. */
    const cut = (a: number, b: number, inner = false): number => {
      if (a > b) return cut(b, a, inner);
      const key = `${a}-${b}${inner ? 'i' : ''}`;
      let i = made.get(key);
      if (i !== undefined) return i;
      const t = d[a] / (d[a] - d[b]), A = corner(a, inner ? 0.0005 : lift(a), colour), C = corner(b, inner ? 0.0005 : lift(b), colour), mix = (x: number[], y: number[]): number[] => x.map((v, k) => v + (y[k] - v) * t), share = new Map<number, number>();
      A.j.forEach((j, k) => share.set(j, (share.get(j) ?? 0) + A.w[k] * (1 - t)));
      C.j.forEach((j, k) => share.set(j, (share.get(j) ?? 0) + C.w[k] * t));
      const four = [...share].sort((x, y) => y[1] - x[1]).slice(0, 4), sum = four.reduce((s, f) => s + f[1], 0);
      while (four.length < 4) four.push([0, 0]);
      made.set(key, (i = add({ r: mix(A.r, C.r), f: [...mix(A.f, C.f).slice(0, 2), A.f[2] === C.f[2] ? A.f[2] : -1], p: mix(A.p, C.p), n: mix(A.n, C.n), c: inner ? dark : colour, j: four.map((f) => f[0]), w: four.map((f) => f[1] / sum) })));
      return i;
    };
    for (let i = 0; i < faces.length; i += 3) {
      const t = [faces[i], faces[i + 1], faces[i + 2]], inside = t.map((p) => d[p] > 0), many = +inside[0] + +inside[1] + +inside[2];
      if (!many || gone(i)) continue;
      if (many === 3) { index.push(whole(t[0]), whole(t[1]), whole(t[2])); continue; }
      // Turned so that the odd one out is first.
      const k = inside.indexOf(many === 1), [a, b, c] = [t[k], t[(k + 1) % 3], t[(k + 2) % 3]], ab = cut(a, b), ac = cut(a, c), ib = cut(a, b, true), ic = cut(a, c, true);
      // The hem's edge turns in to the skin, so that the garment has a thickness.
      if (many === 1) index.push(whole(a), ab, ac, ab, ib, ac, ac, ib, ic);
      else index.push(whole(b), whole(c), ab, whole(c), ac, ab, ac, ic, ab, ab, ic, ib);
    }
  });
  const list = <T extends Float32Array | Uint16Array>(to: T, size: number, of: (c: Corner) => ArrayLike<number>): T => { out.forEach((c, i) => to.set(of(c), i * size)); return to; };
  return {
    position: list(new Float32Array(out.length * 3), 3, (c) => c.p), normal: list(new Float32Array(out.length * 3), 3, (c) => { const l = Math.hypot(...c.n) || 1; return c.n.map((v) => v / l); }), colour: list(new Float32Array(out.length * 3), 3, (c) => c.c.toArray()),
    joint: list(new Uint16Array(out.length * 4), 4, (c) => c.j), weight: list(new Float32Array(out.length * 4), 4, (c) => c.w), index: Uint32Array.from(index),
    rest: list(new Float32Array(out.length * 4), 4, (c) => c.r), fold: list(new Float32Array(out.length * 3), 3, (c) => c.f),
  };
}
