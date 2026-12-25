/**
 * The engine's standard person for `Animator` and `AnimCharacter`: the skeleton, which bones do what, whose bones are
 * whose in clips from elsewhere, and the way from animation to physics and back (`AnimPhysics`). There a push hits
 * somebody who is walking, the DMS body takes over the pose with all its speed, stumbles, steps, falls and gets up,
 * and once it stands quietly the animation has it again. No jump on either side.
 *
 * For a flinch that leaves the legs to the animation, `DmsHybridTracker` is the lighter way.
 */
import { Quaternion, Vector3, type Vector3Like } from 'three';
import type { AnimBody, AnimCharacter, AnimDriver } from '../../animation/character';
import { ANIM_STRIDE, AnimSkeleton, quatHeading, quatMulInv, type AnimPose } from '../../animation/pose';
import type { RetargetOptions } from '../../animation/retarget';
import { HUMANOID_LIMBS } from '../../assets/humanoid/pose';
import { HUMANOID_BONES, HUMANOID_PARENT, type HumanoidBone, type HumanoidDims, type HumanoidProportions } from '../../assets/humanoid/rig';
import { ARTICULATED_BODY as B, ArticulatedHumanoid, type ArticulatedEnvironment } from '../../physics/articulatedBody';
import { BODY_BONE, mapBvhBones } from '../../physics/bvhRetarget';
import { DmsSupervisor, type DmsSupervisorConfig } from '../../physics/dmsSupervisor';

const S = ANIM_STRIDE;

/** The standard person's bones at rest, `humanoidDims()` of any build. */
export function humanoidSkeleton(dims: HumanoidDims): AnimSkeleton {
  return new AnimSkeleton(HUMANOID_BONES.map((name) => ({ name, parent: HUMANOID_PARENT[name], position: dims.offsets[name].toArray() })));
}

/** The `body` of an `AnimCharacter` with that skeleton. */
export const HUMANOID_BODY: AnimBody = {
  legs: { left: HUMANOID_LIMBS.legL, right: HUMANOID_LIMBS.legR },
  arms: { left: HUMANOID_LIMBS.armL, right: HUMANOID_LIMBS.armR },
  trunk: 'spine',
  gaze: { bones: ['chest', 'neck', 'head'], shares: [0.2, 0.3, 0.5] },
};

/**
 * Whose bones are whose, for `retargetClip` onto the standard person. Knows the names CMU, Mixamo, Biped and OpenSim
 * use. Bones it doesn't find stay at rest.
 */
export function humanoidRetarget(source: AnimSkeleton): RetargetOptions {
  const bones: Record<string, string> = {};
  mapBvhBones(source.names, source.parents).forEach((bone, body) => {
    const ours = BODY_BONE[body];
    if (ours && bone >= 0) bones[ours] = source.names[bone];
  });
  return { bones, hips: 'hips', limbs: Object.values(HUMANOID_LIMBS), feet: [HUMANOID_LIMBS.legL, HUMANOID_LIMBS.legR] };
}

export interface AnimPhysicsOptions {
  /** The build the character's skeleton was made with (`humanoidDims`). */
  proportions?: HumanoidProportions;
  /** The state of the first layer that stands ready when the body does. */
  standing: string;
  /** Default: the supervisor's own, which helps a little from outside. `{ balance: { assist: 0 } }` for none; it falls more often then. */
  dms?: Partial<DmsSupervisorConfig>;
  /** Ground, walls and water. The ground is the character's if none is given here. */
  world?: ArticulatedEnvironment;
  /** Seconds each change takes (default 0.3). */
  blend?: number;
  /** Seconds the body has to stand quietly before it is given back (default 0.35). */
  quiet?: number;
}

export class AnimPhysics implements AnimDriver {
  readonly rig: ArticulatedHumanoid;
  /** Send it messages, read what it does. */
  readonly dms: DmsSupervisor;
  world: ArticulatedEnvironment;
  private readonly standing: string;
  private readonly blend: number;
  private readonly quiet: number;
  private readonly sensors;
  private readonly size: number;
  private still = 0;
  private readonly root = new Float64Array(S);
  private readonly spots: Float64Array;
  private readonly pos = new Vector3();
  private readonly quat = new Quaternion();
  private readonly up = new Vector3();
  private readonly bodyOf: Int16Array;

