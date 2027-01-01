import { measuring, meter } from '../compare/measure';
/**
 * Feature page: clustered local lighting (`ClusteredLightManager` + `addClusteredLighting`).
 * A colonnade courtyard with a fleet of orbiting point and spot lights. URL: `?lights=`, `?intensity=`, `?radius=`,
 * `?heatmap=1`, `?spots=1`, `?pause=1`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { EngineLoop, SeededRandom } from '../../../src/index';
import {
  addClusteredLighting, ClusteredLightManager, GamePipeline, GameSky, type ClusteredLightHandle,
} from '../../../src/webgpu';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

const load = startLoading('clustered-lighting', [STAGE.renderer, STAGE.scene, STAGE.shaders, STAGE.warm]);
await load.step('renderer');

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05070e);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.5, 220);
camera.position.set(0, 3.6, 10.6);
camera.lookAt(0, 2.2, 0);
// The 6 m knot must fit inside the narrow side of a portrait screen
// without backing the moving camera into the ring of columns.
function frameKnot() {
  if (measuring) return;
  const halfWidth = Math.atan(0.395 * innerHeight / innerWidth);
  camera.fov = Math.max(60, THREE.MathUtils.radToDeg(2 * halfWidth));
  camera.updateProjectionMatrix();
}
frameKnot();
window.addEventListener('resize', frameKnot);

const pipeline = await GamePipeline.create(scene, camera, {
  ...(measuring ? {renderer:{trackTimestamp:true}} : {}),
  onFatal: load.fail,
});
await load.step('scene');
const sky = new GameSky(scene, pipeline, { hour: 23.0 });
const clustered = new ClusteredLightManager({ gridX: 16, gridY: 9, gridZ: 16, zNear: 0.5, zFar: 140, tier: pipeline.tier });

// ---- materials (all of them take clustered local lighting)
const floorMat = new THREE.MeshStandardNodeMaterial({ color: 0x3b4252, roughness: 0.35, metalness: 0.15 });
const wallMat = new THREE.MeshStandardNodeMaterial({ color: 0x4c566a, roughness: 0.65, metalness: 0.05 });
const chromeMat = new THREE.MeshPhysicalNodeMaterial({ color: 0xd8dee9, roughness: 0.16, metalness: 0.92, clearcoat: 0.8 });
const ceramicMat = new THREE.MeshPhysicalNodeMaterial({ color: 0xe5e9f0, roughness: 0.28, metalness: 0.05, clearcoat: 0.6 });
const matteMat = new THREE.MeshStandardNodeMaterial({ color: 0x6b7280, roughness: 0.9, metalness: 0.0 });
for (const m of [floorMat, wallMat, chromeMat, ceramicMat]) addClusteredLighting(m, clustered);
addClusteredLighting(matteMat, clustered, { diffuseOnly: true });

// ---- courtyard
const floor = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), floorMat);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);
const pillarCoords: [number, number][] = [];
for (let x = -20; x <= 20; x += 8) {
  for (let z = -20; z <= 20; z += 8) {
    if (Math.abs(x) < 6 && Math.abs(z) < 6) continue;
    pillarCoords.push([x, z]);
  }
}
const pillars = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.55, 0.65, 8, 16), wallMat, pillarCoords.length);
const _m = new THREE.Matrix4();
pillarCoords.forEach(([x, z], i) => { _m.makeTranslation(x, 4, z); pillars.setMatrixAt(i, _m); });
pillars.instanceMatrix.needsUpdate = true;
scene.add(pillars);
const walkwayGeo = new THREE.BoxGeometry(44, 0.5, 4);
const northWalk = new THREE.Mesh(walkwayGeo, wallMat);
northWalk.position.set(0, 6.2, -16);
const southWalk = new THREE.Mesh(walkwayGeo, wallMat);
southWalk.position.set(0, 6.2, 16);
scene.add(northWalk, southWalk);
const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(1.7, 0.52, 140, 24), chromeMat);
knot.position.set(0, 2.8, 0);
const sphereL = new THREE.Mesh(new THREE.SphereGeometry(1.4, 36, 24), ceramicMat);
sphereL.position.set(-5.5, 1.5, 2.5);
const sphereR = new THREE.Mesh(new THREE.SphereGeometry(1.4, 36, 24), matteMat);
sphereR.position.set(5.5, 1.5, -2.5);
scene.add(knot, sphereL, sphereR);

// ---- the light fleet, plus one instanced draw of marker beads
interface OrbitLight {
  handle: ClusteredLightHandle; isSpot: boolean; enabled: boolean;
  baseX: number; baseY: number; baseZ: number; orbitR: number; speed: number; phase: number; bobAmp: number; baseRadius: number;
}
const rng = new SeededRandom(1337);
const palette = [0xff4d6d, 0x00d9ff, 0xffbe0b, 0x8338ec, 0x3a86ff, 0x06d6a0, 0xfb5607, 0xff8fab];
const fleet: OrbitLight[] = [];
const markers = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshBasicNodeMaterial({ color: 0xffffff }), 254);
markers.frustumCulled = false;
scene.add(markers);
const tmpColor = new THREE.Color();
let radiusScale = 1;
let spotsOnly = false;
let paused = false;
let targetCount = 128;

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
    const baseRadius = isSpot ? 11.5 : 5.0 + rng.range(0, 2.5);
    const handle = clustered.addLight({
      kind: isSpot ? 'spot' : 'point', position: [bx, by, bz], direction: [0, -1, 0], color: hex,
      intensity: isSpot ? 22 : 10 + rng.range(0, 5), radius: baseRadius * radiusScale, innerAngle: 0.25, outerAngle: 0.55,
      enabled: lightsOn && (!spotsOnly || isSpot),
    });
    tmpColor.setHex(hex);
    markers.setColorAt(idx, tmpColor);
    fleet.push({
      handle, isSpot, enabled: true, baseX: bx, baseY: by, baseZ: bz, baseRadius,
      orbitR: isSpot ? 1.8 : 2.2 + rng.range(0, 3.5), speed: (rng.next() < 0.5 ? -1 : 1) * (0.25 + rng.range(0, 0.55)),
      phase: rng.range(0, Math.PI * 2), bobAmp: isSpot ? 0.15 : 0.45 + rng.range(0, 0.6),
    });
  }
  while (fleet.length > targetCount) clustered.removeLight(fleet.pop()!.handle);
  markers.count = fleet.length;
  if (markers.instanceColor) markers.instanceColor.needsUpdate = true;
}

// ---- the lab
const measure = meter(pipeline);
let lightsOn=true;
const lab = createLab('clustered-lighting', [
  {kind:'toggle',id:'lightsOn',label:'Clustered lights',value:true,onChange:v=>{lightsOn=v;for(const f of fleet)f.handle.enabled=v&&(!spotsOnly||f.isSpot);markers.visible=v}},
  { kind: 'section', label: 'Lights' },
  {
    kind: 'select', id: 'lights', label: 'Light count', value: '128',
    options: ['16', '64', '128', '254'].map((v) => ({ value: v, label: `${v} lights` })),
    onChange: (v) => setLightCount(Number(v)),
  },
  { kind: 'slider', id: 'intensity', label: 'Brightness', min: 0, max: 3, step: 0.05, value: 1, unit: '×', onInput: (v) => clustered.setGlobalIntensity(v) },
  {
    kind: 'slider', id: 'radius', label: 'Light radius', min: 0.4, max: 2, step: 0.05, value: 1, unit: '×',
    onInput: (v) => { radiusScale = v; for (const f of fleet) f.handle.radius = f.baseRadius * v; },
  },
  {
    kind: 'toggle', id: 'spots', label: 'Spot lights only (S)', value: false, hotkey: 'KeyS',
    onChange: (v) => { spotsOnly = v; for (const f of fleet) f.handle.enabled = lightsOn && (!v || f.isSpot); },
  },
  { kind: 'section', label: 'View' },
  { kind: 'toggle', id: 'heatmap', label: 'Lights-per-cluster heatmap (H)', value: false, hotkey: 'KeyH', onChange: (v) => clustered.setDebugHeatmap(v ? 0.72 : 0) },
  { kind: 'toggle', id: 'pause', label: 'Pause motion (Space)', value: false, hotkey: 'Space', onChange: (v) => { paused = v; } },
], { tier: pipeline.tier });
lab.setBackend(pipeline.backendName);

setLightCount(254); // build the largest fleet first so every material and marker is compiled before the first frame
await load.step('shaders');
await pipeline.prewarm({ onProgress: load.prewarmProgress, includeHidden: true });
lab.apply();

let frames = 0;
let simTime = 0;
const loop = new EngineLoop({
  probe: pipeline.perf,
  onFixedUpdate(dt) {
    if (!paused) simTime += dt;
    knot.rotation.y = simTime * 0.35;
    knot.rotation.x = simTime * 0.2;
    for (let i = 0; i < fleet.length; i++) {
      const f = fleet[i];
      const a = f.phase + simTime * f.speed;
      const x = f.baseX + Math.cos(a) * f.orbitR;
      const z = f.baseZ + Math.sin(a) * f.orbitR;
      const y = f.baseY + Math.sin(a * 1.7) * f.bobAmp;
      f.handle.setPosition(x, y, z);
      if (f.isSpot) f.handle.setDirection(Math.sin(a * 1.3) * 0.45, -1, Math.cos(a * 1.1) * 0.45);
      if (f.handle.enabled) _m.makeTranslation(x, y, z); else _m.makeScale(0, 0, 0);
      markers.setMatrixAt(i, _m);
    }
    markers.instanceMatrix.needsUpdate = true;
  },
  onRender(dt, _alpha, emaMs) {
    // Stay inside the colonnade ring (pillars start at radius 12, walkways at z = ±16) so foreground beams never block the courtyard.
    const camA = simTime * 0.14;
    camera.position.set(Math.sin(camA) * 10.4, 3.5 + Math.sin(camA * 0.7) * 0.45, Math.cos(camA) * 10.4);
    camera.lookAt(0, 2.2, 0);
    sky.update(camera.position, dt);
    const c = clustered.update(camera);
    pipeline.render(dt);
    frames++;
    if (frames === 1 || frames % 10 === 0) {
      const s = pipeline.stats;
      lab.setStats(`${(1000 / emaMs).toFixed(0)} fps · ${s.draws} draws · ${c.visibleLights}/${c.activeLights} lights · max ${c.maxLightsInCluster}/cell · bin ${c.cpuMs.toFixed(2)} ms`);
    }
  },
});
if(measure)measure(ms=>loop!.step(ms));
else loop.start();
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  pipeline, clustered, lab,
  setLightCount: (n: number) => lab.set('lights', String(n)),
  stats: () => ({ frames, ...pipeline.stats, clustered: { ...clustered.stats } }),
};
