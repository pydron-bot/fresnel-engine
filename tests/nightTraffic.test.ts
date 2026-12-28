import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { followAccel, HIGHWAY_STEP, HighwayRole, HighwayTraffic, type HighwayRoad } from '../src/ai/highway';
import type { RouteService } from '../examples/night-drive/contract';
import { RoadDriver, type DriveWish } from '../examples/night-drive/driving/driver';
import { loadI44Route } from '../examples/night-drive/route/routeData';
import { NightTraffic } from '../examples/night-drive/traffic/index';
import { TRAFFIC_KINDS, TRAFFIC_MODELS } from '../examples/night-drive/traffic/kinds';
import { roadTable } from '../examples/night-drive/traffic/road';
import { VEHICLE_FLEET_SPECS } from '../examples/night-drive/vehicles/trafficFleet';

const EXITS = ['242-wb', '240-wb', '84-wb'];
/** `NIGHT_HOURS=10 npx vitest run tests/nightTraffic.test.ts` drives ten hours; the suite does one. */
const HOURS = Number(process.env.NIGHT_HOURS ?? 1);
const none: DriveWish = { throttle: 0, brake: 0, steer: 0, direct: false };

let route: RouteService;
let roads: HighwayRoad[];
beforeAll(async () => {
  const dir = 'examples/night-drive/route/data/';
  ({ service: route } = await loadI44Route({
    binUrl: `data:application/octet-stream;base64,${readFileSync(`${dir}route.bin.gz`).toString('base64')}`,
    manifest: JSON.parse(readFileSync(`${dir}route.json`, 'utf8')),
    rawExits: JSON.parse(readFileSync(`${dir}exits.json`, 'utf8')),
  } as never));
  roads = (['wb', 'eb'] as const).map((w) => roadTable(route, w, { exits: EXITS, seed: 1 }));
}, 60_000);

/** Traffic round somebody who travels along beside the road, in nobody's way. */
function ghost(seed: number, x: number, speed = 30): HighwayTraffic {
  const t = new HighwayTraffic({ roads, kinds: TRAFFIC_KINDS, seed });
  Object.assign(t.player, { road: 0, x, speed, y: 200 });
  t.fill();
  return t;
}
function run(t: HighwayTraffic, seconds: number, each?: (k: number) => void): void {
  for (let k = 0; k < seconds / HIGHWAY_STEP; k++) {
    t.player.x += t.player.speed * HIGHWAY_STEP;
    if (t.player.x > roads[0].length - 3000) { t.player.x = 3000; t.fill(); }
    t.step();
    each?.(k);
  }
}

