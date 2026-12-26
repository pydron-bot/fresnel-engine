/**
 * Getting into Curbside's boats and out of them, as it is seen (`BoatBoarding`): from a pier up over the side, out of
 * the water over the rail, down onto the pier again or off the edge. The game has the player aboard, or ashore, from the
 * first moment; this only moves the body there, with every hand and foot on the boat or the pier as they are that frame.
 * So nothing that goes wrong on the way (an arrest, an explosion, a save) has to know about it. In between it lays
 * whoever swims on their front (`Afoot`).
 */
import * as THREE from 'three';
import {
  dropIntoWater, haulOut, HumanoidFrame, HumanoidHandover, HumanoidMove, HumanoidPuppet, HumanoidStance, HumanoidSwimmer, stepOver, stepUp, type HumanoidBone, type HumanoidPoint,
} from '../../src/kits/characters/index';
import { deckAt, boatModel } from './boatModels';
import type { Boat } from './boats';
import { airTime, Overboard } from './overboard';

export interface BoardingBody {
  /** A copy of the player's skeleton at rest, for this alone. */
  rig: THREE.Object3D;
  clips: readonly THREE.AnimationClip[];
}
/** What is around the boat. */
export interface BoardingShore {
  dry(x: number, z: number): boolean;
  ground(x: number, z: number): number;
  water(x: number, z: number): number;
  /** How far over the water whoever is at (x, z) is drawn, m, on a map in relief (`HarbourInput.raised`). */
  raised?(x: number, z: number): number;
}
/** The player off the boats: where they are, how fast they go, m/s, and how the clips have them. */
export interface Afoot { x: number; z: number; yaw: number; speed: number; swims: boolean; model: THREE.Object3D }

/** From their feet onto their front in the water, and back, s. */
const LAY = 0.45;
/** Somebody in a hurry, who still takes their time over a high side. */
const TEMPO = 1.35;
const tempo = (height: number): number => TEMPO * Math.min(1, 0.75 / Math.max(0.1, height));
const NO_GRIPS = { L: [0, 0, 0], R: [0, 0, 0] } as const;
/** What one just steps over to, up or down, m. */
const STEP = 0.2;
/** How far out from the hull a pier may begin, m. */
const GAP = 1.1;
const UP = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), Q = new THREE.Quaternion(), R = new THREE.Quaternion(), M = new THREE.Matrix4();

/** The pose a clip begins with, standing at the origin and facing +Z. */
function clipStance(body: BoardingBody, puppet: HumanoidPuppet, name: string): HumanoidStance {
  const out = new HumanoidStance(), clip = body.clips.find((c) => c.name.toLowerCase() === name), { rig } = body;
  rig.position.set(0, 0, 0);
  rig.quaternion.identity();
  const mixer = new THREE.AnimationMixer(rig);
  if (clip) mixer.clipAction(clip).play();
  mixer.update(0);
  read(rig, puppet, out);
  mixer.stopAllAction();
  return out;
}
/** What a body with these bones is doing now. */
function read(root: THREE.Object3D, puppet: HumanoidPuppet, out: HumanoidStance): void {
  root.updateWorldMatrix(true, true);
  puppet.read((name: HumanoidBone, m: THREE.Matrix4) => void m.copy((root.name === name ? root : root.getObjectByName(name)!).matrixWorld), out);
}

export class BoatBoarding {
  readonly puppet: HumanoidPuppet;
  private readonly rides: HumanoidStance;
  private readonly stands: HumanoidStance;
  private readonly stance = new HumanoidStance();
  private readonly last = new HumanoidStance();
  private readonly handover = new HumanoidHandover();
  private readonly frames = {
    boat: new HumanoidFrame(), rail: new HumanoidFrame(), out: new HumanoidFrame(), edge: new HumanoidFrame(), water: new HumanoidFrame(), sea: new HumanoidFrame(),
    pier: new HumanoidFrame(), quay: new HumanoidFrame(), seat: new HumanoidFrame(), world: new HumanoidFrame().set(new THREE.Vector3(), new THREE.Quaternion()),
  };
  private readonly overboard: Overboard;
  private readonly swimmer: HumanoidSwimmer;
  /** 0 on their feet … 1 swimming. */
  private wet = 0;
  private falling: { x: number; z: number } | null = null;
  private readonly still = new HumanoidFrame().set(new THREE.Vector3(), new THREE.Quaternion());
  private readonly at = new HumanoidFrame();
  /** What they were on, or in, when they set off. */
  private from = this.still;
  private now: { boat: Boat; aboard: boolean; move: HumanoidMove; t: number; clear: number; end: number; blend: number; wet: number; side: 1 | -1; dry: boolean; to: { x: number; y: number; z: number; yaw: number }; pier: { x: number; z: number } } | null = null;

