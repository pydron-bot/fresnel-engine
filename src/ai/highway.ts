/**
 * Fresnel Engine: `HighwayTraffic` (`src/ai/highway.ts`): the traffic of a motorway round one player, for a road
 * hundreds of miles long. Only the few miles round the player exist: vehicles come in and leave beyond sight.
 *
 * How they drive: the Intelligent Driver Model for the distance to the one in front, MOBIL for changing lanes, keep
 * right except to pass, trucks that lose speed uphill by their weight and power, moods, indicators before a change,
 * room made for whoever has to merge, slow zones, somebody on the shoulder with hazards on, a patrol car in the
 * median. The player is one more vehicle to them, whatever it does. `TrafficSystem` (`traffic.ts`) is the one for
 * a city: junctions, lights and parked cars.
 *
 * It knows no geometry, only a road unrolled: `x` meters along in the direction of travel, `y` meters right of the
 * carriageway's middle. Fixed steps, one seed, no `Math.random`: the same seed and the same player give the same
 * traffic. A step allocates nothing.
 */

export const HIGHWAY_STEP = 0.05;
const G = 9.81;
/** Lanes are counted from the right: 0 the right lane. -1 is what lies right of it: shoulder and ramps. */
const LANES = 7;
const NONE = -1;

export interface HighwayRamp {
  /** Where it leaves the road, or where its far end begins (an on-ramp). */
  readonly x: number;
  readonly length: number;
  readonly kind: 'off' | 'on';
  /** How far to the side its far end lies, m. */
  readonly flare: number;
}

/** One carriageway, unrolled. All of it is read at every step: keep it to table lookups. */
export interface HighwayRoad {
  readonly length: number;
  readonly laneWidth: number;
  lanes(x: number): number;
  /** The carriageway's lanes as a number that changes smoothly, so that nobody jumps where a lane begins. */
  width(x: number): number;
  /** How far on from `x` lane `lane` ends; Infinity when it doesn't soon. */
  laneEnd(x: number, lane: number): number;
  /** Uphill, rad. */
  grade(x: number): number;
  /** Posted limit, m/s. */
  limit(x: number): number;
  /** A crawl: the speed people are down to here, m/s, or Infinity. */
  slow(x: number): number;
  /** Vehicles per kilometer to aim for. */
  density(x: number): number;
  readonly ramps: readonly HighwayRamp[];
  /**
   * Its ends lead somewhere, a town perhaps: people come in at the start as often as the road is used, also in view of
   * the player, and the traffic is only as thick as the road that is there. Left out, nobody comes from past an end.
   */
  readonly open?: boolean;
}

export interface HighwayKind {
  readonly length: number;
  readonly width: number;
  /** Share of the traffic. */
  readonly share: number;
  /** Watts per kilogram: 80 for a car, 7 for a loaded truck. */
  readonly power: number;
  readonly accel: number;
  /** Fastest it is driven, m/s. */
  readonly top: number;
  readonly heavy: boolean;
}

export interface HighwayOptions {
  readonly roads: readonly HighwayRoad[];
  readonly kinds: readonly HighwayKind[];
  readonly seed?: number;
  /** Most vehicles at once. */
  readonly most?: number;
  /** How far ahead and behind the player they exist, m. */
  readonly ahead?: number;
  readonly behind?: number;
  /**
   * Somebody has come to the end of their road, and is let go of after this: a town's own traffic can take them in.
   * Those that leave because the player is far away aren't told of.
   */
  readonly onEnd?: (vehicle: number) => void;
}

/** What a vehicle's place in the arrays holds. */
export const HighwayRole = {
  Free: 0,
  Driving: 1,
  /** Stands on the shoulder with its hazards on. */
  Broken: 2,
  /** Watches from the median. */
  Patrol: 3,
  /** Was hit: pulls over and stays there. */
  Hurt: 4,
} as const;

/** The player, as the traffic sees it: which road, where, how fast. */
export interface HighwayPlayer {
  road: number;
  x: number;
  y: number;
  speed: number;
  length: number;
  width: number;
  /** -1 left, 1 right: they make room for it. */
  signal: number;
}

const smooth = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

/** The Intelligent Driver Model: acceleration toward a vehicle `gap` ahead that does `lead` m/s. */
export function followAccel(v: number, a: number, b: number, headway: number, standstill: number, gap: number, lead: number): number {
  const wish = standstill + Math.max(0, v * headway + (v * (v - lead)) / (2 * Math.sqrt(a * b)));
  const q = wish / Math.max(gap, 0.1);
  return a * (1 - q * q);
}

export class HighwayTraffic {
  readonly most: number;
  readonly role: Uint8Array;
  readonly road: Uint8Array;
  readonly kind: Uint8Array;
  readonly x: Float64Array;
  readonly y: Float32Array;
  readonly v: Float32Array;
  readonly a: Float32Array;
  /** The lane it is in, and the one it is going to (the same when it keeps its lane). */
  readonly lane: Int8Array;
  readonly to: Int8Array;
  /** Indicator: -1 left, 1 right. */
  readonly signal: Int8Array;
  readonly brake: Uint8Array;
  readonly high: Uint8Array;
  /** Seconds of horn left. */
  readonly horn: Float32Array;
  /** A number of its own, 0..1, for paint and the like. */
  readonly look: Float32Array;
  /** Grows with each new vehicle in this place, so that a picture knows a stranger from an old friend. */
  readonly generation: Uint32Array;
  readonly player: HighwayPlayer = { road: 0, x: 0, y: 0, speed: 0, length: 4.8, width: 1.84, signal: 0 };
  /** 0 dry .. 1 wet: people go a little slower and keep more room. */
  wet = 0;
  count = 0;
  steps = 0;

