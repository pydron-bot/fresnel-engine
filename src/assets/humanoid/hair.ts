/**
 * Hair for the heads whose face moves (`src/assets/humanoid/hair.ts`): eight cuts as solid shapes, a shell that sits on the
 * skull and big locks over it. All cuts have the same number of corners joined in the same way, so one mesh serves all of
 * them and a cut is only another table of places. Worked out from numbers, millimetres about the skull's centre for a
 * head of `FACE_HEAD`; the soft hairline under it is painted on the scalp (`livelyFaces.ts`).
 */
import * as THREE from 'three';
import { FACE_HEAD } from './face';
import { skullAt } from './head';

/** `none` is bald. `buzz`: a few millimetres. `parted`: short with a side parting. `shaved`: long on top, one side shorn. */
export const HAIR_STYLES = ['none', 'buzz', 'parted', 'curly', 'long', 'tied', 'locs', 'shaved', 'thinning'] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];

const AX = FACE_HEAD.ax * 1000, AY = FACE_HEAD.ay * 1000, AZ = FACE_HEAD.az * 1000, DEG = Math.PI / 180;
const COLS = 40, STACKS = 12, LOCKS = 56, RINGS = 9, SIDES = 5;
const CAP = COLS * (STACKS + 1) + 1;
/** Corners of every cut. */
export const HAIR_COUNT = CAP + LOCKS * RINGS * SIDES;

type V3 = THREE.Vector3;
const v3 = (x: number, y: number, z: number): V3 => new THREE.Vector3(x, y, z);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const ramp = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const bell = (x: number, s: number): number => Math.exp(-0.5 * (x / s) ** 2);

/** A way out of the head: `az` degrees from the face to its left and on to the back, `el` up. */
const way = (az: number, el: number): V3 => v3(Math.sin(az * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), Math.cos(az * DEG) * Math.cos(el * DEG));
/** The spot of the skull that way, and so many mm over it. */
function over(d: V3, high: number): V3 {
  const v = Math.min(0.999, d.y), k = skullAt(Math.min(v, 0.94)), c = Math.hypot(d.x, d.z) || 1e-6, wide = v <= 0.94 ? 1 : c / Math.sqrt(1 - 0.94 ** 2);
  const x = ((k.w * d.x) / c) * wide, z = k.mid + ((d.z >= 0 ? k.front - k.mid : k.mid - k.back) * d.z * wide) / c;
  const p = v3(x * AX, v * AY, z * AZ), out = v3(d.x / AX, d.y / AY, d.z / AZ).normalize();
  return p.addScaledVector(out, high);
}
const slerp = (a: V3, b: V3, t: number): V3 => {
  const w = Math.acos(Math.min(1, Math.max(-1, a.dot(b))));
  return w < 1e-4 ? a.clone() : a.clone().multiplyScalar(Math.sin((1 - t) * w) / Math.sin(w)).addScaledVector(b, Math.sin(t * w) / Math.sin(w));
};

/** A lock: the way it runs, half its width and half its thickness from root to tip, how light it is. */
interface Lock { path: V3[]; wide: (t: number) => number; thick: (t: number) => number; shade: number }

export interface HairCut {
  /** Height of the hairline, of the head's half-height: forehead, temple, before the ear, nape. */
  readonly line: readonly [number, number, number, number];
  /** How thick the painted hair on the scalp is, how much of it is missing on the crown, and which side is shorn. */
  readonly paint: readonly [dense: number, bare: number, shorn: number];
  /** Thickness of the shell, mm: `az` 0 to 180 with its sign, `el` degrees. */
  readonly shell: (az: number, el: number) => number;
  readonly locks: (chance: () => number) => Lock[];
}

const LINE_AT = [0, 48, 84, 180];
export function hairlineAt(line: HairCut['line'], az: number): number {
  const a = Math.abs(az), i = a > 84 ? 2 : a > 48 ? 1 : 0;
  return mix(line[i], line[i + 1], ramp(LINE_AT[i], LINE_AT[i + 1], a));
}

