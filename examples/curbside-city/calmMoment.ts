/**
 * When the picture may stand still for a second. On an iPhone nothing is shown while a shader is compiled, so those of
 * the next towns wait for a moment in which nobody sees it (`roadShaders.ts`): a menu, or nobody near the screen.
 * Lying knocked down, WASTED and the level-up card are no such moments, although nobody moves or touches anything: an
 * iPhone stood still seven times there, for 1.1 to 1.8 s each; and up to 3.5 s beside a street they had stopped in.
 */
export interface Moment {
  readonly x: number;
  readonly z: number;
  /** The title, the pause menu or the map covers the street. */
  readonly menu: boolean;
  /** The player lies in the street, or a card about it is up. */
  readonly down: boolean;
  readonly chased: boolean;
}

/** Standing in the street for this long, ms: who stops at a light, looks round or turns the phone is still there. */
export const STANDS_MS = 20_000;
const STIRS = 0.05;

export class CalmMoment {
  private x = Infinity;
  private z = Infinity;
  private since = 0;

  /** Asked every few tenths of a second, at `t` ms. */
  now(t: number, m: Moment): boolean {
    if (m.down || m.chased || !(Math.hypot(m.x - this.x, m.z - this.z) < STIRS)) this.since = t;
    this.x = m.x;
    this.z = m.z;
    return m.menu || (!m.down && !m.chased && t - this.since >= STANDS_MS);
  }
}
