import { measuring, meter } from '../compare/measure';
/**
 * Feature page: Evening meadow grass.
 * One sunlit evening meadow with a moving car leaving real tire-press tracks, thin curved blades
 * matched to exact ground albedo underneath, wind waves, backlit translucency, and a long edge-free fade.
 * URL: `?cam=chase|eye|backlit|high|closeup`, `?grass=0|1`, `?wind=`, `?tier=`, `?backend=webgl`, `?auto=0`.
 */
import * as THREE from 'three/webgpu';
import { agxGradeNode, createAgxGradeUniforms, EngineLoop, yieldToPaint } from '../../../src/index';
import { GamePipeline, GameSky } from '../../../src/webgpu';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';
import { startAgain } from '../moments';
import { buildMeadowCar } from './car';
import { meadowHeight, MeadowTrail } from './meadow';
import { buildMeadowField } from './meadowField';
import { buildMeadowFlora } from './meadowFlora';
import { buildBladeCloseupPatch } from './realBlade';
import { buildHyperTextureLibrary } from '../../../src/webgpu/foliage/hyperTextures';
import { buildHyperForest, type HyperTreeSpot } from '../../../src/webgpu/foliage/hyperTrees';
import { buildHyperUndergrowth, type UndergrowthSpot } from '../../../src/webgpu/foliage/hyperUndergrowth';
import { buildWind } from '../../../src/webgpu/foliage/wind';

type CamMode = 'chase' | 'eye' | 'three' | 'backlit' | 'high' | 'closeup';

const params = new URLSearchParams(location.search);
const load = startLoading('grass', [STAGE.renderer, STAGE.scene, STAGE.shaders, STAGE.warm], { recovers: true });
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
  ...(measuring ? {renderer:{trackTimestamp:true}} : {}),
  settings: { froxelFog: false, clouds: 'off', bloom: 'energy-conserving', lens: false, ao: false, contactShadows: false },
  bloomStrength: 0.16,
  toneMapNode: (hdr) => agxGradeNode(hdr, grade),
  onFatal: load.fail,
  onLost: () => { loop?.stop(); startAgain('grass'); },
});
const tier = pipeline.tier;
const small = tier === 'phone' || tier === 'low';
const renderer = pipeline.renderer;
renderer.domElement.style.touchAction = 'none';

await load.step('scene');
const sky = new GameSky(scene, pipeline, { hour: 18.22, clouds: false });
// Low evening sun placed ahead-left of the chase view (review mends unified with meadow & tree lighting).
const SUN_HEIGHT = 12;
sky.sunOverride = { azimuth: 208, elevation: SUN_HEIGHT };
sky.sunIntensity = 2.05;
sky.envIntensity = 0.38;
sky.hemiIntensity = 0.34;

const trail = new MeadowTrail();
const meadow = buildMeadowField(renderer, scene, { tier, trail });
const car = buildMeadowCar(scene, small);

// Real engine-generated woodland trees & broadleaf shrubs (replaces gray icosahedron boulder blobs!).
const woodlandGroup = new THREE.Group();
woodlandGroup.name = 'meadow: woodland';
const texLib = buildHyperTextureLibrary(256, 256);
const windField = buildWind();
const zeroMotor = new THREE.Vector4(0, 0, 0, 0);
const treeSpots: HyperTreeSpot[] = [];
const shrubSpots: UndergrowthSpot[] = [];
// Favor lush rounded oak, maple & birch silhouettes so distant ridges read naturally without sparse spruce spikes.
const WOODLAND_SPECIES = ['oak', 'maple', 'oak', 'birch'] as const;
{
  const nGroves = small ? 6 : 16;
  for (let g = 0; g < nGroves; g++) {
    const ga = (g / nGroves) * Math.PI * 2 + Math.sin(g * 7.3) * 0.16;
    const gDist = 96 + Math.abs(Math.sin(g * 4.1)) * 48;
    const gx = Math.cos(ga) * gDist;
    const gz = Math.sin(ga) * gDist;
    const treesInGrove = small ? 2 : 4;
    for (let k = 0; k < treesInGrove; k++) {
      const ang = k * 1.9 + g * 1.3;
      const rad = k === 0 ? 0 : 6.5 + (Math.abs(Math.sin(g * 5.7 + k * 3.1)) * 11);
      const x = gx + Math.cos(ang) * rad;
      const z = gz + Math.sin(ang) * rad;
      const y = meadowHeight(x, z) - 0.55;
      const sp = WOODLAND_SPECIES[(g + k) % WOODLAND_SPECIES.length];
      const sc = 1.10 + Math.abs(Math.cos(g * 3.1 + k * 2.7)) * 0.62;
      treeSpots.push({
        x, y, z,
        rotY: (g * 1.9 + k * 2.4) % (Math.PI * 2),
        scaleXZ: sc * (0.98 + Math.abs(Math.sin(g + k)) * 0.22),
        scaleY: sc * (0.88 + Math.abs(Math.cos(g * 2 + k)) * 0.20),
        species: sp,
        seed: g * 31 + k * 7 + 1,
      });
    }
    const nShrubs = small ? 1 : 3;
    for (let k = 0; k < nShrubs; k++) {
      const ang = ga + (k - 1) * 0.15 + Math.sin(g + k) * 0.08;
      const rad = Math.max(76, gDist - 10 - Math.abs(Math.sin(g * 2.9 + k * 4.1)) * 16);
      const x = Math.cos(ang) * rad;
      const z = Math.sin(ang) * rad;
      shrubSpots.push({
        x, y: meadowHeight(x, z) - 0.25, z,
        scale: 1.8 + Math.abs(Math.cos(g * 4.3 + k * 1.7)) * 1.5,
        rotY: (g * 2.3 + k * 1.9) % (Math.PI * 2),
        seed: (g * 0.29 + k * 0.41) % 1,
      });
    }
  }
}
const hyperForest = buildHyperForest(treeSpots, [], renderer, windField, texLib, { impostorCell: 64 });
const hyperShrubs = buildHyperUndergrowth(
  { grass: [], tallGrass: [], shrubs: shrubSpots, hedges: [], flowers: [], groundcover: [], ferns: [] },
  windField,
  texLib,
);
woodlandGroup.add(hyperForest.group, hyperShrubs.group);
scene.add(woodlandGroup);

