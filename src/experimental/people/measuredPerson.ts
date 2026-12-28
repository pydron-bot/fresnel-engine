/**
 * One build of the measured body, hung on the 21 parts of DMS.
 *
 * DMS says how each of its parts is turned; `MeasuredPerson` turns that into the 127 joints of the rig: the big ones
 * directly, spine joints between two parts halfway, and the twist joints that spread a turned forearm or thigh over its
 * length by the rig's own shares. Bones keep the lengths of the build.
 */
import { ARTICULATED_BODY as B } from '../../physics/articulatedBody';
import { humanoidDims, type HumanoidBone } from '../../assets/humanoid/rig';
import { carry, multiply, type BodyModel } from './bodyModel';
import { FEMININE_BONES, FEMININE_NECK, feminineShape, usualHeight } from './feminine';

/** A person in a few numbers. Each but the height counts in standard deviations: 0 average, 2 is one in forty. */
export interface BodyBuild {
  /**
   * -1 masculine, 0 neither, 1 feminine: face, neck, shoulders, waist, hips and bones together, and the height unless
   * that is given. All the others count on top of it. {@link someBody} makes people of it.
   */
  feminine?: number;
  /** Meters, without shoes. */
  height?: number;
  weight?: number;
  /** Below 0 broad shoulders and narrow hips, above 0 the other way round. */
  pear?: number;
  muscle?: number;
  /** Legs and arms longer against the trunk. */
  legs?: number;
  /** Anything of the 45 numbers of the shape, on top. */
  shape?: Readonly<Record<number, number>>;
}

/** Which part of DMS each joint of the rig goes with. Fingers, face and twist joints follow their parent. */
const PART: readonly (readonly [RegExp, number])[] = [
  [/^(body_world|root)$/, B.PELVIS],
  [/^c_spine[01]$/, B.SPINE],
  [/^c_spine[23]$/, B.CHEST],
  [/^c_neck/, B.NECK],
  [/^(c_|[lr]_eye)/, B.HEAD],
  ...([['l', 0], ['r', 1]] as const).flatMap(([s, r]) => [
    [new RegExp(`^${s}_clavicle`), r ? B.CLAVICLE_R : B.CLAVICLE_L],
    [new RegExp(`^${s}_uparm`), r ? B.UPPER_ARM_R : B.UPPER_ARM_L],
    [new RegExp(`^${s}_(lowarm|wrist_twist)`), r ? B.LOWER_ARM_R : B.LOWER_ARM_L],
    [new RegExp(`^${s}_(wrist|pinky|ring|middle|index|thumb)`), r ? B.HAND_R : B.HAND_L],
    [new RegExp(`^${s}_upleg`), r ? B.THIGH_R : B.THIGH_L],
    [new RegExp(`^${s}_(lowleg|foot)`), r ? B.SHIN_R : B.SHIN_L],
    [new RegExp(`^${s}_(talocrural|subtalar|transversetarsal)`), r ? B.FOOT_R : B.FOOT_L],
    [new RegExp(`^${s}_ball`), r ? B.TOE_R : B.TOE_L],
  ] as [RegExp, number][]),
];

/** Which joint of the rig each bone of the engine's person starts at. The spine's two lie halfway between two joints. */
const START: Readonly<Record<Exclude<HumanoidBone, 'root'>, readonly string[]>> = {
  hips: ['root'], spine: ['c_spine0', 'c_spine1'], chest: ['c_spine2', 'c_spine3'], neck: ['c_neck'], head: ['c_head'],
  upperArmL: ['l_uparm'], lowerArmL: ['l_lowarm'], handL: ['l_wrist'], upperArmR: ['r_uparm'], lowerArmR: ['r_lowarm'], handR: ['r_wrist'],
  thighL: ['l_upleg'], shinL: ['l_lowleg'], footL: ['l_foot'], thighR: ['r_upleg'], shinR: ['r_lowleg'], footR: ['r_foot'],
};

type V3 = [number, number, number];
const sub = (a: ArrayLike<number>, b: ArrayLike<number>): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): V3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };

