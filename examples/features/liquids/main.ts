import { measuring, meter } from '../compare/measure';
/**
 * Feature showcase: Liquids (`examples/features/liquids/main.ts`).
 *
 * URL params:
 *   `?mat=water|honey|slime|snow|sand`, `?tier=phone|low|medium|high|ultra`,
 *   `?backend=webgpu|webgl`, `?tilt=-28..28`, `?drop=ball|duck|crate`.
 */
import { backendFromUrl, tierFromUrlOrDevice } from '../../../src/index';
import {
  LIQUID_MATERIAL_ORDER,
  LIQUID_MATERIALS,
  LIQUID_TIER_BUDGETS,
  WebGlLiquids,
  WebGpuLiquids,
  type FloaterKind,
  type LiquidMaterialId,
  type LiquidState,
  type LiquidStats,
  type LiquidTier,
} from '../../../src/experimental/liquids';
import { downOnScreen, lean, tankTilt } from './phoneTilt';

const params = new URLSearchParams(location.search);
const rawTier = (params.get('tier') || tierFromUrlOrDevice()) as LiquidTier;
const tier: LiquidTier = rawTier in LIQUID_TIER_BUDGETS ? rawTier : 'high';
const initMat = LIQUID_MATERIAL_ORDER.find((m) => m === params.get('mat')) ?? 'water';

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let canvas = byId<HTMLCanvasElement>('c');
const badgeEl = byId('badge'), noteEl = byId('note'), aboutEl = byId('about'), hintEl = byId('hint'), statsEl = byId('stats');
const lostEl = byId('lost'), lostText = byId('lostText'), reloadBtn = byId('reload');
const tiltSlider = byId<HTMLInputElement>('tiltSlider'), phoneTiltBtn = byId('phoneTilt');

const touch = matchMedia('(pointer: coarse)').matches;
hintEl.textContent = touch
  ? 'Drag to stir · two fingers turn and zoom · tap for a duck'
  : 'Drag to stir · right-drag or Shift-drag to turn · wheel to zoom · click for a duck';

/** Without WebGPU nothing pours, so the page says what happens instead. */
const ABOUT_CPU: Record<LiquidMaterialId, string> = {
  water: 'A wall of water that falls across the tank.',
  honey: 'A wall of thick honey that sinks slowly.',
  slime: 'A block of slime that a ball drops onto.',
  snow: 'A packed block of snow that falls and breaks.',
  sand: 'A column of sand that falls and spreads out.',
};

let engine: WebGpuLiquids | WebGlLiquids | null = null;

function showLost(text: string, final = false): void {
  lostText.textContent = text;
  reloadBtn.hidden = !final;
  lostEl.hidden = !text;
}
reloadBtn.addEventListener('click', () => location.reload());

const pixelRatio = () => Math.min(window.devicePixelRatio || 1, tier === 'phone' ? 1.5 : 2);

/** On a phone or in a low window the tank stands in the part of the picture that the panels leave free. */
function frameTank(): void {
  if (!engine) return;
  const w = window.innerWidth, h = window.innerHeight;
  const card = badgeEl.closest('.card')!.getBoundingClientRect(), bar = byId('controls').getBoundingClientRect();
  engine.inset = h <= 480 && w >= 480 ? { top: card.bottom / h, right: (w - bar.left) / w, bottom: 0, left: 0 }
    : w <= 640 || h < 700 ? { top: card.bottom / h, right: 0, bottom: (h - bar.top) / h, left: 0 }
      : { top: 0, right: 0, bottom: 0, left: 0 };
}

/** Objects that fall in by themselves, by the liquid's own clock, so that the opening always plays out in full. */
let falling: { at: number; kind: FloaterKind; x: number; z: number }[] = [];

function setMaterial(mat: LiquidMaterialId, reset = true): void {
  if (!engine) return;
  falling = [];
  engine.setMaterial(mat, reset);
  for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-mat]')) b.classList.toggle('active', b.dataset.mat === mat);
  aboutEl.textContent = engine instanceof WebGlLiquids ? ABOUT_CPU[mat] : LIQUID_MATERIALS[mat].hint;
  if (reset && mat === 'slime') falling = [{ at: 0.55, kind: 'ball', x: 0, z: 0 }];
  frameTank();
}

