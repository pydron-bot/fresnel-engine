/**
 * No shader is compiled on the road. On an iPhone nothing is shown while one compiles, up to two seconds each, and a
 * drive from the City to Port Sterling met 24 the City hasn't. They are all in a book
 * (`examples/public/assets/curbside/shaders/<tier>.json`, written by `scripts/curbside-shader-book.mjs`), which is
 * compiled without any town being there (`src/webgpu/core/shaderBook.ts`):
 *
 *  1. behind the loading screen, from the moment there is a GPU, while the town is still being downloaded and built: this
 *     town's own; then the few the first road's other end adds; then those of the other towns its roads lead to. While the
 *     town warms up only its own, beside the warm-up: a browser that has never met them takes minutes over them otherwise.
 *     Before the town is shown the first road's are waited for, and the others where they come fast ({@link RoadShaders.finish});
 *  2. what is left of those, and then the towns behind them, one at a time in a calm moment (`calmMoment.ts`): the title, the pause
 *     menu, the map, or nobody near the screen: standing still and nothing touched for twenty seconds.
 *
 * On a phone each is made in a worker first (`src/webgpu/core/shaderBeside.ts`). Where that has been seen to spare the page,
 * the road's shaders are not waited for behind the loading screen, and 2 happens in the street as well, while they drive.
 *
 * A town that is reached all the same before its shaders are there compiles them as before (`nextPlace.ts`). A book
 * that no longer fits the game (few of this town's pages were of use to it) is put away after the first town.
 */
import type * as THREE from 'three/webgpu';
import { ShaderAhead, type ShaderBook } from '../../src/webgpu/core/shaderBook';
import type { ShaderBeside } from '../../src/webgpu/core/shaderBeside';
import { sharedPipelinesOf } from '../../src/webgpu/core/sharedPipelines';
import type { WorldId } from './crossing';
import { placeFor } from './places';
import { linksOf } from './travel/links';

/** The tiers a book has been written for. */
export const BOOKS: readonly string[] = ['phone'];
/** At once behind the loading screen, where nobody looks. */
const TOGETHER = 6;
/** Nobody has touched anything for this long, ms, in a menu that is open... */
export const QUIET_MS = 1500;
/** ...at the title, where whoever wants to play taps soon, and a compile would keep that tap waiting... */
export const QUIET_TITLE_MS = 4000;
/** ...and in the street, which they are looking at. */
export const QUIET_STREET_MS = 20_000;
/** Between two compiles the page answers for this long, ms. */
const REST_MS = 400;
/** Behind the loading screen the first road's shaders are waited for this long, ms... */
const ROAD_MS = 12_000;
/** ...the other neighbours' this long... */
const NEAR_MS = 3000;
/** ...and only where one takes no longer than this, ms: the browser has met them before. */
const FAST_MS = 250;
const LOOK_MS = 50;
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
  /** Compiled at once (default {@link TOGETHER}). */
  readonly together?: number;
  /** Makes them in a worker first, where the page gains by it. */
  readonly beside?: ShaderBeside;
  /** Waited for before each: the graphics may be busy. */
  readonly waitGpu?: () => Promise<void>;
}

export class RoadShaders {
  private book: Promise<ShaderBook | null> | null = null;
  private ahead: ShaderAhead | null = null;
  private beside: ShaderBeside | null = null;
  private loading = true;
  private touched = 0;
  private own = 0;
  private holds = 0;
  /** Only what this town itself needs: its warm-up is waiting for it. */
  private warming = false;
  private near: string[] = [];
  private rows: Promise<unknown> | null = null;
  /** How long the last few took, ms. */
  private readonly took: number[] = [];
  private readonly inFlight = new Set<Promise<void>>();
  private wakeWaiters: (() => void)[] = [];
  /** For the session report and the probes. */
  readonly told = { loading: 0, idle: 0, level: '', fits: 1, near: -1, left: -1, beside: null as ShaderBeside['told'] | null };

  constructor(private readonly d: RoadShadersDeps) {}

  /** The page is opening: the download can begin before there is a GPU to compile with. */
  open(tier: string): void {
    if (!BOOKS.includes(tier)) return;
    this.book ??= this.d.fetch(`shaders/${tier}.json`).catch(() => null);
  }

