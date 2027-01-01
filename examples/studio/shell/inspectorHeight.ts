import { button, make } from '../project/sheet';

const sizes = ['Strip', 'Half', 'Full'];
const preference = 'fresnel.studio.inspectorHeight';

/** Keep the real controls in the sheet, including their validation and focus. */
export function inspectorHeight(panel: HTMLElement, compact: MediaQueryList) {
  const title = panel.querySelector('h2')!;
  const fields = panel.querySelector<HTMLElement>('#fields')!;
  const caption = make('span', 'Inspector', 'fieldCaption');
  title.firstChild!.replaceWith(caption);
  const bar = make('div', '', 'heights');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Inspector height');
  title.insertBefore(bar, title.firstElementChild);
  let level = 1;
  try {
    const saved = sizes.indexOf(localStorage.getItem(preference) ?? '');
    if (saved >= 0) level = saved;
  } catch {
    /* Private session. */
  }
  let last = '';
  function remember(e: Event) {
    if (!(e.target instanceof Element)) return;
    const field = e.target.closest('label')?.querySelector('[aria-label]') ?? e.target;
    const name = field.getAttribute('aria-label');
    if (name) {
      last = name;
      if (level === 0 && compact.matches) caption.textContent = last;
    }
  }
  fields.addEventListener('pointerdown', remember, true);
  fields.addEventListener('focusin', remember);
  function reveal() {
    caption.textContent = 'Inspector';
    if (!compact.matches || !panel.classList.contains('open')) return;
    const field =
      fields.querySelector<HTMLElement>('[aria-label="' + CSS.escape(last) + '"]') ??
      (level === 0
        ? (fields.querySelector<HTMLElement>('[aria-label="Rotation Y"]') ??
          fields.querySelector<HTMLElement>('.number input'))
        : null);
    if (!field?.getClientRects().length) return;
    if (level === 0) caption.textContent = field.getAttribute('aria-label') ?? 'Inspector';
    const y = field.getBoundingClientRect().top - title.getBoundingClientRect().bottom;
    const available = panel.clientHeight - title.offsetHeight;
    if (level === 0 || y < 0 || y + field.offsetHeight > available)
      panel.scrollTop += y - Math.max(0, (available - field.offsetHeight) / 2);
  }
  function resize(index: number, save = true) {
    level = Math.max(0, Math.min(index, sizes.length - 1));
    panel.dataset.height = sizes[level];
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(level === i)));
    if (save) {
      try {
        localStorage.setItem(preference, sizes[level]);
      } catch {
        /* Keep this session's choice. */
      }
      reveal();
    }
  }
  const buttons = sizes.map((name, i) => button(name, () => resize(i), name + ' inspector'));
  bar.append(...buttons);
  resize(level, false);

  let drag: { id: number; y: number; start: number } | undefined;
  title.onpointerdown = (e) => {
    if (!compact.matches || !e.isPrimary || e.button !== 0 || (e.target as Element).closest('.drawerClose')) return;
    drag = { id: e.pointerId, y: e.clientY, start: level };
  };
  // Only capture after deciding this isn't a tap on a height button.
  title.onpointermove = (e) => {
    if (drag?.id !== e.pointerId || !(e.buttons & 1)) return;
    if (Math.abs(e.clientY - drag.y) > 8) title.setPointerCapture(e.pointerId);
  };
  title.onpointerup = (e) => {
    if (drag?.id !== e.pointerId) return;
    const delta = drag.y - e.clientY;
    if (Math.abs(delta) >= 18) resize(drag.start + Math.sign(delta) * (Math.abs(delta) > innerHeight * 0.32 ? 2 : 1));
    drag = undefined;
  };
  title.onpointercancel = () => {
    drag = undefined;
  };
  // Moving between rows in the strip can hide the group heading (X, Y and Z repeat).
  panel.addEventListener('scroll', () => {
    if (level !== 0 || !compact.matches) return;
    const box = panel.getBoundingClientRect();
    const y = (title.getBoundingClientRect().bottom + box.bottom) / 2;
    const row = document.elementFromPoint(box.x + box.width / 2, y)?.closest('.line, label');
    const current = row?.querySelector('[aria-label="' + CSS.escape(last) + '"]') ?? row?.querySelector('[aria-label]');
    caption.textContent = current?.getAttribute('aria-label') ?? 'Inspector';
  });
  new ResizeObserver(reveal).observe(panel);
  return reveal;
}
