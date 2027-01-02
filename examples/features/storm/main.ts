import { measuring, meter } from '../compare/measure';
/**
 * Feature page: Job 163 — A Living Supercell Storm over a Real Midwestern Farmstead (`feat/storm`).
 *
 * One deterministic seeded `WindField` drives EVERY element identically:
 *   1. Real `hyperTrees` grove (`oak`, `maple`, `spruce`) bending with height-weighted trunk/bough
 *      flex AND shedding tumbling leaves in gale/tornado gusts.
 *   2. Real engine meadow grass (`buildGrassClumpGeometry` + `buildTallGrassGeometry`) in lush
 *      prairie olive-green rippling in coherent gust waves & cyclonic vortex swirl.
 *   3. Real brick farmstead built from `src/experimental/buildings/` + `feat/collapse` (`9c937fa5`):
 *      a weathered red-brick 3-story rural granary/farmhouse (`apartment({ kind: 'brick' })` +
 *      `districtSteps` + `collapseFrame` + `rubbleFor`) losing its corner roof & upper bays when
 *      the tornado sweeps through, framed by a galvanized steel farm silo, weathered split-rail
 *      fence, utility poles with sagging power lines, hay bales & gravel lane.
 *   4. Brooding Midwestern supercell sky dome (glowing sage-amber hail horizon behind dark storm
 *      clouds) + sculpted S-curved volumetric cloud funnel (176 soft layered sprites — NO solid cone!)
 *      rising out of an earth dust collar into a tiered mesocyclone wall cloud.
 *   5. Subtle translucent slanting rain streaks, torn woody planks tucked tight inside the vortex,
 *      and wind agreement arrows OFF by default.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  float, Fn, max, mix, normalize, positionLocal, pow, smoothstep, uniform, vec3,
} from 'three/tsl';
import { buildHyperTextureLibrary } from '../../../src/webgpu/foliage/hyperTextures';
import { buildHyperSpeciesGeometry, createHyperTreeMaterial } from '../../../src/webgpu/foliage/hyperTrees';
import type { HyperSpecies } from '../../../src/webgpu/foliage/hyperTextures';
import { design as buildingDesign } from '../../../src/experimental/buildings/parcel';
import { buildGrassClumpGeometry, buildTallGrassGeometry } from '../../../src/webgpu/foliage/hyperUndergrowth';
import { collapseFrame, type Member } from '../../../src/experimental/buildings/collapse';
import { fallAt, rubbleFor } from '../../../src/experimental/buildings/rubble';
import { WindField, type WindSample } from '../../../src/experimental/storm';
import { watchGraphics } from '../graphicsStopped';
import { fitCanvas } from '../fitCanvas';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const params = new URLSearchParams(location.search);
let intensity = params.has('intensity') ? Number(params.get('intensity')) : 0.92;
let seed = params.has('seed') ? Number(params.get('seed')) : 44;
// Arrows OFF by default per `NOTES.md 2026-12-28 12:25 UTC` (toggleable anytime).
let showArrows = params.get('arrows') === '1';
let phoneMode = params.has('phone') ? params.get('phone') === '1' : Math.min(window.innerWidth, window.innerHeight) <= 520;
const wantCollapsed = params.get('collapse') === '1';

const field = new WindField({ seed, intensity, baseAngleRad: 0.25, tornadoEnabled: true });

const backendEl = document.getElementById('backend')!;
const statsEl = document.getElementById('stats')!;
const intSlider = document.getElementById('intSlider') as HTMLInputElement;
const intVal = document.getElementById('intVal')!;
const seedInp = document.getElementById('seedInp') as HTMLInputElement;
intSlider.value = String(intensity);
seedInp.value = String(seed);

const renderer = new THREE.WebGPURenderer({ antialias: !phoneMode, forceWebGL: params.get('backend') === 'webgl' });
const portrait = !measuring && innerHeight > innerWidth;
fitCanvas(renderer, phoneMode, measuring);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = !phoneMode;
renderer.shadowMap.type = THREE.PCFShadowMap;
await renderer.init();
watchGraphics(renderer);
document.body.appendChild(renderer.domElement);
backendEl.textContent = (renderer.backend as { isWebGLBackend?: boolean })?.isWebGLBackend ? 'WebGL2' : 'WebGPU';

const scene = new THREE.Scene();
const fog = new THREE.FogExp2(0x4b5c58, 0.0085);
scene.fog = fog;
const camera = new THREE.PerspectiveCamera(
  portrait ? 56 : 44,
  innerWidth / innerHeight,
  0.15,
  420,
);
function resizeStorm() {
  fitCanvas(renderer, phoneMode, measuring);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = !measuring && camera.aspect < 1 ? 56 : 44;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resizeStorm);
if (portrait) camera.position.set(14.0, 7.2, 54.0);
else camera.position.set(22.0, 5.8, 39.0);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.target.set(portrait ? -10.5 : -9.8, 5.4, -7.8);
// The seeded funnel passes between the buildings here, clear of the tree on the right.
if (measuring) {
  camera.position.set(-4, 7, 32);
  controls.target.set(-9, 7, -3);
}
controls.maxPolarAngle = Math.PI * 0.49;
controls.update();

// ---- Supercell gradient sky dome (bright sage-amber horizon gap makes the dark funnel pop!) ----
const stormU = uniform(intensity);
const skyGeo = new THREE.SphereGeometry(260, 28, 18);
const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
skyMat.colorNode = Fn(() => {
  const dir: N = normalize(positionLocal);
  const h: N = max(float(0.0), dir.y);
  // Calm day sky
  const calmH: N = vec3(0.70, 0.80, 0.88);
  const calmZ: N = vec3(0.26, 0.45, 0.68);
  const calmCol: N = mix(calmH, calmZ, pow(h, float(0.55)));
  // Supercell Midwestern storm sky: glowing sage-amber break low on horizon, dark teal-slate canopy overhead!
  const stormH: N = vec3(0.50, 0.56, 0.46);
  const stormM: N = vec3(0.20, 0.28, 0.30);
  const stormZ: N = vec3(0.07, 0.10, 0.12);
  const lowBand: N = smoothstep(float(0.0), float(0.20), h);
  const hiBand: N = smoothstep(float(0.14), float(0.58), h);
  const stormCol: N = mix(mix(stormH, stormM, lowBand), stormZ, hiBand);
  // Subtle sunlit break behind the tornado (toward -X, -Z) so the dark rope silhouette separates crisply!
  const gapGlow: N = pow(max(float(0.0), dir.dot(normalize(vec3(-0.60, 0.08, -0.79)))), float(3.5))
    .mul(float(1.0).sub(smoothstep(float(0.05), float(0.32), h)));
  const finalStorm: N = stormCol.add(vec3(0.30, 0.28, 0.18).mul(gapGlow));
  return mix(calmCol, finalStorm, smoothstep(float(0.18), float(0.88), stormU));
})() as N;
scene.add(new THREE.Mesh(skyGeo, skyMat));

const hemi = new THREE.HemisphereLight(0xcddbc8, 0x3b4029, 1.35);
const sun = new THREE.DirectionalLight(0xffe7bc, 1.95);
sun.position.set(30, 32, 24);
const rim = new THREE.DirectionalLight(0xb2c9c2, 0.65);
rim.position.set(-24, 18, -32);
if (!phoneMode) {
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, near: 4, far: 120 });
}
scene.add(hemi, sun, rim);

// ---- Rolling prairie terrain + gravel farm track ----
const gHeight = (x: number, z: number): number => {
  // Keep farm pad around `(-6.5, -4)` flat so brick farmhouse, silo & fence sit completely flush!
  const padD = Math.hypot((x + 5.5) / 16, (z + 4.0) / 15);
  const flatMask = Math.max(0, Math.min(1, (padD - 0.85) / 0.7));
  const roll = Math.sin(x * 0.036) * Math.cos(z * 0.040) * 1.35 + Math.sin(x * 0.08 + z * 0.05) * 0.28;
  return roll * flatMask * flatMask;
};

function makePrairieTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#475628'; g.fillRect(0, 0, 512, 512);
  let s = 919;
  const rn = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0xffffffff; };
  for (let i = 0; i < 4800; i++) {
    const x = rn() * 512, y = rn() * 512, r = 2 + rn() * 14;
    const pick = rn();
    g.fillStyle = pick > 0.55 ? 'rgba(98, 114, 48, 0.16)' : pick > 0.2 ? 'rgba(48, 60, 26, 0.20)' : 'rgba(128, 116, 62, 0.11)';
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(16, 16);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const groundGeo = new THREE.PlaneGeometry(260, 260, 52, 52);
groundGeo.rotateX(-Math.PI / 2);
const gPos = groundGeo.attributes.position as THREE.BufferAttribute;
for (let i = 0; i < gPos.count; i++) gPos.setY(i, gHeight(gPos.getX(i), gPos.getZ(i)));
groundGeo.computeVertexNormals();
const ground = new THREE.Mesh(groundGeo, new THREE.MeshStandardMaterial({ map: makePrairieTex(), roughness: 0.96 }));
ground.receiveShadow = true;
scene.add(ground);

function makeGravelTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#6e6250'; g.fillRect(0, 0, 256, 256);
  let s = 4401;
  const rn = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0xffffffff; };
  // Tire ruts along center
  g.fillStyle = 'rgba(72, 62, 48, 0.45)';
  g.fillRect(46, 0, 38, 256); g.fillRect(172, 0, 38, 256);
  for (let i = 0; i < 3000; i++) {
    const x = rn() * 256, y = rn() * 256, r = 0.8 + rn() * 2.2;
    g.fillStyle = rn() > 0.5 ? 'rgba(148,136,118,0.28)' : 'rgba(64,56,44,0.28)';
    g.fillRect(x, y, r, r);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 10);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const trackGeo = new THREE.PlaneGeometry(5.6, 110, 8, 26);
trackGeo.rotateX(-Math.PI / 2);
trackGeo.rotateY(0.18);
const tPos = trackGeo.attributes.position as THREE.BufferAttribute;
for (let i = 0; i < tPos.count; i++) {
  const tx = tPos.getX(i) + 5.6, tz = tPos.getZ(i) + 6;
  tPos.setXYZ(i, tx, gHeight(tx, tz) + 0.04, tz);
}
trackGeo.computeVertexNormals();
scene.add(new THREE.Mesh(trackGeo, new THREE.MeshStandardMaterial({ map: makeGravelTex(), roughness: 0.96 })));

// Keep the funnel clear at first, but let a phone visitor switch the wind.
const panel = document.getElementById('panel')!;
const controlsButton = document.getElementById('stormControls')!;
const compact = matchMedia('(max-width: 560px), (max-height: 520px)');
const still = params.get('still') === '1';
const cleanShot = still || measuring;
function setPanel(open: boolean) {
  panel.hidden = !open;
  controlsButton.setAttribute('aria-expanded', String(open));
  controlsButton.textContent = open ? 'Close controls' : 'Storm controls';
}
function fitControls() {
  controlsButton.hidden = cleanShot || !compact.matches;
  setPanel(params.get('hud') === '1' || (cleanShot ? !phoneMode && !still : !compact.matches));
}
fitControls();
compact.addEventListener('change', fitControls);
controlsButton.onclick = () => setPanel(panel.hidden);

// ---- Helper: procedural farmhouse clapboard, red barn board-and-batten, shingles & warm lit window textures ----
function makeClapboardTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ddd6c7'; g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 16) {
    const gr = g.createLinearGradient(0, y, 0, y + 16);
    gr.addColorStop(0.0, '#ece6d8'); gr.addColorStop(0.84, '#d6cebe'); gr.addColorStop(1.0, '#9c9484');
    g.fillStyle = gr; g.fillRect(0, y, 256, 16);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function makeBarnBoardTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#7e2922'; g.fillRect(0, 0, 256, 256);
  let s = 5113;
  const rn = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0xffffffff; };
  for (let x = 0; x < 256; x += 16) {
    const d = Math.round((rn() - 0.5) * 18);
    g.fillStyle = `rgb(${128 + d},${42 + Math.round(d * 0.4)},${34 + Math.round(d * 0.4)})`;
    g.fillRect(x, 0, 14, 256);
    g.fillStyle = '#4c1814'; g.fillRect(x + 14, 0, 2, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function makeShingleTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2d3136'; g.fillRect(0, 0, 256, 256);
  let s = 6199;
  const rn = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0xffffffff; };
  for (let r = 0; r < 16; r++) {
    const off = (r % 2) * 16;
    for (let col = -1; col < 9; col++) {
      const v = Math.round(42 + rn() * 20);
      g.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      g.fillRect(col * 32 + off + 1, r * 16 + 1, 30, 14);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 2); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildFarmWindow(lit: boolean): THREE.Group {
  const wg = new THREE.Group();
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xebe6db, roughness: 0.72 });
  const shutterMat = new THREE.MeshStandardMaterial({ color: 0x264436, roughness: 0.78 });
  const paneMat = lit
    ? new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 1.05, 0.48) })
    : new THREE.MeshStandardMaterial({ color: 0x22303c, roughness: 0.22, metalness: 0.45 });
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.56, 0.14), trimMat);
  const pane = new THREE.Mesh(new THREE.BoxGeometry(0.96, 1.32, 0.16), paneMat);
  const barH = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.06, 0.19), trimMat);
  const barV = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.34, 0.19), trimMat);
  const sill = new THREE.Mesh(new THREE.BoxGeometry(1.30, 0.10, 0.24), trimMat);
  sill.position.y = -0.80;
  for (const sx of [-0.74, 0.74]) {
    if (phoneMode) break;
    const sh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.50, 0.08), shutterMat);
    sh.position.set(sx, 0, 0.06);
    wg.add(sh);
  }
  if (phoneMode) {
    wg.add(frame, pane);
  } else {
    wg.add(frame, pane, barH, barV, sill);
  }
  return wg;
}

// ---- 1A. CLASSIC PITCHED-ROOF WHITE CLAPBOARD FARMHOUSE (with wrap porch, shutters, chimney & warm glow!) ----
const FARM_X = -2.2, FARM_Z = -3.8;
const clapMat = new THREE.MeshStandardMaterial({ map: makeClapboardTex(), roughness: 0.85 });
const trimWhiteMat = new THREE.MeshStandardMaterial({ color: 0xeee9df, roughness: 0.72 });
const roofShingleMat = new THREE.MeshStandardMaterial({ map: makeShingleTex(), roughness: 0.90 });
const stoneBaseMat = new THREE.MeshStandardMaterial({ color: 0x67635b, roughness: 0.95 });
const brickChimneyMat = new THREE.MeshStandardMaterial({ color: 0x7a3428, roughness: 0.90 });

const houseGroup = new THREE.Group();
houseGroup.position.set(FARM_X, gHeight(FARM_X, FARM_Z), FARM_Z);
houseGroup.rotation.y = 0.26;
scene.add(houseGroup);

const hFound = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.65, 6.8), stoneBaseMat);
hFound.position.y = 0.325;
const hBody = new THREE.Mesh(new THREE.BoxGeometry(8.3, 5.4, 6.5), clapMat);
hBody.position.y = 3.35;
hBody.castShadow = hBody.receiveShadow = true;
// Pitched triangular gable roof extruded along X!
const gableShape = new THREE.Shape();
gableShape.moveTo(-3.95, 0); gableShape.lineTo(0, 3.05); gableShape.lineTo(3.95, 0); gableShape.closePath();
const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 9.1, bevelEnabled: false });
gableGeo.rotateY(Math.PI * 0.5);
gableGeo.translate(-4.55, 6.02, 0);
const hRoof = new THREE.Mesh(gableGeo, roofShingleMat);
hRoof.castShadow = hRoof.receiveShadow = true;
// Inner white clapboard gable ends closing roof flush
const gEndShape = new THREE.Shape();
gEndShape.moveTo(-3.26, 0); gEndShape.lineTo(0, 2.75); gEndShape.lineTo(3.26, 0); gEndShape.closePath();
const gEndGeo = new THREE.ExtrudeGeometry(gEndShape, { depth: 8.32, bevelEnabled: false });
gEndGeo.rotateY(Math.PI * 0.5);
gEndGeo.translate(-4.16, 6.0, 0);
const hGableEnd = new THREE.Mesh(gEndGeo, clapMat);
// Brick chimney poking through back slope
const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.92, 2.8, 0.92), brickChimneyMat);
chimney.position.set(2.2, 8.2, -1.2);
const chimCap = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.16, 1.12), stoneBaseMat);
chimCap.position.set(2.2, 9.65, -1.2);
// Covered front porch (+Z) with columns, railing, porch steps & shed roof
const porchDeck = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.55, 2.3), new THREE.MeshStandardMaterial({ color: 0x6f5a44, roughness: 0.88 }));
porchDeck.position.set(0, 0.275, 4.35);
const porchRoof = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.20, 2.75), roofShingleMat);
porchRoof.position.set(0, 3.30, 4.45);
porchRoof.rotation.x = 0.20;
houseGroup.add(hFound, hBody, hRoof, hGableEnd, chimney, chimCap, porchDeck, porchRoof);
for (const px of [-3.9, -1.35, 1.35, 3.9]) {
  const col = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.65, 0.18), trimWhiteMat);
  col.position.set(px, 1.85, 5.25);
  houseGroup.add(col);
}
for (const [rx, rw] of [[-2.62, 2.45], [2.62, 2.45]] as [number, number][]) {
  const rail = new THREE.Mesh(new THREE.BoxGeometry(rw, 0.10, 0.12), trimWhiteMat);
  rail.position.set(rx, 1.35, 5.25);
  houseGroup.add(rail);
}
const frontDoor = new THREE.Mesh(new THREE.BoxGeometry(1.15, 2.25, 0.14), new THREE.MeshStandardMaterial({ color: 0x4c2b1a, roughness: 0.72 }));
frontDoor.position.set(0, 1.72, 3.26);
houseGroup.add(frontDoor);
// Farmhouse windows (warm glowing interior contrast against the dark storm!)
for (const [wx, wy, wz, ry, lit] of [
  [-2.5, 2.1, 3.26, 0, true], [2.5, 2.1, 3.26, 0, true],
  [-2.5, 4.65, 3.26, 0, true], [0.0, 4.65, 3.26, 0, false], [2.5, 4.65, 3.26, 0, true],
  [4.16, 2.1, -1.2, Math.PI * 0.5, false], [4.16, 4.65, -1.2, Math.PI * 0.5, true],
  [4.16, 2.1, 1.2, Math.PI * 0.5, true], [4.16, 4.65, 1.2, Math.PI * 0.5, false],
] as [number, number, number, number, boolean][]) {
  const w = buildFarmWindow(lit);
  w.position.set(wx, wy, wz);
  w.rotation.y = ry;
  houseGroup.add(w);
}
// Warm porch lantern light
const porchLight = new THREE.PointLight(0xffb55c, 22, 14, 1.7);
porchLight.position.set(0.0, 2.75, 4.35);
houseGroup.add(porchLight);

// ---- 1B. WEATHERED RED GAMBREL-ROOF BARN (`feat/collapse` tears off the windward loft & roof bay!) ----
const BARN_X = -16.8, BARN_Z = -9.0;
const barnGroup = new THREE.Group();
barnGroup.position.set(BARN_X, gHeight(BARN_X, BARN_Z), BARN_Z);
barnGroup.rotation.y = 0.34;
scene.add(barnGroup);

const barnMat = new THREE.MeshStandardMaterial({ map: makeBarnBoardTex(), roughness: 0.92 });
const barnFound = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.55, 8.2), stoneBaseMat);
barnFound.position.y = 0.275;
const barnBody = new THREE.Mesh(new THREE.BoxGeometry(10.4, 5.2, 7.8), barnMat);
barnBody.position.y = 3.15;
barnBody.castShadow = barnBody.receiveShadow = true;
// Iconic gambrel 2-slope roof profile!
const gamShape = new THREE.Shape();
gamShape.moveTo(-4.45, 0); gamShape.lineTo(-3.2, 2.8); gamShape.lineTo(0, 4.45);
gamShape.lineTo(3.2, 2.8); gamShape.lineTo(4.45, 0); gamShape.closePath();
const gamGeo = new THREE.ExtrudeGeometry(gamShape, { depth: 11.2, bevelEnabled: false });
gamGeo.rotateY(Math.PI * 0.5); gamGeo.translate(-5.6, 5.72, 0);
const barnRoof = new THREE.Mesh(gamGeo, roofShingleMat);
barnRoof.castShadow = barnRoof.receiveShadow = true;
// White corner trim boards & double X-braced sliding barn doors (+Z)
for (const sx of [-5.18, 5.18]) for (const sz of [-3.88, 3.88]) {
  const ct = new THREE.Mesh(new THREE.BoxGeometry(0.18, 5.2, 0.18), trimWhiteMat);
  ct.position.set(sx, 3.15, sz); barnGroup.add(ct);
}
for (const dx of [-1.05, 1.05]) {
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.98, 3.1, 0.12), barnMat);
  door.position.set(dx, 2.08, 3.94); barnGroup.add(door);
  const frameT = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.12, 0.16), trimWhiteMat); frameT.position.set(dx, 3.6, 3.96);
  const frameB = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.12, 0.16), trimWhiteMat); frameB.position.set(dx, 0.56, 3.96);
  const x1 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.5, 0.15), trimWhiteMat); x1.position.set(dx, 2.08, 3.96); x1.rotation.z = 0.55;
  const x2 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.5, 0.15), trimWhiteMat); x2.position.set(dx, 2.08, 3.96); x2.rotation.z = -0.55;
  barnGroup.add(frameT, frameB, x1, x2);
}
// Cupola vent on barn ridge + hayloft opening
const cupola = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.15, 1.6), barnMat);
cupola.position.y = 10.35;
const cupolaRoof = new THREE.Mesh(new THREE.ConeGeometry(1.4, 0.9, 4), roofShingleMat);
cupolaRoof.rotation.y = Math.PI * 0.25; cupolaRoof.position.y = 11.35;
const hayDoor = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.5, 0.14), new THREE.MeshStandardMaterial({ color: 0x201510, roughness: 0.95 }));
hayDoor.position.set(0, 6.2, 3.94);
const hayTrim = new THREE.Mesh(new THREE.BoxGeometry(1.88, 1.68, 0.08), trimWhiteMat);
hayTrim.position.set(0, 6.2, 3.90);
barnGroup.add(barnFound, barnBody, barnRoof, cupola, cupolaRoof, hayTrim, hayDoor);

// Real `feat/collapse` SupportGraph driving storm-ripped barn roof planks & rubble!
const farmFrame = collapseFrame({
  ...buildingDesign({ kind: 'brick', seed: 17, wear: 0.45, palette: 1, machines: 0 }),
  floors: 2, width: 10.4, depth: 7.8, bays: 3, storey: 2.8,
});
const farmRubbleFn = rubbleFor(17, true);
const memberObjs = new Map<string, THREE.Group>();
const fallenMembers = new Map<string, { m: Member; t: number; blown?: boolean; vx: number; vy: number; vz: number }>();

for (const p of farmFrame.members.values()) {
  const grp = new THREE.Group();
  barnGroup.add(grp);
  memberObjs.set(p.id, grp);
  if (p.kind === 'bay' && p.column === 0) {
    // Windward barn bay roof/wall planks that tear loose during the tornado!
    const plank = new THREE.Mesh(new THREE.BoxGeometry(p.size[0] * 0.92, p.size[1] * 0.42, p.size[2] * 0.25), p.floor >= 1 ? roofShingleMat : barnMat);
    plank.position.set(-4.9 + p.center[0] * 0.2, 3.6 + p.floor * 2.3, p.center[2] * 0.45);
    plank.castShadow = true;
    grp.add(plank);
  }
}

const RUBBLE_MAT = new THREE.MeshStandardMaterial({ color: 0x6f2d26, roughness: 0.95 });
const rubbleInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.10, 1.15), RUBBLE_MAT, 64);
rubbleInst.count = 0;
rubbleInst.frustumCulled = false;
barnGroup.add(rubbleInst);

let roofCollapsed = false;
function resetFarm(): void {
  roofCollapsed = false;
  farmFrame.reset();
  fallenMembers.clear();
  rubbleInst.count = 0;
  for (const [, grp] of memberObjs) { grp.position.set(0, 0, 0); grp.rotation.set(0, 0, 0); }
}
function triggerRoofCollapse(blowAway = true): void {
  if (roofCollapsed) return;
  roofCollapsed = true;
  const targets = farmFrame.posts.slice(0, 2);
  for (const p of targets) {
    for (const m of farmFrame.cut(p.id)) {
      if (!fallenMembers.has(m.id)) {
        fallenMembers.set(m.id, {
          m, t: 0, blown: blowAway && m.kind === 'bay' && m.floor >= 1,
          vx: -6.5 - m.column * 1.8, vy: 2.8 + m.floor * 1.5, vz: -2.8,
        });
      }
    }
  }
  const rTmp = new THREE.Object3D();
  let rn = 0;
  for (const { m } of fallenMembers.values()) {
    const frags = farmRubbleFn(m);
    for (let k = 0; k < frags.length && rn < 64; k++) {
      const f = frags[k];
      rTmp.position.set(-4.8 + f.center[0] * 0.35, Math.max(0.10, f.center[1] * 0.25), f.center[2] * 0.55);
      rTmp.rotation.set(f.spin * 0.5, f.spin * 1.2, f.spin * 0.4);
      rTmp.scale.setScalar(0.8 + (k % 4) * 0.35);
      rTmp.updateMatrix();
      rubbleInst.setMatrixAt(rn++, rTmp.matrix);
    }
  }
  rubbleInst.count = rn;
  rubbleInst.instanceMatrix.needsUpdate = true;
}

// Galvanized metal farm grain silo + dome cap standing cleanly LEFT of the red barn (never behind farmhouse!)
const siloGroup = new THREE.Group();
const SILO_X = BARN_X - 7.8, SILO_Z = BARN_Z + 0.6;
const siloMat = new THREE.MeshStandardMaterial({ color: 0xa0a9ad, metalness: 0.62, roughness: 0.38 });
const siloBody = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.05, 9.8, 18), siloMat);
siloBody.position.y = 4.9; siloBody.castShadow = siloBody.receiveShadow = true;
const siloDome = new THREE.Mesh(new THREE.SphereGeometry(2.06, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), siloMat);
siloDome.position.y = 9.8;
siloGroup.add(siloBody, siloDome);
siloGroup.position.set(SILO_X, gHeight(SILO_X, SILO_Z), SILO_Z);
scene.add(siloGroup);

// Golden round hay bales near the split-rail fence (1 instanced draw!)
const hayMat = new THREE.MeshStandardMaterial({ color: 0x9b8244, roughness: 0.96 });
const hayInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.68, 0.68, 1.15, 14), hayMat, 4);
const hTmp = new THREE.Object3D();
([[2.4, -8.5, 0.4], [0.8, -9.2, 0.25], [1.7, -7.8, 0.6], [-1.8, 5.2, 0.9]] as [number, number, number][]).forEach(([hx, hz, ry], i) => {
  hTmp.position.set(hx, gHeight(hx, hz) + 0.68, hz);
  hTmp.rotation.set(Math.PI * 0.5, ry, 0);
  hTmp.updateMatrix();
  hayInst.setMatrixAt(i, hTmp.matrix);
});
scene.add(hayInst);

// Weathered split-rail wooden fence & utility poles with sagging power lines
const fenceMat = new THREE.MeshStandardMaterial({ color: 0x5c4734, roughness: 0.94 });
const fPostGeo = new THREE.BoxGeometry(0.13, 1.25, 0.13);
const fRailGeo = new THREE.BoxGeometry(3.2, 0.09, 0.07);
const fenceGroup = new THREE.Group();
for (let i = 0; i < 11; i++) {
  const fx = 9.8 + i * 0.34, fz = 17 - i * 3.1, fy = gHeight(fx, fz);
  const fp = new THREE.Mesh(fPostGeo, fenceMat); fp.position.set(fx, fy + 0.62, fz); fenceGroup.add(fp);
  if (i < 10) {
    for (const rh of [0.52, 0.98]) {
      const rl = new THREE.Mesh(fRailGeo, fenceMat);
      rl.position.set(fx + 0.17, fy + rh, fz - 1.55);
      rl.rotation.y = Math.PI * 0.5 - 0.11;
      fenceGroup.add(rl);
    }
  }
}
const poleTops: THREE.Vector3[] = [];
for (const pz of [16, -6, -28]) {
  const px = 8.4 + pz * 0.08, py = gHeight(px, pz);
  const poleM = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 7.6, 8), fenceMat);
  poleM.position.set(px, py + 3.8, pz);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.14, 0.14), fenceMat);
  arm.position.set(px, py + 7.1, pz);
  fenceGroup.add(poleM, arm);
  poleTops.push(new THREE.Vector3(px, py + 7.15, pz));
}
// Sagging catenary power wires linking utility poles
const wireMat = new THREE.LineBasicMaterial({ color: 0x1b2024 });
for (const offX of [-0.9, 0.9]) {
  const pts: THREE.Vector3[] = [];
  for (let s = 0; s < poleTops.length - 1; s++) {
    const a = poleTops[s], b = poleTops[s + 1];
    for (let k = 0; k <= 10; k++) {
      const t = k / 10;
      pts.push(new THREE.Vector3(a.x + (b.x - a.x) * t + offX, a.y + (b.y - a.y) * t - Math.sin(t * Math.PI) * 0.65, a.z + (b.z - a.z) * t));
    }
  }
  fenceGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireMat));
}
scene.add(fenceGroup);

// ---- 2. REAL `hyperTrees` GROVE (oak, maple, spruce) — bright translucent storm-lit foliage! ----
const texLib = buildHyperTextureLibrary(256, 256);
const speciesList: HyperSpecies[] = ['oak', 'maple', 'spruce'];
const treeSlots: { root: THREE.Group; x: number; z: number; baseY: number; scale: number; phase: number; sp: HyperSpecies; bendU: { value: THREE.Vector3 } }[] = [];
const treePlacements: [number, number, HyperSpecies, number][] = [
  [12.4, -0.5, 'oak', 1.12],
  [16.2, -8.5, 'maple', 1.05],
  [14.2, 8.2, 'oak', 0.92],
  [-24.5, 1.5, 'oak', 1.05],
  [-29.5, -10.5, 'spruce', 1.18],
  [9.8, -16.5, 'spruce', 1.14],
  [-1.5, -24.5, 'oak', 1.06],
  [-20.5, -28.0, 'oak', 1.12],
  [-36.0, -24.0, 'spruce', 1.25],
];
const activeTrees = phoneMode ? treePlacements.slice(0, 4) : treePlacements;

const spCache = new Map<HyperSpecies, ReturnType<typeof buildHyperSpeciesGeometry>>();
for (const sp of speciesList) spCache.set(sp, buildHyperSpeciesGeometry(sp, 0));

for (let i = 0; i < activeTrees.length; i++) {
  const [tx, tz, sp, sc] = activeTrees[i];
  const sg = spCache.get(sp)!;
  // Foreground trees at `lod[0]`, far at `lod[1]`, phone at `lod[2]` using canonical Job 167 `createHyperTreeMaterial`!
  const geo = sg.lod[phoneMode ? 2 : i < 4 ? 0 : 1];
  const bendU = uniform(new THREE.Vector3(0, 0, 0));
  const handle = createHyperTreeMaterial(sp, texLib, {
    sunDir: sun.position.clone().normalize(),
    sunColor: 0xffe4bc,
    sssStrength: 0.90,
    aoFloor: 0.56,
    bend: bendU,
  });

  const mesh = new THREE.Mesh(geo, handle.material);
  mesh.castShadow = !phoneMode;
  mesh.receiveShadow = true;
  const root = new THREE.Group();
  const baseY = gHeight(tx, tz);
  root.position.set(tx, baseY, tz);
  root.scale.setScalar(sc);
  root.rotation.y = i * 1.9;
  root.add(mesh);
  scene.add(root);
  treeSlots.push({ root, x: tx, z: tz, baseY, scale: sc, phase: i * 1.7, sp, bendU });
}

// Torn instanced leaves ripped off the `hyperTrees` crowns with full 3D radial spread!
const LEAF_N = phoneMode ? 90 : 240;
const tornLeafGeo = new THREE.PlaneGeometry(0.16, 0.22);
const tornLeafMat = new THREE.MeshLambertMaterial({ color: 0x5c7d36, side: THREE.DoubleSide });
const tornLeaves = new THREE.InstancedMesh(tornLeafGeo, tornLeafMat, LEAF_N);
let lsSeed = 7731;
const lRng = () => { lsSeed = (Math.imul(lsSeed, 1664525) + 1013904223) >>> 0; return lsSeed / 0xffffffff; };
const leafState = Array.from({ length: LEAF_N }, (_, i) => {
  const src = treeSlots[i % treeSlots.length];
  return {
    x: src.x + (lRng() - 0.5) * 14, y: src.baseY + 2.5 + lRng() * 8.5, z: src.z + (lRng() - 0.5) * 14,
    rx: lRng() * 6.28, ry: lRng() * 6.28, life: lRng() * 3.5, sp: i % treeSlots.length,
  };
});
scene.add(tornLeaves);

// Smaller ragged wood splinters / roof shingles spun tightly INSIDE the tornado vortex (never floating high pencils!)
const DEBRIS_N = phoneMode ? 12 : 28;
const debrisGeo = new THREE.BoxGeometry(0.16, 0.04, 0.58);
const debrisMesh = new THREE.InstancedMesh(debrisGeo, new THREE.MeshStandardMaterial({ color: 0x5a422b, roughness: 0.92 }), DEBRIS_N);
const debrisState = Array.from({ length: DEBRIS_N }, (_, i) => ({
  angle: (i / DEBRIS_N) * Math.PI * 2, y: 0.8 + (i % 10) * 1.15, rMul: 0.72 + (i % 4) * 0.16, spin: 2.8 + (i % 5) * 0.65,
}));
scene.add(debrisMesh);

// ---- 3. LUSH PRAIRIE OLIVE-GREEN MEADOW GRASS (`buildTallGrassGeometry` + `buildGrassClumpGeometry`) ----
const TALL_COUNT = phoneMode ? 480 : 1280;
const LOW_COUNT = phoneMode ? 520 : 1500;
const tallGeo = buildTallGrassGeometry();
const lowGeo = buildGrassClumpGeometry();
// Multiply the grayscale AO/tip vertex colors by rich Midwestern prairie olive-green!
// Subtle olive emissive keeps back-facing double-sided blades from flashing black under grazing sun.
const tallGrassMat = new THREE.MeshLambertMaterial({ color: 0x6c8438, emissive: 0x1d260d, vertexColors: true, side: THREE.DoubleSide });
const lowGrassMat = new THREE.MeshLambertMaterial({ color: 0x57702d, emissive: 0x18210b, vertexColors: true, side: THREE.DoubleSide });
const tallMesh = new THREE.InstancedMesh(tallGeo, tallGrassMat, TALL_COUNT);
const lowMesh = new THREE.InstancedMesh(lowGeo, lowGrassMat, LOW_COUNT);
tallMesh.frustumCulled = lowMesh.frustumCulled = false;

interface GrassRec { x: number; z: number; y: number; s: number; p: number; }
const tallData: GrassRec[] = [];
const lowData: GrassRec[] = [];
let gs = 104729;
const gRng = () => { gs = (Math.imul(gs, 1664525) + 1013904223) >>> 0; return gs / 0xffffffff; };
const clearYard = (x: number, z: number) =>
  Math.hypot(x - FARM_X, z - FARM_Z) < 7.2 ||
  Math.hypot(x - BARN_X, z - BARN_Z) < 7.8 ||
  Math.hypot(x - SILO_X, z - SILO_Z) < 3.0 ||
  Math.abs(x - (5.6 + z * 0.18)) < 2.6;

for (let i = 0; i < TALL_COUNT; i++) {
  const x = (gRng() - 0.5) * 56, z = (gRng() - 0.5) * 46 + 4;
  if (clearYard(x, z)) continue;
  tallData.push({ x, z, y: gHeight(x, z), s: 0.78 + gRng() * 0.62, p: gRng() * Math.PI * 2 });
}
for (let i = 0; i < LOW_COUNT; i++) {
  const x = (gRng() - 0.5) * 46, z = (gRng() - 0.5) * 42 + 6;
  if (clearYard(x, z)) continue;
  lowData.push({ x, z, y: gHeight(x, z), s: 0.92 + gRng() * 0.72, p: gRng() * Math.PI * 2 });
}
tallMesh.count = tallData.length;
lowMesh.count = lowData.length;
scene.add(tallMesh, lowMesh);

// ---- 4. YARD FLAGPOLE + LOOSE WOODEN CRATE querying the exact same `WindField` ----
const FLAG_X = 5.4, FLAG_Z = 5.6;
const flagBaseY = gHeight(FLAG_X, FLAG_Z);
const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 6.0, 8), new THREE.MeshStandardMaterial({ color: 0x8b95a5, metalness: 0.72, roughness: 0.35 }));
pole.position.set(FLAG_X, flagBaseY + 3.0, FLAG_Z);
scene.add(pole);
const flagGeo = new THREE.PlaneGeometry(2.2, 1.15, 18, 8);
flagGeo.translate(1.1, 0, 0);
const flagCols = new Float32Array(flagGeo.attributes.position.count * 3);
for (let i = 0; i < flagGeo.attributes.position.count; i++) {
  const y = flagGeo.attributes.position.getY(i);
  const c = Math.abs(y) < 0.18 ? [0.92, 0.74, 0.24] : [0.72, 0.18, 0.18];
  flagCols[i * 3] = c[0]; flagCols[i * 3 + 1] = c[1]; flagCols[i * 3 + 2] = c[2];
}
flagGeo.setAttribute('color', new THREE.BufferAttribute(flagCols, 3));
const flagMesh = new THREE.Mesh(flagGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.80, side: THREE.DoubleSide }));
flagMesh.position.set(FLAG_X, flagBaseY + 5.3, FLAG_Z);
scene.add(flagMesh);

const boxPos = new THREE.Vector3(3.4, gHeight(3.4, 3.6) + 0.45, 3.6);
const boxVel = new THREE.Vector3();
const looseBox = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), new THREE.MeshStandardMaterial({ color: 0x8d6338, roughness: 0.86 }));
looseBox.castShadow = !phoneMode;
scene.add(looseBox);

// ---- 5. SCULPTED S-CURVED VOLUMETRIC SUPERCELL FUNNEL (176 soft layered sprites — ZERO cone!) ----
function makeCloudPuffTex(r: number, g: number, b: number, peakA: number): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const ctx = c.getContext('2d')!;
  const rg = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  rg.addColorStop(0.0, `rgba(${r},${g},${b},${peakA})`);
  rg.addColorStop(0.38, `rgba(${r},${g},${b},${(peakA * 0.68).toFixed(2)})`);
  rg.addColorStop(0.72, `rgba(${r},${g},${b},${(peakA * 0.22).toFixed(2)})`);
  rg.addColorStop(1.0, `rgba(${r},${g},${b},0.0)`);
  ctx.fillStyle = rg; ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const darkCoreTex = makeCloudPuffTex(26, 33, 38, 0.78);
const midSlateTex = makeCloudPuffTex(64, 76, 80, 0.62);
const rimLightTex = makeCloudPuffTex(142, 152, 148, 0.50);
const dustCollarTex = makeCloudPuffTex(108, 92, 68, 0.62);

const funnelGroup = new THREE.Group();
const PUFF_N = phoneMode ? 36 : 168;
const puffs: { sp: THREE.Sprite; h: number; ang: number; jitterR: number; sc: number; spd: number; isRim: boolean }[] = [];
for (let i = 0; i < PUFF_N; i++) {
  const h = i / (PUFF_N - 1);
  const isDust = h < 0.14;
  const isRim = !isDust && i % 4 === 1;
  const isCore = !isDust && !isRim && i % 2 === 0;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: isDust ? dustCollarTex : isCore ? darkCoreTex : isRim ? rimLightTex : midSlateTex,
    transparent: true, depthWrite: false, opacity: 0.7,
  }));
  const phoneBoost = phoneMode ? 1.55 : 1.0;
  // Tighter sculpted vortex base expanding up cleanly into the flared wall cloud!
  const baseSc = (isDust ? (3.8 + (i % 4) * 1.1) : (1.8 + Math.pow(h, 2.2) * 7.8 + (i % 4) * 0.55)) * phoneBoost;
  sp.scale.set(baseSc * 1.4, baseSc * 0.88, 1);
  funnelGroup.add(sp);
  puffs.push({ sp, h, ang: i * 2.39996, jitterR: 0.25 + (i % 4) * 0.14, sc: baseSc, spd: 3.8 - h * 2.4, isRim });
}
scene.add(funnelGroup);

// Tiered brooding mesocyclone wall cloud overhead
const wallGroup = new THREE.Group();
const wallN = phoneMode ? 10 : 34;
for (let i = 0; i < wallN; i++) {
  const a = (i / wallN) * Math.PI * 2;
  const ringR = i % 2 === 0 ? 10 + (i % 4) * 3 : 22 + (i % 5) * 4.5;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: i % 3 === 0 ? darkCoreTex : midSlateTex, transparent: true, depthWrite: false, opacity: 0.82,
  }));
  sp.position.set(Math.cos(a) * ringR, 23.0 + (i % 3) * 2.1, Math.sin(a) * ringR);
  sp.scale.set(28 + (i % 4) * 8, 9.5 + (i % 3) * 2.5, 1);
  wallGroup.add(sp);
}
scene.add(wallGroup);

// ---- 6. SUBTLE TRANSLUCENT SLANTING RAIN STREAKS ----
function makeRainStreakTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 8; c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0.0, 'rgba(205,220,228,0.0)');
  gr.addColorStop(0.45, 'rgba(205,220,228,0.68)');
  gr.addColorStop(0.85, 'rgba(205,220,228,0.18)');
  gr.addColorStop(1.0, 'rgba(205,220,228,0.0)');
  g.fillStyle = gr; g.fillRect(2, 0, 4, 64);
  return new THREE.CanvasTexture(c);
}
const RAIN_N = phoneMode ? 120 : 280;
const rainMat = new THREE.MeshBasicMaterial({
  map: makeRainStreakTex(), transparent: true, opacity: 0.20, depthWrite: false, side: THREE.DoubleSide,
});
const rainMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.016, 0.68), rainMat, RAIN_N);
const rainPts = Array.from({ length: RAIN_N }, () => ({ x: (gRng() - 0.5) * 60, y: gRng() * 20, z: (gRng() - 0.5) * 48 }));
scene.add(rainMesh);

// ---- 7. WIND AGREEMENT ARROWS (OFF by default per `12:25 UTC`) ----
const arrowTargets: [number, number, number][] = [
  [FLAG_X, flagBaseY + 6.9, FLAG_Z],
  [12.4, gHeight(12.4, -0.5) + 8.5, -0.5],
  [0, gHeight(0, 0) + 2.4, 0],
  [boxPos.x, boxPos.y + 1.5, boxPos.z],
];
const arrows: THREE.ArrowHelper[] = arrowTargets.map((p) => {
  const a = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(...p), 2.6, 0x38bdf8, 0.55, 0.34);
  a.visible = showArrows;
  scene.add(a);
  return a;
});

function resetBox(): void { boxPos.set(3.4, gHeight(3.4, 3.6) + 0.45, 3.6); boxVel.set(0, 0, 0); }

const syncPresets = () => {
  intSlider.value = String(intensity);
  intVal.textContent = `${Math.round(intensity * 100)}%`;
  document.getElementById('pBreeze')?.classList.toggle('active', intensity < 0.25);
  document.getElementById('pGale')?.classList.toggle('active', intensity >= 0.25 && intensity < 0.58);
  document.getElementById('pStorm')?.classList.toggle('active', intensity >= 0.58 && intensity < 0.78);
  document.getElementById('pTor')?.classList.toggle('active', intensity >= 0.78);
  document.getElementById('arrowsBtn')?.classList.toggle('active', showArrows);
  document.getElementById('phoneBtn')?.classList.toggle('active', phoneMode);
};
document.getElementById('pBreeze')!.onclick = () => { intensity = 0.08; field.intensity = intensity; resetBox(); resetFarm(); syncPresets(); };
document.getElementById('pGale')!.onclick = () => { intensity = 0.44; field.intensity = intensity; resetBox(); resetFarm(); syncPresets(); };
document.getElementById('pStorm')!.onclick = () => { intensity = 0.68; field.intensity = intensity; resetBox(); resetFarm(); syncPresets(); };
document.getElementById('pTor')!.onclick = () => { intensity = 0.96; field.intensity = intensity; resetBox(); resetFarm(); syncPresets(); };
intSlider.oninput = () => { intensity = Number(intSlider.value); field.intensity = intensity; syncPresets(); };
seedInp.onchange = () => { seed = Number(seedInp.value) || 44; field.setSeed(seed); resetBox(); resetFarm(); };
document.getElementById('arrowsBtn')!.onclick = () => { showArrows = !showArrows; syncPresets(); };
document.getElementById('resetBoxBtn')!.onclick = () => { resetBox(); resetFarm(); };
document.getElementById('phoneBtn')!.onclick = () => {
  phoneMode = !phoneMode;
  resizeStorm();
  syncPresets();
};
syncPresets();

const tmpW: WindSample = { vx: 0, vy: 0, vz: 0, speed: 0, gust: 0, vortexInfluence: 0, angleRad: 0 };
const tmpObj = new THREE.Object3D();
const tmpDir = new THREE.Vector3();
const upVec = new THREE.Vector3(0, 1, 0);
const fBasePos = (flagGeo.attributes.position as THREE.BufferAttribute).array.slice() as Float32Array;
const axisTmp = new THREE.Vector3();
const fogCalmCol = new THREE.Color(0x9cb4c2);
const fogStormCol = new THREE.Color(0x4c584e);
let simT = measuring ? 16.6 : 0, lastMs = measuring ? 0 : performance.now(), frames = 0;

if (wantCollapsed) triggerRoofCollapse(true);

function updateGrass(mesh: THREE.InstancedMesh, data: GrassRec[], gain: number): void {
  for (let i = 0; i < data.length; i++) {
    const gd = data[i];
    field.sample(gd.x, gd.y + 0.35, gd.z, simT, tmpW);
    const lean = Math.min(1.12, tmpW.speed * gain + Math.sin(simT * 3.6 + gd.p) * (0.04 + tmpW.gust * 0.11));
    tmpObj.position.set(gd.x, gd.y, gd.z);
    tmpObj.quaternion.setFromAxisAngle(axisTmp.set(-tmpW.vz, 0, tmpW.vx).normalize(), lean);
    tmpObj.scale.setScalar(gd.s);
    tmpObj.updateMatrix();
    mesh.setMatrixAt(i, tmpObj.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

function loop(stamp: number): void {
  const now = measuring ? stamp : performance.now();
  const dt = Math.min(0.05, (now - lastMs) / 1000);
  lastMs = now;
  simT += dt;

  const k = intensity;
  stormU.value = k;
  fog.color.lerpColors(fogCalmCol, fogStormCol, Math.min(1, k * 1.1));
  fog.density = 0.0045 + k * 0.0055;
  sun.intensity = 2.05 - k * 0.92;
  hemi.intensity = 1.40 - k * 0.32;

  // 1. Flag
  field.sample(FLAG_X, flagBaseY + 5.3, FLAG_Z, simT, tmpW);
  flagMesh.rotation.y = -tmpW.angleRad;
  const fPos = flagGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < fPos.count; i++) {
    const bx = fBasePos[i * 3], by = fBasePos[i * 3 + 1], u = Math.max(0, bx / 2.2);
    fPos.setY(i, by - 0.30 * Math.max(0, 1 - tmpW.speed / 12) * u * u);
    fPos.setZ(i, Math.sin(bx * 3.0 - simT * (4.5 + tmpW.speed * 0.35) + by * 1.2) * (0.05 + Math.min(0.28, tmpW.speed * 0.012)) * u);
  }
  fPos.needsUpdate = true;
  flagGeo.computeVertexNormals();
  arrows[0].visible = showArrows;
  if (showArrows) { arrows[0].setDirection(tmpDir.set(tmpW.vx, 0, tmpW.vz).normalize()); arrows[0].setLength(Math.min(4.8, 1 + tmpW.speed * 0.09), 0.55, 0.32); }

  // 2. Real `hyperTrees` bending + radial torn leaves
  for (const ts of treeSlots) {
    field.sample(ts.x, ts.baseY + 4.8, ts.z, simT, tmpW);
    const flexAmt = Math.min(2.3, tmpW.speed * 0.042 + Math.sin(simT * 3.1 + ts.phase) * tmpW.gust * 0.35);
    ts.bendU.value.set(
      (tmpW.vx / Math.max(0.2, tmpW.speed)) * flexAmt,
      -flexAmt * 0.14,
      (tmpW.vz / Math.max(0.2, tmpW.speed)) * flexAmt,
    );
  }
  arrows[1].visible = showArrows;
  if (showArrows) { field.sample(12.4, 5, -0.5, simT, tmpW); arrows[1].setDirection(tmpDir.set(tmpW.vx, 0, tmpW.vz).normalize()); arrows[1].setLength(Math.min(4.8, 1 + tmpW.speed * 0.09), 0.55, 0.32); }

  tornLeaves.visible = k > 0.30;
  if (tornLeaves.visible) {
    for (let i = 0; i < LEAF_N; i++) {
      const ls = leafState[i];
      field.sample(ls.x, ls.y, ls.z, simT, tmpW);
      ls.x += tmpW.vx * dt * 0.34;
      ls.y += (tmpW.vy * 0.36 - 0.85) * dt;
      ls.z += tmpW.vz * dt * 0.34;
      ls.life -= dt;
      if (ls.life <= 0 || ls.y < gHeight(ls.x, ls.z)) {
        const src = treeSlots[ls.sp];
        ls.x = src.x + (lRng() - 0.5) * 10;
        ls.y = src.baseY + 2.8 + lRng() * 6.5;
        ls.z = src.z + (lRng() - 0.5) * 10;
        ls.life = 2.0 + lRng() * 2.5;
      }
      tmpObj.position.set(ls.x, ls.y, ls.z);
      tmpObj.rotation.set(simT * 4.2 + ls.rx, simT * 3.1 + ls.ry, ls.rx);
      tmpObj.scale.setScalar(0.85 + (i % 3) * 0.25);
      tmpObj.updateMatrix();
      tornLeaves.setMatrixAt(i, tmpObj.matrix);
    }
    tornLeaves.instanceMatrix.needsUpdate = true;
  }

  // 3. Meadow grass rippling coherently with `WindField`
  updateGrass(tallMesh, tallData, 0.024);
  updateGrass(lowMesh, lowData, 0.017);
  field.sample(0, gHeight(0, 0) + 1.0, 0, simT, tmpW);
  const cSpeed = tmpW.speed;
  arrows[2].visible = showArrows;
  if (showArrows) { arrows[2].setDirection(tmpDir.set(tmpW.vx, 0, tmpW.vz).normalize()); arrows[2].setLength(Math.min(4.8, 1 + cSpeed * 0.09), 0.55, 0.32); }

  // 4. Loose crate
  field.sample(boxPos.x, boxPos.y, boxPos.z, simT, tmpW);
  const fX = tmpW.vx * 0.04 * tmpW.speed, fZ = tmpW.vz * 0.04 * tmpW.speed;
  const gY = gHeight(boxPos.x, boxPos.z) + 0.45;
  if (Math.hypot(fX, fZ) > 8.5 || boxPos.y > gY + 0.04) { boxVel.x += (fX - boxVel.x * 2.0) * dt; boxVel.z += (fZ - boxVel.z * 2.0) * dt; }
  else { boxVel.x *= Math.pow(0.08, dt); boxVel.z *= Math.pow(0.08, dt); }
  boxVel.y += (tmpW.vy * 0.78 - 9.81) * dt;
  boxPos.addScaledVector(boxVel, dt);
  if (boxPos.y < gY) { boxPos.y = gY; boxVel.y = Math.max(0, -boxVel.y * 0.2); }
  if (boxPos.length() > 42) resetBox();
  looseBox.position.copy(boxPos);
  arrows[3].visible = showArrows;
  if (showArrows) { arrows[3].position.set(boxPos.x, boxPos.y + 1.4, boxPos.z); arrows[3].setDirection(tmpDir.set(tmpW.vx, 0, tmpW.vz).normalize()); }

  // 5. Sculpted S-curved volumetric cloud funnel + vortex debris + brick collapse!
  const tor = field.sampleTornado(simT);
  funnelGroup.visible = tor.active;
  wallGroup.visible = k > 0.44;
  debrisMesh.visible = tor.active;
  if (tor.active) {
    const tFade = Math.min(1, (k - 0.60) / 0.28);
    // Place the S-curved vortex cleanly in the unobstructed gap BETWEEN the red barn & white farmhouse!
    const fx = tor.cx * 0.22 - 12.2, fz = tor.cz * 0.24 - 28.5;
    const ty0 = gHeight(fx, fz);
    if (!roofCollapsed && k >= 0.80 && Math.hypot(tor.cx - FARM_X, tor.cz - FARM_Z) < 18) triggerRoofCollapse(true);
    for (const pf of puffs) {
      const a = pf.ang + simT * pf.spd;
      const h = pf.h;
      const swayX = Math.sin(h * 4.2 - simT * 2.2) * (0.9 + h * 2.8) + h * 2.4;
      const swayZ = Math.cos(h * 3.1 - simT * 1.9) * (0.7 + h * 1.4);
      const rad = (h < 0.14 ? (1.4 + h * 22) : (0.8 + Math.pow(h, 2.2) * 6.0)) * pf.jitterR;
      const rimShift = pf.isRim ? 0.55 : 0;
      pf.sp.position.set(fx + swayX + Math.cos(a) * rad + rimShift, ty0 + 0.5 + h * 23.0, fz + swayZ + Math.sin(a) * rad);
      pf.sp.material.opacity = h < 0.14 ? 0.56 : (pf.isRim ? 0.38 : 0.56 + tFade * 0.26);
    }
    wallGroup.position.set(fx + 2.2, 0, fz);
    wallGroup.rotation.y = simT * 0.16;
    for (let i = 0; i < DEBRIS_N; i++) {
      const b = debrisState[i];
      b.angle += b.spin * (1.0 + tFade) * dt;
      b.y = (b.y + (2.6 + tFade * 3.2) * dt) % 11.5;
      const r = (1.1 + (b.y / 11.5) * 2.2) * b.rMul;
      tmpObj.position.set(fx + Math.cos(b.angle) * r, ty0 + b.y + 0.5, fz + Math.sin(b.angle) * r);
      tmpObj.rotation.set(b.angle * 1.9, b.angle, b.y * 0.9);
      tmpObj.scale.setScalar(0.85 + (i % 3) * 0.35);
      tmpObj.updateMatrix();
      debrisMesh.setMatrixAt(i, tmpObj.matrix);
    }
    debrisMesh.instanceMatrix.needsUpdate = true;
  } else {
    wallGroup.position.set(-2, 0, -16);
  }

  // Update `feat/collapse` fallen piers & torn upper brick bays
  for (const fm of fallenMembers.values()) {
    fm.t += dt;
    const grp = memberObjs.get(fm.m.id);
    if (!grp) continue;
    if (fm.blown) {
      const ft = Math.min(2.2, fm.t);
      grp.position.set(fm.vx * ft * 0.26, Math.max(-fm.m.center[1] + 0.35, fm.vy * ft * 0.65 - 3.2 * ft * ft), fm.vz * ft * 0.26);
      grp.rotation.set(ft * 0.24, ft * 0.18, ft * 0.28);
    } else {
      const fall = fallAt(fm.m, Math.min(2.0, fm.t));
      grp.position.set(0, -fall.distance, 0);
      grp.rotation.set(Math.min(0.28, fall.age * 0.14), 0, Math.min(0.22, fall.age * 0.12));
    }
  }

  // Subtle translucent rain streaks
  rainMesh.visible = k > 0.34;
  if (rainMesh.visible) {
    rainMat.opacity = Math.min(0.20, (k - 0.34) * 0.30);
    for (let i = 0; i < RAIN_N; i++) {
      const rp = rainPts[i];
      field.sample(rp.x, rp.y, rp.z, simT, tmpW);
      rp.x += tmpW.vx * dt * 0.32; rp.z += tmpW.vz * dt * 0.32; rp.y -= (14 + k * 7) * dt;
      if (rp.y < 0) rp.y += 20;
      if (rp.x > 30) rp.x -= 60; if (rp.x < -30) rp.x += 60;
      if (rp.z > 24) rp.z -= 48; if (rp.z < -24) rp.z += 48;
      tmpObj.position.set(rp.x, rp.y, rp.z);
      tmpObj.quaternion.setFromUnitVectors(upVec, tmpDir.set(tmpW.vx * 0.32, -14, tmpW.vz * 0.32).normalize());
      tmpObj.scale.set(1, 0.85 + k * 0.45, 1);
      tmpObj.updateMatrix();
      rainMesh.setMatrixAt(i, tmpObj.matrix);
    }
    rainMesh.instanceMatrix.needsUpdate = true;
  }

  controls.update();
  renderer.render(scene, camera);
  frames++;

  const deg = Math.round((tmpW.angleRad * 180) / Math.PI);
  statsEl.textContent =
    `seed=${seed} · wind ${cSpeed.toFixed(1)} m/s (${deg}°) · ${tor.active ? `EF3 VOLUMETRIC FUNNEL ${tor.peakTangentialMS.toFixed(0)} m/s` : intensity >= 0.58 ? 'SEVERE STORM' : intensity >= 0.25 ? 'GALE' : 'BREEZE'}\n` +
    `barn: ${roofCollapsed ? 'ROOF DAMAGED (feat/collapse)' : 'intact'} · draws: ${renderer.info.render.drawCalls} · tris: ${renderer.info.render.triangles.toLocaleString()}`;

  (globalThis as { __fresnel?: unknown }).__fresnel = {
    stats: () => ({ frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles }),
  };
  (window as unknown as Record<string, unknown>).__storm = {
    frames,
    speed: cSpeed,
    tornadoActive: tor.active,
    roofCollapsed,
    draws: renderer.info.render.drawCalls,
    tris: renderer.info.render.triangles,
    set: (cfg: { intensity?: number; seed?: number; arrows?: boolean; collapse?: boolean; simT?: number; cam?: [number, number, number]; target?: [number, number, number] }) => {
      if (typeof cfg.intensity === 'number') { intensity = cfg.intensity; field.intensity = intensity; resetBox(); }
      if (typeof cfg.seed === 'number') { seed = cfg.seed; seedInp.value = String(seed); field.setSeed(seed); resetBox(); resetFarm(); }
      if (typeof cfg.arrows === 'boolean') showArrows = cfg.arrows;
      if (cfg.collapse === true) triggerRoofCollapse(true);
      if (cfg.collapse === false) resetFarm();
      if (typeof cfg.simT === 'number') simT = cfg.simT;
      if (cfg.cam) camera.position.set(cfg.cam[0], cfg.cam[1], cfg.cam[2]);
      if (cfg.target) controls.target.set(cfg.target[0], cfg.target[1], cfg.target[2]);
      controls.update();
      syncPresets();
    },
    stats: () => statsEl.textContent,
  };
  if (!measuring) requestAnimationFrame(loop);
}
if (measuring) meter({ renderer })!(loop);
else requestAnimationFrame(loop);
