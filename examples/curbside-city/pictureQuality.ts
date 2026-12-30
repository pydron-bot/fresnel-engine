/**
 * The picture's quality: what the player chose in Settings, and what Automatic makes of how the game ran on this
 * machine. One for the page (`main.ts`), kept in this browser under a key of its own: it belongs to the machine, so it
 * is no part of a save, and nobody's Ultra goes with a save file to their phone.
 *
 * Automatic only goes by what it has seen here: whole frames in play, at this window's size. It starts a level it
 * hasn't tried, and at the next start goes a step down if that was too slow. A level is tried again once the window has
 * become smaller or some weeks have passed. It never picks Ultra, and leaves a phone on the phone's level: there how the
 * game ran is only for Settings to tell, so it is written down once, when the page is hidden, and never in play.
 *
 * On a phone or a tablet, a level heavier than its own that ends with the page gone in the middle of play (the system
 * takes it when memory runs out, without a word) was too much: the next start is on Automatic again, and says why.
 *
 * Within a session the frame-time governor (`GpuBudgetGovernor`, `effectsFirst`) holds the picture smooth.
 */
import type { QualityTier } from '../../src/index';

export const QUALITY_CHOICES = ['auto', 'low', 'medium', 'high', 'ultra'] as const;
export type QualityChoice = (typeof QUALITY_CHOICES)[number];

/** How a level ran here. */
export interface Ran {
  /** A whole frame, ms, on average. */
  ms: number;
  /** The resolution the governor held it at, as a share of the level's own. */
  scale: number;
  /** The window, in the screen's pixels. */
  pixels: number;
  /** When, ms since 1970. */
  at: number;
  /** It ran well, and stays the level until it clearly doesn't. */
  good?: true;
}
type Runs = Partial<Record<QualityTier, Ran>>;

/** A frame of whole-frame time the governor aims at, ms: 60 a second, with room for a display's own unevenness. */
export const SMOOTH_MS = 18;
/** Slower than this on average is not smooth: under 54 pictures a second. */
const SLOW_MS = 18.5;
/**
 * Nor is a level worth it that has to be drawn smaller than this; one that was may go down to the second. (With one
 * limit for both, a card between two levels had another one from evening to evening.)
 */
const LEAST_SCALE = 0.8;
const LEAST_SCALE_GOOD = 0.7;
/** A level below has to save at least this share of a frame, or it isn't the level that is slow. */
const FASTER = 0.92;
/** What was found out is trusted for this long, ms. */
const TRUSTED_FOR = 21 * 24 * 3600 * 1000;
/** Smooth full-sharpness play required before Automatic tries one level higher again, ms (doubles after each failed retry, capped). */
const RETRY_BASE_MS = 5 * 60_000;
const RETRY_MAX_MS = 60 * 60_000;
/** Scale counted as "full sharpness" when earning an upward retry. */
const RETRY_SCALE = 0.98;
/** Frames left out after loading, a trip or a pause: faded effects run in full in the first ones. */
const WARM_FRAMES = 8;
/** Play left out after a start or a change of level, while the governor finds its place, ms; then one result per block. */
const SETTLE_MS = 10_000;
const BLOCK_MS = 20_000;

const KEY = 'curbside.quality';
const NAMES: Readonly<Record<QualityTier, string>> = { phone: 'Phone', low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };
/** What each level is, in a line: on a computer or a tablet, and on a phone, whose own level is far lighter than Low. */
const LINES: Readonly<Record<Exclude<QualityChoice, 'auto'>, string>> = {
  low: 'The lightest: hard shadows and fewer details.',
  medium: 'Soft shadows, more trees and livelier water.',
  high: 'Adds glow, blur at speed and shadows further out.',
  ultra: 'Calmer edges, more trees, wet streets mirror (WebGPU). Heaviest.',
};
const PHONE_LINES: typeof LINES = {
  low: 'More trees and detail than Automatic. Heavier: it may stutter.',
  medium: 'Soft shadows and livelier water. Much heavier: it may stutter.',
  high: 'Adds glow and blur at speed. Too heavy for most phones.',
  ultra: 'The heaviest, for strong computers. Too heavy for phones.',
};

