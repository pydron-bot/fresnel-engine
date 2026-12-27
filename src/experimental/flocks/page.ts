/**
 * A flock worked out on the page: where there is no compute (WebGL 2), and for tests. The same rules as on the chip
 * (`chip.ts`), a step at a time, nothing allocated.
 */
import { AFTER, ASKED, chance, CROWD, firstPlaces, GROUND, LOOKS, MINDED, STEP, THINGS, THREATS, WINDS, type FlockRules, type FlockWorld } from './rules';

/** Squares each way neighbours are sorted into, fewer than on the chip as there are fewer of them. */
const CELLS = { x: 32, y: 16, z: 32, all: 32 * 16 * 32 } as const;

export class PageFlock {
  /** x y z and how far it leans, an animal. */
  readonly place: Float32Array;
  /** Its speed, and where it is in a wave: 1 to 0 rolling over, below 0 taking no notice. */
  readonly way: Float32Array;
  /** What it made of its neighbours last, and how many of them were just rolling over. */
  private readonly steer: Float32Array;
  private readonly from = new Uint32Array(CELLS.all + 1);
  private readonly cellOf: Uint32Array;
  /** The animals by square, and their places and ways in that order. */
  private readonly order: Uint32Array;
  private readonly places: Float32Array;
  private readonly ways: Float32Array;
  private readonly near = new Int32Array(MINDED);
  private readonly far = new Float32Array(MINDED);
  /** A number of its own. */
  private readonly own: Float32Array;
  /** The thick of the flock, and how it moves, m and m/s. */
  readonly middle: Float32Array;
  private steps = 0;
  /** The next one to look round in the step that has begun, or -1, and the time of that step. */
  private at = -1;
  private time = 0;
  /** The pull on all of them back over the roost, m/s². */
  private backX = 0;
  private backZ = 0;

  constructor(readonly count: number, readonly rules: FlockRules, home: FlockWorld['home'], seed = 1) {
    ({ place: this.place, way: this.way } = firstPlaces(count, rules, home, seed));
    this.middle = Float32Array.of(home.x, home.y, home.z, 0, 0, 0, 0, 0);
    this.steer = new Float32Array(count * 4);
    this.order = new Uint32Array(count);
    this.cellOf = new Uint32Array(count);
    this.places = new Float32Array(count * 4);
    this.ways = new Float32Array(count * 4);
    this.own = Float32Array.from({ length: count }, (_, i) => chance(i, seed + 9));
  }

  private sort(): void {
    const { place, way, places, ways, from, order, cellOf, count } = this, k = 1 / this.rules.cell;
    from.fill(0);
    for (let i = 0, o = 0; i < count; i++, o += 4) {
      const c = ((Math.floor(place[o] * k) & (CELLS.x - 1)) * CELLS.y + (Math.floor(place[o + 1] * k) & (CELLS.y - 1))) * CELLS.z + (Math.floor(place[o + 2] * k) & (CELLS.z - 1));
      cellOf[i] = c;
      from[c]++;
    }
    let sum = 0;
    for (let c = 0; c <= CELLS.all; c++) { sum += from[c]; from[c] = sum; }
    // (From the last to the first, so that a square's start is what is left and its animals stand in order.)
    for (let i = count - 1; i >= 0; i--) order[--from[cellOf[i]]] = i;
    for (let s = 0, p = 0; s < count; s++, p += 4) {
      const o = order[s] * 4;
      places[p] = place[o]; places[p + 1] = place[o + 1]; places[p + 2] = place[o + 2];
      ways[p] = way[o]; ways[p + 1] = way[o + 1]; ways[p + 2] = way[o + 2]; ways[p + 3] = way[o + 3];
    }
  }

