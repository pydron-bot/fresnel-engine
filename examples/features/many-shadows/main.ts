/**
 * Job 153 demo: A shadow for every light (`examples/features/many-shadows/`).
 *
 * Night boulevard with 40 overhead street lamps + 5 curved spline vehicles (10 moving headlights)
 * = **50 local shadowed lights** backed by `VirtualLocalShadowAtlas` (`8×8` × `128 px` = `1024 px`
 * HalfFloat atlas on High; top 4 highest-priority lights on Phone). Static lamp tiles stay cached
 * to **0 redraws/frame** when traffic freezes; moving headlights only invalidate overlapping tiles!
 */
import * as THREE from 'three/webgpu';
import { abs, cameraPosition, dot, float, Fn, mix, normalWorld, positionWorld, pow, smoothstep, uv, vec3, vec4 } from 'three/tsl';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { measuring, meter } from '../compare/measure';
import {
  createManyShadowsSystem,
  type ManyShadowsTier,
  type MovingBounds,
  type ShadowedLightDesc,
} from '../../../src/experimental/manyShadows';
import { buildVehicle, type VehicleKind } from '../../../src/experimental/vehicles';
import { buildHumanoidBody } from '../../../src/assets/humanoid/body';
import { HUMANOID_PARENT, humanoidDims, type HumanoidBone } from '../../../src/assets/humanoid/rig';
import { watchGraphics } from '../graphicsStopped';

const params = new URLSearchParams(location.search);
let currentTier: ManyShadowsTier = params.get('tier') === 'phone' ? 'phone' : params.get('tier') === 'ultra' ? 'ultra' : 'high';
let shadowsOn = params.get('shadows') !== '0';
let freezeTraffic = params.get('freeze') === '1';
let showAtlas = params.get('atlas') === '1';

const renderer = new THREE.WebGPURenderer({ antialias: currentTier !== 'phone', powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, currentTier === 'phone' ? 1.0 : 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
renderer.autoClear = true;
document.body.appendChild(renderer.domElement);
await renderer.init();
watchGraphics(renderer);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x091224);
scene.fog = new THREE.FogExp2(0x081020, 0.0095);

// Subtle deep indigo night-sky gradient dome so the horizon & street lamps pop cleanly!
const skyMat = new THREE.MeshBasicNodeMaterial();
skyMat.side = THREE.BackSide;
skyMat.depthWrite = false;
skyMat.lights = false;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(skyMat as any).colorNode = Fn(() => {
  const h = positionWorld.y.div(80.0).clamp(0.0, 1.0);
  const horizon = vec3(0.08, 0.13, 0.24);
  const zenith = vec3(0.015, 0.025, 0.06);
  return vec4(mix(horizon, zenith, pow(h, float(0.6))), 1.0);
})();
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(190, 20, 12), skyMat);
scene.add(skyDome);

const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.25, 280);
camera.position.set(5.4, 3.05, 24.5);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.target.set(-0.6, 1.15, -3.5);
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 4;
controls.maxDistance = 85;
controls.update();

// Very subtle night-sky fill so silhouettes hold while street lamps & headlights carve dramatic shadows!
const hemi = new THREE.HemisphereLight(0x2d4a7c, 0x080c14, 0.11);
scene.add(hemi);

const shadowSys = createManyShadowsSystem(currentTier);
shadowSys.setEnabled(shadowsOn);

