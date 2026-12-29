/**
 * Job 184 + 187 + 188 (`feat/people-1`): Whole living measured people!
 *   - Job 184: Measured 127-bone bodies, fitted clothing, `HungClothes` cloth sim, 6 m LOD switch
 *   - Job 187: Seeded RGBA8 detail map (1024 High / 512 Phone), pore-to-roughness handover,
 *              backlit vellus down, male stubble shading, `age` & `freckles` sliders
 *   - Job 188: Live GPU FACS expressions (`<= 8` active slots, smooth normals, zero compiles),
 *              asymmetric blink/smile/surprise/worry/squint, eye saccades + lid-follow + delayed
 *              head turn, chest/shoulder breathing, skin-glued brows/lashes/hair roots, and
 *              128 guide-strand sway on long hair (`feat/strand-hair`, sleeps when still!).
 *   - Phone limit: at most 1 close head near, NO hair sim, <= 1 ms CPU, 0 compiles in play.
 *   - Zero voices, zero talking.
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
  LiveFaceController, LIVE_EXPRESSION_PRESETS, SKIN_TONE_PRESETS, bakeSkinDetailTexture, bakeSkinLut,
  buildPlainShirt, buildSmileTeeth, createCloseSkinMaterials, createFineHair, createGpuExpressionBank,
  createOpticalEyes, loadMhrHeadModel, sampleSkinLutCpu,
  type FaceDesignProfile, type GpuExpressionBankHandle, type HairStyle, type HairTier,
  type LiveExpressionMood, type MhrHeadIdentity, type PlainShirtHandle, type SkinToneId,
} from '../../../src/experimental/faceClose';
import { StrandHairSim } from '../../../src/experimental/strandHair/sim';
import type { HairColliders, ScalpRoot } from '../../../src/experimental/strandHair/types';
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
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);
const canvas = renderer.domElement;
canvas.style.touchAction = 'none';

await load.step('scene');
const scene = new THREE.Scene();
// Bright, plain studio backdrop (cream default; un-tone-mapped dome avoids AgX greying!).
const BACKDROPS = { cream: 0xf2eae0, white: 0xf6f6f3, pink: 0xebd6d7 } as const;
scene.background = new THREE.Color(BACKDROPS.cream);
const backdropMat = new THREE.MeshBasicNodeMaterial({
  color: BACKDROPS.cream,
  side: THREE.BackSide,
  depthWrite: false,
  toneMapped: false,
});
const backdropDome = new THREE.Mesh(new THREE.SphereGeometry(40, 20, 14), backdropMat);
backdropDome.name = 'studio-backdrop-dome';
backdropDome.renderOrder = -10;
scene.add(backdropDome);

const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
envScene.background = new THREE.Color(0xe6dfd6);
const addSoftbox = (pos: [number, number, number], sz: [number, number], hex: number, mul: number) => {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(sz[0], sz[1]),
    new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(hex).multiplyScalar(mul), side: THREE.DoubleSide }),
  );
  m.position.set(...pos); m.lookAt(0, 0, 0); envScene.add(m);
};
// Large bright front-side portrait window softbox + restrained wrap fill + delicate rim panel for 3D depth.
addSoftbox([-3.6, 2.8, 3.8], [6.5, 5.2], 0xfff8ef, 2.2);
addSoftbox([4.2, 1.4, 3.6], [5.4, 4.6], 0xeff2f8, 0.85);
addSoftbox([2.2, 3.0, -4.4], [5.0, 4.2], 0xfff4e6, 1.55);
const envRT = pmrem.fromScene(envScene, 0.04);
scene.environment = envRT.texture;
scene.environmentIntensity = 0.36;
pmrem.dispose();

// One large soft front-side source (~36° off front) with restrained fill so cheeks/nose/jaw sculpt naturally!
const keyDir = new THREE.Vector3(-0.56, 0.36, 0.74).normalize();
const keyColor = 0xfff6ec;
scene.add(new THREE.HemisphereLight(0xf3f1ee, 0xdccfc6, 0.56));
const sun = new THREE.DirectionalLight(keyColor, 2.60);
sun.position.copy(keyDir).multiplyScalar(10);
sun.castShadow = true;
sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 25 });
sun.shadow.normalBias = 0.015;
sun.shadow.radius = 4;
const fill = new THREE.DirectionalLight(0xeef2f8, 0.52);
fill.position.set(4.0, 1.2, 4.5);
const rim = new THREE.DirectionalLight(0xfff4e6, 1.25);
rim.position.set(2.8, 3.2, -5.0);
scene.add(sun, fill, rim);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(100, 100).rotateX(-Math.PI / 2),
  new THREE.MeshStandardNodeMaterial({ color: 0x82817b, roughness: 0.94 }),
);
floor.receiveShadow = true;
scene.add(floor);

const [bodyBuf, mhrModel] = await Promise.all([
  fetch(new URL('../../../src/experimental/people/human.body', import.meta.url)).then((r) => r.arrayBuffer()),
  loadMhrHeadModel(new URL('../../../src/experimental/faceClose/mhr-head.body', import.meta.url)),
]);
const model = new BodyModel(bodyBuf);
const kmLut = bakeSkinLut();

/** Skin+cloth material matching Kubelka-Munk RGB on skin, hiding body's bare neck above collar while close head is active! */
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
  // Hide bare skin above the collar rim when close MHR head is active so zero chin/ear flaps poke through!
  const hideBareNeck = smoothstep(float(neckHideY - 0.010), float(neckHideY + 0.006), at.y)
    .mul(float(1.0).sub(smoothstep(0.08, 0.35, cloth)))
    .mul(uCloseHeadOn);
  mat.opacityNode = float(1.0).sub(hideBareNeck);
  mat.alphaTest = 0.5;
  mat.roughnessNode = mix(float(0.58), float(0.90), cloth);
  mat.metalnessNode = float(0.0);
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
  irisHex: number;
  partX?: number;
  isMale: boolean;
  age: number;
  freckles: number;
  stubble: number;
  identity: MhrHeadIdentity;
  on: Garment[];
  hung: (HungPiece & { look: ClothLook })[];
}

