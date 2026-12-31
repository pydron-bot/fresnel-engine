import { describe, expect, it } from 'vitest';
import { GpuLag, gpuLagOf } from '../src/webgpu/core/gpuLag';

function rig() {
  let t = 0;
  const open: (() => void)[] = [], sent: unknown[] = [];
  const queue = { submit: (...a: unknown[]) => void sent.push(a), onSubmittedWorkDone: () => new Promise<void>((r) => open.push(r)) };
  const lag = new GpuLag(queue, () => t);
  return { queue, lag, sent, open, pass: (ms: number) => (t += ms), async done() { open.shift()!(); await Promise.resolve(); await Promise.resolve(); } };
}

describe('how far the graphics are behind', () => {
  it('counts from the oldest work that is not done', async () => {
    const r = rig();
    expect(r.lag.behind).toBe(0);
    r.queue.submit([1]);
    expect(r.sent).toEqual([[[1]]]);
    r.pass(100); r.queue.submit([2]); r.pass(300);
    expect(r.lag.behind).toBe(400);
    expect(r.open).toHaveLength(1);
    await r.done();
    // The second was sent 300 ms ago, and is asked for now.
    expect(r.lag.behind).toBe(300);
    r.pass(50); await r.done();
    expect(r.lag.behind).toBe(0);
    expect(r.lag.takeMost()).toBe(400);
    expect(r.lag.takeMost()).toBe(0);
  });

  it('tells the wait at the end, also when the browser answers just before it says the graphics are gone', async () => {
    const r = rig();
    r.queue.submit([1]); r.pass(3010); await r.done();
    expect(r.lag.behind).toBe(0);
    expect(r.lag.atTheEnd).toBe(3010);
    r.pass(5000);
    expect(r.lag.atTheEnd).toBe(0);
  });

  it('does not hold a game for a browser that never answers', async () => {
    const r = rig();
    r.queue.submit([1]); r.pass(6000);
    expect(r.lag.behind).toBe(0);
    r.queue.submit([2]); r.pass(20);
    expect(r.lag.behind).toBe(20);
    // The late answer to the first is not the second's.
    await r.done();
    expect(r.lag.behind).toBe(20);
  });

  it('lets no more frames in line than a screen needs', async () => {
    const r = rig();
    // Work sent, and a frame after it: one question for each.
    for (let i = 0; i < 4; i++) { r.queue.submit([i]); r.lag.frame(); }
    r.pass(50); expect(r.lag.tooMuch(400)).toBe(false);
    r.pass(60); expect(r.lag.tooMuch(400)).toBe(true);
    const all = r.open.splice(0); all.slice(1).forEach((f) => f()); await Promise.resolve();
    expect(r.lag.tooMuch(400)).toBe(false);
    r.pass(300); expect(r.lag.tooMuch(400)).toBe(true);
  });

  it('is one for each queue, and none on WebGL 2', () => {
    const queue = { submit() {}, onSubmittedWorkDone: () => Promise.resolve() }, r = { backend: { device: { queue } } } as never;
    expect(gpuLagOf(r)).toBe(gpuLagOf(r));
    expect(gpuLagOf({ backend: { gl: {} } } as never)).toBeNull();
  });
});