  /** `hip`: how far over the seat's floor the hips of the `Ride` clip are. */
  constructor(body: BoardingBody, private readonly shore: BoardingShore, private readonly hip: number, private readonly splash: (x: number, z: number) => void = () => {}) {
    this.puppet = new HumanoidPuppet(body.rig);
    this.overboard = new Overboard(this.puppet);
    this.swimmer = new HumanoidSwimmer(this.puppet);
    this.rides = clipStance(body, this.puppet, 'ride');
    this.stands = clipStance(body, this.puppet, 'idle');
  }

  get busy(): boolean { return this.now !== null || this.falling !== null; }
  /** Still holding on to something that doesn't come along: the helm waits. */
  get outside(): boolean { return !!this.now && this.now.aboard && this.now.t < this.now.clear; }
  /** Over the side, with a foot on the pier: from here on they can walk off. */
  get ashore(): boolean { return !!this.now && !this.now.aboard && this.now.dry && this.now.t >= this.now.end - 0.2; }
  stop(): void { this.now = this.falling = null; }

  /** Thrown off by a blow, at this speed (m/s). Returns where in the water they come up. */
  throw(model: THREE.Object3D, vx: number, vy: number, vz: number): { x: number; z: number } {
    this.stop();
    read(model, this.puppet, this.stance);
    const { hips } = this.stance, t = airTime(hips.y - this.water(hips.x, hips.z), vy) + 0.3;
    this.overboard.throw(this.stance, vx, vy, vz);
    return (this.falling = { x: hips.x + vx * t, z: hips.z + vz * t });
  }

