/** The gulls of Storm Rescue (external/storm-rescue/src/gulls.ts), watched for minutes on end without a renderer. */
import { describe, expect, it } from 'vitest';
import { GullSim, type Outside, type Pose } from '../external/storm-rescue/src/gulls';
import { heightAt } from '../external/storm-rescue/src/layout';

const FINE: Outside = { sea: 0.16, dusk: 0, rain: 0, water: () => 0 };
const STORM: Outside = { sea: 0.9, dusk: 1, rain: 0.8, water: () => 0 };
const MOORED = { x: 20, z: 178, vx: 0, vz: 0 };
const pose = (): Pose => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, bank: 0, effort: 0, beat: 0, fold: 0, stand: 0 });
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Every bird's pose, `rate` times a second for `seconds`. The boat runs out to sea when `out`. */
function watch(o: (t: number) => Outside, seconds: number, rate = 60, out = false, seed = 20): Pose[][] {
  const sim = new GullSim(seed), tracks: Pose[][] = sim.birds.map(() => []);
  const boat = { ...MOORED };
  for (let i = 0; i < seconds * rate; i++) {
    const t = i / rate;
    if (out) {
      const v = 11 * Math.min(1, t / 8), a = -t * 0.02;
      boat.vx = Math.sin(a) * v; boat.vz = Math.cos(a) * v;
      boat.x += boat.vx / rate; boat.z += boat.vz / rate;
    }
    sim.update(1 / rate, o(t), boat);
    sim.birds.forEach((_, k) => tracks[k].push(sim.pose(k, pose())));
  }
  return tracks;
}

