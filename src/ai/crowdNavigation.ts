import { routeBounded, type Portal } from '../experimental/spatial';
import { SpatialHash2D } from './spatialHash';
import type { Vec2 } from './steering';

export interface CrowdRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface CrowdWalker {
  readonly x: number;
  readonly z: number;
  readonly vx: number;
  readonly vz: number;
  readonly status: 'walking' | 'blocked' | 'arrived';
  readonly avoiding: boolean;
}

interface Walker extends Vec2 {
  vx: number;
  vz: number;
  nextX: number;
  nextZ: number;
  chosen: boolean;
  status: CrowdWalker['status'];
  avoiding: boolean;
  goal: Vec2;
  speed: number;
  route: Vec2[];
}

function padded(r: CrowdRect, amount: number): CrowdRect {
  if (![r.minX, r.minZ, r.maxX, r.maxZ].every(Number.isFinite) || r.maxX <= r.minX || r.maxZ <= r.minZ)
    throw new RangeError('Invalid crowd rectangle');
  return { minX: r.minX - amount, maxX: r.maxX + amount, minZ: r.minZ - amount, maxZ: r.maxZ + amount };
}
function inside(r: CrowdRect, x: number, z: number) {
  return x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
}

// Slab intersection on a closed segment. Checking endpoints alone can skip thin walls.
function intersects(a: Vec2, x: number, z: number, r: CrowdRect) {
  const dx = x - a.x,
    dz = z - a.z;
  let lo = 0,
    hi = 1;
  if (dx === 0) {
    if (a.x < r.minX || a.x > r.maxX) return false;
  } else {
    lo = Math.max(lo, ((dx > 0 ? r.minX : r.maxX) - a.x) / dx);
    hi = Math.min(hi, ((dx > 0 ? r.maxX : r.minX) - a.x) / dx);
  }
  if (dz === 0) {
    if (a.z < r.minZ || a.z > r.maxZ) return false;
  } else {
    lo = Math.max(lo, ((dz > 0 ? r.minZ : r.maxZ) - a.z) / dz);
    hi = Math.min(hi, ((dz > 0 ? r.maxZ : r.minZ) - a.z) / dz);
  }
  return lo <= hi;
}

const tick = 1 / 60;
const horizon = 0.85;
const maxSpeed = 3;
const headings = [0, 20, -20, 40, -40, 65, -65, 90, -90, 120, -120].map((degrees) => {
  const angle = (degrees * Math.PI) / 180;
  return { sin: Math.sin(angle), cos: Math.cos(angle) };
});

function closest(dx: number, dz: number, vx: number, vz: number, seconds: number) {
  const speed2 = vx * vx + vz * vz;
  const t = speed2 > 0 ? Math.max(0, Math.min(seconds, -(dx * vx + dz * vz) / speed2)) : 0;
  return Math.hypot(dx + t * vx, dz + t * vz);
}

/** Flat local navigation for same-radius pedestrians among authored or changing rectangles.
 * Paths use a cached corner visibility graph. Nearby walkers steer independently of that graph.
 */
export class CrowdNavigation {
  private readonly area: CrowdRect;
  private readonly walkers: Walker[] = [];
  private readonly hash: SpatialHash2D<Walker>;
  private readonly nearby: Walker[] = [];
  private walls: CrowdRect[] = [];
  private corners: Vec2[] = [];
  private readonly graph = new Map<string, Portal[]>();
  private credit = 0;
  private readonly range: number;
  private replans = 0;
  private completed = 0;

  constructor(
    bounds: CrowdRect,
    readonly radius = 0.32,
  ) {
    if (!Number.isFinite(radius) || radius <= 0) throw new RangeError('Invalid crowd radius');
    this.area = padded(bounds, -radius);
    if (this.area.minX >= this.area.maxX || this.area.minZ >= this.area.maxZ)
      throw new RangeError('Crowd bounds too narrow');
    this.range = 2 * (radius + horizon * maxSpeed) + 0.15;
    this.hash = new SpatialHash2D(this.range);
  }

  get agents(): readonly CrowdWalker[] {
    return this.walkers;
  }
  get arrivals() {
    return this.completed;
  }
  get reroutes() {
    return this.replans;
  }

  private clear(a: Vec2, x: number, z: number) {
    if (!inside(this.area, x, z)) return false;
    for (const r of this.walls) if (intersects(a, x, z, r)) return false;
    return true;
  }

  /** Replace the layout atomically. Returns false if a walker must clear the proposed closure first. */
  setObstacles(rectangles: readonly CrowdRect[]): boolean {
    if (rectangles.length > 32)
      throw new RangeError('Split layouts larger than 32 obstacles into local navigation areas');
    const walls = rectangles.map((r) => padded(r, this.radius));
    if (this.walkers.some((a) => walls.some((w) => inside(w, a.x, a.z)))) return false;
    this.walls = walls;
    this.corners = [];
    this.graph.clear();
    for (const r of walls) {
      for (const x of [r.minX - 0.01, r.maxX + 0.01]) {
        for (const z of [r.minZ - 0.01, r.maxZ + 0.01]) {
          const p = { x, z };
          if (this.clear(p, x, z)) this.corners.push(p);
        }
      }
    }
    for (const [i, a] of this.corners.entries()) {
      const edges: Portal[] = [];
      for (const [j, b] of this.corners.entries())
        if (i !== j && this.clear(a, b.x, b.z))
          edges.push({ to: String(j), cost: Math.hypot(a.x - b.x, a.z - b.z), width: 2 * this.radius });
      this.graph.set(String(i), edges);
    }
    for (const a of this.walkers) if (a.status !== 'arrived') this.plan(a, true);
    return true;
  }

