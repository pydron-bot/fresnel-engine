# Changelog

## 9.0.0-rc.131

### Shorter stops, and what each quality level looks like

**Curbside City 0.124.0**
- The short stops on the way to the next town and at the first touch are shorter. What ran in them is made ready earlier, in smaller pieces, or beside the page: the sound behind the title, Palmera's signs four at a time, the next town's sky while you still drive, pictures unpacked outside the game's own time. [Each one with its numbers](docs/roadmap/last-hitches.md), measured on a desktop computer; an iPhone wasn't there to try.
- Pictures unpacked ahead are let go of once the graphics card has them, so that this costs no memory: 17 to 25 MB of them are held on the way to Port Sterling and back, where keeping them would take 369 MB.

**The feature pages**
- Every page has pictures of all five quality levels side by side, with the processor's time, triangles, memory and shaders of each, on the [features page](https://deeek.org/fresnel-engine/features/index.html). The graphics card's times are measured again and follow: see the timer below.
- The glints of street lamps on a wet road are no longer cut off at an edge. Roofs of reed are mended with reed.

**The card's time**
- `GpuTimer` counts only the time the graphics card worked. three r188 gives the time from a frame's first pass to its last, so a card waiting for the processor looked busy: a page that takes it 1 ms could read 20 to 489. New with rc.130, and the automatic quality (`GpuBudgetGovernor`) listened to it: with a busy processor it could lower the picture for nothing.

**For your own game**
- `pictureLoader()` loads a picture without the page standing still while it is unpacked: one of 2048 pixels held it for 113 to 137 ms, and now for 3. With `{ once: true }` the unpacked copy goes as soon as the card has its own. Older browsers get them the old way.
- `EnvironmentBake.ahead()` makes the shaders of the sky's reflections before they are needed, and `AudioBus.dispose()` ends its loops on a context that goes on.
- Shaders prepared ahead (`GamePipeline.prewarm` and the sky's light) no longer use up a picture that is drawn only once: the clouds of three's own `SkyMesh` stayed away after it.
- `dressPerson`: the hem of a long pleated skirt no longer shows notches when walking, running or turning.
- High and Ultra copy the picture for the glow again. Reading it without the copy, new in rc.130, cost the card more than the copy it saved (0.14 ms).

## 9.0.0-rc.130

### Fire inside the smoke, and a clock that works again

**Curbside City 0.123.1**
- Ultra: a burning car shows flames inside its smoke, where there was a gray box. The smoke of a blast clears by itself, and fire burns at its own speed at every frame rate.

**What a frame costs**
- The time of the graphics card is measured again. Since rc.114 `GamePipeline` and the quality comparison of the feature pages had no numbers for it, so a game that leaves its quality to the engine judged by whole frames alone.
- High and Ultra no longer copy the whole picture for effects that aren't on screen. An effect of your own says with `sceneColorNeeded: false` that it doesn't read the picture, and `EffectsSystem` takes `depthBuffer: true` for effects that sort themselves by depth.
- Counting what is sent to the card failed in silence since rc.114, at every texture of every frame: 0.5 ms a frame in Curbside and 3.6 ms in TETHER on the Phone level, 1.5 and 4.3 ms on High, on the computer that measured it. It counts again, and those times are gone.
- `quarterAo`: contact shadows worked out at a quarter of the size, 1.65 ms less on a Quadro P1000 at 1080p. Off until you turn it on.

**For your own game**
- `estimateTextureBytes(texture)`: the bytes a texture takes on the graphics card, with mipmaps, cube faces, layers and compressed blocks.
- `dressPerson` works out finished clothes about four times as fast on High, and holds them out of bodies whose numbers are packed, as many glTF files have them. `legsToHem` keeps a runner's heels inside a long skirt.

## 9.0.0-rc.129

### In and out like people do

**Curbside City 0.123.0**
- Getting out of a car follows a filmed motion now: one leg out, the head ducked under the roof, up, the other leg, and a walk away from the door before it shuts. Nobody is held up: with the stick or while aiming it all goes more than three times as fast. Pressing E again at once goes straight back into the seat.
- Vans, pickups and police trucks are climbed into and out of, with a foot on the step, a hand on the wheel and one on the roof's edge. Their cabins are really open, with a step in the doorway.
- `scripts/motion/exit-low-car.ts` and `board-van.ts` make these motions from measurements: no shoe slides, and no arm spins when it reaches overhead.
- When the game can't be loaded, a card says so and offers to load it again.

### New to try on their own pages

- [Real strand hair](https://deeek.org/fresnel-engine/features/strand-hair/index.html): 160 moving guides lead about 10,000 fine strands, 2,900 on a phone. `fresnel-engine/experimental` → `strandHair`. A first trial. One haircut of the people study in this repository (`examples/studio-person`) wears it with `?hair=new`.
- [Skin and things with more than one material](https://deeek.org/fresnel-engine/features/skin-materials/index.html): `applySkinDetail` gives skin, cloth and leather in one model their own pores and weave by painted weights, `applyDeepPropRelief` gives rigid things real depth. `scripts/lathe/skin_bake.py` bakes the weights for carved models.
- [A measured body](https://deeek.org/fresnel-engine/features/measured-body/index.html): the falling bodies of the physics on a skeleton and a build measured from Meta's Momentum Human Rig (Apache 2.0). A trial, not a part of the engine yet.
- Clothes for a finished person: `dressPerson` puts jackets, an open wool coat and a pleated skirt on a moving body and keeps them out of it.

**To try in the games, off everywhere else**
- TETHER with `?next=1`: layered materials in the arena, the engine's effects, and a film camera at the end of a match.
- Storm Rescue with `?next=1`: spray along the shore, ropes, a torn sail on the wreck.
- Curbside with `?sharedShaders=1`: one set of ground and sky shaders for all towns.

### When graphics fail

- The feature pages, the night drive and Curbside say so when the computer takes the graphics away, also while they are still loading.
- Browsers whose WebGL 2 can't draw into float pictures get a plain sentence in place of a black page (`hasWebGL2FloatRenderTarget`).

- A failed start of Curbside shows its card also over the mist of a crossing, and the night drive falls silent when its picture stops.

**For your own game**
- `AnimLibrary` takes clips whose keys are evenly spaced as they are. Curbside's set for the player is built in a third of the time.

**Carved models**
- The dock worker's hands have the color of his own skin.

## 9.0.0-rc.128

### Ultra without the long hold

**Curbside City 0.122.3**
- Choosing Ultra for the first time held the picture for 22 seconds on a strong laptop. Three causes are gone: the new level was warmed up twice in a row, the pictures of its explosions were loaded again, and everything waited for the volumetric fire. The fire is now made ready beside the game. Until then fires look as they do on the other levels.
- The diagnostics name a change of quality, with what it spent its time on, where they used to say "shader build".

**For your own game**
- `FireVolumeOptions.compileAtOnce`: how many of the volume's programs are compiled at a time. 1 or 2 leave room for a running game.
- `EffectsSystem.compileAhead()`: what an extra that came late draws with is compiled before it is first seen.
- `SfxFlipbookLayer.takeAtlases()`: hands the loaded pictures on to the layer of another quality level.

**Memory test**
- Computers that say they have 8 GB or more are filled up to 6 GB. It used to end at 2 GB.

### Play as the dock worker

**To try, off everywhere else:** [Port Sterling as the dock worker](https://deeek.org/fresnel-engine/curbside-city/index.html?map=sterling&visit=1&me=worker)
- The worker carved from our own drawings is the player. He walks, runs, aims, falls and gets into cars with the game's own moves, and his face stays alive: angry while he aims, scared when he is hit or badly hurt.

**Carved models**
- `scripts/lathe/ours.py` gives a carved person the engine's 18 bones in place of Bloodlathe's 65, and keeps the bones of the face. `moves.ts` then adds the engine's 26 standard moves, made for the length of these legs and arms. Foot placement, hands on a wheel and falls work without further files.
- `face.py` knows four more looks, laughing, winking, sad and scared, and the angry and worried ones are far stronger. A smile that was drawn into the face is taken out where it doesn't belong.
- Each hand has five small bones now. Hands rest half open in place of two fists.
- `make.py`: a person from drawings to a file for the game in one line. It stops at the first mistake and leaves no step out quietly.
- `backdrop.py`: puts a drawing on another backdrop where the figure's own colors lean to the old one. It picks strong blue, strong red or dark green by what Bloodlathe would cut away. Nothing has to be drawn again.
- `flat.py`: gives whales and dolphins a real tail fin from a drawing of its own. It moves with the tail and costs no extra draw call.
- The dock worker on the trial page is made anew with these tools: one beard, whole brows, smooth skin.
- Studio: **Inspect → Dress** puts hats, glasses, packs and tools on a person, poses the hands, and saves and publishes it all with the game.
- `animal-face.py`: dogs and cats blink, listen, pant, yawn, sniff and growl, over every way they move.
- `match.py` bends the drawings of a face until they agree and paints it again: no second end of a brow, no ghost of a hairline, smooth skin without dents.
- `check.py` lays a carved model over its drawings from all eight sides and marks what differs: ghosts of a hairline, sleeves cut short, a broken crown.
- `drawings.py` also finds a picture from above that was not drawn from straight above. Such a picture can't be laid on, and the top of the head stays patchy.
- `soles.py` measures how each move stands on the ground.
- `stages.mjs` makes two lighter stages of a carved model: about 6,000 triangles for the middle distance, and a flat card for far away. No game picks them by itself yet. Pictures at 2, 8 and 25 meters: `docs/lathe/stages/`.

**Dressing people and putting things in their hands** (first part, [the plan](docs/roadmap/dress-and-hold.md))
- `Wardrobe` in `fresnel-engine/characters`: hats, glasses, a pack or a belt go to their place on the body, scaled to the person. Things go into a hand, and the fingers close as far as the thing is thick. A lantern hangs straight down however the arm turns. What is put down stays where it is in the world.
- Six ways to hold a hand: relaxed, open, fist, hold, pinch and point.

**Studio**
- A guard can wear a model of your own. Pick a GLB with a standing and a walking move under **Guard figure**. Studio measures its stride, so the boots keep pace with the ground, and the downloaded game carries the model along. Guide: `docs/roadmap/guard-figures/`.

## 9.0.0-rc.127

### A whole road on Palmera's Skyway

**Curbside City 0.122.2**
- Where the Skyway leaves the land for the long bridge, its road had a hole and the sea showed through. The road is paint without depth of its own, and for about 40 meters nothing solid lay beneath it, so the sea, drawn later, covered it. The bridge now has a floor under the road from end to end. A test walks every meter of it.

## 9.0.0-rc.126

### Your first game in ten minutes

**Studio**
- A plain scene can be a whole game now. **Add object** offers a collectible (coin, apple, key or a model of your own), a gate that opens once enough are found, and a goal with your own message. Play again starts from zero.
- A gate never asks for more than the scene holds, a model is picked up where you see it, and guards walk round a closed gate.
- The first visit is easier: **New project** comes first, a new project opens on open ground, and the first tree is a small pine that all copies share.
- New objects land on a free spot, never on the player's start. A sound point is a small loudspeaker, seen only while editing.
- A guard's state and route are hidden in a published game unless the maker switches them on.
- Guide with twelve phone pictures and the finished project to take apart: `docs/studio/first-game.md`.

**Carved models**
- The dock worker, his dog and the cannon on the Port Sterling trial page have no dark lines along their seams any more, and two of the three files are a fifth smaller. `scripts/lathe/pack.py` now fills the black gaps between a texture's patches.

## 9.0.0-rc.125

### Three carved models on trial in Port Sterling

**To try, off everywhere else:** [Port Sterling with visitors](https://deeek.org/fresnel-engine/curbside-city/index.html?map=sterling&visit=1)
- A dock worker walks his round on the quay and stops for a word with whoever comes up to him on foot. He blinks, and his mouth moves as he talks. His dog follows, and an old harbor cannon looks out to sea.
- They were made with [Bloodlathe](https://github.com/Sstobo/bloodlathe) from our own drawings and measurements: about 30,000 triangles and at most 2.5 MB each, the cannon in a single draw.
- Only on the web page and only with `?visit=1`. The installed game downloads none of it.

**Tools**
- `scripts/lathe/` helps with what Bloodlathe leaves open. `drawings.py` measures the drawings before a model is built. `above.py` lays on a ninth drawing from straight above, for shoulders, crown and an animal's back.
- `face.py` gives a finished person a face that moves: lids, lips, jaw, brows, teeth and tongue on 13 bones, with 12 moves. Bones and not blend shapes, so a game needs no new shaders.
- `pack.py` packs a model of 6 MB down to about 2.5 MB.
- The plan for remaking more of our models this way: `docs/roadmap/remake-with-bloodlathe.md`.

## 9.0.0-rc.124

### Port Sterling looks like a port at work, and rain lights up in headlights

**Curbside 0.122.0**
- Port Sterling has tire marks, patched asphalt, oil stains, moss and torn posters, on every quality level. They are laid a few at a time while the town loads, darken in rain and disappear under snow. `?decals=0` leaves them out.
- At night, rain lights up in the headlights of your car and the nearest other one. Not on a phone. `?beamRain=0` leaves it out.
- On High and Ultra the road under a dark mark keeps its own motion, so it no longer smears at speed.
- If the pictures of the marks can't be loaded, the town opens without them.

**Studio**
- Earlier versions of a project: Studio keeps one on Play, on export and each hour of editing, or when asked. Look at it, name it, export it or bring it back in one undoable step. They stay in this browser.
- Objects and the camera can be moved from the keyboard.
- Large scenes: in one of 5,000 objects, selecting went from 231 to 19 ms and undo from 445 to 86 ms (software browser).

**Site**
- All 67 feature pages opened on four settings without an error. Evening street no longer draws its mirrors when nothing moved, the materials shelf no longer draws a shadow for a lamp that is off, and the tree designer opens sooner.

## 9.0.0-rc.123

### Studio on a phone: turn a cottage without hiding it, and find what was just made

**Studio**
- The inspector has three heights on a phone: Strip, Half and Full. In Strip a number is dragged while the whole model turns above it.
- The selection box fits what one sees and turns with it.
- What was just added is found again: the tree opens at its row, new things stand on clear ground, and search knows names, lights, people and decals.
- Import a GLB where one is looking, duplicate, copy and paste, each one undo.
- A guard can wear one of three night uniforms. Boxes stay the default.
- Everything can be done from a keyboard.
- Painting trees right after a close-up leaves room for more than one tree on a phone.

**Site**
- The 69 feature pages were gone through on a phone and a computer. Nearly all of them start with less to download. Sky and pavement no longer change places on Color Grade.
- Brick, tile, marble, wood and ice look right on a wall twelve meters long.

**Curbside 0.121.4**, two things to try, both off by default
- `?shimmer=1`: hot air over dry roads at midday, with the cars mirrored in it.
- `?beamRain=1`: rain that lights up in the headlights of the nearest two cars, at night. Not on a phone.

## 9.0.0-rc.122

### A smoother way into the next town, and motions from a video in Studio

**Curbside 0.121.3**
- The next town gets ready in smaller steps. From the City to Port Sterling the longest still moment went from about 2.5 s to 0.4 s on a computer held to a quarter of its speed (not a phone).
- To try: new marks in Port Sterling's streets with `?map=sterling&decals=1`. Road repairs with a tar edge, tire prints into the bays, moss in the corners, torn posters.

**Studio**
- **Joint motion:** turn the measured joints of a video into a motion for a character. Cut it, change its speed, pin a hand or a foot, and see in red where a hand goes into the clothes. The video itself is never asked for. [How to](https://deeek.org/fresnel-engine/docs/roadmap/studio-motion.html)
- From an empty project to a game without a stumble: place a local sound, give a guard his round, and the game opens in front of the house, not in its wall. Ten such things were found by going the way a newcomer goes.
- The people in the person study have hands that close round a cup, a wheel or a rail, a lined overcoat, a pleated skirt, and shoulders without padding.

**Site and docs**
- The quality pages show each feature beside itself at every level, and can be used by touch.
- New guides: put your first game online, add a feature to the engine, and a cottage you can find again.

**Engine**
- A waiting world builds its picture effects, pictures and first frames in steps (`GamePipeline.prewarm({ pace })`); `SidewalkCrowdSim.seedAroundSteps`.
- The nine tricks of game feel can be tried in Storm Rescue and TETHER with `?feel=1`. Off by default.
- `scripts/video-motion`: getting out of a low car, and into a van. Not in the game yet.

## 9.0.0-rc.121

### Curbside on an iPhone: shaders are made beside the game

**Curbside 0.121.2**
- Safari on an iPhone stops the picture while it makes a shader, up to a second each. Curbside now has a worker make each one first, and then takes the finished one. Measured on an iPhone with one of the game's own shaders: the page stood still for 9 ms in place of 860, and then needed 19 ms to take it over.
- The next towns' shaders are made while you drive. Until now only while nothing moved.
- The loading screen of a first start no longer waits for the next town's shaders, where the browser has shown that it gains by this.
- A browser that gains nothing by it is noticed after a few shaders, and goes on as before. The report in Settings says how many were made this way.

**Engine**
- `ShaderBeside` (`src/webgpu/core/shaderBeside.ts`) does this for any renderer with shared pipelines.

## 9.0.0-rc.120

### Two trials to try, cleaner people, and a hand that stays out of the coat

**New to try**
- **[TETHER · Break test](https://deeek.org/fresnel-engine/tether-trials/index.html):** replay a hit, tell a shield from armor by the shape of its pieces, and hear the capture signal through the noise. The game itself is unchanged.
- **[Storm Rescue · Out of shelter](https://deeek.org/fresnel-engine/storm-trials/index.html):** one gust that runs through flag, trees, gulls, spray and sea, and rain that lights up in the rescue lamp. The game itself is unchanged.
- **[Phone test](https://deeek.org/fresnel-engine/memory-test/index.html):** the shader test now also asks whether several workers make shaders side by side.

**Studio and docs**
- The three new people in the person study: no hard line down the face on a phone, no loose lock, and hair that ends in a proper hairline at the nape.
- New guides: edit a scene, a world or a graph, raise a ridge, design a cottage; how a Curbside session and a TETHER match run; where to find things in the engine.

**Engine** (all off until asked for)
- Helper joints for people (`buildHumanoidRig(..., { helpers: true })`): arms and thighs twist without wringing, shoulders, elbows, knees and hips keep their volume.
- `keepHandsOut`: hands stay outside the body while it moves, at about 0.015 ms a person. In a check of 9 people with 26 motions each, 13 of 234 pairs went too deep before, none after.
- `scripts/clip-check.mjs` finds hands and clothes that go through a body and marks them red. `scripts/video-motion` turns measured joints of a video clip into a motion.
- The sky's light and the far pictures of trees are made in small steps in the night drive, TETHER and three feature pages too.

**Curbside 0.121.1**
- A smaller download for car stickers, with the same pixels.

## 9.0.0-rc.119

### Decals in Studio, three more people, and paper that burns

**Studio**
- **Decals:** 24 marks to start with (posters, paint, cracks, oil, moss) or your own picture. Stamp one or scatter a trail. They follow walls and ground, wear off, get wet in the rain, and go into the published game. [How to](https://deeek.org/fresnel-engine/docs/studio/place-decals.html)
- **Rim light** in the material editor: a soft glow along an object's edge, with its color, strength and width.
- **Three more people** in the person study: a man of 40, a woman of 60 and a man of 23, with their own faces, hair and clothes. Under 12,000 triangles each on a phone at two meters.

**New to try** (experimental)
- **[Decals](https://deeek.org/fresnel-engine/features/decals/index.html):** pictures that wrap around corners and curbs, lit like the wall they are on.
- **[Burning](https://deeek.org/fresnel-engine/features/burning/index.html):** a letter, cloth and leaves that blacken, curl, tear and leave embers. After [Burn After Viewing](https://github.com/nk412/burn) (MIT).
- **[Game feel](https://deeek.org/fresnel-engine/features/game-feel/index.html):** a small courtyard with a wooden guard, where nine tricks can be switched on and off, from forgiving jumps to hints only for the lost.
- **[Phone test](https://deeek.org/fresnel-engine/memory-test/index.html):** now also measures how long a phone takes over a game's shaders, and whether the page stands still meanwhile.

**Engine**
- `placedDecals`: lit decals cut to the surface, one draw call per picture sheet.
- `gameFeel.KeptPress`: a press a moment too soon waits for its chance, then acts once.
- While shaders are made on a loading screen, the engine goes on as soon as one is ready instead of looking every few milliseconds.
- Clear coats can take a fine normal map (`coatNormal` in `finishCars`), off by default.

**Curbside 0.121.0**
- Getting into a low car looks like it does in life, after a video clip, and its door opens onto a real cabin.
- The door button works a moment early.
- No more pauses on an iPhone while knocked out, picking a perk or stopped in the street.
- This town's materials and the first road's are ready before you drive off. The loading screen says when a start is the slow one after an update.

## 9.0.0-rc.118

### three.js r188, eight pages to try, and quality levels side by side

**New to try** (experimental)
- **[Light from what glows](https://deeek.org/fresnel-engine/features/live-light/index.html):** neon and headlights light the street around them as they move.
- **[A shadow for every light](https://deeek.org/fresnel-engine/features/many-shadows/index.html):** a bridge at night, where every car and lamp throws its own.
- **[Glass, ice and crystal](https://deeek.org/fresnel-engine/features/glass/index.html):** bottles that bend what is behind them and throw colored light on the table.
- **[Surfaces with real depth](https://deeek.org/fresnel-engine/features/deep-surfaces/index.html):** bricks, bark and cobbles whose edges stand out.
- **[Windows to elsewhere](https://deeek.org/fresnel-engine/features/portals/index.html):** a summer beach behind a door in the snow.
- **[Time leaves marks](https://deeek.org/fresnel-engine/features/weathering/index.html):** age a house, a bridge and a car by up to 80 years.
- **[A camera with a hand behind it](https://deeek.org/fresnel-engine/features/film-camera/index.html):** drone, crane or shoulder, with the look of film.
- **[Ray tracing trial](https://deeek.org/fresnel-engine/features/rt-trial/index.html):** reflections and soft shadows by rays, beside today's. Too dear for the games for now.
- **Compare:** every feature page shows two quality levels side by side with what each costs, and can measure them on your device. Some pictures are still from a software renderer, and say so.

**Engine**
- three.js r188. Games built on the engine need it too. On a Quadro P1000 all games and pages ran without errors, and none was slower when measured twice.
- With r188 a hemisphere light (sky above, ground below) is also mirrored a little by what it lights. Rough walls and grass look slightly paler where such a light is used, as in Studio's games.
- Bright lights beyond white on HDR screens (`hdr` in `GamePipelineOptions`), off by default. Try your screen on the [HDR check](https://deeek.org/fresnel-engine/hdr-check.html).
- Water in the liquids page keeps its height when it is thrown about.
- The 3D clouds no longer keep a trace of the loading frames when a scene starts.
- `gameFeel`: jumps that forgive, a blink of stillness for heavy blows, announced attacks, chances that feel fair, and hints only for the lost. The page to feel them follows.
- `createGpuRenderer` asks for a WebGPU adapter again for up to 5 s when `RendererRecovery` has just recorded a loss (`afterLoss`, `recoveryKey`, `hasRecentRecovery`). An ordinary start waits for nothing.
- `wetGround({ patchy: true })`: streets that dry in patches, tire tracks first, puddles last.
- A feature page whose graphics are stopped by the browser says so and offers to load again.

**Documentation**
- Nine Studio tasks with examples to change inside the guide.

**Curbside 0.120.0**
- Runs on three.js r188. Preparing its materials waits while the graphics are busy: on a Quadro P1000 the longest wait between two towns went from 0.48 to 0.27 seconds. The first start takes up to two seconds longer there.
- On a phone the town that is left goes before the next one is built: from The City to Port Sterling 306 MB at most on the test computer, where it was 352.
- A town that can't be loaded says so, with a button to try again, instead of staying on the loading picture.
- **Settings, Brighter lights (HDR):** on screens that can show it. Off by default.
- Not tried on a real phone yet.

## 9.0.0-rc.117

### Curbside's sky no longer holds up the graphics

**Curbside 0.119.3**
- A town's first sky light was the most the graphics were handed at once: 32 passes in one go, two seconds of waiting on a Quadro P1000. It now comes a step at a time. In one start of The City on the test computer at most 12 jobs waited in line instead of 32, and the longest wait was halved.
- New for games: `GameSkyOptions.paceEnv` and `GameSky.prepareEnvironment(pause)` make the light of a sky in steps before it is needed.
- 9.0.0-rc.116 wasn't published on its own: its tests found a fault with dented cars on a phone, mended here.
- Not tried on a real phone yet.

## 9.0.0-rc.116

### Curbside needs a quarter less memory on a phone

**Curbside 0.119.2**
- On a phone, what the graphics chip already has is no longer kept a second time by the page, and the models are unpacked one after another. On the test computer The City takes about 300 MB instead of 410, and the most in memory on the way to Palmera is 400 instead of 490.
- **[Memory and graphics test](https://deeek.org/fresnel-engine/memory-test/index.html):** two new tests give the graphics longer and longer work, in one piece or as many short jobs in line, and say when the browser stops them.
- Safari ends its graphics process when work isn't done three seconds after it was sent. On an iPhone or iPad a game now waits for the graphics between the steps of its loading, and leaves frames out while they are behind (`GamePipelineOptions.holdBehindMs`). Whether that is what stopped Curbside isn't known yet.
- The report from the menu says how the game was last cut short: closed by the device or its graphics stopped, in which town, and at which step.
- Ground maps and curbs are stored in a quarter to half of the room, on every device. The picture is the same.
- Not tried on a real phone yet.

## 9.0.0-rc.115

### How much memory a phone gives a game

- **[Memory test](https://deeek.org/fresnel-engine/memory-test/index.html):** fills memory step by step until the browser closes the page, and says on the next visit how far it got. Page memory, graphics memory, or both together like a game.

## 9.0.0-rc.114

### Curbside: one town at a time on an iPhone

**Curbside 0.119.1**
- An iPhone closed the game on the way to the third town. It now holds one town at a time: the most in memory at once is about 400 MB, down from 660 on the test computer.
- If a phone or tablet closes the game all the same, it opens again where you were instead of at the title.
- Not tried on a real phone yet.

## 9.0.0-rc.113

### Sound, playing together, and a shorter start for Curbside

**New to try** (experimental)
- **[A place that lives by ear](https://deeek.org/fresnel-engine/features/living-sound/index.html):** dawn, crickets, frogs, wind in the leaves, and rain by what it falls on.
- **[A mix that listens](https://deeek.org/fresnel-engine/features/listening-mix/index.html):** a hundred sounds in a street, and what matters stays clear. A blast close by leaves the ears ringing.
- **[Rooms you can hear](https://deeek.org/fresnel-engine/features/room-sound/index.html):** bounce a ball in a garage, a tunnel, a forest and a small room.
- **[Things that sound like what they are](https://deeek.org/fresnel-engine/features/material-sound/index.html):** tap, drop, scrape and break twelve materials.
- **[A street that thinks](https://deeek.org/fresnel-engine/features/street-minds/index.html):** drop a crate and see who notices, and what each person decides.
- **[Buildings](https://deeek.org/fresnel-engine/features/buildings/index.html) grow old:** the year, upkeep, repairs and later additions.

**[Studio](https://deeek.org/fresnel-engine/studio/home.html)** (preview)
- **Layered materials** in the material shelf: paint, rust, dirt and moss over one another, with masks you can paint by hand.
- **Whole games:** towns and arenas in one project, with one menu, saved as a folder that plays offline.
- **[Beacon Run](https://deeek.org/fresnel-engine/studio/rooms.html):** two devices on the same Wi-Fi play together through a link or a QR code, without a server.
- Tapping fast no longer zooms the page in games saved from Studio.

**Engine**
- Shaders for WebGPU are shorter: same result, less text for the browser to read. `?leanWgsl=0` turns it off.

**Curbside 0.119.0**
- A shorter start on a phone: 120 kinds of drawing in The City instead of 162. The radio breaks up in a tunnel, and walls answer the street.

**Limits**
- Nothing here has been tried on a real phone, and Beacon Run not between two real devices. The rooms you hear are made of boxes. How people on Curbside's streets behave has not changed.

## 9.0.0-rc.112

### Studio: logic without code, and much that the big engines have

**[Studio](https://deeek.org/fresnel-engine/studio/home.html)** (preview)
- **Logic without code:** connect "when" to "then" with wires, and see them light up while you play. Start with ＋ → Bell walk.
- **Animation graphs:** which movement follows which, and how softly. Start with ＋ → Park walk.
- **Screens:** menus, pages and lists for your game, arranged by touch.
- **Languages:** one table for every text in your game, with plurals, and files to hand to a translator.
- **Faces:** expressions, looks and a written line on a time line. Silent.
- **Animal designer:** dogs, cats, horses, cows and deer with bones and four gaits, saved as a GLB.
- **Before you publish:** a check of the files, and a try in a phone's frame.
- **Profiler:** record in a game with `?record=1` in its address and see on a time line where a phone lost time.
- Studio's front page has its designers and editors on top on a phone.

**New to try** (experimental)
- **[A road between two towns](https://deeek.org/fresnel-engine/features/world-roads/index.html):** five kilometers from Port Sterling to Test Lake, without a loading screen.
- **[Night drive](https://deeek.org/fresnel-engine/night-drive/index.html):** seven more exits you can take.

**Engine** (experimental, and off until a game asks for it)
- `npm run asset:pack` makes models smaller for games: the first 15 of Curbside by 17 %.
- `MotionMatcher` chooses the next step from many movements. Detail that follows speed: load ahead, and draw less finely what rushes past.

**Curbside 0.118.1**
- On an iPhone the graphics stopped on the way to the third town: the first one was still in memory, whole. A town you leave is let go now, and the next is not begun before that. The same goes for every game that prepares a world with `GamePipeline.fork()`.

**Limits**
- Nothing here has been tried on a real phone. A graph has three sounds to choose from. Playing together joins only two windows of one browser so far, so it has no page yet. [The whole list of what was asked for](https://github.com/pydron-bot/fresnel-engine/blob/main/docs/roadmap/requested-features.md) says what is still open.

## 9.0.0-rc.111

### No shader on the road, again

- **Curbside 0.118.0**: on an iPhone the way into the next town stood still for up to four seconds at a time. The largest shaders had changed since they were last prepared; they are prepared again, and a release now fails when one is missing. The start of a performance report says how long the start took, and on what.
- **[Night drive](https://deeek.org/fresnel-engine/night-drive/index.html)** (experimental): a vehicle beside you is there, not only its lights. The steering wheel turns the way you steer. The forest reaches 900 meters on a phone and 1,600 on High, and dissolves into view.
- Tapping fast on a phone no longer zooms the page, in every game with the engine's `InputManager`, on every feature page, in Studio and in TETHER (0.33.1). New: `stopQuickTapZoom()` for pages without one. Pinching and scrolling stay.

## 9.0.0-rc.110

### The night drive shows how far it has loaded

- **[Night drive](https://deeek.org/fresnel-engine/night-drive/index.html)** (experimental): a loading bar with the step it is at. If the start fails, the page says so and offers to try again.

## 9.0.0-rc.109

### Better things to stand beside

- **Curbside 0.117.0**: benches, bins, dumpsters, parking meters and drink machines are detailed models when you are near them, and Port Sterling's containers and cranes show rain, rust and moss.
- **[Night drive](https://deeek.org/fresnel-engine/night-drive/index.html)** (experimental): every open ramp has yellow reflector posts and an amber light where it splits off. With the right blinker on, the game helps you onto the ramp. The camera breathes with speed and leans a little in bends.
- Engine: `StormSea` does less work per wave query; in sheltered water heights may differ by up to a centimeter. New and opt-in: `freezeStaticTransforms` for scenery that never moves. It saves little by itself.

## 9.0.0-rc.108

### Paper, drawings and dreams, and real grass at Test Lake

- **[Drawings come alive](https://deeek.org/fresnel-engine/features/drawings/index.html)** (experimental): draw something with a finger, and it turns into a plump crayon friend that keeps every crooked line.
- **[Paper that folds](https://deeek.org/fresnel-engine/features/paper/index.html)** (experimental): boats, cranes, fans and pop-up doorways that fold, unfold, keep their creases and flutter in the wind.
- **[Falling asleep without a cut](https://deeek.org/fresnel-engine/features/dream-passage/index.html)** (experimental): one world opens inside another along a wet ink edge, with no black frame and no pause.
- **[Volumetric fire](https://deeek.org/fresnel-engine/features/fire-volume/index.html)** (experimental): fire and smoke with real volume, for strong computers with WebGPU.
- **Curbside 0.116.0**: short lawns and meadows of single blades at Test Lake, volumetric fire on Ultra, readable shop signs in Northridge.
- **[Studio](https://deeek.org/fresnel-engine/studio/home.html)**: new pieces sit on the surface you tap, rooms can be furnished across a whole town at once, effects take more points for size and color, wheels roll and steer in the vehicle test drive, and the depth of a building follows the finger without jumps.
- **[Storm Rescue](https://deeek.org/fresnel-engine/storm-rescue/)**: from Medium up, painted walls show rain and salt, and the windows have thicker, greener glass.
- Studio guide: a [first mission](https://github.com/pydron-bot/fresnel-engine/blob/main/docs/roadmap/studio-first-mission.md) from an empty project to a page others can play. Towns and arenas can be built into a site of their own (command line).
- Engine: changing the window's size on Ultra no longer rebuilds the picture's effects. People in a crowd no longer smear when they stand still. More of the work of loading music and of the sky is done beside the game, not in its way. New: a camera from above, a clock that follows the music (`MusicClock`), and clothes that move with a character.

## 9.0.0-rc.107

### Studio's arrows let go

- **[Studio](https://deeek.org/fresnel-engine/studio/home.html)**: on an iPhone, holding an arrow during play could select it like text, and the walk or the car then went on by itself. Nothing beside a running game can be selected by a long press any more, and a held arrow lets go when the finger lifts, when the phone takes the touch away, when another app comes up and when play ends. Games published from Studio use the same buttons.
- **The designers are on Studio's front page.** Tree designer, Building designer and Vehicle designer open with one tap and ask which project keeps the model. Before, they were found only under ＋ New inside a project.

## 9.0.0-rc.106

### Curbside starts a sixth sooner

- **Curbside 0.115.0**: about 16 % less time until one can drive, on the first visit and the next, measured on a slowed-down computer in a phone's size. The picture is the same.
- **[Night drive](https://deeek.org/fresnel-engine/night-drive/index.html)** (experimental): street lamps and the station's canopy shine on the sedan's paint.
- Engine: materials that differ only in numbers share one shader build more often, textures used inside shader functions can be uploaded beforehand (`prewarmTextures`), and building shaders creates less garbage.

## 9.0.0-rc.105

### An evening street, and a diner from the Fifties

- **[Evening street](https://deeek.org/fresnel-engine/features/evening-street/index.html)** (experimental): a city block at dusk with old brick, a wet street that mirrors the windows and the cars, a bar behind real glass, a mirror that shows the street, and a doorway that opens onto the sea.
- **[Studio's room designer](https://deeek.org/fresnel-engine/studio/towns.html)** (preview): choose **Fifties** for a diner with red booths, chrome stools, a mint counter with a till, and a glowing cup sign. Your floor plan stays as it is when you change the style, and the new pieces cost a phone less than the plain ones.

## 9.0.0-rc.104

### Your own pictures as materials in Studio, and copies that are not all alike

**[Studio](https://deeek.org/fresnel-engine/studio/index.html)** (preview)

- **My pictures** in the material shelf: put your own texture set on a box, one of its faces or one part of an imported model. Pick a photo, a whole set or a ZIP; Studio sorts color, normal, roughness, metalness, occlusion, height, glow and opacity by their names. Two free sets, brick and deck boards, are there to begin with.
- **Edit a copy** of any of the 44 shelf materials, with every setting of the surface: clear coat, sheen, transmission, thickness, iridescence and more. The memory a set needs is shown beside it, and a phone leaves the height picture out. Everything travels with a game published as a single file.
- **[Vary copies](https://deeek.org/fresnel-engine/studio/world.html?world=copies)** gives repeated objects their own color, brightness and wear, by a dice number and with one step to undo. Equal parts are drawn together: a yard with 300 objects of six models needs 127 draws for them instead of 1,450.

## 9.0.0-rc.103

### Build your own town and furnish its rooms in Studio

**Studio** (preview)

- **[Town designer](https://deeek.org/fresnel-engine/studio/towns.html):** choose a highway stop, a small town, a port or a suburb, pull its streets, move, turn and swap the buildings and name the shops. Throwing the dice again keeps what you changed by hand. A copy opens in Curbside's map editor, to drive through; it uses the game's own, simpler buildings.
- **Room designer:** choose **Fit room** on a building for a furnished diner, a motel room or a cottage behind its door. Move and swap the furniture; the ways through stay clear, and rooms are saved with the town.

**New to try** (experimental)

- **[Take hold of time](https://deeek.org/fresnel-engine/features/rewind/index.html):** two cars crash. Hold time, go back, and brake this time.
- **[Supercell storm](https://deeek.org/fresnel-engine/features/storm/index.html):** one wind moves the grass, the trees, a flag and a tornado that takes down the barn.

**Corrected:** the start of Curbside 0.114.0 is 4 to 11 % shorter than before it, not 13 to 23 %. The first measurement was made with plainer cars than the game shows.

## 9.0.0-rc.102

### A town beside the highway, rooms to walk into, animals and effects

**[Night drive](https://deeek.org/fresnel-engine/night-drive/index.html)** (experimental)

- Leave I-44 at Exit 195 and drive through a town of 49 houses, with a motel, a diner, shops and street lamps. It is built while you drive, without a loading screen.
- Deer stand at the edge of the forest in four places.
- A phone stays within its limits on the whole 343 km: 156 draws at the most, before 197. The brown glow behind the car is gone.

**Curbside 0.114.0**

- Sooner on the road on a phone, and smoother into the next town. On a slowed computer in a phone's size the start takes 4 to 11 % less time.

**New to try** (experimental)

- **[A town from rules](https://deeek.org/fresnel-engine/features/towns/index.html):** three plans for Exit 195 to look at from above and from the street. Walk into the diner and the motel.
- **[Rooms](https://deeek.org/fresnel-engine/features/rooms/index.html):** furnished rooms made from rules.
- **[Animals](https://deeek.org/fresnel-engine/features/animals/index.html):** dogs, a horse, a cow, a cat and deer, with coats.
- **[Effects](https://deeek.org/fresnel-engine/features/effects-system/index.html):** twelve effects from one small format, among them a campfire, a waterfall, steam and a portal.

**Studio** (preview)

- **Effects designer:** start from one of the twelve effects, change its size, colors and behavior, throw the dice, and look at it by day, by night and in rain. In a world it can start when somebody comes near, or when it is tapped or walked into.

## 9.0.0-rc.101

### Design a vehicle in Studio, a better looking night drive, and guides you can try on the page

**Studio** (preview)

- **Vehicle designer:** pick one of 18 kinds, pull its length, roof and wheels, choose paint and trim, drive it through a slalom, put it into your scene or save it as a GLB with its collision box, lamps and levels of detail.

**[Night drive](https://deeek.org/fresnel-engine/night-drive/index.html)** (experimental)

- The other vehicles are the shaped ones now, near and far: sedans, coupes, police, compacts, crossovers, SUVs, minivans, pickups, vans and trucks. The dents over the wheels are gone.
- The roadside has Missouri's meadows, rock cuts, barns, a creek and wooded hills. Trees, bushes and grass are green in the headlights instead of gray. The black band beside the shoulder is gone.
- On stronger computers the lamps at two exits cast shadows, and their light bounces.
- No shader is prepared while driving, and a phone draws 148 to 154 times a frame at Exit 247.

**Curbside 0.113.2**

- A phone on the High picture quality no longer gets a computer's share of memory on the road between two towns, where iOS closed the game. If it is closed in play all the same, the next start is on Automatic and says why.

**[Documentation](https://deeek.org/fresnel-engine/docs/index.html)**

- Search the guides, and run a live example in the page.
- New chapters on input, picking, cameras, panels, damage, saving, rendering, weather, terrain, effects, rigged models, traffic, road physics, music that adapts, measuring, offline builds, testing and upgrades.

**Engine** (experimental)

- `vehicleRules`: ten bodies with a close level, a new `traffic` level of 3,200 to 6,100 triangles, and a trim color of your own.
- `createHyperTreeMaterial` for single trees outside a forest. The spruce is fuller and costs more: 1,152, 350 and 138 triangles instead of 756, 194 and 94.
- `detectDevice` takes an iPhone for a phone also with a mouse or a controller.
- Cloth over corners no longer shakes itself awake: the cause is gone, on top of the rule from release 100.

**Limits**

- Timed on a Quadro P1000, not on a phone. Around the big interchanges of the night drive a phone was once seen at 195 draws, over the limit of 165.

## 9.0.0-rc.100

### Curbside: drive off at once, without the wait

**Curbside 0.113.1**

- On a phone, what the first road out of town needs is prepared before the rest, behind the loading screen. Setting off at once from the City to Port Sterling met 13 shaders on the road; now it is none in either direction.
- **Limit:** driven in a software browser. Not yet tried on an iPhone.

**Engine**

- Cloth comes to rest in still air wherever what it hangs on stops. The tarpaulin of a parked truck could tremble for ever and keep the page busy.
- `ShaderAhead.next` can leave out what another level needs as well, for games that prepare a road before a whole town.
- Plan: an effects system with a designer in Studio.

## 9.0.0-rc.99

### Forty-four materials, light under the surface, cloth, a sound studio, and buildings that come down

**New pages** (experimental)

- **[Materials shelf](https://deeek.org/fresnel-engine/features/materials/index.html):** 44 finishes in eight families, from marble to rubber, with wear, dust, wetness and frost.
- **[Light under the surface](https://deeek.org/fresnel-engine/features/subsurface/index.html):** how far light travels inside skin, wax and jade, in millimeters.
- **[Cloth](https://deeek.org/fresnel-engine/features/cloth/index.html):** flags, washing, awnings, sails and the tarpaulin of a moving truck, in the wind. Cloth far away uses fewer points.
- **[Sound studio](https://deeek.org/fresnel-engine/features/sound-studio/index.html):** groups, equalizer, compressors, gate, limiter, rooms and echoes, meters, and snapshots that change the whole mix softly.

**Studio** (preview)

- **Material shelf:** put any of the finishes on an object or on one of its parts, by mouse or by touch, and save your own.
- **Sound desk:** mix sound effects and songs, hear before and after, and save the mix or one channel as a stereo WAV.
- **Buildings:** seven more kinds that change their dimensions, lights that come on at dusk, and simple ones far away. Cut the supports of the walk-up or the garage, watch the floors fall, and walk over the rubble.

**This site**

- **[The front page](https://deeek.org/fresnel-engine/)** is about half as long on a phone: four games with one Play button each, nine features, Studio and the guides, then the other demos as a list. The milestones have [a page of their own](https://deeek.org/fresnel-engine/milestones/index.html).

**Limits:** tried in a software browser only, on phone and desktop sizes. Collapse knows two kinds of building.

## 9.0.0-rc.98

### Curbside: no more waiting for shaders between towns, after a short rest

**Curbside 0.113.0**

- On a phone, the shaders of the towns nearby are prepared behind the loading screen and whenever nothing moves. City to Port Sterling and back met 23 and 41 of them on the road; after about 20 seconds on the title, the map or at a curb it is none.
- **Limit:** somebody who drives off at once still meets 13 on the first way out. Not yet tried on an iPhone.

**Engine**

- Render pipelines stay when the last object drawn with them goes, up to 400, so that a place you come back to compiles nothing again. `?keepShaders=0` turns it off.
- The same shader is written the same way in every world, so that more of them are shared.

## 9.0.0-rc.97

### Night drive: traffic to share the road with, cars that crash, a menu that folds away

**[Night drive](https://deeek.org/fresnel-engine/night-drive/index.html)** (experimental)

- **Menu** opens and folds away behind one button (Escape on a keyboard). On a phone it starts folded. Radio and sound are in it.
- **You can hit things.** Guard rails, bridge rails, cables in the median, other vehicles and the walls and pumps of a travel stop hold you. A light touch scrapes; a hard one ends on the shoulder, and you go on from there. The ones you hit pull over.
- **Traffic:** up to 150 vehicles that keep their distance, change lanes, brake and sound the horn; 90 on a phone.
- **Driving** of its own for sedan, pickup, semi with trailer and motorcycle: weight, brakes, gears and tires, cruise control and lane help. Keys, touch, gamepad or a steering wheel.
- **Sound:** tires on concrete and asphalt, joints, wind, engines, vehicles passing by, rain and wipers, and seven made-up radio stations that come and go along the way. No sound files.
- **Look:** a full moon to begin with, ground that no longer lies over the road at St. Louis, warmer color, wipers in the rain.

**Vehicles** (experimental, `fresnel-engine/vehicles`)

- `RoadVehicle`, highway traffic, and the sounds of the road and of passing vehicles, for games of your own.

**Limits**

- Nobody has timed it on a phone. Tall blocks stand in some small towns where they don't belong, and the other cars are still simple up close.

## 9.0.0-rc.96

### An early drive down a real highway at night, and buildings that grow instead of stretching

**Night drive** (experimental, first test)

- [I-44 from St. Louis to Springfield, 213 miles at true distance, both ways](https://deeek.org/fresnel-engine/night-drive/index.html) with no loading on the way. The road, exits and towns come from open map data; the advertisements and the big travel stop at the end are made up.
- Sedan, pickup, semi and motorcycle, from the driver's seat or from behind. The other traffic has 14 kinds more. Exits 242, 240 and 84 can be driven off to, with pumps that fill the tank.
- Drive with the arrow keys or with buttons on a touch screen. **Auto** drives by itself.
- The way the cars drive and how traffic behaves are stand-ins, and there is no sound yet.

**Buildings from rules** (experimental)

- Width and depth change the building: a wider house gets more windows, a deeper one a longer side. Drag the handles sideways or towards you in Shape. All nine kinds have their real sizes in metres. Old designs stay as they are until you edit them.
- [Better fronts](https://deeek.org/fresnel-engine/features/buildings/index.html) with stonework, balconies and shop windows.

**Livelier faces** (experimental)

- [Eight cuts of hair, faces that differ from each other, a kinder calm face](https://deeek.org/fresnel-engine/features/faces/index.html) and eyes, brows and a mouth on people farther off.

**Evening meadow grass** (experimental)

- [The meadow is closed](https://deeek.org/fresnel-engine/features/grass/index.html): no bare ground between the blades, wild flowers and straw, and darker trees. `HyperForestOptions.deepSummer` gives their darker summer leaves; other scenes keep theirs.

**Limits**

- The night drive took 24 to 29 ms a picture on High at 1920 × 1080 on a Quadro P1000, so about 35 to 42 pictures a second. The countryside beside the road is still too dark. No phone was timed.
- The meadow costs 1.3 ms more on High and 1.6 ms on Ultra on the same card.

## 9.0.0-rc.95

### Real clouds over Curbside, ropes, a meadow, and every kind of job in Studio (Curbside 0.112.0)

**Curbside Studio and TETHER's designer**

- Bring your own GLB models into a town. Studio says how heavy they are for a phone and asks who made them.
- Build every kind of job, with people and cars, talk, deadlines and ways to fail. A call can be put off with **Not now**.
- **Check** says when a race gate stands where no car can drive, and takes you to it.
- TETHER arenas are files. **Arena tools** sets vehicles, gates, relays, night, look and weapon values by touch, and a friend can join your arena in a private room.
- [Every field of a job](https://deeek.org/fresnel-engine/docs/jobs-and-races.html) has its own page in the documentation.

**Ropes** (experimental)

- [Mooring lines, power lines, strings of lamps and tow ropes that pull](https://deeek.org/fresnel-engine/features/ropes/index.html), all drawn in one go and asleep while they hang still. With a guide.

**Evening meadow grass** (experimental)

- [A closed meadow of single curved blades](https://deeek.org/fresnel-engine/features/grass/index.html) with clumps, wind, seed heads and flowers, and a car that presses its tracks into it. About 190,000 blades on High. The code is part of the page, not of the engine yet.

**Garden of splats** (experimental)

- On Ultra it runs about three times as fast: about 16 instead of 51 ms a picture on a Quadro P1000. On WebGL 2 the car, the glass ball and the lantern throw their shadows again. `splats.sorter.busy` tells when an order is still on its way.

**Curbside**

- 3D clouds on High and Ultra with WebGPU: they pass over the town, dim the sun and throw their shadows on the ground.
- A race with a job open keeps its gates, and the job waits. Names on the roofs can be read by day.

**Limits**

- The 3D clouds took at most 0.35 ms more a picture on High on a Quadro P1000 with the camera at rest. No phone was timed.
- A long slack rope thrown in a heap can still whip and tremble.
- Friends in a private TETHER room need the same version of the game.

## 9.0.0-rc.94

### Documentation to build with, and names on the roofs (Curbside 0.111.1)

**Documentation**

- [The documentation](https://deeek.org/fresnel-engine/docs/index.html) opens with three ways in: write a game in code, make one in Studio, or change one of ours.
- [Night Round in seven lessons](https://deeek.org/fresnel-engine/docs/night-round-1.html): from empty ground to a game with a car, sound and a phone's controls, then online. Each step is a game you can open.
- [Make a town of your own](https://deeek.org/fresnel-engine/docs/make-a-town.html), change a Curbside town, make a TETHER arena, and which editor changes what.
- Coming from three.js, from Unity or from Godot. How a frame is made. Walls, rays and triggers. Words, and what to do when something is wrong.
- Guides for liquids, lively faces, baked light, Studio's towns and TypeScript behaviors are in the reader.

**Liquids** (experimental)

- Ducks and crates float as deep as their weight says and come to rest. On Ultra they are no longer thrown out of the tank. Without WebGPU they sit in the water instead of hovering above it.

**Curbside**

- The boards on the roofs and the awnings of The City show the right names, the right way up.

**Night Round and the starter**

- The quality manager gets the measured time between pictures.

**Limits**

- Nothing here was timed on a phone or a graphics card. Water in the tank loses height when it is thrown about, until **Reset**.
- In Northridge many roof boards are sunk into the pitched roofs, so their names cannot be read there.

## 9.0.0-rc.93

### Towns that grow along your roads, living faces, baked light (Curbside 0.111.0)

**Studio**

- [Worlds](https://deeek.org/fresnel-engine/studio/world.html): draw roads and houses settle along them, with walls and gardens. Shape hills, rivers and coasts by hand. Visit Harbour town or Dockside, walk and drive through the streets, and take the town along as a small web page.
- A town has room for 32 roads with 2,000 m between them, 40 buildings and 16 woods. Studio says so in words when one of these is full.

**New pages** (experimental)

- [Lively faces](https://deeek.org/fresnel-engine/features/faces/index.html): people near the camera blink, look with their eyes before they turn their head, open their mouth when they speak, and are calm, happy, angry, afraid or hurt.
- [Baked light](https://deeek.org/fresnel-engine/features/baked-light/index.html): a parking garage and a furnished room at noon, dusk and night and in a blackout, with a switch to compare it with ordinary lamps.

**Planet**

- [The planet](https://deeek.org/fresnel-engine/features/planet/index.html) ran two to three times faster on High when its author timed it on a Quadro P1000, before the last corrections. Clouds have more shape, the city is seen in the blue hour, and spruces are fuller.

**Curbside**

- The sky is worked out only where nearly everything else has left it free, and mist, police lights, puddles and snow cost nothing while there are none.
- A day that ends just as one leaves a town is counted.

**Engine**

- `CharacterBodies` takes a `faces` option. Without it a crowd looks exactly as before.
- An experimental light baker, with a lightmap and probes for things that move, and a guide.
- `samples` in the planet's budget is 1 on every tier, and edges are smoothed in the last pass. Set it to 4 for multisampling.
- On WebGL 2 the engine gives back the graphics memory of geometry that is no longer used.

**Limits**

- No game uses the faces or the baked light yet. The hair is still a plain cap.
- A town with everything in it comes close to the budget of a phone: 159 of 165 draws.
- Nothing here was timed on a phone, and the planet and Curbside were not timed again after the last corrections.

## 9.0.0-rc.92

### Liquids to play with, and a town of your own in Studio (Curbside 0.110.0)

**New page** (experimental)

- [Liquids to play with](https://deeek.org/fresnel-engine/features/liquids/index.html): water, honey, slime, snow and sand in a glass tank. Stir, tilt, and drop in a ball, a duck or a crate, also by touch and by tilting a phone. Without WebGPU it shows a simpler version with fewer particles and says so.

**Studio**

- Curbside Studio can start a new town from an empty sheet: draw streets, blocks, land and districts, place houses, add jobs and races, check them, test drive in the real game and export one file.
- Each payphone rings with the jobs you give it, every test drive starts the town afresh, and **‹ Edit town** brings you back to the same town.
- In a town that is open in two tabs, one tab takes over what the other saved and says so.

**Curbside**

- The next town gets ready in smaller steps while you drive towards it.

**Engine** (experimental)

- `WebGpuLiquids` and `WebGlLiquids`, with a guide in `docs/roadmap/liquids.md`.
- A waiting world makes its instances for the distance one batch a turn, before it lists its pictures.

**Limits**

- The liquids were last timed on a graphics card before the final repairs, and never on a phone.
- In an edited copy of the City each payphone rings with its own story jobs, so they can be played out of order. The City in the game is unchanged.

## 9.0.0-rc.91

### Documentation to read on a phone, and a first game to build

**Documentation**

- [The documentation](https://deeek.org/fresnel-engine/docs/index.html) has a home on the site: 31 guides with a menu, a search that knows other engines' words and forgives typing mistakes, code to copy, light and dark. It works without a network and prints well.
- Every code sample on its pages is compiled, every link is followed and every page is opened at phone size before a release.
- Mistakes corrected in the migration guide, the architecture overview, the module list and the guide to Curbside's places.

**Night Round**

- [A small game](https://deeek.org/fresnel-engine/first-game/index.html) to learn the engine with: walk or drive over the hills and light six beacons before dark. Ten steps of about 20 to 45 lines each, from bare ground to a finished game with sound and touch. `?step=1` to `?step=10` plays each one.
- [The starter project](https://deeek.org/fresnel-engine/get/first-game.zip) holds the engine, so it needs no account and no checkout. The lessons that go with it follow in the next release.

**Studio**

- A Curbside town exported from Studio keeps its street plants as a list of their own, so the game no longer plants the City, Low Key or Northridge twice.
- A start point that you move now counts in the City and Palmera too.

**Limits**

- Nobody has played Night Round on a real phone yet, and the documentation has only been checked in Chromium.

## 9.0.0-rc.90

### Eight new pages: a planet, a garden of splats, flocks, fur, open water, buildings, tracks and light

**New pages** (experimental)

- [From the street to space](https://deeek.org/fresnel-engine/features/planet/index.html): one planet, from the sand under your feet to the whole ball in the dark, without a cut. Beach, city, fjord, islands, desert and ice, clouds to fly through, and dusk that travels round. Tap a spot from above to dive down to it.
- [Your own places](https://deeek.org/fresnel-engine/features/scans/index.html): a cottage garden of 630,000 soft splats, with a toy car, a glass ball and a lamp of the engine in it. Open a 3D scan of your own (.ply, .splat or .spz). It stays on your device.
- [Flocks](https://deeek.org/fresnel-engine/features/flocks/index.html): up to 100,000 starlings at dusk that turn as one and part before a falcon, and sardines that open round a shark.
- [Fur you can brush](https://deeek.org/fresnel-engine/features/fur/index.html): a fox whose strands bend under your finger, clump when wet and fly when it shakes itself. Six coats.
- [Open water](https://deeek.org/fresnel-engine/features/open-water/index.html): one bay seen from above, from a boat, from the beach and from below. Short waves run with the wind, foam tears off the crests, shallows are clear, and a wake lifts the water behind the boat.
- [Buildings from rules](https://deeek.org/fresnel-engine/features/buildings/index.html): cottages, shops, factories, garages and towers, and whole streets of them. Roll another one.
- [Ground that remembers](https://deeek.org/fresnel-engine/features/ground-tracks/index.html) and [Light in the lens](https://deeek.org/fresnel-engine/features/lens-light/index.html).
- The front page shows the new features with pictures, and reads well on a phone.

**Storm Rescue 1.5.0**

- On High and Ultra, in a browser with WebGPU, the sea has ripples that run with the wind, green light through the crests, torn whitecaps, clear shallows and white water round the rocks. `?waterPro=0` gives the old sea.

**Engine** (experimental)

- `planetFor`, `planetSteps` and `PlanetJourney`; reading, writing, sorting and lighting Gaussian splats, with a floor to drive on; and flocks on the graphics chip, or on the page where there is no WebGPU. Each has a guide in `docs/roadmap`.
- `OpenWaterPro` and its parts for a `StormSea` of your own, `FurCoat`, and the building generator, each with a guide in `docs/roadmap`.
- The sea turns with the wind about the camera, so far waves no longer race past while it turns.

**Limits**

- Frame rates of the planet and the garden have not been measured on a real phone or graphics card yet. Both lower their detail by quality level, and the garden also lowers its resolution when it gets slow.
- The new sea costs Storm Rescue about 0.8 ms a frame on High on a Quadro P1000. Nothing here was timed on a real phone.

## 9.0.0-rc.89

### Wet streets that mirror in Curbside 0.109.0

**Engine**

- Screen-space reflections can be limited to ground that is wet, and `GamePipeline` switches them on and off without compiling anything in play. When the adaptive governor drops them, they fade out over a quarter of a second instead of vanishing.
- `ReactingGround` no longer reads and writes the same map when the picture quality changes while tracks fade.

**Curbside**

- On Ultra with WebGPU, wet streets mirror cars, tail lights, people, lamp posts and shop windows in the chase and first-person views. Every other quality level draws exactly what it did: the shaders were compared one by one.

**License**

- The engine and its tools are now under the MIT License. The full games and the Exo Genesis songs aren't covered.

**Limits**

- On a Quadro P1000 a wet night in The City takes about 28 ms a frame on Ultra at 1920 × 1080. Fast cars can show slightly ragged reflections.

## 9.0.0-rc.88

### Studio's music editor with every sound setting, and 42 songs

**Studio**

- The [music editor](https://deeek.org/fresnel-engine/studio/music.html) has every sound setting the engine knows, grouped by instrument, with a slider beside the number and help one tap away. Drag a slider while the music plays to hear the difference. Undo keeps your place and your loop.
- 42 songs from Exo Genesis to search, play and change.
- A value the music can't use gets its reason beside the field and no longer stops the music.

**Engine**

- Music no longer starts with a short burst of hiss. It came from the background air opening at full level, and was heard in Studio, TETHER and Storm Rescue. Curbside's music is unchanged.

**Checks**

- Every song is rendered and must sound on both channels without clipping. A download that hangs on GitHub's machines is stopped after two minutes and started again.

**Limits**

- All of it was measured, and nobody has listened to it yet. Touch was tried in Chromium's phone emulation, not on a real phone.

## 9.0.0-rc.87

### Tire tracks and footprints in Curbside 0.108.0

**Engine**

- New: a window of 60 m around the player that remembers what pressed into the ground, with sand, mud, snow, grass and gravel that differ in depth, rim and how long a mark lasts. It is part of the source (`src/webgpu/terrain/reactingGround.ts`) and not exported yet. It works on WebGPU and WebGL 2, builds nothing during play and rests when there is nothing to fade.
- Only the marks of the current frame are sent to the graphics chip.

**Limits**

- Marks more than about 30 m behind you are forgotten, so they are gone when you come back.
- Not measured on a real phone yet. Every town was tried on a Quadro P1000 ([report](docs/benchmarks/j86_curbside_tracks.md)).

## 9.0.0-rc.86

### Roads and young trees in Studio, small lights in Curbside 0.107.0

**Studio**

- **Draw roads** (a trial, on a sample valley of its own): [open it](https://deeek.org/fresnel-engine/studio/world.html?world=roads). Tap points or draw a line. The ground follows, bridges and tunnels come by themselves where the road leaves it, and roads that meet get a junction. Then press Drive. [Guide and limits](docs/roadmap/studio-roads.md).
- **Young trees look young.** Pines, cypresses and poplars keep their low branches, broadleaves grow side shoots before their crown fills, baobabs start slender. Distant palms keep their shape as the camera rises.
- Trees you saved keep their shape, their wind and their distant pictures. The tree editor says so when saving would give an old tree its new shape.
- The orchard and the tree designer come back by themselves when the graphics chip was lost, at the same age and from the same place.

**Engine**

- `GamePipeline` dithers the finished picture before it is rounded to 8 bits, so dark skies no longer show bands. On by default at every level and in every game; it changes a pixel by about one step in 255.
- The rainbow in `GameSky` has its colours in the right order, with a second, fainter bow. Games that already show one get the new colours.
- New and still experimental: `interiorRoom` (a room drawn behind a flat window), `snowSparkle`, `emitLampHalos`, `RainbowChance`, `applyRainbow` and `dither8Bit`. None of them adds a draw or a picture.
- `GlowSprites` makes fewer objects per glow.
- `npm run test:curbside:counts` also counts a rainy night, and no longer passes when nothing was drawn or the page had an error.

**Not measured yet**

- On a real phone. The road trial and the trees ran in software rendering only. On a Quadro P1000 the effects were measured one by one ([figures](docs/benchmarks/j70_small_lights.md)).

## 9.0.0-rc.85

### Less work in every frame, and Curbside 0.106.2

**Engine**

- **Fewer bytes to the graphics chip.** Crowds, culled batches, index lists and street furniture send only what changed. In a counted drive through Curbside on the phone level (WebGPU, desktop browser) a frame sent 91 KB instead of 176 at the seafront and 76 instead of 205 in Port Sterling. The largest single upload fell from 429 to 131 KB. Storm Rescue sends 45 KB instead of 109. TETHER sends as much as before.
- **Fewer objects made.** Work three.js repeats for every object in every frame is done only when something changed. The memory made per frame fell by 43 to 50 % in Curbside, 40 % in Storm Rescue and 30 % in TETHER. This reaches into three.js r186 and has to be looked at with every update of it.
- `FramePacer` hands out no more work while a frame is more than 0.8 s late and nothing is being played. On a hidden page it goes on at full speed.
- `npm run test:curbside:counts` counts what a frame makes and sends, with limits. `scripts/game-counts.mjs` does it for TETHER and Storm Rescue.
- Street furniture drawn in one mesh has room for everything within reach, also seen from the middle of an empty square.

**Plans**

- The engine plan has new sections: road and landscape tools, more building types with city and industry, livelier people, baked light, ground that reacts, and soft things.

**Not measured yet**

- All figures come from counting in a desktop browser. What they do for the frame rate of a real phone is still open.

## 9.0.0-rc.84

### The next town in smaller pieces, and Curbside 0.106.1

**Engine**

- The shaders of a world prepared beside the running one are built a piece at a time between frames. In the City to Port Sterling test the longest piece fell from 101 to 52 ms on WebGPU, and from 77 to 65 ms on WebGL 2 (software rendering, not a phone). `?buildPieces=0` turns it off, `?buildPieces=check` compares each with the one three.js builds in one go.
- Its pictures go to the graphics chip about 1 MB a turn, frames nobody sees share one texture instead of 117, and a world that was left is freed over many frames. Before, up to 30 MB of buffers went in one.
- The performance report tells a page that was held up from a wait for the graphics chip, and names what was handed over for the next world. `perf.noteBehind(ms, 'what')` counts a game's own work between two frames.

**Not solved yet**

- One iPhone reported two stops of about a second, after the start and at the beginning of a new town. Their cause is not proven. The new report should name it.

## 9.0.0-rc.83

### Studio: trees, forests and guards

**Studio**

- **Tree designer.** 30 kinds of tree, among them oaks, palms, willows, birches, cherries, bamboo and cacti, from a sapling to 100 years. Set limbs, branch angle, droop, crown and leaves, and how many triangles each level may use. "Make five sisters" saves five of a kind.
- **Paint forests** on tiled worlds with one finger, with solid trunks if you like. Far trees are pictures that keep the size and light of the near ones. They move in the wind in Play, in mission previews and in published games.
- **Guards** walk patrols you draw, and see and hear. Play shows why each one chases, searches or goes home. Try New, Night watch.
- **Last Light,** a small rescue game on a coastal island, to open and change. Objectives are placed on a map.
- **Quicker picking.** Clicks and Surface placement on detailed models are much quicker after the first. A worker prepares each model, and published games carry none of it (three-mesh-bvh, MIT).
- Notices stay readable above an open panel on phones, and the designer asks before you leave with unsaved changes.

**Engine** (experimental)

- `DesignedTree`, `grove`, `treeMaps` and `DesignedFoliageField` grow and draw these trees in your own game, building on EZ-Tree (MIT). 2,000 trees take about 20 draws and 58,000 triangles on the phone tier. See the page "Tree designer".

**Good to know**

- A project with trees or guards needs this Studio or a newer one for those documents.
- Every game published from Studio grows by about 21 KB (gzip) for the guards.
- Far palms still look somewhat darker than near ones, and five-year-old trees are plain. Both are being worked on.

**Developers**

- Run `npm ci` once: `three-mesh-bvh` is a new development package.

## 9.0.0-rc.82

### Things that break, and Curbside 0.106.0

**Engine**

- **`breakModel`** (experimental) breaks a closed mesh into its own pieces where it is hit, with faces inside, in steps a game can spread over frames. `sliceModel` cuts one along a plane. `BrokenPieces` lets the pieces fall, rest and break again, all in one draw, within limits for each tier. It builds on three-pinata (MIT). See the [guide](docs/roadmap/fracture.md) and the feature page "Things that break". A game that doesn't use it doesn't download it.
- `RigidFragments` takes a gravity, and pieces come to rest under a stronger one too.

**Games**

- Curbside: benches, café tables and beach loungers break into pieces. Mended: another quality level chosen after travelling could leave the game standing still.

**Plans**

- Buildings made from rules: from one cottage to a street, in `docs/roadmap/production-plan.md`.

## 9.0.0-rc.81

### Lens flares, steady quality levels, Curbside 0.105.0 and Storm Rescue 1.4.0

**Engine**

- **`LensFlares`** gives any light a glow, uneven rays, a streak and faint reflections. Many lights share one draw, and whatever stands in front of a light hides its glare. See the guide.
- `GpuBudgetGovernor` has `effectsFirst`: it gives up motion blur and far detail before sharpness. It learns the pace of a slower display, leaves the picture alone when the processor is what is slow, and brings the full picture back sooner after a heavy stretch.
- Motion blur draws only what moves. `GameSky` has `shadowAhead`: the sun's shadows reach further ahead of the camera.
- A change of quality level in play keeps the last picture on screen until the new level is ready.

**Games**

- Curbside: glare on the sun, headlights and lamps, and a choice of picture quality. On a phone the quality level is the same as before.
- Storm Rescue: glare on the sun, the lighthouse, the searchlight and distress flares.

**Checks**

- `npm run test:curbside:flares`; `scripts/travel-probe.mjs --settings` picks a town right after another quality.

## 9.0.0-rc.80

### Characters that move by the animation system, and Curbside 0.104.0

**Engine**

- `AnimCharacter.carry(to)`: the game decides where a character is, and the animation system finds the steps for it, with standing feet held on the ground. `docs/roadmap/animation.md` explains how a crowd's nearest people get a body of their own.
- `AnimCharacter` takes any `AnimSource`, not only an `Animator`. `renew` lends one body to one person after another, and `tipAhead`, `tipLeft` and `twist` lean and turn it. `moveRoot` can take its time.
- `CharacterActor.triggerRagdoll` poses the body at once, where it falls.
- `CharacterModel.enterCar` is gone. The `EnterCar` motion stays in the people's files, and `CharacterModel.perform` plays it.

**Curbside**

- The player, up to four people nearby on a phone (sixteen on Ultra) and the police move by the animation system. Everybody else stays in the cheaper crowd.

**Checks**

- `npm run test:curbside:player` checks doors, feet, falls, a whole arrest and the police in every town.

## 9.0.0-rc.79

### 3D sound, Studio's second hour, and Curbside 0.103.0

**Engine**

- **3D sound.** `SoundSpace` gives each sound a side, a distance and a height, a pitch shift as it passes, muffling behind walls, a small echo, and a voice limit that drops the least audible sound first. `WideSound` is for a coast, a river or a road. `SoundKit` plays through both, and its old calls still work. `CollisionWorld.blocks` tests a line without making objects. Curbside, TETHER and Storm Rescue use it. See the guide, "3D sound", and `features/sound-space`.
- `FramePacer.nonstop()` and `GamePipeline.alone`: a second world gets ready as behind a loading screen while nothing is being played. `prewarm` and `rehearse` tell how far along they are.
- `retryFetch` gives up a try that sends nothing for 20 s (`stall`) and asks again.
- `MobileDetailBudget` has `relapseMs`: it waits longer, up to 8 times, before it restores detail the device could not hold.
- Render Lab's distant ground is back on WebGPU at High and Ultra. It needed more texture samplers than WebGPU allows.

**Studio**

- **Motion.** Build a character's walk, sit and rise as a graph with layers, blends and a live timeline. Try *Park walk*.
- **Stories.** Missions with choices, conditions, rewards, a guide who leads the way, and one checkpoint. Try *Beacon Pass*.
- **Behaviors.** Small TypeScript scripts on objects, with their settings in the inspector and edits while you play. Try *Key walk* and *Lift ride*. Studio asks before it runs a script it has not seen. Scripts work with a short list of tools and fixed limits, and an error names the script, object and line.
- **Surface tool.** Drop or drag objects onto floors, slopes, walls and other objects, with grid, edges, groups and Lean.
- The first visit is clearer. *Pine Sprint* and *Lantern Trail* finish at the gold gate, in Play too.
- A script draft survives a change made in another tab, and both versions stay if two tabs save at once.
- The command line publishes motion, stories and scripts exactly as Studio does.
- A project with scripts needs this version. rc.78 and earlier call it damaged; the file is fine.

**Checks**

- `npm run test:sound-space`, `npm run test:curbside:town` and `npm run test:curbside:leave`; `scripts/travel-probe.mjs` has `--first`, `--bar` and `--shaky`.

## 9.0.0-rc.78

### Curbside 0.102.5: Palmera's bridges, and calmer lightning

- A humped bridge (a terrain span with `rise`) is dry and has a floor from wall to wall, not only as far as the road's kerbs. A test asks every road and pavement of every town whether a car there is in the sea.
- Lightning on `high` and `ultra` is scaled for bloom and the display's tone curve.

## 9.0.0-rc.77

### Curbside 0.102.4: steadier driving, and a report that says where it isn't

- The next town is begun on the road out or in the street that leads to it, not wherever a bridge is near. Of two roads side by side one is chosen and kept. Building waits for whoever turns off.
- `npm run test:curbside:seafront` drives the seafront frame by frame and says what the long frames did. `npm run test:curbside:press` presses every button the way thumbs do.

### Buttons on a game's display

- `onTap` with `hud: true` gives a button a felt area beside it. The nearest button wins, the phone's own gestures are kept off, and a thumb that pushes away gets its stick. Real buttons have no time limit any more. A pressed control gets the class `tap-pressed`.
- `tapCounts()` says how many presses each control had, and why some were lost.

### Finding slow places

- `SessionRecorder` and `DebugDiagnostics` take `where()` and list slow moments and slow places on the map. Frames made long by a level that is built behind the running one are named ("built behind").
- One session goes along from map to map (`SessionRecorder.follow()`, `leave()`, and `whenLive` on `DebugDiagnostics`), so a report blames the right one. `DebugDiagnostics.dispose()` leaves the console alone when another game has taken over.
- `FramePacer` can put its work aside (`hold`) and go on later, and leaves a frame alone that the game already fills. The sky's first light can be worked out a few rows at a time (`AtmosphereSystem.prepare`).

### This repository

- A run of the checks can carry a note as its title, such as the version it tests.

## 9.0.0-rc.76

### Curbside 0.102.3: calm lights, sinking cars, smoother roads between towns

- Distant lamps hide behind roofs, dim when they are drawn larger than they are, and show the brightest where they overlap instead of the sum.
- A storm's haze takes the colour of its clouds and of the lightning.
- A car left in the water sinks and goes back to the map's start.
- `?instanceTwins=check` also compares what reused shaders read from.

### Shaders used again

- `GamePipeline` reuses a shader between two instanced meshes with different materials, if both are three's own material classes without nodes and differ only in colours, numbers or pictures of the same kind. Materials with nodes or shader features are normally still built one by one, so sharing one material stays the way to save builds.
- `shape` on a shader feature says what its code depends on. It is a condition for sharing and does not bring it about by itself.
- `FramePacer.hurry()` takes a longest step as well. See-through walls and tree crowns keep their holes in the normals pre-pass.
- [What Curbside's quality levels cost on a Quadro P1000](docs/benchmarks/CURBSIDE_TIERS_REPORT.md).

### Several players (preview)

- `ReplicationServer` and `ReplicationClient` in `fresnel-engine/experimental` keep a game's components in step over any connection. You name the fields, how finely and how often they are sent, and give both sides the function that moves a player. Your own character answers at once, everybody else moves evenly, shots are judged by what the shooter saw, and nothing about hidden things is sent to a player.
- The server checks and limits every message and reads it completely before anything happens. A player who drops out can come back to their place. You bring the connection itself. It has not been tried over a real network yet.
- [Guide](docs/roadmap/replication.md). `npm run bench:replication` shows what it costs on your machine.

## 9.0.0-rc.75

### Touches after a turn, in games opened from an iPhone's Home Screen

- After every turn, return and resize, `fillHomeScreen` has iOS work out again where the page is, by scrolling a page that stands still one pixel and back. iOS can draw the turned page in place and count its touches from an old scroll position (WebKit bugs 235684 and 254861 describe it). We have not seen the fault on a simulated iPhone, so this rests on WebKit's source. It never does so under a finger or with the keyboard up, and it leaves pages that scroll alone.
- The page is taller than the screen only upright.
- `homeScreenReport()` in `fresnel-engine/offline` says in one line what was put right, for a debug report.
- Curbside is 0.102.2. Storm Rescue gets the same fix.

## 9.0.0-rc.74

### Curbside 0.102.1: neon in wet streets

- Neon streaks in the City's wet streets, and soft shadows under people in four towns, lay under the paving since its roads began to write depth on December 24. They lie above it again.
- High and Ultra gave the streaks no wetness, so they had 1/22 of a phone's light in full rain. All levels use the street's wetness now.
- Ultra's haze is off, and High and Ultra no longer build screen-space reflections, which had no surface to show in.
- What richer pictures Curbside gets on stronger machines, and in what order: [the plan](docs/roadmap/curbside-richer.md).

### Lights and shadows on the road

- `NeonReflect.update` takes `near`, which smooths the grain and dims the light close to the camera. `CharacterBatch` takes `shadowLift`, the height of the soft shadows under people. Both are off by default.

## 9.0.0-rc.73

### Curbside 0.102.0: out on the water

- Storm Rescue's sea and boats in Curbside: five boats to take in five towns, buoy races, rescues, a police launch, and waves that follow the weather. [What the sea costs](docs/benchmarks/CURBSIDE_SEA_REPORT.md).
- Bridges between towns have decks, feet, lamps and rails that give way to a hard hit.
- Finer roads, softer sun shadows and a dimmer glow under the player's car.

### Sea, hills and people

- `StormSea` can fade out softly at a shore (`softShore`) and draws only the part of the water each camera sees.
- `WorldLift.release(camera)` puts the camera back before the game moves it, so a gliding camera keeps its height on slopes. Without it the camera sank uphill and rose downhill. `WorldLift.focus` takes `bare` for somebody below a bridge, and the camera no longer drops over the edge of a deck.
- `CharacterActor.poseAs` puts a character in a given pose, such as at a helm.
- `SidewalkCrowdSim` takes `spread`, which starts people apart from each other and off the middle line. Off by default.
- `GameSky` has softer sun shadow edges.

## 9.0.0-rc.72

### Studio: work on one project together

- Compare two versions of a project, by thing and not by line: what moved, which colour or line of dialogue changed, which model was replaced. Take archives, project folders or a restore point, in Studio or with `fresnel diff`.
- Merge two versions made from one starting point. What does not clash goes in by itself; the rest is asked in plain words, can be tried in Play, and is one undo step. `fresnel merge` does the same on the command line and as a git merge driver.
- Share prefabs, component scenes, interfaces and music as a library with versions. See what an update changes before you take it, and go back. See [teamwork](docs/roadmap/studio-teamwork.md).

### Learn Fresnel

- A [reference](https://deeek.org/fresnel-engine/learn/) of everything the engine exports: search by name, subject or import path, with examples to run and what each API does not do. It works offline.
- A [tutorial](docs/roadmap/first-release.md) from an empty folder to a game that installs. A check follows it step by step.

### Project files (experimental)

- `joinedHistory` in `fresnel-engine/experimental` records which two versions a merged project came from.

## 9.0.0-rc.71

### Curbside 0.101.2: on the road sooner

- Less to wait for before you drive: the sky is painted a fifth faster and shaders take about a tenth less work, on phones and on High. Measured in software rendering, three loads each; on a Quadro P1000 most loads were 0.3 to 3.5 s shorter.
- On High at night the shadow map of your headlights has 3 to 24 % fewer triangles, by town, because what they cannot reach is left out.

### Loading

- `GamePipeline.prewarm` sends the pictures that are drawn to the GPU before it asks for the first pipeline, and goes over what is ready once a batch instead of once a slice of time. The same holds for a change of quality in play.
- The cloud volumes, the moon and the leaf textures are the same bytes, made in less time.
- The source of a shader build is hashed once, not once for every object that uses it.
- `HeadlightShadow` leaves out batches with nothing in the lamps' cone, going by the size each instance is drawn at. Switched off, it no longer reads an old shadow map.

## 9.0.0-rc.70

### Curbside 0.101.1: controls where your thumbs are

- The joystick comes up exactly under your thumb and at rest, except within a thumb's width of the screen's edge. Since 0.99.36 it could be drawn up to 114 px lower, to keep clear of the radar and the buttons; now it stays under the thumb and is fainter over them. Beside the notch it no longer starts partly pushed.
- GAS, BRAKE and HAND answer beside them too, out to the edges of the screen, and the round buttons a little past their rims.

### Touch controls

- `VirtualController` draws a stick where it answers. Over the controller's buttons, and over what `avoid` names, the stick's base has the class `over`. Its centre keeps clear of the edges of the glass only, not of the safe areas.
- The pedals are read out to the glass beside and below them, up to 72 px past the pad, where a skin lets those touches reach it. The default skin does.
- A pedal pressed again while it springs back from the last press answers as far out as ever.

### Checks

- Curbside's benchmark runs once. Near the end of a road the next town, got ready behind the game, started a second one and wrote over the first one's report.

## 9.0.0-rc.69

### Curbside 0.101.0: Lights Out

- **Lights Out**, a new night job in the City. The power fails district by district until only headlights are left. Stop the van without lights, then bring five substations back before the time runs out. A payphone offers it at night once side work is open; after that it is under Activities. $6,000 the first time, half when you replay it.
- **Real headlights.** Your car and the nearest others light the road, walls and people in front of them: three cars on phones, six on High. On High your beams throw shadows. Press L for high beams; they come on by themselves in the dark. A broken lamp stays dark.
- **A new wake.** Driving through shallow water leaves broken foam and spray instead of a smooth wave, and wet tyre tracks on the way out.
- The sea no longer glows at night.
- Fixed: the next town could stop getting ready behind the one you are in, so that the drive there ended in a wait.
- High does less hidden work: covered ground is not shaded twice, and Northpass draws 340,000 fewer triangles of far woods.
- Drives that cross each other no longer flicker.
- Fixed: hard blue cones stood upside down on the City's tallest towers at night, and stayed lit without power. Curbside's own soft searchlights are the only ones now (`skipSearchlights` of `MapCityBuilder`).

### Light and lamps

- `HeadlightSlots`, `setHeadlightMode` and `deferredHeadlightsNode`: headlights for the nearest cars, worked out in each material (`surface`) or once for the whole picture at half size (`deferred`). Off by default, and a game that leaves them off gets no code for them.
- `HeadlightShadow`: a shadow map for one car's beams that is no light of the scene. It uses the shaders the sun's shadow already has, so switching it on builds nothing.
- `GamePipeline` takes `deferredLightNode`: a game's own light for the whole picture, on tiers with the normals pre-pass.
- `setPowerGrid` and `setCityGlow`: put out lamps, windows and signs block by block, and dim what the city lends to the sky and glass.
- Preparing a scene a slice of time a frame now gets on in every frame. With short slices it could stand still for good.
- The benchmark names the shaders that were built in play.

## 9.0.0-rc.68

### Curbside 0.100.2, TETHER 0.32.2, Storm Rescue 1.2.1: downloads try again

- When a file fails to arrive, the games ask for it again, up to three more times, and go on with one that broke off from where it stopped. Before, one lost answer could leave people, weapons or props missing until the game was started again.
- `retryFetch()` in `fresnel-engine` does it for any game: call it once before the first loader runs.

### Lighter nights and crowds on phones

- Only the stars that can show are drawn: none below the horizon, none that the city's glow or the moon drowns. That is half the triangles of the star field or fewer, with the same picture.
- `CharacterLodOptions.near`: the most people drawn in full detail at once, the closest first. Curbside's phone tier has four, so a crowd round a crash stays within its budget.

### Studio: publish a game

- **From project to game.** **Publish game** makes a web page, an installable app or a single HTML file. Three starters (a driving game, a walk and an empty field) get you there in fifteen minutes. [First game](docs/roadmap/studio-first-game.md).
- **Installable games are whole apps.** They have their own icons, say how to install them and when they are ready to play offline, and open an update on the next launch.
- **The same game from the command line.** `fresnel export Sunrise.fresnel.zip --preset web|pwa|single` writes the same bytes as Studio, for build machines. [Publishing](docs/roadmap/studio-publishing.md).
- Published games are played by touch, keyboard or gamepad. Models and recordings can come to 200 MB together, and Studio warns from 60 MB.

### Studio: missions

- **A mission in a scene.** Objectives, a conversation with replies, camera shots with performers, cues that come from a place, and a score that follows the mission. Edit it, play it in Studio and publish it. [Five minutes to the radio tower](docs/roadmap/studio-missions.md).
- **Checkpoints.** The game saves at every objective, on request and when it goes out of sight. If the mission has changed since, it says so and starts from the beginning.
- One mission for each game, in a classic scene. Tiled worlds and component scenes can be published without one.

### Studio: extensions (experimental)

- An extension is a file that adds settings, a component and a publishing preset. It contains no code that runs in Studio. **Pit Kit**, a timed challenge, is the example. [Write an extension](docs/roadmap/studio-extensions.md).
- An extension this Studio can't use stays listed with the reason, and the others go on working. Removing one keeps its data in the project.

### Animated people (experimental)

- `Animator` plays state machines, blends and layers from plain data, and a change starts from the pose and speed of the last one, also in the middle of it. `AnimCharacter` ends a motion exactly on a spot, keeps hands and feet where they belong and rides on what moves. `retargetClip` takes motions of other skeletons. `AnimPhysics` hands the body to DMS and takes it back. [Guide and limits](docs/roadmap/animation.md).
- A [page](https://deeek.org/fresnel-engine/features/animation/index.html) among the feature pages, and `npm run bench:animation`.

### Models that come in again (experimental)

- Export a changed model over the old one and keep its pivots, points, damage parts, materials and game settings, also when parts were renamed, moved, turned or mirrored. Where it had to guess, it says so. A build makes levels of detail and collision shapes again only for what changed. In code or with `npm run model`. [Guide and limits](docs/roadmap/model-import.md).
- Damaged and oversized files are refused with a plain message.

## 9.0.0-rc.67

### Storm Rescue 1.2.0

- **People climb aboard like people.** They swim to the side, take the grab line, heave themselves over the tube, get up from hands and knees and find a seat. The boat leans under them and the water runs off. Off the dinghy they slide, from the wreck and the lighthouse stage they drop, and from the beach they leap in. Everybody has their own pace.
- On their seats they hold on to the bench, brace in turns and slams, and look around. At the jetty they step up one after another, a hand on the hoop, and walk off in their own lanes. The last landing is now seen to its end before the morning comes.
- The boat waits a few seconds for somebody climbing in, then you can drive on while they sit down.
- **Gulls fly like gulls.** They glide, beat their wings to climb, bank, hang in the wind beside the boat, drop to the water and sit on the piles. Before, a fault threw each bird up and down as a whole, and it looked like a leaf bobbing in the air. They go to shelter from the storm and the dark, and you hear the ones that are really near.
- The pines have full crowns and bend the way the wind blows.

### Hands and feet on things that move

- `HumanoidStance`, `HumanoidPuppet`, `HumanoidFrame`, `HumanoidMove` and `HumanoidWalk` keep hands and feet on holds that move, such as a boat in a sea. Ready-made moves: `hangOnLine`, `moveAlongLine`, `haulOut`, `stepUp`, `stepOver`, `sitDown`, `standUp`, `dropIntoWater`. `HumanoidSwimmer`, `HumanoidSitter` and `HumanoidHandover` swim, sit and change smoothly from one to the next. They work for adults and children and keep one draw per body. [Guide](docs/GUIDE.md#hands-and-feet-on-things-that-move).
- `CharacterModel.boneMatrix` reads where a bone is.

### Trees

- Fixed: the pines of `buildBiomeSystem` had sprays of needles hanging in the air beside their branches, most of all on phones. Every spray lies along a branch that is drawn, at every distance, with fewer triangles than before.
- Biome trees move as one in the wind: trunk, boughs, and the needles and leaves on them.
- `FoliageField`'s pine has a limb to every clump at every distance, and a far-off `buildHyperForest` birch keeps its branches.

## 9.0.0-rc.66

### Studio: components, prefabs and variants

- **Edit them in the workspace.** Make a prefab from a selection, place it as often as you like, and change it once for every place. What a place changed itself stays, and can be reverted or handed to the prefab field by field. Prefabs go inside prefabs, and undo covers every file a step touched. The **Fleet workshop** sample has a shared car and its police variant to drive. [Try it](docs/roadmap/components.md#try-the-fleet-in-studio).
- **When something is missing.** A deleted prefab that is still in use can be brought back. Components this Studio doesn't know are kept. A prefab can't be put inside itself, and a loop that two tabs made together can be taken apart. [What the tree and the inspector say](docs/roadmap/components.md#when-something-is-missing).
- What is typed in the inspector stays there while a save or another tab redraws it, and is entered when the page goes to the background.

### Components and prefabs (experimental)

- `EntitiesEdit`: `has`, `isInstance`, and `rename(path, null)` to go by the prefab's name again.
- `extract`, `apply` and `unpack` carry components the game doesn't know along with their version. A document from a newer version holds back only edits it could refer to.

### Curbside 0.100.1, TETHER 0.32.1, Storm Rescue 1.1.2: whole apps

- **Install them.** Each game says how it is installed in the browser it runs in: the browser's own dialog, Share and Add to Home Screen on an iPhone or iPad, Add to Dock in Safari on a Mac, or "open this page in Safari" inside another app. They have their own icons, pictures and launch screens.
- **Offline.** A download that broke off goes on where it stopped, files the browser cleared are fetched again, and a full disk is said plainly. The games say when they are ready to play offline and how much they store. Fixed: "Saving for offline play" could stay for ever when the page was reloaded during the first download.
- **On an iPhone's Home Screen** the games fill the whole screen, upright, turned or opened sideways.
- TETHER is an app of its own to Chrome and Edge. It had the same identity as Curbside, and installing one replaced the other. If you installed TETHER before, the browser offers it once more.

### For games that install

- `InstallOffer`, `installSteps`, `fillHomeScreen`, `drawLaunchImages`, `watchOffline` and `offlineText` in `fresnel-engine/offline` do the same for any game. [Guide](docs/GUIDE.md#14-publish-a-game-that-plays-offline).
- The Vite plugin says what a manifest is missing. `npm run test:pwa` installs the three games side by side and starts each without a network, on both renderers.

## 9.0.0-rc.65

### Curbside 0.100.0

- Two new places, Northpass and Palmera, for seven in all. You drive from one to the next without a loading screen, and the towns have a life of their own. [What is new in the game](examples/curbside-city/CHANGELOG.md) · [Places](docs/curbside-places.md) · [Travel](docs/roadmap/curbside-travel.md) · [Living world](docs/curbside-events.md).

### For games

- `EventDirector` decides what unexpected thing happens next: rules, cooldowns, weights and what the player has seen. Nothing starts where it would spoil something else.
- `Steps`, `inSteps`, `allAtOnce` and `FramePacer` build a world in small pieces beside a running game. The city, terrain, foliage, sky and shaders offer their builds this way.
- `WorldSlot` keeps shared settings of one world apart from another's, so that two can exist at once. `GamePipeline.fork` makes a second session on the same canvas.
- `WorldLift` draws a flat game's world as land in relief: roads, buildings, cars and people stand on hills, while the rules stay flat.
- `addPowerCut`, `setPowerCut` and `powerAt` switch off lamps, windows and signs in part of a city.
- Instanced meshes share their shader builds on both renderers, and a depth pass is built without lights, so a detailed city compiles far fewer programs.
- Taking a prefab apart keeps its parts in the order they stood in, also when another copy was taken apart there before (experimental components).
- WebGL 2: a lost context during a change of map is noticed, and a mesh's matrices are freed with the mesh.
- The picture comparison is stricter for city streets, on every tier.

## 9.0.0-rc.64

### Studio: one project for a whole game

- **Projects.** Studio home keeps a game's maps, missions, scenes, worlds, scores, models and recordings together, with what uses what. Undo covers the last 50 steps, also after a reload. A project travels as one `.fresnel.zip` file, or as a folder in Chrome and Edge on a computer. Two tabs, or an editor and a project that both changed, never overwrite each other without asking. [Projects](docs/roadmap/studio-project.md).
- **Workspace.** Hierarchy, inspector, assets, console and Play in one page, on a computer or a phone. [Workspace](docs/roadmap/studio-shell.md).
- **HUD and menu designer.** Text, meters and buttons with anchors for portrait, landscape and tablet, safe areas, translations with the longest one checked, and warnings for buttons too small or on top of each other. Bind them to a game and drive the example to see them work. [Interfaces](docs/roadmap/studio-ui.md).

### Components and prefabs (experimental)

- Entities with typed components, prefabs, variants and instances that keep their own changes when the prefab changes, kept in a project with undo and references. The core is in `fresnel-engine/experimental`; its page in Studio comes later. [Guide](docs/roadmap/components.md).

## 9.0.0-rc.63

### Physics: one interface, two solvers (experimental)

- `createPhysicsWorld` simulates rigid bodies, joints, casts, sensors, water and a walking character, with snapshots that go on to the last bit. `createRapierWorld` runs the same on Rapier 0.21, an optional dependency that no bundle contains unless the game imports it. [Which to take](docs/roadmap/physics-world.md).
- A snapshot fits only the solver version, `step` and `substeps` it was made with. Any other is refused and changes nothing.
- A [physics playground](https://deeek.org/fresnel-engine/features/physics/index.html) among the feature pages, and `npm run bench:physics`.

### Navigation and behaviour (experimental)

- `NavMesh` is built from triangles, height fields or colliders in tiles that come and go. `NavAgents` find their way over it and walk round each other, cars and closed gates. `Senses` see, hear and remember, and behaviour trees decide. [Guide and limits](docs/roadmap/navigation.md).

### Touch controls

- `VirtualController`: a stick, pedal or button no longer stays held when the browser never reports that the finger left. The next touch anywhere lets go of it, and a new thumb takes over the stick. A thumb that only rests keeps its stick.
- Floating sticks are drawn clear of the controller's buttons, and of whatever the new option `avoid` names. The thumb is still read from where it went down.
- `npm run test:curbside:touch` checks both with real touches in Chromium.

### Traffic

- `RoadGraph.fromNetwork` understands closed roads: `access: 'closed'` or `'pedestrian'` on an edge, or `barrier: true` on a dead end without a `link`. Such roads are in `graph.shut`, not in `graph.edges`: no route, lane, parking spot or new car is on them, and the radar, maps, paving and pavements still show them.
- `TrafficSystem` cars turn round where a road is shut or ends, on full lock, forwards and back as the vehicle and the road's width ask for. `turningRound(agent)` says who is doing so.
- Tow trucks, ambulances and fire engines get past cars parked at the kerb of a narrow road.

### Studio

- A tap right after a quick flick over the picture counts. The browser used to swallow it, so Save could do nothing.

### Storm Rescue 1.1.1

- Nobody talks in made-up syllables any more. The radio clicks, beeps and hisses when somebody calls, and lines spoken on deck are only read.

## 9.0.0-rc.62

### TETHER 0.32.0: The Frontier

- Squad orders on a tactical map, vehicles you call in, a Kestrel to fly, and a war across the eight arenas. [How it plays](docs/roadmap/tether-frontier.md).

### Lighting that can't be lost

- Standard and physical materials no longer turn black when the browser loses three's table for shiny surfaces. An average stands in, and the table is read back and sent again. This guards against the likely cause of Curbside's black streets on an iPhone, which is not proven.
- `GameSky` and the reflection probe check a new environment on the GPU before the materials get it. A broken one is refused and baked again.
- `lightingHealth`, `GamePipeline.lighting`, the debug panel and the session report say what was found. `npm run test:lighting` makes the faults on purpose.

### Pipeline and music

- `GamePipeline` takes a `ClusteredLightManager` with `attachClusteredLights()`, and `unhideFromPrePass()` undoes `hideFromPrePass()`. Preparing shaders no longer draws empty meshes.
- `MusicDirector.resetCombat()` forgets the last match.
- The Render Lab no longer shows an empty frame each time it changes its resolution.

### Curbside

- Opened from an iPhone's Home Screen and turned, it fills the whole screen.

## 9.0.0-rc.61

### Storm Rescue 1.1.0

- Storm Rescue has an address: [deeek.org/fresnel-engine/storm-rescue/](https://deeek.org/fresnel-engine/storm-rescue/). `npm run build:storm-rescue` builds it on the packed engine, the way `npm run test:external` checks it.
- People in the water swim to the boat and climb in, and people ashore run and swim to it. Nobody jumps across any more, and taking someone from the water no longer stops the game.
- The storm darkens sky and sea together, the wake is torn foam, waves wash up the shore, and rain is fine and uneven. The game starts faster.
- On a phone nothing overlaps any more, upright or sideways, for right and left hands. Esc and the gamepad work all through the settings, and looking round never sticks to a finger that is gone.

### Sea, sky and terrain

- `StormSea` takes the weather's fog with `setFog()` and mists towards the horizon. `StormSea` and `FoamField` draw tighter foam round rocks, and calmer rings.
- `GamePipeline` and `GameSky` take `fogNightFloor`, `horizonHaze` and `horizonHazeColor`. Only a game that asks for the haze pays for it, with the pipeline setting `horizonHaze`.
- `TerrainSystem` takes `swash`: waves run up the shore and leave wet sand (`setShoreSwash`). Generated textures and terrain heights are computed faster.

## 9.0.0-rc.60

### Music: Songs you write, and a score that follows the game

- `song()` turns a song sheet (chord names, scale degrees, patterns, form) into music for `ProceduralMusicEngine`.
- `AdaptiveScore` changes piece at the bar, adds and removes layers with tension, and plays stings in key and on the beat. `Mixer` has channels, ducking and a limiter. See the [Guide](docs/GUIDE.md#hands-and-feet-on-things-that-move).
- The music engine has named beats, a second melody, sidechain, swing and a cap on voices. New sounds: a drum kit, guitar, brass, organ and string basses. Held notes take less audio work.
- `measureLoudness`, `measureSpectrum` and `guessKeys` measure a rendered piece.
- Studio's music editor offers the new sounds, beats and parts.

### Fixed

- A drum could let one sample of noise through at full strength, heard as a click.
- The mouse press a browser sends after a tap no longer lands on something the tap has just uncovered, such as a slider on a sheet that opened.

### Curbside: Its own music

- 36 songs on nine stations and a theme for every place. [How it is written](docs/roadmap/curbside-music.md). `npm run test:curbside:music` renders and measures every piece.

## 9.0.0-rc.59

### Storm Rescue: a whole game on the published package

- Storm Rescue is a complete boat rescue game in `external/storm-rescue`, built only on the published package: a rising storm, eight people to bring in, a choice, two endings, and keyboard, touch and gamepad controls. [What it checks](docs/roadmap/external-game.md).
- `npm run test:external` packs the engine, builds the game outside the repository, plays it to an ending on WebGL 2 and WebGPU, then checks offline play, an update and a roll back with the checkpoint kept. It runs in CI.

### Sea, boats and sky

- `StormSea` is an open sea that goes from calm to storm, breaks on a coast and takes searchlights and lamps at night. `FoamField` leaves wakes and foam on the water.
- `BuoyantHull` and `HullWater` float boats of any size on any water with a height.
- `CloudSheet` is a cheap sky of clouds for phones.
- `TerrainSystem` takes `palette`, `snowLine`, `rockAt` and `floor`.

### Offline play for any game

- `fresnel-engine/offline` and `fresnel-engine/vite` give any game offline play and safe updates. A downloaded release opens at the next launch, and a window that is already open keeps its own files. Curbside and TETHER use them too.

### Music

- `MusicDirector.setLayer` turns one layer of the score on or off from game state.

### Fixes

- Volumetric clouds at night are no longer tinted pink by a sun that has set.
- Rain close to the camera fades out and stays thin.
- A cast of characters that holds nothing no longer requests `weapons.glb`.
- Prewarming skips a hidden mesh that has no geometry yet, instead of logging warnings.

## 9.0.0-rc.58

### UI kit: Your own look and sounds

- `MinimapRadar` takes a `theme` and can draw without a frame (`frameless`). Markers can carry a letter and a shape, and stay on the rim when they are out of reach.
- `MenuNav.feedback` reports each step and press, so a game can give its menus sound in one place.
- `classSetter` joins the writers that touch the page only when a value changes.
- `SettingsSheet` rows can carry a line of explanation.

### Curbside: One interface

- Every screen of the game, from the title to the driving display, is made from one set of colours, type and parts. [How it is made](docs/CURBSIDE_INTERFACE.md).
- `npm run test:curbside:screens` checks every screen at six sizes, without starting the game. It runs in CI.

## 9.0.0-rc.57

### Hyper foliage: a whole place from two materials

- `FoliageField` plants a whole place from two materials and one set of shared tiles: 35 kinds of tree, palm, shrub, hedge, flower, fern, grass, boulder, log and stump. Plants sit in cells, with three levels of mesh up close and pictures of the trees beyond. It has a budget for every quality tier and handles seasons, snow, wet leaves, wind and sun through the leaves. It is experimental for now. See the [Guide](docs/GUIDE.md#hands-and-feet-on-things-that-move).
- `WindField.setDirection` turns the wind.
- `PropInstancer` and the city map builder can leave out prop kinds that something else draws.

### Curbside: One file for each place

- Everything that makes a map itself (names, light, sky, traffic, sounds, races, planting) is now one definition in `examples/curbside-city/places/`. The Studio, the title screen, the After Hours poster and the replay page pick a new place up from there. [How to add one](docs/curbside-places.md).

### Tests

- The check of the code in the guides takes about a quarter of the time, so a busy machine no longer runs into its limit.

## 9.0.0-rc.56

### Compatibility: What you can rely on

- Every export is listed as supported or experimental in `scripts/api/api.json`, which ships with the package. A supported one can't go without being deprecated first. The [policy](docs/roadmap/compatibility.md) covers versions, deprecation and saved files.
- `deprecate()` warns once, in development only. `keepOriginal()` copies a save you can't read before you write over it.
- After adding or removing an export, run `npm run api`. A unit test fails until you do.

### Saves: Fixed losses

- `SaveStore.reset()` no longer destroys a save from a newer version. A save with damaged fields is copied before it is rewritten.
- Opening a world from a newer Fresnel leaves it untouched. Replacing a world keeps the old one until the new one is saved.
- Files from a newer Fresnel say so instead of looking damaged.

### Studio: Drafts are kept

- A street or music draft that can't be opened is kept, and Studio Home can export it.
- Undo in Director no longer writes one world's project over another's draft.

### Checks: Old files and the package

- A saved file of every format version is opened, updated and written back, and a newer one is refused safely.
- `npm run test:package` imports every export as a value and as a type, then runs a production bundle.

## 9.0.0-rc.55

### Phones: Losing the graphics

- `RendererRecovery`, with `recoveryStores`, `releaseGpu`, `releaseThenGo` and `showRendererLost`: when the browser takes the GPU away, progress is saved first and the game recovers once by itself. A second loss soon after asks the player instead of looping. A hidden page waits until it is shown.
- `FirstPicture` checks that the canvas shows something once a menu has uncovered it, and refreshes it if not.
- Curbside and TETHER both recover this way. TETHER rebuilds its picture without reloading the page.

### Phones: Touch and sound

- `delegateTaps(root)` makes ordinary `click` buttons answer a second finger. `eventTime(e)` gives the time an input event really happened.
- A tap in a slow frame was read as a long press and dropped. Taps are now timed by the browser's own stamps.
- Sound comes back after a phone call or Siri, after a refused resume, and when a phone returns with a stopped audio clock (`suspendWhenHidden`, `MusicDirector`).
- `npm run test:curbside:phone` and `npm run test:tether:phone` check second thumbs, turning, the background and a lost renderer at a phone's size. They run in CI, in Chromium. No phone has run them yet.

## 9.0.0-rc.54

### Pictures: A wrong picture now fails

- `npm run test:visual` compares 13 fixed scenes with approved pictures on WebGPU and WebGL 2: Render Lab, hyper foliage, every Curbside map by day and by night, TETHER, Bay and three Studio viewports. It runs on every push to `main` and every pull request, and nothing is published until it passes.
- A failure shows the approved picture, the new one and the difference side by side. `--approve` keeps the new one. After a failed run in CI, download its pictures and copy the ones you meant into `scripts/visual/approved/`.
- `npm run test:visual:self` breaks a model and a material to prove the check notices. Small or thin things can still go missing unnoticed: [what it can miss](docs/roadmap/support.md#compare-pictures).

### Studio: Touch

- A second finger or an interrupted touch cancels what the first finger began. Pinching no longer selects, plants, erases or sculpts anything.
- Taps act when the finger lifts, and two fingers move the camera while you sculpt. An interrupted drag puts the object back.
- A world's view no longer changes size when the status line under it does, so a tap lands where you aimed it. Trouble with saving comes first in that line.
- `npm run test:studio-touch` drives both editors with touch events, damaged models and a tab that dies mid-edit or mid-import. It runs in CI too.

### WebGPU: Missing trees on some graphics cards

- Chrome 153 refused some shaders on an NVIDIA Quadro P1000, so Curbside's far oaks, birches, spruces and maples were missing there. The engine now writes those shaders another way, on every tier and in every game.

### Tests: Worlds and Director

- Crossing world tiles gives back every geometry, texture, body and model on each lap.
- A Director take looks the same at any frame rate, replayed or scrubbed backwards.

## 9.0.0-rc.53

### CI: The game and Studio checks run on every change

- Touch, sound, offline play, updates, Studio, worlds, Director, music and Curbside's maps were checked by hand. They now run on every push to `main` and every pull request, and nothing is published until they pass. A full run takes 10 to 13 minutes, from 16.
- One job updates the original Curbside 0.74.2 to this one, offline too, with its saves.
- The browser checks draw in software and need no display. `FRESNEL_GPU=1` runs one on the machine's own GPU, and `CHECK_RESULTS=dir` saves a picture of each page as the check ends.
- The second-thumb check on Curbside's camera button taps at a finger's pace. It used to wait for the page between touches, which on a slow frame made the tap a long press.
- `npm run build:site` builds the showcase and both offline games without the typecheck. `npm run test:studio-signals` and `npm run test:studio-authoring` name two Studio checks that had no command.
- The [support matrix](docs/roadmap/support.md) lists what is still left to a person: listening, speed and heat over time, installing on a phone, and Safari.

### Replay: Your own After Hours runs again

- The page looked for Curbside's saves in the wrong place and always showed the example route.

## 9.0.0-rc.52

### Traffic, crowds and bodies cost the processor less

- `TrafficSystem` takes 62–79 % less time a step on Curbside's maps, and everything the simulation does in a phone's City street about two thirds less. Measured on a build machine, not a phone. Every car and person ends up in exactly the same place as before.
- Two thirds less garbage a step in scenes with people, and 88 % less for DMS characters.
- `RoadGraph.edgesNear` finds the roads within a distance without trying them all, and `nearestLane` uses it. `SpatialHash2D.gather` fills a list you keep.
- `hypot2` and `hypot3` (`src/core/math2d.ts`, inside the engine) give the same bits as `Math.hypot`, faster.
- `npm run bench:sim` times traffic, people, police, street scenes and DMS characters in about half a minute. With `--against` it compares two checkouts and fails if they simulate something different. [Figures and what was slow](docs/roadmap/simulation-cost.md).

## 9.0.0-rc.51

### Hyper foliage: biomes, undergrowth and cross-faded trees

- `buildBiomeSystem` (`hyperBiomes.ts`): mountain pines, dead snags, coconut and fan palms, and three kinds of boulder, two shapes of each tree, drawn from two packed texture atlases.
- `buildHyperUndergrowth` (`hyperUndergrowth.ts`): grass, tall grass, shrubs, hedges, flowers, groundcover and ferns, each at most 120 triangles a clump.
- `buildHyperForest` trees fade between their detail levels without popping, vary in posture and colour, and use about half the triangles up close.
- The traffic-jam test is one file per map, so the maps run side by side.
- The browser smoke test covers the hyper foliage page, and fails when `--only` matches no page instead of reporting it clean.

## 9.0.0-rc.50

### Curbside: Half the shader building while loading

- Two reports from an iPhone on RC49 gave 11.3 s and 22.5 s to load, and showed where: 6.5 s and 11.2 s of it building shaders on the main thread, next to nothing waiting for them to compile.
- Instanced meshes that draw one material alike share one shader build (`instanceTwins.ts`, WebGPU). three gives each a build of its own, for the same code. A mesh gets the first one's result with its own matrices and colours in it; one that holds more of its mesh (motion vectors, `range()`) is built as before.
- `TrafficSystem`: one paint material for every car model, instead of an identical one each.
- Curbside's phone tier reuses 175 builds. Building takes about half as long in the software renderer (13.8 s to 6.9 s); phones are still to be measured.
- `?instanceTwins=0` turns the reuse off, and `=check` builds both ways and compares them; `npm run probe:load -- --query=instanceTwins=check` prints the result. The session report counts the builds reused.

## 9.0.0-rc.49

### Curbside: Loading steps in the session report, and less to compile

- `SessionRecorder.loading`: a game that times its own loading puts the steps in the session report. `npm run session` prints them. An iPhone took 77.5 s to load RC48, and its report couldn't say where.
- `sharePipelines` (`src/webgpu/core/sharedPipelines.ts`): materials with the same shaders and state share one WebGPU pipeline. three compiled each one again when settings that change nothing differed. Curbside compiles 126 pipelines on the phone tier, from 146.
- `addSeeThrough(…, { opaqueShadow: true })`: a material's shadow pass runs only the cut, not the whole colour for an alpha it doesn't use. Curbside's shadow shaders are 34 KB, from 173 KB.
- The sky's moon map bakes about eight times faster, to the same bytes.
- `GamePipeline.prewarm` also returns `drawMs`, `gpuWaitMs`, `shared` and `compiledDuringBuild`. `compileWaitMs` no longer includes the wait for the GPU after the first frames, which is `gpuWaitMs`.
- `npm run probe:load`: Curbside's loading steps from a built `dist-demo/`, with `--profile` for the functions behind them.
- `GamePipeline`: when the governor changed the resolution, the frame just drawn was wiped and an empty one shown. The change now waits for the next frame, just before it draws. Fresnel Bay showed it on slow devices.
- The offline editions start a downloaded release on the next launch, unless another window is still open.

## 9.0.0-rc.48

### Curbside: Audit, blank-scene check and session reports

- The [production plan](docs/roadmap/production-plan.md) through Fresnel 12, revised after an audit, and a [support matrix](docs/roadmap/support.md) of what is claimed, what checks it and what nobody has measured. A unit test keeps the matrix to checks that exist.
- `SessionRecorder` (`src/core/sessionReport.ts`): a play session as a file, from `DebugDiagnostics` (**Save session**). `npm run session -- report.json --fps=30 --minutes=15` reads one and fails when the frame rate wasn't held to the end.
- `SaveStore` copies a save it can't use, from another version or damaged, before writing over it, and restores a version's own copy when that version returns. A save there is no room to copy is left alone.
- The browser smoke test looks at the 3D canvas without the HUD and fails on a blank one (`scripts/scene-check.mjs`, checked by `npm run test:scene`). A lost renderer is reported separately. `--blank` puts the scene out to see it fail.
- `GamePipeline` no longer clears the visible canvas while it recompiles for a changed setting or tier. The new check found it on its first full run: every game went black for that moment, on both renderers.

## 9.0.0-rc.47

### Curbside: Recorded sound, and emergency vehicles that keep to the road

- `SoundKit` (`src/audio/soundPack.ts`): recorded sounds from one packed file, placed around a listener, with a random take and pitch each time, limits on how many play at once, and loops that live as long as they are asked for each frame. `play` and `loop` return false until a sound is there, so a synthesised one can stand in.
- `playEngine` and `engineMix`: an engine from steady recordings at known firing rates. `CarEngineAudio.synthLevel` turns the synthesised engine down under it.
- `RoadGraph.nearestLane` and `roadsBetween`, and `TrafficSystem.dispatch`, `pursue` and `endCall`: send a car from traffic to a place by road, with priority at junctions and past queues.
- `GlowSprites.nearness`: light flares shrink as the camera comes close.
- `scripts/audio/curbside-sounds.mjs` generates Curbside's takes with ElevenLabs and packs them.

## 9.0.0-rc.46

### Curbside: motion and effects

- `GameCameraRig.feel` (`ChaseFeel`: `surge`, `speed`, `lean`, `shake`) makes the `chase` view answer to acceleration, speed and turns. It is null by default, which keeps the plain follow exactly as it was.
- `GameCameraRig.kick(x, y, z, metres)` knocks the chase view along a direction and lets it spring back. It needs `feel`.
- Curbside's tyre smoke, dust, spray and crash sparks now draw through the engine's `FxParticleBatch`, in the same single draw as its fires and explosions, with a limit per second so a blast always finds room.

## 9.0.0-rc.45

### Curbside: streets

The new street parts are in the engine's urban kit, so any map can use them, and maps made in Fresnel Studio get them from their roads.

- `createKerbs(lines, options)` lays kerb stones along any lines, merged per square of the map for culling. A point's `drop` lowers the stone, and `paint` colours it. `buildKerbGeometry` is the same without a material.
- `streetWear(colour, inputs)` paints a road's wear into its own shader: aggregate, oil, gutter grime, litter and drain grates. No extra draws or textures.
- `puddleOverlayNode` mirrors a street of walls, lit windows and sky, and its puddles have a softer shoreline. Its arguments are the same. `evalPuddleMaskCpu` follows the new shoreline.

## 9.0.0-rc.44

### Curbside: people

The people are the engine's humanoid model (characters kit, `src/assets/humanoid`), so any game, and the Director in Fresnel Studio, gets the new bodies from `buildHumanoid`.

- A part can bend with a second bone: `HUMANOID_BLEND` on its geometry, `_BLEND` in the GLB. `CharacterBatch` and `mergeRigidParts` both read it. GLBs without it work as before.
- Parts carry baked shade as vertex colours (`COLOR_0`). `CharacterBatch` multiplies it into the outfit colours.
- `HumanoidBodySpec` takes `sleeves`, `jacket` and `soles`. The `badge` slot also colours eyes, zips and light soles, so give a body's palette a `badge`.
- Two new clips, `IdleHip` and `IdleFold`, and `Idle` is 6 s long. `CharacterBatch` gives each unarmed person one of them when the model has them.
- `CharacterTemplate.bindInverse`: crowd meshes are now stored in model space. A template passed in without it keeps meshes in their bones' frames.
- A near person is about 3,000 triangles (1,400 before), a far one about 600 (480 before).
- Part names changed where parts were joined: `torso` is the whole shirt, `sleeve` and `leg` replace `arm`/`forearm` and `thigh`/`shin`, and `abdomen` is gone. A game that hung each part on its bone as a plain mesh must now call `mergeRigidParts` on the rig, or legs and sleeves will not bend. Fresnel Bay's walkers do, which also takes them from a draw per part to one per walker.

## 9.0.0-rc.43

### Curbside: cars

The new car, window and sky-light finishes are part of the engine, for any game to use:

- `finishCars(root, sky)` (vehicles kit, `src/assets/carFinish.ts`) coats the engine's own car materials, once, before they compile: a reflected sky, skyline and street lamps worked out in the shader, with no texture and no extra draw. `CarPartMaterial.roundness` is what curves the panels (0, the default, leaves them as modelled).
- `CarShade` (vehicles kit) draws the shade under up to 96 cars in one instanced draw.
- `finishBuildings` and `wallLayout` (urban kit, `src/world/facadeRooms.ts`) give `MapCityBuilder` walls windows with rooms behind them. They were Curbside's in rc.41.
- `worldSkylight` (urban kit, `src/world/skylight.ts`) gives a world's materials their own share of the environment light. It was Curbside's in rc.42.
- `drawCarLights`: headlight pools have a bell cross-section and fade out before their far edge. `carLampsOf` measures where a model's lamps are, for `CarDims.lamps`, and `GlowSprites.lampFacing` hides a lamp's flare from behind.

## 9.0.0-rc.42

### Curbside: light and shade

Curbside has a time of day and a grade of its own in `examples/curbside-city/curbsideLook.ts` (`CURBSIDE_SKY_KEYS`, `CURBSIDE_GRADE_TUNING`). The hours, the sun's path and the night are still the original's; by day the sun is about half as strong again over half the fill, with the exposure set to match. The world's materials take 16% of the sky's environment light (`worldSkylight`, which replaces `worldWithoutIbl`).

- `GameSky` takes `skyKeys`: a game's own keyframes for `timeOfDay: 'keyframes'`. Without them it uses the original's, as before.
- The shade at the foot of a building is one instanced draw. Screen-space contact shadows are off in Curbside, because they streaked walls lit at a grazing angle.

## 9.0.0-rc.41

### Curbside: Buildings with rooms in them

The City's walls no longer use the tiled window texture. `examples/curbside-city/buildingFinish.ts` lays out whole bays and floors for each wall and follows the view ray through the glass into a room, all in the wall's own shader: no texture reads, no extra draws and no extra triangles. It sits under the wall's existing features, so craters, mist, lamps and the see-through cut still work.

- `?walls=0` keeps the old window texture, for comparison. `?detail=0` leaves the shopfronts out.
- Coping, ledges and tower fins are one instanced draw, packed within 110 m of the camera on phones and 150 m elsewhere.

## 9.0.0-rc.40

### Studio home, and uploads only when data changed

Open every editor and every project in this browser from one page, with Curbside and TETHER first. Import and export maps for both games there.

- Vertex and instance buffers are sent to the GPU only when their `version` changed or an update range is pending. three re-sends dynamic buffers on every render call. Set `needsUpdate` after writing to an attribute's array, or pass `skipUnchangedAttributes: false` to `createGpuRenderer`. `scripts/attribute-upload-probe.mjs` measures the uploads and lists buffers written without `needsUpdate`.
- `EngineLoop` no longer runs twice a frame after a frame callback stops and restarts it.
- Studio editors keep work they used to lose: TETHER maps that are not playable yet, terrain on TETHER maps, Curbside drafts when storage is full, restored scene drafts, and world edits when a save fails.

## 9.0.0-rc.39

### Playtest and publish Director campaigns

Review route and story checks, inspect live objectives and review a test log. Publish a portable .fdirector campaign with the street map, scores, cinematics and voice clips.

## 9.0.0-rc.38

### Director campaign progression

Order missions, require earlier jobs and continue from the last completed objective. Test Lake’s three-part Dead Air campaign takes a pirate station back on air.

## 9.0.0-rc.37

### Director audio and subtitles

Add timed voice clips, effects and captions. Attach Studio scores to the opening, driving and pursuit phases.

## 9.0.0-rc.36

### Direct the cast in Curbside

Stage characters and vehicles, choose animations and costumes, and play the opening on location before dialogue begins. Pause or skip a shot and return to the driving camera.

## 9.0.0-rc.35

### Director camera timeline

Preview camera tracks in Studio. Scrub between shots, frame an actor, change focal angle and move through cuts or eased transitions.

## 9.0.0-rc.34

### Branching conversations

Write radio dialogue in Director, connect replies and let the player choose a route. Dead Air has a shortcut to the broadcast deck.

## 9.0.0-rc.33

### Studio Director missions

Create missions on four Curbside street maps. Place, order and test objectives, set time limits and rewards, and require a stop, escape, arrival on foot or drive through a marker.

## 9.0.0-rc.32

### Music in Fresnel Studio

Compose with the Exo Genesis piano roll, section arranger and drum sequencer in Studio. Open Night Ferry, change the melody and attach a copy to a classic scene for playback. Music JSON imports and exports separately, and scene exports include the attached score.

## 9.0.0-rc.31

### Campaign objectives

Live driving and combat events advance job and frenzy counters. Named objectives reserve nearby actors from the existing pools, follow the remaining targets on GPS and reject unrelated events. Combo challenges use the highest chain. Chaos Run receives score awards once.

## 9.0.0-rc.30

### Campaign transfer rehearsal

The showcase now uses a separate copy of campaign progress. A replacement installed at the classic path copies the old wallet and four map saves once, keeping the source for rollback. Other installations retain separate profiles. In Curbside Studio, use Activities to edit existing jobs, dialogue, races, payphones, package locations and timed challenges.

## 9.0.0-rc.29

### Battery saver

Switch to a 30 FPS display cap during play while retaining the fixed 60 Hz simulation. Turning it off restores the normal display rate.

## 9.0.0-rc.28

### Camera comfort

Reduce shake and flashes in Display or Settings and Save. The game starts with the device preference for reduced motion and remembers your override.

## 9.0.0-rc.27

### Rain and reflections

Wet asphalt catches the sky at grazing angles. Rain changes the reflected colour and roof lights. Phone shaders skip rain ripple calculations.

## 9.0.0-rc.26

### Traffic and pursuit

Police follow the actual rear bumper, disengage after ramming and search in sectors. Traffic slows near wrecks. Pedestrians react based on distance, bravery and where they are looking.

## 9.0.0-rc.25

### Blender fleet

All 25 vehicle types use one Blender pack. Traffic and police wheels turn with their signed travel. The smallest distant proxies omit wheels.

## 9.0.0-rc.24

### Regional scenery

Low Key and Northridge now start at their authored locations. Look for locally planted vegetation and new landmark models. Custom test drives use your chosen spawn.

## 9.0.0-rc.23

### City districts

Five districts have distinct gateway signs, lighting and new planting. The Curbside inspector can show an orbitable 3D preview of street props.

## 9.0.0-rc.22

### Test Lake

Start on Main Street facing the new gateway. The Studio map includes lakeside planting, a wooded avenue and a mountain skyline.

## 9.0.0-rc.21

### World authoring tools

In Studio Worlds, select several objects, rotate or resize them, duplicate a group, snap to a grid and scatter a grove. The classic importer can now open multi-megabyte models.

## 9.0.0-rc.20

### Curbside Studio

Open any of the four maps in Studio. Find and replace street props, adjust buildings, move roads and test-drive the draft with separate progress. Studio Worlds also opens Blender models and stores them in portable world files.

## 9.0.0-rc.19

### Curbside 0.85.0 · Patrols and explosions
- A witness report now carries the same heat as a direct sighting. Minor collisions cool faster. Patrols search the last known position at one and two stars. Stay hidden to fill the turquoise bar, or leave the circle to fill it twice as fast.
- Vehicle explosions now throw jets of flame and debris, push dust along the road and leave a wind-driven column of smoke. Chain reactions share the particle budget.

## 9.0.0-rc.18.2

### Curbside audio, settings and vehicles
- Sound starts on the first tap or key press. Settings now has a saved Sound switch, a test chime and larger controls. Swipe to scroll while Done stays in reach.
- Curbside 0.84.2 loads the eight Blender replacement models by default across normal play, After Hours and the offline edition. The showcase cover and Street Detail button now open the same teal sports car. Race rules, driving physics and the other vehicle types are unchanged.

## 9.0.0-rc.18.1

### Distant foliage and traffic
- Fresnel keeps the wind weights, paint, decal coordinates and wheel pivots that Curbside uses on distant meshes. The simplifier copies linked vertex data from a single sample per cluster, so a part ID stays paired with its original color. Instanced traffic state still comes from the culler.

## 9.0.0-rc.18

### Park gardens and breakable storefronts
- Curbside 0.84.0 adds planted flower beds, textured lawns and mulch, and visibly falling shop signs, balconies and trim. It also fixes folded legs after knockdowns, solid utility poles on Low Key, phone HUD overlaps and the three-cooler route in Shore Leave.

## 9.0.0-rc.17

### Street windows
- Curbside 0.83.0 adds four district-weighted shop interiors with view-dependent depth and night lighting, rebuilt Blender arcades and a single instanced window draw.

## 9.0.0-rc.16

### Wind in the canopy
- Curbside 0.82.0 animates Blender palms, flowering trees and hedges from wind and local storms. Rooted trunks and hard surfaces stay still, and existing plant batches keep their draw counts.

## 9.0.0-rc.15

### Portable Studio worlds
- Studio exports whole worlds as `.fworld` files and imports them into new slots. Concurrent saves detect conflicts and offer a recoverable copy.

## 9.0.0-rc.14

### Eight-car garage
- Curbside 0.81.0 adds pickup, taxi, police SUV and wagon models. All eight Blender cars have visible interiors, wheel travel fitted to the model, and progressive impact deformation in sport mode.

## 9.0.0-rc.13

### Street materials
- Curbside 0.80.0 adds four original Antigravity textures to Street Detail. Asphalt and concrete respond to wetness, brick follows the wall mask, storefront metal has brushed grain and glass and paint pick up edge highlights.

## 9.0.0-rc.12

### Street lighting
- Curbside 0.79.0 uses warm white streetlights, dipped beams that soften and spread at low speed, brake reflections tied to wetness and contact shadows fitted to each vehicle.

## 9.0.0-rc.11

### Phone frame pacing
- Curbside 0.78.0 reduces distant scenery and then internal resolution under sustained pressure on phones. Battery mode caps rendering at 30 fps and preserves 60 Hz physics.

## 9.0.0-rc.10

### Wet streets
- Curbside 0.77.1 reduces neon saturation and removes the repeating ripple pattern on wet asphalt. The reflection uses one filtered texture sample in the existing instanced draw.

## 9.0.0-rc.9

### Curbside Street Detail
- Neon signs cast soft reflections on wet roads in regular play and After Hours. Dry streets and overhead views show a fainter reflection.
- Choose Street Detail to drive four new Blender vehicle designs past balconies, lunch counters, projecting signs and flowering trees. See [Curbside 0.77.0](docs/roadmap/curbside.md) for the mobile limits and asset pipeline.
- Break glass and scatter masonry and torn panels on impact. Damage clears storefronts around the breach.
- Use the camera, pause, map and action buttons while steering with another finger. Preserve quick taps between updates.

### Studio
- Fixed a missing startup call in the published Worlds page. The showcase browser check now opens a sample and enters Play.

## 9.0.0-rc.8

### Studio Worlds
- [Edit a tiled world](docs/roadmap/studio-worlds.md) on a phone or desktop. Paint across borders, move objects between tiles, undo a stroke and play through a streamed neighbourhood.
- Save changed tiles in IndexedDB. Recovery retains the last complete save and edits made during a write stay dirty. Classic Studio remains available for single scenes.

## 9.0.0-rc.7

### Unified weather
- Drive through a passing shower, a rotating tornado or a snow squall in Curbside. Local gusts, tyre grip, surface memory, visibility and audio follow the same moving front.
- Switch weather in Cloud Lab and inspect the funnel from the valley. Local volumes and distant decks now use per-ray depth estimates. Reflections and sky probes sample a compact version of the cloud lighting.
- Use [StormFront.weatherAt](docs/cloud-formations.md#sample-the-weather) in a game. Storm resolution, sample count and lighting cadence now adapt to frame cost.

## 9.0.0-rc.6

### Living storm fronts
- Grow, pause and scrub three interacting cloud cells in Cloud Lab. Adjust humidity, rain and wind, enable internal lightning and fly into a shower over the valley.
- Render rain shafts and cloud towers in one depth-clipped pass. Two indirect lighting passes and atmospheric scattering also improve single clouds.
- Attach a [StormFront](docs/cloud-formations.md#add-a-storm-to-a-running-scene) to GameSky, feed it a weather cycle and sample local rain at the camera or anywhere in the world.

## 9.0.0-rc.5

### Cloud generator
- Generate, orbit and fly through four seeded formations in Cloud Lab. Adjust the light, wind and erosion and save a PNG or a repeatable link.
- Use [CloudFormation](docs/cloud-formations.md) in a GameSky scene. The optional local volume shares the sky’s sun and clips against scene depth.
- World decks now calibrate coverage against the weather tile, project thin mid-level shadows and reproject using cloud distance and wind. Cirrus is visible from above.

## 9.0.0-rc.4

### Shared playback, mobile detail and recovery
- Inspect game routes in 3D, scrub the speed plot and compare delayed network clients. Studio preserves concurrent edits in recoverable drafts.

## 9.0.0-rc.3

### Curbside After Hours
- Drive three dusk contracts and chase a replay of your best run. Try sport handling and adaptive phone weather, or install the standalone game.

## 9.0.0-rc.2

### TETHER orbital deployment
- Play Nightfall Array with touch, controller or mouse. Capture relays, rank up locally and take the standalone edition offline.

## 9.0.0-rc.1

### Engine showcase and package checks
- Explore seven scenes from rendered previews and test the packed library with strict NodeNext and Bundler imports.
- Import createReachLayer from fresnel-engine/characters. Studio checks a selected mesh before applying a shader or importing a graph preset. Failed checks preserve the previous preview.

## 8.23.0

### Road performance
- Compare dry and wet chase-camera runs with CPU and GPU percentiles, hitches and the slowest 60 frames.

## 8.22.0

### Relay Lab
- Compare predicted and accepted motion through delay, a large jump and a dropped connection.

## 8.21.0

### Amber Reach
- Fly over a streamed landscape, inspect the tile budget and jump 4,096 km to test relocation.

## 8.20.0

### Studio signals
- Edit material graphs and time a gate sequence with waits and actions, then play the result.

## 8.19.0

### East Quay crossing
- Open or close the shortcut to reroute pedestrians around planters and each other.

## 8.18.0

### Walk, turn and reach
- Blend a walking approach with a targeted hand press at three heights and inspect contact at half speed.

## 8.17.0

### Recovery in eight directions
- Try a protective side step at 32 N·s or change direction and replay in slow motion.

## 8.16.0

### Wet handling
- Test load transfer, individual tyre grip, suspension travel, impact dents and repairs on the quay.

## 8.15.0

### Moonlit water
- Follow moonlight across waves and watch rain soften the reflection.

## 8.14.0

### Salt garden
- Explore a sculpted shoreline with wet sand, boulders, flowering succulents and wind-driven palm fronds.

## 8.13.1

### Live performance counter
- Open Options in Fresnel Bay and enable FPS and CPU/GPU time. The counter remembers your choice and stays clear of touch controls.
- Read frame rate and main-thread work twice a second. GPU time uses completed render queries when available. A missing reading shows N/A.

## 8.13.0

### Inside the coupé and beyond the quay
- Drive from the cockpit with working instruments. Tap Chase to switch cameras without leaving the car.
- Watch sunset over the boats, then see the changing sky on the coupé. Reflections follow the car and respond to time and rain.
- Inspect the flower shop’s masonry, shutters and illuminated windows. Fly through the grove above the bay to see the new pines, meadow and rocky slopes.

## 8.12.0

### North Quay by road and sea
- Orbit the new coupé, then drive it past the waterfront market. Inspect the wheel arches, tinted glass and rear lamps, plus new van and traffic details.
- Visit the shops after rain, watch seven moored boats move with the waves and see the lighthouse sweep the bay at dusk.
- Set the reflection probe face size to 64, 128 or 256 pixels. The four waterfront views share one capture of the district.

## 8.11.0

### Protective steps and Tidewalk
- Try a physical recovery step, then a stronger shove with an optional assisted get-up. Tap 1× to watch at half speed.
- Walk up five stairs, turn, slow down a ramp and stop beyond uneven flagstones. Use createRouteLocomotion to plan footsteps on a custom path.
- Orbit the athlete in Portrait to inspect the new face, hair, textured clothing and footwear. Soft shadows follow the body during a fall. Cinematic depth of field now supports focus closer than one metre.

## 8.10.0

### Rain on the quay
- Compare the original finish with wet stone, asphalt and timber in Bay. Phone and Low use one layer of raindrop rings.
- Attach the new [wetGround](docs/roadmap/rain.md) shader feature to standard node materials. Control wetness, daylight and elapsed time without recompiling shaders.

## 8.9.1

### Smoother recovery and a closer look at movement
- Choose a shove direction and strength in Fresnel Bay. The planted controller absorbs the impulse with knees, arms and torso, then keeps moving after the three-second score.
- Try **Walk & jog** to follow a detailed character through a 15.2 m walk, jog and stop. Drag to orbit or replay the route. Background pedestrians use shorter strides to reduce bounce.

## 8.9.0

### Standing balance and stricter recovery checks
- Try **Balance shove** or **Stand for 60 s** on the east jetty in Fresnel Bay. The new planted posture controller uses hip and ankle feedback with relaxed arms. The readout shows chest tilt and external assistance.
- `createBalanceTrial()` now defaults to planted balance. Pass `'learned'` to replay the old damped controller. All profiles require both feet, a standing state and less than 5° tilt throughout the final half second to score held. Ordinary DMS and game defaults remain unchanged.

## 8.8.0

### A shared storm cycle for Curbside and Tethered
- Launch a 90-second storm from Bay or the showcase. Watch road traction change in Curbside and camera-following rain in Tethered. Ordinary game links keep their defaults.

## 8.7.0

### Server-confirmed pier access and room snapshots
- Trusted relay rooms check pier distance, send state when you reconnect, and can persist the gate across restarts using SQLite. Leave the relay blank for local tabs.

## 8.6.0

### Adaptive quality under mobile resolution caps
- Bay can scale graphics below its mobile cap when the device falls behind. See the current level and drawing size in Options. Comparisons remain fixed for the full flight.

## 8.5.0

### Colliding pier fragments
- Break the gate, watch 30 pieces tumble and settle, then kick the debris again. Fragments stay local while visitors share the cleared route.

## 8.4.0

### Compare unassisted DMS responses
- Run Stock trial and Damped trial for the same 25 N·s side push. Inspect the final posture and measured assistance. Existing game balance settings stay unchanged.

## 8.3.0

### Stream North Ridge above Fresnel Bay
- Use North Ridge in Options to fly over 2.048 km of rolling uplands with camera-driven detail, stitched tile edges and instanced vegetation.

## 8.2.0

### Studio prefab libraries and visual rules
- Save a hierarchy as a portable prefab and insert copies with independent identities. Open Try visual rules and walk through the checkpoint. Studio Play can open or tint boxes in response to approach, jumping, time or startup.

## 8.1.0

### Coastal lighting, water and textured streets
- Choose Evening walk in Bay to inspect the granite, asphalt and cedar finishes. Phone and Low skip all three image downloads. Rain and wind change the ocean reflections and foam.

## 8.0.0

### Fresnel Bay and on-device graphics comparisons
- Explore the waterfront from the showcase or edit its 804-node district in Studio. Medium through Ultra sample a 3D cloud field. Phone and Low use a three-layer sky.
- Compare a fixed rainy flight on the same device. Read the last four results in Options or export 600 raw frame intervals for each run.
- See the Bay walkthrough on the showcase homepage for the 7.53–8.0 walkthrough, verification steps and remaining device checks. The experimental package and trusted-room relay remain previews.

## 7.61.0

### Take Bay weather into Curbside and Tethered
- Launch the games from Options with the chosen hour and rain. Curbside adjusts road grip. Tethered changes sky and lighting.

## 7.60.0

### Shared rooms and saved views
- Join a room from two tabs to see visitors and synchronize the pier gate. Save a view, time, weather and gate state on this device.

## 7.59.0

### Edit the district in Fresnel Studio
- Filter the scene hierarchy, edit materials, transforms or models, then save and return to a private browser copy of the Bay.

## 7.58.1

### Keep traffic grounded
- Reset the visual suspension baseline before each pose update. Verify all vehicles through 600 simulation steps.

## 7.58.0

### Drive the waterfront circuit
- Take the red coupe out in traffic, change wet grip with Rain and return to the sidewalk with Walk.

## 7.57.0

### Walkers and balance reactions
- Watch rigged pedestrians on the quay. Choose Test balance to follow an assisted DMS reaction to a chest impulse.

## 7.56.0

### Break the pier gate
- Walk up to the striped barricade and break its support to clear the route. The boards and collision shapes disappear together.

## 7.55.0

### Stream woodland around the bay
- Load nearby tree cells with a bounded queue. Use lower detail for distant canopies and cancel obsolete requests on fast travel.

## 7.54.0

### Light and water on the bay
- Change time and rain from Options. The sky, ocean, sun, street lamps and wet streets respond together.

## 7.53.0

### Explore Fresnel Bay
- Tour a coastal district, walk the piers, enter the market or fly freely. Change the graphics tier and export the latest frame intervals from Options.

## 7.52.1

### Faster collider setup in large scenes
- Build one hierarchy index per collider rebuild or reparent operation. Reuse the world transforms of shared parents during that operation and release the index afterward.
- Add a repeatable scene setup benchmark and regression checks for nested transforms, stale edits and malformed graphs.

## 7.52.0

### Studio collider handles and walking contacts
- Choose **Edit wall in Studio** from the roadmap lab and compare the intact and broken wall using **Walk test**. Orbit the frozen frame or switch to the player camera.
- Fix nested WebGPU component reads in pavilion glass, top-down color packing and reflection probes. Cloud Lab samples consecutive animation timestamps and reports slow frames in full while bounding the simulation step.
- Render Lab now shows its Fresnel engine version in the toolbar. The tooltip retains the lab version.
- Select a box collider and use **Edit collider handles** to move or resize it independently of its mesh. Undo and redo each drag as a single edit.
- Pause Play and choose **Ray** to inspect the last fixed tick’s XZ contacts. The cyan markers and JSON follow the active collider filter.
- Pass an optional contact array to `CollisionWorld.resolveCircle` to record surface points, normals, penetration and solver pass.

## 7.51.0

### Clearer game controls and a smaller phone rendering budget
- Switch Curbside cameras with the blue camera button or V. Camera, Map and Talk have fixed 44 × 44 touch targets. Use Pause → Story & Modes for the world hub.
- Hide the engine toolbar and duplicate counters during play. Curbside and Tethered now offer optional readouts through the roadmap lab’s diagnostic links.
- Cap the phone tier at 1.2 drawing-buffer pixels per CSS pixel in the opt-in weather demo. Add `&weatherQuality=full` for the prior resolution. The usual launch keeps its current settings.
- Update the weather readout four times a second and remove its live backdrop blur. Ground contacts use the current weather snapshot. Weather and driving keep their simulation rates.
- Set `maxPixelRatioByTier` in `GamePipeline.create` to bound a game's render resolution by quality tier.

## 7.50.1

### Release idle lighting textures on view changes
- Release the god-rays texture when the sun stays out of view across a pipeline rebuild. Studio previously retained two 1×1 textures per Play and Stop cycle on the high tier.

## 7.50.0

### Studio on touch screens and paused collider inspection
- Tethered respects the requested launch tier until the graphics menu changes. It skips dynamic flashes when the phone preset disables the light pool. Firing a weapon or triggering an explosion can no longer select from an empty pool.
- Hide and restore nearby streamed props using the Play toolbar. Controls stay disabled during pause.
- Filter collider outlines by the editor selection or the current camera ray. The filter persists through Step and is recorded in each physics export. The camera ray always queries the full world.

## 7.49.0

### Portable Play checkpoints and consistent vehicle replays
- Save hidden props during Play and restore them in a fresh session. The editor rejects changes from a different scene and rebuilds affected cells.
- Vehicle replays now include the last simulation tick at fractional refresh rates. Trace comparison rejects invalid measurements and unmatched ticks.

## 7.48.0

### Studio, Workbench and live showcase
- Resize the editor panels, inspect paused collisions, share textured materials and use touch controls in Play. Open the roadmap lab from Engine Features for a live fracture, walking and replication exercise.
- Use strict evaluation controls in Workbench. Launch Curbside and Tethered with `?roadmap=1` to try wet grip and frame capture.

## 7.47.0

### Opt-in simulation and authoring APIs
- Import project codecs, GLB metadata, locomotion and IK, weather, breakable panels, streaming and acknowledged scene deltas from `fresnel-engine/experimental`. These preview APIs can change between minor releases.
- Use `runVehicleReplay` from `fresnel-engine/vehicles` to compare fixed-step handling traces.

## 7.46.0

### DMS integration and scene lifecycle
- Integrated the DMS support and evaluation changes through 9d89fbb, including strict-zero checks, toe support and cancellation of stale scene loads. The learned balance handoff still fails its zero-assistance research target. Default weights are unchanged.

## 7.45.1

### Fix TETHER WebGPU/mobile stall & black screen (`examples/tethered/src/client/render.ts`, `main.ts`)
- **Eliminated unclustered `PointLight` explosion:** Removed static per-map `lamps` `PointLight` loops (up to 15–20+ lights across maps) and disabled extra base/slag/generator/flash `PointLight`s on `phone`/`medium` tiers (capping desktop `high` to 2 base + 2 flash lights). Emissive light strips, slag pools, and generator cores still glow via Fresnel `EnergyBloom` with zero extra forward PBR shader loops.
- **Kept phones on the fast `phone` tier:** Fixed `currentQuality` initialization (previously hardcoded to `'high'`, causing startup `applySettings()` to immediately bump phones up to `'medium'` with GTAO + clouds + motion blur). Phones now stay on `'phone'` with `clouds: false`, `shadowMapSize: 0`, and `motionBlur: 0` by default — even if older `localStorage` saved `'medium'` or `'high'` (explicit `?tier=` URL overrides still work).
- **Cleaned resize & error visibility:** Removed redundant `renderer.setSize()` before `pipeline.resize(w, h)`, invalidated the pipeline cleanly on map switches, and wired `onFatal` to display a visible error banner instead of failing silently to a black screen.

## 7.45.0

### Full TETHER v0.25.1 game now renders natively on Fresnel Engine (`GamePipeline` + `GameSky` + `three/webgpu`)
- **Unified `three/webgpu` runtime:** Switched all 17 renderer-path modules in `examples/tethered/` (including `render.ts`, `sky.ts`, `models.ts`, `vehiclefx.ts`, `rolefx.ts`, `fx.ts`, `textures.ts`, `assets.ts`, `dmsRagdoll.ts`, `kit/dress.ts`, `editor/preview.ts`, and `dev/animlab.ts`) from `'three'` to `'three/webgpu'`. **Completely eliminated the 358 kB duplicate `three-vendor` WebGL bundle** from `dist-demo`, and shrank TETHER's `render` chunk from **142.2 kB → 76.3 kB**.
- **Fresnel `GamePipeline` & `GameSky` (`examples/tethered/src/client/render.ts`):**
  - Replaced `THREE.WebGLRenderer` + legacy `EffectComposer`/`Post` with **`GamePipeline.create(scene, camera, ...)`** (native WebGPU/TSL AgX, EnergyBloom, GTAO, FXAA, motion blur, and automatic WebGL 2 fallback).
  - Replaced the custom GLSL `ShaderMaterial` sky/PMREM bake with **`GameSky`** (golden-hour industrial atmosphere, `hour: 16.85`, volumetric clouds `0.36`, directional sun shadows, and automatic IBL).
  - Converted first-person viewmodels to a **single-pass camera child** (`vmRoot` scaled `0.28`, near plane `0.04`) — removing the legacy depth-clear second render pass.
  - Added `dispose()` / `release()` for clean GPU teardown on `editor.html` preview rebuilds (`examples/tethered/src/editor/preview.ts`).
- **WebGPU-safe materials:** Replaced all 5 GLSL `onBeforeCompile` hooks (`render.ts`, `kit/dress.ts`, `models.ts`, `rolefx.ts`, `vehiclefx.ts`) with clean PBR material properties.
- **Verified:** `npm run typecheck`, `npm run build:demo` (empty `three-vendor` chunk), full `vitest` suite (180/180), and headless Chromium smoke checks across all 4 TETHER pages (`index.html`, `editor.html`, `lab.html`, `anim.html`) plus live spectate (**0 console errors, 0 404s**).

## 7.44.1

### Fix CI (`assetCredits.test.ts`) for `v7.43.0` TETHER assets
- **Credits manifest (`ASSETS_CREDITS.md`):** Registered `tethered/kit.json`, `tethered/tex/*`, `tethered/tex/half/*`, and `tethered/icons/*` (all 50 assets added in `v7.43.0`) so `tests/assetCredits.test.ts` and the full CI pipeline turn green again.
- **Verified:** Full `vitest` suite (180/180 files) plus `tests/tethered/editor.test.ts` on Node 24 (`stripTypeScriptTypes` path).

## 7.44.0

### TETHER DMS ragdolls, ported simulation tests, live Curbside Pedestrian AI & WebGPU `tether-arena` upgrades
- **TETHER simulation unit tests (`tests/tethered/`):** Ported 19 simulation test suites (plus `flatmap.ts` fixture) from TETHER v0.25.1 with imports pointed at `examples/tethered/src/` (`editor.test.ts` guards Node 20's absent `stripTypeScriptTypes`; `roles.test.ts` uses a 15 s timeout). All **269 passed | 2 skipped** alongside Fresnel's core suites.
- **DMS elimination ragdolls in TETHER (`examples/tethered/src/client/dmsRagdoll.ts`, `render.ts`):** Added a pooled `TetherDmsRagdollPool` (`MAX_RAGDOLLS = 4`, `6.5 s` life, pure `three` — zero `three/webgpu` dependency) spawning team-colored 21-body `ArticulatedHumanoid` ragdolls powered by `DmsSupervisor` on `kill` events, scaled by weapon impulse (`hydra`/`mortar`/`grenade`/`mine`, `rail`/`roadkill`/`scatter`, default) and forced limp via `send('setCharacterHealth', { health: 0 })` + `send('bodyRelax')`.
- **Live GTA V Pedestrian AI in Curbside City (`examples/curbside-city/pedestrianAiRuntime.ts`, `game.ts`):** Wired `v7.42.0`'s `ShockEventBus`, `CURBSIDE_SHOCK_EVENT_OVERRIDES`, `CURBSIDE_BRAVERY_BY_DISTRICT`, `CityEventDirector`, and `emitWeaponUnease` directly into `SidewalkCrowdSim` — gunshots, explosions, crashes, ragdolls, and held (never holstered/slung) weapons now ripple through sight cones and district bravery mixes instead of instantaneous global panic.
- **WebGPU `tether-arena` upgrades (`examples/tether-arena/tetherExtras.ts`, `main.ts`):** Added two **Assault Shield Generators** (destroying an enemy core triggers a 14 s blackout slowing enemy Engineer sentries by 2.2× and deducting 12 tickets) and a rideable **Hover-Bike Runner** (`E` to mount/dismount near `(0, -14)` with spring-damped hover bobbing and banking).
- **Verified:** `npm run typecheck`, `vitest` (**25/25 files, 269 passed | 2 skipped**), `npm run build`, `npm run build:demo`, and headless Chromium smoke checks on `tethered`, `tether-arena`, and `curbside-city` (**0 console errors, 0 404s**).

## 7.43.0

### Full TETHER v0.25.1 game added to Fresnel Engine (`examples/tethered/`)
- **Full standalone FPS (`examples/tethered/`):** Ported all 80 source files of `tethered` v0.25.1 (read-only copy; `/home/dmw/dev/tethered` untouched) — **Runner hover bike**, **Bastion 6-wheel deployable APC**, **Deepcut Station Assault** (spawn tubes, base turrets, generator, console hold), **Tailings Basin**, **Ore Terminal**, **Firing Range**, **Marksman loadout**, **grenades/tripmines**, **motion blur**, **Map Designer (`editor.html`)**, **Balance Lab (`lab.html`)**, and **Anim Lab (`anim.html`)**.
- **Shared assets (`examples/public/assets/tethered/`):** Reused the 32 existing GLBs and added the missing `kit.glb`, `kit.json`, `tex/`, and `icons/` with clean relative `../assets/tethered/` paths.
- **Hub & build integration (`vite.config.ts`, `examples/index.html`, `tsconfig.examples.json`):** Added **TETHER (Full Game v0.25.1)** card on the Fresnel Hub, `← Hub` link inside TETHER, disabled standalone `/sw.js` registration inside the multi-demo hub, enabled `allowImportingTsExtensions` in `tsconfig.examples.json` (`noEmit: true`), and kept `three-vendor` cleanly split from `three-webgpu`.
- **Verified:** `npm run typecheck`, `npm run build:demo`, and headless Chromium smoke test on `dist-demo/tethered/index.html` (**0 console errors, 0 404s**).

## 7.42.0

### GTA V-class Pedestrian AI (`P1–P11` engine + `C1–C4` Curbside data & DMS bridge)
- **New `src/ai/pedestrianAI.ts` (re-exported by `fresnel-engine/urban`, zero cross-kit imports):**
  - **P1 & P3 (`ShockEventBus`):** 15 typed shock event kinds (`gunshot`, `explosion`, `crash`, `siren`, `deadBody`, `fire`, `weaponDrawn`, `playerSprint`, `carAlarm`, `honk`, `bump`, `fight`, `weirdPerson`, `ragdoll`, `vehicleThreat`) dispatched via `SpatialHash2D` with seeded per-person reaction delays so crowds ripple naturally.
  - **P2 (`checkSightCone()`):** ~150° frontal vision (`cosHalfFov = 0.25`), `5 m` sideways peripheral awareness, nothing behind unless heard — single source of truth for event perception and DMS `threat.seen`.
  - **P4 (`DEFAULT_DECISION_RULES`, `evaluateDecisionRules()`, `PedTaskChainRunner`):** Data-driven rule tables returning sequential task chains (`stare -> hurryOff`, `cower -> flee -> callCops`, `stare -> filmPhone`).
  - **P5 (`DEFAULT_BRAVERY_PROFILES`):** `calm`, `tough`, `weak`, `gang`, `worker`, `guard` profiles with weapon-aware fight/flee odds, group courage, crash chase, and carjack refusal.
  - **P6 (`AngerMeter`):** Provocation escalation (`inFace`, `following`, `bump`, `honk`, `insult`) through `mouthOff -> squareUp -> swing`, `wonArgument` when player walks away, and `15%` `callCops` insult bark hook.
  - **P7 (`selectAttentionTarget()`, `shouldStopForFlashyCarPhoto()`, `shouldFilmCrash()`):** Activity-weighted look-at selection driving DMS `headLook` plus photo (`40%`) and crash-film (`25%`) rolls.
  - **P8 (`ScenarioPointManager`, `isScenarioActiveAt()`):** Scheduled spots with hour windows, rain veto, and staggered `8 per 3 s` weather switch-over.
  - **P9 (`CityEventDirector`):** Ambient event timers running at half speed while the player stands still.
  - **P10:** Fleeing-ped (`10 s`, `≥ 20 m`, unseen) and abandoned-driver (`50%`, `≥ 10 m`) despawn rules.
  - **P11 (`createDriverPersonality()`, optional `TrafficAgent.personality`):** Skill/aggression `[0..10]`, speed/honk scales, and favorite radio genres per driver archetype.
  - **Structural DMS bridge (`applyAttentionToDms`, `notifyVehicleThreatToDms`, `emitWeaponUnease`):** Zero `kit:urban -> kit:characters` import edge.
- **Curbside data tables (`examples/curbside-city/crowdProfile.ts` — C1–C4):** Added `CURBSIDE_BRAVERY_BY_DISTRICT`, `CURBSIDE_SHOCK_EVENT_OVERRIDES`, and `CURBSIDE_SCENARIO_SCHEDULES` across all five districts (`downtown`, `oldtown`, `arts`, `industrial`, `residential`).
- **Docs & tests:** Checked off all P1–P11 & C1–C4 items in `docs/archive/curbside/PEDESTRIAN_AI_TODO.md`; added `tests/pedestrianAI.test.ts` (**9/9 passed**).

## 7.41.0

### Game-ready `DmsBvhDriver`: active-ragdoll BVH locomotion + stumble/ragdoll/get-up/resume loop
- **New `src/physics/dmsBvhDriver.ts`:** Production PuppetMaster / Euphoria-style active-ragdoll BVH driver that runs **any** CMU or uploaded `.bvh` clip (walk, run, jump, kick, punch, balance) on the 21-body `ArticulatedHumanoid` with real ground contact, friction, joint limits, smooth clip cross-fading (`setClip()`), `LocomotionModifiers` (injury limp, fatigue hunch, mud/sand drag, slope lean, turn banking), and zero-pop **hit → stumble / ragdoll (`DmsSupervisor`) → get-up → auto-resume walking**.
  - Uses `ArticulatedHumanoid.applyGroundedBalanceAssist()` + uniform whole-body CoM velocity tracking (zero artificial pitch drag torque on the pelvis) + critically-damped root orientation lock scaled by `pinWeight` (drops cleanly to `0` on heavy knockdown/gunshot, never touches pin slots `0..9`).
- **DMS Workbench (`scripts/dms-workbench/`):** Added **🎮 Game-Ready Active Ragdoll** controls right in **🎬 Clips** with clip picker (all 14 CMU + uploaded `.bvh`), impact selector (`None`, `Shove`, `Knockdown`, `Chest Gunshot`), `Pin Weight`, `Injury Limp`, `Fatigue`, and `Duration`.
- **Tests (`tests/dmsBvhDriver.test.ts`):** All 4 tests pass — 10 s zero-fall walk (`> 8.5 m`, `< 14°` RMS), walk → run cross-fade, light shove stumble & recovery, and heavy knockdown (`55 N·s`) → full ragdoll fall → `DmsSupervisor` get-up → seamless resume walking.
- **Docs (`docs/dms/GUIDE.md`):** Added copy-paste `DmsBvhDriver` game-integration example in Section 5.

## 7.40.1

### Document DMS Workbench & how to use trained walk policies in the engine
- **`docs/dms/TOOLS.md`:** Added **Neural Walk v2 (`dms:train:walk`)** CLI flags & examples, **Self-hosted DMS Workbench (`npm run dms:workbench`)** tab guide, and **Using trained walk policies in the engine** (both **Promote to built-in default** and runtime multi-gait loading via `decodePolicyBase64` + `DmsWalkPolicyController`).
- **`docs/dms/GUIDE.md` & `docs/DMS.md`:** Updated Pipeline C to include `dms:train:walk`, Workbench workflow, runtime integration notes, and `v7.40.1` index status.

## 7.40.0

### Neural Walk v2 (`68 → 24 → 24`) — 2.5× farther on unseen phases, zero external assist
- **Root-cause fixes (`src/physics/dmsWalkPolicy.ts`):**
  - **Loop-seam blend & mid-stride resets:** Cross-fades the final 10% of the stride cycle into sample 0, precomputes tilt-preserving `pelvisQuats` and cyclic `pelvisVel` so episodes launch cleanly in mid-stride instead of frozen at `60%` speed (zero-residual baseline doubled from `0.67 s / 0.56 m` → **`1.20 s / 1.05 m`**, `sat = 2.0%`).
  - **Balance-aware observations (`40 → 68`):** Added CoM & ICP offsets relative to the stance foot, heading yaw error, L/R foot positions relative to pelvis, torso tilt, foot spacing, speed error, and 6 leg-joint angular velocities (`wx, wz`).
  - **Expanded, smoothed actions (`18 → 24`):** Added spine/chest/hip yaw and elbow pitch residuals with low-pass filtering (`actionSmooth = 0.45`).
  - **Internal-torque Raibert / capture-point scaffold (`DEFAULT_WALK_USE_SCAFFOLD = true`, `assist = 0.00 J`):** Optional closed-loop ankle roll/pitch, swing-hip capture-point placement, torso counter-lean, and heading yaw restore strictly via internal joint motors.
  - **Reward & penalty tuning:** Added lateral drift, heading yaw, action-rate jitter, and leg-saturation penalties.
- **Trainer v2 (`scripts/dms-train-walk*.mjs`):** Added Random Start Initialization (RSI), horizon curriculum (`3.0 → 5.5 → maxSec`), weight decay (`0.004`), `--scaffold` / `--no-scaffold` toggle, `--resume <ckpt.json>`, and matching `restHipsY: rig.dims.hipY` BVH parsing. Kept fixed physical obs scaling by default (`--obs-norm` opt-in, after proving running obs normalization amplified noisy features and spiked leg saturation to `34–43%`).
- **Measured results (8 unseen start phases, 10 s horizon, strictly `assist = 0.00 J`):**
  - v1 trained MLP (`40→24→18`): `1.26 s` / `1.11 m` (`0.93 m/s`, `poseRMS = 16.3°`).
  - v2 pure MLP (`68→24→24`, `--no-scaffold`): **`1.64 s` / `1.93 m`** (`1.15 m/s`, `poseRMS = 15.3°`, `sat = 6.6%`).
  - **v2 scaffold + MLP (`68→24→24`, `9,568 B`, default):** **`2.49 s` / `2.76 m`** (`1.11 m/s` vs `1.13 m/s` target, `poseRMS = 14.9°`, `sat = 9.4%`) — **2.5× farther**, **2.0× longer**, and train-vs-unseen gap cut from **-45% → -7%**.
- **DMS Workbench updates (`scripts/dms-workbench/`):** Exposed **Raibert scaffold** and **Horizon curriculum** toggles in Train, and synced `DEFAULT_WALK_USE_SCAFFOLD` on checkpoint promotion.
- **Tests:** Updated `tests/dmsWalkPolicy.test.ts` to verify v2 decoding (`68→24→24`), strictly `assistWork === 0`, 8-phase unseen improvement over baseline, and `satRate < 20%`.

## 7.39.0

### Self-hosted DMS Workbench web frontend (`scripts/dms-workbench/`)
- **Zero-dependency Node + SSE backend (`server.mjs`, `sim-worker.mjs`):** Exposes BVH upload/inspection, stride-window speed & loop-closure RMS analysis, multi-core training jobs (`walk`, `balance`, `getup`, `optimize`, `rebuild`), live SSE progress curves/logs, automatic 3D replay clip recording after training finishes, batch stability & realism evaluations, saved `fresnel-dms-tune` v1 presets, and safe checkpoint promotion into `src/physics/*.ts` (with `.bak` backups in `data/dms-workbench/backups/`, never auto-committing).
- **Interactive 3D viewer & mobile-first UI (`public/`):** Lightweight 60 fps HTML5 Canvas 3D orbitable mannequin viewer (side-by-side / ghost overlay / physics / BVH ref, foot contacts, CoM marker, shadows, touch orbit/pinch zoom, frame step, scrubber, `0.25×–2×` speed) plus 6 tabs (**Clips**, **BVH**, **Train**, **Tune**, **Eval**, **Runs**) accessible over Tailscale via `npm run dms:workbench`.
- **Gitignore:** Added `data/dms-workbench/` so uploaded BVH clips, runs, checkpoints, backups, and saved presets stay local on the host.

## 7.38.0

### Expanded CMU BVH mocap pack (14 clips) & zero-assist residual neural walk policy
- **CMU BVH mocap pack (`docs/dms/references/cmu/`, `examples/features/active-ragdoll/studio.ts`):** Added 9 real CMU Graphics Lab `.bvh` clips (`02_02`, `08_01`, `16_15`, `35_01` walks; `09_01`, `127_03` runs; `16_01` jump; `11_01` soccer kick; `76_01` walk back & punch) for **14 real CMU clips + `athletic-stand.bvh` (15 bundled total)**, all verified by `tests/bvhRetarget.test.ts` to map all 21 bodies / 20 joints with zero missing bodies and selectable in one tap in Studio A/B Compare.
- **Zero-assist residual neural walk (`src/physics/dmsWalkPolicy.ts`, `scripts/dms-train-walk*.mjs`):** Added `DmsWalkPolicyController` (DeepMimic-style `40 -> 24 -> 18` `tanh` MLP, `6,100 B`, strictly `assist = 0.00 J` pure internal joint motors) adding residual Euler offsets onto `cmu-02_01-walk.bvh` (`[0.30 s, 1.40 s]`, target speed `1.13 m/s`), plus a multi-core ARS trainer (`npm run dms:train:walk`).
- **Studio A/B Compare live demo:** Added **▶ Neural walk** in Studio A/B Compare to play the trained zero-assist residual MLP side-by-side against the looping `cmu-02_01-walk.bvh` reference clip with live distance, speed, pose RMS, and `assist 0.00 J` readout.
- **Measured results (`assist = 0.00 J`):**
  - Pure BVH playback (zero residual): `0.56 m` / `0.67 s` (`0.87 m/s`, `poseRMS = 7.1°`, `rew = 0.923`).
  - Trained policy (`phase = 0`, 6 s horizon): **`2.43 m` / `2.28 s`** (`1.06 m/s`, `poseRMS = 16.3°`, `rew = 3.001`) — **4.3× farther** and **3.4× longer**.
  - Unseen start phases (`[0.1, 0.35, 0.6, 0.85]`, 8 s horizon mean): **`1.11 m` / `1.26 s`** (`0.93 m/s`, `poseRMS = 16.3°`).
- **Tests:** Added `tests/dmsWalkPolicy.test.ts` verifying blob decoding, zero external assist, outperforming pure BVH playback, and unseen-phase forward walking.

## 7.37.1

### Refresh DMS Practical Guide (`docs/dms/GUIDE.md`) & add animation/behavior automation section
- **Fixed stale TypeScript examples (`docs/dms/GUIDE.md`):** Corrected `new DmsSupervisor(rig, config)` + `dms.step(frameDt, env)` signature, `headLook` (`stiffness`), `pointArm`, `registerWeapon` (`recoil`), `setWeaponMode` (`'pistol' | 'dual' | 'rifle'`), `pointGunExtra`, `carried` (`pelvis`/`chest`), and `DmsHybridTracker` constructor/`step()`/`poseBlendedHumanoidRig()` calls.
- **Added decision flowchart & `v7.35–v7.37` updates:** Added a quick "Which tool should I use?" Mermaid diagram; documented `assist = 0` zero-wrench `driveParentWorld` mode, `HAND_L/R` migration, `ArticulatedHumanoid.solvePairCollisions()`, `dms.applyRegionDamage()`, `dms.registerBehavior()`, bundled CMU BVH picker, `Collide A & B`, `Auto get-up after falls`, split R3 toggles, and unified `fresnel-dms-tune` JSON.
- **Added Section 13 ("How to Automate Making Animations & Behaviors"):** Covers `.bvh` → `DmsPose`/`DmsRecipe` generation (`parseBvhClip` + `samplePose`), ARS auto-tuning (`dms:optimize --groups`), zero-assist neural skill training (`dms:train --bvh`, `dms:train:getup --out`), and custom plugin iteration (`dms.registerBehavior()` + `dms:batch`).

## 7.37.0

### Zero-wrench internal hip + CoP ankle balance mode (`driveParentWorld = true`)
- **Internal-torque zero-wrench mode (`src/physics/balanceController.ts`):** When `balance.assist === 0`, `BalanceController` now switches cleanly to pure internal SIMBICON §3.2 hip torso control (`driveParentWorld = true` reacting equally and oppositely against the thighs) plus closed-loop CoP ankle feedback (full `160 N·m` plantarflexion cap; R2 asymmetry limits dorsiflexion) in both standing and single-stance stepping — eliminating the dead `driveParentWorld` path.
- **Measured results:**
  - At `balance.assist = 0`, characters now hold quiet standing indefinitely across all 4 facings (`0°`, `90°`, `180°`, `-90°`) with **`0.00 J` external pelvis wrench** and default delayed/noisy sensing (`icpOffset < 0.12 m`), absorb an 18 N·s forward push without stepping, and show real human forward/backward asymmetry (`0.44 m/s` forward vs `0.19 m/s` backward).
  - Default `balance.assist = 1` remains unchanged until multi-step internal-only stepping and contact-driven get-up match its benchmark stability (**100% across all 5 scenarios**, **60% realism**). On the full `shove` suite (10–60 N·s pushes), zero-assist procedural stepping currently drops to `4%` (`useLearnedBalance: true` linear `36→18` policy also scores `4%` on `shove` / `0%` on `knockdown`), and `assistPower` at `assist = 0` is dominated by `PhysicalGetUpBehavior`'s lift (`126 J/s`).
- **Tests:** Added regression test in `tests/balanceController.test.ts` verifying 5 s quiet standing at `assist = 0` across all 4 facings with `assistStats.work === 0`.

## 7.36.0

### Behavior rules, cumulative damage, R4 `HAND_L/R` migration, plugin API & inter-rig collision
- **Shot/aim/fall arbitration (`dmsCore.ts`, `dmsSupervisor.ts`):** `canGetUp()` now defers while `shot` or `onFire` is active so characters don't crane-lift mid-reaction; `pointGun` and `pointArm` are now `pausedBy` `catchFall`, `smartFall`, `bodyRollUp`, `bodyRelax`, `getUp`, `electrocute`, and `writhe` (and skip `prepare()` while paused) so arms yield to protective bracing.
- **Persistent shot damage & collapse (`dmsPresets.ts`, `dmsSupervisor.ts`):** Built-in shot presets (`shot`, `shotSnap`, `shotShockSpin`, `shotFallToKnees`, `shotInGuts`, `shotFromBehind`, `shotBurst`, `shotRelax`) now pass anatomical `damage` values; added `dms.applyRegionDamage(region, amount)` so region damage lowers whole-body `health` proportionally (head `0.7×`, torso `0.55×`, limbs `0.35×`), eventually collapsing the character below `minStandHealth`.
- **R4 hand migration (`dmsSupervisor.ts`, `dmsLearnedPolicy.ts`, `dmsTune.ts`):** Migrated `GrabBehavior` hand pins, handcuffs / `handsToPoint` restraint pins, held weapon mass attachment, `fireWeapon()` recoil, and vault hand-plant pins from `LOWER_ARM_L/R` to `HAND_L/R` (palm origin); tuned `arms.counterbalance` `3.0 → 1.5` to match the longer hand-mounted lever arm (dual-pistol aim error `18.8° → 11.4°`).
- **Inter-rig actor-actor collision (`articulatedBody.ts`, `studio.ts`):** Added zero-allocation `ArticulatedHumanoid.solvePairCollisions(a, b, friction = 0.6)` with a 2.2 m broad-phase check and bilateral mass-weighted separation + normal/Coulomb friction impulses across 14 core links; added optional **Collide A & B** toggle in Studio A/B Compare (off by default to keep deterministic A/B comparisons pure).
- **Extensibility & unified tune JSON (`dmsSupervisor.ts`, `dmsTune.ts`, `dmsTuner.ts`, `scripts/dms-optimize.mjs`):** Added runtime `dms.registerBehavior(behavior, rule)` API (updates arbitration, `motorBlend`, `activeMask`, `pausers`, and event log without editing `dmsSupervisor.ts`); added `readDmsTuneJson()` / `writeDmsTuneJson()` and switched `dms:optimize` output to the unified `fresnel-dms-tune` v1 envelope.

## 7.35.0

### DMS system review hardening, R4 20-joint fixes, bundled BVH clip picker & Lab/Studio UX
- **R4 20-joint correctness:** Fixed `DmsHybridTracker` zeroing motor strength on `WRIST_L/R`, `TOE_L/R`, and `CLAVICLE_L/R` (extended `JOINT_TO_CHILD_BONE` and `JOINT_REGION` to all 20 joints, fixed visual-rig parent mapping for `UPPER_ARM_L/R` → `CHEST`, removed redundant pelvis interpolation call); fixed `dmsBatch.ts` `legSaturation` counting wrists/toes/clavicles (`knockdown` leg sat. corrected from 7% → 2%); fixed `DmsSupervisor` `shotRelax` misclassifying wrists/clavicles as lower body via explicit `IS_UPPER_JOINT` mask.
- **Core DMS, rotated boxes & safety guards:** Extracted shared `worldToBoxLocalXZ` / `boxLocalToWorldDirXZ` helpers in `dmsCore.ts` and updated `GrabBehavior` and `FallOverWallBehavior` to respect `box.yaw`; prevented `StatusBehavior.onExit()` from knocking a standing character `'fallen'` on `stopAll()`; refused manual `send('grab')` when hands are restrained; fixed unarmed `PointGunBehavior.trigger()` leaving `active = true`; cleared stale balance requests in `BalanceBehavior.onEnter()` via `BalanceController.clearRequests()`; raised `SensorHistory` ring buffer to 128 slots and replaced hardcoded `9.81` with rig gravity; honored `env.gravity` in `ArticulatedHumanoid.computeSensors()`; narrowed `RecipeBehavior.mask` to only keyed joints; fixed `BvhClip` `duration`, `positionScale`, and topological bone traversal; added `NaN`/bounds guards in `DmsCondition`, `shot`/`shotNewBullet`, and `defineAttachedObject`; fixed `{ stop: true }` TS unions for `HeadLookMessage`, `PointGunMessage`, and `CarriedMessage`.
- **Tunables & CLI tooling:** Registered missing `condition.*` (5) and `anticipation.*` (3) tunables in `DmsSupervisor.registerTunables()`, re-exported `DMS_SUPERVISOR_PIN_SLOTS`, supported `--groups` and unknown-flag errors in `scripts/dms-optimize.mjs`, added `--out FILE` to `scripts/dms-train-getup.mjs`, and added `src/` vs `dist/` staleness checks across `dms:optimize` / `dms:train` / `dms:train:getup`.
- **Lab, Studio, Tuner & phone UX:** Added a one-tap bundled BVH clip picker (5 curated CMU clips + `athletic-stand.bvh`) in Studio A/B Compare; exposed `autoGetUp` (fatal hit toggle) and split `useLearnedBalance` / `useLearnedGetUp` toggles in the Lab panel; fixed `.fe-touch-root` phone Simple view dock overlap; hid the overlapping Verlet hero while `xpbdActive` is true with a shared `deactivateXpbd()` helper; fixed Tuner `Reset group` for `'blend'`, `KeyT` in Simple view, `blendingJoints.max = 20`, `fixedStep` graph widths, tooltip clamping, non-destructive JSON merge import, and added `Copy realism cmd`; fixed Studio `.st-btn` styling, live slider value/marker refresh & `pointercancel`/`blur` lock, iOS-safe DOM-attached `importLibrary()` input, `playRecipe()` character reset, `scrollTop` preservation, recipe Delete button, and BVH compare live readout.
- **Docs:** Refreshed `docs/DMS.md` and `docs/dms/STATUS.md` drift (`25` behaviors, `stepOnset` `0.467 s`, `catchFall` chin-tuck note, file sizes).

## 7.34.3

### Ground BVH reference clips onto the floor in Studio A/B Compare
- **Floor grounding & root alignment (`examples/features/active-ragdoll/studio.ts`):** Pass `restHipsY: rig.dims.hipY` to `parseBvhClip()`, sample the lowest shoe-sole height across the clip to offset `refOrigin.y` so walks/runs plant cleanly on `y = 0` (while preserving jumps), and align the clip's starting `(x, z)` right beside character B at `x = -0.8`.

## 7.34.2

### Fix iPhone / iPad BVH file `onchange` not firing in Studio A/B Compare
- **DOM-attached file input (`examples/features/active-ragdoll/studio.ts`):** Replaced the detached `<input type="file">` created inside `onclick` (which iOS WebKit can garbage-collect while the native Files sheet is open, silently dropping `onchange`) with a permanent DOM-attached `<input type="file">` inside a `<label>` button, plus immediate `Loading …` feedback and a `FileReader` fallback.

## 7.34.1

### Fix iPhone / iPad BVH file picker in Studio A/B Compare
- **iOS file picker (`examples/features/active-ragdoll/studio.ts`):** Removed `accept=".bvh,text/plain"` from the Studio A/B Compare `.bvh` `<input type="file">`. Because iOS/iPadOS has no registered UTI for `.bvh`, Apple's document picker greyed out every `.bvh` file whenever `accept` was set; `loadReferenceFile()` already validates and reports errors cleanly for non-BVH files.

## 7.34.0

### Real CMU BVH mocap reference pack & clavicle retargeting fix
- **Curated CMU BVH pack (`docs/dms/references/cmu/*.bvh`, `README.md`):** Added 5 real human motion-capture `.bvh` clips from the CMU Graphics Lab Motion Capture Database (walk `02_01`, run `02_03`, jump/balance `02_04`, steady walk `07_01`, balance recovery `49_04`), ready for Studio A/B Compare and `dms:train --bvh`.
- **CMU / Mixamo clavicle mapping (`src/physics/bvhRetarget.ts`, `tests/bvhRetarget.test.ts`):** Fixed `parseBvhClip()` so `LeftShoulder` / `RightShoulder` above `LeftArm` / `RightArm` map to `CLAVICLE_L` / `CLAVICLE_R`. Verified all 5 real CMU clips map all **21 bodies / 20 joints** with zero missing bones.

## 7.33.0

### DMS biomechanical realism push (APA weight-shift unloading, head protection & 60% realism score)
- **Anticipatory Postural Adjustment (`src/physics/balanceController.ts`, `src/physics/dmsSupervisor.ts`):** Added a biomechanical weight-shift unloading phase (`balance.apaDuration`, default `0.21 s`, exposed in Tuner) before swing-foot liftoff: the character shifts weight onto the stance leg and unlocks the swing knee before stepping (scaling down automatically for urgent high-speed shoves, and aborting smoothly if the disturbance damps out). Raises `step onset` from `0.22 s → 0.47 s`, brings `fall threshold` (`1.51 m/s`) into human range (`1.30–1.65 m/s`), and improves `shove` stability from `92 % → 100 %` (end jitter `0.36 → 0.03`, assist `677 → 501 J`).
- **Protective chin-tuck & human get-up pacing (`src/physics/dmsSupervisor.ts`, `src/physics/dmsTune.ts`):** Added neck/head co-contraction (`0.55`) and firmer chin-tuck in `CatchFallBehavior` (lowering p90 `head impact speed` from `4.91 → 4.29 m/s`, now in human range `2.0–4.5 m/s`) and tuned `getUp.pushUpTime` / `rollMaxTime` so `rise time` lands at `3.08 s` (human range `3.0–4.5 s`).
- **Baselines & tests (`docs/dms-baseline.json`, `docs/dms-realism-baseline.json`, `tests/dmsRealism.test.ts`):** Realism score doubled from **30 % (3/10)** to **60 % (6/10 in range)** with **100 % stability across all 5 scenarios** (and 96–100 % on unseen seed `1001`).

## 7.32.4

### In-depth junior-developer DMS Guide with 4 end-to-end worked examples
- **Expanded Practical Guide (`docs/dms/GUIDE.md`):** Added a plain-English glossary (XPBD, PD motor, tone, co-contraction, R2 muscle model, capture point, hand-of-god assist, roles, fixed timestep), line-by-line annotated setup, 4 complete start-to-finish worked examples (authoring & tuning a custom Chest Shove & Guard recipe, diagnosing & tuning a gunshot into a gritty limp or fatal collapse, wiring a car near-miss vs blindside hit across Hybrid + R6 + R5, and training a BVH-style-guided R3 zero-assist policy), and the 5-lever Realism Playbook.

## 7.32.3

### Illustrated DMS Practical Guide (12 live screenshots + visual walkthroughs)
- **Visual DMS Guide (`docs/dms/GUIDE.md`, `docs/dms/images/*.png`):** Added 12 live screenshots captured from the Active Ragdoll / DMS Lab covering the Desktop Sandbox, Simplified phone view, R3 Zero-Assist mode, Pose Studio, Recipe Builder, R5 leg injury & lethal vs non-lethal shot reactions (`autoGetUp`, `shotRelax`, `writhe`, `bodyRelax`), R6 threat bracing, Character View with torque-load markers, A/B Compare + BVH clips, Tuner sliders + Event Log, and Fine Motor Inspector with 3D Rotate gizmo, plus a 4-layer Mermaid architecture diagram.

## 7.32.2

### CI timing flake fix for 21-body rig test
- **Test runner contention (`tests/articulatedBody.test.ts`):** Raised the parallel-Vitest wall-clock ceiling on the 21-body / 20-joint CPU budget test from `0.5 ms` (written for the original 15-body rig) to `0.85 ms` so shared GitHub Actions runners don't flake when 5 test workers run concurrently.

## 7.32.1

### DMS Practical Guide & documentation refresh
- **New Practical Guide (`docs/dms/GUIDE.md`):** End-to-end setup cookbook covering the 4-layer DMS stack, minimal code setup, choosing between Procedural vs R3 Zero-Assist vs Hybrid tracking, authoring custom physical animations with Poses & Recipes, using gunshots/R5 damage, R6 threat anticipation, aiming/grabbing/falls/water, picking the right lab/CLI tool, best practices for weighty non-springy results, and a troubleshooting table.
- **Refreshed DMS index & references (`docs/DMS.md`, `docs/dms/ARCHITECTURE.md`, `docs/dms/TOOLS.md`):** Linked `GUIDE.md` from `docs/DMS.md` and updated architecture and tools docs to reflect the 21-body / 20-joint rig, R3 learned policies, `anticipation.*` tunables, Simplified phone view, `dms:train`, and `dms:optimize`.

## 7.32.0

### DMS workstream closeout (R0–R7 complete)
- **R6 Threat step-blocking (`src/physics/dmsAnticipation.ts`):** When bracing against an incoming impact, projectile, or vehicle (`level > 0.25`), `AnticipationBehavior` calls `balance.blockStepsToward()` toward the threat so the character steps away rather than into oncoming hazards.
- **Lab R5 hybrid sync & HUD (`examples/features/active-ragdoll/main.ts`):** Synced `DmsSupervisor.condition` into `DmsHybridTracker` during hybrid locomotion whenever damaged/fatigued, and upgraded the live `DMG` HUD badge to show worst-region health percentage (`DMG 15%`).
- **Baselines & docs (`docs/dms-baseline.json`, `docs/dms-realism-baseline.json`, `docs/DMS.md`, `docs/dms/*`):** Refreshed DMS stability (`shove` 92 %, `knockdown`/`shot`/`dropped`/`ledge` 100 %, 0 % re-falls, 0 % give-ups) and realism baselines, and updated all DMS docs to reflect the completed R0–R7 system.

## 7.31.0

### DMS R5 leg-damage reactions, R6 Tuner exposure & Pedestrian AI doc
- **R5 Injured-leg balance & hybrid sync (`src/physics/balanceController.ts`, `src/physics/dmsSupervisor.ts`, `src/physics/dmsHybridTracking.ts`):** Added `BalanceController.setLegDamage(left, right)` (fed automatically from `DmsSupervisor.condition` each step), biasing protective stepping onto the healthier leg and adding subtle knee flexion/buckle on the injured leg (zero-cost no-op when pristine). Added zero-allocation `DmsHybridTracker.syncCondition(condition)` to sync R5 damage & fatigue into locomotion modifiers without overwriting surface drag or slope.
- **R6 Anticipation tunables (`src/physics/dmsSupervisor.ts`):** Registered `anticipation.*` (`rampTime`, `shieldTime`, `coTorso`, `coNeck`, `coLegs`, `lean`, `hipsShift`, `crouch`, `armStrength`) in `DmsSupervisor.tunables` so R6 is live-tunable in the DMS Tuner and `npm run dms:optimize`.
- **Docs:** Merged `docs/archive/curbside/PEDESTRIAN_AI_TODO.md` (GTA V pedestrian AI design plan for engine `src/ai/` vs Curbside).

## 7.30.0

### DMS R6 defensive crouch & R5 shot-damage wiring
- **R6 Anticipation crouch (`src/physics/balanceController.ts`, `src/physics/dmsAnticipation.ts`):** Added `BalanceController.addCrouch(meters)` (and `crouchDepth`), which lowers the pelvis target and adds matching hip/knee/ankle flexion during standing balance. `AnticipationBehavior` now requests a defensive crouch (`config.crouch`, default `0.10 m`) scaled by anticipation intensity, clearing automatically once the threat passes or stops.
- **R5 Shot-to-region damage (`src/physics/dmsCondition.ts`, `src/physics/dmsSupervisor.ts`):** Exported `conditionRegionForBody(bodyIndex)` and added optional `ShotMessage.damage` so `dms.send('shot', { …, damage })` and `shotNewBullet` automatically apply persistent per-region damage to `DmsSupervisor.condition`.

## 7.29.0

### DMS & Active Ragdoll damping polish (less springy landings & shoves)
- **Vertical pelvis damping (`src/physics/balanceController.ts`):** Doubled implicit vertical `kdHeight` (`32 -> 64` standing, `28 -> 56` stepping) so landings, shoves, and steps settle with grounded weight instead of pogo-sticking (all `dmsStability`, `dmsRealism`, and `dmsExtendedBehaviors` suites green).
- **Verlet Active Ragdoll damping (`src/physics/activeRagdoll.ts`):** Increased default `muscleDamping` (`0.32 -> 0.35`) and `softLimitDamping` (`0.42 -> 0.60`) so Sandbox Verlet ragdolls feel heavier and less springy on Car hit / Fall / Blast.

## 7.28.1

### DMS XPBD ground-rebound threshold fix
- **Inelastic rebound threshold (`src/physics/articulatedBody.ts`):** Tightened the descending-impact threshold from `-0.05 m/s` to `-0.4 m/s` so the ground-rebound clamp triggers only on real impacts and never adds resting micro-contact jitter in `fallOverWall` (`tests/dmsStability.test.ts`, all 1,270 unit tests passing).

## 7.28.0

### DMS learned get-up integration (R3.2 / R3.3), inelastic XPBD landing fix, and CI smoke fix
- **Learned get-up in `DmsSupervisor` (`src/physics/dmsSupervisor.ts`, `examples/features/active-ragdoll/main.ts`):** Added `DmsSupervisorConfig.useLearnedGetUp` (default `false`), `DmsSupervisor.learnedGetUp`, `DmsSupervisor.setLearnedGetUp(enabled)`, and `DmsTelemetry.learnedGetUp`. When enabled, `PhysicalGetUpBehavior` delegates to `DmsLearnedGetUpController` (strictly `0.00 J` assist from squat/kneel `relY >= 0.32 m`, and capped `<= 0.25` residual assist while un-pinning from flat prone/supine). The Active Ragdoll Lab's **Zero-assist learned balance + get-up (R3)** toggle now enables both learned controllers together. Tests added in `tests/dmsGetUpPolicy.test.ts`.
- **Inelastic ground-contact & implicit height damping (`src/physics/articulatedBody.ts`):** Replaced explicit vertical damping in `applyGroundAssistSubstep()` with implicit vertical damping and a gentle upward rise cap (`0.8 m/s`), and added an XPBD ground-contact rebound velocity clamp so descending impacts do not convert positional penetration into upward floor bounce.
- **Simplified phone view CI fix (`examples/features/active-ragdoll/main.ts`):** Auto-enable Simplified phone view only on coarse-pointer touch screens (`matchMedia('(pointer: coarse)') && isCompactLab()`) or `?view=simple`, so desktop/CI `640×360` smoke runs keep the Fine Motor Inspector toolbar button visible and GitHub Pages deploys cleanly.

## 7.27.0

### DMS BVH-style-guided zero-assist balance policy (R7 / R3.1)
- **Clean-room 21-bone athletic standing reference clip (`docs/dms/references/athletic-stand.bvh`):** Added a 4 s, 30 Hz MIT/clean-room `.bvh` clip (relaxed athletic knee/hip flex, neutral spine/head, relaxed arm bend, subtle Santos & Duarte-scale postural sway) that can be dropped straight into Studio A/B compare or passed to `npm run dms:train -- --bvh`.
- **Style-guided retrain (`src/physics/dmsBalancePolicy.ts`):** Retrained `DEFAULT_BALANCE_POLICY_B64` (2.95 KB, strictly `0.00 J` assist) for 50 generations with `--bvh docs/dms/references/athletic-stand.bvh --style-weight 0.8`: improved pose style RMS (`0.50 -> 0.47 rad`), reduced mean tilt (`27.3° -> 26.1°`), and balanced unseen-seed survival (**75.0 % on both seed `1001` and seed `2001`** at `≤ 40 N·s` pushes, up from `68.8 %` on `2001`).

## 7.26.0

### Active Ragdoll / DMS Lab: R5 damage & R6 anticipation visual showcase
- **R6 Anticipation showcase (`examples/features/active-ragdoll/main.ts`):** Added a prewarmed incoming bumper/projectile prop and two quick scenarios — **R6 Threat (seen → brace)** (approaches from the front so the character stiffens via `coContraction`, leans back, and raises both arms to guard its head before impact) and **R6 Threat (behind → blind)** (same approach from behind with zero bracing). Added a one-tap **Threat** button to the Simplified phone dock (alternates seen vs blindsided).
- **R5 Persistent damage showcase:** Added **R5 Leg injury (damage)** (weakens `leftLeg` via `xpbdDms.condition.applyDamage` and delivers a thigh shot) and wired `triggerDmsShot()` / threat impacts to apply per-region damage. Added live `BRACE` / `SHIELD` and `DMG` badges to the XPBD HUD stats line.

## 7.25.0

### DMS anticipation and bracing (realism plan R6, first cut)
- **`src/physics/dmsAnticipation.ts`:** `dms.send('threat', { pos, vel, kind, radius?, seen?, id?, ttl?, stop? })` adds a threat (up to 4, keyed by `id`). The new `anticipate` behavior (a `request`, priority 13) computes time to impact from the threat's motion relative to the centre of mass, and ramps a response over TTI 1 s → 0: `motor.coContraction` on torso, neck and legs, a lean and hips shift away from the threat (`balance.addLean` / `addHipsOffset` in the pre-pass), and, for `impact` / `projectile` / `vehicle` under 0.45 s, both arms up to guard the head (arms owned by a higher-priority behavior are left alone). **Unseen threats (behind the character, or `seen: false`) drive nothing.** Threats are extrapolated along `vel`, are forgotten when they land, pass or miss, or after `ttl`, and the behavior ends itself and zeroes the co-contraction it set. `dms.anticipation` exposes `level`, `shield`, `tti`, `config`. Inactive by default: the stability baseline is unchanged. Tests: `tests/dmsAnticipation.test.ts`.

## 7.24.0

### DMS BVH imitation/style rewards & multi-core procedural auto-tuner (Step 5 / R7)
- **BVH mocap pose imitation rewards (`src/physics/dmsBalancePolicy.ts`, `scripts/dms-train.mjs`, `scripts/dms-train-worker.mjs`):** Added `computeBvhPoseReward()` and optional `BvhImitationConfig` to `runBalanceEpisode()`, combining zero-allocation geodesic joint-angle comparison (`BvhClip.compare()`) with a DeepMimic-style exponential style reward (`weight * exp(-sharpness * rms^2)`) and `meanStyleRms` reporting. `npm run dms:train` now accepts `--bvh <clip.bvh> --style-weight <w> --bvh-facing-yaw <rad>`. Unit test added in `tests/dmsBalancePolicy.test.ts`.
- **Multi-core procedural auto-tuner (`scripts/dms-optimize.mjs`, `scripts/dms-optimize-worker.mjs`, `npm run dms:optimize`):** Added a standalone zero-dependency Node.js `worker_threads` ARS optimizer over any subset of the ~120 named `DmsSupervisor.tunables` (`--group <prefix>` or `--keys k1,k2,…`), optimizing in normalized `[0..1]` bounds against `runDmsBatch` stability (`--scenarios`), `runDmsRealism` (`--realism`), and optional assist-work minimization (`--min-assist`), with unseen-seed validation (`1001`) and JSON export (`--out`) compatible with `dms:batch --tune`.

## 7.23.0

### Active Ragdoll / DMS Lab: Simplified phone view
- **Simplified / Phone view (`examples/features/active-ragdoll/main.ts`):** Added a clean, thumb-friendly simplified view that auto-activates on phone/compact viewports and can be toggled anytime via the `📱 Simple` / `⚙ Full` top-bar pill or `?view=simple` / `?view=full`.
- **Compact bottom dock:** Hides desktop engineering controls (Inspector, Tuner, Studio, tier selector, and the ~40-control drawer) and replaces them with a two-row bottom dock containing the preset picker, **▶ Run**, **↺ Reset**, and one-tap **Shove**, **Shot**, **Stairs**, **R3 0-Assist** (zero-assist learned balance toggle), and **Stick** (on-screen touch pad, lifted cleanly above the dock) buttons. Entering Studio (`?mode=`) automatically exits Simple view.

## 7.22.0

### DMS hybrid zero-assist learned balance in `DmsSupervisor` & Lab toggle (realism plan R3.3)
- **Opt-in zero-assist learned balance core (`src/physics/dmsSupervisor.ts`, `src/physics/dmsBalancePolicy.ts`):** Added `DmsSupervisorConfig.useLearnedBalance` (default `false` to preserve existing baselines), `DmsSupervisor.learnedBalance`, `DmsSupervisor.setLearnedBalance(enabled)`, and `DmsTelemetry.learnedBalance`. When enabled, `BalanceBehavior` delegates directly to `DmsLearnedBalanceController.update(rig, desiredYaw, heightAt)` with strictly `0.00 J` external assist while all procedural overlays (`shot`, `headLook`, `pointGun`, `pointArm`, `grab`, `onFire`, `playRecipe`, etc.) continue to compose on top via body-region masks and fall detection hands off cleanly to `catchFall` / `smartFall`.
- **Active Ragdoll Lab toggle (`examples/features/active-ragdoll/main.ts`):** Added a live **"Zero-assist learned balance (R3)"** toggle in the DMS controls panel and updated the XPBD HUD readout (`XPBD 21-body`, `R3 zero-assist` badge). Added 4 hybrid supervisor tests in `tests/dmsBalancePolicy.test.ts` (zero-assist shove survival, `headLook + shot` overlay composition at `assist = 0`, knockdown handoff to `catchFall`, and runtime toggling).

### DMS persistent damage and fatigue (realism plan R5, first cut)
- **`src/physics/dmsCondition.ts`:** `DmsCondition` keeps `health` and `fatigue` in [0..1] for six regions (`head`, `torso`, `leftArm`, `rightArm`, `leftLeg`, `rightLeg`; all 20 joints mapped). `applyDamage` persists until `heal` / `reset`; `step(rig, dt)` builds fatigue while a region's `motorLoad` is above 0.7 and recovers it at rest; `torqueScaleForJoint(j)` returns the combined multiplier in [0.25..1]; `toLocomotionModifiers()` gives `DmsHybridTracker` its `injury` (worse leg's damage, plus which leg limps) and overall `fatigue`. Exported from the characters kit; tests in `tests/dmsCondition.test.ts`.
- **`DmsSupervisor.condition`:** stepped every fixed step and applied to motor strength next to the whole-body health tone (a no-op while pristine, so the stability and realism baselines are unchanged); `resetCharacterState()` restores it.

## 7.21.0

### DMS zero-assist learned get-up policy & ARS trainer (realism plan R3.2)
- **Zero-assist learned get-up controller (`src/physics/dmsGetUpPolicy.ts`):** Added `DmsLearnedGetUpController`, a compact deterministic `TinyMlpPolicy` (`40 -> 22` `tanh`, 902 params, **3.9 KB**, `< 0.01 ms`/step) combining a contact-driven multi-stage nominal pose guide (supine roll, prone hands-and-knees, squat-to-stand) with learned closed-loop residual corrections and clean handoff to `DmsLearnedBalanceController` at strictly `assist = 0`.
- **Multi-core ARS get-up trainer (`scripts/dms-train-getup.mjs`, `scripts/dms-train-getup-worker.mjs`, `npm run dms:train:getup`):** Added reverse-curriculum + harness-decay training across all CPU cores.
- **Status (honest finding):** Achieves **100 % zero-assist (`0.00 J`) squat-to-stand** on unseen seeds (`1001+`), while full flat-floor prone/supine-to-stand at strictly `0.00 J` remains a hard exploration problem for a 1-layer ARS policy and will use either a small capped residual assist (`≤ 0.2`) or a deeper PPO/AMP policy in a follow-up. Unit tests in `tests/dmsGetUpPolicy.test.ts`.

## 7.20.0

### DMS BVH reference clips (realism plan R0.4)
- **`src/physics/bvhRetarget.ts`:** `parseBvhClip(text)` parses BVH with three's `BVHLoader` (no DOM), maps CMU / Mixamo / Biovision / OpenSim bone names onto all 21 DMS bodies (20 joints), and samples joint-local quaternions, a `DmsPose` (`samplePose`) or a visual rig (`poseBones`) at any time `t`. Limbs get a rest alignment so T-pose and A-pose clips retarget onto our hanging rest. `clip.compare(rig, reference)` returns per-joint geodesic angle error (rad) and the RMS; `jointAngleErrors` compares two clip frames. Exported from the characters kit. Tests: `tests/bvhRetarget.test.ts`.
- **Studio A/B compare:** drop or pick a `.bvh` under "Reference clip (BVH)": the clip plays as A (or hidden, with A still simulated), B is compared against it every step, and the panel lists per-joint error, RMS and the worst joint. Facing yaw selector for clips that face the wrong way.

### DMS realism references completed & supine/prone split (realism plan R0.3)
- **All 10 scored ranges in `DMS_REALISM_REFERENCES` now have published citations (`src/physics/dmsRealism.ts`, `docs/dms/DATA_SOURCES.md`):** replaced the remaining 3 placeholder ranges (`stepThreshold` `0.25–0.41 m/s` from Robinovitch 2002 / Pai & Patton 1997; `fallThreshold` `1.3–1.65 m/s` from Thelen 1997 / Wojcik 1999 / Carbonneau & Smeesters 2014 / Cyr & Smeesters 2009; `fallDuration` `0.55–0.88 s` from Hsiao & Robinovitch 1998, measured from perturbation onset).
- **Supine / prone rise-time split:** `runDmsRealism` now reports `riseTimeSupine` and `riseTimeProne` separately alongside `riseTime`. Refreshed `docs/dms-realism-baseline.json` on the 21-body rig (**40 %**, 4/10 in range; `fallThreshold` 1.29 m/s, `riseTime` 2.68 s).

## 7.19.0

### DMS 21-body rig fidelity (realism plan R4)
- **21-body / 20-joint XPBD humanoid (`src/physics/articulatedBody.ts`):** Added **hands** (`HAND_L/R`, `WRIST_L/R` swing-twist for palm bracing, push-ups and grab orientation; `poseHumanoidRig()` now drives `handL`/`handR` directly), **toes** (`TOE_L/R`, `TOE_L/R` metatarsophalangeal hinge for heel-off, push-off and tiptoe contact in `computeSensors()` / `applyGroundedBalanceAssist()`), and **clavicles** (`CLAVICLE_L/R`, `CLAVICLE_L/R` sternoclavicular swing-twist for shrug and overhead reach). Existing indices `0..14` (bodies) and `0..13` (joints) are preserved; `resetStanding()` and `step()` traverse joints in precomputed topological order.
- **Supervisor, recipes, balance & inspector:** Updated `dmsRecipe.ts` (`DMS_JOINT_REGION`), `dmsSupervisor.ts` (`ARM_L/R_JOINTS`), `dmsExtendedBehaviors.ts` (`shoulderPos`, `handPos`, `ARM_BODIES`, clavicle/wrist stabilization, `AimCorrector`), `balanceController.ts` (neutral clavicle/wrist/toe drives), `dmsHybridTracking.ts` (null-bone guard), and `fineMotorInspector.ts` label.
- **Zero-assist balance policy retrained on 21-body rig (`src/physics/dmsBalancePolicy.ts`):** Retrained `DEFAULT_BALANCE_POLICY_B64` (2.95 KB, `0.00 J` assist) via `npm run dms:train -- --resume`: **81.3 % survival** on unseen seed `1001` (`68.8 %` on `2001`, `≤ 40 N·s` pushes).
- **Performance & stability:** Meets R4's ≤ 1.4× CPU budget (still `< 0.35 ms/frame` isolated, `< 0.45 ms/frame` under parallel load). `dms:batch --all`: `knockdown`, `shot`, `dropped`, `ledge` all **100 % with 0 % get-up timeouts**; `shove` 75 % on legacy SIMBICON pending Step 4 learned-balance integration. `docs/dms-baseline.json` updated.

## 7.18.0

### DMS zero-assist learned balance policy & multi-core ARS trainer (realism plan R3.1)
- **Zero-assist learned balance & push-recovery policy (`src/physics/dmsBalancePolicy.ts`):** Added `DmsLearnedBalanceController`, a compact deterministic `TinyMlpPolicy` (`36 -> 18` `tanh`, 666 params, **2.95 KB**, `< 0.01 ms`/step, zero allocations) driving internal joint motors only (`worldSpace = false`, `driveParentWorld = false`, strictly `0.00 J` external assist) with R2 muscle caps enabled.
- **Multi-core ARS trainer (`scripts/dms-train.mjs`, `scripts/dms-train-worker.mjs`, `npm run dms:train`):** Added a zero-dependency Node.js `worker_threads` Augmented Random Search (ARS) trainer with antithetic sampling, top-k elite filtering, push-impulse curriculum (`0 -> 40 N·s`), `--resume`, and `--write-default`.
- **Results (assist = `0.00 J`):** On unseen seeds (`1001` and `2001`, 16 multi-directional push episodes up to `40 N·s` each), the embedded default policy achieves **81.3 % survival on both seed sets** (up from 0 % for SIMBICON at `assist = 0` in `docs/dms-assist0-baseline.json`). Unit tests in `tests/dmsBalancePolicy.test.ts`.
- **Docs:** Updated `docs/DMS.md` and `docs/dms/` (`ROADMAP.md`, `REALISM_PHASES.md`, `STATUS.md`, `HISTORY.md`) with the learned motor core + automated training execution plan for R3+.

## 7.17.0

### DMS muscle model (realism plan R2)
- **Directional torque caps, Hill-type torque-velocity scaling, co-contraction, and asymmetric elliptical swing limits (`articulatedBody.ts`, `studio.ts`):** Added `AsymmetricSwingLimits` (`swingLimits`), `torquePosScale` / `torqueNegScale` (e.g. ankle dorsiflexion `0.28×` plantarflexion), closed-form concentric/eccentric torque-velocity scaling inside `solveJointMotor()`, `motor.coContraction` (stiffness/damping without moving target), and `ArticulatedConfig.muscleModel` (default `true`). `motorLoad` continues to report the share of the available cap in that direction at that speed. Pose Studio slider bounds automatically follow `swingLimits`.
- **Impact:** `dms:batch --all` reaches **100 % across all 5 scenarios** (shove assist work 683 → 470 J, knockdown get-up timeouts 42 → 29 %, realism assist power 68.3 → 57.7 J/s, head impact p90 4.55 → 4.37 m/s now in range). Forward/backward push-threshold asymmetry still awaits R3 (external pelvis assist masks weak dorsiflexion). Both baselines rewritten.

### DMS reactive-stepping references from open full text
- **`stepOnset` range 0.2–0.4 s → 0.47–0.61 s** and **`firstStepLength` range 0.2–0.7 m → 0.29–0.37 m** from PMC5466798 (*J Neuroeng Rehabil* 2017, PMID 28601095, Table 1, compiling Rogers 2003, Mansfield & Maki 2009 and Maki & McIlroy 1999). `firstStepLength` (0.35 m) stays in range; `stepOnset` (0.21 s) is now marked out because the controller skips the ~200 ms unloading/APA phase (and uses a short impulse rather than a ramped pull). Realism score **80 % → 70 % (7/10)**. `stepThreshold` explicitly marked unverified. `docs/dms-realism-baseline.json` rewritten.

### DMS rise-time reference from a published study
- **`riseTime` range 1.5–3.5 s → 3.0–4.5 s** (Schwickert et al. 2016: lie-to-stand median 3.7 s in adults 20–50, 5.7 s in adults 60+; the abstract has no spread, so ±20 %). **`headImpactSpeed` range 0–3 → 2.0–4.5 m/s** (29 video-captured falls: normal 1.76 ± 1.02 and tangential 1.27 ± 0.95 m/s, so p90 ≈ 4; young adults falling backward: 2.3 m/s protecting the head, 4.2 m/s not). The character's 4.55 m/s is just above it, because it never protects its head. The character's 3.2 s stays in range, score 80 %. The sources of the other ranges are marked verified or **unverified placeholder** in `DMS_REALISM_REFERENCES`; figures taken so far are listed in `docs/dms/DATA_SOURCES.md`. `docs/dms-realism-baseline.json` rewritten.

### DMS postural sway (`sense.sway`)
- **Quiet standing now sways like a person.** The standing COM target wanders by a seeded Ornstein-Uhlenbeck offset (`sense.sway` 3 mm RMS, `sense.swayTime` 2 s; `BalanceController.seedSway(seed)`, the realism quiet probe seeds it with the run seed). Quiet sway 1.5 mm / 2.2 mm/s → **2.7 mm / 4.2 mm/s**, inside the Santos & Duarte range (1.9–4.2 / 2.3–5.1; human median 2.8 / 3.4). Realism score back to 80 %. `sense.sway = 0` restores perfectly still standing.
- Stability on three seed sets (shove / ledge): seed 1 92 % / 100 %, seed 1001 96 % / 100 % (was 83 % shove before), seed 2001 100 % / 92 %; shove end jitter 0.12 → 0.34 (it keeps swaying). `docs/dms-baseline.json` and `docs/dms-realism-baseline.json` rewritten.

### DMS quiet-sway reference from real data (realism plan R0.3)
- **`DMS_REALISM_REFERENCES` sway ranges now come from the Santos & Duarte 2016 Human Balance Evaluation Database** (PhysioNet, Open Data Commons Attribution v1.0): 163 people on a force plate, 60 s at 100 Hz. COM sway estimated from the force plate with a complementary filter (low-passed COP + high-passed double-integrated horizontal force), adults 18–59 (n = 87), eyes open, firm surface, 10 s window after 2 s, p10–p90 of per-subject means: **RMS 1.9–4.2 mm** (was 1.5–6) and **speed 2.3–5.1 mm/s** (was 2–8). `scripts/dms-reference/santos-duarte-sway.mjs <dir>` reproduces the numbers (the 376 MB data set is not in the repo).
- **Realism score 80 % → 60 %, honestly:** the character sways 1.5 mm / 2.2 mm/s, a little *under* the human range (median 2.8 mm / 3.4 mm/s), so it stands slightly too still. `docs/dms-realism-baseline.json` rewritten.

### Docs
- **`docs/DMS.md` + `docs/dms/`:** the three DMS documents (tuning guide, review and fix plan, realism plan) and the original research plan are merged and split into a short index (`docs/DMS.md`) and nine topic pages (`docs/dms/`: architecture, tools, status, roadmap, realism phases, history, data sources, conventions, reference) so an agent reads only the page it needs. Old files removed; references repointed.

## 7.16.0

### DMS assist-off baseline (realism plan Phase 0.2)
- **`docs/dms-assist0-baseline.json`** (`dms:batch --all --runs 48 --set balance.assist=0 --set supervisor.getUpAssist=0`, with this release's sensorimotor delay): **every scenario collapses**, 0 % success and 100 % fell, on seeds 1-48 and 1001-1048. Without balance assist the character cannot stand still (leaves balance after a median 3.2 s with no push at all); without get-up assist no get-up ever gets through the `rise` stage, and the supervisor gives up after 3 attempts. Balance assist off with get-up assist on stands the character up again and again, for 2.5-5.5× the assist work. Per-assist split and causes in `docs/DMS.md`; this sizes Phase 3.

### DMS sensorimotor delay (realism plan Phase 1)
- **Balance reacts late, like a person** (`BalanceSenseConfig`, tunables `sense.stepDelay` 0.15 s, `sense.voluntaryDelay` 0.05 s, `sense.noise` 0.001 m): a ring buffer of sensed COM / velocity / capture point / support centre feeds the step decision and the corrective control a delayed, seeded-noisy view. Foot contacts and fall detection stay instant. A step is judged only once the delayed view includes its landing. `shotArms.reachDelay` 0 → 0.2 s. All `sense.*` = 0 is bit-identical to before.
- Realism score 50 → **80 %**: step onset 0.05 → 0.21 s, quiet sway into range, head impact p90 6.7 → 4.2 m/s. Shove 96 % on seed 1; pooled over seeds 1 / 1001 / 2001 ≈ 0.8 run per suite below no delay (seed 1001: shove 83 %). `docs/dms-baseline.json` (also refreshed for 7.14.1, which it predated) and `docs/dms-realism-baseline.json` rewritten.

### DMS realism score (realism plan Phase 0.3, 0.5)
- **`npm run dms:batch -- --realism`** (`src/physics/dmsRealism.ts`): seeded quiet-standing, push (0–150 N·s, any direction) and knockdown probes measure sway, step onset, first step length, step and fall thresholds (also forward / backward), fall duration, head impact speed, rise time and assist power, compare each with a human reference range and score the share in range. Ranges are approximate starting values, each naming the source to replace it from (`DMS_REALISM_REFERENCES`).
- **`docs/dms-realism-baseline.json`** (24 runs, seed 1): **50 %** (5/10). In range: first step length, step threshold, fall threshold, fall duration, rise time. Out: step onset 0.05 s (human ≈ 0.2–0.4: no sensorimotor delay), quiet sway 1.4 mm / 1.9 mm/s (slightly too still), head impact p90 6.7 m/s (no head protection), assist power 58 J/s.
- `--realism --baseline` fails when the score drops or a metric leaves its range. API: `runDmsRealism`, `compareDmsRealism`, `formatDmsRealism`, the three probes and `separatingThreshold`.

## 7.15.0

### DMS Realism Plan (Phase 0.1), Pose Studio & Tooling
- **External assist work & impulse telemetry (`articulatedBody.ts`, `dmsSupervisor.ts`, `dmsExtendedBehaviors.ts`, `dmsBatch.ts`):** Added `ArticulatedAssistStats` (`work` in J, `linearImpulse` in N·s, `angularImpulse` in N·m·s), `resetAssistStats()`, and zero-allocation `recordAssistVelocityChange()`, instrumented on `applyGroundAssistSubstep()`, `PhysicalGetUpBehavior` (roll, lift/orient, `centerOverFeet`), and `FallOverWallBehavior`. Registered `balance.assist` in `DmsTunables` and added `assist (J)` / `assist (N·s)` columns to `dms:batch`.
- **Pose Studio polish (`studio.ts`, `dmsRecipe.ts`):** Added an optional clamped `damping` parameter to `driveDmsPose()` (default `0.35`, Pose Studio uses `0.7`), smoothed Pose Studio target transitions (~60 ms) so fast slider drags / Rest / Mirror / Load never whip limbs, matched Pitch/Yaw/Roll sliders to each joint's actual anatomical limits, and disabled locked Yaw/Roll axes on 1-DOF hinges (elbows, knees).
- **Smoke-test port guard (`scripts/smoke.mjs`):** Probes the preview port before spawning `vite preview` (failing fast if an explicit `--port` is occupied or auto-picking a free ephemeral port when the default `4199` is busy), aborts immediately with `stderr` if `vite preview` exits early, and cleans up the preview process group on `SIGINT`/`SIGTERM`/`exit`.

## 7.14.1

### Physics & DMS
- **Implicit XPBD PD motor damping (`articulatedBody.ts`):** `solveJointMotor()` now applies force-limited implicit derivative braking (`applyPdAngularConstraint`, `MOTOR_DAMPING_TAU = 0.06`) before `solveJointPosition()`, eliminating the prolonged limb bounce and violent resonance seen on rapid target changes (e.g. Pose Studio sliders). Uses separate implicit denominators for P and D terms so light limbs (ankles, forearms, neck) keep full proportional stiffness, caps single-substep velocity removal at 50% on light bodies, and projects D-term damping onto the free hinge axis for 1-DOF hinges.
- **DMS realism plan (`docs/DMS.md`):** Added roadmap covering realism gaps, phased improvements, and open motion-data sources.

## 7.14.0

### DMS: fixes found with the tuning tools
- **No more falling again after getting up.** Slow drift after a get-up reached the 0.13 m step trigger, and "not captured" steps at 0.09–0.11 m escalated into stumbles that tipped the torso. Batch sweeps picked `balance.stepTriggerDist` 0.15 and `recoverDist` 0.12; on unseen seeds: shove 69 → 92 %, ledge 75 → 98 %, knockdown 96 → 100 %, dropped 94 → 96 %, shot 100 %.
- **Teeter tuned:** `teeter.hipsAway` 0.08 → 0.12, `leanAway` 0.3 → 0.2 (ledge, 8–28 N·s pushes: 78 → 94–96 % on two unseen seed sets). Teeter measured on vs off: worth 75 vs 13 % at 14–20 N·s. The `ledge` scenario now pushes 8–28 N·s and the teeter unit test 14–23 N·s (the old pushes no longer send it over).
- **fallOverWall no longer climbs back onto a ledge it slipped off:** new `FallOverWallConfig.maxAbovePelvis` (0.35 m) — a wall top higher than that above the pelvis can't be tipped over.
- **An auto-grab made while falling lets go when the get-up starts** (it pinned the hands to the ledge through the get-up). Grabs sent as messages keep their duration.
- **Hybrid and learned trackers are fixed-step too:** `FixedStepClock` (shared with `DmsSupervisor`), `clock.alpha` for posing between steps (`poseBlendedHumanoidRig(…, alpha)`); the lab uses it.
- **Aim correction:** pointing / pistol arms sagged ~6–7° under gravity; `AimCorrector` integrates the vertical error (`arms.aimCorrection`, `arms.aimCorrectionMax`): ~1–3°.
- `docs/dms-baseline.json` rewritten: shove 96 %, knockdown / shot / dropped / ledge 100 %, no re-falls (24 runs, seed 1).

### DMS Studio: making behaviors easier to develop
- **Poses and recipes (engine, `dmsRecipe.ts`):** reactions as data. `DmsPose` (joint angles, any subset; `captureDmsPose`, `mirrorDmsPose`, `driveDmsPose`) and `DmsRecipe` (region + phases of pose / duration / tone / blend / until grounded·airborne·settled + optional start push) played by the new `recipe` overlay behavior via `dms.send('playRecipe', { recipe, poses })` / `'stopRecipe'`. Built-in poses (rest, guard, armsOut, reachForward, flinchLeft/Right, curl, archBack, crouch) and recipes (flinch & guard, stagger back).
- **Studio modes in the active-ragdoll lab** (mode pill, `?mode=`): **Character view** (the character alone, close up: presets with auto-repeat and speed, joint markers by torque load or target error, the running behaviors' settings as sliders, pose snapshot), **Pose studio** (pose joint by joint, mirror, named pose library with JSON export / import), **Recipe builder** (edit phases, play / loop on the character, save, copy code), **A/B compare** (two characters, pinned vs current settings, same preset at the same moment, with the differences listed). See `docs/DMS.md`.
- Panning the view (two fingers / right-drag) stops the camera following until a scenario starts or **◎ Recentre**.

### Feature pages on phones
- **Every feature page:** on phones (upright, or sideways: ≤ 500 px tall, where the panel is a narrower left drawer and the stats stay inline) the top bar is one row (tier dropdown, short labels) with the stats on a thin line under it, and the panel is a shorter bottom sheet without the title block. Only one bottom sheet is open at a time (`claimBottomSheet` / `onBottomSheetClaimed` in `examples/features/shell.ts`); `lab.insets()` reports what the bar, panel and drawers cover so a page can frame its subject in what's left.
- **Active ragdolls & DMS:** the camera looks over the fall-over wall (it hid the DMS character from the chest down on every device), starts closer on phones, and centres its target in the free part of the screen (view offset from `lab.insets()`); a phone quick bar (preset · ▶ · ↺) shows when no sheet is open; the Tuner and Inspector share the bottom sheet and the Tuner's graphs fit a phone.

## 7.13.0

### DMS tuning tools: settings registry, event log, live tuner & graphs, batch runner
- **Settings registry (`dmsTune.ts`, `dms.tune`, `dms.tunables`).** ~120 hard-coded behavior constants (shot curl and tone, catchFall tuck / windmill / settle, get-up timeout / lift / roll / centring, taser / fire / writhe, teeter, collision, smartFall, grab, windmill, lean, head-look, wall roll-over, carried, underwater) are now named settings with range, unit and description, per character and read every step. `DmsTunables` puts them under one key space together with supervisor config, `BalanceConfig` (now also `assistMaxTorque`, `quietSettleTime`, `hipsOffsetMax`, `recoverHoldTime`), bullets, shot arms, injured arm, pointGun, fallOverWall and per-behavior blend times: `get` / `set` (clamped) / `reset(key|group)` / `changed()` / `toJSON()` / `load()` / `onChange()`. Changed values survive `resetCharacterState()`. Defaults are the old values exactly.
- **Event log (`dmsEvents.ts`, `dms.events`).** Behaviors starting and ending with the reason, messages (including ignored ones) and balance state changes, e.g. `end getUp — timed out upright after 3.2 s, handed over unsettled (capture point 0.31 m, 1 foot/feet down)` or `balance → stepping — capture point 0.15 m > step trigger 0.13 m`. Optional `DmsBehavior.explain()`; `BalanceController.lastReason`.
- **History recorder (`dmsRecorder.ts`).** Per-step ring buffers (no allocation): active behaviors, balance state, capture-point offset, pelvis height, COM speed, uprightness, blending joints, grab forces, and per joint the target error and torque-cap load (new `ArticulatedHumanoid.motorLoad`). Supervisor gains `onStep()`, `activeMask`, `behaviorNames`, `isActive()`, `sensorsView`, `simTime`, `steps`.
- **Batch runner (`dmsBatch.ts`, `npm run dms:batch`).** Seeded scenarios (`shove`, `knockdown`, `shot`, `dropped`, `ledge`, `preset:<id>`) scored per run (success, fell, re-fell, time to stand, get-up timeouts, gave up, max ICP, end jitter, leg saturation) with failure explanations from the event log; `--sweep key=a,b,c`; `--tune` / `--set`; baselines with regression checks (`docs/dms-baseline.json`). All five scenarios × 24 runs take ~12 s.
- **DMS Tuner in the active-ragdoll lab (Tuner pill / `T`).** Live sliders for every setting (search, changed-only, reset, JSON export / import, "copy batch command"), timeline graphs from the recorder with hover readouts, and the event log. See `docs/DMS.md`.

## 7.12.0

### DMS: declarative transitions, joint blending, fixed timestep
- **Transition table (`DMS_BEHAVIOR_RULES`, `dmsCore.ts`).** Every behavior has a role (`base`, `overlay`, `balanceModifier`, `request`), and the supervisor derives all transitions from it instead of per-message exit lists. Exactly one base behavior runs at a time, so a get-up's lift or a falling reaction no longer runs underneath `electrocute` / `writhe`; `smartFall`, `bodyRollUp`, `bodyRelax`, `fallOverWall`, `carried` and underwater now end whatever base was running; teeter and collision reaction end with balance. New `tests/dmsTransitions.test.ts` sends every ordered pair of 24 messages and checks the invariants each frame (57 of the 576 pairs broke them before).
- **Joint hand-over blending (`dmsMotorBlend.ts`, `config.motorBlend`).** When a different behavior starts driving a joint (a reaction starts, a grab lets go, balance resumes), the joint's target eases over from its last value in `min(blendIn, blendOut)` from the table instead of jumping in one frame. Works across parent-relative, world-space and stance-hip targets. Reflexes stay fast (taser 0.03 s, teeter 0.03 s) and balance takes joints back within 0.06 s. `motorBlend: 0` turns it off; telemetry gains `blendingJoints`.
- **Get-up rise centring.** Most physical get-ups used to hand over to balance only by timing out: the rise hovered with the pelvis ~0.25 m past the feet and the feet off the floor, and the character fell again about a second later. The rise now pulls the pelvis over the feet. Together with blending, failed get-ups over 96 knock-downs/drops went from 15 to 7 (the pull follows `motorBlend`, since without blending it made things worse).
- **Fixed timestep (`config.fixedStep`, default 1/60 s).** `DmsSupervisor.step(frameDt)` now accumulates frame time and runs whole fixed steps (at most `maxStepsPerFrame`, default 4, dropping the backlog after a hitch) and returns how many ran. The same reaction now plays out bit-identically at 30, 60 and 144 fps or with jittery frame times. Render between steps with the new `interpolationAlpha` and `ArticulatedHumanoid.poseHumanoidRig(bones, alpha)` / `getInterpolatedTransform()`; the active-ragdoll lab does, so slow motion stays smooth. `fixedStep: 0` restores the old per-frame step. `DmsHybridTracker` and `DmsLearnedTracker` still step the rig with the caller's `dt`.
- The long-thin-wall test now measures sideways drift while going over the wall (≤ 0.3 m), not during the get-up after it. New `tests/dmsMotorBlend.test.ts`, `tests/dmsFixedStep.test.ts` and a get-up success test in `tests/dmsStability.test.ts`.

## 7.11.0

### DMS Audit Hardening (Phases 1–4) & Active Ragdoll Lab Polish
- **Core XPBD Solver & Balance (`articulatedBody.ts`, `balanceController.ts`, `dmsCore.ts`):**
  - Fixed rotated `BoxCollider3D` yaw sign inversion, added yaw support to `dmsGroundHeightAt()`, and fixed `dmsGroundUnderFeet()` per-foot step height queries on stairs.
  - Fixed swing-twist limit angle measurement & child-frame twist axis, hinge 180°/refresh edge cases, finite cylinder top/bottom cap resolution & centerline fallback, and contact-point refresh before Coulomb friction & static-friction anchoring.
  - Made joint velocity damping conserve angular momentum via exact equal-and-opposite inertia-weighted impulses, respected `kinematic` across all solver/impulse/assist paths, clamped linear impulses, and cleared friction anchors/assist/submersion in `resetStanding()`.
  - Fixed `BalanceController` plant-phase `stableTime` zeroing bug, `reset()` modifier/request cleanup, shoulder/elbow `maxTorque` restoration, and commanded `desiredYaw` hold.
- **DMS Supervisor & 36 Behaviors (`dmsSupervisor.ts`, `dmsExtendedBehaviors.ts`):**
  - Added a `prepare()` pre-pass so balance modifiers (`lean`, `teeter`, `collisionReaction`, `pointArm`, `pointGun`) take effect on the same frame with zero lag; reset motor `worldSpace`/`driveParentWorld` each step.
  - Cleaned up message transitions (`electrocute`/`writhe`/`catchFall`/`getUp`), handcuff yielding, upright underwater exit, `PhysicalGetUp` ground height on boxes/stairs, `SmartFall` non-pelvis settle fallback, `PointGun` `lookAtTarget` + dynamic arm yielding, `FallOverWall` face selection & bounded assist, `Grab` arm aiming + pure `canHandle()`, and 4-slot overlapping `ShotReaction` impulse queue.
  - Scoped supervisor pin clearing (`clearSupervisorPins()`, preserving vault slot `2` and inspector slot `3`), gated `grabbing` telemetry on `bGrab.active`, and completed `resetCharacterState()`.
- **Learned Policy, Hybrid Tracking & Presets (`dmsLearnedPolicy.ts`, `dmsHybridTracking.ts`, `dmsPresets.ts`):**
  - Transformed `pelvis.angVel` into pelvis-local space in `DmsLearnedTracker`, widened `localUp.y` training coverage to `[-1, 1]`, clamped MLP residual outputs, moved vault pin to dedicated slot `2` with hand-proximity gating, and hardened `TinyMlpPolicy.deserialize()`.
  - Fixed `DmsHybridTracker.poseBlendedHumanoidRig()` double-root transform in `fullActive`, computed finite-difference `angVel` with frame-0 teleport guard, added `partialUpper` fallback without `animBones`, and removed FEL in-place Q-filter bias.
  - Stopped prior DMS behaviors on non-DMS presets, deferred `pointGun` firing until aimed, routed `bodyFoetal` → `bodyRollUp` and `bodyRelax` → DMS `bodyRelax`, and fixed `vault`/`fallOverWall` spawn height.
- **Active Ragdoll Lab, Environment Reactions & Fine Motor Inspector (`environmentReaction.ts`, `character.ts`, `examples/features/active-ragdoll/*`):**
  - Prevented mid-staircase `lowHop`, flat-edge false `stairsUp`, and wall-cushion braking when backing away; fixed `CharacterActor.standUp()` height query ordering and `test-wall` collider bounds; added platform & staircase side/back blockers for the hero.
  - Fixed `Fall from height` 4.5 m drop height, `KeyP` double-fire, `resetCharacterState()` + yaw preservation on learned handoff, Verlet/non-DMS mode cleanup, preset stair spawn height, inspector DMS pin release on takeover, Verlet budget release on Stand up, gizmo mid-drag hide safety, and `worldSpace` motor display.
  - Added prewarmed arena visual props (`pointGun`/`pointGunDual` pistols + target, `backpack`, `handcuffed` cuff link, `carried` ring, and `headLook`/`pointArm`/`leanTowardsObject` target marker).
- Added `docs/DMS.md` and 39 new regression tests across all DMS suites (107/107 passing).

## 7.10.0

### Dynamic Motion Synthesis — the rest of the Euphoria behavior set (36 behaviors)
All new behaviors run through `DmsSupervisor.send(type, params)`, named after the Euphoria messages, with typed payloads (`DmsMessageMap`). New code lives in `src/physics/dmsExtendedBehaviors.ts` (behaviors) and `src/physics/dmsCore.ts` (shared contract), exported from `fresnel-engine/characters`.
- **Leaning (12):** `leanInDirection` / `leanToPosition` / `leanTowardsObject` / `leanRandom`, the same four as `hipsLean*` (hold the hips shifted, up to 0.12 m) and `forceLean*` (an external push the character staggers with). Torso leans bend at the waist, ease in, and hold up to 0.3 rad with the feet planted; targets can be a point, a moving `Object3D` or a getter (`DmsTarget`). `stopLean` ends them.
- **Looking & aiming (8):** `headLook`; `pointArm`; `pointGun` with `pointGunExtra` (stiffness, aiming arc, support hand, look); `registerWeapon`, `setWeaponMode` (`pistol` with a cupping support hand, `dual`, `rifle`) and `fireWeapon` (recoil at the hand). Held weapons add their mass to the hands. Raised arms ease up, are counterbalanced with a slight lean back, and are aimed relative to the pelvis (aiming in the wobbling chest frame grew a chest-twist oscillation).
- **Shot configuration (5):** `configureBullets` (impulse scale, delivery period, share to the parent body, lever/torque scale, lift scale), `configureBulletsExtra` (per-region multipliers, impulse cap), `shotNewBullet` (stacks a hit onto a running reaction instead of restarting it), `shotConfigureArms` (wound arm, reach delay, free-arm windmill), `configureShotInjuredArm` (a hit arm goes limp), and `shotRelax` (muscles give out, legs first; the character stays down until reset).
- **Falls & surroundings (7):** `teeter` (automatic at ledges: blocks steps over the edge, leans/shifts hips back, windmills — in tests 13 of 18 ledge nudges stay up vs 6 of 18 without), `fallOverWall` (automatic when driven into a waist-high box: rolls over its top and lands on the far side), `smartFall` (adaptive windmill in the air, braces by fall direction, rolls on fast impacts), `bodyRollUp`, `armsWindmillAdaptive` (circles follow the actual tipping, within the shoulder's range), and `balancerCollisionsReaction` (automatic: lean away from and brace a hand against obstacles bumped while balancing). `bodyRelax` is now a real behavior too.
- **Character state (7):** `setCharacterHealth` (weakens muscles and balance; below 0.35 the character collapses and stays down), `setFallingReaction` (`catchFall` / `smartFall` / `rollUp` / `relax`), `setCharacterUnderwater` (treads water with the head up while submerged, gets up once out), `buoyancy`, `carried` (pelvis/chest follow a carrier's moving hold points), `defineAttachedObject`, and `configureConstraints` (handcuffs, behind the back, ankle cuffs, hands tied to a point).
- `DmsSupervisor.resetCharacterState()` clears message-set state (health, water, restraints, weapons, attachments, bullet/arm config); `reset()` still keeps it. New telemetry: `health`, `weaponMode`, `aiming`, `shotsFired`, `submersion`, `underwater`, `relax`, `restrained`.
- `BalanceController` gained per-frame composable requests used by these behaviors (`addLean`, `addHipsOffset`, `blockStepsToward`), a quiet-standing recovery path (a held off-centre load no longer keeps it stepping), and `maxUnsettledTime` (default 6 s: falls rather than shuffling forever).
- `ArticulatedHumanoid`: water (`ArticulatedEnvironment.water`: buoyancy per body from its submerged fraction, implicit drag), `attachObject` / `detachObjects`, and 8 pin slots (`ARTICULATED_PIN_SLOTS`).
- 19 new presets (42 total) in `DMS_PRESETS`, each with an expected `outcome`, wired into the active-ragdoll lab (ledge for `teeter`, a water surface for `underwater`).
- Added `tests/dmsExtendedBehaviors.test.ts` (19 tests); `tests/dmsStability.test.ts` now checks every preset against its expected outcome.

### Physics fixes
- **Fixed standing characters slowly spinning in place (7.9.2 regression):** a balanced character turned at ~0.7 rad/s (a full turn about every 9 s). Planted feet had almost no grip against twisting, so a small heel/toe rocking ratcheted into a spin, and since 7.9.2 nothing held the heading. Ground contacts now have **torsional friction**, and resting contacts use **static-friction anchors** (a contact point is held where it touched down until friction is exceeded) with a weight-based friction limit for the feet and a 2 mm contact margin; contacts are re-solved after the final joint pass of each substep. Quiet standing now has no spin, no creep and almost no tremor (jitter 0.06 → 0.001), and the stability test checks heading as well as position.
- Quiet-standing ankle tone lowered (0.55 → 0.45) for calmer planted feet with anchored contacts.
- Pin slots: the rig now has 10 (`ARTICULATED_PIN_SLOTS`). DMS restraints use 4–5 (hands) and 8–9 (ankles), carrying uses 6–7, and slots 2–3 stay free for custom use (the Fine Motor Inspector's drag tether uses 3). The supervisor only ever releases pins it set itself.
- The Fine Motor Inspector's `setBodyMass` and the new attached objects interoperate: a mass set with `setBodyMass` becomes the body's own mass that `detachObjects()` restores.

### Environment-Aware Humanoid Locomotion Reactions
- Added `EnvironmentReactionController` and `sampleWalkableHeight` (`src/physics/environmentReaction.ts`, exported from `fresnel-engine/characters`) for real-time humanoid awareness of 3D geometry while walking/running:
  - **Stairs:** detects climbable steps (`<= 0.38 m`) ahead so the character smoothly ascends and descends staircases with slope-matched torso lean and gait-synced high knee lift.
  - **Wall / Pillar Hand-Brace:** probes ahead for tall walls and pillars (`BoxCollider3D` / `CylinderCollider3D`) and raises both arms forward with dorsiflexed palms and progressive elbow compression as distance closes.
  - **Low-Obstacle Automatic Hop:** detects low barriers (`0.38–1.12 m`) while moving forward and automatically triggers an athletic hop with tucked hurdle knees to clear them cleanly.
- Added `tests/environmentReaction.test.ts` (3 tests verifying 8-step stair climbing, wall/pillar hand-brace + turn-away release, and automatic low-barrier hopping).
- Wired `EnvironmentReactionController`, a solid test wall (`2.2 m`), a low hurdle (`0.56 m`), and live reaction telemetry into `examples/features/active-ragdoll/`.
- Added a **Fine Motor & Limb Inspector** (`examples/features/active-ragdoll/fineMotorInspector.ts`) plus `ArticulatedHumanoid.setBodyMass()` and `setJointConstants()` (`src/physics/articulatedBody.ts`):
  - Select any ragdoll (XPBD 15-body articulated dummy or any Verlet actor) via dropdown or `Alt+Click` in 3D, with a live 3D marker sphere and actual-angle / velocity / pin-force readout.
  - Adjust every per-joint and per-body constant live: target Pitch/Yaw/Roll (`-180°..+180°`), motor strength, max torque (`N·m`), damping, motor compliance, min/max angle & swing-cone limits, limit compliance, body mass (`kg`), kinematic lock, and global gravity / friction / substeps / scales (plus per-joint Verlet constants and impulse nudges).
  - Drag any limb directly in 3D (`Shift+Drag` or **Drag limbs (3D)** mode) via a force-limited XPBD pin tether, with optional **Sticky pin**, **Pin pelvis (air)** marionette mode, **Zero-G**, and **Download tuning JSON**.

### Fine Motor Inspector — review fixes
- **Edits stick while a preset runs.** DMS, hybrid and learned controllers rewrite every XPBD motor's strength, torque, damping and target each step, so any inspector motor edit (or drag, rotate, kinematic lock) now *takes the rig over*: the controller pauses and the body keeps its current pose (new `ArticulatedHumanoid.holdCurrentPose()`). A banner shows who owns the rig; triggering a preset hands it back.
- **Main panel no longer wipes inspector values.** Inspector overrides (XPBD global motor scale, per-actor Verlet constants, marked •) are re-applied after the main panel's sliders / Reset-to-defaults rewrite the config.
- **Reset clears inspector state.** The lab Reset drops kinematic locks, pelvis pin, Zero-G, edited masses/limits, pins and overrides; starting any preset/scenario drops the puppet-only state (locks, pins, Zero-G) so a locked limb never stays frozen in the next scenario.
- **WASD no longer despawns a held puppet** (the camera follows the hero while it walks, then returns).
- **Verlet dragging is a positional pull**, not an impulse every step: new `CharacterActor.setJointPin(joint, target | null, stiffness)` holds a joint inside the solver iterations with velocity damping, so no muscle stun / joint weakening and no overshoot; the grab keeps the offset from the clicked point.
- **Sliders don't jump.** Target Euler angles are cached per joint (no re-derivation past ±90° pitch); min/max limits stay ordered (`setJointConstants` pushes the other bound along), Verlet hinge limits likewise.
- **`setJointConstants({ defaultMaxTorque })` now also sets the live motor cap** (nothing read the default after construction).
- **Picking hits what you clicked:** XPBD bodies are ray-tested against their boxes and Verlet bones against capsules, nearest the camera wins, and the XPBD pin anchors at the clicked point (grab a forearm near the wrist and the wrist moves).
- **No mid-session compiles:** the inspector (marker, tether, rotate gizmo incl. its drag-only axis line) is built before `prewarm`; the smoke test now opens the inspector and fails on any compile.
- **Env-reactions fix:** the hero's step-up ground height is measured from its feet, not its ragdolled pelvis (new `EnvironmentReactionController.walkableHeightAt()`), so ragdoll particles no longer snap onto the 0.56 m hurdle or 0.92 m vault box. Automatic hops check the flight path and landing (no hop into a wall or off a > `maxHopDrop` drop), and the documented wall cushion is implemented (forward input eases off inside `cushionDist`).
- **New capabilities:** per-actor Verlet muscle weights and hinge/cone limits (`ActiveRagdollController.setMuscleWeight / setHingeLimit / setConeLimit / resetTuning`, `hingeLimits`, `coneLimits`) with inspector controls, plus mode, self-preservation, impact-weakening, self-collision, soft-limit, NBP and rotational-impact switches; rotate gizmo and **Hold current pose** for direct XPBD posing, **Hold pose after drag**; live-refreshing sliders; **Load tuning JSON** (v2 export includes Verlet actors) and per-joint / per-actor reset; Orbit / Select / Drag tools for touch; on phones the inspector shares the bottom sheet with the lab panel, hides the touch pad, and its toggle lives in the top bar instead of over the stats; crowd selections use stable ids.
- Added `tests/fineMotorInspector.test.ts` (10 tests).

## 7.9.2

### Dynamic Motion Synthesis — Long-Run Stability: No More Thrashing Presets
- Fixed DMS characters vibrating, sliding and eventually "spazzing out" when left alone. The pelvis balance assist was applied as one velocity kick per frame; the solver swung the pelvis back within the frame and the assist's damping read that swing as motion, sustaining a 60 Hz buzz. `ArticulatedHumanoid.applyGroundedBalanceAssist` now records a request that the rig applies inside every substep with implicit (step-size-independent) damping, and gained a horizontal centre-of-mass term (`setGroundedHorizontalAssist`) so balance's restoring/braking forces are no longer per-frame kicks either. Balance gains were re-tuned for the new integrator.
- Fixed standing characters sliding ~0.1 m/s across the floor until they hit something and fell: balance kept twisting the pelvis toward the commanded yaw while the planted feet faced slightly elsewhere. Facing now follows the planted feet while standing quietly (`BalanceController.currentFacingYaw`); setting a new `desiredYaw` still turns the character.
- Fixed the fall → get up → fall loop: the get-up lift was underdamped (ζ ≈ 0.27) and aimed 5 cm above rest height, throwing the feet off the ground. It now rises critically damped, and hands back to balance once the body is at rest upright on both feet with its capture point near the stance (or upright at its timeout).
- Added time hysteresis to the balance FSM so residual sway can't flip standing ↔ stepping every few frames, and auto-grab no longer grabs the edge of a box the character is lying on top of.
- Added `frameVel` / `frameAngVel` (velocities averaged over the last `step()`) to articulated bodies.
- Added `tests/dmsStability.test.ts`: quiet standing at 4 and 8 substeps must not slide or buzz, and every DMS/learned preset must come to rest within 25 s. In the active-ragdoll arena all 20 DMS/learned presets now end standing, settling in ~4–17 s.

### Feature Labs
- Added a **Reset settings to defaults** button to the top of every feature page's Controls panel (`lab.resetDefaults()`). Settings are kept in the page URL so they can be shared, which is why they survive a refresh; the button restores every control and clears them from the URL.

### Active Ragdolls & DMS Lab Fixes
- Fixed manual hero locomotion walking in place / teleporting in `examples/features/active-ragdoll/`: wrapped `rig.root` in a `THREE.Group` container (matching `GLTFLoader` scenes) so `AnimationMixer` tracks on `root.position` no longer overwrite `skinnedRoot`'s world position, added `actor.interpolate(alpha)` in `onRender`, and added smooth orbit-camera follow.
- Fixed the on-screen touch movement stick overlapping under the left lab panel by raising `.fe-touch-root` above the lab chrome and shifting `.fe-stick-base` clear to `left: 356px` whenever the side panel is open.

## 7.9.1

### Dynamic Motion Synthesis — Review Fixes: Two-Handed Grabs, Honest Get-Up & Root-Assist Control
- Fixed `grab` only ever latching one hand: latching is now tracked per hand, so both hands hold a ledge, and a grip broken by overload still never re-latches. Hand targets now spread along the character's own left/right axis (explicit `targetPoint`) or along the grabbed edge (auto-grab now snaps to the nearest top-face perimeter edge) instead of along world X.
- `getUp` no longer reports success after its 3.2 s timeout when the character is still on the floor: a timed-out attempt is `'failed'`, leaves balance `'fallen'`, and the supervisor retries up to the new `DmsSupervisorConfig.maxGetUpAttempts` (default `3`) before giving up and staying down. `send('getUp')`, `send('balance')` and `reset()` start fresh attempts. New `getUpAttempts` / `gaveUpGettingUp` telemetry. Roll-over now spins about the body's long axis, so it works whichever way the character is lying.
- Added `BalanceConfig.assist` and `DmsSupervisorConfig.getUpAssist` (`0..1`, default `1`) scaling the external pelvis/chest forces balance and get-up apply; `0` leaves them to the joint motors alone. Defaults keep the existing feel.
- `DmsContext.claimedRegions` now reports the regions owned by *higher*-priority active behaviors (it was inverted); `catchFall` yields torso and legs as well as arms. Behaviors are sorted by `priority`.
- Phase 4: added `getDefaultResidualPolicy()` so `DmsLearnedTracker` reuses one distilled policy instead of retraining per instance; the teacher now covers `spinRecovery` yaw rates (up to 9 rad/s); the vault hand-plant latches once per maneuver; docs now state that the manifold basis is hand-authored and the training is full-batch momentum descent.
- Removed per-frame allocations from DMS motor loops and get-up, fixed `BalanceConfig` doc defaults, and fixed a settle timer that could advance twice per frame.
- Added `tests/dmsRobustness.test.ts` (6 tests).

## 7.9.0

### Active Ragdolls & DMS Lab: GTA-Style Behavior Presets, Manual Control & Lightweight Skybox
- Added `DMS_PRESETS` / `applyDmsPreset()` (`src/physics/dmsPresets.ts`, exported from `fresnel-engine/characters`) with 23 GTA IV/V-style Euphoria behavior presets (`bodyBalance`, `staggerFall`, `yanked`, `shot`, `shotSnap`, `shotShockSpin`, `shotFallToKnees`, `shotInGuts`, `shotFromBehind`, `catchFall`, `highFall`, `rollDownStairs`, `braceForImpact`, `bodyFoetal`, `electrocute`, `onFire`, `bodyWrithe`, `grab`, `upperBodyFlinch`, `diveRoll`, `vault`, `spinRecovery`, `bodyRelax`) + `tests/dmsPresets.test.ts`.
- Wired the 23-preset selector (`KeyP` to trigger), manual hero control via keyboard (`WASD`/Arrows + `Shift` sprint + `Space` jump), mouse orbit follow camera, and `TouchControls` (auto-shown on touch devices + toggleable on desktop) into `examples/features/active-ragdoll/`.
- Replaced `GameSky` in `examples/features/active-ragdoll/` with a lightweight gradient skybox + directional sun & hemisphere fill for faster startup and cleaner physics inspection.

## 7.8.0

### Dynamic Motion Synthesis — Phase 4: Lightweight Learned Policy & Latent Motion Manifolds
- Added `TinyMlpPolicy`, `LatentMotionManifold`, `DmsLearnedTracker`, `distillMlpPolicy`, and `buildDefaultResidualPolicy` (`src/physics/dmsLearnedPolicy.ts`, exported from `fresnel-engine/characters`):
  - **Zero-Allocation MLP Policy Runtime (`TinyMlpPolicy`):** deterministic `Float32Array` neural inference (`< 0.05 ms` per call) with input normalization and compact binary serialization (`~5.6 KB` for the `12 → 24 → 42` residual stabilizer, well under the `100 KB` budget).
  - **Deterministic Offline Distillation (`distillMlpPolicy`):** zero-dependency TypeScript teacher-to-student backprop trainer with reproducible seeding.
  - **Ye & Liu Latent Motion Manifolds (`LatentMotionManifold`) + `DmsLearnedTracker`:** style-parameterized (`athleticism`, `tuck`, `speed`) acrobatic transitions (**Dive roll**, **Vault barrier** with automatic hand-plant pin, and **Spin recovery**) with seamless handoff into `DmsSupervisor` balance/get-up on completion.
- Added `tests/dmsLearnedPolicy.test.ts` (5 tests: `< 100 KB` weight size & `< 0.10 ms` inference & binary round-trip, deterministic distillation MSE reduction, style modulation, full XPBD execution of all 3 maneuvers with zero NaNs, and `< 0.40 ms/frame` CPU budget).
- Added a low vault barrier, **Dive roll / Vault barrier / Spin recovery (Learned MLP)** scenarios, **Phase 4: Learned Policy Style** sliders, and a one-click **Export debug JSON** snapshot button (`window.__fresnel.exportDebug()`) into `examples/features/active-ragdoll/`.
- Fixed `CharacterActor.resetPose()` leaving un-keyframed humanoid bones (`thighL/R`, `shinL/R`, `upperArmL/R`, etc.) in their last ragdoll rotations by snapshotting every bone's rest `position` and `quaternion` in `attachSkinnedModel()` and restoring them before restarting `idle`.

## 7.7.0

### Dynamic Motion Synthesis — Phase 3: Partial-Body Physics, Feedback Error Learning & Modular Locomotion Modifiers
- Added `DmsHybridTracker`, `FeedbackErrorLearner`, and `LocomotionModifiers` (`src/physics/dmsHybridTracking.ts`, exported from `fresnel-engine/characters`):
  - **Feedback Error Learning (`FeedbackErrorLearner`, SIMBICON §6):** cyclic phase-binned feed-forward offsets with linear interpolation, 1-bin anticipatory phase lead, and a zero-phase ILC Q-filter so low-gain motors track periodic clips smoothly without limb resonance (zero per-frame allocations).
  - **Partial-Body Active Physics (`partialUpper` / `fullActive`):** added infinite-mass `kinematic` body anchoring to `ArticulatedHumanoid` so legs stay locked to kinematic walk/run clips while the spine, chest, neck, head, and arms run live XPBD physics (`triggerUpperBodyFlinch`) with zero pelvis-drop jitter.
  - **Modular Locomotion Modifiers (`LocomotionModifiers`):** composable injury limp, surface drag (mud/sand knee lift & lean), terrain slope pitch, fatigue hunch, and lateral turn banking layered onto motor targets.
  - **Zero-Pop Pose Blending (`poseBlendedHumanoidRig`):** per-region quaternion slerp between animated clip bones and XPBD rigid-body poses.
- Added `tests/dmsHybridTracking.test.ts` (5 tests: FEL periodic error reduction & bounds, `partialUpper` leg lock + upper-body flinch & recovery, locomotion modifiers, `poseBlendedHumanoidRig` slerp continuity, and `< 0.40 ms/frame` CPU budget).
- Wired **Hybrid walk + flinch (FEL)** and live Injury / Fatigue / Surface Drag / FEL controls into `examples/features/active-ragdoll/`.
- Fixed three ragdoll polish bugs:
  - Conserved net linear momentum in `ActiveRagdollController.applyMuscleDrives`, relaxed self-preservation bracing once settled on the ground, and added a static-friction deadzone + grounded sleep settle in `CharacterActor.stepRagdoll` so downed ragdolls no longer slowly creep across the floor.
  - Added `CharacterActor.resetPose()` and wired it into `examples/features/active-ragdoll/` so **Reset** snaps every doll cleanly back to an upright idle pose instead of leaving actors mid-stand-up blend.
  - Tuned the XPBD staircase friction (`0.22`), tumble muscle compliance, and stumble impulse so **Stairs tumble (XPBD)** tumbles all 8 steps onto the bottom floor.

## 7.6.0

### Dynamic Motion Synthesis — Phase 2: Composable Behavior Supervisor & Euphoria-Style Reflexes
- Added `DmsSupervisor` (`src/physics/dmsSupervisor.ts`, exported from `fresnel-engine/characters`) implementing a Faloutsos-style composable behavior supervisor with priority arbitration, per-region body masks (`DMS_REGION`), `expectedPerformance` failure/completion handoffs, and a typed behavior message bus (`dms.send(...)`):
  - `balance` (SIMBICON 3D balance & stepping), `shot` (localized impulse + wound-reach arm drive + gut curl + leg buckle), `catchFall` (airborne `armsWindmill` + `pedalLegs`, near-ground `braceForImpact` & chin tuck), `grab` (3D ledge/box edge scan + force-limited XPBD hand pins that break cleanly when overloaded), `electrocute` (18 Hz taser tetanic spasm), `onFire` (frantic arm flail), `writhe` (downed curl), and `getUp` (physical `rollOver` → `pushUp` → `rise` recovery back into `balance`).
- Added force-limited world-space pin constraints (`setPin`, `clearPin`, `clearAllPins`, `pins`) to `ArticulatedHumanoid`.
- Added `tests/dmsSupervisor.test.ts` (5 tests: composed shot + balance, full Faloutsos knockdown → catchFall → getUp → balance chain, force-limited ledge grab & pin break, electrocute/onFire/writhe stability, and `< 0.35 ms/frame` CPU budget).
- Wired `Digit9` (DMS shot + wound reach), Taser, On Fire, and Ledge Grab scenarios into `examples/features/active-ragdoll/`.

## 7.5.0

### Dynamic Motion Synthesis — Phase 1: SIMBICON 3D Balance, Capture-Point Stepping & Stumbling
- Added `BalanceController` (`src/physics/balanceController.ts`, exported from `fresnel-engine/characters`) on top of `ArticulatedHumanoid`:
  - Quiet 3D standing balance (ankle/hip inverted-pendulum sway compensation + grounded stance-leg upright assist).
  - Automatic 4-state SIMBICON protective stepping & stumbling (`liftLeft → plantLeft → liftRight → plantRight`) triggered when the Instantaneous Capture Point leaves the support polygon, with continuous sagittal & coronal COM $(d, v)$ swing-hip feedback ($\theta_d = \theta_{d0} + c_d d + c_v v$), passive lower-leg swing, and arm counter-momentum windmilling.
  - Faloutsos-style `expectedPerformance` (`'ok' | 'succeeded' | 'failed'`) that cleanly yields to `'fallen'` on unrecoverable blasts/tips.
- Upgraded `ArticulatedHumanoid` with 3-point tripod sole probes (anatomical heel + inner/outer forefoot), `ARTICULATED_JOINT` named indices, `driveParentWorld` motor support, and `applyGroundedBalanceAssist`.
- Added `tests/balanceController.test.ts` (5 tests: 3 s quiet standing, 220 N diagonal shove recovery, 4-direction 180 N push gauntlet, 700 N blast fall detection, and `< 0.35 ms/frame` combined CPU budget).
- Wired **Shove & balance (SIMBICON)** (`Digit7`) and **Heavy stumble (SIMBICON)** (`Digit8`) into `examples/features/active-ragdoll/` with live state/step/ICP telemetry.

### Curbside: the original's world effects (the rest of Phase 6)
Ports of original Curbside's `world/searchlights.ts`, `render/look.ts` (the beams), `world/cityMesh.ts` (the lamp
housings), `render/fireworks.ts`, `world/parkWater.ts`, `render/waterLook.ts` and `render/flyovers.ts`, in
`examples/curbside-city/worldFx.ts`, pinned against the original's own output where it is data
(`tests/curbsideWorldFx1to1.test.ts`, with fixtures from the original's code on the City map).
- **Searchlights:** the original's six, on downtown's tallest roofs (at least 9.5 m, 110 m apart), on the roofs the
  port draws. At night each sweeps a 16 × 60 m beam ±63° about its heading, with the lamp's glare, in the cars' glow
  batch. The housings are two instanced draws, City only.
- **Midnight fireworks:** from 23:30 to 00:45, shells burst 14–22 m up over the part of the show (150 m round the City
  centre) in view, every 0.7 s at full strength: 46 coloured streaks each (× the effects density) in the effects
  particles, a flash in the air and its colour on the road below, stronger on a wet road.
- **Fountains and sprinklers:** the City's 11 plaza fountains throw a plume and 8 rim arcs, with mist, day and night
  (cyan and glowing at night); its 13 sprinklers sweep their fans by day while it's dry, 45 s on in 75. Drops fly
  ballistic in a particle pool of their own (City only). Differences: the drops are round, not streaks; at night they
  are fully additive where the original's are partly.
- **Flyovers:** planes and blimps pass over by day every 70–140 s, as shadows (and a plane's faint contrail) in
  `ubCloudShade`, on the island's ground, paving and buildings; on Northridge 40% are the water-bomber. Differences: the
  shadow doesn't fall on cars and people; the water-bomber's engine drone isn't ported.
- **Fix:** five of the six firework colours in `src/world/worldEffects.ts` (`FIREWORKS_COLOURS`) weren't the original's.
- Not yet compared side by side with the original (the release checks' visual step).

## 7.4.1

### Curbside: controls and HUD layout fixes (`examples/curbside-city/`)
- **Space no longer fires in the car on first load.** The session starts in the car, but `CurbsideInput` started in
  the `'foot'` context, so until the first exit and re-entry Space was both the handbrake and fire/punch. The
  context now follows the starting `onFoot` state.
- **The HUD stacks from measured edges, not fixed offsets** (`game.ts` writes `--topbar-bottom`, `--speedo-bottom`,
  `--hud-right-bottom`, `--hud-score-bottom` from a `ResizeObserver`):
  - top right: speedo, then the weapon pill, then the score HUD (score, BEST, cash counter), which was pinned at a
    fixed top and drew over the speedo; on a narrow screen the radar goes under them;
  - top left: the info panel goes under the pill bar however many rows it wraps to (it was covered by the second
    row on a narrow screen), and scrolls inside itself on a short landscape phone instead of running off the bottom.
- **The pill bar keeps to the left half on every device**, not only on touch: the ❚❚ pause button owns the top
  centre and drew over the Talk / Debug pills on a desktop.
- Checked headless at 1955×1080, 1280×720 and 844×390: no HUD element overlaps another. Not covered: portrait
  (touch shows the rotate overlay) and the info panel opened over the touch-mode radar (closed by default on touch).

## 7.4.0

### Dynamic Motion Synthesis — Phase 0: 15-body XPBD Articulated Rigid-Body Solver
- Added `ArticulatedHumanoid` (`src/physics/articulatedBody.ts`, exported from `fresnel-engine/characters`): a pure-TypeScript, zero-allocation 15-body XPBD articulated rigid-body solver with anthropometric masses/inertias (~75 kg), 14 hinge/swing-twist joints with soft limits, force-limited internal orientation motors (supporting local- and world-frame targets), 3D environment contacts (heightfield, 3D boxes/stairs, cylinders) with Coulomb friction, non-adjacent self-collision, whole-body biomechanical sensors (COM, angular momentum `L`, foot contacts, Instantaneous Capture Point), and direct 18-bone `HumanoidRig` posing.
- Verified in `tests/articulatedBody.test.ts`: zero NaNs, watertight joints, and no floor tunneling across a 10,000-substep 3D staircase tumble at **~0.13 ms/frame** (240 Hz internal).
- Added an 8-step 3D staircase and **Stairs tumble (XPBD)** scenario (`Digit6`) to `examples/features/active-ragdoll/`.

## 7.3.0

### Feature showcase: Active ragdolls (`examples/features/active-ragdoll/`)
- Added an **Active ragdolls** feature section under the new **Physics & Characters** area in the Features catalog (`examples/features/catalog.ts`), with an interactive showcase lab (`examples/features/active-ragdoll/index.html`, `main.ts`) registered in `vite.config.ts` and `scripts/smoke.mjs`.
- Demonstrates `CharacterActor`, `ActiveRagdollController` and `RagdollBudgetPool` (`fresnel-engine/characters`) on an in-memory 18-bone skinned humanoid (plus a 17-joint procedural mannequin toggle) with live scenarios (`1` car hit, `2` fall from height, `3` shoulder shot, `4` crowd blast, `5` stand up, `0` reset), slow-motion inspection, mode switching (`active`, `animated`, `bracing`, `limp`, `simple`), live tuning sliders (PD muscle strength, NASA NBP tension, soft-limit stiffness, self-preservation, impact weakening, self-collision) and a pooled crowd dummy slider showing per-tier `RAGDOLL_ACTIVE_LIMIT` caps and live telemetry.

## 7.2.0

### Occlusion culling: pooled, and terrain and grass culled too (backlog items 9 and 10)
- **One pool for every batch** (`OcclusionCuller`): shared source, visibility and indirect-argument buffers. The
  decision runs once a frame for all batches, the copies once per per-instance layout, the previous-matrix copy and
  the counter read-back once. Twins draw their slice through the indirect draw's `firstInstance`, which needs
  `indirect-first-instance` (most desktop GPUs; `occlusion.merged`). Without it every batch is a pool of its own, as in
  6.16. Render Lab: 32 batches in 19 dispatches a frame, 8 of them the pyramid (6.16 took 5 per batch).
- **New bounds:** `register(mesh, { whole: true })` culls a batch as one unit, with one box round all its instances
  and no per-instance work (a whole batch may swap its index buffer without a rebuild); `register(mesh,
  { instanceBounds })` takes boxes the game writes per instance, for geometry a shader places. A plain mesh is now
  culled whole (its own buffers, no copies).
- **Terrain:** `QuadtreeTerrain.occlusionBounds` holds each drawn leaf's box, with the exact height range of the baked
  map its vertex shader samples (skirts and the plaza tuck included). **Grass:** `Grass.occlusionBatches`, one per 24 m
  chunk, culled whole. Render Lab registers both. From the forest floor: 14.8k of 20.8k instances hidden.
- **Fix:** rebuilding the culler (a `register` after the first frame, `unregister`, a batch whose arrays the game
  replaced) disposed the twins' geometries, and three then destroyed the original's index, position and instance
  buffers, which the original keeps drawing ("used in submit while destroyed"). A rebuild now only detaches the twins.
  The bug was there since 6.16.
- `occlusion.stats` adds `dispatches` and `pools`; the counters of all pools are read back in one wait.
- New `scripts/occlusion-headless-check.mjs`: culling on vs off on SwiftShader (any box), counters, WebGPU errors.
  Checked: same image on and off at four spots, the same counters pooled and per batch, no errors.
- **Measured on a Quadro P1000** (`scripts/occlusion-check.mjs`, Render Lab High, 1280×720; `docs/OCCLUSION_STUDY.md`):
  the culler's compute is +0.19–0.20 ms a frame for 32 batches, against +0.22–0.23 ms for 6.16's 6. The terrain and
  grass add 13–42% occluded triangles in the forest (up to 187k) and 16–24 culled draws, with the same images
  (moving path ≤ 0.64% of pixels apart, as before). Frame time on High doesn't measurably change: Render Lab's
  ~30 ms frame there is post-processing and pixel work.
## 7.1.0

### Curbside UI & story port, Phase 5: full HUD, shop & progress sheets, talk panel, threats
- Ported 1:1 from Original Curbside into `examples/curbside-city/ui/`:
  - `CurbsideProgressHud` (`progressHud.ts` + `progress.css`): rolling `$` cash counter (`ROLL_RATE = 5`, `$1/frame` floor, `$0.5` snap) + `+$`/`−$` chip, top-centre `#activity` card with `clock()` / tenths timer and `.urgent` pulse, slam-in `#act-banner` with `holdBanners` / `releaseBanner()` across WASTED/BUSTED, and `#act-prompt`.
  - `CurbsideShopSheet` (`SAFEHOUSE`), `CurbsideStatsSheet` (`PROGRESS` completion SVG ring + export chips + `ScrollNav`), and `CurbsideResultsCard` (Chaos Run score/medal breakdown + `RETRY`/`FREE ROAM`/`TITLE`) in `progressScreens.ts`.
  - `CurbsideTalkPanel` (`talkPanel.ts` + `talk.css`): live-world compact bottom-centre citizen conversation panel with 1–7 number keys and gamepad D-pad/stick nav.
  - `CurbsideThreatIndicators` (`threats.ts`): off-screen red/orange edge chevrons pointing at hostile peds and pursuing officers.
- Wired all Phase 5 UI components plus the engine UI kit Phase 2 widgets (`WantedHudWidget`, `ScoreHudWidget`, `AreaCardWidget`, `StampBanner`) into `examples/curbside-city/game.ts`, with `PROGRESS` and `SHOP` accessible directly from `PauseOverlay`.
- Added 1:1 tests in `tests/progressHud1to1.test.ts` and `tests/townNewsAndShop1to1.test.ts`.

## 7.0.0

### 7.0 split complete: the kits leave the core entry points (Step 6)
- **Breaking:** `fresnel-engine` and `fresnel-engine/webgpu` no longer export the genre-kit names (941 of the 2,119
  names 6.x exported). Import them from `fresnel-engine/urban`, `/vehicles`, `/characters`, `/combat` and `/stylized`,
  which 6.28 added alongside the old paths. The `gpu` namespace loses the stylized and wet-road neon names with
  `fresnel-engine/webgpu`. Nothing else changed: same classes, same behaviour.
- **Upgrading:** `docs/MIGRATION_7_0.md`. The codemod (`scripts/codemod-7.0/`, now shipped in the package) rewrites
  named imports and `export … from` re-exports and warns on what it can't rewrite (namespace imports, `gpu.*`, dynamic
  imports):

  ```bash
  node node_modules/fresnel-engine/scripts/codemod-7.0/cli.mjs --write src
  ```
- `wrapVehicleAngle` and `VehicleControls` stay in `fresnel-engine`: they are core (`core/math2d`), now re-exported
  from there instead of through the vehicle module.
- In this repository, examples and tests import the kits (`../src/kits/<kit>/index`): 122 imports in 113 files,
  rewritten by the codemod. `tests/kitSubpaths.test.ts` fails if a kit name comes back into a core entry point;
  `tests/codemod70.test.ts` checks the codemod's map against `src/` and that every moved name is exported by its kit.
- Smoke test: the feature catalog no longer clicks into a card (it opened the explosions page under SwiftShader, which
  failed with "Instance dropped in popErrorScope" on both backends; already failing on 6.28.0).
- Docs: `docs/README.md` indexes `docs/`; the guide, architecture notes, WebGPU module map and README describe the seven
  entry points; `docs/archive/curbside/STATUS.md` is brought up to date. The npm package leaves out the evidence folders under `docs/`
  (`docs/.npmignore`): 135.7 MB → 3.3 MB.

## 6.28.0

### 7.0 split, Step 5: genre-kit barrels & subpath exports (`fresnel-engine/<kit>`)
- Added five additive genre-kit entrypoints: `fresnel-engine/urban`, `fresnel-engine/vehicles`, `fresnel-engine/characters`, `fresnel-engine/combat`, and `fresnel-engine/stylized` (`src/kits/<kit>/index.ts`), wired into `vite.lib.config.ts`, `package.json` `exports`, `tsconfig.examples.json` `paths`, `vite.config.ts`, and `vitest.config.ts`.
- All existing root `fresnel-engine` re-exports remain intact and backwards-compatible during `6.x` (they will be dropped in `7.0.0`, Step 6). Added `tests/kitSubpaths.test.ts` and classified the new kit barrels in `tests/dependencyRules.test.ts`.

### Demo panels no longer scroll sideways on phones
- Cloud Lab's options panel, Render Lab's panel and the feature pages' control panel scroll vertically only
  (`overflow-x: hidden`, `touch-action: pan-y`, `overscroll-behavior: contain`) and fit narrow screens: Cloud Lab's panel is
  `min(326px, 100vw − 20px)` wide and its rows shrink (`minmax(0, 1fr)`, wrapping hints and bench text) instead of
  pushing labels off its left edge on an iPhone.

## 6.27.0

### 7.0 split, Step 4 complete: remaining Render Lab exhibits moved out of the engine (9 / 9)
- **Breaking:** `buildComputeGpu`/`plazaChartSpheres` (`compute/computeGpu.ts`) and `buildBatchH` (`compute/perfLab.ts`) are no longer exported from `fresnel-engine/webgpu` (or `gpu.*`). All 9 Render Lab exhibit files now live in `examples/render-lab/exhibits/`; copy them into your project if you used them.
- Still exported: `SoftwareVrsNode` and `buildBatchHDebugNode` (`post/vrs`) remain exported directly from `fresnel-engine/webgpu`. `tests/dependencyRules.test.ts` now has 0 `GAME_SPECIFIC` files in `src/` and blocks all 9 moved files from returning.

## 6.26.1

### Feature pages: loading screens, and no blank page on iPhone
- Every feature page shows a loading screen from the first paint instead of a black screen: the page's title, its start-up steps (starting the renderer, downloading textures and models with MB counts, building the scene, compiling shaders with an "n of m" count, drawing the first frames), a progress bar, and a fade once the first frames are on screen. If a page cannot start (no WebGPU or WebGL 2, an exception) the screen stays and shows the error. The overlay is plain HTML and CSS in each page (`features/loader.css`), driven by the engine's `LoadProgress` (`features/loading.ts`).
- Six pages that drive the renderer directly (colour grade, foliage, night streets, terrain, water, weather) sized their canvas once at load and listened only to window resizes, so on iPhone Safari they could stay blank until the first tap resized the page. They now use the engine's `bindViewportResize`, like the `GamePipeline` pages: the canvas is sized by CSS and follows window, `visualViewport` and orientation changes.

## 6.26.0

### Fixes: terrain patch borders, virtual shadow maps after a camera move
- **Terrain:** dark lines traced every quadtree patch border. `buildTileGeometry` computed vertex normals after adding the skirts, which bent the edge normals that the vertex stage still reads (shadow normal bias). Tile normals are now all up (`terrainLod.ts`); the Terrain feature page drops its workaround.
- **Virtual shadow maps:** cached pages were read with a depth origin that had moved on since they were baked, showing large wrong dark blocks after the camera moved. The light-space depth origin now snaps (30 m) and is part of each tier's page key, and a tier's matrix only changes when its pages are re-baked (`virtualShadowMaps.ts`). The Shadows page drops `invalidateAll()` on camera jumps and gains a camera drift. The per-frame bake cap is documented as it is: 4 pages (one tier).

### Fixes: GI bounce colour, lightning under volumetric clouds
- **GI:** the bounce was tinted by each surface's lit colour, so sky-lit shade got a bluish lift and colour bleeding was weak. With GI on, the normals pre-pass now writes an RGBA8 `albedo` attachment (`SurfaceAlbedoNode` in `gi.ts`) and the composite multiplies the bounce by it. New `gi.uniforms.uStrength` (live), and the probes relight quickly when the sun or sky colours change, not only when the sun moves.
- **Lightning:** under a volumetric cloud deck the bolt vanished, because the cloud composite dimmed it by the whole ray's transmittance. The part of the bolt below the cloud base is now drawn in a front layer the composite adds after the clouds (one extra draw while a bolt is lit). Also fixes a faint streak drawn straight down from every branch tip.

### Fixes: SSR reflectivity on shared shaders, volumetric light with a still camera
- **SSR:** the pre-pass baked each material's `userData.reflectivity` and roughness into its shader, but three keys a program by node properties only, so plain materials with the same settings shared one program and got the first one's values (a reflective floor could read reflectivity 0). Constant reflectivity (a number or `float(…)`) and the roughness now reach the pre-pass as per-object uniforms (one program, no rebuild to change them); a reflectivity node graph is still compiled in and is now part of the material's program key. `userData.reflectivity` and `userData.ssrRoughness` are documented in `docs/GUIDE.md`, which also no longer says `setSsr` has no strength (it fades through `uSsrStrength`).
- **Volumetric light:** `VolShadow` remembered the view of the prewarm's record frames, which draw nothing, so with a still camera and sun its sun depth map was never drawn: uniform haze, no shafts. Prewarm frames now leave the map to be drawn again on the first live frame (`VolShadow.invalidate()`).
- Feature page **Reflections, god rays & lens** drops its workarounds for both (the extra `metalnessNode` and the one-frame sun nudge).

## 6.25.0

### Sky irradiance probes: the clouds now shape the ambient light (RDR2, SIGGRAPH 2019)
- `CloudSystem` keeps a camera-following 32×32 grid of sky irradiance probes, 256 m apart (8.2 km across). About 10 times a
  second each probe casts 16 cosine-weighted rays up through the clouds (8 steps through the low deck, 3 through the
  mid deck, no detail erosion), lit with the main march's sun optical depth, and averages what it sees: cloud
  in-scattering plus the sky behind × the clouds' transmittance. The rays turn by an irrational angle each update and a
  quarter of the history is replaced (reprojected when the grid recentres), so each probe sees ~60 directions a second.
- `clouds.skyAmbientAt(p)` (TSL) is the sky light at `p` relative to the probe under the camera, clamped 0.3–2.2 and
  faded to 1 at the map edge. The engine's ambient light is already the sky seen from the camera, so this is what
  varies it across the ground. `clouds.sunVisibilityAt(p)` is the cloud shadow lookup `addShadowsTo` always used, now callable.
- `addShadowsTo` / `GameSky.clouds.injectCloudShadows` also put the probe factor on the material's `ao` slot (indirect
  light only), so every ground that takes cloud shadows takes the local sky light too. The froxel fog's ambient term
  uses it per froxel.
- `CloudQuality.skyProbes` (default on; off in `CLOUD_QUALITY_CLASSIC`); `skyProbeTexture`, `skyProbeTarget` and
  `skyProbeBuilds` for diagnostics. Cost on a Quadro P1000 at 1280×720: ~0.2 ms a frame (Cloud Lab, High).
- The reflection dome (water mirror and IBL captures) now marches the clouds over the capturing camera instead of over
  the world origin, so the IBL sees the sky the probes call the camera's.

### Far fog: the froxels' medium continues past 180 m (RDR2's second tier)
- New `FarFogNode` (`src/webgpu/sky/farFog.ts`), setting `farFog` (on wherever `froxelFog` is: Medium, High, Ultra and
  Render Lab). Until now nothing fogged the scene past the froxel volume's 180 m whenever the froxels were on: the
  height fog only runs without them. The far fog ray-marches the same medium (`fogGlobalDensity`, shared with the
  froxels so the two tiers meet without a seam) from the froxels' far edge to the surface at half resolution: 16
  geometrically spaced steps, each segment's optical depth integrated exactly for the exponential height profile and
  its in-scattering energy-conserving. Lighting is the froxels': sun × phase (`fogPhase`, shared) × cloud and terrain
  shadow visibility, plus the ambient fog colour × the sky probes' local sky light, so cloud shadows lie across distant
  haze. A depth-aware 4-tap upsample keeps silhouettes clean. Sky pixels are left to the sky, as before. Pixels count as
  sky from depth `CLOUD_SKY_DEPTH` (1 − 1e-5), not the chain's 0.9995, which is only ~2000 × the near plane.
- The global medium (`fogGlobalDensity`, shared) gains a haze layer: ~2.5e-5 m⁻¹ at sea level, e-folding every 1.2 km,
  ×3 in rain (the ground mist alone e-folds every 18 m above y = −1, so it never reached a hill or a valley above
  sea level). It adds < 0.5 % opacity inside the froxels' 180 m, so near fog is unchanged; over kilometres it is the
  aerial haze that fades far ridges.
- The froxels' global medium now follows `PostFrame.fogMul` (GameSky's dusk, night and weather fog) as the height fog
  always did, through the new `FroxelUniforms.uFogMul`. Near fog in GameSky scenes is denser at dusk and in rain than in
  6.24.
- Cost on a Quadro P1000 at 1280×720: ~0.65 ms a frame (Cloud Lab, High). On a clear afternoon the change is a soft
  extra fade on the far ridges; it grows with rain, dusk and `fogMul`.
- Cloud Lab: a "Sky light & far fog" section (sky probes, froxel fog, far fog), the far fog's GPU time and the probe
  updates in the stats, `?probes=0` / `?farfog=0`. Its Haze slider now reaches the froxel and far fog (×2 at its 0.5
  default; the analytic height fog keeps its ×0.08).
- `docs/SKY_CLOUDS_TODO.md`: S4 and S8 done.

### Feature catalog: five more pages
- **Sky, day & night**, **Grass, trees & wind**, **Terrain**, **Shadows & bounced light** and **Reflections, god rays & lens** (`examples/features/`), plus a Nature filter. Each has live controls, an About tab with costs taken from the code and docs, and a smoke-test entry.
- The catalog page scrolls again on phones and desktop (`<html>` stayed locked by the lab pages' `overflow: hidden`).

### 7.0 split, Step 4: Render Lab exhibits moved out of the engine
- **Breaking:** `buildPavilionInterior`/`PAVILION`, `buildBatchG` and the rest of `advancedMaterials`, `buildCarShowcase`, `buildCharacterSystem`/`plazaObstacles`, `buildClothSystem`, Render Lab's `BenchmarkRunner`/`BENCH_SCENARIOS`, and `buildBoat` are no longer exported from `fresnel-engine/webgpu` (or `gpu.*`). They now live in `examples/render-lab/exhibits/`; copy them into your project if you used them.
- Still exported: `BENCH_TARGETS`, `formatBenchReport`, `loadBaseline`/`saveBaseline`/`clearBaseline` (`tools/benchTypes`), `metamaterialPaintColor`, `retroreflectEmissive` (`materials/opticalEffects`) and `WakeField` (`water/water`). The car showcase now uses the engine's copy of the paint and retroreflector nodes instead of its own duplicate.
- `compute/perfLab.ts` and `compute/computeGpu.ts` stay in `src/` for now; with Steps 1–2 done nothing in the engine imports them, so they can follow.

### Docs: sky, clouds and fog todo
- New `docs/SKY_CLOUDS_TODO.md`: 15 open items from comparing the cloud, atmosphere and fog code with Hillaire's Frostbite 2016 course notes and Bauer's RDR2 SIGGRAPH 2019 talk (cloud-aware sky irradiance probes, far fog tier, clouds affecting aerial perspective, energy-conserving octave fix, and more), with what is already done and a suggested order.

### 7.0 Split Steps 1–2 complete (zero `core` layer violations)
- Decoupled `DecalSystem` (`src/vfx/decals.ts`) from `world/worldLight.ts` via an optional `options.nightUniform` parameter (defaulting to `uniform(0)`; Curbside passes `worldLight.night`).
- Extracted `SoftwareVrsNode` and `buildBatchHDebugNode` from `src/webgpu/compute/perfLab.ts` into core `src/webgpu/post/vrs.ts` (re-exported from `perfLab.ts` for compatibility) and replaced `BatchHSystem`/`ComputeGpuSystem` imports in `src/webgpu/post/post.ts` with minimal structural interfaces (`VrsPostInputs`, `PathTracePostInputs`).
- Updated `src/input/pedalZones.ts` to import `len2` from `src/core/math2d.ts` and kept all of `src/input/` in `core`.
- Emptied `KNOWN_CORE_VIOLATIONS` in `tests/dependencyRules.test.ts` (7 → 0); Steps 1–3 of `docs/SPLIT_7_0.md` are now complete with zero core violations and zero import cycles.

## 6.24.0

### Feature catalog: one page per feature, with a live demo and controls
- New `examples/features/`: a catalog page (filter by area, search) and six feature pages, each in a shared lab shell
  (`shell.ts`): a live demo, a Controls tab built from a small schema (sliders, toggles, selects, buttons with hotkeys), and an
  About tab with what the feature does, its measured cost, a code sample and links. Every control's value is saved in the URL.
  Pages: clustered local lighting, explosions / fire / smoke, colour grade and neon (split-screen against stock AgX),
  weather and wet streets, water that reacts (`WaterDisturbers` on `CrestOcean`, with the per-tier body cap), night streets.
- The hub has a "Features" card, and Cloud Lab, Render Lab and the Starter are tagged as deep-dive labs, also listed on the catalog.
- The old showcase URLs (`vfx-showcase`, `phase6-showcase`, `phase6-more`, `look-grade`, `clustered-lighting`) redirect to
  the new pages with their query string. `phase6-more` redirects to the catalog: its lamp streaks and steam vents are on
  Night streets and its water is on Water that reacts. `vfx-sfxlab` is unchanged and linked from Explosions.
- The smoke test covers every feature page and the catalog on both backends.

### Clustered Forward Local Lighting
- Added `src/webgpu/lighting/clusteredLights.ts` (`ClusteredLightManager`, `addClusteredLighting`, `removeClusteredLighting`, `CLUSTERED_TIER_BUDGETS`, `computeSpotBoundingSphere`, `computeClusterZSlice`, `projectViewSphereToUV`) exported from `fresnel-engine/webgpu` and `fresnel-engine`:
  - 3D frustum-clustered point and spot lights (`16×9×16` logarithmic depth slices by default) streamed through 2 fixed-size `DataTexture`s (`lightDataTex` RGBA32F + `clusterGridTex` RGBA8, 2 samplers total).
  - Zero mid-game shader compiles when lights spawn, move, change colour, or when quality tiers change (`phone`: 32 lights / 4 per cluster … `ultra`: 254 lights / 16 per cluster).
  - Analytic PBR diffuse + GGX specular evaluation (plus optional `diffuseOnly` mode and lights-per-cluster heatmap debug overlay) compiling to both WebGPU (WGSL) and WebGL 2 (GLSL).
- Added interactive showcase page `examples/clustered-lighting/` (registered in `vite.config.ts` and `scripts/smoke.mjs`) and unit + dual-backend shader compilation tests in `tests/clusteredLights.test.ts`.

## 6.23.2

### Curbside: map switches about 2–3× faster
Measured headless (SwiftShader, phone tier, `scripts/crossing-probe.mjs`; a real GPU is much faster, the split is what
carries over): a switch to the City 55 → 22 s, back to Low Key 46 → 15 s; Low Key's first boot 48 → 27 s.
- **Shader code that comes out the same** (`src/webgpu/core/stableShaders.ts`, installed by `GamePipeline.create`;
  `?stableShaders=0` to compare). three r186 wrote the same material as different WGSL from build to build, so a
  switch took up only ~30–46 of ~250 kept pipelines, even back to the same map. Buffers are now named within the
  shader (not by a page-wide node id), each shared uniform group's members sorted by name (its layout follows), and
  instance matrices read from a storage buffer (no instance count in the code). A first boot compiles fewer too
  (Low Key 262 → 115 pipelines): instanced meshes that differed only in count share one. The browser's own shader
  cache across visits (and 6.22.0's determinism audit) gains the same way.
- **Sky textures baked once a page** (`src/webgpu/core/bakeOnce.ts`): the moon map (~3 s on a slow CPU, not the
  ~20 ms its comment claimed) and the clouds' noise volumes; each world gets its own texture on the same pixels.
  "World: sky" on a switch 4.2 s → 0.16 s.
- **Versioned downloads kept by the page** (`examples/curbside-city/pageAssets.ts`): the GLBs and map JSON (`?v=`)
  without a revalidation per file; each map gets its own copy of the bytes.
- **Fixed:** every map switch left a KTX2 transcoder worker pool behind; the map's loader is now disposed with it.
- **Boot timings:** every boot logs its steps (console table, `window.curbsideBootTimings`), a switch its teardown
  and how many pipelines it took up from the last map; `window.curbsidePage.switchMap(map)` for probes;
  `node scripts/crossing-probe.mjs [--route=lowkey,city,lowkey] [--dump=DIR] [--resources]`.

## 6.23.1

### Reflections of the real sky on WebGL 2
- `GameSky`'s `envSource: 'atmosphere'` bake drew the live sky and cloud domes (4.5 / 4.2 km radius) into PMREM's cube
  capture, and on WebGL 2 they fell outside its depth range: the IBL held only the ground (peak 0.012, now ~10), so the
  sea and every glossy surface reflected a near-black sky. The bake's copies are scaled down (both shade by direction
  only). WebGPU was unaffected; only Cloud Lab uses the atmosphere bake.

### God rays
- 4-tap smoothing where the half-resolution rays are read: the march's per-pixel jitter showed as grain wherever the
  rays crossed a dark surface.

### Cloud Lab
- The sea reflects the sunset (see above) and is a little rougher: as a mirror, the reflected clouds were blocks of
  the IBL's cube texels at grazing angles.
- Stronger, darker-clouded shafts in *Lake, rays over the mountain* and *Golden overcast, shafts of light*.
- *Smoky sun through thin cloud*: the sun stands higher (14°) in a broken deck, so its disc shows through the gaps
  (at 8° the line of sight crosses kilometres of deck and no gap stays open); photo scenes may pick their grade.

## 6.23.0

### God rays through the clouds
- The god-ray pass took only the scene's depth as the sun's occluder, so volumetric clouds never cast shafts and a
  solid overcast still glowed round the sun. It now also reads the clouds' transmittance
  (`VolumetricCloudsNode.sampleOutput()`, which follows the history target as it swaps), so shafts break through gaps.
- `GamePipeline.godRaysStrength` (× the engine's) and `godRaysSpread` (the source's falloff round the sun, default 28;
  lower lets gaps further out shine): uniforms, no rebuild.

### Cloud Lab
- Seven new photo matches: purple undersides at dusk, a clear sunset over the open sea, popcorn clouds as the sun goes
  down, a lake with rays over the mountain, rays through dark clouds over the sea, golden overcast with shafts of
  light, a smoky sun through thin cloud. Photo scenes gain `land` (off: open sea to the horizon), `rays` and `spread`.
- A **Land** toggle hides the terrain: the valley's ridges stand ≥ 3.7° above every sea horizon.
- No sun glint on the sea from a sun behind the ridges (the shadow map reaches only a few km): the sun light fades by a
  CPU ray along the terrain toward the sun.
- Observe mode never puts the camera inside a mountain: each scene starts back over the valley, and no spot (Ground,
  Below deck, Inside, Above) goes lower than the ground + 30 m.
- Cumulonimbus is denser: density 1.6 → 2.4, less edge erosion, coverage 0.34 → 0.4.

### Curbside
- The Low Key shark bit the player on dry land after a respawn: it measured "offshore" from the map's origin and
  never checked for water, and the hospital is far enough from (0, 0). As in the original, only a swimmer draws it,
  by distance from the coast.

## 6.22.0

### Performance: Shader-compile stalls & persistent warmup cache (backlog item 4)
- New core module `src/webgpu/core/shaderCache.ts` (exported from `src/webgpu/index.ts` and `src/index.ts`):
  - `ShaderWarmupCache`: persists a per-`(version, backend, tier)` warmup manifest in `localStorage` (`StorageLike`), tracks per-material JS `NodeBuilder.build()` timings (`slowest()`, `stallsOver(250)`), and hashes generated vertex+fragment WGSL/GLSL (`hashShaderSource()`, dual-32-bit FNV-1a) to audit cross-visit shader determinism (`auditDeterminism()`).
  - `attachShaderBuildMonitor()`: hooks three r186's `renderer._nodes.getForRender` automatically during `GamePipeline` construction, commits the manifest at the end of `GamePipeline.prewarm()`, and detaches cleanly in `dispose()`.
- Measured on Quadro P1000 (WebGPU, Curbside High, persistent Chromium profile across cold vs repeat visit):
  - **0 single-material stalls > 250 ms** (`curbside-paving-walks` 176.5–182.8 ms, `curbside-island-ground` 120.0–125.1 ms, `RTT` 116.4–204.4 ms).
  - **121 / 121 materials (100% hitRate, 0 mismatches)** produce byte-identical WGSL across visits, confirming Dawn's native persistent disk pipeline cache hits cleanly.
  - Cold vs warm prewarm: `21,978 → 21,490 ms` (`−488 ms` / `−2.2%`); WebGPU omits binary pipeline-cache export to JS, and the remaining startup cost is three r186's JS `WGSLNodeBuilder` AST traversal (already time-sliced behind the loading screen).
- New unit tests: `tests/shaderCache.test.ts` (4 tests).

### Performance: Cheaper shading for distant pixels (backlog item 8)
- New core module `src/webgpu/core/distantShading.ts` (exported from `src/webgpu/index.ts` and `src/index.ts`):
  - `createDistantMaterial()` — strips PBR normal/roughness/metalness/bump/AO maps, clearcoat, sheen, and IBL fetches into a lightweight `MeshLambertNodeMaterial` (or matte `MeshStandardNodeMaterial`) preserving base colour, albedo map, vertex colours, emissive, and `alphaTest`.
  - `distantShadingUniforms.uDistantShadingBias` + `distantDetailFactor()` / `evalDistantDetailFactor()` — shared TSL distance-detail fade automatically tightened by `GpuBudgetGovernor` under GPU pressure with zero compiles.
  - `VariableRateShadingNode` + `classifyVrsRateCpu()` — generalised Drobot Weber-Fechner + depth-edge Software VRS extracted from Render Lab's `BatchHSystem` into a reusable core node with distance-aware rate coarsening (`uDistantShadingBias`).
- Extended `AutoLodLevelSpec` (`meshLod.ts`) and `InstanceCuller` (`instanceCuller.ts`) with `distantMaterial: true`, automatically creating and disposing Lambert distant material twins for far LODs (wired on High/Ultra far vehicle proxies in `examples/curbside-city/game.ts`, prewarmed at startup with 0 mid-game compiles).
- Wired `distantShadingUniforms.uDistantShadingBias` updates into `GamePipeline.render()`.
- New unit tests: `tests/distantShading.test.ts` (4 tests).

### Performance: GPU budget governor (backlog item 6)
- New core module `src/core/gpuGovernor.ts` (`GpuBudgetGovernor`, exported from `src/index.ts`):
  - Holds a target frame budget (`targetMs`) using real GPU timestamp queries (`GpuTimer.total`) when supported, with automatic fallback to wall-clock `frameMs`.
  - 6-level monotonic, zero-compile escalation ladder scaling drawing-buffer resolution (`renderScale`), SSR strength (`ssrScale`), motion-blur strength (`motionBlurScale`), bloom (`bloomScale`), screen-size LOD bias (`lodBias`), and distant-shading bias (`distantShadingBias`) with hysteresis, cooldown, and >250 ms hitch rejection.
- Wired `pipeline.governor` and `pipeline.gpuTimer` into `GamePipeline` (`src/webgpu/game/gamePipeline.ts`, opt-in via `opts.governor` or `?governor=1&budgetMs=...`) and `lodBias` into `InstanceCuller` (`src/webgpu/core/instanceCuller.ts`).
- Measured (Quadro P1000, WebGPU, Curbside High chase, `targetMs=5.5`): escalated cleanly to L3 (`renderScale` 0.80, `ssrScale` 0, `motionBlurScale` 0, `lodBias` 1.40), cutting GPU frame time **13.40 → 8.67 ms (−35.3%)** and triangles **545.8k → 531.7k** with **0 pipeline compiles** and **0 post-chain rebuilds**.
- New unit tests: `tests/gpuGovernor.test.ts` (4 tests).

### Performance: LOD beyond trees (backlog item 5)
- New core module `src/webgpu/core/meshLod.ts` (exported from `src/webgpu/index.ts` and `src/index.ts`):
  - `simplifyGeometry()` — fast deterministic vertex-clustering simplifier preserving normals, UVs, and vertex colours so simplified LODs share the source material with zero extra shader compiles.
  - `buildBoxProxyGeometry()` — 12-triangle oriented bounding-box proxy with averaged vertex colour for far silhouettes.
  - `cameraFocalY()`, `projectedScreenDiameter()`, `selectLodIndex()` — projected screen-size pixel-diameter LOD selection with hysteresis to prevent boundary popping.
  - `bakeBlockImpostor()`, `BlockImpostorBatch`, `encodeAzimuthCell()`, `blockImpostorUv()` — cardinal horizontal impostor atlas baker and instanced billboard renderer for distant city blocks / architectural clusters.
- Extended `InstanceCuller` (`src/webgpu/core/instanceCuller.ts`) with optional per-batch `lod?: InstanceLodConfig` (explicit or auto-generated LOD twins, sub-pixel `cullPx`, `lodEnabled` A/B toggle, `lodSwapped` and `lodTrianglesSaved` stats, full prewarm support).
- Wired screen-size LOD in Curbside (`examples/curbside-city/game.ts`, `?nolod` to disable) for GLB traffic/civic vehicles and heavy props:
  - Quadro P1000 (WebGPU, 1280×720): High chase **590.6k → 550.2k tris (−40.4k / −6.8%)** with 213.8 instances swapped at 0.00 ms extra culler CPU (`0.38 ms`); High 1P **583.2k → 549.1k tris (−34.1k / −5.9%)**; Phone chase **146.9k → 142.1k tris** at **84.5 draws** (well within 165 draws / 310k tris budget).
- New unit tests: `tests/meshLod.test.ts` (5 tests).

## 6.21.0

### Post chain: fewer full-screen passes and no needless clears (High 9.83 → 8.22 ms GPU on a P1000)
OPTIMIZATION_BACKLOG item 0, the rest of High's post chain (Medium and Phone gain too).
- **SMAA's blend runs in the output pass.** Its third stage (neighbourhood blending) drew a full-screen pass of its
  own, which the output pass then copied to the canvas. `InlineSmaaNode` (`src/webgpu/post/smaaInline.ts`) draws the
  edges and weights as three's `SMAANode` does and returns the blend (the same shader) as its value, evaluated where it
  is sampled. Only where nothing after SMAA reads it at an offset (no lens pass, no FSR); otherwise three's node.
- **8-bit anti-aliasing buffers.** SMAA's and FXAA's input is display-referred (tone-mapped, encoded, graded), so it
  is stored in 8 bits a channel, as the canvas is; SMAA's edges and weights too, as the reference implementation
  stores them (three uses half floats). SMAA on High: 1.88 → 1.11 ms with the blend change.
- **Bloom reads the late layer's composite in place.** Bloom copied its input (the late layer over its scene-colour
  copy) to a full-resolution texture first: 0.42 ms. Both parts are textures, so the first level down and the final
  composite now read them where they need them (`EnergyBloomNode`'s new `sampleSource`), and the layer's texture only
  while it drew this frame (a uniform's branch). Kept where local tone mapping wants the copy as its blur base.
- **No clears before full-screen passes on immediate-mode GPUs.** three's texture-copy pass clears its target before
  its quad overwrites every pixel: ~0.14 ms of a 1280×720 half-float target on a P1000, and nearly all of motion blur's
  idle 1×1 pass (0.152 → 0.013 ms). The chain's copies, bloom's levels down and SMAA's weights now draw without
  clearing on NVIDIA, AMD and Intel (`immediateModeGpu`, by the WebGPU adapter's vendor). Tile-based GPUs (Apple,
  Arm, Qualcomm, Imagination), where a clear is free and loading the old contents is not, keep clearing, as does
  WebGL 2 (no adapter to ask). SMAA's edges pass always clears: it discards edgeless pixels.
- **Measured on a Quadro P1000** (`scripts/post-pass-probe.mjs`, Curbside, 1280×720, 150 frames, old and new builds
  in turn), GPU time a frame, standing / in the chase view:
  - High: 9.83 → 8.22 ms (−16%) / 11.62 → 9.99 ms (−14%);
  - Medium: 5.17 → 4.30 ms (−17%) / 6.14 → 5.35 ms (−13%);
  - Phone: 2.90 → 2.77 ms (−4%) / 3.55 → 3.39 ms (−4%).
- **Images match** (new `scripts/post-shot-compare.mjs`: frozen frames from two builds, pixels over 48/255 and the
  mean difference): High idle 0.002% / 0.29, night overhead 0.001% / 0.81; Medium 0.001% / 0.22 and 0% / 0.10;
  Phone idle 0.036% / 0.84; WebGL 2 High idle 0.003% / 0.19. The rest is the world, which differs between runs
  (traffic, pedestrians, rain): the difference images show cars, people and drops, not the chain. A car blast (the
  late layer: fire, smoke) looks the same.
- **Profiling fixes.** `?gputime` had stopped working in 6.18.0 (the host made the renderer without Curbside's
  options, so `trackTimestamp` was off and every probe read 0 ms); `main.ts` passes them on again.
  `scripts/post-pass-probe.mjs` kept one timestamp per render context, but a pass's nested quad renders (bloom's 12
  levels, SMAA's stages) share one: most of their time went uncounted, so earlier per-pass and total figures (6.17.2,
  6.17.3, the backlog) were low: High idle was 9.8 ms, not 8.4. It now counts every render call, names the targets a
  pass draws into (the chain's copies are named: `motion blur: source`, `SMAA: source`, `bloom: level 0` …), and
  `--split` gives each render call its own row.
- New tests: `tests/postPasses6210.test.ts` (the inline SMAA draws edges and weights only, in 8 bits, and clears the
  edges always; bloom without its copy; the clears skipped; which GPUs count as immediate-mode).

## 6.20.0

### Cloud Lab: observe mode
- 🎬 **Observe** (top bar, or `?observe=1`, `&secs=` per scene, `&seed=`): a showcase that cycles in random order
  through every cloud genus (from the ground, below or above the deck, or flying through), the seven photo matches
  and the special skies: a thunderstorm with lightning, a rainbow after a shower, snowfall, a Perseid night, comet
  Hale–Bopp, a sky of contrails, total solar and lunar eclipses and a sunset time-lapse. Each has a caption, a fade
  between them and a slowly moving camera; the panel hides while it runs. ⏭ / N / → next, Esc or ■ Stop to end;
  `?scene=Thunderstorm` opens one.
- A Weather section: snow, auto lightning, ⚡ Strike, ⛈ Thunderstorm, 🔊 Sound. Rain and snow now fall round the
  camera (`WeatherSystem`) below the cloud base.

### Lightning you can see
- `LightningSystem` (`src/webgpu/sky/lightning.ts`): cloud-to-ground strikes, a jagged channel (midpoint
  displacement) with branches, a stepped leader creeping down, the return stroke and 1–4 restrikes down the main
  channel (the flicker). Drawn on the sky dome like the other sky objects (terrain occludes it, any far plane).
- `GameSky.lightning`: strikes on their own when it storms (heavy rain under towers or near-overcast), lighting the
  clouds from the bolt, the sky and the scene (`lightningFlash`); `strike()` for scripted ones; `onStrike` for
  thunder. Options `lightning: { rate, groundAt, seed }`.
- The clouds' in-cloud flashes (C7) stay: most lightning never leaves the cloud.

### Weather sound and snow
- `WeatherSound` (`src/audio/weatherSound.ts`): rain (a hiss and, in a downpour, a low roar), gusting wind, and
  `thunder(distance)` arriving distance ÷ 343 m/s later, a crack and a thump when near, a long rolling rumble when
  far. Synthesized, self-cleaning, four rolls at most.
- `GameSky.snow` (0..1, option `snow`): snow in the air (whiter, hazier light); it was fixed at 0.
- New tests: `tests/weather619.test.ts`.

## 6.19.0

### Night sky: planets, comets, meteor showers, solar and lunar eclipses
- **Planets** (`world/solarSystem.ts`): Mercury to Uranus from JPL's Keplerian elements (Standish), magnitudes from
  Meeus ch. 41 (Saturn's rings included), drawn through the stars' shader so they appear by the same sky-brightness
  test; they barely twinkle. Checked against the 2020 great conjunction (0.1°), Venus's greatest elongation and
  Mars's opposition magnitude.
- **Comets**: conic orbits (ellipse, parabola, hyperbola), `H + 5 log Δ + 2.5 n log r` magnitudes, a straight blue
  ion tail and a curved dust tail away from the sun. Built in: Halley (1986 and 2061), Hale–Bopp, NEOWISE and
  Tsuchinshan–ATLAS, each near its own apparition; add any `CometElements`.
- **Meteors** (`world/meteors.ts`): the ten major annual showers by solar longitude (IMO values) and sporadics
  toward the apex, at observed rates (radiant altitude, limiting magnitude from light pollution and moonlight),
  magnitudes from each shower's population index, paths away from the radiant. Drawn as GPU streaks with a head,
  a trail and, for fast fireballs, a lingering train. `meteorRate` multiplies the real rates; `spawnMeteor()`.
- **Eclipses** (`world/eclipses.ts`): topocentric solar and geocentric lunar geometry, `findNextEclipse()` (checked
  against 2023–2027 eclipses: times within minutes, umbral magnitudes within 0.01). In the sky: the moon covers a
  crisp limb-darkened sun at the sun's drawn scale, the sky and the light dim, totality brings the corona,
  prominences, the 360° sunset, stars and lamps (`night` rises); the moon goes coppery in the umbra with a
  turquoise edge. `eclipseOverride` plays one at any time.
- `astronomy.ts`: ΔT (sun and moon on Terrestrial Time), nutation on the moon, the true moon kept apart from a
  pinned phase (a pinned phase never eclipses).

### Contrails
- Aircraft at 9–12 km lay trails that form behind the engines, spread (~√age), drift with the cloud wind and fade
  by `humidity` (seconds in dry air, half an hour and a kilometre wide when supersaturated). Forward-scattering ice
  shading (they blaze near the sun, turn pink at sunset), haze with distance, Earth curvature, engine lines when
  young, ragged when old; a glint by day, strobes by night. `GameSky.contrails` (`traffic`, `humidity`,
  `addAircraft`). Trail bodies are aged on the GPU: 0.15 ms of CPU a frame for a full sky.

### Clouds: no more repeating cells under a deck
- The shape volume tiles every `scale` metres and a deck seen from below spans tens of tiles: the same cells marched
  across the sky (Cloud Lab's "Desert, streaks of fire"). Its lookup is warped by a rotated, incommensurate read of
  the weather map (one 2D fetch where there is cloud).

### Audio fixes (from a review of the sound stack, `docs/archive/engine/AUDIO_REVIEW.md`)
- `AudioBus` and `MusicDirector` suspend their context while the tab is hidden (`suspendWhenHidden`).
- `AudioBus.dispose()` no longer leaves the bus "on" (sound needed two clicks to come back); new `setVolume()`,
  which Curbside's SFX slider now drives (it only reached the radio).
- `CarEngineAudio`: disposed voices stop their looping sources; the tyre voice follows a new context.
- `ProceduralMusicEngine.setVolume` holds the value in flight instead of dropping to the fade-in's start.

### Cloud Lab
- Controls for planets, meteors (shower dates, meteor and fireball buttons), comets, contrails (traffic, humidity,
  fly-over, age), eclipses (jump to the next solar / lunar eclipse here, play a total one).
- New tests: `tests/skyObjects619.test.ts`, `tests/audioLifecycle619.test.ts`.

## 6.18.1

### Landing page: "What's new", from the changelog
- The demo hub (`examples/index.html`) ends with every release, newest first, read from `CHANGELOG.md` at build time
  (`examples/hub/changelog.ts`, Vite's `?raw`), so it is never out of date. The newest release is open; the next
  four are collapsed to their headlines; "Show all" brings the rest. A release's notes are rendered from the
  changelog's markdown (headings, nested bullets, `code`, **bold**, everything escaped) when it is first opened.
- The changelog is its own chunk, loaded after the cards have painted.
- New tests: `tests/hubChangelog.test.ts` (every release of the real changelog parses and renders; the newest is the
  package's version).

## 6.18.0

### Curbside: crossing to another map no longer reloads the page (or lands on the title screen)
- Going over a bridge (or the pass road), or switching map from the menu or the title, used to reload the page into
  the other map: a new GPU device, every shader compiled again behind the loading screen, and then the title screen,
  as if the game had just been opened. Now the next map boots in the same page (`examples/curbside-city/main.ts`):
  the crossing's mist and its LEAVING card stay up over everything while the far map is built and warmed, then lift
  as you drive out of it on the far side, in play (no title). The URL still says the map (`history.replaceState`), so
  a reload or the GPU-loss recovery lands there.
- The game is now one re-runnable session per map (`game.ts`, `bootCurbside`, the old `main.ts`); the page
  (`main.ts`) keeps the renderer and its post chain and takes a session down before booting the next:
  - `PageScope` (`pageScope.ts`) records what a session attaches to the page (event listeners, pending timers,
    audio contexts, console wrappers) and takes it off; its DOM goes and index.html's markup comes back from a
    pristine copy.
  - `GamePipeline.resetWorld(scene, camera)` (engine) forgets the old world's sky, late layer, post effects and
    prewarm objects. `freeWorld(renderer, roots)` (engine) frees it in the renderer: render objects, geometries,
    textures, shadow maps, and the renderer's render contexts and lists.
  - `holdShaderCaches(renderer)` (engine) keeps the compiled pipelines and shader programs through that, so the far
    map's prewarm finds the ones whose code is the same on both maps. Fewer than hoped in three r186 (an instanced
    mesh's matrices are a uniform buffer named after a node id and sized by its count; uniforms are numbered in build
    order): City from Low Key takes up ~25 of ~190 pipelines and ~65 programs; the far map's own still compile.
- Leaks found and fixed on the way (each kept a whole map alive after a switch, ~100 MB each time):
  - three r186's `NodeBuilder` caches shared bind groups per render context in a module-level map it never prunes,
    and the canvas's context lives as long as the renderer: the old map's light uniforms kept its lights and so its
    whole scene. `freeWorld` gives the next map fresh render contexts.
  - `shaderfx`'s debug `registry` was a strong Set of every feature material ever made; now weak.
  - `src/ui/tap.ts` kept its handlers by element in a strong Map (now a WeakMap); its shared window listeners can be
    bound up front with the new `bindTapListeners()` (the page does, so a switch never takes them away).
- three r186's WebGPU backend forgot a destroyed interleaved buffer only under its attribute, so a Sprite drawn after
  its (shared) geometry was disposed bound a destroyed buffer ("used in submit while destroyed", City's fountain
  spray on a second visit). `freeWorld` forgets it under the InterleavedBuffer too.
- `safeInsets()` makes its probe element again if it was taken off the page.

### Night sky: real stars, the Milky Way, and a moon with real phases
- **Astronomy** (`src/world/astronomy.ts`, exported from the root): the sun (Meeus ch. 25) and the moon (ch. 47, the
  larger periodic terms, plus topocentric parallax) for any instant, sidereal time, horizon coordinates, the phase
  angle, lit fraction and synodic phase, and Allen's moon-brightness law. Pure maths, allocation-free.
- **Stars** (`src/webgpu/sky/nightSky.ts`): the Yale Bright Star Catalogue, 9096 stars to V ≈ 8 packed at 6 bytes a
  star into `starCatalog.ts` (`scripts/build-stars.mjs` regenerates it), drawn as pixel-sized Gaussian points in
  their own colours (Planckian locus, desaturated as the dark-adapted eye sees them). The field turns with local
  sidereal time and latitude, so the real constellations rise and set in the right places. A star shows only when it
  beats the sky behind it: its magnitude is compared with a limiting magnitude taken from the sky-view LUT in its
  direction. Stars come out one by one through twilight, the brightest first, later near the bright horizon. A bright
  moon drowns the faint ones. Air-mass extinction dims and reddens them low down, and they twinkle hardest there.
- **Milky Way**, procedural on the true galactic plane: the bulge in Sagittarius, the Cygnus star clouds, the Great
  Rift and other dust lanes, the faint anticentre, and the Magellanic Clouds. It shows only under a dark, moonless sky.
- **Moon**: the old fixed silver disc opposite the sun is gone. The moon is now a sphere lit from the sun at the real
  phase angle, so the bright limb always faces the sun and the terminator tilts as the moon crosses the sky.
  - Lommel–Seeliger reflectance with an opposition surge: a full moon is flat-bright to the limb, and a quarter moon
    gives about 1/11 of a full moon's light.
  - Earthshine on the dark side, strongest at a thin crescent.
  - The near side's maria and the rays of Tycho, Copernicus, Kepler and Aristarchus, baked procedurally at their
    selenographic positions, with lunar north toward the celestial pole.
  - A rough terminator, reddening near the horizon, an aureole, and a moonlit sky.
  - By day, a pale disc on the blue.
- **Light pollution** (`GameSky.lightPollution`, Bortle 1–9, default 3, rural): artificial skyglow brightens the sky,
  brightest toward the horizon, sodium/LED orange that turns whiter in the brightest classes. The same contrast test
  then drowns the faint stars. The zenith limiting magnitude runs from 7.6 (Bortle 1) through 6.6 (3) to 3.6 (9).
  The Milky Way fades out from class 4 and is gone by 6–7. `lightDomeAzimuth` puts a town's light dome on one
  horizon.
- **`GameSky`**:
  - `date` (default 2026-02-27: a waxing gibbous moon up through the afternoon and evening, Orion in the evening sky),
    `latitude` (default 40°N) and `longitude`; `hour` is local mean solar time. The day moves on when `hour` wraps
    past midnight, so a running clock goes through the lunar month.
  - `setDate()`, `dateTime`, `ephemeris`, `moonDir`, `moonIllumination` and `moonPhaseName`.
  - `moonPhase` pins a phase (0 new … 0.5 full).
  - `moonScale` (default 1, the real 0.52°), `starBrightness` and `milkyWay`.
  - `sunPath: 'astronomical'` (opt-in) puts the sun where it really is for the date and latitude: short low winter
    days, long summer ones, the midnight sun. The default `'stylized'` keeps every game's sun path. On it, the moon
    rides the sun's own arc, as many hours behind as its elongation (a crescent sets just after the sun, a full moon
    is high at midnight).
- **Moonlight** ('physical' mode): the night key light now comes from the moon while it is up, with its strength
  following the phase and altitude. `nightLightFloor` (default 0.35) is the fraction of full-moon light kept on a
  moonless night, so a new-moon night is darker but still playable; 0 is fully physical. 'keyframes' lighting
  (Curbside) is unchanged; its sky dome gets the stars and moon.
- `buildAtmosphere` owns the night sky (`atmosphere.nightSky`). Callers that don't pass `nightSky` to `update`
  (Render Lab) get a full moon opposite the sun, as before, plus stars.
- **Cloud Lab**: a Night sky section with date, latitude, sun path, moon phase, moon size, stars, Milky Way, light
  pollution, city-glow direction and the moonless floor. There is a live phase readout and Look at moon / Look up /
  Midnight / Dusk buttons. URL switches: `?date=`, `?lat=`, `?sunpath=astro`, `?moonphase=`, `?moonscale=`,
  `?bortle=`, `?look=moon|az,el`, `?fov=`, `?clear=1`.
- Tests: `tests/astronomy.test.ts` checks Meeus' worked examples 25.a, 47.a and 48.a, the January–February 2024
  full, new and first-quarter moons, Polaris at the observer's latitude, London's midsummer noon sun and the
  equinox sunrise. It also covers the catalogue decode (Sirius first, at its place) and star colours.

### Cloud Lab: clouds painted over the mountains from the beach
- The cloud march, its resolve and the composite counted a pixel as open sky at depth ≥ 0.9995, which with a standard
  depth buffer is only ≈ 2000 × the near plane. Cloud Lab's near plane follows height above the floor (2 m minimum),
  so on the beach scenes (2–3 m above the sea) everything past ~4 km was "sky": the clouds were drawn over the whole
  mountain range, which only appeared once the camera climbed ~25 m. The sky dome writes no depth (sky is the cleared
  1.0), so the clouds now use `CLOUD_SKY_DEPTH = 0.99999` (`clouds.ts`): ≈ 45–60 km for any near plane from 2 to 40 m
  with the 60 km far plane.

### Map edges & night lighting polish (`ext/edge-polish`)
- Ported 1:1 sea swimming, wading, and vehicle sinking with automatic driver bail-out (`examples/curbside-city/waterPhysics.ts`, wired in `main.ts`: `SWIM` / `WADE` speeds, `standHeight` down to `-1.2 m`, `Sinking` with `WATER_DRAG = 2.2`, `BAIL_AFTER = 0.6 s`, `SINK_SECONDS = 5 s`).
- Animated channel buoys to bob and rock on the swell (`buoyBobState` & `updateBuoyInstances` in `examples/curbside-city/island/islandModels.ts`, driven from `islandLook.update` / `curbsideWorld.ts`, 0 extra draw calls).
- Added 1:1 closed-road jersey barriers (`road_barrier_long`), 5 `traffic_barrel`s, and solid collision boxes across Northridge's closed north road (`planClosedRoadBarriers` in `examples/curbside-city/island/islandModels.ts`, `islandLook.ts`, `curbsideWorld.ts`, `main.ts`).
- Wired pursuing police cruisers to follow a wanted player across a map crossing (`CurbsidePoliceForce.spawnCrossingPursuit` in `examples/curbside-city/police.ts`, called from `crossing.restore` in `main.ts`).
- Matched phone-tier night lighting brightness to the original by extending `worldWithoutIbl` (`examples/curbside-city/curbsideLook.ts`) to strip scene IBL from both `MeshStandardNodeMaterial` and `MeshStandardMaterial` world meshes and calibrating phone-tier night exposure (`phoneNightScale` in `main.ts`).
- Added unit tests in `tests/edgePolish.test.ts` and captures in `docs/edge-polish/`.

### Cold open & payphone story jobs — UI port phase 4 (`ext/story-jobs`)
- Ported 1:1 cold-open bus stop picker and geometry (`examples/curbside-city/story/coldOpenPlan.ts`: `pickOpeningStop`, `buildOpeningPlan`, `isSouthSideStop`) and wired `ColdOpenMachine` into `examples/curbside-city/main.ts`: fresh City saves boot at a visible bus shelter, run the staged getaway crash (with 10 s fallback), auto-start `s1-wrongstop` (`WRONG STOP`), grant 2★ heat on entry, persist `storySave.opening = true`, and support `REPLAY OPENING` in Settings.
- Ported and wired 1:1 `CurbsideDialogueCard` (`examples/curbside-city/ui/dialogueCard.ts`, `dialogueCard.css`) with original speaker badges (`VEX`, `TUNA`, `PIKE`, `CLAMP`, `DOREEN`, `LIONEL`, `LULL`, `MANNY`, `TODD`) for payphone `INCOMING CALL` briefings (`curbsideArcRings` / `curbsideNextJob`) and `MISSION PASSED` debriefs, persisting `storySave.missions` and unlocking side modes after `s2-noise`.
- Added unit tests in `tests/storyJobs.test.ts` and matched desktop/phone captures in `docs/story-jobs/`.

### Story wiring — UI port phase 3 (`ext/story-wiring`)
- Wired 1:1 original Curbside saves (`curbside.save` + `curbside.player` shared wallet via `examples/curbside-city/story/curbsideSave.ts`) into `examples/curbside-city/main.ts`, including `CurbsideWeather.save()` / `restore()` persistence and full backward compatibility with saves created by the original game.
- Ported and wired 1:1 `CurbsideWastedScreen` (`examples/curbside-city/ui/wastedScreen.ts`, `wasted.css`) and `CurbsidePerkCard` (`examples/curbside-city/ui/perkCard.ts`, `perkCard.css`): red `WASTED` (3.0 s → hospital steps, \$200 bill) and police-blue `BUSTED` (3.5 s → police steps, 25% fine capped at \$1,500, HUSTLER discount), CRED level-up bar, and 3-card perk picker opening at 1.7 s and holding respawn until all pending levels are picked.
- Added unit tests in `tests/storyWiring.test.ts` (save round-trip, weather persistence, original save compatibility, WASTED/BUSTED timers, bills, and perk persistence) and matched desktop/phone captures in `docs/story-wiring/`.

### Small parity fixes (`ext/parity-small`)
- Title screen no longer shows `CHARACTER` / `HOW TO PLAY` / `OBSERVE` / `CHAOS RUN` when they should be hidden (added global `[hidden] { display: none !important; }` in `examples/curbside-city/ui/core.css`, matching original `src/ui/style.css:9`, and wired 1:1 `titleOffer` gating via `examples/curbside-city/story/titleGating.ts`, `ui/titleScreen.ts`, and `main.ts`).
- Wired police officers onto the active ragdoll (`examples/curbside-city/pedRagdolls.ts`, `main.ts`) via a zero-allocation `RagdollPed` proxy so downed officers share `PedRagdolls` and `RagdollBudgetPool` tier caps with pedestrians (player priority `100` first, phone cap `2` active).
- Verified original Curbside's gunshot rules (`src/game/combat.ts:795-797,823-825`, `src/game/player.ts:167-183,308-314`): non-lethal NPC and helicopter gunshots only call `player.hurt()` and do not knock the player down (only lethal damage downs on death); port already matches 1:1 in `applyIncomingGunDamage`, so non-lethal gunshot knockdowns were skipped and documented.
- Added unit tests in `tests/paritySmall.test.ts` and matched original-vs-port Title, Pause, and Settings captures in `docs/parity-small/`.

### Shader build stalls fixed (`ext/stall-shaders`)
- Fixed exponential TSL DAG traversal in `puddleOverlayNode` (`src/world/puddles.ts`) by adding `.toVar()` to reused intermediates and extracting laid-out `puddleRippleFn` / `puddleSpecFn`.
- Extracted laid-out `worldNoiseUvFn`, `sirenTermFn`, `sirenShadeFn`, `blastTermFn` (`src/world/worldLight.ts`), merged duplicate `lampOut` loops in `streetLight`, and extracted `lampGlintFn` (`src/world/lampStreaks.ts`).
- Eliminated dead `cityLot` branches in `cityYardColour` (`examples/curbside-city/island/cityGround.ts`), deduplicated `landOnly` in `islandGround.ts`, and split `curbside-city-zones` into `curbside-zones-park` and `curbside-zones-paved`.
- Split `island-paving` (`examples/curbside-city/island/islandPaving.ts`, `pavingNative.ts`, `islandLook.ts`) into bottom-up multi-material draw groups (`curbside-paving-walks`, `curbside-paving-streets`, `curbside-paving-decks`) with zero-AST native WGSL/GLSL pure-math helpers and `hasMedian` guarding `islandGrass`.
- Quadro P1000 High → Phone re-trace (`docs/archive/engine/stall-shaders.md`): **0 tasks > 250 ms on both backends** (max task `173.7 ms` WebGPU, `234.3 ms` WebGL 2); longest `rAF` gap `1,349.9 → 166.7 ms` WebGPU (`-87.7%`), `1,566.6 → 216.6 ms` WebGL 2 (`-86.2%`); startup prewarm `-3.1 s` WebGPU / `-1.9 s` WebGL 2.

## 6.17.4

### Texture memory: measured, and the vehicle decals shrunk on Phone (backlog item 7)
- **`perf.textureMemory()`** (`PerfProbe`): the GPU textures alive now, from three's own `info` accounting (mips and
  formats included): the total, render targets vs loaded images, and the largest textures with name, size, format.
- **Measured** (Curbside Phone, 1280×720, P1000, WebGPU and WebGL 2 alike): 78 textures, **92.5 MB** (render targets
  32.5 MB, images 60 MB), plus 23 MB of vertex data; unchanged after 40 s of driving (nothing loads on demand). The
  largest was `vehicle_decals.png`, 2048×1536 RGBA with mips: **16 MB**, 17% of all textures.
- **`VehicleGlbLibrary.load(…, { decalMaxSize })`** scales the decal atlas down before upload (`downscaleImage`,
  through a canvas). Curbside passes 1024 on Phone and Low: **92.5 → 80.5 MB** of textures (−13%). A car seen
  close in the chase camera looks the same (mean difference 0.09/255): on a phone-tier screen a car is ~140 px wide.
- Texture streaming itself (mips on demand) isn't built: with ~80 MB of textures, all needed from the start, in a GPU
  process measured at 650–750 MB, it has little to act on. See `docs/archive/engine/OPTIMIZATION_BACKLOG.md` item 7.
- New tests: `tests/textureMemory6174.test.ts`.

## 6.17.3

### Latched SSR and motion blur cost nothing at strength 0 (High, Ultra)
- `setSsr` / `setMotionBlur` keep their effects compiled once enabled (no chain rebuild when a road dries or the car
  slows), but at strength 0 they still did all their GPU work. Curbside's own comment ("Gate SSR strictly on real road
  wetness so clear daytime pays zero SSR cost!") wasn't true: on dry roads and on foot, High paid for both.
- **Refined SSR** (`RefinedSSRNode`, new `active` input) skips its depth pyramid, trace and history passes while the
  chain's SSR strength is 0, and restarts its history when it resumes. Its composite passes the frame through
  (a branch on a uniform).
- **Motion blur** at strength 0 passes the frame through, and its texture pass renders into a 1×1 viewport. (Not
  skipped outright: skipping three's RTT render made it rebuild other passes' materials whenever the blur started or
  stopped, 45 ms hitches on a P1000.)
- Both still run in full during the prewarm and the chain's first 8 live frames, so their materials build with the
  chain's.
- **Measured on a Quadro P1000** (`scripts/post-pass-probe.mjs`, Curbside High, 1280×720): standing in dry weather
  9.14 → 8.39 ms of GPU a frame (−8%); chase view 10.47 → 10.27 ms; rain (SSR on) unchanged. Turning SSR and motion
  blur on mid-game (rain, fast driving): 0 pipelines and 0 node builds after warm-up, as before. Frozen shots match
  6.17.2 (0.4% of pixels differ, from animated people and the weapon's sway; two shots of 6.17.2 differ by 1.3%).
- New tests: `tests/postIdleEffects6173.test.ts`.

## 6.17.2

### Phone post chain: two full-screen passes instead of four
- FSR 1 (the Phone tier's upscaler) runs at the drawing buffer's own size: the canvas is what `renderScale` shrinks
  and the browser stretches, so its EASU stage never upscaled. After FXAA or SMAA it only re-smoothed their edges.
  `Fsr1Node` takes a new `easu` flag, and the chain turns EASU off when an AA pass runs first: RCAS sharpens the AA's
  output directly. The analysis view (Show → upscale analysis) keeps EASU.
- **Measured on a Quadro P1000** (`scripts/post-pass-probe.mjs`, Curbside Phone, 1280×720): the chain went from four
  full-screen passes (look 0.35 ms, FXAA 0.36, EASU 0.14, RCAS + output 0.14) to two (0.36 + 0.16). The whole frame's
  GPU time: 3.02 → 2.55 ms standing, 3.65 → 3.14 ms in the chase view. Frozen shots match the old chain on WebGPU and
  WebGL 2 (0.09% of pixels over 48/255, mean difference 0.7/255), and edges are still anti-aliased (against
  `aa: off`). Medium and High don't use FSR: unchanged.
- New `scripts/post-pass-probe.mjs`: the GPU time of every render pass of a Curbside frame, named by what it draws,
  with `--set=key:value` to switch settings first. The High tier's ~4 ms of post passes are broken down in
  `docs/archive/engine/OPTIMIZATION_BACKLOG.md` item 0 (open). A motion blur early-out was measured and dropped (no gain).
- New tests: `tests/postPasses6172.test.ts`.

## 6.17.1

### Fewer uniform uploads (both backends)
- three uploads a uniform buffer's dirty ranges with one `writeBuffer` (WebGL 2: `bufferSubData`) per run of exactly
  adjacent ranges, so changed uniforms with unchanged ones between them cost a call per gap. `createGpuRenderer` now
  merges ranges up to 1 KB apart before three uploads them (`src/webgpu/core/uniformUploads.ts`; the bytes in between
  are the CPU copy's current values). `mergeUniformUploads: false` turns it off; `uniformUploadMerge.enabled` is a
  live switch.
- **Measured on a Quadro P1000** (`scripts/uniform-upload-check.mjs`, 320×180 so the GPU isn't the bottleneck,
  alternating blocks): Render Lab 1,557 → 317 calls a frame, 1.70 → 1.09 ms of main thread in them, median frame
  14.9 → 14.2 ms; Curbside (phone tier) 359 → 180 calls, 1.00 → 0.91 ms.

### Optimization backlog items 2 and 3 measured (`docs/archive/engine/OPTIMIZATION_BACKLOG.md`)
- **Shadows:** the "~1.2 ms" counted every orthographic pass, mostly the post chain's full-screen quads. The sun's
  shadow map is 0.20–0.23 ms on Phone and 0.67–1.07 ms on High. Culling shadow casters to the shadow box (built and
  A/B-tested) cut High's map from 141k to 43k triangles and saved nothing measurable: the pass is bound by fill,
  not vertices. Dropped. `scripts/shadow-probe.mjs` splits the GPU time by pass kind.
- **Render Lab's "26 ms of CPU":** at 1280×720 the main thread was blocked inside `writeBuffer` and
  `createCommandEncoder` waiting for the GPU (Render Lab is GPU-bound on the P1000: at 320×180 the same calls take
  ~1.7 ms). Merging draws (`BatchedMesh`) wasn't built: three's draw submission is ~25% of the main thread there, with
  250–290 draws a frame. The uniform-upload merge above is what the profile did show.

## 6.17.0

### Per-instance view culling (`InstanceCuller`, WebGPU and WebGL 2)
- **The camera draws only the instances in its view** of the instanced batches a game registers
  (`src/webgpu/core/instanceCuller.ts`, exported from `fresnel-engine/webgpu`). three culls objects, not instances,
  so a batch spread over the whole map (traffic, signal orbs, roofs, neon) was drawn whole wherever the camera
  pointed. Each frame, just before the chain renders, every instance's bounding sphere is tested against the view
  and the ones inside are copied into a twin batch the camera draws instead.
- **Only the camera's passes are culled** (its depth pre-pass and scene pass). Shadow maps, reflections, probes and
  other cameras draw the whole batch, so an instance just outside the view still casts its shadow into it. The split
  is a render-object function, as 6.16's occlusion culler does it.
- **On the CPU, on both backends.** The measured win (0.1–0.25 ms on the phone tier) is the size of the GPU culler's
  per-batch dispatches, WebGL 2 has no compute, and the phone tier has no depth pre-pass. A frame costs one sphere
  test per instance; the visible instances are copied and uploaded only when the visible set or the game's data
  changed (plus one frame after, so previous matrices settle).
- Every per-instance stream is compacted: `instanceMatrix`, `instanceColor`, `InstancedBufferAttribute`s and
  interleaved per-instance buffers (the traffic's car state). Each visible instance gets its own previous matrix, so
  motion vectors (TAA, motion blur) stay right when the visible set shifts.
- **`GamePipeline.instanceCuller`**: made by the pipeline and run every frame (`begin` before the chain, `end`
  after). `register(mesh, { pad })`, or **`watch(root, filter, { depth })`**, which registers the batches under a
  subtree as they come and drops the removed ones. `enabled = false` switches it off; `stats` holds the last frame's
  counters (instances culled, triangles, uploads, CPU ms). The prewarm draws the twins too, so their pipelines
  compile behind the loading screen.
- **`GroundRibbons`** (skid marks, ruts, scrapes): a bounding sphere round the live marks (grown as they're written,
  refitted every second), so three culls the layer when they're all out of view. It was drawn everywhere.
- **Curbside** registers the city's batches (`city.group`, the visual-parity and city-look groups, the props), the
  traffic and civic vehicles. `?noviewcull` turns it off. Pedestrians' far batches and the effects are left out
  (their shaders place them).
- **Measured on a Quadro P1000**, Curbside phone tier, 1280×720 (`scripts/view-cull-check.mjs`, frames alternating
  on / off):

  | View | Draws | Triangles | Camera pass GPU ms | All passes GPU ms | Render call CPU ms |
  |---|---|---|---|---|---|
  | idle (overhead) | 97 → 57 | 201k → 105k | 2.09 → 1.83 | 3.28 → 3.02 | 7.4 → 5.9 |
  | chase (overhead) | 84 → 61 | 199k → 113k | 2.12 → 2.01 | 3.37 → 3.25 | 7.1 → 6.3 |
  | fpview | 102 → 88 | 221k → 158k | 2.50 → 2.40 | 3.72 → 3.62 | 7.8 → 7.4 |
  | hoodview | 91 → 75 | 210k → 140k | 2.22 → 2.07 | 3.41 → 3.27 | 7.7 → 7.0 |
  | chaseview | 94 → 77 | 205k → 134k | 2.43 → 2.29 | 3.65 → 3.51 | 7.2 → 6.6 |

  The culler itself: 0.16–0.26 ms of CPU for ~56 batches and ~4,200 instances; the render call still gets cheaper
  because three issues 14–41 fewer draws. WebGL 2: same draws and triangles, render call 0.7–2.1 ms cheaper. High
  tier: 0.5–0.7 ms off the camera pass, 0.8–1.1 ms off all passes, ~100 fewer draws overhead. Screenshots with the
  world frozen, culling on and off, match (0–0.17% of pixels, at the noise floor), on both backends.
- New: `scripts/view-cull-check.mjs`, `tests/instanceCuller6170.test.ts`, GUIDE §11.5.

## 6.16.0

### GPU occlusion culling (`OcclusionCuller`, WebGPU)
- **Two-phase Hi-Z occlusion culling** of registered instanced batches and heavy meshes
  (`src/webgpu/core/occlusion.ts`, exported from `fresnel-engine/webgpu`):
  1. before the depth pre-pass, a compute pass compacts each batch to its instances that were visible last frame and
     are inside the view now; the pre-pass draws them;
  2. a farthest-depth pyramid (`MaxDepthPyramid`, r32float, 8 levels from half resolution) is built from that depth;
  3. every instance's padded box is tested against it, and the main pass draws only the visible ones (indirect draws).

  The depth is this frame's own geometry from this camera, so nothing pops. Instance matrices, every per-instance
  attribute and instance colours are compacted, and previous matrices are kept, so motion vectors stay right.
- **Only the culled camera's passes are culled.** Shadow maps, mirrors, probes, other cameras and orthographic views
  draw the whole batch. Each batch gets a twin child mesh for the culled view, split by a render-object function.
- **Setting `occlusion`** (a `CHAIN_KEYS` toggle): on from Medium up, off on Phone and Low (it keeps a depth
  pre-pass). Show → **`occlusion culling`** draws the culled instances in pink through everything.
  **`occlusion.stats`** holds live counters: instances culled by frustum and by occlusion, drawn, triangles occluded,
  and batches drawing nothing.
- WebGL 2: off (`supported` false; `register` does nothing).
- Every kernel binds at most 8 storage buffers, WebGPU's guaranteed minimum (phones), and counters reset by upload,
  with no reset dispatches. Plain meshes count as a batch of one. A batch whose arrays the game replaces is rebuilt.
- `buildPost` deps take `occlusion`; `GamePipeline.setDeps({ occlusion })` passes it on.
- **Render Lab:** the forest's tree batches (`Forest.occlusionBatches`), the shoreline flowers and reeds, and heavy
  static exhibits are registered. The stats line shows trees culled (hidden / off-screen / drawn).
- **Measured on a Quadro P1000** (`scripts/occlusion-check.mjs`): in the forest, 700–730 instances (~130k triangles)
  are culled. GPU time drops by 1.3–2.4 ms of ~20 ms in the densest views (Medium and High) and is unchanged in
  open views. The culler costs ~0.2 ms of compute. Screenshots with culling on and off match (0–0.08% of pixels
  differ, from particles and cloud noise), standing and one frame after each jump along a camera path through the
  forest.
- **Curbside:** not registered. The study (`docs/OCCLUSION_STUDY.md`) found nothing measurable to gain in the City.
  `?gputime` turns on GPU timestamps for profiling scripts, and `cityNeon` is on the `curbsideDemo` debug hooks.
- New scripts: `scripts/occlusion-probe.mjs` (how much of a scene is hidden, and what it costs: an oracle) and
  `scripts/occlusion-check.mjs` (the culler on a real GPU: image on/off, moving path, A/B timing). New tests:
  `tests/occlusion6160.test.ts`; GUIDE §11.4.

## 6.15.4

### Curbside: title (and every menu) button dead on touch screens
- `onTap` (`src/ui/tap.ts`) gave each control its own window `pointerup` listener over one shared `TapTracker`. The
  first listener to run took the press out of the tracker and, the hit not being its own control, dropped it; the
  others then found no press, and the browser's trailing click was eaten as a duplicate. On touch only the first
  control bound anywhere on the page fired: in Curbside that is a Settings-sheet choice (the sheet is built before the
  title), so PLAY, the world entries, SETTINGS, CHARACTER, HOW TO PLAY and the pause menu did nothing on phones. Mouse
  clicks were unaffected. Now one shared `pointerup` listener resolves the tap and calls the hit control's handlers.
- Test: `tests/onTapMany.test.ts` (three controls tapped in turn each fire; two handlers on one control both fire; a
  drag fires none). Fails on 6.15.3.

## 6.15.3

### Cloud Lab: black ground from high up
- The height fog (`post.ts`) integrated `D·e^(−f·y_cam) · (1 − e^(−f·dir.y·dist)) / (f·dir.y)`. Above ~1 km the
  first factor underflows to 0 and, looking down, the second overflows to ∞: 0 · ∞ = NaN, drawn black (the
  mountains as a black silhouette, the ground under the deck black through its holes). It is now
  `D·(e^(−f·y0) − e^(−f·y1)) / (f·dir.y)` with each exponential taken at a real height (`heightFogAmount`), the same
  value where both forms are finite.

### Mountains vanishing as the camera turns
- The sky dome (`atmosphere.ts`) follows the camera at ≤ 4.5 km and writes no depth, so it must be drawn before the
  scene; it was left to three's front-to-back sort. A big mesh whose origin is behind the camera (Cloud Lab's terrain
  seen from near its edge, facing out) sorted first, and the dome painted over all of it past 4.5 km. The dome now
  has `renderOrder = -1000`. Not a frustum-culling bug: turning culling off didn't bring the terrain back.
- Cloud Lab: a coarse (500 m) ring of the same mountains from the 32 km square out to the 60 km far plane, with a
  skirt on the square's border, so the range carries on to the horizon instead of ending in haze.

## 6.15.2

### Curbside: no water rings round cars on bridges (`fix-6141`)
- `visualParity.waterAt` (`examples/curbside-city/curbsideWorld.ts`), which picks the bodies that get rings, a wake and splashes (`CurbsidePhase6World.addBody`) and where the tyres leave no marks (`CarFx` `wetAt`), only read the coast field, where a causeway is sea: every car on a bridge had rings and a wake under it, and the island ground drew its foam under the deck. It is now the original's `islandWater(...).wet` (`island/islandBuoys.ts` `waterAt`, which takes a floor `y` now as the original's does): past the shore's grace, not on a causeway (or any road over the water) or a pier's deck. Bodies in the sea off the bridge still get their rings and wake; the tyres mark a bridge's road again.
- Tests: every causeway sample over the sea on the City and Low Key, down the middle and in both lanes, gets no ring; a point 10 m off its side does; a car on the deck leaves no wake or foam in the ground's water field, one in the sea does (`tests/curbsidePhase6.test.ts`).

### Curbside: the iPhone WebGPU crash after crossing back (`fix-6141`)
- Before a crossing (and the debug map switch and the title's world switch) navigates, the loop stops and the page lets go of its GPU first (`gpuRecovery.ts` `releaseThenGo`: `GamePipeline.release()`, at most 1.5 s), so the next map doesn't load while this one's device still holds its memory.
- When the GPU goes (the device or WebGL 2 context lost, or a frame that throws, as the iPhone's `createCommandEncoder`), the game stops and recovers once: the same map reloaded behind the loading screen and the mist (`BACK IN <map>`) with play picked up where it was (`Crossing.snapshot()`: the car, health, armour, stars, nitro, hour, weather and the spot; a hand-off with `resume`, read only on its own map). A second loss within 150 s of a recovery isn't retried in a loop: one card says what happened, with a reload. A page restored from the back/forward cache after letting its GPU go reloads.
- Engine: `GamePipeline` takes `onLost` (called once on a lost device or context, or the first frame that throws), exposes `failed`, and draws nothing once failed (one report, not one per frame); `GamePipeline.release()` disposes and waits for the GPU to be let go; `releaseGpuRenderer()` (`src/webgpu/core/renderer.ts`) disposes a renderer, destroys its device (or loses its WebGL 2 context) and keeps that from being reported as a loss; `createGpuRenderer` takes `onLost`, and a `device.destroy()` the page didn't ask for is now reported as a loss.
- Traffic (`TrafficSystem`, `src/ai/traffic.ts`): cars far off come back round the player as the original's population upkeep does, at most 4 every 0.25 s (until now every car out past 140 m came back in the same frame: arriving over a bridge put 20–26 of the 62 phone-tier cars on the bridge round the player at once), and never onto a causeway lane heading for its dead end (the original's "not onto a causeway heading for its barrier").
- Tests: `tests/curbsideGpuRecovery.test.ts`, `tests/curbsideArrivalTraffic.test.ts`, `tests/gamePipelineEffects.test.ts`; the three seeded traffic snapshots (`tests/examples/__fixtures__/curbside-sim-golden.json`) re-captured for the respawn pace. Headless repro logs, captures and the scripts that made them: `docs/fix-6141/`.

## 6.15.1

### Cloud Lab on phones
- **📊 Stats** button in the top bar shows / hides the stats readout; it starts hidden on phones (touch screens under
  700 px), shown on desktop (`?stats=1|0` overrides). The Options panel now draws above the stats and HUD, so its
  last rows ("Show stats", the GPU timer) are reachable.
- Stats: "cloud maps" is the cost of one map update (they are not redrawn every frame) and is no longer subtracted
  from the frame, which could show a negative "rest".

## 6.15.0

### Sunsets like the photos (Derek's seven references, rebuilt in Cloud Lab → Photo match)
- **Per-altitude sunset light on the clouds** (`clouds.ts`): each sample takes the sun's elevation above its own
  horizon, an air mass (Kasten-Young) and a Rayleigh+haze optical depth thinning with height, and colours and scales
  the direct light by the transmittance: pale gold at 10°, golden at 5°, orange at 2°, red at the horizon. Replaces
  the ground's sun height, which left sunset clouds dim and grey. The high layer (cirrus family) gets the same.
- **Reflections of the real sky** (`GameSky` option `envSource: 'atmosphere'`): the IBL is baked from the physical sky
  the player sees plus the clouds' reflection dome, so water and glossy surfaces reflect sunsets and clouds (the
  default `'analytic'` keeps the long-standing look). `AtmosphereSystem.sunDisc` exposed for it.
- **Haze:** `GameSky.aerosol` (default 1) scales Mie scattering: bigger, brighter glow round a low sun.
- **Grade `'vivid'`** (a phone-camera look: saturation 1.4, contrast 1.12) for bright saturated colour that AgX mutes.
- **Cloud Lab:** Photo match scenes (7 sunsets), a sea (floods the valley), exposure / tone map / grade / aerosol
  controls; photo scenes use ACES + vivid + manual exposure, and reflections re-bake when the look changes.
- Where it stands against the photos: the two desert altocumulus skies match closely in colour; the sea now mirrors
  the sky and clouds; pinks (mackerel sky, cirrus streaks) come out more golden; the large orange glow round a sun
  behind cloud is still missing; scenery (beach, plants, rocks) is out of scope.

## 6.14.0

### Tier-change freeze fix (`ext/tier-freeze-fix`)
- Fixed `GamePipeline.render()` (`src/webgpu/game/gamePipeline.ts`) letting live game frames slip into synchronous `renderFrame()` during `startAsyncApply()` / `prewarm()` yields by gating internal renders with a synchronous `inInternalRender` flag (never held across `await`) and aborting `recordFrame()` post-`updateBefore` when the slice deadline has already tripped.
- Added `sliceMs?: number` to `GamePipeline.prewarm()` and exported `LOADING_SLICE_MS = 200` alongside `RECORD_SLICE_MS = 40` so initial loading-screen prewarm avoids 40 ms slice overhead while mid-game tier switches stay sliced.
- Paused Curbside simulation, audio, and live rendering (`tierApplying || pipeline.isApplying`) in `examples/curbside-city/main.ts` during `applyTier()`, holding the last clean frame under the notice as original Curbside does while in Settings.
- Converted `ubBand`/`ubLine` (`examples/curbside-city/island/ubTsl.ts`) to reusable `TSL.Fn` layouts, deduplicated `pWet`/`pDamp` in `islandPaving.ts` and `landOnly` in `islandGround.ts`, and added `.toVar()` to reused temporaries in `worldNoise`/`worldFbm` (`src/world/worldLight.ts`) and `Fsr1Node` (`src/webgpu/post/cameraOptics.ts`).
- Quadro P1000 High → Phone re-trace (`docs/archive/engine/tier-freeze-fix.md`): longest `rAF` gap `9,983 → 1,349.9 ms` WebGPU (`-86.5%`), `12,216 → 1,566.6 ms` WebGL 2 (`-87.2%`); click → done `15,967 → 6,474 ms` WebGPU (`-59.5%`), `18,895 → 7,722 ms` WebGL 2 (`-59.1%`); startup prewarm `20,768 → 19,626 ms` WebGPU (`-5.5%`), `27,639 → 24,792 ms` WebGL 2 (`-10.3%`), with 0 `writeBuffer` stalls and 0 live-rAF stalls.

### Curved road traffic, sidewalks, causeways & stingers (`ext/curved-traffic`)
- Updated `RoadGraph.fromNetwork` (`src/ai/roadGraph.ts`) to sample each edge's `via` curve points via centripetal Catmull-Rom (`CURVE_SHAPE_STEP = 16 m`, `24 m` for causeways) into intermediate `shape: true` (`hasSignal: false`) nodes and preserve `edge.style`, while leaving The City's straight roads unchanged. Added `RoadGraph.realNodes()`.
- Marked causeway shape nodes with `shape: true` in `examples/curbside-city/bridges.ts`.
- Updated `buildSidewalkNetwork` (`src/ai/sidewalks.ts`) to skip `causeway` edges (pedestrians stay off causeways, bridge traffic never stops for phantom crossings), give shape nodes `0` junction radius so curved sidewalks connect seamlessly via `links.round`, and exclude shape nodes from crossings and rounded corners.
- Updated `TrafficSystem` (`src/ai/traffic.ts`), `MapCityBuilder` (`src/world/cityMap.ts`), `curbsideWorld.ts`, and `examples/curbside-city/main.ts` so shape nodes never become arbitrated junctions, signals, turn-indicator triggers, or pickup/objective/job/flock spawns; kerbside parking follows curved streets and stays off causeways; `stingerRoads` keeps `via` curves; radar and world map follow curved roads automatically.
- Added unit tests (`tests/curvedTraffic.test.ts`) and original-vs-port curve captures in `docs/curved-traffic/`.

### Top-down screen-relative strafing (`ext/topdown-strafe`)
- Added optional `aimYaw?: number` to `CharacterControlInput` in `src/physics/character.ts`: when provided, movement integrates velocity along the screen/camera-relative `(moveX, moveY)` vector while `yaw` turns independently toward `aimYaw`. When omitted (first-person and chase views), behavior is unchanged.
- Updated `examples/curbside-city/main.ts` to pass the top-down cursor / twin-stick aim heading as `aimYaw` to `player.update(...)` in overhead view so WASD moves screen-relative while the character faces the cursor (1:1 original `src/core/input.ts`).
- Added unit tests in `tests/topDownStrafe.test.ts`.

### Front-door UI & Classic touch steering wired into Curbside (`ext/wire-front-door`)
- Wired `FrontDoor` (`examples/curbside-city/ui/index.ts`) and `SettingsSheet` (`src/ui/settingsSheet.ts`) into `examples/curbside-city/main.ts` and `examples/curbside-city/index.html`:
  - Boots into the 1:1 `CURBSIDE` neon title screen over live city traffic (`data-scene="title"` hides demo HUD chrome), while `?play`, `?smoke`, `?bench`, `?demo=auto` and `?look` skip straight into play.
  - Wired `P` / `Esc` / Start and the HUD `❚❚` button to the 1:1 `PAUSED` overlay (with `RESUME`, `SETTINGS`, `HOW TO PLAY`, `MAP`, `STORY & MODES`, two-tap `RESTART` with 3-2-1 countdown, and `QUIT TO TITLE`).
  - Wired the `SETTINGS` Options sheet with `CONTROLS → Steering: Point / Classic`, `Left-handed`, `Haptics`, `Audio`, `Display` and `Version History`, and fixed `onUpdateSettings` to sync `controls.steering = settings.touchSteering` live alongside `pad.setSteering(...)`.
  - Added `.ui-settings-sheet` theme/z-index alignment in `examples/curbside-city/ui/menu.css` and `?smoke=1` to `curbside-city` in `scripts/smoke.mjs`.
- Captured in-game original-vs-port comparison pairs (Title, Pause, Options with Point/Classic, iPhone 13 landscape Classic driving) in `docs/wire-front-door/`.

### Map leftovers wired into Curbside (`ext/wire-map-leftovers`)
- Wired `examples/curbside-city/island/islandClutter.ts`, `powerLines.ts`, and `signalGlows.ts` into `examples/curbside-city/main.ts` following `docs/archive/curbside/WIRING_TASK22_MAP_LEFTOVERS.md`:
  - Built `leftoverGraph` (`graphFromMap`) and `leftoverField` (`bakeMapField`) from `cityData` before `MapCityBuilder` construction.
  - Planned and spawned overhead power poles and sagging catenary wires (`planMapPowerLines` + `createPowerLines`, 1 batched draw call prewarmed with the scene).
  - Planned and filtered deterministic yard clutter (`planMapClutter` + `filterClutterForTier(allClutter, pipeline.tier)`) merged into `MapCityBuilder` prop instances so phone stays well under 165 draws / 310k tris.
  - Added `GraphSignals` + `createSignalGlows` stepped in `stepPhase6(dt)` and emitted via `carFxFrame.extraGlows` alongside Phase 6 lamp glows (0 extra draw calls) so traffic-light lenses glow at night.
- Captured 9 matched in-game original-vs-port screenshot pairs (3 power-line spots, 3 yard-clutter spots, 3 night traffic-signal spots across Low Key and City) in `docs/wire-map-leftovers/`.

## 6.13.2

### Late twilight (sun 3–7° below the horizon), checked against dusk photos
- **Sky:** with the sun low, the atmosphere's multiple-scattering term now follows the reddened sunlight and the
  Earth's shadow (it filled the sky an even grey-blue and hid the orange horizon band); daytime skies unchanged.
- **Clouds:** the moonlight floor of direct light returns only below ~−10° (it came back from ~−4°); the clouds' sky
  light is dimmed through twilight to track the real sky (the hand-tuned palette stayed bright blue), and the fixed
  blue-white top fill fades with the sun — dusk clouds are now dark slate shapes against a lighter sky.
- **High layer:** cirrus at 7.6 km loses the sun ~2.8° below the horizon and goes to sky light only.

## 6.13.1

### Sunset and twilight on the clouds (`src/webgpu/sky/clouds.ts`)
- **Afterglow:** each cloud sample checks whether its altitude still sees the sun (the horizon dips √(2h/R): ≈1.2°
  at 1.5 km, 2.3° at 5 km), so after sunset the decks stay lit **from below**, in a deep red-pink (`SUN_AFTERGLOW`),
  higher clouds longer than low ones, while the ground is already in shade.
- **Earth's shadow:** once a cloud's altitude has lost the sun it gets no direct light at all (the old 0.22 light
  floor, meant for moonlight, now returns only as night falls), so low clouds turn into slate blue-grey, sky-lit
  silhouettes; thin sun-facing edges keep a faint pink rim for a moment.
- The moonlight tint waits until no cloud can still be sunlit (~−3.5°); the sun light map is used only with the sun
  above ~6° (it assumes a high sun), the light cone below.
- Checked against photos of a pink lit-from-below deck and of dusk silhouettes over an orange horizon.

## 6.13.0

### Cloud genera on three layers (`src/webgpu/sky/clouds.ts`)
- **Low deck** (cumulus family) gains a shape scale, detail strength and depth, and **cumulonimbus**: `towering`
  (0–1) grows isolated storm cells (from a 2.6× coarser read of the weather map, 5–10 km across) up to `towerTop`
  (default 10.5 km), narrowing with height, with an anvil band spreading ~2× wider near the top; storms with rain
  bring lightning.
- **Mid deck** (new, 2.5–6.5 km): altocumulus (small puffs) / altostratus (an even veil the sun shows through),
  marched separately (28 steps, 3-tap sun cone) and composited front to back with the low deck; it shades the low
  deck (one tap along the sun) and the ground (cloud-shadow map).
- **High layer** (7.6 km, 2D): cirrus plus cirrocumulus (grains in ripples, "mackerel sky") and cirrostratus (a
  milky veil with the 22° halo: reddish inner edge, bluish outer).
- `CLOUD_TYPES`: Cumulus, Cumulus congestus, Cumulonimbus, Stratocumulus, Stratus, Nimbostratus, Altocumulus,
  Altostratus, Cirrus, Cirrocumulus, Cirrostratus, plus 'Fair-weather mix' and 'Approaching front' skies;
  `GameSky.setCloudType(name)`; `GameSky.cloudLook` takes the new fields (`depth`, `scale`, `detail`, `towering`,
  `towerTop`, `mid`, `cirrocumulus`, `cirrostratus`).
- Overcast: closed or raining decks get grey undersides (skylight from above is blocked too).
- Empty decks (coverage 0, no towers) are not marched at all.
- P1000, 1280×720, cloud passes, 6.11 path → 6.13 default (measured while another job loaded the machine, so
  relative only): fair-weather mix (low + mid decks) 5.8 → 1.8 ms on the ground, 5.4 → 1.8 under the decks;
  cumulonimbus 2.5 → 1.0 on the ground and 3.7 → 1.0 above; cumulus 3.3 → 1.4 on the ground. Near or inside a deck
  2×2 is kept, so those views save less.

### Lighting and noise
- Phase `'Dual-lobe HG'`: the textbook energy-normalised two-lobe Henyey-Greenstein, w·HG(0.8) + (1−w)·HG(−0.5)
  (w from the silver-lining setting, 0.5–0.88), with each multiple-scattering octave's g scaled by 0.5ⁿ.
- The shape volume's Perlin-Worley now uses true gradient (Perlin) noise with a quintic fade; 6.11–6.12 used value
  noise, which is blockier and grid-aligned.
- The sun light map is used only for decks under 4.6 km thick (its 8 slices band on 10 km towers, which use the
  light cone).

### Closer to RDR2's skies
- **Cloud shadows to the horizon:** past the sharp ±450 m ground map, `addShadowsTo` reads the 32 km sun light map
  (the column's optical depth along the sun), so distant terrain is shadowed too.
- **Cloudbow:** a pale ring ~41° round the antisolar point on sunlit droplet clouds (seen from above the deck with
  the sun behind); `cloudbow` (default 1, 0 = off).
- **Darker cloud bases:** deeper ambient floors under clouds (vertical 0.38 → 0.27, self-shadow 0.52 → 0.38).

### Distance-field empty-space skip (`quality.skip`, off by default)
- A 512² 2D distance field (column occupancy at 16 / 8 heights per deck, then 10 jump-flooding passes) in the light
  map's wind-drifted space, rebuilt with it; clear-air steps jump to the nearest occupied column. Measured on the P1000
  it saves nothing in typical skies (clouds are never far and it costs a fetch per clear-air step), so it ships off;
  Cloud Lab can toggle and time it.

### Cloud Lab
- **Live stats** (bottom left, toggle in Options): frame time average / worst, GPU time per frame from timestamp
  queries split into the cloud passes, the cloud maps and the rest, rays per frame, active decks, map rebuilds, draws,
  triangles, resolution, backend and tier.
- Tapping the backend badge shows why that backend was chosen; a WebGPU start failure now includes its error
  (`createGpuRenderer`'s `backendWhy`).
- Cloud-type picker with descriptions; low / mid / high deck controls; dual-lobe lighting; distance-skip toggle and
  bench rows; `?type=` URL switch; a Cumulonimbus button on the hub card.

## 6.12.1

### Sun position control
- `GameSky.sunOverride = { azimuth, elevation }` (degrees; azimuth clockwise from north, 90 = east) pins the sun
  anywhere instead of following `hour` ('physical' mode); `null` follows the time of day again.
  `GameSky.sunAngles()` reads the current position back. Lighting, sky, clouds (and the sun light map), shadows and
  IBL all follow it.
- Cloud Lab: a Sun section — follow time of day on/off, time of day and time-lapse speed, azimuth / elevation
  sliders, **drag the sun** (click or drag on the view, mouse or touch, to put the sun there), look at the sun, and
  quick placements (sunrise, golden hour, noon, backlit, twilight). The HUD shows the sun's position.

## 6.12.0

### Volumetric clouds: 6.12 cost controls (`src/webgpu/sky/clouds.ts`, `CloudQuality`)
- **4×4 ray amortisation** (`quality.block`, default `'auto'`): one ray per 4×4 block per frame in a Bayer order
  (Horizon's scheme), refreshed pixels blend 0.5 toward the new ray; `'auto'` keeps 2×2 within 400 m of the deck
  (fast parallax would smear a 16-frame history).
- **Sun light map** (`quality.lightMap`): a 512×1024 RGBA16F opacity-shadow map of optical depth to the deck top at 8
  height slices along the sun, stored in wind-drifted coordinates (the density field only slides with the wind), so it
  stays valid as the clouds drift and is rebuilt only when the sun, the cloud settings or the camera's drifted
  position move (~0.6–1.4 ms per rebuild). Replaces the 6 extra density taps per lit step; the cone remains the
  fallback outside the 32 km map.
- **Distance LOD** (`quality.lod`): the ~320 m and ~920 m detail erosion fade out over 4–7 km and 10–18 km (replaced
  by their average effect, so coverage holds), and steps lengthen up to 2.2× past 7 km.
- **Sky mask** (`quality.skyMask`): the resolve skips scene-covered pixels; frames with no view ray above the horizon
  (camera under the deck) skip both passes.
- `CLOUD_QUALITY_DEFAULT` (all on) / `CLOUD_QUALITY_CLASSIC` (the 6.11 path); `CloudSystem.quality`,
  `sunOpticalDepth`, `invalidateLightMap`, `lightMapTexture`; `VolumetricCloudsNode.lastBlock` / `marchedFrames` /
  `skippedFrames`. `GameSky.cloudLook` passes type, density, silver, cirrus, altitude, phase and noise through.
- Measured on a Quadro P1000, WebGPU, 1280×720, cloud passes alone (best of 6 × 40 runs):

  | View | 6.11 | 4×4 only | light map only | LOD only | 6.12 (all) |
  |---|---|---|---|---|---|
  | Ground | 2.31 ms | 1.12 | 2.05 | 2.16 | **0.68** |
  | Below the deck (900 m) | 2.06 | 0.84 | 1.85 | 2.05 | **0.72** |
  | Inside the deck | 2.60 | 1.16 | 2.29 | 2.48 | **2.20** (2×2 kept) |
  | Above the deck | 3.39 | 1.67 | 2.82 | 2.75 | **0.85** |
  | Looking down, under the deck | 0.41 | 0.35 | 0.36 | 0.36 | **0.005** (skipped) |

### Cloud Lab tech demo (`examples/cloud-lab`, on the hub)
- Free flight over a 32 km mountain valley (mouse look / WASD / Space–Q / Shift, touch move + look + climb), jump
  points (ground, below, inside, above, look down) and an auto tour up through the deck; live cloud look, time of day,
  haze and the cost controls; step-cost heat map; a GPU timer that runs the cloud passes back to back for 6.11 vs
  6.12 at the current view. `scripts/cloud-bench.mjs` drives it on a real GPU (screenshots + timings per view).
- Header comments in `clouds.ts` corrected (0.75× resolve / 0.375× march, 10-step reflection dome).

## 6.11.1

### Curbside front-door UI 1:1 port (`ext/front-door`)
- Ported Curbside's front-door UI 1:1 as standalone unwired modules under `examples/curbside-city/ui/` on top of `src/ui/` (`MenuStack`, `MenuNav`, `SettingsSheet`, `ConfirmArm`, `onTap`, `textSetter`):
  - `titleScreen.ts` + `title.css`: `CURBSIDE` neon wordmark with drip stripe, `PLAY`, `LOW KEY` / `NORTHRIDGE` (`titleWorlds`), `MY MAPS`, `SETTINGS`, `CHARACTER`, `HOW TO PLAY` (gated on fresh save), `BEST` score, `MORE AT DEEEK.ORG`, version badge, device-aware hints, and the iOS "Play full screen" Add-to-Home-Screen tip.
  - `pauseOverlay.ts` + `core.css` + `menu.css`: `PAUSED`, `contextLost` ("Reloading graphics…") and `rotate` states, 3000 ms two-tap `RESTART` / `QUIT TO TITLE` confirmation, `MAP` / `addButton` / corner chips.
  - `characterPicker.ts`, `howToPlay.ts` (device-aware tabs + `RADAR_LEGEND_LINE`), `versionHistory.ts` (`parseChangelogHeadings` reading `CHANGELOG.md`), `rotateOverlay.ts`, `countdown.ts` (650 ms `3-2-1-GO!`), and `frontDoor.ts`.
- Added standalone preview page `examples/curbside-front-door/` (registered in `vite.config.ts` and `scripts/smoke.mjs`), 1:1 headless esbuild fixture + tests (`tests/fixtures/curbsideFrontDoor1to1.json`, `tests/frontDoor1to1.test.ts`), 22 desktop (`1280×720`) and iPhone 13 landscape (`844×390`) original-vs-port screenshots in `docs/front-door/`, and `docs/archive/curbside/WIRING_TASK25_FRONT_DOOR.md`.

### Touch "Classic" steering 1:1 (`ext/classic-steering`)
- Extended `src/ui/touchControls.ts` (`TouchControls`, exported from `src/index.ts`) with Curbside's 1:1 Classic steering option (`steering: 'classic'`, keeping `'point'`/`'directional'` as the unchanged default):
  - Stick steers left/right only (`0.08` deadzone, `1.5` expo, `58 px` radius) while vertical drag produces `moveY = 0`.
  - 204×178 on-screen pedal pad (`GAS` 98×98, `BRAKE` 80×80, `HAND` 66×66, `DRIFT` 50×46 chord band pressing GAS+HAND, `1.45×r` reach, `max-height: 360px` compact media query).
  - Left-handed mirroring (`setLeftHanded(true)`), haptics (`setHaptics`), and live mode switching (`setSteering`).
- Verified `src/input/actions.ts` (`ActionInput`) keyboard and gamepad trigger (`RT`/`LT`) parity in both `'point'` and `'classic'` modes (`tests/classicSteering.test.ts`).
- Added Point / Classic / Left-Handed touch preview controls to `examples/curbside-ui/`, captured iPhone 13 landscape side-by-side pairs against the original in `docs/classic-steering/`, and added `docs/archive/curbside/WIRING_TASK26_CLASSIC_STEERING.md`.

### Tier-switch retrace on `6.10.1` (`ext/tier-freeze-retrace`, report only)
- Re-traced High → Phone HUD pill switch on NVIDIA Quadro P1000 (`6.10.1`, `982c440`, `RECORD_SLICE_MS = 40`) on WebGPU and WebGL 2, plus before-vs-after startup loading-screen prewarm timing (`729ab73` vs `982c440`).
- Added `REPORT.md` and trimmed trace summaries (< 60 KB each) in `docs/tier-freeze-retrace/summary-{webgpu,webgl}.json`.
- Key finding: `RECORD_SLICE_MS = 40` slices `startAsyncApply` (`60–106 ms`) and post-done `prewarmCurbside` (`55–87 ms`), but the live `renderFrame()` (`gamePipeline.ts:1087` → `post.render` `post.ts:1623`) still hits uncompiled pipelines while `isApplying === true` and blocks for `9,916.6 ms` (WebGPU) / `12,175.6 ms` (WebGL 2).

## 6.11.0

### Curbside Phase 6 wired in: the original's weather, wet streets and world effects (`examples/curbside-city/curbsidePhase6.ts`)
- **Weather cycle:** the original's `WeatherCycle` runs by itself (dry 110–210 s at first, then 170–340 s spells and
  55–115 s showers; rain eases in over 7 s and out over 12 s; the streets wet behind it and dry at 1/70 per second).
  Snow only on Northridge (35 % of its showers), lying snow that melts into damp roads; a snowy state restored on
  another map turns to rain. It drives the existing `WeatherSystem` rain / snow meshes (`WeatherSystem.drive`) and
  everything that reads them (spray, dust, grip, crowd, audio, SSR, neon in the wet road). The Weather button now
  cycles Auto → Rain → Storm → Clear → Snow (a held mode; Auto hands back to the cycle); `?rain=0|1|storm|snow` and
  the bench's `setWeather` hold a mode. Northridge no longer snows all the time. `CurbsideWeather.save()/restore()`
  are there for a save payload (the story save, `story/curbsideSave.ts`, is not wired into the game yet).
- **Rain light (`sceneLighting.ts`):** the sun ×(1 − 0.55 rain), the sky fill ×(1 + 0.2 rain), the shadows
  ×(1 − 0.65 rain) through `GameSky.sunIntensity` / `hemiIntensity` and the key light's shadow intensity; the grade's
  exposure dip (−0.1 rain, −0.06 snow) now follows the cycle.
- **Rain over the ground:** in the top-down views the drops fall through a box over the visible ground from
  `clamp(camera − 4, 6, 26)` m at 26 m/s in the original's wind, 1.3 m streaks a couple of pixels wide, a tenth of them
  splash rings on the road; flakes drift down at 1.8 m/s as dots. The streaks are widened across their screen
  direction (seen end-on from above they had no width and were never visible) and drawn double-sided.
- **Wet city streets (`island/islandPaving.ts`, the paving's own draw):** the original's night damp (glossy patches
  most along the gutters, `pDamp`), the rain's puddles with their Fresnel sky / lamp / sun reflection and Lagarde
  ripple rings (`pWet`, via `world/puddles.ts` with the world's hash and fBm), a glossy share of the lamps' and light
  bars' light, and every lamp head's streak in the damp road at night (`pLampGlints`, via `lampGlints` on the world
  lamp table). The island env's wetness is the cycle's (it used to be the rain itself).
- **Steam vents:** the original's planned vents (`planSteamVents` on its old 64 m lattice, district tints) breathe
  steam at night through the shared soft particles (no draw of their own, none by day). As in the original they are
  planned on every map (on Low Key and Northridge the lattice falls on car parks and lawns). The map builder's own
  road steam is gone.
- **See-through:** in the tilt and chase views the City's buildings, roofs and tall props between the eye and the
  player are cut away round them with the original's dithered cylinder (`addSeeThrough`); Northridge's crowns open
  round the player in every view (`addCanopyCut`, 7 m on foot, 10–14 m driving).
- **Bodies on the water:** the player, their car and traffic over the sea and the lakes get the original's two rings
  (in the cars' glow batch), disturb a `WaterDisturbers` field (tier-capped: phone 4 … ultra 24) that tilts, shades
  and foams the island ground's water, and throw spray on entry and at speed; no tyre marks in the sea.
- Phone budget: everything above is folded into existing materials and batches (no draw of its own; at night the
  steam and rings share the particle and glow draws). `bench:ci` phone peaks: WebGPU 116 draws / 262k tris, WebGL 2
  115 draws / 256k tris (budget 165 / 310k); 0 pipelines after warm-up on both.

### Phase 6 module fixes (found wiring them in)
- `world/puddles.ts`: the CPU hash / noise / fBm were a sine hash and a 0.5 / 0.25 / 0.125 fBm; they are now the
  original's `ubHash` (PCG), `ubNoise` (the 256² noise texture) and `ubFbm` (0.6 / 0.28 / 0.12); `puddleOverlayNode`
  takes the hash and fBm to read (`PuddleNoise`).
- `world/lampStreaks.ts`: `lampGlints` / `lampGlint` (TSL on the world lamp table) to fold the streaks into a road
  material; `LampStreakOverlay` no longer adds a second lamp pool over the road's own lamp light and reads the damp
  with the original's fBm.
- `webgpu/water/disturbers.ts`: a half-float field (32-bit float textures don't filter linearly on every WebGPU / WebGL
  2 device), no work or upload while idle, reused buffers (no per-step allocation) with the rim kept calm.
- `render/seeThrough.ts`: `addSeeThrough` / `addCanopyCut` shader features (discard with the 4×4 Bayer threshold, the
  shadow pass untouched), `bayer4x4Node`, `seeThroughKNode`.
- `vfx/weather.ts`: `drive()` (an outside cycle owns the intensities) and the ground view (`update(…, { ground })`).
- `vfx/glowSprites.ts`: the ring, chevron and bar shapes drew wrong since the TSL port (the quad position was a value
  TSL declared inside the first shape's branch, so the later shapes read 0: rings drew nothing, tail-light bars filled
  their whole quad). Now a var declared before the branches: the cars' tail lights are the original's soft bars.
- `assets/carWear.ts`: `setCarWetness` (the original's wet cars: 55 % less rough and 12 % darker, not the tyres).

## 6.10.1

### Curbside: the map's edge, the bridges, the crossing and the sky as the original's
A phone tester's report: a washed-out near-white sky in the chase view, the car on a pink and white checkerboard in a
white void at the City's edge, no sea round the City (the original's ends at the ocean) and no bridges to Low Key.
- **The City ends at a shore (`island/islandGround.ts`, `island/islandLook.ts`):** the City's ground is the original's
  field-driven ground now, as on the other maps: its land is its own surfaces (paved, parks, plazas, car parks,
  ±530 m), all of it the City's yards (`cityGround.ts` `cityYardColour`, darkened round the buildings), with the
  shore, the swash and the sea all round it out to the fog. The builder's paved plane over the whole map and its bay
  ring are gone, and so are the district overlays the original never had (the brick, checkerboard and grass squares
  laid over Cobble Row, Neon Mile and Maple Flats, the checkerboard the tester saw). The parks, plazas, car parks and
  the district paving on the sidewalks are 6.10.0's, unchanged.
- **The bridges (`bridges.ts`, `island/islandBuoys.ts`):** the City's bridge to Low Key and Low Key's two (to the City
  and to Northridge) are the original's causeways over the water: the paving's road with its edge lines and no
  sidewalk (6.10.0), the sea under and round it, and the original's channel buoys down both sides every 48 m (and off
  the long piers' ends), island.glb's buoy, pinned to the original's placements. The engine's road graph runs each
  causeway along its curve (shape nodes every 24 m on the original's centreline), so traffic drives the bridge
  instead of the straight chord over the sea, and the player drives it end to end. The ground's plane is cut into
  ~94 m cells: as one 6 km quad it lost its depth in the low views' clipping once they saw past 240 m, and the
  paving over it (no depth writes, 7 cm up) failed its depth test, so Low Key's bridges vanished into the sea.
- **The crossing (`crossing.ts`, `crossingRuntime.ts`, `crossingMist.ts`, `index.html`):** the original's crossing
  between maps, ported 1:1: past a linked road's last 140 m the sea mist thickens (a mountain fog out of Northridge),
  30 m short of the cut the player is written into the hand-off, LEAVING THE CITY / LOW KEY comes up on a solid mist
  and the page reloads into the other map (the port's `?map=` switch); the mist and its card stay up over the loading
  screen and the player comes out on the far map's own bridge 52 m in, in the same car (archetype, paint, damage,
  speed, heading against the road) or on foot, with their health, armour, nitro, the hour and the weather and the
  wanted level a star down. Mid-job the mist turns them round instead. City ↔ Low Key ↔ Northridge, as the original.
- **The sky and the horizon (`island/sky.ts`):** the original's sky dome in place of the engine's physical sky: blue
  overhead, its horizon the fog's colour so the sea fades into it with no seam, the warm low-sun band at dusk, the
  sun's (moon's) disc, stars, its drifting clouds (the engine's cloud layer is off for Curbside). The original draws
  that dome without its tone curve where it renders straight to the screen (its phones and tablets), so there the sky
  is deep blue overhead and navy at night while the world is graded; the port grades the whole frame, so on its
  phone, low and medium tiers the dome writes the grade's inverse of its colour (a 16³ table solved at load from the
  grade itself) and the original's raw sky reaches the screen; on high and ultra it's graded, as the original's
  desktop. This, not the fog, was the washed-out near-white sky: the engine's physical sky through the AgX grade at
  the horizon's angle. The low views see to
  just past the fog's end on every tier (the original: fog done by 340 m, far plane 400 m): the phone's chase view
  cut the world at 240 m with the fog half done, so the bare background showed white past it (the white void). The
  Kenney hill rings past each map's edge (6.6.2) are gone: the original shows the open sea there (the City, Low Key,
  Test Lake) and Northridge's mountains and valley fog.
- Phone budget (`bench:ci`, phone tier, every scenario's peak): WebGPU 108 draws / 257k triangles, WebGL 2
  116 draws / 275k (6.10.0: ~115 / 267k; budget 165 / 310k); 0 pipelines compiled after the warm-up.
- Still different: the port has no sea to swim or sink in (a car driven off the shore or a bridge drives on the
  water); a closed road's end (Northridge's north road) has no jersey barriers; the buoys don't bob; Low Key's and
  Northridge's other curved roads still carry traffic on straight chords (only the causeways follow their curve);
  police don't come in off the bridge behind a wanted arrival; the port's own night scene (road, sea) is brighter than
  the original's on phone.
- Tests: `tests/curbsideEdge.test.ts` (the City's land and sea field, the buoys, the bridges' chains on the drawn
  road, every map's linked roads, the arrival and the cut against the original run headlessly
  (`tests/fixtures/curbsideEdge1to1.json`), the mist's ramp, a crossing from the City to Low Key end to end through the
  hand-off, the mist turning a busy player back, bad hand-offs).

### Curbside fixes
- First person: a gunshot's tracer starts at the view model's barrel (`CurbsideWeapons.tracerStart`), not at the eye. From the eye the additive tracer ran down the view axis through the near plane and showed as a pale wedge in the middle of the screen (root cause found by the Quadro P1000 re-test of 6.10.0). Test: `tests/fpTracerStart6101.test.ts`.
- Changing the graphics tier from the HUD pills shows "Applying graphics settings…" at once, then rebuilds the effects layer, ragdoll caps, load-sized pools and shadow map one step per painted frame before the pipeline's background apply (`applyTier` is async; `curbsideDemo.tierStepMs` keeps each step's time: 3.5–3.8 ms in total on a Quadro P1000).

### Engine: time-sliced prewarm record frames (the tier-change freeze)
- A Quadro P1000 trace of High → Phone (`ext/tier-freeze-trace`) found the freeze inside `GamePipeline`'s record frames: each built every object it reached synchronously, so the first one built the whole post chain, the shadow passes and a share of the materials in one 7.1 s (WebGPU) / 8.6 s (WebGL 2) task, with 2.4–4.1 s tasks after it. `recordFrame` now takes a budget (`RECORD_SLICE_MS`, 40 ms): past it, the frame skips its remaining objects and is recorded again after a yield (prepared objects are cache hits, so each slice builds the next ones; at least one object per slice). `prewarm()` and the background apply (`setQualityAsync`, `applySettingsAsync`) record each batch until a slice gets through. The same pipelines are compiled (bench:ci: 0 compiles after warm-up); single native calls inside one object (a 2.7 s `writeBuffer`, WebGL's `getProgramParameter`) are not split.

### Quadro P1000 real-GPU re-test (`6.10.0`)
- Added `REPORT.md` and `docs/gpu-retest-6100/*.png` measuring `6.9.0` effects (`CurbsideFx` explosions, 3-car chain,
  burning night wreck, grenade among 16 people, and active ragdoll CPU cost at per-tier caps), `6.10.0` map fidelity
  across all 4 maps × chase/hood/1P at `phone` tier (all ~60 fps, peak 101 draws / 207k tris), the first-person firing
  pale-wedge root cause (`examples/curbside-city/weapons.ts:420, 676–679, 1064`), and High → Phone HUD pill click
  blocking (`3.2–3.7 s` synchronous work in `applyTier` before `setQualityAsync` yields).

### Curbside map leftovers (1:1 standalone island modules, Task 22)
- **`examples/curbside-city/island/powerLines.ts`:** 1:1 port of Original Curbside's `world/islandPower.ts` +
  `render/island/powerLines.ts` (`placePowerLines`, `planMapPowerLines`, `createPowerLines`: 1 static catenary ribbon
  mesh, 1 draw per map, `0` draws on `city`).
- **`examples/curbside-city/island/islandClutter.ts`:** 1:1 port of Original Curbside's `world/islandClutter.ts`
  (`clutterIsland`, `planMapClutter`, `filterClutterForTier`: junction stop/street signs, mailboxes, shrubs/hibiscus,
  yard ornaments, kayaks/surfboards/coolers, roadside verges, and yard junk).
- **`examples/curbside-city/island/signalGlows.ts`:** 1:1 port of Original Curbside's `world/graphSignals.ts` +
  `render/island/signalGlows.ts` (`GraphSignals`, `signalHead`, `createSignalGlows`: glowing red/amber/green lenses,
  overhead discs, and night road pools emitted into `GlowSprites` at `0` extra draws).
- **1:1 fixtures, preview, screenshots & wiring:** pinned all 3 modules across all 4 shipped maps (`12/12` tests in
  `tests/mapLeftovers1to1.test.ts` against `tests/fixtures/curbsideMapLeftovers1to1.json`), added standalone preview
  `examples/map-leftovers/`, side-by-side comparison screenshots in `docs/map-leftovers/`, and exact wiring/budget
  notes in `docs/archive/curbside/WIRING_TASK22_MAP_LEFTOVERS.md`.

### Documentation refresh (`6.10.0`) and compiled snippet tests (Task 23)
- **Updated `docs/GUIDE.md` (`v6.10.0`) and `docs/ARCHITECTURE.md`:** documented active ragdolls and
  `RagdollBudgetPool` (`RAGDOLL_ACTIVE_LIMIT`), `EffectsSystem` late layer + `CurbsideFx` (KTX2 SFX Lab flipbooks
  and procedural sky-lit smoke), the 1:1 island builders (`islandPaving`, `islandBuildings`, `islandGround`, `forest`,
  `relief`), and `MapCityBuilder` skip options + `PropInstancer` `modelPaints`.
- **Compiled snippets (`tests/docs/release6100.ts`):** added typechecked code samples for all four areas and wired
  `snippetActiveRagdollBudget` into `tests/docsSnippets.test.ts`.

## 6.10.0

### Test setup
- `vitest.config.ts` resolves `fresnel-engine` and `fresnel-engine/webgpu` to `src/` (as `tsconfig.examples.json` does), so the docs snippet tests pass on a fresh checkout before any build.

### Map fidelity, take 2: the original's map builders ported 1:1 (`examples/curbside-city/island/`)
Side-by-side captures at eight spots showed the first pass hadn't matched: Low Key's houses were dark untextured boxes,
roads were the wrong width with no edge lines, the City had no road words, Northridge's farm was olive and its ski
slope bare. Each look is now the original's own builder, its geometry code copied and its GLSL written in TSL, pinned
to the original run headlessly (`tests/mapIslandLook1to1.test.ts`, `tests/fixtures/curbsideIslandLook1to1.json`).
- **Paving (`island/islandPaving.ts`, every map, one draw):** the original's road graph (`island/roadGraph.ts`,
  `crosswalks.ts`, `junctionShape.ts`) and its paving: curved road ribbons at their true widths with white edge lines,
  the double yellow, lane dashes, the boulevard's kerbed grass median, stop lines and zebra crossings where the
  original puts them, junction discs, 3 m sidewalks with the white kerb lip and rounded corners, car parks with white
  bays and concrete driveways; Northridge's highway shoulders, gravel and dirt tracks with grass crowns; the City's
  asphalt (patches, manholes, tar snakes, tyre wear), its lane arrows and pixel-font `STOP`/`BUS`/`SLOW`/`ONLY`/`XING`,
  district-coloured crossings and district paving on the sidewalks with the buildings' contact shadows. Bridges and
  overpasses (Test Lake's lake bridge) are drawn flat with their edge lines and concrete parapets.
- **Island buildings (`island/islandBuildings.ts`, 3 draws):** every unstyled lot as the original paints it: Key West
  houses (siding, corner boards, lattice, doors, shuttered windows, gable and hip roofs in tin or shingle, solar
  panels), shops with glass fronts and awnings, the PALM MOTEL's two floors, trailers, the police station and hospital,
  rooftop units, the piers' decks and posts, the shop signs; Northridge's mountain town look (logs, stone chimneys,
  porches, false fronts). The old cottages read the lots' wall and roof indices as colours, hence the dark boxes.
- **Ground (`island/islandGround.ts`, `islandField.ts`, 1 draw):** the original's field-driven ground on Low Key,
  Northridge and Test Lake: grass, the beach, the swash and foam, the sea and the lake with caustics and sun glitter,
  and the country's grounds (forest floor, woods, meadow, gravel, packed dirt, lawns round the homes, verges). Replaces
  the dithered sand mesh, the sea plane's dark wedge and the olive land texture.
- **The City's grounds (`island/cityGround.ts`):** yards, parks, plazas and car parks (white bays) as `cityLotGlsl.ts`.
- **Models (`island/islandModels.ts`, `island/forest.ts`):** the moored boats (island.glb), the lighthouse, firehouse,
  police sign and the signal heads over every signalled lane (props.glb); Northridge's forest (stands, singles,
  aspens, undergrowth, logs, rocks: the original's scatter) and the mountains' foot (cliff faces, talus, crags) from
  forest.glb, drawn near the player. The props' GLB models are drawn in their own paints at their map scale and, like
  the rest of the world, without the sky's environment light (the barn's red and tin roof, the lodge's cedar).
- **Removed:** the builder's own roads, pads, piers, slip slabs and boats, the invented City markings and Northridge's
  cone trees (`MapCityBuilder` `skipPaving`, `skipWaterfront`, `skipGround`, `skipCityZones`; `PropInstancer`
  `modelPaints`). Golden snapshots `mapCity`, `mapLowkey` and `mapNorthridge` re-captured: those meshes are gone.

### Map fidelity: Low Key, Northridge, Test Lake, The City & engine water (`ext/map-fidelity`)
- **Engine water integration (`examples/curbside-city/islandShore.ts`, `examples/curbside-city/mapWater.ts`):**
  - Low Key beach & sea upgraded with Crest Gerstner wave cascades (`DEFAULT_OCEAN_CASCADES`, tier-scaled), animated 7.0 s
    shoreline swash, lace foam, 13 m shallow breakers, sun glints, shallows caustics (`high`/`ultra`), and rain ripples
    (`rainRippleSlope`), preserving Original Curbside's turquoise day / dark night water colours (`0` extra draws).
  - Test Lake's central `water` polygon (previously skipped) now renders animated engine lake water clipped to the polygon
    with shore-distance wave damping, sandy-bed Beer-Lambert depth absorption, shallows caustics, shore foam, sun glints,
    and rain ripples (`1` draw).
- **Low Key (`examples/curbside-city/lowKeyBuilder.ts`, `src/world/cityMap.ts`):** Curved `edge.via` road tessellation
  (fixing the `(165, -65)` streetlamp-in-lane and `(81, 83)` ramp-on-node defects), white concrete sidewalks & kerbs,
  200 Key West cottages (pastel walls, crawl-space lattice, siding, 55% louvred shutters, gable & 45% hipped roofs, 22%
  solar panels), all 23 Low Key neon sign palettes, 6 marina boat slips (`map.slips`), and `USED CARS` parking-lot
  bunting (`5` batched draws total).
- **Northridge (`src/world/mountainRelief.ts`, `src/world/propInstancer.ts`):** Multi-GLB `upgradeFromGlb()` loads
  `forest.glb` alongside `props.glb` to render all 46 rural/mountain prop kinds (`sawmill`, `barn`, `silo`, `ski_lodge`,
  `covered_bridge`, `wigwam_burner`, etc.); 1:1 3D mountain relief built from all 29 `mountain` polygons in `1` draw
  (treeline conifer canopy, 3 m rock contour ledges, scree foot bank, snowline; 16 m cell step on phone).
- **The City (`src/world/pixelFont.ts`, `examples/curbside-city/cityNeon.ts`, `examples/curbside-city/curbsideWorld.ts`, `src/world/urbanTextures.ts`):**
  1:1 5×7 pixel font for shop awnings and road-surface `BUS`/`STOP`/`SLOW`/`ONLY`/`XING` legends, multi-direction turn
  arrows, TSL roof surface detail (tar, gravel, metal+skylights, garden beds, membrane seams+walkways, helipad, civic
  cross/band, Arts murals, Downtown logos), daytime 4-design painted billboards, and large `8×8` window proportions.
- **7.0 split & 6.7.1 leftovers:** Broke the 4th and final import cycle (`world/cityMap.ts ↔ world/propInstancer.ts` via
  `src/world/mapTypes.ts`); routed HUD tier pills through `pipeline.setQualityAsync()` (no 3 s Phone pill stall); fixed
  night dark ground-floor window stipple (`src/world/worldLight.ts` wall-plane quantization + `cellsPerTile = 8`).
- **Tests & docs:** Added `tests/fixtures/curbsideMapFidelity1to1.json`, `tests/mapFidelity1to1.test.ts` (5 tests),
  re-captured `mapLowkey` golden snapshot, and wrote `docs/MAP_FIDELITY.md` (with building-height audit & screenshots).

## 6.9.0

### Curbside: active ragdolls, new explosions, fire and smoke
The three finished engine pieces below (`ext/active-ragdoll`, `ext/vfx-explosions`, `ext/sfxlab-spike`) are now in
the game. Only how things look and fall changed: damage, the 6.3.0 fuse (4.44 s from catching fire to the blast),
the chain, the knockables and breaches, the scorch decals and the analytic blast and fire lights on the walls are as
they were.
- **Effects** (`examples/curbside-city/curbsideFx.ts`): the engine's `EffectsSystem` in the post chain's late layer
  (`GamePipeline.setLateLayer`: drawn after TAA and motion blur, so nothing smears or ghosts; composited in HDR before
  bloom and the AgX grade), with the SFX Lab hybrid the spike recommended:
  - baked flipbooks for the hot parts: a car going up is the `flashover` fireball, a quick `airburst` flash and a
    `spiral-flare` spark burst; grenades, rockets, charges and the helicopter the same at their blast's size; burning
    cars, wrecks and molotov pools the looping `inferno` flames (following the car, burning up and down with the
    original's fire rate, dying with the wreck's 6 s); muzzle flashes the `catalyst-flare` burst in under 80 ms, sized
    down near the eye (first person: at the view model's barrel). The spark and flash bakes are cyan and green, so they
    play as brightness tinted hot (`SfxFlipbookSpec.mono`);
  - the procedural, sky-lit smoke (`smoke.ts`) for everything that rises: the explosion's soot and column, a damaged
    car's grey smoke from 60 %, the black smoke of a fire at the original's rates (`damageFxRates`), smoke grenades,
    rocket trails and backblast; plus the procedural sparks, debris scraps, embers and (high, ultra) heat haze;
  - replaced: `carDamage.ts`'s explosion bursts, smoke / flame / ember emitters and dark chunks, `weapons.ts`'s blast
    bursts, debris chunks and ring mesh, muzzle and enemy-muzzle bursts, bullet-on-car sparks, molotov flames, smoke
    grenade puffs and rocket smoke, the helicopter's explosion. Kept: the `debris.glb` car parts, the scorches, the
    lights. The `ParticleSystem` stays for what isn't fire or smoke (tyre smoke, dust, nitro, hit sparks on people).
  - brightness through the grade (`CURBSIDE_FLIPBOOK_LOOK`): cores above the day bloom threshold (2.9) on high and
    ultra, rolled off warm by AgX on every tier.
  - atlases: 128 px cells on phone, low and medium, 256 px on high and ultra; GPU-compressed KTX2 (Basis ETC1S with
    mips, transcoded to BC7 / ASTC / ETC2 by three's `KTX2Loader` and the Render Lab's transcoder; WebP fallback),
    loaded behind the loading screen before the prewarm, which draws them (`SfxFlipbookLayer.loadAtlases`'s `ktx2`
    option; `scripts/encode-sfx-ktx2.mjs`). Five atlases (Curbside doesn't use the smoke bake): GPU memory
    about 7 MB on phone / low / medium and 28 MB on high / ultra (1 byte a texel with mips),
    against 28 / 112 MB as RGBA8 WebP; download 1.5 MB / 4.8 MB.
  - one effects layer per tier, rebuilt with the tier (its budget and atlases) before the tier change's prewarm.
- **Ragdolls** (`examples/curbside-city/pedRagdolls.ts`): pedestrians knocked down (by a car, a blast, a KO punch or
  shot, the horn, the taser) go down on the active ragdoll, posed onto their own GPU-skinned crowd body (new
  `CharacterModel.followRig` / `cloneRig`), as the player already does: bracing with the hands, the head tucked, a
  shot whipping the shoulder it struck, weakened by the hit and recovering. The crowd sim keeps their gameplay (how
  long they're down, where, when they get up); just before they stand, the body is handed back to the clips where the
  ragdoll left it, blending from its pose into lying and getting up. The budget is the engine's `RagdollBudgetPool`
  (`RAGDOLL_ACTIVE_LIMIT`: phone 2, low 3, medium 4, high 6, ultra 8) shared with the player, who always comes first;
  past it the simple ragdoll (as many again), then the clip fall as before; a body at rest stops simulating.
  The player's knockdowns keep 6.6.1's timing and 4 s watchdog, and the 6.7.2 arrest still kneels.
  CPU, a grenade among 16 people (this 4-core box, SwiftShader rendering): the ragdoll step alone (node, no rendering) is 0.071 ms per active and 0.048 ms
  per simple ragdoll per 60 Hz step, so a full phone budget (the player, one active, two simple) is about 0.24 ms a
  frame and high (6 + 6) about 0.7 ms; in the page under SwiftShader (the renderer competing for the cores), 5.4 ms a
  frame on phone (4 ragdolls, 16 people down) and 9.2 ms on high (12 ragdolls), the first frame of the blast 28 / 32 ms.
- Engine: `SfxFlipbookLayer` `move`, `setAlpha`, `isPlaying`, per-spawn frame ranges, `kinds`, KTX2 atlases, per-kind
  `nearFade`, `mono` / `defaultTint`; `ExplosionOptions.core` (leave the flash, fireball and ring to flipbooks);
  `FireOptions.flames` / `smoke`.
- Phone budget (`bench:ci`, peak over the phone scenarios): WebGPU 121 draws (combat) and 247k triangles (fpboom), WebGL 2 121
  draws and 251k triangles (fpboom; 6.8.0: 118 and about 248k): an explosion adds the late pass and up to four
  flipbook draws and the 6.8.0 particle pools, debris chunks and ring meshes it replaces no longer draw. No pipeline or
  node-material builds after warm-up on any scenario, high included (`benchmark clean`).
- Tests: `tests/curbsideFxRagdoll690.test.ts` (effects per game event, the cap per tier, knockdown timing, the arrest).
- Before / after (6.8.0 left, 6.9.0 right; high tier, SwiftShader, 1280×720 at device scale 2, the game stepped on a
  fixed 1/30 s clock): `docs/curbside-690/` (a car explosion, a chain, a burning wreck at night, smoke by day and at
  dusk, first-person muzzle flashes, a pedestrian hit by a car, the player blown off their feet).

### Active ragdolls on the 18-bone humanoid (`ext/active-ragdoll`)
- Ported **`ActiveRagdollController`** (`src/physics/activeRagdoll.ts`, exported from `src/index.ts`) onto 6.7.0's
  18-bone humanoid skeleton (`src/assets/humanoid/rig.ts` `RAGDOLL_JOINT` / `HUMANOID_RAGDOLL`):
  - Soft spring-damper hinge & cone joint limits with fast cosine early-out (falls back to `applyHinges()` in
    `'simple'` crowd mode).
  - NASA Neutral Body Posture (NBP) resting muscle tension, active PD muscle drives (`'active'`, `'bracing'`,
    `'animated'`, `'limp'`, `'simple'`), rotational impact whip, localized skeleton-graph impulse cascade,
    impact-based muscle weakening & joint looseness recovery, self-preservation bracing/head-tuck/airborne
    reactions, and non-adjacent self-collision separation.
  - Added torso roll (`seg.side`) and terminal-bone twist on `head` (tuck/yaw/roll), `handL`/`handR` (pronation &
    fall-bracing wrist dorsiflexion), and `footL`/`footR` (ankle splay, plantarflexion & ground relaxation) in
    `CharacterActor.poseHumanoidFromRagdoll()`, while preserving `RAGDOLL_REST_HEIGHT`, ground clearance lift, and
    Curbside's knockdown timing / 4 s watchdog.
  - Added **`RagdollBudgetPool`** and **`RAGDOLL_ACTIVE_LIMIT`** (`phone: 2`, `low: 3`, `medium: 4`, `high: 6`,
    `ultra: 8`) so crowd ragdolls stay within mobile CPU budgets.
- Wired live ragdoll mode cycling and localized shoulder-hit showcase controls into `examples/alpine-sandbox/main.ts`.
- Added unit, humanoid-twist, knockdown-compatibility, budget-pool, and per-step timing tests in
  `tests/activeRagdoll.test.ts`.

### SFX Lab trial (`ext/sfxlab-spike`)
- **Option A — Baked flipbook playback (`src/vfx/sfxFlipbook.ts`)**: `SfxFlipbookLayer` integrates into
  `EffectsSystem`'s post-TAA `LateLayer` with 1 pooled `InstancedMesh` per atlas kind (0 draws idle, +1–3 draws
  active), per-instance temporal frame blending, soft-particle depth fade against `LateLayer.sceneDepth`,
  premultiplied HDR output, and automatic tier atlas selection (`128px` on phone/low/medium, `256px` on high/ultra).
  Reproducible bake script `scripts/bake-sfx-flipbooks.mjs` packs 6 8×8 WebP atlases (`explosion`/`flashover`,
  `burning`/`inferno`, `smoke`/`wildfire-wall`, `sparks`/`spiral-flare`, `shockwave`/`airburst`,
  `muzzle`/`catalyst-flare`) with MIT attribution in `examples/public/assets/vfx/sfxlab/LICENSE` and `ASSETS_CREDITS.md`.
- **Option B — Bounded TSL volumetric hero (`src/vfx/sfxVolumetric.ts`)**: `SfxVolumetricHero` ports `flashover`'s
  `plume()` to Three.js TSL on a `BackSide` proxy box occluded against `LateLayer.sceneDepth`, driven by the exact
  64³ R8 xorshift32 noise `Data3DTexture` (`0x12ce_45d7`). Compiles on both WebGPU and WebGL 2.
- **3-way comparison page (`examples/vfx-sfxlab/`)** (registered in `vite.config.ts` and `scripts/smoke.mjs`):
  side-by-side car explosion, burning wreck, and smoke column comparing Legacy Curbside, Procedural `EffectsSystem`,
  and SFX Lab flipbooks (+ Option B volumetric hero on High/Ultra).
- **Evaluation report (`docs/archive/engine/SFXLAB_SPIKE.md`)**: 15-candidate survey + contact sheet, licence audit, Quadro P1000
  uncapped GPU measurements for Option A (1 & 10 simultaneous effects across tiers) and Option B (10%/30%/60% screen
  coverage + Rust PNG parity comparison), 6.9.0 recommendation, and Curbside integration note.
- Tests: `tests/sfxLabSpike.test.ts` (6 tests) + `tests/assetCredits.test.ts` + `tests/dependencyRules.test.ts`.

### Explosions, fire and smoke (`EffectsSystem`)
- **`src/vfx/effects.ts` `EffectsSystem`** with **`explosions.ts`**, **`fire.ts`**, **`smoke.ts`** and
  **`fxParticles.ts`**: engine effects any game can use, in **one instanced draw** whatever is burning. An explosion
  is a flash and a light pulse, an expanding fireball of noise-eroded, temperature-ramped billows cooling to soot, a
  dust shock ring with a hot rim, velocity-stretched sparks and debris scraps that bounce and settle (the big ones
  trailing smoke), embers, a scorch, and a smoke column that rises and drifts with the wind for ~12 s. Back-to-back
  blasts share the budget. A fire (`fires.start/move/setIntensity/stop`, pooled handles) has licking flames, embers,
  black smoke glowing from below, a flickering light and heat haze; in rain it burns lower, steams and drops no
  embers. Smoke is soft (soft particles against scene depth, no quad edges), lit by the sun / moon and sky
  (`setLighting(sky.sunDir, sky.sunColor, sky.skyZenith, sky.night)`), and carried by the wind.
- **The post chain's late layer** (`src/webgpu/post/lateLayer.ts`, `GamePipeline.setLateLayer`): a scene drawn after
  TAA / TAAU and motion blur and composited premultiplied in HDR before DoF, bloom and tone mapping. It writes no
  velocity and never enters the TAA history (nothing smears or ghosts), may render at reduced resolution, skips itself
  when idle, and compiles in `prewarm` (it makes its meshes drawable in the prewarm frames).
- **Proper blending**: premultiplied "over" through custom blending (One, OneMinusSrcAlpha). Additive light and
  occluding smoke share one draw, sorted back to front. No dithering, alpha hashing or alpha test.
- **Per tier** (`EFFECTS_TIERS`): pool 384 → 2400, spawn density, late-pass resolution 0.5 (phone) → 1, a second noise
  lookup from medium, heat haze on high / ultra. Measured on a P1000 (WebGPU and WebGL 2): **+1 draw while active on
  every tier, 0 idle**; on high and ultra the haze's scene-colour copy is +1 every frame.
- Lights and decals go through sinks (`FxLightSink`, `FxDecalSink`): `FxPointLights` (a fixed pool of point lights,
  so the scene's light count never changes) and `decalSinkFrom(decalSystem)`; Curbside would map them to its analytic
  flashes.
- **`examples/vfx-showcase/`** (in the hub and the smoke test): car explosion, chain, burning wreck, fire in rain at
  night (keys 1–4), `?legacy=1` for Curbside's current explosion. Not wired into Curbside:
  `docs/VFX_EXPLOSIONS_INTEGRATION.md` lists the calls that would replace its effects, with before / after shots.
- Tests: `tests/vfxEffects.test.ts` (11).
- Also: the humanoid GLB writer rounds its colour factors, as on `ext/audit-review` (the people assets rebuild
  byte-identically on Node 24).

### Quadro P1000 Real-GPU Re-Test of `6.8.0` & `ext/map-fidelity` (`ext/gpu-retest-680`)
- Added **`REPORT.md`** and comparison screenshots under **`docs/gpu-retest-680/`** benchmarking `6.8.0` (`ffbdfec`)
  and `ext/map-fidelity` (`46df8fa`) on NVIDIA Quadro P1000:
  - Look parity cost on City High/Ultra (WebGPU & WebGL 2) + isolated bloom (`~0.3–0.4 ms`) and `NeonReflectRenderer`
    (`< 0.2 ms`) toggle costs — zero FPS regression vs `6.7.1`.
  - All 4 maps × 3 views (Chase, Hood, 1P) on Phone tier well under `< 165 draws / < 310k tris` at 59–62 fps.
  - New Low Key & Test Lake engine water at `56.8–60.6 fps` (`+0` to `+3` draws, `0.0 ms` regression).
  - Verified night ground-floor window stipple eliminated in `ext/map-fidelity` and HUD Phone pill shows `"Applying graphics settings…"` badge (with follow-up note to defer `applyLoadSizes` after the badge paints).

### Phase 6 (more): street-lamp wet-road streaks, ground steam vents, and `WaterDisturbers`
- **Street-lamp pools & wet-road streaks (`src/world/lampStreaks.ts`, `kit:urban`).** 1:1 port of Original Curbside's
  `world/lampField.ts`, `ubLampTerm` analytic sodium pool, and `pGlint` asymmetric wet-road streak (`3.6 m` toward
  camera, `1.3 m` away, `0.4 m` across), plus a prewarmed 1-draw `LampStreakOverlay` (0 draws by day). Pinned to
  `1e-9` against `tests/fixtures/curbsidePhase6More1to1.json`.
- **Ground steam vents (`src/world/steamVents.ts`, `kit:urban`).** 1:1 port of Original Curbside's deterministic
  `planSteamVents` (118 manhole sites on the 16×16 road lattice), night-only emission (`night >= 0.1`, `0.18 s`), and
  district-tinted wisps in a prewarmed 1-draw `SteamVentRenderer`.
- **Multi-body `WaterDisturbers` (`src/webgpu/water/disturbers.ts`, `core`).** Volume-conserving sphere displacement
  (adapted from `github.com/jeantimex/webgpu-water`, MIT, `Copyright (c) 2026 Su`) + 2D wave/foam simulation on
  `WakeField` (`water.ts`) and `OceanWakeSource` (`ocean.ts`), with tier body caps (`phone: 4` .. `ultra: 24`),
  `onSplash` entry/wake hooks, and full WebGPU + WebGL 2 support.
- **Showcase & wiring.** Added standalone `examples/phase6-more/` (registered in `vite.config.ts` and `scripts/smoke.mjs`)
  and `docs/archive/curbside/WIRING_TASK19_PHASE6_MORE.md` (including the audit confirming Original Curbside has no screen/windshield
  rain pass).

### Documentation refresh (6.1–6.8) and compiled snippet tests
- **Updated `docs/GUIDE.md` (`v6.8.0`) and `docs/ARCHITECTURE.md`:** documented all 6.1–6.8 systems (18-bone humanoid
  rig & people LODs, active ragdoll roadmap, `EffectsSystem` & SFX Lab flipbooks roadmap, AgX grade + `toneMapNode` +
  threshold bloom, neon reflections, water systems & map water, input steer shaping / handling tuning / 1P & chase
  camera, UI kit & HUD screens, story state machines, `applySettingsAsync`, tier-sized pools, `ASSETS_CREDITS.md`
  rules, and `bench:ci` budgets / scenario authoring), tagged `core` vs `kit` per `docs/SPLIT_7_0.md`.
- **Compiled docs snippets (`tests/docs/*.ts` + `tests/docsSnippets.test.ts`):** extracted every new code sample into
  `tests/docs/{renderingAndLook,humanoidAndInput,uiAndStory,perfAndBench}.ts` and added `tests/docsSnippets.test.ts`
  to typecheck all snippets against `tsconfig.examples.json` and run the pure-logic samples in CI.

## 6.8.0

### Curbside look parity: the original's colour grade, bloom, neon reflections and neon trims
Next to the original, the port looked washed out and grey. Each difference was found by running the original (0.74.2)
beside it at the same spots, hours and camera (on foot, top-down and tilted), and is now the original's.
- **The grade.** The original tone-maps with its own AgX curve and "Curbside grade" (more saturation in the mids and
  highlights, less in the darks, violet shadows, rose highlights, a touch of pink), exposure from the sky keys (1.0 by
  day, 1.14 golden, 1.38 dusk and night) times its boost (rain −10%, snow −6%, a blast's flash). The port used three's
  stock AgX at 1.08 × the keys, then a Purkinje night shift, a lens vignette with grain, and a froxel/height post fog.
  Now `agxGradeNode` is the output pass's tone map on every tier, phone included (new `GamePipeline` option
  `toneMapNode`; other games keep their tone mapping), its numbers uniforms (prewarmed, nothing recompiles); one grade
  on every map (the original has no per-map look), exposure by the hour. The stages that graded over it are off for
  Curbside; fog is the original's linear `Fog` from the sky keys; its CSS vignette is back.
- **Bloom.** The original's energy bloom (soft threshold 2.9 → 0.82 and strength 0.28 → 0.62 from day to night,
  radius 1.15, knee 0.45, firefly cap 64, additive) on its desktop tier only: new `EnergyBloomNode` 'threshold' mode
  (`GamePipeline` `bloomThreshold`, `setBloomStrength` / `setBloomThreshold`), on high and ultra; medium, low and phone
  have none, as the original's phones (their glow is the additive halos). The port bloomed a threshold-free mix on
  every tier but low.
- **Light.** The original lights its world with the sun, the sky fill and a faint ambient (Lambert, no environment
  light; only the cars reflect the sky). The port filled every surface with its sky's environment light, which greyed
  the shade and the noon look: the world's materials now take none (the cars keep it), and the original's ambient is
  added. Roads are the original's asphalt (`srgb(0.30, 0.31, 0.33)`, twice the port's texture: new `MapCityBuilder`
  option `asphaltGain`).
- **The City's buildings** (`examples/curbside-city/cityPlan.ts`, a port of the original's per-building plan, pinned
  building by building to its output; drawn by `cityNeon.ts` in four draws, packed near the camera): wall paint with
  its ±3% lightness and white civic walls (the police station was navy); roofs in their own colours (tar, gravel,
  metal, garden, membrane, terracotta) inside a rim of the wall's paint, instead of a grey parapet slab; pitched roofs
  only where the original's are terracotta; shopfronts 4–7 m wide in the district's awning colours, striped and
  lettered (CAFE, VIDEO, RECORDS, BAKERY…), a neon tube along some with its coloured pool on the pavement; rooftop neon
  on 247 buildings (street-edge tubes, corner tubes, leaning signs, halos; steady, flickering, chasing, cycling,
  sweeping) in the districts' palettes. These replace the port's 5-colour full-perimeter trims, blade signs and
  one-awning-a-lot dressing (new `MapCityBuilder` options `styledLotDressing`, `lotWallColour`).
- **Neon on the road.** `NeonReflectRenderer` on every tier (one draw): each shop tube, roof tube and sign mirrored in
  the road as the camera sees it. On high and ultra, where the screen-space reflections run on wet roads, they carry
  the wet share, so the two never double up.
- **Low Key by day.** Sand only on land and the sea over the rest of the beach shape (the port drew the whole shape
  out over the water in paving tiles), dry and wet sand in the original's colours, the sea turquoise to deep blue by
  depth over a sandy bottom (`islandShore.ts`); with the light fixed, the pastel walls, grass and palm shadows read as
  the original's and the haze is gone. From the map audit (`ext/map-audit`, `docs/archive/curbside/MAP_AUDIT.md`): the island's flame
  trees are back (a third of the yard trees and every other boulevard-median palm, props.glb's `flame_tree`, the
  original's `islandDressing.ts` rule pinned to its output: 71 trees), where the port showed the map file's tree kinds
  only; sand is no longer stamped with the sidewalk's concrete tiles on any map; pads sit just over the ground (they
  floated 3 cm up), car parks in asphalt and driveways in the original's pale concrete.
- Phone budget (`bench:ci`, peak over the seven phone scenarios, WebGPU / WebGL): 118 / 118 draws and 241k / 254k
  triangles (6.7.1: about 300k in `fpboom`): no bloom passes on phone, as the original's phones, and the builder's
  parapets, trims and awnings on the City's lots replaced by four packed draws.
- Mean colour (sRGB) and luma, 1280×720, port before → after → original: City night (tilted) (48, 51, 65) 0.20 →
  (134, 124, 152) 0.50 → (146, 130, 145) 0.53; City dusk (56, 46, 63) 0.19 → (134, 94, 141) 0.42 → (148, 110, 156)
  0.48; City noon (98, 109, 124) 0.42 → (154, 143, 154) 0.57 → (157, 152, 164) 0.60; Low Key houses (122, 134, 125)
  0.51 → (182, 174, 148) 0.68 → (189, 185, 157) 0.72; Low Key street (96, 110, 118) 0.42 → (168, 157, 154) 0.63 →
  (171, 168, 162) 0.66; Low Key sea (125, 129, 129) 0.50 → (148, 204, 195) 0.75 →
  (158, 207, 202) 0.77.
- `src/webgpu/grade/agxGrade.ts` keeps the grade and its `default` / `neutral` presets (core); Curbside's per-hour
  numbers and bloom ramp live in `examples/curbside-city/curbsideLook.ts`; the standalone bloom moved to the look-grade
  showcase; `neonReflect.ts` is kit:urban. Tests: the grade wired per hour and map against the 1:1 reference, the
  plan's paint, roofs, shops and trims per building against the original, the bloom per tier.

### Curbside AgX colour grade, EnergyBloom & NeonReflect (`ext/look-grade`)
- Added **`src/webgpu/grade/agxGrade.ts`** (exported from `src/index.ts` and `fresnel-engine/webgpu`): standalone
  TSL custom AgX tone curve + 6-uniform colour grade (`exposure`, `darkSat`, `brightSat`, `pinkMids`, `contrast`,
  `shadowTint`, `highlightTint`), presets (now `default` and `neutral`; the time-of-day table is the sky keys'), and CPU reference evaluator verified `< 1e-9` against original Curbside GLSL.
- Added **`src/webgpu/grade/curbsideBloom.ts`** (now `examples/look-grade/curbsideBloom.ts`; the game blooms in the chain): standalone 6-mip 13-tap Karis-weighted CoD:AW energy-conserving
  bloom with `maxLuma = 64` firefly clamp, `knee = 0.45` soft threshold, 9-tap tent upsample, and 1:1 day→night
  threshold/strength ramp (`curbsideBloomForNight`).
- Added **`src/webgpu/grade/neonReflect.ts`**: standalone 1:1 mirror-projected wet-road neon reflection streak
  renderer (`NeonReflectRenderer`, `packNeonSources`, `glintOf`, `onGridRoad`, 1 additive instanced draw call).
- Added **`examples/curbside-city/lookData.ts`** (complete original district/shop/roof/island neon palette &
  geometry inventory + diff vs current Fresnel), side-by-side showcase **`examples/look-grade/`**, wiring note
  **`docs/archive/curbside/WIRING_TASK8_LOOK_GRADE.md`**, and 1:1 esbuild fixture tests **`tests/lookGrade1to1.test.ts`**.

### 7.0 Split Step 1 — Break Import Cycles & Shrink `core → kit` Debt (`ext/split-cycles`)
- **Broke 3 of 4 import cycles** (the 4th, `world/cityMap.ts ↔ world/propInstancer.ts`, is in off-limits `src/world/` city-builder files this round):
  1. `webgpu/tools/diagnostics.ts ↔ webgpu/tools/benchmark.ts`: extracted shared `BenchReport`/`BenchRow`/`BENCH_TARGETS`/baseline/formatter helpers into core leaf `src/webgpu/tools/benchTypes.ts` (re-exported by `benchmark.ts`).
  2. `webgpu/water/water.ts ↔ webgpu/water/boat.ts`: moved `WakeField` interface into `water.ts` (re-exported by `boat.ts`).
  3. `kit:urban ↔ kit:vehicles`: extracted vehicle PBR maps (`PbrTextureSet`, `createUrbanMetalPbrMaps`, `createCarDetailPbrMaps`) into `src/assets/carPbrMaps.ts` (`kit:vehicles`) so `assets/vehicleGlb.ts` no longer imports `world/urbanTextures.ts`.
- **Eliminated 9 of 16 `core → kit/game-specific` edges** (shrinking `KNOWN_CORE_VIOLATIONS` in `tests/dependencyRules.test.ts` from **16 → 7**):
  - Extracted `len2`, `wrapAngle`, `screenHeading`, `VehicleControls`, `VehicleKinematics` into `src/core/math2d.ts` (re-exported from `arcadeVehicle.ts` & `pointSteering.ts`), clearing 5 `input/*` edges.
  - Extracted `metamaterialPaintColor` & `retroreflectEmissive` into `src/webgpu/materials/opticalEffects.ts` (`core`), clearing `surfaceFx.ts → carShowcase.ts`.
  - Inlined `PAVILION` bounds in `gi.ts`, clearing `gi.ts → interior.ts`.
- **Public API proof:** Added `tests/publicApiStable.test.ts` verifying `src/index.ts` exports remain unchanged, and added cycle-regression assertions to `tests/dependencyRules.test.ts`.

### UI Kit Phase 2 — HUD & Game Screens (`ext/ui-screens`)
- **`src/ui/mapProjection.ts`** (core, exported from `src/index.ts`): 1:1 full-map pan/zoom/clamp math (`mapScaleLimits`, `mapOpenView`, `mapClampView`, `mapZoomView`, `mapPanView`, `mapZoomStep`, `mapToScreen`, `mapToWorld`) and circular radar projection (`projectRadarBlip`, `RADAR_LEGEND`).
- **`src/ui/hudScreens.ts`** (core, exported from `src/index.ts`): 1:1 `WantedHudModel`/`WantedHudWidget`, `ScoreHudWidget`, `RadioToastWidget`, `AreaCardWidget`, `MomentCardWidget`, `CharacterPickerScreen`, `HowToPlaySheet`, `EndRunOverlay` (WASTED/BUSTED), `JobCompleteCard`, `PerkPickerOverlay`, `StampBanner`, and `FullMapOverlay`.
- **Preview, Tests & Wiring**: Extended `examples/curbside-ui/` with all Phase 2 screens driven by Task 12 story/CRED state, added `tests/uiScreens1to1.test.ts` pinned against `tests/fixtures/curbsideUiScreens1to1.json` (`< 1e-9`), and wrote `docs/archive/curbside/WIRING_TASK13_UI_SCREENS.md`.

### Map Quality Audit — All 4 Curbside Maps (`ext/map-audit`)
- Added **`docs/archive/curbside/MAP_AUDIT.md`** and side-by-side Quadro P1000 comparison screenshots under **`docs/map-audit/`** auditing **Low Key** (most thorough), **Northridge**, **Test Lake**, and **The City** against Original Curbside: verified 100% byte-identical map JSONs, pinpointed exact `src/world/cityMap.ts` & `src/world/propInstancer.ts` root causes (tropical conifers, missing Low Key sidewalks/curbs/slips/bunting & boxy cottages, `sidewalkMaps` on sand, 47 unhandled Northridge landmark prop kinds & flat `y=0.01` mountains, dropped `water` surface on Test Lake), ranked by visibility with fix sizes.

### Quadro P1000 Real-GPU Re-Test of `6.7.1` (`ext/gpu-retest-671`)
- Added **`REPORT.md`** and screenshots under **`docs/gpu-retest-671/`** covering the `6.7.1` (`1f95bc6`) real-GPU re-test on NVIDIA Quadro P1000: full 4-map × 2-backend × 3-view Phone draw/tri matrix (24/24 under `< 165 draws / < 310k tris`), High → Phone tier switch (`122 → 62 cars`, `~242k tris`, 60 fps with zero 1 fps stall), WebGPU vs WebGL 2 High FPS (`47.7` vs `43.7 fps`), headlights at `19:48`/`22:00`, window shimmer/fringing, burning-car smoke, shadow stability, and Kenney Nature Kit edge backdrops.

### Engine UI Kit (Phase 1) & 1:1 Curbside UI Preview (`ext/ui-kit`)
- **`src/ui/domWrite.ts`, `src/ui/tap.ts`, `src/ui/menuNav.ts`, `src/ui/menuStack.ts`, `src/ui/settingsSheet.ts`, `src/ui/screens.ts`** (all exported from `src/index.ts`): reusable engine-generic UI kit with change-only DOM writers, multi-touch-safe `TapTracker`/`onTap`, spatial keyboard/gamepad `MenuNav` + `selectNearestNavIndex`, `MenuStack` + 2-tap `ConfirmArm` + `RotateOverlay`/`CountdownOverlay`, sanitized `SettingsStore<T>` + declarative 2-column `SettingsSheet`, and `TitleScreenShell`/`PauseOverlayShell`/`ToastBanner`/`SpeechBubbleOverlay`.
- **`examples/curbside-ui/`**: standalone 1:1 Curbside Title Screen (fresh / post-opening / post-`s2-noise` gating), Options screen (including the `HANDLING` slider group backed by a stub matching `examples/curbside-city/handlingSettings.ts`), Pause overlay (2-tap `RESTART`/`QUIT`), Toast, and world-projected Speech Bubbles.
- **Tests & Wiring**: Added `tests/uiKit1to1.test.ts` pinned against `tests/fixtures/curbsideUiKit1to1.json` and `docs/archive/curbside/WIRING_TASK10_UI_KIT.md`.

### Phase 6 Environment & World Effects (1:1 standalone engine modules)
- **`src/world/weatherCycle.ts`**: 1:1 port of Curbside's deterministic `WeatherCycle` state machine (`SNOW_SHARE = 0.35`, `firstDry`/`dry`/`wet`/`rampIn`/`rampOut`/`wetTime`/`dryRate`/`coverTime`/`meltRate`, `set`/`step`/`save`/`restore`) plus `rainSun`, `rainShadow`, `rainFill`, and `weatherExposureBoost`.
- **`src/world/puddles.ts`**: 1:1 wet road & puddle module with CPU reference (`cityGutterMask`, `evalPuddleMaskCpu`, `evalLagardeRippleCpu`, `tyreSprayRate`) and reusable TSL node (`createPuddleUniforms`, `puddleOverlayNode`) for fBm puddle darkening, Lagarde rain ripples, and Fresnel sky/lamp/sun specular.
- **`src/render/seeThrough.ts`**: 1:1 building & tree-canopy occlusion cutout (`SEE_THROUGH_STUB = 0.9`, `seeThroughRadius`, `canopyCutRadius`, `evalSeeThroughKCpu`, `bayerDiscardCpu`, `createSeeThroughUniforms`, `seeThroughAlphaNode` analytic 4×4 Bayer TSL node).
- **`src/world/worldEffects.ts`**: 1:1 world effects helpers (`fireworksLevel`, `searchlightHeading`, `sprinklerOn`, `sprinklerAngle`, `flyoverHours`, `FLYOVER_SPECS`, `STREET_MOOD`, `UMBRELLA_COLOURS`, `steamTintForDistrict`, `waterRippleFrame`).
- **Showcase, Tests & Wiring**: Added `examples/phase6-showcase/`, `tests/phase6Modules1to1.test.ts` pinned against `tests/fixtures/curbsidePhase6_1to1.json` (`< 1e-9` parity), and `docs/archive/curbside/WIRING_TASK9_PHASE6.md`.

## 6.7.2

### Fixed: phone menu scrolling, busted and wasted respawns, third-person camera orbit
- **The menu didn't scroll on phones.** The page blocks touch panning (`touch-action: none`, and
  `blockBrowserGestures` cancels every one-finger `touchmove` outside `[data-scroll]`), and the menu's scrolling box
  (`.pm-box`) wasn't marked `data-scroll`. It is now, with `touch-action: pan-y` (`tests/menuScroll672.test.ts`).
- **Busted (or wasted) in a car, you came back in the car.** `respawnRun` moved the player's car to the police or
  hospital steps and then toggled the player back into it. Now 1:1 with the original (`Player.arrest` / `respawn`,
  `releasePlayer`) over the story logic's `LifeCycleStateMachine` (`examples/curbside-city/lifeRespawn.ts`): BUSTED in
  a car, the police drag you out by the driver's door (the 6.6.1 road-rager haul) and hold you kneeling cuffed (the
  `Arrested` clip) for 3.5 s, nothing hurting you and the wanted level cleared; then the end screen; then you're
  released ON FOOT on the police station's steps. WASTED, you come back ON FOOT on the hospital's steps (the original
  starts a fresh run at the map's spawn; the port keeps the hospital). The car stays where you left it, as in the
  original. Every map's police and hospital places (the spawn on a map without them).
- **No camera orbit in the chase / third-person view on a phone.** It looks on first person's input now (6.6.1's
  `FirstPersonLook`): on foot a drag on the right half (left half left-handed), over the game or the aim pad, orbits,
  and you aim where the camera looks (crosshair; FIRE, RT / X or the mouse shoot; throws go along the view); in a
  vehicle a drag on the bare screen beside the pedals and buttons orbits; the mouse looks under pointer lock (a left
  drag without it); a pad's right stick orbits. Pitch is held within limits, and left alone 1.5 s while moving the
  view eases back behind (standing still it stays put). The top-down and tilt views keep the twin-stick aim as before.
  "First-Person Look Speed" is now "Camera Look Speed".

### Added: police siren screen edge, hurt vignette and edge flashes (1:1 original)
- Red and blue light at the screen's edges while wanted, faster and stronger with every star, at half strength while
  the police have lost sight of you in the search circle (original `ui/wanted.css` `.w-edge`; it replaces the port's
  own `#wanted-glow`). A red vignette flashes with each hit, thicker for a bigger one, with a heartbeat below 30 health
  (`#hurt`). Edge flashes at combo ×5 / ×10 and for a 3,500-point stunt (`FxOverlay.edgeFlash`). CSS overlays under
  the HUD and touch controls (`examples/curbside-city/hudEdges.ts`).

### Story, Progression, Save & WASTED/BUSTED State Machines (`ext/story-logic`)
- **`src/core/storyState.ts`** (core, exported from `src/index.ts`): pure `LifeCycleStateMachine` (3.0 s WASTED → hospital, 3.5 s BUSTED + vehicle pull-out → police station steps, post-opening safe-house load spawn), `ColdOpenMachine` (`2 s` chase wait, `6 s` crash / `10 s` fallback, `2★` + `openingDone`), and multi-arc `StoryJobDef` queue (`storyArcRings`, `nextStoryJobInArc`, `storyReplayJob`).
- **`examples/curbside-city/story/`**: 1:1 Curbside 25-job roster (`curbsideJobs.ts`: 12 Main + 13 Night Shift), CRED/perks + `$200` hospital bill + `$1,500` bust fine cap + `StoryBustMeter` (`curbsideProgression.ts`), `curbside.save` + `curbside.player` shared-wallet loader/migrator with corrupt backup (`curbsideSave.ts`), and 4-map spawn coordinates (`curbsideSpawns.ts`).
- **Tests & Wiring**: Added `tests/storyLogic1to1.test.ts` pinned against `tests/fixtures/curbsideStory1to1.json` and `docs/archive/curbside/WIRING_TASK12_STORY.md`.

## 6.7.1

### Fixed: people's detail level on phone, low and medium
- Near and far people now get their own mesh on every tier (`curbsideCharacterLod`), so only people within 14 m of
  the camera use the detailed 6.7.0 model. 6.7.0 kept these tiers to one draw a body, which made a whole body kind
  detailed while any one of it was close: in first person during chain explosions that peaked at 340k triangles on
  phone (budget 310k); now 300k, with the same 119-draw peak.

### Fixed: car steering feel
- **Measured first.** Original Curbside's `stepVehicle` and the port's, driven headless with the same inputs (step
  steer at 5, 15 and 25 m/s, a 100 ms key tap, a slalom, a handbrake slide and its catch; sedan, sports, van,
  compact, muscle): yaw rate, heading and position are identical to the bit (only the 6.6.1 long vehicles' rear axle
  differs, as approved), the specs match, the keys reach the car the same way (−1 / 0 / +1, read every 1/60 s step),
  the pad's radial deadzone is the original's 0.15, and render interpolation, the fixed step and body roll match. Now
  pinned against the original's own traces (`tests/fixtures/curbsideSteering1to1.json`).
- **The player's car felt twitchy on the keys** (1:1, so a documented departure). A key hands the car full lock at
  once, and the yaw rate chases it at `steerResponse` (10 / s): any press, however short, asks for the most the tyres
  give; a 100 ms tap at 20 m/s turned a saloon 4.7°, and at speed every press was a full 2 g corner with the
  understeer scrub on top. New **`SteerShaping`** (`src/input/steerShaping.ts`, opt-in on `ActionInput`, in sim time
  so the same at any frame rate): a held key ramps the wheel in (0.22 s to full lock) and back (0.1 s), turning the
  other way goes through the centre, and at speed the keys' lock eases off (65% at 30 m/s) unless the car is sliding
  or on the handbrake. A tap is now 1.7°; a held key still corners at the grip limit, with less scrub. The pad's stick
  gets a response curve (`|x|^1.5`). The front wheels show the shaped steer.
- **Traffic changed lanes abruptly** (a port difference: the original's lane drivers steer for a point ahead, so
  their lane changes are curves driven nose first). Lane followers chased a new lane offset at 3.8 / s: an overtake's
  5 m pull-out started at 19 m/s sideways and was done in under a second at any speed, the car crabbing up to 60° off
  its path. Now (`src/ai/laneShift.ts`) a minimum-jerk S-curve over 2 s at a crawl to 4 s at 20 m/s (never steeper
  than ~28°), re-planned smoothly on a change of mind; the nose follows the path (crab under 2°, peak sideways speed
  3–4 m/s, jerk bounded); a distracted driver's wander eases in and out; and a car indicates the way it's moving
  across for the length of the shift (a small departure: the original only indicates turns). On a dense City run the
  share of lane-following samples sliding sideways over 0.5 m/s fell from 0.74% to 0.06%; steering flip rate is
  unchanged (0.12 / car-s). The three traffic golden snapshots are re-captured for it.
- **The overhead camera sat a third further back than the original's** (`tilt` 0.16 in the port, 0.12 in the
  original), now the original's.
- **Settings → Handling** (Curbside): Steering Speed, Return to Centre, Steering at Speed, Tyre Grip, Camera Follow,
  Stick Response, with **Reset handling**; saved, applied live. The model is `examples/curbside-city/handlingSettings.ts`
  (apart from the panel, for the Options screen to come); the engine side is plain multipliers: `SteerShaping`,
  `HandlingTuning` / `tuneSpec` (grip; neutral returns the very same spec), `GameCameraRig.chaseFollowStiffness`
  (1 is the rig unchanged; other values swing exponentially) and the overhead rig's `followRate`. Every slider's
  "original" end is the 1:1 car. The First-Person Look Speed and Invert settings are now read back from the save too
  (6.6.1 saved but never loaded them).

### Fixed: real-GPU report — first-person draw budget, tier switching, headlights, window shimmer
An external tester's report (NVIDIA Quadro P1000, Chrome 153, 1280×720, on 6.5.1), each item checked again on 6.6.1.
- **Phone draw budget in the low views** (165 draws / 310k triangles a frame, every pass counted, `pipeline.stats`).
  Top-down stayed under it; first person, the hood view and the chase camera look along the streets to the horizon
  and drew what the top-down camera never sees: 14 ambient birds of 4–5 part draws each (up to 25 draws), 18 pickup
  crates of 5–9 part draws each anywhere in the 240 m far plane, the 4 Pay 'n' Spray bays and 4 payphones (20 single
  draws), the first-person gun's sun shadow (5 draws), every traffic archetype's batch whatever its distance (15–17
  draws), and three's second pass for transparent double-sided effects (glows, skid marks, pads: 5 draws). Now, on
  the phone tier's own view distance: traffic is drawn within 100 m and street props within 85 m (`TrafficSystem.setDrawRange`: the GLB batches
  pack the cars in range, an archetype with none costs no draw; every other tier its far plane), pickups within
  60 m, no view-model sun shadow; on every tier the birds are one instanced draw per kind (`bakeInstancedModel`), the
  bays and payphones instanced and packed to the instances in range, the flat effects single-pass
  (`forceSinglePass`). Peak draws on phone, headless, at the spawn looking all round (WebGPU / WebGL; first person,
  hood, chase): City 149 / 150, 150 / 150, 139 / 138 → 127 / 127, 124 / 123, 142 / 142; Low Key 170 / 170, 145 / 147,
  157 / 156 → 116 / 118, 108 / 108, 112 / 112; Northridge 141 / 143, 124 / 125, 114 / 115 → 110 / 111, 102 / 101,
  107 / 106; Test Lake 184 / 184, 114 / 114, 136 / 136 → 82 / 82, 75 / 74, 77 / 76 (before the single-pass effects,
  5 draws less again). The 6.6.1 smoke run's 163 draws (WebGPU, phone City) were the chase view after E, V, with
  these same per-object draws: 130 now. **Gate**: `bench:ci` runs four low-view scenarios on phone, both backends
  (`fpview`: first person looking all round at the spawn and at the map's edge; `hoodview`; `chaseview`; `fpboom`:
  rockets on 12 cars round the player) and `bench.mjs --draw-budget=165 --tri-budget=310000` fails a phone scenario
  over budget at any frame. Peaks there (City, WebGPU / WebGL): first person 117 / 117 draws, 263k / 277k
  triangles; hood 111 / 112, 263k / 273k; chase 113 / 113, 272k / 287k; explosions 118 / 116, 301k / 307k.
- **Switching tier in the menu didn't resize traffic** (High → Phone kept 122 City cars instead of 62: 148 draws /
  401k triangles against 127 / 249k for a phone load; the benchmark's phone rows read 400–480k). The load-sized pools
  are built for the biggest tier and sized to the current one at load and on every switch, both ways
  (`applyLoadSizes`, `examples/curbside-city/tierSizes.ts`): `TrafficSystem.setDensity` (moving and parked cars spread
  evenly over the pool put away, `away`, or brought back out of view 70–260 m off), `SidewalkCrowdSim.setDensity`
  (walkers put away are held off the world, `dormant`; let back, the off-screen recycling brings them in),
  `WeatherSystem.setDensity`, the blasts' effects share, and the phone tier's shadow casters (traffic, people, police,
  civic fleets). City top-down, High → Phone: 122 cars, 120 people, 394k triangles before; 62, 72 and 259k now (a
  phone load: 62, 72, 243k); and back to High, 122 and 120.
- **Headlights at dusk**: the original's lamps are on while a car has moved in the last 20 s (`LIGHTS_LINGER`, its
  stand-in for "parked cars stay dark"); with Fresnel's denser traffic (96 + 26 City cars to the original's 24) many
  cars wait in queues and jams longer than that and went dark with their drivers in them. `lampsOn(rec, charred,
  driven)`: on as the original's, and also whenever someone is at the wheel (lane traffic, the player); parked and
  burnt-out cars stay dark. Night is the original's keyframes (0.62 at 19:48, 1 from 22:00): `?hour=22` and `setTime`
  light the same. Midnight brighter than 22:00: the keys for 22:00 and 00:00 are identical in the original and the
  port (1:1, exposure 1.38); headless, 22:00 measured the brighter (phone 56 vs 49, high 62 vs 59, the living windows
  going out by midnight), so nothing changed there.
- **Building windows shimmered** (white streaks at the screen's sides, red/blue fringes): the facades' glossy panes,
  frames and bumps are finer than a pixel further off and along a street seen at a grazing angle, so their
  highlights flickered pixel to pixel; the lens's chromatic aberration (0.018: ~3 px of fringe at a 1280 px screen's
  sides, 8 px in its corners) turned them into coloured streaks. `footprintSpecularAaFeature` (`surfaceFx.ts`) on the
  window facades raises roughness with the pixel's footprint on the surface and a grazing view (nothing changes near
  and face-on); chromatic aberration a third of what it was (about 1 px at the sides; still stronger underwater). SSR
  already fades at the screen's edges and only runs on wet roads.
- **Smoke smeared and doubled what was behind it** under motion blur (High / Ultra, driving fast) and TAA (Ultra):
  MRT attachments default to no blending, so every smoke, spark and glow quad overwrote the velocity of the car
  behind it with its own, and motion blur dragged that car along the wrong motion. The scene pass's velocity now
  takes each material's blending, and `keepSceneVelocity` makes smoke, sparks, glows and rain write zero at zero
  alpha: what is behind them keeps its own motion. The look of the smoke is unchanged.
- **Shadows crawled while the camera moved**: the shadow box was snapped to texels, but the day cycle turned the sun
  (and so the light's basis) a little every frame, and the top-down fit's size flipped between 6 m steps as the lead
  camera hovered at a boundary (re-rasterising every shadow at another texel size). The key light now turns in
  `SHADOW_DIR_STEP` 0.2° steps, and the fit holds its size until the view outgrows it or shrinks two steps under it
  (`holdHalf`). A ground point's sub-texel shift per frame with the camera and the clock moving: top-down 0.39 → 0.11
  texel (and one box size flip instead of two), chase 0.14 → 0.08.
- **No fake skyline in the low views**: the City's ring of 96 box towers floating over the bay is gone. Past each
  map's edge, a landscape built from Kenney's Nature Kit (CC0; ten of its models under
  `assets/curbside/backdrop/kenney-nature/`, credited in the new `ASSETS_CREDITS.md`): rolling hills
  (`createHorizonBackdrop`, following the map's rounded rectangle, `edgeRadius`, about 100 m past it) dressed per
  map: green hills and treelines of oaks and round trees beyond the City's bay; snowy hills and frosted pines behind
  Northridge's mountains; sandstone cliffs at the waterline and palms on the slopes round Low Key's and Test Lake's
  sea (`examples/curbside-city/backdrop.ts`). The kit's flat materials become vertex colours through a per-map
  palette (`bakeKitPiece`), the pieces are scattered over the hills (`scatterOnRing`, seeded) and everything is
  baked into one mesh (`mergeBackdrop`): one draw, 75–95k triangles, no shadows, built before the load-time
  prewarm. The hills stay low and close (the height fog washes out anything low a few hundred metres off, which left
  a farther ring's trees floating over an invisible ground). Shown in first person, hood and chase on every tier but phone (its 240 m far plane never reaches it); not
  in the top-down views. `tests/assetCredits.test.ts` fails when a file under `examples/public/assets/` has no
  credits entry (pack and licence, or the script that generates it).
- **WebGL warnings** (`beginQuery: a query is already active`, ~91 per benchmark run): nothing in a game read the GPU
  timestamps, so three's WebGL pools filled up and reset themselves mid-pass, and a compute pass inside a render pass
  started a second query. `GamePipeline` no longer tracks timestamps by default (`renderer.trackTimestamp` opts in),
  and `guardTimerQueries` (`createGpuRenderer`, WebGL) lets one query run at a time.
- **WebGL warm-up marker**: the frame interval open at the warm-up mark (the GPU drain, the loading screen going
  away) counted as a 2–5 s hitch "after warm-up". `PerfProbe.markWarm` drops it, and `prewarm` sets the mark again
  after the first `settleFrames` (3) game frames.
- **Engine sound**: 1:1 with the original (`audio/carSound.ts`: the same five-speed gearbox, shift points and
  profiles; checked against the vehicle sim at full throttle). A sports car shifts at 0.7, 1.0, 1.5 and 2.8 s (each
  a ~100 Hz drop it climbs back within a quarter second) and spends the rest of its run to 42 m/s in fifth, 300 →
  407 Hz: what the tester heard. Unchanged.
- **Low Key: a palm through a parked truck**: the traffic system's own kerbside spots (along the long, wide roads,
  besides the map's) took no notice of the map's props: 16 on Low Key (2 palms, a tree, lamps, bins, hydrants,
  benches) and 2 on Northridge had something standing in the car. `TrafficSystem` `parkingBlocked`; Curbside leaves
  out any spot with a prop inside the car's box plus 0.45 m.
- Test hooks: `curbsideDemo.setCameraMode`, `setLook`, `camRig`, `blastNearestCars`, `mapEdge`.
- Tests: `tests/fixes662.test.ts` (tier-switch pool sizes both ways, the traffic draw range's packing, crowd and
  weather sizes, the timer-query guard against three's pool behaviour, the warm-up mark, the headlight schedule at
  19:48 / 22:00 / 00:00, the baked flock, the shadow fit's held size, the backdrop, the kerbside parking).

### Engine audit re-check: small fixes from the 6.1.0 review
- **`docs/archive/engine/ENGINE_REVIEW_STATUS.md`**: every finding of the 6.1.0 engine audit (branch `docs/6.1.0-engine-audit`)
  re-checked against 6.7.0. Each is marked fixed / still valid / no longer applies / disagree, with file:line
  evidence and a size, and the larger ones are listed as proposals.
- **`GamePipeline.render(dt, sun, extra)`: `extra` holds for one frame.** It was `Object.assign`ed onto the
  persistent frame, so an `underwater` or `fireIntensity` passed once stayed on every later frame. New
  `FrameOverrides` applies it and restores the previous values after the frame, without allocating.
- **Fewer per-frame allocations**: the cloud palette's 11 `Color`s per update are constants (`CLOUD_TINT`, same
  colours, pinned by a test); `holdShadows`, which runs every frame in the post pre-pass, pools its saved flags,
  and its light cache holds scenes weakly (a `WeakMap`), so a disposed scene can be collected; the volumetric sun
  depth pass, the VSM page bake, the wind's camera wake, the non-instanced tree pool's sort and `ClothSimulation`'s
  default wind reuse scratch.
- **`EngineLoop.timeScale`** (0 pauses the simulation while frames still render; 0.5 is slow motion). A `step()`
  before `start()` is now a zero-length first frame, not a clamped 100 ms one.
- **`BatchEPostDeps`: `terrainShadow` and `extraLights` are optional**, so a game can attach only GI or VSM pages. The
  shadow-shading pass is skipped when it would only multiply by 1.
- **Node / SSR**: the cloth, 3D fluid and tree systems no longer read `navigator` (they use `detectDevice()`).
  `safeArea` adds no listeners when imported (it re-measures when the window size changes; new
  `disposeSafeArea()`). New `Haptics.dispose()` removes the iOS switch, and new `clearUrbanTextureCache()` frees the
  procedural pixel cache.
- **Packaging**: `three` is a peer dependency only (`>=0.186.0`) and a dev dependency (`^0.186.1`), no longer also a
  dependency.
- **Reproducible people**: the humanoid GLB writer rounds its colour factors (to 1e-9). `**` differs by one ULP between
  V8 versions, so on Node 24.22 the committed 6.7.0 GLBs didn't match a rebuild (`tests/humanoid.test.ts`). The 9
  Curbside people are rebuilt.
- Tests: `tests/engineReview.test.ts` (14 tests, one `describe` per finding).

### WebGPU vs WebGL 2 on the high tier: investigation
- **Not reproduced on a Quadro P1000** (Chrome 153, 1280×720, headed on Xvfb). The high-tier `?bench` runs at 48.6–51.9
  fps on WebGPU and 45.8–52.7 on WebGL 2, and the city spawn view at 60 vs 53. The sun shadow pass is the largest cost
  on both. WebGPU's frame pacing is bimodal (p95 ≈ 32 ms at p50 16 ms), and after a settings change its post-chain
  rebuild stalls far longer than WebGL 2's. Data and open questions: `docs/WEBGPU_PERF_INVESTIGATION.md`. No
  rendering change.
- `?fresneldev` puts the `GamePipeline` on `globalThis.__fresnelPipeline` for automation;
  `scripts/gpu-perf.mjs` measures frame times on the real GPU, with settings toggles.
- Also: the humanoid GLB writer rounds its colour factors, as on `ext/audit-review`.

### WebGPU settings-change async prewarm & frame-pacing fixes (`ext/webgpu-stalls`)
- **`GamePipeline` (`src/webgpu/game/gamePipeline.ts`)**:
  - Post-chain rebuilds after initial `prewarm()` (e.g. switching quality tiers or toggling post settings) now
    prewarm their new pipelines asynchronously in batches behind a brief `"Applying graphics settings…"` state
    (`isApplying`, `whenReady()`, `setQualityAsync()`, `applySettingsAsync()`, `asyncApply`, `onApplyingChange`)
    instead of stalling live frames at ~1 fps for 5–14 s on synchronous shader/driver compilation.
  - Reset transient per-frame `PostFrame` overrides (`fireIntensity`, `smokeOn`, `underwater`) before applying
    `extra`, preventing one-off overrides from leaking onto subsequent frames.
- **`GameSky.invalidateEnvironment()` (`src/webgpu/game/gameSky.ts`)**:
  - Re-bakes into the existing `envRT` instead of disposing and replacing the texture, eliminating full-scene
    node-material rebuild storms on weather/environment invalidation.
- **Zero-GC cloud update (`src/webgpu/sky/clouds.ts`)**:
  - Hoisted 11 per-frame `new THREE.Color()` allocations in `CloudSystem.update()` to pre-allocated palette
    constants to reduce GC pressure and tighten p95/p99 frame pacing.

### 7.0 core / genre kits / games split design (`ext/split-design`)
- Added **`docs/SPLIT_7_0.md`**: classifies all 185 modules in `src/` into `core`, genre kits (`fresnel-engine/urban`,
  `/vehicles`, `/characters`, `/combat`, `/stylized`), or `game-specific` (Render Lab exhibits moving to
  `examples/render-lab/`), maps the import graph and 4 cycles to break, defines target `package.json` `exports` and
  `tsconfig.json` `paths`, and outlines a 6-step migration order plus user migration guide.
- Added **`tests/dependencyRules.test.ts`**: enforces that `core` never imports kits/game-specific modules and kits
  never import `examples/` or game-specific modules, starting with a tight, shrinking allow-list of the 16 existing
  pre-7.0 edges.
- Marked genre-specific sections in **`docs/GUIDE.md`** that will move to kits in 7.0.

### Curbside 1:1 UI & story port plan (`ext/ui-story-plan`)
- Added **`docs/archive/curbside/UI_STORY_PORT_PLAN.md`**: full read-only inventory of original Curbside's `src/ui/` (100 files,
  23,796 LOC) and story/progression state machine (`Title → Character Pick → Cold Open → Story Jobs → Saves →
  BUSTED / WASTED → Post-Opening Safe House`), mapping to existing `examples/curbside-city/` code, engine-generic
  UI kit vs Curbside-only split, `Settings → Handling` integration (`handlingSettings.ts`), and a 5-phase port
  roadmap with 1:1 headless esbuild test fixtures.

## 6.7.0

### Person model: full skeleton, new animations, distance LODs
- **People are people, not stick figures** (asked for once first person on foot and the hood view brought them up
  close; and the ragdoll needs the joints). **`src/assets/humanoid/`** (exported from `src/index.ts`): the engine's
  standard person. `rig.ts`: 18 bones — `root`, `hips`, `spine`, `chest`, `neck`, `head` and per side `upperArm`,
  `lowerArm`, `hand`, `thigh`, `shin`, `foot` — every one at rest with an identity rotation (poses are rotations in
  model axes), `gripR` / `gripL` attachment frames in the hands, `HUMANOID_UPPER_BONES`, and `HUMANOID_RAGDOLL`
  (which particles of the 17-joint ragdoll each bone follows: the joint set the active-ragdoll controller drives).
  `body.ts`: a stylised low-poly body on it — shaped pelvis, waist and ribcage, shoulders, a neck, a head with a jaw,
  nose, ears, eyes and brows, tapered upper arms and forearms, hands with a thumb, thighs, calves, shoes — in rigid
  segments, each capped with a dome centred on its joint so a bent knee or elbow stays closed. Rigid, not skinned:
  one bone per vertex keeps the crowd's vertex shader exactly as it was (no second bone fetch, no new pipeline) and
  the joint domes hide the seams at the bend angles people use. Clothing and silhouettes as options (waist, belly,
  coat, ankle coat on the legs, overalls, tool belt, hood, headphones, police uniform, backpack, ponytail, long hair,
  hair styles) and the crowd-variety parts (6 hair styles, 6 hats, 3 bags, sunglasses), same tags as before.
  `pose.ts`: `HumanoidPoser` (Euler keys, analytic two-bone IK for hands and feet with poles, targets in any bone's
  frame, rest-on-the-ground). `clips.ts`: the 24 standard clips with the original's names and lengths, authored per
  body with IK: Walk and Run solved per frame (heel strike, flat foot, toe-off; the planted foot moves back at
  exactly 1.6 / 5.5 m/s; hips as high as the legs reach; knees and elbows bend, arms swing against the legs), Ride
  with the hips at the seat (0.75 m) and knees bent, Arrested kneeling with hands on the head, Cower, Fall / Down
  (on the back, knees up), GetUp (sit up, squat over the feet, stand), aims that hold the gun level ahead in the hand.
  `glb.ts`: a Node-safe GLB writer; `avatar.ts`: `keepHumanoidLod`, `mergeRigidParts` (a body's visible parts as
  one skinned mesh per material).
- **Curbside's 9 people rebuilt without Blender**: `npm run build:people` (`scripts/build-people.ts`,
  `examples/curbside-city/peopleSpec.ts`) writes `player`, `player_f`, `ped_slim`, `ped_stocky`, `ped_coat`, `cop`,
  `vex`, `tuna`, `pike` byte-for-byte reproducibly, each keeping its identity from the original's generator
  (proportions, backpack, coat and long hair, cap, peaked cop cap, badge, short sleeves, duty belt and holster,
  ponytail, overalls and tool belt, hoodie and headphones, ankle coat and collar), its colour slots and the crowd
  looks. Game code is unchanged: same clip names, durations, `walkSpeed` / `runSpeed` and seat height.
- **Distance LODs** (`CharacterLodOptions`, `CharacterBodies({ lod })` / `setLod`, `flushAll(view, extra, eye)`): a
  humanoid GLB's `lod` 0 / 1 parts become a near and a far mesh per body (far: ~0.37× the triangles), sharing the
  material (one pipeline; the far mesh reads its rows after the near ones through a per-object uniform) and the data
  texture; both meshes allocated at full capacity and drawn by the prewarm. `split: false` keeps a body to one draw
  (everyone near while anyone of it is within `distance`, 10% hysteresis): Curbside phone / low / medium (14 m); high
  and ultra split per person (22 m). Without an eye (other games, tests) everyone is near, as before.
- **The player's model costs 6 draws, not 14**: Curbside folds the cloned body into one skinned mesh per material
  (`mergeRigidParts`) after picking its look, and keeps only the near LOD. In first person the body is still hidden
  (nothing to clip the camera).
- **Held weapons sit in the hand**: `CharacterBatch` / `CharacterModel.gripMatrix` and `CharacterActor.getHandMount`
  take the `gripR` frame on `handR` (legacy rigs: `armR` as before); the aim clips point it level ahead.
- **The ragdoll moves the whole skeleton** (`CharacterActor`): with a humanoid model each bone follows its particles
  (shortest turn from rest, no spurious twist), the body lifted so no joint is in the road; knees and elbows are
  hinges (`RAGDOLL_HINGES`: never fully straight, bending the right way), so a knocked-down body lies with bent knees
  and elbows; standing up, the limbs ease from where they lay into the clip. Knockdown timing (`knockdown.ts`)
  unchanged. Legacy models still tumble as one piece.
- Tests: `tests/humanoid.test.ts` (bone hierarchy and names, reproducible GLBs, every body's skeleton, LODs, slots
  and identity parts, the 24 clips and their durations, Walk / Run foot speed and knee bend, Ride hip height on every
  body, Arrested, the held weapon's grip on the hand, the ragdoll lying on the road with bent knees and getting up,
  LOD switching split and one-draw with hysteresis). Curbside on WebGPU, draws / triangles before → after: phone smoke run 163 / 253,662 →
  155 / 253,505; phone tilt view 129 / 250,310 → 119 / 241,417, chase on foot 163 / 254,816 → 154 / 254,499, first
  person 137 / 250,608 → 137 / 249,598; high tilt 320 / 885,572 → 294 / 879,993, chase 384 / 940,652 →
  377 / 970,128. GLB sizes ~300 KB a crowd body (was ~220 KB).

## 6.6.1

### Fixed: vehicle collisions, long-vehicle steering, AI driving, gunfire on cars
- **Vehicles passed through each other** (a pickup and a van inside a bus at a crosswalk). Lane-following traffic
  only kept a centre-to-centre gap to the car ahead in its lane (6 m, 4.2 m for a tailgater: inside a car, let alone
  a bus's 12 m) and nothing at all against cars meeting it in a junction, turning or changing lanes, parked or woken
  cars, the player's car or the police; the player's car left standing and burnt-out police cars collided with
  nobody; deep hits between long bodies stayed inside each other for several steps. Now (`src/ai/traffic.ts`): a lane
  car never takes a step (along its lane, through a turn, or a sideways lane-offset change) that deepens an overlap
  with any vehicle's real body (`bodyOverlap`, grown by `BODY_MARGIN` 0.14 m; agents found through 16 m spatial
  buckets, plus the game's `TrafficSystem.externalBodies`: the player's car, the police); held `BLOCK_GIVE_UP` 4 s by
  something that won't move (a parked, woken or burnt-out car in the road, or a car held by it in turn; 8 s for the
  player's car or a police car) it is recycled out of view, else woken to back out round it. Headway is length-aware as the original's (`clearDistance`'s
  `longer`, `vehicleObstacles`: a long body is seen a point per circle), the stop gap never under two bodies; a woken
  car rejoins its lane only where that spot is clear, and one put back past a junction's box entry holds where it is
  instead of being pulled back into the car behind. **`collideVehiclesFully`** (`physics/vehicleContacts.ts`; the
  original parts one pair of circles a step, the same flaw): further separation passes in the same step. Curbside
  (`main.ts`): the player's car left standing moves on its own sim (shoved, slid, stopped by its walls) and collides
  with traffic and the police; burnt-out police cars with traffic and each other.
- **The player on foot walked through vehicles** (a bus's front). `collidePedVehicle` (1:1 original
  `systems/physics.ts`, `PED_RADIUS` 0.35): pushed out of every circle of a vehicle's body, the part of their
  velocity into it taken away. The player (radius 0.48) against every vehicle (moving, parked, woken, wrecks,
  burnt-out cruisers, their own car), the officers on foot too; `SidewalkCrowdSim` against vehicles that carry their
  `heading` and `body` (`CrossingVehicleView`: struck by and pushed out of the real footprint, 1:1 `touchesCar`).
  A car only pushes (the original); Fresnel's knock-down from one coming at over 8.5 m/s stays, now off the footprint.
- **Long vehicles turned like cars** (user-approved departure from the original, which turns every vehicle about its
  middle). `VehicleSpec.pivot`: on grip `stepVehicle` yaws a vehicle about its rear axle (the velocity is the axle's,
  the body swings round it; a loose rear, a spin or a burnout pivot about the middle again). Curbside's `REAR_AXLES`
  (vehicles.glb's wheel nodes: the mean of each model's unsteered axles' z) for the bodies longer than the original's
  own long-vehicle line (`CAR_BODY.reach + 0.3`): limo 2.3, swat 1.85, ambulance 1.75, fire and garbage trucks
  2.675, tow truck 1.75, ice-cream van 1.65, bus 3.6, logging truck 1.18, RV 1.6, snowplough 2.05 m; a saloon's axle
  (1.35 m) is under what a driver notices, so the short cars keep the original's handling to the bit. Lane traffic's
  long vehicles keep their middle on the lane with their rear axle trailing (moving only along their heading). Every
  other handling number is the original's. A bus's tail now swings out less than half as far in a tight turn.
- **AI cars steered back and forth and sometimes drove in circles.** Woken traffic's recovery driver hunted between
  two near-equal lanes every 0.5 s, gave wrong-way lock reversing, aimed inside its turning circle and flipped gear
  every step: it now keeps its lane unless another is 3 m better, eases its wheel (`STEER_EASE`), reverses in legs of
  at least 1 s with the original's opposite lock, slows for a point it couldn't turn into, and backs out when it goes
  round in circles (a turn in 8 s within 12 m); the second time, or 30 s without its lane, it gives up (hazards on)
  and is recycled out of view. Lane cars' yaw no longer flicks between their motion and the road at 0.8 m/s (the
  slew fades in from a crawl); a siren's pull-over is held 1.2 s. Police pursuit (`curbsidePhysics.ts`): the swerve
  goes round the nearest car ahead (the port took the first in the list) and keeps its side 0.8 s, eased in; box and
  ram ranges have hysteresis (a quarry crawling at 3 m/s flicked the mode each step); the wheel moves at most 6/s;
  never aiming inside the turning circle; circling backs it out and finds the road afresh.
- **Shooting cars didn't damage them.** Rounds were tested against a 1.8 m circle round a traffic car's middle
  (1.9 m for police) with a 2D projection a pitched first-person or chase shot fooled, so most of a bus and many
  first-person shots missed; parked-off player's cars and burnt-out cruisers weren't targets. `rayHitVehicle`
  (`weapons.ts`): the original's bullet circles (0.9 × each body circle) stood up to the body's height
  (`vehicleHeight`: 1.7 m a car, 2.5 a van, 3.1 a bus or truck, 1.4 a bike), into a side, an end or down onto the
  roof; for every gun's every pellet, melee and rockets (by body distance), against traffic (moving, parked, woken,
  wrecks), police and burnt-out police cars and the player's own car left standing. A hit throws sparks back toward
  the shooter with a flare and a wisp of smoke (1:1 original `Effects.impact`); 34 × `VEHICLE_SHARE` 0.35 a pistol
  round: a saloon smokes from the 4th, burns from the 7th.
- Tests: `tests/vehicleFixes661.test.ts` (rear axles against vehicles.glb, tail swing before/after, short cars
  unchanged, lane traffic's trailing axle, following a bus, stopping for the player's car, long bodies parted,
  people against a bus's whole length and the crowd, pistol rounds to smoke and fire, a bus side-on and end-on, every
  gun, first-person and over-the-roof shots, police, husks and the player's car); `tests/trafficDense.test.ts` (180 s
  of 122 City cars, a shove every 2 s: no circling, no overlap over 0.3 m, steering flips per second);
  `tests/pursuitSteering.test.ts` (four cruisers chasing through traffic: no circling, steady wheels); the traffic
  golden snapshots re-captured and `trafficCityPhysics` added.

### Fixed: cameras, crowds, knockdowns, NPC attacks and light glows
- **First person on foot looks round** (`examples/curbside-city/firstPersonLook.ts`, a Fresnel view: the original only
  has its high camera): click the game for pointer lock and the mouse looks (a left-button drag without the lock), a
  finger dragged on the right half (left half left-handed) over the game or the aim pad looks, and so does the pad's
  right stick; free yaw, pitch within ±1.35 rad. Walking is relative to the look, the body turns with it (standing, or
  firing) and shots go where the crosshair is; in first person the aim pad / right stick no longer fire (FIRE, RT / X,
  the mouse do). Settings: **First-Person Look Speed** (0.2–2.5×) and **Invert Look Up/Down**.
- **First person in a vehicle is a hood view**: the eye sits at the nose (`hoodEye`: up the front by the vehicle's
  height from its model, `CarDims`), or over the bars at the rider's eye on a bike, scooter, ATV or snowmobile (its
  `<arch>_seat`), and the player's own vehicle is hidden from the camera, so its unmodelled inside (wheel blobs, the
  shell's inner faces) never shows; all 25 archetypes. Look round within ±1.9 rad of the nose and 0.55 rad down /
  0.35 up, easing back ahead 1.2 s after the last look (it used to snap back every frame the mouse didn't move). Its
  own lamp flares and tail lights aren't drawn from there (its light on the road is, softer).
- **The chase camera frames the vehicle** (`chaseFraming`, `CameraTargetState.chaseScale` / `lookHeight` /
  `lookAhead` in `GameCameraRig`): distance, look height and look-ahead from its length and height (a sedan as before,
  a bus about twice as far and looking over it, a scooter closer), eased over about a second when switching vehicles.
- **Car light glows read right from low cameras** (`src/vfx/glowSprites.ts`, `carLights.ts`): the flat quads Phase 3
  drew for the original's high camera showed as hard-edged red slabs floating behind cars in Chase and 1P. Light on the
  road (headlight beams, wet smears, light-bar washes, underglow) now fades out toward a grazing view per pixel
  (`GLOW_GRAZE`), and the beam / smear shapes fade in from their quad's edge; the lights themselves
  (`GlowSprites.addFacing`: lamp, light-bar, blinker and beacon flares, light trails) lie flat for a camera looking
  down, exactly as before, and turn to face a low camera (about one axis or both, at 62% size, pulled toward it so the
  bodywork doesn't cut them; edge-on they fade); the tail-light strip becomes a glow at each tail lamp from low
  (`faceAmount`). Same single draw, no new material.
- **The crowd waits at the kerb without jittering** (`src/ai/sidewalks.ts`): walking up they slow down and stand once
  at their spot (or queued behind someone standing there, `kerbSettled`), facing over, until it's time to go; the
  push that keeps them apart no longer steps them back and forth or turns them to and fro (6 people waiting 6 s: 5.2 m
  of shuffling and 72 rad of turning before, none now).
- **People no longer walk through each other or the player**: the personal-space push is summed (a crowd pushes harder
  than one) and capped, with a keep-right sidestep for someone walking straight at them, and after every step a
  positional pass keeps everyone `PED_BODY_GAP` 0.62 m apart and `PED_PLAYER_GAP` 0.78 m off the player on foot
  (someone lying down or held by a scene stays put). One spatial-hash pass, O(n).
- **Knockdowns**: the player's ragdoll rests on the road (each joint at the body's half-thickness,
  `RAGDOLL_REST_HEIGHT`, and the rigid model lifted so no part of it sinks) in one piece; `knockdown.ts`
  `PlayerKnockdown` times every knockdown (blasts 2 s, own car blowing up 2.5 s, bike throw-off 1.6 s, dragged out
  1.8 s, anything untimed such as a car hit or the X key 2 s) with a watchdog that stands the player up 4 s after the
  last knock whatever happened. A car hit used to leave the player lying in the road for good.
- **NPC attacks**: checked headlessly, kind by kind (`npm run test:hostiles`, `scripts/hostiles.mjs`): sidewalk fighters
  and armed civilians, a hostile gang hangout, a mugger with a temper, police on foot at 2★ (armed or running suspect,
  as the original's orders) and the helicopter's gunner all hurt the player. The one that never could was the
  **road-rager**: now (1:1 original `draggedOut.ts` rager, `npcActs.ts` odds, `roadRageDoor.ts`) within 16 m of the
  player on foot, or of the player's car stood still 1.2 s, a rager may pull up and get out (hothead 90% … cautious
  15%, one try per 20 s): on foot they square up; at the wheel they run to the driver's door and after a 0.7 s beat
  to floor it haul the player out onto the ground (3.2 m/s, down 1.8 s), then fight or shout and go. A mugger who turns
  on the player is no longer also run off by the scene. Deviation: the original's rager can drive off in the
  player's car; here that share fights.
- Test hook `curbsideDemo.fastForward(seconds)` (the fixed-step sim without drawing, for headless probes) and
  `curbsideDemo.loop`, `knockdown`, `rageDoor`, `ended`.

## 6.6.0

### Curbside Phase 5: knockable poles and props, wall breaches
- **`src/world/poles.ts`** (1:1 original `systems/poles.ts`): `Poles` — a lamp post (`>= 9 m/s`, the car keeps 75% of
  its speed) or a signal pole (`>= 11 m/s`, 65%) is solid below its speed and snaps above it: its `POST_HALF` 0.3 m box
  leaves the collision grid, the car takes `poleDamage` (`impactDamage × 0.3`), and `toppleDir` (75% the car's travel,
  25% the push off the contact) says which way it falls; `toppleAngle` (quadratic to `TOPPLE_REST` in `TOPPLE_TIME`
  0.75 s, a 0.09 rad bounce ringing 0.5 s); back `KNOCK_RESPAWN` 60 s later once the view (grown by `LYING_REACH` 7 m)
  is clear of it. Fresnel addition: `advance` / `stepCar` (each car checked where it steps, before its walls).
- **`src/world/knockables.ts`** (1:1 `systems/knockables.ts`): `Knockables` — a car above `KNOCK_SPEED` 3 m/s knocks
  what its body circles touch, losing `KNOCK_DRAG` of its speed per kind (1% cone, flamingo, crate, gnome … 5% hydrant,
  meter, café table … 12% bench, 10% wishing well; 34 kinds, 4% otherwise); `collidePed` keeps people out of what
  stands; `nearest`, `knock`, `restore` (60 s, out of view), `reset`.
- **`src/world/breaches.ts`** (1:1 `systems/breaches.ts`): `Breaches` — a car blast (reach 5 m), a grenade (4 m) or a
  rocket (3.5 m) breaches the nearest building face in reach (`nearestFace`, strength `sqrt(1 − d / reach)`, under
  `MIN_STRENGTH` 0.12 shrugged off): radius and depth by kind and strength, capped by the face, kept 0.6 r off the
  corners, raised over a shopfront awning (`AWNING_CLEAR`); a blast overlapping a crater on the same face grows it (to
  `BREACH_RADIUS_CAP` 2.4 m / `BREACH_DEPTH_CAP` 1 m); 32 slots, the oldest recycled; the seed a murmur3 hash.
  `wallToBlow` (the original's BLOW A WALL), `blastKindOf`, `BuildingGrid`.
- **`src/world/breachScars.ts`** (1:1 `render/breachScars.ts` and `BREACH_FRAGMENT_GLSL`, on TSL): `BreachScars` (the
  newest `cap` drawn, `restyle`) and `addBreaches(material)`: each crater half an ellipsoid with a ragged rim, the bowl
  lit from below and shadowed at the back, chipped pale lip, soot up the wall; the rich (desktop) look ray-casts the
  cavity (its far wall's normal and depth, floor slabs cut through, rebar ends, a faint room light at full night), a
  rim glowing hot for 3 s and embers flickering along the lip until 7.5 s. Inline TSL, once per fragment, feeding the
  colour, glow and normal slots; the building's district (core colour, floor height) rides in the slot.
- **`src/world/worldLight.ts`**: `uOutLamps` (`OUT_LAMP_SLOTS` 8, `setLampsOut`): a knocked-down lamp's head gives no
  light (1:1 `ubLampOut`).
- **`src/vfx/knockFx.ts`** (1:1 `render/knockFx.ts`): the prop hidden, a copy flying from it (light kinds keep 95% of
  the car's speed, others 70%, turned up to ±0.45 rad, up 3 + min(7, 0.25·speed) + 0–2 m/s), tumbling under gravity 22,
  rebounding 0.3, dragged on the ground, settling on its side, shrinking out over the last 20% of 2.6 s (24 at once);
  dust, sparks off metal; a sheared hydrant geysers 14 s at 28 puffs / s, tapering over its last 3 s (6 at once).
- **`src/vfx/poleFx.ts`** (1:1 `render/poleFx.ts`): the pole topples about its foot, sliding 0.5 m, twisting so a
  lamp's arm lands on its side; sparks and dust at the foot, dust (and a lamp's head popping) where it lands; the 8
  lying lamps nearest the view go dark; a signal's lens glows off (`setSignalDown`).
- **`src/vfx/destruction.ts`**, **`src/vfx/rubble.ts`** (1:1 `render/destruction.ts`, `destructionStyle.ts`,
  `rubblePlan.ts`, `rubbleBatch.ts`): a breach's scar, a 200 s rubble-spill decal (concrete or brick), dust tinted by
  the wall, and rubble by style: desktop 14 + 26·strength small chunks lingering 120 s (rubble shadows), phone 3 +
  4·strength big chunks sinking after 7 s, low debris chips; `auto` follows the tier (`phone` → phone, `low` → low,
  `medium`+ → desktop), `?destruction=off|auto|low|phone|desktop`. Chunks are planned per breach exactly as the
  original (seeded) and thrown in **`RubbleWorld`**, a built-in stand-in for the original's lazily-loaded Rapier world:
  oriented boxes under gravity 14 landing on their lowest corner, rolling, bumping each other, stopped by the nearby
  buildings, pushed one way by the cars round them (12 m/s / 6 m/s caps), sleeping when still; one instanced draw.
- **`src/vfx/streetEffects.ts`**: the original's `sparks`, `dustRing`, `puff` and debris chips on Fresnel's pools.
- **Engine**: `PropInstancer` hides knocked props (and their lamp bulbs) and draws this frame's flying / toppled copies
  in the same batches (`DYNAMIC_SPARE` 48 per kind); `knockable` kinds' colliders are people-only (`PED_ONLY_TAG`; cars
  collide with `VEHICLE_SOLIDS`, now `collideVehicleStatic`'s default), lamp posts are `POST_HALF` boxes;
  `MapCityBuilder` puts `addBreaches` on every facade and lists `breachBuildings` / `breachAwnings`; `DecalSystem`
  gains `spill` / `spillBrick` (fading over the last 40% of their life, darker at night); `DebrisSystem.throwChunk`;
  `CollisionWorld.readd`; `TrafficSystem` physics `beforeWalls`.
- **Curbside** (`streetDamage.ts`, `main.ts`): from the moment props.glb is in, the player's car, the police and woken
  traffic knock 2,549 pieces of City furniture flying (the original's radii; the City's newspaper boxes, meters, café
  tables, recycling bins, bike racks and carts too) and snap its 3,066 lamp posts (a bike bounces off), hearing it and
  jolting the body; every car, grenade and rocket blast near a building breaches it (not in the auto demo); respawn
  stands everything back up. The invented hydrant geyser cylinder in `livingCity.ts` is gone.
- `tests/knockablesAndBreaches.test.ts` against the original run headlessly
  (`tests/fixtures/curbsideKnockablesBreaches1to1.json`): pole rules, 60 cars into poles, respawn timing, 120 steps of
  six cars through 40 props and 80 people pushed out, three props' flights and a geyser frame by frame, 14 toppled
  poles and the out-lamp slots, 160 blasts' craters and probes, faces, strengths, BLOW A WALL, 40 scar writes, 12 chunk
  plans, slot recycling, the rubble clock; Fresnel's solver (lands, sleeps, pushed by a car; a pile beside a parked car
  sleeps), the presenter, people-only colliders, and the crater and out-lamp shaders on WGSL and GLSL.

## 6.5.1

### Fixed: crash and long freezes on the high tier
- **Crash: `RangeError: offset is out of bounds`** (`Float32Array.set` in three's `OnAfterObjectUpdate`, Curbside on
  `high` / `ultra`). With motion blur on, three r186 keeps a same-size copy of each `InstancedMesh`'s `instanceMatrix`
  (made when the material builds its velocity path, keyed by the mesh) and copies the live matrices into it after
  every draw. `CharacterBatch` grew its crowd by swapping in a bigger `instanceMatrix` and rebuilding the material, so
  the next copy overflowed the old one. The instance matrices are now allocated at `maxCapacity` (192 rows, 12 KB)
  once and never replaced; only the crowd data texture grows (its texture node rebinds, no material rebuild — growth
  no longer compiles a pipeline mid-game either). Audit: no other `InstancedMesh` / `BatchedMesh` in `src/` or
  `examples/` replaces its instance buffers or draws past its allocation (the rest are fixed-capacity, `count`-driven).
  `tests/curbsideNodeMaterials.test.ts` builds a batch's material with a velocity MRT, grows the crowd, rebuilds and
  runs the after-update nodes (6.5.0: the same `RangeError`); `tests/fixtures/nodeShaders.ts` `buildNodeMaterial`
  (velocity option, after-update nodes).
- **10–25 s freezes after start on `high`** (a 10.3 s long task, then ~11.8 s waiting on the GPU, the game visible
  but frozen). The game rendered from the first frame with the initial chain (~200 pipelines), then the load-time
  prewarm latched SSR + motion blur, rebuilt the chain and compiled ~500 more synchronously — while the player
  already had control. Now:
  - **`GamePipeline.prewarm` compiles in parallel**: record frames walk the real chain (shadow maps, pre-passes, the
    scene pass's MRT targets, post quads) preparing every object but drawing nothing, and create the pipelines
    through `createRenderPipelineAsync` (WebGL 2: `KHR_parallel_shader_compile`) so the GPU process compiles them on
    its own threads; the objects are spread over `batches` record frames with a yield between them (the main-thread
    part — node builds, WGSL — is split into tasks); `onProgress(done, total, phase)`; then `frames` normal frames
    with every pipeline ready, and it waits for the GPU queue (`awaitGpu`). Returns `buildMs` / `compileWaitMs` too.
    `parallel: false` keeps the old synchronous path.
  - **Fewer pipelines: 746 → 392 on `high`** (headless; the report's device: 725). A chain rebuild no longer draws the
    scene once to the canvas (a pipeline per object in the canvas's format, never used again — in `prewarm`, every
    object; the chain's first pre-pass already primes the shadow maps), and Curbside's first rendered frame is the
    prewarm's, with SSR and motion blur already latched: one chain build instead of two.
  - **No compile when the sun first comes into view**: the god-rays pass skipped its draw (and so its compile) with
    the sun off-screen, so the first look at the sun — Curbside's chase camera — compiled it after warm-up (the
    report's 14.9 s hitch blamed on `NodeMaterial@Mesh [OrthographicCamera]`). Passes that skip when idle draw
    during `prewarm` (`setPostPrewarming`).
  - `bench:ci` adds a WebGPU `high`-tier pass (`--extra=webgpu:high:idle`: SSR, motion blur, the instancing velocity
    path); Curbside's `idle` scenario starts with a crowd surge (`curbsideDemo.crowdSurge(48)` /
    `clearCrowdSurge()`), so a crowd batch grows mid-play. `scripts/bench.mjs --extra=backend:tier:scenario+…`.
- **Benchmark / diagnostics showed 0 draws and 0 triangles** (the report's high-tier run on an NVIDIA GPU: `draws {avg
  0, max 0}`, DebugDiagnostics "render: 0 draws · 0.0k tris"). `pipeline.stats` read `renderer.info` whenever it was
  asked, and three resets `info` in its own rAF tick: when that tick ran between the game's render and the read (the
  benchmark samples at the next frame's start), it read 0. `GamePipeline.render` now snapshots its own frame's draws
  and triangles (a delta across the call, all passes), so `stats` is right whenever it is read, on every tier and
  both backends. `bench:ci` fails a run that reports 0 draws (the high-tier pass included).
- **Hidden-tab pauses counted as frames** (the report's chase run: a 20.3 s "frame", max 20,266 ms and a >1 s
  histogram bucket, but no hitch — the tab was in the background). The probe already kept such intervals out of the
  hitches, not out of fps, percentiles, max or the histogram. Now a paused interval (`isPausedInterval`: the page
  was hidden — `visibilityState` / `visibilitychange` — or, as a fallback, a gap of ≥ 5 s with < 5% of it on the main
  thread and no compile or rebuild around it) is left out of all of them, is no settle frame and does not advance the
  scenario clock (the measurement runs on to its full length); the probe's frame listeners get a `paused` flag and
  it counts `pauses` / `pausedMs`. The report says `paused (tab hidden) 20.3 s` on the scenario's row and in its
  detail, and the result has `paused: { count, ms }` and `trustworthy: false`. A real freeze (a long compile or the
  GPU wait after one) still counts as a hitch.
- **Node-material builds after warm-up when a police car changed** (the report: a 57 ms `[shader build]`
  `fe-single-car-dec@Mesh`, 7 node builds after warm-up in total, pipelines 0). Every single-draw car (police,
  SWAT, police SUV, cop bike, the player's car and every carjacked ride) had its own node material, so each new one
  built its node graph on first sight even though its pipeline was cached. `VehicleGlbLibrary` now gives all of them
  one shared material whose per-car values (paint, steering, lights, sirens, wear) are object-group uniforms set per
  draw from each car's proxies; it is built once in the prewarm. (New police cars also get the street-lamp light now,
  which per-car materials created after the prewarm missed.) `bench:ci` fails on node builds after warm-up too
  (`--node-budget`, default `--budget`).
- **First rain on a wet road** (the report: a 218 ms GPU wait when rain starts while driving; 3 texture uploads, no
  compile). In the headless reproduction rain start creates no pipeline, node build, render target or texture (the 3
  uploads are the per-frame sky LUT and lamp-table updates, in every frame). What is left is GPU / driver work on a
  pass's first real workload: `prewarm`'s frames now run SSR and motion blur at full strength (behind the loading
  screen), so that happens at load. Not verifiable without the user's GPU.
- **Loading screen (Curbside)**: a progress bar and stage label in `index.html` (shown by the HTML before any JS runs:
  no black screen) that advance through the real stages — map, renderer, building the city, downloading assets
  (bytes), building shaders (record frame N / M), compiling pipelines (N / M), warming up — with yields between them so
  the bar repaints. The game loop starts, and the overlay goes away, only once the prewarm is done; it comes back for
  the re-warm after a quality-tier change. Steps that still run as one task: `GamePipeline.create` (adapter / device),
  each city-build step (`MapCityBuilder`, the visual-parity pass, traffic + crowd setup) and each prewarm record
  frame (the first one also builds the post chain). Engine: **`LoadProgress`** (weighted stages, `begin` / `set` /
  `finish` / `onChange`), **`trackFetchProgress`** (bytes of three's loader fetches), **`yieldToPaint`**
  (`src/core/loadProgress.ts`, exported from the root entry).
- **Car wear swam over moving traffic**: rust, grime and dents (`applyCarWear`) were keyed on `positionLocal`, which
  three r186 sets to the instance-transformed position on an `InstancedMesh` — the pattern stayed fixed in the world
  and slid across traffic and civic-fleet cars as they drove. They read `positionGeometry` (the car's own space; on the
  single-draw hero car the same but for the steered wheels, which carry no wear). Audit: the other TSL in `src/` and
  `examples/` that reads `positionLocal` on instanced meshes only displaces or collapses vertices (correct there);
  procedural patterns on instanced meshes already used `positionGeometry`; world-space patterns (wet asphalt, living
  windows, terrain) are world-fixed by design. `tests/carWearSpace.test.ts`.

## 6.5.0

### Curbside Phase 4: smooth time of day, shadow fitting and lamp field
- **`src/world/timeOfDay.ts`** (1:1 original `render/timeOfDay.ts` + `sceneLighting.ts` `lateness`): the 12 keyframes
  (`KEYS`, exported as `SKY_KEYS`) blended with a smoothstep between neighbours (C¹ over the whole day, the 24 h wrap
  included): key light colour and strength, hemisphere sky / ground fill (2.5 at `SUNRISE` 5.6, 2.8 at `SUNSET` 19.8),
  fog, exposure (1.0 day → 1.14 golden hour → 1.38 dusk and night), `night`, reflection strength (0.25 night → 1.0
  day); `sampleSky`, `sunDirection` (east → south → west, `SUN_PEAK` 62°, clamped at `MIN_LIGHT_ELEVATION` 24°),
  `MOON_DIR`, the shadow strength fading with the light (exactly 0 at sunrise and sunset, where the sun and moon swap:
  no shadow teleport), `morningMist` (05:00–08:15), `lateness` (0 until 20:00, 1 by 04:00, 0 from 06:00), `TimeOfDay`
  (a day in `CYCLE_SECONDS` 720 s). Fresnel additions: `skySunDirection` (the sky dome's sun, below the horizon at
  night, C¹ at the horizon) and `TimeOfDay.slewTo` (presets glide, eased, the short way round).
- **`src/world/sunShadow.ts`** (1:1 `render/sunShadow.ts`): `fitShadowBox` — the visible ground `(view ± 3 m) ×
  [0, 16 m]` in the light's basis, half-sizes in 6 m steps, the centre snapped to whole light-space texels;
  `applyShadowBox`.
- **`src/world/lampField.ts`** (1:1 `world/lampField.ts` + `streetLamps.ts`): `buildLampField` (8 heads per 12 m cell,
  nearest first), `fieldLampsNear`, `lampHeads` (out along the 1.85 m arm), `LAMP_HEIGHT` 5.87, `LAMP_REACH2` 132;
  `lampLightAt` / `lampTerm` (the shader's term on the CPU).
- **`src/world/worldLight.ts`** (1:1 `render/shaderLib.ts` `worldUniforms`, `ubStreetLight` / `ubLampTerm`,
  `ubSirenWash`, `ubBlastFlash`, `ubNoise` / `ubFbm` / `ubMist`, and `world/cityMesh.ts`' living windows, on TSL):
  `worldLight` (shared uniforms: `night`, `late`, `mist`, `time`, lamp colour, sky tint, `sirens[4]`, `blasts[2]`, the
  lamp table `uLampGrid` as an RGBA float texture, the original's noise texture); `addWorldLight` (`emissive += albedo ×
  (lamps + light bars + blasts)`), `addWorldLightTo` (every lit node material under an object), `addLivingWindows` (each
  window lit on `step(h, 0.1 + 0.32·night)`, out on `step(late·0.85, fract(57h))`, 13% flickering like a TV, none by
  day), `addMorningMist` (albedo toward the mist colour by 0.42 × mist, low on the walls), `SirenSlots` (the 4 light
  bars nearest the view), `BlastFlashes` (the dimmest slot at `1 / booms`, fading in 0.2 s), `useLampField`.
- **`GameSky`**: `timeOfDay: 'keyframes'` lights the scene from the keys (key light, fill, `shadow.intensity`,
  `scene.environmentIntensity` = key `env` × `envFill` 0.5, `exposure`, `late`, `mist`, `skyTint`, `lightDir`); the
  physical atmosphere follows `skySunDirection`. The environment is still re-baked into the same PMREM target (no
  texture swap, no material rebuild). `fitShadowView(rect)`: the light-space shadow fit (otherwise the camera-centred
  box). The default `'physical'` mode is unchanged for the other demos.
- **`MapCityBuilder`**: facades with living windows (every pane carries its room's light: `createFacadePbrMaps` /
  `createGlassTowerFacadePbrMaps` / `createBrickFacadePbrMaps` `allPanesEmissive`; `WINDOW_GLOW` 1.07, dark by day) and
  the dawn mist on the walls (1 in the old town and on cottages, 0.2 elsewhere).
- **Curbside** (`main.ts`, `carFx.ts`, `curbsideWorld.ts`): the original's sky and clock (run on the render frame, the
  TIME button glides); the keys' exposure replaces the night exposure lift; the shadow box is fitted to the visible
  ground (top-down views); every street lamp lights the ground, walls, props, cars and people from the lamp table at
  night — the lamp-pool mesh (and its midnight blackout, `1 − |h − 17.6| / 3` going negative from 00:00 to ~06:05) is
  gone, one draw fewer; police and emergency light bars wash walls and road red / blue, every blast (car, grenade,
  rocket, C4) flashes them orange; car glints follow the key light. `curbsideDemo.clock`, `worldLight`,
  `blastFlashes`. Knocked-down lamps going dark (`uOutLamps`) come with Phase 5; the original's colour grade over AgX
  (saturation, tints) is not ported, so the lamps read less amber than the original's.
- `tests/smoothTimeOfDay.test.ts` against the original run headlessly (`tests/fixtures/curbsideTimeOfDay1to1.json`):
  every key, the sky / sun / mist / lateness at 519 hours, the clock, the lamp table cell for cell and 200 lookups,
  576 shadow fits over a day; continuity (no jumps, no kinks), the light and shadows at 0 across the sun / moon swap,
  the exposure curve, the dome's sun, glides, midnight lamps on, 6 m steps and texel snapping, window / mist timing,
  light-bar and blast slots; the lamp / siren / blast light, windows and mist compile on WGSL and GLSL with the normal
  built outside the night-only branch.

## 6.4.0

### Curbside Phase 3: car bodies, lights, trails and engine audio
- **`src/vfx/carBody.ts`** (1:1 original `render/fxCarBody.ts` + `fxMotion.ts`): `Spring` (sub-stepped past 1/50 s) and
  `CarBodyMotion` (the original `CarBody`): `pitch` 95 / 9.5, `roll` 95 / 9.5 and `squash` 260 / 11 underdamped springs
  leaning from the smoothed acceleration (`BODY_ACCEL_RATE` 9 / s, `ROLL_PER_ACCEL` 0.0032, `PITCH_PER_ACCEL` 0.0024,
  capped 0.11 / 0.08 rad), `impact` (a crash jolt away from the contact, `strength / 25`), `blast` (a hop of
  2 + 4.5·power m/s under gravity 22 with one small bounce, tumbling), `land` (the slam, `impact / 14`), a 12 m jump is a
  teleport; `carBodyPose` / `applyCarBody` (±0.6 rad, raised by `lift()`, squash scale (1 − 0.4·sq, 1 + sq) at ±0.25).
- **`src/vfx/drivingFx.ts`** (1:1 `render/fxDriving.ts`): `skidAmount` (slide, handbrake, hard braking, launch wheelspin,
  burnout), `driftTint` (grey → gold past 150 → hot pink past 600), `SkidTrail` (a 0.3 m ribbon segment every 0.4 m,
  continuing exactly from the last one's edges; a new ribbon after a lift-off or a > 5 m jump; rubber or a rut),
  `DriftMeter` (the original score's drift counter: slip × 12 / s, gone 0.35 s out of the slide), `dustTint`, the smoke /
  spray / dust / lawn / streak rates, `crashScuff`, `SKID_LIFE` 22 s, `FX_RANGE` 110 m, `DUST_PER_FRAME` 4.
- **`src/vfx/groundRibbons.ts`** (1:1 the ribbon ring of `render/fxDecals.ts`, on TSL): `GroundRibbons`, 2,400 quads in
  one ring-buffered geometry — ONE draw for every skid mark, brown rut and metal scrape — faded over the last 40% of
  their life in the shader (tread grooves and patchy wear, churned earth, bare metal dimmed at night), expired quads
  collapsed, only new quads uploaded, hidden once the last mark is gone.
- **`src/vfx/glowSprites.ts`** (1:1 `render/glowSprites.ts`, on TSL): `GlowSprites`, faked light as additive quads (disc,
  two-lamp headlight cone, ring, chevron, bar, beam, searchlight drawn analytically) in ONE instanced draw refilled per
  frame.
- **`src/vfx/carLights.ts`** (1:1 `vehicleBatch.ts` `track` / `addLights` / `addUnderglow`, `carNeon.ts`,
  `trafficLook.ts`, `emergencyLook.ts` `alarmLook`, `northridgeLook.ts`): render-side light tracking (brake lights on a
  deceleration past 4 m/s², headlights on until 20 s after a car last moved: `LIGHTS_LINGER`), the 13 m headlight cone
  sized to the model's lamps (`carDimsOf`: the headlight vertices' mean |x|) and a flare at each lamp, tail / brake
  lights, a light trail past 9 m/s (≤ 7 m) and the red smeared on the road behind, light-bar flares (blue / red at
  2.5 Hz) and their wash, neon underglow (`pickUnderglow`, `UNDERGLOW_COLOURS`), indicators (on 0.4 s / off 0.35 s),
  four-corner hazards (0.45 / 0.35 s), car alarms (2 Hz) and the snowplough's turning amber beacons.
- **`src/audio/carSound.ts`** (1:1 `audio/carSound.ts` + `loops.ts` `EngineVoice` / `TyreVoice` + `sfx.backfire`):
  `EngineModel`, a five-speed automatic (`GEAR_STEP` 1.38, top gear at 1.08 × top speed, up at 90% of the redline, down
  below 48% / 30%, a kickdown floored under 55%, `SHIFT_TIME` 0.17 s throttle cut, a clutch slipping below 4 m/s to 62%
  of the redline, wheelspin flaring the revs in a slide, `CRANK_TIME` 0.55 s starter or a ×1.45 warm blip, overrun);
  `squealAmount`, `crunchAmount`, `roadAmount`, `windAmount`, `backfireChance`; `CarEngineAudio` (the Web Audio voices:
  two detuned oscillators soft-clipped and low-passed brighter under load with a V8 / diesel lope, intake hiss, road and
  wind noise; the squeal tone and band over a scrub; gravel crunch; strings of 1–3 backfire pops; a car entered within
  1.5 s of a carjack starts warm). `AudioBus.context` / `.output` for a game's own voices.
- **`src/assets/carShading.ts`**: `steerNormal` (1:1 the original's `beginnormal_vertex` patch): steered wheels turn
  their normals with them, on traffic batches (`steerNode`) and single-draw cars (`CarPartMaterial.steerNormalNode`).
- **`VehicleActor.syncLooks`**: looks without motion (front wheels, lamps, brake lights, sun / night) for games that
  drive the car with their own physics. **`TrafficSystem`**: `visualHooks` (`pose`: a game's body pose on top of each
  car's; `lamps`: brake lights and lamps; with hooks the built-in four-wheeler roll and pitch are left out) and
  `refreshVisuals()`; `signalOf(agent)` (the turn coming up). `ParticleEmitOptions`: `rgb`, `alpha`, `spinSpeed`.
- **Curbside** (`examples/curbside-city/carFx.ts`, `engineProfiles.ts`, `main.ts`): the player's front wheels steer and
  its brake lights light (it no longer passes `null` controls to `car.update`); every car — the player's, police and
  traffic — leans, dips, squats and bounces on its springs, jolts in crashes (walls and car on car, at the contact),
  slams on landings and hops in blasts (9 + 3 m); a rubber ribbon from each rear wheel (`WHEELS`, one down the middle on
  a bike or snowmobile) whenever it skids, brown ruts and dust off gravel and dirt (`isLoose`), rubber streaks off burst
  tyres then rim sparks; tyre smoke on a slide (the player's grey → gold → hot pink with the drift), spray off a wet
  road, wind streaks past the player's car at speed; at night every car's headlight cones, flares, tail and brake
  lights, trails and smears; police and emergency light bars with their wash; underglow on sports cars (100%), muscle
  (30%), limos (20%), scooters (15%), compacts (12%), pickups (8%) and sedans (5%); traffic indicates its turns, shows
  hazards when bailed out of, flashes its indicators when its alarm goes off; the snowplough's beacon turns. All of it
  in two draws (`GlowSprites`, `GroundRibbons`) plus the pooled particles, prewarmed. The player's engine and tyres are
  the original's (25 profiles, gravel crunch through `crunchOf`) instead of `AudioBus`'s one-oscillator hum. Replaced:
  the invented handbrake skid stamps and tyre smoke, the yaw-rate body roll / throttle pitch of the player, police and
  traffic cars, the headlight flash of alarms, the 2.9 Hz police light-bar flash (now the original's 2.5 Hz). The
  player's taken police car or ambulance runs no light bar (as in the original). `curbsideDemo.carFx`, `carAudio`.
- `tests/vehicleVisualsAudio.test.ts` against the original run headlessly
  (`tests/fixtures/curbsideCarVisualsAudio1to1.json`): springs at 60 / 30 / 10 Hz, a 600-frame body drive with an
  impact, two blasts, a landing and a teleport, all 25 engines through a crank–launch–cruise–lift–brake–reverse–warm
  script step for step, squeal / road / wind, underglow rolls (the hashed counter) and odds, trails, 500 skid amounts,
  drift tints, the stitched ribbon segment for segment, drift points, light tracking, every quad of the headlights,
  tails, trails, smears, light bars, underglow, indicators, hazards and the plough beacon; the glow batch, the ribbons
  and steered wheel normals compile on WGSL and GLSL.

## 6.3.0

### Curbside Phase 2: vehicle damage, wear, debris and stingers
- **`src/physics/vehicleDamage.ts`** (1:1 original `systems/damage.ts`, with `game/combat.ts`' blast and fire rules):
  `DamageState` (`createDamage`, `resetDamage`), `applyDamage` (at `FIRE_AT` 20% of its health a car catches fire
  for good; `taken`: the BODYWORK share), `ignite`, `stepDamage` (burning at `BURN_RATE` 4.5% of max per second:
  `DOOM_SECONDS` 4.44 s from 20% to the blast), `damageStage` (`ok` / `smoking` from `SMOKE_AT` 60% / `burning` /
  `wrecked`), `burnLeft`, blame (`markPlayerHit`, `blamesPlayer`, `ATTRIBUTION_SECONDS` 10), `impactDamage` (2.6 per
  m/s over 6), `crashDamage` (the rammer's `RAMMER_SHARE` 0.3 + the share of the speed the other brought, × √(mass
  ratio) clamped 0.7..1.4), `PLAYER_CRASH_SHARE` 0.6; `BLASTS` (`car` 9 m / 85 / ignites within 4.8 m / player 60 /
  ped 120 / shove 9; `grenade` 8 m / 105 / 3.2 m / 70 / 150 / 9; `rocket` 10 m / 160 / 5.5 m / 90 / 200 / 13),
  `blastFalloff`, `blastVehicle` (one car in a blast: alight on `PLAYER_CAR_FUSE` 3 + rand s for the player's own
  car, 0.5 + 1.4 rand s for anyone else, else the falloff; the shove), `DETONATE_FUSE` 0.05 s, `BOOM_SCORE_RANGE`
  60 m, `FIRE_RADIUS` 3.2 m / `FIRE_LIFE` 6 s / `FIRE_CAR_DPS` 12 (`fireReach`: the fuel spreads out over 0.2 s);
  the wreck (`WRECK_FLAMES` 6 s, `WRECK_EMBERS` 10 s, `WRECK_SMOULDER` 25 s, `damageFxRates`: the original's smoke,
  fire, ember and glow rates), `bodyworkDamage` (the dents' 0..1 from health) and the per-car wear roll (`carWear`:
  most cars 0.05..0.35, one in five 0.4..0.7, one in ten a 0.75..1 beater; `KEPT_CLEAN` fleets and the limo under
  0.15; `wearRoll`, the original's hashed counter; `wearSeed`).
- **`src/physics/stinger.ts`** (1:1 `systems/stinger.ts`): `stingerAcross` (square across the road it lands on, kept
  on its tarmac; in a junction or off road square to the throw), `stingerTouches` (the axle line crossing the strip
  within `STINGER_REACH` 0.35 m, not in the air), `burstTyres` (flat for good, a pull of 0.45..1 either way, a slew of
  up to `SLEW_YAW` 1.4 rad/s and `SLEW_SLIDE` 0.85 by `SLEW_SPEED` 20 m/s), the `Stingers` pool (`MAX_STINGERS` 3,
  `STINGER_LIFE` 40 s or `STINGER_BITES` 6 cars, `STINGER_LENGTH` 8 m), `stungStall` (1.5..3 s) and `stepRim`
  (`RIM_STREAK` 3 s of shredded rubber, then the rims grind: `RIM_SPARKS` 3 / s above 6 m/s). Burst tyres are
  `stepVehicle`'s existing `tyres` (`FLAT_*`: half the top speed, less grip, brakes and cornering, the pull).
  `SurfaceRoads.centre` (the original `RoadGraph.centre`) for the road lookup.
- **`src/assets/carWear.ts`** (1:1 `CAR_WEAR_GLSL` on TSL): `applyCarWear(material, wear)` on a `CarPartMaterial`
  with a vec4 (wear, damage, seed, charred): grime rising from the sills, roof dust, rust round the arches past 0.55
  wear, primer scratches and dark creases toward the bumpers with damage, the normal crumpled by 3D noise (`carDent`);
  charred: matte soot (`CHARRED_COLOUR`, roughness 0.95, no metal), no decals, lights or wear; retroreflective livery
  decals (sun glint by day, headlight-angle pop at night: `carLookUniforms` / `setCarLookLight`). The original's
  256² hashed value-noise texture is ported byte for byte (`carNoiseBytes`, `ubNoise`, `carNoise`). Traffic batches
  carry it per instance (`aWear`, packed with the car state into one stride-8 instanced buffer: ≤ 8 vertex buffers,
  ≤ 16 attributes); single-draw cars through `VehicleInstanceHandle.wear`.
- **`src/vfx/carDebris.ts`**: `CarPartDebris`, `debris.glb`'s seven parts (`door`, `hood`, `bumper`, `wheel`,
  `panel_a/b/c`) merged into one geometry and drawn by ONE instanced mesh (each instance shows its own part), paint
  surfaces in the exploding car's paint, trim and tyres in their own; the original's debris physics (gravity 24,
  bounce 0.32 below −1.5 m/s, sliding to a stop lying at 0.12 m, shrink-out over the last 15%) and its blast
  (`blastPieces`: 12 for a lone blast, fewer in a chain; every third piece a dark chunk).
- **`TrafficSystem`**: each agent's `damage` (`hp`, `maxHp`, `wrecked` read and write it), `wear`, `wreckAge`,
  `stall`; `damageAgent` is `applyDamage` with the player's blame; a driver bails out of a burning car (`fireBail`
  event), it burns down and the `wrecked` event comes when it blows up (no longer at 0 HP, and no charcoal repaint:
  the shader chars it); woken cars take the original's wall (`impactDamage`) and car-on-car (`crashDamage`) damage and
  run on their burst tyres; a stung driver brakes and sits; lane cars on burst tyres keep to half their top speed;
  `mend(agent)` (a recycled car is a fresh one: health, fire, tyres, a re-rolled look); physics option `keptClean`.
- **Curbside** (`examples/curbside-city/carDamage.ts`, `main.ts`, `weapons.ts`, `police.ts`): the player's car, the
  police and traffic run the original pipeline (`PhysicsCarState.damage`). A car smokes from 60%, catches fire for
  good at 20% (the player gets "YOUR CAR IS ON FIRE — GET OUT!" and 4.44 s; traffic drivers bail out; a police crew
  bails out and leaves the car to burn: `abandonBurning`, its slot held while the husk stands, `releaseHusk`), then
  blows up: fireball, smoke column, dust ring, embers, scorch, `debris.glb` parts in its paint, a 9 m blast that hurts
  the player on foot (60 at the centre) and knocks them down 2 s, shoves cars and sets those within 4.8 m alight on a
  0.5..1.9 s fuse (a jam goes up in a ripple; the player's car inside gets 3..4 s), and KABOOM (500) within 60 m
  unless it was their own car; a charred husk that burns out over 6 s and smoulders to 25 s, with a flickering fire
  light while it burns. The player's own grenades (8 m), rockets (10 m) and C4 now use `BLASTS` on every car and on
  the player (`onBlast`); a charge stuck to a car sets it alight on `DETONATE_FUSE` (its own blast; replaces the
  9 m / 165 / 115 invented charge blast); molotov fires (6 s, 3.2 m spreading) burn cars at 12 HP / s and the player
  on foot at 14 / s in 0.3 s ticks. `blowUpOwnCar` is gone: at 0 HP the player's car is on fire with 4.44 s left;
  staying in is the own-car blast (thrown clear, 35), getting out leaves it to go up as their own (no KABOOM, no
  blame). Crashes are the original's: walls `impactDamage` (× 0.6 for the player's car), car on car `crashDamage`
  both ways for player × traffic / police and police × traffic / police (replacing the invented 2.2 / 0.85 / 0.45
  per m/s and the 18-point cap). Gunfire into cars is the original's `VEHICLE_SHARE` 0.35 (was 0.55 / 0.62). Taking a
  car keeps its damage, fire, flats and look. Stingers lay square across the road (8 m) on foot where thrown, from a
  car 1.2 m behind its bumper, unroll over 0.3 s and burst the tyres of every car that crosses them (player, police
  and traffic) for good: the slew, shredded-rubber streaks for 3 s, then sparks off the rims; traffic sits 1.5..3 s,
  police limp on; spiking a police car is SPIKED (300). Every car carries the original's wear (one in ten a rusting
  beater; fleets clean), dents and scratches as it takes damage, and the charred shell once it blew up. The
  respray is a fresh car (tyres too); the 🛡️ repair never puts a fire out. `curbsideDemo.carDamage`,
  `carDamagePipeline`, `carDebris`, `policeUnits`, `gatherDamageCars`, `vehicleBlast`.
- `tests/vehicleDamage1to1.test.ts` against the original run headlessly (`tests/fixtures/curbsideVehicleDamage1to1.json`):
  constants, impact / landing / crash / blast tables, six damage sequences state for state, every archetype's doom
  timer (267 steps at 60 Hz), two blast chains through jams (fuses, falloff, shoves, the order cars go up) to 1e-9,
  stinger contact over 8,192 poses, bursts, the pool, 800 throws laid across the City's roads, three burst-tyre
  trajectories, 64 wear rolls and the noise texture byte for byte; the wear shader on traffic batches and hero cars
  and the debris mesh (real `debris.glb`) compile on WGSL and GLSL within the vertex-buffer, attribute and texture
  limits; traffic burning down, bailing out, blowing up and mending. `curbsideTraffic` updated: 0 HP burns, then
  blows up on the next step.

## 6.2.1

### Fixed: player health (1:1 original)
- **`src/combat/playerHealth.ts`** (1:1 original `game/player.ts`): `PlayerHealth` with `MAX_HEALTH` 100 (`maxHealth`
  raised per life: `setMaxHealth(max, fresh)`, the original's `applyUpgrades`), body armour to `MAX_ARMOUR` 100
  (none at the start of a life) soaking every hit first (`hurt`, `onHurt` with what it absorbed), the slow regen
  (after `REGEN_DELAY` 6 s out of the fight, `REGEN_RATE` 4 / s up to `REGEN_TO` 40, never past it), death once
  (`onDied`), `respawn` (full `maxHealth`, no armour), `addArmour`, `heal` (a crate, to `maxHealth`), `helpedUp`,
  `ownCarExploded` (`OWN_CAR_BLAST_DAMAGE` 35 once; thrown clear at `OWN_CAR_THROW_SPEED` 4 m/s, down
  `OWN_CAR_STUN` 2.5 s), god mode (`invulnerable`: the hit lands, health doesn't move) and `arrested`. The damage
  amounts with it: `NPC_PUNCH_DAMAGE` 9, `NPC_SHOT_DAMAGE` 8 (`NPC_FAR_DAMAGE` 6 beyond `NPC_FAR` 14 m:
  `npcShotDamage`), `NPC_VEHICLE_SHARE` 0.45 (a round into a car), `HELI_FOOT_DAMAGE` 6, `HELI_CAR_DAMAGE` 4,
  `FIRE_PLAYER_DPS` 14 in `FIRE_PLAYER_TICK` 0.3 s ticks, `HEALTH_PICKUP` / `ARMOUR_PICKUP` 50, `blastDamage`,
  `LETHAL`.
- **Curbside** ("I die so quickly compared to the original"): the port had no player health: on foot the armour
  counter was the player's life (50 + 25 per TOUGH rank on the first life, only 25 + 25 per KEVLAR rank after a
  respawn), police fire on foot hit × 1.35, and in a car the car's health was the player's too (armour soaking 65%
  of every crash, WASTED the instant the car reached 0). Now the player has the original's health and armour, on
  foot and driving: police and crowd rounds 8 (6 from beyond 14 m), crowd punches 9, the door gunner 6, a bike
  throw-off 1.4 per m/s of impact, the shark's bite `LETHAL`; WASTED only at 0 health. In a car every hit goes to the
  car (police and crowd rounds 8 × 0.45, the door gunner 4; crashes, landings and animals as before) and never to
  the player; a car at 0 HP blows up under them at the next step: thrown clear by the driver's door, down 2.5 s,
  hurt 35 (armour first), the car left a charred wreck nobody gets back into until another ride, a respawn or the
  Auto Demo (`blowUpOwnCar`, the seam for Phase 2's smoke → fire → burn-down → blast). Max health per life is 100
  + 50 TOUGH SKIN (shop; topped up at purchase) + 15 per TOUGH rank (no longer extra car HP); a life starts with
  KEVLAR's 25 armour per rank and nothing else; BODY ARMOUR (shop) puts on 100. The 🛡️ crate is the original's
  health crate (+50 to max) plus, driving, Fresnel's +35 car repair. BODYWORK takes 10% per rank off the car's
  damage, as its card says (it took 20%). The Auto Demo plays in god mode. HUD: the speedo panel shows nitro, the
  car's health (driving only), the player's health (share of this life's max; pulsing red under 30%) and a cyan
  armour strip (when there is armour). `curbsideDemo.playerHealth`, `carHealth`; the debug panel's `hp` / `armour`.
  From a fresh respawn, police pistol fire on foot now takes 13 hits to kill (17 from beyond 14 m), was 3.
- `tests/playerHealth1to1.test.ts` against the original run headlessly (`tests/fixtures/curbsidePlayerHealth1to1.json`:
  ten scripted sequences of hits, armour, regen, death, respawn, own-car blasts, god mode, TOUGH SKIN, crates and a
  hand up, state for state), plus soak, regen timing and cap, death, respawn, own-car blast, god mode, custody,
  shot and blast falloff, and Curbside reaching WASTED only through player health.

## 6.2.0

### Curbside Phase 1c: loose-ground and snow grip, two-wheelers
- **`src/world/looseGround.ts`** (1:1 original `world/looseGround.ts`): `GROUND_GRIP` per surface (grip, top speed:
  paved 1 / 1, gravel 0.8 / 0.92, dirt 0.75 / 0.85, forest floor 0.7 / 0.55, meadow 0.85 / 0.8), `MUD` 0.6 / 0.6 on
  dirt and forest floor past 0.45 wetness, snow past 0.25 cover (× 0.82 / × 0.95) and 0.6 (× 0.66 / × 0.86) beating
  mud; `rideGrip` for what it runs on (`GroundRide`: `tyres`; a `quad`'s knobblies, at home off the tarmac, its own
  mud 0.8 / 0.85; a `sled`, 1 / 1 anywhere on snow, 0.7 / 0.5 on bare tarmac); `isLoose`, `crunchOf`. The surface
  under a car (`surfaceSampler`): the road's style kerb to kerb (a junction loose only if every road meeting there
  is), else the country's ground. Ported with it, as the original builds it: the rural layer of `bakeIslandField`
  (`bakeRuralField`, `fillPolygon`, `ruralAt`, 4 m cells), `stampCountryGround` (lawns round lots, 4.5 m verges
  along roads, over forest floor and open woods only) and the road graph's `nearest` (`SurfaceRoads`: spatial hash,
  junction discs, decks within 2.5 m of the floor). Its `GroundGrip` is `stepVehicle`'s `ground`.
- **`src/physics/twoWheelers.ts`** (1:1 `game/streetLife.ts`, `main.ts` `throwRider`): `followLean` (toward
  `leanOf × share` at 10 / s; a wreck sits up) and `drawnLean` (capped at 0.62 rad), `RIDE_HIP` 0.75 m (the Ride
  clip's hips over its root), `TIPPED_ROLL` 1.38 rad raised `TIPPED_LIFT` 0.28 m, `stepTipped` (`slideOnSide`:
  speed × e^−2.4dt, yaw × e^−5dt, then the integrator with no controls), `throwPush` (min(9, 3 + 0.4 × impact)),
  `BIKE_THROW_STUN` 1.6 s, `BIKE_THROW_HURT` 1.4 per m/s.
- **`CharacterActor.mount(parent, x, y, z)` / `dismount()`**: a skinned character rides a vehicle (under its model,
  so it leans and tips with it), playing its `Ride` clip and casting no shadow, as the original's riders.
- **`TrafficSystem`**: `TrafficArchetypeDef.leanShare` (ridden astride: the original's lean in lane and on physics,
  replacing `twoWheeler`'s for them); `tipOver(agent)` (on its side, nobody aboard, scraping to a stop on physics,
  drawn rolled and raised); physics hooks `groundFor(agent)` (woken cars on the ground under them) and
  `onCrash(agent, impact)` (walls and car-on-car); `ParkingSpotDef.archetype` / `paint` (a map's own vehicle at its own
  spot only) and `takeParked` (taken, a map-owned one leaves the world). `VehicleGlbLibrary.seatOf(archetype)`.
- **Curbside** (`examples/curbside-city/looseGround.ts`): Northridge bakes its ground field over the island's bounds
  as the original does; the City, Low Key and the test lake have no country ground and drive as before. The player,
  police and woken traffic get their grip each step from the surface under them (cached until a car has moved
  0.25 m, as the original's `vehicleSurface`), what they run on (snowmobile `sled`, quad `quad`, else `tyres`) and the
  weather's `wetness` / `snowCover` (Fresnel's `WeatherSystem` until the original's weather cycle, Phase 6:
  Northridge starts in snow, so its cover passes 0.25 after ~2.5 s and 0.6 after ~8 s of play). Fresnel draws map
  roads straight from junction to junction (Phase 1b), so in game the lookup reads those straight roads (the 1:1
  tests read the original's curved centrelines). The player on a scooter, police bike, quad or snowmobile rides it as
  their own character on its `<arch>_seat` in the Ride pose; bikes lean (scooter and police bike 1, snowmobile 0.4,
  quad 0.12; police bikes and traffic riders too, replacing the invented roll); a crash over 8 m/s (wall, traffic,
  police) throws the rider off over the bars by the driver's side (the player ragdolls 1.6 s and loses 1.4 armour
  per m/s; a traffic rider is knocked flat 2.5 s, picking a fight if the player rammed them; a police officer lies
  2.5 s, then goes on foot without a unit) and leaves the bike on its side sliding to a stop until someone gets back
  on (replacing the invented 4.2 m/s eject). Traffic riders sit on the seat (they stood at the bike's origin).
  Northridge's two parked snowmobiles (`parking[].archetype`, red `#c8342b`) are there to take.
  `curbsideDemo.applyArchetypeVehicle`, `groundUnder`, `playerTipped`, `playerLean`.
- `tests/looseGroundAndTwoWheelers1to1.test.ts` against the original run headlessly
  (`tests/fixtures/curbsideLooseGround1to1.json`): every ride × surface × wetness × snow threshold; Northridge's ground
  field byte for byte before and after the lawns and verges; the surface on a 3.7 m grid over the whole map
  (328,329 points) and on the bridges; trajectories and lean on eight ride / ground pairs and two tipped slides to
  1e-9; the traffic lean, `tipOver`, hooks, map-owned parking and the police bike going down. The seeded traffic
  snapshot's one scooter now rolls the original's way.

## 6.1.0

### Curbside Phase 1b: ramps, kickers, stunts and style-only nitro
- **`src/physics/ramps.ts`** (1:1 original `world/ramps.ts`): `RAMP_SIZES` (`ramp` 6 × 3.2 m, 1.6 m lip, kick 0.36;
  `kicker` 2.5 × 2.2 m, 0.6 m lip, kick 0.24), `rideRamps` (up the slope only from the front, then over the lip a
  launch of `kick · speed · k`, `k` easing in from 0.55 to 1.0 × `LAUNCH_SPEED 14`: a drop at a crawl; off a side,
  a drop), `rampSolids` / `addRampSolids` (all but the 2 m entry is solid, a rotated box for an angled ramp) and
  `enteringRamp` (a car lined up on the front skips them), `rampHeight`, `jumpAirtime`, `rampBodyPitch` (nose up the
  slope, along the arc in flight) and `rampSurfaceHeight`.
- **`src/physics/stunts.ts`** (1:1 `systems/stunts.ts`, `damage.ts`): `StuntTracker` (airtime, distance, spin from
  take-off to landing; hops under 0.45 s don't count), `stuntPoints` (1000 / s, 20 / m, 500 per half-turn with 30°
  grace) and `stuntLabel` (`STUNT` / `GREAT STUNT` from 2000 / `INSANE STUNT` from 3500, `180` / `360` / … for
  spins); `landingDamage` (3 HP per m/s over 10 m/s down); `NearMissTracker` (2.05–3.4 m, ≥ 10 m/s, once per car per
  2.5 s).
- **`src/physics/nitro.ts`** (1:1 `game/nitro.ts`): `Nitro` starts at 0.5, burns a full tank in 3.2 s, lights from
  0.12 and burns on below it once lit, and never recharges by itself: drifting +0.14 / s, near misses +0.15 and
  stunts +0.30, times the NITRO JUNKIE `fill`; `nitroDriftFill`.
- **Airborne lock-out** was already in the 1:1 `stepVehicle` (`stepAir`: no engine, steering, handbrake or nitro;
  crooked landings slide); it now drives the player's car height and pitch, replacing the demo's own jump physics.
- **`TrafficSystem` physics hooks** `afterStep(agent, landed)` / `collideExtra(agent, from)`: a woken car rides a
  game's ramps and meets their solid sides; it is drawn at `sim.y`, pitched by `rampBodyPitch`.
- `PropInstancer.hasGlbKind(kind)`; `ramp`, `kicker` and `pier_ramp` props cast shadows.
- **Curbside**: the original's placement (`examples/curbside-city/ramps.ts`: six ramps then six kickers on straight
  open road with clear run-ups, seeded, on the original's own Catmull–Rom centrelines; the map's own ramp props; the
  pier jump), pinned against the original's output on all four maps — the City has none (its 64 m blocks are too
  short), Low Key 13, Northridge 15, the test lake 8. Fresnel draws map roads straight from junction to junction
  (not along the original's curves), so the placed ones are then fitted onto the drawn centreline they run along
  (moved ≤ 6.5 m, squared to it; the map's own and the pier jump stay put). Drawn as props.glb's `ramp` / `kicker` /
  `pier_ramp` models through the prop instancer (the painted, night-glowing wedge until they load, `rampMesh.ts`)
  with pulsing amber approach chevrons (one instanced draw, only near a ramp; nothing on a map without ramps).
  Player, police and woken traffic ride them,
  hit their sides and take landing damage; landings kick dust, sparks over 10 m/s, camera trauma and haptics; jumps
  punch the FOV. Stunts score on the combo chain under their own label (`540 INSANE STUNT`), refill nitro and get
  talked about from 2000 points; near misses score 100 and refill nitro. The old invented ramps (four on the City),
  the passive nitro recharge and the refills from resprays and deliveries are gone; ⚡ nitro pickups still fill the
  tank. The auto demo drives without nitro (the original's attract mode).
- `tests/rampsAndStunts1to1.test.ts`: launches, kicker hop, drop, spin jump and an angled ramp against trajectories
  recorded from the original; solids, entry, air lock-out, landing damage and slide, scoring, nitro, near misses,
  placement on every map, the fit to Fresnel's roads, the traffic hooks; the ramp materials compile on both backends
  (`curbsideNodeMaterials.test.ts`).

### Stutters: frame probe, prewarm and benchmark mode
- **`PerfProbe` (`pipeline.perf`), always on**: per-frame interval and main-thread time; render / compute pipeline,
  shader-stage and node-material-build counts and durations (hooks on `renderer.backend` /
  `renderer._nodes`, WebGPU and WebGL 2, sync and `compileAsync` paths) with `material@object` labels; post-chain
  rebuilds with the settings that caused them; texture / buffer uploads; resizes; game `mark(label)`s; long tasks
  where supported. Frames over 50 ms are **hitches** with a record of what that frame and the two before it did
  (`describeHitch`, `hitchCause`); counters since start and since `markWarm()` ("after warm-up").
  `EngineLoop({ probe })` reports frame boundaries to it.
- **`DebugDiagnostics`** reads raw frame intervals from the probe (the smoothed frame time hid multi-second
  freezes; frames over 2 s were dropped) and reports hitches > 50 / 250 / 1000 ms, pipelines compiled and post
  rebuilds since start and after warm-up, and the worst hitches with attribution.
- **`GamePipeline.prewarm()` / `registerPrewarm()`**: compiles what play would compile mid-game by rendering the real
  post chain once with frustum culling off, registered (and optionally all hidden) objects visible and empty instanced
  meshes drawn, and the tier's faded runtime effects (SSR, motion blur) latched at strength 0. (`renderer.compileAsync` skips hidden
  and culled objects and compiles for the canvas, not the chain's targets.)
- **Benchmark mode, `GameBenchmark`**: games register scripted scenarios (steps on a scenario clock, setup /
  teardown, per-frame update); the engine runs tier → setup → warm-up / prewarm → settle → measure, and reports fps
  avg / p50 / p95 / p99 / max, a frame-time histogram, hitches by bucket and cause, **pipelines compiled after
  warm-up**, post rebuilds during play, draws / triangles and device info — overlay while running, report panel with
  Copy / Share / .txt / .json, `globalThis.__fresnel.bench`, `?bench`, `?bench=a,b`, `&benchTiers=`, `&benchQuick`,
  `&benchNoWarm`. The pure parts (`core/frameStats`, `core/benchRunner`) are exported and unit-tested; the legacy
  `BenchmarkRunner` and Render Lab's suite now share `core/frameStats`, and the guide says which tool is for what.
- **`scripts/bench.mjs`** runs a demo's benchmark headlessly (WebGPU / WebGL 2 on SwiftShader, `--isolate`,
  `--ci --budget`); **`npm run bench:ci`** (in CI after the smoke test) fails when Curbside compiles a pipeline or
  rebuilds the post chain during play.
- `QualityManager({ canChange })` defers automatic tier changes (a chain rebuild) while the game says it would hurt.

### Fixed: long stutters in Curbside on mobile
- **Resizes rebuilt the whole post chain**: `GamePipeline.resize` set the chain dirty on every `resize` /
  `visualViewport` event, even with an unchanged size (iOS fires them during play) — a full recompile each time. It is
  now a no-op for an unchanged size and DPR, never rebuilds a non-temporal chain (every pass sizes its targets per
  frame), and rebuilds a TAA / TAAU chain once, 250 ms after the size settles.
- **The sky's IBL re-bake recompiled every lit material**: `GameSky` re-baked its PMREM into a new render target
  every 2° of sun motion (every few seconds with Curbside's day cycle); the new `scene.environment` texture changed
  every lit render object's cache key — ~65 pipelines and ~80 node builds at once. It now re-bakes into the same
  target.
- **Curbside compiled most of its pipelines mid-game** (police cars, helicopter, rain and snow, weapons, tracers,
  shock rings, rockets, C4, the on-foot player, FX pools): it now prewarms after its GLBs load (and after a tier
  change), with one of every combat FX object registered (`CurbsideWeapons.prewarmGroup`).
- `scripts/smoke.mjs` left its `vite preview` server running (it killed `npx`, not vite).
- Curbside: benchmark scenarios `idle`, `drive`, `rain`, `night`, `combat`, `chase` (`examples/curbside-city/bench.ts`).

### Input: the virtual-controller system (`src/input/`)
- **Original Curbside's control system, generalised and exported**: `ActionInput` (a per-device action layer:
  keyboard / mouse / touch / gamepad sources merged, game-declared held and press actions with default bindings,
  contexts such as foot / car, presses counted once, `lastDevice`, menu navigation with hold-to-repeat, reset hooks),
  `VirtualController` (floating move stick, twin-stick aim stick with drag-to-throw, the pedal pad with the GAS + HAND
  chord band, hold / press / drag-aim buttons, modes, left-handed mirroring, safe-area insets, pointer capture and
  `pointercancel`, multi-touch by pointerId), point-to-steer over the arcade `VehicleState` (`directionalControls`),
  stick math (`shapeStick`, `followThumb`, `footScale`, …), pedal hit-testing (`pedalsAt`, `chordBetween`),
  `TuningRegistry` / `createTouchTuning` (ranged, persisted, enable-gated tuning with a changed-values report),
  `Haptics`, `blockBrowserGestures`, `safeInsets`, a neutral skin and a tuning panel. `InputManager` and
  `TouchControls` are unchanged.
- **Curbside demo: the original's controls.** Its touch layout and look (the original CSS and icons: pedal pad, car
  FIRE / service tool, NOS, BOOM, the door button, ❚❚ top centre, the radio's now-playing card) and every keyboard /
  mouse / gamepad binding of the original's controls table (`examples/curbside-city/controls/`), with Settings →
  touch steering Point / Classic and a left-handed layout. Grenades land at the mouse cursor or as far as the aim
  stick is pushed. The demo's jump and ragdoll moved to C and X (Space and F belong to fire and enter/exit); the wheel
  no longer zooms the chase camera (it switches weapon, as in the original).
- The original's `stick`, `steering`, `pedalZones`, `touchTuning`, `input` and `inputProbes` tests are ported
  (`tests/controls*.test.ts`) with their expected values unchanged.

## 6.0.0

Fresnel Engine 6 is **WebGPU-native**. Every demo renders with `WebGPURenderer` + TSL node materials, with three's WebGL 2
backend of the same renderer as the automatic fallback (`?backend=webgl` forces it). It is also a hardening release:
a review found real runtime bugs hidden by gaps in CI, stub implementations presented as features, and game content
mixed into the engine. All of that is fixed below. This is a breaking release; see *Migrating from 4.x / 5.0*. It includes everything from 5.0.0 below.

### WebGPU-native rendering
- **Render Lab techniques ported in full** (`src/webgpu/**`, also `fresnel-engine/webgpu` and the `gpu` namespace):
  Hillaire atmosphere LUTs, Nubis volumetric clouds + cirrus, tiled-atlas froxel fog, volumetric light, Crest
  4-cascade water with wake sim, stream, underwater Snell's window and caustics, 3D Stam fluid (WebGPU compute),
  CDLOD terrain + 3-tier clipmap virtual texture, hex-tiling/POM surfaces, KTX2 PBR arrays, forests with octahedral
  impostors, curved grass, curl-noise wind, Nanite-style cluster LOD, 192-probe SH GI + global SDF + SSGI, LTC area
  lights, ReSTIR DI / clustered festoon lights, virtual shadow maps, reflection probes, Hi-Z SSR, multiscattering GGX,
  Substrate layers, Burley SSS, Marschner fur, GPU cloth, IK character, metamaterial car paint, software VRS, OIT,
  binned-SAH BVH path tracer (WebGPU compute), TRAA/TAAU, FSR 1 (EASU + RCAS), SMAA, physical bokeh DoF, local
  tonemapping, energy-conserving bloom, GPU timing, diagnostics and a benchmark suite. Scene coupling is removed via
  `WorldQuery` and options. `examples/render-lab` reproduces Render Lab on these modules and was checked frame-by-frame
  against the original on WebGPU and WebGL 2.
- **`GamePipeline`** (`src/webgpu/game`): the game-facing renderer — WebGPU with WebGL 2 fallback, the full post chain
  behind engine quality tiers (`phone`…`ultra`) with game-safe overrides, `set()` for any setting (only chain-shaping
  keys rebuild; explicit settings survive tier changes), `addPostEffect()` for custom TSL stages, `setView()`, `bloomStrength`, DPR re-detection, full
  `dispose()`. Defaults reuse the scene depth instead of a depth pre-pass when no effect needs normals.
- **`GameSky`**: physical day/night sky, sun/moon key light with light-space texel-snapped shadows, PMREM IBL with a
  ground-aware capture and sun-height-aware fill, volumetric clouds + cloud shadows, post-chain fog. Same field names
  as the old `SkyAtmosphere`.
- **Engine features converted to TSL**: terrain, foliage, Gerstner water (CPU/GPU parity from one wave table), decals,
  particles, weather, vehicle paint, GLB silhouette rim, GPU-skinned crowd batches, traffic/vehicle GLB shading, city
  map materials, Crest ocean, Sign Off toolkit (banded rim, skinned outlines, planar reflections, `BroadcastPost` VHS/CRT,
  `DynamicFlashLights`), `PrintedConstruction`, `ShieldDomes`, the instanced swarm field (CPU-simulated). Stackable
  material effects use the `shaderfx` feature layer (copied onto clones with `cloneFeatures`, which `AssetLibrary`
  does for you) instead of `onBeforeCompile` string patches.
- **`examples/gpu-starter`**: the minimal end-to-end setup.
- **Removed**: `RenderPipeline` and the GLSL passes, `SkyAtmosphere`, `VolumetricCloudLayer`, `CrestWaveField`,
  the GLSL "Render Lab" stubs (CSM that rendered one cascade, an FSR without EASU, a TAA that dropped history every 16
  frames, CPU-only Hi-Z/VRS, a "clustered" loop over all lights, a midpoint-split "SAH" tracer), and the old Render
  Showcase demo.

### Correctness fixes
- **Curbside**: radio threw on every station start; two City Life scenes called missing methods; citizen police cues
  were no-ops; several outfit looks were silently ignored; GLB cars rendered near-black after conversion (swapped
  `mix` arguments).
- **Physics/gameplay**: render interpolation (actors and cameras draw between fixed steps); hitscan respects collider
  heights; rockets are swept and splash damage needs line of sight; raycasts no longer report NaN-driven hits; car/boat
  roll sign; reversing into walls; ragdoll impulse; mid-air jumps off ledges; frame-rate independent debris, smoke
  and cloth.
- **Input**: physical key codes (layout-independent, Shift-safe), mouse-button chording, `pointercancel`, focus/visibility
  loss clears everything, dt-scaled gamepad look with a radial deadzone.
- **AI**: overtaking speeders no longer drive head-on into oncoming traffic; junction right-of-way; pedestrian
  separation (spatial hash); dead ends; empty graphs; A* binary heap.
- **Audio/animation/assets**: music scheduler no longer bursts after main-thread stalls; animation events fire once;
  rim patch survives clones; dispose/cancellation everywhere (instanced meshes, wildlife, asset libraries, async loads).
- **WebGPU**: WGSL compile error in froxel fog for worlds without a lake; shadow-map initialisation before pre-passes;
  vertex-buffer (8) and sampler (16) limits respected by construction and checked in tests.

### Core runtime
- `GameWorld` typed components (`defineComponent<T>`), allocation-free `queryInto`/`each`, system management.
- `SceneManager` atomic, re-entrancy-safe transitions with async `transitionTo()`/`load()`.
- `SaveStore` deep copies, per-field validation, `migrate()` across schema versions, reported write failures.
- `QualityManager` (new): device-based initial tier + hysteretic runtime adaptation.
- `SeededRandom` (new) for reproducible simulations.

### Engine vs. games
- Game content moved out of `src/` into `examples/<game>/` behind neutral, data-driven APIs (`SidewalkCrowdSim` +
  `CrowdProfile`, `TrafficProfile`, `WildlifeHerdSystem` species tables, music presets, arsenals, map styles).
  Seeded golden-snapshot tests prove the Curbside simulation is unchanged.

### Build, packaging, CI
- `npm run typecheck` covers engine, demos and tests (it had hidden 29 errors); CI also runs the library build, demo
  build and a headless smoke test that drives every demo on WebGPU and WebGL 2 and fails on any console error.
- The npm package is valid ESM (Vite library build with `.js` specifiers), ships `dist/` (it shipped none) and no demo
  assets (811 kB vs 9.2 MB), with a `fresnel-engine/webgpu` subpath.
- One version source (`package.json` → `ENGINE_VERSION`, `%VITE_APP_VERSION%`), checked by a test.

### Migrating from 4.x / 5.0
- Replace `new RenderPipeline(scene, camera, opts)` with `await GamePipeline.create(scene, camera, opts)` and
  `new SkyAtmosphere(scene, renderer, opts)` with `new GameSky(scene, pipeline, opts)`; call `sky.update(cameraPos, dt)`
  then `pipeline.render(dt)` each frame.
- Use node materials (`MeshStandardNodeMaterial`, …) where you need engine material features (cloud shadows, flash
  lights, wetness). Classic materials still render (three converts them) and accept `emissiveNode`.
- Replace `onBeforeCompile` patches with `fx(material).add({ id, slots: { … } })` from `fresnel-engine/webgpu`.
- Renamed: `CurbsideCrowdSim` → `SidewalkCrowdSim`, `CurbsidePed` → `SidewalkPed`, `NorthridgeWildlifeSystem` →
  `WildlifeHerdSystem`, `OffshoreSharkSystem` → `OffshorePredatorSystem`; game data tables now live with your game.
- Input: key queries accept `KeyboardEvent.code` (`'KeyW'`) as well as the old names (`'w'`).
- Traffic physics tables (`TrafficSystem` `opts.physics`): an archetype a table doesn't cover now falls back to a
  generic sedan instead of crashing.

## 5.0.0

- **One arcade vehicle model** (`physics/arcadeVehicle.ts`, ported from Curbside's `stepVehicle`) for the player,
  police and hybrid traffic: cornering limit and understeer scrub, handbrake drifts, burnouts, nitro, burst tyres,
  spin-outs, loose ground, airborne arcs, bike lean and rider throws.
- **Vehicle contacts** (`physics/vehicleContacts.ts`): multi-circle car bodies against `CollisionWorld` and each other
  (mass-weighted impulses, twist), PIT detection and `PitCredit` scoring.
- **Hybrid traffic**: lane-following cars carry a mirrored `VehicleState`; `traffic.wake(agent)` hands a hit car to the
  integrator until a recovery driver returns it to its lane.
- All 25 Curbside archetypes with their handling tables (`examples/curbside-city/vehicles.ts`); collision fixes; PIT credit.
