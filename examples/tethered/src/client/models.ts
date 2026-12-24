// Frames, viewmodels and pickups. Each builder uses the Blender art
// (public/assets/*.glb via assets.ts) once it has loaded, and otherwise the
// blocky stand-ins built from boxes here (same pivots, so animation code
// doesn't care which it gets).

import { rail } from './gantry';
import { W } from '../sim/weapons';
import * as THREE from 'three/webgpu';
import { attribute, dot, materialEmissive, normalView, positionViewDirection, uniform } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toNodeMaterial } from '../../../../src/webgpu/materials/toNodeMaterial.ts';
import { createShieldMaterial, type ShieldUniforms } from '../../../../src/vfx/shieldDome.ts';
import type { PickupKind } from '../sim/map.ts';
import { art, materialsNamed, type ArtName } from './assets.ts';
import { newAnim, type AnimState } from './frameanim.ts';

export const TEAM_COLORS = [
  // Local 9 (Union): blue-collar blue plates, amber work-light visor.
  { plate: 0x2d5fb5, trim: 0x1b2f52, visor: 0xffb347, light: 0x4f8cff, css: '#4f8cff' },
  // Cassius Ore (Company): white corporate plates, red trim and visor.
  { plate: 0xd8d6cf, trim: 0xb3242b, visor: 0xff3b3b, light: 0xff4d4d, css: '#ff5a5a' },
];

const std = (color: number, rough = 0.6, metal = 0.5, emissive = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive, emissiveIntensity: emissive ? 1.6 : 0 });

function part(geo: THREE.BoxGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

const B = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** Joint offsets (see blender/lib/frame.py): waist above the feet, knee below the hip, elbow below the shoulder. */
export const WAIST = 1.05;
export const KNEE = 0.47;
export const ELBOW = 0.39;

/** A frame's pivots (all rest at zero rotation; src/client/frameanim.ts poses them). */
export interface FrameModel {
  root: THREE.Group;
  /** Pelvis and everything above it. */
  body: THREE.Object3D;
  hipL: THREE.Object3D;
  hipR: THREE.Object3D;
  kneeL: THREE.Object3D;
  kneeR: THREE.Object3D;
  /** Waist pivot: torso, arms and head. */
  chest: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  elbowL: THREE.Object3D;
  elbowR: THREE.Object3D;
  head: THREE.Object3D;
  shield: THREE.Mesh;
  shieldU?: ShieldUniforms;
  spineLight: THREE.Mesh;
  /** Arc Blade on the right arm, shown while it's the frame's weapon. */
  blade: THREE.Group;
  /** Arm-cannon muzzle (GLB frames only): where third-person shots start. */
  muzzle?: THREE.Object3D;
  /** Flashed white on a hit. */
  mats: (THREE.MeshStandardMaterial | THREE.MeshStandardNodeMaterial)[];
  anim: AnimState;
  flash: number;
}

const JOINTS = ['body', 'hipL', 'hipR', 'kneeL', 'kneeR', 'chest', 'armL', 'armR', 'elbowL', 'elbowR', 'head'] as const;
type Joints = Record<(typeof JOINTS)[number], THREE.Object3D>;

function finishFrame(root: THREE.Group, j: Joints, rest: Omit<FrameModel, keyof Joints | 'root' | 'anim' | 'flash'>): FrameModel {
  // Yaw first, then pitch/swing, then roll: legs swing in the plane they're turned to.
  for (const k of ['body', 'hipL', 'hipR', 'chest', 'head'] as const) j[k].rotation.order = 'YXZ';
  const f: FrameModel = { root, ...j, ...rest, anim: newAnim(), flash: 0 };
  return f;
}

const darkMetal = std(0x2c2e31, 0.55, 0.75);
const midMetal = std(0x55585c, 0.5, 0.7);
const hazardMat = std(0xd9a400, 0.6, 0.2);

/**
 * A frame: about 1.8 m tall, facing -z. Origin at the feet.
 * Repurposed mining machinery: heavy shoulders, piston legs, a sensor-block head
 * and the uplink spine on its back.
 */
export function buildFrame(team: number, rim = false, phone = false): FrameModel {
  return frameFromArt(team, rim, phone) ?? boxFrame(team);
}

interface BoneDef {
  name: (typeof JOINTS)[number];
  parent: number; // -1 for root ('body')
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  scale: THREE.Vector3;
}

interface SkinnedPartDef {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  castShadow: boolean;
  cloneKind?: 'plate' | 'trim';
}

interface SkinnedFrameTemplate {
  bones: BoneDef[];
  parts: SkinnedPartDef[];
  spineGeo: THREE.BufferGeometry;
  spineMat: THREE.Material;
  spinePos: THREE.Vector3;
  spineQuat: THREE.Quaternion;
  spineScale: THREE.Vector3;
  spineCast: boolean;
  muzzlePos: THREE.Vector3 | null;
  muzzleQuat: THREE.Quaternion | null;
  muzzleParent: number;
  baseMats: THREE.Material[];
}

const SKINNED_FRAME_CACHE = new Map<string, SkinnedFrameTemplate>();
const RIM_COLOR_UNIFORMS = TEAM_COLORS.map((c) => uniform(new THREE.Color(c.light)));

function normalizePartForSkin(
  src: THREE.BufferGeometry,
  worldMat: THREE.Matrix4,
  jointIdx: number,
  bakeLinearRgb?: [number, number, number],
  bakeGlowRgb?: [number, number, number],
): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
  }
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const pos = g.getAttribute('position');
  if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.count * 2), 2));
  g.applyMatrix4(worldMat);
  const si = new Uint16Array(pos.count * 4);
  const sw = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    si[i * 4] = jointIdx;
    sw[i * 4] = 1;
  }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  if (bakeLinearRgb) {
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      col[i * 3] = bakeLinearRgb[0];
      col[i * 3 + 1] = bakeLinearRgb[1];
      col[i * 3 + 2] = bakeLinearRgb[2];
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  }
  if (bakeGlowRgb) {
    const glow = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      glow[i * 3] = bakeGlowRgb[0];
      glow[i * 3 + 1] = bakeGlowRgb[1];
      glow[i * 3 + 2] = bakeGlowRgb[2];
    }
    g.setAttribute('aFrameGlow', new THREE.Float32BufferAttribute(glow, 3));
  }
  return g;
}

