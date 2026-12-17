/**
 * Fresnel Engine — SFX Lab 3-Way VFX Comparison (`examples/vfx-sfxlab/main.ts`):
 *
 * Shows the same car explosion, burning wreck, and smoke column side-by-side 3 ways:
 *   Left  (x = -9.5): Legacy Curbside (`CurbsideCarDamage` + `ParticleSystem` in main pass)
 *   Mid   (x =  0.0): `EffectsSystem` procedural (`ext/vfx-explosions`, 1 draw in `LateLayer`)
 *   Right (x = +9.5): `EffectsSystem` + SFX Lab baked 8×8 flipbooks (+ Option B volumetric hero on High/Ultra)
 *
 * URL switches:
 *   ?backend=webgpu|webgl
 *   ?tier=phone|low|medium|high|ultra
 *   ?auto=explosion|wreck|smoke|volumetric|stress1|stress10|parity
 *   ?hour=17.2
 */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  DebrisSystem,
  DecalSystem,
  EffectsSystem,
  EngineLoop,
  ENGINE_VERSION,
  FxPointLights,
  ParticleSystem,
  SfxVolumetricHero,
  decalSinkFrom,
  type QualityTier,
} from '../../src/index';
import {
  CarPartDebris,
} from '../../src/kits/vehicles/index';
import { GamePipeline, GameSky } from '../../src/webgpu';
import { DynamicFlashLights } from '../../src/webgpu/stylized/flashLights';
import { CurbsideCarDamage } from '../curbside-city/carDamage';

const params = new URLSearchParams(location.search);
const isParity = params.get('auto') === 'parity';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(isParity ? 45 : 46, innerWidth / innerHeight, 0.1, 1500);
const DEFAULT_CAM_POS = new THREE.Vector3(0, 7.2, 26.5);
const DEFAULT_CAM_LOOK = new THREE.Vector3(0, 2.4, 0);
camera.position.copy(DEFAULT_CAM_POS);
camera.lookAt(DEFAULT_CAM_LOOK);

const pipeline = await GamePipeline.create(scene, camera, {
  onFatal: (m) => {
    document.body.insertAdjacentHTML(
      'beforeend',
      `<pre style="position:fixed;inset:auto 10px 10px 10px;color:#fca5a5;white-space:pre-wrap;z-index:30">${m}</pre>`,
    );
  },
});

const dayHour = Number(params.get('hour') ?? 17.4);
const sky = isParity ? null : new GameSky(scene, pipeline, { hour: dayHour });
if (isParity) {
  scene.background = new THREE.Color(0x040508);
  const amb = new THREE.AmbientLight(0xffffff, 0.2);
  scene.add(amb);
}

// ---- Street backdrop (hidden in parity mode so only the volumetric plume renders)
const envGroup = new THREE.Group();
envGroup.visible = !isParity;
scene.add(envGroup);

const asphalt = new THREE.MeshStandardNodeMaterial({ color: 0x26282d, roughness: 0.88 });
sky?.clouds?.injectCloudShadows(asphalt);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), asphalt);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
envGroup.add(ground);

const concrete = new THREE.MeshStandardNodeMaterial({ color: 0x82858c, roughness: 0.84 });
const walk = new THREE.Mesh(new THREE.BoxGeometry(64, 0.16, 6), concrete);
walk.position.set(0, 0.08, -9);
walk.receiveShadow = true;
envGroup.add(walk);

const facade = [0x6e6258, 0x566270, 0x7a6c5c, 0x485260].map(
  (c) => new THREE.MeshStandardNodeMaterial({ color: c, roughness: 0.82 }),
);
[[-19, 15, 9], [-6.5, 22, 10], [6.5, 18, 9], [19.5, 24, 10]].forEach(([x, h, w], i) => {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 10), facade[i]);
  b.position.set(x, h / 2, -17);
  b.castShadow = b.receiveShadow = true;
  envGroup.add(b);
});

// ---- 3 identical cars in the 3 comparison bays
const BAY_X = [-9.5, 0.0, 9.5];
const charred = new THREE.MeshStandardNodeMaterial({ color: 0x14110e, roughness: 0.95, metalness: 0.1 });
const cars: { live: THREE.Object3D; wreck: THREE.Object3D; x: number; z: number; paint: THREE.Color }[] = [];
const paintColors = [0x9b1c1c, 0x9b1c1c, 0x9b1c1c];

