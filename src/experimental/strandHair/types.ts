/**
 * Public types for Real Strand Hair (`src/experimental/strandHair/`).
 * 128 simulated guide strands lead 1,600+ fine strands (High/Ultra), 220 ribbons (Phone max),
 * or solid far locks, draped over a measured human head, neck, and shoulders.
 */

export type HairCutKind = 'long' | 'bob' | 'parted' | 'curly';
export type HairLod = 'strands' | 'ribbons' | 'locks';
export type HairColorKind = 'black' | 'dark_brown' | 'auburn' | 'blonde' | 'silver';

export type V3 = [number, number, number];

export interface HairColorPalette {
  readonly rootHex: number;
  readonly tipHex: number;
  readonly shine: number;
  readonly glow: number;
}

export const HAIR_PALETTES: Readonly<Record<HairColorKind, HairColorPalette>> = {
  black: { rootHex: 0x09090b, tipHex: 0x16161a, shine: 0.34, glow: 0.22 },
  dark_brown: { rootHex: 0x22150e, tipHex: 0x4c2f1d, shine: 1.05, glow: 0.65 },
  auburn: { rootHex: 0x42180c, tipHex: 0x8f3a1c, shine: 1.10, glow: 0.95 },
  blonde: { rootHex: 0x7a5c32, tipHex: 0xd6b672, shine: 1.25, glow: 1.20 },
  silver: { rootHex: 0x6b6f76, tipHex: 0xcbd0d8, shine: 1.35, glow: 1.10 },
};

export interface ScalpRoot {
  /** Local position relative to head pivot (metres, Y-up, +Z face forward). */
  pos: V3;
  /** Outward scalp unit normal (head-local). */
  normal: V3;
  /** Normalized azimuth around head (`0` = face, `±PI` = nape). */
  az: number;
  /** Elevation angle (`0` = ear level, `PI/2` = crown). */
  el: number;
}

export interface HeadEllipsoidCollider {
  center: V3;
  /** Radii `[rx, ry, rz]` (metres). */
  radii: V3;
}

export interface CapsuleCollider {
  a: V3;
  b: V3;
  radius: number;
}

export interface HairColliders {
  head: HeadEllipsoidCollider;
  neck: CapsuleCollider;
  shoulders: readonly CapsuleCollider[];
  chest: CapsuleCollider;
}

export interface HairSimConfig {
  cut: HairCutKind;
  guideCount?: number;
  segments?: number;
  seed?: number;
  /** Optional hairline shape hint (rounder lower arch on women, squarer temples on men). */
  feminine?: boolean;
}
