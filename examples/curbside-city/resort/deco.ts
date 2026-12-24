/**
 * Palmera's buildings from the map's lots: seaside hotels with round corners, eyebrows over their window bands, a fin
 * that carries the sign, and neon along every edge; towers with a balcony to each floor; shops, villas by the canals,
 * glass houses on the hill, the casino. A lot's `wall` picks the paint, its `roof` what stands on top, its `seed` the
 * rest, so that a lot moved, stretched or added in the Studio is built the same way. Pure: no three.js.
 *
 * `detail` false: the same masses with their windows and neon, for the distance. Local axes: front to +z, x along it.
 */
import type { MapLotDef } from '../../../src/kits/urban/index';
import { accent, blend, grow, hex, LOBBY, Mesher, plan, ring, shade, STOREY, type Outline, type Rgb, type Rooms, type Side, type Windows } from './mesher';

/** `CurbsidePlace.buildings.walls`: pastels, by a lot's `wall`. */
export const PASTELS = ['#f8f1e4', '#f4a9a8', '#8fd3c8', '#f7d58b', '#a9c8ec', '#f29f7f', '#c9b2e4', '#f6c3d3', '#b9dba4', '#ffffff', '#7fb9d6'] as const;
/** The second paint of each: stripes, doors, awnings. */
const TRIMS = ['#ef7f86', '#fff6ea', '#fdf3dd', '#3fa9a0', '#fff1c9', '#fdf0df', '#fbe6b2', '#58b7b0', '#fff7ea', '#2f8fa8', '#fff3e2'] as const;
const WHITE = hex('#fffaf0'), STONE = hex('#d9cdbb'), DARK = hex('#2c3138'), CHROME = hex('#c9d2d6'), TILE = hex('#c8643f'), DECK = hex('#a97a52'), LAMP: Rgb = [1, 0.82, 0.55], POOL = hex('#35c4cf'), GLASS = hex('#8fb6bd'), LEAF = hex('#3f7d3a');

/** A sign to paint: in its building's axes, then placed. `tall`: letters one under the other. */
export interface SignSpot { text: string; x: number; y: number; z: number; rot: number; w: number; h: number; tall: boolean; accent: number }
/** Something that shines in a wet street: `neonReflect.ts`'s sources. */
export interface NeonSpot { x: number; y: number; z: number; long: number; colour: Rgb }
export interface Built { signs: SignSpot[]; neon: NeonSpot[] }

type Lot = Pick<MapLotDef, 'kind' | 'x' | 'z' | 'rot' | 'w' | 'd' | 'h' | 'seed'> & { wall?: number; roof?: number; sign?: string };

const frac = (v: number): number => v - Math.floor(v);
const roll = (seed: number, k: number): number => frac(Math.sin(seed * 91.17 + k * 12.9898) * 43758.5453);
/** Front, its round corners and the first of the sides. */
const street = (s: Side): boolean => s.face === 0 || s.face === 0.5 || s.face === 3.5;
/** Back walls' windows. */
const plain = (seed: number, tone: number): Rooms => ({ windows: 'pair', accent: tone, seed, base: LOBBY });

/** What every kind of building starts from. */
interface Job { m: Mesher; lot: Lot; w: number; d: number; h: number; wall: Rgb; trim: Rgb; tone: number; seed: number; detail: boolean; out: Built }

export function buildLot(m: Mesher, lot: Lot, detail: boolean): Built {
  const out: Built = { signs: [], neon: [] };
  if (lot.kind === 'fire') return out;
  const paint = Math.abs(lot.wall ?? 0) % PASTELS.length, seed = Math.floor(lot.seed * 255);
  const job: Job = { m, lot, w: lot.w, d: lot.d, h: lot.h, wall: hex(PASTELS[paint]), trim: hex(TRIMS[paint]), tone: Math.floor(roll(lot.seed, 1) * 8), seed, detail, out };
  m.at(lot.x, lot.z, lot.rot);
  if (lot.kind === 'house') (lot.roof === 5 ? glassHouse : villa)(job);
  else if (lot.sign?.startsWith('CASINO')) casino(job);
  else if (lot.roof === 5) filling(job);
  else if (lot.kind === 'motel') hotel(job);
  else if (lot.h > 21) tower(job);
  else shop(job);
  m.at(0, 0);
  const c = Math.cos(lot.rot), s = Math.sin(lot.rot);
  for (const p of [...out.signs, ...out.neon]) { const { x, z } = p; p.x = lot.x + x * c + z * s; p.z = lot.z - x * s + z * c; if ('rot' in p) p.rot += lot.rot; }
  return out;
}

/** The tubes' light on the street before them. */
function shine(j: Job, y: number, z: number, long: number, tone = j.tone): void {
  const n = Math.max(1, Math.round(long / 7));
  for (let i = 0; i < n; i++) j.out.neon.push({ x: ((i + 0.5) / n - 0.5) * long, y, z, long: long / n, colour: accent(tone) });
}

