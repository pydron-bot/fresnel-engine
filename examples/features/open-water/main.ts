/**
 * Feature showcase: Open Water Pro (`examples/features/open-water/main.ts`).
 *
 * Four plain benchmark scenes matching the Job 73 evaluation matrix:
 *   - `sea`        — Open sea from above (FFT waves, broken GGX glints, storm streaks, horizon blend)
 *   - `island`     — Small island with beach, coastal boulders, harbour quay, clear refracted shallows & spray
 *   - `boat`       — Moving launch with open dry cockpit, 8 synced buoys, raised Kelvin V-wake & 256/512 GPU floaters
 *   - `underwater` — Reef floor with chromatic caustics, Snell's window, light shafts, marine snow & split/drops
 *
 * URL params:
 *   `?scene=sea|island|boat|underwater`, `?mode=new|old`, `?time=noon|lowsun|storm|night`,
 *   `?state=0..1`, `?cam=default|hero|low|split|drops|top`, `?t=seconds`, `?freeze=0|1`,
 *   `?tier=phone|low|medium|high|ultra`, `?backend=webgpu|webgl`.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  clamp, dot, float, Fn, max, mix, normalize, normalWorld, positionLocal, positionWorld, pow, screenUV, sin, smoothstep, texture, uniform, vec2, vec3,
} from 'three/tsl';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { BuoyantHull, LIFEBOAT_HULL } from '../../../src/physics/buoyantHull';
import {
  OpenWaterPro,
  ShoreSprayEmitter,
  WATER_TYPES,
  applySideBounceCaustics,
  applySubmergedCaustics,
  applyWetRockAlbedo,
  applyWetShoreAlbedo,
  type CurlingWaveArc,
  type KelvinBoatInput,
  type OpenWaterTier,
  type SprayBarrier,
  type WaterTypeName,
} from '../../../src/experimental/openWaterPro';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

type SceneKind = 'sea' | 'island' | 'boat' | 'underwater';
type TimeOfDay = 'noon' | 'lowsun' | 'storm' | 'night';
type CamPreset = 'default' | 'hero' | 'low' | 'split' | 'drops' | 'top' | 'curl';

const params = new URLSearchParams(location.search);
const tier = tierFromUrlOrDevice() as OpenWaterTier;
const phone = tier === 'phone' || tier === 'low';
const modeNew = params.get('mode') !== 'old';

const rawScene = params.get('scene');
const SCENE_KIND: SceneKind =
  rawScene === 'island' ? 'island'
    : rawScene === 'boat' ? 'boat'
      : rawScene === 'underwater' ? 'underwater'
        : 'sea';

const rawTime = params.get('time');
const initTod: TimeOfDay =
  rawTime === 'lowsun' ? 'lowsun'
    : rawTime === 'storm' ? 'storm'
      : rawTime === 'night' ? 'night'
        : 'noon';

const rawCam = params.get('cam');
const initCam: CamPreset =
  rawCam === 'hero' || rawCam === 'low' || rawCam === 'split' || rawCam === 'drops' || rawCam === 'top' || rawCam === 'curl'
    ? rawCam
    : 'default';

const initStateParam = params.get('state');
const windMsParam = params.get('windMs');
const windMsToState = (ms: number): number => THREE.MathUtils.clamp(ms <= 0 ? 0 : ms / 25.0, 0, 1);
let seaState = windMsParam !== null
  ? windMsToState(parseFloat(windMsParam) || 0)
  : initStateParam !== null
    ? THREE.MathUtils.clamp(parseFloat(initStateParam) || 0, 0, 1)
    : (initTod === 'storm' ? 0.88 : SCENE_KIND === 'boat' ? 0.42 : SCENE_KIND === 'island' ? 0.34 : 0.45);
const knotsParam = params.get('knots');
const boatKnots = knotsParam !== null ? Math.max(1, Math.min(45, parseFloat(knotsParam) || 22)) : 22.35;
const boatStraight = params.get('straight') === '1';
const rawShow = params.get('show');
const diagShow: 'all' | 'foam' | 'glitter' = rawShow === 'foam' ? 'foam' : rawShow === 'glitter' ? 'glitter' : 'all';
const rawRefl = params.get('refl');
const reflMode: 'sky' | 'ssr' | 'planar' = rawRefl === 'planar' ? 'planar' : rawRefl === 'ssr' ? 'ssr' : 'sky';
const rawWaterType = params.get('waterType');
const initWaterType: WaterTypeName =
  rawWaterType === 'openOcean' || rawWaterType === 'murkyCoast' || rawWaterType === 'harbour' ? rawWaterType : 'lagoon';
const initWaveH = params.get('waveH') !== null ? Math.max(0.1, Math.min(10, parseFloat(params.get('waveH')!) || 2.2)) : null;
const initSwellDir = params.get('swellDir') !== null ? parseFloat(params.get('swellDir')!) || 32 : 32;
let tod: TimeOfDay = initTod;
let frozen = params.get('freeze') === '1';
const startSimTime = params.get('t') !== null ? parseFloat(params.get('t')!) || 0 : 8.5;

const load = startLoading('open-water', [STAGE.renderer, STAGE.assets, STAGE.scene, STAGE.shaders]);
await load.step('renderer');

const info = await gpu.createGpuRenderer({
  forceWebGL: backendFromUrl() === 'webgl',
  onFatal: load.fail,
});
const renderer = info.renderer;
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, phone ? 1.25 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
// ---- Shared uniforms driving seabed/sand/rock wet darkening & caustics
renderer.shadowMap.enabled = !phone;
renderer.shadowMap.autoUpdate = false; // WebGL2 fallback (Three r186 WebGPU reads sun.shadow.autoUpdate!)
renderer.domElement.addEventListener('webglcontextrestored', () => {
  renderer.shadowMap.needsUpdate = true;
  sun.shadow.needsUpdate = true;
});
const isWebGPU = Boolean((renderer as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend?.isWebGPUBackend);
if (isWebGPU) {
  try {
    (renderer as unknown as { trackTimestamp?: boolean }).trackTimestamp = true;
  } catch { /* unsupported browser */ }
}
document.body.appendChild(renderer.domElement);
renderer.setSize(innerWidth, innerHeight, false);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.15, 2200);
scene.add(camera); // required so camera-attached waterline split & surfacing lens drops render
const underFog = new THREE.FogExp2(0x094d5c, 0.044);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxDistance = 260;
controls.minDistance = 1.2;

// ---- Shared uniforms driving seabed/sand/rock wet darkening & caustics
const uWaterTime = uniform(startSimTime);
const uWaterState = uniform(seaState);
const uCausticGain = uniform(1.0);
const uSunDir = uniform(new THREE.Vector3(-0.48, 0.68, -0.55).normalize());
const uSunColor = uniform(new THREE.Color(1.0, 0.96, 0.88));
const uSkyZenith = uniform(new THREE.Color(0x1e60a8));
const uSkyHorizon = uniform(new THREE.Color(0xa6cde8));
const uSunGlow = uniform(new THREE.Color(1.0, 0.94, 0.78));
const uCloudAmt = uniform(0.38);

// ---- Shared procedural sky + clouds function (reused by dome AND water reflections fallback!)
const evalSkyWithClouds = (d: any) => {
  const h = clamp(d.y, 0.0, 1.0);
  const sky = mix(uSkyHorizon, uSkyZenith, pow(h, 0.52)).toVar();
  // Multi-octave organic cumulus cloud wisps (no oval blobs)
  const uvC = d.xz.div(max(d.y, float(0.12))).mul(0.62);
  const w1 = sin(uvC.x.mul(1.3).add(uvC.y.mul(0.9))).mul(0.55);
  const w2 = sin(uvC.y.mul(2.1).sub(uvC.x.mul(1.4))).mul(0.45);
  const px = uvC.x.add(w2.mul(0.55));
  const py = uvC.y.add(w1.mul(0.55));
  const n1 = sin(px.mul(1.7).add(w1)).add(sin(py.mul(2.3).sub(w2))).mul(0.24).add(0.46);
  const n2 = sin(px.mul(4.1).add(py.mul(3.3))).mul(0.16).add(sin(px.mul(8.2).sub(py.mul(6.7))).mul(0.08));
  const cd = smoothstep(float(0.92).sub(uCloudAmt.mul(0.68)), float(0.96), n1.add(n2)).mul(smoothstep(0.04, 0.24, d.y));
  const cloudLit = mix(uSkyHorizon.mul(0.70), mix(uSunGlow, vec3(0.98, 0.99, 1.0), 0.62), smoothstep(0.18, 0.78, n1.add(n2.mul(0.5))));
  sky.assign(mix(sky, cloudLit, cd.mul(0.68)));
  const mu = max(dot(d, uSunDir), 0.0);
  const disc = pow(mu, 420.0).mul(3.6).add(pow(mu, 14.0).mul(0.32));
  return sky.add(uSunGlow.mul(disc));
};
const skyGeo = new THREE.SphereGeometry(1800, 32, 16);
const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
skyMat.lights = false;
skyMat.colorNode = Fn(() => evalSkyWithClouds(normalize(positionLocal)))();
const skyMesh = new THREE.Mesh(skyGeo, skyMat);
skyMesh.renderOrder = -10;
scene.add(skyMesh);

