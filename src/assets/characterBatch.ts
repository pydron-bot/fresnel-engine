/**
 * Authentic 1:1 Port of Curbside's GPU-Skinned Instanced GLB Character System (`src/assets/characterBatch.ts`):
 *  - `ClipBank`, `Pose`, `Layer`, `bake`: Zero-GC baked `Float32Array` keyframe sampling across all 22 skeletal
 *    clips (`Idle, Walk, Run, Fall, Down, GetUp, GetUpFast, Arrested, Cower, Cheer, EnterCar, Ride, Stagger,
 *    Aim, AimBoth, AimRocket, Shoot, ShootBoth, ShootRocket, Punch, Punch2, Uppercut, Throw, Hail`) with
 *    locomotion gait blending, whole-body crossfades, and upper-body bone masking (`armR, armL, chest, head`).
 *  - `CharacterBatch` & `CharacterModel`: Merges each GLB body's rigid parts into ONE `BufferGeometry` tagged per
 *    vertex with `aBone`, `aSlot` (`skin, hair, shirt, pants, shoes, badge, accent, lens`), and `aVariant`
 *    (6 hairstyles, 7 hats, 4 bags, sunglasses), packing bone matrices + colors + variants + 6 procedural GLSL
 *    shirt patterns (`CROWD_PATTERN_GLSL`) into a `FloatType` `DataTexture` (`uCrowdTex`) — 1 draw call per body!
 *  - `HeldWeapons`: Merges all 11 held weapons from `weapons.glb` into 1 `InstancedMesh` tracking right-hand `gripMatrix`.
 *  - `ContactShadows`: 1-draw analytical SDF rounded-rectangle contact shadows (standing circle, kneeling oval, lying body).
 *  - `CharacterBodies`: Manages all 9 Curbside GLB bodies (`player, player_f, ped_slim, ped_stocky, ped_coat, cop, vex, tuna, pike`).
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type BodyKind =
  | 'player'
  | 'player_f'
  | 'ped_slim'
  | 'ped_stocky'
  | 'ped_coat'
  | 'cop'
  | 'vex'
  | 'tuna'
  | 'pike';

export const BODY_KINDS: readonly BodyKind[] = [
  'player',
  'player_f',
  'ped_slim',
  'ped_stocky',
  'ped_coat',
  'cop',
  'vex',
  'tuna',
  'pike',
];

export const STORY_BODIES: readonly BodyKind[] = ['vex', 'tuna', 'pike'];

export const CROWD_BODIES: ReadonlyArray<readonly [BodyKind, number]> = [
  ['player', 0.14],
  ['player_f', 0.14],
  ['ped_slim', 0.26],
  ['ped_stocky', 0.24],
  ['ped_coat', 0.22],
];

export function pickCrowdBody(rand: () => number): BodyKind {
  let r = rand();
  for (const [kind, w] of CROWD_BODIES) {
    r -= w;
    if (r <= 0) return kind;
  }
  return CROWD_BODIES[CROWD_BODIES.length - 1][0];
}

export function playerBody(character: 'male' | 'female'): BodyKind {
  return character === 'female' ? 'player_f' : 'player';
}

export const CAP_COLOURS = ['#c0392b', '#1f3a7a', '#2e7d4f', '#e8e4d8', '#1a1a1a', '#e08a1e', '#6a2c91'] as const;
export const CROWD_ACCENTS = ['#c84632', '#2d5fa8', '#e0b52c', '#2f8a4a', '#e8e4da', '#1e1e22', '#d0608c', '#e07a28', '#5cc0c8'] as const;
export const CROWD_SHIRTS = ['#c94f4f', '#4f7cc9', '#5aa36a', '#d8d2c0', '#2f2f35', '#a0662f', '#7d4fc9', '#e08a3c'] as const;
export const CROWD_PANTS = ['#2e3a5c', '#3b3b3b', '#6b5a45', '#1f2a24', '#59606b'] as const;
export const CROWD_SKIN = ['#e0ac84', '#c68e63', '#8d5a3b', '#f1c9a5', '#5e3b26'] as const;
export const CROWD_HAIR = ['#281c16', '#5a3a22', '#bfa06a', '#1a1a1a', '#8c8c8c', '#7a3a1a'] as const;

export interface CrowdLook {
  hair: number;
  hat: number;
  back: number;
  pattern: number;
  face?: number;
}

export type OutfitSlot = 'skin' | 'hair' | 'shirt' | 'pants' | 'shoes' | 'accent';
export type Outfit = Partial<Record<OutfitSlot, THREE.ColorRepresentation>> & { look?: CrowdLook };
type PaletteSlot = OutfitSlot | 'badge' | 'lens';

const SLOTS: readonly PaletteSlot[] = ['skin', 'hair', 'shirt', 'pants', 'shoes', 'badge', 'accent', 'lens'];
const SLOT_DEFAULT: Record<PaletteSlot, string> = {
  skin: '#808080',
  hair: '#808080',
  shirt: '#e6c43c',
  pants: '#808080',
  shoes: '#808080',
  badge: '#d9b54a',
  accent: '#c84632',
  lens: '#121216',
};
const SHIRT_SLOT = SLOTS.indexOf('shirt');
const ACCENT_SLOT = SLOTS.indexOf('accent');

const HAIR_WEIGHTS: Partial<Record<BodyKind, readonly number[]>> = {
  player: [4, 3, 1.2, 0.6, 1.2, 0.6],
  player_f: [4, 1, 1.2, 2, 0.2, 2],
  ped_slim: [3, 2, 1.2, 1.2, 0.8, 1.2],
  ped_stocky: [4, 2.5, 1, 0.3, 2, 0.3],
  ped_coat: [4, 1, 1, 2, 0.3, 1],
};

function weightedChoice(weights: readonly number[], rand: () => number): number {
  let r = rand() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r <= 0) return i;
  }
  return weights.length - 1;
}

export function randomCrowdLook(body: BodyKind, rand: () => number, tourist = false): { look: CrowdLook; accent: string } {
  const hair = weightedChoice(HAIR_WEIGHTS[body] ?? [1], rand);
  const capped = body === 'ped_stocky' && hair === 0;
  const hat = capped ? 0 : tourist ? weightedChoice([3.0, 0.3, 1.8, 2.2, 1.2, 1.5], rand) : weightedChoice([6.5, 1.2, 1.6, 0.7], rand);
  const back = weightedChoice([5, 2, 1.5, body === 'ped_slim' ? 1.5 : 0], rand);
  const pattern = tourist ? weightedChoice([3, 1.2, 1.0, 0.8, 0.1, 3.2], rand) : weightedChoice([6, 1.4, 1.4, 1, 0.35], rand);
  const face = rand() < (tourist ? 0.42 : 0.16) ? 1 : 0;
  const accent = CROWD_ACCENTS[Math.floor(rand() * CROWD_ACCENTS.length)];
  return { look: { hair, hat, back, pattern, face }, accent };
}

export function randomCrowdOutfit(body: BodyKind, rand: () => number, tourist = false): Outfit {
  const { look, accent } = randomCrowdLook(body, rand, tourist);
  const capped = body === 'ped_stocky' && look.hair === 0;
  return {
    skin: CROWD_SKIN[Math.floor(rand() * CROWD_SKIN.length)],
    hair: capped
      ? CAP_COLOURS[Math.floor(rand() * CAP_COLOURS.length)]
      : CROWD_HAIR[Math.floor(rand() * CROWD_HAIR.length)],
    shirt: CROWD_SHIRTS[Math.floor(rand() * CROWD_SHIRTS.length)],
    pants: CROWD_PANTS[Math.floor(rand() * CROWD_PANTS.length)],
    shoes: rand() < 0.35 ? '#e2e0d8' : '#1b1d22',
    accent,
    look,
  };
}

export type HeldWeaponKind =
  | 'pistol'
  | 'smg'
  | 'shotgun'
  | 'grenade'
  | 'molotov'
  | 'rocket'
  | 'horn'
  | 'taser'
  | 'stinger'
  | 'smoke'
  | 'charge';

export type ArmedPose = false | 'one' | 'two' | 'rocket';

export function poseForWeapon(weapon: HeldWeaponKind | null): ArmedPose {
  switch (weapon) {
    case 'pistol':
    case 'horn':
    case 'taser':
      return 'one';
    case 'smg':
    case 'shotgun':
      return 'two';
    case 'rocket':
      return 'rocket';
    default:
      return false;
  }
}

export interface CullBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

// ============================================================================
// 1. Baked Zero-GC ClipBank, Pose & Layer (`characterAnim.ts`)
// ============================================================================

export const UPPER_BONES: readonly string[] = ['armR', 'armL', 'chest', 'head'];
export const BAKE_FPS = 30;
const MAX_STEP_ANGLE = (10 * Math.PI) / 180;

export interface BakedTrack {
  readonly dim: number;
  readonly frames: number;
  readonly step: number;
  readonly values: Float32Array;
}

export interface ClipData {
  readonly name: string;
  readonly duration: number;
  readonly rot: ReadonlyArray<BakedTrack | null>;
  readonly pos: BakedTrack | null;
}

function splitTrack(t: THREE.KeyframeTrack): [string, string] {
  const dot = t.name.lastIndexOf('.');
  return [t.name.slice(0, dot), t.name.slice(dot + 1)];
}

function maxStepCos(v: Float32Array): number {
  let worst = 1;
  for (let i = 4; i < v.length; i += 4) {
    const d = Math.abs(v[i] * v[i - 4] + v[i + 1] * v[i - 3] + v[i + 2] * v[i - 2] + v[i + 3] * v[i - 1]);
    if (d < worst) worst = d;
  }
  return worst;
}

function evenKeys(t: THREE.KeyframeTrack, duration: number): boolean {
  const k = t.times;
  const n = k.length;
  if (n < 2 || t.getInterpolation() !== THREE.InterpolateLinear || k[0] !== 0 || Math.abs(k[n - 1] - duration) > 1e-5) {
    return false;
  }
  const gap = duration / (n - 1);
  for (let i = 1; i < n; i++) {
    if (Math.abs(k[i] - i * gap) > 1e-5) return false;
  }
  return true;
}

function constantAt(t: THREE.KeyframeTrack, rest: THREE.Vector3): boolean {
  const v = t.values;
  for (let i = 0; i + 2 < v.length; i += 3) {
    if (Math.abs(v[i] - rest.x) > 1e-4 || Math.abs(v[i + 1] - rest.y) > 1e-4 || Math.abs(v[i + 2] - rest.z) > 1e-4) {
      return false;
    }
  }
  return true;
}

export function bakeTrack(t: THREE.KeyframeTrack, duration: number, dim: number): BakedTrack {
  const sampler = (t as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant();
  let frames = evenKeys(t, duration) ? t.times.length : Math.max(2, Math.ceil(duration * BAKE_FPS) + 1);
  let step = 0;
  let values: Float32Array;
  for (let tries = 0; ; tries++) {
    step = duration / (frames - 1);
    values = new Float32Array(frames * dim);
    for (let f = 0; f < frames; f++) {
      const v = sampler.evaluate(Math.min(duration, f * step)) as unknown as ArrayLike<number>;
      for (let c = 0; c < dim; c++) values[f * dim + c] = v[c];
    }
    if (dim !== 4 || tries >= 4 || maxStepCos(values) >= Math.cos(MAX_STEP_ANGLE / 2)) break;
    frames = frames * 2 - 1;
  }
  for (let i = dim; i < values.length; i++) {
    if (Math.abs(values[i] - values[i % dim]) > 1e-6) return { dim, frames, step, values };
  }
  return { dim, frames: 1, step, values: values.slice(0, dim) };
}

export class ClipBank {
  readonly bones: string[] = [];
  readonly restQ: THREE.Quaternion[] = [];
  readonly restP: THREE.Vector3[] = [];
  readonly posSlot: number = -1;
  readonly all: number[] = [];
  readonly upper: number[] = [];
  private readonly clips = new Map<string, ClipData>();

  constructor(rig: THREE.Object3D, clips: readonly THREE.AnimationClip[]) {
    for (const clip of clips) {
      for (const t of clip.tracks) {
        const [node, prop] = splitTrack(t);
        if (prop !== 'quaternion' || this.bones.includes(node)) continue;
        const bone = rig.getObjectByName(node);
        if (!bone) continue;
        this.bones.push(node);
        this.restQ.push(bone.quaternion.clone());
        this.restP.push(bone.position.clone());
      }
    }
    this.bones.forEach((name, i) => {
      this.all.push(i);
      if (UPPER_BONES.includes(name)) this.upper.push(i);
    });
    let posSlot = -1;
    for (const clip of clips) {
      for (const t of clip.tracks) {
        const [node, prop] = splitTrack(t);
        const slot = this.bones.indexOf(node);
        if (prop === 'position' && slot >= 0 && !constantAt(t, this.restP[slot])) {
          posSlot = posSlot < 0 ? slot : posSlot;
        }
      }
    }
    this.posSlot = posSlot;
    for (const clip of clips) {
      const duration = Math.max(1e-3, clip.duration);
      const rot: Array<BakedTrack | null> = this.bones.map(() => null);
      let pos: BakedTrack | null = null;
      for (const t of clip.tracks) {
        const [node, prop] = splitTrack(t);
        const slot = this.bones.indexOf(node);
        if (slot < 0) continue;
        if (prop === 'quaternion') rot[slot] = bakeTrack(t, duration, 4);
        else if (prop === 'position' && slot === posSlot) pos = bakeTrack(t, duration, 3);
      }
      this.clips.set(clip.name, { name: clip.name, duration, rot, pos });
    }
  }

  get(name: string): ClipData | null {
    return this.clips.get(name) ?? null;
  }

  has(name: string): boolean {
    return this.clips.has(name);
  }
}

const sampleQ = new Float64Array(5);

function blendQ(q: Float64Array, o: number, src: Float64Array, so: number): void {
  const k = sampleQ[4];
  let x = src[so];
  let y = src[so + 1];
  let z = src[so + 2];
  let w = src[so + 3];
  if (k >= 1) {
    q[o] = x;
    q[o + 1] = y;
    q[o + 2] = z;
    q[o + 3] = w;
    return;
  }
  const ax = q[o];
  const ay = q[o + 1];
  const az = q[o + 2];
  const aw = q[o + 3];
  let cos = ax * x + ay * y + az * z + aw * w;
  if (cos < 0) {
    x = -x;
    y = -y;
    z = -z;
    w = -w;
    cos = -cos;
  }
  let ka = 1 - k;
  let kb = k;
  if (cos < 0.9995) {
    const sin = Math.sqrt(1 - cos * cos);
    const half = Math.atan2(sin, cos);
    ka = Math.sin(ka * half) / sin;
    kb = Math.sin(kb * half) / sin;
  }
  let rx = ax * ka + x * kb;
  let ry = ay * ka + y * kb;
  let rz = az * ka + z * kb;
  let rw = aw * ka + w * kb;
  if (cos >= 0.9995) {
    const n = 1 / Math.sqrt(rx * rx + ry * ry + rz * rz + rw * rw);
    rx *= n;
    ry *= n;
    rz *= n;
    rw *= n;
  }
  q[o] = rx;
  q[o + 1] = ry;
  q[o + 2] = rz;
  q[o + 3] = rw;
}

export class Pose {
  readonly q: Float64Array;
  readonly p = new Float64Array(3);
  private readonly restQ: Float64Array;
  private readonly restP = new Float64Array(3);

  constructor(readonly bank: ClipBank) {
    this.restQ = new Float64Array(bank.restQ.length * 4);
    bank.restQ.forEach((q, i) => q.toArray(this.restQ, i * 4));
    if (bank.posSlot >= 0) bank.restP[bank.posSlot].toArray(this.restP);
    this.q = this.restQ.slice();
    this.p.set(this.restP);
  }

  rest(): void {
    this.q.set(this.restQ);
    this.p.set(this.restP);
  }

  overlay(clip: ClipData, t: number, w: number, mask: readonly number[]): void {
    if (w <= 0) return;
    const k = Math.min(1, w);
    const ps = this.bank.posSlot;
    for (let m = 0; m < mask.length; m++) {
      const i = mask[m];
      const s = clip.rot[i];
      if (s) {
        const v = s.values;
        let a = 0;
        let f = 0;
        if (s.frames > 1) {
          const u = Math.max(0, t / s.step);
          a = Math.min(Math.floor(u), s.frames - 2);
          f = Math.min(1, u - a);
          a *= 4;
        }
        let x = v[a];
        let y = v[a + 1];
        let z = v[a + 2];
        let qw = v[a + 3];
        if (f > 0) {
          const b = a + 4;
          const sg = x * v[b] + y * v[b + 1] + z * v[b + 2] + qw * v[b + 3] < 0 ? -f : f;
          const g = 1 - f;
          x = x * g + v[b] * sg;
          y = y * g + v[b + 1] * sg;
          z = z * g + v[b + 2] * sg;
          qw = qw * g + v[b + 3] * sg;
          const n = 1 / Math.sqrt(x * x + y * y + z * z + qw * qw);
          x *= n;
          y *= n;
          z *= n;
          qw *= n;
        }
        sampleQ[0] = x;
        sampleQ[1] = y;
        sampleQ[2] = z;
        sampleQ[3] = qw;
        sampleQ[4] = k;
        blendQ(this.q, i * 4, sampleQ, 0);
      } else {
        sampleQ[4] = k;
        blendQ(this.q, i * 4, this.restQ, i * 4);
      }
      if (i === ps) {
        const pt = clip.pos;
        const out = this.p;
        if (pt) {
          const v = pt.values;
          let a = 0;
          let f = 0;
          if (pt.frames > 1) {
            const u = Math.max(0, t / pt.step);
            a = Math.min(Math.floor(u), pt.frames - 2);
            f = Math.min(1, u - a);
            a *= 3;
          }
          for (let c = 0; c < 3; c++) {
            const sv = f > 0 ? v[a + c] + (v[a + 3 + c] - v[a + c]) * f : v[a + c];
            out[c] += (sv - out[c]) * k;
          }
        } else {
          const r = this.restP;
          for (let c = 0; c < 3; c++) out[c] += (r[c] - out[c]) * k;
        }
      }
    }
  }

  apply(bones: ReadonlyArray<THREE.Object3D | null>): void {
    const ps = this.bank.posSlot;
    const q = this.q;
    for (let i = 0; i < bones.length; i++) {
      const bone = bones[i];
      if (!bone) continue;
      const o = i * 4;
      bone.quaternion.set(q[o], q[o + 1], q[o + 2], q[o + 3]);
      if (i === ps) bone.position.set(this.p[0], this.p[1], this.p[2]);
    }
  }
}

interface LayerSlot {
  clip: ClipData | null;
  time: number;
  speed: number;
  loop: boolean;
}

function advanceSlot(s: LayerSlot, dt: number): void {
  if (!s.clip) return;
  s.time += dt * s.speed;
  const d = s.clip.duration;
  if (s.loop) s.time = ((s.time % d) + d) % d;
  else s.time = Math.min(s.time, d);
}

export class Layer {
  readonly cur: LayerSlot = { clip: null, time: 0, speed: 1, loop: false };
  private readonly prev: LayerSlot = { clip: null, time: 0, speed: 1, loop: false };
  private fade = 1;
  private fadeRate = 10;
  weight = 0;
  target = 0;
  rate = 8;

  play(clip: ClipData, loop: boolean, from = 0, speed = 1, fadeTime = 0.12): void {
    if (this.weight > 0.02 && this.cur.clip && fadeTime > 0) {
      Object.assign(this.prev, this.cur);
      this.fade = 0;
      this.fadeRate = 1 / fadeTime;
    } else {
      this.prev.clip = null;
      this.fade = 1;
    }
    this.cur.clip = clip;
    this.cur.time = Math.min(from, clip.duration);
    this.cur.speed = speed;
    this.cur.loop = loop;
  }

  get finished(): boolean {
    return this.cur.clip === null || (!this.cur.loop && this.cur.time >= this.cur.clip.duration);
  }

  get progress(): number {
    return this.cur.clip && !this.cur.loop ? Math.min(1, this.cur.time / this.cur.clip.duration) : 1;
  }

  step(dt: number): void {
    this.weight += Math.sign(this.target - this.weight) * Math.min(Math.abs(this.target - this.weight), this.rate * dt);
    advanceSlot(this.cur, dt);
    if (this.prev.clip) {
      advanceSlot(this.prev, dt);
      this.fade = Math.min(1, this.fade + this.fadeRate * dt);
      if (this.fade >= 1) this.prev.clip = null;
    }
  }

  apply(pose: Pose, mask: readonly number[], scale = 1): void {
    const w = this.weight * scale;
    if (w <= 0.001 || !this.cur.clip) return;
    if (this.prev.clip) pose.overlay(this.prev.clip, this.prev.time, w, mask);
    pose.overlay(this.cur.clip, this.cur.time, this.prev.clip ? w * this.fade : w, mask);
  }

  clear(): void {
    this.cur.clip = this.prev.clip = null;
    this.weight = this.target = 0;
    this.fade = 1;
  }
}

// ============================================================================
// 2. ContactShadows (`contactShadows.ts`) — 1 Draw Call for All People & Cars
// ============================================================================

function uploadAttrRange(attr: THREE.BufferAttribute | THREE.InstancedBufferAttribute, count: number): void {
  attr.clearUpdateRanges();
  if (count > 0) attr.addUpdateRange(0, count * attr.itemSize);
  attr.needsUpdate = true;
}

export class ContactShadows {
  readonly mesh: THREE.InstancedMesh;
  private readonly shape: THREE.InstancedBufferAttribute;
  private readonly m = new THREE.Matrix4();
  private count = 0;
  strength = 1;

  constructor(private readonly capacity = 256) {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shape = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aShape', this.shape);
    const mat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        attribute vec4 aShape;
        varying vec2 vP;
        varying vec4 vShape;
        void main() {
          vShape = aShape;
          vP = (uv - 0.5) * 2.0 * (aShape.xy + aShape.z);
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP;
        varying vec4 vShape;
        void main() {
          vec2 h = vShape.xy;
          float r = min(h.x, h.y) * 0.7;
          vec2 q = abs(vP) - (h - r);
          float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
          float a = 1.0 - smoothstep(-vShape.z * 0.7, vShape.z, d);
          gl_FragColor = vec4(0.0, 0.0, 0.0, a * a * vShape.w);
        }`,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    this.mesh.name = 'contactShadows';
  }

  begin(): void {
    this.count = 0;
  }

  add(
    x: number,
    z: number,
    heading: number,
    halfWidth: number,
    halfLength: number,
    soft: number,
    opacity: number,
    y = 0,
  ): void {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    const sx = 2 * (halfWidth + soft);
    const sz = 2 * (halfLength + soft);
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    this.m.set(c * sx, 0, s * sz, x, 0, 1, 0, y + 0.032, -s * sx, 0, c * sz, z, 0, 0, 0, 1);
    this.mesh.setMatrixAt(i, this.m);
    this.shape.setXYZW(i, halfWidth, halfLength, soft, Math.min(1, opacity * this.strength));
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    if (this.count > 0) {
      uploadAttrRange(this.mesh.instanceMatrix, this.count);
      uploadAttrRange(this.shape, this.count);
    }
  }

  private disposed = false;

  /** Free geometry, material and the instanced GL buffers (r186 frees those only on the mesh's dispose event). Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

// ============================================================================
// 3. CharacterBatch & CharacterModel (`characterModel.ts`)
// ============================================================================

const CROWD_PATTERN_GLSL = /* glsl */ `
vec3 crowdPattern(vec3 base, vec3 accent, int pattern, vec3 p) {
  bool arm = pattern >= 8;
  int k = arm ? pattern - 8 : pattern;
  if (k == 1) return mix(base, accent, step(0.5, fract(p.y * 7.0)));
  if (k == 2 && !arm) return abs(p.x) < 0.07 && p.z > 0.0 ? accent : base;
  if (k == 3 && arm) return accent;
  if (k == 4 && !arm) {
    float band = step(abs(p.y - 1.12), 0.03) + step(abs(p.y - 1.3), 0.03);
    return band > 0.5 ? vec3(0.75, 0.76, 0.78) : vec3(0.75, 0.95, 0.05);
  }
  if (k == 5) {
    vec2 q = vec2((p.x + p.z) * 9.0, p.y * 9.0);
    q.x += step(1.0, mod(floor(q.y), 2.0)) * 0.5;
    vec2 f = fract(q) - 0.5;
    float r = length(f);
    vec3 leaf = mix(base, vec3(0.1, 0.35, 0.18), 0.55);
    vec3 c = abs(f.x - f.y) < 0.09 && r > 0.3 ? leaf : base;
    c = r < 0.3 ? accent : c;
    return r < 0.09 ? mix(accent, vec3(1.0, 0.95, 0.8), 0.7) : c;
  }
  return base;
}`;

