/**
 * Rows in the street (v0.99.25): crashes between the town's own drivers, road rage, and scuffles on the pavement.
 * After the original's `scenes/accidents.ts`, `roadRage.ts` and `fights.ts`.
 *
 * The drivers get out and have it out on the kerb side of their cars; now and then it comes to blows. A patrol (by car
 * or on foot) breaks it up. Whoever can drives on. A car that can't is left for the tow truck, its driver waiting by
 * it; anyone knocked out is left for the ambulance (`cityServices.ts` finds both by itself).
 */
import { SMOKE_AT } from '../../src/kits/vehicles/index';
import type { SidewalkPed, TrafficAgent } from '../../src/kits/urban/index';
import type { ActiveCityScene, CityLifeStepDeps } from './livingCity';
import { walkTo, type CityServices } from './cityServices';
import type { VehicleArchetype } from './economy';
import { ROOM_TO_PASS, VERGE, driveOn, gapTo, roadLeft } from './laneTrack';
import { isBike } from './vehicles';

/** Two cars this far apart in a lane, middle to middle, m, can be a pair; this far from the player. */
const PAIR_GAP = 28;
const RANGE = [16, 80] as const;
/** Road left in front of the first car: a crash, or a car leant on and then stopped, stays short of the junction, m. */
const CRASH_ROOM = 26;
const RAGE_ROOM = 36;
/** The one in front brakes; both roll out after the hit, m/s². */
const BRAKE = 7;
const BRAKE_CHECK = 4.5;
const ROLL_OUT = 6;
/** A driver not looking is going at least this fast, m/s. */
const RAM_SPEED = 9;
/** The drivers get out this long after stopping, s. */
const GET_OUT = 1.3;
/** One beat of an argument, s; the words go on this long, and longer while a patrol is on its way. */
const BEAT = 1.1;
const WORDS = [12, 18] as const;
const WAIT_FOR_POLICE = 38;
/** Share of rows that come to blows, and of those that end with somebody out cold. */
const FIGHT_SHARE = 0.34;
const KO_SHARE = 0.5;
const BLOW_EVERY = 0.75;
/** A telling-off, s; a driver waits this long for a tow, s. */
const TELLING = 5;
const TOW_WAIT = 75;
/** On the bumper this long, s; share of rages that turn into a chase, how long it lasts, s, and how far off ends it, m. */
const TAILGATE = 1.6;
const CHASE_SHARE = 0.35;
const RAGE_CHASE = [14, 22] as const;
const SHAKEN_OFF = 80;
/** A knock between two cars worth getting out for, m/s. */
const REAL_CRASH = 7;
/** A driver goes over to the player within this, m; otherwise they stay by their car. */
const REACH = 30;
const ONLOOKERS = 4;
/** The town's own vehicles: they have a job to do. */
const SERVICE: ReadonlySet<string> = new Set(['ambulance', 'firetruck', 'tow_truck', 'bus', 'garbage_truck', 'ice_cream_van', 'logging_truck', 'snowplough']);

export type RowStage = 'closing' | 'settling' | 'stopped' | 'words' | 'blows' | 'telling' | 'back' | 'tow' | 'chase';

export interface StreetRow {
  stage: RowStage;
  clock: number;
  /** The cars (the one behind first), empty for a scuffle on the pavement; and whose driver is which. */
  cars: number[];
  people: (number | null)[];
  /** Where they have it out, and the way along the pavement there. */
  x: number;
  z: number;
  ux: number;
  uz: number;
  words: number;
  /** Seconds into the words when it comes to blows (never: Infinity), blows struck, the last of them, who loses, and how. */
  fightAt: number;
  blows: number;
  lastBlow: number;
  loser: 0 | 1;
  ko: boolean;
  /** Whoever is watching. */
  onlookers: number[];
  /** The cars that were knocked loose: they find their own way back to the lane. */
  loose: number[];
  /** The player's doing: one driver, who has it out with them. */
  mine: boolean;
  /** It ends in a chase, this long, s. */
  chaseFor: number;
  hitBefore: number;
}

export class StreetRows {
  /** The player's hard hit on a car whose driver now gets out; and two of the town's cars that ran into each other. */
  private mine: TrafficAgent | null = null;
  private real: [TrafficAgent, TrafficAgent] | null = null;

  constructor(
    private readonly scenes: ActiveCityScene[],
    private readonly services: CityServices,
    private readonly rand: () => number,
  ) {}

