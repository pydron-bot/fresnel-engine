/**
 * Job 156 demo: Windows to elsewhere (`examples/features/portals/`).
 *
 * Screen-size-budgeted live views across TWO distinct 3D worlds:
 *   - **World A (`snowScene`)**: Snowy alpine pass with peaks, snow pines, falling snow & passing red coupe
 *   - **World B (`beachScene`)**: Sunlit tropical beach with palms, turquoise surf & striped umbrella
 * Shows ALL three requested elements with zero cuts:
 *   1. **Walkable portal doorway** linking Snowy Pass ↔ Tropical Beach (screen-projected 3D parallax!)
 *   2. **Wall of 4 live CCTV security screens** updating round-robin in turn
 *   3. **Car cockpit with all 3 true live mirrors** (left, right, center rearview) showing traffic behind!
 */
import * as THREE from 'three/webgpu';
import { clamp, float, Fn, mix, positionWorld, pow, screenUV, texture, vec3, vec4 } from 'three/tsl';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { PortalSystem, reflectPointAcrossPlane, transformThroughDoor, type PortalEntry, type PortalTier } from '../../../src/experimental/portals';
import { buildVehicle } from '../../../src/experimental/vehicles';
import { buildHyperTextureLibrary } from '../../../src/webgpu/foliage/hyperTextures';
import { buildHyperSpeciesGeometry } from '../../../src/webgpu/foliage/hyperTrees';

const params = new URLSearchParams(location.search);
let tier: PortalTier = params.get('tier') === 'phone' ? 'phone' : 'high';
let liveMode = params.get('live') !== '0';
let currentWorld: 'snow' | 'beach' = params.get('world') === 'beach' ? 'beach' : 'snow';
let currentView: 'door' | 'mirrors' | 'cctv' = params.get('view') === 'mirrors' ? 'mirrors' : params.get('view') === 'cctv' ? 'cctv' : 'door';

const renderer = new THREE.WebGPURenderer({ antialias: tier !== 'phone', powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier === 'phone' ? 1.5 : 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
document.body.appendChild(renderer.domElement);
await renderer.init();

const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.2, 220);
camera.position.set(0.8, 2.0, 5.2);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.target.set(0.4, 1.5, -2.5);
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 1.5;
controls.maxDistance = 30;
controls.update();

const DOOR_POS: [number, number, number] = [-1.1, 0, -2.6];

function makeSkyDome(horizonHex: [number, number, number], zenithHex: [number, number, number]): THREE.Mesh {
  const m = new THREE.MeshBasicNodeMaterial();
  m.side = THREE.BackSide; m.depthWrite = false; m.lights = false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (m as any).colorNode = Fn(() => {
    const h = positionWorld.y.div(65.0).clamp(0.0, 1.0);
    return vec4(mix(vec3(...horizonHex), vec3(...zenithHex), pow(h, float(0.6))), 1.0);
  })();
  return new THREE.Mesh(new THREE.SphereGeometry(110, 20, 12), m);
}

// ── WORLD A: Snowy Alpine Pass ──
const snowScene = new THREE.Scene();
snowScene.background = new THREE.Color(0xb6cde3);
snowScene.fog = new THREE.Fog(0xcadced, 24, 95);
snowScene.add(makeSkyDome([0.82, 0.89, 0.96], [0.24, 0.44, 0.72]));
snowScene.add(new THREE.HemisphereLight(0xdbeafe, 0x64748b, 1.15));
const snowSun = new THREE.DirectionalLight(0xfff7ed, 2.4);
snowSun.position.set(16, 22, 14);
snowScene.add(snowSun);

const snowGround = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), new THREE.MeshStandardMaterial({ color: 0xeef4fb, roughness: 0.86 }));
snowGround.rotation.x = -Math.PI / 2;
snowScene.add(snowGround);
// Snowy mountain asphalt road passing behind the viewer (so car mirrors see traffic!)
const snowRoad = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 110), new THREE.MeshStandardMaterial({ color: 0x384152, roughness: 0.76 }));
snowRoad.rotation.x = -Math.PI / 2; snowRoad.position.set(0, 0.02, 18);
snowScene.add(snowRoad);
const dashMat = new THREE.MeshBasicMaterial({ color: 0xe5c158 });
for (let z = -22; z <= 58; z += 6) {
  const d = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 2.6), dashMat);
  d.rotation.x = -Math.PI / 2; d.position.set(0, 0.03, z);
  snowScene.add(d);
}

