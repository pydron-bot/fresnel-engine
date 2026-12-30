/**
 * Deterministic single-source-of-truth `WindField` (`src/experimental/storm/windField.ts`).
 *
 * Every system asks the exact same field: trees, grass meadow, cloth flag, loose crates, rain,
 * dust, debris, and smoke. Path and gusts derive solely from `seed`, so every player in a game
 * sees the exact same gust wave and the exact same tornado funnel!
 */
import type { StormConfig, TornadoState, WindSample } from './types';

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function hashFloat(seed: number, salt: number): number {
  let s = (seed ^ Math.imul(salt, 0x9e3779b1)) >>> 0;
  s = Math.imul(s ^ (s >>> 15), 0x85ebca6b) >>> 0;
  s = Math.imul(s ^ (s >>> 13), 0xc2b2ae35) >>> 0;
  return ((s ^ (s >>> 16)) >>> 0) / 4294967296;
}

/** Deterministic smooth scalar value for spatial/temporal gusts & curl noise. */
function waveNoise(x: number, z: number, t: number, p1: number, p2: number): number {
  return (
    Math.sin(x * 0.085 + z * 0.042 - t * 1.15 + p1) * 0.55 +
    Math.sin(x * 0.045 - z * 0.095 - t * 0.85 + p2) * 0.30 +
    Math.sin(x * 0.19 + z * 0.17 - t * 2.35 + p1 * 1.7) * 0.15
  );
}

export class WindField {
  seed: number;
  intensity: number;
  baseAngleRad: number;
  tornadoEnabled: boolean;
  private readonly pA: number;
  private readonly pB: number;
  private readonly pTrack1: number;
  private readonly pTrack2: number;
  private readonly trackDir: number;

  constructor(config: Partial<StormConfig> = {}) {
    this.seed = Math.floor(config.seed ?? 42);
    this.intensity = clamp(config.intensity ?? 0.25, 0, 1);
    this.baseAngleRad = config.baseAngleRad ?? 0.22;
    this.tornadoEnabled = config.tornadoEnabled ?? true;
    this.pA = hashFloat(this.seed, 11) * Math.PI * 2;
    this.pB = hashFloat(this.seed, 29) * Math.PI * 2;
    this.pTrack1 = hashFloat(this.seed, 53) * Math.PI * 2;
    this.pTrack2 = hashFloat(this.seed, 97) * Math.PI * 2;
    this.trackDir = hashFloat(this.seed, 131) * Math.PI * 2;
  }

  /** Re-seed deterministically (resets gust phases & tornado track). */
  setSeed(seed: number): void {
    this.seed = Math.floor(seed);
    const next = new WindField({
      seed: this.seed,
      intensity: this.intensity,
      baseAngleRad: this.baseAngleRad,
      tornadoEnabled: this.tornadoEnabled,
    });
    Object.assign(this, next);
  }

  /** Compute exact synoptic baseline wind speed (m/s) across Beaufort -> EF3 scale. */
  get baseSpeedMS(): number {
    const k = clamp(this.intensity, 0, 1);
    if (k < 0.4) return lerp(2.0, 16.0, k / 0.4);
    if (k < 0.7) return lerp(16.0, 31.0, (k - 0.4) / 0.3);
    return lerp(31.0, 42.0, (k - 0.7) / 0.3);
  }

  /** Deterministic seeded tornado track at time `timeSec`. */
  sampleTornado(timeSec: number, out?: TornadoState): TornadoState {
    const k = clamp(this.intensity, 0, 1);
    const active = this.tornadoEnabled && k >= 0.62;
    const tStr = active ? clamp((k - 0.62) / 0.38, 0, 1) : 0;
    // Smooth looping figure-wandering track right through the prairie clearing so users witness it immediately!
    const omega = 0.22;
    const cx = Math.sin(timeSec * omega + this.pTrack1) * 10.5 + Math.cos(timeSec * 0.11 + this.trackDir) * 3.5;
    const cz = -6.0 + Math.cos(timeSec * omega * 0.8 + this.pTrack2) * 7.5;
    const st = out ?? { active: false, cx: 0, cz: 0, radiusCore: 3.4, radiusOuter: 22, peakTangentialMS: 0, peakUpdraftMS: 0 };
    st.active = active;
    st.cx = cx;
    st.cz = cz;
    st.radiusCore = lerp(2.4, 4.2, tStr);
    st.radiusOuter = lerp(14, 28, tStr);
    st.peakTangentialMS = lerp(0, 68.0, tStr);
    st.peakUpdraftMS = lerp(0, 26.0, tStr);
    return st;
  }

