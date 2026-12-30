/** In the browser, for `scripts/sound-desk.mjs`: renders sounds through the engine's desk and measures what comes out. */
import { ceilingCurve, Mixer } from '../../src/audio/mixer';
import { Equalizer, equalizerCurve, type EqualizerBand } from '../../src/audio/equalizer';
import { Compressor, compressorMakeup, Expander, Gate, Limiter, ThreeBands, TransientShaper } from '../../src/audio/dynamics';
import { EFFECTS, SOUND_CHAINS, SoundDesk, type DeskEffect, type EffectKind, type KnobSettings } from '../../src/audio/soundDesk';
import { Rack, type SoundEffect } from '../../src/audio/rack';
import { measureLoudness, measureSpectrum } from '../../src/audio/loudness';
import { measureSoundCost, SoundMeter } from '../../src/audio/soundMeter';

const RATE = 48000;
type Fill = (t: number, side: number, i: number) => number;

async function render(seconds: number, fill: Fill, build: (c: OfflineAudioContext, from: AudioNode) => void | Promise<void>, channels = 2): Promise<Float32Array[]> {
  const c = new OfflineAudioContext(2, Math.round(seconds * RATE), RATE);
  const b = c.createBuffer(channels, c.length, RATE);
  for (let k = 0; k < channels; k++) {
    const d = b.getChannelData(k);
    for (let i = 0; i < d.length; i++) d[i] = fill(i / RATE, k, i);
  }
  const s = c.createBufferSource();
  s.buffer = b;
  await build(c, s);
  s.start();
  const out = await c.startRendering();
  return [out.getChannelData(0), out.getChannelData(1)];
}

const tone = (hz: number, amp = 0.5): Fill => (t) => amp * Math.sin(2 * Math.PI * hz * t);
const noise = (amp: number): Fill => (_t, side, i) => {
  const x = Math.sin((i + 1) * 12.9898 + side * 78.233) * 43758.5453;
  return (x - Math.floor(x) - 0.5) * 2 * amp;
};
const rms = (d: Float32Array, a = 0.5, b = 1): number => {
  let s = 0;
  const from = Math.floor(a * d.length), to = Math.floor(b * d.length);
  for (let i = from; i < to; i++) s += d[i] * d[i];
  return Math.sqrt(s / (to - from));
};
const db = (x: number): number => 20 * Math.log10(Math.max(1e-9, x));
const peak = (d: Float32Array): number => d.reduce((a, x) => Math.max(a, Math.abs(x)), 0);
const most = (a: Float32Array, b: Float32Array, late = 0): number => {
  let m = 0;
  for (let i = late; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i - late]));
  return m;
};
/** Through an effect alone. */
const through = (make: (c: OfflineAudioContext) => SoundEffect) => async (c: OfflineAudioContext, from: AudioNode): Promise<void> => {
  const e = make(c);
  await (e as Partial<{ ready: Promise<boolean> }>).ready;
  from.connect(e.input);
  e.output.connect(c.destination);
};

/** `Mixer` as it was up to 9.0.0-rc.97, to compare with. */
function oldMixer(c: BaseAudioContext, to: AudioNode, channels: Record<string, number>): (name: string) => AudioNode {
  const bus = c.createGain(), limiter = c.createDynamicsCompressor(), trim = c.createGain(), ceiling = c.createWaveShaper();
  limiter.threshold.value = -4;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.14;
  trim.gain.value = 10 ** (((-4 - -4 / 20) * 0.6) / 20);
  ceiling.curve = ceilingCurve();
  bus.connect(limiter).connect(trim).connect(ceiling).connect(to);
  const all = new Map(Object.entries(channels).map(([name, v]) => {
    const input = c.createGain();
    input.gain.value = v;
    input.connect(c.createGain()).connect(bus);
    return [name, input] as const;
  }));
  return (name) => all.get(name)!;
}

const report: Record<string, unknown> = {};

