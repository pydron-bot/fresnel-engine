/**
 * People in the water and people being carried (`src/assets/humanoid/afloat.ts`): poses worked out every frame from the
 * thing that moves them, where a baked clip would know nothing of it. {@link HumanoidSwimmer} swims with the head up,
 * treads water and waves; {@link HumanoidSitter} sits on a seat that heaves, and holds on; {@link HumanoidHandover}
 * takes a body from whatever it was doing to the next thing without a jump.
 */
import * as THREE from 'three';
import { seatedFoot, type ClimbSeat } from './climb';
import { bendBack, footTurn, handTurn, HumanoidFrame, type HumanoidPoint } from './moves';
import { HumanoidStance, type HumanoidPuppet, type HumanoidStanceLimb } from './stance';

const smooth = THREE.MathUtils.smoothstep;
const D2R = Math.PI / 180;
const V = new THREE.Vector3(), W = new THREE.Vector3(), Q = new THREE.Quaternion(), R = new THREE.Quaternion(), E = new THREE.Euler(), M = new THREE.Matrix4();
const back: [number, number, number] = [0, 0, 0], head: [number, number, number] = [0, 0, 0];
const along: [number, number, number] = [0, 0, 0], face: [number, number, number] = [0, 0, 0];
const put = (o: [number, number, number], x: number, y: number, z: number): HumanoidPoint => {
  o[0] = x;
  o[1] = y;
  o[2] = z;
  return o;
};

const UPRIGHT = new THREE.Quaternion();

/** Swims, treads water and waves. Feed it where the body is and how fast it goes; it does the rest. */
export class HumanoidSwimmer {
  /** The hand that came down on the water this frame: a splash, for whoever draws those. */
  struck: 'L' | 'R' | null = null;
  readonly hand = new THREE.Vector3();
  private stroke: number;
  private crawl = 0;
  /** Strokes a second. */
  private rate = 0.4;
  private wave = 0;

  /** `seed` keeps two people from swimming in step. */
  constructor(private readonly p: HumanoidPuppet, seed = 0) {
    this.stroke = seed % 1;
  }

