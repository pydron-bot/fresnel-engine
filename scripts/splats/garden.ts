/**
 * A cottage garden, made of the engine's own thatched cottage and trees with stones, plants and pots grown round them:
 * the place that the page "Your own places" opens with. Metres; the front door is at (0, 0, 3.2) and looks towards +z.
 */
import { buildCottage } from '../../src/experimental/buildings/cottage';
import type { Paint, Panel } from '../../src/experimental/buildings/surface';
import { DesignedTree } from '../../src/experimental/trees/grow';
import { add, beside, cells, clampN, cross3, dice, fbm, hash, mix3, mixN, noise, step, times, unit, type V3 } from './noise';
import type { Look, Painter } from './painter';

const random = dice(4711);
const between = (a: number, b: number): number => a + (b - a) * random();
const ball = (): V3 => {
  for (;;) {
    const v: V3 = [random() * 2 - 1, random() * 2 - 1, random() * 2 - 1], l = v[0] ** 2 + v[1] ** 2 + v[2] ** 2;
    if (l < 1 && l > 0.001) return v;
  }
};
const rgb = (hex: number): V3 => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255].map((v) => v ** 2.2) as V3;
const vary = (c: V3, by: number, k = random()): V3 => times(c, 1 + (k - 0.5) * 2 * by);

export const COTTAGE = { width: 8.4, depth: 6.4, front: 3.2 };
const WALL = { left: -6.6, right: 6.5, back: -1.5, front: 12.2, high: 1.25, thick: 0.38, gate: 0.9, gateHalf: 0.75 };

/** Less than 0 on the paved court and its paths, by about as many metres. */
export function court(x: number, z: number): number {
  const wobble = (fbm(x * 0.9, z * 0.9, 3) - 0.5) * 0.7;
  const round = (Math.hypot((x - 0.7) / 3.3, (z - 7.4) / 2.35) - 1) * 2.5;
  const mid = 0.1 + Math.sin(z * 0.8) * 0.18, path = z > 2.9 && z < 7.5 ? Math.abs(x - mid * step(3.2, 4.5, z)) - 0.72 : 9;
  const out = z > 7 ? Math.abs(x - mixN(0.6, WALL.gate, step(8, 12, z))) - 0.68 : 9;
  const side = x < 0 && x > -5.2 ? Math.abs(z - 7.0 - Math.sin(x * 0.9) * 0.4) - 0.42 : 9;
  return Math.min(round, path, out, side) + wobble * 0.45;
}
const inside = (x: number, z: number): boolean => x > WALL.left && x < WALL.right && z < WALL.front && z > WALL.back;
/** Beds of earth along the house and the walls. */
function bed(x: number, z: number): number {
  const w = (fbm(x * 1.3, z * 1.3, 9) - 0.5) * 0.5;
  const house = Math.max(z - 4.25, 3 - z, Math.abs(x) - 4.6), right = Math.max(WALL.right - 0.95 - x, x - WALL.right, z - 11.6), left = Math.max(x - WALL.left - 0.85, WALL.left - x, z - 10.2), front = Math.max(WALL.front - 0.9 - z, z - WALL.front, Math.abs(x) - 6.5);
  return Math.min(house, right, left, front) + w;
}
export function ground(x: number, z: number): number {
  const lawn = (fbm(x * 0.5, z * 0.5, 5) - 0.5) * 0.12, c = court(x, z), out = inside(x, z) ? 0 : 1;
  let y = mixN(0, lawn + 0.015, step(-0.15, 0.5, c));
  if (out) {
    const d = Math.max(WALL.left - x, x - WALL.right, z - WALL.front, WALL.back - z, 0);
    y = lawn - 0.02 * Math.min(d, 6) + hills(x, z) * step(4, 30, d);
  } else y += 0.07 * step(0.05, -0.25, bed(x, z)) * step(0, 0.3, c);
  return y;
}
function hills(x: number, z: number): number {
  const d = Math.hypot(x, z - 6);
  return (fbm(x * 0.012 + 4, z * 0.012 + 9, 2) - 0.42) * d * 0.2 + step(60, 170, d) * 10 * fbm(x * 0.006, z * 0.006, 12) - step(10, 40, d) * 1.2;
}

// ---- Stone and earth

const STONES = [rgb(0xb3a58c), rgb(0xa59a86), rgb(0x9b9384), rgb(0xc0ae8d), rgb(0x8f8a80), rgb(0xb09a7c)];
const MOSS = rgb(0x5d6b2c), LICHEN = rgb(0xb9b48a), SOIL = rgb(0x4b3a2a);

/** One flagstone after another, with earth and moss in the joints. */
function flags(x: number, z: number): { high: number; color: V3; edge: number } {
  const wx = x + (noise(x * 2.1, z * 2.1, 1) - 0.5) * 0.12, wz = z + (noise(x * 2.1, z * 2.1, 6) - 0.5) * 0.12, size = 0.5, c = cells(wx / size, wz / size, 5), edge = c.edge * size * 0.5;
  const stone = step(0.008, 0.024, edge + (noise(x * 30, z * 30) - 0.5) * 0.008), k = c.id;
  let color = vary(STONES[k % STONES.length], 0.16, hash(k, 3));
  color = times(color, 0.8 + 0.42 * fbm(x * 9, z * 9, k % 97, 5));
  color = times(color, 0.9 + 0.2 * noise(x * 95, z * 95));
  // Old stains, and lichen in pale spots.
  color = mix3(color, times(color, 0.62), step(0.55, 0.75, fbm(x * 2.2, z * 2.2, 31)) * 0.6);
  color = mix3(color, LICHEN, step(0.72, 0.8, noise(x * 11, z * 11, 50)) * step(0.5, 0.7, noise(x * 1.7, z * 1.7, 60)) * 0.55);
  color = times(color, mixN(0.72, 1, step(0.015, 0.05, edge)));
  const joint = mix3(vary(SOIL, 0.4, noise(x * 50, z * 50)), vary(MOSS, 0.4, noise(x * 70, z * 70, 3)), step(0.42, 0.62, fbm(x * 1.6, z * 1.6, 77)));
  const tilt = ((hash(k, 7) - 0.5) * c.dx + (hash(k, 8) - 0.5) * c.dy) * 0.035;
  const high = stone * (0.011 + tilt + (fbm(x * 14, z * 14, k % 31, 4) - 0.5) * 0.009) * step(0.004, 0.04, edge + 0.01) - (1 - stone) * 0.008;
  return { high, color: mix3(joint, color, stone), edge };
}
/** Stones laid in rows, no two alike, with sunk joints: how far each spot stands out, and its colour. */
function rubble(u: number, v: number, seed: number): { high: number; color: V3; edge: number } {
  const row = 0.155, vv = v + (noise(u * 1.4, v * 3, seed) - 0.5) * 0.075, j = Math.floor(vv / row), high = row * (0.86 + 0.28 * hash(j, seed)), y = vv - j * row, wide = 0.24 + 0.2 * hash(j, seed, 2), uu = u + hash(j, seed, 5) * 3, i = Math.floor(uu / wide), cut = (hash(i, j, seed) - 0.5) * 0.3 * wide, cutN = (hash(i + 1, j, seed) - 0.5) * 0.3 * wide, x = uu - i * wide;
  const right = x > wide + cutN ? 1 : 0, left = x < cut ? 1 : 0, id = Math.floor(hash(i + right - left, j, seed + 3) * 1e6);
  const side = right ? x - wide - cutN : left ? cut - x : Math.min(x - cut, wide + cutN - x), edge = Math.min(side, y, Math.max(0, Math.min(high, row) - y)) + (noise(u * 24, v * 24, seed) - 0.5) * 0.016;
  const face = step(0.004, 0.028, edge), tone = STONES[id % STONES.length];
  let color = vary(mix3(tone, rgb(0xc2a16c), 0.42), 0.2, hash(id, 4));
  color = times(color, 0.72 + 0.56 * fbm(u * 13, v * 13, id % 89, 5));
  color = mix3(color, LICHEN, step(0.66, 0.78, noise(u * 13, v * 13, 9 + seed)) * step(0.45, 0.65, noise(u * 1.1, v * 1.1, 8)) * 0.6);
  const mortar = vary(rgb(0x9a8a6e), 0.25, noise(u * 40, v * 40));
  return { high: face * (0.02 + 0.016 * hash(id, 9) + (fbm(u * 10, v * 10, id % 41, 4) - 0.5) * 0.022), color: mix3(times(mortar, 0.62), color, face), edge };
}
/** A function of two numbers seen as relief: the way its surface looks. */
function relief(f: (a: number, b: number) => number, a: number, b: number, n: V3, ta: V3, tb: V3, d = 0.006, gain = 1): V3 {
  const da = (f(a + d, b) - f(a - d, b)) / (2 * d), db = (f(a, b + d) - f(a, b - d)) / (2 * d);
  return unit(add(add(n, ta, -da * gain), tb, -db * gain));
}
/** Goes over an area in small squares, and covers each with as many spots as it asks for. */
function field(x0: number, z0: number, x1: number, z1: number, square: number, want: (x: number, z: number) => number, emit: (x: number, z: number, apart: number) => void): void {
  for (let i = 0; i < (x1 - x0) / square; i++) for (let j = 0; j < (z1 - z0) / square; j++) {
    const n = want(x0 + (i + 0.5) * square, z0 + (j + 0.5) * square);
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) emit(x0 + (i + (a + 0.5 + (b % 2 ? 0.22 : -0.22) + (random() - 0.5) * 0.8) / n) * square, z0 + (j + (b + 0.5 + (random() - 0.5) * 0.8) / n) * square, square / n);
  }
}

