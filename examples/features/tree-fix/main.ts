/**
 * Job 167 verification scene: shows maple, oak, and pine (`spruce`) at 5 m, 20 m, and 80 m,
 * at both noon and dusk, comparing BEFORE (broken `foliage[sp]` + hardcoded `lod[1]` with zero
 * SSS) directly against AFTER (`createHyperTreeMaterial` + `foliageAtlas` + upgraded spruce skirts
 * + distance-matched `lod[0]/lod[1]/lod[2]`).
 */
import * as THREE from 'three/webgpu';
import { attribute, float, mix, texture, uniform, uv, vec3 } from 'three/tsl';
import { buildHyperTextureLibrary, type HyperSpecies } from '../../../src/webgpu/foliage/hyperTextures';
import { buildHyperSpeciesGeometry, createHyperTreeMaterial } from '../../../src/webgpu/foliage/hyperTrees';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const params = new URLSearchParams(location.search);
const mode = (params.get('mode') === 'before' ? 'before' : 'after') as 'before' | 'after';
const tod = (params.get('tod') === 'dusk' ? 'dusk' : 'noon') as 'noon' | 'dusk';
const species = (params.get('sp') as HyperSpecies) || 'oak';
const distM = Number(params.get('dist') ?? 20);

const renderer = new THREE.WebGPURenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(1);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = tod === 'dusk' ? 1.25 : 1.05;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
await renderer.init();

const scene = new THREE.Scene();
const skyZenith = tod === 'dusk' ? 0x1e2c4c : 0x4b7cb8;
const skyHorizon = tod === 'dusk' ? 0xd98a52 : 0xc2d5e8;
scene.background = new THREE.Color(skyHorizon);
scene.fog = new THREE.FogExp2(skyHorizon, tod === 'dusk' ? 0.0045 : 0.0028);

// Simple smooth sky dome
const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
const uZen = uniform(new THREE.Color(skyZenith));
const uHor = uniform(new THREE.Color(skyHorizon));
skyMat.colorNode = mix(uHor, uZen, uv().y.sub(0.45).max(0).mul(2.1).clamp(0, 1)) as N;
scene.add(new THREE.Mesh(new THREE.SphereGeometry(280, 24, 12), skyMat));

const sunDir = tod === 'dusk'
  ? new THREE.Vector3(-0.78, 0.22, -0.58).normalize()
  : new THREE.Vector3(0.48, 0.72, -0.50).normalize();
const sunColor = tod === 'dusk' ? 0xffae66 : 0xfff4df;
const sun = new THREE.DirectionalLight(sunColor, tod === 'dusk' ? 2.6 : 3.2);
sun.position.copy(sunDir).multiplyScalar(60);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 5, far: 140 });
sun.shadow.normalBias = 0.04;
const hemi = new THREE.HemisphereLight(tod === 'dusk' ? 0x6f85b8 : 0xaac8ea, tod === 'dusk' ? 0x3b3126 : 0x4e5838, tod === 'dusk' ? 0.95 : 1.15);
scene.add(sun, hemi);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
  new THREE.MeshStandardNodeMaterial({ color: tod === 'dusk' ? 0x424a30 : 0x5c6d3a, roughness: 0.95 }),
);
ground.receiveShadow = true;
scene.add(ground);

const texLib = buildHyperTextureLibrary(256, 256);
const spGeo = buildHyperSpeciesGeometry(species, 0);
const lodIdx: 0 | 1 | 2 = distM <= 12 ? 0 : distM <= 42 ? 1 : 2;
const usedLod = mode === 'before' ? 1 : lodIdx;

let mat: THREE.Material;
let treeHandle: ReturnType<typeof createHyperTreeMaterial> | null = null;
if (mode === 'before') {
  // Exact old broken shader from Jobs 163 / 164 (bound `foliage[sp]` instead of `foliageAtlas`!)
  const aFol: N = attribute('aFoliage', 'vec4');
  const vUV: N = uv();
  const bMat = new THREE.MeshLambertNodeMaterial({ vertexColors: false, side: THREE.DoubleSide });
  const bS: N = texture(texLib.bark[species].albedo, vUV);
  const lS: N = texture(texLib.foliage[species].albedo, vUV);
  bMat.colorNode = mix(bS.rgb.mul(float(1.1)), lS.rgb.mul(float(1.65)).add(vec3(0.02, 0.03, 0.01)), aFol.x).mul(mix(float(0.62), float(1.05), aFol.w)) as N;
  bMat.alphaTestNode = float(0.36);
  bMat.opacityNode = mix(float(1.0), lS.a, aFol.x) as N;
  mat = bMat;
} else {
  treeHandle = createHyperTreeMaterial(species, texLib, {
    sunDir,
    sunColor,
    sssStrength: tod === 'dusk' ? 1.25 : 0.92,
    aoFloor: 0.50,
  });
  mat = treeHandle.material;
}

const treeMesh = new THREE.Mesh(spGeo.lod[usedLod], mat);
treeMesh.castShadow = true;
treeMesh.receiveShadow = true;
scene.add(treeMesh);

const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.1, 450);
const lookY = spGeo.height * (distM <= 8 ? 0.52 : 0.44);
// Put sun slightly behind/beside tree so backlit chlorophyll SSS shines naturally!
camera.position.set(0, Math.max(1.8, distM <= 8 ? 2.4 : distM * 0.16), distM);
camera.lookAt(0, lookY, 0);

renderer.compileAsync(scene, camera).then(() => {
  renderer.render(scene, camera);
  (globalThis as { __j167?: unknown }).__j167 = {
    stats: () => ({
      mode,
      tod,
      species,
      distM,
      usedLod,
      tris: spGeo.tris[usedLod],
    }),
    setShot: (nextMode: 'before' | 'after', nextTod: 'noon' | 'dusk', nextSp: HyperSpecies, nextDist: number) => {
      location.search = `?mode=${nextMode}&tod=${nextTod}&sp=${nextSp}&dist=${nextDist}`;
    },
    renderOnce: () => renderer.render(scene, camera),
  };
});
