/**
 * Feature page: Very dense scenery — Rocky Gorge driven by native
 * three.js r188 GPU-driven `MeshletDrawingPipeline` (Jobs 263 & 298).
 *
 * URL params:
 *  - `?scene=gorge|forest|rocks` (default: `gorge`)
 *  - `?mode=regular|meshlets|dag|clusters` (default: `meshlets` on WebGPU desktop, `regular` on WebGL 2 / phone)
 *  - `?view=path|ground|overhead|closeup` (gorge starts on the ground)
 *  - `?clusters=1` (shortcut to cluster-color view)
 *  - `?error=1` (`lodThreshold` in pixels, default `1.0`)
 *  - `?occ=0|1` (HZB occlusion culling, default `1`)
 *  - `?tier=phone|high`
 *  - `?backend=webgl`
 */
import * as THREE from 'three/webgpu';
import { cos, float, floor, fract, mix, normalWorld, positionWorld, sin, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { createLab } from '../shell';
import { measuring, meter } from '../compare/measure';
import { STAGE, startLoading } from '../loading';
import { loadRockScans } from './scans';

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
const rawView = (params.get('view') ?? (initialScene === 'gorge' ? 'ground' : 'path')).toLowerCase();
const initialView: CamView =
  rawView === 'ground' || rawView === 'overhead' || rawView === 'closeup' ? rawView : 'path';
const initErr = Number(params.get('error') ?? '1');
let lodError = Number.isFinite(initErr) && initErr > 0 ? initErr : 1.0;
let occEnabled = params.get('occ') !== '0';
const rawRegular = params.get('rawRegular') === '1';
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
renderer.shadowMap.type = THREE.PCFShadowMap;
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
scene.fog = new THREE.FogExp2(0xf2d4b3, 0.0105);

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
  const zenith = new THREE.Color(0x1f5589);
  const horizon = new THREE.Color(0xffdeac);
  const ground = new THREE.Color(0x6e5d4b);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const h = THREE.MathUtils.clamp(pos.getY(i) / 360, -1, 1);
    if (h >= 0) tmp.copy(horizon).lerp(zenith, Math.pow(h, 0.37));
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

// Golden-hour sun raking obliquely across the canyon walls so every strata ledge, crack & block casts crisp shadows.
scene.add(new THREE.HemisphereLight(0x9ac6ff, 0x98897d, 1.18));
const sun = new THREE.DirectionalLight(0xffcb86, 4.85);
sun.position.set(24, 32, 94);
sun.castShadow = true;
sun.shadow.mapSize.set(phone ? 1024 : 2048, phone ? 1024 : 2048);
sun.shadow.camera.near = 8;
sun.shadow.camera.far = 260;
const span = 86;
sun.shadow.camera.left = -span;
sun.shadow.camera.right = span;
sun.shadow.camera.top = span;
sun.shadow.camera.bottom = -span;
sun.shadow.bias = -0.00035;
sun.shadow.normalBias = 0.055;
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
    Math.sin(x * 0.45 + z * 0.14) * 0.16 + Math.cos(z * 0.28 - x * 0.22) * 0.12 + Math.sin(z * 0.08) * 0.35;
  // In the scan scene the terrain backs the open cliff shells, leaving their faces exposed.
  const cliff = currentScene === 'gorge' && scanPack;
  const wallT = cliff
    ? THREE.MathUtils.smoothstep(dx, hw - 3, hw + 5)
    : THREE.MathUtils.smoothstep(dx, hw * 0.58, hw + 28.0);
  // Terraced canyon strata steps along the rise.
  const rawRise = Math.pow(wallT, 1.38) * (cliff ? 8.1 + 1.6 * Math.sin(z * 0.15 + x * 0.17) : 24.5);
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
  for (let i = 0; i < p.count; i++) {
    p.setY(i, gorgeHeightAt(p.getX(i), p.getZ(i)));
  }
  geo.computeVertexNormals();
  // Organic dry desert sand, silt & pebble floor (zero atlas seam rectangles, palette-matched to Namaqualand scans).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const h2 = (p: any) => fract(sin(p.x.mul(127.1).add(p.y.mul(311.7))).mul(43758.5453));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const v2 = (p: any) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const i: any = floor(p);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const f: any = fract(p);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const u: any = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
    return mix(
      mix(h2(i), h2(i.add(vec2(1.0, 0.0))), u.x),
      mix(h2(i.add(vec2(0.0, 1.0))), h2(i.add(vec2(1.0, 1.0))), u.x),
      u.y,
    );
  };
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: false, roughness: 0.94, metalness: 0.0 });
  const wz = positionWorld.xz;
  const nMacro = v2(wz.mul(0.06));
  const nMid = v2(wz.mul(0.32));
  const nFine = v2(wz.mul(1.8));
  const nGrit = v2(wz.mul(7.5));
  const blend = nMacro.mul(0.45).add(nMid.mul(0.32)).add(nFine.mul(0.23));
  const drySand = mix(vec3(0.24, 0.17, 0.11), vec3(0.4, 0.3, 0.21), blend);
  const darkBank = mix(vec3(0.14, 0.1, 0.07), vec3(0.26, 0.19, 0.13), nMid.mul(0.6).add(nFine.mul(0.4)));
  const slopeRock = smoothstep(float(0.95), float(0.7), normalWorld.y);
  const highBank = smoothstep(float(2.0), float(9.0), positionWorld.y);
  const tone = mix(drySand, darkBank, slopeRock.mul(0.75).add(highBank.mul(0.35)).clamp(0, 1));
  mat.colorNode = tone.mul(nGrit.mul(0.22).add(0.89));
  mat.roughnessNode = mix(float(0.96), float(0.86), nFine);
  if (currentScene === 'gorge' && gravel) {
    // Lay the gravel in world metres. Patches of sand break up the repeat.
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 3.55, -p.getZ(i) / 3.55);
    const [color, normal, arm] = gravel;
    const stone = texture(color);
    const cover = smoothstep(float(0.36), float(0.66), blend);
    mat.colorNode = mix(tone.mul(0.62), stone.rgb.mul(vec3(1.22, 1.07, 0.96)), cover.mul(0.68).add(0.21));
    mat.normalMap = normal;
    mat.normalScale.set(0.6, 0.6);
    mat.roughnessNode = texture(arm).g.mul(0.55).add(0.44);
    mat.aoMap = arm;
    mat.aoMapIntensity = 0.68;
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'dense-gorge-terrain';
  fullDetailTris += triCount(geo);
  return mesh;
}

