import { measuring, meter } from '../compare/measure';
/**
 * Showcase & benchmark harness for Job 174 (`feat/effects-system`):
 *   ?mode=grid         All 4 effects (`campfire`, `waterfall_mist`, `fireworks`, `portal`) on WebGPU compute
 *   ?mode=parity       Same `EffectFile` side by side: GPU compute (left) vs CPU runner (right)
 *   ?mode=firecompare  Existing `FireFx` (`src/vfx/fire.ts`, left) vs new `EffectFile` `campfire` (right)
 *   ?mode=bench        Headless P1000 benchmark at `count=1000|10000|100000` (`runner=gpu|cpu`, `tier=high|phone`)
 */
import * as THREE from 'three/webgpu';
import { float } from 'three/tsl';
import { backendFromUrl, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { FireFx } from '../../../src/vfx/fire';
import { FxParticleBatch } from '../../../src/vfx/fxParticles';
import {
  CAMPFIRE_EFFECT,
  EFFECT_PRESETS,
  FIREWORKS_EFFECT,
  PORTAL_EFFECT,
  WATERFALL_MIST_EFFECT,
  createEffectRuntime,
  type EffectFile,
  type EffectRunnerMode,
  type EffectRuntimeHandle,
  type EffectTier,
} from '../../../src/experimental/effects';
import { graphicsMissing, graphicsStopped } from '../graphicsStopped';

const query = new URLSearchParams(location.search);
type Mode = 'grid' | 'parity' | 'firecompare' | 'single' | 'all12' | 'bench';
const mode = (query.get('mode') ?? 'grid') as Mode;
const effectKey = query.get('effect') ?? 'campfire';
const tier = ((query.get('tier') as EffectTier) || (tierFromUrlOrDevice() === 'phone' ? 'phone' : 'high')) as EffectTier;
const wantBackend = backendFromUrl();
const benchCount = Number(query.get('count') ?? 10000);
const benchRunner = (query.get('runner') as EffectRunnerMode | null) ?? (tier === 'phone' ? 'cpu' : 'gpu');

let started = false;
const info = await gpu.createGpuRenderer({
  forceWebGL: wantBackend === 'webgl', antialias: true, onLost: graphicsStopped,
  onFatal: (why) => (started ? graphicsStopped : graphicsMissing)(why),
});
started = true;
const renderer = info.renderer;
const isWebGpu = info.backendName === 'WebGPU';

// Count real GPU render + compute pipeline compiles so we prove 0 compiles on effect switch!
let pipelineCompiles = 0;
{
  const dev = (renderer.backend as unknown as {
    device?: {
      createRenderPipeline?: (...args: unknown[]) => unknown;
      createRenderPipelineAsync?: (...args: unknown[]) => unknown;
      createComputePipeline?: (...args: unknown[]) => unknown;
      createComputePipelineAsync?: (...args: unknown[]) => unknown;
    };
  }).device;
  for (const fnName of ['createRenderPipeline', 'createRenderPipelineAsync', 'createComputePipeline', 'createComputePipelineAsync'] as const) {
    if (dev?.[fnName]) {
      const orig = dev[fnName]!.bind(dev);
      dev[fnName] = (...args: unknown[]) => { pipelineCompiles++; return orig(...args); };
    }
  }
}

renderer.setPixelRatio(Math.min(devicePixelRatio || 1, tier === 'phone' ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0f17);
scene.fog = new THREE.FogExp2(0x0b0f17, 0.028);

const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 80);
const hemi = new THREE.HemisphereLight(0x6b82aa, 0x1e1812, 0.65);
const moon = new THREE.DirectionalLight(0xc2d4f2, 0.95);
moon.position.set(-8, 12, 7);
scene.add(hemi, moon);

// Dark matte twilight ground plane so flames, sparks, mist, and portal glow read cleanly.
const groundMat = new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.92, metalness: 0.0 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// Simple reusable props so each effect reads in a real game context (never a blank void!).
function addCampfirePit(x: number, z: number): THREE.PointLight {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x3b3d42, roughness: 0.92 });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), stoneMat);
    st.position.set(Math.cos(a) * 0.62, 0.07, Math.sin(a) * 0.62);
    st.scale.set(1.1, 0.65, 0.9);
    st.rotation.y = a * 2;
    g.add(st);
  }
  const logMat = new THREE.MeshStandardMaterial({ color: 0x3b2414, roughness: 0.96 });
  for (let i = 0; i < 4; i++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.090, 0.96, 8), logMat);
    log.position.set(0, 0.14, 0);
    log.rotation.z = Math.PI * 0.38;
    log.rotation.y = (i / 4) * Math.PI * 2 + 0.35;
    g.add(log);
  }
  const bed = new THREE.Mesh(
    new THREE.CircleGeometry(0.45, 16),
    new THREE.MeshBasicMaterial({ color: 0x5c1a04 }),
  );
  bed.rotation.x = -Math.PI / 2;
  bed.position.y = 0.012;
  g.add(bed);
  const light = new THREE.PointLight(0xff7d2b, 5.2, 12, 2);
  light.position.set(0, 0.52, 0);
  g.add(light);
  scene.add(g);
  return light;
}