try {
  const gltf = await new GLTFLoader().loadAsync('../assets/curbside/vehicles.glb');
  const kids = gltf.scene.children.filter((c) => c.type !== 'Light');
  const src = kids[0];
  BAY_X.forEach((x, i) => {
    const live = src.clone(true);
    live.position.set(x, 0, 0);
    live.rotation.y = 1.15;
    live.traverse((o) => { o.castShadow = o.receiveShadow = true; });
    const wreck = live.clone(true);
    wreck.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = charred; });
    wreck.visible = false;
    envGroup.add(live, wreck);
    cars.push({ live, wreck, x, z: 0, paint: new THREE.Color(paintColors[i]) });
  });
} catch {
  BAY_X.forEach((x, i) => {
    const mk = (m: THREE.Material) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.1, 1.8), m);
      body.position.y = 0.75;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.7, 1.6), m);
      cab.position.set(-0.2, 1.6, 0);
      g.add(body, cab);
      g.position.set(x, 0, 0);
      g.rotation.y = 0.35;
      return g;
    };
    const paint = new THREE.Color(paintColors[i]);
    const live = mk(new THREE.MeshStandardNodeMaterial({ color: paint, roughness: 0.4 }));
    const wreck = mk(charred);
    wreck.visible = false;
    envGroup.add(live, wreck);
    cars.push({ live, wreck, x, z: 0, paint });
  });
}

// ---- Effects systems
const decals = new DecalSystem(scene, 64);
const lights = new FxPointLights(scene, 3, 3);
const fx = new EffectsSystem({
  tier: pipeline.tier,
  lights,
  decals: decalSinkFrom(decals),
  flipbooks: {
    baseUrl: '../assets/vfx/sfxlab',
    capacityPerKind: 32,
  },
});

const isHighOrUltra = pipeline.tier === 'high' || pipeline.tier === 'ultra';
const volHero = new SfxVolumetricHero({
  sceneDepth: isParity ? null : fx.sceneDepth,
  steps: isParity ? 96 : pipeline.tier === 'ultra' ? 48 : 32,
  scale: isParity ? 1.0 : 9.0,
  hdrBoost: isParity ? 1.0 : 1.35,
  loop: isParity,
  jitter: !isParity,
});
fx.addExtra(volHero, volHero.mesh);
pipeline.setLateLayer(fx);

// Legacy Curbside effects (Bay A)
const legacyParticles = new ParticleSystem(scene, 512, 512);
const legacyDebris = new DebrisSystem(scene, { maxChunks: 120 });
const legacyParts = new CarPartDebris({ capacity: 64 });
scene.add(legacyParts.mesh);
const legacyDamage = new CurbsideCarDamage({
  particles: legacyParticles,
  flashes: new DynamicFlashLights(),
  decals,
  debris: legacyDebris,
  carDebris: legacyParts,
  rand: Math.random,
  fxScale: pipeline.tier === 'phone' ? 0.5 : 1,
});

// ---- Scenarios
let legacyBurnTimer = 0;
let legacySmokeTimer = 0;
let legacyMode: 'none' | 'wreck' | 'smoke' = 'none';
let flipHandles: number[] = [];
let activeScenario = 'none';

function resetCamera(): void {
  camera.fov = isParity ? 45 : 46;
  camera.updateProjectionMatrix();
  camera.position.copy(DEFAULT_CAM_POS);
  camera.lookAt(DEFAULT_CAM_LOOK);
}

function reset(): void {
  fx.clear();
  volHero.clear();
  flipHandles = [];
  legacyMode = 'none';
  legacyBurnTimer = 0;
  legacySmokeTimer = 0;
  for (const c of cars) {
    c.live.visible = !isParity;
    c.wreck.visible = false;
  }
  activeScenario = 'none';
  if (!isParity) resetCamera();
  const labelsEl = document.getElementById('labels');
  if (labelsEl) labelsEl.style.display = isParity ? 'none' : 'grid';
}

function setWrecks(): void {
  for (const c of cars) {
    c.live.visible = false;
    c.wreck.visible = true;
  }
}

