import { describe, expect, it } from 'vitest';
import { flatPatch, groundAt, stamp, stride, segments } from '../src/experimental/landscape';
import { box, encodeScene, type SceneDocument } from '../src/experimental/scene';
import {
  MemoryWorldStore,
  WorldDocument,
  contentHash,
  createWorld,
  emptyTile,
  encodeTile,
  loadTile,
  openWorld,
  saveWorld,
  sceneFromTile,
  seamErrors,
  tileAt,
  tileKey,
  tileNormals,
  worldFromScene,
  worldGround,
  type StudioTile,
} from '../src/experimental/worldTiles';
import { WorldRuntime } from '../src/experimental/worldRuntime';
import { sampleWorld } from '../tools/editor/worldSamples';

async function fresh(tiles: StudioTile[] = sampleWorld().tiles) {
  const store = new MemoryWorldStore();
  await createWorld(store, 'test', structuredClone(tiles), [0, 6]);
  const opened = (await openWorld(store))!;
  for (const key of opened.doc.keys) await loadTile(store, opened.doc, key);
  return { store, doc: opened.doc, report: opened.report };
}
const flat3x3 = () => [-1, 0, 1].flatMap((z) => [-1, 0, 1].map((x) => emptyTile(x, z)));

describe('tile addressing', () => {
  it('centers tile 0,0 on the legacy patch and assigns borders to the positive side', () => {
    expect(tileAt(0, 0)).toEqual([0, 0]);
    expect(tileAt(19.99, -19.99)).toEqual([0, 0]);
    expect(tileAt(20, -20)).toEqual([1, 0]);
    expect(tileAt(-20.01, 60)).toEqual([-1, 2]);
  });
});

describe('painting across tile borders', () => {
  it.each(['raise', 'lower', 'smooth', 'flatten', 'paint'] as const)(
    '%s leaves no seam at an edge or a corner',
    async (mode) => {
      const { doc } = await fresh(flat3x3());
      // Rough up the field first so smoothing has something to do.
      for (const [x, z] of [
        [20, 3],
        [20, 20],
        [-20, -20],
        [5, 20],
      ])
        doc.apply({ kind: 'stamp', mode: 'raise', x, z, radius: 6, target: 0 });
      const changed = doc.apply({
        kind: 'stamp',
        mode,
        x: 19.7,
        z: 19.6,
        radius: 5,
        target: mode === 'paint' ? 0xff0000 : 1.25,
      });
      expect(changed.sort()).toEqual(['0,0', '0,1', '1,0', '1,1']);
      expect(seamErrors(doc.tiles.values())).toEqual([]);
    },
  );
  it('produces a continuous surface: heights just either side of a border match', async () => {
    const { doc } = await fresh(flat3x3());
    for (let x = -15; x <= 15; x += 1.5)
      doc.apply({
        kind: 'stamp',
        mode: 'raise',
        x: 20 + x / 4,
        z: x,
        radius: 4,
        target: 0,
      });
    const get = (k: string) => doc.tiles.get(k);
    for (let z = -19; z < 19; z += 0.37) {
      const a = worldGround(get, 19.9999, z)!,
        b = worldGround(get, 20.0001, z)!;
      expect(Math.abs(a - b)).toBeLessThan(1e-3);
    }
  });
  it('matches the single-patch brush inside tile 0,0', async () => {
    const { doc } = await fresh([emptyTile(0, 0)]);
    const legacy = flatPatch();
    for (const mode of ['raise', 'smooth', 'flatten', 'paint'] as const) {
      stamp(legacy, mode, 3.3, -2.1, 4.5, mode === 'paint' ? 0x123456 : 0.7);
      doc.apply({
        kind: 'stamp',
        mode,
        x: 3.3,
        z: -2.1,
        radius: 4.5,
        target: mode === 'paint' ? 0x123456 : 0.7,
      });
    }
    expect(doc.tiles.get('0,0')!.terrain).toEqual(legacy);
  });
  it('computes identical normals on shared vertices when both tiles are loaded', async () => {
    const { doc } = await fresh();
    const get = (k: string) => doc.tiles.get(k);
    const a = tileNormals(get('0,0')!, get),
      b = tileNormals(get('1,0')!, get);
    for (let row = 0; row <= segments; row++)
      for (let c = 0; c < 3; c++) expect(a[(row * stride + segments) * 3 + c]).toBeCloseTo(b[row * stride * 3 + c], 6);
  });
  it('refuses a stamp that would touch an existing tile that is not loaded', async () => {
    const store = new MemoryWorldStore();
    await createWorld(store, 'w', flat3x3());
    const { doc } = (await openWorld(store))!;
    await loadTile(store, doc, '0,0');
    expect(() =>
      doc.apply({
        kind: 'stamp',
        mode: 'raise',
        x: 19,
        z: 0,
        radius: 3,
        target: 0,
      }),
    ).toThrow(/Load tiles first: 1,0/);
    expect(doc.canUndo).toBe(false);
    await loadTile(store, doc, '1,0');
    expect(
      doc
        .apply({
          kind: 'stamp',
          mode: 'raise',
          x: 19,
          z: 0,
          radius: 3,
          target: 0,
        })
        .sort(),
    ).toEqual(['0,0', '1,0']);
  });
  it('adds a tile whose borders copy its neighbors', async () => {
    const { doc } = await fresh();
    doc.apply({ kind: 'addTile', x: 2, z: 0 });
    expect(seamErrors(doc.tiles.values())).toEqual([]);
    expect(doc.dirtyKeys()).toEqual(['2,0']);
  });
});

