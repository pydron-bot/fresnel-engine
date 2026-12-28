import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { CabinSound, JointRhythm, RUMBLE_SPACING, RoadSound, airLevel, tireLevel, type RoadJoints } from '../src/audio/roadSound';
import { CarNoiseBank, FollowedEngine } from '../src/audio/carSound';
import { PASSING_CAR, PASSING_TRUCK, PassingSound, dopplerOf } from '../src/audio/passingSound';
import { clearest, reception } from '../src/audio/broadcast';
import type { RouteService, VehicleState } from '../examples/night-drive/contract';
import { RoadDriver } from '../examples/night-drive/driving/driver';
import { DRIVABLE } from '../examples/night-drive/driving/specs';
import { loadI44Route } from '../examples/night-drive/route/routeData';
import { SLAB, pavementOf, type Pavement } from '../examples/night-drive/sound/pavement';
import { SoundStage, VOICES, type SoundFrame } from '../examples/night-drive/sound/stage';
import { NIGHT_STATIONS } from '../examples/night-drive/sound/stations';
import { FakeAudio, type FakeNode, type FakeParam } from './helpers/fakeAudio';

let route: RouteService;
let pavement: { wb: Pavement; eb: Pavement };
beforeAll(async () => {
  const dir = 'examples/night-drive/route/data/';
  ({ service: route } = await loadI44Route({
    binUrl: `data:application/octet-stream;base64,${readFileSync(`${dir}route.bin.gz`).toString('base64')}`,
    manifest: JSON.parse(readFileSync(`${dir}route.json`, 'utf8')),
    rawExits: JSON.parse(readFileSync(`${dir}exits.json`, 'utf8')),
  } as never));
  pavement = { wb: pavementOf(route, 'wb'), eb: pavementOf(route, 'eb') };
}, 60_000);

const every = (m: number): RoadJoints => (from, to, visit) => {
  for (let k = Math.floor(from / m) + 1; k * m <= to; k++) visit(k * m, 1);
};
const context = (): { fake: FakeAudio; ctx: BaseAudioContext } => {
  const fake = new FakeAudio();
  return { fake, ctx: fake as unknown as BaseAudioContext };
};
const param = (n: unknown, name: string): FakeParam => (n as FakeNode)[name] as FakeParam;

describe('the beat of the joints', () => {
  /** Times at which each axle strikes, driving at `speed` with frames of uneven length. */
  function strikes(axles: number[], speed: (t: number) => number, seconds: number, frames: number[]): { at: number; axle: number }[] {
    const r = new JointRhythm(axles);
    const out: { at: number; axle: number }[] = [];
    let x = 100;
    for (let t = 0, i = 0; t < seconds; i++) {
      r.step(x, speed(t), 0.12, every(4.572), (wait, _, axle) => out.push({ at: t + wait, axle }));
      const dt = frames[i % frames.length];
      x += speed(t) * dt;
      t += dt;
    }
    return out.sort((a, b) => a.at - b.at);
  }

  it('is the true one: every slab once for each axle, the rear ones as much later as they are behind', () => {
    const v = 31.3;
    for (const frames of [[1 / 60], [1 / 30], [1 / 144], [0.008, 0.05, 0.016]]) {
      const all = strikes([0, 2.78], () => v, 10, frames);
      for (const axle of [0, 1]) {
        const mine = all.filter((s) => s.axle === axle);
        expect(mine.length).toBeGreaterThanOrEqual(Math.floor((10 * v) / 4.572) - 1);
        for (let i = 1; i < mine.length; i++) expect(mine[i].at - mine[i - 1].at).toBeCloseTo(4.572 / v, 6);
      }
      const front = all.find((s) => s.axle === 0 && s.at > 1)!;
      const rear = all.find((s) => s.axle === 1 && s.at > front.at)!;
      // 2.78 m behind, on the same joint.
      expect(rear.at - front.at).toBeCloseTo(2.78 / v, 6);
    }
  });

  it('gives each strike once while the speed changes, and none for a jump or standing still', () => {
    const all = strikes([0], (t) => 10 + t * 3, 8, [1 / 60]);
    const path = 10 * 8 + 1.5 * 64;
    expect(Math.abs(all.length - path / 4.572)).toBeLessThanOrEqual(2);
    for (let i = 1; i < all.length; i++) expect(all[i].at - all[i - 1].at).toBeGreaterThan(0.09);
    const r = new JointRhythm([0, 3]);
    let hits = 0;
    r.step(0, 30, 0.1, every(4), () => hits++);
    hits = 0;
    r.step(50_000, 30, 0.1, every(4), () => hits++);
    expect(hits).toBeLessThanOrEqual(2);
    hits = 0;
    for (let i = 0; i < 100; i++) r.step(50_000, 0, 0.1, every(4), () => hits++);
    expect(hits).toBe(0);
  });
});

