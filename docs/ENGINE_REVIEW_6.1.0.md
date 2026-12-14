# Fresnel Engine `v6.1.0` — Comprehensive Efficiency, Feature, Parity & Cohesion Review

**Date:** December 14, 2026  
**Audited Revision:** `6.1.0` (`origin/main` @ `86b6a25`, ~57.1k LOC across 150 TypeScript files in `src/`)  
**Reference Comparison:** Render Lab (`/home/dmw/dev/render-lab/src/`, 57 files)  
**Note:** The companion active-ragdoll feature branch (`feat/6.1.0-active-ragdolls`) adds soft joint limits, NASA Neutral Body Posture, active PD muscles, rotational impacts, and fall-bracing reactions on top of `6.1.0`.

---

## Executive Verdict

| Question | Grade | Direct Answer |
|---|---|---|
| **Is it efficient & performant?** | **B+** | Rendering, hitch prevention (`PerfProbe`, `prewarm()`, `QualityManager`, runtime effect latching), and classic sim hot loops (`CollisionWorld`, `DebrisSystem`, `CharacterActor`) are strong. However, several WebGPU hot loops still allocate per frame, a few DOM/GPU caches lack `dispose()`, `three` is duplicated in `dependencies` + `peerDependencies`, and `GamePipeline.renderFrame()` has a persistent-state mutation bug. |
| **Does it have all Render Lab features?** | **A (100% lib / B+ in `GamePipeline`)** | **Yes at the library level**: all **48 / 48** rendering, simulation, and tool modules from Render Lab are ported 1:1 into `src/webgpu/` with zero stubs, plus 17 engine-native additions. However, **`GamePipeline` + `GameSky`** do not yet wire several Render Lab features (CSM, scene reflection probes, `TopDownFallback`, lensflare, fine cloud/atmosphere sliders, and dynamic resolution). |
| **Is everything cohesive?** | **C+** | **Not yet.** This is the #1 thing holding Fresnel back from feeling like a single world-class engine. The codebase currently carries **14 duplicated/parallel subsystems** (classic `src/` vs `src/webgpu/`, two vehicles, two crowds, two city builders, two input systems, four benchmarkers), mixes `three` and `three/webgpu` imports, splits terrain queries (`heightAt` vs `WorldQuery`), and embeds game-specific logic from **Render Lab, Curbside, Sign Off, and Exo Genesis** directly inside core `src/`. |
| **Does it have everything needed for a game?** | **B-** | **For arcade/action/driving/open-world/stylized 3D web games: almost everything**, and its WebGPU/TSL renderer + procedural audio + touch/virtual-controller stack rival commercial web engines. **For a general-purpose 3D game engine: 11 major pillars are still missing** (general 3D rigid-body physics, true 3D collision/BVH, spatial audio + audio file playback, 3D NavMesh/A*, general UI/text/dialogs, scene/prefab serialization, skeletal blend trees, Draco/KTX2 asset streaming, networking, gamepad rumble/remapping, and an inspector/editor). |

---

## 1. Efficiency & Performance Audit

### 1.1 What Is Already Excellent
- **WebGPU/WebGL2 Dual Backend & Hitch Discipline (`src/webgpu/game/gamePipeline.ts`, `src/webgpu/core/perfProbe.ts`, `src/core/frameStats.ts`)**: `prewarm()` forces frustum culling off and hidden/pooled meshes visible through the real post-processing graph to compile pipelines upfront; `latchRuntimeEffect()` prevents mid-gameplay post-graph rebuilds on SSR/motion-blur transitions; TAA/TAAU resize rebuilds are debounced by 250 ms; `PerfProbe` tracks p50/p95/p99, hitch causes, and shader compile events.
- **Adaptive Quality (`src/core/qualityManager.ts`)**: Hysteresis, cooldown timers, upgrade ceilings, and `canChange()` gating prevent mid-action tier-switch freezes.
- **Zero-GC Core Sim Loops**: `CollisionWorld` (integer-packed 2D spatial hash + DDA raycast), `SpatialHash2D`, `GameWorld.queryInto()` / `each()` (re-entrant scratch stacks), `DebrisSystem`, and `CharacterActor` are disciplined about scratch math.
- **Per-File ESM Build (`vite.lib.config.ts`)**: `preserveModules: true` emits individual `.js` files with `three` externalized.

