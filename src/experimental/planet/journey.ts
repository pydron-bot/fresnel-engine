/**
 * The way from the ground to space and back, as one number: `climb` runs from 0, standing, to 1, far out, and every step
 * of it multiplies the height, so a steady pull is a steady journey. Doubles throughout; nothing here draws.
 */
import * as THREE from 'three/webgpu';
import { heightAt, PLANET_RADIUS, smooth } from './shape';

/** Metres above the ground when standing, and at the far end. */
export const EYE = 1.7;
export const FAR_OUT = 20_000_000;

/** A place on the planet: degrees, and the way one looks from it (degrees from north, clockwise). */
export interface PlanetPlace {
  lat: number;
  lon: number;
  heading: number;
  /** Metres above the ground to look from, when that is more than one's own height: a roof, a tower. */
  up?: number;
}

const D = Math.PI / 180;
export function direction(lat: number, lon: number, out = new THREE.Vector3()): THREE.Vector3 {
  const c = Math.cos(lat * D);
  return out.set(c * Math.cos(lon * D), Math.sin(lat * D), -c * Math.sin(lon * D));
}
export const latitude = (p: THREE.Vector3): number => Math.asin(Math.min(1, Math.max(-1, p.y))) / D;
export const longitude = (p: THREE.Vector3): number => Math.atan2(-p.z, p.x) / D;

/** Where the sun stands when it is `hour` (0 to 24) at longitude nought; `tilt` is its latitude, degrees. */
export const sunAt = (hour: number, tilt: number, out = new THREE.Vector3()): THREE.Vector3 => direction(tilt, (12 - hour) * 15, out);
/** The hour by the sun at a place when it is `hour` at longitude nought, and the other way round. */
export const localHour = (hour: number, lon: number): number => (((hour + lon / 15) % 24) + 24) % 24;
export const hourFor = (local: number, lon: number): number => (((local - lon / 15) % 24) + 24) % 24;

/** The unit tangent at `up` that points a number of degrees clockwise from north. */
export function tangent(up: THREE.Vector3, heading: number, out = new THREE.Vector3()): THREE.Vector3 {
  const l = Math.hypot(up.x, up.z) || 1e-9, s = Math.sin(heading * D), c = Math.cos(heading * D);
  // East is (z, 0, -x) and north (-x y, l², -y z), both over l.
  return out.set((up.z * s - up.x * up.y * c) / l, l * c, (-up.x * s - up.y * up.z * c) / l).normalize();
}

/** How far under the horizon the middle of the picture lies, degrees, along the climb. */
const LEAN: readonly (readonly [number, number])[] = [[0, -3.5], [0.12, -2], [0.3, 7], [0.42, 14], [0.55, 11], [0.66, 7], [0.76, 5], [0.86, 6]];

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const ease = (x: number): number => x * x * x * (x * (x * 6 - 15) + 10);

export class PlanetJourney {
  /** Under the camera: a unit direction, and the unit tangent looked along. */
  readonly place = new THREE.Vector3();
  readonly along = new THREE.Vector3();
  climb = 0;
  /** Added to the look up and down, degrees; it is let go of on the way up. */
  tilt = 0;
  /** Metres: above the sea, and the ground below. */
  altitude = EYE;
  ground = 0;
  far = FAR_OUT;
  private settled = false;
  private dive: { from: THREE.Vector3; to: THREE.Vector3; heading: THREE.Vector3; start: number; peak: number; end: number; angle: number; time: number; length: number } | null = null;
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly c = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();

  /** Stands at a place at once. */
  stand(at: PlanetPlace, climb = this.climbTo(at.up ?? 0)): void {
    direction(at.lat, at.lon, this.place);
    tangent(this.place, at.heading, this.along);
    this.climb = climb;
    this.tilt = 0;
    this.dive = null;
    this.settled = false;
    this.settle(0);
  }

  /** Height above the ground at a climb, and the other way round. */
  heightOf(climb: number): number {
    return EYE * (this.far / EYE) ** climb;
  }
  climbTo(height: number): number {
    return clamp01(Math.log(Math.max(height, EYE) / EYE) / Math.log(this.far / EYE));
  }
  get height(): number {
    return this.heightOf(this.climb);
  }
  get diving(): boolean {
    return this.dive !== null;
  }
  /** Radians one goes over the ball when a point below moves by one pixel of `pixel` radians. */
  reach(pixel: number): number {
    return Math.min(0.012, (this.height * pixel) / PLANET_RADIUS);
  }

  /** Goes over the ball: `ahead` along the look, `aside` to its right, radians. */
  move(ahead: number, aside: number): void {
    const { place, along, a, b } = this;
    a.crossVectors(along, place).normalize().multiplyScalar(aside).addScaledVector(along, ahead);
    const by = a.length();
    if (by < 1e-14) return;
    b.crossVectors(place, a).normalize();
    place.applyAxisAngle(b, by).normalize();
    along.applyAxisAngle(b, by);
    along.addScaledVector(place, -along.dot(place)).normalize();
  }
  /** Turns on the spot, radians to the right. */
  turn(by: number): void {
    this.along.applyAxisAngle(this.place, -by).normalize();
  }