  private readonly mood: Float32Array;
  private readonly headway: Float32Array;
  private readonly polite: Float32Array;
  private readonly shift: Float32Array;
  private readonly wish: Int8Array;
  private readonly wished: Float32Array;
  private readonly rest: Float32Array;
  private readonly mask: Uint8Array;
  private readonly leaves: Int16Array;
  private readonly dodge: Float32Array;
  private readonly stuck: Float32Array;
  private readonly quiet: Float32Array;
  private readonly aheadOf: Int16Array;
  private readonly behindOf: Int16Array;
  private readonly order: Int16Array[];
  private readonly ordered: Int32Array;
  private readonly last = new Int16Array(LANES);
  private readonly me: number;
  private readonly total: number;
  private readonly aheadM: number;
  private readonly behindM: number;
  private readonly nextIn: Float32Array;
  private readonly startIn: Float32Array;
  private readonly rampClock: Float32Array[];
  private readonly spotCell: Int32Array;
  private rng: number;
  private clock = 0;
  private heavyLast = false;

  constructor(private readonly opts: HighwayOptions) {
    const n = (this.most = opts.most ?? 150);
    this.me = n;
    this.aheadM = opts.ahead ?? 2300;
    this.behindM = opts.behind ?? 1700;
    this.role = new Uint8Array(n + 1);
    this.road = new Uint8Array(n + 1);
    this.kind = new Uint8Array(n + 1);
    this.x = new Float64Array(n + 1);
    const f = (): Float32Array => new Float32Array(n + 1);
    this.y = f(); this.v = f(); this.a = f(); this.horn = f(); this.look = f();
    this.mood = f(); this.headway = f(); this.polite = f(); this.shift = f(); this.wished = f(); this.rest = f();
    this.stuck = f(); this.quiet = f(); this.dodge = f();
    this.lane = new Int8Array(n + 1);
    this.to = new Int8Array(n + 1);
    this.wish = new Int8Array(n + 1);
    this.signal = new Int8Array(n + 1);
    this.brake = new Uint8Array(n + 1);
    this.high = new Uint8Array(n + 1);
    this.mask = new Uint8Array(n + 1);
    this.leaves = new Int16Array(n + 1).fill(NONE);
    this.generation = new Uint32Array(n + 1);
    this.aheadOf = new Int16Array((n + 1) * LANES);
    this.behindOf = new Int16Array((n + 1) * LANES);
    this.order = opts.roads.map(() => new Int16Array(n + 1));
    this.ordered = new Int32Array(opts.roads.length);
    this.nextIn = new Float32Array(opts.roads.length);
    this.startIn = new Float32Array(opts.roads.length);
    this.rampClock = opts.roads.map((r) => new Float32Array(r.ramps.length));
    this.spotCell = new Int32Array(opts.roads.length).fill(-1);
    this.rng = ((opts.seed ?? 1) * 2654435761) >>> 0 || 1;
    let total = 0;
    for (const k of opts.kinds) total += k.share;
    this.total = total;
  }

  private random(): number {
    let r = this.rng;
    r ^= r << 13;
    r >>>= 0;
    r ^= r >>> 17;
    r ^= r << 5;
    this.rng = r >>>= 0;
    return r / 4294967296;
  }

  private halfOf(i: number): number {
    return (i === this.me ? this.player.length : this.opts.kinds[this.kind[i]].length) / 2;
  }

  /** Where the middle of a lane is. Lane -1 is the ramp here, or the shoulder. */
  laneY(road: number, x: number, lane: number): number {
    const r = this.opts.roads[road];
    const edge = (r.width(x) / 2) * r.laneWidth;
    if (lane >= 0) return edge - (lane + 0.5) * r.laneWidth;
    for (const q of r.ramps) {
      const u = (x - q.x) / q.length;
      if (u >= 0 && u <= 1) {
        const w = q.kind === 'off' ? u : 1 - u;
        return edge + 1.8 + q.flare * w * w;
      }
    }
    return edge + 1.7;
  }

  /** Meters from one place to another, along the road. */
  private lengthTo(from: number, to: number): number {
    return this.x[to] - this.x[from] - this.halfOf(from) - this.halfOf(to);
  }

  // ---------------------------------------------------------------- coming and going

  /** Fill the road round the player. */
  fill(): void {
    this.role.fill(HighwayRole.Free);
    this.count = 0;
    this.spotCell.fill(-1);
    this.sort();
    const { roads } = this.opts;
    for (let r = 0; r < roads.length; r++) {
      const at = this.playerOn(r);
      for (let x = at - this.reach(r, -1); x < at + this.reach(r, 1);) {
        const lanes = roads[r].lanes(x);
        x += (0.35 + this.random() * 1.3) * (1000 / Math.max(1, roads[r].density(x)));
        if (r === this.player.road && Math.abs(x - at) < 70) continue;
        this.enter(r, x, Math.min(lanes - 1, Math.floor(this.random() * this.random() * lanes * 1.4)));
        this.sort();
      }
    }
  }