/** A tub for a tree (the map's `planter`s): white plaster in two steps, a coloured band, earth. Its rim is {@link TUB} m up. */
export const TUB = 0.66;
export function tub(m: Mesher, x: number, z: number, detail: boolean): void {
  const n = detail ? 12 : 6, c = hex(TRIMS[Math.abs(Math.round(x * 3 + z * 7)) % TRIMS.length]);
  m.at(x, z);
  m.post(0, 0, 0, TUB, 0.5, WHITE, 'plaster', n, 0.68);
  m.cap(ring(0.6, n), TUB - (detail ? 0.08 : 0), hex('#4d3a2e'), 'stone');
  if (detail) {
    m.ledge(ring(0.66, n), 0.07, TUB - 0.12, TUB, WHITE, 'terrazzo', undefined, 0.09);
    m.ledge(ring(0.58, n), 0.03, 0.26, 0.38, c, 'plaster');
    m.ledge(ring(0.5, n), 0.1, 0, 0.09, WHITE, 'terrazzo');
  }
  m.at(0, 0);
}

/** A parapet: the wall carried up, its coping, a band or three of the second paint, and the roof inside it. */
function parapet(j: Job, o: Outline, y: number, high: number, stripes: number, neon = true): void {
  const { m, wall, trim, detail } = j;
  m.walls(o, y, y + high, wall);
  m.cap(grow(o, -0.02), y + (detail ? high * 0.45 : high), blend(STONE, wall, 0.25), 'terrazzo');
  if (detail) {
    // Inside the parapet, seen from the hill and the towers.
    m.walls(grow(o, -0.32).map((s) => ({ ...s, p: [...s.p].reverse().map(([x, z, nx, nz]) => [x, z, -nx, -nz] as const) })), y + high * 0.45, y + high, shade(wall, 0.85));
    m.ledge(o, 0.14, y + high - 0.2, y + high, WHITE, 'plaster', undefined, 0.32);
    for (let i = 0; i < stripes; i++) m.ledge(o, 0.09, y + high * (0.2 + 0.24 * i), y + high * (0.2 + 0.24 * i) + 0.13, trim, 'plaster', street);
  }
  if (neon) m.tube(o, detail ? 0.16 : 0.02, y + high - 0.34, accent(j.tone), detail ? 0.16 : 0.4, street);
}

/** Things roofs collect: the stair's head, cooling, a tank. */
function rooftop(j: Job, y: number, w: number, d: number): void {
  const { m, wall, detail, lot } = j;
  if (!detail) return;
  const side = roll(lot.seed, 5) < 0.5 ? -1 : 1;
  m.box(side * w * 0.26, y, -d * 0.22, 3.6, 2.7, 3.2, wall);
  m.box(side * w * 0.26, y + 2.7, -d * 0.22, 4.1, 0.16, 3.7, WHITE);
  for (let i = 0; i < 3; i++) {
    const x = -side * w * (0.12 + 0.13 * i), z = -d * (0.14 + 0.16 * roll(lot.seed, 9 + i));
    m.box(x, y, z, 1.5, 1.1, 1.3, CHROME, 'metal');
    m.post(x, y + 1.1, z, y + 1.22, 0.5, DARK, 'metal', 8);
  }
}

/** A roof terrace: boards, a pool, a slatted pergola with lamps, umbrellas. */
function terraceRoof(j: Job, y: number, w: number, d: number): void {
  const { m, detail, trim, lot } = j;
  const pw = w * 0.42, px = (roll(lot.seed, 6) < 0.5 ? -1 : 1) * w * 0.2;
  m.poly([[px - pw / 2, y + 0.12, 3.4], [px + pw / 2, y + 0.12, 3.4], [px + pw / 2, y + 0.12, -1.4], [px - pw / 2, y + 0.12, -1.4]], POOL, 'pool');
  if (!detail) return;
  m.ledge(plan(pw, 4.8, [0.7, 0.7, 0.7, 0.7], px, 1), 0.35, y, y + 0.2, WHITE, 'terrazzo');
  const gx = -px * 1.15, gw = w * 0.3;
  for (const u of [-1, 1]) for (const v of [-1, 1]) m.post(gx + (u * gw) / 2, y, 0.6 + v * 2.2, y + 2.5, 0.09, WHITE, 'plaster', 5);
  for (let i = 0; i < 6; i++) m.box(gx, y + 2.5, -1.4 + i * 0.8, gw + 0.8, 0.12, 0.16, DECK, 'plank');
  for (let i = 0; i < 3; i++) m.box(gx + (i - 1) * gw * 0.32, y + 2.2, 0.6, 0.16, 0.16, 0.16, LAMP, 'lamp');
  for (const u of [-0.3, 0.05]) {
    m.post(px + u * pw, y, -2.6, y + 2.2, 0.04, WHITE, 'metal', 4);
    umbrella(m, px + u * pw, y + 2.0, -2.6, 1.35, trim);
  }
  m.box(px, y, -d * 0.3, 2.4, 0.5, 0.6, LEAF, 'leaf');
}

function umbrella(m: Mesher, x: number, y: number, z: number, r: number, c: Rgb): void {
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, b = ((i + 1) / 8) * Math.PI * 2;
    m.poly([[x, y + r * 0.42, z], [x + Math.cos(b) * r, y, z + Math.sin(b) * r], [x + Math.cos(a) * r, y, z + Math.sin(a) * r]], i % 2 ? WHITE : c, 'canvas');
  }
}

