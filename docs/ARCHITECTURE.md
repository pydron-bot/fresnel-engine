# Fresnel Engine Architecture

Hands-on usage: [GUIDE.md](./GUIDE.md). The TSL rendering library module by module: [WEBGPU_MODULES.md](./WEBGPU_MODULES.md).

## Frame flow

```mermaid
flowchart LR
  Loop["EngineLoop<br/>fixed 60 Hz sim + interpolated render"] --> Sim["Simulation<br/>GameWorld / SceneManager"]
  Input["InputManager · TouchControls"] --> Sim
  Sim --> Physics["CollisionWorld · Vehicle · Boat · Character · Combat"]
  Sim --> AI["RoadGraph · Traffic · SidewalkCrowdSim · Wildlife · Autopilot"]
  Sim <--> Audio["AudioBus · ProceduralMusicEngine · MusicDirector · FormantVoice"]
  Physics & AI --> Interp["actors.interpolate(alpha)"]
  Interp --> Sky["GameSky.update<br/>atmosphere · sun/moon (or the 12 time-of-day keys) · IBL · clouds · shadow fit"]
  Sky --> Pipe["GamePipeline.render<br/>WebGPURenderer (WebGL 2 fallback)"]
  Pipe --> Post["buildPost chain<br/>pre-pass · AO/GI · SSR · fog/froxels · clouds · DoF · bloom · tonemap · AA · custom effects"]
```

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
- **Settings drive the post graph.** `src/webgpu/core/features.ts` defines every rendering setting with its options,
  cost and per-preset values. Engine tiers map onto presets; `GamePipeline.set(key, value)` rebuilds the graph only for
  keys in `CHAIN_KEYS`, other settings are uniforms.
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
| `core/` | Loop, ECS (`defineComponent`, allocation-free queries), scene lifecycle (atomic, async `transitionTo`), event bus, input (physical key codes), cameras, persistence with migrations, quality tiers + `QualityManager`, `SeededRandom`, procedural SFX bus |
| `webgpu/game/` | `GamePipeline` and `GameSky`: the game-facing renderer |
| `webgpu/core/` | Renderer bootstrap, `shaderfx` feature layer, settings/presets schema, `WorldQuery`, GPU timing, leak workarounds, blue noise, procedural textures |
| `webgpu/post/` | Post chain (`buildPost`), temporal history, energy-conserving bloom, Hi-Z, refined SSR, camera optics (bokeh DoF, local tonemap, FSR 1, TAA/TAAU), volumetric light, top-down occlusion, reflection probes |
| `webgpu/sky/`, `water/`, `terrain/`, `foliage/`, `lighting/`, `materials/`, `compute/`, `stylized/`, `tools/` | The Render Lab technique library and the engine's own TSL effects (see WEBGPU_MODULES.md) |
| `world/` | Terrain, foliage, Gerstner water (one wave table for CPU sampling and GPU displacement), wind, procedural and JSON-map cities, city shading features, prop instancing, procedural PBR textures, loose ground (surface under a car from a map's country-ground field and road styles, grip and top speed per surface, ride, wetness and snow cover), time of day (`timeOfDay`: the 12-keyframe sky, clock with glides, mist, lateness), light-space shadow fitting (`sunShadow`), the street-lamp table (`lampField`), the analytic world light (`worldLight`: lamps and knocked-out lamps, light-bar wash, blast flashes, living windows, mist), knockable street furniture (`knockables`) and snappable poles (`poles`), wall breaches (`breaches`: deterministic crater placement and merging) and their facade shader (`breachScars`) |
| `physics/` | 2.5D spatial-hash collision (circles, AABBs, OBBs, swept circles, 2D/3D raycasts with collider heights), arcade vehicle integrator (`stepVehicle`; long vehicles yaw about their rear axle, `VehicleSpec.pivot`) with multi-circle car contacts (`collideVehiclesFully` parts long bodies in one step; `collidePedVehicle` keeps people out of car bodies), PIT credit and hybrid traffic hand-off, stunt ramps, stunt scoring and style-only nitro, ridden vehicles (lean, rider seat, throw-off, tipped-over slide), vehicle damage (smoke → fire → doom timer → blast, chain ignition, crash / blast / fire damage, wreck smoulder, per-car wear rolls) and stingers (laid across the road, burst tyres), vehicle/boat/IK + Verlet ragdoll actors (a character can ride a vehicle: `CharacterActor.mount`), debris, cloth/smoke/mud, interpolation helpers |
| `ai/` | Road graph with A* (binary heap) and junction arbitration, traffic with driver profiles (lane cars never step into another vehicle's body: bucketed body checks, length-aware headway; a recovery driver that backs out, gives up, never circles), sidewalk crowds with profiles and separation, steering, autopilot, flow fields, wildlife herds, spatial hash |
| `assets/` | GLB library (clone-safe rims), GPU-skinned character batches (baked clips in a data texture, one draw per body type), GLB vehicles and car shading (per-part TSL, steered front wheels and their normals, wear / rust / scratches / dents, the charred shell, retroreflective livery) |
| `audio/` | Procedural music engine (audio-clock lookahead scheduler), mood director, drums, formant voice, car audio (`carSound`: a five-speed automatic gearbox model with shift dips, kickdowns, clutch slip, starter crank / warm blip and overrun pops driving engine, tyre-squeal, gravel-crunch and backfire voices from a game's engine profiles) |
| `vfx/`, `combat/`, `animation/`, `ui/` | Particles and point sprites, decals (rubble spills too), the original Curbside's one-shot street effects on the shared pools (`streetEffects`: sparks, dust rings, puffs, debris chips), knocked-over furniture in flight and hydrant geysers (`knockFx`), toppling poles and the lamps they put out (`poleFx`), wall-breach presentation (`destruction`: scars, spill, dust, rubble by style and tier; `rubble`: chunk plans, slots, clock, solver, batch), weather, shield domes, compute swarm, blown-up cars' parts (`debris.glb`, one instanced draw); car body motion (`carBody`: pitch / roll / squash springs, crash jolts, landing slams, blast hops), driving effects logic (`drivingFx`: skid amounts, drift tint, stitched `SkidTrail`s, smoke / dust / spray rates), `GroundRibbons` (every skid, rut and scrape in one ring-buffered draw), `GlowSprites` (faked lights as additive analytic quads, one instanced draw) and `carLights` (render-side brake / lamp tracking, headlight cones and flares, tail lights, trails, wet smears, light bars, underglow, indicators, hazards, alarms, beacons); weapons and swept projectiles, player health and armour; animation state machine; HUD widgets, profiler, diagnostics, benchmark |

## Engine vs. game

`src/` holds mechanisms with neutral defaults. Game content — crowd and traffic profiles, wildlife species, map
styles, music presets, voices, arsenals — lives in `examples/<game>/` and is passed in through options. No engine
module imports from `examples/`. Seeded golden-snapshot tests (`tests/examples/`) pin the Curbside simulation so
refactors can't change behaviour silently.

## Lifecycle

Every class that owns GPU, audio or DOM resources has an idempotent `dispose()`; async loads check a disposed flag
before touching the scene. `GamePipeline.dispose()` releases the post graph, listeners and renderer;
`SceneManager.dispose()` exits the active scene and disposes every registered scene.

## Verification

`npm run typecheck` (engine + demos + tests), `npm test`, `npm run build`, `npm run build:demo`, and
`npm run test:smoke` (every demo driven with scripted input in headless Chromium, on WebGPU and on WebGL 2, failing
on console errors, WebGPU validation errors and failed requests). CI runs all of them on pushes and pull requests.
