# @render-lab/engine (`v0.3.0`)

A modular, battle-tested **Three.js (`0.186+`) game engine & rendering SDK** distilled from [Render Lab](../render-lab) — complete with a playable open-world **Alpine Rally & Lake Sandbox** vertical slice (`examples/alpine-sandbox`).

## Quick Start

```sh
npm install
npm run dev         # Launch the playable Alpine Rally & Lake Sandbox (http://localhost:5181)
npm run test        # Run Vitest unit suite
npm run build       # Build TypeScript SDK (dist/)
npm run build:demo  # Build playable vertical-slice demo (dist-demo/)
```

## Playable Demo — Alpine Rally & Lake Sandbox (`examples/alpine-sandbox`)

- **3 Seamless Playable Modes (`E` or HUD buttons):**
  - **GT Coupe:** Metamaterial chameleon + corner-cube retroreflective coupe with 4-wheel suspension, drifting, boost, custom paint swapper, and **airborne wooden stunt ramp jumps**.
  - **On Foot (IK):** 17-joint explorer with real-time 2-bone foot-planted leg IK (walk on terrain, lakeside pier, or ramp) + **`F` Verlet Ragdoll eject / stand-up**.
  - **Lake Boat:** Varnished cedar runabout speedboat riding live 6-wave Gerstner waves with 4-point heave/pitch/roll buoyancy & wake glow.
- **8-Gate Timed Rally Course:** Glowing active checkpoint rings, split/best-lap timer, pentatonic audio chimes, and toast banners.
- **Living Alpine World:** Lakeside wooden pier with glowing lanterns, flickering stone campfire with 48 wind-drifting embers, interactive **`G` radial wind gusts** bending instanced conifers & grass, **`T` Day / Sunset / Night** lighting + auto PMREM IBL switching, 5-tier live quality switcher, and on-screen mobile touch controls.

## Engine Modules

### Core Runtime (`src/core/`)
- **`EngineLoop`** (`core/loop.ts`) — Fixed-timestep (`60 Hz`) simulation scheduler with spiral-of-death clamping, render interpolation `alpha`, and EMA frame-time telemetry.
- **`GameWorld`** (`core/ecs.ts`) — Zero-dependency typed Entity-Component-System (`createEntity`, `addComponent`, `query`, `addSystem`, `fixedUpdate`, `renderUpdate`).
- **`InputManager`** (`core/input.ts`) — Unified Keyboard (`WASD`/Arrows/`Shift`/`Space`/`E`/`F`/`G`), Mouse orbit/zoom, and **Gamepad API** action poller.
- **`GameCameraRig`** (`core/camera.ts`) — Multi-mode spring-damped camera (`chase`, `thirdPerson`, `orbit`) with terrain ground clearance, dynamic speed FOV & trauma shake.
- **`AudioBus`** (`core/audio.ts`) — Zero-asset procedural Web Audio synthesizer (ambient wind, dynamic engine hum, impacts, pentatonic checkpoint chimes).
- **`QualityManager`** (`core/quality.ts`) — 5-tier presets (`phone | low | medium | high | ultra`) with iOS/iPadOS DPR caps and `visualViewport`-safe full-screen resize binding.

### World & Nature (`src/world/`)
- **`SkyAtmosphere`** (`world/sky.ts`) — Physical Day/Sunset/Night sky dome, sun/moon directional light, exponential fog, camera-centered texel-snapped shadows, and automatic Day/Sunset/Night PMREM IBL switching.
- **`TerrainSystem`** (`world/terrain.ts`) — Pluggable heightfield with biome vertex coloring, **3-tap stochastic Hex-Tiling**, **Kaplanyan Specular AA**, wet-shore darkening/gloss, and analytical `normalAt(x, z)`.
- **`WaterSurface`** (`world/water.ts`) — 6-wave directional Gerstner water with exact CPU `waveHeightAt(x, z, time)` buoyancy parity, Fresnel sky reflection, crest whitecaps & sun sparkle.
- **`WindField`** (`world/wind.ts`) — Shared 2D vector wind & expanding radial gust rings (`triggerGust`).
- **`FoliageSystem`** (`world/foliage.ts`) — GPU-instanced alpine conifer forest & curved grass blades in **3 draw calls total**, swaying cohesively under `WindField`, with tree trunk colliders.

### Physics, Vehicles, Boats & Characters (`src/physics/`)
- **`VehicleActor`** (`physics/vehicle.ts`) — Drivable metamaterial chameleon + corner-cube retroreflective GT coupe with 4-wheel terrain-conforming suspension (real pitch & roll), true airborne ramp-jump gravity physics, steering, handbrake drift, boost, custom paint swap & glowing DRL/brake lights.
- **`BoatActor`** (`physics/boat.ts`) — Sculpted varnished cedar runabout speedboat with 4-point Gerstner wave buoyancy (heave, pitch, roll), shallow-shore collision, rudder steering, boost & glowing stern lantern.
- **`CharacterActor`** (`physics/character.ts`) — Playable 17-joint explorer in **4 draw calls** with analytic 2-bone foot-planted leg IK on arbitrary terrain + full 17-particle Velocity-Verlet/PBD ragdoll physics & smooth cubic stand-up recovery.

### Rendering & Shaders (`src/render/`)
- **`RenderPipeline`** (`render/pipeline.ts`) — HalfFloat HDR `EffectComposer` (`autoReset = false` for accurate full-frame draw telemetry) + **CoD:AW `EnergyBloomPass`** + **AgX Filmic** grade/vignette + live 5-tier quality switching.
- **GLSL Toolkits** (`render/webgl/`) — Drop-in `EnergyBloomPass`, `AGX_GLSL`, `HEX_TILING_GLSL`, `SPECULAR_AA_GLSL`, `METAMATERIAL_CAR_GLSL`, `RETROREFLECT_GLSL`, `WET_PUDDLE_GLSL`, `SILHOUETTE_RIM_GLSL`, `bakeProceduralSkyIbl`.
- **WebGPU Hardening** (`render/webgpu/bootstrap.ts`) — Adapter 16/32-sampler limit probe, `holdShadows`, `LensflareMesh` TAAU RT guard, deferred GPU disposal.
