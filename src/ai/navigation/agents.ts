/**
 * Everybody who walks on a navigation mesh: they ask for ways, follow them, keep out of each other's way, and find new
 * ones when the floor changes. The work of one tick is counted in doors and tiles, not in milliseconds, so the same
 * calls give the same walk on every machine.
 */
import { SpatialHash2D } from '../spatialHash';
import type { NavMesh, NavSpot } from './mesh';
import { NavSearch, pathGood, type NavPath, type NavPoint } from './path';

export type NavStatus = 'idle' | 'searching' | 'walking' | 'waiting' | 'arrived';

export interface NavAgentSpec {
  position: NavPoint;
  /** m; not more than the mesh was built for. Default: that. */
  radius?: number;
  /** m/s (default 1.4) and m/s² (default 10). */
  speed?: number;
  acceleration?: number;
}

export interface NavAgentsOptions {
  /** Doors that searches may look at per tick, all agents together (default 300). */
  search?: number;
  /** Tiles cut anew per tick after something was put in the way (default 1). */
  tiles?: number;
}

/** Something that moves by itself and has to be walked round: a car, the player. Set its place every tick. */
export interface NavObstacle {
  x: number;
  y: number;
  z: number;
  radius: number;
}

interface Body extends NavObstacle {
  vx: number;
  vz: number;
  height: number;
  /** Has already chosen its step in this tick. */
  chosen: boolean;
  nextX: number;
  nextZ: number;
}

const TICK = 1 / 60;
/** How far ahead they look for each other, s. */
const AHEAD = 1.4;
/** Ways to turn, tried in this order: cosine and sine of 0, ±20, ±40, ±65, ±90 and ±120 degrees. */
const TURNS: readonly (readonly [number, number])[] = [
  [1, 0], [0.9396926, 0.3420201], [0.9396926, -0.3420201], [0.7660444, 0.6427876], [0.7660444, -0.6427876], [0.4226183, 0.9063078], [0.4226183, -0.9063078], [0, 1], [0, -1], [-0.5, 0.8660254], [-0.5, -0.8660254],
];
const PACES = [1, 0.5] as const;

export class NavAgent implements Body {
  x: number;
  y: number;
  z: number;
  vx = 0;
  vz = 0;
  radius: number;
  height: number;
  speed: number;
  acceleration: number;
  status: NavStatus = 'idle';
  /** In words, why it does what it does. */
  why = '';
  /** Where it wants to go, and the corners on the way there, the next one first. */
  goal: NavPoint | null = null;
  route: NavPoint[] = [];
  /** @internal */ chosen = false;
  /** @internal */ nextX = 0;
  /** @internal */ nextZ = 0;
  /** @internal */ near = 0.1;
  /** @internal The goal its route was made for. */ planned: NavPoint | null = null;
  /** @internal */ path: NavPath | null = null;
  /** @internal */ search: NavSearch | null = null;
  /** @internal */ wants = false;
  /** @internal */ version = -1;
  /** @internal Ticks since it was last told a way, and since it last got nearer. */ rested = 0;
  /** @internal */ stuck = 0;
  /** @internal */ left = Infinity;

  constructor(readonly id: number, spec: NavAgentSpec, mesh: NavMesh) {
    const { x, y, z } = spec.position, most = mesh.rules.radius;
    this.radius = spec.radius ?? most;
    this.speed = spec.speed ?? 1.4;
    this.acceleration = spec.acceleration ?? 10;
    this.height = mesh.rules.height;
    if (!Number.isFinite(x + y + z)) throw new RangeError('Invalid place for an agent');
    if (!(this.radius > 0) || this.radius > most + 1e-9) throw new RangeError(`An agent on this mesh may have a radius of up to ${most} m`);
    if (!(this.speed > 0 && this.speed < 100) || !(this.acceleration > 0 && this.acceleration < 1000)) throw new RangeError('Invalid agent speed');
    this.x = x;
    this.y = y;
    this.z = z;
  }

