/**
 * A person holding on to things that move (`src/assets/humanoid/stance.ts`). A baked clip knows nothing of the rope,
 * the deck or the ladder a hand and a foot are on; a {@link HumanoidStance} says nothing else: where the hips are, how
 * the back bends, and where each hand and foot is, in the world, this frame. {@link HumanoidPuppet} bends a humanoid
 * rig to it: hands and feet go exactly where they are said to be, and the body gives way before a hold does.
 *
 * Any two stances blend ({@link HumanoidStance.mix}), so somebody swimming in one frame and holding a boat in the next
 * goes from one to the other without a jump (`HumanoidHandover`). Timed movements: `moves.ts`; getting on and off things:
 * `climb.ts`; swimming, and sitting on something that heaves: `afloat.ts`. In a crowd, `CharacterModel.cloneRig()`
 * gives the puppet its rig and `CharacterModel.followRig(puppet.rig)` draws it, in the batch's one draw.
 *
 * Nothing here allocates once built, so a phone can hold half a dozen people up every frame.
 */
import * as THREE from 'three';
import { axesQuat, twoBoneJoint } from './ik';
import { HUMANOID_LIMBS, type HumanoidLimb } from './pose';
import { HUMANOID_BONES, type HumanoidBone } from './rig';

export const HUMANOID_LIMB_NAMES = ['armL', 'armR', 'legL', 'legR'] as const satisfies readonly HumanoidLimb[];

/** What one hand or foot is doing. */
export interface HumanoidStanceLimb {
  /** The middle of the grip, or the sole under the ankle. World. */
  readonly at: THREE.Vector3;
  /** The hand's or foot's rotation, world. */
  readonly turn: THREE.Quaternion;
  /** Which way the elbow or knee points, world. */
  readonly pole: THREE.Vector3;
  /** 0 … 1: how firmly it is on something. The body moves rather than let a firm hold go. */
  hold: number;
}

const cm = new THREE.Matrix4();
const cq = new THREE.Quaternion();

/** A whole body, in the world. */
export class HumanoidStance {
  /** The hips joint and the pelvis' rotation. */
  readonly hips = new THREE.Vector3();
  readonly turn = new THREE.Quaternion();
  /** The back, each relative to the one below. */
  readonly spine = new THREE.Quaternion();
  readonly chest = new THREE.Quaternion();
  readonly neck = new THREE.Quaternion();
  readonly head = new THREE.Quaternion();
  /** Something to look at, world, and how much (0 … 1). */
  readonly look = new THREE.Vector3();
  looking = 0;
  readonly armL = limb();
  readonly armR = limb();
  readonly legL = limb();
  readonly legR = limb();

  copy(s: HumanoidStance): this {
    return this.mix(s, s, 0);
  }

  /** `s` as it is once what carries it has gone from `from` to `to`. */
  carry(s: HumanoidStance, from: { matrix: THREE.Matrix4; turn: THREE.Quaternion }, to: { matrix: THREE.Matrix4; turn: THREE.Quaternion }): this {
    if (s !== this) this.copy(s);
    cm.copy(from.matrix).invert().premultiply(to.matrix);
    cq.copy(from.turn).invert().premultiply(to.turn);
    this.hips.applyMatrix4(cm);
    this.turn.premultiply(cq);
    this.look.applyMatrix4(cm);
    for (const n of HUMANOID_LIMB_NAMES) {
      const l = this[n];
      l.at.applyMatrix4(cm);
      l.turn.premultiply(cq);
      l.pole.applyQuaternion(cq);
    }
    return this;
  }

  /** The whole body moved by `d`. */
  shift(d: THREE.Vector3): this {
    this.hips.add(d);
    this.look.add(d);
    for (const n of HUMANOID_LIMB_NAMES) this[n].at.add(d);
    return this;
  }

  /** `a` at `k` 0, `b` at 1. Either may be this stance itself. */
  mix(a: HumanoidStance, b: HumanoidStance, k: number): this {
    if (b === this && a !== this) return this.mix(b, a, 1 - k);
    this.hips.lerpVectors(a.hips, b.hips, k);
    this.turn.slerpQuaternions(a.turn, b.turn, k);
    this.spine.slerpQuaternions(a.spine, b.spine, k);
    this.chest.slerpQuaternions(a.chest, b.chest, k);
    this.neck.slerpQuaternions(a.neck, b.neck, k);
    this.head.slerpQuaternions(a.head, b.head, k);
    // Looking at nothing says nothing about where.
    const la = a.looking * (1 - k), lb = b.looking * k;
    if (la + lb > 1e-6) this.look.lerpVectors(a.look, b.look, lb / (la + lb));
    else this.look.copy(b.look);
    this.looking = la + lb;
    for (const n of HUMANOID_LIMB_NAMES) {
      const o = this[n], p = a[n], q = b[n];
      o.at.lerpVectors(p.at, q.at, k);
      o.turn.slerpQuaternions(p.turn, q.turn, k);
      o.pole.lerpVectors(p.pole, q.pole, k);
      o.hold = p.hold + (q.hold - p.hold) * k;
    }
    return this;
  }
}

