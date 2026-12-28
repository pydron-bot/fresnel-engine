/**
 * Job 184 (`feat/people-1`): Whole people combining `feat/clothes` (measured 127-bone bodies,
 * fitted clothing, `HungClothes` cloth simulation) with `feat/face-close` (MHR LOD 1 face,
 * Kubelka-Munk spectral skin, real-mm pores, Burley SSS, optical cornea refraction, and
 * individual fine hair, brows & eyelashes).
 *
 * - Two women and two men: standing, walking, and smoothly turning neck/head to watch you.
 * - Close head (`< 6 m`) switches seamlessly to the simple `LivelyFace` head (`>= 6 m`).
 * - Neck, hands, forearms & far head skin match the close-up Kubelka-Munk base reflectance.
 * - Includes Job 178 hair fixes: layered V/U feathered ends on woman's long hair, and
 *   side-parted taper fade with sideburns & thinning nape on the men's short hair.
 */
import * as THREE from 'three/webgpu';
import {
  abs, attribute, clamp, cos, cross, dot, exp, float, mix, mx_noise_float, normalize,
  normalView, positionView, sign, smoothstep, uniform, varying, vec3, vec4,
} from 'three/tsl';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { FaceMotion, LivelyFace, LivelyFaces, someFace } from '../../../src/kits/characters/index';
import { buildHumanoidRig } from '../../../src/assets/humanoid/rig';
import { buildHumanoidClips } from '../../../src/assets/humanoid/clips';
import {
  BodyModel, HungClothes, feminineLook, measuredDims, MeasuredPerson, MeasuredSkin,
  measureBody, type BodyBuild, type Garment, type HungPiece,
} from '../../../src/experimental/people';
import { ClothSim, ClothView, type ClothLook } from '../../../src/experimental/cloth';
import {
  SKIN_TONE_PRESETS, bakeSkinLut, createCloseSkinMaterials, createFineHair, createOpticalEyes,
  loadMhrHeadModel, sampleSkinLutCpu, type HairStyle, type HairTier, type MhrHeadIdentity, type SkinToneId,
} from '../../../src/experimental/faceClose';
import { STAGE, startLoading } from '../loading';
import { createLab } from '../shell';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const load = startLoading('people-1', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');

const query = new URLSearchParams(location.search);
const wantBackend = backendFromUrl();
const rawTier = tierFromUrlOrDevice();
const small = rawTier === 'phone' || rawTier === 'low';
const isWebGpuRequested = wantBackend !== 'webgl';
const info = await gpu.createGpuRenderer({ forceWebGL: !isWebGpuRequested, antialias: !small, onFatal: load.fail });
const renderer = info.renderer;
const isWebGpu = info.backendName === 'WebGPU';
const hairTier: HairTier = isWebGpu && !small ? 'high' : 'phone';

let pipeCompiles = 0;
{
  const dev = (renderer.backend as unknown as {
    device?: {
      createRenderPipeline?: (...args: unknown[]) => unknown;
      createRenderPipelineAsync?: (...args: unknown[]) => unknown;
    };
  }).device;
  if (dev?.createRenderPipeline) {
    const orig = dev.createRenderPipeline.bind(dev);
    dev.createRenderPipeline = (...args: unknown[]) => { pipeCompiles++; return orig(...args); };
  }
  if (dev?.createRenderPipelineAsync) {
    const origA = dev.createRenderPipelineAsync.bind(dev);
    dev.createRenderPipelineAsync = (...args: unknown[]) => { pipeCompiles++; return origA(...args); };
  }
}

renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.35 : 1.75));
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.24;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);
const canvas = renderer.domElement;
canvas.style.touchAction = 'none';

await load.step('scene');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xaab0b6);
scene.fog = new THREE.Fog(0xaab0b6, 18, 52);

// Neutral daylight studio environment so skin clearcoat, optical eyes & hair lobes read cleanly.
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
envScene.background = new THREE.Color(0x8e96a0);
const addSoftbox = (pos: [number, number, number], sz: [number, number], hex: number, mul: number) => {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(sz[0], sz[1]),
    new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(hex).multiplyScalar(mul), side: THREE.DoubleSide }),
  );
  m.position.set(...pos); m.lookAt(0, 0, 0); envScene.add(m);
};
addSoftbox([-4, 4, 4], [4.5, 3.6], 0xfff4e4, 2.0);
addSoftbox([4.5, 2.2, 3.0], [4.0, 4.0], 0xdce8f8, 1.0);
addSoftbox([1.8, 2.8, -4.2], [3.5, 4.0], 0xffe8cc, 1.8);
const envRT = pmrem.fromScene(envScene, 0.04);
scene.environment = envRT.texture;
scene.environmentIntensity = 0.72;
pmrem.dispose();

