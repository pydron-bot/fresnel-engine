/**
 * Feature page: Evening meadow grass (Job 117 fresh start).
 * One sunlit evening meadow with a moving car leaving real tire-press tracks, thin curved blades
 * matched to exact ground albedo underneath, wind waves, backlit translucency, and a long edge-free fade.
 * URL: `?cam=chase|eye|backlit|high`, `?grass=0|1`, `?wind=`, `?tier=`, `?backend=webgl`, `?auto=0`.
 */
import * as THREE from 'three/webgpu';
import { agxGradeNode, createAgxGradeUniforms, EngineLoop } from '../../../src/index';
import { GamePipeline, GameSky } from '../../../src/webgpu';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';
import { buildMeadowCar } from './car';
import { meadowHeight, MeadowTrail } from './meadow';
import { buildMeadowField } from './meadowField';
import { buildBladeCloseupPatch } from './realBlade';

type CamMode = 'chase' | 'eye' | 'backlit' | 'high' | 'closeup';

const params = new URLSearchParams(location.search);
const load = startLoading('grass', [STAGE.renderer, STAGE.scene, STAGE.shaders, STAGE.warm]);
await load.step('renderer');

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(44, innerWidth / innerHeight, 0.08, 700);
const grade = createAgxGradeUniforms({
  saturation: 1.06,
  contrast: 1.09,
  violetShadows: 0.22,
  roseHighlights: 0.20,
  pinkMids: 0.08,
});
grade.setExposure(0.32);

let loop: EngineLoop | null = null;
const pipeline = await GamePipeline.create(scene, camera, {
  settings: { froxelFog: false, clouds: 'off', bloom: 'energy-conserving', lens: false, ao: false, contactShadows: false },
  bloomStrength: 0.28,
  toneMapNode: (hdr) => agxGradeNode(hdr, grade),
  onFatal: load.fail,
  onLost: () => { loop?.stop(); location.reload(); },
});
const tier = pipeline.tier;
const small = tier === 'phone' || tier === 'low';
const renderer = pipeline.renderer;
renderer.domElement.style.touchAction = 'none';

await load.step('scene');
const sky = new GameSky(scene, pipeline, { hour: 18.22, clouds: false });
// Low evening sun placed ahead-left of the chase view (elev 14° avoids harsh flat orange sheen on meadow hills).
sky.sunOverride = { azimuth: 208, elevation: 14.0 };
sky.sunIntensity = 2.05;
sky.envIntensity = 0.38;
sky.hemiIntensity = 0.34;

const trail = new MeadowTrail();
const meadow = buildMeadowField(renderer, scene, { tier, trail });
const car = buildMeadowCar(scene, small);

// Distant woodland clusters seated deeply into the ridge crest (> 122 m, grounded dark trunks).
const woodlandGroup = new THREE.Group();
woodlandGroup.name = 'meadow: woodland';
{
  const trunkMat = new THREE.MeshStandardNodeMaterial({ color: 0x16110d, roughness: 0.96 });
  const crownMat = new THREE.MeshStandardNodeMaterial({ color: 0x162410, roughness: 0.96 });
  const nTrees = small ? 28 : 68;
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.42, 0.72, 6.2, 6), trunkMat, nTrees);
  const puffGeo = new THREE.IcosahedronGeometry(1, 1);
  const crowns = new THREE.InstancedMesh(puffGeo, crownMat, nTrees * 4);
  const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  let ci = 0;
  for (let i = 0; i < nTrees; i++) {
    const a = (i / nTrees) * Math.PI * 2 + Math.sin(i * 12.7) * 0.14;
    const dist = 124 + Math.abs(Math.sin(i * 5.3)) * 55;
    const x = Math.cos(a) * dist, z = Math.sin(a) * dist;
    const y = meadowHeight(x, z);
    const sc = 0.85 + Math.abs(Math.cos(i * 3.1)) * 0.75;
    q.setFromEuler(new THREE.Euler(0, i * 1.7, 0));
    mat.compose(v.set(x, y + 1.2 * sc, z), q, s.set(sc, sc, sc));
    trunks.setMatrixAt(i, mat);
    for (let k = 0; k < 4; k++) {
      const ox = Math.sin(i * 7.1 + k * 2.1) * 2.6 * sc;
      const oz = Math.cos(i * 4.7 + k * 2.3) * 2.2 * sc;
      const oy = (1.6 + k * 0.72) * sc;
      const sx = (3.8 + Math.abs(Math.sin(i + k * 1.9)) * 2.0) * sc;
      const sy = (2.1 + Math.abs(Math.cos(i + k * 1.3)) * 1.0) * sc;
      mat.compose(v.set(x + ox, y + oy, z + oz), q, s.set(sx, sy, sx * 0.9));
      crowns.setMatrixAt(ci++, mat);
    }
  }
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  woodlandGroup.add(trunks, crowns);
  scene.add(woodlandGroup);
}

const wheelTmp = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const wheelXZ = [{ x: 0, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 0 }];

