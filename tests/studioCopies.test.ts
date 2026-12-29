import { expect, it } from 'vitest';
import * as T from 'three/webgpu';
import { copyVariation } from '../src/experimental/copyVariation';
import { box, encodeScene, decodeScene, type SceneNode } from '../src/experimental/scene';
import { StreamedProps } from '../tools/editor/streamedProps';
import { copyColor } from '../tools/editor/copyColor';

const settings = { palette: ['#fff1cb', '#88ffaa', '#b3aacf'], seed: 7, amount: 0.8, wear: 0.6 };
function rocks() {
  return Array.from({ length: 120 }, (_, i): SceneNode => {
    const n = box('r' + i);
    n.prop = 'rock';
    n.surface.color = ['#ff3030', '#3050ff', '#aaff88', '#aadd55', '#aa9287'][i % 5];
    n.variation = copyVariation(n.id, settings);
    return n;
  });
}
it('repeats finishes by seed and stable ID, preserves old scenes, refuses corrupt values', () => {
  const nodes = rocks();
  const doc = { version: 1 as const, nodes };
  expect(decodeScene(encodeScene(doc))).toEqual(doc);
  for (const n of nodes.slice().reverse()) expect(copyVariation(n.id, settings)).toEqual(n.variation);
  expect(copyVariation('r1', { ...settings, seed: 8 })).not.toEqual(nodes[1].variation);
  expect(copyVariation('r1', { ...settings, amount: 0, wear: 0 })).toEqual({
    tint: '#ffffff',
    brightness: 1,
    wear: 0,
  });
  nodes[0].variation!.wear = 2;
  expect(() => encodeScene(doc)).toThrow();
  const old = { version: 1, nodes: [box('old')] };
  expect(encodeScene(decodeScene(JSON.stringify(old)))).toBe(JSON.stringify(old));
});
it('streams five base colours and 120 different finishes in one draw and restores hidden copies', async () => {
  const scene = new T.Scene(),
    nodes = rocks();
  const props = new StreamedProps({ version: 1, nodes }, scene);
  const settle = async () => {
    for (let i = 0; i < 8; i++) {
      props.tick(0, 0);
      await Promise.resolve();
    }
  };
  await settle();
  const mesh = () => scene.children[0].children[0] as T.InstancedMesh;
  expect(scene.children[0].children).toHaveLength(1);
  expect(props.stats.materials).toBe(1);
  expect(mesh().count).toBe(120);
  for (const [i, n] of nodes.entries()) {
    const c = new T.Color();
    mesh().getColorAt(i, c);
    const expected = new T.Color(n.surface.color).multiply(copyColor(n));
    expect(c.r).toBeCloseTo(expected.r, 5);
    expect(c.g).toBeCloseTo(expected.g, 5);
    expect(c.b).toBeCloseTo(expected.b, 5);
  }
  props.hideNearest(0, 0);
  await settle();
  expect(mesh().count).toBe(119);
  props.restoreLast();
  await settle();
  expect(mesh().count).toBe(120);
  props.dispose();
  expect(scene.children).toHaveLength(0);
});
