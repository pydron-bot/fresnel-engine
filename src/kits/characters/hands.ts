/**
 * Picking things up, putting them down, carrying them and handing them on.
 *
 * ```ts
 * const ana = new Hands(anaModel, { ground: scene }), ben = new Hands(benModel, { ground: scene });
 * ana.take(mug);                         // she reaches for it, where it stands
 * ana.put({ on: table, at: place });     // ...sets it down there
 * ana.give(ben);                         // ...or hands it to him
 * ana.fallen = true;                     // whatever she has drops
 * // once a frame, after the animation:
 * for (const h of [ana, ben]) h.update(dt);
 * ```
 *
 * The moves are an arm solver's over whatever the body is doing, so the legs go on walking. For a thing that lies low
 * they stoop. A motion made for it can take the place of that (`motions`): it says when the hand is at the thing, and
 * the solver only brings the hand to where the thing really is.
 *
 * A thing changes hands in one step: it is always with one person, or in the world. A move that can't be finished,
 * because somebody fell, was removed or went too far away, ends, and the thing stays where it was.
 */
import * as THREE from 'three';
import { setWorldQuat, solveTwoBone } from '../../assets/humanoid/pose';
import { Wardrobe, type HandSide, type HoldFit } from './dress';

/** A motion made for a move, played by the game. */
export interface HandMotion {
  /** When the hand is at the thing, and when the motion is over, s from its start. */
  contact: number;
  seconds: number;
}
export type HandMove = 'take' | 'put' | 'give' | 'receive';

export interface HandEvent {
  /** `missed`: the move ended, and the thing stayed where it was. */
  readonly what: 'took' | 'put' | 'gave' | 'received' | 'dropped' | 'missed';
  readonly thing: THREE.Object3D;
  /** For `took`, `put`, `gave` and `received`: how far the hand was from where it had to be, mm. */
  readonly off?: number;
  /** The other person, for `gave` and `received`. */
  readonly other?: Hands;
  /** For `dropped`: how fast the hand went, m/s in the world. */
  readonly speed?: THREE.Vector3;
}

export interface HandsOptions {
  /** Where things go when they are dropped: the scene. Default: where the person stands in the scene graph. */
  ground?: THREE.Object3D;
  /** Told of everything that changes hands, in the same step. */
  on?: (event: HandEvent) => void;
  /** Told that a move begins; the motion to go by, or nothing for the arm solver alone. */
  motions?: (move: HandMove, thing: THREE.Object3D, side: HandSide | 'both') => HandMotion | null | undefined;
  /** How quick they are: 1 is somebody calm. */
  pace?: number;
}

/** Where to put something down. */
export interface PutPlace {
  /** What it is on from then on: a table, the ground. */
  on: THREE.Object3D;
  /** Where its origin goes, in the world. */
  at: THREE.Vector3;
  /** Which way its front points, about the vertical, rad. Default: as the hand finds easiest. */
  yaw?: number;
}

/** So near is there, m. */
const TOUCH = 0.006;
/** So long they try at the end of a reach, s. */
const TRIES = 1.2;
/** An arm reaches so much of its length: the last bit is a locked elbow. */
const STRETCH = 0.985;
/** From a full hand back to the body, s. */
const BACK = 0.7;
/** To here a {@link Move.stoop} is a lean of the back, and the legs know nothing of it. */
const LEAN = 0.3;
const SIDES = ['L', 'R'] as const;
const other = (side: HandSide): HandSide => (side === 'L' ? 'R' : 'L');
const ease = (t: number): number => { const u = THREE.MathUtils.clamp(t, 0, 1); return u * u * u * (u * (u * 6 - 15) + 10); };

interface Arm {
  readonly side: HandSide;
  readonly upper: THREE.Object3D;
  readonly lower: THREE.Object3D;
  readonly hand: THREE.Object3D;
  readonly grip: THREE.Object3D;
  /** Where the grip is brought, in the world. */
  readonly at: THREE.Vector3;
  readonly turn: THREE.Quaternion;
  /** 0: as the body has it, 1: at the goal. */
  there: number;
  /** How much of the way it keeps a thing level. */
  level: number;
  /** Was so far from its goal after the last step, m. */
  off: number;
  /** Where the grip was, for its speed. */
  readonly was: THREE.Vector3;
  readonly speed: THREE.Vector3;
}

interface Move {
  readonly kind: HandMove;
  readonly thing: THREE.Object3D;
  readonly arms: readonly Arm[];
  readonly place?: PutPlace;
  readonly other?: Hands;
  readonly motion: HandMotion | null;
  /** How far they stoop for it, 0 … 1. */
  readonly stoop: number;
  seconds: number;
  time: number;
}

/** A thing that has just changed hands, on its way to how this person holds it. */
interface Settling { readonly at: THREE.Vector3; readonly turn: THREE.Quaternion }

