import { measuring, meter } from '../compare/measure';
/**
 * Feature page: Living drawings (`fresnel-engine/experimental` -> `drawings`).
 *
 * Draw a crooked friend (or pick Cat / Circle / Zigzag / Line) and watch it inflate into a soft
 * crayon body with a welded ink edge, keeping every crooked ear and whisker while hopping on a
 * sunlit drafting table.
 *
 * URL params: `?tier=phone|low|medium|high|ultra`, `?backend=webgpu|webgl`, `?preset=all|cat`.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { drawings } from 'fresnel-engine/experimental';
import { backendFromUrl, bindViewportResize, computeSafePixelRatio, detectDevice, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { STAGE, startLoading } from '../loading';
import { observeLoss } from '../restoreView';

const params = new URLSearchParams(location.search);
const tier = tierFromUrlOrDevice() as drawings.DrawingTier;
const small = tier === 'phone' || tier === 'low';
const presetMode = params.get('preset') ?? 'all';
const forceWebGL = backendFromUrl() === 'webgl';

if (small || innerWidth <= 640) {
  document.getElementById('draw-panel')?.classList.add('compact');
}

const load = startLoading('drawings', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');

const info = await gpu.createGpuRenderer({
  forceWebGL,
  antialias: true,
  onFatal: (m) => load.fail(m),
});
const renderer = info.renderer;
renderer.setPixelRatio(Math.min(computeSafePixelRatio(detectDevice()), small ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = !small;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.domElement.className = 'webgl-host';
document.body.appendChild(renderer.domElement);
observeLoss(renderer, () => {});

await load.step('scene', '· setting the desk');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#efe4cd');
scene.fog = new THREE.Fog('#efe4cd', 9, 26);

const portrait = innerHeight > innerWidth;
const camera = new THREE.PerspectiveCamera(portrait ? 46 : 34, innerWidth / innerHeight, 0.1, 60);
if (presetMode === 'cat') {
  camera.position.set(0.45, 0.94, 3.05);
} else if (portrait) {
  camera.position.set(0.04, 2.75, 5.95);
} else {
  camera.position.set(0.18, 1.35, 5.15);
}

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.48;
controls.minDistance = 1.35;
controls.maxDistance = 10.5;
controls.target.set(presetMode === 'cat' ? -0.04 : portrait ? 0.02 : 0.08, presetMode === 'cat' ? 0.62 : portrait ? 0.18 : 0.56, portrait ? -0.25 : 0);
controls.update();

// Soft morning window light + warm cream bounce.
const hemi = new THREE.HemisphereLight('#fff8ea', '#b89474', 1.35);
scene.add(hemi);

const sun = new THREE.DirectionalLight('#fff1d4', 2.05);
sun.position.set(3.8, 5.4, 4.2);
sun.castShadow = !small;
if (sun.castShadow) {
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 16;
  const d = 3.6;
  sun.shadow.camera.left = -d;
  sun.shadow.camera.right = d;
  sun.shadow.camera.top = d;
  sun.shadow.camera.bottom = -d;
  sun.shadow.bias = -0.0005;
}
scene.add(sun);

const rim = new THREE.DirectionalLight('#b7d2eb', 0.55);
rim.position.set(-4.0, 2.8, -3.5);
scene.add(rim);

// Cozy wooden drafting table with cream sketchbook sheet and faint pencil rule lines.
function makePaperTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#faf4e6';
  g.fillRect(0, 0, 512, 512);
  // Subtle graph/sketch ruling.
  g.strokeStyle = 'rgba(130, 152, 168, 0.16)';
  g.lineWidth = 1;
  for (let i = 0; i <= 512; i += 32) {
    g.beginPath(); g.moveTo(0, i); g.lineTo(512, i); g.stroke();
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.stroke();
  }
  // Light paper fiber flecks.
  for (let i = 0; i < 420; i++) {
    const x = (i * 197) % 512;
    const y = (i * 331) % 512;
    g.fillStyle = i % 2 === 0 ? 'rgba(162, 134, 98, 0.08)' : 'rgba(255, 255, 255, 0.14)';
    g.fillRect(x, y, 2, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 1.5);
  return t;
}

const deskGeo = new THREE.PlaneGeometry(28, 28);
const deskMat = small
  ? new THREE.MeshLambertMaterial({ color: '#cfa982' })
  : new THREE.MeshStandardMaterial({ color: '#cfa982', roughness: 0.86, metalness: 0.0 });
const desk = new THREE.Mesh(deskGeo, deskMat);
desk.rotation.x = -Math.PI * 0.5;
desk.position.y = -0.02;
desk.receiveShadow = true;
scene.add(desk);

const sheetMat = small
  ? new THREE.MeshLambertMaterial({ map: makePaperTexture() })
  : new THREE.MeshStandardMaterial({ map: makePaperTexture(), roughness: 0.94, metalness: 0.0 });
const sheet = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.02, 3.6), sheetMat);
sheet.position.set(0, -0.01, 0);
sheet.receiveShadow = true;
scene.add(sheet);

// Tiny scattered wooden crayons along the back corner (3 low-poly props, 1 shared mat + 3 colors).
const crayonGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.42, 8);
crayonGeo.rotateZ(Math.PI * 0.5);
const crayonSpecs = [
  { color: '#e4725a', x: -2.05, z: -1.18, ry: 0.34 },
  { color: '#6caad1', x: -1.78, z: -1.32, ry: -0.22 },
  { color: '#e7bf4a', x: 1.92, z: -1.24, ry: 0.58 },
];
for (const c of crayonSpecs) {
  const m = new THREE.Mesh(crayonGeo, new THREE.MeshLambertMaterial({ color: c.color }));
  m.position.set(c.x, 0.036, c.z);
  m.rotation.y = c.ry;
  m.castShadow = !small;
  m.receiveShadow = true;
  scene.add(m);
}

// Create the living drawings pool with hard tier budget!
const pool = new drawings.LivingDrawingPool({
  tier,
  inkWidth: 0.020,
  boilStrength: 0.35,
  wobbleStrength: 0.48,
  castShadow: !small,
});
scene.add(pool.group);

// Spawn initial storybook scene.
if (presetMode === 'cat') {
  pool.spawnPreset(drawings.CROOKED_CAT_DRAWING, {
    slot: 0,
    position: [0.05, 0, 0],
    scale: 1.15,
    yaw: -0.14,
    hopSpeed: 1.0,
    hopHeight: 0.22,
  });
} else if (portrait) {
  // Compact 2x2 semi-circle so all 4 living drawings read cleanly above the sketch pad on phones!
  pool.spawnPreset(drawings.CROOKED_CAT_DRAWING, {
    slot: 0,
    position: [-0.52, 0, 0.42],
    scale: 0.86,
    yaw: 0.14,
    hopSpeed: 1.0,
    hopHeight: 0.18,
  });
  pool.spawnPreset(drawings.CIRCLE_DRAWING, {
    slot: 1,
    position: [0.58, 0, 0.40],
    scale: 0.72,
    yaw: -0.18,
    hopSpeed: 0.65,
    hopHeight: 0.12,
  });
  pool.spawnPreset(drawings.ZIGZAG_DRAWING, {
    slot: 2,
    position: [-0.46, 0, -1.08],
    scale: 0.88,
    yaw: 0.12,
    hopSpeed: 0.8,
    hopHeight: 0.14,
  });
  pool.spawnPreset(drawings.LINE_DRAWING, {
    slot: 3,
    position: [0.56, 0, -1.08],
    scale: 0.82,
    yaw: -0.22,
    hopSpeed: 0.5,
    hopHeight: 0.1,
  });
} else {
  pool.spawnPreset(drawings.CROOKED_CAT_DRAWING, {
    slot: 0,
    position: [0.05, 0, 0.25],
    scale: 1.14,
    yaw: 0.12,
    hopSpeed: 1.0,
    hopHeight: 0.22,
  });
  pool.spawnPreset(drawings.CIRCLE_DRAWING, {
    slot: 1,
    position: [-0.94, 0, -0.38],
    scale: 0.86,
    yaw: 0.28,
    hopSpeed: 0.65,
    hopHeight: 0.14,
  });
  pool.spawnPreset(drawings.ZIGZAG_DRAWING, {
    slot: 2,
    position: [1.18, 0, -0.32],
    scale: 0.9,
    yaw: -0.24,
    hopSpeed: 0.8,
    hopHeight: 0.18,
  });
  pool.spawnPreset(drawings.LINE_DRAWING, {
    slot: 3,
    position: [1.72, 0, 0.35],
    scale: 0.78,
    yaw: -0.42,
    hopSpeed: 0.5,
    hopHeight: 0.1,
  });
}

// Track runtime pipeline compiles (must stay 0 after loading!).
let compiledAfterStart = 0;
let started = false;
await load.step('shaders', '· waking crayons');
await pool.warmUp(renderer, camera);
renderer.compile(scene, camera);
pool.update(0.28);
renderer.render(scene, camera);
const basePipelines = (renderer as unknown as { info?: { programs?: unknown[] } }).info?.programs?.length ?? 0;
started = true;
load.done();

// Interactive corner sketch pad.
const pad = document.getElementById('sketch-pad') as HTMLCanvasElement;
const pctx = pad.getContext('2d')!;
const kindEl = document.getElementById('draw-kind')!;
const statsEl = document.getElementById('stats-pill')!;

const COLORS = ['#f5c78e', '#88c5e3', '#f8da6d', '#e99eb4', '#9ed1a4', '#c2a7e4'];
let chosenColor = COLORS[0];
const swatchesEl = document.getElementById('swatches')!;
COLORS.forEach((col, i) => {
  const b = document.createElement('button');
  b.className = 'swatch' + (i === 0 ? ' active' : '');
  b.style.background = col;
  b.title = col;
  b.onclick = () => {
    chosenColor = col;
    swatchesEl.querySelectorAll('.swatch').forEach((el) => el.classList.remove('active'));
    b.classList.add('active');
  };
  swatchesEl.appendChild(b);
});

let strokes: drawings.StrokePoint[][] = [];
let activeStroke: drawings.StrokePoint[] | null = null;
let lastSpawnSlot = 0;

function drawPreviewCat(): void {
  pctx.clearRect(0, 0, pad.width, pad.height);
  pctx.strokeStyle = '#2a2029';
  pctx.lineWidth = 3;
  pctx.lineCap = 'round';
  pctx.lineJoin = 'round';
  const toX = (x: number) => pad.width * 0.5 + x * 135;
  const toY = (y: number) => pad.height * 0.5 - y * 135;
  const paintLine = (pts: readonly drawings.StrokePoint[]) => {
    pctx.beginPath();
    pts.forEach((p, idx) => {
      if (idx === 0) pctx.moveTo(toX(p.x), toY(p.y));
      else pctx.lineTo(toX(p.x), toY(p.y));
    });
    pctx.stroke();
  };
  paintLine(drawings.CROOKED_CAT_DRAWING.stroke);
  pctx.lineWidth = 2;
  drawings.CROOKED_CAT_DRAWING.innerStrokes?.forEach(paintLine);
  kindEl.textContent = 'closed_free (cat)';
}

function redrawPad(): void {
  pctx.clearRect(0, 0, pad.width, pad.height);
  pctx.strokeStyle = '#2a2029';
  pctx.lineWidth = 3;
  pctx.lineCap = 'round';
  pctx.lineJoin = 'round';
  for (const s of strokes) {
    if (s.length < 2) continue;
    pctx.beginPath();
    s.forEach((p, idx) => (idx === 0 ? pctx.moveTo(p.x, p.y) : pctx.lineTo(p.x, p.y)));
    pctx.stroke();
  }
}

function getPadPoint(ev: PointerEvent): drawings.StrokePoint {
  const r = pad.getBoundingClientRect();
  return {
    x: ((ev.clientX - r.left) / r.width) * pad.width,
    y: ((ev.clientY - r.top) / r.height) * pad.height,
  };
}

pad.addEventListener('pointerdown', (ev) => {
  pad.setPointerCapture(ev.pointerId);
  activeStroke = [getPadPoint(ev)];
  strokes.push(activeStroke);
  redrawPad();
});
pad.addEventListener('pointermove', (ev) => {
  if (!activeStroke) return;
  activeStroke.push(getPadPoint(ev));
  redrawPad();
  if (strokes[0]?.length >= 4) {
    const rec = drawings.recognizeDrawing(strokes[0], { flipY: true });
    kindEl.textContent = `${rec.kind} (${Math.round(rec.confidence * 100)}%)`;
  }
});
pad.addEventListener('pointerup', () => { activeStroke = null; });

document.getElementById('btn-clear')!.addEventListener('click', () => {
  strokes = [];
  redrawPad();
  kindEl.textContent = 'draw!';
});

document.getElementById('btn-wake')!.addEventListener('click', () => {
  if (strokes.length === 0 || strokes[0].length < 2) return;
  const primary = strokes[0];
  const inner = strokes.slice(1);
  const slotIdx = (lastSpawnSlot++) % pool.budget.maxBodies;
  const spreadX = ((slotIdx % 4) - 1.5) * 0.95;
  const spreadZ = slotIdx % 2 === 0 ? 0.35 : -0.35;
  const { drawing } = pool.spawnFromStroke(primary, {
    slot: slotIdx,
    flipY: true,
    innerStrokes: inner,
    fillColor: chosenColor,
    inkColor: '#261e28',
    accentColor: '#f09474',
    position: [spreadX, 0, spreadZ],
    scale: 1.0,
    yaw: (slotIdx % 2 === 0 ? 1 : -1) * 0.14,
  });
  kindEl.textContent = `woke: ${drawing.kind}`;
  strokes = [];
  redrawPad();
  updateStats();
});

document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const k = btn.dataset.preset!;
    const preset =
      k === 'cat' ? drawings.CROOKED_CAT_DRAWING :
      k === 'circle' ? drawings.CIRCLE_DRAWING :
      k === 'zigzag' ? drawings.ZIGZAG_DRAWING :
      drawings.LINE_DRAWING;
    const slotIdx = (lastSpawnSlot++) % pool.budget.maxBodies;
    const spreadX = ((slotIdx % 4) - 1.5) * 0.95;
    const spreadZ = slotIdx % 2 === 0 ? 0.28 : -0.3;
    const { drawing } = pool.spawnPreset(preset, {
      slot: slotIdx,
      position: [spreadX, 0, spreadZ],
      scale: k === 'cat' ? 1.12 : 0.92,
      yaw: (slotIdx % 2 === 0 ? 1 : -1) * 0.16,
    });
    kindEl.textContent = `woke: ${drawing.kind}`;
    updateStats();
  });
});

drawPreviewCat();

function updateStats(): void {
  const st = pool.stats();
  const curPipelines = (renderer as unknown as { info?: { programs?: unknown[] } }).info?.programs?.length ?? basePipelines;
  if (started && curPipelines > basePipelines) compiledAfterStart = curPipelines - basePipelines;
  statsEl.textContent =
    `${info.backendName} · ${tier} · ${st.activeBodies}/${st.maxBodies} bodies · ` +
    `${st.totalTris.toLocaleString()}/${st.maxTotalTris.toLocaleString()} tris · ` +
    `compiles: ${compiledAfterStart}`;
}
updateStats();

bindViewportResize(renderer.domElement, (w, h) => {
  camera.aspect = w / Math.max(h, 1);
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});

let lastTime = measuring ? 0 : performance.now();
let rafId = 0;
let frameCount = 0;
function tick(now: number): void {
  if (!measuring) rafId = requestAnimationFrame(tick);
  const dt = Math.min((now - lastTime) * 0.001, 0.05);
  lastTime = now;
  controls.update();
  pool.update(dt);
  renderer.render(scene, camera);
  frameCount++;
  if (frameCount % 30 === 0) updateStats();
}
if (measuring) meter({ renderer })!(tick);
else rafId = requestAnimationFrame(tick);

// Expose deterministic inspection hook for automated captures.
(window as unknown as Record<string, unknown>).livingDrawings = {
  backend: info.backendName,
  tier,
  stats: () => pool.stats(),
  setTimeJump: (sec: number) => {
    const steps = Math.ceil(sec / 0.04);
    for (let i = 0; i < steps; i++) pool.update(0.04);
    renderer.render(scene, camera);
  },
  setCamera: (x: number, y: number, z: number, tx = 0, ty = 0.56, tz = 0) => {
    camera.position.set(x, y, z);
    controls.target.set(tx, ty, tz);
    controls.update();
    renderer.render(scene, camera);
  },
  wakePreset: (id: 'cat' | 'circle' | 'zigzag' | 'line') => {
    const p = id === 'cat' ? drawings.CROOKED_CAT_DRAWING : id === 'circle' ? drawings.CIRCLE_DRAWING : id === 'zigzag' ? drawings.ZIGZAG_DRAWING : drawings.LINE_DRAWING;
    return pool.spawnPreset(p, { slot: 0, position: [0, 0, 0], scale: 1.15 }).drawing.kind;
  },
  compiledAfterStart: () => compiledAfterStart,
  dispose: () => { cancelAnimationFrame(rafId); pool.dispose(); renderer.dispose(); },
};