  /** The player's place on a road, also on the one going the other way. */
  private playerOn(road: number): number {
    const p = this.player;
    return road === p.road ? p.x : this.opts.roads[road].length - p.x;
  }

  /** How far there are vehicles, ahead (1) and behind (-1) in the road's own direction. */
  private reach(road: number, side: number): number {
    return (road === this.player.road) === (side > 0) ? this.aheadM : this.behindM;
  }

  private pick(): number {
    // Trucks like company.
    if (this.heavyLast && this.random() < 0.35) {
      for (let tries = 0; tries < 6; tries++) {
        const k = this.draw();
        if (this.opts.kinds[k].heavy) return k;
      }
    }
    return this.draw();
  }

  private draw(): number {
    let t = this.random() * this.total;
    const { kinds } = this.opts;
    for (let k = 0; k < kinds.length; k++) {
      t -= kinds[k].share;
      if (t <= 0) return k;
    }
    return 0;
  }

  /** Put a vehicle on the road if there is room; its number, or -1. */
  private enter(road: number, x: number, lane: number, kind = this.pick()): number {
    const { kinds, roads } = this.opts;
    if (x < 5 || x > roads[road].length - 5) return NONE;
    let i = 0;
    while (i < this.most && this.role[i] !== HighwayRole.Free) i++;
    if (i === this.most) return NONE;
    const k = kinds[kind];
    if (k.heavy && lane > 1) lane = 1;
    while (lane > 0 && roads[road].laneEnd(x, lane) < 900) lane--;
    this.kind[i] = kind;
    this.road[i] = road;
    this.x[i] = x;
    this.mood[i] = 0.9 + this.random() * 0.22;
    this.headway[i] = (k.heavy ? 1.5 : 0.95) + this.random() * 0.8;
    this.polite[i] = this.random();
    this.look[i] = this.random();
    const lead = this.neighbor(road, x, lane, 1);
    const tail = this.neighbor(road, x, lane, -1);
    let v = this.wanted(i);
    if (lead !== NONE) {
      const gap = this.lengthTo(i, lead);
      if (gap < 12 + v * 0.8) return NONE;
      if (gap < 150) v = Math.min(v, this.v[lead] + 1);
    }
    if (tail !== NONE) {
      const gap = this.lengthTo(tail, i);
      if (gap < 12 + this.v[tail] * 0.9 + Math.max(0, this.v[tail] - v) * 6) return NONE;
    }
    this.v[i] = Math.max(1, v);
    this.a[i] = this.horn[i] = this.shift[i] = this.wished[i] = this.rest[i] = this.stuck[i] = this.quiet[i] = this.dodge[i] = 0;
    this.lane[i] = this.to[i] = lane;
    this.wish[i] = this.signal[i] = this.brake[i] = this.high[i] = 0;
    this.leaves[i] = NONE;
    this.role[i] = HighwayRole.Driving;
    this.mask[i] = 1 << (lane + 1);
    this.y[i] = this.laneY(road, x, lane);
    this.generation[i]++;
    this.heavyLast = k.heavy;
    this.count++;
    return i;
  }

  private neighbor(road: number, x: number, lane: number, side: number): number {
    let best = NONE;
    let near = Infinity;
    const list = this.order[road];
    for (let n = 0; n < this.ordered[road]; n++) {
      const j = list[n];
      if (!(this.mask[j] & (1 << (lane + 1)))) continue;
      const d = (this.x[j] - x) * side;
      if (d >= 0 && d < near) { near = d; best = j; }
    }
    return best;
  }

  private comeAndGo(dt: number): void {
    const { roads } = this.opts;
    for (let i = 0; i < this.most; i++) {
      if (this.role[i] === HighwayRole.Free) continue;
      const r = this.road[i];
      const d = this.x[i] - this.playerOn(r);
      const waits = this.lane[i] < 0 && this.leaves[i] !== NONE && this.v[i] < 0.5 && Math.abs(d) > 700;
      if (this.x[i] > roads[r].length - 4 && this.lane[i] >= 0) this.opts.onEnd?.(i);
      if (d > this.reach(r, 1) + 60 || d < -this.reach(r, -1) - 60 || this.x[i] > roads[r].length - 4 || waits) {
        this.role[i] = HighwayRole.Free;
        this.count--;
      }
    }
    for (let r = 0; r < roads.length; r++) {
      this.nextIn[r] -= dt;
      if (roads[r].open) this.fromStart(r, dt);
      const at = this.playerOn(r);
      const mine = r === this.player.road;
      this.spots(r, at);
      this.fromRamps(r, at, dt);
      if (this.nextIn[r] > 0) continue;
      this.nextIn[r] = 0.25 + this.random() * 0.5;
      const span = (roads[r].open ? Math.max(0, Math.min(roads[r].length, at + this.reach(r, 1)) - Math.max(0, at - this.reach(r, -1))) : this.reach(r, 1) + this.reach(r, -1)) / 1000;
      if (this.ordered[r] >= roads[r].density(at) * span) continue;
      // Who is faster than the player comes from behind, who is slower is caught up with.
      const kind = this.pick();
      const back = mine ? this.random() < 0.5 + (Math.min(this.opts.kinds[kind].top, roads[r].limit(at)) - this.player.speed) * 0.12 : true;
      const x = back ? at - this.reach(r, -1) : at + this.reach(r, 1);
      if (x < 5 || x > roads[r].length - 5) continue;
      const lanes = roads[r].lanes(x);
      const lane = Math.min(lanes - 1, Math.floor(this.random() * this.random() * lanes * 1.3));
      this.enter(r, x, lane, kind);
    }
  }

