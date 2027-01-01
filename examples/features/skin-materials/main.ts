/**
 * Job 399 runnable example (`examples/features/skin-materials/`).
 *
 * Supports:
 *   ?glb=/url/to/model.glb   — load any glTF model (otherwise displays a 4-panel material swatch test rig)
 *   ?kind=worker|animal|robot|forklift|boat
 *   ?mode=base|detail|depth|baked
 *   ?dist=0.6|3.0
 *   ?tier=phone|high
 *   ?backend=webgpu|webgl
 *
 * Exposes `window.__skinLab` for deterministic proof capture & P1000 timing.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { watchGraphics } from '../graphicsStopped';
import {
  applyDeepPropRelief,
  applySkinMicroDetail,
  bakeMicroDetailIntoNormalMap,
  buildPropHeightTexture,
  buildWeightMap,
  createTileSheetTexture,
  createWeightMapTexture,
  estimateObjectMetersPerUv,
  generateSharedTileSheet,
  WEIGHT_CLASSIFIERS,
  type AppliedDeepPropHandle,
  type AppliedSkinDetailHandle,
  type SkinMaterialKind,
} from '../../../src/materials';

const params = new URLSearchParams(location.search);
const glbUrl = params.get('glb');
const kind = (params.get('kind') ?? 'boat') as 'worker' | 'animal' | 'robot' | 'forklift' | 'boat';
const initialMode = (params.get('mode') ?? 'detail') as 'base' | 'detail' | 'depth' | 'baked';
const tier = params.get('tier') === 'phone' ? 'phone' : 'high';
const forceWebGL = params.get('backend') === 'webgl';
const initialDist = Number(params.get('dist') ?? '0.6');
const spotOffsetY = Number(params.get('spotY') ?? '0');

const SLOT_MAP: Record<string, readonly [SkinMaterialKind, SkinMaterialKind, SkinMaterialKind, SkinMaterialKind]> = {
  worker: ['knit', 'canvas', 'leather', 'skin_pores'],
  animal: ['short_fur', 'leather', 'skin_pores', 'cast_iron'],
  robot: ['cast_iron', 'brushed_metal', 'leather', 'brushed_metal'],
  forklift: ['cast_iron', 'brushed_metal', 'leather', 'worn_wood'],
  boat: ['worn_wood', 'cast_iron', 'brushed_metal', 'canvas'],
};

const renderer = new THREE.WebGPURenderer({
  antialias: tier !== 'phone',
  forceWebGL,
  powerPreference: 'high-performance',
});
watchGraphics(renderer);
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier === 'phone' ? 1.5 : 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
await renderer.init();

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x283140);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

// Dramatic low sunlight from the side so relief & shadows read clearly at 0.6 m and 3.0 m
const sunDir = new THREE.Vector3(0.88, 0.24, 0.42).normalize();
const sun = new THREE.DirectionalLight(0xffe6c0, 3.0);
sun.position.copy(sunDir).multiplyScalar(14);
sun.castShadow = true;
sun.shadow.mapSize.set(tier === 'phone' ? 1024 : 2048, tier === 'phone' ? 1024 : 2048);
scene.add(sun);
scene.add(new THREE.HemisphereLight(0xb8cde8, 0x3b3830, 0.65));

const floor = new THREE.Mesh(
  new THREE.CircleGeometry(22, 48),
  new THREE.MeshStandardMaterial({ color: 0x333c4b, roughness: 0.94, metalness: 0.02 }),
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.08, 120);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

const sharedAtlasData = generateSharedTileSheet(256);
const sharedAtlasTex = createTileSheetTexture(sharedAtlasData);

function readTexRgba(tex: THREE.Texture | null, size: number): Uint8Array | null {
  const img = tex?.image as HTMLImageElement | ImageBitmap | HTMLCanvasElement | undefined;
  if (!img) return null;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img as CanvasImageSource, 0, 0, size, size);
  return new Uint8Array(ctx.getImageData(0, 0, size, size).data.buffer);
}

let modelRoot: THREE.Object3D;
if (glbUrl) {
  const gltf = await new GLTFLoader().loadAsync(glbUrl);
  modelRoot = gltf.scene;
} else {
  // Standalone default showcase: 4 curved panels showcasing worn_wood, knit, leather, and brushed_metal
  modelRoot = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: 0xb9946e, roughness: 0.62, metalness: 0.08 });
  const slab = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.0, 0.25), baseMat);
  slab.position.set(0, 0.7, 0);
  modelRoot.add(slab);
}
modelRoot.traverse((o) => {
  if ((o as THREE.Mesh).isMesh) {
    o.castShadow = true;
    o.receiveShadow = true;
  }
});

const box0 = new THREE.Box3().setFromObject(modelRoot);
modelRoot.position.y -= box0.min.y;
modelRoot.updateMatrixWorld(true);
const bounds = new THREE.Box3().setFromObject(modelRoot);
const size = bounds.getSize(new THREE.Vector3());
const center = bounds.getCenter(new THREE.Vector3());
scene.add(modelRoot);

// Extract first mesh texture set to synthesize a 512 RGBA material weight map & rigid-prop height map
let hasSkinned = false;
function findFirstStandardMaterial(root: THREE.Object3D): THREE.MeshStandardMaterial | null {
  let found: THREE.MeshStandardMaterial | null = null;
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) hasSkinned = true;
    const mat = (o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).material as THREE.MeshStandardMaterial) : null;
    if (!found && mat?.isMeshStandardMaterial) found = mat;
  });
  return found;
}
const firstMat = findFirstStandardMaterial(modelRoot);

const slots = SLOT_MAP[kind] ?? SLOT_MAP.boat;
const albBuf = firstMat?.map ? readTexRgba(firstMat.map, 512) : new Uint8Array(512 * 512 * 4).fill(180);
const ormBuf = firstMat?.roughnessMap ? readTexRgba(firstMat.roughnessMap, 512) : null;
const wmData = buildWeightMap({
  size: 512,
  slots,
  albedoRgba: albBuf ?? new Uint8Array(512 * 512 * 4).fill(180),
  albedoWidth: 512,
  albedoHeight: 512,
  ormRgba: ormBuf,
  ormWidth: 512,
  ormHeight: 512,
  classify: WEIGHT_CLASSIFIERS[kind] ?? WEIGHT_CLASSIFIERS.boat,
});
const wmTex = createWeightMapTexture(wmData);
const mPerUv = estimateObjectMetersPerUv(modelRoot);
const propHeightTex = hasSkinned ? null : buildPropHeightTexture(firstMat?.normalMap ?? null, firstMat?.map ?? null, 512, 16);

// Pre-bake 2048 normal/ORM path for phone verification (zero extra shader cost!)
let bakedNormalTex: THREE.DataTexture | null = null;
let bakedOrmTex: THREE.DataTexture | null = null;

function ensureBaked() {
  if (bakedNormalTex) return;
  const bn = firstMat?.normalMap ? readTexRgba(firstMat.normalMap, 1024) : null;
  const bo = firstMat?.roughnessMap ? readTexRgba(firstMat.roughnessMap, 1024) : null;
  const fallbackN = new Uint8Array(1024 * 1024 * 4);
  if (!bn) {
    for (let i = 0; i < 1024 * 1024; i++) {
      fallbackN[i * 4] = 128; fallbackN[i * 4 + 1] = 128; fallbackN[i * 4 + 2] = 255; fallbackN[i * 4 + 3] = 255;
    }
  }
  const baked = bakeMicroDetailIntoNormalMap({
    size: 2048,
    baseNormalRgba: bn ?? fallbackN,
    baseNormalWidth: 1024,
    baseNormalHeight: 1024,
    baseOrmRgba: bo,
    baseOrmWidth: 1024,
    baseOrmHeight: 1024,
    weightMap: wmData,
    tileSheet: sharedAtlasData,
    metersPerUvUnit: mPerUv,
  });
  bakedNormalTex = new THREE.DataTexture(baked.normalRgba, 2048, 2048, THREE.RGBAFormat);
  bakedNormalTex.needsUpdate = true;
  if (baked.ormRgba) {
    bakedOrmTex = new THREE.DataTexture(baked.ormRgba, 2048, 2048, THREE.RGBAFormat);
    bakedOrmTex.needsUpdate = true;
  }
}

let activeDetail: AppliedSkinDetailHandle | null = null;
let activeDeep: AppliedDeepPropHandle | null = null;
let restoredBake: (() => void) | null = null;
let currentMode: 'base' | 'detail' | 'depth' | 'baked' = initialMode;

function clearMode() {
  if (activeDetail) { activeDetail.dispose(); activeDetail = null; }
  if (activeDeep) { activeDeep.dispose(); activeDeep = null; }
  if (restoredBake) { restoredBake(); restoredBake = null; }
}

function setMode(mode: 'base' | 'detail' | 'depth' | 'baked') {
  clearMode();
  currentMode = mode;
  document.querySelectorAll<HTMLButtonElement>('#modeBtns button').forEach((b) => {
    b.classList.toggle('on', b.dataset.mode === mode);
  });
  if (mode === 'detail') {
    activeDetail = applySkinMicroDetail(modelRoot, {
      enabled: true,
      tier,
      slots,
      weightMap: wmTex,
      tileSheet: sharedAtlasTex,
      tileSize: 256,
      metersPerUvUnit: mPerUv,
      fadeStartMeters: 1.5,
      fadeEndMeters: 4.5,
      strengthScale: Number((document.getElementById('strSlider') as HTMLInputElement).value),
    });
  } else if (mode === 'depth' && !hasSkinned && propHeightTex && tier !== 'phone') {
    activeDeep = applyDeepPropRelief(modelRoot, {
      enabled: true,
      tier,
      heightTex: propHeightTex,
      depthScale: kind === 'boat' ? 0.009 : 0.007,
      sunDir,
      microDetail: {
        slots,
        weightMap: wmTex,
        tileSheet: sharedAtlasTex,
        metersPerUvUnit: mPerUv,
        strengthScale: Number((document.getElementById('strSlider') as HTMLInputElement).value),
      },
    });
  } else if (mode === 'baked' && firstMat) {
    ensureBaked();
    const prevN = firstMat.normalMap;
    const prevR = firstMat.roughnessMap;
    firstMat.normalMap = bakedNormalTex;
    if (bakedOrmTex) firstMat.roughnessMap = bakedOrmTex;
    firstMat.needsUpdate = true;
    const target = firstMat;
    restoredBake = () => {
      target.normalMap = prevN;
      target.roughnessMap = prevR;
      target.needsUpdate = true;
    };
  }
  updateStats();
}

function setDistance(distM: number, azDeg = 24) {
  const focus = center.clone().add(new THREE.Vector3(0, spotOffsetY, 0));
  const az = (azDeg * Math.PI) / 180;
  const r = distM + Math.max(size.x, size.z) * (kind === 'boat' ? 0.16 : 0.25);
  camera.position.set(focus.x + Math.sin(az) * r, Math.max(0.25, focus.y + distM * 0.18), focus.z + Math.cos(az) * r);
  controls.target.copy(focus);
  controls.update();
  document.querySelectorAll<HTMLButtonElement>('#distBtns button').forEach((b) => {
    b.classList.toggle('on', Math.abs(Number(b.dataset.dist) - distM) < 0.1);
  });
}

function updateStats() {
  const el = document.getElementById('stats');
  if (!el) return;
  el.textContent = [
    `kind=${kind}  mode=${currentMode}  tier=${tier}`,
    `skinned=${hasSkinned}  m/UV=${mPerUv.toFixed(2)}`,
    `slots=${slots.join(', ')}`,
    `deep=${activeDeep?.applied ?? false}  detail=${activeDetail?.applied ?? false}`,
  ].join('\n');
}

document.querySelectorAll<HTMLButtonElement>('#modeBtns button').forEach((b) => {
  b.addEventListener('click', () => setMode(b.dataset.mode as 'base' | 'detail' | 'depth'));
});
document.querySelectorAll<HTMLButtonElement>('#distBtns button').forEach((b) => {
  b.addEventListener('click', () => setDistance(Number(b.dataset.dist)));
});
document.getElementById('strSlider')?.addEventListener('input', (e) => {
  const v = Number((e.target as HTMLInputElement).value);
  document.getElementById('strLbl')!.textContent = v.toFixed(2);
  if (activeDetail?.strengthUniform) activeDetail.strengthUniform.value = v;
});

setMode(initialMode);
setDistance(initialDist);

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}
animate();

// Deterministic test/benchmark hook
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(window as any).__skinLab = {
  setMode,
  setDistance,
  hasSkinned,
  mPerUv,
  slots,
  ready: true,
  setFocus: (x: number, y: number, z: number, distM: number, azDeg = 24) => {
    const az = (azDeg * Math.PI) / 180;
    camera.position.set(x + Math.sin(az) * distM, Math.max(0.25, y + distM * 0.14), z + Math.cos(az) * distM);
    controls.target.set(x, y, z);
    controls.update();
    renderer.render(scene, camera);
  },
  info: async () => {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ info: { vendor: string; architecture: string; isFallbackAdapter: boolean } } | null> } }).gpu;
    const a = await gpu?.requestAdapter();
    return { adapter: a ? { vendor: a.info.vendor, arch: a.info.architecture, fallback: a.info.isFallbackAdapter } : null, hasSkinned, mPerUv, mode: currentMode, tier };
  },
};
