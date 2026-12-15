/**
 * The original's per-building dressing for a map's city lots (6.8.0, look parity): which roof each building has and
 * its colour, its shopfronts (awning colours, the neon tube along some), and its rooftop neon (tubes on the street
 * edges, down the corners, a leaning sign), exactly as original Curbside decides them from the map file and its seed.
 * A port of `world/cityLots.ts` (`cityBuildings`, `streetSides`), `world/buildingPlans.ts` (`planBuilding` up to its
 * shops, `planRoofNeon`), `world/districts.ts` (the district looks), `world/shopSigns.ts` (`awningSign`) and
 * `world/cityMesh.ts` (`wallColour`, `roofColour`), pinned against the original's own output for the City
 * (`tests/curbsideCityLook.test.ts`). Pure data (no three.js); `cityNeon.ts` draws it.
 */

export type District = 'downtown' | 'oldtown' | 'arts' | 'industrial' | 'residential';
export type RoofType = 'tar' | 'gravel' | 'metal' | 'garden' | 'membrane' | 'terracotta' | 'helipad';
export type Side = 0 | 1 | 2 | 3;

/** A district's look (`districts.ts` DISTRICT_STYLES: the parts the plans and the paint read). */
export interface DistrictLook {
  /** Wall colours (sRGB hex), picked by the lot's seed. */
  walls: readonly string[];
  roofs: ReadonlyArray<readonly [RoofType, number]>;
  /** Share of street-facing buildings with a shopfront, and of awnings with neon. */
  shops: number;
  neon: number;
  awnings: readonly string[];
}

export const DISTRICT_LOOKS: Readonly<Record<District, DistrictLook>> = {
  downtown: {
    walls: ['#5d7894', '#4f8a96', '#7f96ad', '#9fd0d6', '#4a6f9a', '#8ba6d8', '#8aa7b8', '#c9bfe0'],
    roofs: [['membrane', 3], ['gravel', 3], ['tar', 2], ['garden', 1.2], ['metal', 1]],
    shops: 0.55,
    neon: 0.25,
    awnings: ['#1f3b57', '#2b6f75', '#c9a227', '#7d2632'],
  },
  oldtown: {
    walls: ['#a2493a', '#b5653f', '#8c3f33', '#c98a55', '#d3b07a', '#9a5a3c', '#b8483a', '#c7a07a'],
    roofs: [['tar', 3], ['gravel', 2], ['terracotta', 2], ['garden', 1]],
    shops: 0.75,
    neon: 0.2,
    awnings: ['#2f6b3f', '#a3262a', '#1d3f6e', '#d48a1e', '#6b2a5a'],
  },
  arts: {
    walls: ['#c2457a', '#e07a3b', '#3aa6a0', '#7a4fc0', '#e0b33a', '#2f8fd0', '#f2a6c8', '#4bb06a'],
    roofs: [['tar', 3], ['membrane', 2], ['garden', 1.5], ['gravel', 1.5]],
    shops: 0.85,
    neon: 0.7,
    awnings: ['#e8327a', '#18b3c0', '#f2c32e', '#7d3cd8', '#f06b2a'],
  },
  industrial: {
    walls: ['#7c8085', '#8e6b52', '#96999c', '#5f6a63', '#b39a5a', '#6e7378', '#a3793f', '#59606b'],
    roofs: [['metal', 4], ['tar', 2], ['gravel', 1.5]],
    shops: 0.1,
    neon: 0,
    awnings: ['#d4a81c', '#3d4a52'],
  },
  residential: {
    walls: ['#e7c6a5', '#a9d3c0', '#c8b8e0', '#f0dd9a', '#a8c7e6', '#e8a99a', '#d8d2c2', '#b7d69a'],
    roofs: [['terracotta', 4], ['gravel', 1.5], ['garden', 1.2], ['tar', 1]],
    shops: 0.18,
    neon: 0.1,
    awnings: ['#2f6fa8', '#c8452f', '#3f8a52'],
  },
};

