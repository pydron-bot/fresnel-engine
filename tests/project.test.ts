import { test, expect } from 'vitest';
import { box, encodeScene, type SceneDocument } from '../src/experimental/scene';
import { duplicateSubtree, exportProject, importProject } from '../src/experimental/project';
function glb() {
  const meta = JSON.stringify({ asset: { version: '2.0' }, extras: { padding: 'z'.repeat(25000) } });
  const data = new ArrayBuffer(20 + 4 * Math.ceil(meta.length / 4));
  const v = new DataView(data);
  [0x46546c67, 2, data.byteLength, 0x4e4f534a].forEach((value, i) => v.setUint32([0, 4, 8, 16][i], value, true));
  v.setUint32(12, data.byteLength - 20, true);
  new Uint8Array(data, 20).set(new TextEncoder().encode(meta.padEnd(data.byteLength - 20)));
  return data;
}
test('one portable asset survives a multi-chunk round trip and is shared by two instances', () => {
  const scene: SceneDocument = { version: 1, nodes: ['a', 'b'].map((id) => ({ ...box(id), model: 'ref' })) };
  const asset = { name: 'local.glb', data: glb() };
  const text = exportProject({
    scene,
    models: new Map([
      ['ref', asset],
      ['orphan', asset],
    ]),
  });
  const reopened = importProject(text);
  expect([...reopened.models.keys()]).toEqual(['ref']);
  expect(reopened.models.get('ref')?.data).toEqual(asset.data);
  expect(exportProject(reopened)).toBe(text);
  expect(reopened.scene).toEqual(scene);
  const raw = JSON.parse(text);
  raw.assets.push(raw.assets[0]);
  expect(() => importProject(JSON.stringify(raw))).toThrow();
  expect(() => importProject(encodeScene(scene))).toThrow('Missing asset');
  expect(() => exportProject({ scene, models: new Map() })).toThrow('Missing asset');
});
test('legacy box saves keep the original format', () => {
  const scene: SceneDocument = { version: 1, nodes: [box('box')] };
  expect(exportProject(importProject(encodeScene(scene)))).toBe(encodeScene(scene));
  expect(() => importProject('{"format":"future"}')).toThrow();
});

test('duplicating a subtree remaps children and shares immutable model references', () => {
  const scene: SceneDocument = {
    version: 1,
    nodes: [{ ...box('child'), model: 'file', parent: 'a' }, box('a'), box('a copy')],
  };
  const root = duplicateSubtree(scene, 'a');
  expect(root).toBe('a copy 2');
  const child = scene.nodes.find((n) => n.parent === root)!;
  expect(child.model).toBe('file');
  child.position[1] = 8;
  expect(scene.nodes[0].position[1]).toBe(0);
  expect(scene.nodes).toHaveLength(5);
  expect(() => encodeScene(scene)).not.toThrow();
});

test('v1 projects migrate on export and v2 validates source revisions independently of filenames', () => {
  const legacy = {
    format: 'fresnel-project-v1',
    scene: { version: 1, nodes: [{ ...box('a'), model: 'stable' }] },
    assets: [{ id: 'stable', name: 'old.glb', glb: Buffer.from(glb()).toString('base64') }],
  };
  const migrated = exportProject(importProject(JSON.stringify(legacy)));
  const packed = JSON.parse(migrated);
  expect(packed.format).toBe('fresnel-project-v2');
  expect(packed.assets[0].source.bytes).toBe(glb().byteLength);
  expect(exportProject(importProject(migrated))).toBe(migrated);
  packed.assets[0].name = 'new.glb';
  expect(importProject(JSON.stringify(packed)).scene).toEqual(legacy.scene);
  packed.assets[0].source.revision = 'stale';
  expect(() => importProject(JSON.stringify(packed))).toThrow('manifest');
  expect(() => importProject('{"version":2,"nodes":[]}')).toThrow();
});
