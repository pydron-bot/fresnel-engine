/**
 * Feature page: scale-free burning sheet (`src/experimental/burning`) — paper, cloth & dry leaf presets,
 * letter (0.28 m), poster (0.91 m), and flag (2.0 m) sizes, WebGPU + WebGL 2, phone form.
 *
 * URL switches: `?preset=paper|cloth|dryLeaf`, `?size=letter|poster|flag`, `?tier=phone|high`,
 * `?backend=webgpu|webgl`, `?autoBurn=1`, `?dark=0..1`, `?worker=0|1`.
 */
import { measuring, meter } from '../compare/measure';
import * as THREE from 'three/webgpu';
import { EngineLoop } from '../../../src/index';
import { GamePipeline, tierFromUrlOrDevice } from '../../../src/webgpu';
import { BurningSheet, BURN_PRESETS, BURN_SIZES, type BurnPresetId, type BurnSizeId } from '../../../src/experimental/burning';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';
import { makeBurnArtwork } from './artwork';

const load = startLoading('burning', [STAGE.renderer, STAGE.scene, STAGE.shaders, STAGE.warm]);
await load.step('renderer');

const params = new URLSearchParams(location.search);
let presetId = (params.get('preset') as BurnPresetId) || 'paper';
if (!(presetId in BURN_PRESETS)) presetId = 'paper';
let sizeId = (params.get('size') as BurnSizeId) || 'letter';
if (!(sizeId in BURN_SIZES)) sizeId = 'letter';
const tierParam = params.get('tier');
const tier: 'phone' | 'high' = tierParam === 'phone' || (!tierParam && tierFromUrlOrDevice() === 'phone') ? 'phone' : 'high';
const darkMode = params.has('dark') ? Number(params.get('dark')) : 0.85;
const showFlames = params.get('flames') !== '0';
const fireLightScale = params.has('firelight') ? Number(params.get('firelight')) : 0.22;

const scene = new THREE.Scene();
scene.background = new THREE.Color(darkMode > 0.5 ? 0x0e0f12 : 0x5c5b59);
const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.02, 40);

const pipeline = await GamePipeline.create(scene, camera, {
  tier,
  onFatal: load.fail,
});
await load.step('scene');

// Neutral grey-white lamp so burnt paper char, sepia scorch, hole, and clean paper read accurately.
const ambient = new THREE.HemisphereLight(0xe4e8ee, 0x26282c, darkMode > 0.5 ? 0.58 : 0.92);
scene.add(ambient);
const key = new THREE.DirectionalLight(0xf5f7fa, darkMode > 0.5 ? 0.95 : 1.35);
key.position.set(1.8, 2.4, 3.2);
key.castShadow = tier !== 'phone';
key.shadow.bias = -0.0005;
key.shadow.normalBias = 0.01;
scene.add(key);

const wallMat = new THREE.MeshStandardNodeMaterial({ color: darkMode > 0.5 ? 0x111216 : 0x3b3c40, roughness: 0.96, metalness: 0.0 });
const wall = new THREE.Mesh(new THREE.PlaneGeometry(16, 10), wallMat);
wall.receiveShadow = true;
scene.add(wall);

// Reuse the engine's own 8×8 premultiplied fire flipbook (`sfxlab/burning-128|256.webp`) — zero crossed blade planes.
const flameFile = tier === 'phone' ? 'burning-128.webp' : 'burning-256.webp';
const flameAtlas = await new THREE.TextureLoader()
  .loadAsync(`../../assets/vfx/sfxlab/${flameFile}`)
  .catch(() => null);
if (flameAtlas) {
  flameAtlas.colorSpace = THREE.SRGBColorSpace;
  flameAtlas.wrapS = flameAtlas.wrapT = THREE.ClampToEdgeWrapping;
  flameAtlas.needsUpdate = true;
}

const artTex = new Map<BurnPresetId, THREE.CanvasTexture>();
const getArt = (id: BurnPresetId) => {
  let t = artTex.get(id);
  if (!t) artTex.set(id, (t = makeBurnArtwork(id)));
  return t;
};

const burning = new BurningSheet({
  preset: presetId,
  size: sizeId,
  texture: getArt(presetId),
  tier,
  darkMode,
  showFlames,
  fireLightScale,
  flameAtlas,
  useWorker: !measuring && params.get('worker') !== '0',
});
scene.add(burning.group);

function placeCamera(): void {
  const s = BURN_SIZES[sizeId];
  // Upright, a phone is narrower than the sheet is from here: back until all of it is in the picture.
  const across = window.innerWidth / window.innerHeight, half = Math.tan((camera.fov * Math.PI) / 360);
  const d = Math.max(s.cameraDistM, (s.widthM * 0.58) / (half * across));
  camera.position.set(d * 0.22, s.heightM * 0.06, d);
  camera.lookAt(0, s.heightM * 0.06, 0);
  wall.position.set(0, 0, -Math.max(0.08, s.heightM * 0.28));
}
placeCamera();
window.addEventListener('resize', placeCamera);

