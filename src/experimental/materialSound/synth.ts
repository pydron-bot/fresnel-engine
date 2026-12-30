/**
 * Real-time Web Audio modal synthesizer (`src/experimental/materialSound/synth.ts`).
 *
 * Guarantees:
 *   - ZERO loaded audio files, ZERO voices (100% synthesized oscillators + filtered noise).
 *   - Hard `MAX_MATERIAL_VOICES = 24` voice cap with energy-based stealing (safe on phones).
 *   - Instant `before` (generic thud) vs `after` (material/size/shape modal) switch.
 *   - `headphones` vs `speaker` (280 Hz phone transducer HPF + 2.4 kHz presence) output switch.
 */
import { computeModalSpec, computeShardSpecs, MAX_MATERIAL_VOICES } from './database';
import type { ExcitationKind, MaterialSize, ObjectShape, OutputProfile, SoundEventTelemetry } from './types';

interface ActiveVoice {
  stopAt: number;
  energy: number;
  cleanup: () => void;
}

export class MaterialSoundEngine {
  readonly ctx: AudioContext | null;
  private readonly masterGain: GainNode | null = null;
  private readonly hpFilter: BiquadFilterNode | null = null;
  private readonly presenceFilter: BiquadFilterNode | null = null;
  private readonly limiter: DynamicsCompressorNode | null = null;
  private readonly analyser: AnalyserNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private readonly voices: ActiveVoice[] = [];
  private materialAware = true;
  private outputProfile: OutputProfile = 'headphones';
  private freqBins = new Uint8Array(128);
  private waveBins = new Uint8Array(256);

  private readonly ownContext: boolean;
  constructor(ctx?: AudioContext | null, output?: AudioNode) {
    this.ownContext = !ctx;
    if (output && output.context !== ctx) throw new Error('Choose an output from the same audio context.');
    if (typeof window === 'undefined' && !ctx) {
      this.ctx = null;
      return;
    }
    const AC =
      typeof window !== 'undefined'
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : null;
    this.ctx = ctx ?? (AC ? new AC() : null);
    if (!this.ctx) return;

    this.hpFilter = this.ctx.createBiquadFilter();
    this.hpFilter.type = 'highpass';
    this.hpFilter.frequency.value = 24;
    this.hpFilter.Q.value = 0.707;

    this.presenceFilter = this.ctx.createBiquadFilter();
    this.presenceFilter.type = 'peaking';
    this.presenceFilter.frequency.value = 2400;
    this.presenceFilter.Q.value = 1.2;
    this.presenceFilter.gain.value = 0;

    this.limiter = this.ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -8;
    this.limiter.ratio.value = 8;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.08;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.75;

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.65;
    this.freqBins = new Uint8Array(this.analyser.frequencyBinCount);
    this.waveBins = new Uint8Array(this.analyser.fftSize);

    this.hpFilter.connect(this.presenceFilter);
    this.presenceFilter.connect(this.limiter);
    this.limiter.connect(this.masterGain);
    this.masterGain.connect(this.analyser);
    this.analyser.connect(output ?? this.ctx.destination);

    // Reusable 1.2 s white noise buffer (zero runtime allocations!)
    const len = Math.floor(this.ctx.sampleRate * 1.2);
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    let s = 20261228;
    for (let i = 0; i < len; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      data[i] = (s / 0xffffffff) * 2 - 1;
    }
    this.applyOutputProfile();
  }

  get activeVoiceCount(): number {
    this.pruneVoices();
    return this.voices.length;
  }

  setMaterialAware(enabled: boolean): void {
    this.materialAware = enabled;
  }

  setOutputProfile(profile: OutputProfile): void {
    this.outputProfile = profile;
    this.applyOutputProfile();
  }

  private applyOutputProfile(): void {
    if (!this.ctx || !this.hpFilter || !this.presenceFilter) return;
    const now = this.ctx.currentTime;
    if (this.outputProfile === 'speaker') {
      // Realistic small phone transducer curve: rolls off sub-bass, slight 2.4 kHz presence bump!
      this.hpFilter.frequency.setTargetAtTime(280, now, 0.02);
      this.presenceFilter.gain.setTargetAtTime(3.2, now, 0.02);
    } else {
      this.hpFilter.frequency.setTargetAtTime(24, now, 0.02);
      this.presenceFilter.gain.setTargetAtTime(0.0, now, 0.02);
    }
  }