/** The levels Automatic may use on a machine that starts on `home`, best first. */
const ladderOf = (home: QualityTier): readonly QualityTier[] => (home === 'phone' ? ['phone'] : home === 'medium' ? ['medium', 'low'] : ['high', 'medium', 'low']);
const smooth = (r: Ran): boolean => r.ms <= SLOW_MS && r.scale >= (r.good ? LEAST_SCALE_GOOD : LEAST_SCALE);

/** What was found out at another size: a slow level says nothing of a smaller window, a smooth one nothing of a bigger. */
function known(r: Ran | undefined, pixels: number, now: number): Ran | null {
  if (!r || Math.abs(now - r.at) > TRUSTED_FOR) return null;
  return (smooth(r) ? pixels <= r.pixels * 1.25 : pixels >= r.pixels * 0.8) ? r : null;
}

/** Automatic's level for a start in a window of `pixels`. */
export function automaticLevel(home: QualityTier, ran: Runs, pixels: number, now: number): QualityTier {
  const ladder = ladderOf(home);
  for (let i = 0; i < ladder.length; i++) {
    const here = known(ran[ladder[i]], pixels, now), below = known(ran[ladder[i + 1]], pixels, now);
    if (!here || smooth(here) || i === ladder.length - 1) return ladder[i];
    // No quicker a step down either: then it is the processor or the display, and the better picture costs nothing.
    if (below && below.ms > here.ms * FASTER && below.scale < here.scale + 0.1) return ladder[i];
  }
  return home;
}

/** Upward retry state for a previously-slow tier, earned by smooth full-sharpness play one step below. */
interface RetryState {
  /** Smooth full-sharpness ms accumulated on the tier below since the last failed try. */
  smoothMs: number;
  /** Consecutive failed upward retries (next wait = `min(RETRY_BASE_MS * 2^fails, RETRY_MAX_MS)`). */
  fails: number;
  /** True once `smoothMs` reached the threshold so the next start tries this tier once. */
  armed: boolean;
}
type Retries = Partial<Record<QualityTier, RetryState>>;
const retryWaitMs = (fails: number): number => Math.min(RETRY_BASE_MS * 2 ** Math.max(0, fails), RETRY_MAX_MS);

interface Kept {
  choice: QualityChoice;
  ran: Runs;
  /** Starts in a row that never got to play. */
  starts: number;
  /** A level heavier than the device's own, in play and in sight right now. Still there at a start: the page was taken. */
  inPlay?: QualityTier;
  /** Optional upward-retry state keyed by the higher tier to re-probe. */
  retry?: Retries;
}

function keptIn(text: string | null): Kept {
  const out: Kept = { choice: 'auto', ran: {}, starts: 0 };
  try {
    const raw = JSON.parse(text ?? 'null') as Partial<Kept> | null;
    if (QUALITY_CHOICES.includes(raw?.choice as QualityChoice)) out.choice = raw!.choice!;
    if (Number.isInteger(raw?.starts) && raw!.starts! > 0) out.starts = raw!.starts!;
    if (raw?.inPlay && Object.hasOwn(NAMES, raw.inPlay)) out.inPlay = raw.inPlay;
    for (const t of Object.keys(NAMES) as QualityTier[]) {
      const r = raw?.ran?.[t];
      if (r && [r.ms, r.scale, r.pixels, r.at].every((v) => Number.isFinite(v) && v > 0)) out.ran[t] = { ms: r.ms, scale: r.scale, pixels: r.pixels, at: r.at, ...(r.good === true ? { good: true } : {}) };
      const rt = raw?.retry?.[t];
      if (rt && Number.isFinite(rt.smoothMs) && rt.smoothMs >= 0 && Number.isInteger(rt.fails) && rt.fails >= 0) {
        (out.retry ??= {})[t] = { smoothMs: rt.smoothMs, fails: rt.fails, armed: rt.armed === true };
      }
    }
  } catch { /* written by something else: as if nothing was there */ }
  return out;
}

