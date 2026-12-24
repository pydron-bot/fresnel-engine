/**
 * Audio context lifecycle helpers (6.19).
 */

/** How long a context gets to show its clock moving after the page comes back, ms. */
const CLOCK_CHECK_MS = 400;
/** Times a stopped clock is kicked before leaving it to the player's next touch. */
const CLOCK_KICKS = 3;
/** Gestures a browser accepts for starting sound. A touch browser may only grant it on release. */
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'keydown'] as const;

/**
 * Suspend `ctx` while the page is hidden and resume it when it is shown again (only if `wanted()` says sound is
 * on). Without it a backgrounded tab keeps every loop (wind, engines, music beds) droning at its last pitch and
 * level, since nothing updates them while requestAnimationFrame is stopped. Returns the remover.
 *
 * It also brings sound back after an interruption, which on a phone is not one event but several ways to stay silent:
 *  - a call, an alarm or Siri puts the context in the `interrupted` state (Safari's own, later in the standard), often
 *    with the page still visible. When it ends the context is `suspended` or `interrupted` and nothing resumes it;
 *  - `resume()` can be refused until the player touches the screen, so the next gesture tries again;
 *  - iOS can return from the background with a context that says `running` while its clock stands still. Suspending
 *    and resuming it starts the clock.
 * A context the game itself suspended is left alone.
 */
export function suspendWhenHidden(ctx: AudioContext, wanted: () => boolean = () => true): () => void {
  if (typeof document === 'undefined') return () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const state = () => ctx.state as AudioContextState | 'interrupted';
  /** The browser (or this function) stopped the sound, or never let it start, and it hasn't come back yet. */
  let owed = state() !== 'running';
  let kicks = 0;
  const hidden = () => document.visibilityState === 'hidden';
  const bringBack = () => {
    if (hidden() || !wanted() || state() === 'closed') return;
    if (state() !== 'running') void ctx.resume().catch(() => {});
  };
  const checkClock = () => {
    clearTimeout(timer);
    const t = ctx.currentTime;
    timer = setTimeout(() => {
      if (hidden() || !wanted() || state() === 'closed') return;
      if (state() === 'running' && ctx.currentTime > t) {
        owed = false;
        return;
      }
      if (state() === 'running' && kicks++ < CLOCK_KICKS) void ctx.suspend().then(bringBack, () => {});
    }, CLOCK_CHECK_MS);
  };
  const onVis = () => {
    if (state() === 'closed') return;
    if (hidden()) {
      clearTimeout(timer);
      owed = true;
      kicks = 0;
      void ctx.suspend().catch(() => {});
    } else {
      bringBack();
      checkClock();
    }
  };
  const onState = () => {
    if (state() === 'interrupted') {
      owed = true;
      kicks = 0;
    } else if (state() === 'running') {
      if (owed && !hidden()) checkClock();
    } else if (owed) bringBack();
  };
  const onGesture = () => {
    if (owed && state() !== 'running') bringBack();
  };
  document.addEventListener('visibilitychange', onVis);
  ctx.addEventListener?.('statechange', onState);
  const win = typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : null;
  for (const type of GESTURES) win?.addEventListener(type, onGesture, { capture: true, passive: true });
  return () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVis);
    ctx.removeEventListener?.('statechange', onState);
    for (const type of GESTURES) win?.removeEventListener(type, onGesture, { capture: true });
  };
}

/**
 * Cut an `AudioParam` automation at `t` without a step discontinuity: `cancelAndHoldAtTime` freezes the
 * in-flight ramp at its current value (plain `cancelScheduledValues` mid-ramp snaps back to the last
 * set point -> audible click). Falls back to cancel + explicit hold of the present value.
 */
export function holdParamAt(param: AudioParam, t: number): void {
  const p = param as AudioParam & { cancelAndHoldAtTime?: (time: number) => AudioParam };
  if (typeof p.cancelAndHoldAtTime === 'function') {
    p.cancelAndHoldAtTime(t);
    return;
  }
  const v = param.value;
  param.cancelScheduledValues(t);
  param.setValueAtTime(v, t);
}