  /** The player hit `a` hard and its driver wants a word: true if they stop and get out here. */
  adopt(a: TrafficAgent, wanted: number): boolean {
    if (this.scenes.some((s) => s.row?.mine && s.carIds.includes(a.id))) return true;
    if (this.mine || wanted > 0 || a.sceneLocked || a.damage.burning || this.scenes.some((s) => s.row?.mine) || !this.driverless(a)) return false;
    this.mine = a;
    return true;
  }

  /** Two of the town's cars ran into each other at `impact` m/s. */
  collided(a: TrafficAgent, b: TrafficAgent, impact: number): void {
    if (impact < REAL_CRASH || this.real || this.services.has('crash') || !this.ordinary(a, true) || !this.ordinary(b, true)) return;
    this.real = [a, b];
    // Nobody drives straight off from that.
    a.stall = Math.max(a.stall, 4);
    b.stall = Math.max(b.stall, 4);
  }

  private driverless(a: TrafficAgent): boolean {
    return !a.isPolice && !a.emergency && !a.parked && !a.wrecked && !a.away && !a.home && !a.call && !SERVICE.has(a.archetype) && !isBike(a.archetype as VehicleArchetype);
  }

  /** Ordinary traffic nobody else has a use for. */
  private ordinary(a: TrafficAgent, loose = false): boolean {
    return this.driverless(a) && a.occupied && !a.sceneLocked && !a.damage.burning && a.rageTimer <= 0 && a.panicTimer <= 0 && (loose || (!a.loose && !a.inTurn && !a.overtaking));
  }

  private row(o: Partial<StreetRow>): StreetRow {
    return {
      stage: 'closing', clock: 0, cars: [], people: [], x: 0, z: 0, ux: 0, uz: 1,
      words: WORDS[0] + this.rand() * (WORDS[1] - WORDS[0]),
      fightAt: this.rand() < FIGHT_SHARE ? 4 + this.rand() * 3 : Infinity,
      blows: 0, lastBlow: 6 + Math.floor(this.rand() * 4), loser: this.rand() < 0.5 ? 0 : 1, ko: this.rand() < KO_SHARE,
      onlookers: [], loose: [], mine: false, chaseFor: 0, hitBefore: -Infinity, ...o,
    };
  }

  private push(kind: ActiveCityScene['kind'], title: string, at: { x: number; z: number }, row: StreetRow, deps: CityLifeStepDeps): ActiveCityScene {
    const sc: ActiveCityScene = {
      id: `${kind}-${Math.floor(deps.simTime * 10)}`, kind, title, x: at.x, z: at.z, timer: 150, phase: 'onsite', reward: 0,
      carIds: [...row.cars], pedIds: [], row,
    };
    this.scenes.push(sc);
    return sc;
  }

  /** What has just happened by itself: a crash of the player's, or one between two of the town's cars. */
  scan(deps: CityLifeStepDeps): void {
    if (this.mine) {
      const a = this.mine;
      this.mine = null;
      if (!a.sceneLocked && !a.wrecked && !a.damage.burning && !a.away) {
        a.occupied = true;
        this.push('crash', 'YOUR MESS — THE DRIVER WANTS A WORD', a, this.row({ stage: 'settling', cars: [a.id], mine: true, fightAt: Infinity }), deps);
        a.stall = Math.max(a.stall, 4);
      }
    }
    if (this.real) {
      const [a, b] = this.real;
      this.real = null;
      if (Math.hypot(a.x - deps.playerX, a.z - deps.playerZ) < RANGE[1] && this.ordinary(a, true) && this.ordinary(b, true)) {
        this.push('crash', 'CRASH — THE DRIVERS ARE OUT', a, this.row({ stage: 'settling', cars: [a.id, b.id] }), deps);
      }
    }
  }

  /** The nearest pair in one lane, nothing between them, with `room` m of road in front; the hot-headed behind first. */
  private pair(deps: CityLifeStepDeps, room: number, temper: boolean): [TrafficAgent, TrafficAgent] | null {
    let best: [TrafficAgent, TrafficAgent] | null = null;
    let bestScore = Infinity;
    for (const a of deps.traffic.agents) {
      if (!this.ordinary(a) || a.speed < 3) continue;
      const d = Math.hypot(a.x - deps.playerX, a.z - deps.playerZ);
      if (d < RANGE[0] || d > RANGE[1]) continue;
      let ahead: TrafficAgent | null = null;
      let gap = Infinity;
      for (const b of deps.traffic.agents) {
        if (b === a || b.away || Math.abs(b.x - a.x) > PAIR_GAP || Math.abs(b.z - a.z) > PAIR_GAP) continue;
        const g = gapTo(deps.graph, a, b, PAIR_GAP);
        if (g < 0 || g >= gap) continue;
        ahead = b;
        gap = g;
      }
      if (!ahead || !this.ordinary(ahead) || ahead.speed < 2 || Math.abs(ahead.laneOffset - a.laneOffset) > 0.8) continue;
      if (roadLeft(deps.graph, ahead.edge, ahead.t, room + 1) < room) continue;
      const score = d - (temper ? (a.trait === 'hothead' ? 200 : a.trait === 'speeder' ? 100 : 0) : a.trait === 'distracted' ? 100 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = [a, ahead];
      }
    }
    return best;
  }