// Smoothstep helper for sharp geological bedding steps.

function stepRamp(t: number, lo: number, hi: number): number {
  const x = THREE.MathUtils.clamp((t - lo) / Math.max(1e-5, hi - lo), 0, 1);
  return x * x * (3 - 2 * x);
}

// Deterministic sharp ridged multifractal noise (breaks folded-cloth smoothness into broken edges!).
function ridged3(x: number, y: number, z: number): number {
  const a = 1 - Math.abs(Math.sin(x * 1.9 + Math.cos(z * 1.7 + y * 1.1)));
  const b = 1 - Math.abs(Math.sin(y * 3.7 - x * 2.9 + Math.sin(z * 3.3)));
  const c = 1 - Math.abs(Math.sin(z * 7.8 + x * 6.9 - y * 7.4));
  const d = 1 - Math.abs(Math.sin(x * 17.3 + y * 14.1 - z * 16.5));
  return a * a * 0.45 + b * b * 0.28 + c * c * 0.17 + d * d * 0.10;
}

// Quantized horizontal sedimentary rock layer offset + crisp undercut shale seams.
function strataLedge(h: number, seed: number, layers = 11): number {
  const s = h * layers + Math.sin(seed * 2.7) * 0.35;
  const idx = Math.floor(s);
  const f = s - idx;
  const ledgeOut = (hash3(idx, seed, 3.1) - 0.35) * 0.18;
  // Steep rock face with sharp recessed horizontal undercut groove between adjacent strata beds.
  const groove = Math.exp(-Math.pow((f - 0.08) / 0.055, 2)) * -0.14;
  const lip = stepRamp(f, 0.12, 0.28) * (1 - stepRamp(f, 0.88, 0.99)) * 0.08;
  return ledgeOut + groove + lip;
}

