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
 * Since the places run on into each other (`travel/stretch.ts`), that is the fallback. The next place is got ready
 * while the player drives toward it ({@link RoadAhead}); out past the cut, on the stretch of road both maps have, it
 * takes over between two frames, the player still driving, the mist only standing round them.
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
import { FORGET_BEYOND, HAND_OVER_FROM, LONGEST_ROAD, NOW_AFTER, fogAt, roadAhead, stepBack, wayOut, type Ahead, type Need, type WayOut } from './travel/stretch';
import { crossingRoads } from './crossing';
import { graphFromMap } from './island/islandMap';
import type { CityMapFile } from '../../src/kits/urban/index';
import { placeFor } from './places/index';
import { deckMoved } from './travel/deck';
import { playLeftBehind, writePlay } from './playKept';

/** The mist closes this fast before the reload, s. */
const CLOSE_TIME = 0.35;
/** ...and the card holds this long on it before the page goes, s. */
const LEAVE_AFTER = 0.55;
/** On arrival: the mist holds at least this long, s. */
const HOLD_MIN = 0.6;
/** Then thins to the bank's level over this, s. */
const OPEN_TIME = 0.9;
/** This near the way out, m, the next place is needed soon: more of each frame goes to it. */
const SOON_WITHIN = 220;
/** Where they are going is measured over this long, s: the car moves in steps of its own, so one frame may show it standing, or even a step back. */
const GOING_OVER = 0.12;
/** They have to be on their way to a place this long before it is begun, s: not every bend that points to it for a moment (which way it was takes that long to notice). */
const SURE_AFTER = 1 + GOING_OVER;
/** Faster than this they are going somewhere, m/s. */
const DRIVING = 4;
/** Nothing here drives as fast, m/s. */
const FASTEST = 150;
/** Going back to the town they have come from: this much of their driving the way out (a cosine), for this long, s... */
const OUTWARD = 0.3;
const GOING_BACK_AFTER = 1;
/** ...or at once this near its end, m. */
const NO_TIME_WITHIN = 80;
/** ...or, however slowly, once they are this much nearer its end than they have been, m. */
const CREPT_BACK = 25;
/** From this far off nobody sees a road's end, m; and how fast the view there shuts and opens, m/s. */
const CLEAR = 1300;
const OPENS = 260;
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

/** Where a road leaves for another place, and which way: the point (x, z) and the way in or out (unit). */
export interface Gate {
  x: number;
  z: number;
  dx: number;
  dz: number;
}

/** The next place, as the page gets it ready behind this one (`main.ts`). */
export interface RoadAhead {
  /** The place being got ready, or ready; null: none. */
  begun(): WorldId | null;
  /** True while the next place is actively using frame budget behind this one. */
  building?(): boolean;
  /** Start on `to`, or keep at it; whatever else was being got ready is let go. */
  prepare(to: WorldId, need: Need): void;
  /** They aren't going there just now: what is done stays, and nothing more is done till {@link prepare} asks again. */
  rest(): void;
  /** It isn't needed any more. `far`: they are only far from every road out, which counts once it has lasted. */
  forget(far?: boolean): void;
  /** Can't be: no memory for two places, or it failed. */
  state(to: WorldId): 'closed' | 'preparing' | 'ready';
  /**
   * Go over, from this point of the road, `d` m from its cut, and this way out: the other place is on screen from the
   * next frame. False if it can't (its road doesn't meet this one).
   */
  go(to: WorldId, at: Gate, d: number): boolean;
}

