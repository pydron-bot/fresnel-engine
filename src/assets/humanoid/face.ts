/**
 * A head whose face can move (`src/assets/humanoid/face.ts`): one smooth surface with real slits for the eyes and the
 * mouth, eyeballs, teeth and ears, and what every {@link FACE_SHAPES shape} does to it. Its outline is the outline of
 * `faceSurface`, so hair, caps and glasses made for that head fit.
 *
 * Nothing is sculpted by hand: `faceGeometry` works the surface out from numbers, and a shape is the difference between
 * working it out with that number at 0 and at 1. Metres, about the skull's centre, for a head of {@link FACE_HEAD}.
 */
import * as THREE from 'three';
import { faceSurface, skullAt } from './head';

/** Half width, height and depth of the head the face is made for; scale it to any other. */
export const FACE_HEAD = { ax: 0.088, ay: 0.118, az: 0.105 } as const;

/**
 * What a face can do, each 0 to 1 (a little over is fine), then what makes one face differ from the next.
 * `blinkL`/`blinkR`: the lids meet. `wide`: the eyes wide open. `squint`: the lower lids up. `open`: the jaw drops.
 * `smile`, `frown`: the corners of the mouth. `round`: the lips forward and together. `stretch`: the lips drawn wide and
 * apart. `browUp`; `browDown`: down and together; `browSad`: the inner ends up.
 * Of the person: `full` round cheeks, `long` below the eyes, `old` with folds and hollow cheeks, `soft` in jaw and brow.
 */
export const FACE_SHAPES = [
  'blinkL', 'blinkR', 'wide', 'squint', 'open', 'smile', 'frown', 'round', 'stretch', 'browUp', 'browDown', 'browSad',
  'slim', 'nose', 'lips', 'jaw', 'full', 'long', 'old', 'soft',
] as const;
export type FaceShape = (typeof FACE_SHAPES)[number];
/** How many of {@link FACE_SHAPES} move; the rest belong to the person. */
export const FACE_MOVES = 12;
export type FaceNumbers = Partial<Record<FaceShape, number>>;

/** What a vertex of the face is part of (attribute `aPart`). */
export const FACE_PART = { SKIN: 0, EYE: 1, TEETH: 2, MOUTH: 3, LASH: 4, RIM: 5, EAR: 6, HAIR: 7 } as const;

/** Where things are, in millimetres from the head's centre. */
export const FACE_AT = {
  eye: { x: 31, y: 15, half: 15.6, ball: 17, up: 6.3, down: 4.8 },
  mouth: { y: -61.5, half: 24 },
  brow: { y: 35 },
} as const;

const { eye: EYE, mouth: MOUTH } = FACE_AT;
const AX = FACE_HEAD.ax * 1000, AY = FACE_HEAD.ay * 1000, AZ = FACE_HEAD.az * 1000;
const deg = Math.PI / 180;
const bell = (x: number, y: number, sx: number, sy: number): number => Math.exp(-0.5 * ((x / sx) ** 2 + (y / sy) ** 2));
const ramp = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Height of the nose over the face along its middle: millimetres up, then forward. */
const NOSE: readonly (readonly [number, number])[] = [[-42, 0], [-38, 3], [-34, 11], [-30, 20], [-25, 24], [-19, 22.5], [-10, 17.5], [2, 12.5], [12, 9], [20, 7.5], [30, 5], [44, 0]];
function along(table: readonly (readonly [number, number])[], y: number): number {
  if (y <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) if (y <= table[i][0]) {
    const [a, u] = table[i - 1], [b, v] = table[i], t = (y - a) / (b - a);
    return mix(u, v, t * t * (3 - 2 * t) * 0.5 + t * 0.5);
  }
  return table[table.length - 1][1];
}