describe('the traffic of Interstate 44', () => {
  it(`nobody touches anybody in ${HOURS} simulated hour(s) on the real hills, and it flows`, () => {
    let overlaps = 0;
    let least = 999;
    let most = 0;
    let hard = 0;
    let samples = 0;
    let cars = 0, carN = 0, trucks = 0, truckN = 0;
    const headways: number[] = [];
    const seeds = 2;
    for (let seed = 1; seed <= seeds; seed++) {
      const t = ghost(seed, seed === 1 ? 3000 : 200_000);
      run(t, (HOURS * 3600) / seeds, (k) => {
        overlaps += t.overlaps();
        least = Math.min(least, t.count);
        most = Math.max(most, t.count);
        if (k % 100) return;
        for (let i = 0; i < t.most; i++) {
          if (t.role[i] !== HighwayRole.Driving || t.lane[i] < 0) continue;
          samples++;
          if (t.a[i] < -4) hard++;
          if (TRAFFIC_KINDS[t.kind[i]].heavy) { trucks += t.v[i]; truckN++; } else { cars += t.v[i]; carN++; }
          for (let j = 0; j < t.most; j++) {
            if (t.role[j] !== HighwayRole.Driving || t.road[j] !== t.road[i] || t.lane[j] !== t.lane[i] || t.v[i] < 15) continue;
            const gap = t.x[j] - t.x[i] - (TRAFFIC_KINDS[t.kind[j]].length + TRAFFIC_KINDS[t.kind[i]].length) / 2;
            if (gap > 0 && gap < 120) headways.push(gap / t.v[i]);
          }
        }
      });
    }
    expect(overlaps).toBe(0);
    expect(least).toBeGreaterThan(40);
    expect(most).toBeLessThanOrEqual(150);
    const mph = [(cars / carN) * 2.237, (trucks / truckN) * 2.237];
    expect(mph[0]).toBeGreaterThan(58);
    expect(mph[0]).toBeLessThan(76);
    expect(mph[1]).toBeGreaterThan(52);
    expect(mph[1]).toBeLessThan(mph[0] - 2);
    expect(hard / samples).toBeLessThan(0.002);
    headways.sort((a, b) => a - b);
    expect(headways[headways.length >> 1]).toBeGreaterThan(1.2);
    expect(headways[Math.floor(headways.length * 0.01)]).toBeGreaterThan(0.4);
  }, 60_000 + HOURS * 60_000);

  it('the same seed gives the same night, another seed another', () => {
    const state = (seed: number): string => {
      const t = ghost(seed, 90_000);
      run(t, 120);
      return `${t.count} ${Array.from(t.x).map((x) => x.toFixed(6)).join()} ${Array.from(t.lane).join()}`;
    };
    expect(state(5)).toBe(state(5));
    expect(state(5)).not.toBe(state(6));
  });

  it('keeps right except to pass, trucks out of the third lane', () => {
    const t = ghost(3, 150_000);
    let right = 0;
    let all = 0;
    run(t, 600, (k) => {
      if (k % 40) return;
      for (let i = 0; i < t.most; i++) {
        if (t.role[i] !== HighwayRole.Driving || t.lane[i] < 0) continue;
        all++;
        if (t.lane[i] === 0) right++;
        if (TRAFFIC_KINDS[t.kind[i]].heavy) expect(t.lane[i]).toBeLessThan(2);
      }
    });
    expect(right / all).toBeGreaterThan(0.5);
    expect(right / all).toBeLessThan(0.95);
  });

  it('a loaded truck loses speed on a long climb, a car does not', () => {
    const hill = (kind: number): number => {
      const road: HighwayRoad = {
        length: 60_000, laneWidth: 3.66, ramps: [], lanes: () => 2, width: () => 2, laneEnd: () => Infinity,
        grade: () => Math.atan(0.04), limit: () => 31.3, slow: () => Infinity, density: () => 1,
      };
      const t = new HighwayTraffic({ roads: [road], kinds: [{ ...TRAFFIC_KINDS[kind], share: 1 }], seed: 2, most: 4 });
      Object.assign(t.player, { x: 10_000, speed: 20, y: 200 });
      t.fill();
      for (let k = 0; k < 120 / HIGHWAY_STEP; k++) { t.player.x += 20 * HIGHWAY_STEP; t.step(); }
      let v = 0;
      let n = 0;
      for (let i = 0; i < 4; i++) if (t.role[i]) { v += t.v[i]; n++; }
      expect(n).toBeGreaterThan(0);
      return (v / n) * 2.237;
    };
    expect(hill(TRAFFIC_MODELS.indexOf('semi'))).toBeLessThan(45);
    expect(hill(TRAFFIC_MODELS.indexOf('semi'))).toBeGreaterThan(28);
    expect(hill(TRAFFIC_MODELS.indexOf('sedan'))).toBeGreaterThan(60);
  });

  it('brake lights run back through a queue when the first one brakes', () => {
    const v = 28;
    const cars = Array.from({ length: 8 }, (_, i) => ({ x: -i * 45, v }));
    const lit = new Array<number>(8).fill(0);
    for (let k = 0; k < 400; k++) {
      cars.forEach((c, i) => {
        const a = i === 0 ? (k > 20 && k < 100 ? -4 : 0) : Math.max(-8, Math.min(1.4, followAccel(c.v, 1.4, 2, 1.3, 2.4, cars[i - 1].x - c.x - 4.8, cars[i - 1].v)));
        if (a < -0.75 && !lit[i]) lit[i] = k;
        c.v = Math.max(0, c.v + a * 0.05);
      });
      for (const c of cars) c.x += c.v * 0.05;
    }
    for (let i = 1; i < 8; i++) expect(lit[i]).toBeGreaterThan(lit[i - 1]);
    for (let i = 1; i < 8; i++) expect(cars[i - 1].x - cars[i].x).toBeGreaterThan(4.8);
  });

  it('people leave at a built exit and come in from its ramp', () => {
    const s = route.getExit('242-wb')!.s;
    let left = 0;
    let came = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const t = ghost(seed, s - 3000, 12);
      const gen = new Map<number, number>();
      run(t, 500, () => {
        for (let i = 0; i < t.most; i++) {
          if (t.role[i] !== HighwayRole.Driving || t.road[i] !== 0) continue;
          const key = i * 100_000 + t.generation[i];
          const was = gen.get(key);
          if (was === undefined) { gen.set(key, t.lane[i]); continue; }
          if (was === 0 && t.lane[i] === -1) left++;
          if (was === -1 && t.lane[i] === 0) came++;
          gen.set(key, t.lane[i]);
        }
        expect(t.overlaps()).toBe(0);
      });
    }
    expect(left).toBeGreaterThan(1);
    expect(came).toBeGreaterThan(3);
  });

  it('comes and goes out of sight only', () => {
    const t = ghost(8, 120_000);
    const gen = Array.from(t.generation);
    const was = Array.from(t.role);
    run(t, 600, () => {
      for (let i = 0; i < t.most; i++) {
        const there = t.road[i] === 0 ? t.x[i] - t.player.x : roads[1].length - t.x[i] - t.player.x;
        if (t.generation[i] !== gen[i] || t.role[i] === 0 && was[i] !== 0) {
          if (t.steps > 2) expect(Math.abs(there), `${t.role[i]}`).toBeGreaterThan(t.lane[i] < 0 ? 590 : 1600);
        }
        gen[i] = t.generation[i];
        was[i] = t.role[i];
      }
    });
  });

  it('takes far less than a millisecond a step for 150', () => {
    const t = ghost(2, 4000, 0);
    run(t, 60);
    const from = performance.now();
    run(t, 100);
    // Measured alone on this machine: 0.05 ms. The room is for a busy one.
    expect((performance.now() - from) / 2000).toBeLessThan(1);
  });

  it('its kinds are the models the page draws, with their measures', () => {
    expect([...TRAFFIC_MODELS]).toEqual(VEHICLE_FLEET_SPECS.map((s) => s.id));
    VEHICLE_FLEET_SPECS.forEach((s, i) => {
      expect(TRAFFIC_KINDS[i].length).toBe(s.length);
      expect(TRAFFIC_KINDS[i].width).toBe(s.width);
    });
  });
});