/** A bit of everything a game plays: a chord, a beat and some air. */
const music: Fill = (t, side, i) => [110, 220, 277.2, 329.6].reduce((a, hz, h) => a + 0.09 * Math.sin(2 * Math.PI * hz * t + h + side * 0.4), 0) + 0.35 * Math.sin(2 * Math.PI * 55 * t) * Math.exp(-((t % 0.5) * 14)) + noise(0.03)(t, side, i) * (1 + 2 * Math.exp(-((t % 0.25) * 60)));
const makeOf = (kind: EffectKind, settings: KnobSettings = {}) => (c: BaseAudioContext): SoundEffect & { set(s: KnobSettings): void } => {
  const e = EFFECTS[kind] as unknown as { knobs: { id: string; value: number }[]; make(c: BaseAudioContext, s: KnobSettings, side: null, q: string): SoundEffect & { set(s: KnobSettings): void } };
  return e.make(c, { ...Object.fromEntries(e.knobs.map((k) => [k.id, k.value])), ...settings }, null, 'high');
};

async function effects(): Promise<void> {
  const plain = await render(4, music, (c, s) => void s.connect(c.destination));
  const out: Record<string, unknown> = {};
  for (const kind of Object.keys(EFFECTS) as EffectKind[]) {
    const settings = kind === 'equalizer' ? { bands: [{ kind: 'bell', hz: 400, gain: 6 }] } : {};
    const d = await render(4, music, through(makeOf(kind, settings)));
    const dry = kind !== 'equalizer' && (EFFECTS[kind].knobs as { id: string }[]).some((k) => k.id === 'mix') ? await render(4, music, through(makeOf(kind, { mix: 0 }))) : null;
    // At its loudest and its longest nothing may run away.
    const wild = Object.fromEntries((EFFECTS[kind].knobs as { id: string; max: number }[]).map((k) => [k.id, k.id === 'gain' || k.id === 'drive' ? 0 : k.max]));
    const far = await render(6, music, through(makeOf(kind, { ...settings, ...wild })));
    out[kind] = { level: +db(rms(d[0]) / rms(plain[0])).toFixed(2), peak: +db(peak(d[0])).toFixed(1), atMost: +db(peak(far[0]) / peak(plain[0])).toFixed(1), whole: d.every((x) => x.every(Number.isFinite)) && far.every((x) => x.every(Number.isFinite)), ...(dry && { dryOff: most(dry[0], plain[0]) }) };
  }
  report.effects = out;
  const tail = await render(4, (t, side, i) => (t < 0.05 ? noise(0.5)(t, side, i) : 0), through(makeOf('reverb', { seconds: 2, mix: 1 })));
  const at = (a: number): number => db(rms(tail[0].slice(a * RATE, (a + 0.1) * RATE), 0, 1));
  report.room = { at02: at(0.2), at12: at(1.2), at22: at(2.2) };
  const clap = await render(2, (t) => (t < 0.002 ? 0.8 : 0), through(makeOf('delay', { beats: 0.5, bpm: 120, again: 0.5, mix: 0.5, hz: 16000 })));
  report.echoes = [0, 0.25, 0.5, 0.75, 1].map((a) => +peak(clap[0].slice(a * RATE, (a + 0.01) * RATE)).toFixed(3));
  const wide = (w: number) => render(1, (t, side) => 0.2 * Math.sin(2 * Math.PI * 1000 * t) + (side ? -0.1 : 0.1) * Math.sin(2 * Math.PI * 700 * t), through(makeOf('width', { width: w })));
  const side = (d: Float32Array[]): number => +rms(d[0].map((x, i) => (x - d[1][i]) / 2)).toFixed(4);
  report.width = [side(await wide(0)), side(await wide(1)), side(await wide(2))];
}

/** Whole desks: ready chains, and the way from one snapshot to another while it plays. */
async function chains(): Promise<void> {
  const plain = await render(3, music, (c, s) => void s.connect(new Mixer(c, c.destination, { channels: { a: 1 } }).channel('a')));
  const out: Record<string, unknown> = {};
  for (const [name, rack] of Object.entries(SOUND_CHAINS)) {
    const d = await render(3, music, async (c, s) => {
      const m = new Mixer(c, c.destination, { channels: { a: 1 } });
      new SoundDesk(m, { strips: { a: { rack: rack } } });
      s.connect(m.channel('a'));
      await new Promise((r) => setTimeout(r, 60));
    });
    const spectrum = measureSpectrum(d, RATE).bands.map((b) => Math.round(b));
    out[name] = { level: +db(rms(d[0]) / rms(plain[0])).toFixed(1), peak: +db(peak(d[0])).toFixed(1), bands: spectrum.join(' ') };
  }
  out.plain = measureSpectrum(plain, RATE).bands.map((b) => Math.round(b)).join(' ');
  report.chains = out;
}


