/**
 * What a map built behind the running one does with its time (`travel/nextPlace.ts`): what downloads bring back is taken
 * in a little per frame and in order, each piece is told by name, and a place given up leaves the rest undone.
 */
import { letGoOf } from '../examples/curbside-city/travel/lettingGo';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CurbsideHost } from '../examples/curbside-city/game';
import type { StandbyPage } from '../examples/curbside-city/standbyPage';
import { soundAhead, type CurbsideSound } from '../examples/curbside-city/sound';
import { NextPlace } from '../examples/curbside-city/travel/nextPlace';

let now = 0;
let frames: ((t: number) => void)[] = [];
/** One frame of the running game, and all that follows from it. */
async function frame(ms = 16): Promise<void> {
  now = (Math.floor(now / ms) + 1) * ms;
  for (const fn of frames.splice(0)) fn(now);
  for (let i = 0; i < 2; i++) await new Promise((r) => setTimeout(r, 1));
}

function place(boot: (h: CurbsideHost) => Promise<void> = async () => {}, perf?: object) {
  const page = {
    onEnter: null as (() => void) | null, onLeave: null as (() => void) | null, inTurn: null as (<T>(fn: () => T) => T | Promise<T>) | null,
    world: null, dropped: 0,
    enter() { this.onEnter?.(); }, leave() { this.onLeave?.(); }, run<T>(fn: () => T): T { return fn(); },
    wait: <T>(p: Promise<T>) => p, drop() { this.dropped++; },
  };
  const nothing = {} as never;
  const next = new NextPlace('city', null, page as unknown as StandbyPage, '', { fork: () => nothing, perf } as never,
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

  it('on screen, it no longer waits for steps that never come: a new picture level can be warmed up there', async () => {
    let host!: CurbsideHost;
    const p = place(async (h) => { host = h; });
    await frame();
    expect(host.rest && host.pace).toBeTruthy();
    p.next.goLive();
    expect([host.rest, host.pace]).toEqual([undefined, undefined]);
    let on = false;
    void host.breathe().then(() => (on = true));
    for (let i = 0; i < 4; i++) await frame();
    expect(on).toBe(true);
  });

  it('let go in the middle of its boot, what the boot attached outside its own page is undone, once', async () => {
    const undone: string[] = [];
    const p = place(async (h) => {
      h.ifLetGo!(() => undone.push(`the report, ${p.page.dropped ? 'too late' : 'in its page'}`));
      h.whenLive(() => undone.push('on screen'));
      for (;;) {
        now += 5;
        await h.rest!('houses');
      }
    });
    for (let i = 0; i < 6; i++) await frame();
    expect(undone).toEqual([]);
    p.next.drop();
    p.next.drop();
    p.next.goLive();
    expect(undone).toEqual(['the report, in its page']);
  });

  it('let go while the fanfares’ drums are made, its sound goes with it', async () => {
    const bus = { dispose: vi.fn() }, sound = { prepare: (context: () => unknown) => context() } as unknown as CurbsideSound;
    const made = { copyToChannel() {}, getChannelData: () => new Float32Array(48000) };
    const ctx = { sampleRate: 48000, createBuffer: () => made } as unknown as AudioContext;
    let done = false;
    const p = place(async (h) => {
      await soundAhead({ ifLetGo: h.ifLetGo, audio: () => ctx }, bus, sound, (what) => ((now += 5), h.rest!(what)));
      done = true;
    });
    for (let i = 0; i < 3; i++) await frame();
    expect([done, bus.dispose.mock.calls.length]).toEqual([false, 0]);
    p.next.drop();
    expect(bus.dispose).toHaveBeenCalledTimes(1);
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

  it('put aside, it does nothing till they come back to its road; the running game’s frame probe hears of every step', async () => {
    const behind: [number, string][] = [];
    const p = place(async ({ rest }) => {
      for (let i = 0; i < 40; i++) {
        now += 5;
        await rest!('houses');
      }
    }, { noteBehind: (ms: number, what: string) => void behind.push([ms, what]) });
    for (let i = 0; i < 6; i++) await frame();
    const had = p.next.work.get('houses')!.times;
    expect(had).toBeGreaterThan(0);
    expect(behind.length).toBeGreaterThan(0);
    expect(behind[1]).toEqual([5, 'city: houses']);
    p.next.rest();
    for (let i = 0; i < 40; i++) await frame();
    expect(p.next.work.get('houses')!.times).toBeLessThanOrEqual(had + 1);
    p.next.hurry('ahead');
    for (let i = 0; i < 60; i++) await frame();
    expect(p.next.work.get('houses')!.times).toBeGreaterThan(had + 10);
    p.next.drop();
  });

  it('takes a small bite of each frame while they still drive, and a large one only when they wait for it', async () => {
    const bites: number[] = [];
    const p = place(async ({ rest }) => {
      for (;;) {
        now += 1;
        bites[bites.length - 1]++;
        await rest!('houses');
      }
    });
    // At 25 frames a second a part of each would be 10, 16, 22 and 32 ms.
    const most = async (need: 'street' | 'ahead' | 'soon' | 'now') => {
      p.next.hurry(need);
      for (let i = 0; i < 30; i++) {
        if (i === 10) bites.length = 0;
        bites.push(0);
        await frame(40);
      }
      return Math.max(...bites);
    };
    bites.push(0);
    expect(await most('street')).toBe(6);
    expect(await most('ahead')).toBe(8);
    // (Still driving, and in clear air: sooner is more often, not longer at once.)
    expect(await most('soon')).toBe(8);
    expect(await most('now')).toBe(24);
    p.next.drop();
  });

  it('behind a picture that covers the screen it goes on without a frame in between, until somebody plays again', async () => {
    let built = 0;
    const p = place(async ({ rest }) => {
      for (;;) {
        now += 5;
        built++;
        await rest!('houses');
      }
    });
    p.next.hurry('now');
    await frame();
    const soon = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 1)); };
    const had = built;
    await soon();
    expect(built).toBe(had);
    const pipeline = { alone: false };
    p.next.pipeline = pipeline as never;
    p.next.alone();
    expect(pipeline.alone).toBe(true);
    await frame();
    // A tenth of a second's work, and then a frame for the picture, which isn't waited for when it is late.
    expect(built - had).toBeGreaterThanOrEqual(20);
    const covered = built;
    await soon();
    await soon();
    expect(built - covered).toBeGreaterThanOrEqual(20);
    p.next.hurry('now');
    expect(pipeline.alone).toBe(false);
    p.next.pipeline = null;
    p.next.drop();
  });

  it('how far along it is follows the steps, the shaders and the first draws, and never goes back', async () => {
    const seen: number[] = [];
    let timer!: import('../examples/curbside-city/bootTimings').BootTimer;
    const p = place(async (h) => void (timer = h.timer!('city')));
    await frame();
    const look = () => seen.push(p.next.progress);
    look();
    for (let i = 0; i < 30; i++) timer.lap('a step'), look();
    for (const warmed of [0.1, 0.5, 0.3, 1]) timer.warmed = warmed, look();
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen[0]).toBe(0);
    expect(new Set(seen).size).toBeGreaterThan(18);
    expect(seen.at(-1)).toBeCloseTo(0.7, 5);
    p.next.drop();
  });

  it('a town that is left lets go of one part at a time, or of all at once', async () => {
    const did: string[] = [];
    const parts = ['page', 'sea', 'trees'].map((name) => () => void did.push(name));
    await letGoOf(parts, async () => void did.push('rest'));
    expect(did).toEqual(['page', 'rest', 'sea', 'rest', 'trees', 'rest']);
    did.length = 0;
    expect(letGoOf(parts)).toBeUndefined();
    expect(did).toEqual(['page', 'sea', 'trees']);
  });

  it('let go with a pace, it is freed at that pace; without one, at once', async () => {
    const retired: string[] = [];
    const pipeline = () => ({
      renderer: {}, enterWorld: () => () => {},
      retire: () => (retired.push('at once'), {}), retireSlowly: async (_: unknown, pace: () => Promise<unknown>) => (await pace(), retired.push('slowly'), {}),
    });
    for (const slowly of [true, false]) {
      const p = place(async () => {});
      await frame();
      p.next.pipeline = pipeline() as never;
      let turns = 0;
      if (slowly) await p.next.drop(async () => void turns++);
      else p.next.drop();
      expect(turns).toBe(slowly ? 1 : 0);
      expect(p.next.state).toBe('dropped');
    }
    expect(retired).toEqual(['slowly', 'at once']);
  });

  it('compiles nothing while they are only in the street that leads to the bridge, and goes on once they are on it', async () => {
    let built = false, compiled = 0;
    const p = place(async (h) => {
      await h.rest!('houses');
      built = true;
      for (let i = 0; i < 3; i++) {
        await h.pace!('shaders: a wall');
        compiled++;
      }
    });
    p.next.hurry('street');
    for (let i = 0; i < 40; i++) await frame();
    expect([built, compiled]).toEqual([true, 0]);
    p.next.rest();
    for (let i = 0; i < 10; i++) await frame();
    p.next.hurry('street');
    for (let i = 0; i < 10; i++) await frame();
    expect(compiled).toBe(0);
    p.next.hurry('ahead');
    for (let i = 0; i < 40; i++) await frame();
    expect(compiled).toBe(3);
    p.next.drop();
  });

  it('a callback that throws rejects only itself and the rest still run in order', async () => {
    const p = place();
    await frame();
    const seen: number[] = [];
    const results: Promise<unknown>[] = [];
    for (let i = 0; i < 6; i++) {
      results.push(Promise.resolve(p.page.inTurn!(() => {
        seen.push(i);
        now += 4;
        if (i === 2) throw new Error('boom');
        return i;
      })));
    }
    const settled = Promise.allSettled(results);
    for (let i = 0; i < 20 && seen.length < 6; i++) await frame();
    expect(seen).toEqual([0, 1, 2, 3, 4, 5]);
    const out = await settled;
    expect(out.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled']);
    expect((out[2] as PromiseRejectedResult).reason).toMatchObject({ message: 'boom' });
    p.next.drop();
  });

  it('goLive after partial drain runs each remaining callback once and in order', async () => {
    const p = place();
    await frame();
    const seen: number[] = [];
    const count = 2500;
    for (let i = 0; i < count; i++) {
      void p.page.inTurn!(() => {
        seen.push(i);
        if (i % 100 === 0) now += 1;
      });
    }
    // Drain partway across a few frames, then go live mid-queue (crossing past compaction threshold too).
    await frame();
    await frame();
    const beforeLive = seen.length;
    expect(beforeLive).toBeGreaterThan(0);
    expect(beforeLive).toBeLessThan(count);
    p.next.goLive();
    expect(seen.length).toBe(count);
    for (let i = 0; i < count; i++) expect(seen[i]).toBe(i);
  });

  it('30,000 callbacks arriving together keep every task within the frame budget', async () => {
    vi.restoreAllMocks();
    const realNow = performance.now.bind(performance);
    const realSetTimeout = globalThis.setTimeout;
    let maxTaskMs = 0;
    let shiftCost = 0;
    const origShift = Array.prototype.shift;
    // Measure every macrotask (including FramePacer's afterFrame/afterTask timers) directly.
    vi.stubGlobal('setTimeout', ((fn: (...a: unknown[]) => void, ms?: number, ...args: unknown[]) =>
      realSetTimeout(() => {
        const s = realNow();
        try {
          fn(...args);
        } finally {
          const d = realNow() - s;
          if (d > maxTaskMs) maxTaskMs = d;
        }
      }, ms)) as typeof setTimeout);
    Array.prototype.shift = function (this: unknown[]) {
      if (this.length <= 1000) return origShift.call(this);
      const s = realNow();
      try {
        return origShift.call(this);
      } finally {
        shiftCost += realNow() - s;
      }
    };
    try {
      let t = realNow();
      const p = place();
      const pump = async () => {
        const fns = frames.splice(0);
        t = Math.max(t + 16, realNow());
        for (const fn of fns) fn(t);
        await new Promise((r) => realSetTimeout(r, 1));
      };
      await pump();
      p.next.pacer.settle();
      const initial = 20_000;
      const count = 30_000;
      let nextIdx = initial;
      const seen: number[] = [];
      const enqueue = (idx: number) => {
        void p.page.inTurn!(() => {
          seen.push(idx);
          // Interleave pushes while draining (matching GLB promise chains chaining new .then callbacks).
          if (nextIdx < count) enqueue(nextIdx++);
          return idx;
        });
      };
      for (let i = 0; i < initial; i++) enqueue(i);
      const t0 = realNow();
      for (let i = 0; i < 600 && seen.length < count; i++) {
        await pump();
        await new Promise((r) => realSetTimeout(r, 0));
      }
      const totalMs = realNow() - t0;
      expect(seen.length).toBe(count);
      const sorted = [...seen].sort((a, b) => a - b);
      expect(sorted[0]).toBe(0);
      expect(sorted[count - 1]).toBe(count - 1);
      // Old code uses O(n^2) shift() outside FramePacer.spent, burning hundreds of ms across a huge queue.
      expect(shiftCost, `shiftCost=${shiftCost.toFixed(1)}ms maxTaskMs=${maxTaskMs.toFixed(1)}ms totalMs=${totalMs.toFixed(1)}ms`).toBeLessThan(20);
      expect(maxTaskMs, `maxTaskMs=${maxTaskMs.toFixed(1)}ms totalMs=${totalMs.toFixed(1)}ms`).toBeLessThan(50);
      p.next.drop();
    } finally {
      Array.prototype.shift = origShift;
    }
  });

  it('bounds takeTurns by wall clock even when overhead happens outside page.run', async () => {
    const p = place();
    await frame();
    // Mirror StandbyPage.run (enter -> fn -> leave) and advance the clock right after pacer.pause()
    // so the overhead sits completely outside FramePacer.spent.
    p.page.run = <T>(fn: () => T): T => {
      p.page.enter();
      try {
        return fn();
      } finally {
        p.page.leave();
        now += 2;
      }
    };
    const seen: number[] = [];
    for (let i = 0; i < 40; i++) {
      void p.page.inTurn!(() => p.page.run(() => {
        seen.push(i);
        return i;
      }));
    }
    await frame();
    // Budget for a 16 ms frame at 0.3 share is ~4.8 ms; old code ignores the 2 ms outside pacer.spent and runs all 40!
    expect(seen.length).toBeLessThan(10);
    for (let i = 0; i < 40 && seen.length < 40; i++) await frame();
    expect(seen.length).toBe(40);
    p.next.drop();
  });

  it('with a clock that stands still, turns that ask for more turns still let the running game have its frames', async () => {
    const p = place();
    await frame();
    let turns = 0, asking = true;
    const again = (): void => {
      turns++;
      if (asking && turns < 100_000) void p.page.inTurn!(again);
    };
    // Two at a time: with one waiting, what a turn asks for has to wait as well.
    void p.page.inTurn!(again);
    void p.page.inTurn!(again);
    for (const fn of frames.splice(0)) fn(now);
    for (let i = 0; i < 2; i++) await new Promise((r) => setTimeout(r, 1));
    expect(turns).toBeGreaterThan(0);
    expect(turns).toBeLessThan(3000);
    asking = false;
    p.next.drop();
  });
});