const wheelTmp = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const wheelXZ = [{ x: 0, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 0 }, { x: 0, z: 0 }];

const closeupPatch = buildBladeCloseupPatch(scene, 480, meadowHeight);
const isCloseup = params.get('mode') === 'closeup';
closeupPatch.group.visible = isCloseup;
if (isCloseup) {
  meadow.setVisible(false);
  car.group.visible = false;
}

/** The car's time, and the wind's, which goes on when the car stands. */
let simTime = 0, windTime = 0;
let autoDrive = params.get('auto') !== '0';
let camMode: CamMode = (['chase', 'eye', 'three', 'backlit', 'high', 'closeup'].includes(params.get('cam') ?? '') ? params.get('cam') : isCloseup ? 'closeup' : 'chase') as CamMode;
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
windTime = simTime;
const flora = buildMeadowFlora(scene, trail, tier, {
  x: car.state.x, z: car.state.z,
  fwdX: Math.sin(car.state.yaw), fwdZ: Math.cos(car.state.yaw),
  rightX: Math.cos(car.state.yaw), rightZ: -Math.sin(car.state.yaw),
});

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
  } else if (camMode === 'three') {
    // 3 m up checking that meadow and hill meet cleanly with no dark horizon line.
    const cx = s.x - fwdX * 10.5 + rightX * 3.0;
    const cz = s.z - fwdZ * 10.5 + rightZ * 3.0;
    camera.position.set(cx, meadowHeight(cx, cz) + 3.0, cz);
    look.set(s.x + fwdX * 8.0, s.y + 1.2, s.z + fwdZ * 8.0);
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

const measure = meter(pipeline);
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
  { kind: 'slider', id: 'sunEl', label: 'Sun height', min: 4, max: 35, step: 0.5, value: SUN_HEIGHT, unit: '°', onInput: (v) => { sky.sunOverride = { azimuth: sky.sunOverride?.azimuth ?? 208, elevation: v }; } },
  { kind: 'buttons', buttons: [{ id: 'clearTracks', label: 'Clear tracks', onClick: () => trail.clear() }] },
], { tier });
lab.setBackend(pipeline.backendName);
lab.panel.classList.add('collapsed');

const warmSun = new THREE.Color(1.0, 0.72, 0.42);
const duskSky = new THREE.Color(0.32, 0.44, 0.62);
const treeSun = new THREE.Color(0.55, 0.44, 0.28);

