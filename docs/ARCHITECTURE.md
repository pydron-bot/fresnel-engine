# Fresnel Engine `v5.0.0` Architecture Overview

For the full hands-on programming guide, recipes, and API examples, see **[docs/GUIDE.md](./GUIDE.md)**. For 1:1 game porting standards, see **[docs/PORTING_1TO1_GUIDELINES.md](./PORTING_1TO1_GUIDELINES.md)**.

## System Overview

```mermaid
flowchart LR
  Loop["EngineLoop (60 Hz fixed)"] --> World["GameWorld ECS / SceneManager"]
  Input["InputManager + TouchControls"] --> World
  World --> Physics["CollisionWorld · Vehicle · Boat · Character IK · Simulations · Combat"]
  World --> AI["RoadGraph · 15/18-Archetype Traffic · Sidewalk/Crowd AI · Wildlife/Dogs · Autopilot"]
  World --> Nature["Sky · Clouds · Terrain/Quadtree · Crest Water · Impostors · MapCityBuilder · PropInstancer"]
  World --> VFX["ParticleSystem · Weather · ShieldDomes · PrintedConstruction · Decals"]
  World <--> Audio["AudioBus · ProceduralMusicEngine · MusicDirector · FormantVoice"]
  World <--> Bus["EventBus + SaveStore + AssetLibrary + CharacterBatch + VehicleGlbLibrary"]
  Physics & AI & Nature & VFX --> Pipe["RenderPipeline (HDR · EnergyBloom · GTAO · SSR · AgX · FSR1 · TAA) / BroadcastPostPass"]
  Physics & Nature --> Shaders["DynamicFlashLights · POM/ThinFilm/Burley · CSM/GI/Froxels · Stylized Shaders"]
  AI --> UI["MinimapRadar · WorldMapOverlay · FirstPersonViewModelRig · DebugDiagnostics · BenchmarkRunner"]
```

## Module Map (`src/`)

