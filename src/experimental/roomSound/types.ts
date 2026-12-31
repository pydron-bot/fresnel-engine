/**
 * Pure TypeScript types for ray-traced room acoustics (`src/experimental/roomSound/`).
 */

export type AcousticZoneId = 'garage' | 'tunnel' | 'forest' | 'small_room';

export type AcousticMaterialId = 'concrete' | 'tile' | 'wood' | 'plaster' | 'rug' | 'foliage' | 'snow' | 'open_sky';

export interface AcousticBox {
  readonly id: string;
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
  readonly material: AcousticMaterialId;
  /** Optional sound transmission through solid barrier (`0.04` thick concrete, `0.65` canopy). */
  readonly transmission?: number;
}

export interface EarlyEcho {
  readonly delayMs: number;
  readonly gain: number;
  /** Stereo pan `-1` (left) to `+1` (right). */
  readonly pan: number;
  readonly distanceM: number;
  readonly material: AcousticMaterialId;
}

export interface RayHitInfo {
  readonly dir: readonly [number, number, number];
  readonly distanceM: number;
  readonly point: readonly [number, number, number];
  readonly material: AcousticMaterialId;
  readonly escapedToSky: boolean;
}

export interface RoomAcousticEstimate {
  readonly zone: AcousticZoneId;
  readonly openSkyFraction: number;
  readonly avgDistanceM: number;
  readonly avgAbsorption: number;
  /** Sabine-style reverberation time T60 in seconds. */
  readonly rt60Sec: number;
  /** Low-pass cutoff frequency of the tail (Hz) — garage darker/boomy, tunnel brighter/ringing. */
  readonly tailLowpassHz: number;
  /** Parallel-wall slapback flutter period (ms), `0` if none. */
  readonly flutterMs: number;
  /** Flutter feedback amount (`0..0.68`). */
  readonly flutterFeedback: number;
  /** Send level routed to the Mixer's shared `roomBus` (`0..1`). */
  readonly reverbSend: number;
  /** Low-pass occlusion cutoff for the ball when behind a solid wall (Hz). */
  readonly occlusionHz: number;
  /** True when direct line-of-sight to the ball is blocked by a solid wall. */
  readonly occluded: boolean;
  readonly earlyEchoes: readonly EarlyEcho[];
  readonly rays: readonly RayHitInfo[];
}
