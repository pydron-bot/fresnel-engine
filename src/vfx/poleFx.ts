/**
 * Poles a car knocked down, drawn — 1:1 port of Original Curbside's `render/poleFx.ts`.
 *
 * The standing prop is hidden and a copy of it topples about its foot the way it was hit (`toppleAngle`: 0.75 s,
 * quickening, a 0.5 s damped bounce), its foot sliding 0.5 m on and the pole turning about itself so a lamp's arm
 * lands on its side; it lands with a puff of dust (a lamp's head popping in sparks) and lies there, dark, until the
 * pole stands back up. A lamp's light goes out with it: its head is put out in the shaders' street light
 * (`setLampsOut`, the `uOutLamps` uniform: past 8 lying lamps, the 8 nearest the view); a traffic light's lens glows
 * go (`setSignalDown`). The copies are dynamic instances in the props' own batches (no extra draw call).
 */
import * as THREE from 'three/webgpu';
import type { GroundRect } from '../world/knockables';
import { LAMP_ARM } from '../world/lampField';
import { TOPPLE_TIME, toppleAngle, type PoleItem } from '../world/poles';
import { OUT_LAMP_SLOTS, setLampsOut } from '../world/worldLight';
import type { KnockProps } from './knockFx';
import type { StreetEffects } from './streetEffects';

/** How long each pole is from foot to tip, m (a lamp's head at 5.9 m, a signal's top at 4.2). */
export const POLE_LENGTH: Readonly<Record<string, number>> = { streetlamp: 6, traffic_light: 4.4 };
/** The snapped foot slides on this far the way it falls, m. */
export const POLE_SLIDE = 0.5;

interface Fallen {
  item: PoleItem;
  dx: number;
  dz: number;
  /** How far it turns about itself as it falls (so an arm lands on its side, not pointing at the sky), radians. */
  twist: number;
  age: number;
  landed: boolean;
  /** A lamp: where its head hung (its light is out). */
  lamp: boolean;
  hx: number;
  hz: number;
}

/** The self-twist that lays a pole facing `heading` on its side when it falls toward (dx, dz) (whichever way round is nearer). */
export function poleTwist(heading: number, dx: number, dz: number): number {
  let twist = wrapAngle(Math.atan2(dz, -dx) - heading);
  if (Math.abs(twist) > Math.PI / 2) twist = wrapAngle(twist + Math.PI);
  return twist;
}

export class PoleFx {
  private readonly down: Fallen[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly qYaw = new THREE.Quaternion();
  private readonly qTilt = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1, 1, 1);
  /** Heads whose light is out, x, z pairs (setLampsOut). */
  readonly out = new Float32Array(OUT_LAMP_SLOTS * 2);
  /** How many of `out` are in use. */
  outCount = 0;
  /** Lamps lying: more than OUT_LAMP_SLOTS, and the ones nearest the view are put out each frame. */
  private lamps = 0;
  private worst = 0;
  private worstD = -1;

  constructor(
    private readonly props: KnockProps,
    private readonly effects: StreetEffects,
    /** A traffic light's lens glows off / on (none on maps without signal poles). */
    private readonly setSignalDown: (id: number, down: boolean) => void = () => {},
    /** Writes the out-lamps to the shaders (tests pass their own). */
    private readonly writeOut: (heads: Float32Array, n: number) => void = setLampsOut,
  ) {}

  /** Poles lying now. */
  get count(): number {
    return this.down.length;
  }

  /** Is the lamp whose head hung at (x, z) lying? (All of them, not only those put out in the shaders.) */
  lampDown(x: number, z: number): boolean {
    if (this.lamps > 0) for (const f of this.down) if (f.lamp && Math.abs(f.hx - x) < 0.1 && Math.abs(f.hz - z) < 0.1) return true;
    return false;
  }

  /** `item` was knocked down, falling toward (dx, dz) (a unit vector). */
  topple(item: PoleItem, dx: number, dz: number): void {
    this.props.knock(item.id);
    const lamp = item.kind === 'streetlamp';
    const hx = item.x + Math.sin(item.heading) * LAMP_ARM;
    const hz = item.z + Math.cos(item.heading) * LAMP_ARM;
    this.down.push({ item, dx, dz, twist: poleTwist(item.heading, dx, dz), age: 0, landed: false, lamp, hx, hz });
    // Snapped at the foot: metal shearing, a little dust.
    this.effects.sparks(item.x, 0.5, item.z, 10, 3, 9, dx, dz);
    this.effects.dustRing(item.x, item.z, 6, 0.4, 2);
    if (lamp) {
      this.lamps++;
      this.lightsOut(item.x, item.z);
    } else if (item.kind === 'traffic_light') this.setSignalDown(item.id, true);
  }