const sun = new THREE.DirectionalLight(0xfff1d6, 2.9);
sun.castShadow = !phone;
sun.shadow.autoUpdate = false; // Three r186 WebGPURenderer checks light.shadow.autoUpdate/needsUpdate!
sun.shadow.needsUpdate = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -65;
sun.shadow.camera.right = 65;
sun.shadow.camera.top = 65;
sun.shadow.camera.bottom = -65;
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 260;
const hemi = new THREE.HemisphereLight(0x9fcfff, 0x3b4e5a, 1.05);
scene.add(sun, hemi);

// ---- Scene-specific bathymetry (`depthAt`: metres underwater > 0, land < 0)
const BOULDERS: { x: number; z: number; rx: number; ry: number; rz: number; rot: number }[] = [
  { x: 18, z: 12, rx: 3.4, ry: 2.3, rz: 2.8, rot: 0.4 },
  { x: 23, z: 6, rx: 2.2, ry: 1.6, rz: 2.1, rot: 1.2 },
  { x: 14, z: 20, rx: 2.6, ry: 1.8, rz: 2.2, rot: 2.1 },
  { x: -16, z: 18, rx: 3.1, ry: 2.1, rz: 2.4, rot: 0.7 },
  { x: -22, z: 11, rx: 2.5, ry: 1.7, rz: 2.3, rot: 1.9 },
  { x: -6, z: 24, rx: 2.8, ry: 1.5, rz: 2.1, rot: 2.8 },
  { x: 28, z: -2, rx: 2.1, ry: 1.4, rz: 1.9, rot: 0.2 },
  { x: -26, z: -8, rx: 2.9, ry: 1.9, rz: 2.5, rot: 1.4 },
  { x: 6, z: 26, rx: 1.9, ry: 1.2, rz: 1.7, rot: 0.9 },
  { x: -12, z: -22, rx: 3.2, ry: 2.4, rz: 2.9, rot: 2.5 },
];

function islandElev(x: number, z: number): number {
  const r = Math.hypot(x * 0.92, z * 1.08);
  const wobble = Math.sin(x * 0.14 + 0.5) * 2.2 + Math.cos(z * 0.16 - 0.3) * 1.8;
  const dist = r + wobble;
  // Smooth sloping volcanic beach going down into shallow reef shelf (`-5.5 m` deep around `r = 45 m`).
  if (dist < 14) return 4.6 * (1 - dist / 14) ** 1.35 + 1.1;
  if (dist < 26) return 1.1 - ((dist - 14) / 12) * 1.85;
  if (dist < 52) return -0.75 - ((dist - 26) / 26) * 5.2;
  return -6.0 - Math.min(18, (dist - 52) * 0.32);
}

function reefElev(x: number, z: number): number {
  const ridge = Math.sin(x * 0.11) * Math.cos(z * 0.1) * 1.6 + Math.sin(x * 0.25 + z * 0.19) * 0.65;
  const bowl = Math.min(1, Math.hypot(x, z) / 55);
  return -5.8 + ridge * 0.85 - bowl * 3.0;
}

const depthAt = (x: number, z: number): number => {
  if (SCENE_KIND === 'island') return -islandElev(x, z);
  if (SCENE_KIND === 'underwater') return -reefElev(x, z);
  return 22;
};

const shelterAt = (x: number, z: number): number => {
  if (SCENE_KIND !== 'island') return 1;
  // Leeward gentle cove behind the quay (-X/-Z corner slightly calmer).
  return x < -8 && z < -4 ? 0.58 : 1.0;
};

const collarAt = (x: number, z: number): number => {
  if (SCENE_KIND !== 'island') return 0;
  let c = 0;
  for (const b of BOULDERS) {
    const d = Math.hypot(x - b.x, z - b.z) - Math.max(b.rx, b.rz);
    if (d < 3.4) c = Math.max(c, THREE.MathUtils.clamp(1 - d / 3.4, 0, 1));
  }
  // Harbour quay pilings line near x = -28..0, z = -18..-14
  if (x > -31 && x < -11 && z > -22 && z < -11) c = Math.max(c, 0.72);
  return c;
};

const barriers: SprayBarrier[] = [];
const curlingArcs: CurlingWaveArc[] = [];
if (SCENE_KIND === 'island') {
  for (const b of BOULDERS) {
    const len = Math.hypot(b.x, b.z) || 1;
    barriers.push({ x: b.x + (b.x / len) * b.rx * 0.85, z: b.z + (b.z / len) * b.rz * 0.85, nx: b.x / len, nz: b.z / len, height: 0.4, width: b.rx * 1.4 });
  }
  barriers.push({ x: -21, z: -20, nx: 0, nz: -1, height: 0.5, width: 14 });
  // Note (Job 80 honest verdict): detached rigid curl-shell meshes read like floating glass arcs
  // side-on at 1.5 m, so leave curlingArcs empty on the island showcase and keep continuous sea-mesh surf.
}

await load.step('assets');

// ---- Build OpenWaterPro (or baseline StormSea when `?mode=old`)
// Analytical quay shadow mask: drops caustics strictly to 0 under the stone quay & deck overhang along sunDir.
const quaySunLitMask = (worldXZ: any, depth: any, sunDir: any): any => {
  const sx = worldXZ.x.add(sunDir.x.mul(max(depth, float(0)).add(2.0)).div(max(sunDir.y, float(0.18))));
  const sz = worldXZ.y.add(sunDir.z.mul(max(depth, float(0)).add(2.0)).div(max(sunDir.y, float(0.18))));
  const inX = smoothstep(-32.2, -30.2, sx).mul(float(1).sub(smoothstep(-11.8, -9.8, sx)));
  const inZ = smoothstep(-22.2, -20.2, sz).mul(float(1).sub(smoothstep(-11.8, -9.8, sz)));
  return float(1).sub(inX.mul(inZ));
};
const activeLitMask = SCENE_KIND === 'island' ? quaySunLitMask : undefined;

const refractRT =
  modeNew && isWebGPU && (SCENE_KIND === 'island' || SCENE_KIND === 'underwater')
    ? new THREE.RenderTarget(
        Math.max(320, Math.round(innerWidth * (tier === 'ultra' ? 1.0 : 0.5))),
        Math.max(180, Math.round(innerHeight * (tier === 'ultra' ? 1.0 : 0.5))),
        { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.HalfFloatType },
      )
    : null;

// Live scene-color target rendered ONLY while surfacing lens droplets are wet (zero GPU cost when dry!).
const lensRT =
  modeNew && isWebGPU && SCENE_KIND === 'underwater'
    ? new THREE.RenderTarget(
        Math.max(320, Math.round(innerWidth * 0.65)),
        Math.max(180, Math.round(innerHeight * 0.65)),
        { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.HalfFloatType },
      )
    : null;

// 1/3-resolution reflection target (shared by SSR screen-space march OR calm-water planar mirror!).
const reflRT =
  modeNew && !phone && isWebGPU && (reflMode === 'ssr' || reflMode === 'planar') && SCENE_KIND !== 'underwater'
    ? new THREE.RenderTarget(
        Math.max(240, Math.round(innerWidth / 3)),
        Math.max(135, Math.round(innerHeight / 3)),
        { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.HalfFloatType },
      )
    : null;
const reflCam = new THREE.PerspectiveCamera();