function addGrate(x: number, z: number): void {
  const g = new THREE.Group();
  g.position.set(x, 0.01, z);
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(2.55, 0.03, 1.55),
    new THREE.MeshStandardMaterial({ color: 0x454a52, roughness: 0.90, metalness: 0.05 }),
  );
  slab.position.y = -0.005;
  g.add(slab);
  const iron = new THREE.MeshStandardMaterial({ color: 0x525a64, roughness: 0.52, metalness: 0.72 });
  const rim = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.04, 0.92), iron);
  g.add(rim);
  const slot = new THREE.Mesh(new THREE.PlaneGeometry(1.72, 0.74), new THREE.MeshBasicMaterial({ color: 0x05070a }));
  slot.rotation.x = -Math.PI / 2; slot.position.y = 0.022; g.add(slot);
  for (let i = -5; i <= 5; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 0.74), iron);
    bar.position.set(i * 0.145, 0.016, 0); g.add(bar);
  }
  scene.add(g);
}

function addGrinderPost(x: number, z: number): void {
  const g = new THREE.Group();
  g.position.set(x - 0.85, 0, z);
  const metal = new THREE.MeshStandardMaterial({ color: 0x3b414c, roughness: 0.55, metalness: 0.7 });
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.15, 12), metal);
  post.position.y = 0.575; g.add(post);
  const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.06, 20), new THREE.MeshStandardMaterial({ color: 0x625a52, roughness: 0.9 }));
  wheel.rotation.x = Math.PI / 2; wheel.position.set(0.08, 1.15, 0); g.add(wheel);
  scene.add(g);
}

function makeCliffTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 256;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#2c3138';
  ctx.fillRect(0, 0, 256, 256);
  let s = 913;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  // Irregular diagonal/vertical wet basalt rock facets & subtle moss patches (no tiled grid lines!).
  for (let i = 0; i < 140; i++) {
    const cx = rnd() * 256, cy = rnd() * 256, rw = 12 + rnd() * 38, rh = 20 + rnd() * 68;
    const tone = Math.floor(24 + rnd() * 48);
    ctx.fillStyle = `rgba(${tone},${tone + 5},${tone + 9},${0.22 + rnd() * 0.30})`;
    ctx.beginPath();
    ctx.moveTo(cx - rw * 0.5, cy - rh * (0.3 + rnd() * 0.4));
    ctx.lineTo(cx + rw * (0.2 + rnd() * 0.5), cy - rh * 0.5);
    ctx.lineTo(cx + rw * 0.6, cy + rh * (0.2 + rnd() * 0.5));
    ctx.lineTo(cx - rw * (0.2 + rnd() * 0.4), cy + rh * 0.5);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addWaterfallCliff(x: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const rock = new THREE.MeshStandardMaterial({ map: makeCliffTexture(), roughness: 0.72, metalness: 0.08 });
  const cliff = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.0, 1.3), rock);
  cliff.position.set(0, 1.5, -1.05);
  g.add(cliff);
  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(2.4, 24),
    new THREE.MeshStandardMaterial({ color: 0x163a4a, roughness: 0.14, metalness: 0.22 }),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0, 0.02, 0.55);
  g.add(pool);
  scene.add(g);
  return g;
}

