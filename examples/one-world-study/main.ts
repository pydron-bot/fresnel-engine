/**
 * Job 366 · Standalone One-World Streaming Study (measure only, nothing for a release).
 *
 * Drives at 130 km/h (36.11 m/s) along real Curbside roads:
 *   The City (real `city.json`, 4×4 cells of 256 m) →
 *   1,536 m coastal highway (6 cells with real streetlamps, bollards, trees) →
 *   Port Sterling (real `sterling.json` cells at the end).
 *
 * Instruments:
 *   - Frame times (median, p95, p99, max, stalls > 25 / 50 / 100 ms)
 *   - Per-cell build time, step count, dispose time, geometry/texture/heap deltas
 *   - WebGPU render pipeline compiles (before drive vs during drive)
 *   - Pop-in distance (distance ahead when each cell first appears vs fogFar)
 *   - Active memory trajectory over time
 */
import * as THREE from 'three/webgpu';
import { MapCityBuilder } from '../../src/kits/urban/index';
import {
  CELL_SIZE,
  ROUTE_END_X,
  ROUTE_START_X,
  ROUTE_Z,
  cellCoords,
  cellKey,
  loadOneWorldCells,
  type WorldCell,
} from './cells';

// --- WebGPU pipeline compile interceptor (must run before renderer.init()) ---
const pipeStats = {
  phase: 'boot' as 'boot' | 'drive',
  bootCount: 0,
  bootMs: 0,
  driveCount: 0,
  driveMs: 0,
  driveEvents: [] as { tSec: number; x: number; ms: number; async: boolean }[],
};
let driveStartMs = 0;
let curX = ROUTE_START_X;

function installPipelineHook(): void {
  const devProto = (globalThis as { GPUDevice?: { prototype: Record<string, unknown> } }).GPUDevice?.prototype;
  if (!devProto) return;
  for (const fn of ['createRenderPipeline', 'createRenderPipelineAsync'] as const) {
    const orig = devProto[fn] as ((...a: unknown[]) => unknown) | undefined;
    if (typeof orig !== 'function') continue;
    devProto[fn] = function patched(this: unknown, ...args: unknown[]) {
      const t0 = performance.now();
      const res = orig.apply(this, args);
      if (fn === 'createRenderPipelineAsync' && res && typeof (res as Promise<unknown>).then === 'function') {
        return (res as Promise<unknown>).then((v) => {
          const dt = performance.now() - t0;
          if (pipeStats.phase === 'boot') { pipeStats.bootCount++; pipeStats.bootMs += dt; }
          else {
            pipeStats.driveCount++; pipeStats.driveMs += dt;
            pipeStats.driveEvents.push({ tSec: +((performance.now() - driveStartMs) / 1000).toFixed(2), x: +curX.toFixed(1), ms: +dt.toFixed(2), async: true });
          }
          return v;
        });
      }
      const dt = performance.now() - t0;
      if (pipeStats.phase === 'boot') { pipeStats.bootCount++; pipeStats.bootMs += dt; }
      else {
        pipeStats.driveCount++; pipeStats.driveMs += dt;
        pipeStats.driveEvents.push({ tSec: +((performance.now() - driveStartMs) / 1000).toFixed(2), x: +curX.toFixed(1), ms: +dt.toFixed(2), async: false });
      }
      return res;
    };
  }
}
installPipelineHook();

const params = new URLSearchParams(location.search);
const backend = params.get('backend') === 'webgl' ? 'webgl' : 'webgpu';
const mode = (params.get('mode') ?? 'stream') as 'stream' | 'sync' | 'all';
const radius = Math.max(1, Math.min(4, Number(params.get('radius') ?? 1)));
const budgetMs = Number(params.get('budget') ?? 4);
const speedKmh = Number(params.get('speed') ?? 130);
const speedMs = speedKmh / 3.6;
const fogFar = Number(params.get('fog') ?? 340);
const tier = params.get('tier') === 'phone' ? 'phone' : 'high';
const allowDispose = params.get('dispose') !== '0';

const hud = document.getElementById('hud')!;
const miniCanvas = document.getElementById('minimap') as HTMLCanvasElement;
const mctx = miniCanvas.getContext('2d')!;

const renderer = new THREE.WebGPURenderer({
  antialias: tier !== 'phone',
  forceWebGL: backend === 'webgl',
});
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, tier === 'phone' ? 1 : 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.shadowMap.enabled = false;
await renderer.init();
document.body.prepend(renderer.domElement);