function glslAfter(src: string, needle: string, code: string): string {
  const i = src.indexOf(needle);
  if (i < 0) return src;
  const at = i + needle.length;
  return `${src.slice(0, at)}\n${code}${src.slice(at)}`;
}

function glslReplace(src: string, needle: string, code: string): string {
  const i = src.indexOf(needle);
  if (i < 0) return src;
  return `${src.slice(0, i)}${code}${src.slice(i + needle.length)}`;
}

const FLASH_SECONDS = 0.09;
const EXTRA_TEXELS = SLOTS.length + 1;
const START_CAPACITY = 24;
export const CHARACTER_CULL_MARGIN = 10;

export interface CharacterTemplate {
  rig: THREE.Object3D;
  boneNames: string[];
  bank: ClipBank;
  walkSpeed: number;
  runSpeed: number;
  palette: THREE.Color[];
  grip: { position: THREE.Vector3; quaternion: THREE.Quaternion };
}

export type CharacterTemplateInput = Omit<CharacterTemplate, 'bank' | 'runSpeed' | 'grip'> &
  Partial<Pick<CharacterTemplate, 'bank' | 'runSpeed' | 'grip'>> & { clips?: THREE.AnimationClip[] };

export const characterSharedUniforms = {
  uNight: { value: 0 },
  uSkyTint: { value: new THREE.Color('#bcd2ff') },
  uLampColor: { value: new THREE.Color('#ffb866') },
};

