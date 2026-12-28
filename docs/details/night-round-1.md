# Night Round 1: sky and ground · integration notes

[Current guide](../start/first-game/1-ground.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

### 1.3 A minimal game

The smallest complete setup is [`examples/gpu-starter/main.ts`](../../examples/gpu-starter/main.ts). The
version below adds a terrain, a drivable car and a chase camera. It uses `await` outside a function, which Vite's
default build target refuses, so set `build: { target: 'es2022' }` in `vite.config.ts` (§1.4).

```ts
import * as THREE from 'three/webgpu';
import { EngineLoop, GameCameraRig, GamePipeline, GameSky, InputManager, TerrainSystem } from 'fresnel-engine';
import { VehicleActor } from 'fresnel-engine/vehicles';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.15, 900);

// WebGPU where available, WebGL 2 backend otherwise (or with ?backend=webgl). Appends the canvas to <body>.
const pipeline = await GamePipeline.create(scene, camera, {
  exposure: 1.0,
  onFatal: (msg) => console.error(msg), // device lost, context lost, frame errors
});
const sky = new GameSky(scene, pipeline, { hour: 16.5 });

const heightAt = (x: number, z: number) => Math.sin(x * 0.04) * Math.cos(z * 0.04) * 2.2;
const terrain = new TerrainSystem(scene, { size: 320, segments: 128, waterLevel: -4, heightAt });
sky.clouds?.injectCloudShadows(terrain.material);

const input = new InputManager();
input.attach(pipeline.renderer.domElement);
const car = new VehicleActor(scene, heightAt, new THREE.Vector3(0, 0, 0));
const rig = new GameCameraRig(camera, heightAt);
let snap = input.poll();

const loop = new EngineLoop({
  onFixedUpdate(dt) {
    car.update(dt, { throttle: snap.moveY, steer: snap.moveX, handbrake: snap.handbrake, boost: snap.boost }, sky.sunDir, sky.sunColor, sky.night);
  },
  onRender(dt, alpha) {
    snap = input.poll(dt);
    car.interpolate(alpha); // draw between the last two fixed steps
    rig.update(dt, { position: car.renderPosition, yaw: car.renderYaw, speed: car.speed }, snap.lookX, snap.lookY, snap.zoomDelta);
    sky.update(camera.position, dt);
    pipeline.render(dt);
  },
});
loop.start();
```

Every frame does the same three steps in this order: interpolate the actors, update the sky with the camera
position, then render.
