import { changedObjects } from '../examples/studio/project/versionCard';
import { expect, it } from 'vitest';
import {
  MemoryProjectBackend,
  ProjectStore,
  type ProjectWrite,
  type GameProject,
} from '../src/experimental/projectStore';
import {
  keepVersion,
  nameVersion,
  inspectVersion,
  bringBack,
  listVersions,
  versionKey,
  versionHour,
  retainedFiles,
} from '../src/experimental/projectVersions';
import { textKey } from '../src/experimental/projectRecords';
import { box } from '../src/experimental/scene';
import { writeProjectArchive, readProjectArchive } from '../src/experimental/projectArchive';

const card = async () => ({ picture: '', changes: 'Layout' });
const snap = (p: GameProject, reason: 'Play' | 'Export' | 'Hour' | 'Manual' = 'Play', t = Date.now()) =>
  keepVersion(p, reason, card, t);
async function yard(db = new MemoryProjectBackend()) {
  const store = new ProjectStore(db);
  const p = await store.create('Yard');
  let doc = '';
  await p.commit('Morning', async (d) => {
    doc = await d.add('scene', 'Morning', { version: 1, nodes: [box('cottage')] });
    await d.addAsset('data', 'Flag', new Uint8Array([1, 2, 3]).buffer, 'bin');
  });
  return { db, p, store, doc };
}
const change = (p: GameProject, name: string) =>
  p.commit('Change name', (d) => {
    d.manifest.name = name;
  });
it('shares content with undo, and retains a named scene through collection, 51 edits, close, restore, undo and redo', async () => {
  const { db, p, store, doc } = await yard();
  const initial = await snap(p);
  await nameVersion(p, initial!.id, 'Morning');
  const files = await retainedFiles(db, p.id);
  await snap(p, 'Export');
  expect(await retainedFiles(db, p.id)).toEqual(files);
  const h = p.manifest.documents[doc].hash;
  for (let i = 0; i < 51; i++)
    await p.commit('Change', async (d) => d.write(doc, { version: 1, nodes: [box('shed' + i)] }));
  const fresh = (await store.open(p.id)).project;
  expect(await fresh.text(doc)).toContain('shed50');
  expect(await db.get(textKey(p.id, h))).toBeDefined();
  expect(await bringBack(fresh, initial!.id)).toBe(true);
  expect(fresh.undoLabel).toBe('Bring back Morning');
  expect(await fresh.text(doc)).toContain('cottage');
  expect(await fresh.undo()).toBe(true);
  expect(await fresh.text(doc)).toContain('shed50');
  expect(await fresh.redo()).toBe(true);
  expect(await fresh.text(doc)).toContain('cottage');
  expect(await bringBack(fresh, initial!.id)).toBe(false);
  await store.purge(p.id);
  expect(await db.get(versionKey(p.id))).toBeUndefined();
});
it('exports a checkpoint without moving the cursor or borrowing newer contents', async () => {
  const { p } = await yard();
  const saved = await snap(p);
  await change(p, 'Now');
  const cursor = p.commitId;
  const { blob } = await inspectVersion(p, saved!.id, (c) => writeProjectArchive(c));
  const exported = await readProjectArchive(blob);
  expect(exported.manifest.name).toBe('Yard');
  expect(await exported.asset(Object.keys(exported.manifest.assets)[0])).toEqual(new Uint8Array([1, 2, 3]).buffer);
  expect(p.manifest.name).toBe('Now');
  expect(p.commitId).toBe(cursor);
});
it('takes a checkpoint for each Play and export, only one per active hour and none for idle time', async () => {
  const { p } = await yard();
  await snap(p, 'Play', 0);
  await snap(p, 'Play', 1);
  await snap(p, 'Export', 2);
  expect(await snap(p, 'Hour', versionHour + 3)).toBeUndefined();
  await change(p, 'Day');
  expect(await snap(p, 'Hour', versionHour)).toBeUndefined();
  expect(await snap(p, 'Hour', 2 * versionHour)).toBeTruthy();
  expect((await listVersions(p)).items.map((v) => v.reason)).toEqual(['Hour', 'Export', 'Play', 'Play']);
});
it('keeps named versions in the last 30 and refuses to evict one for a newer automatic checkpoint', async () => {
  const { p } = await yard();
  const first = await snap(p);
  await nameVersion(p, first!.id, 'Start');
  const second = await snap(p);
  for (let i = 0; i < 30; i++) await snap(p);
  const list = await listVersions(p);
  expect(list.items).toHaveLength(30);
  expect(list.items.at(-1)?.id).toBe(first!.id);
  await expect(bringBack(p, second!.id)).rejects.toThrow(/no longer/);
  for (const v of list.items) await nameVersion(p, v.id, 'Stay');
  await expect(snap(p)).rejects.toThrow(/unpin/);
  await nameVersion(p, first!.id, '');
  await snap(p);
  expect((await listVersions(p)).items.some((v) => v.id === first!.id)).toBe(false);
});
it('refuses stale restores, even if a second tab wins between the check and the atomic write', async () => {
  class Race extends MemoryProjectBackend {
    before?: () => Promise<unknown>;
    override async write(batch: ProjectWrite) {
      if (this.before && batch.expect?.key.startsWith('head:')) {
        const action = this.before;
        this.before = undefined;
        await action();
      }
      return super.write(batch);
    }
  }
  const db = new Race();
  const { p } = await yard(db);
  const v = await snap(p);
  await change(p, 'Here');
  const other = (await new ProjectStore(new MemoryProjectBackend(db.data)).open(p.id)).project;
  db.before = () => change(other, 'Other tab');
  await expect(bringBack(p, v!.id)).rejects.toThrow(/another tab/);
  await expect(bringBack(p, v!.id)).rejects.toThrow(/another tab/);
  await p.refresh();
  expect(p.manifest.name).toBe('Other tab');
});
it('leaves the head intact if a historic file is damaged', async () => {
  const { db, p, doc } = await yard();
  const v = await snap(p);
  const key = textKey(p.id, p.manifest.documents[doc].hash);
  await p.commit('Different scene', (d) => d.write(doc, { version: 1, nodes: [] }));
  db.data.set(key, '{}');
  const current = p.commitId;
  await expect(bringBack(p, v!.id)).rejects.toThrow(/damaged/);
  expect(p.commitId).toBe(current);
});
it('puts the newest save first under quota pressure, and keeps the named version', async () => {
  class Tight extends MemoryProjectBackend {
    tight = false;
    override async write(batch: ProjectWrite) {
      if (this.tight && batch.put?.some(([k]) => k.startsWith('journal:'))) {
        this.tight = false;
        throw new DOMException('Full', 'QuotaExceededError');
      }
      return super.write(batch);
    }
  }
  const db = new Tight();
  const { p } = await yard(db);
  const early = await snap(p);
  await nameVersion(p, early!.id, 'Keep');
  await change(p, 'Later');
  await snap(p);
  db.tight = true;
  const result = await change(p, 'Newest');
  expect(result.notes.join()).toMatch(/Storage/);
  expect(p.manifest.name).toBe('Newest');
  expect((await listVersions(p)).items.map((v) => v.name)).toEqual(['Keep']);
});

