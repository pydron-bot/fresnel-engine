/**
 * Zero-asset procedural Web Audio cues for Mơ (Job 206).
 * Distinct warning tones so telegraphs are announced by pose, gold edge AND sound (never color alone).
 */
export class MoAudio {
  private ctx: AudioContext | null = null;
  muted = false;

  unlock() {
    if (this.muted) return;
    if (!this.ctx && typeof AudioContext !== 'undefined') {
      try {
        this.ctx = new AudioContext();
      } catch {
        return;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private tone(freq: number, endFreq: number, dur: number, gain: number, type: OscillatorType = 'triangle') {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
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
    g.connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private clack(dur: number, gain: number, pitch: number) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const t0 = this.ctx.currentTime;
    const len = Math.max(128, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.24));
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(pitch, t0);
    filt.Q.value = 3.2;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(filt);
    filt.connect(g);
    g.connect(this.ctx.destination);
    src.start(t0);
  }

  telegraph(heavy: boolean) {
    if (heavy) {
      // Deep resonant warning bell for heavy attacks (>= 0.80 s)
      this.tone(240, 185, 0.28, 0.09, 'sine');
      this.tone(480, 465, 0.14, 0.035, 'triangle');
    } else {
      // Crisp high tick for light attacks (>= 0.45 s)
      this.tone(660, 520, 0.09, 0.045, 'triangle');
    }
  }

  hit(heavy: boolean) {
    if (heavy) {
      this.tone(135, 52, 0.18, 0.16, 'sine');
      this.clack(0.08, 0.11, 900);
    } else {
      this.clack(0.045, 0.085, 1350);
    }
  }

  kill() {
    this.tone(180, 58, 0.22, 0.16, 'triangle');
    this.tone(440, 660, 0.11, 0.05, 'sine');
  }

  dash() {
    this.clack(0.09, 0.05, 620);
  }

  throwHat(empowered: boolean) {
    this.tone(empowered ? 540 : 380, empowered ? 860 : 610, 0.14, 0.06, 'sine');
  }

  catchHat() {
    this.tone(659, 659, 0.11, 0.07, 'sine');
    this.tone(987, 987, 0.16, 0.06, 'sine');
  }

  playerHit() {
    this.tone(110, 48, 0.22, 0.18, 'sawtooth');
  }

  gift() {
    this.tone(523, 523, 0.12, 0.07, 'sine');
    this.tone(659, 784, 0.22, 0.07, 'sine');
  }

  /** Clean wooden golf-driver "tock" for Paps · Fore! */
  foreTock() {
    this.clack(0.055, 0.14, 1650);
    this.tone(1120, 420, 0.075, 0.11, 'triangle');
  }

  wake(won: boolean) {
    if (won) {
      this.tone(392, 523, 0.35, 0.07, 'sine');
      this.tone(659, 784, 0.48, 0.05, 'triangle');
    } else {
      this.tone(330, 261, 0.42, 0.06, 'sine');
    }
  }
}
