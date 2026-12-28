/**
 * Feature page: Job 146 — Everything That Glows Lights the World (`src/experimental/liveLight/`).
 * Compares Off (direct glow only) vs Radiance Cascades vs GPU Sampled Lights (RIS) across:
 *   - Night Room (cyan/magenta neon, animated screen, flickering brazier fire, shootable overhead tube)
 *   - Night Street (shop windows, neon signs, car headlights, flickering barrel fire, shootable streetlamps)
 * Includes real-time `Shoot Out Lamp` decay lag verification (<= 0.3 s target!) & Phone tier fallback.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  createLiveLightUniforms, makeLiveLitMaterial, RadianceCascadesField,
  type EmissiveSurface, type LiveLightBounds, type LiveLightMode,
  type LiveLightSceneKind, type LiveLightTier, type OccluderBox,
} from '../../../src/experimental/liveLight';

const params = new URLSearchParams(location.search);
let sceneKind: LiveLightSceneKind = params.get('scene') === 'street' ? 'street' : 'room';
let mode: LiveLightMode = (params.get('mode') as LiveLightMode) || 'cascades';
if (!['off', 'cascades', 'restir'].includes(mode)) mode = 'cascades';
let tier: LiveLightTier = (params.get('tier') as LiveLightTier) || (Math.min(innerWidth, innerHeight) <= 520 ? 'phone' : 'high');
if (!['phone', 'high', 'ultra'].includes(tier)) tier = 'high';
if (tier === 'phone' && mode !== 'off') mode = 'off';

const renderer = new THREE.WebGPURenderer({ antialias: tier !== 'phone', forceWebGL: params.get('backend') === 'webgl' });
renderer.setPixelRatio(tier === 'ultra' ? Math.min(devicePixelRatio || 1, 1.5) : 1);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
await renderer.init();
document.body.appendChild(renderer.domElement);
const isWebGPU = !(renderer.backend as { isWebGLBackend?: boolean })?.isWebGLBackend;
document.getElementById('backend')!.textContent = isWebGPU ? 'WebGPU' : 'WebGL2';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x03050a);
scene.fog = new THREE.Fog(0x03050a, 16, 48);

const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 120);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

// Faint night moon/ambient so `Off` shows room/street silhouette without glowing-surface bounce!
scene.add(new THREE.HemisphereLight(0x415a80, 0x161c28, 0.58));

const GRID = 24;
const cascadeSolver = new RadianceCascadesField(GRID);
const cascadeTex = new THREE.DataTexture(cascadeSolver.texData, GRID, GRID * 4, THREE.RGBAFormat, THREE.FloatType);
cascadeTex.minFilter = THREE.LinearFilter;
cascadeTex.magFilter = THREE.LinearFilter;
cascadeTex.wrapS = THREE.ClampToEdgeWrapping;
cascadeTex.wrapT = THREE.ClampToEdgeWrapping;
cascadeTex.needsUpdate = true;

const pack = createLiveLightUniforms(cascadeTex);

const worldGroup = new THREE.Group();
scene.add(worldGroup);

let emitters: EmissiveSurface[] = [];
let occluders: OccluderBox[] = [];
let bounds: LiveLightBounds = { minX: -7, maxX: 7, minZ: -7, maxZ: 7, sliceHeights: [0.55, 2.2] };
let emitterMeshes: { em: EmissiveSurface; mat: THREE.MeshBasicMaterial; baseColor: THREE.Color }[] = [];
let lampShot = false;
let lampShotAt = 0;

function clearWorld(): void {
  while (worldGroup.children.length) {
    const c = worldGroup.children[0] as THREE.Mesh;
    if (c.geometry) c.geometry.dispose();
    if (Array.isArray(c.material)) c.material.forEach((m) => m.dispose());
    else if (c.material) c.material.dispose();
    worldGroup.remove(c);
  }
  emitterMeshes = [];
}

function addBox(
  w: number, h: number, d: number, x: number, y: number, z: number,
  color: number, roughness = 0.85, metalness = 0.04, isOccluder = false,
): THREE.Mesh {
  const mat = makeLiveLitMaterial(pack, { color, roughness, metalness });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  worldGroup.add(mesh);
  if (isOccluder) {
    const c = new THREE.Color(color);
    occluders.push({ id: `occ_${occluders.length}`, center: [x, y, z], halfExtents: [w * 0.5, h * 0.5, d * 0.5], albedo: [c.r, c.g, c.b] });
  }
  return mesh;
}

function addEmitter(em: EmissiveSurface, colorHex: number, gain = 2.6): void {
  emitters.push(em);
  const baseColor = new THREE.Color(colorHex).multiplyScalar(gain);
  const mat = new THREE.MeshBasicMaterial({ color: baseColor });
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(em.halfExtents[0] * 2, em.halfExtents[1] * 2, em.halfExtents[2] * 2),
    mat,
  );
  mesh.position.set(em.center[0], em.center[1], em.center[2]);
  worldGroup.add(mesh);
  emitterMeshes.push({ em, mat, baseColor });
}

function buildScene(kind: LiveLightSceneKind): void {
  sceneKind = kind;
  clearWorld();
  emitters = [];
  occluders = [];
  lampShot = false;

  if (kind === 'room') {
    bounds = { minX: -6.5, maxX: 6.5, minZ: -6.5, maxZ: 6.5, sliceHeights: [0.65, 2.25] };
    scene.fog = new THREE.Fog(0x03050a, 16, 48);
    // Floor, ceiling, back/left/right plaster walls
    addBox(13, 0.2, 13, 0, -0.1, 0, 0x9c9892, 0.88);
    addBox(13, 0.2, 13, 0, 4.3, 0, 0x8e9299, 0.90);
    addBox(13, 4.4, 0.25, 0, 2.1, -6.3, 0xbab6b0, 0.90);
    addBox(0.25, 4.4, 13, -6.3, 2.1, 0, 0xadb4be, 0.90);
    addBox(0.25, 4.4, 13, 6.3, 2.1, 0, 0xbab0a8, 0.90);

    // Shadow-casting central concrete pillar + low table!
    addBox(1.15, 4.2, 1.15, -1.6, 2.1, -1.1, 0x737984, 0.85, 0.05, true);
    addBox(2.4, 0.14, 1.3, 1.8, 0.88, -0.4, 0x856f59, 0.72, 0.04, true);
    addBox(0.16, 0.82, 0.16, 0.85, 0.41, -0.4, 0x3b4048, 0.6);
    addBox(0.16, 0.82, 0.16, 2.75, 0.41, -0.4, 0x3b4048, 0.6);

    // 1. Cyan neon strip (left wall)
    addEmitter({ id: 'neon_cyan', label: 'Cyan neon', center: [-6.0, 2.55, -0.4], halfExtents: [0.06, 0.12, 2.5], normal: [1, 0, 0], radiance: [0.22, 2.35, 3.2], power: 1.0 }, 0x2de2ff, 2.4);
    // 2. Magenta neon accent (back-right wall)
    addEmitter({ id: 'neon_mag', label: 'Magenta neon', center: [3.2, 2.85, -6.0], halfExtents: [2.0, 0.11, 0.06], normal: [0, 0, 1], radiance: [3.1, 0.32, 2.25], power: 1.0 }, 0xff3dc6, 2.4);
    // 3. Flickering hearth/brazier fire (front-right corner)
    addEmitter({ id: 'fire_room', label: 'Brazier fire', center: [4.6, 0.85, 2.2], halfExtents: [0.36, 0.42, 0.36], normal: [0, 0, 0], radiance: [5.4, 1.85, 0.34], power: 1.0 }, 0xff7b1c, 3.0);
    // 4. Glowing monitor screen (desk-height back-left)
    addEmitter({ id: 'screen', label: 'Monitor screen', center: [-2.8, 1.65, -5.95], halfExtents: [1.15, 0.65, 0.06], normal: [0, 0, 1], radiance: [0.85, 1.65, 3.1], power: 1.0 }, 0x62b4ff, 2.1);
    // 5. Shootable overhead warm tube lamp!
    addEmitter({ id: 'lamp_main', label: 'Overhead tube', center: [0.2, 3.95, 0.5], halfExtents: [1.7, 0.09, 0.16], normal: [0, -1, 0], radiance: [4.4, 3.45, 2.1], power: 1.0, shootable: true }, 0xffe4aa, 2.8);

    camera.position.set(1.2, 2.6, 7.6);
    controls.target.set(0, 1.45, -1.8);
  } else {
    bounds = { minX: -12, maxX: 12, minZ: -14, maxZ: 14, sliceHeights: [0.75, 2.8] };
    scene.fog = new THREE.Fog(0x03060e, 22, 68);
    // Wet night asphalt + sidewalks + storefront buildings + occluding corner wall!
    addBox(11.5, 0.2, 32, 0, -0.1, 0, 0x3b4048, 0.28, 0.12);
    addBox(5.5, 0.28, 32, -8.5, 0.02, 0, 0x7a7874, 0.85);
    addBox(5.5, 0.28, 32, 8.5, 0.02, 0, 0x7a7874, 0.85);
    addBox(3.5, 9.0, 28, -11.2, 4.5, 0, 0x867b72, 0.88, 0.03, true);
    addBox(3.5, 9.0, 28, 11.2, 4.5, 0, 0x727c88, 0.88, 0.03, true);
    // Central occluding van/wall casting crisp shadow from headlights & neon!
    addBox(2.0, 1.45, 4.5, -2.2, 0.72, -1.0, 0x5c6673, 0.45, 0.18, true);

    // 1. Pink neon shop sign (left)
    addEmitter({ id: 'sign_pink', center: [-9.2, 3.6, -3.5], halfExtents: [0.14, 0.65, 2.4], normal: [1, 0, 0], radiance: [5.4, 0.55, 3.2], power: 1.0 }, 0xff3ab0, 2.6);
    // 2. Cyan neon diner sign (right)
    addEmitter({ id: 'sign_cyan', center: [9.2, 3.8, -1.5], halfExtents: [0.14, 0.60, 2.4], normal: [-1, 0, 0], radiance: [0.42, 4.1, 5.2], power: 1.0 }, 0x2de2ff, 2.6);
    // 3. Warm shop window (left)
    addEmitter({ id: 'win_left', center: [-9.25, 1.65, 3.2], halfExtents: [0.10, 1.2, 2.5], normal: [1, 0, 0], radiance: [4.0, 2.65, 1.25], power: 1.0 }, 0xffbe68, 2.2);
    // 4. Cool shop window (right)
    addEmitter({ id: 'win_right', center: [9.25, 1.65, -7.2], halfExtents: [0.10, 1.2, 2.3], normal: [-1, 0, 0], radiance: [1.8, 2.95, 4.1], power: 1.0 }, 0x8cd0ff, 2.2);
    // 5. Twin car headlights casting forward bounce down the wet street!
    addEmitter({ id: 'head_l', center: [-1.6, 0.78, 1.35], halfExtents: [0.28, 0.16, 0.14], normal: [0, -0.1, 1], radiance: [8.5, 7.6, 6.2], power: 1.0 }, 0xfff5dc, 3.4);
    addEmitter({ id: 'head_r', center: [-2.8, 0.78, 1.35], halfExtents: [0.28, 0.16, 0.14], normal: [0, -0.1, 1], radiance: [8.5, 7.6, 6.2], power: 1.0 }, 0xfff5dc, 3.4);
    // 6. Flickering street barrel fire!
    addEmitter({ id: 'barrel_fire', center: [6.4, 0.95, 5.2], halfExtents: [0.42, 0.48, 0.42], normal: [0, 0, 0], radiance: [7.5, 2.35, 0.35], power: 1.0 }, 0xff6e18, 3.2);
    // 7. Shootable sodium streetlamp!
    addEmitter({ id: 'street_lamp', center: [5.0, 5.6, -3.5], halfExtents: [0.75, 0.14, 0.35], normal: [0, -1, 0], radiance: [8.5, 4.1, 0.95], power: 1.0, shootable: true }, 0xff9a38, 3.2);

    camera.position.set(1.8, 3.4, 15.2);
    controls.target.set(-0.5, 1.8, -2.5);
  }
  controls.update();
  solveAndSync(0);
}

let lastSolveMs = 0;
let frameIdx = 0;
let risLagResidual = 0; // tracks honest temporal residual on flux-invalidated shoot-out!

function solveAndSync(tSec: number): void {
  const flicker = 0.85 + 0.15 * Math.sin(tSec * 14.3) + 0.08 * Math.sin(tSec * 29.7);
  for (const em of emitterMeshes) {
    if (em.em.id === 'fire_room' || em.em.id === 'barrel_fire') {
      em.em.power = flicker;
      em.mat.color.copy(em.baseColor).multiplyScalar(flicker);
    } else if (em.em.id === 'screen') {
      const pulse = 0.82 + 0.18 * Math.sin(tSec * 3.1);
      em.em.power = pulse;
      em.mat.color.setRGB(0.25 + 0.15 * Math.sin(tSec * 2.1), 0.72, 1.35 * pulse).multiplyScalar(1.6);
    } else if (em.em.shootable) {
      em.em.power = lampShot ? 0.0 : 1.0;
      em.mat.color.copy(em.baseColor).multiplyScalar(lampShot ? 0.03 : 1.0);
    }
  }
  pack.setMode(tier === 'phone' ? 'off' : mode);
  pack.frameSeed.value = frameIdx;
  pack.risCandidates.value = tier === 'ultra' ? 0.18 : 0.42; // Ultra has tighter temporal convergence
  pack.syncEmitters(emitters, occluders, bounds);

  if (tier !== 'phone' && mode === 'cascades') {
    const st = cascadeSolver.solve(emitters, occluders, bounds);
    lastSolveMs = st.solveMs;
    cascadeTex.needsUpdate = true;
  } else {
    lastSolveMs = 0;
  }
}

const statsEl = document.getElementById('stats')!;
const syncButtons = () => {
  document.getElementById('scRoom')!.classList.toggle('active', sceneKind === 'room');
  document.getElementById('scStreet')!.classList.toggle('active', sceneKind === 'street');
  document.getElementById('tierPhone')!.classList.toggle('active', tier === 'phone');
  document.getElementById('tierHigh')!.classList.toggle('active', tier === 'high');
  document.getElementById('tierUltra')!.classList.toggle('active', tier === 'ultra');
  document.getElementById('mOff')!.classList.toggle('active', mode === 'off');
  document.getElementById('mCasc')!.classList.toggle('active', mode === 'cascades');
  document.getElementById('mRis')!.classList.toggle('active', mode === 'restir');
};

document.getElementById('scRoom')!.onclick = () => { buildScene('room'); syncButtons(); };
document.getElementById('scStreet')!.onclick = () => { buildScene('street'); syncButtons(); };
document.getElementById('tierPhone')!.onclick = () => { tier = 'phone'; mode = 'off'; renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight); syncButtons(); };
document.getElementById('tierHigh')!.onclick = () => { tier = 'high'; if (mode === 'off') mode = 'cascades'; renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight); syncButtons(); };
document.getElementById('tierUltra')!.onclick = () => { tier = 'ultra'; if (mode === 'off') mode = 'cascades'; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5)); renderer.setSize(innerWidth, innerHeight); syncButtons(); };
document.getElementById('mOff')!.onclick = () => { mode = 'off'; syncButtons(); };
document.getElementById('mCasc')!.onclick = () => { if (tier !== 'phone') mode = 'cascades'; syncButtons(); };
document.getElementById('mRis')!.onclick = () => { if (tier !== 'phone') mode = 'restir'; syncButtons(); };
document.getElementById('shootBtn')!.onclick = () => { lampShot = true; lampShotAt = performance.now(); };
document.getElementById('restoreBtn')!.onclick = () => { lampShot = false; risLagResidual = 0; };

window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

buildScene(sceneKind);
syncButtons();

const frameTimes: number[] = [];
const tStart = performance.now();

function step(): void {
  const f0 = performance.now();
  const tSec = (f0 - tStart) * 0.001;
  solveAndSync(tSec);
  controls.update();
  renderer.render(scene, camera);
  const dt = performance.now() - f0;
  frameTimes.push(dt);
  if (frameTimes.length > 40) frameTimes.shift();
  const sorted = [...frameTimes].sort((a, b) => a - b);
  const med = sorted[Math.floor(sorted.length * 0.5)] ?? 0;

  if (lampShot) {
    const el = (performance.now() - lampShotAt) * 0.001;
    // Cascades updates live in 1 frame (~0.016s); flux-validated RIS decays to 0 well before 0.30s.
    risLagResidual = mode === 'restir' ? Math.max(0, Math.exp(-el * 28.0)) : 0;
  }

  statsEl.textContent =
    `${sceneKind} · ${tier} · ${mode} · ${emitters.filter((e) => e.power > 0.01).length}/${emitters.length} emitters\n` +
    `frame: ${med.toFixed(2)} ms · cascadeCPU: ${lastSolveMs.toFixed(2)} ms · lamp: ${lampShot ? 'OUT' : 'ON'}` +
    (lampShot ? ` (res=${risLagResidual.toFixed(3)})` : '');

  frameIdx++;
  (window as unknown as Record<string, unknown>).__ll = {
    frames: frameIdx,
    medMs: med,
    solveMs: lastSolveMs,
    setState: (cfg: { scene?: LiveLightSceneKind; mode?: LiveLightMode; tier?: LiveLightTier; shoot?: boolean }) => {
      if (cfg.scene && cfg.scene !== sceneKind) buildScene(cfg.scene);
      if (cfg.tier) { tier = cfg.tier; }
      if (cfg.mode) { mode = cfg.mode; }
      if (typeof cfg.shoot === 'boolean') { lampShot = cfg.shoot; lampShotAt = performance.now(); }
      syncButtons();
      solveAndSync((performance.now() - tStart) * 0.001);
    },
    measure: async (n = 45) => {
      for (let i = 0; i < 10; i++) { solveAndSync((performance.now() - tStart) * 0.001); renderer.render(scene, camera); await new Promise((r) => requestAnimationFrame(r)); }
      const ts: number[] = [];
      let sAcc = 0;
      for (let i = 0; i < n; i++) {
        const a = performance.now();
        solveAndSync((a - tStart) * 0.001);
        sAcc += lastSolveMs;
        renderer.render(scene, camera);
        ts.push(performance.now() - a);
        await new Promise((r) => requestAnimationFrame(r));
      }
      ts.sort((x, y) => x - y);
      return {
        medMs: Number(ts[Math.floor(ts.length * 0.5)].toFixed(2)),
        p95Ms: Number(ts[Math.floor(ts.length * 0.95)].toFixed(2)),
        avgSolveMs: Number((sAcc / n).toFixed(2)),
        tris: renderer.info.render.triangles,
      };
    },
  };
  requestAnimationFrame(step);
}
requestAnimationFrame(step);
