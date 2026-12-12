import * as THREE from 'three';
import {
  EngineLoop,
  RenderPipeline,
  SkyAtmosphere,
  InputManager,
  TouchControls,
  EngineProfiler,
  DebugDiagnostics,
  applyPomMaterial,
  applyInteriorMapping,
  applyAdvancedBrdf,
  QuadtreeTerrain,
  ClusteredLightGrid,
  AreaLightSystem,
  IrradianceProbeGrid,
  CrestWaveField,
  WakeRippleSim,
  StreamSurface,
  UnderwaterPass,
  ClothSimulation,
  DeformableMudField,
  FroxelFogPass,
  BvhPathTracer,
  BenchmarkRunner,
  formatBenchmarkTable,
  type QualityTier,
} from '../../src/index';

const params = new URLSearchParams(window.location.search);
const autoStart = params.get('demo') === 'auto' || params.get('auto') === '1';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.2, 420);
camera.position.set(16, 7.5, 22);

const pipeline = new RenderPipeline(scene, camera, {
  exposure: 1.06,
  bloomStrength: 0.34,
  bloomThreshold: 1.05,
});
pipeline.renderer.domElement.style.display = 'block';

// 1. Physical Sky + Volumetric Clouds + Ambient IBL
const sky = new SkyAtmosphere(scene, pipeline.renderer, { hour: 16.6, volumetricClouds: true });
let duskMode = false;
function applySkyMood(): void {
  sky.hour = duskMode ? 19.6 : 16.6;
  sky.update(camera.position);
}

const profiler = new EngineProfiler({ pipeline, sky });
const btnDebug = document.getElementById('btnDebug')!;
const diagnostics = new DebugDiagnostics({
  appName: 'Fresnel Render Lab Showcase',
  version: 'v3.7.0',
  pipeline,
  getState: () => ({
    tier: pipeline.tier,
    view: currentView,
    underwater: camera.position.y < waterLevel,
    duskMode,
    froxelFog: froxelEnabled,
  }),
  onErrorCountChange: (errs) => {
    btnDebug.textContent = errs > 0 ? `🐞 Debug (${errs})` : '🐞 Debug';
    btnDebug.style.borderColor = errs > 0 ? '#ff6464' : '';
  },
});
btnDebug.addEventListener('click', () => {
  btnDebug.classList.toggle('active', diagnostics.toggle());
});

// 2. Quadtree Terrain LOD surrounding the lakeside plaza
const waterLevel = 0.0;
const heightAt = (x: number, z: number): number => {
  const distCenter = Math.hypot(x, z);
  // Flat plaza platform around (-2..12, -8..8), carved lake basin around (x < -4 or z > 8)
  const lakeDist = Math.hypot(x + 14, z - 12);
  if (lakeDist < 22) {
    const basin = Math.cos((lakeDist / 22) * Math.PI * 0.5);
    return -3.8 * basin;
  }
  const plazaBlend = THREE.MathUtils.smoothstep(distCenter, 10, 26);
  const hills =
    (Math.sin(x * 0.045) * Math.cos(z * 0.042) * 8.5 +
      Math.sin((x + z) * 0.025) * 5.2 +
      Math.max(0, (distCenter - 32) * 0.18)) *
    plazaBlend;
  return 0.65 + hills;
};

const terrainMat = new THREE.MeshStandardMaterial({
  color: 0x4b6a46,
  roughness: 0.9,
  metalness: 0.02,
});
const quadtreeTerrain = new QuadtreeTerrain(scene, {
  worldSize: 220,
  maxDepth: 4,
  patchGrid: 12,
  heightAt,
  material: terrainMat,
});