/** How far the face stands out from the skull at a spot, mm. */
function relief(x: number, y: number, n: Required<FaceNumbers>): number {
  const u = Math.abs(x);
  let z = 0;
  // Brow, the hollow the eye lies in, cheekbone, cheek.
  z += (3.7 - 1.8 * n.slim - 2.2 * n.soft + 0.8 * n.old) * bell(u - 26, y - 35, 17, 7) + 1.5 * bell(x, y - 34, 8, 8);
  z -= (8.8 - 1.4 * n.soft + 1.6 * n.old) * bell(u - 27, y - 14, 13, 9.5) + 3 * bell(u - 16, y - 13, 5, 8);
  z += (4.6 + n.slim) * bell(u - 46, y + 10, 14, 11) + 2.5 * bell(u - 33, y + 27, 14, 14);
  z += (3 + 6 * n.full - 5.5 * n.old - 2.5 * n.slim) * bell(u - 42, y + 38, 15, 17) + 3 * n.full * bell(u - 26, y + 88, 16, 12);
  // Age: a fold from the nose to beside the mouth, bags under the eyes, the skin loose along the jaw.
  z += n.old * (-3 * bell(u - 29 - (y + 45) * -0.22, y + 47, 2.8, 13) + 1.6 * bell(u - 30, y - 2, 11, 3) - 1.7 * bell(u - 31, y + 4, 12, 2.6) + 3.4 * bell(u - 42, y + 80, 9, 8));
  // The nose, narrow at the bridge, with its wings.
  const big = 1 + 0.28 * n.nose - 0.12 * n.slim, half = (y > -8 ? mix(6.6, 5.6, ramp(-8, 16, y)) : mix(8.2, 6.6, ramp(-28, -8, y))) * (1 + 0.16 * n.nose - 0.1 * n.slim);
  z += along(NOSE, y) * big * Math.exp(-0.5 * (u / half) ** 2.4);
  z += 9 * big * bell(u - 11.5 * (1 + 0.1 * n.nose), y + 31, 4.2, 4.4);
  // The part round the mouth, the groove under the nose, the lips, the chin.
  z += 5 * bell(x, y + 58, 23, 17) - 1.3 * bell(x, y + 46, 2.6, 5);
  const along2 = Math.max(0, 1 - (u / 25) ** 2), full = 1 + 0.55 * n.lips;
  z += 3.2 * full * Math.sqrt(along2) * bell(0, y + 57, 1, 3.4) + 4.2 * full * Math.sqrt(along2) * bell(0, y + 67.5, 1, 4);
  z -= 3 * bell(x, y + 77, 15, 4.5) + 1 * bell(u - 25, y + 62, 4, 6);
  z += (6.5 + 2.5 * n.jaw - 1.5 * n.slim - 2 * n.soft) * bell(x, y + 92, 15 + 4 * n.jaw - 3 * n.slim, 10);
  // A smile lifts the cheeks and cuts a fold beside the mouth.
  const lift = n.smile + 0.35 * n.squint;
  z += 4.6 * lift * bell(u - 39, y + 20, 11, 11) - 2 * n.smile * bell(u - 31, y + 50, 4, 10);
  z += 5.5 * n.round * bell(x, y + 61.5, 14, 11);
  // Brows drawn together make a fold between them.
  z -= 1.6 * n.browDown * (bell(u - 4.5, y - 32, 1.8, 7)) - 1.6 * n.browDown * bell(u - 12, y - 32, 6, 5);
  return z;
}

/** Front of an eyeball at a spot, mm; far behind the face where there is none. */
function ballFront(x: number, y: number): number {
  const dx = Math.abs(x) - EYE.x, dy = y - EYE.y, r = EYE.ball ** 2 - dx * dx - dy * dy;
  return ballDeep + Math.sqrt(Math.max(0, r)) - (r < 0 ? Math.sqrt(-r) * 1.5 : 0);
}

/** Shape of an open lid's edge from the inner to the outer corner, 0 to 1. */
const lidUp = (s: number): number => Math.max(0, 1 - Math.abs(s + 0.12 * (1 - s * s)) ** 2.3) ** 0.8;
const lidLow = (s: number): number => Math.max(0, 1 - Math.abs(s - 0.14 * (1 - s * s)) ** 2.2);

