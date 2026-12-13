/**
 * Reusable Multi-Archetype Blender Vehicle GLB Loader (`VehicleGlbLibrary`) for Fresnel Engine:
 *  - Loads a multi-car `vehicles.glb` pack (each archetype as a root child) + optional `vehicle_decals.png`
 *  - Produces single-draw vertex-tagged `BufferGeometry` per archetype for `TrafficSystem.attachVehicleArchetypes`
 *  - Clones individual hero / pursuit / parked 3D car instances with steering front-wheel pivots, glossy paint,
 *    decal overlay, glowing headlights/taillights & flashing police siren bars!
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createCarDetailPbrMaps, createUrbanMetalPbrMaps, type PbrTextureSet } from '../world/urbanTextures';

let cachedCarPbr: { paint: PbrTextureSet; tire: PbrTextureSet; trim: PbrTextureSet } | null = null;
function getCarPbr(): { paint: PbrTextureSet; tire: PbrTextureSet; trim: PbrTextureSet } {
  if (!cachedCarPbr) {
    const dt = createCarDetailPbrMaps(128);
    cachedCarPbr = { paint: dt.paint, tire: dt.tire, trim: createUrbanMetalPbrMaps(128) };
  }
  return cachedCarPbr;
}

function ensureBoxUvs(geo: THREE.BufferGeometry, scale = 1.4): void {
  if (geo.getAttribute('uv')) return;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!pos) return;
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    const ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i)), az = Math.abs(nrm.getZ(i));
    if (ay >= ax && ay >= az) { uvs[i * 2] = px * scale; uvs[i * 2 + 1] = pz * scale; }
    else if (ax >= az) { uvs[i * 2] = pz * scale; uvs[i * 2 + 1] = py * scale; }
    else { uvs[i * 2] = px * scale; uvs[i * 2 + 1] = py * scale; }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

export const CAR_PART_KIND = {
  paint: 0,
  glass: 1,
  headlight: 2,
  taillight: 3,
  tyre: 4,
  trim: 5,
  sirenBlue: 6,
  sirenRed: 7,
  other: 8,
} as const;

export function classifyCarMaterial(name: string): number {
  switch (name) {
    case 'paint': return CAR_PART_KIND.paint;
    case 'glass': return CAR_PART_KIND.glass;
    case 'headlight': return CAR_PART_KIND.headlight;
    case 'taillight': return CAR_PART_KIND.taillight;
    case 'tyre': return CAR_PART_KIND.tyre;
    case 'trim': return CAR_PART_KIND.trim;
    case 'siren_blue': return CAR_PART_KIND.sirenBlue;
    case 'siren_red': return CAR_PART_KIND.sirenRed;
    default: return CAR_PART_KIND.other;
  }
}

export interface VehicleInstanceHandle {
  root: THREE.Group;
  frontWheels: THREE.Object3D[];
  seatAnchor: THREE.Vector3 | null;
  paintMats: THREE.MeshStandardMaterial[];
  headMats: THREE.MeshStandardMaterial[];
  tailMats: THREE.MeshStandardMaterial[];
  sirenBlueMats: THREE.MeshStandardMaterial[];
  sirenRedMats: THREE.MeshStandardMaterial[];
}

function isFrontWheelNode(obj: THREE.Object3D): boolean {
  return /_wheel_F[LR]$/.test(obj.name) || (!!obj.parent && /_wheel_F[LR]$/.test(obj.parent.name));
}

function buildTaggedArchetypeGeometry(root: THREE.Object3D): THREE.BufferGeometry | null {
  const savedPos = root.position.clone();
  root.position.set(0, 0, 0);
  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const hasDecals = root.userData?.decals === 1;
  const parts: THREE.BufferGeometry[] = [];
  const toRoot = new THREE.Matrix4();
  const pivot = new THREE.Vector3();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    if (!mat) return;
    toRoot.multiplyMatrices(invRoot, mesh.matrixWorld);

    let g = mesh.geometry.clone();
    const kind = classifyCarMaterial(mat.name);
    const keepUv = hasDecals && kind === CAR_PART_KIND.paint && g.getAttribute('uv') !== undefined;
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
    const front = isFrontWheelNode(mesh) ? pivot.setFromMatrixPosition(toRoot) : null;
    const uvAttr = keepUv ? (g.getAttribute('uv') as THREE.BufferAttribute) : null;
    if (uvAttr) g.deleteAttribute('uv');

    for (let i = 0; i < n; i++) {
      cArr[i * 3] = col.r;
      cArr[i * 3 + 1] = col.g;
      cArr[i * 3 + 2] = col.b;
      if (front) {
        wArr[i * 3] = front.x;
        wArr[i * 3 + 1] = front.z;
        wArr[i * 3 + 2] = 1;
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

  root.position.copy(savedPos);
  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

export class VehicleGlbLibrary {
  readonly roots = new Map<string, THREE.Object3D>();
  readonly instancedGeometries = new Map<string, THREE.BufferGeometry>();
  decals: THREE.Texture | null = null;

  static async load(vehiclesGlbUrl: string, decalsUrl?: string): Promise<VehicleGlbLibrary> {
    const lib = new VehicleGlbLibrary();
    const gltfLoader = new GLTFLoader();
    const texLoader = new THREE.TextureLoader();

    const [gltf, decals] = await Promise.all([
      gltfLoader.loadAsync(vehiclesGlbUrl),
      decalsUrl
        ? texLoader.loadAsync(decalsUrl).then(
            (t) => {
              t.colorSpace = THREE.SRGBColorSpace;
              t.flipY = false;
              t.anisotropy = 4;
              return t;
            },
            () => null,
          )
        : Promise.resolve(null),
    ]);
    lib.decals = decals;

    for (const child of [...gltf.scene.children]) {
      child.position.set(0, 0, 0);
      lib.roots.set(child.name, child);
      const geo = buildTaggedArchetypeGeometry(child);
      if (geo) lib.instancedGeometries.set(child.name, geo);
    }
    return lib;
  }

  get archetypeNames(): string[] {
    return [...this.roots.keys()];
  }

  /**
   * Create an individual high-detail 3D vehicle in a SINGLE draw call (merged vertex-tagged geometry
   * with GPU front-wheel steering, crisp `vehicle_decals.png` overlay, lights & red/blue siren bars!).
   */
  createInstance(archetype: string, paintHex?: number): VehicleInstanceHandle | null {
    const src = this.roots.get(archetype);
    if (!src) return null;

    src.position.set(0, 0, 0);
    src.updateMatrixWorld(true);
    const seatObj = src.getObjectByName(`${archetype}_seat`);
    let seatAnchor: THREE.Vector3 | null = null;
    if (seatObj) {
      const inv = new THREE.Matrix4().copy(src.matrixWorld).invert();
      const m = new THREE.Matrix4().multiplyMatrices(inv, seatObj.matrixWorld);
      seatAnchor = new THREE.Vector3().setFromMatrixPosition(m);
    }

    const mergedGeo = this.instancedGeometries.get(archetype);
    if (mergedGeo) {
      const root = new THREE.Group();
      const wheelProxy = new THREE.Object3D();
      const paintMatProxy = new THREE.MeshStandardMaterial({ color: paintHex ?? 0xffffff });
      const headMatProxy = new THREE.MeshStandardMaterial({ emissive: 0xffe8c2, emissiveIntensity: 3.0 });
      const tailMatProxy = new THREE.MeshStandardMaterial({ emissive: 0xff1e16, emissiveIntensity: 2.2 });
      const sirenBlueProxy = new THREE.MeshStandardMaterial({ emissive: 0x2563eb, emissiveIntensity: 1.5 });
      const sirenRedProxy = new THREE.MeshStandardMaterial({ emissive: 0xef4444, emissiveIntensity: 1.5 });

      const uPaint = { value: new THREE.Color(paintHex ?? 0xffffff) };
      const uSteer = { value: 0 };
      const uHead = { value: 3.0 };
      const uTail = { value: 2.2 };
      const uBlue = { value: 1.5 };
      const uRed = { value: 1.5 };
      const decalsTex = this.decals;

      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.32,
        metalness: 0.22,
      });
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uCarPaint = uPaint;
        sh.uniforms.uSteer = uSteer;
        sh.uniforms.uHeadGlow = uHead;
        sh.uniforms.uTailGlow = uTail;
        sh.uniforms.uBlueGlow = uBlue;
        sh.uniforms.uRedGlow = uRed;
        sh.uniforms.uDecals = { value: decalsTex };
        sh.uniforms.uHasDecals = { value: decalsTex ? 1.0 : 0.0 };
        sh.vertexShader = sh.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