// Craggy fractured sedimentary sandstone cliff buttress (welded indexed Box -> mesa top, real stepped shelves & V-cracks).
function makeCliffButtress(seg: number, seed: number, microDetail = true): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(2.0, 2.0, 2.0, seg, seg, seg);
  const g = mergeVertices(box, 1e-4);
  box.dispose();
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // Round box corners slightly into a blocky irregular pillar, keeping a FLAT eroded mesa plateau on top!
    const lenXZ = Math.max(1e-4, Math.hypot(x, z));
    const roundXZ = Math.min(1.0, lenXZ / 1.25);
    const sx = x / Math.max(1, Math.max(Math.abs(x), Math.abs(z)));
    const sz = z / Math.max(1, Math.max(Math.abs(x), Math.abs(z)));
    x = THREE.MathUtils.lerp(x, x * (0.86 + 0.14 * (1 - roundXZ)), 0.42);
    z = THREE.MathUtils.lerp(z, z * (0.86 + 0.14 * (1 - roundXZ)), 0.42);
    const rawH = (y + 1) * 0.5;
    const ang = Math.atan2(z, x);
    // Authentic horizontal sandstone bedding planes (subtle stepped ledges, NOT accordion bellows!).
    const warpY = rawH + Math.sin(sx * 1.6 + sz * 1.3 + seed) * 0.04;
    const shelf = strataLedge(warpY, seed, 8) * 0.72 + strataLedge(warpY, seed + 4.3, 19) * 0.24;
    // Vertical columnar jointing / deep fracture fissures cutting cleanly down the face.
    const jA = Math.abs(Math.sin(ang * 3.5 + seed * 1.7 + warpY * 0.55));
    const jB = Math.abs(Math.sin(ang * 7.0 - seed * 0.9 - warpY * 0.35));
    const crack = Math.exp(-Math.pow(jA / 0.11, 2)) * -0.20 + Math.exp(-Math.pow(jB / 0.08, 2)) * -0.10;
    const chip = (ridged3(x * 1.9 + seed, warpY * 2.6, z * 1.9 - seed) - 0.38) * 0.22;
    const micro = microDetail
      ? (Math.abs(Math.sin(x * 32.0 + y * 44.0 - z * 35.0 + seed)) - 0.5) * 0.018
        + (Math.abs(Math.cos(y * 74.0 + x * 52.0 + z * 49.0)) - 0.5) * 0.009
      : 0;
    const topMask = 1 - stepRamp(rawH, 0.88, 1.0);
    const r = Math.max(0.50, 1.0 + (shelf + crack + chip + micro) * (0.28 + 0.72 * topMask));
    const taper = 1.20 - rawH * 0.22;
    const rx = x * 9.8 * taper * r;
    const rz = z * 8.6 * taper * r;
    // Flat eroded mesa plateau with subtle rocky shelves instead of a domed cupcake top!
    const mesaTop = rawH > 0.85 ? (ridged3(x * 2.2 + seed, 1.4, z * 2.2) - 0.4) * 0.65 : 0;
    let ry = y * 11.8 + mesaTop + shelf * 0.45 * topMask;
    if (ry < -10.5) ry = -10.5;
    p.setXYZ(i, rx, ry + 10.0, rz);
  }
  g.computeVertexNormals();
  return g;
}

// High-detail fractured close-up rock block beside the path (welded Box -> true angular strata, cracks & 2–3 cm chips!).
function makeHeroOutcrop(seg: number, seed: number, microDetail = true): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(2.0, 2.0, 2.0, seg, seg, seg);
  const g = mergeVertices(box, 1e-4);
  box.dispose();
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    // Natural broken sandstone block proportions: flat top slab, broad stepped face, sharp diagonal fracture cut.
    const h = (y + 1) * 0.5;
    const diagCut = x * 0.45 + z * 0.55 - y * 0.35;
    if (diagCut > 0.88) {
      const push = (diagCut - 0.88) * 0.65;
      x -= push * 0.45; z -= push * 0.55; y += push * 0.35;
    }
    const tilt = h + x * 0.055 - z * 0.035;
    const strata = strataLedge(tilt, seed, 7) * 0.55 + strataLedge(tilt, seed + 2.9, 17) * 0.22;
    const vCrack = Math.exp(-Math.pow(Math.abs(Math.sin(x * 3.1 + z * 2.2 + seed)) / 0.11, 2)) * -0.19;
    const dCrack = Math.exp(-Math.pow(Math.abs(Math.sin(x * 6.8 - y * 4.5 + z * 5.1)) / 0.09, 2)) * -0.09;
    const chip = (ridged3(x * 2.3 + seed, y * 3.1, z * 2.3) - 0.40) * 0.18;
    // 2–3 cm fractured rock grit on a ~3.2 m face (~0.008–0.013 in unit space = 2.5–4.1 cm!).
    const micro = microDetail
      ? (ridged3(x * 16.0 + seed, y * 22.0, z * 16.0) - 0.45) * 0.042
        + (Math.abs(Math.sin(y * 76.0 + x * 54.0 - z * 48.0)) - 0.5) * 0.012
      : 0;
    const s = Math.max(0.55, 1.0 + strata + vCrack + dCrack + chip + micro);
    const flatTop = h > 0.82 ? (ridged3(x * 3.0, 0.7, z * 3.0) - 0.4) * 0.12 : 0;
    p.setXYZ(i, x * 2.85 * s, (y * 1.85 + flatTop + strata * 0.20) + 1.35, z * 2.05 * s);
  }
  g.computeVertexNormals();
  return g;
}

