import { describe, expect, it, vi } from 'vitest';
import { FramePacer } from '../src/core/framePacer';

/** A clock and a display: `frame()` moves on by one refresh and runs what waits for it. */
function display(refreshMs = 16) {
  let t = 0;
  let queue: ((t: number) => void)[] = [];
  const tasks: (() => void)[] = [];
  const pacer = (o: { share?: number; maxMs?: number } = {}) => new FramePacer({ ...o, now: () => t, requestFrame: (fn) => queue.push(fn), afterFrame: (fn) => fn(), afterTask: (fn) => tasks.push(fn) });
  return {
    pacer,
    now: () => t,
    request: (fn: (t: number) => void) => queue.push(fn),
    work: (ms: number) => void (t += ms),
    endTask: () => tasks.splice(0).forEach((fn) => fn()),
    async frame() {
      t = (Math.floor(t / refreshMs) + 1) * refreshMs;
      const now = queue;
      queue = [];
      for (const fn of now) fn(t);
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

describe('FramePacer: work between the frames of a running game', () => {
  it('takes no more than its share of the time, however long one step turns out', async () => {
    const d = display();
    const p = d.pacer({ share: 0.25 });
    let steps = 0;
    let worked = 0;
    void (async () => {
      for (;;) {
        await p.next();
        const ms = steps++ === 3 ? 90 : 4;
        d.work(ms);
        worked += ms;
      }
    })();
    for (let i = 0; i < 400; i++) await d.frame();
    expect(steps).toBeGreaterThan(50);
    expect(worked / (400 * 16)).toBeLessThan(0.3);
    expect(worked / (400 * 16)).toBeGreaterThan(0.18);
    p.settle();
    expect(p.stats.longestMs).toBe(90);
  });

  it('counts the work, not the waiting after it', async () => {
    const d = display();
    const p = d.pacer({ share: 0.5 });
    const step = p.next();
    await d.frame();
    await step;
    d.work(6);
    d.endTask();
    d.work(5000); // a download
    p.begin();
    d.work(9); // unpacked
    p.pause();
    d.work(400); // a frame of the game, before the step's end is noticed
    d.endTask();
    expect(p.stats).toMatchObject({ steps: 2, longestMs: 9, totalMs: 15, lastMs: 9, waitedMs: 16 });
  });

  it('goes faster when hurried, and back', async () => {
    const run = async (share: number | null) => {
      const d = display();
      const p = d.pacer({ share: 0.2 });
      if (share) p.hurry(share);
      let steps = 0;
      void (async () => { for (;;) { await p.next(); steps++; d.work(12); } })();
      for (let i = 0; i < 200; i++) await d.frame();
      return steps;
    };
    expect(await run(0.8)).toBeGreaterThan((await run(null)) * 1.8);
    const p = display().pacer({ share: 0.2 });
    p.hurry(0.1);
    expect(p.share).toBe(0.2);
    p.hurry(0.9);
    p.relax();
    expect(p.share).toBe(0.2);
  });

  it('hands out longer steps where a frame takes so long that nobody would notice them', async () => {
    const given = async (refreshMs: number) => {
      const d = display(refreshMs);
      const p = d.pacer({ share: 0.8, maxMs: 24 });
      let last = 0;
      void (async () => {
        for (;;) d.work((last = await p.next()));
      })();
      for (let i = 0; i < 60; i++) await d.frame();
      return last;
    };
    expect(await given(16)).toBeLessThan(16);
    expect(await given(100)).toBe(24);
    expect(await given(600)).toBeGreaterThan(60);
    // (Longer than a second, again and again: no tab in the background.)
    expect(await given(1800)).toBeGreaterThan(100);
  });

  it('with nothing being played, goes from step to step, a frame between often enough for a picture, and back', async () => {
    let t = 0;
    let frames: ((t: number) => void)[] = [];
    const soon: (() => void)[] = [];
    const p = new FramePacer({ share: 0.5, maxMs: 8, now: () => t, requestFrame: (fn) => frames.push(fn), afterFrame: (fn) => fn(), afterTask: () => {}, soon: (fn) => soon.push(fn) });
    const settle = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };
    let given = 0, steps = 0;
    void (async () => { for (;;) { given = await p.next(); steps++; t += 10; } })();
    p.nonstop(100);
    // (The frame asked for before that comes first.)
    const frame = async () => { for (const fn of frames.splice(0)) fn(t); await settle(); };
    await frame();
    expect([steps, given]).toEqual([1, 100]);
    while (soon.length) { soon.shift()!(); await settle(); }
    // Each may go on till the next frame is due; then it waits for one.
    expect([steps, given, frames.length]).toEqual([10, 10, 1]);
    await frame();
    expect([steps, given]).toEqual([11, 100]);
    p.hurry(0.5, 8);
    while (soon.length) { soon.shift()!(); await settle(); }
    const had = steps;
    t = 1000;
    for (let i = 0; i < 20; i++) { t += 16; await frame(); }
    expect(steps - had).toBeLessThan(20);
    expect(given).toBeLessThanOrEqual(8);
    p.stop();
  });

  it('with nothing being played, does not wait for a frame that is late', async () => {
    const frames: unknown[] = [];
    const p = new FramePacer({ requestFrame: (fn) => frames.push(fn) });
    p.nonstop(3);
    expect(await p.next()).toBeGreaterThan(0);
    expect(frames).toHaveLength(1);
    // Come after all, it gives nobody a second step.
    let more = 0;
    p.hold();
    void p.next().then(() => more++);
    (frames[0] as (t: number) => void)(performance.now());
    await new Promise((r) => setTimeout(r, 5));
    expect(more).toBe(0);
    p.stop();
  });

  it('with nothing being played, works on at full speed on a hidden page, which gets no frames', async () => {
    vi.useFakeTimers();
    try {
      const took = async (hidden: boolean) => {
        vi.stubGlobal('document', { hidden });
        const from = Date.now();
        let done = 0;
        const p = new FramePacer({ now: () => Date.now(), requestFrame: (fn) => void setTimeout(() => fn(Date.now()), 250) });
        p.nonstop(100);
        void (async () => { for (let i = 0; i < 40; i++) { await p.next(); await new Promise((r) => setTimeout(r, 50)); } done = Date.now(); })();
        await vi.advanceTimersByTimeAsync(20000);
        p.stop();
        return done - from;
      };
      const hidden = await took(true);
      expect(hidden).toBeGreaterThan(1900);
      expect(hidden).toBeLessThan(3000);
      expect(await took(false)).toBeGreaterThan(hidden * 1.5);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('with nothing being played, gives the GPU no more while the picture is stuck behind it', async () => {
    vi.useFakeTimers();
    try {
      const frames: (() => void)[] = [];
      let steps = 0;
      const p = new FramePacer({ now: () => Date.now(), requestFrame: (fn) => frames.push(() => fn(Date.now())), soon: (fn) => void setTimeout(fn, 0) });
      const frame = () => { for (const fn of frames.splice(0)) fn(); };
      p.nonstop(100);
      void (async () => { for (;;) { await p.next(); steps++; await new Promise((r) => setTimeout(r, 50)); } })();
      // A little late: the work goes on.
      await vi.advanceTimersByTimeAsync(700);
      expect(steps).toBeGreaterThan(4);
      await vi.advanceTimersByTimeAsync(300);
      const had = steps;
      await vi.advanceTimersByTimeAsync(200);
      expect(steps).toBe(had);
      // It has come (asked for just now, so it is the screen's own): on with it.
      frame();
      await vi.advanceTimersByTimeAsync(1);
      frame();
      await vi.advanceTimersByTimeAsync(200);
      expect(steps).toBeGreaterThan(had);
      p.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('with nothing being played and no frames at all, goes on by the clock', async () => {
    vi.useFakeTimers();
    try {
      let steps = 0;
      const p = new FramePacer({ now: () => Date.now(), requestFrame: (fn) => void setTimeout(() => fn(Date.now()), 250), soon: (fn) => void setTimeout(fn, 0) });
      p.nonstop(100);
      void (async () => { for (;;) { await p.next(); steps++; await new Promise((r) => setTimeout(r, 50)); } })();
      await vi.advanceTimersByTimeAsync(2000);
      const had = steps;
      await vi.advanceTimersByTimeAsync(2000);
      expect(steps - had).toBeGreaterThanOrEqual(5);
      p.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives each of two that wait at the same time a step of its own', async () => {
    const d = display();
    const p = d.pacer();
    const got: string[] = [];
    void p.next().then(() => got.push('one'));
    void p.next().then(() => got.push('two'));
    await d.frame();
    expect(got).toEqual(['one']);
    await d.frame();
    expect(got).toEqual(['one', 'two']);
  });

  it('says whether the step has time for another piece, by the work done in it and not the waiting', async () => {
    const d = display();
    const p = d.pacer({ share: 0.5 });
    expect([p.hasTime, p.spent]).toEqual([false, 0]);
    const step = p.next();
    await d.frame();
    expect(await step).toBeGreaterThan(7);
    d.work(4);
    expect([p.hasTime, p.spent]).toEqual([true, 4]);
    p.pause();
    d.work(500);
    expect([p.hasTime, p.spent]).toEqual([true, 4]);
    p.begin();
    d.work(6);
    expect([p.hasTime, p.spent]).toEqual([false, 10]);
    d.endTask();
    expect([p.hasTime, p.spent]).toEqual([false, 0]);
    // What starts by itself was given nothing: the next piece waits for a frame.
    p.begin();
    expect(p.hasTime).toBe(false);
  });

  it('gives the work up where it stands once stopped', async () => {
    const d = display();
    const p = d.pacer();
    let went = 0;
    void (async () => { for (;;) { await p.next(); went++; } })();
    await d.frame();
    await d.frame();
    const at = went;
    expect(at).toBeGreaterThan(0);
    p.stop();
    for (let i = 0; i < 5; i++) await d.frame();
    expect(went).toBe(at);
  });

  it('lets hurry() adjust maxMs per phase without dropping below minMs', async () => {
    const d = display(33);
    const p = d.pacer({ share: 0.35, maxMs: 8 });
    for (let i = 0; i < 20; i++) {
      const s = p.next();
      await d.frame();
      await s;
    }
    const first = p.next();
    await d.frame();
    expect(await first).toBe(8);
    p.hurry(0.8, 24);
    const hurried = p.next();
    await d.frame();
    expect(await hurried).toBe(24);
    p.hurry(0.8, 0.01);
    const clamped = p.next();
    await d.frame();
    expect(await clamped).toBeGreaterThanOrEqual(0.5);
    p.hurry(0.8, 24);
    p.relax();
    p.hurry(0.8);
    const back = p.next();
    await d.frame();
    expect(await back).toBe(8);
  });

  it('leaves the frame to a game that fills it, and takes what a light one leaves', async () => {
    const given = async (game: number, share: number) => {
      const d = display();
      let last = 0;
      const p = new FramePacer({ share, maxMs: 24, now: d.now, requestFrame: d.request, afterFrame: (fn) => (d.work(game), fn()), afterTask: () => {} });
      void (async () => { for (;;) { last = await p.next(); d.work(last); } })();
      for (let i = 0; i < 60; i++) await d.frame();
      return last;
    };
    // 16 ms a frame, 80% of it to be filled at most.
    expect(await given(1, 0.5)).toBeCloseTo(8, 5);
    expect(await given(8, 0.5)).toBeCloseTo(4.8, 5);
    // Never nothing: it has to get there some day. And who waits for it gets it.
    expect(await given(14, 0.5)).toBe(3);
    expect(await given(8, 0.8)).toBeGreaterThan(8);
  });

  it('put aside, it takes no time at all until it is needed again, and loses nothing', async () => {
    const d = display();
    const p = d.pacer({ share: 0.5 });
    let steps = 0;
    void (async () => { for (;;) { await p.next(); steps++; d.work(4); } })();
    for (let i = 0; i < 10; i++) await d.frame();
    const had = steps;
    p.hold();
    for (let i = 0; i < 200; i++) await d.frame();
    expect(steps).toBe(had);
    expect(p.holding).toBe(true);
    p.hurry(0.5);
    for (let i = 0; i < 10; i++) await d.frame();
    expect(steps).toBeGreaterThan(had + 5);
    expect(p.holding).toBe(false);
  });
});
