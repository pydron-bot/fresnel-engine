/**
 * The 8 dream rooms of Mơ (5 chosen per night from the seed) + the Mirror Girl boss room.
 * Updated for Job 206 c: `chapel` ("Quiet · candles and a bell", always free rest, no gift/sale)
 * and `lantern_street` ("Christmas Eve · paper stars"). Pure TypeScript.
 */
import type { HazardLane, RectObstacle, RoomKind } from './types';
import type { SeededRng } from './rng';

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

export function buildRoomLayout(kind: RoomKind, rng: SeededRng): {
  obstacles: RectObstacle[];
  lanes: HazardLane[];
  message: string;
} {
  const obstacles: RectObstacle[] = [];
  const lanes: HazardLane[] = [];
  if (kind === 'water_puppet_stage') {
    obstacles.push(
      { x: -5.2, z: -3.2, hw: 1.0, hh: 1.0, kind: 'fire' },
      { x: 5.2, z: 3.2, hw: 1.0, hh: 1.0, kind: 'fire' },
      { x: 0, z: -5.6, hw: 2.2, hh: 0.7, kind: 'block' },
    );
    return { obstacles, lanes, message: 'Moon pond — mind the water fires.' };
  }
  if (kind === 'lantern_street') {
    obstacles.push(
      { x: -4.8, z: -1.8, hw: 0.7, hh: 1.6, kind: 'block' },
      { x: 4.8, z: 1.8, hw: 0.7, hh: 1.6, kind: 'block' },
    );
    return { obstacles, lanes, message: 'Christmas Eve — paper stars glow over quiet gates.' };
  }
  if (kind === 'giant_kitchen') {
    obstacles.push(
      { x: -3.5, z: -2.2, hw: 2.0, hh: 1.2, kind: 'steam' },
      { x: 3.6, z: 2.0, hw: 2.1, hh: 1.3, kind: 'steam' },
      { x: 0, z: 0.2, hw: 1.1, hh: 0.7, kind: 'block' },
    );
    return { obstacles, lanes, message: 'Giant kitchen — steam rises and hides the floor.' };
  }
  if (kind === 'classroom') {
    for (const dx of [-7.5, 7.5]) {
      for (const dz of [-3.6, 3.2]) {
        obstacles.push({ x: dx, z: dz, hw: 0.92, hh: 0.45, kind: 'desk' });
      }
    }
    return { obstacles, lanes, message: 'Endless classroom — weave between the desks.' };
  }
  if (kind === 'motorbike_river') {
    lanes.push(
      { z: -2.6, speed: 7.2, x: rng.range(-10, 0), halfLen: 1.5, halfWidth: 0.65 },
      { z: 0.4, speed: -8.0, x: rng.range(0, 10), halfLen: 1.5, halfWidth: 0.65 },
      { z: 3.3, speed: 6.8, x: rng.range(-10, 5), halfLen: 1.5, halfWidth: 0.65 },
    );
    return { obstacles, lanes, message: 'Motorbike river — time the headlights.' };
  }
  if (kind === 'morning_market') {
    obstacles.push(
      { x: -3.8, z: -1.6, hw: 1.6, hh: 1.0, kind: 'awning', hp: 1, fallen: false },
      { x: 3.8, z: 1.5, hw: 1.6, hh: 1.0, kind: 'awning', hp: 1, fallen: false },
    );
    return { obstacles, lanes, message: '4 AM market — hit awnings to drop them on troubles.' };
  }
  if (kind === 'chapel') {
    obstacles.push({ x: 0, z: -4.4, hw: 2.0, hh: 0.9, kind: 'block' });
    return { obstacles, lanes, message: 'Quiet — candles and a bell. Sit and rest a moment.' };
  }
  if (kind === 'laughing_pavilion') {
    obstacles.push({ x: 0, z: -3.6, hw: 1.3, hh: 0.9, kind: 'block' });
    return { obstacles, lanes, message: 'Chú Tễu grins: "Take a breath before the mirror."' };
  }
  // mirror_stage
  return { obstacles, lanes, message: 'Con Nhà Người Ta steps forward.' };
}
