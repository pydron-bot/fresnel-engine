/**
 * Parametric presets and seeded measure variation for all 18 unbadged vehicle classes.
 * Zero real-world makes, badges, or logos. Both `'realistic'` and `'curbside'` looks derive
 * from the exact same physical measures.
 */
import { clamp, lerp, seededRng } from './geometry';
import type { VehicleKind, VehicleLook, VehicleMeasures, VehiclePreset } from './types';

export const VEHICLE_PRESETS: readonly VehiclePreset[] = [
  {
    kind: 'compact', label: 'Compact Hatch', category: 'passenger', isTrailerRig: false, massKg: 1260,
    measures: { length: 4.22, width: 1.79, height: 1.45, wheelbase: 2.63, hoodRatio: 0.275, glassRatio: 0.44, wheelRadius: 0.315, wheelWidth: 0.205, groundClearance: 0.145, lampScale: 1.0, paintHex: 0x3b719f, secondaryHex: 0x202731, seed: 101 },
    curbsidePaintHex: 0x3b82b6, curbsideSecondaryHex: 0xe6edf5,
    ranges: { length: [3.6, 4.6], width: [1.62, 1.9], height: [1.34, 1.62], wheelbase: [2.25, 2.85], wheelRadius: [0.27, 0.36] },
  },
  {
    kind: 'sedan', label: 'Midsize Sedan', category: 'passenger', isTrailerRig: false, massKg: 1540,
    measures: { length: 4.86, width: 1.85, height: 1.44, wheelbase: 2.85, hoodRatio: 0.285, glassRatio: 0.42, wheelRadius: 0.335, wheelWidth: 0.225, groundClearance: 0.14, lampScale: 1.0, paintHex: 0x2e4a6d, secondaryHex: 0x1e2530, seed: 102 },
    curbsidePaintHex: 0xc94238, curbsideSecondaryHex: 0xf4eee2,
    ranges: { length: [4.2, 5.4], width: [1.72, 2.02], height: [1.32, 1.62], wheelbase: [2.5, 3.2], wheelRadius: [0.29, 0.39] },
  },
  {
    kind: 'coupe', label: 'Sport Coupe', category: 'passenger', isTrailerRig: false, massKg: 1470,
    measures: { length: 4.60, width: 1.91, height: 1.30, wheelbase: 2.72, hoodRatio: 0.375, glassRatio: 0.38, wheelRadius: 0.345, wheelWidth: 0.255, groundClearance: 0.12, lampScale: 0.95, paintHex: 0xa2331b, secondaryHex: 0x181c22, seed: 103 },
    curbsidePaintHex: 0xe66a1f, curbsideSecondaryHex: 0x1b1f27,
    ranges: { length: [4.0, 5.0], width: [1.76, 2.08], height: [1.20, 1.46], wheelbase: [2.42, 3.0], wheelRadius: [0.30, 0.40] },
  },
  {
    kind: 'crossover', label: 'Crossover', category: 'passenger', isTrailerRig: false, massKg: 1710,
    measures: { length: 4.58, width: 1.86, height: 1.64, wheelbase: 2.70, hoodRatio: 0.285, glassRatio: 0.42, wheelRadius: 0.37, wheelWidth: 0.235, groundClearance: 0.205, lampScale: 1.0, paintHex: 0x4b6e5e, secondaryHex: 0x22272f, seed: 104 },
    curbsidePaintHex: 0x4f8c6e, curbsideSecondaryHex: 0x1e242a,
    ranges: { length: [4.2, 5.1], width: [1.76, 2.04], height: [1.52, 1.84], wheelbase: [2.5, 3.05], wheelRadius: [0.33, 0.43] },
  },
  {
    kind: 'suv', label: 'Full-Size SUV', category: 'passenger', isTrailerRig: false, massKg: 2420,
    measures: { length: 5.20, width: 2.02, height: 1.89, wheelbase: 3.08, hoodRatio: 0.27, glassRatio: 0.42, wheelRadius: 0.415, wheelWidth: 0.265, groundClearance: 0.235, lampScale: 1.05, paintHex: 0x263445, secondaryHex: 0x1b2028, seed: 105 },
    curbsidePaintHex: 0x3b4d63, curbsideSecondaryHex: 0xdfd8c8,
    ranges: { length: [4.6, 5.8], width: [1.86, 2.18], height: [1.72, 2.10], wheelbase: [2.75, 3.55], wheelRadius: [0.36, 0.48] },
  },
  {
    kind: 'minivan', label: 'Minivan', category: 'passenger', isTrailerRig: false, massKg: 2060,
    measures: { length: 5.16, width: 1.99, height: 1.77, wheelbase: 3.08, hoodRatio: 0.165, glassRatio: 0.48, wheelRadius: 0.355, wheelWidth: 0.235, groundClearance: 0.145, lampScale: 1.0, paintHex: 0x73869c, secondaryHex: 0x222831, seed: 106 },
    curbsidePaintHex: 0x7c8fa3, curbsideSecondaryHex: 0xe6e0d5,
    ranges: { length: [4.7, 5.6], width: [1.86, 2.12], height: [1.66, 1.96], wheelbase: [2.75, 3.40], wheelRadius: [0.32, 0.41] },
  },
  {
    kind: 'police', label: 'State Trooper', category: 'passenger', isTrailerRig: false, massKg: 1980,
    measures: { length: 5.06, width: 1.93, height: 1.55, wheelbase: 2.95, hoodRatio: 0.28, glassRatio: 0.42, wheelRadius: 0.355, wheelWidth: 0.245, groundClearance: 0.155, lampScale: 1.05, paintHex: 0x1b212b, secondaryHex: 0xedf1f6, seed: 107 },
    curbsidePaintHex: 0x1c2536, curbsideSecondaryHex: 0xf4f6f9,
    ranges: { length: [4.6, 5.5], width: [1.82, 2.08], height: [1.44, 1.74], wheelbase: [2.65, 3.30], wheelRadius: [0.31, 0.41] },
  },
  {
    kind: 'pickup', label: 'Crew Pickup', category: 'utility', isTrailerRig: false, massKg: 2320,
    measures: { length: 5.75, width: 2.02, height: 1.92, wheelbase: 3.70, hoodRatio: 0.23, glassRatio: 0.33, wheelRadius: 0.42, wheelWidth: 0.27, groundClearance: 0.24, lampScale: 1.05, paintHex: 0x455a6a, secondaryHex: 0x20262e, seed: 108 },
    curbsidePaintHex: 0x326c82, curbsideSecondaryHex: 0xd9cbb5,
    ranges: { length: [4.9, 6.6], width: [1.86, 2.22], height: [1.72, 2.18], wheelbase: [3.0, 4.3], wheelRadius: [0.36, 0.50] },
  },
  {
    kind: 'pickup_trailer', label: 'Pickup + Trailer', category: 'utility', isTrailerRig: true, massKg: 4150,
    measures: { length: 11.4, width: 2.12, height: 2.38, wheelbase: 3.70, hoodRatio: 0.12, glassRatio: 0.32, wheelRadius: 0.41, wheelWidth: 0.26, groundClearance: 0.24, lampScale: 1.05, paintHex: 0x3c5064, secondaryHex: 0xe3e7ed, seed: 109 },
    curbsidePaintHex: 0x5c7246, curbsideSecondaryHex: 0xeae4d6,
    ranges: { length: [9.5, 13.5], width: [1.92, 2.34], height: [2.0, 2.9], wheelbase: [3.1, 4.2], wheelRadius: [0.35, 0.48] },
  },
  {
    kind: 'delivery_van', label: 'Delivery Van', category: 'utility', isTrailerRig: false, massKg: 2950,
    measures: { length: 5.95, width: 2.10, height: 2.58, wheelbase: 3.82, hoodRatio: 0.14, glassRatio: 0.31, wheelRadius: 0.38, wheelWidth: 0.25, groundClearance: 0.21, lampScale: 1.0, paintHex: 0xdce2ea, secondaryHex: 0x263242, seed: 110 },
    curbsidePaintHex: 0xe8d9be, curbsideSecondaryHex: 0xc2582c,
    ranges: { length: [4.9, 7.2], width: [1.90, 2.30], height: [2.15, 3.05], wheelbase: [3.0, 4.6], wheelRadius: [0.33, 0.44] },
  },
  {
    kind: 'box_truck', label: 'Box Truck', category: 'heavy', isTrailerRig: false, massKg: 5800,
    measures: { length: 7.90, width: 2.40, height: 3.38, wheelbase: 5.10, hoodRatio: 0.12, glassRatio: 0.30, wheelRadius: 0.44, wheelWidth: 0.27, groundClearance: 0.28, lampScale: 1.05, paintHex: 0xe4e8ef, secondaryHex: 0x2b3644, seed: 111 },
    curbsidePaintHex: 0xeae5d8, curbsideSecondaryHex: 0x3b6f9c,
    ranges: { length: [6.4, 9.8], width: [2.15, 2.58], height: [2.85, 3.85], wheelbase: [3.9, 6.2], wheelRadius: [0.39, 0.52] },
  },
  {
    kind: 'coach', label: 'Highway Coach', category: 'heavy', isTrailerRig: false, massKg: 13800,
    measures: { length: 13.7, width: 2.56, height: 3.66, wheelbase: 7.80, hoodRatio: 0.08, glassRatio: 0.34, wheelRadius: 0.50, wheelWidth: 0.30, groundClearance: 0.28, lampScale: 1.1, paintHex: 0x344a64, secondaryHex: 0xdce2ea, seed: 112 },
    curbsidePaintHex: 0xd99b26, curbsideSecondaryHex: 0x233142,
    ranges: { length: [10.0, 15.2], width: [2.35, 2.62], height: [3.15, 4.05], wheelbase: [5.5, 9.2], wheelRadius: [0.44, 0.56] },
  },
  {
    kind: 'rv', label: 'Class-C Camper', category: 'heavy', isTrailerRig: false, massKg: 6400,
    measures: { length: 9.80, width: 2.48, height: 3.30, wheelbase: 6.20, hoodRatio: 0.11, glassRatio: 0.30, wheelRadius: 0.43, wheelWidth: 0.27, groundClearance: 0.27, lampScale: 1.0, paintHex: 0xdcd3c4, secondaryHex: 0x7b563a, seed: 113 },
    curbsidePaintHex: 0xe6dcc8, curbsideSecondaryHex: 0x458078,
    ranges: { length: [7.6, 11.8], width: [2.20, 2.58], height: [2.90, 3.70], wheelbase: [4.6, 7.6], wheelRadius: [0.38, 0.50] },
  },
  {
    kind: 'day_cab', label: 'Day Cab Tractor', category: 'heavy', isTrailerRig: false, massKg: 7600,
    measures: { length: 6.45, width: 2.50, height: 3.15, wheelbase: 4.55, hoodRatio: 0.32, glassRatio: 0.28, wheelRadius: 0.51, wheelWidth: 0.31, groundClearance: 0.32, lampScale: 1.1, paintHex: 0x49617b, secondaryHex: 0xc8d2de, seed: 114 },
    curbsidePaintHex: 0xc25d27, curbsideSecondaryHex: 0x2a313c,
    ranges: { length: [5.6, 7.8], width: [2.30, 2.60], height: [2.85, 3.65], wheelbase: [3.8, 5.4], wheelRadius: [0.46, 0.56] },
  },
  {
    kind: 'semi', label: 'Semi + 53ft Van', category: 'heavy', isTrailerRig: true, massKg: 26500,
    measures: { length: 19.2, width: 2.56, height: 4.02, wheelbase: 4.65, hoodRatio: 0.11, glassRatio: 0.28, wheelRadius: 0.51, wheelWidth: 0.31, groundClearance: 0.32, lampScale: 1.1, paintHex: 0x7b292e, secondaryHex: 0xe2e6ed, seed: 115 },
    curbsidePaintHex: 0x992e2e, curbsideSecondaryHex: 0xeae5d9,
    ranges: { length: [15.0, 21.5], width: [2.35, 2.62], height: [3.50, 4.25], wheelbase: [3.9, 5.5], wheelRadius: [0.46, 0.56] },
  },
  {
    kind: 'tanker', label: 'Fuel Tanker Rig', category: 'heavy', isTrailerRig: true, massKg: 28200,
    measures: { length: 18.8, width: 2.56, height: 3.66, wheelbase: 4.65, hoodRatio: 0.11, glassRatio: 0.28, wheelRadius: 0.51, wheelWidth: 0.31, groundClearance: 0.32, lampScale: 1.1, paintHex: 0x2f4b66, secondaryHex: 0xc8d2de, seed: 116 },
    curbsidePaintHex: 0x2e6485, curbsideSecondaryHex: 0xd8dee6,
    ranges: { length: [14.8, 21.0], width: [2.35, 2.62], height: [3.25, 4.05], wheelbase: [3.9, 5.5], wheelRadius: [0.46, 0.56] },
  },
  {
    kind: 'flatbed', label: 'Flatbed Lumber Rig', category: 'heavy', isTrailerRig: true, massKg: 24800,
    measures: { length: 18.6, width: 2.56, height: 3.15, wheelbase: 4.65, hoodRatio: 0.11, glassRatio: 0.28, wheelRadius: 0.51, wheelWidth: 0.31, groundClearance: 0.32, lampScale: 1.1, paintHex: 0x455a4c, secondaryHex: 0xa67746, seed: 117 },
    curbsidePaintHex: 0x4e754e, curbsideSecondaryHex: 0xc28a46,
    ranges: { length: [14.8, 21.0], width: [2.35, 2.62], height: [2.65, 3.65], wheelbase: [3.9, 5.5], wheelRadius: [0.46, 0.56] },
  },
  {
    kind: 'motorcycle', label: 'Sport Motorcycle', category: 'two_wheel', isTrailerRig: false, massKg: 235,
    measures: { length: 2.15, width: 0.78, height: 1.52, wheelbase: 1.46, hoodRatio: 0.22, glassRatio: 0.22, wheelRadius: 0.31, wheelWidth: 0.16, groundClearance: 0.14, lampScale: 1.0, paintHex: 0xb92222, secondaryHex: 0x1d232c, seed: 118 },
    curbsidePaintHex: 0xd93829, curbsideSecondaryHex: 0xf4eee4,
    ranges: { length: [1.85, 2.55], width: [0.66, 0.96], height: [1.28, 1.72], wheelbase: [1.25, 1.80], wheelRadius: [0.27, 0.37] },
  },
];