function floor(m: Painter): void {
  m.begin('ground');
  // Triangles for the light.
  const grid = (lo: number, hi: number, h: number, skip: number): void => {
    for (let x = lo; x < hi; x += h) for (let z = lo; z < hi; z += h) {
      if (Math.max(Math.abs(x + h / 2), Math.abs(z + h / 2 - 6)) < skip) continue;
      const p = (a: number, b: number): V3 => [a, ground(a, b) - 0.012, b], c: V3 = court(x, z) < 0 ? [0.36, 0.32, 0.25] : [0.13, 0.15, 0.05];
      m.stop(p(x, z), p(x, z + h), p(x + h, z + h), c);
      m.stop(p(x, z), p(x + h, z + h), p(x + h, z), c);
    }
  };
  grid(-16, 24, 0.25, 0);
  const T: V3 = [1, 0, 0], B: V3 = [0, 0, 1];
  const paved = (x: number, z: number): number => ground(x, z) + flags(x, z).high;
  field(WALL.left, 2.9, WALL.right, WALL.front + 0.6, 0.064, (x, z) => {
    const c = court(x, z);
    if (c > 0.1) return c > 0.5 ? 1 : 2;
    const e = Math.min(flags(x, z).edge, flags(x + 0.02, z).edge, flags(x - 0.02, z).edge, flags(x, z + 0.02).edge, flags(x, z - 0.02).edge), close = Math.hypot(x - 0.7, z - 8.2) < 3.1;
    return e < 0.03 ? 5 : close ? 4 : 3;
  }, (x, z, apart) => {
    const c = court(x, z) + (noise(x * 9, z * 9) - 0.5) * 0.16;
    if (c < 0.02) {
      const f = flags(x, z), n = relief(paved, x, z, [0, 1, 0], T, B, 0.007, 1.25);
      // Moss creeps in from the lawn.
      const green = step(-0.35, 0.02, c + (fbm(x * 5, z * 5, 4) - 0.5) * 0.5) * 0.6;
      m.spot([x, ground(x, z) + f.high, z], [0, 1, 0], T, apart * 0.6, apart * 0.6, 0.0016, { color: mix3(f.color, vary(MOSS, 0.3), green), normal: n, gloss: 0.1 * step(0.02, 0.05, f.edge) });
    } else {
      const soil = step(0.12, -0.1, bed(x, z)), dark = times(rgb(0x3f4a1f), 0.55 + 0.7 * fbm(x * 4, z * 4, 2)), earth = times(SOIL, 0.55 + 0.9 * fbm(x * 14, z * 14, 8));
      m.spot([x, ground(x, z) + soil * (fbm(x * 9, z * 9, 3) - 0.5) * 0.05, z], [0, 1, 0], T, apart * 0.6, apart * 0.6, 0.006, { color: vary(mix3(dark, earth, soil), 0.22), normal: unit([(random() - 0.5) * 0.7, 1, (random() - 0.5) * 0.7]) });
    }
  });
  field(WALL.left, 2.9, WALL.right, WALL.front + 0.6, 0.064, () => 1, (x, z) => {
    const c = court(x, z);
    m.under([x, ground(x, z) - (c < 0.05 ? 0.004 : 0.01), z], [0, 1, 0], 0.064, c < 0.02 ? times(mix3(STONES[1], SOIL, 0.45), 0.75) : [0.045, 0.055, 0.015]);
  });
  // What makes stone look like stone from close by: pits, grit and pale grains, each a few millimetres.
  for (let i = 0; i < 90000; i++) {
    const a = random() * 6.283, d = 3.7 * Math.sqrt(random()), x = 0.9 + Math.cos(a) * d, z = 7.6 + Math.sin(a) * d;
    if (court(x, z) > -0.02 || noise(x * 6, z * 6, 90) < random() * 0.75) continue;
    const f = flags(x, z), pit = random() < 0.55, s = between(0.0016, 0.0042) * (pit ? 1 : 0.85), turn = random() * 6.283;
    if (f.edge < 0.02) continue;
    m.spot([x, ground(x, z) + f.high + 0.0012, z], [0, 1, 0], [Math.cos(turn), 0, Math.sin(turn)], s * between(1, 2.4), s, 0.0008, { color: times(f.color, pit ? between(0.25, 0.55) : between(1.4, 2.1)), alpha: between(0.55, 0.9), normal: relief(paved, x, z, [0, 1, 0], T, B, 0.007, 1.25) });
  }
  m.begin('beyond');
  const outer = (x: number, z: number): boolean => !inside(x, z) || z < 2.9;
  field(-22, -20, 22, 30, 0.5, (x, z) => (outer(x, z) ? (Math.hypot(x, z - 6) < 10 ? 2 : 1) : 0), (x, z, apart) => {
    if (outer(x, z)) meadow(m, x, z, apart);
  });
  for (let r = 21; r < 240; r *= 1.085) {
    const n = Math.round((2 * Math.PI * r) / (r * 0.055));
    for (let k = 0; k < n; k++) {
      const a = ((k + random()) / n) * Math.PI * 2, d = r * (1 + random() * 0.07);
      meadow(m, Math.cos(a) * d, 6 + Math.sin(a) * d, r * 0.062);
    }
  }
}
function meadow(m: Painter, x: number, z: number, apart: number): void {
  const d = Math.hypot(x, z - 6), e = Math.max(0.05, d * 0.01), n = unit([ground(x - e, z) - ground(x + e, z), 2 * e, ground(x, z - e) - ground(x, z + e)]);
  // Fields of different ripeness.
  const plot = d > 26 ? cells(x / 38 + 3, z / 30, 8) : { id: 2, edge: 1 }, ripe = d > 26 ? hash(plot.id, 2) : 0.35, hedge = d > 30 && plot.edge < 0.05;
  const color = hedge ? rgb(0x38451d) : times(mix3(rgb(0x687a32), rgb(0xb39a4a), ripe * 0.9), 0.75 + 0.5 * fbm(x * 0.6, z * 0.6, 5));
  m.spot([x, ground(x, z) + (hedge ? 1 : 0), z], n, beside(n), apart * 0.62, apart * 0.62, hedge ? 0.8 : Math.min(apart * 0.2, 0.3), { color: vary(color, 0.12) });
}

// ---- Walls

function gardenWall(m: Painter, a: [number, number], b: [number, number], seed: number, high = WALL.high, near = 0.0285): void {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]), d: V3 = [(b[0] - a[0]) / long, 0, (b[1] - a[1]) / long], out: V3 = [d[2], 0, -d[0]], h = WALL.thick / 2;
  const top = (u: number): number => high + (noise(u * 0.8, seed) - 0.5) * 0.1, at = (u: number, v: number, o: number): V3 => [a[0] + d[0] * u + out[0] * o, v, a[1] + d[2] * u + out[2] * o], tan: V3 = [0.5, 0.42, 0.3];
  for (const o of [h, -h]) for (let u = 0; u < long; u += 0.5) {
    const e = Math.min(long, u + 0.5);
    m.stop(at(u, -0.3, o), at(e, -0.3, o), at(e, top(e), o), tan);
    m.stop(at(u, -0.3, o), at(e, top(e), o), at(u, top(u), o), tan);
  }
  for (let u = 0; u < long; u += 0.5) {
    const e = Math.min(long, u + 0.5);
    m.stop(at(u, top(u), h), at(e, top(e), h), at(e, top(e), -h), tan);
    m.stop(at(u, top(u), h), at(e, top(e), -h), at(u, top(u), -h), tan);
  }
  const middle: V3 = [0.5, 0, 7];
  for (const o of [1, -1]) {
    const n = times(out, o), mid = at(long / 2, 0, h * o), faces = (middle[0] - mid[0]) * n[0] + (middle[2] - mid[2]) * n[2] > 0, apart = faces ? near : near * 3.4;
    const f = (u: number, v: number): number => rubble(u, v, seed).high;
    field(0, -0.05, long, high + 0.1, 0.08, (u, v) => (v > top(u) ? 0 : Math.round((0.08 / apart) * (rubble(u, v, seed).edge < 0.02 ? 1.25 : 0.95))), (u, v, s) => {
      if (v > top(u) || u < 0 || u > long) return;
      const r = rubble(u, v, seed), damp = step(0.35, 0, v + (noise(u * 3, 1, seed) - 0.5) * 0.3), moss = step(high - 0.3, high + 0.05, v + (fbm(u * 3, v * 3, seed) - 0.5) * 0.6);
      m.spot(at(u, v, (h + r.high) * o), n, d, s * 0.57, s * 0.57, 0.004, { color: mix3(times(r.color, 1 - 0.4 * damp), vary(MOSS, 0.35), Math.max(moss * 0.55, damp * 0.35)), normal: relief(f, u, v, n, d, [0, 1, 0], 0.01, 1.1) });
    });
  }
  for (const o of [1, -1]) field(0, 0, long, high, 0.08, () => 1, (u, v) => m.under(at(u, v, h * o), times(out, o), 0.08, [0.2, 0.165, 0.11]));
  // Coping stones, set on edge.
  for (let u = 0; u < long; ) {
    const w = 0.09 + random() * 0.1, t = 0.1 + random() * 0.07, tone = vary(mix3(STONES[Math.floor(random() * 6)], rgb(0xb09468), 0.4), 0.15), id = Math.floor(random() * 1e4), lean = (random() - 0.5) * 0.1;
    if (u + w > long) break;
    const c = at(u + w / 2, top(u) - 0.02, 0), wide = near * 1.15;
    m.box([-w / 2 + 0.006, 0, -h - 0.03], [w / 2 - 0.006, t, h + 0.03], wide, (p, _u, _v, _n) => {
      const g = fbm(p[0] * 11, p[1] * 11 + p[2] * 11, id, 4), up = step(0.02, t, p[1] - c[1]);
      return { color: mix3(times(tone, 0.6 + 0.75 * g), vary(MOSS, 0.4), up * step(0.4, 0.62, noise(p[0] * 4 + id, p[2] * 6, p[1] * 5)) * 0.85), normal: undefined };
    }, { random, color: tan, turn: (p) => add(add(add(c, d, p[0] + p[1] * lean), [0, 1, 0], p[1] - Math.abs(p[2]) * Math.abs(p[2]) * 0.6), out, -p[2]) });
    u += w;
  }
}

