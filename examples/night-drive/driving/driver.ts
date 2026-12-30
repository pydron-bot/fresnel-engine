/**
 * The player's vehicle on the interstate: the engine's `RoadVehicle` at its fixed step, in road coordinates (meters
 * along the carriageway, meters right of its middle), with what lies between the hands and the wheels: calm steering,
 * cruise control, lane help, the rumble strips, the shoulder, the rails, and a crash that ends on the shoulder.
 * No three.js and no DOM, so the tests drive it as the page does.
 */
import {
  ROAD_VEHICLE_STEP, RoadVehicle, dryRoad, moveAlongRoad, moveInPlane, steerFor,
  type PlanePose, type RoadPose, type RoadVehicleInput,
} from '../../../src/physics/roadVehicle';
import { followAccel, type HighwayRoad } from '../../../src/ai/highway';
import type { DrivableModelId, MainWayId, RoadFrame, RoadPlace, RouteService, VehicleState } from '../contract';
import { BODY, DRIVABLE } from './specs';

/** What the hands and feet want. `steer` -1..1, + right. */
export interface DriveWish {
  throttle: number;
  brake: number;
  steer: number;
  /** A real wheel is taken at its word: no help with bends, no limit at speed. */
  direct: boolean;
}

export type DriveEvent =
  | { readonly kind: 'bump'; readonly strength: number }
  | { readonly kind: 'crash'; readonly strength: number }
  | { readonly kind: 'back' }
  | { readonly kind: 'gear'; readonly gear: number };

export type DrivePhase = 'driving' | 'crashed' | 'shoulder';

const G = 9.81;
const RUMBLE_FROM = 0.15;
const RUMBLE_TO = 0.55;
/** An impact this hard ends the drive for a moment, m/s. */
const CRASH_SPEED = 6;

/** Hardest turn the hands may ask for, m/s²: enough for a ramp when slow, calm at 75 mph. */
export function turnLimit(model: DrivableModelId, speed: number): number {
  const semi = model === 'semi';
  const slow = semi ? 3 : 6.5;
  const fast = semi ? 1.3 : model === 'motorcycle' ? 3.6 : 3;
  const t = Math.max(0, Math.min(1, (speed - 9) / 22));
  return slow + (fast - slow) * t;
}

export class RoadDriver {
  car: RoadVehicle;
  model: DrivableModelId;
  way: MainWayId = 'wb';
  /** Station along the way (the route's own `s`, falling on `eb`). */
  s = 0;
  /** In the direction of travel: meters right of the carriageway's middle, and the nose's angle to the road. */
  readonly pose: RoadPose = { along: 0, offset: 1.83, angle: 0 };
  readonly plane: PlanePose = { x: 0, z: 0, heading: 0 };
  readonly ground = dryRoad();
  frame: RoadFrame;
  /** How sharply the road turns here, 1/m, + right in the direction of travel. */
  bend = 0;
  phase: DrivePhase = 'driving';
  /** Cruise control's speed, m/s; 0: off. */
  cruise = 0;
  laneHelp = false;
  /** Who is in front, from the traffic: cruise control keeps its distance. */
  ahead: { gap: number; speed: number } | null = null;
  /** Presses of the indicator: -1 left, 1 right. */
  signal: -1 | 0 | 1 = 0;
  hazard = false;
  /** 0..1 how much a rumble strip shakes it, 0..1 how rough the ground beside the road is. */
  rumble = 0;
  rough = 0;
  events: DriveEvent[] = [];
  reversing = false;
  private readonly input: RoadVehicleInput = { throttle: 0, brake: 0, steer: 0, reverse: false };
  private clock = 0;
  private cruiseSum = 0;
  private wait = 0;
  private stood = 0;
  private laneTo: number | null = null;
  private signalFrom = 0;
  private lastGear = 1;

  constructor(private readonly route: RouteService, model: DrivableModelId = 'sedan') {
    this.model = model;
    this.car = new RoadVehicle(DRIVABLE[model]);
    this.frame = route.sample({ way: 'wb', s: 0, offset: 0 });
  }

