import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  configureHdrCanvas,
  HDR_AREA_RECOVER_SECONDS,
  HDR_AREA_TARGET_MEAN,
  HDR_PEAK_DAY_DEFAULT,
  HDR_PEAK_NIGHT_DEFAULT,
  HDR_REDUCED_MOTION_PEAK,
  HDR_START_DEFAULT,
  HDR_TOP_DEFAULT,
  HdrAreaLimiter,
  hdrExpandCpu,
  hdrGainCpu,
  hdrPeakK,
  hdrPresetStrength,
  probeHdrSupport,
  resolveHdrPeak,
} from '../src/webgpu/post/hdrOutput';

describe('hdrOutput math and limits', () => {
  it('computes K = peak^(1/2.4) - 1 and returns 0 at or below 1', () => {
    expect(hdrPeakK(0.5)).toBe(0);
    expect(hdrPeakK(1)).toBe(0);
    expect(hdrPeakK(4.0)).toBeCloseTo(Math.pow(4.0, 1 / 2.4) - 1, 6);
    expect(hdrPeakK(2.5)).toBeCloseTo(Math.pow(2.5, 1 / 2.4) - 1, 6);
  });

  it('keeps HDR gain strictly zero up to start (1.25) and monotone up to top (10)', () => {
    expect(hdrGainCpu(0)).toBe(0);
    expect(hdrGainCpu(0.51)).toBe(0);
    expect(hdrGainCpu(1.0)).toBe(0);
    expect(hdrGainCpu(HDR_START_DEFAULT)).toBe(0);
    expect(hdrGainCpu(HDR_TOP_DEFAULT)).toBe(1);
    expect(hdrGainCpu(25)).toBe(1);

    let prev = 0;
    for (let x = 1.25; x <= 10.5; x += 0.25) {
      const g = hdrGainCpu(x);
      expect(g).toBeGreaterThanOrEqual(prev);
      expect(g).toBeLessThanOrEqual(1);
      prev = g;
    }

    // Matches the §4.2 table values (encoded-space sRGB-like lift, peak 4 day / 2.5 night).
    const liftLinear = (x: number, peak: number): number => {
      const sdrLinear = Math.min(1, x);
      const sdrEnc = sdrLinear <= 0.0031308 ? sdrLinear * 12.92 : 1.055 * Math.pow(sdrLinear, 1 / 2.4) - 0.055;
      const outEnc = hdrExpandCpu(sdrEnc, hdrGainCpu(x), hdrPeakK(peak));
      return outEnc <= 0.04045 ? outEnc / 12.92 : Math.pow((outEnc + 0.055) / 1.055, 2.4);
    };
    expect(liftLinear(8, 4)).toBeCloseTo(3.56, 1);
    expect(liftLinear(2.8, 2.5)).toBeCloseTo(1.49, 1);
    expect(liftLinear(9.4, 2.5)).toBeCloseTo(2.45, 1);
  });

  it('expands to exact SDR when gain === 0 or K === 0', () => {
    for (const sdr of [0, 0.1, 0.5, 0.95, 1.0]) {
      expect(hdrExpandCpu(sdr, 0, hdrPeakK(4))).toBe(sdr);
      expect(hdrExpandCpu(sdr, 0.7, 0)).toBe(sdr);
    }
    const sdr = 1.0;
    const out = hdrExpandCpu(sdr, 1.0, hdrPeakK(4.0));
    expect(out).toBeCloseTo(1.055 * Math.pow(4.0, 1 / 2.4) - 0.055, 6);
  });

  it('resolves peak across day/night, preset strength, and reduced motion', () => {
    expect(hdrPresetStrength('off')).toBe(0);
    expect(hdrPresetStrength('soft')).toBe(0.5);
    expect(hdrPresetStrength('full')).toBe(1);
    expect(resolveHdrPeak(0, 0, false)).toBe(1);
    expect(resolveHdrPeak(1, 0, false)).toBeCloseTo(HDR_PEAK_DAY_DEFAULT, 6);
    expect(resolveHdrPeak(1, 1, false)).toBeCloseTo(HDR_PEAK_NIGHT_DEFAULT, 6);
    expect(resolveHdrPeak(0.5, 0, false)).toBeCloseTo(2.5, 6);
    expect(resolveHdrPeak(0.5, 1, false)).toBeCloseTo(1.75, 6);
    expect(resolveHdrPeak(1, 0, true)).toBeCloseTo(HDR_REDUCED_MOTION_PEAK, 6);
    expect(resolveHdrPeak(1, 1, true)).toBeCloseTo(HDR_REDUCED_MOTION_PEAK, 6);
  });

  it('drops immediately on full-screen flash and recovers smoothly over 0.5 s', () => {
    const limiter = new HdrAreaLimiter(HDR_AREA_TARGET_MEAN, HDR_AREA_RECOVER_SECONDS);
    expect(limiter.step(0.02, 0.016)).toBe(1);
    // Sudden flash covering meanGain = 0.40 drops to 0.08 / 0.40 = 0.20 in the SAME frame.
    expect(limiter.step(0.4, 0.016)).toBeCloseTo(0.2, 6);
    // After clearing, recovery climbs smoothly instead of jumping straight back to 1.
    const after100ms = limiter.step(0.01, 0.1);
    expect(after100ms).toBeGreaterThan(0.2);
    expect(after100ms).toBeLessThan(0.5);
    let s = after100ms;
    for (let i = 0; i < 100; i++) s = limiter.step(0.01, 0.05);
    expect(s).toBeCloseTo(1.0, 3);
    limiter.reset();
    expect(limiter.scale).toBe(1.0);
  });
});

