/**
 * Feature trial (Job 172): a woman's face up close (`feat/face-close`).
 * One `feminine` woman from `origin/feat/clothes` (`434aae8d`), head and shoulders,
 * Before vs After in the exact same studio light:
 *   - Skin: Kubelka-Munk 31-wavelength LUT + Burley SSS + real-mm Voronoi domes/pores + oil sheen
 *   - Eyes: analytical cornea refraction (IOR 1.336) onto layered iris, meniscus, lid shadow
 *   - Hair: single fine strands growing from skin, thinning at hairline, brows & lashes same way
 *
 * URL params:
 *   ?mode=compare|after|before  ?view=portrait|eye|hairline|profile
 *   ?tone=light|brown|dark      ?tier=phone|high|ultra  ?hairs=72000
 *   ?backend=webgpu|webgl       ?still=1
 */
import * as THREE from 'three/webgpu';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { LivelyFace, LivelyFaces, someFace } from '../../../src/kits/characters/index';
import { buildHumanoidRig } from '../../../src/assets/humanoid/rig';
import { buildHumanoidClips } from '../../../src/assets/humanoid/clips';
import {
  BodyModel, ClothesMaterial, measuredDims, MeasuredPerson, MeasuredSkin,
  feminineLook, measureBody, type BodyBuild, type Garment,
} from '../../../src/experimental/people';
import {
  SKIN_TONE_PRESETS, bakeSkinDetailTexture, buildPlainShirt, createCloseSkinMaterials, createFineHair,
  createOpticalEyes, getSharedSkinResources, loadMhrHeadModel,
  type HairStyle, type HairTier, type MhrHeadIdentity, type SkinToneId,
} from '../../../src/experimental/faceClose';
import { STAGE, startLoading } from '../loading';
import { createLab } from '../shell';

const tBoot0 = performance.now();
const load = startLoading('face-close', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');

const query = new URLSearchParams(location.search);
const wantBackend = backendFromUrl();
const rawTier = tierFromUrlOrDevice();
const tier: HairTier = (query.get('tier') as HairTier) || (rawTier === 'phone' || rawTier === 'low' || wantBackend === 'webgl' ? 'phone' : rawTier === 'ultra' ? 'ultra' : 'high');
const initialTone = ((query.get('tone') as SkinToneId) in SKIN_TONE_PRESETS ? query.get('tone') : 'light') as SkinToneId;
type Mode = 'compare' | 'after' | 'before';
type View = 'front' | 'threequarter' | 'back' | 'close' | 'portrait' | 'eye' | 'hairline' | 'profile';
type PersonId = 'woman1' | 'woman2' | 'man';
const rawPerson = query.get('person') ?? query.get('woman') ?? 'woman1';
const personId: PersonId = rawPerson === 'woman2' || rawPerson === 'b' ? 'woman2' : rawPerson === 'man' || rawPerson === 'c' ? 'man' : 'woman1';
let mode: Mode = ((query.get('mode') as Mode) || (query.has('person') || query.has('style') ? 'after' : 'after'));
let view: View = ((query.get('view') as View) || 'front');
let tone: SkinToneId = initialTone;
let ageYears = Math.max(20, Math.min(75, Number(query.get('age') ?? 28)));
let frecklesAmt = Math.max(0, Math.min(1, Number(query.get('freckles') ?? 0.35)));
let detailEnabled = query.get('detail') !== '0';
const lightPreset = (query.get('light') || 'front') as 'front' | 'side' | 'back';
const stubbleParam = query.has('stubble') ? Number(query.get('stubble')) : (personId === 'man' ? 0.72 : 0.0);

const info = await gpu.createGpuRenderer({ forceWebGL: wantBackend === 'webgl', antialias: true, onFatal: load.fail });
const renderer = info.renderer;
const isWebGpu = info.backendName === 'WebGPU';
// Count real WebGPU pipeline compiles so we verify 0 compiles when zooming near.
let gpuPipelineCompiles = 0;
{
  const dev = (renderer.backend as unknown as {
    device?: {
      createRenderPipeline?: (...args: unknown[]) => unknown;
      createRenderPipelineAsync?: (...args: unknown[]) => unknown;
    };
  }).device;
  if (dev?.createRenderPipeline) {
    const orig = dev.createRenderPipeline.bind(dev);
    dev.createRenderPipeline = (...args: unknown[]) => { gpuPipelineCompiles++; return orig(...args); };
  }
  if (dev?.createRenderPipelineAsync) {
    const origA = dev.createRenderPipelineAsync.bind(dev);
    dev.createRenderPipelineAsync = (...args: unknown[]) => { gpuPipelineCompiles++; return origA(...args); };
  }
}
const effectiveHairTier: HairTier = isWebGpu ? tier : 'phone';
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, tier === 'phone' ? 1.5 : 2));
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.18;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);
const canvas = renderer.domElement;
canvas.style.touchAction = 'none';