/** Roof colours (sRGB) by roof type; one is picked per building (`cityMesh.ts` ROOF_COLOURS). */
export const ROOF_COLOURS: Readonly<Record<RoofType, readonly string[]>> = {
  tar: ['#4a4744', '#43424a', '#544d46', '#474240'],
  gravel: ['#a69e90', '#9c978e', '#b4ab99', '#8f8a80'],
  metal: ['#8f9aa1', '#a4aaad', '#7e8a86', '#8a6a50'],
  garden: ['#5b7f3c', '#4e7535', '#668a42'],
  membrane: ['#cfd1cd', '#c7ccd0', '#d8d3c8'],
  terracotta: ['#b4552f', '#a6472b', '#bf6a3a', '#9c4a30'],
  helipad: ['#8c8f92', '#979a9b'],
};

/** The station's and the hospital's walls (`cityMesh.ts` CIVIC_WALL). */
export const CIVIC_WALL = '#e8e8e3';
/** Shopfront neon tubes (`buildingPlans.ts` NEON_COLOURS). */
export const SHOP_NEON_COLOURS = ['#ff2d95', '#22e4ff', '#b14bff', '#ffd21f', '#ff5a1f', '#3dff8b'] as const;
/** Rooftop neon by district: odds of lit edges, then of a sign and corner tubes, and the colours (`ROOF_NEON`). */
export const ROOF_NEON: Readonly<Record<District, { edges: number; sign: number; corners: number; colours: readonly string[] }>> = {
  arts: { edges: 0.55, sign: 0.45, corners: 0.4, colours: ['#ff2d95', '#22e4ff', '#b14bff', '#ff2d95', '#22e4ff', '#ffd21f', '#3dff8b'] },
  downtown: { edges: 0.32, sign: 0.35, corners: 0.3, colours: ['#22e4ff', '#b14bff', '#ff2d95', '#22e4ff', '#5a7bff'] },
  oldtown: { edges: 0.12, sign: 0.5, corners: 0.1, colours: ['#ff2d95', '#ffd21f', '#ff5a1f', '#22e4ff'] },
  residential: { edges: 0.04, sign: 0.3, corners: 0, colours: ['#ff2d95', '#22e4ff'] },
  industrial: { edges: 0.05, sign: 0.4, corners: 0, colours: ['#ff5a1f', '#ffd21f', '#22e4ff'] },
};
/** Share of roof signs that are painted adverts by day (neon at night). */
export const PAINTED_SIGNS: Readonly<Record<District, number>> = { downtown: 0.8, oldtown: 0.45, residential: 0.4, industrial: 0.35, arts: 0.25 };

/** Awnings hang this high and stick out this far over the sidewalk, m. */
export const AWNING_HEIGHT = 2.8;
export const AWNING_DEPTH = 1.1;
/** A roof sign leans back over the roof this far in from its edge, m. */
export const SIGN_REACH = 2;
/** Neon animations (`NEON_ANIM`). */
export const NEON_ANIM = { steady: 0, cycle: 1, chase: 2, sweep: 3 } as const;
export type NeonAnim = (typeof NEON_ANIM)[keyof typeof NEON_ANIM];

/** Every trade an awning can show (`shopSigns.ts` SHOP_WORDS, the same order). */
export const SHOP_WORDS = [
  'CAFE', 'PIZZA', 'BAR', 'HOTEL', 'PAWN', 'DELI', 'BOOKS', 'NAILS', 'LIQUOR', 'DINER',
  'TACOS', 'NOODLES', 'GYM', 'BARBER', 'FLOWERS', 'BAKERY', 'LAUNDRY', 'VIDEO', 'SUSHI', 'GROCERY',
  'RECORDS', 'TATTOO', 'DONUTS', 'PHONES', 'CASH', 'SHOES', 'PETS', 'TOOLS', 'TIRES', 'ARCADE',
  'COFFEE', 'BURGERS', 'THRIFT', 'GALLERY', 'WINE', 'BAGELS', 'PHARMACY', 'DRY CLEAN', 'LOANS', 'PARTS',
  'POLICE', 'HOSPITAL',
] as const;
const TRADES: Readonly<Record<District, readonly (typeof SHOP_WORDS)[number][]>> = {
  downtown: ['HOTEL', 'BAR', 'SUSHI', 'COFFEE', 'PHONES', 'PHARMACY', 'SHOES', 'NOODLES', 'DELI', 'WINE'],
  industrial: ['PAWN', 'CASH', 'LIQUOR', 'DINER', 'TOOLS', 'TIRES', 'PARTS', 'LOANS', 'BURGERS', 'TACOS'],
  arts: ['RECORDS', 'TATTOO', 'BOOKS', 'CAFE', 'VIDEO', 'GALLERY', 'THRIFT', 'ARCADE', 'BAR', 'NOODLES'],
  oldtown: ['BAKERY', 'DELI', 'BOOKS', 'FLOWERS', 'BARBER', 'PIZZA', 'WINE', 'CAFE', 'BAGELS', 'HOTEL'],
  residential: ['LAUNDRY', 'NAILS', 'PIZZA', 'DONUTS', 'TACOS', 'PETS', 'GROCERY', 'GYM', 'DRY CLEAN', 'BARBER'],
};

