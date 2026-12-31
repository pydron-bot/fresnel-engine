import { measuring, meter } from '../compare/measure';
/**
 * Feature page: grass, trees and wind. Render Lab's foliage stack on a small valley: `buildGrass` (instanced meadow
 * blades in 24 m chunks), `buildForest` (two species, LOD0 → LOD1 → octahedral impostors) and `buildWind` (the shared
 * wind field both read). The "light" set swaps in `FoliageSystem` + `WindField`, the 3-draw version games use.
 * URL: `?set=full|light`, `?wind=`, `?dir=`, `?season=`, `?grass=`, `?lod=`, `?lodcol=1`, `?imp=0`, `?cam=fly|high|still`,
 * `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { Fn, positionWorld, texture, uniform, vec2, vec3, vertexColor } from 'three/tsl';
import { backendFromUrl, gpu, tierFromUrlOrDevice, FoliageSystem, WindField } from '../../../src/index';
import { bindViewportResize } from '../../../src/index';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

const load = startLoading('foliage-wind', [STAGE.renderer, STAGE.assets, STAGE.scene, STAGE.shaders]);
await load.step('renderer');

/** TSL node graphs mix many node types; typed loosely like the engine's own foliage modules. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const params = new URLSearchParams(location.search);
const tier = tierFromUrlOrDevice();
const phone = tier === 'phone';
const SET: 'full' | 'light' = params.get('set') === 'light' ? 'light' : 'full';

const info = await gpu.createGpuRenderer({
  forceWebGL: backendFromUrl() === 'webgl',
  onFatal: load.fail,
});
const renderer = info.renderer;
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, phone ? 1.5 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);

// ---- the valley: a flat meadow (height between -0.35 and 0.2 m: grass grows, trees don't) inside wooded hills.
// buildForest skips ground below 0.2 m and buildGrass covers a 64 m radius, so the tree line sits at ~62 m.
function heightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const roll = Math.sin(x * 0.11) * Math.cos(z * 0.09) * 0.12 - 0.1;
  const hills = THREE.MathUtils.smoothstep(r, 56, 170) * 26 + Math.sin(x * 0.035 + 1.3) * Math.cos(z * 0.03) * 4 * THREE.MathUtils.smoothstep(r, 60, 120);
  return roll + hills;
}
const WORLD = gpu.createWorldQuery({ heightAt, waterY: -1 });

const scene = new THREE.Scene();
const SKY = new THREE.Color(0x9cc4e8);
scene.background = SKY;
scene.fog = new THREE.Fog(SKY, 90, 420);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 700);
camera.position.set(0, 1.6, 30);
// Impostors sit on the NO_DEPTH layer (kept out of the pipeline's depth pre-pass): the view camera must see it.
camera.layers.enable(gpu.NO_DEPTH);
const sunDir = new THREE.Vector3(-0.45, 0.62, -0.64).normalize(); // low afternoon sun behind the tree line: backlit blades
const sunColor = new THREE.Color(1, 0.9, 0.76);
const sun = new THREE.DirectionalLight(sunColor, 2.4);
sun.position.copy(sunDir).multiplyScalar(100);
const hemi = new THREE.HemisphereLight(0xbfd9ff, 0x4a5a30, 1.5);
scene.add(sun, hemi);

// The engine's foliage textures (bark, needles, leaf cards, grass blades) live with Render Lab's assets.
await load.step('assets');
const stopDownloads = load.trackDownloads();
gpu.setGpuAssetBase('../../assets/render-lab/');
const { pbr } = await gpu.buildPbrLibraryAsync(renderer);
stopDownloads();
await load.step('scene');

// Ground: tiled grass albedo × a meadow/forest-floor vertex tint × a season tint.
const groundGeo = new THREE.PlaneGeometry(640, 640, 160, 160);
groundGeo.rotateX(-Math.PI / 2);
{
  const pos = groundGeo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const meadow = new THREE.Color(0x7a9a48), floor = new THREE.Color(0x4a5236), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, heightAt(x, z));
    c.copy(meadow).lerp(floor, THREE.MathUtils.smoothstep(Math.hypot(x, z), 52, 78));
    c.toArray(cols, i * 3);
  }
  groundGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  groundGeo.computeVertexNormals();
}
const uGroundSeason = uniform(new THREE.Color(1, 1, 1));
const groundMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
const grassAlb = pbr.grass.albedo;
grassAlb.wrapS = grassAlb.wrapT = THREE.RepeatWrapping;
groundMat.colorNode = Fn(() => texture(grassAlb, positionWorld.xz.mul(0.22)).rgb.mul(vertexColor().rgb).mul(1.6).mul(uGroundSeason))();
const ground = new THREE.Mesh(groundGeo, groundMat);
scene.add(ground);

// ---- wind. The engine's `buildWind()` field blows along a fixed heading (31°); this page-local adapter rotates the
// whole field (sample point, result and motors) so the heading can be changed. `FoliageSystem`'s WindField has its own.
const DEFAULT_HEADING = 31.5; // = 0.55 rad, the prevailing direction in src/webgpu/foliage/wind.ts
const uRot = uniform(new THREE.Vector2(1, 0)); // (cos, sin) of (heading - default)
let rotC = 1, rotS = 0;
function rotatedWind(base: gpu.WindField): gpu.WindField {
  const proxyCam = new THREE.PerspectiveCamera();
  return {
    windAt: (p: N): N => Fn(() => {
      const c = (uRot as N).x, s = (uRot as N).y;
      const q = vec2(p.x.mul(c).add(p.y.mul(s)), p.y.mul(c).sub(p.x.mul(s))); // rotate the sample point back
      const w = base.windAt(q).toVar();
      return vec3(w.x.mul(c).sub(w.y.mul(s)), w.x.mul(s).add(w.y.mul(c)), w.z); // and the wind vector forward
    })(),
    uTime: base.uTime,
    uStrength: base.uStrength,
    triggerGust: (x, z) => base.triggerGust(x * rotC + z * rotS, z * rotC - x * rotS),
    update: (dt, time, strength, cam, boat) => {
      const p = cam.position;
      proxyCam.position.set(p.x * rotC + p.z * rotS, p.y, p.z * rotC - p.x * rotS);
      base.update(dt, time, strength, proxyCam, boat);
    },
    dispose: () => base.dispose(),
  };
}

// ---- the foliage set
const NO_BOAT = new THREE.Vector4(0, 0, 0, 0);
let gpuWind: gpu.WindField | null = null;
let grass: gpu.Grass | null = null;
let forest: gpu.Forest | null = null;
let lightWind: WindField | null = null;
let light: FoliageSystem | null = null;
let lightGrassMax = 0;
if (SET === 'full') {
  gpuWind = rotatedWind(gpu.buildWind());
  grass = gpu.buildGrass(WORLD, gpuWind, pbr);
  forest = gpu.buildForest(WORLD, renderer, gpuWind, pbr);
  scene.add(grass.group, forest.group);
} else {
  lightWind = new WindField();
  light = new FoliageSystem(scene, lightWind, { heightAt, waterLevel: -1, treeCount: phone ? 260 : 520, grassCount: phone ? 6000 : 16000, spreadRadius: 160 });
  lightGrassMax = light.grassMesh.count;
}

// ---- state the controls drive
let windStrength = 1;
let windAnim = true;
let season: gpu.Season = 'Summer';
let density = phone ? 0.3 : 0.8;
let grassLod = true;
let lodFactor = phone ? 0.65 : 1;
let impostors = true;
let lodColours = false;
let camMode = 'fly';
const GROUND_SEASON: Record<gpu.Season, number> = { Summer: 0xffffff, Spring: 0xd8f0b8, Autumn: 0xe0c088, Winter: 0xd6dde2 };

function gust(): void {
  // A radial gust wave starting ~14 m ahead of the camera.
  const f = new THREE.Vector3();
  camera.getWorldDirection(f);
  f.y = 0;
  f.normalize();
  const x = camera.position.x + f.x * 14, z = camera.position.z + f.z * 14;
  gpuWind?.triggerGust(x, z);
  lightWind?.triggerGust(x, z, 3.0);
}

const lab = createLab('foliage-wind', [
  {
    kind: 'buttons', label: 'Presets',
    buttons: [
      { id: 'breeze', label: 'Summer breeze', onClick: () => { lab.set('wind', 1); lab.set('season', 'Summer'); lab.setActiveButton('breeze'); } },
      { id: 'gale', label: 'Autumn gale', onClick: () => { lab.set('wind', 2.4); lab.set('season', 'Autumn'); gust(); lab.setActiveButton('gale'); } },
      { id: 'still', label: 'Still winter', onClick: () => { lab.set('wind', 0.25); lab.set('season', 'Winter'); lab.setActiveButton('still'); } },
    ],
  },
  { kind: 'section', label: 'Wind' },
  { kind: 'slider', id: 'wind', label: 'Strength', min: 0, max: 3, step: 0.05, value: 1, unit: '×', onInput: (v) => { windStrength = v; } },
  {
    kind: 'slider', id: 'dir', label: 'Heading (blowing toward)', min: 0, max: 359, step: 1, value: Math.round(DEFAULT_HEADING), unit: '°',
    onInput: (v) => {
      const d = THREE.MathUtils.degToRad(v - DEFAULT_HEADING);
      rotC = Math.cos(d); rotS = Math.sin(d);
      uRot.value.set(rotC, rotS);
      if (lightWind) lightWind.direction.set(Math.cos(THREE.MathUtils.degToRad(v)), Math.sin(THREE.MathUtils.degToRad(v)));
    },
  },
  { kind: 'buttons', buttons: [{ id: 'gust', label: 'Gust', hotkey: 'KeyG', onClick: gust }] },
  { kind: 'toggle', id: 'anim', label: 'Wind animation', value: true, onChange: (v) => { windAnim = v; } },
  { kind: 'section', label: 'Foliage' },
  {
    kind: 'select', id: 'set', label: 'Foliage set', value: 'full', reload: true,
    options: [
      { value: 'full', label: 'Full: grass + forest + impostors' },
      { value: 'light', label: 'Light: FoliageSystem (3 draws)' },
    ],
  },
  {
    kind: 'select', id: 'season', label: 'Season', value: 'Summer',
    options: (['Summer', 'Autumn', 'Winter', 'Spring'] as const).map((s) => ({ value: s, label: s })),
    onChange: (v) => { season = v as gpu.Season; uGroundSeason.value.setHex(GROUND_SEASON[season]); },
  },
  {
    kind: 'slider', id: 'grass', label: 'Grass density', min: 0, max: 1, step: 0.05, value: density, unit: '×',
    onInput: (v) => { density = v; if (light) light.grassMesh.count = Math.floor(lightGrassMax * v); },
  },
  { kind: 'toggle', id: 'glod', label: 'Grass distance LOD (full set)', value: true, onChange: (v) => { grassLod = v; } },
  { kind: 'section', label: 'Tree LOD & impostors (full set)' },
  { kind: 'toggle', id: 'lodcol', label: 'Tint LODs (green full · yellow low · red impostor)', value: false, hotkey: 'KeyL', onChange: (v) => { lodColours = v; } },
  { kind: 'toggle', id: 'imp', label: 'Impostors (off: far trees stay meshes)', value: true, onChange: (v) => { impostors = v; } },
  { kind: 'slider', id: 'lod', label: 'LOD distance', min: 0.35, max: 2, step: 0.05, value: lodFactor, unit: '×', onInput: (v) => { lodFactor = v; } },
  { kind: 'section', label: 'Camera' },
  {
    kind: 'select', id: 'cam', label: 'Camera', value: 'fly',
    options: [
      { value: 'fly', label: 'Fly low over the meadow' },
      { value: 'high', label: 'High, over the valley' },
      { value: 'still', label: 'Still, facing the tree line' },
    ],
    onChange: (v) => { camMode = v; },
  },
], { tier });
lab.setBackend(info.backendName);
lab.setActiveButton('breeze');

// ---- camera paths
let flyT = 0;
const look = new THREE.Vector3();
function placeCamera(dt: number): void {
  if (camMode === 'fly') {
    // A slow loop ~20 m out at ~2.2 m, yawed outward so the tree line stays in view ahead.
    flyT += dt * 0.045;
    const a = flyT;
    camera.position.set(Math.sin(a) * 24, 0, Math.cos(a) * 18);
    camera.position.y = heightAt(camera.position.x, camera.position.z) + 2.2 + Math.sin(a * 3.1) * 0.3;
    const heading = a + Math.PI / 2 - 0.75;
    look.set(camera.position.x + Math.sin(heading) * 40, camera.position.y + 0.6, camera.position.z + Math.cos(heading) * 40);
  } else if (camMode === 'high') {
    flyT += dt * 0.02;
    camera.position.set(Math.sin(flyT) * 70, 38, Math.cos(flyT) * 70);
    look.set(-Math.sin(flyT) * 60, 4, -Math.cos(flyT) * 60);
  } else {
    camera.position.set(6, 2.2, 30);
    look.set(-8, 3, -60);
  }
  camera.lookAt(look);
  camera.updateMatrixWorld();
}

const forestOpts = (): gpu.ForestOptions => ({
  instancing: true, lod: true, smoothLod: true, impostors, lodColours, culling: true, windAnim, season,
  sunDir, sunColor, night: 0, deviceFactor: lodFactor, taaActive: false,
});
const grassOpts = (time: number): gpu.GrassOptions => ({
  density, distanceLod: grassLod, culling: true, wind: windAnim, windStrength, time, season, sunDir, sunColor, night: 0,
});

// Build the instance lists once, then compile everything before the controls apply.
placeCamera(0);
gpuWind?.update(0, 0, windStrength, camera, NO_BOAT);
forest?.update(camera, forestOpts());
grass?.update(camera, grassOpts(0));
light?.setLighting(sunDir, sunColor, 0);
await load.step('shaders');
await renderer.compileAsync(scene, camera);
lab.apply();

// Canvas sized by CSS; the drawing buffer follows window, visualViewport and orientation changes (iOS Safari can
// report the final size only through those, and showed a blank page until the first tap resized it).
bindViewportResize(renderer.domElement, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});

/** Instances submitted per forest bucket (LOD0 / LOD1 meshes; impostors are culled on the GPU on WebGPU). */
function treeCounts(): { full: number; low: number; impostor: number } {
  const out = { full: 0, low: 0, impostor: 0 };
  if (!forest) return out;
  for (const o of forest.group.children) {
    if (!o.visible) continue;
    if ((o as THREE.InstancedMesh).isInstancedMesh && o.name.endsWith('LOD0')) out.full += (o as THREE.InstancedMesh).count;
    else if ((o as THREE.InstancedMesh).isInstancedMesh && o.name.endsWith('LOD1')) out.low += (o as THREE.InstancedMesh).count;
    else if (o.name.endsWith('impostors')) out.impostor += ((o as THREE.Mesh).geometry as THREE.InstancedBufferGeometry).instanceCount;
  }
  return out;
}
function grassCount(): number {
  return grass ? grass.total() : light ? light.grassMesh.count : 0;
}

