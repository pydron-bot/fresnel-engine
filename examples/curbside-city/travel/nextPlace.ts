/**
 * The next place, got ready while the player is still on the way to it: a whole session of its map (`game.ts`),
 * booted on a page of its own (`standbyPage.ts`) and in a world of its own on the same renderer
 * (`GamePipeline.fork`), in slices between the frames of the one being played (`FramePacer`). When it is
 * {@link NextPlace.ready}, the page can put it on screen between two frames (`main.ts`); should they turn back,
 * {@link NextPlace.drop} lets it go.
 */
import { FramePacer, yieldToPaint } from '../../../src/index';
import type { FreedWorld, GamePipeline } from '../../../src/webgpu';
import { endMapAssets } from '../pageAssets';
import { BootTimer } from '../bootTimings';
import type { CurbsideHost, CurbsideSession } from '../game';
import type { StandbyPage } from '../standbyPage';
import type { Arrival } from './carry';
import type { Need } from './stretch';

/**
 * The part of each frame that goes to it: in the street, on the road out, near its end, and while they wait in the fog.
 * Little where they may turn off again; past that, what it saves in frames it costs in fog.
 */
const SHARE: Record<Need, number> = { street: 0.25, ahead: 0.4, soon: 0.55, now: 0.8 };
/**
 * ...and the most of it at once, ms. As long as the player drives in clear air no step is longer than 8 ms, however soon
 * the place is needed: a step longer than that is a frame missed. What it needs more of near the end it gets as share,
 * so in more frames and not in longer ones. In the fog nothing much moves, and the wait is what they notice.
 */
const MAX_MS: Record<Need, number> = { street: 6, ahead: 8, soon: 8, now: 24 };

/** A waiting place's sky is lit again after this much of the day, hours (about 5 degrees of the sun). */
const SKY_HOURS = 0.33;

/** A piece of the boot worth a line in its record, ms: longer than a frame lasts. */
const LONG_MS = 16;

/**
 * How far along a boot is ({@link NextPlace.progress}): each of its steps (`BootTimer.lap` in game.ts) before the
 * shaders is this much; where the shaders begin, and where the first draws do.
 */
const LAP = 1 / 45;
const SHADERS_FROM = 0.4;
const DRAWS_FROM = 0.7;
const NEARLY = 0.97;

/** With nothing being played it asks this often whether its sky is lit, ms. */
const LOOK_MS = 16;
/** ...and there is a frame for the picture over the page this often, ms. */
const PICTURE_MS = 100;

/** More than fit in a frame's few milliseconds, however small they are. */
const TURNS_A_SLICE = 2000;

/** What the page gives every session alike. */
export type PageServices = Pick<CurbsideHost, 'audio' | 'heard' | 'soundOpened' | 'radio' | 'road' | 'switchMap' | 'record' | 'picture'>;

export class NextPlace {
  readonly pacer: FramePacer;
  pipeline: GamePipeline | null = null;
  session: CurbsideSession | null = null;
  state: 'preparing' | 'ready' | 'failed' | 'dropped' = 'preparing';
  /** Settles when it is ready or never will be. */
  readonly done: Promise<void>;
  private readonly host: CurbsideHost;
  private readonly atLive: (() => void)[] = [];
  /** What a boot that is let go half done leaves outside its own page and world. */
  private readonly undo: (() => void)[] = [];
  private live = false;
  private readonly since = performance.now();
  private readonly timer: BootTimer;
  /** How long it took to get ready, ms (0: not yet). */
  readyInMs = 0;

  constructor(
    readonly map: string,
    /** How they would come in by road, as things are now; null from the menu. */
    private readonly arrival: (() => Arrival) | null,
    private readonly page: StandbyPage,
    search: string,
    playing: GamePipeline,
    services: PageServices,
    boot: (host: CurbsideHost) => Promise<CurbsideSession>,
    share = SHARE.street,
  ) {
    this.pacer = new FramePacer({ share, maxMs: MAX_MS.street, onStep: (ms) => this.stepDone(ms) });
    page.onEnter = () => this.pacer.begin();
    page.onLeave = () => this.pacer.pause();
    page.inTurn = (fn) => this.inTurn(fn);
    // (The renderer's, not a place's: every place's frames are counted in it.)
    this.perf = playing.perf;
    const timer = (this.timer = new BootTimer(map, 'ahead'));
    timer.onDone = (what) => this.did(what);
    // Let go of once it is forked: the session keeps this host, and with the last place's pipeline would keep that
    // place, whose host kept the one before it, and so on for every place they have been to.
    let source: GamePipeline | null = playing;
    const host: CurbsideHost = (this.host = {
      ...services,
      radio: this.whileLive(services.radio),
      road: { ...services.road, prepare: (to, need) => this.live && services.road.prepare(to, need), rest: () => this.live && services.road.rest(), forget: (far) => this.live && services.road.forget(far) },
      skipTitle: true,
      search,
      timer: () => timer,
      breathe: () => this.slice(),
      rest: (done) => {
        if (done) this.did(done);
        if (!this.pacer.hasTime) return this.slice();
        // (What follows is the session's, also where a promise brought it back here outside its page.)
        page.enter();
      },
      wait: (p) => page.wait(p),
      pace: (done) => this.pace(done),
      whenLive: (fn) => (this.live ? fn() : void this.atLive.push(fn)),
      ifLetGo: (undo) => void this.undo.push(undo),
      pipeline: (scene, camera, opts) => {
        const p = source!.fork(scene, camera, { bloomStrength: opts.bloomStrength, bloomThreshold: opts.bloomThreshold, toneMapNode: opts.toneMapNode, hdr: opts.hdr, deferredLightNode: opts.deferredLightNode, movers: opts.movers, onFatal: opts.onFatal, onLost: opts.onLost });
        source = null;
        this.pipeline = p;
        p.alone = this.isAlone;
        page.world = () => p.enterWorld();
        return Promise.resolve(p);
      },
    });
    this.done = this.run(host, boot, timer);
  }

