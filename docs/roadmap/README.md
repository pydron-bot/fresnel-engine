# Fresnel developer walkthroughs

[Plan and priorities](../../plan.md) · [All documentation](../README.md) · [Local setup](#start-locally) · [Feature checks](#integrate-by-feature) · [Verify a release](#verify-a-release)

Choose a task here. The [support matrix](support.md) records which checks run in CI. Version labels on individual walkthroughs identify when a feature was introduced. For the release sequence, see the [engine changelog](../../CHANGELOG.md) and [archived milestones](../archive/README.md).

[Phone walkthrough and sample integration](release9.md) · [Production acceptance tests](production-plan.md) · [Exo Genesis proposal](exogenesis-port-plan.md)

## Studio and assets

| Task | Walkthroughs |
|---|---|
| Start a project | [First game in fifteen minutes](studio-first-game.md) · [Studio home](studio.md) · [Projects](studio-project.md) · [Workspace](studio-shell.md) · [HUDs and menus](studio-ui.md) · [Components and prefabs](components.md) · [Characters and motion graphs](studio-motion.md) · [Your own code](studio-behaviors.md) · [Guards](studio-guards.md) · [Editor handbook](../../tools/editor/README.md) · [Prefabs and rules](studio8.md) · [Signals](studio20.md) |
| Import and edit | [GLB catalog](assets.md) · [Models that come in again](model-import.md) · [Replace a model in Studio](studio-motion.md#replace-the-bench) · [Trees](studio-trees.md) · [Materials](studio-materials.md) · [Quick picking](studio-picking.md) · [Scans made of splats](scans.md) · [Physics inspection](physics.md) · [Curbside maps](curbside-studio.md) |
| Build across tiles | [Worlds, models and archives](studio-worlds.md) · [Tab recovery](studio-recovery.md) · [Cell streaming](streaming.md) · [Amber Reach](stream21.md) |
| Work with others | [Compare, merge and share libraries](studio-teamwork.md) |
| Learn the API | [First game from an empty folder](first-release.md) · [Search the reference](learning.md) |
| Publish and extend | [Publish a game](studio-publishing.md) · [Missions](studio-missions.md) · [Stories of several missions](studio-stories.md) · [A rescue on an island](studio-rescue-test.md) · [Write an extension](studio-extensions.md) |
| Author and replay a sequence | [Director](director.md) · [Music](studio-music.md) · [Playback](playback.md) |

## Games and showcases

| Scene | Walkthroughs |
|---|---|
| Curbside | [Game and rendering](curbside.md) · [Driving](curbside-drive.md) · [Port Sterling](curbside-studio.md#port-sterling) · [Northpass](curbside-studio.md#northpass) · [Palmera](curbside-studio.md#palmera) · [Travelling between places](curbside-travel.md) · [A real road between places](world-roads.md) · [After Hours](curbside-afterhours.md) · [A richer picture](curbside-richer.md) · [Music](curbside-music.md) · [Offline and upgrades](curbside-standalone.md) |
| TETHER | [Game](tether.md) · [Rift Crossing](tether-front.md) · [Movement](tether-traversal.md) · [Combat](tether-combat.md) · [Squads](tether-tactics.md) · [Dry dock](tether-dock.md) · [Orbit](tether-orbit.md) · [Quick play](tether-quick.md) · [The Frontier](tether-frontier.md) · [Offline](tether-standalone.md) |
| Fresnel Bay | [District tour](bay.md) · [Waterfront](waterfront.md) · [Coast](bay-coast.md) · [Tiles](bay-tiles.md) · [Garage](bay-garage.md) · [Vehicles](bayCars.md) · [Traffic](bay-traffic.md) · [People](bay-people.md) · [Shared rooms](bay-session.md) |
| Environment | [Coastal reflections](coast81.md) · [Sailboats](sailboats.md) · [Moonlight](moon.md) · [Rain](rain.md) · [Storms](stormFront.md) · [Highlands](highlands.md) · [Garden](garden.md) · [Market](marketDetail.md) · [Facades](facades.md) · [Buildings from rules](buildings.md) · [Ground that remembers](ground-tracks.md) · [Light in the lens](lens-light.md) |
| Characters | [Athlete](characterDetail.md) · [Locomotion](movement.md) · [Terrain](trail.md) · [Reach](reach18.md) · [Protective steps](stepRecovery.md) · [Diagonal steps](step17.md) · [Falls](fall.md) · [Balance](balance8.md) · [Workbench](workbench.md) |
| Simulation | [Physics world](physics-world.md) · [Navigation and behaviour](navigation.md) · [Animation](animation.md) · [Crowds](crowd19.md) · [Handling](driving16.md) · [Cockpit](cockpit.md) · [Rigid fragments](rigid8.md) · [Things that break](fracture.md) · [Flocks](flocks.md) · [Ropes and cables](ropes.md) · [Cloth](cloth.md) · [Lively faces](faces.md) · [A planet](planet.md) · [Open water](open-water.md) · [Fur](fur.md) · [Opt-in game experiments](games.md) |
| Networking | [Several players: components with prediction](replication.md) · [Scene deltas](networking.md) · [Loss trials](replication-trials.md) · [Relay and reconciliation](sync22.md) |
| Performance and delivery | [Adaptive quality](adaptive8.md) · [Mobile budgets](mobile-budget.md) · [Frame pacing](frame23.md) · [Simulation cost](simulation-cost.md) · [Model sizes](model-sizes.md) · [Package verification](packaging9.md) |

## Start locally

Use Node 24, npm and a current browser. From a checkout of `main`, run these commands.

```sh
npm ci
npm run build
npm run dev -- --host 127.0.0.1
```

Open [Engine Features](http://127.0.0.1:5181/features/) using the port Vite prints. Choose **Roadmap lab** or **Fresnel Studio**. Run `npm run studio` for a standalone editor. To test a consumer project, run `npm pack` after the library build, install that tarball and Three.js r186 in the consumer, and import the package paths shown below. Version bumps here are Git checkpoints. Check the registry separately before depending on a public release.

### A five-minute acceptance test

1. In [Roadmap lab](http://127.0.0.1:5181/features/roadmap/), confirm **support** at 2.76 m, a blocked route and 15 blocks on each side. Enable **Drop next** and break the orange support. Two more blocks lose support. The scout walks through three waypoints. The client still has 15 blocks and the world has 12.
2. Select **Sync client**. The count becomes 12 / 12. The packet field gives the actual serialized byte count. Move Rain to 100% and check 60% grip. This slider couples rain and wetness for inspection. Curbside integrates wetness over time.
3. Reset the wall and **Export scene JSON**. Open that file in [Studio](http://127.0.0.1:5181/studio/?timings). It contains static boxes and colliders. Panel support relationships, the scout and the network session belong to the lab. Play and pause, then select **Ray** and **JSON**. The physics file contains the fixed tick, 15 outlines, the view ray and any hit point and normal. Switch to **Scene selection** to see one outline for the initially selected block. Switch to **Ray hit only** and step once. The JSON now contains the next tick and either one hit outline or none.
4. Stop, edit a material and try a color pattern. Verify the shared preset propagates, then undo. Select **Independent** for local changes. Try terrain paint and place two pines near spawn. Enable streaming, play, hide a tree with **Hide nearby** or H and select **Save props**. Stop, play again and **Load props**. **Restore prop** or U brings back the last hidden prop. Your project export remains unchanged.
5. Try [Curbside](http://127.0.0.1:5181/curbside-city/?roadmap=1&metrics=1&demo=auto) and [Tethered](http://127.0.0.1:5181/tethered/?roadmap=1&metrics=1&autoplay=1). Wait for shader preparation to finish. Check that the weather tick and wetness advance, and that the frame sample count reaches its rolling limit. See [game integration settings](games.md).

### Compare a blocked and open route

Choose **Edit wall in Studio** in the [roadmap lab](https://deeek.org/fresnel-engine/features/roadmap/index.html). Use **Walk test · 1 s** before and after breaking the support. The [physics guide](physics.md) covers orbit inspection, collider handles and the contact output API. [Render Lab](https://deeek.org/fresnel-engine/render-lab/index.html), [Cloud Lab](https://deeek.org/fresnel-engine/cloud-lab/index.html) and the [feature examples](https://deeek.org/fresnel-engine/features/index.html) are rendering experiments. For visual comparisons, match the camera, lighting, weather, tier, resolution and backend. Compare motion and frame pacing as well as still frames.

### Preview on a Linux tailnet host

For an isolated preview on a machine that already runs Tailscale and systemd, build the library and showcase first. These commands start temporary user services scoped to the machine’s tailnet IPv4 address. Run them only on a trusted tailnet. Anyone permitted to reach the evaluation port can submit evaluation jobs. The services end on reboot. The full Workbench on port 4310 is independent.

```sh
npm run build
VITE_ENGINE_REVISION=$(git rev-parse --short HEAD) npm run build:demo
host=$(tailscale ip -4)
test -n "$host" && systemd-run --user --collect --unit=fresnel-roadmap-showcase --working-directory="$PWD/dist-demo" \
  "$(command -v python3)" -m http.server 4312 --bind "$host"
test -n "$host" && systemd-run --user --collect --unit=fresnel-roadmap-eval --working-directory="$PWD" \
  --setenv=DMS_EVAL_ONLY=1 --setenv=HOST="$host" --setenv=PORT=4311 --setenv=PUBLIC_URL="http://$host:4311" \
  "$(command -v node)" scripts/dms-workbench/server.mjs
```

Open `http://<tailnet-host>:4312/features/roadmap/index.html` and `http://<tailnet-host>:4311/`. Use the machine’s full tailnet DNS name on hive1 to enable the lab’s Workbench link. Verify `/api/status` reports the current version, `evalOnly: true` and `dist.stale: false`. Remote HTTP uses WebGL 2 in typical browsers. Stop both previews with `systemctl --user stop fresnel-roadmap-showcase.service fresnel-roadmap-eval.service`.

## Author, export and simulate

World positions use meters. Y is up and the player starts facing negative Z. Node transforms are local to the parent. Quaternions use XYZW. IDs are unique across the document and parents reference IDs. Keep authored data separate from runtime state. A scene uses version 1, a project with embedded models uses version 2, and replication has its own protocol number.

```ts
import {
  box,
  SceneHistory,
  SceneRuntime,
  SceneReplicator,
  SceneDeltaReplica,
  exportProject,
  importProject,
  applyMaterialPreset,
} from 'fresnel-engine/experimental';
import { ARCADE_SEDAN, runVehicleReplay } from 'fresnel-engine/vehicles';

export function authorAndPlay() {
  const history = new SceneHistory({ version: 1, nodes: [box('crate')] });
  history.edit((scene) => {
    scene.nodes[0].collider = { size: [1, 1, 1], offset: [0, 0, 0] };
    applyMaterialPreset(scene, new Set(['crate']), {
      format: 'fresnel-material-v1',
      id: 'Brick',
      surface: { color: '#d26042', roughness: 0.7, metalness: 0, map: { pattern: 'bricks' } },
    });
  });
  const text = exportProject({ scene: history.read(), models: new Map() });
  const sim = new SceneRuntime(importProject(text).scene);
  try {
    sim.keys.add('KeyW');
    for (let i = 0; i < 60; i++) sim.step();
    return { text, ticks: sim.ticks, z: sim.player.z };
  } finally {
    sim.dispose();
  }
}
```

`SceneHistory.edit` validates before committing. Read a fresh copy with `history.read()`. Undo snapshots exclude the model catalog. `importProject` accepts plain scenes and packed v1/v2 projects. A malformed hierarchy, transform or asset reference throws. Build the replacement catalog and runtime before disposing the previous one.

## Route changes to an observer and compare replays

The following functions share the imports and authoring helper above. They run in [the example test](../../tests/roadmapLab.test.ts). Pass a separate client ID and receiver for each observer. A new session needs a fresh receiver. Store only acknowledged snapshots as delta bases. The receiver rejects stale packets. Its acknowledgement can request a full state refresh.

```ts
export function synchronize() {
  const sender = new SceneReplicator({ session: 'lobby' });
  const receiver = new SceneDeltaReplica('lobby');
  const scene = importProject(authorAndPlay().text).scene;
  const packet = sender.buildPacket('visitor', 0, scene);
  const result = receiver.receive(packet.payload);
  if (result.applied && result.ack) sender.ack('visitor', result.ack);
  return receiver.read();
}

export function drive(displayHz: number) {
  return runVehicleReplay({
    spec: ARCADE_SEDAN,
    displayHz,
    durationSeconds: 2,
    wetGrip: 0.6,
    initialWeather: { tick: 1, seed: 1234, rain: 0.7, wetness: 0.8 },
    controlsAt: () => ({ throttle: 1, steer: 0.15, handbrake: false }),
  });
}
```

Compare `drive(30).trace` and `drive(120).trace` with `compareReplayTraces` from the vehicles package. Both execute 120 physics ticks. The last tick is recorded even when the sample interval does not divide the duration. Matching tick IDs, finite position, speed and heading are required. Empty traces fail comparison. CPU measurements depend on the host.

## Integrate by feature

| Track | Contract and example | What to verify |
|---|---|---|
| 01 · Serialization | [Project migration](assets.md) | Re-export a v1 archive twice and compare asset IDs and scene data. |
| 02 · Profiler | [Capture a frame window](../../tools/editor/README.md#project-and-capture-controls) | Compare the same mode, tier, backend, resolution and revision. CPU submission and GPU time are different quantities. |
| 03 · Assets | [Inspect a GLB](assets.md) | Inspect bounds, clips and dependency warnings before loading. |
| 04 · Editor | [Authoring and recovery](../../tools/editor/README.md) | Reopen an export in a fresh session and verify the authored hierarchy survives Play. |
| 05 · Physics | [Query a ray](destruction.md) | CollisionWorld tests XZ footprints with vertical limits for 3D rays. The walking controller uses XZ footprints. |
| 06 · Streaming | [Cell ownership and recovery](streaming.md) | Teleport, allow pending loads to finish and restore an edited cell. |
| 07 · Fracture | [Support graph and debris](destruction.md) | Save and restore an opening. Check adjacent boxes still block the ray. |
| 08 · Animation | [Marker policies](motion.md) | Test loop wrap and contact ownership while changing speeds. |
| 09 · Materials | [Preset schema](studio-materials.md) | Link two surfaces, undo a shared edit, detach one and change its roughness. |
| 10 · Navigation | [Swept clearance](destruction.md) | Try an unloaded neighbor and a narrow gate. Check the reason for a blocked route. |
| 11 · IK | [Constrained targets](motion.md) | Release a planted target when physics takes ownership. |
| 12 · Vehicles | [Wheel load and replay](vehicles.md) | Compare fixed ticks, dry braking and mixed wet surfaces. Stock handling is unchanged by default. |
| 13 · Weather | [Restore a storm](vehicles.md) | Save the seed, tick, rain and wetness. Apply grip explicitly. |
| 14 · Replication | [Baseline and delta protocol](networking.md) | Drop and reorder packets and compare visible IDs after resynchronization. |
| DMS | [Workbench evaluation](workbench.md) and [controller API](../DMS.md) | Compare assisted and strict outcomes. Successful standing can still fail a zero-assist gate. |

## Hardware and profiling

Use localhost or HTTPS for WebGPU. Insecure HTTP origins normally use WebGL 2. Check the actual backend in the Studio footer or lab header. Use `?backend=webgl` to compare. Studio and the lab begin on the phone tier unless the URL sets `?tier=medium`, `high`, `ultra` or another supported tier. Change Studio quality without reloading. On narrow screens, open Scene or Inspect and tap the same tab again to close it. Walk with the pad and drag the viewport to look.

Start performance comparisons after startup. Warm shader pipelines separately and record resolution, browser, adapter, tier and trace length. The lab skips 30 frames and reports rolling CPU submission p95. Studio retains the latest 600 update and submission samples and reports the renderer's smoothed GPU timestamp when requested and available. A missing timestamp is null. An emulated viewport checks layout and input. Physical phone thermal, battery and sustained frame times require device testing.

### Limit high-DPI rendering

A quality tier can now cap the drawing-buffer pixel ratio. Set only the tiers you need. This example limits the phone preset when the screen or the configured render scale would otherwise produce a higher ratio.

```ts
import type { Scene, PerspectiveCamera } from 'three/webgpu';
import { GamePipeline } from 'fresnel-engine/webgpu';

export function createMobilePipeline(scene: Scene, camera: PerspectiveCamera) {
  return GamePipeline.create(scene, camera, {
    maxPixelRatioByTier: { phone: 1.2 },
  });
}
```

The cap applies at creation, resize and quality changes. It does not enlarge a smaller drawing buffer. The CSS viewport, input coordinates, camera aspect and simulation ticks stay unchanged. Each configured cap must be positive and finite. The [Curbside example](games.md#compare-phone-rendering) includes the prior resolution for comparison.

## Verify a release

```sh
npm run typecheck
npm test -- --minWorkers=2 --maxWorkers=3 --testTimeout=30000
npm run build
node scripts/bench-hierarchy.mjs
npm run build:studio
npm run build:demo
npx playwright install chromium
npm run test:visual
npm run test:visual:self
npm run test:studio-touch
npm run test:studio-touch -- --webgpu
npm run test:studio
npm run test:studio -- --webgpu
xvfb-run -a npm run test:roadmap -- --webgpu --cycles --games
xvfb-run -a npm run test:roadmap -- --cycles --games
xvfb-run -a node scripts/game-controls.mjs
xvfb-run -a node scripts/game-controls.mjs --webgl
xvfb-run -a node scripts/visual-labs.mjs
xvfb-run -a node scripts/visual-labs.mjs --webgl
```

The visual lab check opens Wet streets, Cloud Lab and Render Lab in clean contexts at 960 × 540. It checks the active backend, engine label and console errors after 40 frames. Set `ROADMAP_SHOTS` to a directory to keep screenshots. Warm-up can include shader compilation. The first FPS samples are unsuitable for sustained performance comparisons.

The `--cycles` check switches to High and records six Studio Play and Stop cycles. After warm-up it compares the texture, geometry and render target counts in the same mode and resolution. The `--games` check runs a full 240-frame Tethered sample, explicitly triggers a phone-tier flash and checks Curbside weather progression.

The last four commands target Linux with a working Vulkan driver. `npm run test:studio` draws in software and needs neither; `FRESNEL_GPU=1` puts it on that driver. The roadmap check needs the production showcase under `dist-demo`. To save browser evidence, set `ROADMAP_SHOTS` to an output directory. Build the library before launching Workbench.

See [remaining production checks](../../plan.md#next-work-for-90). The research gate for strict walking handoff is marked as an expected failure. A passing test suite does not certify unassisted balance.