const moving = new WeakMap<THREE.Object3D, Hands>();
const Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0);
const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), pole = new THREE.Vector3(), homeAt = new THREE.Vector3(), scale = new THREE.Vector3();
const q = new THREE.Quaternion(), r = new THREE.Quaternion(), homeTurn = new THREE.Quaternion();
const m = new THREE.Matrix4(), n = new THREE.Matrix4();

/** The turn whose Z goes along `ahead` and whose Y comes as near to `up` as that allows; or, with `keepUp`, the other way round. */
function facing(ahead: THREE.Vector3, up: THREE.Vector3, keepUp: boolean, out: THREE.Quaternion): THREE.Quaternion {
  const z = new THREE.Vector3().copy(ahead).normalize(), y = new THREE.Vector3().copy(up).normalize(), x = new THREE.Vector3().crossVectors(y, z);
  if (x.lengthSq() < 1e-6) x.crossVectors(y, Math.abs(y.y) > 0.9 ? new THREE.Vector3(0, 0, 1) : Y);
  x.normalize();
  if (keepUp) z.crossVectors(x, y);
  else y.crossVectors(z, x);
  return out.setFromRotationMatrix(m.makeBasis(x, y, z));
}

/** One person's two hands, and the moves that fill and empty them. */
export class Hands {
  readonly person: THREE.Object3D;
  readonly wardrobe: Wardrobe;
  private readonly arms: Record<HandSide, Arm>;
  private readonly body: Record<'hips' | 'spine' | 'chest' | 'neck', THREE.Object3D | undefined>;
  private readonly legs: { thigh: THREE.Object3D; shin: THREE.Object3D; foot: THREE.Object3D }[] = [];
  private move: Move | null = null;
  private readonly settling = new Map<THREE.Object3D, Settling>();
  /** What is carried in two hands: turned half round when it was taken from its other side, and on its way from or to a place. */
  private both: { thing: THREE.Object3D; half: boolean; readonly at: THREE.Vector3; readonly turn: THREE.Quaternion; there: number } | null = null;
  /** The body as the animation had it, and as it was left here, for bones that no animation writes. */
  private readonly left = new Map<THREE.Object3D, { was: THREE.Quaternion; is: THREE.Quaternion; wasAt: THREE.Vector3; isAt: THREE.Vector3 }>();
  /** How deep they have stooped for the last thing, and how much of that is left. */
  private deep = 0;
  private low = 0;
  private down = false;
  private gone = false;

  /** `person`: a model on the engine's 18 bones with its grips, or its wardrobe if it has one already. */
  constructor(person: THREE.Object3D | Wardrobe, private readonly options: HandsOptions = {}) {
    this.wardrobe = person instanceof Wardrobe ? person : new Wardrobe(person);
    this.person = this.wardrobe.person;
    const bone = (name: string): THREE.Object3D => {
      const o = this.person.getObjectByName(name);
      if (!o) throw new RangeError(`This person has no '${name}'`);
      return o;
    };
    const arm = (side: HandSide): Arm => ({
      side, upper: bone('upperArm' + side), lower: bone('lowerArm' + side), hand: bone('hand' + side), grip: bone('grip' + side), at: new THREE.Vector3(), turn: new THREE.Quaternion(),
      there: 0, level: 0, off: 0, was: new THREE.Vector3(NaN), speed: new THREE.Vector3(),
    });
    this.arms = { L: arm('L'), R: arm('R') };
    const maybe = (name: string) => this.person.getObjectByName(name);
    this.body = { hips: maybe('hips'), spine: maybe('spine'), chest: maybe('chest'), neck: maybe('neck') };
    for (const side of SIDES) {
      const thigh = maybe('thigh' + side), shin = maybe('shin' + side), foot = maybe('foot' + side);
      if (thigh && shin && foot) this.legs.push({ thigh, shin, foot });
    }
  }

  /** What they hold in this hand, or with both. */
  held(side: HandSide): THREE.Object3D | undefined {
    return this.wardrobe.held(side);
  }

  /** In the middle of a move, until the hand is back. */
  get busy(): boolean {
    return !!this.move || SIDES.some((s) => this.arms[s].there > 0) || !!this.both?.there;
  }

  /** How far the hand is from where it has to be, mm: at the moment something changes hands, what you would see between hand and handle. */
  get offBy(): number {
    return 1000 * Math.max(0, ...SIDES.map((s) => this.arms[s]).filter((x) => x.there > 0).map((x) => x.off));
  }

  /** True: on the ground, or otherwise without a will of their own. All they hold drops, and the arms are left to the body. */
  get fallen(): boolean {
    return this.down;
  }
  set fallen(down: boolean) {
    if (down === this.down) return;
    this.down = down;
    if (!down) return;
    this.cancel();
    this.drop();
    for (const side of SIDES) this.arms[side].there = this.arms[side].level = 0;
    this.low = 0;
  }

