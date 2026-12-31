import { measuring, meter } from '../compare/measure';
/**
 * Feature page: large-scale terrain. A 1.4 km landscape drawn by the CDLOD quadtree (`buildQuadtreeTerrain`: one
 * instanced draw of 16×16-cell patches, geomorphed between levels), shaded by the layered PBR surface
 * (`attachTerrainSurface`: grass, dry alpine earth, sand and triplanar rock blended by the biome map) and fed by the
 * 3-tier virtual texture (`buildTerrainVT`: 96 near pages, a rolling mid clipmap and a whole-valley far page).
 * URL: `?view=shaded|lod|wire|vt`, `?path=valley|ridge|high`, `?fly=0`, `?speed=`, `?vt=0`, `?normals=0`, `?micro=0`,
 * `?tiling=`, `?cull=0`, `?freeze=1`, `?snow=`, `?sun=`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { clamp, Fn, mix, modelViewProjection, normalize, positionLocal, pow, uniform } from 'three/tsl';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { backendFromUrl, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { bindViewportResize } from '../../../src/index';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

const load = startLoading('terrain', [STAGE.renderer, STAGE.assets, STAGE.scene, STAGE.shaders]);
await load.step('renderer');

const tier = tierFromUrlOrDevice();
const info = await gpu.createGpuRenderer({
  forceWebGL: backendFromUrl() === 'webgl',
  onFatal: load.fail,
});
const renderer = info.renderer;
const DPR_CAP = { phone: 1, low: 1.25, medium: 1.5, high: 2, ultra: 2 }[tier];
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, DPR_CAP));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.info.autoReset = false;
document.body.appendChild(renderer.domElement);
renderer.domElement.style.touchAction = 'none';

// ---- the landscape: a winding valley with a lake, ridges either side and a high massif to the north (-z)
const { tileFbm } = gpu;
const WATER_Y = -0.6;
const LAKE = { x: 0, z: 110, r: 52 };
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** The valley floor's centreline. */
const meander = (z: number) => 55 * Math.sin(z / 170) + 18 * Math.sin(z / 61 + 1.3);
function heightAt(x: number, z: number): number {
  const u = x / 1400 + 0.5, v = z / 1400 + 0.5;
  const d = Math.abs(x - meander(z));
  const n = tileFbm(u, v, 4, 5, 7);
  const ridged = 1 - Math.abs(tileFbm(u, v, 3, 4, 19) * 2 - 1);
  let h = (n - 0.45) * 10 + 2;
  // The valley sides, rising to ridges with sharp crests.
  h += smooth(30, 250, d) * (48 + 70 * ridged * ridged);
  // The massif: higher, rockier peaks to the north.
  h += smooth(-120, -520, z) * smooth(20, 160, d) * (40 + 90 * tileFbm(u, v, 6, 4, 31));
  // The lake's basin and its beach.
  const dl = Math.hypot(x - LAKE.x, (z - LAKE.z) * 0.8);
  const basin = 1 - smooth(LAKE.r - 18, LAKE.r + 8, dl);
  h = h * (1 - basin) + -4.2 * basin * smooth(0, LAKE.r - 6, LAKE.r + 2 - dl + 6);
  return h;
}
const world = gpu.createWorldQuery({ heightAt, waterY: WATER_Y, lake: LAKE });

// ---- scene, sky, light
const scene = new THREE.Scene();
const HORIZON = new THREE.Color(0xb8c9d9);
const ZENITH = new THREE.Color(0x4f7fb8);
scene.fog = new THREE.Fog(HORIZON.clone(), 350, 1900);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.5, 3200);
const skyTop = uniform(ZENITH), skyHorizon = uniform(HORIZON);
const skyMat = new THREE.NodeMaterial();
skyMat.side = THREE.BackSide;
skyMat.depthWrite = false;
skyMat.fog = false;
skyMat.vertexNode = Fn(() => {
  const p = (modelViewProjection as THREE.Node<'vec4'>).toVar();
  p.z.assign(p.w); // at the far plane
  return p;
})();
skyMat.colorNode = mix(skyHorizon, skyTop, pow(clamp(normalize(positionLocal).y, 0, 1), 0.55));
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), skyMat);
skyDome.frustumCulled = false;
scene.add(skyDome);
const sun = new THREE.DirectionalLight(0xfff0d8, 3.2);
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xbcd4ff, 0x4a4030, 0.75);
scene.add(hemi);