// Angles round the head from the face's middle: the corners of the eyes and of the mouth are among them.
const EYE_IN = 3, EYE_OUT = 11, MOUTH_END = 6;
const COLS = [0, 3.4, 7, 10.7, 13.4, 16.7, 20.2, 23, 25.8, 28.6, 31.4, 34, 38.5, 45, 53, 63, 75, 88, 104, 122, 141, 160, 180];
/** Heights, mm, from under the chin to the crown. The two slits are rows of their own. */
const ROWS = [-120.4, -114, -106, -98, -90, -83, -77.5, -73, -69.5, -66, -63.5, MOUTH.y, MOUTH.y, -59.5, -57, -54, -50, -45, -41, -37.5, -34, -30.5, -27, -23, -18, -12, -6, -1, 3.5, 7.5, 10.5, 13, EYE.y, EYE.y, 17, 19.5, 22.5, 26, 30, 34, 38.5, 45, 54, 66, 80, 94, 106, 113];
const MOUTH_ROW = ROWS.indexOf(MOUTH.y), EYE_ROW = ROWS.indexOf(EYE.y);

const ballDeep = skullAt(EYE.y / AY).front * AZ * Math.cos(Math.asin(EYE.x / (skullAt(EYE.y / AY).w * AX))) - 17.2;

/** How much of the jaw's turn a spot takes: all below the mouth, none above, blending beside it. */
function withJaw(x: number, y: number, z: number, low: boolean): number {
  const beside = Math.max(0, Math.abs(x) - MOUTH.half * 0.86), soft = 2 + beside * 2.1;
  const t = beside === 0 ? (low ? 1 : 0) : ramp(-soft, soft, MOUTH.y - y + (low ? 1.5 : -1.5));
  return t * ramp(-25, 45, z);
}

interface Spot { p: [number, number, number]; at: [number, number] }

/** Where a spot of the face's surface is, mm: `low` says which edge of a slit it belongs to. */
function place(col: number, side: number, row: number, n: Required<FaceNumbers>): Spot {
  const v = ROWS[row] / AY, a = COLS[col] * deg, s = skullAt(v), cos = Math.cos(a), low = row <= MOUTH_ROW;
  const slim = 1 - (0.07 * n.slim - 0.05 * n.jaw + 0.055 * n.soft - 0.07 * n.full) * bell(0, ROWS[row] + (n.full > 0 ? 68 : 85), 1, 34);
  let x = s.w * AX * Math.sin(a) * slim, y = ROWS[row];
  const at: [number, number] = [side * x, y], front = Math.max(0, cos);
  // The skull under a place that moved is the skull at the new place.
  const skullZ = (px: number, py: number): number => {
    const k = skullAt(py / AY), sin = Math.min(1, px / (k.w * AX * slim));
    return (cos >= 0 ? k.mid + (k.front - k.mid) * Math.sqrt(1 - sin * sin) : k.mid + (k.mid - k.back) * cos) * AZ;
  };

  // ---- Brow: the skin of the forehead goes with it.
  const brow = bell(0, y - 36, 1, 9) * ramp(62, 40, x) * front, inner = ramp(30, 8, x), outer = 1 - inner;
  y += brow * (6 * n.browUp * mix(0.75, 1, outer) - 5.6 * n.browDown * mix(0.35, 1, inner) + n.browSad * (6.4 * inner - 2.4 * outer));
  x -= brow * 2.6 * n.browDown * ramp(2, 12, x) * inner;

  // ---- Lids: each row between the eye and the brow (below: the cheek) makes room for the opening.
  const e = (x - EYE.x) / EYE.half, blink = side > 0 ? n.blinkL : n.blinkR;
  let ball = 0;
  if (cos > 0 && Math.abs(e) < 1.35 && row > EYE_ROW - 9 && row < EYE_ROW + 9) {
    const inside = Math.max(-1, Math.min(1, e)), closed = -2.6 * lidLow(inside);
    const up = mix(EYE.up * (1 + 0.24 * n.wide) * lidUp(inside) - 1.2 * n.browDown * ramp(0.6, -1, inside) * lidUp(inside), closed, blink);
    const down = mix(-EYE.down * (1 + 0.1 * n.wide - 0.62 * n.squint) * lidLow(inside), closed, blink);
    // The outer corner sits a little higher than the inner one.
    const tilt = 1.1 * inside, upper = row > EYE_ROW, edge = (upper ? up : down) + tilt, d = Math.abs(y - EYE.y), reach = upper ? 19 : 17;
    y += edge * (1 - ramp(0, reach, d)) * (Math.abs(e) <= 1.001 ? 1 : ramp(1.35, 1, Math.abs(e)));
    ball = ramp(reach, 1.5, d) * ramp(1.35, 0.98, Math.abs(e));
  }

  // ---- Mouth.
  const m = x / MOUTH.half, near = bell(0, y - MOUTH.y, 1, 15), corner = bell(Math.abs(m) - 1, 0, 0.42, 1), between = Math.max(0, 1 - m * m);
  if (front > 0) {
    const lip = near * ramp(2.1, 1, m);
    x += lip * m * (4.6 * n.smile + 5 * n.stretch - 1 * n.frown - 9 * n.round * ramp(0, 0.6, m) * ramp(1.7, 0.9, m));
    y += near * corner * (1.3 - 1.8 * n.old + 7.4 * n.smile - 5.4 * n.frown - 1.8 * n.stretch);
    const lipsApart = bell(0, y - MOUTH.y, 1, 8) * between;
    y += low ? -lipsApart * (3.4 * n.stretch + 1.6 * n.round * n.open) : lipsApart * (2.8 * n.stretch + 1.4 * n.open);
  }

  let z = skullZ(x, y);
  const zz = z + relief(x, y, n) * ramp(-0.05, 0.35, cos);
  z = zz;
  if (ball > 0) {
    const lid = ballFront(x, y) + 1.5, over = lid - z, k = 3;
    // A soft "whichever is further out", and at the edge the ball itself.
    const soft = over > k ? lid : over < -k ? z : z + (over + k) ** 2 / (4 * k);
    z = mix(soft, lid, ramp(0.86, 1, ball));
  }
  // The jaw turns about a line through both ears.
  const turn = withJaw(x, ROWS[row], z, low) * 13 * deg * n.open;
  if (turn > 0) {
    const hy = -18, hz = 2, dy = y - hy, dz = z - hz, c = Math.cos(turn), q = Math.sin(turn);
    y = hy + dy * c - dz * q;
    z = hz + dy * q + dz * c;
    x *= 1 - 0.1 * n.open * bell(0, ROWS[row] - MOUTH.y, 1, 22) * ramp(70, 30, x);
  }
  return { p: [side * x, y, z], at };
}