  /** Out of the town at the road's start, as many as the road is used by there. */
  private fromStart(road: number, dt: number): void {
    const r = this.opts.roads[road], at = this.playerOn(road);
    if (at - this.reach(road, -1) > 0 || at + this.reach(road, 1) < 0) return;
    this.startIn[road] -= dt;
    if (this.startIn[road] > 0) return;
    // Vehicles a second: so many a meter, at the speed they go.
    const often = (r.density(6) / 1000) * r.limit(6);
    this.startIn[road] = (0.4 + this.random() * 1.2) / Math.max(1e-3, often);
    this.enter(road, 6, Math.floor(this.random() * r.lanes(6)));
  }

  /**
   * Somebody who comes from elsewhere, such as a town's own traffic: at `x` in `lane`, going `speed`. Their number, or
   * -1 where there is no room for them yet.
   */
  admit(road: number, x: number, lane: number, speed: number, kind?: number): number {
    if (!this.opts.roads[road] || !Number.isFinite(x + lane + speed) || (kind !== undefined && !this.opts.kinds[kind])) throw new RangeError('HighwayTraffic: no such road, place or kind');
    this.sort();
    const i = this.enter(road, x, Math.max(0, Math.min(this.opts.roads[road].lanes(x) - 1, Math.round(lane))), kind);
    if (i !== NONE) this.v[i] = Math.max(0, speed);
    return i;
  }

  /** Somebody broken down, somebody watching: their places belong to the road, not to chance. */
  private spots(road: number, at: number): void {
    const r = this.opts.roads[road];
    const cell = Math.floor((at + this.reach(road, 1) - 40) / 6000);
    if (cell === this.spotCell[road]) return;
    this.spotCell[road] = cell;
    const h = Math.abs(Math.sin((cell + 1) * 127.1 + road * 311.7 + (this.opts.seed ?? 1) * 74.7) * 43758.5453) % 1;
    const x = cell * 6000 + 3000 + h * 2000;
    if (x < at + 900 || x > r.length - 500 || h > 0.75) return;
    for (const q of r.ramps) if (Math.abs(x - q.x - q.length / 2) < q.length + 500) return;
    const patrol = h < 0.3;
    let kind = patrol ? this.opts.kinds.findIndex((k) => k.share === 0) : -1;
    if (kind < 0) kind = Math.floor(h * 97) % this.opts.kinds.length;
    let i = 0;
    while (i < this.most && this.role[i] !== HighwayRole.Free) i++;
    if (i === this.most) return;
    this.waiting[road] = { x, kind, patrol };
  }

  /** A place found by {@link spots}, taken once it comes to the edge of the traffic's reach. */
  private readonly waiting: ({ x: number; kind: number; patrol: boolean } | null)[] = [];

  private settleSpots(): void {
    for (let r = 0; r < this.opts.roads.length; r++) {
      const w = this.waiting[r];
      if (!w) continue;
      const d = w.x - this.playerOn(r);
      if (d < 600) { this.waiting[r] = null; continue; }
      if (d > this.reach(r, 1)) continue;
      let i = 0;
      while (i < this.most && this.role[i] !== HighwayRole.Free) i++;
      if (i === this.most) continue;
      this.waiting[r] = null;
      const road = this.opts.roads[r];
      this.kind[i] = w.kind;
      this.road[i] = r;
      this.x[i] = w.x;
      this.v[i] = this.a[i] = this.horn[i] = this.shift[i] = 0;
      this.lane[i] = this.to[i] = -1;
      this.signal[i] = this.wish[i] = this.high[i] = this.brake[i] = 0;
      this.leaves[i] = NONE;
      this.look[i] = (w.x * 0.137) % 1;
      this.generation[i]++;
      this.role[i] = w.patrol ? HighwayRole.Patrol : HighwayRole.Broken;
      this.mask[i] = w.patrol ? 0 : 1;
      const edge = (road.width(w.x) / 2) * road.laneWidth;
      this.y[i] = w.patrol ? -edge - 1.75 : edge + 1.75;
      this.count++;
    }
  }

  private fromRamps(road: number, at: number, dt: number): void {
    const { ramps } = this.opts.roads[road];
    const clock = this.rampClock[road];
    for (let q = 0; q < ramps.length; q++) {
      if (ramps[q].kind !== 'on') continue;
      const d = Math.abs(ramps[q].x - at);
      // Its far end must be out of sight.
      if (d < 750 || d > Math.min(this.aheadM, this.behindM)) continue;
      clock[q] -= dt;
      if (clock[q] > 0) continue;
      clock[q] = 5 + this.random() * 16;
      const i = this.enter(road, ramps[q].x + 12, -1);
      if (i !== NONE) this.v[i] = Math.min(this.v[i], 12);
    }
  }

