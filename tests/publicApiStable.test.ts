import { describe, it, expect } from 'vitest';
import * as api from '../src/index';
import { len2, wrapAngle } from '../src/physics/arcadeVehicle';
import { screenHeading } from '../src/input/pointSteering';

describe('7.0 Split Step 1 — Public API stability (src/index.ts)', () => {
  // stepVehicle and createVehicleState moved to `fresnel-engine/vehicles` in 7.0 (tests/kitSubpaths.test.ts).
  it('preserves all refactored vehicle, input, optical, water, and benchmark exports', () => {
    const requiredExports = [
      'wrapVehicleAngle',
      'ActionInput',
      'VirtualController',
      'directionalControls',
      'pedalsAt',
      'screenHeading',
      'gpu',
    ] as const;
    for (const key of requiredExports) {
      expect(key in api, `Missing public export ${key}`).toBe(true);
    }
    // Verify gpu namespace still exposes moved water, optical, and benchmark exports
    expect(typeof api.gpu.metamaterialPaintColor).toBe('function');
    expect(typeof api.gpu.retroreflectEmissive).toBe('function');
    expect(typeof api.gpu.formatBenchReport).toBe('function');
    expect(typeof api.gpu.loadBaseline).toBe('function');
    expect(typeof api.gpu.saveBaseline).toBe('function');
    expect(typeof api.gpu.clearBaseline).toBe('function');
    expect(Array.isArray(api.gpu.BENCH_TARGETS)).toBe(true);

    // Re-exports from old paths remain intact
    expect(len2(3, 4)).toBe(5);
    expect(Math.abs(wrapAngle(Math.PI * 3) - Math.PI)).toBeLessThan(1e-9);
    expect(Math.abs(screenHeading(1, 0) - Math.PI / 2)).toBeLessThan(1e-9);
    expect(Math.abs(api.wrapVehicleAngle(Math.PI * 3) - Math.PI)).toBeLessThan(1e-9);
    expect(Math.abs(api.screenHeading(1, 0) - Math.PI / 2)).toBeLessThan(1e-9);
  });
});
