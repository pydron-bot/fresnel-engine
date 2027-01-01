import './keyboard.css';

// Native modal dialogs handle Tab and Escape. Some designers remove the dialog
// directly or redraw the button that opened it, bypassing native focus return.
const focusable = 'button, input, textarea, select, a[href], summary, [tabindex]';
const usable = (el: HTMLElement) =>
  el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[hidden],[inert]') && !!el.getClientRects().length;
function first(root: Element) {
  for (const el of root.querySelectorAll<HTMLElement>(focusable)) if (usable(el)) return el;
}
function remember(el: HTMLElement) {
  const scope = el.closest('dialog, .panel, #toolbar, header, main, nav') ?? document.body;
  const id = el.id,
    name = el.getAttribute('aria-label'),
    label = el.textContent;
  return () => {
    if (el.isConnected && usable(el)) return el;
    if (id) return document.getElementById(id);
    if (!scope.isConnected) return;
    if (name) return scope.querySelector<HTMLElement>('[aria-label="' + CSS.escape(name) + '"]');
    if (label && el.tagName === 'BUTTON')
      return [...scope.querySelectorAll('button')].find((b) => b.textContent === label);
  };
}
export function keyboardAccess() {
  let keys = false;
  document.addEventListener(
    'pointerdown',
    () => {
      keys = false;
    },
    true,
  );
  document.addEventListener(
    'keydown',
    (event) => {
      keys = true;
      if (event.key !== 'F6' || event.ctrlKey || event.metaKey || event.altKey) return;
      const doc = (event.target as Element).closest('dialog') ?? document;
      const groups =
        doc === document
          ? 'body > header, #tree, #toolbar, #view, #inspector, #assets, #console, body > nav, main > section'
          : 'header, section, aside, footer, canvas, .choices';
      const entries: HTMLElement[] = [];
      for (const group of doc.querySelectorAll<HTMLElement>(groups)) {
        const entry = group.matches(focusable) && usable(group) ? group : first(group);
        if (entry && !entries.includes(entry)) entries.push(entry);
      }
      if (!entries.length) return;
      event.preventDefault();
      const index = entries.findIndex((e) => e.closest(groups)?.contains(document.activeElement));
      entries[(index + (event.shiftKey ? (index < 0 ? 0 : -1) : 1) + entries.length) % entries.length].focus();
    },
    true,
  );

  const openers = new Map<HTMLDialogElement, ReturnType<typeof remember>>();
  document.addEventListener(
    'beforetoggle',
    (event) => {
      if (!(event.target instanceof HTMLDialogElement) || event.newState !== 'open') return;
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== document.body) openers.set(event.target, remember(active));
    },
    true,
  );
  function restore() {
    for (const [dialog, get] of openers) {
      if (dialog.isConnected && dialog.open) continue;
      openers.delete(dialog);
      const opener = get();
      if (document.activeElement === document.body && opener && usable(opener)) opener.focus();
    }
  }
  document.addEventListener('close', restore, true);
  new MutationObserver(restore).observe(document.body, { childList: true });

  // Retain focus when editing one value rebuilds a form. Only watch the ancestors
  // of the focused element, never the contents of a large scene or preview.
  const changes = new MutationObserver(() => {
    if (!keys || !last || last.isConnected) return;
    changes.disconnect();
    if (document.activeElement !== document.body) return;
    const target = replacement?.();
    if (target && usable(target)) target.focus();
  });
  let last: HTMLElement | undefined;
  let replacement: ReturnType<typeof remember> | undefined;
  document.addEventListener('focusin', (e) => {
    changes.disconnect();
    if (!keys || !(e.target instanceof HTMLElement) || !e.target.matches(focusable)) return;
    last = e.target;
    replacement = remember(last);
    for (let parent = last.parentElement; parent; parent = parent.parentElement)
      changes.observe(parent, { childList: true });
    last.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
}
