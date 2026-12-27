/**
 * Where boats are on a map and where they can go (`planHarbour`): what they bump into, who lies at which pier, the
 * open water as a grid with ways through it, and helmsmen that follow them. Worked out from the map alone, the same
 * every time.
 */
import { allAtOnce, type Steps } from '../../src/core/steps';
import { CollisionWorld } from '../../src/physics/collision';
import type { CityMapFile } from '../../src/kits/urban/index';
import { BOAT_SPECS, type Boat, type BoatContact, type BoatFleet, type BoatKind, type BoatWorld } from './boats';
import type { SeaField } from './seaField';
import { DECK_TOP } from './island/islandBuildings';
import type { RoadGraph } from './island/roadGraph';

export interface Mooring { kind: BoatKind; x: number; z: number; yaw: number; paint: number }
export interface HarbourBounds { minX: number; minZ: number; maxX: number; maxZ: number }
/** Over the last so many metres of the sea a boat is held back, and stops this far from its end (half the longest hull and a bit), m. */
const LAST = 45, KEEP = 8;
/** Raised this far over the sea a road is a high bridge, m. */
const OVERHEAD = 4;
export interface HarbourInput {
  map: Pick<CityMapFile, 'piers'>;
  graph: Pick<RoadGraph, 'edges'>;
  sea: SeaField;
  bounds: HarbourBounds;
  /** What else lies in the water, like boats that never sail (`CurbsidePlace.waterside`): nobody goes through it. */
  solids?: readonly { x: number; z: number; w: number; d: number; rot: number }[];
  /** Boats the map itself puts somewhere. */
  boats: readonly { x: number; z: number; heading: number }[];
  /** Near whom at least a few must lie. */
  spawn: { x: number; z: number };
  /**
   * How far over the bare ground, here the water, whatever is at (x, z) is drawn, m: on a map in relief a quay, a pier
   * and a high bridge carry what is on them, and what comes near. 0 out on the water.
   */
  raised?: (x: number, z: number) => number;
}
/** `top`: how high its planks lie, if not where the map builder has them. */
export interface Pier { x: number; z: number; rot: number; length: number; width: number; top?: number }

/** Boats lie at most here on one map. */
export const MOORINGS = 8;
const KINDS: readonly BoatKind[] = ['speedboat', 'rescue', 'jetski', 'fishing', 'police'];
/** The grid of open water, m, and how deep and clear it has to be. */
const CELL = 24;
/** Half as wide as the boats that sail by themselves, and a little, m. */
const HALF_BEAM = 2;
const LANE_DEPTH = 2.2;
const LANE_CLEAR = 9;
/** A map's piers as its place has them. */
export const piersOf = (map: { piers?: unknown }, deck?: number): Pier[] => ((map.piers ?? []) as readonly Pier[]).map((p) => (deck === undefined ? { ...p } : { ...p, top: deck }));

/** How high the planks of a pier lie at (x, z), m, with a step up where they begin; 0 beside them. */
export function pierHeight(piers: readonly Pier[], x: number, z: number): number {
  for (const p of piers) {
    const s = Math.sin(p.rot), c = Math.cos(p.rot), along = (x - p.x) * s + (z - p.z) * c;
    if (along > -1.7 && along < p.length && Math.abs((x - p.x) * c - (z - p.z) * s) <= p.width / 2) return (p.top ?? DECK_TOP) * Math.min(1, (along + 1.7) / 0.7);
  }
  return 0;
}

/** A pier or a road this high over the water, m, has nobody alongside: they stay clear of all it would lift. */
const HIGH = 0.8;
/** Two boats at least within this of where people start, m, where there is water. */
const NEAR_START = 350;

/** So many lengths of road are looked at in one piece: on a map in relief each asks for its height some hundred times. */
const WALLED = 24;

/** The shortest way worth sailing up and down, m. */
const SHORTEST = 120;