describe('the road under the tires', () => {
  it('is louder on concrete, whines at its grooves, and hums on a rumble strip at the pitch of its grooves', () => {
    const { fake, ctx } = context();
    const bank = new CarNoiseBank(ctx, 0.1);
    const air = ctx.createGain();
    const body = ctx.createGain();
    const road = new RoadSound(ctx, bank, air, body);
    const s = { along: 0, speed: 30.5, concrete: 0, wet: 0, rumble: 1, rough: 0, squeal: 0, joints: every(1e9) };
    road.update(s, 1);
    const saw = fake.nodes.find((n) => n.kind === 'oscillator' && n.type === 'sawtooth')!;
    expect(param(saw, 'frequency').at(5)).toBeCloseTo(30.5 / RUMBLE_SPACING, 1);
    expect(tireLevel(62.6)).toBeCloseTo(2 ** 1.75);
    expect(airLevel(15.65)).toBeCloseTo(1 / 8);
    // The loudest thing that is set grows with the concrete, and the whine follows the speed.
    const tine = fake.nodes.find((n) => n.kind === 'biquad' && param(n, 'Q').value === 14)!;
    expect(param(tine, 'frequency').at(5)).toBeCloseTo(30.5 / 0.019, 0);
    const levels = (): number[] => fake.nodes.filter((n) => n.kind === 'gain').map((n) => param(n, 'gain').at(fake.currentTime + 3));
    const dry = levels();
    fake.currentTime = 3;
    road.update({ ...s, concrete: 1 }, 1);
    const hard = levels();
    expect(hard.filter((v, i) => v > dry[i] + 0.1).length).toBeGreaterThanOrEqual(2);
    road.dispose();
    for (const { node } of fake.started) if (node.loop || node.kind === 'oscillator') expect(node.stoppedAt).toBeDefined();
  });

  it('comes through closed doors softer and duller than outside, and not at all softer on a motorcycle', () => {
    const { ctx } = context();
    const cabin = new CabinSound(ctx, ctx.destination);
    cabin.set(VOICES.sedan.walls, 0);
    const inside = param(cabin.outside, 'gain').at(3);
    const radioIn = param(cabin.inside, 'gain').at(3);
    cabin.set(VOICES.sedan.walls, 1);
    (ctx as unknown as FakeAudio).currentTime = 3;
    cabin.set(VOICES.sedan.walls, 1);
    expect(param(cabin.outside, 'gain').at(9)).toBeGreaterThan(inside * 3);
    expect(param(cabin.inside, 'gain').at(9)).toBeLessThan(radioIn * 0.1);
    const bike = new CabinSound(ctx, ctx.destination);
    bike.set(VOICES.motorcycle.walls, 0);
    expect(param(bike.outside, 'gain').at(9)).toBeCloseTo(1.5, 3);
  });

  it('is concrete in St. Louis, joints every 15 feet, and two steel ones at every real bridge', () => {
    const p = pavement.wb;
    expect(p.bridges.length / 2).toBeGreaterThan(30);
    const at: number[] = [];
    // Between two bridges in the city.
    const from = p.bridges[1] + 20;
    p.joints(from, from + 300, (x) => at.push(x));
    expect(at.length).toBeGreaterThan(60);
    for (let i = 1; i < 40; i++) expect(at[i] - at[i - 1]).toBeCloseTo(SLAB, 6);
    for (let i = 0; i < p.bridges.length; i += 2) {
      const big: number[] = [];
      p.joints(p.bridges[i] - 1, p.bridges[i + 1] + 1, (x, size) => { if (size > 1.5) big.push(x); });
      expect(big).toContain(p.bridges[i]);
      expect(big).toContain(p.bridges[i + 1]);
    }
    let concrete = 0;
    for (let x = 0; x < route.length; x += 100) concrete += p.concrete(x) * 100;
    expect(concrete / route.length).toBeGreaterThan(0.2);
    expect(concrete / route.length).toBeLessThan(0.6);
  });

  it('gives the same joints however the way is cut into frames', () => {
    const p = pavement.eb;
    const whole: number[] = [];
    p.joints(280_000, 340_000, (x) => whole.push(x));
    const cut: number[] = [];
    for (let x = 280_000; x < 340_000; x += 0.75) p.joints(x, Math.min(340_000, x + 0.75), (j) => cut.push(j));
    expect(cut.length).toBe(whole.length);
    expect(cut.sort((a, b) => a - b)).toEqual(whole.sort((a, b) => a - b));
  });
});

