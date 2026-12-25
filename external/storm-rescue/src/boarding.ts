/**
 * How people come aboard and go ashore: who swims for which side, who climbs while the others hang on, where they sit
 * and how they climb the steps at the jetty. No graphics: it moves {@link HumanoidPuppet}s, so a test can watch every
 * hand and foot in any sea. The story decides when; nothing here ever holds it up.
 */
import * as THREE from 'three';
import {
  dropIntoWater, hangOnLine, haulOut, HumanoidFrame, HumanoidHandover, HumanoidMove, HumanoidSitter, HumanoidStance, HumanoidSwimmer, moveAlongLine, sitDown, standUp, stepOver, stepUp,
  type ClimbRail, type HumanoidBone, type HumanoidPuppet, type HumanoidPoint, type HumanoidWalkPoint,
} from 'fresnel-engine/characters';
import { BENCH, DECK, GATE, HANDRAIL, lineAt, SEATS, STATIONS, TUBE } from './deck';
import type { Berth } from './handling';
import { JETTY, LANDINGS } from './layout';
import type { PersonId } from './people';

export type Doing = 'gone' | 'stand' | 'go' | 'astride' | 'move' | 'swim' | 'hang' | 'seated' | 'off';
type Side = 1 | -1;

/** How each of them goes about it. */
interface Manner {
  tempo: number;
  lead: 'L' | 'R';
  /** On hands and knees until they have their breath, s. */
  breath: number;
  careful?: boolean;
}
const MANNER: Record<PersonId, Manner> = {
  ida: { tempo: 1.04, lead: 'L', breath: 0.15 },
  liv: { tempo: 1.0, lead: 'R', breath: 0.1 },
  nils: { tempo: 0.98, lead: 'L', breath: 0.05 },
  jonas: { tempo: 0.96, lead: 'R', breath: 0.25 },
  pia: { tempo: 0.98, lead: 'L', breath: 0.3 },
  emeka: { tempo: 1.03, lead: 'R', breath: 0.2 },
  tor: { tempo: 1.16, lead: 'L', breath: 0 },
  edda: { tempo: 0.8, lead: 'R', breath: 0.45, careful: true },
};

/** What the sea and the ground are to somebody in them. */
export interface Shore {
  surface(x: number, z: number): number;
  footing(x: number, z: number): number;
  /** A hand, a body or a pair of legs in the water; `k` 1 is somebody jumping in. */
  splash(x: number, y: number, z: number, k: number): void;
  /** Water running off somebody. */
  drip(x: number, y: number, z: number): void;
}

/** An edge people can leave by, over water. */
export interface Edge {
  /** Middle of the edge; +Z out over the water, +X along it. */
  frame: HumanoidFrame;
  /** How far either way it can be used. */
  half: number;
  /** What they stand on behind it, against its top: 0 for a platform, negative behind a bulwark. */
  floor: number;
  /** Its height at a place, in the world. */
  ground(x: number, z: number): number;
}

export interface Body {
  puppet: HumanoidPuppet;
  /** The world matrix of a bone as the baked clips have it. */
  bone(name: HumanoidBone, out: THREE.Matrix4): void;
}

export class Passenger {
  doing: Doing = 'gone';
  readonly stance = new HumanoidStance();
  /** On their feet, posed by the baked clips: here, facing there, at this pace. */
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  speed = 0;
  /** Where they wait. */
  readonly home = new THREE.Vector3();
  seat = -1;
  /** The story has them aboard. */
  boarded = false;
  side: Side = 1;
  station = -1;
  /** 0 … 1: wet through, and dripping. */
  wet = 0;
  move: HumanoidMove | null = null;
  t = 0;
  /** When, in `move`, the way in is clear again, the weight comes on the side and goes off it. */
  clear = Infinity;
  on = Infinity;
  off = Infinity;
  then: (() => void) | null = null;
  readonly marks: { t: number; do: () => void }[] = [];
  /** Their turn to go ashore, or −1; and how long they take to get to the tube. */
  wait = -1;
  walk = Infinity;
  edges: readonly Edge[] = [];
  float: HumanoidFrame | null = null;
  readonly frames: Record<string, HumanoidFrame>;
  readonly own = { edge: new HumanoidFrame(), sea: new HumanoidFrame(), ledge: new HumanoidFrame() };
  readonly swimmer: HumanoidSwimmer;
  readonly sitter: HumanoidSitter;
  readonly handover = new HumanoidHandover();
  /** What carries them through a hand-over. */
  carrier: HumanoidFrame;
  readonly velocity = new THREE.Vector3();
  dripping = 0;
  /** How fast they are turning, rad/s; and how fast the ground takes them down, m/s. */
  spin = 0;
  sink = 0;
  /** The surface as a floating body follows it: a breaking crest goes over them. */
  level = NaN;
  /** Where they come down in the water (x, z) and when in the move (y), while they do: `own.sea` rises and falls with it. */
  dive: THREE.Vector3 | null = null;

  constructor(readonly id: PersonId, readonly body: Body, readonly manner: Manner, shared: Record<string, HumanoidFrame>, still: HumanoidFrame) {
    this.frames = { ...shared, ...this.own };
    const seed = (id.charCodeAt(0) * 7 + id.charCodeAt(1) * 13) / 97;
    this.swimmer = new HumanoidSwimmer(body.puppet, seed);
    this.sitter = new HumanoidSitter(body.puppet, seed % 1);
    this.carrier = still;
  }
  get size(): number {
    return this.body.puppet.scale;
  }
  /** What carries them: the boat, or the world. */
  get carrierName(): 'boat' | 'world' {
    return this.doing === 'seated' || this.carrier === this.frames.boat ? 'boat' : 'world';
  }
  /** Posed here rather than by the clips. */
  get posed(): boolean {
    return this.doing !== 'gone' && this.doing !== 'stand' && this.doing !== 'go' && this.doing !== 'off';
  }
}

/** What the story wants of somebody this frame. */
export interface Call {
  /** The hold's middle, or where they float. */
  x: number;
  z: number;
  /** Come now. */
  come: boolean;
  /** Seconds until the story has them aboard, if the boat stays. */
  left: number;
  wave: boolean;
}