// Towering snow-capped peaks ringing the pass (multi-faceted craggy alpine ridges!)
const rockMat = new THREE.MeshStandardMaterial({ color: 0x56677c, roughness: 0.92, flatShading: true });
const capMat = new THREE.MeshStandardMaterial({ color: 0xf4f8fd, roughness: 0.85, flatShading: true });
for (const [px, pz, r, h] of [
  [-22, -32, 16, 22], [18, -36, 20, 28], [-28, 12, 17, 20], [26, 16, 16, 21],
  [-8, 38, 21, 25], [16, 42, 15, 19], [0, -48, 26, 30],
]) {
  const mGeo = new THREE.ConeGeometry(r, h, 11, 3);
  const pos = mGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
    if (vy < h * 0.45 && vy > -h * 0.48) {
      const n = 1 + 0.14 * Math.sin(vx * 0.27 + pz) * Math.cos(vz * 0.29 + px);
      pos.setX(i, vx * n); pos.setZ(i, vz * n);
    }
  }
  mGeo.computeVertexNormals();
  const m = new THREE.Mesh(mGeo, rockMat);
  m.position.set(px, h * 0.5 - 1, pz); snowScene.add(m);
  const c = new THREE.Mesh(new THREE.ConeGeometry(r * 0.50, h * 0.44, 11), capMat);
  c.position.set(px, h * 0.74 - 1, pz); snowScene.add(c);
}

// Real engine spruce trees (`buildHyperSpeciesGeometry`) + warm brick guardhouse beside the CCTV wall!
const hyperLib = buildHyperTextureLibrary(tier === 'phone' ? 128 : 256, tier === 'phone' ? 128 : 256);
const spruceSpec = buildHyperSpeciesGeometry('spruce', 0);
const spruceLod = spruceSpec.lod[tier === 'phone' ? 2 : 1];
const spruceMat = new THREE.MeshStandardMaterial({
  map: hyperLib.foliageAtlas.albedo, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.84,
});
for (const [tx, tz, sc, ry] of [
  [-7.5, -6, 1.0, 0.2], [8.5, -7, 1.12, 1.4], [-9, 8, 0.95, 2.5], [9.5, 10, 1.18, 0.7],
  [-6.8, 18, 1.05, 3.1], [7.2, 22, 0.98, 2.1], [-10, 28, 1.15, 0.9], [10, 30, 1.02, 4.0],
  [-4.5, -14, 1.08, 1.8], [6, -15, 1.0, 0.4],
]) {
  const tree = new THREE.Mesh(spruceLod, spruceMat);
  tree.position.set(tx, 0, tz); tree.scale.setScalar(sc); tree.rotation.y = ry;
  snowScene.add(tree);
}
// Roadside wooden guardhouse & timber fence posts framing the doorway and CCTV wall
const boothTexC = document.createElement('canvas'); boothTexC.width = 256; boothTexC.height = 256;
const bg = boothTexC.getContext('2d')!;
bg.fillStyle = '#5c402c'; bg.fillRect(0, 0, 256, 256);
bg.fillStyle = '#472f20'; for (let y = 0; y < 256; y += 22) bg.fillRect(0, y, 256, 3);
bg.fillStyle = '#fbbf24'; bg.fillRect(72, 68, 112, 86);
bg.strokeStyle = '#2d1c12'; bg.lineWidth = 8; bg.strokeRect(72, 68, 112, 86);
const boothTex = new THREE.CanvasTexture(boothTexC); boothTex.colorSpace = THREE.SRGBColorSpace;
const guardhouse = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.9, 3.2), new THREE.MeshStandardMaterial({ map: boothTex, roughness: 0.82 }));
guardhouse.position.set(-4.35, 1.45, -3.4); snowScene.add(guardhouse);
const ghRoof = new THREE.Mesh(new THREE.ConeGeometry(2.85, 1.35, 4), capMat);
ghRoof.rotation.y = Math.PI / 4; ghRoof.position.set(-4.35, 3.52, -3.4); snowScene.add(ghRoof);

