/** What hangs and pulls on the quay, without its pictures, so that a test plays the same thing. */
import { Euler, Quaternion, Vector3 } from 'three';
import { createPhysicsWorld, RopeSim, TowRope, type PhysicsWorld } from 'fresnel-engine/experimental';
import { BOLLARDS, CLEATS, CRATE, DAVIT, POLES, POLE_Z, POST_TOP, POST_Z, POSTS, QUAY, TRACTOR } from './places';

export const TOW_LENGTH = 3.4;
const LANE = -7.4;
/** Where the tractor stops by itself, x in m. */
const END = 17;

export class Harbour {
  readonly ropes = new RopeSim({ capacity: 32, ground: (_x, z) => (z < 0 ? QUAY : -3), water: () => 0 });
  readonly physics: PhysicsWorld = createPhysicsWorld();
  readonly boat = { position: new Vector3(-3, 0, 2.5), quaternion: new Quaternion() };
  readonly mooring: number[] = [];
  readonly power: number[] = [];
  readonly lights: number[] = [];
  readonly hook: number;
  readonly tractor: number;
  readonly crate: number;
  tow: TowRope;
  towLine: number;
  driving = false;
  moored = true;
  /** m/s. */
  wind = 3;
  private time = 0;
  private drift = 0;
  private readonly turn = new Euler();
  private readonly v = new Vector3();

  constructor() {
    const { ropes, physics } = this, [bow, stern] = [CLEATS.bow, CLEATS.stern];
    this.sail(0);
    const bollard = (i: number): { x: number; y: number; z: number } => ({ x: BOLLARDS[i][0], y: QUAY + 0.24, z: BOLLARDS[i][1] + 0.18 });
    this.mooring.push(
      ropes.add({ from: bollard(2), to: { on: this.boat, at: bow }, length: 3.6 }),
      ropes.add({ from: bollard(0), to: { on: this.boat, at: stern }, length: 3.9 }),
      ropes.add({ from: bollard(1), to: { on: this.boat, at: bow }, length: 5.4 }),
    );
    for (let i = 0; i + 1 < POLES.length; i++) for (const k of [-1, 0, 1]) this.power.push(ropes.add({ kind: 'power', from: { x: POLES[i], y: QUAY + 7.97, z: POLE_Z + k }, to: { x: POLES[i + 1], y: QUAY + 7.97, z: POLE_Z + k }, length: 26.35 + 0.04 * (k + i) }));
    const post = (i: number): { x: number; y: number; z: number } => ({ x: POSTS[i], y: POST_TOP + 0.08, z: POST_Z });
    for (let i = 0; i + 1 < POSTS.length; i++) this.lights.push(ropes.add({ kind: 'lights', from: post(i), to: post(i + 1), length: (POSTS[i + 1] - POSTS[i]) * 1.045 }));
    this.lights.push(ropes.add({ kind: 'lights', from: post(1), to: { on: this.boat, at: CLEATS.mast }, length: 8.2 }));
    this.hook = ropes.add({ from: DAVIT, to: null, length: 2.6, load: 6, radius: 0.012 });
    physics.addBody({ kind: 'static', shape: { kind: 'box', size: [120, 2, 40] }, position: [0, QUAY - 1, -20], friction: 0.7 });
    this.tractor = physics.addBody({ shape: { kind: 'box', size: TRACTOR.size }, position: [-9, QUAY + 0.45, LANE], mass: 1600, friction: 0 });
    this.crate = physics.addBody({ shape: { kind: 'box', size: CRATE.size }, position: [-13, QUAY + 0.55, LANE], mass: 420, friction: 0.5 });
    [this.tow, this.towLine] = this.hitch();
  }

  private hitch(): [TowRope, number] {
    const tow = new TowRope(this.physics, { a: this.tractor, atA: TRACTOR.hitch, b: this.crate, atB: CRATE.ring, length: TOW_LENGTH });
    return [tow, this.ropes.add({ kind: 'tow', from: tow.from, to: tow.to, length: TOW_LENGTH })];
  }

  /** The tractor drives off; or stops. At the end of the quay it begins again. */
  drive(on = !this.driving): void {
    if (on && this.physics.position(this.tractor, this.v).x > END - 0.5) this.reset();
    this.driving = on;
  }

  /** Back to where they stood, with the line in a heap between them. */
  reset(): void {
    this.driving = false;
    for (const [body, x, y] of [[this.tractor, -9, 0.45], [this.crate, -13, 0.55]] as const) {
      this.physics.teleport(body, [x, QUAY + y, LANE], [0, 0, 0, 1]);
      this.physics.setVelocity(body, [0, 0, 0]);
      this.physics.setSpin(body, [0, 0, 0]);
    }
    this.tow.follow();
    this.ropes.rehang(this.towLine);
  }

  /** The stern line goes overboard, and is made fast again. */
  castOff(on = this.moored): void {
    this.moored = !on;
    this.ropes.tie(this.mooring[1], 'to', on ? null : { on: this.boat, at: CLEATS.stern });
    if (!on) this.ropes.rehang(this.mooring[1]);
  }

  /** The boat lies in a swell that grows with the wind; without its stern line it swings out. */
  private sail(dt: number): void {
    this.time += dt;
    const t = this.time, s = Math.min(1, this.wind / 14) * 0.9 + 0.06;
    this.drift += ((this.moored ? 0 : 0.34) - this.drift) * (1 - Math.exp(-dt * 0.35));
    this.boat.position.set(-3 + 0.16 * s * Math.sin(t * 0.43), 0.02 + 0.13 * s * Math.sin(t * 1.27), 2.5 + 0.2 * s * Math.sin(t * 0.61 + 1) + this.drift * 2.2);
    this.boat.quaternion.setFromEuler(this.turn.set(0.075 * s * Math.sin(t * 1.53 + 0.4), this.drift, 0.032 * s * Math.sin(t * 1.1)));
  }

  update(dt: number): void {
    this.sail(dt);
    if (this.driving) {
      this.physics.velocity(this.tractor, this.v);
      this.physics.applyImpulse(this.tractor, [Math.max(-9000, Math.min(9000, (2.4 - this.v.x) * 6000)) * dt, 0, 0]);
      if (this.physics.position(this.tractor, this.v).x > END) this.driving = false;
    } else {
      this.physics.velocity(this.tractor, this.v);
      if (Math.abs(this.v.x) > 0.01) this.physics.applyImpulse(this.tractor, [-this.v.x * 1600 * Math.min(1, dt * 4), 0, 0]);
    }
    this.physics.step(dt);
    this.tow.follow();
    this.ropes.setWind(this.wind * 0.8, this.wind * -0.6);
    this.ropes.update(dt);
  }
}