  private pruneVoices(): void {
    if (!this.ctx) {
      this.voices.length = 0;
      return;
    }
    const now = this.ctx.currentTime;
    for (let i = this.voices.length - 1; i >= 0; i--) {
      if (this.voices[i].stopAt <= now) this.voices.splice(i, 1);
    }
  }

  private reserveVoiceSlot(energy: number): void {
    this.pruneVoices();
    while (this.voices.length >= MAX_MATERIAL_VOICES) {
      // Steal lowest-energy active voice so hard strikes & breaking glass always stay audible!
      let minIdx = 0;
      for (let i = 1; i < this.voices.length; i++) {
        if (this.voices[i].energy < this.voices[minIdx].energy) minIdx = i;
      }
      const victim = this.voices.splice(minIdx, 1)[0];
      victim.cleanup();
    }
    void energy;
  }

  async ensureRunning(): Promise<void> {
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        /* headless autoplay gate safe */
      }
    }
  }

  /** Trigger any interaction (`hit`, `scrape`, `roll`, `crumple`, `break`) returning live telemetry. */
  trigger(opts: {
    recipeId: string;
    size: MaterialSize;
    shape?: ObjectShape;
    kind: ExcitationKind;
    velocity?: number;
    hitPos?: number;
    pan?: number;
    lengthScale?: number;
  }): SoundEventTelemetry {
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const vel = Math.max(0.12, Math.min(1.0, opts.velocity ?? 0.85));
    const pan = Math.max(-0.9, Math.min(0.9, opts.pan ?? 0));
    const spec = computeModalSpec(
      opts.recipeId,
      opts.size,
      opts.shape,
      opts.hitPos ?? 0.35,
      opts.lengthScale ?? 1.0,
    );

    if (this.ctx && this.hpFilter) {
      if (opts.kind === 'break' && this.materialAware) {
        const shards = computeShardSpecs(opts.recipeId, opts.size, opts.shape, 5, Math.round(t0 * 100));
        shards.forEach((sh, i) => {
          this.playModalHit(
            sh,
            vel * (0.55 + (i % 3) * 0.14),
            pan + (i - 2) * 0.16,
            0.025 * i + Math.random() * 0.015,
          );
        });
      } else if (opts.kind === 'scrape' || opts.kind === 'roll' || opts.kind === 'crumple') {
        this.playContinuousNoise(spec, opts.kind, vel, pan);
      } else {
        this.playModalHit(spec, vel, pan, 0);
      }
    }

    const cpuMs = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
    return {
      recipeId: spec.recipeId,
      size: spec.size,
      shape: spec.shape,
      kind: opts.kind,
      fundamentalHz: Math.round(this.materialAware ? spec.fundamentalHz : 165),
      peakHz: Math.round(this.materialAware ? spec.freqsHz[0] : 165),
      activeVoices: this.activeVoiceCount,
      cpuMs: Number(cpuMs.toFixed(3)),
    };
  }

  private playModalHit(
    spec: ReturnType<typeof computeModalSpec>,
    vel: number,
    pan: number,
    delaySec: number,
  ): void {
    if (!this.ctx || !this.hpFilter) return;
    this.reserveVoiceSlot(vel);
    const start = this.ctx.currentTime + delaySec;
    const stopNodes: AudioScheduledSourceNode[] = [];
    const gainNodes: GainNode[] = [];

    const outNode = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    if (outNode) {
      outNode.pan.value = pan;
      outNode.connect(this.hpFilter);
    }
    const dest: AudioNode = outNode ?? this.hpFilter;

    let maxStop = start + 0.15;
    if (!this.materialAware) {
      // Generic un-typed "Before" thud
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(165, start);
      osc.frequency.exponentialRampToValueAtTime(105, start + 0.14);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(vel * 0.42, start + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
      osc.connect(g);
      g.connect(dest);
      osc.start(start);
      osc.stop(start + 0.18);
      stopNodes.push(osc);
      gainNodes.push(g);
      maxStop = start + 0.18;
    } else {
      for (let i = 0; i < spec.freqsHz.length; i++) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(spec.freqsHz[i], start);
        const peak = vel * spec.amps[i] * 0.36;
        const endT = start + Math.min(2.6, spec.decaysSec[i] * 4.5);
        g.gain.setValueAtTime(0.0001, start);
        g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), start + 0.0025);
        g.gain.exponentialRampToValueAtTime(0.0001, endT);
        osc.connect(g);
        g.connect(dest);
        osc.start(start);
        osc.stop(endT + 0.02);
        stopNodes.push(osc);
        gainNodes.push(g);
        if (endT > maxStop) maxStop = endT;
      }
      // Short filtered attack transient click
      if (this.noiseBuf) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const flt = this.ctx.createBiquadFilter();
        flt.type = 'bandpass';
        flt.frequency.setValueAtTime(spec.clickCutoffHz, start);
        flt.Q.value = 1.6;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(vel * spec.clickGain * 0.38, start);
        g.gain.exponentialRampToValueAtTime(0.0001, start + 0.018);
        src.connect(flt);
        flt.connect(g);
        g.connect(dest);
        src.start(start, Math.random() * 0.5, 0.025);
        stopNodes.push(src);
        gainNodes.push(g);
      }
    }
    this.voices.push({
      stopAt: maxStop,
      energy: vel,
      cleanup: () => {
        for (const n of stopNodes) {
          try {
            n.stop();
            n.disconnect();
          } catch {
            /* noop */
          }
        }
        for (const g of gainNodes) {
          try {
            g.disconnect();
          } catch {
            /* noop */
          }
        }
        if (outNode) {
          try {
            outNode.disconnect();
          } catch {
            /* noop */
          }
        }
      },
    });
  }

  private playContinuousNoise(
    spec: ReturnType<typeof computeModalSpec>,
    kind: 'scrape' | 'roll' | 'crumple',
    vel: number,
    pan: number,
  ): void {
    if (!this.ctx || !this.hpFilter || !this.noiseBuf) return;
    this.reserveVoiceSlot(vel * 0.7);
    const start = this.ctx.currentTime;
    const dur = kind === 'crumple' ? 0.42 : kind === 'roll' ? 0.58 : 0.46;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(
      this.materialAware ? spec.fundamentalHz * (kind === 'roll' ? 0.85 : 2.2) : 650,
      start,
    );
    flt.Q.value = this.materialAware
      ? kind === 'scrape'
        ? 4.5 - spec.grit * 2.5
        : kind === 'crumple'
          ? 1.8
          : 2.8
      : 1.0;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    if (kind === 'crumple') {
      for (let k = 0; k < 5; k++) {
        const tk = start + k * 0.075;
        g.gain.linearRampToValueAtTime(vel * 0.28 * (0.65 + (k % 2) * 0.35), tk + 0.01);
        g.gain.exponentialRampToValueAtTime(0.02, tk + 0.06);
      }
    } else {
      g.gain.linearRampToValueAtTime(vel * (0.18 + spec.grit * 0.14), start + 0.04);
      if (kind === 'roll') {
        g.gain.linearRampToValueAtTime(vel * 0.1, start + dur * 0.5);
        g.gain.linearRampToValueAtTime(vel * 0.2, start + dur * 0.75);
      }
    }
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    const panNode = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    if (panNode) {
      panNode.pan.value = pan;
      src.connect(flt);
      flt.connect(g);
      g.connect(panNode);
      panNode.connect(this.hpFilter);
    } else {
      src.connect(flt);
      flt.connect(g);
      g.connect(this.hpFilter);
    }
    src.start(start, Math.random() * 0.3, dur + 0.02);

    this.voices.push({
      stopAt: start + dur + 0.02,
      energy: vel * 0.7,
      cleanup: () => {
        try {
          src.stop();
          src.disconnect();
          g.disconnect();
          if (panNode) panNode.disconnect();
        } catch {
          /* noop */
        }
      },
    });
  }

  sampleSpectrum(): { bins: Uint8Array; wave: Uint8Array } {
    if (this.analyser) {
      this.analyser.getByteFrequencyData(this.freqBins);
      this.analyser.getByteTimeDomainData(this.waveBins);
    }
    return { bins: this.freqBins, wave: this.waveBins };
  }

  dispose(): void {
    for (const v of this.voices) v.cleanup();
    this.voices.length = 0;
    for (const node of [this.hpFilter, this.presenceFilter, this.limiter, this.masterGain, this.analyser])
      node?.disconnect();
    if (this.ownContext && this.ctx && this.ctx.state !== 'closed') void this.ctx.close();
  }
}