  // ---------------------------------------------------------------- driving

  /** The speed it would like here, m/s. */
  private wanted(i: number): number {
    const r = this.opts.roads[this.road[i]];
    const k = this.opts.kinds[this.kind[i]];
    const x = this.x[i];
    let v = Math.min(k.top * (0.94 + 0.1 * (this.mood[i] - 0.9) * 4.5), r.limit(x) * (k.heavy ? Math.min(1, this.mood[i]) : this.mood[i] + 0.03));
    v *= 1 - 0.1 * this.wet;
    const slow = r.slow(x);
    if (slow < v) v = slow * this.mood[i];
    if (this.lane[i] < 0) {
      if (this.leaves[i] !== NONE) v = Math.min(v, 17);
      else {
        for (const q of r.ramps) if (q.kind === 'on' && x >= q.x && x < q.x + q.length) v = Math.min(v, 13 + ((x - q.x) / q.length) * 20);
      }
    }
    return Math.max(2, v);
  }

  private accelTo(i: number, lead: number): number {
    const k = this.opts.kinds[this.kind[i]];
    const v = this.v[i];
    const gap = this.lengthTo(i, lead);
    const t = this.headway[i] * (1 + 0.25 * this.wet);
    return followAccel(v, k.accel, 2, t, k.heavy ? 3.5 : 2.4, gap, this.v[lead]);
  }

  /** What it would do with `lead` in front (or nobody), with its engine and the hill. */
  private wants(i: number, lead: number, wanted: number): number {
    const k = this.opts.kinds[this.kind[i]];
    const v = this.v[i];
    const u = v / wanted;
    let a = u <= 1 ? k.accel * (1 - u * u * u * u) : Math.max(-1.8, -2.4 * (u - 1) * 4);
    const r = this.opts.roads[this.road[i]];
    const pull = k.power / Math.max(v, 4) - G * r.grade(this.x[i]) - 0.055 - (k.heavy ? 0.00011 : 0.00025) * v * v;
    if (pull < a) a = pull;
    if (lead !== NONE) {
      const f = this.accelTo(i, lead);
      if (f < a) a = f;
    }
    return a;
  }

  private sort(): void {
    const { roads } = this.opts;
    this.ordered.fill(0);
    // The order of the last step is nearly right: carry it over, then sort by insertion.
    for (let r = 0; r < roads.length; r++) this.ordered[r] = 0;
    for (let i = 0; i <= this.most; i++) {
      if (i !== this.me && this.role[i] === HighwayRole.Free) continue;
      const r = i === this.me ? this.player.road : this.road[i];
      const list = this.order[r];
      let n = this.ordered[r]++;
      const x = this.x[i];
      while (n > 0 && this.x[list[n - 1]] > x) { list[n] = list[n - 1]; n--; }
      list[n] = i;
    }
  }

  private neighbors(): void {
    const { last, aheadOf, behindOf, mask } = this;
    for (let r = 0; r < this.order.length; r++) {
      const list = this.order[r];
      const n = this.ordered[r];
      last.fill(NONE);
      for (let q = n - 1; q >= 0; q--) {
        const i = list[q];
        for (let k = 0; k < LANES; k++) {
          aheadOf[i * LANES + k] = last[k];
          if (mask[i] & (1 << k)) last[k] = i;
        }
      }
      last.fill(NONE);
      for (let q = 0; q < n; q++) {
        const i = list[q];
        for (let k = 0; k < LANES; k++) {
          behindOf[i * LANES + k] = last[k];
          if (mask[i] & (1 << k)) last[k] = i;
        }
      }
    }
  }

  private seePlayer(): void {
    const p = this.player;
    const { me } = this;
    this.x[me] = p.x;
    this.v[me] = p.speed;
    this.y[me] = p.y;
    this.road[me] = p.road;
    let m = 0;
    const r = this.opts.roads[p.road];
    const lanes = r.lanes(p.x);
    for (let l = -1; l < lanes; l++) {
      if (Math.abs(this.laneY(p.road, p.x, l) - p.y) < p.width / 2 + 1.35) m |= 1 << (l + 1);
    }
    this.mask[me] = m;
  }

  /** Nearest vehicle in front, over all lanes it is in. */
  private leader(i: number): number {
    let best = NONE;
    let near = Infinity;
    const m = this.mask[i];
    for (let k = 0; k < LANES; k++) {
      if (!(m & (1 << k))) continue;
      const j = this.aheadOf[i * LANES + k];
      if (j !== NONE) {
        const g = this.lengthTo(i, j);
        if (g < near) { near = g; best = j; }
      }
    }
    return best;
  }

  /** Is lane `to` free beside it, and can the one behind there live with it? */
  private fits(i: number, to: number, hard: number): boolean {
    const j = this.aheadOf[i * LANES + to + 1];
    const f = this.behindOf[i * LANES + to + 1];
    const v = this.v[i];
    if (j !== NONE) {
      const gap = this.lengthTo(i, j);
      if (gap < 2.5 + v * 0.25 || this.accelTo(i, j) < -hard) return false;
    }
    if (f !== NONE) {
      const gap = this.lengthTo(f, i);
      const vf = this.v[f];
      if (gap < 2.5 + vf * 0.25) return false;
      if (f === this.me) {
        // Nobody cuts in on the player.
        if (gap < 9 + vf * 0.7 + Math.max(0, vf - v) * 4.5) return false;
      } else if (this.accelTo(f, i) < -hard) return false;
    }
    return true;
  }

