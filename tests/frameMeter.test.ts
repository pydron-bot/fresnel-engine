import { describe, expect, it, vi } from 'vitest';
import type { WebGPURenderer } from 'three/webgpu';
import { FrameMeter } from '../src/experimental/frameMeter';
import { GpuTimer } from '../src/webgpu/core/timing';

describe('frame meter', () => {
  it('pairs frame intervals and CPU work and only averages completed GPU samples', () => {
    const meter = new FrameMeter();
    meter.recordGpu(100);
    expect(meter.record(0, 3)).toBe(false);
    meter.recordGpu(4);
    meter.recordGpu(0);
    meter.recordGpu(NaN);
    expect(meter.record(100, 107)).toBe(false);
    meter.recordGpu(6);
    expect(meter.record(500, 511)).toBe(true);
    expect(meter.reading).toEqual({ fps: 4, cpuMs: 5, gpuMs: 5 });
    expect(meter.record(1000, 1003)).toBe(true);
    expect(meter.reading).toEqual({ fps: 2, cpuMs: 11, gpuMs: null });
    meter.reset();
    expect(meter.reading).toBeNull();
    expect(meter.record(20000, 20008)).toBe(false);
    expect(meter.record(20500, 20502)).toBe(true);
    expect(meter.reading).toEqual({ fps: 2, cpuMs: 8, gpuMs: null });
  });
  it('discards invalid or reversed windows', () => {
    const meter = new FrameMeter();
    meter.record(60, 63);
    meter.record(50, 54);
    meter.record(70, 65);
    meter.record(NaN, 0);
    expect(meter.record(1000, 1009)).toBe(false);
    expect(meter.reading).toBeNull();
  });
  it('avoids unsupported timestamps even when explicitly enabled', () => {
    const resolveTimestampsAsync = vi.fn();
    const timer = new GpuTimer({
      backend: { trackTimestamp: false, isWebGPUBackend: true },
      resolveTimestampsAsync,
    } as unknown as WebGPURenderer);
    timer.setEnabled(true);
    timer.poll();
    expect(timer.enabled).toBe(false);
    expect(resolveTimestampsAsync).not.toHaveBeenCalled();
  });
  it('ignores pending samples across off/on and emits raw values independent of smoothing', async () => {
    const backend = { trackTimestamp: true, disjoint: {} };
    const resolveTimestampsAsync = vi
      .fn()
      .mockResolvedValueOnce(100)
      .mockResolvedValueOnce(8)
      .mockResolvedValueOnce(3);
    const timer = new GpuTimer({ backend, resolveTimestampsAsync } as unknown as WebGPURenderer);
    const readings: number[] = [];
    timer.onSample = (ms) => readings.push(ms);
    timer.poll();
    timer.setEnabled(false);
    timer.poll();
    expect(backend.trackTimestamp).toBe(false);
    timer.setEnabled(true);
    await Promise.resolve();
    expect(timer.total).toBe(0);
    timer.poll();
    await Promise.resolve();
    timer.poll();
    await Promise.resolve();
    expect(readings).toEqual([8, 3]);
    expect(timer.total).toBeCloseTo(7.5);
  });
});
