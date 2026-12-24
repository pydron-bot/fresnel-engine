/**
 * The crossing, wired to the game: the original's `game/crossingRuntime.ts`, ported 1:1 onto the port's player,
 * car and map switching (rules in `crossing.ts`). Each frame, on a linked road's last stretch (the City's bridge to
 * Low Key, Low Key's to the City and to Northridge, Northridge's pass road back): the mist by how near the end the
 * player is; through it (free roam, alive, on the road) the player is written into the hand-off, the mist closes with
 * LEAVING <here> / <there> and the other map boots under it (`?map=`: the port's map switch, in the same page since
 * 6.18.0). At boot a
 * waiting hand-off for this map starts play on the far road, ARRIVE_AT in from its end, in the same car (archetype,
 * paint, damage, speed and heading against the road) or on foot, with the same health, armour, nitro, hour and
 * weather and the wanted level a star down; the mist holds a moment, then thins as they drive out of it. Mid-job the
 * same mist turns them round instead: they come out of it heading back in.
 *
 * Not ported: police coming in off the bridge behind an arrival (the port's police spawn round the player as ever),
 * and the hold waiting on the far map's models (the port's loader only lets play start once everything's in).
 */
import {
  ARRIVE_AT,
  CROSS_AT,
  HANDOFF_VERSION,
  mistAt,
  onRoad,
  pointIn,
  readHandoff,
  starsAfterCrossing,
  storeHandoff,
  takeHandoff,
  turnFromRoad,
  type CrossingRoad,
  type Handoff,
  type HandoffCar,
  type HandoffStores,
  type HandoffWeather,
  type RoadSpot,
  type WorldId,
} from './crossing';
import { CrossingMist } from './crossingMist';
import { crossingRoads } from './crossing';
import { graphFromMap } from './island/islandMap';
import type { CityMapFile } from '../../src/kits/urban/index';
import { placeFor } from './places/index';

/** The mist closes this fast before the reload, s. */
const CLOSE_TIME = 0.35;
/** ...and the card holds this long on it before the page goes, s. */
const LEAVE_AFTER = 0.55;
/** On arrival: the mist holds at least this long, s. */
const HOLD_MIN = 0.6;
/** Then thins to the bank's level over this, s. */
const OPEN_TIME = 0.9;
/** The "finish the job" line once per approach, within this of the cut, m. */
const BUSY_NOTICE_AT = 70;

/** Where the player is and how they're moving. */
export interface CrossingPlayer {
  /** In their car (else on foot). */
  driving: boolean;
  x: number;
  z: number;
  heading: number;
  /** Forward speed in the car, ground speed on foot, m/s. */
  speed: number;
}

/** What crosses with them (read once, at the crossing). */
export interface CrossingCarry {
  car: HandoffCar | null;
  health: number;
  armour: number;
  stars: number;
  nitro: number;
  hour: number;
  weather: HandoffWeather;
}

export interface CrossingDeps {
  world: WorldId;
  roads: CrossingRoad[];
  /** A world's name on the cards (THE CITY, LOW KEY). */
  name(w: WorldId): string;
  mist: CrossingMist;
  /** Where the player is now (allocation-free with `out`). */
  player(out: CrossingPlayer): CrossingPlayer;
  carry(): CrossingCarry;
  /** Night 0..1 (the mist's colour). */
  night(): number;
  /** In play (not paused, ended, busted, in a menu or observing) and alive. */
  playing(): boolean;
  /** Something's on (a job, a race, a fare, a frenzy): the bridge waits. */
  busy(): boolean;
  /** Put the player at (x, z) facing `heading`, moving at `speed` (in their car or on foot, as they are), the camera with them. */
  place(x: number, z: number, heading: number, speed: number): void;
  /** On arrival: into `car` (its archetype, paint, damage), or out of the car onto their feet (null). */
  takeCar(car: HandoffCar | null): void;
  /** On arrival: everything else they brought (the stars already a star down). */
  restore(h: Handoff, stars: number): void;
  /** Reload into `to` (the port's map switch: save, then `?map=`). */
  leave(to: WorldId): void;
  notice(text: string): void;
  stores: HandoffStores;
}

/** A hand-off waiting for this world (read once and cleared), or null: boot as usual. */
export function waitingHandoff(world: WorldId, stores: HandoffStores, known: (archetype: string) => boolean, now?: number): Handoff | null {
  const text = takeHandoff(stores);
  return readHandoff(text, world, now ?? pageClock(text), { archetype: known });
}