  /** The frame that waits is drawn; on with the boot after it, in its own page. */
  private async slice(): Promise<void> {
    await this.page.wait(this.pacer.next());
  }

  /** A turn of the warm-up or the rehearsal, which says what it did with the last one. */
  private async pace(done?: string): Promise<number> {
    if (done) this.did(done);
    // A shader can't be compiled a piece at a time, and on some phones each takes a quarter of a second of the main
    // thread: not for someone who may yet turn off.
    if (this.street) await new Promise<void>((resolve) => (this.onTheRoad = resolve));
    return this.pacer.next();
  }
  /** They are only in the street that leads there. */
  private street = false;
  private onTheRoad: (() => void) | null = null;

  /**
   * What a promise of the session's brings back (a model unpacked, a picture decoded) runs at once while the step
   * under way has time, and otherwise when its turn comes: in the order they came, as many as fit in a frame.
   */
  private inTurn<T>(fn: () => T): T | Promise<T> {
    if (this.live || (this.turnHead >= this.turns.length && this.pacer.hasTime)) return this.arrived(fn);
    return new Promise<T>((resolve, reject) => {
      this.turns.push(() => {
        try {
          resolve(this.arrived(fn));
        } catch (e) {
          reject(e);
        }
      });
      if (!this.taking) void this.takeTurns();
    });
  }
  private turns: ((() => void) | undefined)[] = [];
  private turnHead = 0;
  private taking = false;

  /** Dequeue in O(1) amortized time, clearing drained slots so closures can be collected right away. */
  private nextTurn(): (() => void) | undefined {
    if (this.turnHead >= this.turns.length) return undefined;
    const fn = this.turns[this.turnHead];
    this.turns[this.turnHead++] = undefined;
    if (this.turnHead >= this.turns.length) {
      this.turns.length = 0;
      this.turnHead = 0;
    } else if (this.turnHead > 1024 && this.turnHead * 2 >= this.turns.length) {
      this.turns = this.turns.slice(this.turnHead);
      this.turnHead = 0;
    }
    return fn;
  }

  private async takeTurns(): Promise<void> {
    this.taking = true;
    try {
      while (this.turnHead < this.turns.length && !this.live && !this.gone) {
        const budget = await this.pacer.next();
        const start = performance.now();
        // The count ends a slice whose clock stands still, as in the picture check: turns can ask for more turns.
        let left = TURNS_A_SLICE;
        do {
          const fn = this.nextTurn();
          if (!fn) break;
          fn();
          await null;
          // Count dequeue, await-null microtask, and enter/leave overhead against the frame budget.
        } while (this.turnHead < this.turns.length && !this.live && !this.gone && this.pacer.hasTime && --left > 0 && performance.now() - start < budget);
      }
    } finally {
      this.taking = false;
    }
  }

  private arrived<T>(fn: () => T): T {
    this.tell(`after ${this.last}`);
    try {
      return fn();
    } finally {
      this.tell('what has arrived');
    }
  }

  /** What the code has just done, since it last said so in this step (or since the step began). */
  private did(what: string): void {
    this.tell(what);
    this.last = what;
  }

  private tell(what: string): void {
    const ms = this.pacer.spent, took = ms - this.told;
    this.count(what, took);
    if (took > this.longest.ms) {
      this.longest.ms = took;
      this.longest.what = what;
    }
    this.told = ms;
  }
  private told = 0;
  private last = 'the start';
  /** What the steps are for that say nothing themselves. */
  private doing: string | null = null;