function addPortalArch(x: number, z: number): THREE.PointLight {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const mat = new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.72, metalness: 0.2 });
  const arch = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.14, 10, 32), mat);
  arch.position.set(0, 1.45, 0);
  g.add(arch);
  const l = new THREE.PointLight(0x5288ff, 8.5, 12, 2);
  l.position.set(0, 1.45, 0.6);
  g.add(l);
  scene.add(g);
  return l;
}

const activeRuntimes: EffectRuntimeHandle[] = [];
const fireLights: THREE.PointLight[] = [];
let legacyBatch: FxParticleBatch | null = null;
let legacyFire: FireFx | null = null;
const legacyLight: THREE.PointLight[] = [];

function mountEffect(file: EffectFile, x: number, z: number, opts: { mode?: EffectRunnerMode; totalParticles?: number } = {}): EffectRuntimeHandle {
  const rt = createEffectRuntime(file, {
    isWebGpu,
    tier,
    mode: opts.mode,
    totalParticles: opts.totalParticles,
    origin: new THREE.Vector3(x, 0, z),
  });
  scene.add(rt.group);
  activeRuntimes.push(rt);
  return rt;
}

if (mode === 'grid') {
  const runMode: EffectRunnerMode = isWebGpu && tier !== 'phone' ? 'gpu' : 'cpu';
  // Move each emitter and its scenery together. Keep the compiled particles
  // alive on rotation and keep measurement runs in their original row.
  const fire = addCampfirePit(-4.6, 0.2);
  fireLights.push(fire);
  const cliff = addWaterfallCliff(-1.2, -0.5);
  const portal = addPortalArch(5.4, 0.1);
  function station(file: EffectFile, x: number, z: number, scenery?: THREE.Object3D) {
    const group = new THREE.Group();
    group.add(mountEffect(file, x, z, { mode: runMode }).group);
    if (scenery) group.add(scenery);
    scene.add(group);
    return group;
  }
  const pit = station(CAMPFIRE_EFFECT, -4.6, 0.2, fire.parent!);
  const falls = station(WATERFALL_MIST_EFFECT, -1.2, -0.5, cliff);
  const sparks = station(FIREWORKS_EFFECT, 2.2, -0.4);
  const gate = station(PORTAL_EFFECT, 5.4, 0.1, portal.parent!);
  function showGrid() {
    const aspect = innerWidth / innerHeight;
    const rows = !measuring && aspect < 1.3;
    pit.position.set(rows ? 2.9 : 0, 0, rows ? 2 : 0);
    falls.position.set(rows ? -0.8 : 0, 0, rows ? -3.2 : 0);
    sparks.position.set(0, 0, rows ? -3.3 : 0);
    gate.position.set(rows ? -3.7 : 0, 0, rows ? 2 : 0);
    camera.position.set(rows ? 0 : 0.4, rows ? 8 : 2.7, 11.4);
    camera.lookAt(rows ? 0 : 0.4, 1.4, -0.2);
    camera.fov = measuring ? 42 : THREE.MathUtils.radToDeg(2 * Math.atan(Math.max(0.384, (rows ? 0.326 : 0.612) / aspect)));
    camera.updateProjectionMatrix();
  }
  showGrid();
  window.addEventListener('resize', showGrid);
} else if (mode === 'parity') {
  const fx = EFFECT_PRESETS[effectKey] ?? CAMPFIRE_EFFECT;
  if (fx.id === 'campfire') { addCampfirePit(-2.2, 0); addCampfirePit(2.2, 0); }
  else if (fx.id === 'waterfall_mist') { addWaterfallCliff(-2.2, -0.5); addWaterfallCliff(2.2, -0.5); }
  else if (fx.id === 'portal') { addPortalArch(-2.2, 0); addPortalArch(2.2, 0); }
  mountEffect(fx, -2.2, 0, { mode: isWebGpu ? 'gpu' : 'cpu' });
  mountEffect(fx, 2.2, 0, { mode: 'cpu' });
  camera.position.set(0, 1.85, 6.2);
  camera.lookAt(0, 1.15, 0);
} else if (mode === 'single') {
  const fx = EFFECT_PRESETS[effectKey] ?? CAMPFIRE_EFFECT;
  const runMode: EffectRunnerMode = isWebGpu && tier !== 'phone' ? 'gpu' : 'cpu';
  if (fx.id === 'campfire') {
    fireLights.push(addCampfirePit(0, 0));
    camera.position.set(0.55, 1.35, 3.65); camera.lookAt(0, 0.65, 0);
  } else if (fx.id === 'waterfall_mist') {
    addWaterfallCliff(0, -0.5);
    camera.position.set(1.2, 1.9, 5.4); camera.lookAt(0, 1.35, -0.2);
  } else if (fx.id === 'fireworks') {
    camera.position.set(0, 2.2, 8.6); camera.lookAt(0, 2.2, 0);
  } else if (fx.id === 'portal') {
    addPortalArch(0, 0);
    // Slight 3/4 angle PROVES the flat portal ring sits dead flush inside the stone torus frame!
    camera.position.set(1.85, 1.65, 4.35); camera.lookAt(0, 1.45, 0);
  } else if (fx.id === 'grinder_sparks') {
    addGrinderPost(0, 0);
    camera.position.set(0.8, 1.35, 5.1); camera.lookAt(0.6, 0.85, 0);
  } else if (fx.id === 'grate_steam') {
    addGrate(0, 0);
    camera.position.set(0.9, 1.5, 4.6); camera.lookAt(0, 1.15, 0);
  } else if (fx.id === 'healing_spell') {
    camera.position.set(1.4, 2.35, 4.8); camera.lookAt(0, 1.0, 0);
  } else if (fx.id === 'drone_word') {
    camera.position.set(0, 2.25, 7.6); camera.lookAt(0, 2.15, 0);
  } else if (fx.id === 'falling_leaves' || fx.id === 'confetti') {
    camera.position.set(0.6, 2.0, 6.2); camera.lookAt(0, 1.6, 0);
  } else {
    camera.position.set(0.4, 1.65, 5.6); camera.lookAt(0, 1.25, 0);
  }
  mountEffect(fx, 0, 0, { mode: runMode });
} else if (mode === 'all12') {
  const runMode: EffectRunnerMode = isWebGpu && tier !== 'phone' ? 'gpu' : 'cpu';
  const layout: readonly [string, number, number][] = [
    ['campfire', -6.0, 4.2], ['waterfall_mist', -2.0, 4.2], ['fireworks', 2.0, 4.2], ['portal', 6.0, 4.2],
    ['grinder_sparks', -6.0, 0.0], ['fireflies', -2.0, 0.0], ['sunbeam_dust', 2.0, 0.0], ['falling_leaves', 6.0, 0.0],
    ['confetti', -6.0, -4.4], ['grate_steam', -2.0, -4.4], ['healing_spell', 2.0, -4.4], ['drone_word', 6.0, -4.4],
  ];
  for (const [k, x, z] of layout) {
    if (k === 'campfire') fireLights.push(addCampfirePit(x, z));
    else if (k === 'waterfall_mist') addWaterfallCliff(x, z - 0.5);
    else if (k === 'portal') addPortalArch(x, z);
    else if (k === 'grinder_sparks') addGrinderPost(x, z);
    else if (k === 'grate_steam') addGrate(x, z);
    const fx = EFFECT_PRESETS[k];
    if (fx) mountEffect(fx, x, z, { mode: runMode });
  }
  if (innerHeight > innerWidth) {
    camera.position.set(0, 10.5, 29.0);
    camera.lookAt(0, 1.0, 0.0);
  } else {
    camera.position.set(0, 6.2, 16.4);
    camera.lookAt(0, 1.3, 0.0);
  }
} else if (mode === 'firecompare') {
  // Left: EXISTING FireFx (`src/vfx/fire.ts` + `FxParticleBatch`). Right: NEW `EffectFile` `campfire`.
  const lLeft = addCampfirePit(-1.85, 0);
  legacyLight.push(lLeft);
  legacyBatch = new FxParticleBatch({
    capacity: 1024,
    sceneDepth: float(1.0),
    sceneColor: null,
    detail: true,
  });
  legacyBatch.wind.set(0.45, 0.18);
  legacyBatch.setLighting({
    sunDir: new THREE.Vector3(-0.5, 0.7, 0.5).normalize(),
    sunColor: new THREE.Color(0.35, 0.42, 0.55),
    ambient: new THREE.Color(0.14, 0.18, 0.25),
  }, camera);
  legacyFire = new FireFx(legacyBatch, {
    frameLight(_x, _y, _z, _c, intensity) {
      lLeft.intensity = intensity * 1.9;
    },
  }, 4);
  legacyFire.start(-1.85, 0.08, 0, { size: 0.95, intensity: 1.0 });
  scene.add(legacyBatch.mesh);

  fireLights.push(addCampfirePit(1.85, 0));
  mountEffect(CAMPFIRE_EFFECT, 1.85, 0, { mode: isWebGpu && tier !== 'phone' ? 'gpu' : 'cpu' });
  camera.position.set(0, 1.45, 4.9);
  camera.lookAt(0, 0.92, 0);
} else {
  // Bench mode: realistic distributed spark/ember swarm across a 10x6x10 m volume
  // (avoids artificial 40,000x single-spot smoke overdraw so compute + draw throughput are measured cleanly!).
  const benchFile: EffectFile = {
    format: 'fresnel-effect',
    version: 1,
    id: 'bench_swarm',
    name: 'Bench Swarm',
    seed: 4242,
    emitters: [
      {
        id: 'swarm_sparks',
        enabled: true,
        offset: [0, 2.6, 0],
        maxParticles: benchCount,
        rate: benchCount,
        duration: 0,
        loop: true,
        shape: { kind: 'box', halfExtents: [6.0, 2.6, 4.0] },
        life: [2.2, 4.2],
        direction: [0, 0.35, 0],
        speed: [0.4, 1.4],
        spread: 2.2,
        size: { keys: [{ t: 0, v: 0.032 }, { t: 0.5, v: 0.044 }, { t: 1, v: 0.012 }], range: [0.65, 1.35] },
        color: { stops: [{ t: 0, rgb: [2.6, 1.6, 0.5] }, { t: 0.5, rgb: [2.2, 0.75, 0.15] }, { t: 1, rgb: [0.45, 0.15, 0.65] }] },
        opacity: { keys: [{ t: 0, v: 0 }, { t: 0.15, v: 0.85 }, { t: 0.85, v: 0.7 }, { t: 1, v: 0 }] },
        look: { kind: 'shape', shape: 'spark', orientation: 'velocity', shading: 'glow', blend: 'additive', velocityStretch: 1.6 },
        behaviors: [
          { kind: 'gravity', accel: [0, -0.35, 0] },
          { kind: 'drag', amount: 0.35 },
          { kind: 'turbulence', strength: 1.4, frequency: 0.65, divergenceFree: true },
          { kind: 'swirl', strength: 0.8, axis: [0, 1, 0], center: [0, 2.6, 0], radius: 8.0 },
        ],
      },
    ],
  };
  mountEffect(benchFile, 0, 0, { mode: isWebGpu ? benchRunner : 'cpu', totalParticles: benchCount });
  camera.position.set(0, 2.8, 12.2);
  camera.lookAt(0, 2.4, 0);
}

