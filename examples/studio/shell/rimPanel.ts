import { button, make } from '../project/sheet';
import type { Coat } from '../../../src/experimental/materialsShelf/coats';

let copied: Coat['rim'];

export type LightCheck = 'Scene' | 'Noon' | 'Night';

/** Only the switch changes the shader. Keep values while toggling within this edit. */
export function rimPanel(
  initial: Coat['rim'],
  update: (value: Coat['rim']) => void,
  light: (mode: LightCheck) => void,
) {
  const panel = make('details', '', 'rimLight');
  const settings = { ...(initial ?? { color: '#ffe1aa', strength: 0.42, exponent: 3 }) };
  let enabled = !!initial;
  const toggle = button('', () => {
    enabled = !enabled;
    refresh();
    update(enabled ? { ...settings } : undefined);
  }, 'Enable rim light');
  const tint = make('input');
  tint.type = 'color';
  tint.value = settings.color;
  tint.setAttribute('aria-label', 'Rim color');
  tint.oninput = () => {
    copy.textContent = 'Copy rim';
    settings.color = tint.value;
    update({ ...settings });
  };
  const row = make('section');
  row.append(toggle, tint);
  const sliders = make('div', '', 'setControls');
  const slider = (name: string, value: number, min: number, max: number, change: (v: number) => void) => {
    const label = make('label', name);
    const out = make('output');
    const input = make('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = '0.01';
    input.value = String(value);
    input.setAttribute('aria-label', 'Rim ' + name.toLowerCase());
    input.oninput = () => {
      copy.textContent = 'Copy rim';
      change(input.valueAsNumber);
      out.value = input.value;
      update({ ...settings });
    };
    out.value = input.value;
    label.append(out, input);
    sliders.append(label);
    return input;
  };
  const strength = slider('Strength', settings.strength, 0, 4, (v) => (settings.strength = v));
  const width = slider('Width', 10.5 - settings.exponent, 0.5, 10, (v) => (settings.exponent = 10.5 - v));
  width.dir = 'rtl';
  const transfer = make('section');
  const copy = button('Copy rim', () => {
    copied = { ...settings };
    paste.disabled = false;
    copy.textContent = 'Copied';
  });
  const paste = button('Paste rim', () => {
    if (!copied) return;
    enabled = true;
    Object.assign(settings, copied);
    tint.value = settings.color;
    strength.value = String(settings.strength);
    width.value = String(10.5 - settings.exponent);
    for (const input of [strength, width]) input.previousElementSibling!.textContent = input.value;
    refresh();
    update({ ...settings });
  });
  transfer.append(copy, paste);
  function refresh() {
    copy.disabled = !enabled;
    paste.disabled = !copied;
    toggle.textContent = enabled ? 'On' : 'Off';
    toggle.setAttribute('aria-pressed', String(enabled));
    tint.disabled = strength.disabled = width.disabled = !enabled;
  }
  refresh();
  const comparison = make('section');
  comparison.setAttribute('aria-label', 'Preview lighting');
  for (const time of ['Scene', 'Noon', 'Night'] as const) {
    const choice = button(time, () => {
      light(time);
      for (const b of comparison.children) b.setAttribute('aria-pressed', String(b === choice));
    }, 'Preview ' + time.toLowerCase());
    choice.setAttribute('aria-pressed', String(time === 'Scene'));
    comparison.append(choice);
  }
  panel.append(make('summary', 'Rim light'), row, sliders,
    make('small', 'Width runs from wide to narrow. Keep strength low for realism. Edges glow in dark corners too. Best on rounded shapes.'),
    transfer, comparison);
  return panel;
}