const PLACES: Record<FloaterKind, [number, number]> = { duck: [-0.26, 0.14], crate: [0.34, -0.1], ball: [0.14, -0.04] };
function dropObj(kind: FloaterKind, x = PLACES[kind][0], y = 0.88, z = PLACES[kind][1]): void {
  engine?.dropFloater(kind, x, y, z);
}

function setTiltDeg(deg: number): void {
  if (!engine) return;
  engine.tiltX = (Math.max(-32, Math.min(32, deg)) * Math.PI) / 180;
  engine.tiltZ = 0;
  tiltSlider.value = String(Math.round(deg));
}

async function startWebGpu(): Promise<boolean> {
  const gpu = new WebGpuLiquids(canvas, tier, (state) => { void onState(state); });
  try {
    await gpu.init();
  } catch (e) {
    gpu.dispose();
    console.warn(`Liquids: starting without the graphics chip's solver (${e instanceof Error ? e.message : e})`);
    return false;
  }
  engine = gpu;
  badgeEl.textContent = `WebGPU · ${tier}`;
  return true;
}

/** The version for browsers without WebGPU. False when there is no WebGL 2 either. */
function startWebGl(): boolean {
  // A canvas that WebGPU has touched never gives a WebGL context, so this one starts on a canvas of its own.
  const fresh = canvas.cloneNode() as HTMLCanvasElement;
  canvas.replaceWith(fresh);
  canvas = fresh;
  listen(canvas);
  engine = null;
  const gl = new WebGlLiquids(canvas, tier, (state) => { void onState(state); });
  try {
    gl.init();
  } catch {
    showLost('This browser can show neither WebGPU nor WebGL 2, so there is no liquid here. Try a newer browser, or switch on graphics acceleration in its settings.', true);
    badgeEl.textContent = 'No 3D';
    return false;
  }
  engine = gl;
  badgeEl.textContent = 'WebGL 2';
  badgeEl.classList.add('cpu');
  noteEl.textContent = `A simpler version, without WebGPU: ${gl.solver.count.toLocaleString('en')} particles instead of ${LIQUID_TIER_BUDGETS[tier].gpuParticles.toLocaleString('en')}, and nothing pours.`;
  noteEl.hidden = false;
  return true;
}

async function onState(state: LiquidState): Promise<void> {
  if (state === 'back') showLost('');
  else if (state === 'lost') showLost('The graphics chip was reset. One moment…');
  else if (engine instanceof WebGpuLiquids) {
    const mat = engine.materialId;
    engine.dispose();
    if (startWebGl()) { showLost(''); setMaterial(mat); }
  } else showLost('The graphics chip was reset and the liquid did not come back.', true);
}

// Pointers: one stirs, two fingers or the right button turn the view. A short tap drops a duck.
const fingers = new Map<number, { x: number; y: number }>();
let turning = false, tapped = false, stirred = false;
let downX = 0, downY = 0, spread = 0;
let stirTo: [number, number, number] = [0, 0, 0], stirFrom: [number, number, number] | null = null;
const stirVel: [number, number, number] = [0, 0, 0];

const middle = () => {
  const all = [...fingers.values()];
  return { x: all.reduce((s, f) => s + f.x, 0) / all.length, y: all.reduce((s, f) => s + f.y, 0) / all.length, spread: all.length > 1 ? Math.hypot(all[0].x - all[1].x, all[0].y - all[1].y) : 0 };
};
const zoom = (dist: number) => { if (engine) engine.camDist = Math.max(1.4, Math.min(4.8, dist)); };
const under = (e: PointerEvent) => engine!.pointAt(e.clientX / window.innerWidth, e.clientY / window.innerHeight);

