/** Joints for the built-in solver: soft constraints solved in every substep, with the forces of the last one as a start. */
import { hingeAngle, type JointDef, type MassInfo } from './base';
import { mulQ, rotate, tangents, type Q4, type V3 } from './math';

/** What a joint needs of the bodies: flat arrays by slot, 3 or 6 numbers each (inertia: xx, yy, zz, xy, xz, yz). */
export interface BodyArrays {
  com: Float64Array;
  q: Float64Array;
  v: Float64Array;
  w: Float64Array;
  im: Float64Array;
  iw: Float64Array;
}

export interface Softness {
  bias: number;
  mass: number;
  impulse: number;
}

/** A spring-like constraint of a frequency (Hz) and damping ratio over a step, after Catto's "soft step". */
export function soft(hertz: number, ratio: number, h: number): Softness {
  if (!hertz) return { bias: 0, mass: 1, impulse: 0 };
  const w = 2 * Math.PI * hertz, a1 = 2 * ratio + h * w, a2 = h * w * a1, a3 = 1 / (1 + a2);
  return { bias: w / a1, mass: a2 * a3, impulse: a3 };
}

const R = new Float64Array(9);
const M = new Float64Array(6);
const X = new Float64Array(3);
/** A joint that was pulled apart closes no faster than this, m/s and rad/s, or it would whirl its bodies round. */
const CLOSE = 10;
const CLOSE_TURN = 20;
/** `bias`, or less where the gap is so wide that it would close too fast. */
function pull(bias: number, x: number, y: number, z: number, most: number): number {
  const v = bias * Math.sqrt(x * x + y * y + z * z);
  return v > most ? (bias * most) / v : bias;
}
const RIGID: Softness = { bias: 0, mass: 1, impulse: 0 };

/** x = M⁻¹·b for the symmetric matrix in M. */
function solve3(b0: number, b1: number, b2: number): void {
  const [a, b, c, d, e, f] = M; // xx yy zz xy xz yz
  const c0 = b * c - f * f, c1 = e * f - d * c, c2 = d * f - e * b, det = a * c0 + d * c1 + e * c2, k = det > 1e-30 ? 1 / det : 0;
  X[0] = k * (c0 * b0 + c1 * b1 + c2 * b2);
  X[1] = k * (c1 * b0 + (a * c - e * e) * b1 + (d * e - a * f) * b2);
  X[2] = k * (c2 * b0 + (d * e - a * f) * b1 + (a * b - d * d) * b2);
}

export class SolverJoint {
  /** Force so far, per substep: point or line (3), turning (3), limits (2), motor (1). */
  readonly sum = new Float64Array(9);
  private readonly la: V3;
  private readonly lb: V3;
  /** Two directions square to the axis, in a's frame. */
  private readonly side: Float64Array;
  private readonly turnBack: Q4;
  private a: number;
  private b: number;

  constructor(public def: JointDef, readonly infoA: MassInfo, readonly infoB: MassInfo) {
    this.a = def.a;
    this.b = def.b;
    this.la = [0, 1, 2].map((k) => def.anchorA[k] - infoA.center[k]) as V3;
    this.lb = [0, 1, 2].map((k) => def.anchorB[k] - infoB.center[k]) as V3;
    this.side = new Float64Array(6);
    tangents(def.axis[0], def.axis[1], def.axis[2], this.side, 0);
    this.turnBack = [-def.turn[0], -def.turn[1], -def.turn[2], def.turn[3]];
  }

  private push(B: BodyArrays, x: number, y: number, z: number, rax: number, ray: number, raz: number, rbx: number, rby: number, rbz: number): void {
    const { a, b } = this, { v, w, im, iw } = B, ma = im[a], mb = im[b];
    v[a * 3] -= ma * x;
    v[a * 3 + 1] -= ma * y;
    v[a * 3 + 2] -= ma * z;
    v[b * 3] += mb * x;
    v[b * 3 + 1] += mb * y;
    v[b * 3 + 2] += mb * z;
    turn(w, iw, a, -(ray * z - raz * y), -(raz * x - rax * z), -(rax * y - ray * x));
    turn(w, iw, b, rby * z - rbz * y, rbz * x - rbx * z, rbx * y - rby * x);
  }

  private twist(B: BodyArrays, x: number, y: number, z: number): void {
    turn(B.w, B.iw, this.a, -x, -y, -z);
    turn(B.w, B.iw, this.b, x, y, z);
  }