// Warm up ~2.5 s so continuous effects & fireworks bursts are richly visible right on frame 0!
let simTime = 0;
function stepAll(dt: number): void {
  simTime += dt;
  for (let i = 0; i < activeRuntimes.length; i++) {
    const rt = activeRuntimes[i];
    rt.update(renderer, dt);
    if (rt.lights.length > 0 && fireLights[i]) {
      fireLights[i].intensity = rt.lights[0].intensity * 1.5;
    }
  }
  if (legacyFire && legacyBatch) {
    legacyFire.update(dt);
    legacyBatch.update(dt, camera, simTime);
  }
}

for (let i = 0; i < 45; i++) stepAll(1 / 30);
renderer.info.autoReset = false;
await renderer.compileAsync(scene, camera);
renderer.render(scene, camera);

const waitGpu = async (): Promise<void> => {
  const dev = (renderer.backend as unknown as { device?: { queue?: { onSubmittedWorkDone?: () => Promise<void> } } }).device;
  if (dev?.queue?.onSubmittedWorkDone) await dev.queue.onSubmittedWorkDone();
};
await waitGpu();

const totalParticles = activeRuntimes.reduce((s, r) => s + r.totalParticles, 0);
const effectDraws = activeRuntimes.reduce((s, r) => s + r.drawCalls, 0) + (legacyBatch ? 1 : 0);
const hudL = document.getElementById('hudL')!;
const hudR = document.getElementById('hudR')!;
hudL.textContent = `Effects v1 · mode=${mode} · tier=${tier} · ${info.backendName} · ${totalParticles.toLocaleString()} particles`;
hudR.textContent = `effectDraws=${effectDraws} · totalDraws=${renderer.info.render.drawCalls}`;