function listen(on: HTMLCanvasElement): void {
  on.addEventListener('contextmenu', (e) => e.preventDefault());
  on.addEventListener('pointerdown', (e) => {
    if (!engine) return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    on.setPointerCapture(e.pointerId);
    if (fingers.size === 1) {
      turning = e.button === 2 || e.shiftKey;
      tapped = !turning;
      downX = e.clientX;
      downY = e.clientY;
    } else {
      turning = true;
      tapped = false;
      stirred = false;
      spread = middle().spread;
    }
  });
  on.addEventListener('pointermove', (e) => {
    if (!engine || !fingers.has(e.pointerId)) return;
    const before = middle();
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (Math.hypot(e.clientX - downX, e.clientY - downY) >= 6) tapped = false;
    if (turning) {
      const now = middle();
      engine.camYaw -= (now.x - before.x) * 0.007;
      engine.camPitch = Math.max(0.08, Math.min(1.25, engine.camPitch + (now.y - before.y) * 0.006));
      if (fingers.size > 1 && now.spread > 0) {
        zoom((engine.camDist * spread) / now.spread);
        spread = now.spread;
      }
    } else {
      stirTo = under(e);
      if (!stirred) stirFrom = null;
      stirred = true;
    }
  });
  const end = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId)) return;
    if (tapped && e.type === 'pointerup') {
      const [x, , z] = under(e);
      dropObj('duck', x, 0.88, z);
    }
    // The finger that stays behind after turning does not start to stir.
    if (fingers.size === 0) turning = false;
    else spread = middle().spread;
    tapped = stirred = false;
  };
  on.addEventListener('pointerup', end);
  on.addEventListener('pointercancel', end);
  on.addEventListener('wheel', (e) => { if (engine) zoom(engine.camDist + e.deltaY * 0.002); }, { passive: true });
}

/** The liquid follows the finger, and stands still around one that rests. */
function stir(seconds: number): void {
  if (!engine) return;
  engine.stirActive = stirred;
  if (!stirred) {
    stirFrom = null;
    stirVel.fill(0);
    return;
  }
  for (let i = 0; i < 3; i++) {
    const v = stirFrom && seconds > 0 ? ((stirTo[i] - stirFrom[i]) / seconds) * 1.3 : 0;
    stirVel[i] += (Math.max(-3, Math.min(3, v)) - stirVel[i]) * Math.min(1, seconds * 30);
  }
  stirFrom = stirTo;
  engine.stirPos = stirTo;
  engine.stirVel = stirVel;
}