/** The way in: a lit glass front, brass doors, and the terrace before it under its canopy. */
function lobby(j: Job, o: Outline, width: number, reach: number): void {
  const { m, d, trim, wall, detail, tone, seed } = j, z = d / 2;
  m.walls(o, 0, LOBBY, wall, 'wall', { windows: 'shop', accent: tone, seed, base: LOBBY, bay: 3.6 }, street);
  m.walls(o, 0, LOBBY, wall, 'wall', { windows: 'pair', accent: tone, seed, base: LOBBY, bay: 3.6 }, (s) => !street(s));
  if (!detail) return;
  // The terrace, two steps up, and its columns.
  const floor = 0.34, porch = plan(width, reach, [reach * 0.7, 0.05, 0.05, reach * 0.7], 0, z + reach / 2);
  m.walls(porch, 0, floor, STONE, 'stone');
  m.cap(porch, floor, blend(WHITE, trim, 0.18), 'terrazzo');
  m.box(0, 0, z + reach + 0.3, 4.4, floor / 2, 0.7, STONE, 'stone');
  const canopy = plan(width * 0.98, reach * 0.92, [reach * 0.75, 0.05, 0.05, reach * 0.75], 0, z + reach * 0.46), y = LOBBY - 0.75;
  m.walls(canopy, y, y + 0.34, WHITE);
  m.cap(canopy, y + 0.34, WHITE, 'plaster');
  m.cap(canopy, y, shade(WHITE, 0.86), 'plaster', true);
  m.tube(canopy, 0.02, y + 0.17, accent(tone), 0.17, street);
  const n = Math.max(2, Math.round(width / 5.4));
  for (let i = 0; i <= n; i++) {
    const x = (i / n - 0.5) * (width - 2.6);
    if (Math.abs(x) < 1.8) continue;
    m.post(x, floor, z + reach * 0.76, y, 0.17, WHITE, 'plaster', 7);
    m.post(x, floor, z + reach * 0.76, floor + 0.4, 0.24, trim, 'plaster', 7);
  }
  // Lamps under it; planters along the front with a clipped hedge in each.
  for (let i = 0; i < n; i++) m.box(((i + 0.5) / n - 0.5) * (width - 2.6), y - 0.06, z + reach * 0.4, 0.5, 0.06, 0.5, LAMP, 'lamp');
  for (const s of [-1, 1]) {
    m.box(s * width * 0.3, floor, z + reach * 0.88, width * 0.3, 0.5, 0.42, trim);
    m.box(s * width * 0.3, floor + 0.5, z + reach * 0.88, width * 0.3 - 0.12, 0.4, 0.34, LEAF, 'leaf');
  }
  m.box(0, 0, z + 0.06, 2.6, 2.9, 0.14, hex('#b98a3c'), 'chrome');
  for (const s of [-1, 1]) m.box(s * 0.62, floor + 0.08, z + 0.15, 1.02, 2.35, 0.06, GLASS, 'glass');
}

const CORNERS = [1.2, 2.4, 3.6, 4.6] as const;