// ---- The cottage

function straw(p: V3, along: number): V3 {
  const old = fbm(p[0] * 0.7, along * 0.8, 3), c = mix3(rgb(0xb3946a), rgb(0x8d8272), step(0.3, 0.7, old));
  return mix3(times(c, 0.78 + 0.44 * noise(p[0] * 24, along * 2.2, 5)), vary(MOSS, 0.3), step(0.64, 0.8, fbm(p[0] * 1.4 + 5, along * 1.4, 21)) * 0.35);
}
const WOOD = rgb(0x5c4633), PAINTED = rgb(0x4f7d7a), LIME = rgb(0xe9dcc0);
/** Fibres along the longer way of a beam. */
function timber(p: V3, u: number, v: number, long: boolean, tone: number): Look {
  const a = long ? v : u, k = Math.floor((p[0] + p[1] * 3 + p[2] * 7) * 2), g = noise(a * 9, (long ? u : v) * 3 + k, 3) * 0.5 + noise(a * 21, (long ? u : v) * 5, k) * 0.5, crack = step(0.78, 0.86, noise(a * 13 + k, (long ? u : v) * 1.6, 11));
  return { color: times(mix3(WOOD, rgb(0x8d7a66), step(0.3, 0.8, fbm(p[0] * 2, p[1] * 2, p[2] * 2))), (0.55 + 0.8 * g) * (1 - 0.6 * crack) * tone) };
}
const SOLID: Partial<Record<Paint, V3>> = { lime: [0.72, 0.62, 0.45], oak: [0.12, 0.08, 0.05], reed: [0.34, 0.25, 0.13], ridge: [0.34, 0.25, 0.13], shutter: [0.1, 0.22, 0.2], stone: [0.4, 0.34, 0.25] };

function cottage(m: Painter): void {
  m.begin('cottage');
  const house = buildCottage({ seed: 12, width: COTTAGE.width, depth: COTTAGE.depth, floors: 1, rise: 3.0, wear: 0.35, bays: 3, pattern: 'braces' }), panels = house.levels[0].panels;
  const seen = (p: Panel): number => {
    // From the garden: the front in full, the sides less, the back hardly.
    const z = p.corners.reduce((s, c) => s + c[2], 0) / p.corners.length;
    return z > 2.4 ? 1 : z > 0 ? 1.7 : 3.4;
  };
  for (const p of panels) {
    const c = (p.corners.length === 3 ? [...p.corners, p.corners[2]] : p.corners) as V3[], far = seen(p), tone = Math.sqrt(p.tone), color = SOLID[p.paint] ?? [0.3, 0.25, 0.2];
    // Every second slanting beam comes with its face towards the wall: turned round, or it would lie in the dark.
    if (p.paint === 'oak' && c.every((q) => Math.abs(q[2]) > COTTAGE.depth / 2 + 0.05) && cross3(add(c[1], c[0], -1), add(c[3], c[0], -1))[2] * c[0][2] < 0) c.reverse();
    const e1 = add(c[1], c[0], -1), e2 = add(c[3], c[0], -1), n = unit(cross3(e1, e2)), long = Math.hypot(...e1) > Math.hypot(...e2), id = Math.floor((c[0][0] * 31 + c[0][1] * 17 + c[0][2] * 7) * 10);
    const go = (wide: number, look: Parameters<Painter['patch']>[2], options: Parameters<Painter['patch']>[3] = {}): void => m.patch(c, wide * far, look, { color, random, ...options });
    switch (p.paint) {
      case 'lime': {
        const hung = (a: number, b: number): number => fbm(a * 2.6, b * 2.6, 2, 2) * 0.03, flat = Math.abs(n[2]) > 0.7;
        go(0.026, (q) => {
          const a = flat ? q[0] : q[2], b = q[1], stain = step(0.9, 0, b + (noise(a * 2.4, 1) - 0.5) * 0.7), streak = step(0.6, 0.85, noise(a * 6, b * 0.5, 14)) * 0.22, crack = Math.abs(fbm(a * 1.7, b * 1.7, 40, 5) - 0.5) < 0.006 ? 0.72 : 1;
          return { color: times(mix3(times(LIME, 0.8 + 0.32 * fbm(a * 3, b * 3, 7, 3)), rgb(0x8f8262), stain * 0.55 + streak), crack), normal: relief(hung, a, b, n, flat ? [1, 0, 0] : [0, 0, 1], [0, 1, 0], 0.03) };
        });
        if (far > 1) break;
        for (let i = 0; i < Math.hypot(...e1) * Math.hypot(...e2) * 1500; i++) {
          const u = random(), v = random(), q = add(add(c[0], e1, u), e2, v), pit = random() < 0.7, k = between(0.0018, 0.0045);
          if (noise(q[0] * 5, q[1] * 5, 71) < random() * 0.8) continue;
          m.spot(add(q, n, 0.0015), n, unit([(random() - 0.5) * 2 * n[2], 0.4, 0]), k * between(1, 3), k, 0.0008, { color: times(LIME, pit ? between(0.3, 0.6) : between(0.95, 1.15)), alpha: between(0.35, 0.75) });
        }
        break;
      }
      case 'oak': case 'floor': case 'dark':
        go(0.022, (q, u, v) => timber(q, u, v, long === false, p.paint === 'dark' ? 0.25 : (0.8 + 0.3 * tone) * (1 + 0.2 * hash(id))), { grain: 2.4, along: true });
        if (far > 1 || p.paint !== 'oak') break;
        for (let i = 0; i < Math.hypot(...e1) * Math.hypot(...e2) * 2600; i++) {
          const q = add(add(c[0], e1, random()), e2, random()), way = unit(long ? e1 : e2);
          m.spot(add(q, n, 0.0015), n, way, between(0.012, 0.045), between(0.0008, 0.0018), 0.0008, { color: times(WOOD, random() < 0.6 ? between(0.15, 0.4) : between(1.2, 1.9)), alpha: between(0.4, 0.8) });
        }
        break;
      case 'shutter':
        go(0.026, (q, u, v) => {
          const board = Math.floor((long ? u : v) * 3), worn = step(0.62, 0.74, fbm(q[0] * 7 + q[2] * 7, q[1] * 2.2, board, 4));
          return { color: times(mix3(times(PAINTED, 0.8 + 0.35 * noise(q[0] * 30, q[1] * 3, board)), rgb(0x9a8568), worn * 0.75), 0.75 + 0.3 * tone), gloss: 0.15 };
        }, { grain: 1.5 });
        break;
      case 'glass':
        // Old panes: dark inside, a little of the evening sky on them, brighter towards the top.
        go(0.03, (q, u, v) => ({ color: [0.012, 0.012, 0.014], gloss: 0.9, glow: [n[2] < -0.5 || q[2] < 0 ? 0.3 : 0.035 + 0.42 * step(-0.12, 0.12, q[1] - 1.5 - (fbm(q[0] * 2.3 + q[2] * 2.3, hash(id, 5) * 3, 8, 3) - 0.5) * 0.9), 0, 0], normal: unit(add(n, [(hash(id, 1) - 0.5) * 0.08, (hash(id, 2) - 0.5) * 0.08, 0])) }));
        break;
      case 'stone': case 'brick': {
        const flat = Math.abs(n[2]) > 0.7, f = (a: number, b: number): number => rubble(a, b, 77).high;
        go(0.028, (q) => {
          const a = flat ? q[0] : q[2] + 3, r = rubble(a, q[1] + 0.02, 77);
          return { color: times(r.color, 0.9), normal: relief(f, a, q[1] + 0.02, n, flat ? [1, 0, 0] : [0, 0, 1], [0, 1, 0], 0.01) };
        });
        break;
      }
      case 'reed': case 'ridge': {
        m.stop(c[0], c[1], c[2], color);
        if (p.corners.length > 3) m.stop(c[0], c[2], c[3], color);
        thatchPatch(m, c, n, far, p.paint === 'ridge');
        break;
      }
      case 'leaf': case 'petal':
        break; // Grown anew, below.
      case 'rope':
        go(0.02, (q) => ({ color: vary(rgb(0x9c7f4e), 0.2, noise(q[0] * 30, q[1] * 30)) }));
        break;
      case 'lamp':
        go(0.02, () => ({ color: rgb(0xe8c98a), gloss: 0.5 }));
        break;
      default:
        go(0.03, () => ({ color: vary(rgb(0x3a3634), 0.2), gloss: 0.3 }));
    }
  }
}
/** Reeds, thousands of them: long thin spots down the slope, in courses, the ends sticking out a little. */
function thatchPatch(m: Painter, c: V3[], n: V3, far: number, ridge: boolean): void {
  const e1 = add(c[1], c[0], -1), e2 = add(c[3], c[0], -1), area = Math.hypot(...cross3(e1, e2)) * (c[2] === c[3] ? 0.5 : 1);
  if (area < 1e-4) return;
  const up = n[1] < 0 ? times(n, -1) : n, down = unit(add([0, -1, 0], up, up[1])), wide = 0.017 * far, long = 0.085 * Math.sqrt(far), count = Math.round((area / (wide * long)) * 1.1);
  const under = n[1] < -0.2;
  for (let i = 0; i < area / 0.007 / far; i++) {
    let u = random(), v = random();
    if (c[2] === c[3] && u < v) [u, v] = [v, u];
    const p = c[2] === c[3] ? add(add(c[0], e1, u - v), add(c[2], c[0], -1), v) : add(add(c[0], e1, u), add(mix3(c[3], c[2], u), add(c[0], e1, u), -1), v);
    m.under(add(p, up, -0.004), up, 0.075 * Math.sqrt(far), vary([0.27, 0.195, 0.115], 0.25), 0.07);
  }
  for (let i = 0; i < count; i++) {
    let u = random(), v = random();
    if (c[2] === c[3] && u < v) [u, v] = [v, u];
    const lo = add(c[0], e1, u), p: V3 = c[2] === c[3] ? add(add(c[0], e1, u - v), add(c[2], c[0], -1), v) : add(lo, add(mix3(c[3], c[2], u), lo, -1), v);
    const along = Math.abs(down[1]) > 0.3 ? p[1] / Math.abs(down[1]) : p[2], course = (along * 2.6) % 1, end = step(0.12, 0, Math.abs(course)), dark = 1 - 0.38 * end;
    const loose: V3 = [(random() - 0.5) * 0.22, (random() - 0.5) * 0.12, (random() - 0.5) * 0.22], t = unit(add(ridge ? unit(add(down, [(random() - 0.5) * 1.2, 0, 0])) : down, loose));
    m.spot(add(p, up, random() * 0.022 + (under ? -0.02 : 0)), up, t, long * between(0.35, 0.6), wide * 0.5, 0.006, { color: times(straw(p, along), dark * between(0.82, 1.18)), normal: unit(add(up, ball(), 0.45)) });
  }
}

