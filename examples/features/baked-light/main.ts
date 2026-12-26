/**
 * Feature trial: Baked light (Job 79 — `feat/baked-light`).
 *
 * Loads the deterministically baked binary `j79_trial.fblt` alongside `trial-scene.json` and renders:
 *  1. A furnished lab room (south doorway, west window catching dusk sun, red rug, timber table, pendant lamp)
 *  2. Palmera `bridge-3` underside (51 m × 21 m concrete deck, 4 piers, canal water, lamps, dynamic car)
 *
 * Same scene, same lights, same camera — toggle `baked=on|off`, `time=noon|dusk|night`, `blackout=0|1`, `probes=0|1`.
 * One single RGBA8 lightmap texture read per surface, ZERO extra draw calls when baked GI is active!
 */
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';
import sceneSpecRaw from './trial-scene.json';

type FaceKey = 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz';
const spec = sceneSpecRaw as unknown as gpu.BakeSceneSpec;

const load = startLoading('baked-light', [STAGE.renderer, STAGE.assets, STAGE.scene, STAGE.shaders]);
await load.step('renderer');

const params = new URLSearchParams(location.search);
const tier = tierFromUrlOrDevice();
const phone = tier === 'phone';
type TimeMode = 'noon' | 'dusk' | 'night';
type ViewMode = 'room' | 'bridge';
const rawTime = params.get('time');
let timeMode: TimeMode = rawTime === 'dusk' || rawTime === 'night' ? rawTime : 'noon';
let viewMode: ViewMode = params.get('view') === 'room' ? 'room' : 'bridge';
let bakedOn = params.get('baked') !== 'off';
let blackout = params.get('blackout') === '1';
let showProbes = params.get('probes') === '1';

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
// Fetch binary .fblt file baked deterministically by scripts/bake-light.mjs
const fbltRes = await fetch('../../assets/baked/j79_trial.fblt');
if (!fbltRes.ok) throw new Error(`Failed to fetch j79_trial.fblt (${fbltRes.status})`);
const fbltBytes = new Uint8Array(await fbltRes.arrayBuffer());
const bakedData = gpu.decodeFblt(fbltBytes);
const atlasTex = gpu.createBakedAtlasTexture(bakedData);
const bakedUniforms = gpu.createBakedLightUniforms();
const roomGrid = bakedData.probeGrids.find((g) => g.id === 'room')!;
const bridgeGrid = bakedData.probeGrids.find((g) => g.id === 'bridge')!;
const roomProbeTex = gpu.createBakedProbeTexture(roomGrid);
const bridgeProbeTex = gpu.createBakedProbeTexture(bridgeGrid);

await load.step('scene');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.15, 260);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

// ---- Sun + Hemisphere (same dynamic lights for BOTH baked OFF and baked ON!)
const sun = new THREE.DirectionalLight(0xfff0d6, 3.0);
sun.castShadow = true;
const shRes = phone ? 1024 : 2048;
sun.shadow.mapSize.set(shRes, shRes);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 140;
sun.shadow.camera.left = -52;
sun.shadow.camera.right = 52;
sun.shadow.camera.top = 36;
sun.shadow.camera.bottom = -36;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.015;
scene.add(sun);
scene.add(sun.target);

const hemi = new THREE.HemisphereLight(0x9ac0f0, 0x453b32, 0.65);
scene.add(hemi);

// ---- Build exact geometry from trial-scene.json (attaching per-face uv1 matching the baker rects!)
function makeFacePlane(box: gpu.BakeBox, key: FaceKey, rect: [number, number, number, number]): THREE.BufferGeometry {
  const [x0, y0, z0] = box.min;
  const [x1, y1, z1] = box.max;
  // Inset UV rect by 0.5 px into the 2 px dilated gutter so corner seams never bleed background zeros.
  const [u0, v0, u1, v1] = gpu.insetUvRect(rect, bakedData.atlasWidth, bakedData.atlasHeight, 0.5);
  const eps = 0.002;
  let pos: number[];
  let norm: number[];
  // Exact vertex corner ordering matched to bakeSceneLight() `(su, sv)` texel sampling:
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
  // Quad corners match (su=0,sv=0), (su=1,sv=0), (su=0,sv=1), (su=1,sv=1)
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  g.setAttribute('uv1', new THREE.Float32BufferAttribute([u0, v0, u1, v0, u0, v1, u1, v1], 2));
  g.setIndex([0, 2, 1, 1, 2, 3]);
  return g;
}

const roomGroup = new THREE.Group();
const bridgeGroup = new THREE.Group();
scene.add(roomGroup);
scene.add(bridgeGroup);

const bakedMaterials: THREE.MeshStandardNodeMaterial[] = [];

