/** A place that lives by ear: who calls when, what the calls and the rain are made of, and that it keeps to its voices. */
import { describe, expect, it } from 'vitest';
import { CALLS, CALL_RATE, CREATURE_KINDS, LivingPlace, call, chirpsAMinute, creatureAwake, rainOn, townAt, type CreatureKind, type LivingState } from '../src/audio/living';
import { drop, foliage } from '../src/audio/living/weave';

const state = (o: Partial<LivingState> = {}): LivingState => ({ hour: 12, sunrise: 6, sunset: 20, warmth: 18, wind: 1, rain: 0, ...o });
/** How strong x is at a frequency. */
const at = (x: Float32Array, hz: number, rate = CALL_RATE): number => { let c = 0, s = 0; for (let i = 0; i < x.length; i++) { const a = (2 * Math.PI * hz * i) / rate; c += x[i] * Math.cos(a); s += x[i] * Math.sin(a); } return Math.hypot(c, s) / x.length; };
const middle = (x: Float32Array): number => { let sum = 0, all = 0; for (let hz = 100; hz < 12000; hz *= 1.06) { const p = at(x, hz) ** 2 * hz; sum += p * Math.log(hz); all += p; } return Math.exp(sum / all); };

describe('the calls', () => {
  it('are the same each time, whole numbers of them, none louder than 1 and none that clicks', () => {
    for (const kind of CREATURE_KINDS) for (let i = 0; i < CALLS[kind]; i++) {
      const x = call(kind, i);
      expect(Buffer.compare(Buffer.from(x.buffer), Buffer.from(call(kind, i).buffer)), kind).toBe(0);
      expect(x.reduce((m, v) => Math.max(m, Math.abs(v)), 0), kind).toBeCloseTo(1, 5);
      expect(Math.abs(x[0]), kind).toBeLessThan(0.02);
      expect(Math.abs(x[x.length - 1]), kind).toBeLessThan(0.02);
      expect(x.length / CALL_RATE, kind).toBeLessThan(5);
    }
  });
  it('lie where those of the animals lie', () => {
    const of = (k: CreatureKind): number => middle(call(k, 0));
    expect(of('cricket')).toBeGreaterThan(4300); expect(of('cricket')).toBeLessThan(4900);
    expect(of('blackbird')).toBeGreaterThan(1500); expect(of('blackbird')).toBeLessThan(3200);
    expect(of('dove')).toBeLessThan(650); expect(of('owl')).toBeLessThan(550);
    expect(of('wren')).toBeGreaterThan(3500);
  });
});

