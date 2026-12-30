import { expect, it } from 'vitest';
import { canonicalCoats, coatChange } from '../src/experimental/materialsShelf/coats';
import {
  canonicalStack,
  stackExamples,
  stroke,
  visibleStack,
  weathered,
} from '../src/experimental/materialsShelf/stack';
import {
  DEFAULT_LAYER_SETTINGS as layers,
  MATERIAL_RECIPES,
} from '../src/experimental/materialsShelf/recipes';

const base = { part: '', recipe: 'wood_raw', layers };
const top = stackExamples[0].stack[0];
it('keeps undated surfaces byte-compatible and preserves order across copies', () => {
  expect(canonicalCoats([base])).toEqual([base]);
  for (const example of stackExamples) {
    const c = { ...base, recipe: example.recipe, years: example.years, stack: example.stack };
    expect(coatChange([], '', c)).toEqual([c]);
    const [copy] = canonicalCoats([c]);
    copy.stack![0].amount = 0;
    expect(c.stack[0].amount).toBe(1);
  }
  for (const item of MATERIAL_RECIPES)
    expect(canonicalStack([{ ...top, recipe: item.id }])[0].recipe).toBe(item.id);
});
it('keeps phone and High caps on visible materials including the base', () => {
  const s = [{ ...top, hidden: true }, top, { ...top, recipe: 'brick' }];
  expect(visibleStack(s, true)).toEqual([top]);
  expect(visibleStack(s, false)).toHaveLength(2);
  expect(visibleStack([top, top, top], false)).toHaveLength(3);
  expect(s).toHaveLength(3);
});
it('validates masks, coverage, dates and layer counts before rendering', () => {
  for (const wrong of [
    { mask: 'sideways' },
    { paint: 'g'.repeat(1024) },
    { amount: Infinity },
    { amount: -1 },
    { scale: 0 },
    { mask: undefined },
    { recipe: 'unknown' },
    { stack: [] },
  ]) {
    expect(() => canonicalStack([{ ...top, ...wrong }])).toThrow();
  }
  expect(() => canonicalCoats([{ ...base, years: 100 }])).toThrow();
  expect(() => canonicalStack([top, top, top, top])).toThrow();
});
it('paints and erases a bounded mask and keeps weather on top of it', () => {
  const a = stroke(undefined, 0.5, 0.5, 3, false),
    b = stroke(a, 0.5, 0.5, 3, true);
  expect(a).toHaveLength(1024);
  expect(a[0]).toBe('f');
  expect(a.at(-1)).toBe('0');
  expect(b[0]).toBe('0');
  expect(weathered(layers, 0)).toEqual(layers);
  expect(weathered(layers, 40).wear).toBeGreaterThan(0);
  expect(weathered({ ...layers, wear: 1 }, 40).wear).toBe(1);
});

it('releases brush textures once and restores the original when a stack is removed', async () => {
  const T = await import('three/webgpu');
  const { applyCoats, releaseCoats } = await import('../tools/editor/coats');
  const { vi } = await import('vitest');
  const disposed = vi.spyOn(T.DataTexture.prototype, 'dispose');
  try {
    const mesh = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardNodeMaterial());
    const original = mesh.material;
    const c = {
      ...base,
      stack: [{ ...top, mask: 'paint' as const, paint: stroke(undefined, 12, 12, 2, false) }],
    };
    applyCoats(mesh, [c]);
    expect(mesh.material).not.toBe(original);
    applyCoats(mesh, [c]);
    releaseCoats(mesh);
    releaseCoats(mesh);
    expect(mesh.material).toBe(original);
    expect(disposed).toHaveBeenCalledTimes(2);
  } finally {
    disposed.mockRestore();
  }
});