const V = new THREE.Vector3(), W = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), L2 = new THREE.Vector2(), D = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const turnTo = (a: number, b: number): number => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const smooth = THREE.MathUtils.smoothstep;
const HALF_PI = Math.PI / 2;
/** How the surface carries a body: it lags, and what comes faster than this goes over their heads. */
const follow = (was: number, now: number, rate: number, dt: number): number => (Number.isNaN(was) ? now : was + THREE.MathUtils.clamp((now - was) * (1 - Math.exp(-dt * rate)), -4 * dt, 4 * dt));
/** Everybody's outstretched hands and feet, past the tube. */
const BESIDE = TUBE.x + TUBE.radius;

export class Boarding {
  readonly people = new Map<PersonId, Passenger>();
  /** Weight on the boat's sides, −1 … 1. */
  load = 0;
  /** Lying at the steps: people may leave. */
  berthed = false;
  private readonly boat = new THREE.Matrix4();
  private readonly boatTurn = new THREE.Quaternion();
  private readonly toBoat = new THREE.Matrix4();
  private readonly boatVelocity = new THREE.Vector3();
  private readonly boatWas = new THREE.Vector3();
  /** Her way over the water, m/s. */
  private get way(): number {
    return Math.hypot(this.boatVelocity.x, this.boatVelocity.z);
  }
  private seen = false;
  /** The water beside her, as the climbers feel it. */
  private readonly level = { 1: 0, [-1]: 0 } as Record<Side, number>;
  private readonly still = new HumanoidFrame().set(new THREE.Vector3(), new THREE.Quaternion());
  private readonly shared: Record<string, HumanoidFrame> = {};
  private readonly locals: { frame: HumanoidFrame; at: THREE.Vector3; turn: THREE.Quaternion }[] = [];
  private landing: (typeof LANDINGS)[number] | null = null;

  constructor(private readonly shore: Shore) {
    const add = (name: string, x: number, y: number, z: number, yaw: number): void => {
      const frame = (this.shared[name] = new HumanoidFrame());
      this.locals.push({ frame, at: new THREE.Vector3(x, y, z), turn: new THREE.Quaternion().setFromAxisAngle(UP, yaw) });
    };
    add('boat', 0, DECK, 0, 0);
    for (const s of [1, -1] as const) {
      add(`rail${s}`, s * TUBE.x, DECK, GATE, -s * HALF_PI);
      add(`out${s}`, s * TUBE.x, DECK, GATE, s * HALF_PI);
      this.shared[`water${s}`] = new HumanoidFrame();
    }
    SEATS.forEach((seat, i) => add(`seat${i}`, seat.x, seat.y, seat.z, seat.yaw));
  }

  person(id: PersonId, body: () => Body): Passenger {
    let p = this.people.get(id);
    if (!p) this.people.set(id, (p = new Passenger(id, body(), MANNER[id], this.shared, this.still)));
    return p;
  }

  /** Nobody is anywhere: a new game, or a checkpoint taken up again. */
  clear(): void {
    for (const p of this.people.values()) this.gone(p);
    this.seen = false;
    this.load = 0;
    this.landing = null;
    this.berthed = false;
  }
  gone(p: Passenger): void {
    this.reset(p);
    p.doing = 'gone';
  }
  private reset(p: Passenger): void {
    p.move = p.then = null;
    p.marks.length = 0;
    p.clear = p.on = p.off = Infinity;
    p.seat = p.station = -1;
    p.wait = -1;
    p.walk = Infinity;
    p.wet = p.speed = p.spin = 0;
    p.boarded = false;
    p.float = null;
    p.edges = [];
    p.velocity.set(0, 0, 0);
    p.level = NaN;
    p.dive = null;
    p.handover.stop();
  }

  // ---------------------------------------------------------------- where the story puts them
  /** On their feet at a place, with the edges they could leave by (none: a beach). */
  stand(p: Passenger, x: number, y: number, z: number, yaw: number, edges: readonly Edge[] = []): void {
    this.reset(p);
    p.doing = 'stand';
    p.x = x;
    p.y = y;
    p.z = z;
    p.yaw = yaw;
    p.home.set(x, y, z);
    p.edges = edges;
  }
  /** In the water at a place, or astride something that floats there. */
  adrift(p: Passenger, x: number, z: number, float: HumanoidFrame | null = null): void {
    this.reset(p);
    p.home.set(x, 0, z);
    p.x = x;
    p.z = z;
    p.yaw = Math.random() * 6;
    p.wet = 1;
    p.float = float;
    p.doing = float ? 'astride' : 'swim';
    if (!float) return;
    p.frames.float = float;
    onKeel((p.move = new HumanoidMove()), 0);
  }
  /** Already aboard, as a checkpoint has them. */
  seated(p: Passenger): void {
    if (p.doing === 'seated') return;
    this.reset(p);
    p.boarded = true;
    p.seat = this.freeSeat(1);
    p.sitter.settle();
    p.doing = 'seated';
  }

  /** The first in go furthest back, so nobody has to climb over a neighbour. */
  private freeSeat(side: Side): number {
    const order = side > 0 ? [2, 3, 0, 1] : [3, 2, 1, 0];
    const taken = new Set([...this.people.values()].filter((p) => p.seat >= 0 && p.doing !== 'gone' && p.doing !== 'off').map((p) => p.seat));
    return order.find((s) => !taken.has(s)) ?? order[0];
  }

  /** The story has them aboard: they climb as soon as the way in is free. */
  board(id: PersonId): void {
    const p = this.people.get(id);
    if (p) p.boarded = true;
  }

  /** Everyone goes ashore, one after another, once the boat lies at the steps. */
  leave(ids: readonly PersonId[]): void {
    const seated = ids.map((id) => this.people.get(id)).filter((p): p is Passenger => !!p && p.doing !== 'gone');
    seated.sort((a, b) => (a.seat >> 1) - (b.seat >> 1));
    seated.forEach((p, i) => (p.wait = i));
  }
  /** Still aboard and on their way off. */
  get leaving(): number {
    let n = 0;
    for (const p of this.people.values()) if (p.wait >= 0 && p.posed) n++;
    return n;
  }
  /** Taken aboard by the story but not over the side yet: the boat shouldn't run from under them. */
  get outside(): number {
    let n = 0;
    for (const p of this.people.values()) if (p.boarded && p.posed && p.doing !== 'seated' && !(p.t > p.off)) n++;
    return n;
  }

