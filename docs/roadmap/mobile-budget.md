# Adaptive scene detail on phones

Use [MobileDetailBudget](../../src/experimental/mobileBudget.ts) to select a cheaper set of scene details when frame times stay high. The game chooses the profiles. The controller tracks wall-clock frame intervals and returns a profile for the game to apply. It has no rendering dependency.

The existing GPU governor can still control resolution and post-processing. Assign each setting to one controller. Keep simulation, collision, network ticks, input, weather and game rules independent of the active rendering profile.

## Use it in a render loop

Order profiles from richest to least expensive. This example trims the visible rain pool and the radius of high-detail vegetation. The game can read these values on every frame or check for changes by identity.

```ts
import { MobileDetailBudget } from 'fresnel-engine/experimental';

const budget = new MobileDetailBudget([
  { rainDensity: 1, treeRadius: 32 },
  { rainDensity: 0.7, treeRadius: 25 },
  { rainDensity: 0.45, treeRadius: 18 },
] as const);

let last: number | undefined;
function suspend() {
  budget.pause();
  last = undefined;
}
document.addEventListener('visibilitychange', suspend);

// Call once per rendered frame with a monotonic timestamp in milliseconds.
function detailForFrame(now: number, menuOpen: boolean) {
  if (menuOpen || document.hidden) {
    suspend();
  } else {
    if (last !== undefined) budget.sample(now - last);
    last = now;
  }
  return budget.current;
}

// When changing scenes or presets
function resetDetail() {
  last = undefined;
  budget.reset();
}
```

Use the returned `rainDensity` with `WeatherSystem.setDensity`. Set the threshold for drawing detailed trees with `treeRadius` while leaving tree positions and collisions unchanged. Remove the visibility listener on teardown.

## Timing and transitions

All timing options are in milliseconds. The constructor accepts two to 32 profiles and an optional settings object. Keep the supplied profile objects immutable.

| Option | Default | Effect |
| --- | ---: | --- |
| `highMs` | 24 | Smoothed interval above this value starts a reduction streak |
| `pressureMs` | 750 | Continuous pressure to reduce one level |
| `lowMs` | 18 | Smoothed interval below this value starts a restoration streak |
| `recoveryMs` | 3000 | Continuous headroom to restore one level |
| `cooldownMs` | 750 | Active hold time after either change, before any new streak |
| `relapseMs` | 0 | A restoration taken back within this time doubles the headroom asked for before the next, up to 8 times, and that next one is watched without the cooldown. The wait is then the headroom gathered: each ms without it takes 4 off, and a pause none. 0 keeps the wait the same and unbroken |
| `windowFrames` | 240 | Number of recent intervals retained for percentiles, from 1 to 4096 |

For a game intentionally capped at 30 Hz, choose thresholds above the expected 33.3 ms interval, for example `{ highMs: 41, lowMs: 35 }`. The defaults assume a 60 Hz target. Values between the two thresholds clear both streaks. Each sample advances the timers by at most 60 ms to limit the influence of a stall.

`sample(frameMs)` uses an exponential average with a weight of 0.1 on each new interval. Input to this average is capped at 2.5 times `highMs`. If a loop already filters its intervals, pass `sample(frameMs, smoothedMs)` instead. Use the raw start-to-start interval for the first argument. A scaled simulation step or delayed GPU measurement would give misleading results.

Nonpositive or nonfinite samples, invalid supplied averages and gaps over 1000 ms increment `skipped` and interrupt the streak. Call `pause()` for known pauses, even brief ones. Pause clears the controller's filter and streaks while holding the level, cooldown and history. With `relapseMs` the headroom gathered so far is held too. Call `reset()` to restore level zero and clear the entire session.

## Read a report

Read `budget.stats` on demand. Each snapshot includes the level, time per level in `levelMs`, accepted and skipped sample counts, active milliseconds, hitches over 50 ms, reduction and restoration counts, smoothed frame time and pending timers. The interval that triggers a change is charged to the previous level.

`stats.window` is null until the first accepted interval. It then contains the engine's [FrameSummary](../../src/core/frameStats.ts), including raw p50, p95 and p99 intervals in milliseconds and average FPS. Samples occupy a fixed ring buffer. Only requesting a report copies and sorts them. Long-session counters keep advancing when old samples leave the ring. Wall-clock frame intervals alone cannot distinguish CPU, GPU, frame pacing or thermal causes.

## Verify in the showcase

- In **Fresnel Bay**, open `?tier=phone&stop=handling&detailBudget=1`. The phone and low presets can opt in. Keep Adaptive enabled. Read `window.__fresnel.stats().mobileBudget` in a console or inspect the existing capture report. Under pressure, rain density moves from 100% to 70% to 45%, detailed tree radius falls from 32 m to 25 m to 18 m and live reflection captures receive longer gaps. A capture already in progress finishes. Disabling Adaptive resets the profile. Benchmark runs skip the controller.
- In **Curbside**, use `?play=1&tier=phone&view=chase&roadmap=1&seed=1234`. Read `window.curbsideDemo.mobileBudget` and `window.curbsideDemo.phoneWeatherBudget`. Switching overhead restores the tier defaults and clears the low-view history. The [driving guide](curbside-drive.md) lists all ranges and opt-outs.

Run `npx vitest run tests/mobileBudget.test.ts tests/curbsideDrive.test.ts`. The synthetic hour alternates five seconds at 40 ms with fifteen seconds at 15 ms. It checks 202,500 frames, 360 reductions, 360 restorations and a final 240-sample window. Local Chromium checks with artificially delayed callbacks exercised both Bay reductions, the Adaptive switch and Curbside's reduced weather profile on WebGPU and WebGL 2. Device frame rates and thermal behavior still require real hardware.