async function desk(): Promise<void> {
  const loud = noise(0.9);
  const a = await render(2, loud, (c, s) => void s.connect(oldMixer(c, c.destination, { music: 0.8, cars: 0.5 })('music')));
  const b = await render(2, loud, (c, s) => void s.connect(new Mixer(c, c.destination, { channels: { music: 0.8, cars: 0.5 } }).channel('music')));
  const grouped = await render(2, loud, (c, s) => {
    const m = new Mixer(c, c.destination, { channels: { music: { volume: 0.8, into: 'all' } }, groups: { all: 1 } });
    s.connect(m.channel('music'));
  });
  report.sameAsBefore = most(a[0], b[0]);
  report.sameInGroup = most(a[0], grouped[0]);
  const quiet = tone(440, 0.2);
  const one = async (build: (m: Mixer) => void): Promise<number[]> => (await render(1, quiet, (c, s) => {
    const m = new Mixer(c, c.destination, { channels: { a: { into: 'g', sends: { fx: 0.5 } }, b: 1 }, groups: { g: 1, fx: 1 } });
    s.connect(m.channel('a'));
    build(m);
  }, 1)).map((d) => +db(rms(d) / (0.2 * Math.SQRT1_2)).toFixed(2));
  report.routing = {
    plain: await one(() => {}), sideLeft: await one((m) => m.setSide('a', -1)), sideTouchedAndBack: await one((m) => (m.setSide('a', -1), m.setSide('a', 0))),
    muted: await one((m) => m.mute('a')), soloSelf: await one((m) => m.solo('a')), soloOther: await one((m) => m.solo('b')),
    soloGroup: await one((m) => m.solo('g')), soloEffect: await one((m) => m.solo('fx')),
  };
}

async function equalizer(): Promise<void> {
  const sets: Record<string, EqualizerBand[]> = {
    bell: [{ kind: 'bell', hz: 1000, gain: 9, q: 2 }], shelves: [{ kind: 'low shelf', hz: 200, gain: -8 }, { kind: 'high shelf', hz: 4000, gain: 6 }],
    cuts: [{ kind: 'low cut', hz: 120, slope: 24 }, { kind: 'high cut', hz: 6000, slope: 48 }], notch: [{ kind: 'notch', hz: 500 }],
    eight: Array.from({ length: 8 }, (_, i) => ({ kind: 'bell' as const, hz: 60 * 2 ** i, gain: i % 2 ? 6 : -6 })),
  };
  let worst = 0;
  for (const [name, bands] of Object.entries(sets)) {
    for (const hz of [60, 120, 250, 500, 1000, 2100, 4000, 6000, 9000]) {
      const [out] = await render(0.6, tone(hz, 0.05), through((c) => new Equalizer(c, bands)));
      const got = db(rms(out) / (0.05 * Math.SQRT1_2)), want = equalizerCurve(bands, hz, RATE);
      // What is as good as gone is measured against the rest of the render's ringing.
      const off = want < -60 ? (got < -55 ? 0 : 99) : Math.abs(got - want);
      if (off > worst) report.equalizerWorstAt = { name, hz, got, want };
      worst = Math.max(worst, off);
    }
  }
  report.equalizerWorst = worst;
  const follow: EqualizerBand[] = [{ kind: 'bell', hz: 1000, q: 1, follow: { above: -30, most: 9, share: 0.5 } }];
  const f: Record<string, number> = {};
  for (const level of [-40, -30, -24, -18, -6]) {
    const amp = 10 ** (level / 20);
    const [out] = await render(1, tone(1000, amp), through((c) => new Equalizer(c, follow)));
    f[level] = +db(rms(out) / (amp * Math.SQRT1_2)).toFixed(2);
  }
  report.follow = f;
}