const uReflActive = uniform(reflRT ? 1.0 : 0.0);
const skyReflectOverride = modeNew
  ? (ctx: { R: any; eyeDist: any; Nn: any; defaultSky: any }) => {
      const rDir = normalize(vec3(ctx.R.x, max(ctx.R.y, float(0.015)), ctx.R.z));
      const cloudSky = evalSkyWithClouds(rDir).toVar();
      if (!reflRT) return cloudSky;
      const rNode = texture(reflRT.texture, vec2(0));
      if (reflMode === 'planar') {
        // 1/3-res true mirrored planar reflection clipped at y = 0.06 so underwater sand NEVER bleeds into the mirror.
        const pUv = clamp(vec2(screenUV.x, float(1.0).sub(screenUV.y)).add(vec2(ctx.Nn.x, ctx.Nn.z).mul(0.028)), vec2(0.004, 0.004), vec2(0.996, 0.996));
        const pCol = rNode.sample(pUv).level(float(0));
        const distMask = float(1).sub(smoothstep(46, 92, ctx.eyeDist));
        return mix(cloudSky, pCol.rgb, uReflActive.mul(distMask).mul(clamp(pCol.a, 0, 1)).mul(0.90));
      }
      // Lightweight 6-step screen-space raymarch fallback to sky with clouds on misses/screen edges!
      const sUvBase = vec2(screenUV.x, max(float(0.02), float(1.0).sub(screenUV.y))).toVar();
      const sStep = vec2(ctx.Nn.x.mul(0.04), ctx.R.y.mul(-0.085).sub(0.035));
      const sCol = vec3(0).toVar();
      let wSum = 0;
      for (let k = 1; k <= 6; k++) {
        const uvK = clamp(sUvBase.add(sStep.mul(k * 0.55)), vec2(0.004, 0.004), vec2(0.996, 0.996));
        const w = 1.0 / (k + 0.5);
        sCol.addAssign(rNode.sample(uvK).level(float(0)).rgb.mul(w));
        wSum += w;
      }
      const avgSsr = sCol.div(wSum);
      const edgeFade = smoothstep(0.0, 0.08, sUvBase.x).mul(float(1).sub(smoothstep(0.92, 1.0, sUvBase.x)))
        .mul(smoothstep(0.0, 0.12, sUvBase.y)).mul(float(1).sub(smoothstep(0.90, 1.0, sUvBase.y)));
      return mix(cloudSky, avgSsr, uReflActive.mul(edgeFade).mul(float(1).sub(smoothstep(120, 380, ctx.eyeDist))).mul(0.82));
    }
  : undefined;

const water = new OpenWaterPro(renderer, {
  tier,
  baselineOnly: !modeNew,
  windAngle: initSwellDir,
  level: 0,
  softShore: SCENE_KIND === 'island',
  clipLand: true,
  depthAt,
  shelterAt,
  collarAt,
  barriers,
  curlingArcs,
  waterType: initWaterType,
  skyReflectOverride,
  kelvinWake: SCENE_KIND === 'boat',
  hullCutout: SCENE_KIND === 'boat',
  floaterCount: SCENE_KIND === 'boat' ? (modeNew && !(boatStraight && seaState === 0) ? (tier === 'ultra' ? 512 : tier === 'high' ? 256 : 32) : 0) : 0,
  floaterCenter: [0, 0],
  allowFloaterAt: (x, z) => Math.hypot(x, z) > 10 && Math.hypot(x, z) < 115,
  refractTex: refractRT?.texture ?? null,
  lensBgTex: lensRT?.texture ?? null,
  sunLitMask: activeLitMask,
  underwater: modeNew,
});
if (initWaveH !== null) water.setEnvironment({ waveHeight: initWaveH }, 0);
water.sea.setDebugLayer(diagShow);
scene.add(water.group);
water.attachCamera(camera);

// ---- Scene Props (Island / Quay / Seabed / Boat / Buoys / Underwater Reef)
await load.step('scene');
const worldGroup = new THREE.Group();
const dryOnlyGroup = new THREE.Group(); // hidden during refractRT pass so island stays well under 105 draws!
scene.add(worldGroup);
worldGroup.add(dryOnlyGroup);

const rockMats: THREE.MeshStandardNodeMaterial[] = [];
const makeTerrainMat = (isReef = false): THREE.MeshStandardNodeMaterial => {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0.02 });
  const baseSand = isReef ? vec3(0.56, 0.58, 0.48) : vec3(0.76, 0.67, 0.49);
  const grass = vec3(0.24, 0.42, 0.21);
  const rock = vec3(0.38, 0.37, 0.35);
  const elev = positionWorld.y;
  const sandToGrass = smoothstep(1.6, 3.2, elev);
  const rockBand = smoothstep(3.4, 5.2, elev);
  let col = mix(mix(baseSand, grass, sandToGrass), rock, rockBand);
  let rgh = float(0.88);
  if (modeNew && !isReef) {
    const wet = applyWetShoreAlbedo(col, rgh, elev, vec2(positionWorld.x, positionWorld.z), uWaterTime, uWaterState, 0);
    col = wet.color;
    rgh = wet.roughness;
  }
  if (modeNew) {
    const litM = activeLitMask ? activeLitMask(vec2(positionWorld.x, positionWorld.z), max(float(0), positionWorld.y.negate()), uSunDir) : undefined;
    col = applySubmergedCaustics(col, positionWorld, 0, uWaterTime, uSunDir, uSunColor, isReef ? 1.15 : 0.95, litM).sub(col).mul(uCausticGain).add(col);
  }
  m.colorNode = col;
  m.roughnessNode = rgh;
  rockMats.push(m);
  return m;
};

const makeRockGeo = (seed = 0): THREE.BufferGeometry => {
  const g = new THREE.SphereGeometry(1, 20, 14);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const n1 = Math.sin(x * 3.1 + seed) * Math.cos(y * 2.9 - seed * 0.7) * Math.sin(z * 3.3 + seed * 0.4);
    const n2 = Math.cos(x * 6.7 - z * 5.2 + seed * 1.3) * 0.45;
    const flatBottom = y < -0.25 ? 0.72 : 1.0;
    const r = 1.0 + (n1 * 0.20 + n2 * 0.08);
    pos.setXYZ(i, x * r, y * r * flatBottom * 0.80, z * r);
  }
  g.computeVertexNormals();
  return g;
};

const makeKelpGeo = (height = 2.4): THREE.BufferGeometry => {
  const g = new THREE.PlaneGeometry(0.46, height, 1, 7);
  g.translate(0, height * 0.5, 0);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / height;
    const taper = 1.0 - t * 0.78;
    const waveX = Math.sin(t * 4.5) * 0.14 * t;
    const waveZ = Math.cos(t * 5.5) * 0.10 * t;
    pos.setXYZ(i, pos.getX(i) * taper + waveX, pos.getY(i), waveZ);
  }
  g.computeVertexNormals();
  return g;
};

const makeKelpMat = (): THREE.MeshStandardNodeMaterial => {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.84, metalness: 0.0, side: THREE.DoubleSide });
  m.colorNode = mix(vec3(0.11, 0.28, 0.17), vec3(0.22, 0.50, 0.26), smoothstep(0.0, 2.5, positionLocal.y));
  m.positionNode = positionLocal.add(vec3(sin(uWaterTime.mul(1.15).add(positionWorld.x.mul(0.35)).add(positionLocal.y.mul(0.9))).mul(0.16).mul(smoothstep(0.0, 2.2, positionLocal.y)), float(0), float(0)));
  return m;
};

const makeBoulderMat = (submerged = false): THREE.MeshStandardNodeMaterial => {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.90, metalness: 0.0 });
  const grain = sin(positionWorld.x.mul(2.3).add(positionWorld.z.mul(1.9))).mul(0.05)
    .add(sin(positionWorld.y.mul(4.1).sub(positionWorld.x.mul(1.7))).mul(0.04));
  let col = vec3(0.38, 0.36, 0.33).add(vec3(grain, grain, grain.mul(0.9)));
  let rgh = float(0.88);
  if (modeNew && !submerged) {
    const wet = applyWetRockAlbedo(col, rgh, positionWorld.y, uWaterState, 0);
    col = wet.color;
    rgh = wet.roughness;
    const litM = activeLitMask ? activeLitMask(vec2(positionWorld.x, positionWorld.z), max(float(0), positionWorld.y.negate()), uSunDir) : undefined;
    col = applySubmergedCaustics(col, positionWorld, 0, uWaterTime, uSunDir, uSunColor, 0.78, litM).sub(col).mul(uCausticGain).add(col);
    col = applySideBounceCaustics(col, positionWorld, normalWorld, 0, uWaterTime, uSunDir, uSunColor, 0.65, 1.15, litM);
  } else if (modeNew && submerged) {
    col = mix(col, vec3(0.20, 0.32, 0.24), smoothstep(-0.2, 1.0, sin(positionWorld.x.mul(0.9).add(positionWorld.z.mul(0.7)))));
    col = applySubmergedCaustics(col, positionWorld, 0, uWaterTime, uSunDir, uSunColor, 1.05).sub(col).mul(uCausticGain).add(col);
  }
  m.colorNode = col;
  m.roughnessNode = rgh;
  rockMats.push(m);
  return m;
};