/** A hotel on the front: bands of windows round its corners under their eyebrows, and the fin with its name. */
function hotel(j: Job): void {
  const { m, w, d, h, wall, trim, detail, tone, seed, lot } = j;
  const n = Math.max(1, Math.round((h - LOBBY) / STOREY)), top = LOBBY + n * STOREY, crown = Math.abs(lot.roof ?? 0);
  const r = CORNERS[Math.floor(roll(lot.seed, 2) * 4)], lop = roll(lot.seed, 3);
  // Both front corners round, or one of them, as if the street bent there.
  const o = plan(w, d, [lop < 0.75 ? r : 0.6, 0.5, 0.5, lop > 0.25 ? r : 0.6]);
  const windows: Windows = (['ribbon', 'ribbon', 'pair', 'french'] as const)[Math.floor(roll(lot.seed, 4) * 4)];
  lobby(j, o, w - 1.2, 3.1);
  m.walls(o, LOBBY, top, wall, 'wall', { windows, accent: tone, seed, base: LOBBY, bay: windows === 'ribbon' ? 2.9 : 3.4 }, street);
  m.walls(o, LOBBY, top, wall, 'wall', plain(seed, tone), (s) => !street(s));
  // The middle: a fin up through the roof, or a shallow bay with a stepped head.
  const fin = crown === 2, mid = fin ? 3.4 : w * 0.3, deep = fin ? 1.15 : 0.55, rise = fin ? 3.4 + n * 0.55 : crown === 1 ? 2.4 : 1.2;
  const bay = plan(mid, deep, [fin ? 0.5 : 0.25, 0, 0, fin ? 0.5 : 0.25], 0, d / 2 + deep / 2 - 0.02);
  const notBack = (s: Side) => s.face !== 2;
  if (fin) {
    m.walls(bay, LOBBY - 0.4, top + rise, trim, 'plaster', undefined, notBack);
    m.walls(plan(mid, deep, [0, 0, 0, 0], 0, d / 2 + deep / 2 - 0.02), top, top + rise, trim, 'plaster', undefined, (s) => s.face === 2);
    m.cap(bay, top + rise, trim, 'plaster');
    // Three ribs down its face, and shoulders that step out of the roof.
    if (detail) for (const x of [-1.05, 1.05]) m.box(x, LOBBY, d / 2 + deep + 0.02, 0.22, top + rise * 0.86 - LOBBY, 0.2, WHITE);
    for (let i = 0; i < 3; i++) m.box(0, top, d / 2 - 1.6, mid + 2.2 * (3 - i), rise * (0.24 + 0.2 * i), 3 - i * 0.3, i % 2 ? trim : wall);
    m.tube(bay, 0.03, top + rise - 0.2, accent(tone + 3), detail ? 0.18 : 0.4, notBack);
    m.tube(bay, 0.03, LOBBY - 0.1, accent(tone + 3), detail ? 0.18 : 0.4, notBack);
    if (lot.sign) j.out.signs.push({ text: lot.sign, x: 0, y: (LOBBY + top + rise) / 2, z: d / 2 + deep + 0.26, rot: 0, w: 1.75, h: Math.min(top + rise - LOBBY - 1.4, 1.75 * 0.8 * lot.sign.length), tall: true, accent: tone + 3 });
  } else {
    m.walls(bay, LOBBY, top + rise, trim, 'wall', { windows: crown === 1 ? 'slit' : 'port', accent: tone, seed: seed + 7, base: LOBBY, bay: mid / 3 }, (s) => s.face === 0);
    m.walls(bay, LOBBY, top + rise, trim, 'plaster', undefined, (s) => s.face !== 0 && s.face !== 2);
    m.cap(bay, top + rise, trim, 'plaster');
    m.box(0, top, d / 2 - 0.7, mid, rise, 1.4, trim);
    if (crown === 1) for (const [i, k] of [[1, 0.62], [2, 0.32]] as const) { m.box(0, top + rise * (i === 1 ? 1 : 1.5), d / 2 - 0.5, mid * k * 1.15, rise * 0.5, 1.5, i === 1 ? wall : trim); }
    if (crown === 3) {
      // A drum on the roof, lit from under its brim.
      const drum = ring(Math.min(w, d) * 0.22, detail ? 20 : 12, 0, d * 0.1);
      m.walls(drum, top, top + 4.4, wall, 'wall', { windows: 'ribbon', accent: tone, seed: seed + 3, base: top + 0.6, bay: 2.4 });
      m.ledge(drum, 0.8, top + 4.4, top + 4.75, WHITE);
      m.cap(drum, top + 4.75, WHITE, 'plaster');
      m.tube(drum, 0.82, top + 4.58, accent(tone + 2), detail ? 0.18 : 0.4);
      m.post(0, top + 4.7, d * 0.1, top + 9.4, 0.1, CHROME, 'chrome', 5, 0.02);
    }
    if (lot.sign) j.out.signs.push({ text: lot.sign, x: 0, y: crown === 1 ? top + rise * 0.5 : top + rise + 1.15, z: crown === 1 ? d / 2 + deep + 0.08 : d / 2 + 0.1, rot: 0, w: Math.min(w * 0.8, lot.sign.length * 1.15), h: 1.7, tall: false, accent: tone + 3 });
    if (detail && crown !== 1 && lot.sign) for (const x of [-0.32, 0, 0.32]) m.bar([x * w * 0.7, top + rise, d / 2 - 0.1], [x * w * 0.7, top + rise + 2, d / 2 - 0.1], 0.07, CHROME);
  }
  if (detail) {
    for (let i = 0; i < n; i++) {
      const y = LOBBY + (i + 1) * STOREY - 0.42;
      m.ledge(o, 0.72, y, y + 0.17, WHITE, 'plaster', street);
      if (windows === 'french') balcony(j, y - STOREY + 0.42 + 0.02);
    }
    // One floor's eyebrow carries a second colour round the corner.
    if (n > 2) m.tube(o, 0.74, LOBBY + (n - 1) * STOREY - 0.33, accent(tone + 1), 0.13, street);
  }
  parapet(j, o, top, 1.5, 3);
  if (crown === 4) terraceRoof(j, top + 0.68, w, d); else rooftop(j, top + 0.68, w, d);
  shine(j, LOBBY - 0.6, d / 2 + 3, w - 1.2);
  shine(j, top + 1.1, d / 2, w);
}

/** Small balconies on the front, each with its rail. */
function balcony(j: Job, y: number): void {
  const { m, w, d, trim } = j;
  for (const s of [-1, 1]) {
    const x = s * w * 0.29, wide = w * 0.24, o = plan(wide, 1.3, [0.6, 0, 0, 0.6], x, d / 2 + 0.6);
    m.ledge(o, 0, y - 0.16, y, WHITE, 'plaster', (q) => q.face !== 2, 1);
    for (const k of [0.45, 0.95]) m.ledge(o, 0, y + k, y + k + 0.06, trim, 'metal', (q) => q.face !== 2, 0.06);
  }
}

