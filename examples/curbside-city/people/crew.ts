/**
 * Police officers as they are seen (`Crew`): they climb out of their car's doors, run after somebody, and stand round
 * the one they hold, two of them with their hands on him. The game has them running from the first moment and knows
 * nothing of this; the picture catches up.
 */
import * as THREE from 'three/webgpu';
import type { CharacterModel } from '../../../src/kits/characters/index';
import { CarDoor, doorOf, type DoorPlace, type Side } from './carDoor';
import { OPEN, STANDS, SWINGS, wayOut, type Car } from './doors';
import { limit, Somebody, wrap } from './somebody';

/** Seconds from the seat until they stand in the doorway. */
const GETS_OUT = 0.45;
/** How fast the picture makes up for being behind, m/s, and how soon a gap is closed, s. */
const CATCHES = 2.8;
const CLOSES = 0.22;
/** Within this it is there, m; further behind than this, m, or hidden, it is there at once. */
const THERE = 0.03;
const LOST = 9;
/** To the one they hold: how fast they come, m/s, and from how far, m. */
const COMES = 4.2;
const FROM = 14;
/** Beside him, m, and round him: how far, and how far from one another. */
const BESIDE = 0.56;
/** Bent to him with their hands on him, rad. */
const BENDS = 0.05;
/** Straight beside him, or a little before or behind it when there is no room, rad. */
const SIDES: readonly Side[] = [1, -1];
const BESIDE_AT = [0, -0.45, 0.45, -0.9];
const ROUND = 1.7;
const APART = 0.8;
/** A door stays open this long after somebody is out, s. */
const LEFT_OPEN = 0.5;

const V = new THREE.Vector3();

/** Whether somebody can go to `x`, `z` from the other place. */
type Free = (x: number, z: number, fromX: number, fromZ: number) => boolean;

/** One door of a police car, and who gets out by it. */
interface Way {
  readonly door: CarDoor;
  readonly of: THREE.BufferGeometry;
  readonly place: DoorPlace;
  car: Car | null;
  who: Officer | null;
  time: number;
}

export class Officer extends Somebody {
  /** On the way out of a car. */
  way: Way | null = null;
  /** Not where the game has them yet. */
  behind = false;
  /** What they do with the one they hold: his left side, his right, or in the ring; null: nothing. */
  part: 'left' | 'right' | 'ring' | null = null;
  readonly post = { x: 0, z: 0, yaw: 0 };
  /** How far they are from where they should be, m. */
  gap = 0;
  readonly now = { x: 0, z: 0 };
  readonly last = { x: 0, z: 0 };
}

/** The one they hold. */
export interface Held {
  readonly x: number;
  readonly z: number;
  /** Which way he faces, and whether he is on his knees and not on the ground. */
  readonly yaw: number;
  readonly kneels: boolean;
  /** Places on him in the world, for a hand: his shoulders and his upper arms. */
  readonly left: { readonly shoulder: THREE.Vector3; readonly arm: THREE.Vector3 };
  readonly right: { readonly shoulder: THREE.Vector3; readonly arm: THREE.Vector3 };
}

export class Crew {
  readonly officers: Officer[];
  private readonly ways: Way[] = [];
  private readonly spot = { x: 0, y: 0, z: 0, yaw: 0 };
  private placed: 'no' | 'near' | 'knees' = 'no';
  /** The places taken round him: x, z for each. */
  private readonly taken = new Float64Array(32);
  private takes = 0;

  /** `open`: how many doors may stand open at once; each is one draw. */
  constructor(models: readonly CharacterModel[], private readonly open: number) {
    this.officers = models.map((m, i) => new Officer(i, m));
  }

  /** Cut the front doors of a police car out, `times` over. Slow the first time: while the game loads. */
  *ready(geometry: THREE.BufferGeometry, times: number): Generator<string, void> {
    for (let n = 0; n < times; n++) for (const side of [1, -1] as const) {
      const place = doorOf(geometry, side);
      if (!place) continue;
      const door = new CarDoor(new THREE.MeshBasicNodeMaterial());
      door.ready(geometry, place);
      this.ways.push({ door, of: geometry, place, car: null, who: null, time: 0 });
      yield "models: police cars' doors";
    }
  }

