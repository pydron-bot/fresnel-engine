/** A measured body as one skinned mesh of 127 bones: one draw, whatever its build. Its head can be a face that moves. */
import * as THREE from 'three/webgpu';
import { ARTICULATED_BODY as B, type ArticulatedHumanoid } from '../../physics/articulatedBody';
import { FACE_HEAD } from '../../assets/humanoid/face';
import { HAIR_STYLES } from '../../assets/humanoid/hair';
import { skullAt } from '../../assets/humanoid/head';
import { humanoidDims, type HumanoidBone, type HumanoidDims } from '../../assets/humanoid/rig';
import type { LivelyFace } from '../../assets/livelyFaces';
import type { MeasuredBody } from './bodyWeights';
import { dress, type Garment } from './garments';
import { headShape } from './headShape';
import type { MeasuredPerson } from './measuredPerson';

/** Bones that are written here and not by objects in the scene. */
const upright = Float64Array.from({ length: B.COUNT * 4 }, (_, i) => (i % 4 === 3 ? 1 : 0));
class DrivenSkeleton extends THREE.Skeleton {
  override update(): void {
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

export interface MeasuredSkinLook {
  /** How far the hands are closed, 0 to 1 (0.4: at rest). `person.close` changes it later. */
  fingers?: number;
  skin?: THREE.ColorRepresentation;
  /** What it wears, from the skin outward: {@link PLAIN_CLOTHES} unless given. */
  clothes?: readonly Garment[];
  /** Under a skirt (`HungClothes`): the body isn't drawn from the waist down to this far below it, m, so that it can't come through. About 0.24. */
  under?: number;
  /**
   * A face that moves, with its hair, in place of the still head: made to this head's size and carried along by `pose`
   * and `follow`. Its jaw, chin, nose, brow and cheeks become this head's. Add it to a `LivelyFaces` too, which draws
   * it: `new LivelyFaces(8, 'standard', true)` is lit as this skin is and shows a head's own shape.
   */
  face?: LivelyFace;
}

/** Which of the engine's bones each of the 21 parts goes with. */
const BONE: readonly HumanoidBone[] = Object.keys(B).filter((k) => k !== 'COUNT').sort((a, b) => B[a as keyof typeof B] - B[b as keyof typeof B]).map((k) => {
  const [what, side = ''] = k.replace('UPPER_ARM', 'upperArm').replace('LOWER_ARM', 'lowerArm').split('_'), name = { PELVIS: 'hips', CLAVICLE: 'chest', TOE: 'foot' }[what] ?? (what === what.toUpperCase() ? what.toLowerCase() : what);
  return (what === 'CLAVICLE' ? name : name + side) as HumanoidBone;
});

/** The measures the engine's clips are made by, for this build: `buildHumanoidRig(dims)`, `buildHumanoidClips(dims, [])`. */
export function measuredDims(person: MeasuredPerson): HumanoidDims {
  const usual = humanoidDims(), offsets = Object.fromEntries(Object.entries(person.offsets).map(([k, v]) => [k, new THREE.Vector3(...v)])) as unknown as Record<HumanoidBone, THREE.Vector3>, long = (n: HumanoidBone): number => offsets[n].length();
  const thigh = long('shinL'), shin = long('footL');
  return { ...usual, h: offsets.hips.y / usual.hipY, hipY: offsets.hips.y, offsets, thigh, shin, ankle: offsets.hips.y + offsets.thighL.y - thigh - shin, upperArm: long('lowerArmL'), lowerArm: long('handL') };
}

/** A T-shirt, trousers and shoes. */
export const PLAIN_CLOTHES: readonly Garment[] = [{ kind: 'top', colour: 0x3a6f96 }, { kind: 'bottom', colour: 0x3b4048 }, { kind: 'shoes', colour: 0x22242a }];

export class MeasuredSkin {
  readonly mesh: THREE.SkinnedMesh;
  readonly face: LivelyFace | null;
  readonly clothes: readonly Garment[];
  /** How far the elbows and knees are bent, radians: left and right elbow, left and right knee. `ClothesMaterial` folds by it. */
  readonly bend = new THREE.Vector4();
  private readonly parts = Float64Array.from(upright);
  private readonly place = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly unturn = new THREE.Quaternion();
  private readonly inverse: Float64Array;
  /** The head's joint, and its rest undone. */
  private readonly head: number;
  private readonly headRest = new THREE.Matrix4();
  private readonly headNow = new THREE.Matrix4();

  /** `material`: a `ClothesMaterial`, or any that takes `vertexColors`; it stays yours to dispose of. */
  constructor(readonly person: MeasuredPerson, of: MeasuredBody, material: THREE.Material, look: MeasuredSkinLook = {}) {
    const m = person.model, position = Float32Array.from(person.surface);
    // Inverse of the rig's rest, as three columns and a place, by joint.
    this.inverse = new Float64Array(m.joints.length * 12);
    for (let j = 0; j < m.joints.length; j++) matrix(m.inverseBind, j * 8, this.inverse, j * 12);
    this.head = m.joint('c_head');
    person.close(look.fingers ?? 0.4);
    this.face = look.face ?? null;
    this.clothes = look.clothes ?? PLAIN_CLOTHES;
    let faces = m.faces;
    if (this.face) {
      stand(person);
      jointMatrix(person.states, this.head, this.headRest).invert();
      headFit(of.skin, of.owner, this.face.fit);
      this.face.own = headShape(person, of.skin, of.owner, this.face.fit, (skin, out) => headFit(skin, of.owner, out), HAIR_STYLES[this.face.hair[0]] ?? null, Math.max(0, person.build.feminine ?? 0));
      faces = this.makeRoom(of, position);
    }
    const bare = new THREE.BufferGeometry();
    bare.setAttribute('position', new THREE.BufferAttribute(position, 3));
    bare.setIndex(new THREE.BufferAttribute(m.faces, 1));
    bare.computeVertexNormals();
    const worn = dress(person, of, position, bare.getAttribute('normal').array, faces, new THREE.Color(look.skin ?? 0xc9977c), this.clothes, look.under), geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(worn.position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(worn.normal, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(worn.colour, 3));
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(worn.joint, 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(worn.weight, 4));
    geometry.setAttribute('rest', new THREE.BufferAttribute(worn.rest, 4));
    geometry.setAttribute('fold', new THREE.BufferAttribute(worn.fold, 3));
    geometry.setIndex(new THREE.BufferAttribute(worn.index, 1));
    this.mesh = new THREE.SkinnedMesh(geometry, material);
    this.mesh.name = 'measured-body';
    this.mesh.userData.bend = this.bend;
    this.mesh.bindMode = THREE.DetachedBindMode;
    this.mesh.bind(new DrivenSkeleton(m.joints.map(() => new THREE.Bone())), new THREE.Matrix4());
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  /** How one of the 21 parts is turned now, against how it stands. */
  turnOf(part: number, out: THREE.Quaternion): THREE.Quaternion {
    return out.fromArray(this.parts, part * 4);
  }

  /** Take the pose of a DMS body, `alpha` of the way through its last step. */
  follow(rig: ArticulatedHumanoid, alpha = 1): void {
    for (let b = 0; b < B.COUNT; b++) { rig.getInterpolatedTransform(b, alpha, this.place, this.turn); this.turn.toArray(this.parts, b * 4); }
    rig.getInterpolatedTransform(B.PELVIS, alpha, this.place, this.turn);
    const o = origin.copy(rig.bodies[B.PELVIS].boneOriginLocal).applyQuaternion(this.turn).add(this.place);
    this.pose(this.parts, o.x, o.y, o.z);
  }

  /** Take the pose of the engine's own 18 bones, which a clip moves: build them with {@link measuredDims}. */
  take(bones: Readonly<Record<HumanoidBone, THREE.Object3D>>): void {
    this.mesh.updateWorldMatrix(true, false);
    const back = this.unturn.setFromRotationMatrix(this.mesh.matrixWorld).invert();
    BONE.forEach((name, b) => { bones[name].getWorldQuaternion(this.turn).premultiply(back).toArray(this.parts, b * 4); });
    const o = this.mesh.worldToLocal(bones.hips.getWorldPosition(this.place));
    this.pose(this.parts, o.x, o.y, o.z);
  }

  /** The turns of the 21 parts, and where the hips are. */
  pose(parts: ArrayLike<number>, x: number, y: number, z: number): void {
    if (parts !== this.parts) this.parts.set(parts);
    const p = this.person, to = this.mesh.skeleton.boneMatrices!, a = this.inverse, n = p.model.joints.length;
    p.pose(parts, x, y, z);
    HINGES.forEach(([a, b], i) => this.bend.setComponent(i, 2 * Math.acos(Math.min(1, Math.abs(parts[a * 4] * parts[b * 4] + parts[a * 4 + 1] * parts[b * 4 + 1] + parts[a * 4 + 2] * parts[b * 4 + 2] + parts[a * 4 + 3] * parts[b * 4 + 3])))));
    for (let j = 0; j < n; j++) {
      matrix(p.states, j * 8, now, 0);
      const i = j * 12, o = j * 16;
      for (let c = 0; c < 4; c++) {
        const u = a[i + c * 3], v = a[i + c * 3 + 1], w = a[i + c * 3 + 2];
        for (let r = 0; r < 3; r++) to[o + c * 4 + r] = now[r] * u + now[3 + r] * v + now[6 + r] * w + (c === 3 ? now[9 + r] : 0);
        to[o + c * 4 + 3] = c === 3 ? 1 : 0;
      }
    }
    if (!this.face) return;
    this.mesh.updateWorldMatrix(true, false);
    jointMatrix(p.states, this.head, this.headNow).premultiply(this.mesh.matrixWorld);
    this.face.place(this.headNow, this.headRest);
  }

  /**
   * The still head goes in under the face: its points are pulled inside the skull, so that the neck runs on up into it
   * without an edge, and the triangles that lie wholly in there aren't drawn. Returns those that are.
   */
  private makeRoom(of: MeasuredBody, position: Float32Array): Uint16Array {
    const m = this.person.model, into = new THREE.Matrix4().copy(this.face!.fit).invert(), back = this.face!.fit, v = new THREE.Vector3(), hidden = new Uint8Array(m.points), most = 0.82;
    // From where a point stands to where it is in the file's own rest: its bones' blend undone.
    const blend = new THREE.Matrix4(), one = new THREE.Matrix4(), bound = new THREE.Matrix4(), toRest = (p: number): THREE.Matrix4 => {
      blend.elements.fill(0);
      for (let k = p * 4; k < p * 4 + 4; k++) {
        const w = m.skinWeight[k], j = m.skinJoint[k];
        if (w) jointMatrix(this.person.states, j, one).multiply(jointMatrix(m.inverseBind, j, bound)).elements.forEach((e, i) => { blend.elements[i] += w * e; });
      }
      return blend.invert();
    };
    // The neck, a slanting column through the two joints as thick as its skin: what of the head lies in it stays.
    const low = m.joint('c_neck') * 8, high = this.head * 8, states = this.person.states, lean = (states[high + 2] - states[low + 2]) / (states[high + 1] - states[low + 1]), axis = (y: number): number => states[low + 2] + lean * (y - states[low + 1]);
    let wide = 0, near = Infinity, far = -Infinity;
    for (let p = 0; p < m.points; p++) if (of.owner[p] === B.NECK) {
      const y = of.skin[p * 3 + 1], z = of.skin[p * 3 + 2] - axis(y);
      if (y < (states[low + 1] + states[high + 1]) / 2) continue;
      wide = Math.max(wide, Math.abs(of.skin[p * 3])); near = Math.min(near, z); far = Math.max(far, z);
    }
    for (let p = 0; p < m.points; p++) {
      if (of.owner[p] !== B.HEAD) continue;
      v.fromArray(of.skin, p * 3);
      const inNeck = Math.hypot(v.x / wide, (v.z - axis(v.y) - (near + far) / 2) / ((far - near) / 2)) < 1.08;
      v.applyMatrix4(into);
      const h = v.y / FACE_HEAD.ay, s = skullAt(Math.max(-1.02, Math.min(0.98, h))), x = v.x / (s.w * FACE_HEAD.ax), z = (v.z / FACE_HEAD.az - s.mid) / (v.z / FACE_HEAD.az > s.mid ? s.front - s.mid : s.mid - s.back), out = Math.hypot(x, z);
      if (inNeck && h < -0.2 && (out > most || h <= -1)) continue;
      hidden[p] = 1;
      if (h > -1 && out <= most && h < 0.9) continue;
      const k = Math.min(1, most / Math.max(1e-6, out)), y = Math.min(0.85, Math.max(-0.93, h)), t = skullAt(y);
      v.set(x * k * t.w * FACE_HEAD.ax, y * FACE_HEAD.ay, (t.mid + z * k * (z > 0 ? t.front - t.mid : t.mid - t.back)) * FACE_HEAD.az);
      v.applyMatrix4(back).applyMatrix4(toRest(p)).toArray(position, p * 3);
    }
    const kept: number[] = [];
    for (let i = 0; i < m.faces.length; i += 3) if (!(hidden[m.faces[i]] && hidden[m.faces[i + 1]] && hidden[m.faces[i + 2]])) kept.push(m.faces[i], m.faces[i + 1], m.faces[i + 2]);
    return Uint16Array.from(kept);
  }

  /** The face stays its owner's. */
  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.skeleton.dispose();
  }
}

/** From a lively face's frame to this body's head, standing: read off its crown, chin, temples, forehead and back. */
function headFit(skin: ArrayLike<number>, owner: Uint8Array, out: THREE.Matrix4): void {
  const points: [number, number, number][] = [];
  for (let p = 0; p < owner.length; p++) if (owner[p] === B.HEAD) points.push([skin[p * 3], skin[p * 3 + 1], skin[p * 3 + 2]]);
  const most = (list: typeof points, k: number, sign = 1): number => list.reduce((a, q) => Math.max(a, sign * q[k]), -Infinity) * sign;
  const crown = most(points, 1), back = most(points, 2, -1), nose = most(points, 2), chin = most(points.filter((q) => q[2] > nose - (nose - back) * 0.3), 1, -1), ay = (crown - chin) / 2.02;
  // A band above the ears and the brow, where there is only skull.
  const at = (q: [number, number, number]): number => (q[1] - crown + ay) / ay, band = points.filter((q) => at(q) > 0.4 && at(q) < 0.72), s = skullAt(0.55);
  const ax = most(band, 0) / s.w, front = most(band, 2), rear = most(band, 2, -1), az = (front - rear) / (s.front - s.back);
  out.makeScale(ax / FACE_HEAD.ax, ay / FACE_HEAD.ay, az / FACE_HEAD.az).setPosition(0, crown - ay, front - s.front * az);
}

const HINGES = [[B.UPPER_ARM_L, B.LOWER_ARM_L], [B.UPPER_ARM_R, B.LOWER_ARM_R], [B.THIGH_L, B.SHIN_L], [B.THIGH_R, B.SHIN_R]] as const;
const now = new Float64Array(12), origin = new THREE.Vector3();

export function stand(person: MeasuredPerson): void {
  person.pose(upright, ...person.offsets.hips);
}

const jointPlace = new THREE.Vector3(), jointTurn = new THREE.Quaternion(), jointSize = new THREE.Vector3();
function jointMatrix(s: ArrayLike<number>, joint: number, out: THREE.Matrix4): THREE.Matrix4 {
  const o = joint * 8;
  return out.compose(jointPlace.set(s[o], s[o + 1], s[o + 2]), jointTurn.set(s[o + 3], s[o + 4], s[o + 5], s[o + 6]), jointSize.setScalar(s[o + 7]));
}

/** A joint's state as three columns and a place. */
function matrix(s: ArrayLike<number>, o: number, out: Float64Array, a: number): void {
  const x = s[o + 3], y = s[o + 4], z = s[o + 5], w = s[o + 6], k = s[o + 7];
  out[a] = k * (1 - 2 * (y * y + z * z)); out[a + 1] = k * 2 * (x * y + w * z); out[a + 2] = k * 2 * (x * z - w * y);
  out[a + 3] = k * 2 * (x * y - w * z); out[a + 4] = k * (1 - 2 * (x * x + z * z)); out[a + 5] = k * 2 * (y * z + w * x);
  out[a + 6] = k * 2 * (x * z + w * y); out[a + 7] = k * 2 * (y * z - w * x); out[a + 8] = k * (1 - 2 * (x * x + y * y));
  out[a + 9] = s[o]; out[a + 10] = s[o + 1]; out[a + 11] = s[o + 2];
}
