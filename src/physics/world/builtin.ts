/**
 * The engine's own rigid bodies: no WebAssembly, nothing to load, the same result everywhere. Contacts and joints are
 * soft constraints solved in short substeps, so stacks stand and chains hold; bodies at rest sleep by group; what moves
 * further than its own size in a step is swept so it can't pass through walls.
 */
import { massInfo, PhysicsWorldBase, type BodyDef, type Found, type HitRecord, type JointDef, type MassInfo } from './base';
import { cast, castConvex, castRay, collide, collideTriangle, Patch, Proxy, TriangleProxy } from './collide';
import { ContactList, POINT, POINTS, RECORD } from './contacts';
import { soft, SolverJoint, type BodyArrays } from './joints';
import { rotate, rotateInverse, spinQ, type Q4, type V3 } from './math';
import type { TriangleSet } from './mesh';
import { solidOf, type ShapeDef, type Solid } from './shapes';
import type { StateReader, StateWriter } from './state';
import { BoxTree } from './tree';
import type { PhysicsWorld, PhysicsWorldOptions } from './types';

/** Contacts are found this early, m. */
const MARGIN = 0.02;
/** Closer than this counts as touching. */
const TOUCHING = 0.002;
/** The most a body turns in a substep, rad: further than this a joint or a contact would lose track of it. */
const MOST_TURN = 0.5;
/** A body whose fastest part stays below this, m/s, for so long, s, may sleep. */
const REST_SPEED = 0.12;
const REST_TIME = 0.5;
const PAIR = 2097152;
const GROUPS = 8;

interface Collider {
  id: number;
  slot: number;
  solid: Solid;
  proxy: Proxy;
  node: number;
  /** As the solid's, but endless for triangles, which don't limit anything. */
  thin: number;
}

const solids = new WeakMap<BodyDef, Solid[]>();
function solidsOf(def: BodyDef): Solid[] {
  let s = solids.get(def);
  if (!s) solids.set(def, (s = def.shapes.map((d) => solidOf(d, massInfo(def).center))));
  return s;
}

const patch = new Patch();
const triangle = new TriangleProxy();
const groups = Array.from({ length: GROUPS }, () => new Patch());
const near: number[] = [];
const tris: number[] = [];
const T3 = new Float64Array(6);
const byNumber = (a: number, b: number): number => a - b;

class BuiltinWorld extends PhysicsWorldBase {
  readonly backend = 'builtin';
  /** Raise it with every change to what a snapshot holds or to what the solver makes of it: a test notices. */
  protected readonly version = '1';
  private B: BodyArrays = { com: new Float64Array(0), q: new Float64Array(0), v: new Float64Array(0), w: new Float64Array(0), im: new Float64Array(0), iw: new Float64Array(0) };
  /** By slot: inverse mass and inertia (own frame), 0 unless dynamic. */
  private readonly inverse: (number[] | undefined)[] = [];
  private readonly spins: boolean[] = [];
  private readonly infos: (MassInfo | undefined)[] = [];
  /** By slot: how far any point of it may go in this tick; 0 for what stands still. */
  private pace = new Float64Array(0);
  private rest = new Float64Array(0);
  /** By slot: 0 awake, else 1 + the first slot of the group it sleeps with. */
  private asleepIn = new Int32Array(0);
  /** By slot: how far it has gone and turned in this tick. */
  private moved = new Float64Array(0);
  private readonly parts: (Collider[] | undefined)[] = [];
  private readonly colliders: (Collider | undefined)[] = [];
  private spare: number[] = [];
  private still = new BoxTree();
  private moving = new BoxTree();
  private readonly links: (SolverJoint | undefined)[] = [];
  private readonly joined = new Map<number, number>();
  private now = new ContactList();
  private last = new ContactList();
  /** Contacts of sleeping groups, and of groups woken since the last tick. */
  private readonly kept = new Map<number, Float64Array>();
  private woken: Float64Array[] = [];
  private active: number[] = [];
  private keys = new Float64Array(256);

  constructor(options?: PhysicsWorldOptions) {
    super(options);
  }

  // ---- Bodies ----

  private fit(slot: number): void {
    if (slot < this.B.im.length) return;
    const n = Math.max(32, slot + 1, this.B.im.length * 2);
    const wider = (a: Float64Array, k: number) => {
      const b = new Float64Array(n * k);
      b.set(a);
      return b;
    };
    const { com, q, v, w, im, iw } = this.B;
    this.B = { com: wider(com, 3), q: wider(q, 4), v: wider(v, 3), w: wider(w, 3), im: wider(im, 1), iw: wider(iw, 6) };
    this.rest = wider(this.rest, 1);
    this.moved = wider(this.moved, 6);
    this.pace = wider(this.pace, 1);
    const asleep = new Int32Array(n);
    asleep.set(this.asleepIn);
    this.asleepIn = asleep;
  }

  protected attach(slot: number, def: BodyDef, info: MassInfo): void {
    this.fit(slot);
    this.weigh(slot, def, info);
    this.B.v.fill(0, slot * 3, slot * 3 + 3);
    this.B.w.fill(0, slot * 3, slot * 3 + 3);
    this.rest[slot] = 0;
    this.asleepIn[slot] = 0;
    this.sit(slot);
    this.parts[slot] = solidsOf(def).map((solid) => this.enter(slot, def, solid, this.spare.pop() ?? this.colliders.length));
    if (def.kind !== 'dynamic' && !def.sensor) this.stir(slot);
  }

  private weigh(slot: number, def: BodyDef, info: MassInfo): void {
    this.infos[slot] = info;
    if (def.kind !== 'dynamic') {
      this.inverse[slot] = undefined;
      this.spins[slot] = false;
      this.B.im[slot] = 0;
      this.B.iw.fill(0, slot * 6, slot * 6 + 6);
      return;
    }
    const [a, b, c, d, e, f] = info.inertia, c0 = b * c - f * f, c1 = e * f - d * c, c2 = d * f - e * b, k = 1 / (a * c0 + d * c1 + e * c2);
    this.inverse[slot] = [c0 * k, (a * c - e * e) * k, (a * b - d * d) * k, c1 * k, c2 * k, (d * e - a * f) * k];
    this.spins[slot] = d !== 0 || e !== 0 || f !== 0 || Math.abs(a - b) > 1e-9 * a || Math.abs(b - c) > 1e-9 * a;
    this.B.im[slot] = 1 / info.mass;
  }

  private enter(slot: number, def: BodyDef, solid: Solid, id: number): Collider {
    const c: Collider = { id, slot, solid, proxy: Proxy.of(solid), node: -1, thin: solid.set ? Infinity : solid.thin };
    this.colliders[id] = c;
    this.put(c);
    c.node = this.tree(def).add(id, c.proxy.box, 0, def.kind === 'static' ? 0 : 0.1);
    return c;
  }

