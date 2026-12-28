/** The measured body as one skinned mesh: 127 bones, the corrections as morph targets, one draw. */
import * as THREE from 'three/webgpu';
import { ARTICULATED_BODY as B, type ArticulatedHumanoid } from '../../../src/physics/articulatedBody';
import type { Measured } from './measure';
import type { MeasuredPerson } from './person';

/** Bones that are written here and not by objects in the scene. */
class DrivenSkeleton extends THREE.Skeleton {
  override update(): void {
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

const SKIN = new THREE.Color(0xc9977c), HAIRLESS = new THREE.Color(0xc4917a), SHIRT = new THREE.Color(0x3a6f96), TROUSERS = new THREE.Color(0x3b4048), SHOES = new THREE.Color(0x22242a);

export class MeasuredSkin {
  readonly mesh: THREE.SkinnedMesh;
  /** Off: the plain blend of four bones, as most games have it. */
  corrected: boolean;
  private readonly parts = new Float64Array(B.COUNT * 4);
  private readonly place = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly inverse: Float64Array;

  constructor(readonly person: MeasuredPerson, of: Measured, material: THREE.MeshStandardNodeMaterial) {
    const m = person.model, geometry = new THREE.BufferGeometry(), position = Float32Array.from(person.surface);
    if (m.common) for (let k = 0; k < position.length; k++) position[k] += m.common[k];
    const index = new THREE.BufferAttribute(m.faces, 1), normals = (at: Float32Array): Float32Array => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(at, 3)); g.setIndex(index); g.computeVertexNormals(); return g.getAttribute('normal').array as Float32Array; };
    const normal = normals(position), colour = new Float32Array(m.points * 3);
    for (let p = 0; p < m.points; p++) {
      const b = of.owner[p], c = b === B.HEAD ? HAIRLESS : b === B.NECK || b === B.HAND_L || b === B.HAND_R || b === B.LOWER_ARM_L || b === B.LOWER_ARM_R ? SKIN : b === B.FOOT_L || b === B.FOOT_R || b === B.TOE_L || b === B.TOE_R ? SHOES : b === B.PELVIS || b === B.THIGH_L || b === B.THIGH_R || b === B.SHIN_L || b === B.SHIN_R ? TROUSERS : SHIRT;
      c.toArray(colour, p * 3);
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(m.skinJoint), 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(m.skinWeight, 4));
    geometry.setIndex(index);
    geometry.morphTargetsRelative = true;
    const shapes: THREE.BufferAttribute[] = [], tilts: THREE.BufferAttribute[] = [];
    for (const c of m.corrections) for (let k = 0; k < c.modes; k++) {
      const add = new Float32Array(m.points * 3), n = c.points.length;
      let most = 1e-6;
      for (let i = 0; i < n; i++) for (let r = 0; r < 3; r++) { const v = c.shapes[(k * n + i) * 3 + r]; add[c.points[i] * 3 + r] = v; most = Math.max(most, Math.abs(v)); }
      // How the light falls changes with it, taken at a centimeter of it.
      const by = 1 / most, tilted = normals(position.map((v, i) => v + add[i] * by)), tilt = tilted.map((v, i) => (v - normal[i]) / by);
      shapes.push(new THREE.BufferAttribute(add, 3));
      tilts.push(new THREE.BufferAttribute(tilt, 3));
    }
    if (shapes.length) { geometry.morphAttributes.position = shapes; geometry.morphAttributes.normal = tilts; }
    this.corrected = shapes.length > 0;
    this.mesh = new THREE.SkinnedMesh(geometry, material);
    this.mesh.bindMode = THREE.DetachedBindMode;
    this.mesh.bind(new DrivenSkeleton(m.joints.map(() => new THREE.Bone())), new THREE.Matrix4());
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    // Inverse of the rig's rest, as three columns and a place, by joint.
    this.inverse = new Float64Array(m.joints.length * 12);
    for (let j = 0; j < m.joints.length; j++) matrix(m.inverseBind, j * 8, this.inverse, j * 12);
  }

  /** Take the pose of a DMS body, `alpha` of the way through its last step. */
  follow(rig: ArticulatedHumanoid, alpha = 1): void {
    for (let b = 0; b < B.COUNT; b++) { rig.getInterpolatedTransform(b, alpha, this.place, this.turn); this.turn.toArray(this.parts, b * 4); }
    rig.getInterpolatedTransform(B.PELVIS, alpha, this.place, this.turn);
    const o = new THREE.Vector3().copy(rig.bodies[B.PELVIS].boneOriginLocal).applyQuaternion(this.turn).add(this.place);
    this.pose(this.parts, o.x, o.y, o.z);
  }

  /** The turns of the 21 parts, and where the hips are. */
  pose(parts: ArrayLike<number>, x: number, y: number, z: number): void {
    const p = this.person, to = this.mesh.skeleton.boneMatrices!, a = this.inverse, n = p.model.joints.length;
    p.pose(parts, x, y, z);
    for (let j = 0; j < n; j++) {
      matrix(p.states, j * 8, now, 0);
      const i = j * 12, o = j * 16;
      for (let c = 0; c < 4; c++) {
        const u = a[i + c * 3], v = a[i + c * 3 + 1], w = a[i + c * 3 + 2];
        for (let r = 0; r < 3; r++) to[o + c * 4 + r] = now[r] * u + now[3 + r] * v + now[6 + r] * w + (c === 3 ? now[9 + r] : 0);
        to[o + c * 4 + 3] = c === 3 ? 1 : 0;
      }
    }
    const into = this.mesh.morphTargetInfluences;
    if (into) for (let k = 0; k < into.length; k++) into[k] = this.corrected ? p.amounts[k] : 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.skeleton.dispose();
  }
}

const now = new Float64Array(12);

/** A joint's state as three columns and a place. */
function matrix(s: ArrayLike<number>, o: number, out: Float64Array, a: number): void {
  const x = s[o + 3], y = s[o + 4], z = s[o + 5], w = s[o + 6], k = s[o + 7];
  out[a] = k * (1 - 2 * (y * y + z * z)); out[a + 1] = k * 2 * (x * y + w * z); out[a + 2] = k * 2 * (x * z - w * y);
  out[a + 3] = k * 2 * (x * y - w * z); out[a + 4] = k * (1 - 2 * (x * x + z * z)); out[a + 5] = k * 2 * (y * z + w * x);
  out[a + 6] = k * 2 * (x * z + w * y); out[a + 7] = k * 2 * (y * z - w * x); out[a + 8] = k * (1 - 2 * (x * x + y * y));
  out[a + 9] = s[o]; out[a + 10] = s[o + 1]; out[a + 11] = s[o + 2];
}
