/**
 * The contacts of the built-in solver: up to four points per flat patch, kept from tick to tick with the forces that
 * held them, and solved as soft constraints in every substep (after Catto's Soft Step solver in Box2D 3).
 */
import type { Patch } from './collide';
import type { BodyArrays, Softness } from './joints';
import { matrix, rotateInverse, square, tangents } from './math';

/**
 * Numbers kept per patch: pair key, slots a and b, point count, normal (a to b), friction impulses (two ways across and
 * a twist), then per point x, y, z, separation, feature id and normal impulse; last the normal impulse of the whole tick.
 */
export const RECORD = 35;
export const POINTS = 10;
export const POINT = 6;
/**
 * Per point: rA×n, rB×n, those through the inverse inertias, and the mass felt. Then closing speed, most and sum, the
 * separation now, and the point in the frames of both bodies.
 */
const VN = 13;
const MOST = 14;
const SUM = 15;
const NOW = 16;
const LOCAL = 17;
const STRIDE = 23;
/** Per patch: normal and two tangents, the tangents' rows, then the twist's mass and lever and the middle's row. */
const ACROSS = 9;
const TWIST = ACROSS + 26;
const LEVER = TWIST + 1;
/** The mean of the points' rows, and the mass felt there. */
const MEAN = LEVER + 1;
const PATCH = MEAN + 13;
/** Contact points this close, m, from one tick to the next are the same one. */
const SAME = 0.05;
/** Slower impacts than this, m/s, don't bounce, so things come to rest. */
const BOUNCE = 0.5;
/** Faster ones, m/s, are stopped before the substeps, so that their force isn't carried over as if it were weight. */
const IMPACT = 2;
/** Something this many times heavier than what it rests on takes a second pass, or the light one chatters its way out. */
const LADEN = 10;
/** Overlap is undone no faster than this, m/s. */
const PUSH_OUT = 3;

export class ContactList {
  rec = new Float64Array(RECORD * 64);
  count = 0;
  private rows = new Float64Array(STRIDE * 4 * 64);
  private dirs = new Float64Array(PATCH * 64);
  /** Friction, restitution, and whether one side can't move. */
  private mat = new Float64Array(3 * 64);
  private readonly struck: number[] = [];
  private readonly laden: number[] = [];
  /** How every body is turned, as {@link matrix} gives it. */
  private turns = new Float64Array(0);

  get bytes(): number {
    return this.rec.byteLength + this.rows.byteLength + this.dirs.byteLength + this.mat.byteLength;
  }

  clear(): void {
    this.count = 0;
  }

  /** Put back records that were saved. */
  load(rec: Float64Array): void {
    for (this.count = 0; this.count < rec.length / RECORD; this.count++) this.room();
    this.rec.set(rec);
  }

  private room(): void {
    if ((this.count + 1) * RECORD <= this.rec.length) return;
    const grow = (a: Float64Array): Float64Array<ArrayBuffer> => {
      const b = new Float64Array(a.length * 2);
      b.set(a);
      return b;
    };
    this.rec = grow(this.rec);
    this.rows = grow(this.rows);
    this.dirs = grow(this.dirs);
    this.mat = grow(this.mat);
  }

  /** Add a patch, keeping the four points that hold best. Returns where its record starts. */
  add(key: number, a: number, b: number, p: Patch, friction: number, restitution: number): number {
    this.room();
    const n = this.count++, o = n * RECORD, { rec } = this;
    rec[o] = key;
    rec[o + 1] = a;
    rec[o + 2] = b;
    rec[o + 4] = p.nx;
    rec[o + 5] = p.ny;
    rec[o + 6] = p.nz;
    const kept = p.count > 4 ? best(p) : p.count;
    rec[o + 3] = kept;
    for (let i = 0; i < kept; i++) {
      const k = p.count > 4 ? PICK[i] : i, at = o + POINTS + i * POINT;
      rec[at] = p.p[k * 3];
      rec[at + 1] = p.p[k * 3 + 1];
      rec[at + 2] = p.p[k * 3 + 2];
      rec[at + 3] = p.sep[k];
      rec[at + 4] = p.id[k];
      rec[at + 5] = 0;
    }
    rec[o + 7] = rec[o + 8] = rec[o + 9] = rec[o + RECORD - 1] = 0;
    this.mat[n * 3] = friction;
    this.mat[n * 3 + 1] = restitution;
    return o;
  }