  private tree(def: BodyDef): BoxTree {
    return def.kind === 'static' ? this.still : this.moving;
  }

  /** Centre of mass and turned inertia from the pose. */
  private sit(slot: number): void {
    const { com, q } = this.B, k = slot * 7;
    q.set(this.poses.subarray(k + 3, k + 7), slot * 4);
    const c = this.centre(slot, [0, 0, 0]);
    com.set(c, slot * 3);
    this.turnInertia(slot);
  }

  private turnInertia(slot: number): void {
    const l = this.inverse[slot];
    if (!l) return;
    const { q, iw } = this.B, o = slot * 6;
    if (!this.spins[slot]) {
      for (let k = 0; k < 6; k++) iw[o + k] = l[k];
      return;
    }
    const x = q[slot * 4], y = q[slot * 4 + 1], z = q[slot * 4 + 2], w = q[slot * 4 + 3];
    const r00 = 1 - 2 * (y * y + z * z), r01 = 2 * (x * y - w * z), r02 = 2 * (x * z + w * y);
    const r10 = 2 * (x * y + w * z), r11 = 1 - 2 * (x * x + z * z), r12 = 2 * (y * z - w * x);
    const r20 = 2 * (x * z - w * y), r21 = 2 * (y * z + w * x), r22 = 1 - 2 * (x * x + y * y);
    const a0 = r00 * l[0] + r01 * l[3] + r02 * l[4], a1 = r00 * l[3] + r01 * l[1] + r02 * l[5], a2 = r00 * l[4] + r01 * l[5] + r02 * l[2];
    const b0 = r10 * l[0] + r11 * l[3] + r12 * l[4], b1 = r10 * l[3] + r11 * l[1] + r12 * l[5], b2 = r10 * l[4] + r11 * l[5] + r12 * l[2];
    const c0 = r20 * l[0] + r21 * l[3] + r22 * l[4], c1 = r20 * l[3] + r21 * l[1] + r22 * l[5], c2 = r20 * l[4] + r21 * l[5] + r22 * l[2];
    iw[o] = a0 * r00 + a1 * r01 + a2 * r02;
    iw[o + 1] = b0 * r10 + b1 * r11 + b2 * r12;
    iw[o + 2] = c0 * r20 + c1 * r21 + c2 * r22;
    iw[o + 3] = a0 * r10 + a1 * r11 + a2 * r12;
    iw[o + 4] = a0 * r20 + a1 * r21 + a2 * r22;
    iw[o + 5] = b0 * r20 + b1 * r21 + b2 * r22;
  }

  /** Where a triangle set's own frame is: position in T3[0…2], rotation in TQ. */
  private frame(c: Collider): void {
    const { com, q } = this.B, s = c.slot, o = c.solid.offset, r = c.solid.rotation, k = s * 4;
    rotate(q, k, o[0], o[1], o[2], T3, 0);
    for (let i = 0; i < 3; i++) T3[i] += com[s * 3 + i];
    TQ[0] = q[k + 3] * r[0] + q[k] * r[3] + q[k + 1] * r[2] - q[k + 2] * r[1];
    TQ[1] = q[k + 3] * r[1] - q[k] * r[2] + q[k + 1] * r[3] + q[k + 2] * r[0];
    TQ[2] = q[k + 3] * r[2] + q[k] * r[1] - q[k + 1] * r[0] + q[k + 2] * r[3];
    TQ[3] = q[k + 3] * r[3] - q[k] * r[0] - q[k + 1] * r[1] - q[k + 2] * r[2];
  }

  private put(c: Collider): void {
    const { com, q } = this.B, { set } = c.solid;
    if (!set) {
      c.proxy.place(com, c.slot * 3, q, c.slot * 4);
      return;
    }
    this.frame(c);
    const b = c.proxy.box, p: V3 = [0, 0, 0];
    b.fill(Infinity, 0, 3).fill(-Infinity, 3, 6);
    for (let i = 0; i < 8; i++) {
      rotate(TQ, 0, (i & 1 ? set.max : set.min)[0], (i & 2 ? set.max : set.min)[1], (i & 4 ? set.max : set.min)[2], p, 0);
      for (let k = 0; k < 3; k++) {
        b[k] = Math.min(b[k], p[k] + T3[k]);
        b[k + 3] = Math.max(b[k + 3], p[k] + T3[k]);
      }
    }
    // Solid all the way down.
    if (set.grid) b[1] = -1e9;
  }

  private sync(slot: number): void {
    const def = this.defs[slot]!, tree = this.tree(def), fat = def.kind === 'static' ? 0 : 0.1;
    for (const c of this.parts[slot]!) {
      this.put(c);
      tree.move(c.node, c.proxy.box, 0, fat);
    }
  }

  protected detach(slot: number): void {
    const def = this.defs[slot]!;
    if (def.kind === 'dynamic') this.rouse(slot);
    if (!def.sensor) this.stir(slot);
    for (const c of this.parts[slot]!) {
      this.tree(def).remove(c.node);
      this.colliders[c.id] = undefined;
      this.spare.push(c.id);
    }
    this.parts[slot] = undefined;
    this.B.im[slot] = 0;
    this.B.iw.fill(0, slot * 6, slot * 6 + 6);
    // Its contacts go with it: another body may get this slot.
    const drop = (rec: Float64Array, n: number): number => {
      let m = 0;
      for (let i = 0; i < n; i++) {
        if (rec[i * RECORD + 1] === slot || rec[i * RECORD + 2] === slot) continue;
        if (m !== i) rec.copyWithin(m * RECORD, i * RECORD, i * RECORD + RECORD);
        m++;
      }
      return m;
    };
    this.last.count = drop(this.last.rec, this.last.count);
    this.woken = this.woken.map((r) => r.slice(0, drop(r, r.length / RECORD) * RECORD)).filter((r) => r.length);
  }

  /** Wake whatever sleeps against a body that changed. */
  private stir(slot: number): void {
    for (const c of this.parts[slot]!) {
      const b = c.proxy.box, n = this.moving.query(b[0] - MARGIN, b[1] - MARGIN, b[2] - MARGIN, b[3] + MARGIN, b[4] + MARGIN, b[5] + MARGIN, near);
      for (const id of near.slice(0, n).sort(byNumber)) {
        const o = this.colliders[id]!;
        if (o.slot !== slot && this.asleepIn[o.slot] && this.touch(c, o, MARGIN)) this.rouse(o.slot);
      }
    }
  }

  protected placed(slot: number): void {
    const def = this.defs[slot]!;
    if (!def.sensor) this.stir(slot);
    if (def.kind === 'dynamic') this.rouse(slot);
    this.sit(slot);
    this.sync(slot);
    if (!def.sensor) this.stir(slot);
  }

  protected readSpeed(slot: number, out: Float64Array): void {
    const { v, w } = this.B;
    for (let k = 0; k < 3; k++) {
      out[k] = v[slot * 3 + k];
      out[k + 3] = w[slot * 3 + k];
    }
  }

