/**
 * What the game was doing when it was cut short. A phone ends a page, or Safari's graphics process dies, without a word
 * of why: so the page keeps one short line of where it is (the town, the step of a crossing, for how long), and the next
 * page finds it. Kept where the browser keeps saves, on the device only; it leaves it in a report somebody copies.
 *
 * `destroyed` without a message, from a device nobody here destroyed, is what WebKit answers when its graphics process
 * is gone: the waiting reply is given its enum's first value. A failed command buffer says `unknown`.
 */
export interface Moment {
  /** ms since 1970: when this was written, and when the page opened. */
  at: number;
  opened: number;
  /** The towns in the order they were driven, the one on screen last. */
  towns: string[];
  doing: string;
  /** Not seen just now: phones end pages in the background as they like. */
  away?: boolean;
  /** The browser's own words, once the graphics were lost. */
  lost?: string;
}
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const NOW_KEY = 'curbside.lastMoment';
export const ENDS_KEY = 'curbside.cutShort';
/** Ends kept, the newest first. */
export const ENDS = 5;
/** In play it is written this often, ms. */
export const EVERY = 2000;

const read = <T>(store: Store, key: string): T | null => {
  try {
    return JSON.parse(store.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
};
const span = (ms: number): string => (ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${(ms / 60_000).toFixed(1)} min`);

/** One end in words. */
export function endInWords(m: Moment): string {
  const how = m.lost
    ? /\(destroyed\)/.test(m.lost) ? `the browser's graphics process ended [${m.lost}]` : `graphics lost [${m.lost}]`
    : m.away ? 'closed in the background' : 'page closed by the device';
  return `${new Date(m.at).toISOString().slice(0, 19)}Z ${how}, ${span(m.at - m.opened)} after opening, ${m.towns.join(' > ')}: ${m.doing}`;
}

export class LastMoments {
  private readonly m: Moment;
  private gone = false;

  constructor(private readonly store: Store | null, private readonly now: () => number = Date.now) {
    const at = now();
    this.m = { at, opened: at, towns: [], doing: 'opening' };
    if (!store) return;
    const last = read<Moment>(store, NOW_KEY);
    if (last && Array.isArray(last.towns)) this.keep(last);
  }

  private keep(m: Moment): void {
    try {
      this.store?.setItem(ENDS_KEY, JSON.stringify([m, ...(read<Moment[]>(this.store, ENDS_KEY) ?? [])].slice(0, ENDS)));
      this.store?.removeItem(NOW_KEY);
    } catch {
      // Full, or blocked: the game goes on without.
    }
  }

  private write(): void {
    if (this.gone) return;
    this.m.at = this.now();
    try {
      this.store?.setItem(NOW_KEY, JSON.stringify(this.m));
    } catch {
      // As above.
    }
  }

  /** On the way to `town`, or in it: what goes on just now. */
  doing(what: string, town?: string): void {
    if (town && this.m.towns.at(-1) !== town) this.m.towns = [...this.m.towns, town].slice(-8);
    this.m.doing = what;
    this.write();
  }

  away(is: boolean): void {
    this.m.away = is || undefined;
    this.write();
  }

  /** The graphics are gone. The page may well reload itself now: written as an end at once. */
  lost(why: string): void {
    if (this.gone) return;
    this.keep({ ...this.m, at: this.now(), lost: why });
    this.gone = true;
  }

  /** The page goes the ordinary way. */
  left(): void {
    this.gone = true;
    try {
      this.store?.removeItem(NOW_KEY);
    } catch {
      // As above.
    }
  }

  /** (Back again as it was, from the browser's memory.) */
  back(): void {
    this.gone = false;
    this.write();
  }

  /** For a report: the ends found, the newest first. */
  get told(): string {
    const all = this.store && read<Moment[]>(this.store, ENDS_KEY);
    return Array.isArray(all) && all.length ? all.map(endInWords).join(' · ') : 'never';
  }
}

const storage = (): Store | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
};

/** This page's. */
export const moments = new LastMoments(storage());

/** Keep it while the page is open. `playing`: the town being played, or null while one is on its way. */
export function keepMoments(playing: () => string | null, /** How far the graphics were behind, ms. */ behind: () => number | null = () => null, page: Window = window, doc: Document = document): void {
  setInterval(() => {
    const town = playing();
    if (!town || doc.visibilityState === 'hidden') return;
    const ms = behind();
    moments.doing(ms === null ? 'playing' : `playing, graphics at most ${ms} ms behind`, town);
  }, EVERY);
  doc.addEventListener('visibilitychange', () => moments.away(doc.visibilityState === 'hidden'));
  page.addEventListener('pagehide', () => moments.left());
  page.addEventListener('pageshow', (e) => (e as PageTransitionEvent).persisted && moments.back());
}