attribute vec3 aPartColor;
attribute float aPartKind;
attribute vec3 aWheelPivot;
attribute vec2 aDecalUv;
uniform float uSteer;
varying vec3 vPartColor;
varying float vPartKind;
varying vec2 vDecalUv;`,
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
vPartColor = aPartColor;
vPartKind = aPartKind;
vDecalUv = aDecalUv;
if (aWheelPivot.z > 0.5) {
  float cs = cos(uSteer);
  float sn = sin(uSteer);
  vec2 wd = transformed.xz - aWheelPivot.xy;
  transformed.x = aWheelPivot.x + wd.x * cs + wd.y * sn;
  transformed.z = aWheelPivot.y - wd.x * sn + wd.y * cs;
}`,
          );
        sh.fragmentShader = sh.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
uniform vec3 uCarPaint;
uniform float uHeadGlow;
uniform float uTailGlow;
uniform float uBlueGlow;
uniform float uRedGlow;
uniform sampler2D uDecals;
uniform float uHasDecals;
varying vec3 vPartColor;
varying float vPartKind;
varying vec2 vDecalUv;`,
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
int pk = int(vPartKind + 0.5);
if (pk == 0) {
  diffuseColor.rgb = uCarPaint;
  if (uHasDecals > 0.5 && vDecalUv.x >= 0.0) {
    vec4 dc = texture2D(uDecals, vDecalUv);
    diffuseColor.rgb = mix(diffuseColor.rgb, dc.rgb, dc.a * 0.92);
  }
} else {
  diffuseColor.rgb = vPartColor;
}`,
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
int pkR = int(vPartKind + 0.5);
if (pkR == 0) roughnessFactor = 0.28;
else if (pkR == 1) roughnessFactor = 0.08;
else if (pkR == 4) roughnessFactor = 0.88;
else if (pkR == 5) roughnessFactor = 0.52;`,
          )
          .replace(
            '#include <metalnessmap_fragment>',
            `#include <metalnessmap_fragment>