// ---- Plants

interface Leaves {
  n: number;
  long: number;
  wide: number;
  colors: V3[];
  through?: number;
  gloss?: number;
  sway?: number;
  /** How much they hang. */
  droop?: number;
}
const leafColor = (l: Leaves): V3 => vary(l.colors[Math.floor(random() * l.colors.length)], 0.22);
/** Leaves over a rounded heap, most of them near its outside, and dark ones that fill the inside. */
function bush(m: Painter, at: V3, size: V3, l: Leaves): void {
  const core = Math.round(l.n * 0.1);
  for (let i = 0; i < core; i++) {
    const d = ball();
    m.leaf([at[0] + d[0] * size[0] * 0.7, at[1] + size[1] * (0.45 + 0.4 * d[1]), at[2] + d[2] * size[2] * 0.7], unit(d), beside(unit(d)), l.long * 3.2, l.wide * 4.5, { color: times(leafColor(l), 0.4), sway: (l.sway ?? 0.3) * 0.5 }, false);
  }
  for (let i = 0; i < l.n; i++) {
    const d = unit(ball()), k = Math.cbrt(between(0.4, 1)) * (0.8 + 0.4 * noise(d[0] * 2.4 + at[0] * 3, d[1] * 2.4, d[2] * 2.4 + at[2])), h = 0.5 + 0.5 * d[1] * k;
    const p: V3 = [at[0] + d[0] * k * size[0], at[1] + size[1] * h, at[2] + d[2] * k * size[2]], n = unit(add(unit([d[0], d[1] * 0.6 + 0.55, d[2]]), ball(), 0.65)), out = unit(add([d[0], -(l.droop ?? 0.2), d[2]], ball(), 0.6)), t = unit(add(out, n, -(out[0] * n[0] + out[1] * n[1] + out[2] * n[2])));
    if (p[1] < at[1] - 0.02) p[1] = at[1] + random() * 0.05;
    m.leaf(p, n, t, l.long * between(0.7, 1.25), l.wide * between(0.7, 1.2), { color: leafColor(l), through: l.through ?? 0.5, gloss: l.gloss ?? 0.2, sway: (l.sway ?? 0.35) * h });
  }
}
/** A flower head of petals round a middle. */
function bloom(m: Painter, p: V3, n: V3, size: number, petals: number, color: V3, middle: V3 | null, sway = 0.4, layers = 1): void {
  const t = beside(n), b = cross3(n, t);
  for (let y = 0; y < layers; y++) for (let i = 0; i < petals; i++) {
    const a = ((i + y * 0.5) / petals) * Math.PI * 2 + random() * 0.3, r = size * 0.3 * (1 - y * 0.28), way = unit(add(add(times(t, Math.cos(a)), b, Math.sin(a)), n, 0.25 + y * 0.6)), face = unit(add(n, way, -0.4 - y * 0.3));
    m.leaf(add(add(p, way, r), n, y * size * 0.07), face, way, size * 0.62 * (1 - y * 0.15), size * (3.1 / petals + 0.12), { color: vary(color, 0.14), through: 0.55, sway }, y === 0);
  }
  if (middle) m.spot(add(p, n, size * 0.06), n, t, size * 0.09, size * 0.09, size * 0.05, { color: middle, sway });
}
function stalk(m: Painter, from: V3, to: V3, r: number, color = rgb(0x5f7a34), sway = 0.3): void {
  const mid = add(mix3(from, to, 0.5), [(random() - 0.5) * 0.04, 0, (random() - 0.5) * 0.04]);
  for (const [a, b, s] of [[from, mid, sway * 0.4], [mid, to, sway * 0.8]] as [V3, V3, number][]) {
    const d = add(b, a, -1), l = Math.hypot(...d);
    m.spot(mix3(a, b, 0.5), beside(unit(d)), unit(d), l * 0.36, r, r, { color: vary(color, 0.2), through: 0.2, sway: s });
  }
}
const GREENS = [rgb(0x5f7f33), rgb(0x4f7030), rgb(0x74903d), rgb(0x3f5f2a)], SAGE = [rgb(0x8b9a74), rgb(0x76896a), rgb(0x9aa582)];

