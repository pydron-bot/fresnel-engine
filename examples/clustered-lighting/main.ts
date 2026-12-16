/**
 * Fresnel Engine — Clustered Forward Local Lighting Showcase.
 *
 * Demonstrates 3D frustum-clustered point and spot lights (`ClusteredLightManager` + `addClusteredLighting`)
 * on both WebGPU and WebGL 2 with zero mid-game shader compiles:
 * - Up to 254 dynamic point & spot lights packed into 2 `DataTexture`s (2 samplers total).
 * - Live light-count and quality-tier switching with zero pipeline rebuilds.
 * - Lights-per-cluster density heatmap overlay (`H` or `?heatmap=1`).
 *
 * URL switches: `?backend=webgl`, `?tier=phone|low|medium|high|ultra`, `?lights=128`, `?heatmap=1`.
 */
import * as THREE from 'three/webgpu';
import {
  EngineLoop,
  ENGINE_VERSION,
  SeededRandom,
  type QualityTier,
} from '../../src/index';
import {
  addClusteredLighting,
  ClusteredLightManager,
  GamePipeline,
  GameSky,
  type ClusteredLightHandle,
} from '../../src/webgpu';

const params = new URLSearchParams(location.search);
const initialLights = Math.max(1, Math.min(254, Number(params.get('lights') ?? 128)));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05070e);
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.5, 220);
camera.position.set(0, 12, 26);
camera.lookAt(0, 2, 0);

const pipeline = await GamePipeline.create(scene, camera, {
  onFatal: (m) => {
    document.body.insertAdjacentHTML(
      'beforeend',
      `<pre style="position:fixed;inset:auto 10px 10px 10px;color:#fca5a5;white-space:pre-wrap">${m}</pre>`,
    );
  },
});

const sky = new GameSky(scene, pipeline, { hour: 23.0 });
const clustered = new ClusteredLightManager({
  gridX: 16,
  gridY: 9,
  gridZ: 16,
  zNear: 0.5,
  zFar: 140,
  tier: pipeline.tier,
});

let heatmapOn = params.get('heatmap') === '1';
let spotsOnly = false;
let motionPaused = false;
clustered.setDebugHeatmap(heatmapOn ? 0.72 : 0);

// ---- Materials (all receive clustered local lighting via shaderfx)
const floorMat = new THREE.MeshStandardNodeMaterial({ color: 0x3b4252, roughness: 0.35, metalness: 0.15 });
const wallMat = new THREE.MeshStandardNodeMaterial({ color: 0x4c566a, roughness: 0.65, metalness: 0.05 });
const chromeMat = new THREE.MeshPhysicalNodeMaterial({ color: 0xd8dee9, roughness: 0.16, metalness: 0.92, clearcoat: 0.8 });
const ceramicMat = new THREE.MeshPhysicalNodeMaterial({ color: 0xe5e9f0, roughness: 0.28, metalness: 0.05, clearcoat: 0.6 });
const matteMat = new THREE.MeshStandardNodeMaterial({ color: 0x6b7280, roughness: 0.9, metalness: 0.0 });

addClusteredLighting(floorMat, clustered);
addClusteredLighting(wallMat, clustered);
addClusteredLighting(chromeMat, clustered);
addClusteredLighting(ceramicMat, clustered);
addClusteredLighting(matteMat, clustered, { diffuseOnly: true });

// ---- Multi-level architectural courtyard
const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), floorMat);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

// Instanced colonnade pillars
const pillarGeo = new THREE.CylinderGeometry(0.55, 0.65, 8, 16);
const pillarCoords: [number, number][] = [];
for (let x = -20; x <= 20; x += 8) {
  for (let z = -20; z <= 20; z += 8) {
    if (Math.abs(x) < 6 && Math.abs(z) < 6) continue;
    pillarCoords.push([x, z]);
  }
}
const pillars = new THREE.InstancedMesh(pillarGeo, wallMat, pillarCoords.length);
const _m = new THREE.Matrix4();
pillarCoords.forEach(([x, z], i) => {
  _m.makeTranslation(x, 4, z);
  pillars.setMatrixAt(i, _m);
});
pillars.instanceMatrix.needsUpdate = true;
scene.add(pillars);

