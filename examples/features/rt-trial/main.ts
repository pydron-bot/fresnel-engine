/**
 * Render Lab feature page: Ray tracing trial (Step 1 — street block with dual SAH BVH).
 *
 * Strictly WebGPU + Ultra only: non-Ultra tiers and WebGL 2 never download `streetBvhRt.ts`.
 * URL switches:
 *   ?mode=painted|ssr|ssr+rt   (default: ssr+rt)
 *   ?tier=ultra|high|phone     (default: ultra; non-ultra shows painted/guard notice)
 *   ?backend=webgpu|webgl
 *   ?freeze=1                  (holds camera & cars at hero proof angle)
 *   ?cam=hero|side|drive       (camera preset)
 */
import * as THREE from 'three/webgpu';
import {
  dot,
  float,
  mix,
  normalWorld,
  positionWorld,
  pow,
  screenUV,
  select,
  texture,
  uniform,
  vec3,
  vec4,
  length as tslLength,
  cameraPosition,
} from 'three/tsl';
import { addBvhGeometry, type RawTri } from '../../../src/webgpu/compute/bvhRt';
import { STAGE, startLoading } from '../loading';
import { measuring, meter } from '../compare/measure';
import type { RtTrialMode, StreetBvhRt } from '../../../src/experimental/rtTrial/streetBvhRt';
import { watchGraphics } from '../graphicsStopped';

const load = startLoading('rt-trial', [STAGE.renderer, STAGE.scene, STAGE.shaders, STAGE.warm]);
await load.step('renderer');

const params = new URLSearchParams(location.search);
const requestedTier = (params.get('tier') ?? 'ultra').toLowerCase();
const forceWebGL = (params.get('backend') ?? '').toLowerCase() === 'webgl';
const freeze = params.get('freeze') === '1';
const initialMode = (['painted', 'ssr', 'ssr+rt', 'split'].includes(params.get('mode') ?? '')
  ? params.get('mode')
  : 'ssr+rt') as RtTrialMode;
let mode: RtTrialMode = initialMode;
let camPreset = (params.get('cam') ?? 'hero').toLowerCase();

const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL });
watchGraphics(renderer);
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
await renderer.init();

const backend = renderer.backend as { isWebGPUBackend?: boolean; device?: unknown; adapter?: { info?: { description?: string; vendor?: string } } } | undefined;
const isWebGPU = !!backend?.isWebGPUBackend;
const rtAllowed = isWebGPU && requestedTier === 'ultra';

await load.step('scene');

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0e1c);
scene.fog = new THREE.FogExp2(0x0f1224, 0.0085);

const camera = new THREE.PerspectiveCamera(56, innerWidth / innerHeight, 0.15, 280);
camera.position.set(0, 2.35, 16);
camera.lookAt(0, 2.2, -16);

// Night street lighting (cool sky fill + angled moon key matching the RT soft shadow ray direction!)
const hemi = new THREE.HemisphereLight(0x5a6eaa, 0x261a24, 0.92);
scene.add(hemi);
const moon = new THREE.DirectionalLight(0xaad0ff, 1.85);
moon.position.set(18, 22, 12);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
moon.shadow.camera.near = 2;
moon.shadow.camera.far = 110;
moon.shadow.camera.left = -28;
moon.shadow.camera.right = 28;
moon.shadow.camera.top = 48;
moon.shadow.camera.bottom = -48;
moon.shadow.bias = -0.0005;
scene.add(moon);

const staticTris: RawTri[] = [];
const reflectiveMeshes: { mesh: THREE.Mesh; roughVal: number; normalOverride?: THREE.Vector3; origMat: THREE.Material; maskPosMat: THREE.Material; maskNrmMat: THREE.Material }[] = [];
const depthMeshes: { mesh: THREE.Mesh; origMat: THREE.Material; depthMat: THREE.Material }[] = [];

const makeDepthMat = () => {
  const m = new THREE.MeshBasicNodeMaterial({ fog: false, toneMapped: false, transparent: true, blending: THREE.NoBlending, depthWrite: true });
  m.outputNode = vec4(tslLength(positionWorld.sub(cameraPosition)), float(0), float(0), float(1));
  return m;
};
const sharedDepthMat = makeDepthMat();

