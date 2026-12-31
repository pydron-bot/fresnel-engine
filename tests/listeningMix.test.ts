/** The mix that listens: what the window lets through. The sound itself is measured on the page, `examples/features/listening-mix/`. */
import { describe, expect, it } from 'vitest';
import { HEARING, LoudnessWindow, type Weighed } from '../src/audio/listening/window';

const sound = (level: number, matters = 0, old = 0): Weighed => ({ level, matters, old, out: 0 });
const settle = (w: LoudnessWindow, list: Weighed[], seconds: number): void => { for (let t = 0; t < seconds; t += 0.04) w.step(0.04, list); };
const power = (list: Weighed[]): number => 10 * Math.log10(list.reduce((s, x) => s + 10 ** (x.out / 10), 1e-12));

describe('the window on loudness', () => {
  it('keeps what matters over a hundred others together', () => {
    for (const range of Object.values(HEARING)) {
      const w = new LoudnessWindow(range), rest = Array.from({ length: 99 }, (_, i) => sound(48 + (i % 30))), cue = sound(62, 0.9);
      settle(w, [...rest, cue], 2);
      expect(cue.out).toBeGreaterThan(power(rest) + 2);
      // Alone, they were in front of it.
      expect(power(rest.map((r) => ({ ...r, out: r.level })))).toBeGreaterThan(62 + 10);
      cue.matters = 0;
      settle(w, [...rest, cue], 3);
      expect(cue.out).toBeLessThan(power(rest));
    }
  });
  it('steps back before a blast and comes back slowly after it, and is never over the top', () => {
    const w = new LoudnessWindow(HEARING.speakers), street = [sound(70), sound(64), sound(55)];
    settle(w, street, 1);
    const was = street[0].out;
    w.brace(132, 0.08);
    settle(w, street, 0.08);
    expect(street[0].out).toBeLessThan(was - 40);
    const blast = sound(132);
    settle(w, [...street, blast], 0.2);
    expect(blast.out).toBeGreaterThan(-1);
    expect(blast.out).toBeLessThanOrEqual(0);
    settle(w, street, 1);
    expect(street[2].out).toBe(-Infinity);
    settle(w, street, 9);
    expect(street[0].out).toBeCloseTo(was, 0);
  });
  it('does not make a quiet night loud', () => {
    const w = new LoudnessWindow(HEARING.phone), pin = sound(35);
    settle(w, [pin], 20);
    expect(pin.out).toBeLessThan(-18);
    expect(w.top).toBe(HEARING.phone.rest);
  });
  it('stops hearing a fan, and a phone brings the quiet nearer than a big speaker does', () => {
    const w = new LoudnessWindow(HEARING.speakers), fan = sound(60), fresh = sound(60);
    fan.old = 40;
    settle(w, [fan, fresh], 1);
    expect(fresh.out - fan.out).toBeGreaterThan(4);
    const under = (range: typeof HEARING.phone): number => { const v = new LoudnessWindow(range), a = [sound(80), sound(60)]; settle(v, a, 1); return a[0].out - a[1].out; };
    expect(under(HEARING.phone)).toBeLessThan(under(HEARING.speakers) - 6);
  });
});