interface Build { pos: number[]; at: number[]; part: number[]; shade: number[]; index: number[] }
const vertex = (b: Build, p: readonly number[], at: readonly number[], part: number, shade: number): number => {
  b.pos.push(p[0], p[1], p[2]);
  b.at.push(at[0], at[1]);
  b.part.push(part);
  b.shade.push(shade);
  return b.part.length - 1;
};

function build(numbers: FaceNumbers): Build {
  const n = Object.fromEntries(FACE_SHAPES.map((s) => [s, numbers[s] ?? 0])) as Required<FaceNumbers>;
  const b: Build = { pos: [], at: [], part: [], shade: [], index: [] };
  const { SKIN, EYE: BALL, TEETH, MOUTH: INSIDE, LASH, RIM, EAR } = FACE_PART;
  const cols: number[] = [];
  for (let i = 0; i < COLS.length; i++) cols.push(i);
  for (let i = COLS.length - 2; i > 0; i--) cols.push(-i);
  const w = cols.length, spots: Spot[] = [], ids: number[] = [];
  const inSlit = (row: number, k: number): boolean => (row === MOUTH_ROW ? Math.abs(k) < MOUTH_END : Math.abs(k) > EYE_IN && Math.abs(k) < EYE_OUT);
  for (let r = 0; r < ROWS.length; r++) for (let j = 0; j < w; j++) {
    const k = cols[j], slit = r === MOUTH_ROW + 1 ? MOUTH_ROW : r === EYE_ROW + 1 ? EYE_ROW : -1;
    // Outside a slit its two rows are one.
    if (slit >= 0 && !inSlit(slit, k)) {
      spots.push(spots[slit * w + j]);
      ids.push(ids[slit * w + j]);
      continue;
    }
    const s = place(Math.abs(k), k < 0 ? -1 : 1, r, n);
    // The skin is darker where little sky reaches it.
    const u = Math.abs(s.at[0]), y = s.at[1], back = Math.abs(k) > 16;
    let t = 1 - 0.3 * ramp(-96, -118, y) - 0.24 * bell(u, y + 40, 10, 4) - 0.16 * bell(u - 17, y - 14, 5, 7) - 0.1 * bell(u - 32, y - 25, 14, 3.5) - 0.12 * bell(u, y + 77, 14, 4);
    if (back) t -= 0.1;
    spots.push(s);
    ids.push(vertex(b, s.p, s.at, SKIN, t));
  }
  const tri = (a: number, c: number, d: number): void => { if (a !== c && c !== d && a !== d) b.index.push(a, c, d); };
  for (let r = 0; r + 1 < ROWS.length; r++) {
    if (r === MOUTH_ROW || r === EYE_ROW) continue;
    for (let j = 0; j < w; j++) {
      const j1 = (j + 1) % w, a = ids[r * w + j], c = ids[r * w + j1], d = ids[(r + 1) * w + j], e = ids[(r + 1) * w + j1];
      // Mirrored diagonals, so that both halves catch the light alike.
      if (j < w / 2) { tri(a, c, d); tri(c, e, d); } else { tri(a, c, e); tri(a, e, d); }
    }
  }
  for (const up of [false, true]) {
    const r = up ? ROWS.length - 1 : 0, k = skullAt(ROWS[r] / AY);
    const p = vertex(b, [0, up ? AY : ROWS[0] - 1.5, (up ? -0.04 : k.mid) * AZ], [0, ROWS[r]], SKIN, up ? 1 : 0.62);
    for (let j = 0; j < w; j++) up ? tri(p, ids[r * w + j], ids[r * w + ((j + 1) % w)]) : tri(p, ids[r * w + ((j + 1) % w)], ids[r * w + j]);
  }

  // ---- The edges of the lids and lips turn inward, so that they have a thickness.
  const strip = (row: number, from: number, to: number, side: number, inward: (s: Spot) => [number, number, number], part: number, shade: number, flip: boolean): void => {
    let before: [number, number] | null = null;
    for (let i = from; i <= to; i++) {
      const j = side > 0 ? i : (w - i) % w, s = spots[row * w + j];
      const rim = vertex(b, s.p, s.at, part, shade), back = vertex(b, inward(s), s.at, part, shade * 0.8);
      if (before) {
        const [r0, b0] = before;
        if (flip) { tri(r0, b0, rim); tri(rim, b0, back); } else { tri(r0, rim, b0); tri(rim, back, b0); }
      }
      before = [rim, back];
    }
  };
  for (const side of [1, -1]) {
    // Lashes: the upper edge stands out a little and is dark.
    strip(EYE_ROW + 1, EYE_IN, EYE_OUT, side, (s) => [s.p[0], s.p[1] - 1.5, s.p[2] + 0.7], LASH, 0.16, side > 0);
    strip(EYE_ROW, EYE_IN, EYE_OUT, side, (s) => [s.p[0], s.p[1] + 0.5, s.p[2] - 2.4], RIM, 0.9, side < 0);
  }

  // ---- Eyeballs: the front of a sphere. The iris is painted, where the eye looks.
  for (const side of [1, -1]) {
    const across = 10, up = 8, first = b.part.length;
    for (let r = 0; r <= up; r++) for (let i = 0; i <= across; i++) {
      const h = (i / across - 0.5) * 2 * 72 * deg, v = (r / up - 0.5) * 2 * 48 * deg;
      const d = [Math.sin(h) * Math.cos(v), Math.sin(v), Math.cos(h) * Math.cos(v)];
      vertex(b, [side * EYE.x + d[0] * EYE.ball, EYE.y + d[1] * EYE.ball, ballDeep + d[2] * EYE.ball], [side * EYE.x + d[0] * EYE.ball, EYE.y + d[1] * EYE.ball], BALL, 1);
    }
    for (let r = 0; r < up; r++) for (let i = 0; i < across; i++) {
      const a = first + r * (across + 1) + i, c = a + across + 1;
      b.index.push(a, a + 1, c, a + 1, c + 1, c);
    }
  }

  // ---- Inside the mouth: a dark bag that hangs on the edges of the lips, so nobody sees past it, with a row of teeth
  // above and one that goes with the jaw.
  const lipZ = place(0, 1, MOUTH_ROW + 1, { ...n, open: 0, stretch: 0, round: 0, smile: 0 }).p[2];
  const jaw = (p: [number, number, number], take: number): [number, number, number] => {
    const t = take * 13 * deg * n.open, dy = p[1] + 18, dz = p[2] - 2;
    return [p[0], -18 + dy * Math.cos(t) - dz * Math.sin(t), 2 + dy * Math.sin(t) + dz * Math.cos(t)];
  };
  const loop: { s: Spot; u: number; up: number }[] = [];
  for (let k = -MOUTH_END; k <= MOUTH_END; k++) loop.push({ s: spots[(MOUTH_ROW + 1) * w + ((k + w) % w)], u: k / MOUTH_END, up: 1 });
  for (let k = MOUTH_END - 1; k > -MOUTH_END; k--) loop.push({ s: spots[MOUTH_ROW * w + ((k + w) % w)], u: k / MOUTH_END, up: -1 });
  const bag = b.part.length, round = loop.length;
  for (let r = 0; r < 4; r++) for (const { s, u, up } of loop) {
    const tall = up * Math.sqrt(1 - u * u), take = tall === 0 ? 0.5 : up > 0 ? 0 : 1, narrow = 1 - 0.3 * n.round;
    const p = r === 0 ? s.p : r === 1 ? [s.p[0] * 0.98, s.p[1] + tall * 0.6, s.p[2] - 3.5] as const
      : r === 2 ? jaw([u * 26 * narrow, MOUTH.y + tall * (up > 0 ? 12 : 9.5), lipZ - (up > 0 ? 5.5 : 8.5) - 17 * u * u], take) : jaw([u * 24, MOUTH.y + tall * 14, lipZ - 32 - 8 * u * u], take);
    vertex(b, p, s.at, INSIDE, [1.6, 1.25, 0.8, 0.3][r]);
  }
  const deepest = vertex(b, [0, MOUTH.y - 4, lipZ - 44], [0, MOUTH.y], INSIDE, 0.12);
  for (let i = 0; i < round; i++) {
    const i1 = (i + 1) % round;
    for (let r = 0; r < 3; r++) {
      const a = bag + r * round, c = a + round;
      b.index.push(a + i, a + i1, c + i, a + i1, c + i1, c + i);
    }
    b.index.push(bag + 3 * round + i, bag + 3 * round + i1, deepest);
  }
  const band = (y0: number, y1: number, half: number, deep: number, bend: number, shade: number, take: number): void => {
    const across = 12, first = b.part.length;
    for (let r = 0; r <= 1; r++) for (let i = 0; i <= across; i++) {
      const u = (i / across) * 2 - 1, y = r ? y1 : y0;
      vertex(b, jaw([u * half, y, lipZ - deep - bend * u * u], take), [u * half, y], TEETH, shade);
    }
    for (let i = 0; i < across; i++) {
      const a = first + i, c = a + across + 1;
      b.index.push(a, a + 1, c, a + 1, c + 1, c);
    }
  };
  band(MOUTH.y - 0.6, MOUTH.y + 9, 20, 7.5, 15, 1, 0);
  band(MOUTH.y - 9, MOUTH.y - 1.6, 18, 10.5, 14, 0.86, 1);

  // ---- Ears: a dish with a rolled edge, a hollow and a lobe.
  for (const side of [1, -1]) {
    const round = 14, rings = [0, 0.34, 0.62, 0.84, 1, 0.97], out = [1.5, 1.2, 5.2, 9.2, 8.2, 3], shades = [0.52, 0.6, 0.86, 1, 0.95, 0.7], first = b.part.length;
    for (let r = 0; r < rings.length; r++) for (let i = 0; i < round; i++) {
      const t = (i / round) * 2 * Math.PI, up = Math.cos(t), back = Math.sin(t), lobe = ramp(-0.5, -1, up);
      const wide = (back > 0 ? 17 : 11) * (1 - 0.35 * lobe) * (1 + 0.12 * up), k = rings[r];
      const y = up * 28 * k - 7, z = -back * wide * k - 10 - up * 3;
      const lift = out[r] * (r > 0 && r < 5 ? mix(back > 0 ? 1 : 0.35, 0.75, lobe) : 1) + (r === 5 ? -3 : 0);
      vertex(b, [side * (skullAt(y / AY).w * AX * 0.965 + lift + Math.max(0, -z - 8) * 0.16), y, z], [side * 90, y], EAR, shades[r]);
    }
    for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < round; i++) {
      const a = first + r * round + i, c = first + r * round + ((i + 1) % round);
      if (side > 0) b.index.push(a, c, a + round, c, c + round, a + round);
      else b.index.push(a, a + round, c, c, a + round, c + round);
    }
  }
  // A long face is longer below the eyes, with all that is in it.
  if (n.long) for (let i = 0; i < b.pos.length; i += 3) b.pos[i + 1] -= 10 * n.long * ramp(-12, -95, b.pos[i + 1]) * ramp(-30, 25, b.pos[i + 2]);
  return b;
}