// 3. POM + Self-Shadowing Cobblestone Plaza
function makeCobbleTextures(): { albedo: THREE.CanvasTexture; height: THREE.CanvasTexture } {
  const s = 256;
  const cAlb = document.createElement('canvas');
  cAlb.width = s; cAlb.height = s;
  const ctxA = cAlb.getContext('2d')!;
  const cH = document.createElement('canvas');
  cH.width = s; cH.height = s;
  const ctxH = cH.getContext('2d')!;

  ctxA.fillStyle = '#4c4943';
  ctxA.fillRect(0, 0, s, s);
  ctxH.fillStyle = '#202020';
  ctxH.fillRect(0, 0, s, s);

  const rows = 8;
  const cols = 6;
  const rh = s / rows;
  const cw = s / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * cw + off + 3;
      const y = r * rh + 3;
      const w = cw - 6;
      const h = rh - 6;
      const shade = 115 + ((r * 37 + c * 53) % 42);
      ctxA.fillStyle = `rgb(${shade + 8}, ${shade + 2}, ${shade - 8})`;
      ctxA.beginPath();
      ctxA.roundRect(x, y, w, h, 5);
      ctxA.fill();

      const grad = ctxH.createRadialGradient(x + w * 0.5, y + h * 0.5, 2, x + w * 0.5, y + h * 0.5, w * 0.6);
      grad.addColorStop(0, '#f2f2f2');
      grad.addColorStop(0.75, '#b8b8b8');
      grad.addColorStop(1, '#303030');
      ctxH.fillStyle = grad;
      ctxH.beginPath();
      ctxH.roundRect(x, y, w, h, 5);
      ctxH.fill();
    }
  }
  const albedo = new THREE.CanvasTexture(cAlb);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(6, 6);
  const height = new THREE.CanvasTexture(cH);
  height.wrapS = height.wrapT = THREE.RepeatWrapping;
  height.repeat.set(6, 6);
  return { albedo, height };
}

const cobbleTex = makeCobbleTextures();
const plazaMat = new THREE.MeshStandardMaterial({
  map: cobbleTex.albedo,
  roughness: 0.62,
  metalness: 0.06,
});
applyPomMaterial(plazaMat, cobbleTex.height, { heightScale: 0.045, maxSteps: 10, selfShadow: true });
const plaza = new THREE.Mesh(new THREE.BoxGeometry(18, 0.9, 16), plazaMat);
plaza.position.set(5, 0.35, -2);
plaza.receiveShadow = true;
scene.add(plaza);

// 4. Clustered Festoon Lights (36 warm hanging bulbs) + Analytic Sphere Area Light
const clusteredLights = new ClusteredLightGrid({ nx: 8, ny: 4, nz: 8 });
const areaLights = new AreaLightSystem();
areaLights.addSphereLight(5, 4.2, -2, 0xffe4b5, 0.95, 5.5);

// Inject clustered lights + area light onto the hero plaza & terrain!
clusteredLights.injectIntoMaterial(terrainMat);
const festoonGeo = new THREE.SphereGeometry(0.11, 8, 6);
const festoonMat = new THREE.MeshBasicMaterial({ color: 0xffd28a });
const festoonInst = new THREE.InstancedMesh(festoonGeo, festoonMat, 24);
const dummy = new THREE.Object3D();
for (let i = 0; i < 24; i++) {
  const t = i / 23;
  const x = -2.5 + t * 15;
  const sag = Math.sin(t * Math.PI) * 0.9;
  const z = i % 2 === 0 ? -7.5 : 3.5;
  const y = 4.6 - sag;
  dummy.position.set(x, y, z);
  dummy.updateMatrix();
  festoonInst.setMatrixAt(i, dummy.matrix);
  clusteredLights.addLight(x, y, z, i % 3 === 0 ? 0xffaa55 : 0xffe0a8, 2.2, 11);
}
festoonInst.instanceMatrix.needsUpdate = true;
scene.add(festoonInst);

// Visible glowing sphere for the Analytic Area Light
const areaOrb = new THREE.Mesh(
  new THREE.SphereGeometry(0.55, 20, 14),
  new THREE.MeshBasicMaterial({ color: 0xfff0d0 }),
);
areaOrb.position.set(5, 4.2, -2);
scene.add(areaOrb);

