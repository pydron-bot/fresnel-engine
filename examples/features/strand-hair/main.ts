/**
 * Feature page: Job 147 — Real Strand Hair on Meta's Measured Body (`src/experimental/strandHair/`).
 * 128 guide strands lead 1,600 strands (High/Ultra), 240 ribbons (Phone max), or 64 far locks,
 * colliding with the measured head ellipsoid, neck, chest, and shoulders, and shaded by `FurLightingModel`.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ARTICULATED_BODY as B, ArticulatedHumanoid } from '../../../src/kits/characters/index';
import { BodyModel } from '../measured-body/body';
import { measure, measuresFor } from '../measured-body/measure';
import { MeasuredPerson } from '../measured-body/person';
import { MeasuredSkin } from '../measured-body/skin';
import {
  StrandHairMesh, StrandHairSim,
  type HairColliders, type HairColorKind, type HairCutKind, type HairLod, type ScalpRoot, type V3,
} from '../../../src/experimental/strandHair';

const params = new URLSearchParams(location.search);
let cut: HairCutKind = (params.get('cut') as HairCutKind) || 'long';
let color: HairColorKind = (params.get('color') as HairColorKind) || 'auburn';
const isPhone = Math.min(innerWidth, innerHeight) <= 520 || params.get('tier') === 'phone';
let lod: HairLod = (params.get('lod') as HairLod) || (isPhone ? 'ribbons' : 'strands');
let windStrength = Number(params.get('wind') ?? 1.5);
let wetness = Number(params.get('wet') ?? 0.0);
let headMotion = params.get('motion') !== '0';

const renderer = new THREE.WebGPURenderer({ antialias: !isPhone, forceWebGL: params.get('backend') === 'webgl' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, isPhone ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.25;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
await renderer.init();
document.body.appendChild(renderer.domElement);
document.getElementById('backend')!.textContent = (renderer.backend as { isWebGLBackend?: boolean })?.isWebGLBackend ? 'WebGL2' : 'WebGPU';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x28303c);
scene.fog = new THREE.Fog(0x28303c, 5, 16);

const camera = new THREE.PerspectiveCamera(28, innerWidth / innerHeight, 0.05, 40);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

// Studio portrait lighting with strong warm backlit rim light to make Marschner hair sheen sing!
scene.add(new THREE.HemisphereLight(0xdce8f8, 0x3b3530, 1.1));
const key = new THREE.DirectionalLight(0xfff4e0, 2.7);
key.position.set(2.2, 2.8, 2.6);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
Object.assign(key.shadow.camera, { left: -1.5, right: 1.5, top: 2.2, bottom: -0.5, near: 0.5, far: 10 });
const fill = new THREE.DirectionalLight(0xd2e4fa, 1.85);
fill.position.set(-2.5, 1.9, 2.2);
const rim = new THREE.DirectionalLight(0xffdfb0, 3.2);
rim.position.set(-1.1, 2.4, -2.5);
scene.add(key, fill, rim);

// Load Meta's real measured human body (`examples/features/measured-body/human.body`).
const model = new BodyModel(await (await fetch(new URL('../measured-body/human.body', import.meta.url))).arrayBuffer());
const person = new MeasuredPerson(model, { height: 1.72 });
const meas = measure(person, 2);
const rig = new ArticulatedHumanoid(undefined, undefined, measuresFor(person, meas));
rig.resetStanding(0, 0, 0, 0);
const skinMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.62 });
const skin = new MeasuredSkin(person, meas, skinMat);
skin.follow(rig, 1);
scene.add(skin.mesh);

// Locate exact head joint index, neck, and shoulders directly from `person.states`!
const jHead = model.joints.indexOf('c_head');
const jNeck = model.joints.indexOf('c_neck');
const jUpL = model.joints.indexOf('l_uparm');
const jUpR = model.joints.indexOf('r_uparm');
const readJ = (j: number): V3 => [person.states[j * 8], person.states[j * 8 + 1], person.states[j * 8 + 2]];
const jHeadRest = readJ(jHead);
const jNeckRest = readJ(jNeck);
const jLSh = readJ(jUpL);
const jRSh = readJ(jUpR);

// Extract real scalp roots directly from Meta's measured head vertices (`B.HEAD`!)
// Note: `person.surface` and `person.bind` (8 floats/joint) are in **centimeters**; `person.states` is in metres.
const scalpRoots: ScalpRoot[] = [];
const headCenterLocal: V3 = [0, 0.092, 0.008];
const bhx = person.bind[jHead * 8] * 0.01;
const bhy = person.bind[jHead * 8 + 1] * 0.01;
const bhz = person.bind[jHead * 8 + 2] * 0.01;
for (let p = 0; p < model.points; p++) {
  if (meas.owner[p] !== B.HEAD) continue;
  const vx = person.surface[p * 3] * 0.01 - bhx;
  const vy = person.surface[p * 3 + 1] * 0.01 - bhy;
  const vz = person.surface[p * 3 + 2] * 0.01 - bhz;
  const rx = vx - headCenterLocal[0];
  const ry = vy - headCenterLocal[1];
  const rz = vz - headCenterLocal[2];
  const len = Math.hypot(rx, ry, rz);
  if (len < 0.055 || len > 0.145) continue;
  const nx = rx / len, ny = ry / len, nz = rz / len;
  const az = Math.atan2(nx, nz);
  const el = Math.asin(Math.max(-1, Math.min(1, ny)));
  // Exclude lower face/jaw/nose/eyes/brow so strands grow strictly from real cranial scalp!
  if (el > -0.44 && (rz < 0.032 || ry > 0.072)) {
    scalpRoots.push({ pos: [vx + nx * 0.003, vy + ny * 0.003, vz + nz * 0.003], normal: [nx, ny, nz], az, el });
  }
}
// Add crisp Fibonacci cranial-cap roots if measured head mesh is sparse on the crown (keeps density even!)
if (scalpRoots.length < 220) {
  for (let i = 0; i < 220; i++) {
    const t = (i + 0.5) / 220;
    const ny = 1 - t * 1.38;
    const rH = Math.sqrt(Math.max(0, 1 - ny * ny));
    const az = i * 2.399963;
    const nx = Math.sin(az) * rH, nz = Math.cos(az) * rH;
    const el = Math.asin(Math.max(-1, Math.min(1, ny)));
    const vx = nx * 0.088, vy = 0.092 + ny * 0.106, vz = 0.006 + nz * 0.101;
    if (vz < 0.035 || vy > 0.165) {
      scalpRoots.push({ pos: [vx, vy, vz], normal: [nx, ny, nz], az: Math.atan2(nx, nz), el });
    }
  }
}

// Compute real head-center, neck, chest & shoulder collision capsules directly from the measured body!
const headPosWorld: V3 = [...jHeadRest];
const colliders: HairColliders = {
  head: { center: [jHeadRest[0], jHeadRest[1] + 0.088, jHeadRest[2] + 0.008], radii: [0.086, 0.106, 0.102] },
  neck: { a: [jNeckRest[0], jNeckRest[1] - 0.02, jNeckRest[2]], b: [jHeadRest[0], jHeadRest[1] + 0.02, jHeadRest[2]], radius: 0.058 },
  shoulders: [
    { a: [jNeckRest[0], jNeckRest[1] - 0.055, jNeckRest[2] - 0.01], b: [jLSh[0], jLSh[1] + 0.01, jLSh[2]], radius: 0.078 },
    { a: [jNeckRest[0], jNeckRest[1] - 0.055, jNeckRest[2] - 0.01], b: [jRSh[0], jRSh[1] + 0.01, jRSh[2]], radius: 0.078 },
  ],
  chest: { a: [0, jLSh[1] - 0.18, -0.02], b: [0, jLSh[1] - 0.02, 0.0], radius: 0.135 },
};

// Dark painted cranial scalp shell hugging the measured skull slightly proud at the crown (soft clean hairline!).
const scalpCap = new THREE.Mesh(
  new THREE.SphereGeometry(0.094, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.50),
  new THREE.MeshStandardNodeMaterial({ color: 0x24160f, roughness: 0.90 }),
);
scalpCap.scale.set(0.92, 1.13, 1.10);
scalpCap.position.set(headCenterLocal[0], headCenterLocal[1] + 0.008, headCenterLocal[2] - 0.012);
scalpCap.rotation.x = -0.24;
const capGroup = new THREE.Group();
capGroup.position.set(headPosWorld[0], headPosWorld[1], headPosWorld[2]);
capGroup.add(scalpCap);
scene.add(capGroup);

let sim = new StrandHairSim(scalpRoots, { cut, guideCount: 128, segments: 8, seed: 2026 });
sim.reset(headPosWorld, [0, 0, 0, 1]);
let hairMesh = new StrandHairMesh(sim, lod, color, 2026);
scene.add(hairMesh.mesh);

// Settle hair naturally onto shoulders immediately at load (good within 10 seconds!)
for (let i = 0; i < 45; i++) sim.step(1 / 60, headPosWorld, [0, 0, 0, 1], colliders, [windStrength, 0, 0], wetness, i / 60);
hairMesh.sync(sim, wetness, colliders.head.center);

function rebuildHair(): void {
  scene.remove(hairMesh.mesh);
  hairMesh.dispose();
  sim = new StrandHairSim(scalpRoots, { cut, guideCount: 128, segments: 8, seed: 2026 });
  sim.reset(headPosWorld, headQuatArr);
  for (let i = 0; i < 40; i++) sim.step(1 / 60, headPosWorld, headQuatArr, colliders, [windStrength, 0, 0], wetness, i / 60);
  hairMesh = new StrandHairMesh(sim, lod, color, 2026);
  scene.add(hairMesh.mesh);
  (scalpCap.material as THREE.MeshStandardNodeMaterial).color.copy(hairMesh.uRootCol.value);
}

// Frame camera tightly on head + shoulders portrait!
camera.position.set(0.36, jHeadRest[1] + 0.14, 0.86);
controls.target.set(0, jHeadRest[1] + 0.03, 0);
controls.update();

const partsBuf = new Float64Array(B.COUNT * 4);
const headQ = new THREE.Quaternion();
const headEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const headQuatArr: [number, number, number, number] = [0, 0, 0, 1];
const tmpQ = new THREE.Quaternion();

const statsEl = document.getElementById('stats')!;
const cutSel = document.getElementById('cutSel') as HTMLSelectElement;
const colSel = document.getElementById('colSel') as HTMLSelectElement;
const windSl = document.getElementById('windSl') as HTMLInputElement;
const wetSl = document.getElementById('wetSl') as HTMLInputElement;
cutSel.value = cut;
colSel.value = color;
windSl.value = String(windStrength);
wetSl.value = String(wetness);
document.getElementById('windVal')!.textContent = `${windStrength.toFixed(1)} m/s`;
document.getElementById('wetVal')!.textContent = `${Math.round(wetness * 100)}%`;

const syncBtns = () => {
  document.getElementById('lodStrands')!.classList.toggle('active', lod === 'strands');
  document.getElementById('lodRibbons')!.classList.toggle('active', lod === 'ribbons');
  document.getElementById('lodLocks')!.classList.toggle('active', lod === 'locks');
  document.getElementById('motionBtn')!.classList.toggle('active', headMotion);
};

cutSel.onchange = () => { cut = cutSel.value as HairCutKind; rebuildHair(); };
colSel.onchange = () => { color = colSel.value as HairColorKind; hairMesh.setColor(color); (scalpCap.material as THREE.MeshStandardNodeMaterial).color.copy(hairMesh.uRootCol.value); };
document.getElementById('lodStrands')!.onclick = () => { lod = 'strands'; syncBtns(); rebuildHair(); };
document.getElementById('lodRibbons')!.onclick = () => { lod = 'ribbons'; syncBtns(); rebuildHair(); };
document.getElementById('lodLocks')!.onclick = () => { lod = 'locks'; syncBtns(); rebuildHair(); };
document.getElementById('motionBtn')!.onclick = () => { headMotion = !headMotion; syncBtns(); };
windSl.oninput = () => { windStrength = Number(windSl.value); document.getElementById('windVal')!.textContent = `${windStrength.toFixed(1)} m/s`; };
wetSl.oninput = () => { wetness = Number(wetSl.value); document.getElementById('wetVal')!.textContent = `${Math.round(wetness * 100)}%`; };
window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
syncBtns();
(scalpCap.material as THREE.MeshStandardNodeMaterial).color.copy(hairMesh.uRootCol.value);

let frame = 0;
const t0 = performance.now();
function step(): void {
  const f0 = performance.now();
  const t = (f0 - t0) * 0.001;

  // Gently turn and nod the real measured head so strands swing & drape over the shoulders!
  const yaw = headMotion ? Math.sin(t * 1.15) * 0.42 : 0;
  const pitch = headMotion ? Math.sin(t * 0.72) * 0.14 : 0;
  headEuler.set(pitch, yaw, 0);
  headQ.setFromEuler(headEuler);
  headQuatArr[0] = headQ.x; headQuatArr[1] = headQ.y; headQuatArr[2] = headQ.z; headQuatArr[3] = headQ.w;

  for (let b = 0; b < B.COUNT; b++) {
    if (b === B.HEAD) { headQ.toArray(partsBuf, b * 4); }
    else if (b === B.NECK) { tmpQ.setFromEuler(new THREE.Euler(pitch * 0.35, yaw * 0.35, 0)).toArray(partsBuf, b * 4); }
    else { partsBuf[b * 4] = 0; partsBuf[b * 4 + 1] = 0; partsBuf[b * 4 + 2] = 0; partsBuf[b * 4 + 3] = 1; }
  }
  const pelv = rig.bodies[B.PELVIS].pos;
  skin.pose(partsBuf, pelv.x, pelv.y, pelv.z);
  const hp = readJ(jHead);
  headPosWorld[0] = hp[0]; headPosWorld[1] = hp[1]; headPosWorld[2] = hp[2];
  capGroup.position.set(hp[0], hp[1], hp[2]);
  capGroup.quaternion.copy(headQ);

  const hc = new THREE.Vector3(headCenterLocal[0], headCenterLocal[1], headCenterLocal[2]).applyQuaternion(headQ);
  colliders.head.center[0] = hp[0] + hc.x;
  colliders.head.center[1] = hp[1] + hc.y;
  colliders.head.center[2] = hp[2] + hc.z;

  const s0 = performance.now();
  sim.step(1 / 60, headPosWorld, headQuatArr, colliders, [windStrength, 0, windStrength * 0.25], wetness, t);
  hairMesh.sync(sim, wetness, colliders.head.center);
  const simMs = performance.now() - s0;

  controls.update();
  renderer.render(scene, camera);
  const totMs = performance.now() - f0;

  statsEl.textContent =
    `${cut} · ${lod} · ${color} · ${sim.guideCount} guides → ${hairMesh.strandCount} rendered\n` +
    `tris: ${hairMesh.triangleCount.toLocaleString()} · sim: ${simMs.toFixed(2)} ms · frame: ${totMs.toFixed(2)} ms`;

  frame++;
  (window as unknown as Record<string, unknown>).__hair = {
    frames: frame,
    tris: hairMesh.triangleCount,
    simMs,
    setState: (cfg: { cut?: HairCutKind; lod?: HairLod; color?: HairColorKind; wind?: number; wet?: number; motion?: boolean; cam?: [number, number, number]; target?: [number, number, number] }) => {
      let needRebuild = false;
      if (cfg.cut && cfg.cut !== cut) { cut = cfg.cut; cutSel.value = cut; needRebuild = true; }
      if (cfg.lod && cfg.lod !== lod) { lod = cfg.lod; needRebuild = true; }
      if (cfg.color) { color = cfg.color; colSel.value = color; hairMesh.setColor(color); (scalpCap.material as THREE.MeshStandardNodeMaterial).color.copy(hairMesh.uRootCol.value); }
      if (typeof cfg.wind === 'number') { windStrength = cfg.wind; windSl.value = String(windStrength); document.getElementById('windVal')!.textContent = `${windStrength.toFixed(1)} m/s`; }
      if (typeof cfg.wet === 'number') { wetness = cfg.wet; wetSl.value = String(wetness); document.getElementById('wetVal')!.textContent = `${Math.round(wetness * 100)}%`; }
      if (typeof cfg.motion === 'boolean') headMotion = cfg.motion;
      if (needRebuild) rebuildHair();
      for (let i = 0; i < 30; i++) {
        sim.step(1 / 60, headPosWorld, headQuatArr, colliders, [windStrength, 0, windStrength * 0.25], wetness, t + i / 60);
      }
      hairMesh.sync(sim, wetness, colliders.head.center);
      syncBtns();
      if (cfg.cam) camera.position.set(cfg.cam[0], cfg.cam[1], cfg.cam[2]);
      if (cfg.target) controls.target.set(cfg.target[0], cfg.target[1], cfg.target[2]);
      controls.update();
    },
  };
  requestAnimationFrame(step);
}
requestAnimationFrame(step);
