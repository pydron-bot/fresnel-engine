/**
 * Dressing people and putting things in their hands.
 *
 * A person has places: the crown of the head, the eyes, the neck, the back, the hips, the hands. They are measured once
 * on the skin, so the same hat fits a broad head and a narrow one. A thing says which place it belongs to, and hangs on
 * that bone from then on, through every move. Works for everybody on the engine's 18 bones (`HUMANOID_BONES`).
 *
 * People with fingers (carved ones from `scripts/lathe/ours.py`, which write how their fingers bend into
 * `userData.hands`) also close their hands round what they hold.
 */
import * as THREE from 'three';

export type WearPlace = 'crown' | 'eyes' | 'neck' | 'back' | 'hipL' | 'hipR' | 'belt';
export type HandSide = 'L' | 'R';
/** How a hand is held: `hold` closes as far as the thing in it is thick. */
export type HandPose = 'relaxed' | 'open' | 'fist' | 'hold' | 'pinch' | 'point';

/** Where a thing belongs. May also stand in its `userData.fit`. */
export interface WearFit {
  place: WearPlace;
  /** Width of the thing where it sits on the body, m. Given, it is scaled to the person. */
  band?: number;
  /** Depth there, front to back, m. */
  depth?: number;
}

/** A place on a thing, in its own axes, m. */
export type ThingPoint = readonly [x: number, y: number, z: number];

export interface HoldFit {
  /** How thick it is where the hand closes, m. Default 0.03. */
  thick?: number;
  /** Hangs down from the hand however the arm turns: a lantern, a bucket, a bag. */
  hangs?: boolean;
  /** Default: `hold`. */
  pose?: HandPose;
  /** Stays upright in front of the body, as a full mug does: see `Hands`. */
  level?: boolean;
  /** Carried in two hands, and where the grips of the left and the right one go: on its left and its right side. */
  both?: { readonly L: ThingPoint; readonly R: ThingPoint };
  /** Where a second person takes it while the first still has it. Default: a hand's width under the grip. */
  second?: ThingPoint;
}

/** One place on one person, in the frame of its bone at rest (+Y up, +Z ahead). */
export interface WearSpot {
  readonly bone: THREE.Object3D;
  readonly at: THREE.Vector3;
  /** Width and depth of the body there, m. */
  readonly width: number;
  readonly depth: number;
}

interface Finger { bone: THREE.Object3D; rest: THREE.Quaternion; axis: THREE.Vector3; bent: number; now: number; want: number }
type Bend = readonly [index: number, indextip: number, fingers: number, fingertips: number, thumb: number];

const PLACES: Record<WearPlace, string> = { crown: 'head', eyes: 'head', neck: 'neck', back: 'chest', hipL: 'hips', hipR: 'hips', belt: 'hips' };
const PARTS = ['index', 'indextip', 'fingers', 'fingertips', 'thumb'] as const;
/** Degrees each part is bent, from a flat hand. NaN: as it rests. */
const POSES: Record<Exclude<HandPose, 'hold'>, Bend> = {
  relaxed: [NaN, NaN, NaN, NaN, NaN],
  open: [4, 30, 4, 30, 8],
  fist: [78, 118, 78, 118, 46],
  pinch: [48, 62, 22, 50, 42],
  point: [2, 30, 78, 118, 46],
};
const q = new THREE.Quaternion(), up = new THREE.Quaternion(), v = new THREE.Vector3(), m = new THREE.Matrix4(), ahead = new THREE.Vector3();

/** How far a hand closes round something `thick` m across. */
function round(thick: number): Bend {
  const f = THREE.MathUtils.clamp((thick - 0.015) / 0.075, 0, 1), base = 74 - 40 * f, tip = 108 - 50 * f;
  return [base, tip, base, tip, 44 - 24 * f];
}

/** Whose every worn or held thing is: nobody has what somebody else has. */
const has = new WeakMap<THREE.Object3D, Wardrobe>();

/** The clothes and things of one person. */
export class Wardrobe {
  private readonly spots = new Map<WearPlace, WearSpot>();
  private readonly fingers: Record<HandSide, Finger[]> = { L: [], R: [] };
  private readonly worn = new Map<THREE.Object3D, WearPlace | HandSide | 'both'>();
  private readonly hanging = new Set<THREE.Object3D>();