  /**
   * Reach for `thing` and take it. False, and nothing happens, when no hand is free, somebody has it or is about to, or
   * it is out of reach ({@link standFor} says where to stand). How to hold it is in its `userData.fit` ({@link HoldFit}).
   */
  take(thing: THREE.Object3D, side?: HandSide): boolean {
    if (!this.free || Wardrobe.of(thing) || moving.has(thing)) return false;
    const arms = this.choose(thing, side);
    if (!arms) return false;
    return this.start('take', thing, arms);
  }

  /** Set down what they hold: the thing in `side`, or the only one. False when there is none, or the place is out of reach. */
  put(place: PutPlace, side?: HandSide): boolean {
    const thing = this.free ? this.only(side) : undefined;
    return !!thing && this.start('put', thing, this.holding(thing), { place });
  }

  /** Hand on what they hold: the thing in `side`, or the only one. False when the other has no hand free, or stands too far away. */
  give(to: Hands, side?: HandSide): boolean {
    const thing = this.free ? this.only(side) : undefined;
    if (!thing || to === this || !to.free) return false;
    const mine = this.holding(thing), two = mine.length === 2;
    const theirs = two ? SIDES.map((s) => to.arms[s]) : [to.arms.R, to.arms.L].filter((x) => !to.held(x.side)).slice(0, 1);
    if (!theirs.length || theirs.some((x) => to.held(x.side))) return false;
    this.meeting(mine, theirs, a);
    if ([...mine, ...theirs].some((x) => a.distanceTo(x.upper.getWorldPosition(b)) > this.reachOf(x) * (two ? 1.25 : 1))) return false;
    if (!this.start('give', thing, mine, { other: to })) return false;
    if (to.start('receive', thing, theirs, { other: this })) return true;
    this.cancel();
    return false;
  }

  /** Let go, now: of the thing in `side`, or of all. It stays where it is, on the ground given to this person, for the game to let fall. */
  drop(side?: HandSide): void {
    for (const thing of new Set(SIDES.filter((s) => !side || s === side).map((s) => this.held(s)))) {
      if (!thing) continue;
      if (this.move?.thing === thing) this.cancel();
      const arms = this.holding(thing), speed = arms.reduce((sum, x) => sum.addScaledVector(x.speed, 1 / arms.length), new THREE.Vector3());
      this.letGo(thing, this.ground);
      this.tell({ what: 'dropped', thing, speed });
    }
  }

  /** Leave off the move under way. Whoever had the thing keeps it, and the other one's move ends too. */
  cancel(): void {
    const move = this.move;
    if (!move) return;
    this.move = null;
    if (moving.get(move.thing) === this) moving.delete(move.thing);
    // (The arms go back from where they are.)
    if (move.kind === 'take' || move.kind === 'receive') for (const arm of move.arms) this.wardrobe.hand(arm.side, 'relaxed');
    if (this.both && Wardrobe.of(this.both.thing) !== this.wardrobe) this.both = null;
    this.tell({ what: 'missed', thing: move.thing, other: move.other });
    move.other?.cancel();
  }

  /** Where to stand to take `thing`, or to put something down there, and which way to look: from the side they are on now. */
  standFor(thing: THREE.Object3D | THREE.Vector3): { x: number; z: number; yaw: number } {
    const at = thing instanceof THREE.Vector3 ? a.copy(thing) : thing.getWorldPosition(a), me = this.person.getWorldPosition(b);
    const way = c.set(at.x - me.x, 0, at.z - me.z);
    if (way.lengthSq() < 1e-6) way.set(0, 0, 1);
    way.normalize();
    const arm = this.arms.R, far = this.reachOf(arm) * 0.72, yaw = Math.atan2(way.x, way.z);
    // The right shoulder in line with it; what takes two hands, in the middle.
    const two = !!this.both || (thing instanceof THREE.Object3D && !!(thing.userData.fit as HoldFit | undefined)?.both);
    const aside = two ? 0 : this.person.worldToLocal(arm.upper.getWorldPosition(new THREE.Vector3())).x * 0.6;
    return { x: at.x - way.x * far - way.z * aside, z: at.z - way.z * far + way.x * aside, yaw };
  }