function lavender(m: Painter, x: number, z: number, size: number, spikes: number): void {
  const y = ground(x, z);
  bush(m, [x, y, z], [size, size * 0.75, size], { n: Math.round(spikes * 2.2), long: 0.06, wide: 0.009, colors: SAGE, through: 0.25, gloss: 0.05, droop: -0.8 });
  for (let i = 0; i < spikes; i++) {
    const a = random() * 6.283, r = Math.sqrt(random()), from: V3 = [x + Math.cos(a) * r * size * 0.5, y + size * 0.55, z + Math.sin(a) * r * size * 0.5], h = size * between(0.75, 1.25), to: V3 = [x + Math.cos(a) * r * size * 1.25, y + size * 0.6 + h * (1 - r * 0.3), z + Math.sin(a) * r * size * 1.25], d = unit(add(to, from, -1));
    stalk(m, from, to, 0.0022, SAGE[1], 0.5);
    for (let k = 0; k < 4; k++) {
      const p = add(add(to, d, -k * 0.016), ball(), 0.005);
      m.spot(p, beside(d), d, 0.0095, 0.006 + k * 0.0007, 0.006, { color: vary(mix3(rgb(0x7a5ec0), rgb(0xa286d8), random()), 0.2), through: 0.4, sway: 0.8 });
    }
  }
}
function hollyhock(m: Painter, x: number, z: number, h: number, color: V3): void {
  const y = ground(x, z), top: V3 = [x + (random() - 0.5) * 0.18, y + h, z + 0.12 + random() * 0.1];
  stalk(m, [x, y, z], top, 0.0105, rgb(0x4f6a2c));
  for (let i = 0; i < 16; i++) {
    const a = random() * 6.28, n = unit([Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5]), r = between(0.05, 0.2), f = random() ** 1.7 * 0.65;
    m.leaf(add(mix3([x, y, z], top, f), [Math.cos(a) * r, 0, Math.sin(a) * r]), n, unit(add([Math.cos(a), 0, Math.sin(a)], n, -0.3)), 0.13 * (1 - f * 0.5), 0.14 * (1 - f * 0.5), { color: leafColor({ colors: GREENS } as Leaves), through: 0.5, gloss: 0.1, sway: 0.25 * f });
  }
  const n = Math.round(h * 9);
  for (let i = 0; i < n; i++) {
    const f = 0.42 + 0.56 * (i / n), a = 1.4 + (random() - 0.5) * 3.4, way: V3 = [Math.cos(a), 0.15, Math.sin(a)], size = mixN(0.1, 0.032, Math.max(0, (f - 0.55) / 0.45)) * between(0.85, 1.15);
    bloom(m, add(mix3([x, y, z], top, f), way, 0.045), unit(way), size, 5, color, f < 0.85 ? rgb(0xf2e2a0) : null, f * 0.7);
  }
}
function delphinium(m: Painter, x: number, z: number, h: number, color: V3): void {
  const y = ground(x, z), top: V3 = [x + (random() - 0.5) * 0.1, y + h, z + random() * 0.1];
  stalk(m, [x, y, z], top, 0.0075, rgb(0x4f6a2c));
  for (let i = 0; i < h * 62; i++) {
    const f = 0.42 + 0.58 * random(), a = random() * 6.28, r = mixN(0.042, 0.01, (f - 0.42) / 0.58), n = unit([Math.cos(a), 0.2, Math.sin(a)]);
    m.leaf(add(mix3([x, y, z], top, f), n, r), n, beside(n), 0.036, 0.032, { color: vary(mix3(color, [0.8, 0.8, 0.95], random() * 0.25), 0.16), through: 0.5, sway: f * 0.7 }, i % 2 === 0);
  }
}
function daisies(m: Painter, x: number, z: number, r: number, n: number, color: V3, h = 0.32): void {
  for (let i = 0; i < n; i++) {
    const a = random() * 6.283, d = Math.sqrt(random()) * r, X = x + Math.cos(a) * d, Z = z + Math.sin(a) * d, y = ground(X, Z), top: V3 = [X + (random() - 0.5) * 0.09, y + h * between(0.7, 1.2), Z + (random() - 0.5) * 0.09];
    stalk(m, [X, y, Z], top, 0.0028);
    bloom(m, top, unit([(random() - 0.7) * 0.7, 1, random() * 0.9]), between(0.045, 0.065), 8, color, rgb(0xf0b52a), 0.7);
  }
}
function hydrangea(m: Painter, x: number, z: number, size: number, tint: V3): void {
  const y = ground(x, z);
  bush(m, [x, y, z], [size, size * 1.05, size], { n: Math.round(size * size * 1500), long: 0.12, wide: 0.075, colors: GREENS, gloss: 0.3, sway: 0.2 });
  for (let i = 0; i < size * 30; i++) {
    const d = unit([random() * 2 - 1, random() * 1.1 + 0.05, random() * 2 - 0.7]), c: V3 = [x + d[0] * size * 1.02, y + size * (0.5 + 0.56 * d[1]), z + d[2] * size * 1.02], r = between(0.055, 0.085), color = mix3(tint, rgb(0xe7b7d2), random() * 0.6);
    for (let k = 0; k < 60; k++) {
      const n = unit(ball());
      if (n[0] * d[0] + n[1] * d[1] + n[2] * d[2] < -0.35) continue;
      m.leaf(add(c, n, r), unit(add(n, ball(), 0.4)), beside(n), 0.03, 0.027, { color: vary(color, 0.17), through: 0.5, sway: 0.25 }, k % 3 === 0);
    }
  }
}
/** Leaves that cling to a wall where a slow noise lets them. */
function ivy(m: Painter, a: [number, number], b: [number, number], low: number, high: number, n: number, mask: (u: number, v: number) => number, colors = [rgb(0x3d5a26), rgb(0x4d6d2d), rgb(0x2f4a20), rgb(0x6a8638)]): void {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]), d: V3 = [(b[0] - a[0]) / long, 0, (b[1] - a[1]) / long], out: V3 = [-d[2], 0, d[0]];
  for (let i = 0; i < n; i++) {
    const u = random() * long, v = mixN(low, high, random()), k = mask(u, v);
    if (k < random()) continue;
    const thick = 0.03 + 0.13 * random() ** 1.6 * k, p: V3 = [a[0] + d[0] * u + out[0] * thick, v, a[1] + d[2] * u + out[2] * thick], nn = unit(add(add(out, [0, 0.55, 0]), ball(), 0.5)), down = unit(add([0, -1, 0], ball(), 0.55)), t = unit(add(down, nn, -(down[0] * nn[0] + down[1] * nn[1] + down[2] * nn[2])));
    m.leaf(p, nn, t, between(0.045, 0.075), between(0.045, 0.07), { color: times(vary(colors[Math.floor(random() * colors.length)], 0.2), 0.7 + 0.5 * (thick / 0.16)), through: 0.4, gloss: 0.35, sway: 0.12 });
  }
}
function roses(m: Painter): void {
  // Up one side of the door, over it and along under the eaves.
  const front = COTTAGE.front + 0.05, vine: V3[] = [];
  for (let i = 0; i <= 22; i++) {
    const f = i / 22, up = Math.min(1, f * 1.9), over = Math.max(0, (f - 0.45) / 0.55);
    vine.push([-0.86 + over * 2.6 + Math.sin(f * 21) * 0.07, up * 2.32 + Math.sin(f * 13) * 0.05 + Math.sin(over * 3.1) * 0.12, front + 0.07 + Math.sin(f * 31) * 0.03]);
  }
  m.stick(vine, (f) => 0.022 * (1 - f * 0.7), 0.02, (p) => ({ color: vary(rgb(0x6d5842), 0.25, noise(p[0] * 40, p[1] * 40)) }));
  for (let i = 0; i < 4200; i++) {
    const f = random() ** 0.75, at = vine[Math.floor(f * 21.99)], r = 0.1 + 0.2 * Math.min(1, f * 1.6), d = ball(), p: V3 = [at[0] + d[0] * r, at[1] + d[1] * r * 0.9, Math.max(front + 0.015, at[2] + 0.05 + d[2] * r * 0.7)], n = unit(add([0, 0.45, 0.8], ball(), 0.7)), t = unit(cross3(n, ball()));
    m.leaf(p, n, t, between(0.04, 0.062), between(0.028, 0.04), { color: leafColor({ colors: GREENS } as Leaves), through: 0.5, gloss: 0.3, sway: 0.2 });
  }
  for (let i = 0; i < 105; i++) {
    const f = 0.16 + 0.84 * random(), at = vine[Math.floor(f * 21.99)], r = 0.24;
    bloom(m, [at[0] + (random() - 0.5) * 2 * r, at[1] + (random() - 0.5) * 2 * r * 0.8, at[2] + between(0.12, 0.26)], unit([(random() - 0.6) * 0.8, random() * 0.5, 1]), between(0.075, 0.105), 7, mix3(rgb(0xf3b8b8), rgb(0xe88f9c), random()), rgb(0xf5dca0), 0.25, 3);
  }
}

