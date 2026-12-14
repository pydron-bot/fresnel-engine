/**
 * A wall breach's rubble — 1:1 ports of Original Curbside's `render/rubblePlan.ts` (each chunk's start, size and
 * throw, seeded by the breach; the slots' lifetimes; the fixed-step clock), `render/destructionStyle.ts` (the
 * styles' budgets) and `render/rubbleBatch.ts` (the broken-lump geometry, the instance writer with its crumble),
 * and Fresnel's own stand-in for `render/rubblePhysics.ts`.
 *
 * The original throws its chunks in a lazily loaded Rapier world (boxes, a ground slab, the nearby buildings as
 * static boxes, and kinematic proxies of the cars nearby, one-way: rubble never pushes a car). Fresnel has no Rapier
 * (a 2 MB wasm download a phone would pay at a breach or behind the title), so `RubbleWorld` here is a small
 * allocation-free solver with the same interface and the same one-way coupling: oriented boxes under gravity
 * (`GRAVITY` 14), landing on their lowest corner with a little bounce and Coulomb friction, rolling as they slide,
 * bumping each other (bounding spheres), stopped by the building boxes, pushed by the cars' body circles (capped at
 * the original's 12 m/s sideways and 6 m/s up), and put to sleep once still. It does not stack chunks the way
 * Rapier's contact solver does: a pile is lower and wider.
 */
import * as THREE from 'three/webgpu';
import type { GroundRect } from '../world/knockables';

// ---- Styles (original render/destructionStyle.ts) ----

export type DestructionStyle = 'off' | 'low' | 'phone' | 'desktop';
export type DestructionMode = 'off' | 'auto' | 'low' | 'phone' | 'desktop';
export const DESTRUCTION_MODES: readonly DestructionMode[] = ['off', 'auto', 'low', 'phone', 'desktop'];

/**
 * Mode × tier → style. The original's 'auto' is desktop on its 'high' and 'medium' tiers and scar-only on 'low';
 * Fresnel's tiers add 'phone' (the mobile budget), which gets the original's phone style (a few big chunks that
 * sink away, no rubble shadows, 16 flat scars); 'low' stays scar-only, 'medium' and up desktop.
 */
export function resolveStyle(mode: DestructionMode, tier: string): DestructionStyle {
  if (mode === 'off') return 'off';
  if (mode !== 'auto') return mode;
  return tier === 'low' ? 'low' : tier === 'phone' ? 'phone' : 'desktop';
}

/** Styles that throw bodies. */
export const needsPhysics = (s: DestructionStyle): s is 'phone' | 'desktop' => s === 'phone' || s === 'desktop';

/** `?destruction=<mode>` for this session only; a bare `?destruction` means 'auto'; an unknown value is ignored. */
export function destructionFromUrl(search: string): DestructionMode | null {
  const q = new URLSearchParams(search);
  if (!q.has('destruction')) return null;
  const v = q.get('destruction') ?? '';
  if (v === '') return 'auto';
  return DESTRUCTION_MODES.includes(v as DestructionMode) ? (v as DestructionMode) : null;
}

export interface DustBudget {
  puffs: number;
  size0: number;
  size1: number;
  lifeMin: number;
  lifeMax: number;
  speedMin: number;
  speedMax: number;
  ring: number;
  haze: number;
}

export interface StyleBudget {
  chunksBase: number;
  chunksPerStrength: number;
  halfMin: number;
  halfMax: number;
  skewSmall: boolean;
  slabShare: number;
  shardShare: number;
  coreShare: number;
  scorchShare: number;
  chipsBase: number;
  chipsPerStrength: number;
  chipMin: number;
  chipMax: number;
  maxLive: number;
  life: number;
  sink: number;
  sleepAfter: number;
  proxies: number;
  shadows: boolean;
  dust: DustBudget;
  richScar: boolean;
  scarCap: number;
}

export const STYLE: Readonly<Record<'low' | 'phone' | 'desktop', StyleBudget>> = {
  desktop: {
    chunksBase: 14, chunksPerStrength: 26, halfMin: 0.06, halfMax: 0.2, skewSmall: true, slabShare: 0.3, shardShare: 0.2,
    coreShare: 0.45, scorchShare: 0.06, chipsBase: 0, chipsPerStrength: 0, chipMin: 0.15, chipMax: 0.35,
    maxLive: 200, life: 120, sink: 0, sleepAfter: 10, proxies: 6, shadows: true,
    dust: { puffs: 26, size0: 1.2, size1: 3.8, lifeMin: 2.5, lifeMax: 4.5, speedMin: 1, speedMax: 3, ring: 8, haze: 5 },
    richScar: true, scarCap: 32,
  },
  phone: {
    chunksBase: 3, chunksPerStrength: 4, halfMin: 0.2, halfMax: 0.42, skewSmall: false, slabShare: 0.25, shardShare: 0.25,
    coreShare: 0.5, scorchShare: 0.15, chipsBase: 4, chipsPerStrength: 0, chipMin: 0.12, chipMax: 0.25,
    maxLive: 36, life: 7, sink: 0.6, sleepAfter: 10, proxies: 3, shadows: false,
    dust: { puffs: 7, size0: 0.8, size1: 2.2, lifeMin: 1, lifeMax: 1.6, speedMin: 0.8, speedMax: 2, ring: 0, haze: 0 },
    richScar: false, scarCap: 16,
  },
  low: {
    chunksBase: 0, chunksPerStrength: 0, halfMin: 0, halfMax: 0, skewSmall: false, slabShare: 0, shardShare: 0,
    coreShare: 0, scorchShare: 0, chipsBase: 4, chipsPerStrength: 6, chipMin: 0.15, chipMax: 0.35,
    maxLive: 0, life: 0, sink: 0, sleepAfter: 0, proxies: 0, shadows: false,
    dust: { puffs: 5, size0: 0.8, size1: 2, lifeMin: 1, lifeMax: 1.5, speedMin: 0.8, speedMax: 2, ring: 0, haze: 0 },
    richScar: false, scarCap: 16,
  },
};

