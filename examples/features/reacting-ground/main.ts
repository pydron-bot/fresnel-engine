/**
 * Feature showcase: Reacting ground (Job 78).
 *
 * Five ground types side by side (Sand | Mud | Snow | Grass | Gravel) over a world-snapped
 * 60 m toroidal deformation window (~5.86 cm/texel on high/ultra WebGPU, coarser 512² on phone & WebGL 2).
 *
 * URL params:
 *  - `?cam=stand|chase|overview|closeup|scroll`
 *  - `?drive=cross|scroll`
 *  - `?wet=0..1` (default 0.42 so mud ruts pool rain water)
 *  - `?snow=0..1` (default 0.12 gentle snowfall refill)
 *  - `?sun=low|noon` (default low 15° raking sun)
 *  - `?ground=on|off` (`off` draws plain baseline ground for GPU delta benchmarking)
 *  - `?tier=phone|high|ultra`
 *  - `?backend=webgl`
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  clamp, dot, float, max, mix, normalize, positionLocal, pow, smoothstep, uniform, vec3, vec4,
} from 'three/tsl';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

const load = startLoading('reacting-ground', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');

const params = new URLSearchParams(location.search);
const tier = tierFromUrlOrDevice();
const phone = tier === 'phone';
const groundEnabled = params.get('ground') !== 'off';
const driveMode = params.get('drive') === 'scroll' || params.get('cam') === 'scroll' ? 'scroll' : 'cross';
const sunPreset = params.get('sun') === 'noon' ? 'noon' : 'low';

type CamPreset = 'stand' | 'chase' | 'overview' | 'closeup' | 'scroll' | 'boots';
const rawCam = params.get('cam');
const initialCam: CamPreset =
  rawCam === 'chase' || rawCam === 'overview' || rawCam === 'closeup' || rawCam === 'scroll' || rawCam === 'boots'
    ? rawCam
    : 'stand';

const info = await gpu.createGpuRenderer({
  forceWebGL: backendFromUrl() === 'webgl',
  trackTimestamp: true,
  onFatal: load.fail,
});
const renderer = info.renderer;
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, phone ? 1.25 : 1.0));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);

const gpuTimer = new gpu.GpuTimer(renderer);
const gpuSamples: number[] = [];
gpuTimer.onSample = (ms) => {
  if (ms > 0 && ms < 200) {
    gpuSamples.push(ms);
    if (gpuSamples.length > 240) gpuSamples.shift();
  }
};

await load.step('scene');

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb9cde0);
scene.fog = new THREE.FogExp2(sunPreset === 'low' ? 0xd9cbb8 : 0xc6d8e8, 0.0068);

const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.12, 420);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.492;

// ---- Golden low-sun sky dome (single lightweight draw)
const uSunDir = uniform(new THREE.Vector3());
const sunDir = new THREE.Vector3();
const sunElev = sunPreset === 'low' ? 0.27 : 0.92; // ~15.5° low raking sun vs ~53° noon
const sunAzim = 1.06;
sunDir.set(Math.cos(sunElev) * Math.sin(sunAzim), Math.sin(sunElev), Math.cos(sunElev) * Math.cos(sunAzim)).normalize();
uSunDir.value.copy(sunDir);

const skyMat = new THREE.NodeMaterial();
skyMat.side = THREE.BackSide;
skyMat.depthWrite = false;
skyMat.fragmentNode = (() => {
  const dir = normalize(positionLocal);
  const h = clamp(dir.y, 0, 1);
  const horizonCol = sunPreset === 'low' ? vec3(0.86, 0.67, 0.49) : vec3(0.68, 0.80, 0.93);
  const zenithCol = sunPreset === 'low' ? vec3(0.18, 0.34, 0.62) : vec3(0.16, 0.38, 0.74);
  const sky = mix(horizonCol, zenithCol, pow(h, float(0.55)));
  const sDot = max(dot(dir, uSunDir), 0);
  const halo = pow(sDot, float(18)).mul(sunPreset === 'low' ? 0.35 : 0.18);
  const disc = smoothstep(0.9992, 0.9997, sDot).mul(3.5);
  return vec4(sky.add(vec3(1.0, 0.80, 0.56).mul(halo.add(disc))), 1);
})();
scene.add(new THREE.Mesh(new THREE.SphereGeometry(260, 24, 16), skyMat));

// ---- Lights
const sun = new THREE.DirectionalLight(sunPreset === 'low' ? 0xffd2a0 : 0xfff5e4, sunPreset === 'low' ? 3.2 : 2.9);
sun.castShadow = true;
const shRes = phone ? 1024 : 2048;
sun.shadow.mapSize.set(shRes, shRes);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 120;
const shExt = 34;
sun.shadow.camera.left = -shExt;
sun.shadow.camera.right = shExt;
sun.shadow.camera.top = shExt;
sun.shadow.camera.bottom = -shExt;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.02;
sun.position.copy(sunDir).multiplyScalar(55);
scene.add(sun);
scene.add(sun.target);

const hemi = new THREE.HemisphereLight(sunPreset === 'low' ? 0x8fb4e0 : 0xaad0f5, 0x463a2e, sunPreset === 'low' ? 0.78 : 0.92);
scene.add(hemi);

// ---- Outer flat ground skirt (sits 0.04 m below active window so horizon reads seamless)
const outerGeo = new THREE.PlaneGeometry(240, 240, 1, 1);
outerGeo.rotateX(-Math.PI / 2);
const outerMat = new THREE.MeshStandardNodeMaterial({ color: 0x6b675c, roughness: 0.94 });
const outerMesh = new THREE.Mesh(outerGeo, outerMat);
outerMesh.position.y = groundEnabled ? -0.24 : 0; // safely below deepest snow/mud rut (0.145 m) so it never pokes through!
outerMesh.receiveShadow = true;
scene.add(outerMesh);

// ---- Optional reacting ground (off = baseline delta comparison)
const ground = groundEnabled
  ? gpu.buildReactingGround(renderer, scene, {
    windowSize: 60,
    laneWidth: 12,
    maxStamps: 256,
    phone,
  })
  : null;

// ---- Lane boundary markers & crisp signage along z = -11.5 (and repeating every 30 m in scroll mode)
const laneColors: Record<gpu.GroundKind, string> = {
  sand: '#d4b888',
  mud: '#6b472a',
  snow: '#dbe6f2',
  grass: '#5d8a34',
  gravel: '#969087',
};
const signGroup = new THREE.Group();
const postGeo = new THREE.CylinderGeometry(0.055, 0.065, 1.35, 8);
const postMat = new THREE.MeshStandardNodeMaterial({ color: 0x4d3a2a, roughness: 0.9 });
const signZList = driveMode === 'scroll' ? [-18, 12, 42] : [-13.5];
for (const sz of signZList) {
  gpu.GROUND_KINDS.forEach((kind, i) => {
    const lx = -24 + i * 12;
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(lx, 0.67, sz);
    post.castShadow = true;
    signGroup.add(post);

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 80;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#1d2228';
    ctx.fillRect(0, 0, 256, 80);
    ctx.fillStyle = laneColors[kind];
    ctx.fillRect(0, 68, 256, 12);
    ctx.fillStyle = '#f5f7fa';
    ctx.font = 'bold 40px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(kind.toUpperCase(), 128, 36);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.48, 0.06),
      new THREE.MeshStandardNodeMaterial({ map: tex, roughness: 0.7 }),
    );
    board.position.set(lx, 1.45, sz);
    board.castShadow = true;
    signGroup.add(board);
  });
}
scene.add(signGroup);

// ---- Lapping shoreline water over lower end of Sand lane (x ∈ [-30, -18], curved foam lip)
const waveGeo = new THREE.PlaneGeometry(12.2, 26, 20, 12);
waveGeo.rotateX(-Math.PI / 2);
const uWaveZ = uniform(8.0);
const waveMat = new THREE.MeshStandardNodeMaterial({
  color: 0x2c7c8e,
  roughness: 0.14,
  metalness: 0.08,
  transparent: true,
  depthWrite: false,
});
waveMat.opacityNode = (() => {
  const localX = positionLocal.x; // [-6.1..+6.1]
  const localZ = positionLocal.z; // [-13..+13] (front shoreline at -13)
  const curve = float(Math.sin(0.0)).add(localX.mul(0.55).sin().mul(0.32));
  const frontFade = smoothstep(-13.0, -11.4, localZ.add(curve));
  const sideFade = smoothstep(6.1, 4.9, localX.abs());
  return frontFade.mul(sideFade).mul(0.76);
})();
waveMat.colorNode = (() => {
  const localX = positionLocal.x;
  const localZ = positionLocal.z;
  const curve = localX.mul(0.55).sin().mul(0.32);
  const foamLip = smoothstep(-11.4, -12.6, localZ.add(curve));
  return vec4(mix(vec3(0.14, 0.42, 0.50), vec3(0.88, 0.94, 0.96), foamLip), 1);
})();
const waveMesh = new THREE.Mesh(waveGeo, waveMat);
waveMesh.position.set(-24, 0.028, 18);
scene.add(waveMesh);

// ---- Light snowfall points above the Snow lane (`x ∈ [-6, +6]`)
const snowCount = phone ? 180 : 420;
const snowPos = new Float32Array(snowCount * 3);
for (let i = 0; i < snowCount; i++) {
  snowPos[i * 3 + 0] = (Math.random() - 0.5) * 14;
  snowPos[i * 3 + 1] = Math.random() * 9 + 0.2;
  snowPos[i * 3 + 2] = (Math.random() - 0.5) * 44;
}
const snowGeo = new THREE.BufferGeometry();
snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
const snowMat = new THREE.PointsMaterial({ color: 0xf4f8ff, size: 0.08, transparent: true, opacity: 0.72, depthWrite: false });
const snowPoints = new THREE.Points(snowGeo, snowMat);
scene.add(snowPoints);

// ---- Articulated car (SUV with steering/spinning wheels)
const car = new THREE.Group();
const bodyPaint = new THREE.MeshStandardNodeMaterial({ color: 0xc94a2c, roughness: 0.36, metalness: 0.45 });
const trimMat = new THREE.MeshStandardNodeMaterial({ color: 0x22252a, roughness: 0.72 });
const glassMat = new THREE.MeshStandardNodeMaterial({ color: 0x203445, roughness: 0.1, metalness: 0.85 });
const tireMat = new THREE.MeshStandardNodeMaterial({ color: 0x191a1c, roughness: 0.9 });
const rimMat = new THREE.MeshStandardNodeMaterial({ color: 0xaab0b6, roughness: 0.35, metalness: 0.85 });
const tailMat = new THREE.MeshStandardNodeMaterial({ color: 0xd92626, emissive: 0xaa1111, emissiveIntensity: 0.9 });
const headMat = new THREE.MeshStandardNodeMaterial({ color: 0xfff0d0, emissive: 0xffde98, emissiveIntensity: 1.1 });

const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.72, 4.1), bodyPaint);
chassis.position.y = 0.76;
chassis.castShadow = true;
car.add(chassis);

const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.62, 2.15), glassMat);
cabin.position.set(0, 1.38, -0.32);
cabin.castShadow = true;
car.add(cabin);

const roof = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.12, 2.12), bodyPaint);
roof.position.set(0, 1.72, -0.32);
roof.castShadow = true;
car.add(roof);

const bumperF = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.24, 0.22), trimMat);
bumperF.position.set(0, 0.46, 2.08);
car.add(bumperF);
const bumperR = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.24, 0.22), trimMat);
bumperR.position.set(0, 0.46, -2.08);
car.add(bumperR);

for (const sx of [-0.66, 0.66]) {
  const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), tailMat);
  tl.position.set(sx, 0.86, -2.06);
  car.add(tl);
  const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), headMat);
  hl.position.set(sx, 0.84, 2.06);
  car.add(hl);
}

const WHEEL_R = 0.39;
const WHEEL_W = 0.27;
const wheelOffsets: [number, number, boolean][] = [
  [-0.90, 1.32, true], [0.90, 1.32, true],
  [-0.90, -1.32, false], [0.90, -1.32, false],
];
const wheelPivots: THREE.Group[] = [];
const wheelSpins: THREE.Mesh[] = [];
const tireGeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, WHEEL_W, 18);
tireGeo.rotateZ(Math.PI / 2);
const hubGeo = new THREE.CylinderGeometry(0.20, 0.20, WHEEL_W + 0.02, 12);
hubGeo.rotateZ(Math.PI / 2);
for (const [wx, wz] of wheelOffsets) {
  const piv = new THREE.Group();
  piv.position.set(wx, WHEEL_R, wz);
  const mesh = new THREE.Mesh(tireGeo, tireMat);
  mesh.castShadow = true;
  mesh.add(new THREE.Mesh(hubGeo, rimMat));
  piv.add(mesh);
  car.add(piv);
  wheelPivots.push(piv);
  wheelSpins.push(mesh);
}
scene.add(car);

// ---- Articulated walker (biped leaving alternating left/right bootprints)
const walker = new THREE.Group();
const jacketMat = new THREE.MeshStandardNodeMaterial({ color: 0x2c608a, roughness: 0.78 });
const pantMat = new THREE.MeshStandardNodeMaterial({ color: 0x353b42, roughness: 0.86 });
const skinMat = new THREE.MeshStandardNodeMaterial({ color: 0xd8a882, roughness: 0.65 });
const bootMat = new THREE.MeshStandardNodeMaterial({ color: 0x2a1d14, roughness: 0.82 });

const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.26), jacketMat);
torso.position.y = 1.18;
torso.castShadow = true;
walker.add(torso);
const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), skinMat);
head.position.y = 1.68;
head.castShadow = true;
walker.add(head);

const makeLeg = (sx: number) => {
  const g = new THREE.Group();
  g.position.set(sx, 0.88, 0);
  const leg = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.76, 0.18), pantMat);
  leg.position.y = -0.38;
  leg.castShadow = true;
  g.add(leg);
  const boot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.29), bootMat);
  boot.position.set(0, -0.82, 0.05);
  boot.castShadow = true;
  g.add(boot);
  walker.add(g);
  return g;
};
const legL = makeLeg(-0.12);
const legR = makeLeg(0.12);
const makeArm = (sx: number) => {
  const g = new THREE.Group();
  g.position.set(sx, 1.44, 0);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.60, 0.14), jacketMat);
  arm.position.y = -0.28;
  arm.castShadow = true;
  g.add(arm);
  walker.add(g);
  return g;
};
const armL = makeArm(-0.31);
const armR = makeArm(0.31);
scene.add(walker);

// ---- Secondary showcase props: boat pulled ashore on Sand, dragged crate on Grass/Gravel, slumped body on Mud
const skiff = new THREE.Group();
const skiffMat = new THREE.MeshStandardNodeMaterial({ color: 0xe6e8e0, roughness: 0.45 });
const skiffTrim = new THREE.MeshStandardNodeMaterial({ color: 0x225578, roughness: 0.55 });
const hullShape = new THREE.Shape();
hullShape.moveTo(-0.68, -1.35);
hullShape.lineTo(0.68, -1.35);
hullShape.lineTo(0.72, 0.75);
hullShape.quadraticCurveTo(0.52, 1.55, 0, 1.98);
hullShape.quadraticCurveTo(-0.52, 1.55, -0.72, 0.75);
hullShape.closePath();
const hullGeo = new THREE.ExtrudeGeometry(hullShape, { depth: 0.42, bevelEnabled: false });
hullGeo.rotateX(-Math.PI / 2); // XY shape -> XZ plan, bow points along -Z (inland toward sand)!
const hullBase = new THREE.Mesh(hullGeo, skiffMat);
hullBase.castShadow = true;
skiff.add(hullBase);
const trimGeo = new THREE.ExtrudeGeometry(hullShape, { depth: 0.08, bevelEnabled: false });
trimGeo.rotateX(-Math.PI / 2);
trimGeo.scale(1.04, 1, 1.02);
trimGeo.translate(0, 0.39, 0);
const gunwale = new THREE.Mesh(trimGeo, skiffTrim);
skiff.add(gunwale);
const seat1 = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.06, 0.34), new THREE.MeshStandardNodeMaterial({ color: 0x7b5332, roughness: 0.8 }));
seat1.position.set(0, 0.48, -0.35);
skiff.add(seat1);
const seat2 = seat1.clone();
seat2.position.set(0, 0.48, 0.75);
skiff.add(seat2);
skiff.position.set(-24.2, -0.02, 2.6);
skiff.rotation.y = 0.14;
scene.add(skiff);

const crate = new THREE.Mesh(
  new THREE.BoxGeometry(1.1, 0.95, 1.1),
  new THREE.MeshStandardNodeMaterial({ color: 0x9c7442, roughness: 0.85 }),
);
crate.position.set(22.2, 0.44, -2.5);
crate.rotation.y = 0.28;
crate.castShadow = true;
scene.add(crate);

const dummy = new THREE.Group();
const dummyTorso = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.25, 0.72), new THREE.MeshStandardNodeMaterial({ color: 0x7b4c38, roughness: 0.8 }));
dummyTorso.position.y = 0.08;
dummyTorso.castShadow = true;
dummy.add(dummyTorso);
const dummyHead = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), skinMat);
dummyHead.position.set(0, 0.09, 0.46);
dummyHead.castShadow = true;
dummy.add(dummyHead);
dummy.position.set(-11.8, 0.0, -3.5);
dummy.rotation.y = 0.65;
scene.add(dummy);

// ---- Simulation state
let wetness = params.get('wet') !== null ? Number(params.get('wet')) : 0.42;
let snowRate = params.get('snow') !== null ? Number(params.get('snow')) : 0.12;
let simTime = 0;
let carRolled = 0;
let lastWheelWorld: [number, number][] = [];
let lastStepIndex = -1;
let seededInitial = false;
let boatPhase = 0;
let blastCount = 0;

function seedShowcaseMarks(): void {
  if (!ground || seededInitial) return;
  seededInitial = true;
  // Initialize window BEFORE queuing initial stamps so `clearAll()` never wipes them!
  ground.update(0, controls.target.x, controls.target.z, { wetness, snowRate, waveFrontZ: 8.5, waveActive: false });
  // Boat keel drag running up out of the lapping wave onto the Sand lane
  ground.stamp({ shape: 'hull', ax: -25.1, az: 9.8, bx: -24.2, bz: 1.6, width: 0.68, depth: 0.95, rim: 1.0, expose: 0.65, wet: 0.55 });
  // Dragged crate skid gouge across Gravel
  ground.stamp({ shape: 'body', ax: 19.2, az: -1.6, bx: 22.2, bz: -2.5, width: 0.54, depth: 0.9, rim: 1.05, expose: 0.68 });
  // Slumped falling body depression on Mud
  ground.stamp({ shape: 'body', ax: -12.0, az: -3.8, bx: -11.4, bz: -3.1, width: 0.28, depth: 0.92, rim: 1.0, expose: 0.7 });
  ground.stamp({ shape: 'body', ax: -12.3, az: -3.2, bx: -11.1, bz: -3.6, width: 0.14, depth: 0.75, rim: 0.9, expose: 0.65 });
  // Staged blast crater near Snow/Mud border
  ground.stamp({ shape: 'blast', ax: 2.2, az: -6.2, bx: 2.2, bz: -6.2, width: 1.65, depth: 1.0, rim: 1.15, expose: 0.96, phase: 3.1 });
  // Pre-roll a sweeping S-curve tire pass + walker footprints so initial standing frame is already rich!
  const carPrev: [number, number][] = [];
  for (let i = 0; i <= 48; i++) {
    const u = i / 48;
    const cx = driveMode === 'scroll' ? -12 + Math.sin(u * Math.PI * 2.2) * 16 : -26 + u * 52;
    const cz = driveMode === 'scroll' ? -24 + u * 26 : Math.sin(u * Math.PI * 2.0) * 5.2 + 0.5;
    const dx = driveMode === 'scroll' ? Math.cos(u * Math.PI * 2.2) * 16 * Math.PI * 2.2 : 52;
    const dz = driveMode === 'scroll' ? 26 : Math.cos(u * Math.PI * 2.0) * 5.2 * Math.PI * 2.0;
    const yaw = Math.atan2(dx, dz);
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    wheelOffsets.forEach(([ox, oz], wi) => {
      const wx = cx + ox * cosY + oz * sinY;
      const wz = cz - ox * sinY + oz * cosY;
      if (carPrev[wi]) {
        ground.stamp({
          shape: 'tire',
          ax: carPrev[wi][0], az: carPrev[wi][1],
          bx: wx, bz: wz,
          width: 0.16,
          depth: 0.92,
          rim: 0.95,
          expose: 0.65,
          phase: i * 0.6,
          slip: Math.abs(Math.sin(u * Math.PI * 4)) * 0.45,
        });
      }
      carPrev[wi] = [wx, wz];
    });
  }
  // Flush the pre-rolled S-curve tire batch FIRST so the dedicated bootprints never hit `maxStamps` queue cap!
  ground.update(0, controls.target.x, controls.target.z, { wetness, snowRate, waveFrontZ: 8.5, waveActive: false });
  // Dedicated clear line of crisp left/right bootprints in pristine snow (z = 6.5, away from the tire S-curve!).
  for (let i = 0; i < 12; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const fx = -5.4 + i * 0.62;
    const fz = 6.5 + side * 0.17;
    ground.stamp({
      shape: 'foot',
      ax: fx, az: fz,
      bx: fx + 0.25, bz: fz + side * 0.04,
      width: 0.12,
      depth: 1.0,
      rim: 1.12,
      expose: 0.72,
      phase: side,
    });
  }
  // Pre-stamp crisp left/right bootprints walking across all 5 lanes
  for (let i = 0; i < 36; i++) {
    const wx = -24 + i * 1.35;
    const wz = -2.2 + Math.sin(i * 0.24) * 1.8;
    const side = i % 2 === 0 ? -1 : 1;
    const heading = Math.atan2(1.35, Math.cos(i * 0.24) * 1.8 * 0.24);
    const fdx = Math.sin(heading), fdz = Math.cos(heading);
    const rx = fdz, rz = -fdx;
    const fx = wx + rx * side * 0.16;
    const fz = wz + rz * side * 0.16;
    ground.stamp({
      shape: 'foot',
      ax: fx, az: fz,
      bx: fx + fdx * 0.2, bz: fz + fdz * 0.2,
      width: 0.088,
      depth: 0.92,
      rim: 0.88,
      expose: 0.64,
      phase: side,
    });
  }
}

function triggerBlast(bx = 2.2 + Math.sin(blastCount * 2.1) * 8, bz = -4.5 + Math.cos(blastCount * 1.7) * 4): void {
  blastCount++;
  ground?.stamp({
    shape: 'blast',
    ax: bx, az: bz, bx, bz,
    width: 1.5 + (blastCount % 3) * 0.25,
    depth: 1.0,
    rim: 1.15,
    expose: 0.96,
    phase: blastCount * 1.7,
  });
}

let activeCam: CamPreset = initialCam;
const applyCamPreset = (preset: CamPreset) => {
  activeCam = preset;
  if (preset === 'stand') {
    camera.position.set(-14.2, 1.72, 9.2);
    controls.target.set(-1.5, 0.25, -2.5);
  } else if (preset === 'overview') {
    camera.position.set(0, 22, 30);
    controls.target.set(0, 0, -2.5);
  } else if (preset === 'closeup') {
    camera.position.set(-8.6, 1.12, 4.4);
    controls.target.set(-11.8, 0.0, -1.8);
  } else if (preset === 'boots') {
    camera.position.set(-2.6, 1.35, 8.9);
    controls.target.set(-2.1, 0.0, 6.4);
  }
  controls.update();
};
applyCamPreset(initialCam);

// ---- Car & Walker kinematics
const carPos = new THREE.Vector3();
let carYaw = Math.PI * 0.5;
let carSteer = 0;

function stepActors(dt: number): void {
  simTime += dt;
  const waveZ = 6.2 + Math.sin(simTime * 0.85) * 4.4;
  uWaveZ.value = waveZ;
  waveMesh.position.z = waveZ + 13;
  // Boat shifts slightly with lapping surge
  boatPhase += dt;
  skiff.position.z = 2.6 + Math.sin(boatPhase * 0.85) * 0.10;

  // Update snow points
  const sArr = snowGeo.getAttribute('position') as THREE.BufferAttribute;
  snowPoints.visible = snowRate > 0.02;
  snowMat.opacity = Math.min(0.85, 0.3 + snowRate * 0.65);
  for (let i = 0; i < snowCount; i++) {
    let py = sArr.getY(i) - dt * (1.2 + snowRate * 2.2);
    let px = sArr.getX(i) + dt * 0.25;
    if (py < 0.05) { py = 8.8; px = (Math.random() - 0.5) * 14; }
    sArr.setXYZ(i, px, py, sArr.getZ(i));
  }
  sArr.needsUpdate = true;

  // Car path
  let cx: number, cz: number, vx: number, vz: number;
  if (driveMode === 'scroll') {
    const speed = 7.2;
    const zStart = -28 + simTime * speed;
    cz = ((zStart + 50) % 100) - 50;
    cx = Math.sin(cz * 0.09) * 20;
    vx = Math.cos(cz * 0.09) * 20 * 0.09 * speed;
    vz = speed;
  } else {
    const w = 0.24;
    const t = simTime * w + 0.35;
    cx = Math.sin(t) * 25.5;
    cz = Math.sin(t * 2.0) * 5.6 + 0.5;
    vx = Math.cos(t) * 25.5 * w;
    vz = Math.cos(t * 2.0) * 11.2 * w;
  }
  const speed = Math.hypot(vx, vz);
  const nextYaw = Math.atan2(vx, vz);
  let yawRate = nextYaw - carYaw;
  while (yawRate > Math.PI) yawRate -= Math.PI * 2;
  while (yawRate < -Math.PI) yawRate += Math.PI * 2;
  carYaw = nextYaw;
  carSteer = THREE.MathUtils.clamp(yawRate / Math.max(dt, 1e-3) * 0.55, -0.52, 0.52);
  carPos.set(cx, 0, cz);
  car.position.set(cx, -0.025, cz);
  car.rotation.y = carYaw;
  carRolled += speed * dt;

  const cosY = Math.cos(carYaw), sinY = Math.sin(carYaw);
  const slip = Math.min(1, Math.abs(carSteer) * 1.45 + (speed > 6 ? 0.16 : 0));
  const nextWheelWorld: [number, number][] = [];
  wheelOffsets.forEach(([ox, oz, isFront], i) => {
    wheelPivots[i].rotation.y = isFront ? carSteer : 0;
    wheelSpins[i].rotation.x = carRolled / WHEEL_R;
    const wx = cx + ox * cosY + oz * sinY;
    const wz = cz - ox * sinY + oz * cosY;
    nextWheelWorld.push([wx, wz]);
    if (ground && lastWheelWorld[i]) {
      const dist = Math.hypot(wx - lastWheelWorld[i][0], wz - lastWheelWorld[i][1]);
      if (dist > 0.04 && dist < 8.0) {
        ground.stamp({
          shape: 'tire',
          ax: lastWheelWorld[i][0], az: lastWheelWorld[i][1],
          bx: wx, bz: wz,
          width: 0.16,
          depth: 0.94,
          rim: 0.96,
          expose: 0.65,
          phase: carRolled,
          slip,
        });
      }
    }
  });
  lastWheelWorld = nextWheelWorld;

  // Walker strides back and forth across all 5 lanes (leaving alternating left/right bootprints)
  const wt = simTime * 0.12 + 0.15;
  const px = Math.sin(wt) * 24.5;
  const pz = -2.2 + Math.cos(wt * 2.0) * 1.9;
  const pvx = Math.cos(wt) * 24.5 * 0.12;
  const pvz = -Math.sin(wt * 2.0) * 3.8 * 0.12;
  const pYaw = Math.atan2(pvx, pvz);
  walker.position.set(px, 0, pz);
  walker.rotation.y = pYaw;
  const gait = simTime * 5.2;
  const swing = Math.sin(gait) * 0.52;
  legL.rotation.x = swing;
  legR.rotation.x = -swing;
  armL.rotation.x = -swing * 0.72;
  armR.rotation.x = swing * 0.72;

  const stepIdx = Math.floor((gait + Math.PI * 0.5) / Math.PI);
  if (ground && stepIdx !== lastStepIndex) {
    lastStepIndex = stepIdx;
    const side = stepIdx % 2 === 0 ? -1 : 1;
    const fdx = Math.sin(pYaw), fdz = Math.cos(pYaw);
    const rx = fdz, rz = -fdx;
    const fx = px + rx * side * 0.15;
    const fz = pz + rz * side * 0.15;
    ground.stamp({
      shape: 'foot',
      ax: fx, az: fz,
      bx: fx + fdx * 0.22, bz: fz + fdz * 0.22,
      width: 0.088,
      depth: 0.94,
      rim: 0.9,
      expose: 0.65,
      phase: side,
    });
  }

  // Follow camera when in `chase` or `scroll`
  if (activeCam === 'chase' || activeCam === 'scroll') {
    const back = activeCam === 'scroll' ? 9.5 : 8.4;
    const height = activeCam === 'scroll' ? 3.2 : 2.55;
    camera.position.set(cx - sinY * back + cosY * 1.1, height, cz - cosY * back - sinY * 1.1);
    controls.target.set(cx + sinY * 2.2, 0.7, cz + cosY * 2.2);
  }

  // Update reacting ground window centered on camera target (snapped to texel grid inside module!)
  if (ground) {
    ground.update(dt, controls.target.x, controls.target.z, { wetness, snowRate, waveFrontZ: waveZ, waveActive: true });
    sun.position.set(controls.target.x + sunDir.x * 55, sunDir.y * 55, controls.target.z + sunDir.z * 55);
    sun.target.position.set(controls.target.x, 0, controls.target.z);
  }
}

// ---- Lab controls UI
const lab = createLab('reacting-ground', [
  { kind: 'section', label: 'Camera' },
  {
    kind: 'buttons',
    buttons: [
      { id: 'stand', label: 'Standing', onClick: () => applyCamPreset('stand') },
      { id: 'chase', label: 'Behind car', onClick: () => applyCamPreset('chase') },
      { id: 'overview', label: 'Overview', onClick: () => applyCamPreset('overview') },
      { id: 'closeup', label: 'Close-up', onClick: () => applyCamPreset('closeup') },
      { id: 'boots', label: 'Bootprints', onClick: () => applyCamPreset('boots') },
    ],
  },
  { kind: 'section', label: 'Ground & Weather' },
  { kind: 'slider', id: 'wet', label: 'Wetness / pools', min: 0, max: 1, step: 0.02, value: wetness, onInput: (v) => { wetness = v; } },
  { kind: 'slider', id: 'snow', label: 'Snowfall refill', min: 0, max: 1, step: 0.02, value: snowRate, onInput: (v) => { snowRate = v; } },
  {
    kind: 'buttons',
    buttons: [
      { id: 'blast', label: 'Blast crater', onClick: () => triggerBlast() },
      { id: 'clear', label: 'Clear tracks', onClick: () => ground?.clear() },
    ],
  },
], { tier });
lab.setBackend(info.backendName);

bindViewportResize(renderer.domElement, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});

await load.step('shaders');

let frameCount = 0;
let lastMs = performance.now();
let lastFrameDraws = 0;
let lastFrameTris = 0;
const animate = () => {
  const now = performance.now();
  const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) * 0.001));
  lastMs = now;
  seedShowcaseMarks();
  stepActors(dt);
  controls.update();
  // Explicitly reset render info right before main render; in r186 WebGPURenderer, `info.render.calls`
  // sums EVERY render-pass draw call since the last `reset()`, including shadows if `autoReset=false`.
  const prevAutoReset = renderer.info.autoReset;
  renderer.info.autoReset = false;
  renderer.info.reset();
  gpuTimer.begin('main');
  renderer.render(scene, camera);
  gpuTimer.end();
  gpuTimer.poll();
  lastFrameDraws = renderer.info.render.drawCalls ?? renderer.info.render.calls;
  lastFrameTris = renderer.info.render.triangles;
  renderer.info.autoReset = prevAutoReset;
  frameCount++;
  lab.setStats(
    `${info.backendName} · ${ground ? `${ground.resolution}² ${(ground.stats.rtBytes / 1048576).toFixed(0)} MB` : 'OFF'} · ` +
    `draws ${lastFrameDraws} · tris ${(lastFrameTris / 1000).toFixed(1)}k · gpu ${gpuTimer.total.toFixed(2)} ms · stamps ${ground?.stats.stampsThisFrame ?? 0}`,
  );
  requestAnimationFrame(animate);
};
renderer.render(scene, camera);
lab.apply();
load.done();
requestAnimationFrame(animate);

// Debug / benchmark hook
Object.assign(window, {
  rg: {
    camera,
    controls,
    scene,
    renderer,
    ground,
    backend: info.backendName,
    tier,
    get frameCount() { return frameCount; },
    get stats() { return ground?.stats ?? null; },
    get carPos() { return [carPos.x, carPos.z]; },
    get gpuSamples() { return [...gpuSamples]; },
    get gpuMedian() {
      if (!gpuSamples.length) return 0;
      const s = [...gpuSamples].sort((a, b) => a - b);
      return s[Math.floor(s.length * 0.5)];
    },
    get draws() { return lastFrameDraws; },
    get tris() { return lastFrameTris; },
    get rawInfoCalls() { return renderer.info.render.calls; },
    clearSamples() { gpuSamples.length = 0; },
    setCam(preset: CamPreset) { applyCamPreset(preset); },
    setWetness(v: number) { wetness = v; },
    setSnow(v: number) { snowRate = v; },
    triggerBlast,
    stepFrames(n: number, dt = 0.033) {
      for (let i = 0; i < n; i++) stepActors(dt);
    },
  },
});
