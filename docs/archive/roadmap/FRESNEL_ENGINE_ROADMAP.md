# Fresnel Engine | 14-project development roadmap

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

Original planning baseline 23473a6 · Engine, tools, tests and documentation

The integrated scope now includes the Engine Features showcase, DMS follow-up and opt-in Curbside and Tethered examples. See [current status](ENGINE_ROADMAP_PROGRESS.md) for shipped increments and outstanding acceptance checks. The original sequencing and scope below are retained for history.

## Start here

The first deliverable is a browser editor that can author a small scene, save it, reopen it and play it through the engine without changing the original. This tests the reusable parts that streaming, destruction and replication will need. Prove that workflow before investing in advanced authoring panels or a general plugin framework.

This document is an implementation backlog. All projects below are proposed. Existing capabilities are identified in each section. IDs are stable and priority is the recommended sequence, independent of project size. Dependencies apply to first releases. Later integrations have their own prerequisites so a long research task never blocks an unrelated first release.

| ID | Project | Priority | Requires | First useful result |
|---|---|---|---|---|
| 01 | Save/load and world serialization | P0 | — | Validated scene round trip |
| 02 | Engine performance profiler | P0 | — | Comparable CPU and GPU captures |
| 03 | Asset import and optimization pipeline | P0 | 01 | Portable GLB catalog |
| 04 | Fresnel Editor | P0 | 01, 03 | Edit, save, reopen and play |
| 05 | Physics debugging and visualization | P1 | 02 | Runtime collider inspection |
| 06 | World streaming and spatial partitioning | P1 | 01, 02, 03 | Budgeted cell loading and eviction |
| 07 | Destruction and fracture physics | P1 | 01, 02, 05 | Breakable wall with a real opening |
| 08 | Animation state machines and blend trees | P1 | — | Predictable blended locomotion |
| 09 | Material and shader editor | P2 | 03, 04 | Portable material presets |
| 10 | Navigation meshes and dynamic pathfinding | P2 | 05, 06 | Path queries across loaded cells |
| 11 | Procedural animation and IK | P2 | 05, 08 | Planted feet and constrained reaches |
| 12 | Advanced vehicle physics | P2 | 02, 05 | Measured optional handling model |
| 13 | Weather and environmental simulation | P2 | 01, 02 | Reproducible weather and surface state |
| 14 | Multiplayer replication framework | P3 | 01, 02, 06 | Two clients converge under simulated loss |

P0 establishes authoring and measurement. P1 introduces runtime features with independent tests. P2 connects specialized tools and simulation. P3 follows stable entity identity, snapshot and spatial contracts. These priorities express sequencing, not calendar estimates.

## Worktree and ownership rules

- Every implementation agent uses its own Git worktree and named branch. Never work directly in the primary checkout or another agent's worktree. Inspect existing branches and worktrees before selecting a path. Start from the integration revision containing the required prerequisites. Record the exact base.
- This planning branch is `codex/engine-roadmap`. The other agent owns the DMS plan, `FRESNEL_ENGINE_PROGRESS.md`, scene transition repair, DMS benchmarks and controller work. Leave their files and baselines alone. Read their most recent progress before integrating. An untracked plan in another checkout will not appear automatically here.
- Coordinate edits to package exports, shared config, rendering lifecycle, profiler instrumentation, physics interfaces and humanoid adapters. Use narrowly scoped modules and fixtures first. Assign a single integrator for shared files. No barrel-export churn in exploratory branches.
- Keep a separate per-project record in `docs/roadmap/NN-progress.md` with status, base revision, completed checks, risks and next action. Commit each independently testable milestone separately. Leave merging to the coordinating agent or maintainer.
- Use existing repository conventions and check local instructions. Worktree dependencies may be absent. Use the lockfile and a compatible Node version. Do not copy generated outputs or share writable caches with another worktree.

## First delivery sequence

