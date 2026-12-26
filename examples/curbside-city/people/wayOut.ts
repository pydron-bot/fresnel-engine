/**
 * Out of a car by its front doors, as it is seen (`WaysOut`): the door opens, somebody climbs out of the seat and goes
 * after the place where the game has had them from the first moment. The police do, and drivers who are thrown out.
 */
import * as THREE from 'three/webgpu';
import { CarDoor, doorOf, type DoorPlace, type Side } from './carDoor';
import { OPEN, STANDS, SWINGS, wayOut, type Car } from './doors';
import { limit, type Somebody } from './somebody';

/** Seconds from the seat until they stand in the doorway. */
const GETS_OUT = 0.45;
/** How fast the picture makes up for being behind, m/s, and how soon a gap is closed, s. */
const CATCHES = 3.2;
const CLOSES = 0.22;
/** Within this it is there, m; further behind than this, m, or hidden, it is there at once. */
const THERE = 0.03;
const LOST = 9;
/** A door stays open this long after somebody is out, s. */
const LEFT_OPEN = 0.5;
/** Whoever is thrown out stumbles on at this speed, m/s. */
const THROWN = 1.8;

const V = new THREE.Vector3();

/** One door, and who gets out by it. */
export interface Way {
  readonly door: CarDoor;
  /** The model it is cut out of; null: whichever is wanted next. */
  readonly of: THREE.BufferGeometry | null;
  place: DoorPlace | null;
  car: Car | null;
  who: Somebody | null;
  time: number;
  thrown: boolean;
  /** Somebody else has a hand on that door and moves it. */
  shared: boolean;
}

const way = (of: THREE.BufferGeometry | null, place: DoorPlace | null): Way => ({ door: new CarDoor(new THREE.MeshBasicNodeMaterial()), of, place, car: null, who: null, time: 0, thrown: false, shared: false });

export class WaysOut {
  private readonly ways: Way[] = [];
  /** For a car nobody could know of. */
  private readonly any = way(null, null);
  private readonly spot = { x: 0, y: 0, z: 0, yaw: 0 };

  /** `open`: how many doors may stand open at once; each is one draw. */
  constructor(private readonly open: number) {
    this.ways.push(this.any);
  }

  /** Cut the front doors of a car out, `times` over. Slow the first time: while the game loads. */
  *ready(geometry: THREE.BufferGeometry, times: number): Generator<string, void> {
    for (let n = 0; n < times; n++) for (const side of [1, -1] as const) {
      const place = doorOf(geometry, side);
      if (!place) continue;
      const w = way(geometry, place);
      w.door.ready(geometry, place);
      this.ways.push(w);
      yield "models: police cars' doors";
    }
  }

  /** The doors now open or about to, for a look from outside. */
  get used(): readonly Way[] { return this.ways.filter((w) => w.car); }

  /** Which side of a car this is on. */
  private side(car: Car, x: number, z: number): Side {
    car.root.updateWorldMatrix(true, false);
    return car.root.worldToLocal(V.set(x, 0, z)).x < 0 ? -1 : 1;
  }

  /**
   * The game has somebody beside a car now: seen, they get out of it. `door`: the side of a door that another one opens
   * already, for the same way out.
   */
  getsOut(who: Somebody, car: Car, x: number, z: number, thrown = false, door: Side | null = null): boolean {
    const side = this.side(car, x, z), { geometry } = car.mesh;
    if (car.root.matrixWorld.elements[5] < 0.8) return false;
    let opened = 0;
    for (const w of this.ways) if (w.car) opened++;
    if (opened >= this.open) return false;
    let w = this.ways.find((v) => !v.car && v.of === geometry && v.place!.side === side);
    if (!w && thrown && !this.any.car) {
      const place = doorOf(geometry, side);
      if (!place) return false;
      w = this.any;
      w.place = place;
    }
    if (!w) return false;
    w.shared = door === side;
    if (!w.shared) w.door.on(car.mesh, w.place!);
    w.car = car;
    w.who = who;
    w.time = 0;
    w.thrown = thrown;
    who.hide();
    who.way = w;
    // The seat first; its motion is that into it, backwards.
    who.model.perform(side > 0 ? 'BoardLeft' : 'BoardRight', { rate: -STANDS / GETS_OUT, fade: 0 });
    return true;
  }

