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
import {
  createOpticalGlassUniforms,
  makeFrozenLakeMaterial,
  makeOpticalGlassMaterial,
  makeStainedCausticFloorMaterial,
  type GlassSceneId,
} from '../../../src/experimental/glass';

const params = new URLSearchParams(location.search);
let currentScene: GlassSceneId = params.get('scene') === 'stained' ? 'stained' : params.get('scene') === 'lake' ? 'lake' : 'bar';
const isPhone = params.get('tier') === 'phone';
let opticalOn = params.get('optical') !== '0';
let sunAngleDeg = Number(params.get('sun') ?? 18);
let thicknessMul = 1.15;
let autoSweep = false;

const renderer = new THREE.WebGPURenderer({ antialias: !isPhone, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isPhone ? 1.5 : 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
document.body.appendChild(renderer.domElement);
await renderer.init();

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

function makeCausticGlowTex(rgb: string): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, `rgba(${rgb}, 0.72)`);
  gr.addColorStop(0.55, `rgba(${rgb}, 0.25)`);
  gr.addColorStop(1, `rgba(${rgb}, 0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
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

const sodaBottle = new THREE.Mesh(bottleGeo, makeOpticalGlassMaterial('clear_soda', u, { thickness: 1.85, isDoubleSide: true }));
sodaBottle.position.set(-2.55, 0, 0.25); barScene.add(sodaBottle);
const sodaBase = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.37, 0.20, 20), makeOpticalGlassMaterial('clear_soda', u, { thickness: 3.8, extraOpacity: 0.22 }));
sodaBase.position.set(-2.55, 0.10, 0.25); barScene.add(sodaBase);

const amberDecanter = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 1.45, 8), makeOpticalGlassMaterial('amber_bottle', u, { thickness: 1.65, isDoubleSide: true }));
amberDecanter.position.set(-1.35, 0.725, 0.08); barScene.add(amberDecanter);
const stopper = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), makeOpticalGlassMaterial('crystal_prism', u, { thickness: 1.4 }));
stopper.position.set(-1.35, 1.66, 0.08); barScene.add(stopper);

// Faceted Lead Crystal Prism (rotates gently displaying rainbow dispersion!)
const prism = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.56, 1.55, 3), makeOpticalGlassMaterial('crystal_prism', u, { thickness: 1.5, isDoubleSide: true }));
prism.position.set(-0.05, 0.92, 0.32); barScene.add(prism);

// Ruby Glass Goblet
const rubyGeo = new THREE.LatheGeometry([
  new THREE.Vector2(0.01, 0), new THREE.Vector2(0.26, 0), new THREE.Vector2(0.06, 0.08),
  new THREE.Vector2(0.05, 0.62), new THREE.Vector2(0.32, 0.92), new THREE.Vector2(0.34, 1.48),
], 20);
const rubyGoblet = new THREE.Mesh(rubyGeo, makeOpticalGlassMaterial('ruby_stained', u, { thickness: 1.4, isDoubleSide: true }));
rubyGoblet.position.set(1.15, 0, 0.15); barScene.add(rubyGoblet);

// Frosted Glass Tumbler
const frostedCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.28, 1.05, 22), makeOpticalGlassMaterial('frosted', u, { thickness: 1.3, isDoubleSide: true }));
frostedCyl.position.set(2.35, 0.525, 0.15); barScene.add(frostedCyl);

// TWO staggered overlapping double-pane glass dividers (both visibly count where they overlap!)
const paneMat = makeOpticalGlassMaterial('clear_soda', u, { thickness: 0.95, isDoubleSide: true });
const paneA = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.95, 0.08), paneMat);
paneA.position.set(2.15, 1.02, -0.58); barScene.add(paneA);
const paneB = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.95, 0.08), paneMat);
paneB.position.set(2.95, 1.02, -0.92); barScene.add(paneB);

// Colored caustics cast onto the walnut bar countertop!
const causticsGroup = new THREE.Group();
for (const [cx, cz, rgb, r] of [
  [-2.4, 0.85, '160, 255, 195', 1.45],
  [-1.25, 0.72, '255, 165, 58', 1.55],
  [0.05, 0.95, '220, 240, 255', 1.65],
  [1.22, 0.75, '255, 68, 92', 1.35],
] as [number, number, string, number][]) {
  const cm = new THREE.Mesh(
    new THREE.PlaneGeometry(r, r),
    new THREE.MeshBasicMaterial({ map: makeCausticGlowTex(rgb), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  cm.rotation.x = -Math.PI / 2;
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

function applyScene(id: GlassSceneId): void {
  currentScene = id;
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
function tick(): void {
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastNow) * 0.001);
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
  renderer.render(active, camera);
  frames++;
  (window as unknown as Record<string, unknown>).__glFrames = frames;
  requestAnimationFrame(tick);
}

window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
});

const win = window as unknown as Record<string, unknown>;
win.__glSet = (opts: Partial<{ scene: GlassSceneId; optical: boolean; sun: number; thickness: number }>) => {
  autoSweep = false;
  if (opts.optical !== undefined) { opticalOn = opts.optical; u.uOptical.value = opticalOn ? 1 : 0; causticsGroup.visible = opticalOn; btnOpt.textContent = opticalOn ? 'After: Optical' : 'Before: Plain'; btnOpt.className = opticalOn ? 'on' : ''; }
  if (opts.sun !== undefined) { sunAngleDeg = opts.sun; sunSlider.value = String(sunAngleDeg); sunLbl.textContent = `${sunAngleDeg}°`; updateSun(); }
  if (opts.thickness !== undefined) { thicknessMul = opts.thickness; thSlider.value = String(thicknessMul); thLbl.textContent = `${thicknessMul.toFixed(2)}×`; u.uThickness.value = thicknessMul; }
  if (opts.scene) applyScene(opts.scene);
};
win.__glReady = true;
requestAnimationFrame(tick);