  /** The most throttle she may have for them. `flee`: a sea is about to break, and a hand on the line will have to do. */
  throttle(flee: boolean): number {
    if (!this.outside) return 1;
    if (!flee) return SLOW;
    for (const p of this.people.values()) if (p.boarded && (p.doing === 'swim' || p.doing === 'astride')) return SLOW;
    return 1;
  }

  // ---------------------------------------------------------------- the way to the steps
  /** The steps the boat makes for, and where her middle and her heading go to lie there. */
  berth(boat: { x: number; z: number; yaw: number }): Berth {
    if (!this.landing) {
      const side = boat.x < JETTY.x ? -1 : 1;
      let best = Infinity;
      for (const l of LANDINGS) {
        const d = Math.abs(l.z - boat.z) + (l.side === side ? 0 : 60);
        if (d < best) {
          best = d;
          this.landing = l;
        }
      }
    }
    const l = this.landing!, b = this.lie;
    b.yaw = Math.abs(turnTo(boat.yaw, 0)) < HALF_PI ? 0 : Math.PI;
    b.x = l.x + l.side * ABEAM;
    b.z = l.z - GATE * Math.cos(b.yaw);
    b.out = l.side;
    return b;
  }
  private readonly lie: Berth = { x: 0, z: 0, yaw: 0, out: 1 };
  /** She doesn't lie at the steps any more. The next time she makes for whichever are nearest then. */
  castOff(): void {
    this.berthed = false;
    if (!this.leaving) this.landing = null;
  }

  // ---------------------------------------------------------------- every frame
  /** `root` is the boat as drawn. `calls` has an entry for everybody still waiting. */
  update(dt: number, root: THREE.Matrix4, calls: ReadonlyMap<PersonId, Call>): void {
    // Paused: everybody stays exactly as drawn.
    if (dt <= 0) return;
    this.frames(dt, root);
    this.load = 0;
    for (const p of this.people.values()) {
      if (p.doing === 'gone' || p.doing === 'off') continue;
      // Time went by with nobody looking (the automated session), or she was put somewhere else.
      const far = Math.hypot(p.x - this.boatWas.x, p.z - this.boatWas.z);
      if (p.wait >= 0 && this.landing && Math.hypot(this.landing.x - this.boatWas.x, this.landing.z - this.boatWas.z) > 30) {
        this.gone(p);
        continue;
      }
      if (p.boarded && p.doing !== 'seated' && p.wait < 0 && far > 24) this.seated(p);
      this.one(p, dt, calls.get(p.id));
      if (p.posed) {
        p.handover.apply(dt, p.carrier, p.stance);
        p.body.puppet.pose(p.stance, dt);
        p.x = p.stance.hips.x;
        p.y = p.stance.hips.y - p.body.puppet.hipHeight;
        p.z = p.stance.hips.z;
        this.drip(p, dt);
      }
    }
  }

  private frames(dt: number, root: THREE.Matrix4): void {
    this.boat.copy(root);
    this.toBoat.copy(root).invert();
    root.decompose(P, this.boatTurn, V);
    const fresh = !this.seen;
    if (fresh) {
      this.boatWas.copy(P);
      this.seen = true;
    }
    const ease = 1 - Math.exp(-dt * 12);
    this.boatVelocity.lerp(V.subVectors(P, this.boatWas).multiplyScalar(1 / dt), ease);
    this.boatWas.copy(P);
    for (const l of this.locals) l.frame.set(V.copy(l.at).applyMatrix4(root), Q.multiplyQuaternions(this.boatTurn, l.turn));
    for (const s of [1, -1] as const) {
      const rail = this.shared[`rail${s}`];
      V.setFromMatrixPosition(rail.matrix);
      // The rail's heading, level, on the water beside her.
      W.set(0, 0, 1).applyQuaternion(rail.turn);
      const x = V.x - W.x * 0.6, z = V.z - W.z * 0.6;
      this.level[s] = follow(fresh ? NaN : this.level[s], this.shore.surface(x, z), 7, dt);
      this.shared[`water${s}`].set(V.set(V.x, this.level[s], V.z), Q.setFromAxisAngle(UP, Math.atan2(W.x, W.z)));
    }
  }

  private one(p: Passenger, dt: number, call: Call | undefined): void {
    switch (p.doing) {
      case 'stand':
      case 'go':
        return this.onFoot(p, dt, call);
      case 'astride':
        this.astride(p, dt, call);
        return;
      case 'swim':
        return this.swim(p, dt, call);
      case 'hang':
        return this.hanging(p, dt, call);
      case 'move':
        return this.moving(p, dt);
      case 'seated': {
        p.carrier = this.shared.boat;
        p.sitter.pose(dt, this.shared[`seat${p.seat}`], { on: '', floor: DECK - SEATS[p.seat].y, edge: BENCH }, p.stance, this.watch(p));
        if (p.wait >= 0 && this.berthed) this.goAshore(p);
      }
    }
  }

  /** What there is to see from a seat: whoever is climbing in. */
  private watch(me: Passenger): THREE.Vector3 | null {
    for (const p of this.people.values()) if (p !== me && (p.doing === 'move' || p.doing === 'hang')) return p.stance.hips;
    return null;
  }

  private begin(p: Passenger, move: HumanoidMove, blend: number, carrier: HumanoidFrame, then: () => void, drift?: THREE.Vector3): void {
    if (blend > 0) p.handover.start(p.stance, carrier, blend, drift);
    p.carrier = carrier;
    p.move = move;
    p.t = 0;
    p.then = then;
    p.marks.length = 0;
    p.clear = p.on = p.off = Infinity;
    p.doing = 'move';
  }

  private moving(p: Passenger, dt: number): void {
    const m = p.move!;
    p.t += dt;
    if (p.dive) {
      // From the moment they let go of the edge it is the water as it is then that they fall to.
      const near = smooth(p.t, p.dive.y - 0.6, p.dive.y);
      p.level += THREE.MathUtils.clamp((this.shore.surface(p.dive.x, p.dive.z) - p.level) * near * dt * 8, -3 * dt, 3 * dt);
      p.own.sea.set(V.setFromMatrixPosition(p.own.sea.matrix).setY(p.level), p.own.sea.turn);
    }
    for (let i = 0; i < p.marks.length; i++) {
      if (p.marks[i].t > p.t) continue;
      const [mark] = p.marks.splice(i--, 1);
      mark.do();
    }
    m.sample(Math.min(p.t, m.seconds), p.frames, p.body.puppet, p.stance);
    const w = smooth(p.t, p.on - 0.35, p.on + 0.1) * (1 - smooth(p.t, p.off, p.off + 0.5));
    if (p.on < Infinity) this.load += p.side * w * p.size;
    if (p.t >= m.seconds) p.then?.();
  }

