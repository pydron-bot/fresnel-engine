# Fresnel Engine (`fresnel-engine` `v1.0.0`)

A modular, battle-tested **Three.js (`0.186+`) game engine & physically-based rendering SDK** — engineered for locked 60 fps across desktop WebGPU/WebGL 2, laptops, iPad, and mobile. Ships with **3 playable interactive demos** accessible from a unified demo hub.

## Quick Start

```sh
npm install
npm run dev         # Launch the Fresnel Engine Multi-Demo Hub (http://localhost:5181)
npm test            # Run full Vitest suite (21 unit tests across 6 suites)
npm run build       # Build TypeScript SDK (dist/)
npm run build:demo  # Build all 3 playable demos + Hub (dist-demo/)
```

## Included Playable Demos (`examples/`)

1. **Curbside City (`examples/curbside-city/`)** — Full open-city synthwave stress-test built 100% on Fresnel Engine: 100 lit skyline towers with neon trim & wet-puddle asphalt (`CityBuilder`), 6×6 avenue `RoadGraph` with live signals & A* GPS `MinimapRadar`, 32 instanced AI cars (`TrafficSystem`), 64 pedestrians (`CrowdSystem`), autonomous Police Pursuit AI (`steerPursuit`), metamaterial GT Coupe + Nitro/Smoke (`ParticleSystem`), `WeatherSystem` rain/storm, seamless `E` On-Foot IK/Ragdoll, and `SaveStore` cred persistence — all in **~61 draw calls at 60 fps**.
2. **Alpine Rally & Lake Sandbox (`examples/alpine-sandbox/`)** — Open-world alpine valley with 3 playable modes (`E`: GT Coupe with wooden ramp jumps, 17-joint 2-Bone IK / `F` Verlet Ragdoll explorer, 4-point Gerstner `BoatActor`), 8-gate timed rally course, walkable lakeside pier, flickering stone campfire, radial `G` wind gusts, and `Clear / Rain / Storm / Snow` weather.
3. **Collision & Lidar Raycast Arena (`examples/collision-arena/`)** — Live 18-ray lidar sensor fan against spatial-hash AABB & circle colliders, wall-sliding vehicle physics, `EventBus` impact telemetry, and live `SceneManager` layout switching.

## Engine Architecture (`src/`)

### Core Runtime (`src/core/`)
- **`EngineLoop`** (`core/loop.ts`) — Fixed-timestep (`60 Hz`) simulation accumulator with spiral-of-death clamping, render interpolation `alpha`, and EMA telemetry.
- **`GameWorld`** (`core/ecs.ts`) — Zero-dependency typed Entity-Component-System (`createEntity`, `addComponent`, `query`, `addSystem`).
- **`EventBus`** (`core/events.ts`) — Strongly-typed Pub/Sub (`on`, `once`, `off`, `emit`) with safe self-unsubscription during emit.
- **`SceneManager`** (`core/sceneManager.ts`) — Clean game-state/scene lifecycle manager (`register`, `switchTo`, `back`, `dispose`).
- **`InputManager`** (`core/input.ts`) — Unified Keyboard, Mouse orbit/zoom & Gamepad API poller.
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
- **`CityBuilder`** (`world/city.ts`) — Procedural wet-asphalt city generator with `feRainRippleSlope` puddles, crosswalks, lit-window towers (black-mortar emissive map), neon trim, street lamps, synced traffic signal orbs & automatic `CollisionWorld` registration.

### Physics, Vehicles, Boats & Characters (`src/physics/`)
- **`CollisionWorld`** (`physics/collision.ts`) — 2D spatial-hash AABB & circle collision engine with iterative multi-contact wall-sliding (`resolveCircle`), `queryRadius` & exact 2D `raycast`.
- **`VehicleActor`** (`physics/vehicle.ts`) — Metamaterial chameleon + retroreflective GT coupe with 4-wheel suspension, airborne ramp-jump gravity physics, paint swap & `CollisionWorld` wall-sliding.
- **`BoatActor`** (`physics/boat.ts`) — 4-point Gerstner buoyant runabout speedboat with rudder steering, boost & shore guard.
- **`CharacterActor`** (`physics/character.ts`) — 17-joint explorer in **4 draw calls** with analytic 2-bone leg IK + 17-particle Velocity-Verlet ragdoll & smooth stand-up recovery.

### AI, Navigation & Crowd (`src/ai/`)
- **`RoadGraph`** (`ai/roadGraph.ts`) — Directed street network (`createGrid`), synchronized N/S vs E/W traffic signal cycles, lane geometry & A* shortest-path GPS router.
- **`steering.ts`** (`ai/steering.ts`) — `steerSeek`, `steerArrive`, `steerFlee`, `steerPursuit`, and `steerSeparation`.
- **`TrafficSystem` & `CrowdSystem`** (`ai/traffic.ts`) — 3-draw instanced AI traffic obeying red lights & headway braking + 2-draw instanced sidewalk pedestrians with threat scatter.

### VFX, Weather, Rendering & UI (`src/vfx/`, `src/render/`, `src/ui/`)
- **`ParticleSystem`** (`vfx/particles.ts`) — Pooled 2-draw GPU-instanced VFX (tire smoke, nitro flames, sparks, water spray, radial bursts).
- **`WeatherSystem`** (`vfx/weather.ts`) — Toroidal camera-wrapped Rain, Storm (with lightning flashes) & Snow driving live `wetness`.
- **`RenderPipeline`** (`render/pipeline.ts`) — HalfFloat HDR `EffectComposer` + **CoD:AW `EnergyBloomPass`** + **AgX Filmic** grade/vignette + accurate full-frame draw stats.
- **`MinimapRadar`** (`ui/radar.ts`) — 2D Canvas GPS radar rendering `RoadGraph` streets, A* cyan route, traffic/police blips, objective beacon & heading-up player chevron.
- **GLSL & WebGPU Toolkits** (`render/webgl/`, `render/webgpu/`) — `feAgxToneMapping`, `feSampleHex`, `feSpecularAA`, `feMetamaterialCarCoat`, `feRetroreflect`, `feRainRippleSlope`, `feSilhouetteRim`, `bakeProceduralSkyIbl`, `probeWebGpuLimits`, `holdShadows`, `guardLensflareForRenderTarget`.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for system diagrams and minimal bootstrap snippets.