  /** Take over the forces of an earlier record of the same pair for the points that are still there. */
  inherit(o: number, old: Float64Array, from: number): void {
    const { rec } = this;
    if (rec[o + 4] * old[from + 4] + rec[o + 5] * old[from + 5] + rec[o + 6] * old[from + 6] < 0.95) return;
    let same = false, used = 0, done = 0;
    for (let turn = 0; turn < 2; turn++)
      for (let i = 0; i < rec[o + 3]; i++) {
        const at = o + POINTS + i * POINT;
        if (done & (1 << i)) continue;
        // The same feature, or else the nearest point: corners that sit right on an edge change their name all the time.
        let best = SAME * SAME, match = -1;
        for (let j = 0; j < old[from + 3]; j++) {
          const k = from + POINTS + j * POINT;
          if (used & (1 << j)) continue;
          if (!turn && old[k + 4] !== rec[at + 4]) continue;
          const d = turn ? square(old[k] - rec[at]) + square(old[k + 1] - rec[at + 1]) + square(old[k + 2] - rec[at + 2]) : 0;
          if (d >= best) continue;
          best = d;
          match = j;
        }
        if (match < 0) continue;
        used |= 1 << match;
        done |= 1 << i;
        rec[at + 5] = old[from + POINTS + match * POINT + 5];
        same = true;
      }
    if (same) for (let k = 7; k < 10; k++) rec[o + k] = old[from + k];
  }

  /** Work out everything that stays the same through the substeps. */
  prepare(B: BodyArrays, tick: number): void {
    const { rec, rows, dirs, mat } = this, { com, q, v, w, im, iw } = B;
    this.struck.length = 0;
    this.burdened(im);
    for (let n = 0; n < this.count; n++) {
      const o = n * RECORD, a = rec[o + 1], b = rec[o + 2], d = n * PATCH, count = rec[o + 3];
      const nx = (dirs[d] = rec[o + 4]), ny = (dirs[d + 1] = rec[o + 5]), nz = (dirs[d + 2] = rec[o + 6]);
      tangents(nx, ny, nz, dirs, d + 3);
      mat[n * 3 + 2] = im[a] === 0 || im[b] === 0 ? 1 : 0;
      let fast = false, x = 0, y = 0, z = 0, close = Infinity, m = 0;
      for (let i = 0; i < count; i++) close = Math.min(close, rec[o + POINTS + i * POINT + 3]);
      for (let i = 0; i < count; i++) {
        const at = o + POINTS + i * POINT, r = (n * 4 + i) * STRIDE;
        this.row(rows, r, B, a, b, rec[at], rec[at + 1], rec[at + 2], nx, ny, nz);
        rows[r + VN] =
          nx * (v[b * 3] - v[a * 3]) + ny * (v[b * 3 + 1] - v[a * 3 + 1]) + nz * (v[b * 3 + 2] - v[a * 3 + 2]) +
          rows[r + 3] * w[b * 3] + rows[r + 4] * w[b * 3 + 1] + rows[r + 5] * w[b * 3 + 2] - rows[r] * w[a * 3] - rows[r + 1] * w[a * 3 + 1] - rows[r + 2] * w[a * 3 + 2];
        rows[r + MOST] = rows[r + SUM] = 0;
        rows[r + NOW] = rec[at + 3];
        rotateInverse(q, a * 4, rec[at] - com[a * 3], rec[at + 1] - com[a * 3 + 1], rec[at + 2] - com[a * 3 + 2], rows, r + LOCAL);
        rotateInverse(q, b * 4, rec[at] - com[b * 3], rec[at + 1] - com[b * 3 + 1], rec[at + 2] - com[b * 3 + 2], rows, r + LOCAL + 3);
        if (rows[r + VN] < -IMPACT && rec[at + 3] + rows[r + VN] * tick < 0) fast = true;
        if (rec[at + 3] > close + 0.005) continue;
        x += rec[at];
        y += rec[at + 1];
        z += rec[at + 2];
        m++;
      }
      if (fast) this.struck.push(n);
      const mean = d + MEAN;
      dirs.fill(0, mean, mean + 13);
      for (let i = 0; i < count; i++) for (let k = 0; k < 12; k++) dirs[mean + k] += rows[(n * 4 + i) * STRIDE + k] / count;
      let heavy = im[a] + im[b];
      for (let k = 0; k < 6; k++) heavy += dirs[mean + k] * dirs[mean + 6 + k];
      dirs[mean + 12] = heavy > 0 ? 1 / heavy : 0;
      // Friction works on the middle of the patch, and against twisting it.
      x /= m;
      y /= m;
      z /= m;
      this.row(dirs, d + ACROSS, B, a, b, x, y, z, dirs[d + 3], dirs[d + 4], dirs[d + 5]);
      this.row(dirs, d + ACROSS + 13, B, a, b, x, y, z, dirs[d + 6], dirs[d + 7], dirs[d + 8]);
      let lever = 0;
      for (let i = 0; i < count; i++) {
        const at = o + POINTS + i * POINT;
        if (rec[at + 3] <= close + 0.005) lever += Math.sqrt(square(rec[at] - x) + square(rec[at + 1] - y) + square(rec[at + 2] - z)) / m;
      }
      dirs[d + LEVER] = lever;
      let k = 0;
      for (const s of [a * 6, b * 6]) k += nx * nx * iw[s] + ny * ny * iw[s + 1] + nz * nz * iw[s + 2] + 2 * (nx * ny * iw[s + 3] + nx * nz * iw[s + 4] + ny * nz * iw[s + 5]);
      dirs[d + TWIST] = k > 0 ? 1 / k : 0;
    }
  }

