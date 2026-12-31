export interface FairChanceOptions {
  /** 0 to 1, each time one is wanted. Default `Math.random`; a seeded one keeps replays and shared games the same. */
  random?: () => number;
  /** After this many misses in a row the next one hits for certain (a "pity timer"; it adds hits). Default: none. */
  atMost?: number;
}

/** The average chance when the first try has `step`, the second twice that, and so on until it hits. */
function averageOf(step: number): number {
  let miss = 1, tries = 0;
  for (let n = 1; miss > 1e-12; n++) {
    const hit = Math.min(1, n * step);
    tries += n * miss * hit;
    miss *= 1 - hit;
  }
  return 1 / tries;
}

/** What each miss adds, so that hits are as many as `chance` says. */
export function fairStep(chance: number): number {
  if (!(chance > 0)) return 0;
  if (chance >= 1) return 1;
  let low = 0, high = chance;
  for (let i = 0; i < 48; i++) {
    const mid = (low + high) / 2;
    if (averageOf(mid) < chance) low = mid;
    else high = mid;
  }
  return high;
}

/**
 * Chance as people expect it. Each miss makes the next try likelier, each hit starts over, and over time there are as many
 * hits as the chance says. Long dry spells and long lucky ones are gone. One for each thing that is tried for: a critical
 * hit and a rare find don't share one.
 *
 * ```ts
 * const critical = new FairChance(0.25);
 * if (critical.roll()) damage *= 2;
 * ```
 */
export class FairChance {
  readonly chance: number;
  /** Misses since the last hit. Save it with the game, or loading again would start the count over. */
  misses = 0;
  private readonly step: number;
  private readonly random: () => number;
  private readonly atMost: number;

  constructor(chance: number, { random = Math.random, atMost = Infinity }: FairChanceOptions = {}) {
    this.chance = Math.min(1, Math.max(0, chance || 0));
    this.step = fairStep(this.chance);
    this.random = random;
    this.atMost = atMost;
  }

  /** The chance of the next try, 0 to 1. */
  get next(): number {
    if (this.chance > 0 && this.misses >= this.atMost) return 1;
    return Math.min(1, (this.misses + 1) * this.step);
  }

  roll(): boolean {
    const hit = this.random() < this.next;
    this.misses = hit ? 0 : this.misses + 1;
    return hit;
  }
}
