/**
 * Feature page: Very dense scenery — Rocky Gorge (`8.1M` triangles) driven by native
 * three.js r188 GPU-driven `MeshletDrawingPipeline` (Jobs 263 & 298).
 *
 * URL params:
 *  - `?scene=gorge|forest|rocks` (default: `gorge`)
 *  - `?mode=regular|meshlets|dag|clusters` (default: `meshlets` on WebGPU desktop, `regular` on WebGL 2 / phone)
 *  - `?view=path|ground|overhead|closeup` (default: `path`)
 *  - `?clusters=1` (shortcut to cluster-color view)
 *  - `?error=1` (`lodThreshold` in pixels, default `1.0`)
 *  - `?occ=0|1` (HZB occlusion culling, default `1`)
 *  - `?tier=phone|high`
 *  - `?backend=webgl`
 */
import * as THREE from 'three/webgpu';
import { float, fract, mix, normalWorld, positionWorld, sin, smoothstep, vec3 } from 'three/tsl';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

type SceneKind = 'gorge' | 'forest' | 'rocks';
type DrawMode = 'regular' | 'meshlets' | 'dag' | 'clusters';
type CamView = 'path' | 'ground' | 'overhead' | 'closeup';

const load = startLoading('dense-scenery', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');

const params = new URLSearchParams(location.search);
const tier = tierFromUrlOrDevice();
const phone = tier === 'phone';
const rawScene = (params.get('scene') ?? 'gorge').toLowerCase();
const initialScene: SceneKind = rawScene === 'forest' || rawScene === 'rocks' ? rawScene : 'gorge';
const rawView = (params.get('view') ?? 'path').toLowerCase();
const initialView: CamView =
  rawView === 'ground' || rawView === 'overhead' || rawView === 'closeup' ? rawView : 'path';
const initErr = Number(params.get('error') ?? '1');
let lodError = Number.isFinite(initErr) && initErr > 0 ? initErr : 1.0;
let occEnabled = params.get('occ') !== '0';
const wantTimestamp = params.get('gputime') === '1';

const info = await gpu.createGpuRenderer({
  forceWebGL: backendFromUrl() === 'webgl',
  onFatal: load.fail,
  ...(wantTimestamp ? { rendererParams: { trackTimestamp: true } } : {}),
});
const renderer = info.renderer;
const isWebGPU = Boolean((renderer as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend?.isWebGPUBackend);
const meshletsAllowed = isWebGPU && !phone;

const rawMode = params.get('clusters') === '1'
  ? 'clusters'
  : (params.get('mode') ?? (meshletsAllowed ? 'meshlets' : 'regular')).toLowerCase();
let activeMode: DrawMode =
  rawMode === 'regular' || rawMode === 'meshlets' || rawMode === 'dag' || rawMode === 'clusters'
    ? (rawMode !== 'regular' && !meshletsAllowed ? 'regular' : rawMode)
    : (meshletsAllowed ? 'meshlets' : 'regular');

renderer.setPixelRatio(Math.min(devicePixelRatio || 1, phone ? 1.25 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.24;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const standardPipeline = renderer.drawingPipeline;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let meshletPipeline: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let meshletDagPipeline: any = null;

async function ensureMeshletPipeline(dag: boolean) {
  if (!meshletsAllowed) return null;
  if (dag && meshletDagPipeline) return meshletDagPipeline;
  if (!dag && meshletPipeline) return meshletPipeline;
  const mod = await import('three/examples/jsm/pipelines/MeshletDrawingPipeline.js');
  const p = new mod.MeshletDrawingPipeline({
    lodThreshold: lodError,
    lodTransition: 0.14,
    transitionScreenRadius: 24,
    shadowLodThreshold: 1.5,
    occlusionCulling: occEnabled,
    debug: false,
    dag,
  });
  if (dag) meshletDagPipeline = p;
  else meshletPipeline = p;
  return p;
}

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc9d7e4);
scene.fog = new THREE.FogExp2(0xd2c4b0, 0.0046);

const camera = new THREE.PerspectiveCamera(50, innerWidth / Math.max(1, innerHeight), 0.25, 480);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.maxPolarAngle = Math.PI * 0.56;

// Warm afternoon canyon sky dome.
{
  const skyGeo = new THREE.SphereGeometry(360, 32, 16);
  const pos = skyGeo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const zenith = new THREE.Color(0x416fa6);
  const horizon = new THREE.Color(0xe6cfb2);
  const ground = new THREE.Color(0x6e5d4b);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const h = THREE.MathUtils.clamp(pos.getY(i) / 360, -1, 1);
    if (h >= 0) tmp.copy(horizon).lerp(zenith, Math.pow(h, 0.55));
    else tmp.copy(horizon).lerp(ground, Math.min(1, -h * 3));
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  skyGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicNodeMaterial({ vertexColors: true, side: THREE.BackSide, fog: false }));
  sky.name = 'dense-sky';
  scene.add(sky);
}

// Golden-hour sun slanting down the canyon axis + warm sandstone bounce so walls & floor read richly.
scene.add(new THREE.HemisphereLight(0xd4e8ff, 0xa27e5a, 1.15));
const sun = new THREE.DirectionalLight(0xffe6bd, 3.35);
sun.position.set(34, 78, 92);
sun.castShadow = true;
sun.shadow.mapSize.set(phone ? 1024 : 2048, phone ? 1024 : 2048);
sun.shadow.camera.near = 8;
sun.shadow.camera.far = 260;
const span = 104;
sun.shadow.camera.left = -span;
sun.shadow.camera.right = span;
sun.shadow.camera.top = span;
sun.shadow.camera.bottom = -span;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.045;
scene.add(sun);

// Winding rocky gorge centerline & terrain elevation shared by every asset layer.
function gorgeCenterX(z: number): number {
  return Math.sin(z * 0.042) * 14.5 + Math.cos(z * 0.021 - 0.7) * 5.0;
}

function gorgeHalfWidth(z: number): number {
  return 14.5 + Math.sin(z * 0.055 + 0.9) * 2.8;
}

function gorgeHeightAt(x: number, z: number): number {
  const cx = gorgeCenterX(z);
  const dx = Math.abs(x - cx);
  const hw = gorgeHalfWidth(z);
  // Subtle dry stream bed ripple/braided sandbar floor inside [-hw, +hw].
  const bedRipple =
    Math.sin(x * 0.45 + z * 0.14) * 0.16 +
    Math.cos(z * 0.28 - x * 0.22) * 0.12 +
    Math.sin(z * 0.08) * 0.35;
  const wallT = THREE.MathUtils.smoothstep(dx, hw * 0.58, hw + 28.0);
  // Terraced canyon strata steps along the rise.
  const rawRise = Math.pow(wallT, 1.38) * 24.5;
  const terrace = Math.sin(rawRise * 0.85) * 0.65 * wallT;
  const gully = Math.sin(z * 0.19 + Math.sin(x * 0.11) * 1.4) * 1.8 * wallT;
  const streamTrench = THREE.MathUtils.smoothstep(dx, 0, hw * 0.72) * 0.85;
  return streamTrench + bedRipple * (1 - wallT * 0.5) + rawRise + terrace + gully;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash3(x: number, y: number, z: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function fbm3(x: number, y: number, z: number): number {
  const a = Math.sin(x * 2.1 + Math.cos(z * 1.9 + y * 1.3)) * 0.5;
  const b = Math.cos(y * 4.3 - x * 3.1 + Math.sin(z * 3.7)) * 0.28;
  const c = Math.sin(z * 8.1 + x * 6.4 - y * 7.2) * 0.14;
  return a + b + c;
}

function triCount(g: THREE.BufferGeometry): number {
  return (g.index ? g.index.count : g.attributes.position.count) / 3;
}

// Build winding canyon terrain mesh (dry gravel stream bed + terracotta/slate banks + rim plateau).
function buildGorgeTerrain(): THREE.Mesh {
  const segX = phone ? 68 : 220;
  const segZ = phone ? 96 : 260;
  const geo = new THREE.PlaneGeometry(170, 260, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(p.count * 3);
  const cSand = new THREE.Color(0xc2b093);
  const cPebble = new THREE.Color(0x9a8f7c);
  const cSilt = new THREE.Color(0x6d6150);
  const cRock = new THREE.Color(0x886c53);
  const cSlate = new THREE.Color(0x5d5852);
  const cRim = new THREE.Color(0x6b6c4a);
  const tmp = new THREE.Color();

  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const y = gorgeHeightAt(x, z);
    p.setY(i, y);

    const dx = Math.abs(x - gorgeCenterX(z));
    const hw = gorgeHalfWidth(z);
    const bed = 1 - THREE.MathUtils.smoothstep(dx, hw * 0.35, hw * 0.92);
    const n = 0.5 + 0.5 * fbm3(x * 0.12, y * 0.25, z * 0.12);
    const strataBand = 0.5 + 0.5 * Math.sin(y * 1.45 + Math.sin(z * 0.08) * 1.2);
    tmp.copy(cRock).lerp(cSlate, strataBand * 0.55 + n * 0.2);
    tmp.lerp(cSilt, THREE.MathUtils.smoothstep(dx, hw * 0.65, hw + 5) * (1 - THREE.MathUtils.smoothstep(y, 4, 14)) * 0.65);
    tmp.lerp(bed > 0.01 ? cSand.clone().lerp(cPebble, n * 0.65) : tmp, bed);
    tmp.lerp(cRim, THREE.MathUtils.smoothstep(y, 18.5, 25.0) * 0.55);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.96, metalness: 0.0 });
  const gp = positionWorld;
  const pebble = fract(sin(gp.x.mul(7.3).add(gp.z.mul(11.1))).mul(43758.5)).mul(0.14).add(0.86);
  const streak = sin(gp.x.mul(0.9).add(sin(gp.z.mul(0.12)).mul(2.4))).mul(0.06).add(0.97);
  mat.colorNode = vec3(0.34, 0.28, 0.21).mul(pebble).mul(streak);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'dense-gorge-terrain';
  fullDetailTris += triCount(geo);
  return mesh;
}

// Craggy angular sandstone cliff buttress (uses TSL world-space strata, NO vertexColors so Meshlets drive it 100%).
function makeCliffButtress(detail: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1.0, detail);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // Stretch vertically into a chunky faceted rock pillar with flat stepped benches & sharp vertical joints.
    const rawH = (y + 1) * 0.5;
    const ridge = 1 - Math.abs(Math.sin(x * 2.7 + z * 2.1 + seed));
    const strata = Math.sin(rawH * 19 + x * 1.4 + seed) * 0.08 + Math.cos(rawH * 41 - z * 1.8) * 0.04;
    const fracture = Math.sin(x * 5.2 - z * 4.8 + y * 2.1 + seed * 1.3) * 0.14;
    const block = 0.86 + ridge * 0.24 + fracture + fbm3(x * 2.3 + seed, y * 1.6, z * 2.3 - seed) * 0.22;
    const taper = 1.24 - rawH * 0.34;
    x = x * 11.8 * taper * block;
    z = z * 10.2 * taper * block;
    y = (y * 12.5 + strata * 2.8) + (y > 0.4 ? -Math.pow(y - 0.4, 2) * 3.5 : 0);
    // Flatten underside slightly to seat firmly inside the canyon slope.
    if (y < -10.5) y = -10.5;
    p.setXYZ(i, x, y + 10.0, z);
  }
  g.computeVertexNormals();
  return g;
}

// Sculpted river boulder (rounded & water-worn) or angular fractured slab (NO vertexColors for 100% Meshlet support).
function makeBoulderGeometry(detail: number, seed: number, angular: boolean): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1.0, detail);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = fbm3(x * 1.6 + seed, y * 1.8 - seed, z * 1.6 + seed * 0.5);
    const strata = angular ? Math.sin(y * 8.5 + seed) * 0.08 : Math.sin(y * 3.5 + seed) * 0.03;
    const facet = angular ? -Math.pow(Math.abs(Math.sin(x * 3.1 + y * 2.2 + z * 2.7 + seed)), 2.5) * 0.18 : 0;
    const micro = (hash3(Math.round(x * 16), Math.round(y * 16), Math.round(z * 16)) - 0.5) * 0.025;
    const r = 0.88 + n * (angular ? 0.22 : 0.14) + strata + facet + micro;
    const sx = angular ? 1.32 : 1.18;
    const sy = angular ? 0.66 : 0.74;
    p.setXYZ(i, x * r * sx, y * r * sy, z * r * 1.05);
  }
  g.computeVertexNormals();
  return g;
}

