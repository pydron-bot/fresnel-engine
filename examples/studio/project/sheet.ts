/** Small dialogs: a sheet from the bottom of a phone, a box in the middle of a wide screen. */
export function make<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}
export function button(text: string, act: () => unknown, label = '', className = '') {
  const b = make('button', text, className);
  b.type = 'button';
  if (label) b.setAttribute('aria-label', label);
  b.onclick = () => void act();
  return b;
}
export interface Choice<T> {
  label: string;
  note?: string;
  value: T;
  /** Takes something away. */
  danger?: boolean;
}
export function sheet<T>(title: string, text: string, fill: (box: HTMLElement, done: (value: T) => void) => void, cancel = 'Cancel'): Promise<T | undefined> {
  return new Promise((resolve) => {
    const dialog = make('dialog', '', 'sheet');
    const heading = make('h2', title);
    heading.id = 'sheet-title';
    dialog.setAttribute('aria-labelledby', heading.id);
    dialog.append(heading);
    if (text) for (const part of text.split('\n\n')) dialog.append(make('p', part));
    let answer: T | undefined;
    fill(dialog, (value) => {
      answer = value;
      dialog.close();
    });
    dialog.append(button(cancel, () => dialog.close(), '', 'quiet'));
    // A tap beside the sheet closes it too. Its own edges are not beside it, nor is a drag that only ends there.
    let beside = false;
    dialog.onpointerdown = (e) => {
      const r = dialog.getBoundingClientRect();
      beside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    dialog.onclick = (e) => {
      if (beside && e.target === dialog) dialog.close();
    };
    dialog.onclose = () => {
      dialog.remove();
      resolve(answer);
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}
/** Undefined when it was closed without choosing. */
export const choose = <T>(title: string, text: string, choices: readonly Choice<T>[], cancel?: string) =>
  sheet<T>(title, text, (box, done) => {
    const list = make('div', '', 'choices');
    for (const c of choices) {
      const b = button('', () => done(c.value), '', c.danger ? 'danger' : '');
      b.append(make('span', c.label));
      if (c.note) b.append(make('small', c.note));
      list.append(b);
    }
    box.append(list);
  }, cancel);
export const ask = (title: string, label: string, value: string, action: string, optional = false) =>
  sheet<string>(title, '', (box, done) => {
    const form = make('form');
    const field = make('label', label);
    const input = make('input');
    input.value = value;
    input.maxLength = 100;
    input.autocomplete = 'off';
    field.append(input);
    const go = make('button', action, 'primary');
    form.append(field, go);
    form.onsubmit = (e) => {
      e.preventDefault();
      if (input.value.trim() || optional) done(input.value.trim());
    };
    input.required = !optional;
    box.append(form);
    queueMicrotask(() => input.select());
  });
export function download(blob: Blob, name: string) {
  const a = make('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}
export function pickFile(accept: string): Promise<File | undefined> {
  return new Promise((resolve) => {
    const input = make('input');
    input.type = 'file';
    input.accept = accept;
    input.hidden = true;
    const done = (file?: File) => {
      input.remove();
      resolve(file);
    };
    input.onchange = () => done(input.files?.[0]);
    input.addEventListener('cancel', () => done());
    document.body.append(input);
    input.click();
  });
}
export const size = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`);
export function when(at: number) {
  const d = new Date(at);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '\u00a0');
  return d.toDateString() === new Date().toDateString() ? `today ${time}` : `${d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}`;
}
