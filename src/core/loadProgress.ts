/**
 * Loading progress for a game's first load (and later re-warms): named, weighted stages that each report a fraction
 * (and an optional detail such as "12.4 / 40.1 MB" or "180 / 502"), folded into one overall 0..1 value for a bar.
 *
 *   const load = new LoadProgress([
 *     { id: 'assets', label: 'Downloading assets', weight: 3 },
 *     { id: 'world', label: 'Building the city', weight: 1 },
 *     { id: 'shaders', label: 'Compiling shaders', weight: 6 },
 *   ]);
 *   load.onChange((s) => { bar.style.width = `${s.fraction * 100}%`; label.textContent = s.text; });
 *   const untrack = trackFetchProgress(load, 'assets', (url) => /\.glb|\.png/.test(url));
 *   …
 *   load.begin('world'); buildCity(); await yieldToPaint();
 *   await pipeline.prewarm({ onProgress: (done, total) => load.set('shaders', done / total, `${done} / ${total}`) });
 *   load.finish();
 *
 * It holds no DOM: the game draws it (see Curbside's `loader.ts`). Synchronous work between two `await
 * yieldToPaint()` calls cannot repaint the bar: split long steps and yield between them.
 */

export interface LoadStage {
  id: string;
  label: string;
  /** Share of the bar (relative to the other stages). Default 1. */
  weight?: number;
}

export interface LoadProgressState {
  /** Overall 0..1. */
  fraction: number;
  /** The current stage (the latest begun, unfinished one), or null when done. */
  stage: string | null;
  /** Its label plus detail, e.g. "Compiling shaders 120 / 502". */
  text: string;
  done: boolean;
}

interface StageState {
  id: string;
  label: string;
  weight: number;
  fraction: number;
  detail: string;
  begun: boolean;
}

export class LoadProgress {
  private readonly stages: StageState[];
  private readonly listeners: ((s: LoadProgressState) => void)[] = [];
  private current: StageState | null = null;
  private finished = false;

  constructor(stages: readonly LoadStage[]) {
    this.stages = stages.map((s) => ({ id: s.id, label: s.label, weight: Math.max(0, s.weight ?? 1), fraction: 0, detail: '', begun: false }));
  }

  /** Listen to every change (called once immediately). Returns an unsubscribe function. */
  onChange(fn: (s: LoadProgressState) => void): () => void {
    this.listeners.push(fn);
    fn(this.state);
    return () => {
      const i = this.listeners.indexOf(fn);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  /** Start a stage (stages before it in the list are completed). Unknown ids are ignored. */
  begin(id: string, detail = ''): void {
    const s = this.find(id);
    if (!s) return;
    for (const o of this.stages) {
      if (o === s) break;
      o.fraction = 1;
    }
    s.begun = true;
    s.detail = detail;
    this.current = s;
    this.finished = false;
    this.emit();
  }

  /** Report a stage's progress (0..1; never goes backwards) and an optional detail. Begins it if needed. */
  set(id: string, fraction: number, detail?: string): void {
    const s = this.find(id);
    if (!s) return;
    s.begun = true;
    // A background stage (downloads) reporting while a later one runs does not take the label back.
    if (!this.current || this.stages.indexOf(s) >= this.stages.indexOf(this.current)) this.current = s;
    s.fraction = Math.max(s.fraction, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
    if (detail !== undefined) s.detail = detail;
    this.emit();
  }

  /** Complete a stage. */
  complete(id: string): void {
    this.set(id, 1);
  }

  /** Everything done. */
  finish(): void {
    for (const s of this.stages) s.fraction = 1;
    this.current = null;
    this.finished = true;
    this.emit();
  }

  /** Back to zero (e.g. before a re-warm after a quality change), keeping the stages. */
  reset(): void {
    for (const s of this.stages) {
      s.fraction = 0;
      s.detail = '';
      s.begun = false;
    }
    this.current = null;
    this.finished = false;
    this.emit();
  }

  get state(): LoadProgressState {
    let total = 0;
    let got = 0;
    for (const s of this.stages) {
      total += s.weight;
      got += s.weight * s.fraction;
    }
    const cur = this.current;
    return {
      fraction: this.finished ? 1 : total > 0 ? got / total : 0,
      stage: this.finished ? null : cur?.id ?? null,
      text: this.finished ? 'Ready' : cur ? (cur.detail ? `${cur.label} ${cur.detail}` : cur.label) : '',
      done: this.finished,
    };
  }

  private find(id: string): StageState | undefined {
    return this.stages.find((s) => s.id === id);
  }

  private emit(): void {
    if (this.listeners.length === 0) return;
    const st = this.state;
    for (const fn of this.listeners) fn(st);
  }
}

/**
 * Resolve after the browser has had a chance to paint (a rAF, then a task), so a progress bar updated before a long
 * synchronous step shows. Falls back to a plain task outside a page (or in a hidden tab, where rAF is paused).
 */
export function yieldToPaint(): Promise<void> {
  return new Promise((resolve) => {
    const raf = typeof requestAnimationFrame === 'function' && typeof document !== 'undefined' && document.visibilityState !== 'hidden';
    if (!raf) {
      setTimeout(resolve, 0);
      return;
    }
    // A hidden tab may never fire the rAF: the timeout makes sure the load still proceeds.
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      setTimeout(resolve, 0);
    };
    requestAnimationFrame(go);
    setTimeout(go, 100);
  });
}

/**
 * Count the bytes of `fetch` responses whose URL passes `filter` (three's loaders use `fetch`) into stage `stageId`
 * of `progress` as "x.x / y.y MB". The total grows as requests start (a response without `Content-Length` adds its
 * size once done). Returns a function that restores `fetch` (call it once the downloads are done).
 */
export function trackFetchProgress(progress: LoadProgress, stageId: string, filter: (url: string) => boolean = () => true): () => void {
  const g = globalThis as { fetch?: typeof fetch };
  const orig = g.fetch;
  if (!orig || typeof Response === 'undefined' || typeof ReadableStream === 'undefined') return () => {};
  let total = 0;
  let loaded = 0;
  let active = true;
  const mb = (n: number) => (n / 1048576).toFixed(1);
  const report = () => {
    if (active) progress.set(stageId, total > 0 ? loaded / total : 0, `${mb(loaded)} / ${mb(total)} MB`);
  };
  const wrapped = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const res = await orig(input, init);
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!active || !res.ok || !res.body || !filter(url)) return res;
    const len = Number(res.headers.get('Content-Length') ?? 0);
    // A compressed response's Content-Length counts compressed bytes while the stream yields decoded ones.
    const encoded = !!res.headers.get('Content-Encoding') && res.headers.get('Content-Encoding') !== 'identity';
    const known = len > 0 && !encoded ? len : 0;
    total += known;
    report();
    const reader = res.body.getReader();
    let got = 0;
    const stream = new ReadableStream<Uint8Array>({
      async pull(ctrl) {
        const { done, value } = await reader.read();
        if (done) {
          if (!known) total += got;
          else if (got > known) total += got - known;
          report();
          ctrl.close();
          return;
        }
        got += value.byteLength;
        loaded += value.byteLength;
        report();
        ctrl.enqueue(value);
      },
      cancel(reason) {
        return reader.cancel(reason);
      },
    });
    return new Response(stream, { status: res.status, statusText: res.statusText, headers: res.headers });
  };
  g.fetch = wrapped as typeof fetch;
  return () => {
    if (!active) return;
    active = false;
    if (g.fetch === wrapped) g.fetch = orig;
  };
}
