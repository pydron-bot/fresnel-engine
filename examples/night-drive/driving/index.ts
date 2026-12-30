/**
 * `driving/`: how the night drive drives. The page needs one object: give it the time and the rain, and take the
 * place, the frame to draw the vehicle in and the state of its lamps and dials back.
 */
import * as THREE from 'three/webgpu';
import type { DrivableModelId, RoadPlace, RouteService, Vec3d, VehicleState } from '../contract';
import { DriveControls, type DriveCommand } from './controls';
import { RoadDriver, type DriveEvent } from './driver';
import { DrivenRig } from './rig';

export { DriveControls, RoadDriver, type DriveCommand, type DriveEvent };
export { DRIVABLE, BODY } from './specs';

const MPH = 0.44704;

export interface NightDrivingOptions {
  readonly model: DrivableModelId;
  readonly place: RoadPlace;
  readonly speed: number;
  /** The page drives itself: cruise at this speed in the middle of the lane, until the player takes over. */
  readonly autoSpeed: number;
  readonly auto: boolean;
  readonly touch?: boolean;
  readonly wheelAxes?: readonly number[];
}

export class NightDriving {
  readonly driver: RoadDriver;
  readonly controls: DriveControls;
  state: VehicleState;
  /** The frame to draw the vehicle in: nose, right hand and up, without the body's own roll and pitch. */
  readonly forward = new THREE.Vector3();
  readonly right = new THREE.Vector3();
  readonly up = new THREE.Vector3();
  /** The body's roll and pitch, to be put after the frame's rotation. */
  readonly body = new THREE.Quaternion();
  origin: Vec3d;
  auto: boolean;
  /** Called for each knock, crash and gear change. */
  onEvent: ((e: DriveEvent) => void) | null = null;
  private readonly note: HTMLElement;
  private readonly veil: HTMLElement;
  private readonly euler = new THREE.Euler();
  private shown = '';
  private rig: DrivenRig | null = null;

  constructor(private readonly route: RouteService, private readonly opts: NightDrivingOptions) {
    this.driver = new RoadDriver(route, opts.model);
    this.driver.put(opts.place, opts.speed);
    this.origin = this.driver.frame.position;
    this.auto = false;
    this.setAuto(opts.auto);
    this.controls = new DriveControls({ command: (c) => this.command(c), touch: opts.touch, wheelAxes: opts.wheelAxes });
    this.state = {
      id: 0, model: opts.model, place: opts.place, speed: opts.speed, steer: 0, trailerAngle: 0, lean: 0,
      lights: { low: true, high: false, brake: false, left: false, right: false, hazard: false, reverse: false },
    };
    this.note = document.createElement('div');
    this.note.className = 'drive-note';
    this.note.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:9;pointer-events:none;color:#a7b4c8;font:600 12px system-ui;letter-spacing:.03em;text-shadow:0 1px 3px #000;white-space:nowrap';
    // Keep the driving hint well clear of the touch slider, Cruise/Lane row, BRAKE & GAS buttons on phones.
    if (!document.getElementById('drive-note-style')) {
      const noteStyle = document.createElement('style');
      noteStyle.id = 'drive-note-style';
      noteStyle.textContent = 'body:has(#drive-touch) .drive-note{bottom:calc(210px + env(safe-area-inset-bottom))!important}@media (max-height:520px){body:has(#drive-touch) .drive-note{bottom:auto!important;top:14px}}';
      document.head.append(noteStyle);
    }
    this.veil = document.createElement('div');
    this.veil.style.cssText = 'position:fixed;inset:0;z-index:7;background:#02030a;opacity:0;pointer-events:none;transition:opacity .5s';
    document.body.append(this.veil, this.note);
  }

  /** The model to move, whenever the page has built one. */
  drives(root: THREE.Object3D, wheels: readonly THREE.Object3D[], model: DrivableModelId): void {
    this.rig?.dispose();
    this.rig = new DrivenRig(root, wheels, model);
    if (model !== this.driver.model) this.driver.setModel(model);
    this.state = { ...this.state, model };
  }

  setAuto(on: boolean): void {
    this.auto = on;
    this.driver.laneHelp = on;
    this.driver.setCruise(false);
    if (on) {
      this.driver.setCruise(true, Math.max(9, this.opts.autoSpeed));
    }
  }

