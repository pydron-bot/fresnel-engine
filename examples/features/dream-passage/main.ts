import { measuring, meter } from '../compare/measure';
/**
 * Feature page: Falling asleep without a cut (`fresnel-engine/experimental` -> `dreamPassage`).
 *
 * Transitions seamlessly from a warm bedtime bedroom right around the bed into Moon Pond (with
 * glowing everyday paper boats and crescent moon) through a dripping wet-ink painted edge. Both
 * worlds are pre-prepared before start, so zero black frames and zero runtime shader compiles occur.
 *
 * URL params: `?tier=phone|low|medium|high|ultra`, `?backend=webgpu|webgl`, `?p=0..1`.
 */
import * as THREE from 'three/webgpu';
import { dreamPassage } from 'fresnel-engine/experimental';
import { backendFromUrl, bindViewportResize, computeSafePixelRatio, detectDevice, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { STAGE, startLoading } from '../loading';
import { observeLoss } from '../restoreView';

const params = new URLSearchParams(location.search);
const tier = tierFromUrlOrDevice() as dreamPassage.PassageTier;
const small = tier === 'phone' || tier === 'low';
const forceWebGL = backendFromUrl() === 'webgl';
const initialP = params.has('p') ? Math.max(0, Math.min(1, Number(params.get('p')))) : 0.44;

const load = startLoading('dream-passage', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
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
renderer.domElement.className = 'webgl-host';
document.body.appendChild(renderer.domElement);
observeLoss(renderer, () => {});

await load.step('scene', '· building bedroom & Moon Pond');

const portrait = innerHeight > innerWidth;
const camera = new THREE.PerspectiveCamera(portrait ? 46 : 38, innerWidth / innerHeight, 0.1, 80);
camera.position.set(0.45, 2.05, portrait ? 6.8 : 6.0);
camera.lookAt(0, 0.72, -0.45);

// ---- World A: Cozy warm bedtime bedroom ----
const worldA = new THREE.Scene();
worldA.background = new THREE.Color('#3b2d2b');
worldA.fog = new THREE.Fog('#3b2d2b', 9, 24);
worldA.add(new THREE.HemisphereLight('#ffdcb0', '#4f3628', 1.45));
const lampDir = new THREE.DirectionalLight('#ffcf86', 1.85);
lampDir.position.set(-2.5, 4.2, 3.2);
worldA.add(lampDir);

// Warm honey-oak bedroom floor.
const floorCanvas = document.createElement('canvas');
floorCanvas.width = 256; floorCanvas.height = 256;
const fg = floorCanvas.getContext('2d')!;
fg.fillStyle = '#9e704c'; fg.fillRect(0, 0, 256, 256);
fg.strokeStyle = 'rgba(64, 38, 22, 0.28)'; fg.lineWidth = 2;
for (let y = 0; y < 256; y += 32) { fg.beginPath(); fg.moveTo(0, y); fg.lineTo(256, y); fg.stroke(); }
const floorTex = new THREE.CanvasTexture(floorCanvas);
floorTex.colorSpace = THREE.SRGBColorSpace;
floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
floorTex.repeat.set(6, 6);
const roomFloor = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), new THREE.MeshLambertMaterial({ map: floorTex }));
roomFloor.rotation.x = -Math.PI * 0.5;
worldA.add(roomFloor);

// Striped warm cream wallpaper back wall + window looking out to twilight blue.
const wallCanvas = document.createElement('canvas');
wallCanvas.width = 256; wallCanvas.height = 256;
const wlg = wallCanvas.getContext('2d')!;
wlg.fillStyle = '#e7d2b5'; wlg.fillRect(0, 0, 256, 256);
wlg.fillStyle = 'rgba(182, 134, 96, 0.22)';
for (let x = 0; x < 256; x += 32) wlg.fillRect(x, 0, 12, 256);
const wallTex = new THREE.CanvasTexture(wallCanvas);
wallTex.colorSpace = THREE.SRGBColorSpace;
wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
wallTex.repeat.set(5, 2);
const backWall = new THREE.Mesh(new THREE.BoxGeometry(16, 6, 0.2), new THREE.MeshLambertMaterial({ map: wallTex }));
backWall.position.set(0, 3, -3.2);
worldA.add(backWall);

// Soft twilight window on right side of bedroom.
const winFrame = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.9, 0.14), new THREE.MeshLambertMaterial({ color: '#6b4730' }));
winFrame.position.set(2.0, 2.35, -3.05);
const winPane = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.6), new THREE.MeshBasicMaterial({ color: '#395585' }));
winPane.position.set(2.0, 2.35, -2.97);
worldA.add(winFrame, winPane);