describe('the gulls of Skarv', () => {
  /** How much of a height's coming and going is one steady beat of 1.5 to 20 seconds: 1 for a sine wave. */
  function steadiness(y: number[], rate: number): number {
    const mean = y.reduce((a, b) => a + b, 0) / y.length, all = y.reduce((a, v) => a + (v - mean) ** 2, 0), seconds = y.length / rate;
    const share: number[] = [];
    for (let n = Math.ceil(seconds / 20) - 1; n <= seconds / 1.5 + 1; n++) {
      let re = 0, im = 0;
      y.forEach((v, i) => { const a = (Math.PI * 2 * n * i) / y.length; re += (v - mean) * Math.cos(a); im += (v - mean) * Math.sin(a); });
      share.push((2 * (re * re + im * im)) / y.length / all);
    }
    // A beat between two of the frequencies tried shows in both, so take them three at a time.
    return Math.max(...share.slice(1, -1).map((v, i) => share[i] + v + share[i + 2]));
  }

  it('never go up and down to a clock', () => {
    // What the measure makes of a height that does: a sine, even with a second one over it.
    const clock = Array.from({ length: 1200 }, (_, i) => 17 + Math.sin(i * 0.1) * 2.4 + Math.sin(i * 0.031) * 0.8);
    expect(steadiness(clock, 5)).toBeGreaterThan(0.8);
    let flown = 0;
    for (const track of watch(() => FINE, 240, 5)) {
      // Birds that were on the wing nearly all the time.
      if (track.filter((p) => p.stand + p.fold < 0.5).length < track.length * 0.8) continue;
      flown++;
      const y = track.map((p) => p.y);
      expect(steadiness(y, 5)).toBeLessThan(0.4);
      // Nor could anyone count from one top to the next: the longest wait is several times the shortest.
      const tops: number[] = [];
      for (let i = 5; i < y.length - 5; i++) if (y[i] > y[i - 5] && y[i] >= y[i + 5] && y[i] >= y[i - 1] && y[i] > y[i + 1]) tops.push(i / 5);
      const gaps = tops.slice(1).map((t, i) => t - tops[i]);
      expect(Math.max(...gaps) / Math.min(...gaps)).toBeGreaterThan(2.5);
    }
    expect(flown).toBeGreaterThan(8);
  });

  it('climb by beating their wings and sink on a glide', () => {
    let beating = 0, beats = 0, gliding = 0, glides = 0;
    for (const track of watch(() => FINE, 180)) {
      for (let i = 30; i < track.length; i += 7) {
        const p = track[i], up = (p.y - track[i - 1].y) * 60;
        if (p.fold > 0.15 || p.stand > 0.1) continue;
        if (p.effort > 0.5) { beating += up; beats++; } else if (p.effort < 0.1) { gliding += up; glides++; }
      }
    }
    expect(beating / beats).toBeGreaterThan(0.8);
    expect(gliding / glides).toBeLessThan(-0.4);
    // They glide far more than they work.
    expect(glides).toBeGreaterThan(beats * 1.5);
  });

  for (const [name, out, o] of [
    ['over the harbour on a fine day', false, () => FINE],
    ['beside the boat, as the weather turns', true, (t: number) => ({ ...FINE, sea: 0.16 + t * 0.004, dusk: t / 200, rain: t / 260 })],
  ] as const) {
    it(`move without a jump ${name}`, () => {
      const worst = { speed: 0, jerk: 0, turn: 0, roll: 0, fold: 0, under: 0 };
      const most = (key: keyof typeof worst, v: number): void => void (worst[key] = Math.max(worst[key], v));
      for (const track of watch(o, 200, 60, out)) {
        for (let i = 2; i < track.length; i++) {
          const a = track[i - 2], b = track[i - 1], c = track[i];
          most('speed', Math.hypot(c.x - b.x, c.y - b.y, c.z - b.z) * 60);
          // Metres a second gained in one frame.
          most('jerk', Math.hypot(c.x - 2 * b.x + a.x, c.y - 2 * b.y + a.y, c.z - 2 * b.z + a.z) * 60);
          most('turn', Math.abs(wrap(c.yaw - b.yaw)) * 60);
          most('roll', Math.abs(c.bank - b.bank) * 60);
          most('fold', Math.abs(c.fold - b.fold));
          if (i % 5 === 0) most('under', Math.max(0, heightAt(c.x, c.z)) - c.y);
        }
      }
      expect(worst.speed).toBeLessThan(27);
      expect(worst.jerk).toBeLessThan(0.8);
      expect(worst.turn).toBeLessThan(2.7);
      expect(worst.roll).toBeLessThan(4.5);
      expect(worst.fold).toBeLessThan(0.15);
      expect(worst.under).toBeLessThan(0.2);
    });
  }

  it('clear the tops of the pines and the crests of the waves', () => {
    // Along the wooded islets, in a sea that stands a metre high.
    let time = 0, overWoods = 0, low = Infinity, wet = 0, looks = 0;
    const o: Outside = { ...FINE, sea: 0.4, water: (x, z) => Math.sin(x * 0.12 + z * 0.09 - time * 1.1) };
    const sim = new GullSim(), at = { ...MOORED };
    for (let i = 0; i < 200 * 60; i++) {
      time = i / 60;
      const v = 11 * Math.min(1, time / 8), a = -time * 0.02;
      at.vx = Math.sin(a) * v; at.vz = Math.cos(a) * v;
      at.x += at.vx / 60; at.z += at.vz / 60;
      sim.update(1 / 60, o, at);
      if (i % 5) continue;
      for (const b of sim.birds) {
        if (b.mode !== 'fly') continue;
        const ground = heightAt(b.x, b.z);
        looks++;
        if (ground > 5.2) { overWoods++; low = Math.min(low, b.y - ground); }
        if (ground < 0 && b.y < o.water(b.x, b.z)) wet++;
      }
    }
    expect(overWoods).toBeGreaterThan(20);
    expect(low).toBeGreaterThan(13);
    expect(wet / looks).toBeLessThan(0.001);
  });

  it('fly the same at every frame rate', () => {
    const at60 = watch(() => FINE, 60, 60), at24 = watch(() => FINE, 60, 24), at144 = watch(() => FINE, 60, 144);
    for (let k = 0; k < at60.length; k++) {
      for (const t of [5, 20, 40, 59]) {
        const p = at60[k][t * 60 - 1];
        for (const q of [at24[k][t * 24 - 1], at144[k][t * 144 - 1]]) expect(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)).toBeLessThan(0.7);
      }
    }
  });

  it('sit on the piles and on the harbour, and leave again', () => {
    const sim = new GullSim();
    const sat = new Set<string>();
    let rose = 0;
    const before = sim.birds.map((b) => b.mode);
    for (let i = 0; i < 400 * 30; i++) {
      sim.update(1 / 30, FINE, MOORED);
      sim.birds.forEach((b, k) => {
        if (b.mode === 'sit') sat.add(b.seat!.y === null ? 'water' : 'wood or stone');
        if (b.mode === 'rise' && before[k] === 'sit') rose++;
        before[k] = b.mode;
      });
    }
    expect([...sat].sort()).toEqual(['water', 'wood or stone']);
    expect(rose).toBeGreaterThan(5);
  });

  it('hang over a boat under way, and the ones in her path get out of it', () => {
    // Half a minute out, the followers are still round her most of the time.
    const sim = new GullSim(), at = { ...MOORED };
    let close = 0, looks = 0;
    for (let i = 0; i < 90 * 60; i++) {
      const v = 10 * Math.min(1, i / 480);
      at.vz = v; at.z += v / 60;
      sim.update(1 / 60, FINE, at);
      if (i > 1800 && i % 60 === 0) for (const b of sim.birds.slice(-6)) { looks++; if (Math.hypot(b.x - at.x, b.z - at.z) < 45) close++; }
    }
    expect(close / looks).toBeGreaterThan(0.6);

    const harbour = new GullSim();
    let seat = null;
    for (let i = 0; i < 200 * 30 && !seat; i++) {
      harbour.update(1 / 30, FINE, MOORED);
      seat = harbour.birds.find((b) => b.mode === 'sit' && b.seat!.y === null) ?? null;
    }
    expect(seat).not.toBeNull();
    const bird = seat!, sailing = { x: bird.x - 30, z: bird.z, vx: 6, vz: 0 };
    for (let i = 0; i < 30 * 5 && bird.mode === 'sit'; i++) { sailing.x += 0.2; harbour.update(1 / 30, FINE, sailing); }
    expect(bird.mode).toBe('rise');
    expect(Math.hypot(sailing.x - bird.x, sailing.z - bird.z)).toBeGreaterThan(3);
  });

  it('go to shelter ahead of the storm, one after another, and come out when it is over', () => {
    const sim = new GullSim(), aloft: number[] = [];
    const o = { ...FINE };
    for (let i = 0; i < 520 * 30; i++) {
      const t = i / 30, k = Math.min(1, t / 240);
      o.sea = 0.16 + 0.74 * k; o.dusk = k; o.rain = 0.8 * k;
      sim.update(1 / 30, o, MOORED);
      if (i % 30 === 0) aloft.push(sim.birds.filter((b) => b.mode !== 'sit').length);
    }
    expect(aloft[0]).toBeGreaterThan(14);
    expect(aloft[aloft.length - 1]).toBe(0);
    // Not all in the same moment.
    expect(aloft.findIndex((n) => n === 0) - aloft.findIndex((n) => n < 14)).toBeGreaterThan(20);
    for (let i = 0; i < 200 * 30; i++) {
      const k = Math.max(0, 1 - i / 1800);
      o.sea = 0.16 + 0.74 * k; o.dusk = k; o.rain = 0.8 * k;
      sim.update(1 / 30, o, MOORED);
    }
    expect(sim.birds.filter((b) => b.mode !== 'sit').length).toBeGreaterThan(12);
  });

  it('stay where they are when a game starts, and are found where they belong after a cut', () => {
    const sim = new GullSim();
    for (let i = 0; i < 600; i++) sim.update(1 / 60, FINE, MOORED);
    const was = sim.birds.map((b) => ({ x: b.x, z: b.z }));
    // The start: same evening, same berth.
    sim.update(1 / 60, FINE, { ...MOORED, x: 20.2 });
    sim.birds.forEach((b, k) => expect(Math.hypot(b.x - was[k].x, b.z - was[k].z)).toBeLessThan(0.5));
    // Taken up again far out in the storm: every bird is already sheltering.
    sim.update(1 / 60, STORM, { x: 96, z: -420, vx: 0, vz: 0 });
    expect(sim.birds.every((b) => b.mode === 'sit')).toBe(true);
    expect(sim.heard(96, -420)).toBe(0);
    // And on the last morning they are out, some of them round the boat.
    sim.update(1 / 60, FINE, MOORED);
    expect(sim.birds.filter((b) => b.mode === 'fly').length).toBeGreaterThan(14);
    expect(sim.heard(20, 178)).toBeGreaterThan(0.5);
  });
});
