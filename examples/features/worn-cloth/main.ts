/**
 * Standalone Worn Cloth feature demo (`examples/features/worn-cloth/main.ts`, Job 216).
 * Smooth stylized `HumanoidRig` wearing:
 *   - closed 360° pleated wrap-around dress skirt (`addSkirt`)
 *   - full side-seam-to-side-seam hip-wrapping tunic (`addPanel`)
 *   - hoodie panel
 *   - 9-link weighted braid with pink ribbon bow + 2 hat ribbons (`addStrand`)
 *   - 5 loose hair guide strands mode
 * Live toggle between Realistic woven PBR fabric and Drawn two-tone cloth,
 * Hitstop (0×), Noticing (0.5×), and Teleport safety.
 */
import * as THREE from 'three/webgpu';
import {
  WornClothRig,
  createFabricMaterial,
  createHumanoidClothColliders,
  recommendPanelGrid,
  recommendSkirtGrid,
} from '../../../src/experimental/cloth';
import { buildHumanoidRig, humanoidDims } from '../../../src/kits/characters';
import { GamePipeline } from '../../../src/webgpu/game/gamePipeline';

const params = new URLSearchParams(location.search);
const forceWebGL = params.has('webgl');
const isPhone = innerHeight < 500 || matchMedia('(pointer: coarse)').matches;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x181518);
const camera = new THREE.PerspectiveCamera(38, Math.max(0.2, innerWidth / Math.max(1, innerHeight)), 0.1, 80);
camera.position.set(0.35, 1.18, 2.75);
camera.lookAt(0, 0.72, 0);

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

const hemi = new THREE.HemisphereLight(0xf6ede0, 0x2f282a, 1.48);
const key = new THREE.DirectionalLight(0xffe9c8, 1.75);
key.position.set(3, 5, 4);
const rim = new THREE.DirectionalLight(0x9bc7ff, 0.95);
rim.position.set(-4, 3, -3);
const floor = new THREE.Mesh(
  new THREE.CircleGeometry(4.5, 48),
  new THREE.MeshStandardNodeMaterial({ color: 0x242024, roughness: 0.9 }),
);
floor.rotation.x = -Math.PI / 2;
scene.add(hemi, key, rim, floor);

// Rounded child-proportion stylized figure (capsules & smooth spheres, no boxes).
const scale = 0.805;
const rig = buildHumanoidRig(humanoidDims({ height: scale, shoulders: 0.72, limbs: 0.76, hips: 1.16 }));
const mannequin = new THREE.Group();
mannequin.add(rig.root);

const skinMat = new THREE.MeshStandardNodeMaterial({ color: 0xe3bfa4, roughness: 0.65 });
const tightsMat = createFabricMaterial({ color: 0x3b2c31, weave: 'jersey', style: 'realistic' });
const hairMat = new THREE.MeshStandardNodeMaterial({ color: 0x3a2520, roughness: 0.68 });
const ribbonMat = createFabricMaterial({ color: 0xe96694, accentColor: 0xb13362, style: 'drawn', rimColor: 0xffd0e0, rimStrength: 0.35 });
const hatMat = new THREE.MeshStandardNodeMaterial({ color: 0xd6b072, roughness: 0.88, side: THREE.DoubleSide });

