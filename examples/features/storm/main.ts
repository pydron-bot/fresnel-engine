/**
 * Feature page: A Living Storm (Job 148).
 * One deterministic seeded `WindField` queried identically by:
 *   1. Cloth Flag (`18×10` dynamic vertex wave)
 *   2. Branching Prairie Oak Tree (trunk + canopy bend)
 *   3. Meadow Grass Field (`1,100` instanced blades rippling with coherent gusts & swirl)
 *   4. Loose Wooden Crate (slides & tumbles when wind overcomes friction, lofts in vortex!)
 * Plus tornado funnel, churning dust skirt, slanting rain sheets, lofted debris & 3D agreement arrows.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { WindField, type WindSample } from '../../../src/experimental/storm';

const params = new URLSearchParams(location.search);
let intensity = params.has('intensity') ? Number(params.get('intensity')) : 0.95;
let seed = params.has('seed') ? Number(params.get('seed')) : 44;
let showArrows = true;
let phoneMode = params.get('phone') === '1';

const field = new WindField({ seed, intensity, baseAngleRad: 0.25, tornadoEnabled: true });

const backendEl = document.getElementById('backend')!;
const statsEl = document.getElementById('stats')!;
const intSlider = document.getElementById('intSlider') as HTMLInputElement;
const intVal = document.getElementById('intVal')!;
const seedInp = document.getElementById('seedInp') as HTMLInputElement;
intSlider.value = String(intensity);
seedInp.value = String(seed);

const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: params.get('backend') === 'webgl' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(phoneMode ? 390 : window.innerWidth, phoneMode ? 844 : window.innerHeight, !phoneMode);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
await renderer.init();
document.body.appendChild(renderer.domElement);
const isWebGPU = !(renderer.backend as { isWebGLBackend?: boolean })?.isWebGLBackend;
backendEl.textContent = isWebGPU ? 'WebGPU' : 'WebGL2';

const scene = new THREE.Scene();
const skyCol = new THREE.Color();
const fog = new THREE.FogExp2(0x3a4d5c, 0.015);
scene.fog = fog;
const camera = new THREE.PerspectiveCamera(46, (phoneMode ? 390 : window.innerWidth) / (phoneMode ? 844 : window.innerHeight), 0.1, 260);
camera.position.set(16, 7.2, 22);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.target.set(0, 4.2, -3);
controls.maxPolarAngle = Math.PI * 0.49;
controls.update();

const hemi = new THREE.HemisphereLight(0xc8dcf0, 0x3b4a30, 1.15);
const sun = new THREE.DirectionalLight(0xfff1cf, 1.9);
sun.position.set(22, 28, 16);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
scene.add(hemi, sun);

// Gentle rolling prairie ground
const groundGeo = new THREE.PlaneGeometry(160, 160, 32, 32);
groundGeo.rotateX(-Math.PI / 2);
const gPos = groundGeo.attributes.position as THREE.BufferAttribute;
const gHeight = (x: number, z: number) => Math.sin(x * 0.05) * Math.cos(z * 0.05) * 0.55;
for (let i = 0; i < gPos.count; i++) gPos.setY(i, gHeight(gPos.getX(i), gPos.getZ(i)));
groundGeo.computeVertexNormals();
const ground = new THREE.Mesh(groundGeo, new THREE.MeshStandardMaterial({ color: 0x4b5c34, roughness: 0.94 }));
ground.receiveShadow = true;
scene.add(ground);

// ---- 1. CLOTH FLAG (`18×10` subdivided pennant pinned to steel mast) ----
const FLAG_X = -7.5, FLAG_Z = 2.0;
const flagBaseY = gHeight(FLAG_X, FLAG_Z);
const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 6.2, 8), new THREE.MeshStandardMaterial({ color: 0x8b95a5, metalness: 0.75, roughness: 0.35 }));
pole.position.set(FLAG_X, flagBaseY + 3.1, FLAG_Z);
pole.castShadow = true;
scene.add(pole);
const FW = 18, FH = 8;
const flagGeo = new THREE.PlaneGeometry(2.6, 1.35, FW, FH);
flagGeo.translate(1.3, 0, 0);
const flagColors = new Float32Array(flagGeo.attributes.position.count * 3);
for (let i = 0; i < flagGeo.attributes.position.count; i++) {
  const y = flagGeo.attributes.position.getY(i);
  const c = Math.abs(y) < 0.20 ? [0.96, 0.78, 0.22] : [0.76, 0.14, 0.16];
  flagColors[i * 3] = c[0]; flagColors[i * 3 + 1] = c[1]; flagColors[i * 3 + 2] = c[2];
}
flagGeo.setAttribute('color', new THREE.BufferAttribute(flagColors, 3));
const flagMesh = new THREE.Mesh(flagGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, side: THREE.DoubleSide }));
flagMesh.position.set(FLAG_X, flagBaseY + 5.45, FLAG_Z);
flagMesh.castShadow = true;
scene.add(flagMesh);

// ---- 2. BRANCHING PRAIRIE OAK TREE ----
const TREE_X = 8.2, TREE_Z = 1.5;
const treeBaseY = gHeight(TREE_X, TREE_Z);
const treeRoot = new THREE.Group();
treeRoot.position.set(TREE_X, treeBaseY, TREE_Z);
const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3828, roughness: 0.92 });
const leafMat = new THREE.MeshStandardMaterial({ color: 0x3b6028, roughness: 0.85 });
const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.42, 4.4, 9), trunkMat);
trunk.position.y = 2.2; trunk.castShadow = true; treeRoot.add(trunk);
const canopyGroup = new THREE.Group();
canopyGroup.position.y = 4.0;
const bOffsets: [number, number, number, number][] = [
  [0, 1.4, 0, 2.2], [-1.3, 0.6, 0.9, 1.55], [1.4, 0.8, -0.7, 1.65],
  [0.6, 1.1, 1.3, 1.45], [-0.8, 0.9, -1.2, 1.50], [0.2, 2.5, 0.1, 1.6],
];
for (const [bx, by, bz, br] of bOffsets) {
  const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(br, 1), leafMat);
  leaf.position.set(bx, by, bz);
  leaf.scale.set(1.15, 0.78, 1.12);
  leaf.castShadow = true;
  canopyGroup.add(leaf);
}
treeRoot.add(canopyGroup);
scene.add(treeRoot);

// ---- 3. MEADOW GRASS (`1,100` instanced curved blades querying `WindField`!) ----
const GRASS_COUNT = phoneMode ? 420 : 1100;
const bladeGeo = new THREE.ConeGeometry(0.06, 0.92, 4, 1);
bladeGeo.translate(0, 0.46, 0);
const grassMat = new THREE.MeshStandardMaterial({ color: 0x7c963e, roughness: 0.86, side: THREE.DoubleSide });
const grassMesh = new THREE.InstancedMesh(bladeGeo, grassMat, GRASS_COUNT);
grassMesh.frustumCulled = false;
const gData: { x: number; z: number; y: number; h: number; p: number }[] = [];
let gs = 104729;
const gRng = () => { gs = (Math.imul(gs, 1664525) + 1013904223) >>> 0; return gs / 0xffffffff; };
for (let i = 0; i < GRASS_COUNT; i++) {
  const x = (gRng() - 0.5) * 44;
  const z = (gRng() - 0.5) * 34;
  gData.push({ x, z, y: gHeight(x, z), h: 0.72 + gRng() * 0.68, p: gRng() * Math.PI * 2 });
}
scene.add(grassMesh);

// ---- 4. LOOSE WOODEN CRATE (slides under gale drag, lofts & tumbles in tornado!) ----
const boxPos = new THREE.Vector3(-0.8, gHeight(-0.8, 5.2) + 0.55, 5.2);
const boxVel = new THREE.Vector3();
const looseBox = new THREE.Mesh(
  new THREE.BoxGeometry(1.1, 1.1, 1.1),
  new THREE.MeshStandardMaterial({ color: 0xa67442, roughness: 0.82 }),
);
looseBox.castShadow = true;
scene.add(looseBox);
// Wireframe edge crate slats so tumbling reads sharply
looseBox.add(new THREE.LineSegments(new THREE.EdgesGeometry(looseBox.geometry), new THREE.LineBasicMaterial({ color: 0x3b2614 })));

// ---- 5. TORNADO FUNNEL + SUPERCELL WALL CLOUD + SOFT DUST PUFF SKIRT + LOFTED DEBRIS + RAIN ----
function makeSoftPuffTex(inner: string, outer: string): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  const rg = g.createRadialGradient(64, 64, 8, 64, 64, 62);
  rg.addColorStop(0, inner); rg.addColorStop(0.55, inner.replace(/,[^,]+\)$/, ',0.42)')); rg.addColorStop(1, outer);
  g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function makeFunnelTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(42, 52, 58, 0.25)'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 42; i++) {
    const x = (i * 37) % 256;
    const gr = g.createLinearGradient(x, 0, x + 28, 256);
    gr.addColorStop(0, 'rgba(130, 145, 150, 0.0)');
    gr.addColorStop(0.45, `rgba(110, 122, 128, ${0.18 + (i % 4) * 0.08})`);
    gr.addColorStop(1, 'rgba(55, 65, 70, 0.0)');
    g.fillStyle = gr; g.fillRect(x, 0, 34, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace; return t;
}
const funnelTex = makeFunnelTex();
const FUNNEL_SEGS = 28;
const FUNNEL_RAD = 22;
const funnelGeo = new THREE.CylinderGeometry(7.6, 1.35, 22, FUNNEL_RAD, FUNNEL_SEGS, true);
funnelGeo.translate(0, 11, 0);
const funnelMat = new THREE.MeshStandardMaterial({
  map: funnelTex, color: 0x5c6a72, roughness: 0.96, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false,
});
const funnel = new THREE.Mesh(funnelGeo, funnelMat);
scene.add(funnel);
// Soft inner dark funnel core + wispy swirling dust puffs (replaces flat cone collar!)
const funnelCore = new THREE.Mesh(
  new THREE.CylinderGeometry(4.2, 0.85, 21.5, 16, 16, true),
  new THREE.MeshBasicMaterial({ color: 0x1c2529, transparent: true, opacity: 0.56, side: THREE.DoubleSide }),
);
funnelCore.position.y = 10.75;
funnel.add(funnelCore);

const dustPuffTex = makeSoftPuffTex('rgba(128,112,92,0.52)', 'rgba(128,112,92,0)');
const dustCollar = new THREE.Group();
const dustSprites: { sp: THREE.Sprite; ang: number; rad: number; h: number; sc: number }[] = [];
for (let i = 0; i < 24; i++) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustPuffTex, transparent: true, depthWrite: false, opacity: 0.65 }));
  const ang = (i / 24) * Math.PI * 2;
  const rad = 1.6 + (i % 4) * 1.15;
  const h = 0.7 + (i % 3) * 1.05;
  const sc = 3.8 + (i % 5) * 0.95;
  sp.scale.set(sc * 1.3, sc * 0.9, 1);
  dustCollar.add(sp);
  dustSprites.push({ sp, ang, rad, h, sc });
}
scene.add(dustCollar);

// Low brooding dark supercell wall cloud hovering softly above funnel
const wallCloud = new THREE.Mesh(
  new THREE.CylinderGeometry(30, 19, 5.5, 24),
  new THREE.MeshBasicMaterial({ color: 0x1b242a, transparent: true, opacity: 0.88 }),
);
wallCloud.position.y = 22.5;
scene.add(wallCloud);

// Lofted planks & debris spiraling violently around tornado vortex!
const DEBRIS_N = 72;
const debrisMesh = new THREE.InstancedMesh(
  new THREE.BoxGeometry(0.85, 0.08, 0.24),
  new THREE.MeshStandardMaterial({ color: 0x8b6238, roughness: 0.85 }),
  DEBRIS_N,
);
const debrisState = Array.from({ length: DEBRIS_N }, (_, i) => ({
  angle: (i / DEBRIS_N) * Math.PI * 2 * 3,
  y: (i / DEBRIS_N) * 19.5,
  rMul: 0.8 + (i % 5) * 0.28,
  speed: 2.2 + (i % 7) * 0.45,
}));
scene.add(debrisMesh);

// Slanting wind-driven rain streaks
const RAIN_N = phoneMode ? 180 : 480;
const rainGeo = new THREE.BoxGeometry(0.025, 0.95, 0.025);
const rainMat = new THREE.MeshBasicMaterial({ color: 0xc8dcf0, transparent: true, opacity: 0.34 });
const rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, RAIN_N);
const rainPts = Array.from({ length: RAIN_N }, () => ({ x: (gRng() - 0.5) * 52, y: gRng() * 20, z: (gRng() - 0.5) * 44 }));
scene.add(rainMesh);

// ---- 6. WIND AGREEMENT ARROWS above all 4 elements! ----
const arrowTargets: [number, number, number][] = [
  [FLAG_X, flagBaseY + 7.1, FLAG_Z],
  [TREE_X, treeBaseY + 7.8, TREE_Z],
  [0.0, gHeight(0, 0) + 2.4, 0.0],
  [boxPos.x, boxPos.y + 1.4, boxPos.z],
];
const arrows: THREE.ArrowHelper[] = arrowTargets.map((p) => {
  const a = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(...p), 2.5, 0x38bdf8, 0.55, 0.35);
  scene.add(a);
  return a;
});

function resetBox(): void {
  boxPos.set(-0.8, gHeight(-0.8, 5.2) + 0.55, 5.2);
  boxVel.set(0, 0, 0);
}

const syncPresets = () => {
  intSlider.value = String(intensity);
  intVal.textContent = `${Math.round(intensity * 100)}%`;
  document.getElementById('pBreeze')?.classList.toggle('active', intensity < 0.25);
  document.getElementById('pGale')?.classList.toggle('active', intensity >= 0.25 && intensity < 0.58);
  document.getElementById('pStorm')?.classList.toggle('active', intensity >= 0.58 && intensity < 0.78);
  document.getElementById('pTor')?.classList.toggle('active', intensity >= 0.78);
  document.getElementById('arrowsBtn')?.classList.toggle('active', showArrows);
  document.getElementById('phoneBtn')?.classList.toggle('active', phoneMode);
};

document.getElementById('pBreeze')!.onclick = () => { intensity = 0.08; field.intensity = intensity; resetBox(); syncPresets(); };
document.getElementById('pGale')!.onclick = () => { intensity = 0.42; field.intensity = intensity; resetBox(); syncPresets(); };
document.getElementById('pStorm')!.onclick = () => { intensity = 0.68; field.intensity = intensity; resetBox(); syncPresets(); };
document.getElementById('pTor')!.onclick = () => { intensity = 0.96; field.intensity = intensity; resetBox(); syncPresets(); };
intSlider.oninput = () => { intensity = Number(intSlider.value); field.intensity = intensity; syncPresets(); };
seedInp.onchange = () => { seed = Number(seedInp.value) || 44; field.setSeed(seed); resetBox(); };
document.getElementById('arrowsBtn')!.onclick = () => { showArrows = !showArrows; syncPresets(); };
document.getElementById('resetBoxBtn')!.onclick = () => resetBox();
document.getElementById('phoneBtn')!.onclick = () => {
  phoneMode = !phoneMode;
  renderer.setSize(phoneMode ? 390 : window.innerWidth, phoneMode ? 844 : window.innerHeight, !phoneMode);
  camera.aspect = (phoneMode ? 390 : window.innerWidth) / (phoneMode ? 844 : window.innerHeight);
  camera.updateProjectionMatrix();
  syncPresets();
};
syncPresets();

const tmpW: WindSample = { vx: 0, vy: 0, vz: 0, speed: 0, gust: 0, vortexInfluence: 0, angleRad: 0 };
const tmpObj = new THREE.Object3D();
const tmpDir = new THREE.Vector3();
const upVec = new THREE.Vector3(0, 1, 0);
const tmpQ = new THREE.Quaternion();
const fBasePos = (flagGeo.attributes.position as THREE.BufferAttribute).array.slice() as Float32Array;
const funnelBasePos = (funnelGeo.attributes.position as THREE.BufferAttribute).array.slice() as Float32Array;

let simT = 0;
let lastMs = performance.now();
let frames = 0;

function loop(): void {
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastMs) / 1000);
  lastMs = now;
  simT += dt;

  // Sky mood ramp: sunny prairie -> slate thunderstorm -> dark emerald supercell!
  const k = intensity;
  if (k < 0.5) skyCol.lerpColors(new THREE.Color(0x7caad4), new THREE.Color(0x465868), k / 0.5);
  else skyCol.lerpColors(new THREE.Color(0x465868), new THREE.Color(0x21322e), (k - 0.5) / 0.5);
  scene.background = skyCol;
  fog.color.copy(skyCol);
  fog.density = 0.008 + k * 0.014;
  sun.intensity = 2.1 - k * 1.45;
  hemi.intensity = 1.25 - k * 0.48;

  // 1. Update FLAG from exact `WindField` at mast top!
  field.sample(FLAG_X, flagBaseY + 5.45, FLAG_Z, simT, tmpW);
  flagMesh.rotation.y = -tmpW.angleRad;
  const fPos = flagGeo.attributes.position as THREE.BufferAttribute;
  const fSpeed = tmpW.speed;
  for (let i = 0; i < fPos.count; i++) {
    const bx = fBasePos[i * 3];
    const by = fBasePos[i * 3 + 1];
    const u = Math.max(0, bx / 2.6);
    const wave = Math.sin(bx * 2.8 - simT * (4.5 + fSpeed * 0.35) + by * 1.2) * (0.06 + Math.min(0.32, fSpeed * 0.012)) * u;
    const droop = -0.35 * Math.max(0, 1 - fSpeed / 12) * u * u;
    fPos.setY(i, by + droop);
    fPos.setZ(i, wave);
  }
  fPos.needsUpdate = true;
  flagGeo.computeVertexNormals();
  arrows[0].position.set(FLAG_X, flagBaseY + 7.1, FLAG_Z);
  arrows[0].setDirection(tmpDir.set(tmpW.vx, tmpW.vy * 0.25, tmpW.vz).normalize());
  arrows[0].setLength(Math.min(4.8, 1.0 + fSpeed * 0.09), 0.55, 0.32);
  arrows[0].visible = showArrows;

  // 2. Update TREE bending from exact `WindField` at crown!
  field.sample(TREE_X, treeBaseY + 4.5, TREE_Z, simT, tmpW);
  const tLean = Math.min(0.46, tmpW.speed * 0.0085);
  const tAxisX = tmpW.vz / Math.max(0.1, tmpW.speed);
  const tAxisZ = -tmpW.vx / Math.max(0.1, tmpW.speed);
  treeRoot.rotation.set(tAxisX * tLean, 0, tAxisZ * tLean);
  canopyGroup.rotation.z = Math.sin(simT * (3.2 + tmpW.speed * 0.14)) * (0.02 + tLean * 0.24);
  arrows[1].position.set(TREE_X, treeBaseY + 7.8, TREE_Z);
  arrows[1].setDirection(tmpDir.set(tmpW.vx, tmpW.vy * 0.25, tmpW.vz).normalize());
  arrows[1].setLength(Math.min(4.8, 1.0 + tmpW.speed * 0.09), 0.55, 0.32);
  arrows[1].visible = showArrows;

  // 3. Update MEADOW GRASS (`1,100` blades rippling with coherent gusts & vortex swirl!)
  for (let i = 0; i < GRASS_COUNT; i++) {
    const gd = gData[i];
    field.sample(gd.x, gd.y + 0.5, gd.z, simT, tmpW);
    const lean = Math.min(1.18, tmpW.speed * 0.028 + Math.sin(simT * 3.8 + gd.p) * (0.05 + tmpW.gust * 0.12));
    tmpDir.set(tmpW.vx, 0.001, tmpW.vz).normalize();
    tmpObj.position.set(gd.x, gd.y, gd.z);
    tmpQ.setFromUnitVectors(upVec, tmpDir.multiplyScalar(Math.sin(lean)).add(tmpDir.set(0, Math.cos(lean), 0)));
    tmpObj.quaternion.setFromAxisAngle(new THREE.Vector3(-tmpW.vz, 0, tmpW.vx).normalize(), lean);
    tmpObj.scale.set(1, gd.h, 1);
    tmpObj.updateMatrix();
    grassMesh.setMatrixAt(i, tmpObj.matrix);
  }
  grassMesh.instanceMatrix.needsUpdate = true;
  field.sample(0, gHeight(0, 0) + 1.0, 0, simT, tmpW);
  const cSpeed = tmpW.speed;
  arrows[2].position.set(0, gHeight(0, 0) + 2.4, 0);
  arrows[2].setDirection(tmpDir.set(tmpW.vx, tmpW.vy * 0.25, tmpW.vz).normalize());
  arrows[2].setLength(Math.min(4.8, 1.0 + cSpeed * 0.09), 0.55, 0.32);
  arrows[2].visible = showArrows;

  // 4. Update LOOSE BOX physics (slides when aerodynamic drag > friction, lofts in updraft!)
  field.sample(boxPos.x, boxPos.y, boxPos.z, simT, tmpW);
  const drag = 0.042 * tmpW.speed;
  const fX = tmpW.vx * drag;
  const fZ = tmpW.vz * drag;
  const horiz = Math.hypot(fX, fZ);
  const gY = gHeight(boxPos.x, boxPos.z) + 0.55;
  if (boxPos.y <= gY + 0.03 && horiz > 8.5) {
    boxVel.x += (fX - boxVel.x * 2.2) * dt;
    boxVel.z += (fZ - boxVel.z * 2.2) * dt;
  } else if (boxPos.y > gY + 0.03) {
    boxVel.x += fX * 0.45 * dt;
    boxVel.z += fZ * 0.45 * dt;
  } else {
    boxVel.x *= Math.pow(0.08, dt);
    boxVel.z *= Math.pow(0.08, dt);
  }
  boxVel.y += (tmpW.vy * 0.85 - 9.81) * dt;
  boxPos.addScaledVector(boxVel, dt);
  if (boxPos.y < gY) { boxPos.y = gY; boxVel.y = Math.max(0, -boxVel.y * 0.25); }
  if (boxPos.length() > 38) resetBox();
  looseBox.position.copy(boxPos);
  if (horiz > 8.5 || boxPos.y > gY + 0.08) {
    looseBox.rotation.x += boxVel.z * dt * 0.85;
    looseBox.rotation.z -= boxVel.x * dt * 0.85;
  }
  arrows[3].position.set(boxPos.x, boxPos.y + 1.5, boxPos.z);
  arrows[3].setDirection(tmpDir.set(tmpW.vx, tmpW.vy * 0.25, tmpW.vz).normalize());
  arrows[3].setLength(Math.min(4.8, 1.0 + tmpW.speed * 0.09), 0.55, 0.32);
  arrows[3].visible = showArrows;

  // 5. Update TORNADO FUNNEL, DUST COLLAR, WALL CLOUD, DEBRIS & RAIN!
  const tor = field.sampleTornado(simT);
  funnel.visible = tor.active;
  dustCollar.visible = tor.active;
  wallCloud.visible = k > 0.52;
  debrisMesh.visible = tor.active;
  if (tor.active) {
    const tFade = Math.min(1, (k - 0.62) / 0.28);
    funnelMat.opacity = 0.28 + tFade * 0.56;
    funnelTex.offset.x = (simT * 0.85) % 1;
    funnelTex.offset.y = -(simT * 0.22) % 1;
    funnel.position.set(tor.cx, gHeight(tor.cx, tor.cz), tor.cz);
    dustCollar.position.set(tor.cx, gHeight(tor.cx, tor.cz), tor.cz);
    for (const ds of dustSprites) {
      const a = ds.ang + simT * 3.4;
      ds.sp.position.set(Math.cos(a) * ds.rad, ds.h + Math.sin(a * 2) * 0.35, Math.sin(a) * ds.rad);
      ds.sp.material.opacity = 0.35 + tFade * 0.38;
    }
    wallCloud.position.set(tor.cx, 22.0, tor.cz);
    const fnPos = funnelGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < fnPos.count; i++) {
      const bx = funnelBasePos[i * 3];
      const by = funnelBasePos[i * 3 + 1];
      const bz = funnelBasePos[i * 3 + 2];
      const h = by / 22;
      const swayX = Math.sin(h * 3.8 - simT * 3.4) * (1.2 + h * 1.8);
      const swayZ = Math.cos(h * 3.2 - simT * 2.9) * (0.9 + h * 1.5);
      const twist = simT * (5.2 - h * 2.4) + h * 6.5;
      const ct = Math.cos(twist), st = Math.sin(twist);
      const sc = 0.45 + h * h * 0.72;
      fnPos.setXYZ(i, (bx * ct - bz * st) * sc + swayX, by, (bx * st + bz * ct) * sc + swayZ);
    }
    fnPos.needsUpdate = true;
    funnelGeo.computeVertexNormals();

    for (let i = 0; i < DEBRIS_N; i++) {
      const d = debrisState[i];
      d.angle += d.speed * (1.1 + tFade * 1.4) * dt;
      d.y = (d.y + (3.2 + tFade * 5.8) * dt) % 19.5;
      const rad = (1.5 + (d.y / 19.5) * 6.2) * d.rMul;
      tmpObj.position.set(tor.cx + Math.cos(d.angle) * rad, gHeight(tor.cx, tor.cz) + d.y + 0.5, tor.cz + Math.sin(d.angle) * rad);
      tmpObj.rotation.set(d.angle * 1.7, d.angle, d.y * 0.9);
      tmpObj.scale.setScalar(0.75 + (i % 3) * 0.35);
      tmpObj.updateMatrix();
      debrisMesh.setMatrixAt(i, tmpObj.matrix);
    }
    debrisMesh.instanceMatrix.needsUpdate = true;
  } else {
    wallCloud.position.set(0, 24.5, -12);
  }

  rainMesh.visible = k > 0.35;
  if (rainMesh.visible) {
    rainMat.opacity = Math.min(0.45, (k - 0.35) * 0.7);
    for (let i = 0; i < RAIN_N; i++) {
      const rp = rainPts[i];
      field.sample(rp.x, rp.y, rp.z, simT, tmpW);
      rp.x += tmpW.vx * dt * 0.32;
      rp.z += tmpW.vz * dt * 0.32;
      rp.y -= (14 + k * 8) * dt;
      if (rp.y < 0) rp.y += 20;
      if (rp.x > 26) rp.x -= 52; if (rp.x < -26) rp.x += 52;
      if (rp.z > 22) rp.z -= 44; if (rp.z < -22) rp.z += 44;
      tmpObj.position.set(rp.x, rp.y, rp.z);
      tmpDir.set(tmpW.vx * 0.35, -14, tmpW.vz * 0.35).normalize();
      tmpObj.quaternion.setFromUnitVectors(upVec, tmpDir);
      tmpObj.scale.set(1, 0.8 + k * 0.9, 1);
      tmpObj.updateMatrix();
      rainMesh.setMatrixAt(i, tmpObj.matrix);
    }
    rainMesh.instanceMatrix.needsUpdate = true;
  }

  controls.update();
  renderer.render(scene, camera);
  frames++;

  const deg = Math.round((tmpW.angleRad * 180) / Math.PI);
  statsEl.textContent = `seed=${seed} · wind ${cSpeed.toFixed(1)} m/s (${deg}°) · ${tor.active ? `TORNADO peak ${tor.peakTangentialMS.toFixed(0)} m/s` : intensity >= 0.58 ? 'SEVERE STORM' : intensity >= 0.25 ? 'GALE' : 'BREEZE'} · box y=${(boxPos.y - gY).toFixed(1)}m`;

  const w = window as unknown as Record<string, unknown>;
  w.__storm = {
    frames,
    speed: cSpeed,
    tornadoActive: tor.active,
    set: (cfg: { intensity?: number; seed?: number; arrows?: boolean; phone?: boolean; simT?: number; cam?: [number, number, number]; target?: [number, number, number] }) => {
      if (typeof cfg.intensity === 'number') { intensity = cfg.intensity; field.intensity = intensity; resetBox(); }
      if (typeof cfg.seed === 'number') { seed = cfg.seed; seedInp.value = String(seed); field.setSeed(seed); resetBox(); }
      if (typeof cfg.arrows === 'boolean') showArrows = cfg.arrows;
      if (typeof cfg.simT === 'number') simT = cfg.simT;
      if (cfg.cam) camera.position.set(...cfg.cam);
      if (cfg.target) controls.target.set(...cfg.target);
      controls.update();
      syncPresets();
    },
    stats: () => statsEl.textContent,
  };
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
