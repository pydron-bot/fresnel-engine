import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  HEADLIGHT_REACH_HIGH,
  HEADLIGHT_REACH_LOW,
  HEADLIGHT_SLOTS,
  HeadlightSlots,
  evalHeadlightBeam,
  worldLight,
} from '../src/world/worldLight';
import { pointInPolygon } from '../src/world/cityMap';
import { GLOW } from '../src/vfx/glowSprites';
import { brakePoolParams } from '../examples/curbside-city/curbsideFlourishes';
import { GRID_CELL, GRID_COLS, PowerGridController } from '../examples/curbside-city/powerGrid';
import {
  CITY_SUBSTATIONS,
  LIGHTS_OUT_HOUR,
  LIGHTS_OUT_REWARD,
  LightsOutController,
  type LightsOutExit,
} from '../examples/curbside-city/lightsOut';

describe('analytic headlights (evalHeadlightBeam)', () => {
  it('lights facing walls brighter than rear-facing surfaces and falls off with distance', () => {
    const nearFacing = evalHeadlightBeam(0, 0.5, 10, 0, 0, -1, 0, 0.72, 0, 0, 0, 1, 1, 0, 1, 0, 3);
    const farFacing = evalHeadlightBeam(0, 0.5, 30, 0, 0, -1, 0, 0.72, 0, 0, 0, 1, 1, 0, 1, 0, 3);
    const awayFacing = evalHeadlightBeam(0, 0.5, 10, 0, 0, 1, 0, 0.72, 0, 0, 0, 1, 1, 0, 1, 0, 3);
    const behindCar = evalHeadlightBeam(0, 0.5, -10, 0, 0, 1, 0, 0.72, 0, 0, 0, 1, 1, 0, 1, 0, 3);

    expect(nearFacing).toBeGreaterThan(farFacing * 3);
    expect(nearFacing).toBeGreaterThan(awayFacing * 4);
    expect(behindCar).toBe(0);
    expect(evalHeadlightBeam(0, 0.5, HEADLIGHT_REACH_LOW + 2, 0, 0, -1, 0, 0.72, 0, 0, 0, 1, 1, 0, 1, 0, 3)).toBe(0);
    expect(evalHeadlightBeam(0, 0.5, HEADLIGHT_REACH_HIGH - 4, 0, 0, -1, 0, 0.72, 0, 0, 0, 1, 1, 0, 1, 1, 3)).toBeGreaterThan(0);
    expect(evalHeadlightBeam(0, 0.5, HEADLIGHT_REACH_HIGH + 2, 0, 0, -1, 0, 0.72, 0, 0, 0, 1, 1, 0, 1, 1, 3)).toBe(0);
  });

  it('enforces a horizontal cut-off on low beam while high beam opens upward', () => {
    const lowOnRoad = evalHeadlightBeam(0, 0.0, 20, 0, 1, 0, 0, 0.72, 0, 0, 0, 1, 1, 0, 1, 0, 3);
    const lowAboveHorizon = evalHeadlightBeam(0, 3.2, 20, 0, 0, -1, 0, 0.72, 0, 0, 0, 1, 1, 0, 1, 0, 3);
    const highAboveHorizon = evalHeadlightBeam(0, 3.2, 20, 0, 0, -1, 0, 0.72, 0, 0, 0, 1, 1, 0, 1, 1, 3);

    expect(lowOnRoad).toBeGreaterThan(0.008);
    expect(lowAboveHorizon).toBeLessThan(0.01);
    expect(highAboveHorizon).toBeGreaterThan(0.05);
  });

  it('handles smashed left/right headlights and merges two lamps with distance', () => {
    // At close range (4 m), left lamp lights left side stronger than right side.
    const leftWithLeft = evalHeadlightBeam(-0.7, 0.4, 4, 0, 0, -1, 0, 0.72, 0, 0, 0, 1, 1, 0, 1, 0, 1);
    const rightWithLeft = evalHeadlightBeam(0.7, 0.4, 4, 0, 0, -1, 0, 0.72, 0, 0, 0, 1, 1, 0, 1, 0, 1);
    const bothOut = evalHeadlightBeam(0, 0.4, 4, 0, 0, -1, 0, 0.72, 0, 0, 0, 1, 1, 0, 1, 0, 0);
    expect(leftWithLeft).toBeGreaterThan(rightWithLeft);
    expect(bothOut).toBe(0);

    // At 25 m, the two lamps overlap strongly down the centerline.
    const centerBoth = evalHeadlightBeam(0, 0.4, 25, 0, 0, -1, 0, 0.72, 0, 0, 0, 1, 1, 0, 1, 0, 3);
    const centerOne = evalHeadlightBeam(0, 0.4, 25, 0, 0, -1, 0, 0.72, 0, 0, 0, 1, 1, 0, 1, 0, 1);
    expect(centerBoth).toBeCloseTo(centerOne * 2, 4);
  });

  it('shines where a pitched or rolled car points', () => {
    // Nose pitched up (+Y) lights high wall ahead instead of ground.
    const pitchUp = evalHeadlightBeam(0, 8, 12, 0, 0, -1, 0, 0.72, 0, 0, 0.6, 0.8, 1, 0, 1, 0, 3);
    const levelSame = evalHeadlightBeam(0, 8, 12, 0, 0, -1, 0, 0.72, 0, 0, 0, 1, 1, 0, 1, 0, 3);
    expect(pitchUp).toBeGreaterThan(0.05);
    expect(levelSame).toBe(0);
  });
});