const quayLampPositions: THREE.Vector3[] = [];
const quayPointLights: THREE.PointLight[] = [];
if (SCENE_KIND === 'island') {
  const gGeo = new THREE.PlaneGeometry(180, 180, 112, 112);
  gGeo.rotateX(-Math.PI / 2);
  const pos = gGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, islandElev(pos.getX(i), pos.getZ(i)));
  gGeo.computeVertexNormals();
  const terrain = new THREE.Mesh(gGeo, makeTerrainMat(false));
  terrain.receiveShadow = true;
  terrain.castShadow = !phone;
  worldGroup.add(terrain);

  // Coastal craggy granite boulders
  const bMat = makeBoulderMat(false);
  const bGeoA = makeRockGeo(1.1);
  const bGeoB = makeRockGeo(4.7);
  for (let i = 0; i < BOULDERS.length; i++) {
    const b = BOULDERS[i];
    const mesh = new THREE.Mesh(i % 2 === 0 ? bGeoA : bGeoB, bMat);
    mesh.position.set(b.x, Math.max(-0.5, islandElev(b.x, b.z)) + b.ry * 0.22, b.z);
    mesh.scale.set(b.rx, b.ry, b.rz);
    mesh.rotation.set(b.rot * 0.2, b.rot, 0);
    mesh.castShadow = !phone;
    mesh.receiveShadow = true;
    worldGroup.add(mesh);
  }

  // Stone harbour quay + cap coping + mooring bollards + wooden pilings + warm lanterns
  const quay = new THREE.Mesh(new THREE.BoxGeometry(18, 2.8, 7), bMat);
  quay.position.set(-21, 0.6, -16);
  quay.castShadow = !phone;
  quay.receiveShadow = true;
  worldGroup.add(quay);
  const deckCap = new THREE.Mesh(new THREE.BoxGeometry(18.5, 0.28, 7.5), new THREE.MeshStandardMaterial({ color: 0x6f675b, roughness: 0.9 }));
  deckCap.position.set(-21, 2.08, -16);
  deckCap.receiveShadow = true;
  dryOnlyGroup.add(deckCap);
  const bollardGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.55, 8);
  const bollardMat = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.55, metalness: 0.55 });
  for (const bx of [-27.5, -21, -14.5]) {
    const bol = new THREE.Mesh(bollardGeo, bollardMat);
    bol.position.set(bx, 2.45, -18.8);
    dryOnlyGroup.add(bol);
  }

  const pileMat = new THREE.MeshStandardMaterial({ color: 0x4b3826, roughness: 0.92 });
  const pileGeo = new THREE.CylinderGeometry(0.28, 0.31, 4.4, 8);
  for (let i = 0; i < 6; i++) {
    const p = new THREE.Mesh(pileGeo, pileMat);
    p.position.set(-28 + i * 2.8, 0.2, -19.8);
    p.castShadow = !phone;
    worldGroup.add(p);
  }
  const lampPostGeo = new THREE.CylinderGeometry(0.08, 0.1, 3.2, 6);
  const bulbGeo = new THREE.SphereGeometry(0.22, 8, 8);
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd58f });
  for (const lx of [-26, -16]) {
    const post = new THREE.Mesh(lampPostGeo, new THREE.MeshStandardMaterial({ color: 0x222831, metalness: 0.7, roughness: 0.4 }));
    post.position.set(lx, 3.6, -18.5);
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set(lx, 5.2, -18.5);
    dryOnlyGroup.add(post, bulb);
    quayLampPositions.push(new THREE.Vector3(lx, 5.2, -18.5));
    const pl = new THREE.PointLight(0xffb85f, 0, 22, 1.5);
    pl.position.set(lx, 5.1, -18.5);
    worldGroup.add(pl);
    quayPointLights.push(pl);
  }

  // Seabed swaying kelp ribbons visible through clear turquoise water
  const kelpGeo = makeKelpGeo(2.0);
  const kelpMat = makeKelpMat();
  const kelp = new THREE.InstancedMesh(kelpGeo, kelpMat, 90);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 90; i++) {
    const ang = (i / 90) * Math.PI * 2 + (i % 5) * 0.2;
    const r = 24 + (i % 13) * 1.4;
    const kx = Math.cos(ang) * r, kz = Math.sin(ang) * r;
    dummy.position.set(kx, islandElev(kx, kz), kz);
    dummy.rotation.set(0, ang, (i % 3 - 1) * 0.15);
    dummy.scale.setScalar(0.65 + (i % 4) * 0.25);
    dummy.updateMatrix();
    kelp.setMatrixAt(i, dummy.matrix);
  }
  kelp.instanceMatrix.needsUpdate = true;
  worldGroup.add(kelp);

  // Multi-tier coastal pines on top of the island
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4028, roughness: 0.95 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x2d5a34, roughness: 0.88 });
  for (let i = 0; i < 7; i++) {
    const tx = Math.cos(i * 1.1) * (4 + (i % 3) * 2.5);
    const tz = Math.sin(i * 1.3) * (4 + (i % 2) * 3.0);
    const ty = islandElev(tx, tz);
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.30, 4.2, 7), trunkMat);
    t.position.set(tx, ty + 2.0, tz);
    t.castShadow = !phone;
    dryOnlyGroup.add(t);
    for (let k = 0; k < 3; k++) {
      const tierCone = new THREE.Mesh(new THREE.ConeGeometry((2.1 - k * 0.45) + (i % 2) * 0.25, 2.6, 8), leafMat);
      tierCone.position.set(tx, ty + 3.4 + k * 1.45, tz);
      tierCone.castShadow = !phone;
      dryOnlyGroup.add(tierCone);
    }
  }
  if (params.get('testBoatShadow') === '1') {
    const testHull = new THREE.Mesh(new THREE.BoxGeometry(5.5, 2.2, 2.2), new THREE.MeshStandardMaterial({ color: 0xd94826, roughness: 0.4 }));
    testHull.position.set(-24, 3.6, -19.2);
    testHull.castShadow = !phone;
    testHull.name = 'test-boat-shadow';
    dryOnlyGroup.add(testHull);
    (window as unknown as { setTestBoatX?: (x: number, rebake: boolean) => void }).setTestBoatX = (x: number, rebake: boolean) => {
      testHull.position.x = x;
      if (rebake) {
        renderer.shadowMap.needsUpdate = true;
        sun.shadow.needsUpdate = true;
      }
      renderOnce(0);
    };
  }
}

if (SCENE_KIND === 'underwater') {
  const rGeo = new THREE.PlaneGeometry(160, 160, 96, 96);
  rGeo.rotateX(-Math.PI / 2);
  const pos = rGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, reefElev(pos.getX(i), pos.getZ(i)));
  rGeo.computeVertexNormals();
  const floor = new THREE.Mesh(rGeo, makeTerrainMat(true));
  floor.receiveShadow = true;
  worldGroup.add(floor);

  const bMat = makeBoulderMat(true);
  const bGeoA = makeRockGeo(2.3);
  const bGeoB = makeRockGeo(7.1);
  for (let i = 0; i < 18; i++) {
    const ang = (i / 18) * Math.PI * 2;
    const dist = 6 + (i % 4) * 5.2;
    const bx = Math.cos(ang) * dist, bz = Math.sin(ang) * dist;
    const rock = new THREE.Mesh(i % 2 === 0 ? bGeoA : bGeoB, bMat);
    rock.position.set(bx, reefElev(bx, bz) + 0.55, bz);
    rock.scale.set(1.4 + (i % 3) * 0.7, 1.0 + (i % 4) * 0.45, 1.3 + (i % 2) * 0.8);
    rock.rotation.y = i * 0.7;
    worldGroup.add(rock);
  }

  // Tall swaying kelp ribbons & coral accents
  const kelpGeo = makeKelpGeo(3.6);
  const kelpMat = makeKelpMat();
  const kelp = new THREE.InstancedMesh(kelpGeo, kelpMat, 120);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 120; i++) {
    const ang = i * 2.39996;
    const r = 3.5 + Math.sqrt(i) * 2.8;
    const kx = Math.cos(ang) * r, kz = Math.sin(ang) * r;
    dummy.position.set(kx, reefElev(kx, kz), kz);
    dummy.rotation.set(0, ang, (i % 5 - 2) * 0.08);
    dummy.scale.setScalar(0.7 + (i % 4) * 0.25);
    dummy.updateMatrix();
    kelp.setMatrixAt(i, dummy.matrix);
  }
  kelp.instanceMatrix.needsUpdate = true;
  worldGroup.add(kelp);

  const coralMat = new THREE.MeshStandardMaterial({ color: 0xe76f51, roughness: 0.82 });
  for (let i = 0; i < 10; i++) {
    const cx = Math.cos(i * 0.7) * (5 + (i % 3) * 3.5);
    const cz = Math.sin(i * 0.7) * (5 + (i % 3) * 3.5) - 6;
    const c = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65 + (i % 3) * 0.25, 0), coralMat);
    c.position.set(cx, reefElev(cx, cz) + 0.5, cz);
    worldGroup.add(c);
  }
}

