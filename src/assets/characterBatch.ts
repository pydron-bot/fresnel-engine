/**
 * GPU-Skinned Instanced GLB Character System (`src/assets/characterBatch.ts`):
 *  - `ClipBank`, `Pose`, `Layer`, `bake`: Zero-GC baked `Float32Array` keyframe sampling across all 22 skeletal
 *    clips (`Idle, Walk, Run, Fall, Down, GetUp, GetUpFast, Arrested, Cower, Cheer, EnterCar, Ride, Stagger,
 *    Aim, AimBoth, AimRocket, Shoot, ShootBoth, ShootRocket, Punch, Punch2, Uppercut, Throw, Hail`) with
 *    locomotion gait blending, whole-body crossfades, and upper-body bone masking (`armR, armL, chest, head`).
 *  - Bodies: the engine's humanoid rig (`./humanoid`: 18 bones with knees, elbows, spine, neck, hands and feet; upper
 *    body = `HUMANOID_UPPER_BONES`; held items on the `gripR` node) or the legacy 8-bone rig (`armR`, `legL` …).
 *  - Distance LOD (`CharacterLodOptions`): a GLB's `lod` 0 / 1 parts become a near and a far mesh per body, sharing
 *    one material and data texture; `split: false` keeps it to one draw per body.
 *  - `CharacterBatch` & `CharacterModel`: Merges each GLB body's rigid parts into ONE `BufferGeometry` tagged per
 *    vertex with `aBone`, `aSlot` (`skin, hair, shirt, pants, shoes, badge, accent, lens`), and `aVariant`
 *    (6 hairstyles, 7 hats, 4 bags, sunglasses), packing bone matrices + colors + variants + instance transform into
 *    a `FloatType` `DataTexture` (`uCrowdTex`, read with `textureLoad` in the vertex stage) and shading 6 procedural
 *    TSL shirt patterns (`crowdPattern`) — 1 draw call per body, on WebGPU and the WebGL 2 fallback!
 *  - `HeldWeapons`: Merges the game's held weapons (`HeldWeaponDef[]`) from one weapons GLB into 1 `InstancedMesh`
 *    tracking each armed character's right-hand `gripMatrix`.
 *  - `ContactShadows`: 1-draw analytical SDF rounded-rectangle contact shadows (standing circle, kneeling oval, lying body).
 *  - `CharacterBodies`: Manages one batch per game-defined GLB body (`<body>.glb`), optionally lazy-loaded.
 *
 * Rendering is WebGPU-native (three `WebGPURenderer` node materials, TSL); the same graphs compile to GLSL on the
 * renderer's WebGL 2 backend. Sampler budget: the batch material adds ONE texture (the crowd data, `textureLoad`, no
 * sampler) to three's Lambert inputs, so it stays far below WebGPU's 16-sampler limit.
 */
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, clamp, dot, float, floor, Fn, fract, If, instanceIndex, int, ivec2, length, max,
  min, mix, mod, modelWorldMatrix, normalGeometry, normalize, normalLocal, positionGeometry, positionLocal,
  positionPrevious, positionWorld, pow, select, smoothstep, step, texture, uniform, uv, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { NO_CUT, setShadowCut } from '../webgpu/core/shadowCut';
import { declareTwinShape } from '../webgpu/core/twinShape';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bakeTrack, type BakedTrack } from '../animation/bakedTrack';
import { characterSharedUniforms, crowdRim } from './crowdLight';
import { LivelyFace, LivelyFaces, someFace, type FaceLook } from './livelyFaces';
import { HUMANOID_BLEND, HUMANOID_VARIANT, variantTag } from './humanoid/body';
import { faceFitOf, farFace, isHairPart, isHeadPart } from './humanoid/face';
import type { HairStyle } from './humanoid/hair';
import { FaceMotion } from './humanoid/faceMotion';
import { HUMANOID_BONES, HUMANOID_GRIP_R, HUMANOID_UPPER_BONES, type HumanoidDims } from './humanoid/rig';
import { attachHumanoidHelpers, bindHumanoidHelpers, dimsFromRig } from './humanoid/helpers';
import { fitBodyCapsules, type BodyCapsule } from './humanoid/keepHandsOut';

/** TSL node graphs mix many node types; typed loosely, checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Character body id (free-form, chosen by the game; also the body's GLB file stem). */
export type BodyKind = string;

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

/** Held weapon id (free-form, chosen by the game). */
export type HeldWeaponKind = string;

export type ArmedPose = false | 'one' | 'two' | 'rocket';

/** One held weapon in the weapons GLB. */
export interface HeldWeaponDef {
  /** Id passed to `CharacterModel.hold()`. */
  readonly id: HeldWeaponKind;
  /** Root node name in the weapons GLB (optional markers: `${node}_muzzle` / `${node}_barrel`). */
  readonly node: string;
  /** Aim pose while held (`false` = carried, not aimed — thrown items, tools). */
  readonly pose: ArmedPose;
  /** Muzzle forward offset (m) until the GLB node provides `userData.muzzle`. */
  readonly muzzle: number;
  /** Muzzle height (m) until the GLB provides a `_muzzle` / `_barrel` marker. */
  readonly muzzleHeight: number;
}