  /** From where `model` stands or swims into `boat`. */
  board(boat: Boat, model: THREE.Object3D): void {
    read(model, this.puppet, this.stance);
    const { hips } = this.stance, { gate, inside, side: rim } = boatModel(boat.kind), k = this.puppet.scale, jet = boat.kind === 'jetski';
    this.world(boat);
    const side: 1 | -1 = P.copy(hips).applyMatrix4(M.copy(this.frames.boat.matrix).invert()).x >= 0 ? 1 : -1, pier = this.pier(boat, side);
    this.now = { boat, aboard: true, move: new HumanoidMove(), t: 0, clear: 0, end: 0, blend: 0, wet: Infinity, side, dry: true, to: { x: 0, y: 0, z: 0, yaw: 0 }, pier: pier ?? { x: 0, z: 0 } };
    this.place();
    const { move: m } = this.now;
    let t: number, x: number;
    if (pier && hips.y > this.shore.ground(pier.x, pier.z) + 0.5 * k) {
      // Along the pier to the gate, a foot on its edge, one on the rung, and over.
      const { rail, pier: edge } = this.frames, yaw = Math.atan2(-Math.cos(boat.hull.renderYaw) * side, Math.sin(boat.hull.renderYaw) * side), back = 0.05 + 0.42 * k;
      const y = P.setFromMatrixPosition(edge.matrix).y, sx = P.x - Math.sin(yaw) * back, sz = P.z - Math.cos(yaw) * back, far = Math.hypot(sx - hips.x, sz - hips.z);
      const high = P.setFromMatrixPosition(rail.matrix).y - y;
      const way = far > 0.35 ? Math.atan2(sx - hips.x, sz - hips.z) : yaw;
      this.standing('world', far > 0.35 ? hips.x : sx, y, far > 0.35 ? hips.z : sz, way);
      t = 0.12;
      if (far > 0.35) t = m.walk(t, 'world', [{ x: hips.x, z: hips.z, yaw: way }, { x: sx, z: sz, yaw: way }, { x: sx, z: sz, yaw }], this.puppet, { stride: 0.9 * k, beat: 0.3, lean: 9, floor: () => y });
      if (high > STEP) {
        t = stepUp(m, t, this.puppet, { on: 'pier', top: 0, radius: 0.05 }, { on: 'rail', tread: [0, -high * 0.45, -0.06] }, { tempo: tempo(high) }).end;
        x = rim.rail - 0.4 * k;
      } else {
        // Level with the pier, or below it.
        this.frames.edge.set(P.set(sx, y, sz), Q.setFromAxisAngle(UP, yaw));
        const over = stepOver(m, t, this.puppet, { on: 'rail', water: 'water', floor: 0, top: rim.top, radius: rim.radius, grips: NO_GRIPS }, 'edge', { tempo: tempo(-high * 1.5) });
        t = over.end;
        x = rim.rail - over.inside;
      }
      this.handover.start(this.stance, (this.from = this.still), 0.25);
    } else {
      // To the rung, and out of the water.
      const grip = (s: number): HumanoidPoint => (rim.top ? [0.25 * s * k, 0.1, -rim.radius - 0.02] : [0.25 * s * k, 0.01, -0.02]), far = Math.hypot(hips.x - this.frames.rail.matrix.elements[12], hips.z - this.frames.rail.matrix.elements[14]);
      const { end, inside: into } = haulOut(m, 0, this.puppet, { on: 'rail', water: 'water', floor: rim.floor, top: rim.top, radius: Math.max(0.08, rim.radius), grips: { L: grip(1), R: grip(-1) } }, { tempo: TEMPO, breath: 0 });
      // Astride a jet ski straight from their knees.
      t = jet ? 1.75 / TEMPO : end;
      x = rim.rail - into;
      this.handover.start(this.stance, (this.from = this.still), THREE.MathUtils.clamp(far / 2.5, 0.35, 0.6));
    }
    this.now.clear = t;
    if (inside.length) t = m.walk(t, 'boat', [{ x: side * x, z: gate, yaw: (-side * Math.PI) / 2 }, ...inside.map((p) => ({ ...p, yaw: 0 }))], this.puppet, { stride: 0.7 * k, beat: 0.27, lean: 8, floor: (_, z) => (rim.top ? rim.floor : deckAt(boat.kind, z).y) });
    // The rest of the way is one movement, down into the seat.
    const from = inside[inside.length - 1] ?? { x: side * x, z: gate }, { helm } = boatModel(boat.kind);
    this.now.blend = THREE.MathUtils.clamp(Math.hypot(helm.x - from.x, helm.z - from.z) / 2.4, jet ? 0.35 : 0.5, 0.8);
    this.now.end = t;
  }

  /** From the helm to where the game has put them: `to.dry` on something to stand on, else in the water. */
  leave(boat: Boat, model: THREE.Object3D, to: { x: number; y: number; z: number; yaw: number; dry: boolean }): void {
    read(model, this.puppet, this.stance);
    this.world(boat);
    P.set(to.x, 0, to.z).applyMatrix4(M.copy(this.frames.boat.matrix).invert());
    const side: 1 | -1 = P.x >= 0 ? 1 : -1, { side: rim } = boatModel(boat.kind), k = this.puppet.scale;
    this.now = { boat, aboard: false, move: new HumanoidMove(), t: 0, clear: 0, end: 0, blend: 0.4, wet: Infinity, side, dry: to.dry, to, pier: { x: 0, z: 0 } };
    this.place();
    const { move: m } = this.now;
    if (to.dry) {
      const ledge = this.pier(boat, side) ?? to;
      this.now.pier = ledge;
      this.place();
      const top = P.setFromMatrixPosition(this.frames.out.matrix).y - to.y, r = THREE.MathUtils.clamp(Math.hypot(to.x - P.x, to.z - P.z) - 0.5 * k, 0.12, 0.35);
      if (-top > STEP || rim.top) {
        // Over a tube: both feet on it, then one long step across the gap.
        const gap = Math.hypot(this.frames.quay.matrix.elements[12] - this.frames.out.matrix.elements[12], this.frames.quay.matrix.elements[14] - this.frames.out.matrix.elements[14]);
        this.standing('edge', 0, 0, 0, 0);
        this.now.end = stepUp(m, 0, this.puppet, { on: 'out', top: rim.top, radius: rim.radius }, { on: 'quay', tread: rim.top ? [0, top + rim.top, 0.12 - gap] : [0, top * 0.45, -0.06] }, { tempo: tempo(-top) }).end;
      } else this.now.end = stepOver(m, 0, this.puppet, { on: 'pier', water: 'pier', floor: 0, top, radius: r, grips: NO_GRIPS }, 'edge', { tempo: tempo(top) }).end;
    } else {
      const drop = dropIntoWater(m, 0, this.puppet, 'edge', 'sea', rim.floor + rim.top, { tempo: TEMPO, over: rim.outer - rim.rail + rim.radius + 0.35, floor: -rim.top });
      this.now.end = drop.end;
      this.now.wet = drop.wet!;
    }
    // Out of the seat and to the side.
    this.handover.start(this.stance, (this.from = this.frames.boat), THREE.MathUtils.clamp(this.stance.hips.distanceTo(P.setFromMatrixPosition(this.frames.edge.matrix)) / 3, 0.5, 0.85));
    this.now.clear = this.now.end;
  }

