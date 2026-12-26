/**
 * Curbside's boats as things that move (`BoatFleet`): five kinds with a feel of their own, afloat on whatever sea
 * `SeaField` describes. They heave, slam and heel (`BuoyantHull`), tug at their ropes, bounce off piers, rocks and each
 * other, run aground, take damage, burn and sink. No pictures and no randomness here: the same input gives the same
 * boats, in fixed steps of a sixtieth, at any frame rate.
 */
import { BuoyantHull, type HullInput, type HullSpec } from '../../src/physics/buoyantHull';
import type { SeaField } from './seaField';

export type BoatKind = 'rescue' | 'speedboat' | 'jetski' | 'fishing' | 'police' | 'sail';

export interface BoatSpec {
  readonly hull: HullSpec;
  readonly mass: number;
  /** Damage it takes until it burns. */
  readonly health: number;
  /** Seats, the helm first. */
  readonly seats: number;
}

export const BOAT_SPECS: Readonly<Record<BoatKind, BoatSpec>> = {
  /** Rescue Seven's: hardly notices a beam sea. */
  rescue: { hull: { length: 9.4, beam: 3.3, draft: 0.62, topSpeed: 15, boostSpeed: 19, spoolUp: 1.9, turnRate: 0.95, stability: 0.55 }, mass: 6200, health: 160, seats: 5 },
  /** Fast, light, and in the air as soon as there is a wave. */
  speedboat: { hull: { length: 7.2, beam: 2.3, draft: 0.42, topSpeed: 21, boostSpeed: 26, spoolUp: 1.5, turnRate: 1.1, stability: 0.4 }, mass: 1700, health: 90, seats: 4 },
  /** Turns on the spot, and any wave throws it about. */
  jetski: { hull: { length: 3.2, beam: 1.15, draft: 0.28, topSpeed: 19, boostSpeed: 23, spoolUp: 0.9, turnRate: 1.9, stability: 0.25 }, mass: 390, health: 45, seats: 2 },
  /** Slow, heavy, and nothing stops it soon. */
  fishing: { hull: { length: 12, beam: 4, draft: 0.95, topSpeed: 7.5, boostSpeed: 8.5, spoolUp: 4.2, turnRate: 0.42, stability: 0.75 }, mass: 17000, health: 220, seats: 4 },
  police: { hull: { length: 8.4, beam: 2.8, draft: 0.5, topSpeed: 19.5, boostSpeed: 24, spoolUp: 1.6, turnRate: 1.05, stability: 0.5 }, mass: 3400, health: 140, seats: 4 },
  /** Under sail: unhurried, stiff, and slow to come round. */
  sail: { hull: { length: 8.6, beam: 2.7, draft: 0.8, topSpeed: 5, boostSpeed: 5.6, spoolUp: 5, turnRate: 0.5, stability: 0.85 }, mass: 3200, health: 110, seats: 4 },
};

/** Something solid a hull touched: which way is out, and how deep it is in. */
export interface BoatContact { nx: number; nz: number; depth: number }
export interface BoatWorld {
  readonly sea: SeaField;
  /** Piers, quays, rocks and buoys: fills `out` and returns true where a circle touches one. */
  solidAt(x: number, z: number, radius: number, out: BoatContact): boolean;
  /** How near the end of the sea a place is, each way: 0 with room left, 1 (or -1) at the edge itself. */
  outAt?(x: number, z: number): { x: number; z: number; bridge?: boolean };
  /** Wind's velocity now, m/s; it moves boats with somebody at the helm. */
  readonly wind?: { x: number; z: number };
}
export interface BoatEvents {
  slam?(b: Boat, speed: number, x: number, z: number): void;
  /** `other`: the boat it hit, or null for something that stands. */
  hit?(b: Boat, speed: number, other: Boat | null): void;
  aground?(b: Boat): void;
  /** It is held back at the end of the sea, or before a high bridge (once each time). */
  turnedBack?(b: Boat, bridge: boolean): void;
  burning?(b: Boat): void;
  /** It blows up and starts to go down. */
  sinking?(b: Boat): void;
}

