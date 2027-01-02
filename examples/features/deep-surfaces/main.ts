/**
 * Job 155 demo: Surfaces with real depth (`examples/features/deep-surfaces/`).
 *
 * Low golden-hour street corner demonstrating ALL 6 deep procedural surfaces at ZERO extra triangles:
 *   - Hero Wall (12 tris): `brick` (swappable to all 6!), broken silhouette edge & low-sun self-shadowing
 *   - Street (2 tris): domed granite `cobbles` + crushed `gravel` verge
 *   - Oak Tree Trunk (64 tris): furrowed `bark` + leafy crown
 *   - Slanted Awning / Roof (`roof_tiles`) + carved plinth (`carved_stone`)
 * Compares `Flat (Before)` vs `Phone (Shade only)` vs `High (10-step POM + Self-Shadow + Silhouette Clip)`.
 */
import * as THREE from 'three/webgpu';
import { float, Fn, mix, positionWorld, pow, vec3, vec4 } from 'three/tsl';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { measuring, meter } from '../compare/measure';
import {
  createDeepSurfaceTextures,
  createDeepSurfaceUniforms,
  makeDeepSurfaceMaterial,
  type DeepSurfaceKind,
  type DeepSurfaceMode,
  type DeepSurfacePack,
} from '../../../src/experimental/deepSurfaces';
import { buildVehicle } from '../../../src/experimental/vehicles';
import { buildHyperTextureLibrary } from '../../../src/webgpu/foliage/hyperTextures';
import { buildHyperSpeciesGeometry, createHyperTreeMaterial } from '../../../src/webgpu/foliage/hyperTrees';
import { watchGraphics } from '../graphicsStopped';
import { hasWebGL2FloatRenderTarget, NO_FLOAT_RT_MESSAGE } from '../../../src/webgpu/core/renderer';
import { showRendererLost } from '../../../src/core/rendererRecovery';

const params = new URLSearchParams(location.search);
let currentMode: DeepSurfaceMode =
  params.get('mode') === 'flat' ? 'flat' : params.get('mode') === 'shade' ? 'shade' : 'pom';
const isPhone = params.get('tier') === 'phone';
if (isPhone && !params.get('mode')) currentMode = 'shade';
let currentWall: DeepSurfaceKind = 'brick';
let sunElevDeg = 16;
let depthScale = 0.085;

const renderer = new THREE.WebGPURenderer({ antialias: !isPhone, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isPhone ? 1.5 : 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.appendChild(renderer.domElement);
await renderer.init();
watchGraphics(renderer);
if (!hasWebGL2FloatRenderTarget(renderer)) {
  showRendererLost(document, {
    title: 'Graphics not supported',
    text: NO_FLOAT_RT_MESSAGE,
    why: 'Missing EXT_color_buffer_float / EXT_color_buffer_half_float',
    actions: [],
  });
  throw new Error(NO_FLOAT_RT_MESSAGE);
}

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcfa078);
scene.fog = new THREE.FogExp2(0xd6a982, 0.022);

const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.15, 180);
camera.position.set(1.6, 1.95, 7.2);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.target.set(0.2, 1.15, -0.5);
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 1.8;
controls.maxDistance = 24;
controls.update();

// Golden low-sunset sky dome
const skyMat = new THREE.MeshBasicNodeMaterial();
skyMat.side = THREE.BackSide;
skyMat.depthWrite = false;
skyMat.lights = false;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(skyMat as any).colorNode = Fn(() => {
  const h = positionWorld.y.div(55.0).clamp(0.0, 1.0);
  const hor = vec3(0.96, 0.64, 0.36);
  const zen = vec3(0.20, 0.36, 0.68);
  return vec4(mix(hor, zen, pow(h, float(0.55))), 1.0);
})();
scene.add(new THREE.Mesh(new THREE.SphereGeometry(95, 24, 14), skyMat));

// Build all 6 procedural height/albedo/normal packs once (`256×256` crisp tileable!)
const KINDS: DeepSurfaceKind[] = ['brick', 'cobbles', 'bark', 'roof_tiles', 'gravel', 'carved_stone'];
const packs: Record<DeepSurfaceKind, DeepSurfacePack> = {} as Record<DeepSurfaceKind, DeepSurfacePack>;
for (const k of KINDS) packs[k] = createDeepSurfaceTextures(k, isPhone ? 128 : 256);

const u = createDeepSurfaceUniforms(currentMode, depthScale);
function updateSun(): void {
  const el = (sunElevDeg * Math.PI) / 180;
  const az = 0.68; // dramatic grazing side-light across wall, cobbles & bark!
  u.uSunDir.value.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
}
updateSun();