  /** One drawn frame. The rig to show the body as, or null when it is done and the clips have it again. */
  update(dt: number, afoot: Afoot | null = null): THREE.Object3D | null {
    if (this.falling) return this.fall(dt, this.falling, afoot);
    const n = this.now;
    if (!n) return this.swim(dt, afoot);
    if (!n.boat.alive || (n.t += dt) >= n.end + n.blend) {
      this.now = null;
      this.wet = +(!n.aboard && !n.dry);
      return this.swim(dt, afoot);
    }
    this.place();
    n.move.sample(Math.min(n.t, n.end), this.frames, this.puppet, this.stance);
    this.handover.apply(dt, this.from, this.stance);
    if (n.t > n.end) {
      // Into the seat, or into their own stride.
      if (n.aboard) this.last.carry(this.rides, this.still, this.frames.seat);
      else if (!n.dry) this.float(dt, n.to.x, n.to.z, n.to.yaw, 0, this.last);
      else this.last.carry(this.stands, this.still, this.at.set(P.set(n.to.x, n.to.y, n.to.z), Q.setFromAxisAngle(UP, n.to.yaw)));
      this.stance.mix(this.stance, this.last, THREE.MathUtils.smootherstep(n.t, n.end, n.end + n.blend));
    }
    this.puppet.pose(this.stance, dt);
    if (n.t >= n.wet) {
      n.wet = Infinity;
      this.splash(this.stance.hips.x, this.stance.hips.z);
    }
    return this.puppet.rig;
  }

  private float(dt: number, x: number, z: number, yaw: number, speed: number, out: HumanoidStance): void {
    this.swimmer.pose(dt, x, z, this.water(x, z), yaw, speed, 0, out);
  }
  /** On their front while they get on, upright and treading water when they don't. */
  private swim(dt: number, afoot: Afoot | null): THREE.Object3D | null {
    if (!afoot) this.wet = 0;
    if (!afoot || (this.wet = THREE.MathUtils.clamp(this.wet + (afoot.swims ? dt : -dt) / LAY, 0, 1)) <= 0) return null;
    this.float(dt, afoot.x, afoot.z, afoot.yaw, afoot.speed, this.stance);
    if (this.wet < 1) {
      read(afoot.model, this.puppet, this.last);
      this.stance.mix(this.last, this.stance, THREE.MathUtils.smootherstep(this.wet, 0, 1));
    }
    this.puppet.pose(this.stance, dt);
    return this.puppet.rig;
  }

