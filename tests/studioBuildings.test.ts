import { lot, footing } from '../examples/studio/buildings/place';
import { sampleWorld } from '../tools/editor/worldSamples';
import { box } from '../src/experimental/scene';
import { tileAt } from '../src/experimental/worldTiles';
import { describe, it, expect } from 'vitest';
import { BoxGeometry, Float32BufferAttribute } from 'three/webgpu';
import { modelGlb } from '../examples/studio/modelGlb';
import { preset, readBuilding, styles, type Plan, type Recipe } from '../examples/studio/buildings/asset';
import { controls, roll } from '../examples/studio/buildings/controls';
function file(plan: Plan) {
  const g = new BoxGeometry();
  g.computeBoundingBox();
  g.setAttribute(
    'color',
    new Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3),
  );
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4////fwAJ+wP9KobjigAAAABJRU5ErkJggg==',
    'base64',
  );
  return modelGlb(
    g,
    new Float32Array(g.attributes.uv.array),
    png,
    'Fresnel Buildings',
    { fresnelBuilding: { version: 1, ...plan } },
    'Block',
  );
}
describe('Studio building files', () => {
  for (const kind of Object.keys(styles) as Recipe['kind'][]) {
    it('keeps ' + kind + ' editable, with independent seeds and locked dimensions', () => {
      const plan = { recipe: preset(kind), finish: '#edeaff', source: 'block' };
      const copy = roll(plan, new Set(['depth', 'floors']), 792);
      expect(copy.recipe.seed).not.toBe(plan.recipe.seed);
      expect(copy.recipe.depth).toBe(plan.recipe.depth);
      expect(copy.recipe.floors).toBe(plan.recipe.floors);
      expect(readBuilding(file(copy))).toEqual(copy);
      expect(readBuilding(file(plan))).toEqual(plan);
      for (const {
        key,
        bounds: [lo, hi, step],
      } of controls(copy.recipe)) {
        const v = Reflect.get(copy.recipe, key);
        expect(v).toBeGreaterThanOrEqual(lo);
        expect(v).toBeLessThanOrEqual(hi);
        expect(step).toBeGreaterThan(0);
      }
    });
  }
  it('opens files from before a rule existed', () => {
    // The first files knew only these. What came later takes the value that the kind starts with.
    const old = { kind: 'keys', seed: 9, footprint: 'L', width: 9.5, depth: 8.5, storey: 3.2, floors: 2, bays: 3, palette: 1, wear: 0.2, porch: 2, pitch: 2 };
    const { recipe } = readBuilding(file({ recipe: old as Recipe, finish: '#ffffff' }));
    expect(recipe).toMatchObject(old);
    for (const { key } of controls(recipe)) expect(Reflect.get(recipe, key)).toBeTypeOf('number');
  });
  it('refuses bad dimensions or paint in GLB metadata', () => {
    const recipe = preset('cottage');
    expect(() => readBuilding(file({ recipe: { ...recipe, width: 200 }, finish: '#ffffff' }))).toThrow();
    expect(() => readBuilding(file({ recipe, finish: 'invalid' }))).toThrow();
  });
});
it('keeps a street on the map, away from spawn and earlier houses', () => {
  const r = preset('keys'),
    world = { version: 1 as const, ...sampleWorld() };
  for (let i = 0; i < 6; i++) {
    const n = box('home-' + i);
    n.position = lot(world, r);
    n.model = 'house';
    const [x, , z] = n.position;
    const [a, b] = tileAt(x, z);
    expect(Math.abs(z - world.spawn[1])).toBeGreaterThan(r.depth / 2);
    for (const item of world.tiles.flatMap((t) => t.nodes).filter((o) => o.model)) {
      expect(Math.abs(item.position[0] - x) >= r.width || Math.abs(item.position[2] - z) >= r.depth).toBe(true);
    }
    world.tiles.find((t) => t.x === a && t.z === b)!.nodes.push(n);
  }
});
it('supports a house across a tile seam without changing the ground', () => {
  const world = { version: 1 as const, ...sampleWorld() },
    r = preset('keys');
  const terrain = JSON.stringify(world.tiles);
  const house = box('house');
  house.position = [20, -0.5, 0];
  const [slab] = footing(world, house, r, 'plinth');
  expect(JSON.stringify(world.tiles)).toBe(terrain);
  expect(slab.parent).toBe(house.id);
  expect(slab.scale[2]).toBeGreaterThan(r.depth);
  expect(house.position[1]).toBeGreaterThan(0);
  expect(slab.position[1] + slab.scale[1] / 2).toBeCloseTo(-0.005);
});
