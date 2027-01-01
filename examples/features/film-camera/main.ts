/**
 * Job 158 demo: A camera with a hand behind it (`examples/features/film-camera/`).
 *
 * Plays the **EXACT same live car chase** three completely different ways at the press of a button:
 *   1. **Plain** — neutral locked chase camera, flat Rec.709 digital image
 *   2. **Film (35mm)** — moment-driven director cuts (`crane`, `drone`, `shoulder`), rack focus with
 *      lens breathing, eye adaptation through a concrete tunnel, `tungsten_500` stock, 2.39:1 letterbox,
 *      subtle grain & vignette — **directly reusing `kelvinWhiteBalanceGain` & `applyColourSpaceAndWb`
 *      from `src/webgpu/post/cameraOptics.ts`!**
 *   3. **News Helicopter** — orbiting `22°` telephoto chopper with rotor jitter, crisp `7600 K` ENG
 *      look, blinking `REC` live feed, targeting reticle & lower-third news ticker!
 */
import * as THREE from 'three/webgpu';
import {
  clamp, dot, float, Fn, fract, mix, pass, positionWorld, pow, screenUV, sin, smoothstep, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { applyColourSpaceAndWb, kelvinWhiteBalanceGain } from '../../../src/webgpu/post/cameraOptics';
import { measuring, meter } from '../compare/measure';
import {
  FILM_STOCKS,
  adaptExposure,
  pickChaseDirectorShot,
  sampleCameraRig,
  updateRackFocus,
  type CameraRigId,
  type ChasePresentation,
  type FilmStockId,
} from '../../../src/experimental/filmCamera';
import { buildVehicle } from '../../../src/experimental/vehicles';
import { buildHyperTextureLibrary } from '../../../src/webgpu/foliage/hyperTextures';
import { buildHyperSpeciesGeometry, createHyperTreeMaterial } from '../../../src/webgpu/foliage/hyperTrees';
import { watchGraphics } from '../graphicsStopped';

const params = new URLSearchParams(location.search);
let presentation: ChasePresentation =
  params.get('mode') === 'plain' ? 'plain' : params.get('mode') === 'news' ? 'news' : 'film';
let splitCompare = params.get('split') !== '0';
let rigOverride: CameraRigId | 'auto' = 'auto';
let stockId: FilmStockId = presentation === 'plain' ? 'plain' : presentation === 'news' ? 'news_eng' : 'tungsten_500';
const isPhone = params.get('tier') === 'phone';

const renderer = new THREE.WebGPURenderer({ antialias: !isPhone, powerPreference: 'high-performance' });
watchGraphics(renderer);
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isPhone ? 1.5 : 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.NoToneMapping; // Handled directly inside cameraOptics post chain!
document.body.appendChild(renderer.domElement);
await renderer.init();

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xda9b6c);
scene.fog = new THREE.FogExp2(0xd8a178, 0.0068);

const camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.25, 360);

// ── Golden-Hour Sunset Sky Dome & Lighting ──
const skyMat = new THREE.MeshBasicNodeMaterial();
skyMat.side = THREE.BackSide; skyMat.depthWrite = false; skyMat.lights = false;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(skyMat as any).colorNode = Fn(() => {
  const h = positionWorld.y.div(110.0).clamp(0.0, 1.0);
  const hor = vec3(0.98, 0.62, 0.34);
  const zen = vec3(0.16, 0.34, 0.68);
  return vec4(mix(hor, zen, pow(h, float(0.58))), 1.0);
})();
scene.add(new THREE.Mesh(new THREE.SphereGeometry(260, 24, 14), skyMat));

const sun = new THREE.DirectionalLight(0xffbe76, 1.95);
sun.position.set(42, 18, 65);
scene.add(sun);
scene.add(new THREE.HemisphereLight(0x7aa4d9, 0x2a2018, 0.72));