describe('the player among them', () => {
  function drive(minutes: number, wish: (t: number) => DriveWish, setup: (d: RoadDriver) => void, model: 'sedan' | 'semi' = 'sedan') {
    const d = new RoadDriver(route, model);
    const t = new NightTraffic(route, { seed: 44, exits: EXITS });
    d.put({ way: 'wb', s: 62_000, offset: 1.83 }, 28);
    setup(d);
    const seen = { bumps: 0, crashes: 0, honks: 0, touching: 0, overlaps: 0, miles: 0 };
    const from = d.s;
    for (let k = 0; k < minutes * 60 * 30; k++) {
      d.drive(1 / 30, wish(k / 30));
      t.update(1 / 30, d, 0, false);
      for (const e of d.events) { if (e.kind === 'bump') seen.bumps++; if (e.kind === 'crash') seen.crashes++; }
      d.events.length = 0;
      if (t.sim.touching() >= 0) seen.touching++;
      seen.overlaps += t.sim.overlaps();
      for (let i = 0; i < t.count; i++) if (t.vehicles[i].horn) seen.honks++;
    }
    seen.miles = (d.s - from) / 1609.344;
    return seen;
  }

  it('drives itself among them for half an hour, sedan and semi, and touches nobody', () => {
    for (const model of ['sedan', 'semi'] as const) {
      const r = drive(30, () => none, (d) => { d.laneHelp = true; d.setCruise(true, 31); }, model);
      expect(r).toMatchObject({ bumps: 0, crashes: 0, touching: 0, overlaps: 0 });
      expect(r.miles).toBeGreaterThan(20);
    }
  }, 60_000);

  it('standing in the right lane is passed, and honked at, and never hit', () => {
    const r = drive(8, () => ({ ...none, brake: 1 }), (d) => d.car.reset(0));
    expect(r).toMatchObject({ bumps: 0, crashes: 0, touching: 0, overlaps: 0 });
    expect(r.honks).toBeGreaterThan(0);
  }, 60_000);

  it('driven like a fool it crashes, and still nobody is inside anybody', () => {
    const r = drive(10, (t) => ({ throttle: 1, brake: 0, steer: Math.sin(t * 0.35) * 0.35, direct: false }), () => {});
    expect(r.crashes).toBeGreaterThan(0);
    expect(r).toMatchObject({ touching: 0, overlaps: 0 });
  }, 60_000);
});