for (const b of document.querySelectorAll<HTMLButtonElement>('#bar button')) {
  b.onclick = () => {
    const m = b.dataset.mode!;
    location.search = m === 'bench' ? '?mode=bench&count=100000&runner=gpu' : `?mode=${m}`;
  };
}

async function runBenchmark(nFrames = 30): Promise<{ frameMs: number; simAndDrawMs: number; simCpuMs: number; draws: number; tris: number; effectDraws: number; particles: number; switchCompiles: number }> {
  await waitGpu();
  const t0 = performance.now();
  let simMsTotal = 0;
  for (let i = 0; i < nFrames; i++) {
    const ts = performance.now();
    stepAll(1 / 60);
    simMsTotal += performance.now() - ts;
    renderer.info.reset();
    renderer.render(scene, camera);
  }
  await waitGpu();
  const frameMs = (performance.now() - t0) / nFrames;
  const draws = renderer.info.render.drawCalls;
  const tris = renderer.info.render.triangles;
  // Verify ZERO compiles when hot-swapping to a completely different effect file (`PORTAL_EFFECT`) in-place!
  const beforeSwitch = pipelineCompiles;
  if (activeRuntimes[0]) {
    activeRuntimes[0].applyEffectFile(PORTAL_EFFECT);
    stepAll(1 / 60);
    renderer.info.reset();
    renderer.render(scene, camera);
    await waitGpu();
    activeRuntimes[0].applyEffectFile(activeRuntimes[0].file);
    stepAll(1 / 60);
    renderer.info.reset();
    renderer.render(scene, camera);
    await waitGpu();
  }
  const switchCompiles = pipelineCompiles - beforeSwitch;
  return {
    frameMs: +frameMs.toFixed(3),
    simAndDrawMs: +frameMs.toFixed(3),
    simCpuMs: +(simMsTotal / nFrames).toFixed(3),
    draws,
    tris,
    effectDraws,
    particles: totalParticles,
    switchCompiles,
  };
}

const still = query.has('still');
function loop(): void {
  if (!measuring) requestAnimationFrame(loop);
  if (still) return;
  stepAll(1 / 60);
  renderer.info.reset();
  renderer.render(scene, camera);
}
if (measuring) meter({ renderer })!(loop);
else requestAnimationFrame(loop);

window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

(globalThis as { __fxReady?: unknown }).__fxReady = {
  backend: info.backendName,
  mode,
  tier,
  particles: totalParticles,
  effectDraws,
  draws: renderer.info.render.drawCalls,
  tris: renderer.info.render.triangles,
  compilesAtReady: pipelineCompiles,
  runBenchmark,
  stepFrames: (n: number) => {
    for (let i = 0; i < n; i++) stepAll(1 / 60);
    renderer.info.reset();
    renderer.render(scene, camera);
  },
};