### 1.2 Per-Frame Heap Allocation Hotspots (GC Pressure)
Eliminating these is low-effort and will tighten p99 frame times on mobile and low-end GPUs:

| File & Location | Allocation Per Frame / Call | Fix |
|---|---|---|
| `src/webgpu/sky/clouds.ts:699-723` | Up to **11 `new THREE.Color()`** objects inside `.lerp(...)` chains in `update()` | Hoist module-level scratch `THREE.Color` instances |
| `src/webgpu/foliage/wind.ts:160` | `new THREE.Vector2(vx, vz)` every frame for camera wake smoothing | Reuse a single scratch `Vector2` |
| `src/webgpu/lighting/virtualShadowMaps.ts:231,241` | `new THREE.Color()`, `hidden: [Object3D, boolean][]` tuples, and `holdShadows(scene)` array + closure on every dirty page pass | Pre-allocate scratch color, visibility parallel arrays, and reusable shadow-hold buffer |
| `src/webgpu/post/volumetric.ts:90,103` & `src/webgpu/post/topdown.ts:157` | `hide.map((o) => o.visible)` + `forEach` closure every shadow/topdown render | Reuse a `Uint8Array` / `boolean[]` visibility scratch buffer |
| `src/webgpu/foliage/trees.ts:800` | Non-instanced path runs `Array.from(order).sort(...).slice(0, POOL)` (2 arrays + comparator/frame) | Maintain a reusable index array sorted in-place |
| `src/physics/simulations.ts:292` | Default param `wind = new THREE.Vector3(4.5, 0.2, 1.4)` allocates on every `ClothSimulation.step()` call omitting `wind` | Hoist `DEFAULT_WIND` frozen constant |
| `src/ai/traffic.ts:1010,2130` | Spreads `[...this.sirenSources]` every frame; `CrowdSystem.update()` calls `outs.filter(...)` on edge transitions | Iterate `this.sirenSources` directly; use a scratch edge array |
| `src/webgpu/core/world.ts:27,42-50` | `holdShadows()` allocates `held[]` + closure per secondary pass **and** holds a module-level strong reference to `scene` in `lightCache` (prevents GC of disposed scenes!) | Use a `WeakMap<THREE.Scene, ...>` and a reusable scratch array |

### 1.3 Resource Cleanup (`dispose()`) & Memory Leak Gaps
72 of 87 resource-allocating modules implement `dispose()`. The genuine leaks to close:
- **`src/input/safeArea.ts:20-35`**: Attaches permanent `window` `resize`/`orientationchange` listeners at module import time and appends `<div class="safe-probe">` to `document.body` with no teardown.
- **`src/input/haptics.ts:136-145`**: Appends a hidden `<label>/<input>` iOS haptic switch element to `document.body` with no removal hook.
- **`src/webgpu/water/ocean.ts`**: `createMesh()` creates `PlaneGeometry` + `MeshBasicNodeMaterial` without exposing a `dispose()` method.
- **`src/world/urbanTextures.ts:37`**: `pbrPixelCache` (`Map<string, CachedPbrPixels>`) caches raw `Uint8Array` pixel buffers forever with no eviction/clear API.
- **`src/webgpu/core/bluenoise.ts`**, **`src/webgpu/core/tex.ts`**, **`src/audio/noise.ts`**: Module-level cached GPU textures and `AudioBuffer`s with no disposal hook for multi-scene/SPA unmount.

### 1.4 Packaging, Tree-Shaking & Bundle Hygiene
- **Duplicate `three` risk (`package.json:45-50`)**: `"three": ">=0.186.0"` is listed in **both** `dependencies` and `peerDependencies`. Remove it from `dependencies` so consumers never accidentally install two copies of Three.js.
- **`"sideEffects": false` violation (`package.json:64`)**: `src/input/safeArea.ts:20-23` runs `window.addEventListener(...)` at top-level module evaluation, which violates `"sideEffects": false` (bundlers may drop it or behave unpredictably). Make `safeArea` lazy-initialized on first read with an explicit `disposeSafeArea()`.
- **Coarse package exports (`package.json:21-31`)**: Only `.` and `./webgpu` are exported, and `src/index.ts` re-exports `export * as gpu from './webgpu'` plus `webgpu/game` and `webgpu/stylized/*` at the root barrel. Adding granular subpath exports (`fresnel-engine/core`, `/physics`, `/ai`, `/audio`, `/input`, `/world`, `/ui`, `/webgpu`, `/stylized`) lets lightweight games avoid pulling the full WebGPU/TSL module graph into bundle analysis.

