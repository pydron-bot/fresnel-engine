/**
 * What a body weighs, worked out from its own shape: volume, mass, center, inertia and thickness of each of the 21
 * parts of DMS.
 *
 * The surface is closed, so its inside is filled with small cubes. Each cube goes with the parts the nearest point of
 * the skin goes with, in the same shares: flesh between two bones is split as the skin there is. Densities by part are
 * Dempster's (1955), as Winter lists them.
 */
import { ARTICULATED_BODY as B, type ArticulatedMeasures } from '../../physics/articulatedBody';
import { carry, multiply } from './bodyModel';
import type { MeasuredPerson } from './measuredPerson';

/** kg per liter. The trunk's includes the air in the lungs. */
const DENSITY: Record<number, number> = {
  [B.PELVIS]: 1.03, [B.SPINE]: 1.03, [B.CHEST]: 1.03, [B.CLAVICLE_L]: 1.03, [B.CLAVICLE_R]: 1.03, [B.NECK]: 1.11, [B.HEAD]: 1.11,
  [B.UPPER_ARM_L]: 1.07, [B.UPPER_ARM_R]: 1.07, [B.LOWER_ARM_L]: 1.13, [B.LOWER_ARM_R]: 1.13, [B.HAND_L]: 1.16, [B.HAND_R]: 1.16,
  [B.THIGH_L]: 1.05, [B.THIGH_R]: 1.05, [B.SHIN_L]: 1.09, [B.SHIN_R]: 1.09, [B.FOOT_L]: 1.1, [B.FOOT_R]: 1.1, [B.TOE_L]: 1.1, [B.TOE_R]: 1.1,
};

export interface MeasuredBodyPart {
  /** kg. */
  mass: number;
  /** Center of mass in the world, standing at rest, meters. */
  com: [number, number, number];
  /** About the center, along the axes the part has at rest, kg m². */
  inertia: [number, number, number];
  /** Largest of the three mixed terms against the smallest of the inertia: near 0 when the axes fit the part. */
  tilt: number;
  /** Half the room its surface takes along the axes, without the outermost twentieth, meters. */
  half: [number, number, number];
}

export interface MeasuredBody {
  /** Liters: the mesh's own, exact. */
  volume: number;
  mass: number;
  parts: MeasuredBodyPart[];
  /** The skin where it stands, meters: x y z for each point. */
  skin: Float64Array;
  /** The part each point of the skin goes with most. */
  owner: Uint8Array;
}