// Elevated gallery walkways (shows 3D depth-sliced clustering vs 2D tiling)
const walkwayGeo = new THREE.BoxGeometry(44, 0.5, 4);
const northWalk = new THREE.Mesh(walkwayGeo, wallMat);
northWalk.position.set(0, 6.2, -16);
const southWalk = new THREE.Mesh(walkwayGeo, wallMat);
southWalk.position.set(0, 6.2, 16);
scene.add(northWalk, southWalk);

// Center PBR sculptures
const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(1.7, 0.52, 140, 24), chromeMat);
knot.position.set(0, 2.8, 0);
const sphereL = new THREE.Mesh(new THREE.SphereGeometry(1.4, 36, 24), ceramicMat);
sphereL.position.set(-5.5, 1.5, 2.5);
const sphereR = new THREE.Mesh(new THREE.SphereGeometry(1.4, 36, 24), matteMat);
sphereR.position.set(5.5, 1.5, -2.5);
scene.add(knot, sphereL, sphereR);

// ---- Dynamic light fleet (point + spot lights + 1 instanced marker draw)
interface OrbitLight {
  handle: ClusteredLightHandle;
  isSpot: boolean;
  baseX: number;
  baseY: number;
  baseZ: number;
  orbitR: number;
  speed: number;
  phase: number;
  bobAmp: number;
  baseIntensity: number;
}

const rng = new SeededRandom(1337);
const palette = [
  0xff4d6d, 0x00d9ff, 0xffbe0b, 0x8338ec, 0x3a86ff, 0x06d6a0, 0xfb5607, 0xff8fab,
];
const fleet: OrbitLight[] = [];

const markerGeo = new THREE.SphereGeometry(0.16, 10, 8);
const markerMat = new THREE.MeshBasicNodeMaterial({ color: 0xffffff });
const markers = new THREE.InstancedMesh(markerGeo, markerMat, 254);
markers.frustumCulled = false;
scene.add(markers);

let targetCount = initialLights;
const _tmpColor = new THREE.Color();

function setLightCount(count: number): void {
  targetCount = Math.max(1, Math.min(254, count));
  while (fleet.length < targetCount) {
    const idx = fleet.length;
    const isSpot = idx % 5 === 0;
    const hex = palette[idx % palette.length];
    const ring = 4.5 + (idx % 7) * 4.8 + rng.range(-1.5, 1.5);
    const angle = (idx * 2.39996) % (Math.PI * 2);
    const bx = Math.cos(angle) * ring;
    const bz = Math.sin(angle) * ring;
    const by = isSpot ? 7.4 + rng.range(-0.4, 0.8) : 1.0 + (idx % 3) * 2.2 + rng.range(0, 0.7);
    const baseIntensity = isSpot ? 22 : 10 + rng.range(0, 5);
    const radius = isSpot ? 11.5 : 5.0 + rng.range(0, 2.5);

    const handle = clustered.addLight({
      kind: isSpot ? 'spot' : 'point',
      position: [bx, by, bz],
      direction: [0, -1, 0],
      color: hex,
      intensity: baseIntensity,
      radius,
      innerAngle: 0.25,
      outerAngle: 0.55,
      enabled: !spotsOnly || isSpot,
    });
    _tmpColor.setHex(hex);
    markers.setColorAt(idx, _tmpColor);
    fleet.push({
      handle,
      isSpot,
      baseX: bx,
      baseY: by,
      baseZ: bz,
      orbitR: isSpot ? 1.8 : 2.2 + rng.range(0, 3.5),
      speed: (rng.next() < 0.5 ? -1 : 1) * (0.25 + rng.range(0, 0.55)),
      phase: rng.range(0, Math.PI * 2),
      bobAmp: isSpot ? 0.15 : 0.45 + rng.range(0, 0.6),
      baseIntensity,
    });
  }
  while (fleet.length > targetCount) {
    const removed = fleet.pop()!;
    clustered.removeLight(removed.handle);
  }
  markers.count = fleet.length;
  if (markers.instanceColor) markers.instanceColor.needsUpdate = true;
  syncControls();
}

// ---- UI wiring
document.getElementById('backend')!.textContent = pipeline.backendName;
const statsEl = document.getElementById('stats')!;
const countsEl = document.getElementById('counts')!;
const tiersEl = document.getElementById('tiers')!;
const heatmapBtn = document.getElementById('heatmapBtn')!;
const spotsBtn = document.getElementById('spotsBtn')!;
const pauseBtn = document.getElementById('pauseBtn')!;