function tagCharacterGeometry(
  geo: THREE.BufferGeometry,
  bone: number,
  slot: number,
  variant: number,
  arm: boolean,
): void {
  const n = geo.getAttribute('position').count;
  geo.setAttribute('aBone', new THREE.BufferAttribute(new Float32Array(n).fill(bone), 1));
  geo.setAttribute('aSlot', new THREE.BufferAttribute(new Float32Array(n).fill(slot + (arm ? 16 : 0)), 1));
  geo.setAttribute('aVariant', new THREE.BufferAttribute(new Float32Array(n).fill(variant), 1));
}

function gripFrame(
  rig: THREE.Object3D,
  hand: THREE.Vector3 | null,
): { position: THREE.Vector3; quaternion: THREE.Quaternion } {
  const arm = rig.getObjectByName('armR');
  const position = hand ? hand.clone() : new THREE.Vector3(0, 0.58, 0);
  if (!arm) return { position, quaternion: new THREE.Quaternion() };
  rig.updateMatrixWorld(true);
  const rest = new THREE.Quaternion();
  for (let o: THREE.Object3D | null = arm; o && o !== rig; o = o.parent) rest.premultiply(o.quaternion);
  const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(rest.clone().invert());
  const barrel = position.lengthSq() > 1e-6 ? position.clone().normalize() : new THREE.Vector3(0, 1, 0);
  const up = forward.sub(barrel.clone().multiplyScalar(forward.dot(barrel))).normalize();
  const side = new THREE.Vector3().crossVectors(up, barrel);
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, up, barrel));
  return { position, quaternion };
}

function completeTemplate(t: CharacterTemplateInput): CharacterTemplate {
  if (t.bank && t.grip && t.runSpeed !== undefined) return t as CharacterTemplate;
  return {
    ...t,
    bank: t.bank ?? new ClipBank(t.rig, t.clips ?? []),
    runSpeed: t.runSpeed ?? 5.5,
    grip: t.grip ?? gripFrame(t.rig, null),
  };
}

function isObjectShown(o: THREE.Object3D): boolean {
  let p: THREE.Object3D | null = o;
  while (p) {
    if (!p.visible) return false;
    if (!p.parent) return (p as { isScene?: boolean }).isScene === true;
    p = p.parent;
  }
  return false;
}