// ── Highway World (`240 m` looping pursuit corridor with shadowed tunnel & city skyline!) ──
function makeRoadTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#252932'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 8000; i++) {
    const v = 32 + ((i * 29) % 24);
    g.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    g.fillRect((i * 73) % 512, (i * 197) % 512, 2, 2);
  }
  g.fillStyle = '#e6eaf0'; g.fillRect(14, 0, 8, 512); g.fillRect(490, 0, 8, 512);
  g.fillStyle = '#e0a22e'; g.fillRect(246, 0, 7, 512); g.fillRect(259, 0, 7, 512);
  g.fillStyle = '#dce2ea';
  for (let y = 0; y < 512; y += 128) {
    g.fillRect(130, y + 14, 7, 64);
    g.fillRect(375, y + 14, 7, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 32); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const road = new THREE.Mesh(
  new THREE.PlaneGeometry(15.2, 420),
  new THREE.MeshPhysicalMaterial({ map: makeRoadTex(), roughness: 0.24, metalness: 0.22, clearcoat: 0.65, clearcoatRoughness: 0.18 }),
);
road.rotation.x = -Math.PI / 2; road.position.set(0, 0, 120); scene.add(road);

// Coastal sunset boulevard verge: dark promenade concrete + lush backlit trees (replaces empty brown desert!)
const vergeMat = new THREE.MeshStandardMaterial({ color: 0x3b3842, roughness: 0.88 });
const desert = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), vergeMat);
desert.rotation.x = -Math.PI / 2; desert.position.set(0, -0.04, 120); scene.add(desert);

const fcHyper = buildHyperTextureLibrary(isPhone ? 128 : 256, isPhone ? 128 : 256);
const fcOakGeo = buildHyperSpeciesGeometry('oak', 0).lod[isPhone ? 2 : 1];
const fcOakMat = createHyperTreeMaterial('oak', fcHyper, { sunDir: sun.position.clone().normalize(), sunColor: 0xffb36b, sssStrength: 0.9, aoFloor: 0.35 });
for (let z = -30; z <= 280; z += 22) {
  for (const side of [-1, 1]) {
    const tr = new THREE.Mesh(fcOakGeo, fcOakMat.material);
    tr.position.set(side * (12.8 + (Math.abs(z * 7) % 3)), 0, z);
    tr.scale.setScalar(0.9 + ((Math.abs(z * 13) % 4) * 0.1));
    tr.rotation.y = (z * 0.43) % 6.28;
    scene.add(tr);
  }
}
// Glowing crosswalk bars + curb reflectors along the pursuit avenue
const cwMat = new THREE.MeshBasicMaterial({ color: 0xe6e8ee });
for (let cz = 20; cz <= 260; cz += 65) {
  for (let cx = -6; cx <= 6; cx += 2) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 3.2), cwMat);
    bar.rotation.x = -Math.PI / 2; bar.position.set(cx, 0.02, cz); scene.add(bar);
  }
}

// Side barriers, overhead lamp gantries, distant city towers & shadowed concrete tunnel!
const concMat = new THREE.MeshStandardMaterial({ color: 0x8b9099, roughness: 0.88 });
const poleMat = new THREE.MeshStandardMaterial({ color: 0x454f5e, roughness: 0.5, metalness: 0.6 });
const bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.2, 1.1) });
for (const side of [-1, 1]) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.95, 420), concMat);
  b.position.set(side * 7.9, 0.475, 120); scene.add(b);
  for (let z = -60; z <= 320; z += 28) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 7.6, 6), poleMat);
    p.position.set(side * 10.4, 3.8, z); scene.add(p);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.14, 0.14), poleMat);
    arm.position.set(side * 8.5, 7.55, z); scene.add(arm);
    const lb = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.14, 0.25), bulbMat);
    lb.position.set(side * 6.8, 7.45, z); scene.add(lb);
  }
}

// Shadowed Concrete Tunnel (`z ∈ [112, 152]`) to visibly trigger Eye Adaptation!
const tunMat = new THREE.MeshStandardMaterial({ color: 0x262a33, roughness: 0.92 });
const tunRoof = new THREE.Mesh(new THREE.BoxGeometry(17.6, 1.4, 42), tunMat);
tunRoof.position.set(0, 6.2, 132); scene.add(tunRoof);
for (const sx of [-8.2, 8.2]) {
  const wall = new THREE.Mesh(new THREE.BoxGeometry(1.2, 6.8, 42), tunMat);
  wall.position.set(sx, 3.4, 132); scene.add(wall);
}
for (let z = 116; z <= 148; z += 8) {
  const tube = new THREE.Mesh(new THREE.BoxGeometry(10.0, 0.12, 0.35), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.65, 0.85) }));
  tube.position.set(0, 5.42, z); scene.add(tube);
}

