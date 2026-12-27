import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { box, type SceneNode } from '../src/experimental/scene';
import { parseGlb } from '../src/experimental/glb';
import { DesignedTree } from '../src/experimental/trees/grow';
import { treeMaps } from '../src/experimental/trees/grove';
import { growAgain, savedTree, treeGlb } from '../examples/studio/trees/asset';
import { stand } from '../examples/studio/trees/stand';
import type { ModelCatalog } from '../tools/editor/models';
import type { Item } from '../examples/studio/shell/document';

// Only the picture inside the file needs a browser, and nothing here looks at it.
vi.stubGlobal('document', {
  createElement: () => ({
    getContext: () => ({
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData() {},
    }),
    toBlob: (done: (blob: Blob) => void) => done(new Blob(['png'])),
  }),
});
async function file(recipe: Parameters<typeof DesignedTree.build>[0], tier: 'phone' | 'high' = 'phone') {
  const tree = DesignedTree.build(recipe, tier),
    maps = treeMaps(tier === 'high');
  const bytes = await treeGlb(tree, maps);
  tree.dispose();
  maps.dispose();
  return bytes;
}
/** The same file as an earlier version of the generator would have written it. */
function older(bytes: ArrayBuffer, generation = 0) {
  const text = Buffer.from(bytes).toString('latin1');
  const from = '"generation":' + DesignedTree.generation;
  expect(text).toContain(from);
  const old = Buffer.from(text.replace(from, '"generation":' + generation), 'latin1');
  return old.buffer.slice(old.byteOffset, old.byteOffset + old.byteLength) as ArrayBuffer;
}
const catalog = (bytes: ArrayBuffer) =>
  ({ assets: new Map([['oak', { name: 'Old oak', data: bytes }]]) }) as unknown as ModelCatalog;
const plant = (collider?: SceneNode['collider']): Item => ({
  ...box('tree'),
  model: 'oak',
  position: [0, 0, 0],
  scale: [1, 1, 1],
  collider,
});
function page(search = '') {
  vi.stubGlobal('location', { search });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
}