  /** `item` stands back up (out of view a while, or a fresh run). */
  lift(item: PoleItem): void {
    const i = this.down.findIndex((f) => f.item.id === item.id);
    if (i < 0) return;
    const f = this.down[i];
    this.down.splice(i, 1);
    this.props.restore(item.id);
    if (f.lamp) {
      this.lamps--;
      this.lightsOut(f.item.x, f.item.z);
    } else if (f.item.kind === 'traffic_light') this.setSignalDown(f.item.id, false);
  }

  /** Per frame, between the props' beginDynamic() and endDynamic(): the falls and the lying copies. */
  update(dt: number, view: GroundRect, groundAt?: (x: number, z: number) => number): void {
    dt = Math.min(0.1, Math.max(0, dt));
    if (this.lamps > OUT_LAMP_SLOTS) this.lightsOut((view.minX + view.maxX) / 2, (view.minZ + view.maxZ) / 2);
    for (let i = 0; i < this.down.length; i++) {
      const f = this.down[i];
      const k = f.item;
      f.age += dt;
      const len = POLE_LENGTH[k.kind] ?? 5;
      if (!f.landed && f.age >= TOPPLE_TIME) {
        f.landed = true;
        const tx = k.x + f.dx * (len + POLE_SLIDE);
        const tz = k.z + f.dz * (len + POLE_SLIDE);
        this.effects.dustRing(tx, tz, 8, 0.6, 2.8);
        if (f.lamp) this.effects.sparks(tx, 0.3, tz, 12, 2, 6, 0, 0);
      }
      if (k.x < view.minX - len - 4 || k.x > view.maxX + len + 4 || k.z < view.minZ - len - 4 || k.z > view.maxZ + len + 4) continue;
      this.fallenMatrix(f, this.m, groundAt ? groundAt(k.x, k.z) : 0);
      this.props.addMatrix(k.kind, this.m);
    }
  }

  /** Turned to its heading, then tipped about its foot toward (dx, dz): about up × (dx, 0, dz). */
  private fallenMatrix(f: Fallen, out: THREE.Matrix4, y: number): THREE.Matrix4 {
    const k = f.item;
    const fall = Math.min(1, f.age / TOPPLE_TIME);
    const slide = POLE_SLIDE * fall;
    this.qYaw.setFromAxisAngle(this.up, k.heading + f.twist * fall);
    this.qTilt.setFromAxisAngle(this.axis.set(f.dz, 0, -f.dx), toppleAngle(f.age));
    this.qTilt.multiply(this.qYaw);
    return out.compose(this.p.set(k.x + f.dx * slide, y, k.z + f.dz * slide), this.qTilt, this.s);
  }

  /** The lying copy of pole `id` now (tests), or null. */
  matrixOf(id: number, out = new THREE.Matrix4()): THREE.Matrix4 | null {
    const f = this.down.find((d) => d.item.id === id);
    return f ? this.fallenMatrix(f, out, 0) : null;
  }

  /** Put out the lying lamps' heads: all of them, or past OUT_LAMP_SLOTS the ones nearest (x, z). Allocates nothing. */
  private lightsOut(x: number, z: number): void {
    const out = this.out;
    let n = 0;
    for (const f of this.down) {
      if (!f.lamp) continue;
      if (n < OUT_LAMP_SLOTS) {
        out[n * 2] = f.hx;
        out[n * 2 + 1] = f.hz;
        if (++n === OUT_LAMP_SLOTS) this.findFarthest(x, z);
        continue;
      }
      if ((f.hx - x) ** 2 + (f.hz - z) ** 2 >= this.worstD) continue;
      out[this.worst * 2] = f.hx;
      out[this.worst * 2 + 1] = f.hz;
      this.findFarthest(x, z);
    }
    this.outCount = n;
    this.writeOut(out, n);
  }

  /** The slot in `out` farthest from (x, z) into worst / worstD (its distance squared). */
  private findFarthest(x: number, z: number): void {
    this.worst = 0;
    this.worstD = -1;
    for (let i = 0; i < OUT_LAMP_SLOTS; i++) {
      const d = (this.out[i * 2] - x) ** 2 + (this.out[i * 2 + 1] - z) ** 2;
      if (d > this.worstD) {
        this.worstD = d;
        this.worst = i;
      }
    }
  }
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
