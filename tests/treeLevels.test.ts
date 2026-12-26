import { afterAll, describe, expect, it } from 'vitest';
import { Vector3 as V, type BufferGeometry } from 'three/webgpu';
import { paint } from '../src/experimental/trees/cluster';
import { DesignedTree } from '../src/experimental/trees/grow';
import { treeMaps } from '../src/experimental/trees/grove';
import { family, species } from '../src/experimental/trees/kinds';
import { cut, picture, raster } from '../src/experimental/trees/raster';

/** Everything within the reach of a tree, as the distant picture frames it. */
function frame(tree: DesignedTree) {
  const { min, max } = tree.lod[0].boundingBox!;
  return {
    extent: 1.14 * Math.max(max.y - min.y, 2 * Math.hypot(Math.max(-min.x, max.x), Math.max(-min.z, max.z))),
    mid: (min.y + max.y) / 2,
  };
}
const turns = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (i * Math.PI) / 4);

describe.each(['phone', 'high'] as const)('on %s', (tier) => {
  const maps = treeMaps(tier === 'high'),
    cell = tier === 'high' ? 128 : 64,
    n = 192;
  afterAll(() => maps.dispose());

  it.each(['oak_medium', 'birch', 'cherry_blossom', 'ash_large', 'pine_small', 'bush_1'] as const)(
    'covers the same area with every mesh of %s and with its distant picture',
    (preset) => {
      for (const years of [5, 40, 100]) {
        const tree = DesignedTree.build({ preset, years }, tier),
          { extent, mid } = frame(tree),
          leaves = maps.get(tree.shape);
        const area = [0, 0, 0, 0];
        for (const angle of turns) {
          for (const [i, g] of tree.lod.entries())
            area[i] += raster(n, g, angle, extent, mid, leaves).depth.filter((d) => d > -Infinity).length / n ** 2;
          area[3] +=
            picture(cell, tree.lod[0], angle, extent, mid, leaves).cover.filter((c) => c >= cut).length /
            cell ** 2;
        }
        const [near, middle, far, distant] = area;
        for (const [name, step] of Object.entries({
          middle: middle / near,
          far: far / middle,
          distant: distant / far,
        }))
          expect(Math.abs(step - 1), `${preset} at ${years} years, ${name}: ${step}`).toBeLessThan(0.1);
        tree.dispose();
      }
    },
  );

  it.each(['coconut_palm', 'lombardy_poplar', 'date_palm', 'oak_medium'] as const)(
    'lights the distant picture of %s like its far mesh',
    (preset) => {
      const tree = DesignedTree.build({ preset }, tier),
        { extent, mid } = frame(tree),
        leaves = maps.get(tree.shape);
      // Three suns: beside, behind and in front.
      for (const sun of [new V(4, 8, 3), new V(-5, 4, -4), new V(1, 3, 7)]) {
        sun.normalize();
        const shine = (rgb: ArrayLike<number>, side: ArrayLike<number>, on: (p: number) => boolean) => {
          let sum = 0,
            count = 0;
          for (let p = 0; p < side.length / 4; p++) {
            if (!on(p)) continue;
            const normal = new V(...[0, 1, 2].map((k) => side[p * 4 + k] - 128)).normalize();
            // Sun, sky, and light through the leaves, which `glow` gives to both.
            const light =
              (2.4 * Math.max(0, normal.dot(sun)) + 1.65 * (0.75 + 0.2 * normal.y)) / Math.PI +
              (side[p * 4 + 3] ? 0.08 + 0.23 * (1 - Math.abs(normal.z)) : 0);
            // The bytes hold square roots of light, near enough.
            sum += light * (0.21 * rgb[p * 3] ** 2 + 0.72 * rgb[p * 3 + 1] ** 2 + 0.07 * rgb[p * 3 + 2] ** 2);
            count++;
          }
          return sum / count;
        };
        let [near, distant] = [0, 0];
        for (const angle of turns) {
          const m = raster(n, tree.lod[2], angle, extent, mid, leaves);
          near += shine(m.rgb, m.surface, (p) => m.depth[p] > -Infinity);
          const d = picture(cell, tree.lod[0], angle, extent, mid, leaves);
          distant += shine(d.rgb, d.surface, (p) => d.cover[p] >= cut);
        }
        expect(Math.abs(Math.sqrt(distant / near) - 1), `${preset}: ${Math.sqrt(distant / near)}`).toBeLessThan(
          0.1,
        );
      }
      tree.dispose();
    },
  );

  it('hangs every leaf card and strand of a willow on its wood or on another one', () => {
    for (const years of [5, 15, 40, 100]) {
      const tree = DesignedTree.build({ preset: 'weeping_willow', years }, tier);
      for (const [level, g] of tree.lod.entries())
        expect(gap(g), `${years} years, level ${level}`).toBeLessThan(0.66);
      tree.dispose();
    }
  });
});

