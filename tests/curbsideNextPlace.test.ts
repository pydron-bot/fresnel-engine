/**
 * What a map built behind the running one does with its time (`travel/nextPlace.ts`): what downloads bring back is taken
 * in a little per frame and in order, each piece is told by name, and a place given up leaves the rest undone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CurbsideHost } from '../examples/curbside-city/game';
import type { StandbyPage } from '../examples/curbside-city/standbyPage';
import { NextPlace } from '../examples/curbside-city/travel/nextPlace';

let now = 0;
let frames: ((t: number) => void)[] = [];
/** One frame of the running game, and all that follows from it. */
async function frame(): Promise<void> {
  now = (Math.floor(now / 16) + 1) * 16;
  for (const fn of frames.splice(0)) fn(now);
  for (let i = 0; i < 2; i++) await new Promise((r) => setTimeout(r, 1));
}

function place(boot: (h: CurbsideHost) => Promise<void> = async () => {}) {
  const page = {
    onEnter: null as (() => void) | null, onLeave: null as (() => void) | null, inTurn: null as (<T>(fn: () => T) => T | Promise<T>) | null,
    world: null, dropped: 0,
    enter() { this.onEnter?.(); }, leave() { this.onLeave?.(); }, run<T>(fn: () => T): T { return fn(); },
    wait: <T>(p: Promise<T>) => p, drop() { this.dropped++; },
  };
  const nothing = {} as never;
  const next = new NextPlace('city', null, page as unknown as StandbyPage, '', { fork: () => nothing } as never,
    { audio: nothing, heard: nothing, radio: nothing, road: { prepare: () => false, forget: () => {} } as never, switchMap: nothing } as never,
    (h) => boot(h).then(() => new Promise(() => {})));
  return { next, page };
}

describe('a map got ready behind the running one', () => {
  beforeEach(() => {
    now = 0;
    frames = [];
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('window', {});
    vi.stubGlobal('requestAnimationFrame', (fn: (t: number) => void) => frames.push(fn));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** Ten models arrive at once, 6 ms of work each. */
  const arrive = (p: ReturnType<typeof place>) => {
    const done: number[] = [], results: unknown[] = [];
    for (let i = 0; i < 10; i++) results.push(p.page.inTurn!(() => (done.push(i), (now += 6), i)));
    return { done, results };
  };

  it('ten models that arrive together are taken in one after the other, a frame between where there is no more time', async () => {
    const p = place();
    await frame();
    const { done, results } = arrive(p);
    const before = done.length;
    expect(before).toBeLessThan(3);
    let most = 0;
    for (let i = 0; i < 60 && done.length < 10; i++) {
      const had = done.length;
      await frame();
      most = Math.max(most, done.length - had);
    }
    expect(done).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(most).toBeLessThan(3);
    expect(await Promise.all(results)).toEqual(done);
    expect(p.next.pacer.stats.longestMs).toBeLessThanOrEqual(12);
    p.next.drop();
  });

  it('given up, it takes in no more; on screen, it takes in the rest at once', async () => {
    const left = place();
    await frame();
    const a = arrive(left), had = a.done.length;
    left.next.drop();
    for (let i = 0; i < 20; i++) await frame();
    expect(a.done).toHaveLength(had);
    expect(left.page.dropped).toBe(1);

    const live = place();
    await frame();
    const b = arrive(live);
    live.next.goLive();
    expect(b.done).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('each piece is known by its name, also what nobody named', async () => {
    const p = place(async ({ rest }) => {
      now += 5;
      await rest!('roads');
      now += 30;
      await rest!('houses');
      now += 21;
    });
    for (let i = 0; i < 12; i++) await frame();
    expect(p.next.work.get('roads')).toMatchObject({ ms: 5, times: 1 });
    expect(p.next.work.get('houses')).toMatchObject({ most: 30 });
    expect(p.next.work.get('after houses')).toMatchObject({ most: 21 });
    p.next.drop();
  });
});
