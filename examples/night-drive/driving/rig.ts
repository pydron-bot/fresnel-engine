/**
 * Moves the parts of the driven model that move: the front wheels turn, all of them roll, and the semi's trailer
 * swings. The models come as one piece (`vehicles/`), so the trailer is cut free here, once, when the truck is built:
 * every triangle behind the cab and above the frame, or behind the drive axles, is the trailer's.
 */
import * as THREE from 'three/webgpu';
import type { DrivableModelId } from '../contract';

/** Where the trailer begins, how high its floor is, where the tractor ends, and the pin it turns about (model space, m). */
const SEMI_CUT = { front: -1.72, floor: 1.24, tractorEnd: -4.75, pin: -2.96 };

function take(src: THREE.BufferGeometry, faces: number[], shift: number): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src.attributes)) {
    const n = attr.itemSize;
    const from = attr.array as Float32Array;
    const to = new Float32Array(faces.length * 3 * n);
    for (let i = 0; i < faces.length; i++) to.set(from.subarray(faces[i] * 3 * n, (faces[i] + 1) * 3 * n), i * 3 * n);
    if (name === 'position' && shift) for (let i = 2; i < to.length; i += 3) to[i] += shift;
    out.setAttribute(name, new THREE.BufferAttribute(to, n));
  }
  return out;
}

function cutTrailer(root: THREE.Object3D, wheels: readonly THREE.Object3D[]): THREE.Group {
  const trailer = new THREE.Group();
  trailer.name = 'trailer';
  trailer.position.z = SEMI_CUT.pin;
  for (const o of [...root.children]) {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.geometry.index || Array.isArray(mesh.material)) continue;
    const at = mesh.geometry.attributes.position;
    const tractor: number[] = [];
    const behind: number[] = [];
    for (let f = 0; f < at.count / 3; f++) {
      const i = f * 3;
      const y = (at.getY(i) + at.getY(i + 1) + at.getY(i + 2)) / 3;
      const z = (at.getZ(i) + at.getZ(i + 1) + at.getZ(i + 2)) / 3;
      (z < SEMI_CUT.tractorEnd || (z < SEMI_CUT.front && y > SEMI_CUT.floor) ? behind : tractor).push(f);
    }
    if (!behind.length || !mesh.position.equals(ZERO)) continue;
    const piece = new THREE.Mesh(take(mesh.geometry, behind, -SEMI_CUT.pin), mesh.material);
    piece.frustumCulled = mesh.frustumCulled;
    piece.renderOrder = mesh.renderOrder;
    trailer.add(piece);
    const whole = mesh.geometry;
    if (tractor.length) mesh.geometry = take(whole, tractor, 0);
    else mesh.removeFromParent();
    whole.dispose();
  }
  for (const w of wheels) {
    if (w.position.z < SEMI_CUT.tractorEnd) {
      w.position.z -= SEMI_CUT.pin;
      trailer.add(w);
    }
  }
  root.add(trailer);
  return trailer;
}
const ZERO = new THREE.Vector3();

export class DrivenRig {
  private readonly trailer: THREE.Group | null;
  private readonly front: THREE.Object3D[] = [];

  constructor(root: THREE.Object3D, private readonly wheels: readonly THREE.Object3D[], model: DrivableModelId) {
    let nose = -Infinity;
    for (const w of wheels) nose = Math.max(nose, w.position.z);
    for (const w of wheels) {
      w.rotation.order = 'YXZ';
      if (w.position.z > nose - 0.3) this.front.push(w);
    }
    this.trailer = model === 'semi' ? cutTrailer(root, wheels) : null;
  }

  update(steer: number, spin: number, hitch: number): void {
    for (const w of this.wheels) w.rotation.x = spin;
    for (const w of this.front) w.rotation.y = -steer;
    if (this.trailer) this.trailer.rotation.y = hitch;
  }

  /** Frees the pieces cut from the model (the model's own `dispose` knows nothing of them). */
  dispose(): void {
    this.trailer?.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  }
}
