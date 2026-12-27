# Storm Rescue

You have the lifeboat at Skarv. It is dusk, the forecast was wrong, and people are out in it. Five to ten minutes, one choice, two endings.

It is also a test. Storm Rescue is built the way anyone else would build a game on [Fresnel Engine](../../README.md): its own project, the published package, documented exports only. `npm run test:external` in the engine repository copies this folder somewhere else, installs the packed engine and plays it, on every change.

## Play

The engine isn't on npm yet, so pack it first, in the engine repository:

```sh
npm ci && npm run build && npm pack --ignore-scripts     # writes fresnel-engine-<version>.tgz
```

Then here, or in a copy of this folder anywhere else:

```sh
npm install <path to>/fresnel-engine-<version>.tgz
npm run dev
```

| | Keyboard | Touch | Gamepad |
|---|---|---|---|
| Steer | A D or ← → | Left thumb | Left stick |
| Ahead, astern | W S or ↑ ↓ | Pedals | RT, LT |
| Full power | Shift or Space | Slide to the flash pedal | A |
| Look round | Drag | Drag | Right stick |
| Skip a line | E or Enter | Tap the radio | X |
| Pause | Esc or P | Pause button | Start |

Come alongside slowly to take someone aboard. Rocks cost hull, and a bare hull costs speed. The lifeboat never sinks: at the worst you go back to the last checkpoint.

Address options: `?tier=phone|medium|high|ultra`, `?backend=webgl`, `?governor=0` to keep full resolution however slow it gets, `?pilot` to watch it sail itself, `?waterPro=0` for the plain sea.

On high and ultra with WebGPU the sea has short waves from a wind spectrum, whitecaps and clear shallows ([Open water](../../docs/roadmap/open-water.md), still experimental). All other levels, and WebGL 2, have the plain `StormSea`. The boat rides the same swell on both.

## Where things are

| | |
|---|---|
| `src/main.ts` | Starts everything: files, renderer, first frame, loop |
| `src/game.ts` | Ties story, boat, world, people, sound and screens together |
| `src/story.ts`, `src/script.ts` | What happens, and every line spoken. No graphics, so tests can run it |
| `src/layout.ts` | The chart: island, shoals, harbour, where people wait |
| `src/handling.ts`, `src/boat.ts` | The boat's physics, then its looks |
| `src/world.ts`, `src/life.ts`, `src/effects.ts` | Sea, weather, island, lights, animals, spray |
| `src/flares.ts` | The glare of the low sun, the lighthouse and the lamps |
| `src/gulls.ts` | How the gulls fly, sit and take shelter. No graphics, so tests can watch them |
| `src/actors.ts`, `src/people.ts` | Who is who, the village, and drawing everybody |
| `src/boarding.ts`, `src/crew.ts`, `src/deck.ts` | How people climb aboard, sit down and step ashore, and what there is to hold on to. No graphics |
| `src/music.ts`, `src/sound.ts` | The score and everything else you hear, each from its own side. No audio files |
| `src/save.ts` | Settings and checkpoints |
| `src/pilot.ts` | Sails the game for tests |

Start with `script.ts` to change the words, `layout.ts` to move things, `handling.ts` for the boat and `music.ts` for the tunes.

## Models

`npm run models` rebuilds `public/models/` with Blender 4 from [`blender/build.py`](blender/build.py), and `npm run people` rebuilds the three bodies with the engine's humanoid. The results are checked in, so neither is needed to build the game. All art here was made for this game. The icon is [`scripts/icon.svg`](scripts/icon.svg), with [`scripts/icon-maskable.svg`](scripts/icon-maskable.svg) for phones that cut their own shape. The pictures in `public/screenshots/` are only for the browser's install dialog.

## Publish

```sh
npm run build     # typechecks, then writes dist/
npm run preview
```

Upload `dist/` to any static host with HTTPS. After the first visit the game starts without a network, and the title screen says how much it has stored. **Install** there opens the browser's dialog or shows the steps. Never change `id`, `start_url` or `scope` in `vite.config.ts`, nor the address: players would have two games. A game of your own needs an `id` of its own, too.

For a new release, raise `version` in `package.json`, build and upload over the old files. Players keep playing the release they have; the new one starts the next time they open the game. To roll back, upload the old build again.

If the shape of a save changes, raise `SAVE_VERSION` in `src/save.ts` and carry the old one over in `migrate`. A build that finds a newer save sets it aside and picks up its own, so rolling back never costs a checkpoint.
