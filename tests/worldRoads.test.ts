import { describe, expect, it } from 'vitest';
import { HighwayRole, HighwayTraffic, type HighwayKind, type HighwayRoad } from '../src/ai/highway';
import { RibbonStream, RoadLine, RoadPlaces, roadSpot, type RoadPlace } from '../src/experimental/roads';

const POINTS = [{ x: 0, z: 0 }, { x: 900, z: 0, y: 4 }, { x: 1900, z: 700, y: 20 }, { x: 3000, z: 700, y: 9 }, { x: 4200, z: 0 }];
const EAST = { from: [1, 0], to: [1, 0] } as const;

describe('a road as a line', () => {
  const line = new RoadLine(POINTS, EAST);

  it('goes through its points, sets out and comes in as told, and is as long as it says', () => {
    const p = roadSpot(), q = roadSpot();
    for (const { x, y = 0, z } of POINTS) {
      line.at(line.along(x, z, 0), 0, p);
      expect(Math.hypot(p.x - x, p.z - z)).toBeLessThan(0.1);
      expect(Math.abs(p.y - y)).toBeLessThan(0.05);
    }
    for (const s of [0, line.length]) { line.at(s, 0, p); expect(p.dx).toBeGreaterThan(0.9999); }
    let long = 0;
    line.at(0, 0, p);
    for (let s = 1; s <= line.length; s++) { line.at(s, 0, q); long += Math.hypot(q.x - p.x, q.z - p.z); Object.assign(p, q); }
    expect(Math.abs(long - Math.floor(line.length))).toBeLessThan(1);
  });

  it('has no corner and no jerk: nobody at 30 m/s is thrown about', () => {
    const a = roadSpot(), b = roadSpot();
    let turn = 0, jerk = 0;
    for (let s = 0; s < line.length - 1; s++) {
      line.at(s, 0, a); line.at(s + 1, 0, b);
      turn = Math.max(turn, Math.acos(Math.min(1, a.dx * b.dx + a.dz * b.dz)));
      jerk = Math.max(jerk, Math.abs(b.bend - a.bend));
    }
    expect(turn).toBeLessThan(1 / 300);
    // m/s³ at 30 m/s.
    expect(jerk * 27000).toBeLessThan(1);
  });

  it('climbs no higher and dips no lower than it is told', () => {
    const p = roadSpot(), flat = new RoadLine([{ x: 0, z: 0 }, { x: 500, z: 0 }, { x: 900, z: 0, y: 30 }, { x: 1300, z: 0, y: 30 }]);
    for (let s = 0; s <= flat.length; s += 3) {
      const { y, climb } = flat.at(s, 0, p);
      expect(y).toBeGreaterThan(-1e-6); expect(y).toBeLessThan(30 + 1e-6);
      if (s < 490) expect(Math.abs(climb)).toBeLessThan(1e-6);
    }
  });

  it('has as much straight road before and after as it is told', () => {
    const p = roadSpot(), all = new RoadLine(POINTS, { ...EAST, before: 400, after: 250 });
    expect(all.length).toBeCloseTo(line.length + 650, 0);
    for (let s = 0; s < 395; s += 5) { const { x, z } = all.at(s, 0, p); expect(z).toBe(0); expect(x).toBeCloseTo(s - 400, 1); }
    expect(all.at(all.length, 0, p).x).toBeCloseTo(4450, 3);
  });

  it('knows its right side, leans into its bends and finds a place beside it again', () => {
    const p = roadSpot(), c = roadSpot();
    for (let s = 30; s < line.length - 30; s += 37) for (const side of [-60, 0, 8]) {
      line.at(s, side, p); line.at(s, 0, c);
      expect((p.x - c.x) * -c.dz + (p.z - c.z) * c.dx).toBeCloseTo(side, 6);
      expect(Math.abs(line.along(p.x, p.z, s + 200) - s)).toBeLessThan(0.6);
      expect(Math.sign(c.lean) * Math.sign(c.bend)).toBeGreaterThanOrEqual(0);
    }
  });

  it('goes straight on past its ends, and refuses nonsense', () => {
    const p = line.at(-50, 2, roadSpot());
    expect([p.x, p.z].map((v) => Math.round(v * 100) / 100)).toEqual([-50, 2]);
    expect(line.along(-50, 0)).toBeCloseTo(-50, 3);
    expect(line.along(4260, 0, 4000)).toBeCloseTo(line.length + 60, 1);
    expect(() => new RoadLine([{ x: 0, z: 0 }])).toThrow(/two points/);
    expect(() => new RoadLine([{ x: 0, z: 0 }, { x: 0, z: 0 }])).toThrow(/the same/);
    expect(() => line.at(NaN, 0, p)).toThrow(/no number/);
  });
});