// ---- Stylized rescue/patrol boat with dry open cockpit + 8 buoys (`boat` scene)
const boatGroup = new THREE.Group();
const buoys: { mesh: THREE.Group; x: number; z: number }[] = [];
const boatPose: KelvinBoatInput = { x: 0, z: 0, yaw: 0, speed: boatKnots * 0.514444, length: 9.6, beam: 3.5 };
const boatSample = { height: 0, normal: new THREE.Vector3(0, 1, 0), foam: 0 };
const bowSpray = modeNew && SCENE_KIND === 'boat' ? new ShoreSprayEmitter([], 120) : null;
if (bowSpray) worldGroup.add(bowSpray.mesh);

if (SCENE_KIND === 'boat') {
  // Tapered open-cockpit launch built from hull walls + dry inner deck + wheelhouse (+ upward bounce caustics!)
  const hullMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.36, metalness: 0.12 });
  hullMat.colorNode = modeNew
    ? applySideBounceCaustics(vec3(0.85, 0.28, 0.15), positionWorld, normalWorld, 0, uWaterTime, uSunDir, uSunColor, 0.62, 0.95)
    : vec3(0.85, 0.28, 0.15);
  const deckMat = new THREE.MeshStandardMaterial({ color: 0xe9e6dc, roughness: 0.72, metalness: 0.04 });
  const cabinMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.38, metalness: 0.08 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x183244, roughness: 0.12, metalness: 0.85 });

  // Outer lower hull shell (pointed bow along +Z)
  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, 4.8);
  hullShape.quadraticCurveTo(1.85, 2.2, 1.72, -4.6);
  hullShape.lineTo(-1.72, -4.6);
  hullShape.quadraticCurveTo(-1.85, 2.2, 0, 4.8);
  const hullGeo = new THREE.ExtrudeGeometry(hullShape, { depth: 1.45, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.15, bevelSegments: 2 });
  hullGeo.rotateX(Math.PI * 0.5);
  const hull = new THREE.Mesh(hullGeo, hullMat);
  hull.position.y = 0.72;
  hull.castShadow = !phone;
  hull.receiveShadow = true;
  boatGroup.add(hull);

  // Recessed dry cockpit floor strictly inside the hull cutout
  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.18, 5.2), deckMat);
  deck.position.set(0, 0.35, -1.6);
  deck.receiveShadow = true;
  boatGroup.add(deck);

  // Gunwale side rails around the open cockpit
  const railGeo = new THREE.BoxGeometry(0.24, 0.55, 5.4);
  const railL = new THREE.Mesh(railGeo, cabinMat);
  railL.position.set(-1.48, 0.95, -1.5);
  const railR = new THREE.Mesh(railGeo, cabinMat);
  railR.position.set(1.48, 0.95, -1.5);
  const transom = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.58, 0.25), cabinMat);
  transom.position.set(0, 0.95, -4.2);
  boatGroup.add(railL, railR, transom);

  // Forward wheelhouse cabin + windshield + radar mast
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.45, 2.7), cabinMat);
  cabin.position.set(0, 1.42, 0.85);
  cabin.castShadow = !phone;
  const wind = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.65, 0.22), glassMat);
  wind.position.set(0, 1.78, 2.18);
  wind.rotation.x = -0.25;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 2.2, 8), new THREE.MeshStandardMaterial({ color: 0x333c45, metalness: 0.6 }));
  mast.position.set(0, 3.1, 0.45);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffd166 }));
  beacon.position.set(0, 4.25, 0.45);
  boatGroup.add(cabin, wind, mast, beacon);
  worldGroup.add(boatGroup);

  // 8 navigation buoys arranged around the boat's channel loop
  const buoyBodyGeo = new THREE.CylinderGeometry(0.45, 0.68, 1.5, 10);
  const buoyMastGeo = new THREE.CylinderGeometry(0.05, 0.07, 1.6, 6);
  const buoyColors = [0xd62828, 0xf77f00, 0x2a9d8f, 0xd62828, 0xf4a261, 0x2a9d8f, 0xd62828, 0xf77f00];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const r = i % 2 === 0 ? 31 : 58;
    const bx = Math.cos(a) * r, bz = Math.sin(a) * r;
    const g = new THREE.Group();
    const body = new THREE.Mesh(buoyBodyGeo, new THREE.MeshStandardMaterial({ color: buoyColors[i], roughness: 0.42 }));
    body.position.y = 0.25;
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.51, 0.56, 0.36, 10), new THREE.MeshStandardMaterial({ color: 0xfafafa, roughness: 0.5 }));
    stripe.position.y = 0.65;
    const bm = new THREE.Mesh(buoyMastGeo, new THREE.MeshStandardMaterial({ color: 0x333c45, metalness: 0.5 }));
    bm.position.y = 1.6;
    g.add(body, stripe, bm);
    g.position.set(bx, 0, bz);
    worldGroup.add(g);
    buoys.push({ mesh: g, x: bx, z: bz });
  }
}

// ---- Time-of-day lighting presets (vibrant stylized palette)
function applyTimeOfDay(next: TimeOfDay): void {
  tod = next;
  let dir = new THREE.Vector3(-0.48, 0.68, -0.55);
  let sunCol = new THREE.Color(1.0, 0.96, 0.88);
  let horizon = new THREE.Color(0x9fc9e8);
  let zenith = new THREE.Color(0x16539b);
  let deep = 0x053349;
  let scatter = 0x16968c;
  let bottom = 0xc9b482;
  let cloud = 0.35;
  let rain = 0;

  if (next === 'lowsun') {
    dir.set(-0.82, 0.19, -0.54);
    sunCol.set(1.0, 0.64, 0.32);
    horizon.set(0xe99d6e);
    zenith.set(0x213d6c);
    deep = 0x072638;
    scatter = 0x197b74;
    cloud = 0.42;
  } else if (next === 'storm') {
    dir.set(-0.35, 0.48, -0.8);
    sunCol.set(0.68, 0.78, 0.88);
    horizon.set(0x5d7082);
    zenith.set(0x1f3040);
    deep = 0x09222d;
    scatter = 0x1d5f61;
    cloud = 0.88;
    rain = 0.72;
  } else if (next === 'night') {
    dir.set(0.42, 0.56, -0.72);
    sunCol.set(0.28, 0.38, 0.60);
    horizon.set(0x0c1930);
    zenith.set(0x040914);
    deep = 0x030e19;
    scatter = 0x0c3442;
    cloud = 0.25;
  }

  dir.normalize();
  uSunDir.value.copy(dir);
  uSunColor.value.copy(sunCol);
  uSkyHorizon.value.copy(horizon);
  uSkyZenith.value.copy(zenith);
  uSunGlow.value.copy(sunCol);
  uCloudAmt.value = cloud;

  sun.position.copy(dir).multiplyScalar(120);
  sun.color.copy(sunCol);
  sun.intensity = next === 'night' ? 0.55 : next === 'storm' ? 1.45 : next === 'lowsun' ? 2.6 : 2.95;
  hemi.color.copy(horizon).lerp(zenith, 0.35);
  hemi.intensity = next === 'night' ? 0.32 : next === 'storm' ? 0.85 : 1.08;
  uCausticGain.value = next === 'night' ? 0.0 : next === 'storm' ? 0.20 : next === 'lowsun' ? 0.65 : 1.0;
  for (const pl of quayPointLights) pl.intensity = next === 'night' ? 24 : 0;
  renderer.shadowMap.needsUpdate = true;
  sun.shadow.needsUpdate = true;

  water.sea.setLighting({ sunDir: dir, sunColor: sunCol, horizon, zenith });
  if (SCENE_KIND === 'island') {
    const wp = WATER_TYPES[water.waterType];
    water.sea.setColors(wp.deep, wp.scatter, wp.bottom);
  } else {
    water.sea.setColors(deep, scatter, bottom);
  }
  water.sea.setRain(rain);
  if (SCENE_KIND === 'island' && next === 'night') {
    water.sea.setLamps(quayLampPositions.map((p) => ({ position: p, color: new THREE.Color(1.0, 0.72, 0.35), intensity: 4.5 })));
  } else if (SCENE_KIND === 'boat' && next === 'night') {
    water.sea.setLamps([]);
  } else {
    water.sea.setLamps([]);
    water.sea.setSpot(0, null);
  }
}