let frames = 0;
let elapsed = 0;
let last = measuring ? 0 : performance.now();
let fpsEma = 60;
function frame(now: number): void {
  if (!measuring) requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  fpsEma += (1 / dt - fpsEma) * 0.05;
  last = now;
  elapsed += dt;
  frames++;
  placeCamera(dt);
  if (gpuWind && grass && forest) {
    gpuWind.update(dt, elapsed, windAnim ? windStrength : 0, camera, NO_BOAT);
    forest.update(camera, forestOpts());
    grass.update(camera, grassOpts(elapsed));
  } else if (lightWind && light) {
    lightWind.strength = windAnim ? windStrength * 0.85 : 0;
    lightWind.update(dt);
  }
  renderer.info.reset();
  renderer.render(scene, camera);
  if (frames % 15 === 0) {
    const t = treeCounts();
    const trees = forest ? ` · trees ${t.full}/${t.low}/${t.impostor} (full/low/imp)` : '';
    lab.setStats(`${fpsEma.toFixed(0)} fps · ${renderer.info.render.drawCalls} draws · ${(renderer.info.render.triangles / 1e6).toFixed(2)}M tris · grass ${(grassCount() / 1000).toFixed(0)}k${trees}`);
  }
}
if (measuring) meter({ renderer })!(frame);
else requestAnimationFrame(frame);
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({
    backend: info.backendName, tier, set: SET, frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles,
    grassBlades: grassCount(), trees: treeCounts(),
  }),
  lab,
};