describe('the pieces along it', () => {
  const run = (o: { late?: number; speed?: number; turns?: number } = {}): void => {
    const { late = 0, speed = 30, turns = 0 } = o, waiting: { t: number; ticket: number }[] = [], slots = new Map<string, number>();
    let frame = 0;
    const host = {
      build: (_p: number, _l: number, ticket: number) => { waiting.push({ t: frame + late, ticket }); },
      commit: (p: number, l: number, slot: number) => { const k = `${l}:${slot}`; expect(slots.has(k)).toBe(false); slots.set(k, p); },
      hide: (l: number, slot: number) => { expect(slots.delete(`${l}:${slot}`)).toBe(true); },
    };
    const r = new RibbonStream({ length: 20_000, piece: 100, levels: [{ to: 200 }, { to: 600 }, { to: 1200 }], lead: 4 }, host);
    let s = 10_000, way = 1, clock = 0;
    for (; frame < 9000; frame++) {
      if (turns && frame % turns === turns - 1) way = -way;
      s += (way * speed) / 60;
      if (s < 0 || s > 20_000) way = -way;
      while (waiting.length && waiting[0].t <= frame) r.arrived(waiting.shift()!.ticket, null);
      r.update(s, way, speed, 1, () => (clock += 0.4));
      if (frame < 200) continue;
      // Every piece within sight, once.
      const here = [...slots.values()];
      expect(new Set(here).size).toBe(here.length);
      for (let i = Math.max(0, Math.floor((s - 1000) / 100)); i <= Math.min(199, Math.floor((s + 1000) / 100)); i++) expect(r.shown[i]).toBeGreaterThanOrEqual(0);
      const at = Math.min(199, Math.max(0, Math.floor(s / 100)));
      expect(r.shown[at]).toBe(0);
    }
    expect(r.stats.resident).toBe(slots.size);
  };

  it('are never missing and never there twice', () => run());
  it('also at 90 m/s with a worker that takes a quarter of a second', () => run({ late: 15, speed: 90 }));
  it('also when somebody turns round again and again', () => run({ late: 6, turns: 170 }));

  it('come again when one is lost', () => {
    const asked: number[] = [], r = new RibbonStream({ length: 300, piece: 100, levels: [{ to: 500 }] }, { build: (_p, _l, t) => { asked.push(t); }, commit: () => {}, hide: () => {} });
    r.update(0, 1, 0);
    expect(asked.length).toBe(3);
    expect(r.whole).toBe(false);
    r.failed(asked[0]);
    r.arrived(asked[1], null); r.arrived(asked[2], null);
    r.update(0, 1, 0, 9);
    expect(asked.length).toBe(4);
    r.arrived(asked[3], null);
    r.update(0, 1, 0, 9);
    expect(r.whole).toBe(true);
    expect(() => r.arrived(asked[3], null)).toThrow(/nobody asked/);
  });
});

describe('the places along it', () => {
  const A: RoadPlace = { id: 'a', x: 0, y: 0, z: 0, reach: 400 }, B: RoadPlace = { id: 'b', x: 6000, y: 12, z: 1800, reach: 300 };
  const drive = (speed: number, takes: number, places = [A, B], sight = 900): { log: string[]; p: RoadPlaces; to: (x: number, z: number) => void } => {
    const log: string[] = [], begun = new Map<string, number>();
    let t = 0, x = 0, z = 0;
    const p = new RoadPlaces(places, { sight, takes: 20 }, (q) => { log.push(`build ${q.id}`); begun.set(q.id, t); }, (q) => { log.push(`drop ${q.id}`); begun.delete(q.id); });
    const to = (tx: number, tz: number): void => {
      const far = Math.hypot(tx - x, tz - z), n = Math.ceil(far / (speed / 60)), sx = x, sz = z;
      for (let i = 1; i <= n; i++) {
        t += 1 / 60; x = sx + ((tx - sx) * i) / n; z = sz + ((tz - sz) * i) / n;
        for (const [id, since] of begun) if (t - since >= takes) { begun.delete(id); p.done(id, takes); }
        if (p.update(x, 0, z, speed)) log.push('shift');
        // Whatever can be seen is drawn in its own numbers, and there is only one of it.
        const seen = p.places.filter((q) => q.far < sight);
        expect(seen.length).toBeLessThanOrEqual(1);
        if (seen.length) expect([p.zero.x, p.zero.y, p.zero.z]).toEqual([seen[0].place.x, seen[0].place.y, seen[0].place.z]);
        // A float is a millimeter fine out to 8 km, and here much finer.
        expect(Math.hypot(p.zero.x - x, p.zero.z - z)).toBeLessThan(4200);
        if (t > takes + 1) expect(p.late).toBe(null);
      }
    };
    return { log, p, to };
  };

  it('are built in time and let go of behind, with one change of numbers', () => {
    const { log, to } = drive(25, 20);
    to(6000, 1800);
    expect(log).toEqual(['build a', 'drop a', 'shift', 'build b']);
    to(0, 0);
    expect(log.slice(4)).toEqual(['drop b', 'shift', 'build a']);
  });

  it('are not built and dropped in turn by somebody who drives to and fro between them', () => {
    const { log, to } = drive(25, 8);
    for (let i = 0; i < 6; i++) { to(2900, 870); to(3080, 924); }
    expect(log.filter((l) => l !== 'shift').length).toBeLessThanOrEqual(3);
    expect(log.filter((l) => l === 'shift').length).toBeLessThanOrEqual(1);
  });

  it('leave round numbers for a long way between them', () => {
    const { log, p, to } = drive(90, 5, [A, { ...B, x: 60_000 }]);
    to(60_000, 1800);
    expect(log.filter((l) => l === 'shift').length).toBeGreaterThan(5);
    expect(p.zero.x).toBe(60_000);
  });

  it('say who is late, and by how much two are too near each other', () => {
    const p = new RoadPlaces([A, B], { sight: 900 }, () => {}, () => {});
    p.update(0, 0, 0, 10);
    expect(p.late?.id).toBe('a');
    p.done('a', 3);
    p.update(0, 0, 0, 10);
    expect([p.late, p.places[0].seen, p.takes]).toEqual([null, true, 3]);
    expect(() => new RoadPlaces([A, { ...B, x: 1500 }], { sight: 900 }, () => {}, () => {})).toThrow(/apart/);
  });
});

