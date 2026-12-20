# Road tests and frame pacing

Open [Dry road](https://deeek.org/fresnel-engine/bay/index.html?benchmark=dry) or [Wet road](https://deeek.org/fresnel-engine/bay/index.html?benchmark=wet) in the same orientation on the same device. The third-person route runs in **Fresnel Bay**. It isolates the effect of weather in that scene. Use the [Curbside comparison](games.md#compare-phone-rendering) to investigate the game itself.

Both runs start in the eastbound lane at 17:00, hold quality fixed, simulate at 60 ticks per second, warm up for 90 frames, then record 600 frame intervals. The vehicle follows the same speed controller with identical dry traction on both runs. Rain changes from 0% to 85%. The wet handling course is a separate interactive test with different physics. Tapping, hiding, resizing the drawing buffer or pressing a key interrupts the run.

After the automatic stop, open **Options** if needed. Tap **Dry road** or **Wet road** to repeat. The latest four summaries on this release stay in local storage when available. **Save timings** exports the completed summary and raw intervals. Results include these measurements.

* FPS uses total frames divided by elapsed wall time. The slowest 60 frames use a sliding window of consecutive intervals.
* Frame p95 and the count of intervals over 50 ms expose stutters hidden by an average.
* CPU p95 covers main-thread work through render submission and any synchronous waits. It excludes time between callbacks.
* GPU p95 uses positive renderer timestamp results that resolved in the sample window. These can arrive late and can cover multiple passes. The JSON includes both sample counts. Missing GPU timing appears as **N/A**. Never add CPU and GPU times together.

On Phone and Low with adaptive quality enabled in ordinary play, a pressured renderer waits an extra four frames per quality reduction level between live reflection captures, up to 24 frames. A cube already in progress finishes before the delay. Benchmarks keep the governor off.

## Use the measurement window

```ts
import { FrameWindow } from 'fresnel-engine/experimental';

const work = new FrameWindow(3);
work.submission(5);
work.submission(8);
work.submission(6);
work.resolved(9); // a timestamp result arrived asynchronously
console.log(work.report([16, 17, 52]));
```

Use a new window for each run. The default holds 600 samples per channel. Within the repository, run `npm run build:demo` then `node scripts/bay-road-test.mjs` in a graphical environment. Add `--webgl` for the fallback. The check compares end positions and exercises cancellation without enforcing a hardware-specific frame rate.

For device qualification, repeat in alternating order on a cool device and after sustained use. Record hardware, browser, orientation, actual backend, resolution and tier. Compare runs with matching settings.