/** The turn that takes direction `a` to `b`, and the direction `aside` as near to `beside` as it can be. */
function turnTo(a: V3, aside: V3, b: V3, beside: V3): number[] {
  const frame = (x: V3, y: V3): V3[] => { const u = unit(x), w = unit(cross(u, y)); return [u, cross(w, u), w]; };
  const f = frame(a, aside), t = frame(b, beside), m = [0, 1, 2].map((r) => [0, 1, 2].map((c) => t[0][r] * f[0][c] + t[1][r] * f[1][c] + t[2][r] * f[2][c]));
  const tr = m[0][0] + m[1][1] + m[2][2];
  let q: number[];
  if (tr > 0) { const s = 2 * Math.sqrt(1 + tr); q = [(m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s, s / 4]; }
  else {
    const i = m[0][0] > m[1][1] && m[0][0] > m[2][2] ? 0 : m[1][1] > m[2][2] ? 1 : 2, j = (i + 1) % 3, k = (i + 2) % 3, s = 2 * Math.sqrt(1 + m[i][i] - m[j][j] - m[k][k]);
    q = [0, 0, 0, (m[k][j] - m[j][k]) / s];
    q[i] = s / 4; q[j] = (m[j][i] + m[i][j]) / s; q[k] = (m[k][i] + m[i][k]) / s;
  }
  return q;
}

export class MeasuredPerson {
  /** The rig's 204 numbers: here only the lengths of the bones are set. */
  readonly parameters: Float64Array;
  /** The build's surface at rest, arms out, centimeters. */
  readonly surface: Float32Array;
  /** The skeleton of that. */
  readonly bind: Float64Array;
  /** DMS part of each joint. */
  readonly part: Uint8Array;
  /** Offsets of the engine's 18 bones, meters: what DMS has to be built with so that the two fit. */
  readonly offsets: Record<HumanoidBone, V3>;
  /** Now: place, turn and size of each joint, meters. */
  readonly states: Float64Array;
  /** Now: each joint's own turn, without the one it has at rest. */
  private readonly turns: Float64Array;
  /** Each joint's turn when DMS stands at rest. */
  private readonly stand: Float64Array;
  private readonly local: Float64Array;
  private readonly twists: { joint: number; from: number; share: number }[] = [];
  /** Joints that turn about their own length with the part after them: the wrist's and the ankle's. */
  private readonly rolls: { joint: number; next: number }[] = [];
  private readonly half: { joint: number; a: number; b: number }[] = [];

  /** Meters, without shoes. */
  readonly height: number;
  /** How far the fingers are closed: 0 stretched, 0.4 a hand at rest, 1 a fist. Set by {@link close}. */
  fingers = 0;
  private readonly knuckles: { joint: number; right: boolean; thumb: boolean; bend: number; flat: Float64Array }[] = [];

  constructor(readonly model: BodyModel, readonly build: BodyBuild = {}) {
    this.height = build.height ?? usualHeight(build.feminine);
    const m = model, n = m.joints.length;
    this.parameters = new Float64Array(m.parameters.length);
    const set = (name: string, cm: number): void => { const l = m.limits.get(name)!; this.parameters[m.parameters.indexOf(name)] = Math.min(l[1], Math.max(l[0], cm / 10)); };
    // The average person of the rig is 172.5 cm. More height goes where people have it: just over half into the legs.
    const more = this.height * 100 - 172.5, legs = (build.legs ?? 0) * 1.6, fem = build.feminine ?? 0, own = FEMININE_BONES;
    set('scale_uplegs', more * 0.26 + legs / 2);
    set('scale_lowlegs', more * 0.26 + legs / 2);
    set('scale_spine_length', more * 0.42 - legs + fem * own.spine);
    set('scale_neck_length', more * 0.06 + fem * own.neck);
    set('scale_uparms', more * 0.19 + legs / 4);
    set('scale_lowarms', more * 0.16 + legs / 4 + fem * own.lowerArms);
    set('scale_shoulder_width', more * 0.03 - (build.pear ?? 0) * 0.4 + fem * own.shoulders);
    set('scale_hip_width', more * 0.02 + (build.pear ?? 0) * 0.25 + fem * own.hips);
    const shape = new Float64Array(45);
    shape[0] = build.weight ?? 0;
    shape[1] = build.pear ?? 0;
    shape[2] = -(build.muscle ?? 0);
    if (fem) feminineShape(fem, shape);
    for (const [k, v] of Object.entries(build.shape ?? {})) shape[+k] += v;
    this.surface = m.build(shape);
    this.bind = m.skeleton(m.jointNumbers(this.parameters));

    this.part = Uint8Array.from(m.joints, (name) => PART.find(([r]) => r.test(name))![1]);
    if (fem) this.thinNeck(1 - FEMININE_NECK * fem);
    const at = (name: string): V3 => { const o = m.joint(name) * 8; return [this.bind[o], this.bind[o + 1], this.bind[o + 2]]; };
    const axis = (name: string, k: number): V3 => { const o = m.joint(name) * 8, v: V3 = [0, 0, 0]; carry([0, 0, 0, ...this.bind.slice(o + 3, o + 7), 1], 0, +(k === 0), +(k === 1), +(k === 2), v, 0); return v; };
    const dims = humanoidDims().offsets, along = (b: HumanoidBone): V3 => dims[b].toArray() as V3;

    // How each part stands at rest in DMS, against how it lies in the rig's own rest: arms hanging, legs straight.
    const turn = Array.from({ length: B.COUNT }, () => [0, 0, 0, 1]);
    for (const [s, S, right] of [['l', 'L', 0], ['r', 'R', 1]] as const) {
      const elbow = axis(`${s}_lowarm`, 2), flex: V3 = [-1, 0, 0], upper = right ? B.UPPER_ARM_R : B.UPPER_ARM_L, lower = right ? B.LOWER_ARM_R : B.LOWER_ARM_L, hand = right ? B.HAND_R : B.HAND_L, thigh = right ? B.THIGH_R : B.THIGH_L, shin = right ? B.SHIN_R : B.SHIN_L;
      turn[upper] = turnTo(sub(at(`${s}_lowarm`), at(`${s}_uparm`)), elbow, along(`lowerArm${S}`), flex);
      const fore = sub(at(`${s}_wrist`), at(`${s}_lowarm`));
      turn[lower] = turnTo(fore, elbow, along(`hand${S}`), flex);
      // The hand hangs with its thumb to the front.
      turn[hand] = turnTo(fore, sub(at(`${s}_index1`), at(`${s}_pinky1`)), along(`hand${S}`), [0, 0, 1]);
      const knee = axis(`${s}_lowleg`, 2);
      turn[thigh] = turnTo(sub(at(`${s}_lowleg`), at(`${s}_upleg`)), knee, along(`shin${S}`), [1, 0, 0]);
      turn[shin] = turnTo(sub(at(`${s}_foot`), at(`${s}_lowleg`)), knee, along(`foot${S}`), [1, 0, 0]);
    }
    this.stand = new Float64Array(n * 4);
    for (let j = 0; j < n; j++) multiply(turn[this.part[j]], 0, this.bind, j * 8 + 3, this.stand, j * 4);

    for (const [s, right] of [['l', false], ['r', true]] as const) for (const [finger, much] of [['index', 0.85], ['middle', 1], ['ring', 1.08], ['pinky', 1.15], ['thumb', 1]] as const) for (let k = 0; k < 3; k++) {
      const joint = m.joint(`${s}_${finger}${k + 1}`), thumb = finger === 'thumb';
      // Each goes along with the one before it.
      this.knuckles.push({ joint, right, thumb, bend: (thumb ? [0.3, 0.65, 1][k] : much * [1.4, 3.05, 4.2][k]), flat: this.stand.slice(joint * 4, joint * 4 + 4) });
    }

    // Twist joints take a share of the turn about the bone's own length, by the rig's numbers.
    const shares: [string, string, (k: number) => number, number, number][] = [
      ['uparm', 'uparm', (k) => -(1 - k / 4), 0, 4], ['upleg', 'upleg', (k) => -(1 - k / 4), 0, 4],
      ['lowarm', 'wrist_twist', (k) => k / 5, 1, 4], ['lowleg', 'foot', (k) => k / 5, 1, 4],
    ];
    for (const s of ['l', 'r']) {
      for (const [of, from, share, a, z] of shares) for (let k = a; k <= z; k++) this.twists.push({ joint: m.joint(`${s}_${of}_twist${k}_proc`), from: m.joint(`${s}_${from}`), share: share(k) });
      this.rolls.push({ joint: m.joint(`${s}_wrist_twist`), next: m.joint(`${s}_wrist`) }, { joint: m.joint(`${s}_foot`), next: m.joint(`${s}_talocrural`) });
    }
    for (const [k, share] of [[0, -1], [1, -0.5]]) this.twists.push({ joint: m.joint(`c_neck_twist${k}_proc`), from: m.joint('c_neck'), share });
    this.half.push({ joint: m.joint('c_spine0'), a: B.PELVIS, b: B.SPINE }, { joint: m.joint('c_spine2'), a: B.SPINE, b: B.CHEST });

    this.states = new Float64Array(n * 8);
    this.local = new Float64Array(n * 4);
    this.turns = new Float64Array(n * 4);

    // Stand, and read off where the engine's bones have to be.
    const rest = new Float64Array(B.COUNT * 4);
    for (let b = 0; b < B.COUNT; b++) rest[b * 4 + 3] = 1;
    this.pose(rest, 0, 0, 0);
    const spot = (b: HumanoidBone): V3 => {
      if (b === 'root') return [0, 0, 0];
      const o = START[b].map((name) => m.joint(name) * 8);
      return [0, 1, 2].map((r) => o.reduce((sum, k) => sum + this.states[k + r], 0) / o.length) as V3;
    };
    const parents: Partial<Record<HumanoidBone, HumanoidBone>> = { spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', upperArmL: 'chest', lowerArmL: 'upperArmL', handL: 'lowerArmL', upperArmR: 'chest', lowerArmR: 'upperArmR', handR: 'lowerArmR', thighL: 'hips', shinL: 'thighL', footL: 'shinL', thighR: 'hips', shinR: 'thighR', footR: 'shinR' };
    this.offsets = { root: [0, 0, 0] } as Record<HumanoidBone, V3>;
    for (const b of Object.keys(START) as HumanoidBone[]) this.offsets[b] = sub(spot(b), parents[b] ? spot(parents[b]!) : [0, 0, 0]);
    // Feet on the ground: the pelvis is as high as the straightened legs hold it.
    const skin = m.skin(this.states, Float32Array.from(this.surface));
    let low = Infinity;
    for (let p = 1; p < skin.length; p += 3) low = Math.min(low, skin[p]);
    this.offsets.hips = [0, -low, 0];
  }

  /** Close the fingers, 0 to 1: toward the palm, the thumb across it. From the next `pose` on. */
  close(fingers: number): void {
    this.fingers = fingers;
    for (const { joint, right, thumb, bend, flat } of this.knuckles) {
      const a = ((right ? 1 : -1) * bend * fingers) / 2;
      multiply([0, thumb ? Math.sin(a) : 0, thumb ? 0 : Math.sin(a), Math.cos(a)], 0, flat, 0, this.stand, joint * 4);
    }
  }

  /**
   * Take the parts' turns in the world (four numbers each, DMS's order) and the place of the hips bone, in meters.
   * Fills `states`.
   */
  pose(parts: ArrayLike<number>, x: number, y: number, z: number): void {
    const m = this.model, s = this.states, n = m.joints.length, w = this.stand, l = this.local;
    for (let j = 0; j < n; j++) multiply(parts, this.part[j] * 4, w, j * 4, s, j * 8 + 3);
    for (const h of this.half) {
      let d = 0;
      for (let k = 0; k < 4; k++) d += parts[h.a * 4 + k] * parts[h.b * 4 + k];
      for (let k = 0; k < 4; k++) between[k] = parts[h.a * 4 + k] + (d < 0 ? -1 : 1) * parts[h.b * 4 + k];
      multiply(between, 0, w, h.joint * 4, s, h.joint * 8 + 3);
    }
    // Forearm and shin end turned about their length like the hand and the foot.
    for (const r of this.rolls) {
      // The next joint's turn as seen from this one, without the angle they always have.
      apart(s, r.joint * 8 + 3, s, r.next * 8 + 3, between, 0);
      const pre = m.prerotations, a = r.next * 4;
      flip[0] = -pre[a]; flip[1] = -pre[a + 1]; flip[2] = -pre[a + 2]; flip[3] = pre[a + 3];
      multiply(between, 0, flip, 0, between, 0);
      about(between, spin, 1);
      multiply(s, r.joint * 8 + 3, spin, 0, s, r.joint * 8 + 3);
    }
    // Each joint's own turn, then the twist joints from it, then the places.
    for (let j = 0; j < n; j++) this.own(j);
    for (const t of this.twists) {
      about(this.turns, spin, t.share, t.from * 4);
      for (let k = 0; k < 4; k++) this.turns[t.joint * 4 + k] = spin[k];
      multiply(m.prerotations, t.joint * 4, spin, 0, l, t.joint * 4);
      multiply(s, m.parents[t.joint] * 8 + 3, l, t.joint * 4, s, t.joint * 8 + 3);
    }
    const root = 8, root0 = this.bind;
    for (let j = 0; j < n; j++) {
      const o = j * 8, p = m.parents[j] * 8;
      s[o + 7] = root0[o + 7] / 100;
      if (o <= root) { s[o] = x; s[o + 1] = y; s[o + 2] = z; continue; }
      // The bone's own offset, as the rest has it.
      const dx = (root0[o] - root0[p]) / 100, dy = (root0[o + 1] - root0[p + 1]) / 100, dz = (root0[o + 2] - root0[p + 2]) / 100;
      back(root0, p + 3, dx, dy, dz, place);
      put[3] = s[p + 3]; put[4] = s[p + 4]; put[5] = s[p + 5]; put[6] = s[p + 6];
      carry(put, 0, place[0], place[1], place[2], place, 0);
      s[o] = s[p] + place[0]; s[o + 1] = s[p + 1] + place[1]; s[o + 2] = s[p + 2] + place[2];
    }
  }

  /** Draw the skin of the neck toward its middle, as far as it goes with the neck. */
  private thinNeck(by: number): void {
    const m = this.model, s = this.surface, low = m.joint('c_neck') * 8, high = m.joint('c_head') * 8, b = m.skeleton(m.jointNumbers(new Float64Array(m.parameters.length))), lean = (b[high + 2] - b[low + 2]) / (b[high + 1] - b[low + 1]);
    for (let p = 0; p < m.points; p++) {
      let w = 0;
      for (let k = p * 4; k < p * 4 + 4; k++) if (this.part[m.skinJoint[k]] === B.NECK) w += m.skinWeight[k];
      if (!w) continue;
      const k = 1 + (by - 1) * w, z = b[low + 2] + lean * (s[p * 3 + 1] - b[low + 1]);
      s[p * 3] *= k;
      s[p * 3 + 2] = z + (s[p * 3 + 2] - z) * k;
    }
  }

  private own(j: number): void {
    const p = this.model.parents[j], pre = this.model.prerotations;
    if (p < 0) { this.turns[j * 4 + 3] = 1; return; }
    apart(this.states, p * 8 + 3, this.states, j * 8 + 3, this.local, j * 4);
    apart(pre, j * 4, this.local, j * 4, this.turns, j * 4);
  }
}

const between = new Float64Array(4), spin = new Float64Array(4), place = [0, 0, 0], put = [0, 0, 0, 0, 0, 0, 1, 1], flip = [0, 0, 0, 1];

/** a⁻¹ · b. */
function apart(a: ArrayLike<number>, i: number, b: ArrayLike<number>, j: number, out: { [n: number]: number }, o: number): void {
  flip[0] = -a[i]; flip[1] = -a[i + 1]; flip[2] = -a[i + 2]; flip[3] = a[i + 3];
  multiply(flip, 0, b, j, out, o);
}

/** The part of a turn that goes about x, times `share`. */
function about(q: ArrayLike<number>, out: Float64Array, share: number, i = 0): void {
  let a = 2 * Math.atan2(q[i], q[i + 3]);
  if (a > Math.PI) a -= 2 * Math.PI;
  if (a < -Math.PI) a += 2 * Math.PI;
  out[0] = Math.sin((a * share) / 2); out[1] = 0; out[2] = 0; out[3] = Math.cos((a * share) / 2);
}

/** q⁻¹ · v. */
function back(q: ArrayLike<number>, i: number, x: number, y: number, z: number, out: number[]): void {
  flipped[3] = -q[i]; flipped[4] = -q[i + 1]; flipped[5] = -q[i + 2]; flipped[6] = q[i + 3];
  carry(flipped, 0, x, y, z, out, 0);
}
const flipped = [0, 0, 0, 0, 0, 0, 1, 1];