// Distant sunset skyline towers with lit evening windows framing the chase!
const towerC = document.createElement('canvas'); towerC.width = 128; towerC.height = 256;
const tg = towerC.getContext('2d')!;
tg.fillStyle = '#2d2938'; tg.fillRect(0, 0, 128, 256);
for (let r = 0; r < 14; r++) {
  for (let c = 0; c < 6; c++) {
    const lit = ((r * 17 + c * 31) % 7) < 2;
    tg.fillStyle = lit ? '#ffcf86' : '#1b1d2b';
    tg.fillRect(10 + c * 19, 10 + r * 17, 11, 10);
  }
}
const towerTex = new THREE.CanvasTexture(towerC);
towerTex.wrapS = THREE.RepeatWrapping; towerTex.wrapT = THREE.RepeatWrapping;
towerTex.colorSpace = THREE.SRGBColorSpace;
const towerMat = new THREE.MeshStandardMaterial({ map: towerTex, emissiveMap: towerTex, emissive: new THREE.Color(0.55, 0.42, 0.28), roughness: 0.72, metalness: 0.25 });
for (let i = 0; i < 20; i++) {
  const side = i % 2 === 0 ? -1 : 1;
  const h = 14 + ((i * 19) % 34);
  const w = 8 + ((i * 7) % 10);
  const t = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), towerMat);
  t.position.set(side * (24 + ((i * 13) % 34)), h * 0.5, 40 + i * 14);
  scene.add(t);
}

// ── 4 Real Job 151 Curved Spline Vehicles (`coupe`, `police`, `sedan`, `suv`) ──
function makeCar(kind: 'coupe' | 'police' | 'sedan' | 'suv', hex: number, hasStrobe = false) {
  const gen = buildVehicle(kind, { paintHex: hex, seed: 158 + kind.length * 11 }, { look: 'realistic', lod: isPhone ? 'far' : 'near' });
  const grp = new THREE.Group();
  const mk = (a: { positions: Float32Array; normals: Float32Array; colors: Float32Array; indices: Uint32Array }) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(a.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(a.normals, 3));
    g.setAttribute('color', new THREE.BufferAttribute(a.colors, 3));
    g.setIndex(new THREE.BufferAttribute(a.indices, 1));
    return g;
  };
  grp.add(new THREE.Mesh(mk(gen.body), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.58 })));
  if (gen.glass.triangleCount > 0) {
    grp.add(new THREE.Mesh(mk(gen.glass), new THREE.MeshPhysicalMaterial({ color: 0x0b1624, roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.72, depthWrite: false, side: THREE.DoubleSide })));
  }
  const headM = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.2, 1.7) });
  const tailM = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.14, 0.08) });
  const bg = new THREE.BoxGeometry(0.16, 0.06, 0.04);
  for (const h of gen.lamps.headLamps) { const m = new THREE.Mesh(bg, headM); m.position.set(h[0] * 0.94, h[1], h[2] - 0.06); grp.add(m); }
  for (const t of gen.lamps.tailLamps) { const m = new THREE.Mesh(bg, tailM); m.position.set(t[0] * 0.94, t[1], t[2] + 0.06); grp.add(m); }
  let strobe: { r: THREE.Mesh; b: THREE.Mesh } | undefined;
  if (hasStrobe && gen.lamps.emergency.length >= 2) {
    const sg = new THREE.BoxGeometry(0.38, 0.11, 0.16);
    const r = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: new THREE.Color(5.5, 0.2, 0.15) }));
    const b = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.72, 5.5) }));
    r.position.set(gen.lamps.emergency[0][0], gen.lamps.emergency[0][1] + 0.03, gen.lamps.emergency[0][2]);
    b.position.set(gen.lamps.emergency[1][0], gen.lamps.emergency[1][1] + 0.03, gen.lamps.emergency[1][2]);
    grp.add(r, b); strobe = { r, b };
  }
  scene.add(grp);
  return { grp, strobe };
}

