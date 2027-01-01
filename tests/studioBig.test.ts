import { expect, it } from 'vitest';
import { MemoryProjectBackend, ProjectStore } from '../src/experimental/projectStore';
import { projectRef } from '../src/experimental/projectManifest';
import { box } from '../src/experimental/scene';
import { emptyTile } from '../src/experimental/worldTiles';
import { writeZip } from '../src/experimental/zipWriter';
import { unzip, score } from './helpers/projects';
import { WorldView } from '../tools/editor/worldView';
import { ModelCatalog } from '../tools/editor/models';

it('keeps the same meshes and updates picking on move, but never applies part of an unsafe edit', () => {
  const view = new WorldView(new ModelCatalog());
  const tile = emptyTile(0, 0);
  tile.nodes = [box('a'), box('b')];
  view.show(tile);
  const first = view.surfaceItems()[0].object;
  const next = structuredClone(tile.nodes);
  next[0].position = [1, 2, 3];
  next[0].scale = [4, 1, 2];
  next[0].rotation = [0, 1, 0, 0];
  expect(view.moveBoxes(next)).toBe(true);
  expect(view.surfaceItems()[0].node).toBe(next[0]);
  expect(view.surfaceItems()[0].object).toBe(first);
  expect(first.position.toArray()).toEqual([1, 2, 3]);
  expect(first.quaternion.toArray()).toEqual(next[0].rotation);
  expect(first.scale.toArray()).toEqual(next[0].scale);
  for (const changed of [
    { model: 'boat' },
    { group: true },
    { parent: 'a' },
    { prop: 'pine' },
    { surface: { ...next[1].surface, color: '#ee11cc' } },
  ]) {
    const bad = structuredClone(next);
    bad[0].position[0] = 7;
    Object.assign(bad[1], changed);
    expect(view.moveBoxes(bad)).toBe(false);
    expect(first.position.x).toBe(1);
  }
  expect(view.moveBoxes(tile.nodes)).toBe(true);
  expect(first.position.x).toBe(0);
  view.dispose();
});

it('packs a mix of small and large files in order with ordered progress and repeatable bytes', async () => {
  const files: [string, () => Promise<string>][] = Array.from({ length: 29 }, (_, i) => [
    'entry-' + i + '.json',
    async () => JSON.stringify({ i, data: 'x'.repeat(i === 13 ? 200000 : i * 100) }),
  ]);
  const counts: number[] = [];
  const packed = Buffer.from(await (await writeZip(files, true, (p) => counts.push(p.done))).arrayBuffer());
  const entries = unzip(packed);
  expect(Object.keys(entries)).toEqual(files.map(([path]) => path));
  expect(counts).toEqual(files.map((_, i) => i + 1));
  for (const [path, load] of files) expect(entries[path]).toBe(await load());
  expect(packed.equals(Buffer.from(await (await writeZip(files, true)).arrayBuffer()))).toBe(true);
});

it('looks up reference summaries in bounded batches, preserving document order and handling missing caches', async () => {
  let live = 0,
    peak = 0;
  class Backend extends MemoryProjectBackend {
    override async get(key: string) {
      if (!key.startsWith('cache:')) return super.get(key);
      peak = Math.max(peak, ++live);
      try {
        return await super.get(key);
      } finally {
        live--;
      }
    }
  }
  const backend = new Backend();
  const p = await new ProjectStore(backend).create('Rooms');
  await p.commit('Lay out', async (d) => {
    const music = await d.add('music', 'First', score('First'));
    for (let i = 0; i < 55; i++)
      await d.add('scene', 'Room ' + i, { version: 1, nodes: [box('block' + i)], music: projectRef('music', music) });
  });
  const expected = await p.references();
  expect(expected.length).toBeGreaterThanOrEqual(55);
  const keys = await backend.keys('cache:');
  await backend.write({ delete: keys.slice(10, 14) });
  peak = 0;
  const opened = (await new ProjectStore(backend).open(p.id)).project;
  expect(await opened.references()).toEqual(expected);
  expect(peak).toBeGreaterThan(1);
  expect(peak).toBeLessThanOrEqual(24);
});