  /** Find the patches of light bodies that carry heavy ones. */
  private burdened(im: Float64Array): void {
    const { rec, laden } = this, light = new Set<number>();
    laden.length = 0;
    for (let n = 0; n < this.count; n++) {
      const a = rec[n * RECORD + 1], b = rec[n * RECORD + 2];
      if (!im[a] || !im[b]) continue;
      if (im[a] >= LADEN * im[b]) light.add(a);
      else if (im[b] >= LADEN * im[a]) light.add(b);
    }
    if (light.size) for (let n = 0; n < this.count; n++) if (light.has(rec[n * RECORD + 1]) || light.has(rec[n * RECORD + 2])) laden.push(n);
  }

  /** What a push along (x, y, z) at a point does to two bodies: 13 numbers. */
  private row(out: Float64Array, k: number, B: BodyArrays, a: number, b: number, px: number, py: number, pz: number, x: number, y: number, z: number): void {
    const { com, im, iw } = B, ia = a * 6, ib = b * 6;
    const ax = px - com[a * 3], ay = py - com[a * 3 + 1], az = pz - com[a * 3 + 2], bx = px - com[b * 3], by = py - com[b * 3 + 1], bz = pz - com[b * 3 + 2];
    const ux = ay * z - az * y, uy = az * x - ax * z, uz = ax * y - ay * x, wx = by * z - bz * y, wy = bz * x - bx * z, wz = bx * y - by * x;
    out[k] = ux;
    out[k + 1] = uy;
    out[k + 2] = uz;
    out[k + 3] = wx;
    out[k + 4] = wy;
    out[k + 5] = wz;
    out[k + 6] = iw[ia] * ux + iw[ia + 3] * uy + iw[ia + 4] * uz;
    out[k + 7] = iw[ia + 3] * ux + iw[ia + 1] * uy + iw[ia + 5] * uz;
    out[k + 8] = iw[ia + 4] * ux + iw[ia + 5] * uy + iw[ia + 2] * uz;
    out[k + 9] = iw[ib] * wx + iw[ib + 3] * wy + iw[ib + 4] * wz;
    out[k + 10] = iw[ib + 3] * wx + iw[ib + 1] * wy + iw[ib + 5] * wz;
    out[k + 11] = iw[ib + 4] * wx + iw[ib + 5] * wy + iw[ib + 2] * wz;
    const sum = im[a] + im[b] + ux * out[k + 6] + uy * out[k + 7] + uz * out[k + 8] + wx * out[k + 9] + wy * out[k + 10] + wz * out[k + 11];
    out[k + 12] = sum > 0 ? 1 / sum : 0;
  }

