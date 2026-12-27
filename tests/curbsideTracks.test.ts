import { describe, expect, it } from 'vitest';
import type { GroundStamp, ReactingGround } from '../src/webgpu/terrain/reactingGround';
import {
  TRACK_SLOT_BOAT_BASE,
  TRACK_SLOT_OFFICER_BASE,
  TRACK_SLOT_PED_BASE,
  TRACK_SLOT_PLAYER_CAR,
  TRACK_SLOT_PLAYER_FOOT,
  TRACK_SLOT_POLICE_BASE,
  TRACK_SLOT_TRAFFIC_BASE,
  createCurbsideTrackEmitter,
} from '../examples/curbside-city/island/trackEmitter';
import { classifyCurbsideGroundKind, reactingGroundResolutionForTier } from '../examples/curbside-city/island/reactGroundHook';

function fakeRg() {
  const stamps: GroundStamp[] = [];
  const updates: { dt: number; fx: number; fz: number }[] = [];
  let clears = 0;
  const rg = {
    stamp(s: GroundStamp) { stamps.push({ ...s }); },
    update(dt: number, fx: number, fz: number) { updates.push({ dt, fx, fz }); },
    clear() { clears++; stamps.length = 0; },
  } as unknown as ReactingGround;
  return { rg, stamps, updates, get clears() { return clears; } };
}

