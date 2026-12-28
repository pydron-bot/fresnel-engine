# Fresnel production milestones and acceptance tests

[Current priorities](../../plan.md) · [Device and format coverage](support.md) · [Developer walkthroughs](README.md)

**Proposed December 21, 2026 · revised December 22 after the RC48 audit · Baseline [9.0.0 RC47](../../CHANGELOG.md)**

Fresnel should let someone create, play, debug and publish a 3D game in a browser, then open it on a phone and keep working. The first release decision is narrower. Can developers ship and maintain a web game on a documented set of devices using the public engine package?

| Horizon | Outcome | Deciding test |
|---|---|---|
| 9.0 RC48–54 | Reliable web runtime and supported SDK | An independent project ships, updates and rolls back on physical devices. |
| 10 · Creator | One Studio project for the entire game | A creator builds and publishes Storm Rescue without editing engine internals. |
| 11 · Visual fidelity and simulation | Scalable environments, characters and effects | The same authored scene meets its budgets across quality tiers. |
| 12 · Platform and ecosystem | Teams, extensions and distribution | An external team maintains a game and a plugin across engine upgrades. |

The [root plan](../../plan.md) tracks current work. Use this document for the proposed sequence, design decisions and release criteria. The [milestone log](../archive/roadmap/ENGINE_ROADMAP_PROGRESS.md) records earlier work.

## Starting point

Fresnel already has both WebGPU and WebGL 2 rendering, fixed-step simulation, streamed terrain, weather, vehicles, physical character reactions, procedural and recorded sound and two substantial games. RC40–47 added Studio Home and improved buildings, lighting, cars, character rigs, streets, cameras, effects, sound and emergency driving. The next investment is connecting those systems so another developer can use them independently.

| Existing capability | Gap to close |
|---|---|
| [Studio Home](studio.md) lists work from six editors. | A project needs shared assets, settings, references, history and an entry scene across editors. |
| [Worlds](studio-worlds.md) streams tiles, imports GLBs and exports portable archives. | World Play needs the same behaviors, physics and animation choices as the exported game. |
| [Director](director.md) authors campaigns for Curbside. [Music](studio-music.md) edits scores. | Let any project bind actors, objectives, dialogue, camera tracks, checkpoints and score cues. |
| [Asset tooling](assets.md) validates content. Blender scripts reproduce game assets. | Reimport changed source files while preserving references, overrides and target-specific build settings. |
| [Package checks](packaging9.md) exercise installed exports and declarations. | Build and run a complete browser game outside the engine repository. |
| [TETHER Quick](tether-quick.md) exercises authoritative multiplayer. | Add reusable replication, reconnection, latency handling and operational tools. |
| Automated browser checks exercise both renderers. | Measure sustained play on real hardware and catch failures where the HUD works over a blank scene. |

The [RC19 release checklist](../archive/roadmap/release9.md) predates several of these capabilities. The [support matrix](support.md) replaces it as the record of what is claimed and what checks it.

### What the audit changed in this plan

- **RC47 was already taken** by Curbside's recorded sound, so every milestone moves up by one.
- **The blank-scene check came forward** from the regression release. Every later milestone leans on CI, and until now CI passed with nothing on the 3D canvas.
- **The check paid for itself at once.** Its first full run found that every game went black for a moment when a graphics setting changed, on both renderers. Fixed in RC48.
- **Regression tests are split in two.** CI ran 7 of the 35 test commands. The ones that already exist and only need a runner go first (RC50, with mobile reliability, whose fixes they protect). New visual comparisons follow (RC52).
- **Rollback was a bug, not only a test.** `SaveStore` replaced a save from a newer version with a new game. It is fixed in RC48.
- **Physical devices need a person.** The session report (RC49) turns that into one task: play, press Save session, send the file. Measurements start there, so budgets are agreed after RC49 and not in the audit.
- **Chrome on an iPhone runs Safari's engine.** It is a layout check, not a second renderer. An Android phone is the second mobile target.
- **Studio 10 is ordered by what depends on what.** Stable IDs and the manifest come first and alone. Visual scripting waits until the typed events it draws exist and Storm Rescue shows that creators need it.

### Design references