// Designed adult face proportions (oval/heart women, refined masculine men — zero extreme caricature!).
const W_OVAL: FaceDesignProfile = { jawNarrow: 0.09, chinSoft: 0.10, cheekLift: 0.0024, cheekFull: 0.0018, midfaceCompact: 0.0020, eyeScale: 1.06, eyeSpacing: 0.0016, eyeCornerLift: 0.0005, noseNarrow: 0.09, noseLift: 0.0010, lipFull: 0.06, neckSlim: 0.14, neckLengthen: 0.006, foreheadFull: 0.0008 };
const W_HEART: FaceDesignProfile = { jawNarrow: 0.11, chinSoft: 0.12, cheekLift: 0.0030, cheekFull: 0.0022, midfaceCompact: 0.0024, eyeScale: 1.07, eyeSpacing: 0.0018, eyeCornerLift: 0.0006, noseNarrow: 0.10, noseLift: 0.0012, lipFull: 0.08, neckSlim: 0.15, neckLengthen: 0.007, foreheadFull: 0.0012 };
const W_ROUND: FaceDesignProfile = { jawNarrow: 0.08, chinSoft: 0.10, cheekLift: 0.0024, cheekFull: 0.0026, midfaceCompact: 0.0026, eyeScale: 1.07, eyeSpacing: 0.0015, eyeCornerLift: 0.0005, noseNarrow: 0.09, noseLift: 0.0012, lipFull: 0.07, neckSlim: 0.13, neckLengthen: 0.005, foreheadFull: 0.0010 };
const W_DIAMOND: FaceDesignProfile = { jawNarrow: 0.10, chinSoft: 0.09, cheekLift: 0.0032, cheekFull: 0.0016, midfaceCompact: 0.0018, eyeScale: 1.05, eyeSpacing: 0.0018, eyeCornerLift: 0.0006, noseNarrow: 0.08, noseLift: 0.0009, lipFull: 0.05, neckSlim: 0.14, neckLengthen: 0.006, foreheadFull: 0.0006 };
const M_CLASSIC: FaceDesignProfile = { jawNarrow: 0.0, chinSoft: 0.03, cheekLift: 0.0016, cheekFull: 0.0008, midfaceCompact: 0.0012, eyeScale: 1.03, eyeSpacing: 0.0008, eyeCornerLift: 0.0001, noseNarrow: 0.04, noseLift: 0.0005, lipFull: 0.02, neckSlim: 0.06, neckLengthen: 0.003 };
const M_BROAD: FaceDesignProfile = { jawNarrow: 0.0, chinSoft: 0.02, cheekLift: 0.0018, cheekFull: 0.0012, midfaceCompact: 0.0010, eyeScale: 1.03, eyeSpacing: 0.0010, eyeCornerLift: 0.0001, noseNarrow: 0.03, noseLift: 0.0004, lipFull: 0.03, neckSlim: 0.04, neckLengthen: 0.002 };
const M_LEAN: FaceDesignProfile = { jawNarrow: 0.04, chinSoft: 0.05, cheekLift: 0.0022, cheekFull: 0.0010, midfaceCompact: 0.0016, eyeScale: 1.04, eyeSpacing: 0.0010, eyeCornerLift: 0.0002, noseNarrow: 0.06, noseLift: 0.0006, lipFull: 0.04, neckSlim: 0.08, neckLengthen: 0.004 };
const M_MATURE: FaceDesignProfile = { jawNarrow: 0.02, chinSoft: 0.03, cheekLift: 0.0014, cheekFull: 0.0006, midfaceCompact: 0.0008, eyeScale: 1.02, eyeSpacing: 0.0008, noseNarrow: 0.03, noseLift: 0.0004, lipFull: 0.02, neckSlim: 0.04, neckLengthen: 0.002 };

// 4 distinct refined MHR identities for the full-body scene; fitted necklines expose slim necks & collarbones!
const SPECS: PersonSpec[] = [
  {
    id: 'woman1',
    label: 'Claire (oval, long waves)',
    xStand: -1.65,
    build: { feminine: 1.0, height: 1.68 },
    tone: 'light',
    hairStyle: 'long',
    farHairStyle: 'long',
    hairHex: 0x522a18,
    irisHex: 0x4f6848,
    partX: 0.0,
    isMale: false,
    age: 28,
    freckles: 0.55,
    stubble: 0,
    identity: { feminine: 1.0, weight: -0.45, shape: { 20: -0.35, 21: 0.65, 22: 0.45, 23: 0.45, 24: -1.15, 28: 0.35, 29: -0.55, 32: -0.55 }, faceDesign: W_OVAL },
    on: [{ kind: 'top', colour: 0xd9d3c6, sleeve: 0.38, neck: 0.44 }, { kind: 'shoes', colour: 0x4e2b22, hem: 0.12 }],
    hung: [{ kind: 'skirt', length: 0.60, wide: 1.9, look: { colours: [0x763042] } }],
  },
  {
    id: 'woman2',
    label: 'Nadia (heart, straight tucked)',
    xStand: -0.55,
    build: { feminine: 1.0, height: 1.71, weight: -0.5 },
    tone: 'brown',
    hairStyle: 'straight',
    farHairStyle: 'long',
    hairHex: 0x1e130e,
    irisHex: 0x3b2210,
    partX: 0.008,
    isMale: false,
    age: 32,
    freckles: 0.28,
    stubble: 0,
    identity: { feminine: 1.05, weight: -0.40, shape: { 20: -0.35, 21: 0.72, 22: -1.1, 23: 2.35, 24: -1.25, 26: -0.8, 28: 0.52, 30: 1.3, 34: -0.6, 38: 1.4 }, faceDesign: W_HEART },
    on: [{ kind: 'top', colour: 0x3c4b3f, sleeve: 0.92, thick: 0.009, neck: 0.44 }, { kind: 'shoes', colour: 0x201f1d, hem: 0.24 }],
    hung: [{ kind: 'skirt', length: 0.68, wide: 1.45, look: { colours: [0x6b5a40, 0x3d4839], pattern: 'checks', count: 12 } }, { kind: 'scarf', length: 1.65, look: { colours: [0xc69e42], pattern: 'plain' } }],
  },
  {
    id: 'man1',
    label: 'Daniel (classic, side-part crop)',
    xStand: 0.55,
    build: { feminine: -0.9, height: 1.81 },
    tone: 'light',
    hairStyle: 'short',
    farHairStyle: 'parted',
    hairHex: 0x2e1f15,
    irisHex: 0x43627d,
    partX: -0.028,
    isMale: true,
    age: 34,
    freckles: 0.18,
    stubble: 0.65,
    identity: { feminine: -0.85, weight: -0.15, shape: { 20: 0.15, 21: 0.8, 22: 0.4, 23: 0.6, 24: -1.1, 29: -0.5, 32: -0.4, 34: 0.8 }, faceDesign: M_CLASSIC },
    on: [{ kind: 'bottom', colour: 0x4d463b }, { kind: 'shoes', colour: 0x1e1b18, hem: 0.12 }, { kind: 'top', colour: 0x3f4c3d, thick: 0.008, sleeve: 1, hem: 0.03, neck: 0.56 }, { kind: 'belt', colour: 0x2a231a }],
    hung: [{ kind: 'coat', length: 0.60, look: { colours: [0x3f4c3d] } }],
  },
  {
    id: 'man2',
    label: 'Marcus (broad, short fade)',
    xStand: 1.65,
    build: { feminine: -0.85, height: 1.78, weight: 0.45 },
    tone: 'dark',
    hairStyle: 'short',
    farHairStyle: 'parted',
    hairHex: 0x15100d,
    irisHex: 0x29180e,
    partX: -0.026,
    isMale: true,
    age: 38,
    freckles: 0.10,
    stubble: 0.60,
    identity: { feminine: -0.95, weight: 0.25, shape: { 20: 0.75, 21: -0.8, 22: -1.0, 23: -0.9, 24: 1.1, 26: 0.8, 29: 0.8, 32: 0.9 }, faceDesign: M_BROAD },
    on: [{ kind: 'bottom', colour: 0x262930 }, { kind: 'shoes', colour: 0x18181a, hem: 0.12 }, { kind: 'top', colour: 0x27324a, thick: 0.008, sleeve: 1, hem: 0.03, neck: 0.56 }, { kind: 'belt', colour: 0x181a20 }],
    hung: [{ kind: 'coat', length: 0.72, wide: 1.35, look: { colours: [0x27324a] } }, { kind: 'scarf', look: { colours: [0x9e3e30, 0xd8cdb2] } }],
  },
];