  /** +1 where the route's `s` grows in the direction of travel. */
  get dir(): 1 | -1 {
    return this.way === 'wb' ? 1 : -1;
  }

  get place(): RoadPlace {
    const f = this.frame;
    const lane = Math.max(0, Math.min(f.lanes - 1, Math.floor(this.pose.offset / f.laneWidth + f.lanes / 2)));
    return { way: this.way, s: this.s, offset: this.pose.offset * this.dir, lane };
  }

  setModel(model: DrivableModelId): void {
    const speed = this.car.forward;
    this.model = model;
    this.car = new RoadVehicle(DRIVABLE[model]);
    this.car.reset(Math.min(speed, DRIVABLE[model].topSpeed));
  }

  /** Put it on the road, straight, at `speed`. The place's `offset` is the route's (right when facing rising `s`). */
  put(place: RoadPlace, speed: number): void {
    this.way = place.way === 'eb' ? 'eb' : 'wb';
    this.s = place.s;
    this.pose.offset = place.offset * this.dir;
    this.pose.angle = 0;
    this.pose.along = 0;
    this.car.reset(speed);
    this.phase = 'driving';
    this.laneTo = null;
    this.signal = 0;
    this.hazard = this.reversing = false;
    this.look();
  }

  /** Where the lanes are, if somebody knows better than the road frame (`traffic/` does: no slip lanes, no jumps). */
  lanes: Pick<HighwayRoad, 'lanes' | 'width'> | null = null;

  /** The right edge of the lanes, m right of the middle, and how many there are. */
  private edge(): number {
    const { frame, lanes } = this;
    return ((lanes ? lanes.width(this.way === 'wb' ? this.s : this.route.length - this.s) : frame.lanes) / 2) * frame.laneWidth;
  }
  private laneCount(): number {
    return this.lanes ? this.lanes.lanes(this.way === 'wb' ? this.s : this.route.length - this.s) : this.frame.lanes;
  }

  /** The lane nearest to `offset`, counted from the right, and where a lane's middle is. */
  laneIndex(offset: number): number {
    return Math.max(0, Math.min(this.laneCount() - 1, Math.round((this.edge() - offset) / this.frame.laneWidth - 0.5)));
  }
  laneMiddle(index: number): number {
    return this.edge() - (Math.min(index, this.laneCount() - 1) + 0.5) * this.frame.laneWidth;
  }
  /** The middle of the lane nearest to `offset`. */
  laneAt(offset: number): number {
    return this.laneMiddle(this.laneIndex(offset));
  }

  setCruise(on: boolean, speed = this.car.forward): void {
    this.cruise = on && speed > 8 ? speed : 0;
    this.cruiseSum = Math.max(0.2, this.car.throttle);
  }

  private knock(strength: number): void {
    // One knock is felt at a time: a scrape is many of them.
    if (this.clockAll < this.nextKnock) return;
    this.nextKnock = this.clockAll + 0.25;
    this.events.push({ kind: 'bump', strength: Math.min(1, strength) });
  }
  private clockAll = 0;
  private nextKnock = 0;

  /** Another vehicle or a wall: a change of speed forward and to the right, m/s, and a turn, rad/s. */
  strike(forward: number, right: number, turn = 0): void {
    const hard = Math.hypot(forward, right);
    this.car.forward += forward;
    this.car.sideways += right;
    this.car.yawRate += turn;
    if (hard > CRASH_SPEED && this.phase === 'driving') {
      this.phase = 'crashed';
      this.wait = 0;
      this.cruise = 0;
      this.signal = 0;
      this.hazard = true;
      this.events.push({ kind: 'crash', strength: Math.min(1, hard / 25) });
    } else {
      this.knock(hard / CRASH_SPEED);
    }
  }

