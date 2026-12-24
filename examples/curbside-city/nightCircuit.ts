import { keepOriginal } from '../../src/core/storage';
import { GhostTrack } from '../../src/experimental/ghostTrack';
import type { CurbsideMapId } from './story/curbsideSpawns';
import { regionalRoutes } from './regionalRoutes';

/** Coordinates are world metres. Gate speeds are in km/h and seal is a fraction. */
export interface NightRoute {
  name: string;
  brief: string;
  limit: number;
  gold: number;
  pay: number;
  gates: [number, number][];
  start?: [number, number];
  minSpeed?: number;
  maxSpeed?: number;
  seal?: number;
}
export const nightRoutes: NightRoute[] = [
  {
    name: 'Signal Run',
    brief: 'Carry a pirate radio feed through five towers. Pass through every lit gate before the signal fades.',
    limit: 105,
    gold: 49,
    pay: 650,
    gates: [
      [0, -128],
      [128, -128],
      [128, 0],
      [128, 128],
      [0, 128],
    ],
  },
  {
    name: 'Flash Point',
    minSpeed: 50,
    brief:
      'Trip three speed cameras above 50 km/h. Punch the throttle through the pink gates to keep the broadcast live.',
    limit: 145,
    gold: 69,
    pay: 1050,
    gates: [
      [-128, 128],
      [-256, 128],
      [-256, -64],
      [-256, -192],
      [-64, -192],
      [64, -192],
    ],
  },
  {
    name: 'Last Transmission',
    seal: 0.5,
    brief:
      'Bring the master tape home with at least half its seal intact. Impacts damage the seal. Repairs cannot restore it.',
    limit: 180,
    gold: 91,
    pay: 1800,
    gates: [
      [192, -192],
      [320, -192],
      [320, 0],
      [192, 0],
      [192, 192],
      [0, 192],
      [0, 0],
    ],
  },
];
export const nightSaveKey = 'curbside.night.v1';
export function nightKey(mapId: CurbsideMapId) {
  // Preserve existing City progress, including profiles written before the regional series.
  return mapId === 'city' ? nightSaveKey : nightSaveKey + '.' + mapId;
}
interface RecordRow {
  time: number;
  stars: number;
  ghost: GhostTrack;
}
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
export class NightCircuit {
  records: RecordRow[] = [];
  best = new GhostTrack();
  trace = new GhostTrack();
  saved = false;
  phase: 'brief' | 'drive' | 'won' | 'failed' | 'off' = 'brief';
  route = 0;
  gate = 0;
  elapsed = 0;
  stars = 0;
  reward = 0;
  damage = 0;
  missed = false;
  reason = '';
  private previousHealth = 1;
  private carId = '';
  /** What is in storage when this version can't read all of it: kept before the next win is written. */
  private unread: string | null = null;
  private storage?: StorageLike;
  readonly routes: NightRoute[];
  constructor(
    storage?: StorageLike,
    readonly mapId: CurbsideMapId = 'city',
  ) {
    this.routes = mapId === 'city' ? nightRoutes : regionalRoutes[mapId];
    try {
      this.storage = storage ?? localStorage;
      const text = this.storage.getItem(nightKey(mapId));
      this.unread = text;
      const rows = JSON.parse(text ?? '[]');
      if (Array.isArray(rows))
        for (const r of rows.slice(0, this.routes.length)) {
          if (!(
            Number.isFinite(r?.time) &&
            r.time > 0 &&
            r.time <= this.routes[this.records.length].limit &&
            [1, 2, 3].includes(r.stars)
          ))
            break;
          this.records.push({ time: r.time, stars: r.stars, ghost: GhostTrack.read(r.ghost, r.time) });
        }
      if (Array.isArray(rows) && rows.length === this.records.length) this.unread = null;
      this.saved = true;
    } catch {}
    this.route = Math.min(this.routes.length - 1, this.records.length);
  }
  get active() {
    return this.phase !== 'off';
  }
  get mission() {
    return this.routes[this.route];
  }
  get target() {
    return this.mission.gates[this.gate];
  }
  get speedGate() {
    return this.mission.minSpeed !== undefined && this.gate % 2 === 1 && !this.stopGate;
  }
  get stopGate() {
    return this.mission.maxSpeed !== undefined && this.gate === this.mission.gates.length - 1;
  }
  get origin(): [number, number] {
    return this.mission.start ?? this.routes[this.route - 1]?.gates.at(-1) ?? [0, 0];
  }
  get remaining() {
    return Math.max(0, this.mission.limit - this.elapsed);
  }
  start(route: number, health: number, carId: string) {
    if (!Number.isInteger(route) || route < 0 || route >= this.routes.length || route > this.records.length)
      return false;
    this.best = this.records[route]?.ghost ?? new GhostTrack();
    this.trace = new GhostTrack();
    this.route = route;
    this.phase = 'drive';
    this.elapsed = 0;
    this.gate = 0;
    this.stars = 0;
    this.reason = '';
    this.missed = false;
    this.previousHealth = health;
    this.carId = carId;
    this.damage = 0;
    this.reward = 0;
    return true;
  }
  private fail(reason: string) {
    this.reason = reason;
    this.phase = 'failed';
    return 'failed' as const;
  }
  step(
    dt: number,
    x: number,
    z: number,
    speed: number,
    health: number,
    carId: string,
    driving: boolean,
    auto: boolean,
    yaw = 0,
  ) {
    if (this.phase !== 'drive' || !Number.isFinite(dt) || dt <= 0) return;
    if (auto) return this.fail('Autopilot took over');
    if (!driving || carId !== this.carId) return this.fail('Ride abandoned');
    this.elapsed += dt;
    this.trace.record(this.elapsed, x, z, yaw);
    this.damage += Math.max(0, this.previousHealth - health);
    this.previousHealth = health;
    if (health <= 0) return this.fail('Ride wrecked');
    if (this.remaining <= 0) return this.fail('Signal lost');
    if (this.mission.seal !== undefined && this.damage > 1 - this.mission.seal + 1e-9)
      return this.fail('Broken seal');
    const [gx, gz] = this.target;
    if (Math.hypot(x - gx, z - gz) > 10) {
      this.missed = false;
      return;
    }
    const kmh = Math.abs(speed) * 3.6;
    if ((this.speedGate && kmh < this.mission.minSpeed!) || (this.stopGate && kmh > this.mission.maxSpeed!)) {
      this.missed = true;
      return;
    }
    this.missed = false;
    if (this.gate + 1 < this.mission.gates.length) {
      this.gate++;
      return 'gate' as const;
    }
    this.phase = 'won';
    this.stars = 1 + Number(this.elapsed <= this.mission.gold) + Number(this.damage <= 0.1);
    const prev = this.records[this.route];
    this.reward = (prev ? Math.round(this.mission.pay / 4) : this.mission.pay) + 150 * (this.stars - 1);
    this.records[this.route] = {
      time: Math.min(prev?.time ?? Infinity, this.elapsed),
      stars: Math.max(prev?.stars ?? 0, this.stars),
      ghost: prev && prev.time <= this.elapsed ? prev.ghost : this.trace,
    };
    try {
      if (this.storage && this.unread !== null) keepOriginal(this.storage, nightKey(this.mapId), this.unread);
      this.unread = null;
      this.storage?.setItem(nightKey(this.mapId), JSON.stringify(this.records));
      this.saved = !!this.storage;
    } catch {
      this.saved = false;
    }
    return 'won' as const;
  }
}
