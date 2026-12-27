/** How loud somebody speaks right now, 0 to 1 (`src/audio/speechMeter.ts`): for `FaceMotion.loudness`. */
export class SpeechMeter {
  private readonly tap: AnalyserNode;
  private readonly wave: Float32Array<ArrayBuffer>;

  /** `voice`: the speaker's own sound, before distance and room make it quieter. It goes on to wherever it went. */
  constructor(private readonly voice: AudioNode, /** RMS that opens the mouth all the way. */ private readonly loud = 0.16) {
    this.tap = voice.context.createAnalyser();
    this.tap.fftSize = 512;
    this.wave = new Float32Array(this.tap.fftSize);
    voice.connect(this.tap);
  }

  /** 0 while the sound stands still (no touch yet, a call, a hidden tab). */
  read(): number {
    if (this.voice.context.state !== 'running') return 0;
    this.tap.getFloatTimeDomainData(this.wave);
    let sum = 0;
    for (const v of this.wave) sum += v * v;
    return Math.min(1, Math.max(0, Math.sqrt(sum / this.wave.length) / this.loud - 0.04));
  }

  dispose(): void {
    try {
      this.voice.disconnect(this.tap);
    } catch {
      // Whoever owns the voice has disconnected it already.
    }
  }
}

/** Loudness of speech nobody hears (people too far off, a silent page): syllables, words and pauses for breath. */
export function speechLike(time: number, seed = 0): number {
  const t = time * 0.97 + seed * 13.7, say = Math.sin(t * 1.15) + 0.6 * Math.sin(t * 0.53 + 2) + 0.55;
  if (say <= 0) return 0;
  const beat = 0.5 + 0.5 * Math.sin(t * 27 + 2.4 * Math.sin(t * 3.7)), stress = 0.62 + 0.38 * Math.sin(t * 6.1 + Math.sin(t * 2.3) * 2);
  return Math.min(1, say * 2) * beat * stress;
}