  /** The lane it must be in soon: 1 to the left, -1 to the right, 0: none. */
  private must(i: number): number {
    const r = this.opts.roads[this.road[i]];
    const l = this.lane[i];
    const x = this.x[i];
    if (this.role[i] === HighwayRole.Hurt) return l > -1 ? -1 : 0;
    const q = this.leaves[i];
    if (l < 0) return q === NONE && x > this.mergeFrom(i) ? 1 : 0;
    if (q !== NONE) {
      const d = r.ramps[q].x - x;
      if (d < -30) this.leaves[i] = NONE;
      else if (l > 0) return d < 900 + 500 * l ? -1 : 0;
      else return d < 60 ? -1 : 0;
    }
    return r.laneEnd(x, l) < 300 + this.v[i] * 24 ? -1 : 0;
  }

  /** From where on it may come in from the ramp. */
  private mergeFrom(i: number): number {
    const x = this.x[i];
    for (const q of this.opts.roads[this.road[i]].ramps) {
      if (q.kind === 'on' && x >= q.x - 5 && x < q.x + q.length + 400) return q.x + q.length * 0.72;
    }
    return -Infinity;
  }

  /** The end of what it is on: a lane that stops, a ramp's far end, the end of a merge. */
  private wall(i: number): number {
    const r = this.opts.roads[this.road[i]];
    const x = this.x[i];
    // Once it is on its way over, the lane it goes to counts.
    if (this.lane[i] >= 0) return this.role[i] === HighwayRole.Driving ? r.laneEnd(x, this.to[i]) : Infinity;
    if (this.role[i] === HighwayRole.Hurt) return this.wished[i] - x;
    for (const q of r.ramps) {
      if (q.kind === 'off' && x >= q.x - 60 && x <= q.x + q.length) return q.x + q.length - 6 - x;
      if (q.kind === 'on' && x >= q.x - 5 && x < q.x + q.length + 400) return q.x + q.length + 330 - x;
    }
    return Infinity;
  }

  private decide(i: number, dt: number): boolean {
    const l = this.lane[i];
    const r = this.opts.roads[this.road[i]];
    const lanes = r.lanes(this.x[i]);
    const must = this.must(i);
    let want = 0;
    let hard = 2;
    if (must) {
      want = must;
      hard = 3.5;
    } else if (l >= 0 && this.rest[i] <= 0) {
      const k = this.opts.kinds[this.kind[i]];
      const wanted = this.wanted(i);
      const here = this.wants(i, this.leader(i), wanted);
      let best = 0.18;
      for (let d = -1; d <= 1; d += 2) {
        const t = l + d;
        // d -1: toward the right lane (0), +1: to the left.
        if (t < 0 || t >= lanes || (k.heavy && t > 1)) continue;
        if (r.laneEnd(this.x[i], t) < 900) continue;
        const j = this.aheadOf[i * LANES + t + 1];
        let there = this.wants(i, j, wanted);
        // Don't go right to stand behind a truck in ten seconds' time.
        if (d < 0 && j !== NONE && this.v[j] < wanted - 1.5 && this.lengthTo(i, j) < 60 + (wanted - this.v[j]) * 22) there -= 0.6;
        let gain = there - here + (d < 0 ? 0.3 : -0.12);
        const f = this.behindOf[i * LANES + t + 1];
        if (f !== NONE && f !== this.me) gain += this.polite[i] * 0.4 * Math.min(0, this.accelTo(f, i));
        // Give the one on the shoulder a lane.
        if (d > 0 && l === 0 && this.shoulderAhead(i)) gain += 1.2;
        if (d < 0 && t === 0 && this.shoulderAhead(i)) gain -= 1.2;
        if (gain > best) { best = gain; want = d; }
      }
    }
    if (want !== this.wish[i]) {
      this.wish[i] = want;
      if (this.role[i] !== HighwayRole.Hurt) this.wished[i] = 0;
      this.signal[i] = -want;
      return false;
    }
    if (!want) return false;
    if (this.role[i] !== HighwayRole.Hurt) this.wished[i] += dt;
    else return this.fits(i, l + want, 4) && this.start(i, l + want);
    // The longer it has waited where it must, the smaller the gap it takes.
    if (this.wished[i] < 1.1) return false;
    if (must) hard = Math.min(4.5, hard + this.wished[i] * 0.1);
    return this.fits(i, l + want, hard) && this.start(i, l + want);
  }

  private start(i: number, to: number): boolean {
    this.to[i] = to;
    this.shift[i] = 0;
    this.mask[i] = (1 << (this.lane[i] + 1)) | (1 << (to + 1));
    return true;
  }

  private shoulderAhead(i: number): boolean {
    const j = this.aheadOf[i * LANES];
    if (j === NONE) return false;
    const d = this.x[j] - this.x[i];
    return d > 0 && d < 350 && this.v[j] < 4 && this.leaves[j] === NONE && Math.abs(this.y[j]) < 30;
  }

