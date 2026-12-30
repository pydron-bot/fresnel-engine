/**
 * Pure-TypeScript state, origin projection scissor rect, light/audio crossfade curves, and timing
 * for seamless painted-edge two-world transitions (`dreamPassage`). Zero Three.js dependencies.
 */

export type PassageDirection = 'forward' | 'reverse';

export interface ScissorRect {
  /** Pixel X from left edge of viewport. */
  x: number;
  /** Pixel Y from top edge of viewport. */
  y: number;
  width: number;
  height: number;
  /** True when the transition circle intersects the viewport. */
  visible: boolean;
  /** Fraction of viewport pixels covered (`0..1`). */
  areaFraction: number;
}

export interface PassageAudioMix {
  /** Equal-power gain for World A (`0..1`). */
  gainA: number;
  /** Equal-power gain for World B (`0..1`). */
  gainB: number;
  /** Subtle sleepy low-pass filter dip mid-passage (`Hz`). */
  filterCutoffHz: number;
}

export interface PassageLightMix {
  /** Ambient blend factor (`0` = World A, `1` = World B). */
  blend: number;
  /** Subtle warm-to-indigo dusk glow intensity right around mid-transition (`0..1`). */
  inkGlow: number;
}

export interface DreamPassageOptions {
  /** Duration of a full sleep/wake transition in seconds (default `2.6`). */
  duration?: number;
  /** Maximum ink spread radius in normalized screen-diagonal units (default `1.35`). */
  maxRadius?: number;
  /** Softness / drip width of the painted edge (`0.04..0.28`, default `0.14`). */
  edgeSoftness?: number;
  /** World-space origin `[x, y, z]` where the painted spread starts (e.g. Ella's bed!). */
  origin?: readonly [number, number, number];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep01(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/** Equal-power audio crossfade with a gentle low-pass hush dip right as sleep arrives. */
export function computePassageAudioMix(progress: number): PassageAudioMix {
  const p = clamp(progress, 0, 1);
  const angle = p * Math.PI * 0.5;
  const hush = Math.sin(p * Math.PI); // peaks at 1.0 mid-transition
  return {
    gainA: Math.cos(angle),
    gainB: Math.sin(angle),
    filterCutoffHz: 16000 - hush * 12800,
  };
}

/** Smooth lighting blend + subtle wet-ink edge rim intensity. */
export function computePassageLightMix(progress: number): PassageLightMix {
  const p = smoothstep01(progress);
  return {
    blend: p,
    inkGlow: Math.sin(p * Math.PI),
  };
}

/**
 * Compute a conservative viewport pixel scissor rectangle enclosing the expanding painted wet-ink
 * disk centered at screen UV `(originU, originV)` with normalized radius `radiusNorm` (relative to
 * viewport height, padded by `edgePad` for wet-ink drips/tendrils).
 *
 * Drawing World B inside this scissor rect guarantees phones only shade World B pixels where the
 * dream actually shows!
 */
export function computeInkScissorRect(
  originU: number,
  originV: number,
  radiusNorm: number,
  edgePad: number,
  viewportWidth: number,
  viewportHeight: number,
): ScissorRect {
  const w = Math.max(1, Math.floor(viewportWidth));
  const h = Math.max(1, Math.floor(viewportHeight));
  const rPx = Math.max(0, radiusNorm + edgePad) * h;
  if (rPx <= 1) {
    return { x: 0, y: 0, width: 0, height: 0, visible: false, areaFraction: 0 };
  }
  const cx = originU * w;
  const cy = (1 - originV) * h; // UV v=1 is top of screen; scissor y=0 is top in DOM convention.
  // Extra vertical drip pad below origin so wet ink runs downward cleanly without clipping!
  const dripExtra = edgePad * h * 1.45;
  const x0 = clamp(Math.floor(cx - rPx), 0, w);
  const y0 = clamp(Math.floor(cy - rPx * 1.05), 0, h);
  const x1 = clamp(Math.ceil(cx + rPx), 0, w);
  const y1 = clamp(Math.ceil(cy + rPx + dripExtra), 0, h);
  const rw = Math.max(0, x1 - x0);
  const rh = Math.max(0, y1 - y0);
  if (rw === 0 || rh === 0) {
    return { x: 0, y: 0, width: 0, height: 0, visible: false, areaFraction: 0 };
  }
  return {
    x: x0,
    y: y0,
    width: rw,
    height: rh,
    visible: true,
    areaFraction: (rw * rh) / (w * h),
  };
}

/**
 * Pure-TS state machine driving forward (`A -> B`, falling asleep) and reverse (`B -> A`, waking).
 */
export class DreamPassageController {
  public progress = 0;
  public direction: PassageDirection = 'forward';
  public active = false;
  public duration: number;
  public maxRadius: number;
  public edgeSoftness: number;
  public origin: [number, number, number];

  constructor(opts: DreamPassageOptions = {}) {
    this.duration = Math.max(0.25, opts.duration ?? 2.6);
    this.maxRadius = Math.max(0.6, opts.maxRadius ?? 1.48);
    this.edgeSoftness = clamp(opts.edgeSoftness ?? 0.14, 0.04, 0.3);
    const o = opts.origin ?? [0, 0, 0];
    this.origin = [o[0], o[1], o[2]];
  }

  start(direction: PassageDirection = 'forward', origin?: readonly [number, number, number]): void {
    this.direction = direction;
    if (origin) this.origin = [origin[0], origin[1], origin[2]];
    this.active = true;
    if (direction === 'forward' && this.progress >= 1) this.progress = 0;
    if (direction === 'reverse' && this.progress <= 0) this.progress = 1;
  }

  setProgress(p: number): void {
    this.progress = clamp(p, 0, 1);
    this.active = false;
  }

  update(dt: number): boolean {
    if (!this.active) return false;
    const step = Math.max(0, Math.min(dt, 0.1)) / this.duration;
    if (this.direction === 'forward') {
      this.progress = Math.min(1, this.progress + step);
      if (this.progress >= 1) this.active = false;
    } else {
      this.progress = Math.max(0, this.progress - step);
      if (this.progress <= 0) this.active = false;
    }
    return this.active;
  }

  currentRadius(): number {
    return smoothstep01(this.progress) * this.maxRadius;
  }

  drawsWorldA(): boolean {
    return this.progress < 0.999;
  }

  drawsWorldB(): boolean {
    return this.progress > 0.001;
  }

  audioMix(): PassageAudioMix {
    return computePassageAudioMix(this.progress);
  }

  lightMix(): PassageLightMix {
    return computePassageLightMix(this.progress);
  }
}