const adapter = (renderer.backend as { device?: { adapterInfo?: { vendor?: string; architecture?: string; isFallbackAdapter?: boolean } } })?.device?.adapterInfo;
const gpuInfo = {
  backend,
  vendor: adapter?.vendor ?? (backend === 'webgl' ? 'webgl2' : 'unknown'),
  arch: adapter?.architecture ?? 'unknown',
  fallback: !!adapter?.isFallbackAdapter,
};

const scene = new THREE.Scene();
scene.background = new THREE.Color('#7ca8cd');
scene.fog = new THREE.Fog('#b5cce0', Math.max(40, fogFar * 0.28), fogFar);

scene.add(new THREE.HemisphereLight(0xd9ecff, 0x5c5346, 1.35));
const sun = new THREE.DirectionalLight(0xfff1dc, 2.2);
sun.position.set(160, 260, 140);
scene.add(sun);

// Shared sea & distant coastal base plane (so per-cell builders don't duplicate ocean/ground)
const sea = new THREE.Mesh(
  new THREE.PlaneGeometry(8000, 4000),
  new THREE.MeshStandardMaterial({ color: 0x164459, roughness: 0.35, metalness: 0.1 }),
);
sea.rotation.x = -Math.PI / 2;
sea.position.set(1000, -0.5, 0);
scene.add(sea);

// Simple car visual marker so the camera reads like a chase drive at 130 km/h
const car = new THREE.Group();
const body = new THREE.Mesh(
  new THREE.BoxGeometry(4.4, 1.25, 1.9),
  new THREE.MeshStandardMaterial({ color: 0xe63946, roughness: 0.35, metalness: 0.3 }),
);
body.position.y = 0.72;
const cab = new THREE.Mesh(
  new THREE.BoxGeometry(2.2, 0.75, 1.65),
  new THREE.MeshStandardMaterial({ color: 0x1d2d44, roughness: 0.2, metalness: 0.6 }),
);
cab.position.set(-0.2, 1.55, 0);
car.add(body, cab);
car.position.set(ROUTE_START_X, 0.05, ROUTE_Z);
scene.add(car);

const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.5, 900);
window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const { cells, totals } = await loadOneWorldCells('/assets/curbside/maps/');

interface LoadedCell {
  cell: WorldCell;
  builder: MapCityBuilder;
  loadedAtX: number;
  buildMs: number;
  steps: number;
}
interface BuildingCell {
  cell: WorldCell;
  gen: Generator<string, MapCityBuilder, void>;
  startX: number;
  startAtMs: number;
  buildMs: number;
  steps: number;
  maxStepMs: number;
}

const loaded = new Map<string, LoadedCell>();
let building: BuildingCell | null = null;
const buildQueue: WorldCell[] = [];
const queuedKeys = new Set<string>();

const cellOpts = {
  skipGround: true,
  skipSearchlights: true,
  skipCivicBeacons: true,
  skipFlatMountains: true,
  skipWaterfront: false,
  styledLotDressing: true,
  breaches: false,
};

interface LoadEvent {
  id: string;
  zone: string;
  lots: number;
  props: number;
  edges: number;
  startX: number;
  readyX: number;
  distAheadM: number;
  poppedIn: boolean;
  buildMs: number;
  maxStepMs: number;
  steps: number;
  geomAfter: number;
  texAfter: number;
}
interface UnloadEvent {
  id: string;
  x: number;
  disposeMs: number;
  geomDelta: number;
  texDelta: number;
}
interface Sample {
  tSec: number;
  x: number;
  zone: string;
  frameMs: number;
  renderMs: number;
  streamMs: number;
  loaded: number;
  geoms: number;
  tex: number;
  calls: number;
  tris: number;
  heapMB: number;
}

const loadEvents: LoadEvent[] = [];
const unloadEvents: UnloadEvent[] = [];
const frames: number[] = [];
const streamTimes: number[] = [];
const samples: Sample[] = [];
let evictedCount = 0;

let lastFrameCalls = 0;
function memInfo() {
  const m = renderer.info.memory;
  const r = renderer.info.render;
  const pm = (performance as { memory?: { usedJSHeapSize: number } }).memory;
  return {
    geoms: m.geometries,
    tex: m.textures,
    calls: lastFrameCalls,
    tris: r.triangles,
    heapMB: pm ? +(pm.usedJSHeapSize / (1024 * 1024)).toFixed(1) : -1,
  };
}

function zoneAt(x: number): string {
  if (x < 512) return 'The City';
  if (x < 2048) return 'Coastal Highway';
  return 'Port Sterling';
}