- **Godot** — Use [scene composition](https://docs.godotengine.org/en/stable/tutorials/best_practices/scene_organization.html) and [export presets](https://docs.godotengine.org/en/stable/tutorials/export/exporting_projects.html) as references for reusable content and a short path from Play to publication.
- **Unity** — Study [profiling on target devices](https://docs.unity3d.com/6000.0/Documentation/Manual/profiler-profiling-applications.html) and [incremental content updates](https://docs.unity3d.com/Packages/com.unity.addressables@1.21/manual/ContentUpdateWorkflow.html) for diagnosing a phone build and delivering patches.
- **Unreal Engine** — Study [World Partition](https://dev.epicgames.com/documentation/en-us/unreal-engine/world-partition-in-unreal-engine), [Animation Blueprints](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-blueprints-in-unreal-engine) and [asset packaging](https://dev.epicgames.com/documentation/en-us/unreal-engine/packaging-your-project) for large-world collaboration, animation authoring and platform builds.

## 9.0 · Production foundation

Keep the stable release focused on the supported web runtime, current file formats and an independent SDK build. Studio's unified project and visual authoring tools follow in 10.

| Release | Work | Evidence required to close |
|---|---|---|
| RC48 · Audit · **done** | [Support matrix](support.md) of targets, renderers, entry points, file formats and checks. Blank-scene check in the browser smoke test. Saves survive a rollback. | Every row names a check that exists, which a unit test enforces. Blanking Curbside's canvas fails CI with the HUD still up, and a lost renderer is reported as that. |
| RC49 · Diagnostics · **first iPhone report in, 15-minute runs to come** | [Session report](support.md#measure-a-device) from the debug panel: frame and main-thread time by half minute, GPU time where offered, draw calls, triangles, texture and script memory, quality changes, long frames by cause, sessions cut short. | A phone report identifies the actual backend, resolution, quality tier and build. A recorded slow frame can be traced to a subsystem. Unavailable counters are labeled. |
| RC50 · Mobile reliability · **built, with its checks in CI; phones open** | Exercise first launch, rotation, safe areas, simultaneous controls, audio unlock, backgrounding, context or device loss and low-memory recovery. Run the existing touch, sound, offline and Studio checks in CI. Give TETHER the renderer recovery Curbside has. | TETHER draws before rotation. Curbside accepts camera taps while driving. Audio resumes correctly. Recovery restores play or offers a safe restart without corrupting saves. |
| RC51 · Compatibility · **done** | Classify supported and experimental APIs. Define versioning, deprecation and migration rules. Preserve original projects before conversion. Keep a fixture of every format version. | A clean consumer builds under both supported TypeScript resolution modes. Previous save and project fixtures open, migrate and round-trip. Unsupported future versions fail safely. |
| RC52 · Visual regression · **done** | Compare [fixed scenes against approved pictures](support.md#compare-pictures). Cover model streaming, archive recovery, Director playback and touch editing. | A changed material or missing model fails with the two pictures side by side. Repeated streaming runs release resources. |
| RC53 · Independent publishing | Build a small game from a clean directory using installed public exports. Package assets, offline cache, version metadata and an update path. | Publish to a fresh URL. Complete a session, reopen offline, upgrade with a saved game and roll back safely. Rebuild from a clean checkout without engine source paths. [Storm Rescue](external-game.md) does this on every push, from a local server. A public address and a device session are still to do. |
| RC54 · Stable review | Agree budgets from the reports gathered since RC49. Close or publish every gap in the matrix. | The checklist below. |

### Hardware and release checks

Start with iPhone 15 Pro in Safari, a midrange Android phone in Chrome, an integrated-graphics laptop and a gaming laptop. Record exact hardware, OS, browser and selected renderer. Exercise WebGPU and WebGL 2 where available. Keep software-rendered CI results separate from device measurements.

1. Measure cold load, first visible 3D frame, first accepted input and warm reload.
2. Run a reproducible route for at least 15 minutes. Record median and p95 frame time, long stalls, quality changes and memory trends. Repeat after the device warms up.
3. Rotate during loading and play, interrupt audio, background and resume, then simulate renderer loss where supported. Verify the game state and visible scene.
4. Cross world boundaries repeatedly, reload a checkpoint and restart. Compare resource counts at the same location after each lap.
5. Archive the commit, device report, screenshots, failures and reproduction steps with the release review.

Initial frame-time targets are **33.3 ms at 30 FPS** and **16.7 ms at 60 FPS**. `npm run session -- report.json --fps=30 --minutes=15` judges a report by them: the 95th-percentile frame must fit, over the session and still in its last five minutes. Startup time and memory budgets follow from the first hardware reports. These targets have yet to be verified on any device.

### 9.0 stable decision

- [ ] Supported public APIs have runnable examples, compatibility tests and documented limitations. Every supported export has an example or a running test in the [reference](learning.md), and the build stops at one without. Most limits are written per module, not per export.
- [ ] The hardware matrix passes its agreed budgets and recovery checks. Missing runs remain visible.
- [ ] Existing worlds, campaigns, scores and game saves survive supported upgrades.
- [ ] CI catches rendering, input, editor and packaging regressions.
- [ ] An external project builds, runs independently and passes the update and rollback exercise.
- [ ] Release notes identify known issues, experimental features and migration instructions.

Keep the original Curbside available until the Fresnel edition passes its own profile migration, offline update and rollback tests on physical devices. Pilot Studio-based editing in one district before converting the remaining maps.

## 10 · Creator

A creator should be able to select a car, change its handling, attach a mission trigger, edit the music cue and test the result without an AI prompt. Studio should use one project across desktop panels and mobile drawers, with a scene tree, viewport, inspector, asset browser, console, timeline and profiler.

### Proposed project layout

```text
MyGame/
├── project.fresnel
├── Assets/
│   ├── Models/
│   ├── Textures/
│   ├── Materials/
│   ├── Audio/
│   └── Animations/
├── Scenes/
├── Worlds/
├── Prefabs/
├── Scripts/
├── Characters/
├── Missions/
├── Cinematics/
├── Music/
├── UI/
└── Settings/
```

The manifest records schema version, engine compatibility, entry scene, dependencies and build profiles. Use stable IDs across renames and moves. Keep authored data readable and diffable, with generated caches outside source control. Browser storage and portable files should preserve the same references. Support undo, crash recovery, conflict detection and migration from the existing editors.

| Version | Capability | Creator acceptance test |
|---|---|---|
| 10.0 · [built](studio-project.md) | Project manifest, stable IDs, references across editors, migration of existing work, crash recovery | Import existing work, reopen on a second device and resolve every reference. The six editors still open their own files. `npm run test:studio-project` does this in two browser profiles. Two physical devices are still to do. |
| 10.1 | One shell over them: scene tree, inspector, asset browser, shared undo and Play | Move a car, change its handling, undo both and play, without leaving the page. |
| 10.2 · [built, but for behaviors](components.md) | Components, lifecycle and typed events, nested scenes, prefab variants and overrides, all [edited in Studio](components.md#try-the-fleet-in-studio). TypeScript behaviors attach in a game's code, not in Studio yet. | Edit a shared vehicle prefab while keeping a police variant's equipment and paint. `npm run test:studio-components` does this on a computer's and a phone's screen. |
| 10.3 · [import built, experimental](model-import.md) | Blender Bridge, [dependency tracking, incremental reimport, collision and LOD generation](model-import.md), texture compression | Change a car in Blender. Preserve its wheel pivots, suspension points, damage parts, materials and game settings on reimport. Built as code and `npm run model`: reimport, dependency tracking, collision, LODs and a call for a KTX2 encoder. Still to do: the Blender add-on, a page in Studio, a try with a real KTX2 encoder, and games that switch between the LODs. |
| 10.4 | [Common physics interface](physics-world.md), bodies, joints, continuous collision, layers, casts, buoyancy, character controllers and debug views | Compare a mature backend such as Rapier with existing simulation on vehicle, DMS and breakable-object tests before selecting a backend. |
| 10.5 · [built, experimental](animation.md) | [Skeletal clips, state machines, blend trees, root motion, retargeting, IK, animation events and DMS recovery](animation.md) | Walk to a car, reach its handle, enter, exit, stumble and regain balance without snapping. The [page](animation.md) does this for one person and one car. Still to do: a game that uses it, a graph editor in Studio, and a try on a phone. |
| 10.6 | [Navigation across tiles, obstacle avoidance, perception, behavior trees, cover](navigation.md), traffic and crowds | Inspect an officer's target, route and decision, then evade pursuit across a tile boundary. |
| 10.7 | Responsive UI designer, data binding, animation, localization, accessibility, touch and gamepad navigation | Build a HUD and settings menu. Preview portrait, landscape and safe areas. Flag overlapping touch targets. |
| 10.8 · [built for one mission in a scene](studio-missions.md) | Shared actors, story branches, mission state, cameras, cinematics, spatial audio, mixer and adaptive music. Not yet: several missions in a row, missions in tiled worlds or component scenes, and actors that act, collide or fight. Curbside's campaigns keep their own editor. | Continue from a cutscene into play and restore actors, objectives and score state from a checkpoint. `npm run test:studio-missions` does this in an exported game. |
| 10.9 · [built for scenes and worlds](studio-publishing.md) | Studio export presets, CLI builds, [extensions](studio-extensions.md), templates and [guides](studio-first-game.md). Not yet: games with code of their own, Curbside and TETHER maps, and extensions that bring more than settings, a component and a preset. | Publish the same game from Studio and CI. Install a separately maintained extension through the documented API. `npm run test:studio-export` compares the bytes and plays the results. |
| Later 10.x · proposed | [Surface snapping](#surface-snapping) for one object or a whole selection, by mouse and by touch | Stand five crates on a sloping pier, a lamp on a wall and a sign on a roof in one minute, without typing a number. |
| Later 10.x · proposed | [Road and landscape tools](#road-and-landscape-tools) in Studio | Make a hilly town block with a crossing, a bridge and a beach on a phone in ten minutes, and drive through it. |
| Later 10.x | Fresnel Graph over the same typed events: variables, conditions, loops, timers, reusable functions and breakpoints | Decided after Storm Rescue shows which rules creators can't write. Build a witnessed-offense rule, inspect severity, dispatch police and step through the search cooldown. |

### Surface snapping

Proposed on December 25, 2026, after comparing Studio with Godot 4.9 dev 1, which snaps several 3D objects to surfaces at once. Today the scene editor snaps to fixed steps (0.25 m, 15°, 0.1 scale). Worlds snaps to a grid, and its models stand on the terrain only, never on each other.

1. **Drop to surface.** A button and a key put the selection down on whatever is under it: terrain, a model or a collider.
2. **Slide along surfaces.** While an object is dragged it follows the surface under the pointer. It stands upright or leans with the surface, as the creator chooses. Its footprint touches, not its center, and it never lands on itself or its children.
3. **Whole selections.** Each object finds its own surface, or the group moves as one and keeps its arrangement. Either way it is one undo step.
4. **Corners and edges.** Faces, edges and corners of two objects meet when they come close, for walls, fences and roads.

It works in scenes and in tiled worlds, across tile borders, together with the grid and with fingers on a phone. An object keeps its ID, its place in the tree and its prefab link. The surface search is one engine function with tests, which both editors call. It needs a limit on search time in the 256-tile stress world.

### Road and landscape tools

Proposed on December 26, 2026, and chosen by the owner. Worlds already raises, lowers, smooths, flattens and paints across tile borders with one finger. What it lacks is anything longer than a brush stroke: a road, a river, a coast, a range of hills. Curbside's towns are written in code.

1. **Draw a road.** Tap points or draw with a finger, and a smooth road follows, with width, lanes, sidewalks, markings, curbs and guard rails from a style. The ground is cut and filled to meet it, so that the road never hangs in the air or drowns in a hill. Points can be dragged, added and removed later; the ground under the old road comes back.
2. **Crossings and bridges.** Two roads that meet make a crossing with its corners, stop lines and signals. Where a road leaves the ground by more than a set height it becomes a bridge, under it a tunnel. Barriers get colliders, and no car can leave through the side of a bridge.
3. **Traffic for free.** The roads fill the engine's `RoadGraph`, sidewalks and [navigation tiles](navigation.md), so cars, people and routes work in Play without another step.
4. **Shape the land.** Larger tools beside the brushes: hill, ridge, valley, terrace, river and coast as shapes that stay editable, a noise and an erosion brush, and ramps between two heights. Paint follows slope and height by rules, and a hand-painted spot wins over the rule.
5. **Fill it.** Houses along a road from the [building rules](#buildings-made-from-rules), trees and grass by area, lamps and signs at a spacing.

A road and a landform are objects with IDs, not a finished stroke. They work across tile borders, with undo in one step, and give the same bytes in Studio, in a game and on the command line. Existing worlds open unchanged.

**Done when** the test in the table above is passed by touch and by mouse, the result stays within the phone tier's 165 draws and 310,000 triangles, and a car drives every road without a bump at a tile border. Steps 1 and 2 come first, as a trial on the 3 × 3 sample.

### Independent game test · Storm Rescue

Build a five-to-ten-minute coastal rescue game in a separate repository. Start with the independent SDK build from RC53, which is [built and checked](external-game.md) in `external/storm-rescue/`. Replace hand-authored setup with Studio tools as each 10.x milestone lands.

1. Start from an empty project and import a Blender rescue vehicle or boat.
2. Create an island spanning multiple tiles, a storm and an NPC needing help.
3. Author an opening shot, dialogue choice, rescue objective and adaptive score.
4. Cross a tile boundary, save, quit and resume. Finish the mission through both branches.
5. Export a standalone web build, install it offline, publish a content update and preserve the checkpoint.
6. Give another creator the project and guide. Have them change the objective, vehicle settings and soundtrack without editing engine code or using an AI prompt.

Use only documented package exports and project assets. Record any dependency on engine internals, repository examples or game-specific hosts as a gap with a reproducible case. The game stays small enough to repeat the entire exercise on every release.

## 11 · Visual fidelity and simulation

Use repeatable scenes and side-by-side captures to judge quality, frame cost and memory. Continue shipping targeted improvements during 9 and 10.

| Area | Work |
|---|---|
| Lighting and materials | Dynamic shadows, [light baking](#baked-light), probes, stable indirect light, reflection fallbacks, visual PBR graphs and decals. |
| Terrain and vegetation | Layer painting, triplanar materials, erosion, foliage tools, wind response and seasonal variation. |
| Water and weather | [Ground that reacts](#ground-that-reacts), shorelines, wakes, underwater views, cloud shadows, temporal reconstruction, wetness, flooding and snow. |
| Buildings and vehicles | [Buildings made from rules](#buildings-made-from-rules), [vehicles made from rules](#vehicles-made-from-rules), modular interiors, breakable assemblies, suspension, deformation and authored damage states. |
| Characters | [Livelier people](#livelier-people): skin, clothing, hair, facial animation, motion matching, procedural aiming and physical recovery. |
| Soft things | [Flags, awnings, ropes and tarps](#soft-things) that hang, swing and tear loose. |
| Effects and cameras | [Effects and their designer](#an-effects-system-and-its-designer), cinematic rigs, exposure, lens controls and camera collision. |
| Scale | Occlusion culling, hierarchical LOD, batching, streaming budgets and shader warm-up. |

### 3D sound

Built in the engine, and all three games play through it: `SoundSpace`, `WideSound` and `SoundKit` in the guide's [3D sound](../GUIDE.md#3d-sound).

- **TETHER:** shots, blasts, steps and engines. Measured in Chromium against its own panner before: as loud, and at least as far to the side.
- **Storm Rescue:** surf from each rock and beach, the wind, the horn, the buoys, gulls, thunder, the Nordlys, and a caller's beep from where they wait. The radio and your own boat stay in the middle.

Still to come:

| Step | Work | Done when |
|---|---|---|
| A person's ears | Curbside: the siren pass, houses in Port Sterling and the coast. TETHER: a frame behind a wall. Storm Rescue: the rocks at the Teeth. On an iPhone's own speaker and on headphones. | The owner likes it, and frames take no longer than before. |
| People in the water | They make no sound yet. A whistle would let you find them by ear. | The owner wants it, and a person finds a caller with headphones. |

### More than one thread

Proposed on December 25, 2026. Games simulate, prepare the next town, build shaders and draw on the browser's main thread, so one long task holds up the picture, touch and menus together. In the crossings measured on a Quadro P1000, most slow frames on the phone tier came from single shader builds of 40 to 101 ms. Some tools already work beside the page: Worlds prepares tiles, Studio merges projects and TETHER's map editor runs its trial matches in one.

| Step | Work | Go on when |
|---|---|---|
| 1 · Measure | Split a frame into simulation, preparation, shader building and drawing on `phone`, `high` and `ultra`, while driving and while crossing between towns. | The table says which part is worth moving. |
| 2 · Prepare in workers | Build a town's plain data there first: roads, buildings, planting, collision and [navigation tiles](navigation.md). Hand the buffers over instead of copying them, and upload a little each frame. | The next town is ready as soon as before, with fewer frames over 33 ms and the same pictures. |
| 3 · Simulate in a worker | Traffic, crowds and police at a fixed step, a snapshot each step, the picture between two of them. | `npm run bench:sim` gives the same fingerprints as on the main thread, and the controls feel no later. |
| 4 · Draw in a worker | A trial on the starter scene, then one game: the canvas moves to a worker (`OffscreenCanvas`), the page keeps touch, menus and sound. | Slow shader builds no longer hold up touch and menus. Building shaders would still delay the picture itself, so this does not replace making fewer and smaller ones. |

- **Everything keeps working on one thread.** Browsers differ in what a worker may draw with, so test support on real devices, iPhones first. A game must not need it.
- **Shared memory comes last.** It needs two response headers (COOP and COEP) that GitHub Pages does not let us set. The first three steps only hand buffers over.
- **Risks to settle in the trial:** later input, a lost graphics device inside a worker, installed and offline play, two copies of the engine in memory on a phone, and tools that read the scene directly.

Each step is a release of its own and can be the last one if the numbers don't justify the next.

### Ray tracing trial

Proposed on December 25, 2026, for **Ultra on WebGPU only**. As far as we know, no browser lets a page use a graphics card's ray tracing hardware yet, so rays are traced in compute shaders. The engine has such a tracer (`src/webgpu/compute/bvhRt.ts`) for the fixed plaza in Render Lab. Curbside is harder: cars, people and broken things move, and towns change while driving.

It starts after wet streets reflect what is on the screen, because it only has to add what those reflections cannot show: things outside the picture or hidden behind others.

1. **Lab.** A street block in Render Lab with simple stand-ins: boxes for buildings, a coarse shape for each car. Buildings go into a tree that is built once, in a worker if [that work](#more-than-one-thread) has landed. Moving things go into a small one that is renewed every frame.
2. **One use first.** Reflections of nearby buildings and cars in wet streets and car paint, a ray or less per pixel at half resolution, only where the screen has no answer. Soft shadows from the sun come second, if there is time left in the frame.
3. **Curbside, behind a switch.** The City at night in rain, standing, driving fast and crossing into the next town.

**Keep it if** pictures and clips in motion look clearly better than the screen reflections alone, without sparkle or smearing, at 60 frames a second at 1920 × 1080 on a named card much stronger than a Quadro P1000. Nothing may compile in play, and loading may not take noticeably longer. **Otherwise** write down the numbers and stop there. All other levels and WebGL 2 stay as they are and never load it.

If browsers open the hardware to pages, measure again before building more. A whole city drawn with ray tracing is not the aim.

### Dense scenery trial

Proposed on December 25, 2026, for **High and Ultra on WebGPU only**. Models are cut into small clusters of triangles. For each cluster the graphics card picks the level of detail and skips what is hidden, as Unreal's Nanite does. The engine's code was compared with four projects, all MIT; none of them has been run here yet:

| Project | What it is | Use in the trial |
|---|---|---|
| [three-virtual-geometry](https://www.npmjs.com/package/three-virtual-geometry) 0.1.3 | A package for three.js 0.180 and later: `vg.add(model)` converts still models and keeps node materials, shadows and motion vectors. Baked files, limits on triangles, drops back to coarser detail when buffers are full. Two months old, version 0.1. | **First candidate.** It runs on the three.js the engine has now. |
| `MeshletDrawingPipeline` in [three.js](https://github.com/mrdoob/three.js/pull/35191) 0.187 and later | The same idea inside three.js, experimental. What it does not support is drawn the regular way. | **Second candidate**, after the upgrade. |
| [threejs-nanites](https://github.com/VictorZakharov/threejs-nanites) | A forest of a million trees on three.js 0.186, with phones and WebGL 2 in mind. Its library draws with materials and passes of its own. | **Ideas and figures** for foliage. Not a drop-in part. |
| [nanite-webgpu](https://github.com/Scthe/nanite-webgpu) | A renderer of its own, well explained. | Reference. |

It is meant for scanned rocks, cliffs, statues, detailed buildings, dense forest and models imported into Studio. Curbside gains little today: its models are light, and on the phone tier 0–11% of the triangles in view were hidden, against 55–73% in Render Lab's forest ([study](../OCCLUSION_STUDY.md)).

1. **Lab with the first candidate.** The forest and a new dense scene of rocks, a cliff and statues in Render Lab: as now, with the engine's own [occlusion culling](../../src/webgpu/core/occlusion.ts), and with three-virtual-geometry. Check the engine's own passes first: the depth and normals pre-pass, the view from above and the volumetric light swap in a material of their own, and a cluster mesh gets its shape from its material.
2. **Upgrade three.js** from 0.186 to 0.188 or later, as a release of its own with the full test suite and picture comparison. The engine hooks into three.js internals in `buildPieces.ts`, `compileAhead.ts`, `firstDraws.ts`, `instanceTwins.ts`, `shaderCache.ts` and `gamePipeline.ts`; check each of them first. Then the same scenes with the second candidate. It leaves batches with indirect draws, and skinned, mirrored, transparent and flat-shaded meshes, to the regular way of drawing.
3. **Measure** graphics card time, main-thread time, memory, loading time, download size and shaders compiled in play, on a GeForce RTX 5070 Laptop GPU and a Quadro P1000. Run Curbside on High as well, to see that nothing gets slower.
4. **Foliage, as a step of its own.** Leaves can't be simplified like rock. Try what threejs-nanites does: each coarser level keeps half of the leaf cards and widens them until they cover what the whole group did, measured through the leaf's outline. Its author found that the last frame's depth hides enough only near the ground, and that pictures of trees carry the far distance: without them its view from 260 m took 42.5 ms instead of 5.2 on an RTX 4070 Ti.
5. **Prepare models ahead.** Only if step 3 passes: build the clusters in [`npm run model`](model-import.md) instead of on the player's computer, with a coarse copy at the start of the file that is drawn while the rest downloads, and let Studio choose it for an imported model.

**Keep one of them if** the dense scenes take at least 20% less graphics card time than the better of the two ways we have, on both cards, with no visible popping or cracks and no slowdown in Curbside. **Otherwise** write down the numbers and stop there; the three.js upgrade stays. Phones, all other levels and WebGL 2 draw as they do now and never load it.

Drawing the smallest triangles in a compute shader stays out. The author of threejs-nanites built it and measured that it no longer pays for clusters. The scans of Stanford's Lucy that two of the projects show may not be used in anything sold, so the lab uses models of its own.

### Buildings made from rules

Proposed on December 26, 2026. The goal is what [Meadow through time](https://files.threepipe.org/s/meadow-eras-01/?r=10&era=1500) shows, light enough for a game: pick an era, pull a wall wider or a roof higher, and a whole house with its garden and rooms follows. That editor has 16 homes from the years 1500, 1900, 2000 and 2100, six footprints, seven other roof shapes, and controls for floors, wealth, upkeep, weathering, region and seed.

Today the engine fills city blocks with `MapCityBuilder`, and Curbside's houses are painted on boxes. Neither makes a building that holds up from a few steps away, or one a creator can shape.

**What to take from it.** The page offers its source under Apache 2.0, with parts under MIT. A small language of rules splits a plot into walls, floors, bays, windows and roof, and code builds each part. We may build on it if the notices stay. Its pictures and textures stay out: many were generated for that page, and ours come from the engine. It draws with WebGL and a library of its own, so the drawing is ours too.

**What stands in the way.** By its own notes one large cottage has more than 780,000 triangles, and the largest 1.3 million. Curbside's limit on a phone is 310,000 for everything in the picture.

1. **The rules.** Numbers and a seed in, plain arrays out, with no scene: footprint, floors, bays, openings, roof. The same seed gives the same bytes in Studio, in a game and on the command line. Every setting in range gives a closed building with a door that can be reached and no part through another. Collision and a walkable floor come with it.
2. **Light by design.** One recipe makes every distance: full detail close by, flat walls with drawn windows further off, a few boxes far away, and a picture of the row on the horizon, each tuned to a triangle target as the coming tree designer does. Repeated parts (windows, shutters, tiles, posts) are shared between houses. Windows show rooms without geometry until someone opens the door.
3. **Eras and age.** At first four styles from four periods, then Curbside's own: Key West houses, Port Sterling's warehouses, Palmera's hotels, mountain cabins. A year of building and a year of viewing: ivy, patched roofs, solar panels added later. Wealth, upkeep and weathering as single controls.
4. **Studio.** A building designer beside the tree designer: handles on the building itself for width, depth, floors and roof, a row of eras, colours and materials, a dice for the seed, undo in one step, by mouse and by touch. A finished design is an asset that can be placed many times, each with its own seed.
5. **Streets.** Draw a line and houses stand along it on plots of their own, facing the street, no two neighbours alike, with fences, gardens and drives, following the ground.
6. **Furnished rooms** for houses a player may enter, loaded when they come near. Walls that break use the pieces the engine is learning to make now (`breakModel`).

**Done when** a street of 40 different houses from three eras is made in Studio in five minutes and stays within 165 draws and 310,000 triangles on the phone tier with nothing compiled in play, on WebGPU and WebGL 2, and a walk from the end of the street to a doorstep shows no jump between levels. First comes step 1 with one timber cottage at all distances. If that can't look good within 15,000 triangles close by and 300 far away, stop and write down why.

Curbside's towns keep their houses until a new one, seen side by side, is clearly better.

#### More types and more control

Chosen by the owner on December 26, 2026, once the first cottage stood. A second and third style show whether the shared code really is shared, so they come before more settings.

| Step | Types | What is new for the rules |
|---|---|---|
| 1 | Key West house, corner shop with flat above | Porches and balconies, a shop front, signs, houses that touch |
| 2 · City, streets | Row house, brick walk-up with fire escapes, apartment block, small hotel, shops with flats above, diner, parking garage | Repeated floors, stair towers, balconies, open decks with ramps, roofs with machines and water tanks, corners of a block, walls without windows between neighbors |
| 3 · City, center | Office tower, glass high-rise, older stone tower with setbacks, department store, hospital, police and fire station, station hall | Base, shaft and top with rules of their own, glass fronts, setbacks, lobbies, helipads, lit windows by the hour, warning lights on the roof |
| 4 · Industry | Warehouse, factory with a sawtooth roof, brick mill with a chimney, workshop, power station, refinery, silos and tanks, container yard, cement works, cold store | Wide spans, roller doors and loading docks, pipes and walkways between buildings, tanks, chimneys that smoke, cranes, conveyor belts, fences and yards |
| 5 · Along the road and the water | Garage, gas station, motel, boathouse | Canopies, a building over water |
| 6 · Hills and landmarks | Mountain cabin, church or town hall | Steep roofs with snow, one landmark per town |

**Industry is a site, not a house.** A factory is several buildings on one yard, joined by pipes, bridges and belts, with gates, tracks for trucks and lamps. The rules place the whole site from one seed, and each part can be moved afterwards.

**Towers need their own numbers.** Close by, only the lower floors and the entrance have full detail, up to 15,000 triangles; everything above repeats a few drawn window bays. From afar a tower is a box with a lit pattern, and a skyline of 60 stays in at most 6 draws.

**Controls for all of them:** footprint (straight, L, U, corner), width, depth, floors and their heights, roof shape and pitch, window rhythm and style, door and porch, materials and a palette, wealth, wear, year, lights in the evening, signs and awnings, and a seed. Any one can be locked while the dice change the rest. Handles sit on the building itself. A setting that a type doesn't have is hidden, not ignored.

For city and industry also: floors up to 60, setbacks, share of glass, base height, roof machines, number of docks, tanks and chimneys, how busy the yard is.

Every type keeps the cottage's limits: 15,000 triangles close by, 3,000, 300, and a picture on the horizon. A mixed street of 40 from at least five types stays within 165 draws and 310,000 triangles.

### Vehicles made from rules

Chosen by the owner on December 28, 2026, for later. A vehicle designer in Studio beside the ones for trees and buildings: pick a kind, pull it longer or lower, roll the dice, and drive it.

It grows out of the night drive, which needs at least 15 vehicles from motorcycles to semis. Their bodies are to be written as functions of numbers from the start, so that the designer finds rules there and not 15 finished models.

1. **The rules.** Numbers and a seed in, plain arrays out, with no scene, as for buildings: wheelbase, length, width, height, roof line, nose and tail, doors, wheels, lamps, grille, paint. The same seed gives the same vehicle in Studio, in a game and on the command line. Every setting in range gives a closed body, wheels that turn without touching it, and doors where the seats are.
2. **Ready to drive.** With the shape come mass, axles, tire size, collision, seats, the driver's eye, lamp places, mirrors and glass, so that it runs in the engine's vehicle physics and in Curbside without more work.
3. **Kinds.** Small car, sedan, coupe, crossover, SUV, minivan, pickup, van, box truck, bus, semi with trailers, motorcycle. Later tractors, construction machines and boats.
4. **Two looks.** Realistic, and Curbside's painted style from the same numbers.
5. **Inside.** A plain interior seen through the glass for all, a full one for a vehicle that is driven from the driver's seat, loaded when someone gets in.
6. **Light by design.** Four distances from one recipe. As a start: 60,000 to 120,000 triangles for the driven one on a computer, 12,000 close by, 1,500 further off, then points of light, and a phone version within Curbside's budget.
7. **Studio.** Handles on the vehicle itself, locks, dice, undo in one step, by mouse and by touch, wear and dirt, and a test drive from the designer. Every design is ours: no real makes, badges or copies of one model.

**Done when** 12 vehicles of at least six kinds are made in Studio in ten minutes, each drives in a Curbside town, and a street of 20 different ones stays within 165 draws and 310,000 triangles on the phone tier with nothing compiled in play. First comes one sedan, seen beside the night drive's own. If it looks worse, stop and write down why.

### Rooms made from rules

Chosen by the owner on December 28, 2026, as the first of three: rooms, towns, animals. Buildings from rules are shells, with drawn rooms behind their windows. Here the door opens.

1. **The floor plan.** Same way as the shell: numbers and a seed in, plain arrays out, no scene. The rules know the footprint, the floors, where the windows, doors and stairs are, and divide each floor: entrance, hallway, stairs, then rooms by use, each with a door to the hallway, outside rooms at the windows. No room without a way in, no wall across a window. The same seed gives the same plan everywhere.
2. **What it is for.** A diner has a counter, booths, a kitchen and restrooms; a motel room a bed, a bath and a television; a walk-up flats of one to three rooms; a shop shelves, a till and a storeroom; a house a kitchen, living room, bedrooms and a bath. Wealth, wear, year and how tidy it is are settings.
3. **Furniture from rules.** A shared set of things (below), placed by what they need: a bed's head to a wall, chairs at a table, a sink where the pipes go up, a clear way of 0.8 m from the door to everything. Lamps are real lights where the tier allows.
4. **No seam.** The room behind the glass from the street and the one you walk into are the same room: same plan, same colors, same lamp on. The real one is built when somebody comes near the door and goes again behind them; on a phone one building at a time.
5. **Ready to use.** Collision, places to sit, sleep and hide, doors that open, a map for people who walk in it, rooms and openings for sound and baked light, and what holds what for collapses.
6. **Studio.** Drag a wall, swap a room's use, roll the dice for one room or the whole floor, lock what you like, walk in.

**The things in them.** About 60 to begin with, by rule and not one model each: tables, chairs, booths, beds, shelves, cupboards, counters, sinks, stoves, refrigerators, baths, lamps, televisions, curtains, rugs, pictures, plants, boxes, goods, bottles, plates, books, signs. Width, height, style, material from the shelf, wear and a seed. Each with collision, weight, what it is made of (for its sound), and three distances; the many small ones share draws. No real brands.

**Budget as a start:** a furnished flat within 45 draws and 60,000 triangles on the phone tier, nothing compiled when a door opens, no frame over 25 ms while a room is made.

**Done when** somebody walks from a street into a diner, a motel room, a flat on the third floor and a shop without a wait or a jump, 200 seeds of each have every room reachable, and the owner can't tell the rooms were not placed by hand. First step: the diner and one motel room, seen in pictures.

### Whole towns made from rules

Chosen by the owner on December 28, 2026, the second of three. It joins what is there: roads and crossings, buildings, trees, vehicles, people, and Curbside's town maker.

1. **From the land.** Given a piece of ground with its hills, water and the highway that passes, plus size, year, wealth and climate, it lays the main road, then side streets that follow the land, then blocks and lots. Streets keep to a slope a car can climb, cross water at a bridge, and all connect.
2. **Parts of town.** A main street with shops that touch, homes around it, a school, a church, a park, a gas station at the way in, industry down by the tracks or the water, farms at the edge. Each lot gets a building that fits it, facing its street, with its drive, fence and yard.
3. **Life.** Crossings with the right signs and signals, parked cars, lamps, places for people to be by the hour, street names and shop names, all made up.
4. **Yours afterwards.** The result is an ordinary Studio town: every road, lot and house can be moved, swapped or locked, and the dice change the rest. It saves as the file Curbside's town maker already plays.
5. **As big as the drive needs.** Built tile by tile from the seed, so that a town of the night drive appears down the road without a load.

**Done when** ten seeds each of a village, a small town and a city district are ones the owner would drive through, every address can be reached by car, a town of 200 buildings is laid out in under 5 s on a phone, and it stays within Curbside's budget there. First step: one small town at an exit of the night drive, streets and lots seen from above, before any building stands.

### Animals made from rules

Chosen by the owner on December 28, 2026, the third of three. One system for a dog, a deer, a horse, a cat, a cow, a crow, and animals nobody has seen.

1. **The body.** Numbers and a seed: size, length and thickness of trunk, neck, legs, tail and head, how the feet stand (paw, hoof, claw), ears, horns, build, age. Out come one closed skin, its bones, weights, collision and mass. Two legs, four, six; wings later.
2. **How it walks follows from the body.** Steps are placed on the real ground, not played back: walk, trot, gallop chosen by speed and leg length as real animals do (the ratio of speed to leg length, after Alexander), the back bends, the head stays steady. Turning, stopping, sitting, lying down, eating, looking.
3. **The coat.** Colors, patches, stripes and spots by rule, short hair as a texture, [the engine's fur](../../examples/features/fur/) close by; feathers as cards.
4. **A mind of small needs.** Hungry, tired, curious, afraid: graze, follow, flee, rest; herds from the flocks we have; dogs come when called. A deer at the edge of the headlights stops, looks, and runs.
5. **Light by design.** 40 animals in view on a phone within 20 draws and 60,000 triangles, 0.5 ms for their steps.

No animal is hurt for show: a car that comes too near makes them leap away.

**Done when** dog, deer, horse and cow each walk, trot and run over uneven ground with no foot sliding more than 2 cm, a slider turns one into the other and it still walks, and the owner recognizes each by its shadow alone. First step: a deer and a dog, side views and steps, before any coat.

### An effects system and its designer

Chosen by the owner on December 28, 2026. Today there are `ParticleSystem` (soft puffs and glows, hundreds, on the processor) and `EffectsSystem` (fire, smoke and explosions, fixed recipes). What is missing is the general one: any look, any motion, large numbers, and a place to make them.

1. **An effect is data.** One file: emitters, each with how many, where from (point, line, disc, sphere, box, the surface of a mesh, a path), how long, and a stack of behaviors. Same file in a game, in Studio and on the command line. The same seed gives the same start.
2. **The look.** Built-in shapes, your own picture, a flipbook with blending between its pictures, a small mesh, a ribbon behind each one. Facing the camera, the way it flies, or lying flat. Lit by sun, sky and nearby lamps, or glowing. Soft where it meets a wall, with refraction on strong machines.
3. **Curves over a life**, for size, color, opacity, speed, spin and light, with a range to choose from by chance.
4. **Behaviors.** Gravity, drag, wind (the world's own), turbulence without clumping, swirl, pull and push, following a path, limits, bouncing off the ground and the picture's depth, dying in water, leaving decals, setting off another effect at birth, on a hit or at the end. Fields can be shared by several effects.
5. **On the graphics chip.** Simulated in compute with WebGPU, drawn indirectly, sorted where it must be; nothing read back. One shader per kind of look, numbers in buffers: a new effect compiles nothing in play. Without compute (WebGL 2, and phones if it is quicker) the same file runs on the processor with fewer.
6. **Ordered by importance.** Budgets per quality tier and per screen, far effects slower and thinner, off-screen ones asleep but in the right state when seen again. An effect says what it costs.
7. **It fits what is there.** Drawn in the late layer, after smoothing and before bloom; sounds and lights hang on the same time line. Fire and explosions move over only when they look at least as good and cost no more. `ParticleSystem` keeps working.
8. **Studio: the effects designer.** Start from one of the ready effects or from nothing. The effect plays all the time, in a scene to choose: day, night, rain, on a car. Curves to drag with a finger, colors along a bar, behaviors as cards that go on, off and into another order, dice for one number or all, undo in one step, cost always in view. Save it, put it on any object, start it from a rule or a story.

**Twelve to begin with:** campfire, sparks from a grinder, waterfall mist, fireflies, dust in a sunbeam, falling leaves, confetti, fireworks, steam from a grate, a portal, a healing spell, a swarm of drones that forms a word. Each made with the public format only, no private code.

**Budget as a start:** phone 4,000 particles in at most 6 draws and 1 ms; High 100,000 in 1.5 ms; Ultra 500,000 in 3 ms on a strong laptop card; nothing compiled and nothing allocated in play.

**Done when** all twelve look like a game one would pay for, somebody who has never seen it makes a good campfire on a phone in five minutes, and the same file looks the same in Studio and in Curbside. First step: the format, the compute and processor versions side by side, and four effects: campfire, waterfall mist, fireworks, portal.

### A measured body for physical characters

Asked for by the owner on December 28, 2026, to come after the night drive. [DMS](../DMS.md) moves a body by physics: 21 parts, 20 joints, muscles with limits. Its proportions, weights and joint limits come from published tables and by hand, and what you see is a separate model hung on it. Can [Meta's Momentum Human Rig](https://github.com/facebookresearch/MHR) (MHR) give it a better body?

**What MHR is** (read in release 1.2.2). A human body as numbers: 45 for build, head and hands, 72 for the face, and one skeleton of 127 joints with their limits. It comes at seven levels of detail. The four we opened have 9,794, 4,918, 1,938 and 1,186 triangles. Learned corrections keep elbows, shoulders and hips from collapsing when they bend. Code and model files are both under Apache 2.0, so a game may ship with them if the notice stays.

**What it is not.** It has no motion, balance or reactions, and no clothes, hair or skin pictures. It will not make DMS move better by itself. It runs in Python; nothing of it is made for a browser.

| DMS today | With MHR |
|---|---|
| One set of proportions and weights | Lengths, volume, mass and inertia of each part worked out from the body's own shape, so that a heavy and a slim person fall and catch themselves differently |
| Joint limits by hand | Compared with MHR's limits for the same joints |
| Shoulders, elbows and hips pinch in a ragdoll | A few dozen of its 3,000 corrections, chosen for the poses DMS really reaches |
| Capsules guess at the flesh | Collision shapes fitted to the surface: fewer hands in thighs, better contact with the ground |
| The same person | Many builds and heads from one file, also for the crowd |

**Python stays at home.** A script turns the model into one small file per level of detail; the engine reads only that. Before anything else, the script's result is held against MHR's own output, vertex by vertex.

1. **Trial.** One body at 4,918 triangles, build from a few numbers, on the 21 parts of DMS. Four skin weights in place of eight, and no more than 32 corrections. Side by side with today's: a shove, a fall down steps, getting up, kneeling, arms overhead.
2. **Physics from the shape.** Mass, inertia, limits and collision shapes from the body. The realism score and the batch runs of DMS decide, not the eye alone. The learned balance and get-up are trained again only if they fall more often than now.
3. **Clothes and faces.** Fit our own clothes over the shape, and compare its face with the one we have. Ours stays if it holds up as well.
4. **Use.** Active Ragdoll Lab first, then Curbside's people, then TETHER's.

**Limits.** One file under 1.5 MB as sent for the body everyone downloads. DMS stays under 0.35 ms a character. Curbside on the phone stays within 165 draws and 310,000 triangles with nothing compiled in play.

**Done when** ten people of different build are pushed down the same steps, each falls in a way that fits their body, no joint pinches in the close-up, and the realism score is no worse than before. **Stop** after the trial if the corrections can't be told apart at three meters, or the file can't be made small enough, and keep only the measured masses and limits.

### Materials, and light that goes under the surface

Asked for by the owner on December 28, 2026, to follow the night drive.

**What is there.** Studio's materials know a color, how rough and how metallic a thing is, six patterns and a graph for those who build their own. Render Lab goes much further, with car paint, thin films, four ways to shade cloth, and a scanned head with four kinds of subsurface scattering. But that code belongs to its page: no game and no Studio project can use it. Leaves and water glow against the sun with formulas of their own.

**A shelf of materials.** Name one and it looks right by day, at night, wet and worn:

| Family | Members of the first release |
|---|---|
| Metal | Steel, brushed aluminum, chrome, copper with patina, painted and chipped, rust |
| Stone and ground | Concrete, granite, marble, brick, asphalt, ceramic tile |
| Wood | Raw, oiled, painted, old planks |
| Fabric and leather | Cotton, denim, wool, velvet, silk, leather, canvas |
| Plastic and rubber | Glossy, matte, soft touch, tire |
| Glass and film | Clear, frosted, tinted, soap film, headlamp lens |
| Paint | Plain, metallic, pearl, matte |
| Living and soft | Skin, wax, jade, milk, fruit, leaves, ice, snow |

Each is a short recipe: patterns worked out from numbers, at true size in meters, with fine grain close by and nothing that shimmers far off. Scratches, dust, dirt in the corners, wear on the edges, wetness and frost are layers that go on any of them. No downloaded picture is needed; own pictures can be used.

**Light under the surface.** One setting says how far light travels in the thing, in millimeters for each color, so that skin glows red at the ears and wax at its rim.

| Quality | How |
|---|---|
| Phone | Light that wraps softly, from a small table; a thin part lets the lamp behind it through. No extra pass |
| High | The same table by curvature, and thickness worked out ahead of time for each model |
| Ultra | A blur within the surface on the screen (Burley), only where such things are seen |

1. **Page.** All materials on spheres and on one real object each, in sun, shade, lamplight and rain, with a slider for each layer, and a corner for light under the surface: head, candle that burns, hand before a lamp, jade, a glass of milk, leaves.
2. **Engine.** The recipes move out of Render Lab into `fresnel-engine/experimental`, one shader per family so that a scene with 40 materials doesn't compile 40 times, and batching still works.
3. **Studio.** A shelf with pictures, drag onto a thing or a part of it, layers with sliders, own ones saved with the project.
4. **Use.** The lively faces first, then the night drive's cars and hands, Curbside's cars and clothes, and the building designer's walls.

**Done when** 30 materials stand side by side with good photographs and hold up, a room with 40 of them compiles at most eight shaders for them, and Curbside with skin and car paint from the shelf stays at 165 draws and 310,000 triangles with nothing compiled in play. **Costs to hold:** under 0.5 ms on the phone tier and 1.5 ms on High for the whole picture. If the blur on Ultra costs more than 1.5 ms on the P1000, the table stays for Ultra too.

### Livelier people

Chosen by the owner on December 26, 2026. People are on the screen all the time in Curbside, and they are its plainest part. The engine has modelled faces, fingers, a state machine, IK, feet that stay put and eyes on somebody by turning the head. It has no eyelids that close, no mouth that moves, and clothes are stiff surfaces on the bones.

1. **Faces.** Blinking, eyes that move before the head does, a mouth that opens while its owner speaks, and a few moods: calm, happy, angry, afraid, hurt. Small shapes on the head that already exists, driven by numbers, for the player and the people nearest. Speech opens the mouth by its loudness; no lip reading.
2. **Behavior you can read.** People look at a siren, step back from a car, shield their eyes from rain, talk with their hands, wait with their weight on one leg, check a phone, carry a bag. Two who meet nod. No two neighbors move in time.
3. **Cloth and hair that follow.** Coats, skirts, ties and longer hair swing after the body and lean with the wind, on a few extra bones or in the shader. Real cloth from [soft things](#soft-things) only for the player and only on High and Ultra.
4. **More kinds of people.** Age, build, height, skin, hair and clothes drawn by rules per town and weather: beachwear in Low Key, coats in Northpass, umbrellas in rain.
5. **Skin and fabric that take light.** Render Lab's bust has skin with light under it and four ways to shade cloth. The cheap ones (pre-integrated skin, a soft sheen) go to High, the full one to Ultra and close pictures, with a glint in the eye.

On a phone the full face is for the player and the four people nearest within about 12 m; everyone else keeps today's cost. No new draw per person, nothing compiled in play, and the simulation's fingerprints stay the same.

**Done when** clips of the same street before and after are told apart at once by somebody who isn't told what changed, and the phone tier's frame gets no more than 0.5 ms longer on the bench. Step 1 first, with a page that shows one face and a crowd of 40.

### Baked light

Chosen by the owner on December 26, 2026. Light that has bounced is what makes a room, an arcade or the underside of a bridge look real. Render Lab works it out live for one plaza (`gi.ts`), which a phone can't afford. Worked out ahead, it costs a lookup.

1. **Bake ahead.** A tool on the command line and in Studio traces sun, sky and lamps through a scene with its real shapes and materials, in workers and resumable. It stores two things: a small light picture for still surfaces, and a grid of light probes for cars, people and anything that moves.
2. **A day that passes.** Curbside's sun moves and its lamps switch on, so one picture isn't enough. Bake how much sky each spot sees and how sunlight bounces from a few directions, and mix them by the hour. Lamps have a layer of their own, for blackouts.
3. **No leaks.** Light doesn't come through a wall or a floor. Probes inside solid things are ignored, and a bridge has its own above and below.
4. **Doors and damage.** A wall that breaks or a shutter that opens falls back to the probes near it instead of keeping its old shadow.

**Limits per town on the phone tier:** 3 MB to download, 8 MB on the chip, no extra draw, at most one more texture read per surface. The same scene and seed bake to the same bytes. Without the file a game looks as it does now.

**Done when** the underside of a bridge, an arcade and a furnished room, at noon, at dusk and at night, look clearly better side by side on phone and Ultra, with no light through walls. First a lab room and one bridge of Palmera; stop if the file for one town can't stay under 3 MB.

### Ground that reacts

Chosen by the owner on December 26, 2026. Render Lab has the heart of it: a patch of mud beside the plaza keeps every track pressed into it, with heaped edges, lit walls and rain standing in the deep parts, drawn on the graphics chip for one tiny draw a frame. It also lays snow on what faces up. But the patch stays where it is and knows one kind of ground. `DeformableMudField` does the same on the processor and sends its whole picture again for every stamp. No game uses either.

1. **Render Lab's mud, set free.** Its map becomes a window of about 60 m round the camera that moves along, on the graphics chip, holding depth, wetness and what was pushed aside. Stamps go in as a short list each frame. WebGL 2 and phones get a coarser one.
2. **Five kinds of ground.** Sand, mud, snow, grass and gravel differ in how deep a tire sinks, how the edge heaps up, how long it lasts and how it looks inside. Sand by the sea is smoothed by the next wave, snow fills up while it snows, mud dries.
3. **Everybody leaves marks.** Tires with their width, slip and turning, feet left and right in step, falling bodies, crates, boats pulled ashore, blasts.
4. **It answers.** Deep snow and mud slow a car and pull at the wheel, dust or slush flies, and steps and tires sound like the ground they are on. This part is a setting of the game and off by default, so existing handling stays.
5. **Far tracks.** Beyond the window tracks stay as flat marks for a while, so a chase can be read from the road above.

**Done when** a drive over the beach at Low Key and through Northpass in snow leaves believable tracks up close and from behind the car, for at most 0.4 ms on a phone and 1 ms at 1080p on a Quadro P1000, with nothing compiled in play. First a page with all five grounds, a car and a walker.

### Five to be wowed by

The owner's words on 27 December: five advanced graphical features that make the engine a top contender. Each gets a page of its own that is good within ten seconds, works on a phone in a smaller form, and stays under `fresnel-engine/experimental` until it has been reviewed.

1. **Your own places, photoreal** (Gaussian splats). Open a scan made with a phone (`.ply`, `.splat`, `.spz`) and walk or drive about in it. Things of the engine stand in front of and behind it, with shadows on its floor. The file never leaves the device.
2. **From the street to space.** One planet, from standing on a beach to orbit without a cut: land that refines as you come down, air that thins, clouds from below and above, cities that light up on the night side.
3. **Liquids to play with.** Water, honey, slime, snow and sand from one solver of moving particles on the graphics chip, over 100,000 on a strong machine. Pour, stir, throw things in, tilt the phone.
4. **Flocks.** 100,000 starlings at dusk that turn as one and part before a falcon, and a shoal of fish that does the same before a shark.
5. **Fur you can brush.** Strands that bend under a finger, move in the wind, clump when wet and shine along their length.

Then the best of them go into the games: starlings over The City at dusk, the planet behind the title, fur on Curbside's dogs.

### Six more to be wowed by

Chosen by the owner on December 28, 2026. Townsfolk who answer with a language model on the device were turned down; [four for the ear](#four-for-the-ear) came in their place. As before: a page of its own that is good within ten seconds, a smaller form for the phone, `fresnel-engine/experimental` until reviewed, and a plain "it isn't worth it" is a good result of a first step.

1. **Everything that glows lights the world.** Any surface that glows is a light: neon, a screen, a fire, headlights, a lit window. Soft shadows and bounces, live, with nothing baked. `src/webgpu/lighting/gi.ts` has probes and a screen-space part for sunlight; this gathers from many glowing surfaces instead of a list of lamps. *First step:* one room and one street at night on High and Ultra, two ways of gathering compared (cascades of radiance; sampled lights kept from picture to picture) for time, noise and lag when a lamp is shot out. Phones keep clustered lights and baked light. *Done when* the street runs within 4 ms more on High on the P1000 at 1280 x 720, and a lamp that goes out has left no light after 0.3 s.
2. **Real hair.** Strands grown from the scalp, some hundred of them simulated and the rest led by them: they swing, lean on head and shoulders, blow, clump when wet and shine along their length. It takes the strands of `src/experimental/fur` and the cuts of `src/assets/humanoid/hair.ts`. Strands, then ribbons, then today's locks with distance; ribbons at most on a phone.
3. **Clothes that behave like clothes.** *Cloth to look at:* denim, wool, silk, leather and rain gear with their weave close by and their sheen from afar, on the shelf of materials. *Cloth that moves:* coat, skirt, scarf and hood on `ClothSim`, held by the body, with creases at elbows and knees. Wet and dirt from the weather and the ground.
4. **A living storm.** One field of wind that everything asks: trees, grass, flags, hair, clothes, rain, smoke, water and loose things. From a breeze to a tornado with its funnel, its dust and its debris; roofs come off by the piece and cars slide. The path comes from a seed, so that everybody in a game sees the same one. *First step:* the field alone, and one flag, tree, meadow and loose box that agree about the wind.
5. **Buildings that really collapse.** A building from rules knows its walls, floors and pillars. `supportGraph.ts` says what holds what; pieces come from `fracture`; what stands on nothing falls, floor by floor, and lies there as rubble one can climb. *First step:* the walk-up and the garage, one pillar at a time, the same ruin from the same seed.
6. **Take hold of time.** Pause, go back up to a minute, turn the camera round the moment, slow it down, play on from there; and a photo mode. The world is kept as states every so often and changes in between. *First step:* a car crash on a page, on the phone tier, within 60 MB a minute, and playing on from any moment without a jump.

**Order:** 1; then 2 and 3 together, after the trial with a measured body, because they need its shoulders and arms; then 4, 5 and 6. Number 6 needs nothing of the others and can fill a gap. Light, storm and hair need a real graphics card; collapse and time do not.

### Six more for the eye

Queued on December 28, 2026, at the owner's wish, so that there is always graphics work ready. A page each, the phone's smaller form, before and after, `fresnel-engine/experimental` until reviewed.

1. **Time leaves marks.** Any object, building or vehicle grows old by rule: rain streaks under the sills, moss where it stays damp and shady, rust from bolts and scratches, faded paint on the sunny side, soot over a fire, dust that the rain washes off. It asks the shape and the weather, not a painted picture, and lies as layers on the shelf of materials. *First step:* a house, a car and a bridge with a slider from new to eighty years. This is what takes the plastic look from everything made by rules.
2. **Surfaces with real depth.** Brick, cobbles, bark, roof tiles, gravel and carved stone that stand out, shade themselves and break the outline at the edge, at no more triangles. *First step:* a wall, a street and a tree in low sun; under 1 ms on High with a third of the picture covered; the phone gets the shade of it without the depth.
3. **Glass, ice and crystal.** Light bends through it and splits, thick glass turns green, frosted glass blurs with distance, two panes behind each other both count, and what falls through it colors the floor. *First step:* a bar shelf, a stained-glass window with the sun moving behind it, and a frozen lake. Built on `opticalEffects.ts` and the liquids.
4. **A shadow for every light.** Fifty lamps and headlights with soft shadows of their own, only redrawn where something moved, sharp at the foot and soft farther off. `clusteredLights.ts` and `virtualShadowMaps.ts` are there; this joins them. *First step:* the night drive's oncoming traffic and a street of lamps, at most 2 ms on High more than without; on the phone the four that matter most.
5. **Windows to elsewhere.** Mirrors that show what is really there, screens and security cameras with a live picture, and doors one looks and walks through into another world without a cut. Budgeted: each is drawn as large as it is seen, in turn if there are many. *First step:* a car's three mirrors, a wall of screens, and one door between a snowy pass and a beach.
6. **A camera with a hand behind it.** Eyes that get used to the dark, a lens with its breath and its blur, film stocks, focus that finds what matters, a crane, a drone and a shoulder, and cuts chosen for the moment (`director.ts`). *First step:* the same car chase three ways, at the press of a button: plain, as a film, as the news from the air. The lens parts of `cameraOptics.ts` are used, not made again.

**Order:** 4, 1, 2, 5, 3, 6. The night drive gains first from 4 and 5, all that is made by rules from 1 and 2.

### Four for the ear

Chosen on December 28, 2026: the owner wants more care for sound. All four stand on `SoundSpace`, `WideSound` and the mixer, make their sounds in code instead of loading them, and keep to one budget: at most 1 ms of processor time a frame together on a phone. No voices: the owner did not like the ones in Storm Rescue. Every page has a switch for before and after, and one for headphones or speaker.

1. **Rooms you can hear.** The echo comes from the place. A few rays a frame ask how far the walls are, what they are made of and how much is open sky; from that come the first echoes with their directions and the length and color of the tail. A garage booms, snow swallows, a tunnel flutters, a street answers from the other side. Sound comes round the corner and through the open door, not through the wall. *First step:* a walk through a garage, a tunnel, a forest and a small room with a ball that bounces. *Done when* people with their eyes closed tell the four places apart, and nothing jumps in a doorway.
2. **Things that sound like what they are.** A thing knows its material, size and shape from the shelf of materials, and what it sounds like follows: a small glass rings high, an oil drum low, and half a plank is not a whole one. Hit, scrape, roll, crumple, each by how hard and where, and each piece of a broken thing has a voice of its own size. *First step:* 12 materials in three sizes to tap, drop and drag. At most 24 ring at once.
3. **A place that lives by ear.** What one hears follows from what is there and what hour it is: birds that wake one after the other at dawn, crickets whose beat follows the warmth, frogs by the pond, wind that sounds different in a pine, an oak and dry grass, rain by what it falls on (tin, leaves, water, an umbrella), a town that hums far off. They fall silent when somebody runs past. *First step:* a night and a morning by a pond, 24 hours in two minutes.
4. **A mix that listens, and ears that can be hurt.** Out of a hundred sounds the ones that matter now stay clear, and the quiet ones step back before a blast instead of being drowned in it, as in a film. After a blast close by the ears ring and the world is dull for a moment; under water, behind a helmet and in a car it changes as it should. One switch each for phone speaker, headphones and big speakers. And a quiet ring on the screen shows from where a sound comes, for those who do not hear it. *First step:* a street with 100 sounds and one mission's worth of things to notice.

**Order:** 1, 3, 2, 4. First into the games: rooms into Curbside's garage and tunnels, the living place into Test Lake and the night drive's rest stops. Levels and spectra can be measured here; whether it sounds good is for the owner's ears.

### A sound studio

Asked for by the owner on December 28, 2026: general tools for sound. Today `Mixer` has channels with a volume, ducking and a limiter; reverb, delay and chorus are built into the music engine, and echo into `SoundSpace`, where nothing else can use them. Now they become parts of the engine that any sound can go through, and a desk in Studio to work them.

1. **Busses and sends.** Channels gather in groups (music, engines, weather, people, buttons), groups in groups, and each can send a part of itself to a shared effect. Mute, solo, volume, side. Games that use `Mixer` today go on unchanged and sound the same, measured.
2. **Equalizer.** Up to eight bands: bell, shelf, low and high cut, notch; and one that follows the sound (a band that steps back only when it gets too loud).
3. **Dynamics.** Compressor with a side input, gate, expander, limiter that looks ahead, a transient shaper, and three bands of compression for the whole mix.
4. **Effects.** Reverb (made in code, and from an impulse of your own), delay in time with the music, chorus, flanger, phaser, tremolo, drive and tape, bit crusher, pitch shift, stereo width, filter that sweeps, and an old telephone, radio and megaphone as ready chains.
5. **Changes over time.** Curves for any knob, and *snapshots*: the whole desk as it is in a menu, in a tunnel, under water, in slow motion, with a soft way from one to the next. Any knob can follow a value of the game, such as speed, health or rain.
6. **Meters.** Level, true peak, loudness (the measure in `loudness.ts`), spectrum, how wide the sound is, and what each effect costs.
7. **The desk in Studio.** Faders, an equalizer to pull with a finger over the live spectrum, a rack of effects in any order, presets, before and after, undo, save in the project. Drop in a sound of your own or a song from the music editor and hear it at once. It works on a phone held upright.
8. **Out as a file.** The mix, or each channel by itself, as WAV.

Nodes of the browser come first. An `AudioWorklet` only for what they cannot do (look-ahead, gate, pitch, crusher), loaded when it is used. An effect that is switched off is taken out of the chain and costs nothing. Three levels of quality; a phone keeps to two reverbs for everything.

**Done when** the same mix sounds alike in Chromium, Safari and Firefox (within 1 dB per band where it can be measured), nothing clicks when a knob is turned, an effect comes or a snapshot changes, 32 channels with an equalizer each, eight effects and two reverbs run without a dropout on a phone, and Curbside's radio, tunnel and pause menu use it. **Order:** 1, 2, 3 and 6; then 4 and 5; then 7 and 8. [Rooms you can hear and the mix that listens](#four-for-the-ear) stand on 1 to 5.

### Better grass

Today Curbside's grass is painted on the ground, and nothing stands up. The meadow in Render Lab has real blades, but no game uses them. One grass for the whole engine replaces both:

1. **Blades that grow in clumps**, each with its own height, lean and bend, moved by the same wind as the trees.
2. **It belongs to the ground.** The root takes the color painted there. Farther out only the paint remains, with no visible border.
3. **Kinds**: mown lawn, verge, meadow with flowers, beach grass and stalks in the snow.
4. **It reacts.** Tires and feet press it down, together with [ground that reacts](#ground-that-reacts).
5. **Curbside first**, on every level: about 45,000 triangles within 18 m on a phone, more and farther on High and Ultra. It stays off until the pictures and the timings are reviewed.

### Soft things

Chosen by the owner on December 26, 2026. `ClothSimulation` has a sheet with pins, wind and one ball to hit, built on the processor. Curbside's awnings sway in the shader. Nothing hangs from a rope.

1. **Ropes and cables.** A chain of points with length and weight between two ends that may move: mooring lines, power lines, lights on a string, a tow rope that pulls. Many share one draw.
2. **Sheets.** Flags, awnings, washing, tarps, sails and curtains with wind from the engine's weather, gravity, collision with a few simple shapes and the ground, and folds that don't pass through each other where it shows.
3. **They come loose.** A pin gives way above a set pull: a car tears an awning off, a storm takes a tarp, a line snaps. Sheets can rip along their mesh.
4. **Two ways to run it.** Near things are simulated, on a worker or on the graphics chip, whichever measures better. Everything further off sways in the shader, and the change can't be seen. At rest it sleeps and costs nothing.
5. **Balloons and cushions** that dent and spring back, last and only if the rest is light enough.

**Done when** a harbour with 12 flags, 20 lines, 6 awnings and a tarp in a rising storm runs on the phone tier for at most 0.7 ms of processor time, gives the same result from the same seed, and nothing jitters or falls through the ground. Ropes first, because Storm Rescue and the harbours need them.

### Who does what, and in which order

Water, trees, cottages and the unloading of the main core are finished first. Each first step below is a trial on a branch with a page of its own; it is reviewed before the next one begins.

| Order | Work | Needs |
|---|---|---|
| 1 | Buildings, types of step 1 | The cottage, reviewed |
| 2 | Livelier people, faces | Nothing |
| 3 | Ground that reacts, the page | A real graphics card for timing |
| 4 | Road and landscape tools, roads and crossings | Surface snapping's search |
| 5 | Soft things, ropes | Nothing |
| 6 | Baked light, a room and a bridge | A real graphics card, and buildings with rooms to profit |

### Proposed quality profiles

| Feature | Mobile Lite | Mobile High | Desktop | Ultra |
|---|---|---|---|---|
| Target FPS | 30 | 60 | 60 | 60+ |
| Shadows | Simplified | Dynamic | Cascaded | High resolution |
| Reflections | Probes | Hybrid | Screen space + probes | Enhanced |
| Clouds | Lightweight | Temporal | Volumetric | Higher sample count |
| Vegetation | Sparse | Moderate | Dense | Very dense |
| Lighting | Mostly baked | Hybrid | Dynamic | Enhanced indirect light |
| Geometry | Aggressive LOD | Balanced | Detailed | Maximum detail |

The same project should scale automatically while preserving gameplay, visibility of objectives and collision behavior. Let users override the selected profile. Verify each tier on hardware before advertising a performance target.

## 12 · Platform and ecosystem

- **Multiplayer** — Extend TETHER trials into replicated components, prediction, reconciliation, lag compensation, reconnects, dedicated builds, matchmaking, load tests and server monitoring.
- **Team workflows** — [Built for work on files](studio-teamwork.md): comparing and merging two versions of a project in Studio, on the command line and as a git merge driver, and shared libraries of prefabs, components, scores and interfaces with versions. Not yet: editing together at the same moment, libraries of whole scenes or worlds, and merging the drafts that single editors keep outside a project.
- **Distribution** — Ship incremental content updates, rollback tools and crash diagnostics. Evaluate packaged desktop and native mobile targets against maintenance cost and measured demand.
- **Extensions** — Publish plugin lifecycle rules, compatible versions, example importers, templates and an installation workflow. Verify a third-party plugin through an engine upgrade.
- **Learning** — [Built](learning.md): a searchable reference of all entry points that works offline, an example or a running test for each supported export, three [starter games](studio-first-game.md), and a [tutorial](first-release.md) from an empty folder to an installable game that CI follows step by step. Not yet: examples for most experimental exports, limits written for each export instead of each module, and a second tutorial with game code.
- **Documentation** — [Contents, rules and steps](documentation.md) of the guides and examples at `/docs/`.

## Execution and evidence

| Project | What to verify repeatedly |
|---|---|
| [Curbside](curbside.md) | Wet-street driving, police pursuit, vehicle damage, NPCs, missions and mobile controls. |
| [TETHER](tether.md) | First-frame visibility, combat, animation, traversal and multiplayer behavior under latency. |
| [Fresnel Bay](bay.md) | Weather, streamed scenery, water, physical characters and rendering scalability. |
| Storm Rescue | Independent creation, portability, publishing, content updates and documentation quality. |

Suggested initial allocation of engineering effort is 30% Studio and creation tools, 20% architecture and reliability, 15% animation, physics and AI, 15% rendering, 10% flagship integration and 10% documentation, SDK and publishing. Review the split after RC50 using measured failures and creator feedback.

For each milestone, record the owner, commit, test commands, device results, playable proof, known gaps and rollback instructions. Keep release changes under one owner while contributors work on separate branches. Close a milestone when someone else can reproduce its acceptance test.
