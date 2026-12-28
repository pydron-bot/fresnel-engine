import { dispatcher, type TownDispatch } from '../studio/townDispatch';
import {
  resolveContentPlace,
  type MapContent,
  type MissionEngine,
  type MissionScript,
  type MapJobStep,
  type StartAction,
  type DialogueLine,
} from './missions';
import type { MissionCast } from './missionCast';
import type { RoadEdge, RoadGraph } from '../../src/kits/urban/index';

interface Driver extends Pick<TownDispatch, 'applyArchetypeVehicle' | 'setHeat' | 'simulateCrossingWanted'> {
  position(): { x: number; z: number };
  vehicle(): { x: number; z: number; yaw: number; health: number; driving: boolean; archetype: string };
  /** The player's own car back to full health, unless it is a wreck. */
  mend(): void;
  give(weapon: string): void;
  message(text: string): void;
  district(): string;
}
type Roads = Pick<RoadGraph, 'nearestLane' | 'reverseOf' | 'outgoing' | 'lanePosition'>;
/** The road ahead of a car that heads along (`dx`, `dz`): the one it is on, or the straightest one from the end of it. */
export function roadAhead(roads: Roads, x: number, z: number, dx: number, dz: number, last?: RoadEdge) {
  if (!last) {
    const near = roads.nearestLane(x, z)?.edge;
    const other = near && roads.reverseOf(near);
    return other && other.dx * dx + other.dz * dz > near.dx * dx + near.dz * dz ? other : near;
  }
  let best: RoadEdge | undefined;
  for (const e of roads.outgoing.get(last.to) ?? [])
    if (!best || turn(e) > turn(best)) best = e;
  return best;
  function turn(e: RoadEdge) {
    return e.to === last!.from ? -2 : e.dx * last!.dx + e.dz * last!.dz;
  }
}
interface Actor extends StartAction {
  tag: string;
  x: number;
  z: number;
  age: number;
  gate: number;
  health: number;
  aboard?: boolean;
  nearby?: boolean;
  /** Where it was placed, to stand there again. */
  home: { x: number; z: number; heading?: number };
  /** The road it drives along, without a route of its own. */
  road?: RoadEdge;
}
const gap = (p: { x: number; z: number }, q: { x: number; z: number }) => Math.hypot(p.x - q.x, p.z - q.z);

