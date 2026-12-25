/**
 * Falling off a boat (`Overboard`): out of whatever they were doing through the air, under, up again, and swimming.
 * One body, posed frame by frame like everything in `boatBoarding.ts`; the player and any helmsman fall the same way.
 */
import * as THREE from 'three';
import { HumanoidFrame, HumanoidHandover, HumanoidStance, HumanoidSwimmer, type HumanoidPuppet } from '../../src/kits/characters/index';

const G = 9.81, Q = new THREE.Quaternion(), V = new THREE.Vector3();

/** How long somebody `height` m over the water is in the air when they leave with `vy` m/s upward, s. */
export const airTime = (height: number, vy: number): number => (vy + Math.sqrt(Math.max(0, vy * vy + 2 * G * Math.max(0, height)))) / G;

export class Overboard {
  readonly stance = new HumanoidStance();
  /** Where they swim, once they do. */
  readonly at = new THREE.Vector3();
  yaw = 0;
  /** In the water. */
  wet = false;
  /** Seconds since they went in. */
  swum = 0;
  private readonly swimmer: HumanoidSwimmer;
  private readonly handover = new HumanoidHandover();
  private readonly world = new HumanoidFrame().set(new THREE.Vector3(), new THREE.Quaternion());
  private readonly from = new HumanoidFrame();
  private readonly now = new HumanoidFrame();
  private readonly start0 = new HumanoidStance();
  private readonly flail = new HumanoidStance();
  private readonly v = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private t = 0;

  constructor(private readonly puppet: HumanoidPuppet, seed = 0) {
    this.swimmer = new HumanoidSwimmer(puppet, seed);
  }

  /** Thrown out of `stance` at this speed (world, m/s). */
  throw(stance: HumanoidStance, vx: number, vy: number, vz: number): void {
    this.stance.copy(stance);
    this.start0.copy(stance);
    this.from.set(stance.hips, stance.turn);
    this.at.copy(stance.hips);
    this.v.set(vx, vy, vz);
    this.yaw = Math.hypot(vx, vz) > 0.1 ? Math.atan2(vx, vz) : 0;
    this.axis.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.wet = false;
    this.t = this.swum = 0;
  }
  /** In the water from the start. */
  swim(x: number, z: number, yaw: number): void {
    this.at.set(x, 0, z);
    this.yaw = yaw;
    this.v.set(0, 0, 0);
    this.wet = true;
    this.swum = 10;
    this.handover.stop();
  }

  /** One frame. `speed`: how fast they swim along `yaw` once they are up; true in the frame they hit the water. */
  update(dt: number, water: (x: number, z: number) => number, speed = 0, waving = 0): boolean {
    this.t += dt;
    if (!this.wet) {
      const { at, v } = this;
      at.addScaledVector(v, dt);
      at.y -= 0.5 * G * dt * dt;
      v.y -= G * dt;
      this.fly();
      if (at.y > water(at.x, at.z) - 0.1) return false;
      this.wet = true;
      this.swum = 0;
      // On down and forward for a moment with what is left of the speed, then up into the first stroke.
      this.handover.start(this.stance, this.world, 1.1, V.set(v.x * 0.45, Math.max(-2.2, v.y * 0.4), v.z * 0.45));
      v.multiplyScalar(0.3);
      v.y = 0;
      return true;
    }
    this.swum += dt;
    const drag = Math.exp(-2.2 * dt), go = speed * THREE.MathUtils.smoothstep(this.swum, 1, 2);
    this.v.x *= drag;
    this.v.z *= drag;
    this.at.x += (this.v.x + Math.sin(this.yaw) * go) * dt;
    this.at.z += (this.v.z + Math.cos(this.yaw) * go) * dt;
    this.at.y = water(this.at.x, this.at.z);
    this.swimmer.pose(dt, this.at.x, this.at.z, this.at.y, this.yaw, go, waving, this.stance);
    this.handover.apply(dt, this.world, this.stance);
    return false;
  }

  /** Head over heels, arms and legs out for something to hold on to. */
  private fly(): void {
    const { at, flail: f } = this, k = this.puppet.scale;
    Q.setFromAxisAngle(this.axis, Math.min(2.4, this.t * 2.6)).multiply(this.from.turn);
    this.now.set(at, Q);
    this.stance.carry(this.start0, this.from, this.now);
    f.copy(this.stance);
    const swing = Math.sin(this.t * 9);
    for (const [arm, leg, s] of [[f.armL, f.legL, 1], [f.armR, f.legR, -1]] as const) {
      arm.at.set(s * (0.55 + 0.08 * swing), 0.72 + 0.16 * swing * s, 0.22).multiplyScalar(k).applyQuaternion(Q).add(at);
      arm.pole.set(s * 0.4, -0.6, -0.7).applyQuaternion(Q);
      leg.at.set(s * 0.2, -0.66, 0.22 * swing * s + 0.08).multiplyScalar(k).applyQuaternion(Q).add(at);
      leg.pole.set(s * 0.2, 0, 1).applyQuaternion(Q);
      arm.hold = leg.hold = 0;
    }
    this.stance.mix(this.stance, f, THREE.MathUtils.smoothstep(this.t, 0, 0.35));
  }
}