describe('others going by', () => {
  it('drops in pitch as it passes, by the right amount', () => {
    // Oncoming at 70 mph each: closing at 62.6 m/s.
    expect(dopplerOf(200, 5, -31.3, 31.3)).toBeCloseTo((343 + 31.3) / (343 - 31.3), 2);
    expect(dopplerOf(-200, 5, -31.3, 31.3)).toBeCloseTo((343 - 31.3) / (343 + 31.3), 2);
    expect(dopplerOf(0, 5, -31.3, 31.3)).toBeCloseTo(1);
    // Side by side at one speed nothing changes.
    expect(dopplerOf(50, 5, 30, 30)).toBeCloseTo(1);
  });

  it('gives its voices to the loudest, keeps them there, and honks once', () => {
    const { fake, ctx } = context();
    const p = new PassingSound(ctx, new CarNoiseBank(ctx, 0.1), ctx.destination, 3);
    const frame = (horn: number): void => {
      p.begin(30);
      for (let i = 1; i <= 20; i++) p.offer(i, i * 20, 4, 30, PASSING_CAR);
      p.offer(99, -60, -4, 34, PASSING_TRUCK, horn);
      p.end();
      fake.currentTime += 1 / 60;
    };
    frame(0);
    expect([...p.heard].sort((a, b) => a - b)).toEqual([1, 2, 99]);
    const before = p.heard;
    const running = fake.started.length;
    for (let i = 0; i < 30; i++) frame(1);
    expect(p.heard).toEqual(before);
    expect(fake.started.length - running).toBe(PASSING_TRUCK.horn.length);
    for (let i = 0; i < 30; i++) frame(0);
    expect(fake.started.length - running).toBe(PASSING_TRUCK.horn.length);
    // They leave; the voices fade and are free for the next.
    for (let i = 0; i < 30; i++) { p.begin(30); p.end(); fake.currentTime += 1 / 60; }
    expect(p.heard).toEqual([0, 0, 0]);
    frame(0);
    expect(p.heard).toContain(99);
  });
});

describe('the radio', () => {
  it('has a clear station everywhere on the road, and each of them fades to nothing', () => {
    for (let s = 0; s <= route.length; s += 250) {
      const i = clearest(NIGHT_STATIONS, s);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(reception(NIGHT_STATIONS[i], s)).toBeGreaterThan(0.6);
    }
    for (const m of NIGHT_STATIONS) {
      expect(reception(m, m.at)).toBe(1);
      expect(reception(m, m.at + m.range * 0.45)).toBe(1);
      expect(reception(m, m.at + m.range * 1.06)).toBe(0);
      const mean = (d: number): number => {
        let sum = 0;
        for (let k = 0; k < 400; k++) sum += reception(m, m.at + m.range * d + k * 5);
        return sum / 400;
      };
      expect(mean(0.7)).toBeGreaterThan(mean(0.95));
    }
    expect(new Set(NIGHT_STATIONS.map((s) => s.name)).size).toBe(NIGHT_STATIONS.length);
  });
});

