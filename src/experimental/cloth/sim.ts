/**
 * Cloth as numbers (`src/experimental/cloth/sim.ts`): a net of points with weight that is held at some of them and
 * leans on the wind, on posts, boxes and the ground. No renderer, no chance and nothing but + − × ÷ and √ on the way, so
 * the same steps give the same cloth on every machine. What hangs still sleeps, and so does what nobody sees.
 */
export interface ClothPoint { readonly x: number; readonly y: number; readonly z: number }
export interface ClothTurn extends ClothPoint { readonly w: number }
/** Something that moves and turns: read every update. */
export interface ClothFrame { readonly position: ClothPoint; readonly quaternion: ClothTurn }
export type ClothKind = 'flag' | 'washing' | 'awning' | 'sail' | 'tarp' | 'skirt' | 'coat' | 'scarf';
/** Where it is held: whole edges, corners, or a question asked of each point (0 to 1 across, 0 to 1 down). */
export type ClothPins = 'top' | 'bottom' | 'left' | 'right' | 'corners' | 'edges' | ((across: number, down: number) => boolean);

export interface ClothSpec {
  /** m, across and down, lying flat. More than the way between its pins makes it belly. */
  size: readonly [number, number];
  /** Where a spot is at the start, and its pins stay: 0 to 1 across, 0 to 1 down. In the frame of `on`, if there is one. */
  place: (across: number, down: number) => readonly [number, number, number];
  pins: ClothPins | readonly ClothPins[];
  /** Default `washing`. The rest comes from it unless given. */
  kind?: ClothKind;
  /** What it is fastened to, if that moves: a boat, a truck. */
  on?: ClothFrame;
  /** Not a rectangle: where a spot lies on the table it is cut out on, m. Then `size` isn't used. */
  cut?: (across: number, down: number) => readonly [number, number];
  /** kg a square metre. */
  weight?: number;
  /** 0 (silk) to 1 (stiff canvas). */
  stiff?: number;
  /** How freely the wind gets at it, 0 to 1: under a tarpaulin that lies on something there is hardly any. */
  open?: number;
  /** Sewn into a tube, its left edge to its right: a skirt, a sleeve. `place` puts the two in the same spot. */
  closed?: boolean;
}

/** What cloth lies on or is pushed by. With `on` it moves along with that, and drags the air about it. */
export type ClothBody =
  | { readonly kind: 'post'; readonly from: readonly [number, number, number]; readonly to: readonly [number, number, number]; readonly radius: number; readonly on?: ClothFrame }
  | { readonly kind: 'box'; readonly size: readonly [number, number, number]; readonly at?: readonly [number, number, number]; readonly on?: ClothFrame };

export interface ClothSimOptions {
  /** The most cloths there can be (default 8). */
  capacity?: number;
  /** Points across and down, the same for each (default 12 and 8). */
  columns?: number;
  rows?: number;
  /** Passes in each step of 1/60 s (default 4). More is stiffer, and dearer. */
  passes?: number;
  /** So many of those that move, the nearest, have all their points; the others about a third of them (default 3). */
  full?: number;
  /** So many move at the same time, the nearest; the others stay as they are (default 24). */
  most?: number;
  /** Height of the ground, m. Left out, there is none. */
  ground?: (x: number, z: number) => number;
  /** The wind at a place, m/s, asked once an update for each cloth. Left out, it is the same everywhere: `setWind`. */
  wind?: (x: number, y: number, z: number, out: { x: number; y: number; z: number }) => void;
}

export const CLOTH_KINDS: Readonly<Record<ClothKind, { readonly weight: number; readonly stiff: number; readonly open: number }>> = {
  flag: { weight: 0.13, stiff: 0.06, open: 1 },
  washing: { weight: 0.45, stiff: 0.04, open: 1 },
  awning: { weight: 0.5, stiff: 0.2, open: 0.5 },
  sail: { weight: 0.35, stiff: 0.25, open: 1 },
  tarp: { weight: 0.6, stiff: 0.05, open: 0.12 },
  skirt: { weight: 0.3, stiff: 0.06, open: 0.5 },
  coat: { weight: 0.6, stiff: 0.16, open: 0.5 },
  scarf: { weight: 0.35, stiff: 0.05, open: 0.8 },
};

export const CLOTH_STEP = 1 / 60;
const MOST_STEPS = 3, GRAVITY = 9.81;
/** How far from things it keeps, m. */
const SKIN = 0.018;
/** What was further in a post than this came there at once, m. */
const DEEP = 0.025;
/** Slower than this for so long, and it sleeps: m/s, s. */
const STILL = 0.02, REST = 0.4;
/**
 * A wide net drawn over an edge can be pushed up by it and fall back for ever, a few centimetres, however much of its pace
 * is taken. So once the air is still and what it hangs on stands (slower than `STANDS`, m/s) for `PATIENCE`, s, it may
 * sleep with more in it: by as much again in every `SOFTER`, s.
 */
const STANDS = 0.006, PATIENCE = 4, SOFTER = 0.5;
/** What it is fastened to moved so far, m; a wind that changed so much, m/s. Below `CALM` the air has no eddies. */
const NUDGE = 0.0006, GUST = 0.5, CALM = 0.7;
/** Faster than this and this far in one update it was not driven there but put there, m/s, m. */
const FASTEST = 120, JUMP = 1.5;
/** Half the density of air. */
const AIR = 0.6;

/** A smooth curve through 256 numbers that look like chance, round and round. */
const EDDY = ((): Float64Array => {
  const raw = new Float64Array(64), out = new Float64Array(257);
  let state = 20077;
  for (let i = 0; i < 64; i++) { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; raw[i] = (state >>> 8) / 0x7fffff * 2 - 1; }
  for (let i = 0; i <= 256; i++) { const a = (i >> 2) & 63, t = (i & 3) / 4, s = t * t * (3 - 2 * t); out[i] = raw[a] + (raw[(a + 1) & 63] - raw[a]) * s; }
  return out;
})();
/** One eddy for each 1 of `x`. */
const eddy = (x: number): number => { const y = x * 4, f = Math.floor(y), i = f & 255; return EDDY[i] + (EDDY[i + 1] - EDDY[i]) * (y - f); };

/** The points that move, and what holds them together. */
interface Net {
  readonly nx: number;
  readonly ny: number;
  /** Which columns and rows of all the points these are. */
  readonly cols: readonly number[];
  readonly lines: readonly number[];
  /** Its own points that are held, and where, in the frame. */
  pins: Int32Array;
  pinAt: Float64Array;
  /** Rest lengths: to the right, down, and both ways across a square. */
  readonly right: Float64Array;
  readonly down: Float64Array;
  readonly slant: Float64Array;
  readonly slope: Float64Array;
  /** The pin nearest to each point, and how far the cloth lets it go from there. */
  readonly knot: Int32Array;
  reach: Float64Array;
  /** Its longest piece, m. */
  piece: number;
  /** For all the points between these: which four they lie among and how much of each, across and down. */
  readonly across: Spread | null;
  readonly along: Spread | null;
}
interface Spread { readonly from: Int32Array; readonly part: Float64Array }

interface Cloth {
  readonly slot: number;
  readonly made: number;
  readonly kind: ClothKind;
  readonly weight: number;
  readonly stiff: number;
  readonly open: number;
  readonly closed: boolean;
  readonly on: ClothFrame | null;
  readonly size: readonly [number, number];
  /** All its points, the few it has far off, and which of the two moves now. */
  readonly fine: Net;
  readonly loose: Net | null;
  net: Net;
  /** How closely it is looked at, by `seen`. */
  care: number;
  awake: boolean;
  still: number;
  /** For so long the air has been still, and nothing it hangs on or lies against has moved, s. */
  quiet: number;
  /** Not simulated, for nobody sees it. */
  away: boolean;
  /** Not moved yet: it starts at the pace of what it is fastened to. */
  fresh: boolean;
  /** How fast what it is fastened to goes, m/s. */
  readonly pace: Float64Array;
  /** About its middle: x, y, z, radius. In the frame, if it has one. */
  readonly round: Float64Array;
  /** Held by a finger: which point, and where to. */
  held: number;
  readonly hand: Float64Array;
  readonly felt: Float64Array;
}

interface Body {
  readonly spec: ClothBody;
  /** Its middle or one end, the other end, before and after the step. */
  readonly a0: Float64Array;
  readonly a1: Float64Array;
  readonly turn: Float64Array;
  readonly move: Float64Array;
  reach: number;
}

