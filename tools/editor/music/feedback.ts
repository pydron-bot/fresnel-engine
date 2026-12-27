import { parseKey, SCALES } from '../../../src/audio/chords';
import { parseNotes } from '../../../src/audio/notes';
import { MUSIC_LAYERS } from '../../../src/audio/musicTypes';

export function tidyKey(text: string) {
  const match = /^([a-g])([b#]?)\s*([a-z]*)$/i.exec(text);
  if (!match) return null;
  const scale = match[3].toLowerCase().replace(/^m$/, 'minor');
  if (scale && !Object.hasOwn(SCALES, scale)) return null;
  const key = (match[1].toUpperCase() + match[2].toLowerCase() + ' ' + scale).trim();
  return parseKey(key) ? key : null;
}

export function noteWarning(text: string, phrase = false) {
  const bad = parseNotes(phrase ? text.replace(/[-.|]/g, ' ') : text).bad;
  return bad.length ? 'Unknown note · ' + bad.join(', ') : '';
}

/** Why the reader would refuse this text. Such an edit is not made, and the reason stands beside the field. */
export function refusal(kind: 'chord' | 'figure' | 'rhythm', text: string) {
  if (kind === 'chord') return text.split(/[\s,]+/).length > 16 ? 'Use up to 16 notes.' : '';
  if (kind === 'figure') return /^[\d.\s|-]*$/.test(text) ? '' : 'Use numbers, dots and dashes. Try 1 . 3 . 2 .';
  return /^[xXo.\s|-]*$/.test(text) ? '' : 'Use x, X, o, dots and dashes.';
}

export const layersOf = (text = '') =>
  new Set(
    text
      .toLowerCase()
      .split(/[\s,]+/)
      .filter(Boolean),
  );
export function layerWarning(text?: string) {
  const bad = [...layersOf(text)].filter((name) => !MUSIC_LAYERS.some((layer) => layer === name));
  return bad.length ? 'Unknown layer · ' + bad.join(', ') : '';
}

// A field is left, and so changed, between a press and its click. Anything that moves or replaces what lies under the
// finger waits until the click is over, or the tap is lost.
let pressed = false;
const waiting = new Set<() => void>();
function flush() {
  if (pressed) return;
  const now = [...waiting];
  waiting.clear();
  for (const fn of now) fn();
}
if (typeof window !== 'undefined')
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'blur'])
    window.addEventListener(
      type,
      (e) => {
        if (type === 'blur' && e.target !== window) return;
        pressed = type === 'pointerdown';
        if (!pressed && waiting.size) setTimeout(flush);
      },
      true,
    );
/** Run `fn` once the press under way and its click are over. */
export function settle(fn: () => void) {
  waiting.add(fn);
  if (!pressed) setTimeout(flush);
}

let serial = 0;
export function feedback(input: HTMLElement, parent: HTMLElement) {
  const note = document.createElement('small');
  note.className = 'field-warning';
  note.id = 'warning-' + ++serial;
  note.hidden = true;
  note.setAttribute('role', 'status');
  input.setAttribute(
    'aria-describedby',
    [input.getAttribute('aria-describedby'), note.id].filter(Boolean).join(' '),
  );
  parent.append(note);
  const show = () => {
    note.hidden = !note.textContent;
  };
  return (message: string) => {
    note.textContent = message;
    input.classList.toggle('bad', !!message);
    input.setAttribute('aria-invalid', String(!!message));
    settle(show);
  };
}

export const rangeWarning = (input: HTMLInputElement) =>
  'Use ' + input.min + ' to ' + input.max + (['', '1'].includes(input.step) ? ' in whole numbers.' : '.');
