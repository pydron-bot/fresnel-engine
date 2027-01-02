import { measuring, meter } from '../compare/measure';
/**
 * Feature page: explosions, fire and smoke (`EffectsSystem`).
 *
 * A street corner with three cars. Buttons (or keys 1–4, 0): a car explosion, a chain of three, a burning wreck, and
 * a fire in the rain at night. Everything the effects draw is one instanced draw (+1 scene-colour copy for heat haze
 * on high / ultra), drawn in the pipeline's late layer after TAA and motion blur.
 * URL switches: `?backend=webgl`, `?tier=phone|low|medium|high|ultra`, `?hour=17.5`, `?wind=1`, `?auto=car|chain|wreck|rain`,
 * `?haze=0`, `?legacy=1` (the car explosion as Curbside draws it today, `CurbsideCarDamage.explosion` on the shared
 * particle pools: the "before" for comparisons).
 */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  DecalSystem, EffectsSystem, EngineLoop, FxPointLights, WeatherSystem, decalSinkFrom,
} from '../../../src/index';
import { GamePipeline, GameSky } from '../../../src/webgpu';
import { DebrisSystem, ParticleSystem } from '../../../src/index';
import { CarPartDebris } from '../../../src/kits/vehicles/index';
import { DynamicFlashLights } from '../../../src/webgpu/stylized/flashLights';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

const load = startLoading('explosions', [STAGE.renderer, STAGE.scene, STAGE.assets, STAGE.shaders, STAGE.warm]);
await load.step('renderer');
import { CurbsideCarDamage } from '../../curbside-city/carDamage';

const params = new URLSearchParams(location.search);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 1500);
camera.position.set(8.6, 3.8, 11.2);
camera.lookAt(0, 1.8, 0);

const pipeline = await GamePipeline.create(scene, camera, {
  ...(measuring ? {renderer:{trackTimestamp:true}} : {}),
  onFatal: load.fail,
});
await load.step('scene');
let dayHour = Number(params.get('hour') ?? 17.2);
const sky = new GameSky(scene, pipeline, { hour: dayHour });

// ---- the street corner
const asphalt = new THREE.MeshStandardNodeMaterial({ color: 0x2a2c30, roughness: 0.88 });
sky.clouds?.injectCloudShadows(asphalt);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), asphalt);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const concrete = new THREE.MeshStandardNodeMaterial({ color: 0x8b8e94, roughness: 0.82 });
const walk = new THREE.Mesh(new THREE.BoxGeometry(60, 0.16, 6), concrete);
walk.position.set(0, 0.08, -9);
walk.receiveShadow = true;
scene.add(walk);
const facade = [0x7b6f63, 0x5f6b78, 0x8a7a68, 0x4f5966].map((c) => new THREE.MeshStandardNodeMaterial({ color: c, roughness: 0.8 }));
[[-16, 14, 8], [-4, 22, 10], [9, 16, 9], [21, 26, 11]].forEach(([x, h, w], i) => {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 10), facade[i]);
  b.position.set(x, h / 2, -17);
  b.castShadow = b.receiveShadow = true;
  scene.add(b);
});
const poleMat = new THREE.MeshStandardNodeMaterial({ color: 0x3a3d42, roughness: 0.5, metalness: 0.6 });
for (const x of [-10, 4, 18]) {
  const p = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 6, 10), poleMat);
  p.position.set(x, 3, -6.6);
  p.castShadow = true;
  scene.add(p);
}

