/**
 * A score that follows a game. It holds one written piece at a time (`songSheet.ts`), changes piece on a bar line,
 * raises and lowers the piece's own layers with the tension instead of starting another, and lays short stings over it
 * in its key and on its beat. Drive it with `step()` from a timer of your own; it keeps none.
 *
 *     const score = new AdaptiveScore(context, mixer.channel('music'));
 *     score.play(themes.harbour.night);
 *     score.setTension(0.7);                       // the drums come in on the next bar
 *     score.sting((key, bpm) => fanfare(key, bpm)); // on the next beat
 */
import { ProceduralMusicEngine, type MusicEngineOptions } from './musicEngine';
import type { MusicDef, MusicLayer, MusicOverlay } from './musicTypes';

export type ScoreLayer = MusicLayer | MusicOverlay;
/** From tension `from` up, how loud each layer plays; one not named plays as written. */
export interface TensionLevel {
  from: number;
  layers: Partial<Record<ScoreLayer, number>>;
}

/** Calm, watched, chased, cornered: the overlays come in one by one while the tune and then the chords make way. */
export const TENSION_LEVELS: readonly TensionLevel[] = [
  { from: 0, layers: { drive: 0, ostinato: 0, pulse: 0 } },
  { from: 0.2, layers: { drive: 0, ostinato: 0, pulse: 1 } },
  { from: 0.4, layers: { drive: 0, ostinato: 0.8, pulse: 1, melody: 0.7, comp: 0.8 } },
  { from: 0.6, layers: { drive: 0.8, ostinato: 1, pulse: 0.8, melody: 0, counter: 0, comp: 0.6, bells: 0.5, drums: 0 } },
  { from: 0.85, layers: { drive: 1, ostinato: 1, pulse: 1, melody: 0, counter: 0, comp: 0, bells: 0, arp: 0.6, drums: 0, pad: 0.8 } },
];

export interface AdaptiveScoreOptions {
  engine?: Pick<MusicEngineOptions, 'lite' | 'maxVoices'>;
  levels?: readonly TensionLevel[];
  /** Seconds the tension must stay lower before the layers follow it down. Default 6. */
  settle?: number;
  /** Where stings go; the score's own output if not given. */
  stings?: AudioNode;
  /** Milliseconds of sample-making one `step` may do for a piece that is about to start. Default 4. */
  budget?: number;
}

/** A piece something else plays, for a sting to land on. */
export interface ScoreHost { def: MusicDef; engine: ProceduralMusicEngine }

interface Leaving { engine: ProceduralMusicEngine; at: number }

export class AdaptiveScore {
  private now: ScoreHost | null = null;
  private next: { def: MusicDef; engine: ProceduralMusicEngine; fade: number } | null = null;
  private readonly stings: { engine: ProceduralMusicEngine; from: number }[] = [];
  private leaving: Leaving[] = [];
  private tension = 0;
  private level = 0;
  private lowerSince = -1;
  private released = false;
  private readonly levels: readonly TensionLevel[];
  private ahead: number | undefined;

  constructor(private readonly context: BaseAudioContext, private readonly out: AudioNode, private readonly options: AdaptiveScoreOptions = {}) {
    this.levels = options.levels ?? TENSION_LEVELS;
  }

  /** What plays, or is about to. */
  get piece(): MusicDef | null {
    return this.next?.def ?? this.now?.def ?? null;
  }
  /** What can be heard now. */
  get playing(): MusicDef | null {
    return this.now?.def ?? null;
  }
  /** The tension level the layers follow, from 0. */
  get stage(): number {
    return this.level;
  }
  /** Oscillators and samples sounding now. */
  get voices(): number {
    return (this.now?.engine.voicesAt() ?? 0) + this.stings.reduce((n, s) => n + s.engine.voicesAt(), 0);
  }

  /**
   * Go to a piece on the next bar line, or fade out with `null`. A piece with the same key, tempo and length as the one
   * playing (the same theme by night) carries on from the same bar; any other starts at its beginning.
   */
  play(def: MusicDef | null, fade = 1.2): void {
    if (def && (this.next ? this.next.def === def : this.now?.def === def)) return;
    this.next?.engine.dispose();
    this.next = null;
    if (!def) {
      if (this.now) this.leave(this.now.engine, fade);
      this.now = null;
      return;
    }
    if (this.now?.def === def) return;
    const layers = Object.fromEntries(Object.entries(this.levels[this.level].layers)) as Record<string, number>;
    const engine = new ProceduralMusicEngine(this.context, this.out, () => def, 1, fade, false, { ...this.options.engine, frozen: true, wait: true, layers });
    if (this.ahead) engine.lookahead = this.ahead;
    this.next = { def, engine, fade };
  }

  /** How tense things are, 0 to 1. More is heard on the next bar; less once it has lasted. */
  setTension(tension: number): void {
    this.tension = Math.max(0, Math.min(1, tension));
  }