/** `cube` is the edge of the cubes in centimeters. */
export function measureBody(person: MeasuredPerson, cube = 1.5): MeasuredBody {
  const m = person.model, points = m.points, faces = m.faces;
  const out = m.skin(person.bind, person.surface) as Float64Array;
  // Shares of the parts at each point.
  const share = new Float32Array(points * B.COUNT), owner = new Uint8Array(points), spine0 = m.joint('c_spine0'), spine2 = m.joint('c_spine2');
  for (let p = 0; p < points; p++) {
    for (let k = p * 4; k < p * 4 + 4; k++) {
      const j = m.skinJoint[k], w = m.skinWeight[k];
      if (j === spine0) { share[p * B.COUNT + B.PELVIS] += w / 2; share[p * B.COUNT + B.SPINE] += w / 2; }
      else if (j === spine2) { share[p * B.COUNT + B.SPINE] += w / 2; share[p * B.COUNT + B.CHEST] += w / 2; }
      else share[p * B.COUNT + person.part[j]] += w;
    }
    for (let b = 1; b < B.COUNT; b++) if (share[p * B.COUNT + b] > share[p * B.COUNT + owner[p]]) owner[p] = b;
  }

  // Volume of the closed surface.
  let volume = 0;
  for (let i = 0; i < faces.length; i += 3) {
    const a = faces[i] * 3, b = faces[i + 1] * 3, c = faces[i + 2] * 3;
    volume += out[a] * (out[b + 1] * out[c + 2] - out[b + 2] * out[c + 1]) + out[a + 1] * (out[b + 2] * out[c] - out[b] * out[c + 2]) + out[a + 2] * (out[b] * out[c + 1] - out[b + 1] * out[c]);
  }
  volume /= 6000;

  // Where each of the skin's points goes from the rig's rest to standing: the same blend moves the cubes under it.
  const n = m.joints.length, move = new Float64Array(n * 8), posed = new Float64Array(points * 3);
  const rest = new Float64Array(B.COUNT * 4);
  for (let b = 0; b < B.COUNT; b++) rest[b * 4 + 3] = 1;
  // With the fingers stretched, however they are held now: a body weighs the same either way.
  const { fingers } = person;
  person.close(0);
  person.pose(rest, ...person.offsets.hips);
  person.close(fingers);
  for (let j = 0; j < n; j++) {
    // now · bind⁻¹
    const s = person.bind, o = j * 8, q = [-s[o + 3], -s[o + 4], -s[o + 5], s[o + 6]], size = 1 / s[o + 7], from = [0, 0, 0, ...q, size], v = [0, 0, 0];
    carry(from, 0, -s[o], -s[o + 1], -s[o + 2], v, 0);
    carry(person.states, o, v[0], v[1], v[2], move, o);
    multiply(person.states, o + 3, q, 0, move, o + 3);
    move[o + 7] = person.states[o + 7] * size;
  }
  const v = [0, 0, 0];
  const go = (p: number, x: number, y: number, z: number, to: Float64Array | number[], at: number): void => {
    to[at] = to[at + 1] = to[at + 2] = 0;
    for (let k = p * 4; k < p * 4 + 4; k++) { const w = m.skinWeight[k]; if (!w) continue; carry(move, m.skinJoint[k] * 8, x, y, z, v, 0); to[at] += w * v[0]; to[at + 1] += w * v[1]; to[at + 2] += w * v[2]; }
  };
  for (let p = 0; p < points; p++) go(p, out[p * 3], out[p * 3 + 1], out[p * 3 + 2], posed, p * 3);

  // Points of the skin by cell, to find the nearest.
  const cell = 5, key = (x: number, y: number, z: number): number => (Math.floor(x / cell) + 64) * 65536 + (Math.floor(y / cell) + 64) * 256 + Math.floor(z / cell) + 64, cells = new Map<number, number[]>();
  for (let p = 0; p < points; p++) { const k = key(out[p * 3], out[p * 3 + 1], out[p * 3 + 2]); (cells.get(k) ?? cells.set(k, []).get(k)!).push(p); }
  const nearest = (x: number, y: number, z: number): number => {
    let best = -1, d = Infinity;
    for (let ring = 0; ring < 9 && d > ((ring - 1) * cell) ** 2; ring++) for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) for (let k = -ring; k <= ring; k++) {
      if (Math.max(Math.abs(i), Math.abs(j), Math.abs(k)) !== ring) continue;
      for (const p of cells.get(key(x + i * cell, y + j * cell, z + k * cell)) ?? []) { const e = (out[p * 3] - x) ** 2 + (out[p * 3 + 1] - y) ** 2 + (out[p * 3 + 2] - z) ** 2; if (e < d) { d = e; best = p; } }
    }
    return best;
  };

  // Rays along z through a grid: in at one surface, out at the next.
  const columns = new Map<number, number[]>(), shift = cube * 0.4137;
  for (let i = 0; i < faces.length; i += 3) {
    const a = faces[i] * 3, b = faces[i + 1] * 3, c = faces[i + 2] * 3, ax = out[a], ay = out[a + 1], bx = out[b], by = out[b + 1], cx = out[c], cy = out[c + 1], area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (!area) continue;
    for (let gx = Math.ceil((Math.min(ax, bx, cx) - shift) / cube); gx * cube + shift <= Math.max(ax, bx, cx); gx++) for (let gy = Math.ceil((Math.min(ay, by, cy) - shift) / cube); gy * cube + shift <= Math.max(ay, by, cy); gy++) {
      const x = gx * cube + shift, y = gy * cube + shift, u = ((bx - x) * (cy - y) - (cx - x) * (by - y)) / area, w = ((cx - x) * (ay - y) - (ax - x) * (cy - y)) / area, t = 1 - u - w;
      if (u < 0 || w < 0 || t < 0) continue;
      const k = (gx + 512) * 1024 + gy + 512;
      (columns.get(k) ?? columns.set(k, []).get(k)!).push(u * out[a + 2] + w * out[b + 2] + t * out[c + 2]);
    }
  }
  const sum = Array.from({ length: B.COUNT }, () => ({ m: 0, x: 0, y: 0, z: 0, xx: 0, yy: 0, zz: 0, xy: 0, yz: 0, zx: 0 })), at = [0, 0, 0];
  let filled = 0;
  for (const [k, hits] of columns) {
    const x = (Math.floor(k / 1024) - 512) * cube + shift, y = ((k % 1024) - 512) * cube + shift;
    hits.sort((a, b) => a - b);
    for (let h = 0; h + 1 < hits.length; h += 2) {
      const long = hits[h + 1] - hits[h], many = Math.max(1, Math.round(long / cube)), each = (cube * cube * long) / many / 1000;
      for (let i = 0; i < many; i++) {
        const z = hits[h] + (long * (i + 0.5)) / many, p = nearest(x, y, z);
        go(p, x, y, z, at, 0);
        filled += each;
        for (let b = 0; b < B.COUNT; b++) {
          const s = share[p * B.COUNT + b];
          if (!s) continue;
          const w = s * each * DENSITY[b], t = sum[b];
          t.m += w; t.x += w * at[0]; t.y += w * at[1]; t.z += w * at[2];
          t.xx += w * at[0] ** 2; t.yy += w * at[1] ** 2; t.zz += w * at[2] ** 2; t.xy += w * at[0] * at[1]; t.yz += w * at[1] * at[2]; t.zx += w * at[2] * at[0];
        }
      }
    }
  }
  // The cubes don't fill it to the last drop: the mesh's own volume counts.
  const fix = volume / filled;
  let mass = 0;
  const parts = sum.map((t, b): MeasuredBodyPart => {
    const x = t.x / t.m, y = t.y / t.m, z = t.z / t.m, xx = t.xx - t.m * x * x, yy = t.yy - t.m * y * y, zz = t.zz - t.m * z * z, own = (cube / 100) ** 2 * t.m / 12;
    const inertia: [number, number, number] = [(yy + zz + 2 * own) * fix, (xx + zz + 2 * own) * fix, (xx + yy + 2 * own) * fix];
    const mixed = Math.max(Math.abs(t.xy - t.m * x * y), Math.abs(t.yz - t.m * y * z), Math.abs(t.zx - t.m * z * x)) * fix;
    const reach = [0, 1, 2].map((r) => { const d: number[] = []; for (let p = 0; p < points; p++) if (owner[p] === b) d.push(Math.abs(posed[p * 3 + r] - [x, y, z][r])); d.sort((i, j) => i - j); return d.length ? d[Math.floor(d.length * 0.95)] : 0.03; });
    mass += t.m * fix;
    return { mass: t.m * fix, com: [x, y, z], inertia, tilt: mixed / Math.min(...inertia), half: reach as [number, number, number] };
  });
  return { volume, mass, parts, skin: posed, owner };
}

