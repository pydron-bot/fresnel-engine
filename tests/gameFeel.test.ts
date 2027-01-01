import { describe, expect, it } from 'vitest';
import { SeededRandom } from '../src/core/random';
import { contrastRatio, FairChance, fairStep, FirstLessons, gaugeLights, HitPause, JumpHelp, KeptPress, LostHelp, Telegraph } from '../src/experimental/gameFeel';

const dt = 1 / 60;
const frames = (seconds: number) => Math.round(seconds * 60);

describe('a jump when the player meant it', () => {
  /** Runs `ground` and `press` by the step; the steps in which it jumped. */
  const run = (steps: number, ground: (i: number) => boolean, press: (i: number) => boolean, help = new JumpHelp()) =>
    Array.from({ length: steps }, (_, i) => (help.update(dt, ground(i), press(i)) ? i : -1)).filter((i) => i >= 0);

  it('forgives a press just after the ledge, not a late one', () => {
    expect(run(40, (i) => i < 10, (i) => i === 14)).toEqual([14]);
    expect(run(40, (i) => i < 10, (i) => i === 17)).toEqual([]);
  });

  it('keeps a press just before landing, not an early one', () => {
    expect(run(40, (i) => i >= 20, (i) => i === 14)).toEqual([20]);
    expect(run(40, (i) => i >= 20, (i) => i === 10)).toEqual([]);
  });

  it('gives one jump for one press, and none in the air after it', () => {
    expect(run(40, (i) => i < 10, (i) => i === 9 || i === 11)).toEqual([9]);
    expect(run(20, () => true, (i) => i === 3)).toEqual([3]);
    expect(new JumpHelp().update(dt, false, true)).toBe(false);
  });
});

describe('a press a moment too soon', () => {
  /** Pressed in the steps `press` with nothing in reach; in reach from step `near` on. The steps in which it acted. */
  const run = (press: number[], near: number, fps = 60) => {
    const kept = new KeptPress();
    return Array.from({ length: fps }, (_, i) => {
      if (press.includes(i) && i < near) kept.press();
      return kept.update(1 / fps, i >= near) ? i : -1;
    }).filter((i) => i >= 0);
  };

  it('acts once, as soon as it can, and only if that is soon', () => {
    expect(run([10], 20)).toEqual([20]);
    expect(run([10], 40)).toEqual([]);
    for (const fps of [24, 30, 144]) expect(run([0], Math.floor(fps * 0.25), fps)).toHaveLength(1);
    for (const fps of [24, 30, 144]) expect(run([0], Math.ceil(fps * 0.36), fps)).toEqual([]);
  });

  it('counts from the last press, and two give one act', () => {
    expect(run([5, 15], 30)).toEqual([30]);
    expect(run([5, 6, 7], 12)).toEqual([12]);
  });

  it('waits for nothing at first, nor after it is dropped', () => {
    const kept = new KeptPress({ keep: 1 });
    expect([kept.waiting, kept.update(dt, true)]).toEqual([false, false]);
    kept.press();
    kept.drop();
    expect([kept.waiting, kept.update(dt, true)]).toEqual([false, false]);
  });
});

describe('a blow with weight', () => {
  const lost = (fps: number, weight: number) => {
    const pause = new HitPause();
    pause.hit(weight);
    let played = 0;
    for (let i = 0; i < fps; i++) played += pause.take(1 / fps);
    return 1 - played;
  };

  it('holds as long at any frame rate, and longer for a heavier one', () => {
    for (const fps of [24, 30, 60, 144]) expect(lost(fps, 1)).toBeCloseTo(0.08, 9);
    expect(lost(60, 0.2)).toBeCloseTo(0.04, 9);
    expect(lost(60, 0)).toBeCloseTo(0, 9);
  });

  it('never freezes the game under quick fire', () => {
    const pause = new HitPause();
    let played = 0;
    for (let i = 0; i < 600; i++) {
      pause.hit(1);
      played += pause.take(dt);
    }
    expect(played / 10).toBeGreaterThan(0.55);
  });

  it('can be turned off', () => {
    const pause = new HitPause();
    pause.enabled = false;
    pause.hit(1);
    expect(pause.take(dt)).toBe(dt);
  });
});

describe('an attack that is announced', () => {
  it('warns, strikes, recovers, and only then may start again', () => {
    const said: string[] = [], a = new Telegraph({ onPhase: (p) => said.push(p) });
    expect(a.start()).toBe(true);
    for (let i = 0; i < frames(0.5) - 1; i++) { a.update(dt); expect(a.phase).toBe('warning'); }
    expect(a.lift).toBeGreaterThan(0.99);
    expect(a.start()).toBe(false);
    for (let i = 0; i < 90; i++) a.update(dt);
    expect(said).toEqual(['warning', 'strike', 'recover', 'ready']);
  });

  it('shows the strike for one update, however long the frame', () => {
    const a = new Telegraph();
    a.start();
    a.update(5);
    expect(a.phase).toBe('strike');
    a.update(dt);
    expect(a.phase).toBe('ready');
  });

  it('can be broken off', () => {
    const a = new Telegraph();
    a.start();
    a.cancel();
    a.update(1);
    expect([a.phase, a.lift]).toEqual(['ready', 0]);
  });
});

