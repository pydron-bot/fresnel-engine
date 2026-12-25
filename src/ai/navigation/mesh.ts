/**
 * The navigation mesh: tiles of floor that come and go, each cut into rectangles that anybody can walk straight across,
 * with doors between them. Parked cars and closed gates cut holes into it while the game runs.
 */
import { colliderMaxY, colliderMinY, type Collider } from '../../physics/collision';
import { navRules, steps, WAY_X, WAY_Z, type NavRules, type NavSettings, type NavMeshTile } from './build';

/** A place on the mesh. Good until its tile is taken away. */
export interface NavSpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** @internal Its tile, and which level of that. */
  readonly plot: NavPlot;
  readonly level: number;
}

/** The way from one rectangle into another: a stretch of the edge between them. */
export interface NavDoor {
  readonly from: number;
  readonly plot: NavPlot;
  readonly to: number;
  /** Which way it leads: 0 to 3 for +x, +z, −x, −z. */
  readonly way: number;
  /** Its two ends; the first is on the left of somebody going through. */
  readonly ax: number;
  readonly ay: number;
  readonly az: number;
  readonly bx: number;
  readonly by: number;
  readonly bz: number;
}

/** A mounted tile. */
export class NavPlot {
  /** Per level, four ways: the level beside it, −1 for a wall, −2 − n for level n of the next tile. */
  readonly next: Int32Array;
  /** How many things stand on each level. */
  readonly blocked: Uint16Array;
  readonly column: Uint32Array;
  /** Per level the rectangle it is in, or −1. */
  readonly rect: Int32Array;
  /** The doors out of each rectangle, and where it is: x and z of its two corners, m. */
  doors: NavDoor[][] = [];
  boxes: [number, number, number, number][] = [];
  /** The level at the first corner of each, and how many cells it is wide and deep. */
  parts: [number, number, number][] = [];
  readonly beside: (NavPlot | null)[] = [null, null, null, null];
  /** Changes whenever its rectangles do, and whenever its doors do. */
  stamp = 0;
  turn = 0;
  dirty = false;
  gone = false;

  constructor(readonly tile: NavMeshTile, readonly slot: number) {
    const count = tile.floor.length, n = tile.rules.cells;
    this.next = new Int32Array(count * 4).fill(-1);
    this.blocked = new Uint16Array(count);
    this.rect = new Int32Array(count).fill(-1);
    this.column = new Uint32Array(count);
    for (let i = 0; i < n * n; i++) for (let a = tile.first[i]; a < tile.first[i + 1]; a++) this.column[a] = i;
    for (let a = 0; a < count; a++) {
      const c = this.column[a] % n, r = Math.floor(this.column[a] / n);
      for (let d = 0; d < 4; d++) {
        const u = c + WAY_X[d], w = r + WAY_Z[d];
        if (u < 0 || w < 0 || u >= n || w >= n) continue;
        this.next[a * 4 + d] = stepTo(tile, a, tile, w * n + u);
      }
    }
  }
}

function stepTo(from: NavMeshTile, a: number, to: NavMeshTile, column: number): number {
  for (let b = to.first[column]; b < to.first[column + 1]; b++) if (steps(from.rules, from.floor[a], from.roof[a], to.floor[b], to.roof[b])) return b;
  return -1;
}

interface Standing {
  spots: { plot: NavPlot; level: number }[];
  thing: Collider;
}

/** What {@link NavMesh.walk} did. */
export interface NavWalk {
  spot: NavSpot;
  /** The way that was shut, 0 to 3, or −1 if it got there. */
  wall: number;
}

const key = (x: number, z: number): string => `${x},${z}`;

export class NavMesh {
  readonly rules: NavRules;
  /** Side of a tile, m. */
  readonly size: number;
  /** Goes up with every change that may matter to a route. */
  version = 0;
  private readonly plots = new Map<string, NavPlot>();
  private readonly free: number[] = [];
  private slots = 0;
  private readonly things = new Map<string, Standing>();
  private readonly work: NavPlot[] = [];

  constructor(settings: NavSettings = {}) {
    this.rules = navRules(settings);
    this.size = this.rules.cell * this.rules.cells;
  }