const coupe = makeCar('coupe', 0x9e1518);
const police = makeCar('police', 0x161f30, true);
const civSedan = makeCar('sedan', 0x9aa6b5);
const civSuv = makeCar('suv', 0x354a3e);

// ── WebGPU Post-Processing Pipeline REUSING `src/webgpu/post/cameraOptics.ts`! ──
const uToneSpace = uniform(2);
const uWbGain = uniform(new THREE.Vector3(1, 1, 1));
const uExposure = uniform(1.0);
const uContrast = uniform(1.18);
const uSat = uniform(1.12);
const uShTint = uniform(new THREE.Vector3(-0.025, 0.012, 0.042));
const uHiTint = uniform(new THREE.Vector3(0.055, 0.022, -0.028));
const uGrain = uniform(0.042);
const uVig = uniform(0.42);
const uLetterbox = uniform(0.115);
const uSplit = uniform(splitCompare ? 0.45 : 0.0);
const uTime = uniform(0);

const scenePass = pass(scene, camera);
const postNode = Fn(() => {
  const sUv = screenUV.toVar();
  const raw = scenePass.getTextureNode('output').sample(sUv).rgb.toVar();
  const base = raw.mul(uExposure).toVar();
  // REUSE `applyColourSpaceAndWb` directly from `src/webgpu/post/cameraOptics.ts`!
  const wbCol = applyColourSpaceAndWb(base, uToneSpace, uWbGain).toVar();
  // Tone-curve ACES-lite shoulder (rich readable midtones, zero crushed black shadows!) + contrast + saturation + film split tint
  const mapped = clamp(wbCol.div(wbCol.add(0.62)), vec3(0.0), vec3(1.0)).pow(float(1.0 / 1.92)).toVar();
  const contrasted = clamp(mapped.sub(0.5).mul(uContrast.mul(0.88).add(0.12)).add(0.5), vec3(0.0), vec3(1.0)).toVar();
  const luma = dot(contrasted, vec3(0.299, 0.587, 0.114));
  const satCol = clamp(mix(vec3(luma), contrasted, uSat), vec3(0.0), vec3(1.0)).toVar();
  const tinted = satCol
    .add(uShTint.mul(float(1.0).sub(smoothstep(0.0, 0.55, luma))))
    .add(uHiTint.mul(smoothstep(0.45, 1.0, luma)));

  // Animated 35 mm / ENG grain + optical vignette
  const gNoise = fract(sin(dot(sUv.add(fract(uTime.mul(13.7))), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
  const dCenter = sUv.sub(0.5).length();
  const vigMul = clamp(float(1.0).sub(smoothstep(0.35, 0.85, dCenter).mul(uVig)), float(0.2), float(1.0));
  const finalCol = clamp(tinted.add(gNoise.mul(uGrain)).mul(vigMul), vec3(0.0), vec3(1.0));

  // Cinema `2.39:1` letterbox bars (only on the film side!)
  const inBar = sUv.y.lessThan(uLetterbox).or(sUv.y.greaterThan(float(1.0).sub(uLetterbox)));
  const filmOut = inBar.select(vec3(0.0, 0.0, 0.0), finalCol);
  const plainOut = clamp(raw.div(raw.add(1.0)).pow(float(1.0 / 2.0)), vec3(0.0), vec3(1.0));
  const isLeft = sUv.x.lessThan(uSplit);
  const onLine = uSplit.greaterThan(0.01).and(sUv.x.sub(uSplit).abs().lessThan(0.002));
  return vec4(onLine.select(vec3(1.0, 1.0, 1.0), isLeft.select(plainOut, filmOut)), 1.0);
})();

const post = new THREE.PostProcessing(renderer);
post.outputNode = postNode;

// ── State & UI Controls ──
const newsHud = document.getElementById('newsHud') as HTMLDivElement;
const newsTel = document.getElementById('newsTel') as HTMLDivElement;
const filmTag = document.getElementById('filmTag') as HTMLDivElement;
const statsEl = document.getElementById('stats') as HTMLDivElement;
const fcSplitLblL = document.createElement('div');
fcSplitLblL.textContent = 'Plain digital';
fcSplitLblL.style.cssText = 'position:fixed;bottom:14px;right:calc(55% + 10px);padding:3px 8px;border-radius:4px;background:rgba(10,14,22,0.78);color:#e2e8f0;font:600 12px/1.2 system-ui,sans-serif;pointer-events:none;z-index:10;';
const fcSplitLblR = document.createElement('div');
fcSplitLblR.textContent = '35 mm film, tungsten 500';
fcSplitLblR.style.cssText = 'position:fixed;bottom:14px;left:calc(45% + 10px);padding:3px 8px;border-radius:4px;background:rgba(10,14,22,0.78);color:#fde68a;font:600 12px/1.2 system-ui,sans-serif;pointer-events:none;z-index:10;';
document.body.append(fcSplitLblL, fcSplitLblR);

function applyStock(id: FilmStockId): void {
  stockId = id;
  const s = FILM_STOCKS[id];
  uToneSpace.value = s.toneSpaceIndex;
  kelvinWhiteBalanceGain(s.kelvin, uWbGain.value);
  uContrast.value = s.contrast;
  uSat.value = s.saturation;
  uShTint.value.set(...s.shadowTint);
  uHiTint.value.set(...s.highlightTint);
  uGrain.value = s.grain;
  uVig.value = s.vignette;
  uLetterbox.value = s.letterbox;
  document.querySelectorAll('[data-stock]').forEach((el) => el.classList.toggle('on', (el as HTMLElement).dataset.stock === id));
}

function applyPresentation(p: ChasePresentation): void {
  presentation = p;
  if (p === 'plain') {
    rigOverride = 'locked';
    applyStock('plain');
  } else if (p === 'news') {
    rigOverride = 'helicopter';
    applyStock('news_eng');
  } else {
    rigOverride = 'auto';
    applyStock('tungsten_500');
  }
  newsHud.style.display = p === 'news' ? 'block' : 'none';
  filmTag.style.display = p === 'film' ? 'block' : 'none';
  uSplit.value = p === 'film' && splitCompare ? 0.45 : 0.0;
  fcSplitLblL.style.display = p === 'film' && splitCompare ? 'block' : 'none';
  fcSplitLblR.style.display = p === 'film' && splitCompare ? 'block' : 'none';
  document.querySelectorAll('[data-pres]').forEach((el) => {
    const k = (el as HTMLElement).dataset.pres;
    el.className = k === p ? (p === 'news' ? 'news' : 'on') : '';
  });
  document.querySelectorAll('[data-rig]').forEach((el) => el.classList.toggle('on', (el as HTMLElement).dataset.rig === rigOverride));
}

document.querySelectorAll('[data-pres]').forEach((el) => {
  (el as HTMLButtonElement).onclick = () => applyPresentation((el as HTMLElement).dataset.pres as ChasePresentation);
});
document.querySelectorAll('[data-rig]').forEach((el) => {
  (el as HTMLButtonElement).onclick = () => {
    rigOverride = (el as HTMLElement).dataset.rig as CameraRigId | 'auto';
    document.querySelectorAll('[data-rig]').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.rig === rigOverride));
  };
});
document.querySelectorAll('[data-stock]').forEach((el) => {
  (el as HTMLButtonElement).onclick = () => applyStock((el as HTMLElement).dataset.stock as FilmStockId);
});

applyPresentation(presentation);

// ── Shared Live Chase Timeline ──
let simT = 0;
let expGain = 1.0;
let focusDist = 10.0;
let frames = 0;
let lastNow = performance.now();

function tick(nowArg?: number): void {
  const now = measuring && nowArg !== undefined ? nowArg : performance.now();
  const dt = measuring ? 1 / 60 : Math.min(0.05, (now - lastNow) * 0.001);
  lastNow = now;
  simT += dt;
  uTime.value = simT;

  // Same continuous pursuit positions shared cleanly across Plain / Film / News!
  const leadZ = 18 + ((simT * 24.0) % 210);
  const coupeX = Math.sin(simT * 1.15) * 3.1;
  const coupeYaw = Math.cos(simT * 1.15) * 0.14;
  coupe.grp.position.set(coupeX, 0, leadZ);
  coupe.grp.rotation.y = coupeYaw;

  const polZ = leadZ - 9.2;
  const polX = coupeX * 0.72;
  police.grp.position.set(polX, 0, polZ);
  police.grp.rotation.y = coupeYaw * 0.75;
  if (police.strobe) {
    const fl = Math.floor(simT * 9.0) % 2 === 0;
    police.strobe.r.visible = fl;
    police.strobe.b.visible = !fl;
  }

  civSedan.grp.position.set(-4.2, 0, (leadZ + 18) % 220);
  civSuv.grp.position.set(4.1, 0, (leadZ + 44) % 220);

  const inTunnel = leadZ > 110 && leadZ < 154;
  const nearOvertake = Math.abs(civSedan.grp.position.z - leadZ) < 12 || Math.abs(civSuv.grp.position.z - leadZ) < 12;

  // Eye adaptation smoothly opens inside tunnel shadow and clamps exiting into golden sunset!
  const sceneLuma = inTunnel ? 0.34 : 1.18;
  expGain = presentation === 'plain' ? 1.0 : adaptExposure(expGain, sceneLuma, dt);
  uExposure.value = expGain;

  const cut = pickChaseDirectorShot(simT, nearOvertake, inTunnel);
  const activeRig: CameraRigId = rigOverride === 'auto' ? cut.rig : rigOverride;
  const focusTarget = rigOverride === 'auto' ? cut.focusTarget : 'coupe';

  const rawPose = sampleCameraRig(activeRig, simT, [coupeX, 0, leadZ], [polX, 0, polZ], focusTarget, 0);
  const rf = updateRackFocus(focusDist, rawPose.focusDist, dt);
  focusDist = rf.dist;
  const pose = sampleCameraRig(activeRig, simT, [coupeX, 0, leadZ], [polX, 0, polZ], focusTarget, presentation === 'film' ? rf.breathFovDeltaDeg : 0);

  camera.position.set(...pose.position);
  // Retain the chase rig and lens breathing, but allow both cars across a phone.
  const lens = Math.tan(THREE.MathUtils.degToRad(pose.fovDeg / 2));
  camera.fov = measuring || camera.aspect >= 0.74 ? pose.fovDeg
    : THREE.MathUtils.radToDeg(2 * Math.atan(lens * 0.74 / camera.aspect));
  camera.updateProjectionMatrix();
  camera.lookAt(...pose.target);
  camera.rotateZ(pose.rollRad);

  post.render();
  frames++;

  if (frames % 6 === 0 || frames < 5) {
    filmTag.textContent = `${cut.label} · ${FILM_STOCKS[stockId].label.toUpperCase()} · FOCUS ${focusDist.toFixed(1)}m · EV ${expGain.toFixed(2)}`;
    newsTel.textContent = `ALT ${Math.round(620 + Math.sin(simT) * 24)} FT · 108 MPH · HDG 00${Math.floor((simT * 3) % 9)}`;
    statsEl.textContent =
      `mode   : ${presentation.toUpperCase()} · rig ${activeRig}\n` +
      `stock  : ${FILM_STOCKS[stockId].label} (${FILM_STOCKS[stockId].kelvin}K)\n` +
      `optics : focus ${focusDist.toFixed(1)}m (${pose.focusLabel}) · EV ${expGain.toFixed(2)}`;
  }
  (window as unknown as Record<string, unknown>).__fcFrames = frames;
  if (!measuring) requestAnimationFrame(tick);
}

window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
});

const win = window as unknown as Record<string, unknown>;
win.__fcSet = (opts: Partial<{ pres: ChasePresentation; rig: CameraRigId | 'auto'; stock: FilmStockId; simT: number; split: boolean }>) => {
  if (opts.simT !== undefined) simT = opts.simT;
  if (opts.split !== undefined) { splitCompare = opts.split; applyPresentation(presentation); }
  if (opts.pres) applyPresentation(opts.pres);
  if (opts.rig) { rigOverride = opts.rig; document.querySelectorAll('[data-rig]').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.rig === rigOverride)); }
  if (opts.stock) applyStock(opts.stock);
};
win.__fcReady = true;
if (measuring) meter({ renderer })!(tick);
else requestAnimationFrame(tick);
