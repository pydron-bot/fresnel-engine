import { expect, test } from 'vitest';
import { comparisonRecord, sampleCount } from '../examples/bay/comparison';
test('the route comparison retains stalls and rejects partial or invalid captures', () => {
  const samples = Array<number>(sampleCount).fill(16);
  samples[14] = 1016;
  const report = comparisonRecord('WebGPU', 'high', 960, 540, samples);
  expect(report.maxMs).toBe(1016);
  expect(report.over33).toBe(1);
  expect(report.p95).toBe(16);
  expect(report.avgFps).toBeCloseTo(600000 / 10600);
  expect(() => comparisonRecord('WebGPU', 'high', 960, 540, [1])).toThrow();
  samples[4] = NaN;
  expect(() => comparisonRecord('WebGPU', 'high', 960, 540, samples)).toThrow();
});
