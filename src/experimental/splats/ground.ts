/**
 * What a scan is made of underfoot: which way is up, a floor to stand and drive on, and what is in the way. All of it from
 * the splats alone, and it takes into account that scans have stray splats in the air and under the floor.
 */
import type { SplatCloud } from './cloud';

type Vec = [number, number, number];

/** How a scan stands best: turned by the quaternion, then scaled; `floor` is the floor's height after that. */
export interface ScanPose {
  rotation: [number, number, number, number];
  scale: number;
  floor: number;
  /** Middle of the place over the floor, after turning and scaling. */
  middle: [number, number];
}

/** The part of the picture a splat covers when it is close: opacity times area. */
const cover = (c: SplatCloud, i: number): number => {
  const a = c.scale[i * 3], b = c.scale[i * 3 + 1], d = c.scale[i * 3 + 2];
  return (c.color[i * 4 + 3] / 255) * Math.max(a * b, b * d, a * d);
};
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function unit(a: Vec): Vec {
  const n = Math.hypot(...a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
}
/** The shortest turn that brings `from` to +y. */
export function turnUp(from: Vec): [number, number, number, number] {
  const n = unit(from), w = 1 + n[1];
  // Straight down: half a turn about x.
  if (w < 1e-6) return [1, 0, 0, 0];
  const q: [number, number, number, number] = [-n[2], 0, n[0], w], l = Math.hypot(...q);
  return [q[0] / l, 0, q[2] / l, w / l];
}
export function turnBy(q: ArrayLike<number>, x: number, y: number, z: number): Vec {
  const tx = 2 * (q[1] * z - q[2] * y), ty = 2 * (q[2] * x - q[0] * z), tz = 2 * (q[0] * y - q[1] * x);
  return [x + q[3] * tx + q[1] * tz - q[2] * ty, y + q[3] * ty + q[2] * tx - q[0] * tz, z + q[3] * tz + q[0] * ty - q[1] * tx];
}

/**
 * Guesses how a scan has to be turned and scaled. The floor is taken for the flat thing that most of the scan lies on one
 * side of; planes across the file's own y are preferred, since a wall can be larger than the floor. Sizes are left alone
 * where they can be metres, as phones write them; otherwise the place is made about eight metres across.
 */
export function guessPose(cloud: SplatCloud): ScanPose {
  const n = cloud.count, some: number[] = [], stepBy = Math.max(1, Math.floor(n / 9000));
  for (let i = 0; i < n; i += stepBy) if (cloud.color[i * 4 + 3] > 90) some.push(i);
  const none: ScanPose = { rotation: [0, 0, 0, 1], scale: 1, floor: 0, middle: [0, 0] };
  if (some.length < 30) return none;
  const at = (i: number): Vec => [cloud.position[i * 3], cloud.position[i * 3 + 1], cloud.position[i * 3 + 2]];
  const middle = [0, 1, 2].map((a) => some.map((i) => cloud.position[i * 3 + a]).sort((x, y) => x - y)[some.length >> 1]) as Vec;
  const reach = some.map((i) => Math.hypot(...at(i).map((v, a) => v - middle[a]))).sort((a, b) => a - b)[Math.floor(some.length * 0.75)] || 1;
  const near = some.filter((i) => Math.hypot(...at(i).map((v, a) => v - middle[a])) < reach * 1.6), thick = reach * 0.02;
  let seed = 7, best = -1, up: Vec = [0, 1, 0], level = 0;
  const pick = (): number => near[(seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % near.length];
  const judge = (normal: Vec, d: number): void => {
    let on = 0, above = 0, below = 0;
    for (const i of near) {
      const h = dot(at(i), normal) - d;
      if (Math.abs(h) < thick) on++;
      else if (h > 0) above++;
      else below++;
    }
    // Nearly everything has to be on one side: a table or a shelf has much on both.
    const side = Math.max(above, below) / Math.max(1, above + below), score = on * (0.25 + side * side * side) * (1 + 0.7 * normal[1] * normal[1]);
    if (score <= best) return;
    best = score;
    up = above >= below ? normal : [-normal[0], -normal[1], -normal[2]];
    level = above >= below ? d : -d;
  };
  for (let k = 0; k < 260; k++) {
    const a = at(pick()), b = at(pick()), c = at(pick()), normal = cross(b.map((v, i) => v - a[i]) as Vec, c.map((v, i) => v - a[i]) as Vec);
    if (Math.hypot(...normal) > reach * reach * 0.02) judge(unit(normal), dot(unit(normal), a));
  }
  for (const normal of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec[]) for (let k = 0; k < 24; k++) judge(normal, dot(normal, at(pick())));
  // Straighten it by the spots that lie on it.
  for (let round = 0; round < 3; round++) {
    const t = unit(Math.abs(up[1]) < 0.9 ? cross(up, [0, 1, 0]) : cross(up, [1, 0, 0])), s = cross(up, t);
    let n1 = 0, st = 0, ss = 0, sh = 0, stt = 0, sss = 0, sts = 0, sth = 0, ssh = 0;
    for (const i of near) {
      const p = at(i), h = dot(p, up) - level;
      if (Math.abs(h) > thick * 1.5) continue;
      const a = dot(p, t), b = dot(p, s);
      n1++; st += a; ss += b; sh += h; stt += a * a; sss += b * b; sts += a * b; sth += a * h; ssh += b * h;
    }
    if (n1 < 12) break;
    const A = stt - (st * st) / n1, B = sss - (ss * ss) / n1, C = sts - (st * ss) / n1, D = sth - (st * sh) / n1, E = ssh - (ss * sh) / n1, det = A * B - C * C;
    if (!(det > 1e-9)) break;
    const kt = (D * B - E * C) / det, ks = (E * A - D * C) / det;
    if (Math.hypot(kt, ks) > 0.3) break;
    const mean = up.map((v, a) => v * (level + sh / n1) + (t[a] * st + s[a] * ss) / n1) as Vec;
    up = unit(up.map((v, a) => v - t[a] * kt - s[a] * ks) as Vec);
    level = dot(up, mean);
  }
  const rotation = turnUp(up), wide = near.map((i) => {
    const p = turnBy(rotation, ...at(i)), m = turnBy(rotation, ...middle);
    return Math.hypot(p[0] - m[0], p[2] - m[2]);
  }).sort((a, b) => a - b)[Math.floor(near.length * 0.8)] || 1;
  const scale = wide >= 0.9 && wide <= 60 ? 1 : 4 / wide, m = turnBy(rotation, ...middle);
  return { rotation, scale, floor: level * scale, middle: [m[0] * scale, m[2] * scale] };
}

export interface GroundOptions {
  /** Side of a square of the floor, metres. */
  cell?: number;
  /** How far from the middle to look, metres. */
  reach?: number;
  /** What a wheel can climb from one square to the next, and the height that has to be free above the floor. */
  step?: number;
  clear?: [number, number];
}

/** A floor with walls, in plain arrays: `side` squares each way round `middle`. */
export interface GroundData {
  cell: number;
  side: number;
  x0: number;
  z0: number;
  y0: number;
  /** Heights of the floor, and where one can go: 1 free, 0 something in the way or nothing there. */
  height: Float32Array;
  open: Uint8Array;
  /** How much of the light each block of air lets through is `255 - solid`; `layers` of them upwards, each `cell` high. */
  solid: Uint8Array;
  layers: number;
}

/**
 * Finds the floor by filling blocks of space with how much the splats in them cover, and walking outwards from the middle
 * of the place over the lowest closed layer.
 */
export function findGround(cloud: SplatCloud, pose: ScanPose, options: GroundOptions = {}): GroundData {
  const cell = options.cell ?? 0.08, reach = options.reach ?? 9, climb = options.step ?? 0.09, [low, high] = options.clear ?? [0.13, 0.42];
  const side = Math.max(8, Math.min(512, Math.ceil((2 * reach) / cell))), layers = Math.min(96, Math.ceil(5.6 / cell)), x0 = pose.middle[0] - (side * cell) / 2, z0 = pose.middle[1] - (side * cell) / 2, y0 = pose.floor - 0.8;
  const sum = new Float32Array(side * side * layers), up = new Float32Array(side * side * layers), index = (i: number, j: number, k: number): number => (j * side + i) * layers + k;
  const s2 = pose.scale * pose.scale;
  for (let n = 0; n < cloud.count; n++) {
    if (cloud.color[n * 4 + 3] < 40) continue;
    const p = turnBy(pose.rotation, cloud.position[n * 3], cloud.position[n * 3 + 1], cloud.position[n * 3 + 2]), x = (p[0] * pose.scale - x0) / cell, y = (p[1] * pose.scale - y0) / cell, z = (p[2] * pose.scale - z0) / cell;
    if (!(x >= 0 && x < side && z >= 0 && z < side && y >= 0 && y < layers)) continue;
    // Seven times the product of the deviations is about the area that is seen. A huge one is spread over its neighbours by the walk.
    const w = Math.min(4, (7 * cover(cloud, n) * s2) / (cell * cell)), at = index(x | 0, z | 0, y | 0);
    sum[at] += w;
    up[at] += w * y;
  }
  const solid = new Uint8Array(sum.length);
  for (let i = 0; i < sum.length; i++) solid[i] = Math.min(255, Math.round(255 * (1 - Math.exp(-sum[i] * 0.9))));
  const height = new Float32Array(side * side).fill(NaN), open = new Uint8Array(side * side), FULL = 0.55;
  /** The floor of a square near a height that is known next to it, or not a number. */
  const floorNear = (i: number, j: number, want: number, up2: number): number => {
    const k0 = Math.max(0, Math.floor((want - up2 - y0) / cell)), k1 = Math.min(layers - 1, Math.floor((want + up2 - y0) / cell));
    let w = 0, h = 0, most = 0;
    for (let k = k0; k <= k1; k++) {
      const v = sum[index(i, j, k)];
      if (v > most) most = v;
      w += v;
      h += up[index(i, j, k)];
    }
    return w > FULL ? y0 + (h / w) * cell : NaN;
  };
  // Start at the free square closest to the middle at the guessed height.
  const c = side >> 1, start: number[] = [];
  for (let r = 0; r < side / 2 && start.length < 1; r++) for (let a = -r; a <= r && start.length < 1; a++) for (const [i, j] of [[c + a, c - r], [c + a, c + r], [c - r, c + a], [c + r, c + a]]) {
    if (i < 1 || j < 1 || i >= side - 1 || j >= side - 1) continue;
    const h = floorNear(i, j, pose.floor, cell * 2.5);
    if (Number.isNaN(h) || inWay(i, j, h)) continue;
    let same = 0;
    for (let q = 0; q < 9; q++) if (Math.abs(floorNear(i - 1 + (q % 3), j - 1 + ((q / 3) | 0), h, cell * 1.5) - h) < climb) same++;
    if (same < 6) continue;
    height[j * side + i] = h;
    start.push(j * side + i);
    break;
  }
  function inWay(i: number, j: number, h: number): boolean {
    let w = 0;
    for (let k = Math.max(0, Math.ceil((h + low - y0) / cell)); k < Math.min(layers, (h + high - y0) / cell); k++) w += sum[index(i, j, k)];
    return w > 0.5;
  }
  const queue = new Int32Array(side * side);
  let first = 0, last = 0;
  for (const s of start) queue[last++] = s;
  while (first < last) {
    const at = queue[first++], i = at % side, j = (at / side) | 0, h = height[at];
    open[at] = inWay(i, j, h) ? 0 : 1;
    // What stands in the way is not walked over.
    if (!open[at]) continue;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = i + a, z = j + b, to = z * side + x;
      if (x < 0 || z < 0 || x >= side || z >= side || !Number.isNaN(height[to])) continue;
      let next = floorNear(x, z, h, cell + climb);
      // A small hole in the scan: go on at the same height for one square.
      if (Number.isNaN(next)) {
        if (Number.isNaN(floorNear(Math.min(side - 1, Math.max(0, x + a)), Math.min(side - 1, Math.max(0, z + b)), h, cell + climb))) continue;
        next = h;
      }
      if (Math.abs(next - h) > climb) continue;
      height[to] = next;
      queue[last++] = to;
    }
  }
  // Heights where there is no floor: that of the nearest one, so that every look-up has an answer; then smoothed.
  let edge: number[] = [];
  for (let q = 0; q < last; q++) edge.push(queue[q]);
  if (!edge.length) height.fill(pose.floor);
  while (edge.length) {
    const next: number[] = [];
    for (const at of edge) {
      const i = at % side, j = (at / side) | 0;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = i + a, z = j + b, to = z * side + x;
        if (x < 0 || z < 0 || x >= side || z >= side || !Number.isNaN(height[to])) continue;
        height[to] = height[at];
        next.push(to);
      }
    }
    edge = next;
  }
  for (let round = 0; round < 2; round++) {
    const was = height.slice();
    for (let j = 1; j < side - 1; j++) for (let i = 1; i < side - 1; i++) {
      let h = 0;
      for (let q = 0; q < 9; q++) h += was[(j - 1 + ((q / 3) | 0)) * side + i - 1 + (q % 3)];
      height[j * side + i] = h / 9;
    }
  }
  return { cell, side, x0, z0, y0, height, open, solid, layers };
}