// 5. Interior-Mapped Glass Office Tower (parallax ray-cast lit rooms!)
const towerMat = new THREE.MeshStandardMaterial({
  color: 0x6b92b5,
  roughness: 0.14,
  metalness: 0.45,
});
applyInteriorMapping(towerMat, { roomsPerTile: 6, roomDepth: 0.72, glassReflectivity: 0.28, emission: 1.5 });
const tower = new THREE.Mesh(new THREE.BoxGeometry(7.5, 16, 7.5), towerMat);
tower.position.set(11.5, 8.8, -8.5);
tower.castShadow = true;
tower.receiveShadow = true;
scene.add(tower);

// 6. Advanced BRDF Pedestals (Thin-Film, Charlie Velvet Sheen, Burley SSS Jade, Multi-Scatter Gold)
const brdfGroup = new THREE.Group();
scene.add(brdfGroup);
const sphereGeo = new THREE.SphereGeometry(1.05, 36, 24);
const pedGeo = new THREE.CylinderGeometry(0.9, 1.05, 1.2, 20);
const pedMat = new THREE.MeshStandardMaterial({ color: 0x2c3440, roughness: 0.55, metalness: 0.2 });
areaLights.injectIntoMaterial(pedMat);

const brdfSpecs = [
  {
    x: 0.5, z: -2.0, color: 0x263248, rough: 0.14, metal: 0.78,
    opts: { thinFilmStrength: 1.0, thinFilmThicknessNm: 460, multiScatter: true },
  },
  {
    x: 3.5, z: -2.0, color: 0x7c1f3a, rough: 0.86, metal: 0.0,
    opts: { charlieSheen: 0.95, sheenColor: 0xffb3c8 },
  },
  {
    x: 6.5, z: -2.0, color: 0x2d8a68, rough: 0.34, metal: 0.0,
    opts: { burleySss: 0.95, sssColor: 0x45f0a2, multiScatter: true },
  },
  {
    x: 9.5, z: -2.0, color: 0xd9a84e, rough: 0.48, metal: 0.95,
    opts: { multiScatter: true, thinFilmStrength: 0.25, thinFilmThicknessNm: 340 },
  },
];

for (const s of brdfSpecs) {
  const ped = new THREE.Mesh(pedGeo, pedMat);
  ped.position.set(s.x, 1.4, s.z);
  ped.castShadow = true;
  ped.receiveShadow = true;
  brdfGroup.add(ped);

  const mat = new THREE.MeshStandardMaterial({
    color: s.color,
    roughness: s.rough,
    metalness: s.metal,
  });
  applyAdvancedBrdf(mat, s.opts);
  const orb = new THREE.Mesh(sphereGeo, mat);
  orb.position.set(s.x, 3.05, s.z);
  orb.castShadow = true;
  brdfGroup.add(orb);
}

// 7. 3D SH L2 Irradiance Probe Grid (visualized subtly & used to tint ambient fill)
const probeGrid = new IrradianceProbeGrid({
  min: new THREE.Vector3(-12, 1.5, -14),
  max: new THREE.Vector3(18, 12, 14),
  nx: 4, ny: 2, nz: 4,
});
probeGrid.bakeProcedural(
  new THREE.Color(0x5a90d8),
  new THREE.Color(0x4a3d2d),
  sky.sunDir,
  new THREE.Color(0xffdfa8),
);

// 8. Crest 4-Cascade Wave Lake + Interactive Wake Sim + Flowing Mountain Stream + Underwater Seabed Props
const wakeSim = new WakeRippleSim({ gridSize: 64, worldSize: 44, originX: -14, originZ: 12 });
const crestField = new CrestWaveField({ waterLevel, chopScale: 0.85 });
const { mesh: waterMesh, uniforms: waterUniforms } = crestField.createMesh({
  size: 56,
  segments: 84,
  sunDir: sky.sunDir,
  wakeSim,
});
waterMesh.position.set(-14, waterLevel, 12);
scene.add(waterMesh);

// Autonomous skimming wake buoy so the live wake ripples are always visible!
const buoy = new THREE.Mesh(
  new THREE.ConeGeometry(0.45, 1.1, 10),
  new THREE.MeshStandardMaterial({ color: 0xff5a36, roughness: 0.4, metalness: 0.1 }),
);
buoy.castShadow = true;
scene.add(buoy);