describe('hdrOutput canvas configuration & capability probe', () => {
  function mockRenderer(opts: { webgpu: boolean; acceptExtended?: boolean; initialFormat?: string }) {
    let cfg: { format: string; toneMapping: { mode: string }; usage: number; alphaMode: string } = {
      format: opts.initialFormat ?? 'bgra8unorm',
      toneMapping: { mode: 'standard' },
      usage: 17,
      alphaMode: 'opaque',
    };
    const configure = vi.fn((next: typeof cfg) => {
      if (opts.acceptExtended === false && next.toneMapping?.mode === 'extended') {
        throw new Error('extended unsupported');
      }
      cfg = { ...next, toneMapping: { mode: next.toneMapping?.mode ?? 'standard' } };
    });
    const renderer = {
      backend: {
        isWebGPUBackend: opts.webgpu,
        device: {},
        parameters: { outputType: undefined as number | undefined, alpha: false },
        context: {
          getConfiguration: () => cfg,
          configure,
        },
      },
    } as unknown as THREE.WebGPURenderer;
    return { renderer, configure, getCfg: () => cfg };
  }

  it('switches canvas format and toneMapping mode atomically and restores SDR', () => {
    const { renderer, getCfg } = mockRenderer({ webgpu: true, acceptExtended: true });
    expect(configureHdrCanvas(renderer, true)).toBe(true);
    expect(getCfg().format).toBe('rgba16float');
    expect(getCfg().toneMapping.mode).toBe('extended');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((renderer as any).backend.parameters.outputType).toBe(THREE.HalfFloatType);

    expect(configureHdrCanvas(renderer, false)).toBe(false);
    expect(getCfg().format).toBe('bgra8unorm');
    expect(getCfg().toneMapping.mode).toBe('standard');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((renderer as any).backend.parameters.outputType).toBeUndefined();
  });

  it('reports probeHdrSupport accurately across WebGL, SDR display, unsupported extended, OK, and force', () => {
    const origWindow = globalThis.window;
    try {
      const gl = mockRenderer({ webgpu: false });
      expect(probeHdrSupport(gl.renderer).reason).toBe('not-webgpu');
      expect(probeHdrSupport(gl.renderer, { force: true }).possible).toBe(true);

      const sdr = mockRenderer({ webgpu: true });
      vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
      expect(probeHdrSupport(sdr.renderer).reason).toBe('sdr-display');

      const bad = mockRenderer({ webgpu: true, acceptExtended: false });
      vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
      expect(probeHdrSupport(bad.renderer).reason).toBe('extended-unsupported');

      const ok = mockRenderer({ webgpu: true, acceptExtended: true });
      const res = probeHdrSupport(ok.renderer);
      expect(res).toEqual({ possible: true, dynamicRangeHigh: true, extendedCanvas: true, reason: 'ok' });
      // Must leave canvas in standard SDR until user turns HDR on.
      expect(ok.getCfg().format).toBe('bgra8unorm');
      expect(ok.getCfg().toneMapping.mode).toBe('standard');
    } finally {
      if (origWindow === undefined) vi.unstubAllGlobals();
      else vi.stubGlobal('window', origWindow);
    }
  });
});
