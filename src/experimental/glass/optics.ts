/**
 * Pure TypeScript physical optics math (`src/experimental/glass/optics.ts`).
 * Zero Three.js / DOM imports — safe in Node tests, workers, and WebGPU/WebGL runtimes.
 */
import type { GlassPreset, GlassPresetId } from './types';

export const GLASS_PRESETS: Readonly<Record<GlassPresetId, GlassPreset>> = {
  clear_soda: {
    id: 'clear_soda',
    label: 'Soda-Lime Glass',
    ior: 1.52,
    dispersion: 0.014,
    // Iron-oxide impurity turns THICK soda-lime glass unmistakable emerald-green!
    sigmaRgb: [0.68, 0.09, 0.34],
    frost: 0.0,
    roughness: 0.03,
    causticColor: [0.80, 1.0, 0.88],
  },
  amber_bottle: {
    id: 'amber_bottle',
    label: 'Amber Bottle',
    ior: 1.53,
    dispersion: 0.012,
    sigmaRgb: [0.16, 0.85, 2.25],
    frost: 0.0,
    roughness: 0.04,
    causticColor: [1.0, 0.62, 0.16],
  },
  crystal_prism: {
    id: 'crystal_prism',
    label: 'Lead Crystal',
    ior: 1.72,
    dispersion: 0.042,
    sigmaRgb: [0.06, 0.06, 0.08],
    frost: 0.0,
    roughness: 0.01,
    causticColor: [1.0, 0.96, 1.0],
  },
  frosted: {
    id: 'frosted',
    label: 'Frosted Glass',
    ior: 1.50,
    dispersion: 0.008,
    sigmaRgb: [0.22, 0.14, 0.16],
    frost: 0.85,
    roughness: 0.38,
    causticColor: [0.90, 0.95, 1.0],
  },
  glacial_ice: {
    id: 'glacial_ice',
    label: 'Glacial Ice',
    ior: 1.31,
    dispersion: 0.016,
    sigmaRgb: [0.58, 0.16, 0.035],
    frost: 0.20,
    roughness: 0.09,
    causticColor: [0.52, 0.88, 1.0],
  },
  ruby_stained: {
    id: 'ruby_stained',
    label: 'Ruby Glass',
    ior: 1.54,
    dispersion: 0.022,
    sigmaRgb: [0.06, 2.15, 1.85],
    frost: 0.0,
    roughness: 0.05,
    causticColor: [1.0, 0.18, 0.24],
  },
};

export function schlickFresnel(cosTheta: number, ior: number): number {
  const c = Math.max(0, Math.min(1, cosTheta));
  const f0 = Math.pow((1 - ior) / (1 + ior), 2);
  return f0 + (1 - f0) * Math.pow(1 - c, 5);
}

/** Beer-Lambert transmittance `exp(-sigma * thickness)`. Thick soda glass loses red/blue → glows green! */
export function beerLambertRgb(
  sigmaRgb: readonly [number, number, number],
  thickness: number,
): [number, number, number] {
  const t = Math.max(0, thickness);
  return [
    Math.exp(-sigmaRgb[0] * t),
    Math.exp(-sigmaRgb[1] * t),
    Math.exp(-sigmaRgb[2] * t),
  ];
}

/** Double-pane transmission: two sequential panes compound BOTH Fresnel reflection loss and absorption! */
export function evalDoublePaneTransmission(
  preset: GlassPreset,
  cosTheta: number,
  thicknessPerPane: number,
  paneCount = 2,
): [number, number, number] {
  const f = schlickFresnel(cosTheta, preset.ior);
  const singleT = beerLambertRgb(preset.sigmaRgb, thicknessPerPane);
  const keep = Math.pow(1 - f, paneCount * 2); // entry+exit per pane
  return [
    keep * Math.pow(singleT[0], paneCount),
    keep * Math.pow(singleT[1], paneCount),
    keep * Math.pow(singleT[2], paneCount),
  ];
}

/** Snell's law chromatic dispersion bending for R, G, B wavelengths (normalized shift magnitude). */
export function computeDispersionOffsets(ior: number, dispersion: number, sinIncident: number): [number, number, number] {
  const sinT = (n: number) => Math.max(-1, Math.min(1, sinIncident / Math.max(1.01, n)));
  return [
    sinT(ior - dispersion * 0.6),
    sinT(ior),
    sinT(ior + dispersion * 0.8),
  ];
}

/** Frosted glass blur radius increases linearly with distance behind the pane (`0` on contact, broad far off!). */
export function frostBlurRadius(frost: number, distBehindPane: number): number {
  return Math.max(0, Math.min(1, frost)) * Math.max(0, distBehindPane) * 0.14;
}

/** Project a sun ray from a stained-glass glazing point onto a horizontal floor plane `y = floorY`. */
export function projectCausticPoint(
  panePos: readonly [number, number, number],
  sunDirTowardSun: readonly [number, number, number],
  floorY = 0,
): [number, number] | null {
  const dy = -sunDirTowardSun[1]; // ray travel direction downward
  if (Math.abs(dy) < 1e-4) return null;
  const t = (floorY - panePos[1]) / dy;
  if (t <= 0) return null;
  return [
    panePos[0] + -sunDirTowardSun[0] * t,
    panePos[2] + -sunDirTowardSun[2] * t,
  ];
}
