/**
 * One scale for the whole night: every light is in candela, every surface answers in cd/m2, and the only thing that
 * turns that into a picture is EXPOSURE. Shaders multiply by it at the very end ("pre-exposed"), so that a moonlit
 * field (0.005 cd/m2) and a lamp seen head on (100,000 cd/m2 in one pixel) both fit in half floats.
 */
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';

/** Picture units for 1 cd/m2. 0.16: a road lit by low beams (0.5 cd/m2) comes out at 0.08 linear, 31 % grey. */
export const BASE_EXPOSURE = 0.16;
export const uExposure = uniform(BASE_EXPOSURE);

/** Largest value written to a half-float target. */
export const HALF_MAX = 6.0e4;

/** Luminance of the sky without a moon or a town, cd/m2 (22 mag/arcsec2) and its light on level ground, lx. */
export const DARK_SKY = 1.71e-4;
export const DARK_GROUND = 8e-4;

/** Extinction of clear night air, 1/m: a meteorological range of 16 km. */
export const AIR = 3.912 / 16000;

/**
 * Sky glow of a town seen 45 degrees up toward it, as a multiple of DARK_SKY (Walker 1977; rough: +- a factor 2).
 * Never more than the sky over the town itself, taken as 60 x (about 17.6 mag/arcsec2).
 */
export function townGlow(people: number, km: number): number {
  return Math.min(60, 0.01 * people * Math.max(1, km) ** -2.5);
}

/** How the eye has settled, cd/m2, from what the driver looks at. Worked out from the lights, never read back. */
export function adaptation(roadAhead: number, streetLight: number, veil: number): number {
  return Math.min(3, Math.max(0.08, 0.6 * roadAhead + 0.07 * streetLight + 0.5 * veil));
}
/** Exposure for that: half way (in stops) between a fixed camera and one that follows, held to +-1.3 stops. */
export function exposureFor(adapted: number): number {
  const stops = -0.5 * Math.log2(adapted / 0.4);
  return BASE_EXPOSURE * 2 ** Math.min(1.3, Math.max(-1.3, stops));
}

export const srgb = (hex: number): [number, number, number] => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