function distAheadToCell(x: number, c: WorldCell): number {
  const nearestX = Math.max(c.minX, Math.min(c.maxX, x));
  const nearestZ = Math.max(c.minZ, Math.min(c.maxZ, ROUTE_Z));
  return Math.hypot(nearestX - x, nearestZ - ROUTE_Z);
}

function finishCell(cell: WorldCell, builder: MapCityBuilder, startX: number, buildMs: number, maxStepMs: number, steps: number): void {
  const m = memInfo();
  const distAheadM = +distAheadToCell(curX, cell).toFixed(1);
  // Any cell appearing closer than fogFar (behind excluded) is counted as visible pop-in
  const aheadOfCar = cell.maxX >= curX - 10;
  const poppedIn = aheadOfCar && distAheadM < fogFar;
  loaded.set(cell.id, { cell, builder, loadedAtX: curX, buildMs, steps });
  loadEvents.push({
    id: cell.id,
    zone: cell.zone,
    lots: cell.stats.lots,
    props: cell.stats.props,
    edges: cell.stats.edges,
    startX: +startX.toFixed(1),
    readyX: +curX.toFixed(1),
    distAheadM,
    poppedIn,
    buildMs: +buildMs.toFixed(2),
    maxStepMs: +maxStepMs.toFixed(2),
    steps,
    geomAfter: m.geoms,
    texAfter: m.tex,
  });
}

function buildCellSync(cell: WorldCell): void {
  const t0 = performance.now();
  const builder = new MapCityBuilder(scene, cell.map, undefined, cellOpts);
  const dt = performance.now() - t0;
  finishCell(cell, builder, curX, dt, dt, 1);
}

function wantCell(c: WorldCell, x: number, z: number): boolean {
  if (mode === 'all') return true;
  const [pcx, pcz] = cellCoords(x, z);
  return Math.abs(c.cx - pcx) <= radius && Math.abs(c.cz - pcz) <= radius;
}

function enqueueNeeded(x: number, z: number): void {
  const needed: WorldCell[] = [];
  for (const c of cells.values()) {
    if (!wantCell(c, x, z)) continue;
    if (loaded.has(c.id) || queuedKeys.has(c.id) || building?.cell.id === c.id) continue;
    needed.push(c);
  }
  // Load nearest cells ahead of the car first
  needed.sort((a, b) => distAheadToCell(x, a) - distAheadToCell(x, b));
  for (const c of needed) {
    buildQueue.push(c);
    queuedKeys.add(c.id);
  }
}

function evictFar(x: number, z: number): number {
  if (!allowDispose || mode === 'all') return 0;
  let totalMs = 0;
  for (const [id, entry] of [...loaded.entries()]) {
    if (wantCell(entry.cell, x, z)) continue;
    const before = memInfo();
    const t0 = performance.now();
    entry.builder.dispose();
    const dt = performance.now() - t0;
    const after = memInfo();
    loaded.delete(id);
    evictedCount++;
    totalMs += dt;
    unloadEvents.push({
      id,
      x: +x.toFixed(1),
      disposeMs: +dt.toFixed(2),
      geomDelta: after.geoms - before.geoms,
      texDelta: after.tex - before.tex,
    });
  }
  // Also drop queued cells we already drove past
  for (let i = buildQueue.length - 1; i >= 0; i--) {
    if (!wantCell(buildQueue[i], x, z)) {
      queuedKeys.delete(buildQueue[i].id);
      buildQueue.splice(i, 1);
    }
  }
  return totalMs;
}

function drawMinimap(): void {
  mctx.clearRect(0, 0, miniCanvas.width, miniCanvas.height);
  mctx.fillStyle = '#091520';
  mctx.fillRect(0, 0, miniCanvas.width, miniCanvas.height);
  const toX = (wx: number) => 8 + ((wx + 512) / 3200) * (miniCanvas.width - 16);
  const toY = (wz: number) => 8 + ((wz + 512) / 1024) * (miniCanvas.height - 16);
  for (const c of cells.values()) {
    const x0 = toX(c.minX), y0 = toY(c.minZ);
    const w = Math.max(4, toX(c.maxX) - x0 - 1), h = Math.max(4, toY(c.maxZ) - y0 - 1);
    if (loaded.has(c.id)) mctx.fillStyle = c.zone === 'sterling' ? '#f4a261' : c.zone === 'highway' ? '#2a9d8f' : '#4cc9f0';
    else if (building?.cell.id === c.id) mctx.fillStyle = '#ffd166';
    else mctx.fillStyle = 'rgba(130, 165, 195, 0.22)';
    mctx.fillRect(x0, y0, w, h);
  }
  // Car marker
  mctx.fillStyle = '#ff4d6d';
  mctx.beginPath();
  mctx.arc(toX(curX), toY(ROUTE_Z), 3.5, 0, Math.PI * 2);
  mctx.fill();
}

