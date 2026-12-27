import { feedback, settle, layersOf, layerWarning, tidyKey, rangeWarning } from './feedback';
import { MUSIC_LAYERS } from '../../../src/audio/musicTypes';
import { drumDefault, summary, groups, inactive, type Control } from './controls';
import { type MusicDef } from '../../../src/audio/musicTypes';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

type Write = (change: () => void, key: keyof MusicDef) => void;
function row(parent: HTMLElement, d: MusicDef, c: Control, write: Write) {
  const { key, label, options, range, unit, help } = c;
  const item = el('div'),
    title = el('label', label),
    info = el('button', '?'),
    hint = el('p'),
    note = el('small');
  item.className = 'setting';
  title.htmlFor = 'mix-' + key;
  info.className = 'explain';
  info.setAttribute('aria-label', 'Help with ' + label);
  hint.id = 'help-' + key;
  hint.textContent =
    help + (range ? ' Range ' + range[0] + ' to ' + range[1] + (unit ? ' ' + unit : '') + '.' : '');
  info.setAttribute('aria-controls', hint.id);
  info.setAttribute('aria-expanded', 'false');
  hint.hidden = true;
  info.onclick = () => {
    hint.hidden = !hint.hidden;
    if (!hint.hidden) hint.scrollIntoView({ block: 'nearest' });
    info.setAttribute('aria-expanded', String(!hint.hidden));
  };
  const input = options ? el('select') : el('input');
  input.id = title.htmlFor;
  input.dataset.field = key;
  input.setAttribute('aria-describedby', hint.id);
  const optional = c.fallback !== undefined;
  const fallback = () =>
    key === 'drums'
      ? drumDefault(d)
      : key === 'chordMax'
        ? (d.chordMin ?? 12)
        : key === 'bellGapMax'
          ? (d.bellGapMin ?? 3)
          : key === 'counterStep'
            ? (d.leadStep ?? '8ths')
            : c.fallback;
  const value = d[key];
  const bool = key === 'echoSync' || key === 'swingAll';
  if (input instanceof HTMLSelectElement) {
    if (optional) input.add(new Option('', ''));
    for (const option of options!) input.add(new Option(option, option));
    input.value = value === undefined ? '' : bool ? (value ? 'On' : 'Off') : String(value);
  } else {
    if (range) {
      input.type = 'number';
      input.min = String(range[0]);
      input.max = String(range[1]);
      input.step = String(range[2]);
      if (range[0] >= 0) input.inputMode = range[2] === 1 ? 'numeric' : 'decimal';
    } else input.maxLength = key === 'key' ? 32 : 256;

    input.required = !optional;
    input.value = value === undefined ? '' : String(value);
  }
  let initial = input.value;
  input.onchange = () => {
    let raw = input.value.trim();
    warn('');
    if (key === 'key' && raw) {
      const normalized = tidyKey(raw);
      if (!normalized) {
        warn('Unknown key “' + raw + '”. Kept the previous value. Try A minor.');
        input.value = initial;
        return;
      }
      raw = normalized;
    }
    if (
      (!optional && !raw) ||
      input.validity.badInput ||
      input.validity.rangeOverflow ||
      input.validity.rangeUnderflow ||
      (range?.[2] === 1 && !Number.isInteger(Number(raw)))
    ) {
      warn(range && input instanceof HTMLInputElement ? rangeWarning(input) : 'Enter a value.');
      input.value = initial;
      return;
    }
    write(() => {
      if (!raw) delete d[key];
      else Object.assign(d, { [key]: bool ? raw === 'On' : range ? Number(raw) : raw });
    }, key);
  };
  const controls = el('div');
  controls.className = 'value';
  let slider: HTMLInputElement | undefined;
  if (range && range[2] <= 0.05 && range[1] - range[0] <= 4) {
    slider = el('input');
    slider.type = 'range';
    slider.setAttribute('aria-label', label + ' slider');
    [slider.min, slider.max, slider.step] = range.map(String);
    // Heard while dragging, saved on release. A drag that ends where it began, or turns into a scroll, changes nothing.
    const bar = slider;
    let from: { value: unknown; bar: string; box: string } | null = null;
    const back = () => {
      if (!from) return;
      if (from.value === undefined) delete d[key];
      else Object.assign(d, { [key]: from.value });
      bar.value = from.bar;
      input.value = from.box;
      from = null;
    };
    let at = bar.value;
    bar.onpointerdown = () => {
      at = bar.value;
    };
    bar.oninput = () => {
      from ??= { value: d[key], bar: at, box: input.value };
      input.value = bar.value;
      Object.assign(d, { [key]: bar.valueAsNumber });
    };
    bar.onchange = () => {
      from = null;
      input.value = bar.value;
      input.dispatchEvent(new Event('change'));
    };
    bar.onpointerup = () =>
      setTimeout(() => {
        if (from && bar.value === from.bar) back();
      });
    bar.onpointercancel = back;
    controls.append(slider);
  }
  controls.append(input);
  if (unit) controls.append(el('small', unit));
  if (optional && !options) {
    const reset = el('button', '↺');
    reset.setAttribute('aria-label', 'Use default for ' + label);

    reset.onclick = () => {
      warn('');
      write(() => {
        delete d[key];
      }, key);
      input.focus();
    };
    controls.append(reset);
  }
  item.append(title, info, controls, hint, note);
  const warn = feedback(input, item);
  const chips = el('div');
  if (key === 'scoreThenLayers') {
    chips.className = 'partLayers';
    for (const name of MUSIC_LAYERS) {
      const button = el('button', name);
      button.onclick = () => {
        const names = layersOf(d.scoreThenLayers || String(fallback()));
        if (!names.delete(name)) names.add(name);
        write(() => {
          d.scoreThenLayers = [...names].join(' ');
        }, key);
      };
      chips.append(button);
    }
    item.append(chips);
  }
  parent.append(item);
  let told = false;
  return () => {
    const why = inactive(key, d),
      auto = fallback(),
      v = d[key];
    input.value = initial = v === undefined ? '' : bool ? (v ? 'On' : 'Off') : String(v);
    if (slider) slider.value = String(v ?? auto);
    if (key === 'scoreThenLayers') {
      const names = layersOf(d.scoreThenLayers || String(auto));
      for (const button of chips.querySelectorAll('button')) {
        const active = names.has(button.textContent!);
        button.setAttribute('aria-pressed', String(active));
        button.disabled = active && names.size === 1;
      }
      warn(layerWarning(input.value));
    }
    if (optional) {
      if (input instanceof HTMLSelectElement) input.options[0].textContent = 'Auto · ' + auto;
      else {
        input.placeholder = String(auto);
        const reset = controls.querySelector('button')!;
        reset.disabled = v === undefined;
        reset.title = 'Use default · ' + auto;
      }
    }
    const text = [
      why,
      optional && !options ? (v === undefined ? 'Auto · ' : 'Default · ') + auto + (unit ? ' ' + unit : '') : '',
    ]
      .filter(Boolean)
      .join(' ');
    const say = () => {
      note.textContent = text;
      note.hidden = !text;
    };
    if (!told) say();
    else if (note.textContent !== text) settle(say);
    told = true;
  };
}

