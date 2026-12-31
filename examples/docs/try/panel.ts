// The controls own no project files. Each reset creates a fresh example.
export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  return el;
}

export function panel(container: HTMLElement) {
  const view = element('div'),
    fields = element('div'),
    actions = element('div'),
    result = element('output');
  view.className = 'preview';
  fields.className = 'fields';
  actions.className = 'actions';
  result.setAttribute('aria-live', 'polite');
  container.append(view, result, fields, actions);

  function field(name: string, control: HTMLElement) {
    const label = element('label');
    label.append(element('span', name), control);
    fields.append(label);
    return label;
  }
  function range(name: string, min: number, max: number, step: number, value: number) {
    const control = element('input');
    Object.assign(control, { type: 'range', min, max, step, value });
    const label = field(name, control);
    control.setAttribute('aria-label', name);
    const number = element('b', control.value);
    label.firstElementChild!.append(number);
    control.oninput = () => {
      number.textContent = control.value;
    };
    return () => control.valueAsNumber;
  }
  function select(name: string, choices: string[]) {
    const box = element('select');
    for (const word of choices) box.append(element('option', word));
    field(name, box);
    return () => box.value;
  }
  function text(name: string, value: string, maxLength = 40) {
    const box = element('input');
    Object.assign(box, { type: 'text', value, maxLength });
    field(name, box);
    return () => box.value;
  }
  function button(name: string, run: () => void) {
    const b = element('button', name);
    b.type = 'button';
    b.onclick = run;
    actions.append(b);
    return b;
  }
  function say(message: string) {
    result.textContent = message;
  }
  function watch(update: () => void) {
    fields.oninput = update;
    update();
  }
  function steps(words: string[], active: number) {
    const row = element('div');
    row.className = 'sequence';
    words.forEach((word, i) => {
      const label = element('span', word);
      if (i === active) label.className = 'current';
      row.append(label);
    });
    view.replaceChildren(row);
  }
  return { view, range, select, text, button, say, watch, steps };
}
export type Example = (ui: ReturnType<typeof panel>) => void;
