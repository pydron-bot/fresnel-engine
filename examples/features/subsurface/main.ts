/**
 * Feature page: General Subsurface Scattering (`src/experimental/subsurface/`).
 * Shows a backlit sculpted 5-finger articulated driver's hand (matching Night Drive `heroSedan.ts` proportions!)
 * beside skin, candle wax, imperial jade, whole milk, ripe orange, and a waxy leaf — all driven by millimeter
 * RGB mean-free-path values (`mfpMm`) with baked per-vertex `aThickness`.
 *
 * Modes: `off` | `wrap` | `lut` (Phone & High default) | `burley` (Ultra screen-space blur over visible targets).
 */
import * as THREE from 'three/webgpu';
import { float, vec4 } from 'three/tsl';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  attachSubsurface,
  bakeVertexThickness,
  createBurleySssPostEffect,
  setConstantThickness,
  type BurleyTarget,
  type SssModeName,
  type SubsurfaceHandle,
} from '../../../src/experimental/subsurface';
import {
  AGX_GRADE_PRESETS,
  backendFromUrl,
  bindViewportResize,
  createAgxGradeUniforms,
  EngineLoop,
  RendererRecovery,
  recoveryStores,
  tierFromUrlOrDevice,
} from '../../../src/index';
import { agxGradeNode, createWorldQuery, GamePipeline, GameSky } from '../../../src/webgpu';
import { STAGE, startLoading } from '../loading';
import { createLab } from '../shell';

const load = startLoading('subsurface', [STAGE.renderer, STAGE.scene, STAGE.shaders, STAGE.warm]);
const params = new URLSearchParams(location.search);
const tier = tierFromUrlOrDevice();
const still = params.has('still');
const initialMode: SssModeName = (params.get('sss') as SssModeName) || (tier === 'ultra' ? 'burley' : 'lut');
const showThick = params.get('thick') === '1';

let loop: EngineLoop | null = null;
const recovery = new RendererRecovery({
  key: 'sss-lab-recovery',
  stores: recoveryStores(),
  stop: () => loop?.stop(),
  keep: () => history.replaceState(null, '', location.href),
  cover: () => cover('Restarting graphics…'),
  restore: () => location.reload(),
  giveUp: () => cover('Graphics stopped twice. Tap to retry.', () => recovery.retry()),
});
function cover(text: string, tap?: () => void): void {
  const b = document.createElement('button');
  b.style.cssText = 'position:fixed;inset:0;z-index:99;border:0;background:#101419;color:#edf2f7;font:600 17px system-ui,sans-serif;padding:24px';
  b.textContent = text;
  if (tap) b.onclick = tap;
  document.body.append(b);
}
const lost = (why: string): void => {
  if (document.getElementById('lab-loader')) load.fail(why);
  else recovery.lost(why);
};

await load.step('renderer');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, innerWidth / innerHeight, 0.06, 80);
const grade = createAgxGradeUniforms({ ...AGX_GRADE_PRESETS.neutral, exposure: 1.05 });
const burley = createBurleySssPostEffect();
const usePostBlur = tier === 'ultra' || params.has('allowBurley');

const pipeline = await GamePipeline.create(scene, camera, {
  tier,
  backend: backendFromUrl(),
  maxPixelRatioByTier: { phone: 1.5, low: 1, medium: 1.25, high: 1.5, ultra: 1.5 },
  bloomStrength: 0.08,
  toneMapNode: (hdr) => {
    const g = agxGradeNode(hdr, grade);
    return vec4(g.rgb.max(float(0)).pow(2.2), g.a);
  },
  world: createWorldQuery({ waterY: -10 }),
  settings: {
    lens: false,
    contactShadows: false,
    horizonHaze: false,
    ssrStrength: 0,
    giMode: 'off',
    aa: tier === 'ultra' ? 'TRAA' : tier === 'phone' ? 'off' : 'SMAA',
  },
  governor: { enabled: false },
  onFatal: lost,
  onLost: lost,
});
if (usePostBlur) pipeline.addPostEffect('burley-sss', burley.effect);
const canvas = pipeline.renderer.domElement;
canvas.style.touchAction = 'none';

