import { it, expect, describe, afterAll } from 'vitest';
import { Vector3 as V } from 'three/webgpu';
import { DesignedTree } from '../src/experimental/trees/grow';
import { treeMaps } from '../src/experimental/trees/grove';
import { raster } from '../src/experimental/trees/raster';
import { sectionAt, woodPlan } from '../src/experimental/trees/detail';

it('starts palms at the ground, then raises a stem of nearly constant diameter', () => {
  for (const preset of ['fan_palm', 'date_palm', 'coconut_palm'] as const) {
    const shape = (years: number) => {
      const t = DesignedTree.build({ preset, years });
      t.dispose();
      return t.shape;
    };
    for (const years of [1, 5]) {
      const young = shape(years);
      expect(young.limbs[0].sections.at(-1)!.point.y).toBeLessThan(young.height * 0.02);
      expect(young.sprigs.some((s) => s.ribbon!.at(-1)!.y > young.height * 0.4)).toBe(true);
    }
    const teen = shape(10).limbs[0],
      adult = shape(100).limbs[0];
    expect(teen.sections.at(-1)!.point.y).toBeGreaterThan(0.5);
    expect(teen.sections[0].radius / adult.sections[0].radius).toBeCloseTo(1, 3);
  }
  const date = DesignedTree.build({ preset: 'date_palm' });
  const ends = date.shape.sprigs
    .filter((s) => s.dry)
    .map((s) => {
      const path = s.ribbon!;
      const length = path.slice(1).reduce((n, p, i) => n + p.distanceTo(path[i]), 0);
      expect(length / date.shape.height).toBeGreaterThan(0.26);
      return path.at(-1)!.y / date.shape.height;
    });
  expect(Math.max(...ends) - Math.min(...ends)).toBeGreaterThan(0.1);
  date.dispose();
});

it('paints pale birch with dark lenticels and lifts columnar bark out of black', () => {
  const maps = treeMaps();
  for (const preset of ['birch', 'lombardy_poplar', 'cypress'] as const) {
    const t = DesignedTree.build({ preset });
    const data = maps.get(t.shape).wood.image.data!;
    let sum = 0,
      dark = 0;
    for (let i = 0; i < data.length; i += 4) {
      const value = (data[i] + data[i + 1] + data[i + 2]) / 3;
      sum += value;
      if (value < 80) dark++;
    }
    expect((sum * 4) / data.length).toBeGreaterThan(preset === 'birch' ? 190 : 85);
    if (preset === 'birch') expect((dark * 4) / data.length).toBeGreaterThan(0.04);
    expect(t.lod[0].attributes.color.getY(0)).toBeGreaterThan(0.6);
    t.dispose();
  }
  maps.dispose();
});

it('roots every poplar card on a chord of the wood actually kept in that level', () => {
  for (const tier of ['phone', 'high'] as const) {
    const tree = DesignedTree.build({ preset: 'lombardy_poplar' }, tier);
    for (const [level, g] of tree.lod.entries()) {
      const { position: p, uv, aFoliage: f } = g.attributes;
      const quads = Math.floor(tree.triangles[level] / 2);
      const wood = Array.from(g.index!.array).filter((k) => !f.getX(k)).length / 6;
      const plan = woodPlan(
        tree.shape,
        Math.floor(Math.floor((tier === 'phone' ? [1400, 480, 156] : [6400, 1800, 500])[level] / 2) * 0.33),
      );
      expect(plan.reduce((s, l) => s + l.steps * l.around, 0)).toBe(wood);
      expect(wood).toBeLessThan(quads);
      const segments = plan.flatMap(({ limb, steps }) =>
        Array.from({ length: steps }, (_, i) => [
          sectionAt(limb, i / steps).point,
          sectionAt(limb, (i + 1) / steps).point,
        ]),
      );
      let leaves = 0;
      const point = new V(),
        delta = new V(),
        probe = new V();
      for (let i = 0; i < p.count; i++) {
        if (!f.getX(i) || uv.getX(i) !== 0 || uv.getY(i) !== 0) continue;
        leaves++;
        point.fromBufferAttribute(p, i);
        if (uv.getX(i + 2) === 0.5) point.fromBufferAttribute(p, i + 2);
        else point.lerp(probe.fromBufferAttribute(p, i + 2), 0.5);
        expect(
          segments.some(([a, b]) => {
            delta.subVectors(b, a);
            const k = probe.subVectors(point, a).dot(delta) / delta.lengthSq();
            return (
              probe
                .copy(a)
                .addScaledVector(delta, Math.min(1, Math.max(0, k)))
                .distanceTo(point) < 0.00001
            );
          }),
        ).toBe(true);
      }
      expect(leaves).toBeGreaterThan(20);
    }
    tree.dispose();
  }
});

