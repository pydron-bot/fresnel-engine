import type { Design, Kind } from './parcel';
import type { CottageRecipe } from './layout';

// Only individually authored designs opt in. No pitch means the original recipe,
// including the small fixed lot ranges used by procedural streets and towns.
export interface Spacing {
  spacing?: number;
  equipmentSpacing?: number;
  dockSpacing?: number;
}
type Form = (CottageRecipe & { kind?: 'cottage' }) | Design;
type Style = Kind | 'cottage';
// Minimum and maximum shell dimensions, then minimum centre distances.
const sizes: Record<Style, readonly [number, number, number, number, number]> = {
  cottage: [6, 14, 4.8, 11, 2.2],
  keys: [8, 18, 7, 16, 2.5],
  shop: [8, 24, 7, 18, 2.45],
  brick: [6, 30, 6, 24, 1.95],
  apartments: [12, 60, 10, 36, 2.8],
  tower: [22, 48, 22, 46, 2.55],
  stone: [22, 42, 22, 40, 2.25],
  factory: [30, 84, 20, 54, 5],
  motel: [13, 54, 7, 19, 4.1],
  fuel: [10, 38, 6, 22, 2.65],
  diner: [9, 32, 6, 16, 2.45],
  hotel: [12, 38, 10, 26, 2.7],
  row: [5.5, 12, 7, 21, 2.05],
  church: [7, 18, 10, 36, 2.8],
  cabin: [6, 17, 6, 18, 2.4],
  garage: [34, 72, 36, 64, 4.5],
};
export function metricLimits(style: Style) {
  const [l, r, b, t, min] = sizes[style];
  const step = style === 'cottage' ? 0.1 : 0.5;
  return {
    width: [l, r, step],
    depth: [b, t, step],
    bays: [style === 'cottage' ? 2 : 1, Math.floor(r / min), 1],
  } as const;
}
export function countFor(r: Form, length: number) {
  const min = sizes[r.kind ?? 'cottage'][4];
  return Math.max(
    1,
    Math.min(Math.floor((length + 1e-6) / min), Math.round(length / (r.spacing ?? r.width / r.bays))),
  );
}
export function frontLength(r: Form) {
  return (r.kind === 'shop' || r.kind === 'keys') && r.footprint === 'corner' ? r.width * 0.615 : r.width;
}
// Pitch stays continuous across half-metre steps, even if a count rounds or hits
// the wall's capacity. Explicit count edits and locks establish a new pitch.
export function measured<R extends Form>(input: R, locks: ReadonlySet<string> = new Set(), key = ''): R {
  const r = { ...input };
  const length = frontLength(r);
  const pitch = (old: number | undefined, field: string, n: number, w: number) =>
    !old || key === field || locks.has(field) ? w / n : old;
  r.spacing = pitch(r.spacing, 'bays', r.bays, length);
  r.bays = countFor(r, length);
  if (r.kind === 'cottage' || !r.kind) r.bays = Math.max(2, r.bays);
  if (key === 'bays' || locks.has('bays')) r.spacing = length / r.bays;
  if (r.kind === 'factory') {
    r.dockSpacing = pitch(r.dockSpacing, 'docks', r.docks + 1, r.width);
    r.docks = Math.max(1, Math.min(12, Math.floor(r.width / 5) - 1, Math.round(r.width / r.dockSpacing) - 1));
  }
  if (r.kind === 'tower' || r.kind === 'stone' || r.kind === 'brick' || r.kind === 'apartments') {
    const roof =
      r.kind === 'tower' || r.kind === 'stone' ? (r.width - 2 * (1.4 + r.setbacks * 1.5) - 0.9) * 0.7 : r.width;
    if (r.machines) {
      r.equipmentSpacing = pitch(r.equipmentSpacing, 'machines', r.machines, r.width);
      r.machines = Math.max(1, Math.min(8, Math.floor(roof / 2.3), Math.round(r.width / r.equipmentSpacing)));
    } else delete r.equipmentSpacing;
  }
  return r;
}
export const balconyGroups = (width: number) => Math.max(2, 2 * Math.floor(width / 20));

export function paneWidth(r: Design, ground: boolean, shed = false) {
  switch (r.kind) {
    case 'motel': return 1.62;
    case 'fuel': return 2.12;
    case 'diner': return 1.96;
    case 'hotel': return 1.62;
    case 'row': return 1.15;
    case 'church': return 1.27;
    case 'cabin': return 1.28;
    case 'brick':
      return 1.36;
    case 'apartments':
      return 2.35;
    case 'keys':
      return 1.25;
    case 'shop':
      return ground ? 2.12 : 1.4;
    case 'factory':
      return shed ? 2.34 : 4.07;
    case 'stone':
      return 1.38;
    case 'tower':
      return 2.16;
    default:
      throw Error('No windows on an open deck');
  }
}