const makeZeroOccluderMat = () => {
  const m = new THREE.MeshBasicNodeMaterial({ fog: false, toneMapped: false, transparent: true, blending: THREE.NoBlending, depthWrite: true });
  m.outputNode = vec4(float(0), float(0), float(0), float(0));
  return m;
};
const sharedOccluderMat = makeZeroOccluderMat();

const makeMaskPosMat = () => {
  const m = new THREE.MeshBasicNodeMaterial({ fog: false, toneMapped: false, transparent: true, blending: THREE.NoBlending, depthWrite: true });
  m.outputNode = vec4(positionWorld, tslLength(positionWorld.sub(cameraPosition)));
  return m;
};
const sharedMaskPosMat = makeMaskPosMat();

const makeMaskNrmMat = (rough: number) => {
  const m = new THREE.MeshBasicNodeMaterial({ fog: false, toneMapped: false, transparent: true, blending: THREE.NoBlending, depthWrite: true });
  m.outputNode = vec4(normalWorld.normalize(), float(rough));
  return m;
};

// Track static world blocks (boxes for buildings, neon signs, streetlamps, AND a bright gantry arch *behind* the camera!)
const _mat4 = new THREE.Matrix4();
function addStaticBox(w: number, h: number, d: number, x: number, y: number, z: number, hex: number, rough = 0.72, metal = 0.05, emissive = 0, addToBvh = true) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const c = new THREE.Color(hex);
  const mat = emissive > 0
    ? new THREE.MeshBasicNodeMaterial({ color: c.clone().multiplyScalar(1 + emissive * 0.45) })
    : new THREE.MeshStandardNodeMaterial({ color: hex, roughness: rough, metalness: metal });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = emissive === 0;
  mesh.receiveShadow = emissive === 0;
  mesh.updateMatrixWorld(true);
  scene.add(mesh);
  depthMeshes.push({ mesh, origMat: mat, depthMat: sharedDepthMat });
  if (addToBvh) {
    _mat4.copy(mesh.matrixWorld);
    addBvhGeometry(staticTris, geo, _mat4, [c.r, c.g, c.b], rough, metal, emissive);
  }
  return mesh;
}

// 1. Wet asphalt road + painted neon puddle sheen (baseline 'painted' mode!)
const roadGeo = new THREE.PlaneGeometry(20, 120);
roadGeo.rotateX(-Math.PI / 2);
const uReflMix = uniform(0);
const uPaintedMix = uniform(1);
const roadMat = new THREE.MeshStandardNodeMaterial({ color: 0x1c202c, roughness: 0.42, metalness: 0.08 });
// Simple analytical puddle mask (smooth wet strips + deeper curb puddles)
const pX = positionWorld.x;
const pZ = positionWorld.z;
const puddleNoise = pX.mul(0.28).sin().mul(pZ.mul(0.16).cos()).add(pZ.mul(0.09).sin().mul(0.65)).add(0.42).clamp(0, 1);
const puddleFactor = puddleNoise.smoothstep(0.22, 0.78);
// Painted baseline streak reflections under streetlamps (shown in 'painted' mode and faded out where SSR/RT answers!)
const paintedStreak = (
  pX.abs().sub(3.8).abs().mul(-0.9).exp().mul(0.55).mul(vec3(1.0, 0.25, 0.65))
    .add(pX.add(6.5).abs().mul(-0.8).exp().mul(0.45).mul(vec3(0.15, 0.85, 1.0)))
    .add(pX.sub(6.5).abs().mul(-0.8).exp().mul(0.45).mul(vec3(1.0, 0.65, 0.20)))
).mul(puddleFactor.mul(0.75).add(0.25));
roadMat.emissiveNode = paintedStreak.mul(uPaintedMix);
const roadMesh = new THREE.Mesh(roadGeo, roadMat);
roadMesh.position.set(0, 0, -6);
roadMesh.receiveShadow = true;
scene.add(roadMesh);
reflectiveMeshes.push({ mesh: roadMesh, roughVal: 0.14, origMat: roadMat, maskPosMat: sharedMaskPosMat, maskNrmMat: makeMaskNrmMat(0.14) });