function normalsOf(pos: Float32Array, index: readonly number[]): Float32Array {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(index as number[]);
  g.computeVertexNormals();
  return g.getAttribute('normal').array as Float32Array;
}

const metres = (list: readonly number[]): Float32Array => Float32Array.from(list, (v) => v / 1000);

export interface FaceGeometry {
  /** `position`, `normal`, `aAt` (the spot on the still face, mm), `aPart` ({@link FACE_PART}, shade). */
  readonly geometry: THREE.BufferGeometry;
  readonly count: number;
  /** Per shape of {@link FACE_SHAPES}, per vertex: how far it moves (m) and how its normal changes, 6 numbers. */
  readonly shapes: Float32Array;
}

/** The face at rest and what each shape does to it. About 60 ms the first time; one is enough for everybody. */
export function faceGeometry(): FaceGeometry {
  const rest = build({}), count = rest.part.length, pos = metres(rest.pos), normal = normalsOf(pos, rest.index);
  const shapes = new Float32Array(FACE_SHAPES.length * count * 6);
  FACE_SHAPES.forEach((shape, s) => {
    const p = metres(build({ [shape]: 1 }).pos), q = normalsOf(p, rest.index);
    for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) {
      const o = (s * count + i) * 6 + c;
      shapes[o] = p[i * 3 + c] - pos[i * 3 + c];
      shapes[o + 3] = q[i * 3 + c] - normal[i * 3 + c];
    }
  });
  const geometry = new THREE.BufferGeometry(), part = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) part.set([rest.part[i], rest.shade[i]], i * 2);
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('aAt', new THREE.Float32BufferAttribute(rest.at, 2));
  geometry.setAttribute('aPart', new THREE.BufferAttribute(part, 2));
  geometry.setIndex(rest.index);
  return { geometry, count, shapes };
}