  /** Once a frame, after the body's animation and after it has moved. Brings the fingers along, too: don't call the wardrobe's own. */
  update(dt: number): void {
    if (this.gone) return;
    this.putBack();
    this.person.updateWorldMatrix(true, true);
    if (this.move) this.step(this.move, dt);
    if (!this.move) this.missing();
    if (!this.move) this.low = Math.max(0, this.low - this.back(dt));
    else if (!this.move.motion && this.move.stoop) {
      this.deep = this.move.stoop;
      this.low = THREE.MathUtils.clamp(this.move.time / this.move.seconds, 0, 1);
    }
    if (this.low > 0 && !this.down) this.stoop(this.deep * ease(this.low));
    if (!this.down) this.reach(dt);
    this.wardrobe.update(dt);
    this.settle();
    for (const side of SIDES) {
      const arm = this.arms[side];
      arm.grip.getWorldPosition(a);
      if (dt > 0 && arm.was.x === arm.was.x) arm.speed.copy(a).sub(arm.was).divideScalar(dt);
      arm.was.copy(a);
    }
    if (this.move) this.exchange(this.move);
    this.remember();
  }

  /** They are taken out of the world: what they hold stays there, and whoever was about to give or take leaves off. */
  dispose(): void {
    if (this.gone) return;
    this.cancel();
    this.drop();
    this.putBack();
    this.gone = true;
  }

  /** Somebody else took what they held (the wardrobe's `takeOff`): the hands go back from where they are. */
  private missing(): void {
    if (this.both && Wardrobe.of(this.both.thing) !== this.wardrobe) this.both = null;
    for (const side of SIDES) {
      const arm = this.arms[side];
      if (!arm.level || this.held(side)) continue;
      arm.level = 0;
      arm.there = 1;
      arm.at.copy(arm.was);
      arm.grip.getWorldQuaternion(arm.turn);
    }
  }

  /** How much of the way back is done in `dt`: up from the ground it takes longer. */
  private back(dt: number): number {
    return (dt / (BACK * (1 + (this.low > 0 ? this.deep : 0)))) * (this.options.pace ?? 1);
  }

  // ---- Who, which hand, how far

  private get free(): boolean {
    return !this.move && !this.down && !this.gone && !SIDES.some((s) => this.arms[s].there > 0.05) && !(this.both && this.both.there > 0.05);
  }

  private get ground(): THREE.Object3D {
    return this.options.ground ?? this.person.parent ?? this.person;
  }

  private tell(event: HandEvent): void {
    this.options.on?.(event);
  }

  private only(side?: HandSide): THREE.Object3D | undefined {
    return side ? this.held(side) : (this.held('R') ?? this.held('L'));
  }

  private holding(thing: THREE.Object3D): Arm[] {
    return SIDES.filter((s) => this.held(s) === thing).map((s) => this.arms[s]);
  }

  /** From the shoulder to the grip, m in the world. */
  private reachOf(arm: Arm): number {
    const size = arm.upper.getWorldScale(scale).y;
    return STRETCH * size * (arm.lower.position.length() + arm.hand.position.length()) + size * arm.grip.position.length() * 0.8;
  }

  private choose(thing: THREE.Object3D, side?: HandSide): Arm[] | null {
    const fit: HoldFit = thing.userData.fit ?? {};
    if (fit.both) return SIDES.some((s) => this.held(s)) ? null : SIDES.map((s) => this.arms[s]);
    if (side) return this.held(side) ? null : [this.arms[side]];
    const at = thing.getWorldPosition(new THREE.Vector3()), far = (s: HandSide) => at.distanceTo(this.arms[s].upper.getWorldPosition(a)) + (s === 'L' ? 0.12 : 0);
    const hands = SIDES.filter((s) => !this.held(s)).sort((s, t) => far(s) - far(t));
    return hands.length ? [this.arms[hands[0]]] : null;
  }

  private start(kind: HandMove, thing: THREE.Object3D, arms: readonly Arm[], more: { place?: PutPlace; other?: Hands } = {}): boolean {
    this.person.updateWorldMatrix(true, true);
    const motion = this.options.motions?.(kind, thing, arms.length === 2 ? 'both' : arms[0].side) ?? null;
    const move: Move = { kind, thing, arms, motion, ...more, stoop: 0, seconds: 1, time: 0 };
    let way = 0;
    if ((kind === 'take' || kind === 'receive') && arms.length === 2) this.sideOf(thing);
    if (kind === 'take' || kind === 'put') {
      // How far down they have to go, tried on the body as it stands.
      const was = this.allBones().map((o) => [o, o.quaternion.clone(), o.position.clone()] as const);
      const short = (): number => Math.max(...arms.map((arm) => (this.goal(move, arm), this.wristFor(arm, a).distanceTo(arm.upper.getWorldPosition(b)) - this.armOf(arm))));
      for (const arm of arms) way = Math.max(way, (this.goal(move, arm), arm.at.distanceTo(arm.grip.getWorldPosition(a))));
      let stoop = 0, miss = short();
      while (miss > 0 && stoop < 1 && this.legs.length) {
        stoop = Math.min(1, stoop + 0.1);
        for (const [o, turn, at] of was) { o.quaternion.copy(turn); o.position.copy(at); }
        this.person.updateWorldMatrix(true, true);
        this.stoop(stoop);
        miss = short();
      }
      for (const [o, turn, at] of was) { o.quaternion.copy(turn); o.position.copy(at); }
      this.person.updateWorldMatrix(true, true);
      if (miss > 0 && !motion) return false;
      (move as { stoop: number }).stoop = stoop;
    } else way = 0.7;
    move.seconds = motion ? motion.contact : (THREE.MathUtils.clamp(way / 0.95, 0.4, 0.8) + move.stoop * 0.5) / (this.options.pace ?? 1);
    if (this.both && this.both.thing === thing) this.both.there = 0;
    this.move = move;
    if (kind !== 'receive') moving.set(thing, this);
    if (kind === 'take' || kind === 'receive') for (const arm of arms) this.wardrobe.hand(arm.side, 'open');
    return true;
  }