export const VEHICLE_PRESET_MAP = new Map<VehicleKind, VehiclePreset>(
  VEHICLE_PRESETS.map((p) => [p.kind, p]),
);

const REALISTIC_SWATCHES = [
  0x2c4768, 0x3b4d5e, 0x7b292e, 0x8f3a1f, 0x354d40, 0x262d38, 0x6b7280, 0xd8dee6, 0xc9b99b, 0x4c3f59,
];
const CURBSIDE_SWATCHES = [
  0xc94238, 0x2f7eb0, 0xd99626, 0x3b8560, 0xde6928, 0x5c4f8a, 0x3c4c63, 0xe8dfd0,
];

export function getPreset(kind: VehicleKind): VehiclePreset {
  return VEHICLE_PRESET_MAP.get(kind) ?? VEHICLE_PRESETS[1];
}

export function clampVehicleMeasures(kind: VehicleKind, raw: Partial<VehicleMeasures>, look: VehicleLook = 'realistic'): VehicleMeasures {
  const preset = getPreset(kind);
  const d = preset.measures;
  const r = preset.ranges;
  const length = clamp(raw.length ?? d.length, r.length[0], r.length[1]);
  const width = clamp(raw.width ?? d.width, r.width[0], r.width[1]);
  const height = clamp(raw.height ?? d.height, r.height[0], r.height[1]);
  const wheelbaseMax = preset.isTrailerRig ? r.wheelbase[1] : Math.min(r.wheelbase[1], length * 0.80);
  const wheelbase = clamp(raw.wheelbase ?? d.wheelbase, r.wheelbase[0], wheelbaseMax);
  const wheelRadiusMax = Math.min(r.wheelRadius[1], height * 0.32);
  const wheelRadius = clamp(raw.wheelRadius ?? d.wheelRadius, r.wheelRadius[0], wheelRadiusMax);
  const defaultPaint = look === 'curbside' ? preset.curbsidePaintHex : d.paintHex;
  const defaultSec = look === 'curbside' ? preset.curbsideSecondaryHex : d.secondaryHex;
  return {
    length,
    width,
    height,
    wheelbase,
    hoodRatio: clamp(raw.hoodRatio ?? d.hoodRatio, 0.06, 0.44),
    glassRatio: clamp(raw.glassRatio ?? d.glassRatio, 0.18, 0.50),
    wheelRadius,
    wheelWidth: clamp(raw.wheelWidth ?? d.wheelWidth, 0.12, 0.40),
    groundClearance: clamp(raw.groundClearance ?? d.groundClearance, 0.10, Math.min(0.45, wheelRadius * 0.85)),
    lampScale: clamp(raw.lampScale ?? d.lampScale, 0.55, 1.65),
    paintHex: raw.paintHex ?? defaultPaint,
    secondaryHex: raw.secondaryHex ?? defaultSec,
    seed: Math.floor(raw.seed ?? d.seed),
  };
}