await load.step('scene');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x23262c);

// Studio PMREM softboxes (shared cleanly by Before & After).
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
envScene.background = new THREE.Color(0x242830);
const addPanel = (pos: [number, number, number], size: [number, number], col: number, mul: number): void => {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(size[0], size[1]),
    new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(col).multiplyScalar(mul), side: THREE.DoubleSide }),
  );
  m.position.set(...pos);
  m.lookAt(0, 0, 0);
  envScene.add(m);
};
addPanel([-4, 3.2, 4.2], [4.0, 3.2], 0xfff5e6, 2.2); // key softbox
addPanel([4.2, 1.8, 2.5], [3.5, 4.0], 0xd2e2f8, 1.1); // cool fill
addPanel([2.4, 2.2, -3.8], [3.0, 4.0], 0xffecd2, 2.4); // warm rim for hair + SSS
addPanel([0, 5.5, 0], [6.0, 6.0], 0xe8edf5, 0.7); // top bounce
const envRT = pmrem.fromScene(envScene, 0.04);
scene.environment = envRT.texture;
scene.environmentIntensity = 0.85;
pmrem.dispose();

// Studio lights — configurable front / grazing side / strong backlight (for vellus down!).
const keyDir = (
  lightPreset === 'side' ? new THREE.Vector3(-0.96, 0.22, 0.16)
    : lightPreset === 'back' ? new THREE.Vector3(-0.62, 0.24, -0.74)
      : new THREE.Vector3(-0.55, 0.42, 0.72)
).normalize();
const keyColor = 0xfff3e2;
const hemi = new THREE.HemisphereLight(0xd9e1ec, 0x3f3730, lightPreset === 'side' ? 0.36 : lightPreset === 'back' ? 0.28 : 0.72);
const keyLight = new THREE.DirectionalLight(keyColor, lightPreset === 'side' ? 3.2 : lightPreset === 'back' ? 3.6 : 2.65);
keyLight.position.copy(keyDir).multiplyScalar(4.0);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
Object.assign(keyLight.shadow.camera, { left: -0.9, right: 0.9, top: 2.0, bottom: 0.8, near: 1.0, far: 8.0 });
keyLight.shadow.normalBias = 0.0025;
keyLight.shadow.bias = -0.0004;

const rimLight = new THREE.DirectionalLight(0xffdfb8, lightPreset === 'back' ? 2.2 : 1.15);
rimLight.position.set(1.3, 0.85, -1.6).normalize().multiplyScalar(3.5);
const fillLight = new THREE.DirectionalLight(0xc9dcf5, lightPreset === 'side' ? 0.24 : 0.62);
fillLight.position.set(2.2, 0.6, 1.6);
scene.add(hemi, keyLight, rimLight, fillLight);

// Load the exact `feminine` woman from `examples/features/clothes/main.ts` (`LOOKS[1]`).
const model = new BodyModel(await (await fetch(new URL('../../../src/experimental/people/human.body', import.meta.url))).arrayBuffer());
const WOMAN_BUILD: BodyBuild = { feminine: 1, height: 1.68 };
const WOMAN_TOP: readonly Garment[] = [{ kind: 'top', colour: 0xd9d2c3, sleeve: 0.4 }];
const initPreset = SKIN_TONE_PRESETS[tone];