// --- Boot initial window before starting the 130 km/h drive ---
enqueueNeeded(ROUTE_START_X, ROUTE_Z);
while (buildQueue.length > 0) {
  const next = buildQueue.shift()!;
  queuedKeys.delete(next.id);
  buildCellSync(next);
}
car.position.set(ROUTE_START_X, 0.05, ROUTE_Z);
camera.position.set(ROUTE_START_X - 14, 7.2, ROUTE_Z + 1.8);
camera.lookAt(ROUTE_START_X + 32, 2.2, ROUTE_Z);
renderer.render(scene, camera);

// Flip pipeline hook to drive phase after initial warm render
pipeStats.phase = 'drive';
driveStartMs = performance.now();

let lastFrameTs = driveStartMs;
let lastSampleSec = -1;
let done = false;
let poppedOnScreen = 0;

function updateStreamBudget(): number {
  const t0 = performance.now();
  enqueueNeeded(curX, ROUTE_Z);
  let extraMs = evictFar(curX, ROUTE_Z);
  if (mode === 'sync') {
    while (buildQueue.length > 0) {
      const c = buildQueue.shift()!;
      queuedKeys.delete(c.id);
      buildCellSync(c);
    }
  } else if (mode === 'stream') {
    while (performance.now() - t0 < budgetMs) {
      if (!building) {
        const next = buildQueue.shift();
        if (!next) break;
        queuedKeys.delete(next.id);
        building = {
          cell: next,
          gen: MapCityBuilder.build(scene, next.map, undefined, cellOpts),
          startX: curX,
          startAtMs: performance.now(),
          buildMs: 0,
          steps: 0,
          maxStepMs: 0,
        };
      }
      const st0 = performance.now();
      const stepRes = building.gen.next();
      const sdt = performance.now() - st0;
      building.buildMs += sdt;
      building.steps++;
      if (sdt > building.maxStepMs) building.maxStepMs = sdt;
      if (stepRes.done) {
        finishCell(building.cell, stepRes.value, building.startX, building.buildMs, building.maxStepMs, building.steps);
        building = null;
      }
    }
  }
  return (performance.now() - t0) + Math.max(0, extraMs * 0);
}

function summarize() {
  // Exclude frame 0 (initial GPU upload immediately post-boot) from steady-state drive stats
  const driveFrames = frames.length > 1 ? frames.slice(1) : frames;
  const s = [...driveFrames].sort((a, b) => a - b);
  const pct = (p: number) => s.length ? +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2) : 0;
  poppedOnScreen = loadEvents.filter((e) => e.poppedIn && e.startX > ROUTE_START_X + 1).length;
  const maxGeom = samples.reduce((a, b) => Math.max(a, b.geoms), 0);
  const maxTex = samples.reduce((a, b) => Math.max(a, b.tex), 0);
  const maxHeap = samples.reduce((a, b) => Math.max(a, b.heapMB), 0);
  const maxLoaded = samples.reduce((a, b) => Math.max(a, b.loaded), 0);
  const inDriveLoads = loadEvents.filter((e) => e.startX > ROUTE_START_X + 1);
  const maxBuild = inDriveLoads.reduce((a, b) => Math.max(a, b.buildMs), 0);
  const maxStep = inDriveLoads.reduce((a, b) => Math.max(a, b.maxStepMs), 0);
  const maxDispose = unloadEvents.reduce((a, b) => Math.max(a, b.disposeMs), 0);
  const maxStream = streamTimes.reduce((a, b) => Math.max(a, b), 0);
  const hwSamples = samples.filter((sp) => sp.zone === 'Coastal Highway');
  const hwMinTex = hwSamples.length ? Math.min(...hwSamples.map((sp) => sp.tex)) : -1;
  const hwMinGeom = hwSamples.length ? Math.min(...hwSamples.map((sp) => sp.geoms)) : -1;
  return {
    config: { backend, mode, radius, budgetMs, speedKmh, fogFar, tier, allowDispose },
    gpuInfo,
    totals,
    frames: s.length,
    firstFrameMs: frames.length ? +frames[0].toFixed(2) : 0,
    durationSec: +((lastFrameTs - driveStartMs) / 1000).toFixed(2),
    p50Ms: pct(0.5),
    p95Ms: pct(0.95),
    p99Ms: pct(0.99),
    maxFrameMs: s.length ? +s[s.length - 1].toFixed(2) : 0,
    stalls25: driveFrames.filter((f) => f > 25).length,
    stalls50: driveFrames.filter((f) => f > 50).length,
    stalls100: driveFrames.filter((f) => f > 100).length,
    maxStreamMs: +maxStream.toFixed(2),
    maxBuildMs: +maxBuild.toFixed(2),
    maxStepMs: +maxStep.toFixed(2),
    maxDisposeMs: +maxDispose.toFixed(2),
    maxLoadedCells: maxLoaded,
    evictedCount,
    loadEventsCount: loadEvents.length,
    inDriveLoadsCount: inDriveLoads.length,
    poppedInDuringDrive: poppedOnScreen,
    maxGeom,
    maxTex,
    hwMinGeom,
    hwMinTex,
    maxHeapMB: maxHeap,
    finalMem: memInfo(),
    pipeStats,
    loadEvents,
    unloadEvents,
    samples,
  };
}