### 1.5 Runtime Bugs & Fragility Found
1. **`GamePipeline.renderFrame()` state leak (`src/webgpu/game/gamePipeline.ts:689`)**: `if (extra) Object.assign(f, extra)` mutates the persistent `this.frame` object in-place. Any transient field passed in `extra` (e.g., `underwater`, `fireIntensity`) sticks permanently on all future frames until explicitly overwritten.
2. **Private Three.js internals (`src/webgpu/game/gamePipeline.ts:582,789`)**: Directly accesses `renderer._nodes.nodeFrame.update()` and `renderer._objects._renderObjects`. These are private r186 properties that can silently break on Three.js updates — isolate behind a small version-guarded adapter with fallback.
3. **`EngineLoop` gaps (`src/core/loop.ts`)**: No `timeScale` / pause support, no `visibilitychange` auto-pause hook, and calling `step(nowMs)` headlessly before `start()` pollutes `emaMs` on frame 1 because `lastMs` initializes to `0`.
4. **ECS scaling (`src/core/ecs.ts`)**: `GameWorld` uses `Map<string, Map<EntityId, unknown>>`; `destroyEntity()` scans every component store (`O(C)` per destruction). Fine for hundreds of entities, but an archetype/bitset or sparse-set store is needed if scaling to 10k+ active ECS entities.
5. **Node/SSR crashes (`navigator is not defined`)**: Unguarded `navigator.userAgent` in `src/webgpu/materials/cloth.ts:53`, `src/webgpu/water/fluid3d.ts:76`, `src/webgpu/foliage/trees.ts:455`, and `src/input/haptics.ts:129-130` (already causing 2 failures in `tests/webgpuSystems.test.ts` on Node 20), plus unguarded `window`/`document` in `src/input/actions.ts:282`, `src/world/biomeTextures.ts:47`, and `src/webgpu/core/tex.ts:172`.

---

## 2. Render Lab Feature Parity Audit

### 2.1 Library Parity (`src/webgpu/` vs `render-lab/src/`): **48 / 48 (100%)**
Every single rendering, simulation, lighting, material, post-processing, and diagnostic module from Render Lab is ported into `src/webgpu/` with **zero stubs and zero dropped shaders/presets/debug views**:
- **Sky & Atmosphere**: Hillaire 2020 physical atmosphere (transmittance + sky-view LUT, moon, stars, double rainbow), Nubis³ Alligator volumetric clouds + cirrus + temporal reprojection + cloud shadows, 64×36×32 froxel volumetric fog (Cornette-Shanks / dual-lobe HG), height fog, god rays, volumetric light.
- **Lighting & Shadows**: Virtual Shadow Maps (paged 4-tier clipmap), Probe GI + SSGI + interior volumes + probe refit + generalized `GlobalSdf`, ReSTIR DI / clustered / stochastic festoon lights, LTC area lights, long-range terrain horizon shadows, GTAO + bilateral denoiser + multi-bounce interreflection + cone-intersection specular occlusion, screen-space contact shadows.
- **Post-Processing & Optics**: Energy-conserving 7-level bloom (CoD AW) + threshold bloom, Refined Hi-Z SSR (5-level min-Z + blue-noise + VRRT + temporal), Cinematic Bokeh DoF (physical f-stop + N-blade aperture), velocity-buffer motion blur, AgX/ACES/Neutral/Reinhard tonemapping + Rec.709/ACEScg/Ghost colour spaces + Kelvin white balance, bilateral-grid local tonemapping, Purkinje night vision, EV auto-exposure, FXAA/SMAA/MSAA/TAA/TAAU/FSR 1 (EASU+RCAS), Software VRS, and all 42 debug views.
- **World, Water, Materials & Compute**: Crest 4-cascade wave water + caustics + planar mirror + boat/wake + stream + deformable mud + 3D compute fluid smoke, CDLOD quadtree terrain + terrain virtual texturing + hex-tiling/POM/decals, forest + seasonal LUT + octahedral impostors + strand-LOD grass + Nanite-style hero clusters, Substrate/sheen/clearcoat/thin-film/Burley SSS/cloth BRDF/metamaterial car paint/compute Verlet cloth/17-joint IK, SAH triangle BVH + compute path-trace reference + compute swarm + WBOIT.
- **17 Engine-Native Additions** not in Render Lab: `GamePipeline`, `GameSky`, `GameBenchmark`, `PerfProbe`, `createGpuRenderer`, `WorldQuery`, `CrestOcean`, `surfaceFx`, `toNodeMaterial`, and the `stylized/` toolkit (`BroadcastPost`, `DynamicFlashLights`, `PrintedConstruction`, `stylizedShaders`).