// --- Before figure (untouched `MeasuredSkin` + `LivelyFace` from `feat/clothes` 434aae8d)
const beforeFabric = new ClothesMaterial({ creases: tier !== 'phone' });
const beforeFaces = new LivelyFaces(1, 'standard', true);
const beforePerson = new MeasuredPerson(model, WOMAN_BUILD);
const beforeBody = measureBody(beforePerson, 2);
const beforeDims = measuredDims(beforePerson);
const beforeRig = buildHumanoidRig(beforeDims);
const beforeClips = buildHumanoidClips(beforeDims, [], { walkSpeed: 1.35, runSpeed: 3.4 });
const beforeMixer = new THREE.AnimationMixer(beforeRig.root);
const beforeIdle = beforeMixer.clipAction(beforeClips.find((c) => c.name === 'Idle')!);
beforeIdle.play();
const beforeLook = { ...feminineLook(1, someFace(6)), skin: initPreset.beforeHex, hair: initPreset.hairHex, eyes: initPreset.irisHex, hairStyle: 'long' as const };
const beforeFace = beforeFaces.add(new LivelyFace(beforeLook));
const beforeSkin = new MeasuredSkin(beforePerson, beforeBody, beforeFabric, { skin: initPreset.beforeHex, clothes: WOMAN_TOP, face: beforeFace });
const beforeGroup = new THREE.Group();
beforeGroup.add(beforeRig.root, beforeSkin.mesh);
scene.add(beforeGroup, beforeFaces.mesh);

// --- After figure (Job 178: 2 women + 1 man on Meta MHR LOD 1, plain crew-neck shirt, 3 hair styles!)
interface PersonSpec {
  readonly identity: MhrHeadIdentity;
  readonly defaultStyle: HairStyle;
  readonly isMale: boolean;
  readonly hairHex: number;
  readonly shirtHex: number;
  readonly partX: number;
  readonly label: string;
}
const PEOPLE: Readonly<Record<PersonId, PersonSpec>> = {
  woman1: {
    label: 'Woman 1',
    identity: { feminine: 1.05, weight: -0.45, expressions: { eyesClosed_L: 0.14, eyesClosed_R: 0.14, lipCornerPuller_L: 0.18, lipCornerPuller_R: 0.18, cheekRaiser_L: 0.05, cheekRaiser_R: 0.05 } },
    defaultStyle: 'long',
    isMale: false,
    hairHex: 0x3b2214,
    shirtHex: 0x4b5c69,
    partX: 0.011,
  },
  woman2: {
    label: 'Woman 2',
    identity: { feminine: 1.15, weight: -0.55, shape: { 20: -0.35, 21: -0.30, 22: 0.45, 24: 0.35, 28: -0.30, 30: -0.35 }, expressions: { eyesClosed_L: 0.14, eyesClosed_R: 0.14, lipCornerPuller_L: 0.22, lipCornerPuller_R: 0.22, cheekRaiser_L: 0.06, cheekRaiser_R: 0.06 } },
    defaultStyle: 'tied',
    isMale: false,
    hairHex: 0x1a110d,
    shirtHex: 0xbcb3a6,
    partX: 0.0,
  },
  man: {
    label: 'Man',
    identity: { feminine: -0.82, weight: 0.12, shape: { 20: 0.32, 21: 0.25, 24: -0.22, 28: 0.22 }, expressions: { eyesClosed_L: 0.10, eyesClosed_R: 0.10, lipCornerPuller_L: 0.06, lipCornerPuller_R: 0.06 } },
    defaultStyle: 'short',
    isMale: true,
    hairHex: 0x221712,
    shirtHex: 0x353b42,
    partX: 0.018,
  },
};
const activePerson = PEOPLE[personId];
const activeStyle: HairStyle = ((query.get('style') as HairStyle) || activePerson.defaultStyle);
const ultraHairs = Number(query.get('hairs') ?? 64000);
const detailBaked = bakeSkinDetailTexture({
  size: effectiveHairTier === 'phone' ? 512 : 1024,
  seed: personId === 'woman1' ? 1701 : personId === 'woman2' ? 2029 : 3037,
  isMale: activePerson.isMale,
});
const skinMats = createCloseSkinMaterials({
  tone,
  useCellularWgsl: isWebGpu && effectiveHairTier !== 'phone',
  useMhrRegions: true,
  lightDir: keyDir,
  lightColor: keyColor,
  topColor: activePerson.shirtHex,
  detailTex: detailBaked.texture,
  age: ageYears,
  freckles: frecklesAmt,
  stubble: stubbleParam,
  detailOn: detailEnabled,
});
const mhrModel = await loadMhrHeadModel(new URL('../../../src/experimental/faceClose/mhr-head.body', import.meta.url));
const tHead0 = performance.now();
const mhrBundle = mhrModel.buildHeadBundle(activePerson.identity);
const headData = mhrBundle.data;
const headBuildMs = performance.now() - tHead0;