function applyCameraPreset(preset: CamPreset): void {
  if (SCENE_KIND === 'sea') {
    if (preset === 'low') { camera.position.set(0, 3.2, 22); controls.target.set(-18, 0.5, -24); }
    else if (preset === 'top') { camera.position.set(0, 56, 38); controls.target.set(0, 0, -10); }
    else { camera.position.set(0, 14, 34); controls.target.set(-14, 0, -28); }
  } else if (SCENE_KIND === 'island') {
    if (preset === 'hero' || preset === 'low') { camera.position.set(36, 4.2, 26); controls.target.set(4, 1.0, 6); }
    else if (preset === 'top') { camera.position.set(-12, 68, 42); controls.target.set(0, 0, 0); }
    else if (preset === 'split') { camera.position.set(31, 0.25, 18); controls.target.set(16, 0.1, 10); }
    else if (preset === 'curl') {
      // Beach 1.5 m side-on view squarely across arc #0 (ang = 0.18, r = 28.5 m) to judge the curling tube profile!
      const ang = 0.18, rad = 28.5;
      const nx = Math.cos(ang), nz = Math.sin(ang);
      const ax = nx * rad, az = nz * rad;
      camera.position.set(ax - nz * 11.5 - nx * 1.2, 1.5, az + nx * 11.5 - nz * 1.2);
      controls.target.set(ax, 0.65, az);
    }
    else { camera.position.set(-40, 11.5, -36); controls.target.set(2, 0.5, 4); }
  } else if (SCENE_KIND === 'boat') {
    const fx = Math.sin(boatPose.yaw), fz = Math.cos(boatPose.yaw);
    const rx = fz, rz = -fx;
    if (preset === 'top') { camera.position.set(boatPose.x - fx * 30, 56, boatPose.z - fz * 30); controls.target.set(boatPose.x - fx * 24, 0, boatPose.z - fz * 24); }
    else if (preset === 'low') { camera.position.set(boatPose.x - fx * 16 + rx * 9, 3.6, boatPose.z - fz * 16 + rz * 9); controls.target.set(boatPose.x, 1.0, boatPose.z); }
    else if (preset === 'hero') { camera.position.set(boatPose.x + fx * 10 + rx * 11, 5.2, boatPose.z + fz * 10 + rz * 11); controls.target.set(boatPose.x - fx * 3, 1.0, boatPose.z - fz * 3); }
    else { camera.position.set(boatPose.x - fx * 26 + rx * 14, 10.5, boatPose.z - fz * 26 + rz * 14); controls.target.set(boatPose.x - fx * 4, 0.6, boatPose.z - fz * 4); }
  } else {
    // Underwater presets — default looks up squarely inside the 48.6° Snell's window + god rays + reef floor!
    if (preset === 'split') { camera.position.set(0, 0.08, 12); controls.target.set(-4, 0.0, -14); }
    else if (preset === 'drops') { camera.position.set(0, 1.9, 14); controls.target.set(-4, 0.4, -14); water.underwater?.drops.trigger(); }
    else { camera.position.set(2.0, -3.2, 16.5); controls.target.set(-0.8, 2.2, -4.0); }
  }
  controls.update();
}

// ---- Update boat pose via real `BuoyantHull` forces + buoys riding `sea + Kelvin wake`!
const buoyantHull = new BuoyantHull({ ...LIFEBOAT_HULL, length: 9.6, beam: 3.5, topSpeed: 24, boostSpeed: 28 });
buoyantHull.place(0, 0, 0, 0);
let simTime = startSimTime;
let hasPrevBoat = false;
let prevBoatX = 0;
let prevBoatZ = 0;
function syncBoatAndBuoys(dt = 1 / 60): void {
  if (SCENE_KIND !== 'boat') return;
  const waveWater = { heightAt: (x: number, z: number) => water.sea.heightAt(x, z, simTime) };
  if (boatStraight) {
    boatPose.x = 0;
    boatPose.z = 0;
    boatPose.yaw = 0;
    buoyantHull.position.set(0, buoyantHull.position.y, 0);
    buoyantHull.yaw = 0;
    if (dt > 0) buoyantHull.update(dt, { throttle: 0, steer: 0 }, waveWater);
    buoyantHull.position.x = 0;
    buoyantHull.position.z = 0;
    buoyantHull.interpolate(1);
    boatGroup.position.set(0, buoyantHull.position.y + 0.08, 0);
    boatGroup.quaternion.copy(buoyantHull.renderQuaternion);
    water.sea.sample(0, 0, boatSample, simTime);
  } else {
    const wRad = THREE.MathUtils.degToRad(water.sea.windAngle);
    const windMs = water.sea.state * 25.0;
    const windVec = { x: Math.cos(wRad) * windMs, z: Math.sin(wRad) * windMs };
    if (dt > 0) {
      // Physical throttle & gentle rudder steer around the buoy channel under live wave/wind forces!
      const throttle = Math.min(1, boatKnots / 26);
      buoyantHull.update(dt, { throttle, steer: 0.24 }, waveWater, windVec);
      buoyantHull.interpolate(1);
    }
    boatPose.x = buoyantHull.position.x;
    boatPose.z = buoyantHull.position.z;
    boatPose.yaw = buoyantHull.yaw;
    boatPose.speed = Math.max(boatKnots * 0.514444, Math.abs(buoyantHull.speed));
    boatGroup.position.set(boatPose.x, buoyantHull.position.y + 0.08, boatPose.z);
    boatGroup.quaternion.copy(buoyantHull.renderQuaternion);
    water.sea.sample(boatPose.x, boatPose.z, boatSample, simTime);
  }

  if (hasPrevBoat) {
    const dx = boatPose.x - prevBoatX;
    const dz = boatPose.z - prevBoatZ;
    camera.position.x += dx;
    camera.position.z += dz;
    controls.target.x += dx;
    controls.target.z += dz;
  }
  prevBoatX = boatPose.x;
  prevBoatZ = boatPose.z;
  hasPrevBoat = true;
  const orthoFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(boatGroup.quaternion).normalize();

  if (tod === 'night') {
    water.sea.setSpot(0, {
      position: new THREE.Vector3(boatPose.x, boatSample.height + 2.5, boatPose.z),
      direction: orthoFwd.clone().add(new THREE.Vector3(0, -0.22, 0)).normalize(),
      color: new THREE.Color(1.0, 0.92, 0.72),
      intensity: 14,
      angle: 34,
      range: 55,
    });
  }

  if (bowSpray) {
    const bowX = boatPose.x + Math.sin(boatPose.yaw) * 4.2;
    const bowZ = boatPose.z + Math.cos(boatPose.yaw) * 4.2;
    const sideX = Math.cos(boatPose.yaw), sideZ = -Math.sin(boatPose.yaw);
    const fx = Math.sin(boatPose.yaw), fz = Math.cos(boatPose.yaw);
    (bowSpray.mesh.material as THREE.MeshBasicMaterial).opacity = 0.16;
    if ((Math.floor(simTime * 30) % 3) === 0) {
      bowSpray.burst(bowX + sideX * 1.25, boatSample.height + 0.04, bowZ + sideZ * 1.25, sideX * 0.75 - fx * 0.45, sideZ * 0.75 - fz * 0.45, 1, 0.24);
      bowSpray.burst(bowX - sideX * 1.25, boatSample.height + 0.04, bowZ - sideZ * 1.25, -sideX * 0.75 - fx * 0.45, -sideZ * 0.75 - fz * 0.45, 1, 0.24);
    }
    bowSpray.update(0.016, simTime, seaState, camera, Math.max(0.35, uSunDir.value.y * 1.2 + 0.35));
  }

  for (const b of buoys) {
    const wakeH = water.wake?.sampleHeight(b.x, b.z) ?? 0;
    const wx = water.wake ? (water.wake.sampleHeight(b.x + 0.6, b.z) - water.wake.sampleHeight(b.x - 0.6, b.z)) / 1.2 : 0;
    const wz = water.wake ? (water.wake.sampleHeight(b.x, b.z + 0.6) - water.wake.sampleHeight(b.x, b.z - 0.6)) / 1.2 : 0;
    water.sea.sample(b.x, b.z, boatSample, simTime);
    b.mesh.position.set(b.x, boatSample.height + wakeH - 0.15, b.z);
    const wakeN = boatSample.normal.clone().add(new THREE.Vector3(-wx * 1.4, 0, -wz * 1.4)).normalize();
    const bu = wakeN.lerp(new THREE.Vector3(0, 1, 0), 0.22).normalize();
    b.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), bu);
  }
}

