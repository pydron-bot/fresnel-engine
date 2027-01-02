import { measuring, meter } from '../compare/measure';
/**
 * Feature page: Brighter than white (HDR on screen).
 *
 * Uses `GamePipeline`'s own `hdr` options and `setHdr(...)` with zero changes to shared engine or Curbside shaders.
 * Query params:
 * - `?hdr=off|soft|full|force` (default: `full` when HDR is possible or forced; `off` on ordinary SDR screens)
 * - `?force=1` (forces the WebGPU extended `rgba16float` path for float readback on SDR screens)
 * - `?time=day|night` (default: `day`)
 * - `?hdrview=1` (shows the over-white exposure diagnostic view)
 * - `?split=0` (starts with the divider hidden and full right side visible)
 * - `?splitX=0.5` (initial divider position in `[0, 1]`)
 * - `?tier=phone|low|medium|high|ultra`
 * - `?backend=webgl`
 * - `?qualityRun=photo|test`
 */
import * as THREE from 'three/webgpu';
import { backendFromUrl, EngineLoop } from '../../../src/index';
import {
  GamePipeline,
  HDR_PEAK_DAY_DEFAULT,
  HDR_PEAK_NIGHT_DEFAULT,
  hdrPresetStrength,
  type HdrStrengthPreset,
} from '../../../src/webgpu';
import { STAGE, startLoading } from '../loading';
import { buildHdrHarborScene, type HdrTimeOfDay } from './scene';

const load = startLoading('hdr', [STAGE.renderer, STAGE.scene, STAGE.shaders, STAGE.warm]);
await load.step('renderer');

const params = new URLSearchParams(location.search);
const hdrParam = params.get('hdr');
const hdrForce = params.get('force') === '1' || hdrParam === 'force';
const hdrView = params.get('hdrview') === '1';
const splitDisabled = params.get('split') === '0';
const initialSplitX = (() => {
  if (splitDisabled) return 0;
  const rawParam = params.get('splitX');
  if (rawParam === null || rawParam.trim() === '') return 0.5;
  const raw = Number(rawParam);
  return Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0.5;
})();
const initialTime: HdrTimeOfDay = params.get('time') === 'night' ? 'night' : 'day';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(44, innerWidth / innerHeight, 0.25, 600);

const pipeline = await GamePipeline.create(scene, camera, {
  ...(measuring ? { renderer: { trackTimestamp: true } } : {}),
  container: document.getElementById('hdr-stage'),
  backend: backendFromUrl(),
  exposure: 1.0,
  bloomStrength: 0.22,
  settings: {
    fog: false,
    froxelFog: false,
    farFog: false,
    clouds: 'off',
    godrays: false,
    flare: false,
    lens: false,
    toneMap: 'AgX',
    autoExposure: false,
    localTonemap: 'off',
    grade: 'off',
    nightLook: 'blue moon',
    horizonHaze: false,
    bloom: 'energy-conserving',
  },
  hdr: {
    exposure: 1.0,
    peak: { day: HDR_PEAK_DAY_DEFAULT, night: HDR_PEAK_NIGHT_DEFAULT },
    force: hdrForce,
    view: hdrView,
    split: true,
  },
  onFatal: load.fail,
});

await load.step('scene');
const harbor = buildHdrHarborScene(pipeline.hdrLift);
pipeline.setView(harbor.scene, camera);

const reducedMotionQuery = matchMedia('(prefers-reduced-motion: reduce)');
const dynamicRangeQuery = matchMedia('(dynamic-range: high)');

let mode: HdrStrengthPreset = (() => {
  if (hdrParam === 'off') return 'off';
  if (hdrParam === 'soft') return 'soft';
  if (hdrParam === 'full' || hdrParam === 'force' || hdrParam === '1') return 'full';
  return pipeline.hdr.possible ? 'full' : 'off';
})();
let timeOfDay: HdrTimeOfDay = initialTime;
let splitX = initialSplitX;
let showDivider = !splitDisabled;

