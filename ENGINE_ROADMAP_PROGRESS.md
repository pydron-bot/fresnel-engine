# Fresnel roadmap progress

Branch `codex/engine-roadmap` · Base 23473a6 · [Plan](FRESNEL_ENGINE_ROADMAP.md) · [Editor instructions](tools/editor/README.md)

All 14 projects have started. These prototypes are internal, deliberately absent from the package entry points. The numbers refer to roadmap IDs. Continue each track in a separate worktree with its own progress file as milestones mature.

| ID | Working increment | Next check before integration |
|---|---|---|
| 01 | Validated box hierarchy, versioned JSON, atomic edits and bounded history | Add model references, explicit lights and collision components. Test subtree remapping. |
| 02 | Bounded CPU scope capture, integrated into viewport submission | Compare capture overhead and add capture metadata. GPU time is unavailable. |
| 03 | GLB header and embedded asset metadata inspection | Build a portable ID catalog and load models with AssetLibrary. Inspection alone does not validate geometry. |
| 04 | Standalone Three WebGPU renderer editor, selection, transforms, JSON open/export and isolated gravity preview | Migrate viewport to GamePipeline, add gizmos, parent editing, actual engine play mode and dirty-state prompts. |
| 05 | CollisionWorld footprint and vertical bounds extraction | Render the overlay and compare against ray hits. |
| 06 | Bounded load list with eviction hysteresis | Add cancellation, resource lifetime and persistence. Evictions currently list all distant cells. |
| 07 | Find unsupported fragments after supports break | Bind to a panel fixture and update collision. No slicing yet. |
| 08 | Normalized one-axis clip weights | Drive mixer and deduplicate transition events. |
| 09 | Editable color, roughness and metalness in the editor with history | Add shared presets, texture IDs and TSL preview. |
| 10 | Dijkstra routes with clearance on loaded adjacency graph | Add polygon geometry, path smoothing and tiled baking. |
| 11 | Pure two-bone position solver with pole fallback | Test continuity and add rig adapter with explicit joint ownership. |
| 12 | Combined wheel force limiter | Baseline the existing controller and add opt-in slip model. |
| 13 | Serializable deterministic rain and wetness steps | Compare against existing weather cycle and connect visual and surface adapters. |
| 14 | In-memory full-scene snapshot receiver rejects stale ticks | Add per-client interest sets, transport simulation and delta baselines. |

## Reproduction

- Run `npm test -- tests/experimentalEngine.test.ts` for the 13 cross-project unit checks. The editor is exercised separately.
- Run `node tools/editor/smoke.mjs` with Playwright Chromium for the WebGL fallback including preview, single step, stop and scene round trip.
- Run `npm run typecheck`, `npx tsc -p tools/editor`, `npm run build` and `npx vite build --config tools/editor/vite.config.ts`. The standalone editor bundle currently exceeds Vite's default size warning.
- Run `npm test -- --minWorkers=2 --maxWorkers=3 --testTimeout=30000` for a resource-limited full run. This command adjusts the per-test timeout for this run only. It does not modify repository test configuration.

The first integration checkpoint remains open. Continue with 01 asset references and 03 model loading. Do not claim a working model import, full gameplay simulation, WebGPU hardware validation or a shipping public API based on these checks.