  /** What animal `i` makes of its neighbours, the roost and the winding of the whole. */
  private look(i: number, world: FlockWorld): void {
    const { places, ways, way, place, steer, from, near, far, rules: q, time } = this, { home, call } = world, o = i * 4, x = place[o], y = place[o + 1], z = place[o + 2];
    const wx = way[o], wy = way[o + 1], wz = way[o + 2], v = Math.sqrt(wx * wx + wy * wy + wz * wz);
    steer[o + 3] = 0;
    if (v < 0.05) return;
    const cx = Math.floor(x / q.cell - 0.5), cy = Math.floor(y / q.cell - 0.5), cz = Math.floor(z / q.cell - 0.5);
    const reach = 9 * q.cell * q.cell;
    let n = 0, crowd = 0, ox = 0, oy = 0, oz = 0;
    for (let k = 0; k < 8; k++) {
      const c = (((cx + (k & 1)) & (CELLS.x - 1)) * CELLS.y + ((cy + ((k >> 1) & 1)) & (CELLS.y - 1))) * CELLS.z + ((cz + (k >> 2)) & (CELLS.z - 1)), a = from[c], m = from[c + 1] - a, looks = m < LOOKS ? m : LOOKS, each = m / (looks || 1);
      // (More than are looked at: as many of them evenly spread, each animal its own.)
      const first = m > LOOKS ? i % m : 0, on = m > LOOKS ? m / LOOKS : 1;
      crowd += m;
      for (let s = 0; s < looks; s++) {
        let j = first + ((s * on) | 0);
        if (j >= m) j -= m;
        const p = (a + j) * 4, dx = places[p] - x, dy = places[p + 1] - y, dz = places[p + 2] - z, d = dx * dx + dy * dy + dz * dz;
        // (Squares repeat: one as far off as that is somebody else's neighbour.)
        if (d > reach) continue;
        ox += dx * each; oy += dy * each; oz += dz * each;
        // (Itself, or one in the very same spot.)
        if (d < 1e-8 || (n === MINDED && d >= far[MINDED - 1])) continue;
        let at = n < MINDED ? n++ : MINDED - 1;
        for (; at > 0 && far[at - 1] > d; at--) { far[at] = far[at - 1]; near[at] = near[at - 1]; }
        far[at] = d;
        near[at] = p;
      }
    }
    let ax = 0, ay = 0, az = 0, vx = 0, vy = 0, vz = 0, gx = 0, gy = 0, gz = 0, ux = 0, uy = 0, uz = 0, rolling = 0;
    for (let k = 0; k < n; k++) {
      const p = near[k], r = Math.sqrt(far[k]), dx = places[p] - x, dy = places[p + 1] - y, dz = places[p + 2] - z, w = Math.max(0, 1 - r / q.near) / r;
      ax -= dx * w; ay -= dy * w; az -= dz * w;
      vx += ways[p]; vy += ways[p + 1]; vz += ways[p + 2];
      gx += dx; gy += dy; gz += dz;
      ux += dx / r; uy += dy / r; uz += dz / r;
      if (ways[p + 3] > 0.5) rolling++;
    }
    let sx = 0, sy = 0, sz = 0;
    if (n) {
      const w = 1 / Math.max(1e-3, Math.sqrt(vx * vx + vy * vy + vz * vz)), g = (q.gather * Math.sqrt(ux * ux + uy * uy + uz * uz)) / (n * n * q.near), a = (q.apart * 2) / n;
      sx = ax * a + (vx * w - wx / v) * q.align + gx * g;
      sy = ay * a + (vy * w - wy / v) * q.align + gy * g;
      sz = az * a + (vz * w - wz / v) * q.align + gz * g;
    }
    // In a crowd one sees only some of them: away from where most are, the more the tighter it is.
    if (crowd > CROWD) {
      const f = (Math.min(4, crowd / CROWD - 1) * q.apart) / (q.near * crowd);
      sx -= ox * f; sy -= oy * f; sz -= oz * f;
    }
    // The winding of the whole: slow waves across each other, each pushing along its crests.
    const K = (Math.PI * 2) / q.windLong, W = (Math.PI * 2) / q.windTime;
    let fx = 0, fz = 0;
    for (let k = 0; k < 3; k++) {
      const e = WINDS[k], c = Math.cos((x * e[0] + z * e[1]) * K * e[2] + W * e[3] * time + e[4]) * e[5];
      fx -= e[1] * c; fz += e[0] * c;
    }
    const fy = 0.4 * Math.sin((x * 0.6 - z * 0.8) * K * 1.7 + W * 1.4 * time);
    sx += (fx * q.speed - wx) * q.wind; sy += (fy * q.speed - wy) * q.wind; sz += (fz * q.speed - wz) * q.wind;
    const hx = home.x - x, hy = home.y - y, hz = home.z - z, h = Math.max(1e-3, Math.sqrt(hx * hx + hz * hz)), out = (Math.min(1, Math.max(0, h / home.r - 1) * 1.5) * q.home) / h;
    sx += hx * out; sz += hz * out;
    sy += (hy - Math.min(q.thick, Math.max(-q.thick, hy))) * q.level;
    const mx = this.middle[0] - x, my = this.middle[1] - y, mz = this.middle[2] - z, m = Math.max(1e-3, Math.sqrt(mx * mx + my * my + mz * mz)), back = (Math.min(1, m / home.r) * q.together) / m;
    sx += mx * back + this.backX; sy += my * back; sz += mz * back + this.backZ;
    if (call.pull > 0) {
      const dx = call.x - x, dy = call.y - y, dz = call.z - z, f = call.pull / Math.max(q.near * 4, Math.sqrt(dx * dx + dy * dy + dz * dz));
      sx += dx * f; sy += dy * f; sz += dz * f;
    }
    const own = this.own[i], t = time * (0.6 + own) + own * 100;
    sx += Math.sin(t * 1.9) * q.whim; sy += Math.sin(t * 1.3 + 2) * q.whim * 0.5; sz += Math.cos(t * 1.7 + 1) * q.whim;
    steer[o] = sx; steer[o + 1] = sy; steer[o + 2] = sz; steer[o + 3] = rolling;
  }