function getSkinnedFrameTemplate(team: number, rim: boolean, phone = false): SkinnedFrameTemplate | null {
  const key = `${team}:${rim ? 1 : 0}:${phone ? 1 : 0}`;
  const cached = SKINNED_FRAME_CACHE.get(key);
  if (cached) return cached;
  const model = art(team === 0 ? 'frame_union' : 'frame_company', false);
  if (!model) return null;
  const get = (n: string) => model.getObjectByName(n);
  const j = {} as Joints;
  for (const n of ['body', 'hipL', 'hipR', 'armL', 'armR', 'head'] as const) {
    const o = get(n);
    if (!o) return null;
    j[n] = o;
  }
  const extra = (n: 'chest' | 'kneeL' | 'kneeR' | 'elbowL' | 'elbowR', parent: THREE.Object3D) => {
    const o = get(n);
    if (o) return o;
    const g = new THREE.Group();
    g.name = n;
    parent.add(g);
    return g;
  };
  j.chest = extra('chest', j.body);
  j.kneeL = extra('kneeL', j.hipL);
  j.kneeR = extra('kneeR', j.hipR);
  j.elbowL = extra('elbowL', j.armL);
  j.elbowR = extra('elbowR', j.armR);
  const spineLight = get('spineLight') as THREE.Mesh | undefined;
  if (!spineLight) return null;

  model.updateMatrixWorld(true);
  const jointObjs: THREE.Object3D[] = JOINTS.map((n) => j[n]);
  const jointMap = new Map<THREE.Object3D, number>();
  jointObjs.forEach((o, idx) => jointMap.set(o, idx));
  const bones: BoneDef[] = JOINTS.map((name, i) => {
    const o = jointObjs[i];
    let parent = -1;
    let cur = o.parent;
    while (cur) {
      const pi = jointMap.get(cur);
      if (pi !== undefined) {
        parent = pi;
        break;
      }
      cur = cur.parent;
    }
    return { name, parent, pos: o.position.clone(), quat: o.quaternion.clone(), scale: o.scale.clone() };
  });

  // Group all static primitives across all 11 joints by merged material bucket (55/56 draws → ~6/7 draws!).
  const edgeColor = RIM_COLOR_UNIFORMS[team] ?? RIM_COLOR_UNIFORMS[0];
  const makeRimMat = (src: THREE.MeshStandardMaterial, name: 'plate' | 'trim'): THREE.Material => {
    if (!rim) {
      const m = src.clone();
      m.name = name;
      return m;
    }
    const mat = toNodeMaterial<THREE.MeshStandardNodeMaterial>(src);
    mat.name = name;
    const edge = dot(normalView, positionViewDirection).clamp(0, 1).oneMinus().pow(3);
    mat.emissiveNode = materialEmissive.add(edgeColor.rgb.mul(edge).mul(0.47));
    mat.envMapIntensity = 1.13;
    return mat;
  };

  let plateSrc: THREE.MeshStandardMaterial | null = null;
  let trimSrc: THREE.MeshStandardMaterial | null = null;
  let hazardSrc: THREE.MeshStandardMaterial | null = null;
  const plateGeos: THREE.BufferGeometry[] = [];
  const trimGeos: THREE.BufferGeometry[] = [];
  const hazardGeos: THREE.BufferGeometry[] = [];
  const bodyGeos: THREE.BufferGeometry[] = [];
  const glowGeos: THREE.BufferGeometry[] = [];
  const decalBuckets = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();

  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m === spineLight || Array.isArray(m.material)) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    let cur: THREE.Object3D | null = m;
    let jointIdx = 0;
    while (cur) {
      const ji = jointMap.get(cur);
      if (ji !== undefined) {
        jointIdx = ji;
        break;
      }
      cur = cur.parent;
    }
    const name = mat.name;
    const noGlow: [number, number, number] | undefined = phone ? [0, 0, 0] : undefined;
    if (name === 'plate') {
      if (phone) {
        bodyGeos.push(normalizePartForSkin(m.geometry, m.matrixWorld, jointIdx, [mat.color.r, mat.color.g, mat.color.b], noGlow));
      } else {
        if (!plateSrc) plateSrc = mat;
        plateGeos.push(normalizePartForSkin(m.geometry, m.matrixWorld, jointIdx));
      }
    } else if (name === 'trim') {
      if (phone) {
        bodyGeos.push(normalizePartForSkin(m.geometry, m.matrixWorld, jointIdx, [mat.color.r, mat.color.g, mat.color.b], noGlow));
      } else {
        if (!trimSrc) trimSrc = mat;
        trimGeos.push(normalizePartForSkin(m.geometry, m.matrixWorld, jointIdx));
      }
    } else if (name === 'hazard') {
      if (phone) {
        bodyGeos.push(normalizePartForSkin(m.geometry, m.matrixWorld, jointIdx, [mat.color.r, mat.color.g, mat.color.b], noGlow));
      } else {
        if (!hazardSrc) hazardSrc = mat;
        hazardGeos.push(normalizePartForSkin(m.geometry, m.matrixWorld, jointIdx));
      }
    } else if (name === 'metal' || name === 'dark' || name === 'rubber') {
      bodyGeos.push(normalizePartForSkin(m.geometry, m.matrixWorld, jointIdx, [mat.color.r, mat.color.g, mat.color.b], noGlow));
    } else if (name === 'light' || name === 'visor' || name === 'worklight') {
      const ei = (mat.emissiveIntensity || 1) * 1.35;
      const glowRgb: [number, number, number] = [mat.emissive.r * ei, mat.emissive.g * ei, mat.emissive.b * ei];
      if (phone) {
        bodyGeos.push(normalizePartForSkin(m.geometry, m.matrixWorld, jointIdx, [0, 0, 0], glowRgb));
      } else {
        glowGeos.push(normalizePartForSkin(m.geometry, m.matrixWorld, jointIdx, glowRgb));
      }
    } else if (!phone) {
      let bk = decalBuckets.get(mat.uuid);
      if (!bk) decalBuckets.set(mat.uuid, (bk = { mat, geos: [] }));
      bk.geos.push(normalizePartForSkin(m.geometry, m.matrixWorld, jointIdx));
    }
  });

  const parts: SkinnedPartDef[] = [];
  const baseMats: THREE.Material[] = [];
  const finalizeGeo = (geos: THREE.BufferGeometry[]) => {
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) return null;
    merged.boundingBox = new THREE.Box3(new THREE.Vector3(-1.4, -0.3, -1.4), new THREE.Vector3(1.4, 2.5, 1.4));
    merged.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.05, 0), 2.3);
    return merged;
  };
  if (plateSrc && plateGeos.length) {
    const geo = finalizeGeo(plateGeos);
    const mat = makeRimMat(plateSrc, 'plate');
    if (geo) {
      parts.push({ geometry: geo, material: mat, castShadow: true, cloneKind: 'plate' });
      baseMats.push(mat);
    }
  }
  if (trimSrc && trimGeos.length) {
    const geo = finalizeGeo(trimGeos);
    const mat = makeRimMat(trimSrc, 'trim');
    if (geo) {
      parts.push({ geometry: geo, material: mat, castShadow: false, cloneKind: 'trim' });
      baseMats.push(mat);
    }
  }
  if (bodyGeos.length) {
    const geo = finalizeGeo(bodyGeos);
    // On phone, plate + trim + hazard + body + visor/lights are merged into ONE SkinnedMesh with baked vertex
    // colours (`color`) and baked emissive glow (`aFrameGlow`); clone per bot so hit flashes, team accent, and
    // railgun thermal highlights stay independent via `materialEmissive`.
    const mat = phone
      ? new THREE.MeshStandardNodeMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.46, metalness: 0.48 })
      : new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.46, metalness: 0.48 });
    if (phone) {
      (mat as THREE.MeshStandardNodeMaterial).emissiveNode = materialEmissive.add(attribute('aFrameGlow', 'vec3'));
    }
    mat.name = 'frame_body';
    if (geo) {
      parts.push({ geometry: geo, material: mat, castShadow: true, ...(phone ? { cloneKind: 'plate' as const } : {}) });
      baseMats.push(mat);
    }
  }
  if (hazardSrc && hazardGeos.length) {
    const geo = finalizeGeo(hazardGeos);
    if (geo) parts.push({ geometry: geo, material: hazardSrc, castShadow: false });
  }
  if (glowGeos.length) {
    const geo = finalizeGeo(glowGeos);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true });
    mat.name = 'frame_glow';
    if (geo) {
      parts.push({ geometry: geo, material: mat, castShadow: false });
      baseMats.push(mat);
    }
  }
  for (const bk of decalBuckets.values()) {
    const geo = finalizeGeo(bk.geos);
    if (geo) parts.push({ geometry: geo, material: bk.mat, castShadow: false });
  }

  const muzzleObj = get('muzzleR');
  let muzzleParent = JOINTS.indexOf('elbowR');
  if (muzzleObj?.parent) {
    const pi = jointMap.get(muzzleObj.parent);
    if (pi !== undefined) muzzleParent = pi;
  }

  const tpl: SkinnedFrameTemplate = {
    bones,
    parts,
    spineGeo: spineLight.geometry,
    spineMat: spineLight.material as THREE.Material,
    spinePos: spineLight.position.clone(),
    spineQuat: spineLight.quaternion.clone(),
    spineScale: spineLight.scale.clone(),
    spineCast: false,
    muzzlePos: muzzleObj ? muzzleObj.position.clone() : null,
    muzzleQuat: muzzleObj ? muzzleObj.quaternion.clone() : null,
    muzzleParent,
    baseMats,
  };
  SKINNED_FRAME_CACHE.set(key, tpl);
  return tpl;
}