1. **01A** — Write the smallest valid document and two invalid fixtures. Implement validation and round-trip tests. Agree on entity and asset IDs before splitting the work.
2. **02A and 03A** — Capture a synthetic workload and import one locally generated GLB. The profiler can proceed independently of 01. Use an asset placeholder until the catalog is ready.
3. **04A** — Render the document, select a primitive and change its transform through one undoable command. Build this against the draft 01 contract while 03 is underway.
4. **04B** — Add model placement, save/reopen, isolated play mode and browser tests. Finish 03 before declaring the editor release complete.
5. **Integration checkpoint** — In a fresh browser session, restore a saved scene containing a parented mesh, a light, an imported model and a collider. Move the parent, undo, redo, play 60 fixed steps, stop, export and reimport. Compare canonical authored data and runtime placement. Capture a performance trace and verify resource counts settle after repeated cycles.

## Shared design decisions to settle early

- Keep authored scene data, mutable runtime state and local editor preferences separate. Give each entity a stable string ID independent of object references, display names, array order and runtime ECS handles. Use stable asset references with revision metadata.
- Document the engine's actual axes, units and forward direction in the schema. Use local transforms, normalized quaternions and explicit parent IDs. Define world-space conversion in one module. Reject nonrepresentable transforms or explain any approximation.
- Build simulation and document tests without a renderer. Treat render objects, GPU handles, listeners and asynchronous jobs as owned resources with explicit release. Viewport tools consume the same engine adapters as runtime loading.
- Version persisted formats independently from network protocols. Define behavior for missing assets, unknown components and future versions. Avoid silent data loss. Only commit validated replacements to a live world.
- Use seeded input and fixed ticks for reproducible experiments. Compare floating-point results with declared tolerances. Do not assume bit-identical simulation across devices.

## 01 — Save/load and world serialization

**Reuse** `src/core/storage.ts` for preferences and small saves. Inspect `src/core/ecs.ts` for runtime identity. Keep browser storage out of the portable codec.

**Build** a versioned JSON scene document with roots, nodes, local transforms, asset references and a small component set for primitives, lights and collider descriptions. Write parse, validate, migrate, canonicalize and instantiate functions. Validate duplicate IDs, cycles, orphan links, invalid numbers and component fields before changing the active world. Implement explicit subtree deletion and reference remapping for duplication. Later add runtime deltas keyed to the source scene revision.

**Pass** when two successive round trips stabilize, sibling order survives, malformed imports leave the previous world intact, and cloning a parent does not alias its children. Include a fixture for future-version rejection and a migration test when the format evolves.

## 02 — Engine performance profiler

**Reuse** `src/ui/profiler.ts`, `src/core/frameStats.ts`, `src/webgpu/core/perfProbe.ts` and `src/webgpu/core/gpuLeaks.ts`. Inspect existing capture support before adding instrumentation. The DMS agent owns character-specific benchmarks.

**Build** optional named timings for simulation, loading, scene updates and rendering. Export bounded captures with revision, machine, backend, resolution, quality, warm-up, frame count, median, p95, p99, memory estimates and hitch reasons. Separate GPU timings from CPU submission time. Mark unsupported counters unavailable.

**Pass** when a seeded injected stall appears in the expected scope, capture storage stays bounded, disabling capture removes its listeners, and identical workloads can be compared. Measure overhead enabled and disabled. Do not set CI timing thresholds until run-to-run noise is measured.

## 03 — Asset import and optimization pipeline

**Reuse** `src/assets/gltfLibrary.ts`, `src/webgpu/core/meshLod.ts` and the asset-credit conventions. AssetLibrary already shares geometry and textures and permits fallback. Surface fallback explicitly to authors.

**Build** a deterministic catalog generator for local self-contained GLBs. Record stable ID, source revision, portable path, bounds, materials, clips, dependencies, provenance and warnings. Validate input before publishing derivatives. Add optional offline texture resizing, compression and LOD generation after recording source quality and size. Never overwrite originals. Define which resources are shared and which are instance-owned.

