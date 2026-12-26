/** A push somebody catches themselves from (`Shove`): how far they lean with it, falling over and back like a spring. */

/** rad/s of leaning for a m/s of pushing, and at most rad. */
const SHOVE = 0.62;
const MOST = 0.42;

const limit = (v: number, most: number): number => Math.max(-most, Math.min(most, v));

export class Shove {
  /** The lean in the world along x and z, rad, and how fast each changes. */
  private readonly p = new Float64Array(4);

  /** Pushed this way at this speed, m/s. Whatever goes on pushing doesn't add up: they lean as fast as it comes, not faster. */
  push(x: number, z: number, speed: number): boolean {
    const l = Math.hypot(x, z), p = this.p;
    if (l < 1e-6) return false;
    const more = Math.min(speed, 8) * SHOVE - (p[2] * x + p[3] * z) / l;
    if (more <= 0) return false;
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

  stop(): void { this.p.fill(0); }
}
