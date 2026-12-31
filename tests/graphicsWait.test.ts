import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Waiting, type WaitDevice } from '../examples/memory-test/wait';
import { runs, told, type Run } from '../examples/memory-test/runs';

const store = () => {
  const mem = new Map<string, string>();
  return { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) } as unknown as Storage;
};

/** Graphics that take 1 ms for 100 workgroups, one command buffer after the other, and are ended when one isn't done `limit` ms after it was sent. */
function graphics(limit: number) {
  let free = 0, lose = (_: { reason: string; message: string }): void => {};
  const sizes: number[] = [];
  const device: WaitDevice = {
    lost: new Promise((r) => (lose = r)),
    queue: {
      submit(b) {
        const ms = (b[0] as number) / 100, sent = Date.now();
        sizes.push(ms);
        free = Math.max(free, sent) + ms;
        if (free - sent > limit) setTimeout(() => lose({ reason: 'destroyed', message: '' }), limit);
      },
      onSubmittedWorkDone: () => new Promise((r) => setTimeout(r, free - Date.now())),
    },
    createShaderModule: () => ({}), createBuffer: () => ({}), createBindGroup: () => ({}),
    createComputePipelineAsync: async () => ({ getBindGroupLayout: () => ({}) }),
    createCommandEncoder() {
      let work = 0;
      return { beginComputePass: () => ({ setPipeline() {}, setBindGroup() {}, dispatchWorkgroups: (x) => void (work += x), end() {} }), finish: () => work };
    },
    destroy: vi.fn(),
  };
  return { device, sizes };
}

async function play(kind: 'long' | 'line', limit: number): Promise<{ run: Run; sizes: number[]; kept: Run[] }> {
  const s = store(), g = graphics(limit);
  let ended: Run | null = null;
  void new Waiting(kind, s, (r) => (ended = r), async () => g.device).go(() => {});
  await vi.advanceTimersByTimeAsync(120_000);
  return { run: ended!, sizes: g.sizes, kept: runs(s) };
}

describe('how long graphics work may take', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { visibilityState: 'visible' });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('one long job: finds the limit, between what went well and what did not', async () => {
    const { run, kept } = await play('long', 3000);
    expect(run.end).toBe('lost');
    expect(run.held).toBeGreaterThan(2700);
    expect(run.held).toBeLessThan(3000);
    expect(run.asked).toBe(3200);
    expect(run.waited).toBe(3000);
    expect(told(run)).toBe('The graphics stopped after 3.0 s in a job meant to take 3.2 s; 2.8 s went well');
    expect(kept[0].why).toBe('destroyed');
  });

  it('many short ones in line are held to it too, though none is long', async () => {
    const { run, sizes } = await play('line', 3000);
    expect(run.asked).toBe(3200);
    expect(Math.max(...sizes)).toBeLessThan(260);
  });

  it('graphics that wait for as long as it takes come to the end', async () => {
    const { run } = await play('line', Infinity);
    expect(run.end).toBe('top');
    expect(told(run)).toBe('Up to 10.0 s without trouble, the end of the test');
  });

  it('without WebGPU it says so', async () => {
    const s = store();
    let ended: Run | null = null;
    await new Waiting('long', s, (r) => (ended = r), async () => null).go(() => {});
    expect(told(ended!)).toBe('This browser has no WebGPU to test');
  });
});
