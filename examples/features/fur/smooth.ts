/**
 * Smooth shapes from simple parts: rods with two radii and egg shapes, melted into each other, and the surface of the
 * whole as a mesh. Enough to model an animal in code: every part also says how much of a point is its own, which gives
 * the weights of the bones and the lie of the fur.
 */
export type P3 = readonly [number, number, number];

export interface Part {
  name: string;
  /** A rod from `a` to `b`, or an egg round `a` when `radii` is given. */
  a: P3;
  b?: P3;
  ra?: number;
  rb?: number;
  radii?: P3;
  /** Turn of an egg about x, y, z (radians, applied in that order). */
  turn?: P3;
  /** How softly it melts into what came before it, metres. */
  melt: number;
  /** Taken away instead of added. */
  carve?: boolean;
}

interface Ready extends Part {
  /** Rows of the inverse turn. */
  m: number[] | null;
}

export class SmoothShape {
  readonly parts: readonly Ready[];
  private readonly all: readonly number[];
  constructor(parts: readonly Part[]) {
    this.parts = parts.map((p) => ({ ...p, m: p.turn ? inverseTurn(p.turn) : null }));
    this.all = this.parts.map((_, i) => i);
  }

  /** The parts that can matter within `far` of a point: the others are too far off to melt into what is there. */
  near(x: number, y: number, z: number, far: number): number[] {
    const d = this.at(x, y, z);
    // (The distance to a flat egg can grow a little faster than the way to it.)
    return this.all.filter((i) => { const p = this.parts[i], e = this.part(i, x, y, z); return p.carve ? e < p.melt + far * 1.5 : e < Math.max(d, -0.01) + p.melt + far * 3; });
  }

  /** The distance to one part. */
  part(i: number, x: number, y: number, z: number): number {
    const p = this.parts[i], [ax, ay, az] = p.a;
    let px = x - ax, py = y - ay, pz = z - az;
    if (p.radii) {
      const { m, radii: [rx, ry, rz] } = p;
      if (m) {
        const qx = m[0] * px + m[1] * py + m[2] * pz, qy = m[3] * px + m[4] * py + m[5] * pz, qz = m[6] * px + m[7] * py + m[8] * pz;
        px = qx; py = qy; pz = qz;
      }
      // (`Math.hypot` takes several times as long as the root, and this is asked millions of times.)
      px /= rx; py /= ry; pz /= rz;
      const k0 = Math.sqrt(px * px + py * py + pz * pz), qx = px / rx, qy = py / ry, qz = pz / rz, k1 = Math.sqrt(qx * qx + qy * qy + qz * qz);
      return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
    }
    const [bx, by, bz] = p.b!, dx = bx - ax, dy = by - ay, dz = bz - az;
    const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)));
    px -= dx * t; py -= dy * t; pz -= dz * t;
    return Math.sqrt(px * px + py * py + pz * pz) - (p.ra! + (p.rb! - p.ra!) * t);
  }

  /** The distance to the whole, negative inside. */
  at(x: number, y: number, z: number, of: readonly number[] = this.all): number {
    let d = 1e3;
    for (const i of of) {
      const { melt, carve } = this.parts[i], e = this.part(i, x, y, z);
      if (carve) {
        const h = Math.max(0, melt - Math.abs(d + e)) / melt;
        d = Math.max(d, -e) + (h * h * melt) / 4;
      } else {
        const h = Math.max(0, melt - Math.abs(d - e)) / melt;
        d = Math.min(d, e) - (h * h * melt) / 4;
      }
    }
    return d;
  }

  /** The way out of it. */
  normal(x: number, y: number, z: number, out: number[] = [0, 0, 0], of: readonly number[] = this.all, e = 0.0015): number[] {
    const nx = this.at(x + e, y, z, of) - this.at(x - e, y, z, of), ny = this.at(x, y + e, z, of) - this.at(x, y - e, z, of), nz = this.at(x, y, z + e, of) - this.at(x, y, z - e, of);
    const l = Math.hypot(nx, ny, nz) || 1;
    out[0] = nx / l; out[1] = ny / l; out[2] = nz / l;
    return out;
  }

  /** How much of a point belongs to each part, adding up to 1. */
  shares(x: number, y: number, z: number, soft: number, out: number[]): number[] {
    let sum = 0, best = 1e9;
    for (let i = 0; i < this.parts.length; i++) {
      out[i] = this.parts[i].carve ? 1e9 : this.part(i, x, y, z);
      best = Math.min(best, out[i]);
    }
    for (let i = 0; i < this.parts.length; i++) sum += out[i] = out[i] > 1e8 ? 0 : Math.exp((best - out[i]) / soft);
    for (let i = 0; i < this.parts.length; i++) out[i] /= sum;
    return out;
  }
}

function inverseTurn([x, y, z]: P3): number[] {
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
  // Rz · Ry · Rx, transposed.
  return [
    cz * cy, sz * cy, -sy,
    cz * sy * sx - sz * cx, sz * sy * sx + cz * cx, cy * sx,
    cz * sy * cx + sz * sx, sz * sy * cx - cz * sx, cy * cx,
  ];
}

