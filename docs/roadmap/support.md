# Support matrix

The RC48 audit established this matrix. See the [RC120 review](nine-final.md) for remaining checks and the [release criteria](production-plan.md#90-stable-decision) for 9.0. **Checked** means the check runs on every push to `main` and every pull request. **By hand** means the command exists and someone has to run it. **Not measured** means nobody has yet. A [unit test](../../tests/supportMatrix.test.ts) keeps every command and file named here real.

The repository owner owns every row until it is given to someone else.

## Devices

No row here is verified on hardware. Software-rendered runs in CI say whether a page works, never how fast it is.

| Target | Goal | State |
|---|---|---|
| iPhone 15 Pro, Safari | 30 fps on `phone`, held for 15 minutes | Safari qualification pending. The [short Chrome run and startup reports](../../CHANGELOG.md#900-rc50) do not cover a sustained Safari session. |
| Midrange Android phone, Chrome | 30 fps on `phone`, held for 15 minutes | Not measured |
| Integrated-graphics laptop | 60 fps on `medium` | Not measured |
| Gaming laptop | 60 fps on `high` | Not measured |
| Any phone, layout and touch | Nothing hidden or overlapping, two thumbs | Checked: `npm run test:curbside:phone`, `npm run test:tether:phone` (second-thumb taps, turning, safe areas), `npm run test:curbside:screens` (every Curbside screen at seven sizes, no game behind it), `npm run test:curbside:touch` (at seven sizes a stick is under its thumb and at rest, buttons and pedals answer to their rims and beside them; random touches with lost releases leave nothing held), `npm run test:curbside:press` (presses that roll, last, land beside, are taken away or come in a slow frame, on the driving display at nine sizes and in eight menus), `npm run test:curbside:detail`, `npm run test:tour -- --phone`, by touch at a phone's size in Chromium. On a phone: not measured. |

### Measure a device

1. Open the game with `?fresneldev=1` ([Curbside](https://deeek.org/fresnel-engine/curbside-city/index.html?play=1&view=chase&fresneldev=1)). Add `&gputime` in Curbside for GPU time, on a browser that offers it. Play for 15 minutes, screen on.
2. Press **🐞 Debug** (or F3), then **📈 Save session**. A phone offers its share sheet, a computer downloads the file. Curbside needs no `fresneldev`: pause, **Settings**, **About**, then **Performance report → Copy** for the short version as text, or **Session file → Share or save**. That works from the Home Screen too, and says at which places the game ran slowly.
3. `npm run session -- fresnel-session-….json --fps=30 --minutes=15` prints the report and says whether it held.

The file holds the browser, GPU, screen size, page address, quality tier, timings and errors, in Curbside also where on the map slow frames came, how often each button was pressed or missed, and how the page sat on the glass (size, margins, scroll, opened from the Home Screen or not). One session covers every town you drive through. The copied text also has the game's state (position, health, weapon and such) and its recent messages, up to 80. Both stay on the device until you send them. If the tab was dropped, open the game again and save: the report includes the session that was cut short, up to its last half minute.

## Renderers and pages

| Claim | Check | Limits |
|---|---|---|
| Every page of the showcase starts, takes input and logs no error, on WebGPU and on WebGL 2 | Checked: `npm run test:smoke` | Software rendering at 640×360, about six seconds a page |
| There is a picture on the 3D canvas, not only a HUD | Checked: `npm run test:smoke`, and the check itself by `npm run test:scene` | Finds a flat canvas. For a wrong picture, see the next row. |
| Seventeen scenes look as approved: Render Lab, both hyper-foliage scenes, the seven Curbside maps by day and by night on `phone`, City and Northridge driven on `high` with what its passes write (motion, normals, roughness), TETHER, Bay and three Studio viewports, on both renderers | Checked: `npm run test:visual`, and the check itself by `npm run test:visual:self`, with [unit tests](../../tests/visualCompare.test.ts) of the comparison | Fixed views at 480 pixels, software rendering. The HUD is not in the pictures. [How to use it](#compare-pictures) |
| Standard materials stay lit while the sky re-bakes its environment, when a re-bake comes out as NaN, and when three's table for shiny surfaces never reaches the GPU. The page then says so. | Checked: `npm run test:lighting`, on both renderers, with [unit tests](../../tests/lightingGuard.test.ts) | The starter scene, with the faults made on purpose, in Chromium. Why an iPhone drew Curbside's streets black in 0.99.32 is not proven. |
| The games draw right in Safari | Not measured | No check in CI: on GitHub's Macs, Safari 27.2 lost the WebGPU device while Curbside loaded, on each of three machines, and the iPhone simulator has no WebGPU. |
| Curbside on `phone` draws at most 165 calls and 310k triangles, and compiles nothing in play | Checked: `scripts/bench.mjs`, eight scenes on both renderers, one of them in the middle of four street events, and the City at night without power, headlights on, on WebGL 2 | |
| Curbside on `high` compiles nothing in play, and builds no more shaders while loading than its budget | Checked: `scripts/bench.mjs`, City and Northridge, three scenes on both renderers, and the City at night without power on WebGPU | Counts, not seconds. How long a load takes needs a device |
| A shader reused for another instanced mesh is the one three.js would build for it | Checked: `scripts/bench.mjs` with `--query=instanceTwins=check`, City on both renderers, and [unit tests](../../tests/instanceTwins.test.ts) | `high`, the built game (minified), standing still. The other six maps were checked the same way by hand (`map=<name>&instanceTwins=check`), last after the world light became one function. Other games: open them with `?instanceTwins=check` and read the console |
| A shader built in pieces for the next town is the one three.js builds in one go | [Unit tests](../../tests/buildPieces.test.ts), and by hand `node scripts/travel-probe.mjs --route=city,sterling,palmera --own --query='buildPieces=check' --verbose`, on both renderers | `phone` |
| Old worlds leave memory | Checked by [the memory check](memory-check.md) on the built site | Chromium on WebGPU and WebGL 2. Checks retained objects and page memory. Real phones still need a long drive. |
| Northpass keeps the same budget on every road, and compiles nothing on the way | By hand: `npm run test:curbside:northpass -- --budget`, with `--webgpu` for the other renderer | `phone` tier, both ways past a stop every 40 m. A second mode looks at 26 views by day, night and in rain, and fails on a blank one. |
| Palmera keeps the same budget on every road, and with the police helicopter down in it, and compiles nothing on the way | Checked: `npm run test:curbside:palmera -- --events`, the helicopter alone. The drive along every road (`--budget`) and WebGPU (`--webgpu`) are run by hand | `phone` tier, both ways past a stop every 40 m. A second mode looks at 31 views by day, at sunset, at night and in rain, and fails on a blank one. |
| Curbside and TETHER come back after losing the renderer | Checked: `npm run test:curbside:phone`, `npm run test:tether:phone`. The decision has unit tests, [the engine's](../../tests/rendererRecovery.test.ts) and [Curbside's](../../tests/curbsideGpuRecovery.test.ts). | Curbside on WebGL 2 (from the title on WebGPU), TETHER on both. Curbside reloads into the same place, TETHER goes on without a reload. A second loss within 2.5 minutes asks the player instead. A page that loses the GPU while hidden waits until it is shown. The other pages only show the error. Never seen by a check on a phone. |
| TETHER on `phone` draws at most 200 calls and 310k triangles in Yard, Rift, Deepcut, Terminal and Railhead | Checked: `npm run test:tether:phone`, on both renderers | Bots at play at 393×700. The other arenas were measured by hand on a desktop card. |
| Every order on TETHER's tactical map, the first lesson, flying, a tank's gun and repairs work with fingers alone | Checked: `npm run test:tether:phone` | Chromium at four sizes from 320×568 up, on both renderers. Not on a phone. |
| A vehicle called in TETHER arrives where it can drive away, or isn't charged | Checked: [unit test](../../tests/tethered/landing.test.ts), from every spawn of every arena | |
| TETHER's shared server (`npm run tether:server`) starts, seats players, brings back one who dropped and limits floods | Checked: [unit tests](../../tests/tethered/landing.test.ts) and [the older ones](../../tests/tethered/phase5Netcode.test.ts) | In testing and hidden in the game: the client doesn't show everything. One player on one machine, never over a real network. |
| Bodies, joints, casts, sensors, water and the character do the same on the built-in solver and on Rapier, and repeat to the last bit, also through random orders and rollbacks | Checked: `npm test`, [one suite for both](../../tests/physicsWorld.test.ts). The [playground](physics-world.md) on both renderers: `npm run test:smoke` | Node on one kind of processor. Two browsers have not been compared. |
| A closed mesh breaks into closed pieces that add up to it, the same for the same seed; open ones are filled or replaced | Checked: `npm test`, [the pieces](../../tests/fracturePieces.test.ts) and [whole models](../../tests/fractureBroken.test.ts). The [page](fracture.md) on both renderers: `npm run test:smoke` | How long it takes on a phone has not been measured. |
| Fur is brushed where a ray meets the posed skin, rises again, grows from one coat into another, and has no step between its levels | Checked: `npm test`, [the coat](../../tests/fur.test.ts) and [the fox](../../tests/furFox.test.ts). The [page](fur.md) on both renderers: `npm run test:smoke` | Its speed on a real graphics chip, a phone's above all, has not been measured. |
| How fast and how exact the two physics solvers are | By hand: `npm run bench:physics` | One build machine, not a phone. [Figures](physics-world.md#the-comparison) |
| People find a way over a tiled floor exactly when there is one, walk round each other, see, hear, remember, hide and decide, and all of it repeats to the bit | Checked: `npm test`, [without a renderer](../../tests/navigation.test.ts) | One kind of processor. No page shows it yet. [Limits and cost](navigation.md) |
| Two players and a server agree on a drive through a gate and into a crate at 150 ms and 5 % loss, nothing hidden from a player reaches them, and bent, cut, repeated and hostile messages harm nobody | Checked: `npm test`, [the drive](../../tests/netAcceptance.test.ts), [the parts](../../tests/netReplication.test.ts) and [hostile and random games](../../tests/netHostile.test.ts) | In one process over a line in memory. Never over a real network, and no game uses it yet. What it costs is measured by hand: `npm run bench:replication`. [Limits](replication.md#not-there) |
| Animated people walk to a car, take its handle, get in and out, are pushed and find their balance, and no bone jumps from one frame to the next. Changes may be interrupted, saved and repeated to the bit at any moment, also with a carrier, reaches and pushes mixed at random at 30, 60 and 144 updates a second. | Checked: `npm test`, [without a renderer](../../tests/animation.test.ts). The [page](animation.md) on both renderers: `npm run test:smoke` | One kind of processor. A DMS body goes on from a save alike, not the same. [Limits and cost](animation.md#limits) |
| A model that comes in again keeps its pivots, points, materials and game settings through new shapes, renames, moved origins and scaling, and a build repeats only what changed | Checked: `npm test`, [the core](../../tests/modelImport.test.ts) with GLB files made in the test and four real ones, and [the command line](../../tests/modelCommand.test.ts) on a folder. By hand with files from Blender. | No page in Studio. KTX2 was not tried with a real encoder. [Limits](model-import.md#limits) |
| What traffic, people, police and DMS characters cost the processor, by system | By hand: `npm run bench:sim` | One build machine, nothing drawn. [Figures](simulation-cost.md) compare two versions, not phones. |
| Curbside, TETHER and Storm Rescue are whole apps: manifest, icons of the size they say, screenshots and iPhone tags. Stored side by side at one address, each starts without a network and draws, and none asks another server for anything | Checked: `npm run test:pwa` ([the checklist](../GUIDE.md#14-publish-a-game-that-plays-offline)) | Chromium on both renderers, after a restart of the browser. |
| An offline edition opens the newest downloaded release at the next launch, and a window that is already open keeps its own files. A first download that broke off goes on, a file the browser cleared is fetched again, and a full disk is said plainly | Checked: `npm run test:offline:update` and `npm run test:external` | Tiny releases around the real worker, and Storm Rescue with two releases, in Chromium. |
| Each game offers its installation the way this browser does it, until it is installed or dismissed. Its card covers no button, on a small iPhone or beside a notch | Checked: [unit tests](../../tests/installGame.test.ts), the card by `npm run test:pwa` | Browsers are told apart by the names they give themselves. The iPhone's window and notch are Chromium's imitation. |
| Curbside and TETHER play offline: driving, road editing and a match against bots | Checked: `npm run test:curbside:offline`, `npm run test:tether:offline` | Chromium: Curbside on WebGPU, TETHER on WebGL 2. |
| Curbside's places join by road without a loading screen | Checked: `npm run test:curbside:travel`, every road both ways, and [the hand-over's rules](../../tests/curbsideTravel.test.ts). With `--save` it earns something on the way that the next place must hold, and with `--turnback` it gives up half-way first. Every place must have the first one's picture quality; with `--quality=high` that is High, chosen in Settings, for two towns picked on the map. It also fails when a single step takes more than 5% of the work of building the next place | WebGPU, `phone` tier, software rendering; on WebGL 2 one road (`-- --backend=webgl`). A share, not milliseconds: how long a frame stands still takes a device. Never run on a phone. Where memory is short the old crossing remains: fog, then a load. |
| In the City the low sun, an oncoming car and a street lamp glare on the lens, and nothing does from behind a house, from a knocked-over lamp or in the view from above | Checked: `npm run test:curbside:flares` | `phone` tier, WebGL 2, software rendering. How bright they should be was approved from pictures. Not on a device. |
| The original Curbside updates to this one in place, offline too, with its saves | Checked: `npm run test:curbside:upgrade`, from the original 0.74.2 | Chromium, WebGPU. The original site is still the one in use. |
| A game built outside this repository, from the packed library, plays to the end on both renderers, plays offline, updates and rolls back with its checkpoint | Checked: `npm run test:external` ([what it does](external-game.md)) | Software rendering at 844×390. The game's own pilot sails it. Not on a device. |
| Low Key, Northridge, Test Lake, Port Sterling and Northpass: all three After Hours routes can be won and replayed. City, Low Key, Northridge and Test Lake: the landmark is in view at the start | Checked: `npm run test:curbside:regions`, `npm run test:curbside:landmarks` | WebGPU, `phone` tier. The check drives the first metres of a route, then is moved from gate to gate. |
| Curbside's traffic never drives through the barriers of a closed road, and turns round before them | Checked: [unit tests](../../tests/curbsideBarriers.test.ts), every map with a closed road, and again with every road out closed | A minute of simulated traffic at each barrier, nothing drawn |
| A game published from Studio as an installable app follows the same rules, with the same worker | Checked: `npm run test:studio-export`, [its manifest and files](../../tests/studioExport.test.ts) | Chromium, WebGPU. Not in the iPhone simulator, nor on a device. |
| Curbside's boats float on the sea that is drawn, stay in the water, and are there again after a save | Checked: unit tests for [hulls and harbours](../../tests/curbsideBoats.test.ts), [boats and their place](../../tests/curbsideBoatsPlace.test.ts) and [the water](../../tests/curbsideStormSea.test.ts) | By hand on both renderers: boarding from the pier, driving off, a storm, jumping off and climbing back. [What it costs](../benchmarks/CURBSIDE_SEA_REPORT.md) was measured on one card, before the bridges were rebuilt. Not on a phone. |
| The rails of Curbside's bridges hold everybody, on wheels and on foot. Only a car at 34 m/s or more that hits one steeply goes through | Checked: [unit tests](../../tests/curbsideCauseways.test.ts), on every bridge between towns | Simulated at 60 steps a second |
| Curbside's Lights Out can be won and tried again, and gives back the power, the hour and the van however it ends | The rules: [unit tests](../../tests/headlightsAndBlackout.test.ts), [the van, beams and darkness](../../tests/curbsideCarHeadlights.test.ts) | No renderer. [What it costs](../benchmarks/CURBSIDE_NIGHT_REPORT.md) was measured on one card, before the code was landed. Not on a phone. |
| Opened from an iPhone's Home Screen, each of the three games fills the screen, upright and turned, starts with its own picture and opens without a network | The logic by [unit tests](../../tests/homeScreen.test.ts). iOS itself by hand, in the simulator of an iPhone 16 with iOS 26: added with Share, opened upright and sideways, and again with the network off | Not on an iPhone. The simulator often takes the graphics away, so offline only Storm Rescue and TETHER got to their titles there; Curbside's page opened from its stored files and lost the graphics. No check in CI opens a Home Screen app. |
| Opened from an iPhone's Home Screen and turned, touches land on the button they were meant for | The logic by [unit tests](../../tests/homeScreen.test.ts): the page has iOS work out its place again after every turn and return | Not yet on the iPhone where it went wrong. The simulator with iOS 26 never showed the fault. |
| Sound starts on touch, and stops for pause and mute | Checked: `npm run test:curbside:sound` | Reads the signal, never listens. How it sounds, and any phone, need a person. |
| Sound stops in the background and comes back after it or a phone call | Checked: `npm run test:curbside:phone`, `npm run test:tether:phone` (background). The interruption itself is only in [unit tests](../../tests/audioInterruption.test.ts). | A real call on an iPhone has not been tried |
| Curbside's music is in key, evenly loud, unclipped and without gaps | Notes checked: [unit tests](../../tests/curbsideMusic.test.ts). Sound by hand: `npm run test:curbside:music` | Nobody has judged it by ear yet, and its cost on a phone is not measured |

Baseline for RC47, `phone` tier, software rendering: the busiest scene peaked at 140 draw calls and 301k triangles on WebGL 2, 137 and 278k on WebGPU. `high` idles at 214 calls and 1,377k triangles and has no budget.

### Compare pictures

```sh
npm run build:demo
npm run test:visual                                        # every scene on both renderers
npm run test:visual -- --only=curbside-city --backend=webgl
npm run test:visual -- --only=curbside-city --approve      # keep the new pictures
npm run test:visual:self                                   # does the check notice a fault?
```

The clock and `Math.random` are held from outside the page, then a fixed number of frames is played, so two runs draw the same moment. [scenes.mjs](../../scripts/visual/scenes.mjs) lists each scene's address, camera, hour and frame count. The comparison ignores grain, compression and edges that move by a pixel. It fails when more than 1.2% of the picture changed, or when most of one 12-pixel block did, which is how one missing object shows. Curbside's streets on `phone` may differ less, by 0.1% and 30% of a block: unchanged code has differed by up to 0.03% and 19.4%. Taking things out of those streets one at a time, the wider limits noticed all that covered 1,500 of the picture’s 129,600 pixels or more, nine in ten from 400 up, and few smaller ones; the narrower ones notice 85 of the 111 that got through. Thin things spread along a whole street, such as its kerb stones or awnings, can go unnoticed.

A failure leaves the approved picture, the new one and the difference side by side in `visual-diffs/`. If the change is meant, approve it and commit the pictures from `scripts/visual/approved/`. After a failure in CI there is no need to run it yourself: the run's `pictures` files hold the comparison and, as `.webp`, the new picture to copy there. Approve from `npm run build:demo`, which CI compares: small things in a street come out differently in Curbside's own build. Pictures that still match are left alone; `--approve=all` renews those too, for a scene that has drifted by small steps.

## Package

| Entry point | Standing | Check |
|---|---|---|
| `fresnel-engine`, `/webgpu`, `/urban`, `/vehicles`, `/characters`, `/combat`, `/stylized` | Supported, but for the few early names marked experimental in the [export list](../../scripts/api/api.json) | Checked: `npm run test:package` installs the packed library, imports every name as a value and as a type under NodeNext and Bundler, then bundles all entry points and runs the bundle in Node. The packed `fresnel` command publishes a game there, and Pit Kit builds. |
| `fresnel-engine/offline`, `/vite` | Supported. New in the 9.0 release candidates. Offline play and updates, and the Vite plugin for them (Node only). | Same check, and `npm run test:external` |
| `fresnel-engine/experimental` | Experimental: worlds, projects, Director, replication, weather, relays. Changes without notice. | Same check. |

A [unit test](../../tests/apiSurface.test.ts) fails when a supported export goes or changes kind without the [deprecation](compatibility.md#deprecating-an-export) it was promised. Changed parameters and members are not checked. Building a whole browser game outside this repository is [its own check](external-game.md).

## Studio

| Editor | Check |
|---|---|
| Home | Checked: `npm run test:studio:home` |
| [Projects](studio-project.md): work from all six editors in one, exported and opened in a clean browser, with a page killed during a save, two tabs, a missing part, a hostile file and a folder | Checked: `npm run test:studio-project`, and [which side wins](../../tests/studioProjectSync.test.ts) between a project and an editor. The folder is the browser's private one: the picker needs a person. |
| [Components, prefabs and variants](components.md): a shared vehicle and its police variant, nested prefabs, changes applied and reverted, undo across files, a page killed during a save, two tabs, a deleted prefab, a loop, components this Studio doesn't know, and a project in a second browser | Checked: `npm run test:studio-components`, on WebGPU at a computer's size and WebGL 2 at a phone's |
| [Published games](studio-publishing.md): the same bytes from Studio and the command line, a name that tries to break out of the page, play by touch, keyboard and gamepad, an installed game without a network and updated while it is open, a missing file, and an [extension](studio-extensions.md) installed and removed | Checked: `npm run test:studio-export` and [unit tests](../../tests/studioExport.test.ts). Driving on WebGL 2, walking on WebGPU. The gamepad is imitated. |
| [Missions](studio-missions.md): edited, exported, left and taken up again on foot, driven in a preview, changed since the checkpoint, without sound and with a gamepad | Checked: `npm run test:studio-missions`: exported games on WebGL 2, previews on WebGPU |
| [Teamwork](studio-teamwork.md): two versions of a project compared, merged and taken back, libraries installed, updated and rolled back, with a starting point that is wrong, a file one side deleted, renames, lists in another order, a damaged archive, names with HTML in them, another tab that saves meanwhile and 5,000 objects | Checked: `npm run test:studio-teamwork` at a computer's and a phone's size, on the command line and as a git merge driver, with [unit tests](../../tests/studioMerge.test.ts). Folders in Studio need a person, because the browser's picker does. |
| [Characters and models](studio-motion.md): a graph edited and reopened, a clip fitted, a bench sat on and then replaced, the published game played | Checked: `npm run test:studio-motion` at a computer's and a phone's size, with [unit tests](../../tests/studioMotion.test.ts) |
| [Behaviors](studio-behaviors.md): a prefab's gate changed in one place, a type error, a refused and an allowed version, a loop and a throw stopped and repaired while playing, and the published game | Checked: `npm run test:studio-behaviors` at both sizes. [Unit tests](../../tests/studioHostile.test.ts) try to leave the language, exhaust it, hide code in a scene, reuse a permission and break a save. It is a small interpreter in the page, no separate process. |
| [Stories](studio-stories.md): both ways through Beacon Pass from one save, a reload on each, a guide who waits, across a tile border | Checked: `npm run test:studio-stories` at both sizes, with [unit tests](../../tests/studioStories.test.ts) |
| [Guards](studio-guards.md): a patrol drawn, undone and kept over a reload, footsteps heard, both guards passed in Play and in the published game | Checked: `npm run test:studio-guards` at both sizes, with [unit tests](../../tests/studioGuards.test.ts) |
| [Last Light](studio-rescue-test.md): a finished project exported and played to its end by both routes, left and taken up again beyond a tile border | Checked: `npm run test:studio-rescue` at both sizes on WebGL 2, with [unit tests](../../tests/studioRescue.test.ts) |
| [Trees](studio-trees.md): a tree reshaped, saved, painted, undone, played and published | Checked: `npm run test:studio-trees` at both sizes, then with a storm and a mission through the forest. `npm run test:trees` checks the designer, the 30 kinds, and forests of 200 and 2,000 trees within a phone's budget and without shaders built in play. [Unit tests](../../tests/treeOutline.test.ts) compare outlines and colours of all kinds. How a forest looks, and its speed on a phone, need a person. |
| [Quick picking](studio-picking.md) on detailed models | Checked: [unit tests](../../tests/studioPicking.test.ts) against the ordinary ray, `npm run test:studio-snapping` in both editors, and `npm run test:studio-picking`, which keeps the index out of published games |
| [API reference](learning.md) and [tutorial](first-release.md): every export listed, every supported one with an example that runs, search at a phone's size, reading without a network under a subfolder, and the tutorial's commands from an empty folder to the finish line | Checked: `npm run test:learning`. The examples run in Chromium, most without a picture to judge. |
| [Documentation site](documentation.md): every page at 390 px without moving sideways and with controls of 44 px, six kinds of page at 320 px, sideways and on a computer in light and dark, menu, search, copy and wrap, a page without JavaScript, and three unopened pages without a network | Checked: `npm run test:docs`, in Chromium. [Unit tests](../../tests/docsSite.test.ts) compile the code on the pages and check every link and status |
| Scenes and materials | Checked: `npm run test:studio`, `npm run test:studio-recovery`, and by touch `npm run test:studio-signals` |
| Touch editing and interrupted work in Scenes and Worlds | Checked: `npm run test:studio-touch` |
| Worlds | Checked: `npm run test:studio-worlds`, `npm run test:studio-models`, `npm run test:studio-portability`, and by touch `npm run test:studio-authoring` |
| Curbside maps | Checked: `npm run test:curbside:studio`, `npm run test:curbside:campaign` |
| Director | Checked: `npm run test:director` |
| Music | Checked: `npm run test:studio-music` |

Reading and writing the files is checked by unit tests. So is that [crossing world tiles](../../tests/worldLaps.test.ts) gives back every geometry, material, texture and body on each lap, and that a [Director take](../../tests/directorPlayback.test.ts) looks the same at any frame rate. The browser checks run Chromium on WebGL 2, and WebGPU for Director and the campaign. Add `-- --webgpu` to a Scenes or Worlds check to run it on WebGPU by hand.

## Known

- TETHER has its own `id` in its manifest since 9.0.0-rc.66. It shared the root of the address with Curbside before, and Chrome and Edge kept only one of the two installed. Whoever installed TETHER earlier keeps it, and is offered it once more.

## Left to a person

CI draws in software and listens to nothing. These need a device, or ears:

- How the games sound, and whether sound comes back after a call, on a phone.
- Speed, heat and battery over 15 minutes: [measure a device](#measure-a-device).
- Installing to the home screen, and starting offline from there, on a real iPhone and on Android.
- Safari on anything. Every browser check here is Chromium.
- Bay's tour on `high`, which is too slow to draw in software: `FRESNEL_GPU=1 npm run test:tour`. CI runs it on `phone`.

## Saved files

Every version of every format has a file in [tests/fixtures/formats](../../tests/fixtures/formats), written by the release that introduced it. [One test](../../tests/savedFormats.test.ts) opens each, brings it up to date, writes it, reads it again, and tries a newer one. The last column has more. The [compatibility policy](compatibility.md#saved-files) says what a new version must do.

| Format | Version | A newer one | Tests |
|---|---|---|---|
| Game project, `fresnel-manifest-v1`, as a file, a folder or in this browser | 1 | Refused, as is one that needs a newer engine | [store](../../tests/gameProject.test.ts), [files](../../tests/projectArchive.test.ts), [editors](../../tests/projectPack.test.ts) |
| Entities and prefabs, `fresnel-entities-v1`, in a project | 1 | Refused, as is one with a newer component. Components have versions of their own. | [components](../../tests/components.test.ts) |
| Studio mission, in a project, and a player's checkpoint in it | 1 | Refused. A checkpoint is set aside when the mission or anything it is made of has changed, except for the wording of an objective in a [mission on its own](studio-missions.md). | [mission](../../tests/studioMission.test.ts) |
| Studio extension, `.studio.json`, and its settings in a project | 1 | Refused, and kept in the browser until it is removed. A project keeps the settings of an extension that isn't there. | [extensions](../../tests/studioExtension.test.ts) |
| Studio project, `fresnel-project-v2`: one scene and its models | 1, 2 | Refused | [project](../../tests/project.test.ts) |
| Material preset, `fresnel-material-v1` | 1 | Refused | [materials](../../tests/studioMaterials.test.ts) |
| World, `fresnel-world-v1`, in this browser | 1 | Refused, and nothing of it is touched | [worlds](../../tests/studioWorlds.test.ts) |
| World archive, `.fworld` | 1, 2 | Refused | [portability](../../tests/studioWorldPortability.test.ts) |
| Director campaign, `fresnel-director` | 1 | Refused | [publishing](../../tests/directorPublish.test.ts) |
| Curbside map, `curbside-map` | 1 | Refused | [workshop](../../tests/curbsideWorkshop.test.ts) |
| Curbside progress and shared wallet | 1 | Read. What isn't known is kept and written back. | [story](../../tests/storyLogic1to1.test.ts) |
| Curbside backup file, `curbside-profile` | 1 | Refused | [workshop](../../tests/curbsideWorkshop.test.ts) |
| Music score | 1 | Refused. A score says no version while it is 1. | [music](../../tests/studioMusic.test.ts) |
| TETHER maps, record, war, tuning and pilots | 1 | Maps are refused and stay stored. A record or a war that can't be read is set aside. | [maps](../../tests/tethered/mapio.test.ts), [record](../../tests/tethered/relay.test.ts) |
| `SaveStore`, for any game | Set by the game | Set aside, and picked up again by the version it belongs to | [rollback](../../tests/sessionReport.test.ts) |

An archive without models is still written as version 1, so older releases read it. A draft or save that can't be read is copied to `<key>.unreadable` or `<key>.corrupt` before anything is written over it, and Studio Home exports the drafts.

Not covered: physics snapshots, navigation tiles and the states of agents, senses, behaviour trees and animated characters. They are experimental, each says its version, and another one is refused, not brought up to date. So keep a game's own progress beside them.

Not covered either: Studio's scene drafts and prefab library, which keep the current scene format in IndexedDB. The browser refuses to open a newer database.

Curbside 0.99.29 and earlier showed the last map's packages and respect on the next one and wrote them into its save. Saves mixed that way stay as they are: nothing says which package came from where.

Until RC48 a `SaveStore` save from a newer version was replaced with a new game. An old version still running in someone's browser does that; updating it first is the only cure.