export interface ClothSave { readonly version: 1; readonly left: number; readonly clock: number; readonly wind: readonly [number, number, number]; readonly cloths: readonly { slot: number; awake: boolean; still: number; quiet?: number; felt: number[]; numbers: number[]; /** With few points: the first of `numbers` are theirs. */ few?: boolean }[] }
export interface ClothHit { readonly id: number; /** Which of its points is nearest. */ readonly point: number; /** m along the ray. */ readonly far: number }

const real = (what: string, ...v: number[]): void => { if (!v.every(Number.isFinite)) throw new RangeError(`ClothSim: ${what} is no number`); };

export class ClothSim {
  readonly capacity: number;
  readonly columns: number;
  readonly rows: number;
  readonly passes: number;
  readonly full: number;
  readonly most: number;
  /**
   * x, y, z of every point of every slot, row by row: after the last step, and one step before. One that moves with few
   * points has those first in its slot: {@link drawn} gives all of them, always.
   */
  readonly now: Float64Array;
  readonly before: Float64Array;
  /** How far between the two the picture is, 0 to 1. */
  alpha = 1;
  /** Counts what a picture has to follow; it stands still while they all sleep. */
  changes = 0;
  ground: ((x: number, z: number) => number) | null;
  /**
   * Asked for each cloth's middle and radius how closely it is looked at, 0 to 2: 0 leaves it as it is, for nobody sees
   * it; up to 1 moves few of its points, with half the passes; above that all of both, as long as fewer than `full` are
   * looked at more closely. Null: all points of all of them, always. A `ClothView` sets it.
   */
  seen: ((x: number, y: number, z: number, radius: number) => number) | null = null;
  private readonly wind: ClothSimOptions['wind'];
  private readonly speed: Float64Array;
  private readonly old: Float64Array;
  private readonly push: Float64Array;
  private readonly close: Uint8Array;
  /** Where the frames are: after the last step, in the last update, in this one, one step before (7 numbers each). */
  private readonly frame: Float64Array;
  private readonly was: Float64Array;
  private readonly goal: Float64Array;
  private readonly aim: Float64Array;
  private readonly past: Float64Array;
  private readonly cloths: (Cloth | null)[];
  private readonly bodies = new Map<number, Body>();
  private near: Body[] = [];
  private readonly rank: Cloth[] = [];
  private readonly some: Float64Array;
  private readonly half: Float64Array;
  private left = 0;
  private made = 0;
  private clock = 0;
  private readonly breeze = { x: 0, y: 0, z: 0 };
  private readonly gust = { x: 0, y: 0, z: 0 };
  private readonly lag = new Float64Array(12);
  /** The box at hand: middle, turn, half its size, how far it moves in a pass, and how near is near. */
  private readonly box = new Float64Array(14);

  constructor(options: ClothSimOptions = {}) {
    this.capacity = options.capacity ?? 8;
    this.columns = options.columns ?? 12;
    this.rows = options.rows ?? 8;
    this.passes = options.passes ?? 4;
    this.full = options.full ?? 3;
    this.most = options.most ?? 24;
    if (!(this.full >= 0 && this.most >= 0)) throw new RangeError('ClothSim: `full` and `most` are numbers of cloths');
    if (this.columns < 3 || this.rows < 3) throw new Error('ClothSim: a cloth needs 3 points or more each way');
    this.ground = options.ground ?? null;
    this.wind = options.wind;
    const n = this.columns * this.rows, all = this.capacity * n * 3;
    this.now = new Float64Array(all);
    this.before = new Float64Array(all);
    this.speed = new Float64Array(all);
    this.old = new Float64Array(n * 3);
    this.push = new Float64Array(n * 3);
    this.close = new Uint8Array(n);
    this.some = new Float64Array(n * 3);
    this.half = new Float64Array(n * 3);
    [this.frame, this.was, this.goal, this.aim, this.past] = Array.from({ length: 5 }, () => new Float64Array(this.capacity * 7));
    this.cloths = Array.from({ length: this.capacity }, () => null);
  }