  // ---- Where the hands go

  /** The way they look, flat. */
  private heading(out: THREE.Vector3): THREE.Vector3 {
    out.set(0, 0, 1).applyQuaternion(this.person.getWorldQuaternion(q));
    return out.setY(0).normalize();
  }

  /** From which side a thing for two hands is taken: its left is theirs, or the other way round. */
  private sideOf(thing: THREE.Object3D): void {
    const half = this.heading(a).dot(b.set(0, 0, 1).applyQuaternion(thing.getWorldQuaternion(q))) < 0;
    this.both = { thing, half, at: new THREE.Vector3(), turn: new THREE.Quaternion(), there: 0 };
  }

  private handle(thing: THREE.Object3D, side: HandSide, half: boolean, out: THREE.Vector3): THREE.Vector3 {
    const { both } = thing.userData.fit as HoldFit;
    return thing.localToWorld(out.fromArray(both![half ? other(side) : side] as unknown as number[]));
  }

  /** Where two people's hands meet: between their shoulders, at the height of the lower ribs. */
  private meeting(mine: readonly Arm[], theirs: readonly Arm[], out: THREE.Vector3): THREE.Vector3 {
    const mid = (arms: readonly Arm[], to: THREE.Vector3) => arms.reduce((sum, x) => sum.addScaledVector(x.upper.getWorldPosition(b), 1 / arms.length), to.set(0, 0, 0));
    const one = mid(mine, new THREE.Vector3()), two = mid(theirs, new THREE.Vector3());
    out.copy(one).add(two).multiplyScalar(0.5);
    out.y = Math.min(one.y, two.y) - 0.24 * (this.reachOf(mine[0]) / 0.6);
    return out;
  }

  /** The grip's goal for `arm` in `move`, into the arm. */
  private goal(move: Move, arm: Arm): void {
    const { thing } = move, fit: HoldFit = thing.userData.fit ?? {}, two = move.arms.length === 2;
    const shoulder = arm.upper.getWorldPosition(c);
    if (move.kind === 'take' || move.kind === 'receive') {
      if (two) {
        this.handle(thing, arm.side, this.both!.half, arm.at);
        facing(this.heading(a), Y, true, arm.turn);
        // The one who has it holds it there: theirs go beside those.
        if (move.kind === 'receive') arm.at.addScaledVector(this.heading(a), -0.085);
        return;
      }
      const at = move.kind === 'receive' ? a.fromArray((fit.second ?? (fit.hangs ? [0, 0, 0.08] : [0, -0.085, 0])) as unknown as number[]) : a.set(0, 0, 0);
      arm.at.copy(thing.localToWorld(at));
      b.copy(arm.at).sub(shoulder);
      if (fit.hangs) facing(b, this.heading(a), false, arm.turn);
      else {
        // The handle runs along the thing's own Y; round that the hand comes from where the arm is.
        const along = a.set(0, 1, 0).applyQuaternion(thing.getWorldQuaternion(q));
        if (along.y < -0.2) along.negate();
        facing(b, along, true, arm.turn);
      }
      return;
    }
    // Put or give: the thing's own place, and from it the hand's.
    const place = move.place ? a.copy(move.place.at) : this.meeting(this.holding(thing), move.other!.move?.arms ?? [move.other!.arms.R], a).clone();
    if (two) {
      const held = this.both!;
      held.at.copy(place);
      if (move.place?.yaw !== undefined) held.turn.setFromAxisAngle(Y, move.place.yaw);
      else this.carried(held.half, null, held.turn);
      const { both } = fit;
      arm.at.fromArray(both![held.half ? other(arm.side) : arm.side] as unknown as number[]).multiply(thing.getWorldScale(scale)).applyQuaternion(held.turn).add(place);
      facing(this.heading(b), Y, true, arm.turn);
      return;
    }
    arm.at.copy(place);
    b.copy(place).sub(shoulder);
    if (fit.hangs) facing(b, this.heading(pole), false, arm.turn);
    else if (move.place?.yaw !== undefined) arm.turn.setFromAxisAngle(Y, move.place.yaw);
    else facing(b.setY(0), Y, true, arm.turn);
  }

