/**
 * The fox, modelled in code: a sitting red fox of rods and eggs melted into each other, two ears folded from a leaf shape,
 * its bones, and how its fur lies: which way, how long and in which of three tones. Metres; it looks along +z.
 */
import { gridLine, SmoothShape, surfaceOf, type P3, type Part, type Surface } from './smooth';

/** The head is drawn at its own size and place, and then made a little larger and set lower: a young fox. */
const LARGER = 1.2, DRAWN: P3 = [0, 0.43, 0.045], SET: P3 = [0, 0.419, 0.05];
export const atHead = (x: number, y: number, z: number): P3 => [(x - DRAWN[0]) * LARGER + SET[0], (y - DRAWN[1]) * LARGER + SET[1], (z - DRAWN[2]) * LARGER + SET[2]];
const asDrawn = (x: number, y: number, z: number): P3 => [(x - SET[0]) / LARGER + DRAWN[0], (y - SET[1]) / LARGER + DRAWN[1], (z - SET[2]) / LARGER + DRAWN[2]];
const eye = { x: 0.0305, y: 0.4795, z: 0.1085, r: 0.0138 }, [ex, ey, ez] = atHead(eye.x, eye.y, eye.z);
export const EYE = { x: ex, y: ey, z: ez, r: eye.r * LARGER };
const nose: P3 = [0, 0.4475, 0.2];
export const NOSE = atHead(...nose);

/** An eye opens a little to its side, its outer corner a little higher. Radians, about z, then y. */
export const SLANT = { out: 0.4, up: 0.09 };
/** How far the edges of the lids stand above and below the middle of the eye when they are drawn; and open, and shut. */
const LIDS = { up: { drawn: 0.5, open: 0.76, shut: -0.36 }, down: { drawn: -0.45, open: -0.56, shut: -0.4 } } as const;
/** How far a lid has turned from the place it was drawn at, about the line through the corners. */
export const lidTurn = (upper: boolean, shut: number): number => { const l = upper ? LIDS.up : LIDS.down; return l.drawn - (l.open + (l.shut - l.open) * shut); };

/** The line the tail runs along, from the back round the left side to the front, and how thick it is under the fur. */
const TAIL = curved([
  [0, 0.075, -0.17, 0.026], [0.05, 0.052, -0.232, 0.03], [0.128, 0.047, -0.222, 0.035], [0.186, 0.047, -0.15, 0.039], [0.2, 0.047, -0.05, 0.04],
  [0.181, 0.046, 0.05, 0.038], [0.128, 0.044, 0.134, 0.033], [0.055, 0.042, 0.182, 0.026], [-0.012, 0.038, 0.197, 0.014],
]);
/** More points along a smooth line through these. */
function curved(line: readonly (readonly [number, number, number, number])[]): [number, number, number, number][] {
  const out: [number, number, number, number][] = [], at = (i: number) => line[Math.min(line.length - 1, Math.max(0, i))];
  for (let i = 0; i < line.length - 1; i++) for (let s = 0; s < 3; s++) {
    const t = s / 3, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    out.push([0, 1, 2, 3].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t)) as [number, number, number, number]);
  }
  return [...out, [...line[line.length - 1]] as [number, number, number, number]];
}

/** Bone names, their parent, and where they turn. */
export const BONES = [
  ['root', -1, [0, 0, 0]], ['hips', 0, [0, 0.12, -0.1]], ['chest', 1, [0, 0.24, -0.02]], ['neck', 2, [0, 0.35, 0.03]], ['head', 3, [0, 0.43, 0.055]],
  ['earL', 4, atHead(0.038, 0.518, 0.052)], ['earR', 4, atHead(-0.038, 0.518, 0.052)],
  ['lidUL', 4, [EYE.x, EYE.y, EYE.z]], ['lidUR', 4, [-EYE.x, EYE.y, EYE.z]], ['lidDL', 4, [EYE.x, EYE.y, EYE.z]], ['lidDR', 4, [-EYE.x, EYE.y, EYE.z]],
  ['tail1', 0, [0.05, 0.052, -0.232]], ['tail2', 11, [0.186, 0.047, -0.15]], ['tail3', 12, [0.181, 0.046, 0.05]], ['tail4', 13, [0.055, 0.042, 0.182]],
] as const satisfies readonly (readonly [string, number, P3])[];
export type BoneName = (typeof BONES)[number][0];
export const bone = (name: BoneName): number => BONES.findIndex(([n]) => n === name);

