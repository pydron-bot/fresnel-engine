/**
 * Standalone Worn Cloth feature demo (`examples/features/worn-cloth/main.ts`, Job 216).
 * Turning `HumanoidRig` wearing a tunic or hoodie with bone-capsule collision,
 * live toggle between Realistic woven PBR fabric and Drawn two-tone cloth,
 * Hitstop (0×), Noticing (0.5×), and Teleport safety.
 */
import * as THREE from 'three/webgpu';
import {
  WornClothRig,
  createFabricMaterial,
  createHumanoidClothColliders,
  recommendPanelGrid,
} from '../../../src/experimental/cloth';
import { buildHumanoidRig, humanoidDims } from '../../../src/kits/characters';
import { GamePipeline } from '../../../src/webgpu/game/gamePipeline';

const params = new URLSearchParams(location.search);
const forceWebGL = params.has('webgl');
const isPhone = innerHeight < 500 || matchMedia('(pointer: coarse)').matches;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x181518);
const camera = new THREE.PerspectiveCamera(40, Math.max(0.2, innerWidth / Math.max(1, innerHeight)), 0.1, 80);
camera.position.set(0, 1.35, 3.35);
camera.lookAt(0, 0.85, 0);

const pipeline = await GamePipeline.create(scene, camera, {
  container: document.getElementById('stage')!,
  backend: forceWebGL ? 'webgl' : 'auto',
  tier: isPhone ? 'phone' : 'high',
  settings: {
    shadows: 'off', ao: false, giMode: 'off', fog: false, froxelFog: false, farFog: false,
    clouds: 'off', cloudShadows: false, ssr: false, volumetric: false, godrays: false,
    motionBlur: false, dof: 'off', flare: false, localTonemap: 'off', autoExposure: false,
    terrainVt: false, grade: 'off', lens: false, toneMap: 'none', bloom: 'off', aa: 'FXAA',
  },
});

const hemi = new THREE.HemisphereLight(0xf6ede0, 0x2f282a, 1.45);
const key = new THREE.DirectionalLight(0xffe9c8, 1.7);
key.position.set(3, 5, 4);
const rim = new THREE.DirectionalLight(0x9bc7ff, 0.9);
rim.position.set(-4, 3, -3);
const floor = new THREE.Mesh(
  new THREE.CircleGeometry(4.5, 48),
  new THREE.MeshStandardNodeMaterial({ color: 0x242024, roughness: 0.9 }),
);
floor.rotation.x = -Math.PI / 2;
scene.add(hemi, key, rim, floor);

// Build standard HumanoidRig (NO measured body or human.body dependency!)
const rig = buildHumanoidRig(humanoidDims({ height: 0.92, shoulders: 0.82, limbs: 0.86, hips: 1.1 }));
const mannequin = new THREE.Group();
mannequin.add(rig.root);
const skinMat = new THREE.MeshStandardNodeMaterial({ color: 0xd8b49a, roughness: 0.68 });
const jeanMat = createFabricMaterial({ color: 0x2e4e7a, weave: 'denim', style: 'realistic' });

function attachLimbMesh(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, y: number) {
  const m = new THREE.Mesh(geo, mat);
  m.position.y = y;
  parent.add(m);
}
const torsoMeshes: THREE.Mesh[] = [];
const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.1, 12), skinMat);
neckMesh.position.y = 0.04;
rig.bones.neck.add(neckMesh);
attachLimbMesh(rig.bones.head, new THREE.SphereGeometry(0.115, 20, 16), skinMat, 0.11);
const hipsMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.16), jeanMat);
hipsMesh.position.y = 0.04;
rig.bones.hips.add(hipsMesh);
for (const [bone, geo, y] of [
  [rig.bones.spine, new THREE.BoxGeometry(0.24, 0.21, 0.16), 0.1],
  [rig.bones.chest, new THREE.BoxGeometry(0.27, 0.23, 0.17), 0.1],
] as const) {
  const m = new THREE.Mesh(geo, skinMat);
  m.position.y = y;
  bone.add(m);
  torsoMeshes.push(m);
}
for (const side of ['L', 'R'] as const) {
  attachLimbMesh(rig.bones[`thigh${side}`], new THREE.CylinderGeometry(0.068, 0.056, 0.36, 12), jeanMat, -0.18);
  attachLimbMesh(rig.bones[`shin${side}`], new THREE.CylinderGeometry(0.054, 0.042, 0.36, 12), jeanMat, -0.18);
  const up = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.04, 0.24, 10), skinMat);
  up.position.y = -0.12;
  rig.bones[`upperArm${side}`].add(up);
  torsoMeshes.push(up);
  const lo = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.03, 0.22, 10), skinMat);
  lo.position.y = -0.11;
  rig.bones[`lowerArm${side}`].add(lo);
  torsoMeshes.push(lo);
}
scene.add(mannequin);

