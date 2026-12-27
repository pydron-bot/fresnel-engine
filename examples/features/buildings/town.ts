/** A town by the water: every kind of building the rules know, from a thatched cottage to a glass tower. */
import { buildCottage } from '../../../src/experimental/buildings/cottage';
import type { Lot } from '../../../src/experimental/buildings/district';
import { sample } from '../../../src/experimental/buildings/layout';
import { design, limits, Parts, rollDesign, tone, type Design, type Kind } from '../../../src/experimental/buildings/parcel';
import { buildStreetHouse } from '../../../src/experimental/buildings/street';
import { LAMP } from './ground';
import type { CottageSite } from '../../../src/experimental/buildings/village';

/** Height of the sea below the quay, and where the quay ends. */
export const SEA = -1.7,
  QUAY = 9;
const HILL = { x: 208, z: -52, wide: 92, deep: 74, high: 13 };
/** Ground height: flat but for the green head at the end of the quay. */
export function rise(x: number, z: number) {
  const a = (x - HILL.x) / HILL.wide,
    b = (z - HILL.z) / HILL.deep,
    q = 1 - a * a - b * b;
  return q <= 0 ? 0 : HILL.high * q * q * (3 - 2 * q);
}

interface Row {
  z: number;
  from: number;
  to: number;
  gap: number;
  kinds: Kind[];
}
const rows: Row[] = [
  { z: -11, from: -176, to: 122, gap: 3.4, kinds: ['factory', 'shop', 'keys', 'brick', 'keys', 'shop', 'apartments', 'keys', 'shop', 'brick', 'keys', 'shop', 'keys', 'brick', 'shop', 'keys', 'keys', 'shop'] },
  { z: -52, from: -118, to: 122, gap: 7, kinds: ['brick', 'apartments', 'brick', 'garage', 'apartments', 'brick', 'apartments', 'brick', 'apartments', 'brick'] },
  { z: -104, from: -150, to: 134, gap: 11, kinds: ['apartments', 'stone', 'tower', 'stone', 'tower', 'apartments', 'stone'] },
  { z: -160, from: -170, to: 150, gap: 14, kinds: ['stone', 'tower', 'stone', 'tower', 'tower', 'stone', 'tower'] },
  { z: -222, from: -190, to: 180, gap: 19, kinds: ['tower', 'stone', 'tower', 'tower', 'stone', 'tower', 'stone'] },
];
/** The town for a seed. Settings that are locked are the same everywhere they mean something. */
export function townLots(seed: number, held: Partial<Design> = {}) {
  const lots: Lot[] = [],
    cottages: CottageSite[] = [];
  for (const [row, { z, from, to, gap, kinds }] of rows.entries()) {
    const designs = kinds.map((kind, i) => {
      const own = (seed + row * 1009 + i * 73) >>> 0,
        r = rollDesign(design({ kind }), new Set(), own);
      if (kind === 'keys' || kind === 'shop' || kind === 'brick') r.wear = Math.min(0.5, r.wear * 0.5);
      if (kind === 'shop') r.footprint = 'straight';
      if (kind === 'keys') r.footprint = 'straight';
      for (const [key, value] of Object.entries(held)) {
        const range = limits(kind)[key as keyof ReturnType<typeof limits>];
        if (range && typeof value === 'number') Object.assign(r, { [key]: Math.max(range[0], Math.min(range[1], value)) });
      }
      return r;
    });
    const wide = designs.map((d) => (d.kind === 'factory' ? d.width + 22 : d.width));
    // Share out what is left of the row, so that it always ends where it should.
    const spare = to - from - wide.reduce((a, b) => a + b, 0),
      between = Math.max(gap * 0.5, spare / (kinds.length - 1));
    let x = from;
    for (const [i, r] of designs.entries()) {
      const middle = x + wide[i] / 2;
      x += wide[i] + between;
      if (r.kind === 'tower' || r.kind === 'stone') {
        // Highest in the middle, lower towards both ends, as towns grow.
        const side = Math.min(1, Math.abs(middle + 14) / 185),
          [low, high] = limits(r.kind).floors,
          top = r.kind === 'tower' ? high * (0.98 - 0.46 * side) : high * (0.92 - 0.42 * side);
        r.floors = Math.round(Math.max(low, top * (0.68 + 0.32 * sample(seed + row, i + 400))));
      }
      // A works stands back behind its own yard.
      lots.push({ building: buildStreetHouse(r), x: middle, z: z - r.depth / 2 - (kinds[i] === 'factory' ? 17 : 0) });
    }
  }
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 1.35 + 0.35 + 0.16 * sample(seed, i + 61),
      far = i % 3 === 2 ? 0.34 : 0.68;
    const x = HILL.x - 8 + Math.cos(a) * HILL.wide * far * 0.78,
      z = HILL.z + 6 + Math.sin(a) * HILL.deep * far * 0.86;
    const own = (seed + i * 701) >>> 0;
    const house = buildCottage({
      seed: own,
      width: 7 + sample(own, 2) * 3.5,
      depth: 5.4 + sample(own, 7) * 2,
      rise: 2.4 + sample(own, 8) * 1.4,
      floors: sample(own, 9) < 0.3 ? 2 : 1,
      wear: 0.5 * sample(own, 13),
    });
    cottages.push({ house, x, z, y: rise(x, z) - 0.35, turn: 0.55 * (sample(own, 20) - 0.5) + 0.28 * Math.cos(a) });
  }
  return { lots, cottages };
}