const keyDir = new THREE.Vector3(-0.56, 0.62, 0.56).normalize();
const keyColor = 0xfff2de;
scene.add(new THREE.HemisphereLight(0xe6ecf4, 0x6a6359, 1.15));
const sun = new THREE.DirectionalLight(keyColor, 2.75);
sun.position.copy(keyDir).multiplyScalar(10);
sun.castShadow = true;
sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 25 });
sun.shadow.normalBias = 0.015;
const fill = new THREE.DirectionalLight(0xd2e2f8, 0.55);
fill.position.set(4, 2.4, 3);
const rim = new THREE.DirectionalLight(0xffe7c8, 0.9);
rim.position.set(2, 2.5, -5);
scene.add(sun, fill, rim);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(100, 100).rotateX(-Math.PI / 2),
  new THREE.MeshStandardNodeMaterial({ color: 0x82817b, roughness: 0.94 }),
);
floor.receiveShadow = true;
scene.add(floor);

// Load both measured binary assets once (shared across all 4 people!).
const [bodyBuf, mhrModel] = await Promise.all([
  fetch(new URL('../../../src/experimental/people/human.body', import.meta.url)).then((r) => r.arrayBuffer()),
  loadMhrHeadModel(new URL('../../../src/experimental/faceClose/mhr-head.body', import.meta.url)),
]);
const model = new BodyModel(bodyBuf);
const kmLut = bakeSkinLut();

/** Skin+cloth material identical to `ClothesMaterial` on cloth, locked to exact Kubelka-Munk RGB on skin! */
function makeMatchedBodyMaterial(
  kmRgb: [number, number, number],
  creases: boolean,
  neckHideY: number,
): { mat: THREE.MeshStandardNodeMaterial; uCloseHeadOn: N } {
  const mat = new THREE.MeshStandardNodeMaterial();
  const uCloseHeadOn: N = uniform(0.0);
  const rest: N = varying(attribute('rest', 'vec4'));
  const at: N = rest.xyz;
  const cloth: N = rest.w;
  const colour: N = varying(attribute('color', 'vec3'));
  const near = float(1).sub(smoothstep(0.0015, 0.006, abs(at.y.fwidth()).add(abs(at.x.fwidth()))));
  const weave = mx_noise_float(at.mul(vec3(420, 60, 420))).add(mx_noise_float(at.mul(vec3(60, 420, 60)).add(9))).mul(0.06).mul(near).mul(cloth);
  const worn = mx_noise_float(at.mul(6)).mul(0.05).mul(cloth);
  const kmCol = vec3(kmRgb[0], kmRgb[1], kmRgb[2]);
  const clothCol = colour.mul(float(1).add(weave).add(worn));
  mat.colorNode = vec4(mix(kmCol, clothCol, cloth), 1.0);
  // Hide the body's own upper-neck stump ONLY while the close MHR head is active (`< 6 m`),
  // eliminating chin notches and pointy ear-side flaps while preserving the seamless far head!
  const hideBareNeck = smoothstep(float(neckHideY - 0.012), float(neckHideY + 0.004), at.y)
    .mul(float(1.0).sub(smoothstep(0.05, 0.25, cloth)))
    .mul(uCloseHeadOn);
  mat.opacityNode = float(1.0).sub(hideBareNeck);
  mat.alphaTest = 0.5;
  mat.roughnessNode = mix(float(0.60), float(0.90), cloth);
  mat.metalnessNode = float(0.0);
  // Match the close head's subtle subsurface warmth on neck, forearms & hands!
  mat.emissiveNode = kmCol.mul(clamp(float(1).sub(cloth), 0.0, 1.0)).mul(0.032);
  if (creases) {
    const STRAIGHT = new THREE.Vector4();
    const bend: N = (uniform(new THREE.Vector4()) as N).onObjectUpdate(({ object }: { object: THREE.Object3D }) => (object.userData.bend as THREE.Vector4 | undefined) ?? STRAIGHT);
    const fold: N = attribute('fold', 'vec3');
    const which = fold.z;
    const bent: N = varying(which.lessThan(-0.5).select(0, which.lessThan(0.5).select(bend.x, which.lessThan(1.5).select(bend.y, which.lessThan(2.5).select(bend.z, bend.w)))));
    const along: N = varying(fold.x);
    const inside: N = varying(fold.y);
    const wide = along.div(0.075);
    const much = exp(wide.mul(wide).negate()).mul(smoothstep(0.15, 1.6, bent)).mul(smoothstep(-0.5, 0.7, inside));
    const ridges = cos(along.mul(230).add(mx_noise_float(at.mul(vec3(26, 8, 26))).mul(3.2)));
    const h: N = ridges.mul(much).mul(0.0032).add(mx_noise_float(at.mul(vec3(13, 7, 13))).mul(0.0035)).mul(cloth).toVar();
    const dx: N = positionView.dFdx();
    const dy: N = positionView.dFdy();
    const r1 = cross(dy, normalView);
    const r2 = cross(normalView, dx);
    const det = dot(dx, r1).toVar();
    const slope = r1.mul(h.dFdx()).add(r2.mul(h.dFdy())).mul(sign(det));
    const most = abs(det).add(1e-12);
    const steep = slope.div(most);
    const tilt = steep.div(clamp(steep.length(), 1, 1e6));
    mat.normalNode = normalize(normalView.sub(tilt.mul(0.8)));
  }
  return { mat, uCloseHeadOn };
}