await load.step('scene');
const sky = new GameSky(scene, pipeline, {
  hour: 19.6, // moody dusk/twilight so warm backlit subsurface glow reads clearly!
  clouds: false,
  shadowMapSize: tier === 'phone' ? 1024 : 2048,
  shadowHalfSpan: 8,
  envSource: 'atmosphere',
});
sky.sunIntensity = 0.55;
scene.fog = new THREE.FogExp2(0x161b26, 0.045);

// Backlit key light behind specimens (oncoming headlamp feel!) + balanced front sky/key fill so `off` reads crisply!
const keyDir = new THREE.Vector3(-0.32, 0.36, -0.88).normalize();
const keyLight = new THREE.DirectionalLight(0xffe1b8, 3.6);
keyLight.position.copy(keyDir).multiplyScalar(7.5);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(tier === 'phone' ? 1024 : 2048, tier === 'phone' ? 1024 : 2048);
keyLight.shadow.camera.left = -3.2;
keyLight.shadow.camera.right = 3.2;
keyLight.shadow.camera.top = 2.6;
keyLight.shadow.camera.bottom = -1.6;
keyLight.shadow.bias = -0.0004;
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight(0xc2d6ee, 1.85);
fillLight.position.set(2.8, 2.6, 4.8);
scene.add(fillLight);
const skyHemi = new THREE.HemisphereLight(0xa4bcd8, 0x3b3530, 0.95);
scene.add(skyHemi);

// Dark studio floor + plinths
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2),
  new THREE.MeshStandardNodeMaterial({ color: 0x22262e, roughness: 0.72 }),
);
floor.receiveShadow = true;
scene.add(floor);
const plinthMat = new THREE.MeshStandardNodeMaterial({ color: 0x1a1e24, roughness: 0.65 });

const sssHandles: SubsurfaceHandle[] = [];
const burleyTargets: { obj: THREE.Object3D; radius: number; mfpMm: readonly [number, number, number]; offsetY?: number }[] = [];

function addSssMesh(
  geo: THREE.BufferGeometry,
  colorHex: number,
  rough: number,
  mfpMm: readonly [number, number, number],
  opts: { clearcoat?: number; doubleSide?: boolean; constantThick?: number; scaleY?: number; maxDist?: number } = {},
): THREE.Mesh {
  if (opts.constantThick !== undefined) setConstantThickness(geo, opts.constantThick);
  else bakeVertexThickness(geo, { maxDistance: opts.maxDist, rays: 5 });

  const mat = opts.clearcoat
    ? new THREE.MeshPhysicalNodeMaterial({
        color: colorHex,
        roughness: rough,
        clearcoat: opts.clearcoat,
        clearcoatRoughness: 0.16,
        side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      })
    : new THREE.MeshStandardNodeMaterial({
        color: colorHex,
        roughness: rough,
        side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      });
  const handle = attachSubsurface(mat, {
    mfpMm,
    mode: initialMode,
    hasThicknessAttr: true,
    lightDir: keyDir,
    lightColor: 0xffdfad,
  });
  sssHandles.push(handle);
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// ---- Sculpted 5-finger articulated sedan driver's hand gripping leather steering wheel rim ----
const handRig = new THREE.Group();
handRig.name = 'driver-hand-rig';
const wheelRimMat = new THREE.MeshStandardNodeMaterial({ color: 0x202226, roughness: 0.62 });
const cuffMat = new THREE.MeshStandardNodeMaterial({ color: 0xd8dce2, roughness: 0.85 });
const sleeveMat = new THREE.MeshStandardNodeMaterial({ color: 0x1e2430, roughness: 0.88 });
const handMfp: [number, number, number] = [12.0, 4.0, 2.2];
const handGroup = new THREE.Group();
handGroup.position.set(0, 0.88, 0);
const rimArc = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.019, 14, 40), wheelRimMat);
rimArc.position.set(0.17, 0.0, 0.01);
rimArc.rotation.y = 0.0;
rimArc.castShadow = rimArc.receiveShadow = true;
handGroup.add(rimArc);

