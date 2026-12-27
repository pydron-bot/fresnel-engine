/**
 * Feature showcase: Liquids (`examples/features/liquids/main.ts`).
 *
 * URL params:
 *   `?mat=water|honey|slime|snow|sand`, `?tier=phone|low|medium|high|ultra`,
 *   `?backend=webgpu|webgl`, `?tilt=-28..28`, `?drop=ball|duck|crate`.
 */
import { backendFromUrl, tierFromUrlOrDevice } from '../../../src/index';
import {
  LIQUID_MATERIALS,
  WebGlLiquids,
  WebGpuLiquids,
  type FloaterKind,
  type LiquidMaterialId,
  type LiquidStats,
  type LiquidTier,
} from '../../../src/experimental/liquids';

const params = new URLSearchParams(location.search);
const rawTier = (params.get('tier') || tierFromUrlOrDevice()) as LiquidTier;
const tier: LiquidTier = ['phone', 'low', 'medium', 'high', 'ultra'].includes(rawTier) ? rawTier : 'high';
const forceWebGL = backendFromUrl() === 'webgl';
const initMatRaw = params.get('mat');
const initMat: LiquidMaterialId =
  initMatRaw === 'honey' || initMatRaw === 'slime' || initMatRaw === 'snow' || initMatRaw === 'sand'
    ? initMatRaw
    : 'water';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const badgeEl = document.getElementById('badge') as HTMLSpanElement;
const hintEl = document.getElementById('hint') as HTMLDivElement;
const statsEl = document.getElementById('stats') as HTMLDivElement;
const lostEl = document.getElementById('lost') as HTMLDivElement;
const tiltSlider = document.getElementById('tiltSlider') as HTMLInputElement;

const dpr = Math.min(window.devicePixelRatio || 1, tier === 'phone' ? 1.5 : 2);
canvas.width = Math.max(2, Math.round(window.innerWidth * dpr));
canvas.height = Math.max(2, Math.round(window.innerHeight * dpr));

let gpuEngine: WebGpuLiquids | null = null;
let glEngine: WebGlLiquids | null = null;

function updateMaterialButtons(mat: LiquidMaterialId): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-mat]')) {
    b.classList.toggle('active', b.dataset.mat === mat);
  }
  hintEl.textContent = LIQUID_MATERIALS[mat].hint;
}

function setMaterial(mat: LiquidMaterialId, reset = true): void {
  if (gpuEngine) gpuEngine.setMaterial(mat, reset);
  if (glEngine) glEngine.setMaterial(mat);
  updateMaterialButtons(mat);
}

function dropObj(kind: FloaterKind): void {
  if (gpuEngine) gpuEngine.dropFloater(kind, (Math.random() - 0.5) * 0.42 + 0.16, 0.88, (Math.random() - 0.5) * 0.24);
  if (glEngine) glEngine.dropFloater(kind);
}

function setTiltDeg(deg: number): void {
  const rad = (Math.max(-32, Math.min(32, deg)) * Math.PI) / 180;
  if (gpuEngine) gpuEngine.tiltX = rad;
  if (glEngine) glEngine.solver.tiltX = rad;
  tiltSlider.value = String(Math.round(deg));
}

async function boot(): Promise<void> {
try {
  if (!forceWebGL && navigator.gpu) {
    gpuEngine = new WebGpuLiquids(canvas, tier, (lost) => {
      lostEl.style.display = lost ? 'flex' : 'none';
    });
    await gpuEngine.init();
    badgeEl.textContent = `WebGPU · ${tier}`;
  } else {
    throw new Error('Fallback to WebGL 2 CPU solver');
  }
} catch {
  gpuEngine = null;
  glEngine = new WebGlLiquids(canvas, tier);
  glEngine.init();
  badgeEl.textContent = `WebGL 2 CPU · ${glEngine.solver.count} pts`;
  badgeEl.classList.add('cpu');
}

setMaterial(initMat, true);
const initTilt = Number(params.get('tilt') || '0');
if (Number.isFinite(initTilt) && Math.abs(initTilt) > 0.1) setTiltDeg(initTilt);

// Instant life: drop a crimson ball right into the crashing water dam-break within 1.2 s!
const initDrop = params.get('drop') as FloaterKind | null;
if (initDrop === 'ball' || initDrop === 'duck' || initDrop === 'crate') {
  dropObj(initDrop);
} else {
  setTimeout(() => { if (gpuEngine || glEngine) dropObj('ball'); }, 900);
  setTimeout(() => { if (gpuEngine || glEngine) dropObj('duck'); }, 1800);
}

// Controls
for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-mat]')) {
  b.addEventListener('click', () => setMaterial(b.dataset.mat as LiquidMaterialId, true));
}
document.getElementById('dropBall')!.addEventListener('click', () => dropObj('ball'));
document.getElementById('dropDuck')!.addEventListener('click', () => dropObj('duck'));
document.getElementById('dropCrate')!.addEventListener('click', () => dropObj('crate'));
document.getElementById('waveBtn')!.addEventListener('click', () => { gpuEngine?.addWave(); glEngine?.addWave(); });
document.getElementById('resetBtn')!.addEventListener('click', () => {
  const mat = gpuEngine ? gpuEngine.materialId : glEngine!.solver.materialId;
  setMaterial(mat, true);
});
tiltSlider.addEventListener('input', () => setTiltDeg(Number(tiltSlider.value)));

