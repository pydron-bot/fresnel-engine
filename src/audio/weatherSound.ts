/**
 * Weather sound (6.19): rain, wind and thunder, synthesized (no audio files), for any game or demo.
 *
 * - **Rain**: two noise loops at unrelated rates (no audible 1 s loop), a hiss band for the drops and a low band
 *   that only comes up in a downpour.
 * - **Wind**: low-passed noise whose level and brightness gust on a slow random walk.
 * - **Thunder**: `thunder(distance)` plays it when the sound gets there (distance / 343 m/s). Near strikes crack (a
 *   bright tearing burst and a thump) before the roll; far ones are a low rumble only (the air takes the highs),
 *   longer the farther they are, swelling and fading a few times as the sound from different parts of the channel
 *   arrives. At most four rolls at once.
 *
 * Mix it into any node (`AudioBus.output`, a mixer bus). Every voice stops and disconnects itself. In a `SoundSpace`
 * the wind can have a side of its own (`windTo`) and thunder the place of its strike (`thunder`'s `from`).
 */
import { getNoiseBuffer } from './noise';
import type { PlacedSound } from './soundSpace';

const SPEED_OF_SOUND = 343;
const MAX_THUNDER = 4;

export class WeatherSound {
  /** Rain intensity 0..1 and wind strength 0..2 (GameSky's `rain` and `wind`); set them every frame or so. */
  rain = 0;
  wind = 0;
  private readonly out: GainNode;
  /** The master levels: `out`, one before each of `windTo`, and one for each thunder with a place while it lasts. */
  private readonly masters: GainNode[] = [];
  private readonly rainHiss: GainNode;
  private readonly rainLow: GainNode;
  private readonly winds: { gain: GainNode; filter: BiquadFilterNode }[];
  private readonly loops: AudioBufferSourceNode[] = [];
  private gust = 0.5;
  private gustV = 0;
  private thunders = 0;
  private disposed = false;

  /** `windTo`: where the wind goes instead of `dest`, a loop of its own for each and as loud there: the inputs of a `SoundSpace.wide`. */
  constructor(private readonly ctx: BaseAudioContext, dest: AudioNode, private volume = 1, windTo?: readonly AudioNode[]) {
    const c = ctx;
    this.out = this.master(dest);
    const loop = (rate: number): AudioBufferSourceNode => {
      const s = c.createBufferSource();
      s.buffer = getNoiseBuffer(c);
      s.loop = true;
      s.playbackRate.value = rate;
      s.start();
      this.loops.push(s);
      return s;
    };
    // Rain: drops (a broad hiss band) and, in a downpour, the low roar of water everywhere.
    const r1 = loop(1), r2 = loop(0.73);
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7500;
    this.rainHiss = c.createGain(); this.rainHiss.gain.value = 0;
    r1.connect(hp); r2.connect(hp);
    hp.connect(lp).connect(this.rainHiss).connect(this.out);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 380; bp.Q.value = 0.6;
    this.rainLow = c.createGain(); this.rainLow.gain.value = 0;
    r2.connect(bp).connect(this.rainLow).connect(this.out);
    // Wind.
    this.winds = (windTo?.map((to) => this.master(to)) ?? [this.out]).map((to, i) => {
      const filter = c.createBiquadFilter(), gain = c.createGain();
      filter.type = 'lowpass';
      filter.frequency.value = 400;
      filter.Q.value = 1.2;
      gain.gain.value = 0;
      loop(0.41 - i * 0.04).connect(filter).connect(gain).connect(to);
      return { gain, filter };
    });
  }

  private master(to: AudioNode): GainNode {
    const gain = this.ctx.createGain();
    gain.gain.value = this.volume;
    gain.connect(to);
    this.masters.push(gain);
    return gain;
  }

