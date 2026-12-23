/**
 * Feature experiment v2: Game-budget, volumetric botanical trees & complete undergrowth suite.
 *
 * Includes:
 *  - 4 volumetric tree species (oak, birch, spruce, maple) with sub-crown bent normals, deep cavity AO,
 *    bark crevice PBR, directional backlit SSS, and 4-tier LOD -> compact 8×8 2-RT impostors (-92% VRAM!).
 *  - Complete undergrowth suite sharing one 2×2 atlas: multi-blade curved meadow grass, tall sedge grass,
 *    broadleaf shrubs, trimmed park hedges, wildflowers, clover/ivy groundcover, and woodland ferns.
 *  - 3 scenes: `valley` (1,280-tree forest), `park` (Urban Park at Curbside budget), `arboretum` (showcase).
 *
 * URL params: `?scene=valley|park|arboretum`, `?cam=hero|ground|canopy|bark|lodramp|overview|orbit`,
 * `?season=Spring|Summer|Autumn|Winter`, `?force=-1|0|1|2|3`, `?debug=off|lod|normals|ao`,
 * `?budget=0|1`, `?lodbias=`, `?imp=0|1`, `?smooth=0|1`, `?snow=`, `?wet=`, `?sss=`, `?sun=`, `?wind=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  abs, cameraViewMatrix, clamp, cross, dot, float, Fn, max, mix, normalWorldGeometry, normalize,
  positionLocal, positionWorld, pow, select, sin, smoothstep, texture, uniform, vec3, vec4,
} from 'three/tsl';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

const load = startLoading('hyper-foliage', [STAGE.renderer, STAGE.assets, STAGE.scene, STAGE.shaders]);
await load.step('renderer');

const params = new URLSearchParams(location.search);
const tier = tierFromUrlOrDevice();
const phone = tier === 'phone';
const rawScene = params.get('scene');
const SCENE_MODE: 'valley' | 'park' | 'arboretum' =
  rawScene === 'park' ? 'park' : rawScene === 'arboretum' ? 'arboretum' : 'valley';

const info = await gpu.createGpuRenderer({
  forceWebGL: backendFromUrl() === 'webgl',
  onFatal: load.fail,
});
const renderer = info.renderer;
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, phone ? 1.4 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);

// ---- Rolling woodland / landscaped park terrain
function heightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (SCENE_MODE === 'park') {
    const lawn = Math.sin(x * 0.05) * Math.cos(z * 0.05) * 0.22;
    const pathFlat = THREE.MathUtils.smoothstep(Math.abs(x - Math.sin(z * 0.055) * 3.5), 2.0, 6.0);
    return lawn * pathFlat + THREE.MathUtils.smoothstep(r, 48, 120) * 5.0;
  }
  if (SCENE_MODE === 'arboretum') {
    return Math.sin(x * 0.08) * Math.cos(z * 0.07) * 0.20 + THREE.MathUtils.smoothstep(r, 34, 120) * 5.5;
  }
  const glade = THREE.MathUtils.smoothstep(r, 12, 52);
  const undulate = (Math.sin(x * 0.065) * Math.cos(z * 0.055) * 1.4 + Math.sin(x * 0.025 + 1.2) * Math.cos(z * 0.028 - 0.6) * 4.2) * glade;
  const ridge = THREE.MathUtils.smoothstep(r, 68, 220) * 26.0;
  return undulate + ridge;
}

const scene = new THREE.Scene();
const FOG_COLOR = new THREE.Color(0xcbd5df);
scene.fog = new THREE.FogExp2(FOG_COLOR, SCENE_MODE === 'valley' ? 0.0026 : 0.0030);

const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.12, 760);
camera.layers.enable(gpu.NO_DEPTH); // Required so 8×8 hemi-octahedral impostors render

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 0.9;
controls.maxDistance = 240;

// ---- Atmospheric sky dome with warm golden-hour Mie glow
const uSunDirSky = uniform(new THREE.Vector3(-0.6, 0.36, -0.71).normalize());
const uSkyZenith = uniform(new THREE.Color(0x234e8a));
const uSkyHorizon = uniform(new THREE.Color(0xd2dce4));
const uSunTint = uniform(new THREE.Color(1.0, 0.84, 0.60));
const skyGeo = new THREE.SphereGeometry(520, 28, 14);
const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
skyMat.lights = false;
skyMat.colorNode = Fn(() => {
  const dir = normalize(positionLocal);
  const h = clamp(dir.y, 0.0, 1.0);
  const base = mix(uSkyHorizon, uSkyZenith, pow(h, 0.55));
  const mu = max(dot(dir, uSunDirSky), 0.0);
  const mie = pow(mu, 10.0).mul(0.28).add(pow(mu, 220.0).mul(2.2));
  return base.add(uSunTint.mul(mie));
})();
const skyDome = new THREE.Mesh(skyGeo, skyMat);
skyDome.renderOrder = -10;
scene.add(skyDome);

// ---- Crisp cinematic key-to-fill lighting (NO washed-out hemisphere fog!)
const sun = new THREE.DirectionalLight(0xffe0b2, 3.25);
sun.castShadow = true;
sun.shadow.mapSize.set(phone ? 1024 : 2048, phone ? 1024 : 2048);
const shSize = SCENE_MODE === 'valley' ? 58 : 34;
sun.shadow.camera.left = -shSize;
sun.shadow.camera.right = shSize;
sun.shadow.camera.top = shSize;
sun.shadow.camera.bottom = -shSize;
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 250;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.035;
// Strong dark-cool sky / warm soil contrast gives trees sculptural 3D volume instead of flat paper!
const hemi = new THREE.HemisphereLight(0x9ec4ed, 0x463e2c, 1.12);
const fill = new THREE.DirectionalLight(0x98bce8, 0.38);
fill.position.set(55, 30, 48);
scene.add(sun, hemi, fill);

// ---- Compact procedural botanical PBR textures & shared 2×2 atlases (zero downloads!)
await load.step('assets');
const barkRes = phone ? 128 : 256;
const leafRes = phone ? 256 : 256;
const texLib = gpu.buildHyperTextureLibrary(barkRes, leafRes);

// ---- Ground mesh seamlessly matched to our multi-blade grass & park walkways
await load.step('scene');
const groundGeo = new THREE.PlaneGeometry(540, 540, 112, 112);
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
const uGroundGrassCol = uniform(new THREE.Color(0x526e2a));
const uGroundDryCol = uniform(new THREE.Color(0x7c6838));
const uIsPark = uniform(SCENE_MODE === 'park' ? 1 : 0);
const floorAlb = texture(texLib.floor.albedo);
const floorNrm = texture(texLib.floor.normal);
const floorRgh = texture(texLib.floor.roughness);
const groundMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
groundMat.colorNode = Fn(() => {
  const uvW = positionWorld.xz.mul(0.28);
  const uvMacro = positionWorld.xz.mul(0.048);
  const c1 = floorAlb.sample(uvW).rgb;
  const c2 = floorAlb.sample(uvMacro).rgb;
  const litter = mix(c1, c2, 0.34).mul(1.08);

  // Seamless turf blend matches the 3D grass root-to-mid colors across open meadow & park lawns
  const patch = clamp(
    sin(positionWorld.x.mul(0.14)).mul(sin(positionWorld.z.mul(0.11)))
      .add(sin(positionWorld.x.mul(0.055).add(positionWorld.z.mul(0.07))).mul(0.6))
      .mul(0.32).add(0.45),
    0.0,
    1.0,
  );
  const turf = mix(uGroundGrassCol.rgb, uGroundDryCol.rgb, patch.mul(0.46)).mul(mix(float(0.68), float(1.12), c1.g));
  const distPath = abs(positionWorld.x.sub(sin(positionWorld.z.mul(0.055)).mul(3.5)));
  const isPath = smoothstep(2.6, 1.85, distPath).mul(uIsPark);
  const gravel = vec3(0.46, 0.43, 0.38).mul(mix(float(0.84), float(1.14), c1.r));

  const lawnMix = select(uIsPark.greaterThan(0.5), float(0.84), float(0.56));
  const base0 = mix(litter, turf, lawnMix);
  const base1 = mix(base0, gravel, isPath);
  const wetDark = mix(float(1.0), float(0.62), uGroundWet);
  return mix(base1.mul(wetDark), vec3(0.88, 0.92, 0.97), uGroundSnow);
})();
groundMat.normalNode = Fn(() => {
  const uvW = positionWorld.xz.mul(0.28);
  const nXY = floorNrm.sample(uvW).xy.mul(2.0).sub(1.0).mul(0.85);
  const Nw = normalWorldGeometry;
  const upRef = select(abs(Nw.y).greaterThan(0.92), vec3(1, 0, 0), vec3(0, 1, 0));
  const T = normalize(cross(upRef, Nw));
  const B = cross(Nw, T);
  const pertW = normalize(Nw.add(T.mul(nXY.x)).add(B.mul(nXY.y)));
  return normalize(cameraViewMatrix.mul(vec4(pertW, 0)).xyz);
})();
groundMat.roughnessNode = Fn(() => {
  const r = floorRgh.sample(positionWorld.xz.mul(0.28)).g;
  return clamp(mix(r, float(0.24), uGroundWet.mul(0.75)), 0.18, 0.98);
})();
const ground = new THREE.Mesh(groundGeo, groundMat);
ground.receiveShadow = true;
scene.add(ground);

// ---- Deterministic PRNG
function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = makeRng(20261223);

const spots: gpu.HyperTreeSpot[] = [];
const under: gpu.HyperUndergrowthLayout = {
  grass: [],
  tallGrass: [],
  shrubs: [],
  hedges: [],
  flowers: [],
  groundcover: [],
  ferns: [],
};

const pathCenterX = (z: number) => Math.sin(z * 0.055) * 3.5;
const isOnParkPath = (x: number, z: number, pad = 2.4) => SCENE_MODE === 'park' && Math.abs(x - pathCenterX(z)) < pad;

const pushClumpRing = (
  cx: number, cz: number,
  fernsN: number, cloverN: number, tallN: number,
  rMin: number, rMax: number,
) => {
  for (let i = 0; i < fernsN; i++) {
    const a = rng() * Math.PI * 2, rad = rMin + rng() * (rMax - rMin);
    const fx = cx + Math.cos(a) * rad, fz = cz + Math.sin(a) * rad;
    if (isOnParkPath(fx, fz)) continue;
    under.ferns.push({ x: fx, y: heightAt(fx, fz), z: fz, scale: 0.72 + rng() * 0.65, rotY: rng() * Math.PI * 2 });
  }
  for (let i = 0; i < cloverN; i++) {
    const a = rng() * Math.PI * 2, rad = rMin * 0.75 + rng() * (rMax * 0.9 - rMin * 0.75);
    const gx = cx + Math.cos(a) * rad, gz = cz + Math.sin(a) * rad;
    if (isOnParkPath(gx, gz)) continue;
    under.groundcover.push({ x: gx, y: heightAt(gx, gz), z: gz, scale: 0.85 + rng() * 0.85, rotY: rng() * Math.PI * 2 });
  }
  for (let i = 0; i < tallN; i++) {
    const a = rng() * Math.PI * 2, rad = rMin + rng() * (rMax - rMin + 1.0);
    const tx = cx + Math.cos(a) * rad, tz = cz + Math.sin(a) * rad;
    if (isOnParkPath(tx, tz)) continue;
    under.tallGrass.push({ x: tx, y: heightAt(tx, tz), z: tz, scale: 0.78 + rng() * 0.55, rotY: rng() * Math.PI * 2, seed: rng() });
  }
};

const scatterGrassField = (targetCount: number, radius: number, excludeCenter = 0) => {
  let attempts = 0;
  while (under.grass.length < targetCount && attempts < targetCount * 6) {
    attempts++;
    const a = rng() * Math.PI * 2;
    // Denser near focal foreground, gracefully thinning toward outer radius
    const r = excludeCenter + Math.pow(rng(), 0.72) * (radius - excludeCenter);
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r - 4.0;
    if (isOnParkPath(x, z, 2.35)) continue;
    const clumpPatch = Math.sin(x * 0.16) * Math.cos(z * 0.14);
    if (clumpPatch < -0.58 && rng() < 0.75) continue;
    under.grass.push({
      x, y: heightAt(x, z), z,
      scale: 0.78 + rng() * 0.66,
      scaleY: 0.65 + (clumpPatch * 0.5 + 0.5) * 0.65 + rng() * 0.25,
      rotY: rng() * Math.PI * 2,
      seed: rng(),
    });
  }
};

if (SCENE_MODE === 'park') {
  // Curated Curbside-budget Urban Park: ~92 trees, trimmed hedges along curved walkway, shrubs, flower beds & lush grass!
  for (let z = -34; z <= 32; z += 4.2) {
    const px = pathCenterX(z);
    for (const side of [-1, 1]) {
      const hx = px + side * 3.15;
      const dx = pathCenterX(z + 1) - pathCenterX(z - 1);
      const yaw = Math.atan2(dx, 2) + Math.PI * 0.5;
      under.hedges.push({ x: hx, y: heightAt(hx, z), z, rotY: yaw, scale: 1.0, length: 3.6, depth: 0.92, height: 0.95 });
      if (rng() < 0.85) {
        const fx = px + side * 4.25;
        under.flowers.push({ x: fx, y: heightAt(fx, z + (rng() - 0.5) * 2.0), z: z + (rng() - 0.5) * 2.0, scale: 0.9 + rng() * 0.45, rotY: rng() * Math.PI * 2, seed: rng() });
      }
    }
  }
  const parkHeroes: [number, number, gpu.HyperSpecies, number][] = [
    [-9.5, -5.0, 'oak', 1.10],
    [10.0, -7.5, 'maple', 1.05],
    [11.5, 6.0, 'birch', 1.02],
    [-12.0, 8.5, 'maple', 0.98],
    [-16.5, -15.0, 'spruce', 1.08],
    [16.0, -18.0, 'oak', 1.08],
    [-4.5, -24.0, 'birch', 1.04],
  ];
  for (const [x, z, sp, sc] of parkHeroes) {
    spots.push({ x, y: heightAt(x, z), z, rotY: rng() * Math.PI * 2, scaleXZ: sc, scaleY: sc, species: sp, seed: rng() });
    pushClumpRing(x, z, 3, 5, 4, 1.5, 3.8);
  }
  // Clustered ornamental shrubs framing lawn edges
  for (let i = 0; i < 42; i++) {
    const a = rng() * Math.PI * 2, r = 6.5 + rng() * 28;
    const x = Math.cos(a) * r, z = Math.sin(a) * r - 4;
    if (isOnParkPath(x, z, 4.4)) continue;
    under.shrubs.push({ x, y: heightAt(x, z), z, scale: 0.78 + rng() * 0.62, rotY: rng() * Math.PI * 2, seed: rng() });
    if (rng() < 0.7) {
      under.flowers.push({ x: x + (rng() - 0.5) * 2.2, y: heightAt(x, z), z: z + (rng() - 0.5) * 2.2, scale: 0.85 + rng() * 0.4, rotY: rng() * Math.PI * 2, seed: rng() });
    }
  }
  // Outer skyline ring of park/city-edge trees
  const targetTrees = phone ? 58 : 96;
  while (spots.length < targetTrees) {
    const a = rng() * Math.PI * 2, r = 22 + rng() * 72;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (isOnParkPath(x, z, 5.2)) continue;
    const sp = gpu.HYPER_SPECIES[Math.floor(rng() * 4)];
    const sc = 0.82 + rng() * 0.42;
    spots.push({ x, y: heightAt(x, z), z, rotY: rng() * Math.PI * 2, scaleXZ: sc, scaleY: sc * (0.9 + rng() * 0.2), species: sp, seed: rng() });
  }
  scatterGrassField(phone ? 750 : 1850, 44);
} else if (SCENE_MODE === 'arboretum') {
  // Showcase grove: all 4 hero trees + labeled beds of grass, tall sedge, shrub, hedge, flowers, clover & ferns!
  const heroes: [number, number, gpu.HyperSpecies, number, number][] = [
    [-9.5, -2.5, 'oak', 1.12, 0.4],
    [0.0, -5.0, 'maple', 1.06, 1.2],
    [9.2, -3.0, 'birch', 1.05, 2.5],
    [18.2, -6.0, 'spruce', 1.06, 0.8],
    [-18.8, -6.5, 'spruce', 1.0, 2.1],
    [-13.5, -18.5, 'birch', 1.0, 0.9],
    [5.0, -20.5, 'oak', 1.05, 1.7],
  ];
  for (const [x, z, sp, sc, rot] of heroes) {
    spots.push({ x, y: heightAt(x, z), z, rotY: rot, scaleXZ: sc, scaleY: sc, species: sp, seed: rng() });
    pushClumpRing(x, z, 5, 6, 6, 1.5, 4.4);
  }
  // Foreground botanical display samples
  under.hedges.push({ x: -5.2, y: heightAt(-5.2, 4.8), z: 4.8, rotY: 0.18, scale: 1.0, length: 3.4, depth: 0.95, height: 1.0 });
  under.shrubs.push(
    { x: -1.5, y: heightAt(-1.5, 5.2), z: 5.2, scale: 1.05, rotY: 0.4, seed: 0.2 },
    { x: 0.3, y: heightAt(0.3, 5.7), z: 5.7, scale: 0.82, rotY: 1.8, seed: 0.65 },
    { x: 6.2, y: heightAt(6.2, 4.6), z: 4.6, scale: 1.15, rotY: 0.9, seed: 0.8 },
  );
  for (let i = 0; i < 42; i++) {
    const x = -8 + rng() * 18, z = 2.0 + rng() * 9.5;
    under.flowers.push({ x, y: heightAt(x, z), z, scale: 0.85 + rng() * 0.5, rotY: rng() * Math.PI * 2, seed: rng() });
  }
  for (let i = 0; i < 55; i++) {
    const a = (i / 55) * Math.PI * 2 + (rng() - 0.5) * 0.12;
    const r = 40 + rng() * 82;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const sp = gpu.HYPER_SPECIES[i % 4];
    const sc = 0.88 + rng() * 0.45;
    spots.push({ x, y: heightAt(x, z), z, rotY: rng() * Math.PI * 2, scaleXZ: sc, scaleY: sc * (0.9 + rng() * 0.22), species: sp, seed: rng() });
  }
  scatterGrassField(phone ? 850 : 1900, 42);
} else {
  // Full Forest Valley: 1,280 trees desktop / 480 phone + lush glade meadow & understory layers!
  const heroGrove: [number, number, gpu.HyperSpecies, number][] = [
    [-8.5, -4.0, 'oak', 1.14],
    [1.2, -8.5, 'maple', 1.08],
    [9.8, -5.0, 'birch', 1.04],
    [-17.5, -10.0, 'spruce', 1.08],
    [17.8, -12.5, 'spruce', 1.04],
    [-3.5, -19.0, 'birch', 1.02],
    [7.5, -22.5, 'oak', 1.10],
  ];
  for (const [x, z, sp, sc] of heroGrove) {
    spots.push({ x, y: heightAt(x, z), z, rotY: rng() * Math.PI * 2, scaleXZ: sc, scaleY: sc, species: sp, seed: rng() });
    pushClumpRing(x, z, 6, 7, 6, 1.4, 4.6);
  }

  // Lush understory shrubs & wildflower drifts ringing the foreground glade
  for (let i = 0; i < (phone ? 28 : 56); i++) {
    const a = rng() * Math.PI * 2, r = 6.0 + rng() * 34;
    const x = Math.cos(a) * r, z = Math.sin(a) * r - 4;
    if (Math.abs(x) < 4.5 && z > 2 && z < 20) continue;
    under.shrubs.push({ x, y: heightAt(x, z), z, scale: 0.78 + rng() * 0.72, rotY: rng() * Math.PI * 2, seed: rng() });
    if (rng() < 0.8) {
      for (let k = 0; k < 2; k++) {
        const fx = x + (rng() - 0.5) * 4.0, fz = z + (rng() - 0.5) * 4.0;
        under.flowers.push({ x: fx, y: heightAt(fx, fz), z: fz, scale: 0.82 + rng() * 0.52, rotY: rng() * Math.PI * 2, seed: rng() });
      }
    }
  }

  const targetTrees = phone ? 480 : 1280;
  let attempts = 0;
  while (spots.length < targetTrees && attempts < 20000) {
    attempts++;
    const x = (rng() - 0.5) * 410;
    const z = (rng() - 0.5) * 410;
    const r = Math.hypot(x, z);
    if (r < 17 || r > 200) continue;
    if (Math.abs(x) < 9.0 && z > -2 && z < 32) continue;
    const h = heightAt(x, z);
    const p = rng();
    const sp: gpu.HyperSpecies = h > 10
      ? (p < 0.62 ? 'spruce' : p < 0.80 ? 'birch' : p < 0.92 ? 'oak' : 'maple')
      : (p < 0.28 ? 'oak' : p < 0.54 ? 'maple' : p < 0.78 ? 'birch' : 'spruce');
    const sc = 0.76 + rng() * 0.56;
    spots.push({
      x, y: h, z,
      rotY: rng() * Math.PI * 2,
      scaleXZ: sc,
      scaleY: sc * (0.86 + rng() * 0.28),
      species: sp,
      seed: rng(),
    });
    if (r < 42 && under.ferns.length < (phone ? 110 : 210)) pushClumpRing(x, z, 2, 1, 2, 1.3, 3.6);
  }
  scatterGrassField(phone ? 1050 : 2400, 48);
  // Extra wildflower pockets across the sunlit foreground meadow
  for (let i = 0; i < (phone ? 60 : 130); i++) {
    const x = (rng() - 0.5) * 38, z = -10 + rng() * 26;
    under.flowers.push({ x, y: heightAt(x, z), z, scale: 0.78 + rng() * 0.52, rotY: rng() * Math.PI * 2, seed: rng() });
  }
}

const wind = gpu.buildWind();
const forest = gpu.buildHyperForest(spots, [], renderer, wind, texLib, { impostorCell: phone ? 48 : 64 });
const undergrowth = gpu.buildHyperUndergrowth(under, wind, texLib);
scene.add(forest.group, undergrowth.group);

// ---- Live state driven by lab controls
let season: gpu.Season = 'Autumn';
let windStrength = 0.85;
let windAnim = true;
let gameBudget = params.get('budget') === '1' || SCENE_MODE === 'park' || phone;
let lodBias = phone ? 0.72 : 1.0;
let forceLod = -1;
let smoothLod = true;
let impostors = true;
let debugMode: gpu.HyperDebugMode = 'off';
let snow = 0.0;
let wetness = 0.0;
let sssStrength = 0.85;
let sunElevDeg = 22;
let sunAzimDeg = 216;
let showGrass = true;
let showShrubs = true;
let showDetails = true;
let camMode: 'hero' | 'ground' | 'canopy' | 'bark' | 'lodramp' | 'overview' | 'orbit' = 'hero';

const sunDir = new THREE.Vector3();
const sunColor = new THREE.Color();
const GROUND_PAL: Record<gpu.Season, { lush: number; dry: number }> = {
  Spring: { lush: 0x5c8032, dry: 0x7a7438 },
  Summer: { lush: 0x4b6e26, dry: 0x867a42 },
  Autumn: { lush: 0x5b6c2b, dry: 0x846834 },
  Winter: { lush: 0x4f5a4a, dry: 0x625c4e },
};

function updateSun(): void {
  const el = THREE.MathUtils.degToRad(sunElevDeg);
  const az = THREE.MathUtils.degToRad(sunAzimDeg);
  sunDir.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
  sun.position.copy(sunDir).multiplyScalar(115);
  uSunDirSky.value.copy(sunDir);

  const warmT = THREE.MathUtils.clamp(1 - (sunElevDeg - 6) / 36, 0, 1);
  sunColor.setRGB(1.0, 0.94 - warmT * 0.18, 0.85 - warmT * 0.34);
  sun.color.copy(sunColor);
  sun.intensity = 3.05 + (1 - warmT * 0.18) * 0.95;
  uSunTint.value.copy(sunColor);
  uSkyHorizon.value.setRGB(0.76 + warmT * 0.16, 0.80 - warmT * 0.08, 0.86 - warmT * 0.26);
  uSkyZenith.value.setRGB(0.13 + warmT * 0.05, 0.31 - warmT * 0.04, 0.58 - warmT * 0.05);
  FOG_COLOR.copy(uSkyHorizon.value);
  (scene.fog as THREE.FogExp2).color.copy(FOG_COLOR);
  hemi.intensity = 1.08 + (1 - warmT) * 0.24;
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

const syncGround = () => {
  const pal = GROUND_PAL[season];
  uGroundGrassCol.value.setHex(pal.lush);
  uGroundDryCol.value.setHex(pal.dry);
  uGroundSnow.value = Math.min(1, snow + (season === 'Winter' ? 0.56 : 0));
};
syncGround();

const lab = createLab('hyper-foliage', [
  {
    kind: 'buttons', label: 'Presets',
    buttons: [
      { id: 'golden', label: 'Golden Autumn', onClick: () => { lab.set('season', 'Autumn'); lab.set('sun', 20); lab.set('snow', 0); lab.set('wet', 0); lab.set('sss', 0.95); lab.setActiveButton('golden'); } },
      { id: 'summer', label: 'Lush Summer', onClick: () => { lab.set('season', 'Summer'); lab.set('sun', 38); lab.set('snow', 0); lab.set('wet', 0); lab.set('sss', 0.80); lab.setActiveButton('summer'); } },
      { id: 'rain', label: 'Rain Forest', onClick: () => { lab.set('season', 'Spring'); lab.set('sun', 28); lab.set('snow', 0); lab.set('wet', 0.9); lab.set('wind', 1.5); lab.setActiveButton('rain'); } },
      { id: 'winter', label: 'Frosted Winter', onClick: () => { lab.set('season', 'Winter'); lab.set('sun', 16); lab.set('snow', 0.65); lab.set('wet', 0); lab.setActiveButton('winter'); } },
    ],
  },
  { kind: 'section', label: 'Scene & Camera' },
  {
    kind: 'select', id: 'scene', label: 'Scene mode', value: SCENE_MODE, reload: true,
    options: [
      { value: 'valley', label: 'Forest Valley (1,280 trees + meadow)' },
      { value: 'park', label: 'Urban Park (Curbside game budget)' },
      { value: 'arboretum', label: 'Hero Arboretum (all foliage types)' },
    ],
  },
  {
    kind: 'select', id: 'cam', label: 'Camera', value: 'hero',
    options: [
      { value: 'hero', label: 'Hero grove (3/4 backlit)' },
      { value: 'ground', label: 'Meadow / grass / flowers close-up' },
      { value: 'canopy', label: 'Canopy upward (volumetric SSS)' },
      { value: 'bark', label: 'Bark & roots close-up' },
      { value: 'lodramp', label: 'LOD distance ramp' },
      { value: 'overview', label: 'High valley overview' },
      { value: 'orbit', label: 'Free interactive orbit' },
    ],
    onChange: (v) => {
      camMode = v as typeof camMode;
      controls.enabled = camMode === 'orbit';
      if (camMode === 'orbit') {
        camera.position.set(14, 7.2, 18);
        controls.target.set(0, 4.4, -5);
        controls.update();
      }
    },
  },
  { kind: 'section', label: 'Budget & 4-Tier LOD' },
  { kind: 'toggle', id: 'budget', label: 'Game budget LOD (Curbside)', value: gameBudget, onChange: (v) => { gameBudget = v; } },
  {
    kind: 'select', id: 'force', label: 'Force LOD tier', value: '-1',
    options: [
      { value: '-1', label: 'Auto (projected area)' },
      { value: '0', label: 'LOD 0 (Volumetric hero)' },
      { value: '1', label: 'LOD 1 (Mid simplified)' },
      { value: '2', label: 'LOD 2 (Far coarse mesh)' },
      { value: '3', label: 'LOD 3 (8×8 2-RT Impostor)' },
    ],
    onChange: (v) => { forceLod = parseInt(v, 10); },
  },
  {
    kind: 'select', id: 'debug', label: 'Diagnostic view', value: 'off',
    options: [
      { value: 'off', label: 'Beauty (volumetric PBR + SSS)' },
      { value: 'lod', label: 'LOD tiers (green/yellow/orange/red/cyan)' },
      { value: 'normals', label: 'Crown lobe world normals' },
      { value: 'ao', label: 'Crown & root ambient occlusion' },
    ],
    onChange: (v) => { debugMode = v as gpu.HyperDebugMode; },
  },
  { kind: 'slider', id: 'lodbias', label: 'LOD distance bias', min: 0.35, max: 2.5, step: 0.05, value: lodBias, unit: '×', onInput: (v) => { lodBias = v; } },
  { kind: 'toggle', id: 'imp', label: '8×8 Impostors (LOD 3)', value: true, onChange: (v) => { impostors = v; } },
  { kind: 'toggle', id: 'smooth', label: 'Smooth Bayer cross-fade', value: true, onChange: (v) => { smoothLod = v; } },
  { kind: 'section', label: 'Foliage Layers' },
  { kind: 'toggle', id: 'grass', label: 'Meadow & tall grass', value: true, onChange: (v) => { showGrass = v; } },
  { kind: 'toggle', id: 'shrubs', label: 'Shrubs & trimmed hedges', value: true, onChange: (v) => { showShrubs = v; } },
  { kind: 'toggle', id: 'details', label: 'Flowers, clover & ferns', value: true, onChange: (v) => { showDetails = v; } },
  { kind: 'section', label: 'Botanical Realism' },
  {
    kind: 'select', id: 'season', label: 'Season', value: season,
    options: (['Spring', 'Summer', 'Autumn', 'Winter'] as const).map((s) => ({ value: s, label: s })),
    onChange: (v) => { season = v as gpu.Season; syncGround(); },
  },
  { kind: 'slider', id: 'sss', label: 'Backlit SSS glow', min: 0, max: 2.0, step: 0.05, value: sssStrength, unit: '×', onInput: (v) => { sssStrength = v; } },
  { kind: 'slider', id: 'sun', label: 'Sun elevation', min: 6, max: 72, step: 1, value: sunElevDeg, unit: '°', onInput: (v) => { sunElevDeg = v; updateSun(); } },
  { kind: 'slider', id: 'snow', label: 'Snow cover', min: 0, max: 1, step: 0.05, value: 0, onInput: (v) => { snow = v; syncGround(); } },
  { kind: 'slider', id: 'wet', label: 'Rain wetness', min: 0, max: 1, step: 0.05, value: 0, onInput: (v) => { wetness = v; uGroundWet.value = v; } },
  { kind: 'section', label: 'Hierarchical Wind' },
  { kind: 'slider', id: 'wind', label: 'Strength', min: 0, max: 2.6, step: 0.05, value: windStrength, unit: '×', onInput: (v) => { windStrength = v; } },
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
    const a = Math.sin(camT * 0.14) * 0.20;
    const cx = SCENE_MODE === 'park' ? 5.0 : 4.2;
    const cz = SCENE_MODE === 'park' ? 16.5 : 15.5;
    camera.position.set(Math.sin(a) * 14 + cx, heightAt(cx, cz) + 3.4, Math.cos(a) * 14 + 2.0);
    look.set(SCENE_MODE === 'park' ? -0.5 : -1.2, 4.6, -6.5);
  } else if (camMode === 'ground') {
    const cx = SCENE_MODE === 'arboretum' ? 1.5 : 2.6;
    const cz = SCENE_MODE === 'arboretum' ? 11.2 : 10.2;
    camera.position.set(cx + Math.sin(camT * 0.15) * 2.2, heightAt(cx, cz) + 1.15, cz);
    look.set(SCENE_MODE === 'arboretum' ? -1.2 : -1.5, heightAt(-1.5, -2.0) + 1.05, -2.5);
  } else if (camMode === 'canopy') {
    const a = camT * 0.12;
    camera.position.set(Math.cos(a) * 3.0 - 2.8, 1.85, Math.sin(a) * 3.0 - 2.0);
    look.set(-2.5, 10.2, -9.5);
  } else if (camMode === 'bark') {
    const tx = SCENE_MODE === 'arboretum' ? -9.5 : SCENE_MODE === 'park' ? -9.5 : -8.5;
    const tz = SCENE_MODE === 'arboretum' ? -2.5 : SCENE_MODE === 'park' ? -5.0 : -4.0;
    const gy = heightAt(tx, tz);
    camera.position.set(tx + 3.1 + Math.sin(camT * 0.18) * 0.7, gy + 1.55, tz + 3.5);
    look.set(tx, gy + 1.9, tz);
  } else if (camMode === 'lodramp') {
    const dist = 16 + (Math.sin(camT * 0.24) * 0.5 + 0.5) * 140;
    camera.position.set(Math.sin(camT * 0.08) * 7, heightAt(0, dist) + 4.2 + dist * 0.14, dist);
    look.set(0, 4.8, -8);
  } else if (camMode === 'overview') {
    const a = camT * 0.06;
    const r = SCENE_MODE === 'park' ? 54 : 84;
    camera.position.set(Math.sin(a) * r, SCENE_MODE === 'park' ? 28 : 40, Math.cos(a) * r);
    look.set(0, 3.8, -6);
  }
  camera.lookAt(look);
  camera.updateMatrixWorld();
}

const NO_BOAT = new THREE.Vector4(0, 0, 0, 0);
const forestOpts = (): gpu.HyperForestOptions => ({
  season, sunDir, sunColor, windAnim, lodBias, forceLod, smoothLod, impostors, culling: true, debugMode, snow, wetness, sssStrength, gameBudget, shadowLod1: false,
});
const underOpts = (): gpu.HyperUndergrowthOptions => ({
  season, sunDir, sunColor, windAnim, snow, wetness, sssStrength, showGrass, showShrubs, showDetails,
  grassFadeStart: gameBudget ? 22 : 28,
  grassFadeEnd: gameBudget ? 44 : 56,
});

placeCamera(0);
wind.update(0, 0, windStrength, camera, NO_BOAT);
forest.update(camera, forestOpts());
undergrowth.update(underOpts());
await load.step('shaders');
await renderer.compileAsync(scene, camera);
lab.apply();
syncGround();

bindViewportResize(renderer.domElement, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});

const totalVramMb = () => (texLib.vramBytes + forest.stats().impostorVramBytes) / (1024 * 1024);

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
  undergrowth.update(underOpts());
  renderer.info.reset();
  renderer.render(scene, camera);
  if (frames % 12 === 0) {
    const s = forest.stats();
    const u = undergrowth.stats();
    const trisK = Math.round(renderer.info.render.triangles / 1000);
    lab.setStats(
      `${fpsEma.toFixed(0)} fps · ${renderer.info.render.drawCalls} draws · ${trisK}k tris · ${totalVramMb().toFixed(1)} MB VRAM · ` +
      `L0:${s.lod0} L1:${s.lod1} L2:${s.lod2} IMP:${s.impostors} · G:${u.grassClumps} S:${u.shrubs + u.hedges} F:${u.flowers + u.ferns}`,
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
    vramMb: Number(totalVramMb().toFixed(2)),
    forest: forest.stats(),
    undergrowth: undergrowth.stats(),
  }),
  lab,
  setCamera: (mode: typeof camMode) => lab.set('cam', mode),
};
