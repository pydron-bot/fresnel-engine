# Leaving a world

A long drive can leave a town in memory even when its streets have disappeared. Run these from a checkout with the project dependencies and Chromium installed.

```sh
node_modules/.bin/vite build
npm run test:memory
```

Use one row of the browser suite locally by adding the renderer and part. The eight rows share the built site and can run independently. Keep a single drive together so the same tab crosses both boundaries.

```sh
npm run test:memory -- webgl towns
npm run test:memory -- webgpu towns
npm run test:memory -- webgl labs
npm run test:memory -- webgpu labs
npm run test:memory -- webgl scans
npm run test:memory -- webgpu scans
```

For a single feature, try `npm run test:memory -- webgl vehicles`. Set `TRACE_ROAD=1` to see the loader's progress through the drive. The heap and texture tests also run separately with `node scripts/memory/heap.test.mjs`.

## What fails the check

Each discarded world has a small set of named objects. The check puts a marker on each and remembers it through a weak reference. It discards console history and asks Chromium to collect garbage twice after the old world has retired. **Any marked object still reachable fails the check.** The second limit catches unmarked allocations. The sum of `usedSize` and `backingStorageSize` from `Runtime.getHeapUsage` may be at most 1.20 times the sum for that destination loaded fresh. The two figures in the log are in MiB. They cover the page's V8 heap and backing stores, including array buffers. They exclude dedicated GPU memory and other processes.

* **Towns** opens Port Sterling and Palmera separately to measure them cold. A third tab opens City. For each leg the car starts in its lane just before the handover and drives under throttle. The test clears nearby traffic from the lane and steers back to its center each frame, preserving the speed from the driving simulation. This avoids drifting off course on a slow software renderer. The game prepares the destination, crosses and frees the old place. The probe checks both crossing records and marks the old city model, scene and pipeline. Both cold and arriving players go to the same spawn point and release the preview of the next place before measurement.
* **Reset** uses the sky lab's real pipeline. It switches from a registered Phone world to Low and back to a fresh Phone world. The caller frees the retired roots returned by `resetWorld` and the old scene, including prewarmed objects. The test watches the old scenes and cameras.
* **Labs** includes reset, plus six changes and returns. They cover a vehicle and its lineup, two cottage seeds, a diner and a motel, two physics solvers, two ages of a grove and the road between Port Sterling and Test Lake. **Scans** imports the garden as a file, then restores the built-in garden. Each case waits for the new content, checks the canvas backend and compares the last state with its own initial state.

## Reading a failure

For a retained object, follow the printed path from the heap root to the marker. It is the first path that proved the object live. Fixing one can uncover another on the next run. A closure's context includes references used by sibling functions. V8 describes a WeakMap value through two conditional edges. The reader waits for both endpoints and preserves the first discovery tree. A key reached only through a retained value cannot then explain that value. Unnamed internal ephemerons supply no endpoint evidence and are ignored. A weak reference alone cannot make its target live.

If only the byte limit fails there may be no old object to trace. Compare the two parts of the reading. More backing store suggests arrays or buffers. A larger JS heap can also include code compiled by the visit. Reproduce the same case alone before drawing conclusions. Software graphics timings are useful for scheduling checks, not estimates of phone performance.

Two releases of resources matter in these examples. The vehicle page disposes the departing meshes and the two shared geometries before reusing the materials. The room builder clears parent links so a cached light cannot keep a discarded room alive.

## A phone that holds one town at a time

Run these on the same built site. They are separate WebGPU rows. They use mobile Chromium with an 852 × 393 touch viewport and an iPhone user agent. The browser returns `undefined` for `navigator.deviceMemory`. The game itself must choose Phone. All waits during replacement run in Node because closing a town cancels the page's timers.

```sh
npm run test:memory -- webgpu onebyone
npm run test:memory -- webgpu killed
node scripts/memory/retain-old.mjs
```

**onebyone** measures Port Sterling, Palmera and City individually in fresh browser contexts. The City tab then drives to Port Sterling, Palmera, Port Sterling and back to the City. A map change in the address bar is expected. A document reload or a second town prepared alongside the first fails the run.

Every sample requests garbage collection and sums the live V8 heap, backing stores, and WebGPU textures and buffers. Texture accounting uses the requested format, block dimensions, mip chain, layers and sample count. A destroyed resource leaves the count once, as does one reclaimed without explicit destruction. This measures allocations requested by the game. Browser surfaces, driver overhead, physical compression, allocator padding and short spikes between samples are outside the measurement. Compare each leg's highest sample with the larger of its two cold towns. The peak must stay below 115%. Each leg needs a sample during replacement, and in the last of these the town that was left must be gone: a weak reference to its scene and its city finds nothing.

**killed** first confirms a saved drive, navigates away normally and opens the game by address in the same tab without `play=1`. It must show the title without a recovery notice. Reusing the tab tests both session and local storage after the browser finishes dispatching page events.

Then it crashes a renderer during play in the City, just after the URL changes to Port Sterling and late enough that the replacement session exists. Each time a new tab in the same browser context opens the current URL without the play shortcut. It must resume in the expected town with the recovery notice. After a fresh snapshot, a second crash within 150 seconds must open the title without the notice. See [City recovery](phone-recovery/resumed-play.png) and [Port Sterling recovery](phone-recovery/resumed-departure.png). Set `ROADMAP_SHOTS` to a directory to capture each recovery.

**retain-old** is a separate negative control. It makes a private build under `node_modules` where the previous town stays referenced across the wait in `replace()`. Only a rejection by the peak limit counts as success. This leaves the normal site build and game source alone. These checks exercise browser behavior under software rendering. Physical iPhone memory pressure still needs device testing.
