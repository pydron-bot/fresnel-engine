/**
 * Where an event happens and what it may use. An event is a script (a generator, one `yield` a frame) that borrows
 * cars and people from the town, puts things in the street, shuts a road, pays or hurts, all through its {@link Stage}.
 * Whatever it borrowed goes back when it ends, however it ends: cars drive on, people walk on, roads open, and what is
 * left lying about is cleared once nobody is looking.
 */
import type { CharacterModel, Outfit } from '../../../src/kits/characters/index';
import type { RoadEdge, SidewalkPed, TrafficAgent, WildlifeAnimal } from '../../../src/kits/urban/index';
import type { EventEnd, EventRun } from '../../../src/index';
import type { PlaceLife } from '../places/types';
import type { CityLifeStepDeps } from '../livingCity';
import { walkTo } from '../cityServices';
import { driveOn, onward, roadLeft, straightOn } from '../laneTrack';
import type { ModelKind } from './models';
import type { EventProps, Thing, Water } from './props';

/** What the game does for events: the only way they touch it. */
export interface EventHooks {
  toast(text: string): void;
  /** The police radio, or the radio in the car. */
  scanner(text: string): void;
  say(who: string, text: string, seconds?: number): void;
  sting(name: 'go' | 'pass' | 'fail' | 'event'): void;
  pay(amount: number, reason: string): void;
  /** The player did wrong, seen or not: stars' worth, and what. */
  heat(stars: number, reason: string): void;
  hurt(amount: number): void;
  /** Slow the player's car to this share of its speed over a second (water, snow). */
  drag(share: number): void;
  shake(amount: number): void;
  sound(name: string, x: number, z: number, gain?: number, rate?: number): void;
  /** Goes on for as long as it is asked for, frame by frame. */
  loop(key: string, name: string, x: number, z: number, gain?: number, rate?: number): void;
  /** A blast with all that comes with it. Nobody's doing. */
  blast(size: 'grenade' | 'rocket' | 'car', x: number, z: number): void;
  sparks(x: number, y: number, z: number, scale: number): void;
  firework(x: number, y: number, z: number, r: number, g: number, b: number): void;
  /** Something the player can't drive or walk through, turned `yaw`; null takes it away. */
  solid(id: string, at: { x: number; z: number; yaw: number; w: number; l: number; h: number } | null): void;
  /** Send the player's route there; null gives it back to whatever it was for. */
  guide(to: { x: number; z: number } | null): void;
  /** The power is out this far round here (`setPowerCut`). */
  power(x: number, z: number, radius: number): void;
  /** Fog on top of the weather's, 0..1. */
  fog(amount: number): void;
  /** The police helicopter, when the police have no use for it: where it is, how it lies, how fast its rotor turns. */
  heli(at: { x: number; y: number; z: number; yaw: number; pitch: number; bank: number; rotor: number } | null): void;
  heliFree(): boolean;
  /** The bay's shark, led to where it is to be seen; null and it goes where it likes. */
  shark(at: { x: number; z: number; heading: number } | null): void;
  hasShark(): boolean;
  /** One of the herds' animals, here now; with `back`, it is theirs again. */
  beast(kind: string, x: number, z: number, back?: WildlifeAnimal): WildlifeAnimal | null;
  /** The town hears of it: said by people later ({area} and {when} are filled in). */
  gossip(lines: readonly string[], x: number, z: number): void;
  /** Someone will remember the player for it. */
  remember(p: SidewalkPed, delta: number): void;
  areaAt(x: number, z: number): string;
  /** A mission, a race, a run: nothing big now, and nothing in its way. */
  busy(): boolean;
}

export type NoiseKind = 'horn' | 'shot' | 'blast' | 'crash';
export interface Noise { kind: NoiseKind; x: number; z: number; at: number; byPlayer: boolean }

export interface Spot { edge: RoadEdge; t: number; x: number; z: number; yaw: number }

export interface SpotWish {
  min?: number;
  max?: number;
  /** Road without a junction beyond it, m. */
  length?: number;
  /** Something else it must be. */
  ok?: (x: number, z: number, edge: RoadEdge) => boolean;
}

/** Further off than this nobody makes out a car appearing, m. */
const TOO_FAR_TO_SEE = 95;
const FAR_CAR = 28;
/** Leftovers are cleared out of sight, or after this long whether or not, s. */
const LITTER_SECONDS = 45;

/** Between the events: the hooks, this frame's town, and what the last ones left. */
export class EventWorld {
  deps!: CityLifeStepDeps;
  readonly noises: Noise[] = [];
  /** Which way the player is going, and how fast, smoothed. */
  headX = 0;
  headZ = 1;
  pace = 0;
  weekday = 0;
  raining = 0;
  /** Lightning just struck near by (the passing storm's flash), 0..1. */
  lightning = 0;
  /** A place on the radar, or null. */
  mark: { x: number; z: number } | null = null;
  private lastX = Number.NaN;
  private lastZ = 0;
  private readonly litter: { things: Thing[]; waters: Water[]; x: number; z: number; age: number }[] = [];
  private readonly redress: { p: SidewalkPed; age: number }[] = [];
  private readonly repaint: { a: TrafficAgent; hex: number; wear: number; age: number }[] = [];
  private readonly taken: TrafficAgent[] = [];

