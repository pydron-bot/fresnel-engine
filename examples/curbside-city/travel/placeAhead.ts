/**
 * Which place is being got ready behind the running one, and when it is begun, put aside, gone on with and let go
 * (`main.ts` makes the place itself, `nextPlace.ts`; the crossing says where the player is going, `RoadAhead`). There
 * is room for two places, not for what is left of a third: the next one is begun once the last one let go is freed.
 */
import type { FreedWorld } from '../../../src/webgpu';
import type { WorldId } from '../crossing';
import type { Need } from './stretch';

/** `put aside` is told again only this long after the last time, ms: a session report keeps 200 events. */
const TELL_EVERY = 30_000;
/**
 * Far from every road out for this long, ms, and it is let go. Not at once: in the country the way round the lake leads
 * out of reach of the only road out and back, and each time it was thrown away and built again.
 */
export const KEPT_FOR = 180_000;

/** What it needs of a `NextPlace`. */
export interface PlaceToBe {
  readonly map: WorldId;
  readonly state: 'preparing' | 'ready' | 'failed' | 'dropped';
  readonly ready: boolean;
  readonly done: Promise<void>;
  readonly pacer: { readonly holding: boolean };
  hurry(need: Need): void;
  rest(): void;
  drop(): FreedWorld | null;
  drop(pace: () => Promise<unknown>): Promise<FreedWorld> | null;
}

export interface PlaceAheadDeps<P extends PlaceToBe> {
  /** Is there memory for one more place as things are? */
  room(): boolean;
  /** `byRoad`: they will come in by road (else from the menu). */
  make(to: WorldId, byRoad: boolean): P;
  /** Its page is no longer needed. */
  left(): void;
  /** What a place let go of made is freed at this pace. */
  pacer(): { next(): Promise<unknown>; settle(): void; hurry(share: number, maxMs?: number): void };
  /** For the session report. */
  note(text: string): void;
  freed(f: FreedWorld): void;
}

export class PlaceAhead<P extends PlaceToBe> {
  place: P | null = null;
  /** Couldn't be got ready on the way: the old way goes there. */
  private readonly failed = new Set<WorldId>();
  /** What a place let go of made, or the place they have just left, is still being freed. */
  private leaving: { done: Promise<unknown>; pacer: { hurry(share: number, maxMs?: number): void } } | null = null;
  private toldAside = -Infinity;
  private aside = false;
  /** Since when they have been far from every road out, ms. */
  private awaySince: number | null = null;

  constructor(private readonly d: PlaceAheadDeps<P>, private readonly now = () => performance.now()) {}

  /** Could `to` be begun now? */
  can(to: WorldId): boolean {
    return !this.leaving && !this.failed.has(to) && this.d.room();
  }

  begin(to: WorldId, byRoad = true): P {
    const place = (this.place = this.d.make(to, byRoad));
    this.toldAside = -Infinity;
    this.aside = false;
    this.awaySince = null;
    this.d.note(`${to}: getting ready`);
    void place.done.then(() => {
      if (place.state === 'dropped') return;
      if (this.place === place) this.d.note(`${to}: ${place.state}`);
      if (place.state !== 'failed') return;
      this.failed.add(to);
      if (this.place === place) this.place = null;
      this.d.left();
    });
    return place;
  }

  /** Start on `to`, or keep at it; whatever else was being got ready is let go. */
  prepare(to: WorldId, need: Need): void {
    if (this.place && this.place.map !== to) this.letGo();
    if (!this.place && this.can(to)) this.begin(to);
    const { place } = this;
    if (!place) return;
    if (this.aside && !place.ready) this.d.note(`${to}: goes on`);
    this.aside = false;
    this.awaySince = null;
    place.hurry(need);
  }

  /** They aren't going there just now: what is done stays, and costs nothing until {@link prepare} asks again. */
  rest(): void {
    this.awaySince = null;
    this.putAside();
  }

  /** They are far from every road out: put aside, and let go once that has lasted ({@link KEPT_FOR}). */
  away(): void {
    if (!this.place) return;
    this.awaySince ??= this.now();
    if (this.now() - this.awaySince >= KEPT_FOR) this.letGo();
    else this.putAside();
  }

  private putAside(): void {
    const { place } = this;
    if (!place || place.pacer.holding) return;
    place.rest();
    if (place.ready || this.now() - this.toldAside < TELL_EVERY) return;
    this.toldAside = this.now();
    this.aside = true;
    this.d.note(`${place.map}: put aside`);
  }

  state(to: WorldId): 'closed' | 'preparing' | 'ready' {
    const { place } = this;
    if (place?.map === to) return place.ready ? 'ready' : place.state === 'preparing' ? 'preparing' : 'closed';
    // (Room is counted once what is being freed is gone: a road that shuts for that long would open again.)
    if (this.leaving && !this.failed.has(to)) return 'preparing';
    return this.can(to) ? 'preparing' : 'closed';
  }

  /** It is on screen from here, and no longer this one's. */
  taken(): void {
    this.place = null;
  }

  /** The place being got ready isn't needed: freed a little each frame, or `atOnce` where nothing is being played. */
  letGo(atOnce = false): void {
    const { place, d } = this;
    if (!place) return;
    this.place = null;
    d.note(`${place.map}: let go`);
    if (atOnce) {
      const freed = place.drop();
      d.left();
      if (freed) d.freed(freed);
      return;
    }
    const pacer = d.pacer(), freeing = place.drop(() => pacer.next());
    d.left();
    if (!freeing) return;
    const over = {
      pacer,
      done: freeing.then((f) => d.freed(f)).catch((e) => console.warn('[Curbside] the next place let go, but not all of it freed:', e)).finally(() => {
        pacer.settle();
        if (this.leaving === over) this.leaving = null;
      }),
    };
    this.leaving = over;
  }

  /**
   * The place they have come from is being freed (`done`, at `pacer`'s pace): nothing is begun until it has gone. A
   * phone closed the game with the last town, this one and the next in its memory at once.
   */
  behind(done: Promise<unknown>, pacer: { hurry(share: number, maxMs?: number): void }): void {
    const before = this.leaving?.done;
    const over = {
      pacer,
      done: Promise.all([done, before]).catch(() => {}).finally(() => {
        if (this.leaving === over) this.leaving = null;
      }),
    };
    this.leaving = over;
  }

  /** Whatever was let go is freed: soon, as somebody waits. */
  async cleared(): Promise<void> {
    this.leaving?.pacer.hurry(1, 24);
    await this.leaving?.done;
  }
}
