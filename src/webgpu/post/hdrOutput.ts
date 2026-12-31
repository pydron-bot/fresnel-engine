/**
 * HDR on screen (`docs/roadmap/hdr-on-screen.md`, Job 272):
 *
 * Keeps the SDR picture byte-for-byte unchanged in RGB and carries "how much brighter than white"
 * in the alpha channel through every 8-bit copy, FXAA, SMAA, and RCAS pass. Only the final output
 * pass multiplies (`sdr + (sdr + 0.055) * a * K`), where `K = peak^(1/2.4) - 1`.
 *
 * When `a === 0` (everything up to 1.25× exposure-adjusted white) or `K === 0` (HDR Off), the output
 * equals the SDR picture identically.
 */
import * as THREE from 'three/webgpu';
import { clamp, float, Fn, log2, max, mix, select, screenUV, uniform, vec3, vec4 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export const HDR_START_DEFAULT = 1.25;
export const HDR_TOP_DEFAULT = 10.0;
export const HDR_PEAK_DAY_DEFAULT = 4.0;
export const HDR_PEAK_NIGHT_DEFAULT = 2.5;
export const HDR_REDUCED_MOTION_PEAK = 1.5;
export const HDR_AREA_TARGET_MEAN = 0.08;
export const HDR_AREA_RECOVER_SECONDS = 0.5;

export type HdrStrengthPreset = 'off' | 'soft' | 'full';

export interface HdrPeakRange {
  day: number;
  night: number;
}

export interface HdrState {
  possible: boolean;
  on: boolean;
  strength: number;
  peak: number;
  reason?: string;
}

export interface PostHdrOptions {
  /** Linear exposure scalar/node WITHOUT flash/lightning boosts (so flashes cannot push walls above white). */
  exposureNoFlash: N;
  /** Output multiplier uniform `K = peak^(1/2.4) - 1` (scaled by strength, day/night, reduced motion, area limiter). */
  uK: ReturnType<typeof uniform<'float'>>;
  /** Start of HDR headroom in multiples of exposure-adjusted linear white (default `1.25`). */
  start?: number;
  /** Top of log headroom curve (default `10.0`). */
  top?: number;
  /** Optional exposure heatmap view (`?hdrview=1`): paints pixels above 1.0 teal/green/yellow/red. */
  view?: boolean;
  /** Optional split-wipe uniform (`1` = left half SDR, right half HDR; `?hdrsplit=1`). */
  uSplit?: ReturnType<typeof uniform<'float'>>;
  /** Split position in `[0, 1]` screen UV X (default `0.5`). */
  uSplitX?: ReturnType<typeof uniform<'float'>>;
}

export interface HdrPipelineOptions {
  /** Linear exposure node/number WITHOUT transient flashes/lightning (or `() => number`). */
  exposure?: N | (() => number);
  /** Peak multiples of white by day and night (default `{ day: 4.0, night: 2.5 }`). */
  peak?: HdrPeakRange;
  /** Start of HDR headroom (default `1.25`). */
  start?: number;
  /** Top of HDR headroom (default `10.0`). */
  top?: number;
  /** Force capability probe true for headless readback tests (`?hdr=force`). */
  force?: boolean;
  /** Diagnostic exposure heatmap view (`?hdrview=1`). */
  view?: boolean;
  /** Split-wipe compare (`?hdrsplit=1`: left SDR, right HDR). */
  split?: boolean;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** Convert peak white multiple (e.g. `4.0` day, `2.5` night) to encoded-space gain factor `K = peak^(1/2.4) - 1`. */
export function hdrPeakK(peak: number): number {
  if (!(peak > 1)) return 0;
  return Math.pow(peak, 1 / 2.4) - 1;
}

/** Pure CPU twin of `hdrGainNode`: log2 gain in `[0, 1]` starting at `start` (default 1.25) and reaching 1 at `top` (10). */
export function hdrGainCpu(xAfterExposure: number, start = HDR_START_DEFAULT, top = HDR_TOP_DEFAULT): number {
  if (!(xAfterExposure > start) || !(top > start)) return 0;
  return clamp01(Math.log2(xAfterExposure / start) / Math.log2(top / start));
}

/** Pure CPU twin of `hdrExpandNode`: `sdr + (sdr + 0.055) * a * K` (exact SDR when `a === 0` or `K === 0`). */
export function hdrExpandCpu(sdrEncoded: number, gain: number, k: number): number {
  if (gain <= 0 || k <= 0) return sdrEncoded;
  return sdrEncoded + (sdrEncoded + 0.055) * gain * k;
}

/** Resolve target peak multiple from preset/strength, night blend `[0..1]`, and reduced-motion flag. */
export function resolveHdrPeak(
  strength: number,
  night = 0,
  reducedMotion = false,
  range: HdrPeakRange = { day: HDR_PEAK_DAY_DEFAULT, night: HDR_PEAK_NIGHT_DEFAULT },
): number {
  const s = clamp01(strength);
  if (s <= 0) return 1;
  const n = clamp01(night);
  const fullPeak = range.day + (range.night - range.day) * n;
  const capped = reducedMotion ? Math.min(fullPeak, HDR_REDUCED_MOTION_PEAK) : fullPeak;
  return 1 + (capped - 1) * s;
}

/** Map UI preset label (`off` | `soft` | `full`) to normalized strength. */
export function hdrPresetStrength(preset: HdrStrengthPreset): number {
  if (preset === 'full') return 1.0;
  if (preset === 'soft') return 0.5;
  return 0.0;
}

/**
 * TSL log HDR gain node in `[0, 1]`, computed BEFORE `renderOutput` so alpha premultiplication never alters RGB.
 */
export function hdrGainNode(
  linearRgb: N,
  exposureNoFlash: N,
  start = HDR_START_DEFAULT,
  top = HDR_TOP_DEFAULT,
): N {
  const invSpan = 1 / Math.log2(Math.max(top / start, 1.001));
  return Fn(() => {
    const m = max(linearRgb.r, max(linearRgb.g, linearRgb.b)).mul(exposureNoFlash);
    return clamp(log2(max(m, float(1e-6)).div(float(start))).mul(float(invSpan)), 0.0, 1.0);
  })();
}

/**
 * Final encoded-space HDR expansion pass (`sdr + (sdr + 0.055) * a * K`), outputting `alpha = 1`.
 * Optional split wipe keeps left half strictly SDR for live HDR screen judging (`?hdrsplit=1`).
 */
export function hdrExpandNode(
  sdrRgb: N,
  gainAlpha: N,
  uK: N,
  uSplit?: N,
  uSplitX?: N,
): N {
  return Fn(() => {
    const a = clamp(gainAlpha, 0.0, 1.0);
    const kNow = uSplit && uSplitX ? select(screenUV.x.lessThan(uSplitX), float(0.0), uK) : uK;
    const out = sdrRgb.add(sdrRgb.add(float(0.055)).mul(a.mul(kNow)));
    return vec4(out, 1.0);
  })();
}

/**
 * Diagnostic exposure heatmap (`?hdrview=1`) for finding white walls and glints without an HDR display:
 * - `x <= 1.0`: muted grayscale SDR
 * - `1.0 < x <= 1.25`: teal (above SDR white, below HDR start)
 * - `1.25 < x <= 2.5`: green (gentle HDR headroom)
 * - `2.5 < x <= 4.0`: yellow (bright lights)
 * - `x > 4.0`: red (sun / siren / intense peak)
 */
export function hdrExposureViewNode(linearRgb: N, exposureNoFlash: N): N {
  return Fn(() => {
    const x: N = max(float(linearRgb.r), max(float(linearRgb.g), float(linearRgb.b))).mul(float(exposureNoFlash));
    const luma: N = clamp(x.div(1.0).pow(1 / 2.2).mul(0.55), 0.0, 0.65);
    let col: N = vec3(luma);
    col = select(x.greaterThan(1.0), mix(vec3(0.0, 0.72, 0.78), vec3(0.0, 0.9, 0.75), clamp(x.sub(1.0).div(0.25), 0, 1)), col);
    col = select(x.greaterThan(1.25), vec3(0.18, 0.92, 0.25), col);
    col = select(x.greaterThan(2.5), vec3(0.98, 0.85, 0.12), col);
    col = select(x.greaterThan(4.0), vec3(1.0, 0.16, 0.14), col);
    return vec4(col, 1.0);
  })();
}

/**
 * Flash-safety area limiter (`docs/roadmap/hdr-on-screen.md` §4.4):
 * drops gain scale IMMEDIATELY when mean HDR area exceeds `targetMean` (default `0.08`, i.e. 8% of screen),
 * and recovers smoothly over `recoverSeconds` (default `0.5 s`).
 */
export class HdrAreaLimiter {
  scale = 1.0;

  constructor(
    readonly targetMean = HDR_AREA_TARGET_MEAN,
    readonly recoverSeconds = HDR_AREA_RECOVER_SECONDS,
  ) {}

  step(meanGain: number, dtSeconds: number): number {
    const safeMean = Math.max(0, Number.isFinite(meanGain) ? meanGain : 0);
    const want = safeMean > this.targetMean ? Math.min(1, this.targetMean / safeMean) : 1.0;
    if (want <= this.scale) {
      // Drop immediately on the same frame to avoid flash spikes.
      this.scale = want;
    } else {
      const rate = Math.max(0, dtSeconds) / Math.max(0.05, this.recoverSeconds);
      this.scale = Math.min(want, this.scale + (1 - this.scale) * Math.min(1, rate));
    }
    return this.scale;
  }

  reset(): void {
    this.scale = 1.0;
  }
}

const sdrCanvasFormats = new WeakMap<object, string>();

/**
 * Isolated helper for Three.js WebGPU canvas extended-tone-mapping configuration (keep in ONE file per §6).
 * Switches both `toneMapping.mode` (`'extended'` / `'standard'`) and canvas `format` (`'rgba16float'` / preferred).
 * Returns true when enabling succeeded and the WebGPU canvas reports `rgba16float` + `'extended'`.
 */
export function configureHdrCanvas(renderer: THREE.WebGPURenderer, enabled: boolean): boolean {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const backend = (renderer as any)?.backend;
  const ctx = backend?.context as
    | {
        configure?: (cfg: Record<string, unknown>) => void;
        getConfiguration?: () => { format?: string; toneMapping?: { mode?: string }; [k: string]: unknown } | null;
      }
    | undefined;
  const device = backend?.device as unknown;
  const params = backend?.parameters as { outputType?: number; alpha?: boolean } | undefined;
  if (!ctx?.getConfiguration || !ctx?.configure) return false;
  try {
    const cur = ctx.getConfiguration();
    const gpu = typeof navigator !== 'undefined'
      ? (navigator as unknown as { gpu?: { getPreferredCanvasFormat?: () => string } }).gpu
      : undefined;
    if (cur?.format && cur.format !== 'rgba16float' && !sdrCanvasFormats.has(renderer)) {
      sdrCanvasFormats.set(renderer, cur.format);
    }
    const preferred =
      typeof gpu?.getPreferredCanvasFormat === 'function'
        ? gpu.getPreferredCanvasFormat()
        : sdrCanvasFormats.get(renderer) ?? (cur?.format && cur.format !== 'rgba16float' ? cur.format : 'bgra8unorm');
    const wantFormat = enabled ? 'rgba16float' : preferred;
    const wantMode = enabled ? 'extended' : 'standard';
    if (cur && cur.format === wantFormat && cur.toneMapping?.mode === wantMode) {
      if (params) params.outputType = enabled ? THREE.HalfFloatType : undefined;
      return enabled;
    }
    if (params) params.outputType = enabled ? THREE.HalfFloatType : undefined;
    const baseCfg = cur
      ? { ...cur }
      : {
          device,
          usage:
            typeof (globalThis as { GPUTextureUsage?: { RENDER_ATTACHMENT: number; COPY_SRC: number } }).GPUTextureUsage !== 'undefined'
              ? (globalThis as unknown as { GPUTextureUsage: { RENDER_ATTACHMENT: number; COPY_SRC: number } }).GPUTextureUsage.RENDER_ATTACHMENT |
                (globalThis as unknown as { GPUTextureUsage: { RENDER_ATTACHMENT: number; COPY_SRC: number } }).GPUTextureUsage.COPY_SRC
              : 16 | 1,
          alphaMode: params?.alpha ? 'premultiplied' : 'opaque',
        };
    ctx.configure({
      ...baseCfg,
      ...(device ? { device } : {}),
      format: wantFormat,
      toneMapping: { mode: wantMode },
    });
    const after = ctx.getConfiguration();
    return enabled && after?.format === 'rgba16float' && after?.toneMapping?.mode === 'extended';
  } catch {
    return false;
  }
}

/**
 * Detect whether the current browser, GPU backend, and screen report HDR capability.
 * Always restores `standard` 8-bit configuration after probing so default Off stays byte-identical SDR.
 * Never throws in Node, WebGL 2, or headless Chromium.
 */
export function probeHdrSupport(
  renderer: THREE.WebGPURenderer,
  options: { force?: boolean } = {},
): { possible: boolean; dynamicRangeHigh: boolean; extendedCanvas: boolean; reason: string } {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const isWebGpu = Boolean((renderer as any)?.backend?.isWebGPUBackend);
  if (options.force) {
    return { possible: true, dynamicRangeHigh: true, extendedCanvas: true, reason: 'forced' };
  }
  if (!isWebGpu) {
    return { possible: false, dynamicRangeHigh: false, extendedCanvas: false, reason: 'not-webgpu' };
  }
  const hasMatchMedia = typeof window !== 'undefined' && typeof window.matchMedia === 'function';
  const dynamicRangeHigh = hasMatchMedia ? window.matchMedia('(dynamic-range: high)').matches : false;
  if (!dynamicRangeHigh) {
    return { possible: false, dynamicRangeHigh: false, extendedCanvas: false, reason: 'sdr-display' };
  }
  const extendedCanvas = configureHdrCanvas(renderer, true);
  if (extendedCanvas) configureHdrCanvas(renderer, false);
  if (!extendedCanvas) {
    return { possible: false, dynamicRangeHigh: true, extendedCanvas: false, reason: 'extended-unsupported' };
  }
  return { possible: true, dynamicRangeHigh: true, extendedCanvas: true, reason: 'ok' };
}
