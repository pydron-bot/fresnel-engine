/**
 * Effects one after another between two points, in any order. One that comes, goes or changes places does so with a
 * crossfade of a few milliseconds, so nothing clicks; one that is off isn't in the chain at all and costs nothing.
 */
import { holdParamAt } from './lifecycle';

/** Anything a sound can go through. */
export interface SoundEffect {
  readonly input: AudioNode;
  readonly output: AudioNode;
  dispose(): void;
}

/** Move a knob without a click: the value is about there after `time` seconds. */
export function glide(param: AudioParam, value: number, context: BaseAudioContext, time = 0.03): void {
  // A context that hasn't begun has nobody to hear a step, and an offline one should start where it was told to.
  if (!isHeard(context)) {
    param.cancelScheduledValues(0);
    param.value = value;
    return;
  }
  const t = context.currentTime;
  holdParamAt(param, t);
  param.setTargetAtTime(value, t, Math.max(0.002, time / 3));
}

/** Is somebody listening right now? Not to a context that waits for the first touch, or to one that renders a file. */
export function isHeard(context: BaseAudioContext): boolean {
  return context.state === 'running' && !('startRendering' in context);
}

/** A crossfade, s. */
const FADE = 0.02;
/**
 * It begins this much later. What comes has to be under way first: a compressor or a limiter holds the sound back by
 * some milliseconds, and starts with what it still held when it was last in use. And the clock a page reads is a
 * little behind the one that plays.
 */
const LEAD = 0.05;

interface Slot {
  effect: SoundEffect;
  /** As asked for; the chain follows. */
  on: boolean;
  place: number;
  gone: boolean;
}

export class Rack {
  /** As they were added or moved. */
  private readonly slots: Slot[] = [];
  /** What the sound goes through now, in this order. */
  private readonly chain: Slot[] = [];
  private busy = false;
  private disposed = false;

  /** `from` and `to` are the caller's nodes; the rack connects them. */
  constructor(private readonly context: BaseAudioContext, private readonly from: AudioNode, private readonly to: AudioNode) {
    from.connect(to);
  }

  /** Those in the rack, in order, on or off. */
  get effects(): SoundEffect[] {
    return this.slots.map((s) => s.effect);
  }

  /** How many the sound goes through at the moment. */
  get running(): number {
    return this.chain.length;
  }

  /** Put an effect in, at the end or at `place`. */
  add<T extends SoundEffect>(effect: T, place = this.slots.length, on = true): T {
    if (this.find(effect)) throw new Error('This effect is in the rack already');
    this.slots.splice(place, 0, { effect, on, place: 0, gone: false });
    this.number();
    return effect;
  }

  /** Take it out, and with `dispose` (as by default) throw it away once it can't be heard any more. */
  remove(effect: SoundEffect, dispose = true): void {
    const s = this.find(effect);
    if (!s) return;
    s.on = false;
    s.gone = dispose;
    this.slots.splice(this.slots.indexOf(s), 1);
    if (dispose && !this.chain.includes(s)) effect.dispose();
    this.number();
  }

  isOn(effect: SoundEffect): boolean {
    return this.find(effect)?.on ?? false;
  }

  turn(effect: SoundEffect, on: boolean): void {
    const s = this.find(effect);
    if (!s || s.on === on) return;
    s.on = on;
    this.follow();
  }

  move(effect: SoundEffect, place: number): void {
    const s = this.find(effect);
    if (!s) return;
    this.slots.splice(this.slots.indexOf(s), 1);
    this.slots.splice(place, 0, s);
    this.number();
  }

  /** Throws the effects away too. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.from.disconnect();
    for (const s of new Set([...this.slots, ...this.chain])) {
      s.effect.dispose();
      s.effect.output.disconnect();
    }
    this.slots.length = this.chain.length = 0;
  }

  private find(effect: SoundEffect): Slot | undefined {
    return this.slots.find((s) => s.effect === effect);
  }

  private number(): void {
    this.slots.forEach((s, i) => (s.place = i));
    this.follow();
  }

  /** One change at a time until the chain is as asked: what is off or out of order goes, then what is missing comes. */
  private follow(): void {
    while (!this.busy && !this.disposed) {
      const out = this.chain.find((s, i) => !s.on || (i > 0 && this.chain[i - 1].place > s.place));
      if (out) {
        this.change(out, false);
        continue;
      }
      const into = this.slots.find((s) => s.on && !this.chain.includes(s));
      if (!into) return;
      this.change(into, true);
    }
  }

  private change(s: Slot, comes: boolean): void {
    const { chain, context } = this;
    let at = comes ? chain.findIndex((o) => o.place > s.place) : chain.indexOf(s);
    if (at < 0) at = chain.length;
    const before = at > 0 ? chain[at - 1].effect.output : this.from;
    const next = chain[comes ? at : at + 1];
    const after = next ? next.effect.input : this.to;
    const { input, output } = s.effect;
    if (comes) chain.splice(at, 0, s);
    const settle = (): void => {
      if (comes) return;
      chain.splice(chain.indexOf(s), 1);
      if (s.gone) s.effect.dispose();
    };
    if (!isHeard(context)) {
      if (comes) {
        before.disconnect(after);
        before.connect(input);
        output.connect(after);
      } else {
        before.disconnect(input);
        output.disconnect(after);
        before.connect(after);
      }
      return settle();
    }
    // Past it and through it side by side, one fading as the other comes.
    const past = context.createGain(), through = context.createGain();
    const t = context.currentTime;
    for (const [g, a, b] of [[past, comes ? 1 : 0, comes ? 0 : 1], [through, comes ? 0 : 1, comes ? 1 : 0]] as const) {
      g.gain.value = a;
      g.gain.setValueAtTime(a, t + LEAD);
      g.gain.linearRampToValueAtTime(b, t + LEAD + FADE);
    }
    // What it is fed swells too: a room or an echo would repeat the start of a sound cut in the middle as a click.
    const feed = comes ? context.createGain() : null;
    before.connect(past).connect(after);
    if (feed) {
      feed.gain.value = 0;
      feed.gain.setValueAtTime(0, t + 0.2 * LEAD);
      feed.gain.linearRampToValueAtTime(1, t + 0.8 * LEAD);
      before.disconnect(after);
      before.connect(feed).connect(input);
    } else output.disconnect(after);
    output.connect(through).connect(after);
    this.busy = true;
    const end = (): void => {
      if (this.disposed) return;
      // By the clock of the sound, which may have stood still meanwhile.
      if (context.state === 'running' && context.currentTime < t + LEAD + FADE + 0.01) {
        setTimeout(end, 15);
        return;
      }
      if (feed) {
        output.connect(after);
        before.connect(input);
        before.disconnect(feed);
        feed.disconnect();
      } else {
        before.connect(after);
        before.disconnect(input);
      }
      past.disconnect();
      through.disconnect();
      before.disconnect(past);
      output.disconnect(through);
      this.busy = false;
      settle();
      this.follow();
    };
    setTimeout(end, 1000 * (LEAD + FADE) + 15);
  }
}

/**
 * A gain that always has two sides. A filter that goes from one to two while it plays starts anew, with a click: as
 * when a stereo effect comes before it, or a second sound joins.
 */
export function twoSided(context: BaseAudioContext): GainNode {
  const g = context.createGain();
  g.channelCount = 2;
  g.channelCountMode = 'explicit';
  return g;
}
