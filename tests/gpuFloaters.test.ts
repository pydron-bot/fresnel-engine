import { describe, expect, it } from 'vitest';
import { StormSea, DEFAULT_SEA_WAVES } from '../src/webgpu/water/stormSea';
import { evalFloaterSwellCPU } from '../src/webgpu/water/gpuFloaters';

describe('gpuFloaters', () => {
  it('agrees with StormSea.sample() swell height within 2.5 cm across calm and storm seas', () => {
    const sea = new StormSea({ windAngle: 30, waves: DEFAULT_SEA_WAVES, steepness: 0.72, level: 0 });
    for (const state of [0.0, 0.5, 1.0]) {
      sea.state = state;
      let maxCm = 0;
      for (let i = 0; i < 24; i++) {
        const x = -40 + i * 3.7;
        const z = -20 + (i % 7) * 8.1;
        const t = 3.2;
        const cpu = sea.sample(x, z, undefined, t);
        // Invert 2 Gerstner steps just like StormSea.sample to compare the exact evaluated swell displacement.
        let gx = x, gz = z;
        for (let k = 0; k < 2; k++) {
          const ev = evalFloaterSwellCPU(gx, gz, t, state, DEFAULT_SEA_WAVES, 30, 0.72, 1, 0);
          gx = x - (ev.x - gx);
          gz = z - (ev.z - gz);
        }
        const fl = evalFloaterSwellCPU(gx, gz, t, state, DEFAULT_SEA_WAVES, 30, 0.72, 1, 0);
        const diffCm = Math.abs(fl.y - cpu.height) * 100;
        if (diffCm > maxCm) maxCm = diffCm;
      }
      expect(maxCm).toBeLessThan(2.5);
    }
    sea.dispose();
  });

  it('produces unit-length wave normals tilted into slopes', () => {
    const n = evalFloaterSwellCPU(10, 15, 2.0, 0.85);
    expect(Math.hypot(n.nx, n.ny, n.nz)).toBeCloseTo(1, 5);
    expect(n.ny).toBeGreaterThan(0.25);
  });
});