/**
 * The car radio. Its stations broadcast whether anyone listens or not (`onAir`): tuning in lands in the middle of a
 * song. What it sounds like depends on where the listener is (`setCabin`): in the cabin, on something with no roof,
 * outside with the doors shut, or under a hill where the signal goes.
 */
import { ProceduralMusicEngine, getNoiseBuffer, songSeconds, type MusicDef, type MusicEngineOptions, type ScoreHost } from '../../../src/index';
import { levelled } from './levels';
import type { CurbsideStation, StationTrack } from './stations';

/** Seconds of quiet between two songs. */
const GAP = 0.9;
/** Every song can take these in a chase: a low figure on its own chords, and a pulse. */
const CHASE: NonNullable<MusicDef['overlays']> = { ostinato: '1.11.11.1.11.112', ostinatoTone: 'bowed', ostinatoLevel: 0.55, ostinatoShift: -1, pulse: 0.5 };

const aired = new WeakMap<MusicDef, MusicDef>();
const airing = (m: MusicDef): MusicDef => {
  let out = aired.get(m);
  if (!out) aired.set(m, (out = { ...levelled(m), overlays: CHASE }));
  return out;
};

/** What `station` plays at `time` (seconds, any epoch), and how far in it is. */
export function onAir(station: CurbsideStation, time: number): { index: number; track: StationTrack; into: number; left: number } {
  const lengths = station.tracks.map((t) => songSeconds(t.music) + GAP);
  const hour = lengths.reduce((a, b) => a + b, 0);
  let at = ((time % hour) + hour) % hour;
  let index = 0;
  while (index < lengths.length - 1 && at >= lengths[index]) at -= lengths[index++];
  return { index, track: station.tracks[index], into: at, left: lengths[index] - at };
}

export interface Cabin {
  /** 0 in the cabin … 1 outside with the doors shut. */
  outside: number;
  /** Metres to the car, outside. */
  distance: number;
  /** -1 left … 1 right, outside. */
  pan: number;
  /** No roof: a scooter, a quad. */
  open: boolean;
  /** m/s: the wind takes the top of it with the roof off. */
  speed: number;
  /** 1 clear … 0 gone (a tunnel). */
  signal: number;
}

export class CarRadio {
  private song: { def: MusicDef; engine: ProceduralMusicEngine; index: number; ends: number } | null = null;
  private next: { def: MusicDef; engine: ProceduralMusicEngine; index: number; bar: number } | null = null;
  private leaving: { engine: ProceduralMusicEngine; at: number }[] = [];
  private station: CurbsideStation | null = null;
  private tension = 0;
  private readonly body: BiquadFilterNode;
  private readonly floor: BiquadFilterNode;
  private readonly boom: BiquadFilterNode;
  private readonly level: GainNode;
  private readonly pan: StereoPannerNode;
  private readonly programme: GainNode;
  private readonly hiss: GainNode;
  private readonly noise: AudioBufferSourceNode;
  private hissing = 0;
  private burst = 0;
  private ahead: number | undefined;

  constructor(
    private readonly context: BaseAudioContext,
    out: AudioNode,
    private readonly engine: Pick<MusicEngineOptions, 'lite' | 'maxVoices'> = {},
    private readonly clock: () => number = () => Date.now() / 1000,
  ) {
    const c = context;
    this.programme = c.createGain();
    this.floor = c.createBiquadFilter();
    this.floor.type = 'highpass';
    this.floor.frequency.value = 45;
    this.body = c.createBiquadFilter();
    this.body.type = 'lowpass';
    this.body.frequency.value = 11000;
    this.boom = c.createBiquadFilter();
    this.boom.type = 'peaking';
    this.boom.frequency.value = 95;
    this.boom.Q.value = 0.9;
    this.level = c.createGain();
    this.pan = c.createStereoPanner();
    this.programme.connect(this.floor).connect(this.body).connect(this.boom).connect(this.level).connect(this.pan).connect(out);
    this.hiss = c.createGain();
    this.hiss.gain.value = 0;
    const band = c.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 2400;
    band.Q.value = 0.5;
    this.noise = c.createBufferSource();
    this.noise.buffer = getNoiseBuffer(c);
    this.noise.loop = true;
    this.noise.connect(band).connect(this.hiss).connect(this.floor);
    this.noise.start();
  }

  /** The song playing, for a sting to land on. */
  get host(): ScoreHost | null {
    return this.song;
  }
  /** The song on, or the one being readied on a station just tuned to; null with nothing on `station`. */
  trackOn(station: CurbsideStation): StationTrack | null {
    const index = this.song?.index ?? this.next?.index;
    return station === this.station && index !== undefined ? station.tracks[index] : null;
  }
  get voices(): number {
    return this.song?.engine.voicesAt() ?? 0;
  }

  /** Tune to a station (a burst of static, then whatever is on there), or switch off. */
  tune(station: CurbsideStation | null): void {
    if (station === this.station) return;
    this.station = station;
    this.drop(0.12);
    if (!station) return;
    const now = onAir(station, this.clock());
    // The last few seconds of a song are not worth making its sounds for.
    if (now.left < 12) this.cue((now.index + 1) % station.tracks.length, 0);
    else this.cue(now.index, now.into);
    this.burst = this.context.currentTime + 0.35;
  }