/** Quay, streets, lamps, trees, boats and the green head. `lamps` are where the light stands. */
export function townGround(seed: number, night: boolean) {
  const m = new Parts(0),
    lamps: [number, number, number][] = [];
  // Under everything, and the wall down into the water.
  m.block(0x7f8b72, -20, -0.42, -330, 1500, 0.6, 520);
  m.block(0xb8b0a0, -30, -0.16, -124, 340, 0.24, 236);
  m.block(0x9c958a, -34, -1.3, QUAY - 0.5, 400, 2.6, 1);
  m.block(0xc9bfa9, -34, 0.02, QUAY - 0.55, 400, 0.14, 1.5);
  for (let x = -228; x < 160; x += 6) m.block(0x857f77, x, -0.9, QUAY + 0.02, 0.35, 1.6, 0.12);
  // Promenade, kerb, the road behind it and the streets between the rows.
  m.block(0xd2c6ae, -34, -0.06, 3.6, 400, 0.12, 10);
  for (let x = -230; x < 164; x += 3) m.block(0xb7ab95, x, 0.004, 3.6, 0.04, 0.012, 10);
  m.block(0x565e66, -34, -0.05, -5, 400, 0.13, 7.2);
  for (let x = -228; x < 160; x += 6) m.block(0xf3e3ae, x, 0.02, -5, 2.4, 0.012, 0.12);
  for (const z of [-1.3, -8.7]) m.block(0xe4dcc8, -34, 0.02, z, 400, 0.18, 0.22);
  for (const z of [-41, -93, -149, -210]) {
    m.block(0x565e66, -30, -0.02, z, 380, 0.06, 7.4);
    for (let x = -210; x < 150; x += 7) m.block(0xf3e3ae, x, 0.016, z, 2.6, 0.012, 0.12);
  }
  const lamp = (x: number, z: number) => {
    m.block(0x26363f, x, 1.9, z, 0.13, 3.8, 0.13);
    m.block(0x26363f, x, 0.2, z, 0.34, 0.4, 0.34);
    m.block(LAMP, x, 3.98, z, 0.42, 0.46, 0.42);
    m.block(0x26363f, x, 4.28, z, 0.62, 0.1, 0.62);
    lamps.push([x, 3.98, z]);
  };
  for (let x = -222; x <= 156; x += 14) lamp(x, 7.3);
  for (let x = -215; x <= 150; x += 21) lamp(x, -9.4);
  const tree = (x: number, z: number, h: number, i: number) => {
    const y = rise(x, z) - 0.1,
      hue = [0x4b8968, 0x5f9455, 0x78984e, 0x3f7c62][i % 4];
    m.block(0x6f4a3c, x, y + h * 0.24, z, 0.06 * h, h * 0.5, 0.06 * h);
    const at = (j: number, r: number, k: number): [number, number, number] => [
      x + Math.sin((j * Math.PI) / 3 + i) * r * (0.9 + 0.2 * sample(i, j % 6)),
      y + k,
      z + Math.cos((j * Math.PI) / 3 + i) * r * (0.9 + 0.2 * sample(i, j % 6)),
    ];
    for (let j = 0; j < 6; j++) {
      // The light comes from the left, in front by day.
      const c = tone(hue, 0.9 - 0.24 * Math.sin((j * Math.PI) / 3 + i + 0.5));
      m.face(tone(c, 0.7), [at(j, h * 0.33, h * 0.56), at(j + 1, h * 0.33, h * 0.56), at(0, 0, h * 0.3)]);
      m.face(c, [at(j, h * 0.33, h * 0.56), at(j + 1, h * 0.33, h * 0.56), at(j + 1, h * 0.21, h * 0.86), at(j, h * 0.21, h * 0.86)]);
      m.face(tone(c, 1.2), [at(j, h * 0.21, h * 0.86), at(j + 1, h * 0.21, h * 0.86), at(0, 0, h)]);
    }
  };
  for (let i = 0; i < 27; i++) tree(-218 + i * 14, 1.2, 4.6 + 1.6 * sample(seed, i + 900), i);
  for (let i = 0; i < 46; i++) {
    const a = sample(4, i) * Math.PI * 2,
      r = Math.sqrt(sample(9, i)),
      x = HILL.x + Math.cos(a) * r * HILL.wide * 0.86,
      z = HILL.z - 8 + Math.sin(a) * r * HILL.deep * 0.8;
    if (z < HILL.z + 2 || r > 0.8) tree(x, z, 6 + 5 * sample(21, i), i);
  }
  for (let i = 0; i < 90; i++)
    tree(-460 + 920 * sample(33, i), -268 - 60 * sample(34, i), 11 + 9 * sample(35, i), i);
  // The green head: a patch of ground that swells out of the flat.
  const n = 26,
    point = (i: number, j: number): [number, number, number] => {
      const x = HILL.x + (i / n - 0.5) * 2.1 * HILL.wide,
        z = HILL.z + (j / n - 0.5) * 2.1 * HILL.deep;
      const inside = 1 - ((x - HILL.x) / HILL.wide) ** 2 - ((z - HILL.z) / HILL.deep) ** 2;
      return [x, rise(x, z) - 0.35 - 3.4 * Math.max(0, Math.min(1, 0.12 - inside * 4)), z];
    };
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const a = point(i, j),
        b = point(i, j + 1),
        c = point(i + 1, j + 1),
        d = point(i + 1, j);
      const slope = (a[1] - d[1]) * 0.11 + (b[1] - a[1]) * 0.06;
      const low = Math.min(a[1], b[1], c[1], d[1]);
      if (Math.max(a[1], b[1], c[1], d[1]) < -3.2) continue;
      m.face(tone(low < -0.6 ? 0xb9a583 : 0x86a862, 0.95 - slope + 0.1 * sample(i, j)), [a, b, c, d]);
    }
  // Boats at their moorings.
  for (let i = 0; i < 13; i++) {
    const x = -205 + i * 29 + 9 * sample(seed, i + 40),
      z = QUAY + 7 + 16 * sample(seed, i + 41),
      s = 0.85 + 0.5 * sample(seed, i + 42);
    const hull = [0xe9e2d2, 0xb7452f, 0x2c5f76, 0xe3a63c, 0x3d6a57][i % 5],
      side = i % 2 ? 1 : -1;
    const p = (u: number, y: number, w: number): [number, number, number] => [x + side * u * s, SEA + y * s, z + w * s];
    const deck: [number, number][] = [[-3.4, 0.9], [1.6, 1.1], [4.4, 0], [1.6, -1.1], [-3.4, -0.9]];
    for (let j = 0; j < 5; j++) {
      const [a, b] = deck[j],
        [c, d] = deck[(j + 1) % 5];
      m.face(tone(hull, j < 2 ? 1 : 0.72), [p(a, 0.95, b), p(c, 0.95, d), p(c * 0.86, -0.1, d * 0.6), p(a * 0.86, -0.1, b * 0.6)]);
    }
    m.face(0xc59a66, deck.map(([a, b]) => p(a, 0.9, b)));
    m.block(0xf4efe2, x - side * 0.7 * s, SEA + 1.35 * s, z, 2.2 * s, 0.9 * s, 1.3 * s);
    m.block(0x3b4a55, x - side * 0.7 * s, SEA + 1.42 * s, z + 0.67 * s, 1.7 * s, 0.34 * s, 0.03);
    if (i % 3) {
      m.block(0xd8c7a6, x + side * 0.9 * s, SEA + 4.4 * s, z, 0.09, 7 * s, 0.09);
      m.block(0xe7dcc4, x - side * 0.9 * s, SEA + 1.95 * s, z, 3.5 * s, 0.22, 0.26);
    }
    if (night) {
      m.block(LAMP, x - side * 0.7 * s, SEA + 2.02 * s, z, 0.22, 0.26, 0.22);
      lamps.push([x - side * 0.7 * s, SEA + 2.02 * s, z]);
    }
  }
  return { parts: m, lamps };
}