for (const box of spec.boxes) {
  const sx = box.max[0] - box.min[0];
  const sy = box.max[1] - box.min[1];
  const sz = box.max[2] - box.min[2];
  const cx = (box.min[0] + box.max[0]) * 0.5;
  const cy = (box.min[1] + box.max[1]) * 0.5;
  const cz = (box.min[2] + box.max[2]) * 0.5;
  const hex = new THREE.Color(box.albedo[0], box.albedo[1], box.albedo[2]).getHex();
  const isRoom = box.id.startsWith('room');
  const grid = isRoom ? roomGrid : bridgeGrid;
  const probeTex = isRoom ? roomProbeTex : bridgeProbeTex;
  // Every non-lightmapped mesh (bridge piers, rug, table sides, window/door lintels) takes light from the 3D probes!
  const baseMat = new THREE.MeshStandardNodeMaterial({ color: hex, roughness: 0.86, metalness: 0.04 });
  gpu.applyBakedProbeLight(baseMat, probeTex, grid, bakedUniforms, hex, {
    normalOffset: isRoom ? 0.45 : 0.95,
    minSkyFloor: isRoom ? 0.10 : 0.16,
    gain: isRoom ? 0.95 : 0.88,
  });
  const solidMesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), baseMat);
  solidMesh.position.set(cx, cy, cz);
  solidMesh.castShadow = box.occlude !== false;
  solidMesh.receiveShadow = true;
  const target = isRoom ? roomGroup : bridgeGroup;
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
      bakedMaterials.push(fm);
      const faceMesh = new THREE.Mesh(makeFacePlane(box, key, rect), fm);
      faceMesh.receiveShadow = true;
      target.add(faceMesh);
    }
  }
}

// ---- Canal water ribbon beneath Palmera bridge-3 + visible glowing lamp bulbs
const waterMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(54, 18).rotateX(-Math.PI / 2),
  new THREE.MeshStandardNodeMaterial({ color: 0x0d5369, roughness: 0.14, metalness: 0.25 }),
);
waterMesh.position.set(15.5, 0.08, 0);
bridgeGroup.add(waterMesh);

const lampMeshes: { mesh: THREE.Mesh; mat: THREE.MeshStandardNodeMaterial }[] = [];
const lampGeo = new THREE.SphereGeometry(0.24, 12, 10);
for (const lm of spec.lamps) {
  const mat = new THREE.MeshStandardNodeMaterial({
    color: 0xfff2d0,
    emissive: new THREE.Color(lm.color[0], lm.color[1], lm.color[2]),
    emissiveIntensity: 3.0,
    roughness: 0.2,
  });
  const m = new THREE.Mesh(lampGeo, mat);
  m.position.set(lm.pos[0], lm.pos[1], lm.pos[2]);
  (lm.id.startsWith('room') ? roomGroup : bridgeGroup).add(m);
  lampMeshes.push({ mesh: m, mat });
}

// ---- Dynamic test actors lit directly on GPU by the baked 3D probe grid (including head & car cabin!)
const carMat = new THREE.MeshStandardNodeMaterial({ color: 0xf0f2f4, roughness: 0.34, metalness: 0.3 });
gpu.applyBakedProbeLight(carMat, bridgeProbeTex, bridgeGrid, bakedUniforms, 0xf0f2f4, { normalOffset: 0.45, minSkyFloor: 0.24 });
const carTopMat = new THREE.MeshStandardNodeMaterial({ color: 0x263848, roughness: 0.15, metalness: 0.8 });
gpu.applyBakedProbeLight(carTopMat, bridgeProbeTex, bridgeGrid, bakedUniforms, 0x263848, { normalOffset: 0.45, minSkyFloor: 0.24 });
const carGroup = new THREE.Group();
const carBody = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.85, 4.0), carMat);
carBody.position.y = 0.72;
carBody.castShadow = true;
carGroup.add(carBody);
const carTop = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.58, 2.0), carTopMat);
carTop.position.set(0, 1.38, -0.25);
carGroup.add(carTop);
carGroup.position.set(15.5, 0.08, 2.2);
carGroup.rotation.y = Math.PI * 0.5;
bridgeGroup.add(carGroup);

const personMat = new THREE.MeshStandardNodeMaterial({ color: 0xe8e4dc, roughness: 0.78 });
gpu.applyBakedProbeLight(personMat, roomProbeTex, roomGrid, bakedUniforms, 0xe8e4dc, { normalOffset: 0.3, minSkyFloor: 0.12 });
const headMat = new THREE.MeshStandardNodeMaterial({ color: 0xdca886, roughness: 0.6 });
gpu.applyBakedProbeLight(headMat, roomProbeTex, roomGrid, bakedUniforms, 0xdca886, { normalOffset: 0.3, minSkyFloor: 0.12 });
const person = new THREE.Group();
const pBody = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.9, 0.28), personMat);
pBody.position.y = 0.88;
pBody.castShadow = true;
person.add(pBody);
const pHead = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), headMat);
pHead.position.y = 1.54;
person.add(pHead);
person.position.set(-31.2, 0.2, 0.2);
roomGroup.add(person);