const afterHeadMount = new THREE.Group();
afterHeadMount.name = 'face-close-mount';
const headSkinMesh = new THREE.Mesh(headData.skinGeometry, skinMats.material);
headSkinMesh.name = 'face-close-head';
headSkinMesh.castShadow = true;
headSkinMesh.receiveShadow = true;
afterHeadMount.add(headSkinMesh);

// Plain knitted cotton crew-neck shirt covering the cut-off MHR shoulders cleanly from all angles!
const plainShirt = buildPlainShirt(headData.skinGeometry, { color: activePerson.shirtHex, isMale: activePerson.isMale });
afterHeadMount.add(plainShirt.group);

const eyeOptics = createOpticalEyes(headData.leftEye, headData.rightEye, initPreset.irisHex);
eyeOptics.setLight(keyDir, keyColor);
afterHeadMount.add(eyeOptics.group);

const tHair0 = performance.now();
const fineHair = createFineHair(headData, {
  tier: effectiveHairTier,
  style: activeStyle,
  isMale: activePerson.isMale,
  partX: activePerson.partX,
  browScale: 0.5,
  ultraScalpCount: ultraHairs,
  hairHex: tone === 'dark' ? 0x130d0b : activePerson.hairHex,
  lightDir: keyDir,
  lightColor: keyColor,
  mhrMode: true,
});
const hairBuildMs = performance.now() - tHair0;
afterHeadMount.add(fineHair.group);
scene.add(afterHeadMount);

// Anchor MHR bust cleanly eye-level with the untouched Before `LivelyFace` woman!
const beforeEyeWorldY = new THREE.Vector3();
function poseFigures(tSec = 0): void {
  beforeMixer.setTime(tSec);
  const showBefore = mode === 'compare' || mode === 'before';
  const showAfter = mode === 'compare' || mode === 'after';
  const offset = mode === 'compare' ? 0.195 : 0;
  beforeGroup.position.set(-offset, 0, 0);
  beforeGroup.rotation.y = mode === 'compare' ? 0.08 : 0.06;
  beforeGroup.visible = showBefore;
  beforeFace.visible = showBefore;
  beforeFaces.mesh.visible = showBefore;
  beforeGroup.updateMatrixWorld(true);
  beforeSkin.take(beforeRig.bones);
  beforeFaces.update();
  beforeFaces.mesh.visible = showBefore;

  // Align MHR eye midpoint (`y=0`) directly with `beforeFace` eye height (`y ≈ +0.015` local on LivelyFace).
  beforeEyeWorldY.set(0, 0.015, 0.01).applyMatrix4(beforeFace.matrix);
  afterHeadMount.position.set(offset, beforeEyeWorldY.y, beforeEyeWorldY.z - 0.02);
  afterHeadMount.rotation.y = mode === 'compare' ? -0.10 : 0.06;
  afterHeadMount.visible = showAfter;
  afterHeadMount.updateMatrixWorld(true);
}
poseFigures(0);

// Extract exact world eye & hairline targets on the After head for crisp repeatable views.
const headWorldPos = new THREE.Vector3();
const leftEyeWorld = new THREE.Vector3();
const hairlineWorld = new THREE.Vector3();
function refreshAnchors(): void {
  afterHeadMount.updateMatrixWorld(true);
  headWorldPos.set(0, -0.026, 0.02).applyMatrix4(afterHeadMount.matrixWorld);
  leftEyeWorld.copy(headData.leftEye.center).add(new THREE.Vector3(0, 0, headData.leftEye.radius)).applyMatrix4(afterHeadMount.matrixWorld);
  hairlineWorld.set(0.0, 0.056, 0.108).applyMatrix4(afterHeadMount.matrixWorld);
}
refreshAnchors();

const camera = new THREE.PerspectiveCamera(28, innerWidth / innerHeight, 0.02, 20);
let yaw = 0.0;
let pitch = 0.03;
let far = 0.92;
const target = new THREE.Vector3();