function drawFrame(dt: number): void {
  windTime += dt;
  updateCamera();
  // What is shown is settled first: blades that are not shown are not sorted out for this camera either.
  const closeup = camMode === 'closeup';
  meadow.setVisible(grassOn && !closeup);
  flora.setVisible(grassOn && !closeup && !covOn);
  closeupPatch.group.visible = closeup;
  car.group.visible = !closeup && !covOn;
  sky.update(camera.position, dt);
  // Same sun intensity/hue lights sky, trees, ground, grass blades, seed heads, and wildflowers.
  const el = THREE.MathUtils.clamp(sky.sunDir.y, 0.05, 0.65);
  warmSun.setRGB(1.0, THREE.MathUtils.lerp(0.72, 0.94, el / 0.65), THREE.MathUtils.lerp(0.46, 0.84, el / 0.65)).multiplyScalar(1.32);
  duskSky.setRGB(0.28, 0.40, 0.58).multiplyScalar(THREE.MathUtils.lerp(0.85, 1.18, el / 0.65));
  meadow.update(renderer, camera, windTime, sky.sunDir, warmSun, duskSky, car.state.x, car.state.z, car.state.yaw);
  flora.update(windTime, meadow.uniforms.wind.value, sky.sunDir, warmSun, duskSky, camera.position.x, camera.position.z);
  windField.update(Math.max(0.001, dt), windTime, meadow.uniforms.wind.value, camera, zeroMotor);
  treeSun.copy(warmSun).multiplyScalar(0.38);
  hyperForest.update(camera, {
    season: 'Summer', sunDir: sky.sunDir, sunColor: treeSun, windAnim: true,
    lodBias: 1.85, forceLod: -1, smoothLod: true, impostors: true, culling: true,
    debugMode: 'off', snow: 0, wetness: 0, sssStrength: 0.22, gameBudget: false,
    crossFadeMode: 'ign', variability: true, deepSummer: true,
  });
  hyperShrubs.update({
    season: 'Summer', sunDir: sky.sunDir, sunColor: treeSun, windAnim: true,
    snow: 0, wetness: 0, sssStrength: 0.22, showGrass: false, showShrubs: true, showDetails: false,
  });
  const pixelAngle = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5))) / Math.max(1, innerHeight);
  closeupPatch.update(windTime, sky.sunDir, warmSun, duskSky, pixelAngle);
  pipeline.render(dt, undefined, { fogMul: covOn ? 0 : 0.05 });
}

await load.step('shaders');
// Bake sky environment and hyper-foliage impostor atlases in paced steps before prewarm so startup never floods the GPU queue.
await sky.prepareEnvironment(yieldToPaint);
await hyperForest.prepareImpostors?.(yieldToPaint);
// The close-up and the trees' other levels too, so that nothing is compiled when a camera is chosen.
await pipeline.prewarm({ includeHidden: true, sliceMs: 60, onProgress: load.prewarmProgress });
drawFrame(0);
lab.apply();

let frames = 0;
let lastBladeLabel = '';
loop = new EngineLoop({
  probe: pipeline.perf,
  // The car follows a line and collides with nothing, so it moves with the picture: in fixed steps it would judder on
  // a screen that is not a multiple of 60 Hz.
  onFixedUpdate() {},
  onRender(dt, _alpha, emaMs) {
    if (autoDrive) stepSim(dt);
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
if(measure)measure(ms=>loop!.step(ms));
else loop.start();
await load.done();

(globalThis as Record<string, unknown>).__fresnel = (globalThis as Record<string, unknown>).__grass = {
  pipeline, sky, meadow, car, trail, camera, loop, lab,
  setCam(mode: CamMode) { camMode = mode; updateCamera(); },
  setCustomCam(px: number, py: number, pz: number, tx: number, ty: number, tz: number) {
    camera.position.set(px, py, pz);
    camera.lookAt(tx, ty, tz);
    camera.updateMatrixWorld();
    const el = THREE.MathUtils.clamp(sky.sunDir.y, 0.05, 0.65);
    warmSun.setRGB(1.0, THREE.MathUtils.lerp(0.76, 0.94, el / 0.65), THREE.MathUtils.lerp(0.56, 0.86, el / 0.65)).multiplyScalar(sky.sunIntensity);
    duskSky.setRGB(0.28, 0.40, 0.56).multiplyScalar(THREE.MathUtils.lerp(0.88, 1.15, el / 0.65));
    meadow.update(renderer, camera, simTime, sky.sunDir, warmSun, duskSky, car.state.x, car.state.z, car.state.yaw);
    flora.update(simTime, meadow.uniforms.wind.value, sky.sunDir, warmSun, duskSky, camera.position.x, camera.position.z);
    pipeline.render(0.016, undefined, { fogMul: 0.05 });
  },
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
    flora.setVisible(!on && grassOn && camMode !== 'closeup');
    woodlandGroup.visible = !on;
    car.group.visible = !on && camMode !== 'closeup';
    pipeline.setBloomStrength(on ? 1e-6 : 0.16);
    if (on) {
      if (!savedVis) {
        savedVis = [];
        for (const ch of scene.children) {
          if (ch === meadow.ground || ch === meadow.grassGroup || ch === flora.group || ch === woodlandGroup || ch === car.group) continue;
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