export class Harbour {
  readonly walls = new CollisionWorld();
  readonly moorings: Mooring[] = [];
  readonly cols: number;
  readonly rows: number;
  /** Per cell: 0 closed, else the number of the water it belongs to; the largest is 1. */
  readonly water: Uint16Array;
  private readonly from: Int32Array;

  /** The same, a piece at a time (`core/steps.ts`), beside a running game. */
  static *steps(input: HarbourInput): Steps<Harbour> {
    const h = new Harbour(input, true);
    yield* h.wall();
    yield* h.findWater();
    h.moor();
    yield 'boats: their moorings';
    return h;
  }

  /** `bare`: nothing of it is worked out yet, that follows ({@link steps}). */
  constructor(readonly input: HarbourInput, bare = false) {
    const { bounds: b } = input;
    this.cols = Math.max(1, Math.floor((b.maxX - b.minX) / CELL));
    this.rows = Math.max(1, Math.floor((b.maxZ - b.minZ) / CELL));
    this.water = new Uint16Array(this.cols * this.rows);
    this.from = new Int32Array(this.water.length);
    if (bare) return;
    allAtOnce(this.wall());
    allAtOnce(this.findWater());
    this.moor();
  }

  /** What boats bump into: the piers, what else lies in the water, and the roads over it, a few lengths of road at a time. */
  private *wall(): Steps<void> {
    const { input } = this, { map, graph, sea } = input;
    /** How far from its middle a thing `half` m wide keeps boats off, that runs `long` m along (dx, dz) about (x, z). */
    const keeps = (x: number, z: number, dx: number, dz: number, long: number, half: number): number => {
      const { raised } = input;
      let most = half;
      if (raised) for (const k of [-0.5, -0.25, 0, 0.25, 0.5]) {
        const mx = x + dx * long * k, mz = z + dz * long * k, high = raised(mx, mz) >= HIGH;
        for (const side of [1, -1]) {
          const beside = (out: number): number => raised(mx - dz * out * side, mz + dx * out * side);
          let out = half;
          // Off land too, where the road itself is over the shore.
          if (high || beside(half + 1) >= HIGH) while (out < half + 20 && beside(out) > 0.05) out += 0.5;
          most = Math.max(most, out);
        }
      }
      return most;
    };
    ((map.piers ?? []) as readonly Pier[]).forEach((p, i) => {
      const mid = (p.length - 1) / 2, s = Math.sin(p.rot), c = Math.cos(p.rot), x = p.x + s * mid, z = p.z + c * mid, half = keeps(x, z, s, c, p.length - 1, p.width / 2);
      this.walls.addOrientedBox(`pier-${i}`, x, z, half * 2, p.length + 1 + (half * 2 - p.width), p.rot, 'solid', 3, 0);
    });
    input.solids?.forEach((o, i) => this.walls.addOrientedBox(`thing-${i}`, o.x, o.z, o.w, o.d, o.rot, 'solid', 3, 0));
    yield 'boats: the piers and bridges';
    // Roads on the water lie low: nobody sails under them.
    let since = 0;
    for (const [k, e] of graph.edges.entries()) {
      for (let i = 1; i < e.xs.length; i++) {
        const ax = e.xs[i - 1], az = e.zs[i - 1], dx = e.xs[i] - ax, dz = e.zs[i] - az, l = Math.hypot(dx, dz);
        if (l < 0.01) continue;
        if (++since > WALLED) { since = 1; yield 'boats: the piers and bridges'; }
        const half = keeps(ax + dx / 2, az + dz / 2, dx / l, dz / l, l, e.width / 2);
        if (half === e.width / 2 && Math.max(sea.depthAt(ax, az), sea.depthAt(ax + dx / 2, az + dz / 2), sea.depthAt(ax + dx, az + dz)) <= 0) continue;
        this.walls.addOrientedBox(`road-${k}-${i}`, ax + dx / 2, az + dz / 2, 2 * half, l + 1, Math.atan2(dx, dz), 'solid', 3, 0);
      }
    }
    yield 'boats: the piers and bridges';
  }

