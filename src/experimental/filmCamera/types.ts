/**
 * Pure TypeScript types for film stocks, camera rigs, eye adaptation, rack focus & director cuts
 * (`src/experimental/filmCamera/`).
 */

export type ChasePresentation = 'plain' | 'film' | 'news';
export type FilmStockId = 'plain' | 'tungsten_500' | 'bleach_bypass' | 'news_eng';
export type CameraRigId = 'locked' | 'crane' | 'drone' | 'shoulder' | 'helicopter';

export interface FilmStockSpec {
  readonly id: FilmStockId;
  readonly label: string;
  /** White balance temperature in Kelvin (passed into `cameraOptics.kelvinWhiteBalanceGain`!). */
  readonly kelvin: number;
  /** Working color space mode integer matching `cameraOptics.applyColourSpaceAndWb` (`0`=Rec.709, `1`=ACEScg, `2`=Ghost custom). */
  readonly toneSpaceIndex: 0 | 1 | 2;
  /** Contrast power curve (`1.0` = neutral). */
  readonly contrast: number;
  /** Color saturation multiplier (`1.0` = neutral). */
  readonly saturation: number;
  /** Shadow tint RGB offset (e.g. cool teal for cinema film). */
  readonly shadowTint: readonly [number, number, number];
  /** Highlight tint RGB offset (e.g. warm amber for tungsten stock). */
  readonly highlightTint: readonly [number, number, number];
  /** Subtle 35 mm / ENG noise grain intensity (`0..0.12`). */
  readonly grain: number;
  /** Optical edge vignette darkness (`0..0.8`). */
  readonly vignette: number;
  /** Cinema `2.39:1` letterbox crop height per edge (`0..0.14`). */
  readonly letterbox: number;
  /** Chromatic edge aberration / lens breathing softness (`0..1`). */
  readonly lensSoftness: number;
}

export interface CameraRigPose {
  readonly position: [number, number, number];
  readonly target: [number, number, number];
  readonly fovDeg: number;
  readonly rollRad: number;
  readonly focusDist: number;
  readonly focusLabel: string;
}

export interface DirectorShotCut {
  readonly shotId: string;
  readonly rig: CameraRigId;
  readonly label: string;
  readonly focusTarget: 'coupe' | 'police';
  readonly reason: string;
}