  /** How a thing is carried in two hands: before the lower chest, its front ahead. Its place and turn in the world. */
  private carried(half: boolean, at: THREE.Vector3 | null, turn: THREE.Quaternion): void {
    const ahead = this.heading(new THREE.Vector3());
    turn.setFromAxisAngle(Y, Math.atan2(ahead.x, ahead.z) + (half ? Math.PI : 0));
    if (!at) return;
    const far = this.reachOf(this.arms.R);
    at.copy(this.arms.L.upper.getWorldPosition(b)).add(this.arms.R.upper.getWorldPosition(c)).multiplyScalar(0.5);
    at.addScaledVector(ahead, far * 0.62);
    at.y -= far * 0.5;
  }

  /** Where a thing kept level is held: before the ribs, on the side of its hand. */
  private upright(arm: Arm, at: THREE.Vector3, turn: THREE.Quaternion): void {
    const ahead = this.heading(new THREE.Vector3()), far = this.reachOf(arm);
    arm.upper.getWorldPosition(at).addScaledVector(ahead, far * 0.52);
    at.y -= far * 0.44;
    at.addScaledVector(b.set(ahead.z, 0, -ahead.x), (arm.side === 'L' ? -1 : 1) * far * 0.07);
    // (Turned inward a little, as a forearm is.)
    turn.setFromAxisAngle(Y, Math.atan2(ahead.x, ahead.z) + (arm.side === 'L' ? -0.35 : 0.35));
  }

  // ---- The moves

  private step(move: Move, dt: number): void {
    const { thing, other: them } = move, root = (o: THREE.Object3D): THREE.Object3D => { let p = o; while (p.parent) p = p.parent; return p; };
    const mine = move.kind === 'put' || move.kind === 'give', who = Wardrobe.of(thing);
    const gone = root(thing) !== root(this.person) || (them && (them.gone || them.move?.thing !== thing || root(them.person) !== root(this.person)));
    if (gone || (mine ? who !== this.wardrobe : who !== them?.wardrobe)) return this.cancel();
    move.time += dt;
    if (move.time > move.seconds + TRIES) return this.cancel();
    const { motion } = move;
    for (const arm of move.arms) {
      this.goal(move, arm);
      arm.there = ease(motion ? 1 - (motion.contact - move.time) / 0.3 : move.time / move.seconds);
    }
    if (mine && this.both?.thing === thing) this.both.there = move.arms[0].there;
  }

  /** Every hand there? Then the thing changes hands, now. */
  private exchange(move: Move): void {
    const ready = (h: Hands, w: Move): boolean => w.time >= w.seconds && w.arms.every((x) => x.there >= 1 && x.off <= TOUCH);
    if (!ready(this, move)) return;
    const { thing, place, other: them } = move, gap = (w: Move): number => 1000 * Math.max(...w.arms.map((x) => x.off)), off = gap(move);
    if (move.kind === 'take') {
      this.move = null;
      moving.delete(thing);
      this.hold(thing, move.arms);
      this.tell({ what: 'took', thing, off });
    } else if (move.kind === 'put') {
      this.move = null;
      moving.delete(thing);
      this.letGo(thing, place!.on);
      this.tell({ what: 'put', thing, off });
    } else {
      const giver = move.kind === 'give' ? this : them!, taker = giver === this ? them! : this;
      if (!giver.move || !taker.move || !ready(giver, giver.move) || !ready(taker, taker.move)) return;
      const { arms } = taker.move, gave = gap(giver.move), got = gap(taker.move);
      giver.move = taker.move = null;
      moving.delete(thing);
      giver.letGo(thing, giver.ground);
      taker.hold(thing, arms);
      giver.tell({ what: 'gave', thing, off: gave, other: taker });
      taker.tell({ what: 'received', thing, off: got, other: giver });
    }
  }

  /** It is theirs from here on, and stays where it is until the next frame. */
  private hold(thing: THREE.Object3D, arms: readonly Arm[]): void {
    const fit: HoldFit = thing.userData.fit ?? {};
    thing.updateWorldMatrix(true, false);
    const world = thing.matrixWorld.clone();
    if (arms.length === 2) {
      this.wardrobe.holdBoth(thing, fit);
      const both = this.both!;
      world.decompose(both.at, both.turn, scale);
      both.there = 1;
      // The hands are with it, wherever it goes.
      for (const arm of arms) { arm.there = 0; arm.level = 1; }
      this.fixed(thing, world);
      return;
    }
    const [arm] = arms;
    this.wardrobe.hold(thing, arm.side, fit);
    this.fixed(thing, world);
    this.settling.set(thing, { at: thing.position.clone(), turn: thing.quaternion.clone() });
    arm.level = fit.level ? 1 : 0;
  }

