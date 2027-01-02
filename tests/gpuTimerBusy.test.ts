/** The card's time (`src/webgpu/core/timing.ts`): what it worked, not how long a frame took from the first pass to the last. */
import { describe, expect, it, vi } from 'vitest';
import type { WebGPURenderer } from 'three/webgpu';
// @ts-expect-error three has no types for its insides.
import WebGPUTimestampQueryPool from 'three/src/renderers/webgpu/utils/WebGPUTimestampQueryPool.js';
import Backend from 'three/src/renderers/common/Backend.js';
import { GpuTimer } from '../src/webgpu/core/timing';

vi.stubGlobal('GPUBufferUsage', { QUERY_RESOLVE: 512, COPY_SRC: 4, COPY_DST: 8, MAP_READ: 1 });
vi.stubGlobal('GPUMapMode', { READ: 1 });

/** three's own backend and pool on a card whose passes ran at these times (ms). */
function card(passes: [number, number][]) {
  const times = new BigUint64Array(passes.flatMap(([a, b]) => [BigInt(Math.round(a * 1000)) * 1000n, BigInt(Math.round(b * 1000)) * 1000n]));
  const buffer = () => ({ mapState: 'unmapped', mapAsync: async () => {}, getMappedRange: () => times.buffer, unmap() {}, destroy() {} });
  const device = {
    createQuerySet: () => ({ destroy() {} }), createBuffer: buffer, queue: { submit() {} },
    createCommandEncoder: () => ({ resolveQuerySet() {}, copyBufferToBuffer() {}, finish: () => ({}) }),
  };
  const pool = new WebGPUTimestampQueryPool(device as never);
  const backend = Object.create((Backend as unknown as { prototype: object }).prototype, {
    isWebGPUBackend: { value: true }, hasTimestamp: { value: true }, timestampQueryPool: { value: pool },
  });
  const timer = new GpuTimer({ backend, _initialized: true } as unknown as WebGPURenderer);
  return {
    timer,
    async frame() {
      timer.begin('frame');
      for (const _ of passes) pool.allocateQueries();
      timer.end();
      pool.resolveQueries();
      await new Promise((r) => setTimeout(r, 0));
      timer.poll();
      return timer.total;
    },
  };
}

describe("the card's time", () => {
  it('leaves out the time it waits between two passes', async () => {
    // 1.5 ms of work in a frame the processor spread over 400.
    expect(await card([[100, 100.5], [300, 300.25], [499.25, 500]]).frame()).toBeCloseTo(1.5, 6);
  });

  it('counts passes that run at the same time once', async () => {
    // A shadow map asked for after the pass that waits for it, and run before; then two side by side.
    expect(await card([[12, 15], [10, 12], [14, 18]]).frame()).toBeCloseTo(8, 6);
  });

  it("doesn't take a pass whose times were never written for one since the computer was started", async () => {
    expect(await card([[0, 500], [600, 601]]).frame()).toBeCloseTo(1, 6);
  });
});