  /** Walk there, and stop within `near` metres (default 0.1). Call it as often as the goal moves. */
  go(goal: NavPoint, near = 0.1): void {
    if (!Number.isFinite(goal.x + goal.y + goal.z) || !(near >= 0)) throw new RangeError('Invalid goal');
    const g = this.goal, same = g && g.x === goal.x && g.y === goal.y && g.z === goal.z && near === this.near;
    if (same) return;
    this.near = near;
    this.goal = { x: goal.x, y: goal.y, z: goal.z };
    if (!g || this.status === 'arrived' || this.status === 'waiting') {
      this.status = 'searching';
      this.why = 'looking for a way';
      this.rested = REST;
      this.wants = true;
    }
    this.left = Infinity;
    this.stuck = 0;
  }

  stop(): void {
    this.goal = this.planned = this.path = this.search = null;
    this.route = [];
    this.wants = false;
    this.status = 'idle';
    this.why = '';
  }

  /** Put it somewhere at once. It looks for a new way to its goal. */
  place(at: NavPoint): void {
    if (!Number.isFinite(at.x + at.y + at.z)) throw new RangeError('Invalid place for an agent');
    this.x = at.x;
    this.y = at.y;
    this.z = at.z;
    this.vx = this.vz = 0;
    this.route = [];
    this.path = this.search = null;
    if (this.goal) {
      this.wants = true;
      this.rested = REST;
      this.status = 'searching';
    }
  }

  /** What is left to walk, m. */
  get distance(): number {
    let sum = 0, x = this.x, z = this.z;
    for (const p of this.route) {
      sum += Math.sqrt((p.x - x) * (p.x - x) + (p.z - z) * (p.z - z));
      x = p.x;
      z = p.z;
    }
    return sum;
  }
}

/** Ticks between two searches for the same agent: a goal that moves all the time isn't searched for all the time. */
const REST = 15;

interface AgentRecord {
  id: number;
  numbers: number[];
  status: NavStatus;
  why: string;
  goal: NavPoint | null;
  planned: NavPoint | null;
  route: NavPoint[];
  /** `good`: the floor on it was still as it was when it was found. */
  path: { complete: boolean; length: number; tiles: [number, number][]; good: boolean } | null;
  search: { start: NavPoint; goal: NavPoint; spent: number } | null;
  wants: boolean;
}

/** Plain data: it can be cloned, sent and stored as JSON. */
export interface NavAgentsState {
  format: 1;
  credit: number;
  next: number;
  agents: AgentRecord[];
  queue: number[];
  /** Where they are now and how wide, and where they were at the last tick. */
  obstacles: { at: [number, number, number, number]; was: [number, number]; speed: [number, number] }[];
}

export class NavAgents {
  private readonly list: NavAgent[] = [];
  private readonly things: { of: NavObstacle; body: Body; x: number; z: number }[] = [];
  private readonly queue: NavAgent[] = [];
  private bodies: Body[] = [];
  private readonly near: Body[] = [];
  private hash = new SpatialHash2D<Body>(1);
  private credit = 0;
  private next = 1;
  private readonly doors: number;
  private readonly cuts: number;

  constructor(readonly mesh: NavMesh, options: NavAgentsOptions = {}) {
    this.doors = options.search ?? 300;
    this.cuts = options.tiles ?? 1;
    if (!(this.doors >= 1) || !(this.cuts >= 1)) throw new RangeError('Agents need at least one door and one tile a tick');
  }

  get agents(): readonly NavAgent[] {
    return this.list;
  }

  add(spec: NavAgentSpec): NavAgent {
    const a = new NavAgent(this.next, spec, this.mesh);
    this.next++;
    this.list.push(a);
    return a;
  }

  remove(agent: NavAgent): boolean {
    const i = this.list.indexOf(agent);
    if (i < 0) return false;
    this.list.splice(i, 1);
    const q = this.queue.indexOf(agent);
    if (q >= 0) this.queue.splice(q, 1);
    return true;
  }

