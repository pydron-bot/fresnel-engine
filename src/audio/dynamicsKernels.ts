import type { Kernel, Kernels } from './workletEffect';

/** How loud things get, sample by sample. Everything it uses stands inside the function: it runs on the audio thread. */
export const dynamicsKernels: Kernels = () => {
  const LOG = 20 / Math.LN10;
  const toDb = (x: number): number => (x > 1e-6 ? Math.log(x) * LOG : -120);
  const toGain = (db: number): number => Math.exp(db / LOG);

  /** Holds sound back by some samples, for a look ahead. */
  const delays = (rate: number, channels: number, seconds: number) => {
    const size = Math.ceil(rate * seconds) + 16;
    const lines = Array.from({ length: channels }, () => new Float32Array(size));
    let at = 0;
    return {
      step: (): void => void (at = at + 1 === size ? 0 : at + 1),
      put: (c: number, x: number): void => void (lines[c][at] = x),
      get: (c: number, by: number): number => lines[c][at - by < 0 ? at - by + size : at - by],
    };
  };

  /**
   * Compressor (`way` 1: less of what is over the threshold), expander (-1: less of what is under it) and gate (-1
   * with a high ratio, and a lower threshold for closing than for opening).
   */
  const level = (rate: number, channels: number): Kernel => {
    const o: Record<string, number> = { way: 1, threshold: -24, ratio: 4, knee: 6, attack: 0.005, release: 0.12, hold: 0, range: 80, close: 0, gain: 0, mix: 1, ahead: 0, bend: 0 };
    const line = delays(rate, channels, 0.02);
    const fall = Math.exp(-1 / (0.025 * rate));
    let env = 0, down = 0, held = 0, open = false, makeup = 1, mix = 1, first = true;
    let inward = 0, outward = 0, ahead = 0;
    const slow = Math.exp(-1 / (0.01 * rate));
    return {
      set(n) {
        Object.assign(o, n);
        inward = Math.exp(-1 / (Math.max(0.0001, o.attack) * rate));
        outward = Math.exp(-1 / (Math.max(0.001, o.release) * rate));
        ahead = Math.round(Math.min(0.02, Math.max(0, o.ahead)) * rate);
        if (first) {
          makeup = toGain(o.gain);
          mix = o.mix;
          if (o.way < 0) down = -o.range;
        }
        first = false;
      },
      process(input, output, side) {
        const n = output[0].length, key = side.length > 0 ? side : input;
        const gain = toGain(o.gain), slope = 1 - 1 / Math.max(1, o.ratio);
        // The bend is the browser's own compressor's (`bendOf` in `dynamics.ts`): it begins at the threshold.
        const from = toGain(o.threshold), end = o.threshold + o.knee;
        const soft = (x: number): number => from + (1 - Math.exp(-o.bend * (x - from))) / o.bend;
        const atEnd = o.bend > 0 ? toDb(soft(toGain(end))) - end : 0;
        for (let i = 0; i < n; i++) {
          let peak = 0;
          for (let c = 0; c < key.length; c++) peak = Math.max(peak, Math.abs(key[c][i]));
          env = peak > env ? peak : peak + (env - peak) * fall;
          const db = toDb(env);
          let want = 0;
          if (o.way > 0) {
            want = db <= o.threshold ? 0 : db >= end || o.bend <= 0 ? atEnd - (db - end) * slope : toDb(soft(env)) - db;
          } else {
            if (db >= o.threshold) {
              open = true;
              held = o.hold * rate;
            } else if (held > 0) held--;
            else if (db < o.threshold - o.close) open = false;
            want = open ? 0 : -Math.min(o.range, (o.threshold - db) * (o.ratio - 1));
          }
          // The attack is how fast it takes hold (a gate: how fast it opens), the release how it lets go.
          const k = (want < down) === (o.way > 0) ? inward : outward;
          down = want + (down - want) * k;
          makeup = gain + (makeup - gain) * slow;
          mix = o.mix + (mix - o.mix) * slow;
          const g = toGain(down) * makeup * mix + 1 - mix;
          for (let c = 0; c < output.length; c++) {
            line.put(c, (input[c] ?? input[0])[i]);
            output[c][i] = line.get(c, ahead) * g;
          }
          line.step();
        }
      },
      reduction: () => down,
      latency: () => ahead,
    };
  };

  /** Nothing over the ceiling, ever: it sees each peak coming and is down by the time it is there. */
  const limit = (rate: number, channels: number): Kernel => {
    const o: Record<string, number> = { ceiling: -1, release: 0.1, ahead: 0.004, gain: 0, between: 1 };
    const most = Math.ceil(0.01 * rate) + 1;
    /** Taps for the three points between two samples. */
    const taps = [0.25, 0.5, 0.75].map((f) => Float32Array.from({ length: 12 }, (_, k) => {
      const x = f - (k - 5);
      return (Math.sin(Math.PI * x) / (Math.PI * x)) * (0.5 + 0.5 * Math.cos((Math.PI * x) / 6.5));
    }));
    const BACK = 6;
    const line = delays(rate, channels, 0.011);
    // The lowest gain asked for within the look ahead: a queue in which values only rise.
    const asks = new Float32Array(most + 1), when = new Float64Array(most + 1);
    const lately = new Float32Array(most);
    let head = 0, tail = 0, now = 0, held = 1, sum = 0, span = 0, slot = 0, drive = 1, g = 1, back = 0, first = true;
    const slow = Math.exp(-1 / (0.01 * rate));
    return {
      set(n) {
        Object.assign(o, n);
        back = 1 - Math.exp(-1 / (Math.max(0.005, o.release) * rate));
        const want = Math.max(1, Math.min(most - 1, Math.round(o.ahead * rate)));
        if (want !== span) {
          span = want;
          head = tail = slot = 0;
          lately.fill(held);
          sum = held * span;
        }
        if (first) drive = toGain(o.gain);
        first = false;
      },
      process(input, output) {
        const n = output[0].length, top = toGain(o.ceiling), gain = toGain(o.gain), size = asks.length;
        for (let i = 0; i < n; i++) {
          drive = gain + (drive - gain) * slow;
          let peak = 0;
          for (let c = 0; c < output.length; c++) {
            line.put(c, (input[c] ?? input[0])[i] * drive);
            // The sample six back and what lies between it and the next.
            peak = Math.max(peak, Math.abs(line.get(c, BACK)));
            if (o.between > 0) for (let t = 0; t < 3; t++) {
              let s = 0;
              for (let k = 0; k < 12; k++) s += taps[t][k] * line.get(c, BACK + 5 - k);
              peak = Math.max(peak, Math.abs(s));
            }
          }
          const ask = peak > top ? top / peak : 1;
          while (tail !== head && asks[(tail + size - 1) % size] >= ask) tail = (tail + size - 1) % size;
          asks[tail] = ask;
          when[tail] = now;
          tail = (tail + 1) % size;
          // One more than the look ahead: what lies between two samples counts for both.
          while (when[head] < now - span) head = (head + 1) % size;
          held = Math.min(asks[head], held + (1 - held) * back);
          sum += held - lately[slot];
          lately[slot] = held;
          slot = slot + 1 >= span ? 0 : slot + 1;
          // Adding and taking away for hours leaves a rest behind; once a round it is counted anew.
          if (slot === 0) {
            sum = 0;
            for (let k = 0; k < span; k++) sum += lately[k];
          }
          g = sum / span;
          for (let c = 0; c < output.length; c++) {
            const y = line.get(c, BACK + span - 1) * g;
            output[c][i] = y > top ? top : y < -top ? -top : y;
          }
          line.step();
          now++;
        }
      },
      reduction: () => toDb(g),
      latency: () => BACK + span - 1,
    };
  };

  /** More or less of the stroke itself, and of what rings after it, however loud it is. */
  const transient = (rate: number, channels: number): Kernel => {
    const o: Record<string, number> = { attack: 0, sustain: 0, gain: 0 };
    const k = (s: number): number => Math.exp(-1 / (s * rate));
    const up = k(0.0008), upSlow = k(0.025), fall = k(0.06), fallFast = k(0.025), fallSlow = k(0.35), slow = k(0.002);
    let quick = 0, late = 0, shorter = 0, longer = 0, g = 0;
    const follow = (env: number, x: number, a: number, r: number): number => x + (env - x) * (x > env ? a : r);
    void channels;
    return {
      set: (n) => void Object.assign(o, n),
      process(input, output) {
        for (let i = 0; i < output[0].length; i++) {
          let x = 0;
          for (let c = 0; c < input.length; c++) x = Math.max(x, Math.abs(input[c][i]));
          quick = follow(quick, x, up, fall);
          late = follow(late, x, upSlow, fall);
          shorter = follow(shorter, x, up, fallFast);
          longer = follow(longer, x, up, fallSlow);
          // Below about -70 dB there is only hiss to bring up.
          const floor = 0.0003;
          const stroke = Math.min(1, Math.max(0, toDb(quick + floor) - toDb(late + floor)) / 12);
          const ring = Math.min(1, Math.max(0, toDb(longer + floor) - toDb(shorter + floor)) / 12);
          const want = o.attack * stroke + o.sustain * ring * (1 - stroke) + o.gain;
          g = want + (g - want) * slow;
          const m = toGain(g);
          for (let c = 0; c < output.length; c++) output[c][i] = (input[c] ?? input[0])[i] * m;
        }
      },
      reduction: () => g,
      latency: () => 0,
    };
  };

  return { level, limit, transient };
};