const skinParts: THREE.Mesh[] = [];
const addHandPart = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, thick?: number): void => {
  const m = addSssMesh(g, 0xd9a080, 0.48, handMfp, { clearcoat: 0.08, constantThick: thick });
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  skinParts.push(m);
  handGroup.add(m);
};
// Scaled up ~2.6x on display plinth so every finger phalanx & backlit web reads crisply!
addHandPart(new RoundedBoxGeometry(0.052, 0.125, 0.095, 3, 0.020), -0.02, -0.015, -0.03, 0, 0, -0.14, 0.72);
addHandPart(new RoundedBoxGeometry(0.035, 0.118, 0.032, 3, 0.012), -0.012, -0.012, 0.020, 0, 0, 0, 0.56);
const fingerYs = [0.038, 0.010, -0.019, -0.046];
const fingerLens = [0.062, 0.068, 0.064, 0.050];
const fingerRads = [0.013, 0.0135, 0.0125, 0.0105];
for (let i = 0; i < 4; i++) {
  const r = fingerRads[i];
  addHandPart(new THREE.CapsuleGeometry(r, fingerLens[i] * 0.54, 6, 12), -0.002, fingerYs[i], 0.032, 0, 0.35, Math.PI / 2, 0.16);
  addHandPart(new THREE.CapsuleGeometry(r * 0.90, fingerLens[i] * 0.46, 6, 12), 0.028, fingerYs[i] - 0.003, 0.022, 0.25, 0, -0.22, 0.10);
}
addHandPart(new THREE.CapsuleGeometry(0.0145, 0.045, 6, 12), 0.018, 0.045, -0.024, 0.28, 0, -0.72, 0.18);
addHandPart(new THREE.CapsuleGeometry(0.0125, 0.030, 6, 12), 0.045, 0.062, -0.002, 0, 0, -1.15, 0.11);
const wrist = addSssMesh(new THREE.CylinderGeometry(0.035, 0.040, 0.10, 18), 0xd9a080, 0.48, handMfp, { clearcoat: 0.08, constantThick: 0.65 });
wrist.position.set(-0.04, -0.105, -0.05);
wrist.rotation.set(0.45, 0, -0.28);
handGroup.add(wrist);
const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.050, 0.045, 18), cuffMat);
cuff.position.set(-0.06, -0.155, -0.075);
cuff.rotation.set(0.45, 0, -0.28);
handGroup.add(cuff);
const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.074, 0.28, 18), sleeveMat);
sleeve.position.set(-0.095, -0.285, -0.145);
sleeve.rotation.set(0.45, 0, -0.28);
handGroup.add(sleeve);

handGroup.scale.setScalar(2.4);
handGroup.position.set(-0.92, 0.72, 0.25);
handGroup.rotation.y = -0.35;
handRig.add(handGroup);
scene.add(handRig);
burleyTargets.push({ obj: handGroup, radius: 0.34, mfpMm: handMfp });

const handPlinth = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.24, 0.72), plinthMat);
handPlinth.position.set(-0.92, 0.12, 0.25);
handPlinth.receiveShadow = true;
scene.add(handPlinth);

