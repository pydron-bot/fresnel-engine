import type { HandPose, WearPlace } from '../../../src/kits/characters/dress';
import { parseProjectRef } from '../../../src/experimental/projectManifest';
import type { Triple } from '../../../src/experimental/scene';

export type Place = WearPlace | 'handL' | 'handR';
export const places: Record<Place, string> = {
  crown: 'Crown', eyes: 'Eyes', neck: 'Neck', back: 'Back',
  hipL: 'Left hip', belt: 'Belt', hipR: 'Right hip', handL: 'Left hand', handR: 'Right hand',
};
export const poses: HandPose[] = ['relaxed', 'open', 'hold', 'fist', 'pinch', 'point'];
export interface Accessory {
  model?: string;
  offset: Triple;
  degrees: Triple;
  scale: number;
  pose?: HandPose;
}
export type Outfit = Partial<Record<Place, Accessory>>;
export const side = (key: Place) => key === 'handL' ? 'L' : key === 'handR' ? 'R' : undefined;
export function fresh(model?: string): Accessory {
  return { ...(model && { model }), offset: [0, 0, 0], degrees: [0, 0, 0], scale: 1 };
}

function triple(v: Triple, limit: number) {
  return Array.isArray(v) && v.length === 3 && v.every(x => Number.isFinite(x) && Math.abs(x) <= limit);
}

export function checkOutfit(outfit: Outfit) {
  if (!outfit || typeof outfit !== 'object' || Array.isArray(outfit)) throw Error('Invalid outfit.');
  for (const [id, a] of Object.entries(outfit)) {
    if (!Object.hasOwn(places, id) || !a || !triple(a.offset, 5) || !triple(a.degrees, 360) ||
        !Number.isFinite(a.scale) || a.scale < .001 || a.scale > 100 ||
        (a.model !== undefined && (typeof a.model !== 'string' || parseProjectRef(a.model)?.kind !== 'model')) ||
        (a.pose !== undefined && (!side(id as Place) || !poses.includes(a.pose))) ||
        (!a.pose && !a.model))
      throw Error('Check the model, hand pose and fit in Dress.');
  }
}