function trigger(name: string): void {
  if (name === 'reset') return reset();
  reset();
  activeScenario = name;

  if (name === 'explosion') {
    setWrecks();
    // Bay A: Legacy Curbside
    legacyDamage.explosion(cars[0].x, cars[0].z, 0, cars[0].paint.getHex());
    // Bay B: Procedural EffectsSystem
    fx.explosions.spawn(cars[1].x, 0.2, cars[1].z, { scale: 1.0, ground: 0 });
    fx.fires.start(cars[1].x, 0.65, cars[1].z, { size: 2.4, intensity: 0.85 });
    // Bay C: SFX Lab flipbooks (+ Option B volumetric hero on High/Ultra)
    const fb = fx.flipbooks!;
    fb.spawn('explosion', cars[2].x, 0.1, cars[2].z, { size: 8.8 });
    fb.spawn('shockwave', cars[2].x, 0.15, cars[2].z, { size: 9.8, alpha: 0.75 });
    fb.spawn('sparks', cars[2].x, 0.4, cars[2].z, { size: 5.5 });
    flipHandles.push(fb.spawn('burning', cars[2].x, 0.3, cars[2].z, { size: 4.4, phase: 0.1 }));
    if (isHighOrUltra) {
      volHero.trigger(cars[2].x, 0.1, cars[2].z, { scale: 8.8, loop: false });
    }
  } else if (name === 'wreck') {
    setWrecks();
    // Bay A: Legacy
    legacyMode = 'wreck';
    // Bay B: Procedural
    fx.fires.start(cars[1].x, 0.6, cars[1].z, { size: 3.0 });
    fx.smoke.column(cars[1].x, 2.2, cars[1].z, { seconds: 600, scale: 1.0, darkness: 0.92, rate: 4, heat: 0.55 });
    // Bay C: SFX Lab flipbooks
    const fb = fx.flipbooks!;
    flipHandles.push(fb.spawn('burning', cars[2].x, 0.2, cars[2].z, { size: 5.2, phase: 0.0 }));
    flipHandles.push(fb.spawn('smoke', cars[2].x, 2.1, cars[2].z, { size: 6.8, alpha: 0.92, phase: 0.2 }));
  } else if (name === 'smoke') {
    setWrecks();
    // Bay A: Legacy
    legacyMode = 'smoke';
    // Bay B: Procedural
    fx.smoke.column(cars[1].x, 1.0, cars[1].z, { seconds: 600, scale: 1.25, darkness: 0.88, rate: 5, heat: 0.25 });
    // Bay C: SFX Lab flipbooks
    const fb = fx.flipbooks!;
    flipHandles.push(fb.spawn('smoke', cars[2].x, 0.4, cars[2].z, { size: 7.4, alpha: 0.95, phase: 0.0 }));
    flipHandles.push(fb.spawn('smoke', cars[2].x + 0.3, 3.2, cars[2].z, { size: 8.4, alpha: 0.78, phase: 0.5 }));
  } else if (name === 'volumetric') {
    setVolumetricCoverage(30, pipeline.tier === 'ultra' ? 48 : 32);
  } else if (name === 'stress1') {
    spawnStress(1);
  } else if (name === 'stress10') {
    spawnStress(10);
  } else if (name === 'parity') {
    setParityFrame(0.55, 96);
  }
}

/** Position camera so the Option B volumetric proxy box covers ~pct% of viewport height/area. */
function setVolumetricCoverage(pct: 10 | 30 | 60, steps = 32): void {
  reset();
  activeScenario = `volumetric-${pct}`;
  const labelsEl = document.getElementById('labels');
  if (labelsEl) labelsEl.style.display = 'none';
  const scale = 9.0;
  const boxH = 0.78 * scale; // 7.02m
  // Approximate screen-space area fraction = (boxW * boxH) / (viewW * viewH)
  // For a square-ish box at 16:9, linear fraction f = sqrt((pct/100) * (16/9) * (boxH/boxW))
  const aspect = innerWidth / Math.max(1, innerHeight);
  const boxW = 0.934 * scale;
  const targetArea = pct / 100;
  const halfFovRad = (camera.fov * Math.PI) / 360;
  // Screen area fraction = (boxW * boxH) / (4 * d^2 * tan^2(fov/2) * aspect)
  const d = Math.sqrt((boxW * boxH) / (4 * targetArea * Math.tan(halfFovRad) ** 2 * aspect));
  camera.position.set(0, boxH * 0.48, d);
  camera.lookAt(0, boxH * 0.44, 0);
  volHero.trigger(0, 0.1, 0, { scale, loop: true, steps, age: 0.35, time: 0.55 });
}

