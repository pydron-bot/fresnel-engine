/**
 * Curbside's loading overlay (`#cs-loader` in index.html, shown by the HTML/CSS before any JS runs) driven by the
 * engine's `LoadProgress`. Stages: the map, the renderer, the city build, the asset downloads (bytes), the shader
 * build and the parallel pipeline compile (N / M), then a warm-up frame. The overlay goes away only once the prewarm
 * is done, so the game is never shown frozen; it comes back for a re-warm after a quality-tier change.
 */
import { LoadProgress, type LoadProgressState } from '../../src/index';

export const CURBSIDE_LOAD_STAGES = [
  { id: 'map', label: 'Loading the map', weight: 0.5 },
  { id: 'renderer', label: 'Starting the graphics', weight: 0.5 },
  { id: 'world', label: 'Building the city', weight: 2 },
  { id: 'assets', label: 'Downloading the game', weight: 3 },
  { id: 'shaders', label: 'Preparing the graphics', weight: 3 },
  { id: 'compile', label: 'Preparing the graphics', weight: 4 },
  { id: 'warm', label: 'Warming up', weight: 1 },
] as const;

/** Getting the materials ready takes a browser that has them from before less than this, ms. */
const SLOW_MS = 8000;

export interface CurbsideLoader {
  readonly progress: LoadProgress;
  /** Show the overlay again (a re-warm after a tier change), from zero at `stage`. */
  show(stage?: string): void;
  /** Fade the overlay out. */
  hide(): void;
  readonly visible: boolean;
}

/** `place`: where the player is going, on the screen while it loads. */
export function createCurbsideLoader(place = '', doc: Document = document): CurbsideLoader {
  const progress = new LoadProgress(CURBSIDE_LOAD_STAGES);
  const root = doc.getElementById('cs-loader');
  const fill = doc.getElementById('cs-loader-fill');
  const label = doc.getElementById('cs-loader-label');
  const pct = doc.getElementById('cs-loader-pct');
  const placeEl = doc.getElementById('cs-loader-place');
  if (placeEl) placeEl.textContent = place;
  let visible = !!root && !root.classList.contains('done');
  let shownText = '';
  let preparing = 0;
  let shownPct = -1;
  progress.onChange((s: LoadProgressState) => {
    // Only touch the DOM when what is shown changes (the compile stage reports once per pipeline).
    const p = Math.round(s.fraction * 100);
    if (p !== shownPct) {
      shownPct = p;
      if (fill) fill.style.transform = `translateX(${Math.max(2, p) - 100}%)`;
      if (pct) pct.textContent = `${p}%`;
      root?.setAttribute('aria-valuenow', String(p));
    }
    // A browser that meets the game's shaders for the first time takes far longer over them: say so, or it looks stuck.
    if (s.stage !== 'shaders' && s.stage !== 'compile') preparing = 0;
    else preparing ||= performance.now();
    const text = s.text && preparing && performance.now() - preparing > SLOW_MS ? `${s.text}. Slower once after an update` : s.text;
    if (text && text !== shownText) {
      shownText = text;
      if (label) label.textContent = text === s.text ? `${text}…` : `${text}.`;
    }
  });
  return {
    progress,
    show(stage = 'shaders') {
      progress.reset();
      progress.begin(stage);
      root?.classList.remove('done');
      visible = true;
    },
    hide() {
      progress.finish();
      root?.classList.add('done');
      visible = false;
    },
    get visible() {
      return visible;
    },
  };
}