  /** A driver isn't looking when the car in front brakes. */
  startCrash(deps: CityLifeStepDeps): ActiveCityScene | null {
    const pair = this.pair(deps, CRASH_ROOM, false);
    return pair && this.take('crash', 'CRASH — THE DRIVERS ARE OUT', pair, {}, deps);
  }

  /** A driver in a temper leans on the car in front: it brake-checks them, or it runs. */
  startRage(deps: CityLifeStepDeps): ActiveCityScene | null {
    const pair = this.pair(deps, RAGE_ROOM, true);
    const chase = this.rand() < CHASE_SHARE ? RAGE_CHASE[0] + this.rand() * (RAGE_CHASE[1] - RAGE_CHASE[0]) : 0;
    return pair && this.take('road_rage', 'ROAD RAGE', pair, { chaseFor: chase }, deps);
  }

  private take(kind: 'crash' | 'road_rage', title: string, [a, b]: [TrafficAgent, TrafficAgent], more: Partial<StreetRow>, deps: CityLifeStepDeps): ActiveCityScene {
    a.sceneLocked = b.sceneLocked = true;
    return this.push(kind, title, a, this.row({ cars: [a.id, b.id], hitBefore: Math.max(a.damage.lastPlayerHit, b.damage.lastPlayerHit), ...more }), deps);
  }

  /** Two people close together on the pavement fall out. */
  startFight(deps: CityLifeStepDeps): ActiveCityScene | null {
    const free = deps.crowd.pedestrians.filter((p) => passerBy(p) && within(p, deps, 9, 50));
    for (const a of free) {
      const b = free.find((o) => o !== a && Math.hypot(o.x - a.x, o.z - a.z) < 3.5 && (deps.clearWalk?.(a.x, a.z, o.x, o.z) ?? true));
      if (!b) continue;
      const d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      a.sceneLocked = b.sceneLocked = true;
      const x = (a.x + b.x) / 2;
      const z = (a.z + b.z) / 2;
      const row = this.row({ stage: 'words', people: [a.id, b.id], x, z, ux: (b.x - a.x) / d, uz: (b.z - a.z) / d });
      if (this.rand() < 0.5) row.fightAt = Math.min(row.fightAt, 3.5);
      const sc = this.push('street_fight', 'STREET FIGHT', row, row, deps);
      sc.pedIds = [a.id, b.id];
      return sc;
    }
    return null;
  }

  step(sc: ActiveCityScene, deps: CityLifeStepDeps): void {
    const r = sc.row!;
    r.clock += deps.dt;
    const cars = r.cars.map((id) => deps.traffic.agents[id]);
    // Stolen, burning or towed off: that car is out of it.
    for (const id of [...sc.carIds]) {
      const c = deps.traffic.agents[id];
      if (r.stage !== 'chase' && (c.away || c.wrecked || c.damage.burning)) sc.carIds = sc.carIds.filter((x) => x !== id);
    }
    if (r.cars.length > 0 && sc.carIds.length === 0 && r.people.every((p) => p === null)) {
      sc.timer = 0;
      return;
    }
    switch (r.stage) {
      case 'closing':
        if (sc.kind === 'crash') this.close(sc, r, cars, deps);
        else this.tailgate(sc, r, cars, deps);
        return;
      case 'settling': return this.settling(sc, r, cars, deps);
      case 'stopped': return this.stopped(sc, r, cars, deps);
      case 'chase': return this.chase(sc, r, cars, deps);
      case 'words': return this.words(sc, r, cars, deps);
      case 'blows': return this.fight(sc, r, deps);
      case 'telling': return this.telling(sc, r, deps);
      case 'back': return this.back(sc, r, cars, deps);
      case 'tow': return this.waitForTow(sc, r, cars, deps);
    }
  }

  private go(r: StreetRow, stage: RowStage): void {
    r.stage = stage;
    r.clock = 0;
  }

  // --- On the road ------------------------------------------------------------------------------------------------

  /** Hit by the player, or knocked out of its lane, while the scene was still driving it. */
  private spoilt(r: StreetRow, cars: TrafficAgent[]): boolean {
    return cars.some((c) => c.wrecked || c.away || c.loose || c.panicTimer > 0 || c.rageTimer > 0 || c.damage.lastPlayerHit > r.hitBefore);
  }

