/**
 * Dedicated Web Worker for `VehicleGlbLibrary` (Job 201):
 * Downloads and parses `coachwork.glb` / `vehicles.glb`, merges each archetype into one
 * interleaved vertex-tagged geometry (`aPartColor`, `aPartKind`, `aWheelPivot`, `aDecalUv`),
 * computes `wheelRadius`, `seatAnchor`, and `wheelParts` (`sportWheels.ts`), and transfers
 * zero-copy `ArrayBuffer`s back to the main thread.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type WheelKey = 'fl' | 'fr' | 'rl' | 'rr';

export interface PackedWheelPart {
  key: WheelKey;
  hub: [number, number, number];
  begin: number;
  end: number;
}

export interface PackedArchetype {
  name: string;
  hasDecals: boolean;
  position: Float32Array;
  normal: Float32Array;
  /** Stride = 9 floats: `aPartColor(3)`, `aPartKind(1)`, `aWheelPivot(3)`, `aDecalUv(2)`. */
  interleaved: Float32Array;
  wheelRadius: number;
  seatAnchor: [number, number, number] | null;
  wheelParts: PackedWheelPart[] | null;
}

export interface VehiclePackResponse {
  ok: true;
  archetypes: PackedArchetype[];
}

export interface VehiclePackError {
  ok: false;
  message: string;
}

const WHEEL_NAME = /_wheel_[FR][LR]\d*$/;
const SPORT_WHEEL_NAME = /_wheel_[FR][LR]$/;

function classifyCarMaterial(name: string): number {
  switch (name) {
    case 'paint': return 0;
    case 'glass': return 1;
    case 'headlight': return 2;
    case 'taillight': return 3;
    case 'tyre': return 4;
    case 'trim': return 5;
    case 'siren_blue': return 6;
    case 'siren_red': return 7;
    default: return 8;
  }
}