function attachLimb(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, y: number, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(0, y, z);
  parent.add(m);
  return m;
}
const torsoMeshes: THREE.Mesh[] = [];
attachLimb(rig.bones.neck, new THREE.CapsuleGeometry(0.036, 0.04, 6, 12), skinMat, 0.035);
const headMesh = attachLimb(rig.bones.head, new THREE.SphereGeometry(0.112, 24, 18), skinMat, 0.095);
headMesh.scale.set(1.0, 1.04, 0.98);
// Hair cap on skull so braid & loose hair strands emerge naturally.
const cap = attachLimb(rig.bones.head, new THREE.SphereGeometry(0.117, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat, 0.1);
cap.rotation.x = -0.35;
// Simple conical brim hat for the two floating ribbons.
const hat = attachLimb(rig.bones.head, new THREE.ConeGeometry(0.19, 0.08, 24, 1, true), hatMat, 0.195, -0.01);
hat.rotation.x = -0.14;

const pelvis = attachLimb(rig.bones.hips, new THREE.CapsuleGeometry(0.082, 0.08, 8, 16), tightsMat, 0.02);
pelvis.rotation.z = Math.PI / 2;
torsoMeshes.push(attachLimb(rig.bones.spine, new THREE.CapsuleGeometry(0.088, 0.09, 8, 16), skinMat, 0.085));
torsoMeshes.push(attachLimb(rig.bones.chest, new THREE.CapsuleGeometry(0.098, 0.10, 8, 16), skinMat, 0.095));

for (const side of ['L', 'R'] as const) {
  torsoMeshes.push(attachLimb(rig.bones[`upperArm${side}`], new THREE.SphereGeometry(0.036, 10, 8), skinMat, 0));
  attachLimb(rig.bones[`thigh${side}`], new THREE.CapsuleGeometry(0.056, 0.21, 6, 12), tightsMat, -0.15);
  attachLimb(rig.bones[`shin${side}`], new THREE.SphereGeometry(0.044, 10, 8), tightsMat, 0);
  attachLimb(rig.bones[`shin${side}`], new THREE.CapsuleGeometry(0.044, 0.22, 6, 12), tightsMat, -0.15);
  const foot = attachLimb(rig.bones[`foot${side}`], new THREE.SphereGeometry(0.048, 12, 10), hairMat, -0.015, 0.032);
  foot.scale.set(0.88, 0.56, 1.48);
  torsoMeshes.push(attachLimb(rig.bones[`upperArm${side}`], new THREE.CapsuleGeometry(0.036, 0.15, 6, 12), skinMat, -0.10));
  torsoMeshes.push(attachLimb(rig.bones[`lowerArm${side}`], new THREE.SphereGeometry(0.030, 10, 8), skinMat, 0));
  torsoMeshes.push(attachLimb(rig.bones[`lowerArm${side}`], new THREE.CapsuleGeometry(0.030, 0.14, 6, 12), skinMat, -0.09));
}
scene.add(mannequin);

const panelGrid = recommendPanelGrid(isPhone ? 'phone' : 'high');
const skirtGrid = recommendSkirtGrid(isPhone ? 'phone' : 'high');
const colliders = createHumanoidClothColliders(rig.bones as unknown as Record<string, THREE.Object3D>, scale);
let cloth: WornClothRig | null = null;
const clothGroup = new THREE.Group();
scene.add(clothGroup);

let curOutfit: 'dress' | 'tunic' | 'hoodie' = 'dress';
let curHair: 'braid' | 'loose' = 'braid';
let curStyle: 'realistic' | 'drawn' = 'realistic';
let curMotion: 'idle' | 'run' | 'spin' | 'dash' | 'land' = 'run';
let timeScale = 1.0;

function rebuildGarment() {
  if (cloth) {
    cloth.dispose();
    while (clothGroup.children.length) clothGroup.remove(clothGroup.children[0]);
  }
  cloth = new WornClothRig(rig.root, colliders, { skinClearance: 0.008 });
  const mat = createFabricMaterial({
    color: curOutfit === 'dress' ? 0xb93242 : curOutfit === 'tunic' ? 0xd45b8d : 0x3b7ec2,
    accentColor: curOutfit === 'dress' ? 0x731926 : curOutfit === 'tunic' ? 0x9b3360 : 0x1e4066,
    style: curStyle,
    weave: curOutfit === 'hoodie' ? 'knit' : 'twill',
    rimColor: curOutfit === 'hoodie' ? 0xa6d2ff : 0xffcae0,
    rimStrength: 0.42,
    closedWrap: curOutfit === 'dress',
  });
  for (const m of torsoMeshes) m.material = mat;

  if (curOutfit === 'dress') {
    const skirtMesh = cloth.addSkirt(
      {
        id: 'dress-wrap',
        pinBone: rig.bones.hips,
        segments: skirtGrid.segments,
        rows: skirtGrid.rows,
        radiusXTop: 0.112,
        radiusZTop: 0.094,
        radiusXBottom: 0.245,
        radiusZBottom: 0.195,
        length: 0.36,
        offset: [0, 0.085, 0],
        pleats: 10,
        pleatDepth: 0.014,
        stiffness: 0.56,
        damping: 0.10,
      },
      mat,
    );
    if (skirtMesh) clothGroup.add(skirtMesh);
  } else {
    const isTunic = curOutfit === 'tunic';
    const front = cloth.addPanel(
      {
        id: `${curOutfit}-front`,
        pinBone: rig.bones.hips,
        cols: panelGrid.cols,
        rows: panelGrid.rows,
        widthTop: isTunic ? 0.40 : 0.34,
        widthBottom: isTunic ? 0.58 : 0.42,
        length: isTunic ? 0.36 : 0.20,
        offset: [0, isTunic ? 0.095 : 0.11, isTunic ? 0.086 : 0.084],
        outBias: isTunic ? 0.058 : 0.025,
        stiffness: isTunic ? 0.45 : 0.32,
        damping: 0.08,
      },
      mat,
    );
    const back = cloth.addPanel(
      {
        id: `${curOutfit}-back`,
        pinBone: isTunic ? rig.bones.hips : rig.bones.chest,
        cols: panelGrid.cols,
        rows: panelGrid.rows,
        widthTop: isTunic ? 0.40 : 0.32,
        widthBottom: isTunic ? 0.58 : 0.30,
        length: isTunic ? 0.37 : 0.23,
        offset: [0, isTunic ? 0.095 : 0.16, isTunic ? -0.086 : -0.092],
        outBias: isTunic ? -0.05 : -0.032,
        stiffness: isTunic ? 0.45 : 0.32,
        damping: 0.09,
      },
      mat,
    );
    if (front) clothGroup.add(front);
    if (back) clothGroup.add(back);
  }

  // Hat ribbons attached to back brim of hat
  for (const s of [-1, 1]) {
    const r = cloth.addStrand(
      {
        id: `hatRibbon${s > 0 ? 'R' : 'L'}`,
        pinBone: rig.bones.head,
        links: 5,
        length: 0.25,
        offset: [s * 0.068, 0.175, -0.105],
        outBiasDir: [s * 0.24, -0.9, -0.36],
        radiusTop: 0.011,
        radiusBottom: 0.010,
        crossSection: 'ribbon',
        stiffness: 0.72,
        damping: 0.085,
      },
      ribbonMat,
    );
    if (r.mesh) clothGroup.add(r.mesh);
  }

  if (curHair === 'braid') {
    const braid = cloth.addStrand(
      {
        id: 'braid',
        pinBone: rig.bones.head,
        links: 9,
        length: 0.39,
        offset: [0, 0.068, -0.115],
        outBiasDir: [0, -0.94, -0.34],
        tipWeight: 2.3,
        radiusTop: 0.025,
        radiusBottom: 0.012,
        twist: 0.0045,
        stiffness: 0.88,
        damping: 0.068,
        ribbonMaterial: ribbonMat,
        ribbonLength: 0.072,
        ribbonWidth: 0.022,
      },
      hairMat,
    );
    if (braid.mesh) clothGroup.add(braid.mesh);
    if (braid.ribbonMesh) clothGroup.add(braid.ribbonMesh);
  } else {
    for (let i = 0; i < 5; i++) {
      const a = ((i - 2) / 2) * 0.88;
      const g = cloth.addStrand(
        {
          id: `hairGuide${i}`,
          pinBone: rig.bones.head,
          links: 6,
          length: 0.32,
          offset: [Math.sin(a) * 0.102, 0.085, -Math.cos(a) * 0.105],
          outBiasDir: [Math.sin(a) * 0.25, -0.91, -Math.cos(a) * 0.34],
          radiusTop: 0.020,
          radiusBottom: 0.009,
          stiffness: 0.82,
          damping: 0.075,
        },
        hairMat,
      );
      if (g.mesh) clothGroup.add(g.mesh);
    }
  }
  cloth.reset();
}
rebuildGarment();
await pipeline.prewarm({ includeHidden: true, frames: 1 });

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
bindGroup('hairBtns', 'data-hair', (v) => { curHair = v as typeof curHair; rebuildGarment(); });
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
  camera.position.set(mannequin.position.x + 0.35, 1.18, 2.75);
  camera.lookAt(mannequin.position.x, 0.72, 0);
  floor.position.x = mannequin.position.x;
};