  constructor(readonly hooks: EventHooks, readonly props: EventProps, readonly life: Pick<PlaceLife, 'wild' | 'docks' | 'beachwear'>) {}

  step(dt: number, deps: CityLifeStepDeps): void {
    this.deps = deps;
    const { playerX: x, playerZ: z } = deps;
    if (Number.isFinite(this.lastX)) {
      const vx = (x - this.lastX) / dt, vz = (z - this.lastZ) / dt, v = Math.hypot(vx, vz);
      // A respawn or a lift is not a direction.
      if (v < 90) {
        this.pace += (v - this.pace) * Math.min(1, dt * 2);
        if (v > 0.8) {
          const k = Math.min(1, dt * 3);
          this.headX += (vx / v - this.headX) * k;
          this.headZ += (vz / v - this.headZ) * k;
        }
      }
    }
    this.lastX = x;
    this.lastZ = z;
    while (this.noises.length > 0 && deps.simTime - this.noises[0].at > 2.5) this.noises.shift();
    this.tidy(dt);
  }

  noise(kind: NoiseKind, x: number, z: number, byPlayer: boolean): void {
    this.noises.push({ kind, x, z, at: this.deps?.simTime ?? 0, byPlayer });
  }

  /** The player has just taken this car. */
  took(a: TrafficAgent): void {
    this.taken.push(a);
  }

  wasTaken(a: TrafficAgent): boolean {
    return this.taken.includes(a);
  }

  forgetTaken(): void {
    this.taken.length = 0;
  }

  far(x: number, z: number): number {
    return Math.hypot(x - this.deps.playerX, z - this.deps.playerZ);
  }

  /** Nobody would see something appear or vanish here. */
  hidden(x: number, z: number): boolean {
    const d = this.far(x, z);
    return d > TOO_FAR_TO_SEE || (d > 26 && !(this.deps.inView?.(x, z) ?? false));
  }

  /** How far (x, z) lies ahead of the player rather than behind, -1..1. */
  ahead(x: number, z: number): number {
    const dx = x - this.deps.playerX, dz = z - this.deps.playerZ;
    const n = (Math.hypot(dx, dz) || 1) * (Math.hypot(this.headX, this.headZ) || 1);
    return (dx * this.headX + dz * this.headZ) / n;
  }

  leave(things: Thing[], waters: Water[], x: number, z: number): void {
    if (things.length + waters.length > 0) this.litter.push({ things, waters, x, z, age: 0 });
  }

  dressLater(p: SidewalkPed): void {
    this.redress.push({ p, age: 0 });
  }

  paintLater(a: TrafficAgent, hex: number, wear: number): void {
    this.repaint.push({ a, hex, wear, age: 0 });
  }

  /** Everything still lying about, gone at once (the map is being left). */
  clear(): void {
    for (const l of this.litter) for (const t of [...l.things, ...l.waters]) t.gone = true;
    this.litter.length = 0;
    this.mark = null;
  }

  get tidied(): boolean {
    return this.litter.length + this.redress.length + this.repaint.length === 0;
  }

  private tidy(dt: number): void {
    for (let i = this.litter.length - 1; i >= 0; i--) {
      const l = this.litter[i];
      l.age += dt;
      for (const w of l.waters) w.size *= Math.exp(-dt * 0.22);
      const late = l.age > LITTER_SECONDS;
      // Past its time and still in view, it sinks away rather than blinking out.
      if (late) for (const t of l.things) t.h *= Math.exp(-dt * 3);
      if (!(l.age > 1 && this.hidden(l.x, l.z)) && l.age < LITTER_SECONDS + 1.5) continue;
      for (const t of [...l.things, ...l.waters]) t.gone = true;
      this.litter.splice(i, 1);
    }
    for (let i = this.redress.length - 1; i >= 0; i--) {
      const r = this.redress[i];
      r.age += dt;
      if (r.p.sceneLocked ? r.age < 90 : !this.hidden(r.p.x, r.p.z) && r.age < 90) continue;
      if (!r.p.sceneLocked) this.deps.restorePedLook(r.p);
      this.redress.splice(i, 1);
    }
    for (let i = this.repaint.length - 1; i >= 0; i--) {
      const r = this.repaint[i];
      if (r.a.sceneLocked || (!r.a.away && !this.hidden(r.a.x, r.a.z) && !r.a.wrecked)) continue;
      if (!r.a.wrecked) { this.deps.traffic.updateAgentPaint(r.a, r.hex); r.a.wear = r.wear; }
      this.repaint.splice(i, 1);
    }
  }
}

export type Script = Generator<void, void, void>;