export interface Surface {
  position: Float32Array;
  normal: Float32Array;
  index: Uint32Array;
}

/** Lines of a grid from `from` to `to`, `step(v)` apart. */
export function gridLine(from: number, to: number, step: (v: number) => number): Float32Array {
  const out = [from];
  while (out[out.length - 1] < to) out.push(out[out.length - 1] + step(out[out.length - 1]));
  return Float32Array.from(out);
}

/**
 * The surface as a mesh, one point in each cell of the grid that the surface runs through (surface nets), then moved
 * onto it. Blocks of cells far from the surface are skipped, so a fine grid is quick.
 */
export function surfaceOf(shape: SmoothShape, xs: Float32Array, ys: Float32Array, zs: Float32Array): Surface {
  const nx = xs.length, ny = ys.length, nz = zs.length, BLOCK = 6;
  const values = new Float32Array(nx * ny * nz).fill(1), known = new Uint8Array(nx * ny * nz);
  const at = (i: number, j: number, k: number): number => i + nx * (j + ny * k), bx = Math.ceil(nx / BLOCK), by = Math.ceil(ny / BLOCK), lists = new Map<number, number[]>();
  for (let k = 0; k < nz; k += BLOCK) for (let j = 0; j < ny; j += BLOCK) for (let i = 0; i < nx; i += BLOCK) {
    const i1 = Math.min(nx - 1, i + BLOCK), j1 = Math.min(ny - 1, j + BLOCK), k1 = Math.min(nz - 1, k + BLOCK);
    const half = Math.hypot(xs[i1] - xs[i], ys[j1] - ys[j], zs[k1] - zs[k]) / 2;
    const d = shape.at((xs[i] + xs[i1]) / 2, (ys[j] + ys[j1]) / 2, (zs[k] + zs[k1]) / 2);
    if (Math.abs(d) > half * 1.7) {
      if (d < 0) for (let c = k; c <= k1; c++) for (let b = j; b <= j1; b++) for (let a = i; a <= i1; a++) if (!known[at(a, b, c)]) values[at(a, b, c)] = -1;
      continue;
    }
    const of = shape.near((xs[i] + xs[i1]) / 2, (ys[j] + ys[j1]) / 2, (zs[k] + zs[k1]) / 2, half);
    lists.set(i / BLOCK + bx * (j / BLOCK + by * (k / BLOCK)), of);
    for (let c = k; c <= k1; c++) for (let b = j; b <= j1; b++) for (let a = i; a <= i1; a++) {
      const n = at(a, b, c);
      if (known[n]) continue;
      known[n] = 1;
      values[n] = shape.at(xs[a], ys[b], zs[c], of);
    }
  }
  const cell = new Int32Array(nx * ny * nz).fill(-1), position: number[] = [], normal: number[] = [], index: number[] = [];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], v = new Float32Array(8), n = [0, 0, 0];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) if ((v[c] = values[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]) < 0) mask |= 1 << c;
    if (mask === 0 || mask === 255) continue;
    let x = 0, y = 0, z = 0, m = 0;
    for (const [a, b] of EDGES) {
      if (v[a] < 0 === v[b] < 0) continue;
      const t = v[a] / (v[a] - v[b]);
      x += (a & 1) + t * ((b & 1) - (a & 1));
      y += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1));
      z += (a >> 2) + t * ((b >> 2) - (a >> 2));
      m++;
    }
    x = xs[i] + (x / m) * (xs[i + 1] - xs[i]);
    y = ys[j] + (y / m) * (ys[j + 1] - ys[j]);
    z = zs[k] + (z / m) * (zs[k + 1] - zs[k]);
    const of = lists.get(Math.floor(i / BLOCK) + bx * (Math.floor(j / BLOCK) + by * Math.floor(k / BLOCK)));
    for (let s = 0; s < 2; s++) {
      const d = shape.at(x, y, z, of);
      shape.normal(x, y, z, n, of);
      x -= n[0] * d * 0.9; y -= n[1] * d * 0.9; z -= n[2] * d * 0.9;
    }
    cell[at(i, j, k)] = position.length / 3;
    position.push(x, y, z);
    normal.push(...shape.normal(x, y, z, n, of));
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) index.push(a, c, b, b, c, d);
    else index.push(a, b, c, b, d, c);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = values[at(i, j, k)] < 0;
    if (s !== values[at(i + 1, j, k)] < 0) quad(cell[at(i, j - 1, k - 1)], cell[at(i, j, k - 1)], cell[at(i, j - 1, k)], cell[at(i, j, k)], !s);
    if (s !== values[at(i, j + 1, k)] < 0) quad(cell[at(i - 1, j, k - 1)], cell[at(i - 1, j, k)], cell[at(i, j, k - 1)], cell[at(i, j, k)], !s);
    if (s !== values[at(i, j, k + 1)] < 0) quad(cell[at(i - 1, j - 1, k)], cell[at(i, j - 1, k)], cell[at(i - 1, j, k)], cell[at(i, j, k)], !s);
  }
  return { position: Float32Array.from(position), normal: Float32Array.from(normal), index: Uint32Array.from(index) };
}
