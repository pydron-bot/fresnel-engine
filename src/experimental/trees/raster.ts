import type { BufferGeometry } from 'three/webgpu';
import type { treeMaps } from './grove';

// Orthographic depth and alpha test shared by the bake and the eight-view outline measurement.
export function raster(
  n: number,
  g: BufferGeometry,
  angle: number,
  extent: number,
  mid: number,
  maps: ReturnType<ReturnType<typeof treeMaps>['get']>,
  pitch = 0,
) {
  const { position, uv, aFoliage: leaf, color } = g.attributes,
    index = g.index!.array;
  const size = position.count,
    x = new Float32Array(size),
    y = new Float32Array(size),
    z = new Float32Array(size);
  const depth = new Float32Array(n * n).fill(-Infinity),
    rgb = new Uint8ClampedArray(n * n * 3);
  const surface = new Uint8ClampedArray(n * n * 4),
    normal = g.attributes.normal;
  const cp = Math.cos(pitch),
    sp = Math.sin(pitch),
    c = Math.cos(angle),
    s = Math.sin(angle);
  for (let i = 0; i < size; i++) {
    x[i] = n * (0.5 + (position.getX(i) * c - position.getZ(i) * s) / extent);
    const height = position.getY(i) - mid,
      forward = position.getX(i) * s + position.getZ(i) * c;
    y[i] = n * (0.5 + (cp * height - sp * forward) / extent);
    z[i] = sp * height + cp * forward;
  }
  for (let j = 0; j < index.length; j += 3) {
    const a = index[j],
      b = index[j + 1],
      d = index[j + 2];
    const bx = x[b] - x[a],
      by = y[b] - y[a],
      dx = x[d] - x[a],
      dy = y[d] - y[a],
      det = bx * dy - by * dx;
    if (Math.abs(det) < 1e-6) continue;
    const tex = (leaf.getX(a) ? maps.leaves : maps.wood).image;
    const hiX = Math.min(n - 1, Math.floor(Math.max(x[a], x[b], x[d]))),
      hiY = Math.min(n - 1, Math.floor(Math.max(y[a], y[b], y[d])));
    const loX = Math.max(0, Math.floor(Math.min(x[a], x[b], x[d]))),
      loY = Math.max(0, Math.floor(Math.min(y[a], y[b], y[d])));
    for (let py = loY; py <= hiY; py++)
      for (let px = loX; px <= hiX; px++) {
        const u = px + 0.5 - x[a],
          v = py + 0.5 - y[a];
        const B = (u * dy - v * dx) / det,
          D = (v * bx - u * by) / det,
          A = 1 - B - D;
        if (A < 0 || B < 0 || D < 0) continue;
        const p = py * n + px,
          h = A * z[a] + B * z[b] + D * z[d];
        if (depth[p] >= h) continue;
        const tx = Math.floor(tex.width * (A * uv.getX(a) + B * uv.getX(b) + D * uv.getX(d))) % tex.width;
        const ty = Math.floor(tex.height * (A * uv.getY(a) + B * uv.getY(b) + D * uv.getY(d))) % tex.height;
        const offset = 4 * (ty * tex.width + tx);
        if (tex.data![offset + 3] < 97) continue;
        depth[p] = h;
        const nx = A * normal.getX(a) + B * normal.getX(b) + D * normal.getX(d);
        const ny = A * normal.getY(a) + B * normal.getY(b) + D * normal.getY(d);
        const nz = A * normal.getZ(a) + B * normal.getZ(b) + D * normal.getZ(d);
        const forward = nx * s + nz * c;
        surface[p * 4] = 128 + 127 * (nx * c - nz * s);
        surface[p * 4 + 1] = 128 + 127 * (cp * ny - sp * forward);
        surface[p * 4 + 2] = 128 + 127 * Math.abs(sp * ny + cp * forward);
        surface[p * 4 + 3] = leaf.getX(a) * 255;
        for (let k = 0; k < 3; k++)
          rgb[p * 3 + k] =
            tex.data![offset + k] *
            Math.sqrt(A * color.array[3 * a + k] + B * color.array[3 * b + k] + D * color.array[3 * d + k]);
      }
  }
  return { depth, rgb, surface };
}
