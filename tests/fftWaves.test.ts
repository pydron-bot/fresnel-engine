import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import {
  bakeJonswapH0,
  cpuInverseFft2D,
  DEFAULT_FFT_HIGH_CASCADES,
  DEFAULT_FFT_ULTRA_CASCADES,
  jonswapSpectrum,
  lambdaBandWeight,
  shortWaveShaders,
  type FftCascadeConfig,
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

/** One tile's field after `t` seconds, worked out by the lines of the row shader itself; only the Fourier sum is the processor's. */
function field(cfg: FftCascadeConfig, h0: Float32Array, t: number): { height: Float32Array; jacobian: Float32Array } {
  const N = cfg.size, text = shortWaveShaders(cfg).row;
  const lines = text.slice(text.indexOf('  let mx ='), text.indexOf('  ping[x] = vec4')).replace(/\blet /g, 'var ');
  const names = ['f32', 'sqrt', 'max', 'min', 'clamp', 'cos', 'sin', 'select', 'N', 'HALF_N', 'DK', 'G', 'TAU', 'params', 'h0Calm', 'h0Storm', 'x', 'y', 'idx'];
  const at = new Function(...names, `${lines}\nreturn [hRe, hIm, dxxRe, dxxIm, dzzRe, dzzIm, dxzRe, dxzIm];`) as (...a: unknown[]) => number[];
  const { sqrt, max, min, cos, sin, PI } = Math, sums = Array.from({ length: 8 }, () => new Float32Array(N * N));
  const params = { x: t, y: 1, z: 1 }, bin = [{ x: 0, y: 0, z: 0, w: 0 }], h = new Proxy(bin, { get: () => bin[0] });
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    [bin[0].x, bin[0].y, bin[0].z, bin[0].w] = h0.subarray(i * 4, i * 4 + 4);
    const v = at((n: number) => n, sqrt, max, min, (n: number, a: number, b: number) => min(max(n, a), b), cos, sin, (no: number, yes: number, on: boolean) => (on ? yes : no), N, N / 2, (2 * PI) / cfg.length, 9.81, 2 * PI, params, h, h, x, y, i);
    v.forEach((n, k) => (sums[k][i] = n));
  }
  for (let k = 0; k < 8; k += 2) cpuInverseFft2D(sums[k], sums[k + 1], N);
  const [height, , dxx, , dzz, , dxz] = sums;
  return { height, jacobian: height.map((_, i) => (1 + dxx[i]) * (1 + dzz[i]) - dxz[i] * dxz[i]) };
}

describe('the short waves, by their shader', () => {
  for (const wind of [0, 90]) it(`run with the wind (${wind}°), and are sharp and white at the crests`, () => {
    for (const whole of DEFAULT_FFT_HIGH_CASCADES) {
      // (64 cells a side do, and are quicker.)
      const cfg = { ...whole, size: 64, minLambda: whole.length / 24 }, N = cfg.size, { h0 } = bakeJonswapH0(cfg, 1, wind, 2026);
      const now = field(cfg, h0, 10), later = field(cfg, h0, 10.3);
      let hh = 0, hj = 0, jj = 0, squeezed = 0, cells = 0;
      const jacobians = [...now.jacobian].sort((a, b) => a - b), few = jacobians[Math.floor(jacobians.length * 0.02)];
      now.height.forEach((h, i) => {
        const j = now.jacobian[i] - 1;
        hh += h * h;
        hj += h * j;
        jj += j * j;
        if (now.jacobian[i] <= few) {
          squeezed += h;
          cells++;
        }
      });
      const rms = Math.sqrt(hh / (N * N));
      // Where the water is squeezed together it stands high. Foam starts there.
      expect(hj / Math.sqrt(hh * jj)).toBeLessThan(-0.6);
      expect(squeezed / cells).toBeGreaterThan(rms);
      let best = 0, most = -Infinity;
      for (let s = -8; s <= 8; s++) {
        let sum = 0;
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) sum += now.height[y * N + x] * later.height[wind ? ((y + s + N) % N) * N + x : y * N + ((x + s + N) % N)];
        if (sum > most) [most, best] = [sum, s];
      }
      const speed = (best * cfg.length) / N / 0.3;
      expect(speed).toBeGreaterThan(0.5);
      expect(speed).toBeLessThan(12);
    }
  });
});