  /** It is over: no tension, and the layers go on the next bar without waiting for it to last. */
  release(): void {
    this.tension = 0;
    this.released = true;
  }

  /**
   * Lay a sting over the piece: `make` gets the key and tempo playing, and the sting starts on the next step of a grid
   * `every` sixteenths wide (4 is the beat). Returns the audio time it starts at. `over`: land it on this piece
   * (a radio's) and not on the score's own.
   */
  sting(make: (key: string, bpm: number) => MusicDef, every = 4, over?: ScoreHost | null): number {
    const c = this.context, host = over ?? this.now;
    const def = make(host?.def.key ?? this.next?.def.key ?? 'D minor', host?.def.pulseRate ?? 120);
    const soon = c.currentTime + 0.03;
    const at = host ? host.engine.gridTime(soon, every) : soon;
    const engine = new ProceduralMusicEngine(c, this.options.stings ?? this.out, () => def, 1, 0, false, { ...this.options.engine, frozen: true, once: true, dry: true, startAt: at });
    if (this.stings.length >= 3) this.leave(this.stings.shift()!.engine, 0.1);
    this.stings.push({ engine, from: at });
    return at;
  }

  /** Seconds written ahead. Raise it before the main thread will be busy for a while (loading a level). */
  set lookahead(seconds: number) {
    this.ahead = seconds;
    for (const e of [this.now?.engine, this.next?.engine]) if (e) e.lookahead = seconds;
  }

  private leave(engine: ProceduralMusicEngine, fade: number): void {
    engine.stop(fade);
    this.leaving.push({ engine, at: this.context.currentTime + fade + 0.1 });
  }

  /** Call several times a second. */
  step(): void {
    const t = this.context.currentTime;
    const now = this.now;
    if (this.next && this.next.engine.prepare(this.options.budget ?? 4)) {
      const { def, engine, fade } = this.next;
      this.next = null;
      if (now) {
        const { time, bar } = now.engine.nextMeasure();
        const old = now.def;
        const twin = old.key === def.key && old.pulseRate === def.pulseRate && old.form !== undefined && bars(old) === bars(def);
        // A twin takes over at full strength; another piece slips in under the tail of the last.
        engine.begin(time, twin ? bar : 0, twin ? 0.05 : fade);
        now.engine.endAt(time, twin ? 2 : 3);
        this.leaving.push({ engine: now.engine, at: Infinity });
      } else engine.begin();
      this.now = { def, engine };
    }
    let level = 0;
    this.levels.forEach((l, i) => { if (this.tension >= l.from) level = i; });
    if (level >= this.level) this.lowerSince = -1;
    else if (this.lowerSince < 0) this.lowerSince = t;
    const settled = this.released || t - this.lowerSince >= (this.options.settle ?? 6);
    this.released = false;
    if (level > this.level || (level < this.level && settled)) {
      const rise = level > this.level, was = this.levels[this.level].layers, is = this.levels[level].layers;
      this.level = level;
      this.lowerSince = -1;
      const engines = [this.now?.engine, this.next?.engine];
      for (const layer of new Set([...Object.keys(was), ...Object.keys(is)]) as Set<ScoreLayer>) {
        for (const e of engines) {
          if (!e) continue;
          const at = e.nextMeasure().time;
          e.setLayer(layer, is[layer] ?? 1, rise ? 0.1 : 1.5, Number.isFinite(at) ? at : t);
        }
      }
    }
    this.now?.engine.tick();
    for (let i = this.stings.length - 1; i >= 0; i--) {
      const { engine } = this.stings[i];
      engine.tick();
      if (engine.done) {
        this.stings.splice(i, 1);
        this.leaving.push({ engine, at: t + 1.6 });
      }
    }
    this.leaving = this.leaving.filter((l) => {
      if (l.at === Infinity) {
        l.engine.tick();
        if (l.engine.done) l.at = t + 3.2;
        return true;
      }
      if (t < l.at) return true;
      l.engine.dispose();
      return false;
    });
  }

  dispose(): void {
    for (const e of [this.now?.engine, this.next?.engine, ...this.stings.map((s) => s.engine), ...this.leaving.map((l) => l.engine)]) e?.dispose();
    this.now = this.next = null;
    this.stings.length = this.leaving.length = 0;
  }
}

const lengths = new WeakMap<MusicDef, number>();
/** Bars in a piece's whole form. */
function bars(m: MusicDef): number {
  let n = lengths.get(m);
  if (n === undefined) {
    const of = new Map((m.score ?? []).map((s) => [s.name.toLowerCase(), s.bars.length]));
    n = (m.form ?? '').toLowerCase().split(/[\s,]+/).reduce((sum, name) => sum + (of.get(name) ?? 0), 0);
    lengths.set(m, n);
  }
  return n;
}