// Organic gnarled roots hugging a rock bank and cascading downward onto the dry stream bed (NO vertexColors).
function makeRootClusterGeometry(segTubular: number, segRadial: number, seed: number): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  const branches: THREE.BufferGeometry[] = [];
  for (let b = 0; b < 5; b++) {
    const sx = (b - 2) * 0.68 + (rand() - 0.5) * 0.3;
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 7; k++) {
      const t = k / 7;
      // Start tucked inside the bank (z=0, y=3.6), curve down steeply over the rock lip, then creep along the ground.
      const yDrop = Math.pow(1 - t, 1.35) * 3.8 + Math.sin(t * 9.0 + b * 2.1 + seed) * 0.22;
      const zOut = t * 4.2 + Math.sin(t * 5.2 + b) * 0.28;
      pts.push(new THREE.Vector3(
        sx * (0.32 + t * 1.75) + Math.sin(t * 6.5 + b * 1.8 + seed) * 0.38,
        yDrop,
        zOut,
      ));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.TubeGeometry(curve, segTubular, 0.24 - b * 0.014, segRadial, false);
    const pos = tube.attributes.position as THREE.BufferAttribute;
    const uvAttr = tube.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const t = THREE.MathUtils.clamp(uvAttr.getX(i), 0, 1);
      const cPt = curve.getPointAt(t);
      const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
      const taper = THREE.MathUtils.lerp(1.45, 0.22, Math.pow(t, 0.72));
      const gnarled = 1 + Math.sin(t * 24 + Math.atan2(vy - cPt.y, vx - cPt.x) * 4) * 0.16;
      pos.setXYZ(
        i,
        cPt.x + (vx - cPt.x) * taper * gnarled,
        cPt.y + (vy - cPt.y) * taper * gnarled,
        cPt.z + (vz - cPt.z) * taper * gnarled,
      );
    }
    tube.computeVertexNormals();
    branches.push(tube);
  }
  const merged = mergeGeometries(branches, false);
  for (const br of branches) br.dispose();
  if (!merged) throw new Error('Failed to merge root cluster');
  return merged;
}