export interface Rect {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

/** A city lot as the original's systems read it (`world/city.ts` Building). */
export interface PlanBuilding extends Rect {
  height: number;
  /** The lot's seed: its wall colour. */
  tint: number;
  district: District;
  roofBox?: Rect & { height: number };
  civic?: 'police' | 'hospital';
  front?: number;
  /** Which faces front a street (a bit per side: 0 −z, 1 +x, 2 +z, 3 −x). */
  street: number;
  /** Index of the lot in the map file's `lots`. */
  lot: number;
}

export interface Shopfront {
  side: Side;
  from: number;
  to: number;
  awning: string | null;
  neon: string | null;
}

export interface RoofNeon {
  colour: string;
  edges: number;
  corners: boolean;
  sign: { side: Side; from: number; to: number; colour: string; anim: NeonAnim; painted: boolean } | null;
  flicker: boolean;
  chase: boolean;
}

export interface BuildingLook {
  roof: RoofType;
  seed: number;
  shopfronts: Shopfront[];
  roofNeon: RoofNeon | null;
}

/** Small seeded PRNG (`random.ts` mulberry32). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A stream of its own for one thing from integer keys (`random.ts` keyedStream). */
export function keyedStream(seed: number, salt: number, a: number, b: number): () => number {
  let h = Math.imul(seed ^ 0x2545f491, 0x9e3779b1) ^ salt;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) ^ (a | 0);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) ^ (b | 0);
  h = Math.imul(h ^ (h >>> 16), 0x27d4eb2f);
  return mulberry32((h ^ (h >>> 15)) >>> 0);
}

function pickWeighted<T>(options: ReadonlyArray<readonly [T, number]>, u: number): T {
  let total = 0;
  for (const [, w] of options) total += w;
  let r = u * total;
  for (const [v, w] of options) if ((r -= w) < 0) return v;
  return options[options.length - 1][0];
}

/** What the plans read of a map file. */
export interface PlanMap {
  seed: number;
  lots: ReadonlyArray<{ kind: string; x: number; z: number; rot: number; w: number; d: number; h: number; seed: number; style?: string; box?: readonly number[] }>;
  roads: { nodes: ReadonlyArray<{ id: string; x: number; z: number }>; edges: ReadonlyArray<{ a: string; b: string; width: number; style?: string; deck?: unknown; via?: unknown }> };
}

/** The map's sidewalk width behind a road's edge, m (`lowKey.ts` SIDEWALK_W). */
const SIDEWALK_W = 3;
/** A face within this of its road's sidewalk is a street front. */
const STREET_GAP = 2;
const SIDE_OUT: ReadonlyArray<readonly [number, number]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/** The side (0 −z, 1 +x, 2 +z, 3 −x) a quarter-turned lot faces (`cityLots.ts` sideOf). */
function sideOf(rot: number): number {
  const q = ((Math.round(rot / (Math.PI / 2)) % 4) + 4) % 4;
  return [2, 1, 0, 3][q];
}

/** The roads' straight pieces, bucketed (`cityLots.ts` RoadLines; curved and deck roads never front a lot). */
class RoadLines {
  private readonly cells = new Map<number, number[]>();
  private readonly pieces: number[] = [];
  private static readonly CELL = 32;

  constructor(roads: PlanMap['roads']) {
    const at = new Map(roads.nodes.map((n) => [n.id, n]));
    for (const e of roads.edges) {
      if (e.deck || e.style === 'causeway') continue;
      const a = at.get(e.a);
      const b = at.get(e.b);
      if (!a || !b) continue;
      // A road with `via` points is sampled along its curve in the original; none fronts a city lot (the City's one is
      // its causeway), so a curved road is left out rather than guessed.
      if (Array.isArray(e.via) && e.via.length) continue;
      this.add(a.x, a.z, b.x, b.z, e.width / 2 + SIDEWALK_W);
    }
  }

