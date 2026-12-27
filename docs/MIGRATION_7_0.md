# Migrating from Fresnel Engine 6.x to 7.0

7.0 splits the engine into a genre-agnostic core and five opt-in **kits**, each with its own import path. The
code inside them does not change. What changes for you is **where you import names from**. A codemod rewrites
most of those imports for you.

The design, the reasons for it and the file-by-file classification are in [`SPLIT_7_0.md`](SPLIT_7_0.md). This page
covers what you need to do.

> **Status (7.0.0):** the split is complete. `fresnel-engine` and `fresnel-engine/webgpu` no longer export kit names.
> If you are still on 6.x, move to 6.28 first: there both old and new paths work, so you can migrate and test before
> upgrading.

---

## 1. Timeline

| Release | What you see |
|---|---|
| **6.25 – 6.27** | The Render Lab exhibits leave the engine (see [§5](#5-render-lab-exhibits-removed-in-625627)). This is the only breaking change shipped so far. |
| **6.28** | The new paths `fresnel-engine/urban`, `/vehicles`, `/characters`, `/combat` and `/stylized` work. Every name is **also** still exported from `fresnel-engine` (and `fresnel-engine/webgpu`), so your code keeps working and you can migrate one file at a time. The old exports are not marked `@deprecated`. |
| **7.0.0** | Step 6 removed the kit re-exports. `fresnel-engine` and `fresnel-engine/webgpu` export core only, and the `gpu` namespace loses the stylized and neon names with them. |

Migrate during the window between them: both paths work there, so you can run the codemod, build and test in one
go.

---

## 2. Install

The engine is not on npm. Pack it in its repository, as [Storm Rescue](../external/storm-rescue/README.md) shows, then
install that file with the three.js it is tested with:

```bash
npm install <path to>/fresnel-engine-<version>.tgz three@0.186.1
```

`three` stays a peer dependency (`>=0.186.0`).

The kit paths are package `exports` subpaths. TypeScript only sees them when `moduleResolution` is `bundler`,
`node16` or `nodenext`. The old `node` (`node10`) setting ignores `exports`, so `fresnel-engine/urban` won't
resolve. Vite, esbuild, webpack 5 and Rollup all support subpaths.

---

## 3. What moves where

The core keeps the loop, ECS, camera, input (including the virtual controller, pedals and steering shapers),
audio and procedural music, generic AI (steering, flow fields, spatial hash), collision, debris and CPU simulations,
generic VFX (particles, decals, weather), terrain, water, foliage, wind, time of day and the whole WebGPU/TSL
renderer. Their imports don't change.

| Kit | New import path | What it holds | Examples of names that move |
|---|---|---|---|
| **urban** | `fresnel-engine/urban` | Road graphs, sidewalks and crosswalks, traffic and crowds, city maps and builders, props, knockables, poles, wall breaches, rubble, street VFX, radar and world map, wildlife and dogs, neon on wet roads | `RoadGraph`, `TrafficSystem`, `SidewalkCrowdSim`, `CityBuilder`, `MapCityBuilder`, `PropInstancer`, `LampField`, `MinimapRadar`, `AreaMap`, `RubbleBatch`, `DogPackSystem`, `NeonReflectRenderer` |
| **vehicles** | `fresnel-engine/vehicles` | Arcade and suspension vehicles, contacts, damage and wear, two-wheelers, ramps, stunts, nitro, stingers, boats, vehicle GLBs, car shading, lights and VFX, engine audio, the autopilot | `VehicleActor`, `BoatActor`, `AutopilotDriver`, `ARCADE_SEDAN`, `stepVehicle`, `createVehicleState`, `collideVehicles`, `tuneSpec`, `CarSound` |
| **characters** | `fresnel-engine/characters` | The 18-bone humanoid rig, procedural body, poses and clips, GLB export, `CharacterActor` IK and ragdoll, the active ragdoll, instanced crowds | `CharacterActor`, `HumanoidRig`, `buildHumanoid`, `ActiveRagdollController`, `RagdollBudgetPool`, `CharacterBatch` |
| **combat** | `fresnel-engine/combat` | Hitscan and ballistic weapons, player health and armour, shield domes | `resolveHitscan`, `stepProjectile`, `PlayerHealth`, `ShieldDomes` |
| **stylized** | `fresnel-engine/stylized` | Broadcast/CRT post, banded rim and outline shaders, planar reflections, dynamic flash lights, printed-construction shader, formant voice | `BroadcastPost`, `applyBandedRimShader`, `addStylizedOutline`, `DynamicFlashLights`, `PrintedConstruction`, `FormantVoice` |

A name belongs to the kit of the file that declares it. That includes its types and constants: `type VehicleSpec`
goes with `VehicleActor`.

**Complete list:** [`scripts/codemod-7.0/symbol-map.json`](../scripts/codemod-7.0/symbol-map.json) maps all 2,119 names
`fresnel-engine` and `fresnel-engine/webgpu` export today to their 7.0 import path; 941 of them move. To look up one
name:

```bash
node -e 'const m=require("./scripts/codemod-7.0/symbol-map.json").entries;console.log(m["fresnel-engine"].TrafficSystem)'
```

From `fresnel-engine/webgpu`, the stylized shaders and post (32 names) and the urban neon reflections (9 names)
move. Everything else in `fresnel-engine/webgpu` stays there.

### Before and after

```ts nocheck: these are the names of 6.x
// 6.x
import { EngineLoop, GameWorld, RoadGraph, TrafficSystem, VehicleActor, type VehicleSpec, CharacterActor } from 'fresnel-engine';
import { createGpuRenderer, BroadcastPost } from 'fresnel-engine/webgpu';
```

```ts
// 7.0
import { EngineLoop, GameWorld } from 'fresnel-engine';
import { RoadGraph, TrafficSystem } from 'fresnel-engine/urban';
import { VehicleActor, type VehicleSpec } from 'fresnel-engine/vehicles';
import { CharacterActor } from 'fresnel-engine/characters';
import { createGpuRenderer } from 'fresnel-engine/webgpu';
import { BroadcastPost } from 'fresnel-engine/stylized';
```

---

## 4. The codemod

`scripts/codemod-7.0/` rewrites named imports and `export { … } from` re-exports from `fresnel-engine` and
`fresnel-engine/webgpu`, splitting each statement by kit. It keeps your quote style, semicolons, `type` modifiers,
`as` renames, line endings and single- or multi-line layout. Lines without a moved name are left exactly as they were.
It is plain Node (18+) with no dependencies.

From 7.0.0 the package ships it in `scripts/codemod-7.0/`. On 6.28 or earlier, copy that folder from the
repository instead: `cli.mjs`, `transform.mjs`, `layers.mjs` and `symbol-map.json` are all you need.

```bash
node node_modules/fresnel-engine/scripts/codemod-7.0/cli.mjs src
```

This is a **dry run**. It prints each change as `file:line  old path → new path: names` and finishes with a count.
Add `--write` to apply the changes:

```bash
node node_modules/fresnel-engine/scripts/codemod-7.0/cli.mjs --write src
```

Options:

| Option | Effect |
|---|---|
| `--write` | Rewrite the files in place (default: report only). |
| `--ext=.ts,.tsx,.md` | Which file extensions to scan (default: `.ts .tsx .mts .cts .js .jsx .mjs .cjs .vue .svelte`). Add `.md` to update code samples in your docs. |
| `--map=<file>` | Use another symbol map. |
| `--src=<dir>` | For this repository and forks of it: also rewrite relative imports of the source barrels (`../src/index`, `../src`, `../src/webgpu`). Kit imports are then written relative as well (`../src/kits/urban/index`). |
| `--kit-imports=package` | With `--src`, write kit imports as `fresnel-engine/<kit>` instead. |

It skips `node_modules`, `dist`, `build`, `coverage` and dot-directories. Running it a second time changes nothing.

### What it does not rewrite (it prints a warning instead)

- **Namespace imports:** `import * as FE from 'fresnel-engine'` followed by `FE.TrafficSystem`. The warning lists
  each moved name the file uses. Add a second import for the kit (`import * as Urban from 'fresnel-engine/urban'`)
  or switch to named imports.
- **The `gpu` namespace:** `import { gpu } from 'fresnel-engine'` followed by `gpu.BroadcastPost`. Same fix:
  import the name from its kit.
- **Dynamic imports:** `await import('fresnel-engine')`.
- **Names the map doesn't know:** usually a name 6.x never exported, or a typo. It is left in place.
- **Comments inside a list it splits** are dropped. The warning gives the line.

Imports that don't start their own line (for example, in a template string) aren't matched. Check
anything generated or unusual by hand.

### After running it

1. Build and run your tests. On 6.28, both old and new paths resolve, so a mistake shows up as a type error, not a
   missing module.
2. Re-run the codemod without `--write`: it should report nothing left to rewrite.
3. Upgrade to 7.0.0.

---

## 5. Render Lab exhibits (removed in 6.25–6.27)

These were scenes for the Render Lab demo, with hard-coded positions. They are no longer exported from
`fresnel-engine/webgpu` or `gpu.*`:

`buildPavilionInterior`, `PAVILION`, `buildBatchG` and the rest of `advancedMaterials`, `buildCarShowcase`,
`buildCharacterSystem`, `plazaObstacles`, `buildClothSystem`, Render Lab's `BenchmarkRunner` and `BENCH_SCENARIOS`,
`buildBoat`, the Batch H stress exhibits (`perfLab`) and the PBR chart path tracer and campfire swarm (`computeGpu`).

They now live in [`examples/render-lab/exhibits/`](../examples/render-lab/exhibits/). If you used one, copy the file
into your project.

The reusable pieces of them stayed in the engine:

| Name | Import from |
|---|---|
| `metamaterialPaintColor`, `retroreflectEmissive` | `fresnel-engine/webgpu` |
| `WakeField` | `fresnel-engine/webgpu` |
| `SoftwareVrsNode`, `buildBatchHDebugNode` | `fresnel-engine/webgpu` |
| `BENCH_TARGETS`, `formatBenchReport`, `loadBaseline`, `saveBaseline`, `clearBaseline` | `fresnel-engine/webgpu` |

The codemod doesn't handle these, because they have no new path. Its warning for an unknown name points you here.

---

## 6. API changes

| API | Change | Do you need to act? |
|---|---|---|
| `DecalSystem` | Takes an optional `options.nightUniform` (a TSL uniform, 0 = day … 1 = night) instead of reading the urban kit's `worldLight` (6.25). Without it, decals light as day (`uniform(0)`). | Only if your decals should darken at night. Pass your own night uniform, for example `worldLight.night` from the urban kit. |
| `VirtualController` | No change. The plan considered a separate driving plugin, but the pedals and steering shapers stayed in core (Step 1). | No. |
| `GiSystem` | No change in 7.0. Its interior volumes are still the Render Lab colonnade and pavilion boxes (`src/webgpu/lighting/gi.ts`); making them an option is left for a later release. | No. |

---

## 7. Quick checklist

- [ ] On 6.28 or later (any 6.x from 6.28), run `node codemod-7.0/cli.mjs src` (the copy from the repository; see §4) and read the report and warnings.
- [ ] Run it with `--write`. Fix the warnings (namespace, `gpu.*` and dynamic imports) by hand.
- [ ] Replace any Render Lab exhibit you used with a copy from `examples/render-lab/exhibits/`.
- [ ] Check `moduleResolution` is `bundler`, `node16` or `nodenext`.
- [ ] Build, test, then upgrade to `fresnel-engine@^7.0.0`.

### For maintainers

- The map is built from `src/` with the TypeScript checker: run `node scripts/codemod-7.0/build-map.mjs`. Add
  `--check` to only verify it, without writing. The map only grows: a name keeps its entry after 7.0 stops exporting
  it from `fresnel-engine`.
- `scripts/codemod-7.0/layers.mjs` must list the same kit files as `tests/dependencyRules.test.ts`.
  `tests/codemod70.test.ts` enforces this and checks that the map is current.
- Step 6 in this repository (7.0.0): `node scripts/codemod-7.0/cli.mjs --src=src --write examples tests` rewrote 122
  imports in 113 files; `tests/curbsideFxRagdoll690.test.ts`'s dynamic import and `tests/kitSubpaths.test.ts`'s root
  namespace were changed by hand.