const WALK = 1.25;
const LOD_SWITCH_M = 6.0;
const sim = new ClothSim({ capacity: 8, columns: small ? 14 : 24, rows: small ? 8 : 11, full: small ? 2 : 4, passes: 4, ground: () => 0 });
const clothView = new ClothView(sim, { near: 14 });
const farFaces = new LivelyFaces(4, 'standard', true);
scene.add(clothView.mesh, farFaces.mesh);

interface PersonSpec {
  id: 'woman1' | 'woman2' | 'man1' | 'man2';
  label: string;
  xStand: number;
  build: BodyBuild;
  tone: SkinToneId;
  hairStyle: HairStyle;
  farHairStyle: 'long' | 'tied' | 'parted' | 'thinning';
  hairHex: number;
  partX?: number;
  isMale: boolean;
  identity: MhrHeadIdentity;
  on: Garment[];
  hung: (HungPiece & { look: ClothLook })[];
}

const SPECS: PersonSpec[] = [
  {
    id: 'woman1',
    label: 'Woman 1 (long layered)',
    xStand: -1.65,
    build: { feminine: 1.0, height: 1.68 },
    tone: 'light',
    hairStyle: 'long',
    farHairStyle: 'long',
    hairHex: 0x3b2214,
    partX: 0.011,
    isMale: false,
    identity: { feminine: 1.05, weight: -0.45, expressions: { eyesClosed_L: 0.12, eyesClosed_R: 0.12, lipCornerPuller_L: 0.16, lipCornerPuller_R: 0.16 } },
    on: [{ kind: 'top', colour: 0xd9d3c6, sleeve: 0.38 }, { kind: 'shoes', colour: 0x4e2b22, hem: 0.12 }],
    hung: [{ kind: 'skirt', length: 0.60, wide: 1.9, look: { colours: [0x763042] } }],
  },
  {
    id: 'woman2',
    label: 'Woman 2 (tied back)',
    xStand: -0.55,
    build: { feminine: 1.0, height: 1.71, weight: -0.5 },
    tone: 'brown',
    hairStyle: 'tied',
    farHairStyle: 'tied',
    hairHex: 0x1a110d,
    partX: 0.0,
    isMale: false,
    identity: { feminine: 1.12, weight: -0.55, shape: { 20: -0.32, 22: 0.42, 24: 0.30 }, expressions: { eyesClosed_L: 0.12, eyesClosed_R: 0.12, lipCornerPuller_L: 0.20, lipCornerPuller_R: 0.20 } },
    on: [{ kind: 'top', colour: 0x3c4b3f, sleeve: 0.92, thick: 0.009, neck: 0.42 }, { kind: 'shoes', colour: 0x201f1d, hem: 0.24 }],
    hung: [{ kind: 'skirt', length: 0.68, wide: 1.45, look: { colours: [0x6b5a40, 0x3d4839], pattern: 'checks', count: 12 } }, { kind: 'scarf', length: 1.65, look: { colours: [0xc69e42], pattern: 'plain' } }],
  },
  {
    id: 'man1',
    label: 'Man 1 (side-part fade)',
    xStand: 0.55,
    build: { feminine: -0.9, height: 1.81 },
    tone: 'light',
    hairStyle: 'short',
    farHairStyle: 'parted',
    hairHex: 0x261a12,
    partX: -0.028,
    isMale: true,
    identity: { feminine: -0.82, weight: 0.10, shape: { 20: 0.30, 21: 0.24, 24: -0.20, 28: 0.20 }, expressions: { eyesClosed_L: 0.10, eyesClosed_R: 0.10, lipCornerPuller_L: 0.06, lipCornerPuller_R: 0.06 } },
    on: [{ kind: 'bottom', colour: 0x4d463b }, { kind: 'shoes', colour: 0x1e1b18, hem: 0.12 }, { kind: 'top', colour: 0x3f4c3d, thick: 0.015, sleeve: 1, hem: 0.03, neck: 0.5 }, { kind: 'belt', colour: 0x2a231a }],
    hung: [{ kind: 'coat', length: 0.60, look: { colours: [0x3f4c3d] } }],
  },
  {
    id: 'man2',
    label: 'Man 2 (tapered fade)',
    xStand: 1.65,
    build: { feminine: -0.85, height: 1.78, weight: 0.45 },
    tone: 'dark',
    hairStyle: 'short',
    farHairStyle: 'parted',
    hairHex: 0x130e0c,
    partX: -0.026,
    isMale: true,
    identity: { feminine: -0.88, weight: 0.38, shape: { 20: 0.36, 21: 0.22, 24: -0.15, 28: 0.28 }, expressions: { eyesClosed_L: 0.10, eyesClosed_R: 0.10, lipCornerPuller_L: 0.05, lipCornerPuller_R: 0.05 } },
    on: [{ kind: 'bottom', colour: 0x262930 }, { kind: 'shoes', colour: 0x18181a, hem: 0.12 }, { kind: 'top', colour: 0x27324a, thick: 0.016, sleeve: 1, hem: 0.03, neck: 0.5 }, { kind: 'belt', colour: 0x181a20 }],
    hung: [{ kind: 'coat', length: 0.72, wide: 1.35, look: { colours: [0x27324a] } }, { kind: 'scarf', look: { colours: [0x9e3e30, 0xd8cdb2] } }],
  },
];