describe('HeadlightSlots', () => {
  it('reserves slot 0 for priority car, enforces tier cap, and crossfades smoothly on hand-off', () => {
    const slots = new HeadlightSlots();
    slots.setCap(3);
    const player = { id: 'player' };
    const a = { id: 'a' }, b = { id: 'b' }, c = { id: 'c' }, d = { id: 'd' };

    slots.begin(0, 0);
    slots.offer({ key: a, x: 10, y: 0.7, z: 0, fx: 0, fy: 0, fz: 1, rx: 1, rz: 0, strength: 1 });
    slots.offer({ key: b, x: 20, y: 0.7, z: 0, fx: 0, fy: 0, fz: 1, rx: 1, rz: 0, strength: 1 });
    slots.offer({ key: c, x: 30, y: 0.7, z: 0, fx: 0, fy: 0, fz: 1, rx: 1, rz: 0, strength: 1 });
    slots.offer({ key: player, x: 0, y: 0.7, z: 0, fx: 0, fy: 0, fz: 1, rx: 1, rz: 0, strength: 1, priority: true });
    slots.end(0.5);

    expect(worldLight.headlightCount.value).toBe(3);
    expect(slots.slots[0].key).toBe(player);
    expect(slots.slots[1].key).toBe(a);
    expect(slots.slots[2].key).toBe(b);
    expect(slots.slots[3].key).toBeNull();
    expect(slots.slots[1].weight).toBe(1);

    // Replace `a` with `d`: slot 1 fades down first (never pops directly to `d` at weight 1!).
    slots.begin(0, 0);
    slots.offer({ key: player, x: 0, y: 0.7, z: 0, fx: 0, fy: 0, fz: 1, rx: 1, rz: 0, strength: 1, priority: true });
    slots.offer({ key: b, x: 20, y: 0.7, z: 0, fx: 0, fy: 0, fz: 1, rx: 1, rz: 0, strength: 1 });
    slots.offer({ key: d, x: 5, y: 0.7, z: 0, fx: 0, fy: 0, fz: 1, rx: 1, rz: 0, strength: 1 });
    slots.end(0.08);
    expect(slots.slots[1].key).toBe(a);
    expect(slots.slots[1].weight).toBeLessThan(1);
    expect(slots.slots[1].weight).toBeGreaterThan(0);

    // After finishing the fade-out, `d` takes over cleanly and ramps up.
    for (let i = 0; i < 6; i++) {
      slots.begin(0, 0);
      slots.offer({ key: player, x: 0, y: 0.7, z: 0, fx: 0, fy: 0, fz: 1, rx: 1, rz: 0, strength: 1, priority: true });
      slots.offer({ key: b, x: 20, y: 0.7, z: 0, fx: 0, fy: 0, fz: 1, rx: 1, rz: 0, strength: 1 });
      slots.offer({ key: d, x: 5, y: 0.7, z: 0, fx: 0, fy: 0, fz: 1, rx: 1, rz: 0, strength: 1 });
      slots.end(0.08);
    }
    expect(slots.slots[1].key).toBe(d);
    expect(slots.slots[1].weight).toBeGreaterThan(0.5);

    slots.setCap(HEADLIGHT_SLOTS);
    slots.clear();
    expect(worldLight.headlightActive.value).toBe(0);
  });
});

