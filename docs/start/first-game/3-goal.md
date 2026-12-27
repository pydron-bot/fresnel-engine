# Night Round 3: a goal and a clock

At the end of this lesson it is a game. Six blue beams stand over the hills. Walk up to one and it burns gold. Light all six in 150 seconds and you win. Otherwise it gets dark.

Go on in the `main.ts` of [lesson 2](2-walk.md). The lesson has three steps, and the game runs after each.

## Beacons

**Add this import** under the first one:

```ts file=examples/first-game/steps/4-beacons.ts#tsl
import { normalView, uv } from 'three/tsl';
```

These two are TSL, the way three.js writes what a graphics card does, in TypeScript.

**Put the next three pieces above** the line `// The keys, the mouse, and a camera that follows.`

```ts file=examples/first-game/steps/4-beacons.ts#shape
// Six beacons beside the trail: a stone bowl with a beam of light over it.
const outline = [ // how wide, and how high
  [0.8, -1], [0.5, 0.4], [0.4, 1.5], [0.95, 2], [0.8, 2], [0, 1.7],
];
const points = outline.map(([r, y]) => new THREE.Vector2(r, y));
const bowl = new THREE.LatheGeometry(points, 12);
const stone = new THREE.MeshStandardNodeMaterial({ color: 0x8d8478 });
stone.roughness = 0.9;
const column = new THREE.CylinderGeometry(1.4, 0.5, 60, 16, 1, true);
const needle = new THREE.ConeGeometry(0.12, 60, 8);
for (const beam of [column, needle]) beam.translate(0, 32, 0); // stand on it
```

A `LatheGeometry` turns an outline around an axis, like a potter. All six beacons share these shapes and the stone.

```ts file=examples/first-game/steps/4-beacons.ts#beacons
const BLUE = 0x6fb0ff, GOLD = 0xffa040;
const beacons = Array.from({ length: 6 }, (_, i) => {
  const angle = 3.2 + (i * Math.PI) / 3, away = trailRadius(angle) + 6;
  const x = away * Math.cos(angle), z = away * Math.sin(angle);
  const beam = new THREE.MeshBasicNodeMaterial({ color: BLUE });
  beam.transparent = true;
  beam.depthWrite = false;
  // It fades out toward the top and the sides.
  beam.opacityNode = uv().y.oneMinus().mul(normalView.z.pow(3));
  const core = new THREE.MeshBasicNodeMaterial();
  core.color = beam.color; // the same color object: they change together
  const mesh = new THREE.Mesh(bowl, stone);
  mesh.add(new THREE.Mesh(column, beam), new THREE.Mesh(needle, core));
  mesh.position.set(x, heightAt(x, z), z);
  scene.add(mesh);
  walls.addCircle(`beacon ${i}`, x, z, 0.9);
  return { place: mesh.position, beam, lit: false };
});
```

The line with `opacityNode` is the TSL. `uv().y` is the height on the beam, from 0 to 1. `normalView.z` is 1 where the beam faces you and 0 at its edge.

Each beam has a material of its own, because each changes color at its own time. `lit` remembers whether it burns.

```ts file=examples/first-game/steps/4-beacons.ts#element
// The words over the game are in index.html.
const element = (id: string) => document.getElementById(id)!;
```

**In** `onFixedUpdate`**, add this below** `walker.update(…)`:

```ts file=examples/first-game/steps/4-beacons.ts#light
for (const beacon of beacons) {
  if (!beacon.lit && beacon.place.distanceTo(walker.position) < 8) {
    beacon.lit = true;
    beacon.beam.color.set(GOLD);
  }
}
const lit = beacons.filter((beacon) => beacon.lit).length;
element('hud').textContent = `Beacons ${lit} of 6`;
```

A beacon that is less than 8 meters away lights up. Rules like this one belong in `onFixedUpdate`, so that they work the same on a slow screen. [Step 4, live](../../../examples/first-game/index.html?step=4).

## Fire

A change of color is easy to miss. Let it burn. **In the import from** `fresnel-engine`**, replace the names:**

```ts file=examples/first-game/steps/5-fire.ts#names
CollisionWorld, EngineLoop, GameCameraRig, InputManager, ParticleSystem,
SeededRandom, TerrainSystem,
```

**Put this above** the line `// The words over the game are in index.html.`

```ts file=examples/first-game/steps/5-fire.ts#fire
// Fire: sparks that rise and fade, and one lamp for all six beacons. It
// shines at the one we are near.
const fire = new ParticleSystem(scene);
// You can see through sparks, so they must not count as solid things.
pipeline.hideFromPrePass(...fire.meshes);
const glow = new THREE.PointLight(GOLD, 0, 40);
scene.add(glow);
function burn(place: THREE.Vector3): void {
  const { x, y, z } = place;
  fire.emit({
    x: x + Math.random() - 0.5, y: y + 2, z: z + Math.random() - 0.5,
    vx: 0, vy: 2.5, vz: 0, life: 0.9, sizeStart: 1.1, sizeEnd: 0.1,
    colorStart: GOLD, colorEnd: 0xd02800, additive: true,
  });
  if (camera.position.distanceTo(place) > 30) return;
  glow.position.set(x, y + 4, z);
  glow.intensity = 90 + 30 * Math.random(); // it flickers
}
```

