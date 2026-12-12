# Fresnel Engine `v1.0.0` Architecture & Quick-Start Guide

## System Overview

```mermaid
flowchart LR
  Loop["EngineLoop (60 Hz fixed)"] --> World["GameWorld ECS / SceneManager"]
  Input["InputManager (KB/Mouse/Gamepad)"] --> World
  World --> Physics["CollisionWorld · Vehicle · Boat · Character IK"]
  World --> AI["RoadGraph · Steering · Traffic · Crowd"]
  World --> Nature["Sky · Terrain · Water · Wind · Foliage · CityBuilder"]
  World --> VFX["ParticleSystem · WeatherSystem"]
  World <--> Bus["EventBus + SaveStore + AudioBus"]
  Physics & AI & Nature & VFX --> Pipe["RenderPipeline (HDR · EnergyBloom · AgX)"]
  AI --> Radar["MinimapRadar (Canvas GPS)"]
```

## Minimal Bootstrap (~25 lines)

```ts
import * as THREE from 'three';
import {
  EngineLoop, InputManager, RenderPipeline, SkyAtmosphere,
  RoadGraph, CityBuilder, CollisionWorld, TrafficSystem,
  VehicleActor, GameCameraRig, MinimapRadar,
} from 'fresnel-engine';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.15, 700);
const pipeline = new RenderPipeline(scene, camera, { tier: 'high' });
const input = new InputManager().attach(pipeline.renderer.domElement);
const sky = new SkyAtmosphere(scene, pipeline.renderer, { hour: 21.8 });
const collision = new CollisionWorld(16);
const graph = RoadGraph.createGrid({ cols: 5, rows: 5, spacing: 46 });
const city = new CityBuilder(scene, graph, { cols: 5, rows: 5, spacing: 46, collisionWorld: collision });
const traffic = new TrafficSystem(scene, graph, 24);
const car = new VehicleActor(scene, () => 0, new THREE.Vector3(0, 0, 0), -5);
const rig = new GameCameraRig(camera, () => 0);

let t = 0;
new EngineLoop({
  onFixedUpdate(dt) {
    t += dt;
    const s = input.poll();
    car.update(dt, { throttle: s.moveY, steer: s.moveX, handbrake: s.handbrake, boost: s.boost }, sky.sunDir, sky.sunColor, sky.night, [], collision);
    traffic.update(dt, t, car.position, sky.night);
  },
  onRender(dt) {
    rig.update(dt, car, 0, 0, 0);
    sky.update(camera.position);
    city.update(t, 0.4, sky.night);
    pipeline.render(dt);
  },
}).start();
```

## Performance Rules Built Into Fresnel Engine
- **Batched Instancing Everywhere:** Foliage (3 draws), Traffic (3 draws), Crowd (2 draws), City Skyline + Neon + Lamps + Signals (~9 draws), Particles (2 draws), Weather (1 draw).
- **Accurate Full-Frame Telemetry:** `RenderPipeline` sets `renderer.info.autoReset = false` and calls `renderer.info.reset()` at the start of each frame so multi-pass `EffectComposer` reports true scene draw & triangle counts.
- **Zero Far-Plane Sky Clipping:** `SkyAtmosphere` clamps the sky dome to NDC depth `clipPos.w * 0.99999` with `THREE.LessEqualDepth`, working identically at any `camera.far`.
- **Safe Mobile/iPad Scaling:** `computeSafePixelRatio` caps iPhone 3× displays at `1.85` and iPad at `1.5`, and `bindViewportResize` listens to `visualViewport` & `orientationchange`.
