import { PerspectiveCamera } from 'three/webgpu';
import { grove, treeMaps } from '../src/experimental/trees/grove';
import { expect, it } from 'vitest';
import { DesignedTree } from '../src/experimental/trees/grow';
import { inSteps } from '../src/core/steps';

it('matches all geometry bytes between stepped and direct builds and varies with seed', async () => {
  const a = DesignedTree.build({ seed: 0 });
  let rests = 0;
  const b = await inSteps(DesignedTree.steps({ seed: 0 }), () => {
    rests++;
  });
  expect(rests).toBeGreaterThan(5);
  expect(a.shape.limbs).toEqual(b.shape.limbs);
  for (const [i, g] of a.lod.entries()) {
    for (const k in g.attributes)
      expect(
        Buffer.from(g.attributes[k].array.buffer).equals(Buffer.from(b.lod[i].attributes[k].array.buffer)),
      ).toBe(true);
    expect(g.index!.array).toEqual(b.lod[i].index!.array);
  }
  const c = DesignedTree.build({ seed: 1 });
  expect(c.shape.limbs[0]).not.toEqual(a.shape.limbs[0]);
  for (const t of [a, b, c]) t.dispose();
});
it('bounds every editor parameter including hostile documents', () => {
  for (const [key, [lo, hi]] of Object.entries(DesignedTree.limits))
    for (const value of [lo - 0.01, hi + 0.01, NaN, Infinity, null, '1'])
      expect(() => DesignedTree.build({ [key]: value })).toThrow();
  expect(() => DesignedTree.recipe({ seed: 0.2 })).toThrow();
  expect(() => DesignedTree.recipe({ preset: 'constructor' as never })).toThrow();
  expect(() => DesignedTree.build({}, 'low' as never)).toThrow();
});
it('keeps all presets finite and below the triangle cap at each tier', () => {
  expect(DesignedTree.presets).toHaveLength(16);
  for (const tier of ['phone', 'high'] as const)
    for (const preset of DesignedTree.presets) {
      const t = DesignedTree.build({ preset, leaves: 2, twist: 0.6, droop: 0.45, age: 0.15, spread: 2 }, tier);
      const cap = tier === 'phone' ? [1400, 480, 156] : [6400, 1800, 500];
      for (const [i, g] of t.lod.entries()) {
        expect(t.triangles[i]).toBeLessThanOrEqual(cap[i]);
        expect(t.triangles[i]).toBeGreaterThan(0);
        if (i) expect(t.triangles[i]).toBeLessThan(t.triangles[i - 1]);
        for (const a of Object.values(g.attributes)) expect(a.array.every(Number.isFinite), preset).toBe(true);
        expect(g.index!.array.every((v) => v < g.attributes.position.count)).toBe(true);
      }
      expect(t.shape.limbs.length).toBeLessThan(400);
      expect(t.shape.sprigs.length).toBeLessThan(10000);
      t.dispose();
    }
});
it('keeps wood independent of thinning and grows along a trellis', () => {
  const a = DesignedTree.build({ preset: 'trellis', leaves: 0 }),
    b = DesignedTree.build({ preset: 'trellis' });
  expect(a.shape.limbs).toEqual(b.shape.limbs);
  expect(a.shape.sprigs).toHaveLength(0);
  expect(a.shape.limbs.filter((l) => l.order === 0)).toHaveLength(16);
  a.dispose();
  b.dispose();
});

it('batches a forest by camera range, tracks triangles and disposes without owning the assets', () => {
  const tree = DesignedTree.build({ height: 5 }),
    maps = treeMaps();
  const plants = [1, 18, 31, 120].map((z) => ({ x: 0, y: 0, z, yaw: 0, scale: 1 }));
  const camera = new PerspectiveCamera();
  camera.rotation.y = Math.PI; // towards the trees
  const group = grove([{ tree, plants }], maps);
  plants.length = 0;
  const stats = group.update(camera, 1 / 60, 0.5, 2);
  expect(stats.counts).toEqual([1, 1, 1, 1]);
  expect(stats.triangles).toEqual(tree.triangles.reduce((a, b) => a + b, 2));
  expect(stats.draws).toBe(4);
  expect(group.update(camera, 0, 0, 3, 3)).toEqual({ draws: 1, triangles: 8, counts: [0, 0, 0, 4] });
  expect(() => group.update(camera, 0, 1, 4)).toThrow();
  expect(() => group.update(camera, 0, 1, 1, 0.5)).toThrow();
  group.dispose();
  expect(group.group.children).toEqual([]);
  expect(() => grove([{ tree, plants: [{ x: 0, y: 0, z: 0, yaw: 0, scale: 0 }] }], maps)).toThrow();
  tree.dispose();
  maps.dispose();
});