  /** For the fleet: solid things and the edge of the map. */
  readonly solidAt = (x: number, z: number, r: number, out: BoatContact): boolean => {
    const b = this.input.bounds, w = b.minX + r - x, e = x - b.maxX + r, n = b.minZ + r - z, s = z - b.maxZ + r, edge = Math.max(w, e, n, s);
    if (edge > 0) {
      out.nx = edge === w ? 1 : edge === e ? -1 : 0;
      out.nz = out.nx ? 0 : edge === n ? 1 : -1;
      out.depth = edge;
      return true;
    }
    const hit = this.walls.resolveCircle(x, z, r);
    if (!hit.hit) return false;
    const dx = hit.x - x, dz = hit.z - z, d = Math.hypot(dx, dz);
    if (!(d > 1e-9)) return false;
    out.nx = dx / d;
    out.nz = dz / d;
    out.depth = d;
    return true;
  };

  /** Under a bridge that high (its walls are in `walls`): how near, from none at 38 m to all at 14, before what is drawn there goes up with it. */
  private bridge(x: number, z: number, dx: number, dz: number): number {
    const { raised } = this.input;
    if (raised) for (let d = 14; d < 38; d += 4) if (raised(x + dx * d, z + dz * d) >= OVERHEAD) return 1 - (d - 14) / 24;
    return 0;
  }
  /** For the fleet: the last of the sea on each side of the map, and the water under a high bridge, which nothing shows to be closed. */
  readonly outAt = (x: number, z: number): { x: number; z: number; bridge: boolean } => {
    const b = this.input.bounds, near = (low: number, high: number): number => Math.max(0, 1 - Math.max(0, high) / LAST) - Math.max(0, 1 - Math.max(0, low) / LAST);
    const out = { x: near(x - b.minX - KEEP, b.maxX - KEEP - x), z: near(z - b.minZ - KEEP, b.maxZ - KEEP - z), bridge: false };
    const across = this.bridge(x, z, 1, 0) - this.bridge(x, z, -1, 0), along = this.bridge(x, z, 0, 1) - this.bridge(x, z, 0, -1);
    if (Math.abs(across) > Math.abs(out.x)) { out.x = across; out.bridge = true; }
    if (Math.abs(along) > Math.abs(out.z)) { out.z = along; out.bridge = true; }
    return out;
  };

  world(wind?: { x: number; z: number }): BoatWorld {
    return { sea: this.input.sea, solidAt: this.solidAt, outAt: this.outAt, ...(wind && { wind }) };
  }

  cellAt(x: number, z: number): number {
    const c = Math.floor((x - this.input.bounds.minX) / CELL), r = Math.floor((z - this.input.bounds.minZ) / CELL);
    return c < 0 || r < 0 || c >= this.cols || r >= this.rows ? -1 : r * this.cols + c;
  }
  middle(cell: number): { x: number; z: number } {
    return { x: this.input.bounds.minX + ((cell % this.cols) + 0.5) * CELL, z: this.input.bounds.minZ + (Math.floor(cell / this.cols) + 0.5) * CELL };
  }