// ---- the engine's terrain stack
await load.step('assets');
const stopDownloads = load.trackDownloads();
gpu.setGpuAssetBase('../../assets/render-lab/');
const { pbr } = await gpu.buildPbrLibraryAsync(renderer);
stopDownloads();
await load.step('scene');
const surface = gpu.createSurfaceUniforms();
surface.uDecals.value = 0; // the built-in moss decals sit at Render Lab's coordinates
const maps = gpu.buildTerrainMaps(world);
const vt = gpu.buildTerrainVT(world, pbr, maps);
const qt = gpu.buildQuadtreeTerrain(world, maps);
gpu.attachTerrainSurface(qt.material, pbr, surface, { biomeNode: qt.vBiome, geomNormalNode: qt.vWorldNormal, vt });
scene.add(qt.mesh);
// WebP fallback: the textures arrive after the first bake, so bake the pages again once they are in.
void pbr.ready.then(() => vt.invalidateAll());

const lake = new THREE.Mesh(
  new THREE.CircleGeometry(LAKE.r + 24, 64),
  new THREE.MeshStandardNodeMaterial({ color: 0x3f6a84, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.86 }),
);
lake.rotation.x = -Math.PI / 2;
lake.scale.y = 1.25; // the basin is stretched along z (see heightAt)
lake.position.set(LAKE.x, WATER_Y, LAKE.z);
scene.add(lake);

// ---- flight paths (closed Catmull-Rom loops, flown at constant speed)
type PathId = 'valley' | 'ridge' | 'high';
const ground = (x: number, z: number) => Math.max(heightAt(x, z), WATER_Y);
function loopAlong(offsetA: number, offsetB: number, z0: number, z1: number): THREE.CatmullRomCurve3 {
  const pts: THREE.Vector3[] = [];
  const N = 14;
  for (let i = 0; i <= N; i++) { const z = z0 + (z1 - z0) * (i / N); pts.push(new THREE.Vector3(meander(z) + offsetA, 0, z)); }
  for (let i = 0; i <= N; i++) { const z = z1 + (z0 - z1) * (i / N); pts.push(new THREE.Vector3(meander(z) + offsetB, 0, z)); }
  return new THREE.CatmullRomCurve3(pts, true, 'centripetal');
}
const PATHS: Record<PathId, { curve: THREE.CatmullRomCurve3; clearance: number; look: (p: THREE.Vector3, ahead: THREE.Vector3, out: THREE.Vector3) => void }> = {
  // Low along the valley floor, over the lake and up towards the massif, then back down the other bank.
  valley: {
    curve: loopAlong(-22, 22, 230, -260),
    clearance: 7,
    look: (_p, ahead, out) => out.copy(ahead).setY(ahead.y - 3),
  },
  // Along the eastern ridge, looking across the valley.
  ridge: {
    curve: loopAlong(235, 300, 220, -300),
    clearance: 18,
    look: (p, ahead, out) => { out.copy(ahead).lerp(new THREE.Vector3(meander(p.z), 10, p.z), 0.45); },
  },
  // A wide circle high above, looking down at the valley: the LOD rings are easiest to see from here.
  high: {
    curve: new THREE.CatmullRomCurve3(Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      return new THREE.Vector3(Math.cos(a) * 420, 0, -60 + Math.sin(a) * 420);
    }), true, 'centripetal'),
    clearance: 0,
    look: (_p, _ahead, out) => out.set(0, 20, -60),
  },
};
const HIGH_Y = 360;
let pathId: PathId = 'valley';
let pathS = 0; // metres along the path
let speed = 30;
let autoFly = true;
let camY = NaN;
const tmpP = new THREE.Vector3(), tmpA = new THREE.Vector3(), tmpL = new THREE.Vector3();
function placeOnPath(dt: number): void {
  const path = PATHS[pathId];
  const len = path.curve.getLength();
  pathS = (pathS + speed * dt) % len;
  path.curve.getPointAt(pathS / len, tmpP);
  path.curve.getPointAt(((pathS + 70) % len) / len, tmpA);
  let y: number;
  if (pathId === 'high') {
    y = HIGH_Y;
    tmpA.y = HIGH_Y;
  } else {
    // Clear the highest ground under the next 40 m, then ease towards it (so the camera never dips into a hill).
    let gMax = ground(tmpP.x, tmpP.z);
    for (let k = 1; k <= 4; k++) {
      const q = path.curve.getPointAt(((pathS + k * 10) % len) / len, tmpL);
      gMax = Math.max(gMax, ground(q.x, q.z));
    }
    y = gMax + path.clearance;
    tmpA.y = ground(tmpA.x, tmpA.z) + path.clearance;
  }
  camY = Number.isNaN(camY) || dt === 0 ? y : camY + (y - camY) * Math.min(1, dt * 2.2);
  camY = Math.max(camY, ground(tmpP.x, tmpP.z) + 2);
  camera.position.set(tmpP.x, camY, tmpP.z);
  path.look(camera.position, tmpA, tmpL);
  camera.lookAt(tmpL);
  controls.target.copy(tmpL);
}

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxDistance = 1500;
controls.maxPolarAngle = Math.PI * 0.49;
// Dragging while flying takes over the camera (auto-fly switches off).
controls.addEventListener('start', () => { if (autoFly) lab.set('fly', false); });