/** Along the skull from one way to another, `high` mm over it, then `fall` mm down, going `out` mm away from the head. */
function run(from: V3, to: V3, high: (t: number) => number, fall = 0, out: readonly [number, number] = [0, 0]): V3[] {
  const path: V3[] = [];
  for (let i = 0; i <= 8; i++) path.push(over(slerp(from, to, i / 8), high(i / 8)));
  if (fall > 0) {
    const end = path[8];
    for (let i = 1; i <= 4; i++) { const t = i / 4; path.push(v3(end.x + out[0] * t, end.y - fall * t, end.z + out[1] * t)); }
  }
  return path;
}
const taper = (w: number, tip = 0.15, root = 0.6) => (t: number): number => w * (t < 0.3 ? mix(root, 1, ramp(0, 0.3, t)) : mix(1, tip, ramp(0.45, 1, t)));
/** The parting: on the head's left, from the forehead (0) to the crown (1). */
const parting = (s: number, x = 0.36): V3 => { const z = mix(0.62, -0.42, s); return v3(x, Math.sqrt(1 - x * x - z * z), z); };

/** So deep in the skull that nobody sees it: a scalp with painted roots only. */
const NOWHERE = -14;

const CUTS: Readonly<Record<Exclude<HairStyle, 'none'>, HairCut>> = {
  buzz: { line: [0.56, 0.46, -0.02, -0.5], paint: [0.93, 0, 0], shell: () => NOWHERE, locks: () => [] },

  parted: {
    line: [0.57, 0.43, -0.1, -0.62], paint: [1, 0, 0],
    shell: (az, el) => 3 + 7 * ramp(-5, 50, el) + 4 * ramp(60, 10, Math.abs(az)) * ramp(35, 60, el),
    locks: (r) => {
      const out: Lock[] = [];
      // Over the top to the right, from the forehead back; the first ones stand up a little.
      for (let i = 0; i < 18; i++) {
        const s = i / 17, a = parting(s), b = way(-mix(30, 165, s) + (r() - 0.5) * 12, mix(35, 14, ramp(0, 0.4, s)) + (r() - 0.5) * 16), high = mix(21, 11, ramp(0, 0.5, s));
        out.push({ path: run(a, b, (t) => 3 + high * Math.sin(Math.PI * Math.min(1, t * 1.05 + 0.08)) ** 0.8 + 2.5 * r() * (1 - t)), wide: taper(17 + 5 * r(), 0.3, 0.75), thick: taper(6.5, 0.35, 0.8), shade: 0.84 + 0.24 * r() });
      }
      for (let i = 0; i < 12; i++) {
        const s = i / 11, a = parting(s), b = way(mix(52, 165, s) + (r() - 0.5) * 10, mix(12, 4, s) + (r() - 0.5) * 14);
        out.push({ path: run(a, b, (t) => 3 + 8 * Math.sin(Math.PI * Math.min(1, t + 0.1))), wide: taper(15 + 4 * r(), 0.3, 0.75), thick: taper(5, 0.35, 0.8), shade: 0.82 + 0.22 * r() });
      }
      // Down the sides and the back, short, in two rows that lie close.
      for (let i = 0; i < 26; i++) {
        const low = i >= 13, az = mix(-72, -288, ((i % 13) + (low ? 0.5 : 0)) / 13), back = ramp(80, 150, Math.abs(((az + 540) % 360) - 180));
        out.push({ path: run(way(az, low ? 20 : 40), way(az + (r() - 0.5) * 14, mix(low ? -1 : 14, low ? -30 : -8, back) + 7 * r()), (t) => 5 + 3 * Math.sin(Math.PI * t) - 3.5 * t), wide: taper(18 + 4 * r(), 0.3, 0.8), thick: taper(4, 0.3, 0.7), shade: 0.76 + 0.24 * r() });
      }
      return out;
    },
  },

  curly: {
    line: [0.56, 0.43, -0.02, -0.54], paint: [1, 0, 0],
    shell: (az, el) => (9 + 15 * ramp(-25, 45, el)) * (1 + 0.16 * Math.sin(az * 0.314) * Math.sin(el * 0.42)),
    locks: (r) => Array.from({ length: LOCKS }, (_, i) => {
      // Evenly over the head, each a curl that winds outward.
      const az = i * 137.508, front = Math.abs(((az + 180) % 360) - 180), least = Math.asin(hairlineAt([0.56, 0.43, 0, -0.5], front)) / DEG + 7, el = Math.asin(mix(1, Math.sin(least * DEG), (i + 0.5) / LOCKS)) / DEG;
      const d = way(az, Math.min(86, el)), c = over(d, mix(6, 17, ramp(-25, 45, el))), side = v3(0, 1, 0).cross(d).normalize(), up = d.clone().cross(side), begin = r() * 6.28, big = (11 + 4.5 * r()) * mix(1.4, 1, ramp(25, 65, el)), hand = r() < 0.5 ? 1 : -1;
      const path = Array.from({ length: 9 }, (_v, k) => { const t = k / 8, w = begin + hand * t * 5; return c.clone().addScaledVector(side, Math.cos(w) * big * (1 - 0.3 * t)).addScaledVector(up, Math.sin(w) * big * (1 - 0.3 * t)).addScaledVector(d, 13 * Math.sin(t * 2.2) - 4); });
      return { path, wide: taper(el < 45 ? 14 : 11.5, 0.55, 0.8), thick: taper(el < 45 ? 12.5 : 10.5, 0.55, 0.8), shade: 0.74 + 0.34 * r() };
    }),
  },

  long: {
    line: [0.6, 0.47, 0, -0.62], paint: [1, 0, 0],
    shell: (az, el) => 5 + 7 * ramp(0, 60, el) + 6 * ramp(70, 110, Math.abs(az)),
    locks: (r) => {
      const out: Lock[] = [];
      for (const side of [1, -1]) for (let i = 0; i < 22; i++) {
        const under = i >= 12, s = under ? (i - 12) / 9 : i / 11, a = parting(Math.min(1, s * 1.05), 0.12), az = side * mix(under ? 74 : 62, 177, s ** 0.85) + (r() - 0.5) * 9, b = way(az, under ? 0 : 12);
        // In front it goes aside of the face; behind, down to the shoulders, a little inward at the ends.
        const fall = mix(116, 150, s) + 34 * r() + (under ? 16 : 0), x = Math.sin(az * DEG), z = Math.cos(az * DEG), path = run(a, b, (t) => 5 + (under ? 5 : 12) * Math.sin(Math.PI * (0.2 + 0.62 * t)), fall, [x * mix(0, -22, s) + side * 2, z * 4 + mix(8, -4, s)]);
        const n = path.length;
        for (let k = 1; k < 4; k++) path[n - 1 - k].add(v3(x * 5 * Math.sin(k + 6 * r()), 0, z * 5 * Math.sin(k * 1.7)));
        out.push({ path, wide: (t) => mix(12, under ? 21 : 18, ramp(0, 0.4, t)) * mix(1, 0.22, ramp(0.78, 1, t)), thick: taper(8, 0.35, 0.6), shade: 0.8 + 0.26 * r() });
      }
      return out;
    },
  },

  tied: {
    line: [0.6, 0.48, 0.02, -0.5], paint: [1, 0, 0],
    shell: (_az, el) => 3 + 5 * ramp(10, 70, el),
    locks: (r) => {
      const out: Lock[] = [], knot = way(180, 22);
      for (let i = 0; i < 39; i++) {
        const az = -168 + (336 * i) / 38, line = Math.asin(hairlineAt([0.6, 0.48, 0.02, -0.5], az)) / DEG;
        out.push({ path: run(way(az, line + 2), knot, (t) => 0.5 + 6.5 * Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.06)) ** 0.8 + 3 * t), wide: taper(16, 0.35, 0.7), thick: taper(4, 0.8, 0.4), shade: 0.86 + 0.2 * r() });
      }
      const root = over(knot, 5);
      // The band, then the tail.
      out.push({ path: Array.from({ length: 9 }, (_, k) => { const w = (k / 8) * 6.4; return root.clone().add(v3(Math.cos(w) * 12, Math.sin(w) * 12, -5)); }), wide: () => 5, thick: () => 5, shade: 0.3 });
      for (let i = 0; i < 16; i++) {
        const w = (i / 16) * 6.283, x = Math.cos(w), y = Math.sin(w), long = 140 + 46 * r(), at = (px: number, py: number, pz: number): V3 => root.clone().add(v3(px, py, pz));
        out.push({ path: [at(x * 5, y * 5, 2), at(x * 12, 3 + y * 11, -18), at(x * 21, -26 + y * 9, -30 - y * 4), at(x * 22, -long * 0.6, -26 + y * 14), at(x * 9, -long, -10 + y * 7)], wide: taper(13, 0.15, 0.7), thick: taper(9, 0.2, 0.8), shade: 0.8 + 0.28 * r() });
      }
      return out;
    },
  },

  locs: {
    line: [0.57, 0.44, 0, -0.55], paint: [0.95, 0, 0],
    shell: (_az, el) => 4 + 6 * ramp(0, 60, el),
    locks: (r) => Array.from({ length: LOCKS }, (_, i) => {
      const ring = i < 12 ? 0 : i < 30 ? 1 : 2, n = [12, 18, 26][ring], j = i - [0, 12, 30][ring];
      // Those over the forehead go aside, so that the face is free.
      const az0 = -180 + (360 * (j + 0.5 * (ring % 2))) / n + (r() - 0.5) * 7, front = Math.abs(az0) < 62, back = front ? Math.sign(az0 || 1) * mix(70, 100, Math.abs(az0) / 62) : az0, d0 = way(front ? az0 * 1.2 : az0, [76, 56, 36][ring]), d1 = way(back + (r() - 0.5) * 10, [18, 9, 0][ring] + (front ? 6 : 0));
      const s = Math.abs(back) / 180, fall = mix(50, 112, s) + 36 * r(), x = Math.sin(back * DEG), z = Math.cos(back * DEG), lift = [15, 12, 7][ring];
      return { path: run(d0, d1, (t) => 5 + lift * Math.sin(Math.PI * (0.15 + 0.6 * t)), fall, [x * 3 + (r() - 0.5) * 18, z * 3 + (r() - 0.5) * 18]), wide: (t) => 7 * (t > 0.97 ? 0.55 : 1), thick: (t) => 7 * (t > 0.97 ? 0.55 : 1), shade: 0.74 + 0.36 * r() };
    }),
  },

  shaved: {
    line: [0.57, 0.44, -0.04, -0.56], paint: [0.95, 0, 1],
    shell: (az, el) => (az > 0 && az < 172 ? mix(NOWHERE, 9, ramp(50, 62, el)) : 4 + 8 * ramp(0, 60, el)),
    locks: (r) => {
      const out: Lock[] = [];
      for (let i = 0; i < 40; i++) {
        const row = i % 2, s = (i >> 1) / 19, a = parting(s, row ? 0.22 : 0.46), az = -mix(52, 166, s) + (r() - 0.5) * 9, low = row ? mix(0, -8, s) : mix(16, 8, s);
        out.push({ path: run(a, way(az, low), (t) => 4 + mix(22, 12, s) * Math.sin(Math.PI * Math.min(1, t * 1.02 + 0.08)) ** 0.8, (row ? mix(26, 10, s) : 6) + 10 * r(), [2, mix(-6, 4, s)]), wide: taper(17 + 5 * r(), 0.2, 0.75), thick: taper(6.5, 0.3, 0.8), shade: 0.8 + 0.28 * r() });
      }
      return out;
    },
  },

  thinning: {
    line: [0.76, 0.62, -0.08, -0.6], paint: [0.95, 0.85, 0],
    shell: (az, el) => mix(4, NOWHERE, ramp(24, 40, el)) - 18 * ramp(76, 58, Math.abs(az)),
    locks: (r) => {
      const out: Lock[] = [];
      for (let i = 0; i < 40; i++) {
        const low = i >= 20, az = mix(74, 286, ((i % 20) + (low ? 0.5 : 0)) / 19.5), side = az < 180 ? 1 : -1, back = ramp(95, 150, az < 180 ? az : 360 - az);
        out.push({ path: run(way(az - side * 4, low ? 14 : 36), way(az + side * 9 + (r() - 0.5) * 6, mix(low ? 3 : 12, low ? -28 : -4, back) + 6 * r()), (t) => 0.5 + 6 * Math.sin(Math.PI * (0.06 + 0.8 * t))), wide: taper(14, 0.3, 0.8), thick: taper(3.6, 0.25, 0.5), shade: 0.8 + 0.24 * r() });
      }
      return out;
    },
  },
};

