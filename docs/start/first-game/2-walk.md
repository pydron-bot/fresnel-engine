# Night Round 2: walk around

At the end of this lesson a walker stands on the trail, in the light of a lantern. You walk with W, A, S and D, run with Shift, jump with Space, and drag to look around. Trees stop you.

Go on in the `main.ts` of [lesson 1](1-ground.md).

## New names

**Replace the imports:**

```ts file=examples/first-game/steps/3-walk.ts#imports
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  CollisionWorld, EngineLoop, GameCameraRig, InputManager, SeededRandom,
  TerrainSystem,
} from 'fresnel-engine';
import { CharacterActor, mergeRigidParts } from 'fresnel-engine/characters';
import {
  buildWind, FOLIAGE_BUDGETS, FoliageField, GamePipeline, GameSky,
  type FoliagePlant,
} from 'fresnel-engine/webgpu';
```

People have their own part of the engine, `fresnel-engine/characters`. `GLTFLoader` is three.js's loader for models.

## Walls

**Put the next three pieces above** `let time = 0;`. What you see and what stops you are two different things. The trees are drawn already. This makes them solid:

```ts file=examples/first-game/steps/3-walk.ts#walls
// Nobody walks through a tree.
const walls = new CollisionWorld();
for (const [i, { x, z }] of trees.entries())
  walls.addCircle(`tree ${i}`, x, z, 0.45);
// Nor out of the world: four long walls that nobody sees.
for (const side of [-230, 230]) {
  walls.addBoxCenter(`wall x ${side}`, side, 0, 4, 464);
  walls.addBoxCenter(`wall z ${side}`, 0, side, 464, 4);
}
```

A `CollisionWorld` knows circles and boxes seen from above. That is all a game on open ground needs, and it can do more than stop you: [walls, rays and triggers](../../guides/walls-rays-triggers.md). For things that fall, roll and stack there is [a physics world](../../roadmap/physics-world.md), which is still experimental.

## The walker

```ts file=examples/first-game/steps/3-walk.ts#walker
// The walker, and a lantern to see by.
const start = new THREE.Vector3(20, 0, 71); // on the trail
const walker = new CharacterActor(scene, heightAt, start);
const model = await new GLTFLoader().loadAsync('walker.glb');
mergeRigidParts(model.scene); // one draw for a color, not one for a part
walker.attachSkinnedModel(model.scene, model.animations);
walker.yaw = -1.5; // an angle in radians: 0 is south, -1.5 almost west
const lantern = new THREE.PointLight(0xffb060, 6, 22);
scene.add(lantern);
```

`CharacterActor` moves a person: speed, turning, jumping, walls. It asks `heightAt` where the ground is. The model from `walker.glb` brings the looks, and its clips for standing, walking and running. The engine picks the clip that fits the speed.

## Keys and a camera

```ts file=examples/first-game/steps/3-walk.ts#controls
// The keys, the mouse, and a camera that follows.
const input = new InputManager();
input.attach(pipeline.renderer.domElement);
let keys = input.poll();
const rig = new GameCameraRig(camera, heightAt);
rig.yaw = 1.5; // west too: for a camera 0 is north
rig.pitch = 0.16;
```

`InputManager` reads the keyboard, the mouse and a gamepad. The camera rig follows somebody and swings around behind them.

Look at the two angles. Both mean west: `-1.5` for the walker, `1.5` for the camera. That is because a walker with the angle 0 faces south, and a camera with the angle 0 looks north. So never give one the angle of the other.

## Move, then draw

**Replace all of** `onFixedUpdate`:

```ts file=examples/first-game/steps/3-walk.ts#move
// Movement: 60 times a second on every screen.
onFixedUpdate(dt) {
  time += dt;
  const { moveX, moveY, boost, jump } = keys;
  const walk = { moveX, moveY, sprint: boost, jump, cameraYaw: rig.yaw };
  walker.update(dt, time, walk, walls);
},
```

`cameraYaw` makes W mean "away from me", wherever the camera looks. Give it the angle of the camera, not the walker's.

**In** `onRender`**, replace everything from its first line down to** `camera.lookAt(…)`. The lines from `sky.update` on stay:

```ts file=examples/first-game/steps/3-walk.ts#draw
// Drawing: as often as the screen can. `alpha` is how far we are between
// two movements.
onRender(dt, alpha) {
  keys = input.poll(dt);
  walker.interpolate(alpha);
  const who = walker;
  rig.chaseFollowRate = 1.4; // how fast the camera swings around behind
  rig.holdFollow = keys.moveY < 0; // but not when we walk toward it
  rig.update(dt, {
    position: who.renderPosition, yaw: who.renderYaw, speed: who.speed,
    chaseScale: 0.55, // how far behind
  }, keys.lookX, keys.lookY, keys.zoomDelta);
  lantern.position.copy(who.renderPosition).y += 2;
```

The walker moves 60 times a second, but your screen may draw 120 pictures. `interpolate(alpha)` draws the walker between the last two places, so that the walk looks smooth. The camera and the lantern follow `renderPosition` for the same reason: it is the place where the walker is drawn.

## See it run

[Play step 3](../../../examples/first-game/index.html?step=3), or compare with [the whole file](../../../examples/first-game/steps/3-walk.ts). On a touch screen this site adds a stick and a **Shift** button. Your copy gets its own in [lesson 6](6-phone.md).

## Change it yourself

- Move the camera away and up: `chaseScale: 1.2` and `rig.pitch = 0.5`.
- Delete the line with `attachSkinnedModel`. The walker becomes the engine's own figure, made of simple shapes. It walks the same way, so you can start a game before you have a model.

## What can go wrong

- **"Night is coming…" stays.** Most often `walker.glb` isn't in `public`: [a dark page](../when-something-is-wrong.md#a-dark-page).
- **The walk twitches.** The walker or the camera misses its `interpolate` or `renderPosition`: [the walk twitches](../when-something-is-wrong.md#the-walk-twitches).
- **W walks toward you.** `cameraYaw` got a wrong angle: [walking backwards](../when-something-is-wrong.md#walking-backwards).
- **Nothing moves.** See [nothing moves](../when-something-is-wrong.md#nothing-moves).

Next, [there is something to do](3-goal.md).