### 2.2 Remaining Wiring Gaps in `GamePipeline` & `GameSky` (`src/webgpu/game/`)
While `examples/render-lab/` uses all 48 modules directly, games using the high-level `GamePipeline` + `GameSky` wrapper currently cannot access these Render Lab features without dropping down to raw `buildPost()`:

1. **`TopDownFallback` hardcoded to `null`** (`src/webgpu/game/gamePipeline.ts:733`): No option or setter on `GamePipeline` to attach `buildWorldOcclusion()` for off-screen SSR fallback.
2. **CSM 4-Cascade Shadows (`CSMShadowNode`)**: Explicitly disabled (`csm: false`) in `GAME_SETTING_OVERRIDES`; `GameSky` only manages a single texel-snapped `DirectionalLight`.
3. **Scene Reflection Probes (`buildProbe`)**: `GameSky` only bakes an analytic `SkyMesh` PMREM; baked/live 1-face-per-frame scene cubemap probes aren't integrated.
4. **`GameSky` hardcodes cloud & atmosphere parameters** (`src/webgpu/game/gameSky.ts:164-180,214-221`): Doesn't forward `cloudPreset`, `cloudType`, `cloudDensity`, `cloudSilver`, `cloudCirrus`, `cloudAltitude`, `cloudPhase`, `cloudNoise`, `rayleighSpace`, `atmosphere` mode, `manualSnow`, or `underwater` from `pipeline.settings` / options, and doesn't build a sun `LensflareMesh`.
5. **`BatchEPostDeps` typing ergonomics (`src/webgpu/post/post.ts`)**: `terrainShadow` and `extraLights` are required fields on `BatchEPostDeps`, whereas `gi`, `vsmPages`, `computeGpu`, `fluid3d`, `batchH`, `prePassCull` are optional — making it awkward for a game to attach only `gi` or `vsmPages` via `pipeline.setDeps()`.

---

## 3. Cohesion & Architectural Fragmentation Audit

This is the single highest-leverage area to elevate Fresnel Engine from *"a powerful collection of game-proven modules"* to *"a cohesive, best-in-class engine"*.

### 3.1 The 14 Duplicated / Parallel Subsystems
Even though classic `src/` modules (`src/world/*`, `src/vfx/*`, `src/ai/traffic.ts`, `src/physics/vehicle.ts`) **already import `three/webgpu` and `three/tsl`**, the repo still carries parallel implementations across 14 domains:

