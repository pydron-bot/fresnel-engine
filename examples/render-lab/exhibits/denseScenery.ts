/**
 * Dense scenery trial exhibit for Render Lab (`?denseScene=rocks|forest|cliffs`).
 *
 * Isolates all `three-virtual-geometry@0.1.3` loading behind a lazy dynamic `import()` strictly on
 * WebGPU `high` and `ultra` tiers: `phone`, `low`, `medium`, and WebGL 2 never load or fetch the package.
 *
 * URL switches (shareable for RTX 5070 Laptop follow-up runs):
 *  - `?denseScene=rocks|forest|cliffs` (default: disabled / `none`)
 *  - `?denseMode=regular|occlusion|tvg` (default: `regular`)
 *  - `?tvgError=1` (pixel error threshold for `three-virtual-geometry`, default: `1`)
 *  - `?tvgOcc=on|off` (fixes `vg.occlusion.auto = false` and `enabled` per run, default: `on`)
 *  - `?denseView=ground|overhead|flight` (camera pose preset, default: `ground`)
 */
import * as THREE from 'three/webgpu';
import { heightAt, LAKE } from '../world';
import type { OcclusionCuller } from '../../../src/webgpu/core/occlusion';
import type { GpuTimer } from '../../../src/webgpu/core/timing';

export type DenseSceneKind = 'none' | 'rocks' | 'forest' | 'cliffs';
export type DenseMode = 'regular' | 'occlusion' | 'tvg';
export type DenseView = 'ground' | 'overhead' | 'flight';

export interface DenseSceneryConfig {
  scene: DenseSceneKind;
  mode: DenseMode;
  tvgError: number;
  tvgOcc: boolean;
  view: DenseView;
  preset: string | null;
  isWebGPU: boolean;
}

export function parseDenseConfig(params: URLSearchParams, preset: string | null, isWebGPU: boolean): DenseSceneryConfig {
  const sc = (params.get('denseScene') ?? 'none').toLowerCase();
  const scene: DenseSceneKind = sc === 'rocks' || sc === 'forest' || sc === 'cliffs' ? sc : 'none';
  const md = (params.get('denseMode') ?? 'regular').toLowerCase();
  const rawMode: DenseMode = md === 'occlusion' || md === 'tvg' ? md : 'regular';
  const eligible = isWebGPU && (preset === 'High' || preset === 'Ultra' || preset === null);
  const mode: DenseMode = rawMode === 'tvg' && !eligible ? 'regular' : rawMode === 'occlusion' && !isWebGPU ? 'regular' : rawMode;
  const err = Number(params.get('tvgError') ?? '1');
  const tvgError = Number.isFinite(err) && err > 0 ? err : 1;
  const tvgOcc = (params.get('tvgOcc') ?? 'on').toLowerCase() !== 'off';
  const vw = (params.get('denseView') ?? 'ground').toLowerCase();
  const view: DenseView = vw === 'overhead' || vw === 'flight' ? vw : 'ground';
  return { scene, mode, tvgError, tvgOcc, view, preset, isWebGPU };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash3(x: number, y: number, z: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

function triCount(g: THREE.BufferGeometry): number {
  return (g.index ? g.index.count : g.attributes.position.count) / 3;
}

/** Deterministic procedural high-poly boulder (`IcosahedronGeometry`, stratified faceted rock ridges). */
function makeRockGeometry(detail: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1.0, detail);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const strata = Math.sin(y * 7.5 + seed) * 0.08 + Math.cos(x * 5.2 - z * 4.7 + seed * 1.7) * 0.07;
    const ridge = Math.abs(Math.sin(x * 3.1 + y * 2.4 + z * 2.9 + seed * 0.6)) * 0.14;
    const micro = (hash3(Math.round(x * 14), Math.round(y * 14), Math.round(z * 14)) - 0.5) * 0.035;
    const r = 0.86 + strata + ridge + micro;
    x *= r * 1.18;
    y *= r * 0.78;
    z *= r * 1.05;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

/** High-poly gnarled bark trunk (no leaves; step 4 handles foliage separately per plan). */
function makeTrunkGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.18, 0.52, 11.5, 48, 84, false);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const h = (y + 5.75) / 11.5;
    const ang = Math.atan2(z, x);
    const bark = Math.sin(ang * 11 + h * 18) * 0.025 + Math.cos(ang * 19 - h * 31) * 0.014;
    const flare = 1 + Math.pow(Math.max(0, 1 - h * 3.8), 2) * 0.45 * (0.8 + 0.25 * Math.cos(ang * 5));
    const leanX = Math.sin(h * Math.PI * 0.9) * 0.42;
    const leanZ = Math.cos(h * Math.PI * 1.4) * 0.22 - 0.22;
    x = x * flare + Math.cos(ang) * bark + leanX;
    z = z * flare + Math.sin(ang) * bark + leanZ;
    p.setXYZ(i, x, y + 5.75, z);
  }
  g.computeVertexNormals();
  return g;
}