export function hairCut(style: HairStyle): HairCut | null {
  return style === 'none' ? null : CUTS[style];
}

export interface HairTable {
  /** Per corner 12 numbers: place (m) and shade; normal and how far across the lock (mm); the way the hair runs and which lock it is. */
  readonly data: Float32Array;
}

function tableOf(style: Exclude<HairStyle, 'none'>, index: readonly number[]): Float32Array {
  const cut = CUTS[style], data = new Float32Array(HAIR_COUNT * 12), pos = new Float32Array(HAIR_COUNT * 3);
  let state = HAIR_STYLES.indexOf(style) * 7919 + 17;
  const chance = (): number => ((state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
  const put = (i: number, p: V3, shade: number, across: number, run3: V3, id: number): void => {
    pos.set([p.x / 1000, p.y / 1000, p.z / 1000], i * 3);
    data.set([p.x / 1000, p.y / 1000, p.z / 1000, shade, 0, 0, 0, across, run3.x, run3.y, run3.z, id], i * 12);
  };
  // ---- The shell. Its hem goes into the skin.
  for (let k = 0; k <= STACKS; k++) for (let j = 0; j < COLS; j++) {
    const az = -180 + (360 * j) / COLS, hem = Math.asin(hairlineAt(cut.line, az) + 0.012 * Math.sin(j * 2.4) + 0.012 * Math.sin(j * 5.1)) / DEG, u = k / (STACKS + 1), el = mix(hem, 90, u), d = way(az, el);
    const thick = cut.shell(az, el), high = k === 0 ? Math.min(-3, thick) : thick < 0 ? thick : thick * ramp(0, 0.4, u) ** 0.7, down = way(az, el - 4).sub(d).normalize();
    put(k * COLS + j, over(d, high), mix(0.5, 0.74, ramp(0, 0.35, u)), j * 13, down, 0.5);
  }
  put(CAP - 1, over(v3(0, 1, 0), cut.shell(180, 90)), 0.74, 0, v3(0, 0, -1), 0.5);

  // ---- The locks.
  const locks = cut.locks(chance);
  if (locks.length > LOCKS) throw new Error(`hair: ${style} has ${locks.length} locks, there is room for ${LOCKS}`);
  const centre = v3(0, 0, -8);
  locks.forEach((lock, l) => {
    const curve = new THREE.CatmullRomCurve3(lock.path), first = CAP + l * RINGS * SIDES;
    for (let r = 0; r < RINGS; r++) {
      const t = r / (RINGS - 1), p = curve.getPointAt(t), run3 = curve.getTangentAt(t), out = p.clone().sub(centre);
      out.y *= 0.8;
      const n = out.addScaledVector(run3, -out.dot(run3)).normalize(), side = run3.clone().cross(n), w = lock.wide(t), h = lock.thick(t);
      for (let i = 0; i < SIDES; i++) {
        // One corner on top, so that a lock has a ridge.
        const a = Math.PI / 2 + (i / SIDES) * 2 * Math.PI, q = p.clone().addScaledVector(side, Math.cos(a) * w).addScaledVector(n, Math.sin(a) * h);
        put(first + r * SIDES + i, q, lock.shade * mix(0.66, 1, ramp(-0.8, 0.9, Math.sin(a))) * mix(0.72, 1.06, ramp(0, 0.6, t)), Math.cos(a) * w * 1.3, run3, (l * 0.618034 + 0.31) % 1);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(index as number[]);
  g.computeVertexNormals();
  const normal = g.getAttribute('normal').array;
  for (let i = 0; i < HAIR_COUNT; i++) for (let c = 0; c < 3; c++) data[i * 12 + 4 + c] = normal[i * 3 + c];
  return data;
}

/** How the corners of every cut are joined. */
export function hairIndex(): number[] {
  const index: number[] = [];
  for (let k = 0; k < STACKS; k++) for (let j = 0; j < COLS; j++) {
    const a = k * COLS + j, b = k * COLS + ((j + 1) % COLS), c = a + COLS, d = b + COLS;
    index.push(a, b, c, b, d, c);
  }
  for (let j = 0; j < COLS; j++) index.push(CAP - 1, STACKS * COLS + j, STACKS * COLS + ((j + 1) % COLS));
  for (let l = 0; l < LOCKS; l++) for (let r = 0; r + 1 < RINGS; r++) for (let i = 0; i < SIDES; i++) {
    const o = CAP + l * RINGS * SIDES, a = o + r * SIDES + i, b = o + r * SIDES + ((i + 1) % SIDES), c = a + SIDES, d = b + SIDES;
    index.push(a, c, b, b, c, d);
  }
  return index;
}

/** One table for every cut but `none`, in the order of {@link HAIR_STYLES}. */
export function hairTables(index: readonly number[] = hairIndex()): Float32Array[] {
  return HAIR_STYLES.slice(1).map((s) => tableOf(s as Exclude<HairStyle, 'none'>, index));
}
