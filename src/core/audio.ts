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
  private engineGain: GainNode | null = null;
  private enabled = false;

  get isEnabled(): boolean {
    return this.enabled;
  }

  toggle(): boolean {
    if (this.enabled) {
      this.enabled = false;
      if (this.master && this.ctx) this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
      return false;
    }
    this.ensureInit();
    this.enabled = true;
    if (this.ctx?.state === 'suspended') void this.ctx.resume();
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(0.32, this.ctx.currentTime, 0.12);
    return true;
  }

  private ensureInit(): void {
    if (this.ctx || typeof window === 'undefined') return;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    // Filtered pink-ish wind bed
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029;
      b1 = 0.985 * b1 + w * 0.032;
      b2 = 0.950 * b2 + w * 0.048;
      data[i] = (b0 + b1 + b2 + w * 0.015) * 0.45;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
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

  dispose(): void {
    if (this.ctx) void this.ctx.close();
    this.ctx = null;
    this.master = null;
  }
}