| Directory | Modules | Purpose |
| --- | --- | --- |
| `src/core/` | `loop`, `ecs`, `events`, `sceneManager`, `input`, `camera`, `audio`, `quality`, `storage` | Fixed-timestep runtime, ECS, pub/sub, unified input, camera rigs, quality profiles, persistence |
| `src/audio/` | `notes`, `noise`, `drums`, `musicTypes`, `musicEngine`, `musicDirector`, `formantVoice`, `exoPresets` | Zero-asset Web Audio procedural music composer, 15 percussion synths, adaptive mood director, 3-formant vocal synth |
| `src/render/` | `pipeline`, `webgl/{EnergyBloomPass,GtaoPass,SsrPass,CinematicPass,advancedMaterials,csm,froxelFog,gi,lightingAdvanced,postAdvanced,agxGlsl,surfaceGlsl,skyIbl,printShader,flashLights,stylizedShaders,broadcastPost}`, `webgpu/{bootstrap,webgpuPipeline,bvhRaytracer}` | HalfFloat HDR + GTAO + Contact Shadows + Wet SSR + DoF + Motion Blur + FSR 1 + TAA + Hi-Z + VRS + AgX, POM/Thin-Film/Charlie/Burley BRDFs, CSM/VSM, Froxel Fog, SH L2 Probes + SSGI, Clustered/Area Lights, 3D-print shader, dynamic flash lights, stylized cel/outlines/reflections, Broadcast VHS/CRT, adaptive WebGPU path, `ComputeSwarmField` & SAH BVH Path Tracer |
| `src/world/` | `sky`, `volumetricClouds`, `terrain`, `terrainLod`, `impostor`, `water`, `advancedWater`, `wind`, `foliage`, `city`, `cityMap`, `propInstancer`, `urbanTextures`, `biomeTextures` | Raymarched 3D volumetric clouds + god rays + cloud shadows, Quadtree Terrain LOD + VT, Octahedral Impostors, 4-cascade Crest Water + Wake Sim + Underwater Snell's Window, procedural & 1:1 JSON cities, GPU-instanced props, procedural urban & industrial/alien PBR textures |
| `src/physics/` | `collision`, `arcadeVehicle`, `vehicleContacts`, `vehicle`, `boat`, `character`, `debris`, `simulations` | Spatial-hash wall-sliding & raycasts, 1:1 Curbside `stepVehicle` integrator + multi-circle swept wall/car contacts & `PitCredit`, vehicles, Gerstner boats, 2-bone IK + Verlet ragdoll, pooled 1-draw 3D rigid-body debris, Verlet Cloth, Fluid Smoke & Deformable Mud |
| `src/animation/` | `stateMachine` | Skeletal `AnimationStateMachine` with smooth cross-fades, one-shot returns & normalized event callbacks |
| `src/combat/` | `weapons` | 8-weapon data-driven FPS/arena ballistics, hitscan, splash projectiles & roles |
| `src/ai/` | `roadGraph`, `steering`, `traffic`, `sidewalks`, `wildlifeAndDogs`, `autopilot`, `flowField` | A* road networks, 15/18-archetype TrafficSystem (live parked cars, 5 `DriverTrait`s, overtaking, siren yielding, road rage), `SidewalkNetwork` & `CurbsideCrowdSim` (crosswalks, `CityMood`, combat tempers), `DogPackSystem` / `SeagullFlockSystem` / `OffshoreSharkSystem` / `NorthridgeWildlifeSystem` (8-species `forest.glb` herds), 11-ray autopilot & `FlowFieldGrid` |
| `src/assets/` | `gltfLibrary`, `vehicleGlb`, `characterBatch` | Parallel GLB manifest loader, `SkeletonUtils` skinned cloner, multi-vehicle atlas slicing, and 1-draw-per-body GPU-skinned `CharacterBatch` (`ClipBank` 22 baked clips, hair/hat/bag/shades variants, 6 shirt patterns, `HeldWeapons` & `ContactShadows`) |
| `src/vfx/` | `particles`, `weather`, `shieldDome`, `decals` | Pooled 2-draw GPU particles, toroidal rain/storm/snow, Fresnel energy shield domes, 1-draw instanced `DecalSystem` |
| `src/ui/` | `touchControls`, `viewmodel`, `radar`, `worldMap`, `profiler`, `debugDiagnostics`, `benchmark` | Mobile virtual thumbstick/buttons, anti-clip FPS viewmodels, GPS radar, full interactive world map, universal `F3` `EngineProfiler` & Photo Mode, `DebugDiagnostics` copy-report overlay, and multi-tier `BenchmarkRunner` |

## Performance Rules Built Into Fresnel Engine
- **Batched Instancing Everywhere:** Foliage (3 draws), Traffic (3 draws; hybrid physics only for cars woken by a hit), Crowd (2 draws), City Props (~10 draws for 7,000+ props), Particles (2 draws), Weather (1 draw).
- **Zero-Recompile Dynamic Lighting:** `DynamicFlashLights` passes the brightest 4 transient flashes/emitters via shared view-space shader uniforms.
- **Zero-RT Stylized Reflections:** `addPlanarReflection` mirrors skinned characters across floor/mirror planes in vertex shaders with accurate plane-ray depth projection.
- **Accurate Full-Frame Telemetry:** `RenderPipeline` sets `renderer.info.autoReset = false` and calls `renderer.info.reset()` once per frame so multi-pass `EffectComposer` reports true scene draw & triangle counts.
- **Zero Far-Plane Sky Clipping:** `SkyAtmosphere` clamps the sky dome to NDC depth `clipPos.w * 0.99999` with `THREE.LessEqualDepth`, working identically at any `camera.far`.
- **Safe Mobile/iPad Scaling:** `computeSafePixelRatio` caps iPhone 3× displays at `1.85` and iPad at `1.5`, and `bindViewportResize` listens to `visualViewport` & `orientationchange`.