export interface PictureQualityOptions {
  /** The page's address: a `?tier=` in it decides every start. */
  search: string;
  /** The level this kind of machine starts on. */
  home: QualityTier;
  /** The window in the screen's pixels, now. */
  pixels: () => number;
  storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  now?: () => number;
}

export class PictureQuality {
  /** The level the address asks for. */
  readonly asked: QualityTier | null;
  /** May the picture change by itself? Not under an address that asks for a level, nor in a test. */
  readonly adapts: boolean;
  private kept: Kept;
  private readonly now: () => number;
  /** This start is not on the level chosen: that one didn't get to play, twice. */
  private gaveUp: QualityTier | null = null;
  /** The level the page was taken on last time. */
  private taken: QualityTier | null = null;
  /** To tell the player, once. */
  private news: string | null = null;
  private toldSlow = false;
  /** Play has begun; the graphics device was lost on this page. */
  private begun = false;
  private lostHere = false;
  /** Chosen, and Settings is still open. */
  private pending = false;
  private tier: QualityTier | null = null;
  private started: QualityTier | null = null;
  private wait = WARM_FRAMES;
  private settling = SETTLE_MS;
  private sum = 0;
  private frames = 0;
  private scales = 0;
  private smoothBlockMs = 0;
  private retrying: QualityTier | null = null;
  private last: Ran | null = null;
  /** How a phone ran, not yet written down. */
  private unwritten: Runs | null = null;

  constructor(private readonly o: PictureQualityOptions) {
    const q = new URLSearchParams(o.search), asked = (q.get('tier') ?? q.get('preset') ?? '').toLowerCase();
    this.asked = Object.hasOwn(NAMES, asked) ? (asked as QualityTier) : null;
    this.adapts = !this.asked && !['bench', 'smoke', 'governor'].some((k) => q.has(k));
    this.now = o.now ?? (() => Date.now());
    this.kept = this.read();
  }

  /** This page's, on a machine that starts on `home`. */
  static ofPage(home: QualityTier): PictureQuality {
    const storage = (() => {
      try { return localStorage; } catch { return null; }
    })();
    const picture = new PictureQuality({ search: location.search, home, pixels: () => innerWidth * innerHeight * devicePixelRatio ** 2, storage });
    document.addEventListener('visibilitychange', () => (document.hidden ? picture.hidden() : picture.shown()));
    addEventListener('pagehide', () => picture.hidden());
    return picture;
  }

  get choice(): QualityChoice {
    return this.kept.choice;
  }

  /** The level the choice comes to, now. */
  get level(): QualityTier {
    if (this.kept.choice !== 'auto') return this.kept.choice;
    const base = automaticLevel(this.o.home, this.kept.ran, this.o.pixels(), this.now());
    const ladder = ladderOf(this.o.home);
    const idx = ladder.indexOf(base);
    if (idx > 0 && this.kept.retry?.[ladder[idx - 1]]?.armed) return ladder[idx - 1];
    return base;
  }

  choose(choice: QualityChoice): void {
    this.kept = { ...this.read(), choice, starts: 0 };
    this.gaveUp = this.taken = this.news = null;
    this.pending = true;
    this.write();
  }

  /** Settings closed: the level to change to if the player chose, else null. (Automatic itself changes at a start.) */
  settle(): QualityTier | null {
    if (!this.pending) return null;
    this.pending = false;
    return this.level;
  }

  /** The level to start this page on. Until {@link playing}, the start counts as one that failed. */
  start(): QualityTier {
    if (this.asked) return this.asked;
    const { inPlay } = this.kept;
    if (inPlay) {
      delete this.kept.inPlay;
      if (this.heavy(inPlay)) {
        this.taken = inPlay;
        this.kept.choice = 'auto';
        this.news = `${NAMES[inPlay]} was too much for this device, and the game was closed. Picture quality is on Automatic again.`;
      }
    }
    let level = this.level;
    const base = this.kept.choice === 'auto' ? automaticLevel(this.o.home, this.kept.ran, this.o.pixels(), this.now()) : this.kept.choice;
    if (this.kept.choice === 'auto' && level !== base && this.kept.retry?.[level]?.armed) {
      // Consume the one-shot upward retry immediately so a crash or slow session falls back cleanly next start.
      this.retrying = level;
      this.kept.retry = { ...this.kept.retry, [level]: { ...this.kept.retry[level]!, armed: false, smoothMs: 0 } };
    }
    const { home } = this.o, order = Object.keys(NAMES);
    // Too much for the machine, it may have gone down while loading: a choice must not lock anybody out.
    if (this.kept.starts >= 2 && order.indexOf(level) > order.indexOf(home)) {
      this.gaveUp = level;
      level = home;
    }
    this.kept.starts++;
    this.write();
    return (this.started = level);
  }

