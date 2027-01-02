import { getNoiseBuffer } from '../audio/noise';
import { suspendWhenHidden } from '../audio/lifecycle';

/** The wind's two seconds of pink-ish noise, one for each context: a game with a bus a level works it out once. */
const WIND = new WeakMap<BaseAudioContext, AudioBuffer>();
function windBuffer(ctx: BaseAudioContext): AudioBuffer {
  let buf = WIND.get(ctx);
  if (buf) return buf;
  const len = ctx.sampleRate * 2;
  buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + w * 0.029;
    b1 = 0.985 * b1 + w * 0.032;
    b2 = 0.950 * b2 + w * 0.048;
    data[i] = (b0 + b1 + b2 + w * 0.015) * 0.45;
  }
  WIND.set(ctx, buf);
  return buf;
}

/**
 * Procedural Zero-Asset Spatial Web Audio Bus (`AudioBus`).
 * Synthesizes ambient wind, dynamic vehicle engine hum, and impact/gust bursts using pure Web Audio
 * (auto-resumes safely on first user gesture; 0 external audio files required).
 */
export class AudioBus {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private windGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private wind: AudioBufferSourceNode | null = null;
  private engineGain: GainNode | null = null;
  private enabled = false;
  /** 6.19: master level 0 … 2 (× the bus's own 0.32), e.g. a game's SFX volume setting. */
  private volume = 1;
  private unwatch: (() => void) | null = null;
  private readonly shared: (() => AudioContext | null) | null;

  /**
   * `context`: play on a context of the caller's (made when sound is first turned on) in place of one of this bus's
   * own, so that a game with a bus a level goes on sounding from one to the next: a browser only lets a new context
   * sound after another touch. The bus never closes it: {@link fadeOut} the old level's, and turn the next one's on.
   */
  constructor(o: { context?: () => AudioContext | null } = {}) {
    this.shared = o.context ?? null;
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  /** The audio context while sound is on (null until the first toggle, or while off): for voices of a game's own. */
  get context(): AudioContext | null {
    return this.enabled ? this.ctx : null;
  }

  /** The master bus voices of a game's own mix into (null until initialised). */
  get output(): AudioNode | null {
    return this.master;
  }

  /**
   * Get everything ready without a sound, so that the touch that turns sound on ({@link toggle}) has next to nothing
   * left to do: call it behind a loading screen. A context made before the player has touched the page stays asleep
   * until then. Sound is still off afterwards.
   */
  prepare(): void {
    this.ensureInit();
  }

  toggle(): boolean {
    if (this.enabled) {
      this.enabled = false;
      if (this.master && this.ctx) this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
      return false;
    }
    this.ensureInit();
    this.enabled = true;
    if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') {
      void this.ctx.resume().catch(() => {}); // A later gesture can retry a blocked or interrupted context.
    }
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(0.32 * this.volume, this.ctx.currentTime, 0.12);
    return true;
  }

