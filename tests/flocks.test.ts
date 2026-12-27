import { describe, expect, it } from 'vitest';
import { flockCount, flocksOnChip } from '../src/experimental/flocks/flock';
import { PageFlock } from '../src/experimental/flocks/page';
import { chance, GROUND, rulesFor, SARDINES, STARLINGS, STEP, type FlockWorld } from '../src/experimental/flocks/rules';

const world = (over: Partial<FlockWorld> = {}): FlockWorld => ({
  home: { x: 10, y: 40, z: -20, r: 20 }, threats: new Float32Array(16), hunter: { x: 0, y: 0, z: 0, r: 0 }, things: new Float32Array(128), call: { x: 0, y: 0, z: 0, pull: 0 },
  ground: new Float32Array(GROUND * GROUND), middle: { x: 10, z: -20, wide: 4 }, roof: 1e6, time: 0, settling: -1, flying: 1e3, perches: new Float32Array(0), ...over,
});
const run = (f: PageFlock, w: FlockWorld, seconds: number, each?: () => void): void => {
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    w.time += STEP;
    if (w.settling >= 0) w.settling += STEP;
    w.flying += STEP;
    f.step(w);
    each?.();
  }
};
const N = 1500, flock = (w: FlockWorld, seed = 1, rules = rulesFor(STARLINGS, N)): PageFlock => new PageFlock(N, rules, w.home, seed);
const at = (f: PageFlock, i: number): [number, number, number] => [f.place[i * 4], f.place[i * 4 + 1], f.place[i * 4 + 2]];
const all = Array.from({ length: N }, (_, i) => i);
/** How much they fly the same way as the seven or so nearest to them: 1 all of them. */
const polar = (f: PageFlock): number => {
  let sum = 0;
  for (let i = 0; i < N; i += 10) {
    const [x, y, z] = at(f, i), near = all.map((j) => ({ j, d: Math.hypot(f.place[j * 4] - x, f.place[j * 4 + 1] - y, f.place[j * 4 + 2] - z) })).sort((a, b) => a.d - b.d).slice(1, 8);
    const s = near.reduce((v, { j }) => { const o = j * 4, l = Math.hypot(f.way[o], f.way[o + 1], f.way[o + 2]); return v.map((n, k) => n + f.way[o + k] / l / 7); }, [0, 0, 0]);
    sum += Math.hypot(...s) / (N / 10);
  }
  return sum;
};