  /** How the whole flock is drawn back over the roost. */
  private centre({ home }: FlockWorld): void {
    const x = home.x - this.middle[0], z = home.z - this.middle[2], pull = this.rules.centre / Math.max(home.r, Math.sqrt(x * x + z * z));
    this.backX = x * pull;
    this.backZ = z * pull;
  }

  /** The ground's height below (x, z), m. */
  private groundAt(world: FlockWorld, x: number, z: number): number {
    const { ground, middle } = world, u = Math.min(GROUND - 1.001, Math.max(0, (x - middle.x) / middle.wide + GROUND / 2)), w = Math.min(GROUND - 1.001, Math.max(0, (z - middle.z) / middle.wide + GROUND / 2));
    const i = Math.floor(u), k = Math.floor(w), a = u - i, b = w - k, o = k * GROUND + i;
    return (ground[o] * (1 - a) + ground[o + 1] * a) * (1 - b) + (ground[o + GROUND] * (1 - a) + ground[o + GROUND + 1] * a) * b;
  }

  /** Towards where most of those asked are that are not far from where it was: it stays with the thickest part. */
  private find(wide: number): void {
    const { middle: m, place, count } = this, k = -1 / (wide * wide);
    let x = 0, y = 0, z = 0, sum = 0;
    for (let i = 0; i < ASKED; i++) {
      const o = Math.floor((i * count) / ASKED) * 4, dx = place[o] - m[0], dy = place[o + 1] - m[1], dz = place[o + 2] - m[2], w = Math.exp((dx * dx + dy * dy + dz * dz) * k) + 1e-4;
      x += dx * w; y += dy * w; z += dz * w; sum += w;
    }
    const by = AFTER / sum;
    m[0] += x * by; m[1] += y * by; m[2] += z * by;
    m[4] = (x * by) / STEP; m[5] = (y * by) / STEP; m[6] = (z * by) / STEP;
  }

  /**
   * Part of the coming step ahead of time, at most up to `share` (0 to 1) of it: looking round is most of the work, and a
   * phone would stutter with all of it in every other frame. `time`: that of the coming step.
   */
  ahead(world: FlockWorld, time: number, share: number): void {
    if (this.at < 0) {
      this.time = time;
      this.sort();
      this.centre(world);
      // Half of them look round, the other half goes on as it meant to: birds take some 70 ms to answer too.
      this.at = this.steps++ & 1;
    }
    for (const end = Math.min(1, share) * this.count; this.at < end; this.at += 2) this.look(this.at, world);
  }