  protected writeSpeed(slot: number, speed: Float64Array): void {
    this.B.v.set(speed.subarray(0, 3), slot * 3);
    this.B.w.set(speed.subarray(3, 6), slot * 3);
  }

  protected kick(slot: number, x: number, y: number, z: number, tx: number, ty: number, tz: number): void {
    const { v, w, iw } = this.B, s = slot * 3, i = slot * 6, m = 1 / this.defs[slot]!.mass;
    v[s] += m * x;
    v[s + 1] += m * y;
    v[s + 2] += m * z;
    w[s] += iw[i] * tx + iw[i + 3] * ty + iw[i + 4] * tz;
    w[s + 1] += iw[i + 3] * tx + iw[i + 1] * ty + iw[i + 5] * tz;
    w[s + 2] += iw[i + 4] * tx + iw[i + 5] * ty + iw[i + 2] * tz;
  }

  protected isAsleep(slot: number): boolean {
    return this.asleepIn[slot] !== 0;
  }

  protected rouse(slot: number): void {
    const group = this.asleepIn[slot];
    this.rest[slot] = 0;
    if (!group) return;
    for (let s = 0; s < this.defs.length; s++) {
      if (this.asleepIn[s] !== group) continue;
      this.asleepIn[s] = 0;
      this.rest[s] = 0;
      this.B.im[s] = 1 / this.defs[s]!.mass;
      this.turnInertia(s);
      if (this.collecting) this.active.push(s);
    }
    const kept = this.kept.get(group);
    this.kept.delete(group);
    if (kept?.length) this.woken.push(kept);
  }

  // ---- Joints ----

  protected attachJoint(slot: number, def: JointDef): void {
    this.links[slot] = new SolverJoint(def, massInfo(this.defs[def.a]!), massInfo(this.defs[def.b]!));
    this.pair(def, 1);
  }

  private pair(def: JointDef, by: number): void {
    if (def.collide) return;
    const key = Math.min(def.a, def.b) * PAIR + Math.max(def.a, def.b), n = (this.joined.get(key) ?? 0) + by;
    if (n) this.joined.set(key, n);
    else this.joined.delete(key);
  }

  protected detachJoint(slot: number): void {
    this.pair(this.jointDefs[slot]!, -1);
    this.links[slot] = undefined;
  }

  protected motorChanged(slot: number, def: JointDef): void {
    const j = this.links[slot]!;
    j.def = def;
    j.sum[8] = 0;
  }

  // ---- Finding contacts ----

  private collecting = false;

  private agree(a: BodyDef, b: BodyDef): boolean {
    return (a.mask & (1 << b.layer)) !== 0 && (b.mask & (1 << a.layer)) !== 0;
  }

  private meets(a: number, b: number): boolean {
    const p = this.defs[a]!, q = this.defs[b]!;
    return a !== b && (p.kind === 'dynamic' || q.kind === 'dynamic') && !p.sensor && !q.sensor && this.agree(p, q) && !(this.joined.size && this.joined.has(Math.min(a, b) * PAIR + Math.max(a, b)));
  }

  /** Work out how far a point of this body may go in this tick. */
  private hurry(slot: number): number {
    const { v, w } = this.B, s = slot * 3;
    return (this.pace[slot] =
      (Math.sqrt(v[s] * v[s] + v[s + 1] * v[s + 1] + v[s + 2] * v[s + 2]) + Math.sqrt(w[s] * w[s] + w[s + 1] * w[s + 1] + w[s + 2] * w[s + 2]) * this.infos[slot]!.reach) * this.fixedStep);
  }

  private margin(a: Collider, b: Collider): number {
    return MARGIN + Math.min(0.5 * a.thin, 0.5 * b.thin, this.pace[a.slot] + this.pace[b.slot]);
  }

  private boxesMeet(a: Collider, b: Collider, m: number): boolean {
    const p = a.proxy.box, q = b.proxy.box;
    return p[0] - m <= q[3] && q[0] - m <= p[3] && p[1] - m <= q[4] && q[1] - m <= p[4] && p[2] - m <= q[5] && q[2] - m <= p[5];
  }

  /** Call `found` for each triangle of c near a box, loaded into `triangle`. */
  private eachTriangle(c: Collider, b: ArrayLike<number>, m: number, found: (t: number) => void): void {
    const set = c.solid.set!;
    this.frame(c);
    localBox(b, m);
    const n = set.query(LOW[0], LOW[1], LOW[2], HIGH[0], HIGH[1], HIGH[2], tris);
    tris.length = n;
    if (!set.grid) tris.sort(byNumber);
    for (let i = 0; i < n; i++) {
      triangle.load(set, tris[i], T3, 0, TQ, 0);
      found(tris[i]);
    }
  }

  /** Do two shapes come within m of each other? */
  private touch(a: Collider, b: Collider, m: number): boolean {
    if (!this.boxesMeet(a, b, m)) return false;
    if (a.solid.set) [a, b] = [b, a];
    if (a.solid.set) return false;
    if (!b.solid.set) {
      collide(a.proxy, b.proxy, m, patch);
      return patch.count > 0;
    }
    let hit = false;
    this.eachTriangle(b, a.proxy.box, m, () => {
      if (hit) return;
      collideTriangle(a.proxy, triangle, m, patch);
      hit = patch.count > 0;
    });
    return hit;
  }

  /** Every pair that may touch in this tick, waking sleepers that are touched. */
  private findPairs(): number {
    let n = 0;
    this.active.length = 0;
    const push = (key: number): void => {
      if (n === this.keys.length) {
        const k = new Float64Array(n * 2);
        k.set(this.keys);
        this.keys = k;
      }
      this.keys[n++] = key;
    };
    this.pace.fill(0);
    for (let s = 0; s < this.defs.length; s++) {
      const d = this.defs[s];
      if (!d || !(d.kind === 'dynamic' ? !this.asleepIn[s] : d.kind === 'kinematic' && !d.sensor && this.drives(s))) continue;
      this.active.push(s);
      this.hurry(s);
    }
    this.collecting = true;
    const { im } = this.B, { pace } = this;
    for (let i = 0; i < this.active.length; i++) {
      const s = this.active[i], dynamic = this.defs[s]!.kind === 'dynamic';
      if (this.defs[s]!.sensor) continue;
      if (!dynamic) this.warn(s);
      for (const c of this.parts[s]!) {
        const m = MARGIN + Math.min(0.5 * c.thin, 2 * pace[s]), b = c.proxy.box;
        for (let k = 0; k < (dynamic ? 2 : 1); k++) {
          const found = (k ? this.still : this.moving).query(b[0] - m, b[1] - m, b[2] - m, b[3] + m, b[4] + m, b[5] + m, near);
          // Waking changes who comes next, so the order is fixed.
          if (this.kept.size && !k) {
            near.length = found;
            near.sort(byNumber);
          }
          for (let j = 0; j < found; j++) {
            const id = near[j], o = this.colliders[id]!, t = o.slot;
            // Of two that move the faster one tells: it looks far enough for both.
            if (t === s || (im[t] + pace[t] > 0 && (pace[t] > pace[s] || (pace[t] === pace[s] && t < s)))) continue;
            const still = this.asleepIn[t] !== 0;
            if (!this.boxesMeet(c, o, this.margin(c, o)) || !this.meets(s, t)) continue;
            push(Math.min(c.id, id) * PAIR + Math.max(c.id, id));
            // In time for the hit: asleep it would stand like a wall.
            if (still && this.touch(c, o, Math.min(this.margin(c, o), TOUCHING + pace[s]))) this.rouse(t);
          }
        }
      }
    }
    this.collecting = false;
    this.keys.subarray(0, n).sort();
    return n;
  }

