/**
 * The planet's land, as one function of a place: how high it is there, which way it slopes, how warm and how wet it is.
 *
 * Everything is a sum of noise octaves in space (not on a map), each on a lattice of its own. What makes that work from
 * orbit down to the sand under one's feet is that a place is never handed over as one number: `latticeBases` splits it,
 * in doubles, into a whole lattice cell and the part within it for every octave, and the shader (`shapeNodes.ts`) adds
 * the short way from there. The two follow each other line by line: a change here is a change there.
 */

/** Metres: half of Earth. Gravity, air and clouds keep Earth's measures; the horizon and the way up are shorter. */
export const PLANET_RADIUS = 3_185_500;

/** Octaves of the relief: the first is the widest, each next one half as wide. */
export const OCTAVES = 22;
const WIDEST = 3_200_000;
/** The octaves that make the continents; the rest is relief. */
export const CONTINENT_OCTAVES = 5;
/** The coast is frayed by the octaves before this one. */
export const COAST_OCTAVES = 11;

/** Lattices besides the octaves, by name (metres). */
const OTHERS = {
  warpX: [1_500_000, 1_500_000, 1_500_000],
  warpY: [1_500_000, 1_500_000, 1_500_000],
  warpZ: [1_500_000, 1_500_000, 1_500_000],
  belts: [2_300_000, 2_300_000, 2_300_000],
  wet: [1_700_000, 1_700_000, 1_700_000],
  hilly: [420_000, 420_000, 420_000],
  isles: [900_000, 900_000, 900_000],
  dunes: [1100, 520, 700],
  dunelets: [190, 95, 130],
  cover: [9000, 9000, 9000],
  cities: [190_000, 190_000, 190_000],
  towns: [34_000, 34_000, 34_000],
  roads: [85_000, 85_000, 85_000],
  froth: [0.62, 0.62, 0.62],
  tide: [38, 38, 38],
  grain: [0.8, 0.8, 0.8],
  grit: [0.17, 0.17, 0.17],
  dust: [0.045, 0.045, 0.045],
} as const;
export type LatticeName = keyof typeof OTHERS;
const NAMES = Object.keys(OTHERS) as LatticeName[];
export const LATTICES = OCTAVES + NAMES.length;
export const latticeIndex = (name: LatticeName): number => OCTAVES + NAMES.indexOf(name);

/** One over the size of each lattice's cells, three numbers a lattice. */
export const FREQUENCY = new Float64Array(LATTICES * 3);
/** Where each lattice starts, so that no two of them share a corner. */
const OFFSET = new Float64Array(LATTICES * 3);
for (let i = 0; i < LATTICES; i++) {
  for (let c = 0; c < 3; c++) {
    FREQUENCY[i * 3 + c] = 1 / (i < OCTAVES ? WIDEST / 2 ** i : OTHERS[NAMES[i - OCTAVES]][c]);
    const s = Math.sin(i * 91.7 + c * 37.3 + 4.1) * 43758.5453;
    OFFSET[i * 3 + c] = (s - Math.floor(s)) * 61 + 0.137;
  }
}
/** Lattice cells repeat after this many. */
export const WRAP = 65536;

/**
 * For a place in metres from the planet's middle: the lattice cell (wrapped) and the part within it, for every lattice.
 * Four numbers a lattice, as the GPU's arrays want them.
 */
export function latticeBases(x: number, y: number, z: number, cells: Float32Array, parts: Float32Array): void {
  for (let i = 0; i < LATTICES; i++) {
    for (let c = 0; c < 3; c++) {
      const q = (c === 0 ? x : c === 1 ? y : z) * FREQUENCY[i * 3 + c] + OFFSET[i * 3 + c], cell = Math.floor(q);
      cells[i * 4 + c] = ((cell % WRAP) + WRAP) % WRAP;
      parts[i * 4 + c] = q - cell;
    }
  }
}