/** Procedural ≥ 118k-tri eroded cliff monolith (100% original math, commercial-safe). */
function makeCliffGeometry(): THREE.BufferGeometry {
  // 220 × 270 quads × 2 = 118,800 triangles
  const g = new THREE.CylinderGeometry(9.0, 14.5, 22.0, 220, 270, false);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const h = (y + 11.0) / 22.0;
    const ang = Math.atan2(z, x);
    const strata = Math.sin(h * 34.0 + Math.sin(ang * 3.0) * 1.6) * 0.72 + Math.cos(h * 71.0 - ang * 2.0) * 0.28;
    const crack = Math.pow(Math.abs(Math.sin(ang * 5.0 + h * 1.2)), 4.0) * -1.4;
    const overhang = Math.sin(h * Math.PI * 0.92) * 1.6;
    const macro = 1.0 + Math.cos(ang * 2.0 + 0.7) * 0.22;
    const rad = Math.hypot(x, z);
    if (rad > 0.01) {
      const target = (rad * macro + strata + crack + overhang);
      const s = target / rad;
      x *= s;
      z *= s;
    }
    if (h > 0.96) y += Math.sin(x * 0.3) * 0.4 + Math.cos(z * 0.25) * 0.4;
    p.setXYZ(i, x, y + 10.5, z);
  }
  g.computeVertexNormals();
  return g;
}

/** Procedural ≥ 131k-tri sculpted twisted monolith statue (NOT Stanford Lucy — 100% procedural code). */
function makeStatueGeometry(): THREE.BufferGeometry {
  // TorusKnot(2, 3): 512 × 128 × 2 = 131,072 triangles with carved relief grooves
  const g = new THREE.TorusKnotGeometry(2.6, 0.72, 512, 128, 2, 3);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const flute = Math.sin(Math.atan2(y, x) * 18.0 + z * 4.0) * 0.045 + Math.cos(x * 6.0 - y * 6.0) * 0.025;
    const len = Math.max(1e-4, Math.hypot(x, y, z));
    p.setXYZ(i, x + (x / len) * flute, y + 4.4 + (y / len) * flute, z + (z / len) * flute);
  }
  g.computeVertexNormals();
  return g;
}

interface PlacedBatch {
  name: string;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardNodeMaterial;
  matrices: Float32Array;
  count: number;
}

