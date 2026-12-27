import './score.css';
import './studio.css';
import { catalog, loadSong } from './library';
import { MUSIC_BYTES, musicChoices, readMusic, validateMusic } from '../../../src/experimental/sceneMusic';
import type { MusicDef } from '../../../src/audio/musicTypes';
import ferry from './night-ferry.json';
import { keepOriginal } from '../../../src/core/storage';
import { MusicPanel } from './music-panel';
import { draftKey, downloadScore } from './files';

export function startMusic() {
  const get = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as T;
  const status = get<HTMLOutputElement>('status');
  const name = get<HTMLInputElement>('name');
  const tempo = get<HTMLInputElement>('tempo');
  const preset = get<HTMLSelectElement>('preset');
  const past: string[] = [],
    future: string[] = [];
  const original = readMusic(JSON.stringify(ferry));

  const empty = {
    ...original,
    name: 'New score',
    score: [{ name: 'A', bars: [{}, {}, {}, {}] }],
    form: 'A',
    drumTracks: [],
  };
  const starters = [empty, original];
  const search = get<HTMLInputElement>('songSearch');
  function library() {
    const term = search.value.toLowerCase().trim();
    const placeholder = new Option('Load preset…', '');
    preset.replaceChildren(placeholder);
    if (!term) starters.forEach((track, i) => preset.add(new Option(track.name, String(i))));
    const groups = new Map<string, HTMLOptGroupElement>();
    for (const [i, [slug, title, group]] of catalog.entries()) {
      if (!(title + ' ' + group + ' ' + slug).toLowerCase().includes(term)) continue;
      if (!groups.has(group)) {
        const section = document.createElement('optgroup');
        section.label = group;
        groups.set(group, section);
        preset.append(section);
      }
      groups.get(group)!.append(new Option(title, String(i + starters.length)));
    }
    if (term)
      placeholder.textContent =
        preset.options.length > 1 ? 'Choose from ' + (preset.options.length - 1) + '…' : 'No matches';
  }
  search.oninput = library;
  library();
  get('sound').onclick = () => get('instruments').focus();
  let track = structuredClone(original);
  let saved: string | null = null;
  /** The stored draft, when it can't be read: kept under a name of its own before the first save replaces it. */
  let unread: string | null = null;
  try {
    unread = saved = localStorage.getItem(draftKey);
    if (saved) track = readMusic(saved);
    unread = null;
    status.textContent = saved ? 'Restored draft' : 'Starter score';
  } catch (e) {
    status.textContent = unread
      ? 'Draft not opened. ' + (e as Error).message.replace(/\.?$/, '. ') + 'It is kept.'
      : 'Draft unavailable · export a copy';
  }
  let last = JSON.stringify(track);
  let clean = saved && last !== JSON.stringify(original) ? '' : last;
  const panel = new MusicPanel(
    () => track,
    () => ({ master: 0.8, music: 0.75 }),
    {
      changed: commit,
      rerender: () => {
        commit();
        settings();
        panel.refresh();
      },
    },
  );
  get<HTMLElement>('score').append(panel.el);
  function persist() {
    get('undo').disabled = !past.length;
    get('redo').disabled = !future.length;
    try {
      if (localStorage.getItem(draftKey) !== saved) {
        status.textContent = 'Draft changed in another tab · export your copy';
        return;
      }
      if (unread !== null) keepOriginal(localStorage, draftKey, unread);
      unread = null;
      localStorage.setItem(draftKey, last);
      saved = last;
      status.textContent = 'Saved locally';
    } catch {
      status.textContent = 'Storage unavailable · export JSON';
    }
  }
  function commit() {
    const next = JSON.stringify(track);
    if (next === last) return;
    try {
      validateMusic(track);
    } catch (e) {
      track = readMusic(last);
      panel.reset();
      settings();
      status.textContent = String(e);
      return;
    }
    past.push(last);
    if (past.length > 48) past.shift();
    future.length = 0;
    last = next;
    persist();
  }
  function restore(from: string[], to: string[]) {
    if (!from.length) return;
    to.push(last);
    last = from.pop()!;
    track = readMusic(last);
    panel.reset();
    settings();
    persist();
  }
  get('undo').onclick = () => restore(past, future);
  get('redo').onclick = () => restore(future, past);
  function replace(next: MusicDef) {
    track = next;
    panel.reset();
    commit();
    settings();
  }
  let loadId = 0;
  preset.onchange = async () => {
    const id = preset.value;
    preset.value = '';
    if (
      !id ||
      (clean !== last && !confirm('Replace this draft? Undo brings it back. Export JSON to keep a separate copy.'))
    )
      return;
    const request = ++loadId,
      before = last,
      index = Number(id);
    preset.setAttribute('aria-busy', 'true');
    status.textContent = 'Opening song…';
    try {
      const next =
        index < starters.length
          ? readMusic(JSON.stringify(starters[index]))
          : await loadSong(index - starters.length);
      if (request !== loadId) return;
      if (last !== before) {
        status.textContent = 'Draft changed. Choose the song again.';
        return;
      }
      status.textContent = 'Opened ' + next.name;
      replace(next);
      clean = last;
    } catch (e) {
      if (request === loadId) status.textContent = 'Could not load song · ' + String(e);
    } finally {
      if (request === loadId) preset.removeAttribute('aria-busy');
    }
  };
  const file = get<HTMLInputElement>('file');
  get('import').onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    try {
      if (f.size > MUSIC_BYTES) throw Error('Maximum file size is 256 KiB');
      const request = ++loadId,
        before = last;
      preset.removeAttribute('aria-busy');
      const next = readMusic(await f.text());
      if (request === loadId && last === before) {
        replace(next);
        clean = last;
      }
    } catch (e) {
      status.textContent = 'Import failed · ' + String(e);
    }
  };
  get('export').onclick = () => {
    downloadScore(track);
    clean = last;
  };
  name.onchange = () => {
    track.name = name.value.trim() || track.name;
    name.value = track.name;
    commit();
  };
  tempo.onchange = () => {
    if (tempo.value && tempo.validity.valid) {
      track.pulseRate = tempo.valueAsNumber;
      commit();
      panel.sync();
    }
    tempo.value = String(track.pulseRate ?? 70);
  };

  function settings() {
    name.value = track.name;
    tempo.value = String(track.pulseRate ?? 70);
    const mix = get<HTMLElement>('mix');
    mix.replaceChildren();
    function append(label: string, input: HTMLElement, box = mix) {
      const row = document.createElement('label');
      row.append(label, input);
      box.append(row);
    }
    function choice(id: keyof typeof musicChoices, label: string) {
      const select = document.createElement('select');
      for (const item of musicChoices[id]) select.add(new Option(item, item));
      select.value = track[id] ?? (id === 'arpRate' ? '16ths' : musicChoices[id][0]);
      select.onchange = () => {
        Object.assign(track, { [id]: select.value });
        commit();
        panel.sync();
      };
      append(label, select);
    }
    function level(id: keyof MusicDef, label: string, defaultValue = 0, max = 1, min = 0, step = 0.01) {
      const input = document.createElement('input');
      const span = document.createElement('span');
      const out = document.createElement('output');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(track[id] ?? defaultValue);
      out.textContent = input.value;
      input.oninput = () => {
        Object.assign(track, { [id]: input.valueAsNumber });
        out.textContent = input.value;
      };
      input.onchange = () => {
        commit();
        if (id === 'barSteps' || id === 'drums') panel.sync();
      };
      span.append(input, out);
      append(label, span);
    }
    choice('use', 'Cue');
    level('level', 'Volume', 1, 4);
    level('barSteps', 'Steps / bar', 16, 32, 4, 1);
    if (track.score?.length) choice('scoreThen', 'After score');
    else choice('order', 'Order');
    choice('leadTone', 'Melody');
    level('lead', 'Lead gain');
    choice('leadStep', 'Lead step');
    choice('padTone', 'Pad');
    level('pad', 'Pad gain');
    level('swell', 'Swell', 2, 12, 0.1, 0.1);
    level('release', 'Release', 4, 15, 0.1, 0.1);
    choice('bellTone', 'Bells');
    level('bells', 'Bell gain');
    choice('bellStep', 'Bell step');
    level('bass', 'Bass');
    choice('basslineTone', 'Bassline');
    level('basslineLevel', 'Line gain', 0.7);
    level('drums', 'Drums', 0, 2);
    choice('compTone', 'Rhythm');
    level('comp', 'Rhythm gain');
    choice('counterTone', '2nd melody');
    level('counter', '2nd gain');
    choice('counterStep', '2nd step');
    level('duck', 'Kick ducks');
    level('swing', 'Swing', 0, 0.5);
    level('arp', 'Arpeggio');
    choice('arpTone', 'Arp tone');
    choice('arpRate', 'Arp rate');
    choice('arpMode', 'Arp mode');
    level('choir', 'Choir');
    level('pulse', 'Pulse');
    level('calls', 'Calls');
    level('crash', 'Crash');
    level('brightness', 'Brightness', 1, 2);
    level('air', 'Air', 0, 2);
    level('echo', 'Echo');
    level('space', 'Reverb');
    const palette = get<HTMLDetailsElement>('palette');
    palette.hidden = !!track.score?.length;
    const box = palette.querySelector('div')!;
    box.replaceChildren();
    for (const [i, chord] of (track.chords ?? []).entries()) {
      for (const id of ['notes', 'bass', 'bells'] as const) {
        const field = document.createElement('input');
        field.value = chord[id] ?? '';
        field.maxLength = 160;
        field.onchange = () => {
          chord[id] = field.value;
          commit();
          panel.sync();
        };
        append(String(i + 1) + ' ' + id, field, box);
      }
    }
  }
  settings();
  panel.sync();
  if (!saved) persist();
  document.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      get(e.shiftKey ? 'redo' : 'undo').click();
    } else if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      if (!e.repeat) panel.toggle();
    }
  });
  window.addEventListener('pagehide', () => panel.stop());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) panel.stop();
  });
}
