/** What a memory test leaves behind, so that the next visit knows how far the last one got before the browser closed it. */
export type Kind = 'page' | 'graphics' | 'both';
/** `closed`: the page ended without a word. `background`: that, while it wasn't seen. `lost`: the graphics device. `top`: the test's own end. */
export type Ending = 'closed' | 'background' | 'refused' | 'lost' | 'stopped' | 'left' | 'top';
export interface Run {
  kind: Kind;
  /** Held for certain, and what was being asked for on top of it, MiB. */
  held: number;
  asked: number;
  at: number;
  /** What held the pictures. */
  api?: string;
  end?: Ending;
  /** Not seen just now: the test rests. */
  away?: boolean;
}
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const NOW_KEY = 'memory-test.now';
export const DONE_KEY = 'memory-test.done';
/** Runs kept, the newest first. */
export const KEPT = 12;

const read = <T>(store: Store, key: string): T | null => {
  try {
    return JSON.parse(store.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
};

export const runs = (store: Store): Run[] => {
  const all = read<Run[]>(store, DONE_KEY);
  return Array.isArray(all) ? all : [];
};

/** Write down where the running test stands: before every step, since nobody is told that the page will be closed. */
export const note = (store: Store, run: Run): void => store.setItem(NOW_KEY, JSON.stringify(run));

export function finish(store: Store, run: Run, end: Ending): Run {
  const done: Run = { kind: run.kind, held: run.held, asked: run.asked, at: run.at, api: run.api, end };
  store.setItem(DONE_KEY, JSON.stringify([done, ...runs(store)].slice(0, KEPT)));
  store.removeItem(NOW_KEY);
  return done;
}

/** On opening: a test still marked as running was cut short, by the browser. */
export function cutShort(store: Store): Run | null {
  const run = read<Run>(store, NOW_KEY);
  if (!run || typeof run.held !== 'number') return null;
  return finish(store, run, run.away ? 'background' : 'closed');
}

export const size = (mib: number): string => (mib >= 1024 ? `${(mib / 1024).toFixed(2)} GB` : `${Math.round(mib)} MB`);

export const KINDS: Record<Kind, string> = { page: 'Page memory', graphics: 'Graphics memory', both: 'Both, like a game' };

export function told(run: Run): string {
  const held = size(run.held);
  switch (run.end) {
    case 'closed': return `The browser closed the page after ${held}`;
    case 'background': return `Closed in the background at ${held}: doesn't count`;
    case 'refused': return `The browser refused more after ${held}`;
    case 'lost': return `The graphics stopped after ${held}`;
    case 'top': return `Reached ${held}, the end of the test, without trouble`;
    case 'left': return `You left at ${held}`;
    default: return `Stopped at ${held}`;
  }
}
