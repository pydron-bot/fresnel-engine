# How a frame is made

A game does two jobs at two speeds. It **moves** the world in steps of one fixed length, 60 a second. It **draws** a picture whenever the screen wants one, which may be 60, 120 or 25 times a second.

In [Steps and pictures](../../examples/frame-lab/index.html), two marbles take the same steps. Press **5** beside **Steps a second**: the front one jumps, the back one still rolls. This page says why, and where your own code belongs.

![Above, steps at even times and pictures at uneven times between them. The middle picture comes half a step after step 4, so alpha is 0.5 and it shows the place halfway from step 3 to step 4. Below, what you do for a picture: read the input, put things between their last two steps, move the camera, update sky, wind and particles, and call pipeline.render. Then what the pipeline does: shadows, on High and Ultra depth and normals, the scene, shade in corners with fog, clouds and sunrays, blur and bloom, colors and smooth edges, your own effects.](../diagrams/steps-and-pictures.svg)

## Two functions

`EngineLoop` calls both of them. [The first lesson of Night Round](../start/first-game/1-ground.md#the-loop) builds a small one. This is the loop of the example:

```ts file=examples/frame-lab/main.ts#loop
function step(dt: number): void {
  between.step(dt);
  atTheStep.step(dt);
  steps++;
}
function draw(dt: number, alpha: number, frameMs: number): void {
  between.draw(alpha); // between the last two steps
  atTheStep.draw(1); // where the last step ended
  sky.update(camera.position, dt);
  pipeline.render(dt);
  // By the clock on the wall, for `dt` is 0 in a pause. Not while we ask for
  // fewer pictures ourselves: that would look like a slow machine.
  if (!cap) quality.sample(frameMs);
  pictures++;
}
let loop = new EngineLoop({ onFixedUpdate: step, onRender: draw });
loop.start();
```

| `onFixedUpdate(dt)` | `onRender(dt, alpha, frameMs)` |
| --- | --- |
| `dt` is always 1/60 s | `dt` is the time since the last picture |
| Everything that decides: movement, walls, rules, clocks, enemies | Everything you see: camera, sky, particles, the HUD |
| May run twice for one picture, or not at all | Runs once for every picture |

The steps that are due run first, then `onRender`. `frameMs` is the time from one picture to the next in milliseconds, averaged over the last few.

**Why fixed steps?** A jump then reaches the same height on every screen. With one long step on a slow machine, a car would be through a wall before anything looked.

## How many steps a picture gets

| Pictures a second | Steps for each picture | How fast the game runs |
| --- | --- | --- |
| 144 | 0 or 1 | as it should |
| 60 | about 1 | as it should |
| 30 | about 2 | as it should |
| 10 | 5, the most there are | a sixth too slow |

A picture never gets more than five steps, and a pause of the browser counts as 0.1 s at most. So the game slows down below 12 pictures a second. It does not race to catch up. You can change the limits with `maxSubSteps` and `maxFrameDt`, and the length of a step with `fixedStep`.

## Between two steps

A picture hardly ever falls on a step. If you draw things where the last step left them, some pictures move them and some don't, and motion shakes. So the engine remembers the last two places and draws in between. `alpha` says how far: 0 is the older place, 1 the newer.

The engine's people, cars and boats do it themselves: call `walker.interpolate(alpha)`, then use `renderPosition` and `renderYaw`. For your own things there is `InterpolatedPose`:

```ts file=examples/frame-lab/marble.ts#marble
import * as THREE from 'three/webgpu';
import { InterpolatedPose } from 'fresnel-engine';

const axle = new THREE.Vector3(0, 0, -1); // what it rolls round

export class Marble {
  pose = new InterpolatedPose(); // the last two places
  place = new THREE.Vector3(-7, 1, 0);
  turn = new THREE.Quaternion();
  speed = 6; // meters a second
  constructor(readonly mesh: THREE.Object3D) {
    this.pose.commit(this.place, this.turn, 0);
    this.pose.snap(); // or it would slide in from 0, 0, 0
  }

  step(dt: number): void {
    this.pose.capturePrevious(); // where it was
    this.place.x += this.speed * dt;
    if (Math.abs(this.place.x) > 7) this.speed = -6 * Math.sign(this.place.x);
    this.turn.setFromAxisAngle(axle, this.place.x);
    this.pose.commit(this.place, this.turn, 0); // where it is
  }
  draw(alpha: number): void {
    this.pose.apply(this.mesh, alpha); // somewhere between the two
  }
}
```

The price is that a picture shows the game up to one step late, 17 ms at 60 steps a second.

Three things go wrong here:

- **The camera shakes.** It follows `position`, which moves in steps. Let it follow `renderPosition`.
- **Something slides across the map after a jump.** Forget the old place: `resetInterpolation()` for the engine's actors, `commit()` and then `snap()` for a pose, and `rig.snap()` for the camera.
- **Keys do nothing, or a press gets lost.** An `InputManager` hears nothing until you call `input.attach(canvas)`. Then `input.poll()` reports a press once. Call it in `onRender` and act on presses there. A picture may have no step at all, and the next `poll()` has forgotten the press.

## The order inside a picture

1. **Input.** A look round shows in this picture. Walking begins with the next step, so one picture later.
2. **Actors** between their steps.
3. **The camera**, because it follows an actor.
4. **The sky, wind and particles.** `sky.update(camera.position, dt)` comes after the camera: shadows are drawn round the place you give it.
5. **`pipeline.render(dt)`**, last.

The pipeline then draws shadows, the scene, and the effects over it. Weak tiers leave some out: only High and Ultra shade the corners, and Phone and Low have no sunrays. Your own effects from `addPostEffect` run at the very end.

## Pause and slow motion

`loop.timeScale` is a number you may change at any time:

```ts with=scene
import { EngineLoop } from 'fresnel-engine';

const loop = new EngineLoop({
  onFixedUpdate: () => {}, // your steps
  onRender: (dt) => pipeline.render(dt),
});
loop.timeScale = 0; // a pause
loop.timeScale = 0.25; // slow motion, a quarter of the speed
loop.timeScale = 1; // as usual
```

In a pause there are no steps, but pictures go on with a `dt` of 0. A menu can still be drawn and answered. In slow motion there are fewer steps of the same length, so nothing else in the game changes.

Some things know nothing of this. `setTimeout` runs on, and so does sound. Count time in `onFixedUpdate` instead of using `setTimeout`, and lower the music yourself.

When the player goes to another tab, the browser stops asking for pictures and the game stands still. `AudioBus` falls silent by itself.

`loop.setFrameCap(30)` draws at most 30 pictures a second and saves battery. The steps stay 60.

## When the machine is too slow

`QualityManager` watches how long pictures take. In the example, each one goes to `quality.sample(frameMs)`.

- After 2.5 s at more than 1.18 times the goal it takes the next lower tier: Ultra, High, Medium, Low, Phone.
- After 8 s below 0.72 times the goal it goes up again, but never back to a tier that was too slow.
- The goal is 16.7 ms. With a frame cap of 30, set `targetMs: 1000 / 30`, or it takes your cap for a slow machine.

Give it `frameMs`, not `dt`. In slow motion `dt` is small, and a slow machine would look like a quick one.

A new tier builds new shaders, which can stop the game for a moment. Pass `canChange: () => !inAFight` to make it wait.

There is a second way without new shaders: `GamePipeline.create(scene, camera, { governor: { enabled: true } })`. It draws fewer pixels and turns down the costliest effects. It is off unless you ask for it.

## What is compiled when

The GPU needs a program for every kind of material, and making one takes time. It happens:

- **at the first picture**, for all that is in view;
- **when something new comes into view**, such as the first explosion or a car of another kind;
- **when you change certain settings**: another tier, `shadows`, `aa`, `clouds`, `fog`, an effect added or removed.

The last two are the short freezes players notice. Call `await pipeline.prewarm({ includeHidden: true })` behind your loading screen, with everything the level needs in the scene. It makes the programs before play starts. After it, a change of settings is also prepared in the background while the old picture stays.

`pipeline.perf` keeps a list of frames over 50 ms and what was compiled in them. The [Developer Guide](../GUIDE.md#113-hitches-frame-probe-prewarm-and-benchmark-mode) explains how to read it.

## Limits

- `EngineLoop` runs in the page's main thread, together with your code and three.js.
- `timeScale` holds for the whole game. There is no slower time for one enemy: scale the `dt` you hand to it.
- Fixed steps make a run repeatable only if your own code is. Use `SeededRandom` in place of `Math.random()`.
