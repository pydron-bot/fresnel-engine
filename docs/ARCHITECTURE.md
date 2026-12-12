# Fresnel Engine `v3.0.0` Architecture Overview

For the full hands-on programming guide, recipes, and API examples, see **[docs/GUIDE.md](./GUIDE.md)**.

## System Overview

```mermaid
flowchart LR
  Loop["EngineLoop (60 Hz fixed)"] --> World["GameWorld ECS / SceneManager"]
  Input["InputManager + TouchControls"] --> World
  World --> Physics["CollisionWorld · Vehicle · Boat · Character IK · Combat"]
  World --> AI["RoadGraph · Bezier/Ackermann Traffic · Crowd · Autopilot"]
  World --> Nature["Sky · Terrain · Water · Wind · Foliage · MapCityBuilder · PropInstancer"]
  World --> VFX["ParticleSystem · Weather · ShieldDomes · PrintedConstruction"]
  World <--> Audio["AudioBus · ProceduralMusicEngine · MusicDirector · FormantVoice"]
  World <--> Bus["EventBus + SaveStore + AssetLibrary"]
  Physics & AI & Nature & VFX --> Pipe["RenderPipeline (HDR · EnergyBloom · AgX) / BroadcastPostPass (VHS · CRT)"]
  Physics & Nature --> Shaders["DynamicFlashLights · Stylized Banded Rim · Outlines · Planar Reflections"]
  AI --> UI["MinimapRadar · WorldMapOverlay · FirstPersonViewModelRig"]
```

## Module Map (`src/`)

| Directory | Modules | Purpose |
| --- | --- | --- |
| `src/core/` | `loop`, `ecs`, `events`, `sceneManager`, `input`, `camera`, `audio`, `quality`, `storage` | Fixed-timestep runtime, ECS, pub/sub, unified input, camera rigs, quality profiles, persistence |
| `src/audio/` | `notes`, `noise`, `drums`, `musicTypes`, `musicEngine`, `musicDirector`, `formantVoice`, `exoPresets` | Zero-asset Web Audio procedural music composer, 15 percussion synths, adaptive mood director, 3-formant vocal synth |
| `src/render/` | `pipeline`, `webgl/{EnergyBloomPass,GtaoPass,SsrPass,CinematicPass,agxGlsl,surfaceGlsl,skyIbl,printShader,flashLights,stylizedShaders,broadcastPost}`, `webgpu/{bootstrap,webgpuPipeline}` | HalfFloat HDR + GTAO + Contact Shadows + Wet SSR + DoF + Motion Blur + FXAA + AgX, 3D-print shader, dynamic flash lights, stylized cel/outlines/reflections, Broadcast VHS/CRT, adaptive WebGPU path & `ComputeSwarmField` |
| `src/world/` | `sky`, `volumetricClouds`, `terrain`, `water`, `wind`, `foliage`, `city`, `cityMap`, `propInstancer`, `urbanTextures`, `biomeTextures` | Raymarched 3D volumetric clouds + god rays + cloud shadows, outdoor nature, procedural & 1:1 JSON cities, GPU-instanced props, procedural urban & industrial/alien PBR textures |
| `src/physics/` | `collision`, `vehicle`, `boat`, `character`, `debris` | Spatial-hash wall-sliding & raycasts, vehicles, Gerstner boats, 2-bone IK + Verlet ragdoll, pooled 1-draw 3D rigid-body debris |
| `src/animation/` | `stateMachine` | Skeletal `AnimationStateMachine` with smooth cross-fades, one-shot returns & normalized event callbacks |
| `src/combat/` | `weapons` | 8-weapon data-driven FPS/arena ballistics, hitscan, splash projectiles & roles |
| `src/ai/` | `roadGraph`, `steering`, `traffic`, `autopilot`, `flowField` | A* road networks, Bezier/Ackermann traffic & crowds, 11-ray autopilot, `FlowFieldGrid` obstacle pathfinding |
| `src/assets/` | `gltfLibrary`, `vehicleGlb` | Parallel GLB manifest loader, `SkeletonUtils` skinned cloner, multi-vehicle atlas slicing |
| `src/vfx/` | `particles`, `weather`, `shieldDome`, `decals` | Pooled 2-draw GPU particles, toroidal rain/storm/snow, Fresnel energy shield domes, 1-draw instanced `DecalSystem` |
| `src/ui/` | `touchControls`, `viewmodel`, `radar`, `worldMap`, `profiler` | Mobile virtual thumbstick/buttons, anti-clip FPS viewmodels, GPS radar, full interactive world map, universal `F3` `EngineProfiler` & Photo Mode |

## Performance Rules Built Into Fresnel Engine
- **Batched Instancing Everywhere:** Foliage (3 draws), Traffic (3 draws), Crowd (2 draws), City Props (~10 draws for 7,000+ props), Particles (2 draws), Weather (1 draw).
- **Zero-Recompile Dynamic Lighting:** `DynamicFlashLights` passes the brightest 4 transient flashes/emitters via shared view-space shader uniforms.
- **Zero-RT Stylized Reflections:** `addPlanarReflection` mirrors skinned characters across floor/mirror planes in vertex shaders with accurate plane-ray depth projection.
- **Accurate Full-Frame Telemetry:** `RenderPipeline` sets `renderer.info.autoReset = false` and calls `renderer.info.reset()` once per frame so multi-pass `EffectComposer` reports true scene draw & triangle counts.
- **Zero Far-Plane Sky Clipping:** `SkyAtmosphere` clamps the sky dome to NDC depth `clipPos.w * 0.99999` with `THREE.LessEqualDepth`, working identically at any `camera.far`.
- **Safe Mobile/iPad Scaling:** `computeSafePixelRatio` caps iPhone 3× displays at `1.85` and iPad at `1.5`, and `bindViewportResize` listens to `visualViewport` & `orientationchange`.