// ---- Optional probe debug spheres (green = valid air, red = masked inside solid deck/wall!)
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
          : new THREE.Color(0.15 + (grid.data[idx * 4 + 0] / 255) * 0.8, 0.25 + (grid.data[idx * 4 + 3] / 255) * 0.75, 0.2);
        const m = new THREE.Mesh(probeSphereGeo, new THREE.MeshBasicNodeMaterial({ color: s }));
        m.position.set(px, py, pz);
        probeGroup.add(m);
      }
    }
  }
}
probeGroup.visible = showProbes;
scene.add(probeGroup);

// ---- Apply time-of-day, blackout, and baked on/off cleanly (NO recompile!)
function applyLighting(): void {
  const skyCol = new THREE.Color();
  const noonCol = new THREE.Color();
  const duskCol = new THREE.Color();
  const lampCol = new THREE.Color();
  const lampsLit = !blackout;
  const lampScale = blackout ? 0 : timeMode === 'night' ? 1.55 : timeMode === 'dusk' ? 1.05 : 0.25;

  if (timeMode === 'noon') {
    scene.background = new THREE.Color(0x9bc4ec);
    sun.position.set(16, 48, 18);
    sun.color.setHex(0xfff4df);
    sun.intensity = 3.2;
    hemi.color.setHex(0x94c2f2);
    hemi.groundColor.setHex(0x4b4238);
    hemi.intensity = bakedOn ? 0.22 : 0.62;
    skyCol.setHex(0x88b8ef).multiplyScalar(0.72);
    noonCol.setHex(0xffe9c8).multiplyScalar(0.95);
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
    duskCol.setHex(0xff9b5a).multiplyScalar(1.25);
  } else {
    scene.background = new THREE.Color(0x11152c);
    sun.position.set(22, 36, -18);
    sun.color.setHex(0x96aeff);
    sun.intensity = 0.52;
    hemi.color.setHex(0x2d3572);
    hemi.groundColor.setHex(0x1b152a);
    hemi.intensity = bakedOn ? 0.08 : 0.24;
    skyCol.setHex(0x39448e).multiplyScalar(0.45);
    noonCol.setHex(0x000000);
    duskCol.setHex(0x000000);
  }
  lampCol.setHex(0xffca7a).multiplyScalar(lampScale);
  sun.target.position.set(viewMode === 'room' ? -31 : 15, 2, 0);

  bakedUniforms.uSkyColor.value.copy(skyCol);
  bakedUniforms.uNoonBounceColor.value.copy(noonCol);
  bakedUniforms.uDuskBounceColor.value.copy(duskCol);
  bakedUniforms.uLampColor.value.copy(lampCol);
  bakedUniforms.uBakedMix.value = bakedOn ? 1.0 : 0.0;

  for (const l of lampMeshes) {
    l.mat.emissiveIntensity = lampsLit && !blackout ? (timeMode === 'night' ? 4.0 : timeMode === 'dusk' ? 2.8 : 0.8) : 0.0;
  }
  probeGroup.visible = showProbes;
}

function applyView(v: ViewMode): void {
  viewMode = v;
  if (v === 'room') {
    camera.position.set(-30.9, 1.95, 6.2);
    controls.target.set(-30.8, 1.85, -1.8);
  } else {
    camera.position.set(1.5, 2.3, 14.5);
    controls.target.set(16.5, 2.6, 0.0);
  }
  controls.update();
  applyLighting();
}

const lab = createLab('baked-light', [
  { kind: 'section', label: 'Scene' },
  {
    kind: 'buttons',
    buttons: [
      { id: 'room', label: 'Lab Room', onClick: () => applyView('room') },
      { id: 'bridge', label: 'Palmera Bridge', onClick: () => applyView('bridge') },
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
  { kind: 'toggle', id: 'probes', label: 'Show 3D probe grid', value: showProbes, onChange: (v) => { showProbes = v; applyLighting(); } },
], { tier });
lab.setBackend(info.backendName);

bindViewportResize(renderer.domElement, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});

applyView(viewMode);
await load.step('shaders');

let frameCount = 0;
const animate = () => {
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
    setState(opts: { view?: ViewMode; time?: TimeMode; baked?: boolean; blackout?: boolean; probes?: boolean }) {
      if (opts.time !== undefined) timeMode = opts.time;
      if (opts.baked !== undefined) bakedOn = opts.baked;
      if (opts.blackout !== undefined) blackout = opts.blackout;
      if (opts.probes !== undefined) showProbes = opts.probes;
      if (opts.view !== undefined) applyView(opts.view);
      else applyLighting();
    },
  },
});
