import { describe, expect, it } from 'vitest';
import {
  MotionTileMap,
  TurnLodBiasController,
  TurnResolutionScaler,
  orderLookAheadWork,
  predictLookAheadHorizons,
} from '../src/webgpu/core/motionDetail';

describe('Job 258 · Detail that follows speed', () => {
  it('Part a: orders load/decode/upload/compile along 1s/3s/8s horizons and handles braking & turnarounds', () => {
    const cruise = predictLookAheadHorizons({ x: 0, z: 0, vx: 0, vz: -20 });
    expect(cruise.map((h) => h.t)).toEqual([1, 3, 8]);
    expect(cruise[0].z).toBeCloseTo(-20);
    expect(cruise[2].z).toBeCloseTo(-160);

    const braked = predictLookAheadHorizons({ x: 0, z: 0, vx: 0, vz: -20, braking: 1 });
    expect(Math.abs(braked[2].z)).toBeLessThan(Math.abs(cruise[2].z) * 0.5);

    const queue = orderLookAheadWork(
      { x: 0, z: 0, vx: 0, vz: -20 },
      [
        { id: 'behind-far', x: 0, z: 80, stage: 'load' },
        { id: 'ahead-1s-compile', x: 0, z: -22, stage: 'compile' },
        { id: 'ahead-3s-upload', x: 0, z: -65, stage: 'upload' },
        { id: 'near-safety', x: 0, z: 12, stage: 'load' },
      ],
    );
    expect(queue[0].id).toBe('ahead-1s-compile');
    expect(queue[1].id).toBe('near-safety');
    expect(queue[queue.length - 1].id).toBe('behind-far');
    expect(queue[queue.length - 1].horizonSec).toBe(-1);

    // U-turn reverses priorities immediately!
    const reversed = orderLookAheadWork(
      { x: 0, z: 0, vx: 0, vz: 20 },
      [
        { id: 'old-ahead', x: 0, z: -80, stage: 'load' },
        { id: 'new-ahead', x: 0, z: 65, stage: 'compile' },
      ],
    );
    expect(reversed[0].id).toBe('new-ahead');
  });

  it('Part b: drops quickly, holds briefly, returns slowly inside fixed target sub-rect without reallocating', () => {
    const scaler = new TurnResolutionScaler({ enabled: true, minScale: 0.7, holdSec: 0.2, recoverSec: 0.6 });
    const full = scaler.subRect(1280, 720);
    expect(full.width).toBe(1280);
    expect(full.height).toBe(720);

    // Fast turn drops scale rapidly.
    for (let i = 0; i < 6; i++) scaler.update(1 / 60, 3.5);
    const dropped = scaler.currentScale;
    expect(dropped).toBeLessThan(0.8);
    const rect = scaler.subRect(1280, 720);
    expect(rect.width).toBeLessThan(1280);
    expect(rect.uvScaleX).toBeCloseTo(rect.width / 1280, 4);

    // Stops turning: stays held during holdSec.
    scaler.update(0.1, 0);
    expect(scaler.currentScale).toBeCloseTo(dropped, 5);

    // Recovers slowly and reaches 1.0 smoothly.
    for (let i = 0; i < 60; i++) scaler.update(1 / 60, 0);
    expect(scaler.currentScale).toBeCloseTo(1, 3);
  });

  it('Part c: builds compact tile motion map keeping followed subject & signs pinned at full rate', () => {
    const map = new MotionTileMap(16, 9);
    const calm = map.update(0, 0, 2);
    expect(calm.rates.clouds).toBe(1);
    expect(calm.rates.ao).toBe(1);

    const fast = map.update(3.2, 0.5, 42, [{ u0: 0.4, v0: 0.4, u1: 0.6, v1: 0.6 }]);
    expect(fast.quarterTiles + fast.halfTiles).toBeGreaterThan(fast.fullTiles);
    expect(fast.rates.clouds).toBeLessThan(1);
    expect(fast.rates.reflections).toBeLessThan(1);
    // Center tile pinned -> full rate (255 in B, 255 in G).
    const centerOff = (4 * 16 + 8) * 4;
    expect(map.data[centerOff + 1]).toBe(255);
    expect(map.data[centerOff + 2]).toBe(255);
    map.dispose();
  });

  it('Part d: biases LOD only above threshold and restores nearest-to-center objects gradually', () => {
    const ctrl = new TurnLodBiasController({ enabled: true, thresholdRadPerSec: 1.8, restorePerFrame: 2 });
    const items = [
      { id: 'far-edge', centerDist: 0.95 },
      { id: 'center', centerDist: 0.05 },
      { id: 'mid-right', centerDist: 0.42 },
      { id: 'near-left', centerDist: 0.18 },
    ];
    expect(ctrl.update(0.9, items).lodBias).toBe(1);
    const turned = ctrl.update(3.1, items);
    expect(turned.lodBias).toBeGreaterThan(1.2);
    expect(turned.coarsenedCount).toBe(4);

    const r1 = ctrl.update(0, items);
    expect(r1.restoredIds).toEqual(['center', 'near-left']);
    expect(r1.coarsenedCount).toBe(2);
    const r2 = ctrl.update(0, items);
    expect(r2.restoredIds).toEqual(['mid-right', 'far-edge']);
    expect(r2.lodBias).toBe(1);
  });
});