  /** Between their bumpers, m. */
  private bumperGap(a: TrafficAgent, b: TrafficAgent, deps: CityLifeStepDeps): number {
    const g = gapTo(deps.graph, a, b, PAIR_GAP * 2);
    return (g < 0 ? 0 : g) - (a.sim.body?.reach ?? 2.3) - (b.sim.body?.reach ?? 2.3);
  }

  /** Over to the side, out of everybody's way, where there is nothing standing. */
  private side(c: TrafficAgent, deps: CityLifeStepDeps): number {
    const { edge } = c;
    for (const ahead of [0, 4]) {
      const at = deps.graph.lanePosition(edge, Math.min(1, c.t + ahead / edge.length), VERGE);
      const clear = deps.collide?.(at.x, at.z);
      if (clear && Math.hypot(clear.x - at.x, clear.z - at.z) > 0.1) return c.laneOffset;
      if (deps.traffic.agents.some((o) => o !== c && !o.away && (o.parked || o.speed < 0.3) && !o.sceneLocked && Math.hypot(o.x - at.x, o.z - at.z) < 4)) return c.laneOffset;
    }
    return VERGE;
  }

  /** Clear road ahead of `c`'s nose, m: other cars, the player, anyone on foot. */
  private clearAhead(c: TrafficAgent, deps: CityLifeStepDeps): number {
    const nose = c.sim.body?.reach ?? 2.3;
    let clear = Infinity;
    const look = (x: number, z: number, wide: number, long: number) => {
      const along = (x - c.x) * c.edge.dx + (z - c.z) * c.edge.dz;
      const side = Math.abs((x - c.x) * c.edge.dz - (z - c.z) * c.edge.dx);
      if (along > 0 && side < wide) clear = Math.min(clear, along - nose - long);
    };
    for (const o of deps.traffic.agents) if (o !== c && !o.away) look(o.x, o.z, 2.1, o.sim.body?.reach ?? 2.3);
    for (const p of deps.crowd.pedestrians) look(p.x, p.z, 1.6, 0.5);
    look(deps.playerX, deps.playerZ, 2.1, deps.playerInCar ? 2.4 : 0.5);
    return clear;
  }

  /** Never faster than it could stop in the road it has. */
  private capped(v: number, clear: number): number {
    return Math.min(v, Math.sqrt(Math.max(0, clear - 1.5) * 2 * BRAKE));
  }

  private close(sc: ActiveCityScene, r: StreetRow, [a, b]: TrafficAgent[], deps: CityLifeStepDeps): void {
    if (this.spoilt(r, [a, b]) || r.clock > 7) {
      sc.timer = 0;
      return;
    }
    const { dt } = deps;
    b.braking = true;
    driveOn(deps.graph, b, b.speed - BRAKE * dt, dt);
    driveOn(deps.graph, a, Math.max(a.speed, Math.min(RAM_SPEED, a.speed + 4 * dt)), dt);
    sc.x = b.x;
    sc.z = b.z;
    if (this.bumperGap(a, b, deps) > 0) return;
    const impact = a.speed - b.speed;
    // Crumpled and smoking, never on fire: the one behind won't be driven away.
    const dent = (c: TrafficAgent, to: number) => deps.traffic.damageAgent(c, Math.max(0, c.damage.health - c.damage.maxHealth * to), impact, false);
    dent(a, SMOKE_AT - 0.06);
    dent(b, SMOKE_AT + 0.12);
    deps.onBump?.(a, b, impact);
    const v = (a.speed + b.speed) * 0.35;
    a.speed = b.speed = v;
    a.braking = true;
    this.go(r, 'stopped');
  }