// ── Procedural wet asphalt texture with lane stripes & subtle tire sheen ──
function makeRoadTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const g = c.getContext('2d')!;
  g.fillStyle = '#181c24';
  g.fillRect(0, 0, 512, 1024);

  // Subtle aggregate grain + darker damp tire wear ruts
  for (let i = 0; i < 16000; i++) {
    const x = (i * 73) % 512;
    const y = (i * 197 + Math.floor(i / 512) * 31) % 1024;
    const v = 19 + ((i * 29) % 24);
    g.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    g.fillRect(x, y, 2, 2);
  }
  const ruts = [96, 178, 334, 416];
  for (const rx of ruts) {
    const gr = g.createLinearGradient(rx - 22, 0, rx + 22, 0);
    gr.addColorStop(0, 'rgba(8,11,16,0)');
    gr.addColorStop(0.5, 'rgba(8,11,16,0.42)');
    gr.addColorStop(1, 'rgba(8,11,16,0)');
    g.fillStyle = gr;
    g.fillRect(rx - 22, 0, 44, 1024);
  }

  // Wet puddle streaks catching reflections
  for (const [px, py, rw, rh] of [[145, 220, 48, 170], [360, 610, 55, 200], [210, 820, 38, 120]]) {
    const gr = g.createRadialGradient(px, py, 6, px, py, Math.max(rw, rh));
    gr.addColorStop(0, 'rgba(12,18,28,0.52)');
    gr.addColorStop(1, 'rgba(12,18,28,0)');
    g.fillStyle = gr;
    g.beginPath(); g.ellipse(px, py, rw, rh, 0, 0, Math.PI * 2); g.fill();
  }

  // Solid edge lines
  g.fillStyle = '#c8d0dc';
  g.fillRect(14, 0, 9, 1024);
  g.fillRect(489, 0, 9, 1024);

  // Double amber center median stripes
  g.fillStyle = '#d99a26';
  g.fillRect(244, 0, 8, 1024);
  g.fillRect(260, 0, 8, 1024);

  // Dashed lane dividers
  g.fillStyle = '#cfd6e2';
  for (let y = 0; y < 1024; y += 128) {
    g.fillRect(132, y + 18, 7, 64);
    g.fillRect(373, y + 18, 7, 64);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 9);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeSidewalkTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#404652';
  g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 4000; i++) {
    const v = 54 + ((i * 37) % 24);
    g.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    g.fillRect((i * 53) % 256, (i * 127) % 512, 2, 2);
  }
  g.fillStyle = 'rgba(15,18,26,0.58)';
  for (let y = 0; y < 512; y += 64) g.fillRect(0, y, 256, 3);
  g.fillRect(126, 0, 3, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 26);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRadialPoolTexture(innerRgba: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, innerRgba);
  gr.addColorStop(0.55, innerRgba.replace(/[\d.]+\)$/, '0.18)'));
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeBuildingFacadeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#141c2c';
  g.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 8; r++) {
    for (let col = 0; col < 8; col++) {
      const h = (r * 37 + col * 73) % 11;
      if (h < 3) {
        g.fillStyle = h === 0 ? 'rgba(255, 204, 128, 0.72)' : h === 1 ? 'rgba(255, 178, 92, 0.48)' : 'rgba(176, 212, 255, 0.45)';
        g.fillRect(col * 32 + 6, r * 32 + 8, 20, 14);
      } else {
        g.fillStyle = '#0c121e';
        g.fillRect(col * 32 + 6, r * 32 + 8, 20, 14);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ── Shared shadowed receiver materials ──
const roadMat = shadowSys.makeReceiverMaterial({
  color: 0xffffff,
  map: makeRoadTexture(),
  roughness: 0.30,
  metalness: 0.16,
  specular: 0.72,
  shininess: 64,
  ambient: [0.016, 0.022, 0.042],
});
const sidewalkMat = shadowSys.makeReceiverMaterial({
  color: 0xffffff,
  map: makeSidewalkTexture(),
  roughness: 0.78,
  metalness: 0.04,
  specular: 0.22,
  shininess: 24,
  ambient: [0.018, 0.024, 0.045],
});
const curbMat = shadowSys.makeReceiverMaterial({ color: 0x687282, roughness: 0.85, specular: 0.14, ambient: [0.015, 0.022, 0.04] });
const poleMat = shadowSys.makeReceiverMaterial({ color: 0x566173, roughness: 0.45, metalness: 0.65, specular: 0.48, ambient: [0.02, 0.028, 0.048] });
const barrierMat = shadowSys.makeReceiverMaterial({ color: 0x8d97a8, roughness: 0.82, specular: 0.18, ambient: [0.018, 0.026, 0.045] });
const bollardMat = shadowSys.makeReceiverMaterial({ color: 0xf0b83a, roughness: 0.46, metalness: 0.12, specular: 0.38, ambient: [0.022, 0.022, 0.028] });
const facadeTex = makeBuildingFacadeTexture();
const buildingMat = new THREE.MeshBasicMaterial({ map: facadeTex, color: 0x9ab0d4 });
const vehicleBodyMat = shadowSys.makeReceiverMaterial({
  color: 0xffffff,
  useVertexColors: true,
  roughness: 0.22,
  metalness: 0.56,
  specular: 0.85,
  shininess: 84,
  ambient: [0.03, 0.042, 0.072],
});

// ── Roadway, sidewalks, crosswalk stripes & low silhouettes framing the corridor ──
function mergeStaticGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const norm = geos.map((g) => {
    const out = g.index ? g.toNonIndexed() : g.clone();
    if (!out.attributes.normal) out.computeVertexNormals();
    if (!out.attributes.uv) out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
    return out;
  });
  const merged = mergeGeometries(norm, false);
  norm.forEach((g) => g.dispose());
  geos.forEach((g) => g.dispose());
  if (!merged) throw new Error('Failed to merge static geometries');
  return merged;
}
function placeGeo(geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  geo.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1),
  ));
  return geo;
}