  private *findWater(): Steps<void> {
    const { sea } = this.input, open = new Uint8Array(this.water.length);
    for (let i = 0; i < open.length; i++) {
      const { x, z } = this.middle(i), c = i % this.cols, r = Math.floor(i / this.cols);
      if (!c || !r || c === this.cols - 1 || r === this.rows - 1) continue;
      let ok = !this.walls.resolveCircle(x, z, LANE_CLEAR).hit;
      for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) ok &&= sea.depthAt(x + dx * LANE_CLEAR, z + dz * LANE_CLEAR) > LANE_DEPTH;
      open[i] = ok ? 1 : 0;
      if (i % 512 === 511) yield 'boats: where they can go';
    }
    yield 'boats: where they can go';
    const sizes: number[] = [0], list: number[] = [];
    for (let i = 0; i < open.length; i++) {
      if (!open[i] || this.water[i]) continue;
      const id = sizes.length;
      list.length = 0;
      list.push(i);
      this.water[i] = id;
      for (let k = 0; k < list.length; k++) for (const n of this.around(list[k])) if (open[n] && !this.water[n]) {
        this.water[n] = id;
        list.push(n);
      }
      sizes.push(list.length);
    }
    const order = sizes.map((_, i) => i).slice(1).sort((a, b) => sizes[b] - sizes[a] || a - b), rank = new Map(order.map((id, i) => [id, i + 1]));
    for (let i = 0; i < this.water.length; i++) if (this.water[i]) this.water[i] = rank.get(this.water[i])!;
  }

  private around(cell: number): number[] {
    const c = cell % this.cols, out: number[] = [];
    if (c > 0) out.push(cell - 1);
    if (c < this.cols - 1) out.push(cell + 1);
    if (cell >= this.cols) out.push(cell - this.cols);
    if (cell < this.water.length - this.cols) out.push(cell + this.cols);
    return out;
  }

  /** The open cell nearest to a place, within some 200 m, or −1. */
  openNear(x: number, z: number): number {
    let best = -1, d = 200 ** 2;
    for (let i = 0; i < this.water.length; i++) {
      if (!this.water[i]) continue;
      const m = this.middle(i), e = (m.x - x) ** 2 + (m.z - z) ** 2;
      if (e < d) {
        d = e;
        best = i;
      }
    }
    return best;
  }

  /** Whether a boat gets from one place to another in a straight line. */
  straight(x: number, z: number, tx: number, tz: number): boolean {
    const n = Math.ceil(Math.hypot(tx - x, tz - z) / 2);
    // The ends are where boats are already, alongside something or aground perhaps.
    for (let i = 1; i < n; i++) {
      const px = x + ((tx - x) * i) / n, pz = z + ((tz - z) * i) / n, near = Math.min(i, n - i) * 2;
      if ((near > 14 && this.input.sea.depthAt(px, pz) < 0.9) || this.walls.resolveCircle(px, pz, Math.min(HALF_BEAM, near)).hit) return false;
    }
    return true;
  }
  /** As `openNear`, but not on the far side of a pier while there is one on this side. */
  private openFrom(x: number, z: number): number {
    const near = this.openNear(x, z), cell = this.cellAt(x, z);
    if (near < 0) return near;
    const m = this.middle(near);
    if (this.straight(x, z, m.x, m.z) || cell < 0) return near;
    let best = near, d = Infinity;
    const c = cell % this.cols, r = Math.floor(cell / this.cols);
    for (let i = Math.max(0, r - 4); i <= Math.min(this.rows - 1, r + 4); i++) for (let k = Math.max(0, c - 4); k <= Math.min(this.cols - 1, c + 4); k++) {
      const at = i * this.cols + k;
      if (this.water[at] !== this.water[near]) continue;
      const q = this.middle(at), e = (q.x - x) ** 2 + (q.z - z) ** 2;
      if (e < d && this.straight(x, z, q.x, q.z)) {
        d = e;
        best = at;
      }
    }
    return best;
  }

  /** The way by water from one place to another, corner by corner; empty when there is none. */
  route(x: number, z: number, tx: number, tz: number): { x: number; z: number }[] {
    const a = this.openFrom(x, z), b = this.openFrom(tx, tz);
    if (a < 0 || b < 0 || this.water[a] !== this.water[b]) return [];
    this.from.fill(-1);
    this.from[b] = b;
    const list = [b];
    for (let k = 0; k < list.length && this.from[a] < 0; k++) for (const n of this.around(list[k])) if (this.water[n] && this.from[n] < 0) {
      this.from[n] = list[k];
      list.push(n);
    }
    const cells = [a];
    while (cells[cells.length - 1] !== b) cells.push(this.from[cells[cells.length - 1]]);
    // Straight on as far as the water is open.
    const out = [this.middle(a)];
    for (let i = 0; i < cells.length - 1;) {
      let j = i + 1;
      while (j + 1 < cells.length && j - i < 14 && this.clear(cells[i], cells[j + 1])) j++;
      out.push(this.middle(cells[j]));
      i = j;
    }
    return out;
  }
  private clear(a: number, b: number): boolean {
    const p = this.middle(a), q = this.middle(b), n = Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / (CELL / 4));
    for (let i = 0; i <= n; i++) {
      const cell = this.cellAt(p.x + ((q.x - p.x) * i) / n, p.z + ((q.z - p.z) * i) / n);
      if (cell < 0 || !this.water[cell]) return false;
    }
    return true;
  }

  /** Rounds for traffic: from one end of the largest water to the other, each a little elsewhere. */
  lanes(count: number): { x: number; z: number }[][] {
    const cells: number[] = [];
    for (let i = 0; i < this.water.length; i++) if (this.water[i] === 1) cells.push(i);
    const out: { x: number; z: number }[][] = [];
    if (cells.length < 6) return out;
    // On a small lake they would only be in each other's way.
    count = Math.min(count, Math.max(1, Math.floor(cells.length / 28)));
    for (let k = 0; k < count; k++) {
      const a = this.middle(cells[Math.floor(((k + 0.5) / count) * cells.length * 0.45)]), b = this.middle(cells[Math.floor((0.55 + ((k + 0.5) / count) * 0.45) * cells.length)]);
      const way = this.route(a.x, a.z, b.x, b.z);
      const long = way.reduce((n, p, i) => (i ? n + Math.hypot(p.x - way[i - 1].x, p.z - way[i - 1].z) : 0), 0);
      // A pond is no place for traffic.
      if (long > SHORTEST) out.push(way);
    }
    return out;
  }

  /** Whether a boat of a kind can lie somewhere, afloat and free of everything. */
  fits(kind: BoatKind, x: number, z: number, yaw: number): boolean {
    const { length, beam, draft } = BOAT_SPECS[kind].hull, { sea, bounds: b } = this.input;
    if (x - length < b.minX || z - length < b.minZ || x + length > b.maxX || z + length > b.maxZ) return false;
    for (const k of [-0.5, -0.25, 0, 0.25, 0.5]) {
      const px = x + Math.sin(yaw) * length * k, pz = z + Math.cos(yaw) * length * k;
      if (sea.depthAt(px, pz) < draft + 0.25 || (this.input.raised?.(px, pz) ?? 0) > HIGH || this.walls.resolveCircle(px, pz, beam / 2 + 0.1).hit) return false;
    }
    return this.moorings.every((m) => Math.hypot(m.x - x, m.z - z) > (BOAT_SPECS[m.kind].hull.length + length) / 2 + 1);
  }

  /** Whether a boat can go straight on from there for some lengths. */
  clearAhead(kind: BoatKind, x: number, z: number, yaw: number): boolean {
    const { length, beam, draft } = BOAT_SPECS[kind].hull;
    for (let d = length / 2; d <= length / 2 + 18; d += 2) {
      const px = x + Math.sin(yaw) * d, pz = z + Math.cos(yaw) * d;
      if (this.input.sea.depthAt(px, pz) < draft + 0.1 || this.walls.resolveCircle(px, pz, beam / 2).hit) return false;
    }
    return true;
  }

  private moor(): void {
    const { map, boats, spawn, sea } = this.input;
    const next = (): BoatKind => KINDS[this.moorings.length % KINDS.length];
    const put = (x: number, z: number, yaw: number): boolean => {
      const kind = next();
      if (this.moorings.length >= MOORINGS || !this.fits(kind, x, z, yaw)) return false;
      // Bow to open water, or nobody would get away from there.
      const bow = this.clearAhead(kind, x, z, yaw) ? yaw : this.clearAhead(kind, x, z, yaw + Math.PI) ? yaw + Math.PI : null;
      if (bow === null) return false;
      this.moorings.push({ kind, x, z, yaw: wrap(bow), paint: this.moorings.length });
      return true;
    };
    for (const b of boats) put(b.x, b.z, b.heading);
    const far = (p: { x: number; z: number }): number => Math.hypot(p.x - spawn.x, p.z - spawn.z), near = (): number => this.moorings.filter((m) => far(m) < NEAR_START).length;
    // Off the shore nearest to where people start, near enough to wade to.
    const wade = (reach: number, enough: () => boolean): void => {
      for (let r = 20; r <= reach && !enough(); r += 8) for (let a = 0; a < 48 && !enough(); a++) {
        const x = spawn.x + Math.sin((a / 48) * 2 * Math.PI) * r, z = spawn.z + Math.cos((a / 48) * 2 * Math.PI) * r, d = sea.depthAt(x, z);
        if (d < 0.6 || d > 2.6) continue;
        const gx = sea.depthAt(x + 1, z) - sea.depthAt(x - 1, z), gz = sea.depthAt(x, z + 1) - sea.depthAt(x, z - 1);
        put(x, z, Math.atan2(-gz, gx));
      }
    };
    const alongside = (p: Pier): void => {
      for (const side of [1, -1]) for (let d = p.length - 3; d > 4; d -= 7) {
        const out = p.width / 2 + BOAT_SPECS[next()].hull.beam / 2 + 0.6;
        if (put(p.x + Math.sin(p.rot) * d + Math.cos(p.rot) * out * side, p.z + Math.cos(p.rot) * d - Math.sin(p.rot) * out * side, p.rot)) break;
      }
    };
    const piers = [...((map.piers ?? []) as readonly Pier[])].sort((a, b) => far(a) - far(b));
    for (const p of piers) if (far(p) < NEAR_START) alongside(p);
    if (near() < 2) wade(NEAR_START, () => near() >= 2);
    for (const p of piers) if (far(p) >= NEAR_START) alongside(p);
    wade(900, () => this.moorings.length >= KINDS.length);
  }
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** How far ahead a helmsman looks for others in the way, s. */
const AHEAD = 9;
/** An angler sails this long from one place to fish to the next, s. */
const CAST_OFF = 80;

