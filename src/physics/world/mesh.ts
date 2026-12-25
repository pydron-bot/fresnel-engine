/** Triangles to collide with: a mesh with a box tree over it, or a height field read off its grid. */

import { crosses } from './tree';

const FLAT = 0.9962; // cos 5°: edges flatter than this don't catch what slides over them.
const LEAF = 4;

export class TriangleSet {
  readonly count: number;
  /** Unit normal per triangle. */
  readonly normals: Float64Array;
  /** Per triangle edge (0→1, 1→2, 2→0): the triangle across it, −1 at a rim, −2 where the two are flat or hollow. */
  readonly across: Int32Array;
  readonly min: [number, number, number] = [Infinity, Infinity, Infinity];
  readonly max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  private readonly nodes: Float64Array;
  private readonly links: Int32Array;
  private readonly order: Int32Array;

  /** `grid`: a height field, solid all the way down below its surface. */
  constructor(
    readonly verts: Float64Array,
    readonly tris: Int32Array,
    readonly grid: { columns: number; rows: number; x0: number; z0: number; dx: number; dz: number } | null = null,
  ) {
    const n = (this.count = tris.length / 3);
    this.normals = new Float64Array(n * 3);
    for (let t = 0; t < n; t++) {
      const a = tris[t * 3] * 3, b = tris[t * 3 + 1] * 3, c = tris[t * 3 + 2] * 3;
      const ux = verts[b] - verts[a], uy = verts[b + 1] - verts[a + 1], uz = verts[b + 2] - verts[a + 2];
      const vx = verts[c] - verts[a], vy = verts[c + 1] - verts[a + 1], vz = verts[c + 2] - verts[a + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.sqrt(x * x + y * y + z * z) || 1;
      this.normals[t * 3] = x / l;
      this.normals[t * 3 + 1] = y / l;
      this.normals[t * 3 + 2] = z / l;
    }
    for (let i = 0; i < verts.length; i++) {
      this.min[i % 3] = Math.min(this.min[i % 3], verts[i]);
      this.max[i % 3] = Math.max(this.max[i % 3], verts[i]);
    }
    this.across = this.neighbours();
    this.order = new Int32Array(grid ? 0 : n);
    this.nodes = new Float64Array(grid ? 0 : 6 * (2 * n + 1));
    this.links = new Int32Array(grid ? 0 : 2 * (2 * n + 1));
    if (!grid) this.build();
  }

  get bytes(): number {
    return [this.verts, this.tris, this.normals, this.across, this.nodes, this.links, this.order].reduce((s, a) => s + a.byteLength, 0);
  }

  private neighbours(): Int32Array {
    const { verts, tris, normals } = this;
    // Corners at the same place count as one: a model's are split wherever its shading is.
    const span = Math.max(this.max[0] - this.min[0], this.max[1] - this.min[1], this.max[2] - this.min[2], 1e-9);
    const cell = span * 1e-6;
    const seen = new Map<string, number>();
    const weld = new Int32Array(verts.length / 3);
    for (let i = 0; i < weld.length; i++) {
      if (this.grid) {
        weld[i] = i;
        continue;
      }
      const key = `${Math.round(verts[i * 3] / cell)},${Math.round(verts[i * 3 + 1] / cell)},${Math.round(verts[i * 3 + 2] / cell)}`;
      const old = seen.get(key);
      if (old === undefined) seen.set(key, i);
      weld[i] = old ?? i;
    }
    const n = weld.length, half = new Map<number, number>();
    for (let e = 0; e < tris.length; e++) half.set(weld[tris[e]] * n + weld[tris[e % 3 === 2 ? e - 2 : e + 1]], e);
    const out = new Int32Array(tris.length);
    for (let e = 0; e < tris.length; e++) {
      const o = half.get(weld[tris[e % 3 === 2 ? e - 2 : e + 1]] * n + weld[tris[e]]);
      if (o === undefined) {
        out[e] = -1;
        continue;
      }
      const t = (e / 3) | 0, u = (o / 3) | 0, far = tris[u * 3 + (((o % 3) + 2) % 3)] * 3, near = tris[e] * 3;
      const flat = normals[t * 3] * normals[u * 3] + normals[t * 3 + 1] * normals[u * 3 + 1] + normals[t * 3 + 2] * normals[u * 3 + 2] > FLAT;
      const below =
        normals[t * 3] * (verts[far] - verts[near]) + normals[t * 3 + 1] * (verts[far + 1] - verts[near + 1]) + normals[t * 3 + 2] * (verts[far + 2] - verts[near + 2]) < 0;
      out[e] = flat || !below ? -2 : u;
    }
    return out;
  }

  /**
   * Triangles near the segment from o along the unit vector d for `far`, grown by (hx, hy, hz). A height field is read
   * in short stretches: `from` is where to go on, and the return value is the next one, or −1 at the end.
   */
  sweep(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, from: number, far: number, hx: number, hy: number, hz: number, out: number[]): number {
    out.length = 0;
    const g = this.grid;
    let to = far;
    if (g) {
      const flat = Math.max(Math.abs(dx) / g.dx, Math.abs(dz) / g.dz);
      if (flat > 1e-9) to = Math.min(far, from + 4 / flat);
      const ax = ox + dx * from, bx = ox + dx * to, ay = oy + dy * from, by = oy + dy * to, az = oz + dz * from, bz = oz + dz * to;
      out.length = this.query(
        Math.min(ax, bx) - hx, Math.min(ay, by) - hy, Math.min(az, bz) - hz, Math.max(ax, bx) + hx, Math.max(ay, by) + hy, Math.max(az, bz) + hz, out,
      );
      return to < far ? to : -1;
    }
    if (!this.count) return -1;
    const { nodes, links, order } = this;
    let top = 0;
    STACK[top++] = 0;
    while (top) {
      const node = STACK[--top], o = node * 6;
      if (!crosses(ox, oy, oz, dx, dy, dz, far, nodes[o] - hx, nodes[o + 1] - hy, nodes[o + 2] - hz, nodes[o + 3] + hx, nodes[o + 4] + hy, nodes[o + 5] + hz)) continue;
      if (links[node * 2] >= 0) {
        STACK[top++] = links[node * 2];
        STACK[top++] = links[node * 2 + 1];
      } else for (let i = -links[node * 2] - 1; i < links[node * 2 + 1]; i++) out.push(order[i]);
    }
    return -1;
  }

  private build(): void {
    const { verts, tris, order, nodes, links, count } = this;
    const mid = new Float64Array(count * 3);
    for (let t = 0; t < count; t++) {
      order[t] = t;
      for (let k = 0; k < 3; k++) mid[t * 3 + k] = verts[tris[t * 3] * 3 + k] + verts[tris[t * 3 + 1] * 3 + k] + verts[tris[t * 3 + 2] * 3 + k];
    }
    let next = 1;
    const split = (node: number, from: number, to: number): void => {
      const o = node * 6;
      for (let k = 0; k < 3; k++) {
        nodes[o + k] = Infinity;
        nodes[o + 3 + k] = -Infinity;
      }
      for (let i = from; i < to; i++)
        for (let c = 0; c < 3; c++)
          for (let k = 0; k < 3; k++) {
            const v = verts[tris[order[i] * 3 + c] * 3 + k];
            if (v < nodes[o + k]) nodes[o + k] = v;
            if (v > nodes[o + 3 + k]) nodes[o + 3 + k] = v;
          }
      if (to - from <= LEAF) {
        links[node * 2] = -from - 1;
        links[node * 2 + 1] = to;
        return;
      }
      let axis = 0;
      for (let k = 1; k < 3; k++) if (nodes[o + 3 + k] - nodes[o + k] > nodes[o + 3 + axis] - nodes[o + axis]) axis = k;
      order.subarray(from, to).sort((a, b) => mid[a * 3 + axis] - mid[b * 3 + axis] || a - b);
      const at = (from + to) >> 1, left = next++, right = next++;
      links[node * 2] = left;
      links[node * 2 + 1] = right;
      split(left, from, at);
      split(right, at, to);
    };
    if (count) split(0, 0, count);
  }

  /** Triangles whose box touches this one, into `out`; the count is returned. In ascending order for a height field only. */
  query(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, out: number[]): number {
    let n = 0;
    const g = this.grid;
    if (g) {
      if (y0 > this.max[1]) return 0;
      const cols = g.columns - 1, rows = g.rows - 1;
      const c0 = Math.max(0, Math.floor((x0 - g.x0) / g.dx)), c1 = Math.min(cols - 1, Math.floor((x1 - g.x0) / g.dx));
      const r0 = Math.max(0, Math.floor((z0 - g.z0) / g.dz)), r1 = Math.min(rows - 1, Math.floor((z1 - g.z0) / g.dz));
      for (let r = r0; r <= r1; r++)
        for (let c = c0; c <= c1; c++) {
          const v = r * g.columns + c;
          const h = Math.max(this.verts[v * 3 + 1], this.verts[v * 3 + 4], this.verts[(v + g.columns) * 3 + 1], this.verts[(v + g.columns) * 3 + 4]);
          if (h < y0) continue;
          const t = (r * cols + c) * 2;
          out[n++] = t;
          out[n++] = t + 1;
        }
      return n;
    }
    if (!this.count) return 0;
    const { nodes, links, order, verts, tris } = this;
    let top = 0;
    STACK[top++] = 0;
    while (top) {
      const node = STACK[--top], o = node * 6;
      if (nodes[o] > x1 || nodes[o + 3] < x0 || nodes[o + 1] > y1 || nodes[o + 4] < y0 || nodes[o + 2] > z1 || nodes[o + 5] < z0) continue;
      if (links[node * 2] >= 0) {
        STACK[top++] = links[node * 2];
        STACK[top++] = links[node * 2 + 1];
        continue;
      }
      for (let i = -links[node * 2] - 1; i < links[node * 2 + 1]; i++) {
        const t = order[i], a = tris[t * 3] * 3, b = tris[t * 3 + 1] * 3, c = tris[t * 3 + 2] * 3;
        if (Math.min(verts[a], verts[b], verts[c]) > x1 || Math.max(verts[a], verts[b], verts[c]) < x0) continue;
        if (Math.min(verts[a + 1], verts[b + 1], verts[c + 1]) > y1 || Math.max(verts[a + 1], verts[b + 1], verts[c + 1]) < y0) continue;
        if (Math.min(verts[a + 2], verts[b + 2], verts[c + 2]) > z1 || Math.max(verts[a + 2], verts[b + 2], verts[c + 2]) < z0) continue;
        out[n++] = t;
      }
    }
    return n;
  }
}

const STACK = new Int32Array(128);

export function heightTriangles(columns: number, rows: number, heights: ArrayLike<number>, width: number, depth: number): TriangleSet {
  const dx = width / (columns - 1), dz = depth / (rows - 1), x0 = -width / 2, z0 = -depth / 2;
  const verts = new Float64Array(columns * rows * 3), tris = new Int32Array((columns - 1) * (rows - 1) * 6);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < columns; c++) {
      const v = r * columns + c;
      verts[v * 3] = x0 + c * dx;
      verts[v * 3 + 1] = heights[v];
      verts[v * 3 + 2] = z0 + r * dz;
    }
  let k = 0;
  for (let r = 0; r < rows - 1; r++)
    for (let c = 0; c < columns - 1; c++) {
      const v = r * columns + c;
      tris[k++] = v;
      tris[k++] = v + columns;
      tris[k++] = v + 1;
      tris[k++] = v + 1;
      tris[k++] = v + columns;
      tris[k++] = v + columns + 1;
    }
  return new TriangleSet(verts, tris, { columns, rows, x0, z0, dx, dz });
}