// Flowing mountain stream entering the lake seamlessly
const stream = new StreamSurface(
  [
    new THREE.Vector3(-32, 3.4, -14),
    new THREE.Vector3(-26, 1.8, -7),
    new THREE.Vector3(-21, 0.65, -1),
    new THREE.Vector3(-17, 0.14, 4.5),
    new THREE.Vector3(-14, 0.04, 9.0),
  ],
  { width: 3.2, segments: 52, flowSpeed: 2.2 },
);
scene.add(stream.mesh);

// Underwater sunken ruins / boulders for Underwater Snell's Window view
const rockGeo = new THREE.DodecahedronGeometry(1.1, 1);
const rockMat = new THREE.MeshStandardMaterial({ color: 0x3a5258, roughness: 0.88 });
for (let i = 0; i < 14; i++) {
  const a = (i / 14) * Math.PI * 2;
  const r = 4 + (i % 4) * 3.2;
  const rock = new THREE.Mesh(rockGeo, rockMat);
  const rx = -14 + Math.cos(a) * r;
  const rz = 12 + Math.sin(a) * r;
  rock.position.set(rx, heightAt(rx, rz) + 0.45, rz);
  rock.scale.set(1.1, 0.65 + (i % 3) * 0.25, 0.9);
  rock.rotation.set(i, i * 0.7, 0);
  scene.add(rock);
}

// 9. Interactive Verlet Cloth Banner on Lakeside Pole
const pole = new THREE.Mesh(
  new THREE.CylinderGeometry(0.08, 0.11, 5.4, 10),
  new THREE.MeshStandardMaterial({ color: 0x9aa4b0, metalness: 0.75, roughness: 0.35 }),
);
pole.position.set(-2.6, 3.1, 4.2);
pole.castShadow = true;
scene.add(pole);

const cloth = new ClothSimulation({
  width: 2.8,
  height: 1.5,
  cols: 12,
  rows: 7,
  pinLeftEdge: true,
});
cloth.mesh.position.set(-1.15, 4.9, 4.2);
scene.add(cloth.mesh);

// Deformable mud stamp showcase along shoreline
const mudField = new DeformableMudField({ resolution: 64, worldSize: 32, originX: -4, originZ: 6 });
for (let i = 0; i < 8; i++) mudField.stamp(-3.5 + i * 0.7, 5.5 + Math.sin(i) * 0.4, 0.55, 0.8);

// 10. Optional Underwater & Froxel Fog screen-space optical passes (composited cleanly on demand!)
const underwaterPass = new UnderwaterPass(waterLevel);
const froxelPass = new FroxelFogPass({ density: 0.008, heightFalloff: 0.11, anisotropy: 0.68, slices: 14 });
let froxelEnabled = true;
let clothEnabled = true;

// Camera orbit / tour / WASD flight controls
type ViewId = 'plaza' | 'brdf' | 'tower' | 'lake' | 'underwater' | 'dusk';
const VIEWS: Record<ViewId, { pos: THREE.Vector3; target: THREE.Vector3 }> = {
  plaza: { pos: new THREE.Vector3(14.5, 6.8, 13.5), target: new THREE.Vector3(4.5, 2.8, -2.5) },
  brdf: { pos: new THREE.Vector3(5.0, 4.1, 5.2), target: new THREE.Vector3(5.0, 2.9, -2.0) },
  tower: { pos: new THREE.Vector3(1.5, 8.2, 6.5), target: new THREE.Vector3(11.2, 8.5, -8.2) },
  lake: { pos: new THREE.Vector3(-1.5, 6.4, 24.5), target: new THREE.Vector3(-14, 0.4, 11.5) },
  underwater: { pos: new THREE.Vector3(-11.5, -2.1, 15.0), target: new THREE.Vector3(-15.5, 1.4, 10.0) },
  dusk: { pos: new THREE.Vector3(13.5, 5.6, 10.5), target: new THREE.Vector3(5.0, 3.2, -3.0) },
};
const TOUR_ORDER: ViewId[] = ['plaza', 'brdf', 'tower', 'lake', 'underwater', 'dusk'];

