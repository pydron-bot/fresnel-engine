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
  return (message: string) => {
    note.hidden = !message;
    note.textContent = message;
    input.classList.toggle('bad', !!message);
    input.setAttribute('aria-invalid', String(!!message));
  };
}

export const rangeWarning = (input: HTMLInputElement) =>
  'Use ' + input.min + ' to ' + input.max + (input.step === '1' ? ' in whole numbers.' : '.');