// Falling snow particles
const snowGeo = new THREE.BufferGeometry();
const snowPts = new Float32Array(320 * 3);
for (let i = 0; i < 320; i++) {
  snowPts[i * 3 + 0] = (Math.sin(i * 12.9898) * 43758.5 % 1) * 28;
  snowPts[i * 3 + 1] = ((i * 0.37) % 12) + 0.5;
  snowPts[i * 3 + 2] = ((i * 1.13) % 44) - 18;
}
snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPts, 3));
const snowFlakes = new THREE.Points(snowGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.14 }));
snowScene.add(snowFlakes);

// Moving red curved spline coupe behind the car cockpit so ALL 3 mirrors show live motion!
const coupeGen = buildVehicle('coupe', { paintHex: 0xc82b27, seed: 156 }, { look: 'realistic', lod: 'far' });
const coupeGeo = new THREE.BufferGeometry();
coupeGeo.setAttribute('position', new THREE.BufferAttribute(coupeGen.body.positions, 3));
coupeGeo.setAttribute('normal', new THREE.BufferAttribute(coupeGen.body.normals, 3));
coupeGeo.setAttribute('color', new THREE.BufferAttribute(coupeGen.body.colors, 3));
coupeGeo.setIndex(new THREE.BufferAttribute(coupeGen.body.indices, 1));
const chaseCoupe = new THREE.Mesh(coupeGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.55 }));
chaseCoupe.position.set(1.6, 0.05, 19);
chaseCoupe.rotation.y = Math.PI;
snowScene.add(chaseCoupe);

// ── WORLD B: Sunny Tropical Beach ──
const beachScene = new THREE.Scene();
beachScene.background = new THREE.Color(0x5bb7f0);
beachScene.fog = new THREE.Fog(0xa2daf8, 28, 110);
beachScene.add(makeSkyDome([0.84, 0.94, 0.99], [0.10, 0.45, 0.88]));
beachScene.add(new THREE.HemisphereLight(0xfef9c3, 0xd4a96a, 1.15));
const beachSun = new THREE.DirectionalLight(0xfff1c1, 2.8);
beachSun.position.set(-14, 24, 10);
beachScene.add(beachSun);

const sand = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), new THREE.MeshStandardMaterial({ color: 0xecd29e, roughness: 0.94 }));
sand.rotation.x = -Math.PI / 2; beachScene.add(sand);
const oceanMat = new THREE.MeshPhysicalMaterial({ color: 0x0ea5a6, roughness: 0.12, metalness: 0.08, clearcoat: 0.9 });
const ocean = new THREE.Mesh(new THREE.PlaneGeometry(140, 80), oceanMat);
ocean.rotation.x = -Math.PI / 2; ocean.position.set(0, 0.05, -48);
beachScene.add(ocean);
const foam = new THREE.Mesh(new THREE.PlaneGeometry(140, 1.8), new THREE.MeshBasicMaterial({ color: 0xe8fbff, transparent: true, opacity: 0.72 }));
foam.rotation.x = -Math.PI / 2; foam.position.set(0, 0.07, -8.5);
beachScene.add(foam);

// Swaying palm trees framing the doorway into the beach!
const palms: THREE.Group[] = [];
const palmTrunkMat = new THREE.MeshStandardMaterial({ color: 0x8b6745, roughness: 0.92 });
const frondMat = new THREE.MeshStandardMaterial({ color: 0x2e8b3c, roughness: 0.68, side: THREE.DoubleSide });
for (const [px, pz, tilt] of [[-4.2, -9.2, 0.22], [1.4, -10.5, -0.20], [5.8, -8.8, 0.15], [-6.5, -13.5, -0.18]]) {
  const pg = new THREE.Group();
  pg.position.set(px, 0, pz);
  pg.rotation.z = tilt;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 5.2, 7), palmTrunkMat);
  stem.position.y = 2.6; pg.add(stem);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const frond = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 0.55), frondMat);
    frond.position.set(Math.cos(a) * 1.25, 5.15, Math.sin(a) * 1.25);
    frond.rotation.order = 'YXZ';
    frond.rotation.y = -a;
    frond.rotation.z = -0.35;
    pg.add(frond);
  }
  beachScene.add(pg);
  palms.push(pg);
}

// Vibrant red beach umbrella on the sand
const umbPole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.3, 8), new THREE.MeshStandardMaterial({ color: 0xe2e8f0 }));
umbPole.position.set(-0.3, 1.15, -7.2); beachScene.add(umbPole);
const umbCap = new THREE.Mesh(new THREE.ConeGeometry(1.65, 0.55, 8), new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.72 }));
umbCap.position.set(-0.3, 2.35, -7.2); beachScene.add(umbCap);