applyTimeOfDay(tod);
water.sea.state = seaState;
water.sea.time = simTime;
syncBoatAndBuoys();
applyCameraPreset(initCam);

// ---- Shared Lab shell HUD
const lab = createLab('open-water', [
  { kind: 'section', label: 'Benchmark' },
  {
    kind: 'select',
    id: 'scene',
    label: 'Scene',
    value: SCENE_KIND,
    reload: true,
    options: [
      { value: 'sea', label: 'Open sea' },
      { value: 'island', label: 'Island, beach & quay' },
      { value: 'boat', label: 'Boat, wake & buoys' },
      { value: 'underwater', label: 'Underwater & Snell' },
    ],
  },
  {
    kind: 'select',
    id: 'mode',
    label: 'Water mode',
    value: modeNew ? 'new' : 'old',
    reload: true,
    options: [
      { value: 'new', label: 'New (OpenWaterPro)' },
      { value: 'old', label: 'Old (StormSea baseline)' },
    ],
  },
  {
    kind: 'select',
    id: 'time',
    label: 'Time of day',
    value: tod,
    options: [
      { value: 'noon', label: 'Noon' },
      { value: 'lowsun', label: 'Golden hour' },
      { value: 'storm', label: 'Storm gale' },
      { value: 'night', label: 'Night lamps' },
    ],
    onChange: (v) => applyTimeOfDay(v as TimeOfDay),
  },
  {
    kind: 'select',
    id: 'waterType',
    label: 'Water type',
    value: initWaterType,
    options: [
      { value: 'lagoon', label: 'Lagoon' },
      { value: 'openOcean', label: 'Open ocean' },
      { value: 'murkyCoast', label: 'Murky coast' },
      { value: 'harbour', label: 'Harbour' },
    ],
    onChange: (v) => water.setWaterType(v as WaterTypeName),
  },
  {
    kind: 'slider',
    id: 'waveHeight',
    label: 'Wave height (m)',
    min: 0.4,
    max: 10.0,
    step: 0.2,
    value: initWaveH ?? 2.2,
    onInput: (v) => water.setEnvironment({ waveHeight: v }, 2.0),
  },
  {
    kind: 'slider',
    id: 'swellDir',
    label: 'Swell dir (°)',
    min: -180,
    max: 180,
    step: 5,
    value: initSwellDir,
    onInput: (v) => water.setEnvironment({ swellDirection: v }, 2.5),
  },
  {
    kind: 'slider',
    id: 'state',
    label: 'Wind / sea state',
    min: 0,
    max: 1,
    step: 0.01,
    value: seaState,
    onInput: (v) => {
      seaState = v;
      water.setEnvironment({ windSpeed: v * 25 }, 1.2);
      uWaterState.value = v;
    },
  },
  { kind: 'section', label: 'Camera' },
  {
    kind: 'buttons',
    buttons: [
      { id: 'camDef', label: 'Default', onClick: () => applyCameraPreset('default') },
      { id: 'camLow', label: 'Low', onClick: () => applyCameraPreset('low') },
      { id: 'camTop', label: 'Top', onClick: () => applyCameraPreset('top') },
      { id: 'camSplit', label: 'Split', onClick: () => applyCameraPreset('split') },
      { id: 'camDrops', label: 'Drops', onClick: () => applyCameraPreset('drops') },
    ],
  },
], { tier });
lab.setBackend(info.backendName);

await load.step('shaders');
const compileStart = performance.now();
try {
  // Bake static shadow map FIRST while dryOnlyGroup (trees, pines, quay deck, lamps) IS visible!
  renderer.shadowMap.needsUpdate = true;
  sun.shadow.needsUpdate = true;
  water.group.visible = false;
  dryOnlyGroup.visible = true;
  skyMesh.visible = true;
  await renderer.compileAsync(scene, camera);
  renderer.render(scene, camera); // consumes the single shadow bake WITH trees visible!
  water.group.visible = true;
  if (refractRT) {
    const prev = renderer.getRenderTarget();
    water.group.visible = false;
    dryOnlyGroup.visible = false;
    skyMesh.visible = false;
    renderer.shadowMap.needsUpdate = false; // NEVER consume shadow bake while trees are hidden!
    sun.shadow.needsUpdate = false;
    renderer.setRenderTarget(refractRT);
    await renderer.compileAsync(scene, camera);
    renderer.render(scene, camera);
    renderer.setRenderTarget(prev);
    water.group.visible = true;
    dryOnlyGroup.visible = true;
    skyMesh.visible = true;
  }
} catch { /* fallback seamlessly */ }
const compileMs = +(performance.now() - compileStart).toFixed(1);
load.done();

// ---- Live frame/GPU instrumentation
const frameTimes: number[] = [];
const gpuTimes: number[] = [];
let maxFrameMs = 0;
let lastRefractDraws = 0;
let lastMainDraws = 0;
let lastNow = 0;
let lastStatsUpdate = 0;
let statsText = '';

function renderOnce(dt: number): void {
  if (!frozen) simTime += dt;
  water.sea.time = simTime;
  uWaterTime.value = simTime;
  syncBoatAndBuoys(frozen ? 0 : dt);
  water.update(renderer, frozen ? 0 : dt, camera, uSunDir.value, SCENE_KIND === 'boat' ? boatPose : null, tod === 'night' ? new THREE.Color(0.02, 0.03, 0.06) : uSunColor.value);
  controls.update();

  // Optional 1/3-res scene reflection pass (`ssr` or calm-gated `planar` mirror!).
  const eyeAbove = camera.position.y > water.sea.heightAt(camera.position.x, camera.position.z) - 0.05;
  const wantRefl = Boolean(reflRT) && eyeAbove && (reflMode === 'ssr' || water.sea.state < 0.42 || params.get('refl') === 'planar');
  uReflActive.value = wantRefl ? 1.0 : 0.0;
  if (wantRefl && reflRT) {
    const prev = renderer.getRenderTarget();
    const pendingShadow = renderer.shadowMap.needsUpdate;
    const pendingSunShadow = sun.shadow.needsUpdate;
    renderer.shadowMap.needsUpdate = false;
    sun.shadow.needsUpdate = false;
    water.group.visible = false;
    renderer.setRenderTarget(reflRT);
    if (reflMode === 'planar') {
      // Clip geometry below y = 0.06 so sandy seabed / beach below waterline never leaks into the mirror!
      const prevClip = renderer.clippingPlanes;
      const prevClearA = renderer.getClearAlpha();
      renderer.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.06)];
      renderer.setClearAlpha(0);
      renderer.clear(true, true, false);
      reflCam.copy(camera);
      reflCam.position.y = -camera.position.y;
      const t = controls.target;
      reflCam.lookAt(t.x, -t.y, t.z);
      reflCam.updateMatrixWorld();
      reflCam.updateProjectionMatrix();
      renderer.render(scene, reflCam);
      renderer.clippingPlanes = prevClip;
      renderer.setClearAlpha(prevClearA);
    } else {
      renderer.render(scene, camera);
    }
    renderer.setRenderTarget(prev);
    water.group.visible = true;
    renderer.shadowMap.needsUpdate = pendingShadow;
    sun.shadow.needsUpdate = pendingSunShadow;
  }

  // Underwater Beer-Lambert teal distance fog when submerged (zero pale horizon seam).
  scene.fog = camera.position.y < water.sea.heightAt(camera.position.x, camera.position.z) - 0.12 ? underFog : null;

  // Optional half-res seabed refraction prepass on WebGPU (`island` / `underwater`): ONLY submerged/shore props!
  // Save & pause `shadowMap.needsUpdate` so a sun-move shadow bake NEVER runs while dryOnlyGroup (trees) is hidden!
  const needRefract = Boolean(refractRT) && (SCENE_KIND !== 'underwater' || camera.position.y > -0.35);
  if (needRefract && refractRT) {
    const before = renderer.info.render.drawCalls;
    const prev = renderer.getRenderTarget();
    const pendingShadow = renderer.shadowMap.needsUpdate;
    const pendingSunShadow = sun.shadow.needsUpdate;
    renderer.shadowMap.needsUpdate = false;
    sun.shadow.needsUpdate = false;
    water.group.visible = false;
    dryOnlyGroup.visible = false;
    skyMesh.visible = false;
    renderer.setRenderTarget(refractRT);
    renderer.render(scene, camera);
    renderer.setRenderTarget(prev);
    water.group.visible = true;
    dryOnlyGroup.visible = true;
    skyMesh.visible = true;
    renderer.shadowMap.needsUpdate = pendingShadow;
    sun.shadow.needsUpdate = pendingSunShadow;
    lastRefractDraws = renderer.info.render.drawCalls - before;
  } else {
    lastRefractDraws = 0;
  }

  // Capture live scene background ONLY while surfacing lens drops are wet AND camera is above water!
  const eyeAboveWater = camera.position.y > water.sea.heightAt(camera.position.x, camera.position.z) - 0.05;
  if (lensRT && eyeAboveWater && water.underwater && water.underwater.drops.wetness > 0.01) {
    const prev = renderer.getRenderTarget();
    const ov = water.underwater.overlayMesh;
    const pendingShadow = renderer.shadowMap.needsUpdate;
    const pendingSunShadow = sun.shadow.needsUpdate;
    renderer.shadowMap.needsUpdate = false;
    sun.shadow.needsUpdate = false;
    ov.visible = false;
    renderer.setRenderTarget(lensRT);
    renderer.render(scene, camera);
    renderer.setRenderTarget(prev);
    ov.visible = true;
    renderer.shadowMap.needsUpdate = pendingShadow;
    sun.shadow.needsUpdate = pendingSunShadow;
  }

  const mainBefore = renderer.info.render.drawCalls;
  renderer.render(scene, camera);
  lastMainDraws = renderer.info.render.drawCalls - mainBefore;

  if (isWebGPU) {
    const r = renderer as unknown as { resolveTimestampsAsync?: (k: string) => Promise<number> };
    if (typeof r.resolveTimestampsAsync === 'function') {
      r.resolveTimestampsAsync('render').then((ms) => {
        if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0 && ms < 200) {
          gpuTimes.push(ms);
          if (gpuTimes.length > 90) gpuTimes.shift();
        }
      }).catch(() => {});
    }
  }
}