function applyViewPreset(v: View): void {
  view = v;
  if (v === 'front' || v === 'portrait') {
    yaw = mode === 'compare' ? 0.0 : -0.04;
    pitch = 0.02;
    far = mode === 'compare' ? 0.98 : 0.72;
  } else if (v === 'threequarter') {
    if (mode === 'compare') mode = 'after';
    poseFigures(0);
    yaw = 0.62;
    pitch = 0.05;
    far = 0.74;
  } else if (v === 'back') {
    if (mode === 'compare') mode = 'after';
    poseFigures(0);
    yaw = Math.PI - 0.16;
    pitch = 0.08;
    far = 0.78;
  } else if (v === 'close' || v === 'hairline') {
    if (mode === 'compare') mode = 'after';
    poseFigures(0);
    yaw = -0.18;
    pitch = 0.16;
    far = 0.30;
  } else if (v === 'eye') {
    if (mode === 'compare') mode = 'after';
    poseFigures(0);
    yaw = 0.14;
    pitch = 0.02;
    far = 0.145;
  } else if (v === 'profile') {
    if (mode === 'compare') mode = 'after';
    poseFigures(0);
    yaw = 1.38;
    pitch = 0.04;
    far = 0.68;
  }
  updateCamera();
}

function updateCamera(): void {
  poseFigures(0);
  refreshAnchors();
  if (view === 'eye') target.copy(leftEyeWorld);
  else if (view === 'hairline' || view === 'close') target.copy(hairlineWorld).add(new THREE.Vector3(0, -0.014, -0.008));
  else if (mode === 'compare') target.set(0, headWorldPos.y - 0.015, headWorldPos.z);
  else target.copy(headWorldPos).add(new THREE.Vector3(0, view === 'back' ? -0.025 : -0.020, 0));

  const aspectBoost = Math.max(1, 1.35 / Math.min(1.35, innerWidth / innerHeight));
  const dist = far * aspectBoost;
  camera.position.set(
    Math.sin(yaw) * Math.cos(pitch) * dist,
    Math.sin(pitch) * dist,
    Math.cos(yaw) * Math.cos(pitch) * dist,
  ).add(target);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  fineHair.setPixelScale(THREE.MathUtils.degToRad(camera.fov), innerHeight * renderer.getPixelRatio());
}

function applyTone(next: SkinToneId): void {
  tone = next;
  const p = SKIN_TONE_PRESETS[next];
  skinMats.setTone(next);
  eyeOptics.setIrisColor(p.irisHex);
  fineHair.setHairColor(next === 'dark' ? 0x130d0b : activePerson.hairHex);
  const showBefore = mode === 'compare' || mode === 'before';
  beforeFace.visible = showBefore;
  beforeFace.setLook({ ...beforeLook, skin: p.beforeHex, hair: p.hairHex, eyes: p.irisHex });
  beforeFaces.update();
  beforeFaces.mesh.visible = showBefore;
  // Also tint untouched Before torso skin (head uses `beforeFace.paint`).
  const bCol = beforeSkin.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
  const rest = beforeSkin.mesh.geometry.getAttribute('rest') as THREE.BufferAttribute;
  const tmpC = new THREE.Color(p.beforeHex);
  for (let i = 0; i < bCol.count; i++) {
    if (rest.getW(i) < 0.5) {
      bCol.setXYZ(i, tmpC.r, tmpC.g, tmpC.b);
    }
  }
  bCol.needsUpdate = true;
}

const lab = createLab('face-close', [
  {
    kind: 'buttons',
    label: 'Mode',
    buttons: (['compare', 'after', 'before'] as const).map((m, i) => ({
      id: m,
      label: m === 'compare' ? 'Before / After' : m === 'after' ? 'After' : 'Before',
      hotkey: `Digit${i + 1}`,
      onClick: () => { mode = m; applyViewPreset(view); },
    })),
  },
  {
    kind: 'buttons',
    label: 'View',
    buttons: (['front', 'threequarter', 'back', 'close', 'eye'] as const).map((v) => ({
      id: v,
      label: v === 'threequarter' ? '3/4' : v[0].toUpperCase() + v.slice(1),
      onClick: () => applyViewPreset(v),
    })),
  },
  {
    kind: 'buttons',
    label: 'Skin tone',
    buttons: (['light', 'brown', 'dark'] as const).map((t) => ({
      id: t,
      label: SKIN_TONE_PRESETS[t].label,
      onClick: () => applyTone(t),
    })),
  },
  {
    kind: 'slider',
    id: 'age',
    label: 'Age',
    min: 20,
    max: 75,
    step: 1,
    value: ageYears,
    unit: ' y',
    onInput: (v) => { ageYears = v; skinMats.setAge(v); renderer.render(scene, camera); },
  },
  {
    kind: 'slider',
    id: 'freckles',
    label: 'Freckles',
    min: 0,
    max: 1,
    step: 0.05,
    value: frecklesAmt,
    onInput: (v) => { frecklesAmt = v; skinMats.setFreckles(v); renderer.render(scene, camera); },
  },
], { tier: effectiveHairTier });
lab.setBackend(info.backendName);