async function dynamics(): Promise<void> {
  const own: Record<string, unknown> = {};
  const levels = [-50, -30, -24, -21, -12, -3];
  for (const [name, o] of Object.entries({ node: { threshold: -24, ratio: 4, knee: 6 }, hard: { threshold: -20, ratio: 8, knee: 0 }, soft: { threshold: -30, ratio: 3, knee: 24 }, kernel: { threshold: -24, ratio: 4, knee: 6, ahead: 0.005 } })) {
    const row: Record<string, number> = {};
    for (const l of levels) {
      const amp = 10 ** (l / 20);
      const [out] = await render(1.5, tone(1000, amp), through((c) => new Compressor(c, o)));
      row[l] = +(db(rms(out) / Math.SQRT1_2) - l).toFixed(2);
    }
    own[name] = row;
  }
  report.compressor = own;
  report.makeup = [compressorMakeup(-24, 6, 4), compressorMakeup(-20, 0, 8), compressorMakeup(-30, 24, 3)];
  // Half and half: where the two would be out of step, some pitches would vanish.
  const half: number[] = [];
  for (const hz of [83, 250, 1000, 4000]) half.push(db(rms((await render(1, tone(hz, 0.01), through((c) => new Compressor(c, { mix: 0.5 }))))[0]) / (0.01 * Math.SQRT1_2)));
  report.halfMix = half;
  const ducked = await render(2, tone(440, 0.05), async (c, s) => {
    const loud = c.createOscillator(), on = c.createGain();
    on.gain.value = 0;
    on.gain.setValueAtTime(0.5, 1);
    loud.connect(on);
    loud.start();
    const e = new Compressor(c, { threshold: -30, ratio: 4, side: on });
    await through(() => e)(c, s);
  });
  report.sideInput = [db(rms(ducked[0], 0.3, 0.5) / (0.05 * Math.SQRT1_2)), db(rms(ducked[0], 0.7, 1) / (0.05 * Math.SQRT1_2))];
  const strokes: Fill = (t, side, i) => (t % 0.5 < 0.1 ? tone(300, 0.4)(t, side, i) : noise(0.002)(t, side, i));
  const quietPart = (d: Float32Array): number => db(rms(d.slice(Math.floor(1.3 * RATE), Math.floor(1.49 * RATE)), 0, 1));
  report.hiss = { before: quietPart((await render(2, strokes, (c, s) => void s.connect(c.destination)))[0]), gate: quietPart((await render(2, strokes, through((c) => new Gate(c))))[0]), expander: quietPart((await render(2, strokes, through((c) => new Expander(c))))[0]) };
  const wild: Fill = (t, side, i) => noise(1.4)(t, side, i) * (0.3 + 0.7 * Math.abs(Math.sin(t * 9))) + 0.8 * Math.sin(2 * Math.PI * 12007.3 * t + 0.8);
  const limited = await render(3, wild, through((c) => new Limiter(c, { ceiling: -1 })));
  report.limiter = { peak: db(peak(limited[0])), truePeak: measureLoudness(limited, RATE).truePeak, before: db(peak((await render(3, wild, (c, s) => void s.connect(c.destination)))[0])) };
  const plain = await render(1, noise(0.3), (c, s) => void s.connect(c.destination));
  report.quietLimiter = most((await render(1, noise(0.3), through((c) => new Limiter(c))))[0], plain[0], 6 + 192 - 1);
  const drum: Fill = (t) => Math.sin(2 * Math.PI * 180 * t) * 0.3 * Math.exp(-((t % 0.5) * 9));
  const parts = async (o: object): Promise<number[]> => {
    const [d] = await render(2, drum, through((c) => new TransientShaper(c, o)));
    const at = (a: number, b: number): number => db(rms(d.slice(Math.floor(a * RATE), Math.floor(b * RATE)), 0, 1));
    return [at(1.5, 1.51), at(1.7, 1.9)];
  };
  report.transient = { plain: await parts({}), attack: await parts({ attack: 9 }), sustain: await parts({ sustain: -9 }) };
  const idle = { threshold: 0, ratio: 1 };
  const flat: Record<string, number> = {};
  for (const hz of [40, 100, 160, 300, 1000, 2800, 5000, 12000]) flat[hz] = +db(rms((await render(0.6, tone(hz, 0.05), through((c) => new ThreeBands(c, { bands: [idle, idle, idle] }))))[0]) / (0.05 * Math.SQRT1_2)).toFixed(3);
  report.threeBandsFlat = flat;
}