export const BOAT_STEP = 1 / 60;
/** From catching fire to going down, and from there to gone, s. */
export const BURN_SECONDS = 7;
export const SINK_SECONDS = 9;
/** A rope's play, m, and how hard it pulls beyond that, 1/s². */
const SLACK = 0.7;
const PULL = 5;
/** With more power on than this, `HelmInput.stop` turns her hard instead. */
const TURNING = 0.3;
/** What holds a hull back right at the end of the sea, 1/s. */
const HOLD = 12;

const CALM: HullInput = { throttle: 0, steer: 0 };
/** What the player or a helmsman asks for. `stop`: the hard stop, or with power on, a hard turn. */
export interface HelmInput extends HullInput { stop?: boolean }

export class Boat {
  readonly hull: BuoyantHull;
  readonly spec: BoatSpec;
  health: number;
  /** Seconds it has burned or sunk; below 0: it doesn't. */
  burning = -1;
  sinking = -1;
  /** Where it is tied up, bow and stern, or null. */
  ropes: { bow: { x: number; z: number }; stern: { x: number; z: number } } | null = null;
  aground = false;
  /** Held back at the end of the sea. */
  turned = false;
  /** Somebody is at the helm. Without, it rides to its anchor and stays where it was left. */
  manned = false;
  /** 0 … 1: full power is a sprint of 9 s, and needs 16 to come back. */
  sprint = 1;
  private spent = false;
  /** What the helm does until told otherwise. */
  input: HelmInput = CALM;
  private hitWait = 0;

  constructor(readonly id: number, readonly kind: BoatKind, readonly paint = 0) {
    this.spec = BOAT_SPECS[kind];
    this.hull = new BuoyantHull(this.spec.hull);
    this.health = this.spec.health;
  }

  get gone(): boolean { return this.sinking >= SINK_SECONDS; }
  /** Whether the helm answers. */
  get alive(): boolean { return this.sinking < 0; }
  /** Circles along the keel that stand for the hull: how far ahead, and their radius. */
  get radius(): number { return this.spec.hull.beam * 0.5; }
  reach(i: number): number { return (this.spec.hull.length / 2 - this.radius) * (1 - i); }

  damage(amount: number, events: BoatEvents): void {
    if (!(amount > 0) || this.sinking >= 0) return;
    this.health = Math.max(0, this.health - amount);
    this.hull.health = 0.35 + 0.65 * (this.health / this.spec.health);
    if (this.health > 0 || this.burning >= 0) return;
    this.burning = 0;
    events.burning?.(this);
  }

  /** @internal A knock at this speed; what a hull shrugs off costs nothing. */
  knock(speed: number, other: Boat | null, events: BoatEvents, share = 1): void {
    if (speed < 1.2 || this.hitWait > 0) return;
    this.hitWait = 0.3;
    events.hit?.(this, speed, other);
    this.damage(Math.max(0, speed - 3.5) ** 1.5 * share, events);
  }
  /** @internal What the engines are asked for this step. */
  tick(dt: number): HullInput {
    this.hitWait = Math.max(0, this.hitWait - dt);
    if (this.sprint <= 0) this.spent = true;
    if (this.sprint > 0.3) this.spent = false;
    const { throttle, steer, boost, stop } = this.input, on = !!boost && throttle > 0.3 && !this.spent && !this.ropes;
    this.sprint = Math.min(1, Math.max(0, this.sprint + (on ? -dt / 9 : dt / 16)));
    // Full astern until the way is off her, and no farther.
    if (stop && !this.ropes && throttle <= TURNING) return { throttle: Math.max(-1, Math.min(1, -this.hull.speed * 0.6)), steer };
    return this.ropes ? CALM : { throttle, steer, boost: on };
  }
}

export interface BoatSave { id: number; kind: BoatKind; paint: number; x: number; z: number; yaw: number; health: number; tied: boolean }

