import { MathUtils, Vector3 } from 'three';
import { ARTICULATED_BODY as B, type ArticulatedHumanoid, type ArticulatedSensors } from './articulatedBody';

/**
 * One fore/aft recovery step from quiet double support. The velocity jump is
 * measured at the COM across physics ticks. No advance knowledge of a shove.
 * All outputs are relative joint target offsets in radians.
 */
export class ProtectiveStep {
  readonly telemetry = {
    foot: null as 'left' | 'right' | null,
    distance: 0,
    landed: false,
  };
  lift = 0;
  stride = 0;
  bias = 0;
  private time = 0;
  private reach = 0;
  private airTime = 0;
  private settled: number | null = null;
  private readonly previous = new Vector3();
  private readonly start = new Vector3();
  private readonly facing = new Vector3();
  private ready = false;

  reset() {
    this.ready = false;
    this.telemetry.foot = null;
    this.telemetry.landed = false;
    this.telemetry.distance = this.lift = this.stride = this.bias = this.time = this.airTime = 0;
    this.settled = null;
  }

  update(rig: ArticulatedHumanoid, s: ArticulatedSensors, sin: number, cos: number, dt: number) {
    const { telemetry } = this;
    const left = rig.bodies[B.FOOT_L].pos;
    const right = rig.bodies[B.FOOT_R].pos;
    if (!telemetry.foot) {
      const dx = s.comVel.x - this.previous.x;
      const dz = s.comVel.z - this.previous.z;
      this.previous.copy(s.comVel);
      const change = dx * sin + dz * cos;
      const side = dx * cos - dz * sin;
      const speed = Math.abs(change);
      const supported = s.leftFootContact && s.rightFootContact;
      const trigger = this.ready && supported && speed > 0.24 && speed > Math.abs(side);
      this.ready = supported;
      if (!trigger) return;

      // Prefer the foot on the side of the shove. Bias near-straight pushes
      // toward the left foot so solver noise cannot flip the choice.
      telemetry.foot = side < -0.01 ? 'right' : 'left';
      this.start.copy(telemetry.foot === 'left' ? left : right);
      this.facing.set(sin, 0, cos);
      // Knee flexion naturally sends the shin backwards. The backward swing
      // needs more hip extension to move the whole foot before ground contact.
      this.reach =
        change > 0
          ? MathUtils.clamp(speed - 0.19, 0.07, 0.22)
          : -MathUtils.clamp(0.24 + 0.5 * (speed - 0.26), 0.18, 0.38);
    }

    const swing = telemetry.foot === 'left' ? left : right;
    const support = telemetry.foot === 'left' ? right : left;
    const contact = telemetry.foot === 'left' ? s.leftFootContact : s.rightFootContact;
    this.time += dt;
    const forward = this.reach > 0;
    const duration = forward ? 0.22 : 0.23;

    // Measure first touchdown after a genuine swing, excluding a single
    // missed contact or a later lift during a fall.
    if (!telemetry.landed && this.time <= duration + 0.1) {
      if (contact) {
        const travel = swing.dot(this.facing) - this.start.dot(this.facing);
        if (this.airTime >= 0.03 && travel * Math.sign(this.reach) >= 0.05) {
          telemetry.distance = travel;
          telemetry.landed = true;
        }
        this.airTime = 0;
      } else {
        this.airTime += dt;
      }
    }

    const phase = Math.min(this.time / duration, 1);
    this.lift = 0.85 * Math.sin(phase * Math.PI);
    this.stride = this.reach * Math.pow(phase * phase * (3 - 2 * phase), forward ? 0.6 : 1);
    const blend = Math.max(0, Math.min((this.time - duration) / 0.18, 1));
    if (this.time >= duration) {
      // Lock in the *actual* stagger once, avoiding a continuing tug on the
      // planted feet. Approximate hip angle from half the measured separation
      // divided by the standard rig's ~0.88 m leg length.
      this.settled ??= MathUtils.clamp((swing.dot(this.facing) - support.dot(this.facing)) * 0.565, -0.31, 0.31);
      this.stride += blend * (this.settled - this.stride);
    }
    this.bias = -0.15 * (1 - blend);
  }
}
