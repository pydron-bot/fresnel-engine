import { Mixer } from '../../../src/audio/mixer';
import { SoundDesk, type DeskEffect, type KnobSettings } from '../../../src/audio/soundDesk';
import { SoundMeter } from '../../../src/audio/soundMeter';
import { ProceduralMusicEngine } from '../../../src/audio/musicEngine';
import { songSeconds } from '../../../src/audio/songSheet';
import type { MusicDef } from '../../../src/audio/musicTypes';
import type { Strip, Slot, DeskFile, SoundRef } from './document';
import { wave, effectIds } from './document';

const rate = 44100;
export async function songBuffer(song: MusicDef) {
  const seconds = songSeconds(song) || 16;
  if (seconds > 300) throw Error('Choose a song of five minutes or less.');
  const c = new OfflineAudioContext(2, Math.ceil((seconds + 0.5) * rate), rate);
  const engine = new ProceduralMusicEngine(c, c.destination, () => song, 1, 0.01, false, {
    once: true,
    startAt: 0.01,
    lookahead: seconds + 0.5,
    frozen: true,
  });
  try {
    return await c.startRendering();
  } finally {
    engine.dispose();
  }
}

function tail(t: Strip) {
  let seconds = 0.25;
  for (const s of t.rack)
    if (s.on) {
      const v = s.values;
      if (s.name === 'Reverb') seconds += v.seconds + v.wait;
      if (s.name === 'Echo') {
        const beat = v.beats > 0 ? (60 * v.beats) / v.bpm : v.seconds;
        seconds += beat * Math.max(1, Math.ceil(Math.log(0.001) / Math.log(v.again)));
      }
    }
  return Math.min(20, seconds);
}
export type Sources = Map<SoundRef, AudioBuffer>;
/** Use the same graph and start frame for listening and for files. */
export class Session {
  readonly mixer: Mixer;
  readonly ready: Promise<void>;
  readonly sources: AudioBufferSourceNode[] = [];
  private desk: SoundDesk;
  private ids = new WeakMap<Slot, string>();
  private sequence = 0;
  private observed = new WeakSet<object>();
  private dry = false;
  private meter?: SoundMeter;
  private selected?: AudioNode;
  private closed = false;
  readonly duration: number;
  constructor(
    readonly ctx: BaseAudioContext,
    readonly doc: DeskFile,
    buffers: Sources,
    readonly stem = -1,
    readonly report: (msg: string) => void = () => {},
  ) {
    const channels = Object.fromEntries(
      doc.tracks.map((t, i) => [
        String(i),
        { volume: t.volume, side: t.side, mute: stem < 0 ? t.mute : stem !== i },
      ]),
    );
    this.mixer = new Mixer(ctx, ctx.destination, { channels });
    this.desk = new SoundDesk(this.mixer, {}, {}, matchMedia('(pointer:coarse)').matches ? 'low' : 'high');
    doc.tracks.forEach((t, i) => {
      if (stem !== -1 && stem !== i) return;
      const buffer = buffers.get(t.source);
      if (!buffer) throw Error('A channel is missing its source.');
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.mixer.channel(String(i)));
      this.sources.push(source);
      if (stem < 0 && t.solo) this.mixer.solo(String(i), true);
    });
    this.duration = Math.max(
      ...doc.tracks.map((t, i) => (stem < 0 || stem === i ? buffers.get(t.source)!.duration + tail(t) : 0)),
    );
    const ready = this.rebuild();
    this.ready = Promise.all(ready).then((ok) => {
      if (ok.includes(false))
        throw Error('An effect needs AudioWorklet. Switch it off or try a secure browser tab.');
    });
  }
  play() {
    if (this.closed) return;
    const at = this.ctx.currentTime + (this.ctx instanceof AudioContext ? 0.04 : 0);
    for (const s of this.sources) s.start(at);
  }
  listen(i: number) {
    const node = i < 0 ? this.mixer.output : this.mixer.tap(String(i));
    if (this.selected !== node) {
      this.meter?.dispose();
      this.meter = new SoundMeter(this.ctx, node);
      this.selected = node;
    }
    return this.meter!;
  }
  levels(i: number) {
    const t = this.doc.tracks[i],
      id = String(i);
    this.mixer.setVolume(id, t.volume, 0.03);
    this.mixer.mute(id, t.mute);
    this.mixer.solo(id, t.solo);
    // Inserting a stereo panner disconnects the old tap.
    if (!this.mixer.side(id) && t.side && this.selected === this.mixer.tap(id)) {
      this.meter?.dispose();
      this.meter = undefined;
      this.selected = undefined;
    }
    this.mixer.setSide(id, t.side);
  }
  private rebuild() {
    const strips: Record<string, { rack: DeskEffect[] }> = {};
    this.doc.tracks.forEach((t, i) => {
      if (this.stem !== -1 && this.stem !== i) return;
      strips[i] = {
        rack: t.rack.map((s) => {
          if (!this.ids.has(s)) this.ids.set(s, 'fx' + ++this.sequence);
          return {
            id: this.ids.get(s)!,
            effect: effectIds[s.name],
            on: s.on && !this.dry,
            settings:
              s.name === 'Equalizer'
                ? ({ bands: t.bands } as unknown as KnobSettings)
                : { ...s.values, ...(s.mode ? { kind: s.mode } : {}) },
          };
        }),
      };
    });
    this.desk.load({ strips });
    this.desk.step(0);
    const ready: Promise<boolean>[] = [];
    for (const [name, s] of Object.entries(strips))
      for (const e of s.rack) {
        const fx = this.desk.effect(name, e.id) as { ready?: Promise<boolean> } | null;
        if (fx?.ready && e.on && !this.observed.has(fx)) {
          this.observed.add(fx);
          ready.push(fx.ready);
        }
      }
    return ready;
  }
  rack(dry = this.dry) {
    this.dry = dry;
    for (const task of this.rebuild())
      void task.then((ok) => {
        if (!ok && !this.closed) this.report('An effect needs AudioWorklet. Switch it off before export.');
      });
  }
  dispose() {
    if (this.closed) return;
    this.closed = true;
    this.meter?.dispose();
    for (const s of this.sources) {
      s.onended = null;
      if (s.buffer)
        try {
          s.stop();
        } catch {}
      s.disconnect();
    }
    this.desk.dispose();
    this.mixer.dispose();
  }
}
export async function renderWave(doc: DeskFile, buffers: Sources, stem = -1) {
  const seconds = Math.max(
    ...doc.tracks.map((t, i) => (stem < 0 || i === stem ? (buffers.get(t.source)?.duration ?? 0) + tail(t) : 0)),
  );
  if (!seconds) throw Error('Choose a sound first.');
  // Preserve processing latency and the release after the last sample.
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  const session = new Session(ctx, doc, buffers, stem);
  try {
    await session.ready;
    session.play();
    return wave(await ctx.startRendering());
  } finally {
    session.dispose();
  }
}