const hideFromShadow: THREE.Object3D[] = [skyDome];
const ROAD_LEN = 160;
const ROAD_W = 14.4;
const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, ROAD_LEN), roadMat);
road.rotation.x = -Math.PI / 2;
scene.add(road);
hideFromShadow.push(road);

const swGeos: THREE.BufferGeometry[] = [];
const curbGeos: THREE.BufferGeometry[] = [];
const bldgGeos: THREE.BufferGeometry[] = [];
for (const s of [-1, 1]) {
  swGeos.push(placeGeo(new THREE.BoxGeometry(5.6, 0.18, ROAD_LEN), s * (ROAD_W * 0.5 + 2.8), 0.09, 0));
  curbGeos.push(placeGeo(new THREE.BoxGeometry(0.28, 0.22, ROAD_LEN), s * (ROAD_W * 0.5 + 0.12), 0.11, 0));

  // Setback dark city blocks / apartments with warm lit window grids framing both sides of the street
  for (let z = -70; z <= 70; z += 18) {
    const h = 8.5 + ((Math.abs(z * 7 + s * 13) % 5) * 3.0);
    bldgGeos.push(placeGeo(new THREE.BoxGeometry(8, h, 14.5), s * (ROAD_W * 0.5 + 9.8), h * 0.5, z));
  }
}
const swMerged = new THREE.Mesh(mergeStaticGeos(swGeos), sidewalkMat);
const curbMerged = new THREE.Mesh(mergeStaticGeos(curbGeos), curbMat);
const bldgMerged = new THREE.Mesh(mergeStaticGeos(bldgGeos), buildingMat);
scene.add(swMerged, curbMerged, bldgMerged);
hideFromShadow.push(swMerged, curbMerged, bldgMerged);

// White foreground crosswalk stripes — huge visual win for crisp diagonal shadows!
const stripeMat = shadowSys.makeReceiverMaterial({ color: 0xe6ebf4, roughness: 0.58, specular: 0.28, ambient: [0.02, 0.026, 0.044] });
const stripeGeos: THREE.BufferGeometry[] = [];
for (let x = -6.0; x <= 6.0; x += 1.5) {
  stripeGeos.push(placeGeo(new THREE.PlaneGeometry(0.72, 3.2), x, 0.012, 8.5, -Math.PI / 2));
}
const stripeMerged = new THREE.Mesh(mergeStaticGeos(stripeGeos), stripeMat);
scene.add(stripeMerged);
hideFromShadow.push(stripeMerged);

// Center median Jersey barrier segments with crosswalk gap + foreground bollards (contact-hardening heroes!)
const barrierGeos: THREE.BufferGeometry[] = [];
for (let z = -66; z <= 66; z += 7.2) {
  if (Math.abs(z - 8.5) < 6.2) continue; // crosswalk opening
  barrierGeos.push(placeGeo(new THREE.BoxGeometry(0.58, 0.92, 5.2), 0, 0.46, z));
}
scene.add(new THREE.Mesh(mergeStaticGeos(barrierGeos), barrierMat));

const bollardBandMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.15, 0.55) });
const bollardGeos: THREE.BufferGeometry[] = [];
const bollardCapGeos: THREE.BufferGeometry[] = [];
for (const [bx, bz] of [
  [-0.5, 4.5], [0.5, 4.5], [-0.5, 12.5], [0.5, 12.5],
  [-7.55, 5.5], [-7.55, 8.5], [-7.55, 11.5],
  [7.55, 5.5], [7.55, 8.5], [7.55, 11.5],
  [-7.55, -3.5], [7.55, -3.5], [-7.55, -11.5], [7.55, -11.5],
]) {
  bollardGeos.push(placeGeo(new THREE.CylinderGeometry(0.11, 0.13, 1.08, 10), bx, 0.54, bz));
  bollardCapGeos.push(placeGeo(new THREE.CylinderGeometry(0.115, 0.115, 0.12, 10), bx, 0.88, bz));
}
scene.add(
  new THREE.Mesh(mergeStaticGeos(bollardGeos), bollardMat),
  new THREE.Mesh(mergeStaticGeos(bollardCapGeos), bollardBandMat),
);

