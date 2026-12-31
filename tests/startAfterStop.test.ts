import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LAST_RECOVERY_KEY,
  RECOVERY_WINDOW,
  RendererRecovery,
  hasRecentRecovery,
  type RecoveryStores,
} from '../src/core/rendererRecovery';
import { startReport } from '../examples/curbside-city/bootTimings';

const createdParams: Record<string, unknown>[] = [];

vi.mock('three/webgpu', () => ({
  WebGPURenderer: class MockWebGPURenderer {
    domElement = { addEventListener: vi.fn() };
    backend: { isWebGPUBackend: boolean; device?: { limits: Record<string, number>; lost?: Promise<never> }; gl?: { getParameter: () => number; MAX_TEXTURE_IMAGE_UNITS: number } };
    constructor(params: Record<string, unknown>) {
      createdParams.push(params);
      const isGpu = !params.forceWebGL && typeof navigator !== 'undefined' && 'gpu' in navigator;
      this.backend = isGpu
        ? { isWebGPUBackend: true, device: { limits: { maxSampledTexturesPerShaderStage: 32, maxSamplersPerShaderStage: 16 } } }
        : { isWebGPUBackend: false, gl: { MAX_TEXTURE_IMAGE_UNITS: 1, getParameter: () => 16 } };
    }
    async init() {}
    async dispose() {}
  },
}));
vi.mock('../src/core/lightingHealth', () => ({ watchPageHidden: vi.fn() }));
vi.mock('../src/webgpu/core/attributeUploads', () => ({ installAttributeUploadSkip: vi.fn() }));
vi.mock('../src/webgpu/core/dfgGuard', () => ({ installDfgGuard: vi.fn(), watchDfgTable: vi.fn() }));
vi.mock('../src/webgpu/core/flatSwizzles', () => ({ installFlatSwizzles: vi.fn() }));
vi.mock('../src/webgpu/core/uniformUploads', () => ({ installUniformUploadMerge: vi.fn() }));
vi.mock('../src/webgpu/core/quietFrames', () => ({ installQuietFrames: vi.fn() }));
vi.mock('../src/webgpu/core/gpuLeaks', () => ({ installGpuLeakWorkarounds: vi.fn() }));
vi.mock('../src/webgpu/core/timing', () => ({ guardTimerQueries: vi.fn() }));

import { ADAPTER_MAX_WAIT_MS, ADAPTER_RETRY_MS, createGpuRenderer } from '../src/webgpu/core/renderer';

const memStore = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
};

function recoveredStores(key = 'curbside.gpuRecovered', at = Date.now()): RecoveryStores {
  const stores: RecoveryStores = { session: memStore(), local: memStore() };
  const r = new RendererRecovery({
    key,
    stores,
    now: () => at,
    stop() {},
    keep() {},
    cover() {},
    restore() {},
    giveUp() {},
  });
  r.lost('device lost');
  return stores;
}