  /** What the road is like here. Once a frame is enough. */
  private look(): void {
    const { route, way, dir } = this;
    const { lanes } = this.frame;
    this.frame = route.sample({ way, s: this.s, offset: this.pose.offset * dir });
    const a = route.sample({ way, s: this.s - 20 * dir, offset: 0 }).position;
    const m = route.sample({ way, s: this.s, offset: 0 }).position;
    const b = route.sample({ way, s: this.s + 20 * dir, offset: 0 }).position;
    const before = Math.atan2(m[0] - a[0], m[2] - a[2]);
    let turn = Math.atan2(b[0] - m[0], b[2] - m[2]) - before;
    if (turn > Math.PI) turn -= Math.PI * 2;
    else if (turn < -Math.PI) turn += Math.PI * 2;
    this.bend = -turn / 20;
    // The road gained or lost a lane: find the lane again.
    if (!this.lanes && this.frame.lanes !== lanes) this.laneTo = null;
  }

  private under(wet: number): void {
    const f = this.frame;
    const half = (f.lanes * f.laneWidth) / 2;
    const track = BODY[this.model].track / 2;
    const l = this.pose.offset - track;
    const r = this.pose.offset + track;
    const strip = (x: number): boolean => {
      const out = Math.abs(x) - half;
      return out > RUMBLE_FROM && out < RUMBLE_TO;
    };
    const grass = (x: number): boolean => x > half + f.shoulderRight || x < -half - f.shoulderLeft;
    const moving = Math.min(1, Math.abs(this.car.forward) / 12);
    this.rumble = f.bridge ? 0 : moving * (strip(l) || strip(r) ? 1 : 0);
    const off = ((grass(l) ? 1 : 0) + (grass(r) ? 1 : 0)) / 2;
    this.rough = off * moving;
    const g = this.ground;
    g.grip = (1 - 0.32 * wet) * (1 - 0.45 * off) * (Math.abs(this.pose.offset) > half ? 0.94 : 1);
    g.rolling = 0.07 * off;
    g.grade = f.grade;
    g.bank = f.bank;
  }

  /** Where the rails are, to the right and to the left (a positive number each). */
  private rails(): readonly [number, number] {
    const f = this.frame;
    const half = (f.lanes * f.laneWidth) / 2;
    const right = half + f.shoulderRight;
    const left = half + f.shoulderLeft;
    if (f.bridge) return [right, left];
    // A guard rail stands where the ground falls away; elsewhere the grass ends at the trees. In the median, a cable.
    const falls = this.route.groundOffsetY(this.way, this.s, (right + 2) * this.dir) < -2;
    return [right + (falls ? 0.42 : 7), left + 1.5];
  }

  private rail(): void {
    const [right, left] = this.rails();
    const b = BODY[this.model];
    const p = this.pose;
    const reach = b.half * Math.cos(p.angle) + b.nose * Math.abs(Math.sin(p.angle));
    const over = p.offset + reach > right ? 1 : p.offset - reach < -left ? -1 : 0;
    if (!over) return;
    p.offset = over > 0 ? right - reach : reach - left;
    const c = this.car;
    const sn = Math.sin(p.angle);
    const cs = Math.cos(p.angle);
    const into = (c.forward * sn + c.sideways * cs) * over;
    if (into <= 0) return;
    // The rail takes the speed into it, scrubs some along it, and turns the nose back along the road.
    const along = c.forward * cs - c.sideways * sn;
    const left0 = along - Math.sign(along) * Math.min(Math.abs(along), into * 0.45);
    p.angle *= 0.8;
    const out = -into * 0.12 * over;
    c.forward = left0 * Math.cos(p.angle) + out * Math.sin(p.angle);
    c.sideways = -left0 * Math.sin(p.angle) + out * Math.cos(p.angle);
    c.yawRate = -over * Math.min(0.35, into * 0.06);
    c.trailerYawRate = c.yawRate;
    if (into > CRASH_SPEED) this.strike(-left0 * 0.45, 0);
    else if (into > 0.25) this.knock(into / CRASH_SPEED);
  }