  private tailgate(sc: ActiveCityScene, r: StreetRow, [a, b]: TrafficAgent[], deps: CityLifeStepDeps): void {
    if (this.spoilt(r, [a, b]) || r.clock > 14) {
      sc.timer = 0;
      return;
    }
    const { dt } = deps;
    const gap = this.bumperGap(a, b, deps);
    const left = roadLeft(deps.graph, b.edge, b.t, 60);
    if (r.blows > 0) {
      // Brake-checked: hard, but not so hard the one on its bumper can't stop.
      b.braking = a.braking = true;
      driveOn(deps.graph, b, b.speed - BRAKE_CHECK * dt, dt, this.side(b, deps));
    } else driveOn(deps.graph, b, this.capped(Math.min(b.maxSpeed, b.speed + 1.5 * dt), this.clearAhead(b, deps)), dt);
    // Right up behind it, leaning on the horn.
    driveOn(deps.graph, a, Math.min(a.speed + 4 * dt, b.speed + Math.max(-b.speed, (gap - 1) * 1.6)), dt, r.blows > 0 ? this.side(a, deps) : a.laneOffset);
    if (Math.floor(r.clock / 0.9) !== Math.floor((r.clock - dt) / 0.9)) deps.onHorn?.(a);
    sc.x = a.x;
    sc.z = a.z;
    if (r.blows > 0) {
      if (a.speed < 0.2 && b.speed < 0.2) {
        r.blows = 0;
        this.go(r, 'stopped');
      }
      return;
    }
    if (gap < 3) r.words -= dt * (WORDS[0] / TAILGATE);
    if (r.words > 0 && left > 20) return;
    r.words = WORDS[0] + this.rand() * (WORDS[1] - WORDS[0]);
    if (r.chaseFor <= 0 || gap > 8) {
      r.blows = 1;
      return;
    }
    // It runs for it, and they go after it.
    a.sceneLocked = b.sceneLocked = false;
    b.panicTimer = r.chaseFor + 4;
    b.maxSpeed = Math.max(b.maxSpeed, 16);
    sc.carIds = [a.id];
    const { edge, t, x, z, yaw, laneOffset } = a;
    deps.traffic.pursue(a, b);
    // From where it is.
    Object.assign(a, { edge, t, x, z, yaw, laneOffset });
    a.maxSpeed = Math.max(a.maxSpeed, 17);
    this.go(r, 'chase');
  }

  private chase(sc: ActiveCityScene, r: StreetRow, [a, b]: TrafficAgent[], deps: CityLifeStepDeps): void {
    sc.x = a.x;
    sc.z = a.z;
    if (Math.floor(r.clock / 1.3) !== Math.floor((r.clock - deps.dt) / 1.3)) deps.onHorn?.(a);
    if (r.clock < r.chaseFor && a.call && !a.wrecked && !b.wrecked && Math.hypot(a.x - b.x, a.z - b.z) < SHAKEN_OFF) return;
    if (a.call) deps.traffic.endCall(a);
    b.panicTimer = Math.min(b.panicTimer, 1.5);
    b.maxSpeed = b.edge.speedLimit * 0.85;
    sc.timer = 0;
  }

  /** Two cars that really hit: let them come to rest where they will. */
  private settling(sc: ActiveCityScene, r: StreetRow, cars: TrafficAgent[], deps: CityLifeStepDeps): void {
    if (cars.some((c) => c.wrecked || c.away || c.damage.burning) || r.clock > 7) {
      sc.timer = 0;
      return;
    }
    sc.x = cars[0].x;
    sc.z = cars[0].z;
    for (const c of cars) {
      if (c.loose && !c.sceneLocked) {
        c.stall = Math.max(c.stall, 0.5);
        if (r.clock < 0.8 || Math.hypot(c.sim.vx, c.sim.vz) > 0.7) continue;
        r.loose.push(c.id);
        c.speed = 0;
      }
      // Still in its lane, it pulls up there.
      c.sceneLocked = true;
    }
    if (cars.some((c) => !c.sceneLocked)) return;
    this.go(r, 'stopped');
  }

  private stopped(sc: ActiveCityScene, r: StreetRow, cars: TrafficAgent[], deps: CityLifeStepDeps): void {
    for (const c of cars) if (c.speed > 0) this.pullOver(c, r, deps);
    if (cars.some((c) => c.speed > 0)) {
      r.words = Math.max(r.words, WORDS[0]);
      return;
    }
    for (const c of cars) c.hazards = true;
    // In everybody's way: they keep it short.
    if (cars.some((c) => !c.offRoad && c.edge.length < ROOM_TO_PASS)) r.words = Math.min(r.words, WORDS[0]);
    if (r.clock < GET_OUT) return;
    const mid = { x: (cars[0].x + cars[cars.length - 1].x) / 2, z: (cars[0].z + cars[cars.length - 1].z) / 2 };
    const lane = deps.graph.nearestLane(mid.x, mid.z, 12);
    r.ux = lane ? lane.edge.dx : Math.sin(cars[0].yaw);
    r.uz = lane ? lane.edge.dz : Math.cos(cars[0].yaw);
    // Beside where the cars meet, on the kerb side, out of the traffic.
    r.x = mid.x - r.uz * 2.3;
    r.z = mid.z + r.ux * 2.3;
    for (const c of cars) {
      const p = this.services.getOut(sc, c, { x: c.x - r.uz * 3, z: c.z + r.ux * 3 }, null, deps);
      if (!p) {
        // Nobody free to be them: they swap numbers through the window and go.
        for (const id of sc.pedIds.slice()) this.services.aboard(sc, deps.crowd.pedestrians[id], deps);
        for (const o of cars) this.driveOff(sc, r, o, deps);
        sc.timer = 0;
        return;
      }
      r.people.push(p.id);
      c.occupied = false;
      c.braking = false;
    }
    this.go(r, 'words');
  }