// Orbit controls.
const ptrs = new Map<number, { x: number; y: number }>();
canvas.addEventListener('pointerdown', (e) => { ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  const f = ptrs.get(e.pointerId);
  if (!f) return;
  yaw -= (e.clientX - f.x) * 0.008;
  pitch = Math.min(1.1, Math.max(-0.5, pitch + (e.clientY - f.y) * 0.006));
  f.x = e.clientX;
  f.y = e.clientY;
  updateCamera();
});
for (const ev of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(ev, (e) => ptrs.delete(e.pointerId));
canvas.addEventListener('wheel', (e) => { e.preventDefault(); far = Math.min(2.4, Math.max(0.09, far * Math.exp(e.deltaY * 0.0012))); updateCamera(); }, { passive: false });

await load.step('shaders');
applyViewPreset(view);
applyTone(tone);
renderer.info.autoReset = false;
await renderer.compileAsync(scene, camera);
renderer.render(scene, camera);
const readyMs = performance.now() - tBoot0;
const compilesAtReady = gpuPipelineCompiles;

// Estimate VRAM (LUTs + head geometry + eye geometry + hair buffers + shadow/env RT).
const headGeoBytes = (
  headData.skinGeometry.getAttribute('position').array.byteLength +
  headData.skinGeometry.getAttribute('normal').array.byteLength +
  (headData.skinGeometry.index?.array.byteLength ?? 0)
);
const lutBytes = 64 * 256 * 4 * 2 + 128 * 64 * 4;
const detailBytes = detailBaked.byteLength;
const envShadowBytes = (tier === 'phone' ? 1024 : 2048) ** 2 * 4 + 256 * 256 * 6 * 8;
const vramBytes = headGeoBytes + lutBytes + detailBytes + fineHair.vramBytes + envShadowBytes;

// Measure isolated GPU frame cost per part cleanly via synchronous draw timings.
async function measureParts(): Promise<{ skinMs: number; eyeMs: number; hairMs: number; totalMs: number; zoomCompiles: number }> {
  const prevMode = mode, prevView = view;
  mode = 'after';
  applyViewPreset('portrait');
  const prevBg = beforeGroup.visible, prevBf = beforeFaces.mesh.visible;
  beforeGroup.visible = false;
  beforeFaces.mesh.visible = false;
  afterHeadMount.visible = true;

  const waitGpu = async (): Promise<void> => {
    const dev = (renderer.backend as unknown as { device?: { queue?: { onSubmittedWorkDone?: () => Promise<void> } } }).device;
    if (dev?.queue?.onSubmittedWorkDone) await dev.queue.onSubmittedWorkDone();
  };

  const bench = async (showSkin: boolean, showEye: boolean, showHair: boolean, n = 16): Promise<number> => {
    headSkinMesh.visible = showSkin;
    eyeOptics.group.visible = showEye;
    fineHair.group.visible = showHair;
    renderer.render(scene, camera);
    await waitGpu();
    const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      renderer.info.reset();
      renderer.render(scene, camera);
    }
    await waitGpu();
    return (performance.now() - t0) / n;
  };

  const baseMs = await bench(false, false, false, 8);
  const skinOnlyMs = await bench(true, false, false, 12);
  const withEyeMs = await bench(true, true, false, 12);
  const totalMs = await bench(true, true, true, 12);

  const beforeZoom = gpuPipelineCompiles;
  applyViewPreset('eye');
  renderer.render(scene, camera);
  await waitGpu();
  applyViewPreset('hairline');
  renderer.render(scene, camera);
  await waitGpu();
  const zoomCompiles = gpuPipelineCompiles - beforeZoom;

  mode = prevMode;
  beforeGroup.visible = prevBg;
  beforeFaces.mesh.visible = prevBf;
  headSkinMesh.visible = true;
  eyeOptics.group.visible = true;
  fineHair.group.visible = true;
  applyViewPreset(prevView);
  renderer.info.reset();
  renderer.render(scene, camera);
  await waitGpu();

  return {
    skinMs: Math.max(0, +(skinOnlyMs - baseMs).toFixed(2)),
    eyeMs: Math.max(0, +(withEyeMs - skinOnlyMs).toFixed(2)),
    hairMs: Math.max(0, +(totalMs - withEyeMs).toFixed(2)),
    totalMs: +totalMs.toFixed(2),
    zoomCompiles,
  };
}

