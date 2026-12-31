/**
 * Feature page: Very dense scenery with native three.js r188 GPU-driven `MeshletDrawingPipeline`
 * (Job 263, follow-up to `feat/dense-lab` Job 59 and `feat/dense-geometry`).
 *
 * URL params:
 *  - `?scene=cliffs|forest|rocks` (default: `cliffs`)
 *  - `?mode=regular|meshlets|dag|clusters` (default: `meshlets` on WebGPU desktop, `regular` on WebGL 2 / phone)
 *  - `?view=ground|overhead|closeup` (default: `ground`)
 *  - `?error=1` (`lodThreshold` in pixels, default `1.0`)
 *  - `?occ=0|1` (HZB occlusion culling, default `1`)
 *  - `?tier=phone|high`
 *  - `?backend=webgl`
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { createLab } from '../shell';
import { measuring, meter } from '../compare/measure';
import { STAGE, startLoading } from '../loading';

type SceneKind = 'cliffs' | 'forest' | 'rocks';
type DrawMode = 'regular' | 'meshlets' | 'dag' | 'clusters';
type CamView = 'ground' | 'overhead' | 'closeup';

const load = startLoading('dense-scenery', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');

const params = new URLSearchParams(location.search);
const tier = tierFromUrlOrDevice();
const phone = tier === 'phone';
const rawScene = (params.get('scene') ?? 'cliffs').toLowerCase();
const initialScene: SceneKind = rawScene === 'forest' || rawScene === 'rocks' ? rawScene : 'cliffs';
const rawView = (params.get('view') ?? 'ground').toLowerCase();
const initialView: CamView = rawView === 'overhead' || rawView === 'closeup' ? rawView : 'ground';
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

const rawMode = (params.get('mode') ?? (meshletsAllowed ? 'meshlets' : 'regular')).toLowerCase();
let activeMode: DrawMode =
  rawMode === 'regular' || rawMode === 'meshlets' || rawMode === 'dag' || rawMode === 'clusters'
    ? (rawMode !== 'regular' && !meshletsAllowed ? 'regular' : rawMode)
    : (meshletsAllowed ? 'meshlets' : 'regular');

renderer.setPixelRatio(Math.min(devicePixelRatio || 1, phone ? 1.25 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

// Keep a reference to the baseline StandardDrawingPipeline.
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
scene.background = new THREE.Color(0xbcd0e4);
scene.fog = new THREE.FogExp2(0xc4d3e2, 0.0042);

const camera = new THREE.PerspectiveCamera(48, innerWidth / Math.max(1, innerHeight), 0.3, 460);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.maxPolarAngle = Math.PI * 0.492;

// Sky gradient dome (drawn with Standard / skipped by meshlets automatically).
{
  const skyGeo = new THREE.SphereGeometry(320, 32, 16);
  const pos = skyGeo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const zenith = new THREE.Color(0x4b7cb8);
  const horizon = new THREE.Color(0xd7e2ec);
  const ground = new THREE.Color(0x7d8078);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const h = THREE.MathUtils.clamp(pos.getY(i) / 320, -1, 1);
    if (h >= 0) tmp.copy(horizon).lerp(zenith, Math.pow(h, 0.55));
    else tmp.copy(horizon).lerp(ground, Math.min(1, -h * 4));
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  skyGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.name = 'dense-sky';
  scene.add(sky);
}

// Golden-hour key sun + cool hemisphere sky fill + soft ground bounce.
const hemi = new THREE.HemisphereLight(0xcfe2ff, 0x6b604e, 0.85);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xfff0d4, 2.85);
sun.position.set(75, 68, 42);
sun.castShadow = true;
sun.shadow.mapSize.set(phone ? 1024 : 2048, phone ? 1024 : 2048);
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 260;
const span = 96;
sun.shadow.camera.left = -span;
sun.shadow.camera.right = span;
sun.shadow.camera.top = span;
sun.shadow.camera.bottom = -span;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.04;
scene.add(sun);

// Rolling rocky valley terrain (height function shared by mesh scatter).
function heightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const roll = Math.sin(x * 0.032) * Math.cos(z * 0.028) * 2.6 + Math.sin(x * 0.08 + 1.1) * Math.sin(z * 0.065) * 0.85;
  const bowl = THREE.MathUtils.smoothstep(r, 42, 130) * 14.0;
  return roll * THREE.MathUtils.smoothstep(r, 4, 28) + bowl;
}

{
  const segs = phone ? 64 : 112;
  const geo = new THREE.PlaneGeometry(340, 340, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(p.count * 3);
  const cGrass = new THREE.Color(0x626b48);
  const cRock = new THREE.Color(0x7c766b);
  const cDirt = new THREE.Color(0x6e6250);
  const tmp = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const y = heightAt(x, z);
    p.setY(i, y);
    const n = 0.5 + 0.5 * Math.sin(x * 0.09 + z * 0.07);
    tmp.copy(cGrass).lerp(cDirt, n * 0.55).lerp(cRock, THREE.MathUtils.smoothstep(y, 3.5, 13));
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.94, metalness: 0.0 });
  const ground = new THREE.Mesh(geo, mat);
  ground.receiveShadow = true;
  ground.name = 'dense-ground';
  scene.add(ground);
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

function triCount(g: THREE.BufferGeometry): number {
  return (g.index ? g.index.count : g.attributes.position.count) / 3;
}

function makeRockGeometry(detail: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1.0, detail);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const strata = Math.sin(y * 7.5 + seed) * 0.08 + Math.cos(x * 5.2 - z * 4.7 + seed * 1.7) * 0.07;
    const ridge = Math.abs(Math.sin(x * 3.1 + y * 2.4 + z * 2.9 + seed * 0.6)) * 0.14;
    const micro = (hash3(Math.round(x * 14), Math.round(y * 14), Math.round(z * 14)) - 0.5) * 0.035;
    const r = 0.86 + strata + ridge + micro;
    p.setXYZ(i, x * r * 1.18, y * r * 0.78, z * r * 1.05);
  }
  g.computeVertexNormals();
  return g;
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

function makeCliffGeometry(segR: number, segH: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(9.0, 14.5, 22.0, segR, segH, false);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const h = (y + 11.0) / 22.0;
    const ang = Math.atan2(z, x);
    const strata = Math.sin(h * 34.0 + Math.sin(ang * 3.0) * 1.6) * 0.72 + Math.cos(h * 71.0 - ang * 2.0) * 0.28;
    const crack = Math.pow(Math.abs(Math.sin(ang * 5.0 + h * 1.2)), 4.0) * -1.4;
    const overhang = Math.sin(h * Math.PI * 0.92) * 1.6;
    const macro = 1.0 + Math.cos(ang * 2.0 + 0.7) * 0.22;
    const rad = Math.hypot(x, z);
    if (rad > 0.01) {
      const s = (rad * macro + strata + crack + overhang) / rad;
      x *= s;
      z *= s;
    }
    if (h > 0.96) y += Math.sin(x * 0.3) * 0.4 + Math.cos(z * 0.25) * 0.4;
    p.setXYZ(i, x, y + 10.5, z);
  }
  g.computeVertexNormals();
  return g;
}

function makeStatueGeometry(tubular: number, radial: number): THREE.BufferGeometry {
  const g = new THREE.TorusKnotGeometry(2.6, 0.72, tubular, radial, 2, 3);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const flute = Math.sin(Math.atan2(y, x) * 18.0 + z * 4.0) * 0.045 + Math.cos(x * 6.0 - y * 6.0) * 0.025;
    const len = Math.max(1e-4, Math.hypot(x, y, z));
    p.setXYZ(i, x + (x / len) * flute, y + 4.8 + (y / len) * flute, z + (z / len) * flute);
  }
  g.computeVertexNormals();
  return g;
}

function scatter(count: number, seed: number, rMin: number, rMax: number, scaleRange: [number, number], yBias: number, fixedHero = false): THREE.Matrix4[] {
  const rand = mulberry32(seed);
  const mats: THREE.Matrix4[] = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  if (fixedHero) {
    const m = new THREE.Matrix4();
    pos.set(0, heightAt(0, 0) + yBias, 0);
    q.setFromEuler(e.set(0, 0.55, 0));
    scl.set(1.18, 1.18, 1.18);
    m.compose(pos, q, scl);
    mats.push(m);
  }
  let attempts = 0;
  while (mats.length < count && attempts < count * 20) {
    attempts++;
    const a = rand() * Math.PI * 2;
    const r = rMin + Math.sqrt(rand()) * (rMax - rMin);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const y = heightAt(x, z) + yBias;
    const sc = scaleRange[0] + rand() * (scaleRange[1] - scaleRange[0]);
    const m = new THREE.Matrix4();
    pos.set(x, y, z);
    e.set((rand() - 0.5) * 0.14, rand() * Math.PI * 2, (rand() - 0.5) * 0.14);
    q.setFromEuler(e);
    scl.set(sc * (0.88 + rand() * 0.24), sc * (0.82 + rand() * 0.34), sc * (0.88 + rand() * 0.24));
    m.compose(pos, q, scl);
    mats.push(m);
  }
  return mats;
}

const rockMat = new THREE.MeshStandardNodeMaterial({ color: 0x807b72, roughness: 0.88, metalness: 0.02 });
const barkMat = new THREE.MeshStandardNodeMaterial({ color: 0x5c4636, roughness: 0.92, metalness: 0.0 });
const cliffMat = new THREE.MeshStandardNodeMaterial({ color: 0x726b60, roughness: 0.9, metalness: 0.02 });
const statueMat = new THREE.MeshStandardNodeMaterial({ color: 0xd9d3c6, roughness: 0.3, metalness: 0.08 });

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

  if (kind === 'rocks') {
    const rockGeo = makeRockGeometry(phone ? 6 : 31, 1.3);
    addInstanced(g, 'dense-rocks', rockGeo, rockMat, scatter(phone ? 64 : 320, 4201, 6, 86, [1.4, 3.8], 0.35));
  } else if (kind === 'forest') {
    const trunkGeo = makeTrunkGeometry(phone ? 12 : 48, phone ? 16 : 84);
    const rockGeo = makeRockGeometry(phone ? 6 : 31, 2.7);
    addInstanced(g, 'dense-trunks', trunkGeo, barkMat, scatter(phone ? 90 : 380, 5101, 6, 90, [0.9, 1.55], -0.25));
    addInstanced(g, 'dense-forest-rocks', rockGeo, rockMat, scatter(phone ? 40 : 160, 5102, 5, 84, [1.0, 2.8], 0.25));
  } else {
    const cliffGeo = makeCliffGeometry(phone ? 32 : 220, phone ? 32 : 270);
    const statueGeo = makeStatueGeometry(phone ? 64 : 512, phone ? 20 : 128);
    const rockGeo = makeRockGeometry(phone ? 6 : 31, 3.9);
    addInstanced(g, 'dense-cliffs', cliffGeo, cliffMat, scatter(phone ? 10 : 18, 6101, 26, 88, [0.95, 1.45], -1.6));
    addInstanced(g, 'dense-statues', statueGeo, statueMat, scatter(phone ? 6 : 12, 6102, 14, 52, [0.95, 1.25], 0.2, true));
    addInstanced(g, 'dense-boulders', rockGeo, rockMat, scatter(phone ? 48 : 220, 6103, 7, 92, [1.1, 3.4], 0.2));
  }
  activeGroup = g;
  scene.add(g);
  buildMs = performance.now() - t0;
}

function setView(v: CamView): void {
  currentView = v;
  if (v === 'overhead') {
    camera.position.set(0, 108, 22);
    controls.target.set(0, 2, 0);
  } else if (v === 'closeup') {
    camera.position.set(8.5, 6.4, 11.2);
    controls.target.set(0, 4.9, 0);
  } else {
    camera.position.set(22, 7.6, 36);
    controls.target.set(-4, 5.2, -6);
  }
  controls.update();
}

async function applyMode(mode: DrawMode): Promise<void> {
  if (!meshletsAllowed) mode = 'regular';
  activeMode = mode;
  if (mode === 'regular') {
    renderer.drawingPipeline = standardPipeline;
    return;
  }
  const dag = mode === 'dag';
  const p = await ensureMeshletPipeline(dag);
  if (!p) {
    renderer.drawingPipeline = standardPipeline;
    activeMode = 'regular';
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
      { value: 'cliffs', label: phone ? 'Cliffs (reduced)' : 'Cliffs (8.2M)' },
      { value: 'forest', label: phone ? 'Forest (reduced)' : 'Forest (6.4M)' },
      { value: 'rocks', label: phone ? 'Rocks (reduced)' : 'Rocks (6.6M)' },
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
      { value: 'ground', label: 'Ground' },
      { value: 'closeup', label: 'Closeup' },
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
    async setMode(m: DrawMode) { await applyMode(m); },
    setScene(s: SceneKind) { buildScene(s); },
    setView(v: CamView) { setView(v); },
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
