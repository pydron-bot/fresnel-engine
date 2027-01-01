/**
 * People near the camera (`NearPeople`). Everybody in the street is posed from a few clips. For the nearest ones in
 * view an `AnimCharacter` goes over that pose: the feet hold their spot, step after and find kerbs, the eyes go first
 * where the body turns, a push is caught. It begins and ends with exactly the clips' pose, so nobody changes when they
 * come near or go away, and whatever the clips can do goes on.
 *
 * There are never more of them than the tier allows, and one body serves one person after another.
 */
import * as THREE from 'three/webgpu';
import { AnimCharacter, type AnimPose, type AnimSkeleton, type AnimSource, type AnimTarget, type AnimTravel } from '../../../src/animation/index';
import type { CharacterModel, CharacterPoser, ClipBank, Pose } from '../../../src/kits/characters/index';
import type { QualityTier } from '../../../src/index';
import { createHandGuard, type HandGuard } from '../../../src/assets/humanoid/index';
import { Shove } from './shove';
import { BODY, bodySkeleton } from './skeleton';
import { limit, wrap, type Somebody } from './somebody';

/** How many there are at most, besides the player, and from the camera how near they come in and how far they go out, m. */
export const NEAR_PEOPLE: Readonly<Record<QualityTier, { readonly most: number; readonly from: number; readonly to: number }>> = {
  phone: { most: 4, from: 12, to: 14 },
  low: { most: 6, from: 12, to: 14 },
  medium: { most: 8, from: 12, to: 14 },
  high: { most: 12, from: 19, to: 22 },
  ultra: { most: 16, from: 19, to: 22 },
};
/** Nobody comes in or goes out again before this, s, unless they are out of sight. */
const STAYS = 0.5;
/** Seconds until the clips have a body to themselves again. */
const LEAVES = 0.3;
/** Leaning into a change of speed: rad for a m/s², and at most rad. */
const LEAN = 0.011;
const MOST_LEAN = 0.12;
/** The eyes and shoulders go ahead of a turn from this far, rad; the shoulders by this much of it, and at most. */
const AHEAD = 0.3;
const SHOULDERS = 0.35;
const MOST_SHOULDERS = 0.45;
/** A siren is heard this far, m; one in so many looks for it. */
const SIREN = 28;
const LOOKS = 3;

const LEANS = new THREE.Quaternion();

/** The clips' pose, as an `AnimCharacter` takes it. */
class Clips implements AnimSource {
  readonly pose: AnimPose;
  readonly travel: AnimTravel = { x: 0, z: 0, yaw: 0 };
  constructor(readonly skeleton: AnimSkeleton) {
    this.pose = skeleton.pose();
  }
  update(): void {}
  timeLeft(): number { return Infinity; }
  travelLeft(out: AnimTravel): AnimTravel {
    out.x = out.z = out.yaw = 0;
    return out;
  }
}

/** One of them: goes over the pose of whoever has it now. */
export class NearBody implements CharacterPoser {
  readonly character: AnimCharacter<Clips>;
  who: Somebody | null = null;
  /** On the way out: how long already, s; below 0 it stays. */
  leaving = -1;
  /** Eyes on this instead of where they turn; hands by `character.reach`. */
  eyes: AnimTarget | null = null;
  /** Bent forward to somebody lower, rad. */
  bend = 0;
  private bent = 0;
  private readonly source: Clips;
  private readonly guards = new WeakMap<THREE.Object3D, HandGuard>();
  private guardFresh = false;
  /** For every bone the clips move, its place in the skeleton. */
  private readonly to: Int16Array;
  private readonly hips: number;
  private readonly shove = new Shove();
  private readonly gaze = { x: 0, y: 0, z: 0 };
  private readonly spot = { x: 0, y: 0, z: 0, yaw: 0 };
  private staggers = false;
  private fresh = true;
  private lead = 0;
  private side = 0;
  private vx = 0;
  private vz = 0;

  constructor(readonly bank: ClipBank, skeleton: AnimSkeleton, underfoot: (x: number, z: number) => number, private readonly people: NearPeople) {
    this.source = new Clips(skeleton);
    this.to = Int16Array.from(bank.bones, (n) => skeleton.indexOf(n));
    this.hips = bank.posSlot >= 0 ? this.to[bank.posSlot] : -1;
    this.character = new AnimCharacter(this.source, { body: BODY, groundAt: underfoot });
  }

  take(who: Somebody): void {
    this.who = who;
    this.leaving = -1;
    this.eyes = null;
    this.bend = this.bent = 0;
    this.fresh = true;
    this.guardFresh = true;
    this.staggers = false;
    who.near = this;
    who.since = 0;
    who.model.poser = this;
  }

  /** The clips have them to themselves. */
  free(): void {
    const w = this.who;
    if (!w) return;
    if (w.model.poser === this) w.model.poser = null;
    w.near = null;
    w.since = 0;
    this.who = null;
    this.eyes = null;
  }

