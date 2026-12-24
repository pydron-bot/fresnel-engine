import { afterEach, describe, expect, it, vi } from 'vitest';
import { RECOVERY_WINDOW, RendererRecovery, releaseGpu, type RendererRecoveryOptions } from '../src/core/rendererRecovery';

afterEach(() => vi.unstubAllGlobals());

const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const tick = () => new Promise((r) => setTimeout(r, 0));

/** A page whose visibility the test sets. */
function page(state: 'visible' | 'hidden') {
  const fns = new Set<() => void>();
  const doc = {
    visibilityState: state,
    addEventListener: (_: string, f: () => void) => void fns.add(f),
    removeEventListener: (_: string, f: () => void) => void fns.delete(f),
  };
  vi.stubGlobal('document', doc);
  return { listeners: fns, set(s: 'visible' | 'hidden') { doc.visibilityState = s; for (const f of [...fns]) f(); } };
}

function harness(over: Partial<RendererRecoveryOptions> = {}) {
  const calls: string[] = [];
  const clock = { now: 1_000_000 };
  const stores = { session: store(), local: store() };
  const make = () => new RendererRecovery({
    key: 'k',
    stores,
    now: () => clock.now,
    stop: () => void calls.push('stop'),
    keep: (now) => void calls.push('keep ' + now),
    cover: () => void calls.push('cover'),
    restore: () => void calls.push('restore'),
    giveUp: (why) => void calls.push('gave up: ' + why),
    ...over,
  });
  return { calls, clock, stores, make, recovery: make() };
}

describe('renderer recovery', () => {
  it('keeps progress before covering and restoring, and takes one loss once', async () => {
    const { recovery, calls } = harness();
    expect(recovery.lost('gone')).toBe('recovering');
    expect(recovery.lost('gone again')).toBe('already');
    expect(calls).toEqual(['stop', 'keep 1000000', 'cover', 'restore']);
    await tick();
    expect(recovery.active).toBe(false);
  });

  it('a second loss inside the window is not retried, on this page or the reloaded one', async () => {
    const { recovery, make, calls, clock } = harness();
    recovery.lost('one');
    await tick();
    clock.now += RECOVERY_WINDOW - 1;
    expect(make().lost('two')).toBe('gave-up');
    expect(calls.slice(4)).toEqual(['stop', 'gave up: two']);
    clock.now += 2;
    expect(make().lost('three')).toBe('recovering');
  });

  it('the player can try again after it gave up', async () => {
    const { recovery, calls, clock } = harness();
    recovery.lost('one');
    await tick();
    clock.now += 10;
    recovery.lost('two');
    expect([recovery.active, recovery.gaveUp]).toEqual([true, true]);
    expect(recovery.retry()).toBe('recovering');
    expect(recovery.gaveUp).toBe(false);
    expect(calls.at(-1)).toBe('restore');
    await tick();
    expect(recovery.active).toBe(false);
  });

  it('lost while hidden: progress is kept at once, the restore waits until the page is shown', async () => {
    const doc = page('hidden');
    const { recovery, calls, clock } = harness();
    expect(recovery.lost('memory')).toBe('waiting');
    expect(calls).toEqual(['stop', 'keep 1000000', 'cover']);
    clock.now += 600_000;
    doc.set('visible');
    // Kept again: a hand-off stamped ten minutes ago would be thrown away as stale.
    expect(calls.slice(3)).toEqual(['keep 1600000', 'restore']);
    expect(doc.listeners.size).toBe(0);
    // The window counts from the restore, not from the loss.
    await tick();
    clock.now += 1000;
    expect(recovery.lost('again')).toBe('gave-up');
  });

  it('a restore that fails gives up with the reason, and a throwing step stops none after it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { recovery, calls } = harness({
      keep: () => { throw new Error('storage full'); },
      restore: () => Promise.reject(new Error('no adapter')),
    });
    expect(recovery.lost('x')).toBe('recovering');
    await tick();
    expect(calls).toEqual(['stop', 'cover', 'gave up: no adapter']);
    expect(recovery.active).toBe(true);
    vi.restoreAllMocks();
  });

  it('works with every store blocked', () => {
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem() {} };
    const { recovery } = harness({ stores: { session: blocked, local: null } });
    expect(recovery.lost('x')).toBe('recovering');
  });

  it('a GPU that never lets go does not hold the restart', async () => {
    vi.useFakeTimers();
    const done = vi.fn();
    void releaseGpu({ release: () => new Promise(() => {}) }).then(done);
    await vi.advanceTimersByTimeAsync(1499);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(done).toHaveBeenCalled();
    vi.useRealTimers();
    await expect(releaseGpu({ release: () => Promise.reject(new Error('lost')) })).resolves.toBeUndefined();
  });
});
