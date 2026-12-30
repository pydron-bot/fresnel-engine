# Fresnel Engine Developer Guide

[Read the guides and run the examples](https://deeek.org/fresnel-engine/docs/index.html) or start with [Night Round](start/first-game/1-ground.md). The familiar headings below keep existing bookmarks working. Each links to the current guide. Longer code and integration notes stay beside it.

[Help](start/help.md) · [Troubleshooting](start/when-something-is-wrong.md) · [Moving between candidates](reference/release-candidates.md) · [Compiled examples](../tests/docs/)

## Contents

1. [Setup](#1-setup)
2. [Rendering (WebGPU-first)](#2-rendering-webgpu-first)
   1. [Backends and fallback](#21-backends-and-fallback) · 2. [`GamePipeline`](#22-gamepipeline) ·
   3. [Quality tiers](#23-quality-tiers) · 4. [`GameSky`](#24-gamesky) ·
   5. [Node materials vs classic materials](#25-node-materials-vs-classic-materials) ·
   6. [Shader features (`shaderfx`)](#26-shader-features-shaderfx) · 7. [Custom post effects](#27-custom-post-effects) ·
   8. [GPU limits: 16 samplers, 8 vertex buffers](#28-gpu-limits-16-samplers-8-vertex-buffers) ·
   9. [The TSL library](#29-the-tsl-library-fresnel-enginewebgpu)
3. [Core runtime](#3-core-runtime) (input: [§3.5](#35-input-actioninput-virtualcontroller-inputmanager-touchcontrols))
4. [World and environment](#4-world-and-environment)
5. [Physics, actors and combat](#5-physics-actors-and-combat)
6. [AI](#6-ai)
7. [Assets and animation](#7-assets-and-animation)
8. [Audio](#8-audio)
9. [UI and tools](#9-ui-and-tools)
10. [Reference games (recipes)](#10-reference-games-recipes)
11. [Performance and verification](#11-performance-and-verification)
12. [Migrating from 4.x / 5.0](#12-migrating-from-4x--50)
13. [6.1–6.10 Systems Reference (Core vs. Kits)](#13-61610-systems-reference-core-vs-kits)

---

## 1. Setup

[Get the engine](start/get-the-engine.md)

### 1.1 Install

[Get the engine](start/get-the-engine.md) · [Detailed notes](details/get-the-engine.md)

### 1.2 Working in this repository

[Get the engine](start/get-the-engine.md) · [Detailed notes](details/get-the-engine.md)

### 1.3 A minimal game

[Night Round 1: sky and ground](start/first-game/1-ground.md) · [Detailed notes](details/night-round-1.md)

### 1.4 Publish a game that plays offline

[Install and play offline](guides/offline.md) · [Detailed notes](details/offline.md)

## 2. Rendering (WebGPU-first)

[The renderer](guides/renderer.md)

### 2.1 Backends and fallback

[The renderer](guides/renderer.md) · [Detailed notes](details/renderer.md)

### 2.2 `GamePipeline`

[The renderer](guides/renderer.md) · [Detailed notes](details/renderer.md)

### 2.3 Quality tiers

[Quality settings](reference/quality.md) · [Detailed notes](details/quality.md)

### 2.4 `GameSky`

[Sky and clouds](guides/sky.md) · [Detailed notes](details/sky.md)

#### Night sky objects, eclipses and contrails (6.19)

[Sky and clouds](guides/sky.md) · [Detailed notes](details/sky.md)

### 2.5 Node materials vs classic materials

[The renderer](guides/renderer.md) · [Detailed notes](details/renderer.md)

### 2.6 Shader features (`shaderfx`)

[The renderer](guides/renderer.md) · [Detailed notes](details/renderer.md)

### 2.7 Custom post effects

[Write a screen effect](guides/post-effects.md) · [Detailed notes](details/post-effects.md)

### 2.8 GPU limits: 16 samplers, 8 vertex buffers

[The renderer](guides/renderer.md) · [Detailed notes](details/renderer.md)

### 2.9 The TSL library (`fresnel-engine/webgpu`)

[Rendering modules](WEBGPU_MODULES.md) · [Detailed notes](details/rendering-modules.md)

## 3. Core runtime

[How a frame is made](guides/frame.md)

### 3.1 `EngineLoop` and render interpolation

[How a frame is made](guides/frame.md) · [Detailed notes](details/frame.md)

### 3.2 `GameWorld` (ECS)

[Components in code](guides/components-code.md) · [Detailed notes](details/components-code.md)

### 3.3 `SceneManager`

[How a frame is made](guides/frame.md) · [Detailed notes](details/frame.md)

### 3.4 `EventBus`, `SaveStore`, `SeededRandom`

[Save and reopen progress](guides/save.md) · [Detailed notes](details/save.md)

### 3.5 Input: `ActionInput`, `VirtualController`, `InputManager`, `TouchControls`

[Input and touch](guides/input.md) · [Detailed notes](details/input.md)

#### The virtual-controller system (`src/input`)

[Input and touch](guides/input.md) · [Detailed notes](details/input.md)

### 3.6 `GameCameraRig`

[Follow a character with a camera](guides/cameras.md) · [Detailed notes](details/cameras.md)

## 4. World and environment

[Ground and plants](guides/ground.md)

### 4.1 Terrain, water, wind, foliage, weather

[Ground and plants](guides/ground.md) · [Detailed notes](details/ground.md)

#### An open sea and a boat

[Open water](roadmap/open-water.md) · [Detailed notes](details/open-water.md)

### 4.2 Cities

[Buildings from rules](roadmap/buildings.md) · [Detailed notes](details/buildings.md)

#### Hills under a flat game

[Ground and plants](guides/ground.md) · [Detailed notes](details/ground.md)

### 4.3 Wildlife

[Flocks](roadmap/flocks.md) · [Detailed notes](details/flocks.md)

### 4.4 Particles, decals, sprites

[Explosions, fire and particles](guides/particles.md) · [Detailed notes](details/particles.md)

## 5. Physics, actors and combat

[Walls, rays and triggers](guides/walls-rays-triggers.md)

### 5.1 `CollisionWorld`

[Walls, rays and triggers](guides/walls-rays-triggers.md) · [Detailed notes](details/walls-rays-triggers.md)

### 5.2 Actors

[Bring in your character](guides/character.md) · [Detailed notes](details/character.md)

### 5.3 Arcade vehicle physics and hybrid traffic

[Which vehicle to use](guides/vehicles.md) · [Detailed notes](details/vehicles.md)

### 5.4 Combat

[Weapons and health](guides/combat.md) · [Detailed notes](details/combat.md)

### 5.5 `PhysicsWorld`: rigid bodies in 3D

[Rigid bodies and joints](roadmap/physics-world.md) · [Detailed notes](details/rigid-bodies.md)

## 6. AI

[Traffic and crowds](guides/traffic.md)

### 6.1 Roads, traffic and crowds

[Traffic and crowds](guides/traffic.md) · [Detailed notes](details/traffic.md)

### 6.2 Autopilot, flow fields, steering

[Traffic and crowds](guides/traffic.md) · [Detailed notes](details/traffic.md)

### 6.3 Unexpected events: `EventDirector`

[Traffic and crowds](guides/traffic.md) · [Detailed notes](details/traffic.md)

#### Cars' headlights

[Which vehicle to use](guides/vehicles.md) · [Detailed notes](details/vehicles.md)

### 6.3 Navigation mesh, senses and behaviour trees

[Finding the way, and senses](roadmap/navigation.md)

### 6.4 Animated people

[Animation](roadmap/animation.md) · [Detailed notes](details/animation.md)

### 6.5 Several players

[Several players: the parts](roadmap/replication.md)

### 6.6 Flocks of birds and shoals of fish

[Flocks](roadmap/flocks.md)

### 6.7 Faces that move

[Lively faces](roadmap/faces.md)

### 6.8 Ropes and cables

[Ropes and cables](roadmap/ropes.md)

### 6.9 Cloth

[Cloth](roadmap/cloth.md)

### 6.9 A road between two places

`RoadPlaces`, `RoadLine` and `RibbonView` (`fresnel-engine/experimental`) let one drive from one town to the next in one scene, without a
loading screen. The next town is built beside the game while one drives to it.

```ts
import { RibbonView, RoadLine, RoadPlaces, roadSpot } from 'fresnel-engine/experimental';

const line = new RoadLine([{ x: 500, z: 0 }, { x: 2000, z: 400, y: 20 }, { x: 4000, z: 0 }], { before: 300, after: 300 });
const spot = line.at(1200, 3.5, roadSpot()); // 1200 m along, 3.5 m to the right: where, which way, how steep

const places = new RoadPlaces([
  { id: 'harbor', x: 0, y: 0, z: 0, reach: 480 }, // its own zero, and how far it goes from there
  { id: 'lake', x: 4500, y: 0, z: 0, reach: 330 },
], { sight: 650 }, (place) => void buildTown(place.id).then((seconds) => places.done(place.id, seconds)), (place) => dropTown(place.id));

if (places.update(spot.x, spot.y, spot.z, speed)) {
  // The scene counts from another place now. Move what stays in it, and tell the road.
  camera.position.add(places.shift as THREE.Vector3);
  ribbon.count(places.zero);
}
if (places.late) brake(); // it ought to be seen, and isn't there yet
```

A town begins to be built `sight + speed × seconds to build × 1.6` before it is reached. Two places must be at least twice the sight
apart, or both could be seen at once: `RoadPlaces` says so when it is made.

`RibbonView` draws the road in pieces, finer close by. You write each piece into buffers that are made once; nothing is allocated on the
way. For the cars, `HighwayTraffic` has roads with `open: true`, where people come in at the start, and `onEnd` for whoever leaves.

Page: `examples/features/world-roads/`. What it takes to do this in a whole game: [A real road between places](roadmap/world-roads.md).

## 7. Assets and animation

[Load your own model](guides/models.md)

### 7.1 `AssetLibrary`, animation, viewmodels

[Load your own model](guides/models.md) · [Detailed notes](details/models.md)

### 7.2 Vehicle GLBs and character batches

[Which vehicle to use](guides/vehicles.md) · [Detailed notes](details/vehicles.md)

## 8. Audio

[Effects and 3D sound](guides/sound.md) · [Adaptive music](guides/adaptive-music.md) · [Detailed notes](details/sound.md)

### A desk for sound

[Effects and 3D sound](guides/sound.md) · [Detailed notes](details/sound.md)

### 3D sound

[Effects and 3D sound](guides/sound.md) · [Detailed notes](details/sound.md)

### Voices and noise

[Effects and 3D sound](guides/sound.md) · [Detailed notes](details/sound.md)

## 9. UI and tools

[Debug and measure](guides/measure.md) · [Menus](guides/menus.md) · [Detailed notes](details/measure.md)

## 10. Reference games (recipes)

[Which editor changes what](studio/which-editor.md) · [Detailed notes](details/which-editor.md)

## 11. Performance and verification

[Test your game](guides/test-game.md)

### 11.1 Verifying a game

[Test your game](guides/test-game.md) · [Detailed notes](details/test-game.md)

### 11.2 Where the frame time goes

[Phones, speed and hitches](guides/phones.md) · [Detailed notes](details/phones.md)

### 11.3 Hitches: frame probe, prewarm and benchmark mode

[Phones, speed and hitches](guides/phones.md) · [Detailed notes](details/phones.md)

### 11.4 Occlusion culling (WebGPU, 6.16; pooled, terrain and grass in 7.2)

[Phones, speed and hitches](guides/phones.md) · [Detailed notes](details/phones.md)

### 11.5 View culling of instanced batches (6.17)

[Phones, speed and hitches](guides/phones.md) · [Detailed notes](details/phones.md)

### 11.6 Uniform uploads (6.17.1)

[Phones, speed and hitches](guides/phones.md) · [Detailed notes](details/phones.md)

### 11.7 Textures the lighting depends on

[Phones, speed and hitches](guides/phones.md) · [Detailed notes](details/phones.md)

## 12. Migrating from 4.x / 5.0

[Moving from 6.x](MIGRATION_7_0.md) · [Detailed notes](details/moving-from-6.md)

## 13. 6.1–6.10 Systems Reference (Core vs. Kits)

[Import paths and what is promised](reference/import-paths.md)

### 13.1 AgX Colour Grade, `toneMapNode` and Threshold Bloom (`core`)

[The renderer](guides/renderer.md) · [Detailed notes](details/renderer.md)

### 13.2 Background Settings Apply (`core`)

[Quality settings](reference/quality.md) · [Detailed notes](details/quality.md)

### 13.3 Neon Reflections on Wet Roads (`fresnel-engine/urban`)

[Buildings from rules](roadmap/buildings.md) · [Detailed notes](details/buildings.md)

### 13.4 Water Systems and Map Water (`core`)

[Open water](roadmap/open-water.md) · [Detailed notes](details/open-water.md)

### 13.5 Humanoid Rig and People LODs (`kit:characters`)

[Bring in your character](guides/character.md) · [Detailed notes](details/character.md)

#### Hands and feet on things that move

[Bring in your character](guides/character.md) · [Detailed notes](details/character.md)

### 13.6 Active Ragdolls and `RagdollBudgetPool` (`kit:characters`)

[Bring in your character](guides/character.md) · [Detailed notes](details/character.md)

### 13.7 Input Layer: Steer Shaping, Handling Tuning, 1P and Chase Look (`core` + `kit:vehicles`)

[Input and touch](guides/input.md) · [Detailed notes](details/input.md)

### 13.8 UI Kit and HUD Screens (`core` + `kit:urban`)

[Put a score on the screen](guides/hud.md) · [Detailed notes](details/hud.md)

### 13.9 Story State Machines (`core`)

[Components in code](guides/components-code.md) · [Detailed notes](details/components-code.md)

### 13.10 Tier-Sized Pools (`core` + `kit:urban`)

[Phones, speed and hitches](guides/phones.md) · [Detailed notes](details/phones.md)

### 13.11 `EffectsSystem`, Late Layer and `CurbsideFx` (`core` + game VFX)

[Explosions, fire and particles](guides/particles.md) · [Detailed notes](details/particles.md)

### 13.12 Asset-Credits Rules and `bench:ci` Budgets (`core`)

[Test your game](guides/test-game.md) · [Detailed notes](details/test-game.md)

### 13.13 Island Builders (`examples/curbside-city/island/`)

[Add a place](curbside-places.md) · [Detailed notes](details/curbside-places.md)

### 13.14 `MapCityBuilder` Skip Options and `PropInstancer` `modelPaints` (`kit:urban`)

[Buildings from rules](roadmap/buildings.md) · [Detailed notes](details/buildings.md)