  /** Pushed this way at this speed, m/s: they stumble and catch themselves. */
  push(x: number, z: number, speed: number): void {
    this.shove.push(x, z, speed);
  }

  /** The shoulders bump, for a blow that comes with a stagger. */
  staggered(on: boolean, x: number, z: number): void {
    if (on && !this.staggers) this.push(x, z, Math.max(1.2, Math.hypot(x, z)));
    this.staggers = on;
  }

  pose(dt: number, clips: Pose, rig: THREE.Object3D): void {
    const w = this.who!, c = this.character, from = this.source.pose, { to, hips, spot } = this;
    for (let i = 0; i < to.length; i++) if (to[i] >= 0) for (let k = 0; k < 4; k++) from[to[i] * 7 + 3 + k] = clips.q[i * 4 + k];
    if (hips >= 0) for (let k = 0; k < 3; k++) from[hips * 7 + k] = clips.p[k];
    spot.x = w.x;
    spot.y = w.y;
    spot.z = w.z;
    spot.yaw = w.yaw;
    if (this.fresh) {
      this.fresh = false;
      c.feet = false;
      c.renew(spot);
      this.shove.stop();
      this.lead = this.side = 0;
      this.vx = w.vx;
      this.vz = w.vz;
    }
    if (dt > 0) this.moves(dt, w);
    c.feet = this.leaving < 0 && w.afoot;
    c.carry(spot);
    c.update(dt);
    const out = c.pose;
    for (let i = 0; i < to.length; i++) if (to[i] > 0) for (let k = 0; k < 4; k++) clips.q[i * 4 + k] = out[to[i] * 7 + 3 + k];
    // The first bone hangs in the rig as the clips have it: the rig takes what was added to it, a lean, a crouch.
    LEANS.set(out[3], out[4], out[5], out[6]).multiply(rig.quaternion.set(-from[3], -from[4], -from[5], from[6]));
    rig.quaternion.copy(LEANS);
    rig.position.set(from[0], from[1], from[2]).applyQuaternion(LEANS).negate();
    rig.position.x += out[0];
    rig.position.y += out[1];
    rig.position.z += out[2];
  }

  /** Opt-in (`?bodies=1`): run `keepHandsOut` after `pose.apply()` writes the skeleton quaternions. */
  afterApply(dt: number, rig: THREE.Object3D): void {
    if (!this.people.bodiesEnabled) return;
    const w = this.who;
    if (!w) return;
    let guard = this.guards.get(rig);
    if (!guard) {
      const caps = w.model.capsules;
      if (!caps || caps.length === 0) return;
      guard = createHandGuard(rig, { capsules: caps });
      this.guards.set(rig, guard);
    }
    if (this.guardFresh) {
      guard.reset();
      this.guardFresh = false;
    }
    guard.apply(dt);
  }

  /** How the body leans, and where the eyes and shoulders are. */
  private moves(dt: number, w: Somebody): void {
    const c = this.character, here = this.leaving < 0, sn = Math.sin(w.yaw), cs = Math.cos(w.yaw), soft = 1 - Math.exp(-dt / 0.09);
    const ax = (w.vx - this.vx) / dt, az = (w.vz - this.vz) / dt, firm = here && w.afoot ? LEAN : 0;
    this.vx = w.vx;
    this.vz = w.vz;
    this.lead += (limit((ax * sn + az * cs) * firm, MOST_LEAN) - this.lead) * soft;
    this.side += (limit((ax * cs - az * sn) * firm, MOST_LEAN) - this.side) * soft;
    this.shove.update(dt);
    // What is left of it when they go is gone before the clips have them.
    const k = here ? 1 : Math.max(0, 1 - this.leaving / (LEAVES * 0.8));
    this.bent += (this.bend - this.bent) * soft;
    c.tipAhead = (this.lead + this.bent + this.shove.ahead(w.yaw)) * k;
    c.tipLeft = (this.side + this.shove.left(w.yaw)) * k;
    this.spot.x += this.shove.x * k;
    this.spot.z += this.shove.z * k;
    const turn = wrap(w.faces - w.yaw), turns = here && w.afoot && Math.abs(turn) > AHEAD;
    c.twist += ((turns ? limit(turn * SHOULDERS, MOST_SHOULDERS) : 0) - c.twist) * (1 - Math.exp(-dt / 0.06));
    if (!here || !w.afoot) c.look(null);
    else if (this.eyes) c.look(this.eyes);
    else if (turns) {
      this.gaze.x = w.x + Math.sin(w.faces) * 5;
      this.gaze.y = w.y + 1.5;
      this.gaze.z = w.z + Math.cos(w.faces) * 5;
      c.look(this.gaze);
    } else c.look(this.people.heard(w));
  }
}

