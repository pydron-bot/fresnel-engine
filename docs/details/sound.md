# Effects and 3D sound · integration notes

[Current guide](../guides/sound.md) · [Developer Guide](../GUIDE.md)

The longer examples below come from the original Developer Guide. Some use variables from a running game or describe earlier releases. Start with the current guide for a complete, checked example.

## 8. Audio

> **7.0 Split Note:** `AudioBus`, `ProceduralMusicEngine`, and `MusicDirector` stay in core; `CarEngineAudio` moved to **`fresnel-engine/vehicles`** and `FormantVoice` moved to **`fresnel-engine/stylized`** in 7.0. See [`docs/SPLIT_7_0.md`](.././SPLIT_7_0.md).

Browsers start Web Audio only inside a user gesture. Create or resume the audio context in a click or key handler.

```ts
const sfx = new AudioBus();
const music = new MusicDirector({ boss: BOSS_THEME });
playButton.addEventListener('click', () => {
  sfx.toggle(); // Web Audio starts only inside a user gesture
  music.enable(); // ditto
});
sfx.playImpact(0.6);
music.updateAdaptive(simTime, daylight01); // picks title/day/night/tension moods; crossfades with hysteresis
music.reportCombat(simTime); // repeated combat escalates to a 'tension' mood
music.setMuffled(true); // low-pass, e.g. music heard through a wall
music.setLayer('drums', chased); // one layer on or off from game state; safe every frame (toggleLayer flips it)

const ctx = music.audioContext;
const out = music.outputNode;
if (ctx && out) {
  const voice = new FormantVoice(ctx, out);
  voice.say(0, { pitch: 145, tract: 1.05, breath: 0.3, grit: 0.2 }, 'effort', 0.6);
}
```