// ── SHARED PORTAL SYSTEM (8 live views: 1 doorway + 4 CCTV + 3 car mirrors!) ──
const portals = new PortalSystem(tier);

// Placeholder dark texture before first render
const blankData = new Uint8Array([14, 24, 38, 255]);
const blankTex = new THREE.DataTexture(blankData, 1, 1, THREE.RGBAFormat);
blankTex.needsUpdate = true;

// 1. Walkable Portal Doorway (present in BOTH worlds!)
const doorTexNode = texture(blankTex);
const doorMat = new THREE.MeshBasicNodeMaterial();
doorMat.lights = false;
doorMat.side = THREE.DoubleSide;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(doorMat as any).colorNode = Fn(() => {
  // Screen-space UV projection gives REAL 3D parallax window into the other world!
  const sUv = clamp(screenUV, float(0.002), float(0.998));
  return doorTexNode.sample(sUv);
})();

const doorFrames: THREE.Group[] = [];
const doorPanes: THREE.Mesh[] = [];
for (const [hostScene, frameColor] of [[snowScene, 0x38bdf8], [beachScene, 0xfbbf24]] as [THREE.Scene, number][]) {
  const grp = new THREE.Group();
  grp.position.set(...DOOR_POS);
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 3.0), doorMat);
  pane.position.set(0, 1.5, 0);
  grp.add(pane);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.48, metalness: 0.5 });
  const glowMat = new THREE.MeshBasicMaterial({ color: frameColor });
  for (const sx of [-1.18, 1.18]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.2, 0.28), postMat);
    post.position.set(sx, 1.6, 0); grp.add(post);
    const rim = new THREE.Mesh(new THREE.BoxGeometry(0.06, 3.08, 0.30), glowMat);
    rim.position.set(sx * 0.94, 1.54, 0); grp.add(rim);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.22, 0.32), postMat);
  lintel.position.set(0, 3.12, 0); grp.add(lintel);
  const lRim = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.06, 0.34), glowMat);
  lRim.position.set(0, 3.01, 0); grp.add(lRim);
  hostScene.add(grp);
  doorFrames.push(grp);
  doorPanes.push(pane);
}

// 2. Wall of 4 Live Security Camera Screens (inside Snow Pass right of the doorway!)
const cctvWall = new THREE.Group();
cctvWall.position.set(2.35, 1.75, -2.95);
cctvWall.rotation.y = -0.34;
snowScene.add(cctvWall);
const backing = new THREE.Mesh(new THREE.BoxGeometry(3.85, 2.38, 0.16), new THREE.MeshStandardMaterial({ color: 0x151b26, roughness: 0.6, metalness: 0.4 }));
cctvWall.add(backing);
const recDotMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
const cctvMats: THREE.MeshBasicMaterial[] = [];
const cctvPos: [number, number][] = [[-0.92, 0.56], [0.92, 0.56], [-0.92, -0.56], [0.92, -0.56]];
for (let i = 0; i < 4; i++) {
  const m = new THREE.MeshBasicMaterial({ map: blankTex, side: THREE.DoubleSide });
  cctvMats.push(m);
  const g = new THREE.PlaneGeometry(1.66, 0.94);
  // Three.js WebGPU RenderTarget UV.y = 0 at TOP -> flip V attribute so CCTV feeds are right-side up!
  const uvs = g.attributes.uv as THREE.BufferAttribute;
  for (let k = 0; k < uvs.count; k++) uvs.setY(k, 1 - uvs.getY(k));
  const scr = new THREE.Mesh(g, m);
  scr.position.set(cctvPos[i][0], cctvPos[i][1], 0.09);
  cctvWall.add(scr);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.04, 10), recDotMat);
  dot.position.set(cctvPos[i][0] + 0.72, cctvPos[i][1] + 0.36, 0.095);
  cctvWall.add(dot);
}