  /** Slow for whoever signals to come in ahead. */
  private makeRoom(i: number, to: number, cap: number): void {
    const f = this.behindOf[i * LANES + to + 1];
    if (f === NONE || f === this.me || this.role[f] !== HighwayRole.Driving) return;
    const gap = this.lengthTo(f, i);
    if (gap > 90) return;
    const a = Math.max(-cap, this.accelTo(f, i));
    if (a < this.a[f]) this.a[f] = a;
  }

  step(): void {
    const dt = HIGHWAY_STEP;
    const { me, most } = this;
    this.steps++;
    const time = this.steps * dt;
    this.seePlayer();
    this.comeAndGo(dt);
    this.settleSpots();
    this.sort();
    this.neighbors();

    for (let i = 0; i < most; i++) {
      const role = this.role[i];
      if (role === HighwayRole.Free) continue;
      if (role === HighwayRole.Broken || role === HighwayRole.Patrol) continue;
      const lead = this.leader(i);
      const wanted = this.wanted(i);
      let a = this.wants(i, lead, wanted);
      const wall = this.wall(i) - this.halfOf(i);
      if (wall < 700) {
        const k = this.opts.kinds[this.kind[i]];
        a = Math.min(a, followAccel(this.v[i], k.accel, 2, 0.6, 1.5, wall, 0));
      }
      // Who has to come in looks for its place beside the ones there.
      if (this.wish[i] && this.lane[i] === this.to[i]) {
        const j = this.aheadOf[i * LANES + this.lane[i] + this.wish[i] + 1];
        if (j !== NONE && this.must(i)) a = Math.min(a, Math.max(-1.4, this.accelTo(i, j)));
      }
      this.a[i] = a;
      if (lead === me) this.behindPlayer(i, a, wanted, dt);
      else this.stuck[i] = 0;
    }
    for (let i = 0; i < most; i++) {
      if (this.role[i] !== HighwayRole.Driving || !this.wish[i] || this.lane[i] !== this.to[i] || this.wished[i] < 0.6) continue;
      const must = this.must(i) !== 0;
      if (must) this.makeRoom(i, this.lane[i] + this.wish[i], 1.8);
      else if (this.polite[i] > 0.4) this.makeRoom(i, this.lane[i] + this.wish[i], 0.6);
    }
    if (this.player.signal) {
      for (let k = 1; k < LANES; k++) {
        if (!(this.mask[me] & (1 << k))) continue;
        const to = k - 1 - Math.sign(this.player.signal);
        if (to >= 0 && to < LANES - 1 && !(this.mask[me] & (1 << (to + 1)))) this.makeRoom(me, to, 2.2);
      }
    }

    // One change of lane begins per road and step, or two could take the same gap at once.
    for (let r = 0; r < this.order.length; r++) {
      const list = this.order[r];
      const n = this.ordered[r];
      for (let q = 0; q < n; q++) {
        const i = list[(q + this.steps) % n];
        if (i === me || (this.role[i] !== HighwayRole.Driving && this.role[i] !== HighwayRole.Hurt)) continue;
        if (this.lane[i] !== this.to[i] || (i + this.steps) % 6 !== 0) continue;
        if (this.decide(i, dt * 6)) break;
      }
    }

    for (let i = 0; i < most; i++) {
      const role = this.role[i];
      if (role !== HighwayRole.Driving && role !== HighwayRole.Hurt) continue;
      this.move(i, dt, time);
    }
  }

  private behindPlayer(i: number, a: number, wanted: number, dt: number): void {
    this.stuck[i] = this.player.speed < wanted * 0.65 && this.lengthTo(i, this.me) < 45 ? this.stuck[i] + dt : 0;
    if (ranOut(this.quiet, i, dt) && (a < -4.5 || this.stuck[i] > 5)) {
      this.horn[i] = a < -4.5 ? 0.9 : 0.35;
      this.quiet[i] = 9 + this.random() * 14;
    }
  }

