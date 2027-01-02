/**
 * Multi-material skin micro-detail & rigid prop POM depth example (`examples/features/skin-materials/`).
 *
 * Supports:
 *   ?glb=/url/to/model.glb      — load any glTF model
 *   ?bakedGlb=/url/to/baked.glb — optional offline-baked phone GLB (from `scripts/lathe/skin_bake.py`)
 *   ?kind=worker|animal|robot|forklift|boat
 *   ?mode=base|detail|depth|baked
 *   ?dist=0.6|3.0
 *   ?tier=phone|high
 *   ?backend=webgpu|webgl
 *
 * Zero load-time baking loops! Production phone baking runs offline in `scripts/lathe/skin_bake.py`.
 * Exposes `window.__skinLab` for deterministic proof capture & P1000 timing.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { turnRows } from '../../../src/materials/turnRows';
import { watchGraphics } from '../graphicsStopped';
import {
  applyDeepPropRelief,
  applySkinMicroDetail,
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
const bakedGlbUrl = params.get('bakedGlb');
const kind = (params.get('kind') ?? 'boat') as 'worker' | 'animal' | 'robot' | 'forklift' | 'boat';
const initialMode = (params.get('mode') ?? 'detail') as 'base' | 'detail' | 'depth' | 'baked';
const tier = params.get('tier') === 'phone' ? 'phone' : 'high';
const forceWebGL = params.get('backend') === 'webgl';
const initialDist = Number(params.get('dist') ?? '0.6');
const spotOffsetY = Number(params.get('spotY') ?? '0');

const SLOT_MAP: Record<string, readonly [SkinMaterialKind, SkinMaterialKind, SkinMaterialKind, SkinMaterialKind]> = {
  worker: ['knit', 'canvas', 'skin_pores', 'none'],
  animal: ['short_fur', 'leather', 'skin_pores', 'none'],
  robot: ['painted_metal', 'brushed_metal', 'cast_iron', 'none'],
  forklift: ['painted_metal', 'brushed_metal', 'cast_iron', 'leather'],
  boat: ['worn_wood', 'cast_iron', 'brushed_metal', 'canvas'],
};

const renderer = new THREE.WebGPURenderer({
  antialias: tier !== 'phone',
  forceWebGL,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier === 'phone' ? 1.5 : 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
await renderer.init();
watchGraphics(renderer);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x283140);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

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

const sharedArrayData = generateSharedTileSheet(256);
const sharedArrayTex = createTileSheetTexture(sharedArrayData);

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

function makeFallbackSlabTextures(): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const s = 256;
  const col = document.createElement('canvas');
  col.width = col.height = s;
  const cctx = col.getContext('2d')!;
  const nrm = document.createElement('canvas');
  nrm.width = nrm.height = s;
  const nctx = nrm.getContext('2d')!;
  const h = new Float32Array(s * s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const mortarY = (y % 64) < 5;
      const row = Math.floor(y / 64);
      const mortarX = ((x + (row % 2) * 64) % 128) < 5;
      const grain = Math.sin(x * 0.14 + y * 0.05) * 0.06 + Math.sin(x * 0.41) * Math.cos(y * 0.37) * 0.04;
      h[y * s + x] = (mortarX || mortarY ? 0.15 : 0.82) + grain;
    }
  }
  const cImg = cctx.createImageData(s, s);
  const nImg = nctx.createImageData(s, s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = y * s + x;
      const p = i * 4;
      const hv = h[i];
      const base = hv < 0.4 ? 105 : 178 + Math.round((hv - 0.82) * 140);
      cImg.data[p] = Math.min(255, Math.max(0, base + 14));
      cImg.data[p + 1] = Math.min(255, Math.max(0, base - 10));
      cImg.data[p + 2] = Math.min(255, Math.max(0, base - 32));
      cImg.data[p + 3] = 255;
      const dx = (h[y * s + ((x + 1) % s)] - h[y * s + ((x - 1 + s) % s)]) * 3.8;
      // Green-up normal map: row index decreases upward in image space.
      const dy = (h[((y - 1 + s) % s) * s + x] - h[((y + 1) % s) * s + x]) * 3.8;
      const il = 1 / Math.hypot(dx, dy, 1);
      nImg.data[p] = Math.round((-dx * il * 0.5 + 0.5) * 255);
      nImg.data[p + 1] = Math.round((-dy * il * 0.5 + 0.5) * 255);
      nImg.data[p + 2] = Math.round((il * 0.5 + 0.5) * 255);
      nImg.data[p + 3] = 255;
    }
  }
  cctx.putImageData(cImg, 0, 0);
  nctx.putImageData(nImg, 0, 0);
  const map = new THREE.CanvasTexture(col);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(nrm);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  return { map, normalMap };
}

const loader = new GLTFLoader();
let modelRoot: THREE.Object3D;
if (glbUrl) {
  modelRoot = (await loader.loadAsync(glbUrl)).scene;
} else {
  modelRoot = new THREE.Group();
  const { map, normalMap } = makeFallbackSlabTextures();
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map,
    normalMap,
    normalScale: new THREE.Vector2(1, 1),
    roughness: 0.68,
    metalness: 0.04,
  });
  const slab = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.0, 0.25), baseMat);
  slab.position.set(0, 0.7, 0);
  modelRoot.add(slab);
}

const bakedRoot: THREE.Object3D | null = bakedGlbUrl ? (await loader.loadAsync(bakedGlbUrl)).scene : null;

for (const rt of [modelRoot, bakedRoot]) {
  if (!rt) continue;
  rt.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  const b0 = new THREE.Box3().setFromObject(rt);
  rt.position.y -= b0.min.y;
  rt.updateMatrixWorld(true);
}

const bounds = new THREE.Box3().setFromObject(modelRoot);
const size = bounds.getSize(new THREE.Vector3());
const center = bounds.getCenter(new THREE.Vector3());
scene.add(modelRoot);
if (bakedRoot) {
  bakedRoot.visible = false;
  scene.add(bakedRoot);
}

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
// The slab's pictures are turned over on upload, a GLB's are not: the weights go the way the color goes.
if (firstMat?.map?.flipY) turnRows(wmData.rgba, 512);
const wmTex = createWeightMapTexture(wmData);
const mPerUv = estimateObjectMetersPerUv(modelRoot);
const propHeightTex = hasSkinned ? null : buildPropHeightTexture(firstMat?.normalMap ?? null, firstMat?.map ?? null, 512, 24);

let activeDetail: AppliedSkinDetailHandle | null = null;
let activeDeep: AppliedDeepPropHandle | null = null;
let currentMode: 'base' | 'detail' | 'depth' | 'baked' = initialMode;

function clearMode() {
  if (activeDetail) { activeDetail.dispose(); activeDetail = null; }
  if (activeDeep) { activeDeep.dispose(); activeDeep = null; }
  modelRoot.visible = true;
  if (bakedRoot) bakedRoot.visible = false;
}

function setMode(mode: 'base' | 'detail' | 'depth' | 'baked') {
  clearMode();
  currentMode = mode;
  document.querySelectorAll<HTMLButtonElement>('#modeBtns button').forEach((b) => {
    b.classList.toggle('on', b.dataset.mode === mode);
  });
  const str = Number((document.getElementById('strSlider') as HTMLInputElement).value);
  if (mode === 'detail') {
    activeDetail = applySkinMicroDetail(modelRoot, {
      enabled: true,
      tier,
      slots,
      weightMap: wmTex,
      tileSheet: sharedArrayTex,
      metersPerUvUnit: mPerUv,
      fadeStartMeters: 1.5,
      fadeEndMeters: 4.5,
      strengthScale: str,
    });
  } else if (mode === 'depth' && !hasSkinned && propHeightTex && tier !== 'phone') {
    activeDeep = applyDeepPropRelief(modelRoot, {
      enabled: true,
      tier,
      heightTex: propHeightTex,
      depthScale: kind === 'boat' ? 0.010 : 0.007,
      aoStrength: 0.14,
      microDetail: {
        slots,
        weightMap: wmTex,
        tileSheet: sharedArrayTex,
        metersPerUvUnit: mPerUv,
        strengthScale: str,
      },
    });
  } else if (mode === 'baked' && bakedRoot) {
    modelRoot.visible = false;
    bakedRoot.visible = true;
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
    currentMode === 'baked' && !bakedRoot ? 'baked: offline via scripts/lathe/skin_bake.py (?bakedGlb=...)' : '',
  ].filter(Boolean).join('\n');
}

document.querySelectorAll<HTMLButtonElement>('#modeBtns button').forEach((b) => {
  b.addEventListener('click', () => setMode(b.dataset.mode as 'base' | 'detail' | 'depth' | 'baked'));
});
document.querySelectorAll<HTMLButtonElement>('#distBtns button').forEach((b) => {
  b.addEventListener('click', () => setDistance(Number(b.dataset.dist)));
});
document.getElementById('strSlider')?.addEventListener('input', (e) => {
  const v = Number((e.target as HTMLInputElement).value);
  document.getElementById('strLbl')!.textContent = v.toFixed(2);
  if (activeDetail?.strengthUniform) activeDetail.strengthUniform.value = v;
  if (activeDeep?.microStrengthUniform) activeDeep.microStrengthUniform.value = v;
});
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

setMode(initialMode);
setDistance(initialDist);

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}
animate();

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