| Domain | Primary / Classic (`src/`) | Parallel (`src/webgpu/` or `src/`) | Recommended Resolution |
|---|---|---|---|
| **Wind** | `world/wind.ts` (`WindField`) | `webgpu/foliage/wind.ts` (`createWindField`) | Unify into one `WindField` with optional GPU wake texture |
| **Terrain** | `world/terrain.ts` (`TerrainSystem`) | `webgpu/terrain/{terrainLod,terrainVt,surface}.ts` | Make `TerrainSystem` a single API supporting simple heightfield, CDLOD, and VT modes |
| **Water** | `world/water.ts` (`WaterSurface`) | `webgpu/water/{water,ocean,waterMesh}.ts` | Unify under `WaterSystem` (cheap/Gerstner, Crest cascades, planar mirror, ocean) |
| **Foliage** | `world/foliage.ts` (`FoliageSystem`) | `webgpu/foliage/{trees,grass,impostor,clusters}.ts` | Unify under one foliage/instancing module with optional impostor & strand-LOD tiers |
| **Boat** | `physics/boat.ts` | `webgpu/water/boat.ts` | Keep one `BoatActor` that optionally writes to a wake buffer |
| **Cloth / Fluid / Mud** | `physics/simulations.ts` | `webgpu/materials/cloth.ts`, `webgpu/water/{fluid3d,mud}.ts` | Consolidate into one module per sim with automatic WebGPU compute → CPU fallback |
| **Character IK / Ragdoll** | `physics/character.ts` (+ `activeRagdoll.ts`) | `webgpu/materials/characterIk.ts` | Merge the best of both (active ragdoll + obstacle-aware IK) into one `CharacterActor` |
| **Vehicles** | `physics/vehicle.ts` (3D 4-wheel suspension) | `physics/arcadeVehicle.ts` (pure-math XZ arcade) | Keep both as distinct **strategies** (`SuspensionVehicle` vs `ArcadeVehicle`) sharing a common `VehicleInterface` |
| **Crowds** | `ai/traffic.ts` (`CrowdSystem`) | `ai/sidewalks.ts` (`SidewalkCrowdSim`) | Deprecate `CrowdSystem` or make it a thin preset of `SidewalkCrowdSim` |
| **Input & Touch** | `core/input.ts` + `ui/touchControls.ts` | `input/{actions,virtualController}.ts` | Retire legacy `core/input.ts` + `ui/touchControls.ts` in favor of `src/input/*` |
| **City Builders** | `world/city.ts` (`CityBuilder`) | `world/cityMap.ts` (`MapCityBuilder`) | Make procedural grid city a generator that outputs a `CityMapFile` consumed by `MapCityBuilder` |
| **PBR Textures** | `world/{urban,biome}Textures.ts` | `webgpu/terrain/pbrTextures.ts` | Unify procedural + KTX2 PBR material library under `src/materials/` |
| **Benchmarking (×4)** | `core/benchRunner.ts`, `ui/benchmark.ts` | `webgpu/game/benchmark.ts`, `webgpu/tools/benchmark.ts` | Consolidate into one `BenchmarkSuite` + one `FrameStats` reporter |
| **Diagnostics (×3)** | `ui/profiler.ts`, `ui/debugDiagnostics.ts` | `webgpu/tools/diagnostics.ts` | Merge into one unified `EngineDiagnostics` overlay |

### 3.2 Game-Specific Code Leaked into Core `src/`
Core engine modules should never contain hardcoded demo coordinates, game rules, or genre-specific scoring:
- **Render Lab coordinates in `src/webgpu/`**: `WorldQuery` (`src/webgpu/core/world.ts:54-86`) hardcodes Render Lab's `plaza`, `lake` (0.8 Z squash), `mud`, and `stream`; hardcoded coordinates appear in `lighting/interior.ts:21-29` (`PAVILION`), `terrain/surface.ts:384-399` (`PLAZA_DECALS`), `materials/characterIk.ts:109-125` (`plazaObstacles`), `materials/advancedMaterials.ts` (plinths), and `foliage/wind.ts:175` (vortex at `(-14, -14)`).
- **Curbside rules in `src/`**: `ai/sidewalks.ts` (ped HP, punch/shoot ranges, stagger/KO timers, temper odds, loot tables), `ai/wildlifeAndDogs.ts` (stray dogs, gulls, shark), `physics/{ramps,stunts,nitro,vehicleContacts}.ts` (`PIT_COP_BONUS`, stunt labels, near-miss scoring), `input/{pointSteering,pedalZones,tuning}.ts` (Curbside defaults).
- **Demo leakage in `src/core/`**: `src/core/input.ts:10-31` hardcodes `ragdollPressed`, `gustPressed`, `handbrake`, `ads`, `cameraTogglePressed`; `src/core/audio.ts:42-91` hardcodes wind noise + sports-coupe engine oscillators.
- **Recommended boundary**: Keep `src/core/`, `src/physics/`, `src/rendering/`, `src/audio/`, `src/input/`, `src/ai/` **100% genre-agnostic**, and move genre kits into optional **subpath packages / plugins** (e.g. `fresnel-engine/kits/urban`, `fresnel-engine/kits/stylized`, `fresnel-engine/kits/render-lab`).

### 3.3 Cross-Cutting API Splits
- **Height queries**: Classic `src/` uses `(x, z) => number`; `src/webgpu/` uses `WorldQuery`. Unify on a minimal, generic `WorldSurfaceQuery` (`heightAt(x, z)`, optional `normalAt`, `waterLevelAt`, `materialAt`, `sdfAt`) with no hardcoded `plaza`/`lake`/`mud` fields.
- **Mixed Three.js imports**: Standardize all `src/` files on `three/webgpu` (or cleanly separate pure-math modules that only import `three` math primitives).

