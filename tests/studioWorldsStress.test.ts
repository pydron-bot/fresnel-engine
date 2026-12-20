import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MemoryWorldStore,
  createWorld,
  loadTile,
  openWorld,
  saveWorld,
  tileKey,
  type StudioTile,
} from '../src/experimental/worldTiles';
import { WorldRuntime } from '../src/experimental/worldRuntime';
import { stressWorld } from '../tools/editor/worldSamples';

/** Set WORLD_STRESS_N for a different size and WORLD_STRESS_OUT=path to keep the numbers. */
const n = Number(process.env.WORLD_STRESS_N ?? 16);
const mib = (b: number) => Math.round((b / 1048576) * 10) / 10;
const heap = () => process.memoryUsage().heapUsed;

describe(`stress world ${n} × ${n}`, () => {
  it('saves, reopens and streams with bounded residency', async () => {
    const t0 = performance.now();
    const sample = stressWorld(n);
    const generateMs = performance.now() - t0;
    const objects = sample.tiles.reduce((s, t) => s + t.nodes.length, 0);
    const store = new MemoryWorldStore();
    const created = await createWorld(store, sample.name, sample.tiles, sample.spawn);
    let stored = 0;
    for (const k of await store.keys('')) stored += (await store.get(k))!.length;

    // Drop the generator's copy so the heap reflects a fresh open.
    sample.tiles.length = 0;
    created.doc.tiles.clear();
    const heapBefore = heap();
    const o0 = performance.now();
    const { doc } = (await openWorld(store))!;
    const openMs = performance.now() - o0;

    const loads: number[] = [];
    const sim = new WorldRuntime(doc.manifest, async (key) => {
      const l0 = performance.now();
      const tile = (await loadTile(store, doc, key))!;
      doc.detach(key); // The runtime owns its copy; keep the document light.
      loads.push(performance.now() - l0);
      return tile as StudioTile;
    });
    const w0 = performance.now();
    await sim.whenReady();
    const readyMs = performance.now() - w0;
    while (sim.resident.size < 9) {
      await new Promise((r) => setTimeout(r, 0));
      sim.step();
    }
    const windowMs = performance.now() - w0;

    // Traverse at 30 m/s (0.5 m per tick): east, then north, across most of the world.
    let peakHeap = heap();
    const leg = Math.floor(((n / 2 - 1.5) * 40) / 0.5);
    const startStalls = sim.stats.waitingTicks;
    const s0 = performance.now();
    for (let i = 0; i < leg * 2; i++) {
      const p = sim.player;
      sim.teleport(p.x + (i < leg ? 0.5 : 0), p.z - (i < leg ? 0 : 0.5));
      await Promise.resolve();
      sim.step();
      if (i % 60 === 0) peakHeap = Math.max(peakHeap, heap());
      expect(sim.resident.size).toBeLessThanOrEqual(25);
    }
    const walkMs = performance.now() - s0;
    const tilesCrossed = Math.round((leg * 2 * 0.5) / 40);
    const stallTicks = sim.stats.waitingTicks - startStalls;

    // One cross-border edit, then a dirty-only save.
    for (const key of ['0,0', '1,0']) await loadTile(store, doc, key);
    doc.apply({ kind: 'stamp', mode: 'raise', x: 20, z: 0, radius: 6, target: 0 });
    store.writes = 0;
    const save = await saveWorld(store, doc);

    const result = {
      tiles: n * n,
      objects,
      generateMs: Math.round(generateMs),
      initialSave: { ms: Math.round(created.report.ms), mib: mib(stored) },
      openManifestMs: Math.round(openMs * 10) / 10,
      firstTileReadyMs: Math.round(readyMs),
      first3x3Ms: Math.round(windowMs),
      tileLoadMs: {
        mean: Math.round((loads.reduce((a, b) => a + b, 0) / loads.length) * 100) / 100,
        max: Math.round(Math.max(...loads) * 100) / 100,
      },
      traverse: {
        ticks: leg * 2,
        ms: Math.round(walkMs),
        msPerTick: Math.round((walkMs / (leg * 2)) * 1000) / 1000,
        tilesCrossed,
        stallTicks,
      },
      residency: { peak: sim.stats.peak, mounted: sim.stats.mounted, released: sim.stats.released },
      heapMiB: { beforeOpen: mib(heapBefore), peakWhileStreaming: mib(peakHeap), delta: mib(peakHeap - heapBefore) },
      dirtySave: {
        tiles: save.written.length,
        writes: store.writes,
        kib: Math.round(save.bytes / 1024),
        ms: Math.round(save.ms),
      },
    };
    console.log('[world stress]', JSON.stringify(result, null, 2));
    if (process.env.WORLD_STRESS_OUT) writeFileSync(process.env.WORLD_STRESS_OUT, JSON.stringify(result, null, 2));

    expect(sim.stats.peak).toBeLessThanOrEqual(25);
    expect(sim.stats.released).toBeGreaterThan(0);
    expect(tilesCrossed).toBeGreaterThanOrEqual(n - 3);
    expect(stallTicks).toBeLessThan(leg / 10);
    expect(save.written.sort()).toEqual(['0,0', '1,0']);
    expect(store.writes).toBe(4);
    expect(doc.tiles.size).toBeLessThanOrEqual(2);
    expect(doc.manifest.tiles.length).toBe(n * n);
    expect(tileKey(0, 0)).toBe('0,0');
    sim.dispose();
  }, 120_000);
});
