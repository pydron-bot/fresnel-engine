/**
 * Fresnel Engine — `inTurns` (`src/webgpu/core/inTurns.ts`):
 * shaders compiled all at once behind a loading screen, or a few at a time beside a running game.
 */

/** `run` for every item, at most `atOnce` of them under way. Rejects with the first that fails; no new one begins then. */
export async function inTurns<T>(items: readonly T[], atOnce: number, run: (item: T) => Promise<void>): Promise<void> {
  let next = 0, failed = false;
  const line = async (): Promise<void> => {
    while (next < items.length && !failed) {
      try {
        await run(items[next++]);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(items.length, Math.max(1, atOnce)) }, line));
}
