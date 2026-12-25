/**
 * The common physics interface over Rapier (https://rapier.rs, Apache-2.0), a Rust engine in WebAssembly. The engine
 * never loads it by itself: a game installs `@dimforge/rapier3d-deterministic-compat` and hands it over, so games that
 * don't use it ship nothing of it.
 */
import type * as Rapier from '@dimforge/rapier3d-deterministic-compat';
import { massInfo, PhysicsWorldBase, type BodyDef, type Found, type HitRecord, type JointDef, type MassInfo } from './base';
import { mulQ, rotate, tangents, type Q4, type V3 } from './math';
import type { ShapeDef } from './shapes';
import type { StateReader, StateWriter } from './state';
import type { PhysicsJointMotor, PhysicsWorld, PhysicsWorldOptions } from './types';

/** What the adapter needs to see of a Rapier build; `import('@dimforge/rapier3d-deterministic-compat')` is one. */
export interface RapierModule {
  init?: () => Promise<unknown>;
  version: () => string;
  World: unknown;
  RigidBodyDesc: unknown;
  ColliderDesc: unknown;
}

type R = typeof Rapier;
type XYZ = { x: number; y: number; z: number };
const vec = (v: ArrayLike<number>, i = 0): XYZ => ({ x: v[i], y: v[i + 1], z: v[i + 2] });
const quat = (q: ArrayLike<number>, i = 0): XYZ & { w: number } => ({ x: q[i], y: q[i + 1], z: q[i + 2], w: q[i + 3] });
const ZERO: XYZ = { x: 0, y: 0, z: 0 };
/** Contacts reported by {@link PhysicsWorld.contacts} are at most this far apart, m. */
const TOUCHING = 0.02;

/**
 * How far ahead, m, a fast body looks for what it would hit. This catches walls without Rapier's full continuous
 * collision, which only `continuous` bodies get: two bodies that both have it pass through each other in 0.21.
 */
const SOFT_CCD = 10;
/** A driven body that goes further than this in a tick, m, wakes what is ahead of it. */
const AHEAD = 0.05;

class RapierWorld extends PhysicsWorldBase {
  readonly backend = 'rapier';
  protected readonly version: string;
  private raw: Rapier.World;
  private readonly bodyOf: (Rapier.RigidBody | undefined)[] = [];
  private readonly partsOf: (Rapier.Collider[] | undefined)[] = [];
  private readonly links: (Rapier.ImpulseJoint | undefined)[] = [];
  private readonly slotOfBody = new Map<number, number>();
  private readonly slotOfPart = new Map<number, number>();
  /** Bodies Rapier's own tree doesn't know yet: it learns of them in the next step. */
  private fresh: number[] = [];
  private stale = false;
  /** There has been a joint: see {@link save}. */
  private jointed = false;
  private awake: number[] = [];

  constructor(private readonly R: R, options?: PhysicsWorldOptions) {
    super(options);
    this.version = R.version();
    this.raw = new R.World(this.gravity);
    this.tune();
  }

  private tune(): void {
    this.raw.timestep = this.fixedStep;
    this.raw.numSolverIterations = this.substeps;
  }

  // ---- Bodies ----