interface PersonRuntime {
  spec: PersonSpec;
  group: THREE.Group;
  rig: ReturnType<typeof buildHumanoidRig>;
  skin: MeasuredSkin;
  mixer: THREE.AnimationMixer;
  acts: { stand: THREE.AnimationAction; walk: THREE.AnimationAction };
  clothes: HungClothes;
  motion: FaceMotion;
  closeMount: THREE.Group;
  closeAlign: THREE.Matrix4;
  closeHair: ReturnType<typeof createFineHair>;
  closeEyes: ReturnType<typeof createOpticalEyes>;
  closeSkinMats: ReturnType<typeof createCloseSkinMaterials>;
  uCloseHeadOn: N;
  headYaw: number;
  headPitch: number;
  angle: number;
  usingClose: boolean;
  kmHex: number;
}

const tmpHeadMat = new THREE.Matrix4();
const tmpInv = new THREE.Matrix4();
const tmpVec = new THREE.Vector3();
const tmpDir = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const ahead = new THREE.Vector3(0, 0, 1);
const sideways = new THREE.Quaternion();

const people: PersonRuntime[] = SPECS.map((sp, i) => {
  const preset = SKIN_TONE_PRESETS[sp.tone];
  const kmRgb = sampleSkinLutCpu(kmLut, preset.melanin, preset.blood, preset.oxygen);
  const kmColor = new THREE.Color().setRGB(kmRgb[0], kmRgb[1], kmRgb[2], THREE.LinearSRGBColorSpace);
  const kmHex = kmColor.getHex();

  const person = new MeasuredPerson(model, sp.build);
  const of = measureBody(person, 2);
  const dims = measuredDims(person);
  const rig = buildHumanoidRig(dims);
  const clips = buildHumanoidClips(dims, [], { walkSpeed: WALK, runSpeed: 3.2 });
  const mixer = new THREE.AnimationMixer(rig.root);
  const play = (name: string) => {
    const a = mixer.clipAction(clips.find((c) => c.name === name)!);
    a.play();
    a.time = (i * 0.41) % a.getClip().duration;
    return a;
  };

  const farFace = farFaces.add(new LivelyFace({
    ...feminineLook(sp.build.feminine, someFace(i + 5)),
    skin: kmHex,
    hair: sp.hairHex,
    hairStyle: sp.farHairStyle,
  }));
  const neckHeight = person.offsets.hips[1] + person.offsets.spine[1] + person.offsets.chest[1] + person.offsets.neck[1];
  const { mat: bodyMat, uCloseHeadOn } = makeMatchedBodyMaterial(kmRgb, !small, neckHeight + 0.032);
  const skin = new MeasuredSkin(person, of, bodyMat, {
    skin: kmHex,
    clothes: sp.on,
    under: sp.hung.some((h) => h.kind === 'skirt') ? 0.24 : 0,
    face: farFace,
  });

  // Build close-up MHR head matched cleanly in skin, iris, hair & cylindrical neck cut (zero shoulder wings!).
  const closeSkinMats = createCloseSkinMaterials({
    tone: sp.tone,
    useCellularWgsl: isWebGpu && !small,
    useMhrRegions: true,
    lightDir: keyDir,
    lightColor: keyColor,
    neckCutMm: sp.isMale ? 204 : 196,
    neckRadiusMm: sp.id === 'man2' ? 76 : sp.isMale ? 72 : 66,
  });
  const mhrBundle = mhrModel.buildHeadBundle(sp.identity);
  const headData = mhrBundle.data;
  const closeMount = new THREE.Group();
  closeMount.name = `close-head-${sp.id}`;
  closeMount.matrixAutoUpdate = false;
  const headMesh = new THREE.Mesh(headData.skinGeometry, closeSkinMats.material);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  const closeEyes = createOpticalEyes(headData.leftEye, headData.rightEye, preset.irisHex);
  closeEyes.setLight(keyDir, keyColor);
  const closeHair = createFineHair(headData, {
    tier: hairTier,
    style: sp.hairStyle,
    isMale: sp.isMale,
    partX: sp.partX,
    browScale: 0.5,
    hairHex: sp.hairHex,
    lightDir: keyDir,
    lightColor: keyColor,
    mhrMode: true,
  });
  closeMount.add(headMesh, closeEyes.group, closeHair.group);
  scene.add(closeMount);

  // Align MHR eye midpoint & head scale exactly with `farFace.fit` (zero visible pop at 6.0 m!).
  const mhrPos = headData.skinGeometry.getAttribute('position') as THREE.BufferAttribute;
  let mhrCrown = -Infinity;
  let mhrChin = Infinity;
  let mhrFront = -Infinity;
  for (let vi = 0; vi < mhrPos.count; vi++) {
    const y = mhrPos.getY(vi);
    const z = mhrPos.getZ(vi);
    if (y > mhrCrown) mhrCrown = y;
    if (y > -0.115 && y < mhrChin) mhrChin = y;
    if (y > -0.08 && y < 0.08 && z > mhrFront) mhrFront = z;
  }
  const farCrown = new THREE.Vector3(0, 0.101, 0).applyMatrix4(farFace.fit).y;
  const farChin = new THREE.Vector3(0, -0.098, 0.02).applyMatrix4(farFace.fit).y;
  const farFront = new THREE.Vector3(0, 0.015, 0.095).applyMatrix4(farFace.fit).z;
  const farEyeY = new THREE.Vector3(0, 0.016, 0).applyMatrix4(farFace.fit).y;
  const hScale = Math.max(0.86, Math.min(1.12, (farCrown - farChin) / Math.max(0.18, mhrCrown - mhrChin)));
  const closeAlign = new THREE.Matrix4().compose(
    new THREE.Vector3(0, farEyeY, farFront - mhrFront * hScale + 0.002),
    new THREE.Quaternion(),
    new THREE.Vector3(hScale, hScale, hScale),
  );

  const group = new THREE.Group();
  group.name = `person-${sp.id}`;
  group.position.set(sp.xStand, 0, 0);
  group.add(rig.root, skin.mesh);
  scene.add(group);
  group.updateMatrixWorld(true);
  skin.take(rig.bones);
  const clothes = new HungClothes(sim, skin, of);
  for (const { look, ...piece } of sp.hung) clothView.dress(clothes.hang(piece), look);

  return {
    spec: sp,
    group,
    rig,
    skin,
    mixer,
    acts: { stand: play('Idle'), walk: play('Walk') },
    clothes,
    motion: new FaceMotion(i + 1),
    closeMount,
    closeAlign,
    closeHair,
    closeEyes,
    closeSkinMats,
    uCloseHeadOn,
    headYaw: 0,
    headPitch: 0,
    angle: (i / SPECS.length) * Math.PI * 2,
    usingClose: true,
    kmHex,
  };
});