  // ---- Tiles ----

  /** The mounted tiles, as [x, z]. */
  tiles(): [number, number][] {
    return [...this.plots.values()].map((p) => [p.tile.x, p.tile.z]);
  }

  has(x: number, z: number): boolean {
    return this.plots.has(key(x, z));
  }

  /** @internal */
  plot(x: number, z: number): NavPlot | null {
    return this.plots.get(key(x, z)) ?? null;
  }

  /** Which tile a place belongs to. */
  tileAt(x: number, z: number): [number, number] {
    return [Math.floor(x / this.size), Math.floor(z / this.size)];
  }

  /** Put a tile in, in place of the one that was there. It joins up with its neighbours at once. */
  mount(tile: NavMeshTile): void {
    if (tile.format !== 1) throw new RangeError('Not a navigation tile this version can read');
    for (const k of Object.keys(this.rules) as (keyof NavRules)[]) if (tile.rules[k] !== this.rules[k]) throw new RangeError(`This navigation tile was built for another ${k}`);
    if (tile.first.length !== this.rules.cells ** 2 + 1 || tile.first[tile.first.length - 1] !== tile.floor.length || tile.roof.length !== tile.floor.length) throw new RangeError('This navigation tile is damaged');
    this.unmount(tile.x, tile.z);
    const plot = new NavPlot(tile, this.free.pop() ?? this.slots++);
    this.plots.set(key(tile.x, tile.z), plot);
    for (let d = 0; d < 4; d++) {
      const other = this.plots.get(key(tile.x + WAY_X[d], tile.z + WAY_Z[d]));
      if (!other) continue;
      plot.beside[d] = other;
      other.beside[d ^ 2] = plot;
      this.sew(plot, d, other);
      this.sew(other, d ^ 2, plot);
    }
    for (const s of this.things.values()) this.stand(s, plot);
    this.carve(plot);
  }

  /** Take a tile out. Routes over it are found anew by their agents. */
  unmount(x: number, z: number): boolean {
    const plot = this.plots.get(key(x, z));
    if (!plot) return false;
    this.plots.delete(key(x, z));
    plot.gone = true;
    plot.stamp++;
    plot.turn++;
    this.version++;
    this.free.push(plot.slot);
    this.free.sort((a, b) => b - a);
    if (plot.dirty) this.work.splice(this.work.indexOf(plot), 1);
    for (const s of this.things.values()) s.spots = s.spots.filter((p) => p.plot !== plot);
    for (let d = 0; d < 4; d++) {
      const other = plot.beside[d];
      if (!other) continue;
      other.beside[d ^ 2] = null;
      this.sew(other, d ^ 2, null);
      this.join(other, d ^ 2);
    }
    return true;
  }

  /** Work out where one can step from the edge of a tile into the next. */
  private sew(plot: NavPlot, d: number, other: NavPlot | null): void {
    const n = this.rules.cells;
    for (let i = 0; i < n; i++) {
      const c = d === 0 ? n - 1 : d === 2 ? 0 : i, r = d === 1 ? n - 1 : d === 3 ? 0 : i;
      const u = d & 1 ? i : n - 1 - c, w = d & 1 ? n - 1 - r : i;
      for (let a = plot.tile.first[r * n + c]; a < plot.tile.first[r * n + c + 1]; a++) {
        const b = other ? stepTo(plot.tile, a, other.tile, w * n + u) : -1;
        plot.next[a * 4 + d] = b < 0 ? -1 : -2 - b;
      }
    }
  }

  /** @internal The level beside a level, or −1. {@link crossed} is then the tile it is in. */
  beside(plot: NavPlot, level: number, way: number): number {
    const b = plot.next[level * 4 + way];
    if (b === -1) return -1;
    crossed = b < 0 ? plot.beside[way]! : plot;
    return b < 0 ? -2 - b : b;
  }

