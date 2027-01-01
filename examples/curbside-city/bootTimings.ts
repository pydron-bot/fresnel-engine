/**
 * Where a map's boot spends its time: one line per step, from the session's start (or, for a map switch, from the
 * moment the old map was asked to go), logged as one table when the map is playable and kept on
 * `window.curbsideBootTimings` (the last few boots) for probes (`scripts/crossing-probe.mjs`).
 *
 * Steps run one after another (`lap`: the time since the last lap) except the asset downloads, which run alongside
 * the world build (`span`: its own start and end, not counted in the laps).
 */
import { moments } from './lastMoments';

export interface BootStep {
  /** The step's name (`world: traffic`, `asset: vehicles.glb`). */
  step: string;
  /** How long it took, ms. */
  ms: number;
  /** When it ended, ms from the boot's start. */
  at: number;
  /** Ran alongside the laps (a download, a parse): not part of their sum. */
  parallel?: boolean;
}

export interface BootRecord {
  map: string;
  /** `ahead`: got ready behind the map being played (its times are stretched over that map's frames). */
  how: 'first' | 'crossing' | 'switch' | 'ahead';
  steps: BootStep[];
  /** From the start to playable, ms. */
  total: number;
  /** Anything else worth keeping (pipelines compiled, taken up from the last map). */
  notes: Record<string, number | string>;
}

const KEEP = 8;

export class BootTimer {
  private readonly t0: number;
  private last: number;
  readonly record: BootRecord;
  /** Told of each lap and each {@link did} (`travel/nextPlace.ts` counts by the name). */
  onDone: ((what: string) => void) | null = null;

  /** How far along the warm-up is, 0..1 (0: it hasn't begun). */
  warmed = 0;

  /** The laps so far. */
  get laps(): number {
    return this.record.steps.reduce((n, s) => n + (s.parallel ? 0 : 1), 0);
  }

  constructor(map: string, how: BootRecord['how'], start = performance.now()) {
    this.t0 = start;
    this.last = start;
    this.record = { map, how, steps: [], total: 0, notes: {} };
    // The boot in progress, for a probe to see where one stuck.
    (window as unknown as { curbsideBootPending?: BootRecord }).curbsideBootPending = this.record;
  }

  /** ms since the boot started. */
  now(): number {
    return performance.now() - this.t0;
  }

  /** The step that just ended: everything since the last lap. */
  lap(step: string): void {
    const t = performance.now();
    this.record.steps.push({ step, ms: t - this.last, at: t - this.t0 });
    this.last = t;
    // (Ready behind the town being played, it is still that town that is played.)
    if (this.record.how !== 'ahead') moments.doing(`${this.record.how}, after ${step}`, this.record.map);
    this.onDone?.(step);
  }

  /** A smaller piece of work just done, for whoever counts them: no line in the record. */
  did(what: string): void {
    this.onDone?.(what);
  }

  /** Time `p` as a step that runs alongside the laps (from now until it settles). */
  span<T>(step: string, p: Promise<T>): Promise<T> {
    const start = performance.now();
    if (this.record.how !== 'ahead') moments.doing(`${this.record.how}, ${step} begun`, this.record.map);
    const done = (): void => {
      const t = performance.now();
      this.record.steps.push({ step, ms: t - start, at: t - this.t0, parallel: true });
    };
    p.then(done, done);
    return p;
  }

  /** A step measured elsewhere (the prewarm's own build / compile split). */
  add(step: string, ms: number, parallel = true): void {
    this.record.steps.push({ step, ms, at: this.now(), parallel });
  }

  note(key: string, value: number | string): void {
    this.record.notes[key] = value;
  }

  /** The boot is done: log it and keep it. */
  finish(): BootRecord {
    this.record.total = this.now();
    const r = this.record;
    const rows = r.steps.map((s) => ({ step: s.step, ms: Math.round(s.ms), at: Math.round(s.at), parallel: s.parallel ? 'yes' : '' }));
    console.info(`[Curbside] boot ${r.map} (${r.how}): ${r.total.toFixed(0)} ms`, r.notes);
    console.table?.(rows);
    const w = window as unknown as { curbsideBootTimings?: BootRecord[] };
    (w.curbsideBootTimings ??= []).push(r);
    if (w.curbsideBootTimings.length > KEEP) w.curbsideBootTimings.shift();
    return r;
  }
}

/** What the shader book did for this page (`roadShaders.ts`), as `window.curbsidePage` tells it. */
interface BookTold { loading: number; idle: number; fits: number; near: number; left: number; beside?: { made: number; longestHereMs: number; off: string } | null }

/**
 * One line for the session report: how long the first start took, on what, and whether the shader book was of use.
 * `fits` far below 1 means the book is an old one, and shaders are compiled on the road.
 */
export function startReport(page: { curbsideBootTimings?: BootRecord[]; curbsidePage?: { roadShaders: BookTold | null } } = window as never): string {
  const first = page.curbsideBootTimings?.find((r) => r.how === 'first');
  const s = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
  const out: string[] = [];
  if (first) {
    const longest = (parallel: boolean): string => first.steps.filter((x) => !!x.parallel === parallel)
      .sort((a, b) => b.ms - a.ms).slice(0, 5).map((x) => `${x.step} ${s(x.ms)}`).join(', ');
    out.push(`${first.map} ready after ${s(first.total)}`, `longest steps: ${longest(false)}`, `beside them: ${longest(true)}`);
    const why = typeof first.notes.backendWhy === 'string' ? first.notes.backendWhy : '';
    if (why.includes('after a stop')) out.push(why);
  } else out.push('not over');
  const book = page.curbsidePage?.roadShaders;
  if (book) out.push(`shader book: fits ${Math.round(book.fits * 100)} %, ${book.loading} while loading, ${book.idle} at rest, ${book.near} left for the towns next door, ${book.left} in all`);
  if (book?.beside) out.push(`beside the page: ${book.beside.made} shaders, then at most ${book.beside.longestHereMs} ms on it${book.beside.off ? `, given up (${book.beside.off})` : ''}`);
  return out.join(' · ');
}