/** Blades: more and longer ones where nobody treads, a few in the joints of the paving. */
function grass(m: Painter): void {
  m.begin('grass');
  const blade = (x: number, z: number, h: number, w: number, dry: number): void => {
    const y = ground(x, z), a = random() * 6.283, lean = between(0.08, 0.6), d = unit([Math.cos(a) * lean, 1, Math.sin(a) * lean]), side: V3 = unit([-Math.sin(a), 0, Math.cos(a)]), n = cross3(side, d), color = vary(mix3(mix3(rgb(0x4d6b28), rgb(0x7f9440), random()), rgb(0xb5a468), Math.min(1, dry * random() + (random() < 0.07 ? 0.8 : 0))), 0.26);
    m.spot(add([x, y, z], d, h * 0.42), n, d, h * 0.33, w, 0.0012, { color, normal: unit([n[0] * 0.8, 1, n[2] * 0.8]), through: 0.42, gloss: 0.24, sway: 0.25 + h * 2 });
    if (random() < 0.5) m.stop([x - side[0] * w * 2, y, z - side[2] * w * 2], [x + side[0] * w * 2, y, z + side[2] * w * 2], add([x, y, z], d, h), color, 0.5);
  };
  for (let i = 0; i < 150000; i++) {
    const x = between(WALL.left, WALL.right), z = between(3.2, WALL.front), c = court(x, z), b = bed(x, z);
    if (c < 0) {
      const f = flags(x, z);
      if (f.edge < 0.016 && fbm(x * 1.6, z * 1.6, 77) > 0.47 && random() < 0.42) blade(x, z, between(0.02, 0.06), 0.0028, 0.2);
      continue;
    }
    if (b < 0.02) continue;
    const clump = fbm(x * 2.6, z * 2.6, 12), edge = step(0.5, 0, c), near = Math.hypot(x - 0.7, z - 8) < 5.5 ? 0.62 : 0.34;
    if (random() > near * (0.55 + clump * 0.9)) continue;
    blade(x, z, between(0.035, 0.075) + clump * 0.05 + edge * 0.03 + step(0.35, 0.05, b) * 0.05, 0.0042, step(0.5, 0.8, fbm(x, z, 40)) * 0.8);
  }
  // Tall ones gone to seed at the edges of the beds, bent over by their heads.
  for (let i = 0; i < 2600; i++) {
    const x = between(WALL.left, WALL.right), z = between(3.6, 11.9), b = bed(x, z);
    if (b < -0.12 || b > 0.16 || court(x, z) < 0.1 || noise(x * 2.2, z * 2.2, 15) < 0.45) continue;
    const y = ground(x, z), h = between(0.16, 0.4), a = random() * 6.283, bow = h * between(0.2, 0.55), mid: V3 = [x + Math.cos(a) * bow * 0.3, y + h * 0.62, z + Math.sin(a) * bow * 0.3], top: V3 = [x + Math.cos(a) * bow, y + h, z + Math.sin(a) * bow], tone = mix3(rgb(0x7f9440), rgb(0xc9b478), random());
    stalk(m, [x, y, z], mid, 0.0017, tone, 0.3);
    stalk(m, mid, top, 0.0012, tone, 0.6);
    if (random() < 0.5) for (let k = 0; k < 4; k++) m.spot(add(mix3(mid, top, 0.72 + k * 0.1), ball(), 0.004), [0, 0, 1], unit(add(top, mid, -1)), 0.008, 0.0028, 0.0028, { color: vary(rgb(0xcdb583), 0.2), through: 0.5, sway: 0.8 });
  }
  for (let i = 0; i < 900; i++) {
    const x = between(WALL.left, WALL.right), z = between(4.3, 11.8);
    if (court(x, z) < 0.1 || bed(x, z) < 0.1 || noise(x * 0.9, z * 0.9, 70) < 0.5) continue;
    bloom(m, [x, ground(x, z) + between(0.06, 0.1), z], unit([random() - 0.5, 1.4, random() - 0.3]), 0.026, 7, [0.88, 0.86, 0.8], rgb(0xf0b52a), 0.4);
  }
  // Longer grass outside, against the wall.
  for (let i = 0; i < 6000; i++) {
    const x = between(-9, 9), z = between(12.5, 16);
    blade(x, z, between(0.12, 0.35), 0.007, 0.9);
  }
}

// ---- Trees

function tree(m: Painter, at: V3, input: Parameters<typeof DesignedTree.build>[0], l: Leaves, turn: number, wide: number, spread: number): void {
  const { shape } = DesignedTree.build(input, 'high'), c = Math.cos(turn), s = Math.sin(turn), put = (p: { x: number; y: number; z: number }): V3 => [at[0] + p.x * c + p.z * s, at[1] + p.y, at[2] - p.x * s + p.z * c];
  for (const limb of shape.limbs) {
    const points = limb.sections.map((k) => put(k.point)), r = limb.sections.map((k) => k.radius);
    if (r[0] < 0.006) continue;
    m.stick(points, (f) => Math.max(0.002, r[Math.min(r.length - 1, Math.round(f * (r.length - 1)))]), wide, (p, a, along) => {
      const ridge = noise(a * 4.5, along * 2.6, limb.id) * 0.6 + noise(a * 11, along * 7, limb.id) * 0.4;
      return { color: mix3(times(rgb(0x7d6a52), 0.45 + 0.95 * ridge), vary(rgb(0x7f8a4a), 0.2), step(0.5, 0.75, fbm(p[0] * 3, p[1] * 1.3, p[2] * 3)) * 0.5) };
    }, [0.16, 0.12, 0.08], random);
  }
  const each = l.n / shape.sprigs.length;
  let owed = 0;
  for (const g of shape.sprigs) {
    owed += each;
    const o = put(g.point);
    for (; owed >= 1; owed--) {
      const d = ball(), p = add(o, d, spread), n = unit(add([0, 0.75, 0], ball(), 1.0)), way = unit(add([d[0], -(l.droop ?? 0.3), d[2]], ball(), 0.5)), t = unit(add(way, n, -(way[0] * n[0] + way[1] * n[1] + way[2] * n[2])));
      m.leaf(p, n, t, l.long * between(0.7, 1.25), l.wide * between(0.75, 1.2), { color: leafColor(l), through: l.through ?? 0.6, gloss: l.gloss ?? 0.2, sway: l.sway ?? 0.55 });
    }
  }
}
/** Trees far away: heaps of light and dark green. */
function distantTrees(m: Painter): void {
  m.begin('far trees');
  for (let i = 0; i < 96; i++) {
    const a = random() * Math.PI * 2, d = 24 + 95 * random() ** 1.3, x = Math.cos(a) * d, z = 6 + Math.sin(a) * d, h = between(5, 10), y = ground(x, z), tone = mix3(rgb(0x4b5d27), rgb(0x86853a), random() * 0.7);
    // A crown is a heap of rounded boughs, the near ones made of more spots.
    const boughs = 5 + Math.floor(random() * 5), n = Math.round(clampN(4200 / d, 12, 130));
    for (let b = 0; b < boughs; b++) {
      const w = ball(), c: V3 = [x + w[0] * h * 0.3, y + h * (0.58 + 0.26 * w[1]), z + w[2] * h * 0.3], big = h * between(0.15, 0.25);
      for (let k = 0; k < n; k++) {
        const v = unit(add(ball(), [0, 0.2, 0])), s = big * between(0.13, 0.34) * Math.sqrt(26 / n), face = unit(add(v, ball(), 0.9));
        m.spot(add(c, v, big * between(0.7, 1.22)), face, beside(face), s, s * between(0.4, 0.8), s * 0.35, { color: vary(tone, 0.4), normal: unit(add(v, ball(), 0.6)), through: 0.25, alpha: between(0.7, 0.95) });
      }
      for (let k = 0; k < 3; k++) m.spot(c, ball(), [0, 1, 0], big * 0.42, big * 0.42, big * 0.42, { color: times(tone, 0.45), normal: [0, 1, 0], alpha: 0.95 });
    }
    m.leaf([x, y + h * 0.6, z], [0, 0, 1], [0, 1, 0], h * 0.8, h * 0.8, { color: tone, alpha: 0.001 });
  }
}

// ---- Things

