export function tag<K extends keyof HTMLElementTagNameMap>(key: K, text?: string, style?: string) {
  const el = document.createElement(key);
  if (text) el.textContent = text;
  if (style) el.className = style;
  return el;
}
export function button(label: string, action: () => void, style = '', disabled = false) {
  const el = tag('button', label, style);
  const name = ({'↑':'Move goal up','↓':'Move goal down','↤':'Rewind preview'} as Record<string,string>)[label];
  if (name) el.setAttribute('aria-label', name);
  el.onclick = action;
  el.disabled = disabled;
  return el;
}
export function row(...children: HTMLElement[]) {
  const el = tag('div', '', 'row');
  el.append(...children);
  return el;
}
function label(name: string, el: HTMLElement) {
  const l = tag('label', name);
  el.setAttribute('aria-label', name);
  l.append(el);
  return l;
}
export function input<T extends string | number>(name: string, value: T, apply: (v: T) => void) {
  const el = tag('input');
  el.type = typeof value === 'number' ? 'number' : 'text';
  el.value = String(value);
  el.onchange = () => {
    if (!el.value.trim()) {
      el.value = String(value);
      return;
    }
    apply((typeof value === 'number' ? Number(el.value) : el.value.trim()) as T);
  };
  return label(name, el);
}
export function pick(name: string, value: string, options: string[][], apply: (value: string) => void) {
  const el = tag('select');
  for (const [v, k] of options) el.add(new Option(k, v));
  el.value = value;
  el.onchange = () => apply(el.value);
  return label(name, el);
}