interface CastSpec {
  id: string;
  label: string;
  shortLabel: string;
  row: 0 | 1;
  col: number;
  tone: SkinToneId;
  hairStyle: HairStyle;
  hairHex: number;
  irisHex: number;
  shirtHex: number;
  partX: number;
  isMale: boolean;
  age: number;
  freckles: number;
  stubble: number;
  identity: MhrHeadIdentity;
}

// 4 distinct attractive grown women (25–52, 4 cuts from owner note) + 4 handsome men (26–56).
const CAST8_SPECS: CastSpec[] = [
  { id: 'w1', label: 'Claire (28, oval, long waves)', shortLabel: 'Claire', row: 0, col: 0, tone: 'light', hairStyle: 'long', hairHex: 0x522a18, irisHex: 0x4f6848, shirtHex: 0x546368, partX: 0.0, isMale: false, age: 28, freckles: 0.56, stubble: 0, identity: SPECS[0].identity },
  { id: 'w2', label: 'Nadia (32, heart, straight)', shortLabel: 'Nadia', row: 0, col: 1, tone: 'brown', hairStyle: 'straight', hairHex: 0x3b261b, irisHex: 0x3b2210, shirtHex: 0xdad3c8, partX: 0.008, isMale: false, age: 32, freckles: 0.28, stubble: 0, identity: SPECS[1].identity },
  { id: 'w3', label: 'Hannah (25, soft heart, curls)', shortLabel: 'Hannah', row: 0, col: 2, tone: 'light', hairStyle: 'curls', hairHex: 0x7b562e, irisHex: 0x436a88, shirtHex: 0x3c4b62, partX: 0.004, isMale: false, age: 25, freckles: 0.68, stubble: 0, identity: { feminine: 1.0, weight: -0.22, shape: { 20: -0.1, 21: 1.0, 22: 0.7, 23: -0.85, 24: -1.4, 25: 0.6, 28: 0.35, 29: -0.6, 32: -0.5, 36: 0.8 }, faceDesign: W_ROUND } },
  { id: 'w4', label: 'Elena (52, diamond, swept back)', shortLabel: 'Elena', row: 0, col: 3, tone: 'brown', hairStyle: 'swept', hairHex: 0x5c3e2e, irisHex: 0x593a20, shirtHex: 0x7c5850, partX: 0.0, isMale: false, age: 52, freckles: 0.32, stubble: 0, identity: { feminine: 1.0, weight: -0.35, shape: { 20: -0.15, 21: 0.95, 22: 0.2, 23: 0.15, 24: -1.15, 27: 0.85, 30: 0.9, 32: -0.65, 34: 0.45 }, faceDesign: W_DIAMOND } },
  { id: 'm1', label: 'Daniel (34, classic)', shortLabel: 'Daniel', row: 1, col: 0, tone: 'light', hairStyle: 'short', hairHex: 0x2e1f15, irisHex: 0x43627d, shirtHex: 0x343c44, partX: -0.028, isMale: true, age: 34, freckles: 0.18, stubble: 0.65, identity: SPECS[2].identity },
  { id: 'm2', label: 'Marcus (38, broad)', shortLabel: 'Marcus', row: 1, col: 1, tone: 'dark', hairStyle: 'short', hairHex: 0x15100d, irisHex: 0x29180e, shirtHex: 0x414d43, partX: -0.026, isMale: true, age: 38, freckles: 0.10, stubble: 0.60, identity: SPECS[3].identity },
  { id: 'm3', label: 'Leo (26, lean angular)', shortLabel: 'Leo', row: 1, col: 2, tone: 'brown', hairStyle: 'short', hairHex: 0x221610, irisHex: 0x624f2f, shirtHex: 0x2f3b52, partX: 0.024, isMale: true, age: 26, freckles: 0.16, stubble: 0.38, identity: { feminine: -0.75, weight: -0.80, shape: { 20: -0.75, 21: 1.4, 22: 0.8, 23: 1.7, 24: -1.6, 30: 1.6, 34: 1.4, 38: 1.1 }, faceDesign: M_LEAN } },
  { id: 'm4', label: 'Arthur (56, mature)', shortLabel: 'Arthur', row: 1, col: 3, tone: 'light', hairStyle: 'short', hairHex: 0x6b6a67, irisHex: 0x486276, shirtHex: 0x706c64, partX: -0.024, isMale: true, age: 56, freckles: 0.30, stubble: 0.52, identity: { feminine: -0.90, weight: 0.35, shape: { 20: 0.95, 21: 0.3, 22: 0.5, 23: -1.1, 24: -0.6, 25: -0.8, 28: 0.9, 32: 0.6, 36: -1.2 }, faceDesign: M_MATURE } },
];

interface HairSwayBundle {
  sim: StrandHairSim;
  tex: THREE.DataTexture;
  halfData: Uint16Array;
  roots: Float32Array;
  colliders: HairColliders;
}

function buildLongHairSway(headSnap: (dir: THREE.Vector3) => THREE.Vector3): HairSwayBundle {
  const rootsMeta: ScalpRoot[] = [];
  const rootsArr = new Float32Array(128 * 3);
  const d = new THREE.Vector3();
  const golden = 2.399963229728653;
  for (let i = 0; i < 128; i++) {
    const t = (i + 0.5) / 128;
    const el = Math.asin(Math.max(-0.42, Math.min(0.99, -0.35 + t * 1.34)));
    const az = ((i * golden) % (Math.PI * 2)) - Math.PI;
    d.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const p = headSnap(d);
    rootsMeta.push({ pos: [p.x, p.y, p.z], normal: [d.x, d.y, d.z], az, el });
    rootsArr[i * 3] = p.x; rootsArr[i * 3 + 1] = p.y; rootsArr[i * 3 + 2] = p.z;
  }
  const hairSim = new StrandHairSim(rootsMeta, { cut: 'long', guideCount: 128, segments: 6, seed: 1337, feminine: true });
  const halfData = new Uint16Array(128 * 4);
  const tex = new THREE.DataTexture(halfData, 128, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  const colliders: HairColliders = {
    head: { center: [0, 0.015, 0.016], radii: [0.076, 0.098, 0.092] },
    neck: { a: [0, -0.075, 0.0], b: [0, -0.18, -0.005], radius: 0.062 },
    chest: { a: [0, -0.22, -0.01], b: [0, -0.36, -0.01], radius: 0.125 },
    shoulders: [
      { a: [-0.07, -0.18, -0.01], b: [-0.20, -0.22, -0.01], radius: 0.068 },
      { a: [0.07, -0.18, -0.01], b: [0.20, -0.22, -0.01], radius: 0.068 },
    ],
  };
  return { sim: hairSim, tex, halfData, roots: rootsArr, colliders };
}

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
  exprBank: GpuExpressionBankHandle;
  faceCtrl: LiveFaceController;
  hairSway: HairSwayBundle | null;
  detailTex: THREE.DataTexture;
  uCloseHeadOn: N;
  headYaw: number;
  headPitch: number;
  angle: number;
  usingClose: boolean;
  kmHex: number;
  baseChestQ: THREE.Quaternion;
  baseArmLQ: THREE.Quaternion;
  baseArmRQ: THREE.Quaternion;
}

