/**
 * Building with outlines: walls drawn up from a plan with round corners, the slabs, tubes and floors that go with
 * them. Everything Palmera's kit makes at load goes through this into a few meshes with one material
 * (`material.ts`). Pure: no three.js.
 */
import { allAtOnce, type Steps } from '../../../src/core/steps';

/** So many corners or triangles are gone through in one piece, where a town is built beside a running game (`core/steps.ts`). */
export const AT_ONCE = 4000;

/** What a surface is, in its colour's alpha. `scripts/blender/curbside_palmera.py` writes the same numbers. */
export const FINISH = {
  lamp: 0, neon: 18, glass: 36, wall: 54, pool: 72, plaster: 90, metal: 108, chrome: 126, stone: 144, terrazzo: 162, canvas: 180, tile: 198, plank: 216, leaf: 234, gloss: 252,
} as const;
export type Finish = keyof typeof FINISH;
/** sRGB, 0..1. */
export type Rgb = readonly [number, number, number];

export const hex = (h: string): Rgb => [0, 2, 4].map((i) => parseInt(h.replace('#', '').slice(i, i + 2), 16) / 255) as unknown as Rgb;
export const shade = (c: Rgb, k: number): Rgb => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];
export const blend = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** The neon's colours, by number: `material.ts` works out the same from the number packed into a wall. */
export const ACCENTS = 8;
export function accent(k: number): Rgb {
  const h = (((k % ACCENTS) + ACCENTS) % ACCENTS) / ACCENTS;
  const ch = (o: number) => Math.min(1, Math.max(0, Math.abs(((h + o) % 1) * 6 - 3) - 1));
  return [0.14 + 0.86 * ch(0), 0.14 + 0.86 * ch(2 / 3), 0.14 + 0.86 * ch(1 / 3)];
}

/** How a wall's windows are laid out. */
export const WINDOWS = { ribbon: 0, pair: 1, french: 2, curtain: 3, blank: 4, shop: 5, port: 6, slit: 7 } as const;
export type Windows = keyof typeof WINDOWS;
/** The storeys' height over the lobby's, m. */
export const STOREY = 3.4;
export const LOBBY = 4.6;

/** What a wall carries for its shader: where it is in bays and storeys, its layout, neon and seed, and a bay's width. */
export interface Rooms { windows: Windows; accent: number; seed: number; bay?: number; /** The height, m, the first storey starts at. */ base?: number }
export const packRooms = (r: Rooms): number => (r.accent & 7) * 2048 + WINDOWS[r.windows] * 256 + (r.seed & 255);

/** A side of an outline: points with the way they face, and how long it is. Smooth within a side. */
export interface Side { p: readonly (readonly [x: number, z: number, nx: number, nz: number])[]; long: number; /** 0 front, 1 right, 2 back, 3 left; corners take the side they lead to, plus 0.5. */ face: number }
export type Outline = readonly Side[];