export interface StageRules {
  /** The longest it may go on, s (default 170). Its roads open again then, whatever has happened. */
  readonly limit?: number;
  /** The player this far from the middle of it has left it behind, m (default 230). */
  readonly leave?: number;
  /** Shuts roads or fills the street: makes way for a mission. */
  readonly blocks?: boolean;
}

interface Borrowed { a: TrafficAgent; paint: number; wear: number; painted: boolean }

export class Stage implements EventRun<EventWorld> {
  /** The middle of it: what the radar shows and distances are taken from. The player, until it is somewhere. */
  x: number;
  z: number;
  clock = 0;
  intensity = 0.5;
  /** On the radar. */
  marked = true;
  private guiding = false;
  private script: Script | null = null;
  private readonly cars: Borrowed[] = [];
  /** Those the player has driven off in. The town has put them back in its traffic somewhere else. */
  private readonly driven = new Set<TrafficAgent>();
  private readonly people = new Set<SidewalkPed>();
  /** For how long each of them has been running away, s. */
  private readonly running = new Map<SidewalkPed, number>();
  private readonly dressed = new Set<SidewalkPed>();
  private readonly closed: RoadEdge[] = [];
  private readonly things: Thing[] = [];
  private readonly waters: Water[] = [];
  private readonly solids = new Set<string>();
  private readonly tasks: ((dt: number) => boolean | void)[] = [];
  private readonly undo: (() => void)[] = [];

  constructor(readonly world: EventWorld, readonly rand: () => number, private readonly rules: StageRules = {}, readonly id = 'event') {
    this.x = world.deps.playerX;
    this.z = world.deps.playerZ;
  }

  begin(script: Script): this {
    this.script = script;
    return this;
  }

  get hooks(): EventHooks { return this.world.hooks; }
  get deps(): CityLifeStepDeps { return this.world.deps; }
  get dt(): number { return this.world.deps.dt; }

  // --- Running -------------------------------------------------------------------------------------------------------

  step(dt: number): boolean {
    this.clock += dt;
    for (const p of this.people) this.running.set(p, p.mode === 'flee' ? (this.running.get(p) ?? 0) + dt : 0);
    for (const c of [...this.cars]) if (this.world.wasTaken(c.a)) { this.driven.add(c.a); this.letGo(c.a); }
    this.unshow();
    if (this.clock > (this.rules.limit ?? 170) || this.world.far(this.x, this.z) > (this.rules.leave ?? 230)) return false;
    if ((this.rules.blocks || this.guiding) && this.hooks.busy()) return false;
    for (let i = 0; i < this.tasks.length; i++) if (this.tasks[i](dt) === false) this.tasks.splice(i--, 1);
    if (this.marked) this.world.mark = this;
    return this.script ? !this.script.next().done : false;
  }

  end(world: EventWorld, _why: EventEnd): void {
    if (world.mark === this) world.mark = null;
    this.unshow();
    this.script?.return();
    this.script = null;
    for (const fn of this.undo.reverse()) fn();
    this.guide(null);
    this.openRoads();
    for (const id of this.solids) this.hooks.solid(id, null);
    this.solids.clear();
    for (const c of [...this.cars]) this.letGo(c.a);
    for (const p of [...this.people]) this.dismiss(p);
    world.leave(this.things.filter((t) => !t.gone), this.waters.filter((w) => !w.gone), this.x, this.z);
  }

  /** Run this every frame beside the script, until it returns false. */
  also(task: (dt: number) => boolean | void): void {
    this.tasks.push(task);
  }

  /** When it is over, whatever happens. */
  finally(fn: () => void): void {
    this.undo.push(fn);
  }

  *wait(seconds: number): Script {
    for (let t = 0; t < seconds; t += this.dt) yield;
  }

  /** Until `done`, or `most` seconds: true if it was done. */
  *until(done: () => boolean, most = 60): Generator<void, boolean, void> {
    for (let t = 0; t < most; t += this.dt) {
      if (done()) return true;
      yield;
    }
    return false;
  }

  between(a: number, b: number): number {
    return a + this.rand() * (b - a);
  }

  pick<T>(from: readonly T[]): T {
    return from[Math.floor(this.rand() * from.length)];
  }

  // --- Where ---------------------------------------------------------------------------------------------------------

  /** Some road ahead of the player that nobody is looking at yet, or null. */
  spot(wish: SpotWish = {}): Spot | null {
    const { graph, traffic } = this.deps;
    const fast = this.deps.playerInCar ? Math.min(1, this.world.pace / 22) : 0;
    const min = (wish.min ?? 42) + fast * 22, max = (wish.max ?? 90) + fast * 45;
    let best: Spot | null = null;
    let score = -Infinity;
    for (const edge of graph.edges) {
      if (edge.length < 14 || edge.style === 'causeway' || traffic.closedRoads.has(edge)) continue;
      const t0 = 0.35 + this.rand() * 0.2;
      const t = wish.length ? Math.max(0.1, Math.min(t0, 1 - (wish.length + 1) / edge.length)) : t0;
      const p = graph.lanePosition(edge, t, 0);
      const d = this.world.far(p.x, p.z);
      if (d < min || d > max || !this.world.hidden(p.x, p.z)) continue;
      if (wish.length && roadLeft(graph, edge, t, wish.length) < wish.length) continue;
      if (wish.ok && !wish.ok(p.x, p.z, edge)) continue;
      const s = this.world.ahead(p.x, p.z) + this.rand() * 0.6 - Math.abs(d - (min + max) / 2) / (max - min);
      if (s <= score) continue;
      score = s;
      best = { edge, t, x: p.x, z: p.z, yaw: Math.atan2(edge.dx, edge.dz) };
    }
    if (best) {
      this.x = best.x;
      this.z = best.z;
    }
    return best;
  }