/**
 * The time to judge a hand-off's age by: when this page began to load, or when it was written if this page wrote it.
 * Not the time it is read, near the end of a boot: a phone short of memory can take over a minute to get there, and
 * the play a lost GPU left behind was thrown away as stale.
 */
function pageClock(text: string | null): number {
  const now = Date.now();
  const began = typeof performance === 'undefined' ? now : performance.timeOrigin;
  const at = Number(/"at":\s*(\d+)/.exec(text ?? '')?.[1] ?? NaN);
  return Number.isFinite(at) ? Math.min(now, Math.max(began, at)) : now;
}

type Phase = 'roam' | 'leaving' | 'holding' | 'opening';

export class Crossing {
  private phase: Phase = 'roam';
  /** Seconds in the phase. */
  private t = 0;
  private to: WorldId | null = null;
  private level = 0;
  private told = false;
  private frames = 0;
  private readonly at: RoadSpot = { d: 0, lateral: 0, ox: 0, oz: 0 };
  private readonly me: CrossingPlayer = { driving: true, x: 0, z: 0, heading: 0, speed: 0 };

  constructor(private readonly d: CrossingDeps) {}

  /** Crossing or arriving right now (the mist's up). */
  get busy(): boolean {
    return this.phase !== 'roam';
  }

  /** How thick the mist is now, 0..1. */
  get mist(): number {
    return this.level;
  }

  /** Per frame, real time. */
  update(dt: number): void {
    const d = this.d;
    this.t += dt;
    if (this.phase === 'leaving') {
      this.level = Math.min(1, this.level + dt / CLOSE_TIME);
      d.mist.set(this.level);
      if (this.t >= LEAVE_AFTER && this.to) {
        const to = this.to;
        this.to = null;
        d.leave(to);
      }
      return;
    }
    if (this.phase === 'holding') {
      this.frames++;
      d.mist.set(1);
      if (this.t >= HOLD_MIN && this.frames > 3) {
        this.phase = 'opening';
        this.t = 0;
        d.mist.card(null);
      }
      return;
    }
    const want = this.bank();
    if (this.phase === 'opening') {
      // Thin from solid down to the bank's level where they are.
      const k = Math.min(1, this.t / OPEN_TIME);
      this.level = 1 + (want - 1) * k * k;
      if (k >= 1) this.phase = 'roam';
    } else this.level = want;
    d.mist.set(this.level);
  }

  /**
   * The mist where the player is (0 off every linked road), and through it the crossing. Not while something's on
   * (a job, a race, a fare): the bridge waits, with a line saying so, and the mist turns them round.
   */
  private bank(): number {
    const d = this.d;
    if (!d.playing()) return 0;
    const p = d.player(this.me);
    for (const road of d.roads) {
      const s = onRoad(road, p.x, p.z, this.at);
      if (!s) continue;
      d.mist.setNight(d.night());
      const free = !d.busy();
      if (!free && s.d < BUSY_NOTICE_AT && !this.told) {
        this.told = true;
        d.notice(`THE ${road.bridge ? 'BRIDGE' : 'ROAD'} TO ${d.name(road.to)} CAN WAIT · FINISH THIS FIRST`);
      }
      if (s.d <= CROSS_AT && this.phase === 'roam') {
        if (free) this.cross(road, s, p);
        else this.turnBack(road, s, p);
      }
      return mistAt(s.d);
    }
    this.told = false;
    return 0;
  }

  /** Through the mist: hand the player over, close it, and go. */
  private cross(road: CrossingRoad, s: RoadSpot, p: CrossingPlayer): void {
    const d = this.d;
    const c = d.carry();
    const h: Handoff = {
      v: HANDOFF_VERSION,
      at: Date.now(),
      from: d.world,
      to: road.to,
      toName: d.name(road.to),
      fromName: d.name(d.world),
      lateral: s.lateral,
      turn: turnFromRoad(p.heading, s.ox, s.oz),
      car: p.driving ? c.car : null,
      footSpeed: p.driving ? 0 : Math.abs(p.speed),
      health: c.health,
      armour: c.armour,
      stars: c.stars,
      nitro: c.nitro,
      hour: c.hour,
      night: d.night(),
      weather: c.weather,
    };
    if (!storeHandoff(h, d.stores)) {
      d.notice('THE MIST WON’T LET YOU THROUGH (STORAGE BLOCKED)');
      return;
    }
    this.phase = 'leaving';
    this.t = 0;
    this.to = road.to;
    d.mist.setNight(d.night());
    d.mist.card(`LEAVING ${d.name(d.world)}`, d.name(road.to));
  }