  private fall(dt: number, to: { x: number; z: number }, afoot: Afoot | null): THREE.Object3D | null {
    const o = this.overboard;
    if (o.update(dt, this.water)) this.splash(o.at.x, o.at.z);
    // Up again, and on with whatever the player does.
    const k = o.wet ? THREE.MathUtils.smoothstep(o.swum, 1, 1.6) : 0;
    if (k >= 1) {
      this.falling = null;
      this.wet = 1;
      return this.swim(dt, afoot);
    }
    this.stance.copy(o.stance);
    if (k > 0) {
      this.float(dt, to.x, to.z, o.yaw, 0, this.last);
      this.stance.mix(this.stance, this.last, k);
    }
    this.puppet.pose(this.stance, dt);
    return this.puppet.rig;
  }

  /** The nearest thing to stand on beside the gate, or null. */
  private pier(boat: Boat, side: 1 | -1): { x: number; z: number } | null {
    const { gate, side: { outer: half } } = boatModel(boat.kind);
    for (let out = 0; out <= GAP; out += 0.1) {
      P.set(side * (half + out), 0, gate).applyMatrix4(this.frames.boat.matrix);
      if (this.shore.dry(P.x, P.z)) return { x: P.x, z: P.z };
    }
    return null;
  }
  /** The boat and the water as they lie under a body that is drawn as high as the land there has it. */
  private readonly water = (x: number, z: number): number => this.shore.water(x, z) - (this.shore.raised?.(x, z) ?? 0);
  private world(boat: Boat): void {
    const { hull, kind } = boat, { helm } = boatModel(kind);
    const { x, y, z } = hull.renderPosition;
    this.frames.boat.set(P.set(x, y - (this.shore.raised?.(x, z) ?? 0), z), hull.renderQuaternion);
    this.frames.seat.set(P.set(helm.x, helm.y - this.hip, helm.z).applyMatrix4(this.frames.boat.matrix), hull.renderQuaternion);
  }
  /** Every frame where it is now. */
  private place(): void {
    const n = this.now!, { hull, kind } = n.boat, { gate, side: rim } = boatModel(kind), f = this.frames;
    this.world(n.boat);
    // Heading across the boat: inboard and out over the side, tilting with it; and the same on the level.
    const across = Q.setFromAxisAngle(UP, (-n.side * Math.PI) / 2), edge = P.set(n.side * rim.rail, rim.floor, gate).applyMatrix4(f.boat.matrix);
    f.rail.set(edge, R.copy(hull.renderQuaternion).multiply(across));
    const x = edge.x, y = edge.y, z = edge.z, level = hull.renderYaw - (n.side * Math.PI) / 2, h = this.water(x, z);
    f.water.set(P.set(x, h, z), Q.setFromAxisAngle(UP, level));
    if (n.aboard) {
      f.pier.set(P.set(n.pier.x, this.shore.ground(n.pier.x, n.pier.z), n.pier.z), Q);
      return;
    }
    across.setFromAxisAngle(UP, (n.side * Math.PI) / 2);
    f.out.set(P.set(x, y, z), R.copy(hull.renderQuaternion).multiply(across));
    // At the foot of a rail for the pier; over the side, its top is the edge.
    f.edge.set(P.set(n.side * (rim.rail - rim.radius - 0.35), rim.floor + (n.dry ? 0 : rim.top), gate).applyMatrix4(f.boat.matrix), R);
    Q.setFromAxisAngle(UP, level + Math.PI);
    f.pier.set(P.set(x, n.to.y, z), Q);
    f.quay.set(P.set(n.pier.x, n.to.y, n.pier.z), Q);
    f.sea.set(P.setFromMatrixPosition(f.edge.matrix).setY(h), Q);
  }
  /** On their feet somewhere: where a passage begins. */
  private standing(on: string, x: number, y: number, z: number, yaw: number): void {
    const m = this.now!.move, k = this.puppet.scale, s = Math.sin(yaw), c = Math.cos(yaw);
    m.body(0, on, [x, y + this.puppet.hipHeight * 0.95, z], [3, THREE.MathUtils.radToDeg(yaw), 0]).back(0, [3, 0, 0]);
    for (const [side, q] of [['L', 1], ['R', -1]] as const) {
      m.foot(side, 0, on, [x + q * 0.1 * k * c, y, z - q * 0.1 * k * s], { toe: [s, 0, c], hold: 1 });
      m.hand(side, 0, 'chest', [0.3 * q, -0.3, 0.1]);
    }
  }
}