  /** Arms and the gap between the anchors, into R. */
  private arms(B: BodyArrays): void {
    const { a, b, la, lb } = this;
    rotate(B.q, a * 4, la[0], la[1], la[2], R, 0);
    rotate(B.q, b * 4, lb[0], lb[1], lb[2], R, 3);
    for (let k = 0; k < 3; k++) R[6 + k] = B.com[b * 3 + k] + R[3 + k] - B.com[a * 3 + k] - R[k];
  }

  private dir(B: BodyArrays, l: ArrayLike<number>, o: number, out: V3): V3 {
    rotate(B.q, this.a * 4, l[o], l[o + 1], l[o + 2], out, 0);
    return out;
  }

  warm(B: BodyArrays): void {
    const { sum: s, def } = this, u: V3 = [0, 0, 0];
    this.arms(B);
    const [rax, ray, raz, rbx, rby, rbz, dx, dy, dz] = R;
    if (def.kind === 'spring') {
      const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (l > 1e-9) this.push(B, (dx / l) * s[0], (dy / l) * s[0], (dz / l) * s[0], rax, ray, raz, rbx, rby, rbz);
      return;
    }
    if (def.kind === 'slider') {
      const line = (l: ArrayLike<number>, o: number, k: number): void => {
        this.dir(B, l, o, u);
        this.push(B, u[0] * k, u[1] * k, u[2] * k, rax + dx, ray + dy, raz + dz, rbx, rby, rbz);
      };
      line(this.side, 0, s[0]);
      line(this.side, 3, s[1]);
      line(def.axis, 0, s[6] - s[7] + s[8]);
    } else this.push(B, s[0], s[1], s[2], rax, ray, raz, rbx, rby, rbz);
    this.dir(B, def.axis, 0, u);
    const k = def.kind === 'hinge' ? s[6] - s[7] + s[8] : 0;
    this.twist(B, s[3] + u[0] * k, s[4] + u[1] * k, s[5] + u[2] * k);
  }

  solve(B: BodyArrays, h: number, held: Softness | null): void {
    const { def } = this, sf = held ?? RIGID;
    if (def.kind === 'spring') return this.spring(B, h);
    if (def.kind === 'hinge') {
      this.aboutAxis(B, h, sf);
      this.square(B, sf);
      this.point(B, sf);
    } else if (def.kind === 'ball') {
      if (def.force) this.hold(B, h);
      this.point(B, sf);
    } else if (def.kind === 'fixed') {
      this.angles(B, sf);
      this.point(B, sf);
    } else {
      this.alongAxis(B, h, sf);
      this.angles(B, sf);
      this.line(B, 0, sf);
      this.line(B, 1, sf);
    }
  }

  /** Keep the anchors together. */
  private point(B: BodyArrays, sf: Softness): void {
    const { a, b, sum } = this, { v, w, im, iw } = B;
    this.arms(B);
    const [rax, ray, raz, rbx, rby, rbz, cx, cy, cz] = R, m = im[a] + im[b];
    M[0] = M[1] = M[2] = m;
    M[3] = M[4] = M[5] = 0;
    arm(iw, a, rax, ray, raz);
    arm(iw, b, rbx, rby, rbz);
    const i = a * 3, j = b * 3, bias = pull(sf.bias, cx, cy, cz, CLOSE);
    const x = v[j] + w[j + 1] * rbz - w[j + 2] * rby - v[i] - w[i + 1] * raz + w[i + 2] * ray;
    const y = v[j + 1] + w[j + 2] * rbx - w[j] * rbz - v[i + 1] - w[i + 2] * rax + w[i] * raz;
    const z = v[j + 2] + w[j] * rby - w[j + 1] * rbx - v[i + 2] - w[i] * ray + w[i + 1] * rax;
    solve3(x + bias * cx, y + bias * cy, z + bias * cz);
    const px = -sf.mass * X[0] - sf.impulse * sum[0], py = -sf.mass * X[1] - sf.impulse * sum[1], pz = -sf.mass * X[2] - sf.impulse * sum[2];
    sum[0] += px;
    sum[1] += py;
    sum[2] += pz;
    this.push(B, px, py, pz, rax, ray, raz, rbx, rby, rbz);
  }