/** Which way the fur of a part lies, how long it is, and the bones that move the part. */
interface Coat {
  bones: readonly (readonly [BoneName, number])[];
  long: number;
  lie: P3 | ((x: number, y: number, z: number) => P3);
  /** 0 stands, 1 lies flat. */
  flat: number;
}

const both = (f: (s: 1 | -1, n: string) => (Part & Coat)[]): (Part & Coat)[] => [...f(1, 'L'), ...f(-1, 'R')];
const DOWN: P3 = [0, -1, -0.12];
/** On the head it runs away from the nose, over the top, and down behind. */
const SWEPT = (x: number, y: number, z: number): P3 => {
  const k = smooth(0.075, 0.02, z), l = Math.hypot(x, y - NOSE[1], z - NOSE[2]) || 1;
  return [(x / l) * (1 - k), ((y - NOSE[1]) / l) * (1 - k) - k, ((z - NOSE[2]) / l) * (1 - k) - 0.6 * k];
};

const ALL: readonly (Part & Coat)[] = [
  { name: 'hips', a: [0, 0.122, -0.108], radii: [0.09, 0.104, 0.104], melt: 0.03, bones: [['hips', 1]], long: 0.036, lie: [0, -1, -0.5], flat: 0.72 },
  { name: 'back', a: [0, 0.165, -0.095], b: [0, 0.305, -0.002], ra: 0.082, rb: 0.07, melt: 0.05, bones: [['hips', 0.5], ['chest', 0.5]], long: 0.036, lie: [0, -1, -0.45], flat: 0.74 },
  { name: 'chest', a: [0, 0.275, 0.036], radii: [0.068, 0.088, 0.066], melt: 0.05, bones: [['chest', 1]], long: 0.044, lie: (x) => [x * 5, -1, 0.05], flat: 0.62 },
  { name: 'belly', a: [0, 0.17, 0.0], radii: [0.062, 0.09, 0.06], melt: 0.05, bones: [['chest', 0.5], ['hips', 0.5]], long: 0.036, lie: DOWN, flat: 0.6 },
  ...both((s, n) => [
    { name: 'shoulder' + n, a: [s * 0.05, 0.262, 0.03], radii: [0.035, 0.07, 0.048], melt: 0.04, bones: [['chest', 1]], long: 0.032, lie: [s * 0.15, -1, -0.25], flat: 0.72 },
    { name: 'foreleg' + n, a: [s * 0.044, 0.21, 0.046], b: [s * 0.041, 0.05, 0.085], ra: 0.029, rb: 0.0155, melt: 0.035, bones: [['chest', 0.35], ['root', 0.65]], long: 0.012, lie: DOWN, flat: 0.8 },
    { name: 'forepaw' + n, a: [s * 0.042, 0.021, 0.1], radii: [0.0205, 0.0185, 0.029], turn: [0.12, s * 0.1, 0], melt: 0.022, bones: [['root', 1]], long: 0.0075, lie: [0, -0.35, 1], flat: 0.85 },
    ...[-0.013, -0.0045, 0.0045, 0.013].map((t, i): Part & Coat => ({ name: `toe${n}${i}`, a: [s * 0.044 + t, 0.0135, 0.1235 - Math.abs(t) * 0.45], radii: [0.0062, 0.0105, 0.0125], melt: 0.0045, bones: [['root', 1]], long: 0.0065, lie: [0, -0.5, 1], flat: 0.85 })),
    { name: 'thigh' + n, a: [s * 0.083, 0.098, -0.062], radii: [0.043, 0.082, 0.09], turn: [0.5, 0, s * -0.12], melt: 0.055, bones: [['hips', 0.6], ['root', 0.4]], long: 0.034, lie: [s * 0.1, -1, -0.15], flat: 0.74 },
    { name: 'foot' + n, a: [s * 0.098, 0.022, -0.04], b: [s * 0.106, 0.018, 0.068], ra: 0.021, rb: 0.017, melt: 0.025, bones: [['root', 1]], long: 0.01, lie: [0, -0.3, 1], flat: 0.8 },
    ...[-0.01, 0, 0.01].map((t, i): Part & Coat => ({ name: `hindtoe${n}${i}`, a: [s * 0.107 + t, 0.0125, 0.0845 - Math.abs(t) * 0.4], radii: [0.0062, 0.0098, 0.0115], melt: 0.0045, bones: [['root', 1]], long: 0.0065, lie: [0, -0.5, 1], flat: 0.85 })),
  ]),
  { name: 'neck', a: [0, 0.32, 0.018], b: [0, 0.44, 0.052], ra: 0.062, rb: 0.047, melt: 0.05, bones: [['neck', 1]], long: 0.046, lie: (x, _y, z) => [x * 7, -1, z > 0.05 ? 0.1 : -0.3], flat: 0.6 },
  { name: 'skull', a: [0, 0.485, 0.064], radii: [0.0565, 0.0465, 0.063], melt: 0.03, bones: [['head', 1]], long: 0.0125, lie: SWEPT, flat: 0.82 },
  { name: 'brow', a: [0, 0.4965, 0.1], radii: [0.038, 0.0235, 0.028], melt: 0.026, bones: [['head', 1]], long: 0.0095, lie: SWEPT, flat: 0.85 },
  ...both((s, n) => [
    { name: 'cheek' + n, a: [s * 0.038, 0.4555, 0.082], radii: [0.03, 0.028, 0.034], melt: 0.025, bones: [['head', 1]], long: 0.034, lie: [s * 1, -0.55, -0.6], flat: 0.66 },
    { name: 'muzzleside' + n, a: [s * 0.0125, 0.4445, 0.163], radii: [0.0125, 0.0115, 0.022], melt: 0.014, bones: [['head', 1]], long: 0.0055, lie: [s * 0.8, -0.35, -1], flat: 0.86 },
  ]),
  { name: 'muzzle', a: [0, 0.4655, 0.112], b: [0, 0.4505, 0.18], ra: 0.03, rb: 0.0135, melt: 0.024, bones: [['head', 1]], long: 0.0055, lie: [0, 0.2, -1], flat: 0.88 },
  { name: 'chin', a: [0, 0.437, 0.098], b: [0, 0.4315, 0.166], ra: 0.021, rb: 0.0088, melt: 0.016, bones: [['head', 1]], long: 0.008, lie: [0, -0.4, -1], flat: 0.75 },
  ...both((s, n) => [
    { name: 'socket' + n, a: [s * (eye.x + 0.005), eye.y, eye.z + 0.0115], radii: [0.0125, 0.0085, 0.0085], turn: [0, 0, s * 0.3], melt: 0.012, carve: true, bones: [['head', 1]], long: 0.005, lie: [s, 0.3, -1], flat: 0.9 },
  ]),
  ...TAIL.slice(1).map((b, i): Part & Coat => {
    const a = TAIL[i], at = (i + 0.5) / (TAIL.length - 1), k = Math.min(3, Math.floor(at * 4)), next = Math.min(3, k + 1), into = Math.min(1, Math.max(0, at * 4 - k));
    return {
      name: 'tail' + i, a: [a[0], a[1], a[2]], b: [b[0], b[1], b[2]], ra: a[3], rb: b[3], melt: 0.02,
      bones: i === 0 ? [['root', 0.6], ['tail1', 0.4]] : [[`tail${k + 1}` as BoneName, 1 - into * 0.5], [`tail${next + 1}` as BoneName, into * 0.5]],
      long: 0.05 + 0.016 * Math.sin(at * Math.PI), lie: [b[0] - a[0], b[1] - a[1], b[2] - a[2]], flat: 0.55,
    };
  }),
];