// ---- state the controls drive
type View = 'shaded' | 'lod' | 'wire' | 'vt';
let view: View = 'shaded';
let vtOn = true;
let culling = true;
let frozen = false;
let sunDeg = 24;
/** The LOD colours are an emissive tint over the lit surface: dim the lights in those views so the colours read. */
const applyLights = () => {
  const dim = view === 'lod' || view === 'wire' ? 0.12 : 1;
  sun.intensity = (1.2 + 2.2 * Math.min(1, sunDeg / 30)) * dim;
  hemi.intensity = 0.75 * dim;
};

const setSun = (deg: number) => {
  const el = THREE.MathUtils.degToRad(deg), az = THREE.MathUtils.degToRad(215);
  const dir = new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
  sun.position.copy(dir).multiplyScalar(500);
  surface.uSunDir.value.copy(dir);
  sunDeg = deg;
  applyLights();
  sun.color.setHSL(0.09, 0.55, 0.62 + 0.3 * Math.min(1, deg / 40));
};
const goPath = (id: PathId) => {
  pathId = id;
  pathS = 0;
  camY = NaN;
  lab.set('path', id);
  if (!autoFly) placeOnPath(0);
};

const lab = createLab('terrain', [
  {
    kind: 'buttons', label: 'Fly',
    buttons: [
      { id: 'p-valley', label: 'Valley', hotkey: 'Digit1', onClick: () => goPath('valley') },
      { id: 'p-ridge', label: 'Ridge', hotkey: 'Digit2', onClick: () => goPath('ridge') },
      { id: 'p-high', label: 'High altitude', hotkey: 'Digit3', onClick: () => goPath('high') },
    ],
  },
  {
    kind: 'select', id: 'path', label: 'Flight path', value: 'valley',
    options: [{ value: 'valley', label: 'Valley floor' }, { value: 'ridge', label: 'Along the ridge' }, { value: 'high', label: 'High altitude' }],
    onChange: (v) => {
      if (v !== pathId) { pathId = v as PathId; pathS = 0; camY = NaN; }
      lab.setActiveButton(`p-${v}`);
      if (!autoFly) placeOnPath(0);
    },
  },
  {
    kind: 'toggle', id: 'fly', label: 'Auto-fly (off: drag to orbit)', value: true, hotkey: 'Space',
    onChange: (v) => { autoFly = v; camY = NaN; },
  },
  { kind: 'slider', id: 'speed', label: 'Flight speed', min: 5, max: 120, step: 5, value: 30, unit: ' m/s', onInput: (v) => { speed = v; } },
  { kind: 'section', label: 'View' },
  {
    kind: 'select', id: 'view', label: 'Show', value: 'shaded',
    options: [
      { value: 'shaded', label: 'Shaded' },
      { value: 'lod', label: 'LOD levels (colour per quadtree depth)' },
      { value: 'wire', label: 'Wireframe + LOD levels' },
      { value: 'vt', label: 'Virtual-texture pages' },
    ],
    onChange: (v) => { view = v as View; qt.material.wireframe = view === 'wire'; applyLights(); },
  },
  { kind: 'section', label: 'Level of detail' },
  { kind: 'toggle', id: 'cull', label: 'Frustum-cull patches', value: true, onChange: (v) => { culling = v; } },
  { kind: 'toggle', id: 'freeze', label: 'Freeze LOD selection (fly away to see it)', value: false, hotkey: 'KeyF', onChange: (v) => { frozen = v; } },
  { kind: 'section', label: 'Surface' },
  { kind: 'toggle', id: 'vt', label: 'Virtual texture (off: blend every layer per pixel)', value: true, hotkey: 'KeyV', onChange: (v) => { vtOn = v; } },
  { kind: 'toggle', id: 'normals', label: 'Detail normal maps', value: true, onChange: (v) => { surface.uNormalStrength.value = v ? 1 : 0; } },
  { kind: 'toggle', id: 'micro', label: 'Micro-AO and micro-shadowing', value: true, onChange: (v) => { surface.uDetailNormals.value = v ? 1 : 0; } },
  {
    kind: 'select', id: 'tiling', label: 'Tiling break-up', value: tier === 'phone' ? 'hide' : 'hex',
    options: [{ value: 'hex', label: 'Hex-tiling (3 taps)' }, { value: 'hide', label: 'Tile hiding (1 tap)' }, { value: 'off', label: 'Off' }],
    onChange: (v) => { surface.uTilingMode.value = v === 'hex' ? 2 : v === 'hide' ? 1 : 0; vt.invalidateAll(); },
  },
  { kind: 'slider', id: 'snow', label: 'Snow cover', min: 0, max: 1, step: 0.05, value: 0, onInput: (v) => { surface.uSnow.value = v; } },
  { kind: 'slider', id: 'sun', label: 'Sun elevation', min: 4, max: 70, step: 1, value: 24, unit: '°', onInput: setSun },
], { tier });
lab.setBackend(info.backendName);