// ── 1. Hero Wall (12 triangles!) — Silhouette edge clipping enabled! ──
const wallMaterials: Record<DeepSurfaceKind, THREE.MeshBasicNodeMaterial> = {} as Record<DeepSurfaceKind, THREE.MeshBasicNodeMaterial>;
for (const k of KINDS) {
  wallMaterials[k] = makeDeepSurfaceMaterial(packs[k], u, {
    repeat: k === 'bark' ? [2.2, 1.4] : [2.8, 1.7],
    clipSilhouette: true,
    ambient: [0.22, 0.24, 0.32],
  });
}
const wallGeo = new THREE.BoxGeometry(4.4, 2.75, 0.38);
const wall = new THREE.Mesh(wallGeo, wallMaterials[currentWall]);
wall.position.set(-1.35, 1.375, -1.2);
wall.rotation.y = 0.36;
scene.add(wall);

// Slanted terracotta roof-tile coping cap right on top of the brick wall (local YXZ order seats flush!)
const roofTileMat = makeDeepSurfaceMaterial(packs.roof_tiles, u, { repeat: [3.2, 1.1], ambient: [0.24, 0.25, 0.34] });
const coping = new THREE.Mesh(new THREE.BoxGeometry(4.65, 0.16, 0.92), roofTileMat);
coping.position.set(-1.35, 2.74, -1.16);
coping.rotation.order = 'YXZ';
coping.rotation.y = 0.36;
coping.rotation.x = 0.22;
scene.add(coping);

// Carved stone bollard/plinth right beside the wall corner!
const carvedMat = makeDeepSurfaceMaterial(packs.carved_stone, u, { repeat: [1.0, 1.0], ambient: [0.24, 0.26, 0.34] });
const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.25, 0.92), carvedMat);
plinth.position.set(-3.75, 0.625, -0.2);
plinth.rotation.y = 0.25;
scene.add(plinth);

// ── 2. Cobblestone Street (2 triangles!) + Crushed Gravel Verge (2 triangles!) ──
const cobbleMat = makeDeepSurfaceMaterial(packs.cobbles, u, { repeat: [7.5, 7.5], depthScale: 0.048, ambient: [0.22, 0.25, 0.34] });
const street = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), cobbleMat);
street.rotation.x = -Math.PI / 2;
scene.add(street);

const gravelMat = makeDeepSurfaceMaterial(packs.gravel, u, { repeat: [4.2, 4.2], depthScale: 0.042, ambient: [0.24, 0.26, 0.32] });
const verge = new THREE.Mesh(new THREE.PlaneGeometry(18, 4.2), gravelMat);
verge.rotation.x = -Math.PI / 2;
verge.position.set(0, 0.008, -3.5);
scene.add(verge);

// ── 3. Oak Tree Trunk (single cylinder!) with Deep Furrowed Bark + Foliage Crown ──
const barkMat = makeDeepSurfaceMaterial(packs.bark, u, { repeat: [2.2, 3.0], ambient: [0.22, 0.23, 0.28] });
const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.48, 5.2, 16, 1), barkMat);
trunk.position.set(2.35, 2.6, -0.85);
scene.add(trunk);

