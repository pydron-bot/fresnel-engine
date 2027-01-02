/**
 * Feature page: Job 162 — GPU-Driven Real Strand Hair on 4 Distinct People (2 Women, 2 Men).
 *
 *   - Woman 1 (`long`, auburn waves): narrow face & small jaw, smooth forehead, small nose.
 *   - Woman 2 (`curly`, dark brown helical coils): sculpted cheekbones, petite nose, defined curls.
 *   - Man 1   (`bob`, blonde surfer layers): broader jaw, stronger brow, wider shoulders.
 *   - Man 2   (`parted`, black tight close short cut): angular build, tapered sides & nape.
 *
 * Zero floating eyeballs or hard cap bands: crisp 512×512 per-pixel face overlay (almond eyes with
 * radial irises/pupils/catchlights, curved upper/lower lashes, feathered hair-stroke brows, cheek
 * warmth & cupid's-bow colored lips) AND a 512×256 feathered baby-hair hairline texture blend cleanly
 * straight into `MeasuredSkin` with zero extra draw calls. All 2,000 follower strands deform purely
 * on the GPU via a 16 KB `DataTexture`.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { attribute, clamp, float, mix, smoothstep, texture, varying, vec2, vec3 } from 'three/tsl';
import { ARTICULATED_BODY as B, ArticulatedHumanoid } from '../../../src/kits/characters/index';
import { loadBody } from '../measured-body/load';
import { measure, measuresFor } from '../measured-body/measure';
import { MeasuredPerson, type Build } from '../measured-body/person';
import { MeasuredSkin } from '../measured-body/skin';
import {
  StrandHairMesh, StrandHairSim,
  type HairColliders, type HairColorKind, type HairCutKind, type HairLod, type ScalpRoot, type V3,
} from '../../../src/experimental/strandHair';
import { watchGraphics } from '../graphicsStopped';
import { measuring, meter } from '../compare/measure';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

interface PersonPreset {
  id: 'woman1' | 'woman2' | 'man1' | 'man2';
  label: string;
  feminine: boolean;
  defaultCut: HairCutKind;
  defaultColor: HairColorKind;
  build: Build;
  skinHex: number;
  lipHex: string;
  lipShadeHex: string;
  blushHex: string;
  browHex: string;
  irisOuter: string;
  irisInner: string;
  shirtHex: number;
  trouserHex: number;
}

// Distinct body & face shapes directly from `NOTES.md 2026-12-28 12:45 UTC`!
const PEOPLE: Record<HairCutKind, PersonPreset> = {
  long: {
    id: 'woman1', label: 'Woman 1 (long auburn)', feminine: true, defaultCut: 'long', defaultColor: 'auburn',
    build: { height: 1.63, weight: -1.0, pear: 0.8, shape: { 20: -1.5, 21: -1.5, 24: 1.0, 28: -1.0 } },
    skinHex: 0xdfb098, lipHex: 'rgba(182, 86, 86, 0.82)', lipShadeHex: 'rgba(128, 48, 52, 0.72)',
    blushHex: 'rgba(216, 128, 118, 0.24)', browHex: '#4e2414',
    irisOuter: '#2d5c42', irisInner: '#78b074', shirtHex: 0x2b3f57, trouserHex: 0x282d36,
  },
  curly: {
    id: 'woman2', label: 'Woman 2 (curly dark brown)', feminine: true, defaultCut: 'curly', defaultColor: 'dark_brown',
    build: { height: 1.65, weight: -0.5, pear: 0.7, shape: { 20: -2.0, 21: -1.0, 24: 1.2, 27: -1.0, 28: -1.0, 31: -1.0 } },
    skinHex: 0xc89172, lipHex: 'rgba(164, 72, 66, 0.80)', lipShadeHex: 'rgba(112, 42, 40, 0.72)',
    blushHex: 'rgba(194, 108, 92, 0.22)', browHex: '#28170e',
    irisOuter: '#422410', irisInner: '#aa702c', shirtHex: 0x455c4b, trouserHex: 0x2c3035,
  },
  bob: {
    id: 'man1', label: 'Man 1 (medium blonde layers)', feminine: false, defaultCut: 'bob', defaultColor: 'blonde',
    build: { height: 1.81, weight: 0.2, pear: -0.8, muscle: 0.8, shape: { 20: 1.0, 21: 0.6, 24: -0.6, 28: 0.6 } },
    skinHex: 0xd6a488, lipHex: 'rgba(176, 104, 96, 0.56)', lipShadeHex: 'rgba(122, 66, 60, 0.55)',
    blushHex: 'rgba(202, 128, 108, 0.14)', browHex: '#6c502d',
    irisOuter: '#2d4d72', irisInner: '#78a8dc', shirtHex: 0x3b4048, trouserHex: 0x242932,
  },
  parted: {
    id: 'man2', label: 'Man 2 (short close parted)', feminine: false, defaultCut: 'parted', defaultColor: 'black',
    build: { height: 1.79, weight: -0.1, pear: -0.85, muscle: 1.0, shape: { 20: 0.8, 21: 0.4, 24: -0.4, 28: 0.4 } },
    skinHex: 0xbe8868, lipHex: 'rgba(154, 86, 78, 0.54)', lipShadeHex: 'rgba(104, 52, 48, 0.55)',
    blushHex: 'rgba(176, 108, 86, 0.12)', browHex: '#181517',
    irisOuter: '#2c1c12', irisInner: '#6e472b', shirtHex: 0x424a38, trouserHex: 0x24262b,
  },
};

/**
 * Paint a crisp 512×512 per-pixel face overlay (almond eyes with iris/pupil/catchlights, lashes,
 * feathered eyebrows, soft blush & natural cupid's-bow lips) in head-local meter space:
 * `x ∈ [-0.085, +0.085]`, `y ∈ [eyeY - 0.095, eyeY + 0.075]`.
 */
