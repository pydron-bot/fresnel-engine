# Night Round 5: sound

At the end of this lesson the wind blows, the engine hums, a beacon that lights up plays three notes, and a title screen greets you.

Go on in the `main.ts` of [lesson 4](4-car.md). There are no sound files to load: the engine's `AudioBus` makes every sound itself, while you play.

## Why a title screen

A browser stays silent until somebody taps the page or presses a key. So a game needs a moment when that surely happens. A **Start** button is that moment.

**In the import from** `fresnel-engine`**, replace the names:**

```ts file=examples/first-game/steps/9-sound.ts#names
AudioBus, CollisionWorld, EngineLoop, GameCameraRig, InputManager,
ParticleSystem, SeededRandom, TerrainSystem,
```

**Replace the two lines** `let state` **and** `let left`:

```ts file=examples/first-game/steps/9-sound.ts#state
let state: 'title' | 'playing' | 'won' | 'lost' = 'title';
let left = EVENING;
const audio = new AudioBus();
function tune(...notes: number[]): void {
  for (const [i, note] of notes.entries())
    setTimeout(() => audio.playChime(note), i * 140);
}
```

The game has a fourth state now, `title`, and starts in it. Nothing else has to change for that: the walker moves only while the state is `playing`.

`playChime` knows eight notes, 0 to 7, and none of them clashes with another. `tune` plays some in a row, one every 140 milliseconds.

**In** `begin`**, put these first:**

```ts file=examples/first-game/steps/9-sound.ts#begin
// Browsers allow sound only after a tap or a key. This is one.
if (!audio.isEnabled) audio.toggle();
tune(0, 2);
```

`begin` runs when somebody presses the button, so here the browser agrees.

**Under** `element('go').onclick = begin;` show the title:

```ts file=examples/first-game/steps/9-sound.ts#title
const goal = 'Six beacons stand on the hills. Light them all before dark.';
const help = 'W A S D: walk and drive · Shift: run · E: the car · Drag: look';
card('Night Round', `${goal}\n${help}`, 'Start');
```

## A sound for everything that counts

A hard bump. **Replace the line** `if (hit && Math.abs(car.speed) > 2)…`:

```ts file=examples/first-game/steps/9-sound.ts#bump
if (hit && Math.abs(car.speed) > 2) {
  rig.addShake(0.5);
  audio.playImpact();
}
```

A beacon. **In the loop over the beacons, replace the two lines that light one:**

```ts file=examples/first-game/steps/9-sound.ts#light
beacon.lit = true;
beacon.beam.color.set(GOLD);
tune(1, 3, 5);
```

The end. Replace the whole block from `if (lit === 6)` through the closing brace of `else if (left <= 0)`. Keep the `},` that ends `onFixedUpdate`. Only the two tunes are new:

```ts file=examples/first-game/steps/9-sound.ts#end
if (lit === 6) {
  state = 'won';
  tune(0, 2, 3, 5, 7, 5, 7);
  const spare = `And ${Math.ceil(left)} seconds of light to spare.`;
  card('All six burn', spare, 'Play again');
} else if (left <= 0) {
  state = 'lost';
  tune(4, 2, 0);
  const text = `${lit} of 6 beacons burn. The trail leads past them all.`;
  card('It is dark', text, 'Play again');
}
```

The wind and the engine never stop, so they hear about every picture. **In** `onRender`**, put this above** `walker.interpolate(alpha);`

```ts file=examples/first-game/steps/9-sound.ts#hear
audio.update(0.6, car.speed, driving); // the wind, and the engine
if (state !== 'playing') rig.yaw += dt * 0.06; // look around slowly
```

The engine sound follows the speed of the car, and is silent while you walk. The second line turns the camera slowly behind the title.

## See it run

[Play step 9](../../../examples/first-game/index.html?step=9), or compare with [the whole file](../../../examples/first-game/steps/9-sound.ts).

## Change it yourself

- Write your own tune for winning: change the numbers in `tune(0, 2, 3, 5, 7, 5, 7)`.
- Let the notes follow faster: `i * 90` in place of `i * 140`.

For real songs there is [the music editor](../../roadmap/studio-music.md) in Studio.

## What can go wrong

- **No sound at all.** You switched it on before anybody tapped, or the phone is muted: [no sound](../when-something-is-wrong.md#no-sound).
- **Every second round is silent.** `toggle` switches the sound on, and the next time off. The `if (!audio.isEnabled)` before it matters.

A test checks that the sound starts with the button and keeps running. Nobody has listened to this game yet, so trust your own ears.

Next, [you play it on your phone](6-phone.md).