const hyperLib = buildHyperTextureLibrary(isPhone ? 128 : 256, isPhone ? 128 : 256);
const oakSpec = buildHyperSpeciesGeometry('oak', 0);
const oakTreeMat = createHyperTreeMaterial('oak', hyperLib, { sunDir: u.uSunDir.value, sunColor: 0xffd7a0, sssStrength: 1.05, aoFloor: 0.56 });
// Place full engine oak cleanly behind the wall corner (no floating trunk flare on the hero bark cylinder!)
const bgOak = new THREE.Mesh(oakSpec.lod[isPhone ? 2 : 1], oakTreeMat.material);
bgOak.position.set(-5.8, 0.0, -5.2);
bgOak.scale.setScalar(0.95);
scene.add(bgOak);
const sunLeaf = new THREE.DirectionalLight(0xffcb88, 2.2);
sunLeaf.position.set(12, 6, 10);
scene.add(sunLeaf);
scene.add(new THREE.HemisphereLight(0xaad0f5, 0x3b4828, 0.95));
// Street-corner surroundings: stone curb, warm corner lamp post, and finished parked coupe (clearcoat paint + tinted glass + lamps!)
const curbMat = new THREE.MeshStandardMaterial({ color: 0x8e8a80, roughness: 0.9 });
const curb = new THREE.Mesh(new THREE.BoxGeometry(18, 0.14, 0.36), curbMat);
curb.position.set(0, 0.07, -1.52); scene.add(curb);
const poleMat = new THREE.MeshStandardMaterial({ color: 0x343a44, roughness: 0.45, metalness: 0.7 });
const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 4.1, 8), poleMat);
lampPole.position.set(-4.6, 2.05, -1.52); scene.add(lampPole);
const lampHead = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, 0.24), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.8, 1.2) }));
lampHead.position.set(-4.42, 4.08, -1.35); scene.add(lampHead);
const parked = buildVehicle('coupe', { paintHex: 0x244f7d, seed: 155 }, { look: 'realistic', lod: isPhone ? 'far' : 'near' });
const mkCarGeo = (a: { positions: Float32Array; normals: Float32Array; colors: Float32Array; indices: Uint32Array }) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(a.normals, 3));
  g.setAttribute('color', new THREE.BufferAttribute(a.colors, 3));
  g.setIndex(new THREE.BufferAttribute(a.indices, 1));
  return g;
};
const parkedGrp = new THREE.Group();
parkedGrp.position.set(5.4, 0.02, -4.4);
parkedGrp.rotation.y = -Math.PI * 0.46;
parkedGrp.add(new THREE.Mesh(mkCarGeo(parked.body), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.2, metalness: 0.65, clearcoat: 0.9, clearcoatRoughness: 0.08 })));
if (parked.glass.triangleCount > 0) {
  parkedGrp.add(new THREE.Mesh(mkCarGeo(parked.glass), new THREE.MeshPhysicalMaterial({ color: 0x0c1b2c, roughness: 0.06, metalness: 0.55, clearcoat: 1.0, transparent: true, opacity: 0.86, depthWrite: false, side: THREE.DoubleSide })));
}
const headGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.2, 1.7) });
const tailGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.16, 0.10) });
const bulbG = new THREE.BoxGeometry(0.18, 0.06, 0.05);
for (const h of parked.lamps.headLamps) { const m = new THREE.Mesh(bulbG, headGlow); m.position.set(h[0] * 0.94, h[1], h[2] - 0.05); parkedGrp.add(m); }
for (const t of parked.lamps.tailLamps) { const m = new THREE.Mesh(bulbG, tailGlow); m.position.set(t[0] * 0.94, t[1], t[2] + 0.05); parkedGrp.add(m); }
const carPad = new THREE.Mesh(new THREE.PlaneGeometry(2.35, 4.9), new THREE.MeshBasicMaterial({ color: 0x06080d, transparent: true, opacity: 0.52, depthWrite: false }));
carPad.rotation.x = -Math.PI / 2; carPad.position.y = 0.025; parkedGrp.add(carPad);
scene.add(parkedGrp);
// Soft atmospheric sky backdrop behind the gravel verge
const bgWallC = document.createElement('canvas'); bgWallC.width = 256; bgWallC.height = 256;
const bwg = bgWallC.getContext('2d')!;
bwg.fillStyle = '#8b7e6d'; bwg.fillRect(0, 0, 256, 256);
bwg.fillStyle = '#6f6254'; for (let y = 0; y < 256; y += 32) bwg.fillRect(0, y, 256, 3);
bwg.fillStyle = '#f5d491'; for (let x = 24; x < 230; x += 68) { bwg.fillRect(x, 60, 42, 62); bwg.fillRect(x, 152, 42, 62); }
const bgHouseTex = new THREE.CanvasTexture(bgWallC); bgHouseTex.colorSpace = THREE.SRGBColorSpace;
const bgHouse = new THREE.Mesh(new THREE.BoxGeometry(10.5, 6.2, 4.0), new THREE.MeshStandardMaterial({ map: bgHouseTex, roughness: 0.88 }));
bgHouse.position.set(-2.5, 3.1, -8.2); scene.add(bgHouse);

// ── Controls & Verification Hooks ──
const sunSlider = document.getElementById('sunSlider') as HTMLInputElement;
const sunLbl = document.getElementById('sunLbl') as HTMLSpanElement;
const depSlider = document.getElementById('depSlider') as HTMLInputElement;
const depLbl = document.getElementById('depLbl') as HTMLSpanElement;
const statsEl = document.getElementById('stats') as HTMLDivElement;

const trisWall = (wallGeo.index?.count ?? 0) / 3;
const trisStreet = (street.geometry.index?.count ?? 0) / 3;
const trisTrunk = (trunk.geometry.index?.count ?? 0) / 3;

