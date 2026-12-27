import { MUSIC_LAYERS, MUSIC_OVERLAYS, type MusicDef } from '../../../src/audio/musicTypes';
import { musicChoices } from '../../../src/experimental/sceneMusic';
import { feedback, refusal, settle, noteWarning, layerWarning, rangeWarning } from './feedback';
import { inactive } from './controls';

const layers = [...MUSIC_LAYERS, ...MUSIC_OVERLAYS];
const element = <K extends keyof HTMLElementTagNameMap>(k: K, s = '') => {
  const node = document.createElement(k);
  node.textContent = s;
  return node;
};
type Range = readonly [number, number, number];
type Save = (k: keyof MusicDef, rebuild?: boolean) => void;

function field(
  parent: HTMLElement,
  label: string,
  value: string | number | undefined,
  placeholder: string,
  change: (text: string) => void,
  range?: Range,
  required = false,
) {
  const row = element('label', label),
    input = element('input');
  if (range) {
    input.type = 'number';
    input.min = String(range[0]);
    input.max = String(range[1]);
    input.step = String(range[2]);
  } else input.maxLength = 256;
  input.placeholder = placeholder;
  input.value = String(value ?? '');
  input.required = required;
  row.append(input);
  const warn = feedback(input, row);
  const check = () =>
    warn(['Notes', 'Bells', 'Bass'].includes(label) ? noteWarning(input.value, placeholder === 'E5 - . D5') : '');
  check();
  input.oninput = check;
  let last = input.value;
  input.onchange = () => {
    const text = input.value.trim();
    if (
      input.validity.badInput ||
      input.validity.rangeOverflow ||
      input.validity.rangeUnderflow ||
      (range?.[2] === 1 && !Number.isInteger(Number(text))) ||
      (!text && required)
    ) {
      warn(range ? rangeWarning(input) : 'Enter a value.');
      input.value = last;
      return;
    }
    const refused =
      placeholder === 'C3 E3 G3' ? refusal('chord', text) : label === 'Ostinato' ? refusal('figure', text) : '';
    if (refused) {
      warn(refused);
      input.value = last;
      return;
    }
    change(text);
    input.value = last = text;
    check();
  };
  parent.append(row);
  return input;
}
function button(parent: HTMLElement, name: string, click: () => void) {
  const b = element('button', name);
  b.onclick = click;
  parent.append(b);
  return b;
}

