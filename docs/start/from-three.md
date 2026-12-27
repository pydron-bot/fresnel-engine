# Coming from plain three.js

Your scene stays a three.js scene. The engine takes over the renderer and everything round it: shadows, light, effects, quality on weak machines, and the loop. This page moves a small scene over in three changes.

In the [four steps](../../examples/from-three/index.html), each button runs one file of [`examples/from-three`](../../examples/from-three). Step 1 has nothing of the engine in it. Compare the files to see every line that changes.

## What stays yours, what the engine takes over

| Yours, as before | The engine's |
| --- | --- |
| `Scene`, `Mesh`, geometry, groups, `PerspectiveCamera` | The renderer, its canvas, size and pixel ratio |
| Loaders, textures, `AnimationMixer`, `Raycaster` | Shadow settings, tone mapping, exposure |
| `OrbitControls` and your own controls | Post effects, smooth edges, bloom, fog |
| Point lights and spot lights | The sun, the moon, the light from the sky, if you want them |
| The rules of your game | The loop, if you want it |

You can stop after any step. A scene with only the pipeline is fine.

## Before you begin

[Night Round's zip](https://deeek.org/fresnel-engine/get/first-game.zip) has the engine inside and works as it is. To add the engine to a project of your own:

1. Copy `vendor/fresnel-engine.tgz` from the zip into your project.
2. Run `npm install ./vendor/fresnel-engine.tgz three@0.186.1`.
3. For TypeScript, run `npm install -D @types/three@0.186.0`.
4. In `vite.config.ts`, set `build: { target: 'es2022' }`. The examples use `await` outside a function.

The engine is not on npm.

## 1. Let the pipeline draw

This is the beginning of the old file:

```ts file=examples/from-three/1-plain.ts#renderer
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fc4e0);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight);
camera.position.set(6, 4, 9);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.append(renderer.domElement);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
```

And of the new one:

```ts file=examples/from-three/2-pipeline.ts#renderer
import * as THREE from 'three/webgpu'; // was 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GamePipeline } from 'fresnel-engine/webgpu';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fc4e0);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight);
camera.position.set(6, 4, 9);
const pipeline = await GamePipeline.create(scene, camera);
```

`GamePipeline` makes the renderer, puts the canvas in the page and follows the size of the window. It uses WebGPU, or WebGL 2 where there is none.

The import changes from `three` to `three/webgpu`. Do that in all your own files. Add-ons such as `OrbitControls` keep importing `three`, and that works.

`renderer` is gone. Where the old file still says it, write `pipeline.renderer`:

```ts with=scene
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const controls = new OrbitControls(camera, pipeline.renderer.domElement);
```

The loop asks the browser for the next picture itself, and the pipeline draws it:

```ts file=examples/from-three/2-pipeline.ts#loop
const timer = new THREE.Timer();
function frame(): void {
  requestAnimationFrame(frame);
  timer.update();
  const dt = timer.getDelta();
  knot.rotation.y += dt;
  controls.update();
  pipeline.render(dt); // was renderer.render(scene, camera)
}
frame();
```

**The picture looks different at once.** Bright colors turn paler, and strong lights glow. From Medium up, the picture has slightly dark edges and grain, like a camera. On High and Ultra, corners get a little shade. If you want your old look back, turn things off one by one:

```ts with=scene
pipeline.set('toneMap', 'ACES'); // or what your renderer had
pipeline.set('lens', false); // dark edges, color fringes and grain
pipeline.set('ao', false); // shade in corners
pipeline.set('bloom', 'off');
pipeline.setExposure(1.2); // was renderer.toneMappingExposure
```

## 2. Let the sky light the scene

Delete your sun, your sky light and the background:

```ts file=examples/from-three/1-plain.ts#light
const sun = new THREE.DirectionalLight(0xfff1d6, 3);
sun.position.set(5, 8, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
scene.add(sun, new THREE.HemisphereLight(0xbcdcff, 0x5c6650, 1));
```

One object replaces them. Import `GameSky` beside `GamePipeline`:

```ts file=examples/from-three/3-sky.ts#sky
const sky = new GameSky(scene, pipeline, { hour: 9.5, cloudCoverage: 0.3 });

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(1500, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardNodeMaterial({ color: 0x72806a }),
);
sky.clouds?.injectCloudShadows(ground.material); // needs a node material
ground.receiveShadow = true;
```

The ground is larger now, so that it reaches the horizon. `GameSky` brings the sun and its shadow, the moon, clouds, haze and reflections, all from the hour of the day. Tell it where the camera is before you draw:

```ts file=examples/from-three/3-sky.ts#loop
function frame(): void {
  requestAnimationFrame(frame);
  timer.update();
  const dt = timer.getDelta();
  knot.rotation.y += dt;
  controls.update();
  sky.update(camera.position, dt); // after the camera has moved
  pipeline.render(dt);
}
frame();
```

It lights a world outdoors. For a room, or a look of your own, keep your lights and leave `GameSky` out.

### Node materials

`MeshStandardMaterial` still works: three.js converts it when it first draws it. But engine effects such as cloud shadows, wet ground or snow need a node material. In new code write `MeshStandardNodeMaterial`, with the same options. For a loaded model:

```ts with=scene
import { toNodeMaterial } from 'fresnel-engine/webgpu';

scene.traverse((it) => {
  const mesh = it as import('three/webgpu').Mesh;
  if (!mesh.isMesh || Array.isArray(mesh.material)) return;
  mesh.material = toNodeMaterial(mesh.material);
});
```

These need more work, because this renderer has no GLSL:

| You have | Do this |
| --- | --- |
| `onBeforeCompile` | It is ignored. Write the change in TSL, three.js's shader language in TypeScript, with [`fx(material)`](../GUIDE.md#26-shader-features-shaderfx). |
| `ShaderMaterial` | It does not work here. Write a node material in TSL. |
| Passes of `EffectComposer` | Write them as an effect with `addPostEffect`, below. |
| `THREE.Points` | WebGPU draws every point one pixel wide. Use `PointSpriteCloud`. |
| `scene.fog` | `GameSky` brings its own haze, and `sky.aerosol` makes it thicker. |

## 3. Loop, quality and an effect

This replaces `timer` and `frame`. Import `EngineLoop` and `QualityManager` from `fresnel-engine`:

```ts file=examples/from-three/4-loop.ts#loop
const quality = new QualityManager({
  initial: pipeline.tier,
  notifyInitial: false,
  onChange: (tier) => pipeline.setQuality(tier),
});
let turned = 0; // where the knot is in the game
const loop = new EngineLoop({
  onFixedUpdate(dt) {
    turned += dt; // 60 times a second on every screen
  },
  onRender(dt, alpha, frameMs) {
    // Between the last two steps: 0 is the older one, 1 the newer.
    knot.rotation.y = turned - (1 - alpha) / 60;
    controls.update();
    sky.update(camera.position, dt);
    pipeline.render(dt);
    quality.sample(frameMs); // too slow for a while: a lower tier
  },
});
loop.start();
```

`EngineLoop` moves the game in steps of one length and draws in between. [How a frame is made](../guides/frame.md) explains it. `QualityManager` goes down a tier when pictures take too long, and up again when there is room. A new tier forgets what you `set`, so hand it over again: `pipeline.setQuality(tier, { lens: false })`.

An effect of your own runs over the finished picture. Take `screenUV`, `select` and `vec4` from `three/tsl`:

```ts file=examples/from-three/4-loop.ts#effect
// Black bars above and below, as in a film.
pipeline.addPostEffect('bars', (picture) => {
  const inside = screenUV.y.sub(0.5).abs().lessThan(0.42);
  return vec4(picture.rgb.mul(select(inside, 1, 0)), 1);
});
```

## Clean up

If your page goes on after the game, free what you made:

```ts file=examples/from-three/4-loop.ts#end
export function end(): void {
  loop.stop();
  controls.dispose();
  sky.dispose();
  for (const mesh of [ground, knot]) {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
  pipeline.dispose(); // the renderer, its canvas and its listeners too
}
```

`scene.clear()` alone frees nothing on the graphics card, as in plain three.js.

## Questions

**Can I use my own renderer?** Not with `GamePipeline`: it always makes its own. It is a `WebGPURenderer`, and `pipeline.renderer` gives it to you for a picture into a render target or a shader compile. If you keep your own renderer, you can still use the parts that draw nothing: `EngineLoop`, `InputManager`, `GameCameraRig`, `CollisionWorld`, `SaveStore` and the sound. Terrain, water, particles and the vehicles are made of node materials, and a plain `WebGLRenderer` cannot draw those.

**Can I use my own scene and camera?** Yes, both are yours, and you hand them in. To show another scene for a while, call `pipeline.setView(otherScene, otherCamera)`.

**Can the canvas live in my own page?** Yes. Pass `container` with the element it goes into. With `autoResize: false` you call `pipeline.resize(width, height)` yourself.

**Does it work with React Three Fiber?** Nobody has tried it here. It makes its own renderer and loop, and so does the engine.

**How much bigger is the download?** It depends on what you import, and nobody has measured it for this page. Look at the sizes your own build prints.
