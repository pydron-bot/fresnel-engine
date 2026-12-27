/**
 * Which squares of the planet are drawn, and how fine. The planet is a cube blown up into a ball; each of its six faces
 * is a tree of squares, split in four where the camera is near. The mesh of a square slides into that of the next wider
 * one before it is swapped for it (after Strugar's CDLOD), and how far it has slid hangs on nothing but the distance, so
 * neighbours always agree on their shared edge.
 *
 * All of it in doubles, relative to the point under the camera; what goes to the GPU are short ways from there.
 */
import { heightAt, PLANET_RADIUS } from './shape';

/** For each cube face: its middle, and the ways its two sides run (right-handed, seen from outside). */
export const FACES: readonly (readonly [readonly number[], readonly number[], readonly number[]])[] = [
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
  [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];
/** Coarsest squares that are drawn: sixteen a face. The sums in the shader hold from here on. */
export const FIRST_LEVEL = 2;
export const LAST_LEVEL = 17;

export class Square {
  face = 0;
  level = 0;
  ix = 0;
  iy = 0;
  parent: Square | null = null;
  /** Middle of the square: across the face as angles, and as a unit direction. */
  u = 0;
  v = 0;
  x = 0;
  y = 0;
  z = 0;
  /** Half its side as an angle, and the radius of a ball round it, metres (without relief). */
  half = 0;
  reach = 0;
  /** A level box round it: a side of it (unit), how far it goes along that, across it, and down from the middle, metres. */
  tx = 0;
  ty = 0;
  tz = 0;
  long = 0;
  wide = 0;
  sag = 0;
  /** Middle of its heights above the sea, and how far the ground may lie above or below that, metres. Until it has
   * been measured, those of the square round it, which hold for it, too. */
  high = 0;
  rough = 0;
  measured = false;
  children: Square[] | null = null;
  /** Where its picture lies in the atlas (-1: nowhere yet), and how far that has faded in. */
  slot = -1;
  fade = 0;
  /** Metres above the sea its picture counts heights from. */
  base = 0;
  /** Frame it was last wanted in. */
  seen = -1;
  /** Frame a picture of it was asked for, and how much it is wanted. */
  asked = -1;
  want = 0;
  /** From the camera to its nearest corner, about, metres. */
  off = 1;

  constructor(face: number, level: number, ix: number, iy: number, parent: Square | null) {
    this.become(face, level, ix, iy, parent);
  }

  private become(face: number, level: number, ix: number, iy: number, parent: Square | null): void {
    this.face = face;
    this.level = level;
    this.ix = ix;
    this.iy = iy;
    this.parent = parent;
    this.children = null;
    this.slot = this.seen = this.asked = -1;
    this.fade = this.want = 0;
    const n = 2 ** level, R = PLANET_RADIUS;
    const half = (this.half = Math.PI / 4 / n), u = (this.u = ((ix + 0.5) / n) * (Math.PI / 2) - Math.PI / 4), w = (this.v = ((iy + 0.5) / n) * (Math.PI / 2) - Math.PI / 4);
    const [f, a, b] = FACES[face], ta = Math.tan(u), tb = Math.tan(w), l = 1 / Math.sqrt(1 + ta * ta + tb * tb);
    const x = (this.x = (f[0] + a[0] * ta + b[0] * tb) * l), y = (this.y = (f[1] + a[1] * ta + b[1] * tb) * l), z = (this.z = (f[2] + a[2] * ta + b[2] * tb) * l);
    // Along a face's middle lines a step of angle is that angle on the ball; nowhere is it more.
    this.reach = Math.SQRT2 * half * R * 1.02;
    const along = a[0] * x + a[1] * y + a[2] * z;
    let tx = a[0] - x * along, ty = a[1] - y * along, tz = a[2] - z * along;
    const m = 1 / Math.hypot(tx, ty, tz);
    tx *= m;
    ty *= m;
    tz *= m;
    this.tx = tx;
    this.ty = ty;
    this.tz = tz;
    let long = 0, wide = 0, sag = 0;
    for (let i = 0; i < 4; i++) {
      const di = (i & 1) * 2 - 1, dj = (i & 2) - 1;
      const p = Math.tan(u + di * half), q = Math.tan(w + dj * half), r = 1 / Math.sqrt(1 + p * p + q * q), cx = (f[0] + a[0] * p + b[0] * q) * r, cy = (f[1] + a[1] * p + b[1] * q) * r, cz = (f[2] + a[2] * p + b[2] * q) * r;
      const ex = (cx - x) * R, ey = (cy - y) * R, ez = (cz - z) * R;
      long = Math.max(long, Math.abs(ex * tx + ey * ty + ez * tz));
      wide = Math.max(wide, Math.abs(ex * (y * tz - z * ty) + ey * (z * tx - x * tz) + ez * (x * ty - y * tx)));
      sag = Math.max(sag, -(ex * x + ey * y + ez * z));
    }
    // A side bulges out between its corners, by no more than the ball does.
    this.long = long + sag * 0.6;
    this.wide = wide + sag * 0.6;
    this.sag = sag * 1.05;
    this.measured = false;
    this.high = parent ? parent.high : 2500;
    this.rough = parent ? parent.rough : 5000;
  }

  /** Works out how high and how rough the ground here is: nine looks at the land, the dearest part of a new square. */
  measure(): void {
    const { u, v, half } = this, [f, a, b] = FACES[this.face];
    let most = 0, least = 9000;
    for (let i = 0; i < 9; i++) {
      const p = Math.tan(u + ((i % 3) - 1) * half * 0.8), q = Math.tan(v + (((i / 3) | 0) - 1) * half * 0.8), r = 1 / Math.sqrt(1 + p * p + q * q);
      const h = Math.max(0, heightAt((f[0] + a[0] * p + b[0] * q) * r, (f[1] + a[1] * p + b[1] * q) * r, (f[2] + a[2] * p + b[2] * q) * r, this.reach / 12));
      most = Math.max(most, h);
      least = Math.min(least, h);
    }
    this.measured = true;
    this.high = (most + least) / 2;
    this.rough = Math.min(5000, (most - least) * 0.8 + this.reach * 0.04 + 2);
  }

  split(): Square[] {
    if (!this.children) {
      const { face, level, ix, iy } = this, four = spare.pop();
      if (four) for (let i = 0; i < 4; i++) four[i].become(face, level + 1, ix * 2 + (i & 1), iy * 2 + (i >> 1), this);
      this.children = four ?? [0, 1, 2, 3].map((i) => new Square(face, level + 1, ix * 2 + (i & 1), iy * 2 + (i >> 1), this));
    }
    return this.children;
  }
}
/** Squares let go of, four at a time, to be used again: a long journey makes no rubbish. */
const spare: Square[][] = [];

/** Side of a square of a level, metres (at a face's middle). */
export const sideOf = (level: number): number => ((Math.PI / 2) * PLANET_RADIUS) / 2 ** level;

/** The square of a level that a direction falls in. */
export function squareAt(roots: readonly Square[], x: number, y: number, z: number, level: number): Square {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  const face = ax >= ay && ax >= az ? (x > 0 ? 0 : 1) : ay >= az ? (y > 0 ? 2 : 3) : z > 0 ? 4 : 5;
  const [f, a, b] = FACES[face], d = x * f[0] + y * f[1] + z * f[2];
  let s = roots[face];
  const u = Math.atan((x * a[0] + y * a[1] + z * a[2]) / d), w = Math.atan((x * b[0] + y * b[1] + z * b[2]) / d);
  while (s.level < level) s = s.split()[(u > s.u ? 1 : 0) + (w > s.v ? 2 : 0)];
  return s;
}

export interface Eye {
  /** The point under the camera, a unit direction. */
  x: number;
  y: number;
  z: number;
  /** Camera height above the sea, and the height of the ground under it, metres. */
  altitude: number;
  ground: number;
}

/**
 * Picks the squares to draw. `spread` is how many of its own sides away a square is swapped for a wider one; under
 * about 4.7 the slide of one level would run into that of the next and leave cracks.
 */
export class SquarePicker {
  readonly roots = FACES.map((_, i) => new Square(i, 0, 0, 0, null));
  readonly picked: Square[] = [];
  count = 0;
  /** Side planes of the view, six times four numbers (normal and offset, camera at the origin). */
  readonly planes = new Float64Array(16);

  /** New squares measured in a frame, at most: about a millisecond's worth. */
  measures = 20;
  private left = 0;

  constructor(public spread: number, readonly most: number, readonly last = LAST_LEVEL) {}

  /** Out to where squares of a level are used. */
  range(level: number): number {
    return this.spread * sideOf(level);
  }

  pick(eye: Eye, frame: number): void {
    this.count = 0;
    this.left = this.measures;
    const horizon = Math.acos(PLANET_RADIUS / (PLANET_RADIUS + Math.max(eye.altitude, 1)));
    for (const r of this.roots) this.visit(r, eye, frame, horizon);
  }

  private visit(s: Square, eye: Eye, frame: number, horizon: number): void {
    if (!s.measured && this.left > 0) {
      this.left--;
      s.measure();
    }
    const { altitude, ground } = eye, up = s.x * eye.x + s.y * eye.y + s.z * eye.z;
    // Over the horizon?
    const wide = s.half * Math.SQRT2 * 1.02;
    if (s.level >= 1 && Math.acos(up > 1 ? 1 : up < -1 ? -1 : up) - wide > horizon + Math.sqrt((2 * (s.high + s.rough)) / PLANET_RADIUS)) return;
    const R = PLANET_RADIUS, h = R + ground, c = R + altitude;
    const x = s.x * h - eye.x * c, y = s.y * h - eye.y * c, z = s.z * h - eye.z * c;
    const lift = s.high - ground;
    if (s.level >= FIRST_LEVEL && !this.inView(s, x + s.x * lift, y + s.y * lift, z + s.z * lift)) return;
    const more = s.level < FIRST_LEVEL || (s.level < this.last && this.away(s, x, y, z) < this.range(s.level + 1));
    s.seen = frame;
    s.off = Math.max(Math.sqrt(x * x + y * y + z * z) - s.reach, altitude - ground, 1);
    if (more) {
      const four = s.split();
      for (let i = 0; i < 4; i++) this.visit(four[i], eye, frame, horizon);
      return;
    }
    if (this.count >= this.most) return;
    this.picked[this.count++] = s;
  }

  /** From the camera to the nearest that a square can be, its middle at (x, y, z). */
  private away(s: Square, x: number, y: number, z: number): number {
    const { tx, ty, tz } = s, a = Math.abs(x * tx + y * ty + z * tz) - s.long, b = Math.abs(x * (s.y * tz - s.z * ty) + y * (s.z * tx - s.x * tz) + z * (s.x * ty - s.y * tx)) - s.wide;
    // Seen from the square the camera is over its middle by this much; its rim hangs lower.
    const over = -(x * s.x + y * s.y + z * s.z), c = over > 0 ? over : -over - s.sag;
    return Math.sqrt((a > 0 ? a * a : 0) + (b > 0 ? b * b : 0) + (c > 0 ? c * c : 0));
  }

  private inView(s: Square, x: number, y: number, z: number): boolean {
    const p = this.planes, { tx, ty, tz } = s, wx = s.y * tz - s.z * ty, wy = s.z * tx - s.x * tz, wz = s.x * ty - s.y * tx;
    for (let i = 0; i < 16; i += 4) {
      const a = p[i], b = p[i + 1], c = p[i + 2], up = a * s.x + b * s.y + c * s.z;
      const reach = Math.abs(a * tx + b * ty + c * tz) * s.long + Math.abs(a * wx + b * wy + c * wz) * s.wide + (up > 0 ? up * s.rough : -up * (s.rough + s.sag));
      if (a * x + b * y + c * z < -reach) return false;
    }
    return true;
  }

  /** Lets go of squares not looked at for a while; `gone` is told of each. */
  prune(before: number, gone: (s: Square) => void): void {
    const walk = (s: Square): boolean => {
      if (!s.children) return s.seen < before && s.slot < 0;
      let idle = true;
      for (const c of s.children) idle = walk(c) && idle;
      if (idle) {
        s.children.forEach(gone);
        spare.push(s.children);
        s.children = null;
      }
      return idle && s.seen < before && s.slot < 0;
    };
    this.roots.forEach(walk);
  }
}