const grid = recommendPanelGrid(isPhone ? 'phone' : 'high');
const colliders = createHumanoidClothColliders(rig.bones as unknown as Record<string, THREE.Object3D>, 0.92);
let cloth: WornClothRig | null = null;
const clothGroup = new THREE.Group();
scene.add(clothGroup);

let curOutfit: 'tunic' | 'hoodie' = 'tunic';
let curStyle: 'realistic' | 'drawn' = 'realistic';
let curMotion: 'idle' | 'run' | 'spin' | 'dash' | 'land' = 'run';
let timeScale = 1.0;

function rebuildGarment() {
  if (cloth) {
    cloth.dispose();
    while (clothGroup.children.length) clothGroup.remove(clothGroup.children[0]);
  }
  cloth = new WornClothRig(rig.root, colliders);
  const isTunic = curOutfit === 'tunic';
  const mat = createFabricMaterial({
    color: isTunic ? 0xd45b8d : 0x3b7ec2,
    accentColor: isTunic ? 0x9b3360 : 0x1e4066,
    style: curStyle,
    weave: isTunic ? 'jersey' : 'knit',
    rimColor: isTunic ? 0xffcae0 : 0xa6d2ff,
    rimStrength: 0.45,
  });
  for (const m of torsoMeshes) m.material = mat;
  const front = cloth.addPanel(
    {
      id: `${curOutfit}-front`,
      pinBone: rig.bones.hips,
      cols: grid.cols,
      rows: grid.rows,
      widthTop: isTunic ? 0.29 : 0.27,
      widthBottom: isTunic ? 0.40 : 0.30,
      length: isTunic ? 0.46 : 0.20,
      offset: [0, isTunic ? 0.105 : 0.115, isTunic ? 0.095 : 0.092],
      outBias: isTunic ? 0.035 : 0.016,
      stiffness: isTunic ? 0.38 : 0.28,
      damping: 0.08,
    },
    mat,
  );
  const back = cloth.addPanel(
    {
      id: `${curOutfit}-back`,
      pinBone: isTunic ? rig.bones.hips : rig.bones.chest,
      cols: grid.cols,
      rows: grid.rows,
      widthTop: isTunic ? 0.29 : 0.24,
      widthBottom: isTunic ? 0.40 : 0.22,
      length: isTunic ? 0.48 : 0.25,
      offset: [0, isTunic ? 0.105 : 0.175, isTunic ? -0.095 : -0.10],
      outBias: isTunic ? -0.035 : -0.025,
      stiffness: isTunic ? 0.38 : 0.28,
      damping: 0.09,
    },
    mat,
  );
  if (front) clothGroup.add(front);
  if (back) clothGroup.add(back);
  cloth.reset();
}
rebuildGarment();
await pipeline.prewarm({ includeHidden: true, frames: 1 });

// Wire controls
const bindGroup = (id: string, attr: string, cb: (val: string) => void) => {
  const el = document.getElementById(id)!;
  el.querySelectorAll('button').forEach((b) => {
    b.onclick = () => {
      el.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      cb(b.getAttribute(attr)!);
    };
  });
};
bindGroup('outfitBtns', 'data-outfit', (v) => { curOutfit = v as typeof curOutfit; rebuildGarment(); });
bindGroup('styleBtns', 'data-style', (v) => { curStyle = v as typeof curStyle; rebuildGarment(); });
bindGroup('motionBtns', 'data-motion', (v) => { curMotion = v as typeof curMotion; });

const btnHitstop = document.getElementById('btnHitstop')!;
const btnSlow = document.getElementById('btnSlow')!;
btnHitstop.onclick = () => {
  timeScale = timeScale === 0 ? 1.0 : 0;
  btnHitstop.classList.toggle('on', timeScale === 0);
  btnSlow.classList.remove('on');
};
btnSlow.onclick = () => {
  timeScale = timeScale === 0.5 ? 1.0 : 0.5;
  btnSlow.classList.toggle('on', timeScale === 0.5);
  btnHitstop.classList.remove('on');
};
document.getElementById('btnTeleport')!.onclick = () => {
  mannequin.position.x = mannequin.position.x > 5 ? 0 : 20;
  camera.position.set(mannequin.position.x, 1.35, 3.35);
  camera.lookAt(mannequin.position.x, 0.85, 0);
  floor.position.x = mannequin.position.x;
};