/** The biggest step from one sample to the next in a live context while something changes, over that of the sound alone. */
async function clicks(): Promise<void> {
  const c = new AudioContext({ sampleRate: RATE });
  if (c.state !== 'running') await c.resume();
  const url = URL.createObjectURL(new Blob([`registerProcessor('tape',class extends AudioWorkletProcessor{constructor(){super();this.a=[];this.port.onmessage=()=>{this.port.postMessage(this.a);this.a=[]}}process(i){if(i[0][0])this.a.push(i[0][0].slice());return true}})`], { type: 'text/javascript' }));
  await c.audioWorklet.addModule(url);
  const HZ = 200, amp = 0.4;
  /** Second difference: a tone's own is tiny, a click's is as high as the step. */
  const worst = async (build: (from: AudioNode, to: AudioNode) => (() => void)[] | Promise<(() => void)[]>): Promise<number> => {
    const o = c.createOscillator(), g = c.createGain(), end = c.createGain(), tape = new AudioWorkletNode(c, 'tape');
    o.frequency.value = HZ;
    g.gain.value = amp;
    o.connect(g);
    o.start();
    end.connect(tape).connect(c.destination);
    const steps = await build(g, end);
    const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
    await sleep(400);
    const take = (): Promise<Float32Array[]> => new Promise((r) => ((tape.port.onmessage = (e) => r(e.data as Float32Array[])), tape.port.postMessage(0)));
    await take();
    for (let k = 0; k < 3; k++) for (const s of steps) {
      s();
      await sleep(260);
    }
    const all = await take();
    tape.disconnect();
    o.stop();
    let m = 0, x1 = 0, x2 = 0, n = 0;
    for (const b of all) for (const x of b) {
      if (n++ > 2) m = Math.max(m, Math.abs(x - 2 * x1 + x2));
      x2 = x1;
      x1 = x;
    }
    return m / amp;
  };
  const w = (2 * Math.PI * HZ) / RATE;
  const mixer = (from: AudioNode, to: AudioNode): Mixer => {
    const m = new Mixer(c, to, { channels: { a: { into: 'g' }, b: 1 }, groups: { g: 1, h: 1 }, limit: 0 });
    from.connect(m.channel('a'));
    return m;
  };
  report.clicks = {
    tone: w * w,
    stepForComparison: await worst((from, to) => {
      const g = c.createGain();
      from.connect(g).connect(to);
      return [() => (g.gain.value = 0.5), () => (g.gain.value = 1)];
    }),
    volume: await worst((f, t) => { const m = mixer(f, t); return [() => m.setVolume('a', 0.3), () => m.setVolume('a', 1)]; }),
    mute: await worst((f, t) => { const m = mixer(f, t); return [() => m.mute('a'), () => m.mute('a', false)]; }),
    solo: await worst((f, t) => { const m = mixer(f, t); return [() => m.solo('b'), () => m.solo('b', false)]; }),
    side: await worst((f, t) => { const m = mixer(f, t); return [() => m.setSide('a', -1), () => m.setSide('a', 1)]; }),
    send: await worst((f, t) => { const m = mixer(f, t); return [() => m.setSend('a', 'h', 0.5), () => m.setSend('a', 'h', 0)]; }),
    equalizerKnob: await worst((f, t) => { const e = new Equalizer(c, [{ kind: 'bell', hz: 200, gain: 0 }]); f.connect(e.input); e.output.connect(t); return [() => e.band(0, { gain: 12 }), () => e.band(0, { hz: 900 }), () => e.band(0, { gain: 0, hz: 200 })]; }),
    effectComes: await worst((f, t) => { const r = new Rack(c, f, t), e = new Equalizer(c, [{ kind: 'low shelf', hz: 400, gain: 9 }]); r.add(e); return [() => r.turn(e, false), () => r.turn(e, true)]; }),
    effectsSwap: await worst((f, t) => {
      const r = new Rack(c, f, t), a = r.add(new Equalizer(c, [{ kind: 'low shelf', hz: 400, gain: 6 }])), b = r.add(new Compressor(c));
      return [() => r.move(b, 0), () => r.move(a, 0)];
    }),
    equalizersSwap: await worst((f, t) => {
      const r = new Rack(c, f, t), a = r.add(new Equalizer(c, [{ kind: 'low shelf', hz: 400, gain: 6 }])), b = r.add(new Equalizer(c, [{ kind: 'bell', hz: 300, gain: 6 }]));
      return [() => r.move(b, 0), () => r.move(a, 0)];
    }),
    compressorComes: await worst((f, t) => { const r = new Rack(c, f, t), e = r.add(new Compressor(c)); return [() => r.turn(e, false), () => r.turn(e, true)]; }),
    compressorChanges: await worst((f, t) => { const e = new Compressor(c, { threshold: -30 }); f.connect(e.input); e.output.connect(t); return [() => e.set({ threshold: -10 }), () => e.set({ ahead: 0.004 }), () => e.set({ threshold: -30, ahead: 0 })]; }),
    ...Object.fromEntries(await (async () => {
      const all: [string, number][] = [];
      for (const [kind, a, b] of [['reverb', { mix: 0.9 }, { seconds: 0.5 }], ['delay', { seconds: 0.2 }, { seconds: 0.4, again: 0.7 }], ['chorus', { depth: 1 }, { hz: 0.3 }], ['flanger', { depth: 0.2 }, { again: 0.2 }], ['phaser', { depth: 0.2 }, { again: 0 }], ['drive', { drive: 24 }, { drive: 3 }], ['tape', { worn: 1 }, { worn: 0 }], ['pitch', { semitones: 5 }, { semitones: -5 }], ['width', { width: 0 }, { width: 2 }], ['sweep', { hz: 400 }, { hz: 6000 }]] as const) {
        all.push([`${kind} knobs`, await worst((f, t) => { const e = makeOf(kind)(c); f.connect(e.input); e.output.connect(t); return [() => e.set(a), () => e.set(b)]; })]);
      }
      return all;
    })()),
    snapshots: await worst((f, t) => {
      const m = mixer(f, t), d = new SoundDesk(m, {}, { tunnel: { strips: { a: { volume: 0.6, rack: SOUND_CHAINS.tunnel } } }, water: { mix: SOUND_CHAINS.underWater as DeskEffect[] } });
      setInterval(() => d.step(0.016), 16);
      return [() => d.go('tunnel', 0.2), () => d.go('water', 0.2), () => d.go('', 0.2)];
    }),
    gateLoads: await worst((f, t) => { const r = new Rack(c, f, t); return [() => void r.add(new Limiter(c, { ceiling: -12 })), () => r.remove(r.effects[0])]; }),
  };
  // A meter, against the numbers for a file: a tone of -20 dBFS on both sides is -20 + 3.01 - 0.691 at 1 kHz... in LUFS.
  const o = c.createOscillator(), g = c.createGain();
  o.frequency.value = 997;
  g.gain.value = 0.1;
  o.connect(g);
  o.start();
  const meter = new SoundMeter(c, g);
  const until = c.currentTime + 4;
  while (c.currentTime < until) {
    meter.read();
    await new Promise((r) => requestAnimationFrame(r));
  }
  report.meter = { ...meter.reading };
  const spectrum = meter.readSpectrum();
  report.meterTop = (spectrum.indexOf(Math.max(...spectrum)) * RATE) / 2 / spectrum.length;
  await c.close();
}