function syncUI(): void {
  document.querySelectorAll('[data-mode]').forEach((el) => el.classList.toggle('on', (el as HTMLElement).dataset.mode === currentMode));
  document.querySelectorAll('[data-wall]').forEach((el) => el.classList.toggle('on', (el as HTMLElement).dataset.wall === currentWall));
  sunSlider.value = String(sunElevDeg); sunLbl.textContent = `${sunElevDeg}°`;
  depSlider.value = String(depthScale); depLbl.textContent = depthScale.toFixed(3);
  const modeDesc = currentMode === 'flat' ? 'Flat (0 relief)' : currentMode === 'shade' ? 'Phone (normal + AO)' : 'High (10-step POM + SH)';
  statsEl.textContent =
    `mode  : ${modeDesc}\n` +
    `tris  : wall ${trisWall} · street ${trisStreet} · trunk ${trisTrunk}\n` +
    `added : 0 extra triangles`;
}
document.querySelectorAll('[data-mode]').forEach((el) => {
  (el as HTMLButtonElement).onclick = () => { currentMode = (el as HTMLElement).dataset.mode as DeepSurfaceMode; u.setMode(currentMode); syncUI(); };
});
document.querySelectorAll('[data-wall]').forEach((el) => {
  (el as HTMLButtonElement).onclick = () => {
    currentWall = (el as HTMLElement).dataset.wall as DeepSurfaceKind;
    wall.material = wallMaterials[currentWall];
    syncUI();
  };
});
sunSlider.oninput = () => { sunElevDeg = Number(sunSlider.value); updateSun(); syncUI(); };
depSlider.oninput = () => { depthScale = Number(depSlider.value); u.uDepthScale.value = depthScale; syncUI(); };

const CAMS: Record<string, { p: [number, number, number]; t: [number, number, number] }> = {
  overview: { p: [1.6, 1.95, 7.2], t: [0.2, 1.15, -0.5] },
  wall: { p: [-3.4, 1.75, 1.9], t: [-1.1, 1.45, -1.2] },
  street: { p: [0.4, 0.85, 4.4], t: [-0.2, 0.15, -0.6] },
};
function setCam(id: string): void {
  const c = CAMS[id] ?? CAMS.overview;
  camera.position.set(...c.p);
  controls.target.set(...c.t);
  controls.update();
  document.querySelectorAll('[data-cam]').forEach((el) => el.classList.toggle('on', (el as HTMLElement).dataset.cam === id));
}
document.querySelectorAll('[data-cam]').forEach((el) => {
  (el as HTMLButtonElement).onclick = () => setCam((el as HTMLElement).dataset.cam || 'overview');
});
syncUI();

let frames = 0;
function tick(): void {
  controls.update();
  renderer.render(scene, camera);
  frames++;
  (window as unknown as Record<string, unknown>).__dsFrames = frames;
  if (!measuring) requestAnimationFrame(tick);
}

window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
});

const win = window as unknown as Record<string, unknown>;
win.__dsSet = (opts: Partial<{ mode: DeepSurfaceMode; wall: DeepSurfaceKind; sunElev: number; depth: number; cam: string }>) => {
  if (opts.mode) { currentMode = opts.mode; u.setMode(currentMode); }
  if (opts.wall) { currentWall = opts.wall; wall.material = wallMaterials[currentWall]; }
  if (opts.sunElev !== undefined) { sunElevDeg = opts.sunElev; updateSun(); }
  if (opts.depth !== undefined) { depthScale = opts.depth; u.uDepthScale.value = depthScale; }
  if (opts.cam) setCam(opts.cam);
  syncUI();
};
win.__dsBench = async (runs = 30) => {
  // Honest un-vsynced GPU timing (`queue.onSubmittedWorkDone()`, bracketed flat/shade/pom/flat2!)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dev = (renderer as { backend?: { device?: { queue: { onSubmittedWorkDone(): Promise<unknown> } } } }).backend?.device;
  const runMode = async (m: DeepSurfaceMode) => {
    u.setMode(m);
    for (let w = 0; w < 6; w++) renderer.render(scene, camera);
    if (dev) await dev.queue.onSubmittedWorkDone();
    const t0 = performance.now();
    for (let i = 0; i < runs; i++) {
      renderer.render(scene, camera);
      if (dev) await dev.queue.onSubmittedWorkDone();
    }
    return Number(((performance.now() - t0) / runs).toFixed(3));
  };
  await runMode('pom');
  const flat1 = await runMode('flat');
  const shade = await runMode('shade');
  const pom = await runMode('pom');
  const flat2 = await runMode('flat');
  u.setMode(currentMode);
  const flatAvg = Number(((flat1 + flat2) * 0.5).toFixed(3));
  return {
    flatMs: flatAvg,
    shadeMs: shade,
    pomMs: pom,
    deltaShadeMs: Number((shade - flatAvg).toFixed(3)),
    deltaPomMs: Number((pom - flatAvg).toFixed(3)),
  };
};
win.__dsReady = true;
if (measuring) meter({ renderer })!(tick);
else requestAnimationFrame(tick);