  /** Push along a row. */
  private push(B: BodyArrays, rows: Float64Array, k: number, a: number, b: number, x: number, y: number, z: number, p: number): void {
    const { v, w, im } = B, i = a * 3, j = b * 3, ma = im[a] * p, mb = im[b] * p;
    v[i] -= ma * x;
    v[i + 1] -= ma * y;
    v[i + 2] -= ma * z;
    w[i] -= rows[k + 6] * p;
    w[i + 1] -= rows[k + 7] * p;
    w[i + 2] -= rows[k + 8] * p;
    v[j] += mb * x;
    v[j + 1] += mb * y;
    v[j + 2] += mb * z;
    w[j] += rows[k + 9] * p;
    w[j + 1] += rows[k + 10] * p;
    w[j + 2] += rows[k + 11] * p;
  }

  private twist(B: BodyArrays, a: number, b: number, x: number, y: number, z: number, p: number): void {
    const { w, iw } = B, ia = a * 6, ib = b * 6;
    x *= p;
    y *= p;
    z *= p;
    w[a * 3] -= iw[ia] * x + iw[ia + 3] * y + iw[ia + 4] * z;
    w[a * 3 + 1] -= iw[ia + 3] * x + iw[ia + 1] * y + iw[ia + 5] * z;
    w[a * 3 + 2] -= iw[ia + 4] * x + iw[ia + 5] * y + iw[ia + 2] * z;
    w[b * 3] += iw[ib] * x + iw[ib + 3] * y + iw[ib + 4] * z;
    w[b * 3 + 1] += iw[ib + 3] * x + iw[ib + 1] * y + iw[ib + 5] * z;
    w[b * 3 + 2] += iw[ib + 4] * x + iw[ib + 5] * y + iw[ib + 2] * z;
  }

  /** Stop the hard impacts of this tick. */
  impacts(B: BodyArrays, tick: number): void {
    const { rec, rows, struck } = this;
    if (!struck.length) return;
    const held: number[] = [];
    for (const n of struck) {
      const o = n * RECORD;
      held.push(rec[o + 7], rec[o + 8], rec[o + 9]);
      rec[o + 7] = rec[o + 8] = rec[o + 9] = 0;
      for (let i = 0, at = o + POINTS + 5; i < rec[o + 3]; i++, at += POINT) {
        held.push(rec[at]);
        rec[at] = 0;
      }
    }
    for (let turn = 0; turn < 8; turn++) for (const n of struck) this.one(B, 1 / tick, null, n, (turn & 1) === 1);
    let k = 0;
    for (const n of struck) {
      const o = n * RECORD;
      for (let c = 7; c < 10; c++) rec[o + c] = held[k++];
      for (let i = 0, at = o + POINTS + 5; i < rec[o + 3]; i++, at += POINT) {
        rows[(n * 4 + i) * STRIDE + SUM] += rec[at];
        rec[at] = held[k++];
      }
    }
  }

  warm(B: BodyArrays): void {
    const { rec, rows, dirs } = this;
    for (let n = 0; n < this.count; n++) {
      const o = n * RECORD, a = rec[o + 1], b = rec[o + 2], d = n * PATCH;
      for (let i = 0; i < rec[o + 3]; i++) {
        const p = rec[o + POINTS + i * POINT + 5];
        if (p !== 0) this.push(B, rows, (n * 4 + i) * STRIDE, a, b, dirs[d], dirs[d + 1], dirs[d + 2], p);
      }
      if (rec[o + 7] !== 0) this.push(B, dirs, d + ACROSS, a, b, dirs[d + 3], dirs[d + 4], dirs[d + 5], rec[o + 7]);
      if (rec[o + 8] !== 0) this.push(B, dirs, d + ACROSS + 13, a, b, dirs[d + 6], dirs[d + 7], dirs[d + 8], rec[o + 8]);
      if (rec[o + 9] !== 0) this.twist(B, a, b, dirs[d], dirs[d + 1], dirs[d + 2], rec[o + 9]);
    }
  }

  /**
   * One pass over every contact. With `push` overlaps are pushed out, softly; without, only what is still closing is stopped.
   */
  solve(B: BodyArrays, h: number, push: Softness | null, pushFixed: Softness | null): void {
    const rate = 1 / h, { mat } = this;
    if (push) for (let n = 0; n < this.count; n++) this.one(B, rate, mat[n * 3 + 2] ? pushFixed : push, n, false);
    else {
      for (let n = this.count; n--; ) this.one(B, rate, null, n, true);
      for (const n of this.laden) this.one(B, rate, null, n, false);
    }
  }