async function cost(): Promise<void> {
  const eight: EqualizerBand[] = Array.from({ length: 8 }, (_, i) => ({ kind: 'bell' as const, hz: 60 * 2 ** i, gain: 3 }));
  const out: Record<string, number> = {};
  const all: Record<string, (c: OfflineAudioContext) => SoundEffect> = {
    'equalizer, 4 bands': (c) => new Equalizer(c, eight.slice(0, 4)), 'equalizer, 8 bands': (c) => new Equalizer(c, eight), 'a band that follows': (c) => new Equalizer(c, [{ kind: 'bell', hz: 1000, follow: { above: -30 } }]),
    'compressor (node)': (c) => new Compressor(c), 'compressor (looks ahead)': (c) => new Compressor(c, { ahead: 0.005 }), gate: (c) => new Gate(c), limiter: (c) => new Limiter(c), 'limiter, not between': (c) => new Limiter(c, { between: false }),
    'transient shaper': (c) => new TransientShaper(c), 'three bands': (c) => new ThreeBands(c), ...Object.fromEntries((['reverb', 'delay', 'chorus', 'flanger', 'phaser', 'tremolo', 'drive', 'tape', 'crusher', 'pitch', 'width', 'sweep'] as const).map((k) => [k, makeOf(k)])),
  };
  for (const [name, make] of Object.entries(all)) out[name] = +(100 * (await measureSoundCost(make, 8))).toFixed(2);
  report.cost = out;
}

const parts: Record<string, () => Promise<void>> = { desk, effects, chains, equalizer, dynamics, clicks, cost };
(window as unknown as { measure: unknown }).measure = async (which: string[]) => {
  for (const p of which) await parts[p]();
  return report;
};
