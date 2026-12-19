import { expect, test } from 'vitest';
import { CellStream, type CellSource } from '../src/experimental/streaming';
import { PropCells } from '../src/experimental/propCells';
import { box, type SceneDocument } from '../src/experimental/scene';
import { StreamedProps } from '../tools/editor/streamedProps';
import { Scene } from 'three/webgpu';

const limits = { size: 1, radius: 0, concurrency: 2, budget: 1, retryTicks: 3 };
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};
function fixture(overrides: Partial<CellSource<string>> = {}) {
  const mounted = new Set<string>(),
    released: string[] = [];
  const source: CellSource<string> = {
    load: async (id) => id,
    mount: (id) => {
      if (mounted.has(id)) throw Error('duplicate mount');
      mounted.add(id);
      return () => mounted.delete(id);
    },
    release: (data) => released.push(data),
    ...overrides,
  };
  return { source, mounted, released };
}
test('negative cell crossings retain one ring and return without duplicate mounts', async () => {
  const { source, mounted, released } = fixture();
  const s = new CellStream(source, limits);
  for (const x of [-0.1, -0.1, 0.1, 0.1, -0.1, 0.1]) {
    s.tick(x, 0);
    await flush();
  }
  expect([...mounted]).toEqual(['-1,0', '0,0']);
  expect(released).toEqual([]);
  s.tick(1.5, 0);
  expect(released).toEqual(['-1,0']);
  s.dispose();
  await flush();
  s.dispose();
  expect(mounted.size).toBe(0);
  expect(released.sort()).toEqual(['-1,0', '0,0', '1,0']);
});
test('stale response from a previous visit cannot replace a newer generation', async () => {
  const waiting: Array<{ signal: AbortSignal; resolve: (data: string) => void }> = [];
  const seen: string[] = [];
  const { source, released } = fixture({
    load: (_, signal) => new Promise<string>((resolve) => waiting.push({ signal, resolve })),
    mount: (_, value) => {
      seen.push(value);
      return () => {};
    },
  });
  const s = new CellStream(source, { ...limits, concurrency: 3 });
  s.tick(0, 0);
  s.tick(10, 0);
  s.tick(0, 0);
  expect(waiting[0].signal.aborted).toBe(true);
  waiting[2].resolve('new');
  await flush();
  s.tick(0, 0);
  waiting[0].resolve('old');
  await flush();
  expect(seen).toEqual(['new']);
  expect(released).toEqual(['old']);
  s.dispose();
  waiting[1].resolve('late');
  await flush();
  expect(released.sort()).toEqual(['late', 'new', 'old']);
  expect(s.stats.inFlight).toBe(0);
});
test('rejects unbounded work and backs off after a failure', async () => {
  let count = 0;
  const { source, mounted } = fixture({
    load: async (id) => {
      if (!count++) throw Error('offline');
      return id;
    },
  });
  expect(() => new CellStream(source, { ...limits, budget: 0 })).toThrow();
  const s = new CellStream(source, limits);
  s.tick(0, 0);
  await flush();
  expect(s.stats.failed).toBe(1);
  s.tick(0, 0);
  s.tick(0, 0);
  expect(count).toBe(1);
  s.tick(0, 0);
  await flush();
  s.tick(0, 0);
  expect(mounted.has('0,0')).toBe(true);
  s.dispose();
});
test('teleports bound physical requests even if aborted providers ignore the signal', async () => {
  const finish: (() => void)[] = [];
  const { source, released } = fixture({
    load: (key) => new Promise<string>((resolve) => finish.push(() => resolve(key))),
  });
  const s = new CellStream(source, limits);
  for (let i = 0; i < 200; i++) s.tick(i * 8, 0);
  expect(s.stats.inFlight).toBe(2);
  s.dispose();
  finish.forEach((f) => f());
  await flush();
  expect(released).toHaveLength(2);
});
test('bounded load, mount and retirement under repeated dense teleports', async () => {
  const { source, mounted, released } = fixture();
  const s = new CellStream(source, { ...limits, radius: 1 });
  for (let i = 0; i < 240; i++) {
    const before = released.length;
    s.tick(100 * Math.floor(i / 15), 0);
    expect(released.length - before).toBeLessThanOrEqual(1);
    expect(mounted.size).toBeLessThanOrEqual(9);
    expect(s.stats.pending).toBeLessThanOrEqual(2);
    await flush();
  }
  expect(released.length).toBeGreaterThan(50);
  s.dispose();
});
function props(): SceneDocument {
  const nodes = Array.from({ length: 6 }, (_, i) => ({ ...box('p' + i), prop: 'pine' as const }));
  nodes[1].position[0] = 6;
  nodes[2].position[0] = -1;
  nodes[3].collider = { size: [1, 1, 1], offset: [0, 0, 0] };
  nodes[4].falling = true;
  nodes[5].parent = 'p2';
  return { version: 1, nodes };
}
test('ownership excludes hierarchy, gravity and colliders and restores stable ID edits', () => {
  const doc = props();
  const a = new PropCells(doc, 6);
  expect(a.count).toBe(2);
  expect(a.members('1,0')[0].id).toBe('p1');
  a.setHidden('p0', true);
  const b = new PropCells(doc, 6);
  b.restore(JSON.parse(JSON.stringify(a.snapshot())));
  expect(b.members('0,0')).toEqual([]);
  expect(() => b.restore(['bad'])).toThrow();
  expect(b.snapshot()).toEqual(['p0']);
});
test('Play releases shared materials only after the last cell, then reloads the edited state', async () => {
  const scene = new Scene(),
    doc = props();
  // Two identical pines in the first cell share one trunk draw and one crown draw.
  doc.nodes.push({ ...box('another'), prop: 'pine' });
  const stream = new StreamedProps(doc, scene);
  async function settle(x: number) {
    for (let i = 0; i < 6; i++) {
      stream.tick(x, 0);
      await flush();
    }
  }
  await settle(0);
  expect(stream.stats).toMatchObject({ visible: 3, total: 3, resident: 2, materials: 2 });
  expect(scene.children[0].children).toHaveLength(2);
  const mesh = scene.children[0].children[0] as import('three').InstancedMesh;
  expect(mesh.count).toBe(2);
  let disposed = 0;
  (mesh.material as import('three').Material).addEventListener('dispose', () => disposed++);
  stream.hideNearest(0, 0);
  await settle(0);
  expect(disposed).toBe(0);
  await settle(50);
  expect(disposed).toBe(1);
  expect(scene.children).toHaveLength(0);
  await settle(0);
  expect(stream.stats.visible).toBe(2);
  stream.restoreLast();
  await settle(0);
  expect(stream.stats.visible).toBe(3);
  stream.dispose();
  expect(scene.children).toHaveLength(0);
  expect(stream.stats.materials).toBe(0);
});
