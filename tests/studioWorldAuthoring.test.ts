import { describe, expect, it } from 'vitest';
import { box } from '../src/experimental/scene';
import { exportProject, importProject } from '../src/experimental/project';
import {
  MemoryWorldStore,
  createWorld,
  emptyTile,
  loadTile,
  openWorld,
  saveWorld,
} from '../src/experimental/worldTiles';
import { captureGroup, grove, snap, stampGroup, transform } from '../tools/editor/worldAuthoring';

async function fresh() {
  const store = new MemoryWorldStore();
  const west = emptyTile(0, 0),
    east = emptyTile(1, 0);
  const a = box('a'),
    b = box('b');
  a.position = [19, 1, 0];
  b.position = [21, 1, 0];
  west.nodes.push(a, { ...box('child'), parent: 'a' }, { ...box('leaf'), parent: 'child' });
  east.nodes.push(b);
  await createWorld(store, 'edit', [west, east], [0, 0]);
  const { doc } = (await openWorld(store))!;
  for (const key of doc.keys) await loadTile(store, doc, key);
  return { doc, store };
}

describe('Studio world selection', () => {
  it('rotates groups around their center across tile borders, in one undo step', async () => {
    const { doc } = await fresh();
    transform(doc, ['a', 'b'], { turn: Math.PI });
    expect(doc.node('a')!.position[0]).toBeCloseTo(21);
    expect(doc.node('b')!.position[0]).toBeCloseTo(19);
    expect(doc.node('a')!.rotation[1]).toBeCloseTo(1);
    expect(doc.loaded('1,0')!.nodes.map((n) => n.id)).toEqual(['a', 'child', 'leaf']);
    doc.undo();
    expect(doc.node('a')!.position).toEqual([19, 1, 0]);
    expect(doc.node('b')!.position).toEqual([21, 1, 0]);
    doc.redo();
    expect(doc.ownerOf('b')).toBe('0,0');
  });
  it('edits local size, height and collision, then reopens with the same object IDs', async () => {
    const { doc, store } = await fresh();
    transform(doc, ['a', 'b'], { factor: 2, lift: 0.25 });
    expect(doc.node('a')!.position[0]).toBeCloseTo(18);
    expect(doc.node('a')!.scale).toEqual([2, 2, 2]);
    const collider = { size: [1, 2, 3], offset: [0, 1, 0] } as const;
    transform(doc, ['a'], { collider: { size: [...collider.size], offset: [...collider.offset] } });
    transform(doc, ['a'], { collider: null });
    expect(doc.node('a')!.collider).toBeUndefined();
    doc.undo();
    await saveWorld(store, doc);
    const reopened = (await openWorld(store))!.doc;
    await loadTile(store, reopened, '0,0');
    expect(reopened.node('a')!.collider).toEqual(collider);
    expect(reopened.node('a')!.position).toEqual(doc.node('a')!.position);
  });
  it('rolls back every touched tile if a member of a group would leave the world', async () => {
    const { doc } = await fresh();
    expect(() => transform(doc, ['a', 'b'], { dx: 40 })).toThrow(/terrain/);
    expect(doc.node('a')!.position).toEqual([19, 1, 0]);
    expect(doc.dirtyKeys()).toEqual([]);
    expect(() => transform(doc, ['a'], { collider: { size: [1, 0, 3], offset: [0, 0, 0] } })).toThrow(/positive/);
  });
  it('stamps detached subtrees with new IDs, parents, terrain clearance and one-step undo', async () => {
    const { doc } = await fresh();
    const group = captureGroup(doc, ['a', 'b']);
    doc.apply({ kind: 'remove', id: 'a' });
    let index = 0;
    const stamp = () => stampGroup(doc, group, 19, 3, () => String(++index));
    expect(stamp().ids).toEqual(['1', '4']);
    expect(stamp().ids).toEqual(['5', '8']);
    expect(doc.loaded('0,0')!.nodes.find((n) => n.id === '3')!.parent).toBe('2');
    expect(doc.loaded('0,0')!.nodes.find((n) => n.id === '6')!.parent).toBe('5');
    expect(doc.node('4')!.position).toEqual([21, 1, 3]);
    doc.undo();
    expect(doc.node('5')).toBeUndefined();
    expect(doc.node('8')).toBeUndefined();
    expect(doc.node('1')).toBeTruthy();
    expect(doc.node('4')).toBeTruthy();
  });
  it('scatters a seeded grove across two tiles without overlap', async () => {
    const { doc } = await fresh();
    let index = 0;
    const plant = () => grove(doc, 20, 6, 4, 42, () => String(++index));
    expect(plant().keys.sort()).toEqual(['0,0', '1,0']);
    const trees = () =>
      [...doc.tiles.values()].flatMap((t) => t.nodes.filter((n) => n.prop).map((n) => n.position));
    const first = trees();
    expect(first.length).toBeGreaterThan(5);
    for (const [i, [x, , z]] of first.entries())
      for (const [a, , b] of first.slice(i + 1)) expect(Math.hypot(x - a, z - b)).toBeGreaterThanOrEqual(1.5);
    doc.undo();
    expect(trees()).toEqual([]);
    plant();
    expect(trees()).toEqual(first);
  });
  it('snaps to grid lines including negative coordinates and permits free placement', () => {
    expect(snap(-2.85, 1)).toBe(-3);
    expect(snap(2.86, 0.25)).toBe(2.75);
    expect(snap(9.2, 0)).toBe(9.2);
  });
});

it('round trips a multi-megabyte GLB in the classic editor without accepting malformed base64', () => {
  const glb = new ArrayBuffer(4 * 1024 * 1024);
  const v = new DataView(glb);
  [0x46546c67, 2, glb.byteLength, glb.byteLength - 20, 0x4e4f534a].forEach((value, i) =>
    v.setUint32(i * 4, value, true),
  );
  const bytes = new Uint8Array(glb, 20);
  bytes.fill(32);
  bytes.set(new TextEncoder().encode('{"asset":{"version":"2.0"}}'));
  const text = exportProject({
    scene: { version: 1, nodes: [{ ...box('a'), model: 'large' }] },
    models: new Map([['large', { name: 'test.glb', data: glb }]]),
  });
  expect(Buffer.from(importProject(text).models.get('large')!.data).equals(Buffer.from(glb))).toBe(true);
  const bad = JSON.parse(text);
  bad.assets[0].glb = 'AA!=';
  expect(() => importProject(JSON.stringify(bad))).toThrow(/Invalid base64/);
});
