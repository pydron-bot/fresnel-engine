# Fresnel roadmap progress

Branch `codex/engine-roadmap` · Base 23473a6 · [Plan](FRESNEL_ENGINE_ROADMAP.md) · [Editor instructions](tools/editor/README.md)

All 14 projects have started. These prototypes are internal, deliberately absent from the package entry points. The numbers refer to roadmap IDs. Continue each track in a separate worktree with its own progress file as milestones mature.

| ID | Working increment | Next check before integration |
|---|---|---|
| 01 | Validated box hierarchy, versioned JSON, atomic edits and bounded history | Model references and subtree remapping now tested. Lights, static colliders and local draft recovery implemented. Test schema migrations next. |
| 02 | Bounded CPU scope capture, integrated into viewport submission | Compare capture overhead and add capture metadata. GPU time is unavailable. |
| 03 | Local GLB import, AssetLibrary instances and portable project catalog | Add optimized derivatives and lifecycle stress tests. |
| 04 | GamePipeline viewport, hierarchy editing, group selection, snapping, light controls, GLB thumbnails and autosave | Independent fixed-step runtime, terrain sculpting, paint, prop and spawn placement. Next add dirty-state prompts and project management. |
| 05 | Static world AABB overlay and CollisionWorld support queries in preview | Expand to contact traces, oriented shapes and moving-body interactions. |
| 06 | Opt-in Play streaming for instanced trees and rocks with cancellation, bounded retirement, shared material cleanup and session edits | Profile dense cells and add external cell storage and durable edits. |
| 07 | Find unsupported fragments after supports break | Bind to a panel fixture and update collision. No slicing yet. |
| 08 | Normalized one-axis clip weights | Drive mixer and deduplicate transition events. |
| 09 | Editable color, roughness and metalness in the editor with history | Add shared presets, texture IDs and TSL preview. |
| 10 | Dijkstra routes with clearance on loaded adjacency graph | Add polygon geometry, path smoothing and tiled baking. |
| 11 | Pure two-bone position solver with pole fallback | Test continuity and add rig adapter with explicit joint ownership. |
| 12 | Combined wheel force limiter | Baseline the existing controller and add opt-in slip model. |
| 13 | Serializable deterministic rain and wetness steps | Compare against existing weather cycle and connect visual and surface adapters. |
| 14 | In-memory full-scene snapshot receiver rejects stale ticks | Add per-client interest sets, transport simulation and delta baselines. |

## Reproduction

- Run `npm test -- tests/experimentalEngine.test.ts tests/project.test.ts tests/hierarchy.test.ts tests/runtime.test.ts tests/streaming.test.ts` for the cross-project unit checks. The editor is exercised separately.
- Run `node tools/editor/smoke.mjs` with Playwright Chromium for the WebGL fallback including preview, single step, stop and scene round trip.
- Run `npm run typecheck`, `npx tsc -p tools/editor`, `npm run build` and `npx vite build --config tools/editor/vite.config.ts`. The standalone editor bundle currently exceeds Vite's default size warning.
- Run `npm test -- --minWorkers=2 --maxWorkers=3 --testTimeout=30000` for a resource-limited full run. This command adjusts the per-test timeout for this run only. It does not modify repository test configuration.

The browser integration check exercises the runtime, camera movement and pause/step, then runs a terrain scene containing grouped objects, a GLB, a collider, a light and props for at least 60 ticks. It hides and restores a streamed prop and compares JSON exports before and after play. Hardware WebGPU and cross-device performance remain unverified. Terrain is one editable patch. Disk-backed world streaming, generalized rigid-body physics and scripting are separate future work.
