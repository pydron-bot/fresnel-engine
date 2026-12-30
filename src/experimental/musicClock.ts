/** All consumers sample the same playhead. Its owner supplies song seconds, so replay,
 * pause, slow motion and silent play have no dependency on an AudioContext. */
export class MusicClock {
  readonly secondsPerBeat: number;
  readonly secondsPerStep: number;
  time = 0;
  beat = 0;
  index = 0;
  phase = 0;
  step = 0;
  fraction = 0;
  pulse = 1;
  nearest = 0;
  constructor(readonly bpm: number, readonly divisions = 4) {
    if (!(bpm >= 1 && bpm <= 600) || !Number.isInteger(divisions) || divisions < 1 || divisions > 64)
      throw Error('Expected 1–600 BPM and 1–64 steps per beat');
    this.secondsPerBeat = 60 / bpm;
    this.secondsPerStep = this.secondsPerBeat / divisions;
  }

  /** Reuse one object even on the fixed simulation tick. */
  seek(seconds: number): this {
    if (!Number.isFinite(seconds)) throw Error('Invalid song time');
    this.time = Math.max(0, seconds);
    const steps = this.time / this.secondsPerStep;
    // Keep exact bars on their downbeat after minutes of floating-point accumulation.
    this.step = Math.floor(steps + 1e-8);
    this.fraction = Math.max(0, steps - this.step);
    this.index = Math.floor(this.step / this.divisions);
    this.phase = (this.step % this.divisions + this.fraction) / this.divisions;
    this.beat = this.index + this.phase;
    this.nearest = Math.min(this.phase, 1 - this.phase) * this.secondsPerBeat;
    this.pulse = Math.exp(-this.phase * 5.2);
    return this;
  }

  /** A repeating lane of per-step weights. No events are replayed on a seek. */
  envelope(lane: readonly number[], falloff = 5.2): number {
    if (!lane.length) return 0;
    for (let age = 0; age < lane.length; age++) {
      const value = lane[(this.step - age + lane.length) % lane.length];
      if (value) return value * Math.exp(-(age + this.fraction) * falloff / this.divisions);
    }
    return 0;
  }

  /** Align a future event to a beat only inside its tolerance. Never shorten a warning below minimum. */
  align(duration: number, tolerance: number, minimum = 0): number {
    const target = Math.round((this.time + duration) / this.secondsPerBeat) * this.secondsPerBeat - this.time;
    return Math.max(minimum, Math.abs(target - duration) <= tolerance ? target : duration);
  }

  /** Immediate attack. Only a pitched tail may wait for a nearby subdivision. Returns real seconds. */
  accentDelay(rate = 1, limit = 0.035): number {
    const delay = (1 - this.fraction) * this.secondsPerStep / rate;
    return rate > 0 && delay <= limit ? delay : 0;
  }

  /** Project the next subdivision onto the audio clock, including during slow motion.
   * Called once a frame. The caller owns the note handles and cancels them on pause/seek. */
  next(audioNow: number, rate: number, horizon = 0.065): number | undefined {
    if (!(rate > 0)) return;
    const wait = (1 - this.fraction) * this.secondsPerStep / rate;
    if (wait <= horizon) return audioNow + wait;
  }
}

/** Quantize a MIDI pitch to the closest member of a scale, including across octaves.
 * Ties go down. Works with negative tonics, and MIDI numbers outside a single octave. */
export function inKey(midi: number, tonic: number, scale: readonly number[]): number {
  if (!scale.length || !Number.isFinite(midi + tonic)) throw Error('Expected pitch and scale');
  let best = Infinity;
  for (const interval of scale) {
    if (!Number.isInteger(interval)) throw Error('Expected semitones');
    const pitch = tonic + interval;
    const candidate = pitch + 12 * Math.ceil((midi - pitch) / 12 - 0.5);
    const d = Math.abs(candidate - midi) - Math.abs(best - midi);
    if (d < 0 || (!d && candidate < best)) best = candidate;
  }
  return best;
}
