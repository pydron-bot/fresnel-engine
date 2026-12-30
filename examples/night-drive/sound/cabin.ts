/** Sounds of the cab itself: rain on the roof and the glass, the wipers, the indicator's relay, and knocks. */
import type { CarNoiseBank } from '../../../src/audio/carSound';

const MAX = 0.12;

/** A loop of drops on sheet metal: each a tick with a little ring of its own. */
function drops(ctx: BaseAudioContext, perSecond: number, low: number, high: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const n = rate * 3;
  const buffer = ctx.createBuffer(2, n, rate);
  const a = buffer.getChannelData(0);
  const b = buffer.getChannelData(1);
  let r = 11;
  const random = (): number => (r = (r * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < perSecond * 3; k++) {
    const at = Math.floor(random() * n);
    const hz = low * (high / low) ** random();
    const ring = 0.0012 + 0.004 * random() ** 2;
    const loud = 0.5 * random() ** 3 + 0.04;
    const pan = random();
    const long = Math.floor(ring * 7 * rate);
    for (let i = 0; i < long; i++) {
      const v = loud * Math.sin((2 * Math.PI * hz * i) / rate) * Math.exp(-i / (ring * rate));
      // Over the seam, so that the loop has none.
      const j = (at + i) % n;
      a[j] += v * (1 - pan);
      b[j] += v * pan;
    }
  }
  return buffer;
}

function click(ctx: BaseAudioContext, hz: number): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * 0.03);
  const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buffer.getChannelData(0);
  for (let i = 0; i < n; i++) {
    const t = i / ctx.sampleRate;
    d[i] = Math.sin(2 * Math.PI * hz * t) * Math.exp(-t / 0.0022) + 0.5 * Math.sin(2 * Math.PI * hz * 0.31 * t) * Math.exp(-t / 0.005);
  }
  return buffer;
}

export class CabSounds {
  private readonly roof: GainNode;
  private readonly glass: GainNode;
  private readonly loops: AudioBufferSourceNode[] = [];
  private readonly tick: AudioBuffer;
  private readonly tock: AudioBuffer;
  private lit = false;
  private stroke = -1;
  private back = false;
  /** Strokes of the wipers so far. */
  strokes = 0;

  constructor(private readonly ctx: BaseAudioContext, private readonly bank: CarNoiseBank, private readonly to: AudioNode) {
    const loop = (buffer: AudioBuffer, rate: number): GainNode => {
      const s = ctx.createBufferSource();
      const g = ctx.createGain();
      s.buffer = buffer;
      s.loop = true;
      s.playbackRate.value = rate;
      g.gain.value = 0;
      s.connect(g).connect(to);
      s.start();
      this.loops.push(s);
      return g;
    };
    this.roof = loop(drops(ctx, 420, 500, 1900), 1);
    this.glass = loop(drops(ctx, 300, 1500, 4200), 1.07);
    this.tick = click(ctx, 2300);
    this.tock = click(ctx, 1750);
  }

  /** `cover` 0 on a motorcycle: neither roof nor wipers. `lamp`: the indicator is lit right now. */
  update(o: { wet: number; speed: number; cover: number; lamp: boolean }): void {
    const t = this.ctx.currentTime;
    const rain = o.wet * o.cover;
    this.roof.gain.setTargetAtTime(0.55 * rain, t, 0.3);
    // The faster it goes the more of it the windshield meets.
    this.glass.gain.setTargetAtTime(0.4 * rain * Math.min(1, 0.25 + Math.abs(o.speed) / 40), t, 0.3);
    if (o.lamp !== this.lit) {
      this.lit = o.lamp;
      this.play(o.lamp ? this.tick : this.tock, 0.2);
    }
    if (rain < 0.15) {
      this.stroke = -1;
      return;
    }
    if (this.stroke < 0) this.stroke = t + 0.3;
    // Up and back again, and a rest in between that is shorter in heavy rain.
    while (this.stroke < t + MAX) {
      this.wipe(Math.max(t, this.stroke), this.back);
      this.stroke += this.back ? 0.62 + 0.9 * (1 - rain) : 0.58;
      this.back = !this.back;
    }
  }

  private play(buffer: AudioBuffer, level: number, at = this.ctx.currentTime): void {
    const s = this.ctx.createBufferSource();
    const g = this.ctx.createGain();
    s.buffer = buffer;
    g.gain.value = level;
    s.connect(g).connect(this.to);
    s.start(at);
    s.onended = () => { s.disconnect(); g.disconnect(); };
  }

  /** One stroke: rubber over wet glass, and a soft knock where it turns round. */
  private wipe(at: number, back: boolean): void {
    this.strokes++;
    const { ctx } = this;
    const s = ctx.createBufferSource();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    s.buffer = this.bank.pink;
    f.type = 'bandpass';
    f.Q.value = 1.6;
    f.frequency.setValueAtTime(back ? 1000 : 620, at);
    f.frequency.linearRampToValueAtTime(back ? 560 : 1150, at + 0.5);
    g.gain.value = 0;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.16, at + 0.12);
    g.gain.linearRampToValueAtTime(0.11, at + 0.42);
    g.gain.linearRampToValueAtTime(0, at + 0.52);
    s.connect(f).connect(g).connect(this.to);
    s.start(at, Math.random());
    s.stop(at + 0.55);
    s.onended = () => { s.disconnect(); f.disconnect(); g.disconnect(); };
    this.knock(at + 0.5, 0.07, 95);
  }

  /** A thud of the body: `level` 0..1. */
  knock(at: number, level: number, hz = 62, tail = 0.05): void {
    const { ctx } = this;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(hz, at);
    o.frequency.exponentialRampToValueAtTime(hz * 0.55, at + tail * 3);
    g.gain.value = 0;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + 0.004);
    g.gain.setTargetAtTime(0, at + 0.006, tail);
    o.connect(g).connect(this.to);
    o.start(at);
    o.stop(at + tail * 8);
    o.onended = () => { o.disconnect(); g.disconnect(); };
  }

  /** Touching something: a knock, and metal the harder it was. */
  hit(strength: number): void {
    const t = this.ctx.currentTime;
    const k = Math.min(1, strength);
    this.knock(t, 0.35 + 0.6 * k, 70, 0.05 + 0.06 * k);
    const s = this.ctx.createBufferSource();
    const f = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    s.buffer = this.bank.white;
    f.type = 'bandpass';
    f.frequency.value = 1500 - 700 * k;
    f.Q.value = 0.7;
    g.gain.value = 0;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.25 + 0.9 * k, t + 0.003);
    g.gain.setTargetAtTime(0, t + 0.01, 0.04 + 0.16 * k);
    s.connect(f).connect(g).connect(this.to);
    s.start(t, Math.random());
    s.stop(t + 1.2);
    s.onended = () => { s.disconnect(); f.disconnect(); g.disconnect(); };
  }

  dispose(): void {
    for (const s of this.loops) { s.stop(); s.disconnect(); }
    this.roof.disconnect();
    this.glass.disconnect();
  }
}