// Sidewalks (left/right)
addStaticBox(6, 0.25, 120, -13, 0.125, -6, 0x2c303a, 0.82);
addStaticBox(6, 0.25, 120,  13, 0.125, -6, 0x2c303a, 0.82);

// Left & right city block buildings with glowing neon shopfronts, vertical signs, and upper windows
const paletteLeft = [0x1c2238, 0x22263a, 0x182032, 0x262038];
const paletteRight = [0x241e34, 0x1c2638, 0x282230, 0x1a2234];
const signColors = [0xff2f92, 0x19e3ff, 0xffaa2b, 0x8dff5b, 0xc75bff];

for (let i = 0; i < 6; i++) {
  const z = -44 + i * 16;
  const lh = 13 + (i % 3) * 6;
  const rh = 15 + ((i + 1) % 3) * 5;
  addStaticBox(10, lh, 13.5, -18, lh * 0.5, z, paletteLeft[i % 4], 0.78);
  addStaticBox(10, rh, 13.5,  18, rh * 0.5, z, paletteRight[i % 4], 0.78);
  // Glowing ground-floor awnings / shopfronts
  addStaticBox(0.35, 2.2, 7.5, -12.85, 2.1, z, signColors[i % 5], 0.25, 0, 2.6);
  addStaticBox(0.35, 2.2, 7.5,  12.85, 2.1, z, signColors[(i + 2) % 5], 0.25, 0, 2.6);
  // Tall vertical neon blade signs extending into the street view & wet reflection
  addStaticBox(0.35, 6.2, 1.35, -11.4, 7.2, z + 3.2, signColors[(i + 1) % 5], 0.2, 0, 4.2);
  addStaticBox(0.35, 6.2, 1.35,  11.4, 7.2, z - 3.2, signColors[(i + 3) % 5], 0.2, 0, 4.2);
  // Rooftop neon trim
  addStaticBox(0.3, 0.35, 13.2, -13.1, lh - 0.3, z, signColors[(i + 4) % 5], 0.2, 0, 3.6);
  addStaticBox(0.3, 0.35, 13.2,  13.1, rh - 0.3, z, signColors[i % 5], 0.2, 0, 3.6);
  // Warm streetlamps
  addStaticBox(0.24, 6.8, 0.24, -10.2, 3.4, z, 0x3b404c, 0.5, 0.6);
  addStaticBox(0.24, 6.8, 0.24,  10.2, 3.4, z, 0x3b404c, 0.5, 0.6);
  addStaticBox(0.95, 0.28, 0.95, -9.6, 6.75, z, 0xffd27a, 0.2, 0, 5.2);
  addStaticBox(0.95, 0.28, 0.95,  9.6, 6.75, z, 0xffd27a, 0.2, 0, 5.2);
}

// HERO OFF-SCREEN OBJECT #1: Towering neon gantry arch *behind* the camera (z = +26) and side cross-street billboard (z = +6)!
// Screen-space reflections CANNOT see these; dual-BVH RT reveals them cleanly across wet asphalt & car paint!
addStaticBox(0.9, 10.5, 0.9, -10.6, 5.25, 22, 0x303546, 0.5, 0.4);
addStaticBox(0.9, 10.5, 0.9,  10.6, 5.25, 22, 0x303546, 0.5, 0.4);
addStaticBox(22.4, 2.2, 1.1, 0, 9.6, 22, 0x1b1e2c, 0.5, 0.2);
addStaticBox(19.6, 1.35, 0.4, 0, 9.6, 21.35, 0x00e5ff, 0.15, 0, 5.5); // Bright cyan off-screen arch!
addStaticBox(19.6, 0.35, 0.4, 0, 8.6, 21.35, 0xff2b8c, 0.15, 0, 5.5); // Hot magenta lower bar!