  /**
   * Sample the exact wind vector `[vx, vy, vz]` (m/s) at world position `(x, y, z)` and `timeSec`.
   * Zero allocations when `out` is provided!
   */
  sample(x: number, y: number, z: number, timeSec: number, out?: WindSample): WindSample {
    const res = out ?? { vx: 0, vy: 0, vz: 0, speed: 0, gust: 0, vortexInfluence: 0, angleRad: 0 };
    const hFactor = clamp(0.68 + Math.log(Math.max(0.25, y + 0.5)) * 0.24, 0.45, 1.55);
    const dxB = Math.cos(this.baseAngleRad);
    const dzB = Math.sin(this.baseAngleRad);

    // Coherent travelling gust ridge moving downwind so meadow -> flag -> tree -> crate react in sequence!
    const advect = timeSec * (0.42 + this.intensity * 1.45);
    const proj = x * dxB + z * dzB;
    const gustRaw = Math.sin(proj * 0.16 - advect * 2.1 + this.pA) * 0.5 + 0.5;
    const gustWave = Math.pow(gustRaw, 1.4);
    const n1 = waveNoise(x, z, timeSec * (0.8 + this.intensity * 1.6), this.pA, this.pB);
    const n2 = waveNoise(z + 31.7, x - 17.3, timeSec * (0.9 + this.intensity * 1.4), this.pB, this.pA);

    const base = this.baseSpeedMS * hFactor;
    const gustMult = 1.0 + gustWave * (0.35 + this.intensity * 0.55) + n1 * 0.14;
    let vx = dxB * base * gustMult + n2 * base * 0.18;
    let vz = dzB * base * gustMult - n1 * base * 0.18;
    let vy = n1 * base * 0.05;
    let vortexInfluence = 0;

    // Add deterministic Rankine-vortex tornado swirl + inflow suction + central updraft!
    const tor = this.sampleTornado(timeSec);
    if (tor.active) {
      const rx = x - tor.cx;
      const rz = z - tor.cz;
      const r = Math.hypot(rx, rz);
      if (r < tor.radiusOuter) {
        const safeR = Math.max(0.25, r);
        const ux = rx / safeR;
        const uz = rz / safeR;
        // Counter-clockwise northern-hemisphere cyclonic swirl: tangent = (uz, -ux)
        const tx = uz;
        const tz = -ux;
        const rc = tor.radiusCore;
        const rankine = r <= rc ? (r / rc) : Math.pow(rc / r, 0.92);
        const outerFade = 1 - Math.pow(clamp(r / tor.radiusOuter, 0, 1), 2.2);
        const vT = tor.peakTangentialMS * rankine * outerFade * clamp(0.75 + y * 0.04, 0.65, 1.45);
        // Strong inward ground suction below 8 m feeding the swirling funnel column!
        const inflow = -tor.peakTangentialMS * 0.34 * rankine * outerFade * clamp(1.15 - y * 0.06, 0.25, 1.15);
        // Powerful central updraft lofting debris & wooden roof panels skyward!
        const updraft = tor.peakUpdraftMS * Math.exp(-Math.pow(r / (rc * 1.15), 2)) * outerFade;

        vx += tx * vT + ux * inflow;
        vz += tz * vT + uz * inflow;
        vy += updraft;
        vortexInfluence = clamp(rankine * outerFade * 1.4, 0, 1);
      }
    }

    res.vx = vx;
    res.vy = vy;
    res.vz = vz;
    res.speed = Math.hypot(vx, vy, vz);
    res.gust = clamp(gustWave, 0, 1);
    res.vortexInfluence = vortexInfluence;
    res.angleRad = Math.atan2(vz, vx);
    return res;
  }
}