  private move(i: number, dt: number, time: number): void {
    const k = this.opts.kinds[this.kind[i]];
    const r = this.opts.roads[this.road[i]];
    const a = Math.max(-8, Math.min(k.accel, this.a[i]));
    const v0 = this.v[i];
    let v = v0 + a * dt;
    if (v < 0.02) v = 0;
    const lead = this.leader(i);
    if (lead !== NONE && this.lengthTo(i, lead) < 0.6) v = Math.min(v, Math.max(0, this.v[lead]));
    this.v[i] = v;
    this.x[i] += (v0 + v) * 0.5 * dt;
    this.a[i] = a;
    this.brake[i] = a < -0.75 || (this.brake[i] && a < -0.3) || v < 0.3 ? 1 : 0;
    if (this.horn[i] > 0) this.horn[i] -= dt;
    if (this.rest[i] > 0) this.rest[i] -= dt;

    const from = this.lane[i];
    const to = this.to[i];
    const x = this.x[i];
    let y = this.laneY(this.road[i], x, from);
    if (from !== to) {
      const s = (this.shift[i] += (dt / (k.heavy ? 6.5 : 4.2)) * Math.min(1, 0.12 + v / 7));
      const y2 = this.laneY(this.road[i], x, to);
      if (s >= 1) {
        this.lane[i] = to;
        this.mask[i] = 1 << (to + 1);
        this.wish[i] = this.signal[i] = 0;
        this.rest[i] = 4 + this.random() * 5;
        y = y2;
      } else y += (y2 - y) * smooth(s);
    }
    // The player comes too close beside it: it gives way within its lane.
    let aside = 0;
    if (this.road[i] === this.player.road && Math.abs(x - this.player.x) < (k.length + this.player.length) / 2 + 6) {
      const d = y - this.player.y;
      const close = (k.width + this.player.width) / 2 + 0.75 - Math.abs(d);
      if (close > 0) aside = Math.sign(d) * Math.min(0.75, close);
    }
    this.dodge[i] += (aside - this.dodge[i]) * Math.min(1, dt * 3);
    this.y[i] = y + this.dodge[i];

    // Who leaves at the next exit makes up its mind a mile ahead.
    if (this.role[i] === HighwayRole.Driving && this.leaves[i] === NONE && to >= 0 && (i + this.steps) % 20 === 0) {
      for (let q = 0; q < r.ramps.length; q++) {
        const d = r.ramps[q].x - x;
        if (r.ramps[q].kind === 'off' && d > 1000 && d < 1000 + v + 0.1 && this.look[i] * 7.3 % 1 < 0.12) this.leaves[i] = q;
      }
    }
    // High beams where nobody is dazzled.
    if ((i + this.steps) % 10 === 0) {
      const clear = (lead === NONE || this.lengthTo(i, lead) > 220) && this.polite[i] < 0.75 && v > 18;
      this.high[i] = clear && !this.oncoming(this.road[i], x, 550) ? 1 : 0;
    }
    if (this.stuck[i] > 9 && Math.floor(time * 5) % 25 < 4) this.high[i] = (Math.floor(time * 5) % 2) as 0 | 1;
  }

  private oncoming(road: number, x: number, within: number): boolean {
    const { roads } = this.opts;
    for (let r = 0; r < roads.length; r++) {
      if (r === road) continue;
      const there = roads[r].length - x;
      const list = this.order[r];
      let lo = 0;
      let hi = this.ordered[r];
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (this.x[list[mid]] < there - within) lo = mid + 1;
        else hi = mid;
      }
      if (lo < this.ordered[r] && this.x[list[lo]] < there + 40) return true;
    }
    return false;
  }

  /** Let time pass, in whole steps; {@link drawnX} knows about the rest. Returns how many steps that was. */
  update(dt: number): number {
    this.clock += Math.min(0.25, dt);
    let n = 0;
    while (this.clock >= HIGHWAY_STEP) {
      this.clock -= HIGHWAY_STEP;
      this.step();
      n++;
    }
    return n;
  }

  /** Where it is between two steps, for the picture. */
  drawnX(i: number): number {
    return this.x[i] + this.v[i] * this.clock;
  }

  /** The vehicle in front of the player in its lane (or lanes), or -1; {@link gapTo} says how far. */
  playerLead(): number {
    return this.leader(this.me);
  }

  /** Bumper to bumper from the player to a vehicle ahead of it, m. */
  gapTo(i: number): number {
    return this.drawnX(i) - this.player.x - this.halfOf(i) - this.player.length / 2;
  }

  /** The vehicle whose outline the player's touches, or -1. */
  touching(): number {
    const p = this.player;
    for (let i = 0; i < this.most; i++) {
      if (this.role[i] === HighwayRole.Free || this.road[i] !== p.road) continue;
      const k = this.opts.kinds[this.kind[i]];
      if (Math.abs(this.drawnX(i) - p.x) < (k.length + p.length) / 2 && Math.abs(this.y[i] - p.y) < (k.width + p.width) / 2) return i;
    }
    return NONE;
  }

  /** It was hit: a change of speed, then it pulls over with its hazards on. */
  hit(i: number, change: number): void {
    this.v[i] = Math.max(0, this.v[i] + change);
    if (this.role[i] !== HighwayRole.Driving) return;
    this.role[i] = HighwayRole.Hurt;
    this.leaves[i] = NONE;
    this.wished[i] = this.x[i] + 60 + (this.v[i] * this.v[i]) / 3;
    this.signal[i] = 0;
    this.horn[i] = 1.2;
  }

  /** Vehicles whose outlines overlap, for tests: none, ever. */
  overlaps(): number {
    let n = 0;
    for (let r = 0; r < this.order.length; r++) {
      const list = this.order[r];
      for (let q = 0; q < this.ordered[r]; q++) {
        const i = list[q];
        if (i === this.me) continue;
        const ki = this.opts.kinds[this.kind[i]];
        for (let w = q + 1; w < this.ordered[r]; w++) {
          const j = list[w];
          if (j === this.me) continue;
          const d = this.x[j] - this.x[i];
          if (d > 20) break;
          const kj = this.opts.kinds[this.kind[j]];
          if (d < (ki.length + kj.length) / 2 && Math.abs(this.y[i] - this.y[j]) < (ki.width + kj.width) / 2) n++;
        }
      }
    }
    return n;
  }
}

/** Counts a clock down; true once it has run out. */
function ranOut(clock: Float32Array, i: number, dt: number): boolean {
  if (clock[i] > 0) clock[i] -= dt;
  return clock[i] <= 0;
}