const closeupPatch = buildBladeCloseupPatch(scene, 480, meadowHeight);
const isCloseup = params.get('mode') === 'closeup';
closeupPatch.group.visible = isCloseup;
if (isCloseup) {
  meadow.setVisible(false);
  car.group.visible = false;
}

let simTime = 0;
let autoDrive = params.get('auto') !== '0';
let camMode: CamMode = (['chase', 'eye', 'backlit', 'high', 'closeup'].includes(params.get('cam') ?? '') ? params.get('cam') : isCloseup ? 'closeup' : 'chase') as CamMode;
let grassOn = params.get('grass') !== '0';
let covOn = false;
let savedVis: [THREE.Object3D, boolean][] | null = null;
let savedBg: THREE.Scene['background'] = null;
const look = new THREE.Vector3();

function stepSim(dt: number): void {
  simTime += dt;
  car.drive(simTime, dt, meadowHeight);
  for (let i = 0; i < 4; i++) {
    car.wheelWorld(i, wheelTmp[i]);
    wheelXZ[i].x = wheelTmp[i].x;
    wheelXZ[i].z = wheelTmp[i].z;
  }
  trail.stampCar(car.state.x, car.state.z, car.state.yaw, wheelXZ, dt);
}

// Pre-run 18 seconds so sweeping curved tire tracks visibly trail behind the car on frame 1!
for (let i = 0; i < 270; i++) stepSim(1 / 15);

function updateCamera(): void {
  const s = car.state;
  const fwdX = Math.sin(s.yaw), fwdZ = Math.cos(s.yaw);
  const rightX = Math.cos(s.yaw), rightZ = -Math.sin(s.yaw);
  if (camMode === 'closeup') {
    const gy = meadowHeight(0, 0);
    camera.position.set(0.18, gy + 0.44, 1.38);
    look.set(-0.04, gy + 0.21, -0.08);
    camera.lookAt(look);
    return;
  }
  if (camMode === 'chase') {
    // Curbside chase camera proportions: ~6.8 m behind, ~2.35 m above ground, looking past car across the meadow.
    const cx = s.x - fwdX * 7.2 + rightX * 0.65;
    const cz = s.z - fwdZ * 7.2 + rightZ * 0.65;
    camera.position.set(cx, meadowHeight(cx, cz) + 2.35, cz);
    look.set(s.x + fwdX * 4.5, s.y + 0.85, s.z + fwdZ * 4.5);
  } else if (camMode === 'eye') {
    // Low human/crouching eye-level (~1.05 m high) looking closely past blades toward the car & tire tracks.
    const cx = s.x - fwdX * 4.8 + rightX * 1.95;
    const cz = s.z - fwdZ * 4.8 + rightZ * 1.95;
    camera.position.set(cx, meadowHeight(cx, cz) + 1.05, cz);
    look.set(s.x + fwdX * 1.2, s.y + 0.58, s.z + fwdZ * 1.2);
  } else if (camMode === 'backlit') {
    // Directly toward the low golden evening sun across the grass waves & car silhouette.
    const sunXZ = new THREE.Vector2(sky.sunDir.x, sky.sunDir.z).normalize();
    const cx = s.x - sunXZ.x * 8.5 + rightX * 2.0;
    const cz = s.z - sunXZ.y * 8.5 + rightZ * 2.0;
    camera.position.set(cx, meadowHeight(cx, cz) + 1.55, cz);
    look.set(s.x + sunXZ.x * 6.0, s.y + 0.65, s.z + sunXZ.y * 6.0);
  } else {
    // Elevated 20 m overview checking ring-edge invisibility and ground color match.
    const cx = s.x - fwdX * 20.0 + rightX * 10.0;
    const cz = s.z - fwdZ * 20.0 + rightZ * 10.0;
    camera.position.set(cx, meadowHeight(cx, cz) + 10.5, cz);
    look.set(s.x, s.y + 0.5, s.z);
  }
  camera.lookAt(look);
}

const lab = createLab('grass', [
  { kind: 'toggle', id: 'grass', label: 'Grass blades', value: grassOn, hotkey: 'KeyG', onChange: (v) => { grassOn = v; meadow.setVisible(v); } },
  {
    kind: 'select', id: 'cam', label: 'Camera', value: camMode,
    options: [
      { value: 'chase', label: 'Chase camera' },
      { value: 'eye', label: 'Eye level' },
      { value: 'backlit', label: 'Backlit sun' },
      { value: 'high', label: 'Edge check (20 m)' },
      { value: 'closeup', label: 'Close-up (480 blades)' },
    ],
    onChange: (v) => { camMode = v as CamMode; updateCamera(); },
  },
  { kind: 'slider', id: 'wind', label: 'Wind strength', min: 0, max: 2.2, step: 0.05, value: 1.0, onInput: (v) => { meadow.uniforms.wind.value = v; } },
  { kind: 'slider', id: 'density', label: 'Density', min: 0.3, max: 1.0, step: 0.05, value: 1.0, onInput: (v) => { meadow.uniforms.density.value = v; } },
  { kind: 'slider', id: 'sunEl', label: 'Sun height', min: 4, max: 35, step: 0.5, value: 12.0, unit: '°', onInput: (v) => { sky.sunOverride = { azimuth: sky.sunOverride?.azimuth ?? 208, elevation: v }; } },
  { kind: 'buttons', buttons: [{ id: 'clearTracks', label: 'Clear tracks', onClick: () => trail.clear() }] },
], { tier });
lab.setBackend(pipeline.backendName);
lab.panel.classList.add('collapsed');

