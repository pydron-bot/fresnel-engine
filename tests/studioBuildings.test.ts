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
  it('refuses bad dimensions or paint in GLB metadata', () => {
    const recipe = preset('cottage');
    expect(() => readBuilding(file({ recipe: { ...recipe, width: 200 }, finish: '#ffffff' }))).toThrow();
    expect(() => readBuilding(file({ recipe, finish: 'invalid' }))).toThrow();
  });
});