  private add(ax: number, az: number, bx: number, bz: number, back: number): void {
    const k = this.pieces.length / 5;
    this.pieces.push(ax, az, bx, bz, back);
    const C = RoadLines.CELL;
    for (let x = Math.floor(Math.min(ax, bx) / C) - 1; x <= Math.floor(Math.max(ax, bx) / C) + 1; x++) {
      for (let z = Math.floor(Math.min(az, bz) / C) - 1; z <= Math.floor(Math.max(az, bz) / C) + 1; z++) {
        const key = x * 100003 + z;
        const list = this.cells.get(key);
        if (list) list.push(k);
        else this.cells.set(key, [k]);
      }
    }
  }

  ahead(x: number, z: number, ox: number, oz: number): number {
    const C = RoadLines.CELL;
    let best = Infinity;
    for (const k of this.cells.get(Math.floor(x / C) * 100003 + Math.floor(z / C)) ?? []) {
      const p = this.pieces;
      const ax = p[k * 5], az = p[k * 5 + 1], bx = p[k * 5 + 2], bz = p[k * 5 + 3];
      const dx = bx - ax, dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 1e-6 || Math.abs((dx * ox + dz * oz) / len) > 0.2) continue;
      const t = ((x - ax) * dx + (z - az) * dz) / (len * len);
      if (t < 0 || t > 1) continue;
      const out = (ax - x) * ox + (az - z) * oz;
      if (out > 0) best = Math.min(best, out - p[k * 5 + 4]);
    }
    return best;
  }
}

const DISTRICT_SET: ReadonlySet<string> = new Set(Object.keys(DISTRICT_LOOKS));

/** The map's city lots (those with a district `style`) as the original's buildings, in lot order (`cityBuildings`). */
export function planCityBuildings(map: PlanMap): PlanBuilding[] {
  const out: PlanBuilding[] = [];
  const roads = new RoadLines(map.roads);
  map.lots.forEach((l, lot) => {
    if (!l.style || !DISTRICT_SET.has(l.style)) return;
    // A city building keeps to a quarter turn (`islandFromMap`); a quarter turn swaps its frontage and depth.
    const rot = Math.round(l.rot / (Math.PI / 2)) * (Math.PI / 2);
    const odd = Math.abs(Math.sin(rot)) > 0.5;
    const hx = (odd ? l.d : l.w) / 2;
    const hz = (odd ? l.w : l.d) / 2;
    const b: PlanBuilding = { minX: l.x - hx, minZ: l.z - hz, maxX: l.x + hx, maxZ: l.z + hz, height: l.h, tint: l.seed, district: l.style as District, street: 0, lot };
    if (l.kind === 'police' || l.kind === 'hospital') {
      b.civic = l.kind;
      b.front = sideOf(rot);
    }
    b.street = streetSides(roads, b);
    const rand = keyedStream(map.seed, 0x40b0, Math.round(b.minX * 16), Math.round(b.minZ * 16));
    const w = b.maxX - b.minX;
    const d = b.maxZ - b.minZ;
    const box = l.box;
    if (box && !b.civic) {
      if (box.length === 5 && box[0] >= 0 && box[1] >= 0 && box[0] + box[2] <= w && box[1] + box[3] <= d) {
        const ox = b.minX + box[0];
        const oz = b.minZ + box[1];
        b.roofBox = { minX: ox, minZ: oz, maxX: ox + box[2], maxZ: oz + box[3], height: box[4] };
      }
    } else if (!b.civic && w > 8 && d > 8 && rand() < 0.6) {
      const bw = 2 + rand() * 3;
      const bd = 2 + rand() * 3;
      const ox = b.minX + 1 + rand() * (w - bw - 2);
      const oz = b.minZ + 1 + rand() * (d - bd - 2);
      b.roofBox = { minX: ox, minZ: oz, maxX: ox + bw, maxZ: oz + bd, height: 0.8 + rand() * 1.4 };
    }
    out.push(b);
  });
  return out;
}

function streetSides(roads: RoadLines, b: Rect): number {
  let bits = 0;
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  for (let side = 0; side < 4; side++) {
    const [ox, oz] = SIDE_OUT[side];
    const mx = ox > 0 ? b.maxX : ox < 0 ? b.minX : cx;
    const mz = oz > 0 ? b.maxZ : oz < 0 ? b.minZ : cz;
    if (roads.ahead(mx, mz, ox, oz) < STREET_GAP) bits |= 1 << side;
  }
  return bits;
}