// Far landmark block at end of street (z = -56)
addStaticBox(26, 24, 6, 0, 12, -58, 0x171b2d, 0.72);
addStaticBox(20, 1.8, 0.5, 0, 14.5, -54.8, 0xff9b28, 0.2, 0, 4.8);
addStaticBox(14, 1.3, 0.5, 0, 10.2, -54.8, 0x26ecff, 0.2, 0, 4.4);

// Dynamic moving cars (coarse body + cabin + glowing headlights/taillights)
interface DynCar {
  group: THREE.Group;
  body: THREE.Mesh;
  cabin: THREE.Mesh;
  laneX: number;
  speed: number;
  z: number;
  paintHex: number;
  bodyGeo: THREE.BoxGeometry;
  cabGeo: THREE.BoxGeometry;
  headGeo: THREE.BoxGeometry;
  tailGeo: THREE.BoxGeometry;
}
const carDefs: { laneX: number; z: number; speed: number; hex: number }[] = [
  { laneX: -3.6, z:  -6, speed:  10.5, hex: 0xd92638 }, // Hero crimson sports car ahead
  { laneX:  3.6, z: -18, speed: -12.0, hex: 0x1f8fff }, // Oncoming electric blue coupe
  { laneX: -3.6, z:  12, speed:   9.2, hex: 0xffd020 }, // Bright taxi passing camera!
  { laneX:  3.6, z:  18, speed: -10.8, hex: 0x28e08c }, // Mint sedan behind camera (shows in RT!)
  { laneX: -3.6, z: -30, speed:   9.8, hex: 0xf4f6fb },
  { laneX:  3.6, z:  -2, speed: -11.2, hex: 0xff6f22 },
  { laneX: -3.6, z:  28, speed:   8.5, hex: 0xc244ff },
  { laneX:  3.6, z: -38, speed: -10.2, hex: 0xe6edf6 },
];
const cars: DynCar[] = [];
const sharedCarMaskNrm = makeMaskNrmMat(0.10);

for (const cd of carDefs) {
  const g = new THREE.Group();
  const bodyGeo = new THREE.BoxGeometry(1.95, 0.72, 4.35);
  const cabGeo = new THREE.BoxGeometry(1.68, 0.62, 2.2);
  const headGeo = new THREE.BoxGeometry(1.65, 0.18, 0.16);
  const tailGeo = new THREE.BoxGeometry(1.65, 0.18, 0.16);
  const bodyMat = new THREE.MeshStandardNodeMaterial({ color: cd.hex, roughness: 0.12, metalness: 0.65 });
  const cabMat = new THREE.MeshStandardNodeMaterial({ color: 0x151822, roughness: 0.08, metalness: 0.75 });
  const headMat = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(0xfff1cc).multiplyScalar(3.5) });
  const tailMat = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(0xff1e2d).multiplyScalar(3.5) });

  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.y = 0.62;
  body.castShadow = true;
  body.receiveShadow = true;
  const cabin = new THREE.Mesh(cabGeo, cabMat);
  cabin.position.set(0, 1.24, cd.speed > 0 ? 0.25 : -0.25);
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  const frontZ = cd.speed > 0 ? -2.2 : 2.2;
  const backZ = -frontZ;
  const head = new THREE.Mesh(headGeo, headMat);
  head.position.set(0, 0.68, frontZ);
  const tail = new THREE.Mesh(tailGeo, tailMat);
  tail.position.set(0, 0.72, backZ);

  g.add(body, cabin, head, tail);
  g.position.set(cd.laneX, 0, cd.z);
  scene.add(g);

  depthMeshes.push({ mesh: body, origMat: bodyMat, depthMat: sharedDepthMat });
  depthMeshes.push({ mesh: cabin, origMat: cabMat, depthMat: sharedDepthMat });
  reflectiveMeshes.push({ mesh: body, roughVal: 0.10, origMat: bodyMat, maskPosMat: sharedMaskPosMat, maskNrmMat: sharedCarMaskNrm });
  reflectiveMeshes.push({ mesh: cabin, roughVal: 0.06, origMat: cabMat, maskPosMat: sharedMaskPosMat, maskNrmMat: sharedCarMaskNrm });

  cars.push({ group: g, body, cabin, laneX: cd.laneX, speed: cd.speed, z: cd.z, paintHex: cd.hex, bodyGeo, cabGeo, headGeo, tailGeo });
}