function tick(now: number): void {
  const frameMs = Math.min(250, Math.max(0.1, now - lastFrameTs));
  const rawDt = now - lastFrameTs;
  lastFrameTs = now;
  const elapsedSec = (now - driveStartMs) / 1000;

  if (!done) {
    // Advance strictly at requested km/h (use clamped dt so tab doesn't teleport)
    curX = Math.min(ROUTE_END_X, curX + speedMs * (frameMs / 1000));
    car.position.set(curX, 0.05, ROUTE_Z);
    camera.position.set(curX - 15, 7.6, ROUTE_Z + 2.1);
    camera.lookAt(curX + 42, 2.0, ROUTE_Z);

    const streamMs = updateStreamBudget();
    const callsBefore = renderer.info.render.calls;
    const r0 = performance.now();
    renderer.render(scene, camera);
    const renderMs = performance.now() - r0;
    lastFrameCalls = Math.max(0, renderer.info.render.calls - callsBefore);

    frames.push(rawDt);
    streamTimes.push(streamMs);

    const secBucket = Math.floor(elapsedSec);
    if (secBucket !== lastSampleSec) {
      lastSampleSec = secBucket;
      const m = memInfo();
      samples.push({
        tSec: secBucket,
        x: +curX.toFixed(1),
        zone: zoneAt(curX),
        frameMs: +rawDt.toFixed(2),
        renderMs: +renderMs.toFixed(2),
        streamMs: +streamMs.toFixed(2),
        loaded: loaded.size,
        geoms: m.geoms,
        tex: m.tex,
        calls: m.calls,
        tris: m.tris,
        heapMB: m.heapMB,
      });
    }

    const m = memInfo();
    hud.innerHTML =
      `<b>Job 366 · One World Study</b> (${backend} · ${mode} · r=${radius})<br>` +
      `Zone: <span class="zone">${zoneAt(curX)}</span> · x=${curX.toFixed(0)} / ${ROUTE_END_X} m<br>` +
      `Speed: <b>${speedKmh} km/h</b> (${speedMs.toFixed(1)} m/s) · t=${elapsedSec.toFixed(1)} s<br>` +
      `Cells: <b>${loaded.size}</b> live · ${evictedCount} evicted · ${building ? 'building ' + building.cell.id : 'idle'}<br>` +
      `Frame: ${rawDt.toFixed(1)} ms · stream: ${streamMs.toFixed(2)} ms · draws: ${m.calls} · tris: ${m.tris.toLocaleString()}<br>` +
      `Mem: ${m.geoms} geom · ${m.tex} tex · ${m.heapMB >= 0 ? m.heapMB + ' MB' : 'n/a'}<br>` +
      `Pipelines: ${pipeStats.bootCount} boot / <b>${pipeStats.driveCount}</b> drive (${pipeStats.driveMs.toFixed(1)} ms)`;
    drawMinimap();

    if (curX >= ROUTE_END_X) {
      done = true;
      (window as unknown as Record<string, unknown>).__oneWorldDone = summarize();
    }
  } else {
    renderer.render(scene, camera);
  }
  (window as unknown as Record<string, unknown>).__oneWorld = { done, curX, elapsedSec, loaded: loaded.size, evictedCount, pipeStats, summarize };
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