  /** The start went well. */
  playing(): void {
    if (this.asked) return;
    this.begun = true;
    if (this.kept.starts) {
      this.kept = { ...this.read(), starts: 0 };
      this.write();
    }
    this.shown();
  }

  /** Heavier than what this phone or tablet starts on? (A computer has the memory, and more than one window.) */
  private heavy(tier: QualityTier): boolean {
    const order = Object.keys(NAMES);
    return this.o.home !== 'high' && order.indexOf(tier) > order.indexOf(this.o.home);
  }

  /** In sight, on `tier`: noted while it is a heavy one, for a page that is taken can't say so itself. */
  shown(tier = this.tier ?? this.started): void {
    if (!this.begun || this.asked || !tier) return;
    const kept = this.read(), now = this.heavy(tier) ? tier : undefined;
    if (kept.inPlay === now) return;
    this.kept = { ...kept, inPlay: now };
    this.write();
  }

  /** The graphics device was lost: the page is about to start again, and a heavy level counts as too much. */
  lost(): void {
    this.lostHere = true;
  }

  /** What the player should hear, once. */
  takeNews(): string | null {
    const { news } = this;
    this.news = null;
    return news;
  }

  /** For the report. */
  get report(): string {
    return `${this.asked ? `address asks for ${this.asked}` : `chosen ${this.kept.choice}`}, starts on ${this.o.home}${this.taken ? `, was closed in play on ${this.taken} last time` : ''}${this.gaveUp ? `, ${this.gaveUp} didn't load twice` : ''}`;
  }

  /** The page is out of sight, perhaps for good: time to write. */
  hidden(): void {
    const gone = !!this.kept.inPlay && !this.lostHere;
    if (!this.unwritten && !gone) return;
    this.kept = this.read();
    if (gone) delete this.kept.inPlay;
    this.write();
  }

  /**
   * Once a frame: how long the last one took, on which level, and at which share of its resolution. `counts`: a frame of
   * play that ran as fast as it could.
   */
  frame(ms: number, tier: QualityTier, scale: number, counts: boolean): void {
    if (tier !== this.tier) {
      this.tier = tier;
      this.shown(tier);
      this.last = null;
      this.settling = SETTLE_MS;
      this.sum = this.frames = this.scales = this.smoothBlockMs = 0;
      this.wait = WARM_FRAMES;
    }
    if (!counts) this.wait = WARM_FRAMES;
    else if (this.wait > 0) this.wait--;
    // (A quarter of a second is a hitch or a hidden tab, not the level's speed.)
    else if (!(ms > 0) || ms > 250) return;
    else if (this.settling > 0) this.settling -= ms;
    else {
      this.sum += ms;
      this.scales += scale;
      if (ms <= SLOW_MS && scale >= RETRY_SCALE) this.smoothBlockMs += ms;
      if (++this.frames && this.sum >= BLOCK_MS) this.note(tier);
    }
  }

