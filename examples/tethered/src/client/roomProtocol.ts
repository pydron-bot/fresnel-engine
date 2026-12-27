import type { Match, MatchOptions } from '../sim/match.ts';
import type { Input } from '../sim/world.ts';

export const ROOM_PROTOCOL = 1;
export const ROOM_LEAD = 5;
export const validRoomName = (name: string) => /^[A-Za-z0-9_-]{1,32}$/.test(name);

export type RoomFrame = {
  type: 'frame';
  tick: number;
  inputs: [Input, Input];
  check?: string;
};
export type RoomNotice =
  | { type: 'pilot'; profile: import('./quick.ts').Pilot; key?: string }
  | { type: 'waiting' }
  | { type: 'start'; team: 0 | 1; map: string; arenaCheck: string; seed: number }
  | RoomFrame;

export function roomOptions(team: number, map: string, seed: number): MatchOptions {
  return { map, seed, difficulty: 'normal', paired: true, humanTeam: team, humanRole: 0, humanLoadout: 0 };
}

// Only controls cross this boundary. Player slots, positions, team assignment,
// scores, the seed and the simulation clock all belong to the server.
const held = ['jump', 'crouch', 'fire', 'alt', 'ads', 'reload', 'throw', 'throwAlt'] as const;
export function parseControls(value: unknown): Input | null {
  if (!value || typeof value !== 'object') return null;
  const input = value as Input;
  const finite = (n: number, max: number) => Number.isFinite(n) && Math.abs(n) <= max;
  if (
    !finite(input.mx, 1) ||
    !finite(input.mz, 1) ||
    !finite(input.yaw, 1e6) ||
    !finite(input.pitch, Math.PI / 2) ||
    !Number.isInteger(input.dodge) ||
    input.dodge < 0 ||
    input.dodge > 4 ||
    !Number.isInteger(input.weapon) ||
    input.weapon < -1 ||
    input.weapon > 7 ||
    held.some((k) => typeof input[k] !== 'boolean') ||
    (input.use !== undefined && typeof input.use !== 'boolean') ||
    (input.ability !== undefined && typeof input.ability !== 'boolean')
  )
    return null;
  return {
    mx: input.mx,
    mz: input.mz,
    yaw: input.yaw,
    pitch: input.pitch,
    dodge: input.dodge,
    weapon: input.weapon,
    jump: input.jump,
    crouch: input.crouch,
    fire: input.fire,
    alt: input.alt,
    ads: input.ads,
    reload: input.reload,
    throw: input.throw,
    throwAlt: input.throwAlt,
    use: !!input.use,
    ability: !!input.ability,
  };
}

// Coarse checkpoints avoid failing on insignificant floating point differences.
export function roomCheck(match: Match) {
  const w = match.world;
  return JSON.stringify([
    w.tick,
    w.score,
    w.over,
    w.winner,
    w.shutters.map((s) => [s.closed, s.hp]),
    w.vehicles.map((v) => [v.driver, v.gunner, Math.round(v.health)]),
    w.players.map((p) => [
      Math.round(100 * p.pos.x),
      Math.round(100 * p.pos.y),
      Math.round(100 * p.pos.z),
      p.alive,
      Math.round(p.health),
      p.weapon,
      p.ammo[p.weapon],
      p.kills,
      p.deaths,
    ]),
  ]);
}