it('keeps the mesh of a tree from an earlier generator, and grows it again on request', async () => {
  page();
  const bytes = older(await file({ preset: 'oak_medium', seed: 5 }));
  expect(savedTree(bytes)).toMatchObject({ generation: 0, current: false });
  const notes: string[] = [];
  expect(stand([plant()], catalog(bytes), false, (text) => notes.push(text))).toBeUndefined();
  expect(notes).toHaveLength(1);
  expect(notes[0]).toMatch(/^Old oak .*Grow again/);
  const renewed = await growAgain(bytes);
  expect(savedTree(renewed)).toMatchObject({ current: true, recipe: { seed: 5 } });
  const forest = stand([plant()], catalog(renewed), false, (text) => notes.push(text))!;
  expect([...forest.ids]).toEqual(['tree']);
  expect(notes).toHaveLength(1);
  forest.dispose();
});
// Exported by the rc.83 Studio treeGlb in Chromium at 60f8dd22, phone detail.
it('plays the actual rc.83 oak unchanged until Grow again is requested', async () => {
  page();
  const bytes = new Uint8Array(readFileSync('tests/fixtures/oak-rc83.glb')).buffer;
  const original = bytes.slice(0);
  const saved = savedTree(bytes)!;
  expect(saved).toMatchObject({
    generation: 1,
    current: false,
    recipe: { preset: 'oak_medium', years: 5, seed: 77 },
  });
  const assets = catalog(bytes);
  const notes: string[] = [];
  expect(stand([plant()], assets, false, (text) => notes.push(text))).toBeUndefined();
  expect(notes[0]).toContain('Grow again');
  expect(Buffer.from(assets.assets.get('oak')!.data).equals(Buffer.from(original))).toBe(true);
  const renewed = await growAgain(bytes);
  expect(savedTree(renewed)).toMatchObject({ generation: 2, current: true, recipe: saved.recipe });
  const forest = stand([plant()], catalog(renewed), false, (text) => notes.push(text))!;
  expect([...forest.ids]).toEqual(['tree']);
  expect(notes).toHaveLength(1);
  forest.dispose();
});
it('grows a tree again at the detail it was saved with', async () => {
  const triangles = (bytes: ArrayBuffer) =>
    (parseGlb(bytes).doc as { accessors: { count: number }[] }).accessors.map((a) => a.count);
  for (const tier of ['phone', 'high'] as const) {
    const bytes = await file({ preset: 'pine_medium' }, tier);
    expect(triangles(await growAgain(older(bytes)))).toEqual(triangles(bytes));
  }
});
it('uses the trunk of the tree as it is now, and leaves a box alone that was set by hand', async () => {
  page();
  const grown = catalog(await file({ preset: 'oak_large' }));
  const small = savedTree(await file({ preset: 'oak_small' }))!.trunk!,
    large = savedTree(grown.assets.get('oak')!.data)!.trunk!;
  expect(large.size[0]).toBeGreaterThan(small.size[0] * 2);
  const painted = plant(structuredClone(small)),
    byHand = plant({ size: [1, 1, 1], offset: [0, 0, 0] }),
    open = plant();
  for (const n of [painted, byHand, open]) stand([n], grown, false, () => {})!.dispose();
  expect(painted.collider).toEqual(large);
  expect(byHand.collider).toEqual({ size: [1, 1, 1], offset: [0, 0, 0] });
  expect(open.collider).toBeUndefined();
});
it('takes the box away from a palm that is young again, and gives it back when it has a trunk', async () => {
  page();
  const [tall, young] = await Promise.all([60, 3].map((years) => file({ preset: 'coconut_palm', years })));
  expect(savedTree(young)).toMatchObject({ trunk: null, current: true });
  const palm = plant(savedTree(tall)!.trunk!);
  const inPlay = (bytes: ArrayBuffer) => {
    const n = structuredClone(palm);
    stand([n], catalog(bytes), false, () => {})!.dispose();
    return n.collider;
  };
  expect(inPlay(young)).toBeUndefined();
  expect(inPlay(tall)).toEqual(palm.collider);
});
it('refuses a damaged tree file and still lets its mesh stand', async () => {
  page();
  const bytes = await file({});
  const text = Buffer.from(bytes).toString('latin1').replace('"trunk"', '"trunc"');
  const bad = Buffer.from(text, 'latin1');
  const data = bad.buffer.slice(bad.byteOffset, bad.byteOffset + bad.byteLength) as ArrayBuffer;
  expect(() => savedTree(data)).toThrow('damaged');
  expect(stand([plant()], catalog(data), false, () => {})).toBeUndefined();
});
/** When this fails, recipes that people have saved now grow into something else. If that is meant, raise
 * DesignedTree.generation by one and put the new number and hash here. */
it('grows the same shapes from the same recipes as long as the generation number stays', () => {
  const hash = createHash('sha256');
  for (const preset of DesignedTree.kinds)
    for (const seed of [1, 77])
      for (const years of [undefined, 1, 2, 3, 5, 15]) {
        const tree = DesignedTree.build({ preset, seed, ...(years ? { years } : {}) });
        const p = tree.lod[0].getAttribute('position');
        hash.update(preset + p.count + ':' + tree.lod[0].index!.count);
        // Rounded to centimetres, so that no engine's last digits matter.
        for (let i = 0; i < p.count; i += 7)
          hash.update([p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 100) || 0).join() + ';');
        tree.dispose();
      }
  expect([DesignedTree.generation, hash.digest('hex').slice(0, 16)]).toEqual([2, '0a60e16e5c9c2604']);
});

it('keeps a saved grove of 200 mature oaks on the instanced wind and distance path', async () => {
  page();
  const bytes = older(await file({ preset: 'oak_medium', years: 47 }), 1);
  expect(savedTree(bytes)).toMatchObject({ generation: 1, current: true });
  const items = Array.from({ length: 200 }, (_, i) => ({ ...plant(), id: 'plant-' + i }));
  const forest = stand(items, catalog(bytes), false, () => {})!;
  expect(forest.ids.size).toBe(200);
  forest.dispose();
  expect(savedTree(older(await file({ preset: 'oak_medium', years: 46 }), 1))?.current).toBe(false);
  expect(savedTree(older(await file({ preset: 'trellis' }), 1))?.current).toBe(false);
});