// ---- cars (Curbside's vehicle pack), each with a charred twin for after the blast
const CAR_SPOTS: [number, number, number][] = [[-6, 0, 0.5], [0.5, 0, 2], [7, 0, -0.5]];
const charred = new THREE.MeshStandardNodeMaterial({ color: 0x15120f, roughness: 0.95, metalness: 0.1 });
const cars: { live: THREE.Object3D; wreck: THREE.Object3D; x: number; z: number; paint: THREE.Color }[] = [];
await load.step('assets');
const stopDownloads = load.trackDownloads();
try {
  const gltf = await new GLTFLoader().loadAsync('../../assets/curbside/vehicles.glb');
  const kids = gltf.scene.children.filter((c) => c.type !== 'Light');
  CAR_SPOTS.forEach(([x, y, z], i) => {
    const src = kids[(i * 3) % Math.max(1, kids.length)];
    const live = src.clone(true);
    live.position.set(x, y, z);
    live.rotation.y = 1.35 + i * 0.35;
    live.traverse((o) => { o.castShadow = o.receiveShadow = true; });
    const wreck = live.clone(true);
    wreck.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = charred; });
    wreck.visible = false;
    scene.add(live, wreck);
    cars.push({ live, wreck, x, z, paint: new THREE.Color([0x9b1c1c, 0x1d4ed8, 0xd4d4d8][i]) });
  });
} catch (e) {
  console.warn('vehicles.glb not available, using boxes', e);
  CAR_SPOTS.forEach(([x, y, z], i) => {
    const mk = (m: THREE.Material) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.1, 1.8), m);
      body.position.y = 0.75;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.7, 1.6), m);
      cab.position.set(-0.2, 1.6, 0);
      g.add(body, cab);
      g.position.set(x, y, z);
      g.rotation.y = 0.2 * i;
      return g;
    };
    const paint = new THREE.Color([0x9b1c1c, 0x1d4ed8, 0xd4d4d8][i]);
    const live = mk(new THREE.MeshStandardNodeMaterial({ color: paint, roughness: 0.4 }));
    const wreck = mk(charred);
    wreck.visible = false;
    scene.add(live, wreck);
    cars.push({ live, wreck, x, z, paint });
  });
}

// ---- effects
const decals = new DecalSystem(scene, 64);
const lights = new FxPointLights(scene, 2, 2);
const fx = new EffectsSystem({ tier: pipeline.tier, lights, decals: decalSinkFrom(decals), settings: params.get('haze') === '0' ? { haze: false } : {} });
pipeline.setLateLayer(fx);

// `?legacy=1`: Curbside's current car explosion (the shared ParticleSystem pools in the main scene pass).
const legacy = params.get('legacy') === '1';
const legacyParticles = legacy ? new ParticleSystem(scene, 512, 512) : null;
const legacyDebris = legacy ? new DebrisSystem(scene, { maxChunks: 140 }) : null;
const legacyParts = legacy ? new CarPartDebris({ capacity: 96 }) : null;
if (legacyParts) scene.add(legacyParts.mesh);
const legacyDamage = legacy
  ? new CurbsideCarDamage({ particles: legacyParticles!, flashes: new DynamicFlashLights(), decals, debris: legacyDebris!, carDebris: legacyParts!, rand: Math.random, fxScale: pipeline.tier === 'phone' ? 0.5 : 1 })
  : null;
const weather = new WeatherSystem(scene, 700, 0);

// ---- scenarios (timed in sim time, no timers)
type Pending = { at: number; car: number };
const pending: Pending[] = [];
const fires: number[] = [];
let simTime = 0;
let night = false;

function explodeCar(i: number): void {
  const c = cars[i];
  if (!c || !c.live.visible) return;
  c.live.visible = false;
  c.wreck.visible = true;
  const d = c.paint;
  if (legacyDamage) {
    legacyDamage.explosion(c.x, c.z, 0, c.paint.getHex());
    return;
  }
  fx.explosions.spawn(c.x, 0.2, c.z, { scale: 1, ground: 0, debris: { r: d.r * 0.18 + 0.02, g: d.g * 0.18 + 0.02, b: d.b * 0.18 + 0.02 } });
  fires.push(fx.fires.start(c.x, 0.7, c.z, { size: 2.4, intensity: 0.8 }));
}

function reset(): void {
  fx.clear();
  fires.length = 0;
  pending.length = 0;
  for (const c of cars) { c.live.visible = true; c.wreck.visible = false; }
  setNight(false);
}

function setNight(on: boolean): void {
  night = on;
  sky.hour = on ? 23.4 : dayHour;
  sky.rain = on ? 1 : 0;
  weather.setMode(on ? 'rain' : 'clear', true);
  fx.setRain(on ? 1 : 0);
}

function trigger(name: string): void {
  if (name === 'reset') return reset();
  reset();
  if (name === 'car') explodeCar(1);
  else if (name === 'chain') {
    explodeCar(0);
    pending.push({ at: simTime + 0.55, car: 1 }, { at: simTime + 1.05, car: 2 });
  } else if (name === 'wreck') {
    const c = cars[1];
    c.live.visible = false;
    c.wreck.visible = true;
    fires.push(fx.fires.start(c.x, 0.6, c.z, { size: 3.4 }));
    fx.smoke.column(c.x, 2.4, c.z, { seconds: 600, scale: 1.1, darkness: 0.95, rate: 4, heat: 0.6 });
  } else if (name === 'rain') {
    setNight(true);
    const c = cars[1];
    c.live.visible = false;
    c.wreck.visible = true;
    fires.push(fx.fires.start(c.x, 0.6, c.z, { size: 3.2 }));
    fires.push(fx.fires.start(-10.5, 0.2, -6, { size: 0.9, intensity: 0.8 })); // a burning bin
  }
}

