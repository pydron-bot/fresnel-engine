/**
 * Fresnel Engine — `rainbow` (`src/webgpu/sky/rainbow.ts`): physical anti-solar double rainbow scattering
 * (42° primary bow, 51° reversed secondary bow, Alexander's dark band) plus a CPU chance controller that raises
 * a bow seldom as rain ends under a low sun.
 *
 * Pure TSL arithmetic (zero texture reads, zero extra draws) guarded by `If(strength > 0.002)` so clear skies
 * and nights pay nothing.
 */
import { clamp, dot, float, If, max, smoothstep, vec3 } from 'three/tsl';

/** TSL graphs mix node types; typed loosely, verified on both WebGPU and WebGL 2. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const smooth = (lo: number, hi: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

/** Low-sun suitability envelope for a rainbow (0 at horizon/night/high sun, 1 around 6°–21° elevation). */
export function rainbowSunFactor(sunDirY: number, night: number): number {
  const low = smooth(0.01, 0.1, sunDirY) * (1 - smooth(0.36, 0.56, sunDirY));
  return low * Math.max(0, Math.min(1, 1 - night * 2.5));
}

/** Rain that counts as a shower, and how far it has to ease off for a bow to show. */
const SHOWER = 0.5, CLEARING = 0.42;

export interface RainbowChanceOptions {
  /** Probability of a rainbow each time rain clears under a low sun (default 0.32 — seldom). */
  chance?: number;
  /** Visible lifetime of a clearing rainbow, s (default 65). */
  duration?: number;
  /** Random source returning `[0, 1)`. */
  rand?: () => number;
}

export interface RainbowStepInput {
  rain: number;
  wetness: number;
  sunDirY: number;
  night: number;
}

/**
 * Tracks passing showers and raises a rainbow seldom when rain clears opposite a low sun.
 * Smoothly fades in over ~8 s and fades out over the final ~22 s; dissolves early if heavy rain or night returns.
 */
export class RainbowChance {
  private readonly chance: number;
  private readonly duration: number;
  private readonly rand: () => number;
  private sawRain = false;
  private active = false;
  private elapsed = 0;
  value = 0;

  constructor(opts: RainbowChanceOptions = {}) {
    this.chance = opts.chance ?? 0.32;
    this.duration = opts.duration ?? 65;
    this.rand = opts.rand ?? Math.random;
  }

  get isActive(): boolean {
    return this.active;
  }

  reset(): void {
    this.sawRain = false;
    this.active = false;
    this.elapsed = 0;
    this.value = 0;
  }

  step(dt: number, input: RainbowStepInput): number {
    const { rain, wetness, sunDirY, night } = input;
    // Well above the clearing level below: rain that eases off through it counts once, not in every frame.
    if (rain >= SHOWER) this.sawRain = true;
    const sunOk = rainbowSunFactor(sunDirY, night);
    if (this.sawRain && rain < CLEARING && wetness > 0.14) {
      this.sawRain = false;
      if (!this.active && sunOk > 0.05 && this.rand() < this.chance) {
        this.active = true;
        this.elapsed = 0;
      }
    }
    if (!this.active) {
      this.value = 0;
      return 0;
    }
    this.elapsed += Math.max(0, dt);
    if (this.elapsed >= this.duration || rain > 0.68 || night > 0.4) {
      this.active = false;
      this.value = 0;
      return 0;
    }
    const fadeIn = smooth(0, 8, this.elapsed);
    const fadeOut = 1 - smooth(this.duration - 22, this.duration, this.elapsed);
    const clearing = 1 - smooth(0.32, 0.68, rain);
    this.value = sunOk * fadeIn * fadeOut * clearing;
    return this.value;
  }
}

/** Smooth linear-light spectral curve for `t ∈ [0 = violet inner, 1 = red outer]` (real colour order, zero pink wrap). */
function spectralColor(t: N): N {
  const band = (center: number, width: number): N => {
    const d = t.sub(center).div(width);
    return max(float(0.0), float(1.0).sub(d.mul(d)));
  };
  return clamp(
    vec3(
      band(0.82, 0.30).add(band(0.08, 0.14).mul(0.18)), // red outer (+ faint violet tail)
      band(0.50, 0.32),                                  // yellow-green-cyan middle
      band(0.20, 0.24),                                  // blue-violet inner
    ),
    0.0,
    1.0,
  );
}

/**
 * Evaluate optical double-rainbow terms around the anti-solar point:
 * - Primary bow at 42° (`cos(42°) ≈ 0.743`, violet inner to red outer).
 * - Secondary reversed bow at 51° (`cos(51°) ≈ 0.629`, red inner to violet outer).
 * - Alexander's dark band attenuation between the two bows.
 */
export function rainbowTerms(viewDir: N, sunDir: N, strength: N): { darken: N; add: N } {
  const antiCos = dot(viewDir, sunDir.negate()).toVar();
  const aboveHorizon = smoothstep(-0.02, 0.03, viewDir.y).toVar();
  const bow1 = clamp(float(0.762).sub(antiCos).div(0.028), 0.0, 1.0);
  const bow1Mask = smoothstep(0.0, 0.18, bow1).mul(float(1.0).sub(smoothstep(0.82, 1.0, bow1)));
  const spec1 = spectralColor(bow1);
  // Secondary bow reverses angle direction: 0 = 52.8° outer violet, 1 = 50.0° inner red.
  const bow2 = clamp(antiCos.sub(0.605).div(0.038), 0.0, 1.0);
  const bow2Mask = smoothstep(0.0, 0.22, bow2).mul(float(1.0).sub(smoothstep(0.78, 1.0, bow2)));
  const spec2 = spectralColor(bow2);
  const alex = float(1.0).sub(smoothstep(0.71, 0.735, antiCos)).mul(smoothstep(0.635, 0.66, antiCos));
  const w = max(strength, 0).mul(aboveHorizon);
  return {
    darken: float(1.0).sub(alex.mul(0.08).mul(w)),
    add: spec1.mul(bow1Mask).mul(0.29).add(spec2.mul(bow2Mask).mul(0.11)).mul(w),
  };
}

/** Mutate linear sky colour `col` in place with a double rainbow, skipping all bow math when `strength <= 0.002`. */
export function applyRainbow(col: N, viewDir: N, sunDir: N, strength: N): void {
  If(strength.greaterThan(0.002), () => {
    const r = rainbowTerms(viewDir, sunDir, strength);
    col.mulAssign(r.darken);
    col.addAssign(r.add);
  });
}