const HAIR_PART = /(^|_)(hair|hairback|ponytail|crop|afro|bun|longback)$/;
/** Is this the hair of a near body, which a {@link HairStyle cut} of a lively face stands in for? */
export function isHairPart(name: string): boolean {
  return HAIR_PART.test(name);
}

const HEAD_PART = /(^|_)(head|ear[LR]|white[LR]|eye[LR]|lid[LR]|brow[LR]|mouth)$/;
/** Is this one of the parts of a near body (by its mesh's name) that a lively face stands in for? */
export function isHeadPart(name: string): boolean {
  return HEAD_PART.test(name);
}

/** Take away the still head, for a face that moves in its place (`LivelyFaces`). `hair`: its hair too, for a face with a `hairStyle`. Returns how many parts went. */
export function dropHeadParts(root: THREE.Object3D, hair = false): number {
  const drop: THREE.Object3D[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && (isHeadPart(o.name) || (hair && isHairPart(o.name)))) drop.push(o);
  });
  for (const o of drop) o.removeFromParent();
  return drop.length;
}

let still: THREE.Box3 | null = null;
/** From the face's frame to a body's, read off that body's own head part: the same skull, whatever its size. */
export function faceFitOf(head: THREE.Box3, out: THREE.Matrix4): THREE.Matrix4 {
  if (!still) {
    const g = faceSurface({ c: new THREE.Vector3(), ax: FACE_HEAD.ax, ay: FACE_HEAD.ay, az: FACE_HEAD.az });
    g.computeBoundingBox();
    still = g.boundingBox!;
    g.dispose();
  }
  const a = still.getSize(new THREE.Vector3()), b = head.getSize(new THREE.Vector3()).divide(a);
  return out.makeScale(b.x, b.y, b.z).setPosition(head.min.x - still.min.x * b.x, head.min.y - still.min.y * b.y, head.min.z - still.min.z * b.z);
}

