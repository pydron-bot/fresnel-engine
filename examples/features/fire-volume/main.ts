import { measuring, meter } from '../compare/measure';
/**
 * Feature page: experimental WebGPU volumetric fire, smoke & explosions (`FireVolume`).
 *
 * URL switches: `?backend=webgl`, `?tier=ultra|high|phone`, `?rain=0..1`, `?hour=12|22`, `?distance=8..100`,
 * `?auto=burn|blast|none`.
 */
import * as THREE from 'three/webgpu';
import { EffectsSystem, EngineLoop, FxPointLights } from '../../../src/index';
import { GamePipeline, GameSky, tierFromUrlOrDevice } from '../../../src/webgpu';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';
import { FIRE_VOLUME_PAGE } from './settings';
import type { FireVolume } from '../../../src/experimental/fireVolume';

const load = startLoading('fire-volume', [STAGE.renderer, STAGE.scene, STAGE.shaders, STAGE.warm]);
await load.step('renderer');

const params = new URLSearchParams(location.search);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.1, 800);
/** Where the fire is seen from: the same way at any distance, m. */
let distance = Number(params.get('distance') ?? 15);
const scenePreset = (params.get('scene') ?? 'car') as 'car' | 'candle' | 'torch' | 'hearth';
let flameSkin = params.get('flameSkin') === '1';
const PRESET_SPEC = {
  car: { size: 1.9, y: 0.9, z: 0.7, lookY: 1.6, intensity: 1.0 },
  candle: { size: 0.28, y: 0.95, z: 0.0, lookY: 1.08, intensity: 0.75 },
  torch: { size: 0.55, y: 1.15, z: 0.0, lookY: 1.4, intensity: 1.0 },
  hearth: { size: 1.3, y: 0.45, z: 0.0, lookY: 0.9, intensity: 1.2 },
} as const;
const activeSpec = PRESET_SPEC[scenePreset] ?? PRESET_SPEC.car;
function lookFrom(d: number): void {
  distance = d;
  camera.position.set(0, activeSpec.lookY, 0).addScaledVector(new THREE.Vector3(8.5, 2.2, 12).normalize(), d);
  camera.lookAt(0, activeSpec.lookY, 0);
}
lookFrom(distance);

// A computer shows what the page is about; a phone, a tablet and `?tier=` keep their own level.
const tier = params.has('tier') || params.has('preset') || tierFromUrlOrDevice() !== 'high' ? tierFromUrlOrDevice() : 'ultra';
const pipeline = await GamePipeline.create(scene, camera, {
  ...(measuring ? {renderer:{trackTimestamp:true}} : {}),
  tier,
  onFatal: (m) => {
    load.fail(m);
    document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:auto 10px 10px 10px;color:#fca5a5">${m}</pre>`);
  },
});
await load.step('scene');

let dayHour = Number(params.get('hour') ?? 21.5);
const sky = new GameSky(scene, pipeline, { hour: dayHour });

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(240, 240),
  new THREE.MeshStandardNodeMaterial({ color: 0x2b2f36, roughness: 0.86, metalness: 0.04 }),
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

// Car-sized reference box to demonstrate scene-depth composition
const body = new THREE.Mesh(
  new THREE.BoxGeometry(1.9, 1.35, 4.3),
  new THREE.MeshStandardNodeMaterial({ color: 0x8e2e26, roughness: 0.42, metalness: 0.35 }),
);
body.position.set(0, 0.675, -0.5);
body.visible = scenePreset === 'car';
body.castShadow = true;
body.receiveShadow = true;
scene.add(body);

