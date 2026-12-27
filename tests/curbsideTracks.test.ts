import { describe, expect, it } from 'vitest';
import type { GroundStamp, ReactingGround } from '../src/webgpu/terrain/reactingGround';
import { createCurbsideTrackEmitter } from '../examples/curbside-city/island/trackEmitter';
import { classifyCurbsideGroundKind, reactingGroundResolutionForTier } from '../examples/curbside-city/island/reactGroundHook';

function fakeRg() {
  const stamps: GroundStamp[] = [];
  const updates: { dt: number; fx: number; fz: number }[] = [];
  let clears = 0;
  const rg = {
    stamp(s: GroundStamp) { stamps.push(s); },
    update(dt: number, fx: number, fz: number) { updates.push({ dt, fx, fz }); },
    clear() { clears++; stamps.length = 0; },
  } as unknown as ReactingGround;
  return { rg, stamps, updates, get clears() { return clears; } };
}

describe('Curbside reacting tracks (Job 86)', () => {
  it('assigns exact resolution tiers (512 phone/low/medium, 1024 high/ultra) and ground kinds across all towns', () => {
    expect(reactingGroundResolutionForTier('phone')).toBe(512);
    expect(reactingGroundResolutionForTier('low')).toBe(512);
    expect(reactingGroundResolutionForTier('medium')).toBe(512);
    expect(reactingGroundResolutionForTier('high')).toBe(1024);
    expect(reactingGroundResolutionForTier('ultra')).toBe(1024);

    expect(classifyCurbsideGroundKind('lowkey', 0, true)).toBe('sand');
    expect(classifyCurbsideGroundKind('palmera', 0, true)).toBe('sand');
    expect(classifyCurbsideGroundKind('northpass', 0.6, false)).toBe('snow');
    expect(classifyCurbsideGroundKind('northridge', 0.6, false)).toBe('snow');
    expect(classifyCurbsideGroundKind('northpass', 0, false)).toBe('gravel');
    expect(classifyCurbsideGroundKind('city', 0, false)).toBe('grass');
    expect(classifyCurbsideGroundKind('sterling', 0, false)).toBe('grass');
    expect(classifyCurbsideGroundKind('testlake', 0, false)).toBe('grass');
  });

  it('stamps player, police, traffic (4 & 2 wheels), officers, nearby pedestrians and only beached boats', () => {
    const f = fakeRg();
    const em = createCurbsideTrackEmitter();
    // Seed initial poses (zero stamps on first frame)
    em.step(0.016, f.rg, {
      focusX: 0, focusZ: 0, wetness: 0.3, snowRate: 0,
      playerCar: { key: 'pc', x: 0, z: 0, yaw: 0 },
      policeCars: [{ key: 'pol0', x: 5, z: 0, yaw: 0 }],
      trafficCars: [
        { key: 'tr0', x: -5, z: 0, yaw: 0, wheels: 4 },
        { key: 'tr1', x: 8, z: 0, yaw: 0, wheels: 2 },
        { key: 'far', x: 60, z: 60, yaw: 0, wheels: 4 },
      ],
      officers: [{ key: 'off0', x: 3, z: 0 }],
      peds: [{ key: 'ped0', x: -3, z: 0 }],
      beachedBoats: [
        { key: 'b_shore', x: 10, z: 0, yaw: 0, depth: 0.2, halfBeam: 1.1 },
        { key: 'b_sea', x: 12, z: 0, yaw: 0, depth: 4.5, halfBeam: 1.1 },
      ],
    });
    expect(f.stamps.length).toBe(0);

    // Move every actor forward ~0.8 m -> player, police, traffic, officers, ped, AND beached boat leave tracks!
    em.step(0.016, f.rg, {
      focusX: 0, focusZ: 0.8, wetness: 0.3, snowRate: 0,
      playerCar: { key: 'pc', x: 0, z: 0.8, yaw: 0 },
      policeCars: [{ key: 'pol0', x: 5, z: 0.8, yaw: 0 }],
      trafficCars: [
        { key: 'tr0', x: -5, z: 0.8, yaw: 0, wheels: 4 },
        { key: 'tr1', x: 8, z: 0.8, yaw: 0, wheels: 2 },
        { key: 'far', x: 60, z: 60.8, yaw: 0, wheels: 4 },
      ],
      officers: [{ key: 'off0', x: 3, z: 0.8 }],
      peds: [{ key: 'ped0', x: -3, z: 0.8 }],
      beachedBoats: [
        { key: 'b_shore', x: 10, z: 0.8, yaw: 0, depth: 0.2, halfBeam: 1.1 },
        { key: 'b_sea', x: 12, z: 0.8, yaw: 0, depth: 4.5, halfBeam: 1.1 },
      ],
    });

    const tires = f.stamps.filter((s) => s.shape === 'tire');
    const feet = f.stamps.filter((s) => s.shape === 'foot');
    const hulls = f.stamps.filter((s) => s.shape === 'hull');
    expect(tires.length).toBe(4 + 4 + 4 + 2); // player + police + car + bike; far culled!
    expect(feet.length).toBe(2); // officer + nearby pedestrian
    expect(hulls.length).toBe(1); // beached boat only; deep-sea boat skipped!
    expect(f.stamps[0].shape).toBe('tire'); // player prioritized first

    // Reset clears cached positions so next town / new life never draws streaks from old coords
    em.reset();
    f.stamps.length = 0;
    em.step(0.016, f.rg, {
      focusX: 100, focusZ: 100, wetness: 0, snowRate: 0,
      playerCar: { key: 'pc', x: 100, z: 100, yaw: 0 },
    });
    expect(f.stamps.length).toBe(0);
  });
});