// 2 pedestrians standing by the crosswalk casting dramatic long headlight & lamp shadows!
const pedDims = humanoidDims({ height: 1.0 });
function boneWorldOffset(bone: HumanoidBone): THREE.Vector3 {
  const out = new THREE.Vector3();
  let b: HumanoidBone | null = bone;
  while (b !== null) {
    out.add(pedDims.offsets[b]);
    b = HUMANOID_PARENT[b];
  }
  return out;
}
const pedJacketMats = [
  shadowSys.makeReceiverMaterial({ color: 0x3b6e9c, roughness: 0.72, specular: 0.16, ambient: [0.022, 0.03, 0.05] }),
  shadowSys.makeReceiverMaterial({ color: 0x9c4d3a, roughness: 0.74, specular: 0.15, ambient: [0.022, 0.028, 0.045] }),
];
const pedPantsMat = shadowSys.makeReceiverMaterial({ color: 0x262f3f, roughness: 0.84, specular: 0.08, ambient: [0.015, 0.02, 0.038] });
const pedSkinMat = shadowSys.makeReceiverMaterial({ color: 0xd09b7d, roughness: 0.62, specular: 0.14, ambient: [0.022, 0.028, 0.046] });
const pedHairMat = shadowSys.makeReceiverMaterial({ color: 0x221915, roughness: 0.86, specular: 0.1, ambient: [0.015, 0.018, 0.03] });
const pedSpecs: [number, number, number, number][] = [[-8.05, 8.2, Math.PI * 0.48, 0], [8.05, 6.2, -Math.PI * 0.52, 1]];
for (const [px, pz, ry, jacketIdx] of pedSpecs) {
  const parts = buildHumanoidBody('ped', { height: 1.0, jacket: true }, pedDims);
  const pg = new THREE.Group();
  pg.position.set(px, 0.18, pz);
  pg.rotation.y = ry;
  for (const p of parts) {
    if (p.lod !== 0 || p.variant !== undefined) continue;
    const mat = p.slot === 'pants' || p.slot === 'shoes' ? pedPantsMat
      : p.slot === 'skin' ? pedSkinMat
        : p.slot === 'hair' ? pedHairMat
          : pedJacketMats[jacketIdx];
    const m = new THREE.Mesh(p.geometry, mat);
    m.position.copy(boneWorldOffset(p.bone));
    pg.add(m);
  }
  scene.add(pg);
}

// ── 40 Overhead Street Lamps (20 left, 20 right = 40 static shadowed lights!) ──
const staticLampLights: ShadowedLightDesc[] = [];
const warmLensMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.2, 2.55, 1.05), side: THREE.DoubleSide });
const coolLensMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 3.85, 4.4), side: THREE.DoubleSide });
const warmPoolTex = makeRadialPoolTexture('rgba(255, 178, 86, 0.32)');
const coolPoolTex = makeRadialPoolTexture('rgba(210, 232, 255, 0.28)');
const warmPoolMat = new THREE.MeshBasicMaterial({ map: warmPoolTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.24 });
const coolPoolMat = new THREE.MeshBasicMaterial({ map: coolPoolTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.18 });
const poleGeos: THREE.BufferGeometry[] = [];
const warmLensGeos: THREE.BufferGeometry[] = [];
const coolLensGeos: THREE.BufferGeometry[] = [];
const warmPoolGeos: THREE.BufferGeometry[] = [];
const coolPoolGeos: THREE.BufferGeometry[] = [];