function limb(): HumanoidStanceLimb {
  return { at: new THREE.Vector3(), turn: new THREE.Quaternion(), pole: new THREE.Vector3(0, 0, 1), hold: 0 };
}

interface Chain {
  readonly upper: THREE.Object3D;
  readonly mid: THREE.Object3D;
  readonly end: THREE.Object3D;
  /** Where the upper bone hangs from its parent, and the two lengths. World metres. */
  readonly root: THREE.Vector3;
  readonly l1: number;
  readonly l2: number;
  /** The grip in the hand's frame, the sole in the foot's. World metres. */
  readonly tip: THREE.Vector3;
  /** Undoes the upper and middle bones' rest bases (along the bone, toward the bend). */
  readonly rest1: THREE.Quaternion;
  readonly rest2: THREE.Quaternion;
  readonly arm: boolean;
}

const rm = new THREE.Matrix4();
const rs = new THREE.Vector3();
const A3 = [0, 0, 0], T3 = [0, 0, 0];
const basis = (along: THREE.Vector3, toward: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion => axesQuat(along.toArray(A3), toward.toArray(T3), out);

const clamp = THREE.MathUtils.clamp;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class HumanoidPuppet {
  /** The whole body against the standard 1.77 m person: what body-relative distances are multiplied by. */
  readonly scale: number;
  /** Hips joint above the soles, standing straight. World metres, as everything here. */
  readonly hipHeight: number;
  /** Shoulder to grip and hip to sole with the limb straight. */
  readonly armReach: number;
  readonly legReach: number;
  /** Hips joint to the line through the shoulders. */
  readonly shoulderHeight: number;
  /** How far the body is from where the stance has it, to keep its holds, m. */
  gave = 0;
  private readonly b: Record<HumanoidBone, THREE.Object3D>;
  private readonly hipsRest = new THREE.Vector3();
  private readonly spineAt: THREE.Vector3;
  private readonly chestAt: THREE.Vector3;
  private readonly neckAt: THREE.Vector3;
  private readonly headAt: THREE.Vector3;
  private readonly chains: Readonly<Record<HumanoidLimb, Chain>>;
  private gazeYaw = 0;
  private gazePitch = 0;

  // Where the last pose put the trunk: `trunk()` reads these.
  private readonly hipsAt = new THREE.Vector3();
  private readonly qSpine = new THREE.Quaternion();
  private readonly qChest = new THREE.Quaternion();
  private readonly pChest = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly joint = new THREE.Vector3();
  private readonly bend = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly q1 = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly shift = new THREE.Vector3();
  private readonly e = new THREE.Euler();

  /** `rig`: a humanoid at rest, on its own (`CharacterModel.cloneRig()`, `buildHumanoidRig().root`). `size` scales it. */
  constructor(readonly rig: THREE.Object3D, readonly size = 1) {
    this.b = {} as Record<HumanoidBone, THREE.Object3D>;
    for (const name of HUMANOID_BONES) {
      const o = rig.name === name ? rig : rig.getObjectByName(name);
      if (!o) throw new Error(`HumanoidPuppet: the rig has no ${name}`);
      this.b[name] = o;
    }
    rig.position.set(0, 0, 0);
    rig.quaternion.identity();
    rig.scale.setScalar(1);
    rig.updateMatrixWorld(true);
    this.hipsRest.setFromMatrixPosition(this.b.hips.matrixWorld);
    const off = (n: HumanoidBone): THREE.Vector3 => this.b[n].position.clone().multiplyScalar(size);
    this.spineAt = off('spine');
    this.chestAt = off('chest');
    this.neckAt = off('neck');
    this.headAt = off('head');
    const sole = this.b.footL.getWorldPosition(new THREE.Vector3()).y;
    const chain = (n: HumanoidLimb): Chain => {
      const [u, m, e] = HUMANOID_LIMBS[n].map((k) => this.b[k]);
      const arm = n.startsWith('arm');
      const grip = arm ? rig.getObjectByName(n === 'armL' ? 'gripL' : 'gripR') : null;
      const tip = arm ? (grip?.position.clone() ?? new THREE.Vector3(0, -0.075, 0.012)) : new THREE.Vector3(0, -sole, 0);
      const toward = new THREE.Vector3(0, 0, arm ? -1 : 1);
      return {
        upper: u, mid: m, end: e, root: off(HUMANOID_LIMBS[n][0]), l1: m.position.length() * size, l2: e.position.length() * size, tip: tip.multiplyScalar(size),
        rest1: basis(m.position, toward, new THREE.Quaternion()).invert(), rest2: basis(e.position, toward, new THREE.Quaternion()).invert(), arm,
      };
    };
    this.chains = { armL: chain('armL'), armR: chain('armR'), legL: chain('legL'), legR: chain('legR') };
    this.hipHeight = this.hipsRest.y * size;
    this.scale = this.hipHeight / 0.92;
    const { armR, legR } = this.chains;
    this.armReach = armR.l1 + armR.l2 + armR.tip.length();
    this.legReach = legR.l1 + legR.l2 + legR.tip.length();
    this.shoulderHeight = this.spineAt.y + this.chestAt.y + armR.root.y;
    rig.scale.setScalar(size);
  }

  /** The chest's (or the hips') frame of `s`, for hands (or feet) that hang from the body. Its unit is this body's size. */
  frame(of: 'chest' | 'hips', s: HumanoidStance, out: THREE.Matrix4): THREE.Matrix4 {
    this.v.setScalar(this.scale);
    if (of === 'hips') return out.compose(s.hips, s.turn, this.v);
    this.trunk(s);
    return out.compose(this.pChest, this.qChest, this.v);
  }

  /**
   * What a rig posed by something else (baked clips) is doing now, as a stance: `bone` fills in the world matrix of a
   * bone. The first frame of a movement that starts where the clip was.
   */
  read(bone: (name: HumanoidBone, out: THREE.Matrix4) => void, out: HumanoidStance): void {
    const place = (name: HumanoidBone, at: THREE.Vector3, turn: THREE.Quaternion): void => {
      bone(name, rm);
      rm.decompose(at, turn, rs);
    };
    place('hips', out.hips, out.turn);
    place('spine', this.v, this.q1);
    out.spine.copy(out.turn).invert().multiply(this.q1);
    place('chest', this.v, this.qChest);
    out.chest.copy(this.q1).invert().multiply(this.qChest);
    place('neck', this.v, this.q2);
    out.neck.copy(this.qChest).invert().multiply(this.q2);
    place('head', this.v, this.q1);
    out.head.copy(this.q2).invert().multiply(this.q1);
    out.looking = 0;
    out.look.set(0, 0, 4).applyQuaternion(this.q1).add(this.v);
    this.gazeYaw = this.gazePitch = 0;
    for (const n of HUMANOID_LIMB_NAMES) {
      const l = out[n], c = this.chains[n], [upper, mid, end] = HUMANOID_LIMBS[n];
      place(upper, this.v, this.q);
      place(mid, this.joint, this.q);
      place(end, l.at, l.turn);
      // Which way the joint sticks out of the line between the ends; a straight limb bends the usual way.
      this.w.subVectors(l.at, this.v);
      this.joint.sub(this.v);
      l.pole.copy(this.joint).addScaledVector(this.w, -this.joint.dot(this.w) / Math.max(1e-9, this.w.lengthSq()));
      if (l.pole.length() < 0.02 * this.scale) l.pole.set(0, 0, c.arm ? -1 : 1).applyQuaternion(c.arm ? this.qChest : out.turn);
      else l.pole.normalize();
      l.at.add(this.v2.copy(c.tip).applyQuaternion(l.turn));
      l.hold = 0;
    }
  }

  private trunk(s: HumanoidStance): void {
    this.qSpine.multiplyQuaternions(s.turn, s.spine);
    this.qChest.multiplyQuaternions(this.qSpine, s.chest);
    this.pChest.copy(this.spineAt).applyQuaternion(s.turn).add(s.hips).add(this.v2.copy(this.chestAt).applyQuaternion(this.qSpine));
  }
  private readonly v2 = new THREE.Vector3();

  /** Wrist or ankle for a grip or sole at `l.at`. */
  private endOf(l: HumanoidStanceLimb, c: Chain, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(c.tip).applyQuaternion(l.turn).negate().add(l.at);
  }
  private rootOf(s: HumanoidStance, c: Chain, out: THREE.Vector3): THREE.Vector3 {
    return c.arm ? out.copy(c.root).applyQuaternion(this.qChest).add(this.pChest) : out.copy(c.root).applyQuaternion(s.turn).add(this.hipsAt);
  }

  /** Bend the rig to `s`. What takes a moment (a head turning, the body settling when a hand lets go) takes `dt` of it; 0 does it at once. */
  pose(s: HumanoidStance, dt = 0): void {
    this.trunk(s);
    this.hipsAt.copy(s.hips);
    // Let go, the body eases back to where it was going.
    this.shift.multiplyScalar(dt > 0 ? Math.exp(-dt * 7) : 0);
    this.hipsAt.add(this.shift);
    this.pChest.add(this.shift);
    // What a firm hold can't reach pulls the whole body after it.
    for (let pass = 0; pass < 4; pass++) {
      for (const n of HUMANOID_LIMB_NAMES) {
        const l = s[n], c = this.chains[n];
        if (l.hold <= 0) continue;
        const to = this.endOf(l, c, this.v).sub(this.rootOf(s, c, this.w));
        const far = to.length(), over = far - (c.l1 + c.l2) * 0.985;
        if (over <= 0) continue;
        to.multiplyScalar((over / far) * l.hold);
        this.hipsAt.add(to);
        this.pChest.add(to);
        this.shift.add(to);
      }
    }
    this.gave = this.shift.length();

    const b = this.b;
    this.rig.quaternion.copy(s.turn);
    this.rig.position.copy(this.hipsRest).multiplyScalar(-this.size).applyQuaternion(s.turn).add(this.hipsAt);
    if (b.root !== this.rig) b.root.quaternion.identity();
    b.hips.quaternion.identity();
    b.spine.quaternion.copy(s.spine);
    b.chest.quaternion.copy(s.chest);
    this.gaze(s, dt);
    for (const n of HUMANOID_LIMB_NAMES) this.reach(s, s[n], this.chains[n]);
  }

  /** The neck takes a third of a look and the head the rest, as far as they go. */
  private gaze(s: HumanoidStance, dt: number): void {
    let yaw = 0, pitch = 0;
    if (s.looking > 0.001) {
      const eye = this.v.copy(this.neckAt).add(this.headAt).applyQuaternion(this.qChest).add(this.pChest);
      const d = eye.subVectors(s.look, eye).applyQuaternion(this.q.copy(this.qChest).multiply(s.neck).multiply(s.head).invert());
      yaw = clamp(Math.atan2(d.x, d.z), -1.25, 1.25) * s.looking;
      pitch = clamp(Math.atan2(-d.y, Math.hypot(d.x, d.z)), -0.7, 0.6) * s.looking;
      // Something behind them: they don't wring their necks for it.
      if (d.z < 0) yaw *= clamp(1 + (d.z / Math.max(1e-6, d.length())) * 0.8, 0, 1);
    }
    const k = dt > 0 ? 1 - Math.exp(-dt * 7) : 1;
    this.gazeYaw += wrap(yaw - this.gazeYaw) * k;
    this.gazePitch += (pitch - this.gazePitch) * k;
    this.b.neck.quaternion.copy(s.neck).multiply(this.q.setFromEuler(this.e.set(this.gazePitch * 0.35, this.gazeYaw * 0.35, 0, 'YXZ')));
    this.b.head.quaternion.copy(s.head).multiply(this.q.setFromEuler(this.e.set(this.gazePitch * 0.65, this.gazeYaw * 0.65, 0, 'YXZ')));
  }

  private reach(s: HumanoidStance, l: HumanoidStanceLimb, c: Chain): void {
    const from = this.rootOf(s, c, this.w), to = this.endOf(l, c, this.v);
    twoBoneJoint(c.l1, c.l2, from, to, l.pole, this.joint, this.bend);
    const parent = c.arm ? this.qChest : s.turn;
    // The bend decides how both bones are rolled, so an elbow is an elbow whichever way the arm points.
    basis(this.v2.subVectors(this.joint, from), this.bend, this.q1).multiply(c.rest1);
    basis(this.v2.subVectors(to, this.joint), this.bend, this.q2).multiply(c.rest2);
    c.upper.quaternion.copy(this.q.copy(parent).invert()).multiply(this.q1);
    c.mid.quaternion.copy(this.q.copy(this.q1).invert()).multiply(this.q2);
    c.end.quaternion.copy(this.q.copy(this.q2).invert()).multiply(l.turn);
  }
}