function scatterOutsideWater(
  count: number,
  seed: number,
  rMin: number,
  rMax: number,
  scaleRange: [number, number],
  yBias: number,
  centerX = -32,
  centerZ = 22,
): Float32Array {
  const rand = mulberry32(seed);
  const out = new Float32Array(count * 16);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  let placed = 0;
  let attempts = 0;
  while (placed < count && attempts < count * 20) {
    attempts++;
    const a = rand() * Math.PI * 2;
    const r = rMin + Math.sqrt(rand()) * (rMax - rMin);
    const x = centerX + Math.cos(a) * r;
    const z = centerZ + Math.sin(a) * r;
    // Keep out of lake centre & plaza pad.
    if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r * 0.65) continue;
    if (Math.abs(x) < 16 && Math.abs(z) < 16) continue;
    const y = heightAt(x, z) + yBias;
    const sc = scaleRange[0] + rand() * (scaleRange[1] - scaleRange[0]);
    pos.set(x, y, z);
    e.set((rand() - 0.5) * 0.14, rand() * Math.PI * 2, (rand() - 0.5) * 0.14);
    q.setFromEuler(e);
    scl.set(sc * (0.88 + rand() * 0.24), sc * (0.82 + rand() * 0.34), sc * (0.88 + rand() * 0.24));
    m.compose(pos, q, scl);
    m.toArray(out, placed * 16);
    placed++;
  }
  return out.slice(0, placed * 16);
}

function buildSceneBatches(kind: DenseSceneKind): PlacedBatch[] {
  const rockMat = new THREE.MeshStandardNodeMaterial({ color: 0x7c7a74, roughness: 0.88, metalness: 0.02 });
  rockMat.name = 'dense-rock';
  const barkMat = new THREE.MeshStandardNodeMaterial({ color: 0x5c4636, roughness: 0.92, metalness: 0.0 });
  barkMat.name = 'dense-bark';
  const cliffMat = new THREE.MeshStandardNodeMaterial({ color: 0x6f6960, roughness: 0.90, metalness: 0.02 });
  cliffMat.name = 'dense-cliff';
  const statueMat = new THREE.MeshStandardNodeMaterial({ color: 0xd8d3c8, roughness: 0.34, metalness: 0.08 });
  statueMat.name = 'dense-statue';

  if (kind === 'rocks') {
    const gHigh = makeRockGeometry(31, 1.3); // 20,480 tris × 320 = 6.55M tris
    const matrices = scatterOutsideWater(320, 4201, 6, 92, [1.4, 3.8], 0.35, -38, 12);
    return [{ name: 'dense-rocks', geometry: gHigh, material: rockMat, matrices, count: matrices.length / 16 }];
  }
  if (kind === 'forest') {
    const trunkGeo = makeTrunkGeometry(); // 8,160 tris × 380 = 3.10M tris
    const rockGeo = makeRockGeometry(31, 2.7); // 20,480 tris × 160 = 3.28M tris
    const trunkM = scatterOutsideWater(380, 5101, 6, 95, [0.9, 1.55], -0.25, -42, 18);
    const rockM = scatterOutsideWater(160, 5102, 5, 90, [1.0, 2.8], 0.25, -42, 18);
    return [
      { name: 'dense-forest-trunks', geometry: trunkGeo, material: barkMat, matrices: trunkM, count: trunkM.length / 16 },
      { name: 'dense-forest-rocks', geometry: rockGeo, material: rockMat, matrices: rockM, count: rockM.length / 16 },
    ];
  }
  if (kind === 'cliffs') {
    const cliffGeo = makeCliffGeometry(); // 119,240 tris × 18 = 2.15M tris
    const statueGeo = makeStatueGeometry(); // 131,072 tris × 12 = 1.57M tris
    const rockGeo = makeRockGeometry(31, 3.9); // 20,480 tris × 220 = 4.51M tris
    const cliffM = scatterOutsideWater(18, 6101, 24, 96, [0.95, 1.45], -1.5, -45, 20);
    const statueM = scatterOutsideWater(12, 6102, 12, 56, [0.95, 1.25], 0.2, -38, 16);
    const rockM = scatterOutsideWater(220, 6103, 5, 98, [1.1, 3.4], 0.2, -42, 18);
    return [
      { name: 'dense-cliff-monoliths', geometry: cliffGeo, material: cliffMat, matrices: cliffM, count: cliffM.length / 16 },
      { name: 'dense-statues', geometry: statueGeo, material: statueMat, matrices: statueM, count: statueM.length / 16 },
      { name: 'dense-cliff-boulders', geometry: rockGeo, material: rockMat, matrices: rockM, count: rockM.length / 16 },
    ];
  }
  return [];
}