/** Match SFX Lab's exact capture camera (`screen.wgsl` + `render.rs:220`: `dist=1.75`, `fov=2*atan(0.5/1.75)`, `pitch=0`, `yaw=0`). */
function setParityFrame(time: number, steps = 96): void {
  fx.clear();
  volHero.clear();
  envGroup.visible = false;
  const labelsEl = document.getElementById('labels');
  if (labelsEl) labelsEl.style.display = 'none';
  const barEl = document.getElementById('bar');
  if (barEl) barEl.style.display = 'none';
  camera.fov = (2 * Math.atan(0.5 / 1.75) * 180) / Math.PI;
  camera.updateProjectionMatrix();
  camera.position.set(0, 0.30, 1.75);
  camera.lookAt(0, 0.30, 0);
  const age = ((0.637 * time) % 1 + 1) % 1;
  volHero.trigger(0, 0, 0, { scale: 1.0, loop: true, steps, age, time });
}

/** Spawn 0, 1, or 10 simultaneous SFX Lab flipbook effects for Quadro P1000 cost measurement. */
function spawnStress(count: 0 | 1 | 10): void {
  reset();
  activeScenario = `stress-${count}`;
  const labelsEl = document.getElementById('labels');
  if (labelsEl) labelsEl.style.display = 'none';
  const fb = fx.flipbooks!;
  if (count === 0) return;
  for (let i = 0; i < count; i++) {
    const col = count === 1 ? 0 : (i % 5) - 2;
    const row = count === 1 ? 0 : Math.floor(i / 5) - 0.5;
    const x = col * 4.5;
    const z = row * 4.5;
    const phase = (i * 0.17) % 1;
    flipHandles.push(fb.spawn('explosion', x, 0.1, z, { size: 7.5, loop: true, phase }));
    if (count === 10) {
      flipHandles.push(fb.spawn('burning', x, 0.2, z, { size: 4.2, loop: true, phase: (phase + 0.3) % 1 }));
      flipHandles.push(fb.spawn('smoke', x, 1.8, z, { size: 5.8, loop: true, phase: (phase + 0.6) % 1 }));
    }
  }
}

// ---- UI wiring
document.getElementById('backend')!.textContent = pipeline.backendName;
const tiersEl = document.getElementById('tiers')!;
for (const t of ['phone', 'low', 'medium', 'high', 'ultra'] as QualityTier[]) {
  const a = document.createElement('a');
  a.className = `pill${t === pipeline.tier ? ' on' : ''}`;
  const q = new URLSearchParams(location.search);
  q.set('tier', t);
  a.href = `?${q}`;
  a.textContent = t;
  tiersEl.appendChild(a);
}
document.querySelectorAll<HTMLButtonElement>('button[data-fx]').forEach((b) => {
  b.onclick = () => trigger(b.dataset.fx!);
});
addEventListener('keydown', (e) => {
  const k = {
    Digit1: 'explosion',
    Digit2: 'wreck',
    Digit3: 'smoke',
    Digit4: 'volumetric',
    Digit5: 'stress10',
    Digit0: 'reset',
  }[e.code];
  if (k) trigger(k);
});
const statsEl = document.getElementById('stats')!;

// ---- Load atlases & prewarm pipelines before first frame
await fx.flipbooks!.loadAtlases('../assets/vfx/sfxlab');
await pipeline.prewarm({ includeHidden: true });
document.getElementById('loading')?.remove();

let frames = 0;
let lastEmaMs = 16.7;
const wind = new THREE.Vector2(1.2, 0.4);
let freezeTime = isParity;