type Pace = 'stand' | 'walk';
type LodMode = 'auto' | 'near' | 'far';
let pace: Pace = query.get('pace') === 'walk' ? 'walk' : 'stand';
let lodMode: LodMode = query.get('lod') === 'near' ? 'near' : query.get('lod') === 'far' ? 'far' : 'auto';
let speed = pace === 'walk' ? WALK : 0;
let wind = Number(query.get('wind') ?? 0.6);
let yaw = 0.0;
let pitch = 0.04;
let far = Number(query.get('dist') ?? 3.6);
let focusIdx = -1; // -1 = all 4
const target = new THREE.Vector3(0, 1.15, 0);
const camera = new THREE.PerspectiveCamera(small ? 48 : 34, innerWidth / innerHeight, 0.05, 80);

function setViewPreset(name: string): void {
  if (name === 'lineup') {
    focusIdx = -1; pace = 'stand'; lodMode = 'auto';
    yaw = 0.0; pitch = 0.04; far = small ? 8.4 : 4.2;
    target.set(0, 0.96, 0);
  } else if (name === 'walk') {
    focusIdx = -1; pace = 'walk'; lodMode = 'auto';
    yaw = 0.25; pitch = 0.08; far = small ? 7.6 : 6.2;
    target.set(0, 0.96, 0);
  } else if (name === 'woman2_front') {
    focusIdx = 1; pace = 'stand'; lodMode = 'near';
    yaw = 0.0; pitch = 0.04; far = 0.68;
    target.set(people[1].group.position.x, 1.56, people[1].group.position.z);
  } else if (name === 'lod_58') {
    focusIdx = 0; pace = 'stand'; lodMode = 'auto';
    yaw = 0.0; pitch = 0.03; far = 5.75;
    target.set(people[0].group.position.x, 1.18, people[0].group.position.z);
  } else if (name === 'lod_62') {
    focusIdx = 0; pace = 'stand'; lodMode = 'auto';
    yaw = 0.0; pitch = 0.03; far = 6.25;
    target.set(people[0].group.position.x, 1.18, people[0].group.position.z);
  } else if (name === 'woman1_front') {
    focusIdx = 0; pace = 'stand'; lodMode = 'near';
    yaw = 0.0; pitch = 0.02; far = 0.68;
    target.set(people[0].group.position.x, 1.54, people[0].group.position.z);
  } else if (name === 'woman1_back') {
    focusIdx = 0; pace = 'stand'; lodMode = 'near';
    yaw = Math.PI; pitch = -0.02; far = 0.72;
    target.set(people[0].group.position.x, 1.48, people[0].group.position.z);
  } else if (name === 'man1_side') {
    focusIdx = 2; pace = 'stand'; lodMode = 'near';
    yaw = 1.48; pitch = 0.03; far = 0.62;
    target.set(people[2].group.position.x, 1.66, people[2].group.position.z);
  } else if (name === 'man1_front') {
    focusIdx = 2; pace = 'stand'; lodMode = 'near';
    yaw = 0.28; pitch = 0.04; far = 0.62;
    target.set(people[2].group.position.x, 1.66, people[2].group.position.z);
  } else if (name === 'man1_back') {
    focusIdx = 2; pace = 'stand'; lodMode = 'near';
    yaw = Math.PI; pitch = -0.04; far = 0.58;
    target.set(people[2].group.position.x, 1.65, people[2].group.position.z);
  } else if (name === 'woman1_hand_neck') {
    focusIdx = 0; pace = 'stand'; lodMode = 'near';
    yaw = 0.22; pitch = 0.02; far = 1.15;
    target.set(people[0].group.position.x, 1.24, people[0].group.position.z);
  } else if (name === 'man2_front') {
    focusIdx = 3; pace = 'stand'; lodMode = 'near';
    yaw = -0.24; pitch = 0.04; far = 0.62;
    target.set(people[3].group.position.x, 1.63, people[3].group.position.z);
  }
}

