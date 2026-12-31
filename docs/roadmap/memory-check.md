# Leaving a world

A long drive can leave a town in memory even when its streets have disappeared. Run these from a checkout with the project dependencies and Chromium installed.

```sh
node_modules/.bin/vite build
npm run test:memory
```

Use one row of the browser suite locally by adding the renderer and part. The six rows share the built site and can run independently. Keep a single drive together so the same tab crosses both boundaries.

```sh
npm run test:memory -- webgl towns
npm run test:memory -- webgpu towns
npm run test:memory -- webgl labs
npm run test:memory -- webgpu labs
npm run test:memory -- webgl scans
npm run test:memory -- webgpu scans
```

For a single feature, try `npm run test:memory -- webgl vehicles`. Set `TRACE_ROAD=1` to see the loader's progress through the drive. The four heap reader tests also run separately with `node scripts/memory/heap.test.mjs`.

## What fails the check

Each discarded world has a small set of named objects. The check puts a marker on each and remembers it through a weak reference. It discards console history and asks Chromium to collect garbage twice after the old world has retired. **Any marked object still reachable fails the check.** The second limit catches unmarked allocations. The sum of `usedSize` and `backingStorageSize` from `Runtime.getHeapUsage` may be at most 1.20 times the sum for that destination loaded fresh. The two figures in the log are in MiB. They cover the page's V8 heap and backing stores, including array buffers. They exclude dedicated GPU memory and other processes.

* **Towns** opens Port Sterling and Palmera separately to measure them cold. A third tab opens City. For each leg the car starts in its lane just before the handover and drives under throttle. The test clears nearby traffic from the lane and steers back to its center each frame, preserving the speed from the driving simulation. This avoids drifting off course on a slow software renderer. The game prepares the destination, crosses and frees the old place. The probe checks both crossing records and marks the old city model, scene and pipeline. Both cold and arriving players go to the same spawn point and release the preview of the next place before measurement.
* **Reset** uses the sky lab's real pipeline. It switches from a registered Phone world to Low and back to a fresh Phone world. The caller frees the retired roots returned by `resetWorld` and the old scene, including prewarmed objects. The test watches the old scenes and cameras.
* **Labs** includes reset, plus six changes and returns. They cover a vehicle and its lineup, two cottage seeds, a diner and a motel, two physics solvers, two ages of a grove and the road between Port Sterling and Test Lake. **Scans** imports the garden as a file, then restores the built-in garden. Each case waits for the new content, checks the canvas backend and compares the last state with its own initial state.

## Reading a failure

For a retained object, follow the printed path from the heap root to the marker. It is the first path that proved the object live. Fixing one can uncover another on the next run. A closure's context includes references used by sibling functions. V8 describes a WeakMap value through two conditional edges. The reader waits for both endpoints and preserves the first discovery tree. A key reached only through a retained value cannot then explain that value. Unnamed internal ephemerons supply no endpoint evidence and are ignored. A weak reference alone cannot make its target live.

If only the byte limit fails there may be no old object to trace. Compare the two parts of the reading. More backing store suggests arrays or buffers. A larger JS heap can also include code compiled by the visit. Reproduce the same case alone before drawing conclusions. Software graphics timings are useful for scheduling checks, not estimates of phone performance.

Two releases of resources matter in these examples. The vehicle page disposes the departing meshes and the two shared geometries before reusing the materials. The room builder clears parent links so a cached light cannot keep a discarded room alive.