// ---- the lab
const wind = new THREE.Vector2(1.6, 0.7);
const captureFrames=meter(pipeline);
const lab = createLab('explosions', [
  {
    kind: 'buttons', label: 'Scenarios',
    buttons: [
      { id: 'car', label: 'Car explosion', hotkey: 'Digit1', onClick: () => trigger('car') },
      { id: 'chain', label: 'Chain of three', hotkey: 'Digit2', onClick: () => trigger('chain') },
      { id: 'wreck', label: 'Burning wreck', hotkey: 'Digit3', onClick: () => trigger('wreck') },
      { id: 'rain', label: 'Fire in rain at night', hotkey: 'Digit4', onClick: () => trigger('rain') },
      { id: 'reset', label: 'Reset', hotkey: 'Digit0', onClick: () => trigger('reset') },
    ],
  },
  { kind: 'section', label: 'Scene' },
  {
    kind: 'slider', id: 'hour', label: 'Time of day', min: 0, max: 24, step: 0.1, value: 17.2, unit: ' h',
    onInput: (v) => { dayHour = v; if (!night) sky.hour = v; },
  },
  { kind: 'slider', id: 'wind', label: 'Wind', min: 0, max: 4, step: 0.1, value: 1, unit: '×', onInput: (v) => wind.set(1.6 * v, 0.7 * v) },
  { kind: 'section', label: 'Compare (reloads the page)' },
  { kind: 'toggle', id: 'haze', label: 'Heat haze (high and ultra tiers)', value: true, reload: true },
  { kind: 'toggle', id: 'legacy', label: "Curbside's legacy car explosion", value: false, reload: true },
], { tier: pipeline.tier });
lab.setBackend(pipeline.backendName);

// ---- compile everything before the first frame (the wrecks, the lights, the effects' late pass)
stopDownloads();
await load.step('shaders');
await pipeline.prewarm({ onProgress: load.prewarmProgress, includeHidden: true });
lab.apply();

let frames = 0;
const loop = new EngineLoop({
  probe: pipeline.perf,
  onFixedUpdate(dt) {
    simTime += dt;
    for (let i = pending.length - 1; i >= 0; i--) {
      if (simTime >= pending[i].at) { explodeCar(pending[i].car); pending.splice(i, 1); }
    }
  },
  onRender(dt, _alpha, emaMs) {
    sky.update(camera.position, dt);
    weather.update(dt, camera.position, wind.x, wind.y);
    decals.update(dt);
    fx.setWind(wind.x, wind.y);
    fx.setLighting(sky.sunDir, sky.sunColor, sky.skyZenith, sky.night);
    fx.update(dt, camera);
    if (legacyParticles) { legacyParticles.update(dt, wind.x, wind.y); legacyDebris!.update(dt); legacyParts!.update(dt); }
    lights.update(dt);
    pipeline.render(dt);
    frames++;
    if (frames % 15 === 0) {
      const s = pipeline.stats;
      lab.setStats(`${(1000 / emaMs).toFixed(0)} fps · ${s.draws} draws · ${(s.triangles / 1000).toFixed(0)}k tris · ${fx.particles.drawnCount} particles${night ? ' · rain' : ''}`);
    }
  },
});
const auto = params.get('auto');
if (captureFrames) {
  if (auto) trigger(auto);
  captureFrames(ms => loop.step(ms));
}
else loop.start();
await load.done();
if (!captureFrames && auto) trigger(auto);
if (!captureFrames && !auto) {
  // On touch the scenarios are behind the closed panel. Show one direct
  // replay action without forcing a flash, or starting any effects at load.
  const demo = document.createElement('button');
  demo.className = 'pill';
  demo.textContent = 'Play chain reaction';
  demo.style.cssText = 'position:fixed;bottom:max(20px,env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);min-height:44px;z-index:14';
  demo.onclick = () => trigger('chain');
  document.body.append(demo);
}

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: pipeline.backendName, frames, tier: pipeline.tier, particles: fx.particles.drawnCount, fxActive: fx.active, ...pipeline.stats }),
  trigger,
  pipeline,
  sky,
  fx,
  camera,
};
