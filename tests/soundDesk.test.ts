import { describe, expect, it } from 'vitest';
import { biquadGain, biquadOf } from '../src/audio/biquad';
import { bandWorks, equalizerCurve, followCurve, type EqualizerBand } from '../src/audio/equalizer';
import { dynamicsKernels } from '../src/audio/dynamicsKernels';
import { compressorMakeup } from '../src/audio/dynamics';
import { measureLoudness } from '../src/audio/loudness';
import { RunningLoudness } from '../src/audio/soundMeter';
import { Mixer } from '../src/audio/mixer';
import { Rack, type SoundEffect } from '../src/audio/rack';

const RATE = 48000;
const db = (x: number): number => 20 * Math.log10(Math.max(1e-9, x));

/** Enough of the browser's audio graph to follow a sound through it: gains multiply, everything else passes. */
class Node {
  readonly to = new Set<Node>();
  gain = param(1);
  pan = param(0);
  threshold = param(0); knee = param(0); ratio = param(0); attack = param(0); release = param(0);
  curve: unknown = null;
  connect(n: Node): Node {
    this.to.add(n);
    return n;
  }
  disconnect(n?: Node): void {
    if (!n) return this.to.clear();
    if (!this.to.delete(n)) throw new Error('not connected');
  }
}
const param = (value: number) => {
  const p = { value, cancelScheduledValues: () => p, setTargetAtTime: (v: number) => ((p.value = v), p), setValueAtTime: (v: number) => ((p.value = v), p) };
  return p;
};
function fake(): BaseAudioContext {
  const make = (): Node => new Node();
  return { state: 'suspended', currentTime: 0, createGain: make, createDynamicsCompressor: make, createWaveShaper: make, createStereoPanner: make } as unknown as BaseAudioContext;
}
/** How much of what goes in at `from` comes out at `end`. */
function heard(from: AudioNode, end: AudioNode): number {
  const n = from as unknown as Node;
  if (n === (end as unknown as Node)) return 1;
  let sum = 0;
  for (const next of n.to) sum += heard(next as unknown as AudioNode, end);
  return sum * n.gain.value;
}
const through = (m: Mixer, name: string): number => +heard(m.channel(name), m.bus).toFixed(6);

function desk(): Mixer {
  return new Mixer(fake(), new Node() as unknown as AudioNode, {
    channels: { drums: { volume: 0.5, into: 'music' }, piano: { into: 'music', sends: { hall: 0.4 } }, cars: 0.8 },
    groups: { music: 0.5, hall: 1, all: 1 },
  });
}

describe('the desk', () => {
  it('gathers channels in groups and sends parts to others', () => {
    const m = desk();
    expect(['drums', 'piano', 'cars'].map((n) => through(m, n))).toEqual([0.25, 0.9, 0.8]);
    m.route('music', 'all');
    m.setVolume('all', 0.5);
    expect(['drums', 'piano', 'cars'].map((n) => through(m, n))).toEqual([0.125, 0.65, 0.8]);
    m.setSend('piano', 'hall', 0);
    expect(through(m, 'piano')).toBe(0.25);
  });

  it('refuses a circle, a name twice and a group that is none', () => {
    const m = desk();
    m.route('music', 'all');
    expect(() => m.route('all', 'music')).toThrow(/into itself/);
    expect(() => m.setSend('all', 'music', 0.2)).toThrow(/into itself/);
    expect(() => m.setSend('hall', 'hall', 0.2)).toThrow(/into itself/);
    expect(() => m.route('drums', 'piano')).toThrow(/no group/);
    expect(() => new Mixer(fake(), new Node() as unknown as AudioNode, { channels: { a: 1 }, groups: { a: 1 } })).toThrow(/two strips/);
  });

  it('mutes and hears solo what belongs together', () => {
    const m = desk();
    const all = (): number[] => ['drums', 'piano', 'cars'].map((n) => through(m, n));
    const before = all();
    m.mute('piano');
    expect(all()).toEqual([0.25, 0, 0.8]);
    m.setVolume('piano', 0.5);
    expect(through(m, 'piano')).toBe(0);
    m.mute('piano', false);
    expect(through(m, 'piano')).toBe(0.45);
    m.setVolume('piano', 1);
    m.solo('music');
    expect(all()).toEqual([0.25, 0.9, 0]);
    m.solo('music', false);
    m.solo('piano');
    expect(all()).toEqual([0, 0.9, 0]);
    m.solo('piano', false);
    m.solo('hall');
    expect(all()).toEqual([0, 0.4, 0]);
    m.solo('hall', false);
    expect(all()).toEqual(before);
  });

  it('keeps what a side was given, and its sends, when the side comes later', () => {
    const m = desk();
    // Whoever listened to it before goes on hearing it.
    const listener = new Node() as unknown as AudioNode;
    m.tap('piano').connect(listener);
    m.setSide('piano', 0.5);
    expect(heard(m.channel('piano'), listener)).toBe(1);
    expect(m.side('piano')).toBe(0.5);
    expect(through(m, 'piano')).toBe(0.9);
    m.setSend('piano', 'all', 1);
    expect(through(m, 'piano')).toBe(1.9);
  });
});

