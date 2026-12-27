/**
 * Feature trial: Baked light in parking garages and furnished rooms (Job 91 — `feat/baked-light`).
 *
 * Loads the deterministically baked binary `j91_garage_room.fblt` alongside `garage-room-scene.json`:
 *  1. 3-floor open-sided parking garage with sloped central ramp matching Studio's `garage.ts` layout & palette
 *     (`0x26706c` teal, `0xbebcb3` concrete, `0xffb529` amber rails, `0xffe2ad` ceiling strip lamps, parked cars).
 *  2. Furnished room with west window catching dusk sun, south doorway, red rug, timber table, teal east wall & pendant lamp.
 *
 * Dynamic moving car drives up the central ramp & out onto the apron; walking person crosses the red rug & out the
 * south doorway — both lit by the 3D solid-masked probe grid with painted-wall RGB color bleed and smooth perimeter
 * fade (no hard cutoff at ramps or doors!). Zero extra draw calls for lightmapped slabs/walls.
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';
import sceneSpecRaw from './garage-room-scene.json';

type FaceKey = 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz';
const spec = sceneSpecRaw as unknown as gpu.BakeSceneSpec;

const load = startLoading('baked-light', [STAGE.renderer, STAGE.assets, STAGE.scene, STAGE.shaders]);
await load.step('renderer');

const params = new URLSearchParams(location.search);
const tier = tierFromUrlOrDevice();
const phone = tier === 'phone';
type TimeMode = 'noon' | 'dusk' | 'night';
type ViewMode = 'garage' | 'ramp' | 'room';
const rawTime = params.get('time');
let timeMode: TimeMode = rawTime === 'dusk' || rawTime === 'night' ? rawTime : 'noon';
const rawView = params.get('view');
let viewMode: ViewMode = rawView === 'room' || rawView === 'ramp' ? rawView : 'garage';
let bakedOn = params.get('baked') !== 'off';
let blackout = params.get('blackout') === '1';
let showProbes = params.get('probes') === '1';
let carT = Number(params.get('carT') ?? '0.35');
let personZ = Number(params.get('personZ') ?? '0.0');
let animateActors = params.get('freeze') !== '1';

const info = await gpu.createGpuRenderer({
  forceWebGL: backendFromUrl() === 'webgl',
  trackTimestamp: true,
  onFatal: load.fail,
});
const renderer = info.renderer;
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, phone ? 1.25 : 1.0));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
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

await load.step('assets');
const fbltRes = await fetch('../../assets/baked/j91_garage_room.fblt');
if (!fbltRes.ok) throw new Error(`Failed to fetch j91_garage_room.fblt (${fbltRes.status})`);
const fbltBytes = new Uint8Array(await fbltRes.arrayBuffer());
const bakedData = gpu.decodeFblt(fbltBytes);
const atlasTex = gpu.createBakedAtlasTexture(bakedData);
const bakedUniforms = gpu.createBakedLightUniforms();
const roomGrid = bakedData.probeGrids.find((g) => g.id === 'room')!;
const garageGrid = bakedData.probeGrids.find((g) => g.id === 'garage')!;
const roomProbeTex = gpu.createBakedProbeTexture(roomGrid);
const garageProbeTex = gpu.createBakedProbeTexture(garageGrid);

await load.step('scene');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.15, 260);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

// ---- Dynamic sun + hemisphere (same directional light for BOTH baked OFF and ON!)
const sun = new THREE.DirectionalLight(0xfff0d6, 3.0);
sun.castShadow = true;
const shRes = phone ? 1024 : 2048;
sun.shadow.mapSize.set(shRes, shRes);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 140;
sun.shadow.camera.left = -56;
sun.shadow.camera.right = 56;
sun.shadow.camera.top = 38;
sun.shadow.camera.bottom = -38;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.015;
scene.add(sun);
scene.add(sun.target);

const hemi = new THREE.HemisphereLight(0x9ac0f0, 0x453b32, 0.65);
scene.add(hemi);

// ---- Build exact geometry from garage-room-scene.json with uv1 matching the baker rects
function makeFacePlane(box: gpu.BakeBox, key: FaceKey, rect: [number, number, number, number]): THREE.BufferGeometry {
  const [x0, y0, z0] = box.min;
  const [x1, y1, z1] = box.max;
  const [u0, v0, u1, v1] = gpu.insetUvRect(rect, bakedData.atlasWidth, bakedData.atlasHeight, 0.5);
  const eps = 0.003;
  let pos: number[];
  let norm: number[];
  if (key === 'px') {
    pos = [x1 + eps, y1, z1, x1 + eps, y1, z0, x1 + eps, y0, z1, x1 + eps, y0, z0];
    norm = [1, 0, 0];
  } else if (key === 'nx') {
    pos = [x0 - eps, y1, z0, x0 - eps, y1, z1, x0 - eps, y0, z0, x0 - eps, y0, z1];
    norm = [-1, 0, 0];
  } else if (key === 'py') {
    pos = [x0, y1 + eps, z0, x1, y1 + eps, z0, x0, y1 + eps, z1, x1, y1 + eps, z1];
    norm = [0, 1, 0];
  } else if (key === 'ny') {
    pos = [x0, y0 - eps, z1, x1, y0 - eps, z1, x0, y0 - eps, z0, x1, y0 - eps, z0];
    norm = [0, -1, 0];
  } else if (key === 'pz') {
    pos = [x0, y1, z1 + eps, x1, y1, z1 + eps, x0, y0, z1 + eps, x1, y0, z1 + eps];
    norm = [0, 0, 1];
  } else {
    pos = [x1, y1, z0 - eps, x0, y1, z0 - eps, x1, y0, z0 - eps, x0, y0, z0 - eps];
    norm = [0, 0, -1];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([...norm, ...norm, ...norm, ...norm], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  g.setAttribute('uv1', new THREE.Float32BufferAttribute([u0, v0, u1, v0, u0, v1, u1, v1], 2));
  g.setIndex([0, 2, 1, 1, 2, 3]);
  return g;
}

const roomGroup = new THREE.Group();
const garageGroup = new THREE.Group();
scene.add(roomGroup);
scene.add(garageGroup);

// Outside surround plane (never baked; verifies smooth perimeter fade past ramps/doors!)
const groundMat = new THREE.MeshStandardNodeMaterial({ color: 0x454c46, roughness: 0.94, metalness: 0.0 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240).rotateX(-Math.PI / 2), groundMat);
ground.position.y = -0.02;
ground.receiveShadow = true;
scene.add(ground);

for (const box of spec.boxes) {
  const sx = box.max[0] - box.min[0];
  const sy = box.max[1] - box.min[1];
  const sz = box.max[2] - box.min[2];
  const cx = (box.min[0] + box.max[0]) * 0.5;
  const cy = (box.min[1] + box.max[1]) * 0.5;
  const cz = (box.min[2] + box.max[2]) * 0.5;
  const hex = new THREE.Color(box.albedo[0], box.albedo[1], box.albedo[2]).getHex();
  const isRoom = box.id.startsWith('room');
  const grid = isRoom ? roomGrid : garageGrid;
  const probeTex = isRoom ? roomProbeTex : garageProbeTex;
  // Unbaked solid faces & parked cars read the 3D probe grid with smooth fadeMargin (no hard edges at ramps/doors!).
  const baseMat = new THREE.MeshStandardNodeMaterial({ color: hex, roughness: 0.84, metalness: box.id.includes('park_car') ? 0.35 : 0.04 });
  gpu.applyBakedProbeLight(baseMat, probeTex, grid, bakedUniforms, hex, {
    normalOffset: isRoom ? 0.4 : 0.75,
    minSkyFloor: isRoom ? 0.10 : 0.18,
    gain: isRoom ? 0.95 : 0.92,
    fadeMargin: isRoom ? 2.2 : 3.5,
    bleedStrength: 0.95,
  });
  const solidMesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), baseMat);
  solidMesh.position.set(cx, cy, cz);
  solidMesh.castShadow = box.occlude !== false && !box.id.includes('apron');
  solidMesh.receiveShadow = true;
  const target = isRoom ? roomGroup : garageGroup;
  target.add(solidMesh);

  if (box.faces) {
    for (const key of Object.keys(box.faces) as FaceKey[]) {
      const rect = box.faces[key];
      if (!rect) continue;
      const fm = new THREE.MeshStandardNodeMaterial({
        color: hex,
        roughness: 0.86,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      gpu.applyBakedLightEmissive(fm, atlasTex, hex, bakedUniforms, 1);
      const faceMesh = new THREE.Mesh(makeFacePlane(box, key, rect), fm);
      faceMesh.receiveShadow = true;
      target.add(faceMesh);
    }
  }
}

// ---- Sloped central ramps + amber guard rails matching Studio's `garage.ts` (lane = -4, half = 2.75, a = 8, h = 3.2)
const rampLen = 16;
const rampRise = 3.2;
const rampAngle = Math.atan2(rampRise, rampLen);
const rampHyp = Math.hypot(rampLen, rampRise);
const makeGarageProbeMat = (hex: number, rough = 0.72, metal = 0.05) => {
  const m = new THREE.MeshStandardNodeMaterial({ color: hex, roughness: rough, metalness: metal });
  gpu.applyBakedProbeLight(m, garageProbeTex, garageGrid, bakedUniforms, hex, {
    normalOffset: 0.55,
    minSkyFloor: 0.18,
    gain: 0.94,
    fadeMargin: 3.5,
    bleedStrength: 0.95,
    outsideSky: 0.55,
  });
  return m;
};
const rampMat = makeGarageProbeMat(0x84888a, 0.82);
const railMat = makeGarageProbeMat(0xffb529, 0.45, 0.2);
const darkMat = makeGarageProbeMat(0x475157, 0.65, 0.25);
const stripeMat = makeGarageProbeMat(0xffefd0, 0.7);
const rampGeo = new THREE.BoxGeometry(5.5, 0.24, rampHyp);
const railGeo = new THREE.BoxGeometry(0.16, 0.14, rampHyp);
const curbGeo = new THREE.BoxGeometry(0.22, 0.62, rampHyp);
const stripeGeo = new THREE.BoxGeometry(0.12, 0.04, rampHyp);
for (let floor = 0; floor < 2; floor++) {
  const yMid = floor * rampRise + rampRise * 0.5;
  const g = new THREE.Group();
  g.position.set(-4.0, yMid - 0.12, 0);
  g.rotation.x = rampAngle; // slopes UP toward -z!
  const deck = new THREE.Mesh(rampGeo, rampMat);
  deck.castShadow = true;
  deck.receiveShadow = true;
  g.add(deck);
  for (const s of [-1, 1]) {
    const curb = new THREE.Mesh(curbGeo, darkMat);
    curb.position.set(s * 2.75, 0.31, 0);
    g.add(curb);
    const rail = new THREE.Mesh(railGeo, railMat);
    rail.position.set(s * 2.75, 0.68, 0);
    g.add(rail);
    const stripe = new THREE.Mesh(stripeGeo, stripeMat);
    stripe.position.set(s * 2.2, 0.13, 0);
    g.add(stripe);
  }
  garageGroup.add(g);
}
// Amber bumper bollards flanking bays & entrance
const bollardGeo = new THREE.BoxGeometry(0.48, 1.02, 0.54);
for (let floor = 0; floor < 3; floor++) {
  for (const sx of [-1, 1]) {
    for (const sz of [-8, 0, 8]) {
      const m = new THREE.Mesh(bollardGeo, railMat);
      m.position.set(sx * 11.4, floor * rampRise + 0.51, sz);
      garageGroup.add(m);
    }
  }
}

// ---- Ceiling strip lamps & room pendant (lit at dusk/night, off during blackout)
const lampMeshes: { mat: THREE.MeshStandardNodeMaterial }[] = [];
const stripGeo = new THREE.BoxGeometry(5.6, 0.12, 0.32);
const bulbGeo = new THREE.SphereGeometry(0.24, 12, 10);
for (const lm of spec.lamps) {
  const isRoom = lm.id.startsWith('room');
  const mat = new THREE.MeshStandardNodeMaterial({
    color: 0xfff2d0,
    emissive: new THREE.Color(lm.color[0], lm.color[1], lm.color[2]),
    emissiveIntensity: 3.0,
    roughness: 0.2,
  });
  const m = new THREE.Mesh(isRoom ? bulbGeo : stripGeo, mat);
  m.position.set(lm.pos[0], lm.pos[1], lm.pos[2]);
  (isRoom ? roomGroup : garageGroup).add(m);
  lampMeshes.push({ mat });
}

// ---- Dynamic moving white car (drives from exterior apron up the ramp onto floor 1 — tests color bleed + ramp fade!)
const carBodyMat = makeGarageProbeMat(0xf0f2f4, 0.32, 0.25);
const carCabinMat = makeGarageProbeMat(0x263848, 0.18, 0.72);
const movingCar = new THREE.Group();
const mcBody = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.82, 4.1), carBodyMat);
mcBody.position.y = 0.68;
mcBody.castShadow = true;
movingCar.add(mcBody);
const mcCab = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.56, 2.05), carCabinMat);
mcCab.position.set(0, 1.32, -0.2);
movingCar.add(mcCab);
// Subtle headlights
const hlMat = new THREE.MeshBasicNodeMaterial({ color: 0xfff6dc });
for (const sx of [-0.62, 0.62]) {
  const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), hlMat);
  hl.position.set(sx, 0.72, -2.06);
  movingCar.add(hl);
}
garageGroup.add(movingCar);

function placeMovingCar(t: number): void {
  // t in [0..1]: z=22 (outside apron, smooth fade to 0!) -> z=8 (ramp foot) -> z=-8 (floor 1 landing!)
  const u = ((t % 1) + 1) % 1;
  const z = 22 - u * 30;
  let y = 0;
  let pitch = 0;
  if (z <= 8 && z >= -8) {
    y = ((8 - z) / 16) * rampRise;
    pitch = rampAngle;
  } else if (z < -8) {
    y = rampRise;
  }
  movingCar.position.set(-4.0, y, z);
  movingCar.rotation.set(pitch, 0, 0);
}

// ---- Dynamic moving person (white shirt catches red rug / teal wall / warm lamp bounce & fades cleanly out the door!)
const personMat = new THREE.MeshStandardNodeMaterial({ color: 0xe8e4dc, roughness: 0.76 });
gpu.applyBakedProbeLight(personMat, roomProbeTex, roomGrid, bakedUniforms, 0xe8e4dc, {
  normalOffset: 0.3, minSkyFloor: 0.10, fadeMargin: 2.2, bleedStrength: 1.0, outsideSky: 0.55,
});
const headMat = new THREE.MeshStandardNodeMaterial({ color: 0xdca886, roughness: 0.6 });
gpu.applyBakedProbeLight(headMat, roomProbeTex, roomGrid, bakedUniforms, 0xdca886, {
  normalOffset: 0.3, minSkyFloor: 0.10, fadeMargin: 2.2, bleedStrength: 1.0, outsideSky: 0.55,
});
const person = new THREE.Group();
const pBody = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.9, 0.28), personMat);
pBody.position.y = 0.88;
pBody.castShadow = true;
person.add(pBody);
const pHead = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), headMat);
pHead.position.y = 1.54;
person.add(pHead);
roomGroup.add(person);

// Secondary white test person walking along garage level 0 beside the teal wall (shows teal bounce live!)
const gPersonMat = makeGarageProbeMat(0xeef0ee, 0.76);
const gPerson = new THREE.Group();
const gpBody = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.95, 0.3), gPersonMat);
gpBody.position.y = 0.92;
gpBody.castShadow = true;
gPerson.add(gpBody);
const gpHead = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), makeGarageProbeMat(0xdca886, 0.6));
gpHead.position.y = 1.6;
gPerson.add(gpHead);
gPerson.position.set(4.5, 0.0, 0.6);
garageGroup.add(gPerson);

// ---- Optional probe debug spheres
const probeGroup = new THREE.Group();
const probeSphereGeo = new THREE.SphereGeometry(0.18, 8, 6);
for (const grid of bakedData.probeGrids) {
  for (let iz = 0; iz < grid.nz; iz++) {
    for (let iy = 0; iy < grid.ny; iy++) {
      for (let ix = 0; ix < grid.nx; ix++) {
        const idx = (iz * grid.ny + iy) * grid.nx + ix;
        const px = grid.nx > 1 ? grid.min[0] + (grid.max[0] - grid.min[0]) * (ix / (grid.nx - 1)) : 0;
        const py = grid.ny > 1 ? grid.min[1] + (grid.max[1] - grid.min[1]) * (iy / (grid.ny - 1)) : 0;
        const pz = grid.nz > 1 ? grid.min[2] + (grid.max[2] - grid.min[2]) * (iz / (grid.nz - 1)) : 0;
        const isSolid = grid.solid[idx] === 1;
        const s = isSolid
          ? new THREE.Color(0xff3030)
          : new THREE.Color(
              grid.tint[idx * 3 + 0] / 255,
              grid.tint[idx * 3 + 1] / 255,
              grid.tint[idx * 3 + 2] / 255,
            );
        const m = new THREE.Mesh(probeSphereGeo, new THREE.MeshBasicNodeMaterial({ color: s }));
        m.position.set(px, py, pz);
        probeGroup.add(m);
      }
    }
  }
}
probeGroup.visible = showProbes;
scene.add(probeGroup);

function applyLighting(): void {
  const skyCol = new THREE.Color();
  const noonCol = new THREE.Color();
  const duskCol = new THREE.Color();
  const lampCol = new THREE.Color();
  const lampsLit = !blackout;
  const lampScale = blackout ? 0 : timeMode === 'night' ? 1.85 : timeMode === 'dusk' ? 1.15 : 0.25;

  if (timeMode === 'noon') {
    scene.background = new THREE.Color(0x9bc4ec);
    sun.position.set(16, 48, 22);
    sun.color.setHex(0xfff4df);
    sun.intensity = 3.2;
    hemi.color.setHex(0x94c2f2);
    hemi.groundColor.setHex(0x4b4238);
    hemi.intensity = bakedOn ? 0.22 : 0.62;
    skyCol.setHex(0x88b8ef).multiplyScalar(0.75);
    noonCol.setHex(0xffe9c8).multiplyScalar(1.0);
    duskCol.setHex(0x000000);
  } else if (timeMode === 'dusk') {
    scene.background = new THREE.Color(0x4a3b72);
    sun.position.set(-48, 12, 22);
    sun.color.setHex(0xff9250);
    sun.intensity = 2.6;
    hemi.color.setHex(0x7c68bc);
    hemi.groundColor.setHex(0x3b2638);
    hemi.intensity = bakedOn ? 0.16 : 0.44;
    skyCol.setHex(0x7e6dc8).multiplyScalar(0.55);
    noonCol.setHex(0x000000);
    duskCol.setHex(0xff9b5a).multiplyScalar(1.3);
  } else {
    scene.background = new THREE.Color(0x11152c);
    sun.position.set(22, 36, -18);
    sun.color.setHex(0x96aeff);
    sun.intensity = 0.48;
    hemi.color.setHex(0x2d3572);
    hemi.groundColor.setHex(0x1b152a);
    hemi.intensity = bakedOn ? 0.08 : 0.24;
    skyCol.setHex(0x39448e).multiplyScalar(0.45);
    noonCol.setHex(0x000000);
    duskCol.setHex(0x000000);
  }
  lampCol.setHex(0xffcb7b).multiplyScalar(lampScale);
  sun.target.position.set(viewMode === 'room' ? -41 : 0, 2, 0);

  bakedUniforms.uSkyColor.value.copy(skyCol);
  bakedUniforms.uNoonBounceColor.value.copy(noonCol);
  bakedUniforms.uDuskBounceColor.value.copy(duskCol);
  bakedUniforms.uLampColor.value.copy(lampCol);
  bakedUniforms.uBakedMix.value = bakedOn ? 1.0 : 0.0;

  for (const l of lampMeshes) {
    l.mat.emissiveIntensity = lampsLit ? (timeMode === 'night' ? 4.2 : timeMode === 'dusk' ? 2.8 : 0.8) : 0.0;
  }
  probeGroup.visible = showProbes;
}

function applyView(v: ViewMode): void {
  viewMode = v;
  if (v === 'room') {
    camera.position.set(-40.9, 1.95, 6.2);
    controls.target.set(-40.8, 1.85, -1.8);
  } else if (v === 'ramp') {
    // Three-quarter entrance view watching the car drive off the apron and climb the central ramp (unobstructed!)
    camera.position.set(3.5, 2.5, 25.0);
    controls.target.set(-3.2, 1.8, 2.0);
  } else {
    // Inside level 0 looking across bays, teal wall bounce, parked cars, person, and open sides!
    camera.position.set(-2.5, 1.95, 14.5);
    controls.target.set(5.5, 1.45, -2.5);
  }
  controls.update();
  applyLighting();
}

const lab = createLab('baked-light', [
  { kind: 'section', label: 'Scene' },
  {
    kind: 'buttons',
    buttons: [
      { id: 'garage', label: 'Garage Interior', onClick: () => applyView('garage') },
      { id: 'ramp', label: 'Garage Ramp', onClick: () => applyView('ramp') },
      { id: 'room', label: 'Lab Room', onClick: () => applyView('room') },
    ],
  },
  { kind: 'section', label: 'Time & Blackout' },
  {
    kind: 'buttons',
    buttons: [
      { id: 'noon', label: 'Noon', onClick: () => { timeMode = 'noon'; applyLighting(); } },
      { id: 'dusk', label: 'Dusk', onClick: () => { timeMode = 'dusk'; applyLighting(); } },
      { id: 'night', label: 'Night', onClick: () => { timeMode = 'night'; applyLighting(); } },
    ],
  },
  { kind: 'toggle', id: 'baked', label: 'Baked GI (1 read, 0 draws)', value: bakedOn, onChange: (v) => { bakedOn = v; applyLighting(); } },
  { kind: 'toggle', id: 'blackout', label: 'Blackout (lamps off)', value: blackout, onChange: (v) => { blackout = v; applyLighting(); } },
  { kind: 'toggle', id: 'probes', label: 'Show 3D probe tints', value: showProbes, onChange: (v) => { showProbes = v; applyLighting(); } },
], { tier });
lab.setBackend(info.backendName);

bindViewportResize(renderer.domElement, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});

placeMovingCar(carT);
person.position.set(-41.0, 0.2, personZ);
applyView(viewMode);
await load.step('shaders');

let frameCount = 0;
let lastMs = performance.now();
const animate = (now: number) => {
  const dt = Math.min(0.05, Math.max(0, (now - lastMs) / 1000));
  lastMs = now;
  if (animateActors) {
    carT = (carT + dt * 0.08) % 1;
    placeMovingCar(carT);
    gPerson.position.z = Math.sin(now * 0.0007) * 4.5;
    person.position.z = Math.sin(now * 0.0008) * 3.0 + 1.0;
  }
  controls.update();
  gpuTimer.begin('main');
  renderer.render(scene, camera);
  gpuTimer.end();
  gpuTimer.poll();
  frameCount++;
  lab.setStats(
    `${info.backendName} · ${bakedOn ? 'BAKED ON' : 'BAKED OFF'} · ${timeMode.toUpperCase()}${blackout ? ' BLACKOUT' : ''} · ` +
    `${(fbltBytes.length / 1024).toFixed(1)} KB .fblt · gpu ${gpuTimer.total.toFixed(2)} ms`,
  );
  requestAnimationFrame(animate);
};
renderer.render(scene, camera);
lab.apply();
load.done();
requestAnimationFrame(animate);

Object.assign(window, {
  bl: {
    camera, controls, scene, renderer, bakedData,
    backend: info.backendName,
    get frameCount() { return frameCount; },
    get fbltBytes() { return fbltBytes.length; },
    get gpuSamples() { return [...gpuSamples]; },
    get gpuMedian() {
      if (!gpuSamples.length) return 0;
      const s = [...gpuSamples].sort((a, b) => a - b);
      return s[Math.floor(s.length * 0.5)];
    },
    clearSamples() { gpuSamples.length = 0; },
    setState(opts: { view?: ViewMode; time?: TimeMode; baked?: boolean; blackout?: boolean; probes?: boolean; carT?: number; personZ?: number; freeze?: boolean }) {
      if (opts.time !== undefined) timeMode = opts.time;
      if (opts.baked !== undefined) bakedOn = opts.baked;
      if (opts.blackout !== undefined) blackout = opts.blackout;
      if (opts.probes !== undefined) showProbes = opts.probes;
      if (opts.freeze !== undefined) animateActors = !opts.freeze;
      if (opts.carT !== undefined) { carT = opts.carT; placeMovingCar(carT); }
      if (opts.personZ !== undefined) { personZ = opts.personZ; person.position.z = personZ; }
      if (opts.view !== undefined) applyView(opts.view);
      else applyLighting();
    },
  },
});
