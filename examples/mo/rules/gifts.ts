/**
 * The thirteen prototype gifts of Mơ (tales & both sides of her family) and pair synergies.
 * Pure TypeScript (no Three.js / DOM imports).
 * Figures from tales are story characters only — never worshipped or shrines.
 */
import type { GiftId } from './types';

export interface GiftDef {
  readonly id: GiftId;
  readonly from: string;
  readonly name: string;
  readonly short: string;
}

export const MO_GIFTS: readonly GiftDef[] = [
  { id: 'twoAsOne', from: 'Hai Bà Trưng', name: 'Two as One', short: 'A shadow repeats every 3rd hit.' },
  { id: 'warDrum', from: 'Hai Bà Trưng', name: 'War Drum', short: 'Fast clears power up next hits.' },
  { id: 'turtleClaw', from: 'Kim Quy', name: "Turtle's Claw", short: 'Hat throws split into three.' },
  { id: 'shell', from: 'Kim Quy', name: 'Shell', short: 'Block the first hit in each room.' },
  { id: 'risingWater', from: 'Thủy Tinh (sea king of the tale)', name: 'Rising Water', short: 'Dashes leave a pushing wave.' },
  { id: 'undertow', from: 'Thủy Tinh (sea king of the tale)', name: 'Undertow', short: 'Slowed enemies pull together.' },
  { id: 'banyanLeaf', from: 'Chú Cuội', name: 'Banyan Leaf', short: 'Heal a little after each room.' },
  { id: 'tallTale', from: 'Chú Cuội', name: 'Tall Tale', short: 'Dashes leave a decoy double.' },
  { id: 'eatFirst', from: 'Bà ngoại', name: 'Eat First', short: 'Next gift is one step stronger.' },
  { id: 'knowThatName', from: 'Bà ngoại', name: 'I Know That Name', short: 'Roll Call cannot take letters.' },
  { id: 'hisWatch', from: 'Ông ngoại', name: 'His Watch', short: 'A last-moment dodge slows everything briefly.' },
  { id: 'porchLight', from: 'Nana', name: 'Porch Light', short: 'Once a night, stand back up with 25 health.' },
  { id: 'walkItOff', from: 'Paps', name: 'Walk It Off', short: 'Recover part of each hit over 4 s while moving.' },
] as const;

export const GIFT_BY_ID: Record<GiftId, GiftDef> = Object.fromEntries(
  MO_GIFTS.map((g) => [g.id, g]),
) as Record<GiftId, GiftDef>;

/** Named pair synergy check (e.g. Rising Water + Turtle's Claw -> waves throw hats!). */
export function hasWaveHatSynergy(gifts: readonly GiftId[]): boolean {
  return gifts.includes('risingWater') && gifts.includes('turtleClaw');
}
