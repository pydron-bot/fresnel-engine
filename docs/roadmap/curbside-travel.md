# Travelling between Curbside's places

Curbside's places are one country. The City, Port Sterling, Palmera, Low Key, Northridge and Northpass are joined by roads, and you drive from one to the next without stopping: same car, same speed, same song.

```text
City ———— Port Sterling
 |              |
Low Key ———— Palmera
 |
Northridge — Northpass
```

Test Lake stays on its own.

## On the road

- Signs at the start of each bridge say where it goes. The name of the town stands on the way in.
- Fog lies over the water and in the pass. It starts 140 m before the town's limit (`FOG_FROM`), stays clear around the car, and lifts as you come in on the other side.
- The place's name and the time of day show for six seconds at the edge of the picture. Nothing waits for them. A district's own name shows once you are out of the mist.
- These come with you: the car with its speed, damage, wear and dirt; health, armour, nitro, weapons and ammunition; the stars and the police cars behind you; the cars around you; the hour, the weather and the radio, which plays on; the camera; and whatever you are holding down. A short phrase in the key of the song marks the arrival.
- With a job, race or fare on, the fog turns you round as before.

From the menu a short drive at dusk covers the change.

## How it works

| Piece | File |
|---|---|
| Which places are joined, and by what road | [`travel/links.ts`](../../examples/curbside-city/travel/links.ts) |
| The stretch of road both places share: when to prepare, where to hand over, the fog | [`travel/stretch.ts`](../../examples/curbside-city/travel/stretch.ts) |
| The next place, built behind the one being played | [`travel/nextPlace.ts`](../../examples/curbside-city/travel/nextPlace.ts), [`standbyPage.ts`](../../examples/curbside-city/standbyPage.ts) |
| What goes over with the player | [`travel/carry.ts`](../../examples/curbside-city/travel/carry.ts) |
| Which place is begun, put aside, gone on with and let go | [`travel/placeAhead.ts`](../../examples/curbside-city/travel/placeAhead.ts), and where to: `roadAhead` in [`travel/stretch.ts`](../../examples/curbside-city/travel/stretch.ts) |
| The hand-over itself | [`main.ts`](../../examples/curbside-city/main.ts) `takeOver` |

**Getting ready.** The next map starts to load when the player is on the road to it, or in the street that leads straight onto that road (the last 320 m of it). Being near isn't enough: the City's seafront lies between two bridges, and an earlier rule (within 700 m) built one town after the other behind whoever drove along it, and threw each away. Where a road out stands alone (Northridge's two, Northpass's one) it starts from 500 m off, and the shaders from 200 m. It takes a second of driving that way, and in the street a place once begun stays until the player is on another road or its own lies behind them: Low Key's roads to the City and to Palmera begin 53 m apart, and one was thrown away for the other. In the street everything but the shaders is made ready; those can't be compiled in pieces and wait until the player is on the road itself. Whoever turns off keeps what is done (`rest`), at no cost per frame, and it is freed a little at a time once they are 620 m from every road out. With a job on, when the bridge turns them back anyway, nothing starts. It is a complete session of its own: its page (HUD, menus) is built outside the document, and its world is a second [`GamePipeline.fork`](../../src/webgpu/game/gamePipeline.ts) on the same renderer, which shares the GPU device, compiled pipelines, programs and any texture or geometry both maps draw. [`FramePacer`](../../src/core/framePacer.ts) hands out a few milliseconds after each frame, and a step that ran long is paid back by leaving the next frames alone. At most two pipelines compile at once. Then it rehearses: with the player where they will come in, at their hour and in their weather, it draws one triangle with each pipeline in view, a few per frame ([`firstDraws.ts`](../../src/webgpu/core/firstDraws.ts)), and then two whole frames, all unseen. Many drivers finish compiling only at a pipeline's first draw. It is ready then; what is out of view gets its first triangle in the time left before you cross. While it waits, its sky is lit again every ten seconds or so for the hour you would come in at, a step at a time, each after the GPU has finished the last.

**From the menu** nothing is played once the picture of the road covers the old town, so the next one gets ready as behind a loading screen (`NextPlace.alone`): one step after the other, a frame for the picture ten times a second, and every shader at once. The line under the name follows the steps, the shaders and the first draws. `node scripts/travel-probe.mjs --menu --route=city,palmera,lowkey,sterling --first=1 --bar=0.25` (`--backend=webgl` for the other renderer) says where the time of each went, and fails when a town took longer than the game's first start or the line stood still for a quarter of the wait.