  /** `thing` at `world`, under whatever it hangs on. */
  private fixed(thing: THREE.Object3D, world: THREE.Matrix4): void {
    thing.parent!.updateWorldMatrix(true, false);
    n.copy(thing.parent!.matrixWorld).invert().multiply(world).decompose(thing.position, thing.quaternion, thing.scale);
  }

  private letGo(thing: THREE.Object3D, into: THREE.Object3D): void {
    if (this.both?.thing === thing) {
      // From here on the hands are on their own, where they let go of it.
      const fit = thing.userData.fit as HoldFit;
      for (const side of SIDES) {
        const arm = this.arms[side];
        if (fit.both) this.handle(thing, side, this.both.half, arm.at);
        facing(this.heading(a), Y, true, arm.turn);
        arm.there = 1;
        arm.level = 0;
      }
      this.both = null;
    } else {
      for (const arm of this.holding(thing)) {
        if (arm.level > 0 || arm.there > 0) {
          arm.grip.getWorldPosition(arm.at);
          arm.grip.getWorldQuaternion(arm.turn);
          arm.there = 1;
        }
        arm.level = 0;
      }
    }
    this.settling.delete(thing);
    this.wardrobe.takeOff(thing, into);
  }

  // ---- The body

  /** Both arms to where they belong in this frame. */
  private reach(dt: number): void {
    const back = this.back(dt), { both } = this;
    if (both && Wardrobe.of(both.thing) === this.wardrobe) {
      if (!this.move) both.there = Math.max(0, both.there - back);
      const to = homeAt, turn = homeTurn, there = ease(both.there);
      this.carried(both.half, to, turn);
      to.lerp(both.at, there);
      turn.slerp(both.turn, there);
      this.within(both, to, turn);
      both.thing.getWorldScale(scale);
      m.compose(to, turn, scale);
      this.fixed(both.thing, m);
      both.thing.updateWorldMatrix(false, true);
      for (const side of SIDES) {
        const arm = this.arms[side];
        if (!this.move) arm.there = 0;
        this.handle(both.thing, side, both.half, arm.at);
        facing(this.heading(a), Y, true, arm.turn);
        this.bend(arm, arm.at, arm.turn, 1);
        arm.off = arm.grip.getWorldPosition(a).distanceTo(arm.at);
      }
      return;
    }
    for (const side of SIDES) {
      const arm = this.arms[side], moves = !!this.move?.arms.includes(arm);
      if (!moves) arm.there = Math.max(0, arm.there - back);
      if (!arm.there && !arm.level) continue;
      const there = moves ? arm.there : ease(arm.there);
      if (arm.level) this.upright(arm, homeAt, homeTurn);
      else {
        arm.grip.getWorldPosition(homeAt);
        arm.grip.getWorldQuaternion(homeTurn);
      }
      homeAt.lerp(arm.at, there);
      homeTurn.slerp(arm.turn, there);
      // Over the edge of the table, not through it.
      homeAt.y += 0.07 * Math.sin(Math.PI * there) * (this.move?.kind === 'give' || this.move?.kind === 'receive' ? 0 : 1);
      this.bend(arm, homeAt, homeTurn, arm.level ? 1 : ease(there * 4));
      arm.off = arm.grip.getWorldPosition(a).distanceTo(arm.at);
    }
  }

  /** On its way a thing for two hands stays as near as both reach. */
  private within(both: NonNullable<Hands['both']>, at: THREE.Vector3, turn: THREE.Quaternion): void {
    const { both: ends } = both.thing.userData.fit as HoldFit, size = both.thing.getWorldScale(new THREE.Vector3());
    for (let k = 0; k < 4; k++) for (const side of SIDES) {
      const arm = this.arms[side];
      arm.at.fromArray(ends![both.half ? other(side) : side] as unknown as number[]).multiply(size).applyQuaternion(turn).add(at);
      facing(this.heading(a), Y, true, arm.turn);
      const way = this.wristFor(arm, a).sub(arm.upper.getWorldPosition(b)), over = way.length() - this.armOf(arm);
      if (over > 0) at.addScaledVector(way.normalize(), -over);
    }
  }

  /** Where the wrist goes for the grip to be at the arm's goal. */
  private wristFor(arm: Arm, out: THREE.Vector3, at = arm.at, turn = arm.turn): THREE.Vector3 {
    r.copy(turn).multiply(q.copy(arm.grip.quaternion).invert());
    return out.copy(arm.grip.position).multiply(arm.hand.getWorldScale(scale)).applyQuaternion(r).negate().add(at);
  }