const dynTris: RawTri[] = [];
function gatherDynamicTris(): RawTri[] {
  dynTris.length = 0;
  const tmpM = new THREE.Matrix4();
  const c = new THREE.Color();
  for (const dc of cars) {
    dc.group.updateMatrixWorld(true);
    c.setHex(dc.paintHex);
    tmpM.copy(dc.body.matrixWorld);
    addBvhGeometry(dynTris, dc.bodyGeo, tmpM, [c.r, c.g, c.b], 0.12, 0.65, 0);
    tmpM.copy(dc.cabin.matrixWorld);
    addBvhGeometry(dynTris, dc.cabGeo, tmpM, [0.10, 0.12, 0.18], 0.08, 0.75, 0);
    // Headlights / taillights as bright emissive boxes in the dynamic BVH
    const frontZ = dc.speed > 0 ? -2.2 : 2.2;
    const backZ = -frontZ;
    tmpM.makeTranslation(dc.laneX, 0.68, dc.z + frontZ);
    addBvhGeometry(dynTris, dc.headGeo, tmpM, [1.0, 0.94, 0.78], 0.1, 0, 5.2);
    tmpM.makeTranslation(dc.laneX, 0.72, dc.z + backZ);
    addBvhGeometry(dynTris, dc.tailGeo, tmpM, [1.0, 0.14, 0.18], 0.1, 0, 5.2);
  }
  return dynTris;
}

// Half-res render targets for G-pos, G-norm, linear depth + full-res scene color (for SSR!)
let halfW = Math.max(1, Math.ceil(innerWidth / 2));
let halfH = Math.max(1, Math.ceil(innerHeight / 2));
const rtOpts = { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true };
const gPosTarget = new THREE.RenderTarget(halfW, halfH, rtOpts);
const gNormTarget = new THREE.RenderTarget(halfW, halfH, rtOpts);
const depthTarget = new THREE.RenderTarget(halfW, halfH, rtOpts);
const sceneTarget = new THREE.RenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });

// Lazy-load `streetBvhRt.ts` ONLY on WebGPU Ultra! Nobody else downloads it.
let rtPipeline: StreetBvhRt | null = null;
if (rtAllowed) {
  await load.step('shaders');
  const mod = await import('../../../src/experimental/rtTrial/streetBvhRt');
  try {
    rtPipeline = await mod.StreetBvhRt.create(renderer, staticTris, halfW, halfH, 2048);
  } catch (err) {
    console.error('[rt-trial] StreetBvhRt.create failed:', err);
  }
}