// ---- DOM refs
const badgeEl = document.getElementById('hdr-badge')!;
const metaEl = document.getElementById('hdr-meta')!;
const msgEl = document.getElementById('hdr-message')!;
const motionNoteEl = document.getElementById('hdr-motion-note')!;
const splitWrapEl = document.getElementById('split-wrap')!;
const splitLineEl = document.getElementById('split-line')!;
const splitHandleEl = document.getElementById('split-handle')!;
const viewLegendEl = document.getElementById('view-legend')!;
const btnViewEl = document.getElementById('btn-view') as HTMLButtonElement;
const btnJudgeEl = document.getElementById('btn-judge') as HTMLButtonElement;
const btnJudgeCloseEl = document.getElementById('btn-judge-close') as HTMLButtonElement;
const judgePanelEl = document.getElementById('judge-panel')!;
const btnCopyEl = document.getElementById('btn-copy') as HTMLButtonElement;
const copyStatusEl = document.getElementById('copy-status')!;
const copyFallbackEl = document.getElementById('copy-fallback') as HTMLTextAreaElement;
const modeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-mode]'));
const timeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-time]'));
const ansEls = [
  document.getElementById('ans-1') as HTMLTextAreaElement,
  document.getElementById('ans-2') as HTMLTextAreaElement,
  document.getElementById('ans-3') as HTMLTextAreaElement,
];

function canvasConfigSummary(): { format: string; mode: string } {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ctx = (pipeline.renderer as any)?.backend?.context;
  const cfg = ctx?.getConfiguration?.();
  return {
    format: typeof cfg?.format === 'string' ? cfg.format : 'standard',
    mode: typeof cfg?.toneMapping?.mode === 'string' ? cfg.toneMapping.mode : 'standard',
  };
}

function updateBanner(): void {
  const { possible, reason } = pipeline.hdr;
  const cfg = canvasConfigSummary();
  metaEl.textContent = `${pipeline.backendName} · ${pipeline.tier}`;
  motionNoteEl.hidden = !reducedMotionQuery.matches;

  if (hdrView) {
    badgeEl.dataset.state = possible ? (reason === 'forced' ? 'forced' : 'ok') : 'off';
    badgeEl.textContent = 'View > 1.0';
    msgEl.textContent = possible
      ? 'Diagnostic view: grey is at or below ordinary white (1.0). Colours show brighter values before the screen clamps them.'
      : 'Diagnostic view on an ordinary screen: grey is at or below 1.0. Because HDR is off here, this shows the ordinary scene without HDR lift (add ?force=1 to test HDR lift).';
    return;
  }

  if (reason === 'forced') {
    badgeEl.dataset.state = 'forced';
    badgeEl.textContent = 'Forced test mode';
    msgEl.textContent = `Test mode (?force=1): HDR canvas is forced (${cfg.format}, ${cfg.mode}) so values above 1.0 can be measured even on an ordinary screen.`;
    return;
  }

  if (possible) {
    badgeEl.dataset.state = 'ok';
    badgeEl.textContent = 'HDR ready';
    msgEl.textContent = mode === 'off'
      ? 'This screen and browser say they can show HDR. Choose Soft or Full to compare ordinary white with HDR.'
      : 'This screen and browser say they can show HDR. Drag the divider to compare ordinary white (left) with HDR (right).';
    return;
  }

  badgeEl.dataset.state = 'off';
  badgeEl.textContent = 'Ordinary brightness only';
  if (reason === 'not-webgpu') {
    msgEl.textContent = 'This browser is using WebGL 2, which cannot show HDR here. You are seeing the ordinary picture (same as Off).';
  } else if (reason === 'extended-unsupported') {
    msgEl.textContent = 'This screen says HDR, but this browser did not accept an HDR WebGPU canvas. You are seeing the ordinary picture (same as Off).';
  } else {
    msgEl.textContent = 'This screen reports ordinary brightness only (no HDR). You are seeing the ordinary picture (same as Off).';
  }
}