/** Flats and offices: a base of shops to the street's line, and a slimmer shaft with a ledge to each floor. */
function tower(j: Job): void {
  const { m, w, d, h, wall, trim, detail, tone, seed, lot } = j, crown = Math.abs(lot.roof ?? 0);
  const n = Math.round((h - LOBBY) / STOREY), low = n > 6 ? 2 : 1, base = LOBBY + low * STOREY, top = LOBBY + n * STOREY;
  const foot = plan(w, d, [1.4, 0.5, 0.5, 1.4]);
  shopfront(j, foot);
  m.walls(foot, LOBBY, base, wall, 'wall', { windows: 'pair', accent: tone, seed, base: LOBBY, bay: 3.3 });
  parapet(j, foot, base, 1.1, 1, false);
  if (detail) m.tube(foot, 0.18, base + 0.7, accent(tone + 1), 0.15, street);
  const r = crown === 3 ? Math.min(w, d) * 0.3 : 1.2 + roll(lot.seed, 2) * 2.6, sw = w - 4.4, sd = d - 4.4, shaft = plan(sw, sd, [r, r * 0.6, r * 0.6, r], 0, -0.4);
  const style: Windows = crown === 2 || crown === 4 ? 'curtain' : roll(lot.seed, 4) < 0.5 ? 'ribbon' : 'french';
  m.walls(shaft, base, top, wall, 'wall', { windows: style, accent: tone, seed, base: LOBBY, bay: 3 });
  if (detail) for (let i = low; i < n; i++) m.ledge(shaft, style === 'curtain' ? 0.3 : 0.95, LOBBY + (i + 1) * STOREY - 0.34, LOBBY + (i + 1) * STOREY - 0.14, WHITE, 'plaster', style === 'curtain' ? undefined : (s) => s.face !== 2);
  // A blade up the front with the name on it.
  if (crown === 2) {
    m.box(0, base, sd / 2 - 0.4 + 0.5, 3.2, top + 7 - base, 1.6, trim);
    for (const x of [-1.72, 1.72]) m.box(x, base, sd / 2 - 0.4 + 1.24, 0.12, top + 6.6 - base, 0.2, accent(tone + 3), 'neon');
  }
  parapet(j, shaft, top, 1.4, 2);
  let y = top + 0.6;
  if (crown === 1 || crown === 3) {
    // Set back twice, a lit ring to each step, and a mast.
    for (const k of [0.7, 0.42]) {
      const step = crown === 3 ? ring((Math.min(sw, sd) / 2) * k, detail ? 20 : 12, 0, -0.4) : plan(sw * k, sd * k, [r * k, r * k, r * k, r * k], 0, -0.4);
      m.walls(step, y, y + 3.2, k === 0.7 ? trim : wall, 'wall', { windows: 'slit', accent: tone, seed: seed + 9, base: y + 0.3, bay: 1.7 });
      m.cap(step, y + 3.2, WHITE, 'plaster');
      m.ledge(step, 0.25, y + 2.9, y + 3.2, WHITE);
      m.tube(step, 0.27, y + 3.05, accent(tone + (k === 0.7 ? 1 : 2)), detail ? 0.18 : 0.4);
      y += 3.2;
    }
    m.post(0, y, -0.4, y + 7, 0.16, CHROME, 'chrome', 6, 0.03);
    m.box(0, y + 7, -0.4, 0.26, 0.26, 0.26, [1, 0.2, 0.15], 'neon');
  } else if (crown === 4) terraceRoof(j, y, sw, sd);
  else rooftop(j, y, sw, sd);
  if (lot.sign) {
    if (crown === 2) j.out.signs.push({ text: lot.sign, x: 0, y: (base + top + 6) / 2, z: sd / 2 - 0.4 + 1.42, rot: 0, w: 2.2, h: Math.min(top + 5 - base, 2 * lot.sign.length), tall: true, accent: tone + 3 });
    else j.out.signs.push({ text: lot.sign, x: 0, y: base + 1.95, z: d / 2 + 0.12, rot: 0, w: Math.min(w * 0.86, lot.sign.length * 1.1), h: 1.6, tall: false, accent: tone + 3 });
  }
  shine(j, LOBBY - 0.4, d / 2 + 1.4, w);
  shine(j, base + 1, d / 2, w * 0.7, tone + 3);
}

/** Shop windows under a canopy or striped awnings. */
function shopfront(j: Job, o: Outline): void {
  const { m, w, d, wall, trim, detail, tone, seed, lot } = j;
  m.walls(o, 0, LOBBY, wall, 'wall', { windows: 'shop', accent: tone, seed, base: LOBBY, bay: 3.8 }, street);
  m.walls(o, 0, LOBBY, wall, 'plaster', undefined, (s) => !street(s));
  if (!detail) return;
  const n = Math.max(2, Math.round((w - 3) / 5.2)), wide = (w - 3) / n;
  if (roll(lot.seed, 7) < 0.55) {
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + 1.5 + wide * (i + 0.5), half = wide * 0.43, z = d / 2, y = 3.55, stripes = 6;
      for (let k = 0; k < stripes; k++) {
        const a = x - half + (2 * half * k) / stripes, b = x - half + (2 * half * (k + 1)) / stripes, c = k % 2 ? WHITE : trim === undefined ? wall : blend(trim, accent(tone), 0.25);
        m.poly([[a, y - 0.75, z + 1.5], [b, y - 0.75, z + 1.5], [b, y, z + 0.03], [a, y, z + 0.03]], c, 'canvas');
        m.poly([[a, y - 1, z + 1.5], [b, y - 1, z + 1.5], [b, y - 0.75, z + 1.5], [a, y - 0.75, z + 1.5]], c, 'canvas');
      }
    }
  } else {
    m.ledge(o, 1.5, 3.5, 3.72, WHITE, 'plaster', street);
    m.tube(o, 1.52, 3.61, accent(tone), 0.1, street);
    for (let i = 0; i < n; i++) m.box(-w / 2 + 1.5 + wide * (i + 0.5), 3.44, d / 2 + 0.8, 0.5, 0.06, 0.5, LAMP, 'lamp');
  }
}