function updateCamera(): void {
  const aspectPad = small && innerWidth < innerHeight ? Math.min(1.38, 0.65 / (innerWidth / innerHeight)) : Math.max(1, 1.35 / Math.min(1.35, innerWidth / innerHeight));
  const useFar = focusIdx >= 0 && lodMode === 'auto' && far > 4.0 ? far : far * (focusIdx < 0 ? aspectPad : 1.0);
  if (focusIdx >= 0 && far > 1.2) {
    target.set(people[focusIdx].group.position.x, target.y, people[focusIdx].group.position.z);
  }
  camera.position.set(
    Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    Math.cos(yaw) * Math.cos(pitch),
  ).multiplyScalar(useFar).add(target);
  camera.position.y = Math.max(0.15, camera.position.y);
  camera.lookAt(target);
  camera.updateMatrixWorld();
}

function stepPeople(dt: number, forceSnap = false): void {
  const want = pace === 'walk' ? WALK : 0;
  speed = forceSnap ? want : speed + Math.min(2.6 * dt, Math.max(-2.6 * dt, want - speed));
  const wWalk = Math.min(1, speed / WALK);

  for (let i = 0; i < people.length; i++) {
    const p = people[i];
    if (pace === 'walk') {
      p.angle += (speed / 2.2) * dt;
      p.group.position.set(Math.sin(p.angle) * 2.2, 0, Math.cos(p.angle) * 2.2);
      p.group.rotation.y = p.angle + Math.PI * 0.5;
    } else {
      p.group.position.set(p.spec.xStand, 0, 0);
      p.group.rotation.y = 0;
    }
    p.acts.stand.setEffectiveWeight(1 - wWalk);
    p.acts.walk.setEffectiveWeight(wWalk).setEffectiveTimeScale(Math.max(0.2, speed / WALK));
    // Reset neck & head first (never accumulate Euler multiplication when mixer `dt = 0` or cached!).
    p.rig.bones.neck.quaternion.identity();
    p.rig.bones.head.quaternion.identity();
    p.mixer.update(dt);

    // Arms stay clear of hanging skirts (wider for flared skirt `wide: 1.9`).
    const out = (p.clothes.armsOut ?? 0) + (p.spec.id === 'woman1' ? 0.085 : 0);
    p.rig.bones.upperArmL.quaternion.premultiply(sideways.setFromAxisAngle(ahead, out));
    p.rig.bones.upperArmR.quaternion.premultiply(sideways.setFromAxisAngle(ahead, -out));

    // Smoothly turn neck & head toward camera (works identically for both close MHR & far LivelyFace!).
    p.group.updateMatrixWorld(true);
    tmpVec.set(0, p.spec.build.height ? p.spec.build.height - 0.14 : 1.56, 0).applyMatrix4(p.group.matrixWorld);
    tmpDir.copy(camera.position).sub(tmpVec);
    tmpInv.copy(p.group.matrixWorld).invert();
    tmpDir.transformDirection(tmpInv);
    const lookFront = tmpDir.z > -0.15;
    const goalYaw = lookFront ? Math.max(-0.56, Math.min(0.56, Math.atan2(tmpDir.x, Math.max(0.25, tmpDir.z)))) : 0;
    const goalPitch = lookFront ? Math.max(-0.24, Math.min(0.24, -Math.atan2(tmpDir.y, Math.hypot(tmpDir.x, tmpDir.z)))) : 0;
    const k = forceSnap ? 1 : Math.min(1, dt * 6);
    p.headYaw += (goalYaw - p.headYaw) * k;
    p.headPitch += (goalPitch - p.headPitch) * k;
    // Apply yaw/pitch cleanly relative to fresh animated pose (never accumulates across frames!).
    const baseNeckQ = p.rig.bones.neck.quaternion.clone();
    const baseHeadQ = p.rig.bones.head.quaternion.clone();
    tmpQuat.setFromEuler(tmpEuler.set(p.headPitch * 0.4, p.headYaw * 0.4, 0));
    p.rig.bones.neck.quaternion.copy(baseNeckQ).multiply(tmpQuat);
    tmpQuat.setFromEuler(tmpEuler.set(p.headPitch * 0.6, p.headYaw * 0.6, 0));
    p.rig.bones.head.quaternion.copy(baseHeadQ).multiply(tmpQuat);

    p.group.updateMatrixWorld(true);
    p.skin.take(p.rig.bones);
    p.clothes.follow();

    // Update close MHR head matrix directly from `LivelyFace`'s `c_head` placement.
    p.motion.look(camera.position);
    p.motion.update(dt, p.skin.face!, p.skin.face!.matrix);
    // `farFace.matrix` maps `FACE_HEAD` -> world; undo `farFace.fit` to obtain raw `c_head` frame, then apply `closeAlign`.
    tmpHeadMat.copy(p.skin.face!.matrix).multiply(tmpInv.copy(p.skin.face!.fit).invert());
    p.closeMount.matrix.multiplyMatrices(tmpHeadMat, p.closeAlign);
    p.closeMount.matrixWorldNeedsUpdate = true;

    const headWorld = tmpVec.setFromMatrixPosition(p.skin.face!.matrix);
    const camDist = camera.position.distanceTo(headWorld);
    const useClose = lodMode === 'near' ? true : lodMode === 'far' ? false : camDist < LOD_SWITCH_M;
    p.usingClose = useClose;
    p.uCloseHeadOn.value = useClose ? 1.0 : 0.0;
    p.closeMount.visible = useClose;
    p.skin.face!.visible = !useClose;
    p.closeHair.setPixelScale(THREE.MathUtils.degToRad(camera.fov), innerHeight);
  }
  farFaces.update();
  sim.setWind(wind * 0.75, wind * 0.55);
  sim.update(dt);
  clothView.update(dt, camera);
}

