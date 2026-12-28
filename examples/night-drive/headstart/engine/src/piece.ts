/** Simple pieces of land and road, 256 m each, ±350 m wide: what a worker works out. Positions from the piece's middle. */
import { pose, type Road } from './road';
export const PIECE = 256;
const COARSE = [-350, -200, -110, -60, -33, -22, -9, -4, 0, 4, 9, 22, 33, 60, 110, 200, 350];
const between = (a: number[]) => a.flatMap((v, i) => (i ? [(a[i - 1] + v) / 2, v] : [v]));
const MID = between(COARSE), FINE = [...MID, -150, -90, -75, -45, -36, -30, -18, -14, 14, 18, 30, 36, 45, 75, 90, 150].filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
export const LEVELS = [
  { across: FINE, rows: 64, trees: 1400, to: 300 }, { across: MID, rows: 32, trees: 1400, to: 900 }, { across: COARSE, rows: 16, trees: 450, to: 4000 },
].map((l) => ({ ...l, vertices: l.across.length * (l.rows + 1), triangles: (l.across.length - 1) * l.rows * 2, bytes: l.across.length * (l.rows + 1) * 20 + l.trees * 16 + 16 }));
function hash(i: number, j: number) { let n = Math.imul(i, 1597334677) ^ Math.imul(j, 3812015801 | 0); n = Math.imul(n ^ (n >>> 16), 2246822507 | 0); return ((n ^ (n >>> 13)) >>> 0) / 4294967296; }
function noise(x: number, z: number) { const i = Math.floor(x), j = Math.floor(z); let u = x - i, v = z - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); return (1 - v) * ((1 - u) * hash(i, j) + u * hash(i + 1, j)) + v * ((1 - u) * hash(i, j + 1) + u * hash(i + 1, j + 1)); }
function land(x: number, z: number) { let a = 0, w = 0.5, f = 1 / 420; for (let o = 0; o < 5; o++) { a += w * noise(x * f, z * f); w *= 0.5; f *= 2.07; } return 165 + a * 80; }
const smooth = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const P = new Float64Array(4), O = new Float64Array(4);
export function height(road: Road, s: number, d: number): number {
  pose(road, s, P); const side = Math.abs(d), c = Math.cos(P[3]), n = Math.sin(P[3]);
  const bed = P[1] + (side < 9 ? -0.9 * (1 - side / 9) : side < 22 ? -0.02 * (side - 9) : -0.26 - 0.25 * Math.min(8, side - 22));
  if (side <= 33) return bed;
  return bed + (land(P[0] + c * d, P[2] - n * d) - bed) * smooth((side - 33) / 70);
}
const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
/** Header: 4 uint32 (trees). Then vertices (x y z f32, normal snorm8x4, colour unorm8x4), then trees (x y z f32, 4 bytes). */
export function buildPiece(road: Road, piece: number, level: number, out: ArrayBuffer): void {
  const l = LEVELS[level], w = l.across.length, s0 = piece * PIECE, f32 = new Float32Array(out), u8 = new Uint8Array(out), i8 = new Int8Array(out);
  pose(road, s0 + PIECE / 2, O); const ox = O[0], oy = O[1], oz = O[2]; let v = 4;
  const heights = new Float64Array(w);
  for (let j = 0; j <= l.rows; j++) {
    const s = Math.min(road.x.length * 10 - 10.001, s0 + (j / l.rows) * PIECE), end = j === 0 || j === l.rows;
    for (let i = 0; i < w; i++) heights[i] = height(road, s, l.across[i]);
    // Where two pieces meet every level draws the coarsest one's line: no cracks, and nobody asks who the neighbour is.
    if (end && level < 2) for (let i = 0; i < w; i++) { const d = l.across[i]; let k = 1; while (COARSE[k] < d) k++; const a = COARSE[k - 1], b = COARSE[k]; if (d === a || d === b) continue; const ha = height(road, s, a), hb = height(road, s, b); heights[i] = ha + ((hb - ha) * (d - a)) / (b - a); }
    pose(road, s, P); const px = P[0], pz = P[2], c = Math.cos(P[3]), n = Math.sin(P[3]);
    for (let i = 0; i < w; i++) {
      const d = l.across[i], y = heights[i], i0 = Math.max(0, i - 1), i1 = Math.min(w - 1, i + 1), slope = (heights[i1] - heights[i0]) / (l.across[i1] - l.across[i0]);
      const along = (height(road, s + 4, d) - height(road, s - 4, d)) / 8, k = 1 / Math.sqrt(1 + slope * slope + along * along);
      f32[v] = px + c * d - ox; f32[v + 1] = y - oy; f32[v + 2] = pz - n * d - oz;
      const b = (v + 3) * 4; i8[b] = Math.round((-slope * c - along * n) * k * 127); i8[b + 1] = Math.round(k * 127); i8[b + 2] = Math.round((slope * n - along * c) * k * 127);
      const paved = Math.abs(d) >= 9 && Math.abs(d) <= 22, t = hash(i * 7 + piece, j); u8[b + 4] = byte(paved ? 0.12 : 0.09 + 0.05 * t); u8[b + 5] = byte(paved ? 0.12 : 0.13 + 0.05 * t); u8[b + 6] = byte(paved ? 0.13 : 0.05); u8[b + 7] = paved ? 255 : 0;
      v += 5;
    }
  }
  let trees = 0; const share = l.trees / 1400;
  for (let q = 0; q < 2400 && trees < l.trees; q++) {
    if (level === 2 && hash(q, piece + 9) > share) continue;
    const s = s0 + hash(q, piece) * PIECE, side = hash(q + 5000, piece) < 0.5 ? -1 : 1, d = side * (40 + 300 * hash(q + 9000, piece) ** 1.6);
    if (noise(s / 90, d / 70 + piece * 0) < 0.3) continue;
    const y = height(road, s, d); f32[v] = P[0] + Math.cos(P[3]) * d - ox; f32[v + 1] = y - oy; f32[v + 2] = P[2] - Math.sin(P[3]) * d - oz;
    const b = (v + 3) * 4; u8[b] = q & 3; u8[b + 1] = 128 + ((q * 37) & 127); u8[b + 2] = (q * 91) & 255; u8[b + 3] = (q * 53) & 255; v += 4; trees++;
  }
  new Uint32Array(out, 0, 1)[0] = trees;
}