/** Two to four floors over a shop. */
function shop(j: Job): void {
  const { m, w, d, h, wall, trim, detail, tone, seed, lot } = j, crown = Math.abs(lot.roof ?? 0);
  if (h < LOBBY + STOREY * 0.98 + 0.1) return hall(j);
  const n = Math.max(1, Math.round((h - LOBBY) / STOREY)), top = LOBBY + n * STOREY, r = roll(lot.seed, 2) < 0.6 ? 2.6 : 0.6;
  const o = plan(w, d, [roll(lot.seed, 3) < 0.5 ? r : 0.6, 0.5, 0.5, roll(lot.seed, 3) >= 0.5 ? r : 0.6]);
  shopfront(j, o);
  const windows: Windows = (['pair', 'ribbon', 'french'] as const)[Math.floor(roll(lot.seed, 4) * 3)];
  m.walls(o, LOBBY, top, wall, 'wall', { windows, accent: tone, seed, base: LOBBY, bay: 3.2 }, street);
  m.walls(o, LOBBY, top, wall, 'wall', plain(seed, tone), (s) => !street(s));
  if (detail) for (let i = 0; i < n; i++) {
    const y = LOBBY + (i + 1) * STOREY - 0.4;
    m.ledge(o, windows === 'french' ? 0.3 : 0.55, y, y + 0.15, WHITE, 'plaster', street);
    if (windows === 'french') balcony(j, y - STOREY + 0.42);
  }
  parapet(j, o, top, 1.3, 2);
  if (crown === 1) {
    // Steps up to the middle.
    for (const [k, up] of [[0.62, 1.5], [0.4, 2.5], [0.2, 3.4]] as const) m.box(0, top, d / 2 - 0.35, w * k, up + 0.6, 0.7 + k * 0.4, k === 0.4 ? trim : wall);
    m.box(0, top + 4, d / 2 - 0.35, w * 0.2, 0.1, 0.8, accent(tone + 2), 'neon');
  }
  if (crown === 4) terraceRoof(j, top + 0.58, w, d); else rooftop(j, top + 0.58, w, d);
  if (lot.sign) {
    const colour = lot.kind === 'police' ? 5 : lot.kind === 'hospital' ? 0 : tone + 3;
    j.out.signs.push({ text: lot.sign, x: 0, y: crown === 1 ? top + 1.35 : LOBBY + 0.55, z: d / 2 + (crown === 1 ? 0.62 : 0.14), rot: 0, w: Math.min(w * 0.8, lot.sign.length * 1.05), h: 1.5, tall: false, accent: colour });
  }
  shine(j, 3.6, d / 2 + 1.4, w);
}

/** A market hall: one tall floor, a row of round-headed roofs, its walls left for the painters. */
function hall(j: Job): void {
  const { m, w, d, wall, trim, detail, tone, lot } = j, y = 5.2, n = Math.max(2, Math.round(w / 7)), wide = w / n;
  const o = plan(w, d, [0.4, 0.4, 0.4, 0.4]);
  shopfront(j, o);
  m.walls(o, LOBBY, y, wall);
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + wide * (i + 0.5), steps = detail ? 8 : 4, rise = 2.2;
    let before: [number, number] | null = null;
    for (let k = 0; k <= steps; k++) {
      const a = Math.PI * (1 - k / steps), px = x + (Math.cos(a) * wide) / 2, py = y + Math.sin(a) * rise;
      if (before) {
        m.poly([[before[0], before[1], d / 2 + 0.2], [px, py, d / 2 + 0.2], [px, py, -d / 2 - 0.2], [before[0], before[1], -d / 2 - 0.2]], i % 2 ? trim : wall, 'metal');
        for (const s of [1, -1]) m.poly(s > 0 ? [[x, y, d / 2], [px, py, d / 2], [before[0], before[1], d / 2]] : [[x, y, -d / 2], [before[0], before[1], -d / 2], [px, py, -d / 2]], GLASS, 'glass');
      }
      before = [px, py];
    }
  }
  m.tube(o, 0.05, y - 0.15, accent(tone), 0.1, street);
  if (lot.sign) j.out.signs.push({ text: lot.sign, x: 0, y: y + 0.55, z: d / 2 + 0.3, rot: 0, w: Math.min(w * 0.8, lot.sign.length * 1.05), h: 1.5, tall: false, accent: tone + 3 });
  shine(j, 3.6, d / 2 + 1.4, w);
}

