/**
 * Fresnel Engine audio stack for Mơ (Job 208):
 *  - `Mixer` (`src/audio/mixer.ts`): named `sfx`, `music`, and `ui` channels + `-4 dB` limiter.
 *  - `ProceduralMusicEngine` (`src/audio/musicEngine.ts`): quiet, warm pentatonic night bed
 *    (soft pad + plucked harp/kalimba notes; đàn tranh and trống added later as instruments).
 *  - `suspendWhenHidden` (`src/audio/lifecycle.ts`) & `getNoiseBuffer` (`src/audio/noise.ts`).
 * Distinct warning tones announce telegraphs by pose, gold edge AND sound (never color alone).
 */
import { suspendWhenHidden } from '../../src/audio/lifecycle';
import { Mixer } from '../../src/audio/mixer';
import { ProceduralMusicEngine } from '../../src/audio/musicEngine';
import type { MusicDef } from '../../src/audio/musicTypes';
import { getNoiseBuffer } from '../../src/audio/noise';

const MO_NIGHT_MOOD: MusicDef = {
  id: 'mo-pond-night',
  name: 'Moonlit Pond',
  use: 'night',
  order: 'cycle',
  chords: [
    { notes: 'D3 A3 E4', bass: 'D2', bells: 'D5 E5 G5 A5 C6' },
    { notes: 'C3 G3 D4', bass: 'C2', bells: 'C5 D5 E5 G5 A5' },
    { notes: 'A2 E3 B3', bass: 'A1', bells: 'A4 C5 D5 E5 G5' },
    { notes: 'G2 D3 A3', bass: 'G1', bells: 'G4 A4 C5 D5 E5' },
  ],
  chordMin: 7.5,
  chordMax: 10.5,
  swell: 3.2,
  release: 3.6,
  pad: 0.42,
  padTone: 'soft',
  brightness: 0.36,
  bass: 0.25,
  bells: 0.42,
  bellTone: 'harp',
  bellGapMin: 1.4,
  bellGapMax: 3.4,
  pulse: 0,
  drums: 0,
  arp: 0,
  lead: 0,
  air: 0.14,
  echo: 0.28,
  space: 0.55,
  level: 0.62,
};

export class MoAudio {
  private ctx: AudioContext | null = null;
  private mixer: Mixer | null = null;
  private music: ProceduralMusicEngine | null = null;
  private unbindVis: (() => void) | null = null;
  private _muted = false;
  private readonly lite: boolean;

  constructor(lite = false) {
    this.lite = lite;
  }

  get muted(): boolean {
    return this._muted;
  }

  set muted(v: boolean) {
    this._muted = v;
    if (this.mixer) {
      this.mixer.mute('sfx', v, 0.04);
      this.mixer.mute('music', v, 0.08);
      this.mixer.mute('ui', v, 0.04);
    }
    if (this.ctx) {
      if (v && this.ctx.state === 'running') void this.ctx.suspend().catch(() => {});
      else if (!v && this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    }
  }

  unlock(): void {
    if (this._muted) return;
    if (!this.ctx && typeof AudioContext !== 'undefined') {
      try {
        this.ctx = new AudioContext();
        this.mixer = new Mixer(this.ctx, this.ctx.destination, {
          channels: { sfx: 0.92, music: 0.20, ui: 0.80 },
          limit: -4,
        });
        this.unbindVis = suspendWhenHidden(this.ctx, () => !this._muted);
        this.music = new ProceduralMusicEngine(
          this.ctx,
          this.mixer.channel('music'),
          () => MO_NIGHT_MOOD,
          1.0,
          3.5,
          true,
          { lite: this.lite, maxVoices: this.lite ? 8 : 14 },
        );
      } catch {
        return;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  private tone(channel: 'sfx' | 'ui', freq: number, endFreq: number, dur: number, gain: number, type: OscillatorType = 'triangle') {
    if (this._muted || !this.ctx || !this.mixer || this.ctx.state !== 'running') return;
    const t0 = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(this.mixer.channel(channel));
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private clack(dur: number, gain: number, pitch: number) {
    if (this._muted || !this.ctx || !this.mixer || this.ctx.state !== 'running') return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = getNoiseBuffer(this.ctx);
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(pitch, t0);
    filt.Q.value = 3.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.mixer.channel('sfx'));
    src.start(t0, Math.random() * 0.4, dur + 0.02);
  }

  telegraph(heavy: boolean) {
    if (heavy) {
      this.tone('sfx', 240, 185, 0.28, 0.11, 'sine');
      this.tone('sfx', 480, 465, 0.14, 0.04, 'triangle');
    } else {
      this.tone('sfx', 660, 520, 0.09, 0.055, 'triangle');
    }
  }

  hit(heavy: boolean) {
    if (heavy) {
      this.tone('sfx', 135, 52, 0.18, 0.18, 'sine');
      this.clack(0.08, 0.14, 900);
      this.mixer?.duck('music', 0.28, 0.16, 0.35);
    } else {
      this.clack(0.045, 0.10, 1350);
    }
  }

  kill() {
    this.tone('sfx', 180, 58, 0.22, 0.18, 'triangle');
    this.tone('sfx', 440, 660, 0.11, 0.06, 'sine');
    this.mixer?.duck('music', 0.34, 0.2, 0.45);
  }

  dash() {
    this.clack(0.09, 0.065, 620);
  }

  throwHat(empowered: boolean) {
    this.tone('sfx', empowered ? 540 : 380, empowered ? 860 : 610, 0.14, 0.075, 'sine');
  }

  catchHat() {
    this.tone('ui', 659, 659, 0.11, 0.08, 'sine');
    this.tone('ui', 987, 987, 0.16, 0.07, 'sine');
  }

  playerHit() {
    this.tone('sfx', 110, 48, 0.22, 0.20, 'sawtooth');
    this.mixer?.duck('music', 0.42, 0.24, 0.55);
  }

  gift() {
    this.tone('ui', 523, 523, 0.12, 0.085, 'sine');
    this.tone('ui', 659, 784, 0.22, 0.085, 'sine');
  }

  /** Clean wooden golf-driver "tock" for Paps · Fore! */
  foreTock() {
    this.clack(0.055, 0.17, 1650);
    this.tone('sfx', 1120, 420, 0.075, 0.13, 'triangle');
  }

  wake(won: boolean) {
    if (won) {
      this.tone('ui', 392, 523, 0.35, 0.085, 'sine');
      this.tone('ui', 659, 784, 0.48, 0.065, 'triangle');
    } else {
      this.tone('ui', 330, 261, 0.42, 0.075, 'sine');
    }
  }

  dispose(): void {
    this.music?.dispose();
    this.music = null;
    this.unbindVis?.();
    this.unbindVis = null;
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.mixer = null;
  }
}