// Minimal prop stand for candle / torch / hearth comparisons (Job 306 Part B).
if (scenePreset !== 'car') {
  const standH = scenePreset === 'candle' ? 0.9 : scenePreset === 'torch' ? 1.1 : 0.35;
  const standW = scenePreset === 'candle' ? 0.09 : scenePreset === 'torch' ? 0.14 : 1.15;
  const stand = new THREE.Mesh(
    new THREE.CylinderGeometry(standW * 0.5, standW * 0.6, standH, 16),
    new THREE.MeshStandardNodeMaterial({ color: scenePreset === 'candle' ? 0xe8dfd0 : 0x3b3530, roughness: 0.78 }),
  );
  stand.position.set(0, standH * 0.5, 0);
  scene.add(stand);
}

const fxLights = new FxPointLights(scene, 4);
const effects = new EffectsSystem({ tier: pipeline.tier, lights: fxLights });
pipeline.setLateLayer(effects);

// Ultra on WebGPU only: every other tier burns `FireFx` particles and downloads nothing of it.
let volume: FireVolume | null = null;
const backend = pipeline.renderer.backend as { isWebGPUBackend?: boolean } | undefined;
if (pipeline.tier === 'ultra' && backend?.isWebGPUBackend) {
  const mod = await import('../../../src/experimental/fireVolume');
  volume = await mod.FireVolume.create({
    renderer: pipeline.renderer,
    lateLayer: effects,
    fallback: effects.fires,
    lights: fxLights,
    flameSkin,
    ...FIRE_VOLUME_PAGE,
    ...(scenePreset !== 'car' ? { voxelSize: scenePreset === 'candle' ? 0.06 : scenePreset === 'torch' ? 0.08 : 0.12 } : {}),
  });
}

let fireHandle = -1;
let windStrength = 2.0;
let rainAmount = Number(params.get('rain') ?? 0);
let fogDensity = 0.008;

function syncEnv(): void {
  sky.hour = dayHour;
  sky.rain = rainAmount;
  effects.setLighting(sky.sunDir, sky.sunColor, sky.skyZenith, sky.night);
  effects.setWind(windStrength, 0.6);
  effects.fires.rain = rainAmount;
  if (volume) {
    volume.setLighting(sky.sunDir, sky.sunColor, sky.skyZenith, sky.night);
    volume.setWind(windStrength, 0.6);
    volume.setRain(rainAmount);
    volume.setFog(sky.skyZenith, fogDensity, 10);
  }
}

function lightCar(): void {
  if (fireHandle >= 0) return;
  fireHandle = volume
    ? volume.start(0, activeSpec.y, activeSpec.z, { size: activeSpec.size, intensity: activeSpec.intensity })
    : effects.fires.start(0, activeSpec.y, activeSpec.z, { size: activeSpec.size, intensity: activeSpec.intensity });
}

function extinguish(): void {
  if (fireHandle < 0) return;
  if (volume) volume.stop(fireHandle);
  else effects.fires.stop(fireHandle);
  fireHandle = -1;
}

function blast(): void {
  // (No room in the voxel budget for one more yet: the particles'.)
  if (!volume || volume.trigger(0, 0.4, 1.0, { scale: 1.0 }) < 0) effects.explosions.spawn(0, 0.4, 1.0, { scale: 1.0, ground: 0 });
}