const streetOn = (b: PlanBuilding): boolean[] => [0, 1, 2, 3].map((s) => (b.street & (1 << s)) !== 0);
const stream = (b: Rect, citySeed: number, salt: number) => keyedStream(citySeed, salt, Math.round(b.minX * 16), Math.round(b.minZ * 16));

type PropKind = 'ac' | 'vent' | 'tank' | 'dish' | 'antenna' | 'chimney' | 'solar';
const PROP_WEIGHTS: Readonly<Record<District, ReadonlyArray<readonly [PropKind, number]>>> = {
  downtown: [['ac', 4], ['vent', 2], ['tank', 0.4], ['solar', 0.8], ['dish', 0.8], ['antenna', 0.5]],
  oldtown: [['tank', 1.6], ['chimney', 2], ['vent', 1], ['ac', 1], ['antenna', 0.6]],
  arts: [['ac', 2], ['vent', 2], ['tank', 0.8], ['solar', 0.6], ['dish', 0.8]],
  industrial: [['vent', 3], ['ac', 1.2], ['tank', 0.4], ['antenna', 0.4]],
  residential: [['chimney', 2], ['solar', 2], ['ac', 0.6], ['dish', 1]],
};
const PITCHED_PROPS: ReadonlyArray<readonly [PropKind, number]> = [['chimney', 3], ['solar', 2]];
const model = (w: number, d: number, h: number, lo: number, hi: number) => (r: () => number): [number, number, number] => {
  const s = lo + r() * (hi - lo);
  return [w * s, d * s, h * s];
};
const PROP_SIZE: Readonly<Record<PropKind, (r: () => number) => [number, number, number]>> = {
  ac: model(1.2, 0.92, 0.81, 0.95, 1.35),
  vent: model(0.6, 0.6, 0.89, 0.8, 1.3),
  tank: model(2.4, 2.5, 4.2, 0.85, 1.05),
  dish: model(1.14, 0.8, 1.54, 0.8, 1.15),
  antenna: model(1.2, 0.4, 3.28, 0.8, 1.2),
  chimney: (r) => [0.5 + r() * 0.3, 0.7 + r() * 0.4, 1 + r() * 0.8],
  solar: (r) => [3 + r() * 3, 2 + r() * 2, 0.35],
};
const PARAPET_CLEAR = 0.9;

function overlaps(a: Rect, b: Rect, gap: number): boolean {
  return a.minX < b.maxX + gap && b.minX < a.maxX + gap && a.minZ < b.maxZ + gap && b.minZ < a.maxZ + gap;
}

/** The rooftop props' footprints (`placeProps`): only for the stream they draw and the signs they keep off. */
function placeProps(b: PlanBuilding, roof: RoofType, rand: () => number, out: Rect[]): void {
  const inner: Rect = { minX: b.minX + PARAPET_CLEAR, minZ: b.minZ + PARAPET_CLEAR, maxX: b.maxX - PARAPET_CLEAR, maxZ: b.maxZ - PARAPET_CLEAR };
  const iw = inner.maxX - inner.minX;
  const id = inner.maxZ - inner.minZ;
  if (iw < 1.5 || id < 1.5) return;
  const gardenFactor = roof === 'garden' ? 0.4 : 1;
  const wanted = Math.min(9, Math.floor(((iw * id) / 34) * gardenFactor * (0.6 + rand() * 0.8)));
  const weights = roof === 'terracotta' ? PITCHED_PROPS : PROP_WEIGHTS[b.district];
  for (let attempt = 0, placed = 0; attempt < wanted * 6 && placed < wanted; attempt++) {
    const kind = pickWeighted(weights, rand());
    let [pw, pd] = PROP_SIZE[kind](rand);
    const yaw = Math.floor(rand() * 4);
    if (yaw % 2) [pw, pd] = [pd, pw];
    if (pw > iw || pd > id) continue;
    const x = inner.minX + rand() * (iw - pw);
    const z = inner.minZ + rand() * (id - pd);
    const p: Rect = { minX: x, minZ: z, maxX: x + pw, maxZ: z + pd };
    if (out.some((o) => overlaps(o, p, 0.5))) continue;
    out.push(p);
    placed++;
  }
}

