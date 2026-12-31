import { validateHistory, type Historic } from './history';
import { countFor, measured, metricLimits } from './metric';
import type { Steps } from '../../core/steps';

export type Point = [number, number, number];
export interface BuildingBox {
  min: Point;
  max: Point;
}
export type Elevation = 0 | 1 | 2 | 3;
export interface Opening {
  side: Elevation;
  floor: number;
  bay: number;
  door: boolean;
  left: number;
  right: number;
  bottom: number;
  top: number;
}
export interface HouseLayout {
  width: number;
  depth: number;
  height: number;
  floor: BuildingBox;
  walls: BuildingBox[];
  openings: Opening[];
  sides: { side: Elevation; length: number; bays: number; pitch: number }[];
}
export interface CottageRecipe extends Historic {
  spacing?: number;
  seed: number;
  width: number;
  depth: number;
  floors: 1 | 2;
  floorHeight: number;
  rise: number;
  overhang: number;
  bays: number;
  pattern: 'plain' | 'braces' | 'cross';
  chimney: boolean;
  wear: number;
}

export const cottageLimits = {
  seed: [0, 4294967295, 1],
  width: [6, 12, 0.1],
  depth: [4.8, 9, 0.1],
  floors: [1, 2, 1],
  floorHeight: [2.6, 3.5, 0.05],
  rise: [1.5, 4.2, 0.05],
  overhang: [0.24, 0.65, 0.01],
  bays: [3, 5, 1],
  wear: [0, 1, 0.01],
} as const;
const defaults: CottageRecipe = {
  seed: 7,
  width: 8.4,
  depth: 6.48,
  floors: 1,
  floorHeight: 2.78,
  rise: 3.05,
  overhang: 0.48,
  bays: 3,
  pattern: 'braces',
  chimney: true,
  wear: 0.24,
};
export function cottageRecipe(input: Partial<CottageRecipe> = {}): CottageRecipe {
  const r = { ...defaults };
  for (const [key, v] of Object.entries(input)) {
    if (key === 'history') {
      validateHistory(input.history!);
      r.history = { ...input.history! };
      continue;
    }
    if (key === 'spacing') {
      if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) throw Error('Invalid spacing');
      r.spacing = v;
      continue;
    }
    if (!Object.hasOwn(defaults, key)) throw Error('Unknown cottage setting ' + key);
    if (key === 'pattern') {
      if (!['braces', 'plain', 'cross'].includes(v as string)) throw Error('Invalid timber pattern');
    } else if (key === 'chimney') {
      if (typeof v !== 'boolean') throw Error('Invalid chimney');
    } else {
      const [lo, hi, step] = (input.spacing ? { ...cottageLimits, ...metricLimits('cottage') } : cottageLimits)[
        key as keyof typeof cottageLimits
      ];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi || (step === 1 && !Number.isInteger(v)))
        throw Error('Invalid cottage ' + key);
    }
    Object.assign(r, { [key]: v });
  }
  return r.spacing ? measured(r) : r;
}
// Counter-based variation keeps the shutters unchanged when the stack is removed.
export function sample(seed: number, slot: number) {
  let x = (seed + Math.imul(slot + 1, 0x9e3779b9)) | 0;
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
  return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
}
// Local x runs left to right from outdoors, positive z points out.
export function frame(w: number, d: number, s: Elevation) {
  return (x: number, y: number, z = 0): Point => {
    switch (s) {
      case 0:
        return [x, y, d / 2 + z];
      case 1:
        return [w / 2 + z, y, -x];
      case 2:
        return [-x, y, -d / 2 - z];
      case 3:
        return [-w / 2 - z, y, x];
    }
  };
}
export const thickness = 0.16;
export function* timberPlan(r: CottageRecipe): Steps<HouseLayout> {
  const { width: w, depth: d, floorHeight: h } = r;
  const height = h * r.floors;
  const layout: HouseLayout = {
    width: w,
    depth: d,
    height,
    floor: { min: [-w / 2, -0.22, -d / 2], max: [w / 2, 0, d / 2] },
    walls: [],
    openings: [],
    sides: [],
  };
  for (const side of [0, 1, 2, 3] as const) {
    const length = side % 2 ? d : w,
      bays = r.spacing ? (side % 2 ? countFor(r, length) : r.bays) : side % 2 ? Math.floor(d / 2) : r.bays,
      pitch = length / bays;
    layout.sides.push({ side, length, bays, pitch });
    const toWorld = frame(w, d, side);
    const wall = (lo: number, hi: number) => {
      const a = toWorld(lo, 0, -thickness),
        b = toWorld(hi, height);
      layout.walls.push({
        min: [Math.min(a[0], b[0]), 0, Math.min(a[2], b[2])],
        max: [Math.max(a[0], b[0]), height, Math.max(a[2], b[2])],
      });
    };
    for (let floor = 0; floor < r.floors; floor++)
      for (let bay = 0; bay < bays; bay++) {
        const door = !floor && !side && bay === Math.floor(bays / 2);
        const x = (bay + 0.5) * pitch - length / 2;
        const half = door ? 0.48 : r.spacing ? 0.49 : Math.min(0.53, (pitch - 0.34) * 0.29);
        const bottom = floor * h + (door ? 0 : 0.87);
        const top = floor * h + (door ? 2.16 : Math.min(2.16, h - 0.52));
        layout.openings.push({ door, side, floor, bay, left: x - half, right: x + half, bottom, top });
        if (door) {
          wall(-length / 2, x - half);
          wall(x + half, length / 2);
        }
      }
    if (side) wall(-length / 2 + (side % 2 ? thickness : 0), length / 2 - (side % 2 ? thickness : 0));
    yield 'wall openings';
  }
  return layout;
}

export function roofProfile(r: CottageRecipe) {
  const half = r.depth / 2 + r.overhang;
  const peak = r.floors * r.floorHeight + r.rise;
  const y = (z: number) => peak - (r.rise * Math.abs(z)) / half;
  // Keep the flue on the rear slope. Leave room beside the ridge for its coping.
  const side = sample(r.seed, 820) < 0.5 ? 1 : -1;
  const stack = r.chimney
    ? {
        x: side * r.width * (0.22 + 0.12 * sample(r.seed, 821)),
        z: -0.66 - 0.53 * sample(r.seed, 822),
        half: 0.3,
        top: peak + 0.68 + 0.36 * sample(r.seed, 823),
      }
    : undefined;
  return { half, peak, y, stack };
}