export interface DenseViewPose {
  pos: [number, number, number];
  tgt: [number, number, number];
}

export function poseForDenseView(view: DenseView, u = 0): DenseViewPose {
  if (view === 'overhead') return { pos: [-40, 118, -28], tgt: [-42, 2, 18] };
  if (view === 'flight') {
    const a = u * Math.PI * 2;
    const h = 10 + (0.5 + 0.5 * Math.sin(u * Math.PI * 2)) * 88;
    const r = 46 + Math.cos(a) * 18;
    return { pos: [-42 + Math.cos(a) * r, h, 18 + Math.sin(a) * r], tgt: [-42, 3.5, 18] };
  }
  // ground: low inside the boulder/monolith/statue field looking straight across heavy occlusion
  return { pos: [-6, 6.2, -16], tgt: [-42, 5.2, 18] };
}

export interface DenseSceneryHandle {
  readonly config: DenseSceneryConfig;
  readonly group: THREE.Group;
  readonly clusterBuildMs: number;
  readonly fullDetailTris: number;
  readonly meshCount: number;
  readonly chunkLoaded: boolean;
  update(renderer: THREE.WebGPURenderer, camera: THREE.PerspectiveCamera, gpu: GpuTimer, cpuMs: number, draws: number, tris: number): void;
  setView(view: DenseView, camera: THREE.PerspectiveCamera, target: THREE.Vector3): void;
  poseFlight(u: number, camera: THREE.PerspectiveCamera, target: THREE.Vector3): void;
  snapshot(): Record<string, unknown>;
  dispose(): void;
}