---

## 4. Game-Engine Feature Completeness ("Everything Needed for a Game?")

### What Fresnel Engine Already Nails
- **AAA-class WebGPU/TSL + WebGL2 Rendering**: Physical atmosphere, volumetric clouds, froxel fog, VSM, GI/SSGI, Hi-Z SSR, GTAO, energy-conserving bloom, bokeh DoF, motion blur, TAA/TAAU/FSR 1, stylized shaders.
- **Mobile & Desktop Performance Tooling**: `QualityManager`, `PerfProbe`, `FrameRing`, `GameBenchmark`, virtual touch controllers (`VirtualController`, floating sticks, point-to-steer, pedal zones).
- **Procedural Audio & Music**: Multi-layer procedural music engine (`ProceduralMusicEngine`, `MusicDirector`), drum synthesizer, formant voice synthesizer.
- **Turnkey Urban/Action Kits**: Road graphs, traffic, sidewalk crowds, arcade & suspension vehicles, ramps/stunts/nitro, hitscan/ballistic combat, active ragdolls (on `feat/6.1.0-active-ragdolls`).

### The 11 Missing Pillars for a General-Purpose 3D Game Engine

| # | Missing Pillar | Current State in `6.1.0` | What's Needed to Be Best-in-Class |
|---|---|---|---|
| **1** | **General 3D Rigid-Body Physics** | Custom 2.5D vehicle/character/boat integrators + Verlet cloth/ragdoll only | First-class **Rapier3D (WASM)** or **Jolt (WASM)** physics adapter behind a clean `PhysicsWorld` interface (rigidbodies, convex/trimesh colliders, joints, raycasts, sweeps, triggers, sleep) |
| **2** | **True 3D Collision & Spatial BVH** | `CollisionWorld` is a 2D spatial hash with extruded `[baseY, baseY + height]` spans; `bvhRt.ts` is GPU-raytracing-only | Multi-story 3D BVH / octree for CPU raycasts, sphere/capsule sweeps, bridges, overpasses, and interiors (e.g. `three-mesh-bvh` or exposing `bvhRt.ts` CPU traversal) |
| **3** | **Spatial Audio & Asset Playback** | Procedural WebAudio synths only (`AudioBus`, `ProceduralMusicEngine`) | `AudioEngine` with 3D `PannerNode`/HRTF, distance rolloff, Doppler, decoded clip loader (`.ogg`/`.mp3`/`.wav`), audio pooling, mixer buses (`master`/`sfx`/`music`/`voice`), ducking, and reverb zones |
| **4** | **3D NavMesh & General Pathfinding** | `RoadGraph`, `SidewalkNetwork`, 2D `FlowFieldGrid` | Recast/Detour-style 3D NavMesh (WASM or TS), polygon A*, funnel smoothing, off-mesh links (jumps/ladders), and dynamic obstacle carving |
| **5** | **Skeletal Animation Blend Trees** | `AnimationStateMachine` does single-layer `crossFadeTo` + events; `CharacterBatch` is crowd-specific | General `SkinnedMesh` animation graph: 1D/2D blend spaces, bone-masked layers (upper/lower body), additive layers, root-motion extraction, and generic humanoid IK/retargeting |
| **6** | **Scene, Prefab & Save Serialization** | `SaveStore` is key-value `localStorage` JSON only | Declarative JSON/binary scene & prefab format, entity/component serialization, versioned save migrations, and hot-reloadable level definitions |
| **7** | **Asset Pipeline & Streaming** | `AssetLibrary` wraps bare `GLTFLoader` | Integrated `DRACOLoader`, `MeshoptDecoder`, `KTX2Loader` (BasisU), reference-counted LRU asset cache, distance-based chunk/LOD streaming, and progress hooks |
| **8** | **General UI, Text & Dialogs** | Specialized HUD widgets (minimap, world map, touch pad) | Reusable UI layer: MSDF/3D world-space text, modal/menu focus & gamepad navigation, dialog/subtitle system, localization (i18n), and accessibility (font scaling, colorblind presets) |
| **9** | **Runtime Inspector & Editor Tools** | Runtime tuning/diagnostic overlays only | Dev-only scene hierarchy tree, component/material inspector, transform gizmos (`TransformControls`), and live camera/lighting/collider visualizer |
| **10** | **Gamepad Rumble & Input Remapping** | Basic gamepad polling; mobile-only `haptics.ts` | `gamepad.vibrationActuator.playEffect` dual-rumble, controller-profile deadzones/glyphs (Xbox/PlayStation/Switch), and persisted user keybind remapping |
| **11** | **Networking / Multiplayer Primitives** | None | Optional `fresnel-engine/net` module: WebSocket/WebRTC transport, snapshot interpolation (building on `InterpolatedPose`), client-side prediction, and entity replication |

