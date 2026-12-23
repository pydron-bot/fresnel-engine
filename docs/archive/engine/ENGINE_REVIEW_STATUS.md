# Engine review status (6.1.0 audit, re-checked against 6.7.0)

> Archived for historical reference. See the [current plan](../../../plan.md) and [archive index](../README.md).

The 6.1.0 audit (`docs/ENGINE_REVIEW_6.1.0.md` on branch `origin/docs/6.1.0-engine-audit`, written against
`86b6a25`) was re-checked finding by finding against 6.7.0 (`7f64662`) plus the fixes on branch
`ext/audit-review`. Line numbers below are on `ext/audit-review`.

**Status** is one of: **fixed here** (on this branch, its own commit and test), **already fixed** (by 6.2–6.7),
**still valid** (not done; size given), **no longer applies** (the code changed under it), **disagree** (with the
reason). **Size**: S < ½ day, M ½–2 days, L > 2 days.

Tally: 47 rows (the audit's 46 plus A9, found during the re-check). 16 fixed here, 2 already fixed, 20 still valid
(8 of them are section 4's missing-feature roadmap items), 4 partly addressed or no longer apply, 5 disagree. Where a
row is split (e.g. A4, B3, B5), it is counted under its first status. Still-valid items were left alone because they
are M or L, sit in files kept off limits for this pass (`traffic.ts`), or (A9) were found late and are listed as
proposals.

## 1. Efficiency and performance

### 1.2 Per-frame allocations

| # | Finding | Status | Evidence | Action / size |
| --- | --- | --- | --- | --- |
| A1 | `clouds.update` makes 11 `new THREE.Color()` per frame | **Fixed here** | `src/webgpu/sky/clouds.ts:409` `CLOUD_TINT` constants | Done. Test pins the golden-hour and night palettes to the 6.7.0 values (identical) |
| A2 | `wind.update` makes `new Vector2` per frame | **Fixed here** | `src/webgpu/foliage/wind.ts:160` | Done (same arithmetic as `lerp(v, 0.5)`). No unit test: the value only reaches a private uniform |
| A3 | VSM page bake: `new Color`, tuples, queue per bake | **Fixed here** | `src/webgpu/lighting/virtualShadowMaps.ts:144` scratch | Done. Only runs when pages are dirty. No test: needs a real renderer, and the smoke run's Render Lab page doesn't enable VSM |
| A4 | `volumetric` / `topdown`: `hide.map` + `forEach` per render | **Fixed here** (volumetric); **disagree** (topdown) | `src/webgpu/post/volumetric.ts:93`; `src/webgpu/post/topdown.ts:157,186` | Volumetric re-renders every 2nd frame while the camera moves: fixed, test A4. Topdown's are in `bake()`, which runs once at load, so there's nothing to win |
| A5 | `trees.ts` non-instanced path: `Array.from(order).sort().slice()` per frame | **Fixed here** | `src/webgpu/foliage/trees.ts:803` in-place `Int32Array` sort | Done (stable, so same order). No unit test (needs a renderer) |
| A6 | `ClothSimulation.step` default `wind = new Vector3` | **Fixed here** | `src/physics/simulations.ts:210` | Done. Test A6: default and explicit wind give the same result |
| A7 | `traffic.ts`: `[...this.sirenSources]` per frame, `outs.filter` on edge changes | **Still valid** | `src/ai/traffic.ts:1272`, `:1066`, `:2776` | S. Not done: `traffic.ts` is being changed on main. Iterate the set directly; filter into a scratch array |
| A8 | `world.ts` `holdShadows` allocates per pass; `lightCache` holds the scene strongly | **Fixed here** | `src/webgpu/core/world.ts:29` (WeakMap), `:79` (pooled holds); `src/webgpu/post/post.ts:604` | Done. This runs every frame in the post pre-pass. Test A8: nesting, out-of-order undo, undo reused |
| A9 | *(new)* `trees.ts` builds an `optHash` template string every frame on the instanced path | **Still valid** | `src/webgpu/foliage/trees.ts:835` | S. Compare the 7 inputs as numbers instead of building a string |

### 1.3 `dispose()` and leaks

| # | Finding | Status | Evidence | Action / size |
| --- | --- | --- | --- | --- |
| D1 | `safeArea.ts`: permanent window listeners at import, probe div never removed | **Fixed here** | `src/input/safeArea.ts` (no listeners), `:60` `disposeSafeArea()` | Done. Re-measures when the window size changes. Test P2/D1 fails on the old module |
| D2 | `haptics.ts`: iOS switch appended to `body`, never removed | **Fixed here** | `src/input/haptics.ts:52` `Haptics.dispose()` | Done. Test D2 |
| D3 | `ocean.ts` `createMesh()` has no `dispose()` | **Disagree** | `src/webgpu/water/ocean.ts:121` returns `{ mesh, material }` | The caller owns the mesh it gets back (the geometry and material are its only GPU resources), as with any three factory. Say so in the doc comment if wanted (S) |
| D4 | `urbanTextures.ts` `pbrPixelCache` never evicted | **Fixed here** | `src/world/urbanTextures.ts:44` `clearUrbanTextureCache()` | Done. Test D4 |
| D5 | Module-level `bluenoise` / `tex` / `audio/noise` caches with no dispose | **Disagree / no longer applies** | `src/webgpu/core/bluenoise.ts:11`; `src/audio/noise.ts:2` (a `WeakMap` per AudioContext); `src/webgpu/core/tex.ts` has no module cache | `noise.ts` already frees with its context, and `tex.ts` has nothing cached. Blue noise is one small texture shared by every compiled material that samples it: disposing it under live materials would break them. Leave it |

### 1.4 Packaging

| # | Finding | Status | Evidence | Action / size |
| --- | --- | --- | --- | --- |
| P1 | `three` in both `dependencies` and `peerDependencies` | **Fixed here** | `package.json` (peer `>=0.186.0`, dev `^0.186.1`) | Done. The lock already resolved 0.186.1. Test P1 |
| P2 | `safeArea.ts` import side effect vs `"sideEffects": false` | **Fixed here** | see D1 | Done |
| P3 | Only `.` and `./webgpu` exports; root re-exports `gpu` | **Still valid** | `package.json:21`; `src/index.ts:1080` | M. Subpath exports (`/core`, `/physics`, `/ai`, `/audio`, `/input`, `/world`, `/ui`) need `vite.lib.config.ts` entries and a test that each entry doesn't pull `three/webgpu`. Worth it before a 7.0 |

### 1.5 Runtime bugs

| # | Finding | Status | Evidence | Action / size |
| --- | --- | --- | --- | --- |
| B1 | `renderFrame` `Object.assign(f, extra)` makes overrides stick | **Fixed here** | `src/webgpu/game/gamePipeline.ts:866`, `src/webgpu/game/frameOverrides.ts` | Done. Overrides hold for one frame and nothing is allocated per frame. Test B1. Both callers (`alpine-sandbox`, guide sample) pass `extra` every frame, so nothing changes for them |
| B2 | Private r186 internals (`_nodes`, `_objects`) | **Already fixed** (guarded) | `gamePipeline.ts:684` (optional chaining), `:707` (`recordFrame` falls back to a normal frame), `:967` | Since 6.5 every use is feature-tested with a fallback. What's left: the peer range `>=0.186.0` allows r187+, which these internals were not written for. Pin the peer to `~0.186` or add a CI job on three@next (S) |
| B3 | `EngineLoop`: no `timeScale` / pause, no visibility pause, first headless `step` pollutes `emaMs` | **Fixed here** (timeScale, first step); **disagree** (visibility) | `src/core/loop.ts:42`, `step()` | Done, test B3. No visibility hook: rAF already stops in hidden tabs, the resume frame is clamped to `maxFrameDt`, and `PerfProbe` already flags hidden intervals |
| B4 | ECS `destroyEntity` is O(components) | **Disagree** (for now) | `src/core/ecs.ts:50` | Fine for the hundreds of entities these games use (Curbside's cars and people are in their own arrays, not ECS). Revisit with a benchmark if a game needs 10k+ (M) |
| B5 | Unguarded `navigator` (cloth, fluid3d, trees, haptics) and `window` / `document` (actions, biomeTextures, tex) | **Fixed here** (navigator); **disagree** (the rest) | `src/webgpu/materials/cloth.ts:54` etc. use `detectDevice().isIOS`; `haptics.ts` was already guarded | Test B5 fails without the fix. The suite passed on Node 24 (it has `navigator`), so the "2 failing tests on Node 20" claim can't be reproduced here. `actions.ts:282` is a default parameter (callers can pass a target). `biomeTextures` / `tex` make canvases only when called, and a canvas texture can't work without a DOM anyway |

## 2. Render Lab parity in `GamePipeline` / `GameSky`

| # | Finding | Status | Evidence | Action / size |
| --- | --- | --- | --- | --- |
| G1 | `TopDownFallback` hard-coded to `null` | **Still valid** | `gamePipeline.ts:911` | S–M. Add `opts.topFallback` / `setTopFallback()` (marks the chain dirty). No game needs it yet; do it alongside a consumer and a smoke page |
| G2 | CSM disabled in `GAME_SETTING_OVERRIDES` | **Disagree** | `gamePipeline.ts:90`, comment above it | Deliberate: `GameSky` owns one sun shadow map and 6.5 added light-space fitting (`world/sunShadow.ts`). CSM would cost draws the phone budget can't afford. A high/ultra-only CSM would be L |
| G3 | No scene reflection probes in `GameSky` | **Still valid** | `src/webgpu/game/gameSky.ts` (sky-only PMREM) | L. A live 1-face-per-frame probe needs prewarm, layers and budget work |
| G4 | `GameSky` hard-codes cloud and atmosphere parameters; no lens flare | **Still valid** | `gameSky.ts:229` (`manualCloudType: 0.62`, `rayleighSpace`, `manualSnow: 0`, …) | M. Forward the settings that are uniforms (no rebuild), as `GameSkyOptions` with today's values as defaults |
| G5 | `BatchEPostDeps` requires `terrainShadow` and `extraLights` | **Fixed here** | `src/webgpu/post/post.ts:497` | Done. Test G5 (typechecked; fails `tsc` without it) |
| G6 | Dynamic resolution not wired | **Disagree** | `gamePipeline.ts` (`dynRes: false`, comment) | `QualityManager` adapts tiers with hysteresis instead; render-scale changes rebuild TAA history. Fine as it is |

## 3. Cohesion

| # | Finding | Status | Evidence | Action / size |
| --- | --- | --- | --- | --- |
| C1 | 14 parallel subsystems (wind, terrain, water, foliage, boat, cloth/fluid/mud, IK/ragdoll, vehicles, crowds, input, city builders, PBR textures, 4 benchmarkers, 3 diagnostics) | **Still valid** (13 of 14) | e.g. `src/world/wind.ts` vs `src/webgpu/foliage/wind.ts`; `src/core/benchRunner.ts`, `src/ui/benchmark.ts`, `src/webgpu/game/benchmark.ts`, `src/webgpu/tools/benchmark.ts`; `src/ai/traffic.ts:2613` `CrowdSystem` | L overall; one subsystem per release. Start with benchmarks and diagnostics: they're the cheapest (M each), and `bench:ci` only uses `webgpu/game/benchmark.ts`. **Disagree on vehicles**: `arcadeVehicle` (Curbside's model) and `vehicle` (suspension) are different models on purpose; at most give them a shared interface |
| C2 | IK / ragdoll duplication (`physics/character.ts` + `activeRagdoll.ts` vs `materials/characterIk.ts`) | **No longer applies** (partly) | `activeRagdoll.ts` was never merged (`origin/feat/6.1.0-active-ragdolls` is still separate); 6.7.0's humanoid rig (`src/assets/humanoid/`) drives the 17-joint ragdoll | Merge or close the active-ragdoll branch against the 6.7 rig (M, needs its own review). `characterIk.ts` is still the Render Lab demo's |
| C3 | Render Lab coordinates in `WorldQuery` | **No longer applies** (partly) | `src/webgpu/core/world.ts:120`: defaults are now a flat world with no lake, plaza, mud or stream | The interface still has Render Lab's fields (`plaza`, `lake`, `mud`, `stream`). Making them optional is M |
| C4 | Render Lab coordinates in `interior.ts` `PAVILION`, `surface.ts` `PLAZA_DECALS`, `characterIk.ts` `plazaObstacles`, `wind.ts` vortex `(-14, -14)` | **Still valid** | `src/webgpu/lighting/interior.ts:21`, `src/webgpu/terrain/surface.ts:384`, `src/webgpu/materials/characterIk.ts:99`, `src/webgpu/foliage/wind.ts:83` | M. Make them options with Render Lab's values passed in from `examples/render-lab/` |
| C5 | Curbside rules in `src/` (sidewalk HP and loot, stunts, PIT bonus, input defaults) | **Still valid** | `src/physics/vehicleContacts.ts:387` `PIT_COP_BONUS`; `src/ai/sidewalks.ts` | M–L. Move the numbers into profiles passed from `examples/curbside-city/`, as traffic and crowds already do. Golden tests pin the behaviour, so this is safe to do. Not done here: several of these files are being changed on main |
| C6 | Demo leakage in `core/input.ts` (ragdoll, gust …) and `core/audio.ts` (coupe oscillators) | **Still valid** | `src/core/input.ts:27`, `src/core/audio.ts:12` | M. Both are the legacy path (C1 input); retire them with it rather than clean them separately |
| C7 | Height queries split (`(x, z) => number` vs `WorldQuery`) | **Still valid** | `WorldQuery.heightAt` vs `TerrainSystem` callbacks | M. Part of C3 |
| C8 | Mixed `three` / `three/webgpu` imports | **Still valid** (low value) | e.g. `src/physics/*` import `three` for math only | S per file, little gain: both resolve to the same build under the bundler. Only matters for the P3 subpath split |

## 4. Missing pillars for a general-purpose engine

These are roadmap items, not defects. Status as of 6.7.0:

| # | Pillar | Status | Evidence | Size |
| --- | --- | --- | --- | --- |
| E1 | 3D rigid-body physics (Rapier/Jolt adapter) | Still missing | 2.5D `CollisionWorld` only | L |
| E2 | 3D BVH for CPU queries | Still missing | — | L |
| E3 | Spatial audio, clip playback, mixer | Still missing | `src/audio/` is procedural (StereoPanner only) | L |
| E4 | 3D navmesh | Still missing | road graph, sidewalks, flow fields | L |
| E5 | Skeletal blend trees and layers | Partly addressed | 6.7.0 humanoid rig: 18 bones, 24 IK-authored clips, upper-body mask (`HUMANOID_UPPER_BONES`), LODs; still no general blend-space graph | L |
| E6 | Scene / prefab serialization | Still missing | `SaveStore` key-value only | L |
| E7 | Draco / Meshopt / KTX2 in `AssetLibrary` | Partly addressed | `KTX2Loader` used in `webgpu/terrain/pbrTextures.ts`; GLB library still plain | M |
| E8 | General UI / text / i18n | Still missing | HUD widgets only | L |
| E9 | Inspector / editor | Still missing | diagnostics overlays only | L |
| E10 | Gamepad rumble and remapping | **Already fixed** (rumble) | `src/input/haptics.ts` dual-rumble via `vibrationActuator`; remapping still missing (`src/input/actions.ts` bindings are code) | M for remapping |
| E11 | Networking | Still missing | — | L |

## Proposals (not implemented here)

In the order I'd take them:

1. **A7 + A9**: the two remaining per-frame allocations (S, once `traffic.ts` is free).
2. **B2 follow-up**: pin the `three` peer range to `~0.186` or add a CI job on the next three release (S).
3. **G4**: `GameSkyOptions` for the cloud and atmosphere uniforms (M).
4. **C1, step 1**: one benchmark module and one diagnostics overlay (M each).
5. **C4 / C3 / C7**: Render Lab placements out of `src/webgpu/` and an optional-field `WorldQuery` (M).
6. **C5 / C6**: Curbside numbers into profiles; retire the legacy input and audio (M–L, after main settles).
7. **P3**: subpath exports (M), after C1 so the split follows the real module boundaries.
8. **C2**: decide on `feat/6.1.0-active-ragdolls` against the 6.7 humanoid rig (M).
9. **G1**: `topFallback` when a game wants off-screen SSR fallback (S–M).
10. **G3, E1–E11**: larger features; scope each on its own.

## Also fixed on this branch

- **Reproducible people GLBs** (not in the audit): on unmodified 6.7.0, `tests/humanoid.test.ts › builds the same GLB
  bytes` failed on this machine (Node 24.22). `((v + 0.055) / 1.055) ** 2.4` in `src/assets/humanoid/glb.ts` differs
  by one ULP between V8 versions, and the printed `baseColorFactor` changed 7 bytes of `cop.glb`. Factors are now
  rounded to 1e-9 and the 9 Curbside people are rebuilt (`npm run build:people`).