function planShops(b: PlanBuilding, rand: () => number): Shopfront[] {
  const style = DISTRICT_LOOKS[b.district];
  const street = streetOn(b);
  const shopfronts: Shopfront[] = [];
  if (rand() >= style.shops) return shopfronts;
  for (let side = 0 as Side; side < 4; side = (side + 1) as Side) {
    if (!street[side]) continue;
    const alongX = side === 0 || side === 2;
    const lo = alongX ? b.minX : b.minZ;
    const hi = alongX ? b.maxX : b.maxZ;
    let at = lo + 0.4;
    while (hi - 0.4 - at >= 2.5) {
      const width = Math.min(hi - 0.4 - at, 4 + rand() * 3);
      const hasAwning = rand() < 0.65;
      const neon = hasAwning && rand() < style.neon ? SHOP_NEON_COLOURS[Math.floor(rand() * SHOP_NEON_COLOURS.length)] : null;
      shopfronts.push({ side, from: at, to: at + width, awning: hasAwning ? style.awnings[Math.floor(rand() * style.awnings.length)] : null, neon });
      at += width + 0.5;
    }
  }
  return shopfronts;
}

/** Rooftop neon (`planRoofNeon`, its own stream): taller buildings light up more often. */
export function planRoofNeon(b: PlanBuilding, citySeed: number, props: readonly Rect[] = []): RoofNeon | null {
  const rand = stream(b, citySeed, 0x6e30);
  const odds = ROOF_NEON[b.district];
  const street = streetOn(b);
  if (!street.some(Boolean)) return null;
  if (rand() >= odds.edges * (0.55 + 0.45 * Math.min(1, b.height / 10))) return null;
  const colour = odds.colours[Math.floor(rand() * odds.colours.length)];
  let edges = 0;
  street.forEach((on, side) => {
    if (on) edges |= 1 << side;
  });
  const corners = rand() < odds.corners;
  let sign: RoofNeon['sign'] = null;
  if (rand() < odds.sign) {
    const sides = ([0, 1, 2, 3] as Side[]).filter((s) => street[s]);
    const side = sides[Math.floor(rand() * sides.length)];
    const alongX = side === 0 || side === 2;
    const lo = (alongX ? b.minX : b.minZ) + 1;
    const hi = (alongX ? b.maxX : b.maxZ) - 1;
    const width = Math.min(hi - lo, 4 + rand() * 4);
    const from = lo + rand() * (hi - lo - width);
    const signColour = odds.colours[Math.floor(rand() * odds.colours.length)];
    const foot: Rect = alongX
      ? { minX: from, maxX: from + width, minZ: side === 0 ? b.minZ : b.maxZ - SIGN_REACH, maxZ: side === 0 ? b.minZ + SIGN_REACH : b.maxZ }
      : { minZ: from, maxZ: from + width, minX: side === 3 ? b.minX : b.maxX - SIGN_REACH, maxX: side === 3 ? b.minX + SIGN_REACH : b.maxX };
    const anim = Math.min(3, Math.floor(rand() * 4)) as NeonAnim;
    if (width >= 2.5 && !props.some((p) => overlaps(p, foot, 0.2))) sign = { side, from, to: from + width, colour: signColour, anim, painted: false };
  }
  const flicker = rand() < 0.18;
  const chase = b.district === 'arts' && !flicker && rand() < 0.3;
  if (rand() < PAINTED_SIGNS[b.district] && sign) sign.painted = true;
  return { colour, edges, corners, sign, flicker, chase };
}

/** A building's roof, seed, shops and rooftop neon (`planBuilding`, as far as the look reads it). */
export function planBuildingLook(b: PlanBuilding, citySeed: number): BuildingLook {
  const rand = stream(b, citySeed, 0x91a7);
  const style = DISTRICT_LOOKS[b.district];
  const w = b.maxX - b.minX;
  const d = b.maxZ - b.minZ;
  const helipad = b.district === 'downtown' && b.height >= 10.4 && Math.min(w, d) >= 13;
  let roof: RoofType = helipad ? 'helipad' : pickWeighted(style.roofs, rand());
  if (roof === 'terracotta' && w * d > 420) roof = 'gravel';
  const seed = rand();
  const props: Rect[] = [];
  const pitched = roof === 'terracotta';
  if (b.roofBox && !helipad && !pitched) props.push(b.roofBox);
  if (!helipad) placeProps(b, roof, rand, props);
  const shops = planShops(b, rand);
  const civic = b.civic !== undefined;
  if (b.civic === 'hospital') roof = 'membrane';
  return { roof, seed, shopfronts: civic ? [] : shops, roofNeon: civic ? null : planRoofNeon(b, citySeed, props) };
}

