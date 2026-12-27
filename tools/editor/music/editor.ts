import './score.css';
import './studio.css';
import { catalog, loadSong } from './library';
import { MUSIC_BYTES, readMusic, validateMusic } from '../../../src/experimental/sceneMusic';
import type { MusicDef } from '../../../src/audio/musicTypes';
import ferry from './night-ferry.json';
import { keepOriginal } from '../../../src/core/storage';
import { feedback, rangeWarning } from './feedback';
import { parts } from './parts';
import { soundControls } from './sound';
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
  get('sound').onclick = () => {
    get('instruments').focus({ preventScroll: true });
    get('instruments').scrollIntoView();
  };
  get('backScore').onclick = () => get('score').scrollIntoView();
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
      changed: () => {
        commit();
        refreshMix();
      },
      rerender: () => {
        commit();
        settings();
        panel.refresh();
      },
    },
  );
  get<HTMLElement>('score').append(panel.el);
  const listen = get('listen');
  listen.onclick = () => panel.toggle();
  const syncListen = () => {
    listen.textContent = panel.el.querySelector('.mp-play')!.textContent;
  };
  syncListen();
  new MutationObserver(syncListen).observe(panel.el.querySelector('.mp-play')!, { childList: true });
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
      panel.sync();
      settings();
      status.textContent = 'Change not kept. ' + (e as Error).message;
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
    const before = track;
    track = readMusic(last);
    panel.restore(before);
    settings();
    persist();
  }
  get('undo').onclick = () => restore(past, future);
  get('redo').onclick = () => restore(future, past);
  function replace(next: MusicDef) {
    track = next;
    panel.reset(true);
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
      search.value = '';
      library();
      clean = last;
    } catch (e) {
      if (request === loadId) status.textContent = 'Song not opened. ' + (e as Error).message;
    } finally {
      if (request === loadId) preset.removeAttribute('aria-busy');
    }
  };
  search.onkeydown = (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    if (preset.options.length === 2) {
      preset.selectedIndex = 1;
      preset.dispatchEvent(new Event('change'));
    } else preset.focus();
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
      status.textContent = 'Import failed · ' + (e as Error).message;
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
  const tempoWarning = feedback(tempo, tempo.parentElement!);
  tempo.onchange = () => {
    tempoWarning(tempo.validity.valid ? '' : rangeWarning(tempo));
    if (tempo.validity.valid) {
      if (tempo.value) track.pulseRate = tempo.valueAsNumber;
      else delete track.pulseRate;
      commit();
      panel.soundChanged('pulseRate');
      refreshMix();
    }
    tempo.placeholder = '70';
    tempo.value = track.pulseRate === undefined ? '' : String(track.pulseRate);
  };

  let refreshMix: () => void, refreshParts: () => void;
  function settings() {
    name.value = track.name;
    tempo.placeholder = '70';
    tempo.value = track.pulseRate === undefined ? '' : String(track.pulseRate);
    const mix = get<HTMLElement>('mix');
    function change(key: keyof MusicDef, rebuild = false) {
      commit();
      if (rebuild) settings();
      else if (key === 'pulse' || key === 'scoreThen') refreshParts();
      else if (['overlays', 'chords', 'sections', 'melody'].includes(key)) refreshMix();
      if (key === 'score') panel.reset(true);
      else panel.soundChanged(key);
    }
    refreshMix = soundControls(mix, track, change);
    refreshParts = parts(get('parts'), track, change);
    const preview = get<HTMLInputElement>('previewLayers');
    preview.onchange = () => panel.previewLayers(preview.checked);
    panel.previewLayers(preview.checked);
  }
  settings();
  panel.sync();
  if (!saved) persist();
  document.addEventListener('keydown', (e) => {
    const field = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
    // A text field undoes its own typing. A slider or a menu has nothing of its own to undo.
    if (field && !e.target.matches('select,[type=range],[type=checkbox]')) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      get(e.shiftKey ? 'redo' : 'undo').click();
    } else if (
      e.code === 'Space' &&
      !(e.target instanceof Element && e.target.closest('button,summary,a,textarea,select,[type=checkbox]'))
    ) {
      e.preventDefault();
      if (!e.repeat) panel.toggle();
    }
  });
  window.addEventListener('pagehide', () => panel.stop());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) panel.stop();
  });
}
