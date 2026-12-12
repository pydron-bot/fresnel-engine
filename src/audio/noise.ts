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
