/**
 * Feature experiment: Hyper-realistic multi-species trees, botanical bark/leaf PBR,
 * backlit subsurface scattering (SSS), dappled directional shadows, understory ferns,
 * and a 4-tier LOD system (LOD0 Hero → LOD1 Mid → LOD2 Far → LOD3 12×12 Hemi-Octahedral Impostors).
 *
 * URL params: `?scene=valley|arboretum`, `?cam=hero|canopy|bark|lodramp|overview|orbit`,
 * `?season=Spring|Summer|Autumn|Winter`, `?force=-1|0|1|2|3`, `?debug=off|lod|normals|ao`,
 * `?lodbias=`, `?imp=0|1`, `?smooth=0|1`, `?snow=`, `?wet=`, `?sss=`, `?sun=`, `?wind=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { abs, cameraViewMatrix, clamp, cross, dot, float, Fn, max, mix, normalWorldGeometry, normalize, positionLocal, positionWorld, pow, select, texture, uniform, vec3, vec4 } from 'three/tsl';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

const load = startLoading('hyper-foliage', [STAGE.renderer, STAGE.assets, STAGE.scene, STAGE.shaders]);
await load.step('renderer');

const params = new URLSearchParams(location.search);
const tier = tierFromUrlOrDevice();
const phone = tier === 'phone';
const SCENE_MODE: 'valley' | 'arboretum' = params.get('scene') === 'arboretum' ? 'arboretum' : 'valley';

const info = await gpu.createGpuRenderer({
  forceWebGL: backendFromUrl() === 'webgl',
  onFatal: load.fail,
});
const renderer = info.renderer;
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, phone ? 1.4 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);

// ---- Rolling mossy woodland terrain
function heightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (SCENE_MODE === 'arboretum') {
    return Math.sin(x * 0.08) * Math.cos(z * 0.07) * 0.25 + THREE.MathUtils.smoothstep(r, 34, 120) * 6.0;
  }
  const glade = THREE.MathUtils.smoothstep(r, 12, 52);
  const undulate = (Math.sin(x * 0.065) * Math.cos(z * 0.055) * 1.4 + Math.sin(x * 0.025 + 1.2) * Math.cos(z * 0.028 - 0.6) * 4.2) * glade;
  const ridge = THREE.MathUtils.smoothstep(r, 68, 220) * 26.0;
  return undulate + ridge;
}

const scene = new THREE.Scene();
const FOG_COLOR = new THREE.Color(0xdccbb6);
scene.fog = new THREE.FogExp2(FOG_COLOR, SCENE_MODE === 'arboretum' ? 0.0028 : 0.0024);

const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.12, 760);
camera.layers.enable(gpu.NO_DEPTH); // Required so 12×12 hemi-octahedral impostors render

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 1.2;
controls.maxDistance = 240;

// ---- Atmospheric sky dome with crisp golden-hour scattering halo
const uSunDirSky = uniform(new THREE.Vector3(-0.6, 0.36, -0.71).normalize());
const uSkyZenith = uniform(new THREE.Color(0x28568f));
const uSkyHorizon = uniform(new THREE.Color(0xdbe0e4));
const uSunTint = uniform(new THREE.Color(1.0, 0.84, 0.60));
const skyGeo = new THREE.SphereGeometry(520, 32, 16);
const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
skyMat.lights = false;
skyMat.colorNode = Fn(() => {
  const dir = normalize(positionLocal);
  const h = clamp(dir.y, 0.0, 1.0);
  const base = mix(uSkyHorizon, uSkyZenith, pow(h, 0.52));
  const mu = max(dot(dir, uSunDirSky), 0.0);
  const mie = pow(mu, 10.0).mul(0.32).add(pow(mu, 220.0).mul(2.4));
  return base.add(uSunTint.mul(mie));
})();
const skyDome = new THREE.Mesh(skyGeo, skyMat);
skyDome.renderOrder = -10;
scene.add(skyDome);

// ---- Sun directional light with soft crisp dappled shadows + warm-cool hemisphere bounce
const sun = new THREE.DirectionalLight(0xffe2ba, 3.0);
sun.castShadow = true;
sun.shadow.mapSize.set(phone ? 1024 : 2048, phone ? 1024 : 2048);
const shSize = SCENE_MODE === 'arboretum' ? 32 : 68;
sun.shadow.camera.left = -shSize;
sun.shadow.camera.right = shSize;
sun.shadow.camera.top = shSize;
sun.shadow.camera.bottom = -shSize;
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 260;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.04;
const hemi = new THREE.HemisphereLight(0xc8e0ff, 0x6f6040, 1.85);
const fill = new THREE.DirectionalLight(0xaad0ff, 0.55);
fill.position.set(60, 35, 50);
scene.add(sun, hemi, fill);

// ---- Procedural high-res botanical PBR textures (zero downloads!)
await load.step('assets');
const barkRes = phone ? 256 : 512;
const leafRes = phone ? 256 : 512;
const texLib = gpu.buildHyperTextureLibrary(barkRes, leafRes);

// ---- Ground mesh with mossy fallen-leaf-litter PBR + live snow & wetness shading
await load.step('scene');
const groundGeo = new THREE.PlaneGeometry(580, 580, 144, 144);
groundGeo.rotateX(-Math.PI / 2);
{
  const pos = groundGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, heightAt(x, z));
  }
  groundGeo.computeVertexNormals();
}
const uGroundSnow = uniform(0);
const uGroundWet = uniform(0);
const uGroundSeason = uniform(new THREE.Color(1, 1, 1));
const floorAlb = texture(texLib.floor.albedo);
const floorNrm = texture(texLib.floor.normal);
const floorRgh = texture(texLib.floor.roughness);
const groundMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
groundMat.colorNode = Fn(() => {
  const uvW = positionWorld.xz.mul(0.24);
  const uvMacro = positionWorld.xz.mul(0.042);
  const c1 = floorAlb.sample(uvW).rgb;
  const c2 = floorAlb.sample(uvMacro).rgb;
  const wetDark = mix(float(1.0), float(0.62), uGroundWet);
  const base = mix(c1, c2, 0.32).mul(1.42).mul(uGroundSeason).mul(wetDark);
  return mix(base, vec3(0.90, 0.94, 0.99), uGroundSnow);
})();
groundMat.normalNode = Fn(() => {
  const uvW = positionWorld.xz.mul(0.24);
  const nXY = floorNrm.sample(uvW).xy.mul(2.0).sub(1.0).mul(0.9);
  const Nw = normalWorldGeometry;
  const upRef = select(abs(Nw.y).greaterThan(0.92), vec3(1, 0, 0), vec3(0, 1, 0));
  const T = normalize(cross(upRef, Nw));
  const B = cross(Nw, T);
  const pertW = normalize(Nw.add(T.mul(nXY.x)).add(B.mul(nXY.y)));
  return normalize(cameraViewMatrix.mul(vec4(pertW, 0)).xyz);
})();
groundMat.roughnessNode = Fn(() => {
  const uvW = positionWorld.xz.mul(0.24);
  const r = floorRgh.sample(uvW).g;
  return clamp(mix(r, float(0.22), uGroundWet.mul(0.8)), 0.16, 0.98);
})();
const ground = new THREE.Mesh(groundGeo, groundMat);
ground.receiveShadow = true;
scene.add(ground);

// ---- Deterministic PRNG for repeatable valley & arboretum layouts
function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = makeRng(20261222);

const spots: gpu.HyperTreeSpot[] = [];
const fernSpots: { x: number; y: number; z: number; scale: number; rotY: number }[] = [];

const pushFernRing = (cx: number, cz: number, count: number, rMin: number, rMax: number) => {
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2;
    const rad = rMin + rng() * (rMax - rMin);
    const fx = cx + Math.cos(a) * rad;
    const fz = cz + Math.sin(a) * rad;
    fernSpots.push({ x: fx, y: heightAt(fx, fz), z: fz, scale: 0.72 + rng() * 0.75, rotY: rng() * Math.PI * 2 });
  }
};

if (SCENE_MODE === 'arboretum') {
  // Sculptural grove showcasing all 4 hero species + a distance LOD comparison line
  const heroes: [number, number, gpu.HyperSpecies, number, number][] = [
    [-9.5, -2.0, 'oak', 1.12, 0.4],
    [0.0, -4.5, 'maple', 1.08, 1.2],
    [9.2, -2.5, 'birch', 1.06, 2.5],
    [18.5, -5.5, 'spruce', 1.08, 0.8],
    [-19.0, -6.0, 'spruce', 1.02, 2.1],
    [-14.0, -18.0, 'birch', 1.0, 0.9],
    [5.0, -20.0, 'oak', 1.05, 1.7],
  ];
  for (const [x, z, sp, sc, rot] of heroes) {
    spots.push({ x, y: heightAt(x, z), z, rotY: rot, scaleXZ: sc, scaleY: sc, species: sp, seed: rng() });
    pushFernRing(x, z, 9, 1.4, 4.6);
  }
  // Background ring so the sky silhouette looks lush even in Arboretum mode
  for (let i = 0; i < 65; i++) {
    const a = (i / 65) * Math.PI * 2 + (rng() - 0.5) * 0.1;
    const r = 42 + rng() * 90;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const sp = gpu.HYPER_SPECIES[i % 4];
    const sc = 0.88 + rng() * 0.45;
    spots.push({ x, y: heightAt(x, z), z, rotY: rng() * Math.PI * 2, scaleXZ: sc, scaleY: sc * (0.9 + rng() * 0.25), species: sp, seed: rng() });
  }
} else {
  // Hero foreground focal grove around the glade edge
  const heroGrove: [number, number, gpu.HyperSpecies, number][] = [
    [-8.5, -4.0, 'oak', 1.15],
    [1.2, -8.5, 'maple', 1.08],
    [9.8, -5.0, 'birch', 1.04],
    [-17.5, -10.0, 'spruce', 1.10],
    [17.8, -12.5, 'spruce', 1.05],
    [-3.5, -19.0, 'birch', 1.02],
    [7.5, -22.5, 'oak', 1.12],
  ];
  for (const [x, z, sp, sc] of heroGrove) {
    spots.push({ x, y: heightAt(x, z), z, rotY: rng() * Math.PI * 2, scaleXZ: sc, scaleY: sc, species: sp, seed: rng() });
    pushFernRing(x, z, 11, 1.3, 4.8);
  }

  // Dense multi-species woodland valley (thousands of instances transitioning seamlessly LOD0 -> 1 -> 2 -> 12×12 impostor!)
  const targetTrees = phone ? 520 : 1280;
  let attempts = 0;
  while (spots.length < targetTrees && attempts < 20000) {
    attempts++;
    const x = (rng() - 0.5) * 430;
    const z = (rng() - 0.5) * 430;
    const r = Math.hypot(x, z);
    if (r < 18 || r > 210) continue;
    // Clear camera sightline corridor looking into the hero grove
    if (Math.abs(x) < 9.5 && z > -2 && z < 34) continue;
    const h = heightAt(x, z);
    // Natural elevation zoning: maples & birches near glades, oaks mid-slope, spruce dominating upper ridges
    const p = rng();
    const sp: gpu.HyperSpecies = h > 10
      ? (p < 0.62 ? 'spruce' : p < 0.80 ? 'birch' : p < 0.92 ? 'oak' : 'maple')
      : (p < 0.28 ? 'oak' : p < 0.54 ? 'maple' : p < 0.78 ? 'birch' : 'spruce');
    const sc = 0.76 + rng() * 0.58;
    spots.push({
      x, y: h, z,
      rotY: rng() * Math.PI * 2,
      scaleXZ: sc,
      scaleY: sc * (0.86 + rng() * 0.30),
      species: sp,
      seed: rng(),
    });
    if (r < 48 && fernSpots.length < (phone ? 260 : 520)) pushFernRing(x, z, 3, 1.2, 3.8);
  }
}

const wind = gpu.buildWind();
const forest = gpu.buildHyperForest(spots, fernSpots, renderer, wind, texLib);
scene.add(forest.group);

// ---- Live state driven by lab controls
let season: gpu.Season = 'Autumn';
let windStrength = 0.9;
let windAnim = true;
let lodBias = phone ? 0.75 : 1.0;
let forceLod = -1;
let smoothLod = true;
let impostors = true;
let debugMode: gpu.HyperDebugMode = 'off';
let snow = 0.0;
let wetness = 0.0;
let sssStrength = 1.15;
let sunElevDeg = 21;
let sunAzimDeg = 218;
let camMode: 'hero' | 'canopy' | 'bark' | 'lodramp' | 'overview' | 'orbit' = 'hero';

const sunDir = new THREE.Vector3();
const sunColor = new THREE.Color();
const GROUND_SEASON: Record<gpu.Season, number> = {
  Spring: 0xb6cf98,
  Summer: 0xffffff,
  Autumn: 0xd6b88e,
  Winter: 0xb4bec8,
};

function updateSun(): void {
  const el = THREE.MathUtils.degToRad(sunElevDeg);
  const az = THREE.MathUtils.degToRad(sunAzimDeg);
  sunDir.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
  sun.position.copy(sunDir).multiplyScalar(115);
  uSunDirSky.value.copy(sunDir);

  const warmT = THREE.MathUtils.clamp(1 - (sunElevDeg - 6) / 36, 0, 1);
  sunColor.setRGB(1.0, 0.94 - warmT * 0.20, 0.86 - warmT * 0.36);
  sun.color.copy(sunColor);
  sun.intensity = 3.0 + (1 - warmT * 0.25) * 1.1;
  uSunTint.value.copy(sunColor);
  uSkyHorizon.value.setRGB(0.80 + warmT * 0.16, 0.82 - warmT * 0.08, 0.86 - warmT * 0.28);
  uSkyZenith.value.setRGB(0.14 + warmT * 0.06, 0.34 - warmT * 0.04, 0.62 - warmT * 0.06);
  FOG_COLOR.copy(uSkyHorizon.value);
  (scene.fog as THREE.FogExp2).color.copy(FOG_COLOR);
  hemi.intensity = 1.6 + (1 - warmT) * 0.45;
}
updateSun();

function gust(): void {
  const f = new THREE.Vector3();
  camera.getWorldDirection(f);
  f.y = 0;
  if (f.lengthSq() < 1e-4) f.set(0, 0, -1);
  f.normalize();
  wind.triggerGust(camera.position.x + f.x * 16, camera.position.z + f.z * 16);
}

const syncGroundSnow = () => {
  uGroundSnow.value = Math.min(1, snow + (season === 'Winter' ? 0.52 : 0));
};

const lab = createLab('hyper-foliage', [
  {
    kind: 'buttons', label: 'Presets',
    buttons: [
      { id: 'golden', label: 'Golden Autumn', onClick: () => { lab.set('season', 'Autumn'); lab.set('sun', 18); lab.set('snow', 0); lab.set('wet', 0); lab.set('sss', 1.35); lab.setActiveButton('golden'); } },
      { id: 'summer', label: 'Lush Summer', onClick: () => { lab.set('season', 'Summer'); lab.set('sun', 38); lab.set('snow', 0); lab.set('wet', 0); lab.set('sss', 1.0); lab.setActiveButton('summer'); } },
      { id: 'rain', label: 'Rain Forest', onClick: () => { lab.set('season', 'Spring'); lab.set('sun', 28); lab.set('snow', 0); lab.set('wet', 0.9); lab.set('wind', 1.6); lab.setActiveButton('rain'); } },
      { id: 'winter', label: 'Frosted Winter', onClick: () => { lab.set('season', 'Winter'); lab.set('sun', 15); lab.set('snow', 0.65); lab.set('wet', 0); lab.setActiveButton('winter'); } },
    ],
  },
  { kind: 'section', label: 'Scene & Camera' },
  {
    kind: 'select', id: 'scene', label: 'Scene mode', value: SCENE_MODE, reload: true,
    options: [
      { value: 'valley', label: 'Forest Valley (1,280 trees + impostors)' },
      { value: 'arboretum', label: 'Hero Arboretum (close-up 4 species)' },
    ],
  },
  {
    kind: 'select', id: 'cam', label: 'Camera', value: 'hero',
    options: [
      { value: 'hero', label: 'Hero grove (3/4 backlit)' },
      { value: 'canopy', label: 'Canopy upward (SSS glow)' },
      { value: 'bark', label: 'Bark & roots close-up' },
      { value: 'lodramp', label: 'LOD distance ramp' },
      { value: 'overview', label: 'High valley overview' },
      { value: 'orbit', label: 'Free interactive orbit' },
    ],
    onChange: (v) => {
      camMode = v as typeof camMode;
      controls.enabled = camMode === 'orbit';
      if (camMode === 'orbit') {
        camera.position.set(14, 7.5, 19);
        controls.target.set(0, 5.2, -5);
        controls.update();
      }
    },
  },
  { kind: 'section', label: '4-Tier LOD & Diagnostics' },
  {
    kind: 'select', id: 'force', label: 'Force LOD tier', value: '-1',
    options: [
      { value: '-1', label: 'Auto (projected area)' },
      { value: '0', label: 'LOD 0 (Hero twigs + arched sprigs)' },
      { value: '1', label: 'LOD 1 (Mid simplified)' },
      { value: '2', label: 'LOD 2 (Far coarse mesh)' },
      { value: '3', label: 'LOD 3 (12×12 Impostor)' },
    ],
    onChange: (v) => { forceLod = parseInt(v, 10); },
  },
  {
    kind: 'select', id: 'debug', label: 'Diagnostic view', value: 'off',
    options: [
      { value: 'off', label: 'Beauty (realistic PBR + SSS)' },
      { value: 'lod', label: 'LOD tiers (green/yellow/orange/red/cyan)' },
      { value: 'normals', label: 'Crown world normals' },
      { value: 'ao', label: 'Crown & root ambient occlusion' },
    ],
    onChange: (v) => { debugMode = v as gpu.HyperDebugMode; },
  },
  { kind: 'slider', id: 'lodbias', label: 'LOD distance bias', min: 0.35, max: 2.5, step: 0.05, value: lodBias, unit: '×', onInput: (v) => { lodBias = v; } },
  { kind: 'toggle', id: 'imp', label: '12×12 Impostors (LOD 3)', value: true, onChange: (v) => { impostors = v; } },
  { kind: 'toggle', id: 'smooth', label: 'Smooth Bayer cross-fade', value: true, onChange: (v) => { smoothLod = v; } },
  { kind: 'section', label: 'Botanical Realism' },
  {
    kind: 'select', id: 'season', label: 'Season', value: season,
    options: (['Spring', 'Summer', 'Autumn', 'Winter'] as const).map((s) => ({ value: s, label: s })),
    onChange: (v) => { season = v as gpu.Season; uGroundSeason.value.setHex(GROUND_SEASON[season]); syncGroundSnow(); },
  },
  { kind: 'slider', id: 'sss', label: 'Backlit SSS glow', min: 0, max: 2.2, step: 0.05, value: sssStrength, unit: '×', onInput: (v) => { sssStrength = v; } },
  { kind: 'slider', id: 'sun', label: 'Sun elevation', min: 6, max: 72, step: 1, value: sunElevDeg, unit: '°', onInput: (v) => { sunElevDeg = v; updateSun(); } },
  { kind: 'slider', id: 'snow', label: 'Snow cover', min: 0, max: 1, step: 0.05, value: 0, onInput: (v) => { snow = v; syncGroundSnow(); } },
  { kind: 'slider', id: 'wet', label: 'Rain wetness', min: 0, max: 1, step: 0.05, value: 0, onInput: (v) => { wetness = v; uGroundWet.value = v; } },
  { kind: 'section', label: 'Hierarchical Wind' },
  { kind: 'slider', id: 'wind', label: 'Strength', min: 0, max: 2.8, step: 0.05, value: windStrength, unit: '×', onInput: (v) => { windStrength = v; } },
  { kind: 'toggle', id: 'anim', label: 'Wind animation', value: true, onChange: (v) => { windAnim = v; } },
  { kind: 'buttons', buttons: [{ id: 'gust', label: 'Gust wave', hotkey: 'KeyG', onClick: gust }] },
], { tier });
lab.setBackend(info.backendName);
lab.setActiveButton('golden');

// ---- Camera choreography
let camT = 0;
const look = new THREE.Vector3();
function placeCamera(dt: number): void {
  if (camMode === 'orbit') {
    controls.update();
    return;
  }
  camT += dt;
  if (camMode === 'hero') {
    const a = Math.sin(camT * 0.14) * 0.22;
    camera.position.set(Math.sin(a) * 16.5 + 4.5, heightAt(4.5, 16.5) + 4.2, Math.cos(a) * 15.5 + 3.0);
    look.set(-1.5, 5.4, -7.5);
  } else if (camMode === 'canopy') {
    const a = camT * 0.12;
    camera.position.set(Math.cos(a) * 3.5 - 3.0, 1.85, Math.sin(a) * 3.5 - 2.0);
    look.set(-2.5, 11.2, -10.5);
  } else if (camMode === 'bark') {
    const tx = SCENE_MODE === 'arboretum' ? -9.5 : -8.5;
    const tz = SCENE_MODE === 'arboretum' ? -2.0 : -4.0;
    const gy = heightAt(tx, tz);
    camera.position.set(tx + 3.2 + Math.sin(camT * 0.18) * 0.8, gy + 1.55, tz + 3.6);
    look.set(tx, gy + 2.0, tz);
  } else if (camMode === 'lodramp') {
    const dist = 16 + (Math.sin(camT * 0.24) * 0.5 + 0.5) * 155;
    camera.position.set(Math.sin(camT * 0.08) * 8, heightAt(0, dist) + 4.5 + dist * 0.14, dist);
    look.set(0, 5.0, -8);
  } else if (camMode === 'overview') {
    const a = camT * 0.06;
    camera.position.set(Math.sin(a) * 88, 42, Math.cos(a) * 88);
    look.set(0, 4, -8);
  }
  camera.lookAt(look);
  camera.updateMatrixWorld();
}

const NO_BOAT = new THREE.Vector4(0, 0, 0, 0);
const forestOpts = (): gpu.HyperForestOptions => ({
  season, sunDir, sunColor, windAnim, lodBias, forceLod, smoothLod, impostors, culling: true, debugMode, snow, wetness, sssStrength,
});

// Pre-bake 12×12 impostors and compile shaders once before showing the scene
placeCamera(0);
wind.update(0, 0, windStrength, camera, NO_BOAT);
forest.update(camera, forestOpts());
await load.step('shaders');
await renderer.compileAsync(scene, camera);
lab.apply();
syncGroundSnow();

bindViewportResize(renderer.domElement, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});

let frames = 0;
let elapsed = 0;
let last = performance.now();
let fpsEma = 60;
function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  fpsEma += (1 / dt - fpsEma) * 0.05;
  last = now;
  elapsed += dt;
  frames++;
  placeCamera(dt);
  wind.update(dt, elapsed, windAnim ? windStrength : 0, camera, NO_BOAT);
  forest.update(camera, forestOpts());
  renderer.info.reset();
  renderer.render(scene, camera);
  if (frames % 12 === 0) {
    const s = forest.stats();
    lab.setStats(
      `${fpsEma.toFixed(0)} fps · ${renderer.info.render.drawCalls} draws · ${(renderer.info.render.triangles / 1e6).toFixed(2)}M tris · ` +
      `L0:${s.lod0} L1:${s.lod1} L2:${s.lod2} IMP:${s.impostors} CULL:${s.culled}`,
    );
  }
}
requestAnimationFrame(frame);
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({
    backend: info.backendName,
    tier,
    scene: SCENE_MODE,
    frames,
    draws: renderer.info.render.drawCalls,
    triangles: renderer.info.render.triangles,
    forest: forest.stats(),
  }),
  lab,
  setCamera: (mode: typeof camMode) => lab.set('cam', mode),
};