/** Aim pose of `weapon` according to `defs` (`false` when unarmed or unknown). */
export function poseForWeapon(weapon: HeldWeaponKind | null, defs: readonly HeldWeaponDef[]): ArmedPose {
  if (weapon === null) return false;
  for (const d of defs) if (d.id === weapon) return d.pose;
  return false;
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

export { BAKE_FPS, bakeTrack, type BakedTrack } from '../animation/bakedTrack';

/** Bones the upper-body layers (aim, shoot, punch, throw) drive: the humanoid rig's, and the legacy 8-bone rig's. */
export const UPPER_BONES: readonly string[] = ['armR', 'armL', ...HUMANOID_UPPER_BONES];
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

function constantAt(t: THREE.KeyframeTrack, rest: THREE.Vector3): boolean {
  const v = t.values;
  for (let i = 0; i + 2 < v.length; i += 3) {
    if (Math.abs(v[i] - rest.x) > 1e-4 || Math.abs(v[i + 1] - rest.y) > 1e-4 || Math.abs(v[i + 2] - rest.z) > 1e-4) {
      return false;
    }
  }
  return true;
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
  else s.time = Math.max(0, Math.min(s.time, d));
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
    return this.cur.clip === null || (!this.cur.loop && (this.cur.speed < 0 ? this.cur.time <= 0 : this.cur.time >= this.cur.clip.duration));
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

  /** `lift`: metres over the ground they lie at. */
  constructor(private readonly capacity = 256, private readonly lift = 0.032) {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shape = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aShape', this.shape);
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
    mat.lights = false;
    // Analytic rounded-rectangle SDF (standing circle, kneeling oval, lying body), soft-edged, alpha only.
    const shape = attribute('aShape', 'vec4');
    const vShape = varying(shape);
    const vP = varying(uv().sub(0.5).mul(2).mul(shape.xy.add(shape.z)));
    const h = vShape.xy;
    const r = min(h.x, h.y).mul(0.7);
    const q = abs(vP).sub(h.sub(r));
    const d = length(max(q, 0)).add(min(max(q.x, q.y), 0)).sub(r);
    const a = float(1).sub(smoothstep(vShape.z.mul(-0.7), vShape.z, d));
    mat.colorNode = vec4(0, 0, 0, 1);
    mat.opacityNode = a.mul(a).mul(vShape.w);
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
    this.m.set(c * sx, 0, s * sz, x, 0, 1, 0, y + this.lift, -s * sx, 0, c * sz, z, 0, 0, 0, 1);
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

/**
 * Procedural shirt patterns in body space `p` (`pattern` 0 plain, 1 stripes, 2 placket, 3 contrast sleeves,
 * 4 hi-vis bands, 5 floral; +8 on arm parts).
 */
const crowdPattern = Fn(([base, accent, patternF, p]: [N, N, N, N]) => {
  const pattern = int(floor(patternF.add(0.5)));
  const arm = pattern.greaterThanEqual(int(8));
  const k = select(arm, pattern.sub(int(8)), pattern);
  const out = vec3(base).toVar();
  out.assign(base);
  If(k.equal(int(1)), () => {
    out.assign(mix(base, accent, step(0.5, fract(p.y.mul(7.0)))));
  }).ElseIf(k.equal(int(2)).and(arm.not()), () => {
    out.assign(select(abs(p.x).lessThan(0.07).and(p.z.greaterThan(0.0)), accent, base));
  }).ElseIf(k.equal(int(3)).and(arm), () => {
    out.assign(accent);
  }).ElseIf(k.equal(int(4)).and(arm.not()), () => {
    const band = step(abs(p.y.sub(1.12)), 0.03).add(step(abs(p.y.sub(1.3)), 0.03));
    out.assign(select(band.greaterThan(0.5), vec3(0.75, 0.76, 0.78), vec3(0.75, 0.95, 0.05)));
  }).ElseIf(k.equal(int(5)), () => {
    const qy = p.y.mul(9.0);
    const qx = p.x.add(p.z).mul(9.0).add(step(1.0, mod(floor(qy), 2.0)).mul(0.5));
    const f = fract(vec2(qx, qy)).sub(0.5);
    const rr = length(f);
    const leaf = mix(base, vec3(0.1, 0.35, 0.18), 0.55);
    const c0 = select(abs(f.x.sub(f.y)).lessThan(0.09).and(rr.greaterThan(0.3)), leaf, base);
    const c1 = select(rr.lessThan(0.3), accent, c0);
    out.assign(select(rr.lessThan(0.09), mix(accent, vec3(1.0, 0.95, 0.8), 0.7), c1));
  });
  return out;
});

/** Row layout of the crowd data texture after the bone matrices: palette (8), misc (1), instance transform (4). */
const MISC_TEXEL = SLOTS.length;
const INST_TEXEL = SLOTS.length + 1;

const FLASH_SECONDS = 0.09;
/** The ways a person stands about (a rig without a clip uses `Idle`). */
const IDLE_CLIPS = ['Idle', 'IdleHip', 'Idle', 'IdleFold'] as const;
const EXTRA_TEXELS = SLOTS.length + 1 + 4;
const START_CAPACITY = 24;
export const CHARACTER_CULL_MARGIN = 10;
/** A person for the frustum test, m: standing, lying or thrown about by a ragdoll, with their contact shadow. */
export const CHARACTER_CULL_RADIUS = 3;
const personSphere = new THREE.Sphere(new THREE.Vector3(), CHARACTER_CULL_RADIUS);

export interface CharacterTemplate {
  rig: THREE.Object3D;
  boneNames: string[];
  /** Each bone's rest transform in model space, inverted (left out: the meshes are in their bones' frames). */
  bindInverse?: THREE.Matrix4[];
  bank: ClipBank;
  walkSpeed: number;
  runSpeed: number;
  palette: THREE.Color[];
  /** Held item's origin and axes in the `bone`'s frame (the humanoid's `gripR` node; legacy rigs: `armR`). */
  grip: { position: THREE.Vector3; quaternion: THREE.Quaternion; bone?: string };
  /** Where a lively face goes (left out: the body has no near head it could stand in for). */
  faceFit?: THREE.Matrix4;
  /** The cut its own hair is nearest to, and whether what it wears there is a cap (`always`: whatever hair is picked). */
  ownHair?: { cut: HairStyle; cap: boolean; always: boolean };
  /** Pre-fitted torso/thigh capsules for `keepHandsOut` (only populated when `bodyCapsules: true`). */
  capsules?: readonly BodyCapsule[];
  /** Humanoid dimensions for per-instance helper bone updates (only populated when `helpers: true`). */
  helperDims?: HumanoidDims;
}

/**
 * Distance LOD of a batch (a humanoid GLB's `lod` 0 / 1 parts): people within `distance` m of the eye draw the near
 * model, the rest the far one. `split`: near and far people in one frame each get their mesh (up to 2 draws per
 * body); off, the body draws all its people at one LOD — near when anyone is within `distance` (1 draw, as without
 * LODs: for draw-call-bound tiers). 10 % hysteresis either way. `near` (with `split`): the most people drawn near at
 * once in all of a {@link CharacterBodies}, the closest first, so that a crowd round the camera costs no more than a few.
 */
export interface CharacterLodOptions {
  distance: number;
  split: boolean;
  near?: number;
}

/**
 * Lively faces in a crowd: the `count` people nearest to the eye, within `distance` m and drawn near, have a face that
 * moves (`LivelyFaces`), all of them in one draw together; everyone else is drawn as before.
 */
export interface CharacterFaceOptions {
  /** Default 4. */
  count?: number;
  /** Default 12. */
  distance?: number;
  /** Eyes, brows and a mouth for the small bodies farther off, 22 triangles each and no draw (default true). */
  far?: boolean;
}

/** A face look's number is below this; from it on a lively face stands in for the head. */
const LIVELY = 4;
const HEAD_VARIANT = variantTag(HUMANOID_VARIANT.FACE, 0, 1, 2, 3);
/** Picked by nobody: a lively face brings its own hair. */
const NO_HAIR = 7, ANY_HAIR = variantTag(HUMANOID_VARIANT.HAIR, 0, 1, 2, 3, 4, 5, 6);
/** `CrowdLook.hair` as a cut, and each cut as the still hair that is most like it. */
const CUT_OF: readonly (HairStyle | null)[] = [null, 'buzz', 'curly', 'tied', 'none', 'long'];
const STILL_OF: Readonly<Record<HairStyle, number>> = { none: 4, buzz: 1, parted: 0, curly: 2, long: 5, tied: 3, locs: 5, shaved: 0, thinning: 1 };
/** The still head goes when a lively face stands in; what a face wears stays. */
const withLively = (variant: number, headPart: boolean): number => {
  if (headPart && variant < 0) return HEAD_VARIANT;
  return variant >> 8 === HUMANOID_VARIANT.FACE ? variant | ((variant & 15) << LIVELY) : variant;
};

const nearPeople: CharacterModel[] = [];
/** Leave only the `most` closest of the people drawn near so; who was near before keeps the place against somebody up to 10 % closer. */
function capNear(batches: readonly CharacterBatch[], most: number): void {
  nearPeople.length = 0;
  // A body without a far model has nothing else to show.
  for (const b of batches) if (b.hasFarLod) for (const model of b.gathered) if (!model.lodFar) nearPeople.push(model);
  if (nearPeople.length > most) {
    const at = (m: CharacterModel) => m.lodDistance * (m.lodHeld ? 0.9 : 1);
    nearPeople.sort((a, b) => at(a) - at(b));
    for (let i = most; i < nearPeople.length; i++) nearPeople[i].lodFar = true;
  }
  nearPeople.length = 0;
}

export type CharacterTemplateInput = Omit<CharacterTemplate, 'bank' | 'runSpeed' | 'grip'> &
  Partial<Pick<CharacterTemplate, 'bank' | 'runSpeed' | 'grip'>> & { clips?: THREE.AnimationClip[] };

export { characterSharedUniforms };

/**
 * Crowd vertex/fragment graph: bone-from-texture skinning, variant culling and the outfit / pattern / rim shading,
 * reading row `instanceIndex + rowOffset` of the crowd data texture (the far LOD's mesh starts after the near rows).
 */
function buildCrowdNodes(crowdTex: N, boneCount: N, rowOffset: N): { position: N; normal: N; color: N; emissive: N } {
  const row = int(instanceIndex).add(int(rowOffset));
  const texel = (col: N): N => crowdTex.load(ivec2(col, row));
  // The vertex's bone, a second one it may blend toward (a bending joint), how much, and its baked shade.
  const aBone = attribute('aBone', 'vec4');
  const aSlot = attribute('aSlot', 'float');
  const aVariant = attribute('aVariant', 'float');
  const extra = int(boneCount).mul(int(4));
  const b = int(aBone.x.add(0.5)).mul(int(4));
  const b2 = int(aBone.y.add(0.5)).mul(int(4));
  const column = (i: number): N => mix(texel(b.add(int(i))), texel(b2.add(int(i))), aBone.z);
  const m0 = column(0), m1 = column(1), m2 = column(2), m3 = column(3);
  const i0 = texel(extra.add(int(INST_TEXEL)));
  const i1 = texel(extra.add(int(INST_TEXEL + 1)));
  const i2 = texel(extra.add(int(INST_TEXEL + 2)));
  const i3 = texel(extra.add(int(INST_TEXEL + 3)));
  const misc = texel(extra.add(int(MISC_TEXEL)));

  // Variant parts (hair / hat / bag / shades): hidden unless the character's pick bit is set in the part's mask.
  const v = int(aVariant.add(0.5));
  const group = v.div(int(256));
  const mask = v.sub(group.mul(int(256)));
  const pick = select(
    group.equal(int(0)),
    misc.g,
    select(group.equal(int(1)), mod(misc.b, 16.0), select(group.equal(int(2)), mod(misc.a, 8.0), floor(misc.b.div(16.0)))),
  );
  const hidden = aVariant.greaterThanEqual(0.0).and(mask.shiftRight(int(pick.add(0.5))).bitAnd(int(1)).equal(int(0)));

  // Body space (bone matrix), then the instance transform (root × body) stored in the same row.
  const body = m0.mul(positionGeometry.x).add(m1.mul(positionGeometry.y)).add(m2.mul(positionGeometry.z)).add(m3).xyz;
  const local = select(hidden, vec3(0), body);
  const position = i0.mul(local.x).add(i1.mul(local.y)).add(i2.mul(local.z)).add(i3).xyz;

  const objN = m0.xyz.mul(normalGeometry.x).add(m1.xyz.mul(normalGeometry.y)).add(m2.xyz.mul(normalGeometry.z));
  const ns = objN.div(vec3(dot(i0.xyz, i0.xyz), dot(i1.xyz, i1.xyz), dot(i2.xyz, i2.xyz)));
  const normal = i0.xyz.mul(ns.x).add(i1.xyz.mul(ns.y)).add(i2.xyz.mul(ns.z));
  const instN = i0.xyz.mul(objN.x).add(i1.xyz.mul(objN.y)).add(i2.xyz.mul(objN.z));
  const vWorldN = varying(normalize(modelWorldMatrix.mul(vec4(instN, 0)).xyz));

  // Outfit: slot colour + accent per instance; shirt slots carry the pattern id (+8 on arms).
  const s = int(aSlot.add(0.5));
  const arm = s.greaterThanEqual(int(16));
  const slot = select(arm, s.sub(int(16)), s);
  const vPart = varying(vec4(texel(extra.add(slot)).rgb, aBone.w));
  const vAccent = varying(texel(extra.add(int(ACCENT_SLOT))).rgb);
  const vFlash: N = varying(misc.r);
  const vPattern = varying(select(slot.equal(int(SHIRT_SLOT)), floor(misc.a.div(8.0).add(0.01)).add(select(arm, 8.0, 0.0)), float(0)));
  const vBody = varying(body);

  const color = vec4(crowdPattern(vPart.rgb, vAccent, vPattern, vBody).mul(vPart.a), 1);
  const emissive = vec3(vFlash).add(crowdRim(vWorldN));
  return { position, normal, color, emissive };
}

/** Lambert node material whose vertex normal comes from the crowd data (positionNode alone can't move normals). */
class CrowdLambertMaterial extends THREE.MeshLambertNodeMaterial {
  crowdNormal: N = null;

  override setupPosition(builder: THREE.NodeBuilder): THREE.Node {
    const p = super.setupPosition(builder);
    if (this.crowdNormal) normalLocal.assign(this.crowdNormal);
    // `instancedMesh()` wrote `previousInstanceMatrix * positionGeometry` into `positionPrevious`, which mismatches
    // crowd-skinned `positionLocal` (both un-skinned bind pose and row-compaction shifts). Reproject from `p` instead.
    if ((builder as N).needsPreviousData?.()) positionPrevious.assign(p);
    return p;
  }
}

/** Skin matrix scratch (`CharacterModel.write`). */
const skinM = new THREE.Matrix4();
const KEPT_ATTRIBUTES = new Set(['position', 'normal', 'color', HUMANOID_BLEND]);

function tagCharacterGeometry(
  geo: THREE.BufferGeometry,
  bone: number,
  slot: number,
  variant: number,
  arm: boolean,
  boneOf?: (humanoidBone: number) => number,
): void {
  const n = geo.getAttribute('position').count;
  const shade = geo.getAttribute('color');
  const blend = boneOf && geo.getAttribute(HUMANOID_BLEND);
  const skin = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const other = blend && blend.getY(i) > 0 ? boneOf(blend.getX(i)) : -1;
    skin[i * 4] = bone;
    skin[i * 4 + 1] = other < 0 ? bone : other;
    skin[i * 4 + 2] = other < 0 ? 0 : blend!.getY(i);
    skin[i * 4 + 3] = shade ? shade.getX(i) : 1;
  }
  geo.deleteAttribute('color');
  geo.deleteAttribute(HUMANOID_BLEND);
  geo.setAttribute('aBone', new THREE.BufferAttribute(skin, 4));
  geo.setAttribute('aSlot', new THREE.BufferAttribute(new Float32Array(n).fill(slot + (arm ? 16 : 0)), 1));
  geo.setAttribute('aVariant', new THREE.BufferAttribute(new Float32Array(n).fill(variant), 1));
}

function gripFrame(
  rig: THREE.Object3D,
  hand: THREE.Vector3 | null,
): { position: THREE.Vector3; quaternion: THREE.Quaternion; bone: string } {
  // Humanoid rig: the hand's grip node gives the held item's origin and axes in the hand's frame.
  const grip = rig.getObjectByName(HUMANOID_GRIP_R);
  if (grip?.parent) return { position: grip.position.clone(), quaternion: grip.quaternion.clone(), bone: grip.parent.name };
  const arm = rig.getObjectByName('armR');
  const position = hand ? hand.clone() : new THREE.Vector3(0, 0.58, 0);
  if (!arm) return { position, quaternion: new THREE.Quaternion(), bone: 'armR' };
  rig.updateMatrixWorld(true);
  const rest = new THREE.Quaternion();
  for (let o: THREE.Object3D | null = arm; o && o !== rig; o = o.parent) rest.premultiply(o.quaternion);
  const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(rest.clone().invert());
  const barrel = position.lengthSq() > 1e-6 ? position.clone().normalize() : new THREE.Vector3(0, 1, 0);
  const up = forward.sub(barrel.clone().multiplyScalar(forward.dot(barrel))).normalize();
  const side = new THREE.Vector3().crossVectors(up, barrel);
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, up, barrel));
  return { position, quaternion, bone: 'armR' };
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
  /** The near (or only) model's mesh. */
  readonly mesh: THREE.InstancedMesh;
  /**
   * The far LOD's mesh (same material; rows after the near ones). Draws only when the GLB has `lod` 1 parts, an eye
   * is given to `flush` and {@link lod} sends someone far.
   */
  readonly farMesh: THREE.InstancedMesh;
  /** Distance LOD (null: everyone near). */
  lod: CharacterLodOptions | null = null;
  /** Eyes, brows and a mouth for the far bodies too. Set it before the body is loaded. */
  farFaces = false;
  readonly models: CharacterModel[] = [];
  readonly shown: CharacterModel[] = [];
  live = 0;
  loaded = false;
  private template: CharacterTemplate | null = null;
  private boneCount = 1;
  private rowTexels = 4 + EXTRA_TEXELS;
  private capacity: number;
  private data: Float32Array;
  private readonly crowdTex: N;
  private readonly uBoneCount = uniform(1);
  /** Per mesh (an object uniform): the far mesh's instances read the rows after the near ones. */
  private readonly uRowOffset = uniform(0).onObjectUpdate(({ object }) => (object?.userData?.crowdRowOffset as number | undefined) ?? 0);
  private hasFar = false;
  private farMode = false;
  private readonly m = new THREE.Matrix4();
  private warned = false;
  private readonly url: string;
  private loadStarted = false;
  private disposed = false;
  /** RNG for per-character animation desync (gait / idle phase). Inject a seeded `() => number` for determinism. */
  rng: () => number = Math.random;
  /** Held weapons known to this batch's models (resolves `CharacterModel.hold()` aim poses). */
  heldWeaponDefs: readonly HeldWeaponDef[] = [];
  /** See {@link CharacterBodiesOptions.moreClips}. */
  moreClips: ((kind: BodyKind, rig: THREE.Object3D) => readonly THREE.AnimationClip[]) | null = null;
  /** Opt-in 26 procedural helper bones on near-LOD characters (same vertex layout & shader; default `false`). */
  helpers = false;
  /** Opt-in pre-fitted torso/thigh capsules for `keepHandsOut` (default `false`). */
  bodyCapsules = false;

  get isDisposed(): boolean {
    return this.disposed;
  }

  constructor(
    url: string,
    readonly kind: BodyKind = 'default',
    capacity = START_CAPACITY,
    private readonly maxCapacity = 192,
    lazy = false,
  ) {
    this.url = url;
    this.capacity = capacity;
    this.data = new Float32Array(this.rowTexels * capacity * 4);
    this.crowdTex = texture(this.makeTexture());

    const capsule = new THREE.CapsuleGeometry(0.26, 1.08, 4, 8);
    tagCharacterGeometry(capsule, 0, SLOTS.indexOf('shirt'), -1, false);

    // One node material per batch: its vertex stage skins from the crowd texture (the shadow and depth pre-passes
    // reuse `positionNode`), its fragment stage shades outfit, pattern, hit flash and the sky/lamp rim.
    const nodes = buildCrowdNodes(this.crowdTex, this.uBoneCount, this.uRowOffset);
    const material = new CrowdLambertMaterial();
    material.positionNode = nodes.position;
    material.crowdNormal = nodes.normal;
    material.colorNode = nodes.color;
    (material as N).emissiveNode = nodes.emissive;
    material.name = `characters-${kind}`;
    declareTwinShape(material, 'fe-crowd', { nodes: [this.crowdTex, this.uBoneCount, this.uRowOffset] });
    setShadowCut(material, NO_CUT);

    // The instance matrices are allocated at `maxCapacity` once and never replaced: three's velocity path (motion
    // blur) caches a per-mesh clone of `instanceMatrix` at node-build time and copies the live array into it after
    // every object update, so swapping in a bigger attribute on growth would throw `RangeError: offset is out of
    // bounds` (and force a material rebuild / pipeline compile mid-game). Only the crowd data texture grows.
    // 192 rows × 64 B = 12 KB: cheap. `flush()` uploads only the live range.
    this.mesh = new THREE.InstancedMesh(capsule, material, Math.max(capacity, maxCapacity));
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.mesh.name = `characters-${kind}`;
    this.mesh.userData.crowdRowOffset = 0;

    // The far LOD: same material (one pipeline), its own geometry and instance matrices, also at `maxCapacity`.
    this.farMesh = new THREE.InstancedMesh(capsule, material, Math.max(capacity, maxCapacity));
    this.farMesh.count = 0;
    this.farMesh.visible = false;
    this.farMesh.frustumCulled = false;
    this.farMesh.castShadow = true;
    this.farMesh.receiveShadow = true;
    this.farMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.farMesh.name = `characters-${kind}-far`;
    this.farMesh.userData.crowdRowOffset = 0;

    if (url && !lazy) this.ensureLoaded();
  }

  /** Both LOD meshes (add both to the scene). */
  get meshes(): readonly THREE.InstancedMesh[] {
    return [this.mesh, this.farMesh];
  }

  /** True once a GLB with far-LOD parts is in. */
  get hasFarLod(): boolean {
    return this.hasFar;
  }

  setCastShadows(cast: boolean): void {
    this.mesh.castShadow = cast;
    this.farMesh.castShadow = cast;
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

  /**
   * Write every shown person's row (bones, outfit, transform) and contact shadow. `view` culls people off the map
   * window; `eye` (the camera, world space) picks each person's LOD (see {@link lod}). `frustum` (world space) also
   * leaves out the people the camera can't see: only for a frame in which nobody casts a shadow map shadow, as theirs
   * would go with them.
   */
  flush(shadows?: ContactShadows, view?: CullBounds, eye?: THREE.Vector3Like, frustum?: THREE.Frustum): void {
    this.gather(view, eye, frustum);
    if (eye && this.lod?.near !== undefined) capNear([this], this.lod.near);
    this.writeRows(shadows);
  }

  /** The first half of {@link flush}: who is shown, and at which LOD. */
  gather(view?: CullBounds, eye?: THREE.Vector3Like, frustum?: THREE.Frustum): void {
    let live = 0;
    const shown = this.shown;
    shown.length = 0;
    const lod = this.hasFar && eye && this.lod ? this.lod : null;
    let nearest = Infinity;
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
      if (frustum) {
        if (model.boundsCentre(personSphere.center) && !frustum.intersectsSphere(personSphere)) {
          // Where they stand all the same: a shot from behind the camera still starts at the gun (`muzzleOf`).
          model.body.updateMatrix();
          model.instanceMatrix.multiplyMatrices(model.root.matrixWorld, model.body.matrix);
          continue;
        }
      }
      if (shown.length >= this.capacity && !this.grow()) {
        if (!this.warned) {
          console.warn(`[CharacterBatch ${this.kind}] capacity ${this.capacity} reached`);
          this.warned = true;
        }
        break;
      }
      if (lod && eye) {
        const d = Math.hypot(w[12] - eye.x, w[13] - eye.y, w[14] - eye.z);
        model.lodDistance = d;
        if (d < nearest) nearest = d;
      }
      shown.push(model);
    }
    this.live = live;
    if (!lod) {
      this.farMode = false;
      for (const model of shown) model.lodFar = false;
    } else if (!lod.split) {
      // One draw for the body: everyone near while anyone is close.
      this.farMode = this.farMode ? nearest > lod.distance * 0.9 : nearest > lod.distance * 1.1;
      for (const model of shown) model.lodFar = this.farMode;
    } else {
      for (const model of shown) {
        model.lodHeld = !model.lodFar;
        model.lodFar = model.lodFar ? model.lodDistance > lod.distance * 0.9 : model.lodDistance > lod.distance * 1.1;
      }
    }
  }

  /** The people {@link gather} found, this frame. */
  get gathered(): readonly CharacterModel[] {
    return this.shown;
  }

  /** The second half of {@link flush}: the rows, the matrices and the contact shadows of who {@link gather} found. */
  writeRows(shadows?: ContactShadows): void {
    const shown = this.shown;
    let nearRows = 0;
    for (const model of shown) if (!model.lodFar) nearRows++;
    let row = 0;
    for (let pass = 0; pass < 2; pass++) {
      const far = pass === 1;
      const mesh = far ? this.farMesh : this.mesh;
      for (const model of shown) {
        if (model.lodFar !== far) continue;
        model.body.updateMatrix();
        this.m.multiplyMatrices(model.root.matrixWorld, model.body.matrix);
        model.instanceMatrix.copy(this.m);
        mesh.setMatrixAt(far ? row - nearRows : row, this.m);
        const at = row * this.rowTexels * 4;
        model.write(this.data, at, this.boneCount);
        this.data.set(this.m.elements, at + (this.boneCount * 4 + INST_TEXEL) * 4);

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
        row++;
      }
    }
    const farRows = row - nearRows;
    this.mesh.count = nearRows;
    this.mesh.visible = nearRows > 0;
    this.farMesh.count = farRows;
    this.farMesh.visible = farRows > 0;
    this.farMesh.userData.crowdRowOffset = nearRows;
    if (row === 0) return;
    if (nearRows > 0) uploadAttrRange(this.mesh.instanceMatrix, nearRows);
    if (farRows > 0) uploadAttrRange(this.farMesh.instanceMatrix, farRows);
    const table = this.crowdTex.value as THREE.DataTexture;
    // (Only these go to the GPU: `webgpu/core/filledRows.ts`.)
    table.userData.filledRows = row;
    table.needsUpdate = true;
  }

  /** Directly ingest a loaded/synthetic Object3D + clips (also useful for unit tests). */
  useModel(scene: THREE.Object3D, clips: THREE.AnimationClip[]): void {
    if (this.disposed) return;
    scene.updateMatrixWorld(true);
    const bones: THREE.Object3D[] = [];
    const palette = SLOTS.map((s) => new THREE.Color(SLOT_DEFAULT[s]));
    // Parts per level of detail (a humanoid GLB tags them `lod` 0 near / 1 far; untagged parts are in both).
    const nearParts: THREE.BufferGeometry[] = [];
    const farParts: THREE.BufferGeometry[] = [];
    const meshes: THREE.Mesh[] = [];
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    if (meshes.length === 0) return;

    const local = new THREE.Matrix4();
    const boneAt = (bone: THREE.Object3D): number => {
      const i = bones.indexOf(bone);
      return i >= 0 ? i : bones.push(bone) - 1;
    };
    const humanoidBone = (i: number): number => {
      const o = scene.getObjectByName(HUMANOID_BONES[i]);
      return o ? boneAt(o) : -1;
    };
    let hand: THREE.Vector3 | null = null;
    let faceFit: THREE.Matrix4 | undefined, farHead: { geo: THREE.BufferGeometry; bone: number } | null = null;
    const named = (part: RegExp): boolean => meshes.some((m) => m.userData?.lod === 0 && part.test(m.name));
    const faceMade = named(/(^|_)head$/), wears = named(/(^|_)peak$/);
    const ownHair = { cut: (named(/(^|_)ponytail$/) ? 'tied' : named(/(^|_)hairback$/) ? 'long' : named(/(^|_)hair$/) || named(/(^|_)cap$/) ? 'parted' : 'none') as HairStyle, cap: wears, always: named(/(^|_)capband$/) };
    // Optional Job 361: fit `keepHandsOut` capsules once before rigid meshes are removed from `scene`.
    const capsules = this.bodyCapsules && scene.getObjectByName('hips') ? fitBodyCapsules(scene) : undefined;
    // Optional Job 361: attach 26 procedural helper bones on humanoid rigs (0 shader / vertex-layout changes).
    const hasHumanoid = Boolean(
      this.helpers &&
      scene.getObjectByName('upperArmL') &&
      scene.getObjectByName('lowerArmL') &&
      scene.getObjectByName('handL') &&
      scene.getObjectByName('upperArmR') &&
      scene.getObjectByName('lowerArmR') &&
      scene.getObjectByName('handR') &&
      scene.getObjectByName('thighL') &&
      scene.getObjectByName('shinL') &&
      scene.getObjectByName('thighR') &&
      scene.getObjectByName('shinR') &&
      scene.getObjectByName('chest') &&
      scene.getObjectByName('hips'),
    );
    const helperDims = hasHumanoid ? dimsFromRig(scene) : undefined;
    let rigHasBones = false;
    if (helperDims) scene.traverse((o) => { if ((o as { isBone?: boolean }).isBone) rigHasBones = true; });
    const helperRig = helperDims ? attachHumanoidHelpers(scene, helperDims, rigHasBones ? THREE.Bone : THREE.Object3D) : null;
    const helperBoneIdx = new Map<string, number>();
    const limbInfo = new Map<string, { p0: THREE.Vector3; axis: THREE.Vector3; lenSq: number; prox?: number; dist?: number; proxEnd?: number; distStart?: number; proxW?: number; distW?: number }>();
    if (helperRig) {
      // Ensure original humanoid bones claim indices before helper bones.
      for (const name of HUMANOID_BONES) {
        const o = scene.getObjectByName(name);
        if (o) boneAt(o);
      }
      for (const hb of helperRig.list) helperBoneIdx.set(hb.name, boneAt(hb));
      const pTmpA = new THREE.Vector3();
      const pTmpB = new THREE.Vector3();
      for (const side of ['L', 'R'] as const) {
        const addLimb = (bName: string, cName: string, proxName?: string, distName?: string, proxEnd = 0.3, distStart = 0.72, proxW = 0.5, distW = 0.5) => {
          const bObj = scene.getObjectByName(bName);
          const cObj = scene.getObjectByName(cName);
          if (!bObj || !cObj) return;
          bObj.getWorldPosition(pTmpA);
          cObj.getWorldPosition(pTmpB);
          const axis = pTmpB.clone().sub(pTmpA);
          const lenSq = axis.lengthSq();
          if (lenSq < 1e-6) return;
          limbInfo.set(bName, {
            p0: pTmpA.clone(),
            axis,
            lenSq,
            prox: proxName ? helperBoneIdx.get(proxName) : undefined,
            dist: distName ? helperBoneIdx.get(distName) : undefined,
            proxEnd,
            distStart,
            proxW,
            distW,
          });
        };
        addLimb(`upperArm${side}`, `lowerArm${side}`, undefined, `elbowBulge${side}`, 0, 0.72, 0, 0.48);
        addLimb(`lowerArm${side}`, `hand${side}`, `elbowBulge${side}`, `forearmTwist${side}2`, 0.30, 0.78, 0.50, 0.35);
        addLimb(`thigh${side}`, `shin${side}`, `hipHelper${side}`, `kneeBulge${side}`, 0.36, 0.72, 0.48, 0.50);
        addLimb(`shin${side}`, `foot${side}`, `kneeBulge${side}`, undefined, 0.28, 1.1, 0.52, 0);
      }
    }
    const vTmp = new THREE.Vector3();
    for (const mesh of meshes) {
      const bone = mesh.parent ?? scene;
      const b = boneAt(bone);
      const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
      const slotName = (mat?.name ?? '').split('_').pop() as PaletteSlot;
      const slot = Math.max(0, SLOTS.indexOf(slotName));
      if (mat?.color) palette[slot].copy(mat.color);

      const geo = (mesh.geometry as THREE.BufferGeometry).clone();
      for (const name of Object.keys(geo.attributes)) {
        if (!KEPT_ATTRIBUTES.has(name)) geo.deleteAttribute(name);
      }
      geo.applyMatrix4(mesh.matrixWorld);
      if (!geo.getAttribute('normal')) geo.computeVertexNormals();

      if (/hand\.?R$/.test(mesh.name) && bone.name === 'armR') {
        geo.computeBoundingBox();
        hand = geo.boundingBox!.getCenter(new THREE.Vector3()).applyMatrix4(local.copy(bone.matrixWorld).invert());
      }
      const headPart = mesh.userData?.lod === 0 && bone.name === 'head' && isHeadPart(mesh.name);
      if (headPart && /(^|_)head$/.test(mesh.name)) {
        geo.computeBoundingBox();
        faceFit = faceFitOf(geo.boundingBox!, new THREE.Matrix4());
      }
      const lod = mesh.userData?.lod;
      if (lod === 1 && bone.name === 'head' && /(^|_)head(_far)?$/.test(mesh.name)) farHead = { geo, bone: b };
      const tagged = withLively(typeof mesh.userData?.variant === 'number' ? mesh.userData.variant : -1, headPart);
      // Hair without a tag, on a body with one cut only: there for every pick but none.
      const variant = tagged < 0 && lod === 0 && faceMade && !wears && isHairPart(mesh.name) ? ANY_HAIR : tagged;
      if (lod !== 1 && helperRig && limbInfo.has(bone.name)) {
        const farClone = lod !== 0 ? geo.clone() : null;
        tagCharacterGeometry(geo, b, slot, variant, /arm/i.test(bone.name), humanoidBone);
        // Remap strictly near-LOD limb vertices within existing 2-bone `aBone` attribute (zero layout change).
        const li = limbInfo.get(bone.name)!;
        const posAttr = geo.getAttribute('position');
        const aBone = geo.getAttribute('aBone') as THREE.BufferAttribute;
        for (let vi = 0; vi < posAttr.count; vi++) {
          if (aBone.getZ(vi) > 0.01) continue; // preserve existing authored joint seam blends
          vTmp.fromBufferAttribute(posAttr, vi).sub(li.p0);
          const t = Math.max(0, Math.min(1, vTmp.dot(li.axis) / li.lenSq));
          if (li.prox !== undefined && li.proxEnd! > 0 && t < li.proxEnd!) {
            aBone.setY(vi, li.prox);
            aBone.setZ(vi, (1 - t / li.proxEnd!) * li.proxW!);
          } else if (li.dist !== undefined && li.distStart! < 1 && t > li.distStart!) {
            aBone.setY(vi, li.dist);
            aBone.setZ(vi, ((t - li.distStart!) / (1 - li.distStart!)) * li.distW!);
          }
        }
        nearParts.push(geo);
        if (farClone) {
          tagCharacterGeometry(farClone, b, slot, variant, /arm/i.test(bone.name), humanoidBone);
          farParts.push(farClone);
        }
      } else {
        tagCharacterGeometry(geo, b, slot, variant, /arm/i.test(bone.name), humanoidBone);
        if (lod !== 1) nearParts.push(geo);
        if (lod !== 0) farParts.push(lod === 1 ? geo : geo.clone());
      }
    }

    if (this.farFaces && farHead && faceFit) for (const { slot, shade, geometry } of farFace(farHead.geo, faceFit)) {
      const count = geometry.getAttribute('position').count;
      geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(shade), 3));
      tagCharacterGeometry(geometry, farHead.bone, SLOTS.indexOf(slot), -1, false);
      farParts.push(geometry);
    }

    const mergeParts = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry | null => {
      if (parts.length === 0) return null;
      const allIndexed = parts.every((g) => g.index !== null);
      const out = mergeGeometries(allIndexed ? parts : parts.map((g) => (g.index ? g.toNonIndexed() : g)));
      for (const p of parts) p.dispose();
      return out;
    };
    const hasFar = meshes.some((m) => m.userData?.lod === 1);
    const merged = mergeParts(nearParts);
    const mergedFar = hasFar ? mergeParts(farParts) : (farParts.forEach((g) => g.dispose()), null);
    if (!merged) return;

    for (const mesh of meshes) mesh.removeFromParent();
    const extras = scene.children[0]?.userData ?? {};
    const walkSpeed = typeof extras.walkSpeed === 'number' ? extras.walkSpeed : 1.6;
    const runSpeed = typeof extras.runSpeed === 'number' ? extras.runSpeed : 5.5;
    this.template = {
      rig: scene,
      boneNames: bones.map((b) => b.name),
      bindInverse: bones.map((b) => b.matrixWorld.clone().invert()),
      bank: new ClipBank(scene, this.moreClips ? [...clips, ...this.moreClips(this.kind, scene)] : clips),
      walkSpeed,
      runSpeed,
      palette,
      grip: gripFrame(scene, hand),
      faceFit,
      ownHair,
      capsules,
      helperDims,
    };

    this.boneCount = bones.length;
    this.resize(this.capacity, this.boneCount * 4 + EXTRA_TEXELS);
    this.uBoneCount.value = this.boneCount;
    const oldGeo = this.mesh.geometry;
    const oldFar = this.farMesh.geometry;
    this.mesh.geometry = merged;
    this.farMesh.geometry = mergedFar ?? merged;
    oldGeo.dispose();
    if (oldFar !== oldGeo) oldFar.dispose();
    this.hasFar = mergedFar !== null;
    this.loaded = true;
    for (const model of this.models) model.attach(this.template);
  }

  private makeTexture(): THREE.DataTexture {
    const tex = new THREE.DataTexture(this.data, this.rowTexels, this.capacity, THREE.RGBAFormat, THREE.FloatType);
    tex.userData.keepCpuData = true;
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
    // `crowdTex` is null only while the constructor allocates the first texture.
    const texNode = this.crowdTex as N;
    if (texNode) {
      const oldTex = texNode.value as THREE.DataTexture;
      texNode.value = this.makeTexture();
      oldTex.dispose();
    }
    // The instance matrices are already sized for `maxCapacity` (see the constructor): never swap the attribute.
    // The texture swap above needs no material rebuild — the texture node rebinds its new value.
  }

  /** Free geometry, materials, the crowd data texture and instanced GL buffers; cancels pending loads. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mesh.removeFromParent();
    this.farMesh.removeFromParent();
    if (this.farMesh.geometry !== this.mesh.geometry) this.farMesh.geometry.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    (this.crowdTex.value as THREE.DataTexture).dispose();
    this.mesh.dispose();
    this.farMesh.dispose();
  }
}

const AIM_CLIP = { one: 'Aim', two: 'AimBoth', rocket: 'AimRocket' } as const;
const SHOOT_CLIP = { one: 'Shoot', two: 'ShootBoth', rocket: 'ShootRocket' } as const;
const PUNCH_CLIP = ['Punch', 'Punch2', 'Uppercut'] as const;

type FullState = 'none' | 'fall' | 'down' | 'getup' | 'arrested' | 'cower' | 'cheer' | 'perform' | 'ride' | 'stagger';
const FULL_SPECS: Record<Exclude<FullState, 'none' | 'perform'>, { clip: string; loop: boolean; fade: number }> = {
  fall: { clip: 'Fall', loop: false, fade: 0.06 },
  down: { clip: 'Down', loop: true, fade: 0.15 },
  getup: { clip: 'GetUp', loop: false, fade: 0.1 },
  arrested: { clip: 'Arrested', loop: true, fade: 0.2 },
  cower: { clip: 'Cower', loop: true, fade: 0.2 },
  cheer: { clip: 'Cheer', loop: true, fade: 0.2 },
  ride: { clip: 'Ride', loop: true, fade: 0.15 },
  stagger: { clip: 'Stagger', loop: false, fade: 0.04 },
};
const OUT_OF_PLAY = new Set<FullState>(['fall', 'down', 'getup', 'arrested', 'cower', 'perform', 'ride']);

/** Seconds from the stance into the walk, and back. */
const MOVES_OFF = 0.16;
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
const fakeScale = new THREE.Vector3();

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Goes over a body's pose after the clips and before it is put on the bones: feet that hold the ground, eyes, hands
 * (see `AnimCharacter`). `clips` is the pose to change; `rig` is the body's first bone, for a lean of all of it.
 */