it('counts shared binary data once and retires old versions at 50 MiB before 30 entries', async () => {
  const { p } = await yard();
  const payload = new Uint8Array(26 * 1024 * 1024);
  let file = '';
  await p.commit('First reel', async (d) => {
    file = await d.addAsset('data', 'Movie', payload.buffer, 'bin');
  });
  const before = await snap(p);
  await snap(p);
  const pair = await listVersions(p);
  expect(pair.items.length).toBe(2);
  expect(pair.bytes).toBeGreaterThan(payload.byteLength);
  expect(pair.bytes).toBeLessThan(27 * 1024 * 1024);
  payload[0] = 2;
  await p.commit('Second reel', (d) => d.replaceAsset(file, payload.buffer, 'bin'));
  const now = await snap(p);
  expect((await listVersions(p)).items.map((v) => v.id)).toEqual([now!.id]);
  await expect(bringBack(p, before!.id)).rejects.toThrow(/no longer/);
  expect(await p.undo()).toBe(true);
  expect(new Uint8Array(await p.asset(file))[0]).toBe(0);
});

it('describes meaningful object changes by stable ID even if the rows change order', () => {
  const cottage = { ...box('cottage'), name: 'Cottage' };
  const tree = { ...box('tree'), prop: 'pine' };
  const nodes = [{ ...cottage, rotation: [0, 1, 0, 0] }, tree, { ...tree, id: 'other' }];
  expect(changedObjects({ nodes: [cottage] }, { nodes })).toEqual(['Cottage turned', '2 trees added']);
  expect(changedObjects({ nodes }, { nodes: [...nodes].reverse() })).toEqual([]);
});
