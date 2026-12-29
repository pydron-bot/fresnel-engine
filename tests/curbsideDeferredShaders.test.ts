/**
 * Unit tests for Curbside's prioritized, frame-sliced deferred shader queue (Job 194).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { DeferredShaders } from '../examples/curbside-city/deferredShaders';

function makeMesh(name: string): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  m.name = `${name}-mesh`;
  g.add(m);
  return g;
}

describe('DeferredShaders', () => {
  it('marks subtrees noPrewarm and releases on releaseAll', () => {
    const ds = new DeferredShaders({
      prewarmObjects: async () => ({ pipelines: 1, buildMs: 4, slices: 1, maxSliceMs: 4 }),
      sliceMs: () => 6,
      yieldTurn: async () => {},
      isHalted: () => false,
    });
    const root = makeMesh('fx');
    ds.register('fx', [root], { priority: 2 });
    expect(ds.isReady('fx')).toBe(false);
    expect(root.userData.noPrewarm).toBe(true);
    expect(root.children[0].userData.noPrewarm).toBe(true);

    ds.releaseAll();
    expect(ds.isReady('fx')).toBe(true);
    expect('noPrewarm' in root.userData).toBe(false);
    expect('noPrewarm' in root.children[0].userData).toBe(false);
  });

  it('runs priority order and bumps waited tags to the head', async () => {
    const order: string[] = [];
    const gaps: number[] = [];
    const ds = new DeferredShaders({
      prewarmObjects: async (objs, sliceMs) => {
        expect(sliceMs).toBe(6);
        order.push(objs[0].name);
        return { pipelines: 2, buildMs: 12, slices: 2, maxSliceMs: 6.5 };
      },
      sliceMs: () => 6,
      gapMs: () => 96,
      yieldTurn: async (ms = 0) => { gaps.push(ms); },
      isHalted: () => false,
    });

    ds.register('far', [makeMesh('far')], { priority: 8 });
    ds.register('weapons', [makeMesh('weapons')], { priority: 3 });
    ds.register('boats', [makeMesh('boats')], { priority: 6 });

    // Waiting for 'boats' twice bumps it above 'weapons' and records the waits out of sight.
    expect(ds.wait('boats')).toBe(false);
    expect(ds.wait('boats')).toBe(false);
    await new Promise((r) => setTimeout(r, 20));

    const snap = ds.snapshot();
    expect(order).toEqual(['boats', 'weapons', 'far']);
    expect(snap.pending).toEqual([]);
    expect(snap.waits.boats).toBe(2);
    expect(snap.totalWaits).toBe(2);
    expect(snap.totalPipelines).toBe(6);
    expect(snap.totalSlices).toBe(6);
    expect(snap.maxSliceMs).toBe(6.5);
    expect(gaps).toEqual([96, 96, 96]);
  });

  it('disables cleanly and runs before() hook once prior to prewarm', async () => {
    let prepared = 0;
    const ds = new DeferredShaders({
      prewarmObjects: async () => {
        expect(prepared).toBe(1);
        return { pipelines: 1, buildMs: 3, slices: 1, maxSliceMs: 3 };
      },
      sliceMs: () => 16,
      yieldTurn: async () => {},
      isHalted: () => false,
    });
    ds.register('weapons', [makeMesh('weapons')], {
      priority: 1,
      before: () => { prepared++; },
    });
    ds.start();
    await new Promise((r) => setTimeout(r, 20));
    expect(prepared).toBe(1);
    expect(ds.isReady('weapons')).toBe(true);

    ds.setEnabled(false);
    const g = makeMesh('skipped');
    ds.register('skipped', [g], { priority: 1 });
    expect(ds.isReady('skipped')).toBe(true);
    expect(g.userData.noPrewarm).toBeUndefined();
    expect(ds.allReady()).toBe(true);
  });

  it('reports allReady truthfully and flushes pending groups in whenAllReady', async () => {
    const seen: string[] = [];
    const gaps: number[] = [];
    const ds = new DeferredShaders({
      prewarmObjects: async (objs) => {
        seen.push(objs[0].name);
        await new Promise((r) => setTimeout(r, 5));
        return { pipelines: 1, buildMs: 5, slices: 1, maxSliceMs: 5 };
      },
      sliceMs: () => 2,
      urgentSliceMs: () => 24,
      startDelayMs: () => 12_000,
      gapMs: () => 1_200,
      yieldTurn: async (ms = 0) => { gaps.push(ms); },
      isHalted: () => false,
    });
    ds.register('boats', [makeMesh('boats')], { priority: 1 });
    ds.register('far', [makeMesh('far')], { priority: 8 });
    expect(ds.allReady()).toBe(false);
    expect(ds.snapshot().allReady).toBe(false);

    ds.start();
    await ds.whenAllReady();
    ds.stop();
    expect(ds.allReady()).toBe(true);
    expect(ds.snapshot().allReady).toBe(true);
    expect(ds.snapshot().pending).toEqual([]);
    expect(seen).toEqual(['boats', 'far']);
    expect(gaps).toEqual([]);
  });
});