/** A rectangle round (0, 0), its front to +z, its corners rounded: front right, back right, back left, front left. Seen from above it runs clockwise from the front's left end. */
export function plan(w: number, d: number, round: readonly [number, number, number, number], x = 0, z = 0): Outline {
  const sides: Side[] = [], hw = w / 2, hd = d / 2;
  const [fr, br, bl, fl] = round.map((r) => Math.min(r, hw * 0.98, hd * 0.98));
  const line = (ax: number, az: number, bx: number, bz: number, nx: number, nz: number, face: number) => {
    const long = Math.hypot(bx - ax, bz - az);
    if (long > 0.02) sides.push({ p: [[x + ax, z + az, nx, nz], [x + bx, z + bz, nx, nz]], long, face });
  };
  const bend = (cx: number, cz: number, r: number, from: number, face: number) => {
    if (r < 0.02) return;
    const n = Math.max(2, Math.min(9, Math.round(1 + r * 1.6))), p: [number, number, number, number][] = [];
    for (let i = 0; i <= n; i++) { const a = from - (i / n) * (Math.PI / 2), nx = Math.cos(a), nz = Math.sin(a); p.push([x + cx + nx * r, z + cz + nz * r, nx, nz]); }
    sides.push({ p, long: (Math.PI / 2) * r, face });
  };
  line(-hw + fl, hd, hw - fr, hd, 0, 1, 0);
  bend(hw - fr, hd - fr, fr, Math.PI / 2, 0.5);
  line(hw, hd - fr, hw, -hd + br, 1, 0, 1);
  bend(hw - br, -hd + br, br, 0, 1.5);
  line(hw - br, -hd, -hw + bl, -hd, 0, -1, 2);
  bend(-hw + bl, -hd + bl, bl, -Math.PI / 2, 2.5);
  line(-hw, -hd + bl, -hw, hd - fl, -1, 0, 3);
  bend(-hw + fl, hd - fl, fl, -Math.PI, 3.5);
  return sides;
}
/** A round tower's outline, or part of one: from `a0` for `turn` radians, clockwise from above. */
export function ring(r: number, n: number, x = 0, z = 0, a0 = Math.PI / 2, turn = Math.PI * 2): Outline {
  const p: [number, number, number, number][] = [];
  for (let i = 0; i <= n; i++) { const a = a0 - (i / n) * turn, nx = Math.cos(a), nz = Math.sin(a); p.push([x + nx * r, z + nz * r, nx, nz]); }
  return [{ p, long: r * turn, face: 0 }];
}
/** The same outline, `by` m further out. */
export const grow = (o: Outline, by: number): Outline => o.map((s) => ({ ...s, p: s.p.map(([x, z, nx, nz]) => [x + nx * by, z + nz * by, nx, nz] as const) }));

const NO_ROOMS = [0, 0, WINDOWS.blank * 256, 3] as const;

export class Mesher {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly color: number[] = [];
  readonly face: number[] = [];
  readonly index: number[] = [];
  private cx = 0;
  private cz = 0;
  private cs = 1;
  private sn = 0;
  private up = 0;