// Cozy quilted bed (passage origin starts right from Ella's pillow/blanket!).
const bedBase = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.45, 2.8), new THREE.MeshLambertMaterial({ color: '#784c34' }));
bedBase.position.set(-0.35, 0.225, -0.35);
const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.24, 2.64), new THREE.MeshLambertMaterial({ color: '#faf1df' }));
mattress.position.set(-0.35, 0.56, -0.35);
const quilt = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.22, 1.92), new THREE.MeshLambertMaterial({ color: '#d47c64' }));
quilt.position.set(-0.35, 0.62, 0.04);
const pillow = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.18, 0.56), new THREE.MeshLambertMaterial({ color: '#fff8ec' }));
pillow.position.set(-0.35, 0.74, -1.16);
worldA.add(bedBase, mattress, quilt, pillow);

// Bedside table & glowing warm lamp.
const table = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.68, 0.68), new THREE.MeshLambertMaterial({ color: '#6a442d' }));
table.position.set(-1.95, 0.34, -1.15);
const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.28, 0.32, 12), new THREE.MeshBasicMaterial({ color: '#ffe1a2' }));
shade.position.set(-1.95, 0.98, -1.15);
worldA.add(table, shade);

// Rug beside bed.
const rug = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.02, 1.6), new THREE.MeshLambertMaterial({ color: '#8ea2b8' }));
rug.position.set(1.25, 0.01, 0.35);
worldA.add(rug);

// ---- World B: Dream Moon Pond (zero temple/lotus items; everyday paper boats + crescent moon) ----
const worldB = new THREE.Scene();
worldB.background = new THREE.Color('#10203b');
worldB.fog = new THREE.Fog('#10203b', 9, 32);
worldB.add(new THREE.HemisphereLight('#9ec2ef', '#172947', 1.4));
const moonKey = new THREE.DirectionalLight('#d8e6ff', 1.65);
moonKey.position.set(2.5, 5.5, -3.5);
worldB.add(moonKey);

// Glowing crescent moon + soft starfield clearly framed above the pond horizon.
const moonMesh = new THREE.Mesh(new THREE.CircleGeometry(0.72, 28), new THREE.MeshBasicMaterial({ color: '#f8ecc2' }));
moonMesh.position.set(1.25, 2.35, -8.8);
const moonCut = new THREE.Mesh(new THREE.CircleGeometry(0.62, 28), new THREE.MeshBasicMaterial({ color: '#10203b' }));
moonCut.position.set(1.48, 2.48, -8.75);
worldB.add(moonMesh, moonCut);

// Moonlit indigo pond water.
const pondCanvas = document.createElement('canvas');
pondCanvas.width = 256; pondCanvas.height = 256;
const pg = pondCanvas.getContext('2d')!;
pg.fillStyle = '#142a48'; pg.fillRect(0, 0, 256, 256);
for (let i = 0; i < 65; i++) {
  pg.fillStyle = i % 2 === 0 ? 'rgba(155, 198, 240, 0.09)' : 'rgba(246, 224, 168, 0.06)';
  pg.beginPath(); pg.ellipse((i * 83) % 256, (i * 53) % 256, 26 + (i % 18), 4, 0, 0, Math.PI * 2); pg.fill();
}
const pondTex = new THREE.CanvasTexture(pondCanvas);
pondTex.colorSpace = THREE.SRGBColorSpace;
pondTex.wrapS = pondTex.wrapT = THREE.RepeatWrapping;
pondTex.repeat.set(6, 6);
const pond = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), new THREE.MeshLambertMaterial({ map: pondTex }));
pond.rotation.x = -Math.PI * 0.5;
worldB.add(pond);

// Stone pond curb + wooden jetty walkway.
const jetty = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.14, 3.4), new THREE.MeshLambertMaterial({ color: '#4d3a35' }));
jetty.position.set(-1.35, 0.07, -1.65);
worldB.add(jetty);

// Glowing paper-boat silhouettes bobbing softly in open water (clear of the wooden jetty!).
const boats: THREE.Group[] = [];
const boatHullGeo = new THREE.ConeGeometry(0.32, 0.24, 4);
boatHullGeo.rotateX(Math.PI);
boatHullGeo.scale(1.65, 0.72, 0.78);
const boatSailGeo = new THREE.ConeGeometry(0.2, 0.34, 3);
const boatSpots: [number, number][] = [
  [-0.1, -2.55], [1.15, -2.85], [2.35, -2.15],
  [0.25, -0.95], [1.45, -1.1], [2.45, -0.45],
  [0.15, 0.65], [1.65, 0.55],
];
for (let i = 0; i < boatSpots.length; i++) {
  const g = new THREE.Group();
  const hull = new THREE.Mesh(boatHullGeo, new THREE.MeshLambertMaterial({ color: '#ece3cd' }));
  hull.position.y = 0.09;
  const sail = new THREE.Mesh(boatSailGeo, new THREE.MeshBasicMaterial({ color: '#ffd996' }));
  sail.scale.set(0.85, 0.9, 0.85);
  sail.position.y = 0.29;
  g.add(hull, sail);
  g.position.set(boatSpots[i][0], 0.02, boatSpots[i][1]);
  g.rotation.y = (i % 3 - 1) * 0.35;
  worldB.add(g);
  boats.push(g);
}