  /** Nothing new is begun until {@link release}; resolves when what is under way is done. */
  async hold(): Promise<void> {
    this.holds++;
    while (this.inFlight.size) await Promise.all(this.inFlight);
  }

  /** The end of one {@link hold}. */
  release(): void {
    if (this.holds > 0) this.holds--;
    if (this.holds === 0) this.wake();
  }

  private wake(): void {
    for (const w of this.wakeWaiters.splice(0)) w();
  }

  private woken(): Promise<void> {
    return new Promise<void>((resolve) => this.wakeWaiters.push(resolve));
  }

  private async follow(p: Promise<void>): Promise<void> {
    const since = this.d.now();
    this.inFlight.add(p);
    await p;
    this.inFlight.delete(p);
    this.took.push(this.d.now() - since);
    if (this.took.length > TOGETHER) this.took.shift();
  }

  /** There is a GPU: this town's shaders, what the first road adds, and while it goes on loading its other neighbours'. */
  async begin(renderer: THREE.WebGPURenderer, map: string, opts: RoadShadersBeginOptions = {}): Promise<void> {
    if (opts.beside) {
      sharedPipelinesOf(renderer)?.useBeside((this.beside = opts.beside));
      this.told.beside = opts.beside.told;
    }
    const book = await this.book;
    if (!book || !(map in book.levels)) return;
    const ahead = (this.ahead = ShaderAhead.of(renderer, book));
    if (!ahead) return;
    this.told.level = map;
    this.near = nearestFirst(map).slice(0, 1 + linksOf(map as WorldId).length);
    const row = async (): Promise<void> => {
      while (this.loading) {
        if (this.holds > 0) {
          await this.woken();
          continue;
        }
        if (opts.waitGpu) {
          await opts.waitGpu();
          if (!this.loading || this.holds > 0) continue;
        }
        const own = ahead.next([map]), p = own ?? (this.warming ? null : ahead.next(this.near));
        if (p) {
          await this.follow(p);
          if (own) this.own++;
        } else if (this.warming) await this.woken();
        else return;
      }
    };
    this.rows = Promise.all(Array.from({ length: opts.together ?? TOGETHER }, row));
    await this.rows;
    this.told.loading = ahead.made;
  }

  /** While the town's own materials are warmed up (`on`), nothing but its own shaders: those of other towns would only be in the way. */
  warm(on: boolean): void {
    this.warming = on;
    if (!on) this.wake();
  }

  /**
   * The town is ready and still behind the loading screen: the first road's shaders are waited for ({@link ROAD_MS} at
   * most), and the other neighbours' where they come fast. A browser that has met them before makes them all in a
   * second or two; one that hasn't would stand still for each of them on the road.
   */
  async finish(): Promise<void> {
    const { ahead } = this;
    if (ahead && this.rows && this.loading) {
      let over = false;
      void this.rows.then(() => (over = true));
      const since = this.d.now(), road = this.near.slice(0, 2);
      for (;;) {
        await new Promise<void>((resolve) => this.d.later(resolve, LOOK_MS));
        if (over) break;
        const waited = this.d.now() - since;
        if (waited >= ROAD_MS) break;
        if (ahead.left(this.beside?.proven ? road.slice(0, 1) : road)) continue;
        const each = this.took.reduce((a, b) => a + b, 0) / Math.max(1, this.took.length);
        if (waited >= NEAR_MS || each > FAST_MS || this.beside?.proven) break;
      }
    }
    this.loaded();
  }

  /** The town is about to be shown: nothing more is begun until {@link idle} finds a moment. */
  loaded(): void {
    this.loading = false;
    if (this.ahead) this.told.loading = this.ahead.made;
    this.wake();
  }

  /** Somebody touched something. */
  touch(): void {
    this.touched = this.d.now();
  }

  /** From here on, whenever nothing moves (`still`) in the town they are in (`map`) and nobody has touched anything for `quiet` ms. */
  idle(map: () => string | null, still: () => boolean, quiet: () => number = () => QUIET_MS): void {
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
      if (at && this.holds === 0 && (this.beside?.proven || (still() && this.d.now() - this.touched >= quiet()))) {
        const p = ahead.next(nearestFirst(at));
        if (!p) {
          this.count(ahead, at);
          return this.close();
        }
        await this.follow(p);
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
