# Night Round 4: get in and drive

At the end of this lesson a car waits beside the trail. Press E to get in. Its headlights light the grass, and a hut with bright windows stands at the start.

Go on in the `main.ts` of [lesson 3](3-goal.md).

## A car and its seat

**Add this import** under the one from `fresnel-engine/characters`:

```ts file=examples/first-game/steps/7-car.ts#kit
import { VehicleActor } from 'fresnel-engine/vehicles';
```

**Put the next two pieces above** the line `// The keys, the mouse, and a camera that follows.`

```ts file=examples/first-game/steps/7-car.ts#car
// The car stands beside the trail.
const car = new VehicleActor(scene, heightAt, new THREE.Vector3(12, 0, 75));
car.yaw = -1.5;
```

`VehicleActor` brings its own body, wheels and driving. It takes the ground from `heightAt`, like the walker.

```ts file=examples/first-game/steps/7-car.ts#seat
let driving = false;
function changeSeat(): void {
  const far = walker.position.distanceTo(car.position);
  if (!driving && far > 6) return; // too far to get in
  driving = !driving;
  walker.group.visible = !driving;
  const side = new THREE.Vector3(2.2, 0, 0); // beside the car
  side.applyQuaternion(car.group.quaternion);
  walker.position.copy(car.position).add(side);
  walker.resetInterpolation();
}
```

There is no sitting in this game. Whoever drives is hidden, and stands beside the car again after getting out. `car.group.quaternion` turns "2.2 meters to the side" the way the car is turned.

**Under** `let keys = input.poll();` add the words that will stand on the screen:

```ts file=examples/first-game/steps/7-car.ts#hint
const getIn = 'E: get in the car';
```

**Under** `rig.pitch = 0.16;` add a camera that feels the drive:

```ts file=examples/first-game/steps/7-car.ts#feel
// The camera feels the car speed up, turn and hit things.
rig.feel = { surge: 1, speed: 1, lean: 1, shake: 1 };
```

**Replace the line** `const EVENING = 150;` With a car, 90 seconds are enough:

```ts file=examples/first-game/steps/7-car.ts#evening
const EVENING = 90; // seconds: we have a car now
```

In `function begin()`, replace `walker.position.copy(start);` and the following `walker.resetInterpolation();`. Keep the similar lines in `changeSeat`.

```ts file=examples/first-game/steps/7-car.ts#again
if (driving) changeSeat();
walker.position.copy(start);
car.position.set(12, 0, 75);
car.yaw = -1.5;
car.speed = 0;
car.resetInterpolation();
walker.resetInterpolation(); // jump there, don't glide
```

## Drive

**In** `onFixedUpdate`**, replace the three lines from** `const { moveX` **to** `walker.update(…)`:

```ts file=examples/first-game/steps/7-car.ts#move
const { moveX, moveY, boost, jump, handbrake } = keys;
const walk = { moveX, moveY, sprint: boost, jump, cameraYaw: rig.yaw };
walker.update(dt, time, playing && !driving ? walk : null, walls);
const wheel = { throttle: moveY, steer: moveX, handbrake, boost };
const drive = playing && driving ? wheel : null;
const { sunDir, sunColor, night } = sky;
// The empty list is for trees, but ours are in `walls`.
const hit = car.update(dt, drive, sunDir, sunColor, night, [], walls);
// A car turns only while it rolls. Against a wall this turns it too.
if (hit) car.yaw -= moveX * 2 * dt;
const { x, y, z } = car.position;
const bend = Math.abs(moveX) > 0.5;
if (car.speed > 8 && bend) fire.emitTireSmoke(x, y, z, 0, 0);
```

The same four keys move both. The one you don't control gets `null`: a car without a driver rolls to a stop, and a walker stands. In the car, Shift is the boost and Space the handbrake.

In the loop over the beacons replace the line starting with `const far = beacon.place`. Keep `const far = walker.position` in `changeSeat`. The car lights beacons too.

```ts file=examples/first-game/steps/7-car.ts#far
const far = beacon.place.distanceTo((driving ? car : walker).position);
```

Keep `onRender(dt, alpha) {`. Replace the lines from `keys = input.poll(dt);` through `lantern.position.copy(who.renderPosition).y += 2;`, including both.