let nextLightId = 1;
for (let i = 0; i < 20; i++) {
  const z = -70 + i * 7.35;
  for (const side of [-1, 1]) {
    const px = side * 8.45;
    const armX = side * 6.0;
    const isCool = Math.abs(z - 8.5) < 12; // crisp cool-white LED at the crosswalk for warm/cool shadow contrast!

    poleGeos.push(
      placeGeo(new THREE.CylinderGeometry(0.11, 0.16, 7.6, 8), px, 3.8, z),
      placeGeo(new THREE.BoxGeometry(2.5, 0.12, 0.14), px - side * 1.25, 7.55, z),
      placeGeo(new THREE.BoxGeometry(0.85, 0.16, 0.38), armX, 7.52, z),
    );
    (isCool ? coolLensGeos : warmLensGeos).push(placeGeo(new THREE.PlaneGeometry(0.76, 0.28), armX, 7.42, z, Math.PI / 2));

    // Unshadowed ground glow ONLY on far distant lamps (`|z - 8| > 22`) so foreground shadows stay razor-deep!
    if (Math.abs(z - 8.5) > 22) {
      (isCool ? coolPoolGeos : warmPoolGeos).push(placeGeo(new THREE.PlaneGeometry(13.5, 13.5), armX * 0.65, 0.02, z, -Math.PI / 2));
    }

    staticLampLights.push({
      id: nextLightId++,
      kind: 'spot',
      position: [armX, 7.25, z],
      direction: [side * -0.22, -0.975, 0],
      color: isCool ? [0.88, 0.95, 1.0] : [1.0, 0.68, 0.32],
      intensity: isCool ? 4.8 : 4.2,
      range: 21.0,
      angleRad: 0.95,
      isMoving: false,
    });
  }
}
scene.add(new THREE.Mesh(mergeStaticGeos(poleGeos), poleMat));
if (warmLensGeos.length) {
  const m = new THREE.Mesh(mergeStaticGeos(warmLensGeos), warmLensMat);
  scene.add(m); hideFromShadow.push(m);
}
if (coolLensGeos.length) {
  const m = new THREE.Mesh(mergeStaticGeos(coolLensGeos), coolLensMat);
  scene.add(m); hideFromShadow.push(m);
}
if (warmPoolGeos.length) {
  const m = new THREE.Mesh(mergeStaticGeos(warmPoolGeos), warmPoolMat);
  scene.add(m); hideFromShadow.push(m);
}
if (coolPoolGeos.length) {
  const m = new THREE.Mesh(mergeStaticGeos(coolPoolGeos), coolPoolMat);
  scene.add(m); hideFromShadow.push(m);
}

// ── 5 Real Job 151 Curved Spline Vehicles (10 moving headlights => 50 shadowed lights total!) ──
interface TrafficCar {
  group: THREE.Group;
  laneX: number;
  dir: 1 | -1; // +1 = coming toward +Z camera, -1 = outbound
  z: number;
  speed: number;
  headOffsets: [number, number, number][];
  lightIds: [number, number];
  strobe?: { red: THREE.Mesh; blue: THREE.Mesh };
}

// Sleek Fresnel-faded volumetric headlight cones (ZERO hard plastic arches!)
const beamGeo = new THREE.ConeGeometry(1.15, 12.0, 18, 1, true);
beamGeo.translate(0, -6.0, 0);
beamGeo.rotateX(-Math.PI / 2);
const beamMat = new THREE.MeshBasicNodeMaterial();
beamMat.transparent = true;
beamMat.blending = THREE.AdditiveBlending;
beamMat.depthWrite = false;
beamMat.side = THREE.DoubleSide;
beamMat.lights = false;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(beamMat as any).colorNode = Fn(() => {
  const vDir = cameraPosition.sub(positionWorld).normalize();
  const fres = pow(abs(dot(normalWorld.normalize(), vDir)), float(1.7));
  // uv.y = 1 at tip (lamp), 0 at far open mouth
  const lenFade = smoothstep(0.0, 0.85, uv().y).mul(smoothstep(1.0, 0.92, uv().y));
  const a = fres.mul(lenFade).mul(0.11);
  return vec4(0.86, 0.93, 1.0, a);
})();
const vehGlassMat = new THREE.MeshPhysicalMaterial({
  color: 0x0b1624, roughness: 0.06, metalness: 0.4, transparent: true, opacity: 0.72, depthWrite: false, side: THREE.DoubleSide,
});
const headBulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(6.2, 5.7, 4.4) });
const tailBulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 0.25, 0.14) });
const bulbGeo = new THREE.BoxGeometry(0.24, 0.09, 0.08);