  /** @internal Is this the edge of what is mounted, where nobody knows how it goes on? */
  frontier(plot: NavPlot, level: number, way: number): boolean {
    const n = this.rules.cells, i = plot.column[level], c = i % n, r = Math.floor(i / n);
    return !plot.beside[way] && (way === 0 ? c === n - 1 : way === 1 ? r === n - 1 : way === 2 ? c === 0 : r === 0);
  }

  // ---- Things in the way ----

  /**
   * Put something in the way, or move it: a parked car, a closed gate. It takes the floor it covers and an agent's radius
   * round it. For what moves all the time give the agents an obstacle instead.
   */
  block(thing: Collider): void {
    const old = this.things.get(thing.id), now: Standing = { thing, spots: [] };
    for (const p of this.reach(thing)) this.cover(now, p);
    this.swap(old?.spots ?? [], now.spots);
    this.things.set(thing.id, now);
  }

  unblock(id: string): boolean {
    const old = this.things.get(id);
    if (!old) return false;
    this.swap(old.spots, []);
    this.things.delete(id);
    return true;
  }

  private swap(old: Standing['spots'], now: Standing['spots']): void {
    // The new first: what is covered before and after stays covered, and costs nothing.
    for (const s of now) if (!s.plot.blocked[s.level]++) this.soil(s.plot);
    for (const s of old) if (!--s.plot.blocked[s.level]) this.soil(s.plot);
  }

  private soil(plot: NavPlot): void {
    if (plot.dirty) return;
    plot.dirty = true;
    this.work.push(plot);
  }

  private *reach(t: Collider): Generator<NavPlot> {
    const [x0, z0, x1, z1] = bounds(t), r = this.rules.radius, [a, b] = this.tileAt(x0 - r, z0 - r), [c, d] = this.tileAt(x1 + r, z1 + r);
    for (let z = b; z <= d; z++)
      for (let x = a; x <= c; x++) {
        const p = this.plots.get(key(x, z));
        if (p) yield p;
      }
  }

  private stand(s: Standing, plot: NavPlot): void {
    const from = s.spots.length;
    this.cover(s, plot);
    for (let i = from; i < s.spots.length; i++) plot.blocked[s.spots[i].level]++;
  }

  private cover(s: Standing, plot: NavPlot): void {
    const { cell, cells: n, radius, height } = this.rules, t = s.thing, [x0, z0, x1, z1] = bounds(t), ox = plot.tile.x * this.size, oz = plot.tile.z * this.size, lo = colliderMinY(t), hi = colliderMaxY(t);
    const at = (v: number): number => Math.min(n - 1, Math.max(0, Math.floor(v / cell)));
    if (x0 - radius > ox + this.size || x1 + radius < ox || z0 - radius > oz + this.size || z1 + radius < oz) return;
    for (let r = at(z0 - radius - oz); r <= at(z1 + radius - oz); r++)
      for (let c = at(x0 - radius - ox); c <= at(x1 + radius - ox); c++) {
        const x = ox + (c + 0.5) * cell, z = oz + (r + 0.5) * cell;
        if (gap(t, x, z) >= radius) continue;
        for (let a = plot.tile.first[r * n + c]; a < plot.tile.first[r * n + c + 1]; a++) if (plot.tile.floor[a] < hi && plot.tile.floor[a] + height > lo) s.spots.push({ plot, level: a });
      }
  }

  /**
   * Cut up to `tiles` tiles anew whose floor has been blocked or freed, the longest waiting first. Returns how many are
   * left. Agents call it, with a limit, so one frame never does them all.
   */
  refresh(tiles = Infinity): number {
    for (let i = 0; i < tiles && this.work.length; i++) {
      const plot = this.work.shift()!;
      this.carve(plot);
    }
    return this.work.length;
  }

  // ---- Rectangles and doors ----