  /** How far apart every point is, now that the bodies have moved. */
  measure(B: BodyArrays): void {
    const { rec, rows, dirs } = this, { com, q } = B;
    if (this.turns.length < q.length * 2.25) this.turns = new Float64Array(q.length * 2.25);
    const R = this.turns;
    for (let k = 0; k * 4 < q.length; k++) matrix(q, k * 4, R, k * 9);
    for (let n = 0; n < this.count; n++) {
      const o = n * RECORD, a = rec[o + 1], b = rec[o + 2], d = n * PATCH, f = a * 9, g = b * 9, nx = dirs[d], ny = dirs[d + 1], nz = dirs[d + 2];
      const go = nx * (com[b * 3] - com[a * 3]) + ny * (com[b * 3 + 1] - com[a * 3 + 1]) + nz * (com[b * 3 + 2] - com[a * 3 + 2]);
      for (let i = 0; i < rec[o + 3]; i++) {
        const r = (n * 4 + i) * STRIDE, l = r + LOCAL;
        const x = rows[l], y = rows[l + 1], z = rows[l + 2], u = rows[l + 3], v = rows[l + 4], w = rows[l + 5];
        rows[r + NOW] = rec[o + POINTS + i * POINT + 3] + go
          + nx * (R[g] * u + R[g + 1] * v + R[g + 2] * w - R[f] * x - R[f + 1] * y - R[f + 2] * z)
          + ny * (R[g + 3] * u + R[g + 4] * v + R[g + 5] * w - R[f + 3] * x - R[f + 4] * y - R[f + 5] * z)
          + nz * (R[g + 6] * u + R[g + 7] * v + R[g + 8] * w - R[f + 6] * x - R[f + 7] * y - R[f + 8] * z);
      }
    }
  }

