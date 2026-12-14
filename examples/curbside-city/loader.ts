/**
 * Curbside's loading overlay (`#cs-loader` in index.html, shown by the HTML/CSS before any JS runs) driven by the
 * engine's `LoadProgress`. Stages: the map, the renderer, the city build, the asset downloads (bytes), the shader
 * build and the parallel pipeline compile (N / M), then a warm-up frame. The overlay goes away only once the prewarm
 * is done, so the game is never shown frozen; it comes back for a re-warm after a quality-tier change.
 */
import { LoadProgress, type LoadProgressState } from '../../src/index';

export const CURBSIDE_LOAD_STAGES = [
  { id: 'map', label: 'Loading the map', weight: 0.5 },
  { id: 'renderer', label: 'Starting the renderer', weight: 0.5 },
  { id: 'world', label: 'Building the city', weight: 2 },
  { id: 'assets', label: 'Downloading assets', weight: 3 },
  { id: 'shaders', label: 'Building shaders', weight: 3 },
  { id: 'compile', label: 'Compiling pipelines', weight: 4 },
  { id: 'warm', label: 'Warming up', weight: 1 },
] as const;

export interface CurbsideLoader {
  readonly progress: LoadProgress;
  /** Show the overlay again (a re-warm after a tier change), from zero at `stage`. */
  show(stage?: string): void;
  /** Fade the overlay out. */
  hide(): void;
  readonly visible: boolean;
}

export function createCurbsideLoader(doc: Document = document): CurbsideLoader {
  const progress = new LoadProgress(CURBSIDE_LOAD_STAGES);
  const root = doc.getElementById('cs-loader');
  const fill = doc.getElementById('cs-loader-fill');
  const label = doc.getElementById('cs-loader-label');
  const pct = doc.getElementById('cs-loader-pct');
  let visible = !!root && !root.classList.contains('done');
  let shownText = '';
  let shownPct = -1;
  progress.onChange((s: LoadProgressState) => {
    // Only touch the DOM when what is shown changes (the compile stage reports once per pipeline).
    const p = Math.round(s.fraction * 100);
    if (p !== shownPct) {
      shownPct = p;
      if (fill) fill.style.width = `${Math.max(2, p)}%`;
      if (pct) pct.textContent = `${p}%`;
    }
    if (s.text && s.text !== shownText) {
      shownText = s.text;
      if (label) label.textContent = `${s.text}…`;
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
