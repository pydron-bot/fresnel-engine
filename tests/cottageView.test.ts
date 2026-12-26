import { it, expect } from 'vitest';
import { PerspectiveCamera } from 'three/webgpu';
import { allAtOnce } from '../src/core/steps';
import { buildCottage } from '../src/experimental/buildings/cottage';
import { houseWeights, villageSteps } from '../src/experimental/buildings/village';
import { patch, atlasSide, turns } from '../src/experimental/buildings/paint';
it('reserves distinct atlas slots with gutters even for the last plot', () => {
  for (const count of [1, 3, 40]) {
    const used = new Uint8Array(atlasSide * atlasSide);
    for (let i = 0; i < count; i++)
      for (const key of ['facade', 'portrait'] as const)
        for (let n = 0; n < (key === 'facade' ? 4 : turns); n++) {
          const p = patch(key, i, n, count <= 3);
          expect(p.y).toBeGreaterThanOrEqual(512);
          expect(p.x + p.size).toBeLessThanOrEqual(atlasSide);
          expect(p.y + p.size).toBeLessThanOrEqual(atlasSide);
          for (let j = p.y; j < p.y + p.size; j++)
            for (let u = p.x; u < p.x + p.size; u++) if (used[j * atlasSide + u]++) throw Error('overlap');
        }
  }
});
it('pairs complementary screen coverage at every handover', () => {
  for (let i = 0; i <= 3000; i++) {
    const a = houseWeights(i / 10).filter(Boolean);
    expect(a.length === 1 ? a[0] === 1 : a.length === 2 && a[0] === -a[1] && a[0] <= 1).toBe(true);
  }
});
it('batches all four views with the actual mesh counts and releases them', () => {
  const h = buildCottage();
  const view = allAtOnce(
    villageSteps(([0, 1, 2, 3] as const).map((force, i) => ({ house: h, x: i * 12, y: 0, z: 0, force }))),
  );
  const camera = new PerspectiveCamera();
  camera.position.set(1, 3, 22);
  expect(view.update(camera)).toEqual({ triangles: h.levels.reduce((sum, m) => sum + m.triangles, 0), draws: 3 });
  view.dispose();
  expect(view.group.children).toHaveLength(0);
});