function frameFromArt(team: number, rim: boolean, phone = false): FrameModel | null {
  const tpl = getSkinnedFrameTemplate(team, rim, phone);
  if (!tpl) return null;

  const root = new THREE.Group();
  const modelRoot = new THREE.Group();
  modelRoot.name = team === 0 ? 'frame_union_skinned' : 'frame_company_skinned';
  root.add(modelRoot);

  const bones: THREE.Bone[] = tpl.bones.map((bd) => {
    const b = new THREE.Bone();
    b.name = bd.name;
    b.position.copy(bd.pos);
    b.quaternion.copy(bd.quat);
    b.scale.copy(bd.scale);
    return b;
  });
  tpl.bones.forEach((bd, i) => {
    if (bd.parent >= 0) bones[bd.parent].add(bones[i]);
    else modelRoot.add(bones[i]);
  });

  const j = {} as Joints;
  tpl.bones.forEach((bd, i) => {
    j[bd.name] = bones[i];
  });

  modelRoot.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const bindIdentity = new THREE.Matrix4();
  const mats: FrameModel['mats'] = [];

  for (const pd of tpl.parts) {
    let mat = pd.material;
    if (pd.cloneKind) {
      mat = pd.material.clone();
      mat.name = pd.cloneKind;
      mats.push(mat as THREE.MeshStandardMaterial | THREE.MeshStandardNodeMaterial);
    }
    const sm = new THREE.SkinnedMesh(pd.geometry, mat);
    sm.castShadow = pd.castShadow;
    sm.receiveShadow = true;
    sm.userData.sharedGeo = true;
    sm.bind(skeleton, bindIdentity);
    modelRoot.add(sm);
  }

  const spineMat = tpl.spineMat.clone();
  const spineLight = new THREE.Mesh(tpl.spineGeo, spineMat);
  spineLight.name = 'spineLight';
  spineLight.position.copy(tpl.spinePos);
  spineLight.quaternion.copy(tpl.spineQuat);
  spineLight.scale.copy(tpl.spineScale);
  spineLight.castShadow = tpl.spineCast;
  j.chest.add(spineLight);

  let muzzle: THREE.Object3D | undefined;
  if (tpl.muzzlePos) {
    muzzle = new THREE.Object3D();
    muzzle.name = 'muzzleR';
    muzzle.position.copy(tpl.muzzlePos);
    if (tpl.muzzleQuat) muzzle.quaternion.copy(tpl.muzzleQuat);
    bones[tpl.muzzleParent].add(muzzle);
  }

  const blade = bladeGroup();
  j.elbowR.add(blade);
  const { mesh: shield, uniforms: shieldU } = shieldBubble();
  root.add(shield);

  return finishFrame(root, j, { shield, shieldU, spineLight, blade, muzzle, mats });
}

// Cached geometries & materials shared across every frame's Arc Blade & Overshield (eliminates +64/+16 geo leak on rematch).
let bladeCache: {
  hiltGeo: THREE.BoxGeometry;
  guardGeo: THREE.BoxGeometry;
  coreGeo: THREE.ConeGeometry;
  sheathGeo: THREE.ConeGeometry;
  coreMat: THREE.MeshBasicMaterial;
  sheathMat: THREE.MeshBasicMaterial;
} | null = null;
let shieldGeoCache: THREE.SphereGeometry | null = null;