const ahead: BoatContact = { nx: 0, nz: 0, depth: 0 };

/** Steers a boat along a way, round whoever is in it. */
export class Helmsman {
  private step = 1;
  private stuck = 0;
  private astern = 0;
  private rest = 0;
  private sailed = 0;
  /** One it makes for and doesn't keep clear of. */
  after: Boat | null = null;
  /** Stops at the end of its way instead of coasting on. */
  halts = false;
  /** No faster than this now, m/s: it goes astern to lose way. */
  most = Infinity;

  /** `round`: back again at the end; else it stops there. `linger`: seconds it lies still now and then, to fish. `at`: the corner it starts from. */
  constructor(readonly boat: Boat, private way: readonly { x: number; z: number }[], private readonly pace: number, private readonly round = true, private readonly linger = 0, private at = 0) {}

  get done(): boolean { return !this.round && this.at >= this.way.length; }

  follow(way: readonly { x: number; z: number }[]): void {
    this.way = way;
    this.at = 0;
    this.step = 1;
  }

  update(dt: number, fleet: BoatFleet): void {
    const { boat } = this, h = boat.hull;
    boat.manned = true;
    if (!boat.alive || this.done || !this.way.length) {
      boat.input = { throttle: 0, steer: 0, stop: this.halts };
      return;
    }
    const to = this.way[this.at], dx = to.x - h.position.x, dz = to.z - h.position.z;
    // A slow boat begins its turn early.
    if (Math.hypot(dx, dz) < 10 + Math.hypot(h.velocity.x, h.velocity.z) / boat.spec.hull.turnRate) {
      this.at += this.step;
      if (this.round && (this.at < 0 || this.at >= this.way.length)) {
        this.step = -this.step;
        this.at += this.step * 2;
        this.at = Math.max(0, Math.min(this.way.length - 1, this.at));
      }
    }
    if (this.rest > 0) {
      this.rest -= dt;
      this.stuck = 0;
      // The way off her first, or she drifts on to the shore.
      boat.input = { throttle: 0, steer: 0, stop: true };
      return;
    }
    // Against something, it backs off for a while.
    const speed = Math.hypot(h.velocity.x, h.velocity.z);
    this.stuck = speed < 0.7 ? this.stuck + dt : 0;
    if (this.stuck > 4) {
      this.stuck = 0;
      this.astern = 3;
      // And goes back the way it came, or it would be there again.
      const back = this.at - this.step;
      if (this.round && this.way[back]) {
        this.step = -this.step;
        this.at = back;
      }
    }
    if (this.astern > 0) {
      this.astern -= dt;
      boat.input = { throttle: -1, steer: 0.6 };
      return;
    }
    const course = wrap(Math.atan2(dx, dz) - h.yaw);
    let off = course, slow = 1, giving = false;
    for (const o of fleet.boats) {
      if (o === boat || o === this.after) continue;
      const ox = o.hull.position.x - h.position.x, oz = o.hull.position.z - h.position.z;
      // One that lies still it can pass close by, and sees to it later.
      const lies = Math.hypot(o.hull.velocity.x, o.hull.velocity.z) < 0.6, room = lies ? (o.spec.hull.length + boat.spec.hull.beam) / 2 + 2 : (o.spec.hull.length + boat.spec.hull.length) / 2 + 5, soon = lies ? (this.round ? Math.max(3.5, 20 / Math.max(1, speed)) : 3.5) : AHEAD;
      // When and how near the two will pass if both go on like this.
      const vx = o.hull.velocity.x - h.velocity.x, vz = o.hull.velocity.z - h.velocity.z, vv = vx * vx + vz * vz, when = vv > 0.05 ? Math.max(0, -(ox * vx + oz * vz) / vv) : Math.hypot(ox, oz) < room ? 0 : Infinity;
      if (when >= soon || Math.hypot(ox + vx * when, oz + vz * when) > room) continue;
      const side = wrap(Math.atan2(ox, oz) - h.yaw);
      if (Math.abs(side) > 1.9) continue;
      // To starboard, as the rule of the road has it, unless it already lies well to that side.
      const hurry = 1 - when / soon;
      giving = true;
      off = (side < -0.7 ? 1 : -1) * (0.5 + 0.8 * hurry);
      slow = Math.min(slow, 1 - 0.6 * hurry);
    }
    if (giving) {
      // Not onto the shore to be polite: then it holds its course and all but stops.
      const { sea, solidAt } = fleet.world, a = h.yaw + off, room = (d: number): boolean => {
        const l = boat.spec.hull.length * 0.5 + d, x = h.position.x + Math.sin(a) * l, z = h.position.z + Math.cos(a) * l;
        return sea.depthAt(x, z) > boat.spec.hull.draft + 0.6 && !solidAt(x, z, boat.radius + 1, ahead);
      };
      if (!room(5) || !room(5 + speed)) {
        off = course;
        slow = 0.15;
      }
    }
    // Not in a bend, nor in somebody's way.
    if (this.linger && (this.sailed += dt) > CAST_OFF && !giving && Math.abs(off) < 0.3) {
      this.sailed = 0;
      this.rest = this.linger;
    }
    const steer = Math.max(-1, Math.min(1, -off * 1.8));
    const throttle = this.pace * slow * (Math.abs(off) > 1 ? 0.45 : 1);
    boat.input = { throttle: h.speed > this.most + 0.8 ? -0.9 : h.speed > this.most ? 0 : throttle, steer };
  }
}