  /** `right` m to the driving side of the middle of the road and `on` m along it from `at`. */
  off(at: { x: number; z: number; yaw: number }, right: number, on = 0): { x: number; z: number } {
    return { x: at.x - Math.cos(at.yaw) * right + Math.sin(at.yaw) * on, z: at.z + Math.sin(at.yaw) * right + Math.cos(at.yaw) * on };
  }

  /** How far along the road's direction from `at` something is, m. */
  along(at: { x: number; z: number; yaw: number }, to: { x: number; z: number }): number {
    return (to.x - at.x) * Math.sin(at.yaw) + (to.z - at.z) * Math.cos(at.yaw);
  }

  /** The picture shakes, the less the further off it is; not at all past `reach` m. */
  shakeFor(at: { x: number; z: number }, reach: number, most: number): void {
    const k = 1 - this.world.far(at.x, at.z) / reach;
    if (k > 0) this.hooks.shake(k * most);
  }

  /** Said to the player only if they are near enough for it to mean anything. */
  tell(text: string, r = 75): void {
    if (this.near(this, r)) this.hooks.toast(text);
  }

  /** Somebody here says it, and the player is near enough to hear. */
  say(who: string, text: string, seconds?: number): void {
    if (this.near(this, 55)) this.hooks.say(who, text, seconds);
  }

  /** As `tell`, once they are near enough to see for themselves. */
  hint(text: string, r = 58): void {
    this.also(() => {
      if (!this.near(this, r)) return;
      this.hooks.toast(text);
      this.hooks.sting('event');
      return false;
    });
  }

  groundAt(x: number, z: number): number {
    return this.deps.surfaceY(x, z);
  }

  near(at: { x: number; z: number }, r: number): boolean {
    return this.world.far(at.x, at.z) < r;
  }

  /** The player has stopped beside it: how one says yes to something. */
  stopped(at: { x: number; z: number }, r: number): boolean {
    return this.near(at, r) && this.world.pace < 1.4;
  }

  /** The player heard doing `kind` within `r` m of it in the last moments. */
  heard(kind: NoiseKind, at: { x: number; z: number }, r: number): boolean {
    return this.world.noises.some((n) => n.byPlayer && n.kind === kind && Math.hypot(n.x - at.x, n.z - at.z) < r);
  }

  /** Send the player's route there; null gives it back. It goes back by itself when the event is over. */
  guide(to: { x: number; z: number } | null): void {
    if (to === null && !this.guiding) return;
    this.guiding = to !== null;
    this.hooks.guide(to);
  }

  // --- Cars ----------------------------------------------------------------------------------------------------------

  /** One of the town's cars of the first of these kinds there is, far from here, stood on its lane at `at` and held. */
  car(kinds: readonly string[], at: { edge: RoadEdge; t: number }, offset = 2.6, paint?: number): TrafficAgent | null {
    const { traffic, playerX, playerZ } = this.deps;
    for (const kind of kinds) {
      let best: TrafficAgent | null = null;
      let far = FAR_CAR;
      for (const a of traffic.agents) {
        if (a.archetype !== kind || a.sceneLocked || a.call || a.parked || a.wrecked || a.away || a.home || a.loose) continue;
        const d = Math.hypot(a.x - playerX, a.z - playerZ);
        if (d <= far || !this.world.hidden(a.x, a.z)) continue;
        far = d;
        best = a;
      }
      if (!best) continue;
      this.clearLane(at, offset);
      this.cars.push({ a: best, paint: best.paintHex, wear: best.wear, painted: paint !== undefined });
      traffic.standOnLane(best, at.edge, at.t, offset);
      if (paint !== undefined) {
        traffic.updateAgentPaint(best, paint);
        // Under a coat of dust it could be any colour.
        best.wear = Math.min(best.wear, 0.12);
      }
      return best;
    }
    return null;
  }

  /** Whoever is driving just where something is to stand is somewhere else instead. */
  private clearLane(at: { edge: RoadEdge; t: number }, offset: number): void {
    const { traffic, graph, playerX, playerZ } = this.deps;
    const p = graph.lanePosition(at.edge, at.t, offset);
    for (const a of traffic.agents) {
      if (a.sceneLocked || a.away || a.home || a.parked || Math.hypot(a.x - p.x, a.z - p.z) > 9 || !this.world.hidden(a.x, a.z)) continue;
      traffic.recycleAgentNear(a, playerX, playerZ, 60, 130);
    }
  }

