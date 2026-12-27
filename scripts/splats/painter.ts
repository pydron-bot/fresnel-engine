/**
 * Collects a place as soft spots that lie on its surfaces, and as triangles that stop the light.
 * What each spot looks like in the light is worked out later, in `light.ts`.
 */
import { add, beside, cross3, times, unit, type V3 } from './noise';

export interface Look {
  color: V3;
  /** Bent by the relief of the surface, where it is not the flat one's. */
  normal?: V3;
  /** 0 matt to 1 polished. */
  gloss?: number;
  /** Light that comes through from behind: leaves, petals. */
  through?: number;
  alpha?: number;
  sway?: number;
  glow?: V3;
  /** Looks for its light this far above itself: for what lies under a thin cover. */
  lift?: number;
}

class Floats {
  data = new Float32Array(1 << 16);
  n = 0;
  push(...v: number[]): void {
    if (this.n + v.length > this.data.length) {
      const more = new Float32Array(this.data.length * 2);
      more.set(this.data);
      this.data = more;
    }
    for (const x of v) this.data[this.n++] = x;
  }
}
/** Numbers of one spot. */
export const SPOT = 25;

export class Painter {
  /** x y z · normal · tangent · three widths · colour · normal in the light · gloss, through, alpha, sway · part · glow · lift */
  readonly spots = new Floats();
  readonly corners = new Floats();
  readonly shades = new Floats();
  /** Which part of the place is drawn now, to count and to weigh. */
  part = 0;
  readonly parts: { name: string; spots: number }[] = [];

  get count(): number {
    return this.spots.n / SPOT;
  }
  begin(name: string): void {
    this.parts.push({ name, spots: this.count });
    this.part = this.parts.length - 1;
  }

  /** One spot: across `t` it is `st` wide (standard deviation), across the other way `sb`, and `sn` thick. */
  spot(p: V3, n: V3, t: V3, st: number, sb: number, sn: number, look: Look): void {
    const c = look.color, m = look.normal ?? n;
    this.spots.push(...p, ...n, ...t, st, sb, sn, ...c, ...m, look.gloss ?? 0, look.through ?? 0, look.alpha ?? 0.97, look.sway ?? 0, this.part, look.glow ? look.glow[0] : 0, look.lift ?? 0);
  }
  stop(a: V3, b: V3, c: V3, color: V3, through = 0): void {
    this.corners.push(...a, ...b, ...c);
    this.shades.push(...color, through);
  }

