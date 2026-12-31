/**
 * The loading screen every feature page shows while it starts up, driven by the engine's `LoadProgress`.
 *
 * The overlay itself (`#lab-loader`) is plain HTML and CSS in each page's index.html, so it is on screen before any
 * JavaScript has downloaded. This module fills in its steps, moves the bar and fades it out once the first frames
 * have been drawn. If start-up fails (no GPU, a failed download, an exception) the overlay stays up and says why,
 * instead of leaving a black screen.
 *
 *   const load = startLoading('terrain', [STAGE.renderer, STAGE.assets, STAGE.scene, STAGE.shaders]);
 *   await load.step('renderer');   // shows the step and lets the browser paint before the next sync work
 *   const info = await gpu.createGpuRenderer({ onFatal: load.fail, … });
 *   const stop = load.trackDownloads('assets');
 *   …
 *   await load.step('shaders');
 *   await pipeline.prewarm({ onProgress: load.prewarmProgress });
 *   loop.start();
 *   await load.done();
 */
import { LoadProgress, trackFetchProgress, yieldToPaint, type LoadStage } from '../../src/index';
import { featureBySlug } from './catalog';
import { graphicsStopped } from './graphicsStopped';
import './loader.css';

/** The steps pages pick from (ids are what `step()` takes). Weights are rough shares of the bar. */
export const STAGE = {
  renderer: { id: 'renderer', label: 'Starting the renderer', weight: 1 },
  assets: { id: 'assets', label: 'Downloading textures and models', weight: 3 },
  scene: { id: 'scene', label: 'Building the scene', weight: 1 },
  shaders: { id: 'shaders', label: 'Compiling shaders', weight: 4 },
  /** After `GamePipeline.prewarm` compiles: its warm-up frames and the first real frames. */
  warm: { id: 'warm', label: 'Drawing the first frames', weight: 1 },
} satisfies Record<string, LoadStage>;

export interface PageLoader {
  readonly progress: LoadProgress;
  /** Begin a step and let the overlay repaint before the (often synchronous) work that follows. */
  step(id: string, detail?: string): Promise<void>;
  /** Report a fraction of a step, with an optional detail such as "12 / 40". */
  set(id: string, fraction: number, detail?: string): void;
  /** Count this page's downloads (fetch) into a step as "MB / MB". Returns a function that stops counting. */
  trackDownloads(id?: string): () => void;
  /** For `GamePipeline.prewarm({ onProgress })`: reports the shader build and compile into the `shaders` step. */
  readonly prewarmProgress: (done: number, total: number, phase: 'build' | 'compile') => void;
  /**
   * Show an error on the overlay (it stays up unless the page still reaches `done()`). Safe to pass as `onFatal`: once
   * the page runs, lost graphics are told on a card of their own (`graphicsStopped.ts`).
   */
  readonly fail: (message: string) => void;
  /** Finish: wait for the first frames to be drawn, then fade the overlay out. */
  done(): Promise<void>;
}

const FADE_MS = 350;

/** `recovers`: the page starts its graphics again by itself, or says itself that they stopped. */
export function startLoading(slug: string, stages: readonly LoadStage[], { recovers = false } = {}): PageLoader {
  const title = featureBySlug(slug).title;
  const root = document.getElementById('lab-loader') ?? createOverlay();
  const titleEl = root.querySelector<HTMLElement>('.ll-title');
  const stepEl = root.querySelector<HTMLElement>('.ll-step');
  const barEl = root.querySelector<HTMLElement>('.ll-bar > i');
  const listEl = root.querySelector<HTMLElement>('.ll-steps');
  if (titleEl) titleEl.textContent = title;

  const items = new Map<string, HTMLLIElement>();
  if (listEl) {
    listEl.textContent = '';
    for (const s of stages) {
      const li = document.createElement('li');
      li.textContent = s.label;
      listEl.append(li);
      items.set(s.id, li);
    }
  }

  const progress = new LoadProgress(stages);
  let finished = false;
  let failed = false;
  progress.onChange((s) => {
    if (failed) return;
    if (barEl) barEl.style.width = `${(s.fraction * 100).toFixed(1)}%`;
    if (stepEl) stepEl.textContent = s.done ? 'Ready' : `${s.text}…`;
    // Steps before the current one are done; the current one is active.
    let reached = s.stage === null;
    for (const st of [...stages].reverse()) {
      const li = items.get(st.id);
      if (!li) continue;
      const current = st.id === s.stage;
      li.className = current ? 'on' : reached ? 'ok' : '';
      if (current) reached = true;
    }
  });

  const fail = (message: string): void => {
    if (finished) {
      if (!recovers && /\b(device|context) lost\b/i.test(message)) graphicsStopped(message);
      return;
    }
    if (failed) return;
    failed = true;
    root.classList.add('ll-failed');
    if (stepEl) stepEl.textContent = 'This page could not start';
    const err = document.createElement('pre');
    err.className = 'll-error';
    err.textContent = message;
    root.querySelector('.ll-card')?.append(err);
  };
  const onError = (e: ErrorEvent) => fail(e.message || String(e.error));
  const onRejection = (e: PromiseRejectionEvent) => fail(e.reason instanceof Error ? e.reason.message : String(e.reason));
  addEventListener('error', onError);
  addEventListener('unhandledrejection', onRejection);

  let lastPhase: 'build' | 'compile' | null = null;
  const hasWarm = stages.some((st) => st.id === 'warm');
  return {
    progress,
    async step(id, detail) {
      progress.begin(id, detail);
      await yieldToPaint();
    },
    set: (id, fraction, detail) => progress.set(id, fraction, detail),
    trackDownloads: (id = 'assets') => trackFetchProgress(progress, id),
    prewarmProgress: (done, total, phase) => {
      if (phase !== lastPhase) { lastPhase = phase; progress.begin('shaders'); }
      // The build half fills the first 40% of the step, the parallel compile the rest.
      const f = total > 0 ? done / total : 0;
      progress.set('shaders', phase === 'build' ? f * 0.4 : 0.4 + f * 0.6,
        phase === 'build' ? `· preparing ${done} of ${total}` : `· ${done} of ${total} ready`);
      // The compile is done; prewarm still draws its warm-up frames.
      if (phase === 'compile' && done >= total && hasWarm) progress.begin('warm');
    },
    fail,
    async done() {
      // A real failure stops the page before it gets here (the top-level await throws), so reaching done() means the
      // page runs: hide the overlay even if a non-fatal error was shown on the way.
      failed = false;
      progress.finish();
      // Two frames: the first real frame has been submitted and presented before the overlay goes.
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      finished = true;
      removeEventListener('error', onError);
      removeEventListener('unhandledrejection', onRejection);
      root.classList.add('ll-hide');
      setTimeout(() => root.remove(), FADE_MS);
    },
  };
}

/** Fallback when a page's index.html has no overlay markup (the styles then come from shell.css). */
function createOverlay(): HTMLElement {
  const root = document.createElement('div');
  root.id = 'lab-loader';
  root.setAttribute('role', 'status');
  root.setAttribute('aria-live', 'polite');
  root.innerHTML = '<div class="ll-card"><div class="ll-kicker">Fresnel Engine · feature</div><div class="ll-title"></div><div class="ll-step">Loading…</div><div class="ll-bar"><i></i></div><ol class="ll-steps"></ol></div>';
  document.body.append(root);
  return root;
}
