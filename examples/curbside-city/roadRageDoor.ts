/**
 * v6.6.1: a road-rager comes for the player (1:1 original `game/scenes/draggedOut.ts`'s rager and
 * `systems/npcActs.ts`'s numbers). A traffic driver the player hit into a rage (`TrafficSystem.damageAgent` →
 * `rageTimer`) chases them; within {@link RAGE_REACH} of a player standing on foot, or of the player's car stood
 * still ({@link DOOR_STILL} for {@link STOPPED_FOR} s), they may pull up and get out (`rageGoesForDoor`, one try
 * per rager every {@link RAGE_RETRY} s). On foot they square up at once. At the wheel they run for the driver's
 * door: there a beat ({@link YANK_AFTER}) to floor it, then the yank: the player is thrown out on the ground
 * ({@link DRAG_THROW} m/s, down {@link DRAG_STUN} s), and the rager fights them or shouts and goes
 * (`dragOutcome`). Not a police car, not a bike, not a car that's wrecked.
 *
 * Deviation: the original's third outcome, the rager driving off in the player's car ('steal'), is a fight here
 * (Fresnel has no hand-over of the player's car to an NPC driver yet); the rager's own car is left in the lane with
 * its hazards on (the original holds it, then the rager walks back to it).
 */
import type { CurbsideDriverTrait } from './trafficProfile';

/** A road-rager goes for the door from within this far of the player (or the player's car), m. */
export const RAGE_REACH = 16;
/** A rager that let it go may try again after this long, s. */
export const RAGE_RETRY = 20;
/** The player's car counts as stood still below this speed, m/s… */
export const DOOR_STILL = 2.2;
/** …for this long, s. */
export const STOPPED_FOR = 1.2;
/** At the door within this, m. */
export const AT_DOOR = 1.1;
/** A beat at the door to floor it and get away, s. */
export const YANK_AFTER = 0.7;
/** Never got there (blocked, the long way round): given up after this long, s. */
export const RUN_FOR = 9;
/** The yank throws the player out this fast (m/s) and down this long (s). */
export const DRAG_THROW = 3.2;
export const DRAG_STUN = 1.8;
/** Running to the door, m/s (the original's fighter run). */
export const RAGER_RUN = 4.6;

/** Of the ragers who stop: how many go for the door, by temper (original `RAGE_DOOR`). */
const RAGE_DOOR: Record<CurbsideDriverTrait, number> = { hothead: 0.9, speeder: 0.7, normal: 0.55, cautious: 0.15, distracted: 0.3 };
/** What a rager does once they've got the player out: [steal, fight] (rest shout), by temper (original `RAGE`). */
const RAGE_ODDS: Record<CurbsideDriverTrait, readonly [number, number]> = {
  hothead: [0.35, 0.45],
  speeder: [0.4, 0.25],
  normal: [0.2, 0.35],
  cautious: [0.05, 0.15],
  distracted: [0.15, 0.25],
};

const traitOf = (trait: string | undefined): CurbsideDriverTrait =>
  trait && trait in RAGE_DOOR ? (trait as CurbsideDriverTrait) : 'normal';

/** Does a rager with this temper go for the player (roll in [0, 1))? */
export function rageGoesForDoor(trait: string | undefined, roll: number): boolean {
  return roll < RAGE_DOOR[traitOf(trait)];
}

/** What the rager does at the player: fists, or shouts and goes (the original's 'steal' share fights here). */
export function rageDragOutcome(trait: string | undefined, roll: number): 'fight' | 'shout' {
  const [steal, fight] = RAGE_ODDS[traitOf(trait)];
  return roll < steal + fight ? 'fight' : 'shout';
}

/** A rager on their way to the player's door. */
export interface RagerRun {
  pedId: number;
  outcome: 'fight' | 'shout';
  /** Seconds running; seconds at the door. */
  running: number;
  atDoor: number;
}

/** Bookkeeping of who has tried (per traffic agent) and how long the player's car has stood still. */
export class RoadRageDoor {
  /** The player's car has been still this long, s (on foot: always ready). */
  still = 0;
  run: RagerRun | null = null;
  private scan = 0;
  private readonly tried = new WeakMap<object, number>();
  /** The rolls (who goes for the door, what they do there): injectable for tests. */
  rand: () => number = Math.random;
  /** How each one ended (tests). */
  readonly ended = { yanked: 0, onFoot: 0, gaveUp: 0 };

  /** Advance the stand-still clock and the scan; true when it's time to look for a rager. */
  tick(dt: number, inCar: boolean, carSpeed: number): boolean {
    this.still = !inCar ? STOPPED_FOR : Math.abs(carSpeed) < DOOR_STILL ? this.still + dt : 0;
    if ((this.scan -= dt) > 0 || this.run) return false;
    this.scan = 0.5;
    return this.still >= STOPPED_FOR;
  }

  /** May this rager try now (marks the try)? */
  tryRager(agent: object, now: number): boolean {
    if (now < (this.tried.get(agent) ?? -Infinity)) return false;
    this.tried.set(agent, now + RAGE_RETRY);
    return true;
  }
}