describe('objects with stable IDs', () => {
  it('moves a subtree across a border, keeping IDs and survives save and reload', async () => {
    const { store, doc } = await fresh();
    const lamp = box('lamp');
    lamp.parent = 'marker-post';
    lamp.position = [0, 1, 0];
    doc.transact(() => doc.tiles.get('0,0')!.nodes.push(lamp));
    const changed = doc.apply({
      kind: 'move',
      id: 'marker-post',
      x: 22,
      y: 1,
      z: 2,
    });
    expect(changed.sort()).toEqual(['0,0', '1,0']);
    expect(doc.ownerOf('marker-post')).toBe('1,0');
    expect(doc.tiles.get('1,0')!.nodes.map((n) => n.id)).toContain('lamp');
    expect(doc.tiles.get('0,0')!.nodes.some((n) => n.id === 'lamp' || n.id === 'marker-post')).toBe(false);
    await saveWorld(store, doc);
    const again = (await openWorld(store))!.doc;
    const tile = (await loadTile(store, again, '1,0'))!;
    expect(tile.nodes.find((n) => n.id === 'lamp')!.parent).toBe('marker-post');
    expect(again.ownerOf('marker-post')).toBe('1,0');
  });
  it('rejects duplicate IDs across tiles and placement on missing tiles', async () => {
    const { doc } = await fresh();
    const dup = box('marker-post');
    dup.position = [-30, 0, 0];
    expect(() => doc.apply({ kind: 'place', node: dup })).toThrow(/Duplicate/);
    const far = box('far');
    far.position = [100, 0, 0];
    expect(() => doc.apply({ kind: 'place', node: far })).toThrow(/No tile/);
    expect(doc.canUndo).toBe(false);
  });
  it('refuses to load a tile whose root ID already lives elsewhere', () => {
    const a = emptyTile(0, 0),
      b = emptyTile(1, 0);
    a.nodes.push(box('same'));
    const n = box('same');
    n.position = [40, 0, 0];
    b.nodes.push(n);
    const doc = new WorldDocument({
      format: 'fresnel-world-v1',
      name: '',
      generation: 0,
      spawn: [0, 0],
      tiles: [a, b].map((t) => ({
        x: t.x,
        z: t.z,
        rev: '',
        bytes: 0,
        nodes: 0,
      })),
    });
    doc.attach(a);
    expect(() => doc.attach(b)).toThrow(/Duplicate object ID same/);
  });
});