  /** The game has this officer beside the car now: seen, they get out of it. */
  getsOut(o: Officer, car: Car, x: number, z: number): void {
    car.root.updateWorldMatrix(true, false);
    if (car.root.matrixWorld.elements[5] < 0.8) return;
    const side: Side = car.root.worldToLocal(V.set(x, 0, z)).x < 0 ? -1 : 1;
    let opened = 0;
    for (const w of this.ways) if (w.car) opened++;
    if (opened >= this.open) return;
    const w = this.ways.find((v) => !v.car && v.of === car.mesh.geometry && v.place.side === side);
    if (!w) return;
    w.door.on(car.mesh, w.place);
    w.car = car;
    w.who = o;
    w.time = 0;
    o.hide();
    o.way = w;
    // The seat first; its motion is that into it, backwards.
    o.model.perform(side > 0 ? 'BoardLeft' : 'BoardRight', { rate: -STANDS / GETS_OUT, fade: 0 });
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

  /** The doors, once a frame, before the officers. */
  swing(dt: number): void {
    if (dt <= 0) return;
    for (const w of this.ways) {
      if (!w.car) continue;
      if (!w.car.mesh.parent || !w.car.root.parent) {
        this.lose(w);
        continue;
      }
      w.time += dt;
      const left = (w.who || w.time < GETS_OUT + LEFT_OPEN ? OPEN : 0) - w.door.angle;
      w.door.open(w.door.angle + limit(left, SWINGS * dt));
      if (!w.who && left < 0 && w.door.angle < 0.01) this.lose(w);
    }
  }

  /** Officer `o`, whom the game has at `x`, `z` facing `yaw`, in this frame. True while a motion out of the car has them. */
  draw(o: Officer, x: number, z: number, yaw: number, alpha: number, dt: number): void {
    const { now, last } = o, w = o.way;
    const was = o.shown;
    o.between(x, z, alpha, now);
    if (!was) {
      last.x = now.x;
      last.z = now.z;
    }
    if (w?.car) {
      const s = this.spot, m = w.car.root.matrixWorld, on = wayOut(w.place, w.time * (STANDS / GETS_OUT), s);
      w.car.root.updateWorldMatrix(true, false);
      V.set(s.x, s.y, s.z).applyMatrix4(m);
      o.at(V.x, V.z, Math.atan2(m.elements[8], m.elements[10]) + s.yaw, dt);
      o.yaw = o.faces;
      o.y = V.y;
      o.afoot = false;
      last.x = now.x;
      last.z = now.z;
      if (!on) {
        o.way = w.who = null;
        o.behind = true;
        o.afoot = true;
      }
      return;
    }
    const to = o.part ? o.post : now;
    if (o.part) o.behind = true;
    if (!o.behind || !was) return this.there(o, now.x, now.z, yaw, dt);
    const dx = to.x - o.x, dz = to.z - o.z, gap = (o.gap = Math.hypot(dx, dz));
    if (gap > LOST && !o.part) return this.there(o, now.x, now.z, yaw, dt);
    if (dt <= 0) return;
    // As fast as the game has them go, and faster for as long as they are behind.
    const goes = o.part ? 0 : 1 / dt, close = Math.min(o.part ? COMES : CATCHES, gap / CLOSES) / Math.max(gap, 1e-6), k = 1 - Math.exp(-dt / 0.09);
    const vx = o.vx + ((now.x - last.x) * goes + dx * close - o.vx) * k, vz = o.vz + ((now.z - last.z) * goes + dz * close - o.vz) * k;
    last.x = now.x;
    last.z = now.z;
    const nx = o.x + vx * dt, nz = o.z + vz * dt, runs = Math.hypot(vx, vz) > 0.9 && gap > 0.35;
    const { pace } = o;
    o.at(nx, nz, runs ? Math.atan2(vx, vz) : o.part ? o.post.yaw : yaw, dt);
    o.vx = vx;
    o.vz = vz;
    o.pace = pace;
    o.hurry(Math.hypot(vx, vz), dt);
    if (gap < THERE && !o.part) o.behind = false;
  }

  private there(o: Officer, x: number, z: number, yaw: number, dt: number): void {
    o.behind = false;
    o.gap = 0;
    o.at(x, z, yaw, dt);
    o.last.x = x;
    o.last.z = z;
  }

  /** Not drawn any more, or down. */
  drop(o: Officer): void {
    if (o.way) this.lose(o.way);
    o.behind = false;
    o.part = null;
    o.gap = 0;
  }

  // ---- Round somebody they hold

  /** Those near him take their places. Null: they let him go. */
  hold(him: Held | null, free: Free): void {
    if (!him) {
      if (this.placed === 'no') return;
      this.placed = 'no';
      for (const o of this.officers) {
        if (!o.part) continue;
        o.part = null;
        o.first = false;
      }
      return;
    }
    const stage = him.kneels ? 'knees' : 'near';
    if (this.placed !== stage) {
      this.placed = stage;
      this.takes = 0;
      for (const o of this.officers) {
        o.first = false;
        o.part = null;
      }
      if (him.kneels) this.beside(him, free);
    }
    // And whoever comes later, out of a car still.
    for (const o of this.officers) if (this.takesPart(o, him)) this.ring(o, him, free);
  }

  /** Two beside him, one on each side; while he still lies there they only come near. */
  private beside(him: Held, free: Free): void {
    for (const s of SIDES) for (const off of BESIDE_AT) {
      const a = him.yaw + s * (Math.PI / 2 + off), x = him.x + Math.sin(a) * BESIDE, z = him.z + Math.cos(a) * BESIDE;
      const o = this.nearest(him, x, z, free);
      if (!o) continue;
      this.take(o, x, z);
      // Turned to him, and a little the way he looks.
      o.post.yaw = Math.atan2(him.x - x, him.z - z) + s * 0.35;
      o.part = s > 0 ? 'left' : 'right';
      o.first = true;
      break;
    }
  }

  private ring(o: Officer, him: Held, free: Free): void {
    const from = Math.atan2(o.x - him.x, o.z - him.z), r = Math.max(ROUND, Math.min(3.4, Math.hypot(o.x - him.x, o.z - him.z)));
    let x = o.x, z = o.z;
    for (let n = 0; n < 40; n++) {
      const a = from + (((n % 14) + 1) >> 1) * (n % 2 ? 0.45 : -0.45), far = r + Math.floor(n / 14) * APART, px = him.x + Math.sin(a) * far, pz = him.z + Math.cos(a) * far;
      if (!this.room(px, pz) || !free(px, pz, o.x, o.z)) continue;
      x = px;
      z = pz;
      break;
    }
    // Cars all round them: where they are.
    this.take(o, x, z);
    o.post.yaw = Math.atan2(him.x - x, him.z - z);
    o.part = 'ring';
  }

  private takesPart(o: Officer, him: Held): boolean {
    return o.shown && !o.part && !o.way && o.model.upright && Math.hypot(o.x - him.x, o.z - him.z) < FROM;
  }

  /** Who gets there soonest. */
  private nearest(him: Held, x: number, z: number, free: Free): Officer | null {
    let best: Officer | null = null, least = Infinity;
    for (const o of this.officers) {
      const d = Math.hypot(o.x - x, o.z - z);
      if (d >= least || !this.takesPart(o, him) || !free(x, z, o.x, o.z)) continue;
      least = d;
      best = o;
    }
    return best;
  }

  private take(o: Officer, x: number, z: number): void {
    o.post.x = x;
    o.post.z = z;
    if (this.takes >= this.taken.length / 2) return;
    this.taken[this.takes * 2] = x;
    this.taken[this.takes * 2 + 1] = z;
    this.takes++;
  }

  private room(x: number, z: number): boolean {
    for (let i = 0; i < this.takes; i++) if (Math.hypot(this.taken[i * 2] - x, this.taken[i * 2 + 1] - z) < APART) return false;
    return true;
  }

  /** The hands of the two beside him: one on his shoulder and one on his arm, as soon as they are there. */
  hands(o: Officer, him: Held | null): void {
    const body = o.near, on = him && him.kneels && body && body.leaving < 0 && (o.part === 'left' || o.part === 'right') && o.gap < 0.2 && Math.abs(wrap(o.post.yaw - o.yaw)) < 0.6 ? him[o.part] : null;
    if (!body) return;
    // On his left they turn their right side to his back.
    const back = o.part === 'left' ? 'right' : 'left', front = o.part === 'left' ? 'left' : 'right';
    if (on) {
      body.character.reach(back, on.shoulder, 0.35);
      body.character.reach(front, on.arm, 0.45);
      body.eyes = on.shoulder;
      body.bend = BENDS;
    } else if (body.eyes) {
      body.eyes = null;
      body.bend = 0;
      body.character.reach('left', null, 0.3);
      body.character.reach('right', null, 0.3);
    }
  }

  dispose(): void {
    for (const w of this.ways) w.door.dispose();
  }
}
