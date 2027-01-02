/**
 * Fresnel Engine — `inTurns` (`src/webgpu/core/inTurns.ts`):
 * shaders compiled all at once behind a loading screen, or a few at a time beside a running game.
 */

export interface Turns {
  /** How many at a time (default: all). */
  atOnce?: number;
  /** Asked before each one: false, and the rest isn't begun (what they are for was let go). */
  wanted?(): boolean;
}

/** `run` for every item, as `turns` says. Rejects with the first that fails, or as it is no longer wanted; no new one begins then. */
export async function inTurns<T>(items: readonly T[], turns: Turns, run: (item: T) => Promise<void>): Promise<void> {
  let next = 0, failed = false;
  const line = async (): Promise<void> => {
    while (next < items.length && !failed) {
      try {
        if (turns.wanted?.() === false) throw new Error('No longer wanted.');
        await run(items[next++]);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(items.length, Math.max(1, turns.atOnce ?? Infinity)) }, line));
}
