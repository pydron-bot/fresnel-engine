# Fresnel Engine (`fresnel-engine` `v2.2.0`)

A modular, battle-tested **Three.js (`0.186+`) game engine & physically-based rendering SDK** — engineered for locked 60 fps across desktop WebGPU/WebGL 2, laptops, iPad, and mobile. Ships with **4 playable interactive demos** accessible from a unified demo hub (`https://deeek.org/fresnel-engine/`), with First-Person & Third-Person camera modes (`V`), GLB asset loading, virtual touch controls, collapsible menus, and smart context-steering Auto Demo modes.

## Quick Start

```sh
npm install
npm run dev         # Launch the Fresnel Engine Multi-Demo Hub (http://localhost:5181)
npm test            # Run full Vitest suite (33 unit tests across 9 suites)
npm run build       # Build TypeScript SDK (dist/)
npm run build:demo  # Build all 4 playable demos + Hub (dist-demo/)
```

## Included Playable Demos (`examples/`)

1. **Tethered: Tailings Basin (`examples/tether-arena/`)** — Full playable 5v5 **First-Person & Third-Person (`V`)** sci-fi tactical arena shooter powered by `AssetLibrary` + `FirstPersonViewModelRig` using Tethered's Blender `.glb` models: articulated Union & Company Exo-Frames, all **8** animated First-Person weapon viewmodels with Right-Click/`Q` ADS, recoil & Arc Blade slash (`combat/weapons.ts`), **4** playable roles/abilities (`Assault`, `Recon`, `Bulwark`, `Med-Tech`), **3** domination capture nodes, functional GLB jump pads, pickups, Tether pods, floodlights, ore carts & autonomous `Auto Match` mode.
2. **Curbside City 1:1 (`examples/curbside-city/`)** — Full 1:1 port of the **1024 m × 1024 m** Curbside city map (`city.json`) built 100% on Fresnel Engine: **1,405** real district buildings (`GLASS HEIGHTS`, `COBBLE ROW`, `NEON MILE`, `RUSTWATER DOCKS`, `MAPLE FLATS`) with shopfront awnings, vertical neon signs, rooftop water tanks & Downtown helipads, **545** roads / **290** intersections (`RoadGraph.fromNetwork`), **42** polygon parks/plazas/carparks, **7,788** instanced street props (`PropInstancer`), **3D Civic Landmarks** (Police HQ, Fire Station, Hospital + 4 covered Pay 'n' Spray bays + parked fleet), **11** animated fountains, **13** cycling lawn sprinklers, night steam vents & searchlights, **40** persistent Hidden Packages, **4** Payphone jobs, **6** multi-checkpoint Street Races, **96** AI traffic cars, **140** pedestrians, 1★–5★ Police & Searchlight Helicopter chase, `V` First-Person cockpit/street cam, and interactive `M` **WorldMapOverlay** (click fast-travel & A\* GPS waypoints) — all at **60 fps**.
3. **Alpine Rally & Lake Sandbox (`examples/alpine-sandbox/`)** — Open-world alpine valley with 3 playable modes (`E`: GT Coupe with wooden ramp jumps, 17-joint 2-Bone IK / `F` Verlet Ragdoll explorer, 4-point Gerstner `BoatActor`), `V` First-Person cockpit/helm/walk cam, 8-gate timed rally course, walkable lakeside pier, flickering stone campfire, radial `G` wind gusts, and `Clear / Rain / Storm / Snow` weather.
4. **Collision & Lidar Raycast Arena (`examples/collision-arena/`)** — Live 18-ray lidar sensor fan against spatial-hash AABB & circle colliders, wall-sliding vehicle physics, `AutopilotDriver` obstacle avoidance, `EventBus` impact telemetry, and live `SceneManager` layout switching.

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
- **`TrafficSystem` & `CrowdSystem`** (`ai/traffic.ts`) — 3-draw instanced AI traffic obeying red lights & headway braking + 2-draw instanced sidewalk pedestrians with threat scatter.

### Assets, VFX, Weather, Rendering & UI (`src/assets/`, `src/vfx/`, `src/render/`, `src/ui/`)
- **`AssetLibrary`** (`assets/gltfLibrary.ts`) — Parallel `GLTFLoader` `.glb` manifest loader & cloner with selective material isolation, shadow filtering & Fresnel team silhouette rim patching.
- **`FirstPersonViewModelRig`** (`ui/viewmodel.ts`) — Scale-preserving anti-wall-clipping camera-attached FPS weapon rig with hip-fire ↔ ADS interpolation, walk bob, mouse sway, recoil kick, melee slash & barrel muzzle queries.
- **`ParticleSystem`** (`vfx/particles.ts`) — Pooled 2-draw GPU-instanced VFX (tire smoke, nitro flames, sparks, water spray, radial bursts).
- **`WeatherSystem`** (`vfx/weather.ts`) — Toroidal camera-wrapped Rain, Storm (with lightning flashes) & Snow driving live `wetness`.
- **`RenderPipeline`** (`render/pipeline.ts`) — HalfFloat HDR `EffectComposer` + **CoD:AW `EnergyBloomPass`** + **AgX Filmic** grade/vignette + accurate full-frame draw stats.
- **`MinimapRadar`** (`ui/radar.ts`) — 2D Canvas GPS radar rendering `RoadGraph` streets, A* cyan route, traffic/police blips, objective beacon & heading-up player chevron.
- **`WorldMapOverlay`** (`ui/worldMap.ts`) — Interactive full-map 2D Canvas overlay (`M` key) displaying named districts, parks, roads, A* routes & color-coded landmarks with click-to-Fast-Travel and click-to-Set-Waypoint.
- **`TouchControls`** (`ui/touchControls.ts`) — Multi-touch virtual analog thumbstick & customizable action button cluster for mobile & tablets.
- **GLSL & WebGPU Toolkits** (`render/webgl/`, `render/webgpu/`) — `feAgxToneMapping`, `feSampleHex`, `feSpecularAA`, `feMetamaterialCarCoat`, `feRetroreflect`, `feRainRippleSlope`, `feSilhouetteRim`, `bakeProceduralSkyIbl`, `probeWebGpuLimits`, `holdShadows`, `guardLensflareForRenderTarget`.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for system diagrams and minimal bootstrap snippets.