// Welded smooth river boulder or angular flat-cleaved fallen sandstone block (NO flat triangle confetti!).
function makeBoulderGeometry(detail: number, seed: number, angular: boolean, microDetail = true): THREE.BufferGeometry {
  const raw = new THREE.IcosahedronGeometry(1.0, detail);
  const g = mergeVertices(raw, 1e-4);
  raw.dispose();
  const p = g.attributes.position as THREE.BufferAttribute;
  const planes: [number, number, number, number][] = [];
  if (angular) {
    const pr = mulberry32(Math.round(seed * 571) + 9);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + (pr() - 0.5) * 0.5;
      const ny = (pr() - 0.5) * 0.95;
      const inv = 1 / Math.hypot(Math.cos(a), ny, Math.sin(a));
      planes.push([Math.cos(a) * inv, ny * inv, Math.sin(a) * inv, 0.58 + pr() * 0.22]);
    }
  }
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (angular) {
      for (let k = 0; k < planes.length; k++) {
        const [nx, ny, nz, d] = planes[k];
        const dotP = x * nx + y * ny + z * nz;
        if (dotP > d) {
          const push = (dotP - d) * 0.85;
          x -= nx * push; y -= ny * push; z -= nz * push;
        }
      }
    }
    const n = fbm3(x * 1.8 + seed, y * 2.1 - seed, z * 1.8 + seed * 0.5);
    const strata = angular ? strataLedge((y + 1) * 0.5, seed, 6) * 0.42 : Math.sin(y * 5.0 + seed) * 0.02;
    const crack = angular ? Math.exp(-Math.pow(Math.abs(Math.sin(x * 4.5 + y * 3.1 + z * 3.8 + seed)) / 0.12, 2)) * -0.09 : 0;
    const micro = microDetail
      ? (ridged3(x * 9.0 + seed, y * 9.0, z * 9.0) - 0.45) * (angular ? 0.055 : 0.026)
      : 0;
    const r = Math.max(0.55, 0.95 + n * (angular ? 0.14 : 0.10) + strata + crack + micro);
    const sx = angular ? 1.38 : 1.18;
    const sy = angular ? 0.60 : 0.72;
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
async function loadGravel() {
  const loader = new THREE.TextureLoader();
  return Promise.all(
    ['diff', 'nor_gl', 'arm'].map(async (name) => {
      const map = await loader.loadAsync(`../../assets/dense-scenery/rocks_ground_01/rocks_ground_01_${name}_1k.jpg`);
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.anisotropy = 4;
      if (name === 'diff') map.colorSpace = THREE.SRGBColorSpace;
      return map;
    }),
  );
}
const [gravel, scanPack] = await Promise.all([
  loadGravel().catch((err) => {
    console.warn('Gravel unavailable', err);
    return null;
  }),
  loadRockScans(phone).catch((err) => {
    console.warn('[dense-scenery] Rock scan load failed, using procedural fallback:', err);
    return null;
  }),
]);

let currentScene: SceneKind = initialScene;
let currentView: CamView = initialView;
let activeGroup: THREE.Group | null = null;
let highLayer: THREE.Group | null = null;
let lowLayer: THREE.Group | null = null;
let fullDetailTris = 0;
let regularBudgetTris = 0;
let buildMs = 0;
const ownedGeos: THREE.BufferGeometry[] = [];