**`AudioBus`** synthesizes ambient wind, an engine hum (`update(wind, speed, driving)`), impacts, chimes and weapon
sounds (`playWeaponSfx(kind)`). It uses no audio files.
`setVolume(v)` (6.19, 0–2, 1 as before) sets its master level, voices a game mixes into `output` included. Both
`AudioBus` and `MusicDirector` suspend their context while the page is hidden (`suspendWhenHidden`, 6.19) and resume
it when it's shown, if sound is on. It also brings sound back after a phone call or Siri (Safari's `interrupted`
state), and tries again on the next touch when the browser refuses. Use it for any context you make yourself. [`docs/archive/engine/AUDIO_REVIEW.md`](../archive/engine/AUDIO_REVIEW.md) reviewed the whole audio stack and
listed what was next; the mixer, sample playback, voice limits and [3D sound](sound.md#3d-sound) have come since.

**`MusicDirector`** plays moods (`MusicDef`) through `ProceduralMusicEngine`:

- **Selection:** it picks a mood by `use` (`'title' | 'day' | 'night' | 'tension'`), crossfades between moods, and
  escalates to `tension` after repeated `reportCombat` calls.
- **Control:** `holdMood(id)` / `releaseHold()` pin a mood; `toggleLayer(layer)` mutes a stem.
- **Scheduling:** the scheduler does not burst after main-thread stalls.

Moods are game data. Exo Genesis and Sign Off keep theirs in `examples/<game>/musicPresets.ts`. A minimal
chord-based mood:

```ts
/** A chord-driven mood. Required fields: name, use, swell, release, pad, padTone, brightness, bass, bells, bellTone, pulse, air, echo, space, level. */
export const BOSS_THEME: MusicDef = {
  name: 'Reactor Core',
  use: 'tension',
  chords: [
    { notes: 'D3 A3 D4 F4', bass: 'D2', bells: 'D5 F5 A5' },
    { notes: 'Bb2 F3 Bb3 D4', bass: 'Bb1', bells: 'D5 F5 Bb5' },
  ],
  order: 'cycle',
  chordMin: 3.7,
  chordMax: 3.7,
  swell: 1.6,
  release: 2,
  pad: 0.5,
  padTone: 'strings',
  brightness: 0.55,
  bass: 0.4,
  bells: 0.2,
  bellTone: 'metal',
  pulse: 0,
  drums: 0.8,
  drumTracks: [
    { sound: 'kick', steps: 'x... x... x.x. ....', level: 0.9 },
    { sound: 'snare', steps: '.... x... .... x..o', level: 0.7 },
    { sound: 'hat', steps: 'x.o. x.o. x.o. x.xx', level: 0.35 },
  ],
  air: 0.1,
  echo: 0.28,
  space: 0.32,
  level: 0.8,
};
```

The notation:

- **Notes:** scientific pitch (`C4`, `F#3`, `Bb2`); see `parseNotes` and `noteMidi`.
- **Drum steps:** `x` is a hit, `o` a ghost hit, `.` or `-` a rest, and spaces and `|` are ignored (`parseSteps`).
- **Drum sounds:** the 15 synthesized drums are listed in `DRUMS`, and a kit rendered in script (`punch`, `snap`, `conga`, `timbale` and others) in `KIT_DRUMS`.
- **Melodies:** a note name starts a note, `-` holds it, and `.` rests (`parsePhrase`).
- **Written scores:** use `score` sections of `bars` (`MusicBar`) instead of `chords`. Each bar names its `chord`,
  `bass`, `melody` and `bells` by note. [Storm Rescue's score](../../external/storm-rescue/src/music.ts) is written this way.
  `song()` makes the bars from chord names, scale degrees and patterns;
  [Curbside's music](../roadmap/curbside-music.md#writing-a-piece) shows a sheet.

**`AdaptiveScore`** follows a game with one piece at a time: `play(piece)` changes on a bar line (and at the same bar for
another version of the same theme), `setTension(0…1)` brings the piece's `overlays` in and out, and
`sting((key, bpm) => piece)` lands on the next beat in key. Call `step()` several times a second; raise `lookahead`
before a long stall. **`Mixer`** gives it a channel:

```ts
const mixer = new Mixer(context, context.destination, { channels: { music: 0.8, effects: 1 } });
const score = new AdaptiveScore(context, mixer.channel('music'), { engine: { lite: phone, maxVoices: phone ? 40 : undefined } });
score.play(THEMES.harbour.day);
setInterval(() => score.step(), 60);
mixer.duck('music', 0.5, 2); // room for a two second line
```

`measureLoudness`, `measureSpectrum` and `guessKeys` measure a rendered buffer (LUFS, true peak, balance, key).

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

### 3D sound

*Experimental.* **`SoundKit`** plays recordings from a pack, and **`SoundSpace`** under it puts each one where it comes
from. You hear the side, the distance and the height. A wall between dulls a sound, and it opens up again without a
click. A siren that drives past falls in pitch.

```ts
const kit = new SoundKit({ siren: { near: 14, far: 230 }, horn: { near: 9, far: 120 }, sea: {} }, Math.random, {
  voices: 24, // sounds at once; the least audible goes first
  walls: { blocked: (ax, ay, az, bx, by, bz) => city.blocks(ax, ay, az, bx, by, bz, ['building'], 2.5) },
});
const coast = new WideSound([12, 32, 60], [0.16, 0.1, 0.05]); // looks for the sea this far out, m
const siren = { x: 0, z: 0, vx: 0, vz: 0 };
function eachFrame(dt: number) {
  Object.assign(kit.ear, camera);
  kit.step(context, output, dt); // null, null, 0 while paused or muted: everything fades out
  siren.x = car.x;
  siren.z = car.z;
  siren.vx = car.vx; // m/s; its pitch falls as it passes
  siren.vz = car.vz;
  kit.loop(car.id, 'siren', siren); // for as long as you call it
  coast.look(kit.ear, isSea, kit.options.walls ?? null);
  kit.wide('sea', 'sea', coast);
  kit.space?.room(0.2 * kit.space.enclosed); // a small echo between walls
}
```

`car` here is a `VehicleState`, the arcade car of `stepVehicle`. A `VehicleActor` keeps the same things elsewhere: its place
is `car.position.x` and `car.position.z`, and its speed over the ground is `Math.sin(car.yaw) * car.speed` along x and
`Math.cos(car.yaw) * car.speed` along z.

- **The listener** is `kit.ear`. Its direction is what is "ahead" on the screen, so what you see on the right is heard
  on the right. For a chase camera use the player's place and the camera's direction. `ease` (seconds) keeps the sound
  from swinging with a camera that shakes; `behind` makes sounds at your back a little duller.
- **Walls** are any test you like. `CollisionWorld.blocks` makes no objects. Two lines are tested a frame, however many
  sounds play, plus up to four for new ones.
- **Voices.** When all are taken, a louder sound takes the voice of the least audible one. A loop that lost its voice
  keeps its place in the recording and comes back when there is room. Sounds without a place (your own steps, the rain,
  a beep) are not placed, muffled or counted.
- **Whole sides.** `WideSound` is for a coast, a river or a road: `look` samples a field round you, or `begin`, `add`
  and `end` take a list. It costs two voices.
- **Echo** is two short delays by default. `echo: { hall: 1.5 }` makes a real hall, which costs more.
- **`kit.plain = true`** leaves only left, right, louder and quieter: the setting for people who don't want the rest.
- **`binaural: true`** places sounds round the head for headphones (HRTF). It costs several times as much a voice: never
  on phones. Low notes lose their side in it, so place an engine with `binaural: false`.

Sounds a game makes itself go into a place of their own. `space` is `kit.space`, or a `SoundSpace` you made:

```ts
const hum = context.createOscillator();
const placed = space.place({ x: 10, z: -4, loop: true, near: 5, far: 60 });
// null: too far to hear, or louder sounds have all the voices
if (placed) hum.connect(placed.input);
hum.start();
placed?.move(12, NaN, -4); // every frame while it moves. NaN: at the ear's height
```

- **`place` returns a `PlacedSound`**, or null when no voice is free. `keep(time)` says when a source ends. After the
  last of them the voice is free. A loop has `release(seconds)`.
- **`space.wide(sound)`** is the coast for noise you make yourself: a `WidePlace` with two `inputs`, which want two
  different noises. `new WeatherSound(context, output, 1, space.wide(wind).inputs)` gives the wind a side, and
  `thunder(distance, undefined, placed)` puts a strike where it hit.
- **`law`** replaces how sides and distances are heard. It is a `SoundLaw`, like the engine's own `locate`. TETHER's
  shots carry across the whole arena; Storm Rescue takes only the side and works out the loudness itself.
- **Small rooms.** `walls.ends` and `walls.beside` say how close to a wall people stand. Smaller numbers suit corridors.
- **A hall that tells distance.** `echo: { hall: 1.15, each: true }` gives every sound its own share of the hall: what
  the `law` writes into `echo`.

Walk through it on the [3D sound page](https://deeek.org/fresnel-engine/features/sound-space/index.html). `npm run
test:sound-space` renders it in Chromium and measures sides, pitch, walls, clicks and the voice limit.

### Voices and noise

**`FormantVoice`** generates vocal sounds without samples: a glottal buzz shaped by three formant filters. Each
`say(slot, profileOrId, kind, intensity)` call interrupts only the previous sound in the same slot. Named voices,
such as Sign Off's in `examples/signoff/voices.ts`, are passed as the fourth constructor argument, as a record of
`VoiceProfile` (`pitch`, `tract`, `breath`, `grit`).

For sounds of your own, build Web Audio nodes on the same context. `getNoiseBuffer(ctx)` returns one second of white
noise, shared by everything on that context: the start of most wind, water and engine sounds.
