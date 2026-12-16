/**
 * Audio context lifecycle helpers (6.19).
 */

/**
 * Suspend `ctx` while the page is hidden and resume it when it is shown again (only if `wanted()` says sound is
 * on). Without it a backgrounded tab keeps every loop (wind, engines, music beds) droning at its last pitch and
 * level, since nothing updates them while requestAnimationFrame is stopped. Returns the remover.
 */
export function suspendWhenHidden(ctx: AudioContext, wanted: () => boolean = () => true): () => void {
  if (typeof document === 'undefined') return () => {};
  const onVis = () => {
    if (ctx.state === 'closed') return;
    if (document.visibilityState === 'hidden') void ctx.suspend().catch(() => {});
    else if (wanted()) void ctx.resume().catch(() => {});
  };
  document.addEventListener('visibilitychange', onVis);
  return () => document.removeEventListener('visibilitychange', onVis);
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
