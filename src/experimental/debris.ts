import type { Triple } from './scene';

export interface DebrisShard {
  readonly slot: number;
  readonly sourceId: string;
  readonly tick: number;
  readonly position: Triple;
  readonly velocity: Triple;
  readonly size: Triple;
  readonly age: number;
  readonly lifetime: number;
}

export interface DebrisEmitOptions {
  sourceId: string;
  tick: number;
  center: Triple;
  size: Triple;
  count?: number;
  lifetime?: number;
  seed?: number;
}

export interface DebrisPoolStats {
  capacity: number;
  active: number;
  emitted: number;
  evicted: number;
  expired: number;
}

interface InternalShard {
  active: boolean;
  sourceId: string;
  tick: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  sx: number;
  sy: number;
  sz: number;
  age: number;
  lifetime: number;
}

const DEFAULT_CAPACITY = 64;
const MAX_CAPACITY = 10_000;
const DEFAULT_SHARDS_PER_EMIT = 4;
const DEFAULT_LIFETIME = 2.0;
const DEFAULT_GRAVITY = 9.81;

/** Deterministic FNV-1a 32-bit string hash for stable per-piece debris seeds. */
export function hashDebrisId(id: string, seed = 0): number {
  let h = (2166136261 ^ (seed | 0)) >>> 0;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Deterministic mulberry32 PRNG returning floats in `[0, 1)`. */
function nextRand(state: { value: number }): number {
  state.value = (state.value + 0x6d2b79f5) | 0;
  let t = Math.imul(state.value ^ (state.value >>> 15), 1 | state.value);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Fixed-capacity, renderer-independent visual debris pool.
 *
 * Uses a ring buffer so repeated destruction never grows memory past `capacity`.
 * Visual debris never registers colliders or mutates simulation collision state.
 */
export class DebrisPool {
  readonly capacity: number;
  private readonly gravity: number;
  private readonly floorY: number;
  private readonly slots: InternalShard[];
  private cursor = 0;
  private emittedCount = 0;
  private evictedCount = 0;
  private expiredCount = 0;

  constructor(options: { capacity?: number; gravity?: number; floorY?: number } = {}) {
    const capacity = options.capacity ?? DEFAULT_CAPACITY;
    const gravity = options.gravity ?? DEFAULT_GRAVITY;
    const floorY = options.floorY ?? 0;
    if (!Number.isSafeInteger(capacity) || capacity <= 0 || capacity > MAX_CAPACITY) {
      throw RangeError('Invalid debris pool capacity');
    }
    if (!Number.isFinite(gravity) || gravity < 0) {
      throw RangeError('Invalid debris gravity');
    }
    if (!Number.isFinite(floorY)) {
      throw RangeError('Invalid debris floorY');
    }
    this.capacity = capacity;
    this.gravity = gravity;
    this.floorY = floorY;
    this.slots = Array.from({ length: capacity }, () => ({
      active: false,
      sourceId: '',
      tick: 0,
      px: 0,
      py: 0,
      pz: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      sx: 0,
      sy: 0,
      sz: 0,
      age: 0,
      lifetime: 0,
    }));
  }

  /**
   * Emit deterministic visual debris shards for a broken structural piece.
   * When the pool is full, the oldest ring slot is overwritten and `evicted` increments.
   */
  emit(options: DebrisEmitOptions): number {
    const { sourceId, tick, center, size } = options;
    const count = options.count ?? DEFAULT_SHARDS_PER_EMIT;
    const lifetime = options.lifetime ?? DEFAULT_LIFETIME;
    if (!sourceId) throw Error('Invalid debris sourceId');
    if (!Number.isSafeInteger(tick) || tick < 0) throw RangeError('Invalid debris tick');
    if (!center.every(Number.isFinite) || !size.every((v) => Number.isFinite(v) && v > 0)) {
      throw RangeError('Invalid debris transform');
    }
    if (!Number.isSafeInteger(count) || count < 0) throw RangeError('Invalid debris count');
    if (!Number.isFinite(lifetime) || lifetime <= 0) throw RangeError('Invalid debris lifetime');

    const capped = Math.min(count, this.capacity);
    const rng = { value: hashDebrisId(sourceId, ((options.seed ?? 0) ^ (tick * 2654435761)) | 0) };
    for (let i = 0; i < capped; i++) {
      const slot = this.slots[this.cursor];
      if (slot.active) this.evictedCount++;
      this.cursor = (this.cursor + 1) % this.capacity;

      const angle = nextRand(rng) * Math.PI * 2;
      const speed = 1.2 + nextRand(rng) * 3.0;
      const shardScale = 0.18 + nextRand(rng) * 0.22;

      slot.active = true;
      slot.sourceId = sourceId;
      slot.tick = tick;
      slot.px = center[0] + (nextRand(rng) - 0.5) * size[0] * 0.8;
      slot.py = center[1] + (nextRand(rng) - 0.5) * size[1] * 0.8;
      slot.pz = center[2] + (nextRand(rng) - 0.5) * size[2] * 0.8;
      slot.vx = Math.cos(angle) * speed;
      slot.vy = 1.0 + nextRand(rng) * 3.2;
      slot.vz = Math.sin(angle) * speed;
      slot.sx = Math.max(0.05, size[0] * shardScale);
      slot.sy = Math.max(0.05, size[1] * shardScale);
      slot.sz = Math.max(0.05, size[2] * shardScale);
      slot.age = 0;
      slot.lifetime = lifetime * (0.75 + nextRand(rng) * 0.5);
      this.emittedCount++;
    }
    return capped;
  }

  /** Advance active shards by `dt` seconds. Expired shards are returned to the pool. */
  step(dt: number): void {
    if (!Number.isFinite(dt) || dt < 0) throw RangeError('Invalid debris dt');
    if (dt === 0) return;
    for (let i = 0; i < this.capacity; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.lifetime) {
        s.active = false;
        this.expiredCount++;
        continue;
      }
      s.vy -= this.gravity * dt;
      s.px += s.vx * dt;
      s.py += s.vy * dt;
      s.pz += s.vz * dt;
      if (s.py < this.floorY) {
        s.py = this.floorY;
        s.vy = -s.vy * 0.35;
        s.vx *= 0.7;
        s.vz *= 0.7;
      }
    }
  }

  /** Return cloned snapshots of active shards ordered by pool slot index. */
  active(): DebrisShard[] {
    const out: DebrisShard[] = [];
    for (let i = 0; i < this.capacity; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      out.push({
        slot: i,
        sourceId: s.sourceId,
        tick: s.tick,
        position: [s.px, s.py, s.pz],
        velocity: [s.vx, s.vy, s.vz],
        size: [s.sx, s.sy, s.sz],
        age: s.age,
        lifetime: s.lifetime,
      });
    }
    return out;
  }

  stats(): DebrisPoolStats {
    let active = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (this.slots[i].active) active++;
    }
    return {
      capacity: this.capacity,
      active,
      emitted: this.emittedCount,
      evicted: this.evictedCount,
      expired: this.expiredCount,
    };
  }

  /** Clear all active shards and reset the ring cursor. Cumulative counters are preserved. */
  clear(): void {
    for (let i = 0; i < this.capacity; i++) {
      this.slots[i].active = false;
    }
    this.cursor = 0;
  }
}