  command(c: DriveCommand): void {
    const d = this.driver;
    if (c === 'cruise') {
      this.auto = false;
      d.setCruise(d.cruise === 0);
    } else if (c === 'lane') {
      this.auto = false;
      d.laneHelp = !d.laneHelp;
    } else if (c === 'left' || c === 'right') d.indicate(c === 'left' ? -1 : 1);
    else if (d.cruise > 0) d.cruise = Math.max(20 * MPH, Math.min(90 * MPH, d.cruise + (c === 'faster' ? MPH : -MPH)));
  }

  /** The player's foot or hand ends the self-driving; the cruise and the lane help go with it. */
  private takeOver(): void {
    if (!this.auto || !this.controls.active) return;
    this.setAuto(false);
  }

  /** One frame on the interstate. */
  update(dt: number, now: number, wet: number, high: boolean): void {
    const d = this.driver;
    const wish = this.controls.update(dt, Math.abs(d.car.forward));
    this.takeOver();
    d.drive(dt, wish, wet);
    const f = d.frame;
    // The road is a chain of ten-meter pieces: look along a longer chord, or the picture would tick at each joint.
    const at = (ds: number): Vec3d => this.route.sample({ way: d.way, s: d.s + ds * d.dir, offset: 0 }).position;
    const a = at(-12);
    const b = at(12);
    this.forward.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    this.right.set(-this.forward.z, 0, this.forward.x).normalize();
    this.right.y = -Math.sin(f.bank);
    this.right.normalize();
    this.up.crossVectors(this.right, this.forward).normalize();
    const sn = Math.sin(d.pose.angle);
    const cs = Math.cos(d.pose.angle);
    const fx = this.forward.x, fy = this.forward.y, fz = this.forward.z;
    this.forward.multiplyScalar(cs).addScaledVector(this.right, sn).normalize();
    this.right.multiplyScalar(cs);
    this.right.x -= fx * sn;
    this.right.y -= fy * sn;
    this.right.z -= fz * sn;
    this.right.normalize();
    this.origin = this.route.sample(d.place).position;
    this.finish(now, high);
  }

  /** One frame on a lot: `free` says whether the vehicle may stand at a place with a heading. */
  updateLot(dt: number, now: number, wet: number, high: boolean, y: number, free: (at: Vec3d, yaw: number) => boolean): void {
    const d = this.driver;
    const p = d.plane;
    d.driveLot(dt, this.controls.update(dt, Math.abs(d.car.forward)), wet, (q) => free([q.x, y, q.z], q.heading));
    this.origin = [p.x, y, p.z];
    this.forward.set(Math.sin(p.heading), 0, Math.cos(p.heading));
    this.up.set(0, 1, 0);
    this.right.crossVectors(this.forward, this.up);
    this.finish(now, high);
  }

  enterLot(at: Vec3d, yaw: number, speed: number): void {
    const d = this.driver;
    this.setAuto(false);
    d.car.reset(speed);
    d.plane.x = at[0];
    d.plane.z = at[2];
    d.plane.heading = yaw;
    d.reversing = false;
  }

  put(place: RoadPlace, speed: number): void {
    const { auto } = this;
    this.driver.put(place, speed);
    this.setAuto(auto);
  }

  private finish(now: number, high: boolean): void {
    const d = this.driver;
    const c = d.car;
    d.write(this.state, high);
    // The model's nose is +Z and its right side -X: rolling to the right is + about Z, nose up is - about X.
    this.body.setFromEuler(this.euler.set(-c.pitch, 0, c.roll));
    this.rig?.update(c.steer, c.spin, c.hitch);
    this.controls.shake(now, d.rumble, d.rough);
    for (const e of d.events) {
      if (e.kind === 'bump') this.controls.haptics.pulse(0.3 + e.strength * 0.5, 120);
      if (e.kind === 'crash') this.controls.haptics.pulse(1, 400);
      this.onEvent?.(e);
    }
    d.events.length = 0;
    this.veil.style.opacity = d.phase === 'crashed' && Math.abs(c.forward) < 1.5 ? '1' : '0';
    const blink = (now % 720) < 360;
    const text = [
      (d.signal < 0 || d.hazard) && blink ? '◀' : '',
      c.gear < 0 ? 'R' : `D${c.gear}`,
      this.auto ? 'driving itself: take the wheel any time' : d.cruise > 0 ? `CRUISE ${Math.round(d.cruise / MPH)}` : '',
      !this.auto && d.laneHelp ? 'LANE HELP' : '',
      (d.signal > 0 || d.hazard) && blink ? '▶' : '',
    ].filter(Boolean).join('   ');
    if (text !== this.shown) this.note.textContent = this.shown = text;
  }

  dispose(): void {
    this.controls.dispose();
    this.rig?.dispose();
    this.note.remove();
    this.veil.remove();
  }
}
