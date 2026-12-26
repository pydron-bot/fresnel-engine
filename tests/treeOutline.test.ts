import { it, expect, afterAll, describe } from 'vitest';
import type { BufferGeometry } from 'three/webgpu';
import { DesignedTree } from '../src/experimental/trees/grow';
import { treeMaps } from '../src/experimental/trees/grove';

// Orthographic software raster. Sample alpha-tested textures, vertex shade and
// frontmost depth. Share one window across all three levels, no per-LOD fitting.
const n = 56;
function project(
  g: BufferGeometry,
  angle: number,
  extent: number,
  mid: number,
  maps: ReturnType<ReturnType<typeof treeMaps>['get']>,
) {
  const { position, uv, aFoliage: leaf, color } = g.attributes,
    index = g.index!.array;
  const size = position.count,
    x = new Float32Array(size),
    y = new Float32Array(size),
    z = new Float32Array(size);
  const depth = new Float32Array(n * n).fill(-Infinity),
    rgb = new Uint8ClampedArray(n * n * 3);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  for (let i = 0; i < size; i++) {
    x[i] = n * (0.5 + (position.getX(i) * c - position.getZ(i) * s) / extent);
    y[i] = n * (0.5 + (position.getY(i) - mid) / extent);
    z[i] = position.getX(i) * s + position.getZ(i) * c;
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
        for (let k = 0; k < 3; k++)
          rgb[p * 3 + k] =
            tex.data![offset + k] *
            Math.sqrt(A * color.array[3 * a + k] + B * color.array[3 * b + k] + D * color.array[3 * d + k]);
      }
  }
  const mean = [0, 0, 0],
    mask = new Uint8Array(n * n);
  let hits = 0;
  for (let i = 0; i < depth.length; i++)
    if (depth[i] > -Infinity) {
      hits++;
      for (let k = 0; k < 3; k++) mean[k] += rgb[3 * i + k];
    }
  // Close subpixel gaps in isolated twigs. Trace the left and right limits of each scanline.
  for (let row = 0; row < n; row++) {
    let left = n,
      right = -1;
    for (let j = Math.max(0, row - 1); j <= Math.min(n - 1, row + 1); j++)
      for (let col = 0; col < n; col++)
        if (depth[j * n + col] > -Infinity) {
          left = Math.min(left, col);
          right = Math.max(right, col);
        }
    if (right >= left) mask.fill(1, row * n + left, row * n + right + 1);
  }
  if (!hits) throw Error('No tree pixels');
  return { mean: mean.map((x) => x / hits), mask, hits };
}

for (const tier of ['phone', 'high'] as const)
  describe('checks all three ' + tier + ' outlines and colours from eight sides', () => {
    const maps = treeMaps(tier === 'high');
    afterAll(() => maps.dispose());
    it.each(DesignedTree.kinds)('%s', (preset) => {
      const tree = DesignedTree.build({ preset }, tier);
      const boxes = tree.lod.map((g) => g.boundingBox!);
      const extent =
        Math.max(
          ...boxes.map(({ min, max }) =>
            Math.max(max.y - min.y, 2.1 * Math.hypot(Math.max(-min.x, max.x), Math.max(-min.z, max.z))),
          ),
        ) * 1.04;
      const mid = (boxes[0].min.y + boxes[0].max.y) * 0.5;
      const density = [0, 0],
        score = [0, 0],
        colour = [0, 0];
      for (let i = 0; i < 8; i++) {
        const [near, ...levels] = tree.lod.map((g) =>
          project(g, (i * Math.PI) / 4, extent, mid, maps.get(tree.shape)),
        );
        levels.forEach(({ mask, mean, hits }, l) => {
          let union = 0,
            common = 0;
          for (let p = 0; p < mask.length; p++) {
            union += mask[p] | near.mask[p];
            common += mask[p] & near.mask[p];
          }
          density[l] += hits / near.hits / 8;
          score[l] += common / union / 8;
          colour[l] += Math.max(...mean.map((x, k) => Math.abs(x - near.mean[k]))) / 8;
        });
      }
      tree.dispose();
      for (const ratio of density) {
        expect(ratio).toBeGreaterThan(0.7);
        expect(ratio).toBeLessThan(1.37);
      }
      expect(score[0]).toBeGreaterThan(0.78);
      expect(score[1]).toBeGreaterThan(0.7);
      expect(colour[0]).toBeLessThan(15);
      expect(colour[1]).toBeLessThan(18);
    });
  });