function makeTrunkGeometry(segR: number, segH: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.18, 0.54, 12.0, segR, segH, false);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const h = (y + 6.0) / 12.0;
    const ang = Math.atan2(z, x);
    const bark = Math.sin(ang * 11 + h * 18) * 0.028 + Math.cos(ang * 19 - h * 31) * 0.015;
    const flare = 1 + Math.pow(Math.max(0, 1 - h * 3.8), 2) * 0.48 * (0.8 + 0.25 * Math.cos(ang * 5));
    x = x * flare + Math.cos(ang) * bark + Math.sin(h * Math.PI * 0.9) * 0.45;
    z = z * flare + Math.sin(ang) * bark + Math.cos(h * Math.PI * 1.4) * 0.22 - 0.22;
    p.setXYZ(i, x, y + 6.0, z);
  }
  g.computeVertexNormals();
  return g;
}

function scatterRing(count: number, seed: number, rMin: number, rMax: number, scaleRange: [number, number], yBias: number): THREE.Matrix4[] {
  const rand = mulberry32(seed);
  const mats: THREE.Matrix4[] = [];
  const q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2;
    const r = rMin + Math.sqrt(rand()) * (rMax - rMin);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const sc = scaleRange[0] + rand() * (scaleRange[1] - scaleRange[0]);
    const m = new THREE.Matrix4();
    pos.set(x, gorgeHeightAt(x, z) + yBias, z);
    q.setFromEuler(e.set((rand() - 0.5) * 0.14, rand() * Math.PI * 2, (rand() - 0.5) * 0.14));
    scl.set(sc * (0.88 + rand() * 0.24), sc * (0.82 + rand() * 0.34), sc * (0.88 + rand() * 0.24));
    m.compose(pos, q, scl);
    mats.push(m);
  }
  return mats;
}