  /** Returns a clearance-checked route excluding start, or null for an unreachable endpoint. */
  route(start: Vec2, goal: Vec2): Vec2[] | null {
    if (!this.clear(start, start.x, start.z) || !this.clear(goal, goal.x, goal.z)) return null;
    const end = { x: goal.x, z: goal.z };
    if (this.clear(start, end.x, end.z)) return [end];
    const graph = new Map(this.graph);
    const from: Portal[] = [];
    const width = 2 * this.radius;
    graph.set('start', from);
    graph.set('goal', []);
    for (const [i, c] of this.corners.entries()) {
      const id = String(i);
      if (this.clear(start, c.x, c.z))
        from.push({ to: id, width, cost: Math.hypot(c.x - start.x, c.z - start.z) });
      if (this.clear(c, end.x, end.z))
        graph.set(id, [...graph.get(id)!, { to: 'goal', width, cost: Math.hypot(c.x - end.x, c.z - end.z) }]);
    }
    const path = routeBounded(graph, 'start', 'goal', width, graph.size).path;
    return path ? path.slice(1).map((id) => (id === 'goal' ? end : { ...this.corners[Number(id)] })) : null;
  }

  private plan(a: Walker, reroute: boolean) {
    if (reroute) this.replans++;
    a.route = this.route(a, a.goal) ?? [];
    a.status = a.route.length ? 'walking' : 'blocked';
    if (a.status === 'blocked') {
      a.vx = a.vz = 0;
      a.avoiding = false;
    }
  }

  add(start: Vec2, goal: Vec2, speed = 1.2): CrowdWalker {
    if (
      !this.clear(start, start.x, start.z) ||
      this.walkers.some((a) => Math.hypot(a.x - start.x, a.z - start.z) < 2 * this.radius)
    )
      throw new RangeError('Occupied or invalid crowd spawn');
    if (!Number.isFinite(speed) || speed <= 0 || speed > maxSpeed)
      throw new RangeError('Invalid pedestrian speed');
    const a: Walker = {
      x: start.x,
      z: start.z,
      vx: 0,
      vz: 0,
      nextX: 0,
      nextZ: 0,
      chosen: false,
      avoiding: false,
      status: 'walking',
      goal: { x: goal.x, z: goal.z },
      speed,
      route: [],
    };
    this.plan(a, false);
    this.walkers.push(a);
    return a;
  }

  retarget(agent: CrowdWalker, goal: Vec2) {
    const a = this.walkers.find((w) => w === agent);
    if (!a) throw new RangeError('Unknown pedestrian');
    a.goal = { x: goal.x, z: goal.z };
    this.plan(a, false);
  }

  private choose(a: Walker) {
    a.nextX = a.nextZ = 0;
    a.avoiding = false;
    if (a.status !== 'walking') return;
    if (Math.hypot(a.goal.x - a.x, a.goal.z - a.z) < 0.08 && this.clear(a, a.goal.x, a.goal.z)) {
      a.status = 'arrived';
      this.completed++;
      return;
    }
    // Skip visible corners. Replan if local avoidance moved behind a wall.
    for (let i = a.route.length - 1; i > 0; i--) {
      const p = a.route[i];
      if (this.clear(a, p.x, p.z)) {
        a.route.splice(0, i);
        break;
      }
    }
    if (!this.clear(a, a.route[0].x, a.route[0].z)) {
      this.plan(a, true);
      if (!a.route.length) return;
    }
    const target = a.route[0];
    const dx = target.x - a.x,
      dz = target.z - a.z;
    const length = Math.hypot(dx, dz);
    const scale = Math.min(1 / tick, a.speed / Math.max(length, 1e-9));
    const diameter = 2 * this.radius;
    const near = this.hash.queryInto(a.x, a.z, this.range, this.nearby, a);
    let best = Infinity;
    // Deterministic passing preference. Predict closest approach over the next
    // 850 ms, and reserve the actual swept step against every nearby walker.
    for (const { sin, cos } of headings) {
      const vx = scale * (dx * cos - dz * sin),
        vz = scale * (dz * cos + dx * sin);
      if (
        !this.clear(a, a.x + vx * tick, a.z + vz * tick) ||
        !this.clear(target, a.x + vx * tick, a.z + vz * tick)
      )
        continue;
      let score = 1 - cos + 0.25 * Math.hypot(vx - a.vx, vz - a.vz);
      for (const b of near) {
        const x = b.x - a.x,
          z = b.z - a.z;
        // Later walkers must respect earlier reservations. Until a walker
        // chooses, staying still must remain safe for it.
        if (closest(x, z, (b.chosen ? b.nextX : 0) - vx, (b.chosen ? b.nextZ : 0) - vz, tick) < diameter) {
          score = Infinity;
          break;
        }
        const gap = closest(x, z, b.vx - vx, b.vz - vz, horizon);
        score += Math.max(0, diameter + 0.1 - gap) * 5;
      }
      if (score < best) {
        best = score;
        a.nextX = vx;
        a.nextZ = vz;
        a.avoiding = sin !== 0;
      }
    }
    if (!Number.isFinite(best)) a.avoiding = true;
  }

  /** Fixed 60 Hz simulation. Discard excess time beyond a quarter second per call. */
  update(dt: number) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.credit += Math.min(dt, 0.25);
    while (this.credit + 1e-10 >= tick) {
      this.credit -= tick;
      this.hash.rebuild(this.walkers);
      for (const a of this.walkers) {
        this.choose(a);
        a.chosen = true;
      }
      for (const a of this.walkers) {
        a.chosen = false;
        a.vx = a.nextX;
        a.vz = a.nextZ;
        a.x += a.vx * tick;
        a.z += a.vz * tick;
      }
    }
  }
}