  private carve(plot: NavPlot): void {
    const { rect, next, blocked, tile } = plot, n = this.rules.cells;
    if (plot.dirty) {
      plot.dirty = false;
      const i = this.work.indexOf(plot);
      if (i >= 0) this.work.splice(i, 1);
    }
    rect.fill(-1);
    plot.doors = [];
    plot.boxes = [];
    plot.parts = [];
    const open = (a: number): boolean => a >= 0 && !blocked[a] && rect[a] < 0;
    // The largest first would be best and take longest. Each takes the largest that starts at its corner, which is close.
    const row: number[] = [], take: number[] = [];
    for (let a = 0; a < tile.floor.length; a++) {
      if (!open(a)) continue;
      let left = a, wide = n, area = 0, w = 0, h = 0;
      for (let r = 0; left >= 0 && open(left); r++) {
        let k = 0;
        for (let b = left; k < wide && open(b) && (!r || next[row[k] * 4 + 1] === b); b = next[b * 4]) {
          row[k++] = b;
          if (next[b * 4] < 0) break;
        }
        if (!k) break;
        wide = k;
        if (wide * (r + 1) > area) {
          area = wide * (r + 1);
          w = wide;
          h = r + 1;
        }
        left = next[left * 4 + 1];
      }
      const id = plot.doors.length;
      plot.doors.push([]);
      const at = plot.column[a], x = tile.x * this.size + (at % n) * this.rules.cell, z = tile.z * this.size + Math.floor(at / n) * this.rules.cell;
      plot.parts.push([a, w, h]);
      plot.boxes.push([x, z, x + w * this.rules.cell, z + h * this.rules.cell]);
      take.length = 0;
      left = a;
      for (let r = 0; r < h; r++, left = next[left * 4 + 1]) for (let k = 0, b = left; k < w; k++, b = next[b * 4]) take.push(b);
      for (const b of take) rect[b] = id;
    }
    plot.stamp++;
    this.version++;
    this.join(plot);
    plot.beside.forEach((other, d) => other && this.join(other, d ^ 2));
  }

  /** Find the doors out of every rectangle of a tile, or only of those at one of its borders. */
  private join(plot: NavPlot, border = -1): void {
    const n = this.rules.cells;
    plot.turn++;
    plot.parts.forEach(([corner, w, h], id) => {
      const i = plot.column[corner], c = i % n, r = Math.floor(i / n);
      if (border >= 0 && !(border === 0 ? c + w === n : border === 1 ? r + h === n : border === 2 ? c === 0 : r === 0)) return;
      const out: NavDoor[] = (plot.doors[id] = []);
      for (let way = 0; way < 4; way++) this.openings(plot, id, way, out);
    });
  }

  /** Walk along one side of a rectangle and note every stretch that leads into the same one. */
  private openings(plot: NavPlot, id: number, way: number, out: NavDoor[]): void {
    const { tile, next } = plot, { cell } = this.rules, [corner, w, h] = plot.parts[id], [x0, z0, x1, z1] = plot.boxes[id], along = way & 1 ? 0 : 1, count = way & 1 ? w : h;
    let a = corner;
    if (way < 2) for (let k = (way ? h : w) - 1; k > 0; k--) a = next[a * 4 + way];
    let into: NavPlot | null = null, to = -1, from = 0, first = a, last = a;
    const close = (end: number): void => {
      if (!into) return;
      // Half a cell in from both ends, where there may be a wall.
      const long = (end - from) * cell, inset = end - from > 1 ? cell / 2 : long / 2, lo = from * cell + inset, hi = end * cell - inset;
      const p = way & 1 ? [x0 + lo, way === 1 ? z1 : z0] : [way === 0 ? x1 : x0, z0 + lo], q = way & 1 ? [x0 + hi, p[1]] : [p[0], z0 + hi], y = tile.floor[first], v = tile.floor[last];
      // Left of somebody going +x is −z, going +z is +x.
      out.push(way === 1 || way === 2 ? { from: id, plot: into, to, way, ax: q[0], ay: v, az: q[1], bx: p[0], by: y, bz: p[1] } : { from: id, plot: into, to, way, ax: p[0], ay: y, az: p[1], bx: q[0], by: v, bz: q[1] });
    };
    for (let k = 0; k < count; k++, a = next[a * 4 + along]) {
      const b = this.beside(plot, a, way), there = b < 0 || crossed.rect[b] < 0 ? null : crossed, rect = there ? there.rect[b] : -1;
      if (there !== into || rect !== to) {
        close(k);
        into = there;
        to = rect;
        from = k;
        first = a;
      }
      last = a;
    }
    close(count);
  }