  /** A step is over: what nobody has said a word about is known by what came before it. */
  private stepDone(ms: number): void {
    const what = this.doing ?? `after ${this.last}`, rest = ms - this.told;
    this.count(what, rest);
    this.perf?.noteBehind(ms, `${this.map}: ${rest > this.longest.ms ? what : this.longest.what}`);
    this.longest.ms = 0;
    this.told = 0;
  }
  private readonly perf: GamePipeline['perf'] | undefined;
  /** The longest piece of the step under way. */
  private readonly longest = { ms: 0, what: '' };

  private count(what: string, ms: number): void {
    if (ms <= 0) return;
    const was = this.work.get(what);
    if (was) {
      was.ms += ms;
      was.most = Math.max(was.most, ms);
      was.times++;
    } else this.work.set(what, { ms, most: ms, times: 1 });
  }
  /** What the boot has spent its time on, by name: altogether, the longest single piece of it, and how many. */
  readonly work = new Map<string, { ms: number; most: number; times: number }>();

  /** The longest pieces, for the boot's record. */
  private longPieces(): string {
    return [...this.work].filter(([, w]) => w.most >= LONG_MS).sort((a, b) => b[1].most - a[1].most).slice(0, 12).map(([what, w]) => `${Math.round(w.most)} ms ${what}`).join(', ') || 'none';
  }

  private async run(host: CurbsideHost, boot: (host: CurbsideHost) => Promise<CurbsideSession>, timer: BootTimer): Promise<void> {
    const { page, pacer } = this;
    try {
      await pacer.next();
      if (this.gone) return;
      page.enter();
      const booted = boot(host);
      page.leave();
      const session = await booted;
      page.leave();
      if (this.gone) return;
      this.session = session;
      this.undo.length = 0;
      await session.ready;
      page.leave();
      // Its first frames, unseen: what its code does for the first time, it has done; and then what the GPU draws
      // for the first time, with the player where they will come in. Use synthetic 16.67 ms steps so frame 1 doesn't
      // run a burst of catch-up fixed sub-steps after waiting for the pacer.
      const frameBase = performance.now();
      const step = (i: number) => page.run(() => session.loop.step(frameBase + i * (1000 / 60)));
      for (let i = 0; i < 3 && !this.gone; i++) {
        await pacer.next();
        step(i);
        this.did('first frames');
      }
      if (this.gone) return;
      const t = performance.now();
      await this.stand(session);
      if (this.gone) return;
      timer.add('  rehearsal: its sky lit', performance.now() - t);
      this.doing = 'first draws';
      await this.pipeline!.rehearse({ pace: () => pacer.next(), onProgress: (done) => (this.drawn = done) });
      if (this.gone) return;
      this.standDown(true);
      timer.add('rehearsal', performance.now() - t);
      pacer.settle();
      if (this.gone) return;
      this.state = 'ready';
      if (this.isAlone) this.hurry('now');
      this.readyInMs = performance.now() - this.since;
      timer.note('longest step', Math.round(pacer.stats.longestMs));
      timer.note('work', Math.round(pacer.stats.totalMs));
      timer.note('waited for turns', Math.round(pacer.stats.waitedMs));
      timer.note('longest pieces', this.longPieces());
      timer.finish();
      this.doing = 'first draws out of view';
      // What isn't in view there can wait for its turn till they come (the pacer stops then).
      this.pipeline!.rehearseRest({ pace: () => pacer.next(), includeHidden: true })
        .catch((e) => console.warn(`[Curbside] ${this.map}: not every pipeline could be drawn ahead:`, e))
        .then(() => {
          this.doing = 'keeping up with the day';
          return this.keepUp(session);
        });
    } catch (e) {
      page.leave();
      if (this.gone) return;
      console.error(`[Curbside] ${this.map} couldn't be got ready on the way:`, e);
      this.release();
      this.state = 'failed';
    }
  }

  /**
   * Ready, with the player where and when they would come in now, and the sky's light baked for that hour. (Begun by
   * road and then picked on the map, they come in as from the map.)
   */
  private async stand(session: CurbsideSession): Promise<void> {
    const { page, pacer } = this;
    page.run(() => void (this.back = session.standAt(this.arrival && !this.isAlone ? this.arrival() : null)));
    this.did('standing where they come in');
    // (Two frames at the least: the camera and what follows it settle.)
    for (let i = 0; (i < 2 || session.settling) && !this.gone && !this.live; i++) {
      // (What it settles for then is the GPU's answer: no sooner for being asked without a break.)
      if (this.isAlone && i >= 2) await page.wait(new Promise<void>((r) => setTimeout(r, LOOK_MS)));
      await pacer.next();
      if (!this.gone && !this.live) page.run(() => session.loop.step(performance.now()));
      this.did('settling frames');
    }
  }

