# Night Round 6: on your phone

At the end of this lesson the game runs on your phone, with a stick, two buttons, and a view that fits a screen held upright or sideways.

Go on in the `main.ts` of [lesson 5](5-sound.md).

## Open it on the phone

`npm run dev` prints an address behind **Network**. Your phone must be in the same Wi-Fi as the computer. Type the whole Network address, including the port, into the phone's browser. Local or `localhost` on the phone would point back to the phone itself. Use a network you trust.

You see the title, but you can't walk. A phone has no W key.

## A stick and two buttons

**In the import from** `fresnel-engine`**, replace the names:**

```ts file=examples/first-game/steps/10-phone.ts#names
AudioBus, CollisionWorld, EngineLoop, GameCameraRig, InputManager,
ParticleSystem, QualityManager, SeededRandom, TerrainSystem, TouchControls,
```

**Replace the two lines** `let keys` **and** `const getIn`:

```ts file=examples/first-game/steps/10-phone.ts#touch
// On a touch screen: a stick and two buttons. Drag anywhere else to look.
const tapCar = () => state === 'playing' && changeSeat();
const touch = new TouchControls([
  { id: 'car', label: 'Car', accent: true, onPress: tapCar },
  { id: 'run', label: 'Run', hold: true },
]);
function readControls(dt: number) {
  const pressed = input.poll(dt), { moveX, moveY, holds } = touch.state;
  pressed.moveX += moveX;
  pressed.moveY += moveY;
  pressed.boost ||= holds.run;
  return pressed;
}
let keys = readControls(0);
const getIn = touch.visible ? 'Tap Car to get in' : 'E: get in the car';
```

`TouchControls` shows itself only on a touch screen. `readControls` adds the stick to the keys, so the rest of the game sees one player and needn't ask what they use.

**Replace the first two lines of** `onRender`**, down to** `keys = input.poll(dt);`

```ts file=examples/first-game/steps/10-phone.ts#read
onRender(dt, alpha, frameMs) {
  keys = readControls(dt);
  quality.sample(frameMs); // the measured time from picture to picture
```

`frameMs` is how long a picture really took, averaged over the last few. `quality` comes further down, and asks for less when that is too much. [How a frame is made](../../guides/frame.md) tells why `dt` is the wrong number for that.

## The right words

A phone player can't press Shift, so the title should not say it. **Replace the three lines from** `const goal` **to** `card('Night Round'…)`:

```ts file=examples/first-game/steps/10-phone.ts#help
const goal = 'Six beacons stand on the hills. Light them all before dark.';
const help = touch.visible
  ? 'Left thumb: walk and drive\nRight thumb: look around'
  : 'W A S D: walk and drive · Shift: run · E: the car · Drag: look';
card('Night Round', `${goal}\n${help}`, 'Start');
```

## A view that fits

A phone held upright sees only a narrow strip of the world. A wider angle shows more of it. **In** `onRender`**, under** `const who…` add:

```ts file=examples/first-game/steps/10-phone.ts#upright
rig.baseFov = innerHeight > innerWidth ? 72 : 58; // wider when upright
```

## As fast as it can

**Put this above** `const rig`:

```ts file=examples/first-game/steps/10-phone.ts#quality
// Too slow for this machine? Then draw less.
const quality = new QualityManager({
  initial: pipeline.tier, maxTier: pipeline.tier, notifyInitial: false,
  onChange: (tier) => pipeline.setQuality(tier),
  canChange: () => state !== 'playing', // it takes a moment: not in play
});
```

The engine has five [tiers](../words.md#the-picture), from `phone` to `ultra`, and picks one when the game starts. `QualityManager` watches how long the pictures take. If they take too long, it asks for the next tier down. Changing the tier takes a moment, so `canChange` lets it happen only between two rounds.

**Put this above** `let time = 0;`

```ts file=examples/first-game/steps/10-phone.ts#prewarm
await pipeline.prewarm(); // get everything ready now, or it stutters later
```

A graphics card must prepare each new kind of thing before it can draw it. Without this line it does that when the thing first appears, and the game stutters: at the first spark, at the first bend with tire smoke. With it, everybody waits once, at the title.

![The car on an upright phone screen, with a stick on the left and the buttons Car and Run on the right](../../../examples/docs/pictures/night-round-phone.jpg)

## See it run

[Play the finished game](../../../examples/first-game/index.html?step=10), or compare with [the whole file](../../../examples/first-game/steps/10-phone.ts).

A test plays it at the size of a phone, upright and sideways, in Chromium on a computer. Nobody has measured yet how fast it runs on a real phone.

## Change it yourself

Give the phone a **Jump** button:

1. Add `{ id: 'jump', label: 'Jump', hold: true },` to the list of buttons.
2. In `readControls`, under the line with `holds.run`, add `pressed.jump ||= holds.jump;`

## What can go wrong

- **The phone can't open the address.** It is in another Wi-Fi or on mobile data, or the computer's firewall asks first. Allow Node there.
- **The phone doesn't use WebGPU.** The address on your Wi-Fi starts with `http`, and browsers give WebGPU only to pages with `https`. The game draws with WebGL 2 instead and looks much the same: [no WebGPU on the phone](../when-something-is-wrong.md#no-webgpu-on-the-phone).
- **It looks less sharp than on the computer.** The `phone` tier draws fewer pixels: [a blurry picture](../when-something-is-wrong.md#a-blurry-picture).

Next, [you put it online](7-online.md).