**Pass** when a second unchanged import produces no diff, moving a source preserves references through an explicit remap, broken models report actionable errors, and removing one clone leaves another renderable. Verify that exported projects reopen without browser-local object URLs.

## 04 — Fresnel Editor

**Build location** — Prefer a standalone `tools/editor/` with its own Vite entry, development command, production output and strict TypeScript configuration. The existing Vite root is `examples` and the engine tsconfig covers `src`. Include tool sources in an explicit check. Keep editor dependencies out of shipped engine bundles. Reuse `GamePipeline`, `GameSky`, `EngineLoop`, AssetLibrary and 01. The existing game-specific editor is outside scope.

**04A — Write and inspect.** Place hierarchy and asset browser on the left, a large 3D viewport in the center, inspector on the right and save/play controls above. Provide empty, dirty, loading and error states. Use a panel ResizeObserver, explicit pipeline sizing and camera aspect updates. Test whole-window resize and panel drag because GamePipeline also listens to viewport changes. Support orbit, pan, focus, picking, translation, rotation, scale, snapping and keyboard numeric entry. Keep helpers unpickable. Selection must agree between tree and viewport.

**04B — Preserve and play.** Route property changes, reparenting, duplication and deletion through reversible commands. One drag produces one history entry. Escape cancels a drag. Preserve world transform on reparent when representable. Provide explicit import/export and separate crash recovery. Start play from a fresh runtime instance. Pause, single-step one fixed tick and stop without writing transient state into the document. Discard stale asynchronous loads after stop or scene replacement.

**04C — Extend later.** Add light and environment controls, then collider handles through 05, material presets through 09, terrain brushes after 06 defines tile ownership, and navigation overlays through 10. Terrain edits need undoable sparse height changes, shared edge reconciliation and collision invalidation.

**Pass** the integration checkpoint plus browser tests for shortcuts while typing, duplicate names, missing assets, recovery after failed import, panel resize, high pixel density, repeated play/stop and resource cleanup. Test WebGPU and WebGL 2 when available. Provide a keyboard route for common operations.

## 05 — Physics debugging and visualization

**Reuse** `src/physics/collision.ts`, existing debug diagnostics and 02. CollisionWorld uses XZ footprints with vertical extents. Do not depict it as an unrestricted 3D rigid-body solver.

**Build** an optional read-only snapshot and overlay for box, oriented box and circle shapes, base heights, contacts, query rays and entity IDs. Add selection filters, pause inspection and one-frame capture. Reuse this adapter for editor handles. Expose DMS data only through an agreed read-only interface.

**Pass** when visualized extents match collision queries including legacy height defaults, rotating the camera leaves data unchanged, and simulation traces match with the overlay on and off. Verify zero retained overlays after teardown.

## 06 — World streaming and spatial partitioning

**Reuse** TerrainSystem, PropInstancer, mesh LOD, spatial hash and 01 identities. Assign each entity one owning cell. Index overlaps separately.

**Build** a headless residency planner with load and eviction radii, priority and per-tick work limits. Add asynchronous loading, generation checks for stale responses, cancellation, reference-counted resources and persistence of changed entities. Follow with velocity-based prefetch, simulation tiers, hierarchical LOD and floating origin only after measuring precision loss.

**Pass** repeated boundary crossings, negative coordinates, rapid teleports, failed loads and a return to an edited cell. Show bounded resident memory, no duplicate colliders and stable IDs across rebasing.

## 07 — Destruction and fracture physics

**Reuse** world/breaches, physics/debris, vfx/destruction and CollisionWorld. Existing facade damage intentionally leaves collision intact. Add a separate opt-in breakable component.

**Build** a prefractured panel with material thresholds and a support graph. Apply damage once per event. Detach unsupported fragments and update collision at a tick boundary. Pool visual debris independently of persistent structural damage. Add runtime mesh slicing only after authored fracture is reliable. Reconcile navigation after 10.

**Pass** when the same ray hits before damage and passes through the opening afterward, adjacent pieces still block it, replay produces the same detached IDs, and a save/load keeps the opening. Verify debris caps under repeated destruction.

