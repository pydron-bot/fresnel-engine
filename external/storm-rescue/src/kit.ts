/** Loads the model kits and turns them into as few draws as possible. */
import * as THREE from 'three/webgpu';
import { attribute, float, fract, mix, positionWorld, smoothstep, step, uniform, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AssetLibrary } from 'fresnel-engine';

export type Skin = 'paint' | 'glow' | 'glass';
export type Parts = Partial<Record<Skin, THREE.BufferGeometry>>;
const SKINS: readonly Skin[] = ['paint', 'glow', 'glass'];

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const vertexPaint = (): N => attribute('color', 'vec4');

/** 0 … 1: how wet everything painted is. */
export const uWet = uniform(0);
export const uTime = uniform(0);

/** Painted surfaces: colour and baked shade in the vertices, roughness in their alpha. */
export function paintMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  m.name = 'paint';
  const c = vertexPaint();
  m.colorNode = c.rgb.mul(mix(float(1), float(0.72), uWet));
  m.roughnessNode = mix(c.a, c.a.mul(0.45).add(0.05), uWet);
  return m;
}

/** Lamps and lit windows. `level` is a uniform; `blink` seconds makes each lamp flash in its own time. */
export function glowMaterial(level: { value: number }, blink = 0): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial();
  m.name = 'glow';
  m.lights = false;
  m.fog = false;
  let k: N = level;
  if (blink) {
    const phase: N = fract(uTime.div(blink).add(positionWorld.x.add(positionWorld.z).mul(0.0137)));
    k = k.mul(step(phase, 0.22).mul(0.94).add(0.06));
  }
  // Unlit, a lamp is dusty glass.
  m.colorNode = mix(vertexPaint().rgb.mul(0.16).add(vec3(0.012, 0.016, 0.02)), vertexPaint().rgb.mul(3.2), smoothstep(0, 1, k)) as N;
  return m;
}

export function glassMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.1, roughness: 0.07 });
  m.name = 'glass';
  m.colorNode = vertexPaint().rgb as N;
  m.envMapIntensity = 1.4;
  return m;
}

export class Kit {
  private readonly library = new AssetLibrary();
  private readonly parts = new Map<string, Parts>();

  async load(base: string, files: readonly string[], version: string): Promise<void> {
    const got = await this.library.loadManifest(base, files, version);
    const missing = files.filter((f) => !got.includes(f));
    if (missing.length) throw new Error(`Couldn’t load ${missing.join(', ')}. Check the connection and reload.`);
    for (const file of files) {
      const root = this.library.clone(file)!;
      for (const node of [...root.children]) this.parts.set(node.name, partsOf(node));
    }
  }

  get(name: string): Parts {
    const p = this.parts.get(name);
    if (!p) throw new Error(`No model named ${name}`);
    return p;
  }

  /** Triangles in a model, for budgets. */
  triangles(name: string): number {
    return SKINS.reduce((n, s) => n + (this.get(name)[s]?.index?.count ?? 0) / 3, 0);
  }

  /** Copies of models baked into one geometry per skin: scenery that never moves. */
  merge(spots: readonly { name: string; matrix: THREE.Matrix4 }[]): Parts {
    const lists: Record<Skin, THREE.BufferGeometry[]> = { paint: [], glow: [], glass: [] };
    for (const { name, matrix } of spots) {
      const parts = this.get(name);
      for (const skin of SKINS) {
        const g = parts[skin];
        if (g) lists[skin].push(g.clone().applyMatrix4(matrix));
      }
    }
    const out: Parts = {};
    for (const skin of SKINS) {
      if (!lists[skin].length) continue;
      const merged = mergeGeometries(lists[skin], false);
      if (!merged) throw new Error(`Couldn’t merge ${skin}`);
      merged.computeBoundingSphere();
      out[skin] = merged;
      for (const g of lists[skin]) g.dispose();
    }
    return out;
  }

  /** The same, in squares of `size` metres: what is out of view isn't drawn. */
  patches(spots: readonly { name: string; matrix: THREE.Matrix4 }[], size: number): Parts[] {
    const squares = new Map<string, { name: string; matrix: THREE.Matrix4 }[]>();
    for (const spot of spots) {
      const e = spot.matrix.elements, key = `${Math.floor(e[12] / size)},${Math.floor(e[14] / size)}`;
      const list = squares.get(key);
      if (list) list.push(spot);
      else squares.set(key, [spot]);
    }
    return [...squares.values()].map((list) => this.merge(list));
  }

  dispose(): void {
    for (const p of this.parts.values()) for (const g of Object.values(p)) g.dispose();
    this.library.dispose();
  }
}

function partsOf(node: THREE.Object3D): Parts {
  const out: Parts = {};
  node.updateMatrix();
  node.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = (mesh.material as THREE.Material).name as Skin;
    const src = mesh.geometry;
    const g = new THREE.BufferGeometry();
    g.setIndex(src.index);
    for (const key of ['position', 'normal', 'color']) g.setAttribute(key, asFloat(src.getAttribute(key) as THREE.BufferAttribute));
    out[SKINS.includes(name) ? name : 'paint'] = g;
  });
  return out;
}

/** Kits may store colours as normalized integers; merged geometry needs one type throughout. */
function asFloat(a: THREE.BufferAttribute): THREE.BufferAttribute {
  if (a.array instanceof Float32Array && !(a as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) return a;
  const out = new THREE.BufferAttribute(new Float32Array(a.count * a.itemSize), a.itemSize);
  for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) out.setComponent(i, c, a.getComponent(i, c));
  return out;
}

export interface Skins {
  paint: THREE.Material;
  glow: THREE.Material;
  glass: THREE.Material;
}
/** Meshes for a model's parts under one group. */
export function assemble(parts: Parts, skins: Skins, name: string, shadow = true): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  for (const skin of SKINS) {
    const g = parts[skin];
    if (!g) continue;
    const mesh = new THREE.Mesh(g, skins[skin]);
    mesh.name = `${name}-${skin}`;
    mesh.castShadow = shadow && skin === 'paint';
    mesh.receiveShadow = skin === 'paint';
    group.add(mesh);
  }
  return group;
}
/** One instanced draw per skin; set matrices on each. */
export function instanced(parts: Parts, skins: Skins, count: number, name: string, shadow = true): THREE.InstancedMesh[] {
  return SKINS.filter((s) => parts[s]).map((skin) => {
    const mesh = new THREE.InstancedMesh(parts[skin]!, skins[skin], count);
    mesh.name = `${name}-${skin}`;
    mesh.frustumCulled = false;
    mesh.castShadow = shadow && skin === 'paint';
    mesh.receiveShadow = skin === 'paint';
    return mesh;
  });
}

const UP = new THREE.Vector3(0, 1, 0);
export const placeMatrix = (x: number, y: number, z: number, yaw = 0, scale = 1): THREE.Matrix4 =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, yaw), new THREE.Vector3(scale, scale, scale));
