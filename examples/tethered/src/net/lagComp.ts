// Lag-compensated hitscan rewind buffer (Phase 5).
// Records authoritative player and vehicle transforms for the past ~333 ms and
// temporarily rewinds non-shooter targets (capped at 200 ms) so hitscan shots
// that landed on a high-RTT client's screen register cleanly on the server.

import { copy, type V3 } from '../sim/math.ts';
import type { World } from '../sim/world.ts';

export interface RewindPlayer {
  pos: V3;
  height: number;
  alive: boolean;
  vehicle: number;
}

export interface RewindVehicle {
  pos: V3;
  yaw: number;
  dead: boolean;
}

export interface RewindFrame {
  tick: number;
  players: Map<number, RewindPlayer>;
  vehicles: Map<number, RewindVehicle>;
}

export class HistoryBuffer {
  private frames: RewindFrame[] = [];
  readonly maxFrames: number;
  constructor(maxFrames = 24) {
    this.maxFrames = maxFrames;
  }

  record(world: World): void {
    const players = new Map<number, RewindPlayer>();
    for (const p of world.players) {
      players.set(p.id, { pos: copy(p.pos), height: p.height, alive: p.alive, vehicle: p.vehicle });
    }
    const vehicles = new Map<number, RewindVehicle>();
    for (const v of world.vehicles) {
      vehicles.set(v.id, { pos: copy(v.pos), yaw: v.yaw, dead: v.dead });
    }
    this.frames.push({ tick: world.tick, players, vehicles });
    if (this.frames.length > this.maxFrames) this.frames.shift();
  }

  clear(): void {
    this.frames.length = 0;
  }

  /** Oldest tick retained in the ring buffer, or 0 if empty. */
  get oldestTick(): number {
    return this.frames.length ? this.frames[0].tick : 0;
  }

  getFrame(tick: number): RewindFrame | null {
    if (!this.frames.length) return null;
    let best: RewindFrame | null = null;
    let bestDiff = Infinity;
    for (const f of this.frames) {
      const diff = Math.abs(f.tick - tick);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = f;
      }
    }
    return best;
  }
}

/**
 * Temporarily rewind everything but the shooter, and the vehicle under them with its crew, to `targetTick`
 * (clamped to `maxRewindTicks`, e.g. 12 ticks = 200 ms at 60 Hz).
 * Always restores exact authoritative state in `finally`.
 */
export function withLagCompensation<T>(
  world: World,
  history: HistoryBuffer,
  shooterId: number,
  targetTick: number,
  maxRewindTicks: number,
  fn: () => T,
): T {
  const minTick = Math.max(history.oldestTick, world.tick - maxRewindTicks);
  const clamped = Math.max(minTick, Math.min(world.tick, targetTick));
  if (clamped >= world.tick) return fn();
  const snap = history.getFrame(clamped);
  if (!snap) return fn();

  const savedPlayers: { id: number; pos: V3; height: number }[] = [];
  const savedVehicles: { id: number; pos: V3; yaw: number }[] = [];

  // The shooter steers from where the vehicle is now: put back in time, it would drive the old stretch again.
  const own = world.players[shooterId]?.vehicle ?? -1;
  for (const p of world.players) {
    if (p.id === shooterId || (own >= 0 && p.vehicle === own)) continue;
    const old = snap.players.get(p.id);
    if (!old) continue;
    savedPlayers.push({ id: p.id, pos: copy(p.pos), height: p.height });
    p.pos.x = old.pos.x;
    p.pos.y = old.pos.y;
    p.pos.z = old.pos.z;
    p.height = old.height;
  }
  for (const v of world.vehicles) {
    if (v.id === own) continue;
    const old = snap.vehicles.get(v.id);
    if (!old) continue;
    savedVehicles.push({ id: v.id, pos: copy(v.pos), yaw: v.yaw });
    v.pos.x = old.pos.x;
    v.pos.y = old.pos.y;
    v.pos.z = old.pos.z;
    v.yaw = old.yaw;
  }

  try {
    return fn();
  } finally {
    for (const s of savedPlayers) {
      const p = world.players[s.id];
      if (!p) continue;
      p.pos.x = s.pos.x;
      p.pos.y = s.pos.y;
      p.pos.z = s.pos.z;
      p.height = s.height;
    }
    for (const s of savedVehicles) {
      const v = world.vehicleById(s.id);
      if (!v) continue;
      v.pos.x = s.pos.x;
      v.pos.y = s.pos.y;
      v.pos.z = s.pos.z;
      v.yaw = s.yaw;
    }
  }
}