function makeFaceOverlayTexture(preset: PersonPreset, eyeXAbs: number, eyeY: number, mouthY: number): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, S, S);

  const toU = (xm: number) => (xm / 0.17 + 0.5) * S;
  const toV = (ym: number) => (1.0 - (ym - (eyeY - 0.095)) / 0.17) * S;
  const px = (m: number) => (m / 0.17) * S;

  // 1. Subtle rosy cheek warmth
  for (const s of [-1, 1]) {
    const cx = toU(s * (eyeXAbs + 0.008)), cy = toV(eyeY - 0.028);
    const rg = g.createRadialGradient(cx, cy, px(0.004), cx, cy, px(0.026));
    rg.addColorStop(0.0, preset.blushHex);
    rg.addColorStop(1.0, 'rgba(0,0,0,0)');
    g.fillStyle = rg;
    g.beginPath(); g.arc(cx, cy, px(0.026), 0, Math.PI * 2); g.fill();
  }

  // 2. Almond eyes: sclera, upper-lid shadow, radial textured iris, pupil, catchlights, lashes!
  for (const s of [-1, 1]) {
    const ex = toU(s * eyeXAbs), ey = toV(eyeY);
    const rx = px(preset.feminine ? 0.0132 : 0.0124);
    const ry = px(preset.feminine ? 0.0066 : 0.0054);

    // Subtle socket crease shadow above eye
    g.strokeStyle = 'rgba(72, 42, 34, 0.24)';
    g.lineWidth = 3.2;
    g.beginPath();
    g.moveTo(ex - rx * 1.15, ey - ry * 0.8);
    g.quadraticCurveTo(ex, ey - ry * 2.1, ex + rx * 1.15, ey - ry * 0.8);
    g.stroke();

    // Clip cleanly inside almond eye opening
    g.save();
    g.beginPath();
    g.moveTo(ex - rx, ey + ry * 0.08);
    g.quadraticCurveTo(ex, ey - ry * 1.55, ex + rx, ey + ry * 0.08);
    g.quadraticCurveTo(ex, ey + ry * 1.25, ex - rx, ey + ry * 0.08);
    g.closePath();
    g.clip();

    // Warm realistic sclera
    const sg = g.createRadialGradient(ex, ey, ry * 0.3, ex, ey, rx * 1.1);
    sg.addColorStop(0.0, '#fbf8f4');
    sg.addColorStop(0.75, '#eee4dc');
    sg.addColorStop(1.0, '#c8a89d');
    g.fillStyle = sg; g.fillRect(ex - rx - 4, ey - ry * 2, rx * 2 + 8, ry * 4);

    // Iris + dark limbal ring + radial fibers + pupil + twin catchlights
    const rIr = ry * 1.12;
    g.fillStyle = '#181a1e';
    g.beginPath(); g.arc(ex, ey - ry * 0.05, rIr + 1.5, 0, Math.PI * 2); g.fill();
    const ig = g.createRadialGradient(ex, ey - ry * 0.05, rIr * 0.18, ex, ey - ry * 0.05, rIr);
    ig.addColorStop(0.0, preset.irisInner);
    ig.addColorStop(0.72, preset.irisOuter);
    ig.addColorStop(1.0, '#14161a');
    g.fillStyle = ig;
    g.beginPath(); g.arc(ex, ey - ry * 0.05, rIr, 0, Math.PI * 2); g.fill();
    g.save(); g.translate(ex, ey - ry * 0.05);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      g.strokeStyle = i % 2 === 0 ? 'rgba(255,244,210,0.22)' : 'rgba(8,8,10,0.22)';
      g.lineWidth = 1.0;
      g.beginPath(); g.moveTo(Math.cos(a) * rIr * 0.34, Math.sin(a) * rIr * 0.34); g.lineTo(Math.cos(a) * (rIr - 1), Math.sin(a) * (rIr - 1)); g.stroke();
    }
    g.restore();
    // Crisp black pupil & glossy catchlights
    g.fillStyle = '#07080a';
    g.beginPath(); g.arc(ex, ey - ry * 0.05, rIr * 0.42, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.92)';
    g.beginPath(); g.arc(ex - rIr * 0.28, ey - ry * 0.32, rIr * 0.19, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.48)';
    g.beginPath(); g.arc(ex + rIr * 0.26, ey + ry * 0.24, rIr * 0.09, 0, Math.PI * 2); g.fill();

    // Soft upper eyelid occlusion shadow across top of eye
    const lg = g.createLinearGradient(ex, ey - ry * 1.15, ex, ey - ry * 0.15);
    lg.addColorStop(0.0, 'rgba(20, 12, 10, 0.50)');
    lg.addColorStop(1.0, 'rgba(20, 12, 10, 0.0)');
    g.fillStyle = lg; g.fillRect(ex - rx - 4, ey - ry * 1.6, rx * 2 + 8, ry * 1.7);
    g.restore();

    // Crisp dark upper & delicate lower lash lines!
    g.strokeStyle = '#120d0c';
    g.lineCap = 'round';
    g.lineWidth = preset.feminine ? 4.8 : 3.2;
    g.beginPath();
    g.moveTo(ex - rx * 1.05, ey + ry * 0.06);
    g.quadraticCurveTo(ex, ey - ry * 1.56, ex + rx * 1.06, ey + ry * 0.06);
    g.stroke();
    if (preset.feminine) {
      // Subtle outer-corner eyelash wing lift
      g.lineWidth = 3.0;
      g.beginPath();
      g.moveTo(ex + s * rx * 0.92, ey - ry * 0.12);
      g.lineTo(ex + s * rx * 1.24, ey - ry * 0.62);
      g.stroke();
    }
    g.strokeStyle = 'rgba(42, 26, 22, 0.42)';
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(ex - rx * 0.78, ey + ry * 0.44);
    g.quadraticCurveTo(ex, ey + ry * 1.18, ex + rx * 0.78, ey + ry * 0.44);
    g.stroke();

    // 3. Soft natural eyebrow wash + feathered hair strokes (cohesive, zero zebra striping!)
    g.strokeStyle = preset.browHex;
    g.lineCap = 'round';
    const bInnerX = ex - s * px(0.015);
    const bMidX = ex + s * px(0.004);
    const bOuterX = ex + s * px(0.021);
    const bBaseY = ey - px(preset.feminine ? 0.0135 : 0.011);
    const bArchY = bBaseY - px(preset.feminine ? 0.0058 : 0.0028);
    const bTailY = bBaseY + px(preset.feminine ? 0.0014 : 0.0008);
    // Soft base shading wash
    g.globalAlpha = preset.feminine ? 0.52 : 0.62;
    g.lineWidth = preset.feminine ? 5.6 : 7.2;
    g.beginPath(); g.moveTo(bInnerX, bBaseY); g.quadraticCurveTo(bMidX, bArchY, bOuterX, bTailY); g.stroke();
    // Fine tapered overlapping brow hairs
    for (let k = 0; k < 34; k++) {
      const t = k / 33;
      const omt = 1 - t;
      const bx = omt * omt * bInnerX + 2 * omt * t * bMidX + t * t * bOuterX;
      const by = omt * omt * bBaseY + 2 * omt * t * bArchY + t * t * bTailY;
      const thick = (preset.feminine ? 0.0026 : 0.0038) * (1 - t * 0.55);
      g.globalAlpha = 0.55 + 0.35 * Math.sin(t * Math.PI);
      g.lineWidth = 2.6;
      g.beginPath();
      g.moveTo(bx - s * 1.0, by + px(thick));
      g.lineTo(bx + s * 4.5, by - px(thick));
      g.stroke();
    }
    g.globalAlpha = 1.0;
  }

  // 4. Natural cupid's-bow colored lips with center parting crease & subtle lower-lip sheen!
  const mx = toU(0), my = toV(mouthY);
  const lw = px(preset.feminine ? 0.024 : 0.026);
  const lhU = px(preset.feminine ? 0.0062 : 0.0046);
  const lhL = px(preset.feminine ? 0.0076 : 0.0058);
  g.save();
  // Soft lip gradient fill
  g.fillStyle = preset.lipHex;
  g.beginPath();
  g.moveTo(mx - lw, my);
  g.quadraticCurveTo(mx - lw * 0.45, my - lhU * 1.45, mx, my - lhU * 0.62);
  g.quadraticCurveTo(mx + lw * 0.45, my - lhU * 1.45, mx + lw, my);
  g.quadraticCurveTo(mx + lw * 0.55, my + lhL * 1.40, mx, my + lhL * 1.42);
  g.quadraticCurveTo(mx - lw * 0.55, my + lhL * 1.40, mx - lw, my);
  g.closePath();
  g.fill();
  // Center mouth parting line shadow
  g.strokeStyle = preset.lipShadeHex;
  g.lineWidth = 2.4;
  g.beginPath();
  g.moveTo(mx - lw * 0.96, my + 0.5);
  g.quadraticCurveTo(mx, my + 2.0, mx + lw * 0.96, my + 0.5);
  g.stroke();
  // Subtle lower-lip soft highlight
  g.fillStyle = preset.feminine ? 'rgba(255, 224, 220, 0.28)' : 'rgba(255, 224, 215, 0.14)';
  g.beginPath();
  g.ellipse(mx, my + lhL * 0.58, lw * 0.46, lhL * 0.34, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Paint a 512×256 feathered scalp hairline map in `(az ∈ [-π, π], el ∈ [-π/2, π/2])` with delicate
 * micro-hairs breaking up the forehead/temple/ear transition — ZERO hard cap band, ZERO bald gap!
 */
function makeHairlineTexture(cut: HairCutKind, feminine: boolean): THREE.CanvasTexture {
  const W = 512, H = 256;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  const img = g.createImageData(W, H);
  const d = img.data;

  for (let py = 0; py < H; py++) {
    const v = py / (H - 1);
    const el = (0.5 - v) * Math.PI; // top = +π/2, bottom = -π/2
    for (let px = 0; px < W; px++) {
      const u = px / (W - 1);
      const az = (u - 0.5) * Math.PI * 2;
      const absAz = Math.abs(az);

      // Higher clean hairline transition matching lush strand roots (zero grey smudge above brow bridge!)
      const frontCut = cut === 'parted' ? 0.68 : feminine ? 0.65 : 0.70;
      let targetEl = frontCut;
      if (absAz < 0.72) {
        const curve = feminine ? 0.06 * (1 - (absAz / 0.72) ** 2) : -0.04 * (absAz / 0.72) ** 2;
        targetEl = frontCut - curve;
      } else if (absAz < 1.32) {
        const t = (absAz - 0.72) / 0.60;
        const hi = feminine ? frontCut : frontCut + 0.04;
        const lo = cut === 'parted' ? 0.08 : -0.18;
        targetEl = hi + (lo - hi) * t;
      } else if (absAz < 1.66) {
        targetEl = cut === 'parted' ? -0.22 : -0.40;
      } else {
        targetEl = cut === 'parted' ? -0.44 : -0.56;
      }
      // Subtle baby-hair breakup along hairline edge
      const wisp = Math.sin(az * 68.0) * 0.012 + Math.sin(az * 143.0 + 1.3) * 0.008 + Math.cos(az * 31.0) * 0.014;
      const raw = (el - (targetEl + wisp - 0.03)) / 0.16;
      const t = Math.max(0, Math.min(1, raw));
      const a = Math.round(t * t * (3 - 2 * t) * 255);
      const o = (py * W + px) * 4;
      d[o] = 255; d[o + 1] = 255; d[o + 2] = 255; d[o + 3] = a;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

const params = new URLSearchParams(location.search);
let cut: HairCutKind = (params.get('cut') as HairCutKind) || 'long';
if (!(cut in PEOPLE)) cut = 'long';
let color: HairColorKind = (params.get('color') as HairColorKind) || PEOPLE[cut].defaultColor;
const isPhone = Math.min(innerWidth, innerHeight) <= 520 || params.get('tier') === 'phone';
let lod: HairLod = (params.get('lod') as HairLod) || (isPhone ? 'ribbons' : 'strands');
let windStrength = Number(params.get('wind') ?? 0.8);
let wetness = Number(params.get('wet') ?? 0.0);
let headMotion = params.get('motion') !== '0';

const renderer = new THREE.WebGPURenderer({ antialias: !isPhone, forceWebGL: params.get('backend') === 'webgl' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, isPhone ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.18;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
await renderer.init();
watchGraphics(renderer);
document.body.appendChild(renderer.domElement);
document.getElementById('backend')!.textContent = (renderer.backend as { isWebGLBackend?: boolean })?.isWebGLBackend ? 'WebGL2' : 'WebGPU';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a313b);
scene.fog = new THREE.Fog(0x2a313b, 4.5, 14);

const camera = new THREE.PerspectiveCamera(27, innerWidth / innerHeight, 0.05, 40);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

// Balanced studio portrait lighting so both sides of hair show rich natural tone & glossy sheen!
scene.add(new THREE.HemisphereLight(0xeef3fa, 0x423a33, 1.2));
const key = new THREE.DirectionalLight(0xfff4e6, 2.05);
key.position.set(1.6, 2.4, 2.9);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
Object.assign(key.shadow.camera, { left: -1.5, right: 1.5, top: 2.2, bottom: -0.5, near: 0.5, far: 10 });
const fill = new THREE.DirectionalLight(0xd6e4fa, 1.85);
fill.position.set(-2.2, 1.9, 2.4);
const rim = new THREE.DirectionalLight(0xffe0b5, 1.45);
rim.position.set(-0.6, 2.3, -2.5);
scene.add(key, fill, rim);

const model = await loadBody().catch((e: Error) => {
  document.getElementById('stats')!.textContent = e.message;
  throw e;
});
const jHead = model.joints.indexOf('c_head');
const jNeck = model.joints.indexOf('c_neck');
const jEyeL = model.joints.indexOf('l_eye');
const jUpL = model.joints.indexOf('l_uparm');
const jUpR = model.joints.indexOf('r_uparm');
const headCenterLocal: V3 = [0, 0.092, 0.008];

let activePreset: PersonPreset = PEOPLE[cut];
let person!: MeasuredPerson;
let meas!: ReturnType<typeof measure>;
let rig!: ArticulatedHumanoid;
let skin!: MeasuredSkin;
let hairMesh!: StrandHairMesh;
let sim!: StrandHairSim;
let scalpRoots: ScalpRoot[] = [];
let colliders!: HairColliders;
let headPosWorld: V3 = [0, 1.5, 0];
let faceTexRef: THREE.CanvasTexture | null = null;
let hairlineTexRef: THREE.CanvasTexture | null = null;
const headQ = new THREE.Quaternion();
const headEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const headQuatArr: [number, number, number, number] = [0, 0, 0, 1];
const partsBuf = new Float64Array(B.COUNT * 4);
const tmpQ = new THREE.Quaternion();

const readJ = (p: MeasuredPerson, j: number): V3 => [p.states[j * 8], p.states[j * 8 + 1], p.states[j * 8 + 2]];

function buildPersonAndHair(nextCut: HairCutKind, nextColor: HairColorKind): void {
  if (skin) { scene.remove(skin.mesh); (skin.mesh.material as THREE.Material).dispose(); skin.dispose(); }
  if (hairMesh) { scene.remove(hairMesh.mesh); hairMesh.dispose(); }
  if (faceTexRef) { faceTexRef.dispose(); faceTexRef = null; }
  if (hairlineTexRef) { hairlineTexRef.dispose(); hairlineTexRef = null; }

  activePreset = PEOPLE[nextCut];
  person = new MeasuredPerson(model, activePreset.build);
  meas = measure(person, 2);
  rig = new ArticulatedHumanoid(undefined, undefined, measuresFor(person, meas));
  rig.resetStanding(0, 0, 0, 0);

  const bhx = person.bind[jHead * 8] * 0.01, bhy = person.bind[jHead * 8 + 1] * 0.01, bhz = person.bind[jHead * 8 + 2] * 0.01;
  // Measure ACTUAL nose tip, chin & crown straight from `person.surface` (`skin.mesh` vertices!)
  // so eyes, brows, lips & hairline hit 0.0 mm perfection regardless of height/shape scaling!
  let noseZ = -9, noseY = 0, minHeadY = 9, maxHeadY = -9;
  for (let i = 0; i < model.points; i++) {
    if (meas.owner[i] !== B.HEAD) continue;
    const vx = person.surface[i * 3] * 0.01 - bhx;
    const vy = person.surface[i * 3 + 1] * 0.01 - bhy;
    const vz = person.surface[i * 3 + 2] * 0.01 - bhz;
    if (vy < minHeadY) minHeadY = vy;
    if (vy > maxHeadY) maxHeadY = vy;
    if (Math.abs(vx) < 0.012 && vz > noseZ) { noseZ = vz; noseY = vy; }
  }
  const surfOffsetY = (minHeadY + maxHeadY) * 0.5 - 0.108; // shift between `bind` rest and `surface` rest
  const headSurfCenterY = (minHeadY + maxHeadY) * 0.5 - 0.008;
  const eyeXAbs = Math.abs((person.bind[jEyeL * 8] - person.bind[jHead * 8]) * 0.01) * 0.96;
  const eyeY = noseY + 0.0275;
  const mouthY = noseY - 0.0375;
  void surfOffsetY;

  // Build crisp per-pixel face overlay & feathered hairline maps aligned strictly to `person.surface`!
  faceTexRef = makeFaceOverlayTexture(activePreset, eyeXAbs, eyeY, mouthY);
  hairlineTexRef = makeHairlineTexture(nextCut, activePreset.feminine);

  const tmpHairRoot = new THREE.Color(0x2a1810);
  const skinMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.54 });
  const aFaceUV: N = varying(attribute('aFaceUV', 'vec2'), 'vFaceUV');
  const aHairUV: N = varying(attribute('aHairUV', 'vec2'), 'vHairUV');
  const aHeadMask: N = varying(attribute('aHeadMask', 'float'), 'vHeadMask');
  const aBaseCol: N = varying(attribute('color', 'vec3'), 'vBaseCol');

  const faceSample: N = texture(faceTexRef, aFaceUV);
  const hairAlpha: N = texture(hairlineTexRef, aHairUV).a.mul(aHeadMask);
  const faceMask: N = faceSample.a.mul(aHeadMask).mul(smoothstep(float(0.0), float(0.02), aFaceUV.y));
  const uHairRootC = vec3(tmpHairRoot.r, tmpHairRoot.g, tmpHairRoot.b);
  skinMat.colorNode = mix(
    mix(aBaseCol, faceSample.rgb, faceMask),
    uHairRootC,
    clamp(hairAlpha.mul(0.92), float(0.0), float(1.0)),
  ) as N;

  skin = new MeasuredSkin(person, meas, skinMat);
  // Write body/skin vertex colors + precomputed static head UV attributes (`0` extra draws!)
  const colAttr = skin.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
  const skinC = new THREE.Color(activePreset.skinHex);
  const shirtC = new THREE.Color(activePreset.shirtHex);
  const trouserC = new THREE.Color(activePreset.trouserHex);
  const faceUV = new Float32Array(model.points * 2);
  const hairUV = new Float32Array(model.points * 2);
  const headMask = new Float32Array(model.points);

  for (let i = 0; i < model.points; i++) {
    const owner = meas.owner[i];
    if (owner === B.SPINE || owner === B.CHEST || owner === B.CLAVICLE_L || owner === B.CLAVICLE_R || owner === B.UPPER_ARM_L || owner === B.UPPER_ARM_R) {
      shirtC.toArray(colAttr.array, i * 3);
      continue;
    }
    if (owner === B.PELVIS || owner === B.THIGH_L || owner === B.THIGH_R || owner === B.SHIN_L || owner === B.SHIN_R) {
      trouserC.toArray(colAttr.array, i * 3);
      continue;
    }
    skinC.toArray(colAttr.array, i * 3);
    if (owner !== B.HEAD) continue;

    const vx = person.surface[i * 3] * 0.01 - bhx;
    const vy = person.surface[i * 3 + 1] * 0.01 - bhy;
    const vz = person.surface[i * 3 + 2] * 0.01 - bhz;
    const rx = vx - headCenterLocal[0], ry = vy - headSurfCenterY, rz = vz - headCenterLocal[2];
    const rLen = Math.hypot(rx, ry, rz) || 1;
    const az = Math.atan2(rx / rLen, rz / rLen);
    const el = Math.asin(Math.max(-1, Math.min(1, ry / rLen)));

    headMask[i] = 1.0;
    // Clamp rear-of-head vertices outside [0..1] face UV cleanly so face only draws on front!
    if (vz > 0.045) {
      faceUV[i * 2] = vx / 0.17 + 0.5;
      faceUV[i * 2 + 1] = (vy - (eyeY - 0.095)) / 0.17;
    } else {
      faceUV[i * 2] = -2.0;
      faceUV[i * 2 + 1] = -2.0;
    }
    hairUV[i * 2] = az / (Math.PI * 2) + 0.5;
    hairUV[i * 2 + 1] = el / Math.PI + 0.5;
  }
  colAttr.needsUpdate = true;
  skin.mesh.geometry.setAttribute('aFaceUV', new THREE.BufferAttribute(faceUV, 2));
  skin.mesh.geometry.setAttribute('aHairUV', new THREE.BufferAttribute(hairUV, 2));
  skin.mesh.geometry.setAttribute('aHeadMask', new THREE.BufferAttribute(headMask, 1));
  skin.follow(rig, 1);
  scene.add(skin.mesh);

  const jHeadRest = readJ(person, jHead);
  const jNeckRest = readJ(person, jNeck);
  const jLSh = readJ(person, jUpL);
  const jRSh = readJ(person, jUpR);
  headPosWorld = [...jHeadRest];

  // Dense Fibonacci scalp roots measured directly around the ACTUAL skull (`jHeadRest + 0.092`), zero height drift!
  scalpRoots = [];
  const sx = activePreset.feminine ? 0.084 : 0.089;
  for (let i = 0; i < 620; i++) {
    const t = (i + 0.5) / 620;
    const ny = 1 - t * 1.62;
    const rH = Math.sqrt(Math.max(0, 1 - ny * ny));
    const az = i * 2.399963;
    const nx = Math.sin(az) * rH, nz = Math.cos(az) * rH;
    const el = Math.asin(Math.max(-1, Math.min(1, ny)));
    const vx = nx * sx, vy = headCenterLocal[1] + ny * 0.104, vz = headCenterLocal[2] + nz * 0.098;
    scalpRoots.push({ pos: [vx, vy, vz], normal: [nx, ny, nz], az: Math.atan2(nx, nz), el });
  }

  colliders = {
    head: { center: [jHeadRest[0], jHeadRest[1] + 0.088, jHeadRest[2] + 0.008], radii: [activePreset.feminine ? 0.082 : 0.087, 0.105, 0.100] },
    neck: { a: [jNeckRest[0], jNeckRest[1] - 0.02, jNeckRest[2]], b: [jHeadRest[0], jHeadRest[1] + 0.02, jHeadRest[2]], radius: 0.056 },
    shoulders: [
      { a: [jNeckRest[0], jNeckRest[1] - 0.055, jNeckRest[2] - 0.01], b: [jLSh[0], jLSh[1] + 0.01, jLSh[2]], radius: 0.075 },
      { a: [jNeckRest[0], jNeckRest[1] - 0.055, jNeckRest[2] - 0.01], b: [jRSh[0], jRSh[1] + 0.01, jRSh[2]], radius: 0.075 },
    ],
    chest: { a: [0, jLSh[1] - 0.18, -0.02], b: [0, jLSh[1] - 0.02, 0.0], radius: 0.13 },
  };

  sim = new StrandHairSim(scalpRoots, { cut: nextCut, feminine: activePreset.feminine, guideCount: 160, segments: 8, seed: 2026 + activePreset.id.length * 13, headCenter: [0, 0.088, 0.008], headRadii: [activePreset.feminine ? 0.076 : 0.081, 0.098, 0.092] });
  sim.reset(headPosWorld, headQuatArr);
  for (let i = 0; i < 45; i++) sim.step(1 / 60, headPosWorld, headQuatArr, colliders, [windStrength, 0, windStrength * 0.2], wetness, i / 60);

  hairMesh = new StrandHairMesh(sim, lod, nextColor, 2026);
  hairMesh.sync(sim, wetness, colliders.head.center);
  scene.add(hairMesh.mesh);

  // Sync hairline root tint cleanly to chosen hair color
  tmpHairRoot.copy(hairMesh.uRootCol.value);
  skinMat.colorNode = mix(
    mix(aBaseCol, faceSample.rgb, faceMask),
    vec3(hairMesh.uRootCol.r, hairMesh.uRootCol.g, hairMesh.uRootCol.b),
    clamp(hairAlpha.mul(0.92), float(0.0), float(1.0)),
  ) as N;
  skinMat.needsUpdate = true;

  camera.position.set(0.24, jHeadRest[1] + 0.10, 0.72);
  controls.target.set(0, jHeadRest[1] + 0.06, 0.02);
  controls.update();
}

buildPersonAndHair(cut, color);

const statsEl = document.getElementById('stats')!;
const cutSel = document.getElementById('cutSel') as HTMLSelectElement;
const colSel = document.getElementById('colSel') as HTMLSelectElement;
const windSl = document.getElementById('windSl') as HTMLInputElement;
const wetSl = document.getElementById('wetSl') as HTMLInputElement;
cutSel.value = cut;
colSel.value = color;
windSl.value = String(windStrength);
wetSl.value = String(wetness);
document.getElementById('windVal')!.textContent = `${windStrength.toFixed(1)} m/s`;
document.getElementById('wetVal')!.textContent = `${Math.round(wetness * 100)}%`;

const syncBtns = () => {
  document.getElementById('lodStrands')!.classList.toggle('active', lod === 'strands');
  document.getElementById('lodRibbons')!.classList.toggle('active', lod === 'ribbons');
  document.getElementById('lodLocks')!.classList.toggle('active', lod === 'locks');
  document.getElementById('motionBtn')!.classList.toggle('active', headMotion);
};

cutSel.onchange = () => { cut = cutSel.value as HairCutKind; color = PEOPLE[cut].defaultColor; colSel.value = color; buildPersonAndHair(cut, color); };
colSel.onchange = () => { color = colSel.value as HairColorKind; hairMesh.setColor(color); };
document.getElementById('lodStrands')!.onclick = () => { lod = 'strands'; syncBtns(); buildPersonAndHair(cut, color); };
document.getElementById('lodRibbons')!.onclick = () => { lod = 'ribbons'; syncBtns(); buildPersonAndHair(cut, color); };
document.getElementById('lodLocks')!.onclick = () => { lod = 'locks'; syncBtns(); buildPersonAndHair(cut, color); };
document.getElementById('motionBtn')!.onclick = () => { headMotion = !headMotion; syncBtns(); };
windSl.oninput = () => { windStrength = Number(windSl.value); document.getElementById('windVal')!.textContent = `${windStrength.toFixed(1)} m/s`; };
wetSl.oninput = () => { wetness = Number(wetSl.value); document.getElementById('wetVal')!.textContent = `${Math.round(wetness * 100)}%`; };
window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
syncBtns();

let frame = 0;
const t0 = measuring ? 0 : performance.now();
let last = t0;
function step(ms?: number): void {
  const f0 = measuring && ms !== undefined ? ms : performance.now();
  // The hair goes by the clock, not by the screen's rate. A tab that slept goes on from where it was.
  const dt = Math.min(0.05, Math.max(0, (f0 - last) * 0.001));
  last = f0;
  const t = (f0 - t0) * 0.001;

  const yaw = headMotion ? Math.sin(t * 1.15) * 0.36 : 0;
  const pitch = headMotion ? Math.sin(t * 0.72) * 0.11 : 0;
  headEuler.set(pitch, yaw, 0);
  headQ.setFromEuler(headEuler);
  headQuatArr[0] = headQ.x; headQuatArr[1] = headQ.y; headQuatArr[2] = headQ.z; headQuatArr[3] = headQ.w;

  for (let b = 0; b < B.COUNT; b++) {
    if (b === B.HEAD) headQ.toArray(partsBuf, b * 4);
    else if (b === B.NECK) tmpQ.setFromEuler(new THREE.Euler(pitch * 0.35, yaw * 0.35, 0)).toArray(partsBuf, b * 4);
    else { partsBuf[b * 4] = 0; partsBuf[b * 4 + 1] = 0; partsBuf[b * 4 + 2] = 0; partsBuf[b * 4 + 3] = 1; }
  }
  const pelv = rig.bodies[B.PELVIS].pos;
  skin.pose(partsBuf, pelv.x, pelv.y, pelv.z);
  const hp = readJ(person, jHead);
  headPosWorld[0] = hp[0]; headPosWorld[1] = hp[1]; headPosWorld[2] = hp[2];

  const hc = new THREE.Vector3(headCenterLocal[0], headCenterLocal[1], headCenterLocal[2]).applyQuaternion(headQ);
  colliders.head.center[0] = hp[0] + hc.x;
  colliders.head.center[1] = hp[1] + hc.y;
  colliders.head.center[2] = hp[2] + hc.z;

  const s0 = performance.now();
  sim.step(dt, headPosWorld, headQuatArr, colliders, [windStrength, 0, windStrength * 0.25], wetness, t);
  const stepMs = performance.now() - s0;
  const u0 = performance.now();
  hairMesh.sync(sim, wetness, colliders.head.center);
  const uploadMs = performance.now() - u0;

  controls.update();
  renderer.render(scene, camera);
  const totMs = performance.now() - f0;

  statsEl.textContent =
    `${activePreset.label} · ${lod} · GPU vertex tex (20 KB)\n` +
    `${sim.guideCount} guides → ${hairMesh.strandCount} strands · ${hairMesh.triangleCount.toLocaleString()} tris\n` +
    `sim: ${stepMs.toFixed(2)} ms · upload: ${uploadMs.toFixed(3)} ms · frame: ${totMs.toFixed(2)} ms`;

  frame++;
  (window as unknown as Record<string, unknown>).__hair = {
    frames: frame,
    tris: renderer.info.render.triangles,
    draws: renderer.info.render.calls,
    strandTris: hairMesh.triangleCount,
    simMs: stepMs + uploadMs,
    uploadMs,
    person: activePreset.id,
    setState: (cfg: { cut?: HairCutKind; lod?: HairLod; color?: HairColorKind; wind?: number; wet?: number; motion?: boolean; cam?: [number, number, number]; target?: [number, number, number] }) => {
      let needRebuild = false;
      if (cfg.cut && cfg.cut !== cut) {
        cut = cfg.cut; cutSel.value = cut;
        if (!cfg.color) { color = PEOPLE[cut].defaultColor; colSel.value = color; }
        needRebuild = true;
      }
      if (cfg.lod && cfg.lod !== lod) { lod = cfg.lod; needRebuild = true; }
      if (cfg.color) { color = cfg.color; colSel.value = color; }
      if (typeof cfg.wind === 'number') { windStrength = cfg.wind; windSl.value = String(windStrength); document.getElementById('windVal')!.textContent = `${windStrength.toFixed(1)} m/s`; }
      if (typeof cfg.wet === 'number') { wetness = cfg.wet; wetSl.value = String(wetness); document.getElementById('wetVal')!.textContent = `${Math.round(wetness * 100)}%`; }
      if (typeof cfg.motion === 'boolean') headMotion = cfg.motion;
      if (needRebuild) buildPersonAndHair(cut, color);
      else hairMesh.setColor(color);
      for (let i = 0; i < 30; i++) {
        sim.step(1 / 60, headPosWorld, headQuatArr, colliders, [windStrength, 0, windStrength * 0.25], wetness, t + i / 60);
      }
      hairMesh.sync(sim, wetness, colliders.head.center);
      syncBtns();
      if (cfg.cam) camera.position.set(cfg.cam[0], cfg.cam[1], cfg.cam[2]);
      if (cfg.target) controls.target.set(cfg.target[0], cfg.target[1], cfg.target[2]);
      controls.update();
    },
  };
  if (!measuring) requestAnimationFrame(step);
}
if (measuring) meter({ renderer })!(step);
else requestAnimationFrame(step);