// First warm render before marking debug ready.
renderOnce(0.016);

const med = (arr: number[]): number => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const p95 = (arr: number[]): number => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
};

(window as unknown as { openWaterDebug: unknown }).openWaterDebug = {
  ready: true,
  mode: modeNew ? 'new' : 'old',
  scene: SCENE_KIND,
  tier,
  backend: info.backendName,
  setCamera(pos: [number, number, number], target: [number, number, number]) {
    camera.position.set(pos[0], pos[1], pos[2]);
    controls.target.set(target[0], target[1], target[2]);
    controls.update();
    renderOnce(0);
  },
  setPreset(p: CamPreset) { applyCameraPreset(p); renderOnce(0); },
  setState(s: number) { seaState = s; water.sea.state = s; uWaterState.value = s; renderOnce(0); },
  setWaterType(name: WaterTypeName) {
    water.setWaterType(name);
    const p = WATER_TYPES[name];
    underFog.color.setHex(p.underFogColor);
    underFog.density = p.underFogDensity;
    renderOnce(0);
  },
  setEnvironment(opts: { windSpeed?: number; waveHeight?: number; swellDirection?: number }, easeSec = 0) {
    water.setEnvironment(opts, easeSec);
    if (opts.windSpeed !== undefined) seaState = THREE.MathUtils.clamp(opts.windSpeed / 25, 0, 1);
    uWaterState.value = water.sea.state;
    renderOnce(0);
  },
  getBoatState() {
    return { x: +boatPose.x.toFixed(2), y: +buoyantHull.position.y.toFixed(3), z: +boatPose.z.toFixed(2), pitch: +buoyantHull.pitch.toFixed(3), roll: +buoyantHull.roll.toFixed(3), yaw: +buoyantHull.yaw.toFixed(3), speed: +buoyantHull.speed.toFixed(2) };
  },
  setTime(t: TimeOfDay) { applyTimeOfDay(t); renderOnce(0); },
  setSimTime(sec: number) { simTime = sec; water.sea.time = sec; uWaterTime.value = sec; renderOnce(0); },
  setSunAngle(azDeg: number, elDeg = 42) {
    const az = THREE.MathUtils.degToRad(azDeg), el = THREE.MathUtils.degToRad(elDeg);
    uSunDir.value.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)).normalize();
    sun.position.copy(uSunDir.value).multiplyScalar(120);
    water.sea.setLighting({ sunDir: uSunDir.value, sunColor: uSunColor.value, horizon: uSkyHorizon.value, zenith: uSkyZenith.value });
    renderer.shadowMap.needsUpdate = true;
    sun.shadow.needsUpdate = true;
    renderOnce(0);
  },
  rebakeShadows() {
    renderer.shadowMap.needsUpdate = true;
    sun.shadow.needsUpdate = true;
    renderOnce(0);
  },
  setFrozen(f: boolean) { frozen = f; },
  triggerDrops() { water.underwater?.drops.trigger(); renderOnce(0); },
  stats() {
    const ri = renderer.info;
    return {
      backend: info.backendName,
      tier,
      mode: modeNew ? 'new' : 'old',
      scene: SCENE_KIND,
      size: [renderer.domElement.width, renderer.domElement.height],
      calls: ri.render.drawCalls,
      mainDraws: lastMainDraws,
      refractDraws: lastRefractDraws,
      compileMs,
      triangles: ri.render.triangles,
      textures: ri.memory.textures,
      geometries: ri.memory.geometries,
      memoryBytes: water.memoryBytes,
      frameMedMs: +med(frameTimes).toFixed(2),
      frameP95Ms: +p95(frameTimes).toFixed(2),
      frameMaxMs: +maxFrameMs.toFixed(2),
      gpuMedMs: +med(gpuTimes).toFixed(2),
      gpuP95Ms: +p95(gpuTimes).toFixed(2),
      samples: frameTimes.length,
      gpuSamples: gpuTimes.length,
      boatPose: { ...boatPose },
      simTime: +simTime.toFixed(2),
    };
  },
};

function tick(now: number): void {
  if (lastNow === 0) { lastNow = now; requestAnimationFrame(tick); return; }
  const ms = Math.max(0.1, now - lastNow);
  const dt = Math.min(0.05, ms / 1000);
  lastNow = now;
  frameTimes.push(ms);
  if (frameTimes.length > 120) frameTimes.shift();
  if (frameTimes.length > 10 && ms > maxFrameMs) maxFrameMs = ms;

  renderer.info.reset();
  renderOnce(dt);

  if (now - lastStatsUpdate > 400) {
    lastStatsUpdate = now;
    const gStr = gpuTimes.length ? ` · GPU ${med(gpuTimes).toFixed(2)}ms` : '';
    statsText = `${modeNew ? 'PRO' : 'OLD'} · ${renderer.info.render.drawCalls}d · ${(renderer.info.render.triangles / 1000).toFixed(0)}k tri · ${med(frameTimes).toFixed(1)}ms${gStr}`;
    lab.setStats(statsText);
  }
  requestAnimationFrame(tick);
}

bindViewportResize(renderer.domElement, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  refractRT?.setSize(
    Math.max(320, Math.round(w * (tier === 'ultra' ? 1.0 : 0.5))),
    Math.max(180, Math.round(h * (tier === 'ultra' ? 1.0 : 0.5))),
  );
  lensRT?.setSize(
    Math.max(320, Math.round(w * 0.65)),
    Math.max(180, Math.round(h * 0.65)),
  );
  reflRT?.setSize(
    Math.max(240, Math.round(w / 3)),
    Math.max(135, Math.round(h / 3)),
  );
});
void rockMats;
lab.apply();
if (params.get('panel') === '0') {
  document.querySelectorAll<HTMLElement>('.lab-panel, .lab-drawer, aside').forEach((el) => { el.style.display = 'none'; });
}
requestAnimationFrame(tick);