  /** `yaw` is the heading, `surface` the water's height there, `speed` m/s through it; `waving` 0 … 1. */
  pose(dt: number, x: number, z: number, surface: number, yaw: number, speed: number, waving: number, out: HumanoidStance): void {
    const k = this.p.scale, ease = 1 - Math.exp(-dt * 4);
    this.crawl += (smooth(speed, 0.35, 1.1) - this.crawl) * ease;
    this.wave += (waving * (1 - this.crawl) - this.wave) * ease;
    const c = this.crawl, before = this.stroke;
    this.rate += (0.42 + 0.28 * Math.min(2.6, speed) - this.rate) * (1 - Math.exp(-dt * 3));
    this.stroke = (this.stroke + dt * this.rate) % 1;
    const ph = this.stroke * Math.PI * 2, roll = Math.sin(ph + 0.6) * 15 * c;
    out.turn.setFromEuler(E.set((12 + 50 * c) * D2R, yaw, roll * D2R, 'YXZ'));
    out.hips.set(x, surface + (-0.44 + 0.2 * c + Math.sin(ph) * 0.02) * k, z);
    bendBack(out, put(back, 3 - 12 * c, Math.sin(ph) * 6 * c, 0), put(head, -10 - 36 * c, 0, -roll * 0.6));
    out.looking = 0;

    // Arms go round about the shoulders, in the heading's frame.
    R.setFromEuler(E.set(0, yaw, 0));
    W.set(0, this.p.shoulderHeight, 0).applyQuaternion(out.turn).add(out.hips);
    for (const side of ['L', 'R'] as const) {
      const s = side === 'L' ? 1 : -1, a = ph + (s > 0 ? 0 : Math.PI), u = Math.cos(a), v = Math.sin(a), under = Math.max(0, v), over = Math.max(0, -v);
      const arm = out[side === 'L' ? 'armL' : 'armR'], w = side === 'R' ? this.wave : 0;
      // The crawl: ahead and in, down and back under them, out by the hip and over.
      const cx = s * (0.19 + 0.12 * over), cy = 0.2 * over - 0.42 * under - 0.04, cz = 0.1 + 0.42 * u;
      // Treading: both hands sweep out and in just under the surface.
      const tx = s * (0.36 + 0.13 * Math.cos(ph * 1)), ty = -0.14 + 0.03 * Math.sin(ph * 2), tz = 0.27 + 0.06 * Math.sin(ph);
      const wx = -0.2 + 0.17 * Math.sin(ph * 2), wy = 0.52, wz = 0.06;
      const mix = (a0: number, b0: number, c0: number): number => (a0 + (b0 - a0) * c) * (1 - w) + c0 * w;
      arm.at.set(mix(tx, cx, wx), mix(ty, cy, wy), mix(tz, cz, wz)).multiplyScalar(k).applyQuaternion(R).add(W);
      handTurn(side, put(along, mix(s * 0.55, 0, 0), mix(0, -0.3 - 0.6 * under, 1), mix(0.8, 1 - 0.5 * under, 0.1)), put(face, mix(0, 0, 0), mix(-1, -0.8, 0), mix(0, -0.6 * under, 1)), arm.turn).premultiply(R);
      arm.pole.set(mix(s * 0.6, s * (0.9 - 0.3 * over), -0.6), mix(-0.8, 0.2 + 0.9 * over, -0.6), mix(-0.3, -0.3, -0.2)).applyQuaternion(R);
      arm.hold = 0;
      this.leg(out[side === 'L' ? 'legL' : 'legR'], s, ph + (s > 0 ? 0 : Math.PI), out);
    }
    // Down comes a hand where the arc turns from over the water to under it.
    this.struck = null;
    const wrapped = this.stroke < before;
    if (c > 0.5 && (wrapped || (before < 0.5 && this.stroke >= 0.5))) {
      this.struck = wrapped ? 'L' : 'R';
      this.hand.copy(out[this.struck === 'L' ? 'armL' : 'armR'].at);
    }
  }

  private leg(l: HumanoidStanceLimb, s: number, ph: number, out: HumanoidStance): void {
    const c = this.crawl, k = this.p.scale;
    const x = s * (0.2 - 0.1 * c) + s * 0.05 * Math.cos(ph) * (1 - c), y = -0.66 - 0.2 * c + 0.07 * Math.sin(ph) * (1 - c), z = 0.12 * (1 - c) + 0.15 * Math.cos(ph) * (1 - c) + 0.13 * Math.sin(ph * 3) * c;
    l.at.set(x, y, z).multiplyScalar(k).applyQuaternion(out.turn).add(out.hips);
    footTurn(put(along, 0, -0.75 - 0.2 * c, 0.6 - 0.4 * c), put(face, 0, 0.6, 0.8), l.turn).premultiply(out.turn);
    l.pole.set(0.3 * s, 0, 1).applyQuaternion(out.turn);
    l.hold = 0;
  }
}

/** Somebody sitting on something that moves: leans into it, takes hold when it gets rough, looks about. */
export class HumanoidSitter {
  /** 0 … 1: how hard they are holding on. */
  brace = 0;
  private readonly last = new THREE.Vector3();
  private readonly speed = new THREE.Vector3();
  private seen = false;
  private leanX = 0;
  private leanZ = 0;
  private rateX = 0;
  private rateZ = 0;
  private rough = 0;
  private readonly grip = { L: 1, R: 1 };
  private clock: number;
  private glance = 0;
  private glanceYaw = 0;
  private glancePitch = 0;
  private n: number;

  constructor(private readonly p: HumanoidPuppet, seed = 0) {
    this.clock = seed * 7.3;
    this.n = Math.floor(seed * 1000) + 1;
    this.glance = 1 + this.random() * 3;
  }

  private random(): number {
    const s = Math.sin(++this.n * 127.1) * 43758.5453;
    return s - Math.floor(s);
  }

