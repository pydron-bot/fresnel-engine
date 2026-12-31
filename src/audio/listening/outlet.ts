/**
 * What comes last (`src/audio/listening/outlet.ts`): the mix made for a phone's own speaker, for headphones or for big ones.
 * A phone plays nothing below about 200 Hz, and less when it is asked to: those notes are taken out, and their
 * overtones, from which the ear makes them up again, are put in.
 */
import { Equalizer } from '../equalizer';
import { Limiter } from '../dynamics';
import { Rack, type SoundEffect } from '../rack';
import type { Outlet } from './window';

/** Overtones of what a small speaker can't play. */
class SmallBass implements SoundEffect {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly nodes: AudioNode[];
  constructor(c: BaseAudioContext) {
    this.input = c.createGain();
    this.output = c.createGain();
    const low = c.createBiquadFilter(), bend = c.createWaveShaper(), band = c.createBiquadFilter(), much = c.createGain(), cut = c.createBiquadFilter(), cut2 = c.createBiquadFilter();
    low.type = 'lowpass'; low.frequency.value = 170; low.Q.value = 0;
    // Odd and even ones, and no louder for a loud note than for a soft one by much.
    bend.curve = Float32Array.from({ length: 1025 }, (_, i) => { const x = i / 512 - 1; return Math.tanh(4 * x) * 0.5 + 0.35 * Math.abs(Math.tanh(3 * x)); });
    band.type = 'bandpass'; band.frequency.value = 420; band.Q.value = 0.7;
    much.gain.value = 0.55;
    cut.type = cut2.type = 'highpass'; cut.frequency.value = cut2.frequency.value = 190; cut.Q.value = -2.3; cut2.Q.value = 2.3;
    this.input.connect(cut).connect(cut2).connect(this.output);
    this.input.connect(low).connect(bend).connect(band).connect(much).connect(this.output);
    this.nodes = [this.input, low, bend, band, much, cut, cut2, this.output];
  }
  dispose(): void { for (const n of this.nodes) n.disconnect(); }
}

/** One switch between the three. Connect the whole mix to `input`. */
export class OutletStage {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly rack: Rack;
  private now: Outlet | null = null;
  private readonly made: SoundEffect[] = [];

  constructor(readonly context: BaseAudioContext, to: AudioNode, outlet: Outlet = 'speakers') {
    this.input = context.createGain();
    this.output = context.createGain();
    this.output.connect(to);
    this.rack = new Rack(context, this.input, this.output);
    this.outlet = outlet;
  }

  get outlet(): Outlet { return this.now!; }
  /** The binaural part of headphones is the `SoundSpace`'s: make it with `binaural`. */
  set outlet(o: Outlet) {
    if (o === this.now) return;
    this.now = o;
    for (const e of this.made.splice(0)) this.rack.remove(e);
    const c = this.context, add = <T extends SoundEffect>(e: T): T => { this.made.push(e); return this.rack.add(e); };
    if (o === 'phone') { add(new SmallBass(c)); add(new Equalizer(c, [{ kind: 'bell', hz: 2800, gain: 2.5, q: 0.8 }, { kind: 'high shelf', hz: 9000, gain: -2 }])); }
    // Close to the ear the highs and lows are louder than in a room.
    if (o === 'headphones') add(new Equalizer(c, [{ kind: 'bell', hz: 3400, gain: -2, q: 0.9 }]));
    add(new Limiter(c, { gain: o === 'phone' ? 7 : o === 'headphones' ? 0 : 2, ceiling: -1 }));
  }

  dispose(): void { this.rack.dispose(); this.input.disconnect(); this.output.disconnect(); }
}