  /** Master level of the weather sounds, those with a place of their own included. */
  setVolume(v: number): void {
    this.volume = Math.max(0, Number.isFinite(v) ? v : 1);
    for (const m of this.masters) m.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.1);
  }

  /** Follow `rain` and `wind` (call every frame; `dt` seconds). */
  update(dt: number): void {
    if (this.disposed) return;
    const t = this.ctx.currentTime;
    const r = Math.max(0, Math.min(1, this.rain));
    this.rainHiss.gain.setTargetAtTime(0.32 * r * r + 0.06 * r, t, 0.4);
    this.rainLow.gain.setTargetAtTime(0.5 * r * r * r, t, 0.6);
    // Gusts: a damped random walk around the mean.
    const k = Math.min(0.1, Math.max(0, dt));
    this.gustV += ((Math.random() - 0.5) * 3 - (this.gust - 0.5) * 0.8) * k;
    this.gustV *= 1 - k * 0.6;
    this.gust = Math.max(0, Math.min(1, this.gust + this.gustV * k));
    const wv = Math.max(0, Math.min(2, this.wind));
    for (const { gain, filter } of this.winds) {
      gain.gain.setTargetAtTime(wv * (0.03 + 0.09 * this.gust), t, 0.3);
      filter.frequency.setTargetAtTime(250 + 700 * this.gust * Math.min(1, wv), t, 0.3);
    }
  }

  /**
   * Thunder from a strike `distance` m away, arriving after `distance / 343` s (or after `delay` s). Returns the
   * seconds until it is heard, or −1 when four rolls are already playing. `from`: a placed sound to play it through,
   * which it keeps until it is over.
   */
  thunder(distance: number, delay?: number, from?: PlacedSound): number {
    if (this.disposed || this.thunders >= MAX_THUNDER) return -1;
    const c = this.ctx, to = from ? this.master(from.input) : this.out;
    const d = Math.max(50, distance);
    const wait = delay ?? d / SPEED_OF_SOUND;
    const t0 = c.currentTime + wait;
    const level = Math.min(1.1, 1.4 / (1 + d / 1500));
    const length = Math.min(12, 2.5 + d / 1300);
    const voices: AudioNode[] = [];
    const sources: AudioScheduledSourceNode[] = [];
    this.thunders++;

    // The roll: noise slowed down (its spectrum shifted low) through two low-passes; far thunder loses its highs.
    const src = c.createBufferSource();
    src.buffer = getNoiseBuffer(c);
    src.loop = true;
    src.playbackRate.value = 0.35 + Math.random() * 0.2;
    const lp1 = c.createBiquadFilter(); lp1.type = 'lowpass'; lp1.frequency.value = Math.max(90, Math.min(1600, 2600 / (1 + d / 600))); lp1.Q.value = 0.4;
    const lp2 = c.createBiquadFilter(); lp2.type = 'lowpass'; lp2.frequency.value = Math.max(120, lp1.frequency.value * 1.4);
    const g = c.createGain();
    g.gain.value = 0;
    src.connect(lp1).connect(lp2).connect(g).connect(to);
    voices.push(lp1, lp2, g);
    sources.push(src);
    // Swells: sound from nearer and farther parts of the channel arriving one after another.
    const attack = 0.05 + Math.min(0.7, d / 8000);
    g.gain.setValueAtTime(0, t0);
    g.gain.setTargetAtTime(level * 0.8, t0, attack / 3);
    let at = t0 + attack;
    const swells = 2 + Math.floor(Math.random() * 4);
    for (let s = 0; s < swells; s++) {
      at += (length * 0.55) / swells * (0.5 + Math.random());
      g.gain.setTargetAtTime(level * (0.35 + Math.random() * 0.65) * (1 - s / (swells + 1)), at, 0.25);
    }
    g.gain.setTargetAtTime(0, Math.max(at, t0 + length * 0.6), length * 0.18);
    src.start(t0);
    src.stop(t0 + length + 1.5);
    from?.keep(t0 + length + 1.5);

    // Near: the crack (a tearing high burst) and a thump.
    if (d < 2500) {
      const near = 1 - d / 2500;
      const cs = c.createBufferSource();
      cs.buffer = getNoiseBuffer(c);
      cs.playbackRate.value = 1.3;
      const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1400;
      const cg = c.createGain();
      cg.gain.value = 0;
      cs.connect(hp).connect(cg).connect(to);
      cg.gain.setValueAtTime(0, t0);
      cg.gain.linearRampToValueAtTime(0.7 * near, t0 + 0.006);
      cg.gain.setTargetAtTime(0, t0 + 0.03, 0.09 + 0.1 * Math.random());
      cs.start(t0);
      cs.stop(t0 + 1);
      const th = c.createOscillator();
      th.type = 'sine';
      th.frequency.setValueAtTime(70, t0);
      th.frequency.exponentialRampToValueAtTime(32, t0 + 0.5);
      const tg = c.createGain();
      tg.gain.value = 0;
      th.connect(tg).connect(to);
      tg.gain.setValueAtTime(0, t0);
      tg.gain.linearRampToValueAtTime(0.9 * near, t0 + 0.012);
      tg.gain.setTargetAtTime(0, t0 + 0.05, 0.18);
      th.start(t0);
      th.stop(t0 + 1.2);
      voices.push(hp, cg, tg);
      sources.push(cs, th);
    }

    src.onended = () => {
      this.thunders--;
      for (const s of sources) s.disconnect();
      for (const v of voices) v.disconnect();
      if (from) {
        to.disconnect();
        this.masters.splice(this.masters.indexOf(to), 1);
      }
    };
    return wait;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const s of this.loops) {
      try { s.stop(); } catch { /* already stopped */ }
      s.disconnect();
    }
    for (const w of this.winds) w.gain.disconnect();
    for (const m of this.masters) m.disconnect();
  }
}