const tmpHeadMat = new THREE.Matrix4();
const tmpInv = new THREE.Matrix4();
const tmpHeadWorldPos = new THREE.Vector3();
const tmpHeadWorldQuat = new THREE.Quaternion();
const tmpHeadInvQuat = new THREE.Quaternion();
const tmpHeadScale = new THREE.Vector3();
const tmpVec = new THREE.Vector3();
const tmpDir = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const ahead = new THREE.Vector3(0, 0, 1);
const sideways = new THREE.Quaternion();

const castMode = query.get('cast') === '4' ? '4' : '8';
let castHairOn = query.get('hair') !== '0';
let castMood: LiveExpressionMood = 'neutral';
let makeupVal = 0.12;
let browsVal = 1.0;
let lashesVal = 1.0;

const people: PersonRuntime[] = castMode === '8' ? [] : SPECS.map((sp, i) => {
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
  // Hide bare body neck strictly below the snug shirt collar (eliminates sky gaps & throat cut line!).
  const { mat: bodyMat, uCloseHeadOn } = makeMatchedBodyMaterial(kmRgb, !small, neckHeight - 0.018);
  const skin = new MeasuredSkin(person, of, bodyMat, {
    skin: kmHex,
    clothes: sp.on,
    under: sp.hung.some((h) => h.kind === 'skirt') ? 0.24 : 0,
    face: farFace,
  });

  // Build MHR close-up head + Job 187 RGBA8 detail map + Job 188 8-slot GPU expression bank!
  const mhrBundle = mhrModel.buildHeadBundle(sp.identity);
  const headData = mhrBundle.data;
  const restPos = (headData.skinGeometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
  const exprBank = createGpuExpressionBank(mhrModel, restPos);
  const detailBaked = bakeSkinDetailTexture({
    size: small ? 512 : 1024,
    seed: 1701 + i * 331,
    isMale: sp.isMale,
  });
  const isMan1 = sp.id === 'man1';
  const closeSkinMats = createCloseSkinMaterials({
    tone: sp.tone,
    useCellularWgsl: isWebGpu && !small,
    useMhrRegions: true,
    lightDir: keyDir,
    lightColor: keyColor,
    detailTex: detailBaked.texture,
    age: sp.age,
    freckles: sp.freckles,
    stubble: sp.stubble,
    exprBank,
    neckCutMm: sp.id === 'man2' ? 190 : isMan1 ? 186 : 182,
    neckRadiusMm: sp.id === 'man2' ? 70 : isMan1 ? 66 : 62,
  });

  // Long hair sway ONLY on High/Ultra (`!small`) — Phone disables hair simulation!
  const hairSway = !small && sp.hairStyle === 'long' ? buildLongHairSway(headData.snapToSkin) : null;

  const closeMount = new THREE.Group();
  closeMount.name = `close-head-${sp.id}`;
  closeMount.matrixAutoUpdate = false;
  const headMesh = new THREE.Mesh(headData.skinGeometry, closeSkinMats.material);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headMesh.frustumCulled = false; // animated GPU expression verts
  const closeEyes = createOpticalEyes(headData.leftEye, headData.rightEye, sp.irisHex);
  closeEyes.setLight(keyDir, keyColor);
  const closeHair = createFineHair(headData, {
    tier: hairTier,
    style: sp.hairStyle,
    isMale: sp.isMale,
    partX: sp.partX,
    browScale: 1.0,
    brows: browsVal,
    lashes: lashesVal,
    makeup: sp.isMale ? 0.0 : makeupVal,
    hairHex: sp.hairHex,
    lightDir: keyDir,
    lightColor: keyColor,
    mhrMode: true,
    exprBank,
    swayTex: hairSway?.tex,
    guideRoots: hairSway?.roots,
  });
  closeMount.add(headMesh, closeEyes.group, closeHair.group);
  scene.add(closeMount);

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

  const faceCtrl = new LiveFaceController(i + 1);
  // Pre-seed expression bank with natural idle blink slot so 0 hitches happen on first blink!
  exprBank.applyWeights({ eyesClosed_L: 0, eyesClosed_R: 0 });
  const initStand = play('Idle');
  const initWalk = play('Walk');
  initStand.setEffectiveWeight(1);
  initWalk.setEffectiveWeight(0);
  mixer.update(0);

  return {
    spec: sp,
    group,
    rig,
    skin,
    mixer,
    acts: { stand: initStand, walk: initWalk },
    clothes,
    motion: new FaceMotion(i + 1),
    closeMount,
    closeAlign,
    closeHair,
    closeEyes,
    closeSkinMats,
    exprBank,
    faceCtrl,
    hairSway,
    detailTex: detailBaked.texture,
    uCloseHeadOn,
    headYaw: 0,
    headPitch: 0,
    angle: (i / SPECS.length) * Math.PI * 2,
    usingClose: true,
    kmHex,
    baseChestQ: rig.bones.chest.quaternion.clone(),
    baseArmLQ: rig.bones.upperArmL.quaternion.clone(),
    baseArmRQ: rig.bones.upperArmR.quaternion.clone(),
  };
});

interface CastBustRuntime {
  spec: CastSpec;
  group: THREE.Group;
  hair: ReturnType<typeof createFineHair>;
  eyes: ReturnType<typeof createOpticalEyes>;
  skinMats: ReturnType<typeof createCloseSkinMaterials>;
  exprBank: GpuExpressionBankHandle;
  teeth: ReturnType<typeof buildSmileTeeth>;
  shirt: PlainShirtHandle;
}

const castBusts: CastBustRuntime[] = castMode !== '8' ? [] : CAST8_SPECS.map((sp, i) => {
  const mhrBundle = mhrModel.buildHeadBundle(sp.identity);
  const headData = mhrBundle.data;
  const restPos = (headData.skinGeometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
  const exprBank = createGpuExpressionBank(mhrModel, restPos);
  exprBank.applyWeights(LIVE_EXPRESSION_PRESETS.neutral);
  const detailBaked = bakeSkinDetailTexture({
    size: small ? 512 : 1024,
    seed: 2101 + i * 257,
    isMale: sp.isMale,
  });
  const skinMats = createCloseSkinMaterials({
    tone: sp.tone,
    useCellularWgsl: isWebGpu && !small,
    useMhrRegions: true,
    lightDir: keyDir,
    lightColor: keyColor,
    detailTex: detailBaked.texture,
    age: sp.age,
    freckles: sp.freckles,
    stubble: sp.stubble,
    makeup: sp.isMale ? 0.0 : makeupVal,
    exprBank,
  });
  const group = new THREE.Group();
  group.name = `cast-${sp.id}`;
  group.position.set((sp.col - 1.5) * 0.44, sp.row === 0 ? 1.88 : 0.92, 0);
  const headMesh = new THREE.Mesh(headData.skinGeometry, skinMats.material);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headMesh.frustumCulled = false;
  const eyes = createOpticalEyes(headData.leftEye, headData.rightEye, sp.irisHex);
  eyes.setLight(keyDir, keyColor);
  const teeth = buildSmileTeeth(mhrBundle.mouthCenter);
  const shirt = buildPlainShirt(headData.skinGeometry, {
    color: sp.shirtHex,
    isMale: sp.isMale,
    neckline: sp.isMale ? 'open' : 'scoop',
    shoulderSlim: sp.isMale ? 0.95 : 0.85,
  });
  const hair = createFineHair(headData, {
    tier: hairTier,
    style: sp.hairStyle,
    isMale: sp.isMale,
    partX: sp.partX,
    browScale: 1.0,
    brows: browsVal,
    lashes: lashesVal,
    makeup: sp.isMale ? 0.0 : makeupVal,
    hairHex: sp.hairHex,
    lightDir: keyDir,
    lightColor: keyColor,
    mhrMode: true,
    exprBank,
  });
  hair.group.visible = castHairOn;
  group.add(headMesh, teeth.group, eyes.group, shirt.group, hair.group);
  scene.add(group);
  return { spec: sp, group, hair, eyes, skinMats, exprBank, teeth, shirt };
});
if (castMode === '8') {
  floor.visible = false;
  clothView.mesh.visible = false;
  farFaces.mesh.visible = false;
}

type Pace = 'stand' | 'walk';
type LodMode = 'auto' | 'near' | 'far';
let pace: Pace = query.get('pace') === 'walk' ? 'walk' : 'stand';
let lodMode: LodMode = query.get('lod') === 'near' ? 'near' : query.get('lod') === 'far' ? 'far' : 'auto';
let speed = pace === 'walk' ? WALK : 0;
let wind = Number(query.get('wind') ?? 0.0);
let yaw = 0.0;
let pitch = 0.04;
let far = Number(query.get('dist') ?? 3.6);
let focusIdx = -1;
let forcedHeadYaw: number | null = null;
let explicitBlink = -1;
let lastExprCpuMs = 0;
let lastHairSimCpuMs = 0;
let simTime = 0;
const target = new THREE.Vector3(0, 1.40, 0);
// 85 mm full-frame portrait lens (~16.07° vertical FOV) at 1.65 m — flattering natural proportions!
const PORTRAIT_FOV_85MM = (2 * Math.atan(24 / (2 * 85)) * 180) / Math.PI;
const camera = new THREE.PerspectiveCamera(castMode === '8' ? PORTRAIT_FOV_85MM : (small ? 36 : 24), innerWidth / innerHeight, 0.05, 80);

function setViewPreset(name: string): void {
  if (castMode === '8') {
    focusIdx = -1;
    yaw = 0.0; pitch = 0.0;
    const m = /^cast_([0-7])_(front|3q|side)$/.exec(name);
    if (m) {
      const idx = Number(m[1]);
      const bust = castBusts[idx];
      if (bust) {
        castBusts.forEach((b, k) => { b.group.visible = k === idx; });
        yaw = m[2] === '3q' ? 0.56 : m[2] === 'side' ? 1.48 : 0.0;
        pitch = 0.02;
        far = 1.28;
        target.set(bust.group.position.x, bust.group.position.y - 0.042, 0.02);
        return;
      }
    }
    if (name === 'cast_all') {
      castBusts.forEach((b) => { b.group.visible = true; });
      far = 6.2; target.set(0, 1.34, 0.06);
      return;
    }
    if (name === 'cast_women') {
      castBusts.forEach((b, k) => { b.group.visible = k < 4; });
      far = 3.8; target.set(0, 1.82, 0.06);
      return;
    }
    if (name === 'cast_men') {
      castBusts.forEach((b, k) => { b.group.visible = k >= 4; });
      far = 3.8; target.set(0, 0.86, 0.06);
      return;
    }
    // Default landing view: Claire 85 mm portrait at 1.28 m!
    const hero = castBusts[0];
    if (hero) {
      castBusts.forEach((b, k) => { b.group.visible = k === 0; });
      yaw = 0.0; pitch = 0.02; far = 1.28;
      target.set(hero.group.position.x, hero.group.position.y - 0.042, 0.02);
    }
    return;
  }
  if (name === 'lineup') {
    focusIdx = -1; pace = 'stand'; lodMode = 'auto';
    yaw = 0.0; pitch = 0.04; far = small ? 8.4 : 4.2;
    target.set(0, 0.96, 0);
  } else if (name === 'walk') {
    focusIdx = -1; pace = 'walk'; lodMode = 'auto';
    yaw = 0.25; pitch = 0.08; far = small ? 7.6 : 6.2;
    target.set(0, 0.96, 0);
  } else if (name === 'woman1_front') {
    focusIdx = 0; pace = 'stand'; lodMode = 'near';
    yaw = 0.0; pitch = 0.02; far = 0.64;
    target.set(people[0].group.position.x, 1.54, people[0].group.position.z);
  } else if (name === 'woman1_1m') {
    focusIdx = 0; pace = 'stand'; lodMode = 'near';
    yaw = 0.08; pitch = 0.02; far = 1.00;
    target.set(people[0].group.position.x, 1.53, people[0].group.position.z);
  } else if (name === 'woman1_eyes') {
    focusIdx = 0; pace = 'stand'; lodMode = 'near';
    yaw = 0.0; pitch = 0.01; far = 0.34;
    target.set(people[0].group.position.x, 1.56, people[0].group.position.z);
  } else if (name === 'woman2_front') {
    focusIdx = 1; pace = 'stand'; lodMode = 'near';
    yaw = 0.08; pitch = 0.04; far = 0.64;
    target.set(people[1].group.position.x, 1.57, people[1].group.position.z);
  } else if (name === 'woman2_3quarter') {
    focusIdx = 1; pace = 'stand'; lodMode = 'near';
    yaw = 0.92; pitch = 0.04; far = 0.72;
    target.set(people[1].group.position.x, 1.56, people[1].group.position.z);
  } else if (name === 'woman1_3quarter') {
    focusIdx = 0; pace = 'stand'; lodMode = 'near';
    yaw = 0.42; pitch = 0.03; far = 0.72;
    target.set(people[0].group.position.x, 1.52, people[0].group.position.z);
  } else if (name === 'woman1_neck') {
    focusIdx = 0; pace = 'stand'; lodMode = 'near';
    yaw = 0.16; pitch = 0.02; far = 0.95;
    target.set(people[0].group.position.x, 1.38, people[0].group.position.z);
  } else if (name === 'woman1_back') {
    focusIdx = 0; pace = 'stand'; lodMode = 'near';
    yaw = Math.PI; pitch = 0.02; far = 0.76;
    target.set(people[0].group.position.x, 1.48, people[0].group.position.z);
  } else if (name === 'man1_front') {
    focusIdx = 2; pace = 'stand'; lodMode = 'near';
    yaw = 0.20; pitch = 0.03; far = 0.62;
    target.set(people[2].group.position.x, 1.66, people[2].group.position.z);
  } else if (name === 'man1_back') {
    focusIdx = 2; pace = 'stand'; lodMode = 'near';
    yaw = Math.PI; pitch = -0.02; far = 0.62;
    target.set(people[2].group.position.x, 1.65, people[2].group.position.z);
  } else if (name === 'phone_near') {
    focusIdx = 0; pace = 'stand'; lodMode = 'auto';
    yaw = 0.0; pitch = 0.02; far = 0.68;
    target.set(people[0].group.position.x, 1.54, people[0].group.position.z);
  }
}

function updateCamera(): void {
  const aspectPad = small && innerWidth < innerHeight ? Math.min(1.38, 0.65 / (innerWidth / innerHeight)) : Math.max(1, 1.35 / Math.min(1.35, innerWidth / innerHeight));
  const useFar = focusIdx >= 0 && far > 1.2 ? far : far * (focusIdx < 0 ? aspectPad : 1.0);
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
  if (castMode === '8') {
    for (const c of castBusts) c.hair.setPixelScale(THREE.MathUtils.degToRad(camera.fov), innerHeight);
    return;
  }
  simTime += dt;
  const want = pace === 'walk' ? WALK : 0;
  speed = forceSnap ? want : speed + Math.min(2.6 * dt, Math.max(-2.6 * dt, want - speed));
  const wWalk = Math.min(1, speed / WALK);

  // Enforce Phone rule: strictly at most 1 close head near (closest within 6.0 m)!
  let phoneBestIdx = -1;
  if (small && lodMode === 'auto') {
    let bestDist = LOD_SWITCH_M;
    for (let i = 0; i < people.length; i++) {
      tmpVec.set(people[i].group.position.x, 1.55, people[i].group.position.z);
      const d = camera.position.distanceTo(tmpVec);
      if (d < bestDist) { bestDist = d; phoneBestIdx = i; }
    }
  }

  let exprCpu = 0;
  let hairSimCpu = 0;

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
    p.rig.bones.chest.quaternion.copy(p.baseChestQ);
    p.rig.bones.upperArmL.quaternion.copy(p.baseArmLQ);
    p.rig.bones.upperArmR.quaternion.copy(p.baseArmRQ);
    p.rig.bones.neck.quaternion.identity();
    p.rig.bones.head.quaternion.identity();
    p.mixer.update(dt);

    // Arms stay clear of hanging skirts.
    const out = (p.clothes.armsOut ?? 0) + (p.spec.id === 'woman1' ? 0.085 : 0);
    p.rig.bones.upperArmL.quaternion.premultiply(sideways.setFromAxisAngle(ahead, out));
    p.rig.bones.upperArmR.quaternion.premultiply(sideways.setFromAxisAngle(ahead, -out));

    // Compute look-at target angle in body-local space.
    p.group.updateMatrixWorld(true);
    tmpVec.set(0, p.spec.build.height ? p.spec.build.height - 0.14 : 1.56, 0).applyMatrix4(p.group.matrixWorld);
    tmpDir.copy(camera.position).sub(tmpVec);
    tmpInv.copy(p.group.matrixWorld).invert();
    tmpDir.transformDirection(tmpInv);
    const lookFront = tmpDir.z > -0.15;
    const rawGoalYaw = lookFront ? Math.max(-0.56, Math.min(0.56, Math.atan2(tmpDir.x, Math.max(0.25, tmpDir.z)))) : 0;
    const goalYaw = (i === 0 && forcedHeadYaw !== null) ? forcedHeadYaw : rawGoalYaw;
    const goalPitch = lookFront ? Math.max(-0.22, Math.min(0.22, -Math.atan2(tmpDir.y, Math.hypot(tmpDir.x, tmpDir.z)))) : 0;

    // Live facial controller: saccades + lid-follow + delayed head turn + breathing + asymmetric expressions!
    const tE0 = performance.now();
    const useClose = lodMode === 'near' ? true
      : lodMode === 'far' ? false
        : small ? (i === phoneBestIdx)
          : (camera.position.distanceTo(tmpVec) < LOD_SWITCH_M);
    const f = p.faceCtrl.step(forceSnap ? 0 : dt, goalYaw, goalPitch, i === 0 ? explicitBlink : -1);
    p.headYaw = f.headLagYaw;
    p.headPitch = f.headLagPitch;

    // Breathing in chest/shoulders + subtle neck counter-pitch so gaze locks steadily!
    tmpQuat.setFromEuler(tmpEuler.set(f.breathChestPitch, 0, 0));
    p.rig.bones.chest.quaternion.multiply(tmpQuat);
    const baseNeckQ = p.rig.bones.neck.quaternion.clone();
    const baseHeadQ = p.rig.bones.head.quaternion.clone();
    tmpQuat.setFromEuler(tmpEuler.set(p.headPitch * 0.4 - f.breathChestPitch * 0.45, p.headYaw * 0.4, 0));
    p.rig.bones.neck.quaternion.copy(baseNeckQ).multiply(tmpQuat);
    tmpQuat.setFromEuler(tmpEuler.set(p.headPitch * 0.6 - f.breathChestPitch * 0.55, p.headYaw * 0.6, 0));
    p.rig.bones.head.quaternion.copy(baseHeadQ).multiply(tmpQuat);

    if (useClose) {
      p.exprBank.applyWeights(f.weights);
      p.closeSkinMats.setExpressionWrinkles(f.smileWrinkle, f.browRaiseWrinkle);
      p.closeEyes.setGaze(f.eyeYaw, f.eyePitch);
    }
    exprCpu += performance.now() - tE0;

    p.group.updateMatrixWorld(true);
    p.skin.take(p.rig.bones);
    p.clothes.follow();

    p.motion.look(camera.position);
    p.motion.update(dt, p.skin.face!, p.skin.face!.matrix);
    tmpHeadMat.copy(p.skin.face!.matrix).multiply(tmpInv.copy(p.skin.face!.fit).invert());
    p.closeMount.matrix.multiplyMatrices(tmpHeadMat, p.closeAlign);
    p.closeMount.matrixWorldNeedsUpdate = true;

    p.usingClose = useClose;
    p.uCloseHeadOn.value = useClose ? 1.0 : 0.0;
    p.closeMount.visible = useClose;
    p.skin.face!.visible = !useClose;
    p.closeHair.setPixelScale(THREE.MathUtils.degToRad(camera.fov), innerHeight);

    // 128 guide-strand long hair sway (High only, sleeps to 0.00 ms when still!).
    if (p.hairSway && useClose) {
      const tH0 = performance.now();
      p.closeMount.matrix.decompose(tmpHeadWorldPos, tmpHeadWorldQuat, tmpHeadScale);
      const hp: [number, number, number] = [tmpHeadWorldPos.x, tmpHeadWorldPos.y, tmpHeadWorldPos.z];
      const hq: [number, number, number, number] = [tmpHeadWorldQuat.x, tmpHeadWorldQuat.y, tmpHeadWorldQuat.z, tmpHeadWorldQuat.w];
      if (forceSnap && p.hairSway.sim.guides.length > 0 && simTime < 0.05) {
        p.hairSway.sim.reset(hp, hq);
      }
      // Convert colliders to head-world space so hair rests softly against head, neck & shoulders!
      const worldColliders: HairColliders = {
        head: { center: [hp[0], hp[1] + 0.015, hp[2] + 0.016], radii: p.hairSway.colliders.head.radii },
        neck: { a: [hp[0], hp[1] - 0.075, hp[2]], b: [hp[0], hp[1] - 0.18, hp[2] - 0.005], radius: p.hairSway.colliders.neck.radius },
        chest: { a: [hp[0], hp[1] - 0.22, hp[2] - 0.01], b: [hp[0], hp[1] - 0.36, hp[2] - 0.01], radius: p.hairSway.colliders.chest.radius },
        shoulders: [
          { a: [hp[0] - 0.07, hp[1] - 0.18, hp[2] - 0.01], b: [hp[0] - 0.20, hp[1] - 0.22, hp[2] - 0.01], radius: 0.068 },
          { a: [hp[0] + 0.07, hp[1] - 0.18, hp[2] - 0.01], b: [hp[0] + 0.20, hp[1] - 0.22, hp[2] - 0.01], radius: 0.068 },
        ],
      };
      const windVec: [number, number, number] = [wind * 0.72, 0, wind * 0.25];
      p.hairSway.sim.step(Math.max(0.001, dt), hp, hq, worldColliders, windVec, 0, simTime);
      if (!p.hairSway.sim.isResting) {
        tmpHeadInvQuat.copy(tmpHeadWorldQuat).invert();
        const S = p.hairSway.sim.segments;
        for (let g = 0; g < p.hairSway.sim.guideCount; g++) {
          const tipO = (g * S + (S - 1)) * 3;
          // Current simulated tip in head-local space minus rest local tip -> smooth sway offset!
          tmpVec.set(
            p.hairSway.sim.pos[tipO] - hp[0],
            p.hairSway.sim.pos[tipO + 1] - hp[1],
            p.hairSway.sim.pos[tipO + 2] - hp[2],
          ).applyQuaternion(tmpHeadInvQuat);
          const dx = Math.max(-0.12, Math.min(0.12, (tmpVec.x - p.hairSway.sim.restLocal[tipO]) * 0.55));
          const dy = Math.max(-0.06, Math.min(0.06, (tmpVec.y - p.hairSway.sim.restLocal[tipO + 1]) * 0.25));
          const dz = Math.max(-0.12, Math.min(0.12, (tmpVec.z - p.hairSway.sim.restLocal[tipO + 2]) * 0.55));
          p.hairSway.halfData[g * 4] = THREE.DataUtils.toHalfFloat(dx);
          p.hairSway.halfData[g * 4 + 1] = THREE.DataUtils.toHalfFloat(dy);
          p.hairSway.halfData[g * 4 + 2] = THREE.DataUtils.toHalfFloat(dz);
        }
        p.hairSway.tex.needsUpdate = true;
      }
      hairSimCpu += performance.now() - tH0;
    }
  }
  lastExprCpuMs = exprCpu;
  lastHairSimCpuMs = hairSimCpu;
  farFaces.update();
  sim.setWind(wind * 0.75, wind * 0.55);
  sim.update(dt);
  clothView.update(dt, camera);
}

setViewPreset(query.get('view') ?? 'lineup');
updateCamera();
sim.setWind(wind * 0.5, wind * 0.35);
stepPeople(0, true);
for (let s = 0; s < 36; s++) {
  sim.update(1 / 30);
  clothView.update(1 / 30, camera);
}

const applyMoodAll = (m: LiveExpressionMood) => {
  castMood = m;
  for (const p of people) p.faceCtrl.setMood(m, null);
  const w = LIVE_EXPRESSION_PRESETS[m];
  for (const c of castBusts) {
    c.exprBank.applyWeights(w);
    c.skinMats.setExpressionWrinkles(m === 'smile' ? 0.85 : 0, m === 'surprise' ? 0.85 : 0);
    c.teeth.setSmileOpen(m === 'smile' ? 1.0 : 0.0);
  }
};
const setBackdrop = (kind: keyof typeof BACKDROPS) => {
  const hex = BACKDROPS[kind];
  (scene.background as THREE.Color).setHex(hex);
  backdropMat.color.setHex(hex);
};
const applyBrows = (v: number) => {
  browsVal = v;
  for (const p of people) p.closeHair.setBrows(v);
  for (const c of castBusts) c.hair.setBrows(v);
};
const applyLashes = (v: number) => {
  lashesVal = v;
  for (const p of people) p.closeHair.setLashes(v);
  for (const c of castBusts) c.hair.setLashes(v);
};
const applyMakeup = (v: number) => {
  makeupVal = v;
  for (const p of people) {
    const mv = p.spec.isMale ? 0.0 : v;
    p.closeSkinMats.setMakeup(mv); p.closeHair.setMakeup(mv);
  }
  for (const c of castBusts) {
    const mv = c.spec.isMale ? 0.0 : v;
    c.skinMats.setMakeup(mv); c.hair.setMakeup(mv);
  }
};

const lab = createLab('people-1', [
  ...(castMode === '8'
    ? [
      { kind: 'buttons' as const, label: 'Person', buttons: [
        ...CAST8_SPECS.map((sp, idx) => ({ id: sp.id, label: sp.shortLabel, onClick: () => { setViewPreset(`cast_${idx}_front`); updateCamera(); } })),
        { id: 'all', label: 'All 8', onClick: () => { setViewPreset('cast_all'); updateCamera(); } },
      ] },
      { kind: 'buttons' as const, label: 'Hair', buttons: [
        { id: 'with', label: 'With hair', onClick: () => { castHairOn = true; for (const c of castBusts) c.hair.group.visible = true; } },
        { id: 'bare', label: 'Bare', onClick: () => { castHairOn = false; for (const c of castBusts) c.hair.group.visible = false; } },
      ] },
    ]
    : [
      { kind: 'buttons' as const, label: 'Pace', buttons: [{ id: 'stand', label: 'Stand', onClick: () => { pace = 'stand'; } }, { id: 'walk', label: 'Walk', onClick: () => { pace = 'walk'; } }] },
    ]),
  { kind: 'buttons' as const, label: 'Expression', buttons: (['neutral', 'smile', 'surprise', 'worry', 'squint'] as const).map((m) => ({
    id: m, label: m[0].toUpperCase() + m.slice(1), onClick: () => applyMoodAll(m),
  })) },
  { kind: 'buttons' as const, label: 'Backdrop', buttons: [
    { id: 'cream', label: 'Cream', onClick: () => setBackdrop('cream') },
    { id: 'white', label: 'White', onClick: () => setBackdrop('white') },
    { id: 'pink', label: 'Dusty pink', onClick: () => setBackdrop('pink') },
  ] },
  { kind: 'slider', id: 'age', label: 'Age', min: 25, max: 70, step: 1, value: 28, unit: ' y', onInput: (v) => {
    for (const p of people) p.closeSkinMats.setAge(v);
    for (const c of castBusts) c.skinMats.setAge(v);
  } },
  { kind: 'slider', id: 'freckles', label: 'Freckles', min: 0, max: 1, step: 0.05, value: 0.50, onInput: (v) => {
    for (const p of people) p.closeSkinMats.setFreckles(v);
    for (const c of castBusts) c.skinMats.setFreckles(v);
  } },
  { kind: 'slider', id: 'brows', label: 'Brows', min: 0.3, max: 1.5, step: 0.05, value: 1.0, onInput: applyBrows },
  { kind: 'slider', id: 'lashes', label: 'Lashes', min: 0.3, max: 1.5, step: 0.05, value: 1.0, onInput: applyLashes },
  { kind: 'slider', id: 'makeup', label: 'Makeup', min: 0, max: 1, step: 0.05, value: 0.12, onInput: applyMakeup },
  { kind: 'slider', id: 'wind', label: 'Wind', min: 0, max: 12, step: 0.5, value: wind, unit: ' m/s', onInput: (v) => { wind = v; } },
], { tier: rawTier });
lab.setBackend(info.backendName);

const ptrs = new Map<number, { x: number; y: number }>();
canvas.addEventListener('pointerdown', (e) => { ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  const f = ptrs.get(e.pointerId); if (!f) return;
  yaw -= (e.clientX - f.x) * 0.006;
  pitch = Math.min(1.2, Math.max(-0.25, pitch + (e.clientY - f.y) * 0.005));
  f.x = e.clientX; f.y = e.clientY;
});
for (const ev of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(ev, (e) => { ptrs.delete(e.pointerId); });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); far = Math.min(16, Math.max(0.35, far * Math.exp(e.deltaY * 0.0012))); }, { passive: false });