describe('chance as people expect it', () => {
  it('starts low enough to come out even', () => {
    // The values Dota 2 uses.
    expect(fairStep(0.25)).toBeCloseTo(0.0847, 3);
    expect(fairStep(0.5)).toBeCloseTo(0.3021, 3);
    expect(fairStep(0.05)).toBeCloseTo(0.0038, 4);
    expect([fairStep(0), fairStep(1), fairStep(NaN)]).toEqual([0, 1, 0]);
  });

  it('hits as often as it says, with much shorter dry spells', () => {
    const rng = new SeededRandom(7), fair = new FairChance(0.25, { random: () => rng.next() });
    let hits = 0, dry = 0, longest = 0, plain = 0, plainLongest = 0;
    const other = new SeededRandom(8);
    for (let i = 0; i < 40000; i++) {
      if (fair.roll()) { hits++; dry = 0; } else longest = Math.max(longest, ++dry);
      if (other.next() < 0.25) plain = 0; else plainLongest = Math.max(plainLongest, ++plain);
    }
    expect(hits / 40000).toBeCloseTo(0.25, 2);
    expect(longest).toBeLessThanOrEqual(11);
    expect(plainLongest).toBeGreaterThan(20);
  });

  it('never misses more than it may, and never hits what cannot be', () => {
    const rare = new FairChance(0.01, { random: () => 0.999999, atMost: 9 });
    expect(Array.from({ length: 10 }, () => rare.roll()).indexOf(true)).toBe(9);
    const never = new FairChance(0, { random: () => 0, atMost: 2 });
    expect(Array.from({ length: 9 }, () => never.roll())).not.toContain(true);
    expect(new FairChance(1, { random: () => 0.999999 }).roll()).toBe(true);
  });
});

describe('help for the lost', () => {
  it('comes slowly after a while, and goes once they move on', () => {
    const lost = new LostHelp({ after: 20, grow: 10 });
    for (let i = 0; i < frames(19.9); i++) expect(lost.update(dt, 50)).toBe(0);
    for (let i = 0; i < frames(5.1); i++) lost.update(dt, 50);
    expect(lost.strength).toBeCloseTo(0.5, 1);
    lost.update(dt, 40);
    expect(lost.strength).toBeGreaterThan(0.4);
    for (let i = 0; i < 60; i++) lost.update(dt, 40);
    expect(lost.strength).toBe(0);
  });

  it('is not fooled by walking back and forth', () => {
    const lost = new LostHelp({ after: 5, grow: 1 });
    for (let i = 0; i < frames(10); i++) lost.update(dt, 30 + 10 * Math.sin(i / 40));
    expect(lost.strength).toBe(1);
  });

  it('says a lesson only to those who need it', () => {
    const lessons = new FirstLessons([{ id: 'walk', after: 4 }, { id: 'jump', after: 4 }], ['swim']);
    lessons.did('walk');
    let said: string | null = null;
    for (let i = 0; i < frames(3.9); i++) said = lessons.update(dt);
    expect(said).toBeNull();
    for (let i = 0; i < frames(0.3); i++) said = lessons.update(dt);
    expect(said).toBe('jump');
    lessons.did('jump');
    expect(lessons.update(60)).toBeNull();
    expect(lessons.learned.sort()).toEqual(['jump', 'swim', 'walk']);
  });
});

describe('readable at a glance', () => {
  it('measures lightness, not hue', () => {
    expect(contrastRatio(0x000000, 0xffffff)).toBeCloseTo(21, 5);
    expect(contrastRatio(0xffffff, 0x000000)).toBeCloseTo(21, 5);
    expect(contrastRatio(0xd03030, 0x2f7d32)).toBeLessThan(1.3);
    expect(contrastRatio(0xffc629, 0x3a3f44)).toBeGreaterThan(6);
  });

  it('turns a value into lights, the last of which stays on', () => {
    expect(gaugeLights(0.5, 4)).toEqual({ lights: [1, 1, 0, 0], low: false });
    expect(gaugeLights(0.01, 4)).toEqual({ lights: [0.35, 0, 0, 0], low: true });
    expect(gaugeLights(0, 4).lights).toEqual([0, 0, 0, 0]);
    expect(gaugeLights(NaN, 2).lights).toEqual([0, 0]);
  });
});
