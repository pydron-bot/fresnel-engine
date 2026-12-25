/**
 * What this page knows about the two textures every standard and physical material is lit through: the environment the
 * sky bakes, and three's small table for shiny surfaces. A GPU that holds nothing usable in either draws those
 * materials black and reports no error, so each is read back and what was found is kept here. `SessionRecorder` and
 * `DebugDiagnostics` put it in their reports.
 */
export interface LightingHealth {
  /** Environments read back and found good. */
  good: number;
  /** Environments refused: the last good one stayed in use. */
  refused: number;
  /** Checks that brought nothing back: the GPU did none of that work and said nothing. */
  unread: number;
  /** three's table on the GPU: `lost` until it has been sent again and read back whole. */
  table: 'not used' | 'sent' | 'good' | 'lost';
  /** Times the table was sent again. */
  tableResent: number;
  /** When the page went to the background, seconds since it was opened (the last few). */
  hidden: number[];
}

export interface LightingNote {
  /** Seconds since the page was opened. */
  at: number;
  detail: string;
}

/** One for the whole page, as three's table is. */
export const lightingHealth: LightingHealth = { good: 0, refused: 0, unread: 0, table: 'not used', tableResent: 0, hidden: [] };

const MAX_NOTES = 20;
const notes: LightingNote[] = [];
const listeners = new Set<(note: LightingNote) => void>();
const seconds = (): number => Math.round((typeof performance === 'undefined' ? 0 : performance.now()) / 100) / 10;

/** Something was wrong: into the console, the debug panel and the session report. */
export function noteLighting(what: string): void {
  if (notes.length >= MAX_NOTES) return;
  const gone = lightingHealth.hidden.length ? `; the page went to the background at ${lightingHealth.hidden.join(', ')} s` : '';
  const note = { at: seconds(), detail: what + gone };
  notes.push(note);
  console.warn(`[lighting] ${note.detail}`);
  for (const fn of listeners) fn(note);
}

export const lightingNotes = (): readonly LightingNote[] => notes;

/** `fn` gets every note from now on, and with `past` those there are. Returns a function that stops it. */
export function onLightingNote(fn: (note: LightingNote) => void, past = false): () => void {
  if (past) notes.forEach(fn);
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** One line for a report. */
export function describeLighting(h: LightingHealth = lightingHealth): string {
  return `environment ${h.good} good, ${h.refused} refused · table ${h.table}${h.tableResent ? ` (sent again ${h.tableResent}×)` : ''} · ${h.unread} checks unread`;
}

let watching = false;
/** Note when the page goes to the background, from before the first report exists. Idempotent. */
export function watchPageHidden(): void {
  if (watching || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
  watching = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    lightingHealth.hidden.push(seconds());
    if (lightingHealth.hidden.length > 5) lightingHealth.hidden.shift();
  });
}
