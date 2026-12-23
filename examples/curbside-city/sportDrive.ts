import { computeWheelLoads, type WheelKey } from '../../src/experimental/roadConditions';
import { createCarBodyPose, Spring, type CarBodyPose } from '../../src/vfx/carBody';
import { stepCurbsideCar } from './curbsidePhysics';
import { VEHICLE_SPECS, isBike } from './vehicles';
import { chassisFor, roadSteer, type DriveMode } from './driving';

const keys: WheelKey[] = ['fl', 'fr', 'rl', 'rr'];
const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v));

// The default sports GLB has a 2.60 m wheelbase and a 1.71 m track.
// Keep the kit on ordinary cars. Heavy vehicles, bikes and sleds retain their own handling.
export const sportCars: ReadonlySet<string> = new Set([
  'sports',
  'compact',
  'sedan',
  'muscle',
  'police',
  'wagon',
  'taxi',
  'pickup',
  'police_suv',
]);
export function usesSportDrive(params: URLSearchParams): boolean {
  return params.get('sport') === '1' || params.get('afterhours') === '1';
}

function corner() {
  return { strut: new Spring(216, 22), angle: 0, radius: 0.31, bend: 0 };
}

/**
 * Player-only road kit. The arcade integrator still owns speed, yaw, ramps,
 * flat tyres, launch and nitro. Feed measured accelerations back into the
 * next fixed tick instead of advancing a second independent chassis.
 */
export class SportDrive {
  private chassis = VEHICLE_SPECS.sedan;
  private lastMode?: DriveMode;
  constructor(
    public mode: DriveMode = 'classic',
    readonly sportKit = true,
  ) {}

  private readonly layout = { mass: 1260, wheelbase: 2.6, track: 1.71, cgHeight: 0.39, frontBias: 0.5 };
  readonly wheels = { fl: corner(), fr: corner(), rl: corner(), rr: corner() };
  private readonly controls = { throttle: 0, steer: 0, handbrake: false, boost: false };
  private readonly surface = { grip: 1, top: 1 };
  private readonly body = createCarBodyPose();
  private loads = computeWheelLoads(0, 0, this.layout);
  private damage = 0;
  private grip = 1;
  private pitch = 0;
  private roll = 0;
  private heave = 0;
  private lastX = Infinity;
  private lastZ = Infinity;
  private lastArch = '';
  airborne = false;
  steer = 0;
  active = false;