describe('the whole stage', () => {
  function drive(model: 'sedan' | 'semi' | 'motorcycle', seconds: number, more: (t: number) => Partial<SoundFrame> = () => ({})): { fake: FakeAudio; stage: SoundStage; driver: RoadDriver } {
    const { fake, ctx } = context();
    const stage = new SoundStage(ctx, ctx.destination, route, pavement, { clock: () => fake.currentTime });
    const driver = new RoadDriver(route, model);
    driver.put({ way: 'wb', s: 20_000, offset: 1.83 }, 29);
    driver.laneHelp = true;
    driver.setCruise(true, 29);
    for (let t = 0; t < seconds; t += 1 / 60) {
      driver.drive(1 / 60, { throttle: 0, brake: 0, steer: 0, direct: false }, 0);
      const f = route.sample(driver.place);
      const v = (a: readonly number[]): { x: number; y: number; z: number } => ({ x: a[0], y: a[1], z: a[2] });
      stage.update({
        driver, state: {} as VehicleState, origin: f.position, forward: v(f.forward), right: v(f.right),
        traffic: [], count: 0, behind: 0, wet: 0, lot: false, lamp: false, ...more(t),
      }, 1 / 60);
      fake.currentTime += 1 / 60;
    }
    return { fake, stage, driver };
  }

  it('hears the real revs, not a gearbox of its own', () => {
    const c = { rpm: 1700, gear: 8, throttle: 0.4, shifting: 0 };
    const m = new FollowedEngine(VOICES.sedan.engine, () => c);
    m.start();
    m.step();
    expect([m.rpm, m.gear, m.load, m.cranking]).toEqual([1700, 8, 0.4, false]);
    c.gear = 7;
    c.shifting = 0.1;
    m.step();
    expect([m.shifted, m.load, m.shifting]).toEqual([-1, 0, true]);
    for (const id of ['sedan', 'pickup', 'semi', 'motorcycle'] as const) {
      expect(VOICES[id].engine.idleRpm).toBe(DRIVABLE[id].idle);
      expect(VOICES[id].engine.redlineRpm).toBe(DRIVABLE[id].redline);
    }
  });

  it('strikes the joints of the city as often as there are, for all five axles of the truck', () => {
    const count = (model: 'sedan' | 'semi'): number => {
      const { fake, driver, stage } = drive(model, 6);
      let joints = 0;
      pavement.wb.joints(20_000, driver.s, () => joints++);
      expect(joints).toBeGreaterThan(20);
      const thuds = fake.started.filter(({ node }) => node.kind === 'buffer' && !node.loop).length;
      expect(Math.abs(thuds - joints * VOICES[model].axles.length)).toBeLessThanOrEqual(VOICES[model].axles.length * 2);
      stage.dispose();
      return thuds;
    };
    expect(count('semi')).toBeGreaterThan(count('sedan') * 2.2);
  });

  it('clicks with the indicator’s lamp and wipes in the rain, but not on a motorcycle', () => {
    const lamp = (t: number): boolean => (t * 1000) % 720 < 360;
    const wet = (t: number): Partial<SoundFrame> => ({ wet: 0.92, lamp: lamp(t) });
    const car = drive('sedan', 7.2, wet);
    // Up and back takes about 1.3 s.
    expect(car.stage.cab.strokes).toBeGreaterThanOrEqual(9);
    expect(car.stage.cab.strokes).toBeLessThanOrEqual(12);
    const bike = drive('motorcycle', 7.2, wet);
    expect(bike.stage.cab.strokes).toBe(0);
    car.stage.dispose();
    bike.stage.dispose();
  });

  it('leaves nothing running when it is put away', () => {
    const { fake, stage } = drive('semi', 2, () => ({ wet: 0.5 }));
    stage.dispose();
    const left = fake.started.filter(({ node }) => node.stoppedAt === undefined && (node.kind === 'oscillator' || node.loop));
    expect(left).toEqual([]);
  });
});