/** The sculpted Arc Blade along the right forearm (built along -y; the arm swings forward to aim). */
function bladeGroup(): THREE.Group {
  if (!bladeCache) {
    const coreGeo = new THREE.ConeGeometry(0.042, 0.78, 4);
    coreGeo.scale(0.38, 1, 1.35);
    coreGeo.rotateX(Math.PI);
    const sheathGeo = new THREE.ConeGeometry(0.072, 0.84, 4);
    sheathGeo.scale(0.45, 1, 1.45);
    sheathGeo.rotateX(Math.PI);
    bladeCache = {
      hiltGeo: B(0.055, 0.14, 0.085),
      guardGeo: new THREE.BoxGeometry(0.04, 0.06, 0.16),
      coreGeo,
      sheathGeo,
      coreMat: new THREE.MeshBasicMaterial({ color: 0xe6fbff }),
      sheathMat: new THREE.MeshBasicMaterial({ color: 0x45dcff, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false }),
    };
  }
  const blade = new THREE.Group();
  // Emitter hilt & angled knuckle guard.
  const hilt = part(bladeCache.hiltGeo, darkMetal, -0.05, -0.66 + ELBOW, -0.05, blade);
  hilt.userData.sharedGeo = true;
  const guard = new THREE.Mesh(bladeCache.guardGeo, midMetal);
  guard.position.set(-0.05, -0.73 + ELBOW, -0.09);
  guard.rotation.x = 0.25;
  guard.userData.sharedGeo = true;
  blade.add(guard);
  // Tapered plasma core + glowing outer energy edge.
  const core = new THREE.Mesh(bladeCache.coreGeo, bladeCache.coreMat);
  core.position.set(-0.05, -1.12 + ELBOW, -0.075);
  core.userData.sharedGeo = true;
  blade.add(core);
  const sheath = new THREE.Mesh(bladeCache.sheathGeo, bladeCache.sheathMat);
  sheath.position.set(-0.05, -1.13 + ELBOW, -0.075);
  sheath.userData.sharedGeo = true;
  blade.add(sheath);
  blade.visible = false;
  return blade;
}

/** Overshield: Fresnel energy-lattice protective dome from Fresnel VFX (`shieldDome.ts`). */
function shieldBubble(): { mesh: THREE.Mesh; uniforms: ShieldUniforms } {
  const { material, uniforms } = createShieldMaterial(0x9b68ff);
  if (!shieldGeoCache) shieldGeoCache = new THREE.SphereGeometry(1.12, 24, 16);
  const mesh = new THREE.Mesh(shieldGeoCache, material);
  mesh.userData.sharedGeo = true;
  mesh.position.y = 1.0;
  mesh.scale.set(0.72, 1.02, 0.72);
  mesh.visible = false;
  return { mesh, uniforms };
}

function boxFrame(team: number): FrameModel {
  const tc = TEAM_COLORS[team];
  const plate = std(tc.plate, 0.5, 0.35);
  const trim = std(tc.trim, 0.55, 0.4);
  const visor = std(0x111111, 0.3, 0.2, tc.visor);
  const spineGlow = std(0x111111, 0.3, 0.2, tc.light);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const pivot = (parent: THREE.Object3D, x: number, y: number, z = 0) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };

  // Legs: hip pivots at 0.88 m, knees 0.47 below.
  const mkLeg = (x: number) => {
    const hip = pivot(body, x, 0.88);
    part(B(0.26, 0.48, 0.3), darkMetal, 0, -0.24, 0, hip); // thigh
    const knee = pivot(hip, 0, -KNEE);
    part(B(0.3, 0.44, 0.34), plate, 0, -0.62 + KNEE, 0.02, knee); // shin plate
    part(B(0.1, 0.36, 0.1), midMetal, 0, -0.5 + KNEE, 0.2, knee); // piston
    part(B(0.34, 0.12, 0.46), trim, 0, -0.82 + KNEE, -0.05, knee); // boot
    return [hip, knee];
  };
  const [hipL, kneeL] = mkLeg(-0.2);
  const [hipR, kneeR] = mkLeg(0.2);

  part(B(0.6, 0.22, 0.4), darkMetal, 0, 0.95, 0, body); // pelvis
  // Everything above the waist: frame-space heights minus WAIST.
  const chest = pivot(body, 0, WAIST);
  const W0 = -WAIST;
  part(B(0.82, 0.58, 0.52), plate, 0, 1.32 + W0, 0, chest); // torso
  part(B(0.6, 0.18, 0.06), hazardMat, 0, 1.12 + W0, -0.27, chest); // hazard band on the chest
  part(B(0.5, 0.2, 0.08), trim, 0, 1.42 + W0, -0.27, chest); // chest plate
  const shoulderL = part(B(0.34, 0.24, 0.5), trim, -0.55, 1.55 + W0, 0, chest);
  const shoulderR = part(B(0.34, 0.24, 0.5), trim, 0.55, 1.55 + W0, 0, chest);
  shoulderL.rotation.z = 0.15;
  shoulderR.rotation.z = -0.15;

  // Uplink spine on the back (the backstab weak point, later).
  part(B(0.12, 0.62, 0.1), midMetal, 0, 1.45 + W0, 0.3, chest);
  part(B(0.04, 0.4, 0.04), darkMetal, 0, 1.92 + W0, 0.3, chest);
  const spineLight = part(B(0.08, 0.08, 0.08), spineGlow, 0, 2.13 + W0, 0.3, chest);

  // Head: a sensor block with a visor slit.
  const head = pivot(chest, 0, 1.64 + W0);
  part(B(0.36, 0.28, 0.38), darkMetal, 0, 0.06, 0, head);
  part(B(0.3, 0.07, 0.04), visor, 0, 0.08, -0.2, head);
  part(B(0.06, 0.12, 0.06), plate, 0.15, 0.24, 0.05, head); // sensor stub

  const mkArm = (x: number, gun: boolean) => {
    const sh = pivot(chest, x, 1.5 + W0);
    part(B(0.2, 0.5, 0.22), darkMetal, 0, -0.22, 0, sh);
    const el = pivot(sh, 0, -ELBOW);
    part(B(0.24, 0.3, 0.26), plate, 0, -0.5 + ELBOW, -0.05, el);
    if (gun) {
      // Built along the arm (-y); the arm swings forward to aim.
      part(B(0.14, 0.75, 0.16), midMetal, -0.05, -0.72 + ELBOW, 0.1, el);
      part(B(0.06, 0.3, 0.06), darkMetal, -0.05, -1.2 + ELBOW, 0.08, el);
    }
    return [sh, el];
  };
  const [armL, elbowL] = mkArm(-0.48, false);
  const [armR, elbowR] = mkArm(0.48, true);
  const blade = bladeGroup();
  elbowR.add(blade);
  const { mesh: shield, uniforms: shieldU } = shieldBubble();
  root.add(shield);

  const j: Joints = { body, hipL, hipR, kneeL, kneeR, chest, armL, armR, elbowL, elbowR, head };
  return finishFrame(root, j, { shield, shieldU, spineLight, blade, mats: [plate, trim] });
}