  /** Just sat down, or put there: whatever moved before is forgotten. */
  settle(): void {
    this.seen = false;
    this.leanX = this.leanZ = this.rateX = this.rateZ = this.rough = 0;
    this.grip.L = this.grip.R = 1;
  }

  /** `frame` is the seat's. `watch`: something in the world worth looking at, now and then. */
  pose(dt: number, frame: HumanoidFrame, seat: ClimbSeat, out: HumanoidStance, watch: THREE.Vector3 | null = null): void {
    const k = this.p.scale;
    this.clock += dt;
    V.setFromMatrixPosition(frame.matrix);
    if (!this.seen || dt <= 0) {
      if (!this.seen) this.speed.set(0, 0, 0);
      this.last.copy(V);
      this.seen = true;
    }
    if (dt > 0) {
      // What the seat does to them, felt in its own frame: the push they lean against and the tilt they sit upright on.
      W.subVectors(V, this.last).multiplyScalar(1 / dt);
      if (W.distanceTo(this.speed) > 12) this.speed.copy(W);
      const ease = 1 - Math.exp(-dt * 9);
      const ax = (W.x - this.speed.x) * 9, ay = (W.y - this.speed.y) * 9, az = (W.z - this.speed.z) * 9;
      this.speed.lerp(W, ease);
      this.last.copy(V);
      W.set(ax, ay, az).clampLength(0, 14).applyQuaternion(Q.copy(frame.turn).invert());
      V.set(0, 1, 0).applyQuaternion(Q);
      this.rough += (Math.min(1, (Math.abs(ax) + Math.abs(ay) * 0.7 + Math.abs(az)) / 7 + (1 - V.y) * 3) - this.rough) * (1 - Math.exp(-dt * (W.length() > 5 ? 6 : 0.5)));
      const wantX = THREE.MathUtils.clamp(V.z * 0.62 - W.z * 0.035 + Math.max(0, W.y) * 0.022, -0.35, 0.5);
      const wantZ = THREE.MathUtils.clamp(-V.x * 0.62 + W.x * 0.035, -0.4, 0.4);
      const h = Math.min(dt, 1 / 30);
      this.rateX += ((wantX - this.leanX) * 70 - this.rateX * 9) * h;
      this.rateZ += ((wantZ - this.leanZ) * 70 - this.rateZ * 9) * h;
      this.leanX += this.rateX * h;
      this.leanZ += this.rateZ * h;
      this.brace += (this.rough - this.brace) * Math.min(1, dt * 3);
      // One hand lets go after the other once it has been quiet; both go back in a hurry.
      const tight = this.rough > 0.42, loose = this.rough < 0.2;
      if (tight) {
        this.grip.L = Math.min(1, this.grip.L + dt * 3.4);
        this.grip.R = Math.min(1, this.grip.R + dt * 3);
      } else if (loose) {
        this.grip.R = Math.max(0, this.grip.R - dt * 0.9);
        if (this.grip.R < 0.3) this.grip.L = Math.max(0, this.grip.L - dt * 0.9);
      }
      this.glance -= dt;
      if (this.glance <= 0) {
        this.glance = 1.6 + this.random() * 3.6;
        const away = this.random() < 0.72;
        this.glanceYaw = away ? (this.random() - 0.5) * 1.9 : 0;
        this.glancePitch = away ? (this.random() - 0.65) * 0.5 : 0.18;
      }
    }

    const breath = Math.sin(this.clock * 1.7) * 0.8, hunch = 9 + this.brace * 9;
    out.turn.setFromEuler(E.set(this.leanX * 0.35 - 0.03, 0, this.leanZ * 0.35, 'YXZ')).premultiply(frame.turn);
    out.hips.set(0, 0.1 * k, -0.02).applyMatrix4(frame.matrix);
    const fx = this.leanX * 45, fz = this.leanZ * 45;
    bendBack(out, put(back, hunch + breath + fx, 0, fz), put(head, -hunch * 0.55 - fx * 0.7, 0, -fz * 0.8));
    // Straight ahead is a place too, so that a look never comes and goes with a jerk.
    const near = watch && this.glance > 2.2 ? watch : null;
    if (near) out.look.copy(near);
    else out.look.set(Math.sin(this.glanceYaw) * 6, 0.65 - Math.sin(this.glancePitch) * 6, Math.cos(this.glanceYaw) * 6).applyMatrix4(frame.matrix);
    out.looking = 0.8;

    this.p.frame('hips', out, M);
    R.setFromRotationMatrix(M.extractRotation(M));
    this.p.frame('hips', out, M);
    for (const side of ['L', 'R'] as const) {
      const s = side === 'L' ? 1 : -1, foot = seatedFoot(this.p, seat, side), down = foot[1] <= seat.floor + 1e-3;
      const leg = out[side === 'L' ? 'legL' : 'legR'], arm = out[side === 'L' ? 'armL' : 'armR'];
      // Feet that don't reach swing a little.
      leg.at.set(foot[0], foot[1], foot[2] + (down ? 0 : (this.leanX * 0.5 + Math.sin(this.clock * 2.1 + s) * 0.02) * k)).applyMatrix4(frame.matrix);
      footTurn(put(along, 0.15 * s, down ? 0 : -0.25, 1), put(face, 0, 1, 0), leg.turn).premultiply(frame.turn);
      leg.pole.set(0.12 * s, 0.3, 1).applyQuaternion(frame.turn);
      leg.hold = down ? 1 : 0;

      const g = smooth(this.grip[side], 0, 1), up = Math.sin(g * Math.PI) * 0.06;
      V.set(s * 0.27 * k, 0.025 + up, seat.edge - 0.05).applyMatrix4(frame.matrix);
      W.set(s * 0.135, 0.085, 0.27).applyMatrix4(M);
      arm.at.lerpVectors(W, V, g);
      handTurn(side, put(along, 0.25 * s, -0.35, 1), put(face, 0, -1, -0.35), arm.turn).premultiply(frame.turn);
      handTurn(side, put(along, -0.3 * s, -0.1, 1), put(face, 0, -1, 0), Q).premultiply(R);
      arm.turn.slerp(Q, 1 - g);
      arm.pole.set(s * (0.6 + 0.2 * (1 - g)), -0.1 - 0.3 * (1 - g), -1 + 0.5 * (1 - g)).applyQuaternion(frame.turn);
      arm.hold = g > 0.999 ? 0.8 : 0;
    }
  }
}

