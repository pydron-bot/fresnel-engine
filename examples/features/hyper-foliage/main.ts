import { measuring, meter } from '../compare/measure';
/**
 * Feature experiment v3: RDR2-grade volumetric foliage, Mountain Pines & Snags,
 * Tropical Palms & Broadleafs, realistic grass & undergrowth, Curbside game budget.
 *
 * URL params: `?scene=mountain|tropical|valley|park|arboretum`,
 * `?cam=hero|ground|canopy|bark|lodramp|overview|orbit`,
 * `?season=Spring|Summer|Autumn|Winter`, `?atmo=day|golden|misty|overcast`,
 * `?budget=0|1`, `?force=-1|0|1|2|3`, `?debug=off|lod|normals|ao`,
 * `?lodbias=`, `?imp=0|1`, `?smooth=0|1`, `?snow=`, `?wet=`, `?sss=`, `?sun=`, `?wind=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  abs, cameraViewMatrix, clamp, cross, dot, float, Fn, max, mix, normalWorldGeometry, normalize,
  positionLocal, positionWorld, pow, select, sin, smoothstep, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

const load = startLoading('hyper-foliage', [STAGE.renderer, STAGE.assets, STAGE.scene, STAGE.shaders]);
await load.step('renderer');

const params = new URLSearchParams(location.search);
const tier = tierFromUrlOrDevice();
const phone = tier === 'phone';
type SceneMode = 'mountain' | 'tropical' | 'valley' | 'park' | 'arboretum';
const rawScene = params.get('scene');
const SCENE_MODE: SceneMode =
  rawScene === 'tropical' ? 'tropical'
    : rawScene === 'valley' ? 'valley'
      : rawScene === 'park' ? 'park'
        : rawScene === 'arboretum' ? 'arboretum'
          : 'mountain';

const info = await gpu.createGpuRenderer({
  forceWebGL: backendFromUrl() === 'webgl',
  onFatal: load.fail,
});
const renderer = info.renderer;
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, phone ? 1.4 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);

const tropicalShoreZ = (x: number) => 10.0 + Math.sin(x * 0.032) * 3.5 + Math.cos(x * 0.015 + 0.8) * 2.5;

// ---- Scene-tailored rolling terrain
function heightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (SCENE_MODE === 'park') {
    const lawn = Math.sin(x * 0.05) * Math.cos(z * 0.05) * 0.22;
    const pathFlat = THREE.MathUtils.smoothstep(Math.abs(x - Math.sin(z * 0.055) * 3.5), 2.0, 6.0);
    return lawn * pathFlat + THREE.MathUtils.smoothstep(r, 48, 120) * 5.0;
  }
  if (SCENE_MODE === 'tropical') {
    // Smooth curving beach shoreline sloping cleanly into the ocean cove (zero puddles or plane corners!)
    const dInland = tropicalShoreZ(x) - z;
    const beachSlope = Math.min(dInland * 0.06, 0.35);
    const dune = THREE.MathUtils.smoothstep(dInland, -2, 34) * 3.6;
    const swell = Math.sin(x * 0.065) * Math.cos(z * 0.06) * 0.42 * THREE.MathUtils.smoothstep(dInland, 2, 16);
    return Math.max(-0.95, beachSlope + dune + swell);
  }
  if (SCENE_MODE === 'mountain') {
    // Dramatic RDR2 foothills rising into a misty mountain ridge behind the valley!
    const foothills = Math.sin(x * 0.045) * Math.cos(z * 0.042) * 2.2 + Math.sin(x * 0.095 + 0.7) * 0.65;
    const ridge = THREE.MathUtils.smoothstep(-z, 12, 130) * 28.0 + Math.sin(x * 0.032) * THREE.MathUtils.smoothstep(-z, 25, 130) * 9.5;
    const sides = THREE.MathUtils.smoothstep(Math.abs(x), 38, 145) * 14.0;
    return foothills * THREE.MathUtils.smoothstep(r, 6, 36) + ridge + sides;
  }
  if (SCENE_MODE === 'arboretum') {
    return Math.sin(x * 0.08) * Math.cos(z * 0.07) * 0.18 + THREE.MathUtils.smoothstep(r, 38, 125) * 6.0;
  }
  const glade = THREE.MathUtils.smoothstep(r, 12, 52);
  const undulate = (Math.sin(x * 0.065) * Math.cos(z * 0.055) * 1.4 + Math.sin(x * 0.025 + 1.2) * Math.cos(z * 0.028 - 0.6) * 4.2) * glade;
  return undulate + THREE.MathUtils.smoothstep(r, 68, 220) * 26.0;
}

const scene = new THREE.Scene();
const FOG_COLOR = new THREE.Color(0xc2d0de);
scene.fog = new THREE.FogExp2(FOG_COLOR, SCENE_MODE === 'mountain' ? 0.0042 : SCENE_MODE === 'tropical' ? 0.0028 : 0.0032);

const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.12, 760);
camera.layers.enable(gpu.NO_DEPTH); // 8×8 impostors

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 0.9;
controls.maxDistance = 240;

// ---- RDR2-inspired atmospheric sky dome with procedural cumulus cloud deck (0 extra draws!)
const uSunDirSky = uniform(new THREE.Vector3(-0.55, 0.42, -0.72).normalize());
const uSkyZenith = uniform(new THREE.Color(0x285a96));
const uSkyHorizon = uniform(new THREE.Color(0xc8d5e2));
const uSunTint = uniform(new THREE.Color(1.0, 0.90, 0.72));
const uCloudTint = uniform(new THREE.Color(0.95, 0.96, 0.98));
const uCloudShadow = uniform(new THREE.Color(0.46, 0.52, 0.62));
const uCloudCover = uniform(0.52);

const skyGeo = new THREE.SphereGeometry(520, 32, 16);
const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
skyMat.lights = false;
skyMat.colorNode = Fn(() => {
  const dir = normalize(positionLocal);
  const h = clamp(dir.y, 0.0, 1.0);
  const sky = mix(uSkyHorizon, uSkyZenith, pow(h, 0.56)).toVar();
  // Procedural layered cloud deck projected gently onto the upper sky hemisphere
  const uvC = dir.xz.div(max(dir.y, float(0.14))).mul(0.85);
  const n1 = sin(uvC.x.mul(1.7).add(sin(uvC.y.mul(1.2)).mul(1.3)))
    .add(sin(uvC.y.mul(2.1).sub(uvC.x.mul(0.9))))
    .mul(0.25).add(0.5);
  const n2 = sin(uvC.x.mul(4.3).add(uvC.y.mul(3.1))).mul(sin(uvC.y.mul(3.7).sub(uvC.x.mul(2.4)))).mul(0.22);
  const density = smoothstep(float(1.0).sub(uCloudCover).mul(0.75), float(0.92), n1.add(n2)).mul(smoothstep(0.03, 0.28, dir.y));
  const cloudLit = mix(uCloudShadow, uCloudTint, smoothstep(0.25, 0.82, n1.add(n2).add(0.18)));
  sky.assign(mix(sky, cloudLit, density.mul(0.82)));
  const mu = max(dot(dir, uSunDirSky), 0.0);
  const mie = pow(mu, 10.0).mul(0.24).add(pow(mu, 220.0).mul(1.8));
  return sky.add(uSunTint.mul(mie));
})();
const skyDome = new THREE.Mesh(skyGeo, skyMat);
skyDome.renderOrder = -10;
scene.add(skyDome);

// ---- Crisp key-to-fill lighting
const sun = new THREE.DirectionalLight(0xffe9c8, 3.0);
sun.castShadow = true;
sun.shadow.mapSize.set(phone ? 1024 : 2048, phone ? 1024 : 2048);
const shSize = SCENE_MODE === 'valley' ? 58 : SCENE_MODE === 'mountain' ? 52 : 34;
sun.shadow.camera.left = -shSize;
sun.shadow.camera.right = shSize;
sun.shadow.camera.top = shSize;
sun.shadow.camera.bottom = -shSize;
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 260;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.04;
const hemi = new THREE.HemisphereLight(0xaac8ea, 0x4b4636, 1.05);
const fill = new THREE.DirectionalLight(0x98b8dc, 0.34);
fill.position.set(55, 30, 48);
scene.add(sun, hemi, fill);

// ---- Compact procedural PBR texture libraries
await load.step('assets');
const barkRes = phone ? 128 : 256;
const leafRes = phone ? 192 : 256;
const texLib = gpu.buildHyperTextureLibrary(barkRes, leafRes);
const biomeTex = gpu.buildBiomeTextureLibrary(barkRes, leafRes);

// ---- Ground mesh matched to each biome (sandy coast / rocky sage foothills / woodland / park lawn)
await load.step('scene');
const groundGeo = new THREE.PlaneGeometry(540, 540, 112, 112);
groundGeo.rotateX(-Math.PI / 2);
{
  const pos = groundGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
  groundGeo.computeVertexNormals();
}
const uGroundSnow = uniform(0);
const uGroundWet = uniform(0);
const uGroundGrassCol = uniform(new THREE.Color(0x5a6338));
const uGroundDryCol = uniform(new THREE.Color(0x887f54));
const floorAlb = texture(texLib.floor.albedo);
const floorNrm = texture(texLib.floor.normal);
const floorRgh = texture(texLib.floor.roughness);
const groundMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.94, metalness: 0 });
groundMat.colorNode = Fn(() => {
  // Dual rotated non-harmonic UV scales eliminate repeating ground grid stripes from high aerial/top-down views!
  const uvW = positionWorld.xz.mul(0.29);
  const uvRot = vec2(
    positionWorld.x.mul(0.061).sub(positionWorld.z.mul(0.047)),
    positionWorld.x.mul(0.047).add(positionWorld.z.mul(0.061)),
  );
  const c1 = floorAlb.sample(uvW).rgb;
  const c2 = floorAlb.sample(uvRot).rgb;
  const litter = mix(c1, c2, 0.48).mul(1.08);

  const patch = clamp(
    sin(positionWorld.x.mul(0.12)).mul(sin(positionWorld.z.mul(0.10)))
      .add(sin(positionWorld.x.mul(0.05).add(positionWorld.z.mul(0.06))).mul(0.65))
      .mul(0.32).add(0.45),
    0.0,
    1.0,
  );
  const turf = mix(uGroundGrassCol.rgb, uGroundDryCol.rgb, patch.mul(0.52)).mul(mix(float(0.76), float(1.14), c1.g));
  let chosen;
  if (SCENE_MODE === 'mountain') {
    const dirt = vec3(0.48, 0.42, 0.32).mul(mix(float(0.84), float(1.16), c1.r));
    const granite = vec3(0.40, 0.39, 0.37).mul(mix(float(0.80), float(1.18), c2.r));
    const slope = float(1.0).sub(clamp(normalWorldGeometry.y, 0.0, 1.0));
    chosen = mix(mix(turf, dirt, patch.mul(0.45)), granite, smoothstep(0.12, 0.36, slope));
  } else if (SCENE_MODE === 'tropical') {
    const sand = vec3(0.76, 0.68, 0.50).mul(mix(float(0.90), float(1.08), c1.r));
    const wetSand = mix(sand.mul(0.62), sand, smoothstep(0.06, 0.48, positionWorld.y));
    chosen = mix(wetSand, turf, smoothstep(0.85, 2.2, positionWorld.y));
  } else if (SCENE_MODE === 'park') {
    const distPath = abs(positionWorld.x.sub(sin(positionWorld.z.mul(0.055)).mul(3.5)));
    const gravel = vec3(0.50, 0.47, 0.41).mul(mix(float(0.85), float(1.14), c1.r));
    chosen = mix(mix(litter, turf, 0.85), gravel, smoothstep(2.6, 1.85, distPath));
  } else {
    chosen = mix(litter, turf, 0.65);
  }
  const wetDark = mix(float(1.0), float(0.64), uGroundWet);
  return mix(chosen.mul(wetDark), vec3(0.84, 0.89, 0.94), uGroundSnow);
})();
groundMat.normalNode = Fn(() => {
  const nXY = floorNrm.sample(positionWorld.xz.mul(0.28)).xy.mul(2.0).sub(1.0).mul(0.82);
  const Nw = normalWorldGeometry;
  const T = normalize(cross(select(abs(Nw.y).greaterThan(0.92), vec3(1, 0, 0), vec3(0, 1, 0)), Nw));
  const B = cross(Nw, T);
  return normalize(cameraViewMatrix.mul(vec4(normalize(Nw.add(T.mul(nXY.x)).add(B.mul(nXY.y))), 0)).xyz);
})();
groundMat.roughnessNode = Fn(() => {
  const r = floorRgh.sample(positionWorld.xz.mul(0.28)).g;
  return clamp(mix(r, float(0.26), uGroundWet.mul(0.75)), 0.22, 0.98);
})();
const ground = new THREE.Mesh(groundGeo, groundMat);
ground.receiveShadow = true;
scene.add(ground);

// Calm tropical ocean cove with matte Fresnel-free water (extends well past curving beach contour!)
if (SCENE_MODE === 'tropical') {
  const seaMat = new THREE.MeshLambertNodeMaterial({ color: 0x1d5f72 });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(540, 320), seaMat);
  sea.rotation.x = -Math.PI * 0.5;
  sea.position.set(0, 0.05, 152);
  sea.receiveShadow = true;
  scene.add(sea);
}

function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = makeRng(20261224);

const spots: gpu.HyperTreeSpot[] = [];
const under: gpu.HyperUndergrowthLayout = { grass: [], tallGrass: [], shrubs: [], hedges: [], flowers: [], groundcover: [], ferns: [] };
const biome: gpu.BiomeLayout = { trees: [], sagebrush: [], tropical: [], agave: [], boulders: [] };

const pathCenterX = (z: number) => Math.sin(z * 0.055) * 3.5;
const isOnParkPath = (x: number, z: number, pad = 2.4) => SCENE_MODE === 'park' && Math.abs(x - pathCenterX(z)) < pad;

const scatterGrass = (target: number, radius: number, zOff = -4, zMax = 999) => {
  let att = 0;
  while (under.grass.length < target && att < target * 6) {
    att++;
    const a = rng() * Math.PI * 2;
    const r = Math.pow(rng(), 0.72) * radius;
    const x = Math.cos(a) * r, z = Math.sin(a) * r + zOff;
    if (z > zMax || isOnParkPath(x, z, 2.35)) continue;
    const h = heightAt(x, z);
    if (SCENE_MODE === 'tropical' && h < 0.25) continue;
    const p = Math.sin(x * 0.16) * Math.cos(z * 0.14);
    if (p < -0.58 && rng() < 0.75) continue;
    under.grass.push({ x, y: h, z, scale: 0.76 + rng() * 0.62, scaleY: 0.62 + (p * 0.5 + 0.5) * 0.62 + rng() * 0.25, rotY: rng() * Math.PI * 2, seed: rng() });
  }
};

if (SCENE_MODE === 'mountain') {
  // RDR2 Mountain Foothills: ponderosa pines, dead snags, mossy granite boulders, sagebrush & fine olive-straw meadow!
  const heroPines: [number, number, number][] = [
    [-8.5, -5.0, 1.08], [6.8, -7.5, 1.15], [13.5, -4.0, 0.96], [-15.2, -12.0, 1.04],
    [1.8, -19.0, 1.12], [-10.0, -24.0, 1.02], [11.0, -26.0, 1.08],
  ];
  for (const [x, z, sc] of heroPines) {
    biome.trees.push({ x, y: heightAt(x, z), z, rotY: rng() * Math.PI * 2, scaleXZ: sc, scaleY: sc * (0.95 + rng() * 0.18), species: 'pine' });
  }
  const snags: [number, number, number][] = [[-3.2, -9.5, 0.95], [10.4, -14.5, 1.08], [-19.5, -18.0, 0.92]];
  for (const [x, z, sc] of snags) {
    biome.trees.push({ x, y: heightAt(x, z), z, rotY: rng() * Math.PI * 2, scaleXZ: sc, scaleY: sc, species: 'snag', leanX: (rng() - 0.5) * 0.12 });
  }
  // Distant mountain timberline
  const mtnTarget = phone ? 110 : 230;
  for (let i = 0; i < mtnTarget; i++) {
    const x = (rng() - 0.5) * 230;
    const z = -14 - rng() * 140;
    if (Math.hypot(x, z) < 16) continue;
    const isSnag = rng() < 0.08;
    const sc = 0.78 + rng() * 0.56;
    biome.trees.push({ x, y: heightAt(x, z), z, rotY: rng() * Math.PI * 2, scaleXZ: sc, scaleY: sc * (0.88 + rng() * 0.28), species: isSnag ? 'snag' : 'pine' });
  }
  // Weathered mossy granite boulders anchoring hero trees & foreground slope
  for (let i = 0; i < (phone ? 22 : 42); i++) {
    const x = (rng() - 0.5) * 62, z = -34 + rng() * 44;
    if (Math.abs(x) < 2.2 && z > 4 && z < 16) continue;
    biome.boulders.push({ x, y: heightAt(x, z), z, scale: 0.75 + rng() * 1.95, scaleY: 0.65 + rng() * 0.55, rotY: rng() * Math.PI * 2 });
  }
  // Airy dusty silver-sagebrush, agave & sparse mountain oaks
  for (let i = 0; i < (phone ? 38 : 74); i++) {
    const x = (rng() - 0.5) * 58, z = -30 + rng() * 44;
    biome.sagebrush.push({ x, y: heightAt(x, z), z, scale: 0.72 + rng() * 0.68, rotY: rng() * Math.PI * 2 });
  }
  for (let i = 0; i < 18; i++) {
    const x = (rng() - 0.5) * 34, z = -12 + rng() * 22;
    biome.agave.push({ x, y: heightAt(x, z), z, scale: 0.55 + rng() * 0.45, rotY: rng() * Math.PI * 2 });
  }
  for (let i = 0; i < (phone ? 30 : 52); i++) {
    const x = (rng() - 0.5) * 32, z = -12 + rng() * 24;
    under.tallGrass.push({ x, y: heightAt(x, z), z, scale: 0.72 + rng() * 0.45, rotY: rng() * Math.PI * 2, seed: rng() });
  }
  for (let i = 0; i < (phone ? 28 : 56); i++) {
    const x = (rng() - 0.5) * 30, z = -10 + rng() * 22;
    under.flowers.push({ x, y: heightAt(x, z), z, scale: 0.75 + rng() * 0.45, rotY: rng() * Math.PI * 2, seed: rng() });
  }
  for (let i = 0; i < 18; i++) {
    const x = (rng() - 0.5) * 30, z = -12 + rng() * 22;
    under.ferns.push({ x, y: heightAt(x, z), z, scale: 0.7 + rng() * 0.55, rotY: rng() * Math.PI * 2 });
  }
  scatterGrass(phone ? 1000 : 2300, 44, -6);
} else if (SCENE_MODE === 'tropical') {
  // Tropical Coast & Palms: gracefully leaning coconut & fan palms, monstera clumps, agave & coastal rocks!
  const heroPalms: [number, number, 'palm' | 'fanPalm', number, number][] = [
    [-7.5, -2.0, 'palm', 1.12, 0.16], [5.8, -4.5, 'palm', 1.05, -0.14],
    [11.2, 2.0, 'fanPalm', 1.08, -0.05], [-12.0, 3.5, 'fanPalm', 1.02, 0.08],
    [0.5, -9.5, 'palm', 1.18, 0.12], [-4.5, -13.0, 'fanPalm', 1.0, 0.06],
    [9.0, -14.0, 'palm', 0.96, -0.18],
  ];
  for (const [x, z, sp, sc, lean] of heroPalms) {
    biome.trees.push({ x, y: heightAt(x, z), z, rotY: rng() * Math.PI * 2, scaleXZ: sc, scaleY: sc, species: sp, leanZ: lean * 0.5, leanX: lean });
  }
  for (let i = 0; i < (phone ? 28 : 54); i++) {
    const x = (rng() - 0.5) * 90, z = -42 + rng() * 52;
    if (Math.hypot(x, z) < 12) continue;
    const sp: gpu.BiomeTreeSpecies = rng() < 0.58 ? 'palm' : 'fanPalm';
    const sc = 0.80 + rng() * 0.45;
    biome.trees.push({ x, y: heightAt(x, z), z, rotY: rng() * Math.PI * 2, scaleXZ: sc, scaleY: sc * (0.9 + rng() * 0.25), species: sp, leanX: (rng() - 0.5) * 0.22 });
  }
  for (let i = 0; i < (phone ? 24 : 46); i++) {
    const x = (rng() - 0.5) * 34, z = -22 + rng() * 26;
    const y = heightAt(x, z); if (y < 0.3) continue;
    biome.tropical.push({ x, y, z, scale: 0.78 + rng() * 0.58, rotY: rng() * Math.PI * 2 });
  }
  for (let i = 0; i < (phone ? 18 : 34); i++) {
    const x = (rng() - 0.5) * 36, z = -16 + rng() * 28;
    const y = heightAt(x, z); if (y < 0.28) continue;
    biome.agave.push({ x, y, z, scale: 0.75 + rng() * 0.55, rotY: rng() * Math.PI * 2 });
  }
  for (let i = 0; i < 20; i++) {
    const x = (rng() - 0.5) * 38, z = -22 + rng() * 34;
    biome.boulders.push({ x, y: heightAt(x, z), z, scale: 0.65 + rng() * 1.45, scaleY: 0.55 + rng() * 0.45, rotY: rng() * Math.PI * 2 });
  }
  for (let i = 0; i < 24; i++) {
    const x = (rng() - 0.5) * 34, z = -20 + rng() * 24;
    const y = heightAt(x, z); if (y < 0.35) continue;
    under.shrubs.push({ x, y, z, scale: 0.8 + rng() * 0.55, rotY: rng() * Math.PI * 2, seed: rng() });
  }
  scatterGrass(phone ? 680 : 1500, 34, -12, 16);
} else if (SCENE_MODE === 'park') {
  for (let z = -34; z <= 32; z += 4.2) {
    const px = pathCenterX(z);
    for (const side of [-1, 1]) {
      const hx = px + side * 3.15;
      const yaw = Math.atan2(pathCenterX(z + 1) - pathCenterX(z - 1), 2) + Math.PI * 0.5;
      under.hedges.push({ x: hx, y: heightAt(hx, z), z, rotY: yaw, scale: 1.0, length: 3.6, depth: 0.92, height: 0.95 });
      if (rng() < 0.85) {
        const fx = px + side * 4.25;
        under.flowers.push({ x: fx, y: heightAt(fx, z), z, scale: 0.9 + rng() * 0.45, rotY: rng() * Math.PI * 2, seed: rng() });
      }
    }
  }
  const parkHeroes: [number, number, gpu.HyperSpecies, number][] = [
    [-9.5, -5.0, 'oak', 1.10], [10.0, -7.5, 'maple', 1.05], [11.5, 6.0, 'birch', 1.02],
    [-12.0, 8.5, 'maple', 0.98], [-16.5, -15.0, 'spruce', 1.08], [16.0, -18.0, 'oak', 1.08],
  ];
  for (const [x, z, sp, sc] of parkHeroes) {
    spots.push({ x, y: heightAt(x, z), z, rotY: rng() * Math.PI * 2, scaleXZ: sc, scaleY: sc, species: sp, seed: rng() });
  }
  // Curbside-style coastal palm accent pair!
  biome.trees.push(
    { x: -5.8, y: heightAt(-5.8, 3.0), z: 3.0, rotY: 0.4, scaleXZ: 0.95, scaleY: 0.95, species: 'fanPalm' },
    { x: 6.2, y: heightAt(6.2, 2.5), z: 2.5, rotY: 2.1, scaleXZ: 0.98, scaleY: 0.98, species: 'palm', leanX: -0.10 },
  );
  for (let i = 0; i < 36; i++) {
    const a = rng() * Math.PI * 2, r = 6.5 + rng() * 28;
    const x = Math.cos(a) * r, z = Math.sin(a) * r - 4;
    if (isOnParkPath(x, z, 4.4)) continue;
    under.shrubs.push({ x, y: heightAt(x, z), z, scale: 0.78 + rng() * 0.58, rotY: rng() * Math.PI * 2, seed: rng() });
  }
  while (spots.length < (phone ? 54 : 88)) {
    const a = rng() * Math.PI * 2, r = 22 + rng() * 70;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (isOnParkPath(x, z, 5.2)) continue;
    spots.push({ x, y: heightAt(x, z), z, rotY: rng() * Math.PI * 2, scaleXZ: 0.85 + rng() * 0.4, scaleY: 0.85 + rng() * 0.4, species: gpu.HYPER_SPECIES[Math.floor(rng() * 4)], seed: rng() });
  }
  scatterGrass(phone ? 750 : 1800, 42);
} else if (SCENE_MODE === 'arboretum') {
  // Showcase EVERY single species side-by-side: oak, maple, birch, spruce, pine, snag, palm, fanPalm, shrub, hedge, sagebrush, monstera, agave, boulder, flowers, clover, ferns!
  spots.push(
    { x: -11.5, y: heightAt(-11.5, -4), z: -4, rotY: 0.4, scaleXZ: 1.08, scaleY: 1.08, species: 'oak', seed: 0.3 },
    { x: -2.0, y: heightAt(-2.0, -5), z: -5, rotY: 1.2, scaleXZ: 1.04, scaleY: 1.04, species: 'maple', seed: 0.6 },
    { x: 6.5, y: heightAt(6.5, -4), z: -4, rotY: 2.4, scaleXZ: 1.04, scaleY: 1.04, species: 'birch', seed: 0.2 },
    { x: 14.5, y: heightAt(14.5, -6), z: -6, rotY: 0.8, scaleXZ: 1.05, scaleY: 1.05, species: 'spruce', seed: 0.5 },
  );
  biome.trees.push(
    { x: -19.0, y: heightAt(-19.0, -8), z: -8, rotY: 0.7, scaleXZ: 1.0, scaleY: 1.0, species: 'pine' },
    { x: -15.5, y: heightAt(-15.5, -14), z: -14, rotY: 1.4, scaleXZ: 0.95, scaleY: 0.95, species: 'snag' },
    { x: 11.5, y: heightAt(11.5, 2), z: 2, rotY: 0.9, scaleXZ: 0.96, scaleY: 0.96, species: 'palm', leanX: -0.14 },
    { x: 18.0, y: heightAt(18.0, 0), z: 0, rotY: 2.0, scaleXZ: 0.98, scaleY: 0.98, species: 'fanPalm' },
  );
  under.hedges.push({ x: -6.2, y: heightAt(-6.2, 4.5), z: 4.5, rotY: 0.15, scale: 1.0, length: 3.2, depth: 0.95, height: 1.0 });
  under.shrubs.push({ x: -2.0, y: heightAt(-2.0, 4.8), z: 4.8, scale: 1.0, rotY: 0.4, seed: 0.4 });
  biome.sagebrush.push({ x: 1.2, y: heightAt(1.2, 4.9), z: 4.9, scale: 1.0, rotY: 0.6 });
  biome.tropical.push({ x: 4.4, y: heightAt(4.4, 4.6), z: 4.6, scale: 0.95, rotY: 0.3 });
  biome.agave.push({ x: 7.4, y: heightAt(7.4, 4.8), z: 4.8, scale: 0.95, rotY: 1.1 });
  biome.boulders.push({ x: -9.5, y: heightAt(-9.5, 3.8), z: 3.8, scale: 1.15, scaleY: 0.72, rotY: 0.5 });
  for (let i = 0; i < 36; i++) {
    const x = -9 + rng() * 19, z = 2.0 + rng() * 8.5;
    under.flowers.push({ x, y: heightAt(x, z), z, scale: 0.85 + rng() * 0.45, rotY: rng() * Math.PI * 2, seed: rng() });
  }
  scatterGrass(phone ? 750 : 1650, 38);
} else {
  // Full Forest Valley (1,280 trees + dead snags + mossy boulders + lush meadow!)
  const heroGrove: [number, number, gpu.HyperSpecies, number][] = [
    [-8.5, -4.0, 'oak', 1.14], [1.2, -8.5, 'maple', 1.08], [9.8, -5.0, 'birch', 1.04],
    [-17.5, -10.0, 'spruce', 1.08], [17.8, -12.5, 'spruce', 1.04], [-3.5, -19.0, 'birch', 1.02],
  ];
  for (const [x, z, sp, sc] of heroGrove) {
    spots.push({ x, y: heightAt(x, z), z, rotY: rng() * Math.PI * 2, scaleXZ: sc, scaleY: sc, species: sp, seed: rng() });
  }
  // RDR2 weathered snags & mossy boulders tucked in the glade
  biome.trees.push({ x: -13.5, y: heightAt(-13.5, -7), z: -7, rotY: 1.2, scaleXZ: 0.95, scaleY: 0.95, species: 'snag' });
  for (let i = 0; i < 16; i++) {
    const x = (rng() - 0.5) * 44, z = -22 + rng() * 32;
    biome.boulders.push({ x, y: heightAt(x, z), z, scale: 0.7 + rng() * 1.4, scaleY: 0.65 + rng() * 0.45, rotY: rng() * Math.PI * 2 });
  }
  for (let i = 0; i < (phone ? 26 : 52); i++) {
    const a = rng() * Math.PI * 2, r = 6.0 + rng() * 32;
    const x = Math.cos(a) * r, z = Math.sin(a) * r - 4;
    under.shrubs.push({ x, y: heightAt(x, z), z, scale: 0.78 + rng() * 0.65, rotY: rng() * Math.PI * 2, seed: rng() });
  }
  const targetTrees = phone ? 480 : 1280;
  let attempts = 0;
  while (spots.length < targetTrees && attempts < 20000) {
    attempts++;
    const x = (rng() - 0.5) * 410, z = (rng() - 0.5) * 410, r = Math.hypot(x, z);
    if (r < 17 || r > 200 || (Math.abs(x) < 9.0 && z > -2 && z < 32)) continue;
    const h = heightAt(x, z), p = rng();
    const sp: gpu.HyperSpecies = h > 10 ? (p < 0.62 ? 'spruce' : p < 0.80 ? 'birch' : p < 0.92 ? 'oak' : 'maple') : (p < 0.28 ? 'oak' : p < 0.54 ? 'maple' : p < 0.78 ? 'birch' : 'spruce');
    const sc = 0.76 + rng() * 0.56;
    spots.push({ x, y: h, z, rotY: rng() * Math.PI * 2, scaleXZ: sc, scaleY: sc * (0.86 + rng() * 0.28), species: sp, seed: rng() });
  }
  scatterGrass(phone ? 1050 : 2300, 46);
  for (let i = 0; i < (phone ? 50 : 110); i++) {
    const x = (rng() - 0.5) * 36, z = -10 + rng() * 24;
    under.flowers.push({ x, y: heightAt(x, z), z, scale: 0.78 + rng() * 0.45, rotY: rng() * Math.PI * 2, seed: rng() });
  }
  for (let i = 0; i < 65; i++) {
    const x = (rng() - 0.5) * 34, z = -14 + rng() * 24;
    under.ferns.push({ x, y: heightAt(x, z), z, scale: 0.7 + rng() * 0.6, rotY: rng() * Math.PI * 2 });
  }
}

const wind = gpu.buildWind();
const forest = gpu.buildHyperForest(spots, [], renderer, wind, texLib, { impostorCell: phone ? 48 : 64 });
const undergrowth = gpu.buildHyperUndergrowth(under, wind, texLib);
const biomeSys = gpu.buildBiomeSystem(biome, wind, biomeTex, renderer);
scene.add(forest.group, undergrowth.group, biomeSys.group);

// ---- Live state & RDR2 atmosphere presets
type AtmoMode = 'day' | 'golden' | 'misty' | 'overcast';
let season: gpu.Season = SCENE_MODE === 'valley' ? 'Autumn' : 'Summer';
let atmo: AtmoMode = (params.get('atmo') as AtmoMode) || (SCENE_MODE === 'mountain' ? 'day' : SCENE_MODE === 'tropical' ? 'golden' : 'day');
let windStrength = 0.85;
let windAnim = true;
let gameBudget = params.get('budget') === '1' || SCENE_MODE === 'park' || SCENE_MODE === 'mountain' || SCENE_MODE === 'tropical' || phone;
let lodBias = phone ? 0.72 : 1.0;
let forceLod = -1;
let smoothLod = true;
let impostors = true;
let debugMode: gpu.HyperDebugMode = 'off';
let crossFadeMode: gpu.HyperCrossFadeMode = 'ign';
let variability = true;
let snow = 0.0;
let wetness = 0.0;
let sssStrength = 0.75;
let sunElevDeg = SCENE_MODE === 'tropical' ? 28 : 26;
let sunAzimDeg = 216;
let showGrass = true, showShrubs = true, showDetails = true;
let camMode: 'hero' | 'ground' | 'canopy' | 'bark' | 'lodramp' | 'overview' | 'topdown' | 'orbit' = 'hero';

const sunDir = new THREE.Vector3();
const sunColor = new THREE.Color();
const GROUND_PAL: Record<gpu.Season, { lush: number; dry: number }> = {
  Spring: { lush: 0x627440, dry: 0x827d4a },
  Summer: { lush: 0x5a6338, dry: 0x8c8354 },
  Autumn: { lush: 0x646238, dry: 0x8b7140 },
  Winter: { lush: 0x545d4e, dry: 0x666052 },
};

function updateAtmosphere(): void {
  const el = THREE.MathUtils.degToRad(sunElevDeg);
  const az = THREE.MathUtils.degToRad(sunAzimDeg);
  sunDir.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
  sun.position.copy(sunDir).multiplyScalar(115);
  uSunDirSky.value.copy(sunDir);

  if (atmo === 'misty') {
    // RDR2 Snowy / Misty Grizzlies forest!
    sunColor.setHex(0xb8c8de);
    sun.intensity = 1.65;
    hemi.color.setHex(0x8fa6c2);
    hemi.groundColor.setHex(0x2c343f);
    hemi.intensity = 1.15;
    uSkyZenith.value.setHex(0x4c6480);
    uSkyHorizon.value.setHex(0x9fb2c4);
    uCloudTint.value.setHex(0xbecbd8);
    uCloudShadow.value.setHex(0x6c7d90);
    uCloudCover.value = 0.85;
    FOG_COLOR.setHex(0x9fb2c4);
    (scene.fog as THREE.FogExp2).density = 0.0145;
  } else if (atmo === 'overcast') {
    sunColor.setHex(0xdcdad2);
    sun.intensity = 2.05;
    hemi.color.setHex(0x9aaec2);
    hemi.groundColor.setHex(0x3a372f);
    hemi.intensity = 1.12;
    uSkyZenith.value.setHex(0x526478);
    uSkyHorizon.value.setHex(0xb6bec4);
    uCloudTint.value.setHex(0xd0d4d8);
    uCloudShadow.value.setHex(0x58606a);
    uCloudCover.value = 0.78;
    FOG_COLOR.setHex(0xb6bec4);
    (scene.fog as THREE.FogExp2).density = 0.0046;
  } else if (atmo === 'golden') {
    sunColor.setHex(0xffd29a);
    sun.intensity = 3.15;
    hemi.color.setHex(0xa8c2e0);
    hemi.groundColor.setHex(0x4d412f);
    hemi.intensity = 0.98;
    uSkyZenith.value.setHex(0x265490);
    uSkyHorizon.value.setHex(0xdccbb0);
    uCloudTint.value.setHex(0xfcecd4);
    uCloudShadow.value.setHex(0x6a6e7e);
    uCloudCover.value = 0.46;
    FOG_COLOR.setHex(0xdccbb0);
    (scene.fog as THREE.FogExp2).density = 0.0032;
  } else {
    // Crisp RDR2 afternoon blue sky with layered sunlit cumulus clouds
    sunColor.setHex(0xfff0d6);
    sun.intensity = 3.05;
    hemi.color.setHex(0xaac8ea);
    hemi.groundColor.setHex(0x4c4836);
    hemi.intensity = 1.06;
    uSkyZenith.value.setHex(0x2c60a0);
    uSkyHorizon.value.setHex(0xbcd0e2);
    uCloudTint.value.setHex(0xf4f6f9);
    uCloudShadow.value.setHex(0x58667a);
    uCloudCover.value = 0.56;
    FOG_COLOR.setHex(0xbcd0e2);
    (scene.fog as THREE.FogExp2).density = SCENE_MODE === 'mountain' ? 0.0044 : 0.0028;
  }
  sun.color.copy(sunColor);
  uSunTint.value.copy(sunColor);
  (scene.fog as THREE.FogExp2).color.copy(FOG_COLOR);
}
updateAtmosphere();

const syncGround = () => {
  const pal = GROUND_PAL[season];
  uGroundGrassCol.value.setHex(pal.lush);
  uGroundDryCol.value.setHex(pal.dry);
  uGroundSnow.value = Math.min(1, snow + (season === 'Winter' ? 0.56 : 0));
};
syncGround();

const lab = createLab('hyper-foliage', [
  {
    kind: 'buttons', label: 'Mood',
    buttons: [
      { id: 'day', label: 'Crisp RDR2', onClick: () => { atmo = 'day'; lab.set('season', 'Summer'); lab.set('snow', 0); updateAtmosphere(); lab.setActiveButton('day'); } },
      { id: 'golden', label: 'Golden Hour', onClick: () => { atmo = 'golden'; lab.set('sun', 18); lab.set('snow', 0); updateAtmosphere(); lab.setActiveButton('golden'); } },
      { id: 'misty', label: 'Misty Pines', onClick: () => { atmo = 'misty'; lab.set('snow', 0.45); updateAtmosphere(); lab.setActiveButton('misty'); } },
      { id: 'overcast', label: 'Overcast', onClick: () => { atmo = 'overcast'; lab.set('snow', 0); updateAtmosphere(); lab.setActiveButton('overcast'); } },
    ],
  },
  { kind: 'section', label: 'Scene & Camera' },
  {
    kind: 'select', id: 'scene', label: 'Scene mode', value: SCENE_MODE, reload: true,
    options: [
      { value: 'mountain', label: 'Mountain Foothills (RDR2 pines, snags, sage, rocks)' },
      { value: 'tropical', label: 'Tropical Coast (palms, fan palms, monstera, agave)' },
      { value: 'valley', label: 'Forest Valley (1,280 trees + meadow)' },
      { value: 'park', label: 'Urban Park (Curbside game budget)' },
      { value: 'arboretum', label: 'All-Species Arboretum' },
    ],
  },
  {
    kind: 'select', id: 'cam', label: 'Camera', value: 'hero',
    options: [
      { value: 'hero', label: 'Hero vista' },
      { value: 'ground', label: 'Grass / flowers / boulders close-up' },
      { value: 'canopy', label: 'Canopy upward' },
      { value: 'bark', label: 'Bark & roots close-up' },
      { value: 'lodramp', label: 'LOD distance ramp' },
      { value: 'overview', label: 'High overview' },
      { value: 'topdown', label: 'Top-down map (82° aerial)' },
      { value: 'orbit', label: 'Free interactive orbit' },
    ],
    onChange: (v) => {
      camMode = v as typeof camMode;
      controls.enabled = camMode === 'orbit';
      if (camMode === 'orbit') { camera.position.set(14, 7.2, 18); controls.target.set(0, 4.4, -5); controls.update(); }
    },
  },
  { kind: 'section', label: 'Budget & LOD' },
  { kind: 'toggle', id: 'budget', label: 'Game budget LOD (Curbside)', value: gameBudget, onChange: (v) => { gameBudget = v; } },
  {
    kind: 'select', id: 'force', label: 'Force LOD tier', value: '-1',
    options: [
      { value: '-1', label: 'Auto' }, { value: '0', label: 'LOD 0' },
      { value: '1', label: 'LOD 1' }, { value: '2', label: 'LOD 2' }, { value: '3', label: 'LOD 3 Impostor' },
    ],
    onChange: (v) => { forceLod = parseInt(v, 10); },
  },
  {
    kind: 'select', id: 'debug', label: 'Diagnostic view', value: 'off',
    options: [
      { value: 'off', label: 'Beauty' }, { value: 'lod', label: 'LOD tiers' },
      { value: 'normals', label: 'World normals' }, { value: 'ao', label: 'Ambient occlusion' },
    ],
    onChange: (v) => { debugMode = v as gpu.HyperDebugMode; },
  },
  { kind: 'slider', id: 'lodbias', label: 'LOD distance bias', min: 0.35, max: 2.5, step: 0.05, value: lodBias, unit: '×', onInput: (v) => { lodBias = v; } },
  { kind: 'toggle', id: 'imp', label: '8×8 Impostors', value: true, onChange: (v) => { impostors = v; } },
  {
    kind: 'select', id: 'cfade', label: 'LOD cross-fade', value: 'ign',
    options: [
      { value: 'ign', label: 'IGN stipple (high quality)' },
      { value: 'bayer4', label: 'Bayer 4×4 checkerboard' },
      { value: 'cut', label: 'Hard cut (hysteresis only)' },
    ],
    onChange: (v) => { crossFadeMode = v as gpu.HyperCrossFadeMode; smoothLod = v !== 'cut'; },
  },
  { kind: 'toggle', id: 'vary', label: 'Multi-variant & grove variety', value: true, onChange: (v) => { variability = v; } },
  { kind: 'section', label: 'Layers & Environment' },
  { kind: 'toggle', id: 'grass', label: 'Grass & tall sedge', value: true, onChange: (v) => { showGrass = v; } },
  { kind: 'toggle', id: 'shrubs', label: 'Shrubs & hedges', value: true, onChange: (v) => { showShrubs = v; } },
  { kind: 'toggle', id: 'details', label: 'Flowers, clover & ferns', value: true, onChange: (v) => { showDetails = v; } },
  { kind: 'select', id: 'season', label: 'Season', value: season, options: (['Spring', 'Summer', 'Autumn', 'Winter'] as const).map((s) => ({ value: s, label: s })), onChange: (v) => { season = v as gpu.Season; syncGround(); } },
  { kind: 'slider', id: 'sss', label: 'Backlit SSS glow', min: 0, max: 2.0, step: 0.05, value: sssStrength, unit: '×', onInput: (v) => { sssStrength = v; } },
  { kind: 'slider', id: 'sun', label: 'Sun elevation', min: 6, max: 72, step: 1, value: sunElevDeg, unit: '°', onInput: (v) => { sunElevDeg = v; updateAtmosphere(); } },
  { kind: 'slider', id: 'snow', label: 'Snow cover', min: 0, max: 1, step: 0.05, value: 0, onInput: (v) => { snow = v; syncGround(); } },
  { kind: 'slider', id: 'wet', label: 'Rain wetness', min: 0, max: 1, step: 0.05, value: 0, onInput: (v) => { wetness = v; uGroundWet.value = v; } },
  { kind: 'slider', id: 'wind', label: 'Wind strength', min: 0, max: 2.6, step: 0.05, value: windStrength, unit: '×', onInput: (v) => { windStrength = v; } },
  { kind: 'toggle', id: 'anim', label: 'Wind animation', value: true, onChange: (v) => { windAnim = v; } },
], { tier });
lab.setBackend(info.backendName);
lab.setActiveButton(atmo);

let camT = 0;
const look = new THREE.Vector3();
function placeCamera(dt: number): void {
  if (camMode === 'orbit') { controls.update(); return; }
  camT += dt;
  if (camMode === 'hero') {
    const a = Math.sin(camT * 0.14) * 0.18;
    const cx = SCENE_MODE === 'park' ? 4.8 : SCENE_MODE === 'tropical' ? 2.5 : SCENE_MODE === 'mountain' ? 2.2 : 4.2;
    const cz = SCENE_MODE === 'tropical' ? 18.0 : SCENE_MODE === 'mountain' ? 21.0 : 16.0;
    const yOff = SCENE_MODE === 'mountain' ? 5.2 : SCENE_MODE === 'tropical' ? 3.8 : 3.4;
    camera.position.set(Math.sin(a) * 10 + cx, heightAt(cx, cz) + yOff, Math.cos(a) * 6 + cz - 6);
    look.set(SCENE_MODE === 'mountain' ? -1.5 : 0.0, SCENE_MODE === 'mountain' ? 6.2 : 4.6, SCENE_MODE === 'mountain' ? -14.0 : -6.5);
  } else if (camMode === 'ground') {
    const cx = 2.0, cz = SCENE_MODE === 'arboretum' ? 10.6 : 11.2;
    camera.position.set(cx + Math.sin(camT * 0.15) * 1.8, heightAt(cx, cz) + 1.15, cz);
    look.set(-1.5, heightAt(-1.5, -2.0) + 1.1, -2.5);
  } else if (camMode === 'canopy') {
    camera.position.set(-2.5, 1.9, -2.0); look.set(-2.5, 10.5, -9.5);
  } else if (camMode === 'bark') {
    const tx = SCENE_MODE === 'mountain' ? -8.5 : -8.5, tz = SCENE_MODE === 'mountain' ? -5.0 : -4.0;
    camera.position.set(tx + 3.1, heightAt(tx, tz) + 1.6, tz + 3.5); look.set(tx, heightAt(tx, tz) + 2.0, tz);
  } else if (camMode === 'lodramp') {
    const dist = 16 + (Math.sin(camT * 0.24) * 0.5 + 0.5) * 140;
    camera.position.set(0, heightAt(0, dist) + 4.5 + dist * 0.14, dist); look.set(0, 4.8, -8);
  } else if (camMode === 'overview') {
    const a = camT * 0.06, r = SCENE_MODE === 'park' ? 54 : 84;
    camera.position.set(Math.sin(a) * r, SCENE_MODE === 'park' ? 28 : 42, Math.cos(a) * r); look.set(0, 4, -8);
  } else if (camMode === 'topdown') {
    // True near-nadir aerial view (~82°) for inspecting top-down canopy caps, palms & ground tiling!
    const h = SCENE_MODE === 'park' ? 56 : SCENE_MODE === 'arboretum' ? 48 : SCENE_MODE === 'tropical' ? 50 : 62;
    camera.position.set(0, h, 8.5);
    look.set(0, 0, -4.5);
  }
  camera.lookAt(look);
  camera.updateMatrixWorld();
}

const NO_BOAT = new THREE.Vector4(0, 0, 0, 0);
const forestOpts = (): gpu.HyperForestOptions => ({ season, sunDir, sunColor, windAnim, lodBias, forceLod, smoothLod, impostors, culling: true, debugMode, snow, wetness, sssStrength, gameBudget, shadowLod1: false, crossFadeMode, variability });
const underOpts = (): gpu.HyperUndergrowthOptions => ({ season, sunDir, sunColor, windAnim, snow, wetness, sssStrength, showGrass, showShrubs, showDetails, grassFadeStart: gameBudget ? 22 : 28, grassFadeEnd: gameBudget ? 44 : 56 });
const biomeOpts = (): gpu.BiomeOptions => ({ season, sunDir, sunColor, windAnim, snow, wetness, sssStrength, lodBias, gameBudget, forceLod, smoothLod, impostors, debugMode, crossFadeMode, variability });

placeCamera(0);
wind.update(0, 0, windStrength, camera, NO_BOAT);
forest.update(camera, forestOpts());
undergrowth.update(underOpts());
biomeSys.update(camera, biomeOpts());
await load.step('shaders');
await renderer.compileAsync(scene, camera);
lab.apply();
syncGround();

bindViewportResize(renderer.domElement, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});

const totalVramMb = () => (texLib.vramBytes + biomeTex.vramBytes + forest.stats().impostorVramBytes + biomeSys.stats().impostorVramBytes) / (1024 * 1024);

let frames = 0, elapsed = 0, last = measuring ? 0 : performance.now(), fpsEma = 60;
function frame(now: number): void {
  if (!measuring) requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  fpsEma += (1 / dt - fpsEma) * 0.05;
  last = now; elapsed += dt; frames++;
  placeCamera(dt);
  wind.update(dt, elapsed, windAnim ? windStrength : 0, camera, NO_BOAT);
  forest.update(camera, forestOpts());
  undergrowth.update(underOpts());
  biomeSys.update(camera, biomeOpts());
  renderer.info.reset();
  renderer.render(scene, camera);
  if (frames % 12 === 0) {
    const s = forest.stats(), b = biomeSys.stats();
    lab.setStats(
      `${fpsEma.toFixed(0)} fps · ${renderer.info.render.drawCalls} draws · ${Math.round(renderer.info.render.triangles / 1000)}k tris · ${totalVramMb().toFixed(1)} MB VRAM · ` +
      `T:${s.total + b.trees} L0:${s.lod0 + b.lod0} L1:${s.lod1 + b.lod1} L2:${s.lod2 + b.lod2} IMP:${s.impostors + b.impostors}`,
    );
  }
}
if (measuring) meter({ renderer })!(frame);
else requestAnimationFrame(frame);
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({
    backend: info.backendName, tier, scene: SCENE_MODE, frames,
    draws: renderer.info.render.drawCalls,
    triangles: renderer.info.render.triangles,
    vramMb: Number(totalVramMb().toFixed(2)),
    forest: forest.stats(),
    undergrowth: undergrowth.stats(),
    biome: biomeSys.stats(),
  }),
  lab,
  setCamera: (mode: typeof camMode) => lab.set('cam', mode),
};