/** Mesh and physics slots: desktop's live cap plus room for evicted chunks still sinking. */
export const RUBBLE_CAPACITY = 256;

/** Chunks a breach of `strength` (0..1) throws in `style`. */
export function chunkCount(b: StyleBudget, strength: number): number {
  return b.chunksBase + Math.round(b.chunksPerStrength * strength);
}

/** Debris chips (no physics) a breach of `strength` throws in `style`. */
export function chipCount(b: StyleBudget, strength: number): number {
  return b.chipsBase + Math.round(b.chipsPerStrength * strength);
}

// ---- The plan (original render/rubblePlan.ts) ----

/** The original's seeded stream (`world/random.ts` mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The breach fields a layout needs. */
export interface BreachSite {
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  radius: number;
  strength: number;
  seed: number;
  /** Chunks start at least this far out of the face (past an awning under the crater), m. */
  clear?: number;
}

/** Share of a breach's chunks that slump to the foot of the wall; the rest fly, most of them not far. */
export const SLUMP_SHARE = 0.6;
export const TONE_WALL = 0;
export const TONE_CORE = 1;
export const TONE_SCORCHED = 2;
/** Most chunks one breach can plan (desktop's 40 plus headroom). */
export const MAX_PLANNED = 48;

/** A breach's chunks, struct-of-arrays and reused: start pose, half-extents, velocities, tone. */
export class ChunkPlan {
  count = 0;
  readonly px = new Float32Array(MAX_PLANNED);
  readonly py = new Float32Array(MAX_PLANNED);
  readonly pz = new Float32Array(MAX_PLANNED);
  readonly qx = new Float32Array(MAX_PLANNED);
  readonly qy = new Float32Array(MAX_PLANNED);
  readonly qz = new Float32Array(MAX_PLANNED);
  readonly qw = new Float32Array(MAX_PLANNED);
  readonly hx = new Float32Array(MAX_PLANNED);
  readonly hy = new Float32Array(MAX_PLANNED);
  readonly hz = new Float32Array(MAX_PLANNED);
  readonly vx = new Float32Array(MAX_PLANNED);
  readonly vy = new Float32Array(MAX_PLANNED);
  readonly vz = new Float32Array(MAX_PLANNED);
  readonly wx = new Float32Array(MAX_PLANNED);
  readonly wy = new Float32Array(MAX_PLANNED);
  readonly wz = new Float32Array(MAX_PLANNED);
  readonly shade = new Float32Array(MAX_PLANNED);
  readonly tone = new Uint8Array(MAX_PLANNED);
}

function rectDistance(r: GroundRect, x: number, z: number): number {
  const dx = x < r.minX ? r.minX - x : x > r.maxX ? x - r.maxX : 0;
  const dz = z < r.minZ ? r.minZ - z : z > r.maxZ ? z - r.maxZ : 0;
  return Math.sqrt(dx * dx + dz * dz);
}

/**
 * Lays out a breach's chunks for `style`: blocks, plates and shards on the crater disc, pushed out of the facade by
 * their half-diagonal and past `clear`, above the ground. Most slump to the foot of the wall; the rest fly outward
 * harder for a stronger blast, the heavy ones low. A chunk that would start within its half-diagonal of a
 * `blockers` rect is dropped. Seeded by the breach: no Math.random.
 */