  /** A flat patch with four corners in turn, covered with rows of spots about `wide` apart, long ones along `grain`. */
  patch([a, b, c, d]: V3[], wide: number, look: (p: V3, u: number, v: number) => Look, { grain = 1, solid = true, color = [0.4, 0.35, 0.3] as V3, along = false, random = Math.random } = {}): void {
    if (solid) {
      this.stop(a, b, c, color);
      this.stop(a, c, d, color);
    }
    const at = (u: number, v: number): V3 => {
      const lo = add(times(a, 1 - u), b, u), hi = add(times(d, 1 - u), c, u);
      return add(times(lo, 1 - v), hi, v);
    };
    const x = add(at(1, 0.5), at(0, 0.5), -1), y = add(at(0.5, 1), at(0.5, 0), -1), lx = Math.hypot(...x), ly = Math.hypot(...y);
    if (lx < 1e-4 || ly < 1e-4) return;
    const n = unit(cross3(x, y)), t = unit(x), long = along ? lx > ly : true, wx = wide * (long ? grain : 1), wy = wide * (long ? 1 : grain);
    const nx = Math.max(1, Math.round(lx / wx)), ny = Math.max(1, Math.round(ly / wy)), sx = lx / nx, sy = ly / ny;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const u = Math.min(1 - 0.35 / nx, Math.max(0.35 / nx, (i + 0.5 + (random() - 0.5) * 0.85 + (j % 2 ? 0.25 : -0.25) * (nx > 2 ? 1 : 0)) / nx)), v = Math.min(1 - 0.35 / ny, Math.max(0.35 / ny, (j + 0.5 + (random() - 0.5) * (ny > 3 ? 0.9 : 0.35)) / ny)), p = at(u, v);
      this.spot(p, n, t, Math.min(sx * 0.62, lx * 0.42), Math.min(sy * 0.62, ly * 0.42), Math.min(wide, sx, sy) * 0.14, look(p, u, v));
    }
    // Wide ones right under them close what shows between; not where a beam is thinner than they are.
    const w = wide * 2.3;
    if (Math.min(lx, ly) < w * 1.5) return;
    for (let j = 0; j < Math.round(ly / w); j++) for (let i = 0; i < Math.round(lx / w); i++) {
      const u = (i + 0.5 + (random() - 0.5) * 0.4) / Math.round(lx / w), v = (j + 0.5 + (random() - 0.5) * 0.4) / Math.round(ly / w), p = at(u, v), l = look(p, u, v);
      this.under(p, n, w * 0.9, times(l.color, 0.9), undefined, l);
    }
  }
  box(lo: V3, hi: V3, wide: number, look: (p: V3, u: number, v: number, n: V3) => Look, options: Parameters<Painter['patch']>[3] & { turn?: (p: V3) => V3; bottom?: boolean } = {}): void {
    const [x, y, z] = lo, [X, Y, Z] = hi, f = options.turn ?? ((p: V3): V3 => p);
    const faces: [V3[], V3][] = [
      [[[x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z]], [0, 0, 1]], [[[X, y, z], [x, y, z], [x, Y, z], [X, Y, z]], [0, 0, -1]],
      [[[X, y, Z], [X, y, z], [X, Y, z], [X, Y, Z]], [1, 0, 0]], [[[x, y, z], [x, y, Z], [x, Y, Z], [x, Y, z]], [-1, 0, 0]],
      [[[x, Y, Z], [X, Y, Z], [X, Y, z], [x, Y, z]], [0, 1, 0]],
    ];
    if (options.bottom) faces.push([[[x, y, z], [X, y, z], [X, y, Z], [x, y, Z]], [0, -1, 0]]);
    for (const [corners, n] of faces) this.patch(corners.map(f), wide, (p, u, v) => look(p, u, v, n), options);
  }

  /** A few wide spots just under a surface, so that nothing shines through between the small ones. They get the light of the surface itself. */
  under(p: V3, n: V3, wide: number, color: V3, lift = 0, like: Partial<Look> = {}): void {
    this.spot(add(p, n, -wide * 0.22), n, beside(n), wide * 0.8, wide * 0.8, wide * 0.05, { color, alpha: 1, lift: lift + wide * 0.22, gloss: like.gloss, glow: like.glow });
  }

  /** Something turned: `profile` gives points of radius and height from the bottom up, and inside down again. */
  turned(at: V3, profile: [number, number][], wide: number, look: (p: V3, angle: number, along: number) => Look, { color = [0.4, 0.3, 0.2] as V3, tilt = ((p: V3): V3 => p), sides = 20, random = Math.random } = {}): void {
    let along = 0;
    for (let i = 0; i + 1 < profile.length; i++) {
      const [r0, y0] = profile[i], [r1, y1] = profile[i + 1], long = Math.hypot(r1 - r0, y1 - y0);
      if (long < 1e-5) continue;
      const rows = Math.max(1, Math.round(long / wide)), out: [number, number] = [(y1 - y0) / long, (r0 - r1) / long];
      const point = (r: number, y: number, a: number): V3 => tilt([at[0] + Math.cos(a) * r, at[1] + y, at[2] + Math.sin(a) * r]);
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2, b = ((k + 1) / sides) * Math.PI * 2, [p, q, s, t] = [point(r0, y0, a), point(r0, y0, b), point(r1, y1, b), point(r1, y1, a)];
        if (r0 > 1e-4) this.stop(p, q, s, color);
        if (r1 > 1e-4) this.stop(p, s, t, color);
      }
      for (let j = 0; j < rows; j++) {
        const f = (j + 0.5) / rows, r = r0 + (r1 - r0) * f, y = y0 + (y1 - y0) * f, round = Math.max(3, Math.round((2 * Math.PI * r) / wide)), start = random() * 6;
        for (let k = 0; k < round; k++) {
          const a = start + ((k + (random() - 0.5) * 0.4) / round) * Math.PI * 2, p = point(r, y, a), o = tilt([at[0], at[1], at[2]]);
          const flat: V3 = [Math.cos(a) * out[0], out[1], Math.sin(a) * out[0]], n = unit(add(tilt([at[0] + flat[0], at[1] + flat[1], at[2] + flat[2]]), o, -1)), t = unit(add(tilt([at[0] - Math.sin(a), at[1], at[2] + Math.cos(a)]), o, -1));
          this.spot(p, n, t, Math.min(((2 * Math.PI * r) / round) * 0.56, Math.max(0.004, r * 0.5)), (long / rows) * 0.56, wide * 0.12, look(p, a, along + long * f));
        }
      }
      along += long;
    }
  }

  /** A bent stick, thick to thin, along points. */
  stick(points: V3[], radius: (f: number) => number, wide: number, look: (p: V3, angle: number, along: number) => Look, color: V3 = [0.2, 0.15, 0.1], random = Math.random): void {
    let along = 0;
    for (let i = 0; i + 1 < points.length; i++) {
      const a = points[i], b = points[i + 1], way = add(b, a, -1), long = Math.hypot(...way);
      if (long < 1e-5) continue;
      const d = unit(way), t = beside(d), s = cross3(d, t), f0 = i / (points.length - 1), f1 = (i + 1) / (points.length - 1), sides = 6;
      const ring = (p: V3, r: number, q: number): V3 => add(add(p, t, Math.cos(q) * r), s, Math.sin(q) * r);
      for (let k = 0; k < sides; k++) {
        const q = (k / sides) * Math.PI * 2, e = ((k + 1) / sides) * Math.PI * 2;
        this.stop(ring(a, radius(f0), q), ring(a, radius(f0), e), ring(b, radius(f1), e), color);
        this.stop(ring(a, radius(f0), q), ring(b, radius(f1), e), ring(b, radius(f1), q), color);
      }
      const thick = Math.max(radius(f0), radius(f1));
      if (thick < wide * 0.45) {
        // Thin twigs: a string of long spots.
        const n = Math.max(1, Math.round(long / Math.max(wide * 2, thick * 5)));
        for (let k = 0; k < n; k++) {
          const f = (k + 0.5) / n, p = add(a, way, f), r = radius(f0 + (f1 - f0) * f), q = random() * 6.28;
          this.spot(p, ring([0, 0, 0], 1, q), d, (long / n) * 0.5, r * 0.75, r * 0.75, look(p, q, along + long * f));
        }
      } else {
        const rows = Math.max(1, Math.round(long / (wide * 1.6)));
        for (let j = 0; j < rows; j++) {
          const f = (j + 0.5) / rows, r = radius(f0 + (f1 - f0) * f), round = Math.max(4, Math.round((2 * Math.PI * r) / wide)), start = random() * 6;
          for (let k = 0; k < round; k++) {
            const q = start + (k / round) * Math.PI * 2, n = ring([0, 0, 0], 1, q), p = add(add(a, way, f + ((random() - 0.5) * 0.6) / rows), n, r);
            this.spot(p, n, d, (long / rows) * 0.62, ((2 * Math.PI * r) / round) * 0.6, wide * 0.12, look(p, q, along + long * f));
          }
        }
      }
      along += long;
    }
  }

  /** A leaf or petal: one stretched spot, and two triangles in the way of the light. */
  leaf(p: V3, n: V3, t: V3, long: number, wide: number, look: Look, stops = true): void {
    this.spot(p, n, t, long * 0.33, wide * 0.36, Math.min(long, wide) * 0.05, look);
    if (!stops) return;
    const b = cross3(n, t), h = long * 0.5, w = wide * 0.42;
    this.stop(add(p, t, -h), add(p, b, w), add(p, t, h), look.color, look.through ?? 0);
    this.stop(add(p, t, -h), add(p, t, h), add(p, b, -w), look.color, look.through ?? 0);
  }
}