describe('undo and redo across tiles', () => {
  it('restores every tile of a cross-border edit, including moves, in one step', async () => {
    const { doc } = await fresh();
    const before = new Map([...doc.tiles].map(([k, t]) => [k, encodeTile(t)]));
    doc.apply({
      kind: 'stamp',
      mode: 'raise',
      x: 20,
      z: 20,
      radius: 6,
      target: 0,
    });
    doc.apply({ kind: 'move', id: 'marker-post', x: 25, y: 0, z: 25 });
    const p = box('new-box');
    p.position = [-25, 0, 0];
    doc.apply({ kind: 'place', node: p });
    doc.apply({ kind: 'spawn', x: -30, z: -30 });
    const after = new Map([...doc.tiles].map(([k, t]) => [k, encodeTile(t)]));
    for (let i = 0; i < 4; i++) doc.undo();
    expect(new Map([...doc.tiles].map(([k, t]) => [k, encodeTile(t)]))).toEqual(before);
    expect(doc.ownerOf('marker-post')).toBe('0,0');
    expect(doc.ownerOf('new-box')).toBeUndefined();
    expect(doc.manifest.spawn).toEqual([0, 6]);
    expect(doc.dirtyKeys()).toEqual([]);
    for (let i = 0; i < 4; i++) doc.redo();
    expect(new Map([...doc.tiles].map(([k, t]) => [k, encodeTile(t)]))).toEqual(after);
    expect(doc.ownerOf('marker-post')).toBe('1,1');
    expect(doc.manifest.spawn).toEqual([-30, -30]);
  });
  it('records a whole brush stroke as one step and can cancel it', async () => {
    const { doc } = await fresh();
    const before = encodeTile(doc.tiles.get('0,0')!);
    doc.begin();
    expect(doc.apply({ kind: 'stamp', mode: 'raise', x: 15, z: 0, radius: 3, target: 0 })).toEqual(['0,0']);
    expect(doc.apply({ kind: 'stamp', mode: 'raise', x: 19, z: 0, radius: 3, target: 0 }).sort()).toEqual([
      '0,0',
      '1,0',
    ]);
    expect(() => doc.undo()).toThrow(/Finish/);
    expect(doc.commit().sort()).toEqual(['0,0', '1,0']);
    doc.undo();
    expect(encodeTile(doc.tiles.get('0,0')!)).toBe(before);
    expect(doc.canUndo).toBe(false);
    doc.begin();
    doc.apply({ kind: 'stamp', mode: 'lower', x: 0, z: 0, radius: 3, target: 0 });
    expect(doc.rollback()).toEqual(['0,0']);
    expect(encodeTile(doc.tiles.get('0,0')!)).toBe(before);
    expect(doc.canUndo).toBe(false);
    expect(doc.canRedo).toBe(true);
  });
  it('drops redo after a new edit and undoes tile creation', async () => {
    const { doc } = await fresh();
    doc.apply({ kind: 'addTile', x: 0, z: 2 });
    expect(doc.exists('0,2')).toBe(true);
    doc.undo();
    expect(doc.exists('0,2')).toBe(false);
    expect(doc.loaded('0,2')).toBeUndefined();
    doc.apply({
      kind: 'stamp',
      mode: 'lower',
      x: 0,
      z: 0,
      radius: 2,
      target: 0,
    });
    expect(doc.canRedo).toBe(false);
  });
});

