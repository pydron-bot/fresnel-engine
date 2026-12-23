/**
 * The interface's sounds. A car's own: the indicator relay's tick for a step through a menu, the dashboard chime for
 * a choice. The chimes are A, C and E, the notes the radio's stations and the score's stings are built on, so a
 * menu never clashes with what is playing.
 *
 * They play straight to the speakers rather than through the game's effects, which a pause silences.
 */
import type { FrontDoorAudio, UiSound } from './types';

interface Note {
  /** Hz; null is the relay's click. */
  f: number | null;
  /** s after the first. */
  at: number;
  /** Peak level, before the player's own volume. */
  level: number;
  /** s to silence. */
  length: number;
}

const A4 = 440;
const E5 = 659.25;
const A5 = 880;
const C6 = 1046.5;
const E6 = 1318.5;

export const UI_SOUNDS: Readonly<Record<UiSound, readonly Note[]>> = {
  move: [{ f: null, at: 0, level: 0.1, length: 0.022 }],
  click: [{ f: null, at: 0, level: 0.16, length: 0.03 }, { f: E5, at: 0, level: 0.045, length: 0.09 }],
  confirm: [{ f: A5, at: 0, level: 0.075, length: 0.28 }, { f: E6, at: 0.085, level: 0.06, length: 0.42 }],
  back: [{ f: E5, at: 0, level: 0.06, length: 0.14 }, { f: A4, at: 0.06, level: 0.06, length: 0.22 }],
  deny: [{ f: 220, at: 0, level: 0.1, length: 0.11 }, { f: 220, at: 0.13, level: 0.1, length: 0.14 }],
  countdown: [{ f: A4, at: 0, level: 0.12, length: 0.3 }],
  go: [{ f: A5, at: 0, level: 0.1, length: 0.7 }, { f: C6, at: 0, level: 0.07, length: 0.7 }, { f: E6, at: 0, level: 0.06, length: 0.7 }],
};

/** Quietest to strongest: when one press asks for several, the last one here is heard. */
const ORDER: readonly UiSound[] = ['move', 'click', 'back', 'confirm', 'deny', 'countdown', 'go'];

export class UiAudio implements FrontDoorAudio {
  private pending: UiSound | null = null;
  /** One way out to the speakers, for as long as the page keeps the same audio context. */
  private out: { ctx: AudioContext; node: GainNode } | null = null;

  constructor(
    private readonly context: () => AudioContext | null | undefined,
    /** 0 to 1; 0 when the player has sound off. */
    private readonly level: () => number,
    private readonly onUnlock: () => void = () => {},
    /** Runs `fn` after everything this press sets off. */
    private readonly after: (fn: () => void) => void = (fn) => queueMicrotask(fn),
  ) {}

  unlock(): void {
    this.onUnlock();
  }

  /** One press can reach here twice (the menu's own click and the screen's "bought it"): only the strongest plays. */
  ui(sound: UiSound): void {
    if (this.pending !== null) {
      if (ORDER.indexOf(sound) > ORDER.indexOf(this.pending)) this.pending = sound;
      return;
    }
    this.pending = sound;
    this.after(() => {
      const s = this.pending!;
      this.pending = null;
      this.play(s);
    });
  }

  private play(sound: UiSound): void {
    const ctx = this.context();
    const volume = this.level();
    if (!ctx || ctx.state !== 'running' || volume <= 0) return;
    if (this.out?.ctx !== ctx) {
      this.out = { ctx, node: ctx.createGain() };
      this.out.node.connect(ctx.destination);
    }
    for (const n of UI_SOUNDS[sound]) {
      const t = ctx.currentTime + n.at;
      const gain = ctx.createGain();
      const osc = ctx.createOscillator();
      // The relay: a square blip that drops two octaves in its few milliseconds.
      osc.type = n.f === null ? 'square' : 'sine';
      osc.frequency.setValueAtTime(n.f ?? 2100, t);
      if (n.f === null) osc.frequency.exponentialRampToValueAtTime(520, t + n.length);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(n.level * volume, t + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + n.length);
      osc.connect(gain).connect(this.out.node);
      osc.onended = () => gain.disconnect();
      osc.start(t);
      osc.stop(t + n.length + 0.01);
    }
  }
}
