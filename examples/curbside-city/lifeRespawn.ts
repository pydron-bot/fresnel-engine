/**
 * 6.7.2: WASTED and BUSTED, and where the player comes back (1:1 original `game/player.ts` `arrest` / `step` /
 * `respawn` and `main.ts` `releasePlayer`, over the engine's `LifeCycleStateMachine` from the story logic):
 *
 *  - BUSTED: the police drag the player out of the car (original `Player.arrest` → `exit()`: beside the driver's
 *    door) and hold them on the ground, cuffed, for {@link DEFAULT_BUSTED_SECONDS} s (`BUSTED_SECONDS`), then
 *    release them ON FOOT on the police station's steps (`releasePlayer`: `player.respawn(station.x, station.z,
 *    station.heading)`). Fresnel shows the haul (the 6.6.1 road-rager door haul: thrown out on the ground for
 *    {@link ARREST_HAUL_SECONDS} s) and then the original's `Arrested` kneel for the rest of the hold.
 *  - WASTED: back ON FOOT (original `Player.respawn`: "always on foot"). Fresnel's place is the hospital's steps
 *    (the original's fresh run starts at the map's spawn; 6.7.x kept the hospital, as asked).
 *  - The car: left where it was (the original's `exit()` leaves it in the street; nothing moves or mends it).
 *
 * Every map: the police station's and hospital's places from the map file, else the map's spawn (a map with neither,
 * like Test Lake).
 */
import { DEFAULT_BUSTED_SECONDS, LifeCycleStateMachine, type LifeCycleSpawns, type LifeTransitionEvent, type SpawnPose } from '../../src/index';

/** Hauled out of the car, on the ground this long before kneeling cuffed (s; the rest of the 3.5 s hold kneels). */
export const ARREST_HAUL_SECONDS = 1.1;

interface Place {
  x: number;
  z: number;
  heading?: number;
}

/** A map's life-cycle places (police and hospital steps; the spawn stands in for a map without them). */
export function curbsideLifeSpawns(places: { spawn?: Place; police?: Place; hospital?: Place }): LifeCycleSpawns {
  const pose = (p: Place | undefined, fallback: SpawnPose): SpawnPose => (p ? { x: p.x, z: p.z, heading: p.heading ?? 0 } : fallback);
  const spawn = pose(places.spawn, { x: 0, z: 0, heading: 0 });
  return { safeHouse: spawn, policeSteps: pose(places.police, spawn), hospitalSteps: pose(places.hospital, spawn) };
}

export type EndKind = 'WASTED' | 'BUSTED';

/** The arrest in progress (and the wasted state), and where each ends. */
export class CurbsideLife {
  readonly machine: LifeCycleStateMachine;
  /** Seconds since the arrest. */
  heldFor = 0;
  /** This arrest dragged them out of a vehicle. */
  pulledOut = false;

  constructor(readonly spawns: LifeCycleSpawns) {
    this.machine = new LifeCycleStateMachine(spawns);
  }

  /** Being held after an arrest (cuffed, nothing hurts, no controls). */
  get inCustody(): boolean {
    return this.machine.phase === 'busted';
  }

  /** Kneeling cuffed (after the haul, if there was one). */
  get kneeling(): boolean {
    return this.inCustody && (!this.pulledOut || this.heldFor >= ARREST_HAUL_SECONDS);
  }

  /** BUSTED. `inVehicle`: pulled out at `door` first (the returned event). Null if already dead or held. */
  arrest(inVehicle: boolean, door: SpawnPose): LifeTransitionEvent | null {
    if (this.machine.phase !== 'alive') return null;
    this.heldFor = 0;
    this.pulledOut = inVehicle;
    return this.machine.triggerBusted(inVehicle, door) ?? { kind: 'releasePoliceStation', pose: this.spawns.policeSteps };
  }

  /** WASTED (the end screen comes up at once). False if already dead or held. */
  died(): boolean {
    return this.machine.triggerWasted();
  }

  /** One sim step of the hold: the police station's release when the {@link DEFAULT_BUSTED_SECONDS} s are up. */
  step(dt: number): LifeTransitionEvent | null {
    if (!this.inCustody) return null;
    this.heldFor += dt;
    return this.machine.step(dt);
  }

  /** Where the next life starts, on foot. */
  respawnPose(kind: EndKind): SpawnPose {
    return kind === 'BUSTED' ? this.spawns.policeSteps : this.spawns.hospitalSteps;
  }

  /** A new life. */
  reset(): void {
    this.machine.reset();
    this.heldFor = 0;
    this.pulledOut = false;
  }
}

export { DEFAULT_BUSTED_SECONDS as BUSTED_SECONDS };
