import { describe, expect, it, vi } from 'vitest';
import { Scene, Vector3 } from 'three/webgpu';
import { forest } from '../examples/bay/forest';
import { MobileDetailBudget, type MobileBudgetOptions } from '../src/experimental/mobileBudget';
import { summarizeFrames } from '../src/core/frameStats';
import { bayDetailBudget } from '../examples/bay/detailBudget';
import { PhoneWeatherBudget } from '../examples/curbside-city/tierSizes';

const profiles = [{ distance: 120 }, { distance: 95 }, { distance: 70 }] as const;
const make = (options?: MobileBudgetOptions) => new MobileDetailBudget(profiles, options);
function feed(budget: ReturnType<typeof make>, count: number, intervalMs: number, filtered?: number) {
  for (let i = 0; i < count; i++) budget.sample(intervalMs, filtered);
}

describe('MobileDetailBudget', () => {
  it('validates a bounded profile ladder and disjoint pressure thresholds', () => {
    for (const profiles of [[], [0], Array.from({ length: 33 })]) {
      expect(() => new MobileDetailBudget(profiles)).toThrow(RangeError);
    }
    for (const opts of [
      { windowFrames: 0 },
      { windowFrames: 1.2 },
      { windowFrames: 4097 },
      { highMs: 12, lowMs: 12 },
      { highMs: 16, lowMs: 18 },
      { lowMs: -1 },
      { pressureMs: 0 },
      { recoveryMs: NaN },
      { cooldownMs: Infinity },
    ])
      expect(() => make(opts)).toThrow(RangeError);
    const source = [100, 50];
    const budget = new MobileDetailBudget(source);
    source.reverse();
    expect(budget.current).toBe(100);
    expect(budget.stats.window).toBeNull();
  });

  it('uses the engine quantile convention on only the latest raw intervals, independent of smoothing', () => {
    const b = make({ windowFrames: 100 });
    feed(b, 25, 55);
    for (let i = 100; i > 0; i--) b.sample(i, 20);
    const report = b.stats;
    expect(report.window).toEqual(summarizeFrames(Array.from({ length: 100 }, (_, i) => i + 1)));
    expect(report).toMatchObject({ samples: 125, hitches: 75, activeMs: 6425, smoothedMs: 20 });
    report.levelMs.fill(-1);
    report.window!.p99 = -1;
    expect(b.stats.levelMs.reduce((a, v) => a + v, 0)).toBe(6425);
    expect(b.stats.window?.p99).toBe(100);
  });

  it('clamps one-off stalls and excludes invalid intervals and suspension gaps', () => {
    const b = make();
    feed(b, 300, 16.7);
    b.sample(910);
    feed(b, 50, 16.7);
    expect(b.stats.window?.maxMs).toBe(910);
    expect(b.current).toBe(profiles[0]);
    for (const ms of [0, -1, Infinity, NaN, 1001, 90000]) b.sample(ms);
    b.sample(16, NaN);
    b.sample(16, 0);
    expect(b.stats).toMatchObject({ samples: 351, hitches: 1, skipped: 8, smoothedMs: null });
    expect(b.current).toBe(profiles[0]);
  });

  it('advances exactly one level at a time and holds cooldown through pause and reversal', () => {
    const b = make({ pressureMs: 200, cooldownMs: 400, recoveryMs: 500 });
    feed(b, 8, 25, 25);
    expect(b.current).toBe(profiles[1]);
    feed(b, 10, 16, 16);
    expect(b.stats).toMatchObject({ cooldownMs: 240, recoveryMs: 0 });
    b.pause();
    b.sample(20_000);
    expect(b.stats.cooldownMs).toBe(240);
    feed(b, 15, 16, 16);
    expect(b.stats).toMatchObject({ cooldownMs: 0, recoveryMs: 0 });
    feed(b, 7, 25, 25);
    expect(b.current).toBe(profiles[1]);
    b.sample(25, 25);
    expect(b.current).toBe(profiles[2]);
    feed(b, 200, 33, 33);
    expect(b.stats.reductions).toBe(2);
    feed(b, 31, 16, 16);
    expect(b.level).toBe(2);
    b.sample(16, 16);
    expect(b.level).toBe(1);
    feed(b, 500, 16, 16);
    expect(b.stats).toMatchObject({ level: 0, restorations: 2, reductions: 2 });
  });

  it('interrupts partial streaks on pauses and maintains a strict dead band', () => {
    const b = make();
    for (let i = 0; i < 5; i++) {
      feed(b, 20, 35, 35);
      b.pause();
      expect(b.stats.pressureMs).toBe(0);
    }
    feed(b, 200, 24, 24);
    expect(b.level).toBe(0);
    feed(b, 30, 30, 30);
    feed(b, 300, 18, 18);
    expect(b.level).toBe(1);
    b.reset();
    expect(b.current).toBe(profiles[0]);
    expect(b.stats).toEqual(make().stats);
  });

  it('with relapseMs, a wait that has grown long is shortened by an uneven frame or a pause, not begun again, and never without headroom', () => {
    const settings = { pressureMs: 200, recoveryMs: 1000, cooldownMs: 400, relapseMs: 5000 };
    const b = make(settings);
    // Down, and every try taken back: each next one takes twice as long, up to eight times.
    const waits: number[] = [];
    while (b.level === 0) b.sample(30, 30);
    for (let i = 0; i < 6; i++) {
      expect(b.level).toBe(1);
      let ms = 0;
      for (; b.level === 1; ms += 10) b.sample(10, 10);
      waits.push(ms);
      while (b.level === 0) b.sample(30, 30);
    }
    // (With the 400 ms after each change.)
    expect(waits).toEqual([1400, 2400, 4400, 8400, 8400, 8400]);
    feed(b, 440, 10, 10);
    expect(b.stats.recoveryMs).toBe(4000);
    b.sample(50, 20);
    expect(b.stats.recoveryMs).toBe(3800);
    b.pause();
    expect(b.stats).toMatchObject({ recoveryMs: 3800, pressureMs: 0, smoothedMs: null });
    // A fifth of the time without headroom, and it stays where it is.
    for (let i = 0; i < 2000; i++) b.sample(10, i % 5 ? 10 : 20);
    expect(b.level).toBe(1);
    b.reset();
    expect(b.stats).toEqual(make(settings).stats);
    // Without it nothing is carried over: one frame ends the streak.
    const plain = make({ ...settings, relapseMs: 0 });
    while (plain.level === 0) plain.sample(30, 30);
    feed(plain, 130, 10, 10);
    expect(plain.stats.recoveryMs).toBe(900);
    plain.sample(50, 20);
    expect(plain.stats).toMatchObject({ recoveryMs: 0, level: 1 });
  });

  it('recovers repeatedly over an hour with fixed history and no drift in residency totals', () => {
    const b = make();
    // A 20 s cycle with two pressure reductions and both recoveries.
    for (let i = 0; i < 180; i++) {
      feed(b, 125, 40);
      feed(b, 1000, 15);
    }
    const report = b.stats;
    expect(report).toMatchObject({
      level: 0,
      activeMs: 3_600_000,
      samples: 202500,
      reductions: 360,
      restorations: 360,
      window: { frames: 240, p50: 15, p95: 15, p99: 15 },
    });
    expect(report.levelMs.reduce((a, b) => a + b, 0)).toBe(report.activeMs);
  });
});