/** What an awning says (`awningSign`): an index into SHOP_WORDS (−1 blank) and whether it's striped. */
export function awningSign(shop: Shopfront, b: PlanBuilding, citySeed: number): { word: number; stripes: boolean } {
  const face = shop.side === 0 ? b.minZ : shop.side === 1 ? b.maxX : shop.side === 2 ? b.maxZ : b.minX;
  const rand = keyedStream(citySeed, 0x5195 + shop.side, Math.round(shop.from * 16), Math.round(face * 16));
  const stripes = rand() < 0.3;
  const trades = TRADES[b.district] ?? TRADES.residential;
  const pick = trades[Math.floor(rand() * trades.length)];
  const fits = pick.length * 0.6 <= shop.to - shop.from - 0.4;
  const word = rand() < 0.55 && fits ? SHOP_WORDS.indexOf(pick) : -1;
  return { word, stripes };
}

/** sRGB hex → [r, g, b] 0..1. */
export function hexRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

/**
 * A building's wall colour (`cityMesh.ts` wallColour: the district's paint by its seed, its lightness nudged by up to
 * ±3%; three's `Color.offsetHSL` on the sRGB value), as sRGB hex. The station and the hospital are white.
 */
export function wallColour(b: Pick<PlanBuilding, 'district' | 'tint' | 'civic'>): string {
  if (b.civic) return CIVIC_WALL;
  const walls = DISTRICT_LOOKS[b.district].walls;
  const [r, g, bl] = hexRgb(walls[Math.floor(b.tint * walls.length) % walls.length]);
  // three's Color is linear inside: offsetHSL works on the linear values (getHSL/setHSL in the working space).
  const lin = [r, g, bl].map(srgbToLinear) as [number, number, number];
  const [h, s, l] = rgbToHsl(lin);
  const out = hslToRgb(h, s, l + (((b.tint * 13.7) % 0.06) - 0.03)).map(linearToSrgb);
  return '#' + out.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0')).join('');
}

/** A building's roof colour (`cityMesh.ts` roofColour), as sRGB hex. */
export function roofColour(look: Pick<BuildingLook, 'roof' | 'seed'>): string {
  const options = ROOF_COLOURS[look.roof];
  return options[Math.floor(look.seed * 997) % options.length];
}

function srgbToLinear(c: number): number {
  return c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);
}
function linearToSrgb(c: number): number {
  return c < 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 0.41666) - 0.055;
}
/** three's Color.getHSL. */
function rgbToHsl([r, g, b]: [number, number, number]): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let hue = 0;
  let sat = 0;
  const light = (min + max) / 2;
  if (min !== max) {
    const delta = max - min;
    sat = light <= 0.5 ? delta / (max + min) : delta / (2 - max - min);
    if (max === r) hue = (g - b) / delta + (g < b ? 6 : 0);
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
    hue /= 6;
  }
  return [hue, sat, light];
}
/** three's Color.setHSL (h wrapped, s and l clamped). */
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  h = ((h % 1) + 1) % 1;
  s = Math.min(1, Math.max(0, s));
  l = Math.min(1, Math.max(0, l));
  if (s === 0) return [l, l, l];
  const p = l <= 0.5 ? l * (1 + s) : l + s - l * s;
  const q = 2 * l - p;
  const hue2rgb = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return q + (p - q) * 6 * t;
    if (t < 1 / 2) return p;
    if (t < 2 / 3) return q + (p - q) * 6 * (2 / 3 - t);
    return q;
  };
  return [hue2rgb(h + 1 / 3), hue2rgb(h), hue2rgb(h - 1 / 3)];
}

/** Every city lot's building and look, for a map (empty for a map with no city lots). */
export function planCity(map: PlanMap): { buildings: PlanBuilding[]; looks: BuildingLook[] } {
  const buildings = planCityBuildings(map);
  return { buildings, looks: buildings.map((b) => planBuildingLook(b, map.seed)) };
}