  // ---- Questions ----

  /** The place on the mesh nearest to a point, at most `reach` metres away (default 2), or null. */
  nearest(x: number, y: number, z: number, reach = 2): NavSpot | null {
    if (!Number.isFinite(x + y + z)) throw new RangeError('Invalid place');
    const { cell, cells: n } = this.rules, own = this.at(x, y, z);
    if (own) return own;
    let best: NavSpot | null = null, least = reach * reach;
    const [tx0, tz0] = this.tileAt(x - reach, z - reach), [tx1, tz1] = this.tileAt(x + reach, z + reach);
    for (let tz = tz0; tz <= tz1; tz++)
      for (let tx = tx0; tx <= tx1; tx++) {
        const plot = this.plots.get(key(tx, tz));
        if (!plot) continue;
        const ox = tx * this.size, oz = tz * this.size, lim = (v: number): number => Math.min(n - 1, Math.max(0, Math.floor(v / cell)));
        for (let r = lim(z - reach - oz); r <= lim(z + reach - oz); r++)
          for (let c = lim(x - reach - ox); c <= lim(x + reach - ox); c++) {
            // The point of the cell nearest to it, a hair inside.
            const px = Math.min(ox + (c + 0.999) * cell, Math.max(ox + (c + 0.001) * cell, x)), pz = Math.min(oz + (r + 0.999) * cell, Math.max(oz + (r + 0.001) * cell, z));
            const flat = (px - x) * (px - x) + (pz - z) * (pz - z);
            if (flat >= least) continue;
            for (let a = plot.tile.first[r * n + c]; a < plot.tile.first[r * n + c + 1]; a++) {
              const dy = plot.tile.floor[a] - y, d = flat + dy * dy;
              if (plot.blocked[a] || d >= least) continue;
              least = d;
              best = this.spot(plot, a, px, pz);
            }
          }
      }
    return best;
  }

  /** The place right here, if there is floor within a step of `y`. */
  at(x: number, y: number, z: number): NavSpot | null {
    const { cell, cells: n, climb } = this.rules, [tx, tz] = this.tileAt(x, z), plot = this.plots.get(key(tx, tz));
    if (!plot) return null;
    const c = Math.min(n - 1, Math.max(0, Math.floor((x - tx * this.size) / cell))), r = Math.min(n - 1, Math.max(0, Math.floor((z - tz * this.size) / cell)));
    let best = -1, least = Math.max(climb, 0.05) + 1e-6;
    for (let a = plot.tile.first[r * n + c]; a < plot.tile.first[r * n + c + 1]; a++) {
      const d = Math.abs(plot.tile.floor[a] - y);
      if (d >= least || plot.blocked[a]) continue;
      least = d;
      best = a;
    }
    return best < 0 ? null : this.spot(plot, best, x, z);
  }

  /** @internal Height of a rectangle at a place in it. */
  height(plot: NavPlot, rect: number, x: number, z: number): number {
    const { cell, cells: n } = this.rules, c = Math.floor((x - plot.tile.x * this.size) / cell), r = Math.floor((z - plot.tile.z * this.size) / cell), i = r * n + c;
    for (let a = plot.tile.first[i]; a < plot.tile.first[i + 1]; a++) if (plot.rect[a] === rect) return this.ground(plot, a, x, z);
    return 0;
  }

  private spot(plot: NavPlot, level: number, x: number, z: number): NavSpot {
    return { x, y: this.ground(plot, level, x, z), z, plot, level };
  }

  /** Height of the floor, smooth across cells. */
  private ground(plot: NavPlot, level: number, x: number, z: number): number {
    const { cell, cells: n } = this.rules, i = plot.column[level], own = plot.tile.floor[level];
    const fx = (x - plot.tile.x * this.size) / cell - (i % n) - 0.5, fz = (z - plot.tile.z * this.size) / cell - Math.floor(i / n) - 0.5;
    const dx = fx < 0 ? 2 : 0, dz = fz < 0 ? 3 : 1, u = Math.min(0.5, Math.abs(fx)), v = Math.min(0.5, Math.abs(fz));
    const a = this.beside(plot, level, dx), pa = crossed, b = this.beside(plot, level, dz), pb = crossed;
    const ha = a < 0 ? own : pa.tile.floor[a], hb = b < 0 ? own : pb.tile.floor[b], k = a < 0 ? -1 : this.beside(pa, a, dz), hc = k < 0 ? ha + hb - own : crossed.tile.floor[k];
    return (own * (1 - u) + ha * u) * (1 - v) + (hb * (1 - u) + hc * u) * v;
  }