/** Custom maps use the same simulation ticks, street actors and damage events as the campaign. */
export class CustomJobs implements MissionScript {
  private readonly actors = new Map<string, Actor>();
  private readonly cues: ReturnType<typeof dispatcher>;
  private readonly active: Actor[] = [];
  private taken?: string;
  private expired = false;
  private running = false;
  private dirty = false;
  readonly closing: DialogueLine[] = [];
  constructor(
    private jobs: MissionEngine,
    private cast: MissionCast,
    private map: MapContent,
    private driver: Driver,
    private roads?: Roads,
  ) {
    this.cues = dispatcher({
      ...driver,
      getActiveJob: () => (this.running ? jobs.getSnapshot() : null),
      triggerPayphoneJob: () => (this.expired = true),
      act: (a) => this.act(a),
    });
  }
  reset() {
    this.running = this.expired = false;
    this.taken = undefined;
    this.actors.clear();
    this.active.length = this.closing.length = 0;
    this.cast.clear();
    this.cues();
    this.driver.message('');
  }
  target(tag: string) {
    return this.actors.get(tag);
  }
  take(tag?: string) {
    const vehicle = this.target(tag ?? '');
    if (vehicle) delete vehicle.truck;
    this.taken = tag;
    this.dirty = true;
  }
  private act(a: StartAction) {
    if (a.do === 'give' && a.weapon) this.driver.give(a.weapon);
    if (!a.tag) return;
    if (a.do === 'spawnPed' || a.do === 'spawnCar') {
      const p = resolveContentPlace(a.at, this.map, { x: a.x ?? 0, z: a.z ?? 0 });
      const x = p.x + (a.off?.[0] ?? 0),
        z = p.z + (a.off?.[1] ?? 0);
      this.actors.set(a.tag, {
        ...a,
        tag: a.tag,
        x,
        z,
        home: { x, z, heading: a.heading },
        age: 0,
        gate: 0,
        health: 1,
      });
      this.dirty = true;
      return;
    }
    const v = this.actors.get(a.tag);
    if (!v) return;
    if (a.do === 'drive')
      Object.assign(v, {
        drive: true,
        age: 0,
        wait: 0,
        gate: 0,
        road: undefined,
        route: a.route ?? v.route,
        cruise: a.cruise ?? v.cruise,
      });
    if (a.do === 'tow') v.truck = a.truck;
    if (a.do === 'board' || a.do === 'alight') {
      const car = this.driver.vehicle();
      v.aboard = a.do === 'board';
      v.x = car.x + 2.5 * Math.cos(car.yaw);
      v.z = car.z - 2.5 * Math.sin(car.yaw);
      v.walkTo = undefined;
      this.dirty = true;
    }
  }
  start(step: MapJobStep) {
    this.running = true;
    this.driver.message(this.cues());
    // A call taken again begins with the car as the last try left it: too damaged to be delivered, it could never be.
    if (step.minHealth && !step.tag && this.driver.vehicle().health < step.minHealth) this.driver.mend();
    this.sync(0);
  }
  done(step: MapJobStep) {
    const last = this.jobs.stepIdx + 1 === this.jobs.activeJob!.steps.length;
    for (const a of step.done ?? []) {
      if (last && a.do === 'say') this.closing.push(...(a.lines ?? []));
      else this.cues.emit([a]);
    }
    if (last) {
      this.running = false;
      this.cast.clear();
      this.driver.message('');
    }
  }
  /**
   * Whom the running step needs is down or wrecked, and it was not the player's doing: they stand where they were
   * placed again, as in the campaign, or the step would wait for good. False for a delivery whose car is gone.
   */
  private putBack(step: MapJobStep) {
    const deliver = step.kind === 'deliver';
    const needed =
      step.kind === 'enter' || step.kind === 'pickup' || deliver
        ? step.tag ? [step.tag] : []
        : this.jobs.remainingActors().map((a) => a.tag);
    for (const tag of needed) {
      const a = this.actors.get(tag);
      if (!a || a.health > 0) continue;
      if (deliver) return false;
      if (tag === this.taken) {
        this.taken = undefined;
        // The marked car, blown up with the player at its wheel.
        if (step.kind === 'destroy') {
          this.jobs.recordEvent({ type: 'wreck', tag });
          continue;
        }
      }
      Object.assign(a, a.home, { health: 1, age: 0, gate: 0, aboard: false, road: undefined });
      this.dirty = true;
    }
    return true;
  }
  private sync(dt: number) {
    const p = this.driver.position();
    if (this.dirty) {
      this.active.length = 0;
      for (const a of this.actors.values())
        if (!a.aboard && a.health > 0 && a.tag !== this.taken) this.active.push(a);
    }
    this.cast.sync(this.jobs, p.x, p.z, this.dirty ? 1 : dt, this.active);
    this.dirty = false;
  }
  private move(a: Actor, dt: number) {
    a.age += dt;
    if (a.aboard || a.tag === this.taken) {
      const car = this.driver.vehicle();
      a.x = car.x;
      a.z = car.z;
      a.heading = car.yaw;
      if (!a.aboard) a.health = car.health;
      return;
    }
    const body = this.cast.actor(a.tag);
    if (body)
      // (Out of health a car still burns for a moment. It is gone, and counts, when it blows up.)
      a.health =
        'wrecked' in body
          ? body.wrecked ? 0 : Math.max(1e-6, body.hp / body.maxHp)
          : body.ko ? 0 : body.hp / 100;
    if (a.health <= 0) {
      this.dirty = true;
      return;
    }
    let speed = 0;
    const truck = a.truck && this.target(a.truck);
    if (truck && truck.health > 0) {
      a.heading = truck.heading ?? 0;
      a.x = truck.x - 6.8 * Math.sin(a.heading);
      a.z = truck.z - 6.8 * Math.cos(a.heading);
    } else if (a.drive && a.age >= (a.wait ?? 0)) {
      const pt = a.route?.[a.gate];
      if (pt) {
        const d = Math.hypot(pt[0] - a.x, pt[1] - a.z);
        a.heading = Math.atan2(pt[0] - a.x, pt[1] - a.z);
        speed = Math.min(d / Math.max(dt, 1e-6), a.cruise ?? 10);
        if (d <= speed * dt + 1e-6) a.gate++;
      } else if (!a.route) speed = this.cruise(a, dt);
    } else if (a.walkTo && a.age >= (a.delay ?? 0)) {
      const to = this.target(a.walkTo);
      if (to && gap(a, to) > 0.6) {
        a.heading = Math.atan2(to.x - a.x, to.z - a.z);
        speed = 2;
      }
    }
    a.x += dt * speed * Math.sin(a.heading ?? 0);
    a.z += dt * speed * Math.cos(a.heading ?? 0);
    if (!body) return;
    body.x = a.x;
    body.z = a.z;
    body.speed = speed;
    body.yaw = a.heading ?? body.yaw;
    if ('sim' in body) {
      body.sim.x = a.x;
      body.sim.z = a.z;
      body.sim.heading = body.yaw;
      body.hazards = !speed;
    }
  }
  /** Along the streets, from one junction to the next. */
  private cruise(a: Actor, dt: number) {
    const cruise = a.cruise ?? 10,
      yaw = a.heading ?? 0;
    a.road ??= this.roads && roadAhead(this.roads, a.x, a.z, Math.sin(yaw), Math.cos(yaw));
    if (!a.road) return this.roads ? 0 : cruise;
    const to = this.roads!.lanePosition(a.road, 1),
      left = gap(a, to);
    a.heading = Math.atan2(to.x - a.x, to.z - a.z);
    if (left <= cruise * dt + 0.5) a.road = roadAhead(this.roads!, a.x, a.z, 0, 0, a.road);
    return Math.min(cruise, left / Math.max(dt, 1e-6));
  }
  tick(step: MapJobStep, dt: number) {
    const text = this.cues();
    this.driver.message(text);
    if (this.expired) return text;
    // Update a truck before its trailer, even if the author placed the trailer first.
    for (const a of this.actors.values()) if (!a.truck && a.health > 0) this.move(a, dt);
    for (const a of this.actors.values()) if (a.truck && a.health > 0) this.move(a, dt);
    this.sync(dt);
    const car = this.driver.vehicle(),
      p = this.driver.position();
    if (step.minHealth && car.driving && (!step.tag || step.tag === this.taken) && car.health < step.minHealth)
      return 'The delivery car is too damaged';
    for (const f of step.fail ?? []) {
      const a = this.target(f.wrecked ?? f.down ?? f.damaged ?? f.lost ?? f.reach ?? '');
      if (!a) continue;
      if ((f.wrecked || f.down) && a.health <= 0) return f.reason;
      if (f.damaged && a.health < (f.below ?? 1)) return f.reason;
      if (f.lost) {
        if (gap(p, a) < 25) a.nearby = true;
        if (a.nearby && gap(p, a) > 90) return f.reason;
      }
      if (
        f.reach &&
        f.by?.some((tag) => {
          const other = this.target(tag);
          return other && other.health > 0 && gap(other, a) < 1.5;
        })
      )
        return f.reason;
    }
    if (!this.putBack(step)) return 'The delivery car is wrecked';
  }
  accepts(step: MapJobStep) {
    const car = this.driver.vehicle();
    if (step.kind === 'enter' || step.kind === 'deliver') {
      if (!car.driving || car.health <= 0) return false;
      if (step.tag && this.actors.has(step.tag)) return step.tag === this.taken;
      return !step.archetype || car.archetype === step.archetype;
    }
    return !step.inCar || car.driving;
  }
  scores(step: MapJobStep) {
    const n = step.near;
    if (!n) return true;
    if (n.district && !n.r) return this.driver.district() === n.district;
    const center =
      (n.tag && this.target(n.tag)) || resolveContentPlace(n.at, this.map, { x: n.x ?? 0, z: n.z ?? 0 });
    return gap(this.driver.position(), center) <= (n.r ?? 100);
  }
}
