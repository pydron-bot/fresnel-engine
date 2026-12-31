import { Reverb } from '../../audio/effects';
import { Mixer } from '../../audio/mixer';
import { glide, type SoundEffect } from '../../audio/rack';
import type { RoomAcousticEstimate } from './types';

/** One short diffuser feeds damped delay lines. Moving never rebuilds an impulse. */
export class RoomReverbEffect implements SoundEffect {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly diffuse: Reverb;
  private readonly tails: {
    delay: DelayNode;
    feedback: GainNode;
    low: BiquadFilterNode;
    pan: StereoPannerNode;
  }[] = [];
  private readonly early: { delay: DelayNode; pan: StereoPannerNode; gain: GainNode }[] = [];
  constructor(private readonly ctx: BaseAudioContext) {
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.diffuse = new Reverb(ctx, { seconds: 0.12, wait: 0.008, hz: 6000, quality: 'low', mix: 1 });
    this.input.connect(this.diffuse.input);
    for (const seconds of [0.029, 0.037, 0.043, 0.053]) {
      const delay = ctx.createDelay(0.2),
        feedback = ctx.createGain(),
        low = ctx.createBiquadFilter(),
        pan = ctx.createStereoPanner();
      delay.delayTime.value = seconds;
      feedback.gain.value = 0;
      low.type = 'lowpass';
      low.Q.value = -6;
      pan.pan.value = this.tails.length % 2 === 0 ? -0.62 : 0.62;
      this.diffuse.output.connect(delay).connect(low).connect(feedback).connect(delay);
      const level = ctx.createGain();
      level.gain.value = 0.21;
      low.connect(pan).connect(level).connect(this.output);
      this.tails.push({ delay, feedback, low, pan });
    }
    for (let i = 0; i < 2; i++) {
      const delay = ctx.createDelay(0.2),
        pan = ctx.createStereoPanner(),
        gain = ctx.createGain();
      this.input.connect(delay).connect(pan).connect(gain).connect(this.output);
      gain.gain.value = 0;
      this.early.push({ delay, pan, gain });
    }
  }
  applyEstimate(est: RoomAcousticEstimate) {
    const ctx = this.ctx;
    this.tails.forEach(({ delay, low, feedback }, i) => {
      // One cycle attenuates by 60 dB times its share of the decay time.
      const seconds =
        i === 0 && est.flutterMs > 0 ? Math.min(0.18, est.flutterMs / 1000) : [0.029, 0.037, 0.043, 0.053][i];
      const decay = 10 ** ((-3 * seconds) / Math.max(0.1, est.rt60Sec));
      glide(delay.delayTime, seconds, ctx, 0.14);
      glide(low.frequency, est.tailLowpassHz, ctx, 0.14);
      glide(feedback.gain, Math.min(0.94, Math.max(decay, i === 0 ? est.flutterFeedback : 0)), ctx, 0.14);
    });
    this.early.forEach(({ delay, pan, gain }, i) => {
      const tap = est.earlyEchoes[i];
      glide(gain.gain, tap?.gain ?? 0, ctx, 0.08);
      if (!tap) return;
      glide(delay.delayTime, Math.min(0.18, tap.delayMs / 1000), ctx, 0.08);
      glide(pan.pan, tap.pan, ctx, 0.08);
    });
  }
  dispose() {
    this.input.disconnect();
    this.output.disconnect();
    this.diffuse.dispose();
    for (const nodes of [...this.tails, ...this.early])
      for (const node of Object.values(nodes)) node.disconnect();
  }
}

export class RoomSoundEngine {
  readonly ctx: AudioContext;
  readonly mixer: Mixer;
  readonly roomFx: RoomReverbEffect;
  private readonly occlusionLp: BiquadFilterNode;
  private readonly speakerHp: BiquadFilterNode;
  private readonly speakerPeak: BiquadFilterNode;
  roomEnabled = true;
  phoneSpeaker = false;

