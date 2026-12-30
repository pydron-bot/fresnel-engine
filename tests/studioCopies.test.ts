import { expect, it } from 'vitest';
import * as T from 'three/webgpu';
import { copyVariation } from '../src/experimental/copyVariation';
import { box, encodeScene, decodeScene, type SceneNode } from '../src/experimental/scene';
import { StreamedProps } from '../tools/editor/streamedProps';
import { copyColor } from '../tools/editor/copyColor';
import { readFileSync } from 'node:fs';
import { WorldView } from '../tools/editor/worldView';
import { stoneGarden } from '../tools/editor/worldSamples';
import { varyCopies } from '../tools/editor/varyCopies';
import { WorldDocument, emptyTile } from '../src/experimental/worldTiles';
import { ModelCatalog } from '../tools/editor/models';
import { WorldLod } from '../tools/editor/worldLod';
import { LiveObjects } from '../tools/editor/play';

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

it('groups static GLB parts, keeps animated and falling models standalone, leaves the catalog alone', async () => {
  const catalog = new ModelCatalog();
  const data = Uint8Array.from(readFileSync('examples/public/assets/exogenesis/exo-battery.glb')).buffer;
  await catalog.add('battery', { name: 'battery.glb', data });
  const tile = emptyTile(0, 0),
    view = new WorldView(catalog);
  for (let i = 0; i < 20; i++)
    tile.nodes.push({
      ...box('c' + i),
      model: 'battery',
      position: [((i % 5) - 2) * 2, 0, (Math.floor(i / 5) - 1.5) * 2],
      variation: copyVariation('c' + i, settings),
    });
  tile.nodes[0].collider = { size: [1, 1, 1], offset: [0, 0.5, 0] };
  view.show(tile);
  expect(view.copyStats).toEqual({ before: 80, draws: 4, copies: 20 });
  view.root.updateMatrixWorld(true);
  expect(view.pick(new T.Raycaster(new T.Vector3(-4, 5, -3), new T.Vector3(0, -1, 0)))).toBe('c0');
  const parts = () => view.objectGroups()[0].children.filter((o) => o instanceof T.InstancedMesh);
  expect(parts().every((m) => m.count === 20)).toBe(true);
  const original = parts()[0].material;
  view.editCopies(['c0']);
  expect(view.copyStats).toEqual({ before: 76, draws: 4, copies: 19 });
  expect(view.object('c0')!.parent!.visible).toBe(true);
  view.object('c0')!.position.set(2, 2, 2);
  view.editCopies([]);
  expect(view.copyStats.copies).toBe(20);
  expect(parts()[0].material).toBe(original);
  tile.nodes[1].falling = true;
  view.show(tile);
  expect(view.copyStats.copies).toBe(19);
  const scene = new T.Scene();
  const live = new LiveObjects(tile.nodes, catalog, scene);
  expect(live.copies.stats).toMatchObject({ copies: 19, draws: 4 });
  live.dispose();
  expect(scene.children.length).toBe(0);
  const dynamic = new WorldView(
    {
      instance: () => catalog.instance('battery'),
      has: () => true,
      clips: () => [new T.AnimationClip('test', 1, [])],
    } as unknown as ModelCatalog,
    { animate: true },
  );
  dynamic.show(tile);
  expect(dynamic.copyStats.copies).toBe(0);
  expect(dynamic.mixers).toHaveLength(20);
  dynamic.dispose();
  view.dispose();
  expect(view.copyStats.copies).toBe(0);
  catalog.dispose();
});
it('keeps far and near copies in separate draws until the last near copy leaves', async () => {
  const catalog = new ModelCatalog();
  const data = Uint8Array.from(readFileSync('examples/public/assets/exogenesis/exo-battery.glb')).buffer;
  await catalog.add('battery', { name: 'battery.glb', data });
  const tile = emptyTile(0, 0);
  for (let i = 0; i < 2; i++)
    tile.nodes.push({
      ...box('b' + i),
      model: 'battery',
      scale: [0.25, 0.25, 0.25],
      position: [i * 20 - 10, 0, 0],
    });
  let ready = 0;
  const lod = new WorldLod(
    async ({ indices }) => indices.slice(0, 12),
    () => ready++,
  );
  const view = new WorldView(catalog, { lod });
  view.show(tile);
  await Promise.resolve();
  expect(ready).toBeGreaterThan(0);
  view.detail(new T.Vector3(-13, 0, 0));
  expect(view.savedTriangles).toBeGreaterThan(0);
  expect(view.copyStats.draws).toBeGreaterThan(4);
  view.detail(new T.Vector3(60, 0, 0));
  expect(view.copyStats.draws).toBe(4);
  view.dispose();
  catalog.dispose();
});

it('varies a selection as one undo step without changing position or collider, then resets', () => {
  const { tiles, spawn, name } = stoneGarden();
  const doc = new WorldDocument({
    format: 'fresnel-world-v1',
    name,
    generation: 0,
    spawn,
    tiles: [{ x: 0, z: 0, rev: '', nodes: 120, bytes: 0 }],
  });
  const tile = tiles[0];
  tile.nodes[0].collider = { size: [1, 1, 1], offset: [0, 0.4, 0] };
  const first = structuredClone(tile.nodes[0]);
  doc.attach(tile);
  const ids = tile.nodes.map((n) => n.id);
  const v = new WorldView(new ModelCatalog());
  v.show(tile);
  expect(v.copyStats).toEqual({ copies: 120, before: 120, draws: 1 });
  expect(varyCopies(doc, ids, settings)).toHaveLength(1);
  expect(doc.node(first.id)).toEqual({ ...first, variation: copyVariation(first.id, settings) });
  doc.undo();
  expect(doc.node(first.id)).toEqual(first);
  doc.redo();
  varyCopies(doc, ids);
  expect(doc.node(first.id)!.variation).toBeUndefined();
  expect(() => varyCopies(doc, [first.id, 'missing'], settings)).toThrow();
  expect(doc.node(first.id)!.variation).toBeUndefined();
  v.dispose();
});
