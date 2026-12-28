import { Mixer } from '../../../src/audio/mixer';
import { Compressor, Expander, Gate, Limiter, TransientShaper } from '../../../src/audio/dynamics';
import { Equalizer } from '../../../src/audio/equalizer';
import { SoundMeter } from '../../../src/audio/soundMeter';
import { ProceduralMusicEngine } from '../../../src/audio/musicEngine';
import { songSeconds } from '../../../src/audio/songSheet';
import type { MusicDef } from '../../../src/audio/musicTypes';
import type { Strip, Slot, DeskFile, SoundRef } from './document';
import { wave } from './document';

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

function effect(c: BaseAudioContext, s: Slot, t: Strip) {
  switch (s.name) {
    case 'Equalizer':
      return new Equalizer(c, t.bands);
    case 'Compressor':
      return new Compressor(c, s.values);
    case 'Gate':
      return new Gate(c, s.values);
    case 'Expander':
      return new Expander(c, s.values);
    case 'Limiter':
      return new Limiter(c, s.values);
    case 'Transients':
      return new TransientShaper(c, s.values);
    default:
      throw Error('Unknown processor');
  }
}

export type Sources = Map<SoundRef, AudioBuffer>;
/** Use the same graph and start frame for listening and for files. */
export class Session {
  readonly mixer: Mixer;
  readonly ready: Promise<void>;
  readonly sources: AudioBufferSourceNode[] = [];
  private readonly effects = new Map<Slot, ReturnType<typeof effect>>();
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
    const ready: Promise<boolean>[] = [];
    doc.tracks.forEach((t, i) => {
      if (stem !== -1 && stem !== i) return;
      const buffer = buffers.get(t.source);
      if (!buffer) throw Error('A channel is missing its source.');
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.mixer.channel(String(i)));
      this.sources.push(source);
      if (stem < 0 && t.solo) this.mixer.solo(String(i), true);
      this.rack(i, false, ready);
    });
    this.duration = Math.max(...this.sources.map((s) => s.buffer!.duration));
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
  tune(i: number, s: Slot) {
    const fx = this.effects.get(s);
    if (fx instanceof Equalizer) fx.set(this.doc.tracks[i].bands);
    else fx?.set(s.values);
  }
  rack(i: number, dry: boolean, ready?: Promise<boolean>[]) {
    const t = this.doc.tracks[i],
      rack = this.mixer.rackOf(String(i));
    for (const [s, fx] of this.effects) {
      if (rack.effects.includes(fx) && !t.rack.includes(s)) {
        rack.remove(fx);
        this.effects.delete(s);
      }
    }
    t.rack.forEach((s, k) => {
      let fx = this.effects.get(s);
      if (!fx) {
        if (!s.on || dry) return;
        fx = effect(this.ctx, s, t);
        this.effects.set(s, fx);
        rack.add(fx, k);
        if ('ready' in fx) {
          if (ready) ready.push(fx.ready);
          else
            void fx.ready.then((ok) => {
              if (!ok && !this.closed) this.report(s.name + ' unavailable. Switch it off before export.');
            });
        }
      }
      rack.turn(fx, s.on && !dry);
    });
    // Bypassed slots that have never been heard have no processor yet.
    let index = 0;
    for (const s of t.rack) {
      const fx = this.effects.get(s);
      if (fx && rack.effects[index++] !== fx) rack.move(fx, index - 1);
    }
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
    this.mixer.dispose();
  }
}
export async function renderWave(doc: DeskFile, buffers: Sources, stem = -1) {
  const seconds = Math.max(
    ...doc.tracks.map((t, i) => (stem < 0 || i === stem ? (buffers.get(t.source)?.duration ?? 0) : 0)),
  );
  if (!seconds) throw Error('Choose a sound first.');
  // Preserve processing latency and the release after the last sample.
  const ctx = new OfflineAudioContext(2, Math.ceil((seconds + 0.25) * rate), rate);
  const session = new Session(ctx, doc, buffers, stem);
  try {
    await session.ready;
    session.play();
    return wave(await ctx.startRendering());
  } finally {
    session.dispose();
  }
}
