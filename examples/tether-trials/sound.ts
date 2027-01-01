import { SoundSpace } from '../../src/audio/soundSpace';
import { Ears, ListeningMix, OutletStage, type HeardSound } from '../../src/audio/listening';
import { approach, cues } from './replay';

// Deterministic non-speech cues. Both mixes play the exact same four buffers.
function sample(c: BaseAudioContext, i: number) {
  const rate = c.sampleRate;
  const b = c.createBuffer(1, Math.ceil((cues[i].end - cues[i].start) * rate), rate),
    data = b.getChannelData(0);
  let state = 617;
  for (let j = 0; j < data.length; j++) {
    const t = j / rate,
      tau = Math.PI * 2 * t;
    const noise = (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 2147483648 - 1;
    const env = Math.min(1, j / 96, (data.length - j - 1) / 256);
    const ping = t % 0.39,
      beat = t % 0.32;
    const v =
      i === 0
        ? 0.46 * Math.sin(tau * 86) + 0.26 * Math.sin(tau * 172) + 0.08 * noise
        : i === 1
          ? Math.sin(ping * 2 * Math.PI * 587) * Math.exp(-11 * ping)
          : i === 2
            ? Math.sin(beat * 2 * Math.PI * (Math.floor(t / 0.32) % 2 ? 1240 : 930)) *
              Math.min(1, beat * 85) *
              Math.exp(-6 * beat)
            : (noise * 0.56 + Math.sin(tau * (158 - 90 * t)) * 0.44) * Math.exp(-9 * t);
    data[j] = v * env * 0.64;
  }
  return b;
}
export class TrialSound {
  readonly space: SoundSpace;
  readonly mix: ListeningMix;
  readonly ears: Ears;
  readonly stage: OutletStage;
  readonly downmix: GainNode;
  readonly clips: AudioBuffer[];
  readonly live: (HeardSound | undefined)[] = [];
  private last = -1;
  constructor(c: BaseAudioContext, phone: boolean) {
    const dest = (this.downmix = c.createGain());
    dest.channelCountMode = 'explicit';
    dest.gain.value = 0.36;
    dest.connect(c.destination);
    const outlet = phone ? 'phone' : 'speakers';
    this.stage = new OutletStage(c, dest, outlet);
    this.ears = new Ears(c, this.stage.input);
    this.space = new SoundSpace(c, this.ears.input, { voices: 6, loops: 2, echo: 'none' });
    this.mix = new ListeningMix(this.space, { voices: 4, outlet });
    this.mix.onLoud = (level, at) => this.ears.hit(level, at);
    this.clips = cues.map((_, i) => sample(c, i));
  }
  reset() {
    for (const h of this.live) h?.stop();
    this.live.length = 0;
    this.last = -1;
  }
  step(time: number, dt: number, listen: boolean, mono: boolean, ring: boolean) {
    if (time < this.last) this.reset();
    const pos = approach(time);
    this.downmix.channelCount = mono ? 1 : 2;
    this.ears.ringing = ring ? 1 : 0;
    this.mix.listens = listen;
    Object.assign(this.space.ear, pos, { y: 1.6, dirX: -1, dirZ: 0 });
    cues.forEach((c, i) => {
      if (this.last < c.start && c.start <= time && time < c.end) {
        this.live[i] = this.mix.add({ ...c, buffer: this.clips[i], about: c.name, y: 1.6 }, true);
      } else if (time >= c.end && this.live[i]) {
        this.live[i]?.stop();
        this.live[i] = undefined;
      }
    });
    this.last = time;
    this.mix.step(dt);
    this.ears.step(dt);
    this.space.frame(dt);
  }
  dispose() {
    this.reset();
    this.mix.dispose();
    this.space.dispose();
    this.ears.dispose();
    this.stage.dispose();
    this.downmix.disconnect();
  }
}