const measure = meter(pipeline);
const lab = createLab('fire-volume', [
  {kind:'toggle',id:'burning',label:'Burning',value:params.get('auto')!=='none',onChange:v=>{if(!v){extinguish();volume?.clear()}else lightCar()}},
  {kind:'toggle',id:'flameSkin',label:'Folded flame skin',value:flameSkin,onChange:v=>{flameSkin=v;volume?.setFlameSkin(v);}},
  {
    kind: 'buttons',
    label: 'Scenarios',
    buttons: [
      { id: 'burn', label: 'Light car', hotkey: 'Digit1', onClick: lightCar },
      { id: 'blast', label: 'Explosion', hotkey: 'Digit2', onClick: blast },
      { id: 'stop', label: 'Extinguish', hotkey: 'Digit0', onClick: extinguish },
    ],
  },
  // (From 40 m on the fire is particles, and nothing of the volume is worked out or kept.)
  { kind: 'slider', id: 'distance', label: 'Distance', min: 0.5, max: 100, step: 0.5, value: distance, unit: ' m', onInput: lookFrom },
  { kind: 'section', label: 'Environment' },
  { kind: 'slider', id: 'hour', label: 'Time of day', min: 0, max: 24, step: 0.25, value: dayHour, unit: ' h', onInput: (v: number) => { dayHour = v; syncEnv(); } },
  { kind: 'slider', id: 'wind', label: 'Wind', min: 0, max: 14, step: 0.5, value: windStrength, unit: ' m/s', onInput: (v: number) => { windStrength = v; syncEnv(); } },
  { kind: 'slider', id: 'rain', label: 'Rain', min: 0, max: 1, step: 0.05, value: rainAmount, onInput: (v: number) => { rainAmount = v; syncEnv(); } },
  { kind: 'slider', id: 'fog', label: 'Fog', min: 0, max: 0.04, step: 0.002, value: fogDensity, onInput: (v: number) => { fogDensity = v; syncEnv(); } },
], { tier: pipeline.tier });
lab.setBackend(pipeline.backendName);

await load.step('shaders');
syncEnv();
if (volume) volume.ensurePrewarmBindings(camera);
await pipeline.prewarm({ onProgress: load.prewarmProgress, includeHidden: true });
lab.apply();

const auto = params.get('auto');

if (auto === 'blast') blast();

let frames = 0;
let time = 0;
/** For `scripts/fire-volume-check.mjs`. */
(window as unknown as { fireLab: unknown }).fireLab = {
  get frames() { return frames; },
  get time() { return time; },
  play(what: string) { if (what === 'burn') lightCar(); else if (what === 'blast') blast(); else if (what === 'far') { lookFrom(80); lightCar(); } else if (what === 'mid') lookFrom(35); else if (what === 'close') lookFrom(10); else if (what === 'end') { lookFrom(35); extinguish(); } else if (what === 'out') { extinguish(); volume?.clear(); } },
  setFlameSkin(on: boolean) { flameSkin = on; volume?.setFlameSkin(on); },
  lookFrom,
  look: () => ({ volume: !!volume, flameSkin, drawn: effects.active, voxels: volume?.stats().activeVoxels ?? 0, voxelSize: volume?.stats().voxelSize ?? 0, burning: volume?.stats().volumetricFires ?? 0, memory: volume?.stats().estimatedMemoryBytes ?? 0, slices: volume?.stats().sliceBytes ?? 0 }),
};
const loop = new EngineLoop({
  probe: pipeline.perf,
  onFixedUpdate() {},
  onRender(dt, _alpha, emaMs) {
    sky.update(camera.position, dt);
    syncEnv();
    fxLights.update(dt);
    effects.update(dt, camera); // (And the volume, which is in it.)
    pipeline.render(dt);
    frames++;
    time += dt;
    if (frames % 15 === 0) {
      if (volume) {
        const s = volume.stats();
        lab.setStats(`${(1000 / emaMs).toFixed(0)} fps · vol ${s.volumetricFires} · vox ${s.activeVoxels.toLocaleString()} of ${s.voxelSize.toFixed(2)} m · ${((s.estimatedMemoryBytes) / 1048576).toFixed(0)} MiB · slice ${(s.sliceRectFraction * 100).toFixed(0)}% · f16 ${s.useF16 ? 'on' : 'f32'}`);
      } else {
        lab.setStats(`${(1000 / emaMs).toFixed(0)} fps · FireFx particles (${effects.fires.active} burning); the volume is Ultra's on WebGPU: ?tier=ultra`);
      }
    }
  },
});
if(measure)measure(ms=>loop!.step(ms));
else loop.start();
await load.done();
addEventListener('beforeunload', () => { loop.stop(); effects.dispose(); pipeline.dispose(); });