int pkM = int(vPartKind + 0.5);
if (pkM == 0) metalnessFactor = 0.22;
else if (pkM == 1) metalnessFactor = 0.85;
else if (pkM == 4) metalnessFactor = 0.05;`,
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
int pkE = int(vPartKind + 0.5);
if (pkE == 2) totalEmissiveRadiance += vec3(1.0, 0.94, 0.78) * uHeadGlow;
else if (pkE == 3) totalEmissiveRadiance += vec3(1.0, 0.09, 0.06) * uTailGlow;
else if (pkE == 6) totalEmissiveRadiance += vec3(0.18, 0.52, 1.0) * uBlueGlow;
else if (pkE == 7) totalEmissiveRadiance += vec3(1.0, 0.14, 0.14) * uRedGlow;`,
          );
      };
      mat.customProgramCacheKey = () => `fe-single-car-${decalsTex ? 'dec' : 'plain'}`;

      const mesh = new THREE.Mesh(mergedGeo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.onBeforeRender = () => {
        uPaint.value.copy(paintMatProxy.color);
        uSteer.value = wheelProxy.rotation.y;
        uHead.value = headMatProxy.emissiveIntensity;
        uTail.value = tailMatProxy.emissiveIntensity;
        uBlue.value = sirenBlueProxy.emissiveIntensity;
        uRed.value = sirenRedProxy.emissiveIntensity;
      };
      root.add(mesh);
      return {
        root,
        frontWheels: [wheelProxy],
        seatAnchor,
        paintMats: [paintMatProxy],
        headMats: [headMatProxy],
        tailMats: [tailMatProxy],
        sirenBlueMats: [sirenBlueProxy],
        sirenRedMats: [sirenRedProxy],
      };
    }

    const clone = src.clone(true);
    clone.position.set(0, 0, 0);
    const root = new THREE.Group();
    root.add(clone);

    const frontWheels: THREE.Object3D[] = [];
    const paintMats: THREE.MeshStandardMaterial[] = [];
    const headMats: THREE.MeshStandardMaterial[] = [];
    const tailMats: THREE.MeshStandardMaterial[] = [];
    const sirenBlueMats: THREE.MeshStandardMaterial[] = [];
    const sirenRedMats: THREE.MeshStandardMaterial[] = [];
    const clonedMats = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    const hasDecals = src.userData?.decals === 1 && this.decals !== null;

    clone.traverse((obj) => {
      if (/_wheel_F[LR]$/.test(obj.name)) {
        frontWheels.push(obj);
      }
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      ensureBoxUvs(mesh.geometry, 1.8);

      const wrapMat = (orig: THREE.Material): THREE.MeshStandardMaterial => {
        let m = clonedMats.get(orig);
        if (m) return m;
        m = (orig as THREE.MeshStandardMaterial).clone();
        const kind = classifyCarMaterial(m.name);
        const carPbr = getCarPbr();
        if (kind === CAR_PART_KIND.paint) {
          if (paintHex !== undefined) m.color.setHex(paintHex);
          m.roughness = 0.32;
          m.roughnessMap = carPbr.paint.roughnessMap;
          m.bumpMap = carPbr.paint.bumpMap;
          m.bumpScale = 0.008;
          // Moderate dielectric/clearcoat metalness so crisp white police paint (#f2f2f2) & yellow taxis stay bright!
          m.metalness = 0.22;
          if (hasDecals && this.decals) {
            // Composite subtle crisp decals (panel seams, grille, plates) over paint via shader
            const decTex = this.decals;
            m.onBeforeCompile = (sh) => {
              sh.uniforms.uCarDecals = { value: decTex };
              sh.vertexShader = sh.vertexShader
                .replace('#include <common>', '#include <common>\nvarying vec2 vCarDecUv;')
                .replace('#include <uv_vertex>', '#include <uv_vertex>\nvCarDecUv = uv;');
              sh.fragmentShader = sh.fragmentShader
                .replace('#include <common>', '#include <common>\nuniform sampler2D uCarDecals;\nvarying vec2 vCarDecUv;')
                .replace(
                  '#include <color_fragment>',
                  `#include <color_fragment>
vec4 carDec = texture2D(uCarDecals, vCarDecUv);
diffuseColor.rgb = mix(diffuseColor.rgb, carDec.rgb, carDec.a * 0.92);`,
                );
            };
            m.customProgramCacheKey = () => 'fe-hero-car-decals';
          }
          paintMats.push(m);
        } else if (kind === CAR_PART_KIND.glass) {
          m.color.setHex(0x0c1624);
          m.roughness = 0.06;
          m.metalness = 0.90;
        } else if (kind === CAR_PART_KIND.tyre) {
          m.map = carPbr.tire.map;
          m.roughnessMap = carPbr.tire.roughnessMap;
          m.bumpMap = carPbr.tire.bumpMap;
          m.bumpScale = 0.04;
          m.roughness = 1.0;
          m.metalness = 0.06;
        } else if (kind === CAR_PART_KIND.trim) {
          m.map = carPbr.trim.map;
          m.roughnessMap = carPbr.trim.roughnessMap;
          m.bumpMap = carPbr.trim.bumpMap;
          m.bumpScale = 0.025;
          m.roughness = 1.0;
          m.metalness = 0.36;
        } else if (kind === CAR_PART_KIND.headlight) {
          m.emissive.setHex(0xffe8c2);
          m.emissiveIntensity = 3.2;
          headMats.push(m);
        } else if (kind === CAR_PART_KIND.taillight) {
          m.emissive.setHex(0xff1e16);
          m.emissiveIntensity = 2.4;
          tailMats.push(m);
        } else if (kind === CAR_PART_KIND.sirenBlue) {
          m.emissive.setHex(0x2563eb);
          m.emissiveIntensity = 2.5;
          sirenBlueMats.push(m);
        } else if (kind === CAR_PART_KIND.sirenRed) {
          m.emissive.setHex(0xef4444);
          m.emissiveIntensity = 2.5;
          sirenRedMats.push(m);
        }
        clonedMats.set(orig, m);
        return m;
      };

      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map(wrapMat)
        : wrapMat(mesh.material);
    });

    return { root, frontWheels, seatAnchor, paintMats, headMats, tailMats, sirenBlueMats, sirenRedMats };
  }

  /**
   * Create a single-draw `MeshStandardMaterial` for `instancedGeometries` (e.g. parked Police HQ / Fire / Ambulance fleets)
   * that properly shades `aPartKind` (paint vs dark trim/tyres/glass/lights) and composites `vehicle_decals.png`!
   */
  createBatchMaterial(paintHex: number): THREE.MeshStandardMaterial {
    const paintCol = new THREE.Color(paintHex);
    const decalsTex = this.decals;
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.34,
      metalness: 0.24,
    });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uBatchPaint = { value: paintCol };
      sh.uniforms.uDecals = { value: decalsTex };
      sh.uniforms.uHasDecals = { value: decalsTex ? 1.0 : 0.0 };
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
attribute vec3 aPartColor;
attribute float aPartKind;
attribute vec2 aDecalUv;
varying vec3 vPartColor;
varying float vPartKind;
varying vec2 vDecalUv;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vPartColor = aPartColor;
vPartKind = aPartKind;
vDecalUv = aDecalUv;`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform vec3 uBatchPaint;
uniform sampler2D uDecals;
uniform float uHasDecals;
varying vec3 vPartColor;
varying float vPartKind;
varying vec2 vDecalUv;`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
int pk = int(vPartKind + 0.5);
if (pk == 0) {
  diffuseColor.rgb = uBatchPaint;
  if (uHasDecals > 0.5 && vDecalUv.x >= 0.0) {
    vec4 dc = texture2D(uDecals, vDecalUv);
    diffuseColor.rgb = mix(diffuseColor.rgb, dc.rgb, dc.a * 0.92);
  }
} else {
  diffuseColor.rgb = vPartColor;
}`,
        );
    };
    mat.customProgramCacheKey = () => `fe-civic-batch-${decalsTex ? 'dec' : 'plain'}`;
    return mat;
  }
}