  /** How far b is turned from where the joint holds it, as a world rotation vector. */
  private error(B: BodyArrays, out: V3): V3 {
    const i = this.a * 4, j = this.b * 4, q = B.q;
    const d = mulQ(mulQ([-q[i], -q[i + 1], -q[i + 2], q[i + 3]], [q[j], q[j + 1], q[j + 2], q[j + 3]]), this.turnBack), s = d[3] < 0 ? -2 : 2;
    rotate(q, i, d[0] * s, d[1] * s, d[2] * s, out, 0);
    return out;
  }

  private both(B: BodyArrays): void {
    for (let k = 0; k < 6; k++) M[k] = B.iw[this.a * 6 + k] + B.iw[this.b * 6 + k];
  }

  /** Keep all three angles. */
  private angles(B: BodyArrays, sf: Softness): void {
    const { a, b, sum } = this, { w } = B, e = this.error(B, [0, 0, 0]), i = a * 3, j = b * 3, bias = pull(sf.bias, e[0], e[1], e[2], CLOSE_TURN);
    this.both(B);
    solve3(w[j] - w[i] + bias * e[0], w[j + 1] - w[i + 1] + bias * e[1], w[j + 2] - w[i + 2] + bias * e[2]);
    const x = -sf.mass * X[0] - sf.impulse * sum[3], y = -sf.mass * X[1] - sf.impulse * sum[4], z = -sf.mass * X[2] - sf.impulse * sum[5];
    sum[3] += x;
    sum[4] += y;
    sum[5] += z;
    this.twist(B, x, y, z);
  }

  /** A muscle: a spring in all three angles, no stronger than `force`. */
  private hold(B: BodyArrays, h: number): void {
    const { a, b, sum, def } = this, { w } = B, d = def.damping + h * def.stiffness;
    if (!(d > 0)) return;
    const e = this.error(B, [0, 0, 0]), i = a * 3, j = b * 3, g = 1 / (h * d), k = def.stiffness / d;
    this.both(B);
    M[0] += g;
    M[1] += g;
    M[2] += g;
    solve3(w[j] - w[i] + k * e[0] + g * sum[3], w[j + 1] - w[i + 1] + k * e[1] + g * sum[4], w[j + 2] - w[i + 2] + k * e[2] + g * sum[5]);
    let x = sum[3] - X[0], y = sum[4] - X[1], z = sum[5] - X[2];
    const l = Math.sqrt(x * x + y * y + z * z), most = def.force * h;
    if (l > most) {
      x *= most / l;
      y *= most / l;
      z *= most / l;
    }
    this.twist(B, x - sum[3], y - sum[4], z - sum[5]);
    sum[3] = x;
    sum[4] = y;
    sum[5] = z;
  }

  /** Keep the two hinge axes in line. */
  private square(B: BodyArrays, sf: Softness): void {
    const { a, b, sum, side, def } = this, { w, iw } = B, u: V3 = [0, 0, 0], s: V3 = [0, 0, 0], t: V3 = [0, 0, 0], i = a * 3, j = b * 3;
    this.dir(B, def.axis, 0, u);
    this.dir(B, side, 0, s);
    this.dir(B, side, 3, t);
    // The axis as b carries it.
    const l: V3 = [0, 0, 0];
    rotate(this.turnBack, 0, def.axis[0], def.axis[1], def.axis[2], l, 0);
    rotate(B.q, b * 4, l[0], l[1], l[2], l, 0);
    const ex = u[1] * l[2] - u[2] * l[1], ey = u[2] * l[0] - u[0] * l[2], ez = u[0] * l[1] - u[1] * l[0];
    this.both(B);
    const mul = (p: V3, q: V3): number =>
      p[0] * (M[0] * q[0] + M[3] * q[1] + M[4] * q[2]) + p[1] * (M[3] * q[0] + M[1] * q[1] + M[5] * q[2]) + p[2] * (M[4] * q[0] + M[5] * q[1] + M[2] * q[2]);
    const kss = mul(s, s), ktt = mul(t, t), kst = mul(s, t), det = kss * ktt - kst * kst;
    if (!(det > 1e-30)) return;
    const wx = w[j] - w[i], wy = w[j + 1] - w[i + 1], wz = w[j + 2] - w[i + 2];
    const cs = wx * s[0] + wy * s[1] + wz * s[2] + sf.bias * (ex * s[0] + ey * s[1] + ez * s[2]);
    const ct = wx * t[0] + wy * t[1] + wz * t[2] + sf.bias * (ex * t[0] + ey * t[1] + ez * t[2]);
    // The force so far is kept as a world vector, so it stays right as the hinge turns.
    const os = sum[3] * s[0] + sum[4] * s[1] + sum[5] * s[2], ot = sum[3] * t[0] + sum[4] * t[1] + sum[5] * t[2];
    const ps = (-sf.mass * (ktt * cs - kst * ct)) / det - sf.impulse * os, pt = (-sf.mass * (kss * ct - kst * cs)) / det - sf.impulse * ot;
    const x = s[0] * ps + t[0] * pt, y = s[1] * ps + t[1] * pt, z = s[2] * ps + t[2] * pt;
    turn(w, iw, a, -x, -y, -z);
    turn(w, iw, b, x, y, z);
    sum[3] = s[0] * (os + ps) + t[0] * (ot + pt);
    sum[4] = s[1] * (os + ps) + t[1] * (ot + pt);
    sum[5] = s[2] * (os + ps) + t[2] * (ot + pt);
  }