  private one(B: BodyArrays, rate: number, sf: Softness | null, n: number, back: boolean): void {
    const { rec, rows, dirs, mat } = this, { v, w, im } = B;
    const o = n * RECORD, sa = rec[o + 1], sb = rec[o + 2], a = sa * 3, b = sb * 3, ma = im[sa], mb = im[sb], d = n * PATCH, count = rec[o + 3];
    const nx = dirs[d], ny = dirs[d + 1], nz = dirs[d + 2];
    let vax = v[a], vay = v[a + 1], vaz = v[a + 2], wax = w[a], way = w[a + 1], waz = w[a + 2];
    let vbx = v[b], vby = v[b + 1], vbz = v[b + 2], wbx = w[b], wby = w[b + 1], wbz = w[b + 2], load = 0;
    if (count > 1) {
      // The middle of the patch first: a box that lands or stands flat then gets the same push at every corner, and
      // towers don't lean the way the corners happen to be numbered.
      let sep = 0, old = 0, least = Infinity;
      for (let i = 0; i < count; i++) {
        const p = rec[o + POINTS + i * POINT + 5];
        sep += rows[(n * 4 + i) * STRIDE + NOW];
        old += p;
        if (p < least) least = p;
      }
      sep /= count;
      const m = d + MEAN;
      const u = nx * (vbx - vax) + ny * (vby - vay) + nz * (vbz - vaz) + dirs[m + 3] * wbx + dirs[m + 4] * wby + dirs[m + 5] * wbz - dirs[m] * wax - dirs[m + 1] * way - dirs[m + 2] * waz;
      let bias = 0, ms = 1, is = 0;
      if (sep > 0) bias = sep * rate;
      else if (sf) {
        bias = Math.max(-PUSH_OUT, sf.bias * sep);
        ms = sf.mass;
        is = sf.impulse;
      }
      // No corner may be left pulling.
      const j = Math.max(-dirs[m + 12] * ms * (u + bias) - is * old, -least * count), jx = nx * j, jy = ny * j, jz = nz * j;
      for (let i = 0; i < count; i++) rec[o + POINTS + i * POINT + 5] += j / count;
      vax -= ma * jx;
      vay -= ma * jy;
      vaz -= ma * jz;
      wax -= dirs[m + 6] * j;
      way -= dirs[m + 7] * j;
      waz -= dirs[m + 8] * j;
      vbx += mb * jx;
      vby += mb * jy;
      vbz += mb * jz;
      wbx += dirs[m + 9] * j;
      wby += dirs[m + 10] * j;
      wbz += dirs[m + 11] * j;
    }
    for (let k = 0; k < count; k++) {
      const i = back ? count - 1 - k : k, at = o + POINTS + i * POINT, r = (n * 4 + i) * STRIDE;
      const s = rows[r + NOW];
      const u =
        nx * (vbx - vax) + ny * (vby - vay) + nz * (vbz - vaz) + rows[r + 3] * wbx + rows[r + 4] * wby + rows[r + 5] * wbz - rows[r] * wax - rows[r + 1] * way - rows[r + 2] * waz;
      let bias = 0, ms = 1, is = 0;
      if (s > 0) bias = s * rate;
      else if (sf) {
        bias = sf.bias * s;
        if (bias < -PUSH_OUT) bias = -PUSH_OUT;
        ms = sf.mass;
        is = sf.impulse;
      }
      const old = rec[at + 5];
      let p = old - rows[r + 12] * ms * (u + bias) - is * old;
      if (p < 0) p = 0;
      const j = p - old;
      load += p;
      rec[at + 5] = p;
      if (p > rows[r + MOST]) rows[r + MOST] = p;
      const jx = nx * j, jy = ny * j, jz = nz * j;
      vax -= ma * jx;
      vay -= ma * jy;
      vaz -= ma * jz;
      wax -= rows[r + 6] * j;
      way -= rows[r + 7] * j;
      waz -= rows[r + 8] * j;
      vbx += mb * jx;
      vby += mb * jy;
      vbz += mb * jz;
      wbx += rows[r + 9] * j;
      wby += rows[r + 10] * j;
      wbz += rows[r + 11] * j;
    }
    // Friction only stops what still slides once overlaps have been pushed out, and is held to the push it was given.
    const s = d + ACROSS, t = s + 13, most = mat[n * 3] * load;
    if (!sf && (most > 0 || rec[o + 7] !== 0 || rec[o + 8] !== 0)) {
      const sx = dirs[d + 3], sy = dirs[d + 4], sz = dirs[d + 5], tx = dirs[d + 6], ty = dirs[d + 7], tz = dirs[d + 8];
      const x = vbx - vax, y = vby - vay, z = vbz - vaz;
      const us = sx * x + sy * y + sz * z + dirs[s + 3] * wbx + dirs[s + 4] * wby + dirs[s + 5] * wbz - dirs[s] * wax - dirs[s + 1] * way - dirs[s + 2] * waz;
      const ut = tx * x + ty * y + tz * z + dirs[t + 3] * wbx + dirs[t + 4] * wby + dirs[t + 5] * wbz - dirs[t] * wax - dirs[t + 1] * way - dirs[t + 2] * waz;
      let ps = rec[o + 7] - dirs[s + 12] * us, pt = rec[o + 8] - dirs[t + 12] * ut;
      const l = ps * ps + pt * pt;
      if (l > most * most) {
        const k = most / Math.sqrt(l);
        ps *= k;
        pt *= k;
      }
      const js = ps - rec[o + 7], jt = pt - rec[o + 8];
      rec[o + 7] = ps;
      rec[o + 8] = pt;
      const jx = sx * js + tx * jt, jy = sy * js + ty * jt, jz = sz * js + tz * jt;
      vax -= ma * jx;
      vay -= ma * jy;
      vaz -= ma * jz;
      wax -= dirs[s + 6] * js + dirs[t + 6] * jt;
      way -= dirs[s + 7] * js + dirs[t + 7] * jt;
      waz -= dirs[s + 8] * js + dirs[t + 8] * jt;
      vbx += mb * jx;
      vby += mb * jy;
      vbz += mb * jz;
      wbx += dirs[s + 9] * js + dirs[t + 9] * jt;
      wby += dirs[s + 10] * js + dirs[t + 10] * jt;
      wbz += dirs[s + 11] * js + dirs[t + 11] * jt;
    }
    v[a] = vax;
    v[a + 1] = vay;
    v[a + 2] = vaz;
    w[a] = wax;
    w[a + 1] = way;
    w[a + 2] = waz;
    v[b] = vbx;
    v[b + 1] = vby;
    v[b + 2] = vbz;
    w[b] = wbx;
    w[b + 1] = wby;
    w[b + 2] = wbz;
    if (!sf && (dirs[d + LEVER] > 0 || rec[o + 9] !== 0)) {
      const old = rec[o + 9], top = most * dirs[d + LEVER];
      const u = nx * (wbx - wax) + ny * (wby - way) + nz * (wbz - waz), p = Math.min(top, Math.max(-top, old - dirs[d + TWIST] * u));
      if (p === old) return;
      rec[o + 9] = p;
      this.twist(B, sa, sb, nx, ny, nz, p - old);
    }
  }