export class CharacterBatch {
  readonly mesh: THREE.InstancedMesh;
  readonly models: CharacterModel[] = [];
  readonly shown: CharacterModel[] = [];
  live = 0;
  loaded = false;
  private template: CharacterTemplate | null = null;
  private boneCount = 1;
  private rowTexels = 4 + EXTRA_TEXELS;
  private capacity: number;
  private data: Float32Array;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly m = new THREE.Matrix4();
  private warned = false;
  private readonly url: string;
  private loadStarted = false;
  private disposed = false;
  /** RNG for per-character animation desync (gait / idle phase). Inject a seeded `() => number` for determinism. */
  rng: () => number = Math.random;

  get isDisposed(): boolean {
    return this.disposed;
  }

  constructor(
    url: string,
    readonly kind: BodyKind = 'player',
    capacity = START_CAPACITY,
    private readonly maxCapacity = 192,
    lazy = false,
  ) {
    this.url = url;
    this.capacity = capacity;
    this.data = new Float32Array(this.rowTexels * capacity * 4);
    this.uniforms = {
      uCrowdTex: { value: this.makeTexture() },
      uBoneCount: { value: 1 },
      uNight: characterSharedUniforms.uNight,
      uSkyTint: characterSharedUniforms.uSkyTint,
      uLampColor: characterSharedUniforms.uLampColor,
    };

    const capsule = new THREE.CapsuleGeometry(0.26, 1.08, 4, 8);
    tagCharacterGeometry(capsule, 0, SLOTS.indexOf('shirt'), -1, false);

    const material = new THREE.MeshLambertMaterial();
    material.onBeforeCompile = (shader) => this.patch(shader, true);
    material.customProgramCacheKey = () => 'fresnel-character-batch-v1';

    this.mesh = new THREE.InstancedMesh(capsule, material, capacity);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = (shader) => this.patch(shader, false);
    depth.customProgramCacheKey = () => 'fresnel-character-batch-depth-v1';
    this.mesh.customDepthMaterial = depth;
    this.mesh.name = `characters-${kind}`;

    if (url && !lazy) this.ensureLoaded();
  }

  setCastShadows(cast: boolean): void {
    this.mesh.castShadow = cast;
  }

  ensureLoaded(): void {
    if (this.loadStarted || !this.url || this.disposed) return;
    this.loadStarted = true;
    const url = this.url;
    new GLTFLoader().loadAsync(url).then(
      (gltf) => {
        // Batch torn down while the GLB was in flight: never build GPU resources for it.
        if (this.disposed) return;
        this.useModel(gltf.scene, gltf.animations);
      },
      (err) => {
        if (!this.disposed) console.warn(`[CharacterBatch] Failed to load ${url}:`, err);
      },
    );
  }

  create(outfit: Outfit = {}): CharacterModel {
    this.ensureLoaded();
    const model = new CharacterModel(this, outfit);
    if (this.template) model.attach(this.template);
    this.models.push(model);
    return model;
  }

  adopt(model: CharacterModel): void {
    this.ensureLoaded();
    this.models.push(model);
    if (this.template) model.attach(this.template);
  }

  forget(model: CharacterModel): void {
    const i = this.models.indexOf(model);
    if (i >= 0) this.models.splice(i, 1);
  }

  defaultColour(slot: number, out: THREE.Color): THREE.Color {
    return this.template ? out.copy(this.template.palette[slot]) : out.set(SLOT_DEFAULT[SLOTS[slot]]);
  }

  flush(shadows?: ContactShadows, view?: CullBounds): void {
    let row = 0;
    let live = 0;
    const shown = this.shown;
    shown.length = 0;
    for (const model of this.models) {
      if (!isObjectShown(model.root)) continue;
      live++;
      model.root.updateWorldMatrix(true, false);
      const w = model.root.matrixWorld.elements;
      if (
        view &&
        (w[12] < view.minX - CHARACTER_CULL_MARGIN ||
          w[12] > view.maxX + CHARACTER_CULL_MARGIN ||
          w[14] < view.minZ - CHARACTER_CULL_MARGIN ||
          w[14] > view.maxZ + CHARACTER_CULL_MARGIN)
      ) {
        continue;
      }
      if (row >= this.capacity && !this.grow()) {
        if (!this.warned) {
          console.warn(`[CharacterBatch ${this.kind}] capacity ${this.capacity} reached`);
          this.warned = true;
        }
        break;
      }
      model.body.updateMatrix();
      this.m.multiplyMatrices(model.root.matrixWorld, model.body.matrix);
      model.instanceMatrix.copy(this.m);
      this.mesh.setMatrixAt(row, this.m);
      model.write(this.data, row * this.rowTexels * 4, this.boneCount);

      if (shadows && !model.riding) {
        const e = this.m.elements;
        const fy = Math.max(0, model.root.position.y);
        if (model.lying) {
          shadows.add(e[12] - e[8] * 0.8, e[14] - e[10] * 0.8, Math.atan2(e[8], e[10]), 0.4, 0.9, 0.25, 0.45, fy);
        } else if (model.kneeling) {
          shadows.add(e[12] - e[8] * 0.35, e[14] - e[10] * 0.35, Math.atan2(e[8], e[10]), 0.35, 0.6, 0.25, 0.5, fy);
        } else {
          shadows.add(e[12], e[14], 0, 0.3, 0.3, 0.25, 0.5, fy);
        }
      }
      shown.push(model);
      row++;
    }
    this.live = live;
    this.mesh.count = row;
    this.mesh.visible = row > 0;
    if (row === 0) return;
    uploadAttrRange(this.mesh.instanceMatrix, row);
    (this.uniforms.uCrowdTex.value as THREE.DataTexture).needsUpdate = true;
  }

  /** Directly ingest a loaded/synthetic Object3D + clips (also useful for unit tests). */
  useModel(scene: THREE.Object3D, clips: THREE.AnimationClip[]): void {
    if (this.disposed) return;
    scene.updateMatrixWorld(true);
    const bones: THREE.Object3D[] = [];
    const palette = SLOTS.map((s) => new THREE.Color(SLOT_DEFAULT[s]));
    const parts: THREE.BufferGeometry[] = [];
    const meshes: THREE.Mesh[] = [];
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    if (meshes.length === 0) return;

    const local = new THREE.Matrix4();
    let hand: THREE.Vector3 | null = null;
    for (const mesh of meshes) {
      const bone = mesh.parent ?? scene;
      let b = bones.indexOf(bone);
      if (b < 0) b = bones.push(bone) - 1;
      const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
      const slotName = (mat?.name ?? '').split('_').pop() as PaletteSlot;
      const slot = Math.max(0, SLOTS.indexOf(slotName));
      if (mat?.color) palette[slot].copy(mat.color);

      const geo = (mesh.geometry as THREE.BufferGeometry).clone();
      for (const name of Object.keys(geo.attributes)) {
        if (name !== 'position' && name !== 'normal') geo.deleteAttribute(name);
      }
      geo.applyMatrix4(local.copy(bone.matrixWorld).invert().multiply(mesh.matrixWorld));
      if (!geo.getAttribute('normal')) geo.computeVertexNormals();

      if (/hand\.?R$/.test(mesh.name) && bone.name === 'armR') {
        geo.computeBoundingBox();
        hand = geo.boundingBox!.getCenter(new THREE.Vector3());
      }
      const variant = typeof mesh.userData?.variant === 'number' ? mesh.userData.variant : -1;
      tagCharacterGeometry(geo, b, slot, variant, bone.name.startsWith('arm'));
      parts.push(geo);
    }

    const allIndexed = parts.every((g) => g.index !== null);
    const merged = mergeGeometries(allIndexed ? parts : parts.map((g) => (g.index ? g.toNonIndexed() : g)));
    for (const p of parts) p.dispose();
    if (!merged) return;

    for (const mesh of meshes) mesh.removeFromParent();
    const extras = scene.children[0]?.userData ?? {};
    const walkSpeed = typeof extras.walkSpeed === 'number' ? extras.walkSpeed : 1.6;
    const runSpeed = typeof extras.runSpeed === 'number' ? extras.runSpeed : 5.5;
    this.template = {
      rig: scene,
      boneNames: bones.map((b) => b.name),
      bank: new ClipBank(scene, clips),
      walkSpeed,
      runSpeed,
      palette,
      grip: gripFrame(scene, hand),
    };

    this.boneCount = bones.length;
    this.resize(this.capacity, this.boneCount * 4 + EXTRA_TEXELS);
    this.uniforms.uBoneCount.value = this.boneCount;
    const oldGeo = this.mesh.geometry;
    this.mesh.geometry = merged;
    oldGeo.dispose();
    this.loaded = true;
    for (const model of this.models) model.attach(this.template);
  }

  private makeTexture(): THREE.DataTexture {
    const tex = new THREE.DataTexture(this.data, this.rowTexels, this.capacity, THREE.RGBAFormat, THREE.FloatType);
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return tex;
  }

  private grow(): boolean {
    if (this.capacity >= this.maxCapacity) return false;
    this.resize(Math.min(this.maxCapacity, this.capacity * 2), this.rowTexels);
    return true;
  }