const contact: BoatContact = { nx: 0, nz: 0, depth: 0 };

export class BoatFleet {
  readonly boats: Boat[] = [];
  private spare = 0;
  private next = 1;

  constructor(readonly world: BoatWorld, private readonly events: BoatEvents = {}) {}

  /** `tied`: to where it lies now. */
  add(kind: BoatKind, x: number, z: number, yaw: number, o: { paint?: number; tied?: boolean; id?: number } = {}): Boat {
    const b = new Boat(o.id ?? this.next, kind, o.paint);
    this.next = Math.max(this.next, b.id + 1);
    b.hull.place(x, this.world.sea.heightAt(x, z), z, yaw);
    if (o.tied) this.tie(b);
    this.boats.push(b);
    return b;
  }

  tie(b: Boat): void {
    const { position: p, yaw } = b.hull, l = b.spec.hull.length * 0.42, s = Math.sin(yaw) * l, c = Math.cos(yaw) * l;
    b.ropes = { bow: { x: p.x + s, z: p.z + c }, stern: { x: p.x - s, z: p.z - c } };
  }

  /** Go on by a frame. Between steps, draw with `hull.interpolate(fleet.alpha)`. */
  update(dt: number): void {
    // A long pause isn't made up for: nobody was at the helm.
    this.spare = Math.min(this.spare + Math.max(0, dt), BOAT_STEP * 8);
    while (this.spare >= BOAT_STEP - 1e-9) {
      this.spare = Math.max(0, this.spare - BOAT_STEP);
      this.step();
    }
  }
  get alpha(): number { return Math.min(1, this.spare / BOAT_STEP); }

  private step(): void {
    const h = BOAT_STEP, { sea, wind } = this.world;
    for (const b of this.boats) {
      const { hull } = b;
      const asked = b.tick(h);
      if (b.burning >= 0 && b.sinking < 0 && (b.burning += h) >= BURN_SECONDS) {
        b.sinking = 0;
        b.ropes = null;
        this.events.sinking?.(b);
      }
      if (b.sinking >= 0) {
        // Down by the stern, slowly at first.
        b.sinking += h;
        const k = Math.min(1, b.sinking / SINK_SECONDS), drop = k * k * (3 + b.spec.hull.length * 0.4), p = hull.position;
        hull.velocity.multiplyScalar(Math.exp(-1.4 * h));
        hull.place(p.x + hull.velocity.x * h, sea.heightAt(p.x, p.z) - drop, p.z + hull.velocity.z * h, hull.yaw);
        continue;
      }
      hull.update(h, asked, sea, b.manned ? wind : undefined);
      if (!b.manned && !b.input.throttle && !b.ropes && hull.wet > 0) {
        // Nobody aboard: the engine is cut and she lies to, near whoever jumped.
        const k = Math.exp(-1.1 * h);
        hull.velocity.x *= k;
        hull.velocity.z *= k;
      }
      if (b.input.stop && b.manned && !b.ropes && hull.wet > 0) this.dig(b, h);
      this.holdBack(b, h);
      if (b.ropes) this.tug(b, h);
      if (hull.slam) {
        this.events.slam?.(b, hull.slam.speed, hull.slam.x, hull.slam.z);
        b.damage(Math.max(0, hull.slam.speed - 7) * 0.8, this.events);
      }
      this.touch(b);
      this.ground(b, h);
    }
    for (let i = 0; i < this.boats.length; i++) for (let j = i + 1; j < this.boats.length; j++) this.meet(this.boats[i], this.boats[j]);
    for (let i = this.boats.length - 1; i >= 0; i--) if (this.boats[i].gone) this.boats.splice(i, 1);
  }

