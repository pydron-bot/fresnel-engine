import type { GameEvent } from '../tethered/src/sim/world';

export const length = 6;
export const breaks = ['shield', 'armour', 'wall'] as const;
export type Break = (typeof breaks)[number];
export const at = 3.2;
export const target = { x: -14, y: 1.18, z: 6.5 };
// One camera track along the clear side of cover towards Rift's west pillar.
const track = [
  [0, -2, 6.2],
  [1, -3.8, 6.6],
  [2, -5.7, 6.3],
  [3, -7.7, 6.5],
  [4, -7.7, 6.5],
  [6, -8.4, 6.4],
];
export function approach(t: number) {
  const end = track.findIndex((row) => row[0] > t);
  const i = end < 0 ? track.length - 1 : Math.max(1, end);
  const [a, x, z] = track[i - 1],
    [b, bx, bz] = track[i];
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return { x: x + (bx - x) * u, y: 0, z: z + (bz - z) * u };
}
export function event(kind: Break, attacker: number, victim: number): GameEvent {
  if (kind === 'wall')
    return { type: 'impact', pos: { x: -21.98, y: 1.4, z: 7.85 }, normal: { x: 1, y: 0, z: 0 }, weapon: 0 };
  return { type: 'hit', attacker, victim, damage: 26, head: false, kind: 'carbine', broke: kind };
}
export const cues = [
  { name: 'Engine', start: 0, end: length, x: -6, z: 3, loud: 92, matters: 0 },
  { name: 'Ally ping', start: 2.55, end: 3.72, x: -9, z: 8, loud: 74, matters: 0.72 },
  { name: 'Capture warning', start: 2.94, end: 4.2, x: -14, z: 6.5, loud: 77, matters: 1 },
  { name: 'Impact', start: at, end: 3.74, x: -8, z: 6, loud: 101, matters: 0.44 },
];