  /** `person`: the model with its bones at rest or in any move. Measured here, once. */
  constructor(readonly person: THREE.Object3D) {
    let hands: Record<HandSide, Record<string, { axis: number[]; bent: number[] }>> | undefined;
    person.traverse((o) => { hands ??= o.userData.hands; });
    for (const side of ['L', 'R'] as const) {
      for (const part of hands ? PARTS : []) {
        const bone = person.getObjectByName(part + side), how = hands![side][part.replace(/tips?$/, (t) => (t === 'tips' ? 's' : ''))];
        if (!bone || !how) continue;
        const bent = how.bent[part.includes('tip') ? 1 : 0];
        this.fingers[side].push({ bone, rest: bone.quaternion.clone(), axis: new THREE.Vector3().fromArray(how.axis).normalize(), bent, now: bent, want: bent });
      }
    }
  }

  /** True when this person can move the fingers. */
  get hasFingers(): boolean {
    return this.fingers.R.length > 0;
  }

  /** Who wears or holds `thing` now. */
  static of(thing: THREE.Object3D): Wardrobe | undefined {
    return has.get(thing);
  }

  /** A place on this person, measured on the skin. */
  spot(place: WearPlace): WearSpot {
    const known = this.spots.get(place);
    if (known) return known;
    const bone = this.person.getObjectByName(PLACES[place]);
    if (!bone) throw new RangeError(`This person has no bone '${PLACES[place]}'`);
    const points = skinOf(this.person, bone), all = new THREE.Box3().setFromPoints(points), tall = all.max.y - all.min.y;
    // a slice of the body round the height where the thing sits
    const slice = (from: number, to: number, left = -Infinity, right = Infinity) => {
      const box = new THREE.Box3();
      for (const p of points) if (p.y >= from && p.y <= to && p.x >= left && p.x <= right) box.expandByPoint(p);
      return box.isEmpty() ? all : box;
    };
    const eye = place === 'eyes' ? this.person.getObjectByName('face_lid_l') : undefined;
    const y = place === 'crown' ? all.max.y - tall * 0.3 : place === 'eyes' ? (eye ? eye.position.y : all.max.y - tall * 0.42) : place === 'back' ? all.min.y + tall * 0.2 : all.min.y + tall * 0.5;
    const box = slice(y - tall * 0.06, y + tall * 0.06), width = box.max.x - box.min.x, depth = box.max.z - box.min.z, mid = box.getCenter(new THREE.Vector3());
    const at = new THREE.Vector3(mid.x, y, mid.z);
    // glasses rest beside the nose, a pack between the shoulder blades
    if (place === 'eyes') at.z = slice(y - 0.012, y + 0.012, mid.x + width * 0.14, mid.x + width * 0.24).max.z;
    if (place === 'back') at.z = slice(y - tall * 0.2, y + tall * 0.2, mid.x - width * 0.16, mid.x + width * 0.16).min.z;
    if (place === 'hipL') at.x = box.max.x;
    if (place === 'hipR') at.x = box.min.x;
    const spot = { bone, at, width, depth };
    this.spots.set(place, spot);
    return spot;
  }

  /** Put `thing` on. Its own origin is where it touches: a hat's middle of the band, a pack's back panel. */
  wear(thing: THREE.Object3D, fit: WearFit = thing.userData.fit): THREE.Object3D {
    if (!fit) throw new RangeError('Say where it belongs: wear(thing, { place })');
    const spot = this.spot(fit.place);
    has.get(thing)?.takeOff(thing);
    thing.position.copy(spot.at);
    thing.quaternion.identity();
    thing.scale.setScalar(Math.max(fit.band ? spot.width / fit.band : 0, fit.depth ? spot.depth / fit.depth : 0) || 1);
    spot.bone.add(thing);
    this.worn.set(thing, fit.place);
    has.set(thing, this);
    return thing;
  }

  /** Put `thing` in a hand. Its origin goes into the grip, its handle runs along its own Y and its front is +Z. What was there is put away. */
  hold(thing: THREE.Object3D, side: HandSide = 'R', fit: HoldFit = thing.userData.fit ?? {}): THREE.Object3D {
    const grip = this.person.getObjectByName('grip' + side);
    if (!grip) throw new RangeError(`This person has no grip in the ${side === 'L' ? 'left' : 'right'} hand`);
    const before = this.held(side);
    if (before && before !== thing) this.takeOff(before);
    has.get(thing)?.takeOff(thing);
    thing.position.set(0, 0, 0);
    thing.quaternion.identity();
    grip.add(thing);
    this.worn.set(thing, side);
    has.set(thing, this);
    if (fit.hangs) this.hanging.add(thing);
    this.hand(side, fit.pose ?? 'hold', fit.thick);
    return thing;
  }