for (const n of [16, 64, 128, 254]) {
  const b = document.createElement('button');
  b.className = 'pill';
  b.dataset.count = String(n);
  b.textContent = String(n);
  b.onclick = () => setLightCount(n);
  countsEl.appendChild(b);
}

const tiers: QualityTier[] = ['phone', 'low', 'medium', 'high', 'ultra'];
for (const t of tiers) {
  const b = document.createElement('button');
  b.className = 'pill';
  b.dataset.tier = t;
  b.textContent = t;
  b.onclick = () => {
    pipeline.setQuality(t);
    clustered.setTier(t);
    syncControls();
  };
  tiersEl.appendChild(b);
}

function toggleHeatmap(): void {
  heatmapOn = !heatmapOn;
  clustered.setDebugHeatmap(heatmapOn ? 0.72 : 0);
  syncControls();
}

function toggleSpots(): void {
  spotsOnly = !spotsOnly;
  for (const f of fleet) f.handle.enabled = !spotsOnly || f.isSpot;
  syncControls();
}

function togglePause(): void {
  motionPaused = !motionPaused;
  syncControls();
}

heatmapBtn.onclick = toggleHeatmap;
spotsBtn.onclick = toggleSpots;
pauseBtn.onclick = togglePause;

addEventListener('keydown', (e) => {
  if (e.code === 'KeyH') toggleHeatmap();
  else if (e.code === 'KeyS') toggleSpots();
  else if (e.code === 'Space') togglePause();
});

function syncControls(): void {
  countsEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.count) === targetCount));
  tiersEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tier === pipeline.tier));
  heatmapBtn.classList.toggle('on', heatmapOn);
  spotsBtn.classList.toggle('on', spotsOnly);
  pauseBtn.classList.toggle('on', motionPaused);
}

setLightCount(initialLights);

// ---- Loop
let frames = 0;
let simTime = 0;
const loop = new EngineLoop({
  onFixedUpdate(dt) {
    if (!motionPaused) simTime += dt;
    knot.rotation.y = simTime * 0.35;
    knot.rotation.x = simTime * 0.2;
    for (let i = 0; i < fleet.length; i++) {
      const f = fleet[i];
      const a = f.phase + simTime * f.speed;
      const x = f.baseX + Math.cos(a) * f.orbitR;
      const z = f.baseZ + Math.sin(a) * f.orbitR;
      const y = f.baseY + Math.sin(a * 1.7) * f.bobAmp;
      f.handle.setPosition(x, y, z);
      if (f.isSpot) {
        // Sweep spotlight gently across the floor
        f.handle.setDirection(Math.sin(a * 1.3) * 0.45, -1, Math.cos(a * 1.1) * 0.45);
      }
      if (f.handle.enabled) {
        _m.makeTranslation(x, y, z);
      } else {
        _m.makeScale(0, 0, 0);
      }
      markers.setMatrixAt(i, _m);
    }
    markers.instanceMatrix.needsUpdate = true;
  },
  onRender(dt, _alpha, emaMs) {
    const camA = simTime * 0.14;
    camera.position.set(Math.sin(camA) * 24, 10.5 + Math.sin(camA * 0.7) * 2.5, Math.cos(camA) * 24);
    camera.lookAt(0, 2.5, 0);
    sky.update(camera.position, dt);
    const cStats = clustered.update(camera);
    pipeline.render(dt);
    frames++;
    if (frames === 1 || frames % 10 === 0) {
      const s = pipeline.stats;
      statsEl.textContent =
        `v${ENGINE_VERSION} · ${(1000 / emaMs).toFixed(0)} fps · ${s.draws} draws · ` +
        `${cStats.visibleLights}/${cStats.activeLights} lights · max ${cStats.maxLightsInCluster}/cell · ` +
        `bin ${cStats.cpuMs.toFixed(2)} ms · ${(s.triangles / 1000).toFixed(1)}k tris`;
    }
  },
});
loop.start();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  pipeline,
  clustered,
  setLightCount,
  toggleHeatmap,
  toggleSpots,
  stats: () => ({
    frames,
    ...pipeline.stats,
    clustered: { ...clustered.stats },
  }),
};