  /** `HelmInput.stop`: her bow digs in, a light hull's harder; with power on, her stern swings out. */
  private dig(b: Boat, h: number): void {
    const { hull, spec: { hull: { spoolUp, turnRate } } } = b, turns = b.input.throttle > TURNING, k = Math.exp(-(turns ? 0.5 : 1.5) / spoolUp * h);
    hull.velocity.x *= k;
    hull.velocity.z *= k;
    if (turns) hull.yaw -= Math.max(-1, Math.min(1, b.input.steer)) * turnRate * 0.7 * Math.min(1, Math.abs(hull.speed) / 6) * h;
  }

  /** The end of the sea is no wall: whoever steers out there gets slower and slower, and is free to turn round. */
  private holdBack(b: Boat, h: number): void {
    const { position: p, velocity: v } = b.hull, out = this.world.outAt?.(p.x, p.z);
    let most = 0;
    for (const axis of ['x', 'z'] as const) {
      const k = out ? Math.min(1, Math.abs(out[axis])) : 0;
      if (!k || v[axis] * out![axis] <= 0) continue;
      v[axis] *= Math.exp(-HOLD * k * k * h);
      most = Math.max(most, k);
    }
    if (most > 0.4 && !b.turned) {
      b.turned = true;
      this.events.turnedBack?.(b, !!out!.bridge);
    } else if (!out || Math.max(Math.abs(out.x), Math.abs(out.z)) < 0.05) b.turned = false;
  }

  private tug(b: Boat, h: number): void {
    const { hull } = b, l = b.spec.hull.length * 0.42, s = Math.sin(hull.yaw), c = Math.cos(hull.yaw);
    for (const [end, side] of [[b.ropes!.bow, 1], [b.ropes!.stern, -1]] as const) {
      const dx = end.x - (hull.position.x + s * l * side), dz = end.z - (hull.position.z + c * l * side), d = Math.hypot(dx, dz);
      if (d <= SLACK) continue;
      const pull = (PULL * (d - SLACK) * h) / d;
      hull.velocity.x += dx * pull;
      hull.velocity.z += dz * pull;
      hull.yawRate += side * (dx * c - dz * s) * pull * 0.5;
    }
    // Fenders and ropes eat the swing.
    hull.velocity.x *= Math.exp(-0.8 * h);
    hull.velocity.z *= Math.exp(-0.8 * h);
  }

  /** Piers, quays and rocks. Pushed out twice, for corners between two of them. */
  private touch(b: Boat): void {
    const { hull } = b, r = b.radius;
    for (let round = 0; round < 2; round++) for (let i = 0; i <= 2; i++) {
      const along = b.reach(i), s = Math.sin(hull.yaw), c = Math.cos(hull.yaw);
      if (!this.world.solidAt(hull.position.x + s * along, hull.position.z + c * along, r, contact)) continue;
      const speed = hull.push(contact.nx, contact.nz, contact.depth, 0.3);
      // A glancing touch turns it along whatever it touched.
      if (along) hull.yawRate += Math.sign(along) * (contact.nx * c - contact.nz * s) * Math.min(1.2, 0.2 + speed * 0.12);
      b.knock(speed, null, this.events);
    }
  }

  /** The bottom: it brakes a keel that drags, and never lets a hull up on land. */
  private ground(b: Boat, h: number): void {
    const { hull } = b, { sea } = this.world, draft = b.spec.hull.draft;
    let worst = Infinity, wx = 0, wz = 0;
    for (let i = 0; i <= 2; i++) {
      const along = b.reach(i), x = hull.position.x + Math.sin(hull.yaw) * along, z = hull.position.z + Math.cos(hull.yaw) * along, d = sea.depthAt(x, z);
      if (d < worst) {
        worst = d;
        wx = x;
        wz = z;
      }
    }
    const was = b.aground;
    b.aground = worst < draft;
    if (!b.aground) return;
    if (!was && Math.hypot(hull.velocity.x, hull.velocity.z) > 1.5) this.events.aground?.(b);
    const drag = Math.exp(-h * 5 * (1 - Math.max(0, worst) / draft));
    hull.velocity.x *= drag;
    hull.velocity.z *= drag;
    const least = draft * 0.4;
    if (worst >= least) return;
    // Out to where the water is deeper.
    const e = 0.5, gx = sea.depthAt(wx + e, wz) - sea.depthAt(wx - e, wz), gz = sea.depthAt(wx, wz + e) - sea.depthAt(wx, wz - e), g = Math.hypot(gx, gz);
    if (g > 1e-6) b.knock(hull.push(gx / g, gz / g, Math.min(1, ((least - worst) * 2 * e) / g), 0) * 0.6, null, this.events);
  }