it('keeps tested leaf cover through manual cutout mips on both screens', () => {
  for (const high of [false, true]) {
    const maps = treeMaps(high);
    for (const preset of ['oak_medium', 'ash_medium', 'pine_medium', 'aspen_medium'] as const) {
      const tree = DesignedTree.build({ preset });
      const { leaves } = maps.get(tree.shape);
      expect(leaves.image.width).toBe(high ? 512 : 256);
      expect(leaves.mipmaps!.length).toBe(high ? 10 : 9);
      function cover({ data }: { data: ArrayLike<number> }) {
        let hits = 0;
        for (let i = 3; i < data.length; i += 4) if (data[i] >= 97) hits++;
        return (hits * 4) / data.length;
      }
      const mips = leaves.mipmaps as { width: number; data: Uint8Array }[];
      const base = cover(mips[0]);
      expect(base).toBeGreaterThan(0.2);
      for (const m of mips)
        if (m.width >= 8) expect(Math.abs(cover(m) - base), preset + ' ' + m.width).toBeLessThan(0.055);
      tree.dispose();
    }
    maps.dispose();
  }
});

it('grows the extra families with distinct structures and bare branching forms', () => {
  const extra = DesignedTree.kinds.filter((p) => !DesignedTree.presets.includes(p));
  expect(extra.length).toBe(14);
  for (const preset of extra) {
    const a = DesignedTree.build({ preset });
    for (const [level, g] of a.lod.entries()) {
      expect(g.index!.count, preset).toBeGreaterThan(0);
      expect(a.triangles[level], preset).toBeLessThanOrEqual([1400, 480, 156][level]);
      for (const attribute of Object.values(g.attributes)) expect(attribute.array.every(Number.isFinite)).toBe(true);
    }
    if (preset.endsWith('_palm')) {
      expect(a.shape.limbs).toHaveLength(1);
      expect(a.shape.sprigs.every((s) => s.ribbon && s.ribbon.length > 10)).toBe(true);
      expect(a.shape.sprigs.some((s) => s.dry)).toBe(true);
    } else if (preset === 'saguaro' || preset === 'barrel_cactus') {
      expect(a.shape.limbs[0].ribs).toBeGreaterThan(7);
      const points = a.lod[0].attributes.position;
      expect(Math.hypot(points.getX(1), points.getZ(1))).toBeLessThan(
        0.9 * Math.hypot(points.getX(0), points.getZ(0)),
      );
    } else if (preset === 'prickly_pear') expect(a.shape.limbs.every((l) => l.flat! < 0.5)).toBe(true);
    else {
      const bare = DesignedTree.build({ preset, leaves: 0 });
      expect(bare.shape.sprigs, preset).toHaveLength(0);
      expect(bare.shape.limbs, preset).toEqual(a.shape.limbs);
      bare.dispose();
    }
    a.dispose();
  }
});

it('keeps each limb and its direction while the next year adds forks', () => {
  let added = 0;
  for (const preset of DesignedTree.kinds) {
    const before = DesignedTree.build({ preset, years: 40 }),
      after = DesignedTree.build({ preset, years: 41 });
    const next = new Map(after.shape.limbs.map((l) => [l.id, l]));
    expect(next.size).toBe(after.shape.limbs.length);
    added += next.size - before.shape.limbs.length;
    for (const limb of before.shape.limbs) {
      const match = next.get(limb.id);
      expect(match?.order, preset).toBe(limb.order);
      const start = limb.sections[0].point.clone().divideScalar(before.shape.height);
      const end = limb.sections.at(-1)!.point.clone().divideScalar(before.shape.height);
      const later = match!.sections;
      expect(start.distanceTo(later[0].point.clone().divideScalar(after.shape.height)), preset).toBeLessThan(0.035);
      expect(end.distanceTo(later.at(-1)!.point.clone().divideScalar(after.shape.height)), preset).toBeLessThan(
        0.035,
      );
    }
    before.dispose();
    after.dispose();
  }
  expect(added).toBeGreaterThan(0);
});
it('grows in stages and ages differently by species', () => {
  const at = (preset: Parameters<typeof DesignedTree.build>[0]['preset'], years: number) => {
    const tree = DesignedTree.build({ preset, years });
    tree.dispose();
    return tree.shape;
  };
  const young = at('oak_medium', 1),
    mature = at('oak_medium', 60),
    old = at('oak_medium', 100);
  expect(young.limbs.length).toBe(1);
  expect(mature.limbs.some((l) => l.order === 3)).toBe(true);
  expect(old.limbs.some((l) => l.dead)).toBe(true);
  expect(old.limbs[0].sections[0].radius).toBeGreaterThan(mature.limbs[0].sections[0].radius);
  expect(at('birch', 70).limbs.some((l) => l.dead)).toBe(true);
  expect(at('lombardy_poplar', 70).limbs.some((l) => l.dead)).toBe(true);
  expect(at('saguaro', 59).limbs.length).toBe(1);
  expect(at('saguaro', 60).limbs.length).toBe(2);
  const small = at('coconut_palm', 5),
    tall = at('coconut_palm', 80);
  expect(tall.height / small.height).toBeGreaterThan(5);
  expect(tall.limbs[0].sections[0].radius / small.limbs[0].sections[0].radius).toBeLessThan(1.4);
  expect(() => DesignedTree.recipe({ years: 1.5 })).toThrow();
});