/** A house by the water: tiles and an arcade, or round corners and a porthole. */
function villa(j: Job): void {
  const { m, w, d, h, wall, trim, detail, tone, seed, lot } = j, tiles = lot.roof === 6, n = Math.max(1, Math.round(h / STOREY)), top = n * STOREY + 0.2;
  const o = plan(w, d, tiles ? [0.3, 0.3, 0.3, 0.3] : [3, 0.5, 0.5, 0.8]);
  m.walls(o, 0, top, wall, 'wall', { windows: tiles ? 'pair' : 'ribbon', accent: tone, seed, base: 0.2, bay: 3.1 }, street);
  m.walls(o, 0, top, wall, 'wall', { ...plain(seed, tone), base: 0.2 }, (s) => !street(s));
  if (tiles) {
    const e = 0.75, x = w / 2 + e, z = d / 2 + e, ridge = Math.max(0.4, w / 2 - d / 2), up = top + d * 0.24;
    m.cap(plan(w + 2 * e, d + 2 * e, [0, 0, 0, 0]), top - 0.02, WHITE, 'plank', true);
    m.poly([[-x, top, z], [x, top, z], [ridge, up, 0], [-ridge, up, 0]], TILE, 'tile');
    m.poly([[x, top, -z], [-x, top, -z], [-ridge, up, 0], [ridge, up, 0]], TILE, 'tile');
    m.poly([[x, top, z], [x, top, -z], [ridge, up, 0]], TILE, 'tile');
    m.poly([[-x, top, -z], [-x, top, z], [-ridge, up, 0]], TILE, 'tile');
    if (detail) m.box(w * 0.28, top, -d * 0.2, 1, d * 0.24 + 0.9, 1, wall);
  } else {
    parapet(j, o, top, 0.9, 2, seed % 3 === 0);
    if (detail) m.ledge(o, 0.6, top - 0.5, top - 0.36, WHITE, 'plaster', street);
    if (detail && n > 1) m.ledge(o, 0.6, top - STOREY - 0.5, top - STOREY - 0.36, WHITE, 'plaster', street);
    terraceRoof(j, top + 0.4, w * 0.8, d);
  }
  if (!detail) return;
  // The terrace to the water: an arcade or a slab on posts, a door, two lamps.
  const z = d / 2, reach = 2.6;
  m.box(0, 0, z + reach / 2, w * 0.86, 0.22, reach, blend(STONE, trim, 0.3), 'terrazzo');
  m.box(0, 2.95, z + reach / 2, w * 0.86, 0.24, reach, tiles ? TILE : WHITE, tiles ? 'tile' : 'plaster', 0, true);
  const k = Math.max(3, Math.round(w / 3.6));
  for (let i = 0; i <= k; i++) m.post((i / k - 0.5) * (w * 0.8), 0.2, z + reach - 0.35, 2.95, 0.14, WHITE, 'plaster', 6);
  m.box(0, 0.2, z + 0.04, 1.3, 2.3, 0.1, trim);
  for (const s of [-1, 1]) m.box(s * 1.1, 2.1, z + 0.12, 0.16, 0.3, 0.16, LAMP, 'lamp');
}

/** On the hill: white slabs and glass, one floor pushed out over the other, a pool at the edge of the drop. */
function glassHouse(j: Job): void {
  const { m, w, d, detail, tone, seed, lot } = j, s = roll(lot.seed, 2) < 0.5 ? -1 : 1, wood = hex('#8a5f3f');
  // Lower floor set back, the upper one over it and out to one side.
  const low = plan(w * 0.72, d * 0.72, [0.05, 0.05, 0.05, 0.05], -s * w * 0.1, -d * 0.1), high = plan(w * 0.82, d * 0.7, [0.05, 0.05, 0.05, 0.05], s * w * 0.09, d * 0.08);
  m.walls(low, 0, 3.3, hex('#d8d2c6'), 'wall', { windows: 'curtain', accent: tone, seed, base: 0.1, bay: 2.6 }, (q) => q.face !== 2);
  m.walls(low, 0, 3.3, wood, 'plank', undefined, (q) => q.face === 2);
  m.walls(high, 3.55, 6.85, WHITE, 'wall', { windows: 'curtain', accent: tone, seed: seed + 5, base: 3.6, bay: 2.8 }, (q) => q.face === 0 || q.face === (s > 0 ? 1 : 3));
  m.walls(high, 3.55, 6.85, hex('#e8e1d5'), 'plaster', undefined, (q) => q.face !== 0 && q.face !== (s > 0 ? 1 : 3));
  for (const [o, y, out] of [[high, 3.3, 0.7], [high, 6.85, 1.1]] as const) { const slab = grow(o, out); m.walls(slab, y, y + 0.3, WHITE); m.cap(slab, y + 0.3, WHITE, 'plaster'); m.cap(slab, y, shade(WHITE, 0.9), 'plank', true); }
  // The pool, in a deck that runs out past the house.
  const px = -s * w * 0.16, pz = d / 2 + 1.4, pw = w * 0.56;
  m.box(0, -1.6, d / 2 - 0.2, w * 1.02, 1.74, 6.4, blend(STONE, WHITE, 0.5), 'terrazzo');
  m.poly([[px - pw / 2, 0.17, pz + 1.3], [px + pw / 2, 0.17, pz + 1.3], [px + pw / 2, 0.17, pz - 1.1], [px - pw / 2, 0.17, pz - 1.1]], POOL, 'pool');
  if (!detail) return;
  for (const u of [-1, 1]) m.post(s * w * 0.09 + u * w * 0.36, 0, d * 0.4, 3.3, 0.1, CHROME, 'chrome', 6);
  m.box(-s * w * 0.44, 0.14, -d * 0.1, 0.3, 3.2, d * 0.7, hex('#8d857a'), 'stone');
  for (const u of [-0.3, 0, 0.3]) m.box(s * w * 0.09 + u * w, 3.24, d * 0.5, 0.18, 0.05, 0.18, LAMP, 'lamp');
  for (const u of [0.2, 0.3]) { m.box(s * w * u, 0.14, pz + 0.2, 0.7, 0.3, 1.9, WHITE, 'canvas'); }
  m.ledge(plan(w * 1.02, 6.4, [0, 0, 0, 0], 0, d / 2 - 0.2), 0, 1.05, 1.1, CHROME, 'chrome', (q) => q.face === 0, 0.05);
  m.poly([[-w * 0.51, 0.16, d / 2 + 2.98], [w * 0.51, 0.16, d / 2 + 2.98], [w * 0.51, 1.05, d / 2 + 2.98], [-w * 0.51, 1.05, d / 2 + 2.98]], GLASS, 'glass');
}

