# Fresnel Engine plan

[Documentation](docs/README.md) · [Support matrix](docs/roadmap/support.md) · [Production milestones](docs/roadmap/production-plan.md) · [Archive](docs/archive/README.md)

**Next decision — can a developer ship and maintain a browser game using the public package?** Finish mobile recovery and collect hardware evidence first. The 9.0 release review also needs a working external game, compatible saves and a tested rollback.

Reviewed against [main at 4a01289](https://github.com/pydron-bot/fresnel-engine/tree/4a01289) on December 23, 2026. The [engine](CHANGELOG.md) is at 9.0.0-rc.50, [Curbside](examples/curbside-city/CHANGELOG.md) at 0.99.25 and [TETHER](examples/tethered/CHANGELOG.md) at 0.31.3. These are source versions. Check [Pages deployments](https://github.com/pydron-bot/fresnel-engine/actions/workflows/pages.yml) before attributing a device result to a build.

## Next work for 9.0

The RC48 audit added blank-canvas detection and protected newer saves on rollback. RC49 added loading diagnostics. RC50 reduced shader preparation. **Mobile qualification remains open.** The reported iPhone session lasted 3.6 minutes. The two RC49 loads of 11.3 and 22.5 seconds give us a comparison for the next runs.

| Order | Work | Evidence to collect |
|---|---|---|
| 1 · RC49–50 | [Record device sessions](docs/roadmap/support.md#measure-a-device) on an iPhone 15 Pro, midrange Android, integrated laptop and gaming laptop. Try WebGPU and WebGL 2 wherever available. | Cold and warm startup, first scene and input, renderer, quality changes, median and p95 frame time, stalls and memory for 15 minutes including the last five. Compare again after warm-up. |
| 2 · RC50 | [Mobile reliability](docs/roadmap/production-plan.md#hardware-and-release-checks) is built and checked in Chromium for both games: two thumbs, rotation, safe areas, the background and renderer loss (`npm run test:curbside:phone`, `npm run test:tether:phone`). Repeat it on an iPhone and an Android phone, with a real call and real memory pressure. | Launch TETHER in portrait without rotating. Tap Curbside’s camera while holding the accelerator. Return from another map, resume sound and recover a visible scene with progress intact. |
| 3 · RC50 | The [game and Studio checks](docs/roadmap/support.md#renderers-and-pages) that had to be run by hand run in CI. Listening, sustained device performance and heat [stay with a person](docs/roadmap/support.md#left-to-a-person). | Two full runs took 10 and 13 minutes on GitHub, from 14 to 20 before. The longest job, `smoke`, has since been split three ways instead of two. Give each new check a job when it lands. |
| 4 · RC51 | The [compatibility rules](docs/roadmap/compatibility.md) for the [SDK](docs/roadmap/packaging9.md) and [saved formats](docs/roadmap/support.md#saved-files) are written, and tests hold every release to them. Run `npm run api` when exports change, and add a fixture with each new format version. | Clean NodeNext and Bundler consumers build. Old fixtures migrate and round-trip. A future file survives opening an older build. |
| 5 · RC52 | [Visual comparisons](docs/roadmap/support.md#compare-pictures) and regression tests for [Worlds](docs/roadmap/studio-worlds.md), [Director](docs/roadmap/director.md) and touch editing run in CI. Renew the pictures with each change that is meant to show, and give every new map a view. | A broken material or missing model produces a useful image diff. Crossing tiles repeatedly releases resources. Interrupted imports and edits recover. |
| 6 · RC53 | Publish a small game outside this repository using installed exports. Begin [Storm Rescue](docs/roadmap/production-plan.md#independent-game-test--storm-rescue) here. | Rebuild from a clean checkout, play offline, update while preserving a checkpoint, then roll back safely. Record any internal imports or undocumented setup. [Built and checked on every push](docs/roadmap/external-game.md). Still to do: a public address and a session on a device. |
| 7 · RC54 | Hold the [stable release review](docs/roadmap/production-plan.md#90-stable-decision). | Agree budgets from device runs, document gaps, publish migration and support notes, and link the independent build and rollback results. |

The proposed frame targets are 33.3 ms at 30 FPS on phones and 16.7 ms at 60 FPS on laptops. The [device matrix](docs/roadmap/support.md#devices) records qualification. Passing the software-rendered Curbside checks of 165 draws, 310,000 triangles and zero in-play pipeline builds only covers that workload.

## The fourteen engine projects

Use this table to pick up the original workstreams. Each row identifies the next useful test or implementation. The [original scope](docs/archive/roadmap/FRESNEL_ENGINE_ROADMAP.md) and [milestone reports](docs/archive/README.md#original-engine-roadmap) preserve the earlier decisions. The release order above takes priority.

| Project | Next work | Implementation and evidence |
|---|---|---|
| 01 · Serialization | Exercise migrations and stable references across scenes, world archives and editor projects. | [Project and asset formats](docs/roadmap/assets.md) · [World files](docs/roadmap/studio-worlds.md#whole-world-files) |
| 02 · Profiling | Measure sustained hardware performance, loading, memory and profiler overhead. | [Frame pacing](docs/roadmap/frame23.md) · [Phone budgets](docs/roadmap/mobile-budget.md) · [Simulation cost](docs/roadmap/simulation-cost.md) |
| 03 · Assets | Generate target-specific LODs, collision and compressed textures. Preserve overrides on Blender reimport. | [Import pipeline](docs/roadmap/assets.md) · [Blender sources](scripts/blender/source/README.md) |
| 04 · Studio | Bring rules and dynamic physics to tiled Play. Exercise model transforms, cross-tab recovery and edits across tiles. | [World limits](docs/roadmap/studio-worlds.md#limits) · [Recovery](docs/roadmap/studio-recovery.md) |
| 05 · Physics tools | Inspect dynamic contacts and edit rounded colliders. Verify recorded contacts after replay. | [Wall walkthrough](docs/roadmap/physics.md) |
| 06 · Streaming | Stress dense, disk-backed cells and measure GPU residency over repeated traversals. | [Streaming](docs/roadmap/streaming.md) · [Amber Reach](docs/roadmap/stream21.md) |
| 07 · Destruction | Author arbitrary fracture meshes and support relationships. Recheck collision and navigation after a breach. | [Debris and clearance](docs/roadmap/destruction.md) · [Rigid fragments](docs/roadmap/rigid8.md) |
| 08 · Animation | Generalize directional blends, masked layers and retargeting across rigs. | [Motion](docs/roadmap/motion.md) · [Reach while walking](docs/roadmap/reach18.md) |
| 09 · Materials | Validate more render passes, asset references, project reload and device loss. | [Material editor](docs/roadmap/studio-materials.md) · [Signals](docs/roadmap/studio20.md) |
| 10 · Navigation | Test polygon navigation across streamed cells, moving obstacles and narrow corridors. | [Crowd crossing](docs/roadmap/crowd19.md) · [Path clearance](docs/roadmap/destruction.md) |
| 11 · IK and DMS | Test uneven ground, repeated pushes, impact handoff and strict walking. Report assistance and recovery separately. | [Workbench](docs/roadmap/workbench.md) · [Open DMS work](docs/dms/ROADMAP.md) · [Fall recovery](docs/roadmap/fall.md) |
| 12 · Vehicles | Calibrate grip, steering and damage across vehicle classes, touch devices and controllers. | [Driving course](docs/roadmap/curbside-drive.md) · [Four-wheel tests](docs/roadmap/driving16.md) |
| 13 · Weather | Compare local wind, storms, precipitation and lighting in game. Profile wet third-person driving against the dry route on hardware. | [Storm fronts](docs/roadmap/stormFront.md) · [Cloud formations](docs/cloud-formations.md) · [Research questions](docs/SKY_CLOUDS_TODO.md) |
| 14 · Replication | Measure latency, loss and bandwidth between devices. Prove reconnects, authority and authenticated hosting before public operation. | [Loss trials](docs/roadmap/replication-trials.md) · [Relay](docs/roadmap/sync22.md) · [TETHER limits](docs/roadmap/tether-quick.md#limits-and-authority) · [Shared server](docs/roadmap/tether-frontier.md#the-shared-server-in-testing) |

## Games and test scenes

- **Curbside** — Use [Port Sterling](docs/roadmap/curbside-studio.md#port-sterling) and the City for driving, traffic, pursuit, destructive impacts and phone controls. Check that roadside incidents leave a way through and that each district’s pedestrians appear in the right place. Before replacing the original, rehearse [save transfer, offline update and rollback](docs/roadmap/curbside-standalone.md), check all five maps and verify the [After Hours](docs/roadmap/curbside-afterhours.md) routes. Revisit older map and weather discrepancies only where they still reproduce.
- **TETHER** — [The Frontier](docs/roadmap/tether-frontier.md) (0.32) adds squad orders, vehicles to call and fly, and a war between the arenas. Play it on a phone: the Kestrel, the tactical map and the length of a match need a person. Decide whether to finish the [shared server](docs/roadmap/tether-frontier.md#the-shared-server-in-testing) for 32 a side or take it out. Run [Rift Crossing](docs/roadmap/tether-front.md), [traversal](docs/roadmap/tether-traversal.md), [Quick](docs/roadmap/tether-quick.md) and [offline startup](docs/roadmap/tether-standalone.md) through first launch, rotation, interruption and recovery.
- **Fresnel Bay** — Use the [walkthrough](docs/roadmap/bay.md) for repeatable weather, water, vehicles, characters and streaming comparisons. Match camera, backend, resolution, tier and weather before comparing images.
- **Exo Genesis** — A [proposed parallel port](docs/roadmap/exogenesis-port-plan.md), separate from 9.0 qualification. EX01–03 pin the reference, prove continuous zoom and deterministic worker replay, then deliver Touchdown with drone selection, solar construction and cryo recovery. EX04–12 cover economy, units, population, space travel, campaign and competitive modes. EX13–16 cover save migration, offline play, mobile UI, Studio and visual review. Preserve the original until [parity and release checks](docs/roadmap/exogenesis-port-plan.md#verification-and-release) pass.

## After 9.0

These are proposed milestones. The [production specification](docs/roadmap/production-plan.md) holds the acceptance tests and proposed project layout.

| Horizon | Sequence and decision |
|---|---|
| 10.0–10.3 · One Studio project | The [project](docs/roadmap/studio-project.md) with its manifest, stable IDs, migration and recovery is in Studio, with one [workspace](docs/roadmap/studio-shell.md) for scenes, [interfaces](docs/roadmap/studio-ui.md), [components, prefabs and variants](docs/roadmap/components.md). [Model reimport](docs/roadmap/model-import.md) works from code and the command line, but has no page in Studio and no Blender add-on yet. Next: that page, and behaviors in the editor. Edits and references must survive transfer to another device. |
| 10.4–10.7 · Author gameplay | Compare physics backends, then connect [animation](docs/roadmap/animation.md), which is built and experimental but in no game yet, navigation, AI and responsive UI. Test the same interaction across tile boundaries with touch and gamepad. |
| 10.8–10.9 · Publish | Studio and the `fresnel` command [publish the same game](docs/roadmap/studio-publishing.md), byte for byte, as a web page, an installable app or one file, from [three starters](docs/roadmap/studio-first-game.md), with [extensions](docs/roadmap/studio-extensions.md) that add settings. A scene can have one [mission](docs/roadmap/studio-missions.md) with a cutscene, replies, objectives and a checkpoint. Next: missions in tiled worlds and in Curbside from a project, and games that need code of their own. Another creator should change and republish Storm Rescue without an engine edit. Decide on visual scripting after observing that workflow. Then [surface snapping](docs/roadmap/production-plan.md#surface-snapping): objects stand on terrain, models and walls, several at a time. |
| 12 · Teams and learning, started | Two people can [compare and merge a project](docs/roadmap/studio-teamwork.md) and share versioned libraries through files, in Studio and on the command line. The [API reference](docs/roadmap/learning.md) is searchable and works offline, and a [tutorial](docs/roadmap/first-release.md) goes from an empty folder to an installable game. |
| 11 · Fidelity and simulation | Compare lighting, terrain, vegetation, water, weather, characters, vehicles, damage and effects on matched scenes. Require a measured cost and fallback for each [quality profile](docs/roadmap/production-plan.md#proposed-quality-profiles). Treat [technique ideas](docs/GDC_FEATURE_IDEAS.md) as research candidates. Move work off the main thread [in four measured steps](docs/roadmap/production-plan.md#more-than-one-thread): preparing towns, then simulation, then drawing. Try [ray traced reflections](docs/roadmap/production-plan.md#ray-tracing-trial) on Ultra, after the screen-space ones. Try [clusters of triangles for dense scenery](docs/roadmap/production-plan.md#dense-scenery-trial) on High and Ultra, with three-virtual-geometry first and three.js's own after an upgrade. |
| 12 · Platform and teams | Prove production multiplayer, incremental updates and extension compatibility. Two people editing one project at the same moment is not built. Ask an external team to upgrade both a project and a plugin. |

## Beside Unreal, Unity and Godot

Asked for by the owner on December 30, 2026. The list below is a first one, from a search of this code. A comparison checked against the official documentation of the three engines comes first and may change the order.

| Gap | First useful version |
|---|---|
| Game logic without code | Events, conditions and actions as cards in Studio, saved in the project |
| Animation graph editor | States, blends and masks drawn in Studio, for the state machine that exists in code |
| Menus and HUD | Layouts for phone and computer, with focus, themes and data bindings |
| Languages | Text tables, plurals, fonts for each script, a preview in every language |
| Faces that act | Expressions and mouth shapes on the Director's timeline |
| Asset pipeline | One command: LODs, meshopt, KTX2, with a report of size and memory |
| Profiler recordings | A recording from a phone, opened and compared in Studio |
| Playing together | A room by code, with authority, reconnect and loss tests |
| Very dense geometry | Triangle clusters picked by size on screen, with a fallback |
| Motion matching | Natural starts, stops and turns from a small set of clips |

**Detail that follows speed** is tried beside it: load ahead in the direction of travel first, then a lower resolution in fast turns, coarser effects where the picture moves fast, and a gentle LOD bias. Browsers offer no hardware variable rate shading. Each keeps its place only with a measured gain.

## Maintaining this plan

Update this file when priorities or acceptance criteria change. Put detailed procedures in the [guide for that subsystem](docs/README.md), measurements in the support matrix or linked evidence, and shipped changes in the appropriate changelog. Record the owner, revision, test commands, device, playable proof, limits and rollback path for each release decision. When a plan is superseded, carry forward unresolved work here and add the old document to the [archive index](docs/archive/README.md).
