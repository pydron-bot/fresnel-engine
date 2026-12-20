import { expect, test } from 'vitest';
import { box, encodeScene, SceneHistory, type SceneNode } from '../src/experimental/scene';
import { SceneRuntime } from '../src/experimental/runtime';
import { exportProject, importProject, type Project } from '../src/experimental/project';
import { exportPrefab, instantiatePrefab } from '../src/experimental/prefab';

const project = (...nodes: SceneNode[]): Project => ({ scene: { version: 1, nodes }, models: new Map() });
const gate = () => {
  const n = box('gate');
  n.rule = { trigger: { when: 'near', meters: 2 }, action: { do: 'open' } };
  n.collider = { size: [1, 1, 1], offset: [0, 0, 0] };
  return n;
};
test('portable subtree preserves world transform, remaps child links and isolates histories', () => {
  const parent = box('bridge');
  parent.position = [1, 2, 3];
  const child = gate();
  child.parent = 'entrance';
  const entrance = box('entrance');
  entrance.group = true;
  entrance.parent = parent.id;
  entrance.position = [3, 0, 0];
  const original = project(child, parent, entrance);
  original.scene.spawn = [1, 1];
  const text = exportPrefab(original, entrance.id);
  expect(importProject(text).scene.nodes).toHaveLength(2);
  const result = instantiatePrefab(original, text);
  expect(result.scene.nodes.find((n) => n.id === result.rootId)?.position).toEqual([4, 2, 3]);
  expect(result.scene.nodes.find((n) => n.parent === result.rootId)?.rule).toEqual(child.rule);
  expect(original.scene.nodes).toHaveLength(3);
  const again = instantiatePrefab(result, text, [2, 0, -2]);
  expect(again.rootId).not.toBe(result.rootId);
  expect(again.scene.nodes.find((n) => n.id === again.rootId)?.position).toEqual([2, 0, -2]);
  expect(again.scene.nodes).toHaveLength(7);
  expect(entrance.parent).toBe(parent.id);
  expect(importProject(exportProject(again)).scene).toEqual(again.scene);
});
test('preset name collisions preserve both surfaces and keep linked copies together', () => {
  const first = box('frame');
  first.preset = 'dark';
  const second = gate();
  second.parent = first.id;
  second.preset = first.preset;
  const source = project(first, second);
  const dest = box('frame');
  dest.preset = 'dark';
  dest.surface.color = '#000000';
  const { scene } = instantiatePrefab(project(dest), exportPrefab(source, first.id));
  expect(scene.nodes.map((n) => n.preset)).toEqual(['dark', 'dark 2', 'dark 2']);
});
test('model references and bytes survive a catalog key collision', () => {
  function model(name: string) {
    const json = JSON.stringify({ asset: { version: '2.0', generator: name } });
    const data = new ArrayBuffer(20 + 4 * Math.ceil(json.length / 4));
    const v = new DataView(data);
    [0x46546c67, 2, data.byteLength, data.byteLength - 20, 0x4e4f534a].forEach((value, i) =>
      v.setUint32(i * 4, value, true),
    );
    new Uint8Array(data, 20).set(new TextEncoder().encode(json.padEnd(data.byteLength - 20)));
    return { name, data };
  }
  const obj = box('lamp');
  obj.model = 'glb';
  const source = project(obj);
  source.models.set('glb', model('lantern'));
  const dest = project(obj);
  dest.models.set('glb', model('spot'));
  const result = instantiatePrefab(dest, exportPrefab(source, obj.id));
  const saved = importProject(exportProject(result));
  expect(saved.models.size).toBe(2);
  expect(saved.models.get(saved.scene.nodes[1].model!)?.name).toBe('lantern');
  expect(saved.models.get('glb')?.name).toBe('spot');
});
test('reject multiple roots, missing targets, invalid rules and non-box targets', () => {
  const p = project(gate(), box('garden'));
  expect(() => exportPrefab(p, 'nowhere')).toThrow();
  expect(() => instantiatePrefab(p, exportProject(p))).toThrow();
  for (const n of [
    { ...gate(), group: true },
    { ...gate(), rule: null },
    { ...gate(), rule: { trigger: { when: 'near', meters: -1 }, action: { do: 'open' } } },
    { ...gate(), rule: { trigger: { when: 'jump' }, action: { do: 'eval' } } },
  ]) {
    expect(() => encodeScene(project(n as SceneNode).scene)).toThrow();
  }
});
test('proximity opens a parented door once, in Play only, and resets on restart', () => {
  const group = box('base');
  group.group = true;
  group.position = [0, 0, 2];
  const node = gate();
  node.parent = group.id;
  const doc = project(node, group).scene;
  const before = encodeScene(doc);
  const actions: string[] = [];
  const sim = new SceneRuntime(doc, { onRule: (id) => actions.push(id) });
  sim.step();
  expect(sim.collision.get(node.id)).toBeTruthy();
  sim.keys.add('KeyW');
  for (let i = 0; i < 60; i++) sim.step();
  expect(actions).toEqual(['gate']);
  expect(sim.collision.get(node.id)).toBeFalsy();
  expect(sim.player.z).toBeLessThan(2);
  sim.dispose();
  expect(encodeScene(doc)).toBe(before);
  const repeat = new SceneRuntime(doc);
  expect(repeat.collision.get(node.id)).toBeTruthy();
  repeat.dispose();
});
test('start, jump and timer use simulation ticks and firing never edits the source material', () => {
  const a = box('start'),
    b = box('jump'),
    c = box('delay');
  const action = { do: 'tint', color: '#00ffaa' } as const;
  a.rule = { trigger: { when: 'start' }, action };
  b.rule = { trigger: { when: 'jump' }, action };
  c.rule = { trigger: { when: 'delay', seconds: 1 }, action };
  const doc = project(a, b, c).scene;
  const sim = new SceneRuntime(doc);
  sim.step();
  expect([...sim.rules!.fired]).toEqual(['start']);
  sim.keys.add('Space');
  for (let i = 1; i < 59; i++) sim.step();
  expect([...sim.rules!.fired]).toEqual(['start', 'jump']);
  sim.step();
  expect([...sim.rules!.fired]).toEqual(['start', 'jump', 'delay']);
  expect(a.surface.color).not.toBe(action.color);
  sim.dispose();
  const h = new SceneHistory(doc);
  h.edit((d) => delete d.nodes[0].rule);
  h.undo();
  expect(h.read()).toEqual(doc);
});