/** A roof on two posts over a kiosk: the filling station. */
function filling(j: Job): void {
  const { m, w, d, wall, trim, detail, tone, seed, lot } = j, o = plan(w, d, [2.2, 0.4, 0.4, 2.2]);
  m.walls(o, 0, 3.6, wall, 'wall', { windows: 'shop', accent: tone, seed, base: 3.6, bay: 3 }, street);
  m.walls(o, 0, 3.6, wall, 'plaster', undefined, (s) => !street(s));
  parapet(j, o, 3.6, 1.1, detail ? 2 : 0);
  m.box(0, 3.6, d / 2 - 0.4, 1.8, 4.2, 0.9, trim);
  if (lot.sign) j.out.signs.push({ text: lot.sign, x: 0, y: 5.8, z: d / 2 + 0.12, rot: 0, w: 5.4, h: 1.5, tall: false, accent: tone + 3 });
  shine(j, 4.2, d / 2, w);
}

/** The casino: a drum of lit glass under a stack of rings, wings either side, and a round roof over the drive. */
function casino(j: Job): void {
  const { m, w, d, h, wall, trim, detail, tone, seed, lot } = j, n = Math.round((h - LOBBY) / STOREY), top = LOBBY + n * STOREY, gold = hex('#e8b04a');
  const wing = plan(w, d - 6, [5, 1, 1, 5], 0, -3), R = 13, cz = d / 2 - R + 1, sides = detail ? 40 : 20;
  m.walls(wing, 0, LOBBY, wall, 'wall', { windows: 'shop', accent: 6, seed, base: LOBBY, bay: 4 });
  m.walls(wing, LOBBY, top - STOREY, wall, 'wall', { windows: 'slit', accent: 6, seed, base: LOBBY, bay: 2 });
  parapet({ ...j, tone: 7 }, wing, top - STOREY, 1.6, 3);
  if (detail) for (let i = 1; i < n - 1; i++) m.ledge(wing, 0.5, LOBBY + i * STOREY - 0.2, LOBBY + i * STOREY, gold, 'chrome', street);
  const drum = ring(R, sides, 0, cz);
  m.walls(drum, 0, LOBBY + 1.2, hex('#f6e3c0'), 'wall', { windows: 'shop', accent: 0, seed: seed + 1, base: LOBBY + 1.2, bay: 3.4 });
  m.walls(drum, LOBBY + 1.2, top + 2, trim, 'wall', { windows: 'curtain', accent: 7, seed: seed + 2, base: LOBBY + 1.2, bay: 2.7 });
  for (let i = 0; i < 4; i++) m.tube(drum, 0.14, LOBBY + 3 + i * 3.6, accent(i * 2 + 7), 0.22);
  // Rings on rings, each lit, to a lantern.
  let y = top + 2;
  for (const [k, up] of [[0.94, 1.5], [0.74, 2], [0.52, 2.4], [0.3, 3.4]] as const) {
    const step = ring(R * k, sides, 0, cz);
    m.walls(step, y, y + up, k === 0.74 ? gold : wall, k === 0.74 ? 'chrome' : 'plaster');
    m.cap(step, y + up, WHITE, 'plaster');
    m.ledge(step, 0.35, y + up - 0.3, y + up, WHITE);
    m.tube(step, 0.37, y + up - 0.15, accent(k > 0.8 ? 7 : k > 0.6 ? 0 : k > 0.4 ? 1 : 4), 0.2);
    y += up;
  }
  m.post(0, y, cz, y + 9, 0.3, gold, 'chrome', 8, 0.05);
  m.box(0, y + 9, cz, 0.5, 0.5, 0.5, [1, 0.85, 0.5], 'neon', Math.PI / 4);
  // The roof over the drive.
  const pz = d / 2 + 7.5, roof = ring(8.5, sides, 0, pz);
  m.walls(roof, 5, 5.7, WHITE);
  m.cap(roof, 5.7, WHITE, 'plaster');
  m.cap(roof, 5, hex('#ffe9b0'), 'lamp', true);
  m.tube(roof, 0.03, 5.2, accent(7), 0.16);
  m.tube(roof, 0.03, 5.5, accent(1), 0.16);
  m.box(0, 5, d / 2 + 1, 7, 0.7, 4, WHITE, 'plaster', 0, true);
  if (detail) for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + Math.PI / 6; m.post(Math.cos(a) * 6.8, 0, pz + Math.sin(a) * 6.8, 5, 0.34, gold, 'chrome', 10); m.post(Math.cos(a) * 6.8, 0, pz + Math.sin(a) * 6.8, 0.5, 0.55, trim, 'plaster', 10); }
  if (lot.sign) {
    j.out.signs.push({ text: 'CASINO', x: 0, y: 7.5, z: pz + 7.8, rot: 0, w: 13, h: 3.2, tall: false, accent: 7 });
    j.out.signs.push({ text: 'PALMERA', x: 0, y: top - 1.6, z: d / 2 + 1.5, rot: 0, w: 15, h: 3.4, tall: false, accent: 0 });
  }
  shine(j, 5.4, pz + 8, 16, 7);
  shine(j, top, d / 2, 22, 0);
}
