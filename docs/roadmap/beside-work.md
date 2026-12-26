# Long calculations beside the page

A town's distances, hills or coast can take half a second to work out. On the page that is half a second without a new picture. `BesideWork` does such a calculation in a worker, and on the page in small steps wherever there is no worker. The result is the same either way. It lives in `fresnel-engine/experimental` and may still change. Curbside uses it for [the next town](#curbsides-next-town).

## Use it

Write the calculation once, as `Steps`: a generator that yields wherever it could rest. It gets plain data and returns plain data and typed arrays.

```ts
import { inSteps, type Steps } from 'fresnel-engine';
import { BesideWork, serveBeside } from 'fresnel-engine/experimental';

// ---- jobs.ts: no three.js, no document
function* heightSteps({ size, bumps }: { size: number; bumps: number }): Steps<Float32Array> {
  const heights = new Float32Array(size * size);
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) heights[z * size + x] = Math.sin(x * bumps) * Math.cos(z * bumps);
    yield 'heights';
  }
  return heights;
}
const jobs = { heights: heightSteps };

// ---- worker.ts, which is nothing but this line
export const inTheWorker = () => serveBeside(jobs);

// ---- on the page
const work = new BesideWork<typeof jobs>(() => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }));
const nobodyWantsIt = new AbortController();

export async function hills(rest?: (done: string) => Promise<void> | void) {
  const input = { size: 512, bumps: 0.05 };
  const beside = await work.ask('heights', input, nobodyWantsIt.signal);
  return beside ?? (await inSteps(jobs.heights(input), rest));
}
```

Import the jobs from their own file on both sides, not from `fresnel-engine`: whatever a job imports is in the worker too. If it needs a function out of a module with three.js, move that function to a file of its own.

## What it promises

- **`ask` never waits for ever and never throws.** It gives `null` when the page has to do the work: no worker starts here, it broke, it said nothing for `patience` (4 s), or the signal says stop. After a failure of the worker itself it isn't tried again. A job that throws only counts for itself: the page tries it and shows the error.
- **A slow worker isn't given up.** It says that it is there while it works. A job must yield now and then for that.
- **Stopping stops.** After `abort` the worker drops the job at its next rest, within about 0.1 s.
- **Results are handed over.** Every typed array in a result changes hands without a copy. The input is copied, so send only what the job needs.
- **One worker for all jobs**, started by the first and let go after 20 s without work (`idle`).
- **No shared memory**, so no COOP or COEP headers. It works from GitHub Pages, offline and installed.

`work.done` says how often each job was done beside the page and the worker's own time.

## Curbside's next town

[`town/plain.ts`](../../examples/curbside-city/town/plain.ts) has two jobs. `land`: distances to coast and beach, hills and their texture, paving. `sea`: depth, shelter, foam round piles, calm water under bridges. The game asks for `land` as soon as it has the map file and for `sea` once the bridges are planned, and does other things until it needs them. `tests/curbsideTownWorker.test.ts` runs the real worker file in a thread and compares every byte with the page's, in all seven places.