  constructor(readonly character: AnimCharacter, options: AnimPhysicsOptions) {
    const sk = character.animator.skeleton;
    this.rig = new ArticulatedHumanoid(options.proportions);
    HUMANOID_BONES.forEach((name, i) => {
      const o = this.rig.dims.offsets[name], r = i * S;
      if (sk.names[i] !== name || Math.hypot(sk.rest[r] - o.x, sk.rest[r + 1] - o.y, sk.rest[r + 2] - o.z) > 1e-3) {
        throw new RangeError(`The body under forces is the engine's standard person of the same build; ${name} differs`);
      }
    });
    this.size = HUMANOID_BONES.length;
    if (sk.size !== this.size) throw new RangeError('The body under forces is the engine\'s standard person, without further bones');
    this.dms = new DmsSupervisor(this.rig, { ...options.dms, fixedStep: 1 / 60 });
    this.standing = options.standing;
    this.blend = options.blend ?? 0.3;
    this.quiet = options.quiet ?? 0.35;
    const ground = (x: number, z: number): number => character.groundAt(x, z);
    this.world = { heightAt: ground, groundFriction: 0.9, ...options.world };
    this.sensors = this.rig.computeSensors();
    this.spots = new Float64Array(this.size * S);
    this.bodyOf = Int16Array.from(HUMANOID_BONES, (b: HumanoidBone) => this.rig.bodies.findIndex((x) => x.bone === b));
  }

  /** Whether the body is under forces now. */
  get active(): boolean {
    return this.character.driven;
  }

  /** Give the body to physics as it is and as it moves. `velocity` is that of whatever it was riding on, m/s. */
  take(velocity?: Vector3Like): void {
    if (this.active) return;
    const c = this.character;
    c.ride(null, 0);
    const now = c.worldPose(), before = c.worldPose(undefined, true);
    this.rig.matchBones(now, before, c.step);
    if (velocity) for (const b of this.rig.bodies) b.vel.add(this.pos.copy(velocity));
    this.dms.resetCharacterState();
    this.dms.resetInPose(c.yaw);
    this.root.set([c.x, c.y, c.z, 0, Math.sin(c.yaw / 2), 0, Math.cos(c.yaw / 2)]);
    this.still = 0;
    // One step ahead, so that frames of any length lie between two known poses.
    this.dms.step(1 / 60, this.world);
    c.hand(this, this.blend);
  }

  /** Hit a part of the body, N·s in the world. Physics takes over if it hasn't yet. */
  push(impulse: Vector3Like, bone: HumanoidBone = 'chest', at?: Vector3): void {
    this.take();
    const body = this.rig.bodies.find((b) => b.bone === bone);
    if (!body) throw new RangeError(`${bone} is no part that can be hit`);
    this.rig.applyImpulseAtBody(body.index, this.pos.copy(impulse), at);
    this.still = 0;
  }

  /** Give the body back now, wherever it is. */
  release(seconds = this.blend): void {
    if (!this.active) return;
    this.back();
    this.character.hand(null, seconds);
  }

  /** @internal Called by the character. */
  drive(dt: number, out: AnimPose): boolean {
    if (dt > 0) {
      this.dms.step(dt, this.world);
      this.rig.computeSensors(this.sensors, this.world.heightAt);
      const s = this.sensors, upright = this.up.set(0, 1, 0).applyQuaternion(this.rig.bodies[B.CHEST].quat).y;
      const quiet = this.dms.balance.state === 'standing' && this.dms.isActive('balance') && s.leftFootContact && s.rightFootContact && s.comVel.length() < 0.12 && upright > 0.985;
      this.still = quiet ? this.still + dt : 0;
      if (this.still >= this.quiet) {
        this.release();
        return false;
      }
    }
    this.read(out);
    return true;
  }

  /** Stand the character under the body, ready for the animation. */
  private back(): void {
    const c = this.character, hips = c.boneAt('hips', this.pos);
    const o = HUMANOID_BONES.indexOf('hips') * S;
    const yaw = c.yaw + quatHeading(c.model.at, o + 3);
    c.moveRoot({ x: hips.x, y: this.world.heightAt?.(hips.x, hips.z) ?? 0, z: hips.z, yaw });
    c.animator.go(this.standing, { fade: 0 });
  }

  private read(out: AnimPose): void {
    const alpha = this.dms.interpolationAlpha, w = this.spots, rest = this.character.animator.skeleton.rest;
    for (let i = 0; i < this.size; i++) {
      const o = i * S, body = this.bodyOf[i];
      if (body < 0) {
        w.set(this.root, o);
        out[o] = out[o + 1] = out[o + 2] = out[o + 3] = out[o + 4] = out[o + 5] = 0;
        out[o + 6] = 1;
        continue;
      }
      this.rig.getInterpolatedTransform(body, alpha, this.pos, this.quat);
      this.quat.toArray(w as unknown as number[], o + 3);
      const parent = HUMANOID_BONES.indexOf(HUMANOID_PARENT[HUMANOID_BONES[i]]!) * S;
      quatMulInv(out, o + 3, w, parent + 3, w, o + 3);
      if (parent > 0) {
        for (let k = 0; k < 3; k++) out[o + k] = rest[o + k];
        continue;
      }
      // The hips carry the place of everything.
      this.up.copy(this.rig.bodies[body].boneOriginLocal).applyQuaternion(this.quat).add(this.pos);
      this.up.sub(this.pos.set(this.root[0], this.root[1], this.root[2])).applyQuaternion(this.quat.set(0, -this.root[4], 0, this.root[6]));
      out[o] = this.up.x;
      out[o + 1] = this.up.y;
      out[o + 2] = this.up.z;
    }
  }
}