// 3. Car Interior Cockpit with ALL 3 Live Rear-Facing Mirrors (`z = 9.0` facing `-Z` down the pass!)
const carCockpit = new THREE.Group();
carCockpit.position.set(-0.35, 0.0, 9.2);
snowScene.add(carCockpit);
const dashMatMesh = new THREE.MeshStandardMaterial({ color: 0x181f2a, roughness: 0.75 });
const dash = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.68, 0.72), dashMatMesh);
dash.position.set(0, 0.92, -0.78); carCockpit.add(dash);
const hood = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.16, 1.5), new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.28, metalness: 0.55 }));
hood.position.set(0, 0.98, -1.85); carCockpit.add(hood);
for (const sx of [-1.04, 1.04]) {
  const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.95, 0.12), dashMatMesh);
  pillar.position.set(sx, 1.58, -0.62); pillar.rotation.z = sx * -0.18; carCockpit.add(pillar);
}
const mirrorMats = [
  new THREE.MeshBasicMaterial({ map: blankTex, side: THREE.DoubleSide }), // left wing mirror
  new THREE.MeshBasicMaterial({ map: blankTex, side: THREE.DoubleSide }), // right wing mirror
  new THREE.MeshBasicMaterial({ map: blankTex, side: THREE.DoubleSide }), // center rearview mirror
];
const mirrorDefs: { pos: [number, number, number]; sz: [number, number]; rotY: number }[] = [
  { pos: [-1.18, 1.24, -0.58], sz: [0.46, 0.28], rotY: 0.22 },
  { pos: [1.18, 1.24, -0.58], sz: [0.46, 0.28], rotY: -0.22 },
  { pos: [0.0, 1.78, -0.45], sz: [0.68, 0.24], rotY: 0.0 },
];
const mirrorMeshes: THREE.Mesh[] = [];
mirrorDefs.forEach((d, i) => {
  const frame = new THREE.Mesh(new THREE.BoxGeometry(d.sz[0] + 0.05, d.sz[1] + 0.05, 0.05), dashMatMesh);
  frame.position.set(...d.pos); frame.rotation.y = d.rotY; carCockpit.add(frame);
  const g = new THREE.PlaneGeometry(d.sz[0], d.sz[1]);
  // Remap UVs (flip U for mirror reflection + flip V for WebGPU RT) without inverting winding!
  const uvs = g.attributes.uv as THREE.BufferAttribute;
  for (let k = 0; k < uvs.count; k++) uvs.setXY(k, 1 - uvs.getX(k), 1 - uvs.getY(k));
  const scr = new THREE.Mesh(g, mirrorMats[i]);
  scr.position.set(d.pos[0], d.pos[1], d.pos[2] + 0.032);
  scr.rotation.y = d.rotY;
  carCockpit.add(scr);
  mirrorMeshes.push(scr);
});

// ── Virtual Cameras for all 8 Budgeted Portal Views ──
const doorCam = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.2, 180);
const cctvCams = [
  new THREE.PerspectiveCamera(54, 16 / 9, 0.2, 180),
  new THREE.PerspectiveCamera(50, 16 / 9, 0.2, 180),
  new THREE.PerspectiveCamera(54, 16 / 9, 0.2, 180),
  new THREE.PerspectiveCamera(58, 16 / 9, 0.2, 180),
];
cctvCams[0].position.set(-10, 5.5, 4); cctvCams[0].lookAt(0, 1.5, -14);
cctvCams[1].position.set(-1.5, 2.2, 26); cctvCams[1].lookAt(1.5, 1.0, 14);
cctvCams[2].position.set(5.5, 4.2, 2.0); cctvCams[2].lookAt(-1.0, 1.5, -10.5);
cctvCams[3].position.set(0.5, 8.5, 6.0); cctvCams[3].lookAt(-0.5, 1.2, -3.0);

const mirrorCams = mirrorDefs.map(() => new THREE.PerspectiveCamera(48, 1.6, 0.2, 140));

// ── View & World Controls ──
const btnLive = document.getElementById('btnLive') as HTMLButtonElement;
const btnTier = document.getElementById('btnTier') as HTMLButtonElement;
const btnStep = document.getElementById('btnStep') as HTMLButtonElement;
const statsEl = document.getElementById('stats') as HTMLDivElement;

function applyView(v: 'door' | 'mirrors' | 'cctv'): void {
  currentView = v;
  if (v === 'mirrors') {
    currentWorld = 'snow';
    camera.position.set(-0.35, 1.50, 10.65);
    controls.target.set(-0.35, 1.44, 8.2);
  } else if (v === 'cctv') {
    currentWorld = 'snow';
    camera.position.set(1.75, 1.85, 1.35);
    controls.target.set(2.35, 1.72, -2.95);
  } else {
    camera.position.set(0.75, 1.95, 4.95);
    controls.target.set(0.25, 1.55, -2.6);
  }
  controls.update();
  document.querySelectorAll('[data-view]').forEach((el) => el.classList.toggle('on', (el as HTMLElement).dataset.view === v));
}