let t = 0;
let last = performance.now();
let smoothMs = 0;
const statsEl = document.getElementById('stats')!;
function frame(now: number) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  t += dt * timeScale;
  const b = rig.bones;
  if (curMotion === 'idle') {
    rig.root.position.set(0, 0, 0);
    rig.root.rotation.y = Math.sin(t * 0.4) * 0.18;
    b.thighL.rotation.x = b.thighR.rotation.x = 0;
    b.shinL.rotation.x = b.shinR.rotation.x = 0;
    b.spine.rotation.x = 0.03 * Math.sin(t * 2);
  } else if (curMotion === 'run') {
    rig.root.position.set(0, Math.abs(Math.sin(t * 8)) * 0.04, 0);
    rig.root.rotation.y = 0.12 + Math.sin(t * 0.7) * 0.28;
    b.thighL.rotation.x = Math.sin(t * 8) * 0.62;
    b.thighR.rotation.x = -Math.sin(t * 8) * 0.62;
    b.shinL.rotation.x = Math.max(0, -Math.sin(t * 8)) * 0.88;
    b.shinR.rotation.x = Math.max(0, Math.sin(t * 8)) * 0.88;
    b.spine.rotation.x = 0.22;
  } else if (curMotion === 'spin') {
    rig.root.position.set(0, 0, 0);
    rig.root.rotation.y = t * 6.5;
    b.thighL.rotation.x = -0.18; b.thighR.rotation.x = 0.18;
    b.spine.rotation.x = 0.08;
  } else if (curMotion === 'dash') {
    rig.root.position.set(0, 0.02, Math.sin(t * 2.5) * 0.55);
    rig.root.rotation.y = 0.25;
    b.thighL.rotation.x = -0.76; b.thighR.rotation.x = 0.5;
    b.spine.rotation.x = 0.52;
  } else {
    const cyc = (t * 0.9) % 1;
    const drop = cyc < 0.4 ? (0.4 - cyc) * 1.2 : 0;
    const crouch = drop === 0 ? Math.sin(((cyc - 0.4) / 0.6) * Math.PI) : 0;
    rig.root.position.set(0, drop, 0);
    rig.root.rotation.y = 0.35;
    b.thighL.rotation.x = b.thighR.rotation.x = -crouch * 0.82;
    b.shinL.rotation.x = b.shinR.rotation.x = crouch * 0.92;
    b.spine.rotation.x = crouch * 0.32;
  }

  const windX = curMotion === 'dash' ? 2.8 : 0.9 * Math.sin(t * 1.7);
  const windZ = curMotion === 'run' ? -3.2 : curMotion === 'dash' ? -6.2 : 0.6 * Math.cos(t * 1.3);
  cloth?.step(dt, windX, 0, windZ, timeScale);
  const curMs = cloth?.lastStepMs ?? 0;
  smoothMs = smoothMs === 0 ? curMs : smoothMs * 0.88 + curMs * 0.12;
  pipeline.render(dt);
  if (Math.floor(now / 150) !== Math.floor((now - dt * 1000) / 150)) {
    const desc = curOutfit === 'dress' ? `skirt ${skirtGrid.segments}×${skirtGrid.rows}` : `${panelGrid.cols}×${panelGrid.rows}/panel`;
    const clr = (cloth?.minClearance() ?? 0) * 1000;
    statsEl.textContent = `${pipeline.isWebGPU ? 'WebGPU' : 'WebGL2'} · ${desc} + ${curHair} · ${smoothMs.toFixed(3)} ms · minClr=${(Math.abs(clr) < 0.05 ? 0 : clr).toFixed(1)} mm`;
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
  setOutfit: (o: typeof curOutfit) => { curOutfit = o; syncBtn('outfitBtns', 'data-outfit', o); rebuildGarment(); },
  setHair: (h: typeof curHair) => { curHair = h; syncBtn('hairBtns', 'data-hair', h); rebuildGarment(); },
  setStyle: (s: typeof curStyle) => { curStyle = s; syncBtn('styleBtns', 'data-style', s); rebuildGarment(); },
  setMotion: (m: typeof curMotion) => { curMotion = m; syncBtn('motionBtns', 'data-motion', m); },
  setYaw: (yaw: number) => {
    const r = 2.65;
    camera.position.set(mannequin.position.x + Math.sin(yaw) * r, 1.08, Math.cos(yaw) * r);
    camera.lookAt(mannequin.position.x, 0.72, 0);
  },
  stats: () => ({ stepMs: smoothMs, minClr: cloth?.minClearance() ?? 0, backend: pipeline.isWebGPU ? 'WebGPU' : 'WebGL2' }),
};
requestAnimationFrame(frame);