  // ---------------------------------------------------------------- on their feet
  private onFoot(p: Passenger, dt: number, call: Call | undefined): void {
    const bx = this.boatWas.x, bz = this.boatWas.z;
    let tx = p.home.x, tz = p.home.z, edge: Edge | null = null, along = 0;
    const come = p.boarded || !!call?.come;
    if (come) {
      if (p.edges.length) {
        // The end of whatever edge is the shorter way round to her.
        let best = Infinity;
        for (const e of p.edges) {
          V.set(bx, 0, bz).applyMatrix4(M.copy(e.frame.matrix).invert());
          const u = THREE.MathUtils.clamp(V.x, -e.half, e.half);
          W.set(u, 0, 0).applyMatrix4(e.frame.matrix);
          const far = Math.hypot(W.x - p.x, W.z - p.z) + Math.hypot(W.x - bx, W.z - bz) + (V.z < 1 ? 30 : 0);
          if (far >= best) continue;
          best = far;
          edge = e;
          along = u;
        }
        V.set(along, 0, -STAND_BACK).applyMatrix4(edge!.frame.matrix);
        tx = V.x;
        tz = V.z;
      } else {
        tx = bx;
        tz = bz;
      }
    }
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz), depth = this.shore.surface(p.x, p.z) - this.shore.footing(p.x, p.z);
    const there = d < 0.06 || (!p.edges.length && !come && d < 0.4);
    // In a hurry, but the water takes it out of their legs.
    const pace = there ? 0 : Math.min(d * 4, (p.edges.length ? 1.7 : 3.1 - 1.7 * smooth(depth, 0.15, 0.8)) * (0.75 + 0.25 * p.size));
    p.speed += (pace - p.speed) * (1 - Math.exp(-dt * 6));
    if (!there) {
      const step = Math.min(d, p.speed * dt);
      this.past(p, D.set(dx / d, 0, dz / d));
      p.x += D.x * step;
      p.z += D.z * step;
    }
    const facing = there || d < 0.25 ? (edge ? Math.atan2(edge.frame.matrix.elements[8], edge.frame.matrix.elements[10]) : Math.atan2(bx - p.x, bz - p.z)) : Math.atan2(dx, dz);
    const off = turnTo(p.yaw, facing);
    p.yaw += off * Math.min(1, dt * 7);
    p.doing = there ? 'stand' : 'go';
    if (p.edges.length) p.y = p.edges[0].ground(p.x, p.z);
    else {
      // Down a steep place no faster than the water lets them sink.
      const was = p.y;
      p.y = Math.max(this.shore.footing(p.x, p.z), p.y - 1.8 * dt);
      p.sink = (p.y - was) / dt;
    }
    if (come && !p.edges.length && !there && Math.abs(off) < 0.4) {
      // Where the rock drops away they jump.
      const s = Math.sin(p.yaw), c = Math.cos(p.yaw), level = this.shore.surface(p.x + s * 1.2, p.z + c * 1.2);
      if (this.shore.footing(p.x + s * 0.45, p.z + c * 0.45) < p.y - 0.3 && p.y > level - 0.1 && this.shore.footing(p.x + s * 1.3, p.z + c * 1.3) < level - 0.9 * p.size) return this.leap(p);
    }
    if (edge && there && Math.abs(off) < 0.2) return this.offEdge(p, edge, along);
    if (!p.edges.length && depth > 0.88 * p.size) {
      // Out of their depth: off the bottom and swimming.
      this.read(p);
      p.wet = 1;
      D.set(Math.sin(p.yaw), 0, Math.cos(p.yaw)).multiplyScalar(p.speed);
      p.velocity.copy(D);
      D.y = p.sink;
      p.handover.start(p.stance, this.still, 0.6, D);
      p.carrier = this.still;
      this.shore.splash(p.x, 0, p.z, 0.5);
      this.toSwim(p);
    } else if (depth > 0.12 && p.speed > 0.4) this.wade(p, dt, depth);
  }

  /** Round whoever stands in the way. */
  private past(p: Passenger, way: THREE.Vector3): void {
    for (const o of this.people.values()) {
      if (o === p || (o.doing !== 'stand' && o.doing !== 'go')) continue;
      const x = o.x - p.x, z = o.z - p.z, ahead = x * way.x + z * way.z, beside = x * way.z - z * way.x, room = 0.34 * (p.size + o.size);
      if (ahead < -0.1 || ahead > 1.1 || Math.abs(beside) > room) continue;
      const aside = (beside > 0 ? -1 : 1) * (1 - Math.abs(beside) / room) * (1.3 - ahead);
      way.set(way.x + way.z * aside, 0, way.z - way.x * aside).normalize();
    }
  }

  private wade(p: Passenger, dt: number, depth: number): void {
    p.dripping -= dt * p.speed;
    if (p.dripping > 0) return;
    p.dripping = 0.9;
    p.wet = Math.max(p.wet, smooth(depth, 0, 0.8));
    this.shore.splash(p.x, this.shore.surface(p.x, p.z), p.z, 0.25);
  }

  /** Take the pose over from the clips. */
  private read(p: Passenger): void {
    p.body.puppet.read((name, out) => p.body.bone(name, out), p.stance);
  }

  /** At an edge: over to the boat if she is right there, else down into the water. */
  private offEdge(p: Passenger, e: Edge, along: number): void {
    const puppet = p.body.puppet;
    this.read(p);
    p.own.edge.set(V.set(along, 0, -STAND_BACK).applyMatrix4(e.frame.matrix), e.frame.turn);
    // Is the way in within a step, and holding still?
    if (e.floor === 0) {
      for (const s of [1, -1] as const) {
        V.setFromMatrixPosition(this.shared[`rail${s}`].matrix);
        W.copy(V).applyMatrix4(M.copy(e.frame.matrix).invert());
        if (Math.abs(W.x) > e.half || Math.abs(W.x - along) > 0.25 || W.z < 0.1 || W.z > 0.75 || W.y > 0.2 || W.y < -1.6 || this.way > 0.9) continue;
        if (this.gateBusy(s)) return;
        p.side = s;
        p.seat = this.freeSeat(s);
        const m = new HumanoidMove(), over = stepOver(m, 0, puppet, this.rail(p, s), 'edge', p.manner);
        this.toSeat(m, over.end, p, s, over.inside);
        this.begin(p, m, 0.35, this.still, () => this.sit(p));
        p.on = 0.6 / p.manner.tempo;
        p.off = p.clear = over.end;
        return;
      }
    }
    V.set(along, 0, 1).applyMatrix4(e.frame.matrix);
    this.drop(p, V.x, V.z, { tempo: p.manner.tempo, careful: p.manner.careful || e.floor < 0, over: STAND_BACK, floor: e.floor });
  }
  /** Off the rocks at a run. */
  private leap(p: Passenger): void {
    this.read(p);
    p.own.edge.set(V.set(p.x, p.y, p.z), Q.setFromAxisAngle(UP, p.yaw));
    p.velocity.set(Math.sin(p.yaw), 0, Math.cos(p.yaw)).multiplyScalar(p.speed);
    this.drop(p, p.x + Math.sin(p.yaw) * 1.2, p.z + Math.cos(p.yaw) * 1.2, { tempo: 1.15, over: 0.3 }, p.velocity);
  }
  /** From `own.edge` into the water about (x, z). */
  private drop(p: Passenger, x: number, z: number, how: Parameters<typeof dropIntoWater>[6], drift?: THREE.Vector3): void {
    const m = new HumanoidMove(), top = W.setFromMatrixPosition(p.own.edge.matrix), height = Math.max(0.2, top.y - this.water(p, top.x, top.z, p.own.edge.turn, x, z));
    const into = dropIntoWater(m, 0, p.body.puppet, 'edge', 'sea', height, how);
    this.begin(p, m, 0.35, this.still, () => {
      p.velocity.set(0, 0, 0);
      p.handover.start(p.stance, this.still, 0.6);
      this.toSwim(p);
    }, drift);
    p.dive!.y = into.wet!;
    p.marks.push({ t: into.wet!, do: () => {
      p.wet = 1;
      this.shore.splash(p.stance.hips.x, this.shore.surface(p.stance.hips.x, p.stance.hips.z), p.stance.hips.z, 1);
    } });
  }

  // ---------------------------------------------------------------- in the water
  /** Ida on her upturned dinghy: astride the keel, a hand on the centreboard, waving with the other. */
  private astride(p: Passenger, dt: number, call: Call | undefined): void {
    const f = p.float!, k = p.size;
    p.carrier = f;
    p.move!.sample(0, p.frames, p.body.puppet, p.stance);
    p.t += dt;
    V.copy(this.boatWas).setY(1.5);
    p.stance.look.copy(V);
    p.stance.looking = 1;
    const wave = call?.wave && !call.come ? 1 : 0;
    p.dripping += (wave - p.dripping) * (1 - Math.exp(-dt * 3));
    // Her right arm up over her head.
    const arm = p.stance.armR, w = smooth(p.dripping, 0, 1);
    V.set(-0.24 + 0.15 * Math.sin(p.t * 7), 1.02, 0.12).multiplyScalar(k).applyQuaternion(f.turn).add(p.stance.hips);
    arm.at.lerp(V, w);
    arm.hold *= 1 - w;
    if (!p.boarded && !call?.come) return;
    // A leg over, down the side, and in.
    P.copy(this.boatWas).applyMatrix4(M.copy(f.matrix).invert());
    const s: Side = P.x >= 0 ? 1 : -1, go = new HumanoidMove();
    onKeel(go, 0);
    offKeel(go, s, k);
    V.setFromMatrixPosition(f.matrix);
    this.water(p, V.x, V.z, Q.setFromAxisAngle(UP, Math.atan2(f.matrix.elements[8], f.matrix.elements[10])), V.x, V.z);
    this.begin(p, go, 0.25, f, () => {
      p.velocity.set(0, 0, 0);
      p.handover.start(p.stance, this.still, 0.5);
      this.toSwim(p);
    });
    p.dive!.y = 1.05;
    p.marks.push({ t: 1.05, do: () => this.shore.splash(p.stance.hips.x, this.shore.surface(p.stance.hips.x, p.stance.hips.z), p.stance.hips.z, 0.6) });
  }

  private toSwim(p: Passenger): void {
    p.move = null;
    p.then = null;
    p.doing = 'swim';
    p.carrier = this.still;
    p.x = p.stance.hips.x;
    p.z = p.stance.hips.z;
    p.yaw = Math.atan2(p.stance.turn.x * p.stance.turn.z + p.stance.turn.w * p.stance.turn.y, 0.5 - p.stance.turn.x ** 2 - p.stance.turn.y ** 2);
    p.station = -1;
    p.spin = 0;
    if (!p.dive) p.level = NaN;
    p.dive = null;
  }

  /** `own.sea` at (x, z), heading as `turn` does; somebody is about to come down in it near (ox, oz). */
  private water(p: Passenger, x: number, z: number, turn: THREE.Quaternion, ox: number, oz: number): number {
    p.dive = new THREE.Vector3(ox, 0, oz);
    p.level = this.shore.surface(ox, oz);
    p.own.sea.set(P.set(x, p.level, z), turn);
    return p.level;
  }

  private swim(p: Passenger, dt: number, call: Call | undefined): void {
    const come = p.boarded || !!call?.come, k = p.size;
    P.set(p.x, 0, p.z);
    W.copy(P).setY(this.boatWas.y).applyMatrix4(this.toBoat);
    let tx: number, tz: number, pace: number, heading: number | null = null, near = 0;
    if (come) {
      if (p.station < 0) {
        p.side = W.x >= 0 ? 1 : -1;
        p.station = this.freeStation(p);
      } else if (Math.sign(W.x) !== p.side && Math.abs(W.x) > BESIDE + 0.2 && Math.abs(W.z) < 5) {
        // She turned: the other side is the near one now.
        p.side = W.x >= 0 ? 1 : -1;
        p.station = this.freeStation(p);
      }
      const out = BESIDE + 0.34 * k, sz = STATIONS[p.station];
      // Round the bow or the stern, not through her.
      const round = (W.z > 4.7 || W.z < -4.6) && Math.abs(W.x) < BESIDE + 0.4;
      V.set(p.side * (round ? out + 0.7 : out), 0, round ? THREE.MathUtils.clamp(W.z, -4, 4.2) : sz).applyMatrix4(this.boat);
      tx = V.x;
      tz = V.z;
      const d = Math.hypot(tx - p.x, tz - p.z);
      near = 1 - smooth(d, 0.8, 5);
      const hurry = p.boarded ? 3.2 + (1 - near) * Math.min(3, this.way) : THREE.MathUtils.clamp(d / Math.max(0.5, (call?.left ?? 2) - 0.35), 1.5, 2.9);
      pace = Math.min(hurry, d * 3.2);
      V.set(p.side, 0, 0).transformDirection(this.boat);
      heading = d < 1.1 ? Math.atan2(-V.x, -V.z) : null;
      // A boat under way has to be caught at arm's length.
      if (d < 0.16 + Math.min(0.4, this.way * 0.16) && Math.abs(turnTo(p.yaw, Math.atan2(-V.x, -V.z))) < 0.5 + Math.min(0.4, this.way * 0.16)) return this.takeHold(p, dt);
    } else {
      p.station = -1;
      tx = call?.x ?? p.home.x;
      tz = call?.z ?? p.home.z;
      const d = Math.hypot(tx - p.x, tz - p.z);
      pace = d < 0.4 ? 0 : Math.min(1.1, d);
      if (pace === 0) heading = Math.atan2(this.boatWas.x - p.x, this.boatWas.z - p.z);
    }
    const dx = tx - p.x, dz = tz - p.z, d = Math.max(1e-6, Math.hypot(dx, dz));
    // The speed over the ground, and the boat's with it when she is close.
    const vx = (dx / d) * pace + this.boatVelocity.x * near, vz = (dz / d) * pace + this.boatVelocity.z * near;
    const e = 1 - Math.exp(-dt * 5);
    p.velocity.x += (vx - p.velocity.x) * e;
    p.velocity.z += (vz - p.velocity.z) * e;
    p.x += p.velocity.x * dt;
    p.z += p.velocity.z * dt;
    // Never under the hull.
    W.set(p.x, this.boatWas.y, p.z).applyMatrix4(this.toBoat);
    const clear = BESIDE + 0.3 * k;
    if (Math.abs(W.x) < clear && W.z > -4.5 && W.z < 4.6) {
      const push = (Math.sign(W.x) || p.side) * clear - W.x;
      V.set(Math.sign(push), 0, 0).transformDirection(this.boat).multiplyScalar(Math.min(Math.abs(push) * 8, 3.5) * dt);
      p.x += V.x;
      p.z += V.z;
    }
    const through = Math.hypot(p.velocity.x - this.boatVelocity.x * near, p.velocity.z - this.boatVelocity.z * near);
    if (heading === null && through > 0.2) heading = Math.atan2(dx, dz);
    const spin = heading === null ? 0 : THREE.MathUtils.clamp(turnTo(p.yaw, heading) * 4.5, -3.6, 3.6);
    p.spin += (spin - p.spin) * (1 - Math.exp(-dt * 8));
    p.yaw += p.spin * dt;
    const surface = (p.level = follow(p.level, this.shore.surface(p.x, p.z), 6, dt));
    p.swimmer.pose(dt, p.x, p.z, surface, p.yaw, through, call?.wave && !come ? 1 : 0, p.stance);
    if (p.swimmer.struck) this.shore.splash(p.swimmer.hand.x, surface, p.swimmer.hand.z, 0.22);
    // Back on the beach they came from: on their feet again.
    if (!come && !p.edges.length && !p.float && call && surface - this.shore.footing(p.x, p.z) < 0.6 * k) {
      p.doing = 'go';
      p.y = this.shore.footing(p.x, p.z);
      p.speed = 0.6;
    }
  }

  private freeStation(p: Passenger): number {
    for (let i = 0; i < STATIONS.length; i++) if (![...this.people.values()].some((o) => o !== p && o.side === p.side && o.station === i && (o.doing === 'swim' || o.doing === 'hang' || o.doing === 'move'))) return i;
    return STATIONS.length - 1;
  }

  /** The line under a hand of somebody hanging `x` along from the way in, in the rail's frame. */
  private grip(p: Passenger, s: Side, side: 'L' | 'R', x: number): HumanoidPoint {
    const u = x + (side === 'L' ? 0.25 : -0.25) * p.size, l = lineAt(GATE + s * u, L2);
    return [u, l.y - DECK, -(l.x - TUBE.x)];
  }
  private rail(p: Passenger, s: Side, station = 0): ClimbRail {
    const post: HumanoidPoint = [s * (HANDRAIL.z - GATE), HANDRAIL.y - DECK - (1 - p.size) * 0.9, TUBE.x - HANDRAIL.x], x = s * (STATIONS[station] - GATE);
    return { on: `rail${s}`, water: `water${s}`, floor: DECK, top: TUBE.top, radius: TUBE.radius, grips: { L: this.grip(p, s, 'L', x), R: this.grip(p, s, 'R', x) }, inside: s > 0 ? { L: post } : { R: post } };
  }

  private takeHold(p: Passenger, dt: number): void {
    const m = new HumanoidMove(), s = p.side;
    hangOnLine(m, 0, p.body.puppet, this.rail(p, s, p.station), s * (STATIONS[p.station] - GATE));
    // The hands get there while the body drifts in. The boat has gone on since they were last seen.
    p.stance.shift(D.copy(this.boatVelocity).multiplyScalar(dt));
    p.handover.start(p.stance, this.shared.boat, 0.6, D.subVectors(p.velocity, this.boatVelocity).setY(0));
    p.carrier = this.shared.boat;
    p.move = m;
    p.t = 0;
    p.doing = 'hang';
    this.shore.splash(p.x, this.shore.surface(p.x, p.z), p.z, 0.3);
  }

  private hanging(p: Passenger, dt: number, call: Call | undefined): void {
    p.t += dt;
    p.move!.sample(0, p.frames, p.body.puppet, p.stance);
    // The sea has their legs.
    const sway = Math.sin(p.t * 1.9 + p.size * 9) * 0.06 * p.size, along = V.set(0, 0, -1).transformDirection(this.boat).multiplyScalar(Math.min(0.45, this.way * 0.1) * p.size);
    const legs = smooth(p.t, 0, 0.8);
    for (const l of [p.stance.legL, p.stance.legR]) {
      l.at.addScaledVector(along, legs);
      l.at.y += Math.abs(sway) * legs;
      l.at.x += sway * legs;
    }
    this.load += p.side * 0.18 * p.size;
    if (p.handover.busy) return;
    if (!p.boarded && (!call?.come || this.way > 4.2)) {
      p.velocity.copy(this.boatVelocity).multiplyScalar(0.6);
      p.handover.start(p.stance, this.still, 0.6, p.velocity);
      return this.toSwim(p);
    }
    if (p.station > 0) {
      const next = p.station - 1;
      for (const o of this.people.values()) if (o !== p && o.side === p.side && o.station === next && (o.doing === 'hang' || o.doing === 'swim' || (o.doing === 'move' && o.t < o.clear))) return;
      const m = new HumanoidMove(), s = p.side, x0 = s * (STATIONS[p.station] - GATE), x1 = s * (STATIONS[next] - GATE);
      moveAlongLine(m, 0, p.body.puppet, this.rail(p, s), (side, x) => this.grip(p, s, side, x), x0, x1, p.manner);
      this.begin(p, m, 0.2, this.shared.boat, () => {
        const h = new HumanoidMove();
        hangOnLine(h, 0, p.body.puppet, this.rail(p, s, next), x1);
        p.move = h;
        p.t = 0;
        p.doing = 'hang';
      });
      p.station = next;
      return;
    }
    if (p.boarded && !this.gateBusy(p.side)) this.climb(p);
  }

  /** Somebody is in the way in on that side. */
  private gateBusy(s: Side): boolean {
    for (const p of this.people.values()) if (p.doing === 'move' && p.side === s && p.clear < Infinity && p.t < p.clear) return true;
    return false;
  }

  private climb(p: Passenger): void {
    const m = new HumanoidMove(), s = p.side;
    p.seat = this.freeSeat(s);
    const up = haulOut(m, 0, p.body.puppet, this.rail(p, s), p.manner);
    this.toSeat(m, up.end, p, s, up.inside);
    this.begin(p, m, 0.2, this.shared.boat, () => this.sit(p));
    const { tempo } = p.manner;
    p.on = 0.75 / tempo;
    p.off = 1.9 / tempo;
    p.clear = 2.1 / tempo + p.manner.breath;
    const splash = (k: number) => (): void => {
      V.setFromMatrixPosition(this.shared[`water${s}`].matrix);
      W.set(0, 0, -0.75).applyQuaternion(this.shared[`water${s}`].turn).add(V);
      this.shore.splash(W.x, V.y, W.z, k);
    };
    p.marks.push({ t: 0.3 / tempo, do: splash(0.3) }, { t: 0.62 / tempo, do: splash(0.5) }, { t: up.wet!, do: splash(0.75) });
  }

  // ---------------------------------------------------------------- on deck
  /** From just inside the tube to their seat. */
  private toSeat(m: HumanoidMove, t0: number, p: Passenger, s: Side, inside: number): number {
    const seat = SEATS[p.seat], face = -Math.sign(seat.x), { tempo } = p.manner, k = p.size;
    const from: HumanoidWalkPoint = { x: s * (TUBE.x - inside), z: GATE, yaw: -s * HALF_PI }, to: HumanoidWalkPoint = { x: seat.x + face * 0.42 * k, z: seat.z, yaw: face * HALF_PI };
    const path = [from];
    // Down the middle, past the knees of whoever sits further forward.
    if (seat.z < -2) path.push({ x: face * 0.02, z: -1.45, yaw: Math.PI });
    path.push(to);
    let t = m.walk(t0, 'boat', path, p.body.puppet, { beat: 0.35 / tempo, lead: p.manner.lead, crouch: 0.93, lean: 9 });
    m.rest(t, 'back');
    for (const side of ['L', 'R'] as const) {
      // Arms out a little for balance on the way.
      const x = side === 'L' ? 1 : -1;
      m.hand(side, (t0 + t) / 2, 'chest', [0.36 * x, -0.26, 0.2], { fingers: [0.5 * x, -0.7, 0.5], palm: [-0.3 * x, -1, 0] });
      m.hand(side, t, 'chest', [0.31 * x, -0.32, 0.14], { fingers: [0.2 * x, -0.9, 0.4] });
    }
    t = sitDown(m, t, p.body.puppet, { on: `seat${p.seat}`, floor: DECK - seat.y, edge: BENCH }, p.manner).end;
    return t;
  }

  private sit(p: Passenger): void {
    p.handover.start(p.stance, this.shared.boat, 0.4);
    p.carrier = this.shared.boat;
    p.move = null;
    p.then = null;
    p.station = -1;
    p.sitter.settle();
    p.doing = 'seated';
  }

  // ---------------------------------------------------------------- ashore
  private goAshore(p: Passenger): void {
    const l = this.landing;
    if (!l) return;
    // In turn, and never two at the way out.
    for (const o of this.people.values()) if (o !== p && o.wait >= 0 && o.wait < p.wait && o.doing === 'seated') return;
    // The one ahead has to be up on the jetty by the time they are at the tube.
    let ready = 0;
    for (const o of this.people.values()) {
      if (o === p || o.doing !== 'move' || o.wait < 0) continue;
      // Nor two on their feet between the benches: a slow one would set out into the quick one's way.
      if (o.t < o.walk * 0.8) return;
      ready = Math.max(ready, o.clear - o.t);
    }
    if (p.walk < ready) return;
    const W1 = V.set(l.x, JETTY.deck, l.z).applyMatrix4(this.toBoat), s: Side = W1.x >= 0 ? 1 : -1;
    const m = new HumanoidMove(), puppet = p.body.puppet, seat = SEATS[p.seat], face = -Math.sign(seat.x), k = p.size, manner = p.manner;
    const seatFrame = { on: `seat${p.seat}`, floor: DECK - seat.y, edge: BENCH };
    let t = standUp(m, 0, puppet, seatFrame, manner).end;
    const path: HumanoidWalkPoint[] = [{ x: seat.x + face * 0.42 * k, z: seat.z, yaw: face * HALF_PI }];
    if (seat.z < -2) path.push({ x: face * 0.02, z: -1.5, yaw: 0 });
    path.push({ x: s * (TUBE.x - TUBE.radius - 0.42 * k - 0.08), z: GATE, yaw: s * HALF_PI });
    m.rest(t, 'back');
    t = m.walk(t, 'boat', path, puppet, { beat: 0.36 / manner.tempo, lead: manner.lead, crouch: 0.93, lean: 8 });
    m.rest(t, 'back', 'armL', 'armR');
    p.walk = t;
    if (t < ready) return;
    const post: HumanoidPoint = [-s * (HANDRAIL.z - GATE), HANDRAIL.y - DECK + 0.2 - (1 - k) * 0.9, -(TUBE.x - HANDRAIL.x)];
    stepUp(m, t, puppet, { on: `out${s}`, top: TUBE.top, radius: TUBE.radius, inside: s > 0 ? { R: post } : { L: post } },
      { on: 'ledge', tread: [0, -0.37, -0.12], hoops: { L: [0.36, 0.86 - (1 - k) * 0.9, 0.05], R: [-0.36, 0.86 - (1 - k) * 0.9, 0.05] } }, { ...manner, lead: p.wait % 2 ? 'R' : 'L' });
    p.own.ledge.set(V.set(l.x, JETTY.deck, l.z), Q.setFromAxisAngle(UP, -l.side * HALF_PI));
    p.side = s;
    this.begin(p, m, 0.2, this.shared.boat, () => {
      const f = p.own.ledge.matrix.elements;
      p.x = p.stance.hips.x;
      p.z = p.stance.hips.z;
      p.y = JETTY.deck;
      p.yaw = Math.atan2(f[8], f[10]);
      p.speed = 0;
      p.seat = -1;
      p.doing = 'off';
    });
    p.on = t + 0.5 / manner.tempo;
    p.off = t + 1.1 / manner.tempo;
    p.clear = t + 1.75 / manner.tempo;
  }

  // ---------------------------------------------------------------- water running off them
  private drip(p: Passenger, dt: number): void {
    if (p.wet <= 0 || p.doing === 'swim' || p.doing === 'hang' || p.doing === 'astride') return;
    if (p.stance.hips.y < this.shore.surface(p.x, p.z) + 0.25) return;
    p.wet = Math.max(0, p.wet - dt / 26);
    p.dripping -= dt * (4 + p.wet * p.wet * p.wet * 40);
    if (p.dripping > 0) return;
    p.dripping = 1;
    const s = p.stance, from = [s.armL.at, s.armR.at, s.legL.at, s.legR.at, s.hips][Math.floor(Math.random() * 5)];
    this.shore.drip(from.x + (Math.random() - 0.5) * 0.14, from.y, from.z + (Math.random() - 0.5) * 0.14);
  }
}

