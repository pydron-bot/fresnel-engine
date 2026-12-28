/** Where the showcase site's Curbside keeps its saves; the game and the replay page read the same place. */
export const showcaseSaves = 'fresnel:curbside-city:';
/** What the game keeps settings and progress under together (`game.ts`). */
const GAME = 'fresnel-curbside-v5';

/** Where a map of somebody's own keeps its progress. A Test drive from Studio has a place apart: no played town's save is touched. */
export const customSaves = (id: string, testDrive: boolean): string => (testDrive ? 'testdrive:' : 'workshop:' + id + ':');

/** A Test drive starts the town from the beginning, so a job that was done before a change rings again. Settings stay. */
export function clearTestDrive(store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>): void {
  const prefix = showcaseSaves + customSaves('', true);
  let settings: unknown;
  try {
    settings = (JSON.parse(store.getItem(prefix + GAME) ?? 'null') as { data?: { settings?: unknown } } | null)?.data?.settings;
  } catch {
    // Damaged: it goes with the rest.
  }
  const old: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (key?.startsWith(prefix)) old.push(key);
  }
  for (const key of old) store.removeItem(key);
  if (settings) store.setItem(prefix + GAME, JSON.stringify({ v: 5, data: { settings } }));
}