afterEach(() => {
  createdParams.length = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('start after a stop (Job 328)', () => {
  it('records LAST_RECOVERY_KEY on restore and expires after RECOVERY_WINDOW', () => {
    const t0 = 1_000_000;
    const stores = recoveredStores('game.key', t0);
    expect(stores.session?.getItem(LAST_RECOVERY_KEY)).toBe(String(t0));
    expect(hasRecentRecovery(stores, undefined, RECOVERY_WINDOW, t0 + 1000)).toBe(true);
    expect(hasRecentRecovery(stores, 'game.key', RECOVERY_WINDOW, t0 + RECOVERY_WINDOW - 1)).toBe(true);
    expect(hasRecentRecovery(stores, undefined, RECOVERY_WINDOW, t0 + RECOVERY_WINDOW)).toBe(false);
    expect(hasRecentRecovery({ session: memStore(), local: memStore() }, 'game.key', RECOVERY_WINDOW, t0)).toBe(false);
  });

  it('after a loss: null twice then an adapter waits 2 x 500 ms and starts WebGPU', async () => {
    vi.useFakeTimers();
    const adapter = { limits: { maxSampledTexturesPerShaderStage: 48, maxSamplersPerShaderStage: 16 } };
    const requestAdapter = vi.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(adapter);
    vi.stubGlobal('navigator', { gpu: { requestAdapter } });

    const stores = recoveredStores('curbside.gpuRecovered', Date.now());
    const start = Date.now();
    const p = createGpuRenderer({ recoveryKey: 'curbside.gpuRecovered', recoveryStores: stores });
    await vi.advanceTimersByTimeAsync(ADAPTER_RETRY_MS * 2);
    const info = await p;

    expect(Date.now() - start).toBe(1000);
    expect(requestAdapter).toHaveBeenCalledTimes(3);
    expect(info.isWebGPU).toBe(true);
    expect(info.fellBack).toBe(false);
    expect(info.requiredLimits).toEqual({ maxSampledTexturesPerShaderStage: 32 });
    expect(info.backendWhy).toContain('after a stop');
    expect(info.backendWhy).toContain('refused 2 times');
    expect(createdParams).toHaveLength(1);
    expect(createdParams[0].forceWebGL).toBe(false);
  });

  it('after a loss: always null retries up to 5 s then falls back to WebGL 2 with plain report', async () => {
    vi.useFakeTimers();
    const requestAdapter = vi.fn().mockResolvedValue(null);
    vi.stubGlobal('navigator', { gpu: { requestAdapter } });

    const stores = recoveredStores('curbside.gpuRecovered', Date.now());
    const start = Date.now();
    const p = createGpuRenderer({ recoveryKey: 'curbside.gpuRecovered', recoveryStores: stores });
    await vi.advanceTimersByTimeAsync(ADAPTER_MAX_WAIT_MS);
    const info = await p;

    expect(Date.now() - start).toBe(ADAPTER_MAX_WAIT_MS);
    expect(requestAdapter).toHaveBeenCalledTimes(1 + ADAPTER_MAX_WAIT_MS / ADAPTER_RETRY_MS);
    expect(info.isWebGPU).toBe(false);
    expect(info.fellBack).toBe(true);
    expect(info.backendWhy).toBe('WebGPU asked for after a stop, refused 11 times, WebGL 2 used.');
    expect(createdParams).toHaveLength(1);
    expect(createdParams[0].forceWebGL).toBe(true);

    const line = startReport({
      curbsideBootTimings: [{
        map: 'city',
        how: 'first',
        total: 12000,
        steps: [],
        notes: { backendWhy: info.backendWhy },
      }],
    });
    expect(line).toContain('WebGPU asked for after a stop, refused 11 times, WebGL 2 used.');
  });

  it('no navigator.gpu at all falls back immediately with zero wait even after a loss', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', {});
    const stores = recoveredStores('curbside.gpuRecovered', Date.now());
    const start = Date.now();
    const info = await createGpuRenderer({ recoveryKey: 'curbside.gpuRecovered', recoveryStores: stores });

    expect(Date.now() - start).toBe(0);
    expect(info.isWebGPU).toBe(false);
    expect(info.fellBack).toBe(false);
    expect(info.backendWhy).toBe('This browser has no WebGPU, so WebGPURenderer fell back to its WebGL 2 backend.');
  });

  it('ordinary first start with null does not wait or retry', async () => {
    vi.useFakeTimers();
    const requestAdapter = vi.fn().mockResolvedValue(null);
    vi.stubGlobal('navigator', { gpu: { requestAdapter } });

    const start = Date.now();
    const info = await createGpuRenderer({
      recoveryKey: 'curbside.gpuRecovered',
      recoveryStores: { session: memStore(), local: memStore() },
    });

    expect(Date.now() - start).toBe(0);
    expect(requestAdapter).toHaveBeenCalledTimes(1);
    expect(info.isWebGPU).toBe(false);
    expect(info.fellBack).toBe(true);
    expect(info.backendWhy).toBe(
      'This browser has WebGPU but it did not start (no usable adapter), so WebGPURenderer fell back to its WebGL 2 backend.',
    );
  });
});