  /** Let it drive as traffic does, at up to `top` m/s: it can be hit, shoved, shot at and taken. Still this event's. */
  free(a: TrafficAgent, top: number, hurry = 0): void {
    if (this.driven.has(a)) return;
    a.sceneLocked = false;
    a.offRoad = false;
    a.siteAhead = 0;
    a.maxSpeed = top;
    a.speed = Math.min(top, Math.max(a.speed, top * 0.6));
    a.panicTimer = hurry;
  }

  /** Hold it again where it is. */
  hold(a: TrafficAgent): void {
    if (this.driven.has(a)) return;
    a.sceneLocked = true;
    a.speed = 0;
  }

  /** Drive a held car on along its road and straight over the junctions, at up to `speed`, pulling up over the last metres. False at the end of the road, and when the player has it. */
  drive(a: TrafficAgent, speed: number, offset = a.laneOffset): boolean {
    if (this.driven.has(a)) return false;
    const left = (1 - a.t) * a.edge.length;
    const last = left < 14 && !straightOn(this.deps.graph, a.edge);
    const want = last ? Math.min(speed, left * 0.7) : speed;
    driveOn(this.deps.graph, a, a.speed + Math.max(-9 * this.dt, Math.min(5 * this.dt, want - a.speed)), this.dt, offset, straightOn);
    return !(last && left < 1.5);
  }

  /** It is no longer there to use: wrecked, taken by the player, or put away. */
  lost(a: TrafficAgent): boolean {
    return a.wrecked || a.away || this.taken(a);
  }

  /** The player got into it, now or at any time since this began. */
  taken(a: TrafficAgent): boolean {
    return this.driven.has(a) || this.world.wasTaken(a);
  }

  /** The player drove into it. */
  rammed(a: TrafficAgent): boolean {
    if (a.damage.lastPlayerHit > this.deps.simTime - 1.2) return true;
    return this.deps.playerInCar && this.world.pace > 4.5 && this.near(a, 2.6 + (a.sim.body?.reach ?? 2.4));
  }

  /** Call one of the town's services here by road (`TrafficSystem.dispatch`). It is this event's until it is let go. */
  send(kind: 'police' | 'firetruck' | 'ambulance' | 'tow_truck', to: { x: number; z: number }, short = 8, siren = true): TrafficAgent | null {
    const { traffic, playerX, playerZ } = this.deps;
    const a = traffic.dispatch(kind, to.x, to.z, { fromX: playerX, fromZ: playerZ, minR: 60, maxR: 190, short, emergency: siren, maxOff: 30 });
    if (a) this.cars.push({ a, paint: a.paintHex, wear: a.wear, painted: false });
    return a;
  }

  /** Somebody gets out of `a`, on the side nearer `to`. */
  out(a: TrafficAgent, to: { x: number; z: number }, outfit?: Outfit, back = 0): SidewalkPed | null {
    const right = -Math.cos(a.yaw) * (to.x - a.x) + Math.sin(a.yaw) * (to.z - a.z) >= 0 ? 1 : -1;
    const p = this.person(this.off(a, right * ((a.sim.body?.halfWidth ?? 1) + 0.7), -back), outfit);
    if (p) {
      this.face(p, to);
      this.hooks.sound('door', a.x, a.z);
    }
    return p;
  }

  /** `p` makes for `a` and gets in: true once they have, or once there is no `a` to get into (they walk off). */
  board(p: SidewalkPed, a: TrafficAgent, speed = 2.6): boolean {
    if (!this.people.has(p)) return true;
    if (this.taken(a)) {
      this.dismiss(p);
      return true;
    }
    const right = -Math.cos(a.yaw) * (p.x - a.x) + Math.sin(a.yaw) * (p.z - a.z) >= 0 ? 1 : -1;
    const door = this.off(a, right * ((a.sim.body?.halfWidth ?? 1) + 0.6));
    if (this.go(p, door.x, door.z, speed, 0.6) > 0.6) return false;
    this.vanish(p);
    return true;
  }

  /** A held car shoves whatever is in front of it out of the way, and the player's too. How many it hit. */
  plough(a: TrafficAgent): number {
    const { traffic } = this.deps;
    const reach = a.sim.body?.reach ?? 2.4;
    const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
    let hits = 0;
    for (const b of traffic.agents) {
      if (b === a || b.away || b.sceneLocked) continue;
      const dx = b.x - a.x, dz = b.z - a.z;
      const along = dx * fx + dz * fz, across = dx * fz - dz * fx;
      if (along < -reach || along > reach + (b.sim.body?.reach ?? 2.4) || Math.abs(across) > 2.1) continue;
      if (b.loose && b.looseTime < 0.6) continue;
      traffic.wake(b);
      b.sim.vx = fx * a.speed * 0.8 + fz * Math.sign(across || 1) * a.speed * 0.35;
      b.sim.vz = fz * a.speed * 0.8 - fx * Math.sign(across || 1) * a.speed * 0.35;
      b.sim.yawRate = (across > 0 ? 1 : -1) * Math.min(3, a.speed * 0.16);
      traffic.damageAgent(b, a.speed * 1.4, a.speed, false);
      this.hooks.sound(a.speed > 11 ? 'crash_heavy' : 'crash_mid', b.x, b.z);
      this.hooks.sparks((a.x + b.x) / 2, 0.8, (a.z + b.z) / 2, 1.2);
      hits++;
    }
    return hits;
  }