// ---- Secondary SSS material gallery: Wax, Jade, Milk, Orange, Leaf ----
const specs: { id: string; x: number; z: number; geo: THREE.BufferGeometry; col: number; rough: number; mfp: [number, number, number]; clear?: number; double?: boolean; constThick?: number }[] = [
  { id: 'wax', x: -0.02, z: 0.15, geo: new THREE.CylinderGeometry(0.15, 0.16, 0.44, 28), col: 0xf4e4c2, rough: 0.36, mfp: [16.0, 10.5, 4.5], clear: 0.20 },
  { id: 'jade', x: 0.62, z: 0.15, geo: new THREE.OctahedronGeometry(0.24, 2), col: 0x3b8f6b, rough: 0.16, mfp: [3.0, 11.0, 6.2], clear: 0.65 },
  { id: 'orange', x: 1.24, z: 0.15, geo: new THREE.SphereGeometry(0.20, 32, 22), col: 0xe87c1e, rough: 0.42, mfp: [9.0, 4.2, 1.0], clear: 0.32 },
  { id: 'milk', x: 0.30, z: -0.62, geo: new THREE.CylinderGeometry(0.15, 0.15, 0.36, 26), col: 0xf7f4eb, rough: 0.08, mfp: [14.0, 12.2, 8.5], clear: 0.72 },
  { id: 'leaf', x: 0.94, z: -0.62, geo: buildCurledLeaf(), col: 0x4b7d31, rough: 0.46, mfp: [4.5, 9.5, 1.8], clear: 0.18, double: true, constThick: 0.12 },
];

function buildCurledLeaf(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(0.36, 0.56, 14, 18);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const t = Math.max(0, (y + 0.28) / 0.56);
    pos.setX(i, x * (0.08 + 0.92 * Math.sin(Math.pow(t, 0.72) * Math.PI)));
    pos.setZ(i, Math.abs(x) * 0.12 - Math.pow(t - 0.45, 2) * 0.15);
  }
  g.computeVertexNormals();
  return g;
}

const movers: THREE.Mesh[] = [];
for (const sp of specs) {
  const p = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.24, 0.54), plinthMat);
  p.position.set(sp.x, 0.12, sp.z);
  p.receiveShadow = true;
  scene.add(p);

  const m = addSssMesh(sp.geo, sp.col, sp.rough, sp.mfp, { clearcoat: sp.clear, doubleSide: sp.double, constantThick: sp.constThick });
  m.position.set(sp.x, 0.50, sp.z);
  scene.add(m);
  movers.push(m);
  burleyTargets.push({ obj: m, radius: 0.28, mfpMm: sp.mfp });
}

let currentMode: SssModeName = initialMode;
let strength = 0.58;
let debugThick = showThick;
let yaw = 0.16;
let pitch = 0.24;
let dist = 4.15;
const target = new THREE.Vector3(0.08, 0.54, -0.02);

function setMode(mode: SssModeName): void {
  currentMode = mode;
  for (const h of sssHandles) {
    h.setMode(mode);
    h.uStrength.value = strength;
    h.setDebugThickness(debugThick);
  }
  burley.enabled = usePostBlur && mode === 'burley';
}
setMode(currentMode);

const lab = createLab('subsurface', [
  {
    kind: 'select',
    id: 'sss',
    label: 'SSS mode',
    value: currentMode,
    options: [
      { value: 'off', label: 'Off (baseline)' },
      { value: 'wrap', label: 'Wrap diffuse' },
      { value: 'lut', label: 'Pre-integrated LUT (Phone / High)' },
      { value: 'burley', label: usePostBlur ? 'Burley screen-space (Ultra)' : 'Burley (Ultra only — falls back to LUT)' },
    ],
    onChange: (v) => setMode(v as SssModeName),
  },
  { kind: 'slider', id: 'strength', label: 'Scatter strength', min: 0, max: 2, step: 0.05, value: strength, onInput: (v) => { strength = v; for (const h of sssHandles) h.uStrength.value = v; } },
  { kind: 'slider', id: 'skinR', label: 'Hand skin R (mm)', min: 0, max: 24, step: 0.5, value: handMfp[0], onInput: (v) => { handMfp[0] = v; for (let i = 0; i < skinParts.length + 1; i++) sssHandles[i]?.setMfpMm(handMfp); } },
  { kind: 'toggle', id: 'thick', label: 'Show baked thickness', value: debugThick, onChange: (v) => { debugThick = v; for (const h of sssHandles) h.setDebugThickness(v); } },
], { tier });