  private resize(capacity: number, rowTexels: number): void {
    const old = this.data;
    this.data = new Float32Array(rowTexels * capacity * 4);
    if (rowTexels === this.rowTexels) this.data.set(old.subarray(0, Math.min(old.length, this.data.length)));
    this.capacity = capacity;
    this.rowTexels = rowTexels;
    const oldTex = this.uniforms.uCrowdTex.value as THREE.DataTexture;
    this.uniforms.uCrowdTex.value = this.makeTexture();
    oldTex.dispose();
    const matrices = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 16), 16);
    matrices.setUsage(THREE.DynamicDrawUsage);
    matrices.array.set(
      this.mesh.instanceMatrix.array.subarray(0, Math.min(this.mesh.instanceMatrix.array.length, capacity * 16)),
    );
    // r186 frees an InstancedMesh's instanceMatrix GL buffer (and VAO state) only on the mesh's 'dispose'
    // event. Fire it for the OLD attribute before swapping, so a resize doesn't leak a GPU buffer. The
    // renderer re-registers its listener and uploads the new attribute on the next frame.
    this.mesh.dispatchEvent({ type: 'dispose' });
    this.mesh.instanceMatrix = matrices;
  }

  private patch(
    shader: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string },
    lit: boolean,
  ): void {
    Object.assign(shader.uniforms, this.uniforms);
    const fetch = `
      int crowdRow = gl_InstanceID;
      int crowdBone = int(aBone + 0.5) * 4;
      mat4 crowdM = mat4(
        texelFetch(uCrowdTex, ivec2(crowdBone, crowdRow), 0),
        texelFetch(uCrowdTex, ivec2(crowdBone + 1, crowdRow), 0),
        texelFetch(uCrowdTex, ivec2(crowdBone + 2, crowdRow), 0),
        texelFetch(uCrowdTex, ivec2(crowdBone + 3, crowdRow), 0));
      vec4 crowdMisc = texelFetch(uCrowdTex, ivec2(uBoneCount * 4 + ${SLOTS.length}, crowdRow), 0);
      bool crowdHidden = false;
      if (aVariant >= 0.0) {
        int group = int(aVariant + 0.5) / 256;
        int mask = int(aVariant + 0.5) - group * 256;
        float pick = group == 0 ? crowdMisc.g : group == 1 ? mod(crowdMisc.b, 16.0) : group == 2 ? mod(crowdMisc.a, 8.0) : floor(crowdMisc.b / 16.0);
        crowdHidden = ((mask >> int(pick + 0.5)) & 1) == 0;
      }`;
    shader.vertexShader = glslAfter(
      shader.vertexShader,
      '#include <common>',
      `uniform highp sampler2D uCrowdTex;
      uniform int uBoneCount;
      attribute float aBone;
      attribute float aSlot;
      attribute float aVariant;
      ${lit ? 'varying vec3 vPartColor;\nvarying float vFlash;\nvarying vec3 vCrowdWorld;\nvarying vec3 vCrowdNormal;\nvarying vec3 vCrowdBody;\nvarying vec3 vCrowdAccent;\nflat varying int vCrowdPattern;' : ''}`,
    );
    if (lit) {
      shader.vertexShader = glslReplace(
        shader.vertexShader,
        '#include <beginnormal_vertex>',
        `${fetch}
        int crowdExtra = uBoneCount * 4;
        int crowdSlot = int(aSlot + 0.5);
        bool crowdArm = crowdSlot >= 16;
        crowdSlot -= crowdArm ? 16 : 0;
        vPartColor = texelFetch(uCrowdTex, ivec2(crowdExtra + crowdSlot, crowdRow), 0).rgb;
        vCrowdAccent = texelFetch(uCrowdTex, ivec2(crowdExtra + ${ACCENT_SLOT}, crowdRow), 0).rgb;
        vFlash = crowdMisc.r;
        vCrowdPattern = crowdSlot == ${SHIRT_SLOT} ? int(floor(crowdMisc.a / 8.0 + 0.01)) + (crowdArm ? 8 : 0) : 0;
        #include <beginnormal_vertex>
        objectNormal = mat3(crowdM) * objectNormal;`,
      );
      shader.vertexShader = glslAfter(
        shader.vertexShader,
        '#include <begin_vertex>',
        `transformed = (crowdM * vec4(transformed, 1.0)).xyz;
        vCrowdBody = transformed;
        if (crowdHidden) transformed = vec3(0.0);`,
      );
      shader.vertexShader = glslAfter(
        shader.vertexShader,
        '#include <project_vertex>',
        `vCrowdWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        vCrowdNormal = normalize(mat3(modelMatrix * instanceMatrix) * objectNormal);`,
      );
      shader.fragmentShader = glslAfter(
        shader.fragmentShader,
        '#include <common>',
        `uniform float uNight;
        uniform vec3 uSkyTint;
        uniform vec3 uLampColor;
        varying vec3 vPartColor;
        varying float vFlash;
        varying vec3 vCrowdWorld;
        varying vec3 vCrowdNormal;
        varying vec3 vCrowdBody;
        varying vec3 vCrowdAccent;
        flat varying int vCrowdPattern;
        ${CROWD_PATTERN_GLSL}`,
      );
      shader.fragmentShader = glslReplace(
        shader.fragmentShader,
        '#include <color_fragment>',
        'diffuseColor.rgb *= crowdPattern(vPartColor, vCrowdAccent, vCrowdPattern, vCrowdBody);',
      );
      shader.fragmentShader = glslAfter(
        shader.fragmentShader,
        '#include <emissivemap_fragment>',
        `vec3 crN = normalize(vCrowdNormal);
        vec3 crV = normalize(cameraPosition - vCrowdWorld);
        float crRim = pow(1.0 - clamp(dot(crN, crV), 0.0, 1.0), 2.8) * clamp(crN.y * 0.5 + 0.5, 0.25, 1.0);
        vec3 crRimCol = mix(uSkyTint * 0.14, mix(uSkyTint, uLampColor, 0.45) * 0.42, uNight);
        totalEmissiveRadiance += vec3(vFlash) + crRimCol * crRim;`,
      );
    } else {
      shader.vertexShader = glslReplace(
        shader.vertexShader,
        '#include <begin_vertex>',
        `${fetch}
        #include <begin_vertex>
        transformed = crowdHidden ? vec3(0.0) : (crowdM * vec4(transformed, 1.0)).xyz;`,
      );
    }
  }

  /** Free geometry, materials, the crowd data texture and instanced GL buffers; cancels pending loads. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    if (this.mesh.customDepthMaterial) this.mesh.customDepthMaterial.dispose();
    (this.uniforms.uCrowdTex.value as THREE.DataTexture).dispose();
    this.mesh.dispose();
  }
}

const AIM_CLIP = { one: 'Aim', two: 'AimBoth', rocket: 'AimRocket' } as const;
const SHOOT_CLIP = { one: 'Shoot', two: 'ShootBoth', rocket: 'ShootRocket' } as const;
const PUNCH_CLIP = ['Punch', 'Punch2', 'Uppercut'] as const;

type FullState = 'none' | 'fall' | 'down' | 'getup' | 'arrested' | 'cower' | 'cheer' | 'enter' | 'ride' | 'stagger';
const FULL_SPECS: Record<Exclude<FullState, 'none'>, { clip: string; loop: boolean; fade: number }> = {
  fall: { clip: 'Fall', loop: false, fade: 0.06 },
  down: { clip: 'Down', loop: true, fade: 0.15 },
  getup: { clip: 'GetUp', loop: false, fade: 0.1 },
  arrested: { clip: 'Arrested', loop: true, fade: 0.2 },
  cower: { clip: 'Cower', loop: true, fade: 0.2 },
  cheer: { clip: 'Cheer', loop: true, fade: 0.2 },
  enter: { clip: 'EnterCar', loop: false, fade: 0.06 },
  ride: { clip: 'Ride', loop: true, fade: 0.15 },
  stagger: { clip: 'Stagger', loop: false, fade: 0.04 },
};
const OUT_OF_PLAY = new Set<FullState>(['fall', 'down', 'getup', 'arrested', 'cower', 'enter', 'ride']);

const RUN_FROM = 3;
const RUN_TO = 4.5;
const FULL_FADE_OUT = 0.14;
const GETUP_LEAD = 0.92;
const GETUP_RUSH = 2.2;
const GETUP_FAST_ABOVE = 1.2;
const PUNCH_FROM = 0.04;
const PUNCH_SPEED = 1.25;
const THROW_FROM = 0;
const THROW_SPEED = 1;
const PUNCH_SECONDS = 0.3;
const SHOOT_SECONDS = 0.12;
const THROW_SECONDS = 0.3;
const STAGGER_SECONDS = 0.3;
const STAGGER_LEAN = -0.32;

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const fakeQ = new THREE.Quaternion();
const gripQ = new THREE.Quaternion();
const gripP = new THREE.Vector3();
const IDENTITY_Q = new THREE.Quaternion();
const ONE_VEC = new THREE.Vector3(1, 1, 1);

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export class CharacterModel {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  armed: ArmedPose = false;
  weapon: HeldWeaponKind | null = null;
  arrested = false;
  cowering = false;
  riding = false;
  readonly instanceMatrix = new THREE.Matrix4();

  private template: CharacterTemplate | null = null;
  private rig: THREE.Object3D | null = null;
  private bones: THREE.Object3D[] = [];
  private bank: ClipBank | null = null;
  private pose: Pose | null = null;
  private animBones: Array<THREE.Object3D | null> = [];
  private readonly fakeRest: Array<{ bone: THREE.Object3D; q: THREE.Quaternion }> = [];
  private readonly full = new Layer();
  private readonly aim = new Layer();
  private readonly act = new Layer();
  private fullState: FullState = 'none';
  private downPhase: 'none' | 'fall' | 'down' | 'getup' = 'none';
  private aimPose: ArmedPose = false;
  private actKind: 'none' | 'shoot' | 'punch' | 'throw' | 'hail' = 'none';
  private gait: number;
  private idleTime: number;
  private walkSpeed = 1.6;
  private runSpeed = 5.5;
  private armR: THREE.Object3D | null = null;
  private armL: THREE.Object3D | null = null;
  private chest: THREE.Object3D | null = null;
  private punchTime = 0;
  private punchStep = 0;
  private shootTime = 0;
  private throwTime = 0;
  private flashTime = 0;
  private fakeAim = 0;
  private staggerTime = 0;
  private restagger = false;
  private simStagger = 0;
  private hailTime = 0;
  private cheerTime = 0;
  private enterTime = 0;
  private hideWeapon = 0;
  private wasDown = false;
  private readonly palette = SLOTS.map(() => new THREE.Color());
  private readonly outfit: Outfit = {};
  private readonly placeholder = new THREE.Matrix4().makeTranslation(0, 0.85, 0);

  constructor(
    private batch: CharacterBatch,
    outfit: Outfit,
  ) {
    this.gait = batch.rng();
    this.idleTime = batch.rng() * 2;
    this.root.add(this.body);
    this.setOutfit(outfit);
  }

  get bodyKind(): BodyKind {
    return this.batch.kind;
  }

  get lying(): boolean {
    if (!this.bank || !this.clipFor('fall')) return this.body.rotation.x < -0.7;
    if (this.full.weight < 0.5) return false;
    const p = this.full.progress;
    return (this.fullState === 'fall' && p > 0.6) || this.fullState === 'down' || (this.fullState === 'getup' && p < 0.4);
  }

  get kneeling(): boolean {
    return (this.fullState === 'arrested' || this.fullState === 'cower') && this.full.weight > 0.5;
  }

  get aimAmount(): number {
    return this.bank && this.aimClip(this.armed) ? this.aim.weight * (1 - this.full.weight) : this.fakeAim;
  }

  get showsWeapon(): boolean {
    if (this.weapon === null || this.hideWeapon > 0) return false;
    if (this.body.rotation.x < -0.7) return false;
    return !OUT_OF_PLAY.has(this.fullState) || this.full.weight < 0.5;
  }

  hasClip(name: string): boolean {
    return this.bank?.has(name) ?? false;
  }

  setOutfit(outfit: Outfit): void {
    Object.assign(this.outfit, outfit);
    SLOTS.forEach((slot, i) => {
      const c = slot === 'badge' || slot === 'lens' ? undefined : this.outfit[slot as OutfitSlot];
      if (c === undefined) this.batch.defaultColour(i, this.palette[i]);
      else this.palette[i].set(c);
    });
  }

  hold(weapon: HeldWeaponKind | null, aiming = true): void {
    this.weapon = weapon;
    this.armed = aiming ? poseForWeapon(weapon) : false;
  }

  attach(input: CharacterTemplateInput): void {
    const t = (this.template = completeTemplate(input));
    this.rig = t.rig.clone(true);
    this.bones = t.boneNames.map((name) => this.rig!.getObjectByName(name) ?? this.rig!);
    this.walkSpeed = t.walkSpeed;
    this.runSpeed = t.runSpeed;
    this.bank = t.bank;
    this.pose = new Pose(t.bank);
    this.animBones = t.bank.bones.map((n) => this.rig!.getObjectByName(n) ?? null);
    this.armR = this.rig.getObjectByName('armR') ?? null;
    this.armL = this.rig.getObjectByName('armL') ?? null;
    this.chest = this.rig.getObjectByName('chest') ?? null;
    this.fakeRest.length = 0;
    for (const bone of [this.armR, this.armL, this.chest]) {
      if (bone && !t.bank.bones.includes(bone.name)) this.fakeRest.push({ bone, q: bone.quaternion.clone() });
    }
    this.full.clear();
    this.aim.clear();
    this.act.clear();
    this.fullState = 'none';
    this.downPhase = 'none';
    this.aimPose = false;
    this.actKind = 'none';
    this.setOutfit({});
    this.rig.updateMatrixWorld(true);
  }

  update(dt: number, groundSpeed: number, down = false, downLeft = Infinity, visible = true): void {
    if (!(dt > 0)) dt = 0;
    this.flashTime = Math.max(0, this.flashTime - dt);
    this.staggerTime = Math.max(0, this.staggerTime - dt);
    this.hailTime = Math.max(0, this.hailTime - dt);
    this.cheerTime = Math.max(0, this.cheerTime - dt);
    this.enterTime = Math.max(0, this.enterTime - dt);
    this.hideWeapon = Math.max(0, this.hideWeapon - dt);
    this.punchTime = Math.max(0, this.punchTime - dt);
    this.shootTime = Math.max(0, this.shootTime - dt);
    this.throwTime = Math.max(0, this.throwTime - dt);

    const kneels = this.arrested && this.has('Arrested');
    const lyingDown = kneels ? false : down || this.arrested;
    const clipFall = this.has('Fall') || this.has('Down');

    const lyingFake = lyingDown && !clipFall;
    const leanTarget = lyingFake ? -Math.PI / 2 : lyingDown ? 0 : this.leanFor(groundSpeed);
    this.body.rotation.x += (leanTarget - this.body.rotation.x) * Math.min(1, dt * (lyingFake || this.staggerTime > 0 ? 12 : 8));
    this.body.position.y = lyingFake ? 0.15 : 0;

    const bank = this.bank;
    const pose = this.pose;
    if (!bank || !pose || !this.rig) {
      this.wasDown = lyingDown;
      return;
    }

    this.stepDown(lyingDown, downLeft);
    const want = this.wantFull(groundSpeed);
    const full = this.full;
    if (want !== this.fullState || (want === 'stagger' && this.restagger)) {
      this.restagger = false;
      this.fullState = want;
      if (want === 'none') {
        full.target = 0;
        full.rate = 1 / FULL_FADE_OUT;
      } else {
        const spec = FULL_SPECS[want];
        const [clip, speed] = want === 'getup' ? this.getUp(lyingDown, downLeft) : [this.clipFor(want)!, 1];
        full.play(clip, spec.loop, 0, speed, spec.fade);
        full.target = 1;
        full.rate = 1 / spec.fade;
      }
    }
    full.step(dt);

    const walk = bank.get('Walk');
    const run = bank.get('Run');
    const idle = bank.get('Idle');
    const moving = clamp01((groundSpeed - 0.15) / 0.5);
    const runW = run ? clamp01((groundSpeed - RUN_FROM) / (RUN_TO - RUN_FROM)) : 0;
    const walkStride = this.walkSpeed * (walk?.duration ?? 1);
    const runStride = this.runSpeed * (run?.duration ?? 0.625);
    const stride = walkStride + (runStride - walkStride) * runW;
    this.gait = (this.gait + (dt * groundSpeed) / Math.max(0.1, stride)) % 1;
    this.idleTime += dt;

    if (visible) {
      pose.rest();
      const all = bank.all;
      const wIdle = walk ? 1 - moving : 1;
      const wWalk = walk ? moving * (1 - runW) : 0;
      const wRun = moving * runW;
      let acc = 0;
      if (idle && wIdle > 0) pose.overlay(idle, this.idleTime % idle.duration, wIdle / (acc += wIdle), all);
      if (walk && wWalk > 0) pose.overlay(walk, this.gait * walk.duration, wWalk / (acc += wWalk), all);
      if (run && wRun > 0) pose.overlay(run, this.gait * run.duration, wRun / (acc += wRun), all);
      full.apply(pose, all);
    }

    const block = 1 - full.weight;
    const armed = OUT_OF_PLAY.has(this.fullState) ? false : this.armed;
    const aimClip = this.aimClip(armed);
    const aim = this.aim;
    if (aimClip) {
      if (armed !== this.aimPose || aim.cur.clip !== aimClip) aim.play(aimClip, true, aim.cur.time, 1, 0.12);
      this.aimPose = armed;
      aim.target = 1;
    } else {
      aim.target = 0;
    }
    aim.rate = 12;
    aim.step(dt);
    if (visible) aim.apply(pose, bank.upper, block);
    this.stepAct(dt);
    const fakeArmed = armed !== false && !aimClip;
    this.fakeAim += ((fakeArmed ? 1 : 0) - this.fakeAim) * Math.min(1, dt * 12);
    if (!visible) {
      this.wasDown = lyingDown;
      return;
    }
    this.act.apply(pose, bank.upper, block);
    pose.apply(this.animBones);

    for (const r of this.fakeRest) r.bone.quaternion.copy(r.q);
    if (this.fakeAim > 0.01) {
      this.swing(this.armR, -1.35 * this.fakeAim);
      if (armed === 'two' || armed === 'rocket' || (!fakeArmed && this.fakeAim > 0)) {
        this.swing(this.armL, -1.2 * this.fakeAim);
      }
    }
    if (this.shootTime > 0) this.swing(this.armR, -0.35 * (this.shootTime / SHOOT_SECONDS));
    if (this.punchTime > 0) this.fakePunch();
    if (this.throwTime > 0) {
      const k = 1 - this.throwTime / THROW_SECONDS;
      this.swing(this.armR, k < 0.4 ? -2.6 * (k / 0.4) : -2.6 + 1.8 * ((k - 0.4) / 0.6));
    }
    if (this.hailTime > 0 && !this.has('Hail')) this.swing(this.armR, -2.7 + 0.25 * Math.sin(this.idleTime * 12));
    if (this.cheerTime > 0 && !this.has('Cheer') && groundSpeed < 0.8) {
      this.swing(this.armR, -2.8);
      this.swing(this.armL, -2.8);
    }
    if (this.staggerTime > 0 && !this.has('Stagger') && this.chest) {
      fakeQ.setFromAxisAngle(X_AXIS, STAGGER_LEAN * (this.staggerTime / STAGGER_SECONDS));
      this.chest.quaternion.multiply(fakeQ);
    }
    this.wasDown = lyingDown;
    this.rig.updateMatrixWorld(true);
  }

  punch(step = 0): void {
    const clip = this.bank?.get(PUNCH_CLIP[((step % 3) + 3) % 3]);
    if (clip) {
      this.startAct('punch', clip, false, PUNCH_FROM, PUNCH_SPEED, 0.05);
      return;
    }
    this.punchTime = PUNCH_SECONDS * (step === 2 ? 1.4 : 1);
    this.punchStep = step;
  }

  shoot(): void {
    const pose = this.armed === false ? 'one' : this.armed;
    const clip = this.bank?.get(SHOOT_CLIP[pose]);
    if (clip && this.aimClip(pose)) this.startAct('shoot', clip, false, 0, 1, 0.03);
    else this.shootTime = SHOOT_SECONDS;
  }

  throw(): void {
    const clip = this.bank?.get('Throw');
    if (clip) {
      this.startAct('throw', clip, false, THROW_FROM, THROW_SPEED, 0.04);
      this.hideWeapon = (clip.duration - THROW_FROM) / THROW_SPEED;
    } else {
      this.throwTime = THROW_SECONDS;
      this.hideWeapon = THROW_SECONDS;
    }
  }

  stagger(seconds = STAGGER_SECONDS): void {
    if (seconds > this.staggerTime + 0.05) this.restagger = this.staggerTime > 0;
    this.staggerTime = Math.max(this.staggerTime, seconds);
  }

  followStagger(simSeconds: number): void {
    if (simSeconds > this.simStagger + 1e-3) this.stagger(simSeconds);
    this.simStagger = simSeconds;
  }

  hail(seconds = 1): void {
    this.hailTime = Math.max(this.hailTime, seconds);
  }

  cheer(seconds = 2.5): void {
    this.cheerTime = Math.max(this.cheerTime, seconds);
  }

  enterCar(): number {
    const clip = this.bank?.get('EnterCar');
    if (!clip) return 0;
    this.enterTime = clip.duration;
    return clip.duration;
  }

  flash(seconds = FLASH_SECONDS): void {
    this.flashTime = Math.max(this.flashTime, seconds);
  }

  gripMatrix(out: THREE.Matrix4): boolean {
    const g = this.template?.grip;
    const arm = this.armR;
    if (!g || !arm) return false;
    gripQ.identity();
    for (let o: THREE.Object3D | null = arm; o && o !== this.rig; o = o.parent) gripQ.premultiply(o.quaternion);
    gripQ.multiply(g.quaternion);
    gripQ.slerp(IDENTITY_Q, clamp01(this.aimAmount));
    gripP.copy(g.position).applyMatrix4(arm.matrixWorld);
    out.compose(gripP, gripQ, ONE_VEC);
    return true;
  }

  reset(): void {
    this.full.clear();
    this.aim.clear();
    this.act.clear();
    this.fullState = 'none';
    this.downPhase = 'none';
    this.actKind = 'none';
    this.aimPose = false;
    this.wasDown = false;
    this.restagger = false;
    this.simStagger = 0;
    this.arrested = this.cowering = this.riding = false;
    this.weapon = null;
    this.armed = false;
    this.fakeAim = 0;
    this.punchTime = this.shootTime = this.throwTime = this.staggerTime = 0;
    this.hailTime = this.cheerTime = this.enterTime = this.hideWeapon = 0;
    this.body.rotation.x = 0;
    this.body.position.y = 0;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.batch.forget(this);
  }

  moveTo(batch: CharacterBatch): void {
    if (batch === this.batch) return;
    this.batch.forget(this);
    this.batch = batch;
    batch.adopt(this);
  }

  write(data: Float32Array, at: number, boneCount: number): void {
    if (this.rig) {
      for (let b = 0; b < boneCount; b++) data.set(this.bones[b].matrixWorld.elements, at + b * 16);
    } else {
      data.set(this.placeholder.elements, at);
    }
    let o = at + boneCount * 16;
    for (const c of this.palette) {
      data[o] = c.r;
      data[o + 1] = c.g;
      data[o + 2] = c.b;
      o += 4;
    }
    data[o] = this.flashTime > 0 ? 0.9 : 0;
    const look = this.outfit.look;
    data[o + 1] = look?.hair ?? 0;
    data[o + 2] = (look?.hat ?? 0) + 16 * (look?.face ?? 0);
    data[o + 3] = (look?.back ?? 0) + 8 * (look?.pattern ?? 0);
  }

  private has(name: string): boolean {
    return this.bank?.has(name) ?? false;
  }

  private clipFor(state: Exclude<FullState, 'none'>): ClipData | null {
    return this.bank?.get(FULL_SPECS[state].clip) ?? null;
  }

  private aimClip(pose: ArmedPose): ClipData | null {
    return pose === false ? null : (this.bank?.get(AIM_CLIP[pose]) ?? null);
  }

  private stepDown(lyingDown: boolean, downLeft: number): void {
    const hasGetUp = this.has('GetUp');
    if (lyingDown !== this.wasDown) {
      if (lyingDown) this.downPhase = this.has('Fall') ? 'fall' : this.has('Down') ? 'down' : 'none';
      else if (this.downPhase === 'fall' || this.downPhase === 'down') this.downPhase = hasGetUp ? 'getup' : 'none';
    }
    switch (this.downPhase) {
      case 'fall':
        if (this.fullState === 'fall' && this.full.finished) this.downPhase = this.has('Down') ? 'down' : 'fall';
        if (lyingDown && hasGetUp && downLeft < GETUP_LEAD && this.full.progress > 0.5) this.downPhase = 'getup';
        break;
      case 'down':
        if (lyingDown && hasGetUp && downLeft < GETUP_LEAD) this.downPhase = 'getup';
        break;
      case 'getup':
        if (lyingDown && downLeft > GETUP_LEAD + 0.3) this.downPhase = this.has('Down') ? 'down' : 'none';
        else if (!lyingDown && this.fullState === 'getup' && this.full.finished) this.downPhase = 'none';
        break;
    }
  }

  private wantFull(speed: number): FullState {
    if (this.arrested && this.has('Arrested')) return 'arrested';
    if (this.downPhase !== 'none') return this.clipFor(this.downPhase) ? this.downPhase : 'none';
    if (this.riding && this.has('Ride')) return 'ride';
    if (this.enterTime > 0) return this.has('EnterCar') ? 'enter' : 'none';
    if (this.cowering && this.has('Cower')) return 'cower';
    if (this.cheerTime > 0 && speed < 0.8 && this.has('Cheer')) return 'cheer';
    if (this.staggerTime > 0 && this.has('Stagger')) return 'stagger';
    return 'none';
  }

  private getUp(lyingDown: boolean, downLeft: number): [ClipData, number] {
    const slow = this.clipFor('getup')!;
    const rate = (d: number) => (lyingDown ? Math.min(GETUP_RUSH, Math.max(1, d / Math.max(0.05, downLeft))) : 1.6);
    const fast = this.bank?.get('GetUpFast');
    const s = rate(slow.duration);
    if (!fast || s <= GETUP_FAST_ABOVE) return [slow, s];
    return [fast, lyingDown ? rate(fast.duration) : 1];
  }

  private startAct(
    kind: CharacterModel['actKind'],
    clip: ClipData,
    loop: boolean,
    from: number,
    speed: number,
    fade: number,
  ): void {
    this.act.play(clip, loop, from, speed, fade);
    this.act.target = 1;
    this.act.rate = 1 / fade;
    this.actKind = kind;
  }

  private stepAct(dt: number): void {
    const act = this.act;
    const hail = this.hailTime > 0 ? this.bank?.get('Hail') : null;
    if (this.actKind === 'hail' && !hail) {
      this.actKind = 'none';
    } else if (hail && (this.actKind === 'none' || (this.actKind !== 'hail' && act.finished))) {
      this.startAct('hail', hail, true, 0, 1, 0.15);
    }
    if (this.actKind !== 'none' && this.actKind !== 'hail' && act.finished) this.actKind = 'none';
    if (this.actKind === 'none' && act.target !== 0) {
      act.target = 0;
      act.rate = 8;
    }
    act.step(dt);
  }

  private leanFor(speed: number): number {
    if (this.staggerTime > 0 && !this.has('Stagger')) return STAGGER_LEAN * 0.6;
    if (this.has('Run')) return 0;
    return Math.min(0.14, Math.max(0, (speed - RUN_FROM) * 0.06));
  }

  private swing(bone: THREE.Object3D | null, angle: number): void {
    if (!bone) return;
    fakeQ.setFromAxisAngle(X_AXIS, angle);
    bone.quaternion.multiply(fakeQ);
  }

  private fakePunch(): void {
    const dur = PUNCH_SECONDS * (this.punchStep === 2 ? 1.4 : 1);
    const t = 1 - this.punchTime / dur;
    const reach = t < 0.3 ? t / 0.3 : (1 - t) / 0.7;
    const arm = this.punchStep === 1 ? this.armL : this.armR;
    this.swing(arm, (this.punchStep === 2 ? -1.8 : -1.5) * reach);
    if (this.punchStep === 2 && this.chest) {
      fakeQ.setFromAxisAngle(Y_AXIS, -0.5 * reach);
      this.chest.quaternion.multiply(fakeQ);
    }
  }
}

// ============================================================================
// 4. HeldWeapons (`heldWeapons.ts`) — 1 Instanced Draw Call for All 11 Weapons
// ============================================================================

const HELD_LIST: readonly HeldWeaponKind[] = [
  'pistol',
  'smg',
  'shotgun',
  'grenade',
  'molotov',
  'rocket',
  'horn',
  'taser',
  'stinger',
  'smoke',
  'charge',
];

const HELD_ROOT_NAMES: Record<HeldWeaponKind, string> = {
  pistol: 'pistol',
  smg: 'smg',
  shotgun: 'shotgun',
  grenade: 'grenade',
  molotov: 'molotov',
  rocket: 'rocket_launcher',
  horn: 'air_horn',
  taser: 'taser',
  stinger: 'stinger',
  smoke: 'smoke_grenade',
  charge: 'sticky_charge',
};

const MUZZLE_GUESS: Record<HeldWeaponKind, number> = {
  pistol: 0.2,
  smg: 0.38,
  shotgun: 0.73,
  grenade: 0,
  molotov: 0,
  rocket: 0.76,
  horn: 0.2,
  taser: 0.15,
  stinger: 0,
  smoke: 0,
  charge: 0,
};

const MUZZLE_HEIGHT_GUESS: Record<HeldWeaponKind, number> = {
  pistol: 0.05,
  smg: 0.07,
  shotgun: 0.07,
  grenade: 0,
  molotov: 0,
  rocket: 0.11,
  horn: 0.06,
  taser: 0.05,
  stinger: 0,
  smoke: 0,
  charge: 0,
};

const heldHandM = new THREE.Matrix4();
const heldWorldM = new THREE.Matrix4();
const heldInvM = new THREE.Matrix4();

export class HeldWeapons {
  readonly mesh: THREE.InstancedMesh;
  private readonly sel: THREE.InstancedBufferAttribute;
  private readonly muzzle = { ...MUZZLE_GUESS };
  private readonly muzzleHeight = { ...MUZZLE_HEIGHT_GUESS };
  loaded = false;
  private warned = false;
  private disposed = false;

  constructor(
    url = '',
    private readonly capacity = 64,
  ) {
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = glslAfter(shader.vertexShader, '#include <common>', 'attribute float aWeapon;\nattribute float aSel;');
      shader.vertexShader = glslAfter(
        shader.vertexShader,
        '#include <begin_vertex>',
        'if (abs(aWeapon - aSel) > 0.5) transformed = vec3(0.0);',
      );
    };
    material.customProgramCacheKey = () => 'fresnel-held-weapons-v1';

    const geometry = new THREE.BufferGeometry();
    this.sel = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aSel', this.sel);
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'held-weapons';

    if (url) {
      new GLTFLoader().loadAsync(url).then(
        (gltf) => {
          if (!this.disposed) this.useModel(gltf.scene);
        },
        (err) => {
          if (!this.disposed) console.warn(`[HeldWeapons] Failed to load ${url}:`, err);
        },
      );
    }
  }

  flush(batches: ReadonlyArray<{ readonly shown: readonly CharacterModel[] }>): void {
    let n = 0;
    if (this.loaded) {
      outer: for (const b of batches) {
        for (const m of b.shown) {
          if (!m.showsWeapon || !m.weapon || !m.gripMatrix(heldHandM)) continue;
          if (n >= this.capacity) {
            if (!this.warned) {
              console.warn(`[HeldWeapons] capacity ${this.capacity} reached`);
              this.warned = true;
            }
            break outer;
          }
          heldWorldM.multiplyMatrices(m.instanceMatrix, heldHandM);
          this.mesh.setMatrixAt(n, heldWorldM);
          this.sel.array[n] = HELD_LIST.indexOf(m.weapon);
          n++;
        }
      }
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n === 0) return;
    uploadAttrRange(this.mesh.instanceMatrix, n);
    uploadAttrRange(this.sel, n);
  }

  muzzleOf(model: CharacterModel, out: THREE.Vector3): boolean {
    if (!model.weapon || !model.gripMatrix(heldHandM)) return false;
    heldWorldM.multiplyMatrices(model.instanceMatrix, heldHandM);
    out.set(0, this.muzzleHeight[model.weapon], this.muzzle[model.weapon]).applyMatrix4(heldWorldM);
    return true;
  }

  useModel(scene: THREE.Object3D): void {
    if (this.disposed) return;
    const parts: THREE.BufferGeometry[] = [];
    const colour = new THREE.Color();
    for (const kind of HELD_LIST) {
      const root = scene.getObjectByName(HELD_ROOT_NAMES[kind]);
      if (!root) continue;
      const m = root.userData?.muzzle;
      if (typeof m === 'number') this.muzzle[kind] = m;
      const bore =
        root.getObjectByName(`${HELD_ROOT_NAMES[kind]}_muzzle`) ??
        root.getObjectByName(`${HELD_ROOT_NAMES[kind]}_barrel`);
      if (bore?.parent === root) this.muzzleHeight[kind] = bore.position.y;
      root.updateMatrixWorld(true);
      heldInvM.copy(root.matrixWorld).invert();
      root.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh) return;
        const mesh = o as THREE.Mesh;
        const geo = (mesh.geometry as THREE.BufferGeometry).clone();
        for (const name of Object.keys(geo.attributes)) {
          if (name !== 'position' && name !== 'normal') geo.deleteAttribute(name);
        }
        geo.applyMatrix4(heldWorldM.multiplyMatrices(heldInvM, mesh.matrixWorld));
        if (!geo.getAttribute('normal')) geo.computeVertexNormals();
        const nonIdx = geo.index ? geo.toNonIndexed() : geo;
        const count = nonIdx.getAttribute('position').count;
        const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
        colour.copy(mat?.color ?? new THREE.Color(0x2a2f3a));
        const rgb = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
          rgb[i * 3] = colour.r;
          rgb[i * 3 + 1] = colour.g;
          rgb[i * 3 + 2] = colour.b;
        }
        nonIdx.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
        nonIdx.setAttribute('aWeapon', new THREE.BufferAttribute(new Float32Array(count).fill(HELD_LIST.indexOf(kind)), 1));
        parts.push(nonIdx);
      });
    }
    const merged = parts.length ? mergeGeometries(parts) : null;
    for (const p of parts) p.dispose();
    if (!merged) return;
    merged.setAttribute('aSel', this.sel);
    const old = this.mesh.geometry;
    this.mesh.geometry = merged;
    old.dispose();
    this.loaded = true;
  }

  /** Free geometry, material and instanced GL buffers; late GLB loads are ignored. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

// ============================================================================
// 5. CharacterBodies — Unified 9-Body GLB Manager + HeldWeapons + ContactShadows
// ============================================================================

export class CharacterBodies {
  readonly batches: Record<BodyKind, CharacterBatch>;
  readonly batchList: readonly CharacterBatch[];
  readonly heldWeapons: HeldWeapons;
  readonly contactShadows: ContactShadows;

  constructor(
    scene: THREE.Scene,
    assetBaseUrl: string,
    opts: {
      castShadows?: boolean;
      shadowCapacity?: number;
      weaponCapacity?: number;
      cacheBust?: string;
      /** RNG for per-character animation desync; defaults to `Math.random`. */
      rng?: () => number;
    } = {},
  ) {
    const prefix = assetBaseUrl ? (assetBaseUrl.endsWith('/') ? assetBaseUrl : `${assetBaseUrl}/`) : '';
    const suffix = opts.cacheBust ? `?v=${encodeURIComponent(opts.cacheBust)}` : '';
    const batches = {} as Record<BodyKind, CharacterBatch>;
    for (const kind of BODY_KINDS) {
      const lazy = STORY_BODIES.includes(kind);
      const url = prefix ? `${prefix}${kind}.glb${suffix}` : '';
      const b = new CharacterBatch(url, kind, lazy ? 4 : 32, 192, lazy);
      if (opts.castShadows !== undefined) b.setCastShadows(opts.castShadows);
      if (opts.rng) b.rng = opts.rng;
      scene.add(b.mesh);
      batches[kind] = b;
    }
    this.batches = batches;
    this.batchList = BODY_KINDS.map((k) => batches[k]);
    this.heldWeapons = new HeldWeapons(prefix ? `${prefix}weapons.glb${suffix}` : '', opts.weaponCapacity ?? 64);
    scene.add(this.heldWeapons.mesh);
    this.contactShadows = new ContactShadows(opts.shadowCapacity ?? 256);
    scene.add(this.contactShadows.mesh);
  }

  create(kind: BodyKind, outfit: Outfit = {}): CharacterModel {
    return this.batches[kind].create(outfit);
  }

  setBody(model: CharacterModel, kind: BodyKind): void {
    model.moveTo(this.batches[kind]);
  }

  setCastShadows(cast: boolean): void {
    for (const b of this.batchList) b.setCastShadows(cast);
  }

  setLighting(night: number, skyTint?: THREE.ColorRepresentation, lampColor?: THREE.ColorRepresentation): void {
    characterSharedUniforms.uNight.value = night;
    if (skyTint !== undefined) characterSharedUniforms.uSkyTint.value.set(skyTint);
    if (lampColor !== undefined) characterSharedUniforms.uLampColor.value.set(lampColor);
  }

  /** Flush all 9 character batches, held weapons, and optional extra vehicle contact shadows in one pass! */
  flushAll(
    view?: CullBounds,
    appendExtraShadows?: (shadows: ContactShadows) => void,
  ): void {
    this.contactShadows.begin();
    for (const b of this.batchList) b.flush(this.contactShadows, view);
    this.heldWeapons.flush(this.batchList);
    if (appendExtraShadows) appendExtraShadows(this.contactShadows);
    this.contactShadows.end();
  }

  dispose(): void {
    for (const b of this.batchList) b.dispose();
    this.heldWeapons.dispose();
    this.contactShadows.dispose();
  }
}
