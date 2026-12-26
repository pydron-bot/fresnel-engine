/**
 * A change of picture quality in play, from the choice in Settings until the game goes on with it (`applyTier` in
 * `game.ts`). The pipeline hears of it only some steps later, several seconds on a slow computer: what is asked
 * meanwhile (another choice, a town picked on the map) has to go by where the change is going, not by what is on screen.
 */
import type { QualityTier } from '../../src/index';

export class LevelChange {
  private goal: QualityTier | null = null;
  private turn = 0;
  private waiting: (() => void)[] = [];

  constructor(private readonly onScreen: () => QualityTier) {}

  /** Is a change under way? */
  get busy(): boolean {
    return this.goal !== null;
  }

  /** The level on screen, or the one it is changing to. */
  get level(): QualityTier {
    return this.goal ?? this.onScreen();
  }

  /** Set out for `level`; a change under way is over. Returns this one's turn. */
  begin(level: QualityTier): number {
    this.goal = level;
    return ++this.turn;
  }

  /** Has no other change begun since? */
  current(turn: number): boolean {
    return turn === this.turn;
  }

  /** Over, done or failed. False if another has begun: then it isn't. */
  end(turn: number): boolean {
    if (!this.current(turn)) return false;
    this.goal = null;
    this.reached();
    return true;
  }

  /** The pipeline has the level: whatever is made from it from now on has it too. */
  reached(): void {
    for (const go of this.waiting.splice(0)) go();
  }

  /** Resolves once the pipeline has the level a change is going to; null if it has it already. */
  atPipeline(): Promise<void> | null {
    return this.level === this.onScreen() ? null : new Promise((r) => this.waiting.push(r));
  }
}