// --------------------------------------------------------------- viewmodels

export interface ViewWeapon {
  group: THREE.Group;
  muzzle: THREE.Object3D;
  sight?: ReturnType<typeof rail>;
  loadLights?: THREE.Mesh[];
  /** Coil Pistol: the coil rings (glow shows the magazine). Arc Blade: the energy edge. */
  glow?: THREE.Mesh[];
  /** GLB art: the same glow as one material (coil rings + sights / blade edge), and its authored strength. */
  glowMat?: THREE.MeshStandardMaterial;
  glowBase?: number;
  /** Rail Rifle: charge lights (one material each). Arc Mortar: the sticky-mode light. */
  chargeMats?: THREE.MeshStandardMaterial[];
  stickyMat?: THREE.MeshStandardMaterial;
}

/** Viewmodel GLB per weapon (W order), its glow material and the stand-in's placement. */
const VM_ART: { file: ArtName; tip?: string; glow?: string; pos?: [number, number, number]; rot?: [number, number, number]; scale?: number }[] = [
  { file: 'vm_pulse_carbine' },
  { file: 'vm_scatter_cannon' },
  { file: 'vm_hydra_launcher' },
  { file: 'vm_coil_pistol', glow: 'glow_teal', pos: [-0.02, -0.03, -0.16], rot: [0.04, 0.16, 0], scale: 0.85 },
  { file: 'vm_arc_blade', tip: 'tip', glow: 'glow_arc', pos: [0, -0.02, -0.08], rot: [0.12, 0.28, -0.35] },
  { file: 'vm_flechette_smg', glow: 'glow_lime' },
  { file: 'vm_rail_rifle', glow: 'glow_violet' },
  { file: 'vm_arc_mortar', glow: 'glow_blue' },
];

export interface ViewGauntlets {
  group: THREE.Group;
  left: THREE.Group;
  right: THREE.Group;
  plateMat: THREE.MeshStandardMaterial;
  trimMat: THREE.MeshStandardMaterial;
  glowMat: THREE.MeshStandardMaterial;
  team: number;
}

/** Procedural armored exo-gauntlets in viewmodel space (no extra GLB downloads). */
export function buildViewGauntlets(team = 0): ViewGauntlets {
  const tc = TEAM_COLORS[team] ?? TEAM_COLORS[0];
  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x262a31, roughness: 0.68, metalness: 0.35 });
  const plateMat = new THREE.MeshStandardMaterial({ color: tc.plate, roughness: 0.42, metalness: 0.6, envMapIntensity: 1.15 });
  const trimMat = new THREE.MeshStandardMaterial({ color: tc.trim, roughness: 0.5, metalness: 0.55 });
  const glowMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: tc.light, emissiveIntensity: 0.65, roughness: 0.35 });

  const makeArm = (side: -1 | 1): THREE.Group => {
    const g = new THREE.Group();
    const bake = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const geo = new THREE.BoxGeometry(w, h, d).toNonIndexed();
      geo.translate(x, y, z);
      return geo;
    };
    const addMerged = (geos: THREE.BufferGeometry[], mat: THREE.Material) => {
      const merged = mergeGeometries(geos, false);
      for (const geo of geos) geo.dispose();
      if (!merged) return;
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = m.receiveShadow = false;
      g.add(m);
    };
    // Forearm sleeve + hand block merged (1 draw per arm).
    addMerged([bake(0.115, 0.105, 0.56, 0, -0.02, 0.25), bake(0.102, 0.088, 0.125, 0, -0.005, -0.045)], sleeveMat);
    // Dorsal armor cuff plate + knuckle armor merged (1 draw per arm).
    addMerged([bake(0.132, 0.048, 0.34, 0, 0.028, 0.21), bake(0.112, 0.036, 0.072, 0, 0.032, -0.065)], plateMat);
    // Outer forearm guard.
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.095, 0.28), trimMat);
    guard.position.set(side * 0.068, 0.002, 0.18);
    guard.castShadow = guard.receiveShadow = false;
    g.add(guard);
    // Subtle faction status strip along the wrist cuff.
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.014, 0.18), glowMat);
    strip.position.set(side * 0.081, 0.025, 0.16);
    strip.castShadow = strip.receiveShadow = false;
    g.add(strip);
    return g;
  };

  const group = new THREE.Group();
  const left = makeArm(-1);
  const right = makeArm(1);
  group.add(left, right);
  return { group, left, right, plateMat, trimMat, glowMat, team };
}

/** Update gauntlet faction colors when switching teams/spectated players. */
export function tintViewGauntlets(vg: ViewGauntlets, team: number): void {
  if (vg.team === team) return;
  const tc = TEAM_COLORS[team] ?? TEAM_COLORS[0];
  vg.team = team;
  vg.plateMat.color.setHex(tc.plate);
  vg.trimMat.color.setHex(tc.trim);
  vg.glowMat.emissive.setHex(tc.light);
}

