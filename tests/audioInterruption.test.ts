import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { suspendWhenHidden } from '../src/audio/lifecycle';

/** Sound coming back after a phone call, Siri, the lock screen or a refused resume. */

class Ctx extends EventTarget {
  state = 'running';
  resumes = 0;
  suspends = 0;
  /** iOS after a while in the background: says it runs, and its clock stands still. */
  stuck = false;
  /** The browser wants a gesture first. */
  refuse = false;
  private base = Date.now();
  private held = 0;
  get currentTime() {
    return this.state === 'running' && !this.stuck ? this.held + (Date.now() - this.base) / 1000 : this.held;
  }
  to(state: string) {
    this.held = this.currentTime;
    this.base = Date.now();
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
  suspend() {
    this.suspends++;
    this.to('suspended');
    return Promise.resolve();
  }
  resume() {
    this.resumes++;
    if (this.refuse) return Promise.reject(new Error('NotAllowedError'));
    this.to('running');
    return Promise.resolve();
  }
}

let doc: EventTarget & { visibilityState: string };
let win: EventTarget;
const show = (state: string) => {
  doc.visibilityState = state;
  doc.dispatchEvent(new Event('visibilitychange'));
};

beforeEach(() => {
  vi.useFakeTimers();
  doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  win = new EventTarget();
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', win);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const start = (wanted = () => true) => {
  const ctx = new Ctx();
  return { ctx, off: suspendWhenHidden(ctx as unknown as AudioContext, wanted) };
};

describe('interrupted sound', () => {
  it('a phone call with the page still visible: resumes when the interruption ends', () => {
    const { ctx } = start();
    ctx.to('interrupted');
    expect(ctx.resumes).toBe(0);
    ctx.to('suspended');
    expect(ctx.state).toBe('running');
  });

  it('left interrupted with no event at the end: the next touch brings it back', () => {
    const { ctx } = start();
    ctx.to('interrupted');
    win.dispatchEvent(new Event('pointerup'));
    expect(ctx.state).toBe('running');
  });

  it('a refused resume is tried again on the next touch, and then not again', async () => {
    const { ctx } = start();
    show('hidden');
    ctx.refuse = true;
    show('visible');
    await vi.advanceTimersByTimeAsync(1000);
    expect(ctx.state).toBe('suspended');
    ctx.refuse = false;
    win.dispatchEvent(new Event('touchend'));
    expect(ctx.state).toBe('running');
    await vi.advanceTimersByTimeAsync(1000);
    const n = ctx.resumes;
    win.dispatchEvent(new Event('touchend'));
    expect(ctx.resumes).toBe(n);
  });

  it('running with a stopped clock is restarted, a few times and no more', async () => {
    const { ctx } = start();
    ctx.stuck = true;
    show('hidden');
    show('visible');
    await vi.advanceTimersByTimeAsync(500);
    expect(ctx.suspends).toBe(2);
    ctx.stuck = false;
    await vi.advanceTimersByTimeAsync(5000);
    expect(ctx.state).toBe('running');
    expect(ctx.suspends).toBe(2);
    ctx.stuck = true;
    show('hidden');
    show('visible');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(ctx.suspends).toBe(6);
  });

  it('a context the game suspended itself, or sound switched off, stays silent', async () => {
    const { ctx } = start();
    await ctx.suspend();
    win.dispatchEvent(new Event('pointerdown'));
    expect(ctx.state).toBe('suspended');
    const muted = start(() => false).ctx;
    show('hidden');
    show('visible');
    win.dispatchEvent(new Event('pointerdown'));
    expect(muted.state).toBe('suspended');
  });

  it('a context that was never allowed to start is started by the next touch', () => {
    const ctx = new Ctx();
    ctx.state = 'suspended';
    suspendWhenHidden(ctx as unknown as AudioContext);
    win.dispatchEvent(new Event('pointerdown'));
    expect(ctx.state).toBe('running');
  });

  it('the remover leaves nothing behind', () => {
    const { ctx, off } = start();
    off();
    show('hidden');
    expect(ctx.suspends).toBe(0);
    ctx.to('interrupted');
    win.dispatchEvent(new Event('pointerdown'));
    expect(ctx.state).toBe('interrupted');
  });
});
