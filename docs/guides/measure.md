# Debug and measure

In Frame Lab slow the simulation without changing the display refresh. Notice which numbers change. In Render Lab keep the camera still while switching a single effect.

## Record one interval

Here `pipeline` is the active renderer. Create the tools once. Feed the same frame to both. The diagnostics call takes elapsed seconds first and wall clock milliseconds second.

```ts with=scene
import {
  DebugDiagnostics, EngineProfiler, ENGINE_VERSION,
} from 'fresnel-engine';

const panel = new EngineProfiler({ pipeline });
const report = new DebugDiagnostics({
  appName: 'Trail', version: ENGINE_VERSION, pipeline,
  getState: () => ({ tier: pipeline.tier }),
});
function record(seconds: number, ms: number) {
  panel.recordFrame(ms);
  report.recordFrame(seconds, ms);
  console.debug(pipeline.stats.draws);
}
```

Open the profiler with **F3**. Remove the per-frame log before measuring. At the end call `panel.dispose()` and `report.dispose()`.

## Interpret the numbers

`pipeline.stats` counts all passes, including shadows and reflections. Display interval includes waiting. CPU submission time does not include all GPU work. If timing queries are unavailable, report GPU time as unknown. Never derive it by subtracting CPU time from the frame interval.

Use `FrameProbe` to distinguish cold and warm frames, `BenchmarkRunner` to compare scenarios and `GameBenchmark` for a repeatable route. Give every comparison the same camera, resolution, backend and seed. Repeat an isolated spike before claiming a fix. Compare [the phone checks](phones.md).