  /**
   * Busy, through the mist: turned round out of sight, they come out of it ARRIVE_AT in, heading back in at the same
   * speed (a U-turn into the other lane), and the mist thins as on arriving.
   */
  private turnBack(road: CrossingRoad, s: RoadSpot, p: CrossingPlayer): void {
    const spot = pointIn(road, ARRIVE_AT, s.lateral);
    const heading = spot.heading + turnFromRoad(p.heading, s.ox, s.oz);
    this.d.place(spot.x, spot.z, heading, Math.abs(p.speed));
    this.phase = 'opening';
    this.t = 0;
    this.d.notice('THE MIST TURNS YOU BACK');
  }

  /**
   * Everything a crossing would carry, to pick play up again here on this map where it is now (after the GPU was lost:
   * `gpuRecovery.ts` reloads the page with it). Null while leaving (the crossing's own hand-off is already waiting).
   */
  snapshot(): Handoff | null {
    const d = this.d;
    if (this.phase === 'leaving') return null;
    const c = d.carry();
    const p = d.player(this.me);
    const name = d.name(d.world);
    return {
      v: HANDOFF_VERSION,
      at: Date.now(),
      from: d.world,
      to: d.world,
      toName: name,
      fromName: name,
      lateral: 0,
      turn: 0,
      car: p.driving ? c.car : null,
      footSpeed: p.driving ? 0 : Math.abs(p.speed),
      health: c.health,
      armour: c.armour,
      stars: c.stars,
      nitro: c.nitro,
      hour: c.hour,
      night: d.night(),
      weather: c.weather,
      resume: { x: p.x, z: p.z, heading: p.heading },
    };
  }

  /**
   * Come out on this map's road from `h.from`: play goes on from the far road, with everything they brought. False
   * (boot as usual) when this map has no road back to where they came from. A resume (`h.resume`, the same map after
   * the GPU was lost) picks play up where it was instead, the stars kept.
   */
  arrive(h: Handoff): boolean {
    const d = this.d;
    if (h.resume) {
      if (h.from !== d.world) return false;
      this.phase = 'holding';
      this.t = 0;
      this.frames = 0;
      d.mist.setNight(h.night);
      d.mist.set(1);
      d.mist.card('BACK IN', d.name(d.world));
      d.takeCar(h.car);
      d.place(h.resume.x, h.resume.z, h.resume.heading, h.car ? h.car.speed : h.footSpeed);
      d.restore(h, h.stars);
      return true;
    }
    const road = d.roads.find((r) => r.to === h.from);
    if (!road) return false;
    this.phase = 'holding';
    this.t = 0;
    this.frames = 0;
    d.mist.setNight(h.night);
    d.mist.set(1);
    // The card that's up over the switch (kept up by main.ts; index.html's after a reload), until the mist lifts.
    d.mist.card(`LEAVING ${h.fromName}`, d.name(d.world));
    const spot = pointIn(road, ARRIVE_AT, h.lateral);
    const heading = spot.heading + h.turn;
    d.takeCar(h.car);
    d.place(spot.x, spot.z, heading, h.car ? h.car.speed : h.footSpeed);
    const stars = starsAfterCrossing(h.stars);
    d.restore(h, stars);
    if (stars > 0) d.notice(stars < h.stars ? `${d.name(d.world)}’S POLICE PICK UP THE CHASE` : `THE CHASE CARRIES ON INTO ${d.name(d.world)}`);
    return true;
  }
}

/**
 * The crossing for this map: its linked roads (the original's road graph, `island/islandMap.ts`, so the run-on and
 * the cut sit where the original's do), the mist (the sea's, or a mountain fog) and the
 * runtime. With no linked road it's idle (Test Lake).
 */
export function createCrossing(map: CityMapFile, world: WorldId, deps: Omit<CrossingDeps, 'world' | 'roads' | 'mist'>): Crossing {
  const roads = crossingRoads({ id: world, roads: map.roads as unknown as { nodes: Array<{ link?: string }> } }, graphFromMap(map));
  const mist = new CrossingMist(document.body, placeFor(world).air.mist);
  return new Crossing({ ...deps, world, roads, mist });
}

/** Where the hand-off waits: sessionStorage, or localStorage where that's blocked. */
export function handoffStores(): HandoffStores {
  const get = (k: 'sessionStorage' | 'localStorage') => {
    try {
      return window[k];
    } catch {
      return null;
    }
  };
  return { session: get('sessionStorage'), local: get('localStorage') };
}
