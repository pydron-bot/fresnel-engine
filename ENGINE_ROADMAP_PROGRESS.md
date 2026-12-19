# Fresnel roadmap progress

Branch `codex/engine-roadmap` · Base 23473a6 · [Plan](FRESNEL_ENGINE_ROADMAP.md) · [Editor instructions](tools/editor/README.md)

## Milestones since 14e2abb

All 14 tracks advanced in this worktree. They remain internal prototypes outside the package entry points. Each linked record includes a reproduction and remaining work.

The standalone editor now shows its active backend in the footer. Select the readout to export a CPU trace. This capture shows the actual WebGPU viewport on hive1 during the browser test.

![Fresnel editor with terrain, prop placement, light, grouped primitives and imported triangle](docs/roadmap/editor-webgpu.png)

| Track | Working increment | Next check | Commit |
|---|---|---|---|
| [01 · Serialization](docs/roadmap/01-progress.md) | Migrate packed v1 projects on export while preserving plain scene v1 | Component migrations | 989c370 |
| [02 · Profiler](docs/roadmap/02-progress.md) | Export bounded update and submission samples with percentiles and backend metadata | Overhead and GPU counters | 2f970df |
| [03 · Assets](docs/roadmap/03-progress.md) | Verify deterministic GLB manifests and revision markers on reopen | Bounds and derivatives | 989c370 |
| [04 · Editor](docs/roadmap/04-progress.md) | New project, discard confirmation and export markers with undo | High pixel density and panel drag | 2f970df |
| [05 · Physics inspection](docs/roadmap/05-progress.md) | Snapshot ray contacts, normals and collider bounds | Paused overlay | acfa02c |
| [06 · Streaming](docs/roadmap/06-progress.md) | Serialize hidden prop IDs against a scene revision | External storage and dense cell costs | fb51f82 |
| [07 · Fracture](docs/roadmap/07-progress.md) | Remove threshold and unsupported pieces from collision in one tick and restore openings | Debris pool | acfa02c |
| [08 · Animation](docs/roadmap/08-progress.md) | Drive a Three mixer from shared clip phase and emit one contact per half cycle | Authored markers | 9379cac |
| [09 · Materials](docs/roadmap/09-progress.md) | Link named presets across boxes and props or detach for local edits | Texture IDs and shader preview | 2f970df |
| [10 · Navigation](docs/roadmap/10-progress.md) | Route across shared rectangular edges after panel removal | Clearance along smoothed paths | acfa02c |
| [11 · IK](docs/roadmap/11-progress.md) | Hold a foot target across pole crossings and release on physics handoff | Rig orientation constraints | 9379cac |
| [12 · Vehicles](docs/roadmap/12-progress.md) | Test isolated slip forces and replay the stock sedan with optional wet grip | Load transfer | 3ec0933 |
| [13 · Weather](docs/roadmap/13-progress.md) | Sample lighting and road grip together at fixed ticks | Live renderer integration | 3ec0933 |
| [14 · Replication](docs/roadmap/14-progress.md) | Two clients converge after seeded loss, delay, duplicates and interest changes | Acknowledged deltas | fb51f82 |

## Hardware check

Commit a8c2caf fixes nested RGB channel access in the post and bloom shaders that triggered a Tint compilation failure. Both browser runs passed with console errors treated as failures. The hardware run used hive1, NVIDIA Quadro P1000, driver 580.196.07, Chromium on Xvfb and Vulkan. The adapter reported NVIDIA Pascal and no software fallback. The screenshot is a functional check. Its CPU time was sampled under concurrent load and is unsuitable as a performance baseline.

```bash
xvfb-run -a node tools/editor/smoke.mjs --webgpu
xvfb-run -a node tools/editor/smoke.mjs --vulkan
```

## Reproduction

The verification run passed 1,569 tests in 190 files with one skipped test. Engine and editor type checks and production builds passed.

- Run `npm test -- tests/experimentalEngine.test.ts tests/project.test.ts tests/hierarchy.test.ts tests/runtime.test.ts tests/streaming.test.ts tests/panel.test.ts tests/interest.test.ts tests/locomotion.test.ts tests/roadConditions.test.ts tests/editorState.test.ts` for the cross-project unit checks. The editor is exercised separately.
- Run `node tools/editor/smoke.mjs` with Playwright Chromium for the WebGL fallback including preview, single step, stop and scene round trip.
- Run `npm run typecheck`, `npx tsc -p tools/editor`, `npm run build` and `npx vite build --config tools/editor/vite.config.ts`. The standalone editor bundle currently exceeds Vite's default size warning.
- Run `npm test -- --minWorkers=2 --maxWorkers=3 --testTimeout=30000` for a resource-limited full run. This command adjusts the per-test timeout for this run only. It does not modify repository test configuration.

The browser integration check exercises the runtime, camera movement and pause/step, then runs a terrain scene containing grouped objects, a GLB, a collider, a light and props for at least 60 ticks. It hides and restores a streamed prop and compares JSON exports before and after play. Cross-device performance remains unverified. Terrain is one editable patch. Disk-backed world streaming, generalized rigid-body physics and scripting are separate future work.