let currentView: ViewId = 'plaza';
let autoTour = autoStart;
let tourTimer = 0;
let camTarget = VIEWS.plaza.target.clone();
let camGoalPos = VIEWS.plaza.pos.clone();
let camGoalTarget = VIEWS.plaza.target.clone();
let yaw = 0.65;
let pitch = 0.24;
let orbitDist = 18;
let manualOrbit = false;

const input = new InputManager();
input.attach(pipeline.renderer.domElement);
const touch = new TouchControls(
  [
    { id: 'dive', label: '🌊', onPress: () => setView(currentView === 'underwater' ? 'lake' : 'underwater') },
    { id: 'tour', label: '▶', onPress: () => toggleAutoTour() },
  ],
  { autoShowOnTouch: true, bottomOffsetPx: 18 },
);

function setView(id: ViewId): void {
  currentView = id;
  manualOrbit = false;
  camGoalPos.copy(VIEWS[id].pos);
  camGoalTarget.copy(VIEWS[id].target);
  if (id === 'dusk' && !duskMode) {
    duskMode = true;
    applySkyMood();
  } else if (id !== 'dusk' && duskMode && autoTour) {
    duskMode = false;
    applySkyMood();
  }
  document.querySelectorAll('#viewBtns button').forEach((b) => {
    b.classList.toggle('on', b.getAttribute('data-view') === id);
  });
  document.getElementById('btnUnder')!.classList.toggle('active', id === 'underwater');
}

function toggleAutoTour(): void {
  autoTour = !autoTour;
  document.getElementById('btnAuto')!.classList.toggle('active', autoTour);
  document.getElementById('btnAuto')!.textContent = autoTour ? '■ Stop Tour' : '▶ Auto Tour';
}

// UI wiring
const panelEl = document.getElementById('panel')!;
const btnMenu = document.getElementById('btnMenu')!;
btnMenu.addEventListener('click', () => {
  panelEl.classList.toggle('hidden');
  btnMenu.classList.toggle('active', !panelEl.classList.contains('hidden'));
});
document.getElementById('btnAuto')!.addEventListener('click', toggleAutoTour);
document.getElementById('btnUnder')!.addEventListener('click', () => {
  autoTour = false;
  setView(currentView === 'underwater' ? 'lake' : 'underwater');
});
document.getElementById('btnTime')!.addEventListener('click', () => {
  duskMode = !duskMode;
  applySkyMood();
  document.getElementById('btnTime')!.textContent = duskMode ? '🌙 Dusk Night' : '🌅 Golden Hour';
});
document.getElementById('btnFog')!.addEventListener('click', (e) => {
  froxelEnabled = !froxelEnabled;
  (e.currentTarget as HTMLElement).classList.toggle('on', froxelEnabled);
});
document.getElementById('btnCloth')!.addEventListener('click', (e) => {
  clothEnabled = !clothEnabled;
  (e.currentTarget as HTMLElement).classList.toggle('on', clothEnabled);
});

document.querySelectorAll('#viewBtns button').forEach((b) => {
  b.addEventListener('click', () => {
    autoTour = false;
    document.getElementById('btnAuto')!.classList.remove('active');
    document.getElementById('btnAuto')!.textContent = '▶ Auto Tour';
    setView(b.getAttribute('data-view') as ViewId);
  });
});

function syncTierButtons(): void {
  document.querySelectorAll('#tierBtns button').forEach((b) => {
    b.classList.toggle('on', b.getAttribute('data-tier') === pipeline.tier);
  });
}
document.querySelectorAll('#tierBtns button').forEach((b) => {
  b.addEventListener('click', () => {
    pipeline.setQuality(b.getAttribute('data-tier') as QualityTier);
    syncTierButtons();
  });
});
syncTierButtons();

