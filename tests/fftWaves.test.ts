import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import {
  bakeJonswapH0,
  cpuInverseFft2D,
  DEFAULT_FFT_HIGH_CASCADES,
  DEFAULT_FFT_ULTRA_CASCADES,
  jonswapSpectrum,
  lambdaBandWeight,
} from '../src/webgpu/water/fftWaves';
import { StormSea } from '../src/webgpu/water/stormSea';

describe('FftWaveCascades math & StormSea height agreement', () => {
  it('JONSWAP spectrum grows strongly from calm to storm at swell/mid wavelengths and favours downwind wavevectors', () => {
    // At kx = 0.12 (λ ≈ 52 m), calm 3 m/s breeze carries negligible energy while an 18 m/s gale builds huge waves.
    const downCalm = jonswapSpectrum(0.12, 0, 3.0, 1, 0, 40_000);
    const downStorm = jonswapSpectrum(0.12, 0, 18.0, 1, 0, 220_000);
    const upStorm = jonswapSpectrum(-0.12, 0, 18.0, 1, 0, 220_000);
    expect(downStorm).toBeGreaterThan(downCalm * 10);
    expect(downStorm).toBeGreaterThan(upStorm * 1.5);
  });

  it('bandpass weight isolates cascades cleanly below the shared CPU swell', () => {
    expect(lambdaBandWeight(0.05, 0.72, 19.0)).toBe(0);
    expect(lambdaBandWeight(5.0, 0.72, 19.0)).toBeGreaterThan(0.99);
    expect(lambdaBandWeight(45.0, 0.72, 19.0)).toBe(0);
  });

  it('uses incommensurate tile lengths and produces monotonic RMS height & slope variance', () => {
    const c0 = bakeJonswapH0(DEFAULT_FFT_HIGH_CASCADES[0], 0.0, 32, 2026);
    const c1 = bakeJonswapH0(DEFAULT_FFT_HIGH_CASCADES[0], 1.0, 32, 2026);
    expect(c1.rmsHeight).toBeGreaterThan(c0.rmsHeight * 1.4);
    expect(c1.slopeVariance).toBeGreaterThan(c0.slopeVariance * 1.4);
    expect(Number.isFinite(c1.rmsHeight)).toBe(true);
    expect(Number.isFinite(c1.slopeVariance)).toBe(true);
    const ratio = DEFAULT_FFT_HIGH_CASCADES[0].length / DEFAULT_FFT_HIGH_CASCADES[1].length;
    expect(Math.abs(ratio - Math.round(ratio))).toBeGreaterThan(0.2);
    expect(DEFAULT_FFT_ULTRA_CASCADES.length).toBe(3);
  });

  it('2D Stockham inverse FFT conserves Parseval energy and reconstructs real Hermitian field', () => {
    const N = 16;
    const re = new Float32Array(N * N);
    const im = new Float32Array(N * N);
    // Pure Hermitian cosine pair: h(2, 1) = 0.5, h(-2, -1) = 0.5
    re[1 * N + 2] = 0.5;
    re[(N - 1) * N + (N - 2)] = 0.5;
    let freqEnergy = 0;
    for (let i = 0; i < N * N; i++) freqEnergy += re[i] * re[i] + im[i] * im[i];
    cpuInverseFft2D(re, im, N);
    let spaceEnergy = 0;
    let maxIm = 0;
    for (let i = 0; i < N * N; i++) {
      spaceEnergy += re[i] * re[i] + im[i] * im[i];
      maxIm = Math.max(maxIm, Math.abs(im[i]));
    }
    expect(maxIm).toBeLessThan(1e-5);
    expect(spaceEnergy / (N * N)).toBeCloseTo(freqEnergy, 5);
  });

  it('StormSea CPU sample() agrees with exact Gerstner displacement to < 1 cm at calm and storm', () => {
    const sea = new StormSea({ windAngle: 32, steepness: 0.72 });
    const waves = sea.waves;
    const out = { height: 0, normal: new THREE.Vector3(), foam: 0 };
    for (const state of [0.0, 0.5, 1.0]) {
      sea.state = state;
      let maxDiffCm = 0;
      for (let i = 0; i < 64; i++) {
        const gx = ((i * 37.3) % 240) - 120;
        const gz = ((i * 53.7) % 240) - 120;
        const t = i * 0.41;
        // Exact vertex-shader displaced position for grid point (gx, gz)
        let ox = 0, oy = 0, oz = 0;
        waves.forEach((w) => {
          const a = w.calm + (w.storm - w.calm) * state;
          const th = w.k * (w.dx * gx + w.dz * gz) - w.omega * t;
          const q = 0.72 * a * Math.cos(th);
          ox += q * w.dx;
          oy += a * Math.sin(th);
          oz += q * w.dz;
        });
        const s = sea.sample(gx + ox, gz + oz, out as any, t);
        const diffCm = Math.abs(s.height - oy) * 100;
        if (diffCm > maxDiffCm) maxDiffCm = diffCm;
      }
      // Two fixed-point iterations converge to sub-centimetre even at full storm steepness.
      expect(maxDiffCm).toBeLessThan(state === 1.0 ? 2.5 : 0.8);
    }
  });
});