/** Asks a floor for heights, walls and shade. */
export class SplatGround {
  constructor(readonly data: GroundData) {}

  heightAt(x: number, z: number): number {
    const { cell, side, x0, z0, height } = this.data, u = Math.min(side - 1.001, Math.max(0, (x - x0) / cell - 0.5)), v = Math.min(side - 1.001, Math.max(0, (z - z0) / cell - 0.5)), i = u | 0, j = v | 0, f = u - i, g = v - j, at = j * side + i;
    return (height[at] * (1 - f) + height[at + 1] * f) * (1 - g) + (height[at + side] * (1 - f) + height[at + side + 1] * f) * g;
  }
  /** Is there floor with nothing on it? */
  isOpen(x: number, z: number): boolean {
    const { cell, side, x0, z0, open } = this.data, i = Math.floor((x - x0) / cell), j = Math.floor((z - z0) / cell);
    return i >= 0 && j >= 0 && i < side && j < side && open[j * side + i] === 1;
  }
  /** Room for something round. */
  fits(x: number, z: number, radius: number): boolean {
    const { cell } = this.data, n = Math.ceil(radius / cell);
    for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) if (Math.hypot(a, b) * cell <= radius && !this.isOpen(x + a * cell, z + b * cell)) return false;
    return true;
  }
  /** The nearest spot with room, by rings round (x, z); null if there is none within `far`. */
  nearestFit(x: number, z: number, radius: number, far = 4): [number, number] | null {
    if (this.fits(x, z, radius)) return [x, z];
    for (let r = this.data.cell; r < far; r += this.data.cell) for (let a = 0, n = Math.ceil((r * 6.3) / this.data.cell / 1.5); a < n; a++) {
      const X = x + Math.cos((a / n) * 6.2832) * r, Z = z + Math.sin((a / n) * 6.2832) * r;
      if (this.fits(X, Z, radius)) return [X, Z];
    }
    return null;
  }
  /** How much light gets from far away along (dx, dy, dz), a unit vector, to a point: 1 all, 0 none. */
  lightFrom(x: number, y: number, z: number, dx: number, dy: number, dz: number, far = 9): number {
    const { cell, side, x0, y0, z0, solid, layers } = this.data;
    let left = 1;
    for (let t = cell * 1.6; t < far && left > 0.02; t += cell) {
      const i = Math.floor((x + dx * t - x0) / cell), j = Math.floor((z + dz * t - z0) / cell), k = Math.floor((y + dy * t - y0) / cell);
      if (k >= layers || i < 0 || j < 0 || i >= side || j >= side) break;
      if (k >= 0) left *= 1 - (solid[(j * side + i) * layers + k] / 255) * 0.75;
    }
    return left;
  }
  /**
   * How far back one can stand and still see (x, y, z), for `steps` directions round it: at most `far`, and 0 where
   * something is in the way everywhere. `rise` is how much higher the eye is for each metre back. In a room that is just inside its walls.
   */
  standBack(x: number, y: number, z: number, far: number, rise = 0.3, steps = 48): Float32Array {
    const out = new Float32Array(steps), k = Math.hypot(1, rise);
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a);
      // Looked at from the near end outwards. Some of the way is left out: there stands what one looks at.
      for (let q = far; q > far * 0.2 && !out[i]; q -= far * 0.04) if (this.lightFrom(x + s * q * 0.4, y + rise * q * 0.4, z + c * q * 0.4, s / k, rise / k, c / k, q * k * 0.6) > 0.6) out[i] = q === far ? far : q * 0.93;
    }
    return out;
  }
  /** Where a ray meets the floor, or null. */
  hit(x: number, y: number, z: number, dx: number, dy: number, dz: number, far = 40): [number, number, number] | null {
    const s = this.data.cell * 0.5;
    for (let t = 0; t < far; t += s) if (y + dy * t < this.heightAt(x + dx * t, z + dz * t)) return this.inside(x + dx * t, z + dz * t) ? [x + dx * t, this.heightAt(x + dx * t, z + dz * t), z + dz * t] : null;
    return null;
  }
  private inside(x: number, z: number): boolean {
    const { cell, side, x0, z0 } = this.data;
    return x > x0 && z > z0 && x < x0 + side * cell && z < z0 + side * cell;
  }
}