/** What DMS's muscles were set for: an adult of 1.725 m and `TUNED_KG`; the average of the shapes weighs more. */
const TUNED_KG = 76.3, TUNED_M = 1.725, AVERAGE_KG = 83.1;

/**
 * How strong this build is against the adult DMS was tuned with. Muscle grows with the lean weight and pulls on levers as
 * long as the bones: of each kilogram more or less than an average person of that height has, about 0.3 is lean
 * (Forbes 1987). A `muscle` of 1 adds an eighth.
 */
export function bodyStrength(person: MeasuredPerson, of: MeasuredBody): number {
  const tall = person.height / TUNED_M, usual = AVERAGE_KG * tall;
  return Math.max(0.4, ((usual + 0.3 * (of.mass - usual)) / TUNED_KG) * tall * (1 + 0.125 * (person.build.muscle ?? 0)));
}

/**
 * The same as DMS takes it, `new ArticulatedHumanoid(undefined, undefined, bodyMeasures(person, of))`: weights, centers
 * and inertia from the shape, strength to go with them, and the balls it touches things with, moved to the middle of the
 * flesh and made as thick. `use` leaves parts of that out; the bones always have the build's lengths.
 */
export function bodyMeasures(person: MeasuredPerson, of: MeasuredBody, use: { mass?: boolean; shape?: boolean; strength?: boolean } = {}): ArticulatedMeasures {
  const { mass = true, shape = true, strength = mass } = use;
  return {
    offsets: person.offsets,
    ...(strength ? { strength: bodyStrength(person, of) } : {}),
    parts: of.parts.map((p, b) => ({
      ...(mass ? { mass: p.mass, com: p.com, inertia: p.inertia } : {}),
      ...(shape && b !== B.FOOT_L && b !== B.FOOT_R && b !== B.TOE_L && b !== B.TOE_R ? { halfSize: p.half, ball: (x: number, y: number, z: number, r: number) => ball(of, b, x, y, z, r) } : {}),
    })),
  };
}

