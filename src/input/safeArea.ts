/**
 * Fresnel Engine — the screen's safe-area insets in CSS px (`src/input/safeArea.ts`, Original
 * Curbside's `ui/safeArea.ts`): notch, Dynamic Island, home indicator. Read through a probe element so
 * JS layout (joystick clamping) agrees with CSS. The probe's padding is `var(--safe-t/r/b/l)`, which
 * default to `env(safe-area-inset-*)` (see `installControllerBaseCss`); a test can override those
 * custom properties to emulate an iPhone.
 */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
let probe: HTMLElement | null = null;
let stale = true;

// Registered when the module loads, so it runs before any resize handler that reads the insets.
if (typeof window !== 'undefined') {
  window.addEventListener('resize', () => (stale = true));
  window.addEventListener('orientationchange', () => (stale = true));
}

/** Current insets; re-measured after a resize or rotation, otherwise cached. */
export function safeInsets(): Readonly<Insets> {
  if (typeof document === 'undefined' || !document.body) return insets;
  if (!probe) {
    probe = document.createElement('div');
    probe.className = 'safe-probe';
    probe.style.cssText =
      'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
      'padding:var(--safe-t, env(safe-area-inset-top, 0px)) var(--safe-r, env(safe-area-inset-right, 0px)) ' +
      'var(--safe-b, env(safe-area-inset-bottom, 0px)) var(--safe-l, env(safe-area-inset-left, 0px))';
    document.body.append(probe);
  }
  if (stale) {
    stale = false;
    const cs = getComputedStyle(probe);
    insets.top = parseFloat(cs.paddingTop) || 0;
    insets.right = parseFloat(cs.paddingRight) || 0;
    insets.bottom = parseFloat(cs.paddingBottom) || 0;
    insets.left = parseFloat(cs.paddingLeft) || 0;
  }
  return insets;
}

/** Force a re-measure on the next read (e.g. after injecting test CSS). */
export function invalidateSafeInsets(): void {
  stale = true;
}