function stepThrough(): void {
  currentWorld = currentWorld === 'snow' ? 'beach' : 'snow';
  currentView = 'door';
  camera.position.set(currentWorld === 'beach' ? -0.4 : 0.75, 1.9, 4.4);
  controls.target.set(-1.1, 1.55, -2.6);
  controls.update();
  btnStep.textContent = currentWorld === 'snow' ? 'Step → Beach' : 'Step → Snow';
}

document.querySelectorAll('[data-view]').forEach((el) => {
  (el as HTMLButtonElement).onclick = () => applyView((el as HTMLElement).dataset.view as 'door' | 'mirrors' | 'cctv');
});
btnStep.onclick = stepThrough;
btnLive.onclick = () => { liveMode = !liveMode; btnLive.textContent = liveMode ? 'After: Live' : 'Before: Static'; btnLive.className = liveMode ? 'on' : ''; };
btnTier.onclick = () => {
  tier = tier === 'high' ? 'phone' : 'high';
  portals.setTier(tier);
  btnTier.textContent = tier === 'high' ? 'Tier: High (3/f)' : 'Tier: Phone (1/f)';
};
btnLive.textContent = liveMode ? 'After: Live' : 'Before: Static';
btnLive.className = liveMode ? 'on' : '';
btnTier.textContent = tier === 'high' ? 'Tier: High (3/f)' : 'Tier: Phone (1/f)';
applyView(currentView);
btnStep.textContent = currentWorld === 'snow' ? 'Step → Beach' : 'Step → Snow';

// ── Main Render Loop ──
let frames = 0;
let simT = 0;
let lastNow = performance.now();

function buildEntries(): PortalEntry[] {
  const otherScene = currentWorld === 'snow' ? beachScene : snowScene;
  // Exact 3D parallax doorway virtual camera!
  const pOut = transformThroughDoor([camera.position.x, camera.position.y, camera.position.z], DOOR_POS, DOOR_POS);
  doorCam.position.set(...pOut);
  doorCam.aspect = camera.aspect;
  doorCam.fov = camera.fov;
  doorCam.lookAt(controls.target.x, controls.target.y, controls.target.z);
  doorCam.updateProjectionMatrix();

  const entries: PortalEntry[] = [
    {
      desc: { id: 'door', kind: 'door', screenFraction: currentView === 'door' ? 0.44 : 0.08, distance: camera.position.distanceTo(new THREE.Vector3(...DOOR_POS)), visible: currentView !== 'mirrors', weight: 2.5 },
      scene: otherScene,
      camera: doorCam,
      hide: doorPanes,
      onTexture: (tex) => { doorTexNode.value = tex; },
    },
    {
      desc: { id: 'cctv1', kind: 'camera', screenFraction: currentView === 'cctv' ? 0.16 : 0.04, distance: 5.5, visible: currentWorld === 'snow' && currentView !== 'mirrors' },
      scene: snowScene, camera: cctvCams[0], hide: [cctvWall],
      onTexture: (tex) => { cctvMats[0].map = tex; cctvMats[0].needsUpdate = true; },
    },
    {
      desc: { id: 'cctv2', kind: 'camera', screenFraction: currentView === 'cctv' ? 0.16 : 0.04, distance: 5.5, visible: currentWorld === 'snow' && currentView !== 'mirrors' },
      scene: snowScene, camera: cctvCams[1], hide: [cctvWall],
      onTexture: (tex) => { cctvMats[1].map = tex; cctvMats[1].needsUpdate = true; },
    },
    {
      desc: { id: 'cctv3', kind: 'camera', screenFraction: currentView === 'cctv' ? 0.16 : 0.04, distance: 5.5, visible: currentWorld === 'snow' && currentView !== 'mirrors' },
      scene: beachScene, camera: cctvCams[2], hide: [cctvWall],
      onTexture: (tex) => { cctvMats[2].map = tex; cctvMats[2].needsUpdate = true; },
    },
    {
      desc: { id: 'cctv4', kind: 'camera', screenFraction: currentView === 'cctv' ? 0.16 : 0.04, distance: 5.5, visible: currentWorld === 'snow' && currentView !== 'mirrors' },
      scene: snowScene, camera: cctvCams[3], hide: [cctvWall],
      onTexture: (tex) => { cctvMats[3].map = tex; cctvMats[3].needsUpdate = true; },
    },
  ];

  // Car's 3 real planar mirrors!
  mirrorDefs.forEach((d, i) => {
    const mp: [number, number, number] = [carCockpit.position.x + d.pos[0], carCockpit.position.y + d.pos[1], carCockpit.position.z + d.pos[2]];
    const mn: [number, number, number] = [Math.sin(d.rotY), 0, Math.cos(d.rotY)];
    const rPos = reflectPointAcrossPlane([camera.position.x, camera.position.y, camera.position.z], mp, mn);
    mirrorCams[i].position.set(...mp);
    mirrorCams[i].lookAt(mp[0] + (mp[0] - rPos[0]) * 8, mp[1] - 0.15, mp[2] + 18);
    mirrorCams[i].updateProjectionMatrix();
    entries.push({
      desc: { id: `mirror${i}`, kind: 'mirror', screenFraction: currentView === 'mirrors' ? (i === 2 ? 0.11 : 0.07) : 0.0, distance: 1.5, visible: currentWorld === 'snow' && currentView === 'mirrors', weight: 1.8 },
      scene: snowScene,
      camera: mirrorCams[i],
      hide: [carCockpit],
      onTexture: (tex) => { mirrorMats[i].map = tex; mirrorMats[i].needsUpdate = true; },
    });
  });

  return entries;
}

