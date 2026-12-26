import { describe, expect, it } from 'vitest';
import { StormSea, DEFAULT_SEA_WAVES } from '../src/webgpu/water/stormSea';
import { FftWaveCascades, DEFAULT_FFT_HIGH_CASCADES } from '../src/webgpu/water/fftWaves';
import { evalFloaterSwellCPU } from '../src/webgpu/water/gpuFloaters';

describe('openWaterPro integration math', () => {
  it('agrees between StormSea.sample() and GPU swell vertex formula (reports cm diff)', () => {
    const sea = new StormSea({ windAngle: 32, waves: DEFAULT_SEA_WAVES, steepness: 0.72, level: 0 });
    const fft = new FftWaveCascades({ cascades: DEFAULT_FFT_HIGH_CASCADES, windAngle: 32, seed: 2026 });

    for (const state of [0.0, 0.45, 1.0]) {
      sea.state = state;
      let maxDiffCm = 0;
      for (let i = 0; i < 40; i++) {
        const x = -80 + i * 4.1;
        const z = -60 + ((i * 13) % 120);
        const t = 4.7;
        const sample = sea.sample(x, z, undefined, t);
        let gx = x, gz = z;
        for (let k = 0; k < 2; k++) {
          const ev = evalFloaterSwellCPU(gx, gz, t, state, DEFAULT_SEA_WAVES, 32, 0.72, 1, 0);
          gx = x - (ev.x - gx);
          gz = z - (ev.z - gz);
        }
        const gpuSwell = evalFloaterSwellCPU(gx, gz, t, state, DEFAULT_SEA_WAVES, 32, 0.72, 1, 0);
        const diffCm = Math.abs(gpuSwell.y - sample.height) * 100;
        if (diffCm > maxDiffCm) maxDiffCm = diffCm;
      }
      const fftRmsCm = fft.rmsHeightAt(state) * 100;
      // Report exact cm agreement in test output for Job 73 documentation.
      console.log(`[openWaterPro] state=${state.toFixed(2)} swell_max_diff=${maxDiffCm.toFixed(4)}cm fft_rms=${fftRmsCm.toFixed(2)}cm`);
      expect(maxDiffCm).toBeLessThan(state === 0 ? 0.8 : 2.5);
    }

    fft.dispose();
    sea.dispose();
  });
});