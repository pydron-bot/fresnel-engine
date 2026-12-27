/** How the toy car drives over a floor that was found in a scan. Plain numbers, no objects per frame. */
import type { SplatGround } from '../../../src/experimental/splats/ground';
import { CAR, type ToyCar } from './things';

const RADIUS = 0.1;

export class Drive {
  x = 0;
  y = 0;
  z = 0;
  /** Way the nose points: 0 along +z. */
  yaw = 0;
  speed = 0;
  /** What the driver wants, -1 to 1. */
  gas = 0;
  steer = 0;
  private turned = 0;
  private pitch = 0;
  private roll = 0;
  private lean = 0;
  private dive = 0;
  private spin = 0;
  private key = 0;

  constructor(private readonly car: ToyCar, private ground: SplatGround | null) {}

  /** Stand it on another floor. */
  place(ground: SplatGround | null, x: number, z: number, yaw: number): void {
    this.ground = ground;
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.speed = 0;
    this.y = ground?.heightAt(x, z) ?? 0;
    this.show();
  }

  /** Is there room for the car here, nose and tail? */
  private free(x: number, z: number, yaw: number): boolean {
    const g = this.ground;
    if (!g) return false;
    const s = Math.sin(yaw) * 0.13, c = Math.cos(yaw) * 0.13;
    return g.fits(x + s, z + c, RADIUS) && g.fits(x - s, z - c, RADIUS);
  }

  step(dt: number): void {
    const g = this.ground;
    if (!g) return;
    const top = 2.1, was = this.speed;
    this.speed += (this.gas * 3.4 - Math.sign(this.speed) * 0.55 - this.speed * 0.9) * dt * (this.gas * this.speed < 0 ? 2.2 : 1);
    if (!this.gas && Math.abs(this.speed) < 0.04) this.speed = 0;
    this.speed = Math.max(-top * 0.45, Math.min(top, this.speed));
    this.turned += (this.steer * 0.56 * (1 - 0.35 * Math.min(1, Math.abs(this.speed) / top)) - this.turned) * Math.min(1, dt * 9);
    // Small steps, so that it never jumps through something thin.
    const go = this.speed * dt, n = Math.max(1, Math.ceil(Math.abs(go) / 0.03));
    for (let i = 0; i < n; i++) {
      const yaw = this.yaw + ((go / n) * Math.tan(this.turned)) / (CAR.axle * 2), x = this.x + (Math.sin(yaw) * go) / n, z = this.z + (Math.cos(yaw) * go) / n;
      if (this.free(x, z, yaw)) {
        this.x = x;
        this.z = z;
        this.yaw = yaw;
      } else if (this.free(x, this.z, this.yaw)) {
        // Slide along what is in the way.
        this.x = x;
        this.speed *= 0.93;
      } else if (this.free(this.x, z, this.yaw)) {
        this.z = z;
        this.speed *= 0.93;
      } else {
        this.speed *= -0.32;
        break;
      }
    }
    // Four wheels on the floor.
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), a = CAR.axle, w = CAR.track;
    const X = this.x, Z = this.z, fl = g.heightAt(X + c * w + s * a, Z - s * w + c * a), fr = g.heightAt(X - c * w + s * a, Z + s * w + c * a), bl = g.heightAt(X + c * w - s * a, Z - s * w - c * a), br = g.heightAt(X - c * w - s * a, Z + s * w - c * a), soft = Math.min(1, dt * 16);
    this.y += ((fl + fr + bl + br) / 4 - this.y) * soft;
    this.pitch += (Math.atan2((bl + br - fl - fr) / 2, a * 2) - this.pitch) * soft;
    this.roll += (Math.atan2((fl + bl - fr - br) / 2, w * 2) - this.roll) * soft;
    // It leans out of bends and dips its nose when it brakes.
    this.lean += (this.speed * Math.abs(this.speed) * Math.tan(this.turned) * 0.075 - this.lean) * Math.min(1, dt * 7);
    this.dive += ((dt > 0 ? (was - this.speed) / dt : 0) * 0.011 - this.dive) * Math.min(1, dt * 8);
    this.spin += go / CAR.wheel;
    this.key += (go * 1.6 + (this.speed ? dt * 0.8 : 0)) * 2;
    this.show();
  }

  private show(): void {
    const { root, body, wheels, steering, key } = this.car;
    root.position.set(this.x, this.y, this.z);
    root.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
    body.rotation.set(Math.max(-0.07, Math.min(0.07, this.dive)), 0, Math.max(-0.1, Math.min(0.1, -this.lean)));
    for (let i = 0; i < 4; i++) wheels[i].rotation.set(this.spin, i < 2 ? this.turned : 0, 0, 'YXZ');
    steering.rotation.z = -this.turned * 2.2;
    key.rotation.y = this.key;
  }

  private look = 0;
  /** Drives by itself towards one spot after another round `x`, `z`. */
  auto(x: number, z: number, wide: number, long: number, dt: number): void {
    this.look += dt;
    const a = Math.atan2(this.x - x, (this.z - z) * (wide / long)) + 0.62, tx = x + Math.sin(a) * wide, tz = z + Math.cos(a) * long;
    let d = Math.atan2(tx - this.x, tz - this.z) - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    // Stuck: back out for a moment.
    if (this.back > 0) {
      this.back -= dt;
      this.gas = -0.7;
      this.steer = -Math.sign(d) || 1;
      return;
    }
    if (Math.abs(this.speed) < 0.08 && this.look > 1.5) {
      this.back = 0.8;
      this.look = 0;
    }
    this.steer = Math.max(-1, Math.min(1, d * 1.9));
    this.gas = 0.42 - Math.min(0.12, Math.abs(d) * 0.1);
  }
  private back = 0;
}
