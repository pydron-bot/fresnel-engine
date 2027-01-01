import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/** Only the focused preview moves. The arrow keys still edit nearby form fields. */
export function viewKeys(
  canvas: HTMLElement,
  turn: (x: number, y: number, zoom: number) => void,
  active: (event: KeyboardEvent) => boolean = () => true,
  hint = 'Use arrows to orbit, plus and minus to zoom. Hold Shift for fine adjustments.',
) {
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-description', hint);
  canvas.title = hint;
  // Several designers borrow the same renderer canvas. A disposed orbit must
  // never consume the next designer's arrows or redraw its old scene.
  const key = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || !active(e)) return;
    const step = e.shiftKey ? 0.2 : 1;
    const x = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
    const y = Number(e.key === 'ArrowUp') - Number(e.key === 'ArrowDown');
    const zoom = Number(['+', '='].includes(e.key)) - Number(e.key === '-');
    if (!(x || y || zoom)) return;
    e.preventDefault();
    e.stopPropagation();
    turn(step * x, step * y, step * zoom);
  };
  canvas.addEventListener('keydown', key);
  return () => canvas.removeEventListener('keydown', key);
}

export function orbitKeys(canvas: HTMLElement, controls: OrbitControls, hasSelection?: () => boolean) {
  return viewKeys(
    canvas,
    (x, y, z) => {
      if (x) controls.rotateLeft((x * Math.PI) / 24);
      if (y) controls.rotateUp((y * Math.PI) / 24);
      if (z > 0) controls.dollyIn(0.88 ** z);
      if (z < 0) controls.dollyOut(0.88 ** -z);
    },
    (event) =>
      controls.enabled &&
      controls.mouseButtons.LEFT !== null &&
      (!event.key.startsWith('Arrow') || event.shiftKey || !hasSelection?.()),
    hasSelection
      ? 'Arrows move the selection or orbit an empty view. Shift and arrows orbit. Plus and minus zoom.'
      : undefined,
  );
}

/** Put a mark under a visible keyboard cursor without faking a pointer gesture. */
export function aimKeys(
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
  apply: (at: { clientX: number; clientY: number }) => void,
) {
  const host = canvas.parentElement!;
  const cursor = document.createElement('span');
  cursor.setAttribute('aria-hidden', 'true');
  cursor.style.cssText =
    'position:absolute;pointer-events:none;z-index:1;transform:translate(-50%,-50%);border:2px solid white;box-shadow:0 0 0 2px #062433,inset 0 0 0 2px #062433;border-radius:50%;width:16px;height:16px';
  let x = 0.5,
    y = 0.5;
  const old = canvas.getAttribute('aria-description'),
    title = canvas.title;
  const hint = 'Use arrows to aim, Shift for a fine step, Enter to place.';
  canvas.setAttribute('aria-description', hint);
  canvas.title = hint;
  const hide = () => cursor.remove();
  canvas.addEventListener('blur', hide, { signal });
  canvas.addEventListener('pointerdown', hide, { signal });
  signal.addEventListener(
    'abort',
    () => {
      hide();
      canvas.title = title;
      if (old !== null) canvas.setAttribute('aria-description', old);
      else canvas.removeAttribute('aria-description');
    },
    { once: true },
  );
  canvas.addEventListener(
    'keydown',
    (e) => {
      if (
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        !['Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)
      )
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const step = e.shiftKey ? 0.005 : 0.05;
      x = Math.max(0.01, Math.min(0.99, x + step * (Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'))));
      y = Math.max(0.01, Math.min(0.99, y + step * (Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp'))));
      const b = canvas.getBoundingClientRect(),
        h = host.getBoundingClientRect();
      const clientX = b.left + b.width * x,
        clientY = b.top + b.height * y;
      cursor.style.left = clientX - h.left + 'px';
      cursor.style.top = clientY - h.top + 'px';
      if (!cursor.isConnected) host.append(cursor);
      if (e.key === 'Enter' && !e.repeat) apply({ clientX, clientY });
    },
    { capture: true, signal },
  );
}