export interface CharacterPoser {
  pose(dt: number, clips: Pose, rig: THREE.Object3D): void;
  /** Optional post-apply hook (e.g. `keepHandsOut` arm guard) invoked after `pose.apply()` writes bone rotations. */
  afterApply?(dt: number, rig: THREE.Object3D): void;
}

/** Seeds for faces: apart from any random numbers a game draws. */
let facesMade = 1, bornSoFar = 0;
const faceM = new THREE.Matrix4();

export class CharacterModel {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  armed: ArmedPose = false;
  weapon: HeldWeaponKind | null = null;
  arrested = false;
  cowering = false;
  riding = false;
  readonly instanceMatrix = new THREE.Matrix4();
  /** Drawn with the far LOD this frame (set by `CharacterBatch.flush`). */
  lodFar = false;
  /** Drawn near in the frame before (see `capNear`). */
  lodHeld = false;
  /** Distance from the LOD eye at the last flush (m). */
  lodDistance = 0;
  /** A lively face stands in for the head this frame (set by {@link CharacterBodies.flushAll}). */
  lively = false;
  private motion: FaceMotion | null = null;
  /** Its own face, besides the outfit's skin and hair. Like the outfit it stays through {@link reset}. */
  faceLook: Omit<FaceLook, 'skin' | 'hair'> = {};
  /** What a face has that nobody described. */
  private born: Omit<FaceLook, 'skin' | 'hair'> | null = null;