setViewPreset(query.get('view') ?? 'lineup');
updateCamera();
// Gently settle skirts, coats & scarves for 1.2 s so garments drape cleanly from frame 0!
sim.setWind(wind * 0.5, wind * 0.35);
stepPeople(0, true);
for (let s = 0; s < 36; s++) {
  sim.update(1 / 30);
  clothView.update(1 / 30, camera);
}

const lab = createLab('people-1', [
  { kind: 'buttons', label: 'Pace', buttons: [{ id: 'stand', label: 'Stand', hotkey: 'Digit1', onClick: () => { pace = 'stand'; } }, { id: 'walk', label: 'Walk', hotkey: 'Digit2', onClick: () => { pace = 'walk'; } }] },
  { kind: 'buttons', label: 'View', buttons: [
    { id: 'lineup', label: 'All 4', onClick: () => { setViewPreset('lineup'); updateCamera(); } },
    { id: 'w1f', label: 'Woman 1', onClick: () => { setViewPreset('woman1_front'); updateCamera(); } },
    { id: 'w1b', label: 'Hair Back', onClick: () => { setViewPreset('woman1_back'); updateCamera(); } },
    { id: 'm1s', label: 'Man Fade', onClick: () => { setViewPreset('man1_side'); updateCamera(); } },
    { id: 'lod', label: '6 m Split', onClick: () => { setViewPreset(far < 6 ? 'lod_62' : 'lod_58'); updateCamera(); } },
  ] },
  { kind: 'slider', id: 'wind', label: 'Wind', min: 0, max: 12, step: 0.5, value: wind, unit: ' m/s', onInput: (v) => { wind = v; } },
], { tier: rawTier });
lab.setBackend(info.backendName);