// One window per tree, defined by the near crown only. Empty pixels inside
// its leaf span count even if that level has no leaves left on the row.
describe.each(['phone', 'high'] as const)('limits additional holes inside %s crowns at eight azimuths', (tier) => {
  const n = 80,
    maps = treeMaps(tier === 'high');
  afterAll(() => maps.dispose());
  // The succulent textures are flowers on solid pads and have no leaf crown.
  it.each(DesignedTree.kinds.filter((p) => !['saguaro', 'prickly_pear', 'barrel_cactus'].includes(p)))(
    '%s',
    (preset) => {
      const tree = DesignedTree.build({ preset }, tier);
      const box = tree.lod[0].boundingBox!;
      const extent =
        1.1 *
        Math.max(
          box.max.y - box.min.y,
          2 * Math.hypot(Math.max(-box.min.x, box.max.x), Math.max(-box.min.z, box.max.z)),
        );
      const mid = (box.max.y + box.min.y) / 2;
      const rates = [0, 0, 0];
      for (let i = 0; i < 8; i++) {
        const layers = tree.lod.map((g) => raster(n, g, (i * Math.PI) / 4, extent, mid, maps.get(tree.shape)));
        const crown = layers[0].surface;
        let inside = 0;
        const blanks = [0, 0, 0];
        for (let y = 0; y < n; y++) {
          let l = n,
            r = 0;
          for (let x = 0; x < n; x++)
            if (crown[(x + n * y) * 4 + 3]) {
              l = Math.min(l, x);
              r = x;
            }
          // Leave two pixels on each edge for normal silhouette variation.
          for (let x = l + 2; x <= r - 2; x++) {
            const p = x + y * n;
            inside++;
            layers.forEach((s, j) => {
              if (s.depth[p] === -Infinity) blanks[j]++;
            });
          }
        }
        expect(inside, preset).toBeGreaterThan(0);
        for (let j = 0; j < 3; j++) rates[j] += blanks[j] / inside / 8;
      }
      tree.dispose();
      for (const rate of rates.slice(1)) expect(rate - rates[0], preset).toBeLessThan(0.12);
    },
  );
});

it('distinguishes opposite ash, alternate aspen, basal bush and terminal oak in the first year', () => {
  const maps = treeMaps();
  const seedlings = (['ash_medium', 'aspen_medium', 'bush_1', 'oak_medium'] as const).map((preset) =>
    DesignedTree.build({ preset, years: 1 }),
  );
  const [ash, aspen, bush, oak] = seedlings.map((t) => t.shape);
  expect(ash.sprigs[0].point).toEqual(ash.sprigs[1].point);
  expect(aspen.sprigs[0].point.y).toBeLessThan(aspen.sprigs[1].point.y);
  expect(
    bush.limbs.filter((l) => l.order === 1 && l.sections[0].point.y < bush.height * 0.3).length,
  ).toBeGreaterThan(2);
  expect(oak.sprigs.every((s) => s.point.y > oak.height * 0.55)).toBe(true);
  const cuts = new Set<number>();
  for (const t of seedlings) {
    const leaves = maps.get(t.shape).leaves;
    const mature = DesignedTree.build({ preset: t.shape.recipe.preset, years: 40 });
    expect(maps.get(mature.shape).leaves).not.toBe(leaves);
    const count = leaves.image.data!.filter((v, i) => i % 4 === 3 && v > 97).length;
    cuts.add(count);
    t.dispose();
    mature.dispose();
  }
  expect(cuts.size).toBe(4);
  maps.dispose();
});

it('varies both willow strand silhouettes and their modelled lengths', () => {
  const tree = DesignedTree.build({ preset: 'weeping_willow' });
  const lengths = tree.shape.sprigs.filter((s) => s.ribbon).map((s) => s.point.y - s.ribbon!.at(-1)!.y);
  expect(Math.max(...lengths)).toBeGreaterThan(Math.min(...lengths) * 2);
  const maps = treeMaps();
  const { width, data } = maps.get(tree.shape).leaves.image;
  const areas = new Array(4).fill(0);
  for (let y = 0; y < width; y++)
    for (let x = 0; x < width; x++)
      if (data![4 * (x + y * width) + 3] > 96) areas[Number(x >= width / 2) + 2 * Number(y >= width / 2)]++;
  expect(new Set(areas).size).toBe(4);
  for (const g of tree.lod) {
    const { uv, aFoliage } = g.attributes;
    const patches = new Set<number>();
    for (let i = 0; i < uv.count; i++)
      if (aFoliage.getX(i)) patches.add(Math.floor(uv.getX(i) * 2) + Math.floor(uv.getY(i) * 2) * 2);
    expect(patches.size).toBe(4);
  }
  maps.dispose();
  tree.dispose();
});