export function parts(root: HTMLElement, d: MusicDef, save: Save) {
  const opened = new Set(Array.from(root.querySelectorAll('details[open]'), (el) => el.id));
  root.replaceChildren();
  const refresh: (() => void)[] = [];
  function section(key: keyof MusicDef, title: string, help: string) {
    const box = element('details');
    box.id = 'part-' + key;
    box.open = opened.has(box.id);
    box.dataset.field = key;
    const about = element('p', inactive(key, d) || help);
    refresh.push(() => {
      about.textContent = inactive(key, d) || help;
    });
    box.append(element('summary', title), about);
    root.append(box);
    return box;
  }
  function list(key: 'chords' | 'sections' | 'melody', name: string, title: string, help: string, max: number) {
    const box = section(key, title, help);
    const rows = d[key] ?? [];
    function rebuild(index: number) {
      save(key, true);
      const box = root.querySelector<HTMLElement>('#part-' + key)!;
      const rows = box.querySelectorAll<HTMLElement>('.part');
      (rows[Math.min(index, rows.length - 1)] ?? box.querySelector<HTMLElement>(':scope > button'))?.focus();
    }
    rows.forEach((_, i) => {
      const row = element('div');
      row.className = 'part';
      const label = element('strong', name + ' ' + (i + 1));
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', label.textContent!);
      row.tabIndex = -1;
      row.append(label);
      if (key === 'chords') {
        const chord = d.chords![i];
        field(
          row,
          'Notes',
          chord.notes,
          'C3 E3 G3',
          (v) => {
            chord.notes = v;
            save(key);
          },
          undefined,
          true,
        );
        for (const k of ['bass', 'bells'] as const)
          field(
            row,
            k === 'bass' ? 'Bass' : 'Bells',
            chord[k],
            k === 'bass' ? 'Root down one octave' : 'Chord up two octaves',
            (v) => {
              if (v) chord[k] = v;
              else delete chord[k];
              save(key);
            },
          );
      } else if (key === 'melody') {
        const phrase = d.melody![i];
        field(
          row,
          'Notes',
          phrase.notes,
          'E5 - . D5',
          (v) => {
            phrase.notes = v;
            save(key);
          },
          undefined,
          true,
        );
      } else {
        const s = d.sections![i];
        field(
          row,
          'Chords',
          s.chords,
          '',
          (v) => {
            s.chords = Number(v);
            save(key);
          },
          [1, 32, 1],
          true,
        );
        const chips = element('div');
        chips.className = 'partLayers';
        const active = new Set(
          s.layers
            .toLowerCase()
            .split(/[\s,]+/)
            .filter(Boolean),
        );
        for (const layer of MUSIC_LAYERS) {
          const b = button(chips, layer, () => {
            if (active.has(layer)) active.delete(layer);
            else active.add(layer);
            s.layers = Array.from(active).join(' ');
            warn(layerWarning(s.layers));
            b.setAttribute('aria-pressed', String(active.has(layer)));
            save(key);
          });
          b.setAttribute('aria-pressed', String(active.has(layer)));
        }
        chips.setAttribute('role', 'group');
        chips.setAttribute('aria-label', 'Section layers');
        row.append(chips);
        const warn = feedback(chips, row);
        warn(layerWarning(s.layers));
      }
      const actions = element('div');
      actions.className = 'actions';
      for (const delta of [-1, 1]) {
        const to = i + delta;
        button(actions, delta < 0 ? 'Earlier' : 'Later', () => {
          [rows[i], rows[to]] = [rows[to], rows[i]];
          rebuild(to);
        }).disabled = to < 0 || to >= rows.length;
      }
      button(actions, 'Remove', () => {
        rows.splice(i, 1);
        if (!rows.length) delete d[key];
        rebuild(i);
      }).disabled = key === 'chords' && !d.score?.length && rows.length === 1;
      row.append(actions);
      box.append(row);
    });
    button(box, 'Add ' + name.toLowerCase(), () => {
      if (key === 'chords') (d.chords ??= []).push({ notes: 'C3 E3 G3' });
      else if (key === 'sections') (d.sections ??= []).push({ chords: 4, layers: 'pad bass bells' });
      else (d.melody ??= []).push({ notes: 'E5 - . D5' });
      rebuild((d[key]?.length ?? 1) - 1);
    }).disabled = rows.length >= max;
  }
  list('chords', 'Chord', 'Chord palette', 'The first chord is home. Write notes from low to high.', 12);
  list(
    'sections',
    'Section',
    'Mood sections',
    'Choose the layers that play for each run of chords. With no sections all parts can play.',
    12,
  );
  list(
    'melody',
    'Phrase',
    'Melody phrases',
    'Use note names, a dash to hold and a dot to rest. Raise the lead level to hear these.',
    64,
  );

  if (d.score?.length) {
    const box = root.querySelector<HTMLElement>('#part-chords')!;
    const free = button(box, 'Use palette without score', () => {
      if (!confirm('Remove the written bars and play this palette as a free mood? Undo restores the score.'))
        return;
      delete d.score;
      delete d.form;
      save('score', true);
    });
    free.disabled = !d.chords?.length;
    if (free.disabled) box.append(element('p', 'Add a chord to switch to a free mood.'));
  }
  const routing = section(
    'sends',
    'Layer sends',
    'Send extra sound from each layer to the hall and echo. Empty boxes send nothing extra.',
  );
  const choice = element('select');
  choice.setAttribute('aria-label', 'Send from');
  for (const layer of layers) choice.add(new Option(layer, layer));
  const pair = element('div');
  function showPair() {
    const layer = layers[choice.selectedIndex];
    pair.replaceChildren();
    const inputs = ['Hall', 'Echo'].map((label, i) =>
      field(
        pair,
        label,
        d.sends?.[layer]?.[i],
        '0',
        () => {
          if (inputs.every((e) => !e.value)) {
            if (d.sends) {
              delete d.sends[layer];
              if (!Object.keys(d.sends).length) delete d.sends;
            }
          } else (d.sends ??= {})[layer] = [Number(inputs[0].value), Number(inputs[1].value)];
          save('sends');
        },
        [0, 2, 0.05],
      ),
    );
  }
  choice.onchange = showPair;
  showPair();
  routing.append(choice, pair);
  const extra = section(
    'overlays',
    'Game layers',
    'Games fade these layers in during play. Drive and ostinato need a written score. Clear all overrides to remove game layers.',
  );
  type Overlay = NonNullable<MusicDef['overlays']>;
  function overlay(
    key: keyof Overlay,
    label: string,
    placeholder: string,
    range?: Range,
    options?: readonly string[],
  ) {
    const value = d.overlays?.[key];
    const change = (raw: string) => {
      if (raw) Object.assign((d.overlays ??= {}), { [key]: range ? Number(raw) : raw });
      else if (d.overlays) {
        delete d.overlays[key];
        if (!Object.keys(d.overlays).length) delete d.overlays;
      }
      save('overlays');
    };
    if (options) {
      const select = element('select');
      const row = element('label', label);
      select.add(new Option(placeholder, ''));
      for (const opt of options) select.add(new Option(opt, opt));
      select.value = String(value ?? '');
      select.onchange = () => change(select.value);
      row.append(select);
      extra.append(row);
      return select;
    }
    return field(extra, label, value, placeholder, change, range);
  }
  overlay('drive', 'Drive beat', 'No beat', undefined, Object.keys(d.beats ?? {}));
  overlay('driveLevel', 'Drive level', '0.8', [0, 4, 0.05]);
  overlay('ostinato', 'Ostinato', '1 . 3 . 2 . 3 .');
  overlay('ostinatoTone', 'Tone', 'Auto · bowed', undefined, musicChoices.arpTone);
  overlay('ostinatoLevel', 'Pattern gain', '0.6', [0, 4, 0.05]);
  overlay('ostinatoShift', 'Octave', '0', [-4, 4, 1]);
  const pulse = overlay('pulse', 'Pulse', String(d.pulse), [0, 4, 0.05]) as HTMLInputElement;
  refresh.push(() => {
    pulse.placeholder = String(d.pulse);
  });
  /** What these fields say about the other settings. Nothing is replaced: a finger may be on one. */
  return () => settle(() => refresh.forEach((fn) => fn()));
}
