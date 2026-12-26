/**
 * Where somebody in the street is drawn (`Somebody`). The game moves people in even steps and says where they face at
 * once; the picture shows them between two steps, and they take a moment to turn round. Nothing in the game asks here.
 */
import type { CharacterModel } from '../../../src/kits/characters/index';
import type { NearBody } from './near';
import type { Way } from './wayOut';

/** Further than this in one step is somewhere else, not a step, m. */
const ELSEWHERE = 2.5;
/** How eagerly somebody turns, standing and on the way, and at most, rad/s. */
const TURNS = 9;
const TURNS_FAST = 5.5;
const GOING = 16;
const GOING_FAST = 11;
/** Slower than this is standing, m/s. */
const STILL = 0.4;

export const wrap = (a: number): number => (a > -Math.PI && a <= Math.PI ? a : Math.atan2(Math.sin(a), Math.cos(a)));
export const limit = (v: number, most: number): number => Math.max(-most, Math.min(most, v));

/** How much of a change is in after a frame, the same for everybody in it. */
const soft = { dt: -1, move: 0, turn: 0, turnGoing: 0, pace: 0, stand: 0 };
function frame(dt: number): typeof soft {
  if (dt === soft.dt) return soft;
  soft.dt = dt;
  soft.move = 1 - Math.exp(-dt / 0.04);
  soft.turn = 1 - Math.exp(-dt * TURNS);
  soft.turnGoing = 1 - Math.exp(-dt * GOING);
  soft.pace = 1 - Math.exp(-dt / 0.08);
  soft.stand = 1 - Math.exp(-14 * dt);
  return soft;
}

export class Somebody {
  /** Where they are drawn, and which way the body faces. */
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  /** Which way the game has them face: the eyes are there first. */
  faces = 0;
  /** How fast they are seen to go, m/s: along x and z, and altogether. */
  vx = 0;
  vz = 0;
  speed = 0;
  /** What the legs are told of that: nobody goes from standing to a run between two frames. */
  pace = 0;
  /** Whether they were drawn in the last frame. */
  shown = false;
  /** Whether the camera could see them, in the last frame they were drawn in. */
  inView = true;
  /** Their feet have the ground (not on their way out of a car). */
  afoot = true;
  /** On the way out of a car, and after that not where the game has them yet: how far off, m, and where that was. */
  way: Way | null = null;
  behind = false;
  gap = 0;
  readonly last = { x: 0, z: 0 };
  /** Comes before others when there are not enough bodies for all near ones. */
  first = false;
  /** Who goes over their pose while they are near, and since when, s. */
  near: NearBody | null = null;
  since = 0;
  /** Where the ground was last asked for, and how high it was. */
  private groundX = NaN;
  private groundZ = NaN;
  private ground = 0;
  /** Where the game had them before its last step. */
  private wasX = 0;
  private wasZ = 0;

  constructor(readonly id: number, public model: CharacterModel) {}

  /** Before the game's step: they were here. */
  step(x: number, z: number): void {
    this.wasX = x;
    this.wasZ = z;
  }

  /** The next frame shows them where the game has them then. */
  hide(): void {
    this.shown = false;
    this.afoot = true;
    this.first = false;
    this.vx = this.vz = this.speed = this.pace = 0;
  }

  /** Where the game has them at this moment, `alpha` of the way from the step before to the last one. */
  between(x: number, z: number, alpha: number, out: { x: number; z: number }): void {
    const far = !this.shown || Math.abs(x - this.wasX) + Math.abs(z - this.wasZ) > ELSEWHERE;
    out.x = far ? x : this.wasX + (x - this.wasX) * alpha;
    out.z = far ? z : this.wasZ + (z - this.wasZ) * alpha;
  }

  /** Drawn here in this frame. */
  at(x: number, z: number, yaw: number, dt: number): void {
    this.faces = yaw;
    if (!this.shown || Math.abs(x - this.x) + Math.abs(z - this.z) > ELSEWHERE) {
      this.yaw = yaw;
      this.vx = this.vz = 0;
    } else if (dt > 0) {
      const { move: k, turn, turnGoing } = frame(dt);
      this.vx += ((x - this.x) / dt - this.vx) * k;
      this.vz += ((z - this.z) / dt - this.vz) * k;
      const off = wrap(yaw - this.yaw), goes = this.speed > STILL;
      this.yaw = wrap(this.yaw + limit(off * (goes ? turnGoing : turn), dt * (goes ? GOING_FAST : TURNS_FAST)));
    }
    this.hurry(Math.sqrt(this.vx * this.vx + this.vz * this.vz), dt);
    this.x = x;
    this.z = z;
    this.shown = true;
  }

  /** Seen to go this fast now, m/s. */
  hurry(speed: number, dt: number): void {
    this.speed = speed;
    this.pace += (speed - this.pace) * frame(dt).pace;
  }

  /** Their feet on the ground `height` tells: a step up or down takes a moment, somebody put elsewhere doesn't. */
  stand(height: (x: number, z: number) => number, dt: number): void {
    if (!this.afoot) return;
    if (this.x !== this.groundX || this.z !== this.groundZ) {
      this.groundX = this.x;
      this.groundZ = this.z;
      this.ground = height(this.x, this.z);
    }
    const off = this.ground - this.y;
    if (off !== 0) this.y = Math.abs(off) > 0.2 || Math.abs(off) < 1e-4 ? this.ground : this.y + off * frame(dt).stand;
  }

  /** At once, as somebody lies whom something else has moved. */
  lies(x: number, z: number, yaw: number): void {
    this.x = this.wasX = x;
    this.z = this.wasZ = z;
    this.yaw = this.faces = yaw;
    this.vx = this.vz = this.speed = this.pace = 0;
    this.shown = true;
  }
}