// Automated Benchmark Suite (`BenchmarkRunner`)
const benchRunner = new BenchmarkRunner('v3.7.0');
const benchBox = document.getElementById('benchBox')!;
document.getElementById('btnBench')!.addEventListener('click', () => {
  if (benchRunner.running) {
    benchRunner.cancel();
    benchBox.style.display = 'none';
    return;
  }
  const savedTier = pipeline.tier;
  benchBox.style.display = 'block';
  benchBox.textContent = 'Running Fresnel Engine multi-tier benchmark...';
  const tiers: QualityTier[] = ['phone', 'low', 'medium', 'high', 'ultra'];
  benchRunner.start(
    tiers.map((t) => ({
      id: `tier-${t}`,
      label: `${t.toUpperCase()} · showcase`,
      warmupFrames: 8,
      measureFrames: 30,
      setup: () => {
        pipeline.setQuality(t);
        syncTierButtons();
        setView('plaza');
      },
    })),
    {
      onProgress: (label, idx, total) => {
        benchBox.textContent = `Benchmarking (${idx}/${total}): ${label}...`;
      },
      onComplete: (report) => {
        pipeline.setQuality(savedTier);
        syncTierButtons();
        benchBox.textContent = `${formatBenchmarkTable(report)}\n\n(Click ⚡ Benchmark again to close)`;
      },
    },
  );
});

// SAH BVH Progressive Path-Tracer Reference Preview
const ptModal = document.getElementById('ptModal')!;
const ptCanvas = document.getElementById('ptCanvas') as HTMLCanvasElement;
document.getElementById('ptClose')!.addEventListener('click', () => {
  ptModal.style.display = 'none';
});
document.getElementById('btnPt')!.addEventListener('click', () => {
  ptModal.style.display = 'block';
  const tracer = new BvhPathTracer();
  const ptScene = new THREE.Group();
  ptScene.add(brdfGroup.clone(true));
  ptScene.add(plaza.clone());
  tracer.buildFromScene(ptScene);
  const ptCam = new THREE.PerspectiveCamera(46, ptCanvas.width / ptCanvas.height, 0.2, 120);
  ptCam.position.set(5.0, 4.1, 6.4);
  ptCam.lookAt(5.0, 2.5, -2.0);
  ptCam.updateProjectionMatrix();
  const ctx = ptCanvas.getContext('2d')!;
  const w = ptCanvas.width, h = ptCanvas.height;
  const buf = tracer.renderBuffer(ptCam, sky.sunDir, w, h, 2);
  const img = new ImageData(new Uint8ClampedArray(buf), w, h);
  ctx.putImageData(img, 0, 0);
});

if (autoStart) {
  document.getElementById('btnAuto')!.classList.add('active');
  document.getElementById('btnAuto')!.textContent = '■ Stop Tour';
}

// Main Loop
let simTime = 0;
let fpsAccum = 0;
let fpsFrames = 0;
const fpsBadge = document.getElementById('fpsBadge')!;
const statLine = document.getElementById('statLine')!;

