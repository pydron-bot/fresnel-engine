/**
 * What of a hundred sounds is heard, and how loud (`src/audio/listening/window.ts`): numbers only, no browser.
 *
 * Every sound says how loud it really is, in decibels. The ear has a window on that: its top follows the loudest sound now, at
 * once upward and slowly down again, and what lies below its bottom isn't heard. So a blast isn't made louder than the
 * speaker can play: everything else steps back. What matters is lifted, and what would cover it makes room; what has gone
 * on for a while without a change is heard less, as one stops hearing a fan.
 */

/** What the sound comes out of: how much of the world's loudness goes into it. */
export interface HearingRange {
  /** What is under the top by more than this isn't heard, dB. */
  deep: number;
  /** How much of a difference in loudness is left, 0 … 1: on a phone's speaker the quiet has to be brought up. */
  keep: number;
  /** The top never sinks below this, dB: a quiet night stays quiet. */
  rest: number;
  /** How fast it sinks after something loud, dB a second; 40 dB up it goes twice as fast. */
  sink: number;
}
/** What it is listened to with. */
export type Outlet = 'phone' | 'headphones' | 'speakers';
export const HEARING: Readonly<Record<Outlet, HearingRange>> = {
  phone: { deep: 34, keep: 0.6, rest: 68, sink: 16 },
  headphones: { deep: 46, keep: 0.82, rest: 62, sink: 11 },
  speakers: { deep: 54, keep: 1, rest: 64, sink: 9 },
};

/** One sound as the window sees it. */
export interface Weighed {
  /** dB at the ear, as it really is. */
  level: number;
  /** 0 the world's, 0.5 good to know, 1 one must hear this now. */
  matters: number;
  /** Seconds it has gone on unchanged. */
  old: number;
  /** Written: dB below full, or -Infinity when it isn't heard. */
  out: number;
}

/** From this on it is something to notice, and others make room. */
export const NOTICE = 0.6;
/**
 * What matters most is lifted by so much, and stands so far over all the rest together, dB. What is missing to that is shared: half
 * of it, and at most `RISE`, it comes up, the other half the rest goes down, and by at most `ROOM`: more would sound like a hole.
 */
const LIFT = 12, CLEAR = 5, RISE = 11, ROOM = 15;
/** What one no longer listens to is so much quieter, dB, after about so many seconds. */
const USED = 5, USED_AFTER = 7;
const loud = (power: number): number => 10 * Math.log10(Math.max(1e-12, power));

export class LoudnessWindow {
  /** Its top now, dB. */
  top: number;
  /** How far the rest steps back for what matters, dB. */
  room = 0;
  /** How far what matters comes up on top of its lift, dB. */
  rise = 0;
  private braced = -Infinity;
  private bracedUntil = 0;
  private time = 0;

  constructor(public range: HearingRange = HEARING.speakers) { this.top = range.rest; }

  /** Something this loud is about to come, in `within` seconds: the rest steps back before it, not under it. */
  brace(level: number, within: number): void {
    if (level < this.braced && this.time < this.bracedUntil) return;
    this.braced = level;
    this.bracedUntil = this.time + within + 0.1;
  }

  /** Weigh all of them: writes `out` of each. */
  step(dt: number, sounds: readonly Weighed[], count = sounds.length): void {
    const { rest, sink, keep, deep } = this.range;
    this.time += dt;
    let most = Math.max(rest, this.time < this.bracedUntil ? this.braced : rest);
    for (let i = 0; i < count; i++) most = Math.max(most, sounds[i].level);
    // Up within a frame or two, down slowly; after a blast it is a while before one hears a pin again.
    this.top = most > this.top ? most + (this.top - most) * Math.exp(-dt / 0.018) : Math.max(most, this.top - sink * (1 + Math.max(0, this.top - rest) / 40) * dt);
    let clear = -Infinity, rest2 = 0;
    for (let i = 0; i < count; i++) {
      const s = sounds[i], under = this.top - s.level, much = Math.min(1, Math.max(0, s.matters));
      s.out = Math.min(0, -under * keep);
      if (much >= NOTICE) {
        // Heard as long as one could hear it at all, and never at the very bottom.
        s.out = Math.max(Math.min(0, s.out + LIFT * much), under < deep * 1.5 ? -deep * keep * 0.32 : -Infinity);
        clear = Math.max(clear, s.out);
      } else {
        s.out += LIFT * 0.45 * much - USED * (1 - Math.exp(-s.old / USED_AFTER)) * (1 - much);
        rest2 += 10 ** (s.out / 10);
      }
    }
    const missing = clear > -Infinity ? Math.max(0, loud(rest2) - (clear - CLEAR)) : 0, rise = Math.min(RISE, missing / 2, Math.max(0, -clear)), room = Math.min(ROOM, missing - rise);
    const soon = 1 - Math.exp(-dt / 0.07), late = 1 - Math.exp(-dt / 0.5);
    this.room += (room - this.room) * (room > this.room ? soon : late);
    this.rise += (rise - this.rise) * (rise > this.rise ? soon : late);
    for (let i = 0; i < count; i++) {
      const s = sounds[i];
      if (s.matters < NOTICE) s.out -= this.room; else s.out = Math.min(0, s.out + this.rise);
      if (s.out < -deep * keep) s.out = -Infinity;
    }
  }
}