function tick(): void {
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastNow) * 0.001);
  lastNow = now;
  simT += dt;

  // Live animated elements in BOTH worlds so mirrors, CCTV & doorway are visibly ALIVE!
  const posAttr = snowGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < 320; i++) {
    let y = posAttr.getY(i) - dt * 1.4;
    if (y < 0) y = 12;
    posAttr.setY(i, y);
  }
  posAttr.needsUpdate = true;

  chaseCoupe.position.z = 14 + ((simT * 4.5) % 24);
  palms.forEach((p, i) => { p.rotation.x = Math.sin(simT * 1.3 + i) * 0.06; });
  foam.position.z = -8.5 + Math.sin(simT * 1.6) * 0.65;
  recDotMat.color.setHex(Math.floor(simT * 2.2) % 2 === 0 ? 0xef4444 : 0x551818);

  controls.update();
  const entries = buildEntries();
  const vpMax = Math.max(window.innerWidth, window.innerHeight);
  const st = portals.renderAll(renderer, entries, vpMax, liveMode);
  renderer.render(currentWorld === 'snow' ? snowScene : beachScene, camera);
  frames++;

  if (frames % 8 === 0 || frames < 5) {
    const resStr = Object.entries(st.resolutions).filter(([k]) => currentView === 'mirrors' ? k.startsWith('mirror') : !k.startsWith('mirror')).map(([k, v]) => `${k}:${v}`).join(' ');
    statsEl.textContent =
      `world : ${currentWorld === 'snow' ? 'Snowy Pass' : 'Tropical Beach'} · ${liveMode ? 'Live' : 'Static'}\n` +
      `draws : ${st.drawnThisFrame}/${st.maxDrawsPerFrame} frame cap (${st.visibleViews} visible / ${st.totalViews} total)\n` +
      `sizes : ${resStr}`;
  }
  (window as unknown as Record<string, unknown>).__ptFrames = frames;
  requestAnimationFrame(tick);
}

window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
});

const win = window as unknown as Record<string, unknown>;
win.__ptSet = (opts: Partial<{ view: 'door' | 'mirrors' | 'cctv'; world: 'snow' | 'beach'; live: boolean; tier: PortalTier }>) => {
  if (opts.tier && opts.tier !== tier) { tier = opts.tier; portals.setTier(tier); btnTier.textContent = tier === 'high' ? 'Tier: High (3/f)' : 'Tier: Phone (1/f)'; }
  if (opts.live !== undefined) { liveMode = opts.live; btnLive.textContent = liveMode ? 'Live Budgeted' : 'Static (Before)'; btnLive.className = liveMode ? 'on' : ''; }
  if (opts.world) currentWorld = opts.world;
  if (opts.view) applyView(opts.view);
  btnStep.textContent = currentWorld === 'snow' ? 'Step → Beach' : 'Step → Snow';
};
win.__ptStats = () => ({ ...portals.lastStats, currentWorld, currentView, tier, liveMode });
win.__ptReady = true;
requestAnimationFrame(tick);