/** A patch on a small, far head: which colour of the body it takes, how dark it is, its corners. */
export interface FarPatch { readonly slot: 'skin' | 'hair' | 'badge' | 'lens'; readonly shade: number; readonly geometry: THREE.BufferGeometry }

/**
 * Eyes, brows and a mouth for the head of a far body, 22 triangles laid on its surface: shapes rather than a picture, so
 * that they are smoothed like every other edge. `fit`: from the face's frame to the body's ({@link faceFitOf}).
 */
export function farFace(head: THREE.BufferGeometry, fit: THREE.Matrix4): FarPatch[] {
  const pos = head.getAttribute('position'), index = head.index, corners = index ? index.count : pos.count, patches: FarPatch[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), at = new THREE.Vector3();
  const front = (x: number, y: number): number => {
    let z = -Infinity;
    for (let i = 0; i < corners; i += 3) {
      [a, b, c].forEach((v, k) => v.fromBufferAttribute(pos, index ? index.getX(i + k) : i + k));
      const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
      if (Math.abs(area) < 1e-10) continue;
      const u = ((x - a.x) * (c.y - a.y) - (c.x - a.x) * (y - a.y)) / area, v = ((b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y)) / area;
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) z = Math.max(z, a.z + u * (b.z - a.z) + v * (c.z - a.z));
    }
    return z;
  };
  /** Millimetres of the face: left, right, and the lower and upper edge at both ends. */
  const patch = (slot: FarPatch['slot'], shade: number, x0: number, x1: number, low0: number, up0: number, low1: number, up1: number): void => {
    const p: number[] = [], n: number[] = [], middle = Math.sign(x0 + x1) * 0.25;
    for (const [x, y] of [[x0, low0], [x1, low1], [x0, up0], [x1, up1]]) {
      at.set(x / 1000, y / 1000, 0).applyMatrix4(fit);
      p.push(at.x, at.y, front(at.x, at.y) + 0.004);
      n.push(middle, 0, 0.97);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    patches.push({ slot, shade, geometry: g });
  };
  for (const s of [1, -1]) {
    // From left to right, whichever side it is on.
    const both = (slot: FarPatch['slot'], shade: number, x0: number, x1: number, low0: number, up0: number, low1: number, up1: number): void => (s > 0 ? patch(slot, shade, x0, x1, low0, up0, low1, up1) : patch(slot, shade, -x1, -x0, low1, up1, low0, up0));
    const y = EYE.y;
    both('badge', 0.82, 17, 25.5, y - 1, y + 1, y - 4.5, y + 5);
    both('lens', 1, 25.5, 36.5, y - 5, y + 5.6, y - 5, y + 5.6);
    both('badge', 0.82, 36.5, 46, y - 4, y + 5, y, y + 2);
    both('skin', 0.3, 16, 47.5, y + 4, y + 7, y + 3.4, y + 6);
    both('hair', 0.8, 12, 50, 32.5, 40.5, 34, 39.5);
  }
  patch('skin', 0.34, -24, 24, MOUTH.y - 4, MOUTH.y + 2.5, MOUTH.y - 4, MOUTH.y + 2.5);
  return patches;
}