let t = 0;
let last = performance.now();
const statsEl = document.getElementById('stats')!;
function frame(now: number) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  t += dt * timeScale;
  const b = rig.bones;
  if (curMotion === 'idle') {
    rig.root.position.set(0, 0, 0);
    rig.root.rotation.y = t * 0.55;
    b.thighL.rotation.x = b.thighR.rotation.x = 0;
    b.shinL.rotation.x = b.shinR.rotation.x = 0;
    b.spine.rotation.x = 0.03 * Math.sin(t * 2);
  } else if (curMotion === 'run') {
    rig.root.position.set(0, Math.abs(Math.sin(t * 8)) * 0.05, 0);
    rig.root.rotation.y = t * 0.45;
    b.thighL.rotation.x = Math.sin(t * 8) * 0.65;
    b.thighR.rotation.x = -Math.sin(t * 8) * 0.65;
    b.shinL.rotation.x = Math.max(0, -Math.sin(t * 8)) * 0.9;
    b.shinR.rotation.x = Math.max(0, Math.sin(t * 8)) * 0.9;
    b.spine.rotation.x = 0.24;
  } else if (curMotion === 'spin') {
    rig.root.position.set(0, 0, 0);
    rig.root.rotation.y = t * 6.5;
    b.thighL.rotation.x = -0.2; b.thighR.rotation.x = 0.2;
    b.spine.rotation.x = 0.1;
  } else if (curMotion === 'dash') {
    rig.root.position.set(0, 0.02, Math.sin(t * 2.5) * 0.65);
    rig.root.rotation.y = 0;
    b.thighL.rotation.x = -0.78; b.thighR.rotation.x = 0.52;
    b.spine.rotation.x = 0.55;
  } else {
    const cyc = (t * 0.9) % 1;
    const drop = cyc < 0.4 ? (0.4 - cyc) * 1.4 : 0;
    const crouch = drop === 0 ? Math.sin(((cyc - 0.4) / 0.6) * Math.PI) : 0;
    rig.root.position.set(0, drop, 0);
    rig.root.rotation.y = 0.35;
    b.thighL.rotation.x = b.thighR.rotation.x = -crouch * 0.85;
    b.shinL.rotation.x = b.shinR.rotation.x = crouch * 0.95;
    b.spine.rotation.x = crouch * 0.35;
  }

  const windX = curMotion === 'dash' ? 2.8 : 0.8 * Math.sin(t * 1.7);
  const windZ = curMotion === 'run' ? -3.4 : curMotion === 'dash' ? -6.5 : 0.5 * Math.cos(t * 1.3);
  cloth?.step(dt, windX, 0, windZ, timeScale);
  pipeline.render(dt);
  if (Math.floor(now / 150) !== Math.floor((now - dt * 1000) / 150)) {
    statsEl.textContent = `${pipeline.isWebGPU ? 'WebGPU' : 'WebGL2'} · ${grid.cols}×${grid.rows}/panel · ${(cloth?.lastStepMs ?? 0).toFixed(3)} ms · minClr=${((cloth?.minClearance() ?? 0) * 1000).toFixed(1)} mm`;
  }
  requestAnimationFrame(frame);
}
window.addEventListener('resize', () => pipeline.resize(innerWidth, innerHeight));
const syncBtn = (id: string, attr: string, val: string) => {
  document.getElementById(id)!.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('on', b.getAttribute(attr) === val);
  });
};
(window as unknown as { wornClothDemo?: unknown }).wornClothDemo = {
  setOutfit: (o: 'tunic' | 'hoodie') => { curOutfit = o; syncBtn('outfitBtns', 'data-outfit', o); rebuildGarment(); },
  setStyle: (s: 'realistic' | 'drawn') => { curStyle = s; syncBtn('styleBtns', 'data-style', s); rebuildGarment(); },
  setMotion: (m: typeof curMotion) => { curMotion = m; syncBtn('motionBtns', 'data-motion', m); },
  stats: () => ({ stepMs: cloth?.lastStepMs ?? 0, minClr: cloth?.minClearance() ?? 0, backend: pipeline.isWebGPU ? 'WebGPU' : 'WebGL2' }),
};
requestAnimationFrame(frame);
