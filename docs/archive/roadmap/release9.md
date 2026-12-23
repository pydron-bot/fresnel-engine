# Fresnel 9.0 release candidate 19

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

[RC19 · Patrols and explosions](../../roadmap/curbside.md)

[RC18.2 · Sound, Settings and Blender cars](../../roadmap/curbside.md)

[RC18.1 · Distance transitions](../../roadmap/curbside.md)

[RC18 · Park gardens and breakable storefronts](../../roadmap/curbside.md)

[RC17 · Street windows](../../roadmap/curbside.md)

[RC16 · Wind in the canopy](../../roadmap/curbside.md)

[RC15 · Portable Studio worlds](../../roadmap/studio-worlds.md#whole-world-files)

[RC14 · Eight-car garage](../../roadmap/curbside.md)

[RC13 · Street materials](../../roadmap/curbside.md)

[RC12 · Street lighting](../../roadmap/curbside.md)

[RC11 · Phone frame pacing](../../roadmap/curbside.md)

[RC9–10 · Curbside Street Detail and road lighting](../../roadmap/curbside.md) · [RC8 · Studio Worlds](../../roadmap/studio-worlds.md) · [RC5–7 · Clouds and local weather](../../roadmap/stormFront.md)

[9.0 RC4 · Shared playback, mobile detail and recovery](../../roadmap/playback.md)

[9.0 RC3 · Curbside After Hours](../../roadmap/curbside.md)

[9.0 RC2 · TETHER orbital deployment](../../roadmap/tether.md)

[Open the scene gallery](https://deeek.org/fresnel-engine/#field-guide) · [All milestones](https://deeek.org/fresnel-engine/#milestones) · [Developer guide](../../GUIDE.md) · [Studio handbook](../../../tools/editor/README.md)

The release builds on 8.14–8.23 with shared playback, cloud and weather systems, game integration and tiled editing. The gallery uses still frames captured from the engine on High. Choose a thumbnail, then **Launch scene** for live rendering using the current device tier. **How it works** opens its implementation guide. The gallery downloads previews without starting a renderer for every thumbnail.

## A phone walkthrough

1. In [Amber Reach](https://deeek.org/fresnel-engine/stream-lab/index.html), open the tile map and jump 4,096 km. Check the tile count while the new terrain appears. In [Moonrise](https://deeek.org/fresnel-engine/bay/index.html?stop=moon), drag around the sailboat and change the hour.
2. Open [Recovery](https://deeek.org/fresnel-engine/bay/index.html?stop=recover). Replay at half speed, then compare a diagonal shove with the original Step response. On level ground Recovery held 116 of 128 simulated trials. Six fell and six were unstable. The [sweep](../../roadmap/step17.md) describes the conditions.
3. Select a button in [Call station](https://deeek.org/fresnel-engine/bay/index.html?stop=reach). At the [crossing](https://deeek.org/fresnel-engine/bay/index.html?stop=crowd), close the shortcut when occupied. The pedestrians should wait or go around the planters.
4. Launch [Wet handling](https://deeek.org/fresnel-engine/bay/index.html?stop=handling) for the driving course. Run the [road comparisons](../../roadmap/frame23.md) separately. Enable **FPS and CPU/GPU time** under Options for a live counter. GPU time is available only when the renderer supplies timestamp results.
5. Try [Studio Signals](https://deeek.org/fresnel-engine/studio/index.html?sample=signals). Play the gate sequence, stop, change a wait and apply the shader. The [Relay Lab](https://deeek.org/fresnel-engine/sync-lab/index.html) lets you test delay and reconnect entirely within a browser.

6. Take the [pickup](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&vehicle=pickup&seed=17&hour=16.5) through Glass Heights. Brake, turn, then orbit to inspect the cab and wheel arches. Try the [police SUV on wet streets](https://deeek.org/fresnel-engine/curbside-city/index.html?detail=1&sport=1&vehicle=police_suv&hour=22&rain=1) in chase and overhead. Use the [RC11–14 comparisons](https://deeek.org/fresnel-engine/#milestones) for frame pacing and material tests.

## Integrating the candidate

Use Node 24. From the repository run `npm ci`, `npm run build` and `npm run test:package`. To test another project, run `npm pack` and install the resulting tarball there with matching Three.js r186 and its types. The [packaging guide](../../roadmap/packaging9.md) covers module resolution. The candidate is distributed here through source and the showcase. Pin the revision when using preview APIs.

The character kit owns `createReachLayer` and `createBalanceTrial`. If you tried the 8.18 development snapshot, update the reach import to `fresnel-engine/characters`. Use `fresnel-engine/urban` for `CrowdNavigation`. The experimental entry point includes `WheelDynamics`, `WorldLod`, `FrameWindow`, `createBayAuthority`, `moonDirection` and graph helpers.

```ts
import { createBalanceTrial } from 'fresnel-engine/characters';
import { canonicalGraph, starterGraph } from 'fresnel-engine/experimental';

const trial = createBalanceTrial('recover', 32, Math.PI / 2);
for (let tick = 0; tick < 180; tick++) trial.update(1 / 60);
const { status, stepLateral, assistJ } = trial.report();
const gate = canonicalGraph(starterGraph());
console.log(status, stepLateral, assistJ, gate.color);
```

The [compiled examples](../../../tests/docs/release9.ts) also exercise steering, wheel loads, movement limits, timings and lighting. Run `npm test -- tests/release9.test.ts tests/docsSnippets.test.ts` to check them.

## Priorities before 9.0

1. **Protect player input and saved work.** Test two-thumb input while loading and during long drives. For Studio, test world transfer between physical devices and conflict recovery after a mobile browser suspends a tab.
2. **Qualify frame times on hardware.** Compare the same Curbside route with Street Detail off and on, then rain and storms. Log CPU, GPU where available, frame-time percentiles, memory and temperature-related slowdown over a 15-minute drive. Repeat in TETHER and a streamed Studio world. Set defaults from measurements.
3. **Connect the editor and runtime.** Stream asset references, colliders, animation and play rules together. Test a GLB-heavy level, navigation across seams, device loss and repeated load and unload cycles.
4. **Expand simulation coverage.** Prioritize repeated pushes and uneven terrain for balance recovery, then contacts and failure propagation for destruction. Exercise replication between two physical devices before widening access.

## Roadmap status by project

These are the demonstrated capabilities and the remaining work against the [original plan](FRESNEL_ENGINE_ROADMAP.md). Some features are scoped to the supplied examples. General production readiness remains open.

| Project | Working example or check | Remaining work |
|---|---|---|
| 01 · Serialization | [Portable projects](01-progress.md), prefabs and validated scene imports | Check future component migrations against saved projects. |
| 02 · Profiler | [Adaptive detail](../../roadmap/mobile-budget.md), [dry and wet runs](../../roadmap/frame23.md), frame timing export and delayed GPU samples | Measure overhead, sustained performance and thermal drift on physical devices. |
| 03 · Assets | [GLB catalog](../../roadmap/assets.md), generated terrain budgets and [reproducible Blender kits](../../roadmap/curbside.md) | Automate offline model and texture derivatives for imported assets. |
| 04 · Editor | [Studio](../../roadmap/studio8.md), [tiled editing](../../roadmap/studio-worlds.md), undo, streamed play, 256-tile stress test, [world archives and conflict recovery](../../roadmap/studio-worlds.md#whole-world-files) | Imported models, per-tile conflict resolution and play rules in tiled worlds. |
| 05 · Physics inspection | [Contact snapshots and collider edits](05-progress.md) | Dynamic body contacts and rounded collider handles. |
| 06 · Streaming | [Amber Reach](../../roadmap/stream21.md) caps geometry and rebases the origin. [Cell streaming](../../roadmap/streaming.md) covers asynchronous work. | Profile full GPU memory, dense cells and disk-backed content under load. |
| 07 · Destruction | [Breakable gate](../../roadmap/rigid8.md), wall breaches and [pooled Blender fragments](../../roadmap/curbside.md) | General support graphs and authoring arbitrary fracture meshes. |
| 08 · Animation | [Call station](../../roadmap/reach18.md) combines locomotion and a masked upper-body layer | General directional blend spaces and retargeting to other rigs. |
| 09 · Materials | [Signals](../../roadmap/studio20.md) edits typed graphs and checks candidates on the selected mesh | Check additional passes, full-project loads, device loss and texture catalog integration. |
| 10 · Navigation | [Dynamic crossing](../../roadmap/crowd19.md) with clearance and replanning | Baked polygon meshes, cross-cell paths and narrow corridor deadlocks. |
| 11 · IK | [Hand contact](../../roadmap/reach18.md), [side steps](../../roadmap/step17.md) and [fall recovery](../../roadmap/fall.md) | More rigs, uneven ground and repeated pushes. Rising after the large fall still uses assistance by default. |
| 12 · Vehicles | [Sport driving](../../roadmap/curbside-drive.md), [four-wheel course](../../roadmap/driving16.md) with mixed grip, suspension and dents | Handling calibration across vehicle classes and devices. |
| 13 · Weather | [Surface rain](../../roadmap/rain.md), cloud formations, [wind, snow and tornadoes](../../roadmap/stormFront.md) in game | Calibrate local effects and repeat the Curbside third-person test on hardware. |
| 14 · Replication | [Loss and recovery trials](../../roadmap/replication-trials.md), [delta baselines](../../roadmap/networking.md) and [constrained development relay](../../roadmap/sync22.md) | Two-device latency and bandwidth trials. Public operation needs authenticated transport and broader server simulation. |

## Reproduce the release checks

Run `npm run verify` for the TypeScript projects, tests, relay checks, library, packed consumer and showcase build. The browser commands below require Playwright Chromium. The rendering checks use a graphical session with Vulkan. Use `xvfb-run -a` on a headless Linux host with that support.

```sh
npm run test:showcase
npm run test:studio-worlds
npm run test:studio-portability
xvfb-run -a npm run test:studio-portability -- --webgpu
xvfb-run -a npm run test:studio-worlds -- --webgpu
xvfb-run -a npm run test:curbside:detail
xvfb-run -a npm run test:curbside:detail -- --webgl
npm run test:tour -- --phone
npm run test:tour -- --webgl
npm run test:roads
npm run test:roads -- --webgl
node examples/stream-lab/smoke.mjs
node tools/editor/signals-smoke.mjs --webgpu
node tools/editor/signals-smoke.mjs --vulkan
```

For physical qualification, repeat the [Bay checklist](../../roadmap/bay.md) on a phone and gaming laptop, including rotation, suspension, recovery and sustained use. Compare the [game weather route](../../roadmap/games.md#compare-phone-rendering) separately. Record the version, device, browser, tier, backend and resolution with each capture. A resized Chromium viewport tests layout and renderer paths. It cannot reproduce iOS browser scheduling or thermal throttling.
