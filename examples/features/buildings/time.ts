import { dates, changeHistory, clocks, type History } from '../../../src/experimental/buildings/history';

export function historyFields(
  root: HTMLElement,
  read: () => History | undefined,
  write: (h: History) => void,
) {
  const fields = new Map<keyof History, HTMLInputElement>();
  for (const key of Object.keys(dates) as (keyof History)[]) {
    const date = key === 'built' || key === 'viewed';
    const label = document.createElement('label'),
      input = document.createElement('input'),
      value = document.createElement('output');
    label.textContent = dates[key];
    label.append(value, input);
    root.append(label);
    Object.assign(input, { type: 'range', min: date ? 1500 : 0, max: date ? 2100 : 100, step: 1 });
    input.setAttribute('aria-label', dates[key]);
    input.oninput = () => {
      write(changeHistory(read(), key, input.valueAsNumber));
      refresh();
    };
    fields.set(key, input);
  }
  function refresh() {
    const h = read();
    for (const [k, input] of fields) {
      input.value = String((h ?? clocks)[k]);
      input.previousElementSibling!.textContent = h ? input.value : 'Original';
    }
  }
  refresh();
  return refresh;
}