  /** Sets off for a place: down to it from high up, or over and down again from the ground. */
  goTo(at: PlanetPlace, seconds = 9, end = this.climbTo(at.up ?? 0)): void {
    const to = direction(at.lat, at.lon), heading = tangent(to, at.heading), angle = this.place.angleTo(to);
    // Far enough up to see where one is going.
    const peak = Math.max(this.climb, this.climbTo(angle * PLANET_RADIUS * 0.9));
    this.dive = { from: this.place.clone(), to, heading, start: this.climb, peak, end, angle, time: 0, length: seconds * (peak > this.climb + 0.1 ? 1.45 : 1) };
  }
  stop(): void {
    this.dive = null;
  }

  update(dt: number): void {
    const d = this.dive;
    if (d) {
      d.time = Math.min(d.length, d.time + dt);
      const t = d.time / d.length, rise = d.peak > d.start + 0.02 ? 0.36 : 0, up = rise ? ease(clamp01(t / rise)) : 1, sets = rise || 0.15 * Math.min(1, d.angle * 2), down = ease(clamp01((t - sets) / (1 - sets)));
      this.climb = (d.start + (d.peak - d.start) * up) * (1 - down) + d.end * down;
      // Over the ball while high, and there before it is low: what is left to go is never many times the height, or the
      // ground would race past, and none of it would be looked at long enough to be drawn.
      const s = ease(clamp01((t - rise * 0.75) / (rise ? 0.34 : 0.5)));
      if (d.angle > 1e-9) {
        const sin = Math.sin(d.angle), p = sin > 1e-6 ? Math.sin((1 - s) * d.angle) / sin : 1 - s, q = sin > 1e-6 ? Math.sin(s * d.angle) / sin : s;
        const next = this.a.copy(d.from).multiplyScalar(p).addScaledVector(d.to, q).normalize();
        this.b.crossVectors(this.place, next);
        const by = this.b.length();
        if (by > 1e-14) this.along.applyAxisAngle(this.b.divideScalar(by), Math.asin(Math.min(1, by)));
        this.place.copy(next);
      }
      const h = this.a.copy(d.heading).addScaledVector(this.place, -d.heading.dot(this.place)).normalize();
      const off = Math.atan2(this.b.crossVectors(this.along, h).dot(this.place), this.along.dot(h));
      this.along.applyAxisAngle(this.place, off * (1 - Math.exp(-dt * (0.3 + 5 * smooth(0.35, 0.95, t)))));
      this.along.addScaledVector(this.place, -this.along.dot(this.place)).normalize();
      this.tilt *= Math.exp(-dt * 3);
      if (d.time >= d.length) {
        this.place.copy(d.to);
        this.dive = null;
      }
    }
    this.settle(dt);
  }

  private settle(dt: number): void {
    const { place, height } = this, now = Math.max(0, heightAt(place.x, place.y, place.z, height * 0.08));
    // From far above the ground's ups and downs are nothing to follow.
    const quick = this.settled ? 1 - Math.exp(-dt * 6) : 1;
    this.ground += (now - this.ground) * quick;
    this.settled = true;
    const floor = height < 400 ? Math.max(this.ground, now - height * 0.5) : this.ground;
    this.altitude = floor + height;
  }

  /** Turns a camera the way one looks. */
  aim(camera: THREE.Camera): void {
    const c = this.climb, dip = Math.acos(PLANET_RADIUS / (PLANET_RADIUS + this.altitude)) / D;
    let lean = LEAN[LEAN.length - 1][1];
    for (let i = 1; i < LEAN.length; i++) {
      if (c <= LEAN[i][0]) {
        const [x0, y0] = LEAN[i - 1], [x1, y1] = LEAN[i], t = (c - x0) / (x1 - x0);
        lean = y0 + (y1 - y0) * t * t * (3 - 2 * t);
        break;
      }
    }
    // Far out the whole ball is looked at.
    const down = dip + lean + (90 - dip - lean) * smooth(0.84, 0.985, c), pitch = Math.max(-90, Math.min(85, this.tilt * (1 - smooth(0.7, 0.95, c)) - down)) * D;
    const look = this.a.copy(this.along).multiplyScalar(Math.cos(pitch)).addScaledVector(this.place, Math.sin(pitch));
    const up = this.b.copy(this.place).multiplyScalar(Math.cos(pitch)).addScaledVector(this.along, -Math.sin(pitch));
    const right = this.c.crossVectors(look, up);
    camera.quaternion.setFromRotationMatrix(this.m.makeBasis(right, up, look.negate()));
  }
}
