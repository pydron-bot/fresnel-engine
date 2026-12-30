import { readFileSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { describe, expect, it } from 'vitest';
// Load the public entry during collection, like a game using the guide's static import.
// Cold transformation of the full engine is independent of the archive round trip.
import * as publicApi from 'fresnel-engine/experimental';
import { box } from '../src/experimental/scene';
import {
  ARCHIVE_LIMITS,
  ArchiveError,
  copyWorld,
  exportWorld,
  importWorld,
  inspectArchive,
} from '../src/experimental/worldArchive';
import {
  MemoryWorldStore,
  WorldConflictError,
  contentHash,
  createWorld,
  dropStash,
  emptyTile,
  encodeTile,
  loadTile,
  openWorld,
  readStashes,
  saveWorld,
  seamErrors,
  stashSnapshot,
  tileKey,
  writeStash,
  type StudioTile,
  type WorldDocument,
  type WorldSnapshot,
} from '../src/experimental/worldTiles';
import { sampleWorld, stressWorld } from '../tools/editor/worldSamples';

const mib = (b: number) => Math.round((b / 1048576) * 100) / 100;
const gc = (globalThis as { gc?: () => void }).gc;
const sleep = (ms = 0) => new Promise((r) => setTimeout(r, ms));

async function sample() {
  const store = new MemoryWorldStore();
  const s = sampleWorld();
  await createWorld(store, s.name, s.tiles, s.spawn);
  const { doc } = (await openWorld(store))!;
  return { store, doc };
}
async function loadAll(store: MemoryWorldStore, doc: WorldDocument) {
  for (const k of doc.keys) await loadTile(store, doc, k);
}
/** Every tile's text: from the snapshot when it was in memory, otherwise from storage. */
async function textsOf(store: MemoryWorldStore, snap: WorldSnapshot) {
  const out = new Map<string, string>();
  for (const e of snap.manifest.tiles) {
    const key = tileKey(e.x, e.z);
    out.set(key, snap.texts.get(key) ?? (await store.get(`tile:${key}:${e.rev}`))!);
  }
  return out;
}
async function storedTexts(store: MemoryWorldStore) {
  const { doc } = (await openWorld(store))!;
  await loadAll(store, doc);
  return { doc, texts: new Map([...doc.tiles].map(([k, t]) => [k, encodeTile(t)])) };
}
/** An archive built from tiles the test controls, with valid checksums and digest. */
async function archiveOf(tiles: StudioTile[], spawn: [number, number] = [0, 5]) {
  const store = new MemoryWorldStore();
  const texts = new Map<string, string>();
  for (const t of tiles)
    texts.set(tileKey(t.x, t.z), JSON.stringify({ x: t.x, z: t.z, terrain: t.terrain, nodes: t.nodes }));
  const snap: WorldSnapshot = {
    manifest: {
      format: 'fresnel-world-v1',
      name: 'crafted',
      generation: 1,
      spawn,
      tiles: tiles.map((t) => {
        const text = texts.get(tileKey(t.x, t.z))!;
        return { x: t.x, z: t.z, rev: contentHash(text), bytes: text.length, nodes: t.nodes.length };
      }),
    },
    texts,
    dirty: [],
  };
  return (await exportWorld(store, snap, { compress: false })).blob;
}
const textOf = async (b: Blob) => b.text();
const blobOf = (s: string) => new Blob([s]);

describe('single-file world archives', () => {
  it('opens the showcase download as a new nine-tile world with seven gates', async () => {
    const file = readFileSync('examples/public/studio-samples/trail-gates.fworld');
    const store = new MemoryWorldStore();
    await importWorld(new Blob([Uint8Array.from(file)]), store);
    const { doc } = (await openWorld(store))!;
    await loadAll(store, doc);
    expect(doc.manifest.name).toBe('Trail Gates');
    expect(doc.tiles.size).toBe(9);
    expect(seamErrors(doc.tiles.values())).toEqual([]);
    for (let i = 1; i <= 7; i++) expect(doc.ownerOf('gate-' + i + '-beam')).toBeDefined();
  });

  it('round-trips a 256-tile world with unloaded tiles and unsaved edits', async () => {
    const n = Number(process.env.WORLD_STRESS_N ?? 16);
    const world = stressWorld(n);
    const src = new MemoryWorldStore();
    await createWorld(src, world.name, world.tiles, world.spawn);
    world.tiles.length = 0;
    const { doc } = (await openWorld(src))!;
    // Edit around the origin and leave the edits unsaved; every other tile stays in storage.
    for (const k of ['0,0', '1,0', '0,1', '1,1', '-1,0']) await loadTile(src, doc, k);
    doc.apply({ kind: 'stamp', mode: 'raise', x: 20, z: 20, radius: 6, target: 0 });
    const post = box('portable-post');
    post.position = [19.5, 0, 3];
    const child = box('portable-post-cap');
    child.parent = 'portable-post';
    child.position = [0, 1, 0];
    doc.transact(() => doc.place(post, [child]));
    doc.apply({ kind: 'move', id: 'portable-post', x: 21, y: 0, z: 3 });
    doc.apply({ kind: 'spawn', x: 22, z: 4 });
    expect(doc.dirtyKeys().length).toBeGreaterThanOrEqual(4);

    gc?.();
    const base = process.memoryUsage();
    let peakHeap = base.heapUsed,
      peakExternal = base.external + base.arrayBuffers;
    const sample = () => {
      const m = process.memoryUsage();
      peakHeap = Math.max(peakHeap, m.heapUsed);
      peakExternal = Math.max(peakExternal, m.external + m.arrayBuffers);
    };
    const snap = doc.snapshot();
    const exported = await exportWorld(src, snap, { onProgress: sample });
    const plain = await exportWorld(src, snap, { compress: false });
    const exportPeak = peakHeap - base.heapUsed;

    gc?.();
    const base2 = process.memoryUsage();
    peakHeap = base2.heapUsed;
    const dst = new MemoryWorldStore();
    const imported = await importWorld(exported.blob, dst, { onProgress: sample });
    const importPeak = peakHeap - base2.heapUsed;

    // Every tile, including the unloaded ones and the unsaved edits, arrives byte for byte.
    const expected = await textsOf(src, snap);
    const { doc: back, texts } = await storedTexts(dst);
    expect(back.keys.length).toBe(n * n);
    expect(texts).toEqual(expected);
    expect(exported.fromStore).toBe(n * n - 5);
    expect(exported.fromMemory).toBe(5);
    expect(seamErrors(back.tiles.values())).toEqual([]);
    expect(back.ownerOf('portable-post')).toBe('1,0');
    expect(back.tiles.get('1,0')!.nodes.find((n) => n.id === 'portable-post-cap')?.parent).toBe('portable-post');
    expect(back.manifest).toMatchObject({
      name: doc.manifest.name,
      spawn: [22, 4],
      generation: doc.manifest.generation,
      origin: { id: doc.manifest.id, name: doc.manifest.name, generation: doc.manifest.generation },
    });
    expect(back.manifest.id).not.toBe(doc.manifest.id);
    expect(back.manifest.tiles).toEqual(snap.manifest.tiles);
    // The source is untouched and still dirty.
    expect(doc.dirtyKeys().length).toBeGreaterThanOrEqual(4);

    const metrics = {
      machine: {
        cpu: cpus()[0]?.model,
        cores: cpus().length,
        memoryGiB: Math.round(totalmem() / 2 ** 30),
        node: process.version,
      },
      tiles: n * n,
      objects: exported.objects,
      uncompressedMiB: mib(exported.bytes),
      fileMiB: mib(exported.blob.size),
      plainFileMiB: mib(plain.blob.size),
      exportMs: Math.round(exported.ms),
      exportPlainMs: Math.round(plain.ms),
      importCheckMs: Math.round(imported.checkMs),
      importWriteMs: Math.round(imported.writeMs),
      importMs: Math.round(imported.ms),
      exportPeakHeapMiB: mib(exportPeak),
      importPeakHeapMiB: mib(importPeak),
      peakExternalMiB: mib(peakExternal - base.external - base.arrayBuffers),
      gcExposed: !!gc,
    };
    console.log('archive round trip', JSON.stringify(metrics));
    if (process.env.WORLD_ARCHIVE_OUT) writeFileSync(process.env.WORLD_ARCHIVE_OUT, JSON.stringify(metrics, null, 2));
  }, 120_000);

  it('exports the state at the moment it starts while edits and saves continue', async () => {
    const { store, doc } = await sample();
    await loadTile(store, doc, '0,0');
    await loadTile(store, doc, '1,0');
    doc.apply({ kind: 'stamp', mode: 'raise', x: 20, z: 0, radius: 4, target: 0 });
    // A stroke that is still open when the export starts is not part of it.
    doc.begin();
    doc.stamp('lower', -10, -10, 4, 0);
    const snap = doc.snapshot();
    const expected = await textsOf(store, snap);
    const get = store.get.bind(store);
    store.get = async (k) => (await sleep(1), get(k)); // a slow disk, so the export overlaps
    const running = exportWorld(store, snap);
    // Meanwhile: finish the stroke, keep editing, load more tiles and save twice.
    doc.commit();
    doc.apply({ kind: 'move', id: 'marker-post', x: 21, y: 0, z: 2 });
    await saveWorld(store, doc);
    await loadAll(store, doc);
    doc.apply({ kind: 'stamp', mode: 'paint', x: -40, z: -40, radius: 3, target: 0xff0000 });
    await saveWorld(store, doc);
    doc.apply({ kind: 'spawn', x: 5, z: 5 });
    const exported = await running;
    store.get = get;
    expect(exported.fromStore).toBe(7);
    const dst = new MemoryWorldStore();
    await importWorld(exported.blob, dst);
    const { doc: back, texts } = await storedTexts(dst);
    expect(texts).toEqual(expected);
    expect(back.ownerOf('marker-post')).toBe('0,0');
    expect(back.manifest.spawn).toEqual(snap.manifest.spawn);
    // The later edits are still in the document and unsaved where expected.
    expect(doc.headerDirty).toBe(true);
    expect(doc.ownerOf('marker-post')).toBe('1,0');
  });

  it('fails cleanly when another session replaced an unloaded tile during export', async () => {
    const { store, doc } = await sample();
    const snap = doc.snapshot();
    const other = (await openWorld(store))!.doc;
    await loadAll(store, other);
    other.apply({ kind: 'stamp', mode: 'raise', x: -40, z: -40, radius: 3, target: 0 });
    await saveWorld(store, other); // nobody else marked open: the old blob is collected
    await expect(exportWorld(store, snap)).rejects.toThrow(/replaced in storage during the export/);
  });

  it('keeps blobs a stale session still needs, so it can still export or copy', async () => {
    const { store, doc } = await sample();
    store.otherSessions = 1;
    const snap = doc.snapshot();
    const other = (await openWorld(store))!.doc;
    await loadAll(store, other);
    other.apply({ kind: 'stamp', mode: 'raise', x: -40, z: -40, radius: 3, target: 0 });
    await saveWorld(store, other);
    const exported = await exportWorld(store, snap);
    expect(exported.fromStore).toBe(9);
    // Once nobody else has the world open, the next open collects them.
    store.otherSessions = 0;
    expect((await openWorld(store))!.report.orphans).toBeGreaterThan(0);
  });
});

describe('validating imports', () => {
  async function good() {
    const { store, doc } = await sample();
    return (await exportWorld(store, doc.snapshot(), { compress: false })).blob;
  }
  async function rejects(file: Blob, pattern: RegExp) {
    const dst = new MemoryWorldStore();
    await expect(importWorld(file, dst)).rejects.toThrow(pattern);
    expect(dst.data.size).toBe(0);
    expect(dst.writes).toBe(0);
  }
  const edit = async (fn: (lines: string[]) => void) => {
    const lines = (await textOf(await good())).split('\n');
    fn(lines);
    return blobOf(lines.join('\n'));
  };

  it('accepts plain and compressed archives and reports what they hold', async () => {
    const { store, doc } = await sample();
    const gz = await exportWorld(store, doc.snapshot());
    expect(gz.compressed).toBe(true);
    expect(new Uint8Array(await gz.blob.slice(0, 2).arrayBuffer())).toEqual(new Uint8Array([0x1f, 0x8b]));
    const summary = await inspectArchive(gz.blob);
    expect(summary).toMatchObject({ name: 'Trail valley 3 × 3', tiles: 9 });
    expect(summary.objects).toBe(doc.manifest.tiles.reduce((s, t) => s + t.nodes, 0));
    expect((await importWorld(await good(), new MemoryWorldStore())).tiles).toBe(9);
  });

  it('rejects damaged tiles, truncation and edited headers without writing', async () => {
    const flip = await edit((l) => (l[3] = l[3].replace('"heights":[', '"heights":[0.001,').replace(/,[^,]+\]/, ']')));
    await rejects(flip, /damaged|bytes/);
    await rejects(
      await edit((l) => (l[2] = l[2].replace(/-?\d+\.\d+/, (v) => String(Number(v) + 1)))),
      /damaged|bytes/,
    );
    const whole = await textOf(await good());
    await rejects(blobOf(whole.slice(0, whole.length >> 1)), /not valid JSON|incomplete|damaged/);
    await rejects(await edit((l) => l.splice(l.length - 2, 1)), /incomplete/);
    await rejects(await edit((l) => l.splice(4, 1)), /not tile|incomplete|has \d+ tiles/);
    await rejects(await edit((l) => ([l[2], l[3]] = [l[3], l[2]])), /not tile/);
    await rejects(
      await edit((l) => (l[0] = l[0].replace(/"name":"[^"]*"/, '"name":"Renamed"'))),
      /header was modified/,
    );
    // Same length, one digit different: only the checksum can tell.
    const digit = await edit(
      (l) => (l[2] = l[2].replace(/("heights":\[-?\d+\.\d*)(\d)/, (_, a, d) => a + ((+d + 1) % 10))),
    );
    await rejects(digit, /checksum does not match/);
    await rejects(await edit((l) => l.push('{"x":1}')), /after the end/);
    await rejects(blobOf(''), /empty/);
    // Compressed and cut off.
    const { store, doc } = await sample();
    const gz = (await exportWorld(store, doc.snapshot())).blob;
    await rejects(gz.slice(0, gz.size - 200), /damaged or truncated|incomplete|not valid JSON/);
    const bytes = new Uint8Array(await gz.arrayBuffer());
    bytes[Math.floor(bytes.length / 2)] ^= 0xff;
    await rejects(new Blob([bytes]), /damaged|not valid JSON|incomplete|Tile/);
  });

  it('rejects unsupported versions, other formats and oversized input', async () => {
    await rejects(await edit((l) => (l[0] = l[0].replace('"version":1', '"version":3'))), /newer Fresnel/);
    await rejects(await edit((l) => (l[0] = l[0].replace('"version":1', '"version":0'))), /Invalid archive version/);
    await rejects(blobOf(JSON.stringify({ version: 1, nodes: [] })), /single scene/);
    await rejects(blobOf('PK\u0003\u0004 not a world'), /Not a Fresnel world|not valid JSON/);
    await rejects(blobOf('\u0000'.repeat(10)), /not valid JSON|Not a Fresnel/);
    const limits = { ...ARCHIVE_LIMITS };
    try {
      const file = await good();
      const header = (await file.text()).split('\n')[0];
      ARCHIVE_LIMITS.headerBytes = header.length; // × is two bytes in UTF-8
      await rejects(file, /header is too large/);
      ARCHIVE_LIMITS.headerBytes = limits.headerBytes;
      ARCHIVE_LIMITS.totalBytes = file.size - 1;
      await rejects(file, /import limit/);
      ARCHIVE_LIMITS.totalBytes = 100_000;
      await rejects(await good(), /import limit/);
      ARCHIVE_LIMITS.totalBytes = limits.totalBytes;
      ARCHIVE_LIMITS.tiles = 4;
      await rejects(await good(), /more than 4 tiles/);
      ARCHIVE_LIMITS.tiles = limits.tiles;
      ARCHIVE_LIMITS.tileBytes = 1000;
      await rejects(await good(), /Invalid tile list entry|too large/);
    } finally {
      Object.assign(ARCHIVE_LIMITS, limits);
    }
  });

  it('rejects broken references, duplicate IDs, seams, models and a spawn off the world', async () => {
    const a = emptyTile(0, 0),
      b = emptyTile(1, 0);
    const root = box('dup');
    root.position = [1, 0, 1];
    a.nodes.push(root);
    const twin = box('dup');
    twin.position = [41, 0, 1];
    b.nodes.push(twin);
    await rejects(await archiveOf([a, b]), /appears more than once/);

    const c = emptyTile(0, 0);
    const orphan = box('orphan');
    orphan.parent = 'missing';
    c.nodes.push(orphan);
    await rejects(await archiveOf([c]), /hierarchy/);

    const d = emptyTile(0, 0),
      e = emptyTile(1, 0);
    d.terrain.heights[10 * 65 + 64] = 2;
    await rejects(await archiveOf([d, e]), /does not meet at the border of tiles 0,0 and 1,0/);

    const f = emptyTile(0, 0);
    const model = box('m');
    model.model = 'tree.glb';
    f.nodes.push(model);
    await rejects(await archiveOf([f]), /model the file does not contain/);

    const g = emptyTile(0, 0);
    const outside = box('outside');
    outside.position = [30, 0, 0];
    g.nodes.push(outside);
    await rejects(await archiveOf([g]), /outside tile/);

    await rejects(await archiveOf([emptyTile(0, 0)], [100, 0]), /spawn point is not on a tile/);
    const ok = await archiveOf([emptyTile(0, 0), emptyTile(1, 0)]);
    expect((await importWorld(ok, new MemoryWorldStore())).tiles).toBe(2);
  });
});

describe('interrupted imports', () => {
  it('leaves no world, and removes partial data, when storage fails part-way', async () => {
    const { store, doc } = await sample();
    const file = (await exportWorld(store, doc.snapshot())).blob;
    for (let failAfter = 0; failAfter <= 9; failAfter++) {
      const dst = new MemoryWorldStore();
      dst.failAfter = failAfter;
      await expect(importWorld(file, dst, { batch: 2 })).rejects.toThrow(/Simulated/);
      expect(dst.data.size).toBe(0);
      expect(await openWorld(dst)).toBeUndefined();
    }
    // The source world never changes.
    expect((await openWorld(store))!.doc.manifest.generation).toBe(doc.manifest.generation);
  });

  it('is not a world after a crash, even when nothing could be cleaned up', async () => {
    const { store, doc } = await sample();
    const file = (await exportWorld(store, doc.snapshot())).blob;
    const dst = new MemoryWorldStore();
    dst.failAfter = 5;
    dst.delete = async () => {
      throw Error('Tab closed');
    };
    await expect(importWorld(file, dst, { batch: 2 })).rejects.toThrow(/Simulated/);
    expect(dst.data.size).toBeGreaterThan(0);
    expect(dst.data.has('manifest')).toBe(false);
    expect(await openWorld(dst)).toBeUndefined();
  });

  it('can be cancelled while checking or writing', async () => {
    const { store, doc } = await sample();
    const file = (await exportWorld(store, doc.snapshot())).blob;
    for (const phase of ['check', 'write']) {
      const ctrl = new AbortController();
      const dst = new MemoryWorldStore();
      const run = importWorld(file, dst, {
        batch: 1,
        signal: ctrl.signal,
        onProgress: (p) => p.phase === phase && p.done === 4 && ctrl.abort(),
      });
      await expect(run).rejects.toThrow(/abort/i);
      expect(dst.data.size).toBe(0);
    }
  });

  it('refuses to import into a slot that already holds data', async () => {
    const { store, doc } = await sample();
    const file = (await exportWorld(store, doc.snapshot())).blob;
    const before = new Map(store.data);
    await expect(importWorld(file, store)).rejects.toThrow(/empty world slot/);
    expect(store.data).toEqual(before);
  });
});

describe('two sessions saving one world', () => {
  async function twoTabs() {
    const { store } = await sample();
    const a = (await openWorld(store))!.doc,
      b = (await openWorld(store))!.doc;
    await loadAll(store, a);
    await loadAll(store, b);
    return { store, a, b };
  }
  it('commits the first save and refuses the second without losing its edits', async () => {
    const { store, a, b } = await twoTabs();
    a.apply({ kind: 'stamp', mode: 'raise', x: -40, z: -40, radius: 3, target: 0 });
    b.apply({ kind: 'move', id: 'marker-post', x: 21, y: 0, z: 2 });
    const bText = encodeTile(b.tiles.get('1,0')!);
    const ga = (await saveWorld(store, a)).generation;
    const writes = store.writes;
    const err = await saveWorld(store, b).catch((e) => e);
    expect(err).toBeInstanceOf(WorldConflictError);
    expect(err.current.generation).toBe(ga);
    expect(store.writes).toBe(writes); // detected before writing anything
    expect(b.dirtyKeys().sort()).toEqual(['0,0', '1,0']);
    expect(encodeTile(b.tiles.get('1,0')!)).toBe(bText);
    // Save a copy: B's view of the world, with its edits, as a new world.
    const copy = new MemoryWorldStore();
    await copyWorld(store, b.snapshot(), copy, { name: 'copy' });
    const { doc: c } = (await openWorld(copy))!;
    await loadAll(copy, c);
    expect(c.ownerOf('marker-post')).toBe('1,0');
    expect(seamErrors(c.tiles.values())).toEqual([]);
    // Reload: a fresh open shows A's edit and not B's.
    const { doc: r } = (await openWorld(store))!;
    await loadAll(store, r);
    expect(r.ownerOf('marker-post')).toBe('0,0');
    expect(r.manifest.generation).toBe(ga);
  });

  it('lets exactly one of two simultaneous saves commit', async () => {
    for (const locked of [true, false]) {
      const { store, a, b } = await twoTabs();
      if (!locked) {
        // A store with no lock: only the atomic manifest compare-and-set separates the writers.
        (store as { exclusive?: unknown }).exclusive = undefined;
        const put = store.put.bind(store);
        store.put = async (k, v) => (await sleep(1), put(k, v));
      }
      a.apply({ kind: 'stamp', mode: 'raise', x: -40, z: -40, radius: 3, target: 0 });
      b.apply({ kind: 'stamp', mode: 'lower', x: 40, z: 40, radius: 3, target: 0 });
      const results = await Promise.allSettled([saveWorld(store, a), saveWorld(store, b)]);
      const won = results.filter((r) => r.status === 'fulfilled');
      const lost = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
      expect(won.length).toBe(1);
      expect(lost[0].reason).toBeInstanceOf(WorldConflictError);
      const loser = results[0].status === 'rejected' ? a : b;
      expect(loser.dirtyKeys().length).toBe(1);
      expect(await store.get('pending')).toBeUndefined();
      // The committed world is complete and holds no blobs from the loser.
      const { doc } = (await openWorld(store))!;
      expect(doc.manifest.generation).toBe(2);
      const live = new Set(doc.manifest.tiles.map((t) => `tile:${tileKey(t.x, t.z)}:${t.rev}`));
      expect(new Set(await store.keys('tile:'))).toEqual(live);
      await loadAll(store, doc);
      expect(seamErrors(doc.tiles.values())).toEqual([]);
    }
  });

  it('detects a reset world even when its generation matches', async () => {
    const { store, a } = await twoTabs();
    const s = sampleWorld();
    await createWorld(store, s.name, s.tiles, s.spawn); // generation 1 again, new id
    expect((await openWorld(store))!.doc.manifest.generation).toBe(a.manifest.generation);
    a.apply({ kind: 'spawn', x: 1, z: 1 });
    await expect(saveWorld(store, a)).rejects.toBeInstanceOf(WorldConflictError);
  });

  it('keeps conflicting edits in a stash that survives the tab and later saves', async () => {
    const { store, a, b } = await twoTabs();
    store.otherSessions = 1; // both tabs are open
    a.apply({ kind: 'stamp', mode: 'raise', x: -40, z: -40, radius: 3, target: 0 });
    await saveWorld(store, a);
    b.apply({ kind: 'move', id: 'marker-post', x: 21, y: 0, z: 2 });
    await expect(saveWorld(store, b)).rejects.toBeInstanceOf(WorldConflictError);
    await writeStash(store, b, 'tab-b', 'conflict');
    // Tab B closes. Tab A keeps saving; B's base blobs survive because the stash names them.
    store.otherSessions = 0;
    a.apply({ kind: 'stamp', mode: 'raise', x: 40, z: 0, radius: 3, target: 0 });
    a.apply({ kind: 'stamp', mode: 'raise', x: 0, z: 40, radius: 3, target: 0 });
    await saveWorld(store, a);
    expect((await openWorld(store))!.report.orphans).toBe(0);
    const [stash] = await readStashes(store);
    expect(stash.session).toBe('tab-b');
    expect(stash.texts.map(([k]) => k).sort()).toEqual(['0,0', '1,0']);
    const copy = new MemoryWorldStore();
    await copyWorld(store, stashSnapshot(stash), copy);
    const { doc: c } = (await openWorld(copy))!;
    await loadAll(copy, c);
    expect(c.ownerOf('marker-post')).toBe('1,0');
    expect(seamErrors(c.tiles.values())).toEqual([]);
    // Neither A's later edits nor its first one leak into B's copy.
    expect(encodeTile(c.tiles.get('-1,-1')!)).toBe(encodeTile(b.tiles.get('-1,-1')!));
    await dropStash(store, 'tab-b');
    expect((await openWorld(store))!.report.orphans).toBeGreaterThan(0);
  });

  it('leaves a live save alone when the store cannot lock across tabs', async () => {
    const { store, a } = await twoTabs();
    Object.assign(store, { exclusive: undefined, sharedLock: false });
    let opened: Awaited<ReturnType<typeof openWorld>>;
    const putAll = async (entries: [string, string][]) => {
      // Another tab opens the world while this save is between its journal and its commit.
      await store.put(...entries[0]);
      opened = await openWorld(store);
      for (const [k, v] of entries.slice(1)) await store.put(k, v);
    };
    Object.assign(store, { putAll });
    a.apply({ kind: 'stamp', mode: 'raise', x: 20, z: 0, radius: 4, target: 0 });
    await saveWorld(store, a);
    expect(opened!.report).toEqual({ recovery: 'none', orphans: 0 });
    const { doc } = (await openWorld(store))!;
    await loadAll(store, doc); // every committed tile is still there
    expect(doc.manifest.generation).toBe(2);
    // A journal older than LIVE_JOURNAL_MS is a dead tab's and is recovered as usual.
    const old = JSON.parse((await store.get('manifest'))!);
    old.generation = 3;
    old.savedAt = new Date(Date.now() - 10 * 60_000).toISOString();
    old.tiles[0].rev = 'missing';
    await store.put('pending', JSON.stringify(old));
    expect((await openWorld(store))!.report.recovery).toBe('rolled-back');
  });

  it('does not roll a journal over another commit made while recovery verifies the blobs', async () => {
    const { store } = await twoTabs();
    Object.assign(store, { exclusive: undefined, sharedLock: false });
    const base = JSON.parse((await store.get('manifest'))!);
    const journal = { ...base, name: 'older', generation: 2, savedAt: new Date(0).toISOString() };
    const winner = { ...journal, name: 'winner' };
    await store.put('pending', JSON.stringify(journal));
    const get = store.get.bind(store);
    let raced = false;
    store.get = async (key: string) => {
      if (key.startsWith('tile:') && !raced) {
        raced = true;
        await store.put('manifest', JSON.stringify(winner));
        await store.put('pending', 'newer save');
      }
      return get(key);
    };
    const opened = await openWorld(store);
    expect(raced).toBe(true);
    expect(opened!.doc.manifest.name).toBe('winner');
    expect(await get('pending')).toBe('newer save');
  });

  it('finishes or discards a crashed tab’s save before checking the generation', async () => {
    for (const complete of [false, true]) {
      const { store, a, b } = await twoTabs();
      a.apply({ kind: 'stamp', mode: 'raise', x: 20, z: 0, radius: 4, target: 0 });
      // Tab A dies after its journal and blobs (complete) or after one blob (incomplete).
      store.failAfter = complete ? 3 : 2;
      await expect(saveWorld(store, a)).rejects.toThrow(/Simulated/);
      expect(await store.get('pending')).toBeDefined();
      b.apply({ kind: 'stamp', mode: 'lower', x: -40, z: 40, radius: 3, target: 0 });
      if (complete) {
        // A's save is finished on its behalf, so B is now behind and must not overwrite it.
        await expect(saveWorld(store, b)).rejects.toBeInstanceOf(WorldConflictError);
        expect((await openWorld(store))!.doc.manifest.generation).toBe(2);
      } else {
        expect((await saveWorld(store, b)).generation).toBe(2);
      }
      expect(await store.get('pending')).toBeUndefined();
    }
  });
});

describe('guide example for files and two writers', () => {
  it('runs as written in docs/roadmap/studio-worlds.md', async () => {
    const {
      MemoryWorldStore,
      WorldConflictError,
      createWorld,
      emptyTile,
      exportWorld,
      importWorld,
      openWorld,
      saveWorld,
    } = publicApi;
    const store = new MemoryWorldStore();
    await createWorld(store, 'Two tiles', [emptyTile(0, 0), emptyTile(1, 0)], [0, 5]);
    const { doc } = (await openWorld(store))!;
    const file = await exportWorld(store, doc.snapshot());
    const copy = new MemoryWorldStore();
    const imported = await importWorld(file.blob, copy);
    expect(imported.tiles).toBe(2);
    expect(file.fileName).toBe('Two-tiles.fworld');
    const a = (await openWorld(store))!.doc,
      b = (await openWorld(store))!.doc;
    a.apply({ kind: 'spawn', x: 1, z: 1 });
    b.apply({ kind: 'spawn', x: 2, z: 2 });
    await saveWorld(store, a);
    let caught: unknown;
    try {
      await saveWorld(store, b);
    } catch (e) {
      if (!(e instanceof WorldConflictError)) throw e;
      caught = e;
    }
    expect(caught).toBeInstanceOf(WorldConflictError);
    expect(b.headerDirty).toBe(true);
  });
});