/** The numbers that shape the land; the shader reads the same ones. */
export const LAND = {
  warp: 330_000,
  /** Added to the continents: less is more sea. */
  sea: -0.1,
  gain: 0.58,
  /** Metres per unit of continent. */
  shelf: 1700,
  deep: 9000,
  mountain: 5200,
  hill: 1600,
  isle: 1900,
  plain: 200,
  /** How much steep ground sheds the finer relief. */
  shed: 1.6,
  /** Valleys are filled up to about this share of the relief, with a round edge this wide. */
  floor: -0.2,
  round: 0.09,
  dune: 62,
} as const;

/** Share of each octave in the relief: most of it in ridges 6 to 30 km apart, as in real ranges; below that it falls evenly. */
export const SHARE: readonly number[] = Array.from({ length: OCTAVES }, (_, o) => (o < CONTINENT_OCTAVES ? 0 : ([0.15, 0.19, 0.25, 0.27, 0.19, 0.105, 0.054, 0.028][o - CONTINENT_OCTAVES] ?? 0.028 * 0.5 ** (o - CONTINENT_OCTAVES - 7))));

let v = 0, dx = 0, dy = 0, dz = 0;

function mix32(x: number, y: number, z: number): number {
  let h = Math.imul(x & 0xffff, 0x8da6b343) ^ Math.imul(y & 0xffff, 0xd8163841) ^ Math.imul(z & 0xffff, 0xcb1ab31f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
}

/** Gradient noise, about -1 to 1, and its slope by lattice units, left in `v`, `dx`, `dy`, `dz`. */
function noise(qx: number, qy: number, qz: number): void {
  const ix = Math.floor(qx), iy = Math.floor(qy), iz = Math.floor(qz), fx = qx - ix, fy = qy - iy, fz = qz - iz;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10), uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const wx = 30 * fx * fx * (fx - 1) * (fx - 1), wy = 30 * fy * fy * (fy - 1) * (fy - 1), wz = 30 * fz * fz * (fz - 1) * (fz - 1);
  let val = 0, sx = 0, sy = 0, sz = 0;
  for (let i = 0; i < 8; i++) {
    const cx = i & 1, cy = (i >> 1) & 1, cz = i >> 2, h = mix32(ix + cx, iy + cy, iz + cz);
    const gx = (h & 1023) / 511.5 - 1, gy = ((h >>> 10) & 1023) / 511.5 - 1, gz = ((h >>> 20) & 1023) / 511.5 - 1;
    const d = gx * (fx - cx) + gy * (fy - cy) + gz * (fz - cz);
    const ax = cx ? ux : 1 - ux, ay = cy ? uy : 1 - uy, az = cz ? uz : 1 - uz, a = ax * ay * az;
    val += a * d;
    sx += a * gx + (cx ? wx : -wx) * ay * az * d;
    sy += a * gy + ax * (cy ? wy : -wy) * az * d;
    sz += a * gz + ax * ay * (cz ? wz : -wz) * d;
  }
  v = val * 1.5;
  dx = sx * 1.5;
  dy = sy * 1.5;
  dz = sz * 1.5;
}
function lattice(i: number, x: number, y: number, z: number): number {
  const k = i * 3;
  noise(x * FREQUENCY[k] + OFFSET[k], y * FREQUENCY[k + 1] + OFFSET[k + 1], z * FREQUENCY[k + 2] + OFFSET[k + 2]);
  dx *= FREQUENCY[k];
  dy *= FREQUENCY[k + 1];
  dz *= FREQUENCY[k + 2];
  return v;
}