// Gorge-aligned placements along both winding canyon walls, stream banks, roots, and scree aprons.
function buildGorgePlacements(seed: number, cliffs: number, boulders: number, slabs: number, roots: number, scree: number) {
  const rand = mulberry32(seed);
  const q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
  const make = (x: number, y: number, z: number, rx: number, ry: number, rz: number, sx: number, sy: number, sz: number) => {
    const m = new THREE.Matrix4();
    pos.set(x, y, z); q.setFromEuler(e.set(rx, ry, rz)); scl.set(sx, sy, sz);
    m.compose(pos, q, scl); return m;
  };

  const cliffMats: THREE.Matrix4[] = [];
  for (let i = 0; i < cliffs; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = -112 + (i / Math.max(1, cliffs - 1)) * 224 + (rand() - 0.5) * 4;
    const hw = gorgeHalfWidth(z);
    const x = gorgeCenterX(z) + side * (hw + 9.5 + rand() * 11.5);
    const sc = 0.92 + rand() * 0.62;
    cliffMats.push(make(x, gorgeHeightAt(x, z) - 12.6, z, (rand() - 0.5) * 0.08, rand() * Math.PI * 2, (rand() - 0.5) * 0.1, sc, sc * (0.95 + rand() * 0.5), sc));
  }

  const boulderMats: THREE.Matrix4[] = [];
  for (let i = 0; i < boulders; i++) {
    const side = rand() < 0.5 ? -1 : 1;
    const z = -108 + rand() * 216;
    const hw = gorgeHalfWidth(z);
    // Cluster rounded water-worn boulders tightly along the dry stream bed margins & gravel bars.
    const d = (0.34 + rand() * 0.68) * hw;
    const x = gorgeCenterX(z) + side * d;
    const sc = 0.55 + Math.pow(rand(), 1.6) * 2.1;
    boulderMats.push(make(x, gorgeHeightAt(x, z) - sc * 0.28, z, (rand() - 0.5) * 0.4, rand() * Math.PI * 2, (rand() - 0.5) * 0.4, sc, sc * (0.72 + rand() * 0.35), sc));
  }

  const slabMats: THREE.Matrix4[] = [];
  for (let i = 0; i < slabs; i++) {
    const side = rand() < 0.5 ? -1 : 1;
    const z = -106 + rand() * 212;
    const hw = gorgeHalfWidth(z);
    const x = gorgeCenterX(z) + side * (hw * 0.72 + rand() * 9.5);
    const sc = 0.85 + Math.pow(rand(), 1.4) * 2.4;
    slabMats.push(make(x, gorgeHeightAt(x, z) - sc * 0.35, z, (rand() - 0.5) * 0.55, rand() * Math.PI * 2, side * (0.15 + rand() * 0.28), sc * 1.15, sc * 0.7, sc));
  }

  const rootMats: THREE.Matrix4[] = [];
  for (let i = 0; i < roots; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = -98 + (i / Math.max(1, roots - 1)) * 196 + (rand() - 0.5) * 4;
    const hw = gorgeHalfWidth(z);
    const x = gorgeCenterX(z) + side * (hw * 0.96 + 1.2 + rand() * 1.8);
    const y = gorgeHeightAt(x, z) - 0.85;
    // Face roots inward down the rock bank onto the dry stream floor.
    const yaw = side > 0 ? -Math.PI * 0.5 + (rand() - 0.5) * 0.45 : Math.PI * 0.5 + (rand() - 0.5) * 0.45;
    const sc = 0.85 + rand() * 0.52;
    rootMats.push(make(x, y, z, 0, yaw, (rand() - 0.5) * 0.08, sc, sc, sc));
  }

  const screeMats: THREE.Matrix4[] = [];
  for (let i = 0; i < scree; i++) {
    const side = rand() < 0.5 ? -1 : 1;
    const z = -108 + rand() * 216;
    const hw = gorgeHalfWidth(z);
    // Scree aprons spilling down cliff chutes onto the edge of the dry stream bed.
    const x = gorgeCenterX(z) + side * (hw * 0.58 + Math.pow(rand(), 0.75) * 11.5);
    const sc = 0.14 + Math.pow(rand(), 2.0) * 0.55;
    screeMats.push(make(x, gorgeHeightAt(x, z) - sc * 0.12, z, rand() * Math.PI, rand() * Math.PI, rand() * Math.PI, sc * 1.2, sc * 0.58, sc));
  }
  return { cliffMats, boulderMats, slabMats, rootMats, screeMats };
}