  private template: CharacterTemplate | null = null;
  private rig: THREE.Object3D | null = null;
  private bones: THREE.Object3D[] = [];
  private helperUpdate: (() => void) | null = null;
  private _capsules: readonly BodyCapsule[] | null = null;
  /** Pre-fitted torso/thigh capsules for `keepHandsOut` (when `CharacterBodiesOptions.bodyCapsules` is enabled). */
  get capsules(): readonly BodyCapsule[] | null { return this._capsules; }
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
  /** Share of the walk over the stance; below 0: not posed yet. */
  private moving = -1;
  private readonly idleStyle: number;
  private walkSpeed = 1.6;
  private runSpeed = 5.5;
  private armR: THREE.Object3D | null = null;
  /** The bone the held item's grip frame hangs off (`handR` on the humanoid rig, `armR` on the legacy rig). */
  private gripBone: THREE.Object3D | null = null;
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
  /** What {@link perform} plays, and how much of it is left, s. */
  private show: { clip: ClipData; from: number; rate: number; fade: number } | null = null;
  private showTime = 0;
  private reshow = false;
  private hideWeapon = 0;
  private wasDown = false;
  private readonly palette = SLOTS.map(() => new THREE.Color());
  private readonly outfit: Outfit = {};
  /** A rig of the same template posed by someone else (a ragdoll), followed instead of the clips; see {@link followRig}. */
  private follow: THREE.Object3D | null = null;
  private over: CharacterPoser | null = null;
  private followBones: THREE.Object3D[] = [];
  private followBlend = 0;
  private followBlendLen = 0.35;
  private readonly followQ: THREE.Quaternion[] = [];
  private readonly followRoot = new THREE.Matrix4();
  private readonly rigRest = new THREE.Matrix4();
  private readonly placeholder = new THREE.Matrix4().makeTranslation(0, 0.85, 0);