// Fullscreen composite quad blending `sceneTarget` + `rtPipeline.reflectionTexture` smoothly onto puddles & car paint!
const compScene = new THREE.Scene();
const compCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const compMat = new THREE.MeshBasicNodeMaterial({ depthTest: false, depthWrite: false });
const baseColNode = texture(sceneTarget.texture, screenUV);
const maskNrmNode = texture(gNormTarget.texture, screenUV);
const maskPosNode = texture(gPosTarget.texture, screenUV);
const hasRefl = maskPosNode.w.greaterThan(0.01);
const uSplit = uniform(0);
const uRtShadowMix = uniform(1);
if (rtPipeline) {
  const reflNode = texture(rtPipeline.reflectionTexture, screenUV);
  const shdNode = texture(rtPipeline.shadowTexture, screenUV).r;
  // Schlick Fresnel so car clearcoat stays glossy at grazing angles instead of flat mirror-lavender.
  const isRoad = maskNrmNode.y.greaterThan(0.85);
  const nrm = maskNrmNode.xyz.normalize();
  const vDir = cameraPosition.sub(maskPosNode.xyz).normalize();
  const ndv = dot(nrm, vDir).clamp(0, 1);
  const fresnel = float(0.04).add(float(0.96).mul(pow(float(1).sub(ndv), 5.0)));
  const roadMask = maskPosNode.x.mul(0.28).sin().mul(maskPosNode.z.mul(0.16).cos()).add(maskPosNode.z.mul(0.09).sin().mul(0.65)).add(0.42).clamp(0, 1).smoothstep(0.18, 0.78);
  const strength = hasRefl.select(
    isRoad.select(roadMask.mul(0.72).add(0.22), fresnel.mul(0.9).add(0.05)).mul(reflNode.a).mul(uReflMix),
    float(0),
  );
  // Soft RT shadow term (blends gently so ambient/neon remain visible; 0.56 shadow floor).
  const isRtSide = select(uSplit.greaterThan(0.5), screenUV.x.greaterThan(0.5), float(1).greaterThan(0.5));
  const useShadow = isRtSide.and(hasRefl).and(uRtShadowMix.greaterThan(0.5));
  const rtLit = baseColNode.rgb.mul(useShadow.select(shdNode.mul(0.44).add(0.56), float(1)));
  const rtFinal = mix(rtLit, reflNode.rgb, strength.clamp(0, 0.88));
  const divider = uSplit.greaterThan(0.5).and(screenUV.x.sub(0.5).abs().lessThan(0.0018));
  compMat.colorNode = vec4(divider.select(vec3(0.95, 0.98, 1.0), isRtSide.select(rtFinal, baseColNode.rgb)), float(1));
} else {
  compMat.colorNode = vec4(baseColNode.rgb, float(1));
}
const compQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), compMat);
compScene.add(compQuad);

// HUD + Copyable Numbers panel (collapsible compact bar on phones so the street stays visible)
const isCompact = requestedTier === 'phone' || innerWidth <= 560;
const hud = document.createElement('div');
hud.style.cssText = 'position:fixed;top:max(10px,env(safe-area-inset-top));left:max(10px,env(safe-area-inset-left));z-index:20;background:rgba(10,14,26,0.86);backdrop-filter:blur(8px);border:1px solid rgba(120,160,255,0.28);border-radius:10px;padding:8px 10px;color:#e8eefc;font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;max-width:min(340px,calc(100vw - 20px))';
hud.innerHTML = `
  <div style="display:flex;align-items:center;gap:6px;margin-bottom:6px">
    <div style="font-weight:700;font-size:12px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">RT Street Comparison</div>
    <button id="rt-fold" style="background:#0f172a;color:#cbd5e1;border:1px solid #334155;border-radius:4px;padding:2px 7px;min-height:28px;cursor:pointer">${isCompact ? 'Details' : 'Hide'}</button>
  </div>
  <div id="rt-body" style="${isCompact ? 'display:none' : 'display:block'}">
    <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:6px">
      <button data-m="painted">painted</button>
      <button data-m="ssr">ssr+smap</button>
      <button data-m="ssr+rt">rt+shadow</button>
      <button data-m="split">split</button>
      <button id="rt-copy" style="margin-left:auto;background:#1e3a8a;color:#fff;border:0;border-radius:4px;padding:3px 8px;min-height:28px;cursor:pointer">Copy numbers</button>
    </div>
    <pre id="rt-stats" style="margin:0;white-space:pre-wrap;color:#b8cdf8;font-size:11px">Initializing…</pre>
  </div>
`;
document.body.appendChild(hud);
const bodyEl = hud.querySelector('#rt-body') as HTMLElement;
const foldBtn = hud.querySelector('#rt-fold') as HTMLButtonElement;
foldBtn.onclick = () => {
  const open = bodyEl.style.display === 'none';
  bodyEl.style.display = open ? 'block' : 'none';
  foldBtn.textContent = open ? 'Hide' : 'Details';
};
const statsEl = hud.querySelector('#rt-stats')!;
const modeBtns = [...hud.querySelectorAll('button[data-m]')] as HTMLButtonElement[];
function syncBtns() {
  for (const b of modeBtns) {
    const active = b.dataset.m === mode;
    b.style.cssText = `border:1px solid ${active ? '#60a5fa' : '#334155'};background:${active ? '#1d4ed8' : '#0f172a'};color:#fff;border-radius:4px;padding:3px 8px;cursor:pointer`;
    b.onclick = () => { mode = b.dataset.m as RtTrialMode; syncBtns(); };
  }
}
syncBtns();