describe('traffic on a road with a town at each end', () => {
  const KINDS: HighwayKind[] = [{ length: 4.8, width: 1.8, share: 4, power: 80, accel: 1.5, top: 34, heavy: false }, { length: 14, width: 2.5, share: 1, power: 15, accel: 0.7, top: 28, heavy: true }];
  const road = (open: boolean): HighwayRoad => ({ length: 5000, laneWidth: 3.5, lanes: () => 2, width: () => 2, laneEnd: () => Infinity, grade: () => 0, limit: (x) => (x < 300 || x > 4700 ? 17 : 27), slow: () => Infinity, density: () => 9, ramps: [], open });
  const make = (open: boolean, onEnd?: (i: number) => void): HighwayTraffic => new HighwayTraffic({ roads: [road(open), road(open)], kinds: KINDS, seed: 3, most: 120, onEnd });

  it('comes out of the towns and goes into them, as thick at the ends as in the middle', () => {
    let gone = 0;
    const t = make(true, () => { gone++; });
    Object.assign(t.player, { road: 0, x: 60, y: 200, speed: 0 });
    t.fill();
    const count = [0, 0];
    for (let i = 0; i < 20 * 900; i++) {
      t.step();
      if (i < 20 * 120 || i % 20) continue;
      for (let k = 0; k < t.most; k++) if (t.role[k] === HighwayRole.Driving) count[t.road[k]]++;
    }
    // 780 looks at 2.3 and 1.7 km of road with 9 to a kilometer.
    const near = count.map((c) => c / 780);
    expect(near[0]).toBeGreaterThan(12); expect(near[0]).toBeLessThan(32);
    expect(near[1]).toBeGreaterThan(9); expect(near[1]).toBeLessThan(30);
    // Those who drive toward this town arrive there: about nine a kilometer at 17 m/s.
    expect(gone).toBeGreaterThan(60);
    expect(t.overlaps()).toBe(0);
  });

  it('without open ends is what it was', () => {
    const t = make(false);
    Object.assign(t.player, { road: 0, x: 60, y: 200, speed: 0 });
    t.fill();
    for (let i = 0; i < 20 * 120; i++) t.step();
    for (let k = 0; k < t.most; k++) if (t.role[k] !== HighwayRole.Free && t.road[k] === 0) expect(t.x[k]).toBeGreaterThan(1000);
  });

  it('takes in somebody from the town, where there is room', () => {
    const t = make(true);
    Object.assign(t.player, { road: 0, x: 2500, y: 200, speed: 0 });
    const i = t.admit(0, 2000, 1, 14, 0);
    expect([t.v[i], t.x[i], t.lane[i]]).toEqual([14, 2000, 1]);
    expect(t.admit(0, 2003, 1, 14, 0)).toBe(-1);
    expect(t.admit(0, 2003, 0, 14, 1)).toBeGreaterThanOrEqual(0);
    expect(() => t.admit(2, 0, 0, 0)).toThrow(/no such road/);
  });
});