describe('who calls when', () => {
  it('birds wake one after the other before sunrise', () => {
    const wakes = (k: CreatureKind): number => { for (let h = 3; h < 9; h += 0.02) if (creatureAwake(k, state({ hour: h })) > 0.3) return h; return NaN; }, order: CreatureKind[] = ['blackbird', 'robin', 'wren', 'dove', 'tit', 'warbler', 'sparrow'];
    const times = order.map(wakes);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times[0]).toBeLessThan(5.5);
    expect(times[6]).toBeGreaterThan(6);
    for (const k of order) expect(creatureAwake(k, state({ hour: 1 })), k).toBe(0);
  });
  it('crickets, frogs and the owl have the night, and it holds over midnight', () => {
    for (const k of ['cricket', 'treeFrog', 'pondFrog', 'owl'] as const) {
      expect(creatureAwake(k, state({ hour: 13 })), k).toBe(0);
      for (const hour of [21.5, 23.9, 0.1, 3]) expect(creatureAwake(k, state({ hour })), `${k} ${hour}`).toBeGreaterThan(0.35);
      expect(Math.abs(creatureAwake(k, state({ hour: 23.99 })) - creatureAwake(k, state({ hour: 0.01 }))), k).toBeLessThan(0.05);
    }
    expect(creatureAwake('cricket', state({ hour: 22, warmth: 6 }))).toBe(0);
    expect(creatureAwake('treeFrog', state({ hour: 14, rain: 0.5 }))).toBeGreaterThan(0.1);
  });
  it('crickets keep the beat of the warmth', () => {
    expect(chirpsAMinute(20)).toBeCloseTo(177, 0);
    const beat = (warmth: number): number => { const p = new LivingPlace(3); p.add('cricket', 0, 0, 0); let n = 0; for (let i = 0; i < 3600; i++) n += p.step(1 / 60, state({ hour: 22, warmth })).length; return n; };
    for (const w of [14, 20, 26]) expect(Math.abs(beat(w) / chirpsAMinute(w) - 1), `${w}`).toBeLessThan(0.2);
  });
  it('is the same night from the same seed, and frogs answer one another instead of all at once', () => {
    const night = (seed: number): number[] => { const p = new LivingPlace(seed), out: number[] = []; for (let i = 0; i < 6; i++) p.add('treeFrog', i * 3, 0, 0); for (let i = 0; i < 60 * 60; i++) for (const c of p.step(1 / 60, state({ hour: 22, warmth: 20 }))) out.push(i / 60, c.creature); return out; };
    expect(night(5)).toEqual(night(5));
    expect(night(5)).not.toEqual(night(6));
    const n = night(5), gaps: number[] = [];
    for (let i = 2; i < n.length; i += 2) if (n[i + 1] !== n[i - 1]) gaps.push(n[i] - n[i - 2]);
    expect(n.length / 2).toBeGreaterThan(20);
    expect(gaps.filter((g) => g < 0.5).length / gaps.length).toBeLessThan(0.15);
  });
  it('falls silent when somebody runs past, hardly when they walk, and the near ones start again last', () => {
    const p = new LivingPlace(2), ids = [1, 4, 7, 30].map((x) => p.add('treeFrog', x, 0, 0));
    p.passing(0, 0, 1.2);
    const walked = ids.filter((i) => p.hushed(i)).length;
    p.passing(0, 0, 6);
    expect(p.hushed(ids[0]) && p.hushed(ids[1])).toBe(true);
    expect(p.hushed(ids[3])).toBe(false);
    expect(walked).toBeLessThan(ids.filter((i) => p.hushed(i)).length);
    const back = ids.map(() => 0);
    for (let i = 0; i < 60 * 90; i++) { p.step(1 / 60, state({ hour: 22 })); ids.forEach((id, k) => { if (!p.hushed(id) && !back[k]) back[k] = i / 60; }); }
    expect(back.every((t) => t < 60)).toBe(true);
    expect(back[3]).toBeLessThan(back[0]);
  });
  it('a town is quietest before four and loudest at eight', () => {
    expect(townAt(3.1)).toBeLessThan(0.13);
    expect(townAt(8)).toBe(1);
    expect(townAt(23.999)).toBeCloseTo(townAt(0), 2);
  });
});

describe('rain and leaves', () => {
  it('sound as what they fall on: a bubble rings by its size, an umbrella is low, tin rings on', () => {
    // 3.26 m/s through its radius: a drop's small bubble lies above a big one's.
    expect(middle(drop('water', 0, 1, CALL_RATE))).toBeGreaterThan(middle(drop('water', 1, 1, CALL_RATE)) * 1.6);
    const heavy = (['umbrella', 'ground'] as const).map((k) => middle(rainOn(k, 300, 1, CALL_RATE)));
    expect(heavy[0]).toBeLessThan(heavy[1] * 0.7);
    const tail = (k: 'tin' | 'leaves'): number => { const x = drop(k, 0.5, 2, CALL_RATE), half = Math.round(0.015 * CALL_RATE), e = (a: number, b: number): number => x.slice(a, b).reduce((s, v) => s + v * v, 0); return e(half, x.length) / e(0, x.length); };
    expect(tail('tin')).toBeGreaterThan(10 * tail('leaves'));
  });
  it('go round without a seam, all equally loud', () => {
    for (const x of [rainOn('tin', 200, 1.5, CALL_RATE), rainOn('ground', 800, 1.5, CALL_RATE), foliage('broadleaf', 1.5, CALL_RATE), foliage('pine', 1.5, CALL_RATE)]) {
      expect(Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length)).toBeCloseTo(0.1, 5);
      let most = 0; for (let i = 1; i < x.length; i++) most = Math.max(most, Math.abs(x[i] - x[i - 1]));
      expect(Math.abs(x[0] - x[x.length - 1])).toBeLessThanOrEqual(most);
    }
  });
});