/** The gate `d` m from the cut of the road to `to` among `roads`, its way pointing in. */
export function gateOf(roads: readonly CrossingRoad[], to: WorldId, d: number): Gate | null {
  const road = roads.find((r) => r.to === to);
  if (!road) return null;
  const p = pointIn(road, d, 0);
  return { x: p.x, z: p.z, dx: Math.sin(p.heading), dz: Math.cos(p.heading) };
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
  /** Everything on the road (the player, the cars, the camera) moved (dx, dz), with no other sign of it. */
  move?(dx: number, dz: number): void;
  /** Is the view from behind the car or their eyes (not from above)? */
  chase?(): boolean;
  /** The next place, got ready on the way there. Without it, every crossing goes through the solid mist. */
  road?: RoadAhead;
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

/** The play a page the phone ended left behind for this world (`playKept.ts`; read once), or null. */
export function playToTakeUp(world: WorldId, stores: HandoffStores, known: (archetype: string) => boolean): Handoff | null {
  const text = playLeftBehind(stores, world);
  return readHandoff(text, world, pageClock(text), { archetype: known });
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

  /** This map's linked roads. */
  get roads(): readonly CrossingRoad[] {
    return this.d.roads;
  }

  /** How long the player has been out on the stretch, s, and where they were a frame ago. */
  private out = 0;
  private wasX = NaN;
  private wasZ = NaN;
  /** Their way since then, m/s, and how long ago it was, s. */
  private vx = 0;
  private vz = 0;
  private since = 0;
  /**
   * The way in from which nothing more happens (they have just come that way) until they drive out by it again. Not only
   * until they are off it: whoever stopped behind the bridge had the town they had just left built once more.
   */
  private from: WorldId | null = null;

  /** On the way to another map: its hand-off is written, and this one's play is over. */
  get left(): boolean {
    return this.phase === 'leaving';
  }

  /** Crossing or arriving right now (the mist's up). */
  get busy(): boolean {
    return this.phase !== 'roam';
  }

  /** How thick the mist is now, 0..1. */
  get mist(): number {
    return this.level;
  }

  /** Play came over on the road from `world`, and goes on: no mist to lift but the fog that stands there. */
  goOn(world: WorldId): void {
    this.phase = 'roam';
    this.from = world;
    this.outward = this.vx = this.vz = this.inmost = 0;
    this.wasX = NaN;
    this.out = 0;
    this.level = this.bank(0);
    this.d.mist.set(this.level);
    this.d.mist.setNight(this.d.night());
    this.d.mist.patch();
  }

  /** Is the fog up the stretch's (not a bank to drive into)? */
  private stretch = false;
  /** How far ahead the road they are on stops in the water, m: what the air has to hide (Infinity off it). */
  toEnd = Infinity;
  /** The stretch's air, for the 3D view: how much of it there is (0..1) and its colour (sRGB, 0..255). */
  get air(): { level: number; colour: readonly [number, number, number] } | null {
    return this.stretch && this.level > 0 ? { level: this.level, colour: this.d.mist.colour } : null;
  }

  /** Which way they are going, and how fast. */
  private going(p: CrossingPlayer, dt: number): void {
    this.since += dt;
    if (this.since < GOING_OVER && !Number.isNaN(this.wasX)) return;
    // (Put somewhere else in one step, they haven't driven there.)
    const known = this.since > 0 && !Number.isNaN(this.wasX) && Math.hypot(p.x - this.wasX, p.z - this.wasZ) < this.since * FASTEST;
    this.vx = known ? (p.x - this.wasX) / this.since : 0;
    this.vz = known ? (p.z - this.wasZ) / this.since : 0;
    if (!known) this.inmost = 0;
    this.wasX = p.x;
    this.wasZ = p.z;
    this.since = 0;
  }

  /**
   * The next place, worth getting ready for where the player is going (the nearest of them). Not while something is on
   * that keeps them here: the bridge would only turn them round.
   */
  private lookAhead(p: CrossingPlayer, dt: number, free?: boolean): void {
    const { road, roads } = this.d;
    if (!road || !roads.length) return;
    this.going(p, dt);
    // (Paused, nobody is going anywhere.)
    const vx = dt > 0 ? this.vx : 0, vz = dt > 0 ? this.vz : 0;
    if (this.from) {
      const back = roads.find((r) => r.to === this.from);
      // (Where they were seen last: a step to somewhere else is only known to be one with the next look.)
      const w = back && wayOut(back, this.wasX, this.wasZ, vx, vz, this.back);
      if (w) this.inmost = Math.max(this.inmost, w.left);
      // Neither across the road nor a car spun round by a rail, whose nose points back while it slides on: a phone had
      // the town just left built again behind it for that, on top of the one it was in and the one it drove to.
      this.outward = w && Math.hypot(vx, vz) > DRIVING && w.coming && w.along > OUTWARD ? this.outward + dt : 0;
      if (!w || this.outward >= GOING_BACK_AFTER || (w.off === 0 && ((this.outward > 0 && w.left < NO_TIME_WITHIN) || this.inmost - w.left > CREPT_BACK))) this.from = null;
    }
    // (`from`: just come from there, and still on its road.)
    const begun = road.begun(), ahead = roadAhead(roads, p.x, p.z, vx, vz, begun, this.from, this.ahead);
    const to = (free ?? !this.d.busy()) && ahead.road ? ahead.road.to : null;
    this.sure = to === this.toward ? this.sure + dt : 0;
    this.toward = to;
    // Half a place is not thrown away for another from the street: a town's main street may lie in line with a bridge
    // (Port Sterling's does), and whoever drives up and down it isn't leaving. On the other's own road they are.
    if (to && (to === begun || (this.sure >= SURE_AFTER && (!begun || ahead.sure)))) road.prepare(to, !ahead.sure ? 'street' : ahead.left < SOON_WITHIN ? 'soon' : 'ahead');
    else if (!ahead.road && ahead.nearest > FORGET_BEYOND) road.forget(true);
    else road.rest();
  }
  /** How long they have been driving back out by the road they came in on, s. */
  private outward = 0;
  /** The farthest from its end they have been since, m. */
  private inmost = 0;
  private readonly back: WayOut = { left: 0, off: 0, coming: false, sure: false, maybe: false, along: 0 };
  private readonly ahead: Ahead = { road: null, street: false, sure: false, left: 0, nearest: 0 };
  /** Where they have been making for since, and for how long, s. */
  private toward: WorldId | null = null;
  private sure = 0;

  /** Eased, so that turning onto the road or off it doesn't shut or open the view in one frame. */
  private lookOut(dt: number): void {
    const p = this.d.player(this.me);
    let end = CLEAR;
    for (const road of this.d.roads) {
      const s = road.bridge ? onRoad(road, p.x, p.z, this.far, CLEAR) : null;
      if (s) end = Math.min(end, Math.max(0, s.d) + road.runOn);
    }
    const was = Math.min(this.toEnd, CLEAR), most = OPENS * dt;
    // Where they are this near it (they have just come over, or been put there), there is nothing to ease.
    this.toEnd = end < 420 ? end : was + Math.max(-most, Math.min(most, end - was));
    if (this.toEnd >= CLEAR) this.toEnd = Infinity;
  }
  private readonly far: RoadSpot = { d: 0, lateral: 0, ox: 0, oz: 0 };

  /** Per frame, real time. */
  update(dt: number): void {
    const d = this.d;
    this.lookOut(dt);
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
    const want = this.bank(dt);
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
  private bank(dt: number): number {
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
      const open = free && !!d.road && d.road.state(road.to) !== 'closed';
      this.stretch = open || road.to === this.from;
      if (d.road) d.mist.open(this.stretch, d.chase?.() ?? false);
      if (this.phase !== 'roam') return mistAt(s.d);
      if (road.to === this.from) {
        // Coming in off the stretch: the fog thins behind them. Driven back out on it, it is a way out like any other.
        this.lookAhead(p, dt);
        return fogAt(s.d);
      }
      if (!free) {
        this.lookAhead(p, dt, false);
        if (s.d <= CROSS_AT) this.turnBack(road, s, p);
        return mistAt(s.d);
      }
      if (!open) {
        this.lookAhead(p, dt);
        if (s.d <= CROSS_AT) this.cross(road, s, p);
        return mistAt(s.d);
      }
      // Already on this road out: don't let lookAhead pick another nearby link and drop this one.
      this.going(p, dt);
      d.road!.prepare(road.to, this.out > NOW_AFTER ? 'now' : 'soon');
      if (s.d <= HAND_OVER_FROM) this.onStretch(road, s, p, dt);
      else this.out = 0;
      return fogAt(s.d);
    }
    if (this.phase === 'roam') this.lookAhead(p, dt);
    this.told = this.stretch = false;
    this.out = 0;
    return 0;
  }

  /** Out past the cut: over to the far side as soon as it is ready; until then the road goes on. */
  private onStretch(road: CrossingRoad, s: RoadSpot, p: CrossingPlayer, dt: number): void {
    const d = this.d;
    this.out += dt;
    if (d.road!.state(road.to) === 'ready') {
      const at = pointIn(road, s.d, 0);
      if (d.road!.go(road.to, { x: at.x, z: at.z, dx: s.ox, dz: s.oz }, s.d)) return;
      return this.cross(road, s, p);
    }
    if (this.out > LONGEST_ROAD) return this.cross(road, s, p);
    const back = stepBack(s.d);
    if (back > 0 && d.move) {
      d.move(-s.ox * back, -s.oz * back);
      const cut = gateOf(d.roads, road.to, 0)!;
      deckMoved(cut, cut, -s.ox * back, -s.oz * back);
      this.wasX -= s.ox * back;
      this.wasZ -= s.oz * back;
    }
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
    // (Should the phone end the page before the other map has read it: `playKept.ts`.)
    writePlay(h, d.stores);
    this.phase = 'leaving';
    this.t = 0;
    this.to = road.to;
    this.stretch = false;
    if (d.road) d.mist.open(false);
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