/** First-person weapon models (in view space: -z forward, right-hand side). */
export function buildViewWeapons(): ViewWeapon[] {
  let boxes: ViewWeapon[] | null = null;
  return VM_ART.map((a, i) => {
    const model = art(a.file, true);
    const muzzle = model?.getObjectByName(a.tip ?? 'muzzle');
    if (!model || !muzzle) return (boxes ??= boxViewWeapons())[i];
    const group = new THREE.Group();
    group.add(model);
    if (a.pos) group.position.set(...a.pos);
    if (a.rot) group.rotation.set(...a.rot);
    if (a.scale) group.scale.setScalar(a.scale);
    model.traverse((o) => (o.castShadow = o.receiveShadow = false));
    const vw: ViewWeapon = { group, muzzle };
    if (i === W.Carbine || i === W.Smg || i === W.Scatter) {
      vw.sight = rail(i);
      group.add(vw.sight);
    }
    model.traverse(o=>{
      if (!(o instanceof THREE.Mesh)) return;
      for(const m of Array.isArray(o.material)?o.material:[o.material]) {
        if(!m.isMeshStandardMaterial || !/^vm_(metal|dark)$/.test(m.name)) continue;
        m.roughness = m.name==='vm_metal'?.38:.62;
        m.metalness = m.name==='vm_metal'?.7:.34;
        m.envMapIntensity=1.24;
      }
    });
    const loads = ['load0', 'load1', 'load2'].map((n) => model.getObjectByName(n) as THREE.Mesh | undefined);
    if (loads.every((l) => l?.isMesh)) vw.loadLights = loads as THREE.Mesh[];
    if (a.glow) {
      vw.glowMat = materialsNamed(model, a.glow)[0];
      // Viewmodel glows fill a big slice of the screen: keep them under the bloom's blow-out point.
      if (vw.glowMat) vw.glowMat.emissiveIntensity *= VM_GLOW;
      vw.glowBase = vw.glowMat?.emissiveIntensity ?? 1;
    }
    const charge = [0, 1, 2, 3].map((n) => materialsNamed(model, `charge${n}`)[0]);
    if (charge.every(Boolean)) vw.chargeMats = charge;
    vw.stickyMat = materialsNamed(model, 'sticky')[0];
    return vw;
  });
}

function boxViewWeapons(): ViewWeapon[] {
  const out: ViewWeapon[] = [];
  const glowCyan = std(0x111111, 0.3, 0.2, 0x37d6ff);
  const glowOrange = std(0x111111, 0.3, 0.2, 0xff8a1f);
  glowCyan.emissiveIntensity = glowOrange.emissiveIntensity = 0.9;
  // No environment map in the viewmodel scene: keep metals mostly diffuse so they don't go black.
  const darkMetal = std(0x45484e, 0.55, 0.25);
  const midMetal = std(0x7a7e85, 0.5, 0.25);

  // Pulse Carbine.
  {
    const g = new THREE.Group();
    part(B(0.09, 0.11, 0.55), darkMetal, 0, 0, -0.1, g);
    part(B(0.07, 0.08, 0.3), midMetal, 0, 0.02, -0.48, g);
    part(B(0.012, 0.025, 0.36), glowCyan, 0.047, 0.03, -0.12, g);
    part(B(0.012, 0.025, 0.36), glowCyan, -0.047, 0.03, -0.12, g);
    part(B(0.06, 0.16, 0.08), darkMetal, 0, -0.12, 0.02, g); // grip
    part(B(0.07, 0.14, 0.1), hazardMat, 0, -0.1, -0.2, g); // magazine
    part(B(0.05, 0.06, 0.12), darkMetal, 0, -0.06, -0.42, g); // EMP tube
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0.02, -0.65);
    g.add(muzzle);
    out.push({ group: g, muzzle });
  }
  // Scatter Cannon.
  {
    const g = new THREE.Group();
    part(B(0.16, 0.14, 0.5), midMetal, 0, 0, -0.12, g);
    part(B(0.07, 0.07, 0.35), darkMetal, -0.04, 0.02, -0.5, g);
    part(B(0.07, 0.07, 0.35), darkMetal, 0.04, 0.02, -0.5, g);
    part(B(0.17, 0.06, 0.22), hazardMat, 0, 0.09, -0.05, g);
    part(B(0.012, 0.03, 0.3), glowOrange, 0.083, -0.02, -0.25, g);
    part(B(0.012, 0.03, 0.3), glowOrange, -0.083, -0.02, -0.25, g);
    part(B(0.07, 0.16, 0.08), darkMetal, 0, -0.13, 0.04, g);
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0.02, -0.7);
    g.add(muzzle);
    out.push({ group: g, muzzle });
  }
  // Hydra Launcher: three tubes, load lights on top.
  {
    const g = new THREE.Group();
    const tube = new THREE.CylinderGeometry(0.045, 0.05, 0.7, 10);
    tube.rotateX(Math.PI / 2);
    for (const [x, y] of [
      [-0.05, 0],
      [0.05, 0],
      [0, 0.085],
    ]) {
      const m = new THREE.Mesh(tube, darkMetal);
      m.position.set(x, y, -0.25);
      g.add(m);
    }
    part(B(0.2, 0.18, 0.3), std(0x6a5a3a, 0.6, 0.4), 0, 0.03, 0.05, g);
    part(B(0.07, 0.16, 0.08), darkMetal, 0, -0.13, 0.08, g);
    const loadLights: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const l = part(B(0.03, 0.02, 0.03), std(0x222222, 0.4, 0.2, 0xff5a1f), -0.05 + i * 0.05, 0.13, 0.05, g);
      loadLights.push(l);
    }
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0.03, -0.62);
    g.add(muzzle);
    out.push({ group: g, muzzle, loadLights });
  }
  // Coil Pistol: a stubby slug thrower with magnetic coil rings round the barrel.
  {
    const g = new THREE.Group();
    part(B(0.07, 0.07, 0.3), darkMetal, 0, 0.01, -0.12, g); // frame
    part(B(0.075, 0.03, 0.26), midMetal, 0, 0.06, -0.12, g); // top rail
    part(B(0.045, 0.045, 0.22), midMetal, 0, 0.035, -0.33, g); // barrel
    part(B(0.06, 0.17, 0.08), darkMetal, 0, -0.1, 0.0, g); // grip
    part(B(0.065, 0.03, 0.08), hazardMat, 0, -0.025, 0.0, g);
    const glow: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.009, 6, 12), std(0x111111, 0.3, 0.2, 0x37d6ff));
      ring.position.set(0, 0.035, -0.25 - i * 0.05);
      g.add(ring);
      glow.push(ring);
    }
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0.035, -0.46);
    g.add(muzzle);
    g.position.set(-0.02, -0.03, -0.16);
    g.rotation.set(0.04, 0.16, 0);
    g.scale.setScalar(0.85);
    out.push({ group: g, muzzle, glow });
  }
  // Arc Blade: a hilt and a long glowing edge, held point-forward.
  {
    const g = new THREE.Group();
    part(B(0.05, 0.16, 0.06), darkMetal, 0, -0.08, 0.04, g); // grip
    part(B(0.12, 0.035, 0.08), midMetal, 0, 0.01, 0.0, g); // guard
    part(B(0.03, 0.03, 0.08), hazardMat, 0, 0.01, 0.06, g);
    const edgeMat = std(0x111111, 0.3, 0.2, 0x7fe8ff);
    edgeMat.emissiveIntensity = 1;
    const edge = part(B(0.012, 0.04, 0.44), edgeMat, 0, 0.025, -0.24, g);
    part(B(0.018, 0.02, 0.4), midMetal, 0, 0.0, -0.21, g); // spine of the blade
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0.03, -0.46);
    g.add(muzzle);
    g.position.set(0.0, -0.02, -0.08);
    g.rotation.set(0.12, 0.28, -0.35);
    out.push({ group: g, muzzle, glow: [edge] });
  }
  // Flechette SMG: compact, a lime dart window.
  {
    const g = new THREE.Group();
    part(B(0.08, 0.1, 0.42), darkMetal, 0, 0, -0.12, g);
    part(B(0.04, 0.04, 0.16), midMetal, 0, 0.02, -0.4, g);
    part(B(0.012, 0.03, 0.2), std(0x111111, 0.3, 0.2, 0x9dff3a), 0.042, 0.02, -0.12, g);
    part(B(0.06, 0.2, 0.07), hazardMat, 0, -0.14, -0.14, g); // long magazine
    part(B(0.06, 0.15, 0.08), darkMetal, 0, -0.11, 0.04, g);
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0.02, -0.5);
    g.add(muzzle);
    out.push({ group: g, muzzle });
  }
  // Rail Rifle: long twin rails, a scope, four charge lights.
  {
    const g = new THREE.Group();
    part(B(0.08, 0.1, 0.6), darkMetal, 0, 0, -0.1, g);
    const rail = std(0x111111, 0.3, 0.2, 0xb070ff);
    part(B(0.015, 0.025, 0.55), rail, 0.03, 0.01, -0.62, g);
    part(B(0.015, 0.025, 0.55), rail, -0.03, 0.01, -0.62, g);
    part(B(0.05, 0.05, 0.2), midMetal, 0, 0.09, -0.08, g); // scope
    part(B(0.06, 0.16, 0.08), darkMetal, 0, -0.12, 0.08, g);
    const chargeMats: THREE.MeshStandardMaterial[] = [];
    for (let i = 0; i < 4; i++) {
      const m = std(0x222222, 0.4, 0.2, 0xb070ff);
      chargeMats.push(m);
      part(B(0.02, 0.015, 0.03), m, 0, 0.055, -0.22 - i * 0.05, g);
    }
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0.01, -0.88);
    g.add(muzzle);
    out.push({ group: g, muzzle, chargeMats });
  }
  // Arc Mortar: a fat drum and a short wide barrel.
  {
    const g = new THREE.Group();
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.18, 12), midMetal);
    drum.rotation.z = Math.PI / 2;
    drum.position.set(0, -0.02, -0.08);
    g.add(drum);
    const barrel = new THREE.CylinderGeometry(0.06, 0.07, 0.4, 10);
    barrel.rotateX(Math.PI / 2);
    const b = new THREE.Mesh(barrel, darkMetal);
    b.position.set(0, 0.03, -0.35);
    g.add(b);
    part(B(0.07, 0.16, 0.08), darkMetal, 0, -0.14, 0.06, g);
    const stickyMat = std(0x222222, 0.4, 0.2, 0x3aa0ff);
    part(B(0.03, 0.02, 0.03), stickyMat, 0, 0.1, -0.1, g);
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0.03, -0.56);
    g.add(muzzle);
    out.push({ group: g, muzzle, stickyMat });
  }
  return out;
}