  constructor(
    private batch: CharacterBatch,
    outfit: Outfit,
  ) {
    this.gait = batch.rng();
    this.idleTime = batch.rng() * 20;
    this.idleStyle = Math.floor(this.idleTime * 37) % IDLE_CLIPS.length;
    this.root.add(this.body);
    this.setOutfit(outfit);
  }

  /** Mood, speech and where the eyes go; shown while the person is among the nearest ({@link CharacterFaceOptions}). */
  get face(): FaceMotion {
    return (this.motion ??= new FaceMotion(facesMade++));
  }

  /** Can a lively face stand in for this body's head? */
  get hasFace(): boolean {
    return this.template?.faceFit !== undefined;
  }

  /** Dress a lively face as this person and put it where the head was drawn. */
  wearFace(face: LivelyFace): void {
    const t = this.template, head = t?.boneNames.indexOf('head') ?? -1;
    if (!t?.faceFit || head < 0) return;
    face.fit.copy(t.faceFit);
    this.born ??= someFace((bornSoFar = (bornSoFar + 1) | 0));
    const still = this.outfit.look?.hair ?? 0, own = t.ownHair, hat = (this.outfit.look?.hat ?? 0) > 0 || !!own?.always || (!!own?.cap && still === 0);
    face.setLook({ skin: this.palette[0], hair: this.palette[1], ...this.born, ...this.faceLook });
    face.setHair(this.faceLook.hairStyle ?? CUT_OF[still] ?? own?.cut ?? 'none', hat ? 1 : 0);
    face.flash = this.flashTime > 0 ? 0.9 : 0;
    faceM.multiplyMatrices(this.instanceMatrix, this.bones[head].matrixWorld);
    if (t.bindInverse) face.place(faceM, t.bindInverse[head]);
    else face.matrix.multiplyMatrices(faceM, face.fit);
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

  /** A copy of this body's rig at rest (no meshes), for a ragdoll to pose; null before the body's GLB is in. */
  cloneRig(): THREE.Object3D | null {
    return this.template ? this.template.rig.clone(true) : null;
  }

  /**
   * 6.9.0: follow `rig` (a {@link cloneRig} copy posed by something else, e.g. a `CharacterActor` ragdoll, in world
   * space) instead of the clips: every bone takes its rotation, the body its root, and the instance follows it
   * through this model's `root`. `null` hands the body back to the clips, blending out of the last followed pose over
   * `blendOut` s (into a lying or getting-up clip, say).
   */
  followRig(rig: THREE.Object3D | null, blendOut = 0.35): void {
    if (rig === this.follow) return;
    if (!rig && this.follow) {
      this.followBlend = this.followBlendLen = Math.max(0, blendOut);
    }
    this.follow = rig;
    this.followBones = rig && this.template ? this.template.boneNames.map((n) => rig.getObjectByName(n) ?? rig) : [];
  }

  /**
   * Where the body is, world space, 1 m up: at its feet's root, or where the rig it follows (a ragdoll thrown metres
   * from it) lies. False while it eases from one to the other. Needs `root.matrixWorld` current.
   */
  boundsCentre(out: THREE.Vector3): boolean {
    if (this.followBlend > 0) return false;
    out.setFromMatrixPosition((this.follow ?? this.root).matrixWorld);
    if (!this.follow) out.y += 1;
    return true;
  }

  /**
   * A bone's world matrix as it was last drawn, into `out`; false until the body has loaded or if it has no such bone.
   * Where a movement that takes over from the clips begins (`HumanoidPuppet.read`).
   */
  boneMatrix(name: string, out: THREE.Matrix4): boolean {
    const bone = this.rig?.name === name ? this.rig : this.rig?.getObjectByName(name);
    if (!bone) return false;
    this.root.updateWorldMatrix(true, false);
    this.body.updateMatrix();
    out.multiplyMatrices(this.root.matrixWorld, this.body.matrix).multiply(bone.matrixWorld);
    return true;
  }

  /** Whoever goes over its pose, or null: then it is as the clips have it. Not asked while the body follows a rig. */
  get poser(): CharacterPoser | null {
    return this.over;
  }
  set poser(v: CharacterPoser | null) {
    if (this.over && !v && this.rig && !this.follow) this.rigRest.decompose(this.rig.position, this.rig.quaternion, this.rig.scale);
    this.over = v;
  }

  /** On its feet and up to nobody but its clips: not down, not getting up, not following a rig or easing out of one. */
  get upright(): boolean {
    return this.pose !== null && !this.follow && this.followBlend <= 0 && this.downPhase === 'none' && !this.wasDown;
  }

  /** The clips it plays, for a {@link CharacterPoser} that has to know the bones; null before the body has loaded. */
  get clips(): ClipBank | null {
    return this.bank;
  }

  /** Following a rig (`followRig`) now. */
  get following(): boolean {
    return this.follow !== null;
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
    this.armed = aiming ? poseForWeapon(weapon, this.batch.heldWeaponDefs) : false;
  }

  attach(input: CharacterTemplateInput): void {
    this.over = null;
    const t = (this.template = completeTemplate(input));
    this.rig = t.rig.clone(true);
    this.bones = t.boneNames.map((name) => this.rig!.getObjectByName(name) ?? this.rig!);
    this._capsules = t.capsules ?? null;
    this.helperUpdate = t.helperDims ? bindHumanoidHelpers(this.rig, t.helperDims) : null;
    this.walkSpeed = t.walkSpeed;
    this.runSpeed = t.runSpeed;
    this.bank = t.bank;
    this.pose = new Pose(t.bank);
    this.animBones = t.bank.bones.map((n) => this.rig!.getObjectByName(n) ?? null);
    this.armR = this.rig.getObjectByName('armR') ?? null;
    this.gripBone = this.rig.getObjectByName(t.grip.bone ?? 'armR') ?? null;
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
    this.rig.updateMatrix();
    this.rigRest.copy(this.rig.matrix);
    this.follow = null;
    this.followBones = [];
    this.followBlend = 0;
    this.rig.updateMatrixWorld(true);
  }

  update(dt: number, groundSpeed: number, down = false, downLeft = Infinity, visible = true): void {
    if (!(dt > 0)) dt = 0;
    if (!this.lively) this.motion?.wait(dt);
    this.flashTime = Math.max(0, this.flashTime - dt);
    this.staggerTime = Math.max(0, this.staggerTime - dt);
    this.hailTime = Math.max(0, this.hailTime - dt);
    this.cheerTime = Math.max(0, this.cheerTime - dt);
    this.showTime = Math.max(0, this.showTime - dt);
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
    if (this.follow) {
      // The ragdoll did the falling: handed back while still down, the body goes on from lying (then getting up).
      if (lyingDown && this.has('Down')) this.downPhase = 'down';
      else this.stepDown(lyingDown, downLeft);
      this.wasDown = lyingDown;
      if (visible) this.copyFollowed();
      return;
    }

    this.stepDown(lyingDown, downLeft);
    const want = this.wantFull(groundSpeed);
    const full = this.full;
    if (want !== this.fullState || (want === 'stagger' && this.restagger) || (want === 'perform' && this.reshow)) {
      this.restagger = this.reshow = false;
      this.fullState = want;
      if (want === 'none') {
        full.target = 0;
        full.rate = 1 / FULL_FADE_OUT;
      } else if (want === 'perform') {
        const { clip, from, rate, fade } = this.show!;
        full.play(clip, false, from, rate, fade);
        full.target = 1;
        full.rate = fade > 0 ? 1 / fade : 1e6;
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
    // Unarmed people each stand their own way (`idleStyle`); with something in hand they keep both hands free.
    const idle = (this.weapon ? null : bank.get(IDLE_CLIPS[this.idleStyle])) ?? bank.get('Idle');
    // Folded arms take a moment to come down: off at a run from one frame to the next, but not in the walk's pose yet.
    const goes = clamp01((groundSpeed - 0.15) / 0.5), starts = dt / MOVES_OFF;
    this.moving = this.moving < 0 ? goes : this.moving + Math.min(starts, Math.max(-starts, goes - this.moving));
    const moving = this.moving;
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
    this.over?.pose(dt, pose, this.rig);
    pose.apply(this.animBones);
    this.over?.afterApply?.(dt, this.rig);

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
    if (this.followBlend > 0) this.blendFromFollowed(dt);
    if (this.helperUpdate && !this.lodFar) this.helperUpdate();
    this.rig.updateMatrixWorld(true);
  }

  /** The followed rig's pose onto this one (root relative to this model's `root` and `body`), remembered for the blend-out. */
  private copyFollowed(): void {
    const src = this.follow!;
    const rig = this.rig!;
    src.updateMatrixWorld(true);
    this.root.updateWorldMatrix(true, false);
    this.body.updateMatrix();
    this.followRoot.multiplyMatrices(this.root.matrixWorld, this.body.matrix).invert().multiply(src.matrixWorld);
    this.followRoot.decompose(rig.position, rig.quaternion, rig.scale);
    const bones = this.bones;
    for (let i = 0; i < bones.length; i++) {
      const b = bones[i];
      if (b === rig) continue;
      b.quaternion.copy(this.followBones[i].quaternion);
      (this.followQ[i] ??= new THREE.Quaternion()).copy(b.quaternion);
    }
    rig.updateMatrixWorld(true);
  }

  /** Easing out of the last followed pose into the clips' (after {@link followRig}(null)). */
  private blendFromFollowed(dt: number): void {
    const rig = this.rig!;
    this.followBlend = Math.max(0, this.followBlend - dt);
    const w = this.followBlendLen > 0 ? this.followBlend / this.followBlendLen : 0;
    const k = w * w * (3 - 2 * w);
    const bones = this.bones;
    for (let i = 0; i < bones.length; i++) {
      const q = this.followQ[i];
      if (q && bones[i] !== rig) bones[i].quaternion.slerp(q, k);
    }
    // The rig's root from where the ragdoll left it back to its rest.
    this.followRoot.decompose(gripP, gripQ, fakeScale);
    rig.matrix.copy(this.rigRest).decompose(rig.position, rig.quaternion, rig.scale);
    rig.position.lerp(gripP, k);
    rig.quaternion.slerp(gripQ, k);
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

  /**
   * Play a motion of the whole body once, over everything but a fall. A `rate` below 0 plays it backwards from its end;
   * `fade` 0 is in it at once. The seconds it takes; 0 when this body has no such clip.
   */
  perform(name: string, opts: { rate?: number; fade?: number } = {}): number {
    const clip = this.bank?.get(name), rate = opts.rate ?? 1;
    if (!clip || !rate) return 0;
    this.show = { clip, from: rate < 0 ? clip.duration : 0, rate, fade: Math.max(0, opts.fade ?? 0.08) };
    this.reshow = true;
    return (this.showTime = clip.duration / Math.abs(rate));
  }

  flash(seconds = FLASH_SECONDS): void {
    this.flashTime = Math.max(this.flashTime, seconds);
  }

  gripMatrix(out: THREE.Matrix4): boolean {
    const g = this.template?.grip;
    const arm = this.gripBone;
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
    this.follow = null;
    this.followBones = [];
    this.followBlend = 0;
    if (this.rig) this.rigRest.decompose(this.rig.position, this.rig.quaternion, this.rig.scale);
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
    this.moving = -1;
    this.arrested = this.cowering = this.riding = false;
    this.weapon = null;
    this.armed = false;
    this.fakeAim = 0;
    this.punchTime = this.shootTime = this.throwTime = this.staggerTime = 0;
    this.hailTime = this.cheerTime = this.showTime = this.hideWeapon = 0;
    this.show = null;
    this.reshow = false;
    this.poser = null;
    this.lively = false;
    this.motion?.reset();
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
      const bind = this.template?.bindInverse;
      for (let b = 0; b < boneCount; b++) {
        const world = this.bones[b].matrixWorld;
        data.set((bind ? skinM.multiplyMatrices(world, bind[b]) : world).elements, at + b * 16);
      }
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
    const cut = this.faceLook.hairStyle, still = cut ? STILL_OF[cut] : (look?.hair ?? 0), own = this.template?.ownHair;
    // (A cap in the place of hair stays on.)
    data[o + 1] = this.lively && !(own?.cap && still === 0) ? NO_HAIR : still;
    data[o + 2] = (look?.hat ?? 0) + 16 * ((look?.face ?? 0) + (this.lively ? LIVELY : 0));
    data[o + 3] = (look?.back ?? 0) + 8 * (look?.pattern ?? 0);
  }

  private has(name: string): boolean {
    return this.bank?.has(name) ?? false;
  }

  private clipFor(state: Exclude<FullState, 'none' | 'perform'>): ClipData | null {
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
    if (this.showTime > 0) return 'perform';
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
// 4. HeldWeapons — 1 Instanced Draw Call for Every Held Weapon
// ============================================================================

const heldHandM = new THREE.Matrix4();
const heldWorldM = new THREE.Matrix4();
const heldInvM = new THREE.Matrix4();

export class HeldWeapons {
  readonly mesh: THREE.InstancedMesh;
  private readonly sel: THREE.InstancedBufferAttribute;
  private readonly muzzle = new Map<HeldWeaponKind, number>();
  private readonly muzzleHeight = new Map<HeldWeaponKind, number>();
  private readonly weaponIndex = new Map<HeldWeaponKind, number>();
  loaded = false;
  private warned = false;
  private disposed = false;

  constructor(
    url = '',
    private readonly capacity = 64,
    /** The weapons in the GLB (ids, node names, aim poses & muzzle guesses). */
    readonly defs: readonly HeldWeaponDef[] = [],
  ) {
    defs.forEach((d, i) => {
      this.weaponIndex.set(d.id, i);
      this.muzzle.set(d.id, d.muzzle);
      this.muzzleHeight.set(d.id, d.muzzleHeight);
    });
    const material = new THREE.MeshLambertNodeMaterial({ vertexColors: true });
    // Every weapon is in the one merged geometry; each instance keeps only the weapon it selects (`aSel`).
    material.positionNode = select(
      abs(attribute('aWeapon', 'float').sub(attribute('aSel', 'float'))).greaterThan(0.5),
      vec3(0),
      positionLocal,
    );
    material.name = 'held-weapons';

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
          this.sel.array[n] = this.weaponIndex.get(m.weapon) ?? -1;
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
    out.set(0, this.muzzleHeight.get(model.weapon) ?? 0, this.muzzle.get(model.weapon) ?? 0).applyMatrix4(heldWorldM);
    return true;
  }

  useModel(scene: THREE.Object3D): void {
    if (this.disposed) return;
    const parts: THREE.BufferGeometry[] = [];
    const colour = new THREE.Color();
    for (let wi = 0; wi < this.defs.length; wi++) {
      const { id: kind, node } = this.defs[wi];
      const root = scene.getObjectByName(node);
      if (!root) continue;
      const m = root.userData?.muzzle;
      if (typeof m === 'number') this.muzzle.set(kind, m);
      const bore =
        root.getObjectByName(`${node}_muzzle`) ??
        root.getObjectByName(`${node}_barrel`);
      if (bore?.parent === root) this.muzzleHeight.set(kind, bore.position.y);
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
        nonIdx.setAttribute('aWeapon', new THREE.BufferAttribute(new Float32Array(count).fill(wi), 1));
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
// 5. CharacterBodies — Unified Multi-Body GLB Manager + HeldWeapons + ContactShadows
// ============================================================================

export interface CharacterBodiesOptions {
  /** Body ids to create batches for; each loads `<assetBaseUrl>/<body>.glb`. */
  bodies: readonly BodyKind[];
  /** Bodies loaded lazily on first use (rare story characters, etc.). */
  lazyBodies?: readonly BodyKind[];
  /** Weapons in the shared weapons GLB (ids, node names, aim poses & muzzle guesses). */
  heldWeapons?: readonly HeldWeaponDef[];
  /** File name of the shared held-weapons GLB under `assetBaseUrl` (default `'weapons.glb'`). */
  weaponsGlb?: string;
  castShadows?: boolean;
  shadowCapacity?: number;
  /** Metres over a person's feet their soft shadow lies at (default 0.032): more where paving that writes depth lies over the ground. */
  shadowLift?: number;
  weaponCapacity?: number;
  cacheBust?: string;
  /** RNG for per-character animation desync; defaults to `Math.random`. */
  rng?: () => number;
  /** Distance LOD for every body (needs an eye in `flushAll`); default none (everyone near). */
  lod?: CharacterLodOptions | null;
  /** Motions a body has besides those in its file, for {@link CharacterModel.perform}. */
  moreClips?: (kind: BodyKind, rig: THREE.Object3D) => readonly THREE.AnimationClip[];
  /** Faces that move for the people nearest (needs an eye and `dt` in `flushAll`); default none. */
  faces?: CharacterFaceOptions | null;
  /** Opt-in 26 procedural helper bones on near-LOD characters (same vertex layout & shader; default `false`). */
  helpers?: boolean;
  /** Opt-in pre-fitted torso/thigh capsules for `keepHandsOut` (default `false`). */
  bodyCapsules?: boolean;
}

const byDistance = (a: CharacterModel, b: CharacterModel): number => a.lodDistance * (a.lively ? 0.9 : 1) - b.lodDistance * (b.lively ? 0.9 : 1);

export class CharacterBodies {
  readonly batches: Record<BodyKind, CharacterBatch>;
  readonly batchList: readonly CharacterBatch[];
  readonly heldWeapons: HeldWeapons;
  readonly contactShadows: ContactShadows;
  /** The faces that move, when {@link CharacterBodiesOptions.faces} asks for them. A player drawn otherwise may add theirs. */
  readonly faces: LivelyFaces | null = null;
  private readonly crowdFaces: LivelyFace[] = [];
  private readonly faceReach: number = 0;
  private readonly facing: CharacterModel[] = [];
  /** Whose each of `crowdFaces` is. */
  private readonly wearers: (CharacterModel | undefined)[] = [];
  /** How many of the crowd have a face that moves: up to the count asked for at the start. */
  faceCount = 0;

  constructor(
    scene: THREE.Scene,
    assetBaseUrl: string,
    opts: CharacterBodiesOptions,
  ) {
    const prefix = assetBaseUrl ? (assetBaseUrl.endsWith('/') ? assetBaseUrl : `${assetBaseUrl}/`) : '';
    const suffix = opts.cacheBust ? `?v=${encodeURIComponent(opts.cacheBust)}` : '';
    const batches = {} as Record<BodyKind, CharacterBatch>;
    const heldDefs = opts.heldWeapons ?? [];
    for (const kind of opts.bodies) {
      const lazy = opts.lazyBodies?.includes(kind) ?? false;
      const url = prefix ? `${prefix}${kind}.glb${suffix}` : '';
      const b = new CharacterBatch(url, kind, lazy ? 4 : 32, 192, lazy);
      if (opts.castShadows !== undefined) b.setCastShadows(opts.castShadows);
      if (opts.rng) b.rng = opts.rng;
      b.heldWeaponDefs = heldDefs;
      b.lod = opts.lod ?? null;
      b.moreClips = opts.moreClips ?? null;
      if (opts.helpers) b.helpers = true;
      if (opts.bodyCapsules) b.bodyCapsules = true;
      scene.add(b.mesh, b.farMesh);
      batches[kind] = b;
    }
    this.batches = batches;
    this.batchList = opts.bodies.map((k) => batches[k]);
    this.heldWeapons = new HeldWeapons(
      // Nothing to hold: no file to fetch.
      prefix && (heldDefs.length || opts.weaponsGlb) ? `${prefix}${opts.weaponsGlb ?? 'weapons.glb'}${suffix}` : '',
      opts.weaponCapacity ?? 64,
      heldDefs,
    );
    scene.add(this.heldWeapons.mesh);
    this.contactShadows = new ContactShadows(opts.shadowCapacity ?? 256, opts.shadowLift);
    scene.add(this.contactShadows.mesh);
    if (opts.faces) {
      if (opts.faces.far !== false) for (const b of this.batchList) b.farFaces = true;
      const count = opts.faces.count ?? 4;
      this.faceCount = count;
      this.faceReach = opts.faces.distance ?? 12;
      this.faces = new LivelyFaces(count + 1);
      this.faces.mesh.castShadow = opts.castShadows ?? true;
      for (let i = 0; i < count; i++) {
        this.crowdFaces.push(this.faces.add(new LivelyFace({ skin: 0x808080, hair: 0x808080 })));
        this.wearers.push(undefined);
      }
      scene.add(this.faces.mesh);
    }
  }

  /** Who gets a lively face this frame: the nearest of those drawn near. */
  private pickFaces(eye: THREE.Vector3Like | undefined): void {
    const facing = this.facing;
    // Who had one and is out of the picture now.
    for (const m of facing) if (!this.batches[m.bodyKind]?.gathered.includes(m)) m.lively = false;
    facing.length = 0;
    for (const b of this.batchList) for (const m of b.gathered) {
      const e = m.root.matrixWorld.elements;
      if (eye) m.lodDistance = Math.hypot(e[12] - eye.x, e[13] - eye.y, e[14] - eye.z);
      if (eye && !m.lodFar && m.hasFace && m.lodDistance < this.faceReach * (m.lively ? 1.1 : 1)) facing.push(m);
      else m.lively = false;
    }
    facing.sort(byDistance);
    const count = Math.min(this.faceCount, this.crowdFaces.length);
    for (let i = count; i < facing.length; i++) facing[i].lively = false;
    facing.length = Math.min(facing.length, count);
    for (const m of facing) m.lively = true;
  }

  private moveFaces(dt: number): void {
    // A person keeps the same face for as long as they have one, whoever of them is nearest: rows that changed places
    // would look like heads that jump.
    const { facing, wearers } = this;
    for (let i = 0; i < this.crowdFaces.length; i++) if (wearers[i] && !facing.includes(wearers[i]!)) wearers[i] = undefined;
    for (const m of facing) if (!wearers.includes(m)) {
      const free = wearers.indexOf(undefined);
      wearers[free] = m;
      this.crowdFaces[free].fresh = true;
    }
    this.crowdFaces.forEach((face, i) => {
      const m = wearers[i];
      face.visible = m !== undefined;
      if (!m) return;
      m.wearFace(face);
      m.face.update(dt, face, face.matrix);
    });
    this.faces!.update();
  }

  create(kind: BodyKind, outfit: Outfit = {}): CharacterModel {
    return this.batches[kind].create(outfit);
  }

  setBody(model: CharacterModel, kind: BodyKind): void {
    model.moveTo(this.batches[kind]);
  }

  setCastShadows(cast: boolean): void {
    if (this.faces) this.faces.mesh.castShadow = cast;
    for (const b of this.batchList) b.setCastShadows(cast);
  }

  /** Distance LOD for every body (null: everyone near). */
  setLod(lod: CharacterLodOptions | null): void {
    for (const b of this.batchList) b.lod = lod;
  }

  setLighting(night: number, skyTint?: THREE.ColorRepresentation, lampColor?: THREE.ColorRepresentation): void {
    characterSharedUniforms.uNight.value = night;
    if (skyTint !== undefined) characterSharedUniforms.uSkyTint.value.set(skyTint);
    if (lampColor !== undefined) characterSharedUniforms.uLampColor.value.set(lampColor);
  }

  /**
   * Flush every character batch, held weapons, and optional extra vehicle contact shadows in one pass. `eye` (the
   * camera's world position) drives the distance LOD; `frustum`: see {@link CharacterBatch.flush}. `dt`: seconds since
   * the last flush, for the faces.
   */
  flushAll(
    view?: CullBounds,
    appendExtraShadows?: (shadows: ContactShadows) => void,
    eye?: THREE.Vector3Like,
    frustum?: THREE.Frustum,
    dt = 0,
  ): void {
    this.contactShadows.begin();
    for (const b of this.batchList) b.gather(view, eye, frustum);
    const near = this.batchList[0]?.lod?.near;
    if (eye && near !== undefined) capNear(this.batchList, near);
    if (this.faces) this.pickFaces(eye);
    for (const b of this.batchList) b.writeRows(this.contactShadows);
    if (this.faces) this.moveFaces(dt);
    this.heldWeapons.flush(this.batchList);
    if (appendExtraShadows) appendExtraShadows(this.contactShadows);
    this.contactShadows.end();
  }

  dispose(): void {
    for (const b of this.batchList) b.dispose();
    this.heldWeapons.dispose();
    this.contactShadows.dispose();
    this.faces?.dispose();
  }
}