// Plain MeshStandardNodeMaterials (no vertexColors attribute!) so MeshletDrawingPipeline drives ALL 8M+ tris cleanly.
// TSL world-space strata, lichen & bark tinting keep the canyon rich while preserving full cluster-color debug view!
const cliffVCMat = new THREE.MeshStandardNodeMaterial({ color: 0xa68362, roughness: 0.91, metalness: 0.01 });
const rockVCMat = new THREE.MeshStandardNodeMaterial({ color: 0x8e8679, roughness: 0.88, metalness: 0.02 });
const slabVCMat = new THREE.MeshStandardNodeMaterial({ color: 0x997d63, roughness: 0.92, metalness: 0.01 });
const rootVCMat = new THREE.MeshStandardNodeMaterial({ color: 0x6f553c, roughness: 0.94, metalness: 0.0 });
const barkMat = new THREE.MeshStandardNodeMaterial({ color: 0x5c4636, roughness: 0.92, metalness: 0.0 });
const rockMat = new THREE.MeshStandardNodeMaterial({ color: 0x9c8f7d, roughness: 0.89, metalness: 0.02 });

{
  // Linear-space sandstone strata, river granite & subtle gravel variation (keeps MeshletDrawingPipeline 100% active!).
  const wP = positionWorld;
  const warp = sin(wP.x.mul(0.11).add(wP.z.mul(0.09))).mul(1.8).add(sin(wP.z.mul(0.27).sub(wP.x.mul(0.19))).mul(0.9));
  const band = sin(wP.y.mul(0.62).add(warp)).mul(0.32).add(sin(wP.y.mul(1.85).sub(warp.mul(0.6))).mul(0.18)).add(0.5);
  const grain = fract(sin(wP.x.mul(12.3).add(wP.z.mul(17.7)).add(wP.y.mul(5.1))).mul(43758.5)).mul(0.05);
  const strataCol = mix(vec3(0.18, 0.13, 0.09), vec3(0.40, 0.29, 0.20), band).add(grain);
  const upMoss = smoothstep(float(0.62), float(0.92), normalWorld.y).mul(smoothstep(float(14.0), float(2.0), wP.y));
  cliffVCMat.colorNode = mix(strataCol, vec3(0.16, 0.19, 0.11), upMoss.mul(0.45));
  slabVCMat.colorNode = mix(vec3(0.20, 0.16, 0.12), vec3(0.38, 0.30, 0.22), band).add(grain);
  rockVCMat.colorNode = mix(vec3(0.18, 0.16, 0.14), vec3(0.34, 0.30, 0.25), smoothstep(float(0.2), float(0.9), normalWorld.y)).add(grain);
  rootVCMat.colorNode = mix(vec3(0.14, 0.09, 0.06), vec3(0.28, 0.20, 0.13), smoothstep(float(0.1), float(0.85), normalWorld.y));
  rockMat.colorNode = mix(vec3(0.22, 0.18, 0.14), vec3(0.36, 0.30, 0.24), smoothstep(float(0.2), float(0.9), normalWorld.y)).add(grain);
}

