/**
 * No shader is compiled on the road. On an iPhone nothing is shown while one compiles, up to two seconds each, and a
 * drive from the City to Port Sterling met 24 the City hasn't. They are all in a book
 * (`examples/public/assets/curbside/shaders/<tier>.json`, written by `scripts/curbside-shader-book.mjs`), which is
 * compiled without any town being there (`src/webgpu/core/shaderBook.ts`):
 *
 *  1. behind the loading screen, from the moment there is a GPU, while the town is still being downloaded and built: the
 *     few the first road's other end adds, for those who drive off at once; then this town's own; then those of the other
 *     towns its roads lead to, for as long as it is still loading anyway;
 *  2. what is left of those, and then the towns behind them, one at a time in a calm moment (`calmMoment.ts`): the title, the pause
 *     menu, the map, standing about for a while, and nobody touching the screen.
 *
 * A town that is reached all the same before its shaders are there compiles them as before (`nextPlace.ts`). A book
 * that no longer fits the game (few of this town's pages were of use to it) is put away after the first town.
 */
import type * as THREE from 'three/webgpu';
import { ShaderAhead, type ShaderBook } from '../../src/webgpu/core/shaderBook';
import type { WorldId } from './crossing';
import { placeFor } from './places';
import { linksOf } from './travel/links';

/** The tiers a book has been written for. */
export const BOOKS: readonly string[] = ['phone'];
/** At once behind the loading screen, where nobody looks. */
const TOGETHER = 6;
/** Nobody has touched anything for this long, ms... */
const QUIET_MS = 1500;
/** ...at the title for longer: whoever wants to play taps soon, and a compile would keep that tap waiting. */
const QUIET_TITLE_MS = 4000;
/** ...and between two compiles the page answers for this long, ms. */
const REST_MS = 400;
/** Of this town's own pages at least this share must have been asked for by the town: else the book is an old one. */
const FITS = 0.6;

/** `map`, then the towns its roads lead to (the first road's before the others), then those behind them. */
export function nearestFirst(map: string): string[] {
  const out = [map], first = firstRoad(map);
  if (first) out.push(first);
  for (let i = 0; i < out.length; i++) for (const { to } of linksOf(out[i] as WorldId)) if (!out.includes(to)) out.push(to);
  return out;
}

/** Where the first road leads for somebody who has just begun: where the place says its first jobs go, else the first of its roads. */
export function firstRoad(map: string): string | undefined {
  const place = placeFor(map); // a town nobody knows goes by the City's ways, but has none of its roads
  return (place.id === map ? place.firstRoadTo : undefined) ?? linksOf(map as WorldId)[0]?.to;
}

export interface RoadShadersDeps {
  fetch(url: string): Promise<ShaderBook | null>;
  now(): number;
  /** Outside any session's own timers. */
  later(fn: () => void, ms: number): void;
}

export interface RoadShadersBeginOptions {
  /** Small non-overlapping batches (phones / `holdBehind`), waiting for each batch and respecting {@link RoadShaders.hold}. */
  readonly paced?: boolean;
  /** Pipelines compiled at once per batch (defaults to `1` when `paced`, else `TOGETHER`). */
  readonly batchSize?: number;
  /** Optional wait for queued GPU work before starting each paced batch. */
  readonly waitGpu?: () => Promise<void>;
}

export class RoadShaders {
  private book: Promise<ShaderBook | null> | null = null;
  private ahead: ShaderAhead | null = null;
  private loading = true;
  private touched = 0;
  private own = 0;
  private holds = 0;
  private inFlight: Promise<unknown> | null = null;
  private wakeWaiters: (() => void)[] = [];
  /** For the session report and the probes. */
  readonly told = { loading: 0, idle: 0, level: '', fits: 1, near: -1, left: -1 };

  constructor(private readonly d: RoadShadersDeps) {}

  /** The page is opening: the download can begin before there is a GPU to compile with. */
  open(tier: string): void {
    if (!BOOKS.includes(tier)) return;
    this.book ??= this.d.fetch(`shaders/${tier}.json`).catch(() => null);
  }

  /** Pause new shader-book compiles and wait for any in-flight batch (or idle compile) to settle. */
  async hold(): Promise<void> {
    this.holds++;
    while (this.inFlight) {
      await this.inFlight;
    }
  }

  /** Resume shader-book compiles after a matching {@link hold}. */
  release(): void {
    if (this.holds > 0) this.holds--;
    if (this.holds === 0 && this.wakeWaiters.length) {
      const waiters = this.wakeWaiters.splice(0);
      for (const w of waiters) w();
    }
  }