  private readonly ownsContext: boolean;
  constructor(existingCtx?: AudioContext, output?: AudioNode) {
    if (output && output.context !== existingCtx)
      throw new Error('Choose an output from the same audio context.');
    this.ownsContext = !existingCtx;
    this.ctx = existingCtx ?? new AudioContext();
    this.speakerHp = this.ctx.createBiquadFilter();
    this.speakerHp.type = 'highpass';
    this.speakerHp.frequency.value = 20;
    this.speakerPeak = this.ctx.createBiquadFilter();
    this.speakerPeak.type = 'peaking';
    this.speakerPeak.frequency.value = 2400;
    this.speakerPeak.gain.value = 0;
    this.speakerHp.connect(this.speakerPeak).connect(output ?? this.ctx.destination);

    // Send the ball to the same rack that accepts other game effects.
    this.mixer = new Mixer(this.ctx, this.speakerHp, {
      groups: {
        roomBus: { volume: 0.92 },
      },
      channels: {
        ball: { volume: 0.95, sends: { roomBus: 0.65 } },
      },
    });
    this.roomFx = new RoomReverbEffect(this.ctx);
    this.mixer.rackOf('roomBus').add(this.roomFx);

    this.occlusionLp = this.ctx.createBiquadFilter();
    this.occlusionLp.type = 'lowpass';
    this.occlusionLp.frequency.value = 18000;
    this.occlusionLp.connect(this.mixer.channel('ball'));
  }

  setRoomEnabled(on: boolean): void {
    this.roomEnabled = on;
    if (!on) {
      this.mixer.setSend('ball', 'roomBus', 0, 0.06);
      glide(this.occlusionLp.frequency, 18000, this.ctx, 0.06);
    }
  }

  setPhoneSpeaker(on: boolean): void {
    this.phoneSpeaker = on;
    glide(this.speakerHp.frequency, on ? 280 : 20, this.ctx, 0.06);
    glide(this.speakerPeak.gain, on ? 4.5 : 0, this.ctx, 0.06);
  }

  update(est: RoomAcousticEstimate): void {
    this.roomFx.applyEstimate(est);
    this.mixer.setSend('ball', 'roomBus', this.roomEnabled ? est.reverbSend : 0, 0.12);
    glide(this.occlusionLp.frequency, this.roomEnabled ? est.occlusionHz : 18000, this.ctx, 0.1);
  }

  /** Synthesize a crisp physical rubber-ball bounce straight into the `Mixer` `'ball'` strip! */
  playBallBounce(intensity = 0.85): void {
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    const t = this.ctx.currentTime;
    const g = Math.max(0.15, Math.min(1.0, intensity));

    // Hollow rubber pop (pitch-swept sine + crisp contact noise click)
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195 + g * 85, t);
    osc.frequency.exponentialRampToValueAtTime(68, t + 0.09);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0.001, t);
    env.gain.linearRampToValueAtTime(0.52 * g, t + 0.004);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.14);

    osc.connect(env).connect(this.occlusionLp);
    osc.start(t);
    osc.stop(t + 0.16);
  }

  dispose(): void {
    this.mixer.dispose();
    this.occlusionLp.disconnect();
    this.speakerHp.disconnect();
    this.speakerPeak.disconnect();
    if (this.ownsContext && this.ctx.state !== 'closed') void this.ctx.close();
  }
}

/** Approximate the decay envelope for plots. This is not a capture of the audio graph. */
export function measureZoneImpulseTail(
  est: RoomAcousticEstimate,
  sampleRate = 24000,
): {
  tailEnergyRatio: number;
  peakHz: number;
} {
  const dur = 1.6;
  const n = Math.floor(sampleRate * dur);
  const ir = new Float32Array(n);
  const decayK = 6.9 / Math.max(0.18, est.rt60Sec);
  const flutterSamp = est.flutterMs > 1 ? Math.floor((est.flutterMs / 1000) * sampleRate) : 0;
  let early = 0,
    late = 0;
  let s = 149;
  for (let i = 0; i < n; i++) {
    s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0;
    let v = ((s / 4294967296) * 2 - 1) * Math.exp(-decayK * (i / sampleRate));
    if (flutterSamp > 0 && i % flutterSamp < 12) {
      v += Math.pow(est.flutterFeedback, Math.floor(i / flutterSamp) * 0.55) * 1.4;
    }
    ir[i] = v;
    if (i < sampleRate * 0.08) early += v * v;
    else if (i < sampleRate * 0.9) late += v * v;
  }
  return {
    tailEnergyRatio: Number((late / Math.max(1e-6, early)).toFixed(3)),
    peakHz: est.tailLowpassHz,
  };
}