describe('PowerGridController', () => {
  it('cascades block-by-block with flickers, protects generator islands, and restores cleanly', () => {
    const bangs: string[] = [];
    const grid = new PowerGridController({
      syncWorld: false,
      areas: [
        { id: 'downtown-0', name: 'GLASS HEIGHTS', poly: [[-100, -100], [100, -100], [100, 100], [-100, 100]] },
        { id: 'industrial-2', name: 'RUSTWATER DOCKS', poly: [[100, -100], [300, -100], [300, 300], [100, 300]] },
      ],
      generators: [
        { id: 'hospital', x: 175, z: -37, radius: 40 },
        { id: 'police', x: -104, z: 101, radius: 40 },
      ],
      onBang: (ev) => bangs.push(ev.districtId),
    });

    grid.failDistrict('downtown-0', 0, 0, 80);
    // Mid-transition: some blocks flickering (0 < v < 1), others not started yet.
    for (let i = 0; i < 8; i++) grid.step(0.2);
    expect(grid.powerFraction()).toBeLessThan(1);
    expect(grid.powerFraction()).toBeGreaterThan(0);

    // Finish outage across all districts.
    grid.failAll(0, 0, 90);
    for (let i = 0; i < 120; i++) grid.step(0.2);
    expect(bangs.length).toBeGreaterThanOrEqual(2);
    expect(grid.powerValueAt(175, -37)).toBe(1); // hospital generator stays lit!
    expect(grid.powerValueAt(-104, 101)).toBe(1); // police generator stays lit!
    expect(grid.powerValueAt(20, 20)).toBe(0);
    expect(grid.cityGlow).toBeCloseTo(0.08, 2);

    // Restore one district only.
    grid.restoreDistrict('downtown-0', 0, 0, 120);
    for (let i = 0; i < 60; i++) grid.step(0.2);
    expect(grid.powerValueAt(20, 20)).toBe(1);
    expect(grid.powerValueAt(220, 180)).toBe(0);

    // Instant full reset.
    grid.restoreAll();
    expect(grid.isBlackout).toBe(false);
    expect(grid.powerFraction()).toBe(1);
    expect(grid.cityGlow).toBe(1);
  });
});