const traffic: TrafficCar[] = [];
const carSpecs: { kind: VehicleKind; color: number; laneX: number; dir: 1 | -1; z: number; speed: number; strobe?: boolean }[] = [
  { kind: 'sedan', color: 0x3b6cb0, laneX: -2.7, dir: 1, z: -0.2, speed: 6.4 },
  { kind: 'police', color: 0x161f30, laneX: -5.3, dir: 1, z: -12.5, speed: 7.2, strobe: true },
  { kind: 'coupe', color: 0xb92b27, laneX: 2.6, dir: -1, z: 12.0, speed: 7.8 },
  { kind: 'suv', color: 0x2e4036, laneX: 5.3, dir: -1, z: 0.5, speed: 5.8 },
  { kind: 'minivan', color: 0x627084, laneX: -2.6, dir: 1, z: -30.0, speed: 6.0 },
];
const initialCarZ = carSpecs.map((c) => c.z);

for (const sp of carSpecs) {
  const gen = buildVehicle(sp.kind, { paintHex: sp.color, seed: 200 + sp.kind.length * 17 }, { look: 'realistic', lod: currentTier === 'phone' ? 'far' : 'near' });
  const grp = new THREE.Group();
  grp.position.set(sp.laneX, 0, sp.z);
  grp.rotation.y = sp.dir === 1 ? 0 : Math.PI;

  const mkGeo = (arr: { positions: Float32Array; normals: Float32Array; colors: Float32Array; indices: Uint32Array }) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(arr.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(arr.normals, 3));
    g.setAttribute('color', new THREE.BufferAttribute(arr.colors, 3));
    g.setIndex(new THREE.BufferAttribute(arr.indices, 1));
    return g;
  };
  grp.add(new THREE.Mesh(mkGeo(gen.body), vehicleBodyMat));
  if (gen.glass.triangleCount > 0) {
    const glass = new THREE.Mesh(mkGeo(gen.glass), vehGlassMat);
    grp.add(glass);
    hideFromShadow.push(glass);
  }
  const headOffsets: [number, number, number][] = [];
  for (const h of gen.lamps.headLamps) {
    const b = new THREE.Mesh(bulbGeo, headBulbMat);
    b.position.set(h[0], h[1], h[2] + 0.03);
    grp.add(b);
    hideFromShadow.push(b);
    // Volumetric headlight cone (excluded from shadow depth bake!)
    const cone = new THREE.Mesh(beamGeo, beamMat);
    cone.position.set(h[0], h[1], h[2] + 0.18);
    cone.rotation.x = 0.08;
    grp.add(cone);
    hideFromShadow.push(cone);
    headOffsets.push([h[0], h[1] + 0.12, h[2] + 0.65]);
  }
  for (const t of gen.lamps.tailLamps) {
    const b = new THREE.Mesh(bulbGeo, tailBulbMat);
    b.position.set(t[0], t[1], t[2] - 0.03);
    grp.add(b);
    hideFromShadow.push(b);
  }
  let strobe: { red: THREE.Mesh; blue: THREE.Mesh } | undefined;
  if (sp.strobe && gen.lamps.emergency.length >= 2) {
    const sg = new THREE.BoxGeometry(0.36, 0.11, 0.16);
    const rM = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: new THREE.Color(4.8, 0.2, 0.15) }));
    const bM = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.72, 5.0) }));
    rM.position.set(gen.lamps.emergency[0][0], gen.lamps.emergency[0][1] + 0.02, gen.lamps.emergency[0][2]);
    bM.position.set(gen.lamps.emergency[1][0], gen.lamps.emergency[1][1] + 0.02, gen.lamps.emergency[1][2]);
    grp.add(rM, bM);
    hideFromShadow.push(rM, bM);
    strobe = { red: rM, blue: bM };
  }
  scene.add(grp);
  traffic.push({
    group: grp,
    laneX: sp.laneX,
    dir: sp.dir,
    z: sp.z,
    speed: sp.speed,
    headOffsets: headOffsets.slice(0, 2),
    lightIds: [nextLightId++, nextLightId++],
    strobe,
  });
}

// ── Live Atlas Cache Diagnostic Quad (bottom-right corner HUD rendered in ortho pass!) ──
const atlasScene = new THREE.Scene();
const atlasCam = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
const atlasQuad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowSys.makeAtlasDebugMaterial());
atlasQuad.position.set(0.5, 0.5, 0);
atlasScene.add(atlasQuad);