const loop = new EngineLoop({
  fixedStep: 1 / 60,
  onFixedUpdate: (dt) => {
    simTime += dt;
    // Animate buoy & stamp wake ripples
    const bx = -14 + Math.cos(simTime * 0.72) * 7.5;
    const bz = 12 + Math.sin(simTime * 0.72) * 5.8;
    const sample = crestField.sample(bx, bz, simTime);
    buoy.position.set(bx, sample.height + 0.25, bz);
    buoy.rotation.z = -sample.normal.x * 0.65;
    buoy.rotation.x = sample.normal.z * 0.65;
    wakeSim.stamp(bx, bz, 1.5, 0.32);
    wakeSim.step();

    stream.update(dt);
    if (clothEnabled) {
      cloth.step(dt, new THREE.Vector3(5.2, 0.3, 1.8), simTime);
    }
  },
  onRender: (dt) => {
    const snap = input.poll();
    if (input.consumeEdge('KeyU')) {
      autoTour = false;
      setView(currentView === 'underwater' ? 'lake' : 'underwater');
    }

    if (autoTour) {
      tourTimer += dt;
      if (tourTimer > 6.5) {
        tourTimer = 0;
        const nextIdx = (TOUR_ORDER.indexOf(currentView) + 1) % TOUR_ORDER.length;
        setView(TOUR_ORDER[nextIdx]);
      }
    }

    // Orbit drag or WASD/touch movement
    const mx = THREE.MathUtils.clamp(snap.moveX + touch.state.moveX, -1, 1);
    const my = THREE.MathUtils.clamp(snap.moveY + touch.state.moveY, -1, 1);
    if (Math.abs(snap.lookX) > 0.001 || Math.abs(snap.lookY) > 0.001 || Math.abs(snap.zoomDelta) > 0.001) {
      if (!manualOrbit) {
        const off = camera.position.clone().sub(camTarget);
        orbitDist = Math.max(3, off.length());
        yaw = Math.atan2(off.x, off.z);
        pitch = Math.asin(THREE.MathUtils.clamp(off.y / orbitDist, -0.85, 0.85));
        manualOrbit = true;
        autoTour = false;
      }
      yaw -= snap.lookX * 0.006;
      pitch = THREE.MathUtils.clamp(pitch + snap.lookY * 0.005, -0.75, 1.15);
      orbitDist = THREE.MathUtils.clamp(orbitDist * (1 + snap.zoomDelta * 0.001), 3, 75);
    }

    if (Math.abs(mx) > 0.05 || Math.abs(my) > 0.05) {
      manualOrbit = true;
      autoTour = false;
      const fwd = new THREE.Vector3();
      camera.getWorldDirection(fwd);
      fwd.y = 0;
      fwd.normalize();
      const right = new THREE.Vector3().crossVectors(fwd, THREE.Object3D.DEFAULT_UP).normalize();
      camTarget.addScaledVector(fwd, my * dt * 14);
      camTarget.addScaledVector(right, mx * dt * 14);
    }

    if (manualOrbit) {
      camera.position.set(
        camTarget.x + Math.sin(yaw) * Math.cos(pitch) * orbitDist,
        camTarget.y + Math.sin(pitch) * orbitDist,
        camTarget.z + Math.cos(yaw) * Math.cos(pitch) * orbitDist,
      );
    } else {
      const k = 1 - Math.exp(-3.2 * dt);
      camera.position.lerp(camGoalPos, k);
      camTarget.lerp(camGoalTarget, k);
      // Gentle cinematic sway
      if (autoTour) {
        camera.position.x += Math.sin(simTime * 0.35) * dt * 0.55;
      }
    }
    camera.lookAt(camTarget);

    // Update GPU systems
    sky.update(camera.position);
    waterUniforms.uTime.value = simTime;
    waterUniforms.uSunDir.value.copy(sky.sunDir);
    quadtreeTerrain.update(camera.position);
    const binned = clusteredLights.update(camera);
    areaLights.syncUniforms();

    // Sync underwater / froxel atmospheric density cleanly before RenderPipeline draws
    if (camera.position.y < waterLevel - 0.02) {
      sky.fog.color.setHex(0x072b38);
      sky.fog.density = 0.048;
    } else if (froxelEnabled) {
      sky.fog.density = duskMode ? 0.0042 : 0.0021;
    } else {
      sky.fog.density = 0.0008;
    }

    pipeline.render(dt, sky.sunDir);

    const { draws, triangles: tris } = pipeline.stats;
    profiler.recordFrame(dt * 1000);
    diagnostics.recordFrame(dt, dt * 1000);
    benchRunner.recordFrame(dt * 1000, draws);

    fpsAccum += dt;
    fpsFrames++;
    if (fpsAccum >= 0.4) {
      const fps = Math.round(fpsFrames / fpsAccum);
      fpsBadge.textContent = `${fps} fps`;
      statLine.textContent = `${fps} fps · ${draws} draws · ${(tris / 1000).toFixed(1)}k tris · ${pipeline.tier.toUpperCase()} · ${binned} clustered lights · ${probeGrid.probes.length} SH probes`;
      fpsAccum = 0;
      fpsFrames = 0;
    }

    // Keep unused references cleanly bound for tree-shake parity
    void underwaterPass;
    void froxelPass;
    void mudField;
  },
});

loop.start();
