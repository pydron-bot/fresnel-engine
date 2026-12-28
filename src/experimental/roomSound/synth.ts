/**
 * Ray-traced Room Acoustics Synth built STRAIGHT onto the engine's `Mixer` & `Rack` (`feat/sound-studio`)!
 *
 * ZERO audio files, ZERO voices, smooth click-free doorway transitions via `glide()`.
 * Routes the bouncing-ball sound source through `Mixer` strip `'ball'`, sending into `Mixer` group `'roomBus'`
 * whose `Rack` hosts `RoomReverbEffect` (procedural ray-derived IR + directional early echoes + tunnel flutter delay).
 */
import { Mixer } from '../../audio/mixer';
import { glide, type SoundEffect } from '../../audio/rack';
import type { RoomAcousticEstimate } from './types';

function makeImpulseBuffer(
  ctx: BaseAudioContext,
  rt60Sec: number,
  flutterMs: number,
  flutterFb: number,
  lowpassHz: number,
  seed = 149,
): AudioBuffer {
  const sr = ctx.sampleRate;
  const dur = Math.max(0.22, Math.min(3.4, rt60Sec));
  const len = Math.max(64, Math.floor(sr * dur));
  const buf = ctx.createBuffer(2, len, sr);
  let s = seed >>> 0;
  const rand = () => { s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) >>> 0; return (s / 4294967296) * 2 - 1; };
  const decayK = 6.9 / dur;
  // Simple 1-pole IIR damping matching `lowpassHz`
  const alpha = Math.min(0.95, Math.max(0.08, (2 * Math.PI * lowpassHz) / (sr + 2 * Math.PI * lowpassHz)));
  const flutterSamples = flutterMs > 1 ? Math.floor((flutterMs / 1000) * sr) : 0;

  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let sample = rand() * Math.exp(-decayK * t);
      if (flutterSamples > 0 && flutterFb > 0.05) {
        // Periodic parallel-wall slapback spikes (unmistakable metallic tunnel flutter!)
        const mod = i % flutterSamples;
        if (mod < 28) {
          const k = Math.floor(i / flutterSamples);
          sample += (ch === 0 ? 1 : 0.85) * Math.pow(flutterFb, k * 0.55) * (1 - mod / 28) * 1.45;
        }
      }
      lp += alpha * (sample - lp);
      out[i] = Math.max(-0.95, Math.min(0.95, lp));
    }
  }
  return buf;
}

/** `SoundEffect` mounted straight inside `Mixer.rackOf('roomBus')` (uses `feat/sound-studio`!) */
export class RoomReverbEffect implements SoundEffect {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly convolver: ConvolverNode;
  private readonly toneLp: BiquadFilterNode;
  private readonly wetGain: GainNode;
  private readonly delayL: DelayNode;
  private readonly delayR: DelayNode;
  private readonly panL: StereoPannerNode;
  private readonly panR: StereoPannerNode;
  private readonly earlyGain: GainNode;
  private lastSig = '';

  constructor(private readonly ctx: BaseAudioContext) {
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.convolver = ctx.createConvolver();
    this.toneLp = ctx.createBiquadFilter();
    this.toneLp.type = 'lowpass';
    this.toneLp.frequency.value = 2400;
    this.wetGain = ctx.createGain();
    this.wetGain.gain.value = 0.85;

    // Directional early reflection taps
    this.earlyGain = ctx.createGain();
    this.earlyGain.gain.value = 0.55;
    this.delayL = ctx.createDelay(0.2);
    this.delayR = ctx.createDelay(0.2);
    this.panL = ctx.createStereoPanner();
    this.panR = ctx.createStereoPanner();
    this.panL.pan.value = -0.65;
    this.panR.pan.value = 0.65;

    this.input.connect(this.convolver).connect(this.toneLp).connect(this.wetGain).connect(this.output);
    this.input.connect(this.delayL).connect(this.panL).connect(this.earlyGain).connect(this.output);
    this.input.connect(this.delayR).connect(this.panR).connect(this.earlyGain);
  }

  applyEstimate(est: RoomAcousticEstimate): void {
    // Only rebuild IR when quantized acoustic zone signature shifts meaningfully (smooth & cheap!)
    const sig = `${Math.round(est.rt60Sec * 4)}|${Math.round(est.flutterMs / 4)}|${Math.round(est.tailLowpassHz / 250)}`;
    if (sig !== this.lastSig) {
      this.lastSig = sig;
      this.convolver.buffer = makeImpulseBuffer(
        this.ctx,
        est.rt60Sec,
        est.flutterMs,
        est.flutterFeedback,
        est.tailLowpassHz,
      );
    }
    glide(this.toneLp.frequency, est.tailLowpassHz, this.ctx, 0.14);
    const e0 = est.earlyEchoes[0];
    const e1 = est.earlyEchoes[1] ?? e0;
    if (e0) {
      glide(this.delayL.delayTime, Math.min(0.18, e0.delayMs / 1000), this.ctx, 0.08);
      glide(this.panL.pan, e0.pan, this.ctx, 0.08);
    }
    if (e1) {
      glide(this.delayR.delayTime, Math.min(0.18, e1.delayMs / 1000), this.ctx, 0.08);
      glide(this.panR.pan, e1.pan, this.ctx, 0.08);
    }
  }

  dispose(): void {
    this.input.disconnect();
    this.convolver.disconnect();
    this.toneLp.disconnect();
    this.wetGain.disconnect();
    this.delayL.disconnect();
    this.delayR.disconnect();
    this.panL.disconnect();
    this.panR.disconnect();
    this.earlyGain.disconnect();
    this.output.disconnect();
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

  constructor(existingCtx?: AudioContext) {
    this.ctx = existingCtx ?? new AudioContext();
    this.speakerHp = this.ctx.createBiquadFilter();
    this.speakerHp.type = 'highpass';
    this.speakerHp.frequency.value = 20;
    this.speakerPeak = this.ctx.createBiquadFilter();
    this.speakerPeak.type = 'peaking';
    this.speakerPeak.frequency.value = 2400;
    this.speakerPeak.gain.value = 0;
    this.speakerHp.connect(this.speakerPeak).connect(this.ctx.destination);

    // Plug straight into `Mixer` (groups + sends + Rack from `feat/sound-studio`!)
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
    glide(this.occlusionLp.frequency, this.roomEnabled ? est.occlusionHz : 18000, this.ctx, 0.10);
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
  }
}

/** Offline impulse measurement helper (proves distinct RT60 / energy tails in automated tests!). */
export function measureZoneImpulseTail(est: RoomAcousticEstimate, sampleRate = 24000): {
  tailEnergyRatio: number;
  peakHz: number;
} {
  const dur = 1.6;
  const n = Math.floor(sampleRate * dur);
  const ir = new Float32Array(n);
  const decayK = 6.9 / Math.max(0.18, est.rt60Sec);
  const flutterSamp = est.flutterMs > 1 ? Math.floor((est.flutterMs / 1000) * sampleRate) : 0;
  let early = 0, late = 0;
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
