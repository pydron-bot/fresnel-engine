/** Shared per-context 1-second white noise AudioBuffer cache (zero GC leaks across sessions). */
const NOISE_CACHE = new WeakMap<BaseAudioContext, AudioBuffer>();

export function getNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let buf = NOISE_CACHE.get(ctx);
  if (!buf) {
    const len = Math.max(1, Math.floor(ctx.sampleRate));
    buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    NOISE_CACHE.set(ctx, buf);
  }
  return buf;
}

/**
 * A gain that is shut until its first event. A plain one is open until then, and an event a rounding error after its
 * source's first sample lets that sample through at full strength: a click.
 */
export function envelope(ctx: BaseAudioContext): GainNode {
  const g = ctx.createGain();
  g.gain.value = 0;
  return g;
}
