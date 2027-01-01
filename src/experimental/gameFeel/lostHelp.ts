export interface LostHelpOptions {
  /** Seconds without getting anywhere before the first hint. Default 20. */
  after?: number;
  /** Seconds from the first faint hint to the plain one. Default 15. */
  grow?: number;
  /** Coming this much closer to the goal than ever before counts as getting somewhere, meters. Default 2. */
  closer?: number;
}

/**
 * Help for those who need it only. Nothing shows while the player gets somewhere. After a while without it the hint comes
 * up slowly, and goes again once they are on their way.
 *
 * ```ts
 * ledgeMaterial.emissiveIntensity = lost.update(dt, player.distanceTo(door));
 * lost.progress();   // a door opened, a piece found
 * ```
 */
export class LostHelp {
  private readonly after: number;
  private readonly grow: number;
  private readonly closer: number;
  private still = 0;
  private best = Infinity;
  private shown = 0;

  constructor({ after = 20, grow = 15, closer = 2 }: LostHelpOptions = {}) {
    this.after = after;
    this.grow = grow;
    this.closer = closer;
  }

  /** How plain the hint is, 0 (none) to 1. */
  get strength(): number {
    return this.shown;
  }

  /** The player got somewhere. */
  progress(): void {
    this.still = 0;
  }

  /** Another goal: start over, with no hint left from the last one. */
  reset(): void {
    this.still = this.shown = 0;
    this.best = Infinity;
  }

  /** Once a frame, not while a menu is open or a scene plays. `distance` to the goal, if there is a place to go to. */
  update(dt: number, distance?: number): number {
    this.still += dt;
    if (distance !== undefined && distance < this.best - this.closer) {
      this.best = distance;
      this.progress();
    }
    const want = Math.min(1, Math.max(0, (this.still - this.after) / Math.max(this.grow, 1e-3)));
    // It goes in a second, not at once: a light that goes out reads as "wrong way".
    this.shown = want >= this.shown ? want : Math.max(want, this.shown - dt);
    return this.shown;
  }
}

export interface Lesson {
  id: string;
  /** Seconds the player has to find it out before it is said. Default 12. */
  after?: number;
}

/**
 * What the player should find out by themselves, in order: walk, jump, open. The level teaches it; words come only for
 * the one lesson they don't get, and never for one they have used already.
 *
 * ```ts
 * if (jumped) lessons.did('jump');
 * caption.textContent = WORDS[lessons.update(dt) ?? ''] ?? '';
 * ```
 */
export class FirstLessons {
  private readonly lessons: readonly Lesson[];
  private readonly known: Set<string>;
  private t = 0;
  private at: string | null = null;

  /** `known`: learned in an earlier game (keep {@link learned} with the save). */
  constructor(lessons: readonly Lesson[], known: Iterable<string> = []) {
    this.lessons = lessons;
    this.known = new Set(known);
  }

  get learned(): string[] {
    return [...this.known];
  }

  /** The player did it, whether it was asked for or not. */
  did(id: string): void {
    this.known.add(id);
  }

  /** `here`: what can be learned where the player stands (default: the next one). The lesson to put in words, or null. */
  update(dt: number, here?: string): string | null {
    const lesson = this.lessons.find((l) => !this.known.has(l.id) && (here === undefined || l.id === here));
    if (lesson?.id !== (this.at ?? undefined)) {
      this.at = lesson?.id ?? null;
      this.t = 0;
    }
    if (!lesson) return null;
    this.t += dt;
    return this.t >= (lesson.after ?? 12) ? lesson.id : null;
  }
}