let drag = false;
let lx = 0;
let ly = 0;
canvas.addEventListener('pointerdown', (e) => { drag = true; lx = e.clientX; ly = e.clientY; });
addEventListener('pointermove', (e) => {
  if (!drag) return;
  yaw -= (e.clientX - lx) * 0.006;
  pitch = Math.max(0.05, Math.min(1.2, pitch + (e.clientY - ly) * 0.005));
  lx = e.clientX; ly = e.clientY;
});
addEventListener('pointerup', () => { drag = false; });
canvas.addEventListener('wheel', (e) => { dist = Math.max(1.1, Math.min(10, dist * (1 + Math.sign(e.deltaY) * 0.09))); }, { passive: true });

await load.step('shaders');
await pipeline.prewarm({ includeHidden: true, onProgress: load.prewarmProgress });
await load.step('warm');
pipeline.render(0.016);
lab.setBackend(pipeline.backendName === 'webgpu' ? 'WebGPU' : 'WebGL 2');
lab.apply();
void load.done();

bindViewportResize(canvas, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  pipeline.resize(w, h);
});

const tmpPos = new THREE.Vector3();
const activeBurley: BurleyTarget[] = [];
let t = 0;
let frames = 0;
let smoothedMs = 16.7;

function stepFrame(dt: number): void {
  if (!still) t += dt;
  // Gentle living motion on hand + crystals to confirm TAA, shadows & Burley follow moving geometry!
  handGroup.rotation.y = -0.35 + Math.sin(t * 0.7) * 0.14;
  movers[1].rotation.y = t * 0.35;
  movers[4].rotation.z = Math.sin(t * 0.85) * 0.08;

  const effDist = dist * Math.max(1, 1.55 / Math.max(0.45, camera.aspect));
  camera.position.set(
    target.x + Math.sin(yaw) * Math.cos(pitch) * effDist,
    target.y + Math.sin(pitch) * effDist,
    target.z + Math.cos(yaw) * Math.cos(pitch) * effDist,
  );
  camera.lookAt(target);
  const { left, right, top, bottom } = lab.insets();
  if (left + right < innerWidth * 0.6 && top + bottom < innerHeight * 0.6) {
    camera.setViewOffset(innerWidth, innerHeight, (right - left) * 0.5, (bottom - top) * 0.5, innerWidth, innerHeight);
  } else {
    camera.clearViewOffset();
  }

  activeBurley.length = 0;
  for (const b of burleyTargets) {
    b.obj.getWorldPosition(tmpPos);
    activeBurley.push({ worldCenter: tmpPos.clone(), worldRadius: b.radius, mfpMm: b.mfpMm });
  }
  burley.updateTargets(camera, activeBurley, camera.aspect);

  sky.update(camera.position, dt);
  pipeline.render(dt);
  frames++;
  smoothedMs = smoothedMs * 0.9 + dt * 1000 * 0.1;
  if (frames % 15 === 0) {
    lab.setStats(`${(1000 / Math.max(smoothedMs, 1)).toFixed(0)} fps · ${smoothedMs.toFixed(1)} ms · ${pipeline.stats.draws} draws · SSS: ${currentMode}`);
  }
}

(window as unknown as Record<string, unknown>).sssLab = {
  setMode,
  setDebugThickness: (v: boolean) => { debugThick = v; for (const h of sssHandles) h.setDebugThickness(v); },
  setCamera: (tx: number, ty: number, tz: number, nextYaw: number, nextPitch: number, nextDist: number) => {
    target.set(tx, ty, tz);
    yaw = nextYaw; pitch = nextPitch; dist = nextDist;
  },
  renderOnce: (dt = 0.016) => stepFrame(dt),
  getStats: () => ({
    backend: pipeline.backendName,
    tier,
    mode: currentMode,
    usePostBlur,
    burleyEnabled: burley.enabled,
    burleyTargets: burley.activeTargets,
    draws: pipeline.stats.draws,
    triangles: pipeline.stats.triangles,
    smoothedMs,
  }),
};

loop = new EngineLoop({
  fixedStep: 1 / 60,
  onFixedUpdate: () => {},
  onRender: (dt) => {
    if (!still || frames < 2) stepFrame(dt);
  },
});
loop.start();