function updateSplitUi(): void {
  const active = showDivider && !hdrView && pipeline.hdr.possible && mode !== 'off';
  splitWrapEl.hidden = !active;
  const pct = `${(splitX * 100).toFixed(1)}%`;
  splitLineEl.style.left = pct;
  splitHandleEl.style.left = pct;
  splitHandleEl.setAttribute('aria-valuenow', String(Math.round(splitX * 100)));
}

function updateControlStates(): void {
  const activeMode: HdrStrengthPreset = pipeline.hdr.possible ? mode : 'off';
  for (const b of modeButtons) {
    b.setAttribute('aria-pressed', String(b.dataset.mode === activeMode));
    if (!pipeline.hdr.possible && b.dataset.mode !== 'off') b.disabled = true;
    else b.disabled = false;
  }
  for (const b of timeButtons) {
    b.setAttribute('aria-pressed', String(b.dataset.time === timeOfDay));
  }
  btnViewEl.setAttribute('aria-pressed', String(hdrView));
  viewLegendEl.hidden = !hdrView;
}

function applyHdr(dt = 0.016): void {
  const night = timeOfDay === 'night' ? 1 : 0;
  const strength = hdrPresetStrength(mode);
  const areaMean = harbor.estimateAreaMean(camera, night);
  pipeline.setHdr(strength, {
    night,
    reducedMotion: reducedMotionQuery.matches,
    areaMean,
    dt,
    exposureNoFlash: 1.0,
    splitX,
  });
}

function setMode(next: HdrStrengthPreset): void {
  mode = next;
  if (next !== 'off' && !splitDisabled) showDivider = true;
  applyHdr(0.016);
  updateBanner();
  updateControlStates();
  updateSplitUi();
}

function setTime(next: HdrTimeOfDay): void {
  timeOfDay = next;
  harbor.setTimeOfDay(next);
  applyHdr(0.016);
  updateControlStates();
}

function setSplit(nextX: number): void {
  splitX = Math.max(0, Math.min(1, Number.isFinite(nextX) ? nextX : 0.5));
  showDivider = true;
  applyHdr(0.016);
  updateSplitUi();
}

function setView(next: boolean): void {
  const q = new URLSearchParams(location.search);
  if (next) q.set('hdrview', '1');
  else q.delete('hdrview');
  location.search = q.toString();
}

// Keep all four subjects inside frame cleanly across 390×844, 844×390, and 1280×720.
function updateCamera(): void {
  const aspect = Math.max(0.25, innerWidth / Math.max(1, innerHeight));
  camera.aspect = aspect;
  camera.fov = aspect < 0.85 ? 72 : aspect < 1.15 ? 58 : 44;
  camera.position.set(0, 4.4, 21.5);
  camera.lookAt(0, 1.9, -18.0);
  camera.updateProjectionMatrix();
}

// ---- Wire UI controls
for (const b of modeButtons) {
  b.addEventListener('click', () => setMode(b.dataset.mode as HdrStrengthPreset));
}
for (const b of timeButtons) {
  b.addEventListener('click', () => setTime(b.dataset.time as HdrTimeOfDay));
}
btnViewEl.addEventListener('click', () => setView(!hdrView));

// Draggable divider pointer + keyboard support
let dragging = false;
splitHandleEl.addEventListener('pointerdown', (e) => {
  dragging = true;
  splitHandleEl.setPointerCapture(e.pointerId);
  e.preventDefault();
});
splitHandleEl.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  setSplit(e.clientX / Math.max(1, innerWidth));
});
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
  splitHandleEl.addEventListener(ev, () => { dragging = false; });
}
splitHandleEl.addEventListener('keydown', (e) => {
  const step = e.shiftKey ? 0.1 : 0.03;
  if (e.key === 'ArrowLeft') { setSplit(splitX - step); e.preventDefault(); }
  else if (e.key === 'ArrowRight') { setSplit(splitX + step); e.preventDefault(); }
  else if (e.key === 'Home') { setSplit(0); e.preventDefault(); }
  else if (e.key === 'End') { setSplit(1); e.preventDefault(); }
});