await load.step('shaders');
for (const p of people) { p.closeMount.visible = true; p.skin.face!.visible = true; }
for (const c of castBusts) { c.group.visible = true; c.hair.group.visible = true; c.teeth.group.visible = true; }
if (castMode === '8') { setViewPreset('cast_all'); updateCamera(); }
farFaces.update();
await renderer.compileAsync(scene, camera);
renderer.render(scene, camera);
for (const c of castBusts) {
  c.hair.group.visible = castHairOn;
  c.teeth.setSmileOpen(0.0);
}
const basePipes = pipeCompiles;
stepPeople(0, true);
setViewPreset(query.get('view') ?? 'lineup');
updateCamera();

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
(window as unknown as Record<string, unknown>).__people1SetCastHair = (on: boolean) => {
  castHairOn = on;
  for (const c of castBusts) c.hair.group.visible = on;
  renderer.info.reset();
  renderer.render(scene, camera);
};
(window as unknown as Record<string, unknown>).__people1SetSkin = (ageVal: number, freckleVal: number) => {
  for (const p of people) { p.closeSkinMats.setAge(ageVal); p.closeSkinMats.setFreckles(freckleVal); }
  for (const c of castBusts) { c.skinMats.setAge(ageVal); c.skinMats.setFreckles(freckleVal); }
  renderer.info.reset();
  renderer.render(scene, camera);
};
(window as unknown as Record<string, unknown>).__people1SetMood = (mood: LiveExpressionMood, strength: number | null, blink = -1) => {
  applyMoodAll(mood);
  if (people[0]) {
    explicitBlink = blink;
    people[0].faceCtrl.setMood(mood, strength);
    for (let s = 0; s < 14; s++) stepPeople(1 / 30, false);
  }
  renderer.info.reset();
  renderer.render(scene, camera);
};
(window as unknown as Record<string, unknown>).__people1SetStyle = (b: number, l: number, mk: number, bg: keyof typeof BACKDROPS = 'cream') => {
  applyBrows(b); applyLashes(l); applyMakeup(mk); setBackdrop(bg);
  renderer.info.reset();
  renderer.render(scene, camera);
};
(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ frames, ...(window as unknown as { __people1Stats: () => Record<string, unknown> }).__people1Stats() }),
};
(window as unknown as Record<string, unknown>).__people1SetHeadTurn = (yawRad: number | null, windVal: number, steps = 6) => {
  forcedHeadYaw = yawRad;
  wind = windVal;
  for (let s = 0; s < steps; s++) stepPeople(1 / 30, false);
  renderer.info.reset();
  renderer.render(scene, camera);
};
(window as unknown as Record<string, unknown>).__people1Step = (dt: number, steps = 1) => {
  for (let s = 0; s < steps; s++) stepPeople(dt, false);
  renderer.info.reset();
  renderer.render(scene, camera);
};
(window as unknown as Record<string, unknown>).__people1Stats = () => {
  const dt = countSceneDrawsTris();
  const p0 = people[0];
  return {
    backend: info.backendName,
    tier: rawTier,
    hairTier,
    castMode,
    castMood,
    pace,
    lodMode,
    draws: dt.draws,
    tris: dt.tris,
    pipesDelta: pipeCompiles - basePipes,
    frames,
    usingClose: people.map((p) => p.usingClose),
    exprCpuMs: +lastExprCpuMs.toFixed(3),
    hairSimCpuMs: +lastHairSimCpuMs.toFixed(3),
    totalCpuMs: +(lastExprCpuMs + lastHairSimCpuMs).toFixed(3),
    hairResting: p0?.hairSway ? p0.hairSway.sim.isResting : true,
    activeSlotsW1: p0 ? p0.exprBank.slotNames.filter(Boolean).length : 0,
    exprVramKb: p0 ? Math.round(p0.exprBank.vramBytes / 1024) : 0,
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
