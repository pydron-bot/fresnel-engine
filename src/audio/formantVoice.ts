/**
 * Zero-Asset 3-Formant Vowel Vocal Synthesizer (`FormantVoice`), ported from Sign Off into Fresnel Engine:
 *  - Shapes a sawtooth glottal buzz + onset breath noise through 3 gliding bandpass formant filters
 *    (`AH / UH / OH / EH / OO`) + chest low-pass + tanh grit waveshaper + optional vibrato & wooden jaw clack!
 *  - Great for expressive fighting-game efforts/shouts/pains/KOs or stylized character barks with zero audio files.
 */
import { getNoiseBuffer } from './noise';

export type VocalKind = 'effort' | 'shout' | 'pain' | 'oof' | 'scream' | 'talk';

export interface VoiceProfile {
  readonly pitch: number;
  readonly tract: number;
  readonly breath: number;
  readonly grit: number;
  readonly vibrato?: readonly [number, number];
  readonly clack?: boolean;
}

export const VOICE_PROFILES: Readonly<Record<string, VoiceProfile>> = {
  dale: { pitch: 118, tract: 1.0, breath: 0.25, grit: 0.15 },
  rox: { pitch: 225, tract: 1.17, breath: 0.45, grit: 0.05 },
  hollis: { pitch: 86, tract: 0.9, breath: 0.2, grit: 0.45 },
  mumbles: { pitch: 290, tract: 1.35, breath: 0.1, grit: 0.25, clack: true },
  margaret: { pitch: 195, tract: 1.12, breath: 0.2, grit: 0 },
  gus: { pitch: 102, tract: 0.95, breath: 0.3, grit: 0.35 },
  gideon: { pitch: 128, tract: 1.0, breath: 0.2, grit: 0.15, vibrato: [0.6, 6] },
};

type Vowel = readonly [number, number, number];
const AH: Vowel = [800, 1200, 2500];
const UH: Vowel = [640, 1190, 2390];
const OH: Vowel = [470, 900, 2400];
const EH: Vowel = [580, 1800, 2500];
const OO: Vowel = [350, 800, 2300];

interface VocalShape {
  vowels: readonly (readonly [Vowel, Vowel])[];
  dur: readonly [number, number];
  pitch: readonly [number, number, number];
  h: number;
  gain: number;
  grit: number;
}

const SHAPES: Readonly<Record<VocalKind, VocalShape>> = {
  effort: { vowels: [[AH, AH], [UH, UH], [EH, EH]], dur: [0.11, 0.1], pitch: [1.15, 1.3, 0.9], h: 0.8, gain: 0.5, grit: 0 },
  shout: { vowels: [[AH, AH], [EH, AH]], dur: [0.22, 0.14], pitch: [1.2, 1.45, 1.0], h: 0.6, gain: 0.7, grit: 0.1 },
  pain: { vowels: [[UH, UH], [OH, UH], [AH, UH]], dur: [0.12, 0.28], pitch: [1.55, 1.6, 0.8], h: 0.4, gain: 0.65, grit: 0.25 },
  oof: { vowels: [[OO, UH]], dur: [0.16, 0.06], pitch: [0.95, 0.95, 0.7], h: 1, gain: 0.55, grit: 0.1 },
  scream: { vowels: [[AH, AH], [EH, AH]], dur: [0.75, 0.2], pitch: [1.6, 1.85, 0.7], h: 0.3, gain: 0.75, grit: 0.45 },
  talk: { vowels: [[AH, EH], [OH, AH], [EH, OO], [UH, AH], [OO, EH]], dur: [0.07, 0.08], pitch: [1.0, 1.12, 0.92], h: 0.2, gain: 0.32, grit: 0 },
};

const Q = [7, 9, 10] as const;
const FORMANT_GAIN = [1, 0.55, 0.28] as const;

/**
 * Cut an `AudioParam` automation at `t` without a step discontinuity: `cancelAndHoldAtTime` freezes the
 * in-flight ramp at its current value (plain `cancelScheduledValues` mid-ramp snaps back to the last
 * set point -> audible click). Falls back to cancel + explicit hold of the present value.
 */
export function holdParamAt(param: AudioParam, t: number): void {
  const p = param as AudioParam & { cancelAndHoldAtTime?: (time: number) => AudioParam };
  if (typeof p.cancelAndHoldAtTime === 'function') {
    p.cancelAndHoldAtTime(t);
    return;
  }
  const v = param.value;
  param.cancelScheduledValues(t);
  param.setValueAtTime(v, t);
}