// Drag orbit + wheel zoom.
const ptrs = new Map<number, { x: number; y: number }>();
canvas.addEventListener('pointerdown', (e) => { ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  const f = ptrs.get(e.pointerId); if (!f) return;
  yaw -= (e.clientX - f.x) * 0.006;
  pitch = Math.min(1.2, Math.max(-0.25, pitch + (e.clientY - f.y) * 0.005));
  f.x = e.clientX; f.y = e.clientY;
});
for (const ev of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(ev, (e) => { ptrs.delete(e.pointerId); });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); far = Math.min(16, Math.max(0.42, far * Math.exp(e.deltaY * 0.0012))); }, { passive: false });

await load.step('shaders');
// Pre-warm BOTH close heads AND far `LivelyFace` heads so crossing 6.0 m triggers ZERO shader compiles!
for (const p of people) { p.closeMount.visible = true; p.skin.face!.visible = true; }
farFaces.update();
await renderer.compileAsync(scene, camera);
renderer.render(scene, camera);
const basePipes = pipeCompiles;
stepPeople(0, true);

bindViewportResize(renderer.domElement, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
});
let frames = 0;
let lastT = performance.now();
renderer.info.autoReset = false;

function countSceneDrawsTris() {
  let draws = 0;
  let tris = 0;
  scene.traverse((o) => {
    const m = o as THREE.Mesh & THREE.InstancedMesh;
    if (!m.visible) return;
    // Skip objects hidden by an invisible ancestor.
    let a: THREE.Object3D | null = m.parent;
    while (a) { if (!a.visible) return; a = a.parent; }
    if ((m as THREE.InstancedMesh).isInstancedMesh) {
      if (m.count > 0) {
        draws++;
        tris += ((m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3) * m.count;
      }
    } else if ((m as THREE.Mesh).isMesh) {
      const geo = m.geometry as THREE.InstancedBufferGeometry;
      const inst = (geo as unknown as { isInstancedBufferGeometry?: boolean }).isInstancedBufferGeometry ? geo.instanceCount : 1;
      draws++;
      tris += ((geo.index ? geo.index.count : geo.attributes.position.count) / 3) * inst;
    }
  });
  return { draws, tris: Math.round(tris) };
}

(window as unknown as Record<string, unknown>).__people1SetView = (name: string) => {
  setViewPreset(name);
  updateCamera();
  stepPeople(0, true);
};
(window as unknown as Record<string, unknown>).__people1SetPace = (p: Pace) => {
  pace = p;
  stepPeople(0.25, false);
};
(window as unknown as Record<string, unknown>).__people1Stats = () => {
  const dt = countSceneDrawsTris();
  return {
    backend: info.backendName,
    tier: rawTier,
    hairTier,
    pace,
    lodMode,
    draws: dt.draws,
    tris: dt.tris,
    pipesDelta: pipeCompiles - basePipes,
    frames,
    usingClose: people.map((p) => p.usingClose),
    dists: people.map((p) => +camera.position.distanceTo(tmpVec.setFromMatrixPosition(p.skin.face!.matrix)).toFixed(2)),
    kmHex: people.map((p) => '#' + p.kmHex.toString(16).padStart(6, '0')),
  };
};

load.done();
const animate = (now: number) => {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastT) * 0.001));
  lastT = now;
  updateCamera();
  stepPeople(query.get('still') === '1' ? 0 : dt, false);
  renderer.info.reset();
  renderer.render(scene, camera);
  frames++;
  requestAnimationFrame(animate);
};
requestAnimationFrame(animate);
