/** Finding a way over the mesh, a little at a time, and pulling it straight. */
import { OpenHeap } from '../openHeap';
import type { NavDoor, NavMesh, NavPlot, NavSpot } from './mesh';

export interface NavPoint {
  x: number;
  y: number;
  z: number;
}

export interface NavPath {
  /** Corners to walk to, in order; the start is left out, the last one is the goal. */
  points: NavPoint[];
  /**
   * False if the goal can't be reached, or if there is no floor at it, only somewhere near: the path then leads to the
   * nearest place that can. A goal closer to a wall than an agent can get counts as reached beside it.
   */
  complete: boolean;
  /** m. */
  length: number;
  /** The tiles it crosses as they were; see {@link NavPath.good}. */
  over: { plot: NavPlot; stamp: number }[];
}

interface Step {
  door: NavDoor | null;
  x: number;
  y: number;
  z: number;
  cost: number;
  from: Step | null;
  done: boolean;
  /** The rectangle it leads into. */
  plot: NavPlot;
  rect: number;
}

/** Rectangles and doors per tile are far fewer. */
const DOORS = 65536;

/** Is every tile a path crosses still as it was? */
export function pathGood(path: NavPath): boolean {
  return path.over.every((o) => !o.plot.gone && o.plot.stamp === o.stamp);
}

/** An A* search that can be spread over several frames. */
export class NavSearch {
  /** Set once the search is over; null then means that the start is no longer on the mesh. */
  path: NavPath | null = null;
  done = false;
  /** Doors looked at since it (last) began: enough to bring a fresh search to the same point. */
  spent = 0;
  private readonly heap = new OpenHeap();
  private steps = new Map<number, Step>();
  private seen = new Map<NavPlot, number>();
  private readonly top: [number, number] = [0, 0];
  private seq = 0;
  private best!: Step;
  private near = Infinity;
  private last: Step | null = null;
  private version: number;

  /**
   * `goal` need not be on the mesh. `most` doors are looked at before the search gives up and settles for the nearest
   * place it has found.
   */
  constructor(private readonly mesh: NavMesh, readonly start: NavSpot, readonly goal: NavPoint, private readonly most = 20000) {
    this.target = mesh.nearest(goal.x, goal.y, goal.z);
    this.version = mesh.version;
    this.begin();
  }
  private target: NavSpot | null;

  private begin(): void {
    this.steps.clear();
    this.seen.clear();
    while (this.heap.size) this.heap.pop(this.top);
    this.near = Infinity;
    this.last = null;
    this.spent = 0;
    const { start } = this;
    if (start.plot.gone || start.plot.rect[start.level] < 0) return this.finish(null);
    if (this.target && (this.target.plot.gone || this.target.plot.rect[this.target.level] < 0)) this.target = this.mesh.nearest(this.goal.x, this.goal.y, this.goal.z);
    const step: Step = { door: null, x: start.x, y: start.y, z: start.z, cost: 0, from: null, done: true, plot: start.plot, rect: start.plot.rect[start.level] };
    this.best = step;
    this.near = this.left(this.end(step));
    this.open(step, start.plot, start.plot.rect[start.level]);
  }

  private finish(path: NavPath | null): void {
    this.path = path;
    this.done = true;
    this.steps.clear();
    this.seen.clear();
  }

  private left(s: NavPoint): number {
    const g = this.target ?? this.goal, x = g.x - s.x, y = g.y - s.y, z = g.z - s.z;
    return Math.sqrt(x * x + y * y + z * z);
  }

  /** Is the place on the mesh that stands for the goal really at the goal? */
  private there(): boolean {
    const { goal, target } = this, { radius, cell, height } = this.mesh.rules, x = target!.x - goal.x, z = target!.z - goal.z, most = radius + cell * 1.5;
    return x * x + z * z <= most * most && Math.abs(target!.y - goal.y) <= height;
  }

