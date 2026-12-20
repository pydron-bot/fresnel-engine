import { Vector3, type Object3D } from 'three/webgpu';
import { ArticulatedHumanoid, ARTICULATED_BODY as B } from '../../physics/articulatedBody';
import { DmsSupervisor } from '../../physics/dmsSupervisor';
import type { HumanoidBone } from '../../assets/humanoid/rig';
import type { CollisionWorld } from '../../physics/collision';

/** One articulated contact inside the crowd pool. Crowd animation copies the
 * root transform and bone rotations, so carry the simulated hip translation on
 * the instance root and keep both local offsets at their authored lengths. */
export class CrowdImpact {
  readonly rig = new ArticulatedHumanoid(undefined, { dampingScale: 1.2 });
  readonly dms = new DmsSupervisor(this.rig, {
    autoGetUp: false,
    autoGrab: false,
    autoTeeter: false,
    autoFallOverWall: false,
    autoCollisionReaction: false,
    maxStepsPerFrame: 3,
  });
  private bones = {} as Record<HumanoidBone, Object3D>;
  private root?: Object3D;
  get active() {
    return !!this.root;
  }
  /** Release the pose target so the slot can be reused. */
  release() {
    this.root = undefined;
    this.bones = Object.create(null);
  }
  private readonly rootRest = new Vector3();
  private readonly hipsRest = new Vector3();
  private readonly env;
  constructor(heightAt: (x: number, z: number) => number) {
    this.env = { heightAt };
  }
  /** Supply a fresh clone of the rest skeleton and a ground position in metres. */
  begin(model: Object3D, x: number, z: number, yaw: number, dx: number, dz: number, push: number) {
    this.release();
    if (![x, z, yaw, dx, dz, push].every(Number.isFinite) || push < 0) return false;
    const floor = this.env.heightAt(x, z);
    if (!Number.isFinite(floor)) return false;
    const hips = model.getObjectByName('hips'),
      base = model.getObjectByName('root');
    if (!hips || !base) return false;
    this.root = model;
    this.bones = Object.create(null);
    model.traverse((o) => {
      this.bones[o.name as HumanoidBone] = o;
    });
    this.rootRest.copy(base.position);
    this.hipsRest.copy(hips.position);
    this.rig.resetStanding(x, floor, z, yaw);
    this.dms.reset(yaw);
    this.hit(dx, dz, push);
    this.pose(1);
    return true;
  }
  hit(dx: number, dz: number, push: number) {
    if (!this.root || ![dx, dz, push].every(Number.isFinite) || push < 0) return;
    this.dms.send('shot', {
      bodyIndex: B.CHEST,
      dir: new Vector3(dx, 0.16, dz).normalize(),
      impulse: Math.min(200, 70 + push * 12),
      duration: 0.35,
      reachForWound: false,
    });
  }
  step(dt: number, collision?: CollisionWorld) {
    if (!this.root || !Number.isFinite(dt) || dt <= 0) return;
    this.dms.step(dt, this.env);
    const p = this.rig.bodies[B.PELVIS].pos;
    const wall = collision?.resolveCircle(p.x, p.z, 0.24);
    if (wall?.hit) {
      const dx = wall.x - p.x,
        dz = wall.z - p.z;
      for (const b of this.rig.bodies) {
        b.pos.x += dx;
        b.pos.z += dz;
        const speed = b.vel.x * wall.normalX + b.vel.z * wall.normalZ;
        if (speed < 0) {
          b.vel.x -= wall.normalX * speed;
          b.vel.z -= wall.normalZ * speed;
        }
      }
    }
    this.pose(this.dms.interpolationAlpha);
  }
  private pose(alpha: number) {
    if (!this.root) return;
    const { root, hips } = this.bones;
    this.rig.poseHumanoidRig(this.bones, alpha);
    this.root.quaternion.identity();
    this.root.position.copy(hips.position).sub(this.hipsRest);
    if (root !== this.root) {
      this.root.position.sub(this.rootRest);
      root.position.copy(this.rootRest);
    }
    hips.position.copy(this.hipsRest);
  }
}