/**
 * From one thing to the next. Whatever the body did last is remembered in the frame of what carries it, goes on at the
 * speed it had, and gives way to the new stance over a moment.
 */
export class HumanoidHandover {
  private readonly was = new HumanoidStance();
  private readonly now = new HumanoidStance();
  private readonly drift = new THREE.Vector3();
  private length = 0;
  private t = 0;

  get busy(): boolean {
    return this.t < this.length;
  }

  /** From `stance`, carried by `frame`, moving at `drift` (world, m/s, against the frame) over `seconds`. */
  start(stance: HumanoidStance, frame: HumanoidFrame, seconds: number, drift?: THREE.Vector3): void {
    this.was.carry(stance, frame, WORLD);
    this.drift.copy(drift ?? ZERO).applyQuaternion(Q.copy(frame.turn).invert());
    this.length = seconds;
    this.t = 0;
  }
  stop(): void {
    this.t = this.length;
  }

  /** `out` holds the new stance and receives the mixture. */
  apply(dt: number, frame: HumanoidFrame, out: HumanoidStance): void {
    if (!this.busy) return;
    this.t += dt;
    const k = Math.min(1, this.t / this.length);
    if (k >= 1) return;
    this.now.carry(this.was, WORLD, frame);
    this.now.shift(V.copy(this.drift).multiplyScalar(this.t).applyQuaternion(frame.turn));
    out.mix(this.now, out, k * k * k * (k * (k * 6 - 15) + 10));
  }
}
const WORLD = new HumanoidFrame().set(new THREE.Vector3(), UPRIGHT);
const ZERO = new THREE.Vector3();