  /** Gone: somewhere else, out of sight, an ordinary car again. */
  away(a: TrafficAgent): void {
    this.letGo(a);
    if (!this.lost(a)) this.deps.traffic.recycleAgentNear(a, this.deps.playerX, this.deps.playerZ, 70, 150);
  }

  letGo(a: TrafficAgent): void {
    const i = this.cars.findIndex((c) => c.a === a);
    if (i < 0) return;
    const c = this.cars.splice(i, 1)[0];
    const { traffic } = this.deps;
    if (c.painted) this.world.paintLater(a, c.paint, c.wear);
    if (this.taken(a) || a.away) {
      a.sceneLocked = a.emergency = a.hazards = false;
      return;
    }
    a.sceneLocked = false;
    if (a.call) traffic.endCall(a);
    a.emergency = a.hazards = a.braking = false;
    a.siteAhead = 0;
    a.panicTimer = 0;
    a.pitch = 0;
    if (a.wrecked) return;
    if (a.occupied) a.offRoad = false;
    a.maxSpeed = a.edge.speedLimit * 0.85;
    // Left somewhere that is no lane, it finds its own way back.
    const lane = this.deps.graph.lanePosition(a.edge, a.t, a.laneOffset);
    if (Math.hypot(lane.x - a.x, lane.z - a.z) > 1.5) traffic.wake(a);
  }

  // --- People --------------------------------------------------------------------------------------------------------

  /** Somebody from far away, here now, dressed for it. Null when the town has nobody to spare. */
  person(at: { x: number; z: number }, outfit?: Outfit): SidewalkPed | null {
    const { crowd } = this.deps;
    let best: SidewalkPed | null = null;
    let far = 30;
    for (const p of crowd.pedestrians) {
      if (p.sceneLocked || p.gangId !== null || p.mode !== 'walk') continue;
      const d = this.world.far(p.x, p.z);
      if (d <= far || !this.world.hidden(p.x, p.z)) continue;
      far = d;
      best = p;
    }
    if (!best) return null;
    const clear = this.deps.collide?.(at.x, at.z) ?? at;
    best.x = clear.x;
    best.z = clear.z;
    best.hp = 100;
    best.injured = best.ko = best.suspect = best.provoked = false;
    best.burning = best.cower = best.vx = best.vz = best.speed = 0;
    this.enlist(best);
    if (outfit) this.dress(best, outfit);
    return best;
  }

  /**
   * Out of it: knocked down, fighting, or running for more than `patience` seconds. Somebody who only jumped out of the
   * way of a car (1.5 s) comes back to what they were doing, and with 9 so does somebody who was frightened.
   */
  quit(p: SidewalkPed, patience = 2): boolean {
    return p.mode === 'flee' ? (this.running.get(p) ?? 0) > patience : p.mode !== 'walk';
  }

  has(p: SidewalkPed): boolean {
    return this.people.has(p);
  }

  private enlist(p: SidewalkPed): void {
    p.sceneLocked = true;
    p.cower = 0;
    this.people.add(p);
  }

  dress(p: SidewalkPed, outfit: Outfit): void {
    this.model(p)?.setOutfit(outfit);
    this.dressed.add(p);
  }

  model(p: SidewalkPed): CharacterModel | undefined {
    return this.deps.pedModels[p.id];
  }

