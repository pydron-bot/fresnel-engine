import type { BufferGeometry } from 'three/webgpu';
import type { Steps } from '../../core/steps';
import { paint } from './cluster';
import { family, seedling, species } from './kinds';
import { mesh } from './mesh';
import type { TreeShape } from './grow';

const side = 64,
  views = 3,
  n = 56;
const leaves = new Map<string, Uint8Array>();
/** The leaf picture of a kind, small. It is painted once. */
function picture({ recipe }: TreeShape) {
  const kind = species(recipe.preset),
    young = seedling(recipe.preset, recipe.years) ? recipe.years : 0,
    key = kind + young;
  if (!leaves.has(key)) leaves.set(key, paint(kind, side, young));
  return leaves.get(key)!;
}

/** The share of the picture that a tree covers, as the mean of three sides. Only the outline counts here, so this
 * needs neither depth nor colour and is much faster than taking a picture. */
function* cover(shape: TreeShape, g: BufferGeometry, near: BufferGeometry): Steps<number> {
  const { min, max } = near.boundingBox!,
    image = picture(shape);
  const scale = n / Math.max(max.y - min.y, 2.2 * Math.hypot(Math.max(-min.x, max.x), Math.max(-min.z, max.z)));
  const mid = (min.y + max.y) / 2,
    index = g.index!.array;
  const [p, uv, leaf] = [g.attributes.position.array, g.attributes.uv.array, g.attributes.aFoliage.array];
  const x = new Float32Array(p.length / 3),
    y = x.slice();
  let hits = 0;
  for (let view = 0; view < views; view++) {
    const c = Math.cos((view * Math.PI) / views),
      s = Math.sin((view * Math.PI) / views);
    for (let i = 0; i < x.length; i++) {
      x[i] = n / 2 + (p[3 * i] * c - p[3 * i + 2] * s) * scale;
      y[i] = n / 2 + (p[3 * i + 1] - mid) * scale;
    }
    const seen = new Uint8Array(n * n);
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
      const loX = Math.max(0, Math.ceil(Math.min(x[a], x[b], x[d]) - 0.5)),
        hiX = Math.min(n - 1, Math.floor(Math.max(x[a], x[b], x[d]) - 0.5)),
        loY = Math.max(0, Math.ceil(Math.min(y[a], y[b], y[d]) - 0.5)),
        hiY = Math.min(n - 1, Math.floor(Math.max(y[a], y[b], y[d]) - 0.5));
      const isLeaf = leaf[4 * a] > 0;
      for (let py = loY; py <= hiY; py++)
        for (let px = loX; px <= hiX; px++) {
          if (seen[py * n + px]) continue;
          const u = px + 0.5 - x[a],
            v = py + 0.5 - y[a];
          const B = (u * dy - v * dx) / det,
            D = (v * bx - u * by) / det,
            A = 1 - B - D;
          if (A < 0 || B < 0 || D < 0) continue;
          if (isLeaf) {
            const tx = Math.floor((A * uv[2 * a] + B * uv[2 * b] + D * uv[2 * d]) * (side - 0.01)),
              ty = Math.floor((A * uv[2 * a + 1] + B * uv[2 * b + 1] + D * uv[2 * d + 1]) * (side - 0.01));
            if (!image[4 * (ty * side + tx) + 3]) continue;
          }
          seen[py * n + px] = 1;
          hits++;
        }
    }
    yield 'outline';
  }
  return hits / views / n ** 2;
}

/** Meshes with fewer triangles than the near one, whose leaves are as large as it takes to cover the same area.
 * Otherwise the crown would swell or shrink where one gives way to the next. */
export function* lighter(shape: TreeShape, near: BufferGeometry, budgets: number[]): Steps<BufferGeometry[]> {
  const levels: BufferGeometry[] = [];
  // A cactus is all wood, and a bare tree has nothing to fit.
  const fits = family(shape.recipe.preset) !== 'cactus' && shape.sprigs.length > 0;
  const goal = fits ? yield* cover(shape, near, near) : 0;
  for (const [i, budget] of budgets.entries()) {
    let best = yield* mesh(shape, budget);
    if (fits && goal) {
      // The far mesh gives way to the picture, which covers a little more because it has whole pixels.
      const aim = goal * (i ? 1.04 : 1.01);
      let gain = 1,
        power = 1.2,
        off = Math.log((yield* cover(shape, best, near)) / aim),
        least = Math.abs(off);
      for (let turn = 0; turn < 3 && least > 0.03; turn++) {
        const next = Math.min(1.7, Math.max(0.6, gain * Math.exp(-off / power)));
        if (next === gain) break;
        const g = yield* mesh(shape, budget, next),
          now = Math.log((yield* cover(shape, g, near)) / aim);
        const slope = (now - off) / Math.log(next / gain);
        if (slope > 0.4 && slope < 3) power = slope;
        gain = next;
        off = now;
        if (Math.abs(now) < least) {
          best.dispose();
          best = g;
          least = Math.abs(now);
        } else g.dispose();
      }
    }
    levels.push(best);
  }
  return levels;
}
