# Debug and measure · integration notes

[Current guide](../guides/measure.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

## 9. UI and tools

> **7.0 Split Note:** `EngineProfiler`, `DebugDiagnostics`, `TouchControls`, `BenchmarkRunner`, and `FirstPersonViewModelRig` stay in core; `MinimapRadar` and `WorldMapOverlay` move to **`fresnel-engine/urban`** in 7.0. See [`docs/SPLIT_7_0.md`](.././SPLIT_7_0.md).

```ts
const radar = new MinimapRadar(graph, { size: 164, worldRadius: 110 });
document.body.appendChild(radar.canvas);
radar.render({ playerX: player.x, playerZ: player.z, playerYaw: player.yaw, blips: [{ x: 10, z: 4, color: '#ff4d4d' }] });

const profiler = new EngineProfiler({ pipeline, sky }); // F3 / ` toggles it
profiler.recordFrame(emaMs);

const diag = new DebugDiagnostics({ appName: 'My Game', version: ENGINE_VERSION, pipeline, getState: () => ({ tier: pipeline.tier }) });
diag.recordFrame(1 / 60, emaMs);

const bench = new BenchmarkRunner(ENGINE_VERSION);
bench.start(
  (['phone', 'medium', 'high'] as const).map((t) => ({ id: t, label: t, setup: () => pipeline.setQuality(t) })),
  { onComplete: (report) => console.table(report.rows) },
);
// Each frame while running: bench.recordFrame(frameMs, pipeline.stats.draws)
```

| Tool | What it does |
| --- | --- |
| `MinimapRadar` | Canvas 2D radar, heading-up by default. Roads (and lakes and rivers, given `water` outlines) are drawn once into a cached canvas; route, blips and a search circle are drawn on top. |
| `WorldMapOverlay` | Full-screen map with districts, roads, markers, click-to-waypoint and fast travel. |
| `TouchControls` | Virtual stick and action buttons (§3.5). |
| `VirtualController`, `ActionInput` | The full virtual-controller system: floating sticks, point-to-steer, pedal pad, per-device bindings, tuning (§3.5). |
| `EngineProfiler` | F3 (or `` ` ``) overlay: frame-time sparkline, FPS, draws and triangles from `pipeline.stats`, GPU memory, a photo-mode DoF toggle, and PNG capture (`captureSnapshot`). |
| `DebugDiagnostics` | Collects console errors and frame p50/p95, and produces a clipboard or downloadable report: backend, device limits, draws, your `getState()`. With a `GamePipeline` it reads the raw frame intervals from `pipeline.perf` and also reports hitches (> 50 / 250 / 1000 ms) and pipelines compiled since start and after warm-up, with the worst hitches attributed (§11.3), and what was found of the textures the lighting depends on (§11.7). Give it `where: () => ({ map, x, z, … })` and the report and the saved session also say where: the place of each long frame, and the 64 m squares of the map with the most time in slow frames (over 40 ms). On touch it lists the presses on the display's `onTap` buttons and on the menu controls that lost most, why some did nothing, and where near misses fell. `copyReport()` and `saveSession()` say what became of them, so a game can offer both in its own settings: call them straight from a `click` (`needsClick` on a `SettingsSheet` action), the only event a phone opens the clipboard and the share sheet for. Nothing is sent anywhere. |
| `GameBenchmark` | **Benchmark mode** for games: scripted scenarios, warm-up / prewarm, hitches with attribution, pipelines compiled after warm-up, post rebuilds; overlay, report, `?bench` (§11.3). |
| `BenchmarkRunner` | Legacy frame-time runner: warm-up plus measurement per scenario. Reports avg/1% low FPS, p50/p95/max ms and average draws, formatted by `formatBenchmarkTable`. |

The TSL library has its own `Diagnostics` and preset `BenchmarkRunner`, which Render Lab uses with `?diag` and
`?bench`: a renderer-settings sweep over Render Lab's scene with GPU pass timings, specific to that demo. All three
measuring tools share the statistics in `core/frameStats` (percentiles, histograms, hitch buckets); use `GameBenchmark`
to find stutters in a game.