const CLAY = rgb(0xb9673f);
function pot(m: Painter, x: number, z: number, r: number, h: number, tone = 1, y = ground(x, z)): V3 {
  const id = Math.floor(random() * 1e4), rough = (p: V3, _a: number, along: number): Look => {
    const lime = step(0.52, 0.78, fbm(p[0] * 9 + id, p[1] * 7, p[2] * 9)), damp = step(0.5, 0, (p[1] - y) / h + (noise(p[0] * 12, p[2] * 12, id) - 0.5) * 0.4);
    return { color: times(mix3(mix3(CLAY, rgb(0xd8c3a5), lime * 0.55), rgb(0x5a4a34), damp * 0.4), tone * (0.8 + 0.4 * noise(p[0] * 60, p[1] * 60 + along, p[2] * 60))) };
  };
  m.turned([x, y, z], [[0, 0.012], [r * 0.68, 0], [r * 0.93, h * 0.8], [r * 1.06, h * 0.81], [r * 1.08, h], [r * 0.95, h], [r * 0.9, h * 0.84]], 0.015, rough, { color: [0.4, 0.17, 0.09], random });
  m.turned([x, y, z], [[r * 0.9, h * 0.86], [0, h * 0.88]], 0.03, (p) => ({ color: vary(SOIL, 0.35, noise(p[0] * 40, p[2] * 40)) }), { random });
  return [x, y + h * 0.88, z];
}
function geranium(m: Painter, at: V3, size: number, color: V3): void {
  bush(m, at, [size, size * 0.9, size], { n: 420, long: 0.05, wide: 0.05, colors: GREENS, sway: 0.2 });
  for (let i = 0; i < 11; i++) {
    const a = random() * 6.28, r = Math.sqrt(random()) * size * 0.95, c: V3 = [at[0] + Math.cos(a) * r, at[1] + size * between(0.85, 1.25), at[2] + Math.sin(a) * r];
    stalk(m, [at[0] + Math.cos(a) * r * 0.5, at[1] + size * 0.4, at[2] + Math.sin(a) * r * 0.5], c, 0.0025);
    for (let k = 0; k < 26; k++) {
      const n = unit(add(unit(ball()), [0, 0.35, 0]));
      m.leaf(add(c, n, 0.028), n, beside(n), 0.026, 0.024, { color: vary(color, 0.15), through: 0.5, sway: 0.35 }, k % 2 === 0);
    }
  }
}
function bench(m: Painter, x: number, z: number, turn: number): void {
  const c = Math.cos(turn), s = Math.sin(turn), y = ground(x, z), put = (p: V3): V3 => [x + p[0] * c + p[2] * s, y + p[1], z - p[0] * s + p[2] * c];
  const wood = (seed: number) => (p: V3, u: number, v: number): Look => {
    const g = 0.6 * noise(u * 14, v * 7 + seed, 3) + 0.4 * noise(u * 5, v * 22 + seed, 4);
    return { color: times(mix3(rgb(0x9c8a72), rgb(0x7b6549), noise(p[0] * 3, p[1] * 3, seed)), 0.6 + 0.75 * g), gloss: 0.08 };
  };
  const part = (lo: V3, hi: V3, i: number): void => m.box(lo, hi, 0.018, wood(i), { random, turn: put, grain: 2, color: [0.3, 0.23, 0.16], bottom: false });
  for (let i = 0; i < 4; i++) part([-0.75, 0.42, -0.2 + i * 0.115], [0.75, 0.45, -0.2 + i * 0.115 + 0.098], i);
  for (let i = 0; i < 3; i++) part([-0.75, 0.56 + i * 0.125, -0.265], [0.75, 0.66 + i * 0.125, -0.24], 9 + i);
  for (const e of [-0.72, 0.66]) {
    part([e, 0, 0.2], [e + 0.06, 0.62, 0.255], 20);
    part([e, 0, -0.275], [e + 0.06, 0.93, -0.215], 21);
    part([e - 0.005, 0.62, -0.26], [e + 0.065, 0.65, 0.27], 22);
  }
  // A cushion, forgotten in the sun.
  const cloth = (p: V3, n: V3): Look => {
    const l = [(p[0] - x) * c - (p[2] - z) * s, 0, 0][0], stripe = Math.abs((((l + 2) * 18) % 1) - 0.5) < 0.2;
    return { color: vary(stripe ? rgb(0x9e4038) : rgb(0xe6dcc6), 0.08), normal: n };
  };
  for (let i = 0; i < 1700; i++) {
    const d = unit(ball()), k = 1 / (Math.abs(d[0]) ** 4 + Math.abs(d[1]) ** 4 + Math.abs(d[2]) ** 4) ** 0.25, p = put([0.42 + d[0] * k * 0.19, 0.505 + d[1] * k * 0.055, 0.01 + d[2] * k * 0.19]), n = unit([d[0] * c + d[2] * s, d[1] * 2.2, -d[0] * s + d[2] * c]);
    m.spot(p, n, beside(n), 0.0085, 0.0085, 0.002, cloth(p, n));
  }
  m.box([0.24, 0.455, -0.17], [0.6, 0.55, 0.19], 9, () => ({ color: [0.5, 0.3, 0.25], alpha: 0.001 }), { random, turn: put });
}
function barrel(m: Painter, x: number, z: number): void {
  const y = ground(x, z), staves = (p: V3, a: number): Look => {
    const h = p[1] - y, hoop = [0.12, 0.3, 0.6, 0.78].some((k) => Math.abs(h - k) < 0.018), board = Math.floor((a / 6.283) * 22), gap = Math.abs((((a / 6.283) * 22) % 1) - 0.5) > 0.46;
    return hoop ? { color: vary(rgb(0x4d423b), 0.25, noise(a * 20, h * 30)), gloss: 0.35 } : { color: times(mix3(rgb(0x6e543a), rgb(0x8f8168), hash(board)), (0.55 + 0.75 * noise(a * 40, h * 3, board)) * (gap ? 0.45 : 1)) };
  };
  m.turned([x, y, z], [[0.26, 0], [0.305, 0.22], [0.32, 0.45], [0.305, 0.68], [0.27, 0.9], [0.24, 0.9], [0.24, 0.8]], 0.019, staves, { color: [0.18, 0.12, 0.08], random });
  m.turned([x, y, z], [[0.24, 0.83], [0, 0.83]], 0.03, () => ({ color: [0.02, 0.025, 0.02], gloss: 1, glow: [0.16, 0, 0] }), { random });
}
function logs(m: Painter, x: number, z: number): void {
  // Split wood under the eaves; the cut ends look into the garden.
  for (let row = 0; row < 7; row++) for (let i = 0; i < 10 - (row % 2); i++) {
    const r = between(0.05, 0.066), cx = x + (i + (row % 2) * 0.5) * 0.128 + (random() - 0.5) * 0.012, cy = ground(x, z) + 0.06 + row * 0.108, front = z + between(-0.03, 0.03), id = Math.floor(random() * 1e5), pale = vary(rgb(0xc9a673), 0.2);
    m.turned([cx, cy, front], [[0, 0], [r, 0]], 0.0125, (p) => {
      const d = Math.hypot(p[0] - cx, p[1] - cy), ring = 0.82 + 0.24 * Math.sin(d * 620 + noise(p[0] * 40, p[1] * 40, id) * 4), rad = Math.abs(noise(Math.atan2(p[1] - cy, p[0] - cx) * 3, id, 4) - 0.5) < 0.05 ? 0.6 : 1;
      return { color: times(d > r * 0.86 ? rgb(0x5a4634) : pale, ring * rad) };
    }, { random, color: [0.5, 0.36, 0.2], tilt: (p) => [p[0], cy + (p[2] - front), front + (p[1] - cy)] });
    m.stick([[cx, cy, front], [cx, cy, front - 0.34]], () => r, 0.03, (p, a) => ({ color: times(rgb(0x6d5842), 0.5 + 0.8 * noise(a * 5, p[2] * 9, id)) }), [0.2, 0.14, 0.09], random);
  }
}
function wateringCan(m: Painter, x: number, z: number): void {
  const y = ground(x, z), zinc = (p: V3): Look => ({ color: times(mix3(rgb(0x9aa3a4), rgb(0x7c7468), step(0.45, 0.75, fbm(p[0] * 14, p[1] * 14, p[2] * 14))), 0.8 + 0.4 * noise(p[0] * 50, p[1] * 50, p[2] * 50)), gloss: 0.55 });
  m.turned([x, y, z], [[0.115, 0], [0.12, 0.02], [0.115, 0.24], [0.09, 0.27], [0.05, 0.275]], 0.013, zinc, { random, color: [0.3, 0.3, 0.29] });
  const spout: V3[] = [[x - 0.1, y + 0.05, z], [x - 0.2, y + 0.15, z + 0.03], [x - 0.3, y + 0.29, z + 0.06]], handle: V3[] = Array.from({ length: 9 }, (_, i) => [x + 0.04 + Math.sin((i / 8) * 3.0) * 0.13, y + 0.1 + (i / 8) * 0.28, z]);
  m.stick(spout, (f) => 0.022 - f * 0.009, 0.014, zinc, [0.3, 0.3, 0.29], random);
  m.stick(handle, () => 0.009, 0.014, zinc, [0.3, 0.3, 0.29], random);
  m.turned(add(spout[2], [0, 0, 0]), [[0.012, 0], [0.04, 0.03], [0, 0.034]], 0.011, zinc, { random, tilt: (p) => add(p, [-(p[1] - spout[2][1]) * 0.9, 0, 0]) });
}
function birdbath(m: Painter, x: number, z: number): void {
  const y = ground(x, z), stone = (p: V3): Look => ({ color: times(mix3(mix3(rgb(0xb0a690), LICHEN, step(0.5, 0.7, fbm(p[0] * 9, p[1] * 9, p[2] * 9))), MOSS, step(0.62, 0.8, fbm(p[0] * 5, p[1] * 5 + 9, p[2] * 5)) * 0.7), 0.6 + 0.7 * fbm(p[0] * 30, p[1] * 30, p[2] * 30)) });
  m.turned([x, y, z], [[0.22, 0], [0.22, 0.06], [0.13, 0.1], [0.085, 0.2], [0.075, 0.45], [0.1, 0.6], [0.2, 0.66], [0.33, 0.75], [0.34, 0.79], [0.31, 0.79], [0.26, 0.755]], 0.0175, stone, { random, color: [0.4, 0.36, 0.28] });
  m.turned([x, y, z], [[0.285, 0.77], [0, 0.77]], 0.022, () => ({ color: [0.03, 0.035, 0.03], gloss: 1, glow: [0.42, 0, 0] }), { random, color: [0.1, 0.12, 0.12] });
}
function fallen(m: Painter): void {
  // What the evening wind has brought down.
  for (let i = 0; i < 620; i++) {
    const x = between(-5, 5.5), z = between(4.2, 11.6), c = court(x, z);
    if (noise(x * 0.8, z * 0.8, 33) < random() * 0.9) continue;
    const y = ground(x, z) + (c < 0 ? flags(x, z).high + 0.003 : 0.05), n = unit([(random() - 0.5) * 0.5, 1, (random() - 0.5) * 0.5]), rose = Math.hypot(x, z - 4) < 2.2 && random() < 0.6;
    m.leaf([x, y, z], n, unit(cross3(n, ball())), rose ? 0.03 : between(0.035, 0.055), rose ? 0.025 : 0.028, { color: rose ? vary(rgb(0xefb0b4), 0.1) : vary([rgb(0xb98a3a), rgb(0x9c7a30), rgb(0xa2602c), rgb(0x8a8a3c)][i % 4], 0.2), through: 0.3 });
  }
}

