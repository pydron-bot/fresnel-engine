# Fresnel Engine Architecture

Hands-on usage: [GUIDE.md](./GUIDE.md). The TSL rendering library module by module: [WEBGPU_MODULES.md](./WEBGPU_MODULES.md).

## Frame flow

![A frame, from top to bottom. Input goes into fixed steps, 60 a second: simulation, then physics and AI, with sound beside them. The actors are drawn between the last two steps. Then the sky, and last GamePipeline.render with its post effects.](diagrams/frame-flow.svg)

`EngineLoop` advances the simulation in fixed steps and renders once per display frame with an interpolation factor
`alpha`; actors keep previous and current poses and draw between them, so motion is smooth at any refresh rate.

## Rendering model

- **One renderer, two backends.** `GamePipeline.create()` negotiates WebGPU limits (samplers, sampled textures) and
  falls back to `WebGPURenderer`'s WebGL 2 backend when WebGPU is unavailable or fails to initialise. Node materials and
  the TSL post chain compile to WGSL or GLSL from the same code.
- **Materials are node materials.** Engine effects attach to materials as `shaderfx` features — reducers over material
  slots (`position`, `color`, `normal`, `roughness`, `emissive`, `output` …) identified by id, rebuilt from the pristine
  base nodes when a feature is added or removed, and carried over `Material.clone()`. Classic three materials still
  render (three converts them) and can take an `emissiveNode`.
- **Settings drive the post graph, and apply in the background.** `src/webgpu/core/features.ts` defines every rendering
  setting with its options, cost and per-preset values. Engine tiers map onto presets; `GamePipeline.set(key, value)`
  rebuilds the graph only for keys in `CHAIN_KEYS`, other settings are uniforms. `GamePipeline.applySettingsAsync()`
  compiles the new graph in the background so tier/settings changes never drop the live view to 1 fps.
- **Custom tone mapping, threshold bloom and neon reflections.** `GamePipeline` accepts a custom `toneMapNode` (such as
  `agxGradeNode` from `webgpu/grade/agxGrade.ts`: custom AgX curve + 7-uniform colour grade) and `bloomThreshold: true`
  (`EnergyBloomNode` additive threshold mode controlled via `setBloomStrength` / `setBloomThreshold` uniforms).
  `NeonReflectRenderer` (`webgpu/grade/neonReflect.ts`, `kit:urban`) projects rooftop/sign neon onto wet roads in 1
  instanced draw at night.
- **Time of day without swaps.** `GameSky` runs either the physical sun or (`timeOfDay: 'keyframes'`) the 12 C¹
  keyframes of `world/timeOfDay.ts` (Original Curbside's): the key light's colour, strength and direction, the
  hemisphere fill, shadow strength, IBL strength and exposure all change continuously, the light is exactly 0 where
  the sun and moon swap, and the environment is re-baked into the same PMREM target — uniforms change, materials and
  environment textures never do, so a day cycle compiles nothing. `fitShadowView(rect)` fits the sun's shadow box to
  the visible ground in light space (`world/sunShadow.ts`: 6 m size steps, texel-snapped centre).
- **Analytic world light.** `world/worldLight.ts` shares one set of TSL uniforms (`night`, `late`, `mist`, light bars,
  blasts, the lamp table) by reference across materials; `addWorldLight` adds the street lamps (`LampField`: a float
  texture of 8 heads per 12 m cell, read per fragment), the police light bars' wash and explosions' flashes to a
  material's emission (no lights, no draws); `addLivingWindows` / `addMorningMist` are the facades' per-window night
  lights and the dawn mist. Knocked-down lamps go out through `setLampsOut` (`uOutLamps`, up to 8 heads), a uniform.
- **Things that break are uniforms and instances, not new meshes.** Street furniture a car knocks flying and poles it
  snaps (`world/knockables.ts`, `world/poles.ts`: pure sim, stepped per car before its walls) are drawn by
  `vfx/knockFx.ts` / `vfx/poleFx.ts` as extra instances in the props' own instanced batches (`PropInstancer`'s
  `knock` / `beginDynamic` / `addMatrix` / `endDynamic`); a knockable's collider is people-only (`PED_ONLY_TAG`, cars
  resolve with `VEHICLE_SOLIDS`). Wall breaches (`world/breaches.ts`, deterministic) are craters drawn by the facade
  shaders themselves (`world/breachScars.ts`: 32 slots in two uniform arrays, one inline function feeding the colour,
  glow and normal slots); their rubble is one instanced batch on a small built-in solver (`vfx/rubble.ts`,
  `vfx/destruction.ts`). Every shader feature is added at build time, so a breach or a lamp going out compiles nothing.
  TSL functions that read uniforms or textures stay inline: a `setLayout` function's code is cached across materials,
  whose uniform names differ.
