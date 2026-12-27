import { groups, inactive, type Control } from './controls';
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
    key === 'chordMax'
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
    const raw = input.value.trim();
    if (
      (!optional && !raw) ||
      input.validity.badInput ||
      input.validity.rangeOverflow ||
      input.validity.rangeUnderflow ||
      (range?.[2] === 1 && !Number.isInteger(Number(raw)))
    ) {
      input.reportValidity();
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
  controls.append(input);
  if (unit) controls.append(el('small', unit));
  if (optional && !options) {
    const reset = el('button', '↺');
    reset.setAttribute('aria-label', 'Use default for ' + label);

    reset.onclick = () =>
      write(() => {
        delete d[key];
      }, key);
    controls.append(reset);
  }
  item.append(title, info, controls, hint, note);
  parent.append(item);
  return () => {
    const why = inactive(key, d),
      auto = fallback(),
      v = d[key];
    input.value = initial = v === undefined ? '' : bool ? (v ? 'On' : 'Off') : String(v);
    if (optional) {
      if (input instanceof HTMLSelectElement) input.options[0].textContent = 'Auto · ' + auto;
      else {
        input.placeholder = String(auto);
        const reset = controls.querySelector('button')!;
        reset.disabled = v === undefined;
        reset.title = 'Use default · ' + auto;
      }
    }
    note.textContent = [
      why,
      optional && !options ? (v === undefined ? 'Auto · ' : 'Default · ') + auto + (unit ? ' ' + unit : '') : '',
    ]
      .filter(Boolean)
      .join(' ');
    note.hidden = !note.textContent;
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
      const v = d[fields[0].key] ?? fields[0].fallback;
      value.textContent = typeof v === 'number' ? (v ? Math.round(v * 100) + '%' : 'Off') : String(v);
      if (name === 'Room and echo') value.textContent = 'Room · ' + (d.room ?? 6.5) + ' s';
      if (name === 'Chords' && d.score?.length) value.textContent = 'Score';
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
}