**In small pieces.** Everything a map is made of (its city, ground, woods, plants, traffic, lights) is a generator that yields the name of each piece it has done ([`core/steps.ts`](../../src/core/steps.ts)). On a normal load it runs in one go. Behind a running map there is a rest wherever the frame's time is used up. Models and pictures that arrive wait their turn too. The boot's record keeps the longest pieces by name (`curbsideBootTimings` in the console, `longest pieces`). A new builder follows the same rule: no piece longer than a few milliseconds, and nothing another build could see half done. [A test](../../tests/curbsideBuildSteps.test.ts) builds two maps turn about and compares each with the same map built in one go, byte for byte.

**Watching it.** `npm run test:curbside:seafront` (after `npm run build:demo`) drives along the City's seafront and an inland stretch, and says for every long frame where its time went and what was being built behind it; it fails when a place is thrown away on the way, or still built once nobody is on the way to it. `node scripts/curbside-beach.mjs --map=city --cross=sterling` drives out of town and says how long the fog past the cut lasted. In a session report such a frame has the cause `built behind`, and the `next place` events say when a town was begun, put aside, ready or let go, and where.

**Handing over.** The last 250 m of a link's road runs the same way on both maps. Out there, between two frames, the running session stops, the prepared one gets the page and the canvas, and everything on the road moves by one offset: the cars in sight, which the next map takes in as they are, and the patches painted on the bridge. The old map is then freed a little each frame.

**If the next place isn't ready,** the road goes on: everything on it moves back 96 m (every car near the player, foremost first; one left where the player comes out drives elsewhere), which looks the same, for up to 100 s; after 4 s most of each frame goes to the next place. After that, or where memory is short, the crossing works as it did before 9.0: solid fog, and one map after the other. [`travel/room.ts`](../../examples/curbside-city/travel/room.ts) decides from the device's memory (where the browser gives it) and what the current map holds on the GPU.

**Steady in the towns.** The stutter "everywhere in Port Sterling" was the next town being built behind the one being played, thrown away and begun again: in 170 s of driving about without leaving, 0.102.2 began one 18 times and threw it away 17 times. 0.101.2 did the same. Three things changed:

- The next town is begun on the way to a bridge, not wherever a road out is near. Once begun, it isn't given up for another from the street, only on the other's own road, and it is kept for three minutes when they are far from every road out (`KEPT_FOR` in `travel/placeAhead.ts`).
- Its work is cut into small pieces, and what every town has alike (the street textures, the foam, the boats, the wind) is worked out once for all of them. The longest piece that isn't a shader took 289 ms on GitHub's machine, now 49 ms.
- A phone that can't hold the full picture tries it again ever more rarely (`relapseMs` in `MobileDetailBudget`), not every ten seconds.

Driving about inside each place for 130 to 170 s as a player does (stopping, turning, crashing, on foot, chased by the police), `phone` tier, the page's own time per frame. The three versions of a row ran on the same machine:

| WebGPU, by day, behind the car | Frames over 33 / 50 ms: 0.101.2 | 0.102.2 | Now | 99th percentile, 0.102.2 → now |
|---|---|---|---|---|
| Port Sterling | 232 / 64 | 268 / 84 | 41 / 6 | 51.9 → 28.8 ms |
| Port Sterling, from above | 225 / 61 | 220 / 72 | 25 / 4 | 49.3 → 26.7 ms |
| Port Sterling, night and rain | 533 / 158 | 446 / 150 | 76 / 9 | 74.3 → 36.4 ms |
| Port Sterling, WebGL 2 | 461 / 152 | 440 / 164 | 35 / 6 | 78.2 → 28.2 ms |
| Low Key | 255 / 59 | 246 / 47 | 15 / 1 | 48.0 → 25.7 ms |
| Palmera | 117 / 27 | 141 / 31 | 19 / 2 | 42.3 → 26.4 ms |
| Northpass | 228 / 78 | 217 / 76 | 73 / 7 | 57.7 → 35.3 ms |
| Northridge | 182 / 66 | 163 / 62 | 19 / 2 | 58.1 → 28.9 ms |
| The City's middle | 20 / 2 | 22 / 6 | 15 / 3 | 27.3 → 26.8 ms |
| Test Lake (no road out) | 6 / 0 | 7 / 0 | 3 / 1 | 22.2 → 22.0 ms |