function clearSceneGroup(): void {
  if (activeGroup) {
    const terrain = activeGroup.getObjectByName('dense-gorge-terrain') as THREE.Mesh<
      THREE.BufferGeometry,
      THREE.Material
    >;
    terrain.material.dispose();
    for (const group of [activeGroup, highLayer, lowLayer]) {
      if (group) for (const obj of group.children) if (obj instanceof THREE.InstancedMesh) obj.dispose();
    }
    scene.remove(activeGroup);
    activeGroup = null;
  }
  highLayer = null;
  lowLayer = null;
  for (const g of ownedGeos) g.dispose();
  ownedGeos.length = 0;
}

function addInstanced(group: THREE.Group, name: string, geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], castShadow = true, countInto: 'high' | 'low' = 'high', ownsGeo = true): void {
  if (ownsGeo) ownedGeos.push(geo);
  const im = new THREE.InstancedMesh(geo, mat, mats.length);
  im.name = name;
  im.castShadow = castShadow;
  im.receiveShadow = true;
  for (let i = 0; i < mats.length; i++) im.setMatrixAt(i, mats[i]);
  im.instanceMatrix.needsUpdate = true;
  group.add(im);
  const t = triCount(geo) * mats.length;
  if (countInto === 'high') fullDetailTris += t;
  else regularBudgetTris += t;
}

function syncBudgetVisibility(): void {
  if (!activeGroup || !highLayer || !lowLayer) return;
  const useLow = !rawRegular && activeMode === 'regular' && currentScene === 'gorge' && !phone;
  if (useLow) {
    if (highLayer.parent === activeGroup) activeGroup.remove(highLayer);
    if (lowLayer.parent !== activeGroup) activeGroup.add(lowLayer);
  } else {
    if (lowLayer.parent === activeGroup) activeGroup.remove(lowLayer);
    if (highLayer.parent !== activeGroup) activeGroup.add(highLayer);
  }
}