  /** Ready the song at `index` to start `into` seconds in. */
  private cue(index: number, into: number): void {
    const def = airing(this.station!.tracks[index].music);
    const barSeconds = ((def.barSteps ?? 16) * 15) / def.pulseRate!;
    const measure = def.measure ?? 1;
    const engine = new ProceduralMusicEngine(this.context, this.programme, () => def, 1, 0.25, false, {
      ...this.engine, frozen: true, once: true, wait: true, layers: chaseLayers(this.tension),
    });
    if (this.ahead) engine.lookahead = this.ahead;
    this.next = { def, engine, index, bar: Math.floor(into / barSeconds / measure) * measure };
  }

  private drop(fade: number): void {
    this.next?.engine.dispose();
    this.next = null;
    if (this.song) {
      this.song.engine.stop(fade);
      this.leaving.push({ engine: this.song.engine, at: this.context.currentTime + fade + 0.1 });
    }
    this.song = null;
  }

  /** 0 to 1: a chase is heard under the song from about two stars. */
  setTension(tension: number): void {
    const was = chaseLayers(this.tension), is = chaseLayers(tension);
    this.tension = tension;
    for (const layer of ['ostinato', 'pulse'] as const) {
      if (was[layer] !== is[layer]) for (const e of [this.song?.engine, this.next?.engine]) e?.setLayer(layer, is[layer], 0.4, Number.isFinite(e.nextMeasure().time) ? undefined : this.context.currentTime);
    }
  }

  setCabin(o: Cabin): void {
    const t = this.context.currentTime;
    const outside = Math.max(0, Math.min(1, o.outside));
    const clear = Math.max(0, Math.min(1, o.signal));
    const roofless = o.open ? 1 : 0;
    // Shut doors let the bass through and little else; a tunnel narrows it to a telephone.
    const top = (roofless ? 14000 : 11000) * (260 / 11000) ** (outside * (1 - 0.6 * roofless)) * (0.25 + 0.75 * clear);
    const near = 1 / (1 + (o.distance / 5) ** 2);
    const wind = roofless * Math.min(0.35, o.speed / 90);
    this.body.frequency.setTargetAtTime(top, t, 0.08);
    this.floor.frequency.setTargetAtTime(45 + roofless * 45 + (1 - clear) * 420, t, 0.08);
    this.boom.gain.setTargetAtTime(roofless ? 0 : 1.5 + 5 * outside, t, 0.1);
    this.level.gain.setTargetAtTime((1 - wind) * (1 - outside + outside * near * 0.8), t, 0.08);
    this.pan.pan.setTargetAtTime(outside * Math.max(-0.8, Math.min(0.8, o.pan)), t, 0.08);
    this.programme.gain.setTargetAtTime(0.06 + 0.94 * clear ** 1.5, t, 0.12);
    this.hissing = (1 - clear) * 0.05;
  }

  set lookahead(seconds: number) {
    this.ahead = seconds;
    for (const e of [this.song?.engine, this.next?.engine]) if (e) e.lookahead = seconds;
  }

  /** Call several times a second. */
  step(): void {
    const t = this.context.currentTime;
    const { song, next } = this;
    if (next && next.engine.prepare(4)) {
      // Straight on after the last song; on a freshly tuned station, as soon as its sounds are made.
      const at = song ? song.ends + GAP : t + 0.08;
      if (!song || t > at - 1) {
        next.engine.begin(Math.max(at, t + 0.05), next.bar, next.bar ? 0.25 : 0.02);
        if (song) this.leaving.push({ engine: song.engine, at: song.ends + 3.2 });
        const barSeconds = ((next.def.barSteps ?? 16) * 15) / next.def.pulseRate!;
        this.song = { def: next.def, engine: next.engine, index: next.index, ends: Math.max(at, t + 0.05) + songSeconds(next.def) - next.bar * barSeconds };
        this.next = null;
        this.burst = Math.min(this.burst, t + 0.1);
      }
    } else if (next) this.burst = Math.max(this.burst, t + 0.1);
    if (song && !this.next && this.song === song && this.station && song.ends - t < 14) this.cue((song.index + 1) % this.station.tracks.length, 0);
    this.song?.engine.tick();
    // (A pause holds a song's clock and not the audio's: its end moves with its bars.)
    if (this.song && !this.song.engine.done) {
      const m = this.song.engine.nextMeasure(), barSeconds = ((this.song.def.barSteps ?? 16) * 15) / this.song.def.pulseRate!;
      this.song.ends = m.time + (m.bar === 0 ? 0 : songSeconds(this.song.def) - m.bar * barSeconds);
    }
    this.hiss.gain.setTargetAtTime(t < this.burst && !(song && next) ? 0.05 : this.hissing, t, 0.03);
    this.leaving = this.leaving.filter((l) => {
      if (t < l.at) {
        l.engine.tick();
        return true;
      }
      l.engine.dispose();
      return false;
    });
  }

  dispose(): void {
    for (const e of [this.song?.engine, this.next?.engine, ...this.leaving.map((l) => l.engine)]) e?.dispose();
    this.song = this.next = null;
    this.leaving = [];
    this.noise.stop();
    for (const n of [this.noise, this.hiss, this.programme, this.floor, this.body, this.boom, this.level, this.pan]) n.disconnect();
  }
}

function chaseLayers(tension: number): Record<'ostinato' | 'pulse', number> {
  return { pulse: tension >= 0.35 ? 1 : 0, ostinato: tension >= 0.85 ? 1 : tension >= 0.55 ? 0.7 : 0 };
}