const HEAD = /skull|brow|cheek|muzzle|chin/, FORE = /foreleg|forepaw|^toe/, HIND = /foot|hindtoe/;
const PARTS = ALL.map((p): Part & Coat => (!HEAD.test(p.name) && !p.name.startsWith('socket') ? p : {
  ...p, a: atHead(...p.a), melt: p.melt * LARGER, ...(p.b ? { b: atHead(...p.b), ra: p.ra! * LARGER, rb: p.rb! * LARGER } : { radii: p.radii!.map((r) => r * LARGER) as unknown as P3 }),
}));

export interface FoxModel extends Surface {
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  /** Which way the fur lies (its length says how flat), and how long it is. */
  comb: Float32Array;
  /** Light, dark, how thick it stands, and how much light reaches the skin. */
  tone: Float32Array;
}

const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

const shape = new SmoothShape(PARTS);
/** The nearest spot of the skin. */
export function onFox(x: number, y: number, z: number, above = 0): P3 {
  const n = [0, 0, 0];
  for (let i = 0; i < 6; i++) {
    const d = shape.at(x, y, z) - above;
    shape.normal(x, y, z, n);
    x -= n[0] * d; y -= n[1] * d; z -= n[2] * d;
  }
  return [x, y, z];
}

/** `fine` 1 for strong machines; larger is coarser. */
export function buildFox(fine = 1): FoxModel {
  // The head has the finest detail, so the grid is finer there.
  const body = surfaceOf(shape,
    gridLine(-0.17, 0.27, (x) => fine * (Math.abs(x) < 0.074 ? 0.0052 : 0.0078)),
    gridLine(-0.012, 0.58, (y) => fine * (y > 0.39 ? 0.0046 : y < 0.03 ? 0.0052 : 0.0085)),
    gridLine(-0.29, 0.25, (z) => fine * (z > 0.085 && z < 0.22 ? 0.0052 : 0.0078)));
  const extra = [ear(1, fine), ear(-1, fine), lid(1, true, fine), lid(-1, true, fine), lid(1, false, fine), lid(-1, false, fine)], count = body.position.length / 3 + extra.reduce((n, e) => n + e.position.length / 3, 0);
  const model: FoxModel = {
    position: new Float32Array(count * 3), normal: new Float32Array(count * 3), index: new Uint32Array(body.index.length + extra.reduce((n, e) => n + e.index.length, 0)),
    skinIndex: new Uint16Array(count * 4), skinWeight: new Float32Array(count * 4), comb: new Float32Array(count * 4), tone: new Float32Array(count * 4),
  };
  model.position.set(body.position);
  model.normal.set(body.normal);
  model.index.set(body.index);
  const share: number[] = [], weight = new Float32Array(BONES.length), n = body.position.length / 3;
  for (let i = 0; i < n; i++) {
    const x = body.position[i * 3], y = body.position[i * 3 + 1], z = body.position[i * 3 + 2], nx = body.normal[i * 3], ny = body.normal[i * 3 + 1], nz = body.normal[i * 3 + 2];
    shape.shares(x, y, z, y > 0.4 ? 0.007 : 0.013, share);
    weight.fill(0);
    let long = 0, flat = 0, lx = 0, ly = 0, lz = 0;
    PARTS.forEach((p, j) => {
      const w = share[j];
      if (w < 1e-3) return;
      const lie = typeof p.lie === 'function' ? p.lie(x, y, z) : p.lie, l = Math.hypot(lie[0], lie[1], lie[2]);
      lx += (lie[0] / l) * w; ly += (lie[1] / l) * w; lz += (lie[2] / l) * w;
      long += p.long * w; flat += p.flat * w;
      for (const [b, v] of p.bones) weight[bone(b)] += v * w;
    });
    paint(model.tone, i, x, y, z, nz, share);
    long *= trim(x, y, z);
    comb(model, i, lx, ly, lz, flat, long);
    strongest(model, i, weight);
    // How open the spot is, from the shape itself: what is close to other parts of the body gets less light.
    let open = 0;
    for (const s of [0.012, 0.03, 0.06, 0.1]) open += clamp(shape.at(x + nx * s, y + ny * s, z + nz * s) / s, 0, 1);
    model.tone[i * 4 + 3] = (0.25 + (0.75 * open) / 4) * (0.55 + 0.45 * smooth(0, 0.07, y));
  }
  let at = n, face = body.index.length;
  extra.forEach((e) => {
    model.position.set(e.position, at * 3);
    model.normal.set(e.normal, at * 3);
    model.index.set(e.index.map((v) => v + at), face);
    e.fur.forEach((f, i) => {
      const o = at + i;
      model.tone.set([f.light, f.dark, f.thick ?? 1, f.open], o * 4);
      comb(model, o, f.lie[0], f.lie[1], f.lie[2], f.flat, f.long);
      model.skinIndex.set([bone(e.bone), bone('head'), 0, 0], o * 4);
      model.skinWeight.set([f.turns, 1 - f.turns, 0, 0], o * 4);
    });
    at += e.position.length / 3;
    face += e.index.length;
  });
  return model;
}

