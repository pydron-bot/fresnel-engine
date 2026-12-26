/**
 * Do `parts` in order: all of them now, or with `rest()` awaited after each. A town that is left has a few dozen things
 * to let go of, and the GPU frees what it is told to at once, in the frame of the town just arrived in.
 */
export function letGoOf(parts: readonly (() => unknown)[], rest?: () => Promise<unknown>): Promise<void> | void {
  if (!rest) {
    for (const part of parts) part();
    return;
  }
  return (async () => {
    for (const part of parts) {
      part();
      await rest();
    }
  })();
}