if (params.get('autoBurn') !== '0') {
  burning.ignite(0.5, 0.08, 0.11, 1.45);
}

const lab = createLab('burning', [
  {
    kind: 'select',
    id: 'preset',
    label: 'Material',
    value: presetId,
    options: Object.values(BURN_PRESETS).map((p) => ({ value: p.id, label: p.label })),
    onChange: (v: string) => {
      // lab.apply also calls this during boot. Respect autoBurn=0 until a real change.
      if (v === presetId) return;
      presetId = v as BurnPresetId;
      burning.setPreset(presetId, getArt(presetId));
      burning.ignite(0.5, 0.08, 0.11, 1.45);
    },
  },
  {
    kind: 'select',
    id: 'size',
    label: 'Size',
    value: sizeId,
    options: Object.values(BURN_SIZES).map((s) => ({ value: s.id, label: s.label })),
    onChange: (v: string) => {
      if (v === sizeId) return;
      sizeId = v as BurnSizeId;
      burning.setSize(sizeId);
      placeCamera();
      burning.ignite(0.5, 0.08, 0.11, 1.45);
    },
  },
  {
    kind: 'toggle',
    id: 'flames',
    label: 'Flipbook flames',
    value: showFlames,
    onChange: (v: boolean) => burning.setShowFlames(v),
  },
  {
    kind: 'toggle',
    id: 'firelight',
    label: 'Weak firelight',
    value: fireLightScale > 0,
    onChange: (v: boolean) => burning.setFireLightScale(v ? 0.22 : 0),
  },
  {
    kind: 'buttons',
    label: 'Actions',
    buttons: [
      { id: 'ignite', label: 'Ignite', hotkey: 'Digit1', onClick: () => burning.ignite(0.5, 0.08, 0.11, 1.45) },
      { id: 'reset', label: 'Reset', hotkey: 'Digit0', onClick: () => burning.reset() },
    ],
  },
], { tier: pipeline.tier });
lab.setBackend(pipeline.backendName);
if (!params.has('tab')) lab.panel.classList.add('collapsed');

// Tap/click sheet to ignite any spot.
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
pipeline.renderer.domElement.addEventListener('pointerdown', (e) => {
  const r = pipeline.renderer.domElement.getBoundingClientRect();
  pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
  pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObject(burning.sheetMesh);
  if (hits.length && hits[0].uv) {
    burning.ignite(hits[0].uv.x, hits[0].uv.y, 0.08, 1.45);
  }
});

Object.assign(window, {
  burningDemo: {
    burning,
    pipeline,
    camera,
    scene,
    setPreset: (id: BurnPresetId) => {
      presetId = id;
      burning.setPreset(id, getArt(id));
      placeCamera();
    },
    setSize: (id: BurnSizeId) => {
      sizeId = id;
      burning.setSize(id);
      placeCamera();
    },
    ignite: (u = 0.5, v = 0.08, r = 0.11, amt = 1.45) => burning.ignite(u, v, r, amt),
    setShowFlames: (on: boolean) => burning.setShowFlames(on),
    setFireLightScale: (s: number) => burning.setFireLightScale(s),
    step: (seconds: number) => {
      const steps = Math.max(1, Math.round(seconds / (1 / 30)));
      for (let i = 0; i < steps; i++) burning.update(1 / 30);
    },
    stats: () => burning.getStats(),
  },
});

await load.step('shaders');
await load.step('warm');
lab.apply();

let frameMs = 0;
let frames = 0;
const loop = new EngineLoop({
  probe: pipeline.perf,
  onFixedUpdate() {},
  onRender(dt, _alpha, emaMs) {
    const t0 = performance.now();
    burning.update(dt);
    frameMs = frameMs * 0.9 + (performance.now() - t0) * 0.1;
    pipeline.render(dt);
    frames++;
    if (frames % 10 === 0) {
      const st = burning.getStats();
      lab.setStats(`${(1000 / Math.max(1, emaMs)).toFixed(0)} fps · ${st.gridNx}×${st.gridNy} · ${Math.round(st.burntFraction * 100)}% burnt · ${st.lastSimMs.toFixed(1)} ms sim${st.workerActive ? ' (worker)' : ''} · ${frameMs.toFixed(1)} ms cpu`);
    }
  },
});
if (measuring) {
  // A worker can finish a different number of steps before each photograph.
  meter(pipeline)!(() => {
    burning.update(1 / 30);
    pipeline.render(1 / 30);
  });
} else loop.start();
await load.done();
addEventListener('beforeunload', () => { loop.stop(); flameAtlas?.dispose(); burning.dispose(); pipeline.dispose(); });
