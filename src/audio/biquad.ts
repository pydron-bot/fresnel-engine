/** The browser's own filter (`BiquadFilterNode`) as numbers: what it does to a tone, without a browser. */

/** b0 b1 b2 a1 a2, a0 being 1. */
export type Biquad = [number, number, number, number, number];

/** By the formulas of the Web Audio standard: there `q` is in decibels for the two cuts, and means nothing to a shelf. */
export function biquadOf(type: BiquadFilterType, hz: number, gain: number, q: number, rate: number): Biquad {
  const w = 2 * Math.PI * Math.min(0.5, Math.max(0, hz / rate));
  const cos = Math.cos(w), sin = Math.sin(w), a = 10 ** (gain / 40);
  const by = (b0: number, b1: number, b2: number, a0: number, a1: number, a2: number): Biquad => [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
  const alpha = sin / (2 * (type === 'lowpass' || type === 'highpass' ? 10 ** (q / 20) : Math.max(1e-4, q)));
  switch (type) {
    case 'lowpass': return by((1 - cos) / 2, 1 - cos, (1 - cos) / 2, 1 + alpha, -2 * cos, 1 - alpha);
    case 'highpass': return by((1 + cos) / 2, -(1 + cos), (1 + cos) / 2, 1 + alpha, -2 * cos, 1 - alpha);
    case 'bandpass': return by(alpha, 0, -alpha, 1 + alpha, -2 * cos, 1 - alpha);
    case 'notch': return by(1, -2 * cos, 1, 1 + alpha, -2 * cos, 1 - alpha);
    case 'allpass': return by(1 - alpha, -2 * cos, 1 + alpha, 1 + alpha, -2 * cos, 1 - alpha);
    case 'peaking': return by(1 + alpha * a, -2 * cos, 1 - alpha * a, 1 + alpha / a, -2 * cos, 1 - alpha / a);
    default: {
      const s = 2 * (sin / 2) * Math.SQRT2 * Math.sqrt(a), k = type === 'lowshelf' ? 1 : -1;
      return by(
        a * (a + 1 - k * (a - 1) * cos + s), k * 2 * a * (a - 1 - k * (a + 1) * cos), a * (a + 1 - k * (a - 1) * cos - s),
        a + 1 + k * (a - 1) * cos + s, -k * 2 * (a - 1 + k * (a + 1) * cos), a + 1 + k * (a - 1) * cos - s,
      );
    }
  }
}

/** What it does to a tone of `hz`, dB. */
export function biquadGain([b0, b1, b2, a1, a2]: Biquad, hz: number, rate: number): number {
  const w = (2 * Math.PI * hz) / rate, c = Math.cos(w), c2 = Math.cos(2 * w), s = Math.sin(w), s2 = Math.sin(2 * w);
  const num = Math.hypot(b0 + b1 * c + b2 * c2, b1 * s + b2 * s2), den = Math.hypot(1 + a1 * c + a2 * c2, a1 * s + a2 * s2);
  return 20 * Math.log10(Math.max(1e-9, num / Math.max(1e-12, den)));
}
