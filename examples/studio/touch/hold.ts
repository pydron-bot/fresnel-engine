/**
 * A button that works for as long as a finger, the mouse or a key holds it.
 *
 * A phone can take a finger away without a word: a long press starts to select text, a call comes in, another app
 * opens. So the press does not begin a selection, and every way in which it can end lets go.
 * Returns a function that lets go and takes the button out of use.
 */
export function hold(button: HTMLElement, press: (down: boolean) => void): () => void {
  let finger: number | undefined;
  let down = false;
  const set = (next: boolean) => {
    if (next === down) return;
    down = next;
    press(next);
  };
  const release = () => {
    finger = undefined;
    set(false);
  };
  const off = new AbortController();
  const { signal } = off;
  const still = { signal, passive: false } as const;
  // Safari begins a selection from the touch itself, whatever becomes of the pointer event. A touch during a scroll
  // cannot be cancelled any more, and Chrome complains about the attempt.
  button.addEventListener('touchstart', (e) => e.cancelable && e.preventDefault(), still);
  button.addEventListener('contextmenu', (e) => e.preventDefault(), still);
  button.addEventListener('selectstart', (e) => e.preventDefault(), still);
  button.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      finger = e.pointerId;
      try {
        button.setPointerCapture(e.pointerId);
      } catch {
        // The finger is up already. Its end is on the way.
      }
      set(true);
    },
    still,
  );
  const mine = (e: PointerEvent) => {
    if (e.pointerId === finger) release();
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    button.addEventListener(type, mine, { signal });
    // Without a capture the finger ends over something else.
    window.addEventListener(type, mine, { signal, capture: true });
  }
  for (const type of ['touchend', 'touchcancel'] as const)
    button.addEventListener(
      type,
      (e) => {
        if (!e.targetTouches.length) release();
      },
      { signal },
    );
  button.addEventListener(
    'keydown',
    (e) => {
      if (e.key === ' ' || e.key === 'Enter') set(true);
    },
    { signal },
  );
  button.addEventListener('keyup', release, { signal });
  button.addEventListener('blur', release, { signal });
  window.addEventListener('blur', release, { signal });
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) release();
    },
    { signal },
  );
  return () => {
    off.abort();
    release();
  };
}
