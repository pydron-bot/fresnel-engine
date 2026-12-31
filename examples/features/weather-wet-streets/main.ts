/**
 * Feature page: weather, wet streets, and Job 279 road extras (`hotRoadShimmerNode`, `patchyWetnessNode`,
 * `headlightScatterNode` with twin left/right headlight cones on real street-level rain + drifting dust).
 * Built on a real urban street using the engine's urban PBR maps, brick & glazed storefronts, streetlamps,
 * awnings, kerbs, `createHyperTreeMaterial` oaks, and curved spline `buildVehicle` cars — at eye height,
 * with the controls panel folded by default.
 * URL: `?mode=rain|snow|day|drying`, `?hour=`, `?wet=`, `?shimmer=0|1`, `?patchyDry=0|1`, `?litRain=0|1`,
 * `?cut=0|1`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { abs, cameraPosition, dot, float, floor, fract, mix, positionWorld, sin, smoothstep, uniform, vec2, vec3 } from 'three/tsl';
import {
  backendFromUrl,
  bindViewportResize,
  createPuddleUniforms,
  createSeeThroughUniforms,
  FIREWORKS_COLOURS,
  fireworksLevel,
  gpu,
  ParticleSystem,
  puddleOverlayNode,
  rainFill,
  rainSun,
  seeThroughAlphaNode,
  SNOW_SHARE,
  WeatherCycle,
  WeatherSystem,
  BeamLitRain,
} from '../../../src/index';
import {
  createBrickFacadePbrMaps,
  createFacadePbrMaps,
  createSidewalkPbrMaps,
  createAwningCanvasPbrMaps,
} from '../../../src/kits/urban/index';
import { computeRoadHeat, createRoadShimmerUniforms, hotRoadShimmerNode, type HeadlightScatterCone } from '../../../src/webgpu/materials/roadExtras';
import { buildVehicle } from '../../../src/experimental/vehicles';
import { buildHyperTextureLibrary } from '../../../src/webgpu/foliage/hyperTextures';
import { buildHyperSpeciesGeometry, createHyperTreeMaterial } from '../../../src/webgpu/foliage/hyperTrees';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

const load = startLoading('weather-wet-streets', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');

const info = await gpu.createGpuRenderer({
  forceWebGL: backendFromUrl() === 'webgl',
  onFatal: load.fail,
});
const renderer = info.renderer;
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
document.body.appendChild(renderer.domElement);

await load.step('scene');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1120);
scene.fog = new THREE.FogExp2(0x0d1528, 0.0085);

// Eye-height pedestrian / street camera looking straight down the wet avenue through twin headlight rain cones!
const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.25, 320);
camera.position.set(0.4, 1.72, 20.5);
camera.lookAt(-0.4, 1.62, -24);

const hemi = new THREE.HemisphereLight(0x6b89bf, 0x1a1e2e, 0.85);
const sun = new THREE.DirectionalLight(0xfff1dc, 1.45);
sun.position.set(22, 34, 16);
scene.add(hemi, sun);

// ── 1. Wet asphalt avenue with patchy drying, tire tracks, curb gutters, puddles & water-like mirage shimmer ──
const puddleU = createPuddleUniforms();
const shimmerU = createRoadShimmerUniforms();
const uPatchyOn = uniform(1);
const roadMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.72, metalness: 0.08 });
const viewDir = cameraPosition.sub(positionWorld);
const rx = positionWorld.x;
const laneW = float(5.4);
const rutPos = fract(abs(rx).div(laneW)).mul(laneW);
const tireMask = float(1).sub(smoothstep(0.24, 0.66, abs(abs(rutPos.sub(laneW.mul(0.5))).sub(0.82))));
const gutterMask = mix(float(0.32), float(1.0), smoothstep(4.2, 6.2, abs(rx)));
const shadeBand = smoothstep(3.0, 5.4, abs(rx)).mul(0.68);
const centerDash = smoothstep(0.11, 0.04, abs(abs(rx).sub(0.14))).mul(float(1).sub(smoothstep(0.0, 0.1, float(0))));
const roadBase = mix(
  vec3(0.075, 0.08, 0.095),
  vec3(0.68, 0.56, 0.22),
  centerDash.mul(0.82),
);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const smoothHash = (p: any) => fract(sin(dot(floor(p) as any, vec2(12.9898, 78.233))).mul(43758.5453));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const smoothNoise = (p: any) => {
  const i = floor(p);
  const f = fract(p);
  const s = f.mul(f).mul(vec2(3.0).sub(f.mul(2.0)));
  return mix(
    mix(smoothHash(i), smoothHash(i.add(vec2(1, 0))), s.x),
    mix(smoothHash(i.add(vec2(0, 1))), smoothHash(i.add(vec2(1, 1))), s.x),
    s.y,
  );
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const smoothFbm = (p: any) => smoothNoise(p).mul(0.58).add(smoothNoise(p.mul(2.03).add(11.3)).mul(0.28)).add(smoothNoise(p.mul(4.11).add(29.7)).mul(0.14));

const puddleOut = puddleOverlayNode(
  positionWorld.xz,
  viewDir,
  roadBase,
  gutterMask,
  puddleU,
  { hash: smoothHash, fbm: smoothFbm },
  null,
  { tire: tireMask, shade: shadeBand, enabled: uPatchyOn },
);
const shimmerOut = hotRoadShimmerNode(positionWorld, cameraPosition, shimmerU);
roadMat.colorNode = mix(puddleOut.color, shimmerOut.color, shimmerOut.amount.mul(0.86));
roadMat.emissiveNode = puddleOut.emissive.add(shimmerOut.color.mul(shimmerOut.amount.mul(0.14)));
roadMat.roughnessNode = mix(float(0.86), float(0.08), puddleOut.localWet.mul(0.65).add(puddleOut.puddle.mul(0.35)));
const road = new THREE.Mesh(new THREE.PlaneGeometry(13.2, 260), roadMat);
road.rotation.x = -Math.PI / 2;
road.position.z = -90;
scene.add(road);

// White crosswalk bars right down the block for street scale.
const cwMat = new THREE.MeshStandardMaterial({ color: 0xd9dde4, roughness: 0.78 });
for (let cx = -5.2; cx <= 5.2; cx += 1.75) {
  const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 2.8), cwMat);
  stripe.rotation.x = -Math.PI / 2;
  stripe.position.set(cx, 0.015, 2.0);
  scene.add(stripe);
}

// ── 2. Real Urban Kit Sidewalks, Kerbs, Brick/Glass Storefronts, Awnings, Streetlamps & Trees ──
const swMaps = createSidewalkPbrMaps();
swMaps.map.repeat.set(2, 42);
swMaps.map.wrapS = swMaps.map.wrapT = THREE.RepeatWrapping;
const swMat = new THREE.MeshStandardMaterial({ map: swMaps.map, roughness: 0.84, metalness: 0.04 });
const kerbMat = new THREE.MeshStandardMaterial({ color: 0x7b8089, roughness: 0.86 });
for (const side of [-1, 1]) {
  const walk = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.16, 260), swMat);
  walk.position.set(side * 9.4, 0.08, -90);
  scene.add(walk);
  const kerb = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 260), kerbMat);
  kerb.position.set(side * 6.55, 0.09, -90);
  scene.add(kerb);
}

const brickMaps = createBrickFacadePbrMaps();
brickMaps.map.wrapS = brickMaps.map.wrapT = THREE.RepeatWrapping;
brickMaps.map.repeat.set(2, 2);
const facadeMaps = createFacadePbrMaps();
facadeMaps.map.wrapS = facadeMaps.map.wrapT = THREE.RepeatWrapping;
facadeMaps.map.repeat.set(2, 2);
const awningMaps = createAwningCanvasPbrMaps();
awningMaps.map.wrapS = awningMaps.map.wrapT = THREE.RepeatWrapping;

const brickWallMat = new THREE.MeshStandardMaterial({ map: brickMaps.map, roughness: 0.84 });
const stoneWallMat = new THREE.MeshStandardMaterial({ map: facadeMaps.map, roughness: 0.78 });
const awningMat = new THREE.MeshStandardMaterial({ map: awningMaps.map, roughness: 0.82, side: THREE.DoubleSide });
function makeShopTex(warm: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 96;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 96);
  grad.addColorStop(0, warm ? '#2b2016' : '#16242f');
  grad.addColorStop(0.6, warm ? '#5b3c21' : '#1d3c4d');
  grad.addColorStop(1, '#12151a');
  g.fillStyle = grad; g.fillRect(0, 0, 256, 96);
  // Warm interior pendant lamps & shelving silhouettes so shopfronts look real, never blank cream slabs.
  for (let x = 32; x < 256; x += 64) {
    const glow = g.createRadialGradient(x, 26, 2, x, 26, 36);
    glow.addColorStop(0, warm ? 'rgba(255,214,140,0.85)' : 'rgba(130,210,255,0.75)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = glow; g.fillRect(x - 36, 0, 72, 68);
    g.fillStyle = '#0f1318'; g.fillRect(x - 20, 58, 40, 28);
  }
  g.strokeStyle = '#181c24'; g.lineWidth = 5;
  for (let x = 0; x <= 256; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 96); g.stroke(); }
  g.strokeRect(2, 2, 252, 92);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const warmWinMat = new THREE.MeshBasicMaterial({ map: makeShopTex(true) });
const coolWinMat = new THREE.MeshBasicMaterial({ map: makeShopTex(false) });
const trimMat = new THREE.MeshStandardMaterial({ color: 0x262c36, roughness: 0.65, metalness: 0.35 });

// Optional see-through cutout applies ONLY when toggled ON (clean solid storefront wall on initial open!).
const seeU = createSeeThroughUniforms();
const heroBldgMat = new THREE.MeshStandardNodeMaterial({ map: brickMaps.map, roughness: 0.82, alphaTest: 0.5 });
heroBldgMat.opacityNode = seeThroughAlphaNode(seeU);

for (let i = 0; i < 16; i++) {
  const z = 18 - i * 11.5;
  for (const side of [-1, 1]) {
    const h = 11 + ((i * 7 + (side > 0 ? 3 : 0)) % 9);
    const w = 10.6;
    const isHero = side === 1 && i === 1;
    const baseMat = isHero ? heroBldgMat : ((i + (side > 0 ? 1 : 0)) % 2 === 0 ? brickWallMat : stoneWallMat);
    const bldg = new THREE.Mesh(new THREE.BoxGeometry(8.5, h, w), baseMat);
    bldg.position.set(side * 15.8, h * 0.5, z);
    scene.add(bldg);

    // Cornice ledge + ground-floor awning
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.45, w + 0.3), trimMat);
    cornice.position.set(side * 15.7, h, z);
    scene.add(cornice);
    const awning = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.14, w - 2.2), awningMat);
    awning.position.set(side * 10.65, 3.25, z);
    awning.rotation.z = side * 0.28;
    scene.add(awning);

    // Ground-floor glowing shop windows
    const shopWin = new THREE.Mesh(
      new THREE.PlaneGeometry(w - 2.8, 2.35),
      (i + (side > 0 ? 1 : 0)) % 3 === 0 ? coolWinMat : warmWinMat,
    );
    shopWin.position.set(side * 11.52, 1.85, z);
    shopWin.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    scene.add(shopWin);
  }
}

// Wrought-iron streetlamps & warm pools down both sidewalks
const poleMat = new THREE.MeshStandardMaterial({ color: 0x222933, roughness: 0.45, metalness: 0.72 });
const lampBulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 2.0, 1.1) });
for (let z = 14; z >= -110; z -= 18) {
  for (const side of [-1, 1]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 6.2, 8), poleMat);
    pole.position.set(side * 7.1, 3.1, z);
    scene.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.1, 0.1), poleMat);
    arm.position.set(side * 6.0, 6.15, z);
    scene.add(arm);
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.12, 0.28), lampBulbMat);
    bulb.position.set(side * 5.15, 6.04, z);
    scene.add(bulb);
  }
}

// Real engine oak street trees (`createHyperTreeMaterial`)
const hyperLib = buildHyperTextureLibrary(128, 128);
const oakGeo = buildHyperSpeciesGeometry('oak', 0).lod[1];
const oakHandle = createHyperTreeMaterial('oak', hyperLib, { sunDir: sun.position.clone().normalize(), sunColor: 0xffd7a8, sssStrength: 0.7, aoFloor: 0.42 });
for (const [tx, tz, sc] of [[-8.6, 5, 0.85], [8.8, -14, 0.9], [-8.6, -34, 0.88], [8.8, -56, 0.92]]) {
  const tr = new THREE.Mesh(oakGeo, oakHandle.material);
  tr.position.set(tx, 0.16, tz);
  tr.scale.setScalar(sc);
  scene.add(tr);
}

// ── 3. Real Curved Spline Cars (`buildVehicle`) with TWIN Headlight Cones Lighting Live Rain + Dust! ──
function makeCar(kind: 'sedan' | 'coupe' | 'suv', hex: number) {
  const gen = buildVehicle(kind, { paintHex: hex, seed: 279 + hex % 97 }, { look: 'realistic', lod: 'near' });
  const grp = new THREE.Group();
  const mk = (a: { positions: Float32Array; normals: Float32Array; colors: Float32Array; indices: Uint32Array }) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(a.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(a.normals, 3));
    g.setAttribute('color', new THREE.BufferAttribute(a.colors, 3));
    g.setIndex(new THREE.BufferAttribute(a.indices, 1));
    return g;
  };
  grp.add(new THREE.Mesh(mk(gen.body), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.56 })));
  if (gen.glass.triangleCount > 0) {
    grp.add(new THREE.Mesh(mk(gen.glass), new THREE.MeshPhysicalMaterial({ color: 0x0b1624, roughness: 0.06, metalness: 0.4, transparent: true, opacity: 0.74, depthWrite: false, side: THREE.DoubleSide })));
  }
  const headM = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.6, 3.2, 2.3) });
  const tailM = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 0.14, 0.08) });
  const bg = new THREE.BoxGeometry(0.24, 0.10, 0.06);
  for (const h of gen.lamps.headLamps) { const m = new THREE.Mesh(bg, headM); m.position.set(h[0] * 0.94, h[1], h[2] - 0.04); grp.add(m); }
  for (const t of gen.lamps.tailLamps) { const m = new THREE.Mesh(bg, tailM); m.position.set(t[0] * 0.94, t[1], t[2] + 0.04); grp.add(m); }
  scene.add(grp);
  return grp;
}

const playerCar = makeCar('coupe', 0x9e1b20);
playerCar.position.set(-2.3, 0, 12.6);
playerCar.rotation.y = Math.PI; // facing -Z down the wet avenue

const oncomingCar = makeCar('sedan', 0x3b6fa8);
oncomingCar.position.set(2.5, 0, -18.5);
// facing +Z toward camera

const leadCar = makeCar('suv', 0x2f3c46);
leadCar.position.set(-2.5, 0, -64.0);
leadCar.rotation.y = Math.PI;

const weatherSys = new WeatherSystem(scene, 1680, 260, { rainStyle: 'classic', headlightCones: 2, twinCones: true });
const beamRain = new BeamLitRain(scene, { streaks: 200, minRange: 2.0, maxRange: 16.0, halfAngleDeg: 13.5, minWidthPx: 1.8 });
const dustSys = new ParticleSystem(scene, 140, 16, { headlightCones: 2 });

// Car-slot midpoints (twinCones splits each into crisp left + right cones!).
const demoCones: HeadlightScatterCone[] = [
  { x: -2.3, y: 0.78, z: 10.2, dx: 0, dy: -0.02, dz: -1, range: 46, cosOuter: Math.cos(0.42), r: 1.0, g: 0.92, b: 0.74, strength: 1.4 },
  { x: 2.5, y: 0.78, z: -16.1, dx: 0, dy: -0.02, dz: 1, range: 46, cosOuter: Math.cos(0.42), r: 0.86, g: 0.94, b: 1.0, strength: 1.35 },
];

// Soft ground headlight pools (no hard-edged geometric wireframe arches over the cars!)
const poolC = document.createElement('canvas'); poolC.width = 128; poolC.height = 256;
const pg = poolC.getContext('2d')!;
const pGrad = pg.createRadialGradient(64, 210, 4, 64, 120, 120);
pGrad.addColorStop(0, 'rgba(255,240,195,0.52)');
pGrad.addColorStop(0.55, 'rgba(255,224,160,0.16)');
pGrad.addColorStop(1, 'rgba(0,0,0,0)');
pg.fillStyle = pGrad; pg.fillRect(0, 0, 128, 256);
const poolTex = new THREE.CanvasTexture(poolC); poolTex.colorSpace = THREE.SRGBColorSpace;
const hlPoolGeo = new THREE.PlaneGeometry(5.6, 22);
const hlPoolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0.30, depthWrite: false, blending: THREE.AdditiveBlending });
const hlCones: THREE.Mesh[] = [];
for (const c of demoCones) {
  const pool = new THREE.Mesh(hlPoolGeo, hlPoolMat);
  pool.rotation.x = -Math.PI / 2;
  if (c.dz > 0) pool.rotation.z = Math.PI;
  pool.position.set(c.x, 0.03, c.z + c.dz * 11);
  scene.add(pool);
  hlCones.push(pool);
}

// Optional player beacon behind hero building (only shown when cutout mode is enabled!)
const playerBeacon = new THREE.Mesh(
  new THREE.CylinderGeometry(0.45, 0.45, 1.8, 12),
  new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x06b6d4, emissiveIntensity: 1.4 }),
);
playerBeacon.position.set(15.5, 1.0, 6.5);
playerBeacon.visible = false;
scene.add(playerBeacon);

const fwMat = new THREE.MeshBasicMaterial({ color: 0xff408c, transparent: true, opacity: 0 });
const fwMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1, 1), fwMat);
fwMesh.position.set(-7, 16, -42);
scene.add(fwMesh);

// ── State & Controls (panel collapsed by default so the street fills the frame!) ──
const weather = new WeatherCycle();
let mode: 'rain' | 'snow' | 'day' | 'drying' = 'rain';
let hour = 23.75;
let shimmerOn = true;
let patchyDryOn = true;
let litRainOn = true;
let autoDry = false;
let manualWet = 0.92;
let cutEnabled = false;
let showFireworks = false;
let applying = true;

const MODE_HOUR = { rain: 23.75, snow: 21.5, day: 13.5, drying: 14.0 } as const;
function setMode(m: 'rain' | 'snow' | 'day' | 'drying'): void {
  mode = m;
  if (m === 'rain') {
    weather.snowShare = 0; weather.set(true, 180, false); weather.rain = 0.92; weather.wetness = 0.92; manualWet = 0.92; autoDry = false;
    scene.background = new THREE.Color(0x0b1120);
    (scene.fog as THREE.FogExp2).color.setHex(0x0d1528);
    (scene.fog as THREE.FogExp2).density = 0.0085;
  } else if (m === 'snow') {
    weather.snowShare = SNOW_SHARE; weather.set(true, 180, true); weather.snow = 0.85; weather.cover = 0.85; weather.wetness = 0.35; manualWet = 0.35; autoDry = false;
    scene.background = new THREE.Color(0x162033);
    (scene.fog as THREE.FogExp2).color.setHex(0x182338);
    (scene.fog as THREE.FogExp2).density = 0.0085;
  } else if (m === 'drying') {
    weather.snowShare = 0; weather.set(false, 180, false); weather.rain = 0; weather.snow = 0; weather.cover = 0; weather.wetness = 0.56; manualWet = 0.56; autoDry = true;
    scene.background = new THREE.Color(0x78a8d8);
    (scene.fog as THREE.FogExp2).color.setHex(0x88b4dc);
    (scene.fog as THREE.FogExp2).density = 0.0038;
  } else {
    weather.snowShare = 0; weather.set(false, 180, false); weather.rain = 0; weather.wetness = 0; manualWet = 0; weather.snow = 0; weather.cover = 0; autoDry = false;
    scene.background = new THREE.Color(0x6da9e6);
    (scene.fog as THREE.FogExp2).color.setHex(0xa8cef0);
    (scene.fog as THREE.FogExp2).density = 0.0028;
  }
  if (!applying) { lab.set('hour', MODE_HOUR[m]); lab.set('wet', manualWet); }
}

const lab = createLab('weather-wet-streets', [
  {
    kind: 'select', id: 'mode', label: 'Weather', value: 'rain',
    options: [
      { value: 'rain', label: 'Rainy night (lit rain)' },
      { value: 'drying', label: 'Drying street (patches)' },
      { value: 'day', label: 'Hot dry day (shimmer)' },
      { value: 'snow', label: 'Snow' },
    ],
    onChange: (v) => setMode(v as 'rain' | 'snow' | 'day' | 'drying'),
  },
  { kind: 'slider', id: 'hour', label: 'Hour', min: 0, max: 24, step: 0.25, value: 23.75, unit: ' h', onInput: (v) => { hour = v; } },
  { kind: 'section', label: 'Road & rain extras' },
  { kind: 'toggle', id: 'shimmer', label: 'Hot road shimmer (mirage)', value: true, onChange: (v) => { shimmerOn = v; } },
  { kind: 'toggle', id: 'patchyDry', label: 'Patchy drying (tires → road → shade → gutter → puddle)', value: true, onChange: (v) => { patchyDryOn = v; } },
  { kind: 'slider', id: 'wet', label: 'Street wetness', min: 0, max: 1, step: 0.01, value: 0.92, onInput: (v) => { manualWet = v; weather.wetness = v; autoDry = false; } },
  { kind: 'toggle', id: 'autoDry', label: 'Cycle drying / wetting', value: false, onChange: (v) => { autoDry = v; } },
  { kind: 'toggle', id: 'litRain', label: 'Twin headlight rain cones', value: true, onChange: (v) => { litRainOn = v; } },
  { kind: 'section', label: 'Extras' },
  { kind: 'toggle', id: 'cut', label: 'See-through wall cutout', value: false, onChange: (v) => { cutEnabled = v; playerBeacon.visible = v; } },
  { kind: 'toggle', id: 'fireworks', label: 'Fireworks (around midnight)', value: false, onChange: (v) => { showFireworks = v; } },
]);
lab.setBackend(info.backendName);
// Fold the panel by default on desktop as well as phone so the eye-height street opens cleanly.
document.querySelector('.lab-panel')?.classList.add('collapsed');
document.querySelectorAll('button').forEach((b) => { if (b.textContent === 'Controls') b.classList.remove('on'); });
setMode('rain');

await load.step('shaders');
await renderer.compileAsync(scene, camera);
lab.apply();
applying = false;

bindViewportResize(renderer.domElement, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});

let last = performance.now();
let elapsed = 0;
let dustTimer = 0;
let frames = 0;
let fpsEma = 60;
const tmpPos = new THREE.Vector3(0, 1.7, 2);
function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  fpsEma += (1 / dt - fpsEma) * 0.05;
  last = now;
  elapsed += dt;
  frames++;

  weather.step(dt);
  if (autoDry) {
    manualWet = 0.5 + 0.5 * Math.cos(elapsed * 0.42);
    weather.wetness = manualWet;
  } else if (mode === 'drying' || mode === 'day') {
    weather.wetness = manualWet;
  }
  const sunAngle = ((hour - 6) / 12) * Math.PI;
  const sunY = Math.max(-0.5, Math.sin(sunAngle));
  const night = hour >= 20 || hour < 5 ? 1 : 0;
  sun.intensity = (night ? 0.25 : 1.7) * rainSun(weather.rain);
  hemi.intensity = (night ? 0.85 : 1.05) * rainFill(weather.rain);
  puddleU.uWetness.value = weather.wetness;
  puddleU.uRain.value = weather.rain;
  puddleU.uTime.value = elapsed;
  puddleU.uNight.value = night;
  puddleU.uSkyTint.value.set(night ? 0.14 : 0.45, night ? 0.18 : 0.65, night ? 0.34 : 0.92);
  puddleU.uLampColor.value.set(1.0, 0.66, 0.28);
  uPatchyOn.value = patchyDryOn ? 1 : 0;

  const heat = computeRoadHeat({ sunY, rain: weather.rain, snow: weather.snow, wetness: weather.wetness, enabled: shimmerOn });
  shimmerU.update(elapsed, heat, night ? 0.1 : 0.44, night ? 0.12 : 0.68, night ? 0.2 : 0.95);
  shimmerU.setCars([
    { x: oncomingCar.position.x, z: oncomingCar.position.z, radius: 2.3, r: 0.25, g: 0.55, b: 0.98, strength: 0.92 },
    { x: leadCar.position.x, z: leadCar.position.z, radius: 2.4, r: 0.95, g: 0.26, b: 0.20, strength: 0.95 },
  ]);

  const conesVisible = litRainOn && night > 0.2;
  for (const m of hlCones) m.visible = conesVisible;
  weatherSys.drive({ rain: weather.rain, snow: weather.snow, wetness: weather.wetness, cover: weather.cover });
  weatherSys.setHeadlightCones([], { gain: 0 });
  beamRain.update(
    dt,
    conesVisible && weather.rain > 0.05
      ? { x: demoCones[1].x, y: demoCones[1].y, z: demoCones[1].z, dx: demoCones[1].dx, dy: demoCones[1].dy, dz: demoCones[1].dz, r: demoCones[1].r, g: demoCones[1].g, b: demoCones[1].b, strength: 1.2 }
      : null,
    { rain: weather.rain, night, gain: conesVisible ? Math.max(0.4, weather.rain) * night * 1.2 : 0, heightPx: renderer.domElement.height || 720, fovDeg: camera.fov || 55 },
  );
  weatherSys.update(dt, tmpPos, 1.3, 0.35, { night });

  dustTimer += dt * 16;
  while (dustTimer > 1) {
    dustTimer--;
    dustSys.emit({
      x: (Math.random() - 0.5) * 9.0, y: 0.3 + Math.random() * 1.9, z: 10 - Math.random() * 28,
      vx: 0.3 + (Math.random() - 0.5) * 0.4, vy: 0.04 + Math.random() * 0.12, vz: (Math.random() - 0.5) * 0.3,
      gravity: 0, drag: 0.4, life: 2.2, sizeStart: 0.18, sizeEnd: 0.48, colorStart: 0xc8c0b4, colorEnd: 0x807c76, alpha: 0.24,
    });
  }
  dustSys.setHeadlightCones(conesVisible ? demoCones : [], { gain: night * 0.9, fog: 0.08 });
  dustSys.update(dt, 0.3, 0.1);

  seeU.update(cutEnabled, playerBeacon.position, camera.position, false, 0);

  const fwLvl = fireworksLevel(hour);
  const fwCycle = (elapsed * 0.9) % 1;
  fwMat.opacity = showFireworks ? fwLvl * (1 - fwCycle) * 0.85 : 0;
  fwMesh.scale.setScalar(0.5 + fwCycle * 2.4);
  const col = FIREWORKS_COLOURS[Math.floor(elapsed * 0.9) % FIREWORKS_COLOURS.length];
  fwMat.color.setRGB(col[0], col[1], col[2]);

  renderer.info.reset();
  renderer.render(scene, camera);
  if (frames % 15 === 1) {
    lab.setStats(`${fpsEma.toFixed(0)} fps · ${renderer.info.render.drawCalls} draws · heat ${heat.toFixed(2)} · wet ${weather.wetness.toFixed(2)} · rain ${weather.rain.toFixed(2)}`);
  }
}
requestAnimationFrame(frame);
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: info.backendName, frames, mode, hour, heat: shimmerU.uHeat.value, wet: weather.wetness, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles }),
  lab,
};
