/**
 * Ears (`src/audio/listening/ears.ts`): what comes between the world and who listens. After a blast close by they ring and the world is
 * dull for some seconds; under water, in a helmet or in a car it sounds as it does there. Put it between a `SoundSpace` and
 * the mixer. Seven nodes, two of them only while the ears ring.
 */
import { holdParamAt } from '../lifecycle';

export type EarPlace = 'open' | 'water' | 'helmet' | 'car';
/** Above `hz` it is dull; around `body` Hz it booms by `boom` dB; and how much is left of the level. */
const PLACES: Readonly<Record<EarPlace, { hz: number; body: number; boom: number; gain: number }>> = {
  open: { hz: 20000, body: 300, boom: 0, gain: 1 },
  water: { hz: 430, body: 170, boom: 5, gain: 0.72 },
  helmet: { hz: 2100, body: 620, boom: 6, gain: 0.55 },
  car: { hz: 780, body: 120, boom: 5, gain: 0.5 },
};
/** From here on it hurts, dB, and so much more is as bad as it gets. */
const HURTS = 116, WORST = 24;
/** Hz: near what a ringing ear is tuned to. A second one beside it, so that it isn't a whistle. */
const RING = [3950, 6120] as const;

export class Ears {
  /** Connect the world here. */
  readonly input: GainNode;
  /** What is heard inside: one's own steps in the helmet, the radio in the car. A blast dulls it, water and doors don't. */
  readonly inside: GainNode;
  readonly output: GainNode;
  /** How loud the ringing may be, 0 to 1. Let people turn it off: some have it all the time. */
  ringing = 1;
  /** How hurt they are now, 0 to 1. */
  hurt = 0;
  private readonly wall: BiquadFilterNode;
  private readonly body: BiquadFilterNode;
  private readonly dull: BiquadFilterNode;
  private readonly left: GainNode;
  private tone: { gain: GainNode; sources: OscillatorNode[]; sent: number } | null = null;
  private where: EarPlace = 'open';
  private sentHz = 20000;
  private whine = 0;

  constructor(readonly context: BaseAudioContext, to?: AudioNode) {
    const c = context, top = Math.min(20000, c.sampleRate * 0.45);
    this.input = c.createGain();
    this.inside = c.createGain();
    this.output = c.createGain();
    this.left = c.createGain();
    [this.wall, this.body, this.dull] = [c.createBiquadFilter(), c.createBiquadFilter(), c.createBiquadFilter()];
    this.wall.type = this.dull.type = 'lowpass';
    this.wall.frequency.value = this.dull.frequency.value = top;
    this.wall.Q.value = this.dull.Q.value = 0;
    this.body.type = 'peaking';
    this.body.frequency.value = PLACES.open.body;
    this.body.gain.value = 0;
    this.input.connect(this.wall).connect(this.body).connect(this.left).connect(this.dull).connect(this.output);
    this.inside.connect(this.dull);
    if (to) this.output.connect(to);
  }

  get place(): EarPlace { return this.where; }
  /** Under water at once, out of a car as the door opens: it changes within a fifth of a second, without a click. */
  set place(p: EarPlace) {
    if (p === this.where) return;
    this.where = p;
    const { hz, body, boom, gain } = PLACES[p], t = this.context.currentTime;
    for (const [param, v] of [[this.wall.frequency, Math.min(hz, this.context.sampleRate * 0.45)], [this.body.frequency, body], [this.body.gain, boom], [this.left.gain, gain]] as const) { holdParamAt(param, t); param.setTargetAtTime(v, t, 0.06); }
  }

  /** Something this loud reached them, dB at the ear, `at` in the context's time (left out: now). */
  hit(level: number, at?: number): void {
    const much = Math.min(1, Math.max(0, (level - HURTS) / WORST)) * (this.where === 'open' ? 1 : 0.35);
    if (much <= 0) return;
    this.waiting.push({ much, at: at ?? this.context.currentTime });
  }
  private readonly waiting: { much: number; at: number }[] = [];

  /** Once a frame. */
  step(dt: number): void {
    const t = this.context.currentTime;
    for (let i = this.waiting.length - 1; i >= 0; i--) if (t >= this.waiting[i].at) { this.hurt = Math.max(this.hurt, this.waiting[i].much); this.whine = Math.max(this.whine, this.waiting[i].much); this.waiting.splice(i, 1); }
    // The world comes back within some seconds; the ringing outlasts it.
    this.hurt = this.hurt < 0.004 ? 0 : this.hurt * Math.exp(-dt / (1.1 + 1.6 * this.hurt));
    this.whine = this.whine < 0.004 ? 0 : this.whine * Math.exp(-dt / 2.8);
    const top = Math.min(20000, this.context.sampleRate * 0.45), hz = Math.min(top, 20000 * (380 / 20000) ** Math.sqrt(this.hurt));
    if (Math.abs(hz - this.sentHz) > 0.03 * this.sentHz) this.dull.frequency.setTargetAtTime((this.sentHz = hz), t, 0.03);
    const ring = this.whine * this.ringing * 0.02;
    if (ring > 0.0003 && !this.tone) this.begin(t);
    const tone = this.tone;
    if (!tone) return;
    if (Math.abs(ring - tone.sent) > 0.04 * tone.sent) tone.gain.gain.setTargetAtTime((tone.sent = ring), t, 0.12);
    if (ring <= 0.0003) {
      tone.gain.gain.setTargetAtTime(0, t, 0.05);
      for (const s of tone.sources) s.stop(t + 0.4);
      tone.sources[0].onended = () => tone.gain.disconnect();
      this.tone = null;
    }
  }

  private begin(t: number): void {
    const c = this.context, gain = c.createGain();
    gain.gain.value = 0;
    gain.connect(this.output);
    const sources = RING.map((hz, i) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = hz; g.gain.value = i ? 0.35 : 1; o.connect(g).connect(gain); o.start(t); return o; });
    this.tone = { gain, sources, sent: 0 };
  }

  dispose(): void {
    for (const s of this.tone?.sources ?? []) s.stop();
    this.tone?.gain.disconnect();
    for (const n of [this.input, this.inside, this.wall, this.body, this.left, this.dull, this.output]) n.disconnect();
  }
}