describe('saving only changed tiles', () => {
  it('writes the manifest, the journal and the edited tiles only', async () => {
    const { store, doc } = await fresh();
    store.writes = 0;
    doc.apply({
      kind: 'stamp',
      mode: 'paint',
      x: -20,
      z: 0,
      radius: 2,
      target: 0xffffff,
    });
    const report = await saveWorld(store, doc);
    expect(report.written.sort()).toEqual(['-1,0', '0,0']);
    expect(store.writes).toBe(2 + 2);
    expect((await store.keys('tile:')).length).toBe(9);
    expect(await store.get('pending')).toBeUndefined();
    store.writes = 0;
    expect((await saveWorld(store, doc)).written).toEqual([]);
    expect(store.writes).toBe(2);
  });
  it('keeps edits and new tiles made while a save is in flight', async () => {
    const { store, doc } = await fresh();
    doc.apply({ kind: 'stamp', mode: 'raise', x: 0, z: 0, radius: 3, target: 0 });
    const put = store.put.bind(store);
    let midway = false;
    store.put = async (key, value) => {
      if (!midway && key.startsWith('tile:')) {
        midway = true;
        doc.apply({ kind: 'stamp', mode: 'raise', x: 5, z: 5, radius: 3, target: 0 });
        doc.apply({ kind: 'addTile', x: 0, z: 2 });
      }
      return put(key, value);
    };
    await saveWorld(store, doc);
    expect(doc.dirtyKeys().sort()).toEqual(['0,0', '0,2']);
    expect(doc.exists('0,2')).toBe(true);
    expect(doc.headerDirty).toBe(true);
    await saveWorld(store, doc);
    expect(doc.dirtyKeys()).toEqual([]);
    expect(doc.headerDirty).toBe(false);
    const back = (await openWorld(store))!.doc;
    expect(back.manifest.tiles).toHaveLength(10);
    const t = (await loadTile(store, back, '0,0'))!;
    expect(encodeTile(t)).toBe(encodeTile(doc.tiles.get('0,0')!));
  });
  it('treats an edit that is undone back to the saved state as clean', async () => {
    const { doc } = await fresh();
    doc.apply({
      kind: 'stamp',
      mode: 'raise',
      x: 0,
      z: 0,
      radius: 3,
      target: 0,
    });
    expect(doc.dirtyKeys()).toEqual(['0,0']);
    doc.undo();
    expect(doc.dirtyKeys()).toEqual([]);
  });
  it('keeps dirty tiles pinned in memory and unloads clean ones', async () => {
    const { doc } = await fresh();
    doc.apply({
      kind: 'stamp',
      mode: 'raise',
      x: 0,
      z: 0,
      radius: 3,
      target: 0,
    });
    expect(doc.detach('0,0')).toBe(false);
    expect(doc.detach('1,1')).toBe(true);
    expect(doc.loaded('1,1')).toBeUndefined();
  });
});