  /** Count this substep's push towards the tick's. */
  tally(): void {
    const { rec, rows } = this;
    for (let n = 0; n < this.count; n++)
      for (let i = 0; i < rec[n * RECORD + 3]; i++) rows[(n * 4 + i) * STRIDE + SUM] += rec[n * RECORD + POINTS + i * POINT + 5];
  }

  /** Bounce, once the substeps have stopped everything; then total up. */
  finish(B: BodyArrays): void {
    const { rec, rows, dirs, mat } = this, { v, w } = B;
    for (let n = 0; n < this.count; n++) {
      const o = n * RECORD, sa = rec[o + 1], sb = rec[o + 2], a = sa * 3, b = sb * 3, d = n * PATCH, e = mat[n * 3 + 1];
      let sum = 0;
      for (let i = 0; i < rec[o + 3]; i++) {
        const r = (n * 4 + i) * STRIDE;
        if (e > 0 && rows[r + VN] < -BOUNCE && rows[r + MOST] > 0) {
          const x = dirs[d], y = dirs[d + 1], z = dirs[d + 2], at = o + POINTS + i * POINT;
          const u =
            x * (v[b] - v[a]) + y * (v[b + 1] - v[a + 1]) + z * (v[b + 2] - v[a + 2]) + rows[r + 3] * w[b] + rows[r + 4] * w[b + 1] + rows[r + 5] * w[b + 2] -
            rows[r] * w[a] - rows[r + 1] * w[a + 1] - rows[r + 2] * w[a + 2];
          const old = rec[at + 5], p = Math.max(0, old - rows[r + 12] * (u + e * rows[r + VN]));
          rec[at + 5] = p;
          rows[r + SUM] += p - old;
          this.push(B, rows, r, sa, sb, x, y, z, p - old);
        }
        sum += rows[r + SUM];
      }
      rec[o + RECORD - 1] = sum;
    }
  }
}

const PICK = new Int32Array(4);
/** The four points that cover the most: the deepest, the furthest from it, then the widest to each side. */
function best(p: Patch): number {
  const at = p.p, far = (i: number, j: number): number => square(at[i * 3] - at[j * 3]) + square(at[i * 3 + 1] - at[j * 3 + 1]) + square(at[i * 3 + 2] - at[j * 3 + 2]);
  const a = p.deepest();
  let b = -1, top = 1e-10;
  for (let i = 0; i < p.count; i++) {
    const s = far(i, a);
    if (s > top) {
      top = s;
      b = i;
    }
  }
  PICK[0] = a;
  if (b < 0) return 1;
  PICK[1] = b;
  const ux = at[b * 3] - at[a * 3], uy = at[b * 3 + 1] - at[a * 3 + 1], uz = at[b * 3 + 2] - at[a * 3 + 2];
  const sx = uy * p.nz - uz * p.ny, sy = uz * p.nx - ux * p.nz, sz = ux * p.ny - uy * p.nx, small = top * 1e-3;
  let c = -1, e = -1, hi = small, lo = -small;
  for (let i = 0; i < p.count; i++) {
    const s = sx * (at[i * 3] - at[a * 3]) + sy * (at[i * 3 + 1] - at[a * 3 + 1]) + sz * (at[i * 3 + 2] - at[a * 3 + 2]);
    if (s > hi) {
      hi = s;
      c = i;
    }
    if (s < lo) {
      lo = s;
      e = i;
    }
  }
  let n = 2;
  if (c >= 0) PICK[n++] = c;
  if (e >= 0) PICK[n++] = e;
  return n;
}