function buildScene(kind: SceneKind): void {
  const t0 = performance.now();
  clearSceneGroup();
  fullDetailTris = 0;
  regularBudgetTris = 0;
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
  } else if (scanPack) {
    // Shared foreground. Phone omits some of the background instances.
    const hi = new THREE.Group();
    hi.name = 'dense-gorge-high';
    const lo = new THREE.Group();
    lo.name = 'dense-gorge-regular-budget';

    const rand = mulberry32(3230);
    const q = new THREE.Quaternion(),
      e = new THREE.Euler(0, 0, 0, 'YXZ'),
      pos = new THREE.Vector3(),
      scl = new THREE.Vector3();
    const mk = (
      x: number,
      y: number,
      z: number,
      rx: number,
      ry: number,
      rz: number,
      sx: number,
      sy: number,
      sz: number,
    ) => {
      const m = new THREE.Matrix4();
      pos.set(x, y, z);
      q.setFromEuler(e.set(rx, ry, rz, 'YXZ'));
      scl.set(sx, sy, sz);
      m.compose(pos, q, scl);
      return m;
    };

    const cliffMats: THREE.Matrix4[] = [];
    const boulderMats: THREE.Matrix4[] = [];
    const faceMats: THREE.Matrix4[] = [];
    // Follow the local tangent of the winding bank. Overlap the sides of each
    // scan and tuck the rear of the shell into the shoulder of the bank.
    const bank = (z: number, side: number) => {
      const edge = (t: number) => gorgeCenterX(t) + side * gorgeHalfWidth(t);
      return { x: edge(z), yaw: (-side * Math.PI) / 2 + Math.atan((edge(z + 2) - edge(z - 2)) / 4) };
    };
    for (const side of [-1, 1]) {
      for (let i = 0; i < 14; i++) {
        const z = (i - 6) * 14 + 18 + (side > 0 ? -23 : 0) + (rand() - 0.5) * 3;
        const { x, yaw } = bank(z, side);
        const scale = 1.01 + rand() * 0.36;
        cliffMats.push(
          mk(
            x + side * (rand() * 1.5 - 0.15),
            -0.5,
            z,
            -0.08,
            yaw + (rand() - 0.5) * 0.56,
            (rand() - 0.5) * 0.12,
            scale,
            scale * (0.69 + rand() * 0.65),
            scale,
          ),
        );
      }
      for (let i = 0; i < 22; i++) {
        const z = -96 + i * 9 + rand() * 4;
        const { x, yaw } = bank(z, side);
        const scale = 0.51 + rand() * 0.62;
        faceMats.push(
          mk(
            x - side * (2.7 + rand() * 0.98),
            0.13,
            z,
            -0.04,
            yaw + (rand() - 0.5) * 0.68,
            (rand() - 0.5) * 0.16,
            scale,
            scale * (0.78 + rand() * 0.34),
            scale,
          ),
        );
      }
    }

    // A tilted shelf crosses the granite at the bend. Turn its strata into
    // the sunlight and hide the cut edges behind the two neighbouring faces.
    cliffMats[6] = mk(gorgeCenterX(18) - 19.0, -1.7, 16.6, -0.12, 1.43, -0.16, 1.39, 1.46, 1.07);
    // Turn the near buttress into the bank and rest its long side on the shelf.
    cliffMats[7] = mk(gorgeCenterX(30) - 16.45, -6.85, 31.2, 0.19, 1.38, 0.23, 1.29, 1.19, 1.08);
    faceMats[12] = mk(gorgeCenterX(18) - 13.4, -0.6, 17.8, 0.12, 1.29, -0.14, 1.71, 1.42, 1.42);
    faceMats[10] = mk(gorgeCenterX(18) - 15.9, -0.27, 7.7, 0.16, 1.14, 0.19, 1.43, 1.89, 1.28);

    // Each scan contains two boulders. Set the pair on the lower contact point
    // so neither can hang in the air when the dry stream bed slopes away.
    function pair(x: number, z: number, angle: number, scale: number, height: number) {
      const dx = Math.cos(angle) * 1.64 * scale,
        dz = -Math.sin(angle) * 1.64 * scale;
      const y = Math.min(gorgeHeightAt(x + dx, z + dz), gorgeHeightAt(x - dx, z - dz));
      boulderMats.push(mk(x, y - 0.175 * scale, z, 0, angle, 0, scale, height, scale));
    }
    const cx = gorgeCenterX(18);
    pair(cx - 7.4, 17.4, -0.92, 1.35, 1.28);
    pair(cx - 5.6, 12.3, 0.8, 0.72, 0.64);
    pair(cx - 7.5, 21.8, -0.38, 0.52, 0.46);
    for (let i = 0; i < 33; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const z = -86 + rand() * 172;
      const x = gorgeCenterX(z) + side * (4.8 + rand() * 4.2);
      const scale = 0.35 + rand() * 0.99;
      pair(x, z, rand() * Math.PI * 2, scale, scale * (0.8 + rand() * 0.44));
    }

    // Preserve the original Phone instance budget. Keep the foreground, then
    // choose evenly spaced shells and stones on the rest of the trail.
    if (phone) {
      for (let i = 27; i >= 0; --i) if ([1, 4, 10, 13].includes(i % 14)) cliffMats.splice(i, 1);
      for (let i = 35; i >= 3; --i) if (i % 4 >= 2) boulderMats.splice(i, 1);
      for (let i = 43; i >= 0; --i) if (i % 2 || [0, 2, 42].includes(i)) faceMats.splice(i, 1);
    }

    addInstanced(hi, 'scan-cliffs-hi', phone ? scanPack.cliff.lowGeo : scanPack.cliff.highGeo, scanPack.cliff.material, cliffMats, true, 'high', false);
    addInstanced(hi, 'scan-boulders-hi', phone ? scanPack.boulders.lowGeo : scanPack.boulders.highGeo, scanPack.boulders.material, boulderMats, true, 'high', false);
    addInstanced(hi, 'scan-faces-hi', phone ? scanPack.face.lowGeo : scanPack.face.highGeo, scanPack.face.material, faceMats, true, 'high', false);

    if (!phone && !rawRegular) {
      addInstanced(lo, 'scan-cliffs-lo', scanPack.cliff.lowGeo, scanPack.cliff.material, cliffMats, true, 'low', false);
      addInstanced(lo, 'scan-boulders-lo', scanPack.boulders.lowGeo, scanPack.boulders.material, boulderMats, true, 'low', false);
      addInstanced(lo, 'scan-faces-lo', scanPack.face.lowGeo, scanPack.face.material, faceMats, true, 'low', false);
    }

    highLayer = hi;
    lowLayer = lo;
    activeGroup = g;
    syncBudgetVisibility();
  } else {
    // Hero Rocky Gorge v2 (~8.3M tris): fractured strata ledges, sharp cracks, fallen angular blocks,
    // close-up hero outcrops with 2–3 cm carved rock detail, and dry-stream gravel pebbles right on the path.
    const hi = new THREE.Group();
    hi.name = 'dense-gorge-high';
    const lo = new THREE.Group();
    lo.name = 'dense-gorge-regular-budget';

    const p = buildGorgePlacements(
      2980,
      phone ? 16 : 56,   // fractured cliff buttresses
      phone ? 40 : 140,  // river-worn boulders
      phone ? 32 : 120,  // angular flat-cleaved fallen blocks
      phone ? 10 : 28,   // gnarled bank roots
      phone ? 140 : 720, // talus scree chips
    );

    // Close-up fractured outcrops placed directly along the path (hero close-up at z=20!).
    const outcropMats: THREE.Matrix4[] = [];
    const gravelMats: THREE.Matrix4[] = [];
    const rand = mulberry32(3110);
    const q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
    for (let i = 0; i < (phone ? 6 : 16); i++) {
      const z = i === 0 ? 19.5 : (-82 + (i / 15) * 164);
      const side = i === 0 ? 1 : (i % 2 === 0 ? -1 : 1);
      const hw = gorgeHalfWidth(z);
      const x = gorgeCenterX(z) + side * (i === 0 ? 3.2 : hw * 0.42 + rand() * 5.0);
      const sc = i === 0 ? 1.15 : (0.72 + rand() * 0.65);
      const m = new THREE.Matrix4();
      pos.set(x, gorgeHeightAt(x, z) - 0.55 * sc, z);
      q.setFromEuler(e.set(0, i === 0 ? -0.65 : rand() * Math.PI * 2, 0));
      scl.set(sc, sc * (0.95 + rand() * 0.3), sc);
      m.compose(pos, q, scl);
      outcropMats.push(m);
    }
    // Dense 3–16 cm rounded & angular gravel pebbles hugging the winding dry stream bed right beside the camera!
    for (let i = 0; i < (phone ? 160 : 1800); i++) {
      const z = -90 + rand() * 180;
      const spread = (rand() - 0.5) * gorgeHalfWidth(z) * 1.15;
      const x = gorgeCenterX(z) + spread;
      const sc = 0.045 + Math.pow(rand(), 1.8) * 0.14;
      const m = new THREE.Matrix4();
      pos.set(x, gorgeHeightAt(x, z) - sc * 0.18, z);
      q.setFromEuler(e.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI));
      scl.set(sc * (1.0 + rand() * 0.45), sc * 0.52, sc * (0.85 + rand() * 0.3));
      m.compose(pos, q, scl);
      gravelMats.push(m);
    }

    // Note: BoxGeometry(seg, seg, seg) has 12 * seg^2 tris; seg 66 = 52,272 tris (welded)!
    const cliffGeo = makeCliffButtress(phone ? 10 : 62, 1.7, true);
    const boulderGeo = makeBoulderGeometry(phone ? 6 : 20, 3.1, false, true);
    const slabGeo = makeBoulderGeometry(phone ? 6 : 20, 5.7, true, true);
    const rootGeo = makeRootClusterGeometry(phone ? 16 : 50, phone ? 6 : 22, 298);
    const screeGeo = makeBoulderGeometry(phone ? 3 : 8, 8.3, true, true);
    const outcropGeo = makeHeroOutcrop(phone ? 8 : 68, 3.11, true);
    const gravelGeo = makeBoulderGeometry(phone ? 2 : 5, 11.7, true, false);

    addInstanced(hi, 'dense-cliffs', cliffGeo, cliffVCMat, p.cliffMats, true, 'high');
    addInstanced(hi, 'dense-boulders', boulderGeo, rockVCMat, p.boulderMats, true, 'high');
    addInstanced(hi, 'dense-slabs', slabGeo, slabVCMat, p.slabMats, true, 'high');
    addInstanced(hi, 'dense-roots', rootGeo, rootVCMat, p.rootMats, true, 'high');
    addInstanced(hi, 'dense-scree', screeGeo, rockMat, p.screeMats, false, 'high');
    addInstanced(hi, 'dense-hero-outcrops', outcropGeo, cliffVCMat, outcropMats, true, 'high');
    addInstanced(hi, 'dense-pebbles', gravelGeo, rockMat, gravelMats, false, 'high');

    // Same-frame-budget regular-pipeline LOD (~230k tris): visibly loses 2–3 cm ledges, cracks & path gravel!
    if (!phone && !rawRegular) {
      const cliffLo = makeCliffButtress(8, 1.7, false);
      const boulderLo = makeBoulderGeometry(3, 3.1, false, false);
      const slabLo = makeBoulderGeometry(3, 5.7, true, false);
      const rootLo = makeRootClusterGeometry(10, 5, 298);
      const screeLo = makeBoulderGeometry(1, 8.3, true, false);
      const outcropLo = makeHeroOutcrop(5, 3.11, false);
      const gravelLo = makeBoulderGeometry(1, 11.7, true, false);
      addInstanced(lo, 'dense-cliffs-lo', cliffLo, cliffVCMat, p.cliffMats, true, 'low');
      addInstanced(lo, 'dense-boulders-lo', boulderLo, rockVCMat, p.boulderMats, true, 'low');
      addInstanced(lo, 'dense-slabs-lo', slabLo, slabVCMat, p.slabMats, true, 'low');
      addInstanced(lo, 'dense-roots-lo', rootLo, rootVCMat, p.rootMats, true, 'low');
      addInstanced(lo, 'dense-scree-lo', screeLo, rockMat, p.screeMats.slice(0, 180), false, 'low');
      addInstanced(lo, 'dense-hero-outcrops-lo', outcropLo, cliffVCMat, outcropMats, true, 'low');
      addInstanced(lo, 'dense-pebbles-lo', gravelLo, rockMat, gravelMats.slice(0, 320), false, 'low');
    }

    highLayer = hi;
    lowLayer = lo;
    activeGroup = g;
    syncBudgetVisibility();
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
  } else if (v === 'closeup' && currentScene === 'gorge' && scanPack) {
    const x = gorgeCenterX(18);
    camera.position.set(x - 2.4, 1.33, 22.3);
    controls.target.set(x - 7.4, 1.55, 17.4);
  } else if (v === 'closeup') {
    const z = 19.5,
      cx = gorgeCenterX(z),
      gy = gorgeHeightAt(cx + 3.2, z);
    camera.position.set(cx - 2.6, gy + 1.85, z + 5.6);
    controls.target.set(cx + 2.9, gy + 1.35, z - 0.1);
  } else if (currentScene === 'gorge' && scanPack) {
    const x = gorgeCenterX(18);
    camera.position.set(x + 2.5, 2.15, 25.5);
    controls.target.set(x - 9, 4.6, 18.0);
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
  syncBudgetVisibility();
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
      { value: 'gorge', label: phone ? 'Rocky gorge (reduced)' : 'Rocky gorge' },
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
      { value: 'ground', label: 'Cliff at sunset' },
      { value: 'closeup', label: 'Boulders' },
      { value: 'overhead', label: 'Overhead' },
    ],
    onChange: (v) => { setView(v as CamView); },
  },
], { tier });
lab.setBackend(isWebGPU ? 'WebGPU' : 'WebGL 2');
if (!params.has('tab')) lab.panel.classList.add('collapsed');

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
  const regLabel = !rawRegular && currentScene === 'gorge' && !phone ? `${fmtM(regularBudgetTris)} budget` : `${fmtM(drawn)} tris`;
  lab.setStats(
    `${activeMode} · ${mi ? `${fmtM(drawn)}/${fmtM(fullDetailTris)} (-${cut.toFixed(0)}%) · ${mi.clusters} cl` : regLabel} · ${frameMs.toFixed(1)} ms (${Math.round(1000 / Math.max(1, frameMs))} fps)`,
  );
}

renderer.render(scene, camera);
await load.done();
if (measuring) {
  meter({
    renderer,
    backend: () => (isWebGPU ? 'WebGPU' : 'WebGL 2'),
    get stats() {
      const mi = currentInfo();
      return {
        draws: renderer.info.render.drawCalls,
        triangles: mi ? mi.triangles : renderer.info.render.triangles,
      };
    },
  })!(tick);
} else {
  renderer.setAnimationLoop(tick);
}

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
        lodError, occEnabled, fullDetailTris, regularBudgetTris, buildMs: Number(buildMs.toFixed(1)),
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