Nothing was compiled in play in any run. These are the page's own milliseconds on a machine that draws in software; they say nothing about a phone's GPU.

Beginning later costs time in the fog past the cut where the next town used to have a long start. Straight out of town at 22 m/s on the same machine, 0.102.2 → now: the City to Port Sterling 0.7 → 7.2 s, Port Sterling to the City 16.9 → 5.3 s, Port Sterling to Palmera 21.2 → 11.6 s.

`npm run test:curbside:town` (after `npm run build:demo`) drives that way in Port Sterling, `--map=` in another place, and fails when a place is begun and thrown away, when anything is compiled in play, past 165 draws or 310,000 triangles, or when more than one frame in 200 takes over 50 ms.

## Add a link

Add it to `LINKS` in `travel/links.ts`:

```ts
{
  ends: [
    { map: 'sterling', end: 'palmera-end', road: { id: 'palmera-bridge', from: 'n41', via: [[390, -95], [560, -95], [610, -95]], at: [860, -95], style: 'causeway', width: 18, speed: 17 } },
    { map: 'palmera', end: 'sterling-end' },   // a road the map file already has
  ],
},
```

The two ends must point the same way: a road that leaves one map heading east has to enter the other heading east. Make the last 250 m of each straight, with one more point 50 m before that so the curve has settled. A road of the map that was shut because it led nowhere opens with `opens: ['its-id']` (Northridge's gorge bridge). On a map with hills (`terrain`), lay the last 300 m level in the map's land: past the map's edge too, the road is still there.

The place itself has to be there first ([Curbside's places](../curbside-places.md#add-a-place)). Then run:

```sh
npm test -- tests/curbsideTravel.test.ts
```

It checks the directions, the straights, and that causeways stay clear of the land. Signs, traffic, buoys, fog and the name on arrival come from the link. Animals keep off that stretch and no event starts near it. The map file stays as it was made, and so does what stands in its yards.

## Check it

```sh
npm run build:demo
npm run test:curbside:travel                                       # every link, both ways
npm run test:curbside:travel -- --backend=webgl
npm run test:curbside:travel -- --laps=5 --route=city,lowkey,city  # ten crossings: does anything grow?
npm run test:curbside:travel -- --old --route=city,lowkey          # one map after the other, to compare
npm run test:curbside:travel -- --query=view=chase --route=city,lowkey   # the same from behind the car
npm run test:curbside:travel -- --turnback=0.2,0.6                  # turn round twice on the way out, then go
npm run test:curbside:travel -- --stars=3 --route=lowkey,northridge # with the police behind you: they must come along
npm run test:curbside:travel -- --lose --route=city,lowkey         # lose the GPU after the crossing: play goes on there
npm run test:curbside:travel -- --own --share=0.05 --pieces=20     # is the building evenly divided, and what takes longest?
```

`--heap=DIR` with `--laps` writes a heap snapshot after the first and the last lap, for finding what grew. The probe holds the throttle, keeps the car in its lane and fails if a leg stops, goes through solid fog, loses the car, its speed or the held key, or if the camera leaves the car for even one frame. It also says what the car was hit by, and how far along the next place was in the longest time without a new picture.

The probe draws in software, so its times say whether the work is well divided, not how a phone or a PC feels. Travel hasn't been measured on a phone yet. The longest time without a new picture, on GitHub's machines at 256 × 144, `phone` tier:

| | On the way there | Going over |
|---|---|---|
| Before (`--old`), City and Low Key | none | 12.6 and 13.6 s |
| By road, City and Low Key, ten crossings | 0.5 to 1.0 s | 0.3 to 0.7 s |
| By road, all six roads, WebGPU | 0.8 to 1.6 s | 0.5 to 0.7 s |
| By road, all six roads, WebGL 2 | 0.4 to 1.7 s | 0.4 to 1.2 s |

By road nothing was compiled in play, and after ten crossings the GPU held exactly what it held after two (155 MB); the page's own memory went from 99 to 106 MB.

On WebGL 2, drivers with `KHR_parallel_shader_compile` compile beside the page; the software renderer has no such driver, so that case hasn't been seen either.