// Prewarm: the shaded and the wireframe pipelines, with patches selected from the starting view.
placeOnPath(0);
camera.updateMatrixWorld();
qt.update(camera, { enabled: true, culling: true, lodDebug: false });
vt.update(renderer, camera, true, false);
await load.step('shaders');
await renderer.compileAsync(scene, camera);
qt.material.wireframe = true;
await renderer.compileAsync(scene, camera);
qt.material.wireframe = false;
lab.apply();

// Canvas sized by CSS; the drawing buffer follows window, visualViewport and orientation changes (iOS Safari can
// report the final size only through those, and showed a blank page until the first tap resized it).
bindViewportResize(renderer.domElement, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});

let frames = 0;
let last = measuring ? 0 : performance.now();
let fpsEma = 60;
let bakedTotal = 0;
const TRIS_PER_PATCH = 16 * 16 * 2 + 4 * 16 * 2; // the tile grid plus its four skirts (terrainLod.ts buildTileGeometry)
function frame(now: number): void {
  if (!measuring) requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  fpsEma += (1 / dt - fpsEma) * 0.05;
  last = now;
  frames++;
  if (autoFly) placeOnPath(dt);
  else {
    controls.update();
    camera.position.y = Math.max(camera.position.y, ground(camera.position.x, camera.position.z) + 1.5);
  }
  camera.updateMatrixWorld();
  const lodDebug = view === 'lod' || view === 'wire';
  if (!frozen) qt.update(camera, { enabled: true, culling, lodDebug });
  else qt.uLodDebug.value = lodDebug ? 1 : 0;
  vt.update(renderer, camera, vtOn || view === 'vt', view === 'vt');
  bakedTotal += vt.bakedThisFrame;
  renderer.info.reset();
  renderer.render(scene, camera);
  if (frames % 15 === 0) {
    const vtText = vtOn || view === 'vt' ? `VT ${vt.residentCount}/96 pages` : 'VT off';
    lab.setStats(`${fpsEma.toFixed(0)} fps · ${qt.leafCount} patches · ${((qt.leafCount * TRIS_PER_PATCH) / 1000).toFixed(0)}k terrain tris · ${renderer.info.render.drawCalls} draws · ${vtText}`);
  }
}
if (measuring) meter({ renderer })!(frame);
else requestAnimationFrame(frame);
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({
    backend: info.backendName, tier, frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles,
    patches: qt.leafCount, terrainTriangles: qt.leafCount * TRIS_PER_PATCH, vtResident: vt.residentCount, vtBakedTotal: bakedTotal,
    pbrFormat: pbr.formatLabel, camera: camera.position.toArray().map((v) => Math.round(v)),
  }),
  lab,
};
