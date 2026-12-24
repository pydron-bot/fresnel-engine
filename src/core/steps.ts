/**
 * Work written once and done two ways: in one go behind a loading screen, or a piece at a time between the frames of a
 * running game. It is a generator that yields the name of each piece it has just done:
 *
 *   function* buildTown(map: TownMap): Steps<Town> {
 *     const roads = layRoads(map);
 *     yield 'roads';
 *     for (const block of map.blocks) { raise(block); yield 'houses'; }
 *     return { roads };
 *   }
 *   const town = allAtOnce(buildTown(map));                       // now
 *   const town = await inSteps(buildTown(map), (done) => rest(done));  // with a rest wherever `rest` returns one
 *
 * Nothing it makes is anyone's before it returns: a build given up between two pieces leaves nothing half done.
 */
export type Steps<T> = Generator<string, T, void>;

/** All of it now. */
export function allAtOnce<T>(steps: Steps<T>): T {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/** Told what was just done; returns what to wait for before the next piece, or nothing to go straight on. */
export type Rest = (done: string) => Promise<void> | void;

/**
 * A piece at a time: after each, `rest` is told what was done and may return a promise to wait for before the next.
 * Without `rest`, or where it returns nothing, the work goes straight on, in the same task.
 */
export async function inSteps<T>(steps: Steps<T>, rest?: Rest | null): Promise<T> {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
    const wait = rest?.(r.value);
    if (wait) await wait;
  }
}

/** The same steps, all of them called `name`: for a part whose own names say nothing outside it. */
export function* named<T>(name: string, steps: Steps<T>): Steps<T> {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
    yield name;
  }
}