/** Shorter round the eyes, the nose and under the feet. */
function trim(x: number, y: number, z: number): number {
  const eye = Math.hypot(Math.abs(x) - EYE.x, y - EYE.y, z - EYE.z - 0.008), nose = Math.hypot(x, y - NOSE[1], z - NOSE[2] + 0.004);
  return (0.18 + 0.82 * smooth(0.012, 0.036, eye)) * (0.15 + 0.85 * smooth(0.008, 0.025, nose)) * (0.3 + 0.7 * smooth(0.0, 0.02, y));
}

/** The three tones: the main one, the light one (bib, cheeks, tip of the tail) and the dark one (socks, a streak by the muzzle). */
function paint(tone: Float32Array, i: number, x: number, y: number, z: number, nz: number, share: readonly number[]): void {
  let head = 0, tail = 0, leg = 0, foot = 0;
  PARTS.forEach((p, j) => {
    if (HEAD.test(p.name)) head += share[j];
    else if (p.name.startsWith('tail')) tail += share[j];
    else if (FORE.test(p.name)) leg += share[j];
    else if (HIND.test(p.name)) foot += share[j];
  });
  const ax = Math.abs(x), wave = 0.006 * Math.sin(x * 190 + y * 120) + 0.004 * Math.sin(y * 260 - z * 150);
  // Bib: chin, throat and chest, narrowing towards the belly.
  const front = smooth(-0.1, 0.35, nz), wide = 0.052 * smooth(0.12, 0.3, y) + 0.012;
  let light = front * (1 - smooth(wide - 0.012, wide + 0.014, ax + wave)) * smooth(0.1, 0.17, y) * (1 - smooth(0.44, 0.46, y)), dark = 0;
  if (head > 0.05) {
    const drawn = asDrawn(x, y, z), ax = Math.abs(drawn[0]);
    [x, y, z] = drawn;
    // The mask: white below a line from the nose, under the eye, to the cheek.
    const line = 0.4615 + 0.03 * smooth(0.028, 0.075, ax) - 0.004 * smooth(0.02, 0.028, ax) + wave * 0.35, below = 1 - smooth(line - 0.005, line + 0.004, y);
    const bridge = z > 0.15 ? smooth(0.0075, 0.013, ax + (0.4615 - y) * 0.4) : 1;
    light = Math.max(light, head * below * bridge * smooth(0.02, 0.07, z + ax * 0.5));
    // Small light spots over the eyes, and the dark streak from the eye down to the muzzle.
    light = Math.max(light, 0.16 * Math.exp(-(((ax - 0.021) / 0.008) ** 2) - ((y - 0.504) / 0.006) ** 2) * smooth(0.08, 0.1, z));
    const t = clamp((z - 0.122) / 0.045), sx = 0.0245 - 0.0095 * t, sy = 0.4715 - 0.013 * t;
    dark = Math.max(dark, 0.8 * Math.exp(-(((ax - sx) / 0.0046) ** 2) - ((y - sy) / 0.0062) ** 2) * smooth(0.115, 0.128, z) * (1 - smooth(0.165, 0.18, z)));
    dark = Math.max(dark, 0.85 * (1 - smooth(0.012, 0.0172, Math.hypot(ax - eye.x, y - eye.y, (z - eye.z) * 0.6))));
    dark = Math.max(dark, 0.7 * (1 - smooth(0.012, 0.018, Math.hypot(x, y - nose[1], z - nose[2]))));
  }
  if (tail > 0.3) {
    const tip = 1 - smooth(0.06, 0.085, x + wave * 1.5 + (z < 0.1 ? 1 : 0));
    light = Math.max(light, tip * tail);
    dark = Math.max(dark, tail * 0.55 * smooth(0.06, 0.085, x) * (1 - smooth(0.1, 0.135, x + wave)) * (z > 0.1 ? 1 : 0));
  }
  if (leg > 0.05) dark = Math.max(dark, smooth(0.2, 0.75, leg) * (1 - smooth(0.105, 0.175, y + wave * 2 + (nz < 0 ? 0.02 : 0))));
  if (foot > 0.05) dark = Math.max(dark, foot * smooth(-0.03, 0.03, z));
  tone[i * 4] = light * (1 - dark);
  tone[i * 4 + 1] = dark;
  // Bare round the eye and the nose.
  if (head > 0.05) tone[i * 4 + 2] = smooth(eye.r + 0.0002, eye.r + 0.004, Math.hypot(Math.abs(x) - eye.x, y - eye.y, z - eye.z)) * smooth(0.011, 0.014, Math.hypot(x, y - nose[1], z - nose[2]));
  else tone[i * 4 + 2] = 1;
}