  get snapshot() {
    return {
      active: this.active,
      airborne: this.airborne,
      track: this.layout.track,
      wheelbase: this.layout.wheelbase,
      bend: keys.map((k) => this.wheels[k].bend),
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

  /** Use hub centres from the current GLB. Keep conservative defaults on fallback meshes. */
  fitAxles(wheelbase = 2.6, track = 1.71) {
    this.layout.wheelbase = wheelbase > 1 && wheelbase < 4 ? wheelbase : 2.6;
    this.layout.track = track > 0.9 && track < 2.5 ? track : 1.71;
  }

  repairSuspension() {
    for (const key of keys) this.wheels[key].bend = 0;
  }

  reset() {
    this.repairSuspension();
    this.resetMotion();
  }

  private resetMotion() {
    this.active = this.airborne = false;
    this.pitch = this.roll = this.heave = this.steer = this.damage = 0;
    this.grip = 1;
    this.loads = computeWheelLoads(0, 0, this.layout);
    for (const key of keys) {
      this.wheels[key].strut.reset();
      this.wheels[key].angle = 0;
    }
  }

  readonly step: typeof stepCurbsideCar = (s, c, dt, tyres, ground, handling) => {
    const classic = this.mode === 'classic';
    const sport = this.sportKit && sportCars.has(s.archetype);
    if (classic && !sport) {
      if (this.active) this.reset();
      return stepCurbsideCar(s, c, dt, tyres, ground, handling);
    }
    if (dt <= 0) return 0;
    if (
      !this.active ||
      this.mode !== this.lastMode ||
      s.archetype !== this.lastArch ||
      Math.hypot(this.lastX - s.x, this.lastZ - s.z) > 5
    ) {
      this.chassis = chassisFor(s.archetype, this.mode);
      this.lastMode = this.mode;
      this.layout.mass = 1400 * this.chassis.mass;
      this.layout.cgHeight = classic ? 0.39 : Math.min(0.85, 0.39 + Math.max(0, this.chassis.mass - 1) * 0.2);
      if (!sport) {
        this.layout.wheelbase = Math.max(1.35, (s.body?.reach ?? 2.2) * 1.2);
        this.layout.track = Math.max(0.9, (s.body?.halfWidth ?? 1) * 1.7);
      }
      // A relocation resets spring velocity, not the shape of this car.
      this.resetMotion();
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
    this.damage = sport ? Math.max(0, Math.min(1, 1 - s.damage.health / s.damage.maxHealth)) : 0;
    this.grip = (ground?.grip ?? 1) * ((sport ? 1.11 : 1) - (classic ? 0.19 : 0.1) * imbalance - 0.12 * this.damage);
    // Brake dive loads the steering axle. A hard launch unloads it. Keep
    // reverse and service braking available even with a damaged engine.
    const target = classic
      ? clamp(c.steer * (1.07 + 0.38 * (front - 0.5)), 1)
      : roadSteer(
          this.chassis,
          this.mode,
          c.steer,
          speed,
          vx * cs - vz * sn,
          this.grip * (handling?.grip ?? 1),
          tyres?.flat ?? 0,
          s.slide,
          c.handbrake,
          front,
        );
    // Let go or change direction immediately. The chassis already damps yaw.
    this.steer = classic ? this.steer + (target - this.steer) * (1 - Math.exp(-24 * dt)) : target;
    const power = c.throttle > 0 && speed >= -0.5 ? 1 - this.damage * 0.39 : 1;
    this.controls.throttle = c.throttle * power;
    this.controls.steer = this.steer;
    this.controls.boost = !!c.boost;
    this.controls.handbrake = c.handbrake;
    this.surface.grip = this.grip;
    this.surface.top = (ground?.top ?? 1) * (sport ? 1.055 - 0.3 * this.damage : 1);
    const landed = stepCurbsideCar(s, this.controls, dt, tyres, this.surface, handling, this.chassis);
    this.airborne = s.airborne;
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
      // Travel is relative to the wheel at ride height. A bent strut
      // shortens the damaged corner until repair. Let wheels hang in flight.
      const spring = wheel.strut;
      const compression = ((4 * this.loads[key]) / weight - 1) * 0.082;
      spring.target = this.airborne ? -0.09 : clamp(compression + sag + 0.038 * wheel.bend, 0.115);
      if (landed > 0) spring.kick(Math.min(2.8, landed * 0.23));
      // More damping on rebound than on compression. Mechanical stops discard
      // velocity so a landing cannot pump energy into the next frame.
      spring.damping = spring.velocity > 0 ? 16 : 24;
      spring.step(dt);
      if (spring.value < -0.1 || spring.value > 0.115) {
        spring.value = Math.max(-0.1, Math.min(0.115, spring.value));
        spring.velocity = 0;
      }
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
    this.roll = isBike(s.archetype) ? 0 : (b + e - a - d) / (2 * this.layout.track);
    // Jump height comes from the vehicle integrator. Extension in flight
    // lowers the wheels, it must not also raise the chassis above its arc.
    this.heave = this.airborne ? 0 : -(a + b + d + e) / 4;
    return landed;
  };

  /** Preserve the game's impact and blast motion, with faster road springs. */
  pose(base: CarBodyPose | null): CarBodyPose | null {
    if (!base || !this.active) return base;
    const out = this.body;
    out.sx = base.sx;
    out.sy = base.sy;
    out.sz = base.sz;
    out.pitch = base.pitch * 0.35 + this.pitch;
    out.roll = base.roll * 0.35 + this.roll;
    out.lift = Math.max(-0.065, base.lift + this.heave);
    return out;
  }
}
