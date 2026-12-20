import { expect, test } from 'vitest';
import { releaseChecks } from './docs/release9';

test('published examples exercise the candidate through its public entry points', () => {
  const r = releaseChecks();
  expect(r.trial).toMatchObject({ status: 'held', stepLanded: true, assistJ: 0 });
  expect(r.arrivals).toBeGreaterThan(0);
  expect(r.chassis.z).toBeGreaterThan(0);
  expect(r.gate.color).toBe('Paint');
  expect(r.moon.y).toBeGreaterThan(0);
  expect(r.timing).toMatchObject({ hitches: 1, gpuP95: 9, cpuSamples: 3 });
  expect(r.receipt.limited).toBe(true);
  expect(r.receipt.x).toBeCloseTo(3.6);
});