await load.step('scene');

let currentScene: SceneKind = initialScene;
let currentView: CamView = initialView;
let activeGroup: THREE.Group | null = null;
let fullDetailTris = 0;
let buildMs = 0;
const ownedGeos: THREE.BufferGeometry[] = [];

function clearSceneGroup(): void {
  if (activeGroup) {
    scene.remove(activeGroup);
    activeGroup = null;
  }
  for (const g of ownedGeos) g.dispose();
  ownedGeos.length = 0;
}

function addInstanced(group: THREE.Group, name: string, geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], castShadow = true): void {
  ownedGeos.push(geo);
  const im = new THREE.InstancedMesh(geo, mat, mats.length);
  im.name = name;
  im.castShadow = castShadow;
  im.receiveShadow = true;
  for (let i = 0; i < mats.length; i++) im.setMatrixAt(i, mats[i]);
  im.instanceMatrix.needsUpdate = true;
  group.add(im);
  fullDetailTris += triCount(geo) * mats.length;
}

function buildScene(kind: SceneKind): void {
  const t0 = performance.now();
  clearSceneGroup();
  fullDetailTris = 0;
  currentScene = kind;
  const g = new THREE.Group();
  g.name = `dense-scene-${kind}`;

  const terrain = buildGorgeTerrain();
  ownedGeos.push(terrain.geometry);
  g.add(terrain);

  if (kind === 'rocks') {
    const rockGeo = makeBoulderGeometry(phone ? 6 : 29, 1.3, true);
    addInstanced(g, 'dense-rocks', rockGeo, rockVCMat, scatterRing(phone ? 64 : 380, 4201, 4, 86, [1.2, 3.4], 0.25));
  } else if (kind === 'forest') {
    const trunkGeo = makeTrunkGeometry(phone ? 12 : 48, phone ? 16 : 84);
    const rockGeo = makeBoulderGeometry(phone ? 6 : 26, 2.7, false);
    addInstanced(g, 'dense-trunks', trunkGeo, barkMat, scatterRing(phone ? 90 : 420, 5101, 6, 88, [0.9, 1.55], -0.25));
    addInstanced(g, 'dense-forest-rocks', rockGeo, rockVCMat, scatterRing(phone ? 40 : 180, 5102, 4, 84, [1.0, 2.6], 0.15));
  } else {
    // Hero Rocky Gorge: ~8.1M triangles on desktop (cliffs + boulders + slabs + twisted roots + talus scree + terrain).
    // Note: IcosahedronGeometry(detail) has 20*(detail+1)^2 tris; detail 48 = 48,020 tris!
    const cliffGeo = makeCliffButtress(phone ? 10 : 48, 1.7);
    const boulderGeo = makeBoulderGeometry(phone ? 6 : 22, 3.1, false);
    const slabGeo = makeBoulderGeometry(phone ? 6 : 20, 5.7, true);
    const rootGeo = makeRootClusterGeometry(phone ? 16 : 54, phone ? 6 : 25, 298);
    const screeGeo = makeBoulderGeometry(phone ? 3 : 9, 8.3, true);

    const p = buildGorgePlacements(
      2980,
      phone ? 16 : 64,   // ~3.07M tris
      phone ? 40 : 160,  // ~1.55M tris
      phone ? 32 : 140,  // ~1.12M tris
      phone ? 10 : 32,   // ~1.09M tris
      phone ? 120 : 760, // ~1.37M tris
    );
    addInstanced(g, 'dense-cliffs', cliffGeo, cliffVCMat, p.cliffMats);
    addInstanced(g, 'dense-boulders', boulderGeo, rockVCMat, p.boulderMats);
    addInstanced(g, 'dense-slabs', slabGeo, slabVCMat, p.slabMats);
    addInstanced(g, 'dense-roots', rootGeo, rootVCMat, p.rootMats);
    addInstanced(g, 'dense-scree', screeGeo, rockMat, p.screeMats, false);
  }

  scene.add(g);
  activeGroup = g;
  buildMs = performance.now() - t0;
}

