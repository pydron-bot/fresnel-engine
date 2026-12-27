import { SeededRandom } from '../../core/random';

/** A mesh with a groom on it, as plain arrays. Lengths are metres in the mesh's own space. */
export interface GroomedMesh {
  position: ArrayLike<number>;
  normal: ArrayLike<number>;
  index: ArrayLike<number>;
  /** For each point: which way the fur lies on the surface (its length, 0 to 1, says how flat), and how long it is. */
  comb: ArrayLike<number>;
  /** For each point: light tone, dark tone, how thick it stands, how much light reaches the spot; 0 to 1. */
  tone: ArrayLike<number>;
  skinIndex?: ArrayLike<number>;
  skinWeight?: ArrayLike<number>;
}

/** Where strands grow, packed for the GPU: 48 bytes each. In random order, so that any first part of them covers all. */
export interface FurRoots {
  count: number;
  /** x, y, z, and a random number. */
  place: Float32Array;
  /** normal + random, comb + random, way to the middle of its tuft (of `reach`) + the tuft's random; -1 to 1. */
  lie: Int8Array;
  /** light, dark, light that reaches it, length (of `longest`); four bone weights; 0 to 1. */
  tone: Uint8Array;
  /** The three points of its triangle, and how much the last two count (8 bits each). */
  corner: Uint16Array;
  bones: Uint8Array;
  longest: number;
  reach: number;
  /** Square metres of the skin. */
  area: number;
}

/** Fur this long gets the average number of strands; shorter fur gets more, because each covers less. */
const USUAL = 0.035;

/**
 * Spreads `count` strands over a mesh: evenly by area, closer where the fur is short, none where it is bare. Every strand
 * belongs to a tuft of about `tuft` strands and knows the way to its middle.
 */
export function growRoots(mesh: GroomedMesh, count: number, { seed = 1, tuft = 14 } = {}): FurRoots {
  const { position: p, normal, index, comb, tone, skinIndex, skinWeight } = mesh, points = p.length / 3, faces = index.length / 3;
  if (!Number.isInteger(count) || count < 0) throw RangeError('count: a whole number');
  if (points > 65_535) throw RangeError(`${points} points: at most 65535`);
  let longest = 0;
  for (let i = 0; i < points; i++) longest = Math.max(longest, comb[i * 4 + 3]);
  if (!(longest > 0)) throw RangeError('the groom has no fur: every length is 0');
  // How many strands each triangle should get.
  const until = new Float64Array(faces);
  let sum = 0, area = 0;
  for (let f = 0; f < faces; f++) {
    const a = index[f * 3], b = index[f * 3 + 1], c = index[f * 3 + 2];
    const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2], vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
    const size = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2, long = (comb[a * 4 + 3] + comb[b * 4 + 3] + comb[c * 4 + 3]) / 3, thick = (tone[a * 4 + 2] + tone[b * 4 + 2] + tone[c * 4 + 2]) / 3;
    area += size;
    until[f] = sum += long <= 0 ? 0 : size * thick * Math.min(5, Math.pow(USUAL / long, 0.8));
  }
  const n = sum > 0 ? count : 0, random = new SeededRandom(seed);
  const roots: FurRoots = { count: n, place: new Float32Array(n * 4), lie: new Int8Array(n * 12), tone: new Uint8Array(n * 8), corner: new Uint16Array(n * 4), bones: new Uint8Array(n * 4), longest, reach: 0, area };
  if (!n) return roots;
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  for (let i = n - 1; i > 0; i--) { const j = random.int(i + 1), t = order[i]; order[i] = order[j]; order[j] = t; }
  // The bones of a triangle's three points, at most twelve, and what each counts for the strand.
  const names = new Int32Array(12), shares = new Float64Array(12), snorm = (v: number): number => Math.round(Math.min(1, Math.max(-1, v)) * 127), unorm = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 255);
  let f = 0;
  for (let i = 0; i < n; i++) {
    // One in each equal share of the area, so that they neither crowd nor leave holes.
    const at = ((i + random.next()) / n) * sum, o = order[i];
    while (f < faces - 1 && until[f] <= at) f++;
    const a = index[f * 3], b = index[f * 3 + 1], c = index[f * 3 + 2];
    let u = random.next(), v = random.next();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const w = 1 - u - v, blend = (from: ArrayLike<number>, size: number, k: number): number => from[a * size + k] * w + from[b * size + k] * u + from[c * size + k] * v;
    for (let k = 0; k < 3; k++) roots.place[o * 4 + k] = blend(p, 3, k);
    roots.place[o * 4 + 3] = random.next();
    const nx = blend(normal, 3, 0), ny = blend(normal, 3, 1), nz = blend(normal, 3, 2), l = Math.hypot(nx, ny, nz) || 1;
    roots.lie.set([snorm(nx / l), snorm(ny / l), snorm(nz / l), snorm(random.next() * 2 - 1), snorm(blend(comb, 4, 0)), snorm(blend(comb, 4, 1)), snorm(blend(comb, 4, 2)), snorm(random.next() * 2 - 1)], o * 12);
    roots.tone.set([unorm(blend(tone, 4, 0)), unorm(blend(tone, 4, 1)), unorm(blend(tone, 4, 3)), Math.max(1, unorm(blend(comb, 4, 3) / longest))], o * 8);
    roots.corner.set([a, b, c, Math.round(u * 255) | (Math.round(v * 255) << 8)], o * 4);
    if (skinIndex && skinWeight) {
      let known = 0, all = 0;
      for (let j = 0; j < 12; j++) {
        const q = j < 4 ? a : j < 8 ? b : c, s = skinWeight[q * 4 + (j & 3)] * (j < 4 ? w : j < 8 ? u : v);
        if (!(s > 0)) continue;
        const name = skinIndex[q * 4 + (j & 3)];
        let k = 0;
        while (k < known && names[k] !== name) k++;
        if (k === known) { names[known] = name; shares[known++] = 0; }
        shares[k] += s;
      }
      // The four that count most, first.
      const four = Math.min(4, known);
      for (let k = 0; k < four; k++) {
        let best = k;
        for (let j = k + 1; j < known; j++) if (shares[j] > shares[best]) best = j;
        const name = names[best], s = shares[best];
        names[best] = names[k]; shares[best] = shares[k];
        names[k] = name; all += shares[k] = s;
      }
      for (let k = 0; k < four; k++) { roots.bones[o * 4 + k] = names[k]; roots.tone[o * 8 + 4 + k] = unorm(shares[k] / all); }
    } else roots.tone[o * 8 + 4] = 255;
  }
  tufts(roots, Math.max(1, Math.round(n / tuft)));
  return roots;
}