  /** Turns a wish into pedals and a road wheel angle. */
  private hands(wish: DriveWish, onRoad: boolean, dt: number): void {
    const c = this.car;
    const i = this.input;
    const v = c.forward;
    let throttle = wish.throttle;
    let brake = wish.brake;

    // Stopped with the foot on the brake: a new press of it backs up; the gas goes forward again.
    if (this.reversing) {
      if (wish.throttle > 0.05 && v > -0.3) this.reversing = false;
      throttle = wish.brake * 0.6;
      brake = wish.throttle;
    } else if (Math.abs(v) < 0.1) {
      if (wish.brake < 0.05) this.stood = 1;
      else if (this.stood === 1) {
        this.reversing = true;
        this.stood = 0;
      }
    } else this.stood = 0;
    i.reverse = this.reversing;

    if (this.cruise > 0) {
      if (wish.brake > 0.05) this.setCruise(false);
      else {
        const e = this.cruise - v;
        this.cruiseSum = Math.max(0, Math.min(1, this.cruiseSum + e * 0.09 * dt));
        throttle = Math.max(throttle, Math.min(1, Math.max(0, this.cruiseSum + e * 0.3)));
        if (e < -1.2 && wish.throttle < 0.05) brake = Math.min(0.25, (-e - 1.2) * 0.08);
        if (this.ahead && wish.throttle < 0.05) {
          const semi = this.model === 'semi';
          const a = followAccel(v, semi ? 0.6 : 1.4, 2, semi ? 2.2 : 1.6, 4, this.ahead.gap, this.ahead.speed);
          if (a < 0.4) {
            throttle *= Math.max(0, Math.min(1, (a + 0.4) / 0.8));
            brake = Math.max(brake, Math.min(1, (-a - 0.35) / (G * c.spec.brakes)));
            // It must not press harder and harder while it is held back.
            this.cruiseSum = Math.min(this.cruiseSum, 0.35);
          }
        }
      }
    }
    i.throttle = throttle;
    i.brake = brake;

    if (wish.direct) {
      i.steer = wish.steer * c.spec.lock;
      return;
    }
    const limit = turnLimit(this.model, Math.abs(v)) * Math.min(1, this.ground.grip * 1.2);
    let lateral = wish.steer * limit;
    const idle = Math.abs(wish.steer) < 0.02;
    if (onRoad && v > 3) {
      lateral += this.bend * v * v;
      const aside = v * Math.sin(this.pose.angle) + c.sideways * Math.cos(this.pose.angle);
      const quick = this.model === 'semi' ? 0.7 : 0.85;
      if (idle) {
        // Hands off: the vehicle settles along the road. With lane help, in the middle of its lane.
        let back = -2 * quick * aside;
        if (this.laneHelp) {
          this.laneTo ??= this.laneIndex(this.pose.offset + aside * 0.6);
          back -= quick * quick * (this.pose.offset - this.laneMiddle(this.laneTo));
        }
        const most = this.model === 'semi' ? 1.1 : 1.6;
        lateral += Math.max(-most, Math.min(most, back));
      } else this.laneTo = null;
    }
    i.steer = steerFor(c.spec, v, lateral, this.ground.bank);
  }

  /** The indicator goes off by itself after the change of lane; with lane help on it also makes the change. */
  indicate(side: -1 | 0 | 1): void {
    this.signal = this.signal === side ? 0 : side;
    this.signalFrom = this.laneIndex(this.pose.offset);
    if (this.signal && this.laneHelp) {
      const to = this.signalFrom - this.signal;
      if (to >= 0 && to < this.laneCount()) this.laneTo = to;
    }
  }

  private lights(): void {
    if (!this.signal) return;
    const now = this.laneIndex(this.pose.offset);
    if (now !== this.signalFrom && Math.abs(this.pose.offset - this.laneMiddle(now)) < 0.7) this.signal = 0;
  }