export async function mountDenseScenery(
  config: DenseSceneryConfig,
  scene: THREE.Scene,
  renderer: THREE.WebGPURenderer,
  occlusion: OcclusionCuller,
  gpu: GpuTimer,
): Promise<DenseSceneryHandle | null> {
  if (config.scene === 'none') return null;

  const group = new THREE.Group();
  group.name = `dense-scenery-${config.scene}-${config.mode}`;
  const batches = buildSceneBatches(config.scene);
  let fullDetailTris = 0;
  for (const b of batches) fullDetailTris += triCount(b.geometry) * b.count;

  let clusterBuildMs = 0;
  let chunkLoaded = false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let vg: any = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let lastVgStats: any = null;
  let statsTimer = 0;
  const instMeshes: THREE.InstancedMesh[] = [];
  const matTmp = new THREE.Matrix4();

  if (config.mode === 'tvg') {
    const t0 = performance.now();
    // Lazy-imported strictly on WebGPU high/ultra when ?denseMode=tvg is requested.
    const mod = await import('three-virtual-geometry');
    chunkLoaded = true;
    // Keep cameraIndex (maxTriangles × 12 B) under WebGPU's default 128 MiB maxStorageBufferBindingSize
    // so Fresnel's WebGPURenderer does not need custom requiredLimits just for this trial.
    vg = new mod.VirtualGeometry({ maxTriangles: 9_000_000, maxShadowTriangles: 4_000_000 });
    vg.errorThreshold.value = config.tvgError;
    vg.occlusion.auto = false;
    vg.occlusion.enabled = config.tvgOcc;
    for (const b of batches) {
      const src = mod.fromBufferGeometry(b.geometry, { normals: 'keep', uvs: false });
      const data = await mod.buildVirtualMesh(src);
      const vm = vg.createMesh(data, b.material, { matrices: b.matrices });
      vm.name = `${b.name}-tvg`;
      vm.castShadow = true;
      vm.receiveShadow = true;
      // Host-side guard for three-virtual-geometry@0.1.3 + Three.js r186 WebGPURenderer:
      // during shadow passes, onBeforeShadow swaps geometry to shadowGeometry/shadowBlendGeometry
      // and onBeforeRender(OrthographicCamera) clears drawingShadow without restoring cameraGeometry,
      // leaving the main PerspectiveCamera pass drawing shadow-frustum clusters (missing cliffs/statues
      // and torn trunks). Force camera geometry on PerspectiveCamera non-shadow passes; leave shadows intact.
      const origVmBR = vm.onBeforeRender;
      vm.onBeforeRender = function (r: THREE.WebGPURenderer, sc: THREE.Scene, cam: THREE.Camera, ...rest: unknown[]) {
        if ((cam as THREE.PerspectiveCamera)?.isPerspectiveCamera && !(sc?.overrideMaterial as { isShadowPassMaterial?: boolean } | null)?.isShadowPassMaterial) {
          this.drawingShadow = false;
          this.geometry = this.cameraGeometry;
        }
        return origVmBR.call(this, r, sc, cam, ...rest);
      };
      if (vm.blendPart) {
        const bp = vm.blendPart;
        const origBpBR = bp.onBeforeRender;
        bp.onBeforeRender = function (r: THREE.WebGPURenderer, sc: THREE.Scene, cam: THREE.Camera, ...rest: unknown[]) {
          if ((cam as THREE.PerspectiveCamera)?.isPerspectiveCamera && !(sc?.overrideMaterial as { isShadowPassMaterial?: boolean } | null)?.isShadowPassMaterial) {
            this.geometry = vm.cameraBlendGeometry;
          }
          return origBpBR.call(this, r, sc, cam, ...rest);
        };
      }
      group.add(vm);
    }
    clusterBuildMs = performance.now() - t0;
  } else {
    for (const b of batches) {
      const im = new THREE.InstancedMesh(b.geometry, b.material, b.count);
      im.name = b.name;
      im.castShadow = true;
      im.receiveShadow = true;
      for (let i = 0; i < b.count; i++) {
        matTmp.fromArray(b.matrices, i * 16);
        im.setMatrixAt(i, matTmp);
      }
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingBox();
      im.computeBoundingSphere();
      group.add(im);
      instMeshes.push(im);
      if (config.mode === 'occlusion') occlusion.register(im, { pad: 0.6 });
    }
  }
  scene.add(group);

  // Shareable readout panel with one-click Copy button (only rendered when ?denseScene= is active).
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:30;background:rgba(9,13,20,0.82);border:1px solid rgba(148,163,184,0.3);border-radius:10px;padding:8px 10px;color:#e2e8f0;font:11px/1.45 ui-monospace,monospace;max-width:410px;backdrop-filter:blur(6px)';
  const textEl = document.createElement('pre');
  textEl.style.cssText = 'margin:0;white-space:pre-wrap';
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:6px;margin-top:6px;align-items:center';
  const copyBtn = document.createElement('button');
  copyBtn.textContent = 'Copy readout';
  copyBtn.style.cssText = 'background:#1e293b;color:#f8fafc;border:1px solid #475569;border-radius:6px;padding:3px 8px;font:11px system-ui,sans-serif;cursor:pointer';
  row.appendChild(copyBtn);
  for (const m of ['regular', 'occlusion', 'tvg'] as DenseMode[]) {
    const a = document.createElement('a');
    const q = new URLSearchParams(location.search);
    q.set('denseMode', m);
    a.href = `?${q.toString()}`;
    a.textContent = m;
    a.style.cssText = `padding:2px 6px;border-radius:5px;text-decoration:none;font:11px system-ui,sans-serif;${m === config.mode ? 'background:#0ea5e9;color:#082f49;font-weight:700' : 'background:#1e293b;color:#cbd5e1'}`;
    row.appendChild(a);
  }
  panel.append(textEl, row);
  document.body.appendChild(panel);

  let latestSnapshot: Record<string, unknown> = {};
  copyBtn.onclick = () => {
    void navigator.clipboard?.writeText(JSON.stringify(latestSnapshot, null, 2));
    copyBtn.textContent = 'Copied!';
    setTimeout(() => { copyBtn.textContent = 'Copy readout'; }, 1200);
  };

  let curView: DenseView = config.view;
  let readingStats = false;
  const setView = (v: DenseView, camera: THREE.PerspectiveCamera, target: THREE.Vector3) => {
    curView = v;
    const p = poseForDenseView(v, 0);
    camera.position.set(...p.pos);
    target.set(...p.tgt);
    camera.lookAt(target);
    camera.updateMatrixWorld();
  };
  const poseFlight = (u: number, camera: THREE.PerspectiveCamera, target: THREE.Vector3) => {
    curView = 'flight';
    const p = poseForDenseView('flight', u);
    camera.position.set(...p.pos);
    target.set(...p.tgt);
    camera.lookAt(target);
    camera.updateMatrixWorld();
  };

  return {
    config,
    group,
    clusterBuildMs,
    fullDetailTris,
    meshCount: batches.reduce((s, b) => s + b.count, 0),
    chunkLoaded,
    setView,
    poseFlight,
    update(r, _cam, g, cpuMs, draws, tris) {
      statsTimer++;
      if (vg && !readingStats && statsTimer % 20 === 0) {
        readingStats = true;
        vg.readStats(r).then((st: unknown) => { lastVgStats = st; readingStats = false; }, () => { readingStats = false; });
      }
      const gpuBySection: Record<string, number> = {};
      for (const [k, v] of g.ms.entries()) gpuBySection[k] = +v.toFixed(3);
      const heapMB = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize
        ? +((performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize / 1048576).toFixed(1)
        : null;
      latestSnapshot = {
        scene: config.scene,
        mode: config.mode,
        view: curView,
        tvgError: config.tvgError,
        tvgOcc: config.tvgOcc,
        size: `${r.domElement.width}x${r.domElement.height}`,
        gpuTotalMs: +g.total.toFixed(3),
        gpuBySection,
        cpuMs: +cpuMs.toFixed(2),
        draws,
        tris,
        fullDetailTris,
        clusterBuildMs: +clusterBuildMs.toFixed(1),
        chunkLoaded,
        heapMB,
        occlusion: config.mode === 'occlusion' ? occlusion.stats : null,
        vg: lastVgStats,
      };
      if (statsTimer % 10 === 0) {
        const vgLine = lastVgStats
          ? `vg drawn=${(lastVgStats.drawnTriangles / 1e6).toFixed(2)}M shadow=${(lastVgStats.shadowTriangles / 1e6).toFixed(2)}M occ=${lastVgStats.occludedInstances} ovf=${lastVgStats.overflow} scale=${lastVgStats.thresholdScale.toFixed(2)}`
          : config.mode === 'occlusion'
            ? `fresnel-occ drawn=${occlusion.stats.drawn} hid=${occlusion.stats.occlusionCulled} frus=${occlusion.stats.frustumCulled}`
            : 'mode=regular (all instances)';
        textEl.textContent =
          `dense=${config.scene} mode=${config.mode} err=${config.tvgError} occ=${config.tvgOcc}\n` +
          `gpu=${g.total.toFixed(2)} ms (${g.breakdown()}) · cpu=${cpuMs.toFixed(1)} ms\n` +
          `draws=${draws} · tris=${(tris / 1e6).toFixed(2)}M / ${(fullDetailTris / 1e6).toFixed(2)}M · build=${clusterBuildMs.toFixed(0)} ms\n` +
          vgLine;
      }
    },
    snapshot: () => latestSnapshot,
    dispose() {
      panel.remove();
      group.removeFromParent();
      if (vg) vg.dispose();
      for (const im of instMeshes) im.dispose();
      for (const b of batches) { b.geometry.dispose(); b.material.dispose(); }
    },
  };
}