/** The first `middles` strands are the middles of tufts; every strand goes to the nearest on its own side of the skin. */
function tufts(r: FurRoots, middles: number): void {
  // About the distance between two middles, were they even.
  const cell = Math.sqrt(r.area / middles) * 1.15, grid = new Map<number, number[]>(), at = (v: number): number => Math.floor(v / cell) + 512;
  const key = (x: number, y: number, z: number): number => x + 1024 * (y + 1024 * z);
  for (let m = 0; m < middles; m++) {
    const k = key(at(r.place[m * 4]), at(r.place[m * 4 + 1]), at(r.place[m * 4 + 2])), list = grid.get(k);
    if (list) list.push(m);
    else grid.set(k, [m]);
  }
  r.reach = cell * 1.6;
  for (let i = 0; i < r.count; i++) {
    const x = r.place[i * 4], y = r.place[i * 4 + 1], z = r.place[i * 4 + 2], cx = at(x), cy = at(y), cz = at(z);
    let best = -1, far = r.reach * r.reach;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) for (const m of grid.get(key(cx + a, cy + b, cz + c)) ?? []) {
      if (r.lie[m * 12] * r.lie[i * 12] + r.lie[m * 12 + 1] * r.lie[i * 12 + 1] + r.lie[m * 12 + 2] * r.lie[i * 12 + 2] < 127 * 127 * 0.35) continue;
      const d = (r.place[m * 4] - x) ** 2 + (r.place[m * 4 + 1] - y) ** 2 + (r.place[m * 4 + 2] - z) ** 2;
      if (d < far) { far = d; best = m; }
    }
    if (best < 0) best = i;
    for (let k = 0; k < 3; k++) r.lie[i * 12 + 8 + k] = Math.round(((r.place[best * 4 + k] - r.place[i * 4 + k]) / r.reach) * 127);
    r.lie[i * 12 + 11] = Math.round(((Math.imul(best + 1, 0x9e3779b1) >>> 8) & 0xffff) / 65535 * 254 - 127);
  }
}