  /** What is made next stands at (x, z), `y` up, turned by `rot`. */
  at(x: number, z: number, rot = 0, y = 0): this {
    this.cx = x; this.cz = z; this.cs = Math.cos(rot); this.sn = Math.sin(rot); this.up = y;
    return this;
  }
  get triangles(): number { return this.index.length / 3; }

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: Rgb, finish: Finish, rooms: readonly number[] = NO_ROOMS): number {
    this.position.push(this.cx + x * this.cs + z * this.sn, y + this.up, this.cz - x * this.sn + z * this.cs);
    this.normal.push(nx * this.cs + nz * this.sn, ny, -nx * this.sn + nz * this.cs);
    this.color.push(Math.min(1, c[0]), Math.min(1, c[1]), Math.min(1, c[2]), FINISH[finish] / 255);
    this.face.push(rooms[0], rooms[1], rooms[2], rooms[3]);
    return this.position.length / 3 - 1;
  }
  /** A triangle seen from the side its corners' normals point to, whichever way round they are given. */
  tri(a: number, b: number, c: number): void {
    const p = this.position, n = this.normal, A = a * 3, B = b * 3, C = c * 3;
    const ux = p[B] - p[A], uy = p[B + 1] - p[A + 1], uz = p[B + 2] - p[A + 2], vx = p[C] - p[A], vy = p[C + 1] - p[A + 1], vz = p[C + 2] - p[A + 2];
    const out = (uy * vz - uz * vy) * (n[A] + n[B] + n[C]) + (uz * vx - ux * vz) * (n[A + 1] + n[B + 1] + n[C + 1]) + (ux * vy - uy * vx) * (n[A + 2] + n[B + 2] + n[C + 2]);
    if (out < 0) this.index.push(a, c, b);
    else this.index.push(a, b, c);
  }
  /** Four corners in turn, either way round. */
  quad(a: number, b: number, c: number, d: number): void { this.tri(a, b, c); this.tri(a, c, d); }

  /** What is made, cut into squares `side` m wide by where each triangle's middle is, so that what is behind the camera costs nothing. */
  split(side: number): Mesher[] { return allAtOnce(this.splitSteps(side)); }

  /** The same, so many triangles at a time (`core/steps.ts`). */
  *splitSteps(side: number): Steps<Mesher[]> {
    const cells = new Map<string, { m: Mesher; own: Map<number, number> }>(), { position: p, normal, color, face, index } = this;
    for (let t = 0; t < index.length; t += 3) {
      if (t && t % (AT_ONCE * 3) === 0) yield 'split';
      const [a, b, c] = [index[t], index[t + 1], index[t + 2]], key = `${Math.floor((p[a * 3] + p[b * 3] + p[c * 3]) / 3 / side)},${Math.floor((p[a * 3 + 2] + p[b * 3 + 2] + p[c * 3 + 2]) / 3 / side)}`;
      let cell = cells.get(key);
      if (!cell) cells.set(key, cell = { m: new Mesher(), own: new Map() });
      const { m, own } = cell;
      for (const v of [a, b, c]) {
        let to = own.get(v);
        if (to === undefined) {
          own.set(v, to = m.position.length / 3);
          m.position.push(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]);
          m.normal.push(normal[v * 3], normal[v * 3 + 1], normal[v * 3 + 2]);
          m.color.push(...color.slice(v * 4, v * 4 + 4));
          m.face.push(...face.slice(v * 4, v * 4 + 4));
        }
        m.index.push(to);
      }
    }
    return [...cells.values()].map((c) => c.m);
  }

  /** A flat polygon, counter-clockwise from outside. */
  poly(p: readonly (readonly [number, number, number])[], c: Rgb, finish: Finish): void {
    const [a, b, d] = p, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const first = p.map((q) => this.vertex(q[0], q[1], q[2], nx, ny, nz, c, finish))[0];
    for (let i = 1; i + 1 < p.length; i++) this.tri(first, first + i, first + i + 1);
  }

  /** Walls up an outline from y0 to y1; `only`: which of its sides. `rooms`: their windows, whole bays to each side. */
  walls(o: Outline, y0: number, y1: number, c: Rgb, finish: Finish = 'plaster', rooms?: Rooms, only?: (s: Side) => boolean): void {
    for (const s of o) {
      if (only && !only(s)) continue;
      const bays = Math.max(1, Math.round(s.long / (rooms?.bay ?? 3.2))), bay = s.long / bays, code = rooms ? packRooms(rooms) : NO_ROOMS[2], base = rooms?.base ?? 0;
      let run = 0, before = -1;
      s.p.forEach(([x, z, nx, nz], i) => {
        if (i) run += Math.hypot(x - s.p[i - 1][0], z - s.p[i - 1][1]);
        const u = (run / s.long) * bays;
        const v = (y: number) => (y < base ? (y - base) / LOBBY : (y - base) / STOREY);
        const a = this.vertex(x, y0, z, nx, 0, nz, c, finish, rooms ? [u, v(y0 + 1e-3), code, bay] : undefined);
        this.vertex(x, y1, z, nx, 0, nz, c, finish, rooms ? [u, v(y1 - 1e-3), code, bay] : undefined);
        if (i) this.quad(before, a, a + 1, before + 1);
        before = a;
      });
    }
  }

  /** The flat top (or, `down`, the underside) of an outline. */
  cap(o: Outline, y: number, c: Rgb, finish: Finish, down = false): void {
    const p: number[] = [];
    let mx = 0, mz = 0, n = 0;
    for (const s of o) for (const q of s.p) { mx += q[0]; mz += q[1]; n++; }
    const mid = this.vertex(mx / n, y, mz / n, 0, down ? -1 : 1, 0, c, finish);
    for (const s of o) for (const q of s.p) p.push(this.vertex(q[0], y, q[1], 0, down ? -1 : 1, 0, c, finish));
    for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; if (down) this.tri(mid, b, a); else this.tri(mid, a, b); }
  }

  /** A ledge standing `out` m off an outline, from y0 to y1: an eyebrow, a canopy, a coping. Its underside in `c`, darker. */
  ledge(o: Outline, out: number, y0: number, y1: number, c: Rgb, finish: Finish = 'plaster', only?: (s: Side) => boolean, inside = 0): void {
    const under = shade(c, 0.72);
    for (const s of o) {
      if (only && !only(s)) continue;
      let before = -1;
      s.p.forEach(([x, z, nx, nz], i) => {
        const ox = x + nx * out, oz = z + nz * out, ix = x - nx * inside, iz = z - nz * inside;
        const a = this.vertex(ix, y1, iz, 0, 1, 0, c, finish);
        this.vertex(ox, y1, oz, 0, 1, 0, c, finish);
        this.vertex(ox, y1, oz, nx, 0, nz, c, finish);
        this.vertex(ox, y0, oz, nx, 0, nz, c, finish);
        this.vertex(ox, y0, oz, 0, -1, 0, under, finish);
        this.vertex(ix, y0, iz, 0, -1, 0, under, finish);
        if (i) for (const k of [0, 2, 4]) this.quad(before + k, before + k + 1, a + k + 1, a + k);
        before = a;
      });
      // The ends, where the ledge stops short of going round.
      if (only) for (const [q, way] of [[s.p[0], -1], [s.p[s.p.length - 1], 1]] as const) {
        const [x, z, nx, nz] = q, e: [number, number, number][] = [[x, y0, z], [x + nx * out, y0, z + nz * out], [x + nx * out, y1, z + nz * out], [x, y1, z]];
        this.poly(way < 0 ? e.reverse() : e, c, finish);
      }
    }
  }

  /** A neon tube along an outline, `out` m off it: three sides of it, the fourth faces the wall. */
  tube(o: Outline, out: number, y: number, c: Rgb, thick = 0.09, only?: (s: Side) => boolean): void {
    this.ledge(o, out + thick, y - thick / 2, y + thick / 2, c, 'neon', only, -out);
  }

  /** A block, its foot's middle at (x, y, z). `turn`: about its own axis. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, c: Rgb, finish: Finish = 'plaster', turn = 0, floor = false): void {
    const cs = Math.cos(turn), sn = Math.sin(turn), at = (u: number, v: number): [number, number] => [x + (u * w * cs + v * d * sn) / 2, z + (-u * w * sn + v * d * cs) / 2];
    const [a, b, e, f] = [at(-1, 1), at(1, 1), at(1, -1), at(-1, -1)];
    for (const [p, q] of [[a, b], [b, e], [e, f], [f, a]]) this.poly([[p[0], y, p[1]], [q[0], y, q[1]], [q[0], y + h, q[1]], [p[0], y + h, p[1]]], c, finish);
    this.poly([[a[0], y + h, a[1]], [b[0], y + h, b[1]], [e[0], y + h, e[1]], [f[0], y + h, f[1]]], c, finish);
    if (floor) this.poly([[f[0], y, f[1]], [e[0], y, e[1]], [b[0], y, b[1]], [a[0], y, a[1]]], shade(c, 0.7), finish);
  }

  /** A round post, sides smooth. */
  post(x: number, y0: number, z: number, y1: number, r: number, c: Rgb, finish: Finish = 'plaster', n = 7, r1 = r): void {
    let before = -1;
    for (let i = 0; i <= n; i++) {
      const a = -(i / n) * Math.PI * 2, nx = Math.cos(a), nz = Math.sin(a);
      const v = this.vertex(x + nx * r, y0, z + nz * r, nx, 0, nz, c, finish);
      this.vertex(x + nx * r1, y1, z + nz * r1, nx, 0, nz, c, finish);
      if (i) this.quad(before, v, v + 1, before + 1);
      before = v;
    }
  }

  /** A bar from a to b, `t` thick. */
  bar(a: readonly [number, number, number], b: readonly [number, number, number], t: number, c: Rgb, finish: Finish = 'metal'): void {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dy, dz) || 1;
    const flat = Math.hypot(dx, dz) / l > 0.1, ux = flat ? -dz / Math.hypot(dx, dz) : 1, uz = flat ? dx / Math.hypot(dx, dz) : 0;
    const vx = (dy * uz) / l, vy = (dz * ux - dx * uz) / l, vz = (-dy * ux) / l, h = t / 2;
    const p = (q: readonly [number, number, number], i: number, j: number): [number, number, number] => [q[0] + (ux * i + vx * j) * h, q[1] + vy * j * h, q[2] + (uz * i + vz * j) * h];
    const k: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let i = 0; i < 4; i++) { const [m, n] = [k[i], k[(i + 1) % 4]]; this.poly([p(a, ...m), p(a, ...n), p(b, ...n), p(b, ...m)].reverse() as [number, number, number][], c, finish); }
  }
}