  /** Have them walk round something that moves. Change the object's place yourself, before each `update`. */
  avoid<T extends NavObstacle>(thing: T): T {
    if (!Number.isFinite(thing.x + thing.y + thing.z) || !(thing.radius > 0)) throw new RangeError('Invalid obstacle');
    this.things.push({ of: thing, x: thing.x, z: thing.z, body: { x: thing.x, y: thing.y, z: thing.z, vx: 0, vz: 0, radius: thing.radius, height: this.mesh.rules.height, chosen: true, nextX: 0, nextZ: 0 } });
    return thing;
  }

  forget(thing: NavObstacle): boolean {
    const i = this.things.findIndex((t) => t.of === thing);
    if (i >= 0) this.things.splice(i, 1);
    return i >= 0;
  }

  /** Fixed steps of 1/60 s. More than a quarter of a second at once is dropped. */
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.credit += Math.min(dt, 0.25);
    const ticks = Math.floor((this.credit + 1e-10) / TICK);
    // Obstacles went from where they were to where they are in all of these ticks.
    for (const t of this.things) {
      if (!ticks) break;
      t.body.vx = (t.of.x - t.x) / (ticks * TICK);
      t.body.vz = (t.of.z - t.z) / (ticks * TICK);
      t.body.y = t.of.y;
      t.body.radius = t.of.radius;
    }
    for (let i = 1; i <= ticks; i++) {
      this.credit -= TICK;
      for (const t of this.things) {
        t.body.x = t.x + (t.of.x - t.x) * ((i - 1) / ticks);
        t.body.z = t.z + (t.of.z - t.z) * ((i - 1) / ticks);
        t.body.nextX = t.body.vx;
        t.body.nextZ = t.body.vz;
      }
      this.tick();
    }
    if (ticks)
      for (const t of this.things) {
        t.x = t.of.x;
        t.z = t.of.z;
      }
  }

  private tick(): void {
    const { mesh, list } = this;
    mesh.refresh(this.cuts);
    this.think();
    let reach = 0, wide = 0;
    this.bodies = [...list, ...this.things.map((t) => t.body)];
    for (const b of this.bodies) {
      reach = Math.max(reach, Math.sqrt(b.vx * b.vx + b.vz * b.vz));
      wide = Math.max(wide, b.radius);
    }
    for (const a of list) reach = Math.max(reach, a.speed);
    const range = Math.max(1, 2 * wide + 2 * reach * AHEAD);
    if (range > this.hash.cellSize || range < this.hash.cellSize / 4) this.hash = new SpatialHash2D<Body>(range);
    this.hash.rebuild(this.bodies);
    for (const a of list) {
      const from = this.follow(a);
      a.chosen = true;
      if (!from || (!a.nextX && !a.nextZ)) continue;
      const to = mesh.slide(from, a.x + a.nextX * TICK, a.z + a.nextZ * TICK);
      // Kept until all have chosen, as the others reckon with it.
      a.nextX = (to.x - a.x) / TICK;
      a.nextZ = (to.z - a.z) / TICK;
      a.y = to.y;
    }
    for (const a of list) {
      a.chosen = false;
      a.vx = a.nextX;
      a.vz = a.nextZ;
      a.x += a.vx * TICK;
      a.z += a.vz * TICK;
    }
  }

  /** Give this tick's doors to those who wait for a way, first come, first served. */
  private think(): void {
    for (const a of this.list) {
      a.rested++;
      if (a.goal && a.version !== this.mesh.version) {
        a.version = this.mesh.version;
        if (a.status === 'waiting') a.wants = true;
        else if (a.path && !pathGood(a.path)) {
          a.wants = true;
          a.why = 'the floor on the way has changed';
        }
      }
      if (a.goal && a.planned && !a.search) {
        const x = a.goal.x - a.planned.x, y = a.goal.y - a.planned.y, z = a.goal.z - a.planned.z, d = Math.sqrt(x * x + y * y + z * z);
        // Far away a little to the side makes no difference.
        if (d > 0 && d > Math.min(4, a.distance * 0.1)) a.wants = true;
      }
      if (a.wants && a.goal && a.rested >= REST && !this.queue.includes(a)) this.queue.push(a);
    }
    for (let left = this.doors; left > 0 && this.queue.length; ) {
      const a = this.queue[0];
      if (!a.goal || !a.wants) {
        this.queue.shift();
        continue;
      }
      if (!a.search) {
        const start = this.mesh.nearest(a.x, a.y, a.z);
        if (!start) {
          this.queue.shift();
          a.wants = false;
          this.wait(a, 'there is no floor here');
          continue;
        }
        a.search = new NavSearch(this.mesh, start, a.goal);
      }
      const { search } = a, before = search.spent;
      const over = search.run(left);
      // Looking at nothing still takes a turn.
      left -= Math.max(1, search.spent - before);
      if (!over) return;
      this.queue.shift();
      a.search = null;
      a.wants = false;
      a.rested = 0;
      if (!search.path) {
        a.wants = true;
        continue;
      }
      a.path = search.path;
      a.planned = search.goal;
      a.route = search.path.points.map((p) => ({ ...p }));
      a.version = this.mesh.version;
      a.left = Infinity;
      a.stuck = 0;
      a.status = 'walking';
      a.why = search.path.complete ? 'on the way' : 'no way leads there; going as near as it can';
    }
  }

  private wait(a: NavAgent, why: string): void {
    a.status = 'waiting';
    a.why = why;
    a.route = [];
  }

  /** Choose the next step along the route. Returns where it stands, or null if it isn't on the mesh. */
  private follow(a: NavAgent): NavSpot | null {
    const { mesh } = this;
    a.nextX = a.nextZ = 0;
    const spot = mesh.at(a.x, a.y, a.z);
    if (!spot) {
      // Without its tile nobody knows where the floor is: better stand still than walk off.
      const out = mesh.has(...mesh.tileAt(a.x, a.z)) ? mesh.nearest(a.x, a.y, a.z) : null;
      if (!out) {
        if (a.goal) this.wait(a, 'there is no floor here');
        return null;
      }
      // Something was put where it stands: straight out of it.
      const x = out.x - a.x, z = out.z - a.z, l = Math.sqrt(x * x + z * z);
      if (l > 1e-9) this.choose(a, null, x / l, z / l, Math.min(a.speed, l / TICK));
      if (l < a.speed * TICK) a.y = out.y;
      return null;
    }
    a.y = spot.y;
    if (!a.route.length || !a.goal) {
      this.choose(a, spot, 0, 0, 0);
      return spot;
    }
    const last = a.route[a.route.length - 1], gx = last.x - a.x, gz = last.z - a.z, end = Math.sqrt(gx * gx + gz * gz);
    const complete = a.path?.complete ?? false;
    if (a.route.length === 1 && end <= (complete ? Math.max(a.near, 0.02) : 0.1)) {
      a.route = [];
      if (complete || this.at(a)) {
        const moved = a.planned && (a.goal.x !== a.planned.x || a.goal.y !== a.planned.y || a.goal.z !== a.planned.z);
        if (moved) a.wants = true;
        else {
          a.status = 'arrived';
          a.why = 'there';
        }
      } else this.wait(a, 'no way leads there; this is as near as it gets');
      this.choose(a, spot, 0, 0, 0);
      return spot;
    }
    if (a.route.length > 1) {
      const p = a.route[0], d = Math.sqrt((p.x - a.x) * (p.x - a.x) + (p.z - a.z) * (p.z - a.z));
      if (d < 0.05 || mesh.clear(spot, a.route[1], mesh.rules.cell / 2)) a.route.shift();
    }
    const p = a.route[0], dx = p.x - a.x, dz = p.z - a.z, d = Math.sqrt(dx * dx + dz * dz), far = a.route.length > 1 ? Infinity : d;
    // Slow enough to stop at the end.
    const pace = Math.min(a.speed, Math.sqrt(2 * a.acceleration * 0.5 * far), d > 1e-9 ? Math.max(d / TICK, a.speed * 0.2) : 0);
    this.choose(a, spot, d > 1e-9 ? dx / d : 0, d > 1e-9 ? dz / d : 0, Math.min(pace, far / TICK));
    this.watch(a, spot, p);
    return spot;
  }

  /** Near enough to its goal, though there is no floor right at it? */
  private at(a: NavAgent): boolean {
    const x = a.goal!.x - a.x, y = a.goal!.y - a.y, z = a.goal!.z - a.z;
    return x * x + y * y + z * z <= a.near * a.near;
  }

  /** Notice when it gets no further, or was pushed behind a corner. */
  private watch(a: NavAgent, spot: NavSpot, p: NavPoint): void {
    const left = a.distance;
    if (left < a.left - 0.1) {
      a.left = left;
      if (a.stuck >= 30 && a.path?.complete) a.why = 'on the way';
      a.stuck = 0;
      return;
    }
    a.stuck++;
    if (a.stuck >= 30 && a.path?.complete) a.why = 'somebody is in the way';
    // Somebody stands where it wants to go. It waits next to them and looks again every other second.
    if (a.stuck >= 60 && left < a.radius * 5 && a.route.length === 1) {
      this.wait(a, 'somebody stands there');
      a.wants = true;
      a.rested = REST - 120;
      return;
    }
    if (a.stuck % 30 === 0 && !this.mesh.clear(spot, p)) a.wants = true;
    else if (a.stuck % 180 === 0) a.wants = true;
  }

  /** The step nearest to the one it wants that runs into nobody. */
  private choose(a: NavAgent, spot: NavSpot | null, dx: number, dz: number, pace: number): void {
    const near = this.near, reach = Math.min(this.hash.cellSize, 2 * a.radius + 2 * a.speed * AHEAD + 1), n = this.hash.gather(a.x, a.z, reach, near, a);
    const change = a.acceleration * TICK;
    let best = Infinity;
    const consider = (wx: number, wz: number, off: number): void => {
      // As near to the wish as its legs allow within this tick.
      const ux = wx - a.vx, uz = wz - a.vz, u = Math.sqrt(ux * ux + uz * uz), k = u > change ? change / u : 1, vx = a.vx + ux * k, vz = a.vz + uz * k;
      let score = off;
      for (let i = 0; i < n; i++) {
        const b = near[i];
        if (b.y > a.y + a.height || b.y + b.height < a.y) continue;
        const x = b.x - a.x, z = b.z - a.z, r = a.radius + b.radius;
        // Who has chosen will do just that; who hasn't may stand still.
        const sx = (b.chosen ? b.nextX : 0) - vx, sz = (b.chosen ? b.nextZ : 0) - vz, now = Math.sqrt(x * x + z * z), then = Math.sqrt((x + sx * TICK) * (x + sx * TICK) + (z + sz * TICK) * (z + sz * TICK));
        if (then < r && then < now - 1e-9) score += 100 + (r - then) * 100;
        const t = meet(x, z, b.vx - wx, b.vz - wz, r + 0.05);
        if (t < AHEAD) score += 2.5 * (1 - t / AHEAD);
      }
      if (score >= best) return;
      if (spot && pace > 0 && (vx || vz)) {
        // Not into a wall, now or soon.
        if (this.mesh.walk(spot, a.x + vx * TICK, a.z + vz * TICK).wall >= 0) score += 1;
        else if (off > 0 && this.mesh.walk(spot, a.x + wx * 0.4, a.z + wz * 0.4).wall >= 0) score += 0.7;
        if (score >= best) return;
      }
      best = score;
      a.nextX = vx;
      a.nextZ = vz;
    };
    if (pace > 0)
      for (const p of PACES)
        for (const [c, s] of TURNS) {
          const x = (dx * c - dz * s) * pace * p, z = (dz * c + dx * s) * pace * p;
          consider(x, z, 1 - c + (1 - p) * 0.8 + (0.15 * Math.sqrt((x - a.vx) * (x - a.vx) + (z - a.vz) * (z - a.vz))) / a.speed);
          if (best < 0.2 && c === 1 && p === 1) return;
        }
    consider(0, 0, pace > 0 ? 1.6 : 0);
  }

  // ---- Saving ----

  /** Everything about the agents. Tiles and what is in their way belong to the mesh: put those back first. */
  save(): NavAgentsState {
    const at = (p: NavPoint | null): NavPoint | null => p && { x: p.x, y: p.y, z: p.z };
    return {
      format: 1, credit: this.credit, next: this.next, queue: this.queue.map((a) => a.id),
      obstacles: this.things.map((t) => ({ at: [t.of.x, t.of.y, t.of.z, t.of.radius], was: [t.x, t.z], speed: [t.body.vx, t.body.vz] })),
      agents: this.list.map((a) => ({
        id: a.id, status: a.status, why: a.why, goal: at(a.goal), planned: at(a.planned), route: a.route.map((p) => ({ ...p })), wants: a.wants,
        // JSON has no Infinity.
        numbers: [a.x, a.y, a.z, a.vx, a.vz, a.radius, a.speed, a.acceleration, a.near, a.rested, a.stuck, a.left === Infinity ? -1 : a.left, +(a.version === this.mesh.version)],
        path: a.path && { complete: a.path.complete, length: a.path.length, good: pathGood(a.path), tiles: a.path.over.map((o): [number, number] => [o.plot.tile.x, o.plot.tile.z]) },
        search: a.search && { start: at(a.search.start)!, goal: at(a.search.goal)!, spent: a.search.spent },
      })),
    };
  }

  /** Go on from a saved state over the same mesh. Agents and obstacles a game holds stay the same objects, by their number. */
  restore(state: NavAgentsState): void {
    if (state?.format !== 1) throw new RangeError('Not a state of agents this version can read');
    if (state.obstacles.length !== this.things.length) throw new RangeError(`Hand over the ${state.obstacles.length} moving obstacles of this state to avoid() first`);
    const known = new Map(this.list.map((a) => [a.id, a])), { mesh } = this;
    this.credit = state.credit;
    this.next = state.next;
    this.list.length = this.queue.length = 0;
    for (const r of state.agents) {
      const n = r.numbers, a = known.get(r.id) ?? new NavAgent(r.id, { position: { x: n[0], y: n[1], z: n[2] }, radius: n[5] }, mesh);
      [a.x, a.y, a.z, a.vx, a.vz, a.radius, a.speed, a.acceleration, a.near, a.rested, a.stuck, a.left] = n;
      if (a.left < 0) a.left = Infinity;
      Object.assign(a, { status: r.status, why: r.why, wants: r.wants, goal: r.goal && { ...r.goal }, planned: r.planned && { ...r.planned }, route: r.route.map((p) => ({ ...p })), path: null, search: null });
      a.version = n[12] ? mesh.version : -1;
      if (r.path) {
        const over = r.path.tiles.map(([x, z]) => mesh.plot(x, z));
        a.path = { points: a.route, complete: r.path.complete, length: r.path.length, over: over.flatMap((plot) => (plot ? [{ plot, stamp: r.path!.good ? plot.stamp : -1 }] : [])) };
        if (over.includes(null)) a.wants = true;
      }
      if (r.search) {
        const start = mesh.at(r.search.start.x, r.search.start.y, r.search.start.z);
        if (start) (a.search = new NavSearch(mesh, start, { ...r.search.goal })).run(r.search.spent);
      }
      this.list.push(a);
    }
    for (const id of state.queue) this.queue.push(this.list.find((a) => a.id === id)!);
    state.obstacles.forEach((o, i) => {
      const t = this.things[i];
      [t.of.x, t.of.y, t.of.z, t.of.radius] = o.at;
      [t.x, t.z] = o.was;
      [t.body.vx, t.body.vz] = o.speed;
    });
  }
}

/** When two circles that close at (vx, vz) touch, s; Infinity if they don't. At once when they overlap and still close. */
function meet(x: number, z: number, vx: number, vz: number, r: number): number {
  const c = x * x + z * z - r * r, b = x * vx + z * vz;
  if (b >= 0) return Infinity;
  if (c <= 0) return 0;
  const a = vx * vx + vz * vz, h = b * b - a * c;
  return h < 0 ? Infinity : (-b - Math.sqrt(h)) / a;
}