/** The widest gap that parts a leaf card from the wood and the cards that it hangs on, as a share of their size. */
function gap(g: BufferGeometry) {
  const index = g.index!.array,
    at = g.attributes.position,
    leaf = g.attributes.aFoliage;
  const group = Array.from({ length: at.count }, (_, i) => i);
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
  const point = (i: number) => new V().fromBufferAttribute(at, i);
  const edges: [V, V][] = [];
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]];
    group[find(a)] = group[find(c)] = find(b);
    if (leaf.getX(a)) continue;
    edges.push([point(a), point(b).sub(point(a))], [point(b), point(c).sub(point(b))], [point(c), point(a).sub(point(c))]);
  }
  const cards = new Map<number, V[]>();
  for (let i = 0; i < at.count; i++)
    if (leaf.getX(i)) cards.set(find(i), [...(cards.get(find(i)) ?? []), point(i)]);
  const round = [...cards.values()].map((points) => {
    const centre = points.reduce((s, p) => s.add(p), new V()).divideScalar(points.length);
    return {
      centre,
      reach: Math.max(...points.map((p) => p.distanceTo(centre))),
    };
  });
  const apart = round.map(({ centre, reach }) => {
    let least = Infinity;
    for (const [a, d] of edges) {
      const t = Math.min(1, Math.max(0, centre.clone().sub(a).dot(d) / d.lengthSq()));
      least = Math.min(least, a.clone().addScaledVector(d, t).distanceTo(centre));
    }
    return least / reach / 2;
  });
  const left = new Set(round.keys());
  let widest = 0;
  while (left.size) {
    const i = [...left].reduce((a, b) => (apart[b] < apart[a] ? b : a));
    left.delete(i);
    widest = Math.max(widest, apart[i]);
    for (const k of left)
      apart[k] = Math.min(
        apart[k],
        round[k].centre.distanceTo(round[i].centre) / (round[k].reach + round[i].reach),
      );
  }
  return widest;
}

it('keeps the leaves of every kind off the borders of their picture', () => {
  const size = 64;
  for (const kind of new Set([...DesignedTree.kinds].map(species))) {
    if (family(kind) === 'cactus') continue;
    const data = paint(kind, size, false);
    let border = 0;
    for (let i = 0; i < size; i++)
      for (const p of [i, i * size, i * size + size - 1, (size - 1) * size + i])
        if (data[p * 4 + 3] >= cut) border++;
    expect(border / size / 4, kind).toBeLessThan(0.02);
  }
});

it('narrows the trunk of a palm under its crown and closes it there', () => {
  for (const preset of ['coconut_palm', 'date_palm', 'fan_palm'] as const)
    for (const years of [15, 40, 100]) {
      const tree = DesignedTree.build({ preset, years }),
        rings = tree.shape.limbs[0].sections,
        top = rings.at(-1)!;
      const at = (part: number) => rings.reduce((a, b) => (b.point.y <= top.point.y * part ? b : a)).radius;
      expect(at(0.9), preset + years).toBeLessThan(at(0.3));
      expect(top.radius).toBeLessThan(0.35 * at(0.5));
      tree.dispose();
    }
});

it('covers the tip of a young willow and birch with leaves, and ends willow strands above the ground', () => {
  for (const preset of ['weeping_willow', 'birch'] as const)
    for (const years of [1, 5]) {
      const tree = DesignedTree.build({ preset, years }),
        { height, sprigs, limbs } = tree.shape;
      const tip = limbs[0].sections.at(-1)!.point.y;
      const leaves = Math.max(...sprigs.map((s) => s.point.y + (s.ribbon ? 0 : 0.5 * s.size)));
      expect(tip - leaves, `${preset} at ${years} years`).toBeLessThan(0.06 * height);
      for (const { ribbon } of sprigs) if (ribbon) expect(Math.min(...ribbon.map((p) => p.y))).toBeGreaterThan(0);
      tree.dispose();
    }
});

it('gives a saguaro a round top in every mesh and no flower while it is young', () => {
  for (const tier of ['phone', 'high'] as const)
    for (const years of [1, 5, 15, 40, 100]) {
      const tree = DesignedTree.build({ preset: 'saguaro', years, arms: 0 }, tier),
        height = tree.shape.height;
      if (years <= 15) expect(tree.shape.sprigs).toHaveLength(0);
      for (const g of tree.lod) {
        const p = g.attributes.position,
          leaf = g.attributes.aFoliage;
        const wide = (from: number, to: number) => {
          let r = 0;
          for (let i = 0; i < p.count; i++)
            if (!leaf.getX(i) && p.getY(i) >= from * height && p.getY(i) <= to * height)
              r = Math.max(r, Math.hypot(p.getX(i), p.getZ(i)));
          return r;
        };
        // A pencil point would narrow all the way from the ring before it.
        expect(wide(0.86, 0.97), `${tier} at ${years} years`).toBeGreaterThan(0.6 * wide(0.2, 0.7));
      }
      tree.dispose();
    }
});