  /** Undoes {@link stand}, before anything is carried over. `keepEnvironment` avoids resetting hour/weather right before `carryOn`. */
  standDown(keepEnvironment = false): void {
    const { back } = this;
    this.back = null;
    if (back) this.page.run(() => back(keepEnvironment));
  }
  private back: ((keepEnvironment?: boolean) => void) | null = null;

  /** Day goes on while it waits by the road: now and then its sky is lit for the hour they would come in at. */
  private async keepUp(session: CurbsideSession): Promise<void> {
    if (!this.arrival) return;
    let lit = this.arrival().hour;
    while (!this.gone && !this.live) {
      await this.pacer.next();
      if (this.gone || this.live) return;
      const { hour } = this.arrival();
      if (Math.abs(hour - lit) < SKY_HOURS) continue;
      lit = hour;
      await this.stand(session);
      if (!this.gone && !this.live) this.standDown(true);
    }
  }

  private get gone(): boolean {
    return this.state === 'dropped';
  }

  /** How far along it is, 0..1, by the steps of a boot. */
  get progress(): number {
    if (this.ready) return 1;
    const { laps, warmed } = this.timer;
    if (this.drawn > 0) this.far = Math.max(this.far, DRAWS_FROM + this.drawn * (NEARLY - DRAWS_FROM));
    else this.far = Math.max(this.far, Math.min(SHADERS_FROM, laps * LAP), warmed && SHADERS_FROM + warmed * (DRAWS_FROM - SHADERS_FROM));
    return this.far;
  }
  /** What has been told: what is known to be left can grow, and it never goes back. */
  private far = 0;
  /** How much of the first draws is over, 0..1. */
  private drawn = 0;

  get ready(): boolean {
    return this.state === 'ready';
  }

  /** Nothing is being played: a picture covers the page until this place is there. All the time there is goes to it. */
  alone(): void {
    if (this.state !== 'preparing') return;
    this.hurry('now');
    this.isAlone = true;
    if (this.pipeline) this.pipeline.alone = true;
    this.pacer.nonstop(PICTURE_MS);
  }
  private isAlone = false;

  /** How much the player needs it by now. */
  hurry(need: Need): void {
    this.isAlone = false;
    if (this.pipeline) this.pipeline.alone = false;
    this.pacer.hurry(SHARE[need], MAX_MS[need]);
    this.street = need === 'street';
    if (this.street) return;
    this.onTheRoad?.();
    this.onTheRoad = null;
  }

  /** They have turned off: it stays as far as it is, and takes no more time until {@link hurry}. */
  rest(): void {
    this.pacer.hold();
  }

  /** On screen from here: what waited for it runs. (The page and the pipeline are the caller's to swap first.) */
  goLive(): void {
    this.live = true;
    this.pacer.stop();
    // No more steps to wait for: a warm-up from now on (another picture level) goes as the page's first session's.
    Object.assign(this.host, { rest: undefined, pace: undefined, breathe: yieldToPaint });
    const rest = this.turns.slice(this.turnHead);
    this.turns.length = 0;
    this.turnHead = 0;
    for (const fn of [...rest, ...this.atLive.splice(0)]) fn?.();
  }

  /**
   * Not needed: stop where it is, and free what it made. At once, or with `pace` a little at a time, awaited in between:
   * half a town is a lot to free in one frame of the one they are driving through.
   */
  drop(): FreedWorld | null;
  drop(pace: () => Promise<unknown>): Promise<FreedWorld> | null;
  drop(pace?: () => Promise<unknown>): FreedWorld | Promise<FreedWorld> | null {
    if (this.live || this.state === 'dropped') return null;
    this.state = 'dropped';
    return this.release(pace);
  }

  private release(pace?: () => Promise<unknown>): FreedWorld | Promise<FreedWorld> | null {
    this.pacer.stop();
    this.turns.length = 0;
    this.turnHead = 0;
    const { session } = this;
    if (session) {
      this.page.run(() => {
        session.loop.stop();
        void session.disposeDetail?.();
      });
    } else if (this.undo.length) this.page.run(() => this.undo.splice(0).forEach((fn) => fn()));
    this.atLive.length = 0;
    this.page.drop();
    this.session = null;
    if (!this.pipeline) return null;
    endMapAssets(this.pipeline);
    return pace ? this.pipeline.retireSlowly([], pace) : this.pipeline.retire();
  }

  /** `o`, whose calls do nothing (but tell: `get…`) until this place is on screen. */
  private whileLive<T extends object>(o: T): T {
    return new Proxy(o, {
      get: (t, k) => {
        const v = Reflect.get(t, k, t);
        return typeof v === 'function' && !this.live && !String(k).startsWith('get') ? () => undefined : v;
      },
      set: (t, k, v) => !this.live || Reflect.set(t, k, v, t),
    });
  }
}
