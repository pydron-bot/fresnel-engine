/** The page's models: Storm Rescue's own boats, buoys, houses and rocks, joined into as few draws as possible. */
import * as THREE from 'three/webgpu';
import { attribute, mix, smoothstep, uniform, vec3 } from 'three/tsl';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import boatUrl from '../../../external/storm-rescue/public/models/boat.glb?url';
import coastUrl from '../../../external/storm-rescue/public/models/coast.glb?url';
import seaUrl from '../../../external/storm-rescue/public/models/sea.glb?url';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const SKINS = ['paint', 'glow', 'glass'] as const;
type Skin = (typeof SKINS)[number];
type Parts = Partial<Record<Skin, THREE.BufferGeometry>>;
export interface Spot {
  name: string;
  matrix: THREE.Matrix4;
}

const UP = new THREE.Vector3(0, 1, 0);
export const at = (x: number, y: number, z: number, yaw = 0, scale = 1): THREE.Matrix4 =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, yaw), new THREE.Vector3(scale, scale, scale));

export class Models {
  private readonly parts = new Map<string, Parts>();
  /** 0 by day … 1: windows and lamps are lit. */
  readonly lit = uniform(0);
  readonly skins: Record<Skin, THREE.Material>;

  constructor() {
    // Colour and baked shade are in the vertices, roughness in their alpha.
    const c: N = attribute('color', 'vec4');
    const paint = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
    paint.name = 'paint';
    paint.colorNode = c.rgb;
    paint.roughnessNode = c.a;
    const glass = new THREE.MeshStandardNodeMaterial({ metalness: 0.1, roughness: 0.07 });
    glass.name = 'glass';
    glass.colorNode = c.rgb;
    const glow = new THREE.MeshBasicNodeMaterial();
    glow.name = 'glow';
    glow.lights = false;
    glow.fog = false;
    glow.colorNode = mix(c.rgb.mul(0.16).add(vec3(0.012, 0.016, 0.02)), c.rgb.mul(3.2), smoothstep(0, 1, this.lit));
    this.skins = { paint, glow, glass };
  }

  async load(): Promise<void> {
    const loader = new GLTFLoader();
    for (const { scene } of await Promise.all([boatUrl, coastUrl, seaUrl].map((url) => loader.loadAsync(url)))) for (const node of scene.children) this.parts.set(node.name, partsOf(node));
  }

  get(name: string): Parts {
    const p = this.parts.get(name);
    if (!p) throw new Error(`No model named ${name}`);
    return p;
  }

  /** Copies that never move, joined: one draw for each kind of surface. */
  still(spots: readonly Spot[], name: string, shadow = true): THREE.Group {
    const joined: Parts = {};
    for (const skin of SKINS) {
      const list = spots.flatMap(({ name: n, matrix }) => (this.get(n)[skin] ? [this.get(n)[skin]!.clone().applyMatrix4(matrix)] : []));
      if (!list.length) continue;
      joined[skin] = mergeGeometries(list, false);
      for (const g of list) g.dispose();
    }
    return this.group(joined, name, shadow);
  }

  /** One that moves. */
  one(name: string, shadow = true): THREE.Group {
    return this.group(this.get(name), name, shadow);
  }

  private group(parts: Parts, name: string, shadow: boolean): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    for (const skin of SKINS) {
      if (!parts[skin]) continue;
      const mesh = new THREE.Mesh(parts[skin], this.skins[skin]);
      mesh.name = `${name}-${skin}`;
      mesh.castShadow = shadow && skin === 'paint';
      mesh.receiveShadow = skin === 'paint';
      group.add(mesh);
    }
    return group;
  }
}

function partsOf(node: THREE.Object3D): Parts {
  const out: Parts = {};
  node.updateMatrixWorld(true);
  const back = node.matrixWorld.clone().invert();
  node.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = (mesh.material as THREE.Material).name as Skin, g = new THREE.BufferGeometry();
    g.setIndex(mesh.geometry.index);
    for (const key of ['position', 'normal', 'color']) {
      const a = mesh.geometry.getAttribute(key), all = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) all[i * a.itemSize + c] = a.getComponent(i, c);
      g.setAttribute(key, new THREE.BufferAttribute(all, a.itemSize));
    }
    // (The files hold small whole numbers; the size is in the mesh.)
    if (mesh !== node) g.applyMatrix4(back.clone().multiply(mesh.matrixWorld));
    out[SKINS.includes(name) ? name : 'paint'] = g;
  });
  return out;
}
