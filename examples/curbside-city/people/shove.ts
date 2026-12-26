/**
 * A push somebody catches themselves from (`Shove`): how far they lean with it, falling over and back like a spring, and
 * how far it takes them off their spot, so that the feet have to step after.
 */

/** rad/s of leaning for a push of 1 m/s; a light one tells for more than its share, a hard one for less. And at most rad. */
const SHOVE = 2.4;
const HARDEST = 8;
const MOST = 0.42;
/** The furthest somebody leans for each rad/s they begin with, rad. */
const FALLS = 0.057;
/** How far off their spot that takes them, m for a rad. */
const SWAYS = 0.85;

const limit = (v: number, most: number): number => Math.max(-most, Math.min(most, v));

export class Shove {
  /** The lean in the world along x and z, rad, and how fast each changes. */
  private readonly p = new Float64Array(4);

  /** Pushed this way at this speed, m/s. Whatever goes on pushing doesn't add up: they lean as fast and as far as it comes, not more. */
  push(x: number, z: number, speed: number): boolean {
    const l = Math.hypot(x, z), p = this.p;
    if (l < 1e-6 || speed <= 0) return false;
    const falls = SHOVE * Math.sqrt(Math.min(speed, HARDEST)), more = falls - (p[2] * x + p[3] * z) / l;
    if (more <= 0 || (p[0] * x + p[1] * z) / l >= falls * FALLS) return false;
    p[2] += (more * x) / l;
    p[3] += (more * z) / l;
    return true;
  }

  update(dt: number): void {
    const p = this.p;
    for (let i = 0; i < 2; i++) {
      // In steps short enough for a slow phone.
      const n = Math.ceil(dt / 0.02), h = dt / n;
      for (let j = 0; j < n; j++) {
        p[2 + i] += (-70 * p[i] - 11 * p[2 + i]) * h;
        p[i] = limit(p[i] + p[2 + i] * h, MOST);
      }
    }
  }

  /** How far somebody who faces `yaw` leans ahead, and to their left. */
  ahead(yaw: number): number { return this.p[0] * Math.sin(yaw) + this.p[1] * Math.cos(yaw); }
  left(yaw: number): number { return this.p[0] * Math.cos(yaw) - this.p[1] * Math.sin(yaw); }

  /** How far off their spot they are, m, in the world. */
  get x(): number { return this.p[0] * SWAYS; }
  get z(): number { return this.p[1] * SWAYS; }

  stop(): void { this.p.fill(0); }
}