describe('LightsOutController', () => {
  function makeHarness() {
    let hour = 14.5;
    let blackoutAudio = false;
    let vanHp = 100;
    let vanReleased = 0;
    let rewardCash = 0;
    let rewardScore = 0;
    let vanFree = true;
    const failed: string[] = [];
    const grid = new PowerGridController({
      syncWorld: false,
      areas: CITY_SUBSTATIONS.map((s) => ({
        id: s.id, name: s.name,
        poly: [[s.x - 90, s.z - 90], [s.x + 90, s.z - 90], [s.x + 90, s.z + 90], [s.x - 90, s.z + 90]],
      })),
    });
    const ctrl = new LightsOutController({
      powerGrid: grid,
      getHour: () => hour,
      setHour: (h) => { hour = h; },
      setBlackoutAudio: (on) => { blackoutAudio = on; },
      onCall: vi.fn(),
      onToast: vi.fn(),
      onFailed: (why) => { failed.push(why); },
      onReward: (c, s) => { rewardCash = c; rewardScore = s; },
      onSpawnCrewVan: () => vanFree,
      onStepCrewVan: () => ({ x: 185, z: 165, hp: vanHp, stopped: vanHp <= 0 }),
      onReleaseCrewVan: () => { vanReleased++; },
    });
    return {
      ctrl, grid,
      getHour: () => hour,
      getBlackoutAudio: () => blackoutAudio,
      setVanHp: (v: number) => { vanHp = v; },
      getVanReleased: () => vanReleased,
      noVan: () => { vanFree = false; },
      failed,
      getReward: () => ({ cash: rewardCash, score: rewardScore }),
    };
  }

  it('plays through failing -> chase -> checkpoint -> restore 5 substations -> finale -> passed', () => {
    const h = makeHarness();
    h.ctrl.start();
    expect(h.ctrl.phase).toBe('failing');
    expect(h.getHour()).toBe(LIGHTS_OUT_HOUR);
    expect(h.getBlackoutAudio()).toBe(true);

    // Advance failing act into chase.
    for (let i = 0; i < 90; i++) h.ctrl.step(0.2, 0, 0);
    expect(h.ctrl.phase).toBe('chase');

    // Stop the dark van -> reaches checkpoint & enters restore.
    h.setVanHp(0);
    h.ctrl.step(0.2, 185, 165);
    expect(h.ctrl.phase).toBe('restore');
    expect(h.ctrl.checkpoint).toBe('restore');

    // Hit all 5 substations in order (Glass Heights last).
    for (const sub of CITY_SUBSTATIONS) {
      h.ctrl.step(0.2, sub.x, sub.z);
    }
    expect(h.ctrl.phase).toBe('finale');
    expect(h.getBlackoutAudio()).toBe(false);

    // Finish finale -> passed & everything restored.
    for (let i = 0; i < 25; i++) h.ctrl.step(0.2, 0, -8);
    expect(h.ctrl.active).toBe(false);
    expect(h.ctrl.lastExit).toBe('passed');
    expect(h.getReward().cash).toBe(LIGHTS_OUT_REWARD);
    expect(h.getReward().score).toBeGreaterThan(0);
    expect(h.getHour()).toBe(14.5);
    expect(h.grid.isBlackout).toBe(false);
  });

  it('supports retry from checkpoint at restore phase', () => {
    const h = makeHarness();
    h.ctrl.start();
    for (let i = 0; i < 90; i++) h.ctrl.step(0.2, 0, 0);
    h.setVanHp(0);
    h.ctrl.step(0.2, 185, 165);
    expect(h.ctrl.checkpoint).toBe('restore');
    h.ctrl.cleanup('failed');
    h.ctrl.retry();
    expect(h.ctrl.phase).toBe('restore');
    expect(h.getBlackoutAudio()).toBe(true);
  });

  it('has every substation on a road of its own district', () => {
    const map = JSON.parse(readFileSync(new URL('../examples/public/assets/curbside/maps/city.json', import.meta.url), 'utf8')) as {
      areas: { style: string; name: string; poly: [number, number][] }[];
      roads: { nodes: { id: string; x: number; z: number }[]; edges: { a: string; b: string; width: number }[] };
    };
    const at = new Map(map.roads.nodes.map((n) => [n.id, n]));
    for (const s of CITY_SUBSTATIONS) {
      const area = map.areas[Number(s.id.split('-')[1])];
      expect(area.name).toBe(s.name.toUpperCase());
      expect(pointInPolygon(area.poly, s.x, s.z)).toBe(true);
      const off = Math.min(...map.roads.edges.map((e) => {
        const a = at.get(e.a)!, b = at.get(e.b)!, dx = b.x - a.x, dz = b.z - a.z;
        const t = Math.max(0, Math.min(1, ((s.x - a.x) * dx + (s.z - a.z) * dz) / (dx * dx + dz * dz)));
        return Math.hypot(a.x + dx * t - s.x, a.z + dz * t - s.z) - e.width / 2;
      }));
      expect(off).toBeLessThan(-2);
    }
    // And no district has streets the grid leaves lit.
    for (const a of map.areas) for (const p of a.poly) expect(Math.max(Math.abs(p[0]), Math.abs(p[1]))).toBeLessThan((GRID_COLS * GRID_CELL) / 2);
  });

  it('runs out of time in the chase, and starts over with the van next time', () => {
    const h = makeHarness();
    h.ctrl.start();
    for (let i = 0; i < 90; i++) h.ctrl.step(0.2, 0, 0);
    expect(h.ctrl.snapshot().goal).toBe('Find the van without lights');
    for (let i = 0; i < 700 && h.ctrl.active; i++) h.ctrl.step(0.2, 0, 0);
    expect(h.failed).toEqual(['The van got away']);
    expect(h.ctrl.lastExit).toBe('failed');
    expect(h.getHour()).toBe(14.5);
    expect(h.grid.isBlackout).toBe(false);
    h.ctrl.retry();
    expect(h.ctrl.phase).toBe('failing');
  });

  it('goes on to the substations when the town has no van to give', () => {
    const h = makeHarness();
    h.noVan();
    h.ctrl.start();
    for (let i = 0; i < 90; i++) h.ctrl.step(0.2, 0, 0);
    expect(h.ctrl.phase).toBe('restore');
    expect(h.ctrl.snapshot().target).toMatchObject({ id: CITY_SUBSTATIONS[0].id });
  });

  it('leaves everything alone when it ends without being on', () => {
    const h = makeHarness();
    h.ctrl.cleanup('mapChange');
    expect(h.ctrl.lastExit).toBeNull();
    expect(h.getVanReleased()).toBe(0);
  });

  it.each<LightsOutExit>(['passed', 'failed', 'left', 'arrested', 'wasted', 'mapChange', 'reload'])(
    'restores hour, grid, audio, and van cleanly on exit: %s',
    (exit) => {
      const h = makeHarness();
      h.ctrl.start();
      h.grid.step(1.0);
      expect(h.grid.isBlackout).toBe(true);
      h.ctrl.cleanup(exit);
      expect(h.ctrl.active).toBe(false);
      expect(h.ctrl.lastExit).toBe(exit);
      expect(h.getHour()).toBe(14.5);
      expect(h.getBlackoutAudio()).toBe(false);
      expect(h.grid.isBlackout).toBe(false);
      expect(h.grid.cityGlow).toBe(1);
      expect(h.getVanReleased()).toBeGreaterThanOrEqual(1);
    },
  );
});

describe('twin-lamp rear brake wash (GLOW.tailWash)', () => {
  it('stays shorter, wider, and flat (< FACING_FLAG) with zero long straight slab', () => {
    expect(GLOW.tailWash).toBe(7);
    const wetNight = brakePoolParams(10, 20, 0, 1, 1, 1, 2.2, 0.95, 0)!;
    expect(wetNight.width).toBeGreaterThanOrEqual(2.5);
    expect(wetNight.length).toBeLessThan(3.6);
    expect(wetNight.width / wetNight.length).toBeGreaterThan(0.7);
  });
});