const clamp = (x: number, lo = 0, hi = 1): number => (x < lo ? lo : x > hi ? hi : x);
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** What the land is like at a place. */
export interface Place {
  /** Metres above the sea; under water, how deep the ground lies (negative). */
  height: number;
  /** The way up the slope, metres a metre, in the planet's axes (it can lean out of the ground). */
  slope: [number, number, number];
  /** Continent: 0 at the coast, about 0.5 far inland, negative at sea. */
  inland: number;
  /** 0 flat land to 1 high mountains. */
  rugged: number;
  /** -1 to 1: gentle to hilly country. */
  hilly: number;
  /** Degrees Celsius at the ground. */
  warmth: number;
  /** 0 desert to 1 rain forest. */
  wet: number;
  /** 0 to 1: sand dunes. */
  dunes: number;
}
export const newPlace = (): Place => ({ height: 0, slope: [0, 0, 0], inland: 0, rugged: 0, hilly: 0, warmth: 0, wet: 0, dunes: 0 });

const W = NAMES.reduce((o, n) => Object.assign(o, { [n]: latticeIndex(n) }), {} as Record<LatticeName, number>);

/**
 * The land at a place given as a direction from the planet's middle (unit length). `finest` leaves out relief narrower
 * than that many metres, softly, as the drawn planet does far away.
 */
