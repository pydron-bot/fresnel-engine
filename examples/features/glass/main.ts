/**
 * Job 157 demo: Glass, ice and crystal (`examples/features/glass/`).
 *
 * Three interactive showcases built on physical optics (`src/experimental/glass/`):
 *   1. **Bar Shelf**: backlit soda-lime green-edged bottle, amber whiskey decanter, faceted rainbow crystal
 *      prism, ruby goblet, frosted tumbler, **two overlapping double-pane dividers**, & colored bar caustics
 *   2. **Stained Glass**: Gothic rose + lancet window with **moving sun** casting vivid colored caustics across the stone floor
 *   3. **Frozen Lake**: deep parallax glacial ice with fractures, frozen bubbles & specular glint
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { measuring, meter } from '../compare/measure';
import {
  createOpticalGlassUniforms,
  makeFrozenLakeMaterial,
  makeOpticalGlassMaterial,
  makeStainedCausticFloorMaterial,
  type GlassSceneId,
} from '../../../src/experimental/glass';
import { watchGraphics } from '../graphicsStopped';

const params = new URLSearchParams(location.search);
let currentScene: GlassSceneId = params.get('scene') === 'stained' ? 'stained' : params.get('scene') === 'lake' ? 'lake' : 'bar';
const isPhone = params.get('tier') === 'phone';
let opticalOn = params.get('optical') !== '0';
let sunAngleDeg = Number(params.get('sun') ?? 18);
let thicknessMul = 1.15;
let autoSweep = false;

const renderer = new THREE.WebGPURenderer({ antialias: !isPhone, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isPhone ? 1.0 : 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
document.body.appendChild(renderer.domElement);
await renderer.init();
watchGraphics(renderer);

const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.15, 180);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;

const u = createOpticalGlassUniforms();
function updateSun(): void {
  const az = (sunAngleDeg * Math.PI) / 180;
  // Sun sweeps behind the stained-glass window (`z < 0`) so caustics sweep straight across the nave floor!
  u.uSunDir.value.set(Math.sin(az) * 0.92, 0.44, -Math.cos(az) * 0.88).normalize();
}
updateSun();
u.uThickness.value = thicknessMul;
u.uOptical.value = opticalOn ? 1 : 0;

// ── Procedural Gothic Stained-Glass Window Texture (rose medallion + 3 lancets!) ──
function makeStainedGlassTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0c0d12'; g.fillRect(0, 0, 512, 512);

  // Lower 3 vivid lancet panes (Ruby, Gold-Sapphire, Emerald)
  const drawLancet = (x: number, w: number, cols: string[]) => {
    const segs = 6;
    const sh = 270 / segs;
    for (let i = 0; i < segs; i++) {
      g.fillStyle = cols[i % cols.length];
      g.fillRect(x + 8, 226 + i * sh + 5, w - 16, sh - 10);
    }
    g.strokeStyle = '#0a0b0f'; g.lineWidth = 8;
    g.strokeRect(x + 6, 224, w - 12, 272);
  };
  drawLancet(24, 150, ['#e11d48', '#f59e0b', '#be123c', '#fbbf24']);
  drawLancet(181, 150, ['#2563eb', '#38bdf8', '#fbbf24', '#1d4ed8']);
  drawLancet(338, 150, ['#10b981', '#0ea5a6', '#facc15', '#059669']);

  // Upper glowing Gothic rose medallion
  const cx = 256, cy = 118, rad = 98;
  g.fillStyle = '#0a0b0f'; g.beginPath(); g.arc(cx, cy, rad + 8, 0, Math.PI * 2); g.fill();
  const petalCols = ['#e11d48', '#f59e0b', '#38bdf8', '#10b981', '#a855f7', '#fbbf24'];
  for (let i = 0; i < 12; i++) {
    const a0 = (i / 12) * Math.PI * 2, a1 = ((i + 1) / 12) * Math.PI * 2;
    g.fillStyle = petalCols[i % petalCols.length];
    g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, rad, a0, a1); g.closePath(); g.fill();
    g.strokeStyle = '#0a0b0f'; g.lineWidth = 6; g.stroke();
  }
  g.fillStyle = '#fef08a'; g.beginPath(); g.arc(cx, cy, 26, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#0a0b0f'; g.lineWidth = 6; g.stroke();

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeCausticShapeTex(kind: 'bottle' | 'decanter' | 'prism' | 'goblet', rgb: string): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 256, 256);
  g.save();
  if (kind === 'bottle') {
    // Elongated refracted bottle shadow pool with bright focused meniscus rim & twin inner filament arcs!
    const gr = g.createRadialGradient(128, 138, 18, 128, 128, 108);
    gr.addColorStop(0, `rgba(${rgb}, 0.22)`);
    gr.addColorStop(0.55, `rgba(${rgb}, 0.42)`);
    gr.addColorStop(1, `rgba(${rgb}, 0)`);
    g.fillStyle = gr; g.beginPath(); g.ellipse(128, 128, 72, 114, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = `rgba(220,255,235,0.88)`; g.lineWidth = 4; g.shadowColor = `rgb(${rgb})`; g.shadowBlur = 10;
    g.beginPath(); g.ellipse(128, 124, 52, 92, 0, 0.25, Math.PI - 0.25); g.stroke();
    g.strokeStyle = `rgba(255,255,245,0.75)`; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(106, 62); g.quadraticCurveTo(128, 148, 152, 68); g.stroke();
    g.beginPath(); g.arc(128, 178, 22, 0.15, Math.PI - 0.15); g.stroke();
  } else if (kind === 'decanter') {
    // Faceted octagonal amber caustic with crisp diagonal glass-facet rays
    g.translate(128, 128);
    g.fillStyle = `rgba(${rgb}, 0.34)`;
    g.beginPath();
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + 0.2; const rx = Math.cos(a) * 86, ry = Math.sin(a) * 102; if (i === 0) g.moveTo(rx, ry); else g.lineTo(rx, ry); }
    g.closePath(); g.fill();
    g.shadowColor = `rgb(${rgb})`; g.shadowBlur = 10;
    g.strokeStyle = 'rgba(255, 224, 150, 0.92)'; g.lineWidth = 3.5;
    for (const r of [0.58, 0.82]) {
      g.beginPath();
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + 0.2; const rx = Math.cos(a) * 86 * r, ry = Math.sin(a) * 102 * r; if (i === 0) g.moveTo(rx, ry); else g.lineTo(rx, ry); }
      g.closePath(); g.stroke();
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.6;
      g.strokeStyle = 'rgba(255,248,210,0.85)'; g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(Math.cos(a) * 18, Math.sin(a) * 20); g.lineTo(Math.cos(a) * 90, Math.sin(a) * 106); g.stroke();
    }
  } else if (kind === 'prism') {
    // Crisp triangular rainbow-dispersed caustic wedge with bright apex lines
    const grad = g.createLinearGradient(56, 48, 200, 210);
    grad.addColorStop(0, 'rgba(255, 68, 96, 0.55)');
    grad.addColorStop(0.32, 'rgba(255, 220, 72, 0.68)');
    grad.addColorStop(0.62, 'rgba(72, 240, 180, 0.65)');
    grad.addColorStop(1, 'rgba(84, 152, 255, 0.58)');
    g.fillStyle = grad;
    g.beginPath(); g.moveTo(128, 34); g.lineTo(212, 210); g.lineTo(44, 210); g.closePath(); g.fill();
    g.shadowColor = '#e0f2fe'; g.shadowBlur = 12;
    g.strokeStyle = 'rgba(255,255,255,0.92)'; g.lineWidth = 3.5;
    g.beginPath(); g.moveTo(128, 42); g.lineTo(194, 198); g.moveTo(128, 42); g.lineTo(62, 198); g.stroke();
    g.strokeStyle = 'rgba(255, 232, 160, 0.78)'; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(96, 192); g.lineTo(160, 192); g.stroke();
  } else {
    // Ruby goblet ring-and-stem focused caustic arc!
    const gr = g.createRadialGradient(128, 128, 10, 128, 128, 96);
    gr.addColorStop(0, `rgba(${rgb}, 0.16)`);
    gr.addColorStop(0.62, `rgba(${rgb}, 0.58)`);
    gr.addColorStop(1, `rgba(${rgb}, 0)`);
    g.fillStyle = gr; g.beginPath(); g.ellipse(128, 128, 72, 86, 0, 0, Math.PI * 2); g.fill();
    g.shadowColor = `rgb(${rgb})`; g.shadowBlur = 12;
    g.strokeStyle = 'rgba(255, 190, 200, 0.92)'; g.lineWidth = 4;
    g.beginPath(); g.ellipse(128, 132, 54, 62, 0, -0.3, Math.PI + 0.3); g.stroke();
    g.strokeStyle = 'rgba(255, 240, 242, 0.85)'; g.lineWidth = 2.5;
    g.beginPath(); g.arc(128, 118, 28, Math.PI + 0.35, -0.35); g.stroke();
  }
  g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ── SCENE 1: BAR SHELF (Soda Green, Amber, Crystal Prism, Frosted, Double-Pane & Caustics!) ──
const barScene = new THREE.Scene();
barScene.background = new THREE.Color(0x16110e);
barScene.add(new THREE.HemisphereLight(0xffe4b8, 0x2c1b12, 0.95));
const barKey = new THREE.DirectionalLight(0xffdfb0, 2.2);
barKey.position.set(4, 7, 5); barScene.add(barKey);

// Warm backlit brick-and-oak bar room alcove (replaces flat dark void!)
const woodMat = new THREE.MeshStandardMaterial({ color: 0x4b2f1d, roughness: 0.54 });
const counter = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.38, 3.8), woodMat);
counter.position.set(0, -0.19, 0); barScene.add(counter);
const brickC = document.createElement('canvas'); brickC.width = 512; brickC.height = 512;
const bg = brickC.getContext('2d')!;
bg.fillStyle = '#3b2c25'; bg.fillRect(0, 0, 512, 512);
for (let r = 0; r < 16; r++) {
  const off = (r % 2) * 42;
  for (let c = -1; c < 7; c++) {
    const h = (r * 37 + c * 61) % 24;
    bg.fillStyle = `rgb(${98 + h}, ${56 + Math.floor(h * 0.5)}, ${42 + Math.floor(h * 0.4)})`;
    bg.fillRect(c * 84 + off + 3, r * 32 + 3, 78, 26);
  }
}
const brickTex = new THREE.CanvasTexture(brickC);
brickTex.wrapS = THREE.RepeatWrapping; brickTex.wrapT = THREE.RepeatWrapping;
brickTex.repeat.set(3, 1.5); brickTex.colorSpace = THREE.SRGBColorSpace;
const backPanel = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 5.2), new THREE.MeshStandardMaterial({ map: brickTex, roughness: 0.88 }));
backPanel.position.set(0, 2.3, -1.75); barScene.add(backPanel);
for (const sx of [-4.6, 4.6]) {
  const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.4, 5.2, 4.4), new THREE.MeshStandardMaterial({ color: 0x2e1f17, roughness: 0.82 }));
  sideWall.position.set(sx, 2.3, 0.2); barScene.add(sideWall);
}
// Recessed oak back-bar shelf & brass rail framing the backlit glass
const lowerShelf = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.14, 0.8), woodMat);
lowerShelf.position.set(0, 0.62, -1.42); barScene.add(lowerShelf);
const upperShelf = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.14, 0.72), woodMat);
upperShelf.position.set(0, 2.42, -1.42); barScene.add(upperShelf);
const brassMat = new THREE.MeshStandardMaterial({ color: 0xc89d4c, roughness: 0.28, metalness: 0.82 });
const brassRail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 8.6, 8), brassMat);
brassRail.rotation.z = Math.PI / 2; brassRail.position.set(0, 0.84, -1.06); barScene.add(brassRail);
// Warm amber shelf strip backlighting all bottles!
const stripMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.65, 0.88) });
const backStrip = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.20, 0.06), stripMat);
backStrip.position.set(0, 0.72, -1.68); barScene.add(backStrip);
const upperStrip = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.12, 0.06), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 1.7, 2.2) }));
upperStrip.position.set(0, 2.52, -1.68); barScene.add(upperStrip);

// Glowing vertical test stripe behind frosted & double-pane panes so refraction/blur/stacking is unmistakable!
for (const [sx, col] of [[-1.5, 0xfbbf24], [0.0, 0x38bdf8], [1.5, 0xe11d48], [2.85, 0x10b981]] as [number, number][]) {
  const s = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.2, 0.05), new THREE.MeshBasicMaterial({ color: col }));
  s.position.set(sx, 1.3, -1.62); barScene.add(s);
}

// Helper for sculpted lathe bottle silhouette
const bottlePts = [
  new THREE.Vector2(0.01, 0), new THREE.Vector2(0.36, 0), new THREE.Vector2(0.39, 0.14),
  new THREE.Vector2(0.39, 0.95), new THREE.Vector2(0.24, 1.28), new THREE.Vector2(0.14, 1.48),
  new THREE.Vector2(0.14, 1.82), new THREE.Vector2(0.16, 1.86), new THREE.Vector2(0.13, 1.90),
];
const bottleGeo = new THREE.LatheGeometry(bottlePts, 24);

// Live offscreen backdrop RT so bottles, crystal prism, goblet, frosted tumbler & panes genuinely bend the brick & bar lights!
const barBgW = () => Math.min(isPhone ? 480 : 960, Math.max(256, window.innerWidth));
const barBgH = () => Math.min(isPhone ? 270 : 540, Math.max(144, window.innerHeight));
const barBgRT = new THREE.RenderTarget(barBgW(), barBgH(), {
  type: THREE.HalfFloatType, depthBuffer: true, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
});
barBgRT.texture.generateMipmaps = false;
let barBgDirty = true;
const prevBarCamPos = new THREE.Vector3(NaN, NaN, NaN);
const prevBarTarget = new THREE.Vector3(NaN, NaN, NaN);
const glassMeshes: THREE.Object3D[] = [];

const sodaBottle = new THREE.Mesh(bottleGeo, makeOpticalGlassMaterial('clear_soda', u, { thickness: 1.95, isDoubleSide: true, refractTex: barBgRT.texture, refractStrength: 0.055, refractChroma: 0.004, dispersionGain: 0.14 }));
sodaBottle.position.set(-2.55, 0, 0.25); barScene.add(sodaBottle); glassMeshes.push(sodaBottle);
const sodaBase = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.37, 0.20, 20), makeOpticalGlassMaterial('clear_soda', u, { thickness: 4.2, extraOpacity: 0.10, refractTex: barBgRT.texture, refractStrength: 0.08, refractChroma: 0.006, dispersionGain: 0.16 }));
sodaBase.position.set(-2.55, 0.10, 0.25); barScene.add(sodaBase); glassMeshes.push(sodaBase);

// Sculpted shouldered whiskey decanter (no flat white lid cap!)
const decGeo = new THREE.LatheGeometry([
  new THREE.Vector2(0.01, 0), new THREE.Vector2(0.46, 0), new THREE.Vector2(0.44, 1.05),
  new THREE.Vector2(0.24, 1.32), new THREE.Vector2(0.16, 1.46), new THREE.Vector2(0.18, 1.50),
], 8);
const amberDecanter = new THREE.Mesh(decGeo, makeOpticalGlassMaterial('amber_bottle', u, { thickness: 1.85, isDoubleSide: true, refractTex: barBgRT.texture, refractStrength: 0.065, refractChroma: 0.005, dispersionGain: 0.12 }));
amberDecanter.position.set(-1.35, 0, 0.08); barScene.add(amberDecanter); glassMeshes.push(amberDecanter);
const stopper = new THREE.Mesh(new THREE.OctahedronGeometry(0.21, 0), makeOpticalGlassMaterial('crystal_prism', u, { thickness: 1.45, refractTex: barBgRT.texture, refractStrength: 0.075, refractChroma: 0.018, dispersionGain: 1.0 }));
stopper.position.set(-1.35, 1.66, 0.08); barScene.add(stopper); glassMeshes.push(stopper);

// Faceted Lead Crystal Prism (rotates gently displaying rainbow dispersion!)
const prism = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.56, 1.55, 3), makeOpticalGlassMaterial('crystal_prism', u, { thickness: 1.6, isDoubleSide: true, refractTex: barBgRT.texture, refractStrength: 0.08, refractChroma: 0.024, dispersionGain: 1.15 }));
prism.position.set(-0.05, 0.92, 0.32); barScene.add(prism); glassMeshes.push(prism);

// Ruby Glass Goblet
const rubyGeo = new THREE.LatheGeometry([
  new THREE.Vector2(0.01, 0), new THREE.Vector2(0.26, 0), new THREE.Vector2(0.06, 0.08),
  new THREE.Vector2(0.05, 0.62), new THREE.Vector2(0.32, 0.92), new THREE.Vector2(0.34, 1.48),
], 20);
const rubyGoblet = new THREE.Mesh(rubyGeo, makeOpticalGlassMaterial('ruby_stained', u, { thickness: 1.65, isDoubleSide: true, refractTex: barBgRT.texture, refractStrength: 0.06, refractChroma: 0.005, dispersionGain: 0.14 }));
rubyGoblet.position.set(1.15, 0, 0.15); barScene.add(rubyGoblet); glassMeshes.push(rubyGoblet);

// Open-top Frosted Glass Tumbler (no flat white lid cap!)
const frostedCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.28, 1.05, 22, 1, true), makeOpticalGlassMaterial('frosted', u, { thickness: 1.35, isDoubleSide: true, refractTex: barBgRT.texture, refractStrength: 0.032, refractChroma: 0.003, dispersionGain: 0.06 }));
frostedCyl.position.set(2.35, 0.525, 0.15); barScene.add(frostedCyl); glassMeshes.push(frostedCyl);
const frostedBase = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 22), makeOpticalGlassMaterial('frosted', u, { thickness: 2.2, refractTex: barBgRT.texture, refractStrength: 0.04, dispersionGain: 0.06 }));
frostedBase.position.set(2.35, 0.04, 0.15); barScene.add(frostedBase); glassMeshes.push(frostedBase);

// TWO staggered overlapping double-pane glass dividers (both visibly count where they overlap!)
const paneMat = makeOpticalGlassMaterial('clear_soda', u, { thickness: 1.05, isDoubleSide: true, refractTex: barBgRT.texture, refractStrength: 0.028, refractChroma: 0.003, dispersionGain: 0.12 });
const paneA = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.95, 0.08), paneMat);
paneA.position.set(2.15, 1.02, -0.58); barScene.add(paneA); glassMeshes.push(paneA);
const paneB = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.95, 0.08), paneMat);
paneB.position.set(2.95, 1.02, -0.92); barScene.add(paneB); glassMeshes.push(paneB);

// Colored glass-shaped caustics with bright inner filaments cast onto the walnut bar countertop!
const causticsGroup = new THREE.Group();
for (const [cx, cz, kind, rgb, w, h] of [
  [-2.35, 0.96, 'bottle', '130, 255, 185', 1.15, 1.55],
  [-1.22, 0.88, 'decanter', '255, 162, 48', 1.25, 1.48],
  [0.08, 1.05, 'prism', '220, 240, 255', 1.45, 1.65],
  [1.26, 0.86, 'goblet', '255, 58, 86', 1.05, 1.32],
] as [number, number, 'bottle' | 'decanter' | 'prism' | 'goblet', string, number, number][]) {
  const cm = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: makeCausticShapeTex(kind, rgb), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  cm.rotation.x = -Math.PI / 2;
  cm.rotation.z = -0.18;
  cm.position.set(cx, 0.008, cz);
  causticsGroup.add(cm);
}
barScene.add(causticsGroup);

// ── SCENE 2: STAINED GLASS CATHEDRAL WINDOW (Moving Sun Caustics on Stone Floor!) ──
const stainedScene = new THREE.Scene();
stainedScene.background = new THREE.Color(0x0b0c12);
const winTex = makeStainedGlassTexture();
const floorMat = makeStainedCausticFloorMaterial(winTex, u, { windowCenter: [0, 2.9, -4.4], windowSize: [4.8, 4.8] });
const naveFloor = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), floorMat);
naveFloor.rotation.x = -Math.PI / 2; stainedScene.add(naveFloor);

const stoneWallMat = new THREE.MeshStandardMaterial({ color: 0x262933, roughness: 0.92 });
stainedScene.add(new THREE.HemisphereLight(0x4b5563, 0x111827, 0.85));
// Framed back cathedral wall leaving open archway for the glowing stained-glass window
for (const [wx, wy, ww, wh] of [[-4.8, 3.0, 4.8, 6.4], [4.8, 3.0, 4.8, 6.4], [0, 5.75, 4.8, 1.0], [0, 0.25, 4.8, 0.5]]) {
  const w = new THREE.Mesh(new THREE.BoxGeometry(ww, wh, 0.4), stoneWallMat);
  w.position.set(wx, wy, -4.4); stainedScene.add(w);
}
const winMesh = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 4.8), new THREE.MeshBasicMaterial({ map: winTex, side: THREE.DoubleSide }));
winMesh.position.set(0, 2.9, -4.42); stainedScene.add(winMesh);

// ── SCENE 3: FROZEN ALPINE LAKE (Parallax Cracks, Trapped Bubbles & Glacial Blue!) ──
const lakeScene = new THREE.Scene();
lakeScene.background = new THREE.Color(0xa6cde8);
lakeScene.fog = new THREE.Fog(0xbad6eb, 26, 95);
lakeScene.add(new THREE.HemisphereLight(0xe0f2fe, 0x64748b, 1.1));
const lakeSun = new THREE.DirectionalLight(0xfff4d9, 2.2);
lakeSun.position.set(16, 18, -24); lakeScene.add(lakeSun);

const icePlane = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), makeFrozenLakeMaterial(u));
icePlane.rotation.x = -Math.PI / 2; lakeScene.add(icePlane);

// Alpine snowy mountain rim around the frozen lake
const mRock = new THREE.MeshStandardMaterial({ color: 0x5d6e82, roughness: 0.9 });
const mSnow = new THREE.MeshStandardMaterial({ color: 0xf4f8fc, roughness: 0.85 });
for (const [mx, mz, r, h] of [[-18, -24, 14, 18], [0, -28, 16, 22], [18, -22, 13, 17], [-24, -4, 12, 14], [24, -2, 12, 15]]) {
  const base = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), mRock);
  base.position.set(mx, h * 0.5 - 1, mz); lakeScene.add(base);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.48, h * 0.44, 7), mSnow);
  cap.position.set(mx, h * 0.76 - 1, mz); lakeScene.add(cap);
}
// Floating translucent glacial ice shards perched near foreground bank
for (const [ix, iz, sc, ry] of [[-2.4, 2.8, 0.75, 0.4], [2.6, 2.1, 0.62, -0.5], [0.8, 3.6, 0.45, 0.9]]) {
  const shard = new THREE.Mesh(new THREE.OctahedronGeometry(sc, 0), makeOpticalGlassMaterial('glacial_ice', u, { thickness: 1.8 }));
  shard.scale.set(1.2, 0.55, 0.9); shard.position.set(ix, sc * 0.25, iz); shard.rotation.y = ry;
  lakeScene.add(shard);
}

// ── Scene Switcher & UI ──
const sunSlider = document.getElementById('sunSlider') as HTMLInputElement;
const sunLbl = document.getElementById('sunLbl') as HTMLSpanElement;
const thSlider = document.getElementById('thSlider') as HTMLInputElement;
const thLbl = document.getElementById('thLbl') as HTMLSpanElement;
const btnOpt = document.getElementById('btnOpt') as HTMLButtonElement;
const btnAuto = document.getElementById('btnAuto') as HTMLButtonElement;
const statsEl = document.getElementById('stats') as HTMLDivElement;

// Keep the central prism and the two neighbouring glasses together on a phone.
function frameShelf(): void {
  camera.zoom = !measuring && currentScene === 'bar' ? Math.min(1, camera.aspect / 1.05) : 1;
  camera.updateProjectionMatrix();
}
function applyScene(id: GlassSceneId): void {
  currentScene = id;
  if (id === 'bar') barBgDirty = true;
  frameShelf();
  if (id === 'bar') {
    camera.position.set(0.3, 1.85, 5.1);
    controls.target.set(0.1, 0.92, 0.0);
  } else if (id === 'stained') {
    camera.position.set(0.4, 3.2, 6.2);
    controls.target.set(0.0, 1.65, -1.8);
  } else {
    camera.position.set(0.0, 2.6, 7.6);
    controls.target.set(0.0, 0.2, -2.5);
  }
  controls.update();
  document.querySelectorAll('[data-scene]').forEach((el) => el.classList.toggle('on', (el as HTMLElement).dataset.scene === id));
  statsEl.textContent =
    `scene : ${id === 'bar' ? 'Bar Shelf (6 materials + 2-pane)' : id === 'stained' ? 'Gothic Stained Glass Caustics' : 'Frozen Lake (parallax cracks)'}\n` +
    `mode  : ${opticalOn ? 'Optical (Beer-Lambert + Dispersion)' : 'Plain Alpha (Before)'}`;
}

document.querySelectorAll('[data-scene]').forEach((el) => {
  (el as HTMLButtonElement).onclick = () => applyScene((el as HTMLElement).dataset.scene as GlassSceneId);
});
btnOpt.onclick = () => {
  opticalOn = !opticalOn;
  u.uOptical.value = opticalOn ? 1 : 0;
  causticsGroup.visible = opticalOn;
  if (opticalOn) barBgDirty = true;
  btnOpt.textContent = opticalOn ? 'After: Optical' : 'Before: Plain';
  btnOpt.className = opticalOn ? 'on' : '';
  applyScene(currentScene);
};
btnAuto.onclick = () => { autoSweep = !autoSweep; btnAuto.className = autoSweep ? 'on' : ''; };
sunSlider.oninput = () => { autoSweep = false; btnAuto.className = ''; sunAngleDeg = Number(sunSlider.value); sunLbl.textContent = `${Math.round(sunAngleDeg)}°`; updateSun(); };
thSlider.oninput = () => { thicknessMul = Number(thSlider.value); thLbl.textContent = `${thicknessMul.toFixed(2)}×`; u.uThickness.value = thicknessMul; };

applyScene(currentScene);

let frames = 0;
let lastNow = performance.now();
function tick(nowArg?: number): void {
  const now = measuring && nowArg !== undefined ? nowArg : performance.now();
  const dt = measuring ? 1 / 60 : Math.min(0.05, (now - lastNow) * 0.001);
  lastNow = now;
  u.uTime.value += dt;
  prism.rotation.y += dt * 0.55;
  if (autoSweep) {
    sunAngleDeg = Math.sin(u.uTime.value * 0.55) * 46;
    sunSlider.value = String(Math.round(sunAngleDeg));
    sunLbl.textContent = `${Math.round(sunAngleDeg)}°`;
    updateSun();
  }
  controls.update();
  const active = currentScene === 'bar' ? barScene : currentScene === 'stained' ? stainedScene : lakeScene;
  if (currentScene === 'bar' && opticalOn) {
    const camMoved = prevBarCamPos.distanceToSquared(camera.position) > 1e-8 || prevBarTarget.distanceToSquared(controls.target) > 1e-8;
    if (barBgDirty || camMoved) {
      barBgDirty = false;
      prevBarCamPos.copy(camera.position);
      prevBarTarget.copy(controls.target);
      for (const gm of glassMeshes) gm.visible = false;
      renderer.setRenderTarget(barBgRT);
      renderer.render(barScene, camera);
      renderer.setRenderTarget(null);
      for (const gm of glassMeshes) gm.visible = true;
    }
  }
  renderer.render(active, camera);
  frames++;
  (window as unknown as Record<string, unknown>).__glFrames = frames;
  if (!measuring) requestAnimationFrame(tick);
}

window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  frameShelf();
  barBgRT.setSize(barBgW(), barBgH());
  barBgDirty = true;
  renderer.setSize(w, h);
});

const win = window as unknown as Record<string, unknown>;
win.__glSet = (opts: Partial<{ scene: GlassSceneId; optical: boolean; sun: number; thickness: number }>) => {
  autoSweep = false;
  if (opts.optical !== undefined) { opticalOn = opts.optical; u.uOptical.value = opticalOn ? 1 : 0; causticsGroup.visible = opticalOn; if (opticalOn) barBgDirty = true; btnOpt.textContent = opticalOn ? 'After: Optical' : 'Before: Plain'; btnOpt.className = opticalOn ? 'on' : ''; }
  if (opts.sun !== undefined) { sunAngleDeg = opts.sun; sunSlider.value = String(sunAngleDeg); sunLbl.textContent = `${sunAngleDeg}°`; updateSun(); }
  if (opts.thickness !== undefined) { thicknessMul = opts.thickness; thSlider.value = String(thicknessMul); thLbl.textContent = `${thicknessMul.toFixed(2)}×`; u.uThickness.value = thicknessMul; }
  if (opts.scene) applyScene(opts.scene);
};
win.__glReady = true;
if (measuring) meter({ renderer })!(tick);
else requestAnimationFrame(tick);