// Three-questions drawer & clipboard copy
const toggleJudge = (open: boolean) => {
  judgePanelEl.hidden = !open;
  btnJudgeEl.setAttribute('aria-expanded', String(open));
};
btnJudgeEl.addEventListener('click', () => toggleJudge(judgePanelEl.hidden));
btnJudgeCloseEl.addEventListener('click', () => toggleJudge(false));

function buildReportText(): string {
  const cfg = canvasConfigSummary();
  const lines = [
    'HDR screen judgment (Brighter than white)',
    `Date: ${new Date().toISOString()}`,
    `URL: ${location.href}`,
    `Setting: mode=${pipeline.hdr.possible ? mode : 'off'}, time=${timeOfDay}, view=${hdrView ? 'exposure>1' : 'normal'}, peak=${pipeline.hdr.peak.toFixed(2)}x, splitX=${splitX.toFixed(2)}, force=${hdrForce}`,
    `Engine: backend=${pipeline.backendName}, tier=${pipeline.tier}, hdrPossible=${pipeline.hdr.possible}, reason=${pipeline.hdr.reason}, canvas=${cfg.format}/${cfg.mode}`,
    `Screen: dynamic-range-high=${dynamicRangeQuery.matches}, screen=${screen.width}x${screen.height}, dpr=${devicePixelRatio}, colorDepth=${screen.colorDepth}, reducedMotion=${reducedMotionQuery.matches}`,
    `Browser: ${navigator.userAgent}`,
    '',
    `1. Is the road or a white wall too bright anywhere? ${ansEls[0].value.trim() || '(no answer)'}`,
    `2. Does the sun look like a light? ${ansEls[1].value.trim() || '(no answer)'}`,
    `3. Would you leave it on at night in bed (peak 2.5×, HUD readability, battery/heat on iOS)? ${ansEls[2].value.trim() || '(no answer)'}`,
  ];
  return lines.join('\n');
}

btnCopyEl.addEventListener('click', async () => {
  const text = buildReportText();
  copyFallbackEl.hidden = true;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      copyStatusEl.textContent = 'Copied.';
      return;
    }
    throw new Error('clipboard unavailable');
  } catch {
    copyFallbackEl.value = text;
    copyFallbackEl.hidden = false;
    copyFallbackEl.focus();
    copyFallbackEl.select();
    copyStatusEl.textContent = 'Selected below — press Copy.';
  }
});

reducedMotionQuery.addEventListener?.('change', () => {
  applyHdr(0.016);
  updateBanner();
});
dynamicRangeQuery.addEventListener?.('change', () => {
  updateBanner();
});
addEventListener('resize', updateCamera);

// Apply initial scene state and prewarm once so Off/Soft/Full toggles never recompile or allocate textures.
harbor.setTimeOfDay(timeOfDay);
updateCamera();
applyHdr(0.016);
updateBanner();
updateControlStates();
updateSplitUi();

await load.step('shaders');
await pipeline.prewarm({ includeHidden: true, sliceMs: 60, onProgress: load.prewarmProgress });

const captureFrames = meter(pipeline);
let frames = 0;
let simTime = 0;

const loop = new EngineLoop({
  probe: pipeline.perf,
  onFixedUpdate() {},
  onRender(dt) {
    simTime += dt;
    harbor.update(simTime, dt, reducedMotionQuery.matches);
    applyHdr(dt);
    pipeline.render(dt);
    frames++;
  },
});

if (captureFrames) captureFrames((ms) => loop.step(ms));
else loop.start();
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  pipeline,
  camera,
  scene: harbor.scene,
  setMode,
  setTime,
  setSplit,
  setView,
  buildReportText,
  getState: () => ({
    mode,
    timeOfDay,
    splitX,
    hdrView,
    hdrForce,
    hdr: pipeline.hdr,
    canvas: canvasConfigSummary(),
    backend: pipeline.backendName,
    tier: pipeline.tier,
    frames,
  }),
  stats: () => ({
    backend: pipeline.backendName,
    tier: pipeline.tier,
    frames,
    ...pipeline.stats,
  }),
};