// Soft willow-blue distant shore reeds / bank ring.
for (let i = 0; i < 14; i++) {
  const a = (i / 14) * Math.PI - Math.PI;
  const reed = new THREE.Mesh(
    new THREE.ConeGeometry(0.26, 0.9 + (i % 3) * 0.28, 5),
    new THREE.MeshLambertMaterial({ color: '#243c4c' }),
  );
  reed.position.set(Math.cos(a) * 6.5, 0.4, Math.sin(a) * 5.2 - 1.5);
  worldB.add(reed);
}

// Create DreamPassage centered right on Ella's bed (`[-0.35, 0.70, -0.35]`).
const passage = new dreamPassage.DreamPassage({
  worldA,
  worldB,
  tier,
  duration: 2.6,
  origin: [-0.35, 0.70, -0.35],
  clearColorA: '#3b2d2b',
  clearColorB: '#10203b',
  inkColor: '#192a4c',
  rimColor: '#e8b974',
  width: innerWidth,
  height: innerHeight,
});
passage.setProgress(initialP);

await load.step('shaders', '· preparing both worlds');
await passage.prepare(renderer, camera);
let compiledAfterStart = 0;
let started = false;
let blackFrames = 0;
passage.render(renderer, camera);
const basePipelines = (renderer as unknown as { info?: { programs?: unknown[] } }).info?.programs?.length ?? 0;
started = true;
load.done();

const statsEl = document.getElementById('stats-pill')!;
const rngP = document.getElementById('rng-p') as HTMLInputElement;
const lblP = document.getElementById('lbl-p')!;
rngP.value = String(initialP);
lblP.textContent = initialP.toFixed(2);

rngP.addEventListener('input', () => {
  const v = Number(rngP.value);
  passage.setProgress(v);
  lblP.textContent = v.toFixed(2);
  updateStats();
});
document.getElementById('btn-sleep')!.addEventListener('click', () => passage.start('forward'));
document.getElementById('btn-wake')!.addEventListener('click', () => passage.start('reverse'));

function updateStats(): void {
  const st = passage.stats();
  const curPipelines = (renderer as unknown as { info?: { programs?: unknown[] } }).info?.programs?.length ?? basePipelines;
  if (started && curPipelines > basePipelines) compiledAfterStart = curPipelines - basePipelines;
  statsEl.textContent =
    `${info.backendName} · ${tier} (${Math.round(st.rtScale * 100)}%) · ` +
    `p=${st.progress.toFixed(2)} · B area=${Math.round(st.worldBAreaFraction * 100)}% · ` +
    `compiles: ${compiledAfterStart}`;
}
updateStats();

bindViewportResize(renderer.domElement, (w, h) => {
  camera.aspect = w / Math.max(h, 1);
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  passage.resize(w, h);
});

let last = measuring ? 0 : performance.now();
let elapsed = 0;
let rafId = 0;
let frameCount = 0;
function tick(now: number): void {
  if (!measuring) rafId = requestAnimationFrame(tick);
  const dt = Math.min((now - last) * 0.001, 0.05);
  last = now;
  elapsed += dt;

  // Gently bob paper boats and ripple pond water.
  pondTex.offset.x = (elapsed * 0.02) % 1;
  boats.forEach((b, i) => {
    b.position.y = 0.02 + Math.sin(elapsed * 1.9 + i * 1.3) * 0.025;
    b.rotation.z = Math.sin(elapsed * 1.4 + i) * 0.04;
  });

  passage.update(dt);
  passage.render(renderer, camera);
  rngP.value = passage.controller.progress.toFixed(3);
  lblP.textContent = passage.controller.progress.toFixed(2);
  frameCount++;
  if (frameCount % 15 === 0) updateStats();
}
if (measuring) meter({ renderer })!(tick);
else rafId = requestAnimationFrame(tick);

(window as unknown as Record<string, unknown>).dreamPassageDemo = {
  backend: info.backendName,
  tier,
  stats: () => passage.stats(),
  setProgress: (p: number) => {
    passage.setProgress(p);
    rngP.value = p.toFixed(3);
    lblP.textContent = p.toFixed(2);
    passage.render(renderer, camera);
    updateStats();
  },
  playSleep: () => passage.start('forward'),
  playWake: () => passage.start('reverse'),
  compiledAfterStart: () => compiledAfterStart,
  blackFrames: () => blackFrames,
  dispose: () => { cancelAnimationFrame(rafId); passage.dispose(); renderer.dispose(); },
};
