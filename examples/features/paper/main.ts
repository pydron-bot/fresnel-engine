import { measuring, meter } from '../compare/measure';
/**
 * Feature page: Paper that folds (`fresnel-engine/experimental` -> `paper`).
 *
 * Showcases all four everyday paper presets (`boat`, `crane`, `fan`, `popup_door`) rendered with
 * ONE `InstancedMesh` draw call per pattern, two distinct sides, persistent creases, wind flutter,
 * and the continuous **trouble → paper boat → floats off** move over an evening garden pond.
 *
 * URL params: `?tier=phone|low|medium|high|ultra`, `?backend=webgpu|webgl`, `?phase=0..1`.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { paper } from 'fresnel-engine/experimental';
import { backendFromUrl, bindViewportResize, computeSafePixelRatio, detectDevice, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { STAGE, startLoading } from '../loading';
import { observeLoss } from '../restoreView';

const params = new URLSearchParams(location.search);
const tier = tierFromUrlOrDevice() as paper.PaperTier;
const small = tier === 'phone' || tier === 'low';
const forceWebGL = backendFromUrl() === 'webgl';
const initialPhase = params.has('phase') ? Math.max(0, Math.min(1, Number(params.get('phase')))) : 0.62;

const load = startLoading('paper', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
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
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = !small;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.domElement.className = 'webgl-host';
document.body.appendChild(renderer.domElement);
observeLoss(renderer, () => {});

await load.step('scene', '· folding sheets');
const scene = new THREE.Scene();
scene.background = new THREE.Color('#1f2f46');
scene.fog = new THREE.Fog('#1f2f46', 8, 28);

const portrait = innerHeight > innerWidth;
const camera = new THREE.PerspectiveCamera(portrait ? 48 : 36, innerWidth / innerHeight, 0.1, 60);
camera.position.set(portrait ? 0.1 : -0.45, portrait ? 2.45 : 2.15, portrait ? 6.2 : 4.95);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.48;
controls.target.set(0.25, 0.35, -0.15);
controls.update();

// Soft twilight sky light + warm porch lamp key + cool moonlight rim.
scene.add(new THREE.HemisphereLight('#a8c4e4', '#26384d', 1.15));
const key = new THREE.DirectionalLight('#ffdfb0', 2.1);
key.position.set(3.5, 5.2, 4.0);
key.castShadow = !small;
if (key.castShadow) {
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 16;
  const d = 4.2;
  key.shadow.camera.left = -d;
  key.shadow.camera.right = d;
  key.shadow.camera.top = d;
  key.shadow.camera.bottom = -d;
  key.shadow.bias = -0.0008;
  key.shadow.normalBias = 0.028;
}
scene.add(key);

const rim = new THREE.DirectionalLight('#8eb8e5', 0.9);
rim.position.set(-4.0, 2.8, -3.5);
scene.add(rim);

// Calm evening garden pond with soft organic ripples + moonlit sheen (no harsh stripes).
const waterGeo = new THREE.PlaneGeometry(36, 36);
const waterCanvas = document.createElement('canvas');
waterCanvas.width = 512;
waterCanvas.height = 512;
const wg = waterCanvas.getContext('2d')!;
wg.fillStyle = '#183049';
wg.fillRect(0, 0, 512, 512);
for (let i = 0; i < 120; i++) {
  const x = (i * 197 + 41) % 512;
  const y = (i * 131 + 23) % 512;
  wg.fillStyle = i % 3 === 0 ? 'rgba(122, 168, 212, 0.045)' : 'rgba(244, 208, 146, 0.025)';
  wg.beginPath();
  wg.ellipse(x, y, 42 + (i % 34), 6 + (i % 5), 0, 0, Math.PI * 2);
  wg.fill();
}
const waterTex = new THREE.CanvasTexture(waterCanvas);
waterTex.colorSpace = THREE.SRGBColorSpace;
waterTex.wrapS = waterTex.wrapT = THREE.RepeatWrapping;
waterTex.repeat.set(4, 4);

const water = new THREE.Mesh(
  waterGeo,
  small
    ? new THREE.MeshLambertMaterial({ map: waterTex })
    : new THREE.MeshStandardMaterial({ map: waterTex, roughness: 0.34, metalness: 0.14 }),
);
water.rotation.x = -Math.PI * 0.5;
water.receiveShadow = true;
scene.add(water);

// Warm wooden garden dock ledge with plank lines holding the pop-up door & pleated fan.
const dockCanvas = document.createElement('canvas');
dockCanvas.width = 256;
dockCanvas.height = 128;
const dg = dockCanvas.getContext('2d')!;
dg.fillStyle = '#6c4d37';
dg.fillRect(0, 0, 256, 128);
dg.strokeStyle = 'rgba(38, 24, 14, 0.35)';
dg.lineWidth = 3;
for (let y = 26; y < 128; y += 26) { dg.beginPath(); dg.moveTo(0, y); dg.lineTo(256, y); dg.stroke(); }
const dockTex = new THREE.CanvasTexture(dockCanvas);
dockTex.colorSpace = THREE.SRGBColorSpace;
const dock = new THREE.Mesh(
  new THREE.BoxGeometry(3.8, 0.12, 1.35),
  new THREE.MeshLambertMaterial({ map: dockTex }),
);
dock.position.set(-0.55, 0.04, -1.55);
dock.receiveShadow = true;
dock.castShadow = !small;
scene.add(dock);

// Instanced fields: 1 single draw call per pattern!
const boatField = new paper.InstancedPaperField({ pattern: 'boat', tier, windStrength: 1.0, castShadow: !small });
const craneField = new paper.InstancedPaperField({ pattern: 'crane', tier, windStrength: 1.2, castShadow: !small });
const fanField = new paper.InstancedPaperField({ pattern: 'fan', tier, windStrength: 1.0, castShadow: !small });
const doorField = new paper.InstancedPaperField({ pattern: 'popup_door', tier, windStrength: 0.6, castShadow: !small });

scene.add(boatField.mesh, craneField.mesh, fanField.mesh, doorField.mesh);

const boatCount = small ? 8 : 12;
const craneCount = small ? 4 : 6;
let heroT = initialPhase;
let autoPlay = true;
let unfoldMode = false;
let elapsed = 0;

function layoutAll(t: number): void {
  const hero = paper.evaluateTroubleToBoatMove(t, { startY: 0.58, waterY: 0.02, driftDistance: 2.35 });
  // Slot 0 is the hero trouble -> boat -> float move right across the foreground!
  boatField.setInstance(0, {
    x: -0.95 + hero.position[0],
    y: hero.position[1],
    z: 0.35 + hero.position[2],
    rx: hero.rotation[0],
    ry: hero.rotation[1],
    rz: hero.rotation[2],
    scale: 1.18,
    fold: unfoldMode ? 0.18 : hero.foldProgress,
    creaseMemory: Math.max(hero.creaseMemory, 0.9),
    crumple: unfoldMode ? 0 : hero.crumple,
    phase: 0.2,
  });

  // Companion instanced paper boats gently floating on the pond in front of the dock in the SAME 1 draw call!
  for (let i = 1; i < boatCount; i++) {
    const row = i % 2;
    const col = Math.floor((i - 1) / 2);
    const span = Math.max(1, Math.ceil((boatCount - 1) / 2) - 1);
    const u = col / span;
    const bx = -2.1 + u * 4.4 + (row === 1 ? 0.35 : 0) + Math.sin(elapsed * 0.35 + i) * 0.12;
    const bz = -0.35 + row * 1.25 + Math.cos(elapsed * 0.3 + i) * 0.1;
    boatField.setInstance(i, {
      x: bx,
      y: 0.015 + Math.sin(elapsed * 2.1 + i * 1.4) * 0.018,
      z: bz,
      ry: -0.25 + (i % 4) * 0.22 + Math.sin(elapsed * 0.5 + i) * 0.08,
      rz: Math.sin(elapsed * 1.8 + i) * 0.04,
      scale: 0.56 + (i % 3) * 0.11,
      fold: unfoldMode ? 0.2 : 1.0,
      creaseMemory: 1.0,
      crumple: 0,
      phase: i * 1.3,
    });
  }
  boatField.commit(boatCount);

  // Instanced paper cranes gliding gracefully above the pond (1 draw call!).
  for (let i = 0; i < craneCount; i++) {
    const orb = elapsed * 0.32 + (i / craneCount) * Math.PI * 2;
    craneField.setInstance(i, {
      x: Math.cos(orb) * (1.8 + (i % 2) * 0.55) + 0.15,
      y: 1.38 + (i % 3) * 0.26 + Math.sin(elapsed * 1.6 + i) * 0.08,
      z: Math.sin(orb) * 0.85 - 0.65,
      ry: -orb + Math.PI * 0.5,
      rz: Math.sin(elapsed * 2.8 + i) * 0.06,
      scale: 0.66 + (i % 2) * 0.16,
      fold: unfoldMode ? 0.28 : 1.0,
      creaseMemory: 1.0,
      phase: i * 1.9,
    });
  }
  craneField.commit(craneCount);

  // Pleated accordion fan resting on the wooden dock (1 draw call!).
  fanField.setInstance(0, { x: -1.52, y: 0.098, z: -1.35, ry: 0.32, scale: 0.85, fold: unfoldMode ? 0.25 : 1.0, creaseMemory: 1.0, phase: 0.4 });
  fanField.setInstance(1, { x: -0.98, y: 0.098, z: -1.78, ry: 0.58, scale: 0.56, fold: unfoldMode ? 0.2 : 0.82, creaseMemory: 1.0, phase: 1.7 });
  fanField.commit(2);

  // Pop-up book doorway opening cleanly on the dock edge (1 draw call!).
  doorField.setInstance(0, { x: 0.32, y: 0.115, z: -1.48, ry: -0.18, scale: 1.25, fold: unfoldMode ? 0.22 : 1.0, creaseMemory: 1.0, phase: 0.9 });
  doorField.commit(1);
}

layoutAll(heroT);

// Track runtime pipeline compiles (must stay 0 after start!).
let compiledAfterStart = 0;
let started = false;
await load.step('shaders', '· warming creases');
await Promise.all([
  boatField.warmUp(renderer, camera),
  craneField.warmUp(renderer, camera),
  fanField.warmUp(renderer, camera),
  doorField.warmUp(renderer, camera),
]);
renderer.compile(scene, camera);
renderer.render(scene, camera);
const basePipelines = (renderer as unknown as { info?: { programs?: unknown[] } }).info?.programs?.length ?? 0;
started = true;
load.done();

const statsEl = document.getElementById('stats-pill')!;
const rngT = document.getElementById('rng-t') as HTMLInputElement;
const lblT = document.getElementById('lbl-t')!;
const rngWind = document.getElementById('rng-wind') as HTMLInputElement;
const lblWind = document.getElementById('lbl-wind')!;
const btnPlay = document.getElementById('btn-play')!;
const btnUnfold = document.getElementById('btn-unfold')!;

rngT.value = String(heroT);
lblT.textContent = heroT.toFixed(2);

rngT.addEventListener('input', () => {
  autoPlay = false;
  heroT = Number(rngT.value);
  lblT.textContent = heroT.toFixed(2);
  layoutAll(heroT);
});
rngWind.addEventListener('input', () => {
  const w = Number(rngWind.value);
  lblWind.textContent = w.toFixed(1);
  boatField.setWind(w); craneField.setWind(w * 1.2); fanField.setWind(w); doorField.setWind(w * 0.6);
});
btnPlay.addEventListener('click', () => {
  unfoldMode = false;
  heroT = 0;
  autoPlay = true;
});
btnUnfold.addEventListener('click', () => {
  unfoldMode = !unfoldMode;
  btnUnfold.textContent = unfoldMode ? 'Refold' : 'Unfold';
  layoutAll(heroT);
});

function updateStats(): void {
  const b = boatField.stats();
  const c = craneField.stats();
  const f = fanField.stats();
  const d = doorField.stats();
  const totalInst = b.active + c.active + f.active + d.active;
  const totalDraws = b.draws + c.draws + f.draws + d.draws;
  const totalTris = b.totalTris + c.totalTris + f.totalTris + d.totalTris;
  const curPipelines = (renderer as unknown as { info?: { programs?: unknown[] } }).info?.programs?.length ?? basePipelines;
  if (started && curPipelines > basePipelines) compiledAfterStart = curPipelines - basePipelines;
  statsEl.textContent =
    `${info.backendName} · ${tier} · ${totalInst} sheets in ${totalDraws} draws · ` +
    `${totalTris.toLocaleString()} tris · compiles: ${compiledAfterStart}`;
}
updateStats();

bindViewportResize(renderer.domElement, (w, h) => {
  camera.aspect = w / Math.max(h, 1);
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});

let last = measuring ? 0 : performance.now();
let rafId = 0;
let frameCount = 0;
function tick(now: number): void {
  if (!measuring) rafId = requestAnimationFrame(tick);
  const dt = Math.min((now - last) * 0.001, 0.05);
  last = now;
  elapsed += dt;
  if (autoPlay) {
    heroT = (heroT + dt * 0.14) % 1.0;
    rngT.value = heroT.toFixed(3);
    lblT.textContent = heroT.toFixed(2);
  }
  layoutAll(heroT);
  boatField.update(dt);
  craneField.update(dt);
  fanField.update(dt);
  doorField.update(dt);
  waterTex.offset.x = (elapsed * 0.025) % 1;
  controls.update();
  renderer.render(scene, camera);
  frameCount++;
  if (frameCount % 30 === 0) updateStats();
}
if (measuring) meter({ renderer })!(tick);
else rafId = requestAnimationFrame(tick);

(window as unknown as Record<string, unknown>).paperDemo = {
  backend: info.backendName,
  tier,
  stats: () => ({
    boat: boatField.stats(),
    crane: craneField.stats(),
    fan: fanField.stats(),
    door: doorField.stats(),
  }),
  setPhase: (t: number, unfold = false) => {
    autoPlay = false;
    unfoldMode = unfold;
    heroT = Math.max(0, Math.min(1, t));
    rngT.value = heroT.toFixed(3);
    lblT.textContent = heroT.toFixed(2);
    layoutAll(heroT);
    renderer.render(scene, camera);
  },
  setCamera: (x: number, y: number, z: number, tx = 0.15, ty = 0.35, tz = -0.25) => {
    camera.position.set(x, y, z);
    controls.target.set(tx, ty, tz);
    controls.update();
    renderer.render(scene, camera);
  },
  compiledAfterStart: () => compiledAfterStart,
  dispose: () => {
    cancelAnimationFrame(rafId);
    boatField.dispose(); craneField.dispose(); fanField.dispose(); doorField.dispose();
    renderer.dispose();
  },
};