// Slow cinematic Catmull-Rom path gliding down the winding dry stream bed.
const pathPts: THREE.Vector3[] = [];
const lookPts: THREE.Vector3[] = [];
for (let i = 0; i <= 10; i++) {
  const z = 78 - i * 15.6;
  const cx = gorgeCenterX(z);
  pathPts.push(new THREE.Vector3(cx + Math.sin(i * 0.7) * 2.2, gorgeHeightAt(cx, z) + 3.4 + (i % 3) * 0.55, z));
  const lz = z - 18;
  const lcx = gorgeCenterX(lz);
  lookPts.push(new THREE.Vector3(lcx, gorgeHeightAt(lcx, lz) + 2.8, lz));
}
const camPath = new THREE.CatmullRomCurve3(pathPts);
const lookPath = new THREE.CatmullRomCurve3(lookPts);
let pathT = 0.08;
let pathActive = initialView === 'path';
controls.addEventListener('start', () => {
  if (pathActive) {
    pathActive = false;
    currentView = 'ground';
  }
});

function setView(v: CamView): void {
  currentView = v;
  pathActive = v === 'path';
  if (v === 'path') {
    const pos = camPath.getPointAt(pathT);
    const tgt = lookPath.getPointAt(pathT);
    camera.position.copy(pos);
    controls.target.copy(tgt);
  } else if (v === 'overhead') {
    camera.position.set(16, 68, 72);
    controls.target.set(0, 4, -8);
  } else if (v === 'closeup') {
    const z = 24;
    const cx = gorgeCenterX(z);
    camera.position.set(cx - 5.5, gorgeHeightAt(cx, z) + 2.1, z);
    controls.target.set(cx + 8.5, gorgeHeightAt(cx + 8.5, z - 8) + 2.4, z - 8);
  } else {
    const z = 54;
    const cx = gorgeCenterX(z);
    camera.position.set(cx - 1.5, gorgeHeightAt(cx, z) + 3.6, z);
    controls.target.set(gorgeCenterX(z - 26), gorgeHeightAt(gorgeCenterX(z - 26), z - 26) + 3.2, z - 26);
  }
  controls.update();
}

async function applyMode(mode: DrawMode): Promise<void> {
  if (mode !== 'regular' && !meshletsAllowed) mode = 'regular';
  activeMode = mode;
  if (mode === 'regular') {
    renderer.drawingPipeline = standardPipeline;
    return;
  }
  const p = await ensureMeshletPipeline(mode === 'dag');
  if (!p) {
    activeMode = 'regular';
    renderer.drawingPipeline = standardPipeline;
    return;
  }
  p.lodThreshold = lodError;
  p.occlusionCulling = occEnabled;
  p.debug = mode === 'clusters';
  renderer.drawingPipeline = p;
}

buildScene(initialScene);
setView(initialView);
await applyMode(activeMode);

await load.step('shaders');
bindViewportResize(renderer.domElement, (w, h) => {
  camera.aspect = w / Math.max(1, h);
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});
renderer.setSize(innerWidth, innerHeight, false);

const lab = createLab('dense-scenery', [
  {
    kind: 'select', id: 'scene', label: 'Scene', value: initialScene,
    options: [
      { value: 'gorge', label: phone ? 'Rocky gorge (reduced)' : 'Rocky gorge (~8M)' },
      { value: 'forest', label: phone ? 'Forest (reduced)' : 'Forest' },
      { value: 'rocks', label: phone ? 'Rocks (reduced)' : 'Rocks' },
    ],
    onChange: (v) => { buildScene(v as SceneKind); },
  },
  ...(meshletsAllowed ? [
    {
      kind: 'select' as const, id: 'mode', label: 'Pipeline', value: activeMode,
      options: [
        { value: 'meshlets', label: 'Meshlets + HZB' },
        { value: 'dag', label: 'Meshlets (DAG)' },
        { value: 'clusters', label: 'Cluster colors' },
        { value: 'regular', label: 'Regular baseline' },
      ],
      onChange: (v: string) => { void applyMode(v as DrawMode); },
    },
    {
      kind: 'toggle' as const, id: 'clusters', label: 'Cluster view', value: activeMode === 'clusters',
      onChange: (v: boolean) => { void applyMode(v ? 'clusters' : 'meshlets'); },
    },
    {
      kind: 'toggle' as const, id: 'occ', label: 'HZB occlusion', value: occEnabled,
      onChange: (v: boolean) => {
        occEnabled = v;
        if (meshletPipeline) meshletPipeline.occlusionCulling = v;
        if (meshletDagPipeline) meshletDagPipeline.occlusionCulling = v;
      },
    },
    {
      kind: 'slider' as const, id: 'error', label: 'LOD error', min: 0.5, max: 4.0, step: 0.25, value: lodError, unit: 'px',
      onInput: (v: number) => {
        lodError = v;
        if (meshletPipeline) meshletPipeline.lodThreshold = v;
        if (meshletDagPipeline) meshletDagPipeline.lodThreshold = v;
      },
    },
  ] : []),
  {
    kind: 'select', id: 'view', label: 'Camera', value: initialView,
    options: [
      { value: 'path', label: 'Slow canyon path' },
      { value: 'ground', label: 'Gorge overlook' },
      { value: 'closeup', label: 'Roots & boulders' },
      { value: 'overhead', label: 'Overhead' },
    ],
    onChange: (v) => { setView(v as CamView); },
  },
], { tier });
lab.setBackend(isWebGPU ? 'WebGPU' : 'WebGL 2');