---

## 5. Prioritized Roadmap to "Best-in-Class"

### Phase 1 — `v6.2.0`: Quick Wins, Bug Fixes & Performance Polish (1–2 days, High ROI)
1. **Fix `GamePipeline.renderFrame()` `extra` mutation bug** (`src/webgpu/game/gamePipeline.ts:689`) and guard private Three.js `_nodes`/`_objects` calls.
2. **Fix SSR/Node safety** (`typeof navigator !== 'undefined'`, `typeof window !== 'undefined'`) in `cloth.ts`, `fluid3d.ts`, `trees.ts`, `haptics.ts`, `actions.ts`, `biomeTextures.ts`, `tex.ts` — restores 100% green `vitest run` on Node 20+.
3. **Zero-GC hot-loop cleanup**: hoist scratch `Color`/`Vector2`/visibility arrays in `clouds.ts`, `wind.ts`, `virtualShadowMaps.ts`, `volumetric.ts`, `topdown.ts`, `trees.ts`, `simulations.ts`, `traffic.ts`, and switch `world.ts` `lightCache` to `WeakMap`.
4. **Fix `package.json`**: remove `three` from `dependencies` (keep in `peerDependencies`), fix `safeArea.ts` top-level side effect, add `dispose()` to `safeArea.ts`, `haptics.ts`, `ocean.ts`, and `urbanTextures.ts` cache eviction.
5. **Close `GamePipeline` + `GameSky` parity gaps**: expose `topFallback` hook, make `BatchEPostDeps` fields all optional, forward cloud/atmosphere settings in `GameSky`, and add opt-in CSM + scene reflection probe support.
6. **Merge `feat/6.1.0-active-ragdolls`** and add `timeScale` + `visibilitychange` pause to `EngineLoop`.

### Phase 2 — `v7.0.0`: Architectural Unification & Clean Subpaths (1–2 weeks)
1. **Consolidate the 14 duplicated subsystems** into single, unified engine modules (one `WindField`, one `TerrainSystem`, one `WaterSystem`, one `FoliageSystem`, one `InputSystem`, one `BenchmarkSuite`, one `EngineDiagnostics`).
2. **Replace Render Lab's `WorldQuery`** with a generic `WorldSurfaceQuery` and move Render Lab's hardcoded `plaza`/`lake`/`pavilion` placements out of `src/webgpu/` into `examples/render-lab/`.
3. **Separate genre kits into subpath exports**: `fresnel-engine/core`, `/webgpu`, `/physics`, `/audio`, `/input`, `/ai`, `/ui`, `/kits/urban` (Curbside traffic/sidewalks/stunts/wildlife), `/kits/stylized` (Sign Off/Exo Genesis), keeping the root bundle lean and cleanly layered.

### Phase 3 — `v8.0.0`: General-Purpose 3D Game Engine Pillars (3–6 weeks)
1. **3D Physics & Collision**: Optional Rapier3D/Jolt WASM `PhysicsWorld` + CPU 3D BVH raycast/sweep queries.
2. **Full Audio Engine**: 3D spatial `PannerNode`/HRTF, `.ogg`/`.mp3`/`.wav` clip loader, mixer buses, and reverb zones alongside the existing procedural music/voice synths.
3. **Asset Pipeline**: `DRACOLoader` + `MeshoptDecoder` + `KTX2Loader` + ref-counted LRU cache in `AssetLibrary`.
4. **Animation & Navigation**: Layered `SkinnedMesh` blend trees + root motion, and 3D NavMesh A* pathfinding.
5. **Serialization, Gamepad & Dev Inspector**: Prefab/scene JSON serialization, gamepad rumble + keybind remapping, and a toggleable dev-mode scene hierarchy & gizmo inspector.
