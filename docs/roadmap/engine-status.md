# Engine agent: status

Newest first. For the lead; not part of the documentation. Jobs 1 and 2 are reported in this file on `feat/physics-world`.

## Job 452: taking and giving (2027-01-02, under way)

`feat/take-and-give`, from `wip/train-131`. **Usable now:** `Hands` in `src/kits/characters/hands.ts` (take, put, carry in two hands, give, drop, `standFor`, `motions` for the graphics agent's moves) with 14 tests. The page **Dressing room** is drawn and works; recipe, pictures, film and the whole suite follow.

## Job 450: the five mends (2027-01-02)

**daf5c6d98** on `feat/last-hitches`: on top of the c67cdfb81 you have merged come the numbers (`docs/roadmap/last-hitches.md`), a check `thrown` in `scripts/reliability-curbside.mjs` (the player's own car blows up; passes now, and fails on a build of train 131 before 2f83bbf5), and one expectation.

- **Wind and buses**, City to Sterling to City, High, real browser: the wind's level was 0.0127, then 0 and 0 with its sources stopped; now 0.0125, 0.0123, 0.014 and running. I read the levels; this computer has no loudspeaker.
- **Unpacked pictures**, same way: 122, 247, 369 MB before; 25, 17, 25 MB now.
- On the old code ten of the new assertions fail.
- **Ran:** typecheck, api, docs, symbol map, build and `build:learn`, the four learning tests, reliability on WebGPU and WebGL 2, all roads of the travel probe: passed. Whole suite: 7,556 passed, 1 failed, 1 skipped. The one was mine: `curbsideCoachwork` names the options of the car loader word for word, and there is a new one, `once`. I added it to the expectation, and the file passes. I did not run the whole suite again after that.

## Job 450: the last hitches in Curbside (2027-01-02)

**Ready for review: 2f83bbf5f** (not 3b83d20c0: see the next paragraph), `feat/last-hitches`, from `origin/wip/train-129` (56257d9f). No shader of Curbside changed: the shader book still fits 100 %.

**If you have merged 3b83d20c0, take 2f83bbf5f too.** I had put a bad fault into it: the first time the player was thrown down, by their own car blowing up for example, the game stopped for good. The player's animations are now made early, from the model as it is in its file, and I had its body parts counted as bones; the rig that leads the body in a fall has none. My checks didn't see it, for none of them throws the player down. I found it while counting for Job 451: `scripts/reliability-curbside.mjs` and the travel probe had passed. Now `bodySkeleton` leaves body parts out. The new test (both player models) fails without that, and after a blast in the City and in Palmera the game goes on, as it did in the train.

Measured on the Quadro P1000 in Chromium, on a machine that other agents used at the same time. Three runs each, before → after. The iPhone and the RTX 5070 are not here: what I say about them is what I expect.

| Report | What ran at that moment | What is done | Before → after |
|---|---|---|---|
| iPhone, first touch, 130 to 147 ms | The audio context, the wind's noise and the mixer, all in the touch; the cars' noise, an engine and the town's sounds in the next frame | Made behind the title, and kept for the page. The touch only turns the sound on and resumes the context | The touch (processor slowed 4 times): 77, 87, 100 → 2, 5, 2 ms. Longest task after it: 228, 227, 194 → 183, 183, 175 ms |
| iPhone, entering Palmera and Low Key, "post rebuild" | That name was wrong (Job 357 put it right). What held the page was steps of getting ready, and the hand-over | See the next two rows | Hand-over, phone tier: Sterling to Palmera 41, 46, 49 → 31, 36, 37 ms; City to Low Key 40, 42, 54 → 29, 29, 30 ms |
| RTX 5070, Ultra, Sterling to Palmera, 389 ms, "palmera: signs" | All signs painted in one step, and handed to a GPU process that was busy compiling: a canvas kept on the GPU waits for it (5.6 to 5.9 s for one 2048 canvas beside 40 compiling shaders) | Four names a step. Every canvas a texture is made from stays in the page's memory (`src/core/paper.ts`). Pictures are unpacked beside the page (new `pictureLoader`): 113 to 137 → 3 ms for a 2048 WebP, every byte the same | Longest step: 64, 53, 59 → 43, 53, 46 ms. Hand-over: 37, 38, 41 → 27, 24, 24 ms |
| RTX 5070, Low Key (-245, -77), 148 ms, one pipeline made in play | Two places can do this, and I can't tell which one it was. (1) Getting the next town ready on Ultra drew its sky for the reflections at once, and its pipeline compiled in that frame, on each road I tried. (2) The first spike strip laid had materials of its own, without the street light the prewarmed one has | (1) Compiled beside the game first (`EnvironmentBake.ahead`). (2) One set of materials for all strips | Pipelines made at once in play: 1 → 0 in both cases |
| RTX 5070, Palmera (-160, -544), up to 63 ms of script | Several things that can fall into one frame: a fanfare's drums and chords made when it plays (17 ms), two cells of ground cover (12 ms), a car put down again asking about a whole dead-end road | The fanfares' drums are made behind the title, and their chords kept; one full cell of cover a frame; the cars of the road are asked about last, and the cars land in the same places | **Not shown to be gone.** Worst frame of script here: 43, 49, 51 → 41, 44, 61 ms. That was before the fanfares and the cover were changed, and the load of the machine is as large as the difference |

Found on the way: the player's animations were made in one piece of 60 ms, whenever a town was got ready. Now a few at a time.

**What I ran:** `npm run typecheck`; `scripts/reliability-curbside.mjs` passed on WebGPU and WebGL 2; `scripts/travel-probe.mjs` over all roads both ways, every leg arrived and nothing compiled in play; `npm run test:learning`; whole suite: 7,442 passed, 4 failed, 1 skipped. Three of the four were mine (the stand-in for the sky's bake did not know the new step, twice, and `symbol-map.json` was old): put right, and those files pass. The fourth (`apiSurface`, a development warning) fails because this machine sets `NODE_ENV=production`; without it, it passes. I did not run the whole suite again after that. The new tests for the strip, the cover, the cars and the pictures were run on the old code too, and fail there. The ones for the sky, the drums and the early sound call functions that did not exist, so that says nothing for them.

**Changed on purpose, please look:**

- The arrival fanfare starts 120 ms later, so that it isn't made in the frame of the hand-over. `travel-probe.mjs` counted it at the hand-over; it now counts it a little later, still exactly one.
- A laid spike strip is lit by the street lamps like everything else. Before it wasn't, so at night it is a little brighter. I have no pictures of that.
- With the sound on, the audio context is made before the first touch. Browsers keep it asleep until then. **Whether the sound starts with the first touch on an iPhone has to be tried on one.**
- New and public: `pictureLoader`, `musicDrumSteps`, `AudioBus.prepare`, `CarEngineAudio.prepare`. Recipes in `examples/learn/recipes/loading.ts`.

**Not good yet:**

- After the first touch the longest task is still 175 to 183 ms at 4 times slowed down. Ordinary frames there take 75 to 110. The largest single piece I found is the hall of the first music: giving the browser its echo takes 96 ms in one go.
- City to Low Key on the phone tier got no better on the way: longest step 23, 26, 31 → 31, 31, 47 ms, and 30, 26 → 29, 36 in two later pairs. What is longest there is the building of single shaders (`curbside-island-walls`), which I didn't touch.
- On Ultra 7 to 18 steps on the road to Palmera still take over 30 ms (15 and 14 before), nearly all of them single shaders.

## Job 8: replication (2026-12-25)

`feat/replication`, from `origin/main` (fd528305). [Guide](replication.md), `src/experimental/net/`, exported from `fresnel-engine/experimental`. TETHER is untouched, and so is the older `SceneReplicator`.

**Ready for review: ef86c19d.** 4,325 tests passed, none failed, 1 skipped; typecheck, `npm run build` and `npm run test:package` pass. `scripts/api/api.json` gained these 14 names and nothing else.

**Every point of the job is there:** fields of components with step, range and rate; snapshots and differences against what the other side confirmed; prediction and reconciliation for the own entity; interpolation for the rest; lag compensation for hits; joining late and coming back with a token; interest, by distance or by a function of the game's; checks and limits on all that a client sends; a seeded line in memory with delay, jitter, loss and doubles.

**Acceptance** (`tests/netAcceptance.test.ts`): two players and a server, 75 ms each way and up to 25 ms more, 5 % loss, seven seeds. One car goes through a gate and into a crate at up to 23 m/s.

- The others and the crate are within 0.35 m of the server, at the tick they are shown at, for more than 99 % of all ticks. At worst 1.6 m, when three snapshots in a row are lost.
- The own car is corrected by less than 0.3 m while driving and by up to 1.8 m when it hits the crate, because the player sees the crate where it was a little earlier.
- At rest all three agree to 0.05 m.
- Under 700 bytes a second to each player and under 600 from each.

I first set the limit for the others at 0.4 m for every tick. A sweep over 24 seeds had one with 1.4 m (seed 5, now in the test), so the test says 99 % and a worst case instead.

**Other tests** (`tests/netReplication.test.ts`): among them that nothing hidden from a player is ever in the bytes sent to them, that three times as many inputs make nobody faster, that noise and bent messages harm nobody, and that shots are still judged right on a server that has run for a month (that one was a fault of mine).

**Load** is in the guide: 32 players and 400 things take 3.4 ms a tick, 64 and 1,000 take 14.9 ms, which is the limit at 60 ticks a second.

**Not there:** a transport and a server program, matchmaking, events that aren't fields, lists and maps, and automatic replication of an `EntityScene`. No game uses it yet.

**Changelog text**

> **Several players (preview).** `ReplicationServer` and `ReplicationClient` keep a game's components in step over any connection: name the fields, how finely and how often. Your own character answers at once, everybody else moves evenly, shots are judged by what the shooter saw, and players only learn what they may know.

## For 0.102.0: Palmera's piers (2026-12-25)

**Landed (638cc2f8).** It was one commit on `wip/coast` (282223e8), also contained in `feat/curbside-boats-next`. A place whose own kit draws the piers now says how high its planks lie (`buildings.deck`, 0.04 m in Palmera), and the player stands there and not at 0.75 m. The test builds the resort's decks and compares with their planks: it fails without the fix (0.75 against 0.04) and passes with it. Low Key and Sterling are tested as well. `curbsideHarbour`: 25 passed; typecheck passes. The whole suite has not run on that commit alone.

## Job 7: boats in Curbside (2026-12-25)

**Landed with `wip/boats2` (54181079 and later).** It was on `feat/curbside-boats-next`: `wip/coast` (282223e8) with everything below. 4,469 tests passed, none failed, 1 skipped; typecheck, `npm run build` and `npm run test:package` pass. It takes the place of 787db2a3. Job 7 is done with it.

### Played through in the running game

Software rendering, phone tier, a small window, driven through real key and gamepad events by a script. No page errors in any of them.

- **A whole buoy race, by gamepad**, Low Key, WebGPU: seven gates in 65.8 s, won, $600.
- **A whole rescue, by keys**, Low Key, WebGL 2: three people picked up and brought ashore in 74.2 s, $1,200.
- **An arrest at sea**, Low Key, WebGPU: took the police launch, another came after it, lay alongside, "Busted", a fine of $125, free ashore without the boat.
- **A crossing and back**: a speedboat left at another jetty in Low Key, by car to the City and back. On WebGPU it lay 0.11 m from where it was left, on WebGL 2 0.22 m, and could be taken again both times.
- **Busiest harbour measured**: Palmera, 123 draws and 250,000 triangles (limits 165 and 310,000).

Three faults came to light and are mended, each with a test:

- Sailing past the race's buoy began the race, and then no rescue could begin for four minutes. A race is over now when somebody comes no nearer to the next gate for 25 s.
- At sea the stars went out before the launch arrived, because only cars and officers counted as seeing you. The launch sees 120 m.
- The launch, and the coastguard, circled whoever lay still. They slow down now and lie alongside.

Not tried: a real phone or GPU, and nobody has listened to the engines.

### After 16fdd0d2

- **Mirror Lake** in Northpass has boats: found by its shape (`lakeOf`), its rivers count as land. Its four jetties are piers one can moor at, bump into and stand on (0.39 m); the canoes are solid. Tried in the game: aboard at a jetty, off onto its planks, aboard again, 14 m/s across the lake, no errors, 63 draws and 85,000 triangles at most.
- **Traffic**: an angler who stops to fish for 40 s, a sailing boat (which can be taken like any other), somebody in a hurry, the coastguard on patrol: three on phones, four elsewhere, fewer on small waters. Test Lake has one, which touched nothing hard in ten minutes (test).
- **Coastguard**: swim for 12 s where it is deeper than 8 m, not wanted, and a rescue boat comes. If you let it take you, it sets you down at the nearest mooring. Tried in Palmera from start to finish. On Low Key the shark is usually quicker; near a boat it keeps off.
- **Boats on the big map**, with the starts of the race and the rescue; on the radar they are dots, as before.
- **Palmera**: the yachts its kit moors are solid to our boats, and ours lie at the marina's jetties now, not at the pleasure pier, whose rail let nobody ashore. Tried in the game: one stands on the planks at 0.04 m.
- Travelling from the map while at a helm leaves the boat first.

What follows was written at 16fdd0d2 and still holds, except that the five failing tests pass now.

### Boarding, new

One now climbs into a boat and out of it, with the passages of `wip/boarding-merged`: along the pier and over the side, up or down as the boat lies; out of the water over the rail; back onto the pier; off the edge into the water. Hands and feet stay on the boat and the pier while both move. The game has the player aboard from the first moment, so an arrest, an explosion or a save on the way needs no care. The helm answers as soon as they hold on to nothing ashore: about 1.5 to 3.5 s.

- `examples/curbside-city/boatBoarding.ts`, `tests/curbsideBoarding.test.ts`: five boats, both sides, pier and water, calm and swell; no hand, foot or hip jumps, and they end at the helm or where the game has them.
- **For every game:** `CharacterActor.poseAs(rig)` in `src/physics/character.ts` shows the player as a `HumanoidPuppet` stands.
- **A fault that was there before:** on a pier the player walked 0.75 m below the planks, with their legs hidden. They stand on them now (`pierHeight` in `harbour.ts`). Cars and pedestrians are as they were.
- Seen in the game on Low Key with the rescue boat, jet ski, speedboat and fishing boat. The police launch only in tests. The jump into the water, too.
- The cabins of the rescue boat, fishing boat and police launch are open aft and at the sides now, so one walks in and can be seen.

### Rescue Seven, new

She is the rescue boat now: her own model from Storm Rescue (`rescue_seven.glb`, a copy of `boat.glb`), drawn within 70 m in the boats' shared material; farther away, and until she is loaded, the simpler hull. One climbs over her tube and in through the wheelhouse door. Her windows are dark, as they are in Storm Rescue, so whoever steers her can't be seen. First person looks out ahead of the windscreen.

Measured against `Handling` and `Rig` of Storm Rescue, flat water, before (without wind on our side) and now:

| | Rescue Seven | before | now |
|---|---:|---:|---:|
| to 14 m/s | 4.45 s | 3.97 s | as hers |
| top speed | 14.6 m/s | 15.0 | as hers |
| after 10 s of full power | 16.1 m/s | 19.0 | as hers |
| after 20 s of full power | 14.7 m/s | 19.0 | as hers |
| turned in 2 s | 1.69 rad | 1.69 | as hers |
| heel in that turn | 0.11 rad | 0.11 | as hers |

- What was missing: the wind, which pushed nothing, and the sprint, which never ran out. It lasts 9 s and takes 16 s to come back, for every boat; the NOS button shows it. A boat nobody steers feels no wind, so it stays where it was left.
- Glancing off a pier turns a hull as hard as hers now.
- **The view** (`boatChase.ts`) is her chase camera, with its lag, its rise over waves, its opening lens, its heel and its shake, nearer for smaller boats. Looking round is the car's.
- `tests/curbsideBoatFeel.test.ts` holds both to hers for a minute at the helm: under 1 m apart in a calm and a middling sea, under 3 m in a storm, heel within 0.02 rad, the camera within 2 cm. The slam is the same code with the same numbers; I haven't measured it apart.
- Seen in the game on Low Key: 59 draws and 71,000 triangles at most on the phone tier.

### People at sea, new

- **Crews** (`boatCrew.ts`): somebody sits at the helm of every boat that sails, an officer in the police launch. They are bodies of the game's crowd, so no draw of their own, with random numbers of their own, so the crowd ashore stays the same.
- **Overboard** (`overboard.ts`): take a boat from somebody and they go over the side, come up, wave and swim for the shore. A blow of 6 m/s on a jet ski or 10 m/s in the speedboat throws whoever steers over the bow, the player too; a cabin holds them. Nobody comes down where a hull is; on a pier or sand the player tumbles as after a car crash.
- Those who wait to be picked up in the rescue are swimmers who wave.
- **First person at the helm**: from the seat, the head turns as far as in a car.
- Seen in the game on Low Key: a speedboat taken from its helmsman, a jet ski crashed so that the player landed on the pier and got up again, first person, all four other boats with crews: 92 draws and 93,000 triangles on the phone tier. Being thrown into the water was seen once, before the landing was made to keep clear of hulls; since then only in tests.
- `tests/curbsideCrew.test.ts`, `tests/curbsideBoatsPlace.test.ts`.
- A swimmer far out on Low Key is still food for the game's shark, thrown off or not.

### Tried in the running game

Software rendering, phone tier. No page errors in any of these.

- **By touch, Low Key, the rescue boat:** ENTER, GAS (13 m/s after 9 s), the stick to both sides, BRAKE until it goes astern, let go. After a reload it lay within a few centimetres of where it was left. 38 to 47 draws and 58,000 triangles at most while aboard.
- **By keys, the speedboat:** board, drive, turn, get off on Low Key, City, Port Sterling and Test Lake after the first merge, at most 86 draws and 136,000 triangles. On Test Lake it ran into something in the turn and lost 8 of 90 health. Palmera and WebGL 2 were tried before the merge, not since.

### Not tried

Nobody has listened to the engine sound. Also untried in the game: a gamepad, a whole race, a whole rescue, an arrest at sea, driving to another place and back with a boat left behind (only in tests), the busiest scene on a phone. The GPU agent has measured boats on a real GPU in its Job 42; the new parts have not been.

### What is there

- Five boats (rescue boat, speedboat, jet ski, fishing boat, police launch), each with its own numbers for `BuoyantHull`, built in code in Curbside's style. They bounce off piers and each other, run aground, take damage, burn and sink; moored ones pull at their ropes.
- Traffic along lanes that keep clear of the coast, giving way to each other; a police launch that comes when one flees by sea; boats, buoys and people in the water on the radar.
- A buoy race with a best time, and one job at sea: bringing people ashore.
- A boat's state belongs to its place. A place built ahead takes up the save when it is entered.

### Not finished

- Boats on Northpass's lake; anglers, sails, a coastguard; boats on the big map.
- Traffic on Test Lake, which is narrow, still bumps now and then.

### Tests

With Rescue Seven: 4,206 passed, 5 failed, 1 skipped. Typecheck passes. On the first merge, 150c7155, `npm run build` passes. **`npm run test:package` fails**: `fresnel-engine/urban` exports the blackout's names for headlights and the power grid (`HEADLIGHT_HALF_W`, `setCityGlow` and others), and `scripts/api/api.json` doesn't list them. `apiSurface` fails for the same reason. `npm run api` would list them; I left it, as that approves public names that aren't mine.

The same five tests fail in this branch, and none of them comes from the boats. I have not changed them:

- `apiSurface`, `storyLogic1to1` (26 jobs, 25 expected), `curbsideInPageSwitch`, `curbsideWorldFx1to1` (the firework's flash on the road at 0.11 m, 0.06 expected) and `curbsidePlaces` fail on `origin/feat/blackout` alone. `wip/curbside-rel` alone passes them all. In `curbsidePlaces`, nine lines compare a map's name, in `game.ts` for the blackout and in `curbsideSea.ts`.

### For the GPU agent

Your files are taken as they are in 1c2e3013; the aurora test passes with them. In `curbsideSea.ts` I made `windX` and `windZ` readable and added `state`, for the wind on the boats.

### Changelog text

> **Boats.** Every coast in Curbside now has boats to take: Rescue Seven from Storm Rescue, a speedboat, a jet ski, a fishing boat and the police launch. Climb aboard from a pier or out of the water, throw their crew off, steer like a car, race round the buoys or bring people ashore. They ride the waves, can be wrecked, and are still there when you come back.

## Job 4: review of `wip/project`, `feat/studio-shell` and `feat/ui-designer`

Read at 566d68c, 542e4e5 and 4904a6f, and tried on 4904a6f, which holds the other two. Nothing there was changed. **Tried** means a small script outside the repository showed it on `MemoryProjectBackend` with `workspaceStore`. **Read** means I only followed the code. No browser was used for this.

### High

**1. One cut-off save that this version can't read locks the project.** Tried. In `projectStore.ts`, `recover` calls `readProjectManifest(j.manifest)` for the name before the `try`. If a newer Fresnel died in the middle of a save, or the journal is damaged, an older one throws there, although the project itself is fine.
Repeat: commit twice, stop the second at `onStep('commit')` with its journal left behind, and set `engine.min` in the journal's manifest to `99.0.0` (or cut the text to `{`). `open()` throws “This project needs Fresnel 99.0.0 or newer”, every time. `recoverAll()` throws as well, and Studio home catches that without a word, so no other project's cut-off save is finished either.
Better: read each journal inside its own `try`, report `waiting` for a newer one and `dropped` for a damaged one, and open the project.

**2. A world loses its Play interface in the Worlds editor.** Tried, `feat/ui-designer`. The shell writes `hud` into a world document. `packWorld` builds a new record of `version`, `name`, `spawn` and `tiles`, so the first save in the Worlds editor that a project takes over drops `hud`. No message; one undo brings it back until something else is changed.
Repeat: put `hud: ref:hud:…` in a world document, then `unpackWorld`, `createWorld`, `packWorld`. It is gone. A scene keeps its own, as `packScene` copies what it doesn't know.
Better: when an editor's version is taken over, carry the fields that editor doesn't have.

**3. A project fills the browser during a long session.** Tried. Every commit keeps the whole text of a changed document. `collect` removes what is older than the 50 undo steps, but only `open` calls it.
Repeat: 300 commits that move one object in a scene of 0.33 MB: 602 texts and 99 MB. Opening again brings it to 17 MB. With a world of a few MB, an afternoon of dragging reaches the browser's limit, and then nothing can be saved. `ProjectStore.facts` keeps one entry per version in memory in the same way.
Better: collect after every so many saves, or when a save drops an undo step.

### Medium

**4. Starting something new in an editor replaces the project's document.** Tried with a stand-in editor and the real `StudioSync`. `sameWork` says yes when one side has no parts. Open a project's scene in the Scene editor, start an empty scene there and go back: “Harbour” in the project has 0 objects. Campaigns are told apart by title first, and every new one is called “Untitled”, so a different one on the same world takes the first one's place. It is one step of undo, but the page only says that it was updated.
Better: treat “became empty” and “same title, no missions in common” as a question, not as an update.

**5. A second version of a document after playing in the shell.** Tried in the store, read in the shell. `backend.listen` only warns while playing, and `stop()` doesn't refresh. The next edit starts from the old state. If the other tab changed the same document, the project gets “S (other version)”, though the two changes had nothing to do with each other.
Better: remember that something changed and refresh in `stop()`.

**6. Dragging a child moves it somewhere else than shown.** Tried. `move` in `shell/main.ts` adds a distance in the world to `position`, which for a child is measured in its parent's space. With a parent turned by 90° and scaled by 2, dragging a child 1 m along X moves it 2 m along Z. The preview while dragging only moves entities without a parent, so nothing is seen until it lands.
Better: take the distance through the inverse of the parent's world matrix, in both places.

**7. One lost text in the history locks the project.** Tried. `collect` runs `JSON.parse` on the manifest of every undo step. With one missing, `open()` throws `"undefined" is not valid JSON`, though the project's current state is whole. I found no way to get there by ordinary use.
Better: leave such a step out of the history.

### Low

- **8. Undo brings a project back from the bin.** Tried. A tab that still has the project open when it is deleted elsewhere: `undo()` writes a head without `deleted`. A commit does the same but says so; undo doesn't.
- **9. “Copy” on a model or recording fails.** Tried. The shell's asset list offers it, and `ProjectDraft.duplicate` only takes documents: “That document is no longer in the project.”
- **10. The first undo after another tab saved does nothing.** Read. `undo()` returns false and only refreshes, as documented. The shell shows no reason, so it looks like a dead button.
- **11. A menu nobody can leave.** Tried. An interface whose menu has no “back” button passes `validateHud`, and `hudLayout` reports no issue. On a phone there is no Escape key.
- **12. Files without an extension get a broken name when two collide in a merge.** Tried. Two `Other/README` become `Other/README` and `Other/READM.Other/README`. `place` in `mergeProjects` cuts at a dot that isn't there. Only possible for files named by hand.
- **13. The shell loads every model and recording of the project at once**, on opening and to check them. Read. A project may hold 1 GB.

### What held

- 1,500 archives with one to three random bits flipped: refused with a reason, or read exactly the same (bits in dates and folders).
- 60 projects, each with 40 random edits, undos and refreshes from two tabs: no edit vanished without an undo or a second version.
- An edit during which another tab saves and this one refreshes: both versions are kept.
- Curbside maps without an ID are refused, so they can't be taken for each other.

## Job 3: components and prefabs (row 10.2)

`feat/components`, on `origin/wip/project` with `origin/main` (rc.61) merged in. [Guide](components.md).

Done: typed components with defaults, limits and checks; versions whose migration steps run over data and over what instances changed; prefabs in prefabs and variants; changes to fields, single entries of maps, components, names, order and whole entities; `apply`, `reset`, `extract` and `unpack`, which follow every reference in other documents; edits over many documents as one step of the project's own undo; the same paths and order on every load; and a small runtime with lifecycle and typed events.

The row's acceptance is a test: the shared car changes speed, grip, colour and finish and gains fog lights and a spare wheel. The police variant follows in everything except its colour and its light bar, only the car's file is written, and one undo restores every file to the byte.

Attacked with: 480 random edits over three projects, each state undone again to the byte; 100 random extractions and unpackings that must not change what a game gets; and, not in the suite, 40 more projects, 60 more shuffles and 142 `apply` calls that must not change the instance they came from. That found an order of map entries that depended on who made them, an order of siblings that changed when a part became a prefab, and an unclear refusal. All fixed.

At b8ec55b, on an i5-8500T: `npm run typecheck`, `npm test -- --maxWorkers=2` (3126 pass, 1 skipped as on main), `npm run build` and `npm run test:package` pass.

What I chose:

- A new kind of document, `entities`, beside the old `prefab` of the Worlds editor, which is loose objects without instances. `projectKinds.ts` belongs to somebody else, so a store takes it with `new ProjectKinds().with(entitiesKind(types))`.
- Scenes and prefabs are the same kind of document. That makes nested scenes and nested prefabs one thing.
- Lists are one value; maps have entries an instance can change singly.
- Data stores only what was set. A new default reaches everything that never set it, unless a migration says `keepDefault`.
- Something added below an entity the prefab loses moves up to the instance. It isn't deleted.

Not done here: a component for a place in space (Studio's workspace has since brought its own, with the [editor](components.md#try-the-fleet-in-studio)), and moving a prefab's entity under another parent within one instance.

Changelog text:

> ### Components and prefabs (experimental)
>
> - `component()` defines typed, versioned data for a game's entities. Prefabs can hold instances of other prefabs, and an instance keeps what is different about it when the prefab changes. [Guide](components.md).
> - `EntityEditor` changes many documents of a project in one step that can be undone, and `EntityScene` plays them.