const TRUNK: readonly number[] = [B.PELVIS, B.SPINE, B.CHEST, B.CLAVICLE_L, B.CLAVICLE_R];

/** A contact ball moved to the middle of the flesh at its height, and made as thick as that. */
function ball(of: MeasuredBody, part: number, x: number, y: number, z: number, r: number): [number, number, number, number] {
  const trunk = TRUNK.includes(part), xs: number[] = [], zs: number[] = [];
  let top = -Infinity, low = Infinity;
  for (let p = 0; p < of.owner.length; p++) {
    if (trunk ? !TRUNK.includes(of.owner[p]) : of.owner[p] !== part) continue;
    top = Math.max(top, of.skin[p * 3 + 1]);
    low = Math.min(low, of.skin[p * 3 + 1]);
    if (Math.abs(of.skin[p * 3 + 1] - y) < 0.035) { xs.push(of.skin[p * 3]); zs.push(of.skin[p * 3 + 2]); }
  }
  if (xs.length < 5) return [x, y, z, r];
  xs.sort((a, b) => a - b);
  zs.sort((a, b) => a - b);
  const end = (v: number[], t: number): number => v[Math.round((v.length - 1) * t)], wide = (end(xs, 0.97) - end(xs, 0.03)) / 2, deep = (end(zs, 0.97) - end(zs, 0.03)) / 2, mz = (end(zs, 0.97) + end(zs, 0.03)) / 2;
  if (!trunk) return [(end(xs, 0.97) + end(xs, 0.03)) / 2, y, mz, Math.max(0.02, Math.min((wide + deep) / 2, part === B.HEAD ? top - y : 1, part === B.HAND_L || part === B.HAND_R ? y - low : 1))];
  if (Math.abs(x) < 0.02) return [0, y, mz, Math.min(wide, deep)];
  // The ones at the sides reach the flank and are smaller than the one in the middle.
  const side = Math.min(wide, deep) * 0.8;
  return part === B.CLAVICLE_L || part === B.CLAVICLE_R ? [x, y, mz, Math.min(side, Math.max(0.03, top - y))] : [Math.sign(x) * (wide - side), y, mz, side];
}