  /** Up to `n` of whoever is walking by within `r` m of it stop and are this event's. */
  bystanders(n: number, at: { x: number; z: number }, r = 34): SidewalkPed[] {
    return this.deps.crowd.pedestrians
      .filter((p) => !p.sceneLocked && p.mode === 'walk' && p.gangId === null && Math.hypot(p.x - at.x, p.z - at.z) < r)
      .sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z))
      .slice(0, n)
      .map((p) => { this.enlist(p); return p; });
  }

  /** People come and watch: they stand round it at about `ring` m, some of them filming. */
  onlookers(n: number, at: { x: number; z: number }, ring: number): SidewalkPed[] {
    const all = this.bystanders(n, at);
    const turn = this.rand() * 6.28;
    all.forEach((p, i) => {
      const a = turn + (i / Math.max(1, all.length)) * 6.28;
      const r = ring + (i % 3) * 0.8;
      const film = i % 5 < 2;
      let asked = 0;
      this.also(() => {
        if (!this.people.has(p)) return false;
        if (p.mode !== 'walk') return;
        const to = { x: at.x + Math.sin(a) * r, z: at.z + Math.cos(a) * r };
        if (asked < 9 && this.go(p, to.x, to.z, 1.9, 0.7) > 0.7) {
          asked += this.dt;
          return;
        }
        this.face(p, at);
        if (film) this.film(p);
      });
    });
    return all;
  }

  /** A phone up in front of them. */
  film(p: SidewalkPed): void {
    const y = this.groundAt(p.x, p.z) + 1.42;
    this.show('box', p.x + Math.sin(p.yaw) * 0.42 - Math.cos(p.yaw) * 0.16, y, p.z + Math.cos(p.yaw) * 0.42 + Math.sin(p.yaw) * 0.16, p.yaw, 0x1b1f27, 0.15, 0.08, 0.012);
    this.model(p)?.hail(0.2);
  }

  /** On foot to (x, z); returns how far is left, m, or Infinity if they can't (knocked down, running, fighting). */
  go(p: SidewalkPed, x: number, z: number, speed: number, near = 0.4): number {
    if (p.mode !== 'walk') return Infinity;
    return walkTo(p, x, z, speed, this.deps, near);
  }

  face(p: SidewalkPed, at: { x: number; z: number }): void {
    p.vx = p.vz = p.speed = 0;
    p.yaw = Math.atan2(at.x - p.x, at.z - p.z);
  }

  /** On their feet and doing as they're told. */
  up(p: SidewalkPed): boolean {
    return p.mode === 'walk' || p.mode === 'flee';
  }

  /** Off the street: into a car, a house. They turn up again somewhere else as whoever they were. */
  vanish(p: SidewalkPed): void {
    if (!this.people.delete(p)) return;
    this.dressed.delete(p);
    this.deps.crowd.recycleFarFrom(p, this.deps.playerX + 95, this.deps.playerZ + 95, this.deps.restorePedLook);
  }

  /** They walk on, one of the crowd again. */
  dismiss(p: SidewalkPed): void {
    if (!this.people.delete(p)) return;
    p.sceneLocked = false;
    p.suspect = false;
    p.cower = 0;
    if (this.dressed.delete(p)) this.world.dressLater(p);
    if (p.mode === 'walk') this.deps.crowd.resumeWalking(p);
  }

  /** Everybody within `r` m runs from it, this event's people too if `all`. */
  panic(x: number, z: number, r: number, all = false): void {
    for (const p of this.deps.crowd.pedestrians) {
      if (p.mode !== 'walk' || (p.sceneLocked && !(all && this.people.has(p))) || Math.hypot(p.x - x, p.z - z) > r) continue;
      this.deps.crowd.scare(p, x, z, 4 + this.rand() * 3);
    }
  }

  // --- Things --------------------------------------------------------------------------------------------------------

  /** Something in the street, on the ground there, until the event is over and nobody is looking. */
  put(kind: ModelKind, x: number, z: number, yaw = 0, color = 0xffffff, up = 0): Thing {
    const t = this.world.props.put(kind, x, this.groundAt(x, z) + up, z, yaw, color);
    this.things.push(t);
    return t;
  }

  /** The same for this frame only: something in a hand, on a car. */
  show(kind: ModelKind, x: number, y: number, z: number, yaw: number, color: number, w = 1, h = 1, l = 1): void {
    const t = this.world.props.put(kind, x, y, z, yaw, color);
    t.w = w;
    t.h = h;
    t.l = l;
    this.once.push(t);
  }
  private readonly once: Thing[] = [];

  private unshow(): void {
    for (const t of this.once) t.gone = true;
    this.once.length = 0;
  }

  water(kind: Water['kind'], x: number, z: number, size: number): Water {
    const w = this.world.props.water(kind, x, this.groundAt(x, z) + 0.045, z, size);
    this.waters.push(w);
    return w;
  }

  solid(name: string, at: { x: number; z: number; yaw: number }, w: number, l: number, h = 2): void {
    const id = `${this.id}:${name}`;
    this.solids.add(id);
    this.hooks.solid(id, { ...at, w, l, h });
  }

  soft(name: string): void {
    const id = `${this.id}:${name}`;
    if (this.solids.delete(id)) this.hooks.solid(id, null);
  }

  /** Thrown, falling, bouncing, rolling to a stop: `lift` is how far its middle rides above the ground as it lies. */
  throw(t: Thing, vx: number, vy: number, vz: number, lift = 0, rolls = false): void {
    const spin = this.between(-5, 5);
    if (rolls) {
      t.roll = Math.PI / 2;
      t.yaw = Math.atan2(vx, vz);
    }
    this.also((dt) => {
      if (t.gone) return false;
      vy -= 9.8 * dt;
      const x = t.x + vx * dt, z = t.z + vz * dt;
      const clear = this.deps.collide?.(x, z);
      if (clear && Math.hypot(clear.x - x, clear.z - z) > 0.05) {
        vx *= -0.3;
        vz *= -0.3;
      } else {
        t.x = x;
        t.z = z;
      }
      t.y += vy * dt;
      const floor = this.groundAt(t.x, t.z) + lift;
      const v = Math.hypot(vx, vz);
      if (t.y <= floor) {
        t.y = floor;
        if (vy < -2.4) this.hooks.sound('knock', t.x, t.z, Math.min(1, -vy / 9));
        vy = vy < -1.2 ? -vy * 0.32 : 0;
        const drag = Math.exp(-dt * (rolls ? 0.5 : 2.6));
        vx *= drag;
        vz *= drag;
      }
      if (rolls) t.pitch += (v * dt) / Math.max(0.2, lift);
      else if (t.y > floor + 0.02) t.yaw += spin * dt;
      return !(vy === 0 && v < 0.15);
    });
  }

  /** Water from `from` onto `to`, this frame. */
  hose(from: { x: number; z: number }, to: { x: number; z: number }): void {
    if (!this.every(0.05)) return;
    this.deps.particles.emit({ x: from.x, y: this.groundAt(from.x, from.z) + 1.2, z: from.z, vx: (to.x - from.x) * 1.3, vy: 3.2, vz: (to.z - from.z) * 1.3, gravity: -8, drag: 0.1, life: 0.8, sizeStart: 0.16, sizeEnd: 0.6, colorStart: 0xdff3ff, colorEnd: 0xa9cbe0, additive: false });
    this.hooks.loop('hose', 'hose', from.x, from.z);
  }

  /** Something worth having, there for whoever gets to it first. */
  loot(kind: ModelKind, at: { x: number; z: number }, value: number, what: string, onTake?: () => void): Thing {
    const t = this.put(kind, at.x, at.z, this.rand() * 6.28);
    this.also(() => {
      if (t.gone) return false;
      if (!this.near(t, this.deps.playerInCar ? 2.9 : 1.7)) return;
      t.gone = true;
      this.hooks.sound('pickup', t.x, t.z);
      this.hooks.pay(value, what);
      onTake?.();
      return false;
    });
    return t;
  }

  // --- The road ------------------------------------------------------------------------------------------------------

  /** Shut the road this piece is part of, junction to junction, both ways, until the event ends at the latest. */
  close(edge: RoadEdge): void {
    const { graph, traffic } = this.deps;
    // Back to the junction it comes from, then along it to the next, each piece both ways.
    let back = graph.reverseOf(edge);
    for (let n = 0; back && n < 40; n++) {
      const on = onward(graph, back);
      if (!on) break;
      back = on;
    }
    let e: RoadEdge | null = (back && graph.reverseOf(back)) ?? edge;
    for (let n = 0; e && n < 80; n++) {
      for (const way of [e, graph.reverseOf(e)]) {
        if (!way || traffic.closedRoads.has(way)) continue;
        traffic.closedRoads.add(way);
        this.closed.push(way);
      }
      e = onward(graph, e);
    }
  }

  openRoads(): void {
    for (const e of this.closed) this.deps.traffic.closedRoads.delete(e);
    this.closed.length = 0;
  }

  // --- Fire, smoke and light -----------------------------------------------------------------------------------------

  /** It burns this frame: flames `size` m across and the smoke off them. */
  fire(x: number, y: number, z: number, size: number): void {
    const { particles, simTime, dt } = this.deps;
    if (Math.floor(simTime * 22) !== Math.floor((simTime - dt) * 22)) {
      const a = simTime * 37.7, r = size * 0.42 * Math.abs(Math.sin(simTime * 13.1));
      particles.emit({ x: x + Math.sin(a) * r, y: y + 0.1, z: z + Math.cos(a) * r, vx: 0, vy: 1.6 + size * 0.7, vz: 0, sizeStart: size * 0.75, sizeEnd: size * 0.12, life: 0.55 + size * 0.1, colorStart: 0xffb347, colorEnd: 0xd8330c, additive: true, gravity: 0 });
    }
    if (Math.floor(simTime * 5) !== Math.floor((simTime - dt) * 5)) this.smoke(x, y + size * 0.9, z, size, 0x2b2724);
    this.hooks.loop(`fire-${this.id}`, 'fire', x, z, Math.min(1.4, 0.5 + size * 0.3));
  }

  smoke(x: number, y: number, z: number, size: number, color = 0x9aa3ad): void {
    this.deps.particles.emit({ x, y, z, vx: 0.35, vy: 1.3 + size * 0.35, vz: 0.15, sizeStart: size * 0.5, sizeEnd: size * 1.9, life: 1.7 + size * 0.3, colorStart: color, colorEnd: color, additive: false, gravity: 0, alpha: 0.7 });
  }

  dust(x: number, z: number, size: number, count = 10, color = 0xb9ab95): void {
    this.deps.particles.burst({ x, y: this.groundAt(x, z) + 0.3, z, count, speedMax: 2 + size * 1.6, sizeStart: size * 0.5, sizeEnd: size * 1.6, lifeMin: 0.6, lifeMax: 1.6, colorStart: color, colorEnd: color, additive: false, gravity: -1.6 });
  }

  /** True once every `seconds`, on the beat. */
  every(seconds: number, phase = 0): boolean {
    const t = this.deps.simTime + phase;
    return Math.floor(t / seconds) !== Math.floor((t - this.dt) / seconds);
  }
}