```ts file=examples/first-game/steps/7-car.ts#draw
keys = input.poll(dt);
// The E key.
if (keys.interactPressed && state === 'playing') changeSeat();
walker.interpolate(alpha);
car.interpolate(alpha);
const who = driving ? car : walker;
rig.chaseFollowRate = driving ? 3 : 1.4; // how fast it swings around
rig.holdFollow = keys.moveY < 0; // but not when we come toward it
rig.update(dt, {
  position: who.renderPosition, yaw: who.renderYaw, speed: who.speed,
  chaseScale: driving ? 0.85 : 0.55, // how far behind
}, keys.lookX, keys.lookY, keys.zoomDelta);
lantern.position.copy(who.renderPosition).y += 2;
const near = !driving && walker.position.distanceTo(car.position) < 6;
element('hint').textContent = near && state === 'playing' ? getIn : '';
```

From here on, `who` is the walker or the car. The camera and the lantern follow `who`, so they needn't know which it is. [Step 7, live](../../../examples/first-game/index.html?step=7).

## Headlights and a hut

**Under** `car.yaw = -1.5;`**, below the line that makes the car**, add:

```ts file=examples/first-game/steps/8-hut.ts#headlights
const headlights = new THREE.SpotLight(0xfff0d0, 0, 70, 0.5, 0.6);
headlights.position.set(0, 1, 2);
headlights.target.position.set(0, 0, 20); // the place they shine at
car.group.add(headlights, headlights.target);
```

The lights are part of `car.group`, so they drive along. A spotlight shines at its `target`, and that must drive along too.

**Above** `let driving = false;` add:

```ts file=examples/first-game/steps/8-hut.ts#hut
// The hut, with a wall around it that stops the car and the walker.
const paint = (color: number) =>
  new THREE.MeshStandardNodeMaterial({ color, roughness: 0.9 });
const hut = new THREE.Mesh(new THREE.BoxGeometry(8, 6, 6), paint(0x7c3b2a));
const roof = new THREE.Mesh(new THREE.ConeGeometry(7, 3, 4), paint(0x3a3430));
roof.rotation.y = Math.PI / 4; // its four sides in line with the walls
roof.position.y = 4.5;
hut.add(roof);
hut.position.set(4, heightAt(4, 82) + 1, 82);
const lamplight = new THREE.MeshBasicNodeMaterial({ color: 0xffb050 });
for (const x of [-2, 2]) {
  const glass = new THREE.BoxGeometry(1.4, 1.6, 0.1);
  const pane = new THREE.Mesh(glass, lamplight);
  pane.position.set(x, 0, -3); // on the side of the trail
  hut.add(pane);
}
scene.add(hut);
walls.addBoxCenter('hut', 4, 82, 8, 6);
```

The last line makes it solid. The windows only look bright. They are no lamps and light nothing.

**Under** `if (hit) car.yaw…` add a jolt:

```ts file=examples/first-game/steps/8-hut.ts#bump
if (hit && Math.abs(car.speed) > 2) rig.addShake(0.5);
```

**Under** `lantern.position…` turn the lights on:

```ts file=examples/first-game/steps/8-hut.ts#beam
headlights.intensity = driving ? 1200 : 0;
```

Nothing ever adds or removes a lamp here. The lamps are always there, and a dark one has the strength 0. A new lamp makes the graphics card prepare every material again, and that stops the picture for a moment.

![The car on the trail at dusk, its headlights on the ground in front of it](../../../examples/docs/pictures/night-round-night.jpg)

## See it run

[Play step 8](../../../examples/first-game/index.html?step=8), or compare with [the whole file](../../../examples/first-game/steps/8-hut.ts).

## Change it yourself

Make it a sports car. Under `car.yaw = -1.5;` add `car.maxSpeed = 30;` (meters per second, it was 20.5) and `car.accel = 20;` (it was 14.5).

## What can go wrong

- **E does nothing.** You are more than 6 meters from the car, or the card is still up. The words "E: get in the car" appear when it works.
- **The car won't turn.** It turns only while it rolls, like a real one.
- **It drives through the hut.** `walls` isn't the last thing you give to `car.update`, or the line with `addBoxCenter` is missing.

Next, [you hear all of this](5-sound.md).