let frameMs = 16.7;
let cpuMs = 0;
let lastT = performance.now();
const frameHistory: number[] = [];

function currentInfo() {
  const dp = renderer.drawingPipeline as { isMeshletDrawingPipeline?: boolean; info?: { clusters: number; triangles: number; transitionClusters: number; impostors: number; lodBias: number } };
  if (dp?.isMeshletDrawingPipeline && dp.info) return dp.info;
  return null;
}

const fmtM = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : `${Math.round(n / 1e3)}k`);

function tick(): void {
  const now = performance.now();
  const dt = now - lastT;
  lastT = now;
  frameHistory.push(dt);
  if (frameHistory.length > 60) frameHistory.shift();
  const sorted = [...frameHistory].sort((a, b) => a - b);
  frameMs = sorted[Math.floor(sorted.length / 2)] ?? dt;

  if (pathActive) {
    pathT = (pathT + Math.min(0.05, dt * 0.001) * 0.018) % 0.92;
    camera.position.copy(camPath.getPointAt(pathT));
    controls.target.copy(lookPath.getPointAt(pathT));
  }
  controls.update();

  const c0 = performance.now();
  renderer.render(scene, camera);
  cpuMs = performance.now() - c0;

  const mi = currentInfo();
  const drawn = mi ? mi.triangles : renderer.info.render.triangles;
  const cut = fullDetailTris > 0 && mi ? Math.max(0, (1 - drawn / fullDetailTris) * 100) : 0;
  lab.setStats(
    `${activeMode} · ${mi ? `${fmtM(drawn)}/${fmtM(fullDetailTris)} (-${cut.toFixed(0)}%) · ${mi.clusters} cl` : `${fmtM(drawn)} tris`} · ${frameMs.toFixed(1)} ms (${Math.round(1000 / Math.max(1, frameMs))} fps)`,
  );
}

renderer.render(scene, camera);
await load.done();
renderer.setAnimationLoop(tick);

Object.assign(window, {
  __denseLab: {
    get isWebGPU() { return isWebGPU; },
    get phone() { return phone; },
    get scene() { return currentScene; },
    get mode() { return activeMode; },
    get view() { return currentView; },
    get pathT() { return pathT; },
    setPathT(t: number) { pathT = Math.max(0, Math.min(0.92, t)); pathActive = true; camera.position.copy(camPath.getPointAt(pathT)); controls.target.copy(lookPath.getPointAt(pathT)); controls.update(); },
    async setMode(m: DrawMode) { await applyMode(m); },
    setScene(s: SceneKind) { buildScene(s); },
    setView(v: CamView) { setView(v); },
    resetHist() { frameHistory.length = 0; },
    snapshot() {
      const mi = currentInfo();
      const sorted = [...frameHistory].sort((a, b) => a - b);
      return {
        isWebGPU, phone, scene: currentScene, mode: activeMode, view: currentView,
        lodError, occEnabled, fullDetailTris, buildMs: Number(buildMs.toFixed(1)),
        renderTris: renderer.info.render.triangles,
        renderCalls: renderer.info.render.calls,
        meshletInfo: mi ? { ...mi } : null,
        frameMedMs: Number((sorted[Math.floor(sorted.length / 2)] ?? frameMs).toFixed(2)),
        frameP95Ms: Number((sorted[Math.floor(sorted.length * 0.95)] ?? frameMs).toFixed(2)),
        cpuMs: Number(cpuMs.toFixed(2)),
      };
    },
  },
});