export function garden(m: Painter): void {
  floor(m);
  m.begin('walls');
  gardenWall(m, [WALL.left, WALL.front], [WALL.left, WALL.back], 11);
  gardenWall(m, [WALL.right, WALL.back], [WALL.right, WALL.front], 23);
  gardenWall(m, [WALL.gate - WALL.gateHalf, WALL.front], [WALL.left, WALL.front], 37, 1.0, 0.03);
  gardenWall(m, [WALL.right, WALL.front], [WALL.gate + WALL.gateHalf, WALL.front], 41, 1.0, 0.03);
  cottage(m);
  m.begin('things');
  bench(m, -4.6, 8.9, Math.PI / 2 - 0.25);
  barrel(m, 3.75, 3.62);
  logs(m, -3.55, 3.62);
  wateringCan(m, 1.45, 4.75);
  birdbath(m, -2.2, 5.6);
  for (const [x, z, r, h, c] of [[1.02, 3.95, 0.17, 0.3, 0], [1.42, 4.18, 0.13, 0.22, 1], [-1.08, 3.98, 0.17, 0.3, 1], [4.25, 6.2, 0.2, 0.32, 2], [4.55, 6.75, 0.14, 0.24, 0], [-3.6, 9.65, 0.16, 0.27, 2]] as const) geranium(m, pot(m, x, z, r, h, between(0.85, 1.1)), r * 1.25, [rgb(0xd8322c), rgb(0xf0e9dd), rgb(0xe4577a)][c]);
  pot(m, 4.1, 6.98, 0.12, 0.2, 0.9);
  m.begin('flowers');
  roses(m);
  for (let i = 0; i < 24; i++) {
    const x = [-4.1, -3.9, -2.55, -2.35, -2.1, -1.75, 1.75, 2.05, 2.3, 2.55, 2.85, 3.1, 4.3, 4.5, -4.4, -1.55, -2.75, -3.3, 1.6, 2.7, 3.35, 3.95, -3.7, 2.45][i];
    hollyhock(m, x + (random() - 0.5) * 0.1, between(3.42, 3.62), between(1.25, 1.95), [rgb(0xe58aa0), rgb(0xf3dfc4), rgb(0xa92c48), rgb(0xf0c06a), rgb(0xf2ece0)][i % 5]);
  }
  for (let i = 0; i < 46; i++) delphinium(m, i < 25 ? between(1.5, 4.4) : between(-4.2, -1.4), between(3.5, 3.98), between(0.55, 1.2), [rgb(0x4d62c8), rgb(0x8d6ac9), rgb(0x5a78d8), rgb(0xc9bfe6)][i % 4]);
  // Leaves and small blossoms that close the bed between the tall ones.
  for (let i = 0; i < 26; i++) {
    const x = (i % 2 ? 1 : -1) * between(1.35, 4.35), z = between(3.6, 4.05), s = between(0.1, 0.19);
    bush(m, [x, ground(x, z), z], [s, s * between(1.2, 1.9), s], { n: 210, long: 0.065, wide: 0.03, colors: GREENS, droop: -0.2, sway: 0.3 });
    for (let k = 0; k < 7; k++) bloom(m, [x + (random() - 0.5) * s * 2, ground(x, z) + s * between(1.1, 2.1), z + random() * s], unit([(random() - 0.5) * 0.8, 0.8, 1]), between(0.022, 0.036), 5, [rgb(0xe86a8c), rgb(0xf4e9dc), rgb(0xd84a3a), rgb(0xf0b24a)][i % 4], rgb(0xf2d674), 0.4);
  }
  for (const x of [-3.0, -2.3, -1.6, 1.85, 2.5, 3.15]) lavender(m, x + (random() - 0.5) * 0.2, between(4.05, 4.25), between(0.2, 0.26), 62);
  daisies(m, 3.6, 4.15, 0.45, 46, [0.9, 0.88, 0.83]);
  daisies(m, -4.2, 4.2, 0.5, 40, rgb(0xf5d58a), 0.28);
  hydrangea(m, 5.75, 5.0, 0.5, rgb(0x8faee0));
  hydrangea(m, 5.8, 9.4, 0.46, rgb(0xc69ad4));
  for (const z of [6.1, 6.9, 7.7, 8.4]) lavender(m, 5.75 + (random() - 0.5) * 0.2, z, between(0.22, 0.28), 58);
  for (const [z, c] of [[5.9, 0], [6.5, 1], [7.4, 0], [8.1, 2], [10.4, 1], [10.9, 0]] as const) hollyhock(m, 6.15, z, between(1.2, 1.7), [rgb(0xf0a3b2), rgb(0xf4ead2), rgb(0xc23a55)][c]);
  for (const [x, z, s] of [[-6.05, 5.1, 0.42], [-6.0, 6.3, 0.36], [-6.05, 7.6, 0.3], [-6.0, 10.6, 0.5], [5.8, 10.7, 0.45], [-3.4, 11.7, 0.4], [3.2, 11.75, 0.42], [4.4, 11.65, 0.34]] as const) bush(m, [x, ground(x, z), z], [s, s * 1.25, s], { n: Math.round(s * s * 6200), long: 0.06, wide: 0.034, colors: GREENS });
  for (let i = 0; i < 12; i++) delphinium(m, between(-6.2, -5.85), between(4.6, 9.8), between(0.6, 1.0), i % 2 ? rgb(0xf0dfe8) : rgb(0x6f58bf));
  daisies(m, -2.2, 11.55, 0.5, 34, [0.9, 0.88, 0.83]);
  daisies(m, 2.4, 11.6, 0.4, 26, rgb(0xe88b4a), 0.3);
  m.begin('ivy');
  ivy(m, [WALL.right - 0.21, 3.2], [WALL.right - 0.21, 12], 0, 1.42, 11000, (u, v) => step(0.44, 0.6, fbm(u * 0.5, v * 0.7, 61)) * step(-0.2, 0.5, 1.6 - v));
  ivy(m, [WALL.left + 0.21, 12], [WALL.left + 0.21, 1], 0, 1.42, 7000, (u, v) => step(0.5, 0.64, fbm(u * 0.45 + 9, v * 0.7, 62)));
  ivy(m, [2.95, COTTAGE.front + 0.03], [4.2, COTTAGE.front + 0.03], 0, 2.5, 4200, (u, v) => step(0.35, 0.6, fbm(u * 1.1, v * 0.8, 9) + (u - 0.5) * 0.35 + 0.1), [rgb(0x4c6b2a), rgb(0x8a5a2c), rgb(0xa8452a), rgb(0x63802f)]);
  grass(m);
  m.begin('trees');
  tree(m, [-4.7, ground(-4.7, 10.7), 10.7], { preset: 'oak_medium', height: 5.6, seed: 31, spread: 1.2, years: 60 }, { n: 27000, long: 0.08, wide: 0.05, colors: [rgb(0x5a7532), rgb(0x718a3a), rgb(0x4a652b), rgb(0x9a8a3c)], through: 0.55, gloss: 0.25 }, 0.6, 0.032, 0.3);
  tree(m, [-6.0, ground(-6, 0.7), 0.7], { preset: 'aspen_medium', height: 6.4, seed: 12, years: 40 }, { n: 9000, long: 0.1, wide: 0.075, colors: [rgb(0x6c8440), rgb(0x839548), rgb(0x5c7634), rgb(0xa89a48)], through: 0.55, gloss: 0.25 }, 0.6, 0.032, 0.3);
  tree(m, [9.2, ground(9.2, 1.5), 1.5], { preset: 'ash_medium', height: 8.5, seed: 5, years: 60 }, { n: 11000, long: 0.15, wide: 0.1, colors: [rgb(0x64803a), rgb(0x7f9641), rgb(0x54702f)], through: 0.6 }, 2, 0.08, 0.42);
  tree(m, [-10.5, ground(-10.5, -1), -1], { preset: 'oak_medium', height: 9, seed: 77, years: 70 }, { n: 7000, long: 0.2, wide: 0.13, colors: [rgb(0x5f7a34), rgb(0x8a9340), rgb(0x4d682c)], through: 0.6 }, 1, 0.09, 0.45);
  tree(m, [-1.5, ground(-1.5, -9), -9], { preset: 'ash_medium', height: 10.5, seed: 9, years: 70 }, { n: 6000, long: 0.24, wide: 0.15, colors: [rgb(0x68803a), rgb(0x8c9844), rgb(0x54702f)], through: 0.6 }, 1, 0.1, 0.5);
  distantTrees(m);
  m.begin('leaves');
  fallen(m);
}