  /**
   * 6.19: the bus's master level, 0 … 2 (1 = as before; everything played through it, a game's own voices on
   * `output` included).
   */
  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(2, Number.isFinite(v) ? v : 1));
    if (this.enabled && this.master && this.ctx) this.master.gain.setTargetAtTime(0.32 * this.volume, this.ctx.currentTime, 0.05);
  }

  /** Everything on the bus down to silence over `seconds`, for good: its game is over, another's bus takes its place. */
  fadeOut(seconds = 0.4): void {
    this.enabled = false;
    if (this.master && this.ctx) {
      const { gain } = this.master;
      const t = this.ctx.currentTime;
      gain.cancelScheduledValues(t);
      gain.setValueAtTime(gain.value, t);
      gain.linearRampToValueAtTime(0, t + seconds);
    }
  }

  private ensureInit(): void {
    if (this.ctx || typeof window === 'undefined') return;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    const ctx = this.shared ? this.shared() : AC ? new AC() : null;
    if (!ctx) return;
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    // Filtered pink-ish wind bed
    const noise = ctx.createBufferSource();
    noise.buffer = windBuffer(ctx);
    noise.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.14;
    noise.connect(lp).connect(windGain).connect(master);
    noise.start();

    // Soft sports-coupe turbine/engine synth
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 58;
    const engFilter = ctx.createBiquadFilter();
    engFilter.type = 'lowpass';
    engFilter.frequency.value = 220;
    const engGain = ctx.createGain();
    engGain.gain.value = 0.0;
    osc.connect(engFilter).connect(engGain).connect(master);
    osc.start();

    this.ctx = ctx;
    this.master = master;
    // 6.19: silence a hidden tab (the loops would otherwise hang at their last level).
    this.unwatch = suspendWhenHidden(ctx, () => this.enabled);
    this.wind = noise;
    this.windGain = windGain;
    this.engineOsc = osc;
    this.engineGain = engGain;
  }

  update(windStrength: number, vehicleSpeed: number, driving: boolean): void {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.windGain?.gain.setTargetAtTime(0.06 + Math.min(0.35, windStrength * 0.14), t, 0.1);
    const targetEng = driving ? 0.04 + Math.min(0.14, Math.abs(vehicleSpeed) * 0.005) : 0;
    this.engineGain?.gain.setTargetAtTime(targetEng, t, 0.08);
    this.engineOsc?.frequency.setTargetAtTime(56 + Math.min(180, Math.abs(vehicleSpeed) * 6.2), t, 0.06);
  }

  playImpact(strength = 0.8): void {
    if (!this.enabled || !this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140 * Math.max(0.5, strength), t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.18);
    g.gain.setValueAtTime(0.28 * Math.min(1, strength), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.24);
  }

  playChime(step = 0): void {
    if (!this.enabled || !this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    const freqs = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.5];
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqs[step % freqs.length], t);
    g.gain.setValueAtTime(0.24, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.38);
  }

  /** Procedural gunshot / melee / launcher / gadget SFX burst. */
  playWeaponSfx(kind: 'pistol' | 'smg' | 'shotgun' | 'rocket' | 'explosion' | 'horn' | 'taser' | 'punch' | 'throw' | 'carHorn'): void {
    if (!this.enabled || !this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const burstNoise = (dur: number, cutoff: number, vol: number, type: BiquadFilterType = 'bandpass') => {
      // Reuse the shared per-context 1 s white-noise buffer (no per-shot AudioBuffer allocation). The old
      // baked-in sample decay exp(-x / 0.32) is folded into the gain ramp: vol * e^(-x/0.32) * (0.001/vol)^x
      // is itself exponential and ends at 0.001 * e^(-1/0.32), so one exponential ramp reproduces it exactly.
      const noise = getNoiseBuffer(ctx);
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const flt = ctx.createBiquadFilter();
      flt.type = type;
      flt.frequency.setValueAtTime(cutoff, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001 * Math.exp(-1 / 0.32), t + dur);
      src.connect(flt).connect(g).connect(this.master!);
      const offset = Math.random() * Math.max(0, noise.duration - dur);
      src.start(t, offset, dur);
      src.onended = () => {
        src.disconnect();
        flt.disconnect();
        g.disconnect();
      };
    };

    if (kind === 'pistol') {
      burstNoise(0.11, 1300, 0.42, 'bandpass');
      this.playImpact(0.75);
    } else if (kind === 'smg') {
      burstNoise(0.065, 1900, 0.32, 'bandpass');
    } else if (kind === 'shotgun') {
      burstNoise(0.24, 720, 0.62, 'lowpass');
      this.playImpact(1.1);
    } else if (kind === 'rocket') {
      burstNoise(0.32, 480, 0.55, 'lowpass');
      this.playImpact(0.9);
    } else if (kind === 'explosion') {
      burstNoise(0.65, 280, 0.85, 'lowpass');
      this.playImpact(1.4);
    } else if (kind === 'horn' || kind === 'carHorn') {
      const base = kind === 'carHorn' ? [349, 440] : [480, 605, 720];
      const dur = kind === 'carHorn' ? 0.24 : 0.42;
      for (const f of base) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, t);
        g.gain.setValueAtTime(0.13, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        osc.connect(g).connect(this.master);
        osc.start(t);
        osc.stop(t + dur + 0.02);
      }
    } else if (kind === 'taser') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(78, t);
      osc.frequency.linearRampToValueAtTime(135, t + 0.28);
      g.gain.setValueAtTime(0.22, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      osc.connect(g).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.32);
    } else if (kind === 'punch') {
      this.playImpact(0.65);
    } else if (kind === 'throw') {
      burstNoise(0.12, 900, 0.22, 'highpass');
    }
  }

  dispose(): void {
    this.unwatch?.();
    this.unwatch = null;
    // (On a context that goes on they would play to nobody for as long as it does.)
    for (const source of [this.wind, this.engineOsc]) {
      source?.stop();
      source?.disconnect();
    }
    this.master?.disconnect();
    if (this.ctx && !this.shared) void this.ctx.close();
    this.ctx = null;
    this.master = null;
    this.wind = null;
    this.windGain = null;
    this.engineOsc = null;
    this.engineGain = null;
    // 6.19: a fresh start, not "on" (the next toggle used to take the "turn off" branch and do nothing audible).
    this.enabled = false;
  }
}