One lamp serves all six, because every lamp makes every surface more work. You are never near two beacons at once.

**In** `onFixedUpdate`**, replace the first line of the loop over the beacons with these two:**

```ts file=examples/first-game/steps/5-fire.ts#light
for (const beacon of beacons) {
  if (beacon.lit) burn(beacon.place);
```

**In** `onRender`**, replace the line** `sky.update(…)` **with these two:**

```ts file=examples/first-game/steps/5-fire.ts#update
fire.update(dt);
sky.update(camera.position, dt);
```

[Step 5, live](../../../examples/first-game/index.html?step=5).

## Win or lose

**Put the next two pieces above** `let time = 0;`. First what the game knows, and how a round begins:

```ts file=examples/first-game/steps/6-goal.ts#game
// The game: light all six before dark.
const EVENING = 150; // seconds
let state: 'playing' | 'won' | 'lost' = 'playing';
let left = EVENING;
function begin(): void {
  state = 'playing';
  left = EVENING;
  glow.intensity = 0;
  for (const beacon of beacons) {
    beacon.lit = false;
    beacon.beam.color.set(BLUE);
  }
  walker.position.copy(start);
  walker.resetInterpolation(); // jump there, don't glide
  rig.yaw = 1.5;
  rig.snap();
  element('card').hidden = true;
}
```

The walker and the camera jump back to the start. Whatever moves smoothly must hear about a jump: `resetInterpolation` tells the walker, `rig.snap` tells the camera. Without the second, the camera flies across the map.

```ts file=examples/first-game/steps/6-goal.ts#card
function card(title: string, text: string, button: string): void {
  element('title').textContent = title;
  element('text').textContent = text;
  element('go').textContent = button;
  element('card').hidden = false;
}
element('go').onclick = begin;
```

The card is plain HTML from `index.html`, drawn over the game.

**In** `onFixedUpdate`**, replace the three lines from** `const { moveX` **to** `walker.update(…)`:

```ts file=examples/first-game/steps/6-goal.ts#move
const playing = state === 'playing';
const { moveX, moveY, boost, jump } = keys;
const walk = { moveX, moveY, sprint: boost, jump, cameraYaw: rig.yaw };
walker.update(dt, time, playing ? walk : null, walls);
walker.poseClip = state === 'won' ? 'Cheer' : null;
```

A walker who gets `null` instead of keys stands still. After a win, `poseClip` plays the model's clip `Cheer`.

**Replace the loop over the beacons:**

```ts file=examples/first-game/steps/6-goal.ts#light
for (const beacon of beacons) {
  if (beacon.lit) burn(beacon.place);
  const far = beacon.place.distanceTo(walker.position);
  if (playing && !beacon.lit && far < 8) {
    beacon.lit = true;
    beacon.beam.color.set(GOLD);
  }
}
```

**Replace the last two lines of** `onFixedUpdate`**, which count and show the beacons:**

```ts file=examples/first-game/steps/6-goal.ts#clock
if (!playing) return;
left -= dt;
const lit = beacons.filter((beacon) => beacon.lit).length;
const clock = `Dark in ${Math.ceil(left)} s`;
element('hud').textContent = `Beacons ${lit} of 6 · ${clock}`;
if (lit === 6) {
  state = 'won';
  const spare = `And ${Math.ceil(left)} seconds of light to spare.`;
  card('All six burn', spare, 'Play again');
} else if (left <= 0) {
  state = 'lost';
  const text = `${lit} of 6 beacons burn. The trail leads past them all.`;
  card('It is dark', text, 'Play again');
}
```

**In** `onRender`**, put this above** `fire.update(dt);`

```ts file=examples/first-game/steps/6-goal.ts#sun
// The sun goes down with the clock. After a win, night falls quickly.
if (state === 'won') sky.hour = Math.min(22, sky.hour + dt * 0.4);
else sky.hour = 20.1 - 1.1 * (left / EVENING);
```

The sky is the clock now. At the start it is 19:00, at the end 20:06.

![A burning beacon at night. The card over the game says "All six burn" and has the button "Play again"](../../../examples/docs/pictures/night-round-won.jpg)

## See it run

[Play step 6](../../../examples/first-game/index.html?step=6), or compare with [the whole file](../../../examples/first-game/steps/6-goal.ts).

## Change it yourself

- Set `EVENING` to 90 and run all the way. Can you still win?
- Change `GOLD` to `0x50ff90`. The beam, the sparks and the lamp all turn green, because they use the same name.

## What can go wrong

- **After Play again, the view flies over the hills.** `rig.snap()` is missing in `begin`: [the camera flies](../when-something-is-wrong.md#the-camera-flies-across-the-map).
- **The clock runs before you are ready.** The round begins as soon as the game is loaded. [Lesson 5](5-sound.md) puts a title screen in front of it.

Next, [you get in and drive](4-car.md).