## 08 — Animation state machines and blend trees

**Reuse** src/animation/stateMachine.ts and humanoid clips. Keep existing one-shot, fade and event behavior. Implement normalized one-dimensional speed weights first, then directional blending, phase synchronization and layer masks. Define which clip emits events during transitions.

**Pass** exact endpoints, repeated thresholds, zero duration, interrupted fades and loop wrap. Weights must be finite and sum to one. Verify one footstep per contact across mixed frame rates.

## 09 — Material and shader editor

**Reuse** shaderfx, fxPanel, existing TSL materials and editor history. Start with a typed preset for base color, metallic, roughness and texture references. Distinguish shared edits from instance overrides. Update uniforms without rebuilding structural variants. Later add typed node connections with cycle detection.

**Pass** preset import/export and undo, clone isolation, missing textures, rejected invalid graphs and restoration of the previous valid preview after compile failure. Verify both rendering backends and count unexpected pipeline builds.

## 10 — Navigation meshes and dynamic pathfinding

**Reuse** ai/flowField, roadGraph, spatialHash and 06 cells. Start with a small authored polygon graph and deterministic A* with clearance checks. Introduce tiled baking, portals, path smoothing, invalidation and bounded replanning. Keep steering separate. Integrate destruction events once 07 is available.

**Pass** reachable, disconnected, narrow and cross-cell routes, blocked doors, unloaded neighbors and newly opened paths. Check every path segment for clearance and report work per tick.

## 11 — Procedural animation and IK

**Reuse** assets/humanoid/rig and pose. Implement a pure two-bone solver with a pole vector, reach clamp, stable singularities and blend weights. Add foot contact locks and hand targets after clip blending. Agree with the DMS agent on limb ownership. Never apply two writers to the same simulated joint.

**Pass** reachable, unreachable, collinear and moving targets without NaNs, length changes or sudden flips. Measure planted-foot displacement and test clean handoff when physics owns a limb.

## 12 — Advanced vehicle physics

**Reuse** arcadeVehicle, handlingTuning, vehicleContacts, vehicleDamage and existing vehicle tests. Capture baseline acceleration, braking, skidpad and slalom traces. Add opt-in per-wheel slip, load transfer and combined traction limits. Keep tuning data independent of visuals. Add wet grip through 13 later.

**Pass** zero-speed and reverse cases, symmetric turns, airborne wheels, braking on mixed surfaces and 30/60/120 Hz display replay at fixed physics ticks. Preserve stock handling fixtures. Report distance, yaw and CPU changes.

## 13 — Weather and environmental simulation

**Reuse** world/weatherCycle, timeOfDay, wind, water and GameSky. Implement a seeded timeline with serialized transition state and bounded wetness accumulation and drying. Let rendering and gameplay consume the same snapshot. Add local zones and surface effects separately.

**Pass** save midway through a storm, restore and compare subsequent samples. Verify bounded values, stable fixed-tick output regardless of quality, and no implicit changes to vehicle traction.

## 14 — Multiplayer replication framework

**Build** a transport-independent authoritative snapshot model using entity revisions, fixed ticks and 06 interest sets. Begin with an in-memory transport. Implement create, update, despawn, late join and baseline recovery. Add delta compression and interpolation after full-state correctness. Defer prediction to measured latency tests.

**Pass** seeded delayed, dropped, reordered and duplicate packets between one authority and two clients. After reliable resync compare canonical visible state. Stale packets must not resurrect removed entities. Report bytes per tick, resync time and memory. Keep deployment outside this assignment.

## Verification and handoff

Run focused Vitest files first, then npm run typecheck, npm test, npm run build and git diff --check. Include separate tool compilation and Playwright checks for browser work. Do not change games, relax failing tests or refresh baselines to hide regressions. Record the hardware and backend actually exercised. For each milestone provide an executable reproduction, limitations, measured result, commit and the next dependency. A tested pure function is a first step, not completion of a runtime integration.