  private desc(d: ShapeDef): Rapier.ColliderDesc {
    const { ColliderDesc, HeightFieldFlags, TriMeshFlags } = this.R;
    switch (d.kind) {
      case 'box':
        return ColliderDesc.cuboid(d.size[0] / 2, d.size[1] / 2, d.size[2] / 2);
      case 'sphere':
        return ColliderDesc.ball(d.radius);
      case 'capsule':
        return ColliderDesc.capsule(d.height / 2 - d.radius, d.radius);
      case 'convex': {
        const hull = ColliderDesc.convexHull(Float32Array.from(d.points));
        if (!hull) throw new RangeError('Rapier could not make a hull of these points');
        return hull;
      }
      case 'heightfield': {
        const { rows, columns, heights } = d, turned = new Float32Array(heights.length);
        for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) turned[c * rows + r] = heights[r * columns + c];
        return ColliderDesc.heightfield(rows - 1, columns - 1, turned, { x: d.size[0], y: 1, z: d.size[1] }, HeightFieldFlags.FIX_INTERNAL_EDGES);
      }
      case 'mesh':
        return ColliderDesc.trimesh(Float32Array.from(d.vertices), Uint32Array.from(d.indices), TriMeshFlags.FIX_INTERNAL_EDGES);
    }
  }

  protected attach(slot: number, def: BodyDef, info: MassInfo): void {
    const { RigidBodyDesc } = this.R, k = slot * 7;
    const d = def.kind === 'dynamic' ? RigidBodyDesc.dynamic() : def.kind === 'static' ? RigidBodyDesc.fixed() : RigidBodyDesc.kinematicPositionBased();
    const body = this.raw.createRigidBody(
      d.setTranslation(this.poses[k], this.poses[k + 1], this.poses[k + 2]).setRotation(quat(this.poses, k + 3)).setLinearDamping(def.linearDamping)
        .setAngularDamping(def.angularDamping).setGravityScale(def.gravityScale).setCanSleep(def.canSleep)
        .setCcdEnabled(def.continuous).setSoftCcdPrediction(def.kind === 'static' ? 0 : SOFT_CCD),
    );
    this.bodyOf[slot] = body;
    this.slotOfBody.set(body.handle, slot);
    this.partsOf[slot] = def.shapes.map((s) => {
      const part = this.raw.createCollider(
        this.desc(s).setTranslation(...s.offset).setRotation(quat(s.rotation)).setDensity(info.volume ? info.mass / info.volume : 0)
          .setFriction(def.friction).setRestitution(def.restitution).setRestitutionCombineRule(this.R.CoefficientCombineRule.Max)
          .setSensor(def.sensor).setCollisionGroups(((1 << def.layer) << 16) | def.mask),
        body,
      );
      this.slotOfPart.set(part.handle, slot);
      return part;
    });
    this.fresh.push(slot);
    if (def.kind === 'dynamic') this.awake.push(slot);
  }

  protected detach(slot: number): void {
    const body = this.bodyOf[slot]!;
    for (const p of this.partsOf[slot]!) this.slotOfPart.delete(p.handle);
    this.slotOfBody.delete(body.handle);
    this.raw.removeRigidBody(body);
    this.bodyOf[slot] = this.partsOf[slot] = undefined;
    this.fresh = this.fresh.filter((s) => s !== slot);
    this.awake = this.awake.filter((s) => s !== slot);
  }

  protected placed(slot: number): void {
    const body = this.bodyOf[slot]!, k = slot * 7;
    body.setTranslation(vec(this.poses, k), true);
    body.setRotation(quat(this.poses, k + 3), true);
    this.stale = true;
  }

  protected readSpeed(slot: number, out: Float64Array): void {
    const v = this.bodyOf[slot]!.linvel(), w = this.bodyOf[slot]!.angvel();
    out[0] = v.x;
    out[1] = v.y;
    out[2] = v.z;
    out[3] = w.x;
    out[4] = w.y;
    out[5] = w.z;
  }

  protected writeSpeed(slot: number, speed: Float64Array): void {
    this.bodyOf[slot]!.setLinvel(vec(speed), true);
    this.bodyOf[slot]!.setAngvel(vec(speed, 3), true);
  }

  protected kick(slot: number, x: number, y: number, z: number, tx: number, ty: number, tz: number): void {
    const body = this.bodyOf[slot]!;
    body.applyImpulse({ x, y, z }, true);
    if (tx || ty || tz) body.applyTorqueImpulse({ x: tx, y: ty, z: tz }, true);
  }

  protected isAsleep(slot: number): boolean {
    return this.bodyOf[slot]!.isSleeping();
  }

  protected rouse(slot: number): void {
    this.bodyOf[slot]!.wakeUp();
  }

  // ---- Joints ----

  protected attachJoint(slot: number, def: JointDef): void {
    const { JointData, JointAxis, MotorModel } = this.R, a = vec(def.anchorA), b = vec(def.anchorB), one = { x: 0, y: 0, z: 0, w: 1 };
    const data =
      def.kind === 'fixed' ? JointData.fixed(a, quat(def.turn), b, one)
      : def.kind === 'ball' ? JointData.spherical(a, b)
      : def.kind === 'spring' ? JointData.spring(def.length, def.stiffness, def.damping, a, b)
      : def.kind === 'hinge' ? JointData.revolute(a, b, vec(def.axis))
      : JointData.prismatic(a, b, vec(def.axis));
    const joint = this.raw.createImpulseJoint(data, this.bodyOf[def.a]!, this.bodyOf[def.b]!, true);
    joint.setContactsEnabled(def.collide);
    this.links[slot] = joint;
    this.jointed = true;
    if (def.kind === 'ball') {
      joint.setLocalFrame1(a, quat(def.turn));
      joint.setLocalFrame2(b, one);
      if (!def.force) return;
      // 0.21 hands this joint back as a generic one, without its motors.
      const ball = new this.R.SphericalImpulseJoint(this.raw.impulseJoints.raw, this.raw.bodies, joint.handle);
      for (const axis of [JointAxis.AngX, JointAxis.AngY, JointAxis.AngZ]) {
        ball.configureMotorModel(axis, MotorModel.ForceBased);
        ball.configureMotorPosition(axis, 0, def.stiffness, def.damping);
        ball.setMotorMaxForce(axis, def.force);
      }
      return;
    }
    if (def.kind !== 'hinge' && def.kind !== 'slider') return;
    // The same frame seen from both bodies, with its x along the axis.
    const frame = alongX(def.axis), back = mulQ([-def.turn[0], -def.turn[1], -def.turn[2], def.turn[3]], frame);
    joint.setLocalFrame1(a, quat(frame));
    joint.setLocalFrame2(b, quat(back));
    if (def.limits) (joint as Rapier.UnitImpulseJoint).setLimits(...def.limits);
    this.motorChanged(slot, def);
  }

  protected motorChanged(slot: number, def: JointDef): void {
    const joint = this.links[slot] as Rapier.UnitImpulseJoint, m: PhysicsJointMotor = def.motor ?? { speed: 0, force: 0 };
    joint.configureMotorModel(this.R.MotorModel.ForceBased);
    if ('speed' in m) joint.configureMotorVelocity(m.speed, m.force * 100);
    else joint.configureMotorPosition(m.target, m.stiffness, m.damping);
    joint.setMotorMaxForce(m.force);
  }

  protected detachJoint(slot: number): void {
    this.raw.removeImpulseJoint(this.links[slot]!, true);
    this.links[slot] = undefined;
  }

  // ---- Moving ----

  /** Go on with a stored state of Rapier. */
  private adopt(bytes: Uint8Array, handles: readonly (readonly number[])[], joints: readonly (number | undefined)[]): void {
    const raw = this.R.World.restoreSnapshot(bytes);
    if (!raw) throw new RangeError('Rapier can’t read this snapshot');
    this.raw.free();
    this.raw = raw;
    this.tune();
    this.slotOfBody.clear();
    this.slotOfPart.clear();
    this.bodyOf.length = this.partsOf.length = this.links.length = 0;
    this.stale = true;
    this.defs.forEach((d, s) => {
      if (!d) return;
      const [body, ...parts] = handles[s];
      this.bodyOf[s] = raw.getRigidBody(body);
      this.slotOfBody.set(body, s);
      this.partsOf[s] = parts.map((p) => {
        this.slotOfPart.set(p, s);
        return raw.getCollider(p);
      });
    });
    this.jointDefs.forEach((d, j) => {
      if (d) this.links[j] = raw.getImpulseJoint(joints[j]!);
    });
  }

  /** Wake what a fast driven body is about to reach: Rapier looks ahead only for what is awake. */
  private warn(slot: number): void {
    const k = slot * 6, h = this.fixedStep, d = this.drive, r = massInfo(this.defs[slot]!).reach;
    const x = d[k] * h, y = d[k + 1] * h, z = d[k + 2] * h, c = this.centre(slot, [0, 0, 0]);
    if (this.defs[slot]!.sensor || x * x + y * y + z * z < AHEAD * AHEAD) return;
    this.ready();
    const middle = { x: c[0] + x / 2, y: c[1] + y / 2, z: c[2] + z / 2 }, half = { x: r + Math.abs(x) / 2, y: r + Math.abs(y) / 2, z: r + Math.abs(z) / 2 };
    const near: number[] = [];
    this.raw.collidersWithAabbIntersectingAabb(middle, half, (o) => near.push(this.slotOfPart.get(o.handle)!) > 0);
    for (const s of near.sort((a, b) => a - b)) if (this.defs[s]!.kind === 'dynamic' && this.isAsleep(s)) this.rouse(s);
  }

  protected solve(): void {
    const { raw, poses } = this;
    raw.gravity = this.gravity;
    for (const s of this.pushed) {
      const k = s * 6, body = this.bodyOf[s]!;
      body.addForce(vec(this.force, k), true);
      body.addTorque(vec(this.force, k + 3), true);
    }
    this.defs.forEach((d, s) => {
      if (d?.kind !== 'kinematic') return;
      let moves = false;
      for (let k = s * 6; k < s * 6 + 6; k++) if (this.drive[k]) moves = true;
      if (!moves) return;
      this.warn(s);
      this.bodyOf[s]!.setNextKinematicTranslation(vec(this.goal, s * 7));
      this.bodyOf[s]!.setNextKinematicRotation(quat(this.goal, s * 7 + 3));
    });
    raw.step();
    for (const s of this.pushed) {
      this.bodyOf[s]!.resetForces(false);
      this.bodyOf[s]!.resetTorques(false);
    }
    this.fresh.length = 0;
    this.stale = true;
    const now: number[] = [], seen = new Set(this.awake);
    raw.forEachActiveRigidBody((b) => {
      const s = this.slotOfBody.get(b.handle);
      if (s === undefined || this.defs[s]!.kind !== 'dynamic') return;
      now.push(s);
      seen.add(s);
    });
    for (const s of seen) {
      const t = this.bodyOf[s]!.translation(), r = this.bodyOf[s]!.rotation(), k = s * 7;
      poses[k] = t.x;
      poses[k + 1] = t.y;
      poses[k + 2] = t.z;
      poses[k + 3] = r.x;
      poses[k + 4] = r.y;
      poses[k + 5] = r.z;
      poses[k + 6] = r.w;
    }
    this.awake = now;
  }

  // ---- Queries ----

  /** Bring Rapier's tree up to date with bodies that moved. */
  private ready(): void {
    if (!this.stale) return;
    this.raw.propagateModifiedBodyPositionsToColliders();
    this.stale = false;
  }

  private pass(passes: (slot: number) => boolean): (c: Rapier.Collider) => boolean {
    return (c) => {
      const s = this.slotOfPart.get(c.handle);
      return s !== undefined && !this.fresh.includes(s) && passes(s);
    };
  }

  private *freshParts(passes: (slot: number) => boolean): Generator<[number, Rapier.Collider]> {
    for (const s of this.fresh) if (passes(s)) for (const p of this.partsOf[s]!) yield [s, p];
  }

  protected findRay(o: V3, d: V3, far: number, passes: (slot: number) => boolean): Found | null {
    this.ready();
    const ray = new this.R.Ray(vec(o), vec(d)), hit = this.raw.castRayAndGetNormal(ray, far, true, undefined, undefined, undefined, undefined, this.pass(passes));
    let best = hit && this.rayed(this.slotOfPart.get(hit.collider.handle)!, o, d, hit.timeOfImpact, hit.normal);
    for (const [s, p] of this.freshParts(passes)) {
      const h = p.castRayAndGetNormal(ray, best?.t ?? far, true);
      if (h && (!best || h.timeOfImpact < best.t)) best = this.rayed(s, o, d, h.timeOfImpact, h.normal);
    }
    return best;
  }

  private rayed(slot: number, o: V3, d: V3, t: number, n: XYZ): Found {
    // From inside there is no surface to speak of.
    const out = n.x * n.x + n.y * n.y + n.z * n.z > 0.5 ? n : { x: -d[0], y: -d[1], z: -d[2] };
    return { slot, t, x: o[0] + d[0] * t, y: o[1] + d[1] * t, z: o[2] + d[2] * t, nx: out.x, ny: out.y, nz: out.z };
  }

  protected findRays(o: V3, d: V3, far: number, passes: (slot: number) => boolean): Found[] {
    this.ready();
    const ray = new this.R.Ray(vec(o), vec(d)), out: Found[] = [];
    this.raw.intersectionsWithRay(ray, far, true, (h) => {
      out.push(this.rayed(this.slotOfPart.get(h.collider.handle)!, o, d, h.timeOfImpact, h.normal));
      return true;
    }, undefined, undefined, undefined, undefined, this.pass(passes));
    for (const [s, p] of this.freshParts(passes)) {
      const h = p.castRayAndGetNormal(ray, far, true);
      if (h) out.push(this.rayed(s, o, d, h.timeOfImpact, h.normal));
    }
    return out;
  }

  private readonly shapes = new WeakMap<ShapeDef, Rapier.Shape>();

  /** A shape for queries, and where its own frame is when the body's is at p, q. */
  private query(d: ShapeDef, p: V3, q: Q4): { shape: Rapier.Shape; at: XYZ; turn: XYZ & { w: number } } {
    let shape = this.shapes.get(d);
    if (!shape) this.shapes.set(d, (shape = this.desc(d).shape));
    const at: V3 = [0, 0, 0];
    rotate(q, 0, d.offset[0], d.offset[1], d.offset[2], at, 0);
    return { shape, at: { x: at[0] + p[0], y: at[1] + p[1], z: at[2] + p[2] }, turn: quat(mulQ(q, d.rotation)) };
  }

  protected findCast(def: ShapeDef, p: V3, q: Q4, d: V3, far: number, passes: (slot: number) => boolean): Found | null {
    this.ready();
    const { shape, at, turn } = this.query(def, p, q), dir = vec(d);
    let best: Found | null = null;
    const take = (slot: number, t: number, n: XYZ, p: XYZ): void => {
      if (!best || t < best.t) best = { slot, t, ...p, nx: n.x, ny: n.y, nz: n.z };
    };
    const hit = this.raw.castShape(at, turn, dir, shape, 0, far, false, undefined, undefined, undefined, undefined, this.pass(passes));
    if (hit) take(this.slotOfPart.get(hit.collider.handle)!, hit.time_of_impact, hit.normal1, hit.witness1);
    for (const [s, c] of this.freshParts(passes)) {
      const h = c.castShape(ZERO, shape, at, turn, dir, 0, far, false);
      if (!h) continue;
      // The world answers in its own frame, one collider in the collider's.
      const r = c.rotation(), o = c.translation(), n: V3 = [0, 0, 0], w: V3 = [0, 0, 0], f = [r.x, r.y, r.z, r.w];
      rotate(f, 0, h.normal1.x, h.normal1.y, h.normal1.z, n, 0);
      rotate(f, 0, h.witness1.x, h.witness1.y, h.witness1.z, w, 0);
      take(s, h.time_of_impact, vec(n), { x: w[0] + o.x, y: w[1] + o.y, z: w[2] + o.z });
    }
    return best;
  }

  protected findOverlaps(def: ShapeDef, p: V3, q: Q4, passes: (slot: number) => boolean): Found[] {
    this.ready();
    const { shape, at, turn } = this.query(def, p, q), deepest = new Map<number, Found>();
    const take = (slot: number, c: Rapier.Collider): void => {
      const h = c.contactShape(shape, at, turn, 0);
      if (!h || h.distance > 0 || (deepest.get(slot)?.t ?? -1) >= -h.distance) return;
      deepest.set(slot, { slot, t: -h.distance, ...h.point1, nx: h.normal1.x, ny: h.normal1.y, nz: h.normal1.z });
    };
    const found: Rapier.Collider[] = [];
    this.raw.intersectionsWithShape(at, turn, shape, (c) => found.push(c) > 0, undefined, undefined, undefined, undefined, this.pass(passes));
    for (const c of found) take(this.slotOfPart.get(c.handle)!, c);
    for (const [s, c] of this.freshParts(passes)) take(s, c);
    return [...deepest.values()];
  }

  protected inSensor(slot: number, out: number[]): void {
    this.ready();
    const me = this.defs[slot]!;
    for (const c of this.partsOf[slot]!) {
      this.raw.intersectionsWithShape(c.translation(), c.rotation(), c.shape, (o) => {
        const s = this.slotOfPart.get(o.handle)!;
        if (!out.includes(s)) out.push(s);
        return true;
      }, undefined, undefined, undefined, undefined, this.pass((s) => {
        const d = this.defs[s]!;
        return s !== slot && d.kind !== 'static' && !d.sensor && (me.mask & (1 << d.layer)) !== 0 && (d.mask & (1 << me.layer)) !== 0;
      }));
    }
  }

  protected hits(out: HitRecord[]): void {
    const pairs = new Map<string, HitRecord>();
    this.defs.forEach((def, slot) => {
      if (!def?.hitImpulse || def.sensor) return;
      for (const c of this.partsOf[slot]!)
        this.raw.contactPairsWith(c, (o) => {
          const other = this.slotOfPart.get(o.handle)!;
          // Seen from the first of the two that asks.
          if (this.defs[other]!.hitImpulse && other < slot) return;
          const a = Math.min(slot, other), b = Math.max(slot, other), key = `${a}:${b}`, turn = a === slot ? 1 : -1;
          let h = pairs.get(key);
          this.raw.contactPair(c, o, (m, flipped) => {
            let sum = 0;
            for (let i = 0; i < m.numContacts(); i++) sum += m.contactImpulse(i);
            if (!(sum > 0)) return;
            const n = m.normal(), s = flipped ? -turn : turn, count = m.numSolverContacts();
            if (!h) pairs.set(key, (h = { a, b, impulse: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 }));
            h.impulse += sum;
            h.nx = n.x * s;
            h.ny = n.y * s;
            h.nz = n.z * s;
            h.x = h.y = h.z = 0;
            for (let i = 0; i < count; i++) {
              const p = m.solverContactPoint(i)!;
              h.x += p.x / count;
              h.y += p.y / count;
              h.z += p.z / count;
            }
          });
        });
    });
    for (const h of pairs.values()) {
      const limit = Math.min(this.defs[h.a]!.hitImpulse || Infinity, this.defs[h.b]!.hitImpulse || Infinity);
      if (h.impulse >= limit) out.push(h);
    }
  }

  protected touching(): (HitRecord & { sep: number })[] {
    const out: (HitRecord & { sep: number })[] = [], seen = new Set<string>();
    this.defs.forEach((def, slot) => {
      if (def?.kind !== 'dynamic' || def.sensor) return;
      for (const c of this.partsOf[slot]!)
        this.raw.contactPairsWith(c, (o) => {
          const other = this.slotOfPart.get(o.handle)!, key = `${Math.min(c.handle, o.handle)}:${Math.max(c.handle, o.handle)}`;
          if (seen.has(key)) return;
          seen.add(key);
          this.raw.contactPair(c, o, (m, flipped) => {
            const n = m.normal(), s = flipped ? -1 : 1;
            for (let i = 0; i < m.numSolverContacts(); i++) {
              const p = m.solverContactPoint(i)!, sep = m.solverContactDist(i);
              if (sep <= TOUCHING) out.push({ a: slot, b: other, impulse: m.contactImpulse(i), x: p.x, y: p.y, z: p.z, nx: n.x * s, ny: n.y * s, nz: n.z * s, sep });
            }
          });
        });
    });
    return out;
  }

  // ---- Snapshots ----

  /**
   * Rapier's snapshots leave out part of how it groups bodies for sleeping. With joints that part comes to decide
   * the order they are solved in, so a restored world would drift from this one by the last bits. This one then
   * goes on from the snapshot too: both do the same from here.
   */
  protected save(out: StateWriter): void {
    const bytes = this.raw.takeSnapshot(), handles = this.defs.map((d, s) => (d ? [this.bodyOf[s]!.handle, ...this.partsOf[s]!.map((p) => p.handle)] : []));
    const joints = this.jointDefs.map((d, j) => (d ? this.links[j]!.handle : undefined));
    out.put(bytes);
    this.defs.forEach((d, s) => d && out.list(handles[s]));
    out.list(joints.filter((h) => h !== undefined));
    out.list(this.fresh).list(this.awake).list([+this.jointed]);
    if (this.jointed) this.adopt(bytes, handles, joints);
  }

  protected load(from: StateReader): void {
    const bytes = from.bytesOf().slice(), handles = this.defs.map((d) => (d ? from.list() : [])), joints = from.list();
    this.adopt(bytes, handles, this.jointDefs.map((d) => (d ? joints.shift() : undefined)));
    this.fresh = from.list();
    this.awake = from.list();
    this.jointed = from.list()[0] === 1;
  }

  protected measure(): { awake: number; contacts: number; memory: number } {
    let contacts = 0;
    this.defs.forEach((d, s) => {
      if (d?.kind !== 'dynamic' || d.sensor) return;
      for (const c of this.partsOf[s]!) 
        this.raw.contactPairsWith(c, (o) => {
          const share = this.defs[this.slotOfPart.get(o.handle)!]!.kind === 'dynamic' ? 0.5 : 1;
          this.raw.contactPair(c, o, () => (contacts += share));
        });
    });
    return { awake: this.awake.length, contacts, memory: this.raw.takeSnapshot().byteLength };
  }

  protected close(): void {
    this.bodyOf.length = this.partsOf.length = this.links.length = 0;
    this.raw.free();
  }
}

