/**
 * Which splats lie in a closed surface. Their middles are drawn as depths before the picture, so that nothing is painted
 * behind walls and floors: in a scan that is most of the work, since all of it is drawn from the back.
 */
import type { SplatCloud } from './cloud';

export interface SolidOptions {
  /** Side of the blocks in which layers are counted, in the cloud's own measure. Default: a few splats wide. */
  cell?: number;
  /** How opaque a surface must be, as an exponent: 4 lets a fiftieth through. */
  thick?: number;
  /** Most of them; the largest are kept. */
  most?: number;
}

/** Three times the side of a square as large as the usual splat. */
function usualCell({ count, scale: s }: SplatCloud): number {
  const sizes: number[] = [], step = Math.max(1, Math.floor(count / 5000));
  for (let i = 0; i < count; i += step) sizes.push(Math.sqrt(Math.max(s[i * 3] * s[i * 3 + 1], s[i * 3 + 1] * s[i * 3 + 2], s[i * 3] * s[i * 3 + 2]) * Math.PI * 2));
  return 3 * (sizes.sort((a, b) => a - b)[sizes.length >> 1] ?? 0);
}

/** One more number stirred into a key. Merely adding up the three would give mirrored places the same one. */
function mixed(key: number, v: number): number {
  let h = Math.imul(key ^ v, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return h ^ (h >>> 16);
}

/** Numbers of the splats that are part of something nothing shines through. Those that move in the wind never are. */
export function solidSplats(cloud: SplatCloud, { cell = usualCell(cloud), thick = 4, most = Math.ceil(cloud.count * 0.3) }: SolidOptions = {}): Uint32Array {
  if (!(cell > 0)) return new Uint32Array(0);
  const n = cloud.count, { position: p, scale: s, rotation: r, color: c } = cloud, bits = Math.max(12, Math.min(21, Math.ceil(Math.log2(n + 1)) + 1)), slots = 1 << bits, mask = slots - 1;
  // A table of blocks by a mixed key.
  const owner = new Int32Array(slots).fill(-1), layers = new Float32Array(slots * 3), slot = new Int32Array(n), side = new Uint8Array(n), area = new Float32Array(n);
  const find = (x: number, y: number, z: number, add: boolean): number => {
    const key = mixed(mixed(mixed(0x2f6e2b1, x), y), z), own = key & 0x7fffffff;
    let at = (Math.imul(key, 0x9e3779b1) >>> (32 - bits)) & mask;
    for (let k = 0; k < 24; k++, at = (at + 1) & mask) {
      if (owner[at] === own) return at;
      if (owner[at] < 0) {
        if (!add) return -1;
        owner[at] = own;
        return at;
      }
    }
    return -1;
  };
  for (let i = 0; i < n; i++) {
    slot[i] = -1;
    const a = s[i * 3], b = s[i * 3 + 1], d = s[i * 3 + 2], thin = a <= b && a <= d ? 0 : b <= d ? 1 : 2, face = Math.max(a * b, b * d, a * d) * Math.PI * 2, alpha = c[i * 4 + 3] / 255;
    if (cloud.sway?.[i] || !(face > 0) || alpha < 0.1) continue;
    // The way its flat side looks.
    const x = r[i * 4], y = r[i * 4 + 1], z = r[i * 4 + 2], w = r[i * 4 + 3];
    const nx = thin === 0 ? 1 - 2 * (y * y + z * z) : thin === 1 ? 2 * (x * y - w * z) : 2 * (x * z + w * y), ny = thin === 0 ? 2 * (x * y + w * z) : thin === 1 ? 1 - 2 * (x * x + z * z) : 2 * (y * z - w * x), nz = thin === 0 ? 2 * (x * z - w * y) : thin === 1 ? 2 * (y * z + w * x) : 1 - 2 * (x * x + y * y);
    const at = find(Math.floor(p[i * 3] / cell), Math.floor(p[i * 3 + 1] / cell), Math.floor(p[i * 3 + 2] / cell), true);
    if (at < 0) continue;
    const X = Math.abs(nx), Y = Math.abs(ny), Z = Math.abs(nz), dark = -Math.log(1 - Math.min(0.98, alpha)) * Math.min(1, face / (cell * cell)) * 0.6;
    layers[at * 3] += dark * X;
    layers[at * 3 + 1] += dark * Y;
    layers[at * 3 + 2] += dark * Z;
    slot[i] = at;
    side[i] = X >= Y && X >= Z ? 0 : Y >= Z ? 1 : 2;
    area[i] = alpha > 0.9 ? face : 0;
  }
  // At its rim a surface is thin, whatever its block says as a whole: it must go on for a block to all four sides.
  const goesOn = (i: number): boolean => {
    const o = side[i], u = (o + 1) % 3, v = (o + 2) % 3, at = [0, 0, 0];
    for (let k = 0; k < 4; k++) {
      let there = 0;
      // It may slant: one block further in or out will do.
      for (let deep = -1; deep <= 1; deep++) {
        at[o] = Math.floor(p[i * 3 + o] / cell) + deep;
        at[u] = Math.floor(p[i * 3 + u] / cell + (k === 0 ? 1 : k === 1 ? -1 : 0));
        at[v] = Math.floor(p[i * 3 + v] / cell + (k === 2 ? 1 : k === 3 ? -1 : 0));
        const s = find(at[0], at[1], at[2], false);
        if (s >= 0) there += layers[s * 3 + o];
      }
      if (there < thick) return false;
    }
    return true;
  };
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (area[i] > 0 && slot[i] >= 0 && layers[slot[i] * 3 + side[i]] >= thick && goesOn(i)) out.push(i);
  if (out.length > most) {
    // The largest; of those just as large as the last one an even part from all over the place.
    const sorted = Float32Array.from(out, (i) => area[i]).sort(), least = sorted[sorted.length - most], larger = out.filter((i) => area[i] > least).length, share = (most - larger) / out.filter((i) => area[i] === least).length;
    let owed = 1e-6;
    return Uint32Array.from(out.filter((i) => {
      if (area[i] !== least) return area[i] > least;
      owed += share;
      if (owed < 1) return false;
      owed--;
      return true;
    }));
  }
  return Uint32Array.from(out);
}
