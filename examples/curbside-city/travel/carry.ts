/**
 * Everything that goes over with the player when the road goes on into the next place (`main.ts` hands one session's
 * to the other between two frames). Places are already the next map's: a link's roads run the same way on both, so
 * going over is one move, the same for the car, the cars round it and the camera ({@link moved}).
 */
import type { WeatherState } from '../../../src/world/weatherCycle';
import type { CameraCarry } from '../curbsideCamera';
import type { GameCameraRig } from '../../../src/index';
import type { ArrivingCar, TrafficAgent, TrafficSystem } from '../../../src/kits/urban/index';
import type { Handoff } from '../crossing';
import type { CurbsideSettings } from '../parityUi';
import { placeFor } from '../places/index';
import { linksOf } from './links';

/** A police car after them. */
export interface CarriedUnit {
  archetype: string;
  paint: number;
  kind: string;
  crew: number;
  health: number;
  x: number;
  z: number;
  heading: number;
  vx: number;
  vz: number;
}

/** How the player comes in by road: from where, and the hour and the weather they bring. */
export interface Arrival {
  from: string;
  hour: number;
  weather: WeatherState;
}

export interface TravelCarry {
  /** The move from the one map's places to the other's, m. */
  dx: number;
  dz: number;
  /** The car or the walker, health, armour, stars, nitro, hour (`crossing.ts`). */
  handoff: Handoff;
  /** The player, on the next map. */
  x: number;
  z: number;
  heading: number;
  /** The car as it moves: every number and switch of its state, places apart. */
  motion: Record<string, number | boolean> | null;
  /** Its damage beyond its health (burst tyres, how it pulls), its wear, and the dirt and water on it. */
  damage: Record<string, number | boolean> | null;
  wear: number;
  film: Record<string, number | boolean> | null;
  /** The wanted level: its heat, its clocks, whether they still see the player. */
  wanted: { numbers: Record<string, number | boolean>; state: string };
  weather: WeatherState;
  overhead: CameraCarry;
  chase: GameCameraRig;
  view: 'overhead' | 'chase' | 'firstPerson';
  /** The weapon in hand and what is left in each. */
  arms: { held: string; ammo: Record<string, number> };
  settings: CurbsideSettings;
  /** The cars in traffic near them. */
  traffic: ArrivingCar[];
  police: CarriedUnit[];
  /** Carried phone dynamic-resolution level so crossings don't bounce canvas size. */
  pacing?: { index: number; patience: number; restoredFor: number | null; cooldown: number };
}

/** Cars this near the player are on the same stretch of road, and in view or about to be, m. */
export const CARRY_WITHIN = 170;
/** So many of them at most, the nearest: the longest queue two lanes hold in that. */
export const CARRIED_CARS = 40;

/** The kinds of car that may be on the road round someone who comes to `map` from one of the places it has a road to. */
export function guestCars(map: string): string[] {
  const near = linksOf(map as Parameters<typeof linksOf>[0]).map((l) => placeFor(l.to).streets);
  return [...new Set(near.flatMap((s) => [...s.traffic.mix.map(([kind]) => kind), ...s.always]))];
}

/** The numbers and switches of `o` (its nested objects are the next map's own). */
export function plain<T extends object>(o: T, not: readonly (keyof T)[] = []): Record<string, number | boolean> {
  const out: Record<string, number | boolean> = {};
  for (const [k, v] of Object.entries(o)) {
    if (not.includes(k as keyof T)) continue;
    if ((typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean') out[k] = v;
  }
  return out;
}

/** Put {@link plain} back into `o`, only what is there and of the same kind. */
export function restorePlain<T extends object>(o: T, from: Record<string, number | boolean>): void {
  const into = o as Record<string, unknown>;
  for (const [k, v] of Object.entries(from)) if (typeof into[k] === typeof v) into[k] = v;
}

/** `cars`, moved over, nearest first, those within {@link CARRY_WITHIN} of (x, z). */
export function moved<T extends { x: number; z: number }>(cars: readonly T[], x: number, z: number, dx: number, dz: number, most = 12): T[] {
  const d2 = (c: T): number => (c.x - x) ** 2 + (c.z - z) ** 2;
  return cars
    .filter((c) => d2(c) < CARRY_WITHIN * CARRY_WITHIN)
    .sort((a, b) => d2(a) - d2(b))
    .slice(0, most)
    .map((c) => ({ ...c, x: c.x + dx, z: c.z + dz }));
}

/** Clear of the player in their new place, m: longer than two cars and what they cover while either driver looks up. */
const ROOM = 30;

/**
 * Every car driving within {@link CARRY_WITHIN} of (x, z), moved (dx, dz) further along a road that repeats itself, the
 * foremost first so each finds its place empty. Whatever then stands where the player comes out drives elsewhere.
 */
export function moveTraffic(traffic: TrafficSystem, x: number, z: number, dx: number, dz: number): void {
  const cars = moved(traffic.agents.filter((a) => !a.away && !a.parked && !a.wrecked).map((agent) => ({ agent, x: agent.x, z: agent.z })), x, z, dx, dz, Infinity)
    .sort((a, b) => (b.x - a.x) * dx + (b.z - a.z) * dz);
  const there = new Set<TrafficAgent>();
  for (const { agent: a, x: ax, z: az } of cars) if (traffic.shift(a, ax, az, a.yaw, a.speed)) there.add(a);
  clearRoom(traffic, x + dx, z + dz, there);
}

/** Send on every car within {@link ROOM} of (x, z) but `those`. */
export function clearRoom(traffic: TrafficSystem, x: number, z: number, those: ReadonlySet<TrafficAgent> = new Set()): void {
  for (const a of traffic.agents) {
    if (a.away || a.parked || a.wrecked || a.sceneLocked || those.has(a) || Math.hypot(a.x - x, a.z - z) > ROOM) continue;
    traffic.recycleAgentNear(a, x, z, 220, 1e7);
  }
}