describe('Curbside reacting tracks (Job 86 + Job 94)', () => {
  it('assigns exact resolution tiers (512 phone/low/medium, 1024 high/ultra) and town-wide ground kinds', () => {
    expect(reactingGroundResolutionForTier('phone')).toBe(512);
    expect(reactingGroundResolutionForTier('low')).toBe(512);
    expect(reactingGroundResolutionForTier('medium')).toBe(512);
    expect(reactingGroundResolutionForTier('high')).toBe(1024);
    expect(reactingGroundResolutionForTier('ultra')).toBe(1024);

    // Low Key & Palmera count as sand everywhere (Job 94 #4)
    expect(classifyCurbsideGroundKind('lowkey', 0)).toBe('sand');
    expect(classifyCurbsideGroundKind('palmera', 0)).toBe('sand');
    expect(classifyCurbsideGroundKind('northpass', 0.6)).toBe('snow');
    expect(classifyCurbsideGroundKind('northridge', 0.6)).toBe('snow');
    expect(classifyCurbsideGroundKind('northpass', 0)).toBe('gravel');
    expect(classifyCurbsideGroundKind('city', 0)).toBe('grass');
    expect(classifyCurbsideGroundKind('sterling', 0)).toBe('grass');
    expect(classifyCurbsideGroundKind('testlake', 0)).toBe('grass');
  });

  it('stamps player, police, traffic (4 & 2 wheels), officers, nearby pedestrians and only beached boats', () => {
    const f = fakeRg();
    const em = createCurbsideTrackEmitter();
    // Seed initial poses (zero stamps on first frame)
    em.step(0.016, f.rg, {
      focusX: 0, focusZ: 0, wetness: 0.3, snowRate: 0,
      playerCar: { slot: TRACK_SLOT_PLAYER_CAR, x: 0, z: 0, yaw: 0 },
      policeCars: [{ slot: TRACK_SLOT_POLICE_BASE + 0, x: 5, z: 0, yaw: 0 }],
      trafficCars: [
        { slot: TRACK_SLOT_TRAFFIC_BASE + 0, x: -5, z: 0, yaw: 0, wheels: 4 },
        { slot: TRACK_SLOT_TRAFFIC_BASE + 1, x: 8, z: 0, yaw: 0, wheels: 2 },
        { slot: TRACK_SLOT_TRAFFIC_BASE + 2, x: 60, z: 60, yaw: 0, wheels: 4 },
      ],
      officers: [{ slot: TRACK_SLOT_OFFICER_BASE + 0, x: 3, z: 0 }],
      peds: [{ slot: TRACK_SLOT_PED_BASE + 0, x: -3, z: 0 }],
      beachedBoats: [
        { slot: TRACK_SLOT_BOAT_BASE + 1, x: 10, z: 0, yaw: 0, depth: 0.2, halfBeam: 1.1 },
        { slot: TRACK_SLOT_BOAT_BASE + 2, x: 12, z: 0, yaw: 0, depth: 4.5, halfBeam: 1.1 },
      ],
    });
    expect(f.stamps.length).toBe(0);

    // Move every actor forward ~0.8 m -> player, police, traffic, officers, ped, AND beached boat leave tracks!
    em.step(0.016, f.rg, {
      focusX: 0, focusZ: 0.8, wetness: 0.3, snowRate: 0,
      playerCar: { slot: TRACK_SLOT_PLAYER_CAR, x: 0, z: 0.8, yaw: 0 },
      policeCars: [{ slot: TRACK_SLOT_POLICE_BASE + 0, x: 5, z: 0.8, yaw: 0 }],
      trafficCars: [
        { slot: TRACK_SLOT_TRAFFIC_BASE + 0, x: -5, z: 0.8, yaw: 0, wheels: 4 },
        { slot: TRACK_SLOT_TRAFFIC_BASE + 1, x: 8, z: 0.8, yaw: 0, wheels: 2 },
        { slot: TRACK_SLOT_TRAFFIC_BASE + 2, x: 60, z: 60.8, yaw: 0, wheels: 4 },
      ],
      officers: [{ slot: TRACK_SLOT_OFFICER_BASE + 0, x: 3, z: 0.8 }],
      peds: [{ slot: TRACK_SLOT_PED_BASE + 0, x: -3, z: 0.8 }],
      beachedBoats: [
        { slot: TRACK_SLOT_BOAT_BASE + 1, x: 10, z: 0.8, yaw: 0, depth: 0.2, halfBeam: 1.1 },
        { slot: TRACK_SLOT_BOAT_BASE + 2, x: 12, z: 0.8, yaw: 0, depth: 4.5, halfBeam: 1.1 },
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
      playerCar: { slot: TRACK_SLOT_PLAYER_CAR, x: 100, z: 100, yaw: 0 },
    });
    expect(f.stamps.length).toBe(0);
  });

  it('accumulates movement below 13 km/h for both tires and hulls (Job 94 #6)', () => {
    const f = fakeRg();
    const em = createCurbsideTrackEmitter();
    // Seed car & boat at z = 0
    em.step(0.016, f.rg, {
      focusX: 0, focusZ: 0, wetness: 0, snowRate: 0,
      playerCar: { slot: TRACK_SLOT_PLAYER_CAR, x: 0, z: 0, yaw: 0 },
      beachedBoats: [{ slot: TRACK_SLOT_BOAT_BASE + 1, x: 4, z: 0, yaw: 0, depth: 0.1, halfBeam: 1.0 }],
    });
    // Advance 0.02 m/frame (~4.3 km/h at 60 fps) over 4 frames = 0.08 m (> MIN_SEG 0.06 m)
    for (let i = 1; i <= 4; i++) {
      em.step(0.016, f.rg, {
        focusX: 0, focusZ: i * 0.02, wetness: 0, snowRate: 0,
        playerCar: { slot: TRACK_SLOT_PLAYER_CAR, x: 0, z: i * 0.02, yaw: 0 },
        beachedBoats: [{ slot: TRACK_SLOT_BOAT_BASE + 1, x: 4, z: i * 0.02, yaw: 0, depth: 0.1, halfBeam: 1.0 }],
      });
    }
    expect(f.stamps.filter((s) => s.shape === 'tire').length).toBe(4);
    expect(f.stamps.filter((s) => s.shape === 'hull').length).toBe(1);
  });

  it('forgets player car while on foot and player foot while driving, and resets on car swap (Job 94 #11)', () => {
    const f = fakeRg();
    const em = createCurbsideTrackEmitter();
    em.step(0.016, f.rg, {
      focusX: 0, focusZ: 0, wetness: 0, snowRate: 0,
      playerCar: { slot: TRACK_SLOT_PLAYER_CAR, x: 0, z: 0, yaw: 0, tag: 1 },
    });
    // Go on foot far away: pc is forgotten
    em.step(0.016, f.rg, {
      focusX: 2, focusZ: 0, wetness: 0, snowRate: 0,
      playerFoot: { slot: TRACK_SLOT_PLAYER_FOOT, x: 2, z: 0 },
    });
    // Enter a car 2 m away (still < MAX_SEG = 5.5 m!): must NOT streak from old car!
    f.stamps.length = 0;
    em.step(0.016, f.rg, {
      focusX: 2, focusZ: 2, wetness: 0, snowRate: 0,
      playerCar: { slot: TRACK_SLOT_PLAYER_CAR, x: 2, z: 2, yaw: 0, tag: 1 },
    });
    expect(f.stamps.length).toBe(0);

    // Swap car tag at a 2 m jump -> must NOT streak either!
    em.step(0.016, f.rg, {
      focusX: 4, focusZ: 2, wetness: 0, snowRate: 0,
      playerCar: { slot: TRACK_SLOT_PLAYER_CAR, x: 4, z: 2, yaw: 0, tag: 2 },
    });
    expect(f.stamps.length).toBe(0);
  });

  it('draws no track under a hop: a vehicle that was not on the ground in the last step starts anew', () => {
    const f = fakeRg(), em = createCurbsideTrackEmitter();
    const at = (z: number | null) => em.step(1 / 60, f.rg, {
      focusX: 0, focusZ: 0, wetness: 0, snowRate: 0,
      trafficCars: z === null ? [] : [{ slot: TRACK_SLOT_TRAFFIC_BASE, x: 0, z, yaw: 0 }],
    });
    at(0); expect(at(0.2)).toBe(4);
    at(null); at(null);
    expect(at(3.2)).toBe(0);
    expect(at(3.4)).toBe(4);
    for (const s of f.stamps) expect(Math.hypot(s.bx - s.ax, s.bz - s.az)).toBeLessThan(0.3);
  });
});
