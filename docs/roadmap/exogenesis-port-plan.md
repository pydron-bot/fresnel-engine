# Exo Genesis port to Fresnel Engine

[Engine plan and sequencing](../../plan.md#games-and-test-scenes) · [Porting guidelines](../PORTING_1TO1_GUIDELINES.md)

**Proposed December 22, 2026 · Fresnel 9.0 RC50 at `1020964` · Exo Genesis v0.100.2 at `64a47ba`**

Port the complete colony and solar-system strategy game to Fresnel. Preserve the existing campaign, balance, controls, saves and look before introducing visual upgrades. Use the port to develop reusable planetary rendering, large army rendering and Studio authoring tools.

**First playable goal:** land at Touchdown, select the drone, build a solar array and watch the cryo bank recover. Replay the same commands in both games and compare the simulation at the same ticks. In parallel, prove that the camera can travel from the landing site to the solar system and back on both graphics backends.

Run EX01–03 alongside the remaining 9.0 work in the [production plan](production-plan.md). Report engine gaps before the Fresnel 10 project and editor interfaces settle. EX numbers identify port milestones independently of engine versions. No milestone is marked complete by this proposal.

## Reference and scope

The reference is the local [Exo Genesis repository](https://github.com/pydron-bot/ExoGenesis) at `64a47bad19c9ef4cf1ce2fe1271d93335c9a6314`. That checkout includes a voice update one commit ahead of its tracked remote at review time. Record the exact revision and media inventory for each comparison. Keep the original repository read-only under the [porting guidelines](../PORTING_1TO1_GUIDELINES.md).

The existing [Touchdown demo](../../examples/exogenesis/main.ts) is a useful rendering reference. Keep it playable at [its existing address](https://deeek.org/fresnel-engine/exogenesis/index.html) while the full game has a separate preview, storage namespace and offline cache. Retain the original game as the comparison and rollback target.

| Area | Available at the baseline | Port work |
|---|---|---|
| Gameplay | The demo implements a simplified colony defense loop. The original runs a 10 Hz worker simulation. | Bring across the original rules, population, AI, research, regional campaign, Skirmish and Domination. |
| Assets and rendering | The demo uses 22 curated Blender models, printed construction, shields, flash lighting and bioluminescence. The original contains 77 GLBs. | Inventory model usage, variants, attachment points, texture references and credits. Compare each asset in context. |
| World | The demo renders a local valley. The original zooms from a unit to a globe and the whole system. | Preserve region placement, planet transitions, travel, celestial bodies and map interaction. |
| Story and audio | Six music moods and the [score editor](studio-music.md) already have Fresnel implementations. | Match mission triggers, dialogue, recorded voices, cinematic timing, sound effects and adaptive music. |
| Tools and persistence | The original has specialized content editors, named saves, autosaves and an offline build. | Preserve file semantics, support safe import and integrate reusable editing tools with [Studio](studio.md). |

### Reuse assumptions to validate in EX01

These ranges estimate how much existing work may carry over. Check them against a representative asset, save, scene and combat replay before budgeting the full port.

| Area | Expected reuse |
|---|---:|
| Voice recordings | 100% |
| Narrative content and Blender assets | 95–100% |
| Simulation, economy, research, campaign, missions and save structures | 90–100% |
| AI and pathfinding | 85–100% |
| Music | 85–95% |
| Interface | 75–90% |
| Editor logic | 70–90% |
| Rendering effects | 25–50% |

## Architecture and early risks

Both projects use TypeScript, Vite and Three.js r186. Retain the original boundary between game state and presentation.

```text
Touch, mouse, keyboard and HUD
             │ commands
             ▼
Exo Genesis simulation worker ─── campaign state and saves
             │ snapshots and events at 10 Hz
             ▼
Game adapter ── interpolation, entity IDs, event delivery, camera
             │
             ▼
Fresnel rendering, assets, audio, input and profiling
             │
             ├── WebGPU
             └── WebGL 2
```

Keep campaign rules, data, interfaces and orchestration in the game. Put reusable rendering, asset and simulation interfaces in the engine. Preserve the worker's clock when frame rates change. Record command ticks, seeds and content versions so tests can distinguish a changed simulation from a rendering error.

### 1. Surface to space

The original camera ranges from 14 to 1,600,000 world units and uses logarithmic depth. Prototype the hardest transition during EX01. Test origin rebasing, depth precision and near/far plane choices before committing to a strategy. Check compatibility with Fresnel's occlusion pass, which currently disables itself for logarithmic or reversed depth.

Follow the same route on a large planet and a small moon. Zoom from a selected unit to orbit and the system, rotate, then return. Check for terrain seams, flicker, jumping labels, incorrect picking, lost selection and changes in the landing site's position. Record camera poses, image pairs and frame times. Use this evidence to revise EX07–08 estimates.

### 2. Materials and rendering

The initial scan found 24 original source files using custom shader materials or shader compilation hooks. Inventory each effect and its use before translating it to Three.js Shading Language (TSL). Reuse the [tested Fresnel material combinations](../../tests/exogenesisNodeMaterials.test.ts) for construction, flash lighting and shields where they match.

Compare terrain, water, fog of war, vegetation, atmosphere, stars, comets, colony lights, building wear, weather, unit indicators and post-processing at fixed times of day. Exercise the first landing and first placement of each building type to catch shader compilation stalls. Verify both backends with visible scene captures.

### 3. Army scale and touch input

Use the original 1,500-unit Skirmish cap as a stress case. Preserve pathfinding, targeting, control groups, selection painting and formation behavior. Measure worker tick time, snapshot transfer cost, render time, draw calls and memory separately. Evaluate instance batching, animation LOD, pooled effects, visibility culling and GPU-assisted rendering against the baseline. Keep gameplay outcomes independent of graphics capability.

### 4. Existing player data

Use copies of campaign, regional, Skirmish, Domination and legacy single-slot saves. Isolate writes from the first preview, including automatic saves and campaign resets. Validate incoming records before committing to a new destination. Support portable export and import for deployments that cannot access the same browser storage.

Test cancellation, interrupted writes, missing regions and unsupported versions. Load, advance, save and reopen each valid fixture. Verify all regions, active objectives, camera position where recorded and war state. Confirm the original save still opens unchanged after both success and failure.

## Delivery milestones

| ID | Deliverable | Acceptance test |
|---|---|---|
| EX01 | Reference audit and early zoom prototype | Pin the revision, inventory content and tests, record seeded sessions and capture surface, globe and system views on both backends. Document precision risks. |
| EX02 | Worker, commands, content and snapshots | Replay the reference session. Resource totals, entity IDs and events agree at selected ticks through pause and speed changes. |
| EX03 | Playable Touchdown | Land, select and move a drone, place a solar array and restore power using the original terrain and models. |
| EX04 | Colony construction and economy | Complete a build, power shortage, recovery and research unlock. Compare costs, timings, storage and prerequisites. |
| EX05 | Units, navigation and combat | Harvest, select groups, route around obstacles and defend a colony. Compare target choices, damage and casualties. |
| EX06 | Population, inhabitants and wildlife | Run a growth and wellbeing scenario, interact with inhabitants and observe wildlife reactions. Compare results with the reference. |
| EX07 | Globe and continuous zoom | Repeat the EX01 route from the live colony. Preserve selection, terrain alignment, labels and picking in both directions. |
| EX08 | Solar system and travel | Visit another body, deploy in a second region and return home with the expected local and shared state. |
| EX09 | Campaign, diplomacy and decisions | Play branching missions and representative endings. Verify consequences, research prerequisites, region transitions and dialogue. |
| EX10 | Cinematics, voices, music and effects | Play, skip and resume a sequence. Check voice keys, subtitles, camera events, music transitions, pause and mute. |
| EX11 | Skirmish | Finish a seeded match, exercise touch and desktop controls and profile a 1,500-unit encounter. |
| EX12 | Domination | Play a team campaign with fog of war, enter and resolve a battle, then verify the 75% victory condition. |
| EX13 | Save compatibility and offline delivery | Import every supported save kind, reopen offline, update and roll back without altering reference saves. |
| EX14 | Mobile and desktop interface | Complete the core flows in landscape and portrait, rotate mid-session and verify safe areas, multi-touch, keyboard and mouse controls. |
| EX15 | Studio integration | Change a building cost, edit a mission branch and score cue, validate the project, run balance trials and play the exported changes. |
| EX16 | Visual upgrades and release review | Compare approved enhancements against parity captures, repeat hardware and recovery tests, then rehearse deployment and rollback. |

EX13 and EX14 consolidate testing. Build safe storage and usable input into the first playable milestone. Begin mapping editor data during EX01 so later schema changes have migration tests.

## Studio integration

Preserve existing Exo Genesis content IDs and round-trip authored data before generalizing tools. Use [Director](director.md), [Worlds](studio-worlds.md) and [Music](studio-music.md) where their data models fit.

| Exo Genesis capability | Reusable Studio feature |
|---|---|
| Story graph, missions and cinematic timeline | Branching dialogue, objectives, camera tracks, checkpoints and event previews |
| Characters, recordings and music | Character database, voice matching, subtitles, score cues and mixer |
| Research, buildings and unit roster | Progression trees, prerequisites, editable costs and entity definitions |
| Planets, terrain and biomes | Planetary world designer, procedural generation and environment previews |
| Content checks, automated playthroughs and balance simulations | Reference validation, repeatable scenarios and comparison reports |

**Editor proof.** Change the solar array cost without editing TypeScript. Run 100 paired trials using the same seeds before and after the edit. Compare survival, time to stable power and failed objectives. Open a failing seed, inspect the event history, undo the change and verify the original results return.

## Verification and release

The reference checkout contains 62 browser scripts matching `tools/*-smoke.mjs`. Classify each by milestone and record whether it runs unchanged, needs an adapter or has a replacement. Add missing tests for renderer differences and save isolation.

- **Simulation** — Compare seeded snapshots and event order at fixed ticks. Explain any intentional difference and preserve a regression fixture.
- **Build and graphics** — Follow the repository's version and verification workflow. Run `npm run verify` and `npm run test:smoke` with the preview included. Check WebGPU and WebGL 2 output, missing requests, validation errors and visual differences. A visible HUD alone cannot pass.
- **Physical hardware** — Follow the [support matrix](support.md). Initially target 30 FPS for 15 minutes on iPhone 15 Pro and midrange Android, and 60 FPS on integrated and gaming laptops at their assigned tiers. Test Safari and Chrome on the iPhone. Set game-specific budgets after profiling. These are proposed targets.
- **Lifecycle** — Check cold start, shader warm-up, background and resume, audio interruption, rotation, renderer loss, long battles, repeated region travel and offline updates.
- **Release evidence** — Record game and engine revisions, test commands, preview link, screenshots, device reports, known differences and rollback steps for each milestone. Keep feature work on separate branches and require passing checks before integration.

## Effort and ownership

Preliminary engineering estimates assume access to the original assets and reusable simulation. They include implementation and verification and do not predict calendar duration. Re-estimate after the zoom prototype and the first playable colony.

| Work | Engineering hours |
|---|---:|
| Initial playable colony | 30–60 |
| Full colony gameplay | 50–90 |
| Planetary and solar-system rendering | 50–100 |
| Campaign, audio and cinematics | 30–60 |
| Skirmish and Domination | 30–60 |
| Editor integration | 50–100 |
| Optimization and production testing | 50–100 |
| **Total** | **290–570** |

Proposed parallel assignments depend on availability. Codex owns architecture, renderer integration and release verification. Claude Sonnet can take simulation, content, saves and regression fixtures. Antigravity can work on planetary materials, textures and effects. A separate contributor can own Studio integration and balance reports. Use Blender for reproducible model, rig and animation updates. Agree on snapshot and asset interfaces before splitting work.

## Visual opportunities after parity

Prioritize improvements that preserve strategic readability and fit measured device budgets.

- **Planets** — Orbital cloud systems, moving storms, atmospheric entry, eclipses, auroras, gas giant bands, volcanic activity and alien coastlines.
- **Colonies** — Articulated construction equipment, landing sequences, visible interiors, colonist activity, tracks, dust, weathering, district power failures and bioluminescent ecosystems.
- **Combat** — Directional shield deformation, terrain impacts, persistent wreckage, chain reactions, orbital bombardment and atmospheric trails.
- **Cinematics** — Continuous camera moves from orbit to characters, spacecraft materials, facial animation, spatial voices and adaptive scoring.

Exo Genesis should demonstrate planetary scale, strategy and narrative alongside Curbside's open world, TETHER's combat and multiplayer, and Fresnel Bay's environmental rendering. Storm Rescue remains the independent test of creating a new game through the public SDK and Studio.
