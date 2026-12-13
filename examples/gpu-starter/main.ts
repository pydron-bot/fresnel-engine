/**
 * Fresnel Engine — WebGPU starter: the smallest complete game-rendering setup.
 *
 * `GamePipeline` (WebGPURenderer + the full TSL post chain, WebGL 2 fallback) + `GameSky` (physical atmosphere,
 * sun/moon shadows, IBL, fog, volumetric clouds) + `EngineLoop` (fixed-step simulation, interpolated rendering).
 * URL switches: `?backend=webgl`, `?tier=phone|low|medium|high|ultra`, `?hour=7.5`.
 */
import * as THREE from 'three/webgpu';
import { EngineLoop, ENGINE_VERSION, QualityManager, type QualityTier } from '../../src/index';
import { GamePipeline, GameSky } from '../../src/webgpu';

const params = new URLSearchParams(location.search);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 2000);
camera.position.set(14, 6, 18);

const pipeline = await GamePipeline.create(scene, camera, {
  onFatal: (m) => {
    document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:auto 10px 10px 10px;color:#fca5a5;white-space:pre-wrap">${m}</pre>`);
  },
});
const sky = new GameSky(scene, pipeline, { hour: Number(params.get('hour') ?? 16.8) });

// Adaptive quality: starts at the pipeline's tier, steps down under sustained load and back up with headroom.
// `?adaptive=0` pins the tier (the tier buttons always work).
const quality = new QualityManager({
  initial: pipeline.tier,
  adaptive: params.get('adaptive') !== '0',
  notifyInitial: false,
  onChange: (t) => { pipeline.setQuality(t); syncTiers(); },
});

// Ground with drifting cloud shadows (node materials take shader features such as cloud shadows).
const groundMat = new THREE.MeshStandardNodeMaterial({ color: 0x6d7a5e, roughness: 0.92 });
sky.clouds?.injectCloudShadows(groundMat);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// A few PBR exhibits.
const exhibits: THREE.Mesh[] = [];
const mats = [
  new THREE.MeshPhysicalNodeMaterial({ color: 0xd4af37, metalness: 1, roughness: 0.22 }),
  new THREE.MeshPhysicalNodeMaterial({ color: 0xb91c1c, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 }),
  new THREE.MeshStandardNodeMaterial({ color: 0xe5e7eb, roughness: 0.6 }),
  new THREE.MeshPhysicalNodeMaterial({ color: 0x2dd4bf, roughness: 0.4, sheen: 1, sheenColor: new THREE.Color(0x99f6e4) }),
];
const geos = [new THREE.SphereGeometry(1.4, 48, 32), new THREE.TorusKnotGeometry(1, 0.34, 160, 24), new THREE.BoxGeometry(2.2, 2.2, 2.2), new THREE.CylinderGeometry(1.1, 1.1, 2.6, 40)];
geos.forEach((g, i) => {
  const m = new THREE.Mesh(g, mats[i]);
  m.position.set((i - 1.5) * 4.2, 1.6, 0);
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
  exhibits.push(m);
});

// UI: backend badge + tier switcher.
document.getElementById('backend')!.textContent = pipeline.backendName;
document.getElementById('backend')!.title = pipeline.info.backendWhy;
const tiersEl = document.getElementById('tiers')!;
const tiers: QualityTier[] = ['phone', 'low', 'medium', 'high', 'ultra'];
function syncTiers(): void {
  tiersEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tier === pipeline.tier));
}
for (const t of tiers) {
  const b = document.createElement('button');
  b.className = 'pill';
  b.dataset.tier = t;
  b.textContent = t;
  b.onclick = () => quality.setTier(t);
  tiersEl.appendChild(b);
}
syncTiers();
const statsEl = document.getElementById('stats')!;

let frames = 0;
let simTime = 0;
const loop = new EngineLoop({
  onFixedUpdate(dt) {
    simTime += dt;
    exhibits.forEach((m, i) => { m.rotation.y = simTime * (0.25 + i * 0.1); });
  },
  onRender(dt, _alpha, emaMs) {
    const a = simTime * 0.05;
    camera.position.set(Math.sin(a) * 20, 6.5, Math.cos(a) * 20);
    camera.lookAt(0, 1.4, 0);
    sky.update(camera.position, dt);
    pipeline.render(dt);
    quality.sample(dt * 1000);
    frames++;
    if (frames % 15 === 0) {
      const s = pipeline.stats;
      statsEl.textContent = `v${ENGINE_VERSION} · ${(1000 / emaMs).toFixed(0)} fps · ${s.draws} draws · ${(s.triangles / 1000).toFixed(0)}k tris`;
    }
  },
});
loop.start();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: pipeline.backendName, frames, tier: pipeline.tier, ...pipeline.stats }),
  /** Debug handles for automated checks and console tweaking. */
  pipeline,
  sky,
  quality,
};