export class FormantVoice {
  private readonly current = new Map<number, GainNode>();
  private readonly curves = new Map<number, Float32Array<ArrayBuffer>>();
  private readonly live = new Set<AudioScheduledSourceNode>();
  private disposed = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly out: AudioNode,
    private readonly rng: () => number = Math.random,
  ) {}

  say(slot: number, profileOrId: string | VoiceProfile, kind: VocalKind, intensity = 0.6): void {
    if (this.disposed) return;
    const c = this.ctx;
    const t = c.currentTime + 0.005;
    const v = typeof profileOrId === 'string' ? (VOICE_PROFILES[profileOrId] ?? VOICE_PROFILES.dale) : profileOrId;
    const s = SHAPES[kind];
    const size = Math.max(0, Math.min(1, intensity));
    const random = this.rng;

    const prev = this.current.get(slot);
    if (prev) {
      holdParamAt(prev.gain, t);
      prev.gain.setTargetAtTime(0, t, 0.012);
    }

    const dur = s.dur[0] + s.dur[1] * size;
    const end = t + dur;
    const f0 = v.pitch * (0.94 + random() * 0.12);
    const [from, to] = s.vowels[Math.floor(random() * s.vowels.length)];

    const osc = c.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f0 * s.pitch[0], t);
    osc.frequency.linearRampToValueAtTime(f0 * s.pitch[1], t + dur * 0.25);
    osc.frequency.exponentialRampToValueAtTime(f0 * s.pitch[2], end);

    const grit = Math.min(1, v.grit + s.grit * size);
    let lfo: OscillatorNode | null = null;
    if (v.vibrato || grit > 0.2) {
      lfo = c.createOscillator();
      const depth = c.createGain();
      if (v.vibrato) {
        lfo.frequency.value = v.vibrato[1];
        depth.gain.value = f0 * (2 ** (v.vibrato[0] / 12) - 1);
      } else {
        lfo.frequency.value = 26 + grit * 18;
        depth.gain.value = f0 * 0.06 * grit;
      }
      lfo.connect(depth).connect(osc.frequency);
    }

    const voiced = c.createGain();
    voiced.gain.value = 1 - v.breath * 0.5;
    const src = c.createGain();
    osc.connect(voiced).connect(src);

    const nz = c.createBufferSource();
    nz.buffer = getNoiseBuffer(c);
    nz.loop = true;
    const breath = c.createGain();
    breath.gain.setValueAtTime(s.h * 1.4, t);
    breath.gain.exponentialRampToValueAtTime(Math.max(0.02, v.breath * 0.9), t + 0.05);
    nz.connect(breath).connect(src);

    const vowel = c.createGain();
    vowel.gain.value = 3.2;
    for (let k = 0; k < 3; k++) {
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = Q[k];
      bp.frequency.setValueAtTime(from[k] * v.tract, t);
      bp.frequency.linearRampToValueAtTime(to[k] * v.tract, end);
      const g = c.createGain();
      g.gain.value = FORMANT_GAIN[k];
      src.connect(bp).connect(g).connect(vowel);
    }

    const chest = c.createBiquadFilter();
    chest.type = 'lowpass';
    chest.frequency.value = 320;
    const chestGain = c.createGain();
    chestGain.gain.value = 0.12;
    voiced.connect(chest).connect(chestGain).connect(vowel);

    const shaper = c.createWaveShaper();
    shaper.curve = this.curve(Math.round(1 + grit * 6));
    const env = c.createGain();
    const peak = s.gain * (0.6 + 0.4 * size);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(peak, t + 0.012);
    env.gain.setValueAtTime(peak, t + dur * 0.55);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    vowel.connect(shaper).connect(env).connect(this.out);
    this.current.set(slot, env);

    osc.start(t);
    nz.start(t, random() * 0.8);
    lfo?.start(t);
    const stop = end + 0.05;
    osc.stop(stop);
    nz.stop(stop);
    lfo?.stop(stop);
    this.live.add(osc);
    this.live.add(nz);
    if (lfo) this.live.add(lfo);
    osc.onended = () => {
      this.live.delete(osc);
      this.live.delete(nz);
      if (lfo) this.live.delete(lfo);
      if (this.current.get(slot) === env) this.current.delete(slot);
      env.disconnect();
    };
    if (v.clack) {
      this.clack(t);
      this.clack(end - 0.02);
    }
  }

  private clack(at: number): void {
    const c = this.ctx;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(1700, at);
    o.frequency.exponentialRampToValueAtTime(900, at + 0.025);
    g.gain.setValueAtTime(0.25, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.03);
    o.connect(g).connect(this.out);
    o.start(at);
    o.stop(at + 0.05);
    this.live.add(o);
    o.onended = () => {
      this.live.delete(o);
      g.disconnect();
    };
  }

  /** Stop every sounding voice immediately and disconnect it. Idempotent; `say()` is a no-op afterwards. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const src of this.live) {
      try { src.stop(); } catch { /* already stopped */ }
      try { src.disconnect(); } catch { /* ignore */ }
    }
    this.live.clear();
    for (const env of this.current.values()) {
      try { env.disconnect(); } catch { /* ignore */ }
    }
    this.current.clear();
    this.curves.clear();
  }

  private curve(k: number): Float32Array<ArrayBuffer> {
    let cv = this.curves.get(k);
    if (!cv) {
      cv = new Float32Array(new ArrayBuffer(256 * 4));
      for (let i = 0; i < 256; i++) {
        const x = (i / 255) * 2 - 1;
        cv[i] = Math.tanh(k * x) / Math.tanh(k);
      }
      this.curves.set(k, cv);
    }
    return cv;
  }
}