/** Keeps the direction on the surface. */
function comb(m: FoxModel, i: number, x: number, y: number, z: number, flat: number, long: number): void {
  const nx = m.normal[i * 3], ny = m.normal[i * 3 + 1], nz = m.normal[i * 3 + 2], d = x * nx + y * ny + z * nz;
  x -= nx * d; y -= ny * d; z -= nz * d;
  // Where the fur would point straight in or out it stands instead of turning at random.
  const l = Math.hypot(x, y, z), s = l < 1e-6 ? 0 : (flat * smooth(0.02, 0.4, l)) / l;
  m.comb.set([x * s, y * s, z * s, long], i * 4);
}

function strongest(m: FoxModel, i: number, weight: Float32Array): void {
  let sum = 0;
  for (let k = 0; k < 4; k++) {
    let best = 0;
    for (let b = 1; b < weight.length; b++) if (weight[b] > weight[best]) best = b;
    m.skinIndex[i * 4 + k] = best;
    sum += m.skinWeight[i * 4 + k] = Math.max(0, weight[best]);
    weight[best] = -1;
  }
  for (let k = 0; k < 4; k++) m.skinWeight[i * 4 + k] /= sum;
}

interface PatchFur { light: number; dark: number; lie: P3; flat: number; long: number; open: number; turns: number; thick?: number }
type Patch = Surface & { fur: PatchFur[]; bone: BoneName };

