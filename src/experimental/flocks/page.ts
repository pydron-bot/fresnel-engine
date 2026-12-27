import type { FlockRules } from './rules';

/** Squares each way neighbours are sorted into; what lies further off starts over at the first one. */
export const CELLS = { x: 64, y: 32, z: 64 } as const;
const COUNT = CELLS.x * CELLS.y * CELLS.z;
/** At most so many of one square are looked at, and so many neighbours minded. */
export const LOOKS = 10, MINDED = 7;
export const G = 9.81;

export interface FlockWorld {
  /** The middle of their roost and how far they stray from it, m. */
  home: { x: number; y: number; z: number; r: number };
  /** What frightens: where, how far off. */
  threats: { x: number; y: number; z: number; r: number }[];
  time: number;
}

/** Four pseudo-random numbers between 0 and 1 of an animal. */
export function chance(i: number, k: number): number {
  let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(k + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

export class PageFlock {
  /** x y z and how far it leans, an animal. */
  readonly place: Float32Array;
  /** Its speed, and where it is in a wave: 1 to 0 rolling over, below 0 taking no notice. */
  readonly way: Float32Array;
  private readonly steer: Float32Array;
  private readonly from = new Uint32Array(COUNT + 1);
  private readonly order: Uint32Array;
  private readonly cellOf: Uint32Array;
  private readonly near = new Int32Array(MINDED);
  private readonly far = new Float32Array(MINDED);
  steps = 0;

  constructor(readonly count: number, readonly rules: FlockRules, home: FlockWorld['home'], seed = 1) {
    this.place = new Float32Array(count * 4);
    this.way = new Float32Array(count * 4);
    this.steer = new Float32Array(count * 4);
    this.order = new Uint32Array(count);
    this.cellOf = new Uint32Array(count);
    const R = Math.cbrt(count) * rules.near * 1.1;
    for (let i = 0; i < count; i++) {
      const a = chance(i, seed) * Math.PI * 2, r = R * Math.sqrt(chance(i, seed + 1)), o = i * 4;
      this.place[o] = home.x + Math.cos(a) * r;
      this.place[o + 1] = home.y + (chance(i, seed + 2) - 0.5) * R * 0.3;
      this.place[o + 2] = home.z + Math.sin(a) * r;
      this.way[o] = rules.speed;
      this.way[o + 2] = (chance(i, seed + 3) - 0.5) * 2;
    }
  }

  private sort(): void {
    const { place, from, order, cellOf, count, rules: { cell } } = this;
    from.fill(0);
    for (let i = 0; i < count; i++) {
      const o = i * 4, c = ((Math.floor(place[o] / cell) & 63) * CELLS.y + (Math.floor(place[o + 1] / cell) & 31)) * CELLS.z + (Math.floor(place[o + 2] / cell) & 63);
      cellOf[i] = c;
      from[c + 1]++;
    }
    for (let c = 0; c < COUNT; c++) from[c + 1] += from[c];
    // (Backwards into the ends: the starts are what is left.)
    for (let i = count - 1; i >= 0; i--) order[--from[cellOf[i] + 1]] = i;
    for (let c = 0; c < COUNT; c++) from[c] = from[c + 1];
    from[COUNT] = count;
  }

  /** What animal `i` makes of those around it. */
  private look(i: number): void {
    const { place, way, steer, from, order, near, far, rules: q } = this, o = i * 4, x = place[o], y = place[o + 1], z = place[o + 2];
    let n = 0;
    const cx = Math.floor(x / q.cell - 0.5), cy = Math.floor(y / q.cell - 0.5), cz = Math.floor(z / q.cell - 0.5);
    for (let k = 0; k < 8; k++) {
      const c = (((cx + (k & 1)) & 63) * CELLS.y + ((cy + ((k >> 1) & 1)) & 31)) * CELLS.z + ((cz + (k >> 2)) & 63), a = from[c], m = from[c + 1] - a, looks = Math.min(m, LOOKS);
      for (let s = 0; s < looks; s++) {
        const j = order[a + (m > LOOKS ? (i + Math.floor((s * m) / LOOKS)) % m : s)];
        if (j === i) continue;
        const p = j * 4, dx = place[p] - x, dy = place[p + 1] - y, dz = place[p + 2] - z, d = dx * dx + dy * dy + dz * dz;
        if (n === MINDED && d >= far[n - 1]) continue;
        let at = n < MINDED ? n++ : n - 1;
        for (; at > 0 && far[at - 1] > d; at--) { far[at] = far[at - 1]; near[at] = near[at - 1]; }
        far[at] = d;
        near[at] = j;
      }
    }
    let ax = 0, ay = 0, az = 0, vx = 0, vy = 0, vz = 0, gx = 0, gy = 0, gz = 0, ux = 0, uy = 0, uz = 0, rolling = 0;
    for (let k = 0; k < n; k++) {
      const p = near[k] * 4, r = Math.max(1e-3, Math.sqrt(far[k])), dx = place[p] - x, dy = place[p + 1] - y, dz = place[p + 2] - z, w = Math.max(0, 1 - r / q.near) / r;
      ax -= dx * w; ay -= dy * w; az -= dz * w;
      vx += way[p]; vy += way[p + 1]; vz += way[p + 2];
      gx += dx; gy += dy; gz += dz;
      ux += dx / r; uy += dy / r; uz += dz / r;
      if (way[p + 3] > 0.5) rolling++;
    }
    let sx = 0, sy = 0, sz = 0;
    if (n) {
      const v = Math.hypot(way[o], way[o + 1], way[o + 2]) || 1, w = Math.hypot(vx, vy, vz) || 1, edge = Math.hypot(ux, uy, uz) / n, g = (q.gather * edge) / (n * q.near), a = q.apart / n * 2;
      sx = ax * a + (vx / w - way[o] / v) * q.align + gx * g;
      sy = ay * a + (vy / w - way[o + 1] / v) * q.align + gy * g;
      sz = az * a + (vz / w - way[o + 2] / v) * q.align + gz * g;
    }
    steer[o] = sx; steer[o + 1] = sy; steer[o + 2] = sz; steer[o + 3] = rolling;
  }

  step(world: FlockWorld, dt = 1 / 30): void {
    const { place, way, steer, count, rules: q } = this, { home, threats, time } = world;
    this.sort();
    for (let i = this.steps & 1; i < count; i += 2) this.look(i);
    this.steps++;
    const K = (Math.PI * 2) / q.windLong, W = (Math.PI * 2) / q.windTime;
    for (let i = 0; i < count; i++) {
      const o = i * 4, x = place[o], y = place[o + 1], z = place[o + 2];
      let vx = way[o], vy = way[o + 1], vz = way[o + 2], wave = way[o + 3];
      const v = Math.hypot(vx, vy, vz) || 1, fx = vx / v, fy = vy / v, fz = vz / v;
      let ax = steer[o], ay = steer[o + 1], az = steer[o + 2];
      // The winding of the whole: three slow waves across each other, each pushing along its crests.
      const a = Math.cos((x * 0.94 + z * 0.34) * K + W * time), b = Math.cos((x * -0.5 + z * 0.87) * K * 1.37 - W * 1.21 * time + 1.7), c = Math.cos((x * -0.71 - z * 0.71) * K * 2.1 + W * 1.7 * time + 4.1);
      const wx = -0.34 * a - 0.87 * b + 0.71 * c * 0.6, wz = 0.94 * a - 0.5 * b - 0.71 * c * 0.6, wy = 0.4 * Math.sin((x * 0.6 - z * 0.8) * K * 1.7 + W * 1.4 * time);
      ax += (wx * q.speed - vx) * q.wind; ay += (wy * q.speed - vy) * q.wind; az += (wz * q.speed - vz) * q.wind;
      const hx = home.x - x, hy = home.y - y, hz = home.z - z, h = Math.hypot(hx, hz) || 1, out = Math.min(1, Math.max(0, h / home.r - 1) * 1.5);
      ax += (hx / h) * q.home * out; az += (hz / h) * q.home * out;
      ay += Math.sign(hy) * Math.max(0, Math.abs(hy) - q.thick) * q.level;
      const own = (i * 0.618034) % 1, t = time * (0.6 + own) + own * 100;
      ax += Math.sin(t * 1.9) * q.whim; ay += Math.sin(t * 1.3 + 2) * q.whim * 0.5; az += Math.cos(t * 1.7 + 1) * q.whim;
      let fright = 0;
      for (const e of threats) {
        const dx = x - e.x, dy = y - e.y, dz = z - e.z, d = Math.hypot(dx, dy, dz) || 1;
        if (d >= e.r) continue;
        const f = (1 - d / e.r) ** 1.5;
        ax += (dx / d) * f * q.flee; ay += (dy / d) * f * q.flee; az += (dz / d) * f * q.flee;
        fright = Math.max(fright, f);
      }
      if (wave > 0) { wave -= dt / q.waveTime; if (wave <= 0) wave = -1; }
      else if (wave < 0) wave = Math.min(0, wave + dt / q.waveRest);
      if (wave === 0 && (steer[o + 3] >= 2 || fright > 0.25)) wave = 1;
      // A bird turns by leaning: what it wants sideways it gets as far as it has rolled over.
      const flat = Math.hypot(fx, fz) || 1, rx = -fz / flat, rz = fx / flat, scared = 1 + fright * 5, most = q.turn * scared;
      const side = Math.min(most, Math.max(-most, ax * rx + az * rz)), along = ax * fx + ay * fy + az * fz;
      const lean = place[o + 3] + (Math.atan(side / G) - place[o + 3]) * Math.min(1, dt * q.roll * scared), got = G * Math.tan(lean);
      const up = Math.min(q.rise * scared, Math.max(-q.rise * scared, ay));
      vx += (rx * got + fx * Math.min(4, Math.max(-4, along))) * dt; vy += up * dt; vz += (rz * got + fz * Math.min(4, Math.max(-4, along))) * dt;
      const want = q.speed * (1 + fright), now = Math.hypot(vx, vy, vz) || 1, next = Math.min(q.fastest, Math.max(q.slowest, now + (want - now) * Math.min(1, dt * 1.5)));
      const steep = Math.min(1, (q.steep * scared * Math.hypot(vx, vz)) / Math.max(1e-6, Math.abs(vy)));
      vy *= steep;
      const s = next / (Math.hypot(vx, vy, vz) || 1);
      vx *= s; vy *= s; vz *= s;
      way[o] = vx; way[o + 1] = vy; way[o + 2] = vz; way[o + 3] = wave;
      place[o] = x + vx * dt; place[o + 1] = y + vy * dt; place[o + 2] = z + vz * dt; place[o + 3] = lean;
    }
  }
}