  /** Go straight towards a point over open floor, and stop where it ends. */
  walk(from: NavSpot, x: number, z: number): NavWalk {
    const { cell, cells: n } = this.rules, dx = still(x - from.x), dz = still(z - from.z);
    let { plot, level } = from, i = plot.column[level];
    // Cells counted over the whole world, so that tiles make no difference.
    let c = plot.tile.x * n + (i % n), r = plot.tile.z * n + Math.floor(i / n), t = 0;
    const ways = [dx > 0 ? 0 : 2, dz > 0 ? 1 : 3];
    for (;;) {
      const tx = dx > 0 ? ((c + 1) * cell - from.x) / dx : dx < 0 ? (c * cell - from.x) / dx : Infinity;
      const tz = dz > 0 ? ((r + 1) * cell - from.z) / dz : dz < 0 ? (r * cell - from.z) / dz : Infinity;
      if (Math.min(tx, tz) >= 1) return { spot: this.spot(plot, level, x, z), wall: -1 };
      // Through a corner either way round will do.
      const both = Math.abs(tx - tz) < 1e-9, order = both || tx < tz ? [0, 1] : [1, 0];
      t = Math.max(0, Math.min(tx, tz));
      let gone = false;
      for (const k of both ? order : [order[0]]) {
        const b = this.beside(plot, level, ways[k]);
        if (b < 0 || crossed.blocked[b]) continue;
        plot = crossed;
        level = b;
        i = plot.column[level];
        c = plot.tile.x * n + (i % n);
        r = plot.tile.z * n + Math.floor(i / n);
        gone = true;
        break;
      }
      if (gone) continue;
      // Exactly along the line between two cells the other side will do as well.
      const wall = ways[order[0]], v = wall & 1 ? from.x / cell - c : from.z / cell - r, over = (wall & 1 ? dx : dz) ? -1 : Math.abs(v) < 1e-6 ? (wall & 1 ? 2 : 3) : Math.abs(v - 1) < 1e-6 ? (wall & 1 ? 0 : 1) : -1;
      if (over >= 0) {
        const b = this.beside(plot, level, over), across = crossed;
        if (b >= 0 && !across.blocked[b] && this.beside(across, b, wall) >= 0 && !crossed.blocked[this.beside(across, b, wall)]) {
          plot = across;
          level = b;
          i = plot.column[level];
          c = plot.tile.x * n + (i % n);
          r = plot.tile.z * n + Math.floor(i / n);
          continue;
        }
      }
      // Stop a hair short of the edge.
      const inside = (v: number, k: number): number => Math.min((k + 1) * cell - cell * 1e-3, Math.max(k * cell + cell * 1e-3, v));
      return { spot: this.spot(plot, level, inside(from.x + dx * t, c), inside(from.z + dz * t, r)), wall };
    }
  }

  /** Move as far as the floor allows, sliding along walls. */
  slide(from: NavSpot, x: number, z: number): NavSpot {
    let at = this.walk(from, x, z);
    for (let k = 0; k < 2 && at.wall >= 0; k++) at = at.wall & 1 ? this.walk(at.spot, x, at.spot.z) : this.walk(at.spot, at.spot.x, z);
    return at.spot;
  }