export function planChunks(b: BreachSite, style: StyleBudget, out: ChunkPlan, blockers: readonly GroundRect[] = []): ChunkPlan {
  out.count = 0;
  const n = Math.min(MAX_PLANNED, chunkCount(style, b.strength));
  if (n <= 0) return out;
  const rand = mulberry32(Math.floor(b.seed * 4294967296));
  const r = b.radius;
  const s = b.strength;
  const clear = b.clear ?? 0;
  const tx = -b.nz;
  const tz = b.nx;
  for (let i = 0; i < n; i++) {
    const lo = style.halfMin;
    const span = style.halfMax - lo;
    let hx: number;
    let hy: number;
    let hz: number;
    if (style.skewSmall) {
      const sk = rand();
      const base = lo + span * sk * sk;
      hx = Math.min(style.halfMax, Math.max(lo, base * (0.7 + 0.6 * rand())));
      hy = Math.min(style.halfMax, Math.max(lo, base * (0.7 + 0.6 * rand())));
      hz = Math.min(style.halfMax, Math.max(lo, base * (0.7 + 0.6 * rand())));
    } else {
      hx = lo + span * rand();
      hy = lo + span * rand();
      hz = lo + span * rand();
    }
    const shape = rand();
    if (shape < style.slabShare) hy *= 0.4;
    else if (shape < style.slabShare + style.shardShare) {
      const long = Math.min(1.3 * style.halfMax, 1.5 * (hx > hz ? hx : hz));
      if (rand() < 0.5) {
        hx = long;
        hz *= 0.5;
      } else {
        hz = long;
        hx *= 0.5;
      }
      hy *= 0.55;
    }
    const diag = Math.sqrt(hx * hx + hy * hy + hz * hz);
    const slump = rand() < SLUMP_SHARE;
    const du = (rand() * 2 - 1) * 0.75 * r;
    const dy = slump ? -(0.2 + 0.6 * rand()) * 0.85 * r : (rand() * 2 - 1) * 0.6 * r;
    const push = clear + diag + 0.05 + rand() * 0.3;
    const x = b.x + tx * du + b.nx * push;
    const z = b.z + tz * du + b.nz * push;
    const y = Math.max(diag + 0.02, b.y + dy);
    const u1 = rand();
    const u2 = rand() * Math.PI * 2;
    const u3 = rand() * Math.PI * 2;
    const a = Math.sqrt(1 - u1);
    const c = Math.sqrt(u1);
    const heavy = diag > 0.3;
    const k = rand();
    const out_ = slump ? (0.5 + 0.5 * s) * (0.1 + 0.4 * k) : (1 + 7 * s) * (0.15 + 1.05 * k * k) * (heavy ? 0.6 : 1);
    const side = (rand() * 2 - 1) * (slump ? 0.4 : heavy ? 1.5 : 2.5);
    const up = slump ? 0.1 + 0.4 * rand() : heavy ? 0.5 + 1.5 * rand() : 1 + 3 * rand();
    const spin = slump ? 2 : 6;
    const wx = (rand() * 2 - 1) * spin;
    const wy = (rand() * 2 - 1) * spin;
    const wz = (rand() * 2 - 1) * spin;
    const tone = rand();
    const shade = 0.35 + 0.5 * rand();
    let blocked = false;
    for (let q = 0; q < blockers.length; q++) {
      if (rectDistance(blockers[q], x, z) < diag + 0.05) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    const j = out.count++;
    out.px[j] = x;
    out.py[j] = y;
    out.pz[j] = z;
    out.qx[j] = a * Math.sin(u2);
    out.qy[j] = a * Math.cos(u2);
    out.qz[j] = c * Math.sin(u3);
    out.qw[j] = c * Math.cos(u3);
    out.hx[j] = hx;
    out.hy[j] = hy;
    out.hz[j] = hz;
    out.vx[j] = b.nx * out_ + tx * side;
    out.vy[j] = up;
    out.vz[j] = b.nz * out_ + tz * side;
    out.wx[j] = wx;
    out.wy[j] = wy;
    out.wz[j] = wz;
    out.shade[j] = shade;
    const scorched = du * du + dy * dy < 0.16 * r * r || tone < style.scorchShare;
    out.tone[j] = scorched ? TONE_SCORCHED : tone < style.scorchShare + style.coreShare ? TONE_CORE : TONE_WALL;
  }
  return out;
}

export const FREE = 0;
export const LIVE = 1;
export const SINKING = 2;
/** An evicted chunk (or one with no sink time of its own) sinks this long, s. */
export const EVICT_SINK = 0.6;

export interface SlotBudget {
  maxLive: number;
  life: number;
  sink: number;
}

/**
 * Rubble slots (shared by the instance buffer and the physics world). A slot is FREE, LIVE (has a body) or SINKING
 * (body gone, pose frozen, the instance slides into the pavement). Ages run on the rubble clock. Nothing pops out of
 * existence on screen: evicted chunks sink, and a chunk past its life with no sink time (desktop) is only removed
 * once out of view.
 */
export class RubbleSlots {
  readonly state: Uint8Array;
  readonly born: Float64Array;
  readonly sinkAt: Float64Array;
  readonly life: Float64Array;
  readonly sinkTime: Float64Array;
  readonly sinkDur: Float64Array;
  /** 1 while the slot was in the last view (the presenter writes it). */
  readonly seen: Uint8Array;
  live = 0;
  sinking = 0;

  constructor(
    readonly capacity: number,
    private readonly onRemove: (slot: number) => void,
  ) {
    this.state = new Uint8Array(capacity);
    this.born = new Float64Array(capacity);
    this.sinkAt = new Float64Array(capacity);
    this.life = new Float64Array(capacity);
    this.sinkTime = new Float64Array(capacity);
    this.sinkDur = new Float64Array(capacity);
    this.seen = new Uint8Array(capacity);
  }

  /**
   * Claims up to `k` slots for a new breach's chunks (written to `out`; the count is returned), first evicting LIVE
   * chunks (the oldest off-screen, then the oldest) so live + k stays within `b.maxLive`. With no FREE slot left,
   * the most-sunk SINKING slot is reclaimed.
   */
  claim(k: number, b: SlotBudget, now: number, out: Int32Array): number {
    k = Math.min(k, b.maxLive, out.length);
    let evict = Math.min(this.live + k - b.maxLive, k);
    while (this.live > 0 && evict-- > 0) this.startSink(this.victim(), now, EVICT_SINK);
    let n = 0;
    while (n < k) {
      const i = this.freeSlot(now);
      if (i < 0) break;
      this.state[i] = LIVE;
      this.born[i] = now;
      this.life[i] = b.life;
      this.sinkTime[i] = b.sink;
      this.seen[i] = 1;
      this.live++;
      out[n++] = i;
    }
    return n;
  }

  release(i: number): void {
    if (this.state[i] !== LIVE) return;
    this.state[i] = FREE;
    this.live--;
  }

  sinkAll(now: number): void {
    for (let i = 0; i < this.capacity; i++) if (this.state[i] === LIVE) this.startSink(i, now, EVICT_SINK);
  }

  tick(now: number): void {
    for (let i = 0; i < this.capacity; i++) {
      const st = this.state[i];
      if (st === LIVE) {
        if (now - this.born[i] < this.life[i]) continue;
        if (this.sinkTime[i] > 0) this.startSink(i, now, this.sinkTime[i]);
        else if (!this.seen[i]) {
          this.onRemove(i);
          this.state[i] = FREE;
          this.live--;
        }
      } else if (st === SINKING && now - this.sinkAt[i] >= this.sinkDur[i]) {
        this.state[i] = FREE;
        this.sinking--;
      }
    }
  }

  sunk(i: number, now: number): number {
    if (this.state[i] !== SINKING) return 0;
    const t = (now - this.sinkAt[i]) / this.sinkDur[i];
    return t < 0 ? 0 : t > 1 ? 1 : t;
  }

  clear(): void {
    for (let i = 0; i < this.capacity; i++) {
      if (this.state[i] === LIVE) this.onRemove(i);
      this.state[i] = FREE;
    }
    this.live = 0;
    this.sinking = 0;
  }

  private startSink(i: number, now: number, dur: number): void {
    this.onRemove(i);
    this.state[i] = SINKING;
    this.sinkAt[i] = now;
    this.sinkDur[i] = dur > 0 ? dur : EVICT_SINK;
    this.live--;
    this.sinking++;
  }

  private victim(): number {
    let off = -1;
    let any = -1;
    for (let i = 0; i < this.capacity; i++) {
      if (this.state[i] !== LIVE) continue;
      if (any < 0 || this.born[i] < this.born[any]) any = i;
      if (!this.seen[i] && (off < 0 || this.born[i] < this.born[off])) off = i;
    }
    return off >= 0 ? off : any;
  }

  private freeSlot(now: number): number {
    let best = -1;
    let bestSunk = -1;
    for (let i = 0; i < this.capacity; i++) {
      const st = this.state[i];
      if (st === FREE) return i;
      if (st === SINKING) {
        const s = this.sunk(i, now);
        if (s > bestSunk) {
          best = i;
          bestSunk = s;
        }
      }
    }
    if (best >= 0) {
      this.state[best] = FREE;
      this.sinking--;
    }
    return best;
  }
}

/**
 * Rubble's fixed-step clock: sim-scaled seconds in, whole 1/60 steps out, at most `maxSteps` a frame (a stall's
 * backlog is dropped, not caught up).
 */
export class RubbleClock {
  private acc = 0;
  time = 0;

  constructor(
    readonly step = 1 / 60,
    readonly maxSteps = 2,
  ) {}

  advance(simDt: number): number {
    if (!(simDt > 0)) return 0;
    this.acc += simDt;
    let n = Math.floor(this.acc / this.step + 1e-6);
    if (n > this.maxSteps) {
      n = this.maxSteps;
      this.acc = 0;
    } else {
      this.acc -= n * this.step;
      if (this.acc < 0) this.acc = 0;
    }
    this.time += n * this.step;
    return n;
  }

  reset(): void {
    this.acc = 0;
  }
}

// ---- The physics (Fresnel's stand-in for the original's Rapier world) ----

/** Rubble gravity, m/s²: snappier than 9.81 seen from a 20–60 m camera (original `destruction.ts` GRAVITY). */
export const RUBBLE_GRAVITY = 14;
/** Chunk velocity caps while a car pushes them, m/s (original `rubblePhysics.ts`). */
export const RUBBLE_MAX_HORIZONTAL = 12;
export const RUBBLE_MAX_UP = 6;
/** Rapier's damping the original gave each chunk (linear, angular). */
const LIN_DAMP = 0.3;
const ANG_DAMP = 0.8;
const BOUNCE = 0.2;
const FRICTION = 0.7;
/** Below these a chunk on the ground is still; this long still and it sleeps, s. */
const SLEEP_V = 0.15;
const SLEEP_W = 0.4;
const SLEEP_AFTER = 0.5;
/** A car proxy's body reaches this high, m (the original's hood-line box). */
const PROXY_TOP = 1.2;
/** Car proxies the world holds. */
export const RUBBLE_PROXIES = 6;

/** A car as a rubble proxy: its body circles (`bodyOf`) along its heading. */
export interface RubbleProxyCar {
  x: number;
  y: number;
  z: number;
  heading: number;
  vx: number;
  vz: number;
  body?: { radius: number; offsets: readonly number[] };
}

export class RubbleWorld {
  /** x y z qx qy qz qw per slot. */
  readonly pose: Float32Array;
  readonly live: Uint8Array;
  readonly awakeFlag: Uint8Array;
  awake = 0;
  readonly failed = false;
  readonly error: string | null = null;
  statics = 0;
  proxiesOn = 0;
  /** A proxy moved this step (steps can't be skipped). */
  proxyMoved = false;
  readonly proxyStirred: Uint8Array;
  private readonly vel: Float32Array;
  private readonly ang: Float32Array;
  private readonly half: Float32Array;
  private readonly rad: Float32Array;
  private readonly still: Float32Array;
  /** Each awake chunk's position at the start of the substep, and whether it rested on something in it. */
  private readonly prev: Float32Array;
  private readonly onGround: Uint8Array;
  private readonly staticKeys = new Set<number>();
  private readonly staticBox: number[] = [];
  private readonly proxy: Array<RubbleProxyCar | null>;
  private readonly proxyX: Float64Array;
  private readonly proxyZ: Float64Array;

  constructor(readonly capacity: number, readonly proxies = RUBBLE_PROXIES, readonly gravity = RUBBLE_GRAVITY) {
    this.pose = new Float32Array(capacity * 7);
    this.live = new Uint8Array(capacity);
    this.awakeFlag = new Uint8Array(capacity);
    this.vel = new Float32Array(capacity * 3);
    this.ang = new Float32Array(capacity * 3);
    this.half = new Float32Array(capacity * 3);
    this.rad = new Float32Array(capacity);
    this.still = new Float32Array(capacity);
    this.prev = new Float32Array(capacity * 3);
    this.onGround = new Uint8Array(capacity);
    this.proxy = new Array<RubbleProxyCar | null>(proxies).fill(null);
    this.proxyX = new Float64Array(proxies);
    this.proxyZ = new Float64Array(proxies);
    this.proxyStirred = new Uint8Array(proxies);
  }

  spawnAt(slot: number, px: number, py: number, pz: number, qx: number, qy: number, qz: number, qw: number, hx: number, hy: number, hz: number, vx: number, vy: number, vz: number, wx: number, wy: number, wz: number): boolean {
    const p = slot * 7;
    this.pose[p] = px;
    this.pose[p + 1] = py;
    this.pose[p + 2] = pz;
    this.pose[p + 3] = qx;
    this.pose[p + 4] = qy;
    this.pose[p + 5] = qz;
    this.pose[p + 6] = qw;
    const k = slot * 3;
    this.half[k] = hx;
    this.half[k + 1] = hy;
    this.half[k + 2] = hz;
    this.vel[k] = vx;
    this.vel[k + 1] = vy;
    this.vel[k + 2] = vz;
    this.ang[k] = wx;
    this.ang[k + 1] = wy;
    this.ang[k + 2] = wz;
    // The bounding sphere chunks bump each other and the walls with: between the mean and the largest half-extent.
    this.rad[slot] = 0.5 * ((hx + hy + hz) / 3 + Math.max(hx, hy, hz));
    this.still[slot] = 0;
    if (!this.live[slot]) this.live[slot] = 1;
    if (!this.awakeFlag[slot]) {
      this.awakeFlag[slot] = 1;
      this.awake++;
    }
    return true;
  }

  remove(slot: number): void {
    if (!this.live[slot]) return;
    this.live[slot] = 0;
    if (this.awakeFlag[slot]) {
      this.awakeFlag[slot] = 0;
      this.awake--;
    }
  }

  /** A building's box for chunks to land against (once per building key). */
  addStaticBox(key: number, minX: number, minZ: number, maxX: number, maxZ: number, height: number): void {
    if (this.staticKeys.has(key)) return;
    this.staticKeys.add(key);
    this.staticBox.push(minX, minZ, maxX, maxZ, height);
    this.statics++;
  }

  sleepSlot(slot: number): void {
    if (!this.awakeFlag[slot]) return;
    this.awakeFlag[slot] = 0;
    this.awake--;
    const k = slot * 3;
    this.vel[k] = this.vel[k + 1] = this.vel[k + 2] = 0;
    this.ang[k] = this.ang[k + 1] = this.ang[k + 2] = 0;
  }

  /** Mirror `car` with proxy `i` (`teleport`: it jumped, don't sweep it). */
  setProxy(i: number, car: RubbleProxyCar, teleport: boolean): void {
    if (!this.proxy[i]) this.proxiesOn++;
    const moved = teleport || (car.x - this.proxyX[i]) ** 2 + (car.z - this.proxyZ[i]) ** 2 > 1e-4;
    this.proxy[i] = car;
    this.proxyX[i] = car.x;
    this.proxyZ[i] = car.z;
    if (moved) {
      this.proxyMoved = true;
      this.proxyStirred[i] = 1;
    }
  }

  parkProxy(i: number): void {
    if (!this.proxy[i]) return;
    this.proxy[i] = null;
    this.proxiesOn--;
  }

  /** Any proxy that moved since the owner cleared `proxyStirred` within `r` of (x, z)? */
  stirredNear(x: number, z: number, r: number): boolean {
    for (let i = 0; i < this.proxies; i++) {
      if (!this.proxyStirred[i] || !this.proxy[i]) continue;
      if ((this.proxyX[i] - x) ** 2 + (this.proxyZ[i] - z) ** 2 < r * r) return true;
    }
    return false;
  }

  clear(): void {
    this.live.fill(0);
    this.awakeFlag.fill(0);
    this.awake = 0;
    this.staticKeys.clear();
    this.staticBox.length = 0;
    this.statics = 0;
    for (let i = 0; i < this.proxies; i++) this.parkProxy(i);
  }

  /** One fixed step (`substeps` ≥ 1). Allocates nothing. */
  step(dt: number, substeps = 1): void {
    const h = dt / substeps;
    for (let s = 0; s < substeps; s++) this.substep(h);
    this.proxyMoved = false;
  }

  private wake(i: number): void {
    if (this.awakeFlag[i]) return;
    this.awakeFlag[i] = 1;
    this.awake++;
    this.still[i] = 0;
  }

  private substep(dt: number): void {
    const n = this.capacity;
    const pose = this.pose;
    const vel = this.vel;
    const ang = this.ang;
    // Where each chunk starts the substep (its actual motion decides when it sleeps).
    const prev = this.prev;
    for (let i = 0; i < n; i++) {
      prev[i * 3] = pose[i * 7];
      prev[i * 3 + 1] = pose[i * 7 + 1];
      prev[i * 3 + 2] = pose[i * 7 + 2];
    }
    // Cars push what they touch (one way).
    for (let c = 0; c < this.proxies; c++) {
      const car = this.proxy[c];
      if (!car || car.y > 1.5) continue;
      const fx = Math.sin(car.heading);
      const fz = Math.cos(car.heading);
      const offs = car.body?.offsets ?? CAR_OFFSETS;
      const cr = car.body?.radius ?? 0.98;
      for (let i = 0; i < n; i++) {
        if (!this.live[i]) continue;
        const p = i * 7;
        const r = this.rad[i];
        if (pose[p + 1] - r > PROXY_TOP) continue;
        for (let o = 0; o < offs.length; o++) {
          const ox = car.x + fx * offs[o];
          const oz = car.z + fz * offs[o];
          const dx = pose[p] - ox;
          const dz = pose[p + 2] - oz;
          const reach = cr + r;
          const d2 = dx * dx + dz * dz;
          if (d2 >= reach * reach) continue;
          const d = Math.sqrt(d2) || 1e-3;
          const nx = dx / d;
          const nz = dz / d;
          // A parked car leaves sleeping rubble be (a still kinematic body adds nothing: the pile can sleep).
          const moving = car.vx * car.vx + car.vz * car.vz > 0.04;
          if (!moving && !this.awakeFlag[i]) continue;
          pose[p] = ox + nx * reach;
          pose[p + 2] = oz + nz * reach;
          const k = i * 3;
          // The car's speed out along the contact normal, and the chunk's: a chunk slower than the car is shoved
          // (to a little faster than it, lifted and set tumbling by the push), one flying into a still car bounces off.
          const cv = car.vx * nx + car.vz * nz;
          const cn = vel[k] * nx + vel[k + 2] * nz;
          if (!moving) {
            // Against a parked car: it just stops there.
            if (cn < 0) {
              vel[k] -= nx * cn;
              vel[k + 2] -= nz * cn;
            }
          } else if (cn < cv) {
            const push = cv > 0 ? cv : 0;
            const target = push * 1.1 + (cn < 0 ? -cn * 0.3 : 0);
            const dv = target - cn;
            vel[k] += nx * dv;
            vel[k + 2] += nz * dv;
            if (push > 0) {
              vel[k + 1] = Math.min(RUBBLE_MAX_UP, vel[k + 1] + Math.min(2.5, push * 0.25));
              ang[k] += nz * push * 1.5;
              ang[k + 2] -= nx * push * 1.5;
            }
          }
          const hs = Math.hypot(vel[k], vel[k + 2]);
          if (hs > RUBBLE_MAX_HORIZONTAL) {
            vel[k] *= RUBBLE_MAX_HORIZONTAL / hs;
            vel[k + 2] *= RUBBLE_MAX_HORIZONTAL / hs;
          }
          if (moving) this.wake(i);
        }
      }
    }
    const linK = 1 / (1 + dt * LIN_DAMP);
    const angK = 1 / (1 + dt * ANG_DAMP);
    const g = this.gravity;
    for (let i = 0; i < n; i++) {
      if (!this.live[i] || !this.awakeFlag[i]) continue;
      const p = i * 7;
      const k = i * 3;
      const x0 = pose[p];
      const y0 = pose[p + 1];
      const z0 = pose[p + 2];
      let touched = false;
      vel[k + 1] -= g * dt;
      vel[k] *= linK;
      vel[k + 1] *= linK;
      vel[k + 2] *= linK;
      ang[k] *= angK;
      ang[k + 1] *= angK;
      ang[k + 2] *= angK;
      pose[p] += vel[k] * dt;
      pose[p + 1] += vel[k + 1] * dt;
      pose[p + 2] += vel[k + 2] * dt;
      integrateQuat(pose, p + 3, ang[k], ang[k + 1], ang[k + 2], dt);
      // The ground: the lowest corner of the box stays on y = 0.
      const qx = pose[p + 3];
      const qy = pose[p + 4];
      const qz = pose[p + 5];
      const qw = pose[p + 6];
      // Row 1 of the rotation (each local axis' world y).
      const r10 = 2 * (qx * qy + qw * qz);
      const r11 = 1 - 2 * (qx * qx + qz * qz);
      const r12 = 2 * (qy * qz - qw * qx);
      const down = Math.abs(r10) * this.half[k] + Math.abs(r11) * this.half[k + 1] + Math.abs(r12) * this.half[k + 2];
      const low = pose[p + 1] - down;
      let grounded = false;
      if (low < 0) {
        pose[p + 1] -= low;
        grounded = true;
        if (vel[k + 1] < 0) vel[k + 1] = vel[k + 1] < -1.5 ? -vel[k + 1] * BOUNCE : 0;
        // Coulomb friction on the pavement, and the chunk rolls the way it slides.
        const hs = Math.hypot(vel[k], vel[k + 2]);
        if (hs > 0) {
          const drop = Math.min(hs, FRICTION * g * dt);
          vel[k] -= (vel[k] / hs) * drop;
          vel[k + 2] -= (vel[k + 2] / hs) * drop;
        }
        const roll = Math.exp(-6 * dt);
        const rr = Math.max(0.05, down);
        ang[k] = ang[k] * roll + (1 - roll) * (vel[k + 2] / rr);
        ang[k + 1] *= roll;
        ang[k + 2] = ang[k + 2] * roll - (1 - roll) * (vel[k] / rr);
      }
      // The buildings near the breach.
      const r = this.rad[i];
      const sb = this.staticBox;
      for (let b = 0; b < sb.length; b += 5) {
        if (pose[p + 1] - r > sb[b + 4]) continue;
        const x = pose[p];
        const z = pose[p + 2];
        const minX = sb[b] - r;
        const minZ = sb[b + 1] - r;
        const maxX = sb[b + 2] + r;
        const maxZ = sb[b + 3] + r;
        if (x <= minX || x >= maxX || z <= minZ || z >= maxZ) continue;
        touched = true;
        const l = x - minX;
        const rt = maxX - x;
        const t = z - minZ;
        const bt = maxZ - z;
        const m = Math.min(l, rt, t, bt);
        if (m === l) {
          pose[p] = minX;
          if (vel[k] > 0) vel[k] = -vel[k] * 0.3;
        } else if (m === rt) {
          pose[p] = maxX;
          if (vel[k] < 0) vel[k] = -vel[k] * 0.3;
        } else if (m === t) {
          pose[p + 2] = minZ;
          if (vel[k + 2] > 0) vel[k + 2] = -vel[k + 2] * 0.3;
        } else {
          pose[p + 2] = maxZ;
          if (vel[k + 2] < 0) vel[k + 2] = -vel[k + 2] * 0.3;
        }
      }
      // Each other: bounding spheres, pushed apart by volume.
      for (let j = 0; j < n; j++) {
        if (j === i || !this.live[j]) continue;
        const q = j * 7;
        const reach = r + this.rad[j];
        const dx = pose[p] - pose[q];
        if (dx >= reach || dx <= -reach) continue;
        const dy = pose[p + 1] - pose[q + 1];
        if (dy >= reach || dy <= -reach) continue;
        const dz = pose[p + 2] - pose[q + 2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= reach * reach || d2 < 1e-10) continue;
        const d = Math.sqrt(d2);
        const pen = reach - d;
        const nx = dx / d;
        const ny = dy / d;
        const nz = dz / d;
        touched = true;
        const mi = r * r * r;
        const mj = this.rad[j] ** 3;
        const wi = this.awakeFlag[j] ? mj / (mi + mj) : 1;
        pose[p] += nx * pen * wi;
        pose[p + 1] += ny * pen * wi;
        pose[p + 2] += nz * pen * wi;
        if (wi < 1) {
          pose[q] -= nx * pen * (1 - wi);
          pose[q + 1] -= ny * pen * (1 - wi);
          pose[q + 2] -= nz * pen * (1 - wi);
        }
        const kj = j * 3;
        const rv = (vel[k] - vel[kj]) * nx + (vel[k + 1] - vel[kj + 1]) * ny + (vel[k + 2] - vel[kj + 2]) * nz;
        if (rv < 0) {
          // A hard knock bounces a little; a resting contact just stops (so a pile can sleep).
          const imp = -rv * (rv < -1 ? 1.1 : 1);
          vel[k] += nx * imp * wi;
          vel[k + 1] += ny * imp * wi;
          vel[k + 2] += nz * imp * wi;
          // A hard knock wakes a sleeping one.
          if (!this.awakeFlag[j] && -rv > 1) {
            this.wake(j);
            vel[kj] -= nx * imp * 0.5;
            vel[kj + 2] -= nz * imp * 0.5;
          }
        }
        if (ny > 0.5) grounded = true;
      }
      // Jammed against a wall or another chunk: never faster than it actually moved (position-based velocity, so
      // a wedged chunk doesn't wind up speed it can't use).
      if (touched) {
        const ax = (pose[p] - x0) / dt;
        const ay = (pose[p + 1] - y0) / dt;
        const az = (pose[p + 2] - z0) / dt;
        if (ax * ax + ay * ay + az * az < vel[k] * vel[k] + vel[k + 1] * vel[k + 1] + vel[k + 2] * vel[k + 2]) {
          vel[k] = ax;
          vel[k + 1] = ay;
          vel[k + 2] = az;
        }
      }
      this.onGround[i] = grounded ? 1 : 0;
    }
    // Still for a while on something (judged by how far it actually moved this substep, every push included):
    // asleep. Allocates nothing.
    for (let i = 0; i < n; i++) {
      if (!this.live[i] || !this.awakeFlag[i]) continue;
      const p = i * 7;
      const k = i * 3;
      const mx = pose[p] - prev[k];
      const my = pose[p + 1] - prev[k + 1];
      const mz = pose[p + 2] - prev[k + 2];
      const v2 = (mx * mx + my * my + mz * mz) / (dt * dt);
      const w2 = ang[k] * ang[k] + ang[k + 1] * ang[k + 1] + ang[k + 2] * ang[k + 2];
      if (this.onGround[i] && v2 < SLEEP_V * SLEEP_V && w2 < SLEEP_W * SLEEP_W) {
        this.still[i] += dt;
        if (this.still[i] >= SLEEP_AFTER) this.sleepSlot(i);
      } else this.still[i] = 0;
    }
  }
}

const CAR_OFFSETS: readonly number[] = [-1.38, 0, 1.38];

/** q += ½·dt·(0, w)·q, normalised: the orientation at `o` in `pose` turned by angular velocity (wx, wy, wz). */
function integrateQuat(pose: Float32Array, o: number, wx: number, wy: number, wz: number, dt: number): void {
  const qx = pose[o];
  const qy = pose[o + 1];
  const qz = pose[o + 2];
  const qw = pose[o + 3];
  const h = 0.5 * dt;
  let x = qx + h * (wx * qw + wy * qz - wz * qy);
  let y = qy + h * (wy * qw + wz * qx - wx * qz);
  let z = qz + h * (wz * qw + wx * qy - wy * qx);
  let w = qw + h * (-wx * qx - wy * qy - wz * qz);
  const l = Math.sqrt(x * x + y * y + z * z + w * w) || 1;
  x /= l;
  y /= l;
  z /= l;
  w /= l;
  pose[o] = x;
  pose[o + 1] = y;
  pose[o + 2] = z;
  pose[o + 3] = w;
}

// ---- The batch (original render/rubbleBatch.ts) ----

/** A crumbling chunk settles this far into the pavement before it shrinks, m. */
const SETTLE = 0.04;

/**
 * A broken lump of masonry: a truncated cube cut unevenly at each corner, every point pulled in by up to 30%,
 * sheared to one side, each face broken round a point raised or dented off its middle, rescaled to the unit cube.
 * Face normals per triangle, each tilted a little (a faceted look without flatShading).
 */
export function chunkGeometry(): THREE.BufferGeometry {
  const rand = mulberry32(7);
  const ideal: number[] = [];
  const pts: number[] = [];
  const push = (x: number, y: number, z: number) => pts.push(x + y * 0.18, y, z);
  for (let c = 0; c < 8; c++) {
    const corner = [c & 1 ? 0.5 : -0.5, c & 2 ? 0.5 : -0.5, c & 4 ? 0.5 : -0.5];
    for (let a = 0; a < 3; a++) {
      const q = corner.slice();
      q[a] *= 0.64;
      ideal.push(q[0], q[1], q[2]);
      const p = corner.slice();
      p[a] *= 1 - 2 * (0.08 + 0.34 * rand());
      const k = 1 - 0.3 * rand();
      push(p[0] * k, p[1] * k, p[2] * k);
    }
  }
  for (let a = 0; a < 3; a++) {
    for (const sign of [0, 1]) {
      const q = [0, 0, 0];
      q[a] = sign ? 0.5 : -0.5;
      ideal.push(q[0], q[1], q[2]);
      const p = [(rand() - 0.5) * 0.3, (rand() - 0.5) * 0.3, (rand() - 0.5) * 0.3];
      p[a] = (sign ? 1 : -1) * (0.38 + 0.28 * rand());
      push(p[0], p[1], p[2]);
    }
  }
  const tris: number[] = [];
  for (let c = 0; c < 8; c++) tris.push(c * 3, c * 3 + 1, c * 3 + 2);
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3;
    const d = (a + 2) % 3;
    for (const sign of [0, 1]) {
      const ring: number[] = [];
      for (let c = 0; c < 8; c++) if (((c >> a) & 1) === sign) ring.push(c * 3 + b, c * 3 + d);
      ring.sort((i, j) => Math.atan2(ideal[i * 3 + d], ideal[i * 3 + b]) - Math.atan2(ideal[j * 3 + d], ideal[j * 3 + b]));
      const mid = 24 + a * 2 + sign;
      for (let k = 0; k < ring.length; k++) tris.push(mid, ring[k], ring[(k + 1) % ring.length]);
    }
  }
  const at = (i: number, axis: number) => ideal[i * 3 + axis];
  for (let t = 0; t < tris.length; t += 3) {
    const i = tris[t];
    const j = tris[t + 1];
    const k = tris[t + 2];
    let out = 0;
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3;
      const d = (a + 2) % 3;
      const n = (at(j, b) - at(i, b)) * (at(k, d) - at(i, d)) - (at(j, d) - at(i, d)) * (at(k, b) - at(i, b));
      out += n * (at(i, a) + at(j, a) + at(k, a));
    }
    if (out < 0) {
      tris[t + 1] = k;
      tris[t + 2] = j;
    }
  }
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pts.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], pts[i]);
    hi[i % 3] = Math.max(hi[i % 3], pts[i]);
  }
  const pos = new Float32Array(tris.length * 3);
  for (let t = 0; t < tris.length; t++) {
    for (let k = 0; k < 3; k++) pos[t * 3 + k] = (pts[tris[t] * 3 + k] - (lo[k] + hi[k]) / 2) / (hi[k] - lo[k]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const nrm = geo.getAttribute('normal');
  for (let t = 0; t < nrm.count; t += 3) {
    let x = nrm.getX(t) + (rand() - 0.5) * 0.5;
    let y = nrm.getY(t) + (rand() - 0.5) * 0.5;
    let z = nrm.getZ(t) + (rand() - 0.5) * 0.5;
    const l = Math.hypot(x, y, z);
    x /= l;
    y /= l;
    z /= l;
    for (let v = t; v < t + 3; v++) nrm.setXYZ(v, x, y, z);
  }
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** Where `add` reads chunk i from: the presenter's per-slot arrays. */
export interface RubbleSource {
  pose: Float32Array;
  size: Float32Array;
  colour: Float32Array;
  fade: Float32Array;
}

/**
 * Every rubble chunk in one InstancedMesh (plus its shadow pass on the desktop style), lit like the props (the
 * street lamps join at the game's `addWorldLightTo`). Visible at count 0 for two frames so its buffers go up
 * behind the loading screen and the prewarm compiles it.
 */
export class RubbleBatch {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  private warm = 2;

  constructor(readonly capacity = RUBBLE_CAPACITY) {
    const mat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
    mat.name = 'rubble';
    this.mesh = new THREE.InstancedMesh(chunkGeometry(), mat, capacity);
    this.mesh.setColorAt(0, new THREE.Color(0.5, 0.5, 0.5));
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.count = 0;
    this.mesh.name = 'rubble';
  }

  set shadows(on: boolean) {
    this.mesh.castShadow = on;
  }

  get shadows(): boolean {
    return this.mesh.castShadow;
  }

  get count(): number {
    return this.mesh.count;
  }

  begin(): void {
    this.n = 0;
  }

  /** Chunk `i` of `src`, the matrix composed inline, crumbling by its fade. */
  add(src: RubbleSource, i: number): void {
    if (this.n >= this.capacity) return;
    const pose = src.pose;
    const size = src.size;
    const colour = src.colour;
    const f = src.fade[i];
    const p = i * 7;
    const k = i * 3;
    const qx = pose[p + 3];
    const qy = pose[p + 4];
    const qz = pose[p + 5];
    const qw = pose[p + 6];
    const sx = size[k];
    const sy = size[k + 1];
    const sz = size[k + 2];
    const x2 = qx + qx;
    const y2 = qy + qy;
    const z2 = qz + qz;
    const xx = qx * x2;
    const xy = qx * y2;
    const xz = qx * z2;
    const yy = qy * y2;
    const yz = qy * z2;
    const zz = qz * z2;
    const wx = qw * x2;
    const wy = qw * y2;
    const wz = qw * z2;
    const m10 = (xy + wz) * sx;
    const m11 = (1 - (xx + zz)) * sy;
    const m12 = (yz - wx) * sz;
    const g = f > 0.5 ? (f - 0.5) * 2 : 0;
    const kxz = 1 - g;
    const ky = kxz * kxz;
    const drop = (1 - ky) * 0.5 * (Math.abs(m10) + Math.abs(m11) + Math.abs(m12)) + SETTLE * (f < 0.5 ? f * 2 : 1);
    const e = this.mesh.instanceMatrix.array as Float32Array;
    const o = this.n * 16;
    e[o] = (1 - (yy + zz)) * sx * kxz;
    e[o + 1] = m10 * ky;
    e[o + 2] = (xz - wy) * sx * kxz;
    e[o + 3] = 0;
    e[o + 4] = (xy - wz) * sy * kxz;
    e[o + 5] = m11 * ky;
    e[o + 6] = (yz + wx) * sy * kxz;
    e[o + 7] = 0;
    e[o + 8] = (xz + wy) * sz * kxz;
    e[o + 9] = m12 * ky;
    e[o + 10] = (1 - (xx + yy)) * sz * kxz;
    e[o + 11] = 0;
    e[o + 12] = pose[p];
    e[o + 13] = pose[p + 1] - drop;
    e[o + 14] = pose[p + 2];
    e[o + 15] = 1;
    const dark = 1 - 0.55 * (f < 0.5 ? f * 2 : 1);
    const c = this.mesh.instanceColor!.array as Float32Array;
    const ci = this.n * 3;
    c[ci] = colour[k] * dark;
    c[ci + 1] = colour[k + 1] * dark;
    c[ci + 2] = colour[k + 2] * dark;
    this.n++;
  }

  end(): void {
    const mesh = this.mesh;
    const n = this.n;
    mesh.count = n;
    mesh.visible = n > 0 || this.warm > 0;
    if (this.warm > 0) this.warm--;
    if (n === 0) return;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.clearUpdateRanges();
    mesh.instanceColor!.needsUpdate = true;
  }

  hold(): void {
    this.mesh.visible = this.mesh.count > 0 || this.warm > 0;
    if (this.warm > 0) this.warm--;
  }
}