  private afterCrash(dt: number): boolean {
    if (this.phase === 'driving') return false;
    this.wait += dt;
    if (this.phase === 'crashed') {
      this.input.throttle = 0;
      this.input.brake = 1;
      this.input.steer = 0;
      if (this.wait > 1.2 && (Math.abs(this.car.forward) < 0.3 || this.wait > 7)) {
        const f = this.frame;
        this.car.reset(0);
        this.pose.angle = 0;
        this.pose.offset = (f.lanes * f.laneWidth) / 2 + f.shoulderRight / 2 + 0.25;
        this.phase = 'shoulder';
        this.wait = 0;
        this.reversing = false;
        this.events.push({ kind: 'back' });
      }
      return true;
    }
    if (this.wait > 0.6) this.phase = 'driving';
    this.input.throttle = 0;
    this.input.brake = 1;
    return true;
  }

  /** Drive for `dt` seconds of the road. Returns how many fixed steps that was. */
  drive(dt: number, wish: DriveWish, wet = 0): number {
    this.look();
    const [lo, hi] = this.route.range;
    let steps = 0;
    this.clock += Math.min(0.25, dt);
    while (this.clock >= ROAD_VEHICLE_STEP) {
      this.clock -= ROAD_VEHICLE_STEP;
      this.clockAll += ROAD_VEHICLE_STEP;
      steps++;
      this.under(wet);
      if (!this.afterCrash(ROAD_VEHICLE_STEP)) {
        this.hands(wish, true, ROAD_VEHICLE_STEP);
        if (wish.throttle > 0.05 && this.hazard && this.car.forward > 4) this.hazard = false;
      }
      const c = this.car;
      if (this.rough > 0) c.yawRate += Math.sin(this.s * 1.7) * this.rough * 0.0022 * Math.min(1, c.forward / 20);
      c.step(this.input, this.ground);
      const was = this.pose.along;
      moveAlongRoad(this.pose, c, this.bend);
      this.s = Math.max(lo, Math.min(hi, this.s + (this.pose.along - was) * this.dir));
      this.rail();
      this.lights();
      if (c.gear !== this.lastGear) {
        this.lastGear = c.gear;
        this.events.push({ kind: 'gear', gear: c.gear });
      }
    }
    return steps;
  }

  /** Drive on a flat lot, in the plane (`plane`). `free` says whether the vehicle may stand somewhere. */
  driveLot(dt: number, wish: DriveWish, wet: number, free: (pose: PlanePose) => boolean): void {
    this.clock += Math.min(0.25, dt);
    const g = this.ground;
    g.grip = 1 - 0.32 * wet;
    g.rolling = g.grade = g.bank = 0;
    this.rumble = this.rough = 0;
    this.cruise = 0;
    while (this.clock >= ROAD_VEHICLE_STEP) {
      this.clock -= ROAD_VEHICLE_STEP;
      this.clockAll += ROAD_VEHICLE_STEP;
      this.hands(wish, false, ROAD_VEHICLE_STEP);
      const c = this.car;
      c.step(this.input, g);
      const { x, z, heading } = this.plane;
      moveInPlane(this.plane, c);
      if (!free(this.plane)) {
        this.plane.x = x;
        this.plane.z = z;
        this.plane.heading = heading;
        const hard = Math.abs(c.forward);
        if (hard > 0.6) this.knock(hard / 8);
        c.forward *= -0.15;
        c.sideways = c.yawRate = 0;
      }
    }
  }

  /** The vehicle as the rest of the night drive knows it. */
  write(out: VehicleState, high: boolean): void {
    const c = this.car;
    out.place = this.place;
    out.speed = c.forward;
    out.steer = -c.steer;
    out.trailerAngle = c.hitch;
    out.lean = c.roll;
    out.rpm = c.rpm;
    out.gear = c.gear;
    out.throttle = c.throttle;
    out.braking = c.brake;
    out.wheelSpin = c.spin;
    out.lights.low = true;
    out.lights.high = high;
    out.lights.brake = c.brake > 0.04;
    out.lights.left = this.signal < 0;
    out.lights.right = this.signal > 0;
    out.lights.hazard = this.hazard;
    out.lights.reverse = c.gear < 0;
  }
}

/** Sideways pull felt by the people inside, in g. */
export function sideG(car: RoadVehicle): number {
  return car.ay / G;
}