  /** Hit, but rolling: over to the side while there is any way on it. */
  private pullOver(c: TrafficAgent, r: StreetRow, deps: CityLifeStepDeps): void {
    const over = this.side(c, deps);
    // It creeps on until it is off the road, the one in front first, for a few seconds at most.
    const mate = r.cars.length > 1 && c.id === r.cars[1] ? deps.traffic.agents[r.cars[0]] : null;
    const room = mate !== null && over === VERGE && this.bumperGap(mate, c, deps) < 6;
    const creep = r.clock < 9 && (over - c.laneOffset > 0.15 || room) && this.clearAhead(c, deps) > 0.6 && roadLeft(deps.graph, c.edge, c.t, 9) > 6;
    if (creep && c.speed < 0.1 && r.clock > 1) r.clock = Math.min(r.clock, 5);
    driveOn(deps.graph, c, creep ? Math.max(3, c.speed - ROLL_OUT * deps.dt) : c.speed - ROLL_OUT * deps.dt, deps.dt, over);
  }

  // --- On foot ----------------------------------------------------------------------------------------------------

  /** Whoever is still in it, by place; one who has been hurt, scared off or provoked by somebody else is let go. */
  private inIt(sc: ActiveCityScene, r: StreetRow, deps: CityLifeStepDeps): (SidewalkPed | null)[] {
    return r.people.map((id, k) => {
      if (id === null) return null;
      const p = deps.crowd.pedestrians[id];
      if (p.mode === 'walk') return p;
      this.letGo(sc, p, deps);
      r.people[k] = null;
      return null;
    });
  }

  /** `p` is the street's again, as they are: lying there for the ambulance, or on their way. */
  private letGo(sc: ActiveCityScene, p: SidewalkPed, deps: CityLifeStepDeps): void {
    sc.pedIds = sc.pedIds.filter((id) => id !== p.id);
    p.sceneLocked = false;
    p.cower = 0;
    if (p.mode === 'walk') deps.crowd.resumeWalking(p);
  }

  /** The officer who has come about this, once there. */
  private officer(sc: ActiveCityScene, deps: CityLifeStepDeps): SidewalkPed | null {
    const by = this.scenes.find((s) => s.aboutId === sc.id && s.phase === 'onsite' && (s.clock ?? 0) > 0);
    return by ? deps.crowd.pedestrians[by.pedIds[0]] ?? null : null;
  }

  private policeComing(sc: ActiveCityScene): boolean {
    return this.scenes.some((s) => s.aboutId === sc.id && s.phase !== 'depart');
  }

  private words(sc: ActiveCityScene, r: StreetRow, cars: TrafficAgent[], deps: CityLifeStepDeps): void {
    const people = this.inIt(sc, r, deps);
    const [a, b] = people;
    if (r.mine) {
      if (!a) return this.go(r, 'back');
      // Over to the player, at their window or face to face; if they've gone, by the car, glaring after them.
      const car = cars[0];
      const d = Math.hypot(deps.playerX - a.x, deps.playerZ - a.z) || 1;
      const stand = (deps.playerInCar ? 2.5 : 1.5) + (Math.floor(r.clock / BEAT) % 4 === 1 ? -0.3 : 0);
      if (Math.hypot(deps.playerX - car.x, deps.playerZ - car.z) < REACH) {
        if (d > stand) walkTo(a, deps.playerX + ((a.x - deps.playerX) / d) * stand, deps.playerZ + ((a.z - deps.playerZ) / d) * stand, 2.4, deps, 0.15);
        else stand0(a);
      } else walkTo(a, car.x - r.uz * 2, car.z + r.ux * 2, 1.6, deps);
      if (a.speed < 0.3 || d <= stand) face(a, deps.playerX, deps.playerZ);
      sc.x = a.x;
      sc.z = a.z;
    } else {
      if (!a || !b) return this.go(r, 'back');
      const there = [a, b].map((p, k) => {
        // Whoever is talking steps in.
        const talking = Math.floor(r.clock / BEAT) % 2 === k;
        const off = (k === 0 ? -1 : 1) * (talking ? 0.55 : 0.75);
        const left = walkTo(p, r.x + r.ux * off, r.z + r.uz * off, 1.7, deps, 0.12);
        if (left < 0.5) face(p, r.x - r.ux * off, r.z - r.uz * off);
        return left < 0.9;
      });
      sc.x = r.x;
      sc.z = r.z;
      if (!there[0] || !there[1]) {
        // Round the bonnet to each other first: the clock waits, though not for ever.
        if (sc.timer > 130) r.clock = Math.min(r.clock, BEAT);
        else return this.go(r, 'back');
      }
    }
    this.watch(sc, r, deps);
    const beat = Math.floor(r.clock / BEAT);
    if (beat !== Math.floor((r.clock - deps.dt) / BEAT)) {
      const p = r.mine ? a! : people[beat % 2]!;
      deps.pedModels[p.id]?.hail(0.5);
      if (beat % 4 === 1) deps.say?.(p, sc.kind === 'street_fight' ? 'row' : sc.kind === 'road_rage' ? 'roadRage' : 'crashed');
    }
    if (this.officer(sc, deps)) return this.go(r, 'telling');
    if (r.clock > r.fightAt) return this.go(r, 'blows');
    const inTheWay = !sc.carIds.every((id) => deps.traffic.agents[id].offRoad || deps.traffic.agents[id].edge.length >= ROOM_TO_PASS);
    if (r.clock > (this.policeComing(sc) && !inTheWay ? WAIT_FOR_POLICE : r.words)) this.go(r, 'back');
  }

