# Fresnel Bay for 9.0 RC1

[Explore the waterfront](https://deeek.org/fresnel-engine/bay/index.html) · [Edit the district](https://deeek.org/fresnel-engine/studio/index.html?sample=bay) · [Compare performance](https://deeek.org/fresnel-engine/bay/index.html?benchmark=1)

Bay brings rendering, simulation and authoring together in one district. The [roadmap lab](https://deeek.org/fresnel-engine/features/roadmap/index.html) still exposes individual systems for debugging. The [milestone log](../archive/roadmap/ENGINE_ROADMAP_PROGRESS.md) tracks the 14 projects and their remaining work.

## Live frame timing

Open **Options → FPS and CPU/GPU time** or [start in the cockpit with the counter](https://deeek.org/fresnel-engine/bay/index.html?stop=cockpit&fps=1). The counter is off by default. The switch saves your preference locally when storage is available. Use `fps=1` or `fps=0` to override the preference on a link. The display refreshes roughly every half second.

- **FPS** counts frames per second of wall time, including waits between frames.
- **CPU** measures average main-thread milliseconds from the start of the animation callback through render submission. It includes simulation, scene updates and any synchronous waits during submission.
- **GPU** measures average milliseconds for completed render-pass timestamp results. Results arrive asynchronously and can cover fewer frames. **N/A** means no valid result arrived in this window. Some browsers and devices do not expose timing queries. CPU and GPU work can overlap, so adding the numbers will not give the frame interval.

The exported Bay capture includes `frameMeter` when a reading is available. To reuse the meter, create the game pipeline with `renderer: { trackTimestamp: true }` and keep its timer enabled for adaptive quality. The pipeline already polls the timer after rendering.

```ts
import { FrameMeter } from 'fresnel-engine/experimental';

const meter = new FrameMeter();
const timer = pipeline.gpuTimer;
if (timer) timer.onSample = (ms) => meter.recordGpu(ms);

function frame(dt: number) {
  const start = performance.now();
  updateWorld(dt);
  pipeline.render(dt);
  if (meter.record(start, performance.now())) console.log(meter.reading);
}
```

On visibility changes call `meter.reset()` to exclude time spent in the background. When removing the display, detach the callback by setting `timer.onSample = null` and call `timer.setEnabled(false)` only when no other consumer needs timestamps.

## Try the milestones

The [showcase](https://deeek.org/fresnel-engine/#milestones) links to each example. The [compiled TypeScript sample](../../tests/docs/milestones8.ts) shows how to combine exported features in your own project.

| Version | What to open | What to check |
|---|---|---|
| 9.0 RC1 | [Engine showcase and package checks](release9.md) | Explore seven scenes from rendered previews and test the packed library with strict NodeNext and Bundler imports. |
| 8.23 | [Road performance](frame23.md) | Compare dry and wet chase-camera runs with CPU and GPU percentiles, hitches and the slowest 60 frames. |
| 8.22 | [Relay Lab](sync22.md) | Compare predicted and accepted motion through delay, a large jump and a dropped connection. |
| 8.21 | [Amber Reach](stream21.md) | Fly over a streamed landscape, inspect the tile budget and jump 4,096 km to test relocation. |
| 8.20 | [Studio signals](studio20.md) | Edit material graphs and time a gate sequence with waits and actions, then play the result. |
| 8.19 | [East Quay crossing](crowd19.md) | Open or close the shortcut to reroute pedestrians around planters and each other. |
| 8.18 | [Walk, turn and reach](reach18.md) | Blend a walking approach with a targeted hand press at three heights and inspect contact at half speed. |
| 8.17 | [Recovery in eight directions](step17.md) | Try a protective side step at 32 N·s or change direction and replay in slow motion. |
| 8.16 | [Wet handling](driving16.md) | Test load transfer, individual tyre grip, suspension travel, impact dents and repairs on the quay. |
| 8.15 | [Moonlit water](moon.md) | Follow moonlight across waves and watch rain soften the reflection. |
| 8.14 | [Salt garden](garden.md) | Explore a sculpted shoreline with wet sand, boulders, flowering succulents and wind-driven palm fronds. |
| 8.13 | [Cockpit](cockpit.md) and [changing light](waterfront.md) | Accelerate, steer and switch to chase view. Freeze the reflection capture in Options. |
| 8.13 | [Façades](facades.md), [Grove](highlands.md) and [Sundown](https://deeek.org/fresnel-engine/bay/index.html?stop=sundown) | Compare dusk with daylight and inspect terrain from the air. |
| 8.12 | [Waterfront views](waterfront.md) | Orbit the coupé, visit the market, marina and lighthouse, then drive. |
| 8.11 | [Protective step](stepRecovery.md) and [fall](fall.md) | Compare a forward push with a knockdown, then repeat with lift disabled. |
| 8.11 | [Tidewalk](trail.md) and [portrait](characterDetail.md) | Check foot placement on steps and inspect the athlete at close range. |
| 8.10 | [Rain on the quay](rain.md) | Switch between original paving and the wet surface at dusk. |
| 8.1 | [Evening walk](https://deeek.org/fresnel-engine/bay/index.html?stop=promenade) | Compare rain and dry paving, then look toward the water. [Lighting and surface maps](coast81.md) |
| 8.2 | [Studio checkpoint](https://deeek.org/fresnel-engine/studio/index.html?sample=gate) | Choose Walk test. Inspect the door and signal, then duplicate the checkpoint as a [prefab](studio8.md). |
| 8.3 | [North Ridge](https://deeek.org/fresnel-engine/bay/index.html?stop=summit) | Fly across the mountains to exercise [terrain streaming](highlands.md). |
| 8.4 | [Motor trial](https://deeek.org/fresnel-engine/bay/index.html?stop=damped) | Repeat using Stock trial. Check the outcome, external assistance and [scoring protocol](balance8.md). |
| 8.5 | [Pier](https://deeek.org/fresnel-engine/bay/index.html?stop=walk) | Break the gate. Kick the [loose fragments](rigid8.md) after they settle. |
| 8.6 | [Adaptive quality](https://deeek.org/fresnel-engine/bay/index.html?stop=quality&governor=1) | Watch current buffer dimensions and [budget level](adaptive8.md). |
| 8.7 | [Shared rooms](https://deeek.org/fresnel-engine/bay/index.html?stop=rooms) | Join from two tabs. For cross-device tests use the [trusted relay](bay-session.md). |
| 8.8 | [Curbside](https://deeek.org/fresnel-engine/curbside-city/index.html?demo=auto&view=chase&bay=1&front=1&hour=17&rain=0.2) or [Tethered](https://deeek.org/fresnel-engine/tethered/index.html?autoplay=1&bay=1&front=1&hour=17&rain=0.2) | Let the [storm](stormFront.md) peak at 45 seconds and subside by 90. |
| 8.9 | [Balance shove](https://deeek.org/fresnel-engine/bay/index.html?stop=planted) or [Stand for 60 s](https://deeek.org/fresnel-engine/bay/index.html?stop=idle) | Watch the lean angle and compare [standing profiles](balance8.md). |
| 8.9.1 | [Walk, jog and stop](https://deeek.org/fresnel-engine/bay/index.html?stop=movement) | Drag to orbit the actor and inspect [foot placement](movement.md). Change the direction and strength of the balance shove in Options. |

## Take a tour

1. Start in **Tour**. Drag to look around in **Fly**, then move with the stick or WASD. Use the up and down buttons or E and Q to change height. Fly inland and back toward the lighthouse to watch the tree detail change.
2. Choose **Walk** near the start of the tour. Approach the striped barrier by the pier until **Break gate** appears. Break it, look for the fragments and walk through the opening. The collision world and walking route update together.
3. Use **Options → Assisted shove** to see the nearest pedestrian react. The controller uses physical assistance and a timed reset. For diagnostic comparisons, use the [DMS Workbench guide](workbench.md).
4. Choose **Drive**. Steer with the stick or A and D, accelerate with W and brake or reverse with S. Compare dry pavement with 80% rain. Switch to **Walk** to leave the car.
5. In **Options**, choose 21:00 and 80% rain. Launch **Curbside** to try the chase camera with reduced grip. Launch **Tethered** to compare the sky and lighting. Enable **90-second storm cycle** for changing rain in both games and visible rain streaks in Tethered. The ordinary game links keep their defaults.
6. In **Options → Saved view & shared rooms**, choose **Save view**, move away and **Restore view**. This reloads the saved camera in Fly mode along with time, rain and gate state. Traffic, characters and loose fragments restart.

## Edit the district

Open **Options → Edit in Studio**. In **Scene**, search for `Beacon`, select a part and change its color. Clear the search, add a box and choose **Save & explore Bay**. Look for your change and try walking around it. Use **Options → Original district** to reopen the shipped layout.

The district is a scene document. Studio displays authored nodes and colliders. Bay adds the sea, cloud field, tree cells, traffic and pedestrians at runtime. The shoreline, traffic route and gate have fixed positions. Moving a road mesh does not reroute traffic. The camera bookmark uses local storage. Studio uses separate IndexedDB entries for the working draft and the last Bay preview. Export a project before switching browsers, hosts or devices. An edited link alone does not transfer the scene.

## Compare performance on one device

Open [Phone](https://deeek.org/fresnel-engine/bay/index.html?benchmark=1&tier=phone) or [High](https://deeek.org/fresnel-engine/bay/index.html?benchmark=1&tier=high). For WebGL 2, add `&backend=webgl`. The result identifies the renderer actually used. Keep the tab visible, hold orientation steady and avoid input. To restart, choose **Options → Flight test**. Use the [road comparisons](frame23.md) for repeatable dry and rainy chase-camera runs.

Each flight uses the original district at 17:00 and 35% rain. The simulation advances by 1/60 s per frame along the same section of the tour. After 90 warm-up frames it measures 600 real frame intervals. **Save timings** exports the summary in `comparison` and the raw intervals in `comparisonMs`. The separate `samplesMs` array is a rolling trace. The last four summaries across the three routes for this engine version stay in local browser storage when available.

Read average FPS together with the p95 frame interval. For example, 16.7 ms is one refresh on a 60 Hz display. Higher p95 means slower frames near the tail. Browser scheduling and display limits are included. The dimensions in the result are the drawing buffer size. Use the same browser, power mode, viewport and backend for comparisons. Repeat three times after the device warms up. Save each JSON before changing tiers or reloading.

For release qualification, repeat on a physical phone and gaming laptop. Check sustained play, orientation changes, background recovery, memory pressure and thermal slowdown. Repeat the [third-person weather route](games.md#compare-phone-rendering) separately. A Bay score cannot predict Curbside frame pacing.

## Share a room

Open Bay in two tabs on the same origin. Under **Options → Saved view & shared rooms** use the same room name and choose **Join room** in each tab. Move to see a cyan marker in the other tab. Break the gate in one tab and check the other. Connected peers share positions and latch the gate open. They run their own car and character simulations. The local room disappears when the last tab leaves. Relay rooms can persist the gate in SQLite until the configured expiry.

For separate browsers, see the [trusted development relay](bay-session.md). The public showcase hosts static files only. The example relay has no authentication and must stay on a trusted network.

## Build on the engine

From a checkout with Node 24, run `npm ci` and `npm run dev`. Open `/bay/index.html` at the printed origin. The [entry point](../../examples/bay/main.ts) ties together the scene, camera, input, lighting and frame loop. The [district](../../examples/bay/district.ts) is shared with Studio.

The opt-in game link can be parsed independently of the renderer. Apply the multiplier to the original ground grip each step to avoid accumulating the reduction.

```ts
import { bayLaunchWeather } from 'fresnel-engine/experimental';

const weather = bayLaunchWeather('?bay=1&hour=21&rain=0.8');
const grip = weather?.ground.grip ?? 1; // 0.6
```

The [compiled sample](../../tests/docs/bay.ts) combines a small tile cache, weather parsing and a same-origin room. Run it from an application at the showcase root, where `./bay-cells/0-0.json` is accessible. Call `frame` with seconds and XZ coordinates each tick. Use the returned peer positions and mounted data to draw the scene, then call `dispose()` when leaving. These APIs are experimental. Pin a tested Git revision.

| Area | Example | Details |
|---|---|---|
| Sky and sea | [coast.ts](../../examples/bay/coast.ts) | [Density sampling, water and lighting](bay-coast.md) |
| Streaming | [forest.ts](../../examples/bay/forest.ts) | [Priority, cancellation and LOD](bay-tiles.md) |
| Fracture | [gate.ts](../../examples/bay/gate.ts) | [Collision and navigation](physics.md) |
| Characters | [people.ts](../../examples/bay/people.ts) | [Locomotion, IK and balance](bay-people.md) |
| Vehicles | [traffic.ts](../../examples/bay/traffic.ts) | [Lane tracking and grip](bay-traffic.md) |
| Editing | [Studio](../../tools/editor/README.md) | [Project workflow](README.md) |
| Presence | [room.ts](../../examples/bay/room.ts) | [Transport and limits](bay-session.md) |
| Games | [bayWeather.ts](../../src/experimental/bayWeather.ts) | [Weather handoff](bay-garage.md) |

## Reproduce the checks

```sh
npm run typecheck
npm test
npm run build
npm run build:studio
npm run build:demo
npx playwright install chromium
node scripts/bay-smoke.mjs --phone --studio --games --rooms
node scripts/bay-smoke.mjs --phone --storm
node scripts/bay-tour-smoke.mjs --phone
node scripts/bay-tour-smoke.mjs --webgl
node scripts/bay-relay-test.mjs
node scripts/bay-smoke.mjs --compare
node scripts/bay-smoke.mjs --webgl --compare
```

The tour draws in software and needs no display; `FRESNEL_GPU=1` puts it on the machine's own GPU. `bay-smoke.mjs` launches a visible Chromium window: on a headless Linux host with Vulkan, prefix it with `xvfb-run -a`. Set `ROADMAP_SHOTS` to a directory for screenshots or `BAY_BASE` to a deployed showcase URL ending in a slash. The phone option uses a touch-enabled desktop browser at 852 × 320. Physical input, memory and temperature still require device testing.
