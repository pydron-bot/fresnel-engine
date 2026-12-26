/**
 * Police officers as they are seen (`Crew`): out of their car (`WaysOut`), after somebody, and round the one they hold,
 * two of them with their hands on him. The game knows nothing of this.
 */
import type * as THREE from 'three/webgpu';
import type { CharacterModel } from '../../../src/kits/characters/index';
import type { Side } from './carDoor';
import { Somebody, wrap } from './somebody';
import type { WaysOut } from './wayOut';

/** To the one they hold: how fast they come, m/s, and from how far, m. */
const COMES = 4.2;
const FROM = 14;
/** Beside him, m, and round him: how far, and how far from one another. */
const BESIDE = 0.56;
/** Bent to him with their hands on him, rad. */
const BENDS = 0.05;
const SIDES: readonly Side[] = [1, -1];
/** Straight beside him, or a little before or behind it when there is no room, rad. */
const BESIDE_AT = [0, -0.45, 0.45, -0.9];
const ROUND = 1.7;
const APART = 0.8;

/** Whether somebody can go to `x`, `z` from the other place. */
type Free = (x: number, z: number, fromX: number, fromZ: number) => boolean;

export class Officer extends Somebody {
  /** What they do with the one they hold: his left side, his right, or in the ring; null: nothing. */
  part: 'left' | 'right' | 'ring' | null = null;
  readonly post = { x: 0, z: 0, yaw: 0 };
  /** Where the game has them in this frame. */
  readonly now = { x: 0, z: 0 };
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
  private placed: 'no' | 'near' | 'knees' = 'no';
  /** The places taken round him: x, z for each. */
  private readonly taken = new Float64Array(32);
  private takes = 0;

  constructor(models: readonly CharacterModel[], private readonly ways: WaysOut) {
    this.officers = models.map((m, i) => new Officer(i, m));
  }

  /** Officer `o`, whom the game has at `x`, `z` facing `yaw`, in this frame. */
  draw(o: Officer, x: number, z: number, yaw: number, alpha: number, dt: number): void {
    o.between(x, z, alpha, o.now);
    this.ways.draw(o, o.now.x, o.now.z, yaw, dt, o.part ? o.post : null, o.part ? COMES : undefined);
  }

  /** Not drawn any more, or down. */
  drop(o: Officer): void {
    this.ways.drop(o);
    o.part = null;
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
}