  /** The car is gone, drives off or changes its body. */
  private lose(w: Way): void {
    if (w.who) {
      w.who.way = null;
      w.who.behind = w.who.shown;
      w.who.afoot = true;
    }
    w.who = null;
    w.car = null;
    w.door.off();
  }

  /** The doors, once a frame, before the people. */
  swing(dt: number): void {
    if (dt <= 0) return;
    for (const w of this.ways) {
      if (!w.car) continue;
      if (!w.car.mesh.parent || !w.car.root.parent) {
        this.lose(w);
        continue;
      }
      w.time += dt;
      if (w.shared) {
        if (!w.who) this.lose(w);
        continue;
      }
      const left = (w.who || w.time < GETS_OUT + LEFT_OPEN ? OPEN : 0) - w.door.angle;
      w.door.open(w.door.angle + limit(left, SWINGS * dt));
      if (!w.who && left < 0 && w.door.angle < 0.01) this.lose(w);
    }
  }

  /**
   * Somebody on the way out, or after where the game has them, `x`, `z` facing `yaw`, in this frame. `post`: a place
   * they go to instead, no faster than `most` m/s.
   */
  draw(who: Somebody, x: number, z: number, yaw: number, dt: number, post: { x: number; z: number; yaw: number } | null = null, most = CATCHES): void {
    const { last, way: w } = who, was = who.shown;
    if (!was) {
      last.x = x;
      last.z = z;
    }
    if (w?.car) {
      const s = this.spot, m = w.car.root.matrixWorld, on = wayOut(w.place!, w.time * (STANDS / GETS_OUT), s);
      w.car.root.updateWorldMatrix(true, false);
      V.set(s.x, s.y, s.z).applyMatrix4(m);
      const out = Math.atan2(m.elements[8], m.elements[10]) + s.yaw;
      who.at(V.x, V.z, out, dt);
      who.yaw = who.faces;
      who.y = V.y;
      who.afoot = false;
      last.x = x;
      last.z = z;
      if (!on) {
        who.way = w.who = null;
        who.behind = true;
        who.afoot = true;
        if (w.thrown) who.near?.push(Math.sin(out), Math.cos(out), THROWN);
      }
      return;
    }
    if (post) who.behind = true;
    if (!who.behind || !was) return this.there(who, x, z, yaw, dt);
    // What is still missing from the last frame; the way the game goes in this one is on top.
    const dx = (post ? post.x : last.x) - who.x, dz = (post ? post.z : last.z) - who.z, gap = (who.gap = Math.hypot(dx, dz));
    if (gap > LOST && !post) return this.there(who, x, z, yaw, dt);
    if (dt <= 0) return;
    // As fast as the game has them go, and faster for as long as they are behind.
    const goes = post ? 0 : 1 / dt, close = Math.min(most, gap / CLOSES) / Math.max(gap, 1e-6), k = 1 - Math.exp(-dt / 0.09);
    const vx = who.vx + ((x - last.x) * goes + dx * close - who.vx) * k, vz = who.vz + ((z - last.z) * goes + dz * close - who.vz) * k;
    last.x = x;
    last.z = z;
    const runs = Math.hypot(vx, vz) > 0.9 && gap > 0.35, { pace } = who;
    who.at(who.x + vx * dt, who.z + vz * dt, runs ? Math.atan2(vx, vz) : post ? post.yaw : yaw, dt);
    who.vx = vx;
    who.vz = vz;
    who.pace = pace;
    who.hurry(Math.hypot(vx, vz), dt);
    if (gap < THERE && !post) who.behind = false;
  }

  private there(who: Somebody, x: number, z: number, yaw: number, dt: number): void {
    who.behind = false;
    who.gap = 0;
    who.at(x, z, yaw, dt);
    who.last.x = x;
    who.last.z = z;
  }

  /** Not drawn any more, or down. */
  drop(who: Somebody): void {
    if (who.way) this.lose(who.way);
    who.behind = false;
    who.gap = 0;
  }

  dispose(): void {
    for (const w of this.ways) w.door.dispose();
  }
}