  private meet(a: Boat, b: Boat): void {
    if (!a.alive || !b.alive) return;
    const far = (a.spec.hull.length + b.spec.hull.length) / 2, p = a.hull.position, q = b.hull.position;
    if ((p.x - q.x) ** 2 + (p.z - q.z) ** 2 > far * far) return;
    let deep = 0, nx = 0, nz = 0;
    for (let i = 0; i <= 2; i++) for (let j = 0; j <= 2; j++) {
      const s = a.reach(i), t = b.reach(j);
      const dx = p.x + Math.sin(a.hull.yaw) * s - q.x - Math.sin(b.hull.yaw) * t, dz = p.z + Math.cos(a.hull.yaw) * s - q.z - Math.cos(b.hull.yaw) * t, d = Math.hypot(dx, dz), into = a.radius + b.radius - d;
      if (into <= deep) continue;
      deep = into;
      nx = d > 1e-6 ? dx / d : 1;
      nz = d > 1e-6 ? dz / d : 0;
    }
    if (!(deep > 0)) return;
    const total = a.spec.mass + b.spec.mass, ka = b.spec.mass / total, kb = a.spec.mass / total;
    p.x += nx * deep * ka;
    p.z += nz * deep * ka;
    q.x -= nx * deep * kb;
    q.z -= nz * deep * kb;
    const into = (b.hull.velocity.x - a.hull.velocity.x) * nx + (b.hull.velocity.z - a.hull.velocity.z) * nz;
    if (into <= 0) return;
    for (const [boat, share, way] of [[a, ka, 1], [b, kb, -1]] as const) {
      boat.hull.velocity.x += nx * into * 1.25 * share * way;
      boat.hull.velocity.z += nz * into * 1.25 * share * way;
    }
    a.knock(into, b, this.events, 2 * ka);
    b.knock(into, a, this.events, 2 * kb);
  }

  /** What is afloat, for the game's save. One that burns or sinks is not worth keeping. */
  save(): BoatSave[] {
    const cm = (v: number): number => Math.round(v * 100) / 100;
    return this.boats.filter((b) => b.alive && b.burning < 0).map((b) => ({ id: b.id, kind: b.kind, paint: b.paint, x: cm(b.hull.position.x), z: cm(b.hull.position.z), yaw: Math.round(b.hull.yaw * 1000) / 1000, health: Math.round(b.health), tied: !!b.ropes }));
  }

  /** Puts saved boats in place of those here. Entries that make no sense are left out; returns how many came back. */
  load(saved: unknown): number {
    if (!Array.isArray(saved)) return 0;
    this.boats.length = 0;
    const ids = new Set<number>();
    for (const s of saved.slice(0, 64) as Partial<BoatSave>[]) {
      if (!s || typeof s.kind !== 'string' || !Object.hasOwn(BOAT_SPECS, s.kind) || ![s.x, s.z, s.yaw, s.health].every(Number.isFinite) || !Number.isInteger(s.id) || ids.has(s.id!)) continue;
      if (this.world.sea.depthAt(s.x!, s.z!) < BOAT_SPECS[s.kind].hull.draft * 0.4) continue;
      ids.add(s.id!);
      const b = this.add(s.kind, s.x!, s.z!, s.yaw!, { id: s.id, paint: Number.isInteger(s.paint) ? s.paint : 0, tied: s.tied === true });
      b.health = Math.min(b.spec.health, Math.max(1, s.health!));
      b.hull.health = 0.35 + 0.65 * (b.health / b.spec.health);
    }
    return this.boats.length;
  }
}
