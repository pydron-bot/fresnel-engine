import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { box, type SceneNode } from '../src/experimental/scene';
import { exportProject } from '../src/experimental/project';
import { ARCHIVE_LIMITS, copyWorld, exportWorld, importWorld, inspectArchive } from '../src/experimental/worldArchive';
import {
  ASSET_LIMITS,
  AssetError,
  assetId,
  assetKey,
  contentAddressProject,
  decodeAsset,
  encodeAsset,
  nodeAssets,
  sha256Sync,
  verifyAsset,
} from '../src/experimental/worldAssets';
import {
  MemoryWorldStore,
  WorldConflictError,
  createWorld,
  emptyTile,
  loadAsset,
  loadTile,
  openWorld,
  readStashes,
  saveWorld,
  sceneFromTile,
  stageAsset,
  stashSnapshot,
  tileKey,
  worldFromScene,
  writeStash,
  type StudioTile,
  type WorldDocument,
} from '../src/experimental/worldTiles';
import { WorldRuntime } from '../src/experimental/worldRuntime';
import { ModelResidency } from '../tools/editor/worldModels';
import { fittedCollider, modelWorld } from '../tools/editor/worldSamples';

const WINDMILL = 'examples/public/studio-samples/trail-windmill.glb';
const windmill = () => {
  const b = readFileSync(WINDMILL);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
/** A different but equally valid GLB: one node renamed, same length. */
function variant(i: number) {
  const bytes = new Uint8Array(windmill());
  const text = new TextDecoder().decode(bytes.subarray(20, 20 + new DataView(bytes.buffer).getUint32(12, true)));
  const at = text.indexOf('"Base"');
  bytes.set(new TextEncoder().encode(String(i % 10)), 20 + at + 4);
  bytes.set(new TextEncoder().encode(String.fromCharCode(97 + Math.floor(i / 10))), 20 + at + 3);
  return bytes.buffer as ArrayBuffer;
}
/** A valid GLB padded with an unused `size`-byte buffer: large data, tiny geometry. */
function large(size: number) {
  const src = Buffer.from(windmill());
  const jl = src.readUInt32LE(12);
  const json = JSON.parse(src.toString('utf8', 20, 20 + jl));
  const bin = src.subarray(28 + jl, 28 + jl + src.readUInt32LE(20 + jl));
  const pad = Buffer.alloc(size).map((_, i) => (i * 131) & 255);
  const body = Buffer.concat([bin, pad, Buffer.alloc((4 - ((bin.length + size) % 4)) % 4)]);
  json.buffers[0].byteLength = body.length;
  let js = Buffer.from(JSON.stringify(json));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
  const out = Buffer.alloc(28 + js.length + body.length);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(js.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  js.copy(out, 20);
  out.writeUInt32LE(body.length, 20 + js.length);
  out.writeUInt32LE(0x004e4942, 24 + js.length);
  body.copy(out, 28 + js.length);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.length) as ArrayBuffer;
}
const textOf = async (b: Blob) => {
  const head = new Uint8Array(await b.slice(0, 2).arrayBuffer());
  const stream = head[0] === 0x1f ? b.stream().pipeThrough(new DecompressionStream('gzip')) : b.stream();
  return new Response(stream).text();
};
const mib = (b: number) => Math.round((b / 1048576) * 100) / 100;
const heap = () => process.memoryUsage().heapUsed;

function modelNode(id: string, model: string, x: number, z: number, extra: Partial<SceneNode> = {}): SceneNode {
  const n = box(id);
  n.model = model;
  n.name = id;
  n.position = [x, 0, z];
  return Object.assign(n, extra);
}
async function emptyWorld(keys: [number, number][] = [[0, 0], [1, 0], [0, 1], [1, 1]]) {
  const store = new MemoryWorldStore();
  await createWorld(store, 'Models', keys.map(([x, z]) => emptyTile(x, z)), [0, 5]);
  const { doc } = (await openWorld(store))!;
  for (const k of doc.keys) await loadTile(store, doc, k);
  return { store, doc };
}
async function loadAll(store: MemoryWorldStore, doc: WorldDocument) {
  for (const k of doc.keys) await loadTile(store, doc, k);
}
const assetKeys = (store: MemoryWorldStore) => store.keys('asset:');

describe('model assets', () => {
  it('names a model by the SHA-256 of its bytes, with and without WebCrypto', async () => {
    for (const size of [0, 1, 55, 56, 63, 64, 65, 1000, 100_003]) {
      const bytes = new Uint8Array(size).map((_, i) => (i * 31 + size) & 255);
      expect(sha256Sync(bytes)).toBe(createHash('sha256').update(bytes).digest('hex'));
      expect(encodeAsset(bytes)).toBe(Buffer.from(bytes).toString('base64'));
      expect(new Uint8Array(decodeAsset(encodeAsset(bytes)))).toEqual(bytes);
    }
    const glb = windmill();
    expect(await assetId(glb)).toBe('glb-' + createHash('sha256').update(new Uint8Array(glb)).digest('hex'));
    expect(await verifyAsset(glb)).toBe(await assetId(glb));
  });

  it('stores, loads and archives a multi-megabyte model', async () => {
    const glb = large(9 << 20);
    const text = encodeAsset(glb);
    expect(text).toBe(Buffer.from(glb).toString('base64'));
    const same = (a: ArrayBuffer, b: ArrayBuffer) => Buffer.from(a).equals(Buffer.from(b));
    expect(same(decodeAsset(text), glb)).toBe(true);
    expect(() => decodeAsset(text.slice(0, 1000) + '*' + text.slice(1001))).toThrow(/not valid base64/);
    const { store, doc } = await emptyWorld();
    const { entry } = await stageAsset(store, doc, 'large.glb', glb);
    doc.apply({ kind: 'place', node: modelNode('big', entry.id, 1, 1) });
    await saveWorld(store, doc);
    expect(same(await loadAsset(store, doc, entry.id), glb)).toBe(true);
    const file = await exportWorld(store, doc.snapshot());
    const dst = new MemoryWorldStore();
    expect((await importWorld(file.blob, dst)).assetBytes).toBe(glb.byteLength);
    expect(await dst.get(assetKey(entry.id))).toBe(text);
  }, 60_000);

  it('refuses files that are not self-contained GLBs, damaged data and oversized models', async () => {
    await expect(verifyAsset(new TextEncoder().encode('{"asset":{}}').buffer as ArrayBuffer)).rejects.toThrow(
      /Not a supported GLB/,
    );
    const truncated = windmill().slice(0, 4000);
    await expect(verifyAsset(truncated)).rejects.toThrow(/Not a supported GLB/);
    // A GLB whose buffer lives in another file.
    const raw = JSON.stringify({ asset: { version: '2.0' }, buffers: [{ uri: 'mesh.bin', byteLength: 12 }] });
    const json = new TextEncoder().encode(raw.padEnd(Math.ceil(raw.length / 4) * 4, ' '));
    const external = new Uint8Array(20 + json.length);
    const v = new DataView(external.buffer);
    v.setUint32(0, 0x46546c67, true);
    v.setUint32(4, 2, true);
    v.setUint32(8, external.length, true);
    v.setUint32(12, json.length, true);
    v.setUint32(16, 0x4e4f534a, true);
    external.set(json, 20);
    await expect(verifyAsset(external.buffer)).rejects.toThrow(/Embedded binary assets only/);
    await expect(verifyAsset(windmill(), 'glb-' + '0'.repeat(64))).rejects.toThrow(/checksum/);
    const limit = ASSET_LIMITS.assetBytes;
    ASSET_LIMITS.assetBytes = 1000;
    try {
      await expect(verifyAsset(windmill())).rejects.toThrow(/larger than/);
    } finally {
      ASSET_LIMITS.assetBytes = limit;
    }
  });
});

describe('models in tiled worlds', () => {
  it('stores a model once however many objects and tiles use it', async () => {
    const { store, doc } = await emptyWorld();
    const a = await stageAsset(store, doc, 'windmill.glb', windmill());
    const again = await stageAsset(store, doc, 'copy of windmill.glb', windmill());
    expect(again.duplicate).toBe(true);
    expect(again.entry.id).toBe(a.entry.id);
    expect(again.entry.name).toBe('windmill.glb');
    doc.transact(() => {
      doc.place(modelNode('m1', a.entry.id, 1, 1));
      doc.place(modelNode('m2', a.entry.id, 41, 1));
      doc.place(modelNode('m3', a.entry.id, 3, 2));
    });
    await saveWorld(store, doc);
    expect(doc.manifest.assets).toEqual([{ id: a.entry.id, name: 'windmill.glb', bytes: windmill().byteLength }]);
    expect(doc.manifest.tiles.find((e) => e.x === 0 && e.z === 0)!.assets).toEqual([a.entry.id]);
    expect(doc.manifest.tiles.find((e) => e.x === 1 && e.z === 0)!.assets).toEqual([a.entry.id]);
    expect(doc.manifest.tiles.find((e) => e.x === 0 && e.z === 1)!.assets).toBeUndefined();
    expect(await assetKeys(store)).toEqual([assetKey(a.entry.id)]);
    expect(doc.pendingAssets.size).toBe(0);
    // Unknown models cannot be placed.
    expect(() => doc.apply({ kind: 'place', node: modelNode('m4', 'glb-' + 'f'.repeat(64), 2, 2) })).toThrow(AssetError);
  });

  it('keeps worlds without models in the layout they had before', async () => {
    const { store, doc } = await emptyWorld();
    doc.apply({ kind: 'place', node: box('plain') });
    await saveWorld(store, doc);
    const text = (await store.get('manifest'))!;
    expect(text).not.toContain('assets');
    const file = await exportWorld(store, doc.snapshot(), { compress: false });
    const header = JSON.parse((await file.blob.text()).split('\n')[0]);
    expect(header.version).toBe(1);
    expect(header.assets).toBeUndefined();
    expect(file.assets).toBe(0);
  });

  it('keeps IDs, transforms, children and colliders when a model crosses a border, through undo and reopen', async () => {
    const { store, doc } = await emptyWorld();
    const { entry } = await stageAsset(store, doc, 'windmill.glb', windmill());
    const collider = fittedCollider(windmill())!;
    const turn = 0.7;
    const root = modelNode('mill', entry.id, 19.5, 3, {
      rotation: [0, Math.sin(turn / 2), 0, Math.cos(turn / 2)],
      scale: [1.3, 1.3, 1.3],
      collider,
    });
    const child = box('mill-flag');
    child.parent = 'mill';
    child.position = [0, 3.6, 0];
    child.scale = [0.1, 0.4, 0.02];
    doc.transact(() => doc.place(root, [child]));
    await saveWorld(store, doc);
    const before = structuredClone(doc.node('mill'));

    doc.apply({ kind: 'move', id: 'mill', x: 21, y: 0.5, z: 3 });
    expect(doc.ownerOf('mill')).toBe('1,0');
    const moved = doc.tiles.get('1,0')!.nodes;
    expect(moved.map((n) => n.id).sort()).toEqual(['mill', 'mill-flag']);
    const after = doc.node('mill')!;
    expect(after.rotation).toEqual(before!.rotation);
    expect(after.scale).toEqual(before!.scale);
    expect(after.collider).toEqual(collider);
    expect(after.model).toBe(entry.id);
    expect(moved.find((n) => n.id === 'mill-flag')!.parent).toBe('mill');

    await saveWorld(store, doc);
    expect(doc.manifest.tiles.find((e) => e.x === 0 && e.z === 0)!.assets).toBeUndefined();
    expect(doc.manifest.tiles.find((e) => e.x === 1 && e.z === 0)!.assets).toEqual([entry.id]);
    expect(doc.manifest.assets?.map((a) => a.id)).toEqual([entry.id]);

    doc.undo();
    expect(doc.ownerOf('mill')).toBe('0,0');
    expect(doc.node('mill')).toEqual(before);
    doc.redo();
    expect(doc.ownerOf('mill')).toBe('1,0');
    doc.undo();
    await saveWorld(store, doc);

    const reopened = (await openWorld(store))!.doc;
    await loadAll(store, reopened);
    expect(reopened.node('mill')).toEqual(before);
    expect(reopened.ownerOf('mill')).toBe('0,0');
    expect(reopened.tiles.get('0,0')!.nodes.find((n) => n.id === 'mill-flag')!.parent).toBe('mill');
    expect(await loadAsset(store, reopened, entry.id)).toEqual(windmill());
    // The blob was written once and never rewritten by the moves.
    expect(await assetKeys(store)).toEqual([assetKey(entry.id)]);
  });

  it('drops an unused model from the manifest, brings it back on undo and collects it on a later open', async () => {
    const { store, doc } = await emptyWorld();
    const { entry } = await stageAsset(store, doc, 'windmill.glb', windmill());
    doc.apply({ kind: 'place', node: modelNode('m', entry.id, 1, 1) });
    await saveWorld(store, doc);
    doc.apply({ kind: 'remove', id: 'm' });
    await saveWorld(store, doc);
    expect(doc.manifest.assets).toBeUndefined();
    // This document still knows it, so undo works without the file.
    expect(await assetKeys(store)).toEqual([assetKey(entry.id)]);
    doc.undo();
    await saveWorld(store, doc);
    expect(doc.manifest.assets?.length).toBe(1);
    doc.redo();
    await saveWorld(store, doc);
    const { report } = (await openWorld(store))!;
    expect(report.orphans).toBe(1);
    expect(await assetKeys(store)).toEqual([]);
  });

  it('collects a model whose import was interrupted before any save', async () => {
    const { store, doc } = await emptyWorld();
    await stageAsset(store, doc, 'windmill.glb', windmill());
    doc.apply({ kind: 'place', node: modelNode('m', (await assetId(windmill()))!, 1, 1) });
    // The tab dies here: the blob is written, no save listed it.
    expect((await assetKeys(store)).length).toBe(1);
    const { report, doc: next } = (await openWorld(store))!;
    expect(report.orphans).toBe(1);
    expect(await assetKeys(store)).toEqual([]);
    await loadAll(store, next);
    expect(next.node('m')).toBeUndefined();
  });

  it('writes a model before the commit that names it, and recovers an interrupted save either way', async () => {
    const { store, doc } = await emptyWorld();
    const glb = windmill();
    const { entry } = await stageAsset(store, doc, 'windmill.glb', glb);
    await store.delete(assetKey(entry.id)); // as if the import write never reached storage
    doc.apply({ kind: 'place', node: modelNode('m', entry.id, 1, 1) });
    // pending, then the model, then the tile: stop after the model.
    store.failAfter = 2;
    await expect(saveWorld(store, doc)).rejects.toThrow(/Simulated/);
    expect(await store.get('pending')).toBeDefined();
    const back = (await openWorld(store))!;
    expect(back.report.recovery).toBe('rolled-back');
    expect(back.doc.manifest.assets).toBeUndefined();
    expect(await assetKeys(store)).toEqual([]); // the half-written save's model is swept
    // The same document retries and writes it again from memory.
    await saveWorld(store, doc);
    expect(await assetKeys(store)).toEqual([assetKey(entry.id)]);

    // A journal whose model and tiles all exist rolls forward.
    doc.apply({ kind: 'place', node: modelNode('m2', (await stageAsset(store, doc, 'v.glb', variant(1))).entry.id, 2, 2) });
    store.failAfter = 2; // pending, tile 0,0, then fail at the commit
    await expect(saveWorld(store, doc)).rejects.toThrow(/Simulated/);
    const fwd = (await openWorld(store))!;
    expect(fwd.report.recovery).toBe('rolled-forward');
    expect(fwd.doc.manifest.assets?.length).toBe(2);
  });

  it('opens tiles whose model data is missing or damaged, keeps the reference and repairs on re-import', async () => {
    const { store, doc } = await emptyWorld();
    const { entry } = await stageAsset(store, doc, 'windmill.glb', windmill());
    doc.apply({ kind: 'place', node: modelNode('m', entry.id, 1, 1) });
    await saveWorld(store, doc);
    const good = (await store.get(assetKey(entry.id)))!;

    await store.delete(assetKey(entry.id));
    let reopened = (await openWorld(store))!.doc;
    await loadAll(store, reopened);
    expect(reopened.node('m')!.model).toBe(entry.id);
    await expect(loadAsset(store, reopened, entry.id)).rejects.toThrow(/missing/);
    // Other edits still save, and the reference survives them.
    reopened.apply({ kind: 'place', node: box('beside') });
    await saveWorld(store, reopened);
    expect(reopened.manifest.assets?.map((a) => a.id)).toEqual([entry.id]);

    // One character changed: same length, wrong checksum.
    const flipped = good.slice(0, 500) + (good[500] === 'A' ? 'B' : 'A') + good.slice(501);
    await store.put(assetKey(entry.id), flipped);
    await expect(loadAsset(store, reopened, entry.id)).rejects.toThrow(/damaged/);
    await store.put(assetKey(entry.id), good.slice(0, 1000));
    await expect(loadAsset(store, reopened, entry.id)).rejects.toThrow(/damaged/);
    await store.put(assetKey(entry.id), 'not base64!');
    await expect(loadAsset(store, reopened, entry.id)).rejects.toThrow(/damaged/);
    // An export refuses rather than ship a damaged model.
    await expect(exportWorld(store, reopened.snapshot())).rejects.toThrow(/damaged/);

    const repaired = await stageAsset(store, reopened, 'windmill.glb', windmill());
    expect(repaired.duplicate).toBe(true);
    expect(await loadAsset(store, reopened, entry.id)).toEqual(windmill());
    reopened = (await openWorld(store))!.doc;
    expect(await loadAsset(store, reopened, entry.id)).toEqual(windmill());
  });

  it('keeps conflicting edits with new models in a backup that protects the model and copies it out', async () => {
    const { store, doc: a } = await emptyWorld();
    const b = (await openWorld(store))!.doc;
    await loadAll(store, b);
    const { entry } = await stageAsset(store, b, 'windmill.glb', windmill());
    b.apply({ kind: 'place', node: modelNode('bm', entry.id, 1, 1) });
    a.apply({ kind: 'spawn', x: 2, z: 2 });
    await saveWorld(store, a);
    await expect(saveWorld(store, b)).rejects.toThrow(WorldConflictError);
    await writeStash(store, b, 'tab-b', 'conflict');
    // Tab A saves and collects; tab B's model must survive for its backup.
    a.apply({ kind: 'spawn', x: 3, z: 3 });
    await saveWorld(store, a);
    await openWorld(store);
    expect(await assetKeys(store)).toEqual([assetKey(entry.id)]);
    const [stash] = await readStashes(store);
    expect(stash.manifest.assets?.map((x) => x.id)).toEqual([entry.id]);
    const copy = new MemoryWorldStore();
    await copyWorld(store, stashSnapshot(stash), copy);
    const c = (await openWorld(copy))!.doc;
    await loadAll(copy, c);
    expect(c.node('bm')!.model).toBe(entry.id);
    expect(await loadAsset(copy, c, entry.id)).toEqual(windmill());
  });

  it('never deletes a model the winner of a save race also uses', async () => {
    const { store, doc: a } = await emptyWorld();
    const b = (await openWorld(store))!.doc;
    await loadAll(store, b);
    const glb = windmill();
    const id = await assetId(glb);
    // Both tabs hold the same model only in memory; neither store has it yet.
    for (const d of [a, b]) {
      d.addAsset({ id, name: 'mill.glb', bytes: glb.byteLength }, encodeAsset(glb));
      d.apply({ kind: 'place', node: modelNode(d === a ? 'ma' : 'mb', id, 1, d === a ? 1 : 3) });
    }
    // No lock: both run their writes, then one commit wins.
    const shared = Object.assign(store, { exclusive: undefined }) as MemoryWorldStore;
    const results = await Promise.allSettled([saveWorld(shared, a), saveWorld(shared, b)]);
    expect(results.filter((r) => r.status === 'fulfilled').length).toBe(1);
    expect(await store.get(assetKey(id))).toBeDefined();
    const won = (await openWorld(store))!.doc;
    expect(await loadAsset(store, won, id)).toEqual(glb);
    // The loser's backup stores the model it needs.
    const loser = results[0].status === 'fulfilled' ? b : a;
    await store.delete(assetKey(id));
    await writeStash(store, loser, 'loser', 'conflict');
    expect(await store.get(assetKey(id))).toBeDefined();
  });

  it('brings a classic project with models into a world and back', async () => {
    const glb = windmill();
    const scene = { version: 1 as const, nodes: [box('a'), box('b'), box('c')] };
    scene.nodes[0].model = 'uuid-1';
    scene.nodes[1].model = 'uuid-2';
    scene.nodes[1].position = [60, 0, 0];
    const models = new Map([
      ['uuid-1', { name: 'mill.glb', data: glb }],
      ['uuid-2', { name: 'mill again.glb', data: glb.slice(0) }],
    ]);
    const addressed = await contentAddressProject(scene, models);
    expect(addressed.assets.length).toBe(1); // two imports of one file
    const id = addressed.assets[0].entry.id;
    expect(addressed.scene.nodes.filter((n) => n.model === id).length).toBe(2);
    const w = worldFromScene(addressed.scene);
    const store = new MemoryWorldStore();
    await createWorld(store, w.name, w.tiles, w.spawn, addressed.assets);
    const { doc } = (await openWorld(store))!;
    await loadAll(store, doc);
    expect(doc.ownerOf('b')).toBe('2,0');
    const tile = sceneFromTile(doc.loaded('0,0')!);
    const text = exportProject({ scene: tile, models: new Map([[id, { name: 'mill.glb', data: await loadAsset(store, doc, id) }]]) });
    expect(JSON.parse(text).assets.map((a: { id: string }) => a.id)).toEqual([id]);
  });
});

describe('model archives', () => {
  async function withModels() {
    const { store, doc } = await emptyWorld();
    const one = await stageAsset(store, doc, 'windmill.glb', windmill());
    const two = await stageAsset(store, doc, 'variant.glb', variant(3));
    doc.transact(() => {
      doc.place(modelNode('m1', one.entry.id, 1, 1));
      doc.place(modelNode('m2', one.entry.id, 41, 1));
      doc.place(modelNode('m3', two.entry.id, 1, 41));
    });
    await saveWorld(store, doc);
    return { store, doc, ids: [one.entry.id, two.entry.id] };
  }
  const lines = async (b: Blob) => (await textOf(b)).split('\n');
  async function rejects(file: Blob, pattern: RegExp) {
    const dst = new MemoryWorldStore();
    await expect(importWorld(file, dst)).rejects.toThrow(pattern);
    expect(dst.data.size).toBe(0);
  }

  it('embeds each model once and round-trips tiles and models exactly', async () => {
    const { store, doc, ids } = await withModels();
    const file = await exportWorld(store, doc.snapshot());
    const text = await lines(file.blob);
    const header = JSON.parse(text[0]);
    expect(header.version).toBe(2);
    expect(header.assets.map((a: unknown[]) => a[0]).sort()).toEqual([...ids].sort());
    expect(text.filter((l) => l.startsWith('{"asset"')).length).toBe(2);
    expect(file.assets).toBe(2);
    const dst = new MemoryWorldStore();
    const r = await importWorld(file.blob, dst);
    expect(r.assets).toBe(2);
    const copy = (await openWorld(dst))!.doc;
    await loadAll(dst, copy);
    for (const id of ids) expect(await dst.get(assetKey(id))).toBe(await store.get(assetKey(id)));
    for (const k of doc.keys) expect(copy.loaded(k)).toEqual(doc.loaded(k));
    expect(copy.manifest.tiles.find((e) => tileKey(e.x, e.z) === '1,0')!.assets).toEqual([ids[0]]);
    expect(copy.manifest.assets).toEqual(doc.manifest.assets);
    expect((await inspectArchive(file.blob)).assetBytes).toBe(windmill().byteLength * 2);
  });

  it('exports unsaved models from memory', async () => {
    const { store, doc } = await emptyWorld();
    const glb = variant(7);
    const id = await assetId(glb);
    doc.addAsset({ id, name: 'mem.glb', bytes: glb.byteLength }, encodeAsset(glb));
    doc.apply({ kind: 'place', node: modelNode('mem', id, 2, 2) });
    expect(await assetKeys(store)).toEqual([]);
    const file = await exportWorld(store, doc.snapshot());
    const dst = new MemoryWorldStore();
    await importWorld(file.blob, dst);
    expect(await loadAsset(dst, undefined, id)).toEqual(glb);
  });

  it('refuses damaged, incomplete, inconsistent and oversized model data and writes nothing', async () => {
    const { store, doc, ids } = await withModels();
    const plain = (await exportWorld(store, doc.snapshot(), { compress: false })).blob;
    const base = await lines(plain);
    const edit = (fn: (l: string[]) => void) => {
      const l = [...base];
      fn(l);
      return new Blob([l.join('\n')]);
    };
    const flip = (s: string, at: number) => s.slice(0, at) + (s[at] === 'A' ? 'B' : 'A') + s.slice(at + 1);
    await rejects(edit((l) => (l[1] = flip(l[1], 400))), /checksum does not match/);
    await rejects(new Blob([base.slice(0, 2).join('\n') + '\n' + base[2].slice(0, 300)]), /damaged or truncated|incomplete/);
    await rejects(edit((l) => ([l[1], l[2]] = [l[2], l[1]])), /is not .*the file was modified/);
    await rejects(edit((l) => (l[0] = l[0].replace('"version":2', '"version":1'))), /version 1 world file cannot carry models/);
    await rejects(edit((l) => (l[0] = l[0].replace('"version":2', '"version":3'))), /newer Fresnel/);
    // A model nothing uses.
    const glb = variant(9);
    const extraId = await assetId(glb);
    await rejects(
      edit((l) => {
        const h = JSON.parse(l[0]);
        h.assets.push([extraId, 'unused.glb', glb.byteLength]);
        l[0] = JSON.stringify(h);
        l.splice(3, 0, JSON.stringify({ asset: extraId, glb: encodeAsset(glb) }));
      }),
      /listed but no object uses it/,
    );
    // Correct checksum, but not a GLB.
    const junk = new TextEncoder().encode('x'.repeat(64)).buffer as ArrayBuffer;
    const junkId = await assetId(junk);
    await rejects(
      edit((l) => {
        const h = JSON.parse(l[0]);
        h.assets[0] = [junkId, 'junk.glb', 64];
        l[0] = JSON.stringify(h);
        l[1] = JSON.stringify({ asset: junkId, glb: encodeAsset(junk) });
      }),
      /Not a supported GLB/,
    );
    const limits = { ...ARCHIVE_LIMITS };
    try {
      ARCHIVE_LIMITS.assetBytes = 1000;
      await rejects(plain, /Invalid model list entry/);
      Object.assign(ARCHIVE_LIMITS, limits);
      ARCHIVE_LIMITS.assets = 1;
      await rejects(plain, /more than 1 models/);
      Object.assign(ARCHIVE_LIMITS, limits);
      ARCHIVE_LIMITS.assetTotalBytes = windmill().byteLength;
      await rejects(plain, /larger than the 0 MiB limit|models are larger/);
    } finally {
      Object.assign(ARCHIVE_LIMITS, limits);
    }
    expect(ids.length).toBe(2);
  });

  it('still reads archives written before models', async () => {
    const file = readFileSync('examples/public/studio-samples/trail-gates.fworld');
    const dst = new MemoryWorldStore();
    const r = await importWorld(new Blob([Uint8Array.from(file)]), dst);
    expect(r.tiles).toBe(9);
    expect(r.assets).toBe(0);
    expect((await dst.get('manifest'))!).not.toContain('"assets"');
  });
});

describe('models in Play', () => {
  it('blocks the player with a model collider', async () => {
    const glb = windmill();
    const s = await modelWorld(glb);
    const store = new MemoryWorldStore();
    await createWorld(store, s.name, s.tiles, s.spawn, s.assets);
    const { doc } = (await openWorld(store))!;
    const sim = new WorldRuntime(doc.manifest, async (key) => (await loadTile(store, doc, key))!);
    await sim.whenReady();
    const mill = doc.node('windmill-east')!;
    // Walk east toward the windmill from 4 m west of it.
    sim.teleport(mill.position[0] - 4, mill.position[2]);
    sim.player.yaw = -Math.PI / 2;
    sim.keys.add('KeyW');
    for (let i = 0; i < 180; i++) sim.step();
    const c = fittedCollider(glb)!;
    expect(sim.player.x).toBeLessThan(mill.position[0] + c.offset[0] - (c.size[0] / 2) * mill.scale[0]);
    // It walked up to the windmill and stopped there, rather than never moving.
    expect(sim.player.x).toBeGreaterThan(mill.position[0] - 3);
    sim.dispose();
  });
});

/** Stand-in for the editor's catalog: counts what a GPU catalog would hold. */
class FakeHost {
  readonly live = new Map<string, number>();
  adds = 0;
  removes = 0;
  bytes = 0;
  peakBytes = 0;
  has(id: string) {
    return this.live.has(id);
  }
  async add(id: string, a: { data: ArrayBuffer }) {
    await new Promise((r) => setTimeout(r, 0));
    if (this.live.has(id)) throw Error('Duplicate model ID');
    this.live.set(id, a.data.byteLength);
    this.adds++;
    this.bytes += a.data.byteLength;
    this.peakBytes = Math.max(this.peakBytes, this.bytes);
  }
  remove(id: string) {
    const b = this.live.get(id);
    if (b === undefined) return;
    this.live.delete(id);
    this.removes++;
    this.bytes -= b;
  }
}

import { WorldView } from '../tools/editor/worldView';
import { ModelCatalog } from '../tools/editor/models';

describe('model residency', () => {
  it('hands models to Play and releases invisible editor-only instances until Stop', async () => {
    const catalog = new ModelCatalog();
    const residency = new ModelResidency(catalog, async (name) => ({ name, data: windmill() }));
    const editor = new WorldView(catalog, { residency, user: 'edit' });
    const play = new WorldView(catalog, { residency, user: 'play', animate: true });
    const tile = emptyTile(0, 0);
    tile.nodes.push(modelNode('old', 'west', 1, 1), modelNode('shared', 'east', 2, 2));
    editor.show(tile);
    await residency.settled();
    play.show({ ...tile, nodes: [tile.nodes[1]] });
    editor.suspendObjects(true);
    await Promise.resolve();
    expect(catalog.size).toBe(1);
    expect(catalog.has('east')).toBe(true);
    expect(editor.object('old')).toBeUndefined();
    expect(play.mixers).toHaveLength(1);
    editor.show(tile);
    expect(residency.held).toEqual(['east']);
    editor.suspendObjects(false);
    play.dispose();
    await residency.settled();
    expect(editor.object('old')).toBeDefined();
    expect(editor.standIns()).toBe(0);
    expect(residency.stats.loads).toBe(3);
    editor.dispose();
    await Promise.resolve();
    expect(catalog.size).toBe(0);
    residency.dispose();
  });

  it('leaves a mount turn for the loading marker and drops a cached model before parsing if the tile left', async () => {
    const host = new FakeHost();
    const residency = new ModelResidency(host, async (name) => ({ name, data: new ArrayBuffer(10) }));
    residency.use('play:1,0', ['mill']);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(residency.state('mill')).toBe('loading');
    residency.use('play:1,0', []);
    await residency.settled();
    expect(host.adds).toBe(0);
    expect(residency.state('mill')).toBe('absent');
    residency.dispose();
  });

  it('loads once per model, survives moves between users and releases with the last user', async () => {
    const host = new FakeHost();
    const fetched: string[] = [];
    const r = new ModelResidency(host, async (id) => (fetched.push(id), { name: id, data: new ArrayBuffer(10) }));
    r.use('edit:0,0', ['a', 'b']);
    r.use('edit:1,0', ['a']);
    await r.settled();
    expect([...host.live.keys()].sort()).toEqual(['a', 'b']);
    expect(fetched.sort()).toEqual(['a', 'b']);
    // A move: one tile drops the model and another picks it up in the same task.
    r.use('edit:0,0', ['a']);
    r.use('edit:1,1', ['b']);
    await Promise.resolve();
    await r.settled();
    expect(host.removes).toBe(0);
    expect(fetched.length).toBe(2);
    r.use('edit:1,1', []);
    await Promise.resolve();
    expect(host.has('b')).toBe(false);
    // Released while loading: freed on arrival, never shown.
    r.use('play:5,5', ['c']);
    r.use('play:5,5', []);
    await r.settled();
    await Promise.resolve();
    expect(host.has('c')).toBe(false);
    r.dispose();
    expect(host.live.size).toBe(0);
  });

  it('reports a failed model, keeps it failed while used and retries on request', async () => {
    const host = new FakeHost();
    let fail = true;
    const r = new ModelResidency(host, async (id) => {
      if (fail) throw new AssetError('Model x is missing', id);
      return { name: id, data: new ArrayBuffer(4) };
    });
    const states: string[] = [];
    r.subscribe((id, s) => states.push(id + ':' + s));
    r.use('edit:0,0', ['x']);
    await r.settled();
    expect(r.state('x')).toBe('failed');
    expect(r.failed.get('x')).toMatch(/missing/);
    fail = false;
    r.use('edit:0,1', ['x']);
    await r.settled();
    expect(r.state('x')).toBe('failed');
    r.retry('x');
    await r.settled();
    expect(r.state('x')).toBe('ready');
    expect(states).toEqual(['x:failed', 'x:ready']);
    r.dispose();
  });
});

/** Set WORLD_MODELS_OUT=path to keep the numbers. */
describe('crossing tile borders with models', () => {
  it('streams and releases models while walking back and forth across borders', async () => {
    // A 6 × 6 world with twelve distinct models: one per column and one per row, so walking
    // east streams the column models in and out and a diagonal lap streams both kinds.
    const store = new MemoryWorldStore();
    const variants = await Promise.all(
      Array.from({ length: 12 }, async (_, i) => {
        const data = i ? variant(i) : windmill();
        const id = await assetId(data);
        return { entry: { id, name: `mill-${i}.glb`, bytes: data.byteLength }, data: encodeAsset(data) };
      }),
    );
    const tiles: StudioTile[] = [];
    for (let tz = -3; tz < 3; tz++)
      for (let tx = -3; tx < 3; tx++) {
        const t = emptyTile(tx, tz);
        for (let j = 0; j < 4; j++) {
          const v = j < 2 ? variants[tx + 3] : variants[6 + tz + 3];
          t.nodes.push(
            modelNode(`m-${tx}_${tz}-${j}`, v.entry.id, tx * 40 - 12 + j * 7, tz * 40 + 12, {
              collider: { size: [1, 3, 1], offset: [0, 1.5, 0] },
            }),
          );
        }
        tiles.push(t);
      }
    await createWorld(store, 'Mills', tiles, [0, 0], variants);
    const { doc } = (await openWorld(store))!;

    const host = new FakeHost();
    const residency = new ModelResidency(host, async (id) => ({ name: id, data: await loadAsset(store, doc, id) }));
    const used = new Map<string, string[]>();
    const sim = new WorldRuntime(doc.manifest, async (key) => (await loadTile(store, doc, key))!, {
      onMount: (t) => {
        const key = tileKey(t.x, t.z);
        used.set(key, nodeAssets(t.nodes));
        residency.use('play:' + key, nodeAssets(t.nodes));
      },
      onUnmount: (t) => {
        used.delete(tileKey(t.x, t.z));
        residency.use('play:' + tileKey(t.x, t.z), []);
      },
    });
    await sim.whenReady();
    const heap0 = heap();
    let peakHeap = heap0,
      peakResident = 0,
      maxStep = 0,
      crossings = 0,
      lastTile = '';
    const t0 = performance.now();
    // Twenty laps: east across two borders, then back; every fifth lap diagonally through corners.
    for (let lap = 0; lap < 20; lap++) {
      const diagonal = lap % 5 === 4;
      for (const dir of [1, -1]) {
        for (let i = 0; i < 320; i++) {
          const x = sim.player.x + dir * 0.5,
            z = diagonal ? sim.player.z + dir * 0.5 : sim.player.z;
          sim.teleport(Math.max(-100, Math.min(100, x)), Math.max(-100, Math.min(100, z)));
          const s0 = performance.now();
          sim.step();
          maxStep = Math.max(maxStep, performance.now() - s0);
          if (i % 8 === 0) await new Promise((r) => setTimeout(r, 0));
          const here = tileKey(Math.floor(sim.player.x / 40 + 0.5), Math.floor(sim.player.z / 40 + 0.5));
          if (here !== lastTile) (crossings++, (lastTile = here));
          // Everything a resident tile uses must be loaded or loading; nothing else may be held.
          const needed = new Set([...used.values()].flat());
          expect(residency.held.sort()).toEqual([...needed].sort());
          peakResident = Math.max(peakResident, host.live.size);
          if (i % 64 === 0) peakHeap = Math.max(peakHeap, heap());
        }
      }
    }
    const walkMs = performance.now() - t0;
    await residency.settled();
    await Promise.resolve();
    for (const id of host.live.keys()) expect([...used.values()].flat()).toContain(id);
    expect(host.adds - host.removes).toBe(host.live.size);
    // A 3 × 3 window kept until two tiles away: at most four columns and four rows.
    expect(peakResident).toBeLessThanOrEqual(8);
    sim.dispose();
    for (const key of [...used.keys()]) residency.use('play:' + key, []);
    await Promise.resolve();
    expect(host.live.size).toBe(0);
    expect(residency.held).toEqual([]);
    residency.dispose();
    const out = {
      tiles: 36,
      models: 12,
      objects: 144,
      crossings,
      ticks: sim.ticks,
      tileMounts: sim.stats.mounted,
      tileReleases: sim.stats.released,
      modelLoads: host.adds,
      modelReleases: host.removes,
      peakResidentModels: peakResident,
      peakModelMiB: mib(host.peakBytes),
      walkMs: Math.round(walkMs),
      maxTickMs: Math.round(maxStep * 100) / 100,
      heapGrowthMiB: mib(peakHeap - heap0),
    };
    expect(crossings).toBeGreaterThan(60);
    expect(host.adds).toBeGreaterThan(12); // models were released and streamed back
    expect(host.removes).toBeGreaterThan(0);
    if (process.env.WORLD_MODELS_OUT) writeFileSync(process.env.WORLD_MODELS_OUT, JSON.stringify(out, null, 2));
    console.log('model streaming', out);
  }, 120_000);
});