export class NearPeople {
  /** A siren in the street, where it is now; null when it is quiet. */
  siren: AnimTarget | null = null;
  private readonly bodies: NearBody[] = [];
  private readonly skeletons = new Map<ClipBank, AnimSkeleton>();
  /** The nearest ones of this frame, nearest first, and how near. */
  private readonly best: (Somebody | null)[];
  private readonly far: Float64Array;
  private found = 0;
  /** Whose turn it is to be {@link stock}ed for. */
  private asks = 0;
  private most: number;

  constructor(
    private tier: QualityTier,
    private readonly underfoot: (x: number, z: number) => number,
    readonly bodiesEnabled = false,
  ) {
    const { most } = NEAR_PEOPLE.ultra;
    this.best = Array.from({ length: most }, () => null);
    this.far = new Float64Array(most);
    this.most = NEAR_PEOPLE[tier].most;
  }

  setTier(tier: QualityTier): void {
    this.tier = tier;
    this.clear();
  }

  /** How many have a body of their own now. */
  get count(): number {
    let n = 0;
    for (const b of this.bodies) if (b.who) n++;
    return n;
  }

  /** How many bodies there are, in use or not. */
  get made(): number { return this.bodies.length; }

  /**
   * Have the bodies ready before somebody needs one: at most one is made in a call. Call it every frame, with whoever
   * may ever come near.
   */
  stock(people: readonly Somebody[]): void {
    const { model } = people[this.asks++ % people.length], bank = model.clips;
    if (!bank) return;
    let n = 0;
    for (const b of this.bodies) if (b.bank === bank) n++;
    if (n < NEAR_PEOPLE[this.tier].most) this.make(model);
  }

  /** Before the people of a frame are {@link see}n. `on` false: nobody has one, as from far above. */
  begin(on = true): void {
    this.found = 0;
    this.most = on ? NEAR_PEOPLE[this.tier].most : 0;
  }

  /** Somebody who is drawn, this far from the camera, m, and whether the camera sees them. */
  see(who: Somebody, distance: number, seen: boolean, dt: number): void {
    const { from, to } = NEAR_PEOPLE[this.tier], b = who.near;
    who.since += dt;
    if (b && (who.model.poser !== b || b.bank !== who.model.clips || !seen || who.model.following)) b.free();
    const stays = who.near !== null && who.near.leaving < 0;
    if (!seen || !who.model.upright || distance > (stays ? to : from) || (!stays && who.since < STAYS && !who.first)) return;
    // Those who have one keep it when somebody else is as near.
    const d = distance - (stays ? (who.since < STAYS ? 1000 : to - from) : 0) - (who.first ? 10000 : 0);
    let i = this.found < this.most ? this.found++ : this.most;
    if (i === this.most && (i === 0 || d >= this.far[i - 1])) return;
    if (i === this.most) i--;
    for (; i > 0 && this.far[i - 1] > d; i--) {
      this.far[i] = this.far[i - 1];
      this.best[i] = this.best[i - 1];
    }
    this.far[i] = d;
    this.best[i] = who;
  }

  /** Everybody has been seen: who goes, and who comes. */
  end(dt: number): void {
    let used = 0;
    for (const b of this.bodies) {
      const w = b.who;
      if (!w) continue;
      let stays = false;
      for (let i = 0; i < this.found; i++) stays ||= this.best[i] === w;
      if (!stays && b.leaving < 0) b.leaving = 0;
      if (b.leaving >= 0) {
        if (stays) b.leaving = -1;
        else if ((b.leaving += dt) > LEAVES || !w.shown) b.free();
      }
      if (b.who) used++;
    }
    for (let i = 0; i < this.found && used < this.most; i++) {
      const w = this.best[i]!;
      if (w.near) continue;
      this.body(w.model)?.take(w);
      if (w.near) used++;
    }
    for (let i = 0; i < this.found; i++) this.best[i] = null;
  }

  /** Where this one looks because of what they hear, or null: head and shoulders only, and not everybody does. */
  heard(who: Somebody): AnimTarget | null {
    const s = this.siren;
    if (!s || who.id % LOOKS || who.speed > 2.5) return null;
    const dx = s.x - who.x, dz = s.z - who.z;
    // Nobody screws their head round for what is behind them.
    return dx * dx + dz * dz < SIREN * SIREN && Math.abs(wrap(Math.atan2(dx, dz) - who.yaw)) < 1.9 ? s : null;
  }

  clear(): void {
    for (const b of this.bodies) b.free();
  }

  private body(model: CharacterModel): NearBody | null {
    const bank = model.clips;
    for (const b of this.bodies) if (!b.who && b.bank === bank) return b;
    return this.make(model);
  }

  private make(model: CharacterModel): NearBody | null {
    const bank = model.clips;
    if (!bank) return null;
    let skeleton = this.skeletons.get(bank);
    if (!skeleton) this.skeletons.set(bank, (skeleton = bodySkeleton(model.cloneRig()!)));
    const b = new NearBody(bank, skeleton, this.underfoot, this);
    this.bodies.push(b);
    return b;
  }
}