  /** Hang one up, as `place` says. Returns its number. */
  add(spec: ClothSpec): number {
    const slot = this.cloths.indexOf(null);
    if (slot < 0) throw new Error(`ClothSim: room for ${this.capacity} cloths`);
    const { columns: nx, rows: ny } = this, n = nx * ny, kind = spec.kind ?? 'washing', weight = spec.weight ?? CLOTH_KINDS[kind].weight, stiff = spec.stiff ?? CLOTH_KINDS[kind].stiff, open = spec.open ?? CLOTH_KINDS[kind].open;
    if (!(weight > 0) || !Number.isFinite(weight)) throw new RangeError('ClothSim: a cloth needs a weight');
    if (!(stiff >= 0 && stiff <= 1) || !(open >= 0 && open <= 1)) throw new RangeError('ClothSim: `stiff` and `open` go from 0 to 1');
    if (!spec.cut && !(spec.size[0] > 0 && spec.size[1] > 0)) throw new RangeError('ClothSim: a cloth needs a size');
    const flat = new Float64Array(n * 2), at = new Float64Array(n * 3), lists = Array.isArray(spec.pins) ? (spec.pins as readonly ClothPins[]) : [spec.pins as ClothPins], pins: number[] = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, u = i / (nx - 1), v = j / (ny - 1);
      flat.set(spec.cut ? spec.cut(u, v) : [u * spec.size[0], v * spec.size[1]], k * 2);
      at.set(spec.place(u, v), k * 3);
      const L = i === 0, R = i === nx - 1, T = j === 0, B = j === ny - 1;
      if (lists.some((p) => (typeof p === 'function' ? p(u, v) : p === 'top' ? T : p === 'bottom' ? B : p === 'left' ? L : p === 'right' ? R : p === 'edges' ? L || R || T || B : (L || R) && (T || B)))) pins.push(k);
    }
    real('a place', ...flat, ...at);
    const every = (many: number): number[] => Array.from({ length: many }, (_, i) => i), fine = net(every(nx), every(ny), nx, flat, at, pins), cols = fewer(nx, (i) => pins.filter((k) => k % nx === i).map((k) => Math.floor(k / nx)).join()), lines = fewer(ny, (j) => pins.filter((k) => Math.floor(k / nx) === j).map((k) => k % nx).join());
    const closed = spec.closed ?? false;
    if (closed) for (let j = 0; j < ny; j++) for (let r = 0; r < 3; r++) if (Math.abs(at[j * nx * 3 + r] - at[(j * nx + nx - 1) * 3 + r]) > 1e-6) throw new Error('ClothSim: the edges of a closed cloth have to meet');
    // A tube is cut in the round: what counts is how far it is about it and along it.
    const mean = (many: number, a: (i: number) => number, b: (i: number) => number): number => Array.from({ length: many }, (_, i) => Math.sqrt((flat[a(i) * 2] - flat[b(i) * 2]) ** 2 + (flat[a(i) * 2 + 1] - flat[b(i) * 2 + 1]) ** 2)).reduce((x, y) => x + y, 0);
    const c: Cloth = {
      slot, made: this.made++, kind, weight, stiff, open, closed, on: spec.on ?? null, size: closed ? [mean((nx - 1) * ny, (i) => i + Math.floor(i / (nx - 1)), (i) => i + Math.floor(i / (nx - 1)) + 1) / ny, mean(nx * (ny - 1), (i) => i, (i) => i + nx) / nx] : [Math.max(...flat.filter((_, i) => i % 2 === 0)) - Math.min(...flat.filter((_, i) => i % 2 === 0)), Math.max(...flat.filter((_, i) => i % 2 === 1)) - Math.min(...flat.filter((_, i) => i % 2 === 1))],
      fine, loose: cols.length * lines.length <= n * 0.6 ? net(cols, lines, nx, flat, at, pins) : null, net: fine, care: 2,
      awake: true, still: 0, quiet: 0, away: false, fresh: true, pace: new Float64Array(3), round: new Float64Array(4), held: -1, hand: new Float64Array(3), felt: new Float64Array(3),
    };
    this.cloths[slot] = c;
    this.read(c);
    for (const f of [this.frame, this.was, this.aim, this.past]) f.set(this.goal.subarray(slot * 7, slot * 7 + 7), slot * 7);
    const o = slot * n * 3;
    for (let k = 0; k < n; k++) this.out(this.goal, slot * 7, at, k * 3, this.now, o + k * 3);
    // Hung up quite flat it would stand like a board: a breath out of true, and it falls into folds.
    for (let k = 0; k < n; k++) if (fine.knot[k] !== k) for (let r = 0; r < 3; r++) this.now[o + k * 3 + r] += 0.004 * eddy(k * 0.37 + r * 21.3 + slot);
    this.before.set(this.now.subarray(o, o + n * 3), o);
    this.speed.fill(0, o, o + n * 3);
    this.measure(c);
    this.changes++;
    return slot;
  }

  remove(id: number): void {
    this.get(id);
    this.cloths[id] = null;
    this.changes++;
  }

  has(id: number): boolean {
    return this.cloths[id] != null;
  }

  private get(id: number): Cloth {
    const c = this.cloths[id];
    if (!c) throw new Error(`ClothSim: no cloth ${id}`);
    return c;
  }

  info(id: number): { readonly made: number; readonly kind: ClothKind; readonly weight: number; readonly away: boolean; readonly awake: boolean; readonly closed: boolean } {
    return this.get(id);
  }

  /** m, across and down, as it lies flat. */
  size(id: number): readonly [number, number] {
    return this.get(id).size;
  }

  /** How far each point is from its pin, m: 0 where it is held. Another array once a pin is let go of. */
  free(id: number): Float64Array {
    return this.get(id).fine.reach;
  }

  /** Is there wind enough about it to wave? */
  windy(id: number): boolean {
    const f = this.get(id).felt;
    return f[0] * f[0] + f[1] * f[1] + f[2] * f[2] > CALM * CALM;
  }

  /** Something to lie on or be pushed by. Returns its number. */
  addBody(spec: ClothBody): number {
    real('a body', ...(spec.kind === 'post' ? [...spec.from, ...spec.to, spec.radius] : [...spec.size, ...(spec.at ?? [])]));
    const id = this.made++, b: Body = { spec, a0: new Float64Array(6), a1: new Float64Array(6), turn: new Float64Array([0, 0, 0, 1]), move: new Float64Array(3), reach: 0 };
    this.locate(b);
    b.a0.set(b.a1);
    this.bodies.set(id, b);
    this.wake();
    return id;
  }

  removeBody(id: number): void {
    if (this.bodies.delete(id)) this.wake();
  }

  /** The wind that blows everywhere, m/s, if the options gave none of their own. */
  setWind(x: number, z: number, y = 0): void {
    real('the wind', x, y, z);
    this.breeze.x = x;
    this.breeze.y = y;
    this.breeze.z = z;
  }

  /** Let go of what holds it: a pin torn out, a sheet taken off the line. `where` as for `pins`; left out, all of them. */
  loose(id: number, where?: (across: number, down: number) => boolean): void {
    const c = this.get(id);
    for (const m of [c.fine, c.loose]) {
      if (!m) continue;
      const stay = Array.from(m.pins.keys()).filter((i) => where && !where(m.cols[m.pins[i] % m.nx] / (this.columns - 1), m.lines[Math.floor(m.pins[i] / m.nx)] / (this.rows - 1)));
      if (stay.length === m.pins.length) continue;
      m.pinAt = Float64Array.from(stay.flatMap((i) => Array.from(m.pinAt.subarray(i * 3, i * 3 + 3))));
      m.pins = Int32Array.from(stay, (i) => m.pins[i]);
      // Points whose pin is gone are kept by what is sewn to them alone.
      const left = new Set(m.pins);
      m.reach = m.reach.slice();
      for (let k = 0; k < m.knot.length; k++) if (!left.has(m.knot[k])) { m.knot[k] = -1; m.reach[k] = Math.max(m.reach[k], m.piece); }
    }
    this.stir(c);
  }

  /** The first cloth a ray meets, from where it is drawn. `way` has length 1. */
  pick(from: ClothPoint, way: ClothPoint, most = 100): ClothHit | null {
    const n = this.columns * this.rows, p = this.now;
    let found: ClothHit | null = null, best = Infinity;
    for (const c of this.cloths) {
      if (!c || c.away) continue;
      const m = c.net, wide = m.piece * 0.75;
      for (let k = 0, o = c.slot * n * 3; k < m.nx * m.ny; k++, o += 3) {
        const dx = p[o] - from.x, dy = p[o + 1] - from.y, dz = p[o + 2] - from.z, far = dx * way.x + dy * way.y + dz * way.z;
        if (far <= 0 || far > (found ? Math.min(most, found.far + wide) : most)) continue;
        const off = dx * dx + dy * dy + dz * dz - far * far;
        // Of the points close to the ray the closest, unless another cloth is well before it.
        if (off < wide * wide && (!found || far < found.far - wide || off < best)) { found = { id: c.slot, point: m.lines[Math.floor(k / m.nx)] * this.columns + m.cols[k % m.nx], far }; best = off; }
      }
    }
    return found;
  }

  /** A finger takes one of its points and draws it to a place. Again in every frame while it does. */
  hold(id: number, point: number, x: number, y: number, z: number): void {
    real('the hand', x, y, z);
    const c = this.get(id);
    if (!Number.isInteger(point) || point < 0 || point >= this.columns * this.rows) throw new RangeError('ClothSim: no such point');
    this.take(c, c.fine);
    c.held = point;
    c.hand[0] = x;
    c.hand[1] = y;
    c.hand[2] = z;
    this.stir(c);
  }

  letGo(id: number): void {
    const c = this.get(id);
    if (c.held < 0) return;
    c.held = -1;
    this.stir(c);
  }

  /** After the ground or something else changed under one that sleeps. */
  wake(id?: number): void {
    if (id !== undefined) this.stir(this.get(id));
    else for (const c of this.cloths) if (c) this.stir(c);
  }

  asleep(id: number): boolean {
    const c = this.get(id);
    return c.away || !c.awake;
  }

  /** How many of its points move now: all, about a third, or none. */
  moving(id: number): number {
    const c = this.get(id);
    return c.away || !c.awake ? 0 : c.net.nx * c.net.ny;
  }

  get awake(): number {
    let n = 0;
    for (const c of this.cloths) if (c?.awake && !c.away) n++;
    return n;
  }

  get count(): number {
    let n = 0;
    for (const c of this.cloths) if (c) n++;
    return n;
  }

  private stir(c: Cloth): void {
    c.awake = true;
    c.still = 0;
    c.quiet = 0;
  }

  // ---- Frames: 3 numbers of place and 4 of turn.
  private read(c: Cloth): void {
    const o = c.slot * 7, g = this.goal;
    if (!c.on) { g.fill(0, o, o + 7); g[o + 6] = 1; return; }
    const { position: p, quaternion: q } = c.on;
    if (![p.x, p.y, p.z, q.x, q.y, q.z, q.w].every(Number.isFinite)) throw new RangeError('ClothSim: what a cloth is fastened to is nowhere');
    g[o] = p.x; g[o + 1] = p.y; g[o + 2] = p.z; g[o + 3] = q.x; g[o + 4] = q.y; g[o + 5] = q.z; g[o + 6] = q.w;
  }

  /** From a frame out into the world. */
  private out(f: Float64Array, o: number, a: ArrayLike<number>, i: number, to: Float64Array, j: number): void {
    const x = a[i], y = a[i + 1], z = a[i + 2], qx = f[o + 3], qy = f[o + 4], qz = f[o + 5], qw = f[o + 6], tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
    to[j] = f[o] + x + qw * tx + qy * tz - qz * ty;
    to[j + 1] = f[o + 1] + y + qw * ty + qz * tx - qx * tz;
    to[j + 2] = f[o + 2] + z + qw * tz + qx * ty - qy * tx;
  }

  private between(a: Float64Array, b: Float64Array, o: number, t: number, to: Float64Array): void {
    for (let c = 0; c < 3; c++) to[o + c] = a[o + c] + (b[o + c] - a[o + c]) * t;
    const same = a[o + 3] * b[o + 3] + a[o + 4] * b[o + 4] + a[o + 5] * b[o + 5] + a[o + 6] * b[o + 6] < 0 ? -1 : 1;
    let l = 0;
    for (let c = 3; c < 7; c++) { to[o + c] = a[o + c] * (1 - t) + same * b[o + c] * t; l += to[o + c] ** 2; }
    l = Math.sqrt(l) || 1;
    for (let c = 3; c < 7; c++) to[o + c] /= l;
  }

  /** What takes a point fastened to the frame `a` to where the frame `b` has it: 3 x 3 and a way, into `lag`. */
  private carry(a: Float64Array, b: Float64Array, o: number): Float64Array {
    const m = this.lag, ax = -a[o + 3], ay = -a[o + 4], az = -a[o + 5], aw = a[o + 6], bx = b[o + 3], by = b[o + 4], bz = b[o + 5], bw = b[o + 6];
    const x = bw * ax + bx * aw + by * az - bz * ay, y = bw * ay - bx * az + by * aw + bz * ax, z = bw * az + bx * ay - by * ax + bz * aw, w = bw * aw - bx * ax - by * ay - bz * az;
    m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y - w * z); m[2] = 2 * (x * z + w * y);
    m[3] = 2 * (x * y + w * z); m[4] = 1 - 2 * (x * x + z * z); m[5] = 2 * (y * z - w * x);
    m[6] = 2 * (x * z - w * y); m[7] = 2 * (y * z + w * x); m[8] = 1 - 2 * (x * x + y * y);
    for (let r = 0; r < 3; r++) m[9 + r] = b[o + r] - m[r * 3] * a[o] - m[r * 3 + 1] * a[o + 1] - m[r * 3 + 2] * a[o + 2];
    return m;
  }

  private locate(b: Body): void {
    const { spec } = b, on = spec.on, f = scratch;
    f[0] = on?.position.x ?? 0; f[1] = on?.position.y ?? 0; f[2] = on?.position.z ?? 0; f[3] = on?.quaternion.x ?? 0; f[4] = on?.quaternion.y ?? 0; f[5] = on?.quaternion.z ?? 0; f[6] = on?.quaternion.w ?? 1;
    if (!Number.isFinite(f[0] + f[1] + f[2] + f[3] + f[4] + f[5] + f[6])) throw new RangeError('ClothSim: a body is nowhere');
    b.turn.set(f.subarray(3, 7));
    if (spec.kind === 'post') {
      this.out(f, 0, spec.from, 0, b.a1, 0);
      this.out(f, 0, spec.to, 0, b.a1, 3);
      b.reach = Math.sqrt((spec.to[0] - spec.from[0]) ** 2 + (spec.to[1] - spec.from[1]) ** 2 + (spec.to[2] - spec.from[2]) ** 2) / 2 + spec.radius;
    } else {
      this.out(f, 0, spec.at ?? ZERO, 0, b.a1, 0);
      b.a1.copyWithin(3, 0, 3);
      b.reach = Math.sqrt(spec.size[0] ** 2 + spec.size[1] ** 2 + spec.size[2] ** 2) / 2;
    }
  }

  /** Its middle and how far it reaches, m. For one that isn't moved now: where it would be. */
  middle(id: number, out: { x: number; y: number; z: number }): number {
    const c = this.get(id);
    this.out(this.goal, id * 7, c.round, 0, spot, 0);
    out.x = spot[0];
    out.y = spot[1];
    out.z = spot[2];
    return c.round[3];
  }

  private measure(c: Cloth): void {
    const n = c.net.nx * c.net.ny * 3, o = c.slot * this.columns * this.rows * 3, p = this.now, f = this.frame, g = c.slot * 7;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let k = o; k < o + n; k += 3) {
      const x = p[k], y = p[k + 1], z = p[k + 2];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    // Back into the frame: the turn the other way round.
    const x = (x0 + x1) / 2 - f[g], y = (y0 + y1) / 2 - f[g + 1], z = (z0 + z1) / 2 - f[g + 2], qx = -f[g + 3], qy = -f[g + 4], qz = -f[g + 5], qw = f[g + 6], tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
    c.round[0] = x + qw * tx + qy * tz - qz * ty;
    c.round[1] = y + qw * ty + qz * tx - qx * tz;
    c.round[2] = z + qw * tz + qx * ty - qy * tx;
    c.round[3] = Math.sqrt((x1 - x0) ** 2 + (y1 - y0) ** 2 + (z1 - z0) ** 2) / 2;
  }

  /** Let the wind and the weight have it, behind a loading screen, seen or not. Returns the steps it took. */
  settle(seconds = 4): number {
    const most = Math.round(seconds / CLOTH_STEP), seen = this.seen;
    this.seen = null;
    let i = 0;
    for (; i < most && (i === 0 || this.awake > 0); i++) this.update(CLOTH_STEP);
    this.seen = seen;
    return i;
  }

  /** On by a frame. Whole steps of 1/60 s, the rest is kept; after a long frame at most three are made up for. */
  update(dt: number): void {
    if (!Number.isFinite(dt)) throw new RangeError('ClothSim: the time step is no number');
    const g = this.goal, f = this.frame;
    this.was.set(g);
    const late = this.left;
    this.left += Math.max(0, dt);
    const all = Math.floor(this.left / CLOTH_STEP + 1e-9), steps = Math.min(all, MOST_STEPS);
    this.left = Math.max(0, this.left - all * CLOTH_STEP);
    for (const b of this.bodies.values()) {
      if (!b.spec.on) continue;
      b.a0.set(b.a1);
      this.locate(b);
      let far = 0;
      for (let c = 0; c < 3; c++) { b.move[c] = dt > 0 ? (b.a1[c] + b.a1[c + 3] - b.a0[c] - b.a0[c + 3]) / (2 * dt) : 0; far = Math.max(far, Math.abs(b.move[c])); }
      if (far * dt > JUMP + FASTEST * dt) { b.a0.set(b.a1); b.move.fill(0); }
    }
    let any = false;
    for (const c of this.cloths) {
      if (!c) continue;
      const o = c.slot * 7;
      this.read(c);
      this.out(g, o, c.round, 0, spot, 0);
      const x = spot[0], y = spot[1], z = spot[2], r = c.round[3], way = Math.max(Math.abs(g[o] - this.was[o]), Math.abs(g[o + 1] - this.was[o + 1]), Math.abs(g[o + 2] - this.was[o + 2]));
      if (way > JUMP + FASTEST * dt) {
        // Put somewhere else at once: it came there at the pace it had.
        for (let k = 0; k < 7; k++) this.was[o + k] = g[o + k] - (k < 3 ? c.pace[k] * dt : 0);
        c.away = true;
      } else if (dt > 0) for (let r = 0; r < 3; r++) c.pace[r] = (g[o + r] - this.was[o + r]) / dt;
      if (c.away && way > 0) this.changes++;
      c.care = this.seen ? (c.held < 0 ? this.seen(x, y, z, r) : 3) : 2;
      real('how closely it is looked at', c.care);
    }
    this.share();
    for (const c of this.cloths) {
      if (!c) continue;
      const o = c.slot * 7, { care } = c;
      if (!(care > 0)) { c.away = true; continue; }
      this.out(g, o, c.round, 0, spot, 0);
      const x = spot[0], y = spot[1], z = spot[2], r = c.round[3];
      if (c.away || c.fresh) this.back(c);
      c.fresh = false;
      // The air here.
      const air = this.wind ? this.gust : this.breeze;
      if (this.wind) this.wind(x, y, z, this.gust);
      real('the wind', air.x, air.y, air.z);
      if ((air.x - c.felt[0]) ** 2 + (air.y - c.felt[1]) ** 2 + (air.z - c.felt[2]) ** 2 > (c.awake ? 0 : GUST * GUST)) { c.felt[0] = air.x; c.felt[1] = air.y; c.felt[2] = air.z; if (!c.awake) this.stir(c); }
      // Who comes near.
      this.near.length = 0;
      for (const b of this.bodies.values()) {
        const dx = (b.a1[0] + b.a1[3]) / 2 - x, dy = (b.a1[1] + b.a1[4]) / 2 - y, dz = (b.a1[2] + b.a1[5]) / 2 - z, fast = Math.abs(b.move[0]) + Math.abs(b.move[1]) + Math.abs(b.move[2]), d = r + b.reach * (fast > 0.3 ? 2.2 : 1) + 0.4;
        if (dx * dx + dy * dy + dz * dz > d * d) continue;
        // A tall post reaches far up and down, not to the side.
        if (b.spec.kind === 'post' && fast <= 0.02) {
          const ax = b.a1[3] - b.a1[0], ay = b.a1[4] - b.a1[1], az = b.a1[5] - b.a1[2], px = x - b.a1[0], py = y - b.a1[1], pz = z - b.a1[2], l = ax * ax + ay * ay + az * az, t = l > 0 ? Math.min(1, Math.max(0, (px * ax + py * ay + pz * az) / l)) : 0, e = r + b.spec.radius + 0.4;
          if ((px - ax * t) ** 2 + (py - ay * t) ** 2 + (pz - az * t) ** 2 > e * e) continue;
        }
        this.near.push(b);
        if (fast > 0.02 && b.spec.on !== c.on) this.stir(c);
      }
      if (!c.awake) {
        let far = 0;
        for (let k = 0; k < 7; k++) far = Math.max(far, Math.abs(g[o + k] - f[o + k]));
        if (far <= NUDGE) continue;
        this.stir(c);
      }
      any = true;
      // In still air with all passes, also far off: with half of them it trembles and never goes to sleep.
      const calm = (c.felt[0] - c.pace[0]) ** 2 + (c.felt[1] - c.pace[1]) ** 2 + (c.felt[2] - c.pace[2]) ** 2 < CALM * CALM, passes = (care > 1 && c.net === c.fine) || calm ? this.passes : Math.max(2, this.passes >> 1);
      let moved = 0;
      for (let k = 0; k < 7; k++) moved = Math.max(moved, Math.abs(g[o + k] - this.was[o + k]));
      const stands = calm && c.held < 0 && moved <= STANDS * dt;
      if (!stands) c.quiet = 0;
      for (let s = 1; s <= steps; s++) {
        const t = dt > 0 ? Math.min(1, Math.max(0, (((s * all) / steps) * CLOTH_STEP - late) / dt)) : 1;
        this.between(this.was, g, o, t, this.aim);
        if (stands) c.quiet += CLOTH_STEP;
        this.step(c, passes, calm, this.clock + s, (s - 1) / steps, 1 / steps);
        // After each, not after the last: the eddies are as long as the cloth, however many steps a frame has.
        this.measure(c);
      }
      if (c.still >= REST && c.held < 0) {
        c.awake = false;
        const n = c.net.nx * c.net.ny * 3, a = c.slot * this.columns * this.rows * 3;
        this.speed.fill(0, a, a + n);
        this.before.set(this.now.subarray(a, a + n), a);
        this.past.set(f.subarray(o, o + 7), o);
      }
    }
    this.clock += steps;
    this.alpha = this.left / CLOTH_STEP;
    if (any) this.changes++;
  }

  /** Who moves, and with how many points: the ones looked at most closely first. What sleeps costs nothing and isn't counted. */
  private share(): void {
    const list = this.rank;
    list.length = 0;
    for (const c of this.cloths) if (c && c.care > 0 && (c.awake || c.away || (c.net !== c.fine && c.care > 1))) list.push(c);
    if (!this.seen) { for (const c of list) this.take(c, c.fine); return; }
    // Who has it keeps it, unless another is clearly nearer: or two would change places in every frame.
    const worth = (c: Cloth): number => c.care + (c.net === c.fine ? KEEP : 0) + (c.away ? 0 : KEEP);
    list.sort((a, b) => worth(b) - worth(a) || a.slot - b.slot);
    let full = 0;
    list.forEach((c, i) => {
      if (i >= this.most && c.held < 0) { c.care = 0; return; }
      const all = !c.loose || c.held >= 0 || (full < this.full && c.care > (c.net === c.fine && !c.away ? 1 - KEEP : 1));
      if (all) full++;
      this.take(c, all ? c.fine : c.loose!);
    });
  }

  /** From many points to few, or back: those between lie on a smooth curve through the few. */
  private take(c: Cloth, to: Net): void {
    const from = c.net;
    if (from === to) return;
    const nx = this.columns, n = nx * this.rows * 3, o = c.slot * n;
    for (const a of [this.now, this.before, this.speed]) {
      if (to === c.fine) { this.some.set(a.subarray(o, o + from.nx * from.ny * 3)); this.spread(from, this.some, a, o, 3); }
      // Forwards, and each comes from further on than it goes to.
      else for (let j = 0, k = o; j < to.ny; j++) for (let i = 0; i < to.nx; i++) for (let r = 0; r < 3; r++) a[k++] = a[o + (to.lines[j] * nx + to.cols[i]) * 3 + r];
    }
    c.net = to;
    this.pin(c);
    this.changes++;
  }

  /** All the points from the few of `m`. */
  private spread(m: Net, few: Float64Array, out: Float32Array | Float64Array, o: number, stride: number): void {
    const { half } = this, nx = this.columns, { from: ia, part: pa } = m.across!, { from: jb, part: pb } = m.along!, wide = nx * 3;
    for (let i = 0; i < nx; i++) {
      const w = i * 4, a = ia[w] * 3, b = ia[w + 1] * 3, c = ia[w + 2] * 3, d = ia[w + 3] * 3, A = pa[w], B = pa[w + 1], C = pa[w + 2], D = pa[w + 3];
      for (let j = 0, k = i * 3, f = 0; j < m.ny; j++, k += wide, f += m.nx * 3) {
        half[k] = few[f + a] * A + few[f + b] * B + few[f + c] * C + few[f + d] * D;
        half[k + 1] = few[f + a + 1] * A + few[f + b + 1] * B + few[f + c + 1] * C + few[f + d + 1] * D;
        half[k + 2] = few[f + a + 2] * A + few[f + b + 2] * B + few[f + c + 2] * C + few[f + d + 2] * D;
      }
    }
    for (let j = 0, t = o; j < this.rows; j++) {
      const w = j * 4, a = jb[w] * wide, b = jb[w + 1] * wide, c = jb[w + 2] * wide, d = jb[w + 3] * wide, A = pb[w], B = pb[w + 1], C = pb[w + 2], D = pb[w + 3];
      for (let k = 0; k < wide; k += 3, t += stride) {
        out[t] = half[a + k] * A + half[b + k] * B + half[c + k] * C + half[d + k] * D;
        out[t + 1] = half[a + k + 1] * A + half[b + k + 1] * B + half[c + k + 1] * C + half[d + k + 1] * D;
        out[t + 2] = half[a + k + 2] * A + half[b + k + 2] * B + half[c + k + 2] * C + half[d + k + 2] * D;
      }
    }
  }

  /** Just hung up, or somebody looks again: it goes on as it was, at the place and the pace of what it is fastened to. */
  private back(c: Cloth): void {
    const n = c.net.nx * c.net.ny * 3, a = c.slot * this.columns * this.rows * 3, o = c.slot * 7;
    c.away = false;
    this.changes++;
    if (!c.on) return;
    const m = this.carry(this.frame, this.was, o), p = this.now, v = this.speed;
    for (let k = a; k < a + n; k += 3) {
      const x = p[k], y = p[k + 1], z = p[k + 2];
      for (let r = 0; r < 3; r++) { p[k + r] = m[r * 3] * x + m[r * 3 + 1] * y + m[r * 3 + 2] * z + m[9 + r]; v[k + r] = c.pace[r]; }
    }
    this.before.set(p.subarray(a, a + n), a);
    for (const f of [this.frame, this.past]) f.set(this.was.subarray(o, o + 7), o);
    this.stir(c);
  }

  private step(c: Cloth, passes: number, calm: boolean, clock: number, from: number, share: number): void {
    const { now: p, speed: v, old: q, push } = this, { nx, ny, right, down, slant, slope, knot, reach, pins, pinAt } = c.net, n = nx * ny, o = c.slot * this.columns * this.rows * 3, f = this.frame, fo = c.slot * 7, h = CLOTH_STEP / passes;
    this.before.set(p.subarray(o, o + n * 3), o);
    for (let k = fo; k < fo + 7; k++) this.past[k] = f[k];
    this.blow(c, clock);
    const fold = c.stiff, skew = 0.12 + 0.5 * c.stiff;
    // So fast that nothing thin is jumped over in one go.
    const most = this.near.length ? 0.05 / h : 60;
    // In still air folds rub on each other until it hangs: slower than 0.1 m/s it is held back at once.
    // On something that drives, that is against what it hangs on, and there is no still air.
    const gx = c.pace[0], gy = c.pace[1], gz = c.pace[2], drag = 1 - (calm ? 1.2 : 0.25) * h;
    for (let s = 0; s < passes; s++) {
      for (let k = 0; k < n * 3; k += 3) {
        const a = o + k;
        let x = (v[a] - gx + push[k] * h) * drag, y = (v[a + 1] - gy + (push[k + 1] - GRAVITY) * h) * drag, z = (v[a + 2] - gz + push[k + 2] * h) * drag;
        const fast = x * x + y * y + z * z;
        if (calm && fast < 0.01) { x *= 0.86; y *= 0.86; z *= 0.86; }
        if (fast > most * most) { const l = most / Math.sqrt(fast); x *= l; y *= l; z *= l; }
        x += gx; y += gy; z += gz;
        q[k] = p[a]; q[k + 1] = p[a + 1]; q[k + 2] = p[a + 2];
        p[a] += x * h; p[a + 1] += y * h; p[a + 2] += z * h;
      }
      // The pins are where they are held.
      this.between(this.past, this.aim, fo, (s + 1) / passes, f);
      for (let i = 0; i < pins.length; i++) this.out(f, fo, pinAt, i * 3, p, o + pins[i] * 3);
      // By a hand: then it has all its points.
      if (c.held >= 0) {
        const a = o + c.held * 3, k = 0.3;
        for (let r = 0; r < 3; r++) p[a + r] += (c.hand[r] - p[a + r]) * k;
      }
      // Threads keep their length. Neighbours are done apart, so that none has to wait for the one before it: in one pass
      // from the top with one slant, in the next from the bottom with the other.
      const back = s % 2 === 1, line = nx * 3;
      for (let r = 0; r < ny; r++) {
        const j = back ? ny - 1 - r : r, k0 = j * nx, a0 = o + k0 * 3;
        threads(p, a0, 3, 6, right, k0, 2, nx >> 1, 1);
        threads(p, a0 + 3, 3, 6, right, k0 + 1, 2, (nx - 1) >> 1, 1);
        const up = back ? j - 1 : j;
        if (up < 0 || up + 1 >= ny) continue;
        const k1 = up * nx, a1 = o + k1 * 3;
        threads(p, a1, line, 3, down, k1, 1, nx, 1);
        if (back) threads(p, a1 + 3, line - 3, 3, slope, k1, 1, nx - 1, skew);
        else threads(p, a1, line + 3, 3, slant, k1, 1, nx - 1, skew);
      }
      if (c.closed) this.seam(c);
      // Over two squares it only keeps from folding.
      if (back) for (let j = 0; j < ny; j++) for (let i = 0, k = j * nx, a = o + k * 3; i < nx; i++, k++, a += 3) {
        if (i + 2 < nx) stay(p, a, a + 6, right[k] + right[k + 1], fold);
        if (j + 2 < ny) stay(p, a, a + line * 2, down[k] + down[k + nx], fold);
        if (c.closed && i === nx - 2) stay(p, a, a - (nx - 3) * 3, right[k] + right[j * nx], fold);
      }
      for (let i = 0; i < pins.length; i++) this.out(f, fo, pinAt, i * 3, p, o + pins[i] * 3);
      // No spot is further from its pin than there is cloth between.
      for (let k = 0; k < n; k++) {
        const t = knot[k];
        if (t < 0 || t === k) continue;
        const a = o + k * 3, b = o + t * 3, dx = p[a] - p[b], dy = p[a + 1] - p[b + 1], dz = p[a + 2] - p[b + 2], d = dx * dx + dy * dy + dz * dz, l = reach[k];
        if (d <= l * l) continue;
        const e = l / Math.sqrt(d);
        p[a] = p[b] + dx * e; p[a + 1] = p[b + 1] + dy * e; p[a + 2] = p[b + 2] + dz * e;
      }
      if (this.near.length) this.touch(c, from + share * ((s + 1) / passes), h);
      if (this.ground) for (let k = 0; k < n * 3; k += 3) {
        const a = o + k, deep = this.ground(p[a], p[a + 2]) + SKIN - p[a + 1];
        if (!(deep > 0)) continue;
        const sx = p[a] - q[k], sz = p[a + 2] - q[k + 2], slid = Math.sqrt(sx * sx + sz * sz), hold = slid > 0 ? Math.min(1, (0.8 * deep + 2e-5) / slid) : 0;
        p[a] -= sx * hold; p[a + 1] += deep; p[a + 2] -= sz * hold;
      }
      if (c.closed) this.seam(c);
      for (let k = 0; k < n * 3; k++) v[o + k] = (p[o + k] - q[k]) / h;
    }
    let fastest = 0, all = 0;
    for (let k = o; k < o + n * 3; k += 3) { const w = (p[k] - this.before[k]) ** 2 + (p[k + 1] - this.before[k + 1]) ** 2 + (p[k + 2] - this.before[k + 2]) ** 2; all += w; if (w > fastest) fastest = w; }
    // At rest: hardly anything moves, and nothing by much.
    const rest = (STILL * (1 + Math.max(0, c.quiet - PATIENCE) / SOFTER) * CLOTH_STEP) ** 2;
    c.still = all / n < rest && fastest < rest * 16 ? c.still + CLOTH_STEP : 0;
  }

  /** Where a tube is sewn, both edges go to the middle between them. */
  private seam(c: Cloth): void {
    const p = this.now, { nx, ny } = c.net, o = c.slot * this.columns * this.rows * 3;
    for (let j = 0; j < ny; j++) for (let r = 0, a = o + j * nx * 3, b = a + (nx - 1) * 3; r < 3; r++) p[a + r] = p[b + r] = (p[a + r] + p[b + r]) / 2;
  }

  /** What the air does to each point in this step, m/s². It presses on what stands across it and slides along the rest. */
  private blow(c: Cloth, clock: number): void {
    const { now: p, speed: v, push } = this, { nx, ny } = c.net, o = c.slot * this.columns * this.rows * 3, wx = c.felt[0], wy = c.felt[1], wz = c.felt[2], calm = Math.sqrt(wx * wx + wy * wy + wz * wz), lively = calm > CALM ? calm : 0;
    // Eddies come down the wind, one about as long as the cloth, and a gust now and then.
    const t = clock * CLOTH_STEP, long = 1 / (0.5 + c.round[3] * 0.9), dx = calm > 0 ? wx / calm : 1, dz = calm > 0 ? wz / calm : 0, turn = c.slot * 7.31, swell = lively ? 1 + 0.3 * eddy(t * 0.4 + turn) + 0.12 * eddy(t * 1.3 + turn) : 1, ride = t * lively * 0.7 * long;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, a = o + k * 3, l = i > 0 ? a - 3 : c.closed ? a + (nx - 2) * 3 : a, r = i + 1 < nx ? a + 3 : c.closed ? a - (nx - 2) * 3 : a, u = j > 0 ? a - nx * 3 : a, d = j + 1 < ny ? a + nx * 3 : a;
      const ax = p[r] - p[l], ay = p[r + 1] - p[l + 1], az = p[r + 2] - p[l + 2], bx = p[d] - p[u], by = p[d + 1] - p[u + 1], bz = p[d + 2] - p[u + 2];
      const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx, cl = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1, X = cx / cl, Y = cy / cl, Z = cz / cl;
      let sx = wx * swell, sy = wy * swell, sz = wz * swell;
      if (lively) {
        const along = (p[a] * dx + p[a + 2] * dz) * long - ride, aside = lively * (0.42 * eddy(along + turn + p[a + 1] * 0.35 * long) + 0.2 * eddy(along * 2.7 + turn + p[a + 1]));
        sx -= dz * aside;
        sy += lively * 0.12 * eddy(along * 1.4 + 31.7 + turn);
        sz += dx * aside;
      }
      for (const b of this.near) {
        const mx = b.move[0], my = b.move[1], mz = b.move[2], fast = Math.sqrt(mx * mx + my * my + mz * mz);
        if (fast < 0.3 || b.spec.on === c.on) continue;
        // What passes takes the air about it along, and shoves some aside.
        const ex = p[a] - (b.a1[0] + b.a1[3]) / 2, ey = p[a + 1] - (b.a1[1] + b.a1[4]) / 2, ez = p[a + 2] - (b.a1[2] + b.a1[5]) / 2, e = Math.sqrt(ex * ex + ey * ey + ez * ez) + 1e-6, w = Math.max(0, 1 - e / (b.reach * 2.2)), k1 = w * 1.1, k2 = (w * fast * 0.45) / e;
        sx += mx * k1 + ex * k2;
        sy += my * k1 + ey * k2;
        sz += mz * k1 + ez * k2;
      }
      const rx = sx - v[a], ry = sy - v[a + 1], rz = sz - v[a + 2], across = rx * X + ry * Y + rz * Z, fast = Math.sqrt(rx * rx + ry * ry + rz * rz), rate = (AIR * 1.3 * fast * c.open) / c.weight, g = (rate * across) / (1 + rate * CLOTH_STEP), side = 0.05 * rate / (1 + 0.05 * rate * CLOTH_STEP);
      push[k * 3] = X * g + (rx - X * across) * side;
      push[k * 3 + 1] = Y * g + (ry - Y * across) * side;
      push[k * 3 + 2] = Z * g + (rz - Z * across) * side;
    }
  }

  /** Out of posts and boxes. `t`: how far through the update. */
  private touch(c: Cloth, t: number, h: number): void {
    const { now: p, close } = this, { nx, ny, piece } = c.net, n = nx * ny, o = c.slot * this.columns * this.rows * 3;
    for (const b of this.near) {
      const { spec, a0, a1 } = b, ax = a0[0] + (a1[0] - a0[0]) * t, ay = a0[1] + (a1[1] - a0[1]) * t, az = a0[2] + (a1[2] - a0[2]) * t;
      if (spec.kind === 'post') {
        // The net is wider than a post: its threads are kept out, not only its knots.
        const bx = a0[3] + (a1[3] - a0[3]) * t - ax, by = a0[4] + (a1[4] - a0[4]) * t - ay, bz = a0[5] + (a1[5] - a0[5]) * t - az, bb = bx * bx + by * by + bz * bz, r = spec.radius + SKIN, near = r + piece * 0.6;
        let any = false;
        for (let k = 0; k < n; k++) {
          const a = o + k * 3, x = p[a] - ax, y = p[a + 1] - ay, z = p[a + 2] - az, s = bb > 0 ? Math.min(1, Math.max(0, (x * bx + y * by + z * bz) / bb)) : 0, dx = x - bx * s, dy = y - by * s, dz = z - bz * s;
          close[k] = dx * dx + dy * dy + dz * dz < near * near ? 1 : 0;
          if (close[k]) any = true;
        }
        if (any) for (let k = 0; k < n; k++) {
          const i = k % nx;
          if (i + 1 < nx && (close[k] || close[k + 1])) this.bar(o, o + k * 3, o + k * 3 + 3, ax, ay, az, bx, by, bz, bb, r);
          if (k + nx < n && (close[k] || close[k + nx])) this.bar(o, o + k * 3, o + (k + nx) * 3, ax, ay, az, bx, by, bz, bb, r);
        }
        continue;
      }
      this.lie(b, c, ax, ay, az, h);
    }
    this.pin(c);
  }

  /** Out of a box: each knot, the middle of each thread and of each square, so that no corner comes through between. */
  private lie(b: Body, c: Cloth, ax: number, ay: number, az: number, h: number): void {
    const { nx, ny, piece } = c.net, n = nx * ny, o = c.slot * this.columns * this.rows * 3, m = this.box, size = (b.spec as { size: readonly number[] }).size;
    m[0] = ax; m[1] = ay; m[2] = az;
    for (let k = 0; k < 4; k++) m[3 + k] = b.turn[k];
    for (let k = 0; k < 3; k++) { m[7 + k] = size[k] / 2; m[10 + k] = b.move[k] * h; }
    m[13] = (b.reach + piece) ** 2;
    const down = nx * 3;
    for (let k = 0, a = o; k < n; k++, a += 3) {
      const right = k % nx < nx - 1, low = k + nx < n;
      // Too far off for the box, it is so for the threads to its right and below as well.
      if (!this.press(o, 1, a, a, a, a)) continue;
      if (right) this.press(o, 2, a, a + 3, a, a);
      if (low) this.press(o, 2, a, a + down, a, a);
      if (right && low) this.press(o, 4, a, a + 3, a + down, a + down + 3);
    }
  }

  /** The middle of one, two or four points against the box: how far it has to move, they all move. False: nowhere near. */
  private press(o: number, many: number, a: number, b: number, c: number, d: number): boolean {
    const p = this.now, m = this.box, qx = m[3], qy = m[4], qz = m[5], qw = m[6];
    let x = p[a], y = p[a + 1], z = p[a + 2];
    if (many === 2) { x = (x + p[b]) / 2; y = (y + p[b + 1]) / 2; z = (z + p[b + 2]) / 2; } else if (many === 4) { x = (x + p[b] + p[c] + p[d]) / 4; y = (y + p[b + 1] + p[c + 1] + p[d + 1]) / 4; z = (z + p[b + 2] + p[c + 2] + p[d + 2]) / 4; }
    x -= m[0]; y -= m[1]; z -= m[2];
    if (x * x + y * y + z * z > m[13]) return false;
    const ux = 2 * (-qy * z + qz * y), uy = 2 * (-qz * x + qx * z), uz = 2 * (-qx * y + qy * x), lx = x + qw * ux - qy * uz + qz * uy, ly = y + qw * uy - qz * ux + qx * uz, lz = z + qw * uz - qx * uy + qy * ux;
    const ox = Math.abs(lx) - m[7], oy = Math.abs(ly) - m[8], oz = Math.abs(lz) - m[9];
    if (ox >= SKIN || oy >= SKIN || oz >= SKIN) return true;
    // The nearest way out: past an edge, both sides of it count.
    let kx = 0, ky = 0, kz = 0;
    if (ox > 0 || oy > 0 || oz > 0) {
      const cx = Math.max(0, ox), cy = Math.max(0, oy), cz = Math.max(0, oz), l = Math.sqrt(cx * cx + cy * cy + cz * cz);
      if (l >= SKIN) return true;
      const e = (SKIN - l) / l;
      kx = cx * e; ky = cy * e; kz = cz * e;
    } else if (oy >= ox && oy >= oz) ky = SKIN - oy;
    else if (ox >= oz) kx = SKIN - ox;
    else kz = SKIN - oz;
    if (lx < 0) kx = -kx;
    if (ly < 0) ky = -ky;
    if (lz < 0) kz = -kz;
    const wx = 2 * (qy * kz - qz * ky), wy = 2 * (qz * kx - qx * kz), wz = 2 * (qx * ky - qy * kx), gx = kx + qw * wx + qy * wz - qz * wy, gy = ky + qw * wy + qz * wx - qx * wz, gz = kz + qw * wz + qx * wy - qy * wx, deep = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
    this.slide(o, a, gx, gy, gz, deep);
    if (many > 1) this.slide(o, b, gx, gy, gz, deep);
    if (many > 2) { this.slide(o, c, gx, gy, gz, deep); this.slide(o, d, gx, gy, gz, deep); }
    return true;
  }

  /** Out by `g`, and it clings a little to what it lies on. */
  private slide(o: number, a: number, gx: number, gy: number, gz: number, deep: number): void {
    const p = this.now, q = this.old, m = this.box;
    p[a] += gx; p[a + 1] += gy; p[a + 2] += gz;
    const sx = p[a] - q[a - o] - m[10], sy = p[a + 1] - q[a - o + 1] - m[11], sz = p[a + 2] - q[a - o + 2] - m[12], up = (sx * gx + sy * gy + sz * gz) / (deep * deep), tx = sx - gx * up, ty = sy - gy * up, tz = sz - gz * up, slid = Math.sqrt(tx * tx + ty * ty + tz * tz), hold = slid > 0 ? Math.min(1, (0.5 * deep) / slid) : 0;
    p[a] -= tx * hold; p[a + 1] -= ty * hold; p[a + 2] -= tz * hold;
  }

  private pin(c: Cloth): void {
    const o = c.slot * this.columns * this.rows * 3;
    const { pins, pinAt } = c.net;
    for (let i = 0; i < pins.length; i++) this.out(this.frame, c.slot * 7, pinAt, i * 3, this.now, o + pins[i] * 3);
  }

  /** One thread against a post: where the two are closest, the thread goes aside. */
  private bar(o: number, a: number, b: number, x: number, y: number, z: number, bx: number, by: number, bz: number, bb: number, r: number): void {
    const p = this.now, dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], rx = p[a] - x, ry = p[a + 1] - y, rz = p[a + 2] - z;
    const dd = dx * dx + dy * dy + dz * dz, db = dx * bx + dy * by + dz * bz, dr = dx * rx + dy * ry + dz * rz, br = bx * rx + by * ry + bz * rz, m = dd * bb - db * db;
    let s = m > 1e-9 ? Math.min(1, Math.max(0, (db * br - dr * bb) / m)) : 0.5, t = bb > 0 ? (br + db * s) / bb : 0;
    if (t < 0 || t > 1) { t = Math.min(1, Math.max(0, t)); s = dd > 0 ? Math.min(1, Math.max(0, (db * t - dr) / dd)) : 0; }
    const ex = rx + dx * s - bx * t, ey = ry + dy * s - by * t, ez = rz + dz * s - bz * t, e = ex * ex + ey * ey + ez * ez;
    if (e >= r * r) return;
    const l = Math.sqrt(e) || 1e-6, wa = 1 - s, wb = s, k = (r - l) / (l * (wa * wa + wb * wb));
    p[a] += ex * k * wa; p[a + 1] += ey * k * wa; p[a + 2] += ez * k * wa;
    p[b] += ex * k * wb; p[b + 1] += ey * k * wb; p[b + 2] += ez * k * wb;
    // Deeper in than anything comes in one pass: it is set beside it, not shot out.
    const deep = r - l - DEEP;
    if (deep <= 0) return;
    const q = this.old, i = a - o, j = b - o, f = (k * deep) / (r - l);
    q[i] += ex * f * wa; q[i + 1] += ey * f * wa; q[i + 2] += ez * f * wa;
    q[j] += ex * f * wb; q[j + 1] += ey * f * wb; q[j + 2] += ez * f * wb;
  }

  /** Every point as it is drawn now, x, y, z, row by row, from `out[o]` on and `stride` numbers apart. */
  drawn(id: number, out: Float32Array | Float64Array, o = 0, stride = 3): void {
    const c = this.get(id), few = c.net !== c.fine, n = c.net.nx * c.net.ny, k = id * this.columns * this.rows * 3, a = c.away || !c.awake ? 1 : this.alpha, { now, before } = this, to = few ? this.some : out, at = few ? 0 : o, wide = few ? 3 : stride;
    if (!c.on) {
      for (let i = 0; i < n; i++) for (let r = 0; r < 3; r++) { const j = k + i * 3 + r; to[at + i * wide + r] = before[j] + (now[j] - before[j]) * a; }
    } else {
      // The picture is up to a step behind, but what it is fastened to is drawn where it is: the cloth goes along.
      this.between(this.past, this.frame, id * 7, c.away ? 1 : a, this.aim);
      const m = this.carry(this.aim, this.goal, id * 7);
      for (let i = 0; i < n; i++) {
        const j = k + i * 3, x = before[j] + (now[j] - before[j]) * a, y = before[j + 1] + (now[j + 1] - before[j + 1]) * a, z = before[j + 2] + (now[j + 2] - before[j + 2]) * a;
        for (let r = 0; r < 3; r++) to[at + i * wide + r] = m[r * 3] * x + m[r * 3 + 1] * y + m[r * 3 + 2] * z + m[9 + r];
      }
    }
    if (few) this.spread(c.net, this.some, out, o, stride);
  }

  /** Everything needed to go on from here with the same cloths. Which pins were let go of is not in it. */
  save(): ClothSave {
    const n = this.columns * this.rows * 3;
    return {
      version: 1, left: this.left, clock: this.clock, wind: [this.breeze.x, this.breeze.y, this.breeze.z],
      cloths: this.cloths.flatMap((c) => (c ? [{ ...(c.net !== c.fine && { few: true }), slot: c.slot, awake: c.awake, still: c.still, quiet: c.quiet, felt: Array.from(c.felt), numbers: [this.now, this.before, this.speed].flatMap((a) => Array.from(a.subarray(c.slot * n, (c.slot + 1) * n))).concat([this.frame, this.past, this.goal].flatMap((a) => Array.from(a.subarray(c.slot * 7, c.slot * 7 + 7)))) }] : [])),
    };
  }

  /** Back to a {@link save}. The same cloths must be there, added in the same order. */
  restore(save: ClothSave): void {
    const n = this.columns * this.rows * 3, there = this.cloths.flatMap((c) => (c ? [c.slot] : []));
    if (save.version !== 1 || save.cloths.length !== there.length || save.cloths.some((c, i) => c.slot !== there[i] || c.numbers.length !== n * 3 + 21 || (c.few && !this.cloths[c.slot]!.loose))) throw new Error('ClothSim: this save is of other cloths');
    this.left = save.left;
    this.clock = save.clock;
    this.alpha = save.left / CLOTH_STEP;
    [this.breeze.x, this.breeze.y, this.breeze.z] = save.wind;
    for (const s of save.cloths) {
      const c = this.cloths[s.slot]!;
      Object.assign(c, { awake: s.awake, still: s.still, quiet: s.quiet ?? 0, away: false, fresh: false, held: -1, net: s.few ? c.loose : c.fine });
      c.felt.set(s.felt);
      [this.now, this.before, this.speed].forEach((a, i) => a.set(s.numbers.slice(i * n, (i + 1) * n), s.slot * n));
      [this.frame, this.past, this.goal].forEach((a, i) => a.set(s.numbers.slice(n * 3 + i * 7, n * 3 + i * 7 + 7), s.slot * 7));
      this.measure(c);
    }
    this.changes++;
  }
}