  /** Wake what a driven body is about to jump over: nothing can stop it, so they must get out of its way. */
  private warn(s: number): void {
    const d = this.drive.slice(s * 6, s * 6 + 3), speed = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]), far = speed * this.fixedStep;
    for (const c of this.parts[s]!) {
      if (c.solid.set || far <= 0.5 * c.thin) continue;
      for (const o of this.along(c, s, far))
        if (this.asleepIn[o.slot] && this.castAt(c.proxy, [d[0] / speed, d[1] / speed, d[2] / speed], far, o, 0) !== null) this.rouse(o.slot);
    }
  }

  private drives(s: number): boolean {
    for (let k = s * 6; k < s * 6 + 6; k++) if (this.drive[k]) return true;
    return false;
  }

  private findContacts(): void {
    const pairs = this.findPairs(), { now, last } = this;
    now.clear();
    const again = new Map<number, Float64Array[]>();
    for (const list of this.woken)
      for (let o = 0; o < list.length; o += RECORD) {
        const r = list.subarray(o, o + RECORD), old = again.get(r[0]);
        if (old) old.push(r);
        else again.set(r[0], [r]);
      }
    this.woken = [];
    let at = 0, before = -1;
    for (let i = 0; i < pairs; i++) {
      const key = this.keys[i];
      if (key === before) continue;
      before = key;
      const ia = Math.floor(key / PAIR), a = this.colliders[ia]!, b = this.colliders[key - ia * PAIR]!;
      const first = now.count;
      this.meet(key, a, b, this.margin(a, b));
      if (now.count === first) continue;
      while (at < last.count && last.rec[at * RECORD] < key) at++;
      for (let n = first; n < now.count; n++) {
        for (let k = at; k < last.count && last.rec[k * RECORD] === key; k++) now.inherit(n * RECORD, last.rec, k * RECORD);
        for (const r of again.get(key) ?? []) now.inherit(n * RECORD, r, 0);
      }
    }
  }

  private meet(key: number, a: Collider, b: Collider, m: number): void {
    const p = this.defs[a.slot]!, q = this.defs[b.slot]!, mu = (p.friction + q.friction) / 2, e = Math.max(p.restitution, q.restitution);
    if (!a.solid.set && !b.solid.set) {
      collide(a.proxy, b.proxy, m, patch);
      if (patch.count) this.now.add(key, a.slot, b.slot, patch, mu, e);
      return;
    }
    if (a.solid.set && b.solid.set) return;
    const flip = !!a.solid.set, c = flip ? b : a, ground = flip ? a : b;
    let used = 0;
    this.eachTriangle(ground, c.proxy.box, m, (t) => {
      collideTriangle(c.proxy, triangle, m, patch);
      if (!patch.count) return;
      let g = 0, like = 0.98;
      for (let k = 0; k < used; k++) {
        const s = groups[k].nx * patch.nx + groups[k].ny * patch.ny + groups[k].nz * patch.nz;
        if (s > like || (used === GROUPS && k === 0)) {
          like = s;
          g = k + 1;
        }
      }
      if (!g) {
        g = ++used;
        groups[g - 1].count = 0;
        groups[g - 1].nx = patch.nx;
        groups[g - 1].ny = patch.ny;
        groups[g - 1].nz = patch.nz;
      }
      const to = groups[g - 1];
      for (let k = 0; k < patch.count && to.count < 80; k++) to.add(patch.p[k * 3], patch.p[k * 3 + 1], patch.p[k * 3 + 2], patch.sep[k], (t << 11) | patch.id[k]);
    });
    for (let g = 0; g < used; g++) {
      if (flip) groups[g].flip();
      this.now.add(key, a.slot, b.slot, groups[g], mu, e);
    }
  }

  // ---- Moving ----

  protected solve(): void {
    const { B, defs } = this, { com, q, v, w, im } = B, steps = this.substeps, h = this.fixedStep / steps;
    for (let s = 0; s < defs.length; s++) {
      if (defs[s]?.kind !== 'kinematic') continue;
      for (let k = 0; k < 3; k++) {
        v[s * 3 + k] = this.drive[s * 6 + k];
        w[s * 3 + k] = this.drive[s * 6 + 3 + k];
      }
    }
    this.findContacts();
    const { now, active, moved } = this, live = active.filter((s) => defs[s]!.kind === 'dynamic').sort(byNumber);
    const joints: SolverJoint[] = [];
    for (const j of this.links) if (j && (im[j.def.a] || im[j.def.b])) joints.push(j);
    now.prepare(B, this.fixedStep);
    moved.fill(0);
    now.impacts(B, this.fixedStep);
    const start = com.slice(), startQ = q.slice();
    const rate = 1 / h, push = soft(rate / 8, 10, h), fixed = soft(rate / 4, 10, h), held = soft(rate / 4, 5, h);
    for (let i = 0; i < steps; i++) {
      for (const s of live) this.accelerate(s, h);
      for (const j of joints) j.warm(B);
      now.warm(B);
      for (const j of joints) j.solve(B, h, held);
      now.solve(B, h, push, fixed);
      this.travel(h);
      now.measure(B);
      for (const j of joints) j.solve(B, h, null);
      now.solve(B, h, null, null);
      now.tally();
    }
    now.finish(B);
    this.sweep(live, start, startQ);
    for (const s of live) {
      const k = s * 7, c = this.infos[s]!.center;
      if (!Number.isFinite(com[s * 3] + com[s * 3 + 1] + com[s * 3 + 2] + q[s * 4])) throw new Error(`Body ${this.idOf(s)} was pushed too hard to simulate`);
      rotate(q, s * 4, c[0], c[1], c[2], T3, 3);
      for (let a = 0; a < 3; a++) this.poses[k + a] = com[s * 3 + a] - T3[3 + a];
      for (let a = 0; a < 4; a++) this.poses[k + 3 + a] = q[s * 4 + a];
      this.sync(s);
      // From where it ended, so that a restored world has the same.
      this.turnInertia(s);
    }
    for (let s = 0; s < defs.length; s++) {
      if (defs[s]?.kind !== 'kinematic' || !this.drives(s)) continue;
      const k = s * 7, c = this.infos[s]!.center;
      // Exactly where it was told to be.
      for (let a = 0; a < 4; a++) q[s * 4 + a] = this.goal[k + 3 + a];
      rotate(q, s * 4, c[0], c[1], c[2], T3, 3);
      for (let a = 0; a < 3; a++) com[s * 3 + a] = this.goal[k + a] + T3[3 + a];
      this.sync(s);
    }
    [this.now, this.last] = [this.last, this.now];
    this.settle(live);
  }

  private accelerate(s: number, h: number): void {
    const { v, w, im, iw } = this.B, def = this.defs[s]!, f = this.force, k = s * 3, o = s * 6, m = im[s] * h, g = def.gravityScale * h;
    const slow = 1 / (1 + h * def.linearDamping), calm = 1 / (1 + h * def.angularDamping);
    v[k] = (v[k] + g * this.gravity.x + m * f[o]) * slow;
    v[k + 1] = (v[k + 1] + g * this.gravity.y + m * f[o + 1]) * slow;
    v[k + 2] = (v[k + 2] + g * this.gravity.z + m * f[o + 2]) * slow;
    if (this.spins[s]) {
      this.turnInertia(s);
      this.gyro(s, h);
    }
    const x = f[o + 3], y = f[o + 4], z = f[o + 5];
    w[k] = (w[k] + h * (iw[o] * x + iw[o + 3] * y + iw[o + 4] * z)) * calm;
    w[k + 1] = (w[k + 1] + h * (iw[o + 3] * x + iw[o + 1] * y + iw[o + 5] * z)) * calm;
    w[k + 2] = (w[k + 2] + h * (iw[o + 4] * x + iw[o + 5] * y + iw[o + 2] * z)) * calm;
  }

  /** How a spinning body that isn't round turns its own axis: one implicit step in its own frame, which can't blow up. */
  private gyro(s: number, h: number): void {
    const { w, q } = this.B, [a, b, c, d, e, f] = this.infos[s]!.inertia, k = s * 3;
    rotateInverse(q, s * 4, w[k], w[k + 1], w[k + 2], T3, 0);
    const x = T3[0], y = T3[1], z = T3[2];
    const lx = a * x + d * y + e * z, ly = d * x + b * y + f * z, lz = e * x + f * y + c * z;
    const fx = h * (y * lz - z * ly), fy = h * (z * lx - x * lz), fz = h * (x * ly - y * lx);
    if (fx === 0 && fy === 0 && fz === 0) return;
    // I + h·([ω]·I − [I·ω])
    const m00 = a + h * (y * e - z * d), m01 = d + h * (y * f - z * b + lz), m02 = e + h * (y * c - z * f - ly);
    const m10 = d + h * (z * a - x * e - lz), m11 = b + h * (z * d - x * f), m12 = f + h * (z * e - x * c + lx);
    const m20 = e + h * (x * d - y * a + ly), m21 = f + h * (x * b - y * d - lx), m22 = c + h * (x * f - y * e);
    const c0 = m11 * m22 - m12 * m21, c1 = m12 * m20 - m10 * m22, c2 = m10 * m21 - m11 * m20, det = 1 / (m00 * c0 + m01 * c1 + m02 * c2);
    const nx = x - det * (c0 * fx + (m02 * m21 - m01 * m22) * fy + (m01 * m12 - m02 * m11) * fz);
    const ny = y - det * (c1 * fx + (m00 * m22 - m02 * m20) * fy + (m02 * m10 - m00 * m12) * fz);
    const nz = z - det * (c2 * fx + (m01 * m20 - m00 * m21) * fy + (m00 * m11 - m01 * m10) * fz);
    rotate(q, s * 4, nx, ny, nz, w, k);
  }

  private travel(h: number): void {
    const { com, q, v, w } = this.B, { moved } = this;
    for (const s of this.active) {
      const k = s * 3, o = s * 6, turn = Math.sqrt(w[k] * w[k] + w[k + 1] * w[k + 1] + w[k + 2] * w[k + 2]) * h;
      if (turn > MOST_TURN && this.defs[s]!.kind === 'dynamic') for (let a = 0; a < 3; a++) w[k + a] *= MOST_TURN / turn;
      for (let a = 0; a < 3; a++) {
        const d = v[k + a] * h, t = w[k + a] * h;
        com[k + a] += d;
        moved[o + a] += d;
        moved[o + 3 + a] += t;
      }
      spinQ(q, s * 4, w[k], w[k + 1], w[k + 2], h);
    }
  }

  /** Stop what would have gone through something. Shapes are still where the tick began. */
  private sweep(live: number[], start: Float64Array, startQ: Float64Array): void {
    const { com, q } = this.B;
    let most = 0, driven = 0;
    for (const s of this.active) {
      const far = this.far(s);
      most = Math.max(most, far);
      if (this.defs[s]!.kind === 'kinematic') driven = Math.max(driven, far);
    }
    for (const s of live) {
      const def = this.defs[s]!, parts = this.parts[s]!, far = this.far(s);
      let thin = Infinity;
      for (const c of parts) thin = Math.min(thin, c.solid.thin);
      // What comes at it counts as much as what it does itself.
      const small = (def.continuous ? 0.25 : 0.5) * thin;
      if (far + (def.continuous ? most : driven) <= small) continue;
      let hit = 1, push: V3 | null = null, loose = false;
      for (const c of parts) {
        // An ordinary body may graze things. A continuous one only as little as a body lying on the ground sinks into it.
        const core = this.core(c, start, startQ, def.continuous ? Math.max(0.4, Math.min(0.9, 1 - 0.01 / c.solid.thin)) : 0.4);
        for (const o of this.along(c, s, far + most)) {
          const other = this.defs[o.slot]!;
          if (other.kind === 'dynamic' && !def.continuous) continue;
          const d: V3 = [0, 1, 2].map((k) => this.moved[s * 6 + k] - this.moved[o.slot * 6 + k]) as V3, len = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
          if (len <= small) continue;
          for (let k = 0; k < 3; k++) d[k] /= len;
          // The middle of the shape decides whether it would go through; the whole of it where to stop.
          const inner = this.castAt(core, d, len, o, 0);
          if (inner === null) continue;
          const outer = this.castAt(c.proxy, d, len, o, 0.005), t = (outer === null || outer <= 0 ? inner : outer) / len;
          if (t >= hit) continue;
          hit = t;
          push = [0, 1, 2].map((k) => this.moved[o.slot * 6 + k] * (1 - t)) as V3;
          loose = other.kind === 'dynamic';
        }
      }
      if (!push) continue;
      for (let k = 0; k < 3; k++) com[s * 3 + k] = start[s * 3 + k] + this.moved[s * 6 + k] * hit;
      for (let k = 0; k < 4; k++) q[s * 4 + k] = startQ[s * 4 + k];
      spinQ(q, s * 4, this.moved[s * 6 + 3], this.moved[s * 6 + 4], this.moved[s * 6 + 5], hit);
      const part = loose ? this.space(s, push, far + most) : 1;
      for (let k = 0; k < 3; k++) com[s * 3 + k] += push[k] * part;
    }
  }

  /** How much of a shove from another loose body there is room for before something fixed is in the way, 0 to 1. */
  private space(s: number, push: V3, far: number): number {
    const len = Math.sqrt(push[0] * push[0] + push[1] * push[1] + push[2] * push[2]);
    if (len < 1e-9) return 1;
    let free = len;
    for (const c of this.parts[s]!) {
      const there = Proxy.of(c.solid);
      there.place(this.B.com, s * 3, this.B.q, s * 4);
      for (const o of this.along(c, s, far))
        if (this.defs[o.slot]!.kind === 'static') free = Math.min(free, this.castAt(there, [push[0] / len, push[1] / len, push[2] / len], len, o, 0.005) ?? len);
    }
    return Math.max(0, free / len);
  }

  private far(s: number): number {
    const o = s * 6, m = this.moved;
    return Math.sqrt(m[o] * m[o] + m[o + 1] * m[o + 1] + m[o + 2] * m[o + 2]);
  }

  /** A small copy of a shape about its middle. */
  private core(c: Collider, start: Float64Array, startQ: Float64Array, part: number): Proxy {
    const { hull, center, type, radius } = c.solid, verts = hull.verts.map((x, i) => center[i % 3] + (x - center[i % 3]) * part);
    const core = new Proxy(type, radius * part, { ...hull, verts }, [0, 0, 0], center);
    core.place(start, c.slot * 3, startQ, c.slot * 4);
    return core;
  }

  private along(c: Collider, slot: number, far: number): Collider[] {
    const b = c.proxy.box, out: Collider[] = [];
    for (const tree of [this.still, this.moving]) {
      near.length = tree.query(b[0] - far, b[1] - far, b[2] - far, b[3] + far, b[4] + far, b[5] + far, near);
      for (const id of near) if (this.meets(slot, this.colliders[id]!.slot)) out.push(this.colliders[id]!);
    }
    return out.sort((x, y) => x.id - y.id);
  }

  private castAt(shape: Proxy, d: V3, far: number, o: Collider, gap: number): number | null {
    if (!o.solid.set) return castConvex(shape, d[0], d[1], d[2], far, o.proxy, gap) ? cast.t : null;
    let best: number | null = null;
    this.eachAlong(o, shape, d, far, () => {
      // Out of the solid side is no hit.
      if (triangle.n[0] * d[0] + triangle.n[1] * d[1] + triangle.n[2] * d[2] < 0 && castConvex(shape, d[0], d[1], d[2], best ?? far, triangle, gap)) best = cast.t;
    });
    return best;
  }

  /** Triangles a moving shape may meet, nearest stretches first for a height field; stops when `found` returns true. */
  private eachAlong(c: Collider, shape: Proxy | null, d: V3, far: number, found: () => boolean | void, origin?: V3): void {
    const set = c.solid.set!, b = shape?.box, o = origin ?? ([0, 1, 2].map((k) => (b![k] + b![k + 3]) / 2) as V3);
    this.frame(c);
    const lo: V3 = [0, 0, 0], ld: V3 = [0, 0, 0], grow: V3 = [1e-6, 1e-6, 1e-6];
    rotateInverse(TQ, 0, o[0] - T3[0], o[1] - T3[1], o[2] - T3[2], lo, 0);
    rotateInverse(TQ, 0, d[0], d[1], d[2], ld, 0);
    if (b) {
      localBox(b, MARGIN);
      for (let k = 0; k < 3; k++) grow[k] = (HIGH[k] - LOW[k]) / 2;
    }
    for (let from = 0; from >= 0; ) {
      from = set.sweep(lo[0], lo[1], lo[2], ld[0], ld[1], ld[2], from, far, grow[0], grow[1], grow[2], tris);
      let done = false;
      for (const t of tris.slice().sort(byNumber)) {
        triangle.load(set, t, T3, 0, TQ, 0);
        if (found()) done = true;
      }
      if (done) return;
    }
  }

  // ---- Sleep ----

  private settle(live: number[]): void {
    const { v, w } = this.B, { rest, defs } = this, h = this.fixedStep, { rec, count } = this.last;
    let any = false;
    for (const s of live) {
      const k = s * 3, [ex, ey, ez] = this.infos[s]!.span;
      const speed = v[k] * v[k] + v[k + 1] * v[k + 1] + v[k + 2] * v[k + 2];
      // How fast its corners go round: a rod that rolls about its length hardly moves them.
      rotateInverse(this.B.q, s * 4, w[k], w[k + 1], w[k + 2], T3, 0);
      const x = Math.abs(T3[0]), y = Math.abs(T3[1]), z = Math.abs(T3[2]), a = y * ez + z * ey, b = z * ex + x * ez, c = x * ey + y * ex;
      if (!defs[s]!.canSleep || speed > REST_SPEED * REST_SPEED || a * a + b * b + c * c > REST_SPEED * REST_SPEED) rest[s] = 0;
      else if ((rest[s] += h) >= REST_TIME) any = true;
    }
    if (!any) return;
    const root = new Int32Array(defs.length).map((_, i) => i);
    const find = (s: number): number => {
      while (root[s] !== s) s = root[s] = root[root[s]];
      return s;
    };
    const link = (a: number, b: number): void => {
      const p = defs[a]!.kind, q = defs[b]!.kind;
      if (p === 'dynamic' && q === 'dynamic') {
        const x = find(a), y = find(b);
        if (x < y) root[y] = x;
        else root[x] = y;
      } else if (p === 'kinematic' ? this.drives(a) : q === 'kinematic' && this.drives(b)) rest[p === 'kinematic' ? b : a] = 0;
    };
    for (let n = 0; n < count; n++) {
      let close = Infinity;
      for (let i = 0; i < rec[n * RECORD + 3]; i++) close = Math.min(close, rec[n * RECORD + POINTS + i * POINT + 3]);
      if (close <= MARGIN) link(rec[n * RECORD + 1], rec[n * RECORD + 2]);
    }
    for (const d of this.jointDefs) if (d) link(d.a, d.b);
    const least = new Map<number, number>();
    for (const s of live) least.set(find(s), Math.min(least.get(find(s)) ?? Infinity, rest[s]));
    const gone = new Set<number>();
    for (const s of live) {
      const r = find(s);
      if (least.get(r)! < REST_TIME) continue;
      gone.add(r);
      this.asleepIn[s] = r + 1;
      this.B.im[s] = 0;
      this.B.iw.fill(0, s * 6, s * 6 + 6);
      v.fill(0, s * 3, s * 3 + 3);
      w.fill(0, s * 3, s * 3 + 3);
    }
    if (!gone.size) return;
    // Their contacts are put away until they wake.
    const away = new Map<number, number[]>([...gone].map((r) => [r, []]));
    let m = 0;
    for (let n = 0; n < count; n++) {
      const a = rec[n * RECORD + 1], b = rec[n * RECORD + 2], g = this.asleepIn[a] || this.asleepIn[b];
      if (g && away.has(g - 1)) {
        away.get(g - 1)!.push(...rec.subarray(n * RECORD, n * RECORD + RECORD));
        continue;
      }
      if (m !== n) rec.copyWithin(m * RECORD, n * RECORD, n * RECORD + RECORD);
      m++;
    }
    this.last.count = m;
    for (const [r, list] of away) this.kept.set(r + 1, Float64Array.from(list));
  }

  // ---- Queries ----

  private rays(o: V3, d: V3, far: number, passes: (slot: number) => boolean, found: (f: Found) => number): void {
    let most = far;
    for (const tree of [this.still, this.moving]) {
      near.length = tree.sweep(o[0], o[1], o[2], d[0], d[1], d[2], most, 0, 0, 0, near);
      for (const id of near.slice().sort(byNumber)) {
        const c = this.colliders[id]!;
        if (!passes(c.slot)) continue;
        const take = (): void => {
          const { t, x, y, z, nx, ny, nz } = cast;
          most = found({ slot: c.slot, t, x, y, z, nx, ny, nz });
        };
        if (!c.solid.set) {
          if (castRay(o[0], o[1], o[2], d[0], d[1], d[2], most, c.proxy)) take();
          continue;
        }
        let nearest = most, best: Found | null = null;
        this.eachAlong(c, null, d, most, () => {
          if (!castRay(o[0], o[1], o[2], d[0], d[1], d[2], nearest, triangle)) return false;
          if (best && cast.t >= nearest) return true;
          nearest = cast.t;
          best = { slot: c.slot, ...cast };
          return true;
        }, o);
        if (best) most = found(best);
      }
    }
  }

  protected findRay(o: V3, d: V3, far: number, passes: (slot: number) => boolean): Found | null {
    let best: Found | null = null;
    this.rays(o, d, far, passes, (f) => {
      if (!best || f.t < best.t || (f.t === best.t && f.slot < best.slot)) best = f;
      return best.t;
    });
    return best;
  }

  protected findRays(o: V3, d: V3, far: number, passes: (slot: number) => boolean): Found[] {
    const out: Found[] = [];
    this.rays(o, d, far, passes, (f) => {
      out.push(f);
      return far;
    });
    return out;
  }

  private readonly shapes = new WeakMap<ShapeDef, Proxy>();

  private query(shape: ShapeDef, p: V3, q: Q4): Proxy {
    let x = this.shapes.get(shape);
    if (!x) this.shapes.set(shape, (x = Proxy.of(solidOf(shape, [0, 0, 0]))));
    x.place(p, 0, q, 0);
    return x;
  }

  protected findCast(shape: ShapeDef, p: V3, q: Q4, d: V3, far: number, passes: (slot: number) => boolean): Found | null {
    const a = this.query(shape, p, q), b = a.box, hx = (b[3] - b[0]) / 2, hy = (b[4] - b[1]) / 2, hz = (b[5] - b[2]) / 2;
    let best: Found | null = null, most = far;
    for (const tree of [this.still, this.moving]) {
      near.length = tree.sweep(b[0] + hx, b[1] + hy, b[2] + hz, d[0], d[1], d[2], most, hx, hy, hz, near);
      for (const id of near.slice().sort(byNumber)) {
        const c = this.colliders[id]!;
        if (!passes(c.slot)) continue;
        const take = (): boolean => {
          if (best && (cast.t > most || (cast.t === most && c.slot >= best.slot))) return true;
          most = cast.t;
          best = { slot: c.slot, ...cast };
          return true;
        };
        if (!c.solid.set) {
          if (castConvex(a, d[0], d[1], d[2], most, c.proxy, 0)) take();
        } else
          this.eachAlong(c, a, d, most, () => {
            const n = triangle.n;
            if (n[0] * d[0] + n[1] * d[1] + n[2] * d[2] >= 0 || !castConvex(a, d[0], d[1], d[2], most, triangle, 0)) return false;
            // Over a flat edge the floor's own normal counts, not the edge's.
            if (!triangle.allows(cast.nx, cast.ny, cast.nz)) {
              cast.nx = n[0];
              cast.ny = n[1];
              cast.nz = n[2];
            }
            return take();
          });
      }
    }
    return best;
  }

  protected findOverlaps(shape: ShapeDef, p: V3, q: Q4, passes: (slot: number) => boolean): Found[] {
    const a = this.query(shape, p, q), b = a.box, deepest = new Map<number, Found>();
    for (const tree of [this.still, this.moving]) {
      near.length = tree.query(b[0], b[1], b[2], b[3], b[4], b[5], near);
      for (const id of near.slice().sort(byNumber)) {
        const c = this.colliders[id]!;
        if (!passes(c.slot)) continue;
        const take = (): void => {
          if (!patch.count) return;
          const k = patch.deepest(), t = -patch.sep[k];
          if ((deepest.get(c.slot)?.t ?? -1) >= t) return;
          deepest.set(c.slot, { slot: c.slot, t, x: patch.p[k * 3], y: patch.p[k * 3 + 1], z: patch.p[k * 3 + 2], nx: -patch.nx, ny: -patch.ny, nz: -patch.nz });
        };
        if (!c.solid.set) {
          collide(a, c.proxy, 0, patch);
          take();
        } else
          this.eachTriangle(c, b, 0, () => {
            collideTriangle(a, triangle, 0, patch);
            take();
          });
      }
    }
    return [...deepest.values()];
  }

  protected inSensor(slot: number, out: number[]): void {
    for (const c of this.parts[slot]!) {
      const b = c.proxy.box;
      near.length = this.moving.query(b[0], b[1], b[2], b[3], b[4], b[5], near);
      for (const id of near) {
        const o = this.colliders[id]!, def = this.defs[o.slot]!;
        if (o.slot === slot || def.sensor || out.includes(o.slot) || !this.agree(this.defs[slot]!, def)) continue;
        if (this.touch(c, o, 0)) out.push(o.slot);
      }
    }
  }

  protected hits(out: HitRecord[]): void {
    const { rec, count } = this.last, pairs = new Map<number, HitRecord & { top: number }>();
    for (let n = 0; n < count; n++) {
      const o = n * RECORD, a = rec[o + 1], b = rec[o + 2], sum = rec[o + RECORD - 1];
      if (!sum || !(this.defs[a]!.hitImpulse || this.defs[b]!.hitImpulse)) continue;
      const key = Math.min(a, b) * PAIR + Math.max(a, b);
      let h = pairs.get(key);
      if (!h) pairs.set(key, (h = { a: Math.min(a, b), b: Math.max(a, b), impulse: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, top: -1 }));
      h.impulse += sum;
      if (sum <= h.top) continue;
      h.top = sum;
      const turn = a < b ? 1 : -1, m = rec[o + 3];
      h.x = h.y = h.z = 0;
      for (let i = 0; i < m; i++) {
        h.x += rec[o + POINTS + i * POINT] / m;
        h.y += rec[o + POINTS + i * POINT + 1] / m;
        h.z += rec[o + POINTS + i * POINT + 2] / m;
      }
      h.nx = turn * rec[o + 4];
      h.ny = turn * rec[o + 5];
      h.nz = turn * rec[o + 6];
    }
    for (const { top: _top, ...h } of pairs.values()) {
      const limit = Math.min(this.defs[h.a]!.hitImpulse || Infinity, this.defs[h.b]!.hitImpulse || Infinity);
      if (h.impulse >= limit) out.push(h);
    }
  }

  protected touching(): (HitRecord & { sep: number })[] {
    const out: (HitRecord & { sep: number })[] = [];
    const read = (rec: Float64Array, count: number): void => {
      for (let n = 0; n < count; n++) {
        const o = n * RECORD;
        for (let i = 0; i < rec[o + 3]; i++) {
          const k = o + POINTS + i * POINT;
          if (rec[k + 3] > MARGIN) continue;
          out.push({ a: rec[o + 1], b: rec[o + 2], impulse: rec[k + 5], x: rec[k], y: rec[k + 1], z: rec[k + 2], nx: rec[o + 4], ny: rec[o + 5], nz: rec[o + 6], sep: rec[k + 3] });
        }
      }
    };
    read(this.last.rec, this.last.count);
    for (const [, r] of [...this.kept].sort((a, b) => a[0] - b[0])) read(r, r.length / RECORD);
    return out;
  }

  // ---- Snapshots ----

  protected save(out: StateWriter): void {
    const n = this.defs.length, { com, q, v, w } = this.B;
    out.put(com, n * 3).put(q, n * 4).put(v, n * 3).put(w, n * 3).put(this.rest, n).put(this.asleepIn, n);
    for (let s = 0; s < n; s++) if (this.defs[s]) out.list(this.parts[s]!.map((c) => c.id));
    out.list(this.spare).list([this.colliders.length]);
    out.put(this.last.rec, this.last.count * RECORD);
    const kept = [...this.kept].sort((a, b) => a[0] - b[0]);
    out.list(kept.map((k) => k[0]));
    for (const [, r] of kept) out.put(r);
    out.list([this.woken.length]);
    for (const r of this.woken) out.put(r);
    for (let j = 0; j < this.jointDefs.length; j++) if (this.jointDefs[j]) out.put(this.links[j]!.sum);
  }

  protected load(from: StateReader): void {
    const n = this.defs.length;
    this.still = new BoxTree();
    this.moving = new BoxTree();
    this.fit(n);
    const { com, q, v, w } = this.B;
    com.set(from.floats());
    q.set(from.floats());
    v.set(from.floats());
    w.set(from.floats());
    this.rest.set(from.floats());
    this.asleepIn.set(from.ints());
    this.colliders.length = this.parts.length = this.inverse.length = this.spins.length = this.infos.length = 0;
    for (let s = 0; s < n; s++) {
      const def = this.defs[s];
      if (!def) {
        this.B.im[s] = 0;
        this.parts[s] = undefined;
        continue;
      }
      const ids = from.list();
      this.weigh(s, def, massInfo(def));
      this.turnInertia(s);
      if (this.asleepIn[s]) {
        this.B.im[s] = 0;
        this.B.iw.fill(0, s * 6, s * 6 + 6);
      }
      this.parts[s] = solidsOf(def).map((solid, i) => this.enter(s, def, solid, ids[i]));
    }
    this.spare = from.list();
    this.colliders.length = from.list()[0];
    this.last.load(from.floats());
    this.kept.clear();
    for (const g of from.list()) this.kept.set(g, from.floats().slice());
    this.woken = Array.from({ length: from.list()[0] }, () => from.floats().slice());
    this.links.length = 0;
    this.joined.clear();
    this.jointDefs.forEach((d, j) => {
      if (!d) return;
      this.attachJoint(j, d);
      this.links[j]!.sum.set(from.floats());
    });
  }

  protected measure(): { awake: number; contacts: number; memory: number } {
    let awake = 0, kept = 0, memory = this.now.bytes + this.last.bytes + this.still.bytes + this.moving.bytes + this.keys.byteLength + this.moved.byteLength;
    this.defs.forEach((d, s) => d?.kind === 'dynamic' && !this.asleepIn[s] && awake++);
    for (const r of this.kept.values()) {
      kept += r.length / RECORD;
      memory += r.byteLength;
    }
    for (const a of Object.values(this.B) as Float64Array[]) memory += a.byteLength;
    const seen = new Set<TriangleSet>();
    for (const c of this.colliders) {
      if (!c) continue;
      memory += c.proxy.v.byteLength + c.proxy.n.byteLength + c.proxy.d.byteLength + 48;
      if (c.solid.set) seen.add(c.solid.set);
    }
    for (const s of seen) memory += s.bytes;
    return { awake, contacts: this.last.count + kept, memory };
  }

  protected close(): void {
    this.colliders.length = this.parts.length = this.links.length = 0;
    this.kept.clear();
    this.woken = [];
    this.now = new ContactList();
    this.last = new ContactList();
  }
}

const TQ = new Float64Array(4);
const LOW = new Float64Array(3);
const HIGH = new Float64Array(3);
/** A world box, grown by m, as a box in the frame of T3 and TQ. */
function localBox(b: ArrayLike<number>, m: number): void {
  const p: V3 = [0, 0, 0];
  LOW.fill(Infinity);
  HIGH.fill(-Infinity);
  for (let i = 0; i < 8; i++) {
    rotateInverse(TQ, 0, (i & 1 ? b[3] + m : b[0] - m) - T3[0], (i & 2 ? b[4] + m : b[1] - m) - T3[1], (i & 4 ? b[5] + m : b[2] - m) - T3[2], p, 0);
    for (let k = 0; k < 3; k++) {
      if (p[k] < LOW[k]) LOW[k] = p[k];
      if (p[k] > HIGH[k]) HIGH[k] = p[k];
    }
  }
}

/** A physics world on the engine's own solver. */
export function createPhysicsWorld(options?: PhysicsWorldOptions): PhysicsWorld {
  return new BuiltinWorld(options);
}