let gpuLabel = isWebGPU ? 'WebGPU' : 'WebGL 2';
try {
  const info = (backend?.adapter as { info?: { description?: string; vendor?: string } } | undefined)?.info;
  if (info?.description || info?.vendor) gpuLabel = `${info.vendor ?? ''} ${info.description ?? ''}`.trim();
} catch {}

let lastFrameMs = 16.7;
const frameHist: number[] = [];
function buildSummary(): string {
  const sorted = frameHist.slice().sort((a, b) => a - b);
  const fMed = sorted.length ? sorted[sorted.length >> 1] : lastFrameMs;
  const fP95 = sorted.length ? sorted[Math.floor(sorted.length * 0.95)] : lastFrameMs;
  const st = rtPipeline?.stats();
  if (!st) {
    return [
      `mode=${mode} tier=${requestedTier} backend=${isWebGPU ? 'webgpu' : 'webgl2'}`,
      `rtModuleLoaded=false (guard active: Ultra WebGPU only)`,
      `viewport=${innerWidth}x${innerHeight} frameMed=${fMed.toFixed(2)}ms p95=${fP95.toFixed(2)}ms`,
    ].join('\n');
  }
  return [
    `gpu=${gpuLabel}`,
    `mode=${mode} tier=${requestedTier} backend=webgpu viewport=${innerWidth}x${innerHeight}`,
    `rtHalfRes=${st.halfWidth}x${st.halfHeight} rays/frame=${st.raysPerFrame} (<=0.25/full-px)`,
    `gpuTimestamps=${st.hasGpuTimestamps} ssrMs=${st.ssrMs} rtMs=${st.rtMs} totalRtPassMs=${st.totalRtPassMs}`,
    `frameMed=${fMed.toFixed(2)}ms frameP95=${fP95.toFixed(2)}ms`,
    `staticBvh=${st.staticTris}tris/${st.staticNodes}nodes build=${st.staticBuildMs}ms (once)`,
    `dynamicBvh=${st.dynamicTris}tris/${st.dynamicNodes}nodes renew=${st.dynamicRenewMs}ms/frame`,
    `rtMemory=${(st.memoryBytes / 1048576).toFixed(2)}MiB`,
  ].join('\n');
}
(hud.querySelector('#rt-copy') as HTMLButtonElement).onclick = () => {
  navigator.clipboard?.writeText(buildSummary()).catch(() => {});
  const btn = hud.querySelector('#rt-copy') as HTMLButtonElement;
  btn.textContent = 'Copied!';
  setTimeout(() => { btn.textContent = 'Copy numbers'; }, 1200);
};

// Public read-only debug handle for headless verification
(window as unknown as { __rtTrial: unknown }).__rtTrial = {
  setMode: (m: RtTrialMode) => { mode = m; syncBtns(); },
  setCam: (c: string) => { camPreset = c; },
  getMode: () => mode,
  rtLoaded: () => !!rtPipeline,
  stats: () => ({ summary: buildSummary(), rt: rtPipeline?.stats() ?? null, frameMed: frameHist.length ? frameHist.slice().sort((a,b)=>a-b)[frameHist.length>>1] : 0 }),
};

window.addEventListener('resize', () => {
  halfW = Math.max(1, Math.ceil(innerWidth / 2));
  halfH = Math.max(1, Math.ceil(innerHeight / 2));
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  sceneTarget.setSize(innerWidth, innerHeight);
  gPosTarget.setSize(halfW, halfH);
  gNormTarget.setSize(halfW, halfH);
  depthTarget.setSize(halfW, halfH);
  rtPipeline?.resize(halfW, halfH);
});

await load.step('warm');
load.done();

let tSim = 0;
let lastT = performance.now();
let uiTick = 0;