describe('a rack', () => {
  const effect = (gain: number): SoundEffect & { gone: boolean } => {
    const n = new Node();
    n.gain.value = gain;
    const e = { input: n as unknown as AudioNode, output: n as unknown as AudioNode, gone: false, dispose: () => void (e.gone = true) };
    return e;
  };
  it('has only what is on in the chain, in the order asked for', () => {
    const from = new Node() as unknown as AudioNode, to = new Node() as unknown as AudioNode;
    const r = new Rack(fake(), from, to);
    const a = r.add(effect(2)), b = r.add(effect(3)), c = r.add(effect(5), 0);
    const order = (): number[] => {
      const out: number[] = [];
      for (let n = from as unknown as Node; n !== (to as unknown as Node); n = [...n.to][0]) {
        expect(n.to.size).toBe(1);
        if (n !== (from as unknown as Node)) out.push(n.gain.value);
      }
      return out;
    };
    expect(order()).toEqual([5, 2, 3]);
    r.move(b, 0);
    expect(order()).toEqual([3, 5, 2]);
    r.turn(c, false);
    expect(order()).toEqual([3, 2]);
    expect(r.running).toBe(2);
    r.turn(c, true);
    expect(order()).toEqual([3, 5, 2]);
    r.remove(a);
    expect([a.gone, c.gone, order()]).toEqual([true, false, [3, 5]]);
    r.turn(b, false);
    r.remove(b);
    expect([b.gone, order()]).toEqual([true, [5]]);
    expect(() => r.add(c)).toThrow(/already/);
    r.dispose();
    expect(c.gone).toBe(true);
  });
});