// (Thousands of birds for a minute: a busy machine needs more than the usual five seconds.)
describe('a flock', { timeout: 30_000 }, () => {
  it('is the same one from the same seed, and another from another', () => {
    const [a, b, c] = [1, 1, 2].map((seed) => { const w = world(), f = flock(w, seed); run(f, w, 4); return f; });
    expect(a.place).toEqual(b.place);
    expect(a.way).toEqual(b.way);
    expect(c.place).not.toEqual(a.place);
  });

  it('is the same one when a step is worked out in parts, over several frames', () => {
    const w = world(), v = world(), whole = flock(w), parts = flock(v);
    for (let i = 0; i < 90; i++) {
      for (const share of [0, 0.25, 0.5, 0.95].slice(0, i % 5)) parts.ahead(v, v.time + STEP, share);
      run(parts, v, STEP);
    }
    run(whole, w, 3);
    expect(parts.place).toEqual(whole.place);
    expect(parts.way).toEqual(whole.way);
  });

  it('stays over its roost as a whole', () => {
    const w = world(), f = flock(w), { x, z, r } = w.home;
    run(f, w, 10);
    let far = 0;
    run(f, w, 40, () => { far = Math.max(far, Math.hypot(f.middle[0] - x, f.middle[2] - z)); });
    expect(far).toBeLessThan(r * 1.8);
  });

  it('keeps together over its roost, one way with those next to it, and at the speed of a bird', () => {
    const w = world(), f = flock(w), q = f.rules;
    run(f, w, 25);
    expect(polar(f)).toBeGreaterThan(0.9);
    const far = all.map((i) => { const [x, , z] = at(f, i); return Math.hypot(x - 10, z + 20); }).sort((a, b) => a - b);
    expect(far[Math.floor(N * 0.95)]).toBeLessThan(20 * 3);
    for (const i of all) {
      const v = Math.hypot(f.way[i * 4], f.way[i * 4 + 1], f.way[i * 4 + 2]);
      expect(v).toBeGreaterThanOrEqual(q.slowest * 0.999);
      expect(v).toBeLessThanOrEqual(q.fastest * 1.001);
    }
    expect(f.place.every(Number.isFinite)).toBe(true);
  });

  it('does not end up in one spot: a crowd pushes apart', () => {
    const w = world({ call: { x: 10, y: 40, z: -20, pull: 30 } }), f = flock(w);
    run(f, w, 20);
    const squares = new Map<string, number>();
    for (const i of all) { const k = at(f, i).map((n) => Math.floor(n / f.rules.cell)).join(); squares.set(k, (squares.get(k) ?? 0) + 1); }
    expect(Math.max(...squares.values())).toBeLessThan(90);
  });

  it('parts before what frightens it', () => {
    const w = world(), f = flock(w);
    run(f, w, 12);
    const [x, y, z] = f.middle, close = (): number => all.filter((i) => Math.hypot(f.place[i * 4] - w.threats[0], f.place[i * 4 + 1] - w.threats[1], f.place[i * 4 + 2] - w.threats[2]) < 6).length;
    w.threats.set([x, y, z, 0]);
    const before = close();
    w.threats[3] = 18;
    run(f, w, 1.2);
    expect(before).toBeGreaterThan(20);
    expect(close()).toBeLessThan(before * 0.25);
  });

  it('knows where most of it is, and a hunter told from there comes through the thick of it', () => {
    const w = world(), f = flock(w);
    run(f, w, 12);
    const near = all.filter((i) => Math.hypot(...at(f, i).map((n, k) => n - f.middle[k])) < 20).length;
    expect(near).toBeGreaterThan(N * 0.5);
    w.hunter.r = 15;
    let rolling = 0;
    run(f, w, 0.8, () => { rolling = Math.max(rolling, all.filter((i) => f.way[i * 4 + 3] > 0).length); });
    expect(rolling).toBeGreaterThan(N * 0.3);
  });

  it('a fright runs from bird to bird, faster than any of them flies, and is over then', () => {
    // A long band of birds going one way, none of them with a mind of its own.
    const w = world({ home: { x: 0, y: 40, z: 0, r: 1e4 } }), q = { ...rulesFor(STARLINGS, N), whim: 0, wind: 0, home: 0, together: 0, level: 0 }, f = flock(w, 1, q);
    for (const i of all) { f.place.set([chance(i, 1) * 60, 40 + chance(i, 2) * 5, (chance(i, 3) - 0.5) * 5, 0], i * 4); f.way.set([0, 0, q.speed, 0], i * 4); }
    run(f, w, 0.3);
    for (const i of all) if (f.place[i * 4] < 2) f.way[i * 4 + 3] = 1;
    // When it gets to the birds 15 m and 45 m along the band.
    const seen = [0, 0];
    let t = 0;
    run(f, w, 6, () => { t += STEP; [15, 45].forEach((x, k) => { if (!seen[k] && all.some((i) => Math.abs(f.place[i * 4] - x) < 2 && f.way[i * 4 + 3] > 0)) seen[k] = t; }); });
    expect(seen[0]).toBeGreaterThan(0);
    expect(seen[1]).toBeGreaterThan(seen[0]);
    expect(30 / (seen[1] - seen[0])).toBeGreaterThan(q.speed * 1.8);
    expect(all.filter((i) => f.way[i * 4 + 3] > 0).length).toBeLessThan(N * 0.05);
  });

  it('keeps off the ground and goes round a tower', () => {
    const w = world({ home: { x: 10, y: 9, z: -20, r: 20 } }), f = flock(w);
    w.ground.fill(6);
    w.things.set([10, -20, 4, 0, 40], 0);
    run(f, w, 6);
    let inside = 0, low = 0;
    run(f, w, 10, () => { for (const i of all) { const [x, y, z] = at(f, i); if (Math.hypot(x - 10, z + 20) < 3.5) inside++; if (y < 6) low++; } });
    // (One in a thousand may brush it: a hundred others push.)
    expect(inside / (N * 300)).toBeLessThan(0.002);
    expect(low / (N * 300)).toBeLessThan(0.002);
  });

  it('settles where it can sit, stays there without moving, and flies up again', () => {
    const perches = new Float32Array(N * 3);
    for (const i of all) perches.set([(i % 50) * 0.4, 6, -20 + Math.floor(i / 50) * 0.4], i * 3);
    const w = world({ perches, settling: 0 }), f = flock(w), sits = (): number => all.filter((i) => at(f, i).every((n, k) => Math.abs(n - perches[i * 3 + k]) < 1e-4)).length;
    run(f, w, 45);
    expect(sits()).toBe(N);
    const was = f.place.slice();
    run(f, w, 1);
    expect(f.place).toEqual(was);
    w.settling = -1;
    w.flying = 0;
    run(f, w, 4);
    expect(sits()).toBe(0);
    for (const i of all) expect(Math.hypot(f.way[i * 4], f.way[i * 4 + 1], f.way[i * 4 + 2])).toBeGreaterThan(f.rules.slowest * 0.99);
    // A fright does it too, at once, and only there.
    Object.assign(w, { settling: 0 });
    run(f, w, 60);
    expect(sits()).toBe(N);
    w.threats.set([0, 6, -20, 4]);
    run(f, w, 0.2);
    expect(sits()).toBeGreaterThan(N * 0.5);
    expect(sits()).toBeLessThan(N);
  });

  it('chased up from where they sit, all come back to their places and none stays in the air', () => {
    const perches = Float32Array.from({ length: N * 3 }, (_, k) => (k % 3 === 1 ? 6 : (chance(k, 7) - 0.5) * 40 - (k % 3 === 2 ? 20 : -10))), w = world({ perches, settling: 0 }), f = flock(w);
    run(f, w, 60);
    w.threats.set([10, 5, -20, 30]);
    run(f, w, 0.3);
    w.threats[3] = 0;
    run(f, w, 60);
    for (const i of all) expect(at(f, i)[1]).toBeCloseTo(6, 4);
  });

  it('fish stay under water and make a ball', () => {
    const w = world({ home: { x: 0, y: -10, z: 0, r: 2.2 }, roof: -1 }), q = rulesFor(SARDINES, N), f = flock(w, 3, q);
    w.ground.fill(-1e6);
    run(f, w, 25);
    const off = all.map((i) => Math.hypot(...at(f, i).map((n, k) => n - f.middle[k]))).sort((a, b) => a - b);
    expect(off[Math.floor(N * 0.9)]).toBeLessThan(6);
    for (const i of all) expect(at(f, i)[1]).toBeLessThan(-1);
  });
});

it('fewer of them on the page than on the chip, and on a phone than on a desk', () => {
  for (const chip of [true, false]) expect(flockCount('phone', chip)).toBeLessThan(flockCount('ultra', chip));
  expect(flockCount('ultra', true)).toBeGreaterThanOrEqual(100_000);
  expect(flockCount('phone', true)).toBeLessThanOrEqual(10_000);
  expect(flockCount('ultra', false)).toBeLessThan(flockCount('high', true));
});

it('is worked out on the chip only by a whole WebGPU, not by the smaller one of older phones', () => {
  const on = (backend: object): boolean => flocksOnChip({ backend } as never);
  expect(on({ isWebGPUBackend: true, compatibilityMode: false })).toBe(true);
  expect(on({ isWebGPUBackend: true, compatibilityMode: true })).toBe(false);
  expect(on({ isWebGLBackend: true })).toBe(false);
});