  private note(tier: QualityTier): void {
    const ms = this.sum / this.frames, scale = Math.min(1, this.scales / this.frames), { last } = this;
    const smoothEarned = this.smoothBlockMs;
    // What came last says most, and one bad street isn't all.
    this.last = { ms: last ? (last.ms + ms) / 2 : ms, scale: last ? (last.scale + scale) / 2 : scale, pixels: this.o.pixels(), at: this.now() };
    this.sum = this.frames = this.scales = this.smoothBlockMs = 0;
    if (this.asked) return;
    if (this.kept.choice !== 'auto' && this.heavy(tier) && !smooth(this.last) && !this.toldSlow) {
      this.toldSlow = true;
      this.news = `${NAMES[tier]} is heavy for this device: ${Math.round(1000 / this.last.ms)} pictures a second. Smoother: Settings, Picture quality, Automatic.`;
    }
    if (ladderOf(this.o.home).length === 1) {
      // Nothing to choose from: writing blocks the frame, and stutter is what a phone can least afford.
      this.unwritten = { ...this.unwritten, [tier]: this.last };
      this.kept = { ...this.kept, ran: { ...this.kept.ran, [tier]: this.last } };
      return;
    }
    const kept = this.read();
    if (kept.ran[tier]?.good) this.last.good = true;
    if (smooth(this.last)) this.last.good = true;
    else delete this.last.good;
    const retry: Retries = { ...kept.retry };
    if (this.retrying === tier) {
      const prev = retry[tier] ?? { smoothMs: 0, fails: 0, armed: false };
      if (smooth(this.last)) {
        delete retry[tier];
        this.retrying = null;
      } else {
        retry[tier] = { smoothMs: 0, fails: prev.fails + 1, armed: false };
        this.retrying = null;
      }
    } else if (smoothEarned > 0 && kept.choice === 'auto') {
      const ladder = ladderOf(this.o.home);
      const idx = ladder.indexOf(tier);
      if (idx > 0) {
        const higher = ladder[idx - 1];
        const prev = retry[higher] ?? { smoothMs: 0, fails: 0, armed: false };
        const nextSmooth = prev.smoothMs + smoothEarned;
        const armed = prev.armed || nextSmooth >= retryWaitMs(prev.fails);
        retry[higher] = { smoothMs: nextSmooth, fails: prev.fails, armed };
      }
    }
    this.kept = { ...kept, starts: this.kept.starts, ran: { ...kept.ran, [tier]: this.last }, ...(Object.keys(retry).length ? { retry } : { retry: undefined }) };
    this.write();
  }

  /** What the choice means, for Settings: a line, and how it ran here if it has. `now`: the level on screen. */
  line(now: QualityTier): string {
    const { choice } = this.kept, { level } = this, { home } = this.o;
    const about = choice !== 'auto' ? (home === 'phone' ? PHONE_LINES : LINES)[choice] : home === 'phone' ? 'Made for phones: the lightest and smoothest.' : 'Goes by how smoothly the game ran here.';
    if (this.asked) return `${about} This page’s address asks for ${NAMES[this.asked]} at each start.`;
    if (this.pending && level !== now) return `${about} Changes${choice === 'auto' ? ` to ${NAMES[level]}` : ''} when you close Settings.`;
    if (this.taken) return `${about} ${NAMES[this.taken]} was too much for this device, and the game was closed.`;
    if (this.gaveUp) return `${about} ${NAMES[this.gaveUp]} didn’t finish loading twice, so this is ${NAMES[now]}.`;
    const ran = this.kept.ran[now], bit = ran && ran.scale < 0.97 ? `, ${Math.round(ran.scale * 100)}% sharp` : '';
    const here = ran ? ` ${choice === 'auto' ? `${NAMES[now]} ran` : 'Ran'} here at ${Math.min(999, Math.round(1000 / ran.ms))} pictures a second${bit}.` : choice === 'auto' && home !== 'phone' ? ` Now ${NAMES[now]}.` : '';
    return about + here + (level !== now ? ` Next start: ${NAMES[level]}.` : '');
  }

  private read(): Kept {
    let kept: Kept;
    try {
      kept = keptIn(this.o.storage?.getItem(KEY) ?? null);
    } catch {
      return this.kept ?? keptIn(null);
    }
    return this.unwritten ? { ...kept, ran: { ...kept.ran, ...this.unwritten } } : kept;
  }

  private write(): void {
    this.unwritten = null;
    try {
      this.o.storage?.setItem(KEY, JSON.stringify(this.kept));
    } catch { /* full, or private: it holds until the page is closed */ }
  }
}