describe('the equalizer', () => {
  it('has the curve its bands say', () => {
    const at = (bands: EqualizerBand[], hz: number): number => equalizerCurve(bands, hz, RATE);
    expect(at([{ kind: 'bell', hz: 1000, gain: 9 }], 1000)).toBeCloseTo(9, 6);
    expect(at([{ kind: 'bell', hz: 1000, gain: 9 }], 20)).toBeCloseTo(0, 1);
    expect(at([{ kind: 'low shelf', hz: 200, gain: -8 }], 10)).toBeCloseTo(-8, 1);
    expect(at([{ kind: 'high shelf', hz: 2000, gain: 5 }], 20000)).toBeCloseTo(5, 1);
    for (const slope of [12, 24, 48] as const) {
      const cut: EqualizerBand[] = [{ kind: 'low cut', hz: 400, slope }];
      expect(at(cut, 400)).toBeCloseTo(-3.01, 2);
      expect(at(cut, 100) - at(cut, 50)).toBeCloseTo(slope, 0);
      expect(Math.max(...[500, 800, 2000, 9000].map((hz) => at(cut, hz)))).toBeLessThan(0.01);
    }
    expect(at([{ kind: 'notch', hz: 500 }], 500)).toBeLessThan(-100);
  });
  it('leaves out bands with nothing to do', () => {
    expect(bandWorks({ kind: 'bell', hz: 1000, gain: 0 })).toBe(false);
    expect(bandWorks({ kind: 'bell', hz: 1000, gain: 3, on: false })).toBe(false);
    expect(bandWorks({ kind: 'bell', hz: 1000, follow: { above: -20 } })).toBe(true);
    expect(bandWorks({ kind: 'low cut', hz: 30 })).toBe(true);
  });
  it('steps back by its share of what is too much, and no further than told', () => {
    const c = followCurve({ above: -20, most: 6, share: 0.5 });
    const at = (level: number): number => c[Math.round(((level + 1) / 2) * (c.length - 1))];
    expect([at(0), at(0.05), at(-0.9)]).toEqual([0, 0, 0]);
    expect(at(10 ** (-14 / 20))).toBeCloseTo(-3, 1);
    expect(at(1)).toBe(-6);
  });
  it('knows a filter that does nothing', () => {
    expect(biquadGain(biquadOf('allpass', 700, 0, 0.7, RATE), 300, RATE)).toBeCloseTo(0, 6);
    expect(biquadGain(biquadOf('peaking', 700, 0, 0.7, RATE), 700, RATE)).toBeCloseTo(0, 6);
  });
});

const run = (kernel: string, options: Record<string, number>, input: Float32Array[], side: Float32Array[] = []) => {
  const k = dynamicsKernels()[kernel](RATE, 2), n = input[0].length;
  k.set(options);
  const out = [new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i + 128 <= n; i += 128) {
    const cut = (l: Float32Array[]): Float32Array[] => l.map((d) => d.subarray(i, i + 128));
    k.process(cut(input), cut(out), cut(side));
  }
  return { out, k };
};
const tone = (hz: number, amp: number, seconds = 1): Float32Array => Float32Array.from({ length: Math.ceil((seconds * RATE) / 128) * 128 }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / RATE));
const end = (d: Float32Array): number => d.subarray(d.length >> 1).reduce((a, x) => Math.max(a, Math.abs(x)), 0);