  private fight(sc: ActiveCityScene, r: StreetRow, deps: CityLifeStepDeps): void {
    const [a, b] = this.inIt(sc, r, deps);
    if (!a || !b) return this.go(r, 'back');
    this.watch(sc, r, deps);
    const d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    for (const [p, o] of [[a, b], [b, a]] as const) {
      if (p.stagger > 0) continue;
      if (d > 1.05) walkTo(p, o.x, o.z, 1.6, deps, 1);
      else stand0(p);
      face(p, o.x, o.z);
    }
    if (this.officer(sc, deps)) return this.go(r, 'telling');
    if (r.clock < (r.blows + 1) * BLOW_EVERY || d > 1.5) return;
    r.blows++;
    const last = r.blows >= r.lastBlow;
    const by = last ? 1 - r.loser : r.blows % 2;
    const [hitter, hit] = by === 0 ? [a, b] : [b, a];
    deps.pedModels[hitter.id]?.punch(r.blows);
    deps.onPunch?.(hitter);
    // Nobody goes down before the last one lands.
    hit.hp = Math.max(hit.hp, 40);
    if (last && r.ko) deps.crowd.hurtPed(hit, 100, hitter.x, hitter.z, 2.2);
    else deps.crowd.hurtPed(hit, 6, hitter.x, hitter.z);
    deps.pedModels[hit.id]?.stagger(0.3);
    if (!last) return;
    deps.pedModels[hitter.id]?.cheer(1.6);
    // Beaten, on the pavement: off they go.
    if (sc.kind === 'street_fight' && !r.ko) {
      r.people[r.loser] = null;
      this.letGo(sc, hit, deps);
      deps.crowd.scare(hit, hitter.x, hitter.z, 4);
    }
    this.go(r, 'back');
  }

  private telling(sc: ActiveCityScene, r: StreetRow, deps: CityLifeStepDeps): void {
    const officer = this.officer(sc, deps);
    for (const p of this.inIt(sc, r, deps)) {
      if (!p) continue;
      stand0(p);
      if (officer) face(p, officer.x, officer.z);
    }
    if (r.clock > TELLING || (!officer && r.clock > 1)) this.go(r, 'back');
  }

  /** Passers-by stop and make a ring. */
  private watch(sc: ActiveCityScene, r: StreetRow, deps: CityLifeStepDeps): void {
    if (r.onlookers.length < ONLOOKERS && r.clock > 1.5 && Math.floor(r.clock) !== Math.floor(r.clock - deps.dt)) {
      const p = deps.crowd.pedestrians.find((o) => passerBy(o) && Math.hypot(o.x - r.x, o.z - r.z) < 13 && !r.mine);
      if (p) {
        p.sceneLocked = true;
        sc.pedIds.push(p.id);
        r.onlookers.push(p.id);
      }
    }
    for (const id of [...r.onlookers]) {
      const p = deps.crowd.pedestrians[id];
      if (p.mode !== 'walk') {
        r.onlookers = r.onlookers.filter((x) => x !== id);
        this.letGo(sc, p, deps);
        continue;
      }
      const d = Math.hypot(p.x - r.x, p.z - r.z) || 1;
      if (d > 3.8) walkTo(p, r.x + ((p.x - r.x) / d) * 3.5, r.z + ((p.z - r.z) / d) * 3.5, 1.5, deps);
      else {
        stand0(p);
        face(p, r.x, r.z);
        if (r.stage === 'blows' && this.rand() < deps.dt * 0.25) deps.pedModels[id]?.cheer(1.2);
      }
    }
  }

