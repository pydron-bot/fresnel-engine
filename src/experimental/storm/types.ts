/**
 * Public types for the shared seeded wind & tornado field (`src/experimental/storm/`).
 * Zero Three.js / DOM dependencies — safe in Node tests, workers, and multiplayer lockstep.
 */

export interface StormConfig {
  /** Integer seed fixing prevailing gusts, turbulence, and tornado track deterministically. */
  seed: number;
  /** Normalized storm intensity `[0..1]`: 0 = calm breeze (~2 m/s), 0.4 = gale (~18 m/s), 0.7 = severe storm (~34 m/s), 1.0 = EF3 tornado (~68 m/s). */
  intensity: number;
  /** Prevailing wind direction angle in radians (`0` = +X east, `π/2` = +Z south). */
  baseAngleRad: number;
  /** Enable vortex funnel when intensity >= 0.65 (default true). */
  tornadoEnabled?: boolean;
}

export interface WindSample {
  vx: number;
  vy: number;
  vz: number;
  /** Total magnitude `hypot(vx, vy, vz)` (m/s). */
  speed: number;
  /** Normalized gust envelope `[0..1]`. */
  gust: number;
  /** `[0..1]` vortex influence strength at the queried point. */
  vortexInfluence: number;
  /** Horizontal heading `atan2(vz, vx)` (rad). */
  angleRad: number;
}

export interface TornadoState {
  active: boolean;
  /** Ground touchdown center `[cx, cz]` (m). */
  cx: number;
  cz: number;
  /** Core radius where tangential wind peaks (m). */
  radiusCore: number;
  /** Outer influence radius where vortex blends into synoptic wind (m). */
  radiusOuter: number;
  /** Peak tangential wind speed at `radiusCore` (m/s). */
  peakTangentialMS: number;
  /** Central updraft speed (m/s). */
  peakUpdraftMS: number;
}