  /** Motor, then limits, along one free direction: `at` is where it is, `speed` how fast, `k` how light. */
  private free1(at: number, k: number, h: number, sf: Softness, speed: () => number, give: (p: number) => void): void {
    const { sum, def } = this, m = def.motor;
    if (!(k > 0)) return;
    if (m) {
      const most = m.force * h;
      let p: number;
      if ('speed' in m) p = sum[8] - (speed() - m.speed) / k;
      else {
        const d = m.damping + h * m.stiffness;
        if (d > 0) {
          const g = 1 / (h * d);
          p = sum[8] - (speed() + ((at - m.target) * m.stiffness) / d + g * sum[8]) / (k + g);
        } else p = 0;
      }
      p = Math.min(most, Math.max(-most, p));
      give(p - sum[8]);
      sum[8] = p;
    }
    if (!def.limits) return;
    for (let i = 0; i < 2; i++) {
      const sign = i ? -1 : 1, gap = sign * (at - def.limits[i]);
      const bias = gap > 0 ? gap / h : Math.max(sf.bias * gap, -4), ms = gap > 0 ? 1 : sf.mass, is = gap > 0 ? 0 : sf.impulse;
      const p = Math.max(0, sum[6 + i] - (ms * (sign * speed() + bias)) / k - is * sum[6 + i]);
      give(sign * (p - sum[6 + i]));
      sum[6 + i] = p;
    }
  }

  private aboutAxis(B: BodyArrays, h: number, sf: Softness): void {
    const { a, b, def } = this, { w, iw, q } = B, u: V3 = [0, 0, 0], i = a * 3, j = b * 3;
    if (!def.motor && !def.limits) return;
    this.dir(B, def.axis, 0, u);
    this.both(B);
    const k = u[0] * (M[0] * u[0] + M[3] * u[1] + M[4] * u[2]) + u[1] * (M[3] * u[0] + M[1] * u[1] + M[5] * u[2]) + u[2] * (M[4] * u[0] + M[5] * u[1] + M[2] * u[2]);
    this.free1(
      hingeAngle(def, q, a * 4, q, b * 4), k, h, sf,
      () => (w[j] - w[i]) * u[0] + (w[j + 1] - w[i + 1]) * u[1] + (w[j + 2] - w[i + 2]) * u[2],
      (p) => {
        turn(w, iw, a, -u[0] * p, -u[1] * p, -u[2] * p);
        turn(w, iw, b, u[0] * p, u[1] * p, u[2] * p);
      },
    );
  }

  /** Set up a line along u through b's anchor: how light the pair is along it, and its speed. */
  private along(B: BodyArrays, u: V3): { k: number; speed: () => number; give: (p: number) => void } {
    const { a, b } = this, { v, w, im, iw } = B, i = a * 3, j = b * 3;
    this.arms(B);
    const [rx, ry, rz, bx, by, bz, dx, dy, dz] = R, ax = rx + dx, ay = ry + dy, az = rz + dz;
    const px = ay * u[2] - az * u[1], py = az * u[0] - ax * u[2], pz = ax * u[1] - ay * u[0];
    const qx = by * u[2] - bz * u[1], qy = bz * u[0] - bx * u[2], qz = bx * u[1] - by * u[0];
    return {
      k: im[a] + im[b] + light(iw, a, px, py, pz) + light(iw, b, qx, qy, qz),
      speed: () =>
        (v[j] - v[i]) * u[0] + (v[j + 1] - v[i + 1]) * u[1] + (v[j + 2] - v[i + 2]) * u[2] + w[j] * qx + w[j + 1] * qy + w[j + 2] * qz - w[i] * px - w[i + 1] * py - w[i + 2] * pz,
      give: (p) => this.push(B, u[0] * p, u[1] * p, u[2] * p, ax, ay, az, bx, by, bz),
    };
  }