export function landAt(ux: number, uy: number, uz: number, finest = 0, out: Place = newPlace()): Place {
  const x = ux * PLANET_RADIUS, y = uy * PLANET_RADIUS, z = uz * PLANET_RADIUS;
  const wx = x + lattice(W.warpX, x, y, z) * LAND.warp, wy = y + lattice(W.warpY, x, y, z) * LAND.warp, wz = z + lattice(W.warpZ, x, y, z) * LAND.warp;
  let c = LAND.sea, a = 1;
  for (let o = 0; o < CONTINENT_OCTAVES; o++) {
    c += a * 0.55 * lattice(o, wx, wy, wz);
    a *= LAND.gain;
  }
  const belts = 1 - Math.abs(lattice(W.belts, wx, wy, wz)) * 2.2, hilly = lattice(W.hilly, x, y, z), isles = lattice(W.isles, x, y, z);
  const wetness = lattice(W.wet, wx, wy, wz);

  // Mountains stand in belts, and not right at the sea.
  const land = smooth(0.005, 0.07, c), rugged = smooth(0.3, 0.95, belts + hilly * 0.35) * smooth(-0.01, 0.1, c);
  const archipelago = smooth(0.08, 0.4, isles) * smooth(-0.36, -0.12, c) * (1 - land);
  const lat = Math.asin(clamp(uy, -1, 1)) * 57.2958, far = Math.abs(lat);
  // Wet at the equator, dry at 25 degrees, wet again at 50, dry at the poles.
  const bands = 0.5 + 0.42 * Math.cos(lat * 0.1257) - 0.25 * smooth(55, 80, far);
  const wet = clamp(bands + wetness * 0.75 - 0.12 * smooth(0.1, 0.45, c));
  const dunes = smooth(0.24, 0.1, wet) * (1 - smooth(0.02, 0.3, rugged)) * smooth(0.02, 0.05, c) * smooth(46, 34, far);

  // Some coasts are flat, some have their hills at the water.
  const bold = smooth(-0.1, 0.3, hilly), shore = Math.max(lerp(0.1, 0.8, bold), smooth(0.0, lerp(0.07, 0.02, bold), Math.abs(c)), archipelago);
  const hills = LAND.plain + (LAND.hill - LAND.plain) * smooth(-0.2, 0.45, hilly) * (1 - 0.7 * dunes);
  const tall = Math.max(lerp(hills, LAND.mountain, rugged) * shore * lerp(lerp(0.3, 1, bold), 1, land), archipelago * LAND.isle);
  const sharp = clamp(0.25 + rugged * 0.75 + archipelago * 0.4), rise = 0.1 + 0.3 * land;
  let gx = 0, gy = 0, gz = 0, cx = 0, cy = 0, cz = 0, sum = 0;
  for (let o = CONTINENT_OCTAVES; o < OCTAVES; o++) {
    const wide = WIDEST / 2 ** o;
    if (wide <= finest) break;
    const seen = finest > 0 ? smooth(finest, finest * 2, wide) : 1;
    lattice(o, x, y, z);
    // Rolling where it is gentle, ridged where it is rugged.
    const r = Math.sqrt(v * v + 0.004), ridge = 0.42 - r * 1.25, dr = (-1.25 * v) / r;
    const n = lerp(v, ridge, sharp), dn = lerp(1, dr, sharp);
    const k = (SHARE[o] * seen) / (1 + LAND.shed * (gx * gx + gy * gy + gz * gz));
    sum += k * n;
    const s = k * dn * tall;
    gx += s * dx;
    gy += s * dy;
    gz += s * dz;
    if (o < COAST_OCTAVES) {
      // The coastline is frayed down to a few kilometres, wherever the land is.
      a *= 1.06;
      const t = a * 0.55 * seen;
      c += t * v;
      cx += t * dx;
      cy += t * dy;
      cz += t * dz;
      a *= LAND.gain;
    }
  }
  // Broad floors in the valleys, where the land is high enough to have any.
  const fill = Math.exp((sum - LAND.floor) / LAND.round), soft = rugged * land, keep = 1 - soft / (1 + fill);
  sum = lerp(sum, LAND.floor + LAND.round * Math.log(1 + fill), soft);
  gx *= keep;
  gy *= keep;
  gz *= keep;
  // From the shelf down to the deep sea, and from the coast up to the plateaus.
  const up = c > 0, steep = up ? LAND.shelf * (0.5 + 1.0 * c) : (LAND.shelf * 0.4 - 2 * LAND.deep * Math.max(c, -0.6)) * (1 - 0.8 * archipelago);
  let h = up ? LAND.shelf * c * (0.5 + 0.5 * c) : (LAND.shelf * 0.4 * c - LAND.deep * Math.min(0.6, -c) * Math.min(0.6, -c)) * (1 - 0.8 * archipelago);
  h += (sum + rise * smooth(0, 0.05, c)) * tall + rugged * 0.1 * LAND.mountain + archipelago * 0.02 * LAND.mountain;
  gx += cx * steep;
  gy += cy * steep;
  gz += cz * steep;

  if (dunes > 0 && finest < 700) {
    const seen = dunes * smooth(700, 350, finest) * LAND.dune;
    lattice(W.dunes, x, y, z);
    let r = Math.sqrt(v * v + 0.0008), k = 1 - r * 1.6;
    h += seen * k * Math.abs(k);
    let s = (seen * 2 * Math.abs(k) * -1.6 * v) / r;
    gx += s * dx;
    gy += s * dy;
    gz += s * dz;
    if (finest < 200) {
      // Smaller ones ride on them.
      const small = dunes * smooth(200, 100, finest) * LAND.dune * 0.13;
      lattice(W.dunelets, x, y, z);
      r = Math.sqrt(v * v + 0.0008);
      k = 1 - r * 1.6;
      h += small * k;
      s = (small * -1.6 * v) / r;
      gx += s * dx;
      gy += s * dy;
      gz += s * dz;
    }
  }

  // Beaches: near the water's edge the ground runs flat.
  const e = Math.min(Math.abs(h) / 14, 1), flat = 0.14 + 0.86 * e * e * (3 - 2 * e), run = 0.14 + 0.86 * e * e * (9 - 8 * e);
  out.height = h * flat;
  out.slope[0] = gx * run;
  out.slope[1] = gy * run;
  out.slope[2] = gz * run;
  out.inland = c;
  out.rugged = rugged;
  out.hilly = hilly;
  out.warmth = 29 - 46 * Math.pow(far / 90, 1.7) - 0.0062 * Math.max(0, out.height) + hilly * 3 + wetness * 3;
  out.wet = wet;
  out.dunes = dunes;
  return out;
}

/** The height alone, metres above the sea. */
const spare = newPlace();
export const heightAt = (ux: number, uy: number, uz: number, finest = 0): number => landAt(ux, uy, uz, finest, spare).height;
