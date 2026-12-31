# Fresnel Engine Developer Guide

[Read the guides and run the examples](https://deeek.org/fresnel-engine/docs/index.html) or start with [Night Round](start/first-game/1-ground.md). The familiar headings below keep existing bookmarks working. Each links to the current guide. Longer code and integration notes stay beside it.

[Help](start/help.md) · [Troubleshooting](start/when-something-is-wrong.md) · [Moving between candidates](reference/release-candidates.md) · [Compiled examples](../tests/docs/)

## Contents

1. [Setup](#1-setup)
2. [Rendering (WebGPU-first)](#2-rendering-webgpu-first)
   1. [Backends and fallback](#21-backends-and-fallback) · 2. [`GamePipeline`](#22-gamepipeline) ·
   3. [Quality tiers](#23-quality-tiers) · 4. [`GameSky`](#24-gamesky) ·
   5. [Node materials vs classic materials](#25-node-materials-vs-classic-materials) ·
   6. [Shader features (`shaderfx`)](#26-shader-features-shaderfx) · 7. [Custom post effects](#27-custom-post-effects) ·
   8. [GPU limits: 16 samplers, 8 vertex buffers](#28-gpu-limits-16-samplers-8-vertex-buffers) ·
   9. [The TSL library](#29-the-tsl-library-fresnel-enginewebgpu)
3. [Core runtime](#3-core-runtime) (input: [§3.5](#35-input-actioninput-virtualcontroller-inputmanager-touchcontrols))
4. [World and environment](#4-world-and-environment)
5. [Physics, actors and combat](#5-physics-actors-and-combat)
6. [AI](#6-ai)
7. [Assets and animation](#7-assets-and-animation)
8. [Audio](#8-audio)
9. [UI and tools](#9-ui-and-tools)
10. [Reference games (recipes)](#10-reference-games-recipes)
11. [Performance and verification](#11-performance-and-verification)
12. [Migrating from 4.x / 5.0](#12-migrating-from-4x--50)
13. [6.1–6.10 Systems Reference (Core vs. Kits)](#13-61610-systems-reference-core-vs-kits)

---

## 1. Setup

[Get the engine](start/get-the-engine.md)

### 1.1 Install

[Get the engine](start/get-the-engine.md) · [Detailed notes](details/get-the-engine.md)

### 1.2 Working in this repository

[Get the engine](start/get-the-engine.md) · [Detailed notes](details/get-the-engine.md)

### 1.3 A minimal game

[Night Round 1: sky and ground](start/first-game/1-ground.md) · [Detailed notes](details/night-round-1.md)

### 1.4 Publish a game that plays offline

[Install and play offline](guides/offline.md) · [Detailed notes](details/offline.md)

## 2. Rendering (WebGPU-first)

[The renderer](guides/renderer.md)

### 2.1 Backends and fallback

[The renderer](guides/renderer.md) · [Detailed notes](details/renderer.md)

### 2.2 `GamePipeline`

[The renderer](guides/renderer.md) · [Detailed notes](details/renderer.md)

### 2.3 Quality tiers

[Quality settings](reference/quality.md) · [Detailed notes](details/quality.md)

### 2.4 `GameSky`

[Sky and clouds](guides/sky.md) · [Detailed notes](details/sky.md)

#### Night sky objects, eclipses and contrails (6.19)

[Sky and clouds](guides/sky.md) · [Detailed notes](details/sky.md)

### 2.5 Node materials vs classic materials

[The renderer](guides/renderer.md) · [Detailed notes](details/renderer.md)

### 2.6 Shader features (`shaderfx`)

[The renderer](guides/renderer.md) · [Detailed notes](details/renderer.md)

### 2.7 Custom post effects

[Write a screen effect](guides/post-effects.md) · [Detailed notes](details/post-effects.md)

### 2.8 GPU limits: 16 samplers, 8 vertex buffers

[The renderer](guides/renderer.md) · [Detailed notes](details/renderer.md)

### 2.9 The TSL library (`fresnel-engine/webgpu`)

[Rendering modules](WEBGPU_MODULES.md) · [Detailed notes](details/rendering-modules.md)

## 3. Core runtime

[How a frame is made](guides/frame.md)

### 3.1 `EngineLoop` and render interpolation

[How a frame is made](guides/frame.md) · [Detailed notes](details/frame.md)

### 3.2 `GameWorld` (ECS)

[Components in code](guides/components-code.md) · [Detailed notes](details/components-code.md)

### 3.3 `SceneManager`

[How a frame is made](guides/frame.md) · [Detailed notes](details/frame.md)

### 3.4 `EventBus`, `SaveStore`, `SeededRandom`

[Save and reopen progress](guides/save.md) · [Detailed notes](details/save.md)

### 3.5 Input: `ActionInput`, `VirtualController`, `InputManager`, `TouchControls`

[Input and touch](guides/input.md) · [Detailed notes](details/input.md)

#### The virtual-controller system (`src/input`)

[Input and touch](guides/input.md) · [Detailed notes](details/input.md)

### 3.6 `GameCameraRig`

[Follow a character with a camera](guides/cameras.md) · [Detailed notes](details/cameras.md)

## 4. World and environment

[Ground and plants](guides/ground.md)

### 4.1 Terrain, water, wind, foliage, weather

[Ground and plants](guides/ground.md) · [Detailed notes](details/ground.md)

#### An open sea and a boat

[Open water](roadmap/open-water.md) · [Detailed notes](details/open-water.md)

### 4.2 Cities

[Buildings from rules](roadmap/buildings.md) · [Detailed notes](details/buildings.md)

#### Hills under a flat game

[Ground and plants](guides/ground.md) · [Detailed notes](details/ground.md)

### 4.3 Wildlife

[Flocks](roadmap/flocks.md) · [Detailed notes](details/flocks.md)

### 4.4 Particles, decals, sprites

[Explosions, fire and particles](guides/particles.md) · [Detailed notes](details/particles.md)

## 5. Physics, actors and combat

[Walls, rays and triggers](guides/walls-rays-triggers.md)

### 5.1 `CollisionWorld`

[Walls, rays and triggers](guides/walls-rays-triggers.md) · [Detailed notes](details/walls-rays-triggers.md)

### 5.2 Actors

[Bring in your character](guides/character.md) · [Detailed notes](details/character.md)

### 5.3 Arcade vehicle physics and hybrid traffic

[Which vehicle to use](guides/vehicles.md) · [Detailed notes](details/vehicles.md)

### 5.4 Combat

[Weapons and health](guides/combat.md) · [Detailed notes](details/combat.md)

### 5.5 `PhysicsWorld`: rigid bodies in 3D

[Rigid bodies and joints](roadmap/physics-world.md) · [Detailed notes](details/rigid-bodies.md)

## 6. AI

[Traffic and crowds](guides/traffic.md)

### 6.1 Roads, traffic and crowds

[Traffic and crowds](guides/traffic.md) · [Detailed notes](details/traffic.md)

### 6.2 Autopilot, flow fields, steering

[Traffic and crowds](guides/traffic.md) · [Detailed notes](details/traffic.md)

### 6.3 Unexpected events: `EventDirector`

[Traffic and crowds](guides/traffic.md) · [Detailed notes](details/traffic.md)

#### Cars' headlights

[Which vehicle to use](guides/vehicles.md) · [Detailed notes](details/vehicles.md)

### 6.3 Navigation mesh, senses and behaviour trees

[Finding the way, and senses](roadmap/navigation.md)

### 6.4 Animated people

[Animation](roadmap/animation.md) · [Detailed notes](details/animation.md)

### 6.5 Several players

[Several players: the parts](roadmap/replication.md)

### 6.6 Flocks of birds and shoals of fish

[Flocks](roadmap/flocks.md)

### 6.7 Faces that move

[Lively faces](roadmap/faces.md)

### 6.8 Ropes and cables

[Ropes and cables](roadmap/ropes.md)

### 6.9 Cloth

[Cloth](roadmap/cloth.md)

### 6.9 A road between two places

`RoadPlaces`, `RoadLine` and `RibbonView` (`fresnel-engine/experimental`) let one drive from one town to the next in one scene, without a
loading screen. The next town is built beside the game while one drives to it.

```ts
import { RibbonView, RoadLine, RoadPlaces, roadSpot } from 'fresnel-engine/experimental';

const line = new RoadLine([{ x: 500, z: 0 }, { x: 2000, z: 400, y: 20 }, { x: 4000, z: 0 }], { before: 300, after: 300 });
const spot = line.at(1200, 3.5, roadSpot()); // 1200 m along, 3.5 m to the right: where, which way, how steep

const places = new RoadPlaces([
  { id: 'harbor', x: 0, y: 0, z: 0, reach: 480 }, // its own zero, and how far it goes from there
  { id: 'lake', x: 4500, y: 0, z: 0, reach: 330 },
], { sight: 650 }, (place) => void buildTown(place.id).then((seconds) => places.done(place.id, seconds)), (place) => dropTown(place.id));

if (places.update(spot.x, spot.y, spot.z, speed)) {
  // The scene counts from another place now. Move what stays in it, and tell the road.
  camera.position.add(places.shift as THREE.Vector3);
  ribbon.count(places.zero);
}
if (places.late) brake(); // it ought to be seen, and isn't there yet
```

A town begins to be built `sight + speed × seconds to build × 1.6` before it is reached. Two places must be at least twice the sight
apart, or both could be seen at once: `RoadPlaces` says so when it is made.

`RibbonView` draws the road in pieces, finer close by. You write each piece into buffers that are made once; nothing is allocated on the
way. For the cars, `HighwayTraffic` has roads with `open: true`, where people come in at the start, and `onEnd` for whoever leaves.

Page: `examples/features/world-roads/`. What it takes to do this in a whole game: [A real road between places](roadmap/world-roads.md).

## 7. Assets and animation

[Load your own model](guides/models.md)

### 7.1 `AssetLibrary`, animation, viewmodels

[Load your own model](guides/models.md) · [Detailed notes](details/models.md)

### 7.2 Vehicle GLBs and character batches

[Which vehicle to use](guides/vehicles.md) · [Detailed notes](details/vehicles.md)

## 8. Audio

[Effects and 3D sound](guides/sound.md) · [Adaptive music](guides/adaptive-music.md) · [Detailed notes](details/sound.md)

### A desk for sound

**`Mixer`** is a mixing desk. Channels can gather in groups and groups in groups. Every one has a volume, a side, mute,
solo and a rack for effects, and can send a part of itself to other groups. Try it on the page
[Sound studio](https://deeek.org/fresnel-engine/features/sound-studio/index.html).

```ts
const mixer = new Mixer(context, context.destination, {
  channels: { score: { into: 'music' }, radio: { into: 'music' }, engine: 1, rain: 0.6 },
  groups: { music: 0.8 },
});
sound.connect(mixer.channel('engine'));

// Less of what drones, and a band that steps back only while there is too much of it.
mixer.rackOf('engine').add(new Equalizer(context, [
  { kind: 'low cut', hz: 45, slope: 24 },
  { kind: 'bell', hz: 320, gain: -5 },
  { kind: 'bell', hz: 2400, follow: { above: -24, most: 6 } },
]));
// The music makes room for the engine, and comes back.
mixer.rackOf('music').add(new Compressor(context, { threshold: -30, ratio: 4, release: 0.35, side: mixer.tap('engine') }));
// The whole mix, louder but never over -1 dB.
mixer.rack.add(new Limiter(context, { gain: 4, ceiling: -1 }));
```

| Effect | What for |
| --- | --- |
| `Equalizer` | Up to eight bands: `bell`, `low shelf`, `high shelf`, `low cut`, `high cut` (12, 24 or 48 dB an octave) and `notch`. `follow` makes a bell or a shelf step back by itself. |
| `Compressor` | Evens out loud and quiet. `side` listens to another sound, `mix` leaves some of it as it was, `ahead` sees peaks coming. |
| `Gate`, `Expander` | Hiss and rumble between the sounds: gone, or quieter. |
| `Limiter` | Nothing gets over its ceiling, between the samples either. The sound comes about 4 ms later. |
| `TransientShaper` | Sharper or softer strokes, longer or drier ones. |
| `ThreeBands` | Low, middle and high compressed each by itself, for a whole mix. |
| `Reverb` | A room: made in code from its length and brightness, or from a recording (`impulse`). |
| `Delay` | Echoes, by seconds or in `beats` of the music's `bpm`, on one side or from side to side. |
| `Chorus`, `Flanger`, `Phaser`, `Tremolo` | What sways: thicker, a jet passing over, wandering notches, louder and quieter or from side to side. |
| `Drive`, `Tape`, `Crusher` | Dirt: warm to broken, a worn tape machine, an old game. |
| `PitchShift` | Higher or lower at the same speed, up to two octaves. |
| `StereoWidth`, `Sweep` | Narrower or wider with the lows in the middle; a filter that moves. |

A rack takes them in any order: `add(effect, place)`, `move`, `turn(effect, false)`, `remove`. What is off isn't in the
chain and costs nothing. Every change is a short crossfade, and every knob (`equalizer.band(1, { gain: -3 })`,
`compressor.set({ ratio: 6 })`) glides, so nothing clicks. Anything with an `input`, an `output` and `dispose()` fits in
beside them.

For a room that many sounds share, give a group a `Reverb` with `mix: 1` and send to it:
`mixer.setSend('engine', 'hall', 0.3)`. That costs one reverb, not one a sound.

**`SoundDesk`** has the whole desk as data (`desk.state` is plain JSON) and moves it while the game runs:

```ts
const desk = new SoundDesk(mixer, {
  strips: { engine: { rack: [{ id: 'tone', effect: 'sweep', settings: { hz: 4000 } }] } },
}, {
  // Snapshots say only what is different. What they leave out stays.
  menu: { strips: { music: { volume: 0.5, rack: SOUND_CHAINS.nextRoom }, engine: { volume: 0 } } },
  tunnel: { strips: { engine: { rack: SOUND_CHAINS.tunnel }, rain: { volume: 0 } } },
}, phone ? 'low' : 'high');

desk.go('tunnel', 0.8); // softly, in 0.8 s; desk.go('') comes back
desk.follow('engine/tone/hz', () => car.speed, [[0, 900], [50, 9000]]); // m/s to Hz
desk.play('music/volume', [[0, 0.8], [2, 0.2], [6, 0.8]]); // a curve over time
function eachFrame(dt: number) {
  desk.step(dt);
}
```

`SOUND_CHAINS` has `telephone`, `radio`, `megaphone`, `underWater`, `tunnel` and `nextRoom` ready. `EFFECTS` lists every
effect with its knobs, their ends and units, for an editor. On `'low'` no more than two reverbs run at once, whatever the
desk asks for, and rooms are shorter.

**`SoundMeter`** listens at one point. Call `read()` once a frame for level, peak, true peak, loudness (LUFS) and width,
and `readSpectrum()` for a picture. `measureSoundCost((context) => new Limiter(context))` says what share of a processor
core an effect takes on this device.

**Recipe: a mix that isn't mud**

1. Give each kind of sound a channel, and what belongs together a group.
2. Cut the lows of everything that isn't a bass, a drum or an engine: `low cut` at 100 to 200 Hz.
3. Where two sounds are in each other's way, take 3 to 5 dB off one of them there (often 200 to 500 Hz) rather than
   turning the other up.
4. Let the music step back for what matters now, with `side` or with `mixer.duck`.
5. Watch `integrated` on a meter at `mixer.output` over a minute of play. About -16 LUFS suits a phone's loudspeaker,
   about -23 a living room.

`Gate`, `Expander`, `Limiter`, `TransientShaper`, `Flanger`, `Crusher`, `PitchShift` and a compressor with `side` or `ahead` run in an `AudioWorklet`, which
browsers have only on `https` pages and `localhost`. Elsewhere, and until their code is loaded, sound goes past them
unchanged; `await effect.ready` tells which. The other effects are the browser's own nodes.

### A place that lives by ear

`LivingSound` (`fresnel-engine/experimental`) fills a `SoundSpace` with what is there: animals, foliage, roofs that rain falls on, a town
far off. You say where they are; the hour, the warmth, the wind and the rain say what is heard. All of it is made in code.

```ts
import { SoundSpace } from 'fresnel-engine';
import { LivingSound } from 'fresnel-engine/experimental';

const space = new SoundSpace(audio, out), living = new LivingSound(space, { voices: phone ? 6 : 12, seed: 7 });
living.place.add('blackbird', 24, 7, -12);
living.place.add('treeFrog', 9, 0.4, 5);
living.addFoliage('pine', -26, -6, 9); // broadleaf, grass, reeds
living.addRoof('tin', 14, 24, 3); // leaves, water; 'ground' without a place goes along with the ear
living.addTown(0, -900);
await living.prepare(); // while loading, or each sound is made when it is first heard

Object.assign(living.state, { hour: 5.4, sunrise: 6, sunset: 20, warmth: 14, wind: 3, rain: 0 }); // each frame
living.step(dt);
space.frame(dt);

living.place.disturb(x, z, 40); // a shot: all within 40 m fall silent for a while
living.umbrella(true);
```

Birds wake one after the other, from 48 minutes before sunrise. Crickets chirp by the warmth (Dolbear's law) and not at all below 9 °C.
Frogs answer the one beside them. Whoever runs is noticed from afar, whoever walks only close by; the nearest animals start again last.
Gusts travel with the wind, so each tree speaks when they reach it. Page: `examples/features/living-sound/`.
### A mix that listens

With a hundred sounds in a street, the one that matters drowns. `ListeningMix` (`fresnel-engine/experimental`) is told how loud each
really is, in decibels, and how much it matters. It keeps a window on that, as the ear does, gives the voices of a `SoundSpace` to
what is heard best, and makes room for what one should notice.

```ts
import { SoundSpace } from 'fresnel-engine';
import { Ears, ListeningMix, OutletStage, SoundRing } from 'fresnel-engine/experimental';

const last = new OutletStage(audio, audio.destination, 'headphones'); // or 'phone', 'speakers'
const ears = new Ears(audio, last.input), space = new SoundSpace(audio, ears.input, { voices: 30, loops: 30 });
const mix = new ListeningMix(space, { voices: 26, outlet: 'headphones' }), ring = new SoundRing();
mix.onLoud = (level, at) => ears.hit(level, at);

const fan = mix.add({ buffer: hum, x: 8, y: 3, z: 0, loud: 57, loop: true });
const phone = mix.add({ buffer: bell, x: -7, z: 14, loud: 63, loop: true, matters: 0.85, about: 'phone' });
mix.add({ buffer: boom, x: 30, z: 5, loud: 146, far: 900, matters: 1, about: 'blast' });

mix.step(dt); // each frame, once the ear is written
ears.step(dt);
space.frame(dt);
ring.draw(mix.signs());
```

`loud` is what a meter would show `near` meters away (default 3): 40 a quiet room, 60 talk, 75 a car going by, 95 a siren, 130 and more a
blast. How loud the file was made doesn't matter. From `matters` 0.6 on the others step back, by 15 dB at most.

- **A blast** comes as late as sound needs to arrive. The rest steps back just before it, and comes back over some seconds.
- **`Ears`**: from 116 dB on they ring and the world is dull for a while. `ears.ringing = 0` turns the ringing off: offer that, some
  people have it all the time. `ears.place = 'water'`, `'helmet'` or `'car'` is how it sounds in there; what is inside with you goes to
  `ears.inside`.
- **`OutletStage`** makes the mix for what it is heard with. For a phone it takes out the lowest notes and puts in their overtones.
- **`SoundRing`** shows from where a sound comes, for those who don't hear it.

Page: `examples/features/listening-mix/`.

### 3D sound

[Effects and 3D sound](guides/sound.md) · [Detailed notes](details/sound.md)

### Voices and noise

[Effects and 3D sound](guides/sound.md) · [Detailed notes](details/sound.md)

## 9. UI and tools

[Debug and measure](guides/measure.md) · [Menus](guides/menus.md) · [Detailed notes](details/measure.md)

## 10. Reference games (recipes)

[Which editor changes what](studio/which-editor.md) · [Detailed notes](details/which-editor.md)

## 11. Performance and verification

[Test your game](guides/test-game.md)

### 11.1 Verifying a game

[Test your game](guides/test-game.md) · [Detailed notes](details/test-game.md)

### 11.2 Where the frame time goes

[Phones, speed and hitches](guides/phones.md) · [Detailed notes](details/phones.md)

### 11.3 Hitches: frame probe, prewarm and benchmark mode

[Phones, speed and hitches](guides/phones.md) · [Detailed notes](details/phones.md)

### 11.4 Occlusion culling (WebGPU, 6.16; pooled, terrain and grass in 7.2)

[Phones, speed and hitches](guides/phones.md) · [Detailed notes](details/phones.md)

### 11.5 View culling of instanced batches (6.17)

[Phones, speed and hitches](guides/phones.md) · [Detailed notes](details/phones.md)

### 11.6 Uniform uploads (6.17.1)

[Phones, speed and hitches](guides/phones.md) · [Detailed notes](details/phones.md)

### 11.7 Textures the lighting depends on

[Phones, speed and hitches](guides/phones.md) · [Detailed notes](details/phones.md)

## 12. Migrating from 4.x / 5.0

[Moving from 6.x](MIGRATION_7_0.md) · [Detailed notes](details/moving-from-6.md)

## 13. 6.1–6.10 Systems Reference (Core vs. Kits)

[Import paths and what is promised](reference/import-paths.md)

### 13.1 AgX Colour Grade, `toneMapNode` and Threshold Bloom (`core`)

[The renderer](guides/renderer.md) · [Detailed notes](details/renderer.md)

### 13.2 Background Settings Apply (`core`)

[Quality settings](reference/quality.md) · [Detailed notes](details/quality.md)

### 13.3 Neon Reflections on Wet Roads (`fresnel-engine/urban`)

[Buildings from rules](roadmap/buildings.md) · [Detailed notes](details/buildings.md)

### 13.4 Water Systems and Map Water (`core`)

[Open water](roadmap/open-water.md) · [Detailed notes](details/open-water.md)

### 13.5 Humanoid Rig and People LODs (`kit:characters`)

[Bring in your character](guides/character.md) · [Detailed notes](details/character.md)

#### Hands and feet on things that move

[Bring in your character](guides/character.md) · [Detailed notes](details/character.md)

### 13.6 Active Ragdolls and `RagdollBudgetPool` (`kit:characters`)

[Bring in your character](guides/character.md) · [Detailed notes](details/character.md)

### 13.7 Input Layer: Steer Shaping, Handling Tuning, 1P and Chase Look (`core` + `kit:vehicles`)

[Input and touch](guides/input.md) · [Detailed notes](details/input.md)

### 13.8 UI Kit and HUD Screens (`core` + `kit:urban`)

[Put a score on the screen](guides/hud.md) · [Detailed notes](details/hud.md)

### 13.9 Story State Machines (`core`)

[Components in code](guides/components-code.md) · [Detailed notes](details/components-code.md)

### 13.10 Tier-Sized Pools (`core` + `kit:urban`)

[Phones, speed and hitches](guides/phones.md) · [Detailed notes](details/phones.md)

### 13.11 `EffectsSystem`, Late Layer and `CurbsideFx` (`core` + game VFX)

[Explosions, fire and particles](guides/particles.md) · [Detailed notes](details/particles.md)

### 13.12 Asset-Credits Rules and `bench:ci` Budgets (`core`)

[Test your game](guides/test-game.md) · [Detailed notes](details/test-game.md)

### 13.13 Island Builders (`examples/curbside-city/island/`)

[Add a place](curbside-places.md) · [Detailed notes](details/curbside-places.md)

### 13.14 `MapCityBuilder` Skip Options and `PropInstancer` `modelPaints` (`kit:urban`)

[Buildings from rules](roadmap/buildings.md) · [Detailed notes](details/buildings.md)