const loop = new EngineLoop({
  probe: pipeline.perf,
  onFixedUpdate(dt) {
    if (legacyMode === 'wreck') {
      legacyBurnTimer += dt;
      if (legacyBurnTimer > 0.06) {
        legacyBurnTimer = 0;
        const c = cars[0];
        legacyParticles.emit({
          x: c.x + (Math.random() - 0.5) * 1.4,
          y: 0.7,
          z: c.z + (Math.random() - 0.5) * 1.4,
          vx: (Math.random() - 0.5) * 0.8,
          vy: 2.2 + Math.random() * 1.5,
          vz: (Math.random() - 0.5) * 0.8,
          sizeStart: 0.7 + Math.random() * 0.6,
          sizeEnd: 1.6,
          life: 0.55 + Math.random() * 0.3,
          colorStart: 0xffaa33,
          colorEnd: 0xff3300,
          additive: true,
          alpha: 0.9,
        });
        legacyParticles.emit({
          x: c.x + (Math.random() - 0.5) * 1.2,
          y: 1.5,
          z: c.z + (Math.random() - 0.5) * 1.2,
          vx: 0.4,
          vy: 1.8 + Math.random() * 0.8,
          vz: 0.2,
          sizeStart: 1.1,
          sizeEnd: 3.4,
          life: 2.2,
          colorStart: 0x262423,
          colorEnd: 0x1a1918,
          additive: false,
          alpha: 0.55,
        });
      }
    } else if (legacyMode === 'smoke') {
      legacySmokeTimer += dt;
      if (legacySmokeTimer > 0.09) {
        legacySmokeTimer = 0;
        const c = cars[0];
        legacyParticles.emit({
          x: c.x + (Math.random() - 0.5) * 1.0,
          y: 0.9,
          z: c.z + (Math.random() - 0.5) * 1.0,
          vx: 0.5,
          vy: 2.2 + Math.random() * 0.6,
          vz: 0.2,
          sizeStart: 1.2,
          sizeEnd: 4.2,
          life: 2.8,
          colorStart: 0x333230,
          colorEnd: 0x222120,
          additive: false,
          alpha: 0.5,
        });
      }
    }
  },
  onRender(dt, _alpha, emaMs) {
    lastEmaMs = emaMs;
    const stepDt = freezeTime ? 0 : dt;
    sky?.update(camera.position, stepDt);
    decals.update(stepDt);
    fx.setWind(wind.x, wind.y);
    if (sky) fx.setLighting(sky.sunDir, sky.sunColor, sky.skyZenith, sky.night);
    fx.update(stepDt, camera);
    legacyParticles.update(stepDt, wind.x, wind.y);
    legacyDebris.update(stepDt);
    legacyParts.update(stepDt);
    lights.update(stepDt);
    pipeline.render(stepDt);
    frames++;
    if (frames % 15 === 0) {
      const s = pipeline.stats;
      statsEl.textContent = `v${ENGINE_VERSION} · ${(1000 / emaMs).toFixed(0)} fps · ${s.draws} draws · ${(s.triangles / 1000).toFixed(0)}k tris · fb:${fx.flipbooks!.activeCount} (${fx.flipbooks!.activeDrawCalls}d)${volHero.active ? ' · vol' : ''}`;
    }
  },
});
loop.start();

const auto = params.get('auto');
if (auto) trigger(auto);

const api = {
  trigger,
  reset,
  setVolumetricCoverage,
  setParityFrame: (time: number, steps = 96) => {
    freezeTime = true;
    setParityFrame(time, steps);
  },
  setFreeze: (v: boolean) => { freezeTime = v; },
  spawnStress,
  stats: () => ({
    backend: pipeline.backendName,
    tier: pipeline.tier,
    frames,
    scenario: activeScenario,
    frameMs: lastEmaMs,
    flipbookCount: fx.flipbooks!.activeCount,
    flipbookDraws: fx.flipbooks!.activeDrawCalls,
    volActive: volHero.active,
    volSteps: volHero.uSteps.value,
    cellSize: fx.flipbooks!.cellSize,
    ...pipeline.stats,
  }),
  pipeline,
  fx,
  volHero,
  camera,
};
(globalThis as { __sfxlab?: unknown; __fresnel?: unknown }).__sfxlab = api;
(globalThis as { __sfxlab?: unknown; __fresnel?: unknown }).__fresnel = api;