/** Half of a shell round the eye, a little puffed: a lid. Its edge is a line from corner to corner, dark and bare. */
function lid(s: 1 | -1, upper: boolean, fine: number): Patch {
  const across = Math.max(8, Math.round(16 / fine)), deep = Math.max(4, Math.round(7 / fine)), k = upper ? 1 : -1, from = LIDS[upper ? 'up' : 'down'].drawn, position: number[] = [], normal: number[] = [], index: number[] = [], fur: PatchFur[] = [];
  const co = Math.cos(s * SLANT.out), so = Math.sin(s * SLANT.out), cu = Math.cos(s * SLANT.up), su = Math.sin(s * SLANT.up);
  const turned = (x: number, y: number, z: number): P3 => { const a = x * cu - y * su, b = x * su + y * cu; return [a * co + z * so, b, z * co - a * so]; };
  for (let j = 0; j <= deep; j++) for (let i = 0; i <= across; i++) {
    const v = j / deep, a = (i / across) * Math.PI, e = from + k * 1.75 * Math.pow(v, 1.25), r = EYE.r * (1.045 + 0.035 * smooth(0, 0.35, v) * Math.sin(a)), out = turned(Math.cos(a), Math.sin(a) * Math.sin(e), Math.sin(a) * Math.cos(e));
    position.push(EYE.x * s + out[0] * r, EYE.y + out[1] * r, EYE.z + out[2] * r);
    normal.push(...out);
    const way = turned(s * 0.35, k * Math.cos(e), -k * Math.sin(e)), rim = 1 - smooth(0.1, 0.24, v);
    fur.push({ light: (upper ? 0.06 : 0.45) * (1 - rim) * smooth(0.25, 0.5, v), dark: 0.95 * (1 - smooth(0.14, upper ? 0.34 : 0.42, v)), lie: way, flat: 0.8, long: 0.0016 + 0.0034 * smooth(0.1, 0.6, v), open: 0.9, turns: 1, thick: smooth(0.04, 0.12, v) * smooth(0.02, 0.12, Math.sin(a)) });
  }
  for (let j = 0; j < deep; j++) for (let i = 0; i < across; i++) {
    const a = j * (across + 1) + i, b = a + 1, c = a + across + 1, d = c + 1;
    if (upper) index.push(a, c, b, b, c, d);
    else index.push(a, b, c, b, d, c);
  }
  return { position: Float32Array.from(position), normal: Float32Array.from(normal), index: Uint32Array.from(index), fur, bone: `lid${upper ? 'U' : 'D'}${s > 0 ? 'L' : 'R'}` as BoneName };
}

