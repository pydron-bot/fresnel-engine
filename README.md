# Fresnel Engine (`fresnel-engine` `v4.9.0`)

A modular, battle-tested **Three.js (`0.186+`) game engine & physically-based rendering SDK** — engineered for locked 60 fps across desktop WebGPU/WebGL 2, laptops, iPad, and mobile. Ships with **7 playable interactive demos** accessible from a unified demo hub (`https://deeek.org/fresnel-engine/`), with full Render Lab feature parity (POM, Interior Mapping, Thin-Film/Charlie/Burley BRDFs, Quadtree Terrain LOD + VT, Octahedral Impostors, CSM/VSM, Clustered Lights, Area Lights, SH L2 Probes + SSGI, 4-Cascade Crest Water + Wake Sim + Underwater Snell's Window, Fluid Smoke, Cloth, Deformable Mud, Froxel Fog, FSR 1, TAA, Hi-Z, VRS, SAH BVH Path Tracer & Benchmark Runner).

## Quick Start

```sh
npm install
npm run dev         # Launch the Fresnel Engine Multi-Demo Hub (http://localhost:5181)
npm test            # Run full Vitest suite (84 unit tests across 20 suites)
npm run build       # Build TypeScript SDK (dist/)
npm run build:demo  # Build all 7 playable demos + Hub (dist-demo/)
```

## Included Playable Demos (`examples/`)

- **Render Lab — WebGPU-native (`examples/render-lab/`)** — Render Lab reproduced 1:1 on the engine's `fresnel-engine/webgpu` modules (WebGPURenderer + TSL, automatic WebGL 2 fallback): every technique toggleable, presets Phone → Ultra, `?backend=webgl`, `?preset=`, `?diag`, `?bench`. See [docs/WEBGPU_MODULES.md](docs/WEBGPU_MODULES.md).
0. **Render Lab Feature Showcase (`examples/render-showcase/`)** — Full Render Lab parity stage showcasing POM + Self-Shadowing Cobbles, Interior-Mapped Glass Tower, Thin-Film / Charlie Velvet / Burley SSS / Multi-Scatter Gold BRDF pedestals, Quadtree Terrain LOD, 4-Cascade Crest Wave Lake + live Wake Ripple Buoy + Flowing Stream + Underwater Snell's Window view (`U`), Verlet Cloth Banner, 24 Clustered Festoon Lights, Analytic Area Light, SH L2 Irradiance Probes, SAH BVH Progressive Path-Tracer Reference Preview, Automated Multi-Tier `BenchmarkRunner`, and `DebugDiagnostics`.

1. **Sign Off: Channel 0 (`examples/signoff/`)** — Late-night 2.5D broadcast fighter (Dale Storm vs Rox Vega) powered by Sign Off's rigged `.glb` fighters (`84–88` animation clips each), lightmapped stages (`weather.glb`, `burn.glb`), 3-band quantized Lambert + Fresnel rim + VHS signal-damage wear (`applyBandedRimShader`), welded constant-pixel screen-space outlines (`addStylizedOutline`), zero-RT planar floor & mirror reflections (`addPlanarReflection`), `BroadcastPost` (NTSC YIQ chroma smear, tracking tears, radial shockwave, negative impact frames), `FormantVoice` vocals, `CHANNEL0_MUSIC_PRESETS` adaptive soundtrack, and live **`V` 3:33 a.m. Living Room TV (`room.glb`)** mode with automatic 1.7 kHz audio muffling.
2. **Exo Genesis: Touchdown (`examples/exogenesis/`)** — Alien colony defense RTS featuring Exo Genesis's full **`ProceduralMusicEngine` & `MusicDirector`** (6 adaptive moods + live per-stem mute studio), **`PrintedConstruction`** 3D-print building shaders (glowing cyan cut-rim + wireframe scanline twin + sparks), **`ShieldDomes`** Fresnel energy-lattice barriers, **`DynamicFlashLights`** plasma explosions, bioluminescent night flora, Sol day/night cycle, Auto Colony AI commander, First-Person Rover cam (`V`), and 22 Blender `.glb` models.
3. **Tethered: Tailings Basin (`examples/tether-arena/`)** — Full playable 5v5 **First-Person & Third-Person (`V`)** sci-fi tactical arena shooter powered by `AssetLibrary` + `FirstPersonViewModelRig` using Tethered's Blender `.glb` models: articulated Union & Company Exo-Frames, all **8** animated First-Person weapon viewmodels with Right-Click/`Q` ADS, recoil & Arc Blade slash (`combat/weapons.ts`), **4** playable roles/abilities (`Assault`, `Recon`, `Bulwark`, `Med-Tech`), **3** domination capture nodes, functional GLB jump pads, pickups, Tether pods, floodlights, ore carts & autonomous `Auto Match` mode.
4. **Curbside City 1:1 (`examples/curbside-city/`)** — Full 1:1 port of Curbside's **4 maps** (The City, Low Key Island, Northridge Valley, Test Lake) built 100% on Fresnel Engine: **1,405** district buildings, **545** roads / **290** intersections, **7,788** instanced Blender GLB props, GPU-skinned **`CharacterBodies`** (all 9 character GLBs + 22 baked clips + `HeldWeapons`), **Sidewalk/Crosswalk Graph** & pedestrian combat tempers, **15 City / 18 Country** GLB traffic archetypes + live stealable/alarmed parked cars + 5 `DriverTrait`s & road rage, **~3,000** named persistent citizens with 34 overhead speech bubble cues, 7-choice Talk-To (`T`) & Neon Mile **VIPERS** gang turf, autonomous physical **City Life** street scenes (medics, fire crews, tows, muggings, buskers, NPC police chases), stray/leashed **dogs**, offshore **shark**, **Northridge 8-species wildlife** (`forest.glb`), authentic 1★–5★ Police & Helicopter AI, `V` Top-Down/Chase/1P cameras, and `M` **WorldMapOverlay** — verified at **60 fps (`< 165 draws`, `< 310k tris`)** on `phone` tier.
5. **Alpine Rally & Lake Sandbox (`examples/alpine-sandbox/`)** — Open-world alpine valley with 3 playable modes (`E`: GT Coupe with wooden ramp jumps, 17-joint 2-Bone IK / `F` Verlet Ragdoll explorer, 4-point Gerstner `BoatActor`), `V` First-Person cockpit/helm/walk cam, 8-gate timed rally course, walkable lakeside pier, flickering stone campfire, radial `G` wind gusts, and `Clear / Rain / Storm / Snow` weather.
6. **Collision & Lidar Raycast Arena (`examples/collision-arena/`)** — Live 18-ray lidar sensor fan against spatial-hash AABB & circle colliders, wall-sliding vehicle physics, `AutopilotDriver` obstacle avoidance, `EventBus` impact telemetry, and live `SceneManager` layout switching.

## Engine Architecture (`src/`)

### Core Runtime (`src/core/`)
- **`EngineLoop`** (`core/loop.ts`) — Fixed-timestep (`60 Hz`) simulation accumulator with spiral-of-death clamping, render interpolation `alpha`, and EMA telemetry.
- **`GameWorld`** (`core/ecs.ts`) — Zero-dependency typed Entity-Component-System (`createEntity`, `addComponent`, `query`, `addSystem`).
- **`EventBus`** (`core/events.ts`) — Strongly-typed Pub/Sub (`on`, `once`, `off`, `emit`) with safe self-unsubscription during emit.
- **`SceneManager`** (`core/sceneManager.ts`) — Clean game-state/scene lifecycle manager (`register`, `switchTo`, `back`, `dispose`).
- **`InputManager`** (`core/input.ts`) — Unified Keyboard, Multi-Touch/Mouse orbit & zoom (pointer-ID tracked), virtual input hooks & Gamepad API poller.
- **`GameCameraRig`** (`core/camera.ts`) — Spring-damped `chase | thirdPerson | orbit` camera with terrain clearance, dynamic speed FOV & trauma shake.
- **`AudioBus`** (`core/audio.ts`) — Zero-asset procedural Web Audio synth (wind, engine hum, impacts, pentatonic chimes).
- **`QualityManager`** (`core/quality.ts`) — 5 presets (`phone | low | medium | high | ultra`), iOS/iPadOS DPR caps, and `visualViewport`-safe resize binding.
- **`SaveStore`** (`core/storage.ts`) — Versioned `localStorage` persistence with schema reset & private-browsing/Node fallback.

### World & Procedural Environments (`src/world/`)
- **`SkyAtmosphere`** (`world/sky.ts`) — Far-plane-independent Day/Sunset/Night sky dome, camera-snapped shadows, fog & auto Day/Sunset/Night PMREM IBL switching.
- **`TerrainSystem`** (`world/terrain.ts`) — Pluggable heightfield with biome colors, **3-tap Hex-Tiling**, **Kaplanyan Specular AA**, wet-shore gloss & analytical `normalAt`.
- **`WaterSurface`** (`world/water.ts`) — 6-wave directional Gerstner water with exact CPU `waveHeightAt` buoyancy parity, Fresnel reflection & whitecaps.
- **`WindField`** (`world/wind.ts`) — Shared 2D vector wind & expanding radial gust rings.
- **`FoliageSystem`** (`world/foliage.ts`) — GPU-instanced alpine conifers & swaying grass in **3 draw calls**.
- **`CityBuilder`** (`world/city.ts`) — Procedural 5-district wet-asphalt city generator with `feRainRippleSlope` puddles, crosswalks, lit-window towers (black-mortar emissive map), neon trim, street lamps, synced traffic signal orbs & automatic `CollisionWorld` registration.
- **`MapCityBuilder` & `AreaMap`** (`world/cityMap.ts`) — Data-driven 1:1 city map builder consuming arbitrary JSON map files (arbitrary road networks, polygon parks/plazas/carparks, district polygons, 1,400+ district-styled buildings, shopfront awnings, neon blade signs, rooftop details, civic landmarks & parked fleet).
- **`PropInstancer`** (`world/propInstancer.ts`) — Reusable GPU-instanced static prop scatter engine batching thousands of trees, lamps, hydrants, benches, bollards & street furniture into ~10 draw calls with automatic tree-trunk `CollisionWorld` colliders.

### Physics, Vehicles, Boats, Characters & Combat (`src/physics/`, `src/combat/`)
- **`CollisionWorld`** (`physics/collision.ts`) — 2D spatial-hash AABB & circle collision engine with iterative multi-contact wall-sliding (`resolveCircle`), `queryRadius` & exact 2D `raycast`.
- **`VehicleActor`** (`physics/vehicle.ts`) — Metamaterial chameleon + retroreflective GT coupe with 4-wheel suspension, airborne ramp-jump gravity physics, paint swap & `CollisionWorld` wall-sliding.
- **`BoatActor`** (`physics/boat.ts`) — 4-point Gerstner buoyant runabout speedboat with rudder steering, boost & shore guard.
- **`CharacterActor`** (`physics/character.ts`) — 17-joint explorer in **4 draw calls** with analytic 2-bone leg IK + 17-particle Velocity-Verlet ragdoll & smooth stand-up recovery.
- **`combat/weapons.ts`** — Data-driven 8-weapon FPS/arena combat & ballistics core (hitscan, projectile, beam, grenade, spread, recoil, reload, ammo, headshot & shield/HP damage).

### AI, Navigation & Crowd (`src/ai/`)
- **`RoadGraph`** (`ai/roadGraph.ts`) — Directed street network (`createGrid` & `fromNetwork`), synchronized N/S vs E/W traffic signal cycles, lane geometry & A* shortest-path GPS router.
- **`AutopilotDriver`** (`ai/autopilot.ts`) — 11-ray Context Steering with commitment hysteresis + 3-point reverse-turn stuck recovery FSM for obstacle-rich city & off-road driving.
- **`steering.ts`** (`ai/steering.ts`) — `steerSeek`, `steerArrive`, `steerFlee`, `steerPursuit`, and `steerSeparation`.
- **`TrafficSystem`, `SidewalkNetwork` & `SidewalkCrowdSim`** (`ai/traffic.ts`, `ai/sidewalks.ts`) — data-driven traffic (`TrafficProfile`: archetypes, mix, liveries, `DriverTrait` tunings), live stealable/alarmed parked cars, overtaking, `40 m` siren pull-over yielding & road rage, plus `1.5 m`-inset sidewalk/crosswalk graphs, `CityMood` schedules (`CrowdProfile`), car-dodge leaps & pedestrian combat tempers. Curbside's mixes, traits & districts live in `examples/curbside-city/`.
- **`DogPackSystem`, `SeagullFlockSystem`, `OffshorePredatorSystem` & `WildlifeHerdSystem`** (`ai/wildlifeAndDogs.ts`) — Instanced stray & leashed dogs, coastal gulls, an offshore circling/charging predator (optional GLB node), and herds of game-defined species (`WildlifeSpeciesDef`) with nighttime headlight eye-shine & freeze.

### Procedural Audio, Music & Voice (`src/audio/`)
- **`ProceduralMusicEngine`** (`audio/musicEngine.ts`) — Zero-asset Web Audio procedural composer & lookahead sequencer: 9 pad/formant-choir tones, synth & bowed-string basslines, 9 bell/mallet/Karplus-Strong harp tones, 5-mode arpeggiator, legato melody phrases, 15 synthesized percussion voices (`audio/drums.ts`), hall reverb, ping-pong echo, stereo chorus, grit/tape wear, seeded scores + generative drift, and live per-layer muting.
- **`MusicDirector`** (`audio/musicDirector.ts`) — Adaptive mood crossfader with daylight hysteresis, automatic combat tension escalation, manual hold locks, master dynamics compressor, and smooth 1.7 kHz TV-muffle LPF (`setMuffled`). Moods are game data (e.g. the Exo Genesis tracks in `examples/exogenesis/musicPresets.ts`, the Channel 0 cues in `examples/signoff/musicPresets.ts`).
- **`FormantVoice`** (`audio/formantVoice.ts`) — Zero-asset 3-formant gliding vowel synthesizer (`effort`, `shout`, `pain`, `oof`, `scream`, `talk`) driven by `VoiceProfile`s (Sign Off's cast lives in `examples/signoff/voices.ts`).

### Assets, VFX, Weather, Rendering & UI (`src/assets/`, `src/vfx/`, `src/render/`, `src/ui/`)
- **`AssetLibrary`, `VehicleGlbLibrary` & `CharacterBodies`** (`assets/gltfLibrary.ts`, `assets/vehicleGlb.ts`, `assets/characterBatch.ts`) — Parallel `GLTFLoader` `.glb` manifest loader, `SkeletonUtils` skinned cloner, multi-part vehicle assembly, and 1-draw-per-body GPU-skinned `CharacterBatch` (`ClipBank` 22 baked clips, hair/hat/bag/shades variants, 6 shirt patterns, `HeldWeapons` & `ContactShadows`).
- **`PrintedConstruction` & `ShieldDomes`** (`render/webgl/printShader.ts`, `vfx/shieldDome.ts`) — Height-clipped 3D-print building shader (glowing cyan cut-rim, interior cross-section, wireframe scanline twin & sparks) and Fresnel energy-lattice protective shield domes with hit-flash response.
- **`DynamicFlashLights`** (`webgpu/stylized/flashLights.ts`) — Zero-recompile 4-slot view-space dynamic point lights for explosions, muzzle flashes, lightning & combat impacts (a TSL shaderfx feature on node materials; GLSL injection on classic materials).
- **`stylizedShaders.ts` & `BroadcastPost`** (`webgpu/stylized/stylizedShaders.ts`, `webgpu/stylized/broadcastPost.ts`) — TSL 3-band quantized Lambert + Fresnel rim + VHS signal-damage wear, welded constant-pixel screen-space outlines (skinned), zero-RT planar floor/mirror reflections, and Dual-Kawase HDR bloom + NTSC YIQ VHS/CRT/shockwave post (a `GamePipeline` post effect or render-to-target).
- **`FirstPersonViewModelRig`** (`ui/viewmodel.ts`) — Scale-preserving anti-wall-clipping camera-attached FPS weapon rig with hip-fire ↔ ADS interpolation, walk bob, mouse sway, recoil kick, melee slash & barrel muzzle queries.
- **`ParticleSystem`** (`vfx/particles.ts`) — Pooled 2-draw GPU-instanced VFX (tire smoke, nitro flames, sparks, water spray, radial bursts).
- **`WeatherSystem`** (`vfx/weather.ts`) — Toroidal camera-wrapped Rain, Storm (with lightning flashes) & Snow driving live `wetness`.
- **`RenderPipeline` & `createAdaptivePipeline`** (`render/pipeline.ts`, `render/webgpu/webgpuPipeline.ts`) — Dedicated HalfFloat HDR + DepthTexture pipeline with **GTAO + Contact Shadows**, **Wet-Surface SSR**, **CoD:AW `EnergyBloomPass`**, **Bokeh DoF**, **Speed Motion Blur**, **FXAA**, **AgX Filmic**, optional **WebGPU (`three/webgpu`)** adaptive backend, and 1-draw **`ComputeSwarmField`** boids.
- **`VolumetricCloudLayer`, `DecalSystem`, `DebrisSystem`, `FlowFieldGrid`, `AnimationStateMachine` & `EngineProfiler`** — 3D raymarched cumulus clouds + god rays + ground cloud shadows, pooled 1-draw surface decals, 1-draw 3D rigid-body debris, grid flow-field pathfinding, skeletal cross-fade FSM, and universal **`F3` / `` ` ``** Live Profiler & Photo Mode across all demos.
- **`MinimapRadar`** (`ui/radar.ts`) — 2D Canvas GPS radar rendering `RoadGraph` streets, A* cyan route, traffic/police blips, objective beacon & heading-up player chevron.
- **`WorldMapOverlay`** (`ui/worldMap.ts`) — Interactive full-map 2D Canvas overlay (`M` key) displaying named districts, parks, roads, A* routes & color-coded landmarks with click-to-Fast-Travel and click-to-Set-Waypoint.
- **`TouchControls`** (`ui/touchControls.ts`) — Multi-touch virtual analog thumbstick & customizable action button cluster for mobile & tablets.
- **`DebugDiagnostics` & `BenchmarkRunner`** (`ui/debugDiagnostics.ts`, `ui/benchmark.ts`) — Live frame/draw/error telemetry overlay with one-click clipboard copy and automated multi-tier GPU/CPU benchmark suite.
- **GLSL & WebGPU Toolkits** (`render/webgl/`, `render/webgpu/`) — `feAgxToneMapping`, `feSampleHex`, `feSpecularAA`, `feMetamaterialCarCoat`, `feRetroreflect`, `feRainRippleSlope`, `feSilhouetteRim`, `bakeProceduralSkyIbl`, `probeWebGpuLimits`, `holdShadows`, `guardLensflareForRenderTarget`.

## Documentation
- **[Complete Developer & Programming Guide (`v4.9.0`)](docs/GUIDE.md)** — Step-by-step tutorials, code recipes, and API reference.
- **[Architecture Overview (`v4.9.0`)](docs/ARCHITECTURE.md)** — System diagrams, `src/` module map, and performance rules.
- **[1:1 Game Porting & Translation Guidelines](docs/PORTING_1TO1_GUIDELINES.md)** — Standing workflow, fidelity rules, and Quadro P1000 GPU verification gate.
- **[Curbside 1:1 Vehicles & Environment Plan (`v5.0.0–v5.5.0`)](docs/CURBSIDE_1TO1_VEHICLES_AND_ENVIRONMENT_PLAN.md)** — Full 6-phase technical roadmap for 1:1 vehicle physics/damage/models/audio and smooth lighting/knockables/weather.
- **[Performance Audit](docs/PERFORMANCE_AUDIT.md)** — Bottleneck analysis and mobile/desktop draw-call & triangle budgets.