/** Roll deterministic variation around a class preset from an integer seed. */
export function rollVehicleMeasures(kind: VehicleKind, seed: number, look: VehicleLook = 'realistic'): VehicleMeasures {
  const preset = getPreset(kind);
  const rng = seededRng(seed ^ (kind.length * 2654435761));
  const d = preset.measures;
  const pal = look === 'curbside' ? CURBSIDE_SWATCHES : REALISTIC_SWATCHES;
  const j = (span: number) => 1 + (rng() * 2 - 1) * span;
  const paintHex = kind === 'police' ? d.paintHex : pal[Math.floor(rng() * pal.length)];
  return clampVehicleMeasures(kind, {
    length: lerp(d.length * 0.94, d.length * 1.06, rng()),
    width: d.width * j(0.03),
    height: d.height * j(0.045),
    wheelbase: d.wheelbase * j(0.04),
    hoodRatio: d.hoodRatio * j(0.08),
    glassRatio: d.glassRatio * j(0.06),
    wheelRadius: d.wheelRadius * j(0.05),
    wheelWidth: d.wheelWidth * j(0.05),
    groundClearance: d.groundClearance * j(0.08),
    lampScale: lerp(0.85, 1.25, rng()),
    paintHex,
    secondaryHex: look === 'curbside' ? preset.curbsideSecondaryHex : d.secondaryHex,
    seed,
  }, look);
}

/** Convert sRGB 24-bit hex to linear RGB `[0..1]`. */
export function hexToLinear(hex: number): [number, number, number] {
  const s = (c: number) => {
    const v = clamp(c / 255, 0, 1);
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return [s((hex >> 16) & 0xff), s((hex >> 8) & 0xff), s(hex & 0xff)];
}

/** Slightly adjust a 24-bit RGB color for Curbside's bolder painted aesthetic. */
export function stylizeCurbsideHex(hex: number): number {
  let r = (hex >> 16) & 0xff;
  let g = (hex >> 8) & 0xff;
  let b = hex & 0xff;
  const avg = (r + g + b) / 3;
  r = Math.round(clamp(avg + (r - avg) * 1.28 + 10, 0, 255));
  g = Math.round(clamp(avg + (g - avg) * 1.28 + 8, 0, 255));
  b = Math.round(clamp(avg + (b - avg) * 1.28 + 6, 0, 255));
  return (r << 16) | (g << 8) | b;
}
