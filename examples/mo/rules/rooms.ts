/**
 * The 8 dream rooms of Mơ (5 chosen per night from the seed) + the Mirror Girl boss room.
 * Uses pure-data piece assembly (`./pieces.ts`) for Job 207 a so the pond is `44 × 28 m` (4–6 of 10 pieces)
 * and gray fight rooms are `40 × 26 m` (2–3 pieces each). Pure TypeScript.
 */
import { assembleRoomFromPieces, type AssembledRoom } from './pieces';
import type { SeededRng } from './rng';
import type { RoomKind } from './types';

export interface RoomDef {
  readonly id: RoomKind;
  readonly label: string;
  readonly subtitle: string;
  readonly fight: boolean;
}

export const ALL_NIGHT_ROOMS: readonly RoomKind[] = [
  'water_puppet_stage',
  'lantern_street',
  'giant_kitchen',
  'classroom',
  'motorbike_river',
  'morning_market',
  'chapel',
  'laughing_pavilion',
] as const;

export const ROOM_DEFS: Record<RoomKind, RoomDef> = {
  water_puppet_stage: { id: 'water_puppet_stage', label: 'Water Puppet Stage', subtitle: 'Moon pond · water fires', fight: true },
  lantern_street: { id: 'lantern_street', label: 'Lantern Street', subtitle: 'Christmas Eve · paper stars', fight: true },
  giant_kitchen: { id: 'giant_kitchen', label: 'Giant Kitchen', subtitle: 'Steam hides the floor', fight: true },
  classroom: { id: 'classroom', label: 'Endless Classroom', subtitle: 'Rows of desks', fight: true },
  motorbike_river: { id: 'motorbike_river', label: 'Motorbike River', subtitle: 'Time the headlights', fight: true },
  morning_market: { id: 'morning_market', label: '4 AM Market', subtitle: 'Cut the awnings down', fight: true },
  chapel: { id: 'chapel', label: 'The Chapel', subtitle: 'Quiet · candles and a bell', fight: false },
  laughing_pavilion: { id: 'laughing_pavilion', label: 'Laughing Pavilion', subtitle: 'Calm · Chú Tễu trades', fight: false },
  mirror_stage: { id: 'mirror_stage', label: 'The Mirror', subtitle: 'Con Nhà Người Ta', fight: true },
};

/** Select 5 distinct rooms from the 8 (safe teaching room first; >= 3 fight rooms; mirror_stage at end). */
export function generateRoomOrder(rng: SeededRng): RoomKind[] {
  const openerPool = rng.shuffle<RoomKind>(['water_puppet_stage', 'lantern_street', 'classroom']);
  const first = openerPool[0];
  const restFight = rng.shuffle(ALL_NIGHT_ROOMS.filter((id) => ROOM_DEFS[id].fight && id !== first));
  const calmPool = rng.shuffle(ALL_NIGHT_ROOMS.filter((id) => !ROOM_DEFS[id].fight));
  const chosen: RoomKind[] = [first, restFight[0]];
  if (rng.next() < 0.75) {
    chosen.push(calmPool[0], restFight[1], restFight[2]);
  } else {
    chosen.push(restFight[1], calmPool[0], restFight[2]);
  }
  chosen.push('mirror_stage');
  return chosen;
}

export function buildRoomLayout(kind: RoomKind, rng: SeededRng): AssembledRoom {
  return assembleRoomFromPieces(kind, rng);
}
