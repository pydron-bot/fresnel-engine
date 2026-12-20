import { computeWheelLoads, type WheelKey } from '../../src/experimental/roadConditions';
import { Spring, type CarBodyPose } from '../../src/vfx/carBody';
import { stepCurbsideCar } from './curbsidePhysics';
import { VEHICLE_SPECS } from './vehicles';

const keys: WheelKey[] = ['fl', 'fr', 'rl', 'rr'];
const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v));

// The default sports GLB has a 2.60 m wheelbase and a 1.71 m track.
// Keep the kit on ordinary cars. Heavy vehicles, bikes and sleds retain their own handling.
export const sportCars: ReadonlySet<string> = new Set(['sports', 'compact', 'sedan', 'muscle', 'police', 'wagon']);
export function usesSportDrive(params: URLSearchParams): boolean {
  return params.get('sport') === '1' || params.get('afterhours') === '1';
}

function corner() {
  return { strut: new Spring(198, 22), angle: 0, radius: 0.31 };
}

/**
 * Player-only road kit. The arcade integrator still owns speed, yaw, ramps,
 * flat tyres, launch and nitro. Feed measured accelerations back into the
 * next fixed tick instead of advancing a second independent chassis.
 */
export class SportDrive {
  private readonly layout = { mass: 1260, wheelbase: 2.6, track: 1.71, cgHeight: 0.39, frontBias: 0.5 };
  readonly wheels = { fl: corner(), fr: corner(), rl: corner(), rr: corner() };
  private loads = computeWheelLoads(0, 0, this.layout);
  private damage = 0;
  private grip = 1;
  private pitch = 0;
  private roll = 0;
  private heave = 0;
  private lastX = Infinity;
  private lastZ = Infinity;
  private lastArch = '';
  steer = 0;
  active = false;

  get snapshot() {
    return {
      active: this.active,
      steer: this.steer,
      grip: this.grip,
      damage: this.damage,
      loads: { ...this.loads },
      pitch: this.pitch,
      roll: this.roll,
      heave: this.heave,
      travel: keys.map((k) => this.wheels[k].strut.value),
      angles: keys.map((k) => this.wheels[k].angle),
    };
  }

  reset() {
    this.active = false;
    this.pitch = this.roll = this.heave = this.steer = this.damage = 0;
    this.grip = 1;
    this.loads = computeWheelLoads(0, 0, this.layout);
    for (const key of keys) {
      this.wheels[key].strut.reset();
      this.wheels[key].angle = 0;
    }
  }

  readonly step: typeof stepCurbsideCar = (s, c, dt, tyres, ground, handling) => {
    if (!sportCars.has(s.archetype) || dt <= 0) {
      if (this.active) this.reset();
      return stepCurbsideCar(s, c, dt, tyres, ground, handling);
    }
    if (!this.active || s.archetype !== this.lastArch || Math.hypot(this.lastX - s.x, this.lastZ - s.z) > 5) {
      this.layout.mass = 1400 * VEHICLE_SPECS[s.archetype].mass;
      this.reset();
      this.active = true;
      this.lastArch = s.archetype;
    }
    const { vx, vz } = s;
    const sn = Math.sin(s.heading),
      cs = Math.cos(s.heading);
    const speed = vx * sn + vz * cs;
    const weight = this.layout.mass * 9.81;
    const load = this.loads;
    // A lightly loaded inside tyre cannot use the extra grip of the outside tyre.
    const imbalance = (Math.abs(load.fl - load.fr) + Math.abs(load.rl - load.rr)) / weight;
    const front = (load.fl + load.fr) / weight;
    this.damage = Math.max(0, Math.min(1, 1 - s.damage.health / s.damage.maxHealth));
    this.grip = (ground?.grip ?? 1) * (1.11 - 0.19 * imbalance - 0.12 * this.damage);
    // Brake dive loads the steering axle. A hard launch unloads it. Keep
    // reverse and service braking available even with a damaged engine.
    const target = clamp(c.steer * (1.07 + 0.38 * (front - 0.5)), 1);
    this.steer += (target - this.steer) * (1 - Math.exp(-24 * dt));
    const power = c.throttle > 0 && speed >= -0.5 ? 1 - this.damage * 0.39 : 1;
    const landed = stepCurbsideCar(
      s,
      { ...c, throttle: c.throttle * power, steer: this.steer },
      dt,
      tyres,
      {
        grip: this.grip,
        top: (ground?.top ?? 1) * (1.055 - 0.3 * this.damage),
      },
      handling,
    );
    this.lastX = s.x;
    this.lastZ = s.z;
    const longitudinal = ((s.vx - vx) * sn + (s.vz - vz) * cs) / dt;
    const lateral = ((s.vx - vx) * cs - (s.vz - vz) * sn) / dt;
    this.loads = computeWheelLoads(clamp(longitudinal, 11), clamp(lateral, 16), this.layout, s.airborne);

    for (const key of keys) {
      const wheel = this.wheels[key];
      // Positive travel compresses the strut. A flat tyre sags toward its damaged side.
      const left = key === 'fl' || key === 'rl';
      const flat = tyres?.flat ?? 0;
      const sag = flat * ((tyres?.pull ?? 0) * (left ? 1 : -1) > 0 ? 0.055 : 0.018);
      wheel.strut.target = clamp(((4 * this.loads[key]) / weight - 1) * 0.082 + sag, 0.115);
      if (landed > 0) wheel.strut.kick(Math.min(1.4, landed * 0.12));
      wheel.strut.step(dt);
      const rear = key === 'rl' || key === 'rr';
      const tread =
        rear && c.handbrake ? s.burnout * 21 : speed + ((left ? -1 : 1) * s.yawRate * this.layout.track) / 2;
      wheel.angle = (wheel.angle + (dt * tread) / wheel.radius) % (2 * Math.PI);
    }
    const { fl, fr, rl, rr } = this.wheels;
    const a = fl.strut.value,
      b = fr.strut.value,
      d = rl.strut.value,
      e = rr.strut.value;
    this.pitch = (a + b - d - e) / (2 * this.layout.wheelbase);
    this.roll = (b + e - a - d) / (2 * this.layout.track);
    this.heave = -(a + b + d + e) / 4;
    return landed;
  };

  /** Preserve the game's impact and blast motion, with faster road springs. */
  pose(base: CarBodyPose | null): CarBodyPose | null {
    if (!base || !this.active) return base;
    return {
      ...base,
      pitch: base.pitch * 0.35 + this.pitch,
      roll: base.roll * 0.35 + this.roll,
      lift: Math.max(-0.05, base.lift + this.heave),
    };
  }
}
