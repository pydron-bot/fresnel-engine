import { expect, test } from 'vitest';
import { FrameWindow } from '../src/experimental/frameWindow';
import { comparisonRecord, resultLabel } from '../examples/bay/comparison';
test('sliding 60-frame cost catches a burst across fixed window boundaries', () => {
  const window = new FrameWindow(120);
  const times = Array(120).fill(10);
  times.fill(60, 30, 90);
  for (const value of [0, NaN, Infinity, -2]) window.resolved(value);
  expect(window.report(times)).toMatchObject({
    gpuP95: null,
    gpuSamples: 0,
    cpuP95: null,
    hitches: 60,
    worstWindowFps: 1000 / 60,
  });
  window.resolved(14);
  for (let i = 0; i < 122; i++) window.submission(i < 120 ? 5 : 500);
  expect(window.report(times)).toMatchObject({ gpuP95: 14, gpuSamples: 1, cpuP95: 5, cpuSamples: 120 });
  expect(() => window.report([])).toThrow();
  times[33] = 0;
  expect(() => window.report(times)).toThrow();
  expect(() => new FrameWindow(Infinity)).toThrow();
});
test('wet and dry comparisons keep route, cost and missing timing distinct', () => {
  for (const mode of ['wet', 'dry'] as const) {
    const samples = Array(600).fill(16);
    const w = new FrameWindow();
    w.submission(7);
    const r = comparisonRecord('WebGL 2', 'phone', 500, 300, samples, mode, w.report(samples));
    expect(r.route).toBe(mode + '-v1');
    expect(resultLabel(r)).toContain('GPU N/A');
    expect(resultLabel(r)).toContain('CPU 7.0 ms');
  }
});
