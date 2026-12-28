import type { Kernel, Kernels } from './workletEffect';

/** Effects that work on the samples themselves. Everything they use stands inside the function: it runs on the audio thread. */
export const effectKernels: Kernels = () => {
  /** Fewer bits and fewer samples: an old game, a cheap toy. */
  const crush = (rate: number, channels: number): Kernel => {
    const o: Record<string, number> = { bits: 8, rate: 11025, mix: 1 };
    const kept = new Float32Array(channels);
    let phase = 1, mix = 1, first = true;
    return {
      set(n) {
        Object.assign(o, n);
        if (first) mix = o.mix;
        first = false;
      },
      process(input, output) {
        const steps = 2 ** (Math.max(1, o.bits) - 1), go = Math.min(1, o.rate / rate);
        for (let i = 0; i < output[0].length; i++) {
          mix += (o.mix - mix) * 0.002;
          phase += go;
          const take = phase >= 1;
          if (take) phase -= 1;
          for (let c = 0; c < output.length; c++) {
            const x = (input[c] ?? input[0])[i];
            if (take) kept[c] = Math.round(x * steps) / steps;
            output[c][i] = x + (kept[c] - x) * mix;
          }
        }
      },
      reduction: () => 0,
      latency: () => 0,
    };
  };

  /**
   * Higher or lower without getting faster: two readers go over the last moments at another speed. Each fades out
   * before it runs out and starts again where the sound looks most like what the other one plays.
   */
  const pitch = (rate: number, channels: number): Kernel => {
    const o: Record<string, number> = { semitones: 0, mix: 1 };
    const size = 1 << Math.ceil(Math.log2(rate * 0.2)), mask = size - 1;
    const lines = Array.from({ length: channels }, () => new Float32Array(size));
    const LONG = Math.round(rate * 0.06), FADE = Math.round(rate * 0.015), LOOK = Math.round(rate * 0.012), LEAST = FADE + 32;
    let at = 0, mix = 1, first = true;
    /** How far behind the newest sample each reader is, and which of them is heard. */
    const behind = [LEAST + LOOK + 8, LEAST + LOOK + 8];
    let heard = 0, fading = 0;
    const read = (line: Float32Array, by: number): number => {
      const p = at - by, i = Math.floor(p), f = p - i;
      const a = line[(i - 1) & mask], b = line[i & mask], c = line[(i + 1) & mask], d = line[(i + 2) & mask];
      return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
    };
    /** Near `near`, where what follows is most like what follows `from`. */
    const alike = (from: number, near: number): number => {
      let best = near, most = -Infinity;
      const line = lines[0];
      for (let shift = -LOOK; shift <= LOOK; shift += 4) {
        const to = near + shift;
        if (to < LEAST) continue;
        let ab = 0, bb = 1e-9;
        for (let k = 0; k < 480; k += 6) {
          const a = line[(at - Math.floor(from) + k - 480) & mask], b = line[(at - Math.floor(to) + k - 480) & mask];
          ab += a * b;
          bb += b * b;
        }
        const score = ab / Math.sqrt(bb);
        if (score > most) {
          most = score;
          best = to;
        }
      }
      return best;
    };
    return {
      set(n) {
        Object.assign(o, n);
        if (first) mix = o.mix;
        first = false;
      },
      process(input, output) {
        const speed = 2 ** (Math.max(-24, Math.min(24, o.semitones)) / 12), drift = 1 - speed;
        for (let i = 0; i < output[0].length; i++) {
          mix += (o.mix - mix) * 0.002;
          for (let c = 0; c < output.length; c++) lines[c][at & mask] = (input[c] ?? input[0])[i];
          behind[0] += drift;
          behind[1] += drift;
          const here = behind[heard];
          // Up: it catches up with now. Down: it falls out of what is kept.
          if (fading === 0 && (here < LEAST + Math.abs(drift) * FADE || here > LONG * 1.5)) {
            const other = 1 - heard;
            behind[other] = alike(here, drift < 0 ? LONG + LEAST + Math.abs(drift) * FADE : LEAST + LOOK + 8);
            heard = other;
            fading = FADE;
          }
          const f = fading > 0 ? fading / FADE : 0, g = 0.5 - 0.5 * Math.cos(Math.PI * f);
          for (let c = 0; c < output.length; c++) {
            // One sample back, or the reader's last point would be tomorrow's.
            const wet = read(lines[c], behind[heard]) * (1 - g) + (g > 0 ? read(lines[c], behind[1 - heard]) * g : 0);
            output[c][i] = lines[c][at & mask] * (1 - mix) + wet * mix;
          }
          if (fading > 0) fading--;
          at++;
          if (at === 1 << 30) at &= mask;
        }
      },
      reduction: () => 0,
      latency: () => Math.round(behind[heard]),
    };
  };
  /** A copy that sweeps between 0.3 and 6 ms behind the sound, and is fed back. */
  const flange = (rate: number, channels: number): Kernel => {
    const o: Record<string, number> = { hz: 0.2, depth: 0.7, again: 0.6, mix: 0.5 }, now = { ...o };
    const size = 1024 * Math.ceil(rate / 48000), lines = Array.from({ length: channels }, () => new Float32Array(size));
    let at = 0, phase = 0, first = true;
    return {
      set(n) {
        Object.assign(o, n);
        if (first) Object.assign(now, o);
        first = false;
      },
      process(input, output) {
        for (let i = 0; i < output[0].length; i++) {
          now.depth += (o.depth - now.depth) * 0.0005;
          now.again += (o.again - now.again) * 0.001;
          now.mix += (o.mix - now.mix) * 0.002;
          phase += o.hz / rate;
          if (phase >= 1) phase -= 1;
          for (let c = 0; c < output.length; c++) {
            // The right side is a quarter behind, which makes it wide.
            const turn = 0.5 - 0.5 * Math.cos(2 * Math.PI * (phase + c * 0.25));
            const by = (0.0003 + 0.0057 * Math.min(1, now.depth) * turn) * rate;
            const p = at - by, k = Math.floor(p), f = p - k, line = lines[c];
            const a = line[(k - 1 + size) % size], b = line[(k + size) % size], d = line[(k + 1 + size) % size], e = line[(k + 2 + size) % size];
            const late = b + 0.5 * f * (d - a + f * (2 * a - 5 * b + 4 * d - e + f * (3 * (b - d) + e - a)));
            const x = (input[c] ?? input[0])[i];
            line[at] = x + late * Math.min(0.95, Math.max(-0.95, now.again));
            output[c][i] = x * (1 - now.mix) + late * now.mix;
          }
          at = at + 1 === size ? 0 : at + 1;
        }
      },
      reduction: () => 0,
      latency: () => 0,
    };
  };
  return { crush, pitch, flange };
};