describe('recovery after an interrupted save', () => {
  for (let failAfter = 0; failAfter <= 3; failAfter++)
    it(`keeps a consistent world when the save stops after ${failAfter} writes`, async () => {
      const { store, doc } = await fresh();
      const committed = await store.get('manifest');
      doc.apply({
        kind: 'stamp',
        mode: 'raise',
        x: 20,
        z: 0,
        radius: 4,
        target: 0,
      });
      doc.apply({ kind: 'move', id: 'marker-post', x: 21, y: 0, z: 2 });
      const expected = new Map(doc.dirtyKeys().map((k) => [k, encodeTile(doc.tiles.get(k)!)]));
      store.failAfter = failAfter;
      await expect(saveWorld(store, doc)).rejects.toThrow(/Simulated/);
      const { doc: back, report } = (await openWorld(store))!;
      // Writes: pending, tile, tile, manifest. Anything before the manifest is rolled back,
      // unless every tile in the journal arrived, which rolls forward.
      const forward = failAfter === 3;
      expect(report.recovery).toBe(forward ? 'rolled-forward' : failAfter === 0 ? 'none' : 'rolled-back');
      if (!forward) expect(await store.get('manifest')).toBe(committed);
      for (const key of back.keys) await loadTile(store, back, key);
      expect(seamErrors(back.tiles.values())).toEqual([]);
      expect(back.ownerOf('marker-post')).toBe(forward ? '1,0' : '0,0');
      if (forward) for (const [k, text] of expected) expect(encodeTile(back.tiles.get(k)!)).toBe(text);
      expect(await store.get('pending')).toBeUndefined();
      const live = new Set(back.manifest.tiles.map((t) => `tile:${tileKey(t.x, t.z)}:${t.rev}`));
      expect((await store.keys('tile:')).every((k) => live.has(k))).toBe(true);
      // The editor still holds its edits and can retry. When recovery already committed its
      // journal, the retry adopts that commit instead of writing the same tiles again.
      store.failAfter = undefined;
      const retry = await saveWorld(store, doc);
      if (forward) expect(retry.written).toEqual([]);
      else expect(retry.written.length).toBeGreaterThan(0);
      expect(doc.dirtyKeys()).toEqual([]);
      expect(retry.generation).toBe(back.manifest.generation + 1);
    });
  it('recovers the same way when tile blobs are written in one batch', async () => {
    const { store, doc } = await fresh();
    let batches = 0;
    const batched = Object.assign(store, {
      async putAll(entries: [string, string][]) {
        batches++;
        // A batch that dies part-way: only the first blob lands.
        await store.put(...entries[0]);
        throw Error('Simulated interruption');
      },
    });
    doc.apply({ kind: 'stamp', mode: 'raise', x: 20, z: 0, radius: 4, target: 0 });
    await expect(saveWorld(batched, doc)).rejects.toThrow(/Simulated/);
    expect(batches).toBe(1);
    const { report } = (await openWorld(store))!;
    expect(report).toEqual({ recovery: 'rolled-back', orphans: 1 });
  });
  it('detects a corrupt tile blob instead of loading it', async () => {
    const { store } = await fresh();
    const key = (await store.keys('tile:0,0:'))[0];
    await store.put(key, (await store.get(key))!.replace('"x":0', '"x":0 '));
    const { doc } = (await openWorld(store))!;
    await expect(loadTile(store, doc, '0,0')).rejects.toThrow(/Corrupt/);
  });
});

describe('single-scene projects', () => {
  it('convert to tile 0,0 and back without change', () => {
    const terrain = flatPatch();
    stamp(terrain, 'raise', 2, 2, 4, 0);
    const child = box('child');
    child.parent = 'Box 1';
    const doc: SceneDocument = {
      version: 1,
      terrain,
      spawn: [1, 2],
      nodes: [box('Box 1'), child],
    };
    const { tiles, spawn } = worldFromScene(doc);
    expect(tiles).toHaveLength(1);
    expect(encodeScene(sceneFromTile(tiles[0], spawn))).toBe(encodeScene(doc));
  });
  it('move objects beyond the patch to new tiles without losing them', () => {
    const far = box('far');
    far.position = [31, 0, -2];
    const kid = box('kid');
    kid.parent = 'far';
    const { tiles } = worldFromScene({
      version: 1,
      nodes: [box('near'), far, kid],
    });
    expect(tiles.map((t) => [tileKey(t.x, t.z), t.nodes.map((n) => n.id)])).toEqual([
      ['0,0', ['near']],
      ['1,0', ['far', 'kid']],
    ]);
    expect(seamErrors(tiles)).toEqual([]);
  });
  it('leave the classic scene format untouched', () => {
    // The world format is separate; a classic document still encodes exactly as before.
    const doc: SceneDocument = { version: 1, nodes: [box('a')] };
    expect(JSON.parse(encodeScene(doc))).toEqual(doc);
    expect(contentHash('a')).not.toBe(contentHash('b'));
  });
});