  /** The place in the rectangle a step leads into that is nearest to the goal. */
  private end(s: Step): NavPoint {
    const [x0, z0, x1, z1] = s.plot.boxes[s.rect], g = this.target ?? this.goal, inset = this.mesh.rules.cell / 2;
    const x = Math.min(x1 - inset, Math.max(x0 + inset, g.x)), z = Math.min(z1 - inset, Math.max(z0 + inset, g.z));
    return { x, y: this.mesh.height(s.plot, s.rect, x, z), z };
  }

  /** Look at up to `doors` more doors. Returns whether it is done. */
  run(doors = Infinity): boolean {
    // The floor may have changed since the last time.
    if (this.version !== this.mesh.version) {
      this.version = this.mesh.version;
      const { target, mesh, goal } = this, now = mesh.nearest(goal.x, goal.y, goal.z);
      // A tile that came may have the goal's own floor.
      let changed = now?.plot !== target?.plot || now?.level !== target?.level;
      for (const [plot, turn] of this.seen) changed ||= plot.gone || plot.turn !== turn;
      this.target = now;
      if (changed) this.begin();
    }
    for (let left = doors; !this.done && left > 0; ) {
      if (!this.heap.size || this.spent >= this.most) {
        this.finish(this.trace(this.best, this.end(this.best), false));
        break;
      }
      this.heap.pop(this.top);
      if (this.top[0] < 0) {
        this.finish(this.trace(this.last!, this.last!, this.there()));
        break;
      }
      const s = this.steps.get(this.top[0])!;
      if (s.done) continue;
      s.done = true;
      left--;
      this.spent++;
      const h = this.left(this.end(s));
      if (h < this.near) {
        this.near = h;
        this.best = s;
      }
      this.open(s, s.plot, s.rect);
    }
    return this.done;
  }

  /** Every way on out of a rectangle. */
  private open(s: Step, plot: NavPlot, rect: number): void {
    if (!this.seen.has(plot)) this.seen.set(plot, plot.turn);
    const { target } = this;
    if (target && target.plot === plot && target.plot.rect[target.level] === rect) {
      const cost = s.cost + this.left(s);
      if (!this.last || cost < this.last.cost) {
        this.last = { door: null, x: target.x, y: target.y, z: target.z, cost, from: s, done: true, plot, rect };
        this.heap.push(-1, cost, this.seq++);
      }
    }
    const goal = target ?? this.goal, doors = plot.doors[rect];
    for (let i = 0; i < doors.length; i++) {
      const d = doors[i];
      if (s.door && s.door.from === d.to && back(s.door, d)) continue;
      const id = (plot.slot * DOORS + rect) * 4096 + i, k = through(s, goal, d);
      const x = d.ax + (d.bx - d.ax) * k, y = d.ay + (d.by - d.ay) * k, z = d.az + (d.bz - d.az) * k;
      const cost = s.cost + Math.sqrt((x - s.x) * (x - s.x) + (y - s.y) * (y - s.y) + (z - s.z) * (z - s.z)), old = this.steps.get(id);
      if (old && (old.done || old.cost <= cost)) continue;
      // Its doors are numbered as they are now.
      if (!this.seen.has(d.plot)) this.seen.set(d.plot, d.plot.turn);
      const step: Step = { door: d, x, y, z, cost, from: s, done: false, plot: d.plot, rect: d.to };
      this.steps.set(id, step);
      this.heap.push(id, cost + this.left(step), this.seq++);
    }
  }

  private trace(end: Step, at: NavPoint, complete: boolean): NavPath {
    const doors: NavDoor[] = [];
    for (let s: Step | null = end; s; s = s.from) if (s.door) doors.push(s.door);
    doors.reverse();
    const goal: NavPoint = { x: at.x, y: at.y, z: at.z }, points = straighten(this.mesh, this.start, doors, goal), over = new Map<NavPlot, number>([[this.start.plot, this.start.plot.stamp]]);
    for (const d of doors) over.set(d.plot, d.plot.stamp);
    let length = 0, p: NavPoint = this.start;
    for (const q of points) {
      length += Math.sqrt((q.x - p.x) * (q.x - p.x) + (q.y - p.y) * (q.y - p.y) + (q.z - p.z) * (q.z - p.z));
      p = q;
    }
    return { points, complete, length, over: [...over].map(([plot, stamp]) => ({ plot, stamp })) };
  }
}