function buildFrameLights(movedOut: MovingBounds[]): ShadowedLightDesc[] {
  const out: ShadowedLightDesc[] = [...staticLampLights];
  for (const c of traffic) {
    if (!freezeTraffic) {
      movedOut.push({ cx: c.laneX, cy: 1.0, cz: c.z, radius: 3.4 });
    }
    const dz = c.dir;
    for (let i = 0; i < c.headOffsets.length; i++) {
      const [ox, oy, oz] = c.headOffsets[i];
      const wx = c.laneX + (c.dir === 1 ? ox : -ox);
      const wz = c.z + (c.dir === 1 ? oz : -oz);
      out.push({
        id: c.lightIds[i],
        kind: 'spot',
        position: [wx, oy, wz],
        direction: [0, -0.075, dz * 0.997],
        color: [0.96, 0.98, 1.0],
        intensity: 8.2,
        range: 29.0,
        angleRad: 0.44,
        isMoving: !freezeTraffic,
      });
    }
  }
  return out;
}

// ── UI Bindings ──
const btnShadows = document.getElementById('btnShadows') as HTMLButtonElement;
const btnTier = document.getElementById('btnTier') as HTMLButtonElement;
const btnFreeze = document.getElementById('btnFreeze') as HTMLButtonElement;
const btnAtlas = document.getElementById('btnAtlas') as HTMLButtonElement;
const statsEl = document.getElementById('stats') as HTMLDivElement;
const legendEl = document.getElementById('legend') as HTMLDivElement;

function syncButtons(): void {
  btnShadows.textContent = shadowsOn ? 'Shadows: On' : 'Shadows: Off';
  btnShadows.className = shadowsOn ? 'on' : '';
  btnTier.textContent = currentTier === 'phone' ? 'Tier: Phone (4)' : currentTier === 'ultra' ? 'Tier: Ultra (50)' : 'Tier: High (50)';
  btnFreeze.textContent = freezeTraffic ? 'Traffic: Frozen' : 'Traffic: Live';
  btnFreeze.className = freezeTraffic ? 'good' : '';
  btnAtlas.textContent = showAtlas ? 'Atlas: Shown' : 'Atlas: Hidden';
  btnAtlas.className = showAtlas ? 'on' : '';
  legendEl.style.display = showAtlas ? 'block' : 'none';
}
syncButtons();

btnShadows.onclick = () => { shadowsOn = !shadowsOn; shadowSys.setEnabled(shadowsOn); syncButtons(); };
btnTier.onclick = () => {
  currentTier = currentTier === 'high' ? 'phone' : 'high';
  shadowSys.setTier(currentTier);
  shadowSys.invalidateAll();
  syncButtons();
};
btnFreeze.onclick = () => { freezeTraffic = !freezeTraffic; syncButtons(); };
btnAtlas.onclick = () => { showAtlas = !showAtlas; syncButtons(); };

// ── Main Loop & Honest Un-VSynced GPU Benchmark Hook ──
let frames = 0;
let simTime = 0;
let lastNow = performance.now();

function renderOneFrame(dt: number): void {
  if (!freezeTraffic) {
    simTime += dt;
    for (const c of traffic) {
      c.z += c.dir * c.speed * dt;
      if (c.z > 52) c.z = -56;
      if (c.z < -56) c.z = 52;
      c.group.position.z = c.z;
    }
  }
  for (const c of traffic) {
    if (c.strobe) {
      const flash = Math.floor(simTime * 7.5) % 2 === 0;
      c.strobe.red.visible = flash;
      c.strobe.blue.visible = !flash;
    }
  }

  const movedBounds: MovingBounds[] = [];
  const lights = buildFrameLights(movedBounds);
  shadowSys.update(renderer, scene, camera, lights, movedBounds, hideFromShadow, showAtlas);

  renderer.autoClear = true;
  renderer.render(scene, camera);

  if (showAtlas) {
    const w = renderer.domElement.clientWidth || window.innerWidth;
    const h = renderer.domElement.clientHeight || window.innerHeight;
    const sz = Math.min(248, Math.round(Math.min(w, h) * 0.34));
    renderer.autoClear = false;
    renderer.setScissorTest(true);
    renderer.setViewport(w - sz - 12, 42, sz, sz);
    renderer.setScissor(w - sz - 12, 42, sz, sz);
    renderer.render(atlasScene, atlasCam);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, w, h);
    renderer.setScissor(0, 0, w, h);
    renderer.autoClear = true;
  }
}