  private alongAxis(B: BodyArrays, h: number, sf: Softness): void {
    if (!this.def.motor && !this.def.limits) return;
    const u = this.dir(B, this.def.axis, 0, [0, 0, 0]), l = this.along(B, u);
    this.free1(R[6] * u[0] + R[7] * u[1] + R[8] * u[2], l.k, h, sf, l.speed, l.give);
  }

  /** Keep a slider from leaving its axis sideways. */
  private line(B: BodyArrays, n: 0 | 1, sf: Softness): void {
    const { sum } = this, u = this.dir(B, this.side, n * 3, [0, 0, 0]), l = this.along(B, u);
    if (!(l.k > 0)) return;
    const off = Math.min(CLOSE, Math.max(-CLOSE, sf.bias * (R[6] * u[0] + R[7] * u[1] + R[8] * u[2])));
    const p = (-sf.mass * (l.speed() + off)) / l.k - sf.impulse * sum[n];
    sum[n] += p;
    l.give(p);
  }

  private spring(B: BodyArrays, h: number): void {
    const { def, sum } = this, d = def.damping + h * def.stiffness;
    this.arms(B);
    const [rax, ray, raz, rbx, rby, rbz, x, y, z] = R, len = Math.sqrt(x * x + y * y + z * z);
    if (!(d > 0) || len < 1e-9) return;
    const { a, b } = this, { v, w, im, iw } = B, i = a * 3, j = b * 3, ux = x / len, uy = y / len, uz = z / len;
    const px = ray * uz - raz * uy, py = raz * ux - rax * uz, pz = rax * uy - ray * ux, qx = rby * uz - rbz * uy, qy = rbz * ux - rbx * uz, qz = rbx * uy - rby * ux;
    const k = im[a] + im[b] + light(iw, a, px, py, pz) + light(iw, b, qx, qy, qz), g = 1 / (h * d);
    const s =
      (v[j] - v[i]) * ux + (v[j + 1] - v[i + 1]) * uy + (v[j + 2] - v[i + 2]) * uz + w[j] * qx + w[j + 1] * qy + w[j + 2] * qz - w[i] * px - w[i + 1] * py - w[i + 2] * pz;
    const p = -(s + ((len - def.length) * def.stiffness) / d + g * sum[0]) / (k + g);
    sum[0] += p;
    this.push(B, ux * p, uy * p, uz * p, rax, ray, raz, rbx, rby, rbz);
  }
}

/** w += I⁻¹·t */
function turn(w: Float64Array, iw: Float64Array, s: number, x: number, y: number, z: number): void {
  const k = s * 6;
  w[s * 3] += iw[k] * x + iw[k + 3] * y + iw[k + 4] * z;
  w[s * 3 + 1] += iw[k + 3] * x + iw[k + 1] * y + iw[k + 5] * z;
  w[s * 3 + 2] += iw[k + 4] * x + iw[k + 5] * y + iw[k + 2] * z;
}

/** t · I⁻¹ · t */
function light(iw: Float64Array, s: number, x: number, y: number, z: number): number {
  const k = s * 6;
  return x * x * iw[k] + y * y * iw[k + 1] + z * z * iw[k + 2] + 2 * (x * y * iw[k + 3] + x * z * iw[k + 4] + y * z * iw[k + 5]);
}

/** M += −[r]·I⁻¹·[r]: how much a push at r moves that point by turning the body. */
function arm(iw: Float64Array, s: number, x: number, y: number, z: number): void {
  const k = s * 6, a = iw[k], b = iw[k + 1], c = iw[k + 2], d = iw[k + 3], e = iw[k + 4], f = iw[k + 5];
  M[0] += b * z * z + c * y * y - 2 * f * y * z;
  M[1] += a * z * z + c * x * x - 2 * e * x * z;
  M[2] += a * y * y + b * x * x - 2 * d * x * y;
  M[3] += e * y * z + f * x * z - d * z * z - c * x * y;
  M[4] += d * y * z + f * x * y - e * y * y - b * x * z;
  M[5] += d * x * z + e * x * y - f * x * x - a * y * z;
}