const M = new THREE.Matrix4();
/** Throttle a swimmer keeps up with. */
const SLOW = 0.25;
/** How far behind an edge they stop. */
const STAND_BACK = 0.3;
/** Her middle out from the jetty's planks when she lies at the steps. */
const ABEAM = 1.7;

/** Astride an upturned dinghy, in its frame: keel up, the centreboard before her. */
function onKeel(m: HumanoidMove, t: number): void {
  m.body(t, 'float', [0, 0.6, -0.62], [16, 0, 0]).back(t, [12, 0, 0], [-14, 0, 0]);
  m.foot('L', t, 'float', [0.72, 0.02, -0.4], { toe: [0.35, -0.5, 1], knee: [1, 0.35, 0.5] }).foot('R', t, 'float', [-0.72, 0.02, -0.4], { toe: [-0.35, -0.5, 1], knee: [-1, 0.35, 0.5] });
  m.hand('L', t, 'float', [0.04, 1.1, -0.22], { fingers: [0, 0.2, 1], palm: [-1, 0, 0], hold: 1, elbow: [0.7, -0.6, -0.3] }).hand('R', t, 'float', [-0.04, 1.02, -0.26], { fingers: [0, 0.2, 1], palm: [1, 0, 0], hold: 1, elbow: [-0.7, -0.6, -0.3] });
}
/** Off it on the `s` side: the far leg over the keel, a slide down the planks, and in up to the neck. */
function offKeel(m: HumanoidMove, s: Side, k: number): void {
  const near = s > 0 ? 'L' : 'R', far = s > 0 ? 'R' : 'L';
  m.body(0.45, 'float', [0.06 * s, 0.68, -0.62], [22, 20 * s, 0]).body(0.85, 'float', [0.4 * s, 0.56, -0.6], [-6, 72 * s, 0]).body(1.15, 'sea', [1.05 * s, -0.05, -0.55], [6, 86 * s, 0]).body(1.7, 'sea', [1.5 * s, -0.44 * k, -0.5], [14, 88 * s, 0]);
  m.back(0.45, [16, 0, 0], [-10, 0, 0]).back(0.85, [14, 0, 0], [4, 0, 0]).back(1.7, [4, 0, 0], [-12, 0, 0]);
  m.foot(far, 0.12, 'float', [-0.72 * s, 0.04, -0.4], { toe: [-0.35 * s, -0.4, 1], knee: [-s, 0.35, 0.5] });
  m.foot(far, 0.7, 'float', [0.62 * s, 0.42, -0.45], { toe: [s, 0.1, 0.4], knee: [0.2, 0, 1], lift: 0.5 });
  m.foot(near, 0.6, 'float', [0.8 * s, -0.02, -0.55], { toe: [s, -0.3, 0.4] });
  for (const [side, x] of [['L', 0.14], ['R', -0.14]] as const) {
    m.foot(side, 1.1, 'hips', [x, -0.76, 0.16], { toe: [0, -0.6, 0.8] }).foot(side, 1.7, 'hips', [x * 1.4, -0.68, 0.1], { toe: [0, -0.7, 0.7] });
  }
  // One hand stays on the keel until the water has her.
  m.rest(0.4, `arm${near}`).hand(near, 0.8, 'chest', [0.42 * (near === 'L' ? 1 : -1), -0.2, 0.2], { fingers: [0, -0.5, 1], palm: [0, -1, 0] });
  m.rest(0.55, `arm${far}`).hand(far, 0.86, 'float', [0.26 * s, 0.52, -0.82], { fingers: [0.4 * s, 0, 1], palm: [0, -1, 0] }).rest(0.94, `arm${far}`);
  for (const [side, x] of [['L', 1], ['R', -1]] as const) m.hand(side, 1.6, 'chest', [0.42 * x, 0.02, 0.3], { fingers: [0.6 * x, 0, 0.8], palm: [0, -1, 0] });
}