function tick(nowArg?: number): void {
  const now = measuring && nowArg !== undefined ? nowArg : performance.now();
  const dt = measuring ? 1 / 60 : Math.min(0.05, Math.max(0.001, (now - lastNow) * 0.001));
  lastNow = now;
  controls.update();
  renderOneFrame(dt);
  frames++;

  const st = shadowSys.stats;
  if (frames % 8 === 0 || frames < 5) {
    statsEl.textContent =
      `active lights : ${st.activeLights} (${st.shadowedLights} shadowed / ${st.maxSlots} slots)\n` +
      `tile cache    : ${st.tilesBakedThisFrame} baked · ${st.tilesCached} cached\n` +
      `atlas         : ${st.atlasPx}px (${st.tilePx}px tiles) · ${st.cpuMs.toFixed(2)} ms CPU`;
  }
  (window as unknown as Record<string, unknown>).__msFrames = frames;
  if (!measuring) requestAnimationFrame(tick);
}

// Pre-warm all 50 atlas tiles across initial frames before setting __msReady!
window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
});

const win = window as unknown as Record<string, unknown>;
win.__msStats = () => ({ ...shadowSys.stats, shadowsOn, currentTier, freezeTraffic, showAtlas });
win.__msSet = (opts: Partial<{ shadows: boolean; flipY: number; tier: ManyShadowsTier; freeze: boolean; atlas: boolean; resetCars: boolean; camPos: [number, number, number]; target: [number, number, number] }>) => {
  if (opts.shadows !== undefined) { shadowsOn = opts.shadows; shadowSys.setEnabled(shadowsOn); }
  if (opts.flipY !== undefined) shadowSys.uFlipY.value = opts.flipY;
  if (opts.tier !== undefined && opts.tier !== currentTier) { currentTier = opts.tier; shadowSys.setTier(currentTier); shadowSys.invalidateAll(); }
  if (opts.freeze !== undefined) freezeTraffic = opts.freeze;
  if (opts.atlas !== undefined) showAtlas = opts.atlas;
  if (opts.resetCars) {
    traffic.forEach((c, i) => { c.z = initialCarZ[i]; c.group.position.z = c.z; });
    shadowSys.invalidateAll();
  }
  if (opts.camPos) camera.position.set(...opts.camPos);
  if (opts.target) controls.target.set(...opts.target);
  controls.update();
  syncButtons();
};
win.__msBench = async (runs = 20) => {
  // Honest un-vsynced GPU timing via queue.onSubmittedWorkDone()!
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dev = (renderer as { backend?: { device?: { queue: { onSubmittedWorkDone(): Promise<unknown> } } } }).backend?.device;
  const runMode = async (mode: 'off' | 'on_cached' | 'on_moving') => {
    const prevSh = shadowsOn;
    const prevFr = freezeTraffic;
    shadowsOn = mode !== 'off';
    freezeTraffic = mode === 'on_cached';
    shadowSys.setEnabled(shadowsOn);
    // Warm atlas completely so `on_cached` reflects true steady-state 0-bake frames!
    const warm = mode === 'on_cached' ? 32 : 6;
    for (let w = 0; w < warm; w++) renderOneFrame(0.016);
    if (dev) await dev.queue.onSubmittedWorkDone();

    const t0 = performance.now();
    for (let i = 0; i < runs; i++) {
      renderOneFrame(0.016);
      if (dev) await dev.queue.onSubmittedWorkDone();
    }
    const avgMs = (performance.now() - t0) / runs;
    shadowsOn = prevSh;
    freezeTraffic = prevFr;
    shadowSys.setEnabled(shadowsOn);
    return Number(avgMs.toFixed(3));
  };
  // Global warm-up first so all shaders/clocks settle equally before comparing modes!
  await runMode('on_cached');
  const off = await runMode('off');
  const cached = await runMode('on_cached');
  const moving = await runMode('on_moving');
  const off2 = await runMode('off');
  const baseOff = Number(((off + off2) * 0.5).toFixed(3));
  return {
    offMs: baseOff,
    cachedOnMs: cached,
    movingOnMs: moving,
    deltaCachedMs: Number((cached - baseOff).toFixed(3)),
    deltaMovingMs: Number((moving - baseOff).toFixed(3)),
    tier: currentTier,
  };
};

win.__msReady = true;
if (measuring) meter({ renderer })!(tick);
else requestAnimationFrame(tick);
