// vite-node preview.ts file.spz out.png at to [w h fov sh]
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { readSplats } from '../../src/experimental/splats/formats';
import { thinSplats } from '../../src/experimental/splats/cloud';
import { sky, film } from './light';
export async function preview(cloud: any, out: string, at: number[], to: number[], W = 1000, H = 680, fov = 50, sh = true) {
  const f = (H / 2) / Math.tan((fov * Math.PI) / 360), n = cloud.count, P = cloud.position, S = cloud.scale, R = cloud.rotation, C = cloud.color;
  const norm = (a: number[]) => { const l = Math.hypot(...a); return a.map((v) => v / l); }, cr = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const z = norm(at.map((v, i) => v - to[i])), x = norm(cr([0, 1, 0], z)), y = cr(z, x);
  const img = new Float32Array(W * H * 3), rest = new Float32Array(W * H).fill(1);
  const d = new Float32Array(n); for (let i = 0; i < n; i++) d[i] = Math.hypot(P[i * 3] - at[0], P[i * 3 + 1] - at[1], P[i * 3 + 2] - at[2]);
  const order = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => d[a] - d[b]); // front to back
  for (const i of order) {
    const p = [P[i * 3] - at[0], P[i * 3 + 1] - at[1], P[i * 3 + 2] - at[2]], vx = p[0] * x[0] + p[1] * x[1] + p[2] * x[2], vy = p[0] * y[0] + p[1] * y[1] + p[2] * y[2], vz = -(p[0] * z[0] + p[1] * z[1] + p[2] * z[2]);
    if (vz < 0.06 || Math.abs(vx) * f > vz * W * 0.62 || Math.abs(vy) * f > vz * H * 0.62) continue;
    const [q0, q1, q2, q3] = [R[i * 4], R[i * 4 + 1], R[i * 4 + 2], R[i * 4 + 3]], ax = [[1 - 2 * (q1 * q1 + q2 * q2), 2 * (q0 * q1 + q3 * q2), 2 * (q0 * q2 - q3 * q1)], [2 * (q0 * q1 - q3 * q2), 1 - 2 * (q0 * q0 + q2 * q2), 2 * (q1 * q2 + q3 * q0)], [2 * (q0 * q2 + q3 * q1), 2 * (q1 * q2 - q3 * q0), 1 - 2 * (q0 * q0 + q1 * q1)]];
    let a = 0.2, b = 0, c = 0.2;
    for (let k = 0; k < 3; k++) {
      const s = S[i * 3 + k], v = ax[k], ex = (v[0] * x[0] + v[1] * x[1] + v[2] * x[2]) * s, ey = (v[0] * y[0] + v[1] * y[1] + v[2] * y[2]) * s, ez = -(v[0] * z[0] + v[1] * z[1] + v[2] * z[2]) * s;
      const px = (f / vz) * (ex - (vx / vz) * ez), py = (f / vz) * (ey - (vy / vz) * ez); a += px * px; b += px * py; c += py * py;
    }
    const det0 = Math.max(1e-8, (a - 0.2) * (c - 0.2) - b * b), det = a * c - b * b, alpha = (C[i * 4 + 3] / 255) * Math.sqrt(Math.min(1, det0 / det)), ia = c / det, ib = -b / det, ic = a / det;
    if (alpha < 0.004) continue;
    const cx = W / 2 + (vx / vz) * f, cy = H / 2 - (vy / vz) * f, rx = Math.min(400, 2.83 * Math.sqrt(a)), ry = Math.min(400, 2.83 * Math.sqrt(c)), col = [C[i * 4] / 255, C[i * 4 + 1] / 255, C[i * 4 + 2] / 255];
    if (sh && cloud.degree) { const l = d[i], dx = p[0] / l, dy = p[1] / l, dz = p[2] / l; for (let k = 0; k < 3; k++) col[k] = Math.max(0, Math.min(1, col[k] + (0.4886 / 128) * (-dy * cloud.sh[i * 9 + k] + dz * cloud.sh[i * 9 + 3 + k] - dx * cloud.sh[i * 9 + 6 + k]))); }
    for (let Y = Math.max(0, Math.ceil(cy - ry)); Y <= Math.min(H - 1, cy + ry); Y++) for (let X = Math.max(0, Math.ceil(cx - rx)); X <= Math.min(W - 1, cx + rx); X++) {
      const j = Y * W + X; if (rest[j] < 0.004) continue;
      const u = X - cx, v = -(Y - cy), r = ia * u * u + 2 * ib * u * v + ic * v * v; if (r > 8) continue;
      const w = Math.max(0, Math.exp(-0.5 * r) - 0.0183) * 1.0187 * alpha * rest[j]; img[j * 3] += col[0] * w; img[j * 3 + 1] += col[1] * w; img[j * 3 + 2] += col[2] * w; rest[j] *= 1 - w / Math.max(1e-6, rest[j]);
    }
  }
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
    const j = Y * W + X, dir = norm([0, 1, 2].map((k) => x[k] * (X - W / 2) / f - y[k] * (Y - H / 2) / f - z[k])) as any, bg = film(sky(dir));
    for (let k = 0; k < 3; k++) raw[Y * (W * 3 + 1) + 1 + X * 3 + k] = Math.max(0, Math.min(255, Math.round((img[j * 3 + k] + bg[k] * rest[j]) * 255)));
  }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }), crc = (b: Buffer) => { let c = ~0 >>> 0; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const chunk = (t: string, data: Buffer) => { const o = Buffer.alloc(12 + data.length); o.writeUInt32BE(data.length); o.write(t, 4); data.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + data.length)), 8 + data.length); return o; };
  const h = Buffer.alloc(13); h.writeUInt32BE(W); h.writeUInt32BE(H, 4); h[8] = 8; h[9] = 2;
  writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
const [file, ...views] = process.argv.slice(2).filter((a) => a !== '--');
const b = readFileSync(file); let { cloud } = await readSplats(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer, file);
if (process.env.N) cloud = thinSplats(cloud, +process.env.N);
for (const v of views) { const [name, at, to, W, H, fov] = v.split('/'), t = Date.now(); await preview(cloud, `${process.env.S}/${name}.png`, at.split(',').map(Number), to.split(',').map(Number), +(W ?? 1000), +(H ?? 680), +(fov ?? 50), !process.env.NOSH); console.log(name, Date.now() - t); }