it('routes family controls into actual geometry, colour and branch structure', () => {
  const base = DesignedTree.build({ preset: 'oak_medium', years: 85, limbs: 11, variation: 0 });
  const other = DesignedTree.build({ ...base.shape.recipe, variation: 1 });
  expect(base.shape.limbs.filter((l) => l.order === 1)).toHaveLength(12); // 11 side limbs and the leader
  expect(base.shape.limbs).toEqual(other.shape.limbs);
  for (const key of ['color', 'position', 'normal'])
    expect(
      Buffer.from(base.lod[0].attributes[key].array.buffer).equals(
        Buffer.from(other.lod[0].attributes[key].array.buffer),
      ),
    ).toBe(false);
  const palm = DesignedTree.build({ preset: 'date_palm', years: 85, fronds: 28, skirt: 0.25 });
  expect(palm.shape.sprigs.filter((s) => s.dry)).toHaveLength(7);
  const cactus = DesignedTree.build({ preset: 'saguaro', years: 100, ribs: 10, arms: 3, flowers: 0 });
  expect(cactus.shape.limbs).toHaveLength(4);
  expect(cactus.shape.limbs[0].ribs).toBe(10);
  expect(cactus.shape.sprigs.length).toBe(0);
  for (const t of [base, other, palm, cactus]) t.dispose();
});

for (const tier of ['phone', 'high'] as const)
  it.each(DesignedTree.kinds)('spends 90–100 percent of each ' + tier + ' target on %s', (preset) => {
    for (const overrides of [
      {},
      { years: 1, leaves: 0, flowers: 0 },
      { years: 100, leaves: 0.2, ribs: 24, arms: 7 },
    ]) {
      const custom = overrides.years
        ? { phoneNear: 1213, phoneMiddle: 353, phoneFar: 175, highNear: 9001, highMiddle: 2321, highFar: 503 }
        : {};
      const tree = DesignedTree.build({ preset, ...overrides, ...custom }, tier);
      const r = tree.shape.recipe;
      const limits =
        tier === 'phone' ? [r.phoneNear, r.phoneMiddle, r.phoneFar] : [r.highNear, r.highMiddle, r.highFar];
      for (const [i, t] of tree.triangles.entries()) {
        expect(t).toBeGreaterThanOrEqual(limits[i] * 0.9);
        expect(t).toBeLessThanOrEqual(limits[i]);
        expect(tree.lod[i].attributes.position.array.every(Number.isFinite)).toBe(true);
      }
      tree.dispose();
    }
  });
it('switches on projected size and reverses a complementary fade without stacking instances', () => {
  const tree = DesignedTree.build({ height: 5 }),
    maps = treeMaps();
  const camera = new PerspectiveCamera(50),
    group = grove([{ tree, plants: [{ x: 0, y: 0, z: 18, scale: 1, yaw: 0 }] }], maps);
  camera.rotation.y = Math.PI; // towards the tree
  expect(group.update(camera, 0, 0, 1).counts).toEqual([0, 1, 0, 0]);
  camera.zoom = 2;
  camera.updateProjectionMatrix();
  const mid = group.update(camera, 0.08, 0, 1);
  expect(mid.draws).toBe(2);
  expect(mid.triangles).toBe(tree.triangles[0] + tree.triangles[1]);
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  expect(group.update(camera, 0.02, 0, 1).draws).toBe(2);
  expect(group.update(camera, 0.2, 0, 1).draws).toBe(1);
  expect(tree.lod[0].hasAttribute('aDesignFade')).toBe(false);
  group.dispose();
  tree.dispose();
  maps.dispose();
});

it('bounds five dense designs at eye height throughout movement, including simultaneous fades', () => {
  const maps = treeMaps();
  const groups = (['weeping_willow', 'oak_medium', 'saguaro', 'fan_palm', 'bamboo'] as const).map((preset, j) => ({
    tree: DesignedTree.build({ preset }),
    plants: Array.from({ length: 400 }, (_, i) => ({
      x: (i % 20) * 3 + j,
      y: 0,
      z: Math.floor(i / 20) * 3 - j,
      yaw: i * 2.4,
      scale: 1,
    })),
  }));
  const forest = grove(groups, maps);
  expect(forest.atlasBytes).toBe(2621440);
  const camera = new PerspectiveCamera(50);
  for (let i = 0; i < 80; i++) {
    camera.position.set(30 + 33 * Math.sin(i * 1.4), 1.65, 30 + 42 * Math.sin(i));
    camera.zoom = i % 2 === 0 ? 2 : 0.7;
    camera.updateProjectionMatrix();
    const { counts, draws, triangles } = forest.update(camera, 0.017, 1, i % 4);
    expect(counts.reduce((a, b) => a + b)).toBe(2000);
    expect(draws).toBeLessThanOrEqual(18);
    expect(triangles).toBeLessThanOrEqual(59996);
  }
  forest.dispose();
  maps.dispose();
  for (const g of groups) g.tree.dispose();
});