/** One ear: a leaf, wide at the bottom and pointed, folded into a cup that opens forward and a little outward. */
function ear(s: 1 | -1, fine: number): Patch {
  const across = Math.max(6, Math.round(14 / fine)), up = Math.max(6, Math.round(16 / fine)), HIGH = 0.098, WIDE = 0.0395;
  const root: P3 = [s * 0.0335, 0.492, 0.055], U = unit([s * 0.3, 1, -0.06]), F = unit(minus([s * 0.42, 0, 1], U)), R = cross(U, F);
  const position: number[] = [], index: number[] = [], fur: PatchFur[] = [];
  for (const side of [0, 1]) for (let j = 0; j <= up; j++) for (let i = 0; i <= across; i++) {
    const u = (i / across) * 2 - 1, v = j / up, w = WIDE * Math.pow(1 - Math.pow(v, 1.55), 0.86) * (0.6 + 0.4 * smooth(0, 0.3, v)) + 0.0005;
    // The cup is deepest low down; the back of the ear is a little thicker than the fold itself.
    const round = 1 - u * u, deep = -(0.019 * (1 - v * 0.75)) * round - (side ? 0 : 0.0042 * round * (1 - v * 0.6)) + 0.004 * v * v, bow = 0.004 * Math.sin(v * Math.PI) * s;
    const x = u * w + bow, h = v * HIGH;
    position.push(...atHead(root[0] + R[0] * x + U[0] * h + F[0] * deep, root[1] + R[1] * x + U[1] * h + F[1] * deep, root[2] + R[2] * x + U[2] * h + F[2] * deep));
    const edge = Math.abs(u), base = 1 - smooth(0.05, 0.5, v), inside = side === 1;
    fur.push(inside
      ? { light: 0.6 + 0.4 * edge - 0.3 * v, dark: 0.34 * (1 - edge) * (1 - 0.6 * v) + 0.3 * smooth(0.75, 1, v) * edge, lie: [U[0] - R[0] * u * 0.9 + F[0] * 0.3, U[1] - R[1] * u * 0.9 + F[1] * 0.3, U[2] - R[2] * u * 0.9 + F[2] * 0.3], flat: 0.55, long: 0.005 + 0.03 * edge ** 2 * (1 - smooth(0.5, 0.95, v)) + 0.012 * base, open: 1.55 + 0.4 * v, turns: smooth(0.02, 0.22, v) }
      : { light: 0, dark: smooth(0.3, 0.72, v + 0.12 * edge), lie: U, flat: 0.86, long: 0.0075 + 0.008 * base, open: 1, turns: smooth(0.02, 0.22, v) });
  }
  const row = across + 1, sheet = row * (up + 1);
  for (let j = 0; j < up; j++) for (let i = 0; i < across; i++) {
    const a = j * row + i, b = a + 1, c = a + row, d = c + 1;
    // The back faces away from F, the inside towards it.
    index.push(a, c, b, b, c, d, sheet + a, sheet + b, sheet + c, sheet + b, sheet + d, sheet + c);
  }
  // Two sheets that share their rim: the same place, but each its own point, so that the edge stays crisp under the fur.
  const p = Float32Array.from(position), normal = new Float32Array(p.length), I = Uint32Array.from(index);
  for (let k = 0; k < I.length; k += 3) {
    const a = I[k] * 3, b = I[k + 1] * 3, c = I[k + 2] * 3, n = cross([p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]);
    for (const o of [a, b, c]) for (let q = 0; q < 3; q++) normal[o + q] += n[q];
  }
  for (let k = 0; k < normal.length; k += 3) {
    const l = Math.hypot(normal[k], normal[k + 1], normal[k + 2]) || 1;
    for (let q = 0; q < 3; q++) normal[k + q] /= l;
  }
  return { position: p, normal, index: I, fur, bone: s > 0 ? 'earL' : 'earR' };
}

function cross(a: P3, b: P3): P3 { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function unit(a: P3): P3 { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; }
/** `a` without its part along the unit vector `n`. */
function minus(a: P3, n: P3): P3 { const d = a[0] * n[0] + a[1] * n[1] + a[2] * n[2]; return [a[0] - n[0] * d, a[1] - n[1] * d, a[2] - n[2] * d]; }