export function soundControls(root: HTMLElement, d: MusicDef, save: (key: keyof MusicDef) => void) {
  const open = new Set(Array.from(root.querySelectorAll<HTMLDetailsElement>('details[open]'), (s) => s.id));
  const tips = new Set(Array.from(root.querySelectorAll('p[id]:not([hidden])'), (p) => p.id));
  const refresh: (() => void)[] = [];
  const update = () => refresh.forEach((fn) => fn());
  const write: Write = (change, key) => {
    change();
    save(key);
    update();
  };
  const had = document.activeElement?.closest<HTMLElement>('#' + root.id + ' .setting');
  const place = had ? [...had.querySelectorAll('input,select,button')].indexOf(document.activeElement!) : -1;
  const field = had?.querySelector<HTMLElement>('[data-field]')?.dataset.field;
  root.replaceChildren();
  for (const [name, fields] of Object.entries(groups)) {
    const group = el('details');
    group.id = 'instrument-' + name.replaceAll(' ', '-').toLowerCase();
    group.open = open.has(group.id);
    const heading = el('summary', name),
      value = el('small'),
      grid = el('div');
    grid.className = 'soundGrid';
    heading.append(value);
    group.append(heading, grid);
    refresh.push(() => {
      value.textContent = summary(name, d);
    });
    for (const field of fields) refresh.push(row(grid, d, field, write));
    for (const tip of group.querySelectorAll<HTMLParagraphElement>('p[id]'))
      if (tips.has(tip.id)) {
        tip.hidden = false;
        group.querySelector('[aria-controls="' + tip.id + '"]')?.setAttribute('aria-expanded', 'true');
      }
    root.append(group);
  }
  update();
  // Undo builds these anew: the keyboard stays where it was.
  if (had)
    root
      .querySelector('[data-field="' + field + '"]')
      ?.closest('.setting')!
      .querySelectorAll<HTMLElement>('input,select,button')
      [place]?.focus({ preventScroll: true });
  return update;
}