describe('dynamics', () => {
  it('the limiter lets nothing past, between the samples either, and leaves the rest alone', () => {
    let seed = 7;
    const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const [ahead, release] of [[0.004, 0.1], [0.0005, 0.02], [0.01, 0.4]]) {
      const wild = [0, 1].map(() => Float32Array.from({ length: 128 * 700 }, (_, i) => (rnd() - 0.5) * 6 * (rnd() < 0.002 ? 4 : 0.4 + 0.6 * Math.sin(i / 3000) ** 2)));
      const { out, k } = run('limit', { ceiling: -1, ahead, release }, wild);
      const top = 10 ** (-1 / 20);
      expect(Math.max(...out.map((d) => d.reduce((a, x) => Math.max(a, Math.abs(x)), 0)))).toBeLessThanOrEqual(top + 1e-6);
      expect(measureLoudness(out, RATE).truePeak).toBeLessThan(-0.9);
      const quiet = [tone(440, 0.5), tone(300, 0.4)];
      const same = run('limit', { ceiling: -1, ahead, release }, quiet).out;
      const late = k.latency();
      let off = 0;
      for (let i = late; i < quiet[0].length; i++) off = Math.max(off, Math.abs(same[0][i] - quiet[0][i - late]));
      expect(off).toBeLessThan(1e-6);
    }
  });

  it('a limiter told to look further ahead while it plays still holds', () => {
    const k = dynamicsKernels().limit(RATE, 2);
    k.set({ ceiling: -3, ahead: 0.001 });
    const out = [new Float32Array(128), new Float32Array(128)];
    let top = 0;
    for (let b = 0; b < 400; b++) {
      if (b === 200) k.set({ ahead: 0.008 });
      const d = Float32Array.from({ length: 128 }, (_, i) => 2 * Math.sin((b * 128 + i) * 0.05));
      k.process([d], out, []);
      top = Math.max(top, ...out[0]);
    }
    expect(top).toBeLessThanOrEqual(10 ** (-3 / 20) + 1e-6);
  });

  it('the compressor takes its ratio off what is over the threshold', () => {
    const o = { way: 1, threshold: -20, ratio: 4, knee: 0, bend: 0, attack: 0.001, release: 0.3 };
    expect(db(end(run('level', o, [tone(1000, 0.05)]).out[0]))).toBeCloseTo(db(0.05), 2);
    expect(db(end(run('level', o, [tone(1000, 0.5)]).out[0]))).toBeCloseTo(-20 + (db(0.5) + 20) / 4, 0);
  });

  it('listens to its side input', () => {
    const o = { way: 1, threshold: -30, ratio: 10, knee: 0, bend: 0 };
    const quiet = tone(440, 0.02), loud = tone(90, 0.7);
    expect(db(end(run('level', o, [quiet], [loud]).out[0]) / 0.02)).toBeLessThan(-20);
    expect(db(end(run('level', o, [loud], [quiet]).out[0]) / 0.7)).toBeCloseTo(0, 2);
  });

  it('a gate shuts out hiss, opens for a stroke, and stays open between two levels', () => {
    const o = { way: -1, threshold: -40, ratio: 1000, close: 6, range: 80, attack: 0.001, hold: 0.02, release: 0.02 };
    expect(db(end(run('level', o, [tone(3000, 0.003)]).out[0]))).toBeLessThan(-120);
    expect(end(run('level', o, [tone(3000, 0.1)]).out[0])).toBeCloseTo(0.1, 3);
    const between = 10 ** (-43 / 20), falls = tone(3000, 1);
    for (let i = 0; i < falls.length; i++) falls[i] *= i < RATE / 4 ? 0.1 : between;
    expect(end(run('level', o, [falls]).out[0])).toBeCloseTo(between, 3);
    expect(end(run('level', o, [tone(3000, between)]).out[0])).toBeLessThan(between / 100);
  });

  it('strokes get sharper by as much at any volume', () => {
    const drum = (amp: number): Float32Array => Float32Array.from({ length: 128 * 600 }, (_, i) => amp * Math.sin(i * 0.03) * Math.exp(-(i % 24000) / 5000));
    const more = (amp: number): number => {
      const d = drum(amp), out = run('transient', { attack: 9 }, [d]).out[0];
      const part = (x: Float32Array): number => Math.sqrt(x.subarray(48000, 48500).reduce((a, v) => a + v * v, 0));
      return db(part(out) / part(d));
    };
    expect(more(0.5)).toBeGreaterThan(4);
    expect(Math.abs(more(0.5) - more(0.05))).toBeLessThan(0.7);
  });

  it("knows what the browser's compressor adds by itself", () => {
    // Without a knee it is 0.6 of what is taken off a sound at full scale.
    expect(compressorMakeup(-24, 0, 4)).toBeCloseTo(0.6 * 18, 6);
    expect(compressorMakeup(-24, 30, 12)).toBeGreaterThan(0);
    expect(compressorMakeup(-10, 6, 1)).toBe(0);
  });
});

describe('a running measure of loudness', () => {
  it('agrees with the one for a finished piece, however it is cut up', () => {
    const piece = [0, 1].map((k) => Float32Array.from({ length: RATE * 12 }, (_, i) => {
      const t = i / RATE;
      return (t > 5 && t < 8 ? 0.002 : 0.3 + 0.2 * Math.sin(t)) * Math.sin(2 * Math.PI * (200 + 900 * k) * t);
    }));
    const r = new RunningLoudness(RATE);
    for (let i = 0; i < piece[0].length; i += 733) r.push(piece, i, Math.min(733, piece[0].length - i));
    expect(r.integrated).toBeCloseTo(measureLoudness(piece, RATE).integrated, 1);
    const before = r.integrated;
    r.reset();
    expect(r.integrated).toBeLessThan(-100);
    r.push(piece);
    expect(r.integrated).toBeCloseTo(before, 1);
  });
});
