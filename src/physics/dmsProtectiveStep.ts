import { MathUtils, Vector3 } from 'three';
import { ARTICULATED_BODY as B, type ArticulatedHumanoid, type ArticulatedSensors } from './articulatedBody';

/**
 * One protective recovery step from quiet double support. The velocity jump is
 * measured at the COM across physics ticks. No advance knowledge of a shove.
 * Changes only relative joint targets. Telemetry is measured in metres.
 */
export class ProtectiveStep {
  readonly telemetry = {
    foot: null as 'left' | 'right' | null,
    distance: 0,
    lateral: 0,
    landed: false,
  };
  lift = 0;
  stride = 0;
  bias = 0;
  outward = 0;
  swingBias = 0;
  rollScale = 1;
  flexOffset = 0;
  private duration = 0;
  private sideReach = 0;
  private initialWidth = 0;
  private sideDirection = 0;
  private forwardDirection = 0;
  private settledSide: number | null = null;
  private readonly across = new Vector3();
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
    this.telemetry.lateral = this.outward = this.swingBias = this.flexOffset = this.sideDirection = 0;
    this.rollScale = 1;
    this.settledSide = this.settled = null;
  }

  update(
    rig: ArticulatedHumanoid,
    s: ArticulatedSensors,
    sin: number,
    cos: number,
    dt: number,
    multidirectional = false,
  ) {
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
      // Ignore sideways solver noise on a straight push. Retain the original
      // fore/aft swing with both feet staying in their own lanes in that case.
      const widen = multidirectional && Math.abs(side) > 0.035;
      const magnitude = widen ? Math.hypot(side, change) : speed;
      const trigger =
        this.ready && supported && (widen ? magnitude > 0.225 : speed > 0.24 && speed > Math.abs(side));
      this.ready = supported;
      if (!trigger) return;

      // Prefer the foot on the side of the shove. Bias near-straight pushes
      // toward the left foot so solver noise cannot flip the choice.
      telemetry.foot = side < -0.01 ? 'right' : 'left';
      this.start.copy(telemetry.foot === 'left' ? left : right);
      this.facing.set(sin, 0, cos);
      this.across.set(cos, 0, -sin);
      if (widen) {
        // Resolve the velocity jump in the original stance frame. The outward
        // foot must catch a sideways fall quickly. Rearward swings take longer.
        this.sideDirection = side / magnitude;
        this.forwardDirection = change / magnitude;
        const support = telemetry.foot === 'left' ? right : left;
        this.initialWidth = this.start.dot(this.across) - support.dot(this.across);
        this.duration = 0.15 + Math.abs(this.forwardDirection) * (change > 0 ? 0.02 : 0.06);
        this.sideReach = MathUtils.clamp(0.6 * side, -0.32, 0.32);
        this.reach = MathUtils.clamp((0.86 + 0.08 * this.forwardDirection) * change - 0.08, -0.39, 0.3);
      } else {
        // Knee flexion naturally sends the shin backwards. The backward swing
        // needs more hip extension to move the whole foot before ground contact.
        this.reach =
          change > 0
            ? MathUtils.clamp(speed - 0.19, 0.07, 0.22)
            : -MathUtils.clamp(0.24 + 0.5 * (speed - 0.26), 0.18, 0.38);
        this.duration = this.reach > 0 ? 0.22 : 0.23;
        this.forwardDirection = Math.sign(this.reach);
      }
    }

    const swing = telemetry.foot === 'left' ? left : right;
    const support = telemetry.foot === 'left' ? right : left;
    const contact = telemetry.foot === 'left' ? s.leftFootContact : s.rightFootContact;
    this.time += dt;
    const forward = this.reach > 0;
    const duration = this.duration;

    // Measure first touchdown after a genuine swing, excluding a single
    // missed contact or a later lift during a fall.
    if (!telemetry.landed && this.time <= duration + 0.1) {
      if (contact) {
        const travel = swing.dot(this.facing) - this.start.dot(this.facing);
        const lateral = swing.dot(this.across) - this.start.dot(this.across);
        const projected = travel * this.forwardDirection + lateral * this.sideDirection;
        if (this.airTime >= 0.03 && projected >= 0.05) {
          telemetry.lateral = lateral;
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
    const progress = phase * phase * (3 - 2 * phase);
    this.stride = this.reach * Math.pow(progress, forward ? 0.6 : 1);
    const blend = Math.max(0, Math.min((this.time - duration) / 0.18, 1));
    if (this.time >= duration) {
      // Lock in the *actual* stagger once, avoiding a continuing tug on the
      // planted feet. Approximate hip angle from half the measured separation
      // divided by the standard rig's ~0.88 m leg length.
      this.settled ??= MathUtils.clamp((swing.dot(this.facing) - support.dot(this.facing)) * 0.565, -0.31, 0.31);
      this.stride += blend * (this.settled - this.stride);
    }
    this.bias = -0.15 * (1 - blend);
    if (this.sideDirection) {
      // Open the swing hip more than the stance hip and ease the normal
      // roll feedback while the foot is airborne. Restore it after planting.
      this.swingBias = 0.2 * (1 - blend);
      this.rollScale = 1 + (-0.28 + 0.12 * this.forwardDirection) * (1 - blend);
      this.flexOffset = -0.03 * (1 - blend);
      this.outward = this.sideReach * Math.pow(progress, 0.65);
      if (this.time >= duration) {
        const width = swing.dot(this.across) - support.dot(this.across);
        this.settledSide ??= MathUtils.clamp((width - this.initialWidth) * 0.565, -0.31, 0.31);
        this.outward += blend * (this.settledSide - this.outward);
      }
    }
  }
}