// ------------------------------------------------------------- throwables

const NADE_ART: ArtName[] = ['grenade_shard', 'grenade_overload', 'grenade_haze'];
const NADE_COLOR = [0xff7a2a, 0xe8f0ff, 0x9aa6b0];

/**
 * A grenade (T.Shard / Overload / Haze) or Tripmine (T.Mine) at world scale,
 * with its blinking `light` mesh (null on the stand-in if none). The Tripmine's
 * local +Y is the surface normal; its `laser` node is the beam origin.
 */
export function buildThrowable(kind: number): { root: THREE.Object3D; light: THREE.MeshStandardMaterial | null } {
  const model = art(kind === 3 ? 'tripmine' : NADE_ART[kind], true);
  if (model) {
    const light = materialsNamed(model, 'light')[0] ?? null;
    model.getObjectByName('pin')?.removeFromParent();
    return { root: model, light };
  }
  const g = new THREE.Group();
  const light = std(0x222222, 0.4, 0.2, kind === 3 ? 0xff3030 : 0xff5a1f);
  if (kind === 3) {
    part(B(0.16, 0.05, 0.1), std(0x3a3d42, 0.6, 0.3), 0, 0.025, 0, g);
    part(B(0.03, 0.02, 0.03), light, 0, 0.06, 0, g);
  } else {
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 8), std(NADE_COLOR[kind], 0.6, 0.3)));
    part(B(0.03, 0.03, 0.03), light, 0, 0.07, 0, g);
  }
  return { root: g, light };
}

// ------------------------------------------------------------------ pickups

const PICKUP_MERGE_CACHE = new Map<string, { geo: THREE.BufferGeometry; mat: THREE.Material }[]>();