  /** {@link STEP} seconds on: what is left of the looking, then all of them move. */
  step(world: FlockWorld): void {
    const { place, way, steer, own, count, rules: q } = this, { threats, things, perches, settling, flying, hunter } = world, dt = STEP, seats = perches.length / 3;
    this.ahead(world, world.time, 1);
    this.at = -1;
    this.find(world.home.r * 1.1);
    const { middle } = this, hx = middle[0] + hunter.x, hy = middle[1] + hunter.y, hz = middle[2] + hunter.z;
    let o1 = 0;
    for (; o1 < THINGS && things[o1 * 8 + 2] > 0; o1++);
    for (let i = 0, o = 0; i < count; i++, o += 4) {
      let x = place[o], y = place[o + 1], z = place[o + 2], vx = way[o], vy = way[o + 1], vz = way[o + 2], wave = way[o + 3], lean = place[o + 3];
      const v = Math.sqrt(vx * vx + vy * vy + vz * vz);
      let ax = steer[o], ay = steer[o + 1], az = steer[o + 2], fright = 0;
      for (let k = hunter.r > 0 ? -1 : 0; k < THREATS; k++) {
        const p = k * 4, r = k < 0 ? hunter.r : threats[p + 3];
        if (r <= 0) continue;
        const dx = x - (k < 0 ? hx : threats[p]), dy = y - (k < 0 ? hy : threats[p + 1]), dz = z - (k < 0 ? hz : threats[p + 2]), d = Math.max(1e-3, Math.sqrt(dx * dx + dy * dy + dz * dz)), near = 1 - d / r;
        if (near <= 0) continue;
        const f = near * Math.sqrt(near), push = (f * q.flee) / d;
        ax += dx * push; ay += dy * push; az += dz * push;
        if (f > fright) fright = f;
      }
      const seat = i < seats, scared = 1 + fright * 5;
      if (v < 0.05) {
        // Sitting. Up again when told to, one after the other, or at once from a fright.
        if (fright > 0.05 || (settling < 0 && flying > own[i] * 1.5)) {
          const a = own[i] * 40;
          vx = Math.cos(a) * q.slowest * 0.6; vy = q.slowest * 0.5; vz = Math.sin(a) * q.slowest * 0.6;
        } else { way[o + 3] = 0; place[o + 3] = 0; continue; }
      } else if (seat && settling > own[i] * 14 && fright === 0) {
        // Down to its place: slower the nearer it is.
        const p = i * 3, dx = perches[p] - x, dy = perches[p + 1] - y, dz = perches[p + 2] - z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < q.near * 0.12) {
          const s = 0.01 / Math.max(1e-3, Math.sqrt(vx * vx + vz * vz));
          x = perches[p]; y = perches[p + 1]; z = perches[p + 2];
          way[o] = vx * s; way[o + 1] = 0; way[o + 2] = vz * s; way[o + 3] = 0;
          place[o] = x; place[o + 1] = y; place[o + 2] = z; place[o + 3] = 0;
          continue;
        }
        const s = Math.min(q.speed, 0.8 + d * 0.9) / d, k = Math.min(1, dt * 2.5);
        vx += (dx * s - vx) * k; vy += (dy * s - vy) * k; vz += (dz * s - vz) * k;
        // (Turning round on the spot it all but stands still, and would be taken for one that sits, in the air.)
        if (vx * vx + vy * vy + vz * vz < 0.25) { vx = (dx * 0.5) / d; vy = (dy * 0.5) / d; vz = (dz * 0.5) / d; }
        lean -= lean * k;
        if (wave > 0) wave = -1;
      } else {
        const fx = vx / v, fy = vy / v, fz = vz / v, low = this.groundAt(world, x, z) + q.clear;
        if (y < low) ay += (low - y) * 8 * (q.rise / q.clear) + Math.max(0, -vy) * 3;
        if (y > world.roof - q.clear) ay -= (y - world.roof + q.clear) * 8 * (q.rise / q.clear) + Math.max(0, vy) * 3;
        for (let k = 0; k < o1; k++) {
          const p = k * 8, dx = x - things[p], dz = z - things[p + 1], d = Math.max(1e-3, Math.sqrt(dx * dx + dz * dz)), off = d - things[p + 2];
          const reach = q.clear * 2;
          if (off > reach || y < things[p + 3] - q.clear || y > things[p + 4] + q.clear) continue;
          // Close to it nobody flies on towards it.
          const into = (vx * dx + vz * dz) / d;
          if (into < 0 && off < q.clear * 0.5) { vx -= (dx / d) * into; vz -= (dz / d) * into; }
          const push = ((1 - off / reach) * q.turn * 2.5) / d;
          ax += dx * push; az += dz * push;
          ay += y > (things[p + 3] + things[p + 4]) / 2 ? q.rise : 0;
        }
        if (wave > 0) { wave -= dt / q.waveTime; if (wave <= 0) wave = -1; }
        else if (wave < 0) wave = Math.min(0, wave + dt / q.waveRest);
        if (wave === 0 && (steer[o + 3] >= 1 || fright > 0.2)) wave = 1;
        // A bird turns by leaning: what it wants sideways it gets as far as it has rolled over.
        const flat = Math.max(1e-3, Math.sqrt(fx * fx + fz * fz)), rx = -fz / flat, rz = fx / flat, most = q.turn * scared;
        const side = Math.min(most, Math.max(-most, ax * rx + az * rz)), along = Math.min(q.turn * 0.3, Math.max(-q.turn * 0.3, ax * fx + ay * fy + az * fz)), up = Math.min(q.rise * scared, Math.max(-q.rise * scared, ay));
        lean += (Math.atan(side / q.weight) - lean) * Math.min(1, dt * q.roll * scared);
        const got = q.weight * Math.tan(lean);
        vx += (rx * got + fx * along) * dt; vy += up * dt; vz += (rz * got + fz * along) * dt;
        const now = Math.max(1e-3, Math.sqrt(vx * vx + vy * vy + vz * vz)), next = Math.min(q.fastest, Math.max(q.slowest, now + (q.speed * (1 + fright) - now) * Math.min(1, dt * 1.5)));
        vy *= Math.min(1, (q.steep * scared * Math.sqrt(vx * vx + vz * vz)) / Math.max(1e-3, Math.abs(vy)));
        const s = next / Math.max(1e-3, Math.sqrt(vx * vx + vy * vy + vz * vz));
        vx *= s; vy *= s; vz *= s;
      }
      way[o] = vx; way[o + 1] = vy; way[o + 2] = vz; way[o + 3] = wave;
      place[o] = x + vx * dt; place[o + 1] = y + vy * dt; place[o + 2] = z + vz * dt; place[o + 3] = lean;
    }
  }
}