  private dismiss(sc: ActiveCityScene, r: StreetRow, deps: CityLifeStepDeps): void {
    for (const id of r.onlookers) this.letGo(sc, deps.crowd.pedestrians[id], deps);
    r.onlookers = [];
  }

  // --- Home time --------------------------------------------------------------------------------------------------

  /** `c` is traffic again, with its driver at the wheel. */
  private driveOff(sc: ActiveCityScene, r: StreetRow, c: TrafficAgent, deps: CityLifeStepDeps): void {
    sc.carIds = sc.carIds.filter((id) => id !== c.id);
    c.sceneLocked = false;
    c.hazards = false;
    c.braking = false;
    c.offRoad = false;
    c.occupied = true;
    if (r.loose.includes(c.id)) deps.traffic.wake(c);
  }

  /** `c` stays where it is, for the tow truck. */
  private leaveCar(sc: ActiveCityScene, c: TrafficAgent): void {
    sc.carIds = sc.carIds.filter((id) => id !== c.id);
    c.sceneLocked = false;
    c.occupied = false;
    c.hazards = true;
  }

  private back(sc: ActiveCityScene, r: StreetRow, cars: TrafficAgent[], deps: CityLifeStepDeps): void {
    this.dismiss(sc, r, deps);
    const people = this.inIt(sc, r, deps);
    if (cars.length === 0) {
      sc.timer = 0;
      return;
    }
    let waiting = false;
    cars.forEach((c, k) => {
      if (!sc.carIds.includes(c.id)) return;
      const p = people[k];
      if (!p) return this.leaveCar(sc, c);
      const crumpled = c.damage.health <= c.damage.maxHealth * SMOKE_AT;
      const door = { x: c.x - r.uz * 1.9, z: c.z + r.ux * 1.9 };
      if (walkTo(p, door.x, door.z, 1.8, deps, 0.5) > 0.5 && r.clock < 10) {
        waiting = true;
        return;
      }
      // Where nobody could get round it, it limps off, whatever state it is in.
      const inTheWay = !c.offRoad && c.edge.length < ROOM_TO_PASS;
      if ((crumpled || r.mine) && !inTheWay) return this.leaveCar(sc, c);
      this.services.aboard(sc, p, deps);
      r.people[k] = null;
      this.driveOff(sc, r, c, deps);
    });
    if (waiting) return;
    if (r.people.some((p) => p !== null)) this.go(r, 'tow');
    else sc.timer = 0;
  }

  /** By the car until the truck has it, then off with the truck; nobody comes: they get it going after all. */
  private waitForTow(sc: ActiveCityScene, r: StreetRow, cars: TrafficAgent[], deps: CityLifeStepDeps): void {
    this.inIt(sc, r, deps).forEach((p, k) => {
      if (!p) return;
      const c = cars[k];
      const tow = this.scenes.find((s) => s.kind === 'tow' && s.targetWreckId === c.id);
      stand0(p);
      const at = tow ? deps.traffic.agents[tow.carIds[0]] : c;
      face(p, at.x, at.z);
      const gone = c.away || c.wrecked || Math.hypot(c.x - p.x, c.z - p.z) > 12;
      if (tow && tow.phase !== 'depart' && !gone) return;
      if (!tow && !gone && r.clock < TOW_WAIT) return;
      r.people[k] = null;
      if (tow && !gone) this.services.aboard(sc, p, deps);
      else {
        this.letGo(sc, p, deps);
        if (!gone && !c.occupied) {
          c.occupied = true;
          c.hazards = false;
          c.offRoad = false;
        }
      }
    });
    if (r.people.every((p) => p === null)) sc.timer = 0;
  }
}

/** Somebody walking along minding their own business. */
export function passerBy(p: SidewalkPed): boolean {
  return p.mode === 'walk' && !p.sceneLocked && !p.dormant && p.gangId === null && !p.crossing && !p.kerb && !p.suspect && p.walk.cross < 0;
}

export function within(p: { x: number; z: number }, deps: CityLifeStepDeps, from: number, to: number): boolean {
  const d = Math.hypot(p.x - deps.playerX, p.z - deps.playerZ);
  return d >= from && d <= to;
}

export function face(p: SidewalkPed, x: number, z: number): void {
  p.yaw = Math.atan2(x - p.x, z - p.z);
}

export function stand0(p: SidewalkPed): void {
  p.vx = p.vz = p.speed = 0;
}