describe('Opt-in consumers', () => {
  it('leaves desktop, benchmark and regular Bay routes out of the detail policy', () => {
    const params = new URLSearchParams('detailBudget=1');
    expect(bayDetailBudget(params, false, false)).toBeNull();
    expect(bayDetailBudget(params, true, true)).toBeNull();
    expect(bayDetailBudget(new URLSearchParams('rain=1'), true, false)).toBeNull();
    const b = bayDetailBudget(params, true, false)!;
    const original = b.current;
    for (let i = 0; i < 120; i++) b.sample(33);
    expect(b.current.rainDensity).toBeLessThan(original.rainDensity);
    expect(b.current.nearTrees).toBeLessThan(original.nearTrees);
    expect(b.current.probePressure).toBeGreaterThan(original.probePressure);
    for (let i = 0; i < 900; i++) b.sample(16);
    expect(b.current).toBe(original);
  });

  it('switches Bay tree geometry without evicting cells or downloading them again', async () => {
    const scene = new Scene();
    const trees = forest(scene, true);
    const eye = new Vector3(0, 1.7, 12);
    const load = vi.fn(async () => ({ ok: true, json: async () => [[0, 0, 2, 1]] }));
    vi.stubGlobal('document', { baseURI: 'https://local.invalid/bay/' });
    vi.stubGlobal('fetch', load);
    const settle = async (near?: number) => {
      for (let i = 0; i < 20; i++) {
        trees.update(eye, near);
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    };
    try {
      await settle();
      const cells = trees.count;
      const full = scene.children.length;
      const loads = load.mock.calls.length;
      expect(cells).toBeGreaterThan(0);
      await settle(18);
      expect(trees.count).toBe(cells);
      expect(scene.children.length).toBeLessThan(full);
      await settle();
      expect(scene.children.length).toBe(full);
      expect(load).toHaveBeenCalledTimes(loads);
    } finally {
      vi.unstubAllGlobals();
      trees.dispose();
    }
  });

  it('holds Curbside detail on pause, reports raw frame time and resets when leaving chase', () => {
    const b = new PhoneWeatherBudget();
    expect(b.stats).toBeNull();
    for (let i = 0; i < 30; i++) b.update(true, 1 / 30, 29);
    const light = b.current;
    expect(b.stats?.window?.p95).toBeCloseTo(1000 / 30);
    expect(b.stats?.smoothedMs).toBe(29);
    b.update(true, 0, 32);
    expect(b.stats?.samples).toBe(30);
    expect(b.current).toBe(light);
    b.update(false, 0.016, 16);
    expect(b.stats).toBeNull();
    b.update(true, 0.016, 16);
    expect(b.stats?.samples).toBe(1);
    expect(b.current!.traffic).toBeGreaterThan(light!.traffic);
  });
});