lab.apply();
if (query.has('still')) {
  const toggleBtn = document.querySelector<HTMLButtonElement>('button[aria-expanded="true"], .panel-toggle, .lab-panel-toggle');
  if (toggleBtn) toggleBtn.click();
  // Fallback: collapse lab drawer cleanly via class if present so Before/After aren't covered in proof shots.
  const panelEl = document.querySelector<HTMLElement>('.lab-panel, .panel, aside');
  if (panelEl) panelEl.style.display = 'none';
}
bindViewportResize(canvas, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  updateCamera();
});

const still = query.has('still');
let frames = 0;
requestAnimationFrame(function loop(): void {
  requestAnimationFrame(loop);
  if (still) return;
  frames++;
  renderer.info.reset();
  renderer.render(scene, camera);
});

lab.setStats(`${effectiveHairTier} · ${fineHair.scalpCount.toLocaleString()} scalp · ${fineHair.browCount} brow · ${fineHair.lashCount} lash · ${(vramBytes / (1024 * 1024)).toFixed(1)} MB · ready ${readyMs.toFixed(0)} ms`);
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({
    backend: info.backendName,
    tier: effectiveHairTier,
    person: personId,
    style: activeStyle,
    mode,
    view,
    tone,
    frames,
    readyMs: +readyMs.toFixed(1),
    headBuildMs: +headBuildMs.toFixed(1),
    hairBuildMs: +hairBuildMs.toFixed(1),
    compilesAtReady,
    draws: renderer.info.render.drawCalls,
    triangles: renderer.info.render.triangles,
    shirtTriangles: plainShirt.triangles,
    mhrVerts: mhrModel.vertexCount,
    mhrFaces: mhrModel.faceCount,
    mhrBytes: mhrModel.byteLength,
    mhrDecodedBytes: mhrModel.decodedBytes,
    scalpHairs: fineHair.scalpCount,
    browHairs: fineHair.browCount,
    lashHairs: fineHair.lashCount,
    hairTriangles: fineHair.totalTriangles,
    detailSize: detailBaked.size,
    detailMb: +(detailBytes / (1024 * 1024)).toFixed(2),
    detailBakeMs: detailBaked.bakeMs,
    age: ageYears,
    freckles: frecklesAmt,
    detailOn: detailEnabled,
    vramMb: +(vramBytes / (1024 * 1024)).toFixed(2),
  }),
  measureParts,
  setMode: (m: Mode) => { mode = m; applyViewPreset(view); renderer.info.reset(); renderer.render(scene, camera); },
  setView: (v: View) => { applyViewPreset(v); renderer.info.reset(); renderer.render(scene, camera); },
  setTone: (t: SkinToneId) => { applyTone(t); renderer.info.reset(); renderer.render(scene, camera); },
  setAge: (a: number) => { ageYears = a; skinMats.setAge(a); renderer.info.reset(); renderer.render(scene, camera); },
  setFreckles: (f: number) => { frecklesAmt = f; skinMats.setFreckles(f); renderer.info.reset(); renderer.render(scene, camera); },
  setDetail: (on: boolean) => { detailEnabled = on; skinMats.setDetailEnabled(on); renderer.info.reset(); renderer.render(scene, camera); },
  look: (y: number, p: number, d: number) => { yaw = y; pitch = p; far = d; updateCamera(); renderer.info.reset(); renderer.render(scene, camera); },
  renderOnce: () => { renderer.info.reset(); renderer.render(scene, camera); },
  dispose: () => {
    void getSharedSkinResources;
    detailBaked.texture.dispose();
    fineHair.dispose();
    plainShirt.dispose();
    eyeOptics.dispose();
    skinMats.dispose();
    headData.skinGeometry.dispose();
    envRT.dispose();
  },
};
