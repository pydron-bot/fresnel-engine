/** The whole of it at once: two players and a server, 150 ms and 5 % loss, through a gate and into a crate. */
import { describe, expect, it } from 'vitest';
import { Car, Crate, crate, Session, WALL, type Input } from './netGame';

const straight = (from: number, to: number) => (t: number): Input => ({ throttle: t > from && t < to ? 1 : 0, steer: 0, horn: false });

describe('two players and a server, 150 ms away with 5 % loss', () => {
  // 5 is a bad day: three snapshots in a row get lost.
  it.each([1, 2, 3, 5, 7, 11, 26])('a car goes through the gate and into a crate, and all three agree on it (%s)', (seed) => {
    const s = new Session({}, { delay: 75, jitter: 25, loss: 0.05, seed }), box = crate(s.world, 0.3, 52);
    s.server.add(box);
    const a = s.join(straight(60, 420));
    s.run(40);
    const b = s.join((t) => ({ throttle: t > 90 && t < 300 ? 0.5 : 0, steer: Math.sin(t / 40) * 0.6, horn: false }));
    /** What the server had, by tick. */
    const truth = new Map<number, { cars: Map<string, number[]>; crate: number[] }>();
    let through = false, worstOwn = 0, worstFree = 0, worstOther = 0, worstCrate = 0, rare = 0, compared = 0, out = 0, inward = 0;
    const cars = (w: typeof s.world) => {
      const m = new Map<string, number[]>();
      w.each(Car, (_, c) => void m.set(c.name, [...c.position]));
      return m;
    };
    s.run(60 * 24, (tick) => {
      truth.set(tick, { cars: cars(s.world), crate: [...s.world.getComponent(box, Crate)!.position] });
      const [, , z] = truth.get(tick)!.cars.get('P1') ?? [0, 0, 0];
      through ||= z > WALL + 1;
      for (const p of [a, b]) {
        if (tick < 120 || p.client.entity === null) continue;
        // Others: where the server had them at the tick they are shown at.
        const at = p.client.shownTick, lo = truth.get(Math.floor(at)), hi = truth.get(Math.floor(at) + 1);
        if (!lo || !hi) continue;
        const k = at - Math.floor(at), far = (x: number[], u: number[], v: number[]) => Math.hypot(...x.map((q, i) => q - (u[i] + (v[i] - u[i]) * k)));
        const other = p === a ? 'P2' : 'P1', seen = cars(p.world).get(other)!;
        const off = far(seen, lo.cars.get(other)!, hi.cars.get(other)!);
        worstOther = Math.max(worstOther, off);
        if (off > 0.35) rare++;
        p.world.each(Crate, (_, c) => {
          const d = far(c.position, lo.crate, hi.crate);
          worstCrate = Math.max(worstCrate, d);
          if (d > 0.35) rare++;
        });
        worstOwn = Math.max(worstOwn, p.client.stats.error);
        if (p === b || z < 50) worstFree = Math.max(worstFree, p.client.stats.error);
        compared++;
      }
      if (tick % 60 === 0) {
        for (const p of s.server.playing) {
          out = Math.max(out, p.rate.out);
          inward = Math.max(inward, p.rate.in);
        }
      }
    });
    expect(through).toBe(true);
    expect(s.world.getComponent(box, Crate)!.position[2]).toBeGreaterThan(55);
    expect(compared).toBeGreaterThan(1000);
    // Shown where the server had them within 0.35 m, at up to 23 m/s, but for less than one tick in a hundred.
    expect(rare / compared / 2).toBeLessThan(0.01);
    expect(worstOther).toBeLessThan(1.6);
    expect(worstCrate).toBeLessThan(1);
    // The own car is right but for the moment it meets the crate, which the player sees where it was a little earlier.
    expect(worstOwn).toBeLessThan(2.5);
    expect(worstFree).toBeLessThan(0.3);
    expect(a.client.stats.corrections).toBeLessThan(25);
    for (const p of [a, b]) expect(p.client.stats.unusable).toBe(0);
    // Bytes a second for each of them, at the worst of 24 seconds.
    expect(out).toBeLessThan(700);
    expect(inward).toBeLessThan(600);
    // At rest everybody has the same picture.
    const end = cars(s.world), rest = s.world.getComponent(box, Crate)!.position;
    for (const p of [a, b]) {
      for (const [name, at] of cars(p.world)) expect(Math.hypot(...at.map((v, i) => v - end.get(name)![i])), name).toBeLessThan(0.05);
      p.world.each(Crate, (_, c) => void expect(Math.hypot(...c.position.map((v, i) => v - rest[i]))).toBeLessThan(0.05));
    }
  });
});
