import { it, expect } from 'vitest';
import { PerspectiveCamera } from 'three/webgpu';
import { allAtOnce } from '../src/core/steps';
import { buildCottage } from '../src/experimental/buildings/cottage';
import { houseWeights, villageSteps } from '../src/experimental/buildings/village';
import { tint, weather, uvCorners, patch, atlasSide, turns } from '../src/experimental/buildings/paint';
it('reserves distinct atlas slots with gutters even for the last plot', () => {
  for (const count of [1, 4, 40]) {
    const used = new Uint8Array(atlasSide * atlasSide);
    for (let i = 0; i < count; i++)
      for (const key of ['facade', 'portrait'] as const)
        for (let n = 0; n < (key === 'facade' ? 4 : turns); n++) {
          const p = patch(key, i, n, count <= 4);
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

it('varies four finishes independently and weathers the world-facing north slope', () => {
  const h = buildCottage({ wear: 1 });
  const panels = h.levels[0].panels;
  for (const key of ['oak', 'reed', 'shutter', 'lime']) {
    const panel = panels.find((f) => f.paint === key)!;
    const colors = new Set(
      Array.from({ length: 24 }, (_, seed) => tint({ ...h.recipe, seed, wear: 0 }, panel, false).join()),
    );
    expect(colors.size, key).toBeGreaterThanOrEqual(3);
  }
  const slopes = panels.filter((p) => p.paint === 'reed' && p.corners.length === 4);
  const [south, north] = slopes;
  expect(weather(h.recipe, north)[0]).toBeLessThan(weather(h.recipe, south)[0]);
  expect(weather(h.recipe, north, Math.PI)).toEqual(weather(h.recipe, south));
  expect(weather({ ...h.recipe, wear: 0 }, north)).toEqual([1, 1, 1]);
  const fresh = tint({ ...h.recipe, wear: 0 }, south, false);
  const old = tint(h.recipe, south, false);
  expect(old[0] / old[2]).toBeLessThan(fresh[0] / fresh[2]);
  const uv = slopes.slice(1).map((f) => uvCorners(f, h.recipe));
  expect(uv[0][2]).toEqual(uv[2][3]);
});

it('keeps a solid mesh beneath distant fades without a second set of window holes', () => {
  const h = buildCottage();
  const view = allAtOnce(villageSteps([{ house: h, x: 0, y: 0, z: 0 }]));
  const camera = new PerspectiveCamera();
  const [shell, glass, picture, elevation] = view.group.children;
  for (const [d, triangles, draws] of [
    [25, 772, 2],
    [60, 780, 3],
    [80, 96, 1],
    [140, 98, 2],
    [190, 2, 1],
  ]) {
    camera.position.set(0, 0, d);
    expect(view.update(camera)).toEqual({ triangles, draws });
    expect(elevation.visible).toBe(d === 60);
    expect(glass.visible).toBe(d <= 60);
    expect(picture.visible).toBe(d >= 140);
    expect(shell.visible).toBe(d < 190);
  }
  view.dispose();
});