  /** Put `thing` in both hands. It hangs on the chest; bringing the hands to it is the arms' work (`Hands`). What was in either is put away. */
  holdBoth(thing: THREE.Object3D, fit: HoldFit = thing.userData.fit ?? {}): THREE.Object3D {
    const chest = this.person.getObjectByName('chest');
    if (!chest) throw new RangeError("This person has no bone 'chest'");
    for (const side of ['L', 'R'] as const) {
      const before = this.held(side);
      if (before && before !== thing) this.takeOff(before);
    }
    has.get(thing)?.takeOff(thing);
    chest.add(thing);
    this.worn.set(thing, 'both');
    has.set(thing, this);
    for (const side of ['L', 'R'] as const) this.hand(side, fit.pose ?? 'open', fit.thick);
    return thing;
  }

  /** What a hand holds, alone or with the other one. */
  held(side: HandSide): THREE.Object3D | undefined {
    for (const [thing, where] of this.worn) if (where === side || where === 'both') return thing;
    return undefined;
  }

  /** Take something off or out of a hand. Returns whether it was there. With `into`, it stays where it is in the world, as a child of that. */
  takeOff(thing: THREE.Object3D, into?: THREE.Object3D): boolean {
    const where = this.worn.get(thing);
    if (into) {
      thing.updateWorldMatrix(true, false);
      into.attach(thing);
    } else if (where) thing.removeFromParent();
    if (where) has.delete(thing);
    this.worn.delete(thing);
    this.hanging.delete(thing);
    for (const side of ['L', 'R'] as const) if (where === side || where === 'both') this.hand(side, 'relaxed');
    return !!where;
  }

  /** How a hand is held from now on. Fingers go there in {@link update}. */
  hand(side: HandSide, pose: HandPose, thick = 0.03): void {
    const to = pose === 'hold' ? round(thick) : POSES[pose];
    this.fingers[side].forEach((f) => {
      const want = to[PARTS.indexOf(f.bone.name.slice(0, -1) as (typeof PARTS)[number])];
      f.want = Number.isNaN(want) ? f.bent : want;
    });
  }

  /** Once a frame, after the moves of the body. */
  update(dt: number): void {
    for (const side of ['L', 'R'] as const) {
      for (const f of this.fingers[side]) {
        f.now = THREE.MathUtils.damp(f.now, f.want, 14, dt);
        f.bone.quaternion.copy(f.rest).multiply(q.setFromAxisAngle(f.axis, THREE.MathUtils.degToRad(f.now - f.bent)));
      }
    }
    for (const thing of this.hanging) {
      thing.parent!.updateWorldMatrix(true, false);
      thing.parent!.getWorldQuaternion(q);
      ahead.set(0, 0, 1).applyQuaternion(this.person.getWorldQuaternion(up));
      thing.quaternion.copy(q.invert()).multiply(up.setFromAxisAngle(v.set(0, 1, 0), Math.atan2(ahead.x, ahead.z)));
    }
  }

  /** Everything off, and the fingers as they were. The things are not disposed of. */
  dispose(): void {
    for (const thing of [...this.worn.keys()]) this.takeOff(thing);
    for (const f of [...this.fingers.L, ...this.fingers.R]) f.bone.quaternion.copy(f.rest);
  }
}

/** The points of the skin that go with `bone` and the small bones on it, in the bone's frame at rest. */
function skinOf(person: THREE.Object3D, bone: THREE.Object3D): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  person.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const { bones, boneInverses } = mesh.skeleton, home = bones.findIndex((b) => b === bone || b.name === bone.name);
    if (home < 0) return;
    const mine = bones.map((b) => { let p: THREE.Object3D | null = b; while (p && p !== bones[home] && /^face_/.test(p.name)) p = p.parent; return p === bones[home]; });
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    m.multiplyMatrices(boneInverses[home], mesh.bindMatrix);
    for (let i = 0; i < position.count; i++) {
      let share = 0;
      for (let k = 0; k < 4; k++) if (mine[skinIndex.getComponent(i, k)]) share += skinWeight.getComponent(i, k);
      if (share > 0.5) points.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(m));
    }
  });
  if (!points.length) throw new RangeError(`No skin hangs on the bone '${bone.name}'`);
  return points;
}