// Tilting the phone tilts the tank, from the pose it is held in when the button is pressed.
let level: ReturnType<typeof lean> | null = null;
let phoneTilts = false;
const onLean = (e: DeviceOrientationEvent) => {
  if (!engine || !phoneTilts || e.beta === null || e.gamma === null) return;
  const now = lean(downOnScreen(e.beta, e.gamma, screen.orientation?.angle ?? 0));
  level ??= now;
  const t = tankTilt(now, level, engine.camYaw);
  engine.tiltX = t.x;
  engine.tiltZ = t.z;
  tiltSlider.value = String(Math.round((t.x * 180) / Math.PI));
};
function tiltWithPhone(on: boolean): void {
  phoneTilts = on;
  level = null;
  phoneTiltBtn.classList.toggle('active', on);
  phoneTiltBtn.textContent = on ? 'Tilting' : 'Tilt the phone';
  window[on ? 'addEventListener' : 'removeEventListener']('deviceorientation', onLean as EventListener);
  if (!on) setTiltDeg(0);
}
phoneTiltBtn.hidden = !touch || typeof DeviceOrientationEvent === 'undefined';
phoneTiltBtn.addEventListener('click', async () => {
  // iPhones ask the owner first, and only from a tap.
  const ask = (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission;
  const allowed = !ask || phoneTilts || (await ask.call(DeviceOrientationEvent).catch(() => 'denied')) === 'granted';
  if (allowed) tiltWithPhone(!phoneTilts);
  else phoneTiltBtn.textContent = 'Not allowed';
});
// Turning the phone on its side is a new pose, not a tilt.
screen.orientation?.addEventListener?.('change', () => { level = null; });

for (const b of document.querySelectorAll<HTMLButtonElement>('button[data-mat]')) {
  b.addEventListener('click', () => setMaterial(b.dataset.mat as LiquidMaterialId));
}
byId('dropBall').addEventListener('click', () => dropObj('ball'));
byId('dropDuck').addEventListener('click', () => dropObj('duck'));
byId('dropCrate').addEventListener('click', () => dropObj('crate'));
byId('waveBtn').addEventListener('click', () => engine?.addWave());
byId('resetBtn').addEventListener('click', () => { if (engine) setMaterial(engine.materialId); });
tiltSlider.addEventListener('input', () => {
  const deg = Number(tiltSlider.value);
  if (phoneTilts) tiltWithPhone(false);
  setTiltDeg(deg);
});

function fit(): void {
  const r = pixelRatio(), w = window.innerWidth * r, h = window.innerHeight * r;
  if (engine) engine.resize(w, h);
  else { canvas.width = Math.max(2, Math.round(w)); canvas.height = Math.max(2, Math.round(h)); }
  frameTank();
}
window.addEventListener('resize', fit);

function showStats(s: LiquidStats): void {
  statsEl.textContent =
    `${s.particles.toLocaleString('en')} particles · ${s.grid.join('×')}\n` +
    (s.timed ? `one step ${s.simMs.toFixed(2)} ms · surface ${s.surfaceMs.toFixed(2)} · ${s.backend === 'webgpu' ? `whole picture ${s.totalGpuMs.toFixed(2)}` : 'on the processor'}\n` : 'times not measured here\n') +
    `speed ${s.timeScale.toFixed(2)}× · objects ${s.floaters}`;
}

let lastT = measuring ? 0 : performance.now(), lastHud = 0, raf = 0;
function tick(now: number): void {
  // First of all, so that one bad frame does not end the page.
  if (!measuring) raf = requestAnimationFrame(tick);
  const seconds = Math.max(0, now - lastT) / 1000;
  lastT = now;
  if (!engine) return;
  while (falling.length && engine.elapsed >= falling[0].at) {
    const f = falling.shift()!;
    dropObj(f.kind, f.x, 0.86, f.z);
  }
  stir(seconds);
  engine.stepAndRender(seconds);
  if (now - lastHud > 140) {
    lastHud = now;
    showStats(engine.getStats());
  }
}

async function boot(): Promise<void> {
  fit();
  listen(canvas);
  if (!(backendFromUrl() !== 'webgl' && 'gpu' in navigator && (await startWebGpu())) && !startWebGl()) return;
  fit(); // the window may have changed while the shaders compiled

  setMaterial(initMat);
  const tilt = Number(params.get('tilt') || '0');
  if (Math.abs(tilt) > 0.1) setTiltDeg(tilt);
  const drop = params.get('drop');
  if (drop === 'ball' || drop === 'duck' || drop === 'crate') dropObj(drop);
  else if (initMat === 'water') falling = [{ at: 3.5, kind: 'ball', x: 0.16, z: 0 }, { at: 4.3, kind: 'duck', x: -0.28, z: 0.14 }];

  lastT = measuring ? 0 : performance.now();
  if (measuring) meter({ canvas, backend: () => engine?.getStats().backend === 'webgpu' ? 'WebGPU' : 'WebGL 2' })!(tick);
  else raf = requestAnimationFrame(tick);
}

// Not when the page is only put aside: it would come back without its liquid.
window.addEventListener('pagehide', (e) => {
  if (e.persisted) return;
  cancelAnimationFrame(raf);
  engine?.dispose();
});

const stats = (): LiquidStats | { frames: number } => engine?.getStats() ?? { frames: 0 };
/** For the checks: `__fresnel.stats().frames` is what they wait for. */
Object.assign(window, {
  __fresnel: { stats },
  __liquids: {
    setMaterial, dropObj, setTiltDeg, stats, engine: () => engine,
    addWave: () => engine?.addWave(),
    reset: (shape?: 'dam' | 'still' | 'cone' | 'block' | 'pour' | 'blob') => {
      falling = [];
      if (shape) engine?.resetParticles(shape);
      else if (engine) setMaterial(engine.materialId);
    },
    setCam: (yaw: number, pitch: number, dist: number) => { if (engine) Object.assign(engine, { camYaw: yaw, camPitch: pitch, camDist: dist }); },
    measureHeight: async () => (engine instanceof WebGpuLiquids ? engine.measureHeight() : null),
  },
});

void boot();