/** Who already has its points or its steps counts for so much more. */
const KEEP = 0.08;

/** Every second of `many`, both ends, and each at which other points are held than at those beside it. */
function fewer(many: number, held: (i: number) => string): number[] {
  const all = Array.from({ length: many }, (_, i) => i), sets = all.map(held), out = [0];
  for (let i = 1; i < many; i++) if (i === many - 1 || i - out[out.length - 1] === 2 || (sets[i] !== sets[i - 1] && sets[i] !== sets[i + 1])) out.push(i);
  // With so few points as a phone has there is nothing to leave out.
  return many < 16 ? all : out;
}

/** The net of some columns and rows: `nx` columns there are in all. */
function net(cols: readonly number[], lines: readonly number[], nx: number, flat: Float64Array, at: Float64Array, held: readonly number[]): Net {
  const mx = cols.length, my = lines.length, n = mx * my, whole = lines.flatMap((j) => cols.map((i) => j * nx + i)), pins = whole.flatMap((k, i) => (held.includes(k) ? [i] : []));
  const way = (a: number, b: number): number => Math.sqrt((flat[whole[a] * 2] - flat[whole[b] * 2]) ** 2 + (flat[whole[a] * 2 + 1] - flat[whole[b] * 2 + 1]) ** 2), edge = (di: number, dj: number, si = 0): Float64Array => Float64Array.from({ length: n }, (_, k) => { const i = (k % mx) + si, j = Math.floor(k / mx); return i < mx && i + di < mx && i + di >= 0 && j + dj < my ? way(k + si, k + si + di + dj * mx) : 0; });
  const all = nx * Math.round(flat.length / 2 / nx) === n;
  const m: Net = { nx: mx, ny: my, cols, lines, pins: Int32Array.from(pins), pinAt: Float64Array.from(pins.flatMap((k) => [0, 1, 2].map((r) => at[whole[k] * 3 + r]))), right: edge(1, 0), down: edge(0, 1), slant: edge(1, 1), slope: edge(-1, 1, 1), knot: new Int32Array(n).fill(-1), reach: new Float64Array(n), piece: 0, across: all ? null : curves(cols), along: all ? null : curves(lines) };
  for (let k = 0; k < n; k++) {
    m.piece = Math.max(m.piece, m.right[k], m.down[k]);
    let best = Infinity;
    for (const p of pins) { const d = way(k, p); if (d < best) { best = d; m.knot[k] = p; m.reach[k] = d * 1.004 + 1e-6; } }
  }
  return m;
}

