# Fresnel Engine — Complete Developer & Programming Guide (`v4.9.0`)

Welcome to **Fresnel Engine** (`fresnel-engine`), a modular Three.js (`0.186+`) physically-based & stylized rendering and game-runtime SDK engineered for locked **60 fps** across desktop WebGPU/WebGL 2, laptops, iPad, and mobile browsers.

This guide walks through **everything you need to build complete 3D games with Fresnel Engine** — from installing the SDK and bootstrapping a game loop to building open-world cities, FPS arenas, RTS colonies, stylized 2.5D fighters, procedural Web Audio soundtracks, custom shaders, and mobile-friendly controls.

---

## Table of Contents

1. [Installation & Project Setup](#1-installation--project-setup)
2. [Core Runtime Architecture](#2-core-runtime-architecture)
   - [EngineLoop (Fixed-Timestep Simulation)](#21-engineloop-fixed-timestep-simulation)
   - [GameWorld ECS & SceneManager](#22-gameworld-ecs--scenemanager)
   - [EventBus & SaveStore](#23-eventbus--savestore)
   - [InputManager & TouchControls](#24-inputmanager--touchcontrols)
   - [GameCameraRig (First-Person, Third-Person, Chase & Orbit)](#25-gamecamerarig-first-person-third-person-chase--orbit)
   - [Quality Tiers & Mobile/iPad Safety](#26-quality-tiers--mobileipad-safety)
3. [Rendering Pipeline & Shader Toolkits](#3-rendering-pipeline--shader-toolkits)
   - [RenderPipeline (HalfFloat HDR, EnergyBloom & AgX)](#31-renderpipeline-halffloat-hdr-energybloom--agx)
   - [DynamicFlashLights (Zero-Recompile Point Flashes)](#32-dynamicflashlights-zero-recompile-point-flashes)
   - [PrintedConstruction & ShieldDomes (Sci-Fi VFX Shaders)](#33-printedconstruction--shielddomes-sci-fi-vfx-shaders)
   - [Stylized Shaders (3-Band Cel, Outlines & Zero-RT Reflections)](#34-stylized-shaders-3-band-cel-outlines--zero-rt-reflections)
   - [BroadcastPost (VHS / CRT / Shockwave / Impact Frames)](#35-broadcastpost-vhs--crt--shockwave--impact-frames)
   - [GLSL Helpers & WebGPU Utilities](#36-glsl-helpers--webgpu-utilities)
4. [Worlds, Environments & Procedural Cities](#4-worlds-environments--procedural-cities)
   - [SkyAtmosphere, TerrainSystem, WaterSurface, WindField & FoliageSystem](#41-skyatmosphere-terrainsystem-watersurface-windfield--foliagesystem)
   - [Procedural & Data-Driven Cities (CityBuilder, MapCityBuilder, PropInstancer & Urban PBR Textures)](#42-procedural--data-driven-cities)
5. [Physics, Vehicles, Boats, Characters & Combat](#5-physics-vehicles-boats-characters--combat)
   - [CollisionWorld (Spatial-Hash AABB/Circle Wall-Sliding & Raycasts)](#51-collisionworld)
   - [VehicleActor, BoatActor & CharacterActor (IK + Verlet Ragdoll)](#52-vehicleactor-boatactor--characteractor)
   - [Tactical Weapons & Ballistics (`combat/weapons`)](#53-tactical-weapons--ballistics)
6. [AI, Road Networks, Traffic & Autopilot](#6-ai-road-networks-traffic--autopilot)
   - [RoadGraph & A* GPS Routing](#61-roadgraph--a-gps-routing)
   - [TrafficSystem & CrowdSystem (Smooth Bezier & Ackermann Motion)](#62-trafficsystem--crowdsystem)
   - [AutopilotDriver & Steering Primitives](#63-autopilotdriver--steering-primitives)
7. [GLB Assets & First-Person Viewmodels](#7-glb-assets--first-person-viewmodels)
   - [AssetLibrary & VehicleGlbLibrary](#71-assetlibrary--vehicleglblibrary)
   - [FirstPersonViewModelRig](#72-firstpersonviewmodelrig)
8. [Procedural Audio, Adaptive Music & Formant Voice](#8-procedural-audio-adaptive-music--formant-voice)
   - [AudioBus (Procedural SFX)](#81-audiobus-procedural-sfx)
   - [ProceduralMusicEngine & MusicDirector](#82-proceduralmusicengine--musicdirector)
   - [Writing Custom Procedural Tracks (`MusicDef`)](#83-writing-custom-procedural-tracks-musicdef)
   - [FormantVoice (Zero-Asset Character Vocals)](#84-formantvoice-zero-asset-character-vocals)
9. [HUD, Minimap Radar, World Map, Diagnostics & Benchmarking](#9-hud-minimap-radar--interactive-world-map)
10. [End-to-End Game Recipes & Reference Demos](#10-end-to-end-game-recipes--reference-demos)
11. [Performance Budgets, Testing & Best Practices](#11-performance-budgets-testing--best-practices)
12. [Advanced Engine Systems Added in `v3.1–v4.9`](#12-advanced-engine-systems-added-in-v31v49)

---

## 1. Installation & Project Setup

### Using Fresnel Engine in Your Own Project

```bash
npm install fresnel-engine three
```

> Peer dependency: `three >= 0.186.0`. Fresnel Engine ships full ES modules (`dist/index.js`) and TypeScript declarations (`dist/index.d.ts`).

### Developing Inside the Fresnel Engine Repo

```bash
git clone https://github.com/pydron-bot/fresnel-engine.git
cd fresnel-engine
npm install
npm run dev         # Start multi-demo Hub on http://localhost:5181
npm test            # Run all Vitest unit tests
npm run typecheck   # Strict TypeScript check
npm run build       # Build library SDK into dist/
npm run build:demo  # Build Hub + all 6 playable demos into dist-demo/
```

### Minimal "Hello 3D World" (~35 lines)

```ts
import * as THREE from 'three';
import {
  EngineLoop,
  InputManager,
  RenderPipeline,
  SkyAtmosphere,
  TerrainSystem,
  VehicleActor,
  GameCameraRig,
} from 'fresnel-engine';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.15, 800);

// Creates WebGLRenderer, appends canvas, sets up HDR + EnergyBloom + AgX, and binds resize automatically
const pipeline = new RenderPipeline(scene, camera, { tier: 'high', exposure: 1.05, bloomStrength: 0.35 });
const input = new InputManager();
input.attach(pipeline.renderer.domElement);

const sky = new SkyAtmosphere(scene, pipeline.renderer, { hour: 16.5, shadowMapSize: 2048 });
const heightAt = (x: number, z: number) => Math.sin(x * 0.04) * Math.cos(z * 0.04) * 2.2;
new TerrainSystem(scene, { size: 320, segments: 128, waterLevel: -4, heightAt });

const car = new VehicleActor(scene, heightAt, new THREE.Vector3(0, 0, 0), 0);
const rig = new GameCameraRig(camera, heightAt);

new EngineLoop({
  fixedStep: 1 / 60,
  onFixedUpdate(dt) {
    const s = input.poll();
    car.update(dt, { throttle: s.moveY, steer: s.moveX, handbrake: s.handbrake, boost: s.boost }, sky.sunDir, sky.sunColor, sky.night);
  },
  onRender(dt) {
    rig.update(dt, car, 0, 0, 0);
    sky.update(camera.position);
    pipeline.render(dt);
  },
}).start();
```

---

## 2. Core Runtime Architecture

### 2.1 `EngineLoop` (Fixed-Timestep Simulation)

`EngineLoop` decouples deterministic **60 Hz physics/AI** from variable display refresh rates (30–240 Hz) and clamps frame deltas (`maxFrameDt = 0.1`, `maxSubSteps = 5`) so switching browser tabs never causes physics explosions.

```ts
const loop = new EngineLoop({
  fixedStep: 1 / 60,
  maxFrameDt: 0.1,
  maxSubSteps: 5,
  onFixedUpdate(dt) {
    // Physics, AI, timers, collisions (exact 1/60 s step)
  },
  onRender(dt, alpha, emaMs) {
    // Visual interpolation, camera smoothing, rendering
    const fps = Math.round(1000 / Math.max(1, emaMs));
    pipeline.render(dt);
  },
});
loop.start();
// Later: loop.stop();
```

### 2.2 `GameWorld` ECS & `SceneManager`

Use `GameWorld` when you want clean entity-component separation across systems:

```ts
import { GameWorld, type GameSystem } from 'fresnel-engine';

const world = new GameWorld();
const player = world.createEntity();
world.addComponent(player, 'pos', { x: 0, z: 0 });
world.addComponent(player, 'hp', { current: 100, max: 100 });

const regenSystem: GameSystem = {
  fixedUpdate(w, dt) {
    for (const id of w.query(['hp'])) {
      const hp = w.getComponent<{ current: number; max: number }>(id, 'hp')!;
      hp.current = Math.min(hp.max, hp.current + 2 * dt);
    }
  },
};
world.addSystem(regenSystem);
// Call world.fixedUpdate(dt) in onFixedUpdate and world.renderUpdate(dt, alpha) in onRender
```

Use `SceneManager<Ctx>` to swap cleanly between Title, Match, Pause, or Arena layouts with automatic `onEnter` / `onExit` / `back()` history:

```ts
import { SceneManager } from 'fresnel-engine';

const scenes = new SceneManager({ scene, collision });
scenes.register({
  id: 'menu',
  onEnter(ctx) { /* build menu scene */ },
  onExit(ctx) { /* clean up */ },
  fixedUpdate(ctx, dt) {},
});
scenes.switchTo('menu');
```

### 2.3 `EventBus` & `SaveStore`

**Typed Pub/Sub (`EventBus`):**

```ts
import { EventBus } from 'fresnel-engine';

type GameEvents = {
  hit: { targetId: number; damage: number };
  checkpoint: { gate: number; time: number };
};
const bus = new EventBus<GameEvents>();
const unsub = bus.on('hit', ({ targetId, damage }) => console.log(targetId, damage));
bus.emit('hit', { targetId: 4, damage: 35 });
unsub();
```

**Versioned Persistence (`SaveStore`):** Automatically falls back to an in-memory map in private browsing or Node tests, and safely resets when `version` bumps.

```ts
import { SaveStore } from 'fresnel-engine';

const store = new SaveStore('my-game-save', 1, { bestLap: 999, packages: [] as number[] });
const data = store.load();
store.save({ bestLap: 42.3 });
```

### 2.4 `InputManager` & `TouchControls`

`InputManager` unifies **Keyboard (`WASD`/Arrows/Space/Shift/E/F/G/V)**, **Mouse drag + Pointer Lock + Wheel**, and the **Gamepad API**:

```ts
const input = new InputManager();
input.attach(pipeline.renderer.domElement);

// Inside fixedUpdate:
const snap = input.poll();
// snap.moveX (-1..1), snap.moveY (-1..1), snap.lookX, snap.lookY, snap.zoomDelta
// snap.jump, snap.boost, snap.handbrake, snap.ads, snap.cameraTogglePressed
// Also raw helpers: input.isDown('KeyQ'), input.consumeEdge('KeyR')
// Pointer Lock for FPS: input.requestPointerLock(), input.exitPointerLock()
```

Add **multi-touch virtual joystick + action buttons** for phones & tablets in 5 lines:

```ts
import { TouchControls } from 'fresnel-engine';

const touch = new TouchControls(
  [
    { id: 'fire', label: '🔥', hold: true, accent: true },
    { id: 'jump', label: '▲', hold: true },
    { id: 'cam', label: '👁', onPress: () => toggleCamera() },
  ],
  { autoShowOnTouch: true, bottomOffsetPx: 20 },
);
// Merge into movement:
const moveX = THREE.MathUtils.clamp(snap.moveX + touch.state.moveX, -1, 1);
const moveY = THREE.MathUtils.clamp(snap.moveY + touch.state.moveY, -1, 1);
const firing = !!touch.state.holds.fire;
```

### 2.5 `GameCameraRig` (First-Person, Third-Person, Chase & Orbit)

```ts
const rig = new GameCameraRig(camera, heightAt);
rig.mode = 'chase'; // 'chase' | 'thirdPerson' | 'firstPerson' | 'orbit'
rig.addShake(0.35); // trauma-squared camera shake on impacts

// Inside onRender:
rig.update(dt, targetState, snap.lookX, snap.lookY, snap.zoomDelta);
```

### 2.6 Quality Tiers & Mobile/iPad Safety

Fresnel Engine defines 5 profiles (`'phone' | 'low' | 'medium' | 'high' | 'ultra'`) via `QUALITY_PROFILES`, `detectDevice()`, `computeSafePixelRatio()`, and `bindViewportResize()`.

- `RenderPipeline` automatically picks a safe default tier (`phone` on phones, `medium` on iPads, `high` on desktops), caps iPhone 3× DPR at `1.85` and iPad at `1.5`, and listens to `visualViewport` + `orientationchange` so mobile URL bar collapse never leaves black bands.
- Switch tiers live at runtime: `pipeline.setQuality('ultra')`.

---

## 3. Rendering Pipeline & Shader Toolkits

### 3.1 `RenderPipeline` (HalfFloat HDR, GTAO, SSR, EnergyBloom, DoF, Motion Blur, FXAA & AgX)

`RenderPipeline` renders the scene **once** into a dedicated HalfFloat HDR `sceneTarget` with a hardware `DepthTexture` (zero depth feedback loops!) and executes:
1. **`GtaoPass`** — Half-res horizon-based Ground-Truth Ambient Occlusion + screen-space sun contact shadows + separable bilateral edge-preserving blur (`High` / `Ultra`).
2. **`SsrPass`** — Screen-space wet & glossy horizontal surface reflections (roads, plazas, puddles, water).
3. **`EnergyBloomPass`** — Call of Duty: Advanced Warfare 13-tap Karis-averaged downsample + 9-tap tent upsample.
4. **`CinematicGradePass`** — 8-tap Vogel Bokeh Depth of Field + radial speed Motion Blur + FXAA 3.11 edge AA + **AgX Filmic Tone Mapping** + Vignette.

```ts
const pipeline = new RenderPipeline(scene, camera, {
  tier: 'high',
  exposure: 1.06,
  bloomStrength: 0.36,
  bloomThreshold: 1.05,
  gtao: true,
  ssrStrength: 0.45,
});
pipeline.setGtao(true, 1.2, 0.6);
pipeline.setSsr(weather.wetness * 0.56, 32);
pipeline.setDof(0.55, /* focusM */ 16, /* rangeM */ 14);
pipeline.setMotionBlur(0.35);
pipeline.render(dt, sky.sunDir); // passes sunDir for contact shadows!
```

### 3.6 GLSL Helpers, WebGPU Adaptive Pipeline & `ComputeSwarmField`

- **Adaptive WebGPU / WebGL 2 Pipeline (`createAdaptivePipeline`):** Probes adapter limits via `probeWebGpuLimits()`, initializes `three/webgpu` `WebGPURenderer` when `preferWebGpu: true` and WebGPU is supported, and seamlessly falls back to full WebGL 2 `RenderPipeline`:

```ts
import { createAdaptivePipeline, ComputeSwarmField } from 'fresnel-engine';

const gfx = await createAdaptivePipeline(scene, camera, { preferWebGpu: true, tier: 'high' });
console.log('Active backend:', gfx.backend); // 'webgpu' | 'webgl2'

// 1-draw-call cohesive boids / fireflies / spore swarm:
const swarm = new ComputeSwarmField(scene, { count: 256, radius: 40, color: 0x7ef7e4 });
// Inside fixedUpdate: swarm.update(dt, 0, 1, 0);
```

- **GLSL Snippets (`src/render/webgl/surfaceGlsl.ts` & `agxGlsl.ts`):** `AGX_GLSL`, `HEX_TILING_GLSL`, `SPECULAR_AA_GLSL`, `METAMATERIAL_CAR_GLSL`, `RETROREFLECT_GLSL`, `WET_PUDDLE_GLSL`, `SILHOUETTE_RIM_GLSL`, `bakeProceduralSkyIbl`.
- **Full Render Lab Feature Parity (`v3.4–v3.7`):**
  - **Advanced Materials (`render/webgl/advancedMaterials.ts`):** `applyPomMaterial` (POM + self-shadowing), `applyInteriorMapping` (1-quad raycast 3D lit skyscraper rooms), `applyAdvancedBrdf` (Multi-Scatter GGX, Thin-Film Iridescence, Charlie Velvet Sheen, Burley Subsurface Scattering).
  - **World Scale & LOD (`world/impostor.ts`, `world/terrainLod.ts`):** `OctahedralImpostorAtlas` (`octahedralHemiEncode/Decode`), `QuadtreeTerrain`, `TerrainVirtualTexture` (LRU clipmap atlas).
  - **Lighting, Shadows & GI (`render/webgl/csm.ts`, `lightingAdvanced.ts`, `gi.ts`):** `CascadedShadowMaps` (texel-snapped PSSM + far-cascade staggering), `VsmPageTable`, `ClusteredLightGrid` (128-light DataTexture), `AreaLightSystem` (representative-point sphere area lights), `IrradianceProbeGrid` (SH L2 + `chebyshevVisibility` leak suppression), `SsgiPass`.
  - **Advanced Water & Physics Sims (`world/advancedWater.ts`, `physics/simulations.ts`):** `CrestWaveField` (4-cascade Gerstner waves + GPU mesh), `WakeRippleSim`, `StreamSurface` (seamless pond confluence fade), `UnderwaterPass` (Snell's Window + Beer-Lambert absorption + caustics), `FluidSmokeSim` (3D Stam Eulerian fluid), `ClothSimulation` (Verlet cloth), `DeformableMudField`.
  - **Volumetrics, Post, Path-Tracer & Benchmark (`render/webgl/froxelFog.ts`, `postAdvanced.ts`, `render/webgpu/bvhRaytracer.ts`, `ui/benchmark.ts`, `ui/debugDiagnostics.ts`):** `FroxelFogPass` (`cornetteShanksPhase`), `Fsr1Pass` (EASU+RCAS), `TaaPass` (`halton` jitter + 3×3 clamp), `CameraPostPass` (auto-exposure, local tonemapping, `kelvinToRgb`, Purkinje night vision), `HiZOcclusionCuller`, `SoftwareVrsMask`, `BvhPathTracer` (SAH BVH progressive reference), `BenchmarkRunner`, and `DebugDiagnostics`.
- **Volumetric Clouds & Cloud Shadows (`VolumetricCloudLayer`):** Automatically mounted by `SkyAtmosphere` (3D 8-step Beer-Lambert + Henyey-Greenstein silver-lining cumulus, cirrus wisps, sun god rays). Project matching drifting cloud shadows onto any ground material via `sky.clouds?.injectCloudShadows(terrainMaterial)`.
- **Instanced Decals (`DecalSystem`), 3D Rigid-Body Debris (`DebrisSystem`), Flow-Field Pathfinding (`FlowFieldGrid`), Skeletal FSM (`AnimationStateMachine`), & Universal `F3` Profiler (`EngineProfiler`):**

```ts
import { DecalSystem, DebrisSystem, FlowFieldGrid, AnimationStateMachine, EngineProfiler } from 'fresnel-engine';

const decals = new DecalSystem(scene, 320);
decals.spawn({ kind: 'scorch', x, y, z, width: 3.0, life: 24 });

const debris = new DebrisSystem(scene, { maxChunks: 256, heightAt });
debris.spawnExplosion({ x, y: y + 0.5, z, count: 16, color: 0x626c76 });

const flow = new FlowFieldGrid({ minX: -80, minZ: -80, maxX: 80, maxZ: 80, cellSize: 3 });
flow.bakeFromCollision(collision, 0.9);
flow.computeField(goalX, goalZ);
const dir = flow.sample(bot.x, bot.z);

const fsm = new AnimationStateMachine(characterRoot, gltf.animations);
fsm.addEvent('walk', 0.25, 'footstep', () => audio.playImpact(0.2));
fsm.fadeTo('walk', { loop: true, fadeSec: 0.12 });

// Drop-in F3 / ` Live Profiler, Shader Inspector & Photo Mode (1 line!):
const profiler = new EngineProfiler({ pipeline, sky });
// Inside onRender: profiler.recordFrame(emaMs);
```

### 3.2 `DynamicFlashLights` (Zero-Recompile Point Flashes)

Ported from **Sign Off** (`src/webgpu/stylized/flashLights.ts`). Adding/removing Three.js `PointLight` objects dynamically forces expensive shader recompilations and hitching. `DynamicFlashLights` adds a fixed 4-slot view-space point-light set (`uniforms.pos[4]`, `uniforms.col[4]`) to any lit material with **zero recompiles** and **zero per-frame allocations**. On TSL node materials (`MeshLambertNodeMaterial`, `MeshStandardNodeMaterial`, …) `injectMaterial` adds the `flash-lights` shaderfx feature (`emissive += diffuseColor × Σ flash`); classic `WebGLRenderer` materials still get the GLSL `onBeforeCompile` injection. `flashes.lightNode(normal, viewPos)` returns the TSL sum for custom shaders:

```ts
import { DynamicFlashLights } from 'fresnel-engine';

const flashes = new DynamicFlashLights();
flashes.gain = 3.2;

// Inject once when creating terrain/building/character materials:
flashes.injectMaterial(terrainMaterial);

// Trigger decaying explosions, muzzle flashes, or lightning anywhere:
flashes.flash(x, y, z, '#62f4ff', /* power */ 2.0, /* reach */ 10, /* sec */ 0.25, 'electric');

// Or push continuous single-frame glows (projectiles, torches):
flashes.addFrameLight(px, py, pz, '#ff8833', 1.4, 5.5, 'fire', seed);

// Call once per frame after moving camera:
flashes.update(camera, dt, simTime);
```

### 3.3 `PrintedConstruction` & `ShieldDomes` (Sci-Fi VFX Shaders)

Ported from **Exo Genesis** — WebGPU / TSL (`src/webgpu/stylized/printedConstruction.ts`, `src/vfx/shieldDome.ts`).
The printed solids are node-material copies of the model's materials (classic GLTF materials become their node twins
via `toNodeMaterial`; node materials keep their shaderfx features, e.g. flash lights) with a `print-cut` feature;
the wireframe twin is an additive `MeshBasicNodeMaterial` and the sparks a `PointSpriteCloud`. Domes are unlit
additive `MeshBasicNodeMaterial`s with the Fresnel lattice in `colorNode`. All animation is uniforms (no recompiles):

```ts
import { PrintedConstruction, ShieldDomes } from 'fresnel-engine';

// 1. 3D-Printed Building Shader (solid below cut line + glowing cyan rim & interior + scanline wireframe above + sparks)
//    `glow` scales the cut band / interior emissive (raise it under a bright physical sun, e.g. 3 with GameSky).
const printed = new PrintedConstruction(clonedModel, '#5ff4ff', { glow: 3 });
printed.root.position.set(x, y, z);
scene.add(printed.root);
// Each frame:
printed.setProgress(progress01, simTime);
// When complete: scene.remove(printed.root); printed.dispose();

// 2. Fresnel Energy-Lattice Protective Shield Domes (auto-flashes whenever `charge` drops!)
const shields = new ShieldDomes({ color: '#72f0ff', heightAt });
scene.add(shields.group);
// Each frame:
shields.sync([{ id: 'base-1', x: 0, z: 0, radius: 14, charge: 0.85, up: true }], simTime, dt);
```

### 3.4 Stylized Shaders (3-Band Cel, Outlines & Zero-RT Reflections)

Ported from **Sign Off** — WebGPU / TSL (`src/webgpu/stylized/stylizedShaders.ts`; fighter materials are `MeshLambertNodeMaterial`s). The banded lighting is a `PhongLightingModel` subclass and rim / wear / flashes the `banded-rim` shaderfx feature; outlines skin a welded-normal geometry view with three's TSL skinning; reflections mirror the skinned world position in `vertexNode`:

```ts
import {
  createStylizedRimController,
  applyBandedRimShader,
  setStylizedOutlineSize,
  addStylizedOutline,
  createReflectionPlane,
  addPlanarReflection,
} from 'fresnel-engine';

const rim = createStylizedRimController(0xbfd8ff, 0.58, /* band */ 0.72);
const wear = { value: 0.0 }; // 0 = pristine, 1 = heavy VHS static/bruise signal damage

// Patch a fighter MeshLambertNodeMaterial (supports DynamicFlashLights too!)
applyBandedRimShader(fighterMat, rim, { wear, flashes });

// Welded constant-pixel screen-space backface outline (supports SkinnedMesh!)
setStylizedOutlineSize(window.innerHeight);
addStylizedOutline(fighterModel, 0x07060c);

// Zero-render-target planar floor or mirror reflection (shares live Skeleton!)
const floorPlane = createReflectionPlane([0, 1, 0], /* y */ 0.0, /* fadeDist */ 1.8);
floorPlane.strength.value = 0.55;
addPlanarReflection(fighterModel, floorPlane);
```

### 3.5 `BroadcastPost` (VHS / CRT / Shockwave / Impact Frames)

Ported from **Sign Off** — WebGPU / TSL (`src/webgpu/stylized/broadcastPost.ts`). A 4-level Dual-Kawase HDR bloom + NTSC YIQ chroma smear + tracking tears + RGB gun split + radial hit shockwave + ender zoom blur + negative impact frame + optional CRT curvature/bezel, as one TSL node (`BroadcastNode`). Use it as a `GamePipeline` post effect **or render it into a `RenderTarget`** (e.g., to play a live match on a 3D CRT television inside a room!):

```ts
import { GamePipeline, BroadcastPost } from 'fresnel-engine/webgpu';

const pipeline = await GamePipeline.create(scene, camera, { settings: { toneMap: 'none', bloom: 'off', grade: 'off', lens: false } });
const post = new BroadcastPost();
pipeline.addPostEffect('broadcast', post.effect());
post.vhs = 0.85;

// Trigger heavy hit effects:
post.shockX = screenU; post.shockY = screenV; post.shockR = 0.02; post.shock = 0.7;
post.split = 0.6; post.tear = 0.5; post.impact = 0.8;

// Each frame: push the fields into the uniforms, then render.
post.update(performance.now());
pipeline.render(dt);

// Or into a 3D TV screen render target (its own scene pass + node):
post.renderToTarget(pipeline.renderer, fightScene, fightCam, tvTarget);
```

### 3.6 GLSL Helpers & WebGPU Utilities

- **GLSL Snippets (`src/render/webgl/surfaceGlsl.ts` & `agxGlsl.ts`):** `AGX_GLSL`, `HEX_TILING_GLSL` (`feSampleHex`), `SPECULAR_AA_GLSL` (`feSpecularAA`), `METAMATERIAL_CAR_GLSL` (`feMetamaterialCarCoat`), `RETROREFLECT_GLSL` (`feRetroreflect`), `WET_PUDDLE_GLSL` (`feRainRippleSlope`), `SILHOUETTE_RIM_GLSL` (`feSilhouetteRim`), and `bakeProceduralSkyIbl`.
- **WebGPU Helpers (`src/render/webgpu/bootstrap.ts`):** `probeWebGpuLimits`, `holdShadows`, `disposeGpuDeferred`, and `guardLensflareForRenderTarget` for safe WebGPU/TSL initialization across iOS/iPadOS/desktop adapters.

---

## 4. Worlds, Environments & Procedural Cities

### 4.1 `SkyAtmosphere`, `TerrainSystem`, `WaterSurface`, `WindField` & `FoliageSystem`

```ts
const wind = new WindField();
const sky = new SkyAtmosphere(scene, pipeline.renderer, { hour: 17.4, shadowMapSize: 2048 });
const terrain = new TerrainSystem(scene, { size: 400, segments: 192, waterLevel: 0, heightAt });
const water = new WaterSurface(scene, { size: 120, segments: 96, waterLevel: 0, center: [36, 28] });
const foliage = new FoliageSystem(scene, { heightAt, waterLevel: 0, treeCount: 380, grassCount: 4500 });

// Trigger expanding radial wind gust:
wind.triggerGust(playerX, playerZ, 28, 12);

// Per render frame:
sky.hour = currentHour;
sky.update(camera.position);
water.update(time, 1.0, sky.sunDir, sky.sunColor, sky.skyZenith, sky.skyHorizon, sky.fog);
foliage.update(time, wind);
```

- `WaterSurface.waveHeightAt(x, z, time)` computes the **exact CPU Gerstner height** matching the GPU vertex shader — used directly by `BoatActor` for 4-point buoyancy!

### 4.2 Procedural & Data-Driven Cities

- **Procedural Grid City (`CityBuilder`):** Generates a 5-district wet-asphalt city with buildings, crosswalks, neon trims, street lamps, synced traffic signals, and automatic `CollisionWorld` registration.
- **1:1 JSON City Map (`MapCityBuilder` + `AreaMap` + `PropInstancer`):** Loads arbitrary city JSON files (`nodes`, `roads`, `areas`, `surfaces`, `lots`, `props`) with procedural PBR textures (`createAsphaltPbrMaps`, `createSidewalkPbrMaps`, `createGrassPbrMaps`, `createFacadePbrMaps`, `createContactShadowTexture`, `createLightPoolTexture`) and GPU-instanced prop batching (~10 draw calls for 7,000+ props!).

---

## 5. Physics, Vehicles, Boats, Characters & Combat

### 5.1 `CollisionWorld`

Fast 2D spatial-hash collider store for wall-sliding movement and 2D line-of-sight / lidar raycasts:

```ts
import { CollisionWorld } from 'fresnel-engine';

const collision = new CollisionWorld(16);
collision.addBoxCenter('wall-1', 10, 0, 6, 2, 'wall', 4);
collision.addCircle('pillar-1', -8, 4, 1.2, 'pillar', 5);

// Wall-sliding circle resolution:
const res = collision.resolveCircle(player.x, player.z, 0.55);
player.x = res.x;
player.z = res.z;

// Lidar / LOS raycast:
const hit = collision.raycast(x, z, dirX, dirZ, 45);
if (hit) console.log(hit.distance, hit.nx, hit.nz, hit.collider.tag);
```

### 5.2 `VehicleActor`, `BoatActor` & `CharacterActor`

- **`VehicleActor`:** 4-wheel suspension, metamaterial/retroreflective body shader, airborne jump physics, nitro flames, and `CollisionWorld` wall-sliding.
- **`BoatActor`:** 4-point Gerstner wave buoyancy (`water.waveHeightAt`), rudder steering, throttle boost, and shore grounding guard.
- **`CharacterActor`:** 17-joint explorer in **4 draw calls** with analytic 2-bone leg IK and toggleable 17-particle Velocity-Verlet ragdoll (`character.toggleRagdoll()`).

### 5.3 Tactical Weapons & Ballistics

`src/combat/weapons.ts` exports the data shapes for a game's arsenal (`WeaponSpec`, `RoleSpec`), cover-aware `resolveHitscan`, and `stepProjectile` (with bounce & splash damage). The weapon/role tables themselves live with the game — e.g. Tethered's 8-weapon `ARSENAL` and 4 `ROLES` in [`examples/tether-arena/arsenal.ts`](../examples/tether-arena/arsenal.ts).

---

## 6. AI, Road Networks, Traffic & Autopilot

### 6.1 `RoadGraph` & A* GPS Routing

```ts
import { RoadGraph } from 'fresnel-engine';

// Either procedural grid OR arbitrary city network:
const graph = RoadGraph.createGrid({ cols: 6, rows: 6, spacing: 48 });
// const graph = RoadGraph.fromNetwork(cityJson.nodes, cityJson.roads);

const path = graph.findPath(startNodeId, goalNodeId); // A* shortest path!
```

### 6.2 `TrafficSystem` & `CrowdSystem`

- **`TrafficSystem`** drives AI traffic cars along `RoadGraph` lanes with **C¹ Quadratic Bezier intersection cornering**, automatic corner speed moderation, **Ackermann steering**, red-light compliance, and headway braking — zero jerky snapping!
- **`CrowdSystem`** drives sidewalk pedestrians with smooth corner steering and threat scatter.

### 6.3 `AutopilotDriver` & Steering Primitives

- **`AutopilotDriver`:** 11-ray context steering with commitment hysteresis + 3-point reverse-turn stuck recovery FSM. Feed it current pose, waypoint, and `collision` to get smooth `{ throttle, steer, handbrake, boost }` `VehicleInput` every tick!
- **Steering Primitives (`src/ai/steering.ts`):** `steerSeek`, `steerArrive`, `steerFlee`, `steerPursuit`, `steerSeparation`.

---

## 7. GLB Assets & First-Person Viewmodels

### 7.1 `AssetLibrary` & `VehicleGlbLibrary`

```ts
import { AssetLibrary } from 'fresnel-engine';

const assets = new AssetLibrary();
await assets.loadManifest('./assets/models/', ['hero', 'crate', 'turret']);

// Static mesh clone:
const turret = assets.clone('turret', { cloneMaterials: true, castShadow: true });

// Rigged/skinned clone (uses SkeletonUtils so each instance animates independently!):
const npc = assets.cloneSkinned('hero');
const clips = assets.getAnimations('hero');

// Optional Fresnel team silhouette rim:
AssetLibrary.applySilhouetteRim(mats, 0x62c8ff, 'team-blue', 0.45);
```

- **`VehicleGlbLibrary`** (`src/assets/vehicleGlb.ts`) slices multi-vehicle GLB atlases into reusable vehicle instances with per-car paint color, brake lights, headlights, and spinning wheel handles.

### 7.2 `FirstPersonViewModelRig`

Attaches weapon models directly to `camera` at `0.38×` world scale (preventing near-plane wall clipping) with smooth Hip ↔ ADS interpolation, walk bob, mouse sway, recoil kick, melee slash, and world-space muzzle queries (`getMuzzleWorldPos`):

```ts
import { FirstPersonViewModelRig } from 'fresnel-engine';

const vmRig = new FirstPersonViewModelRig(camera, 0.38);
vmRig.setSlots([{ group: rifleGroup, muzzle: muzzleNode, hipOffset: [0.22, -0.22, -0.45], adsOffset: [0, -0.16, -0.35] }]);
vmRig.setActiveSlot(0);
// On fire: vmRig.triggerRecoil(0.9, 0x66e8ff);
// Each frame: vmRig.update({ dt, moveSpeed, grounded, ads, lookX, lookY });
```

---

## 8. Procedural Audio, Adaptive Music & Formant Voice

### 8.1 `AudioBus` (Procedural SFX)

Zero-asset Web Audio engine hum, wind noise, impact thuds, and pentatonic pickup chimes (`audio.unlock()`, `audio.updateEngine(...)`, `audio.playImpact(...)`, `audio.playChime(...)`).

### 8.2 `ProceduralMusicEngine` & `MusicDirector`

Ported from **Exo Genesis** — generates full multi-layer ambient, synthwave, orchestral, or intense combat soundtracks in real time with **zero `.mp3`/`.wav` files**:

```ts
import { MusicDirector } from 'fresnel-engine';
// Moods are game data: e.g. examples/exogenesis/musicPresets.ts or examples/signoff/musicPresets.ts
import { EXO_MUSIC_PRESETS } from './musicPresets';

const music = new MusicDirector(EXO_MUSIC_PRESETS);

// Unlock inside any user click/tap gesture:
playBtn.addEventListener('click', () => music.enable());

// In your game loop — automatically crossfades Day <-> Night (with hysteresis) & Combat Tension!
music.updateAdaptive(simTime, daylight01, /* onTitle */ false);

// Report combat events (3+ events within 8 s escalate smoothly to 'tension' music for 20 s):
music.reportCombat(simTime);

// Live stem muting ('pad' | 'drums' | 'arp' | 'bells' | 'bass' | 'melody' | 'choir' ...):
music.toggleLayer('drums');

// Smooth 1.7 kHz "TV across the room" low-pass muffle filter:
music.setMuffled(watchingOnTv);
```

### 8.3 Writing Custom Procedural Tracks (`MusicDef`)

Every track is plain JSON/TypeScript data (`MusicDef`):

```ts
import type { MusicDef } from 'fresnel-engine';

const myBossTheme: MusicDef = {
  id: 'boss-reactor',
  name: 'Reactor Core',
  use: 'tension',
  bpm: 124,
  scale: 'D2 F2 G2 A2 Bb2 C3 D3',
  pad: 0.35,
  padTone: 'brass',
  bass: 0.6,
  bassline: 'D2 - . D2 F2 . G2 A2',
  bassTone: 'saw',
  arp: 0.4,
  arpMode: 'updown',
  arpRate: '16ths',
  arpTone: 'pluck',
  drums: 0.78,
  drum: [
    { kind: 'kick', steps: 'x... x... x.x. ....' },
    { kind: 'snare', steps: '.... x... .... x..o' },
    { kind: 'hat', steps: 'x.o. x.o. x.o. x.xx' },
  ],
  reverb: 0.32,
  echo: 0.28,
  grit: 0.15,
};
music.register('boss-reactor', myBossTheme);
```

- **Pitch notation (`parseNotes` / `noteMidi`):** Scientific pitch (`C4`, `F#3`, `Bb2`).
- **Drum step grids (`parseSteps`):** `x` = full hit (`1.0`), `o` = ghost hit (`0.45`), `.`/`-` = rest, spaces & `|` ignored. 15 built-in drum synths: `kick`, `thud`, `tom`, `snare`, `rim`, `hat`, `shaker`, `clank`, `taiko`, `hand`, `clap`, `block`, `zap`, `crash`, `swell`.
- **Melody phrases (`parsePhrase`):** Space-separated tokens — note name starts a note, `-` extends/holds it, `.` rests (e.g. `'D5 - F#5 . A5 - - .'`).

### 8.4 `FormantVoice` (Zero-Asset Character Vocals)

Ported from **Sign Off** — shapes a sawtooth glottal buzz + onset breath noise through 3 gliding bandpass formant filters:

```ts
import { FormantVoice } from 'fresnel-engine';
import { VOICE_PROFILES } from './voices'; // game data, e.g. examples/signoff/voices.ts

// Optional 4th argument registers named voices so `say()` also accepts their ids.
const voice = new FormantVoice(music.audioContext!, music.outputNode!, Math.random, VOICE_PROFILES);

// Slot 0 = P1 (interrupts only P1's previous vocal), Slot 1 = P2:
voice.say(0, VOICE_PROFILES.dale, 'shout', 0.85);
voice.say(1, VOICE_PROFILES.rox, 'pain', 0.7);

// Or define your own custom character voice profile:
voice.say(2, { pitch: 145, tract: 1.05, breath: 0.3, grit: 0.2 }, 'effort', 0.6);
```

---

## 9. HUD, Minimap Radar & Interactive World Map

- **`MinimapRadar`** (`src/ui/radar.ts`): 2D Canvas heading-up (or north-up) GPS radar displaying `RoadGraph` streets, A* route polyline, color-coded blips, wanted search circles, and player chevron.
- **`WorldMapOverlay`** (`src/ui/worldMap.ts`): Full-screen interactive map overlay (`M` key) with district polygons, road networks, icons, click-to-Fast-Travel, and click-to-Set-Waypoint.
- **`DebugDiagnostics` & `BenchmarkRunner`** (`src/ui/debugDiagnostics.ts`, `src/ui/benchmark.ts`): One-click clipboard diagnostic report (GPU adapter, frame p50/p95/max, draw/triangle counts, console error capture, custom game state) and automated multi-tier frame-time benchmark runner.

---

## 10. End-to-End Game Recipes & Reference Demos

Every system above is exercised in a complete, self-contained demo inside `examples/`:

| Genre / Recipe | Demo Source | Featured Systems |
| --- | --- | --- |
| **Render Lab Showcase** | [`examples/render-showcase/main.ts`](../examples/render-showcase/main.ts) | POM, Interior Mapping, Thin-Film/Charlie/Burley BRDFs, Quadtree Terrain LOD + VT, 4-Cascade Crest Water + Wake + Underwater Snell's Window, Cloth, Clustered/Area Lights, SH L2 + SSGI, SAH BVH Path Tracer, `BenchmarkRunner` |
| **2.5D Broadcast Fighter** | [`examples/signoff/main.ts`](../examples/signoff/main.ts) | `applyBandedRimShader`, `addStylizedOutline`, `addPlanarReflection`, `BroadcastPost`, `DynamicFlashLights`, `FormantVoice`, `MusicDirector` (TV muffle), `room.glb` live CRT render-to-texture |
| **Colony Defense RTS** | [`examples/exogenesis/main.ts`](../examples/exogenesis/main.ts) | `ProceduralMusicEngine`, `MusicDirector` (6 moods + stem studio), `PrintedConstruction`, `ShieldDomes`, `DynamicFlashLights`, `AssetLibrary`, Sol day/night bioluminescence |
| **5v5 Arena FPS** | [`examples/tether-arena/main.ts`](../examples/tether-arena/main.ts) | `AssetLibrary`, `FirstPersonViewModelRig` (8 weapons + ADS), `combat/weapons`, articulated GLB gait animation, `CollisionWorld`, `ParticleSystem` |
| **Open-World 1:1 City** | [`examples/curbside-city/main.ts`](../examples/curbside-city/main.ts) | `MapCityBuilder`, `AreaMap`, `PropInstancer`, `CharacterBodies` (GPU-skinned GLBs + `HeldWeapons`), `SidewalkNetwork` & `SidewalkCrowdSim`, `TrafficSystem` (15/18 archetypes, parked cars, 5 `DriverTrait`s), `DogPackSystem`, `OffshorePredatorSystem`, `WildlifeHerdSystem`, `MinimapRadar`, `WorldMapOverlay`, `DebugDiagnostics` |
| **Open-World Sandbox** | [`examples/alpine-sandbox/main.ts`](../examples/alpine-sandbox/main.ts) | `TerrainSystem`, `WaterSurface`, `BoatActor`, `VehicleActor`, `CharacterActor` (IK + Ragdoll), `FoliageSystem`, `WindField`, `WeatherSystem` |
| **Physics & Lidar Lab** | [`examples/collision-arena/main.ts`](../examples/collision-arena/main.ts) | `CollisionWorld` raycasts, `AutopilotDriver`, `EventBus`, `SceneManager` |

---

## 11. Performance Budgets, Testing & Best Practices

1. **Keep Draw Calls Low via Instancing & Merging:** Batch static props with `PropInstancer`, terrain/foliage with `FoliageSystem`, VFX with `ParticleSystem` (2 draws max), and dynamic lights with `DynamicFlashLights` (0 recompiles).
2. **Respect GLB Local Forward Axes:**
   - Standard glTF characters/vehicles may face `+Z` or `-Z`. Verify with node coordinates before animating limb pitches (`+X` vs `-X` around local joints).
   - Always use `AssetLibrary.cloneSkinned()` for `SkinnedMesh` rigs so independent skeletons never overwrite each other.
3. **Zero Per-Frame Allocations in `onFixedUpdate` / `onRender`:** Reuse scratch `THREE.Vector3` / `Matrix4` / `Quaternion` objects outside loops.
4. **Always Unlock Audio Inside a User Gesture:** Browsers block Web Audio until a `click`, `pointerdown`, or `keydown` event; call `music.enable()` or `audio.unlock()` directly inside that handler.
5. **Lockfile, Automated Tests & GPU Verification:**
   - Run `npm run typecheck && npm run build && npm run build:demo && npm test` (currently **84 tests across 20 Vitest suites**).
   - Keep `package-lock.json` synced (`npm install --package-lock-only`) whenever `package.json` changes so CI (`npm ci`) stays green.
   - For 1:1 game ports, follow **[docs/PORTING_1TO1_GUIDELINES.md](./PORTING_1TO1_GUIDELINES.md)** (audit & discuss first, real GPU verification on `?tier=phone` `< 165 draws` / `< 310k tris` / `0` errors, visual screenshot review).

---

## 12. Advanced Engine Systems Added in `v3.1–v4.9`

### 12.1 `CharacterBatch` GPU-Skinned GLBs, `ClipBank` & `HeldWeapons` (`src/assets/characterBatch.ts`)
Renders hundreds of animated Blender GLB characters in **1 draw call per body kind** by packing bone matrices, outfits, variant masks (6 hairstyles, 7 hats, 4 bags, sunglasses), and 6 procedural GLSL shirt patterns into a `FloatType` `DataTexture` (`uCrowdTex`), paired with 1-draw `HeldWeapons` and 1-draw SDF `ContactShadows`. Body ids, lazy bodies and held weapons (`HeldWeaponDef[]`) are game data passed in `CharacterBodiesOptions`:

```ts
import { CharacterBodies } from 'fresnel-engine';
// Curbside's bodies, held weapons & crowd-look roller (examples/curbside-city/characterProfile.ts):
import { CURBSIDE_CHARACTER_BODIES, pickCrowdBody, randomCrowdOutfit } from './characterProfile';

const bodies = new CharacterBodies(scene, '/assets/curbside/', { ...CURBSIDE_CHARACTER_BODIES, castShadows: true });
const npc = bodies.create(pickCrowdBody(Math.random), randomCrowdOutfit('ped_slim', Math.random));
scene.add(npc.root);

// Each frame:
npc.update(dt, speed, isDown, downTimer, inView);
bodies.setLighting(sky.night);
bodies.flushAll({ minX: px - 40, maxX: px + 40, minZ: pz - 40, maxZ: pz + 40 });
```

### 12.2 `SidewalkNetwork`, `SidewalkCrowdSim` & Upgraded `TrafficSystem` (`src/ai/sidewalks.ts`, `src/ai/traffic.ts`)
- **`buildSidewalkNetwork` & `SidewalkCrowdSim`**: Builds `1.5 m`-inset pavement polylines and signalized/median zebra crosswalks directly from `RoadGraph`, driving `CityMood` (day/night/nightlife/rain density), clustered off-screen spawns, speeding-car dodge leaps, `100 HP` stagger/knockdown/KO/fire/smoke-cough states, and `calm / fighter / armed` retaliation. District kinds, densities, temper odds and loot come from a `CrowdProfile` (`opts.profile`; neutral `DEFAULT_CROWD_PROFILE`, Curbside's in `examples/curbside-city/crowdProfile.ts`). Connect `traffic.crossingBusyPredicate = (edgeId) => crowd.isEdgeCrossingBusy(edgeId)` so cars yield to crossing pedestrians.
- **`TrafficSystem` (data-driven archetypes + Parked Cars + `DriverTrait`s)**: Pass `{ profile, parkedCount, parkingSpots, seed }`; the `TrafficProfile` supplies archetypes (liveries, police, emergency shares, two-wheelers), the spawn mix, parkable set and driver-trait tunings (neutral `DEFAULT_TRAFFIC_PROFILE`; Curbside's 15 City / 18 Country mixes and 5 traits live in `examples/curbside-city/trafficProfile.ts`). Streams GLB archetypes plus live stealable/alarm-equipped parked cars, emergency responders with sirens, `speeder` overtaking, `40 m` siren pull-over yielding (`traffic.sirenSources`), and crash Panic / Road Rage / Bail-Out via `traffic.damageAgent()` & `traffic.consumeEvents()`.

### 12.3 Fauna & Wildlife (`src/ai/wildlifeAndDogs.ts`)
- **`DogPackSystem`**: 1-draw instanced stray & leashed dogs (`trot, sniff, chase, flee, down, led`) that trot sidewalks, chase sprinting runners (`3.5 s`), and bolt from gunfire (`32 m`).
- **`SeagullFlockSystem` & `OffshorePredatorSystem`**: Coastal wheeling gulls and an offshore circling/charging predator (`safeDistance`, default `45 m`; `upgradeFromGlb(url, nodeName)`).
- **`WildlifeHerdSystem`**: Instanced herds of game-defined species (`WildlifeSpeciesDef[]`: herd size, coat, scale, eyes, flee speed, flier / rearing / freeze flags, GLB pose node names) upgraded via `upgradeFromGlb(url)`, with dawn/dusk road crossings, rearing, nighttime retro-reflective headlight eye-shine, and freeze-in-headlights. Curbside's 8 Northridge species live in `examples/curbside-city/wildlifeProfile.ts`.

### 12.4 Render Lab Parity Modules (`src/render/webgl/`, `src/world/`, `src/physics/simulations.ts`)
- **Materials & Lighting**: `advancedMaterials.ts` (POM + self-shadowing, Interior Mapping, Thin-Film, Charlie Velvet, Burley SSS, Multi-Scatter Gold), `csm.ts` (Cascaded/VSM Shadows), `lightingAdvanced.ts` (Clustered & Analytic Area Lights), `gi.ts` (SH L2 Irradiance Probes + SSGI), `froxelFog.ts`, `postAdvanced.ts` (FSR 1 EASU+RCAS, TAA, Hi-Z, VRS), and `bvhRaytracer.ts` (SAH BVH progressive path-tracer reference).
- **World & Physics**: `terrainLod.ts` (Quadtree Terrain LOD + Virtual Texture), `impostor.ts` (Octahedral Impostors), `advancedWater.ts` (4-cascade Crest Waves, Wake Ripple Sim, Flowing Stream & Underwater Snell's Window), and `simulations.ts` (Verlet Cloth, Fluid Smoke & Deformable Mud).