/** The door one just came through, from the other side. */
function back(came: NavDoor, d: NavDoor): boolean {
  return d.way === (came.way ^ 2) && d.ax === came.bx && d.az === came.bz && d.bx === came.ax && d.bz === came.az;
}

/** Where a straight line from s to the goal goes through a door, from 0 at its left end to 1; the nearest end if it misses. */
function through(s: NavPoint, goal: NavPoint, d: NavDoor): number {
  const along = d.way & 1 ? 'x' : 'z', across = d.way & 1 ? 'z' : 'x', a = d.way & 1 ? d.ax : d.az, b = d.way & 1 ? d.bx : d.bz, at = d.way & 1 ? d.az : d.ax;
  if (a === b) return 0;
  const far = goal[across] - s[across], here = at - s[across];
  const t = far !== 0 ? here / far : -1, v = t >= 0 && t <= 1 ? s[along] + (goal[along] - s[along]) * t : s[along];
  return Math.min(1, Math.max(0, (v - a) / (b - a)));
}

/** Pull a string through the doors (the funnel algorithm), then cut the corners that aren't needed. */
function straighten(mesh: NavMesh, start: NavSpot, doors: readonly NavDoor[], goal: NavPoint): NavPoint[] {
  const out: NavPoint[] = [], n = doors.length;
  const left = (i: number): NavPoint => (i < n ? { x: doors[i].ax, y: doors[i].ay, z: doors[i].az } : goal), right = (i: number): NavPoint => (i < n ? { x: doors[i].bx, y: doors[i].by, z: doors[i].bz } : goal);
  // More than 0 when c is to the right of the line from a to b. Doors often lie exactly on it, and rounding must not
  // put them to either side.
  const side = (a: NavPoint, b: NavPoint, c: NavPoint): number => {
    const s = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    return s < 1e-9 && s > -1e-9 ? 0 : s;
  };
  const same = (a: NavPoint, b: NavPoint): boolean => Math.abs(a.x - b.x) + Math.abs(a.z - b.z) < 1e-9;
  let apex: NavPoint = start, l = left(0), r = right(0), li = 0, ri = 0;
  for (let i = 1; i <= n; i++) {
    const a = left(i), b = right(i);
    if (side(apex, r, b) <= 0) {
      if (same(apex, r) || side(apex, l, b) > 0) {
        r = b;
        ri = i;
      } else {
        out.push(l);
        apex = l;
        i = li;
        l = r = apex;
        ri = li;
        continue;
      }
    }
    if (side(apex, l, a) >= 0) {
      if (same(apex, l) || side(apex, r, a) < 0) {
        l = a;
        li = i;
      } else {
        out.push(r);
        apex = r;
        i = ri;
        l = r = apex;
        li = ri;
        continue;
      }
    }
  }
  out.push(goal);
  // The string only knows the rectangles it was led through. Over open floor there is often a straighter way.
  const margin = mesh.rules.cell / 2, points: NavPoint[] = [];
  let from: NavSpot | null = start;
  for (let i = 0; i < out.length; ) {
    let to = i;
    if (from) for (let k = Math.min(out.length - 1, i + 8); k > i; k--) if (!same(from, out[k]) && mesh.clear(from, out[k], margin)) {
      to = k;
      break;
    }
    const p = out[to];
    if (!same(points[points.length - 1] ?? start, p) || to === out.length - 1) points.push({ x: p.x, y: p.y, z: p.z });
    from = mesh.at(p.x, p.y, p.z);
    i = to + 1;
  }
  return points;
}

/** The whole way at once. For more than a few agents use `NavAgents`, which spreads the work. */
export function findNavPath(mesh: NavMesh, from: NavPoint, to: NavPoint): NavPath | null {
  mesh.refresh();
  const start = mesh.nearest(from.x, from.y, from.z);
  if (!start) return null;
  const s = new NavSearch(mesh, start, { x: to.x, y: to.y, z: to.z });
  s.run();
  return s.path;
}