/** A rotation that puts x along a unit vector. */
function alongX(a: V3): Q4 {
  const t = [0, 0, 0, 0, 0, 0];
  tangents(a[0], a[1], a[2], t, 0);
  const y = [t[0], t[1], t[2]], z = [a[1] * y[2] - a[2] * y[1], a[2] * y[0] - a[0] * y[2], a[0] * y[1] - a[1] * y[0]];
  // Columns a, y, z to a quaternion, by its largest part.
  const d = [a[0], y[1], z[2]], trace = d[0] + d[1] + d[2];
  if (trace > 0) {
    const s = 2 * Math.sqrt(1 + trace);
    return [(y[2] - z[1]) / s, (z[0] - a[2]) / s, (a[1] - y[0]) / s, s / 4];
  }
  if (d[0] >= d[1] && d[0] >= d[2]) {
    const s = 2 * Math.sqrt(1 + d[0] - d[1] - d[2]);
    return [s / 4, (y[0] + a[1]) / s, (z[0] + a[2]) / s, (y[2] - z[1]) / s];
  }
  if (d[1] >= d[2]) {
    const s = 2 * Math.sqrt(1 + d[1] - d[0] - d[2]);
    return [(y[0] + a[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - a[2]) / s];
  }
  const s = 2 * Math.sqrt(1 + d[2] - d[0] - d[1]);
  return [(z[0] + a[2]) / s, (z[1] + y[2]) / s, s / 4, (a[1] - y[0]) / s];
}

/**
 * A physics world on Rapier, once it has started. Hand over the module, or the promise of it:
 * `await createRapierWorld(import('@dimforge/rapier3d-deterministic-compat'))`. Its deterministic build gives the same
 * result on every machine; the plain and SIMD builds work too.
 */
export async function createRapierWorld(rapier: RapierModule | Promise<RapierModule>, options?: PhysicsWorldOptions): Promise<PhysicsWorld> {
  const module = await rapier;
  if (typeof module?.World !== 'function' || typeof module.RigidBodyDesc !== 'function') throw new TypeError('This is not a Rapier module: pass import(\'@dimforge/rapier3d-deterministic-compat\')');
  await module.init?.();
  return new RapierWorld(module as unknown as R, options);
}