/** For each place from the first of `at` to its last: the four about it, and their parts in a smooth curve through them. */
function curves(at: readonly number[]): Spread {
  const last = at.length - 1, many = at[last] + 1, from = new Int32Array(many * 4), part = new Float64Array(many * 4);
  for (let x = 0, i = 0; x < many; x++) {
    while (i < last - 1 && x >= at[i + 1]) i++;
    const w = x * 4, long = at[i + 1] - at[i], t = (x - at[i]) / long, l = Math.max(0, i - 1), r = Math.min(last, i + 2), a = ((t * t * t - 2 * t * t + t) * long) / (at[i + 1] - at[l]), b = ((t * t * t - t * t) * long) / (at[r] - at[i]), s = t * t * (3 - 2 * t);
    from.set([l, i, i + 1, r], w);
    part.set([-a, 1 - s - b, s + a, b], w);
  }
  return { from, part };
}

const ZERO = [0, 0, 0] as const, scratch = new Float64Array(7), spot = new Float64Array(3);

/**
 * A row of threads, each between a point and the one `over` numbers on, `next` numbers from one to the next: both ends go
 * their share of what it is too long or too short. Without a root: near its length that is as good.
 */
function threads(p: Float64Array, a: number, over: number, next: number, rest: Float64Array, k: number, skip: number, many: number, share: number): void {
  for (let i = 0; i < many; i++, a += next, k += skip) {
    const b = a + over, dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], r2 = rest[k] * rest[k], f = (0.5 - r2 / (dx * dx + dy * dy + dz * dz + r2 + 1e-18)) * share, x = dx * f, y = dy * f, z = dz * f;
    p[a] += x; p[a + 1] += y; p[a + 2] += z;
    p[b] -= x; p[b + 1] -= y; p[b + 2] -= z;
  }
}
/** Pushes two points apart that are nearer than `rest`, and never draws them together. */
function stay(p: Float64Array, a: number, b: number, rest: number, fold: number): void {
  const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], d2 = dx * dx + dy * dy + dz * dz, r2 = rest * rest;
  if (d2 >= r2) return;
  const f = (0.5 - r2 / (d2 + r2 + 1e-18)) * fold;
  p[a] += dx * f; p[a + 1] += dy * f; p[a + 2] += dz * f;
  p[b] -= dx * f; p[b + 1] -= dy * f; p[b + 2] -= dz * f;
}