  /** From the shoulder to the wrist, m in the world. */
  private armOf(arm: Arm): number {
    return STRETCH * arm.upper.getWorldScale(scale).y * (arm.lower.position.length() + arm.hand.position.length());
  }

  /** Bend an arm until its grip is at `at`, `much` of the way from how it was. */
  private bend(arm: Arm, at: THREE.Vector3, turn: THREE.Quaternion, much: number): void {
    const was = [arm.upper, arm.lower, arm.hand].map((o) => o.quaternion.clone()), wrist = this.wristFor(arm, new THREE.Vector3(), at, turn), hand = r.clone();
    pole.set(arm.side === 'R' ? -0.58 : 0.58, -1, -0.29).applyQuaternion(this.person.getWorldQuaternion(q));
    solveTwoBone(arm.upper, arm.lower, arm.hand, wrist, pole);
    setWorldQuat(arm.hand, hand);
    if (much >= 1) return;
    [arm.upper, arm.lower, arm.hand].forEach((o, i) => { o.quaternion.copy(was[i].slerp(o.quaternion, much)); });
    arm.upper.updateMatrixWorld(true);
  }

  /** Leaning over, and from {@link LEAN} on down with bent knees, the feet where they are. */
  private stoop(s: number): void {
    const { hips, spine, chest, neck } = this.body, lean = Math.min(1, s / LEAN), deep = Math.max(0, (s - LEAN) / (1 - LEAN));
    // (About the line from hip to hip.)
    const tip = (o: THREE.Object3D | undefined, by: number) => { if (o) o.quaternion.multiply(q.setFromAxisAngle(X, by)); };
    tip(spine, 0.25 * lean + 0.2 * deep);
    tip(chest, 0.2 * lean + 0.15 * deep);
    tip(neck, -0.2 * lean - 0.25 * deep);
    if (!hips || !deep || !this.legs.length) return void this.person.updateWorldMatrix(false, true);
    const feet = this.legs.map(({ foot }) => [foot.getWorldPosition(new THREE.Vector3()), foot.getWorldQuaternion(new THREE.Quaternion())] as const);
    const long = this.legs[0].shin.position.length() + this.legs[0].foot.position.length(), ahead = this.heading(new THREE.Vector3());
    hips.getWorldPosition(a);
    const size = hips.getWorldScale(scale).y;
    a.y -= 0.62 * long * size * deep;
    a.addScaledVector(ahead, -0.24 * long * size * deep);
    hips.position.copy(hips.parent!.worldToLocal(a));
    tip(hips, 0.75 * deep);
    hips.updateMatrixWorld(true);
    this.legs.forEach(({ thigh, shin, foot }, i) => {
      solveTwoBone(thigh, shin, foot, feet[i][0], ahead);
      setWorldQuat(foot, feet[i][1]);
    });
  }

  /** What has just been taken goes from how it was into the hand, as the hand comes back. */
  private settle(): void {
    for (const [thing, from] of this.settling) {
      const arm = this.holding(thing)[0], left = arm && !this.move?.arms.includes(arm) ? ease(arm.there) : 0;
      if (!arm || left <= 0) {
        this.settling.delete(thing);
        if (arm) thing.position.set(0, 0, 0);
        if (arm && !thing.userData.fit?.hangs) thing.quaternion.identity();
        continue;
      }
      thing.position.copy(from.at).multiplyScalar(left);
      // (What hangs, the wardrobe has just hung.)
      if (!thing.userData.fit?.hangs) thing.quaternion.identity();
      thing.quaternion.slerp(from.turn, left);
    }
  }

  // ---- Bones no animation writes

  private allBones(): THREE.Object3D[] {
    const { hips, spine, chest, neck } = this.body;
    return [hips, spine, chest, neck, ...this.legs.flatMap((l) => [l.thigh, l.shin, l.foot]), ...SIDES.flatMap((s) => [this.arms[s].upper, this.arms[s].lower, this.arms[s].hand])].filter((o): o is THREE.Object3D => !!o);
  }

  private putBack(): void {
    for (const [o, l] of this.left) {
      if (o.quaternion.equals(l.is)) o.quaternion.copy(l.was);
      if (o.position.equals(l.isAt)) o.position.copy(l.wasAt);
      l.was.copy(o.quaternion);
      l.wasAt.copy(o.position);
    }
    if (!this.left.size) for (const o of this.allBones()) this.left.set(o, { was: o.quaternion.clone(), is: o.quaternion.clone(), wasAt: o.position.clone(), isAt: o.position.clone() });
  }

  private remember(): void {
    for (const [o, l] of this.left) {
      l.is.copy(o.quaternion);
      l.isAt.copy(o.position);
    }
  }
}