  private waitUnhold(): Promise<void> {
    if (this.holds === 0 || !this.loading) return Promise.resolve();
    return new Promise<void>((resolve) => {
      this.wakeWaiters.push(resolve);
    });
  }

  /** There is a GPU: what the first road adds, this town's shaders, and while it goes on loading its other neighbours'. */
  async begin(renderer: THREE.WebGPURenderer, map: string, opts?: RoadShadersBeginOptions): Promise<void> {
    const book = await this.book;
    if (!book || !(map in book.levels)) return;
    const ahead = (this.ahead = ShaderAhead.of(renderer, book));
    if (!ahead) return;
    this.told.level = map;
    const first = firstRoad(map), near = nearestFirst(map).slice(0, 1 + linksOf(map as WorldId).length);
    if (opts?.paced) {
      const batchSize = Math.max(1, opts.batchSize ?? 1);
      while (this.loading) {
        if (this.holds > 0) {
          await this.waitUnhold();
          continue;
        }
        if (opts.waitGpu) {
          await opts.waitGpu();
          if (!this.loading || this.holds > 0) continue;
        }
        const batch: Promise<void>[] = [];
        let ownInBatch = 0;
        for (let i = 0; i < batchSize && this.loading; i++) {
          const road = first ? ahead.next([first], map) : null;
          const own = road ? null : ahead.next([map]);
          const p = road ?? own ?? ahead.next(near);
          if (!p) break;
          if (own) ownInBatch++;
          batch.push(p);
        }
        if (!batch.length) break;
        const settled = Promise.all(batch).then(() => undefined);
        this.inFlight = settled;
        await settled;
        if (this.inFlight === settled) this.inFlight = null;
        this.own += ownInBatch;
      }
      this.told.loading = ahead.made;
      return;
    }
    const row = async (): Promise<void> => {
      while (this.loading) {
        const road = first ? ahead.next([first], map) : null, own = road ? null : ahead.next([map]), p = road ?? own ?? ahead.next(near);
        if (!p) return;
        await p;
        if (own) this.own++;
      }
    };
    const all = Promise.all(Array.from({ length: opts?.batchSize ?? TOGETHER }, row)).then(() => undefined);
    this.inFlight = all;
    await all;
    if (this.inFlight === all) this.inFlight = null;
    this.told.loading = ahead.made;
  }

  /** The town is about to be shown: nothing more is begun until {@link idle} finds a moment. */
  loaded(): void {
    this.loading = false;
    if (this.wakeWaiters.length) {
      const waiters = this.wakeWaiters.splice(0);
      for (const w of waiters) w();
    }
  }

  /** Somebody touched something. */
  touch(): void {
    this.touched = this.d.now();
  }

  /** From here on, whenever nothing moves (`still`) in the town they are in (`map`), also at the title (`title`). */
  idle(map: () => string | null, still: () => boolean, title: () => boolean = () => false): void {
    this.touched = this.d.now();
    this.loaded();
    const { ahead } = this;
    if (!ahead) return;
    this.told.fits = this.own ? ahead.taken / this.own : 1;
    if (this.told.fits < FITS) {
      console.info(`[Curbside] the shader book is an old one: ${ahead.taken} of its ${this.own} for this town were of use`);
      this.close();
      return;
    }
    const look = async (): Promise<void> => {
      const at = map();
      if (!this.ahead) return;
      if (at && this.holds === 0 && still() && this.d.now() - this.touched >= (title() ? QUIET_TITLE_MS : QUIET_MS)) {
        const p = ahead.next(nearestFirst(at));
        if (!p) {
          this.count(ahead, at);
          return this.close();
        }
        const settled = p.then(() => undefined);
        this.inFlight = settled;
        await settled;
        if (this.inFlight === settled) this.inFlight = null;
        this.told.idle++;
        this.count(ahead, at);
      }
      this.d.later(() => void look(), REST_MS);
    };
    this.d.later(() => void look(), REST_MS);
  }

  /** What is still to come: of the towns next to `map`, and in all. */
  private count(ahead: ShaderAhead, map: string): void {
    const all = nearestFirst(map);
    this.told.near = ahead.left(all.slice(0, 1 + linksOf(map as WorldId).length));
    this.told.left = ahead.left(all);
  }

  /** All of it is compiled, or of no use: its text can go. */
  private close(): void {
    this.ahead = null;
    this.book = null;
  }
}