- **World coupling is explicit.** Effects that need to know about the world (froxel ground fog, water, GI SDF) read a
  `WorldQuery` (`heightAt`, water level, lake, …) instead of importing a scene module.
- **Hardware limits are designed in.** Max 16 samplers per stage (texture arrays, packed channels, screen-space
  evaluation of exotic lights) and 8 vertex buffers per pipeline (packed per-vertex/per-instance attributes). Tests
  compile the engine's node materials to WGSL and GLSL in Node and check both limits.

## Module map (`src/`)

| Directory | Responsibility |
| --- | --- |
| `core/` | Loop, ECS (`defineComponent`, allocation-free queries), scene lifecycle (atomic, async `transitionTo`), event bus, input (physical key codes), cameras (`chase`, `thirdPerson`, `firstPerson`, `orbit`), persistence with migrations, quality tiers + `QualityManager` (tier-sized pool budgets), `BenchScenarioRunner` / `FrameRing`, story state machines (`storyState`: WASTED/BUSTED lifecycle, cold open, job arcs), `SeededRandom`, procedural SFX bus |
| `webgpu/game/` | `GamePipeline` (with `toneMapNode`, `bloomThreshold`, `applySettingsAsync`) and `GameSky`: the game-facing renderer |
| `webgpu/grade/` | `agxGrade` (`core`: custom AgX tone curve + 7-uniform colour grade) and `neonReflect` (`kit:urban`: 1-draw wet-road neon reflections) |
| `webgpu/core/` | Renderer bootstrap, `shaderfx` feature layer, settings/presets schema, `WorldQuery`, GPU timing, leak workarounds, blue noise, procedural textures |
| `webgpu/post/` | Post chain (`buildPost`), temporal history, energy-conserving bloom, Hi-Z, refined SSR, camera optics (bokeh DoF, local tonemap, FSR 1, TAA/TAAU), volumetric light, top-down occlusion, reflection probes |
| `webgpu/sky/`, `water/`, `terrain/`, `foliage/`, `lighting/`, `materials/`, `compute/`, `stylized/`, `tools/` | The Render Lab technique library and the engine's own TSL effects (see WEBGPU_MODULES.md) |
| `world/` | Terrain, foliage, Gerstner water (one wave table for CPU sampling and GPU displacement), wind, procedural and JSON-map cities, city shading features, prop instancing, procedural PBR textures, loose ground (surface under a car from a map's country-ground field and road styles, grip and top speed per surface, ride, wetness and snow cover), time of day (`timeOfDay`: the 12-keyframe sky, clock with glides, mist, lateness), light-space shadow fitting (`sunShadow`), the street-lamp table (`lampField`), the analytic world light (`worldLight`: lamps and knocked-out lamps, light-bar wash, blast flashes, living windows, mist), knockable street furniture (`knockables`) and snappable poles (`poles`), wall breaches (`breaches`: deterministic crater placement and merging) and their facade shader (`breachScars`) |
| `physics/` | 2.5D spatial-hash collision (circles, AABBs, OBBs, swept circles, 2D/3D raycasts with collider heights), arcade vehicle integrator (`stepVehicle`; long vehicles yaw about their rear axle, `VehicleSpec.pivot`) with multi-circle car contacts (`collideVehiclesFully` parts long bodies in one step; `collidePedVehicle` keeps people out of car bodies), PIT credit and hybrid traffic hand-off, stunt ramps, stunt scoring and style-only nitro, ridden vehicles (lean, rider seat, throw-off, tipped-over slide), vehicle damage (smoke → fire → doom timer → blast, chain ignition, crash / blast / fire damage, wreck smoulder, per-car wear rolls) and stingers (laid across the road, burst tyres), vehicle/boat/IK + 17-particle Verlet + active ragdoll (`ActiveRagdollController`, `RagdollBudgetPool`, `RAGDOLL_ACTIVE_LIMIT`: phone 2 … ultra 8), debris, cloth/smoke/mud, interpolation helpers |
| `physics/world/` | The common 3D physics interface (`PhysicsWorld`, `fresnel-engine/experimental`): bodies, joints, casts, sensors, water, characters, snapshots and a debug view, on the engine's own solver (`createPhysicsWorld`) or on Rapier, which the game hands over (`createRapierWorld`). See [physics-world.md](roadmap/physics-world.md). |
| `ai/` | Road graph with A* (binary heap) and junction arbitration, traffic with driver profiles (lane cars never step into another vehicle's body: bucketed body checks, length-aware headway; a recovery driver that backs out, gives up, never circles; turning round in the road, `roadTurn.ts`, where it is shut or ends), sidewalk crowds with profiles and separation, steering, autopilot, flow fields, wildlife herds, spatial hash |
| `experimental/fracture/` | A mesh broken into its own pieces or cut along a plane, in steps (`breakModel`, `sliceModel`, `fresnel-engine/experimental`), and those pieces drawn in one go with their physics (`BrokenPieces`). See [fracture.md](roadmap/fracture.md). |
| `assets/livelyFaces.ts`, `assets/humanoid/face*.ts`, `assets/humanoid/hair.ts` | Faces that move (`LivelyFaces`, `FaceMotion`, `fresnel-engine/characters`, experimental): one head worked out from numbers with 20 shapes and eight cuts of hair, all faces of a game in one draw, and what a face does by itself. See [faces.md](roadmap/faces.md). |
| `experimental/flocks/` | Starlings and shoals (`Flock`, `fresnel-engine/experimental`): each animal goes by its nearest neighbours, in compute passes on WebGPU and on the page with WebGL 2. See [flocks.md](roadmap/flocks.md). |
| `experimental/ropes/` | Ropes, lines and cables (`RopeSim`, `RopeView`, `TowRope`, `fresnel-engine/experimental`): chains of points that sleep while they hang still, all in one draw, and a rope that pulls between two bodies of a `PhysicsWorld`. See [ropes.md](roadmap/ropes.md). |
| `experimental/cloth/` | Flags, washing, awnings, sails and tarpaulins (`ClothSim`, `ClothView`, `fresnel-engine/experimental`): nets of points in the wind that lean on posts, boxes and the ground and sleep while they hang still, all in one draw. See [cloth.md](roadmap/cloth.md). |
| `experimental/planet/` | A whole planet from the ground to space (`Planet`, `PlanetJourney`, `fresnel-engine/experimental`): one height formula on the processor and in the shader, squares that are finer near the eye, computed air, clouds with depth, towns. See [planet.md](roadmap/planet.md). |
| `experimental/splats/` | Gaussian splats (`fresnel-engine/experimental`): reading and writing `.ply`, `.splat` and `.spz`, sorting in a worker, the engine's light and shadows on them, and a floor to drive on. See [scans.md](roadmap/scans.md). |
| `experimental/openWaterPro.ts` | `StormSea` with short waves from the graphics card, a clear, bending view of what lies in the water, beach waves, a wake and a camera that goes under (`OpenWaterPro`, `WaterOnLens`). See [open-water.md](roadmap/open-water.md). |
| `experimental/fur/` | Fur on a mesh or a skinned mesh (`FurCoat`, `fresnel-engine/experimental`): where strands grow (`roots.ts`), what a coat is like (`coat.ts`), brushing (`brush.ts`), the shape of a strand (`strand.ts`), light on it (`light.ts`) and what is drawn: strands, layers, skin and drops (`materials.ts`). See [fur.md](roadmap/fur.md). |
| `experimental/liquids/` | Water, honey, slime, snow and sand in a tank (`WebGpuLiquids`, and `WebGlLiquids` on the processor, `fresnel-engine/experimental`). They draw their whole picture without three.js. See [liquids.md](roadmap/liquids.md). |
| `ai/navigation/` | A navigation mesh in tiles (`NavMesh`, `fresnel-engine/experimental`), agents, sight and hearing with memory, cover and behaviour trees. See [navigation.md](roadmap/navigation.md). |
| `experimental/net/` | A game's components over the network (`ReplicationServer`, `ReplicationClient`, `fresnel-engine/experimental`): differences, prediction, interpolation, lag compensation, interest. See [replication.md](roadmap/replication.md). |
| `animation/` | The mixer-based state machine, baked tracks, and pose-based animation for `fresnel-engine/experimental`: motions with travel and marks, graphs of states and blends (`Animator`), IK, characters tied to their surroundings (`AnimCharacter`) and retargeting. The handover to DMS and back (`AnimPhysics`) is in `kits/characters/animatedPerson.ts`. See [animation.md](roadmap/animation.md). |
| `assets/` | GLB library (clone-safe rims), 18-bone procedural humanoid rig + near/far LODs + 26 clips + stances and climbing moves with hands and feet on moving things + GLB exporter (`assets/humanoid/*`, `kit:characters`), GPU-skinned character batches (baked clips in a data texture, one draw per body type), GLB vehicles and car shading (per-part TSL, steered front wheels and their normals, wear / rust / scratches / dents, the charred shell, retroreflective livery) |
| `audio/` | Procedural music engine (audio-clock lookahead scheduler), mood director, drums, formant voice, car audio (`carSound`: a five-speed automatic gearbox model with shift dips, kickdowns, clutch slip, starter crank / warm blip and overrun pops driving engine, tyre-squeal, gravel-crunch and backfire voices from a game's engine profiles) |
| `vfx/`, `combat/`, `animation/`, `ui/` | Particles and point sprites, decals (rubble spills too), the original Curbside's one-shot street effects on the shared pools (`streetEffects`: sparks, dust rings, puffs, debris chips), knocked-over furniture in flight and hydrant geysers (`knockFx`), toppling poles and the lamps they put out (`poleFx`), wall-breach presentation (`destruction`: scars, spill, dust, rubble by style and tier; `rubble`: chunk plans, slots, clock, solver, batch), weather, shield domes, compute swarm, blown-up cars' parts (`debris.glb`, one instanced draw); car body motion (`carBody`: pitch / roll / squash springs, crash jolts, landing slams, blast hops), driving effects logic (`drivingFx`: skid amounts, drift tint, stitched `SkidTrail`s, smoke / dust / spray rates), `GroundRibbons` (every skid, rut and scrape in one ring-buffered draw), `GlowSprites` (faked lights as additive analytic quads, one instanced draw), `LensFlares` (what strong lights do to the camera, any number in one draw) and `carLights` (render-side brake / lamp tracking, headlight cones and flares, tail lights, trails, wet smears, light bars, underglow, indicators, hazards, alarms, beacons); weapons and swept projectiles, player health and armour; animation state machine; HUD widgets, profiler, diagnostics, benchmark |

## Core vs. Genre Kits (`7.0` Split)

Per [`docs/SPLIT_7_0.md`](./SPLIT_7_0.md), every module in `src/` is classified into `core` (`fresnel-engine`,
`fresnel-engine/webgpu`) or a genre kit (`kit:urban`, `kit:vehicles`, `kit:characters`, `kit:combat`, `kit:stylized`),
enforced in CI by `tests/dependencyRules.test.ts` (`core` never imports kits; kits never import `examples/`).
Since 7.0 each kit is its own entry point, `fresnel-engine/<kit>` (`src/kits/<kit>/index.ts`), and the core entry points
export no kit names (`tests/kitSubpaths.test.ts`).

## Engine vs. game

`src/` holds mechanisms with neutral defaults. Game content — crowd and traffic profiles, wildlife species, map
styles, music presets, voices, arsenals — lives in `examples/<game>/` and is passed in through options. No engine
module imports from `examples/`. Seeded golden-snapshot tests (`tests/examples/`) pin the Curbside simulation so
refactors can't change behaviour silently. Every shipped asset under `examples/public/assets/` must be credited in
`ASSETS_CREDITS.md` (`tests/assetCredits.test.ts`).

*Landed in `6.9.0`–`6.10.0`:* active ragdoll PD drives + `RagdollBudgetPool` (`src/physics/activeRagdoll.ts`),
`EffectsSystem` + late post-TAA layer + KTX2 SFX Lab flipbooks (`src/vfx/effects.ts`, `src/vfx/sfxFlipbook.ts`,
`examples/curbside-city/curbsideFx.ts`), `MapCityBuilder` granular skip options (`skipPaving`, `skipLotBuildings`,
`skipGround`, `skipWaterfront`, `skipCityZones`, `skipFlatMountains`) + `PropInstancer` `modelPaints`, and Curbside's
1:1 island builders (`examples/curbside-city/island/{islandPaving,islandBuildings,islandGround,forest,relief}.ts`).

## Lifecycle

Every class that owns GPU, audio or DOM resources has an idempotent `dispose()`; async loads check a disposed flag
before touching the scene. `GamePipeline.dispose()` releases the post graph, listeners and renderer;
`SceneManager.dispose()` exits the active scene and disposes every registered scene.

## Verification

`npm run typecheck` (engine + demos + tests + compiled docs snippets in `tests/docs/*.ts`), `npm test` (including
`tests/docsSnippets.test.ts`, `tests/dependencyRules.test.ts`, `tests/assetCredits.test.ts`), `npm run build`,
`npm run build:demo`, `npm run test:smoke` (every demo driven with scripted input in headless Chromium, on WebGPU and
WebGL 2), and `npm run bench:ci` (phone draw budget `<= 165`, triangle budget `<= 310k`, zero mid-game compiles across
top-down, combat, chase, first-person, hood and explosion scenarios). CI runs all of them on pushes and pull requests.