function packArchetype(root: THREE.Object3D): PackedArchetype | null {
  root.position.set(0, 0, 0);
  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const hasDecals = root.userData?.decals === 1;
  const parts: THREE.BufferGeometry[] = [];
  const toRoot = new THREE.Matrix4();
  const pivot = new THREE.Vector3();
  const wheelParts: PackedWheelPart[] = [];
  let wheelOffset = 0;
  let wheelRadius = 0;
  let fixedTrack = false;

  const seatObj = root.getObjectByName(`${root.name}_seat`);
  let seatAnchor: [number, number, number] | null = null;
  if (seatObj) {
    const sm = new THREE.Matrix4().multiplyMatrices(invRoot, seatObj.matrixWorld);
    const sp = new THREE.Vector3().setFromMatrixPosition(sm);
    seatAnchor = [sp.x, sp.y, sp.z];
  }

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    if (!mat) return;
    toRoot.multiplyMatrices(invRoot, mesh.matrixWorld);

    let g = mesh.geometry.clone();
    const kind = classifyCarMaterial(mat.name);
    const keepUv = hasDecals && kind === 0 && g.getAttribute('uv') !== undefined;
    for (const attr of Object.keys(g.attributes)) {
      if (attr !== 'position' && attr !== 'normal' && !(keepUv && attr === 'uv')) {
        g.deleteAttribute(attr);
      }
    }
    if (g.index) g = g.toNonIndexed();
    g.applyMatrix4(toRoot);
    if (!g.getAttribute('normal')) g.computeVertexNormals();

    const n = g.getAttribute('position').count;
    const cArr = new Float32Array(n * 3);
    const kArr = new Float32Array(n).fill(kind);
    const wArr = new Float32Array(n * 3);
    const dArr = new Float32Array(n * 2).fill(-1);

    const col = mat.color ?? new THREE.Color(0xffffff);
    const owner = WHEEL_NAME.test(mesh.name) ? mesh : mesh.parent;
    const wheel = owner && WHEEL_NAME.test(owner.name) ? owner : null;
    const front = wheel && /_wheel_F/.test(wheel.name);
    if (wheel) {
      pivot.setFromMatrixPosition(wheel.matrixWorld).applyMatrix4(invRoot);
      if (front) wheelRadius = pivot.y;
      else if (pivot.y <= 0) fixedTrack = true;
    }

    // Record exact sport-wheel vertex ranges matching `sportWheels.ts` traversal order.
    const swOwner = SPORT_WHEEL_NAME.test(mesh.name) ? mesh : mesh.parent;
    if (swOwner && SPORT_WHEEL_NAME.test(swOwner.name)) {
      const key = swOwner.name.slice(-2).toLowerCase() as WheelKey;
      const hubV = new THREE.Vector3().setFromMatrixPosition(swOwner.matrixWorld).applyMatrix4(invRoot);
      const prev = wheelParts.at(-1);
      if (prev && prev.key === key && prev.end === wheelOffset) prev.end += n;
      else wheelParts.push({ key, hub: [hubV.x, hubV.y, hubV.z], begin: wheelOffset, end: wheelOffset + n });
    }
    wheelOffset += n;

    const uvAttr = keepUv ? (g.getAttribute('uv') as THREE.BufferAttribute) : null;
    if (uvAttr) g.deleteAttribute('uv');

    for (let i = 0; i < n; i++) {
      cArr[i * 3] = col.r;
      cArr[i * 3 + 1] = col.g;
      cArr[i * 3 + 2] = col.b;
      if (wheel) {
        wArr[i * 3] = pivot.x;
        wArr[i * 3 + 1] = pivot.z;
        wArr[i * 3 + 2] = front ? 1 : -1;
      }
      if (uvAttr) {
        dArr[i * 2] = uvAttr.getX(i);
        dArr[i * 2 + 1] = uvAttr.getY(i);
      }
    }
    g.setAttribute('aPartColor', new THREE.BufferAttribute(cArr, 3));
    g.setAttribute('aPartKind', new THREE.BufferAttribute(kArr, 1));
    g.setAttribute('aWheelPivot', new THREE.BufferAttribute(wArr, 3));
    g.setAttribute('aDecalUv', new THREE.BufferAttribute(dArr, 2));
    parts.push(g);
  });

  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  if (!merged) return null;

  const posAttr = merged.getAttribute('position') as THREE.BufferAttribute;
  const nrmAttr = merged.getAttribute('normal') as THREE.BufferAttribute;
  const vCount = posAttr.count;
  const position = new Float32Array(posAttr.array);
  const normal = new Float32Array(nrmAttr.array);

  const cAttr = merged.getAttribute('aPartColor') as THREE.BufferAttribute;
  const kAttr = merged.getAttribute('aPartKind') as THREE.BufferAttribute;
  const wAttr = merged.getAttribute('aWheelPivot') as THREE.BufferAttribute;
  const dAttr = merged.getAttribute('aDecalUv') as THREE.BufferAttribute;
  const interleaved = new Float32Array(vCount * 9);
  for (let i = 0; i < vCount; i++) {
    const o = i * 9;
    interleaved[o] = cAttr.array[i * 3];
    interleaved[o + 1] = cAttr.array[i * 3 + 1];
    interleaved[o + 2] = cAttr.array[i * 3 + 2];
    interleaved[o + 3] = kAttr.array[i];
    interleaved[o + 4] = wAttr.array[i * 3];
    interleaved[o + 5] = wAttr.array[i * 3 + 1];
    interleaved[o + 6] = wAttr.array[i * 3 + 2];
    interleaved[o + 7] = dAttr.array[i * 2];
    interleaved[o + 8] = dAttr.array[i * 2 + 1];
  }
  merged.dispose();

  const validWheels = wheelParts.length === 4 && new Set(wheelParts.map((p) => p.key)).size === 4
    ? wheelParts
    : null;

  return {
    name: root.name,
    hasDecals,
    position,
    normal,
    interleaved,
    wheelRadius: wheelRadius > 0 && !fixedTrack ? wheelRadius : 0,
    seatAnchor,
    wheelParts: validWheels,
  };
}

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<{ url: string }>) => void) | null;
  postMessage(msg: VehiclePackResponse | VehiclePackError, transfer?: Transferable[]): void;
};

ctx.onmessage = async (ev) => {
  try {
    const res = await fetch(ev.data.url);
    if (!res.ok) throw new Error(`HTTP ${res.status} loading ${ev.data.url}`);
    const data = await res.arrayBuffer();
    const loader = new GLTFLoader();
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      loader.parse(data, '', resolve, reject);
    });
    const archetypes: PackedArchetype[] = [];
    const transfer: Transferable[] = [];
    for (const child of gltf.scene.children) {
      const packed = packArchetype(child);
      if (!packed) continue;
      archetypes.push(packed);
      transfer.push(packed.position.buffer, packed.normal.buffer, packed.interleaved.buffer);
    }
    ctx.postMessage({ ok: true, archetypes }, transfer);
  } catch (err) {
    ctx.postMessage({ ok: false, message: err instanceof Error ? err.message : String(err) });
  }
};
