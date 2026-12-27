# Get the engine

The quickest way is the starter: a folder with a small game, the engine inside it, and nothing to set up. You can also add the engine to a project you have, or work in its repository.

You need a computer with [Node](https://nodejs.org) 20 or newer, and a code editor. On a phone you can [play the finished game](../../examples/first-game/index.html) and read the lessons.

## Take the starter

1. Download [first-game.zip](https://deeek.org/fresnel-engine/get/first-game.zip) (about 10 MB) and unpack it.
2. Open a terminal in the folder `first-game` and run:

```sh
npm install
npm run dev
```

A newer npm may warn that `esbuild` has an install script. The starter works without it.

3. Open the address it prints, for example `http://localhost:5173`. Hills in evening light pass by. That is the first step of the game, and the page changes each time you save a file.

What is in the folder:

| Folder or file | What it holds |
| --- | --- |
| `src` | `main.ts`, the game at its first step. You write here. |
| `steps` | The game after each of its ten steps. Copy one over `main.ts` to play it. |
| `public` | The walker's model and the icons. |
| `online` | Three files for the last lesson. |
| `vendor` | The engine, packed in one file. |

Next: [the first lesson](first-game/1-ground.md).

## Add it to a Vite project

The engine is not on npm: `npm install fresnel-engine` finds nothing. Install the packed file instead.

1. Take `fresnel-engine.tgz` from the `vendor` folder of the starter and put it into a `vendor` folder in your project. Keep it there: `npm install` needs it on every computer.
2. Install it together with three.js. The engine is tested with exactly this version of three.js, and changes to its renderer often need changes in the engine:

```sh
npm install ./vendor/fresnel-engine.tgz three@0.186.1
npm install -D typescript @types/three@0.186.0
```

3. Set the build target in `vite.config.ts`:

```ts file=examples/first-game/project/vite.config.ts
import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // the built game works in any folder
  server: { host: true }, // so that your phone can open it too
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 }, // es2022: main.ts uses `await` outside a function
});
```

The target matters because `GamePipeline.create` is awaited at the top of your file. Vite 6 builds for browsers that can't do that, and stops with an error. `es2022` is the first version of JavaScript that has it. Vite 8 builds the page below without this line.

4. Draw something. This is a whole `main.ts`:

```ts
import * as THREE from 'three/webgpu';
import { EngineLoop } from 'fresnel-engine';
import { GamePipeline, GameSky } from 'fresnel-engine/webgpu';

const scene = new THREE.Scene();
const shape = innerWidth / innerHeight;
const camera = new THREE.PerspectiveCamera(58, shape, 0.1, 2000);
const pipeline = await GamePipeline.create(scene, camera);
const sky = new GameSky(scene, pipeline, { hour: 16.5 });

const paint = new THREE.MeshStandardNodeMaterial({ color: 0xc8502a });
const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), paint);
scene.add(box);
camera.position.set(0, 1, 4);
camera.lookAt(box.position);

new EngineLoop({
  onFixedUpdate(dt) {
    box.rotation.y += dt;
  },
  onRender(dt) {
    sky.update(camera.position, dt);
    pipeline.render(dt);
  },
}).start();
```

![A red box over a pale ground, under a cloudy sky](../../examples/docs/pictures/first-box.jpg)

`GamePipeline` makes its own canvas, as large as the window, and adds it to the page. You need no `<canvas>` in your HTML.

Always import three.js from `three/webgpu`. The engine does the same, and it needs the materials whose names contain `Node`.

## Work in the repository

Take this way to change the engine itself, or one of its games.

```sh
git clone --depth 1 https://github.com/pydron-bot/fresnel-engine.git
cd fresnel-engine
npm install
npm run dev
```

The page at `http://localhost:5181` lists every demo.

To try your changed engine in another project, pack it. The second command prints the name of the file it made:

```sh
npm run build
npm pack --ignore-scripts
```

Install that file in the other project as above. Don't link the folder of the repository instead: then the project gets [two copies of three.js](when-something-is-wrong.md#two-copies-of-threejs).

## What to import from where

| Import | What it holds |
| --- | --- |
| `fresnel-engine` | The loop, input, cameras, collision, terrain, sound, saving |
| `fresnel-engine/webgpu` | The picture: pipeline, sky, water, plants, materials |
| `fresnel-engine/characters` | People |
| `fresnel-engine/vehicles` | Cars and boats |
| `fresnel-engine/urban` | Towns, traffic, crowds |
| `fresnel-engine/combat` | Weapons and damage |
| `fresnel-engine/stylized` | Cartoon shading and old screens |
| `fresnel-engine/offline` | Playing without a network |
| `fresnel-engine/vite` | Helpers for `vite.config.ts` |
| `fresnel-engine/experimental` | New things that may change in any release |

`GamePipeline` and `GameSky` are in both of the first two. Every export, and where it comes from, is in the [API reference](https://deeek.org/fresnel-engine/learn/index.html).