// Phone accelerometer tilt
window.addEventListener('deviceorientation', (e) => {
  if (e.gamma !== null && e.beta !== null && Math.abs(e.gamma) > 2) {
    const radX = (Math.max(-28, Math.min(28, e.gamma * 0.7)) * Math.PI) / 180;
    const radZ = (Math.max(-20, Math.min(20, (e.beta - 35) * 0.45)) * Math.PI) / 180;
    if (gpuEngine) { gpuEngine.tiltX = radX; gpuEngine.tiltZ = radZ; }
    if (glEngine) { glEngine.solver.tiltX = radX; glEngine.solver.tiltZ = radZ; }
  }
});

// Pointer drag: stir fluid inside basin, or right/shift-drag to orbit camera!
let dragging = false;
let orbiting = false;
let lastX = 0, lastY = 0;
let downX = 0, downY = 0;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  dragging = true;
  orbiting = e.button === 2 || e.shiftKey;
  lastX = downX = e.clientX;
  lastY = downY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;
  if (orbiting) {
    if (gpuEngine) { gpuEngine.camYaw -= dx * 0.007; gpuEngine.camPitch = Math.max(0.08, Math.min(1.25, gpuEngine.camPitch + dy * 0.006)); }
    if (glEngine) { glEngine.camYaw -= dx * 0.007; glEngine.camPitch = Math.max(0.08, Math.min(1.25, glEngine.camPitch + dy * 0.006)); }
  } else {
    const nx = (e.clientX / window.innerWidth - 0.5) * 1.45;
    const ny = Math.max(0.12, Math.min(0.72, 0.72 - (e.clientY / window.innerHeight) * 0.65));
    if (gpuEngine) {
      gpuEngine.stirActive = true;
      gpuEngine.stirPos = [nx, ny, 0];
      gpuEngine.stirVel = [dx * 0.16, -dy * 0.14, 0];
    }
    if (glEngine) {
      glEngine.solver.stirActive = true;
      glEngine.solver.stirX = nx; glEngine.solver.stirY = ny; glEngine.solver.stirZ = 0;
      glEngine.solver.stirVx = dx * 0.16; glEngine.solver.stirVy = -dy * 0.14; glEngine.solver.stirVz = 0;
    }
  }
});
const endDrag = (e: PointerEvent) => {
  if (!dragging) return;
  if (Math.hypot(e.clientX - downX, e.clientY - downY) < 6 && !orbiting) {
    dropObj('duck');
  }
  dragging = false;
  if (gpuEngine) gpuEngine.stirActive = false;
  if (glEngine) glEngine.solver.stirActive = false;
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('wheel', (e) => {
  const delta = e.deltaY * 0.002;
  if (gpuEngine) gpuEngine.camDist = Math.max(1.4, Math.min(4.8, gpuEngine.camDist + delta));
  if (glEngine) glEngine.camDist = Math.max(1.4, Math.min(4.8, glEngine.camDist + delta));
}, { passive: true });

window.addEventListener('resize', () => {
  const r = Math.min(window.devicePixelRatio || 1, tier === 'phone' ? 1.5 : 2);
  gpuEngine?.resize(window.innerWidth * r, window.innerHeight * r);
  glEngine?.resize(window.innerWidth * r, window.innerHeight * r);
});

let lastT = performance.now();
let lastHud = 0;
let raf = 0;
const tick = (now: number) => {
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  gpuEngine?.stepAndRender(dt);
  glEngine?.stepAndRender();
  if (now - lastHud > 140) {
    lastHud = now;
    const s: LiquidStats = gpuEngine ? gpuEngine.getStats() : glEngine!.getStats();
    statsEl.textContent =
      `${s.particles.toLocaleString()} pts · ${s.grid.join('×')}\n` +
      `sim ${s.simMs.toFixed(2)} ms · surf ${s.surfaceMs.toFixed(2)} · comp ${s.compositeMs.toFixed(2)}\n` +
      `total ${s.totalGpuMs.toFixed(2)} ms · speed ${s.timeScale}× · objs ${s.floaters}`;
  }
  raf = requestAnimationFrame(tick);
};
raf = requestAnimationFrame(tick);

window.addEventListener('beforeunload', () => {
  cancelAnimationFrame(raf);
  gpuEngine?.dispose();
  glEngine?.dispose();
});

// Expose read-only inspection hooks for headless P1000 verification!
(window as unknown as Record<string, unknown>).__liquids = {
  setMaterial,
  dropObj,
  setTiltDeg,
  addWave: () => { gpuEngine?.addWave(); glEngine?.addWave(); },
  reset: () => {
    const mat = gpuEngine ? gpuEngine.materialId : glEngine!.solver.materialId;
    setMaterial(mat, true);
  },
  setCam: (yaw: number, pitch: number, dist: number) => {
    if (gpuEngine) { gpuEngine.camYaw = yaw; gpuEngine.camPitch = pitch; gpuEngine.camDist = dist; }
    if (glEngine) { glEngine.camYaw = yaw; glEngine.camPitch = pitch; glEngine.camDist = dist; }
  },
  stats: (): LiquidStats => (gpuEngine ? gpuEngine.getStats() : glEngine!.getStats()),
};
}

void boot();