function renderFrame(now: number): void {
  if (!measuring) requestAnimationFrame(renderFrame);
  const dt = measuring ? 1 / 60 : Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
  const rawMs = now - lastT;
  lastT = now;
  if (rawMs > 0.5 && rawMs < 500) {
    lastFrameMs = rawMs;
    frameHist.push(rawMs);
    if (frameHist.length > 180) frameHist.shift();
  }
  if (!freeze) tSim += dt;

  // Move cars continuously along the wet street (wraps cleanly across -48..+34)
  for (const dc of cars) {
    if (!freeze) {
      dc.z += dc.speed * dt;
      if (dc.z > 34) dc.z -= 82;
      if (dc.z < -48) dc.z += 82;
      dc.group.position.z = dc.z;
    }
  }
  // Camera preset
  if (camPreset === 'drive') {
    const cz = 18 - ((tSim * 4.5) % 42);
    camera.position.set(Math.sin(tSim * 0.35) * 1.4, 2.25, cz);
    camera.lookAt(0, 2.0, cz - 24);
  } else if (camPreset === 'side') {
    camera.position.set(-7.2, 2.1, 10.5);
    camera.lookAt(4.0, 2.1, -12);
  } else {
    // Hero view: low chase perspective showing wet puddles, crimson car paint, AND behind-camera cyan/magenta neon arch reflection!
    camera.position.set(freeze ? -1.4 : Math.sin(tSim * 0.4) * 1.8 - 0.6, 2.15, 13.5);
    camera.lookAt(0, 1.8, -18);
  }
  camera.updateMatrixWorld();

  // Disable painted baseline neon streaks inside the street when SSR/RT replaces them (zero shader recompiles!).
  const showPainted = mode === 'painted' || !rtPipeline;
  uPaintedMix.value = showPainted ? 1 : 0;
  uReflMix.value = showPainted ? 0 : 1;
  uSplit.value = mode === 'split' ? 1 : 0;
  uRtShadowMix.value = mode === 'ssr+rt' || mode === 'split' ? 1 : 0;

  if (!rtPipeline) {
    renderer.setRenderTarget(null);
    renderer.setClearColor(0x0b0e1c, 1);
    renderer.render(scene, camera);
  } else {
    // 1. Render main opaque scene to full-res target
    renderer.setRenderTarget(sceneTarget);
    renderer.setClearColor(0x0b0e1c, 1);
    renderer.render(scene, camera);

    // 2. Half-res linear depth target (for SSR intersection tests)
    for (const d of depthMeshes) d.mesh.material = d.depthMat;
    renderer.setRenderTarget(depthTarget);
    renderer.setClearColor(0x000000, 0);
    renderer.render(scene, camera);
    for (const d of depthMeshes) d.mesh.material = d.origMat;

    // 3. Half-res reflective G-buffer (non-reflective occluders write alpha=0 with depth so buildings block reflections!)
    const prevBg = scene.background;
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    for (const d of depthMeshes) d.mesh.material = sharedOccluderMat;
    for (const rm of reflectiveMeshes) rm.mesh.material = rm.maskPosMat;
    renderer.setRenderTarget(gPosTarget);
    renderer.render(scene, camera);
    for (const rm of reflectiveMeshes) rm.mesh.material = rm.maskNrmMat;
    renderer.setRenderTarget(gNormTarget);
    renderer.render(scene, camera);
    for (const d of depthMeshes) d.mesh.material = d.origMat;
    for (const rm of reflectiveMeshes) rm.mesh.material = rm.origMat;
    scene.background = prevBg;

    // 4. Renew dynamic car BVH & dispatch half-res SSR + BVH RT fallback (<= 1 ray/px!)
    rtPipeline.updateDynamic(gatherDynamicTris());
    rtPipeline.dispatch(renderer, gPosTarget.texture, gNormTarget.texture, sceneTarget.texture, depthTarget.texture, camera, mode, tSim, innerWidth, innerHeight, 0.92);

    // 5. Composite onto screen
    renderer.setRenderTarget(null);
    renderer.render(compScene, compCam);
  }

  if (++uiTick % 12 === 0) statsEl.textContent = buildSummary();
}
if (measuring) {
  meter({ renderer, backend: () => (isWebGPU ? 'WebGPU' : 'WebGL 2') })!(renderFrame);
} else {
  requestAnimationFrame(renderFrame);
}
