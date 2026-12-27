/**
 * What of the painted place anybody can see: from many spots all over the garden, everything is drawn from the front
 * backwards, and each soft spot keeps the largest part of a picture it ever fills. What fills nothing is left out.
 */
import { SPOT, type Painter } from './painter';
import { cross3, unit, type V3 } from './noise';

const SIZE = 224;
const FACES: [V3, V3][] = [[[1, 0, 0], [0, 1, 0]], [[-1, 0, 0], [0, 1, 0]], [[0, 0, 1], [0, 1, 0]], [[0, 0, -1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1]], [[0, -1, 0], [0, 0, 1]]];

/** For each spot of the painter, the pixels of a picture `SIZE` high and 90° wide that it fills at best. */
export function seen(m: Painter, eyes: V3[]): Float32Array {
  const n = m.count, s = m.spots.data, best = new Float32Array(n), now = new Float32Array(n), far = new Float32Array(n), left = new Float32Array(SIZE * SIZE), f = SIZE / 2;
  for (const eye of eyes) {
    for (let i = 0; i < n; i++) far[i] = Math.hypot(s[i * SPOT] - eye[0], s[i * SPOT + 1] - eye[1], s[i * SPOT + 2] - eye[2]);
    const order = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => far[a] - far[b]);
    now.fill(0);
    for (const [ahead, up] of FACES) {
      left.fill(1);
      const z = unit(ahead).map((v) => -v) as V3, x = unit(cross3(up, z)), y = cross3(z, x);
      for (const i of order) {
        const o = i * SPOT, p: V3 = [s[o] - eye[0], s[o + 1] - eye[1], s[o + 2] - eye[2]], vz = -(p[0] * z[0] + p[1] * z[1] + p[2] * z[2]);
        if (vz < 0.15) continue;
        const vx = p[0] * x[0] + p[1] * x[1] + p[2] * x[2], vy = p[0] * y[0] + p[1] * y[1] + p[2] * y[2];
        if (Math.abs(vx) > vz * 1.05 || Math.abs(vy) > vz * 1.05) continue;
        const nn: V3 = [s[o + 3], s[o + 4], s[o + 5]], t: V3 = [s[o + 6], s[o + 7], s[o + 8]], b = cross3(nn, t);
        let a = 0.2, c = 0.2, e = 0;
        for (const [way, wide] of [[t, s[o + 9]], [b, s[o + 10]], [nn, s[o + 11]]] as [V3, number][]) {
          const ex = (way[0] * x[0] + way[1] * x[1] + way[2] * x[2]) * wide, ey = (way[0] * y[0] + way[1] * y[1] + way[2] * y[2]) * wide, ez = -(way[0] * z[0] + way[1] * z[1] + way[2] * z[2]) * wide, X = (f / vz) * (ex - (vx / vz) * ez), Y = (f / vz) * (ey - (vy / vz) * ez);
          a += X * X;
          c += Y * Y;
          e += X * Y;
        }
        const det = a * c - e * e, alpha = s[o + 20] * Math.sqrt(Math.max(0, Math.min(1, ((a - 0.2) * (c - 0.2) - e * e) / det))), cx = f + (vx / vz) * f, cy = f - (vy / vz) * f, rx = Math.min(200, 2 * Math.sqrt(a)), ry = Math.min(200, 2 * Math.sqrt(c));
        for (let Y = Math.max(0, Math.ceil(cy - ry)); Y <= Math.min(SIZE - 1, cy + ry); Y++) for (let X = Math.max(0, Math.ceil(cx - rx)); X <= Math.min(SIZE - 1, cx + rx); X++) {
          const j = Y * SIZE + X;
          if (left[j] < 0.03) continue;
          const u = X - cx, v = cy - Y, r = (c * u * u - 2 * e * u * v + a * v * v) / det;
          if (r > 4) continue;
          const w = Math.exp(-0.5 * r) * alpha;
          now[i] += w * left[j];
          left[j] *= 1 - w;
        }
      }
    }
    for (let i = 0; i < n; i++) if (now[i] > best[i]) best[i] = now[i];
  }
  return best;
}