const warmSun = new THREE.Color(1.0, 0.72, 0.42);
const duskSky = new THREE.Color(0.32, 0.44, 0.62);

function drawFrame(dt: number): void {
  updateCamera();
  sky.update(camera.position, dt);
  // Blend warm evening sun hue slightly by sun elevation (avoid overly orange wash across green meadow).
  const el = THREE.MathUtils.clamp(sky.sunDir.y, 0.05, 0.65);
  warmSun.setRGB(1.0, THREE.MathUtils.lerp(0.72, 0.94, el / 0.65), THREE.MathUtils.lerp(0.46, 0.84, el / 0.65)).multiplyScalar(1.32);
  duskSky.setRGB(0.28, 0.40, 0.58).multiplyScalar(THREE.MathUtils.lerp(0.85, 1.18, el / 0.65));
  meadow.update(renderer, camera, simTime, sky.sunDir, warmSun, duskSky, car.state.x, car.state.z, car.state.yaw);
  const pixelAngle = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5))) / Math.max(1, innerHeight);
  closeupPatch.update(simTime, sky.sunDir, warmSun, duskSky, pixelAngle);
  if (camMode === 'closeup') {
    meadow.setVisible(false);
    closeupPatch.group.visible = true;
    car.group.visible = false;
  } else {
    meadow.setVisible(grassOn);
    closeupPatch.group.visible = false;
    car.group.visible = !covOn;
  }
  pipeline.render(dt, undefined, { fogMul: covOn ? 0 : 0.05 });
}

await load.step('shaders');
meadow.setVisible(true);
drawFrame(0);
await pipeline.prewarm({ onProgress: load.prewarmProgress });
lab.apply();

let frames = 0;
let lastBladeLabel = '';
loop = new EngineLoop({
  probe: pipeline.perf,
  onFixedUpdate(dt) { if (autoDrive) stepSim(dt); },
  onRender(dt, _alpha, emaMs) {
    drawFrame(dt);
    if (frames++ % 20 === 0) {
      const s = pipeline.stats;
      const triTxt = Number.isFinite(s.triangles) ? `${(s.triangles / 1000).toFixed(0)}k tris` : (lastBladeLabel || 'indirect');
      lab.setStats(`${(1000 / emaMs).toFixed(0)} fps · ${s.draws} draws · ${triTxt}`);
      if (!Number.isFinite(s.triangles)) {
        void meadow.readCounts(renderer).then((c) => {
          const grassTris = c.lod0Drawn * 13 + c.lod1Drawn * 5 + c.lod2Tufts * 5 + c.underTufts * 5;
          lastBladeLabel = `${(c.totalBlades / 1000).toFixed(0)}k blades (${(grassTris / 1000).toFixed(0)}k tris)`;
        });
      }
    }
  },
});
loop.start();
await load.done();

(globalThis as Record<string, unknown>).__grass = {
  pipeline, sky, meadow, car, trail, camera, loop, lab,
  setCam(mode: CamMode) { camMode = mode; updateCamera(); },
  setGrass(on: boolean) { grassOn = on; meadow.setVisible(on); },
  setAuto(on: boolean) { autoDrive = on; },
  step(seconds: number) {
    for (let t = 0; t < seconds; t += 1 / 30) stepSim(1 / 30);
    drawFrame(1 / 30);
  },
  renderOnce() { drawFrame(0.016); },
  readCounts: () => meadow.readCounts(renderer),
  setCoverage(on: boolean) {
    covOn = on;
    meadow.setCoverageMode(on);
    woodlandGroup.visible = !on;
    car.group.visible = !on && camMode !== 'closeup';
    pipeline.setBloomStrength(on ? 1e-6 : 0.28);
    if (on) {
      if (!savedVis) {
        savedVis = [];
        for (const ch of scene.children) {
          if (ch === meadow.ground || ch === meadow.grassGroup || ch === woodlandGroup || ch === car.group) continue;
          savedVis.push([ch, ch.visible]);
          ch.visible = false;
        }
        savedBg = scene.background;
        scene.background = new THREE.Color(0x000000);
      }
      renderer.setClearColor(0x000000, 1);
    } else if (savedVis) {
      for (const [ch, v] of savedVis) ch.visible = v;
      savedVis = null;
      scene.background = savedBg;
    }
  },
  stats: () => ({ backend: pipeline.backendName, tier, camMode, grassOn, frames, compute: meadow.isCompute, ...pipeline.stats }),
};