function mergePickupModel(key: string, model: THREE.Object3D, glowHex?: number): THREE.Group {
  let parts = PICKUP_MERGE_CACHE.get(key);
  if (!parts) {
    model.updateMatrixWorld(true);
    const opaqueGeos: THREE.BufferGeometry[] = [];
    const glowGeos: THREE.BufferGeometry[] = [];
    const texBuckets = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();
    const normalize = (src: THREE.BufferGeometry, wm: THREE.Matrix4, rgb?: [number, number, number]) => {
      const g = src.index ? src.toNonIndexed() : src.clone();
      for (const name of Object.keys(g.attributes)) {
        if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
      }
      if (!g.getAttribute('normal')) g.computeVertexNormals();
      const pos = g.getAttribute('position');
      if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.count * 2), 2));
      g.applyMatrix4(wm);
      if (rgb) {
        const col = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++) {
          col[i * 3] = rgb[0];
          col[i * 3 + 1] = rgb[1];
          col[i * 3 + 2] = rgb[2];
        }
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      }
      return g;
    };
    const glowCol = new THREE.Color(glowHex ?? 0xffffff);
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || Array.isArray(m.material)) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      const hasEmissive = mat.emissiveIntensity > 0.01 && mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.01;
      if (mat.name === 'glow' && !mat.map) {
        const ei = Math.max(1, mat.emissiveIntensity || 1) * 1.1;
        glowGeos.push(normalize(m.geometry, m.matrixWorld, [glowCol.r * ei, glowCol.g * ei, glowCol.b * ei]));
      } else if (!mat.map && !mat.transparent && !hasEmissive) {
        opaqueGeos.push(normalize(m.geometry, m.matrixWorld, [mat.color.r, mat.color.g, mat.color.b]));
      } else if (!mat.map && !mat.transparent && hasEmissive) {
        const ei = mat.emissiveIntensity;
        glowGeos.push(normalize(m.geometry, m.matrixWorld, [mat.emissive.r * ei, mat.emissive.g * ei, mat.emissive.b * ei]));
      } else {
        let bk = texBuckets.get(mat.uuid);
        if (!bk) texBuckets.set(mat.uuid, (bk = { mat, geos: [] }));
        bk.geos.push(normalize(m.geometry, m.matrixWorld));
      }
    });
    parts = [];
    if (opaqueGeos.length) {
      const geo = mergeGeometries(opaqueGeos, false);
      for (const g of opaqueGeos) g.dispose();
      if (geo) parts.push({ geo, mat: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.48, metalness: 0.42 }) });
    }
    if (glowGeos.length) {
      const geo = mergeGeometries(glowGeos, false);
      for (const g of glowGeos) g.dispose();
      if (geo) parts.push({ geo, mat: new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }) });
    }
    for (const bk of texBuckets.values()) {
      const geo = mergeGeometries(bk.geos, false);
      for (const g of bk.geos) g.dispose();
      if (geo) parts.push({ geo, mat: bk.mat });
    }
    PICKUP_MERGE_CACHE.set(key, parts);
  }
  const g = new THREE.Group();
  for (const p of parts) {
    const m = new THREE.Mesh(p.geo, p.mat);
    m.castShadow = false;
    m.receiveShadow = false;
    m.userData.sharedGeo = true;
    m.userData.sharedMaterial = true;
    g.add(m);
  }
  return g;
}

/** A pickup model, centred on its origin (spun and bobbed by the renderer). */
export function buildPickup(kind: PickupKind): THREE.Group {
  // Throwables have no pickup GLB: the grenade itself, scaled up.
  const nade = ({ shard: 0, overload: 1, haze: 2, mine: 3 } as Partial<Record<PickupKind, number>>)[kind];
  if (nade !== undefined) {
    const g = new THREE.Group();
    const m = buildThrowable(nade).root;
    m.scale.setScalar(nade === 3 ? 2.4 : 3);
    if (nade === 3) m.rotation.x = Math.PI / 2;
    g.add(m);
    return g;
  }
  const model = art(`pickup_${kind}` as ArtName);
  if (model) return mergePickupModel(kind, model, PICKUP_GLOW[kind]);
  return boxPickup(kind);
}

function boxPickup(kind: PickupKind): THREE.Group {
  const g = new THREE.Group();
  switch (kind) {
    case 'health': {
      part(B(0.36, 0.5, 0.36), std(0xe8e8e8, 0.5, 0.2), 0, 0, 0, g);
      part(B(0.38, 0.12, 0.38), std(0x111111, 0.4, 0.2, 0x3dff7a), 0, 0, 0, g);
      part(B(0.12, 0.38, 0.38), std(0x111111, 0.4, 0.2, 0x3dff7a), 0, 0, 0, g);
      break;
    }
    case 'armour':
    case 'plating': {
      const s = kind === 'armour' ? 1 : 0.7;
      part(B(0.7 * s, 0.5 * s, 0.14), std(0x7d8896, 0.45, 0.8), 0, 0, 0, g);
      part(B(0.5 * s, 0.1 * s, 0.16), std(0x111111, 0.4, 0.2, 0x5fb8ff), 0, 0.05, 0, g);
      part(B(0.2 * s, 0.3 * s, 0.16), hazardMat, 0.28 * s, -0.05, 0, g);
      break;
    }
    case 'shield': {
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 0), std(0x220033, 0.3, 0.2, 0xb070ff));
      g.add(core);
      const shell = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.5, 1),
        new THREE.MeshBasicMaterial({ color: 0xc490ff, wireframe: true, transparent: true, opacity: 0.6 }),
      );
      g.add(shell);
      break;
    }
    case 'hydra': {
      const tube = new THREE.CylinderGeometry(0.06, 0.07, 0.9, 10);
      tube.rotateX(Math.PI / 2);
      for (const [x, y] of [
        [-0.07, 0],
        [0.07, 0],
        [0, 0.12],
      ]) {
        const m = new THREE.Mesh(tube, darkMetal);
        m.position.set(x, y, 0);
        g.add(m);
      }
      part(B(0.26, 0.24, 0.36), std(0x6a5a3a, 0.6, 0.4), 0, 0.04, 0.2, g);
      part(B(0.28, 0.05, 0.2), std(0x111111, 0.4, 0.2, 0xff5a1f), 0, 0.18, 0.2, g);
      break;
    }
    case 'rail':
    case 'mortar':
      part(B(0.18, 0.18, 0.9), darkMetal, 0, 0, 0, g);
      part(B(0.2, 0.05, 0.3), std(0x111111, 0.4, 0.2, PICKUP_GLOW[kind]), 0, 0.12, 0, g);
      break;
    case 'ammo': {
      part(B(0.6, 0.34, 0.38), std(0x4b5a2a, 0.7, 0.3), 0, 0, 0, g);
      part(B(0.62, 0.06, 0.4), hazardMat, 0, 0.1, 0, g);
      part(B(0.2, 0.05, 0.05), std(0x111111, 0.4, 0.2, 0xffd84a), 0, 0.0, -0.2, g);
      break;
    }
  }
  return g;
}

/** Scale on viewmodel glow materials (they sit right in front of the camera, so bloom hits them hardest). */
const VM_GLOW = 0.5;

export const PICKUP_GLOW: Record<PickupKind, number> = {
  health: 0x3dff7a,
  armour: 0x5fb8ff,
  plating: 0x5fb8ff,
  shield: 0xb070ff,
  hydra: 0xff7a2a,
  ammo: 0xffd84a,
  rail: 0xb070ff,
  mortar: 0x3aa0ff,
  shard: 0xff8a3a,
  overload: 0xe8f0ff,
  haze: 0x9aa6b0,
  mine: 0xff3030,
};