describe('streaming during play', () => {
  it('loads the 3 × 3 window, walks across borders on continuous ground and unloads distant tiles', async () => {
    const store = new MemoryWorldStore();
    const { stressWorld } = await import('../tools/editor/worldSamples');
    await createWorld(store, 's', stressWorld(6, 4).tiles, [0, 6]);
    const { doc } = (await openWorld(store))!;
    const loads: string[] = [];
    const sim = new WorldRuntime(doc.manifest, async (key) => {
      loads.push(key);
      const e = doc.manifest.tiles.find((t) => tileKey(t.x, t.z) === key)!;
      return JSON.parse((await store.get(`tile:${key}:${e.rev}`))!);
    });
    await sim.whenReady();
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
      sim.step();
    }
    expect(sim.resident.size).toBe(9);
    sim.keys.add('KeyD');
    let lastY = sim.player.y;
    let maxJump = 0;
    for (let i = 0; i < 60 * 25; i++) {
      await Promise.resolve();
      sim.step();
      maxJump = Math.max(maxJump, Math.abs(sim.player.y - lastY));
      lastY = sim.player.y;
      expect(sim.resident.size).toBeLessThanOrEqual(25);
    }
    expect(sim.player.x).toBeGreaterThan(80);
    expect(maxJump).toBeLessThan(0.2);
    expect(sim.stats.released).toBeGreaterThan(0);
    expect(sim.resident.has('-1,0')).toBe(false);
    const [tx, tz] = tileAt(sim.player.x, sim.player.z);
    const under = sim.resident.get(tileKey(tx, tz))!.terrain;
    expect(sim.player.y).toBeCloseTo(groundAt(under, sim.player.x - tx * 40, sim.player.z - tz * 40), 3);
    sim.dispose();
  });
  it('treats the edge of the world and loading tiles as walls', async () => {
    const store = new MemoryWorldStore();
    await createWorld(store, 'one', [emptyTile(0, 0)], [18, 0]);
    const { doc } = (await openWorld(store))!;
    const sim = new WorldRuntime(doc.manifest, async (key) =>
      JSON.parse((await store.get(`tile:${key}:${doc.manifest.tiles[0].rev}`))!),
    );
    await sim.whenReady();
    sim.keys.add('KeyD');
    for (let i = 0; i < 120; i++) sim.step();
    expect(sim.player.x).toBeLessThan(20);
    expect(sim.player.x).toBeGreaterThan(19.5);
    sim.dispose();
  });
  it('blocks walking through colliders on resident tiles', async () => {
    const { doc } = await fresh();
    const sim = new WorldRuntime(doc.manifest, async (key) => structuredClone(doc.tiles.get(key)!));
    await sim.whenReady();
    sim.teleport(17, 2);
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
      sim.step();
    }
    expect(sim.collision.get('marker-post')).toBeDefined();
    sim.keys.add('KeyD');
    sim.player.yaw = 0;
    for (let i = 0; i < 90; i++) sim.step();
    expect(sim.player.x).toBeLessThan(19 - 0.2);
    sim.dispose();
  });
});

describe('guide example', () => {
  it('runs as written in docs/roadmap/studio-worlds.md', async () => {
    const api = await import('fresnel-engine/experimental');
    const { MemoryWorldStore, WorldRuntime, createWorld, emptyTile, loadTile, openWorld, saveWorld } = api;
    const store = new MemoryWorldStore();
    await createWorld(store, 'Two tiles', [emptyTile(0, 0), emptyTile(1, 0)], [0, 5]);
    const { doc } = (await openWorld(store))!;
    for (const key of doc.keys) await loadTile(store, doc, key);
    doc.apply({ kind: 'stamp', mode: 'raise', x: 20, z: 0, radius: 4, target: 0 });
    expect((await saveWorld(store, doc)).written.sort()).toEqual(['0,0', '1,0']);
    const shown: string[] = [];
    const sim = new WorldRuntime(doc.manifest, async (key) => structuredClone(doc.loaded(key)!), {
      onMount: (tile) => shown.push(tile.x + ',' + tile.z),
    });
    await sim.whenReady();
    sim.keys.add('KeyD');
    for (let i = 0; i < 600; i++) sim.step();
    expect(shown.sort()).toEqual(['0,0', '1,0']);
    expect(sim.player.x).toBeGreaterThan(20);
    sim.dispose();
  });
});
