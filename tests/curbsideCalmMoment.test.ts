import { describe, expect, it } from 'vitest';
import { CalmMoment, STANDS_MS, type Moment } from '../examples/curbside-city/calmMoment';

const street: Moment = { x: 4, z: -9, menu: false, down: false, chased: false };
/** Asked every 400 ms for `ms`, from `t`. */
const ask = (calm: CalmMoment, t: number, ms: number, m: Moment) => {
  let said = false;
  for (let at = t; at <= t + ms; at += 400) said = calm.now(at, m);
  return said;
};

describe('Curbside: when the picture may stand still for a shader', () => {
  it('may in a menu, at once', () => {
    expect(new CalmMoment().now(0, { ...street, menu: true })).toBe(true);
  });

  it('may in the street only after standing there for a while', () => {
    const calm = new CalmMoment();
    expect(ask(calm, 0, STANDS_MS - 800, street)).toBe(false);
    expect(ask(calm, STANDS_MS, 400, street)).toBe(true);
    expect(calm.now(STANDS_MS + 800, { ...street, x: 5 })).toBe(false);
  });

  it('may not while the player is down, a card is up or the police are after them, nor right after', () => {
    for (const what of ['down', 'chased'] as const) {
      const calm = new CalmMoment();
      expect(ask(calm, 0, 30_000, { ...street, [what]: true }), what).toBe(false);
      expect(calm.now(30_400, street), what).toBe(false);
      expect(ask(calm, 30_800, STANDS_MS, street), what).toBe(true);
    }
  });
});
