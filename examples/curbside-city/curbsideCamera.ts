/**
 * Exact 1:1 Port of Original Curbside's Near-Overhead Velocity-Lead Camera (`CurbsideCameraRig`):
 *  - Looks almost straight down with subtle parallax tilt (`tilt = 0.12`, screen-up = world `-Z`)
 *  - Portrait phone FOV (`62°`) vs landscape (`45°`) so mobile never feels cramped
 *  - Smooth speed zoom (`26m -> 58m` driving, `18m -> 25m` on foot) + north/south `verticalClimb`
 *  - Per-axis soft-clamped velocity look-ahead (`LEAD_CAR` / `LEAD_FOOT`) + velocity feed-forward (zero lag!)
 *  - Trauma² smooth shake + directional impact spring kick + FOV crash punch!
 */
import * as THREE from 'three/webgpu';

export interface CurbsideLeadSettings {
  seconds: number;
  maxX: number;
  maxZ: number;
  maxZDown?: number;
}

export const CURBSIDE_LEAD_CAR: CurbsideLeadSettings = {
  seconds: 1.25,
  maxX: 0.38,
  maxZ: 0.34,
  maxZDown: 0.2,
};

export const CURBSIDE_LEAD_FOOT: CurbsideLeadSettings = {
  seconds: 0.45,
  maxX: 0.22,
  maxZ: 0.28,
  maxZDown: 0.2,
};

const DEG = Math.PI / 180;

/** How fast the camera closes on its target, 1/s (the original's `followRate`; Settings → Handling scales it). */
export const CURBSIDE_FOLLOW_RATE = 6;

function softClamp(v: number, limit: number): number {
  if (limit <= 1e-6) return 0;
  return limit * Math.tanh(v / limit);
}

function smoothNoise(t: number, seed: number): number {
  return (
    Math.sin(t * 17.3 + seed * 11.7) * 0.55 +
    Math.sin(t * 31.1 + seed * 23.3) * 0.3 +
    Math.cos(t * 47.9 + seed * 7.1) * 0.15
  );
}

class DampedSpring {
  value = 0;
  vel = 0;
  constructor(readonly stiffness: number, readonly damping: number) {}
  kick(dv: number): void { this.vel += dv; }
  step(dt: number): void {
    const a = -this.stiffness * this.value - this.damping * this.vel;
    this.vel += a * dt;
    this.value += this.vel * dt;
  }
  reset(): void { this.value = 0; this.vel = 0; }
}

/** {@link CurbsideCameraRig.carry}. */
export interface CameraCarry {
  x: number;
  z: number;
  height: number;
  leadX: number;
  leadZ: number;
  trauma: number;
  noiseTime: number;
  springs: number[][];
  angled: { pitch: number; fov: number } | null;
}

export class CurbsideCameraRig {
  private x = 0;
  private z = 0;
  private height = 28;
  private leadX = 0;
  private leadZ = 0;
  private lead: CurbsideLeadSettings = CURBSIDE_LEAD_CAR;
  private baseFov = 45;
  private trauma = 0;
  private noiseTime = 0;
  private readonly kickX = new DampedSpring(150, 13);
  private readonly kickZ = new DampedSpring(150, 13);
  private readonly fovSpring = new DampedSpring(170, 16);

  minHeight = 26;
  maxHeight = 58;
  heightPerSpeed = 1.05;
  verticalClimb = 0.2;
  /** 6.6.2: the original's 0.12 (the port had 0.16: the view sat a third further back, the car lower on screen). */
  tilt = 0.12;
  followRate = CURBSIDE_FOLLOW_RATE;
  zoomRate = 1.6;
  leadRate = 2.2;
  shakeOffset = 0.045;
  shakeRoll = 1.8 * DEG;
  /** Optional steeper pitch override (e.g. `{ pitch: 0.78, fov: 42 }` for 45° inspection). */
  angled: { pitch: number; fov: number } | null = null;

  constructor(private readonly camera: THREE.PerspectiveCamera) {
    this.resize(camera.aspect);
  }

  get focusX(): number { return this.x; }
  get focusZ(): number { return this.z; }
  get currentHeight(): number { return this.height; }

  setDrivingMode(driving: boolean): void {
    if (driving) {
      this.minHeight = 26;
      this.maxHeight = 58;
      this.lead = CURBSIDE_LEAD_CAR;
    } else {
      this.minHeight = 19;
      this.maxHeight = 26;
      this.lead = CURBSIDE_LEAD_FOOT;
    }
  }

  resize(aspect: number): void {
    this.baseFov = aspect < 1 ? 62 : 45;
  }

  addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + Math.max(0, amount));
  }

  kick(dirX: number, dirZ: number, metres: number): void {
    const len = Math.hypot(dirX, dirZ);
    if (len < 1e-6 || metres <= 0) return;
    const v = metres * Math.sqrt(this.kickX.stiffness) * 1.6;
    this.kickX.kick((dirX / len) * v);
    this.kickZ.kick((dirZ / len) * v);
  }

  punchFov(degrees: number): void {
    this.fovSpring.kick(-degrees * Math.sqrt(this.fovSpring.stiffness) * 2.4);
  }

  snapTo(x: number, z: number, height?: number): void {
    this.x = x;
    this.z = z;
    if (height !== undefined) this.height = height;
    this.leadX = 0;
    this.leadZ = 0;
    this.kickX.reset();
    this.kickZ.reset();
    this.fovSpring.reset();
    this.trauma = 0;
    this.apply();
  }

  /** The view as it is, to go on from in another rig ({@link carryOn}): where, how high, and everything still settling. */
  carry(): CameraCarry {
    return {
      x: this.x, z: this.z, height: this.height, leadX: this.leadX, leadZ: this.leadZ, trauma: this.trauma, noiseTime: this.noiseTime,
      springs: [this.kickX, this.kickZ, this.fovSpring].map((s) => [s.value, s.vel]), angled: this.angled ? { ...this.angled } : null,
    };
  }

  /**
   * Go on from `c`, `dx`, `dz` away (the same view on a road that goes on elsewhere). The camera itself waits for the
   * next `update`: while the view is another rig's, it is that one's to move.
   */
  carryOn(c: CameraCarry, dx = 0, dz = 0): void {
    this.x = c.x + dx;
    this.z = c.z + dz;
    this.height = c.height;
    this.leadX = c.leadX;
    this.leadZ = c.leadZ;
    this.trauma = c.trauma;
    this.noiseTime = c.noiseTime;
    this.angled = c.angled;
    [this.kickX, this.kickZ, this.fovSpring].forEach((s, i) => ([s.value, s.vel] = c.springs[i]));
  }

  update(dt: number, targetX: number, targetZ: number, vx: number, vz: number): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const speed = Math.hypot(vx, vz);
    let wantHeight = Math.min(this.maxHeight, this.minHeight + speed * this.heightPerSpeed);
    if (speed > 1) {
      wantHeight += (wantHeight - this.minHeight) * ((this.verticalClimb * vz * vz) / (speed * speed));
    }
    this.height += (wantHeight - this.height) * (1 - Math.exp(-this.zoomRate * safeDt));

    const aspect = this.camera.aspect || 1;
    this.baseFov = aspect < 1 ? 62 : 45;
    const halfH = this.height * Math.tan((this.baseFov * DEG) / 2);
    const halfW = halfH * aspect;
    const l = this.lead;
    const wantX = softClamp(vx * l.seconds, halfW * l.maxX);
    const wantZ = softClamp(vz * l.seconds, halfH * (vz > 0 ? (l.maxZDown ?? l.maxZ) : l.maxZ));
    const lk = 1 - Math.exp(-this.leadRate * safeDt);
    this.leadX += (wantX - this.leadX) * lk;
    this.leadZ += (wantZ - this.leadZ) * lk;

    // Velocity feed-forward + exponential close so camera never lags behind a fast car!
    this.x += vx * safeDt;
    this.z += vz * safeDt;
    const follow = 1 - Math.exp(-this.followRate * safeDt);
    this.x += (targetX + this.leadX - this.x) * follow;
    this.z += (targetZ + this.leadZ - this.z) * follow;

    this.trauma = Math.max(0, this.trauma - 1.5 * safeDt);
    this.noiseTime += safeDt;
    this.kickX.step(safeDt);
    this.kickZ.step(safeDt);
    this.fovSpring.step(safeDt);
    this.apply();
  }

  private apply(): void {
    let h = this.height;
    let back = h * this.tilt;
    if (this.angled) {
      const dist = (h * Math.tan((this.baseFov * DEG) / 2)) / Math.tan((this.angled.fov * DEG) / 2);
      back = dist * Math.sin(this.angled.pitch);
      h = dist * Math.cos(this.angled.pitch);
    }
    const shake = this.trauma * this.trauma;
    const amp = shake * h * this.shakeOffset;
    const jx = amp * smoothNoise(this.noiseTime, 1) + this.kickX.value;
    const jz = amp * smoothNoise(this.noiseTime, 2) + this.kickZ.value;

    this.camera.position.set(this.x + jx, h, this.z + jz + back);
    const roll = shake * this.shakeRoll * smoothNoise(this.noiseTime * 0.8, 3);
    this.camera.up.set(Math.sin(roll), 0, -Math.cos(roll));
    this.camera.lookAt(this.x + jx, 0, this.z + jz);

    const fov = (this.angled ? this.angled.fov : this.baseFov) + this.fovSpring.value;
    if (Math.abs(fov - this.camera.fov) > 0.05) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