  /** Can one walk straight from here to there? With `margin` there must be floor that far to both sides as well. */
  clear(from: NavSpot, to: { readonly x: number; readonly y: number; readonly z: number }, margin = 0): boolean {
    const over = (a: NavSpot, x: number, z: number): boolean => {
      const w = this.walk(a, x, z);
      return w.wall < 0 && Math.abs(w.spot.y - to.y) <= Math.max(this.rules.climb, 0.05) * 2;
    };
    if (!over(from, to.x, to.z)) return false;
    const dx = to.x - from.x, dz = to.z - from.z, l = Math.sqrt(dx * dx + dz * dz);
    if (!margin || l < 1e-9) return true;
    for (const s of [margin / l, -margin / l]) {
      const side = this.walk(from, from.x - dz * s, from.z + dx * s);
      // Next to a wall one may be closer to it, but not get closer still.
      if (side.wall >= 0) continue;
      if (!over(side.spot, to.x - dz * s, to.z + dx * s)) return false;
    }
    return true;
  }

  /** @internal Levels near a place that have a wall, a drop or something in the way beside them: where one can hide. */
  *edges(x: number, z: number, radius: number, every = 1): Generator<{ spot: NavSpot; way: number }> {
    const { cell, cells: n } = this.rules, [tx0, tz0] = this.tileAt(x - radius, z - radius), [tx1, tz1] = this.tileAt(x + radius, z + radius);
    for (let tz = tz0; tz <= tz1; tz++)
      for (let tx = tx0; tx <= tx1; tx++) {
        const plot = this.plots.get(key(tx, tz));
        if (!plot) continue;
        for (let a = 0; a < plot.tile.floor.length; a++) {
          if (plot.blocked[a]) continue;
          const i = plot.column[a], c = tx * n + (i % n), r = tz * n + Math.floor(i / n), px = (c + 0.5) * cell, pz = (r + 0.5) * cell;
          if ((px - x) * (px - x) + (pz - z) * (pz - z) > radius * radius) continue;
          for (let way = 0; way < 4; way++) {
            const along = way & 1 ? c : r;
            if (((along % every) + every) % every) continue;
            const b = this.beside(plot, a, way);
            if (b >= 0 ? !crossed.blocked[b] : this.frontier(plot, a, way)) continue;
            yield { spot: this.spot(plot, a, px, pz), way };
          }
        }
      }
  }

  /** The rectangles as [x0, z0, x1, z1, y at the first corner], for a debug view. */
  rectangles(): [number, number, number, number, number][] {
    return [...this.plots.values()].flatMap((p) => {
      const y: number[] = [];
      for (let a = p.rect.length; a--; ) if (p.rect[a] >= 0) y[p.rect[a]] = p.tile.floor[a];
      return p.boxes.map((b, i): [number, number, number, number, number] => [...b, y[i]]);
    });
  }
}

/** Set by {@link NavMesh.beside}. */
export let crossed: NavPlot;

function bounds(c: Collider): [number, number, number, number] {
  if (c.kind === 'box') return [c.minX, c.minZ, c.maxX, c.maxZ];
  if (c.kind === 'circle') return [c.x - c.radius, c.z - c.radius, c.x + c.radius, c.z + c.radius];
  const w = Math.abs(c.halfW * c.cos) + Math.abs(c.halfD * c.sin), d = Math.abs(c.halfW * c.sin) + Math.abs(c.halfD * c.cos);
  return [c.cx - w, c.cz - d, c.cx + w, c.cz + d];
}

/** A move this small, m, is rounding. */
const still = (d: number): number => (d < 1e-9 && d > -1e-9 ? 0 : d);

/** Distance from a point to a footprint, 0 inside. */
function gap(c: Collider, x: number, z: number): number {
  if (c.kind === 'circle') return Math.max(0, Math.sqrt((x - c.x) * (x - c.x) + (z - c.z) * (z - c.z)) - c.radius);
  let u: number, v: number;
  if (c.kind === 'box') {
    u = Math.max(c.minX - x, x - c.maxX, 0);
    v = Math.max(c.minZ - z, z - c.maxZ, 0);
  } else {
    const dx = x - c.cx, dz = z - c.cz;
    u = Math.max(0, Math.abs(dx * c.cos - dz * c.sin) - c.halfW);
    v = Math.max(0, Math.abs(dx * c.sin + dz * c.cos) - c.halfD);
  }
  return Math.sqrt(u * u + v * v);
}
